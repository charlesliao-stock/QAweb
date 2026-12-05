/**
 * 組織架構頁籤（2026-12-05，Q1–Q13 定案實作）。
 *
 * - 每品管組可設召集人（一位，Q1 A）、副召集人／執行幹事（多位）；
 *   可新增多個工作小組（groups 文件加 parentGroupId，Q5 A），每組設組長／組員（多位）。
 * - 底層沿用 memberships＋角色名（Q6 A），不另建 convenerIds 等欄位：
 *   此頁的設定操作＝改寫目標人員 users 文件的 memberships（同步 groupIds／roles 衍生欄）。
 * - 權限（Q12 B）：系統管理員可改全部；召集人只可改自己組（其他組唯讀）；其餘人唯讀。
 *   注意：users 寫入的 rules 仍限管理員（見 firestore.rules 說明），召集人改自己組時
 *   若寫入被 rules 擋下，會顯示錯誤並請聯絡系統管理員（推版前待確認事項）。
 * - 角色清單一人多列（Q11 B）；遷移建議須管理員逐組確認才生效（Q7 C）。
 * - 呈報鏈通知與逾期提醒本次不做（TODO 見 orgStructure.ts）。
 */
import { useEffect, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { EmptyState, SectionTitle } from "../../../components/ui";
import { maskName } from "../../../lib/mask";
import { getFirebaseDb } from "../../../lib/firebase";
import { collection, doc, deleteDoc, setDoc, updateDoc } from "../../../lib/db";
import {
  deriveGroupIds,
  deriveStoredRoles,
  type Membership,
} from "../../../lib/roleIdentity";
import { auditFields } from "../model/forms";
import { toErrorMessage } from "../../../lib/errors";
import type { GroupsCtx } from "../hooks/useGroupsCtx";
import type { GroupRow, UserRow } from "../model/types";
import {
  ORG_ROLE_CONVENER,
  ORG_ROLE_VICE_CONVENER,
  ORG_ROLE_OFFICER,
  ORG_ROLE_LEADER,
  ORG_ROLE_REVIEWER,
  WORKGROUP_MEMBER_LABEL,
  REPORT_CHAIN_LEVELS,
  addRoleToMembership,
  buildOrgRoleRows,
  canEditOrgGroup,
  checkConvenerReplacement,
  findGroupConveners,
  findGroupOfficers,
  findGroupViceConveners,
  findWorkGroupLeaders,
  findWorkGroupMembers,
  normalizeReportChain,
  removeRoleFromMembership,
  resolveReportChain,
  suggestOrgMigration,
  validateReportChain,
  workGroupsOf,
  type OrgGroupInput,
} from "../../../lib/orgStructure";

/* ================= 人員挑選（職編／姓名搜尋，取前 8 筆） ================= */

function PersonPicker({
  users,
  excludeStaffIds,
  disabled,
  onPick,
}: {
  users: UserRow[];
  excludeStaffIds: string[];
  disabled: boolean;
  onPick: (staffId: string) => void;
}) {
  const [text, setText] = useState("");
  const matches = useMemo(() => {
    const kw = text.trim().toLowerCase();
    if (!kw) return [];
    return users
      .filter(
        (u) =>
          !excludeStaffIds.includes(u.staffId) &&
          (u.staffId.toLowerCase().includes(kw) ||
            u.name.toLowerCase().includes(kw)),
      )
      .slice(0, 8);
  }, [text, users, excludeStaffIds]);
  return (
    <span className="org-picker">
      <input
        className="text-input"
        value={text}
        disabled={disabled}
        placeholder="輸入職編或姓名加入"
        onChange={(event) => setText(event.target.value)}
        aria-label="輸入職編或姓名加入"
      />
      {matches.length > 0 && (
        <span className="org-picker-list">
          {matches.map((u) => (
            <button
              key={u.staffId}
              type="button"
              className="text-button org-picker-item"
              disabled={disabled}
              onClick={() => {
                onPick(u.staffId);
                setText("");
              }}
            >
              {maskName(u.name)}（{u.staffId}）{u.unitCode ? `・${u.unitCode}` : ""}
            </button>
          ))}
        </span>
      )}
      {text.trim() && matches.length === 0 && (
        <span className="org-picker-empty">找不到此職編／姓名（請先在人員頁建立）。</span>
      )}
    </span>
  );
}

/* ================= 單一角色指派列 ================= */

function RoleAssignRow({
  label,
  hint,
  holders,
  users,
  editable,
  busy,
  onAdd,
  onRemove,
}: {
  label: string;
  hint: string;
  holders: Pick<UserRow, "staffId" | "name" | "unitCode">[];
  users: UserRow[];
  editable: boolean;
  busy: boolean;
  onAdd: (staffId: string) => void;
  onRemove: (staffId: string) => void;
}) {
  return (
    <div className="org-role-row">
      <div className="org-role-head">
        <b>{label}</b>
        <span className="org-role-hint">{hint}</span>
      </div>
      {holders.length === 0 ? (
        <p className="org-role-empty">尚未設定</p>
      ) : (
        <ul className="org-holder-list">
          {holders.map((u) => (
            <li key={u.staffId}>
              {maskName(u.name)}（{u.staffId}）{u.unitCode ? `・${u.unitCode}` : ""}
              {editable && (
                <button
                  type="button"
                  className="text-button"
                  disabled={busy}
                  onClick={() => onRemove(u.staffId)}
                >
                  移除
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {editable && (
        <PersonPicker
          users={users}
          excludeStaffIds={holders.map((u) => u.staffId)}
          disabled={busy}
          onPick={onAdd}
        />
      )}
    </div>
  );
}

/* ================= 主頁籤 ================= */

export function OrgStructureTab({ ctx }: { ctx: GroupsCtx }) {
  const {
    groups,
    workGroups,
    users,
    units,
    user,
    isAdmin,
    loadMaster,
    loadUsers,
    onAction,
    groupNameOf,
    usersLoadError,
    masterLoading,
    masterLoadError,
    openGroupCreate,
    setTab,
    setUserView,
  } = ctx;

  const [selectedGroupId, setSelectedGroupId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [newWorkGroupName, setNewWorkGroupName] = useState("");
  const [renameDraft, setRenameDraft] = useState<Record<string, string>>({});
  const [chainDraft, setChainDraft] = useState<Record<string, string[]>>({});
  const [rosterSearch, setRosterSearch] = useState("");

  // 人員清單是角色清單與指派挑選的來源；管理員掛載時已預載，非管理員在此補載。
  useEffect(() => {
    if (users.length === 0) void loadUsers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!selectedGroupId && groups.length > 0) setSelectedGroupId(groups[0].id);
  }, [groups, selectedGroupId]);

  const selectedGroup = groups.find((g) => g.id === selectedGroupId) ?? null;
  const selectedWorkGroups = selectedGroup ? workGroupsOf(workGroups, selectedGroup.id) : [];

  // Q12 B：登入者可改的組（管理員全部；召集人只自己組）。
  const actor = user
    ? { isAdmin, memberships: user.memberships as Membership[] }
    : { isAdmin: false, memberships: [] as Membership[] };
  const canEditSelected =
    !!selectedGroup && !!user && canEditOrgGroup(actor, selectedGroup.id, [...groups, ...workGroups]);

  const orgGroups: OrgGroupInput[] = useMemo(
    () => [...groups, ...workGroups],
    [groups, workGroups],
  );
  const suggestions = useMemo(
    () => suggestOrgMigration(users, orgGroups),
    [users, orgGroups],
  );
  const selectedSuggestion = selectedGroup
    ? suggestions.find((s) => s.groupId === selectedGroup.id)
    : undefined;

  const rosterRows = useMemo(() => {
    if (!selectedGroup) return [];
    const rows = buildOrgRoleRows(users, orgGroups, units).filter(
      (r) => r.groupId === selectedGroup.id,
    );
    const kw = rosterSearch.trim().toLowerCase();
    if (!kw) return rows;
    return rows.filter(
      (r) =>
        r.name.toLowerCase().includes(kw) ||
        r.staffId.toLowerCase().includes(kw) ||
        r.roleLabel.toLowerCase().includes(kw) ||
        r.workGroupName.toLowerCase().includes(kw),
    );
  }, [users, orgGroups, units, selectedGroup, rosterSearch]);

  // 左側清單每組人數／小組數：人數＝在該組或其工作小組持有任一角色的不重複人數。
  const groupCounts = useMemo(() => {
    const out = new Map<string, { members: number; workGroups: number }>();
    for (const g of groups) {
      const wgIds = new Set(workGroupsOf(workGroups, g.id).map((w) => w.id));
      const memberIds = new Set<string>();
      for (const u of users) {
        if (
          u.memberships.some(
            (m) => m.groupId === g.id || wgIds.has(m.groupId),
          )
        ) {
          memberIds.add(u.staffId);
        }
      }
      out.set(g.id, { members: memberIds.size, workGroups: wgIds.size });
    }
    return out;
  }, [groups, workGroups, users]);

  // 所屬單位（唯讀清單，由 units 反查 groupId；單位仍為一對多模型，不改）。
  const selectedUnits = useMemo(
    () =>
      selectedGroup
        ? units
            .filter((u) => u.groupId === selectedGroup.id)
            .sort((a, b) => a.name.localeCompare(b.name, "zh-Hant"))
        : [],
    [units, selectedGroup],
  );

  async function reloadAll() {
    await loadMaster();
    await loadUsers();
  }

  async function saveUserMemberships(target: UserRow, memberships: Membership[]) {
    const db = getFirebaseDb();
    await updateDoc(doc(db, "users", target.staffId), {
      memberships,
      groupIds: deriveGroupIds(memberships),
      roles: deriveStoredRoles(memberships, target.roles),
      ...auditFields(user!.staffId, false),
    });
  }

  async function handleAddRole(groupId: string, role: string, staffId: string) {
    const target = users.find((u) => u.staffId === staffId);
    if (!target || !user) return;
    // Q1 A：召集人一位——已有現任者且加入另一人時，先提示原因、確認後才取代。
    if (role === ORG_ROLE_CONVENER) {
      const check = checkConvenerReplacement(users, groupId, staffId);
      if (!check.ok) {
        if (!window.confirm(`${check.reason}\n\n確定由 ${maskName(target.name)}（${staffId}）取代嗎？`)) return;
        setBusy(true);
        setError("");
        try {
          for (const old of check.existing) {
            const oldRow = users.find((u) => u.staffId === old.staffId);
            if (!oldRow) continue;
            await saveUserMemberships(
              oldRow,
              removeRoleFromMembership(oldRow.memberships, groupId, role),
            );
          }
        } catch (cause) {
          setError(`取代現任召集人失敗：${toErrorMessage(cause)}`);
          setBusy(false);
          return;
        }
      }
    }
    setBusy(true);
    setError("");
    try {
      await saveUserMemberships(
        target,
        addRoleToMembership(target.memberships, groupId, role),
      );
      await reloadAll();
      onAction(`已將 ${maskName(target.name)}（${staffId}）設為「${groupNameOf(groupId)}」的${role === ORG_ROLE_REVIEWER ? WORKGROUP_MEMBER_LABEL : role}`);
    } catch (cause) {
      setError(`設定失敗：${toErrorMessage(cause)}（若為權限不足，請聯絡系統管理員協助設定）`);
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveRole(groupId: string, role: string, staffId: string) {
    const target = users.find((u) => u.staffId === staffId);
    if (!target || !user) return;
    if (
      !window.confirm(
        `確定移除 ${maskName(target.name)}（${staffId}）在「${groupNameOf(groupId)}」的「${role === ORG_ROLE_REVIEWER ? WORKGROUP_MEMBER_LABEL : role}」嗎？`,
      )
    )
      return;
    setBusy(true);
    setError("");
    try {
      await saveUserMemberships(
        target,
        removeRoleFromMembership(target.memberships, groupId, role),
      );
      await reloadAll();
      onAction(`已移除 ${maskName(target.name)}（${staffId}）的${role === ORG_ROLE_REVIEWER ? WORKGROUP_MEMBER_LABEL : role}`);
    } catch (cause) {
      setError(`移除失敗：${toErrorMessage(cause)}（若為權限不足，請聯絡系統管理員協助設定）`);
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateWorkGroup() {
    const name = newWorkGroupName.trim();
    if (!selectedGroup || !user) return;
    if (!name) {
      setError("請填寫工作小組名稱");
      return;
    }
    if (selectedWorkGroups.some((g) => g.name === name)) {
      setError(`工作小組「${name}」已存在`);
      return;
    }
    setBusy(true);
    setError("");
    try {
      await setDoc(doc(collection(getFirebaseDb(), "groups")), {
        name,
        parentGroupId: selectedGroup.id,
        ...auditFields(user.staffId, true),
      });
      setNewWorkGroupName("");
      await loadMaster();
      onAction(`已新增工作小組「${name}」（所屬品管組：${selectedGroup.name}）`);
    } catch (cause) {
      setError(`新增工作小組失敗：${toErrorMessage(cause)}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleRenameWorkGroup(wg: GroupRow) {
    const name = (renameDraft[wg.id] ?? wg.name).trim();
    if (!user) return;
    if (!name) {
      setError("工作小組名稱不可空白");
      return;
    }
    if (
      workGroupsOf(workGroups, wg.parentGroupId ?? "").some(
        (g) => g.id !== wg.id && g.name === name,
      )
    ) {
      setError(`工作小組「${name}」已存在`);
      return;
    }
    setBusy(true);
    setError("");
    try {
      await updateDoc(doc(getFirebaseDb(), "groups", wg.id), {
        name,
        ...auditFields(user.staffId, false),
      });
      setRenameDraft((cur) => {
        const next = { ...cur };
        delete next[wg.id];
        return next;
      });
      await loadMaster();
      onAction(`工作小組已更名為「${name}」`);
    } catch (cause) {
      setError(`更名失敗：${toErrorMessage(cause)}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteWorkGroup(wg: GroupRow) {
    if (!user) return;
    if (users.some((u) => u.memberships.some((m) => m.groupId === wg.id))) {
      onAction(`工作小組「${wg.name}」尚有成員（組長／組員），無法刪除（請先將成員移出）`);
      return;
    }
    if (!window.confirm(`確定刪除工作小組「${wg.name}」？此動作無法復原。`)) return;
    setBusy(true);
    setError("");
    try {
      await deleteDoc(doc(getFirebaseDb(), "groups", wg.id));
      await loadMaster();
      onAction(`工作小組「${wg.name}」已刪除`);
    } catch (cause) {
      setError(`刪除失敗：${toErrorMessage(cause)}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveReportChain(group: GroupRow) {
    if (!user) return;
    const chain = chainDraft[group.id] ?? normalizeReportChain(group.reportChain);
    const check = validateReportChain(chain);
    if (!check.ok) {
      setError(check.reason);
      return;
    }
    setBusy(true);
    setError("");
    try {
      await updateDoc(doc(getFirebaseDb(), "groups", group.id), {
        reportChain: chain,
        ...auditFields(user.staffId, false),
      });
      await loadMaster();
      onAction(`「${group.name}」呈報鏈已儲存：${chain.join(" → ")}`);
    } catch (cause) {
      setError(`儲存呈報鏈失敗：${toErrorMessage(cause)}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmMigration(group: { id: string; name: string }) {
    if (!user || !isAdmin) return;
    setBusy(true);
    setError("");
    try {
      const now = new Date().toISOString();
      await updateDoc(doc(getFirebaseDb(), "groups", group.id), {
        orgMigrationConfirmedAt: now,
        orgMigrationConfirmedBy: user.staffId,
        ...auditFields(user.staffId, false),
      });
      await loadMaster();
      onAction(`「${group.name}」組織架構建議名單已確認生效`);
    } catch (cause) {
      setError(`確認失敗：${toErrorMessage(cause)}`);
    } finally {
      setBusy(false);
    }
  }

  if (masterLoading) {
    return (
      <section className="panel">
        <p>組織架構載入中…</p>
      </section>
    );
  }
  if (masterLoadError) {
    return (
      <section className="panel">
        <div className="empty-state-block">
          <b>組織架構載入失敗</b>
          <p>{masterLoadError}</p>
        </div>
      </section>
    );
  }
  if (groups.length === 0) {
    return <EmptyState title="尚無品管組" description="請先在「品管組」頁籤新增品管組，再設定組織架構。" />;
  }

  const chainForSelected =
    chainDraft[selectedGroup?.id ?? ""] ??
    normalizeReportChain(selectedGroup?.reportChain);

  return (
    <div className="org-layout">
      {/* 左側品管組清單（點選切換，附每組人數／小組數）＋新增品管組按鈕。 */}
      <aside className="org-side panel" aria-label="品管組清單">
        <SectionTitle
          title="品管組"
          note="點左邊組別，右邊整組攤開。"
        />
        {isAdmin && (
          <button
            type="button"
            className="button button-primary button-sm org-side-add"
            onClick={() => {
              setTab("groups");
              openGroupCreate();
            }}
          >
            <Plus size={15} />
            新增品管組
          </button>
        )}
        <ul className="org-side-list">
          {groups.map((g) => {
            const counts = groupCounts.get(g.id) ?? { members: 0, workGroups: 0 };
            return (
              <li key={g.id}>
                <button
                  type="button"
                  className={`org-side-item${g.id === selectedGroupId ? " is-selected" : ""}`}
                  aria-current={g.id === selectedGroupId}
                  onClick={() => setSelectedGroupId(g.id)}
                >
                  <span className="org-side-name">{g.name}</span>
                  <span className="org-side-counts">
                    {counts.members} 人 · {counts.workGroups} 小組
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </aside>

      <div className="org-detail">
      <section className="panel">
        <SectionTitle
          title="組織架構"
          note="底層沿用人員 memberships＋角色名（Q6 A）；召集人一位（Q1 A），其餘可多位；工作小組是品管組的子群組、不跨組（Q5 A／Q2 A）。系統管理員可改全部，召集人只可改自己組（Q12 B），其餘人唯讀。"
        />
        <p className="settings-note">
          派案連動：文件／指標綁定工作小組 → 提出案時派給該小組組長收案 → 組長指派一位組員任審查員；在這裡改組長／成員，只影響之後的新案，進行中的案件不變。
        </p>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {users.length === 0 && (
          <p className="form-error" role="alert">
            人員清單讀取失敗{usersLoadError ? `：${usersLoadError}` : "（請確認權限後再試）"}；角色清單與指派功能暫不可用。
          </p>
        )}
        {!canEditSelected && (
          <p className="org-readonly-note">
            目前為唯讀：只有系統管理員、或此組召集人可修改此組組織架構。
          </p>
        )}
      </section>

      {selectedGroup && (
        <section className="panel">
          <SectionTitle title={`品管組幹部 — ${selectedGroup.name}`} />
          <div className="org-role-cards">
          <RoleAssignRow
            label="品管組召集人"
            hint="只設一位；選第二位時會提示取代現任者"
            holders={findGroupConveners(users, selectedGroup.id)}
            users={users}
            editable={canEditSelected}
            busy={busy}
            onAdd={(staffId) => void handleAddRole(selectedGroup.id, ORG_ROLE_CONVENER, staffId)}
            onRemove={(staffId) => void handleRemoveRole(selectedGroup.id, ORG_ROLE_CONVENER, staffId)}
          />
          <RoleAssignRow
            label="品管組副召集人"
            hint="可多位"
            holders={findGroupViceConveners(users, selectedGroup.id)}
            users={users}
            editable={canEditSelected}
            busy={busy}
            onAdd={(staffId) => void handleAddRole(selectedGroup.id, ORG_ROLE_VICE_CONVENER, staffId)}
            onRemove={(staffId) => void handleRemoveRole(selectedGroup.id, ORG_ROLE_VICE_CONVENER, staffId)}
          />
          <RoleAssignRow
            label="品管組執行幹事"
            hint="可多位"
            holders={findGroupOfficers(users, selectedGroup.id)}
            users={users}
            editable={canEditSelected}
            busy={busy}
            onAdd={(staffId) => void handleAddRole(selectedGroup.id, ORG_ROLE_OFFICER, staffId)}
            onRemove={(staffId) => void handleRemoveRole(selectedGroup.id, ORG_ROLE_OFFICER, staffId)}
          />
          </div>
        </section>
      )}

      {selectedGroup && (
        <section className="panel">
          <SectionTitle
            title={`工作小組 — ${selectedGroup.name}`}
            note="每組設組長（多位平行，任一位可接單／指派，Q3 B）、組員／審查員（多位）；一人可兼多組（Q4 C），同一案一人只能擔任一個角色。"
          />
          {selectedWorkGroups.length === 0 ? (
            <p className="org-role-empty">尚無工作小組，請新增。</p>
          ) : (
            selectedWorkGroups.map((wg) => (
              <div key={wg.id} className="org-workgroup">
                <div className="org-workgroup-head">
                  <input
                    className="text-input"
                    value={renameDraft[wg.id] ?? wg.name}
                    disabled={!canEditSelected || busy}
                    onChange={(event) =>
                      setRenameDraft((cur) => ({ ...cur, [wg.id]: event.target.value }))
                    }
                    aria-label="工作小組名稱"
                  />
                  {canEditSelected && (
                    <>
                      <button
                        type="button"
                        className="button button-outline button-sm"
                        disabled={busy || (renameDraft[wg.id] ?? wg.name).trim() === wg.name}
                        onClick={() => void handleRenameWorkGroup(wg)}
                      >
                        更名
                      </button>
                      <button
                        type="button"
                        className="button button-ghost button-sm"
                        disabled={busy}
                        onClick={() => void handleDeleteWorkGroup(wg)}
                      >
                        刪除
                      </button>
                    </>
                  )}
                </div>
                <p className="org-role-hint">
                  組長 {findWorkGroupLeaders(users, wg.id).length} 位、組員{" "}
                  {findWorkGroupMembers(users, wg.id).length} 位
                </p>
                <p className="org-role-hint">
                  呈報鏈：{resolveReportChain(selectedGroup, wg).join(" → ")}
                </p>
                <RoleAssignRow
                  label="組長（品管組組長）"
                  hint="多位平行，任一位可接單"
                  holders={findWorkGroupLeaders(users, wg.id)}
                  users={users}
                  editable={canEditSelected}
                  busy={busy}
                  onAdd={(staffId) => void handleAddRole(wg.id, ORG_ROLE_LEADER, staffId)}
                  onRemove={(staffId) => void handleRemoveRole(wg.id, ORG_ROLE_LEADER, staffId)}
                />
                <RoleAssignRow
                  label="組員／審查員"
                  hint="多位；底層角色名為「品管組審查員」"
                  holders={findWorkGroupMembers(users, wg.id)}
                  users={users}
                  editable={canEditSelected}
                  busy={busy}
                  onAdd={(staffId) => void handleAddRole(wg.id, ORG_ROLE_REVIEWER, staffId)}
                  onRemove={(staffId) => void handleRemoveRole(wg.id, ORG_ROLE_REVIEWER, staffId)}
                />
              </div>
            ))
          )}
          {canEditSelected && (
            <div className="org-role-row">
              <div className="org-role-head">
                <b>新增工作小組</b>
              </div>
              <span className="org-picker">
                <input
                  className="text-input"
                  value={newWorkGroupName}
                  disabled={busy}
                  placeholder="例如 審查第一小組"
                  onChange={(event) => setNewWorkGroupName(event.target.value)}
                  aria-label="新工作小組名稱"
                />
                <button
                  type="button"
                  className="button button-primary button-sm"
                  disabled={busy || !newWorkGroupName.trim()}
                  onClick={() => void handleCreateWorkGroup()}
                >
                  新增
                </button>
              </span>
            </div>
          )}
        </section>
      )}

      {selectedGroup && (
        <section className="panel">
          <SectionTitle
            title={`所屬單位 — ${selectedGroup.name}`}
            note="唯讀清單：由單位反查所屬品管組呈現（單位仍為一對多模型，一單位只屬一品管組；歸屬請到「單位」頁籤維護）。"
          />
          {selectedUnits.length === 0 ? (
            <p className="org-role-empty">尚無所屬單位。</p>
          ) : (
            <ul className="org-holder-list">
              {selectedUnits.map((u) => (
                <li key={u.code}>
                  {u.name}
                  {u.code ? `（${u.code}）` : ""}
                  {typeof u.memberCount === "number" ? ` · ${u.memberCount} 人` : ""}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {selectedGroup && (
        <section className="panel">
          <SectionTitle
            title={`呈報鏈設定 — ${selectedGroup.name}`}
            note="預設組員 → 組長 → 品管組召集人 → 副主任（Q13 B）；每組可設定（開關各層，順序固定為預設順序）。通知與逾期提醒本次不做，設定與找人邏輯已完整。"
          />
          <div className="org-chain">
            {REPORT_CHAIN_LEVELS.map((level) => {
              const checked = chainForSelected.includes(level);
              return (
                <label key={level} className="org-chain-item">
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={!canEditSelected || busy}
                    onChange={(event) => {
                      const next = event.target.checked
                        ? [...REPORT_CHAIN_LEVELS].filter(
                            (l) => chainForSelected.includes(l) || l === level,
                          )
                        : chainForSelected.filter((l) => l !== level);
                      setChainDraft((cur) => ({ ...cur, [selectedGroup.id]: next }));
                    }}
                  />
                  {level}
                </label>
              );
            })}
          </div>
          {canEditSelected && (
            <button
              type="button"
              className="button button-primary button-sm"
              disabled={busy}
              onClick={() => void handleSaveReportChain(selectedGroup)}
            >
              儲存呈報鏈
            </button>
          )}
          <p className="org-role-hint">
            目前生效：{resolveReportChain(selectedGroup).join(" → ")}
          </p>
        </section>
      )}

      {selectedGroup && selectedSuggestion && (
        <section className="panel">
          <SectionTitle
            title={`舊資料遷移建議 — ${selectedGroup.name}`}
            note="系統依現有 memberships 算出建議名單（Q7 C）；管理員逐組確認後才生效，未確認前維持現況，不自動全量寫入。"
          />
          {selectedSuggestion.warnings.map((w) => (
            <p key={w} className="form-error" role="alert">
              {w}
            </p>
          ))}
          <ul className="org-holder-list">
            <li>
              召集人候選：
              {selectedSuggestion.conveners.length > 0
                ? selectedSuggestion.conveners
                    .map((u) => `${maskName(u.name)}（${u.staffId}）`)
                    .join("、")
                : "無"}
            </li>
            <li>
              副召集人候選：
              {selectedSuggestion.viceConveners.length > 0
                ? selectedSuggestion.viceConveners
                    .map((u) => `${maskName(u.name)}（${u.staffId}）`)
                    .join("、")
                : "無"}
            </li>
            <li>
              執行幹事候選：
              {selectedSuggestion.officers.length > 0
                ? selectedSuggestion.officers
                    .map((u) => `${maskName(u.name)}（${u.staffId}）`)
                    .join("、")
                : "無"}
            </li>
            <li>
              未歸屬工作小組的組長：
              {selectedSuggestion.leadersWithoutWorkGroup.length > 0
                ? selectedSuggestion.leadersWithoutWorkGroup
                    .map((u) => `${maskName(u.name)}（${u.staffId}）`)
                    .join("、")
                : "無"}
            </li>
          </ul>
          {selectedSuggestion.confirmed ? (
            <p className="org-role-hint">
              已確認生效（{selectedSuggestion.confirmedBy || "—"}，{selectedSuggestion.confirmedAt || "—"}）。
            </p>
          ) : (
            <p className="org-role-hint">尚未確認：此組組織架構維持現況。</p>
          )}
          {isAdmin && (
            <button
              type="button"
              className="button button-primary button-sm"
              disabled={busy}
              onClick={() => void handleConfirmMigration(selectedGroup)}
            >
              {selectedSuggestion.confirmed ? "重新確認生效" : "確認生效"}
            </button>
          )}
          {!isAdmin && (
            <p className="org-role-hint">遷移確認限系統管理員。</p>
          )}
        </section>
      )}

      <section className="panel data-panel list-panel">
        <SectionTitle
          title={`成員與角色表${selectedGroup ? ` — ${selectedGroup.name}` : ""}`}
          note="一人兼多組時一人多列（Q11 B）。「組長」有三種：角色「品管組組長」（工作小組組長）、職稱「組長」、七關關卡名「組長」，此表只列角色。點姓名可跳到人員頁。"
        />
        <div className="form-field">
          <label className="field-label">搜尋成員</label>
          <input
            className="text-input"
            value={rosterSearch}
            onChange={(event) => setRosterSearch(event.target.value)}
            placeholder="輸入姓名、職編、角色或工作小組搜尋"
            aria-label="搜尋成員"
          />
        </div>
        {rosterRows.length === 0 ? (
          <p className="org-role-empty">尚無組織架構角色資料。</p>
        ) : (
          <div className="table-scroll">
            <table className="permission-table">
              <thead>
                <tr>
                  <th>姓名</th>
                  <th>職編</th>
                  <th>單位</th>
                  <th>角色</th>
                  <th>工作小組</th>
                </tr>
              </thead>
              <tbody>
                {rosterRows.map((row) => (
                  <tr key={`${row.staffId}-${row.groupId}-${row.workGroupId}-${row.role}`}>
                    <td>
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => {
                          setTab("users");
                          setUserView({ kind: "edit", staffId: row.staffId });
                        }}
                      >
                        {maskName(row.name)}
                      </button>
                    </td>
                    <td>{row.staffId}</td>
                    <td>{row.unitName || "—"}</td>
                    <td>{row.roleLabel}</td>
                    <td>{row.workGroupName || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      </div>
    </div>
  );
}
