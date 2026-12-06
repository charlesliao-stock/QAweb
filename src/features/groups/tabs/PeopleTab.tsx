/**
 * 人員頁籤（示意圖「品管組與人員」頁，2026-12-06）：
 * 示意圖中此頁籤僅提示「人員頁籤（全員清單與角色總覽，一人多列）」，
 * 實作即該提示所指內容：全員清單與角色總覽，一人兼多組／多角時一人多列；
 * 點姓名可編輯人員資料；組織角色請在「品管組」頁籤的組織架構中設定。
 * 人員建立／停用／啟用保留（舊人員清單的管理功能併入此表）。
 */
import { useEffect, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { SectionTitle } from "../../../components/ui";
import { maskName } from "../../../lib/mask";
import {
  buildOrgRoleRows,
  type OrgGroupInput,
  type OrgRoleRow,
} from "../../../lib/orgStructure";
import type { GroupsCtx } from "../hooks/useGroupsCtx";

export function PeopleTab({ ctx }: { ctx: GroupsCtx }) {
  const {
    groups,
    workGroups,
    users,
    units,
    isAdmin,
    loadUsers,
    openUserCreate,
    openUserEdit,
    handleToggleStatus,
  } = ctx;
  const [search, setSearch] = useState("");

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

  // 全員清單與角色總覽（一人多列）：有組織角色者逐角色列出；尚無任何
  // 組織角色者亦列一列（角色「—」），點姓名即可編輯。
  const rows: OrgRoleRow[] = useMemo(() => {
    const roster = buildOrgRoleRows(users, orgGroups, units);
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
        role: "",
        roleLabel: "—",
      }));
    return [...roster, ...extra];
  }, [users, orgGroups, units]);

  const visibleRows = useMemo(() => {
    const kw = search.trim().toLowerCase();
    if (!kw) return rows;
    return rows.filter(
      (r) =>
        r.name.toLowerCase().includes(kw) ||
        r.staffId.toLowerCase().includes(kw) ||
        r.roleLabel.toLowerCase().includes(kw) ||
        r.workGroupName.toLowerCase().includes(kw) ||
        r.unitName.toLowerCase().includes(kw) ||
        r.groupName.toLowerCase().includes(kw),
    );
  }, [rows, search]);

  return (
    <section className="panel data-panel list-panel">
      <SectionTitle
        title="人員"
        note="全員清單與角色總覽：一人兼多組／多角時一人多列；點姓名可編輯人員資料。組織角色請在「品管組」頁籤的組織架構中設定。"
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
      <div className="form-field" style={{ maxWidth: 420 }}>
        <label className="field-label">搜尋成員</label>
        <input
          className="text-input"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="輸入姓名、職編、角色、工作小組或單位搜尋"
          aria-label="搜尋成員"
        />
      </div>
      {visibleRows.length === 0 ? (
        <p className="org-role-empty">尚無人員。</p>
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
                    <td>
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => openUserEdit(row.staffId)}
                      >
                        {maskName(row.name)}
                      </button>
                    </td>
                    <td>{row.staffId}</td>
                    <td>{row.unitName || "—"}</td>
                    <td>{row.roleLabel}</td>
                    <td>{row.workGroupName || "—"}</td>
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
    </section>
  );
}
