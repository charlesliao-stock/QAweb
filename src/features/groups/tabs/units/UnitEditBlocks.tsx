/**
 * 單位編輯頁三方塊（v1.89.43，單位編輯獨立頁 unit-edit；三方塊直向排列、
 * 版式比照品管組頁）：
 * 一、幹部（單位召集人／單位執行幹事／單位執行秘書）；
 * 二、工作小組（單位層級，與品管組工作小組分屬兩套，Q4 B）；
 * 三、人員（該單位成員，職編／姓名／職稱／狀態，v1.89.44 18 A 補狀態欄）。
 * 清單欄位（2026-12-07 使用者重提版）：幹部／小組為角色、人名、職稱、
 * 職編、操作[編輯/刪除]——已在該單位內，不設單位欄，不照搬品管組頁五欄；
 * 人員為職編、姓名、職稱（「識別證編號」即職編，統一用「職編」）。
 *
 * 資料模型（Q4 B，單位層級小組）：
 * - 單位工作小組沿用 groups 集合，以 unitCode 指向所屬單位（parentGroupId 為空）；
 *   loader 三路分流（品管組／品管組工作小組／單位工作小組）明確排除，互不出現；
 * - 成員與幹部沿用 users.memberships（groupId 指向單位工作小組 id 或單位所屬
 *   品管組 id；未歸組單位以 "__ungrouped__" 暫存，與人員編輯同一作法）；
 * - 人員方塊與人員頁同一份 users 來源（改 unitCode，不複製一份）。
 * 角色選項讀 roles 集合（Q5）：幹部＝單位範圍＋召集人／執行幹事類；
 * 小組＝單位範圍＋組長／組員類；管理者未新增該類角色時下拉為空、顯示提示，
 * 不寫死「單位召集人」等名稱。呈報鏈／權限推導仍以已知五角常數為準。
 * 僅系統管理員可編輯（units／groups 寫入 rules 限幹事以上；幹部 memberships
 * 寫入亦同組織架構，召集人受 rules orgRoleNames 五角限制，見回報）。
 * 停用者不可再被選取（Q6）：挑選與新增皆擋。
 */
import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { maskName } from "../../../../lib/mask";
import { getFirebaseDb } from "../../../../lib/firebase";
import {
  collection,
  doc,
  deleteDoc,
  setDoc,
  updateDoc,
  writeBatch,
  serverTimestamp,
  type WriteBatch,
} from "../../../../lib/db";
import {
  mergeMembership,
  applyMembershipEdit,
  deriveGroupIds,
  deriveStoredRoles,
  UNGROUPED_GROUP_ID,
  type Membership,
} from "../../../../lib/roleIdentity";
import { auditFields, commitInBatches } from "../../model/forms";
import {
  registerUnsavedPending,
  resolveTokens,
  validatePending,
  hasUnsavedPending,
  unsavedLeaveMessage,
  saveThenForceRefetch,
  UNIFIED_ADD_COMMA_HINT,
  type PendingAdd,
  type PendingIssue,
  type UnknownToken,
  type AmbiguousToken,
} from "../../model/unifiedAdd";
import { toErrorMessage } from "../../../../lib/errors";
import {
  isOfficerLevelRole,
  isWorkgroupLevelRole,
  orgRoleShortLabel,
  roleScopeOf,
  unitWorkGroupsOf,
} from "../../../../lib/orgStructure";
import { displayRoleName } from "../../../../lib/orgLevels";
import type { GroupsCtx } from "../../hooks/useGroupsCtx";
import type { GroupRow, UserRow } from "../../model/types";
import { PersonPicker } from "../OrgStructureTab";

/** 單位層級幹部角色選項（單位範圍＋召集人／執行幹事類；無符合者回傳空陣列）。 */
function unitOfficerRoleOptions(
  roleOptions: ReadonlyArray<{ name: string; scope?: "group" | "unit" }>,
): ReadonlyArray<{ value: string; label: string }> {
  return roleOptions
    .filter(
      (o) =>
        (o.scope ?? roleScopeOf(o.name)) === "unit" &&
        isOfficerLevelRole(o.name),
    )
    .map((o) => ({ value: o.name, label: orgRoleShortLabel(o.name) }));
}

/** 單位層級工作小組角色選項（單位範圍＋組長／組員類；無符合者回傳空陣列）。 */
function unitWorkgroupRoleOptions(
  roleOptions: ReadonlyArray<{ name: string; scope?: "group" | "unit" }>,
): ReadonlyArray<{ value: string; label: string }> {
  return roleOptions
    .filter(
      (o) =>
        (o.scope ?? roleScopeOf(o.name)) === "unit" &&
        isWorkgroupLevelRole(o.name),
    )
    .map((o) => ({ value: o.name, label: orgRoleShortLabel(o.name) }));
}

/* ================= v1.89.54 B2：暫存加入純邏輯（可單元測試，不碰 Firestore） ================= */

/** 暫存待加入＋本次指定角色（整批同一角色，Q4 A；角色於加入暫存時取自下拉選）。 */
export type PendingRoleAdd = PendingAdd & { role: string };

/** 幹部列由 unitCode＋角色推導（不綁定單一 membership groupId）；移除／改角
 * 時把該人員持有此角色的全部登記一併處理，避免列出卻刪不掉。 */
export function stripRoleEverywhere(memberships: Membership[], role: string): Membership[] {
  return memberships
    .map((m) => ({ ...m, roles: m.roles.filter((r) => r !== role) }))
    .filter((m) => m.roles.length > 0);
}

/**
 * 逗號解析結果併入暫存：已在暫存者列為重複（不重複加入）；其餘帶入本次指定角色。
 * 呼叫端先以 resolveTokens 解析輸入，再以此函式合併（PersonPicker 單人挑選亦同）。
 */
export function stageResolvedPending(
  pending: readonly PendingRoleAdd[],
  found: readonly PendingAdd[],
  role: string,
): { next: PendingRoleAdd[]; duplicates: UnknownToken[] } {
  const seen = new Set(pending.map((p) => p.staffId));
  const next: PendingRoleAdd[] = [...pending];
  const duplicates: UnknownToken[] = [];
  for (const item of found) {
    if (seen.has(item.staffId)) {
      duplicates.push({ token: item.token, reason: "重複" });
      continue;
    }
    seen.add(item.staffId);
    next.push({ ...item, role });
  }
  return { next, duplicates };
}

/** 召集人類角色判定（不寫死品管組召集人常數）：幹部層級且名稱含「召集人」。 */
export function isConvenerLikeRole(role: string): boolean {
  return isOfficerLevelRole(role) && role.includes("召集人");
}

/**
 * 召集人一位取代檢查（儲存時才問，參考 lib/orgStructure.ts
 * checkConvenerReplacement）：暫存內含召集人類角色、且現有幹部列已有另一人
 * 持同角色時，回傳每位現任者（由呼叫端 window.confirm 後才寫入）。
 */
export function findConvenerReplacements(
  pending: readonly PendingRoleAdd[],
  existingRows: readonly { staffId: string; role: string }[],
): Array<{ role: string; holderStaffId: string }> {
  const out: Array<{ role: string; holderStaffId: string }> = [];
  const seen = new Set<string>();
  for (const item of pending) {
    if (!isConvenerLikeRole(item.role)) continue;
    for (const row of existingRows) {
      if (row.role !== item.role || row.staffId === item.staffId) continue;
      const key = `${item.role}|${row.staffId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ role: item.role, holderStaffId: row.staffId });
    }
  }
  return out;
}

/** 同一批暫存內同一召集人類角色有兩位以上新任者：儲存時擋下（召集人只設一位）。 */
export function findDuplicateConvenerPending(
  pending: readonly PendingRoleAdd[],
): string[] {
  const counts = new Map<string, number>();
  for (const item of pending) {
    if (!isConvenerLikeRole(item.role)) continue;
    counts.set(item.role, (counts.get(item.role) ?? 0) + 1);
  }
  return [...counts.entries()]
    .filter(([, count]) => count > 1)
    .map(([role]) => role);
}

export interface RoleMembershipWritePlan {
  staffId: string;
  memberships: Membership[];
  groupIds: string[];
  roles: string[];
}

/**
 * 依暫存＋召集人取代算出每人最終 memberships（一人一筆：先以目前 memberships
 * 為底合併加入、再對現任召集人 stripRoleEverywhere，取代與加入同批不互相覆蓋）。
 * 呼叫端再把每筆寫成 b.update(users/{staffId}, {memberships, groupIds, roles,
 * ...auditFields}) 的 op，走 commitInBatches（沿用 useGroupsUserActions
 * addRoleToUser 的 op 形狀：mergeMembership 後更新 memberships／groupIds／roles）。
 */
export function planRoleMembershipWrites(args: {
  pending: readonly PendingRoleAdd[];
  users: readonly UserRow[];
  groupId: string;
  replacements: readonly { role: string; holderStaffId: string }[];
}): RoleMembershipWritePlan[] {
  const finalMemberships = new Map<string, Membership[]>();
  const baseOf = (staffId: string): Membership[] => {
    const cur = finalMemberships.get(staffId);
    if (cur) return cur;
    const row = args.users.find((u) => u.staffId === staffId);
    const base = row ? row.memberships : [];
    finalMemberships.set(staffId, base);
    return base;
  };
  for (const item of args.pending) {
    finalMemberships.set(
      item.staffId,
      mergeMembership(baseOf(item.staffId), args.groupId, [item.role]),
    );
  }
  for (const rep of args.replacements) {
    finalMemberships.set(
      rep.holderStaffId,
      stripRoleEverywhere(baseOf(rep.holderStaffId), rep.role),
    );
  }
  const plans: RoleMembershipWritePlan[] = [];
  for (const [staffId, memberships] of finalMemberships) {
    const row = args.users.find((u) => u.staffId === staffId);
    if (!row) continue;
    plans.push({
      staffId,
      memberships,
      groupIds: deriveGroupIds(memberships),
      roles: deriveStoredRoles(memberships, row.roles),
    });
  }
  return plans;
}

export interface MemberUnitWritePlan {
  staffId: string;
  beforeUnitCode: string;
  beforeTitleId: string;
  beforeTitle: string;
  /** 保留原職稱（與原 handleMemberAdd 同語意：titleId 優先、否則 title 名稱）。 */
  title: string;
  titleId: string;
}

/**
 * 人員加入單位寫入計畫（改 unitCode、職稱保留原值）：每筆含異動前後，
 * 呼叫端寫成 b.update(users/{staffId}, {unitCode, title, titleId, ...auditFields})
 * ＋b.set(auditLogs, 人員單位異動 before/after) 的 op，走 commitInBatches。
 */
export function planMemberUnitWrites(args: {
  pending: readonly PendingAdd[];
  users: readonly UserRow[];
  titles: readonly { id: string; name: string }[];
}): MemberUnitWritePlan[] {
  const plans: MemberUnitWritePlan[] = [];
  for (const item of args.pending) {
    const target = args.users.find((u) => u.staffId === item.staffId);
    if (!target) continue;
    const retained = target.titleId
      ? args.titles.find((t) => t.id === target.titleId)
      : args.titles.find((t) => t.name === target.title);
    plans.push({
      staffId: item.staffId,
      beforeUnitCode: target.unitCode,
      beforeTitleId: target.titleId,
      beforeTitle: target.title,
      title: retained?.name ?? "",
      titleId: retained?.id ?? "",
    });
  }
  return plans;
}

/** 單位內角色表工具列 API（標題列＋「新增人員」開關，由呼叫端決定整列內容）。 */
type UnitRoleTableToolbarApi = {
  addOpen: boolean;
  onToggleAdd: () => void;
};

/**
 * 單位內角色表（幹部／工作小組共用；2026-12-07 使用者重提版欄位）：
 * 角色／人名／職稱／職編／操作[編輯/刪除]——已在該單位內，不設單位欄；
 * 不設選取欄／批次刪除（逐筆編輯／刪除）。與品管組頁 OrgRoleTable
 * （選取／角色／職稱／單位／職編／人名／操作）欄位不同，故另立此表，不共用。
 */
function UnitRoleTable({
  rows,
  roleOptions,
  users,
  busy,
  toolbar,
  onAdd,
  onChangeRole,
  onRemoveOne,
  commaInput,
  onCommaInput,
  onCommaSubmit,
  unknown,
  ambiguous,
  onAmbiguousPick,
  pending,
  onRemovePending,
  onSavePending,
}: {
  rows: Array<{ staffId: string; name: string; role: string; title: string }>;
  roleOptions: readonly { value: string; label: string }[];
  users: UserRow[];
  busy: boolean;
  toolbar: (api: UnitRoleTableToolbarApi) => ReactNode;
  onAdd: (staffId: string, role: string) => void;
  onChangeRole: (staffId: string, oldRole: string, newRole: string) => void;
  onRemoveOne: (staffId: string, role: string) => void;
  /** v1.89.54 B2：逗號暫存加入（單一框、半形逗號分隔；挑選路徑同樣進暫存、不即寫）。 */
  commaInput: string;
  onCommaInput: (value: string) => void;
  onCommaSubmit: (role: string) => void;
  unknown: UnknownToken[];
  ambiguous: AmbiguousToken[];
  onAmbiguousPick: (token: string, staffId: string, role: string) => void;
  pending: PendingRoleAdd[];
  onRemovePending: (staffId: string) => void;
  onSavePending: () => void;
}) {
  const [addRole, setAddRole] = useState(roleOptions[0]?.value ?? "");
  const [addOpen, setAddOpen] = useState(false);
  /** 正在逐筆編輯角色的列（操作欄「編輯」點後進入；選新角色即儲存）。 */
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const addRoleId = useId();
  const rowKey = (row: { staffId: string; role: string }) => `${row.staffId}|${row.role}`;
  // roleOptions 由 roles 集合非同步載入：載入後若目前值不在選項內，改選第一項。
  useEffect(() => {
    if (roleOptions.length === 0) return;
    if (!roleOptions.some((o) => o.value === addRole)) {
      setAddRole(roleOptions[0].value);
    }
  }, [roleOptions, addRole]);
  // 新增排除：已持有「本次指定角色」者不列入挑選（同一人可兼多角，僅同角色不重複加入）。
  const excludeStaffIds = rows
    .filter((r) => r.role === addRole)
    .map((r) => r.staffId);

  return (
    <div>
      {toolbar({ addOpen, onToggleAdd: () => setAddOpen((v) => !v) })}
      {addOpen && (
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
          <label className="field-label" htmlFor={`${addRoleId}-comma`}>
            多位加入（逗號分隔，加入暫存、按儲存才寫入）
          </label>
          <span className="org-add-controls">
            <input
              id={`${addRoleId}-comma`}
              className="text-input"
              value={commaInput}
              disabled={busy}
              placeholder="例如 930462,王小明,789012"
              onChange={(event) => onCommaInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  onCommaSubmit(addRole);
                }
              }}
              aria-label="多位加入：職編或姓名，以半形逗號分隔"
            />
            <button
              type="button"
              className="button button-primary button-sm"
              disabled={busy || !commaInput.trim()}
              onClick={() => onCommaSubmit(addRole)}
            >
              加入暫存
            </button>
          </span>
          <p className="settings-note">
            {UNIFIED_ADD_COMMA_HINT}本單位固定，不需選單位；加入後即歸屬本單位。
          </p>
          {unknown.length > 0 && (
            <ul className="org-add-unknown">
              {unknown.map((u) => (
                <li key={`${u.token}|${u.reason}`}>
                  「{u.token}」：{u.reason}
                </li>
              ))}
            </ul>
          )}
          {ambiguous.length > 0 && (
            <div className="org-add-ambiguous">
              {ambiguous.map((a) => (
                <div key={a.token}>
                  <p>
                    「{a.token}」有多位同名，請挑一位：
                  </p>
                  <span className="org-picker-list">
                    {a.candidates.map((c) => (
                      <button
                        key={c.staffId}
                        type="button"
                        className="text-button org-picker-item"
                        disabled={busy}
                        onClick={() => onAmbiguousPick(a.token, c.staffId, addRole)}
                      >
                        {maskName(c.name)}（{c.staffId}）{c.unitCode ? `・${c.unitCode}` : ""}
                      </button>
                    ))}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {pending.length > 0 && (
        <div className="org-add-pending">
          <p className="settings-note">
            以下 {pending.length} 位尚未儲存（按「儲存」才寫入，離開會遺失）：
          </p>
          <ul className="org-add-pending-list">
            {pending.map((p) => (
              <li key={p.staffId}>
                {maskName(p.name)}（{p.staffId}）・{orgRoleShortLabel(p.role)}・未儲存{" "}
                <button
                  type="button"
                  className="text-button"
                  disabled={busy}
                  onClick={() => onRemovePending(p.staffId)}
                >
                  取消
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="button button-primary button-sm"
            disabled={busy || pending.length === 0}
            onClick={onSavePending}
          >
            儲存（{pending.length} 位未儲存）
          </button>
        </div>
      )}
      {rows.length === 0 ? (
        <p className="org-role-empty">尚無人員，點右上「新增人員」加入。</p>
      ) : (
        <div className="table-scroll org-table-wrap">
          <table className="permission-table org-role-table">
            <thead>
              <tr>
                <th>角色</th>
                <th>人名</th>
                <th>職稱</th>
                <th>職編</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const key = rowKey(row);
                const editing = editingKey === key;
                return (
                  <tr key={key}>
                    <td>
                      {editing ? (
                        <select
                          className="text-input org-role-select"
                          value={row.role}
                          disabled={busy}
                          onChange={(event) => {
                            onChangeRole(row.staffId, row.role, event.target.value);
                            setEditingKey(null);
                          }}
                          aria-label={`${maskName(row.name)}的角色`}
                        >
                          {roleOptions.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="org-role-pill">
                          {orgRoleShortLabel(row.role)}
                        </span>
                      )}
                    </td>
                    <td>{maskName(row.name)}</td>
                    <td>{row.title || "—"}</td>
                    <td className="org-staff-id">{row.staffId}</td>
                    <td>
                      {editing ? (
                        <button
                          type="button"
                          className="text-button"
                          disabled={busy}
                          onClick={() => setEditingKey(null)}
                        >
                          取消
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="text-button"
                            disabled={busy}
                            onClick={() => setEditingKey(key)}
                          >
                            編輯
                          </button>{" "}
                          <button
                            type="button"
                            className="text-button"
                            disabled={busy}
                            onClick={() => onRemoveOne(row.staffId, row.role)}
                          >
                            刪除
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function UnitEditBlocks({
  ctx,
  unitCode,
}: {
  ctx: GroupsCtx;
  unitCode: string;
}) {
  const {
    users,
    units,
    titles,
    unitWorkGroups,
    roleOptions,
    user,
    loadMaster,
    loadUsers,
    onAction,
    groupNameOf,
  } = ctx;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [newWorkGroupName, setNewWorkGroupName] = useState("");
  const [showAddWorkGroup, setShowAddWorkGroup] = useState(false);
  const [renameDraft, setRenameDraft] = useState<Record<string, string>>({});
  const [editingWorkGroupId, setEditingWorkGroupId] = useState<string | null>(null);
  const [memberSearch, setMemberSearch] = useState("");
  /** v1.89.54 B2：暫存加入（共用狀態在 UnitEditBlocks 層級，三方塊各一份互不干擾；
   * 工作小組每小組一份 pending，以 wg.id 為 key；寫入前只暫存、不即寫）。 */
  const [officerPending, setOfficerPending] = useState<PendingRoleAdd[]>([]);
  const [officerInput, setOfficerInput] = useState("");
  const [officerUnknown, setOfficerUnknown] = useState<UnknownToken[]>([]);
  const [officerAmbiguous, setOfficerAmbiguous] = useState<AmbiguousToken[]>([]);
  const [wgPending, setWgPending] = useState<Record<string, PendingRoleAdd[]>>({});
  const [wgInput, setWgInput] = useState<Record<string, string>>({});
  const [wgUnknown, setWgUnknown] = useState<Record<string, UnknownToken[]>>({});
  const [wgAmbiguous, setWgAmbiguous] = useState<Record<string, AmbiguousToken[]>>({});
  const [memberPending, setMemberPending] = useState<PendingAdd[]>([]);
  const [memberInput, setMemberInput] = useState("");
  const [memberUnknown, setMemberUnknown] = useState<UnknownToken[]>([]);
  const [memberAmbiguous, setMemberAmbiguous] = useState<AmbiguousToken[]>([]);

  // v1.89.54 整合（Q2 A 遺留）：三方塊未儲存筆數合計，登記到跨頁登記中心，
  // 供 UnitEditPage 返回前攔截（方塊頂提醒原地不動）；beforeunload 比照 B1。
  const unitBlocksPendingCount =
    officerPending.length +
    Object.values(wgPending).flat().length +
    memberPending.length;
  useEffect(() => {
    return registerUnsavedPending("unit-edit-blocks", {
      getCount: () => unitBlocksPendingCount,
      clear: () => {
        setOfficerPending([]);
        setWgPending({});
        setMemberPending([]);
      },
    });
  }, [unitBlocksPendingCount]);
  useEffect(() => {
    if (unitBlocksPendingCount === 0) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [unitBlocksPendingCount]);

  const unit = units.find((u) => u.code === unitCode) ?? null;
  const unitName = unit ? unit.name : unitCode;
  const officerOptions = useMemo(
    () => unitOfficerRoleOptions(roleOptions),
    [roleOptions],
  );
  const workgroupOptions = useMemo(
    () => unitWorkgroupRoleOptions(roleOptions),
    [roleOptions],
  );
  const unitWgs = useMemo(
    () => unitWorkGroupsOf(unitWorkGroups, unitCode),
    [unitWorkGroups, unitCode],
  );
  const unitNameByCode = useMemo(
    () => new Map(units.map((u) => [u.code, u.name])),
    [units],
  );

  /** 幹部列：本單位人員持有單位級幹部角色者（membership 角色分類判定）。
   * 同一人同一角色可能登記於多個群組（歸組異動殘留），以 staffId|角色去重。 */
  const officerRows = useMemo(() => {
    const rows: Array<{
      staffId: string;
      name: string;
      unitCode: string;
      unitName: string;
      role: string;
      title: string;
    }> = [];
    const seen = new Set<string>();
    for (const u of users) {
      if (u.unitCode !== unitCode) continue;
      for (const m of u.memberships) {
        for (const role of m.roles) {
          if (roleScopeOf(role) !== "unit" || !isOfficerLevelRole(role)) continue;
          const key = `${u.staffId}|${role}`;
          if (seen.has(key)) continue;
          seen.add(key);
          rows.push({
            staffId: u.staffId,
            name: u.name,
            unitCode: u.unitCode,
            unitName: unitNameByCode.get(u.unitCode) ?? u.unitCode,
            role,
            title: u.title ?? "",
          });
        }
      }
    }
    return rows;
  }, [users, unitCode, unitNameByCode]);

  /** 某單位工作小組的成員列（membership groupId 指向該小組、組長／組員類角色）。 */
  function workgroupRows(wg: GroupRow) {
    const rows: Array<{
      staffId: string;
      name: string;
      unitCode: string;
      unitName: string;
      role: string;
      title: string;
    }> = [];
    for (const u of users) {
      for (const m of u.memberships) {
        if (m.groupId !== wg.id) continue;
        for (const role of m.roles) {
          if (!isWorkgroupLevelRole(role)) continue;
          rows.push({
            staffId: u.staffId,
            name: u.name,
            unitCode: u.unitCode,
            unitName: unitNameByCode.get(u.unitCode) ?? u.unitCode,
            role,
            title: u.title ?? "",
          });
        }
      }
    }
    return rows;
  }

  /** 本單位成員（unitCode 連動人員主檔，不複製）。 */
  const members = useMemo(
    () =>
      users
        .filter((u) => u.unitCode === unitCode)
        .sort((a, b) => a.staffId.localeCompare(b.staffId, "zh-Hant")),
    [users, unitCode],
  );
  const memberCandidates = useMemo(() => {
    const kw = memberSearch.trim().toLowerCase();
    if (!kw) return [];
    return users
      .filter(
        (u) =>
          // v1.89.43 Q6：停用者不可再被選取。
          u.status !== "停用" &&
          u.unitCode !== unitCode &&
          (u.staffId.toLowerCase().includes(kw) ||
            u.name.toLowerCase().includes(kw)),
      )
      .slice(0, 8);
  }, [users, unitCode, memberSearch]);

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

  /** 幹部列由 unitCode＋角色推導（不綁定單一 membership groupId：單位歸組
   * 異動或暫存 "__ungrouped__" 都可能讓登記群組與現行所屬不同）；移除／改角
   * 時把該人員持有此角色的全部登記一併處理，避免列出卻刪不掉
   * （stripRoleEverywhere 見模組層，暫存寫入計畫共用）。 */

  /** 單一群組列移除一角（該列角色清空則整列刪除，沿用 applyMembershipEdit Q6 語義）。 */
  function removeRoleFromMembership(
    memberships: Membership[],
    groupId: string,
    role: string,
  ): Membership[] {
    const row = memberships.find((m) => m.groupId === groupId);
    if (!row) return memberships;
    return applyMembershipEdit(
      memberships,
      groupId,
      groupId,
      row.roles.filter((r) => r !== role),
    );
  }

  /** 幹部：單位級角色登記的群組＝單位所屬品管組（未歸組暫存 "__ungrouped__"，
   * 與人員編輯同一作法；單位日後歸組後儲存時補回）。 */
  function officerGroupId(): string {
    return unit?.groupId || UNGROUPED_GROUP_ID;
  }

  /** 幹部：逗號輸入進暫存（resolveTokens → found 進 pending、unknown／ambiguous 列出）。 */
  function stageOfficerComma(role: string) {
    const result = resolveTokens(officerInput, users);
    const staged = stageResolvedPending(officerPending, result.found, role);
    setOfficerPending(staged.next);
    setOfficerUnknown([...result.unknown, ...staged.duplicates]);
    setOfficerAmbiguous(result.ambiguous);
    setOfficerInput("");
  }

  /** 幹部：PersonPicker 單人挑選同樣進暫存、不即寫（停用者擋下）。 */
  function stageOfficerPick(staffId: string, role: string) {
    const target = users.find((u) => u.staffId === staffId);
    if (!target) return;
    if (target.status === "停用") {
      setError(`人員 ${maskName(target.name)}（${staffId}）已停用，無法再指派角色。`);
      return;
    }
    const staged = stageResolvedPending(
      officerPending,
      [{ staffId: target.staffId, name: target.name, unitCode: target.unitCode, token: staffId }],
      role,
    );
    if (staged.duplicates.length > 0) {
      setOfficerUnknown(staged.duplicates);
      return;
    }
    setOfficerPending(staged.next);
    setOfficerUnknown([]);
  }

  /** 幹部：同名候選挑一個後進暫存。 */
  function pickOfficerAmbiguous(token: string, staffId: string, role: string) {
    stageOfficerPick(staffId, role);
    setOfficerAmbiguous((cur) => cur.filter((a) => a.token !== token));
  }

  /** 幹部／工作小組共用儲存：validatePending（同角色現有成員才算已是成員）→
   * 召集人取代確認（儲存時才問）→ commitInBatches → saveThenForceRefetch。 */
  async function handleSaveRolePending(args: {
    pending: PendingRoleAdd[];
    groupId: string;
    existingRows: Array<{ staffId: string; role: string }>;
    groupLabel: string;
    onSaved: () => void;
  }) {
    const { pending, groupId, existingRows, groupLabel, onSaved } = args;
    if (!user || pending.length === 0) return;
    const dupConvenerRoles = findDuplicateConvenerPending(pending);
    if (dupConvenerRoles.length > 0) {
      setError(
        `召集人只設一位：同一批暫存內「${dupConvenerRoles.join("、")}」有兩位以上新任者，請先取消多餘者再儲存。`,
      );
      return;
    }
    const issues: PendingIssue[] = [];
    for (const role of [...new Set(pending.map((p) => p.role))]) {
      issues.push(
        ...validatePending(pending.filter((p) => p.role === role), {
          existingStaffIds: existingRows
            .filter((r) => r.role === role)
            .map((r) => r.staffId),
          users,
        }),
      );
    }
    if (issues.length > 0) {
      setError(`以下人員無法儲存：${issues.map((i) => i.error).join("；")}（請先取消後再儲存）`);
      return;
    }
    const replacements = findConvenerReplacements(pending, existingRows);
    if (replacements.length > 0) {
      const holderNames = replacements
        .map((r) => {
          const holder = users.find((u) => u.staffId === r.holderStaffId);
          return `${maskName(holder?.name ?? r.holderStaffId)}（${r.holderStaffId}）`;
        })
        .join("、");
      const roles = [...new Set(replacements.map((r) => r.role))].join("、");
      if (
        !window.confirm(
          `${groupLabel}已有${roles} ${holderNames}（召集人只設一位）。確認後將由新任者取代，現任者的「${roles}」角色會被移除，是否繼續？`,
        )
      )
        return;
    }
    setBusy(true);
    setError("");
    try {
      const plans = planRoleMembershipWrites({ pending, users, groupId, replacements });
      const actorId = user.staffId;
      await saveThenForceRefetch({
        save: () =>
          commitInBatches(
            plans.map(
              (p) => (b: WriteBatch) =>
                b.update(doc(getFirebaseDb(), "users", p.staffId), {
                  memberships: p.memberships,
                  groupIds: p.groupIds,
                  roles: p.roles,
                  ...auditFields(actorId, false),
                }),
            ),
          ),
        reloadAll,
      });
      const names = pending.map((p) => `${maskName(p.name)}（${p.staffId}）`).join("、");
      onSaved();
      onAction(`已將 ${names} 加入${groupLabel}（${pending.length} 位）`);
    } catch (cause) {
      setError(`儲存失敗：${toErrorMessage(cause)}`);
    } finally {
      setBusy(false);
    }
  }

  /** 幹部：儲存本方塊暫存（groupId＝單位所屬品管組，未歸組暫存 "__ungrouped__"）。 */
  async function handleSaveOfficer() {
    await handleSaveRolePending({
      pending: officerPending,
      groupId: officerGroupId(),
      existingRows: officerRows,
      groupLabel: `「${unitName}」幹部`,
      onSaved: () => {
        setOfficerPending([]);
        setOfficerInput("");
        setOfficerUnknown([]);
        setOfficerAmbiguous([]);
      },
    });
  }

  async function handleChangeOfficer(staffId: string, oldRole: string, newRole: string) {
    const target = users.find((u) => u.staffId === staffId);
    if (!target || !user || oldRole === newRole) return;
    if (target.status === "停用") {
      setError(`人員 ${maskName(target.name)}（${staffId}）已停用，無法再變更角色。`);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const next = mergeMembership(
        stripRoleEverywhere(target.memberships, oldRole),
        officerGroupId(),
        [newRole],
      );
      await saveUserMemberships(target, next);
      await reloadAll();
      onAction(`已將 ${maskName(target.name)}（${staffId}）在「${unitName}」的角色改為${displayRoleName(newRole)}`);
    } catch (cause) {
      setError(`變更失敗：${toErrorMessage(cause)}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveOfficer(role: string, staffId: string) {
    const target = users.find((u) => u.staffId === staffId);
    if (!target || !user) return;
    if (
      !window.confirm(
        `確定移除 ${maskName(target.name)}（${staffId}）在「${unitName}」的「${displayRoleName(role)}」嗎？`,
      )
    )
      return;
    setBusy(true);
    setError("");
    try {
      await saveUserMemberships(
        target,
        stripRoleEverywhere(target.memberships, role),
      );
      await reloadAll();
      onAction(`已移除 ${maskName(target.name)}（${staffId}）在「${unitName}」的${displayRoleName(role)}`);
    } catch (cause) {
      setError(`移除失敗：${toErrorMessage(cause)}`);
    } finally {
      setBusy(false);
    }
  }

  /** 工作小組成員：逗號輸入進該小組暫存（按小組分 pending，互不干擾）。 */
  function stageWorkgroupComma(wgId: string, role: string) {
    const result = resolveTokens(wgInput[wgId] ?? "", users);
    const staged = stageResolvedPending(wgPending[wgId] ?? [], result.found, role);
    setWgPending((cur) => ({ ...cur, [wgId]: staged.next }));
    setWgUnknown((cur) => ({ ...cur, [wgId]: [...result.unknown, ...staged.duplicates] }));
    setWgAmbiguous((cur) => ({ ...cur, [wgId]: result.ambiguous }));
    setWgInput((cur) => ({ ...cur, [wgId]: "" }));
  }

  /** 工作小組成員：PersonPicker 單人挑選同樣進該小組暫存、不即寫（停用者擋下）。 */
  function stageWorkgroupPick(wgId: string, staffId: string, role: string) {
    const target = users.find((u) => u.staffId === staffId);
    if (!target) return;
    if (target.status === "停用") {
      setError(`人員 ${maskName(target.name)}（${staffId}）已停用，無法再指派角色。`);
      return;
    }
    const staged = stageResolvedPending(
      wgPending[wgId] ?? [],
      [{ staffId: target.staffId, name: target.name, unitCode: target.unitCode, token: staffId }],
      role,
    );
    if (staged.duplicates.length > 0) {
      setWgUnknown((cur) => ({ ...cur, [wgId]: staged.duplicates }));
      return;
    }
    setWgPending((cur) => ({ ...cur, [wgId]: staged.next }));
    setWgUnknown((cur) => ({ ...cur, [wgId]: [] }));
  }

  /** 工作小組成員：同名候選挑一個後進該小組暫存。 */
  function pickWorkgroupAmbiguous(wgId: string, token: string, staffId: string, role: string) {
    stageWorkgroupPick(wgId, staffId, role);
    setWgAmbiguous((cur) => ({
      ...cur,
      [wgId]: (cur[wgId] ?? []).filter((a) => a.token !== token),
    }));
  }

  /** 工作小組成員：儲存該小組暫存（groupId 指向該單位工作小組 id）。 */
  async function handleSaveWorkgroupMember(wg: GroupRow) {
    await handleSaveRolePending({
      pending: wgPending[wg.id] ?? [],
      groupId: wg.id,
      existingRows: workgroupRows(wg),
      groupLabel: `「${groupNameOf(wg.id)}」`,
      onSaved: () => {
        setWgPending((cur) => ({ ...cur, [wg.id]: [] }));
        setWgInput((cur) => ({ ...cur, [wg.id]: "" }));
        setWgUnknown((cur) => ({ ...cur, [wg.id]: [] }));
        setWgAmbiguous((cur) => ({ ...cur, [wg.id]: [] }));
      },
    });
  }

  async function handleChangeWorkgroupMember(wgId: string, staffId: string, oldRole: string, newRole: string) {
    const target = users.find((u) => u.staffId === staffId);
    if (!target || !user || oldRole === newRole) return;
    if (target.status === "停用") {
      setError(`人員 ${maskName(target.name)}（${staffId}）已停用，無法再變更角色。`);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const next = mergeMembership(
        removeRoleFromMembership(target.memberships, wgId, oldRole),
        wgId,
        [newRole],
      );
      await saveUserMemberships(target, next);
      await reloadAll();
      onAction(`已將 ${maskName(target.name)}（${staffId}）在「${groupNameOf(wgId)}」的角色改為${displayRoleName(newRole)}`);
    } catch (cause) {
      setError(`變更失敗：${toErrorMessage(cause)}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveWorkgroupMember(wgId: string, role: string, staffId: string) {
    const target = users.find((u) => u.staffId === staffId);
    if (!target || !user) return;
    if (
      !window.confirm(
        `確定移除 ${maskName(target.name)}（${staffId}）在「${groupNameOf(wgId)}」的「${displayRoleName(role)}」嗎？`,
      )
    )
      return;
    setBusy(true);
    setError("");
    try {
      await saveUserMemberships(
        target,
        removeRoleFromMembership(target.memberships, wgId, role),
      );
      await reloadAll();
      onAction(`已移除 ${maskName(target.name)}（${staffId}）在「${groupNameOf(wgId)}」的${displayRoleName(role)}`);
    } catch (cause) {
      setError(`移除失敗：${toErrorMessage(cause)}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateWorkGroup() {
    const name = newWorkGroupName.trim();
    if (!user) return;
    if (!name) {
      setError("請填寫工作小組名稱");
      return;
    }
    if (unitWgs.some((g) => g.name === name)) {
      setError(`工作小組「${name}」已存在`);
      return;
    }
    setBusy(true);
    setError("");
    try {
      await setDoc(doc(collection(getFirebaseDb(), "groups")), {
        name,
        unitCode,
        ...auditFields(user.staffId, true),
      });
      setNewWorkGroupName("");
      setShowAddWorkGroup(false);
      await loadMaster();
      onAction(`已新增工作小組「${name}」（所屬單位：${unitName}）`);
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
    if (unitWgs.some((g) => g.id !== wg.id && g.name === name)) {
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

  /** 人員：逗號輸入進暫存（改 unitCode，寫入時才異動；對不上列出、可挑同名候選）。 */
  function stageMemberComma() {
    const result = resolveTokens(memberInput, users);
    const seen = new Set(memberPending.map((p) => p.staffId));
    const next = [...memberPending];
    const duplicates: UnknownToken[] = [];
    for (const item of result.found) {
      if (seen.has(item.staffId)) {
        duplicates.push({ token: item.token, reason: "重複" });
        continue;
      }
      seen.add(item.staffId);
      next.push(item);
    }
    setMemberPending(next);
    setMemberUnknown([...result.unknown, ...duplicates]);
    setMemberAmbiguous(result.ambiguous);
    setMemberInput("");
  }

  /** 人員：上方搜尋候選點選同樣進暫存、不即寫（停用者擋下）。 */
  function stageMemberPick(staffId: string) {
    const target = users.find((u) => u.staffId === staffId);
    if (!target) return;
    if (target.status === "停用") {
      setError(`人員 ${maskName(target.name)}（${staffId}）已停用，無法加入單位。`);
      return;
    }
    if (memberPending.some((p) => p.staffId === staffId)) {
      setMemberUnknown([{ token: staffId, reason: "重複" }]);
      return;
    }
    setMemberPending((cur) => [
      ...cur,
      { staffId: target.staffId, name: target.name, unitCode: target.unitCode, token: staffId },
    ]);
    setMemberUnknown([]);
    setMemberSearch("");
  }

  /** 人員：同名候選挑一個後進暫存。 */
  function pickMemberAmbiguous(token: string, staffId: string) {
    stageMemberPick(staffId);
    setMemberAmbiguous((cur) => cur.filter((a) => a.token !== token));
  }

  /** 人員：儲存本方塊暫存（改 unitCode、職稱保留原值，每人一 op：
   * b.update(users/{staffId}, {unitCode, title, titleId, ...auditFields})
   * ＋b.set(auditLogs, 人員單位異動 before/after)，走 commitInBatches；
   * 儲存後同樣 saveThenForceRefetch；上方單位基本資料表單不動）。 */
  async function handleSaveMember() {
    if (!user || memberPending.length === 0) return;
    const issues = validatePending(memberPending, {
      existingStaffIds: members.map((m) => m.staffId),
      users,
    });
    if (issues.length > 0) {
      setError(`以下人員無法儲存：${issues.map((i) => i.error).join("；")}（請先取消後再儲存）`);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const plans = planMemberUnitWrites({ pending: memberPending, users, titles });
      const actorId = user.staffId;
      const actorName = user.name;
      await saveThenForceRefetch({
        save: () =>
          commitInBatches(
            plans.map(
              (p) => (b: WriteBatch) => {
                const db = getFirebaseDb();
                b.update(doc(db, "users", p.staffId), {
                  unitCode,
                  title: p.title,
                  titleId: p.titleId,
                  ...auditFields(actorId, false),
                });
                b.set(doc(collection(db, "auditLogs")), {
                  actor: actorId,
                  actorName,
                  action: "人員單位異動",
                  targetType: "user",
                  targetId: p.staffId,
                  detail: `職編 ${p.staffId} 單位 ${p.beforeUnitCode} → ${unitCode}`,
                  before: { unitCode: p.beforeUnitCode, titleId: p.beforeTitleId, title: p.beforeTitle },
                  after: { unitCode, titleId: p.titleId, title: p.title },
                  createdAt: serverTimestamp(),
                });
              },
            ),
          ),
        reloadAll,
      });
      const names = memberPending.map((p) => `${maskName(p.name)}（${p.staffId}）`).join("、");
      setMemberPending([]);
      setMemberInput("");
      setMemberUnknown([]);
      setMemberAmbiguous([]);
      setMemberSearch("");
      onAction(`已將 ${names} 加入單位 ${unitCode}（${memberPending.length} 位）`);
    } catch (cause) {
      setError(`加入失敗：${toErrorMessage(cause)}`);
    } finally {
      setBusy(false);
    }
  }

  /** 人員：移出單位（unitCode／職稱／職稱 id 一併清空，與單位成員管理同一作法）。 */
  async function handleMemberRemove(staffId: string) {
    if (!user) return;
    const target = users.find((u) => u.staffId === staffId);
    if (!target) return;
    if (
      !window.confirm(
        `確定將 ${maskName(target.name)}（${staffId}）移出單位 ${unitCode}？移出後其單位與職稱將清空。`,
      )
    )
      return;
    setBusy(true);
    setError("");
    try {
      const db = getFirebaseDb();
      const batch = writeBatch(db);
      batch.update(doc(db, "users", staffId), {
        unitCode: "",
        title: "",
        titleId: "",
        ...auditFields(user.staffId, false),
      });
      batch.set(doc(collection(db, "auditLogs")), {
        actor: user.staffId,
        actorName: user.name,
        action: "人員單位異動",
        targetType: "user",
        targetId: staffId,
        detail: `職編 ${staffId} 移出單位 ${unitCode}`,
        before: { unitCode: target.unitCode, titleId: target.titleId, title: target.title },
        after: { unitCode: "", titleId: "", title: "" },
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      await reloadAll();
      onAction(`已將 ${staffId} 移出單位 ${unitCode}`);
    } catch (cause) {
      setError(`移出失敗：${toErrorMessage(cause)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="unit-edit-blocks">
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}

      {/* 一、幹部 */}
      <section className="panel org-block-officers">
        {officerOptions.length === 0 ? (
          <>
            <div className="orgblock-head">
              <h3>一、幹部</h3>
            </div>
            <p className="org-role-empty">
              尚無單位層級幹部角色：請先到「角色」頁新增單位召集人／單位執行幹事／單位執行秘書等角色（角色由管理者自行設定），再回來指派。
            </p>
          </>
        ) : (
          <>
            {hasUnsavedPending(officerPending) && (
              <p className="settings-note" role="status">
                {unsavedLeaveMessage(officerPending)}
              </p>
            )}
            <UnitRoleTable
              rows={officerRows}
              roleOptions={officerOptions}
              users={users}
              busy={busy}
              toolbar={(api) => (
                <div className="orgblock-head">
                  <h3>一、幹部</h3>
                  <div className="orgblock-tools">
                    <button
                      type="button"
                      className="button button-outline button-sm"
                      disabled={busy}
                      onClick={api.onToggleAdd}
                    >
                      ＋新增人員（指定角色）
                    </button>
                  </div>
                </div>
              )}
              onAdd={(staffId, role) => stageOfficerPick(staffId, role)}
              onChangeRole={(staffId, oldRole, newRole) => void handleChangeOfficer(staffId, oldRole, newRole)}
              onRemoveOne={(staffId, role) => void handleRemoveOfficer(role, staffId)}
              commaInput={officerInput}
              onCommaInput={setOfficerInput}
              onCommaSubmit={(role) => stageOfficerComma(role)}
              unknown={officerUnknown}
              ambiguous={officerAmbiguous}
              onAmbiguousPick={(token, staffId, role) => pickOfficerAmbiguous(token, staffId, role)}
              pending={officerPending}
              onRemovePending={(staffId) =>
                setOfficerPending((cur) => cur.filter((p) => p.staffId !== staffId))
              }
              onSavePending={() => void handleSaveOfficer()}
            />
          </>
        )}
      </section>

      {/* 二、工作小組 */}
      <section className="panel org-block-workgroups">
        <div className="orgblock-head">
          <h3>二、工作小組</h3>
          <div className="orgblock-tools">
            <button
              type="button"
              className="button button-outline button-sm"
              disabled={busy}
              onClick={() => setShowAddWorkGroup((v) => !v)}
            >
              ＋新增工作小組
            </button>
          </div>
        </div>
        {showAddWorkGroup && (
          <div className="org-add-row">
            <span className="org-picker">
              <input
                className="text-input"
                value={newWorkGroupName}
                disabled={busy}
                placeholder="例如 品管第一小組"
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
        {unitWgs.length === 0 ? (
          <p className="org-role-empty">尚無工作小組，點右上「新增工作小組」建立（與品管組工作小組分屬兩套）。</p>
        ) : (
          unitWgs.map((wg) => (
            <div key={wg.id} className="org-workgroup">
              {workgroupOptions.length === 0 ? (
                <>
                  <div className="org-workgroup-head">
                    <h4>{wg.name}</h4>
                    <div className="orgblock-tools">
                      <button
                        type="button"
                        className="button button-danger-line button-sm"
                        disabled={busy}
                        onClick={() => void handleDeleteWorkGroup(wg)}
                      >
                        刪除小組
                      </button>
                    </div>
                  </div>
                  <p className="org-role-empty">
                    尚無單位層級小組角色：請先到「角色」頁新增單位組長／單位審查員等角色（角色由管理者自行設定），再回來指派成員。
                  </p>
                </>
              ) : (
                <>
                  {hasUnsavedPending(wgPending[wg.id] ?? []) && (
                    <p className="settings-note" role="status">
                      {unsavedLeaveMessage(wgPending[wg.id] ?? [])}
                    </p>
                  )}
                  <UnitRoleTable
                    rows={workgroupRows(wg)}
                    roleOptions={workgroupOptions}
                    users={users}
                    busy={busy}
                    toolbar={(api) =>
                      editingWorkGroupId === wg.id ? (
                        <div className="org-workgroup-head">
                          <input
                            className="text-input"
                            value={renameDraft[wg.id] ?? wg.name}
                            disabled={busy}
                            onChange={(event) =>
                              setRenameDraft((cur) => ({ ...cur, [wg.id]: event.target.value }))
                            }
                            aria-label="工作小組名稱"
                          />
                          <div className="orgblock-tools">
                            <button
                              type="button"
                              className="button button-primary button-sm"
                              disabled={busy || (renameDraft[wg.id] ?? wg.name).trim() === wg.name}
                              onClick={() => {
                                void handleRenameWorkGroup(wg);
                                setEditingWorkGroupId(null);
                              }}
                            >
                              儲存
                            </button>
                            <button
                              type="button"
                              className="button button-outline button-sm"
                              disabled={busy}
                              onClick={() => {
                                setRenameDraft((cur) => {
                                  const next = { ...cur };
                                  delete next[wg.id];
                                  return next;
                                });
                                setEditingWorkGroupId(null);
                              }}
                            >
                              取消
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="org-workgroup-head">
                          <h4>{wg.name}</h4>
                          <div className="orgblock-tools">
                            <button
                              type="button"
                              className="button button-outline button-sm"
                              disabled={busy}
                              onClick={() => setEditingWorkGroupId(wg.id)}
                            >
                              編輯小組
                            </button>
                            <button
                              type="button"
                              className="button button-outline button-sm"
                              disabled={busy}
                              onClick={api.onToggleAdd}
                            >
                              ＋新增人員（組長／組員）
                            </button>
                            <button
                              type="button"
                              className="button button-danger-line button-sm"
                              disabled={busy}
                              onClick={() => void handleDeleteWorkGroup(wg)}
                            >
                              刪除小組
                            </button>
                          </div>
                        </div>
                      )
                    }
                    onAdd={(staffId, role) => stageWorkgroupPick(wg.id, staffId, role)}
                    onChangeRole={(staffId, oldRole, newRole) => void handleChangeWorkgroupMember(wg.id, staffId, oldRole, newRole)}
                    onRemoveOne={(staffId, role) => void handleRemoveWorkgroupMember(wg.id, role, staffId)}
                    commaInput={wgInput[wg.id] ?? ""}
                    onCommaInput={(value) => setWgInput((cur) => ({ ...cur, [wg.id]: value }))}
                    onCommaSubmit={(role) => stageWorkgroupComma(wg.id, role)}
                    unknown={wgUnknown[wg.id] ?? []}
                    ambiguous={wgAmbiguous[wg.id] ?? []}
                    onAmbiguousPick={(token, staffId, role) => pickWorkgroupAmbiguous(wg.id, token, staffId, role)}
                    pending={wgPending[wg.id] ?? []}
                    onRemovePending={(staffId) =>
                      setWgPending((cur) => ({
                        ...cur,
                        [wg.id]: (cur[wg.id] ?? []).filter((p) => p.staffId !== staffId),
                      }))
                    }
                    onSavePending={() => void handleSaveWorkgroupMember(wg)}
                  />
                </>
              )}
            </div>
          ))
        )}
      </section>

      {/* 三、人員 */}
      <section className="panel org-block-officers">
        <div className="orgblock-head">
          <h3>三、人員</h3>
          <div className="orgblock-tools">
            <span className="org-picker">
              <input
                className="text-input"
                value={memberSearch}
                disabled={busy}
                placeholder="輸入職編或姓名加入"
                onChange={(event) => setMemberSearch(event.target.value)}
                aria-label="輸入職編或姓名加入單位"
              />
              {memberCandidates.length > 0 && (
                <span className="org-picker-list">
                  {memberCandidates.map((u) => (
                    <button
                      key={u.staffId}
                      type="button"
                      className="text-button org-picker-item"
                      disabled={busy}
                      onClick={() => stageMemberPick(u.staffId)}
                    >
                      {maskName(u.name)}（{u.staffId}）{u.unitCode ? `・${u.unitCode}` : ""}
                    </button>
                  ))}
                </span>
              )}
              {memberSearch.trim() && memberCandidates.length === 0 && (
                <span className="org-picker-empty">找不到此職編／姓名（請先在人員頁建立）。</span>
              )}
            </span>
          </div>
        </div>
        {hasUnsavedPending(memberPending) && (
          <p className="settings-note" role="status">
            {unsavedLeaveMessage(memberPending)}
          </p>
        )}
        <div className="org-add-row">
          <label className="field-label" htmlFor="member-comma-input">
            多位加入（逗號分隔，加入暫存、按儲存才寫入）
          </label>
          <span className="org-add-controls">
            <input
              id="member-comma-input"
              className="text-input"
              value={memberInput}
              disabled={busy}
              placeholder="例如 930462,王小明,789012"
              onChange={(event) => setMemberInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  stageMemberComma();
                }
              }}
              aria-label="多位加入：職編或姓名，以半形逗號分隔"
            />
            <button
              type="button"
              className="button button-primary button-sm"
              disabled={busy || !memberInput.trim()}
              onClick={() => stageMemberComma()}
            >
              加入暫存
            </button>
          </span>
          <p className="settings-note">
            {UNIFIED_ADD_COMMA_HINT}本單位固定，不需選單位；加入後即歸屬本單位。
          </p>
          {memberUnknown.length > 0 && (
            <ul className="org-add-unknown">
              {memberUnknown.map((u) => (
                <li key={`${u.token}|${u.reason}`}>
                  「{u.token}」：{u.reason}
                </li>
              ))}
            </ul>
          )}
          {memberAmbiguous.length > 0 && (
            <div className="org-add-ambiguous">
              {memberAmbiguous.map((a) => (
                <div key={a.token}>
                  <p>「{a.token}」有多位同名，請挑一位：</p>
                  <span className="org-picker-list">
                    {a.candidates.map((c) => (
                      <button
                        key={c.staffId}
                        type="button"
                        className="text-button org-picker-item"
                        disabled={busy}
                        onClick={() => pickMemberAmbiguous(a.token, c.staffId)}
                      >
                        {maskName(c.name)}（{c.staffId}）{c.unitCode ? `・${c.unitCode}` : ""}
                      </button>
                    ))}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
        {memberPending.length > 0 && (
          <div className="org-add-pending">
            <p className="settings-note">
              以下 {memberPending.length} 位尚未儲存（按「儲存」才寫入，離開會遺失）：
            </p>
            <ul className="org-add-pending-list">
              {memberPending.map((p) => (
                <li key={p.staffId}>
                  {maskName(p.name)}（{p.staffId}）・未儲存{" "}
                  <button
                    type="button"
                    className="text-button"
                    disabled={busy}
                    onClick={() =>
                      setMemberPending((cur) => cur.filter((x) => x.staffId !== p.staffId))
                    }
                  >
                    取消
                  </button>
                </li>
              ))}
            </ul>
            <button
              type="button"
              className="button button-primary button-sm"
              disabled={busy || memberPending.length === 0}
              onClick={() => void handleSaveMember()}
            >
              儲存（{memberPending.length} 位未儲存）
            </button>
          </div>
        )}
        {members.length === 0 ? (
          <p className="org-role-empty">尚無人員，輸入職編或姓名加入。</p>
        ) : (
          <div className="table-scroll org-table-wrap">
            <table className="permission-table org-role-table">
              <thead>
                <tr>
                  <th>職編</th>
                  <th>姓名</th>
                  <th>職稱</th>
                  <th>狀態</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {members.map((u) => (
                  <tr key={u.staffId}>
                    <td className="org-staff-id">{u.staffId}</td>
                    <td>{maskName(u.name)}</td>
                    <td>{u.title || "—"}</td>
                    <td>
                      <span
                        className={`status-pill ${u.status === "停用" ? "danger" : "success"}`}
                      >
                        {u.status}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="text-button"
                        disabled={busy}
                        onClick={() => void handleMemberRemove(u.staffId)}
                      >
                        移出
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="settings-note">
          人員與「人員」頁同一份資料連動（改單位即改人員主檔）；移出單位時單位與職稱一併清空。
        </p>
      </section>
    </div>
  );
}
