/**
 * 人員獨立頁（v1.89.43，拆自三頁籤制「人員」頁籤）：
 * 全員清單與角色總覽，一人兼多組／多角時一人多列；點姓名可編輯人員資料；
 * 組織角色請在「品管組」頁的組織架構中設定。
 * 七向篩選（品管組／工作小組／單位／角色／職稱／狀態／關鍵字）：改動只改草稿，
 * 按「搜尋」才套用（沿用文件管理查詢後顯示的做法）；計數隨篩選結果更新。
 * 人員建立／停用／啟用／刪除保留（舊人員清單的管理功能併入此表）；
 * 刪除須輸入「刪除」二字確認（Q7 B），不可刪除自己。
 * 人員批次匯入列（v1.89.43 拆頁遺漏，v1.89.43 補回掛載）。
 * 篩選草稿與已套用篩選切頁保留（Q5 A，見 model/pageUiState）。
 */
import { useEffect, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import {
  FilterPanel,
  FormSelect,
  FilterSearchField,
  Modal,
  SectionTitle,
} from "../../../components/ui";
import { maskName } from "../../../lib/mask";
import { ADVANCED_LEVELS } from "../../../lib/orgStructure";
import {
  buildOrgRoleRows,
  orgRoleShortLabel,
  workGroupsOf,
  type OrgGroupInput,
  type OrgRoleRow,
} from "../../../lib/orgStructure";
import type { GroupsCtx } from "../hooks/useGroupsCtx";
import type { UserRow } from "../model/types";
import { UserImportBar } from "./users/UserImportBar";
import {
  EMPTY_PEOPLE_FILTER,
  groupsPageUiState,
  type PeopleFilter,
} from "../model/pageUiState";

/** 組織角色篩選選項（短名；「無角色」篩尚無任何組織角色者）。 */
const ROLE_FILTER_OPTIONS = ["召集人", "副召集人", "執行幹事", "組長", "組員"] as const;

export function PeopleTab({ ctx }: { ctx: GroupsCtx }) {
  const {
    groups,
    workGroups,
    users,
    units,
    titles,
    isAdmin,
    loadUsers,
    openUserCreate,
    openUserEdit,
    handleToggleStatus,
    handleUserDelete,
    roleMeta,
    onOpenMemberPage,
  } = ctx;
  // 草稿篩選（改動不立即套用）與已套用篩選（按「搜尋」才更新）。
  // v1.89.43 Q5 A：以快取為初始值、異動同步寫回快取，切頁回來篩選條件還在。
  const [draft, setDraft] = useState<PeopleFilter>({
    ...groupsPageUiState.peopleDraft,
  });
  const [applied, setApplied] = useState<PeopleFilter>({
    ...groupsPageUiState.peopleApplied,
  });
  useEffect(() => {
    groupsPageUiState.peopleDraft = draft;
  }, [draft]);
  useEffect(() => {
    groupsPageUiState.peopleApplied = applied;
  }, [applied]);

  // 人員清單是總覽的來源；管理員掛載時已預載，非管理員在此補載。
  useEffect(() => {
    if (users.length === 0) void loadUsers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const orgGroups: OrgGroupInput[] = useMemo(
    () => [...groups, ...workGroups],
    [groups, workGroups],
  );
  const userById = useMemo(
    () => new Map(users.map((u) => [u.staffId, u])),
    [users],
  );
  // v1.89.43 Q7 B：刪除確認（輸入「刪除」二字才放行；不可刪除自己由 handler 擋）。
  const [deleteTarget, setDeleteTarget] = useState<UserRow | null>(null);
  const [deleteInput, setDeleteInput] = useState("");
  function openDeleteConfirm(person: UserRow) {
    setDeleteTarget(person);
    setDeleteInput("");
  }
  function closeDeleteConfirm() {
    setDeleteTarget(null);
    setDeleteInput("");
  }

  // 工作小組選項隨品管組連動：選了品管組只列其小組，未選則列全部小組。
  const draftWorkGroupOptions = useMemo(
    () =>
      draft.groupId
        ? workGroupsOf(workGroups, draft.groupId)
        : [...workGroups].sort((a, b) =>
            a.name.localeCompare(b.name, "zh-Hant"),
          ),
    [draft.groupId, workGroups],
  );

  // 全員清單與角色總覽（一人多列）：有組織角色者逐角色列出；尚無任何
  // 組織角色者亦列一列（角色「—」），點姓名即可編輯。
  // v1.89.43 Q5：角色分類改讀 roles 集合（roleMeta 供 scope 判定）。
  const rows: OrgRoleRow[] = useMemo(() => {
    const roster = buildOrgRoleRows(users, orgGroups, units, roleMeta);
    const withRole = new Set(roster.map((r) => r.staffId));
    const extra: OrgRoleRow[] = users
      .filter((u) => !withRole.has(u.staffId))
      .map((u) => ({
        groupId: "",
        groupName: "—",
        workGroupId: "",
        workGroupName: "—",
        unitCode: u.unitCode,
        unitName: units.find((x) => x.code === u.unitCode)?.name ?? u.unitCode,
        staffId: u.staffId,
        name: u.name,
        title: u.title ?? "",
        role: "",
        roleLabel: "—",
      }));
    return [...roster, ...extra];
  }, [users, orgGroups, units, roleMeta]);

  const visibleRows = useMemo(() => {
    const kw = applied.keyword.trim().toLowerCase();
    return rows.filter((r) => {
      if (applied.groupId && r.groupId !== applied.groupId) return false;
      if (applied.workGroupId && r.workGroupId !== applied.workGroupId)
        return false;
      if (applied.unitCode && r.unitCode !== applied.unitCode) return false;
      if (applied.role === "none") {
        if (r.role) return false;
      } else if (
        applied.role &&
        orgRoleShortLabel(r.role) !== applied.role
      ) {
        return false;
      }
      if (applied.title && r.title !== applied.title) return false;
      // v1.89.72：進階層級篩選（""＝全部、"未填"＝未填者、其餘＝該層級）。
      if (applied.advancedLevel) {
        const level = userById.get(r.staffId)?.advancedLevel ?? "";
        if (applied.advancedLevel === "未填") {
          if (level) return false;
        } else if (level !== applied.advancedLevel) {
          return false;
        }
      }
      // v1.89.43：狀態篩選（在職／停用；一人多列時整人一起篩）。
      if (
        applied.status &&
        (userById.get(r.staffId)?.status ?? "在職") !== applied.status
      )
        return false;
      if (
        kw &&
        !(
          r.name.toLowerCase().includes(kw) ||
          r.staffId.toLowerCase().includes(kw)
        )
      )
        return false;
      return true;
    });
  }, [rows, applied, userById]);

  const hasDraftFilter = Object.values(draft).some((v) => v !== "");
  const hasAppliedFilter = Object.values(applied).some((v) => v !== "");

  function applySearch() {
    setApplied(draft);
  }

  function clearFilter() {
    setDraft(EMPTY_PEOPLE_FILTER);
    setApplied(EMPTY_PEOPLE_FILTER);
  }

  return (
    <section className="panel data-panel list-panel">
      <SectionTitle
        title="人員"
        note="全員清單與角色總覽：一人兼多組／多角時一人多列；點姓名可編輯人員資料。組織角色請在「品管組」頁的組織架構中設定。"
        action={
          isAdmin ? (
            <button
              type="button"
              className="button button-primary button-sm"
              onClick={openUserCreate}
            >
              <Plus size={15} />
              新增人員
            </button>
          ) : undefined
        }
      />
      <UserImportBar ctx={ctx} />
      <FilterPanel
        actions={
          (hasDraftFilter || hasAppliedFilter) && (
            <button
              type="button"
              className="button button-outline button-sm"
              onClick={clearFilter}
            >
              清除篩選
            </button>
          )
        }
      >
        <FormSelect
          label="品管組"
          value={draft.groupId}
          aria-label="依品管組篩選人員"
          onChange={(event) =>
            setDraft((prev) => ({
              ...prev,
              groupId: event.target.value,
              workGroupId: "",
            }))
          }
        >
          <option value="">全部品管組</option>
          {groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </FormSelect>
        <FormSelect
          label="工作小組"
          value={draft.workGroupId}
          aria-label="依工作小組篩選人員"
          onChange={(event) =>
            setDraft((prev) => ({ ...prev, workGroupId: event.target.value }))
          }
        >
          <option value="">全部工作小組</option>
          {draftWorkGroupOptions.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </FormSelect>
        <FormSelect
          label="單位"
          value={draft.unitCode}
          aria-label="依單位篩選人員"
          onChange={(event) =>
            setDraft((prev) => ({ ...prev, unitCode: event.target.value }))
          }
        >
          <option value="">全部單位</option>
          {units.map((unit) => (
            <option key={unit.code} value={unit.code}>
              {unit.name}（{unit.code}）
            </option>
          ))}
        </FormSelect>
        <FormSelect
          label="角色"
          value={draft.role}
          aria-label="依角色篩選人員"
          onChange={(event) =>
            setDraft((prev) => ({ ...prev, role: event.target.value }))
          }
        >
          <option value="">全部角色</option>
          {ROLE_FILTER_OPTIONS.map((role) => (
            <option key={role} value={role}>
              {role}
            </option>
          ))}
          <option value="none">無角色</option>
        </FormSelect>
        <FormSelect
          label="職稱"
          value={draft.title}
          aria-label="依職稱篩選人員"
          onChange={(event) =>
            setDraft((prev) => ({ ...prev, title: event.target.value }))
          }
        >
          <option value="">全部職稱</option>
          {titles.map((t) => (
            <option key={t.id} value={t.name}>
              {t.name}
            </option>
          ))}
        </FormSelect>
        <FormSelect
          label="進階層級"
          value={draft.advancedLevel}
          aria-label="依進階層級篩選人員"
          onChange={(event) =>
            setDraft((prev) => ({ ...prev, advancedLevel: event.target.value }))
          }
        >
          <option value="">全部進階層級</option>
          <option value="未填">未填</option>
          {ADVANCED_LEVELS.map((level) => (
            <option key={level} value={level}>
              {level}
            </option>
          ))}
        </FormSelect>
        <FormSelect
          label="狀態"
          value={draft.status}
          aria-label="依狀態篩選人員"
          onChange={(event) =>
            setDraft((prev) => ({ ...prev, status: event.target.value }))
          }
        >
          <option value="">全部狀態</option>
          <option value="在職">在職</option>
          <option value="停用">停用</option>
        </FormSelect>
        <FilterSearchField
          label="人員關鍵字"
          placeholder="搜尋姓名、職編"
          value={draft.keyword}
          onChange={(value) =>
            setDraft((prev) => ({ ...prev, keyword: value }))
          }
          onSearch={applySearch}
        />
      </FilterPanel>
      <p className="settings-note" aria-live="polite">
        {hasAppliedFilter
          ? `篩選結果共 ${visibleRows.length} 筆（全員共 ${rows.length} 列）`
          : `共 ${rows.length} 列`}
      </p>
      {visibleRows.length === 0 ? (
        <p className="org-role-empty">
          {rows.length === 0 ? "尚無人員。" : "沒有符合篩選條件的人員。"}
        </p>
      ) : (
        <div className="table-scroll">
          <table className="permission-table">
            <thead>
              <tr>
                <th>職編</th>
                <th>人名</th>
                <th>職稱</th>
                <th>進階層級</th>
                <th>單位</th>
                <th>品管組</th>
                <th>工作小組</th>
                <th>角色</th>
                <th>狀態</th>
                {isAdmin && <th>操作</th>}
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((row) => {
                const person = userById.get(row.staffId);
                const status = person?.status ?? "—";
                return (
                  <tr
                    key={`${row.staffId}-${row.groupId}-${row.workGroupId}-${row.role}`}
                  >
                    <td>{row.staffId}</td>
                    <td>
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => openUserEdit(row.staffId)}
                      >
                        {maskName(row.name)}
                      </button>
                    </td>
                    <td>{row.title || "—"}</td>
                    <td>{person?.advancedLevel || "—"}</td>
                    <td>
                      {row.unitCode && isAdmin ? (
                        <button
                          type="button"
                          className="text-button"
                          title={`查看 ${row.unitName || row.unitCode} 的人員`}
                          onClick={() =>
                            onOpenMemberPage?.({
                              kind: "unit",
                              id: row.unitCode,
                            })
                          }
                        >
                          {row.unitName || "—"}
                        </button>
                      ) : (
                        row.unitName || "—"
                      )}
                    </td>
                    <td>{row.groupName || "—"}</td>
                    <td>{row.workGroupName || "—"}</td>
                    <td>{row.roleLabel}</td>
                    <td>
                      <span
                        className={`status-pill ${status === "停用" ? "danger" : "success"}`}
                      >
                        {status}
                      </span>
                    </td>
                    {isAdmin && (
                      <td>
                        <button
                          type="button"
                          className="text-button"
                          onClick={() => openUserEdit(row.staffId)}
                        >
                          編輯
                        </button>{" "}
                        {person && (
                          <button
                            type="button"
                            className="text-button"
                            onClick={() => handleToggleStatus(person)}
                          >
                            {status === "停用" ? "啟用" : "停用"}
                          </button>
                        )}{" "}
                        {person && (
                          <button
                            type="button"
                            className="text-button"
                            onClick={() => openDeleteConfirm(person)}
                          >
                            刪除
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {deleteTarget && (
        <Modal
          title={`刪除人員 ${deleteTarget.staffId}`}
          note="此動作無法復原：人員主檔將刪除（含 memberships），審查員名單殘留一併清除；登入帳號由每小時對帳流程隨名單刪除而停用／刪除，不在此直接刪帳號。"
          onClose={closeDeleteConfirm}
        >
          <p>
            確定刪除 {maskName(deleteTarget.name)}（{deleteTarget.staffId}
            ）嗎？請輸入「刪除」二字確認。
          </p>
          <div className="form-field">
            <label className="field-label" htmlFor="delete-confirm-input">
              輸入「刪除」確認
            </label>
            <input
              id="delete-confirm-input"
              className="text-input"
              value={deleteInput}
              placeholder="請輸入「刪除」"
              onChange={(event) => setDeleteInput(event.target.value)}
            />
          </div>
          <div className="form-actions">
            <button
              className="button button-danger-line"
              disabled={deleteInput.trim() !== "刪除"}
              onClick={() => {
                const target = deleteTarget;
                closeDeleteConfirm();
                void handleUserDelete(target);
              }}
            >
              確認刪除
            </button>
            <button className="button button-outline" onClick={closeDeleteConfirm}>
              取消
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
