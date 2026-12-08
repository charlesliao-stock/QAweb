import { sortByOrder, groupByLevel, type OrgLevel, sortedLevels, isSupervisorTitleName, displayRoleName } from "../../../lib/orgLevels";
import { formatUnitLabel } from "../../../lib/roleIdentity";
import { Pencil, Trash2, Plus } from "lucide-react";
import { useState } from "react";
import type { TitleRow, RoleRow } from "../model/types";
import { SortableTh, FormSelect, SectionTitle } from "../../../components/ui";
import { groupsPageUiState, UNGROUPED_LEVEL_ID } from "../model/pageUiState";
import { maskName } from "../../../lib/mask";
import { BatchImporter } from "../components/BatchImporter";
import { UNIFIED_ADD_COMMA_HINT, hasUnsavedPending, unsavedLeaveMessage } from "../model/unifiedAdd";
import type { PendingAdd, AmbiguousToken } from "../model/unifiedAdd";
import type { PendingNotice } from "./useGroupsMemberActions";
import { MemberChecklist } from "../components/MemberChecklist";
import type { GroupsPageProps } from "../model/pageProps";
import type { useGroupsState } from "./useGroupsState";
import type { useGroupsDerived } from "./useGroupsDerived";
import type { useGroupsLoaders } from "./useGroupsLoaders";
import type { useGroupsOrgActions } from "./useGroupsOrgActions";
import type { useGroupsUserActions } from "./useGroupsUserActions";
import type { useGroupsMemberActions } from "./useGroupsMemberActions";
import type { useGroupsImporters } from "./useGroupsImporters";

export function useGroupsPanels(props: GroupsPageProps, prev: ReturnType<typeof useGroupsState> & ReturnType<typeof useGroupsDerived> & ReturnType<typeof useGroupsLoaders> & ReturnType<typeof useGroupsOrgActions> & ReturnType<typeof useGroupsUserActions> & ReturnType<typeof useGroupsMemberActions> & ReturnType<typeof useGroupsImporters>) {
  const { onOpenMemberPage, memberPage, onAction, onBackToGroups } = props;
  const { listSortKey, sortedRows, titles, titleLevels, roleRows, roleLevels, levelEdit, isAdmin, setLevelEdit, levelBusy, handleLevelRename, handleLevelMove, handleLevelDelete, levelCreateTarget, setLevelCreateTarget, setNewLevelName, setLevelError, newLevelName, levelError, handleLevelCreate, tableSort, toggleSort, handleItemMove, openTitleEdit, handleTitleDelete, openRoleEdit, openRoleMembers, handleRoleDelete, managingRole, childRolesFor, ROLE_MEMBER_UNIT_HEADER, ROLE_MEMBER_HEADER, groups, roleAddSearch, setRoleAddSearch, roleAddGroupId, setRoleAddGroupId, roleAddUnitCode, setRoleAddUnitCode, units, roleCandidates, roleAddChecked, setRoleAddChecked, roleBusy, handleRoleMembersAdd, handleRoleMemberRemoveOne, validateRoleMemberRows, importRoleMemberRows, loadUsers, roleMembers, groupQiLabels, unitLabelOf, roleMemberChecked, setRoleMemberChecked, handleRoleMembersRemove, managingTitle, childTitlesFor, titleMemberSearch, setTitleMemberSearch, titleUnitFilter, setTitleUnitFilter, titleUnitSearched, setAppliedTitleUnitFilter, setTitleUnitSearched, TITLE_MEMBER_HEADER, validateTitleMemberRows, importTitleMemberRows, filteredTitleMembers, titleMemberChecked, setTitleMemberChecked, handleTitleMembersRemove, handleTitleMemberRemoveOne, openUserEdit, titleBusy, titleAddSearch, setTitleAddSearch, titleCandidates, titleAddChecked, setTitleAddChecked, handleTitleMembersAdd, managingUnitCode, unitAddSearch, setUnitAddSearch, unitCandidates, unitBusy, handleUnitMemberAdd, unitMembers, unitMemberChecked, setUnitMemberChecked, handleUnitMembersRemove, titleUnitSupervisor, titleUnitAddSearch, setTitleUnitAddSearch, titleUnitCandidates, titleUnitAddChecked, setTitleUnitAddChecked, titleUnitBusy, handleTitleUnitsAdd, TITLE_UNIT_HEADER, validateTitleUnitRows, importTitleUnitRows, titleUnits, titleUnitChecked, setTitleUnitChecked, handleTitleUnitsRemove, rolePending, setRolePendingInput, rolePendingInput, rolePendingNotices, rolePendingAmbiguous, handleRolePendingResolve, handleRolePendingPick, handleRolePendingRemove, handleRolePendingClear, handleRolePendingClearNotices, handleRolePendingSave, roleAddUnitFilter, setRoleAddUnitFilter, titlePending, setTitlePendingInput, titlePendingInput, titlePendingNotices, titlePendingAmbiguous, handleTitlePendingResolve, handleTitlePendingPick, handleTitlePendingRemove, handleTitlePendingClear, handleTitlePendingClearNotices, handleTitlePendingSave, titleAddUnitFilter, setTitleAddUnitFilter, unitPending, setUnitPendingInput, unitPendingInput, unitPendingNotices, unitPendingAmbiguous, handleUnitPendingResolve, handleUnitPendingPick, handleUnitPendingRemove, handleUnitPendingClear, handleUnitPendingClearNotices, handleUnitPendingSave, unitAddUnitFilter, setUnitAddUnitFilter, unitAddChecked, setUnitAddChecked } = prev;

  // ---- v1.89.44 16 B：角色／職稱頁左側層級導覽卡（示意圖） ----
  // 選中的層級以快取為初始值、異動同步寫回，切頁回來還在（比照選中的品管組）；
  // 快取的層級已被刪除時退回第一個層級（無層級但有未分層級項目時選未分層級）。
  const [selectedRoleLevelIdState, setSelectedRoleLevelIdState] = useState(
    groupsPageUiState.selectedRoleLevelId,
  );
  const [selectedTitleLevelIdState, setSelectedTitleLevelIdState] = useState(
    groupsPageUiState.selectedTitleLevelId,
  );
  function setSelectedRoleLevelId(id: string) {
    groupsPageUiState.selectedRoleLevelId = id;
    setSelectedRoleLevelIdState(id);
  }
  function setSelectedTitleLevelId(id: string) {
    groupsPageUiState.selectedTitleLevelId = id;
    setSelectedTitleLevelIdState(id);
  }
  function effectiveLevelId(
    cached: string,
    levels: OrgLevel[],
    items: Array<{ levelId?: string }>,
  ): string {
    const ids = sortedLevels(levels).map((l) => l.id);
    const hasUngrouped = items.some((i) => !ids.includes(i.levelId ?? ""));
    if (ids.includes(cached)) return cached;
    if (cached === UNGROUPED_LEVEL_ID && hasUngrouped) return UNGROUPED_LEVEL_ID;
    return ids[0] ?? (hasUngrouped ? UNGROUPED_LEVEL_ID : "");
  }

  // ---- v1.89.54 C 件：三面板共用的暫存加入渲染 ----
  // 對不上清單＋同名候選（解析結果）：放在逗號輸入下方。
  function renderPendingNotices(args: {
    notices: PendingNotice[];
    ambiguous: AmbiguousToken[];
    onPick: (token: string, staffId: string) => void;
    onClearNotices: () => void;
  }) {
    const { notices, ambiguous, onPick, onClearNotices } = args;
    if (notices.length === 0 && ambiguous.length === 0) return null;
    return (
      <>
        {notices.length > 0 && (
          <div className="form-field">
            <label className="field-label">對不上的人員</label>
            <ul className="settings-note">
              {notices.map((n, i) => (
                <li key={`${n.token}-${i}`}>
                  {n.token} — {n.reason}
                </li>
              ))}
            </ul>
            <button type="button" className="text-button" onClick={onClearNotices}>
              清除提示
            </button>
          </div>
        )}
        {ambiguous.map((a) => (
          <div key={a.token} className="form-field">
            <label className="field-label">「{a.token}」有多位同名，請挑一位</label>
            <div className="form-actions">
              {a.candidates.map((c) => (
                <button
                  key={c.staffId}
                  type="button"
                  className="button button-outline button-sm"
                  onClick={() => onPick(a.token, c.staffId)}
                >
                  {c.staffId} {maskName(c.name)}（{c.unitCode || "—"}）
                </button>
              ))}
            </div>
          </div>
        ))}
      </>
    );
  }
  // 暫存清單＋每面板一顆儲存鈕（一次寫入；未儲存標示、可單筆取消／全部取消）。
  function renderPendingSave(args: {
    pending: PendingAdd[];
    busy: boolean;
    onRemove: (staffId: string) => void;
    onClear: () => void;
    onSave: () => void;
  }) {
    const { pending, busy, onRemove, onClear, onSave } = args;
    return (
      <div className="form-field">
        <label className="field-label">
          待儲存{pending.length > 0 ? `（${pending.length} 位，未儲存）` : ""}
        </label>
        {pending.length === 0 ? (
          <p className="settings-note">
            尚無待儲存的人員。由上方輸入或勾選加入暫存，再按儲存一次寫入。
          </p>
        ) : (
          <div className="table-scroll">
            <table className="permission-table">
              <thead>
                <tr>
                  <th>職編</th>
                  <th>姓名</th>
                  <th>所屬單位</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {pending.map((p) => (
                  <tr key={p.staffId}>
                    <td>{p.staffId}</td>
                    <td>{maskName(p.name)}</td>
                    <td>{p.unitCode || "—"}</td>
                    <td>
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => onRemove(p.staffId)}
                      >
                        取消
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="form-actions">
          <button
            type="button"
            className="button button-primary"
            disabled={pending.length === 0 || busy}
            onClick={onSave}
          >
            儲存（{pending.length} 位）
          </button>
          {pending.length > 0 && (
            <button type="button" className="button button-outline" onClick={onClear}>
              全部取消
            </button>
          )}
        </div>
      </div>
    );
  }
  /** v1.89.54 C 件：未儲存就離開／返回／切入下層頁時提醒（Q2 A；用
   * hasUnsavedPending＋unsavedLeaveMessage）。使用者選放棄才清掉暫存
   * 離開；選取消則留在本頁。頁籤層級的攔截由 v1.89.54 整合接手：三面板
   * 暫存已登記到跨頁登記中心，GroupsPage 切頁籤／頂部返回前攔截。 */
  function guardUnsavedThen(
    pending: PendingAdd[],
    onClear: () => void,
    go: () => void,
  ) {
    if (!hasUnsavedPending(pending)) {
      go();
      return;
    }
    const msg = unsavedLeaveMessage(pending);
    if (msg && !window.confirm(msg)) return;
    onClear();
    go();
  }

  // ---- v1.55.0：職稱／角色按層級分組 ----
  // v1.88.8 補項：未點本表欄位時按層級內 order 排（上下順序即階層）；
  // 點了職稱名稱／使用人數才改按該欄位排（上移／下移只認 order，不認畫面列序）。
  const sortedTitleRows =
    listSortKey === "title-name" || listSortKey === "title-count"
      ? sortedRows(
          titles,
          listSortKey,
          (row, key) =>
            key === "title-count" ? (row.userCount ?? -1) : row.name,
        )
      : sortByOrder(titles);
  const titleSections = groupByLevel(sortedTitleRows, titleLevels);
  const sortedRoleRows =
    listSortKey === "role-name" || listSortKey === "role-count"
      ? sortedRows(
          roleRows,
          listSortKey,
          (row, key) =>
            key === "role-count" ? (row.memberCount ?? -1) : row.name,
        )
      : sortByOrder(roleRows);
  const roleSections = groupByLevel(sortedRoleRows, roleLevels);

  /** 左側層級導覽目前選中的層級（右側清單只顯示此層級；未分層級以 UNGROUPED_LEVEL_ID 表示）。 */
  const selectedRoleLevelId = effectiveLevelId(selectedRoleLevelIdState, roleLevels, roleRows);
  const selectedTitleLevelId = effectiveLevelId(selectedTitleLevelIdState, titleLevels, titles);

  /** 左側層級導覽卡（v1.89.44 16 B，示意圖）：點選切換層級，右側清單只顯示該層級；
   * 每個層級附上移／下移／編輯／刪除（刪除層級／角色／職稱有項目時擋下，4 A）；
   * 未分層級項目（無層級者）另列一列，可點選、無層級操作。層級更名沿用 levelEdit
   * 內嵌編輯（儲存走 handleLevelRename）。v1.89.44 起取代逐區段的 renderLevelHead。 */
  function renderLevelNav(target: "title" | "role") {
    const isRole = target === "role";
    const levels = sortedLevels(isRole ? roleLevels : titleLevels);
    const items = isRole ? roleRows : titles;
    const selectedId = isRole ? selectedRoleLevelId : selectedTitleLevelId;
    const setSelectedId = isRole ? setSelectedRoleLevelId : setSelectedTitleLevelId;
    const kindLabel = isRole ? "角色" : "職稱";
    const countOf = (levelId: string) =>
      items.filter((i) => i.levelId === levelId).length;
    const ungroupedCount = items.filter(
      (i) => !levels.some((l) => l.id === i.levelId),
    ).length;
    const entries: Array<{ id: string; name: string; count: number; level: OrgLevel | null }> = [
      ...levels.map((l) => ({ id: l.id, name: l.name, count: countOf(l.id), level: l as OrgLevel | null })),
      ...(ungroupedCount > 0
        ? [{ id: UNGROUPED_LEVEL_ID, name: "未分層級", count: ungroupedCount, level: null as OrgLevel | null }]
        : []),
    ];
    return (
      <>
        <SectionTitle
          title={`${kindLabel}層級`}
          note={isRole ? "新增、排序與維護層級" : "新增、排序與設定下層管理"}
        />
        {renderLevelCreate(target)}
        {entries.length === 0 ? (
          <p className="settings-note">尚無層級，請新增。</p>
        ) : (
          <ul className="org-side-list">
            {entries.map((entry) => {
              const idx = entry.level
                ? levels.findIndex((l) => l.id === entry.id)
                : -1;
              const isEditing =
                levelEdit?.target === target && levelEdit?.id === entry.id;
              return (
                <li key={entry.id}>
                  {isEditing && entry.level ? (
                    <div className="org-side-item-row">
                      <input
                        className="text-input"
                        style={{ flex: 1, minWidth: 0 }}
                        value={levelEdit.name}
                        onChange={(e) =>
                          setLevelEdit((prev) =>
                            prev ? { ...prev, name: e.target.value } : prev,
                          )
                        }
                        aria-label="層級名稱"
                      />
                      <span className="orgblock-tools">
                        <button
                          type="button"
                          className="text-button"
                          disabled={levelBusy}
                          onClick={handleLevelRename}
                        >
                          儲存
                        </button>
                        <button
                          type="button"
                          className="text-button"
                          onClick={() => setLevelEdit(null)}
                        >
                          取消
                        </button>
                      </span>
                    </div>
                  ) : (
                    <div className="org-side-item-row">
                      <button
                        type="button"
                        className={`org-side-item${entry.id === selectedId ? " is-selected" : ""}`}
                        aria-current={entry.id === selectedId}
                        onClick={() => setSelectedId(entry.id)}
                      >
                        <span className="org-side-name">{entry.name}</span>
                        <span className="org-side-counts">
                          {entry.count} 個{kindLabel}
                        </span>
                      </button>
                      {entry.level && isAdmin && (
                        <span className="orgblock-tools level-nav-tools">
                          <button
                            type="button"
                            className="text-button"
                            disabled={idx <= 0}
                            title="上移"
                            onClick={() => handleLevelMove(target, entry.id, -1)}
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            className="text-button"
                            disabled={idx < 0 || idx >= levels.length - 1}
                            title="下移"
                            onClick={() => handleLevelMove(target, entry.id, 1)}
                          >
                            ↓
                          </button>
                          <button
                            type="button"
                            className="text-button"
                            title="編輯層級"
                            onClick={() =>
                              setLevelEdit({ target, id: entry.id, name: entry.name })
                            }
                          >
                            編輯
                          </button>
                          <button
                            type="button"
                            className="text-button"
                            title="刪除層級"
                            onClick={() => handleLevelDelete(target, entry.level!)}
                          >
                            <Trash2 size={13} /> 刪除
                          </button>
                        </span>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </>
    );
  }

  /** 新增層級（區段上方的小按鈕＋展開表單） */
  function renderLevelCreate(target: "title" | "role") {
    const canEdit = target === "title" ? isAdmin : isAdmin;
    if (!canEdit) return null;
    if (levelCreateTarget !== target) {
      return (
        <div className="panel-inset">
          <button
            className="button button-outline button-sm"
            onClick={() => {
              setLevelCreateTarget(target);
              setNewLevelName("");
              setLevelError("");
            }}
          >
            <Plus size={14} /> 新增層級
          </button>
        </div>
      );
    }
    return (
      <div className="panel-inset">
        <div className="form-field" style={{ maxWidth: 320 }}>
          <label className="field-label">新層級名稱</label>
          <input
            className="text-input"
            value={newLevelName}
            placeholder="例如 督導"
            onChange={(e) => setNewLevelName(e.target.value)}
          />
        </div>
        {levelError && <div className="login-error">{levelError}</div>}
        <div className="form-actions">
          <button
            className="button button-primary button-sm"
            disabled={levelBusy}
            onClick={handleLevelCreate}
          >
            建立層級
          </button>
          <button
            className="button button-outline button-sm"
            onClick={() => {
              setLevelCreateTarget(null);
              setLevelError("");
            }}
          >
            取消
          </button>
        </div>
      </div>
    );
  }

  function renderTitleTable(rows: TitleRow[]) {
    return (
      <div className="table-scroll">
        <table className="permission-table">
          <thead>
            <tr>
              <SortableTh label="職稱名稱" sortKey="title-name" sort={tableSort} onSort={toggleSort} />
              <SortableTh label="使用人數" sortKey="title-count" sort={tableSort} onSort={toggleSort} />
              {isAdmin && <th>操作</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={row.id}>
                <td>
                  <b>{row.name}</b>
                </td>
                <td>
                  {row.userCount === null ? "—" : `${row.userCount} 人`}
                </td>
                {isAdmin && (
                  <td>
                    <button
                      className="text-button"
                      disabled={i === 0}
                      onClick={() => handleItemMove("title", row.id, -1)}
                    >
                      上移
                    </button>{" "}
                    <button
                      className="text-button"
                      disabled={i === rows.length - 1}
                      onClick={() => handleItemMove("title", row.id, 1)}
                    >
                      下移
                    </button>{" "}
                    <button
                      className="text-button"
                      onClick={() => openTitleEdit(row.id)}
                    >
                      <Pencil size={13} /> 編輯
                    </button>{" "}
                    {isAdmin && (
                      <button
                        className="text-button"
                        onClick={() =>
                          onOpenMemberPage?.({ kind: "title", id: row.id })
                        }
                      >
                        成員管理
                      </button>
                    )}{" "}
                    <button
                      className="text-button"
                      onClick={() => handleTitleDelete(row)}
                    >
                      <Trash2 size={13} /> 刪除
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  function renderRoleTable(rows: RoleRow[]) {
    return (
      <div className="table-scroll">
        <table className="permission-table">
          <thead>
            <tr>
              <SortableTh label="角色名稱" sortKey="role-name" sort={tableSort} onSort={toggleSort} />
              <SortableTh label="成員數" sortKey="role-count" sort={tableSort} onSort={toggleSort} />
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={row.id}>
                <td>
                  {/* v1.89.42：角色顯示名（品管組組長→品管組工作小組組長、品管組審查員→品管組工作小組組員） */}
                  <b>{displayRoleName(row.name)}</b>
                </td>
                <td>
                  {row.memberCount === null ? "—" : `${row.memberCount} 人`}
                </td>
                <td>
                  {isAdmin ? (
                    <>
                      <button
                        className="text-button"
                        disabled={i === 0}
                        onClick={() => handleItemMove("role", row.id, -1)}
                      >
                        上移
                      </button>{" "}
                      <button
                        className="text-button"
                        disabled={i === rows.length - 1}
                        onClick={() => handleItemMove("role", row.id, 1)}
                      >
                        下移
                      </button>{" "}
                      <button
                        className="text-button"
                        onClick={() => openRoleEdit(row.id)}
                      >
                        <Pencil size={13} /> 編輯
                      </button>{" "}
                      <button
                        className="text-button"
                        onClick={() => openRoleMembers(row.id)}
                      >
                        成員管理
                      </button>{" "}
                      <button
                        className="text-button"
                        onClick={() => handleRoleDelete(row)}
                      >
                        <Trash2 size={13} /> 刪除
                      </button>
                    </>
                  ) : (
                    "—"
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  // v1.86.0：成員／單位管理改跳獨立頁（App 以 PageId 切頁進入；以下三者只在獨立頁渲染，寫入邏輯不變）
  function renderRoleMemberPanel() {
    if (!managingRole) return null;
    // v1.87.0：委員會層級（層級 id rl-committee 或層級名「委員會」）不選品管組
    const roleLevel = roleLevels.find((l) => l.id === managingRole.levelId);
    const committeeLevel =
      managingRole.levelId === "rl-committee" || roleLevel?.name === "委員會";
    // v1.88.8 補項：下層角色＝同層級內 order 緊鄰的下一個（與職稱同規則）
    const childRoles = childRolesFor(managingRole);
    const parentRoleName =
      memberPage?.parent?.kind === "role"
        ? (roleRows.find((r) => r.id === memberPage.parent!.id)?.name ?? "")
        : "";
    const roleImportHeader =
      managingRole.scope === "unit" ? ROLE_MEMBER_UNIT_HEADER : ROLE_MEMBER_HEADER;
    const roleImportSample =
      managingRole.scope === "unit"
        ? [roleImportHeader, ["0000001", "王小明", "加護病房", managingRole.name]]
        : [
            roleImportHeader,
            ["0000001", "王小明", committeeLevel ? "" : (groups[0]?.name ?? "病房組")],
          ];
    // v1.89.54 C 件：加入區單位篩選（只篩候選人顯示，不影響寫入）。
    const roleFilteredCandidates = roleAddUnitFilter
      ? roleCandidates.filter((u) => u.unitCode === roleAddUnitFilter)
      : roleCandidates;
    return (
      <section className="panel data-panel">
        <div className="panel-inset">
        {/* v1.89.54 C 件：加入改統一流程——逗號輸入／搜尋＋全選→加入暫存→儲存一次寫入 */}
        <div className="form-field" style={{ maxWidth: 480 }}>
          <label className="field-label">加入人員（逗號清單）</label>
          <input
            className="text-input"
            placeholder="輸入職編或姓名，例如：930462,王小明,789012"
            value={rolePendingInput}
            onChange={(e) => setRolePendingInput(e.target.value)}
          />
          <p className="settings-note">{UNIFIED_ADD_COMMA_HINT}</p>
        </div>
        <div className="form-actions">
          <button
            type="button"
            className="button button-outline"
            disabled={rolePendingInput.trim() === "" || roleBusy}
            onClick={handleRolePendingResolve}
          >
            解析並加入暫存
          </button>
        </div>
        {renderPendingNotices({
          notices: rolePendingNotices,
          ambiguous: rolePendingAmbiguous,
          onPick: handleRolePendingPick,
          onClearNotices: handleRolePendingClearNotices,
        })}
        {/* v1.40.3：非單位級角色一律可指定群組加入，不再只對寫死名單顯示群組選單；v1.87.0：委員會角色不顯示 */}
        {managingRole.scope !== "unit" && !committeeLevel && (
            <FormSelect label="適用品管組 *" maxWidth={320} value={roleAddGroupId}
                  onChange={(e) => setRoleAddGroupId(e.target.value)}>
                  <option value="">請選擇品管組</option>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </FormSelect>
          )}
        {committeeLevel && (
          <p className="settings-note">
            委員會角色：成員適用全院，不選品管組。
          </p>
        )}
        {managingRole.scope === "unit" && (
          <>
            <FormSelect label="選擇單位" maxWidth={320} value={roleAddUnitCode}
                  onChange={(e) => setRoleAddUnitCode(e.target.value)}>
                  <option value="">全部單位（依各人所屬單位）</option>
                  {units.map((u) => (
                    <option key={u.code} value={u.code}>
                      {/* v1.89.42：名稱與代號相同時只顯示一次（例 9B，舊版「9B 9B」）。 */}
                      {unitLabelOf(u.code)}
                    </option>
                  ))}
                </FormSelect>
            <p className="settings-note">
              單位級角色：先選單位再設定該單位角色的人員；未選單位時，加入以各人所屬單位的品管組計（無所屬單位品管組者無法加入）。
            </p>
          </>
        )}
        <FormSelect label="依單位篩選候選人" maxWidth={320} value={roleAddUnitFilter}
              onChange={(e) => setRoleAddUnitFilter(e.target.value)}>
              <option value="">全部單位</option>
              {units.map((u) => (
                <option key={u.code} value={u.code}>
                  {u.name}（{u.code}）
                </option>
              ))}
            </FormSelect>
        <div className="form-field" style={{ maxWidth: 320 }}>
          <label className="field-label">加入人員（搜尋＋全選）</label>
          <input
            className="text-input"
            placeholder="輸入職編或姓名搜尋"
            value={roleAddSearch}
            onChange={(e) => setRoleAddSearch(e.target.value)}
          />
        </div>
        {roleAddSearch.trim() !== "" &&
          (roleFilteredCandidates.length === 0 ? (
            <p className="settings-note">無符合的在職人員。</p>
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
                            roleFilteredCandidates.length > 0 &&
                            roleFilteredCandidates.every((u) =>
                              roleAddChecked.includes(u.staffId),
                            )
                          }
                          onChange={(e) =>
                            setRoleAddChecked(
                              e.target.checked
                                ? roleFilteredCandidates.map((u) => u.staffId)
                                : [],
                            )
                          }
                          aria-label="全選"
                        />
                      </th>
                      <th>職編</th>
                      <th>姓名</th>
                      <th>所屬單位</th>
                    </tr>
                  </thead>
                  <tbody>
                    {roleFilteredCandidates.map((u) => (
                      <tr key={u.staffId}>
                        <td>
                          <input
                            type="checkbox"
                            checked={roleAddChecked.includes(u.staffId)}
                            onChange={(e) =>
                              setRoleAddChecked((prev) =>
                                e.target.checked
                                  ? [...prev, u.staffId]
                                  : prev.filter((x) => x !== u.staffId),
                              )
                            }
                            aria-label={`選擇 ${u.staffId}`}
                          />
                        </td>
                        <td>{u.staffId}</td>
                        <td>{maskName(u.name)}</td>
                        <td>{u.unitCode || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="form-actions">
                <button
                  className="button button-primary"
                  disabled={roleAddChecked.length === 0 || roleBusy}
                  onClick={handleRoleMembersAdd}
                >
                  加入暫存（{roleAddChecked.length}）
                </button>
              </div>
            </>
        ))}
        {renderPendingSave({
          pending: rolePending,
          busy: roleBusy,
          onRemove: handleRolePendingRemove,
          onClear: handleRolePendingClear,
          onSave: handleRolePendingSave,
        })}
        <div className="form-actions">
          <BatchImporter
            sampleBaseName={`角色「${displayRoleName(managingRole.name)}」成員範例`}
            sampleRows={roleImportSample}
            header={roleImportHeader}
            validateRows={validateRoleMemberRows}
            importRows={importRoleMemberRows}
            sampleNote={
              committeeLevel
                ? "範本欄位：職編、姓名、適用品管組（委員會角色適用全院，適用品管組欄位可留白）；人員須已存在於人員資料。"
                : managingRole.scope === "unit"
                  ? "範本欄位：職編、姓名、單位、角色（角色固定為該頁角色）；人員須已存在於人員資料。"
                  : "範本欄位：職編、姓名、適用品管組（角色固定為該頁角色）；人員須已存在於人員資料。"
            }
            onDone={() => loadUsers()}
            onAction={onAction}
          />
        </div>
        <MemberChecklist
          title={`角色「${displayRoleName(managingRole.name)}」的成員`}
          note="勾選＋全選可批次移除（同時從 memberships 移除該角色）"
          idLabel="職編"
          nameLabel="姓名"
          // v1.89.42：欄位改為「品管組、工作小組、角色、單位、職編、姓名」
          // （勾選框仍在最左、批次移出保留）；品管組／工作小組由 membership
          // groupId 經 parentGroupId 推導（工作小組列顯示父層品管組名）。
          // v1.89.44 12 A：補逐列編輯／刪除（比照職稱成員表）。
          actionLabel="操作"
          onRowEdit={openUserEdit}
          onRowDelete={handleRoleMemberRemoveOne}
          leadingColumns={[
            { key: "group", label: "品管組" },
            { key: "subgroup", label: "工作小組" },
            { key: "role", label: "角色" },
            { key: "unit", label: "單位" },
          ]}
          items={roleMembers.map((u) => ({
            id: u.staffId,
            label: maskName(u.name),
            fields: {
              group: [...new Set(
                u.memberships
                  .filter((membership) => membership.roles.includes(managingRole.name))
                  .map((membership) => groupQiLabels(membership.groupId).qiGroup),
              )].join("、"),
              subgroup: [...new Set(
                u.memberships
                  .filter((membership) => membership.roles.includes(managingRole.name))
                  .map((membership) => groupQiLabels(membership.groupId).subgroup),
              )].filter(Boolean).join("、"),
              role: displayRoleName(managingRole.name),
              unit: unitLabelOf(u.unitCode),
            },
          }))}
          checked={roleMemberChecked}
          onToggle={(id, next) =>
            setRoleMemberChecked((prev) =>
              next ? [...prev, id] : prev.filter((x) => x !== id),
            )
          }
          onToggleAll={(next) =>
            setRoleMemberChecked(
              next ? roleMembers.map((u) => u.staffId) : [],
            )
          }
          onRemoveSelected={handleRoleMembersRemove}
          removeLabel="批次移出"
          busy={roleBusy}
        />
        {/* v1.88.8 補項：角色下層（同層級內 order 緊鄰的下一個；上在上管下在下） */}
        {childRoles.length > 0 ? (
          <div className="form-field">
            <label className="field-label">下層成員管理</label>
            <p className="settings-note">
              加入即把人指定為下層角色。
            </p>
            <div className="form-actions">
              {childRoles.map((child) => (
                <button
                  key={child.id}
                  className="button button-outline"
                  onClick={() =>
                    guardUnsavedThen(rolePending, handleRolePendingClear, () =>
                      onOpenMemberPage?.({
                        kind: "role",
                        id: child.id,
                        parent: { kind: "role", id: managingRole.id },
                      }),
                    )
                  }
                >
                  「{displayRoleName(child.name)}」成員管理
                </button>
              ))}
            </div>
          </div>
        ) : null}
        <div className="form-actions">
          <button
            className="button button-outline"
            onClick={() =>
              guardUnsavedThen(rolePending, handleRolePendingClear, () =>
                onBackToGroups?.(),
              )
            }
          >
            {parentRoleName
              ? `返回「${displayRoleName(parentRoleName)}」成員管理`
              : "返回角色管理"}
          </button>
        </div>
        </div>
      </section>
    );
  }

  function renderTitleMemberPanel() {
    if (!managingTitle) return null;
    // v1.88.8：下層職稱（同層級內 order 緊鄰的下一個；護理長/副護理長→護理師、護理師→護士）
    const childTitles = childTitlesFor(managingTitle);
    // v1.88.8：督導以職稱名稱認定（層級已併回部級，不再認層級 id）
    const isSupervisorTitle =
      isSupervisorTitleName(managingTitle.name) ||
      managingTitle.levelId === "tl-supervisor";
    // v1.89.43 R6：下層級名稱由系統抓——此職稱所屬層級的下一個層級名稱
    // （現行部級→單位，故督導的下層級為「單位」；無下一個層級時為空）。
    const sortedTitleLevels = sortedLevels(titleLevels);
    const titleLevelIdx = sortedTitleLevels.findIndex(
      (l) => l.id === managingTitle.levelId,
    );
    const nextLevelName =
      titleLevelIdx >= 0
        ? sortedTitleLevels[titleLevelIdx + 1]?.name ?? ""
        : "";
    const parentTitleName =
      memberPage?.parent?.kind === "title"
        ? (titles.find((t) => t.id === memberPage.parent!.id)?.name ?? "")
        : "";
    // v1.89.54 C 件：加入區單位篩選（只篩候選人顯示，不影響寫入）。
    const titleFilteredCandidates = titleAddUnitFilter
      ? titleCandidates.filter((u) => u.unitCode === titleAddUnitFilter)
      : titleCandidates;
    // v1.88.16：督導負責單位顯示（titleUnitCodes →「代號 名稱」以「、」連接；無則 —）
    const supervisorUnitsLabel = (codes: string[] | undefined) =>
      (codes ?? []).length > 0
        ? (codes ?? [])
            .map((code) =>
              formatUnitLabel(
                units.find((x) => x.code === code),
                code,
              ),
            )
            .join("、")
        : "—";
    return (
      <section className="panel data-panel">
        <div className="panel-inset">
          {/* v1.88.16：工具列上移——搜尋方框（搜現有成員）＋下載範例檔＋批次上傳 */}
          <div
            className="form-actions"
            style={{ marginTop: 0, flexWrap: "wrap", alignItems: "flex-end" }}
          >
            <div style={{ maxWidth: 320, flex: "1 1 220px" }}>
              <label className="field-label">搜尋成員</label>
              <input
                className="text-input"
                style={{ marginBottom: 0 }}
                placeholder="輸入職編或姓名搜尋"
                value={titleMemberSearch}
                onChange={(e) => setTitleMemberSearch(e.target.value)}
              />
            </div>
            {/* v1.88.19：單位篩選器（同「人員」頁籤列全部單位；預設不篩選；
                第一次按「搜尋」才生效，之後改選單位即時生效） */}
            <div style={{ maxWidth: 240, flex: "1 1 180px" }}>
              <FormSelect
                label="單位"
                value={titleUnitFilter}
                aria-label="依單位篩選職稱成員"
                onChange={(e) => {
                  const v = e.target.value;
                  setTitleUnitFilter(v);
                  if (titleUnitSearched) setAppliedTitleUnitFilter(v);
                }}
              >
                <option value="">全部單位</option>
                {units.map((unit) => (
                  <option key={unit.code} value={unit.code}>
                    {unit.name}（{unit.code}）
                  </option>
                ))}
              </FormSelect>
            </div>
            <button
              type="button"
              className="button button-outline"
              onClick={() => {
                setAppliedTitleUnitFilter(titleUnitFilter);
                setTitleUnitSearched(true);
              }}
            >
              搜尋
            </button>
            <BatchImporter
              sampleBaseName={`職稱「${managingTitle.name}」成員範例`}
              sampleRows={[TITLE_MEMBER_HEADER, ["0000001", "王小明"]]}
              header={TITLE_MEMBER_HEADER}
              validateRows={validateTitleMemberRows}
              importRows={importTitleMemberRows}
              sampleNote="範本欄位：職編、姓名（職稱固定為該頁職稱）；人員須已存在於人員資料。"
              onDone={() => loadUsers()}
              onAction={onAction}
            />
          </div>
          {/* v1.88.16：成員表與「下屬管理 — 負責單位」表併成一張人員管理表
              （勾選／單位／職編／姓名／負責單位／操作；非督導職稱負責單位與
              操作欄的負責按鈕皆顯示 —；v1.89.43：操作欄為編輯／刪除／負責「下層級名稱」，
              下層級名稱由系統抓下一個層級的名稱，現行為「單位」） */}
          <MemberChecklist
            title={`職稱「${managingTitle.name}」的成員`}
            note="加入即轉任此職稱（一人一職稱）；移除即清除職稱"
            emptyText={
              titleMemberSearch.trim() !== ""
                ? "無符合搜尋條件的成員。"
                : "尚無成員。"
            }
            idLabel="職編"
            nameLabel="姓名"
            columns={[
              // v1.88.19：「單位」＝所屬單位，只顯示代號；「負責單位」維持督導負責單位
              { key: "homeUnit", label: "單位" },
              { key: "unit", label: "負責單位" },
            ]}
            actionLabel="操作"
            rowActionLabel={`負責${nextLevelName || "單位"}`}
            onRowEdit={openUserEdit}
            onRowDelete={handleTitleMemberRemoveOne}
            onRowAction={
              isSupervisorTitle
                ? (staffId: string) =>
                    guardUnsavedThen(titlePending, handleTitlePendingClear, () =>
                      onOpenMemberPage?.({
                        kind: "title-units",
                        id: staffId,
                        parent: {
                          kind: "title",
                          id: managingTitle.id,
                        },
                      }),
                    )
                : undefined
            }
            items={filteredTitleMembers.map((u) => ({
              id: u.staffId,
              label: maskName(u.name),
              fields: {
                homeUnit: u.unitCode || "—",
                unit: isSupervisorTitle
                  ? supervisorUnitsLabel(u.titleUnitCodes)
                  : "—",
              },
            }))}
            checked={titleMemberChecked}
            onToggle={(id, next) =>
              setTitleMemberChecked((prev) =>
                next ? [...prev, id] : prev.filter((x) => x !== id),
              )
            }
            onToggleAll={(next) =>
              setTitleMemberChecked(
                next ? filteredTitleMembers.map((u) => u.staffId) : [],
              )
            }
            onRemoveSelected={handleTitleMembersRemove}
            removeLabel="批次移出"
            busy={titleBusy}
          />
          {/* v1.88.8 補項：職稱下層（同層級內 order 緊鄰的下一個；護理長/副護理長→護理師、護理師→護士） */}
          {childTitles.length > 0 ? (
            <div className="form-field">
              <label className="field-label">下層成員管理</label>
              <p className="settings-note">
                加入即把人轉任下層職稱。
              </p>
              <div className="form-actions">
                {childTitles.map((child) => (
                  <button
                    key={child.id}
                    className="button button-outline"
                    onClick={() =>
                      guardUnsavedThen(titlePending, handleTitlePendingClear, () =>
                        onOpenMemberPage?.({
                          kind: "title",
                          id: child.id,
                          parent: { kind: "title", id: managingTitle.id },
                        }),
                      )
                    }
                  >
                    「{child.name}」成員管理
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          {/* v1.89.54 C 件：加入改統一流程——逗號輸入／搜尋＋全選→加入暫存→儲存一次寫入 */}
          <div className="form-field" style={{ maxWidth: 480 }}>
            <label className="field-label">加入人員（逗號清單）</label>
            <input
              className="text-input"
              placeholder="輸入職編或姓名，例如：930462,王小明,789012"
              value={titlePendingInput}
              onChange={(e) => setTitlePendingInput(e.target.value)}
            />
            <p className="settings-note">{UNIFIED_ADD_COMMA_HINT}</p>
          </div>
          <div className="form-actions">
            <button
              type="button"
              className="button button-outline"
              disabled={titlePendingInput.trim() === "" || titleBusy}
              onClick={handleTitlePendingResolve}
            >
              解析並加入暫存
            </button>
          </div>
          {renderPendingNotices({
            notices: titlePendingNotices,
            ambiguous: titlePendingAmbiguous,
            onPick: handleTitlePendingPick,
            onClearNotices: handleTitlePendingClearNotices,
          })}
          <FormSelect label="依單位篩選候選人" maxWidth={320} value={titleAddUnitFilter}
                onChange={(e) => setTitleAddUnitFilter(e.target.value)}>
                <option value="">全部單位</option>
                {units.map((u) => (
                  <option key={u.code} value={u.code}>
                    {u.name}（{u.code}）
                  </option>
                ))}
              </FormSelect>
          <div className="form-field" style={{ maxWidth: 320 }}>
            <label className="field-label">加入人員（搜尋＋全選）</label>
            <input
              className="text-input"
              placeholder="輸入職編或姓名搜尋"
              value={titleAddSearch}
              onChange={(e) => setTitleAddSearch(e.target.value)}
            />
          </div>
          {titleAddSearch.trim() !== "" &&
            (titleFilteredCandidates.length === 0 ? (
              <p className="settings-note">無符合的在職人員。</p>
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
                              titleFilteredCandidates.length > 0 &&
                              titleFilteredCandidates.every((u) =>
                                titleAddChecked.includes(u.staffId),
                              )
                            }
                            onChange={(e) =>
                              setTitleAddChecked(
                                e.target.checked
                                  ? titleFilteredCandidates.map((u) => u.staffId)
                                  : [],
                              )
                            }
                            aria-label="全選"
                          />
                        </th>
                        <th>職編</th>
                        <th>姓名</th>
                        <th>現職稱</th>
                      </tr>
                    </thead>
                    <tbody>
                      {titleFilteredCandidates.map((u) => (
                        <tr key={u.staffId}>
                          <td>
                            <input
                              type="checkbox"
                              checked={titleAddChecked.includes(u.staffId)}
                              onChange={(e) =>
                                setTitleAddChecked((prev) =>
                                  e.target.checked
                                    ? [...prev, u.staffId]
                                    : prev.filter((x) => x !== u.staffId),
                                )
                              }
                              aria-label={`選擇 ${u.staffId}`}
                            />
                          </td>
                          <td>{u.staffId}</td>
                          <td>{maskName(u.name)}</td>
                          <td>{u.title || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="form-actions">
                  <button
                    className="button button-primary"
                    disabled={titleAddChecked.length === 0 || titleBusy}
                    onClick={handleTitleMembersAdd}
                  >
                    加入暫存（{titleAddChecked.length}）
                  </button>
                </div>
              </>
            ))}
          {renderPendingSave({
            pending: titlePending,
            busy: titleBusy,
            onRemove: handleTitlePendingRemove,
            onClear: handleTitlePendingClear,
            onSave: handleTitlePendingSave,
          })}
          <div className="form-actions">
            <button
              className="button button-outline"
              onClick={() =>
                guardUnsavedThen(titlePending, handleTitlePendingClear, () =>
                  onBackToGroups?.(),
                )
              }
            >
              {parentTitleName
                ? `返回「${parentTitleName}」成員管理`
                : "返回職稱管理"}
            </button>
          </div>
        </div>
      </section>
    );
  }

  /** v1.86.1：單位成員管理改跳獨立頁（原內嵌面板已移入 renderUnitMemberPanel）；v1.87.0：加入區移到既有成員清單上方 */
  function renderUnitMemberPanel() {
    if (!managingUnitCode) return null;
    // v1.89.54 C 件：加入區單位篩選（只篩候選人顯示，不影響寫入）。
    const unitFilteredCandidates = unitAddUnitFilter
      ? unitCandidates.filter((u) => u.unitCode === unitAddUnitFilter)
      : unitCandidates;
    return (
      <section className="panel data-panel">
        <div className="panel-inset divided">
          {/* v1.89.54 C 件：加入改統一流程——逗號輸入／搜尋＋勾選→加入暫存→儲存一次寫入 */}
          <div className="form-field" style={{ maxWidth: 480 }}>
            <label className="field-label">加入人員（逗號清單）</label>
            <input
              className="text-input"
              placeholder="輸入職編或姓名，例如：930462,王小明,789012"
              value={unitPendingInput}
              onChange={(e) => setUnitPendingInput(e.target.value)}
            />
            <p className="settings-note">{UNIFIED_ADD_COMMA_HINT}</p>
          </div>
          <div className="form-actions">
            <button
              type="button"
              className="button button-outline"
              disabled={unitPendingInput.trim() === "" || unitBusy}
              onClick={handleUnitPendingResolve}
            >
              解析並加入暫存
            </button>
          </div>
          {renderPendingNotices({
            notices: unitPendingNotices,
            ambiguous: unitPendingAmbiguous,
            onPick: handleUnitPendingPick,
            onClearNotices: handleUnitPendingClearNotices,
          })}
          <FormSelect label="依單位篩選候選人" maxWidth={320} value={unitAddUnitFilter}
                onChange={(e) => setUnitAddUnitFilter(e.target.value)}>
                <option value="">全部單位</option>
                {units.map((u) => (
                  <option key={u.code} value={u.code}>
                    {u.name}（{u.code}）
                  </option>
                ))}
              </FormSelect>
          <div className="form-field" style={{ maxWidth: 320 }}>
            <label className="field-label">加入人員（搜尋＋勾選）</label>
            <input
              className="text-input"
              placeholder="輸入職編或姓名搜尋"
              value={unitAddSearch}
              onChange={(e) => setUnitAddSearch(e.target.value)}
            />
          </div>
          {unitAddSearch.trim() !== "" &&
            (unitFilteredCandidates.length === 0 ? (
              <p className="settings-note">無符合的在職人員。</p>
            ) : (
              <>
                <div className="table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th style={{ width: 36 }}>
                          <input
                            type="checkbox"
                            checked={
                              unitFilteredCandidates.length > 0 &&
                              unitFilteredCandidates.every((u) =>
                                unitAddChecked.includes(u.staffId),
                              )
                            }
                            onChange={(e) =>
                              setUnitAddChecked(
                                e.target.checked
                                  ? unitFilteredCandidates.map((u) => u.staffId)
                                  : [],
                              )
                            }
                            aria-label="全選"
                          />
                        </th>
                        <th>職編</th>
                        <th>姓名</th>
                        <th>所屬單位</th>
                      </tr>
                    </thead>
                    <tbody>
                      {unitFilteredCandidates.map((u) => (
                        <tr key={u.staffId}>
                          <td>
                            <input
                              type="checkbox"
                              checked={unitAddChecked.includes(u.staffId)}
                              onChange={(e) =>
                                setUnitAddChecked((prev) =>
                                  e.target.checked
                                    ? [...prev, u.staffId]
                                    : prev.filter((x) => x !== u.staffId),
                                )
                              }
                              aria-label={`選擇 ${u.staffId}`}
                            />
                          </td>
                          <td>{u.staffId}</td>
                          <td>{maskName(u.name)}</td>
                          <td>{u.unitCode || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="form-actions">
                  <button
                    className="button button-primary"
                    disabled={unitAddChecked.length === 0 || unitBusy}
                    onClick={handleUnitMemberAdd}
                  >
                    加入暫存（{unitAddChecked.length}）
                  </button>
                </div>
              </>
            ))}
          {renderPendingSave({
            pending: unitPending,
            busy: unitBusy,
            onRemove: handleUnitPendingRemove,
            onClear: handleUnitPendingClear,
            onSave: handleUnitPendingSave,
          })}
          <MemberChecklist
            title={`單位 ${managingUnitCode} 的成員`}
            note="加入／移除人員（改 person.unitCode）"
            columns={[{ key: "title", label: "職稱" }]}
            items={unitMembers.map((u) => ({
              id: u.staffId,
              label: maskName(u.name),
              fields: { title: u.title || "" },
            }))}
            checked={unitMemberChecked}
            onToggle={(id, next) =>
              setUnitMemberChecked((prev) =>
                next ? [...prev, id] : prev.filter((x) => x !== id),
              )
            }
            onToggleAll={(next) =>
              setUnitMemberChecked(
                next ? unitMembers.map((u) => u.staffId) : [],
              )
            }
            onRemoveSelected={handleUnitMembersRemove}
            removeLabel="批次移出"
            busy={unitBusy}
          />
          <div className="form-actions">
            <button
              className="button button-outline"
              onClick={() =>
                guardUnsavedThen(unitPending, handleUnitPendingClear, () =>
                  onBackToGroups?.(),
                )
              }
            >
              返回單位管理
            </button>
          </div>
        </div>
      </section>
    );
  }

  /** v1.87.0：督導負責單位管理獨立頁（由職稱成員管理頁的督導頁進入） */
  function renderTitleUnitPanel() {
    if (!titleUnitSupervisor) return null;
    const sup = titleUnitSupervisor;
    const parentTitleName =
      memberPage?.parent?.kind === "title"
        ? (titles.find((t) => t.id === memberPage.parent!.id)?.name ?? "")
        : "";
    return (
      <section className="panel data-panel">
        <div className="panel-inset divided">
          <div className="form-field" style={{ maxWidth: 320 }}>
            <label className="field-label">加入負責單位</label>
            <input
              className="text-input"
              placeholder="輸入單位代號或名稱搜尋"
              value={titleUnitAddSearch}
              onChange={(e) => setTitleUnitAddSearch(e.target.value)}
            />
          </div>
          {titleUnitAddSearch.trim() !== "" &&
            (titleUnitCandidates.length === 0 ? (
              <p className="settings-note">無符合的單位。</p>
            ) : (
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th style={{ width: 36 }}>
                        <input
                          type="checkbox"
                          checked={
                            titleUnitCandidates.length > 0 &&
                            titleUnitCandidates.every((u) =>
                              titleUnitAddChecked.includes(u.code),
                            )
                          }
                          onChange={(e) =>
                            setTitleUnitAddChecked(
                              e.target.checked
                                ? titleUnitCandidates.map((u) => u.code)
                                : [],
                            )
                          }
                          aria-label="全選"
                        />
                      </th>
                      <th>單位代號</th>
                      <th>單位名稱</th>
                    </tr>
                  </thead>
                  <tbody>
                    {titleUnitCandidates.map((u) => (
                      <tr key={u.code}>
                        <td>
                          <input
                            type="checkbox"
                            checked={titleUnitAddChecked.includes(u.code)}
                            onChange={(e) =>
                              setTitleUnitAddChecked((prev) =>
                                e.target.checked
                                  ? [...prev, u.code]
                                  : prev.filter((x) => x !== u.code),
                              )
                            }
                            aria-label={`選擇 ${u.code}`}
                          />
                        </td>
                        <td>{u.code}</td>
                        <td>{u.name}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          {titleUnitCandidates.length > 0 && (
            <div className="form-actions">
              <button
                className="button button-primary"
                disabled={titleUnitAddChecked.length === 0 || titleUnitBusy}
                onClick={handleTitleUnitsAdd}
              >
                加入所選（{titleUnitAddChecked.length}）
              </button>
            </div>
          )}
          <div className="form-actions">
            <BatchImporter
              sampleBaseName={`督導「${maskName(sup.name)}」負責單位範例`}
              sampleRows={[TITLE_UNIT_HEADER, ["加護病房", "加護病房"]]}
              header={TITLE_UNIT_HEADER}
              validateRows={validateTitleUnitRows}
              importRows={importTitleUnitRows}
              sampleNote="範本欄位：單位代號、單位名稱；單位須已存在於單位資料。"
              onDone={() => loadUsers()}
              onAction={onAction}
            />
          </div>
          <MemberChecklist
            title={`督導 ${maskName(sup.name)}（${sup.staffId}）的負責單位`}
            note="加入／移除單位（寫入該督導的 titleUnitCodes）"
            emptyText="此督導尚無負責單位。"
            items={titleUnits.map((u) => ({
              id: u.code,
              label: u.name,
            }))}
            checked={titleUnitChecked}
            onToggle={(id, next) =>
              setTitleUnitChecked((prev) =>
                next ? [...prev, id] : prev.filter((x) => x !== id),
              )
            }
            onToggleAll={(next) =>
              setTitleUnitChecked(
                next ? titleUnits.map((u) => u.code) : [],
              )
            }
            onRemoveSelected={handleTitleUnitsRemove}
            removeLabel="批次移出"
            busy={titleUnitBusy}
          />
          <div className="form-actions">
            <button
              className="button button-outline"
              onClick={() => onBackToGroups?.()}
            >
              {parentTitleName
                ? `返回「${parentTitleName}」成員管理`
                : "返回職稱管理"}
            </button>
          </div>
        </div>
      </section>
    );
  }

  return {
    renderRoleMemberPanel,
    renderTitleMemberPanel,
    renderTitleUnitPanel,
    renderUnitMemberPanel,
    renderLevelCreate,
    titleSections,
    renderLevelNav,
    selectedRoleLevelId,
    selectedTitleLevelId,
    renderTitleTable,
    roleSections,
    renderRoleTable,
  };
}
