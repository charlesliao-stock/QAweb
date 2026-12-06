/**
 * 組織架構頁籤（2026-12-05，Q1–Q13 定案實作；2026-12-06 改版）：
 *
 * - 2026-12-06：單位管理併入「三、所屬單位」（不再有獨立單位頁籤／入口，
 *   也不做舊資料遷移建議；舊單位資料保留不刪、不自動遷移）。
 * - 右側三方塊：幹部（淡藍）／工作小組（淡綠）／所屬單位（淡黃），
 *   皆可編輯（新增／勾選刪除），角色表比照角色設定 UI，
 *   欄位為角色、單位、職編、人名；新增人員時指定角色。
 * - 每品管組可設召集人（一位，Q1 A）、副召集人／執行幹事（多位）；
 *   可新增多個工作小組（groups 文件加 parentGroupId，Q5 A），每組設組長／組員（多位）。
 * - 底層沿用 memberships＋角色名（Q6 A），不另建 convenerIds 等欄位：
 *   此頁的設定操作＝改寫目標人員 users 文件的 memberships（同步 groupIds／roles 衍生欄）。
 * - 權限（Q12 B）：系統管理員可改全部；召集人只可改自己組（其他組唯讀）；其餘人唯讀。
 *   注意：users 寫入的 rules 仍限管理員（見 firestore.rules 說明），召集人改自己組時
 *   若寫入被 rules 擋下，會顯示錯誤並請聯絡系統管理員（推版前待確認事項）。
 * - 角色清單一人多列（Q11 B）。
 * - 呈報鏈通知與逾期提醒本次不做（TODO 見 orgStructure.ts）。
 */
import { useEffect, useId, useMemo, useState } from "react";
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
import type { GroupRow, PreviewRow, UnitRow, UserRow } from "../model/types";
import { BatchImporter } from "../components/BatchImporter";
import { UNIT_HEADER, UNIT_SAMPLE } from "../importers/samples";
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
  normalizeReportChain,
  orgRoleShortLabel,
  removeRoleFromMembership,
  resolveReportChain,
  validateReportChain,
  workGroupsOf,
  type OrgGroupInput,
  type OrgRoleRow,
} from "../../../lib/orgStructure";

/** 幹部層級角色選項（新增／逐筆改角色用；顯示短名）。 */
const OFFICER_ROLE_OPTIONS = [
  { value: ORG_ROLE_CONVENER, label: "召集人" },
  { value: ORG_ROLE_VICE_CONVENER, label: "副召集人" },
  { value: ORG_ROLE_OFFICER, label: "執行幹事" },
] as const;

/** 工作小組層級角色選項（新增／逐筆改角色用；顯示短名）。 */
const WORKGROUP_ROLE_OPTIONS = [
  { value: ORG_ROLE_LEADER, label: "組長" },
  { value: ORG_ROLE_REVIEWER, label: "組員" },
] as const;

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

/* ================= 角色表（幹部／工作小組共用；比照角色設定 UI） ================= */

type OrgRoleTableRow = Pick<
  OrgRoleRow,
  "staffId" | "name" | "unitCode" | "unitName" | "role"
>;

function OrgRoleTable({
  rows,
  roleOptions,
  users,
  editable,
  busy,
  onAdd,
  onChangeRole,
  onRemoveOne,
  onRemoveSelected,
}: {
  rows: OrgRoleTableRow[];
  roleOptions: readonly { value: string; label: string }[];
  users: UserRow[];
  editable: boolean;
  busy: boolean;
  onAdd: (staffId: string, role: string) => void;
  onChangeRole: (staffId: string, oldRole: string, newRole: string) => void;
  onRemoveOne: (staffId: string, role: string) => void;
  onRemoveSelected: (items: { staffId: string; role: string }[]) => void;
}) {
  const [checked, setChecked] = useState<string[]>([]);
  const [addRole, setAddRole] = useState(roleOptions[0]?.value ?? "");
  const addRoleId = useId();
  const rowKey = (row: OrgRoleTableRow) => `${row.staffId}|${row.role}`;
  const allChecked = rows.length > 0 && rows.every((r) => checked.includes(rowKey(r)));
  // 新增排除：已持有「本次指定角色」者不列入挑選（同一人可兼多角，僅同角色不重複加入）。
  const excludeStaffIds = rows
    .filter((r) => r.role === addRole)
    .map((r) => r.staffId);

  return (
    <div>
      {rows.length === 0 ? (
        <p className="org-role-empty">尚未設定</p>
      ) : (
        <>
          <div className="table-scroll">
            <table className="permission-table">
              <thead>
                <tr>
                  <th style={{ width: 36 }}>
                    <input
                      type="checkbox"
                      checked={allChecked}
                      disabled={!editable || busy}
                      onChange={(event) =>
                        setChecked(
                          event.target.checked ? rows.map(rowKey) : [],
                        )
                      }
                      aria-label="全選"
                    />
                  </th>
                  <th>角色</th>
                  <th>單位</th>
                  <th>職編</th>
                  <th>人名</th>
                  {editable && <th>操作</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={rowKey(row)}>
                    <td>
                      <input
                        type="checkbox"
                        checked={checked.includes(rowKey(row))}
                        disabled={!editable || busy}
                        onChange={(event) =>
                          setChecked((prev) =>
                            event.target.checked
                              ? [...prev, rowKey(row)]
                              : prev.filter((x) => x !== rowKey(row)),
                          )
                        }
                        aria-label={`選擇 ${row.staffId} 的${orgRoleShortLabel(row.role)}`}
                      />
                    </td>
                    <td>
                      {editable ? (
                        <select
                          className="text-input org-role-select"
                          value={row.role}
                          disabled={busy}
                          onChange={(event) =>
                            onChangeRole(row.staffId, row.role, event.target.value)
                          }
                          aria-label={`${maskName(row.name)}的角色`}
                        >
                          {roleOptions.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                      ) : (
                        orgRoleShortLabel(row.role)
                      )}
                    </td>
                    <td>{row.unitName || row.unitCode || "—"}</td>
                    <td>{row.staffId}</td>
                    <td>{maskName(row.name)}</td>
                    {editable && (
                      <td>
                        <button
                          type="button"
                          className="text-button"
                          disabled={busy}
                          onClick={() => onRemoveOne(row.staffId, row.role)}
                        >
                          移除
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {editable && (
            <div className="form-actions">
              <button
                type="button"
                className="button button-outline"
                disabled={checked.length === 0 || busy}
                onClick={() => {
                  const items = checked
                    .map((key) => {
                      const [staffId, role] = key.split("|");
                      return { staffId, role };
                    })
                    .filter((item) => item.staffId && item.role);
                  onRemoveSelected(items);
                  setChecked([]);
                }}
              >
                移除所選（{checked.length}）
              </button>
            </div>
          )}
        </>
      )}
      {editable && (
        <div className="org-add-row">
          <label className="field-label" htmlFor={addRoleId}>
            新增人員（先選角色，再輸入職編或姓名點選加入）
          </label>
          <span className="org-add-controls">
            <select
              id={addRoleId}
              className="text-input org-role-select"
              value={addRole}
              disabled={busy}
              onChange={(event) => setAddRole(event.target.value)}
              aria-label="指定角色"
            >
              {roleOptions.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            <PersonPicker
              users={users}
              excludeStaffIds={excludeStaffIds}
              disabled={busy}
              onPick={(staffId) => onAdd(staffId, addRole)}
            />
          </span>
        </div>
      )}
    </div>
  );
}

/* ================= 所屬單位矩陣（每格寬 200px，不列人數） ================= */

function OrgUnitMatrix({
  groupId,
  units,
  editable,
  busy,
  onAddUnits,
  onRemoveUnits,
  onCreateUnit,
  onEditUnit,
  onOpenUnitMembers,
  validateUnitRows,
  importUnitRows,
  loadMaster,
  onAction,
}: {
  groupId: string;
  units: UnitRow[];
  editable: boolean;
  busy: boolean;
  onAddUnits: (groupId: string, codes: string[]) => void;
  onRemoveUnits: (groupId: string, codes: string[]) => void;
  onCreateUnit: () => void;
  onEditUnit: (code: string) => void;
  onOpenUnitMembers: (code: string) => void;
  validateUnitRows: (rows: string[][]) => Promise<PreviewRow[]>;
  importUnitRows: (rows: PreviewRow[]) => Promise<string | void>;
  loadMaster: () => Promise<void> | void;
  onAction: (message: string) => void;
}) {
  const [checked, setChecked] = useState<string[]>([]);
  const [addSearch, setAddSearch] = useState("");
  const [addChecked, setAddChecked] = useState<string[]>([]);

  const selectedUnits = useMemo(
    () =>
      units
        .filter((u) => u.groupId === groupId)
        .sort((a, b) => a.name.localeCompare(b.name, "zh-Hant")),
    [units, groupId],
  );
  // 勾選只保留仍屬此組的單位（移出後自動清除；取消確認時保留）。
  useEffect(() => {
    setChecked((prev) =>
      prev.filter((code) => selectedUnits.some((u) => u.code === code)),
    );
  }, [selectedUnits]);

  const candidates = useMemo(() => {
    const kw = addSearch.trim().toLowerCase();
    if (!kw) return [];
    return units
      .filter(
        (u) =>
          u.groupId !== groupId &&
          (u.code.toLowerCase().includes(kw) ||
            u.name.toLowerCase().includes(kw)),
      )
      .slice(0, 20);
  }, [units, groupId, addSearch]);

  return (
    <div>
      {selectedUnits.length === 0 ? (
        <p className="org-role-empty">尚無所屬單位。</p>
      ) : (
        <>
          <div className="org-unit-matrix">
            {selectedUnits.map((u) => (
              <div key={u.code} className="org-unit-cell">
                <label className="org-unit-cell-main">
                  <input
                    type="checkbox"
                    checked={checked.includes(u.code)}
                    disabled={!editable || busy}
                    onChange={(event) =>
                      setChecked((prev) =>
                        event.target.checked
                          ? [...prev, u.code]
                          : prev.filter((x) => x !== u.code),
                      )
                    }
                    aria-label={`選擇 ${u.name}`}
                  />
                  <span className="org-unit-cell-text">
                    <span className="org-unit-cell-name">{u.name}</span>
                    <span className="org-unit-cell-code">{u.code}</span>
                  </span>
                </label>
                <span className="org-unit-cell-actions">
                  <button
                    type="button"
                    className="text-button"
                    disabled={!editable || busy}
                    onClick={() => onEditUnit(u.code)}
                  >
                    編輯
                  </button>
                  <button
                    type="button"
                    className="text-button"
                    disabled={!editable || busy}
                    onClick={() => onOpenUnitMembers(u.code)}
                  >
                    成員管理
                  </button>
                </span>
              </div>
            ))}
          </div>
          {editable && (
            <div className="form-actions">
              <button
                type="button"
                className="button button-outline"
                disabled={checked.length === 0 || busy}
                onClick={() => onRemoveUnits(groupId, [...checked])}
              >
                移出所選（{checked.length}）
              </button>
            </div>
          )}
        </>
      )}
      {editable && (
        <>
          <div className="form-field" style={{ maxWidth: 320 }}>
            <label className="field-label">加入單位（由單位主檔選取）</label>
            <input
              className="text-input"
              value={addSearch}
              disabled={busy}
              placeholder="輸入單位代號或名稱搜尋"
              onChange={(event) => setAddSearch(event.target.value)}
              aria-label="搜尋單位加入"
            />
          </div>
          {addSearch.trim() !== "" &&
            (candidates.length === 0 ? (
              <p className="settings-note">
                無符合的單位（已屬此組者不列出）。
              </p>
            ) : (
              <>
                <div className="table-scroll">
                  <table className="permission-table">
                    <thead>
                      <tr>
                        <th style={{ width: 36 }}>
                          <input
                            type="checkbox"
                            checked={
                              candidates.length > 0 &&
                              candidates.every((u) =>
                                addChecked.includes(u.code),
                              )
                            }
                            onChange={(event) =>
                              setAddChecked(
                                event.target.checked
                                  ? candidates.map((u) => u.code)
                                  : [],
                              )
                            }
                            aria-label="全選"
                          />
                        </th>
                        <th>單位代號</th>
                        <th>單位名稱</th>
                        <th>目前所屬品管組</th>
                      </tr>
                    </thead>
                    <tbody>
                      {candidates.map((u) => (
                        <tr key={u.code}>
                          <td>
                            <input
                              type="checkbox"
                              checked={addChecked.includes(u.code)}
                              onChange={(event) =>
                                setAddChecked((prev) =>
                                  event.target.checked
                                    ? [...prev, u.code]
                                    : prev.filter((x) => x !== u.code),
                                )
                              }
                              aria-label={`選擇 ${u.code}`}
                            />
                          </td>
                          <td>{u.code}</td>
                          <td>{u.name}</td>
                          <td>{u.groupName || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="form-actions">
                  <button
                    type="button"
                    className="button button-primary"
                    disabled={addChecked.length === 0 || busy}
                    onClick={() => {
                      onAddUnits(groupId, [...addChecked]);
                      setAddChecked([]);
                      setAddSearch("");
                    }}
                  >
                    加入所選（{addChecked.length}）
                  </button>
                </div>
              </>
            ))}
          <div className="form-actions">
            <button
              type="button"
              className="button button-outline"
              disabled={busy}
              onClick={onCreateUnit}
            >
              新增單位
            </button>
            <BatchImporter
              sampleBaseName="單位範例"
              sampleRows={UNIT_SAMPLE}
              header={UNIT_HEADER}
              validateRows={validateUnitRows}
              importRows={importUnitRows}
              sampleNote="範本欄位：單位代號、單位名稱、所屬品管組；匯入後再於上方搜尋勾選加入此品管組。"
              onDone={() => loadMaster()}
              onAction={onAction}
            />
          </div>
        </>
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
    onOpenMemberPage,
    groupNameOf,
    usersLoadError,
    masterLoading,
    masterLoadError,
    openGroupCreate,
    openUnitCreate,
    openUnitEdit,
    setTab,
    setUserView,
    setUnitForm,
    validateUnitRows,
    importUnitRows,
    handleGroupUnitsAdd,
    handleGroupUnitsRemove,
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

  // 本組組織角色列（不經下方搜尋框篩選）：幹部＝品管組層級列，工作小組＝各小組列。
  const orgRows = useMemo(
    () =>
      selectedGroup
        ? buildOrgRoleRows(users, orgGroups, units).filter(
            (r) => r.groupId === selectedGroup.id,
          )
        : [],
    [users, orgGroups, units, selectedGroup],
  );
  const officerRows = orgRows.filter((r) => r.workGroupId === "");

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

  /** 逐筆改角色（角色欄下拉）：改為召集人時沿用 Q1 A 取代確認。 */
  async function handleChangeOrgRole(
    groupId: string,
    staffId: string,
    oldRole: string,
    newRole: string,
  ) {
    const target = users.find((u) => u.staffId === staffId);
    if (!target || !user || oldRole === newRole) return;
    if (newRole === ORG_ROLE_CONVENER) {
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
              removeRoleFromMembership(oldRow.memberships, groupId, newRole),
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
      const next = addRoleToMembership(
        removeRoleFromMembership(target.memberships, groupId, oldRole),
        groupId,
        newRole,
      );
      await saveUserMemberships(target, next);
      await reloadAll();
      onAction(
        `已將 ${maskName(target.name)}（${staffId}）在「${groupNameOf(groupId)}」的角色由「${orgRoleShortLabel(oldRole)}」改為「${orgRoleShortLabel(newRole)}」`,
      );
    } catch (cause) {
      setError(`變更角色失敗：${toErrorMessage(cause)}（若為權限不足，請聯絡系統管理員協助設定）`);
    } finally {
      setBusy(false);
    }
  }

  /** 勾選批次移除（只移除勾選的角色列，不動該人其他角色）。 */
  async function handleBatchRemoveOrgRoles(
    groupId: string,
    items: { staffId: string; role: string }[],
  ) {
    if (items.length === 0 || !user) return;
    if (
      !window.confirm(
        `確定移除所選 ${items.length} 筆在「${groupNameOf(groupId)}」的組織角色嗎？`,
      )
    )
      return;
    setBusy(true);
    setError("");
    try {
      const byStaff = new Map<string, string[]>();
      for (const item of items) {
        const roles = byStaff.get(item.staffId) ?? [];
        if (!roles.includes(item.role)) roles.push(item.role);
        byStaff.set(item.staffId, roles);
      }
      for (const [staffId, roles] of byStaff) {
        const target = users.find((u) => u.staffId === staffId);
        if (!target) continue;
        let next = target.memberships;
        for (const role of roles) {
          next = removeRoleFromMembership(next, groupId, role);
        }
        await saveUserMemberships(target, next);
      }
      await reloadAll();
      onAction(`已移除 ${items.length} 筆在「${groupNameOf(groupId)}」的組織角色`);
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

  /** 所屬單位「新增單位」：開單位表單，預設歸屬目前品管組（存檔後直接列入）。 */
  function handleCreateUnitForGroup() {
    if (!selectedGroup || !user) return;
    openUnitCreate();
    setUnitForm((prev) => ({ ...prev, groupId: selectedGroup.id }));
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
      {/* 左側品管組清單（點選切換，附每組小組數／成員數）＋新增品管組按鈕。 */}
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
                    工作小組{counts.workGroups}個，成員{counts.members}人
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </aside>

      <div className="org-detail">
      <section className="panel">
        <SectionTitle title="組織架構" />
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
        <section className="panel org-block-officers">
          <SectionTitle
            title={`一、幹部 — ${selectedGroup.name}`}
            note="新增時指定角色；召集人只設一位，選第二位時會提示取代現任者。"
          />
          <OrgRoleTable
            rows={officerRows}
            roleOptions={OFFICER_ROLE_OPTIONS}
            users={users}
            editable={canEditSelected}
            busy={busy}
            onAdd={(staffId, role) => void handleAddRole(selectedGroup.id, role, staffId)}
            onChangeRole={(staffId, oldRole, newRole) => void handleChangeOrgRole(selectedGroup.id, staffId, oldRole, newRole)}
            onRemoveOne={(staffId, role) => void handleRemoveRole(selectedGroup.id, role, staffId)}
            onRemoveSelected={(items) => void handleBatchRemoveOrgRoles(selectedGroup.id, items)}
          />
        </section>
      )}

      {selectedGroup && (
        <section className="panel org-block-workgroups">
          <SectionTitle
            title={`二、工作小組 — ${selectedGroup.name}`}
            note="一個工作小組一個方塊；在方塊內新增組長、組員。"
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
                  呈報鏈：{resolveReportChain(selectedGroup, wg).join(" → ")}
                </p>
                <OrgRoleTable
                  rows={orgRows.filter((r) => r.workGroupId === wg.id)}
                  roleOptions={WORKGROUP_ROLE_OPTIONS}
                  users={users}
                  editable={canEditSelected}
                  busy={busy}
                  onAdd={(staffId, role) => void handleAddRole(wg.id, role, staffId)}
                  onChangeRole={(staffId, oldRole, newRole) => void handleChangeOrgRole(wg.id, staffId, oldRole, newRole)}
                  onRemoveOne={(staffId, role) => void handleRemoveRole(wg.id, role, staffId)}
                  onRemoveSelected={(items) => void handleBatchRemoveOrgRoles(wg.id, items)}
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
        <section className="panel org-block-units">
          <SectionTitle
            title={`三、所屬單位 — ${selectedGroup.name}`}
            note="單位來源為單位主檔：搜尋勾選加入，或匯入後再選取；不列人數。"
          />
          <OrgUnitMatrix
            groupId={selectedGroup.id}
            units={units}
            editable={canEditSelected}
            busy={busy}
            onAddUnits={(gid, codes) => void handleGroupUnitsAdd(gid, codes)}
            onRemoveUnits={(gid, codes) => void handleGroupUnitsRemove(gid, codes)}
            onCreateUnit={handleCreateUnitForGroup}
            onEditUnit={(code) => openUnitEdit(code)}
            onOpenUnitMembers={(code) =>
              onOpenMemberPage?.({ kind: "unit", id: code })
            }
            validateUnitRows={validateUnitRows}
            importUnitRows={importUnitRows}
            loadMaster={loadMaster}
            onAction={onAction}
          />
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
