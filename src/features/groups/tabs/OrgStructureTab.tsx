/**
 * 「品管組」獨立頁內容（v1.89.43，拆自三頁籤制「品管組」頁籤）：
 * 左窄右寬兩欄——左「品管組清單」＋「新增品管組」，右「組織架構」＋三方塊。
 * - 左側每組名稱下為「工作小組 N 個，成員 N 人」，下方註「共 N 個品管組」；
 *   無獨立單位頁籤、無舊資料遷移建議。
 * - 右側表頭為「組織架構」＋所選組名徽章＋「編輯品管組」按鈕，無說明文字。
 * - 三方塊：一、幹部（淡藍 #eef4fb／#c3d9ef）：欄位選取／角色／單位／職編／人名／操作
 *   （編輯／刪除），右上「＋新增人員（指定角色）」「刪除選取」，新增指定召集人／
 *   副召集人／執行幹事（v1.89.43 Q5：角色選項改讀 roles 集合，管理者新增
 *   「品管組執行秘書」等角色後即可選用）。二、工作小組（淡綠 #eaf5ee／#bfe0cc）：一個小組一個白色子方塊，
 *   同欄位與編輯方式，右上「編輯小組」「＋新增人員（組長／組員）」「刪除選取」「刪除小組」，
 *   區塊右上「＋新增工作小組」。三、所屬單位（淡黃 #fdf6e1／#ecd9a4）：承接原單位管理，
 *   單位來源為單位主檔，矩陣每格 200px 勾選卡片、不列人數，右上為單位搜尋輸入框、
 *   「＋新增單位」「匯入單位」「刪除選取」，下方註單位來源與「已選取 N 個單位」；
 *   同一單位可加入多個品管組（units 以 groupIds 陣列記錄所屬）。
 * - 底層沿用 memberships＋角色名（Q6 A），不另建 convenerIds 等欄位：
 *   此頁的設定操作＝改寫目標人員 users 文件的 memberships（同步 groupIds／roles 衍生欄）。
 * - 權限（Q12 B）：系統管理員可改全部；召集人只可改自己組（其他組唯讀）；其餘人唯讀。
 *   注意：users 寫入的 rules 仍限管理員（見 firestore.rules 說明），召集人改自己組時
 *   若寫入被 rules 擋下，會顯示錯誤並請聯絡系統管理員（推版前待確認事項）。
 * - 角色清單一人多列（Q11 B）。
 * - 呈報鏈設定入口在下方「四、呈報鏈」區塊（品管組層級）與各工作小組方塊內；
 *   呈報鏈通知與逾期提醒本次不做（TODO 見 orgStructure.ts）。
 */
import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { Pencil, Plus } from "lucide-react";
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
import { groupsPageUiState } from "../model/pageUiState";
import type { GroupRow, PreviewRow, UnitRow, UserRow } from "../model/types";
import { BatchImporter } from "../components/BatchImporter";
import { UNIT_HEADER, UNIT_SAMPLE } from "../importers/samples";
import {
  ORG_ROLE_CONVENER,
  ORG_ROLE_VICE_CONVENER,
  ORG_ROLE_OFFICER,
  ORG_ROLE_LEADER,
  ORG_ROLE_REVIEWER,
  DEFAULT_REPORT_CHAIN,
  REPORT_CHAIN_LEVELS,
  addRoleToMembership,
  buildOrgRoleRows,
  canEditOrgGroup,
  checkConvenerReplacement,
  isOfficerLevelRole,
  isWorkgroupLevelRole,
  normalizeReportChain,
  orgRoleShortLabel,
  removeRoleFromMembership,
  resolveReportChain,
  roleScopeOf,
  validateReportChain,
  workGroupsOf,
  type OrgGroupInput,
  type OrgRoleRow,
} from "../../../lib/orgStructure";
import { displayRoleName } from "../../../lib/orgLevels";

/**
 * 幹部／工作小組層級角色選項（v1.89.43 Q5：讀 roles 集合，不寫死）：
 * - 幹部：群組範圍（scope group）且身分屬召集人／執行幹事類
 *   （已知召集人／副召集人／執行幹事；自訂「品管組執行秘書」等亦入列）；
 * - 工作小組：群組範圍且組長／組員類
 *   （已知品管組組長／品管組審查員；自訂含「組長」／「審查員」者亦入列）。
 * 角色集合未載入（roleOptions 為空）時退回已知五角，維持舊行為；
 * 單位級角色（如單位召集人）不進品管組頁下拉。
 * 呈報鏈／權限推導仍以已知五角常數為準，不動。
 */
const FALLBACK_OFFICER_ROLE_OPTIONS = [
  { value: ORG_ROLE_CONVENER, label: "召集人" },
  { value: ORG_ROLE_VICE_CONVENER, label: "副召集人" },
  { value: ORG_ROLE_OFFICER, label: "執行幹事" },
] as const;
const FALLBACK_WORKGROUP_ROLE_OPTIONS = [
  { value: ORG_ROLE_LEADER, label: "組長" },
  { value: ORG_ROLE_REVIEWER, label: "組員" },
] as const;

function officerRoleOptions(
  roleOptions: ReadonlyArray<{ name: string; scope?: "group" | "unit" }>,
): ReadonlyArray<{ value: string; label: string }> {
  if (roleOptions.length === 0) return FALLBACK_OFFICER_ROLE_OPTIONS;
  const list = roleOptions
    .filter(
      (o) =>
        (o.scope ?? roleScopeOf(o.name)) === "group" &&
        isOfficerLevelRole(o.name),
    )
    .map((o) => ({ value: o.name, label: orgRoleShortLabel(o.name) }));
  return list.length > 0 ? list : FALLBACK_OFFICER_ROLE_OPTIONS;
}

function workgroupRoleOptions(
  roleOptions: ReadonlyArray<{ name: string; scope?: "group" | "unit" }>,
): ReadonlyArray<{ value: string; label: string }> {
  if (roleOptions.length === 0) return FALLBACK_WORKGROUP_ROLE_OPTIONS;
  const list = roleOptions
    .filter(
      (o) =>
        (o.scope ?? roleScopeOf(o.name)) === "group" &&
        isWorkgroupLevelRole(o.name),
    )
    .map((o) => ({ value: o.name, label: orgRoleShortLabel(o.name) }));
  return list.length > 0 ? list : FALLBACK_WORKGROUP_ROLE_OPTIONS;
}

/* ================= 人員挑選（職編／姓名搜尋，取前 8 筆） =================
 * 單位編輯頁的單位角色表共用此挑選器（停用者已過濾，見 Q6）。 */
export function PersonPicker({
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
          // v1.89.43 Q6：停用者不可再被選取。
          u.status !== "停用" &&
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

/** 角色表工具列 API：示意圖把標題與「新增人員／刪除選取」放在同一列
 *（工作小組還併入「編輯小組／刪除小組」），由呼叫端以 toolbar 決定整列內容。 */
export type OrgRoleTableToolbarApi = {
  /** 新增表單是否展開 */
  addOpen: boolean;
  onToggleAdd: () => void;
  /** 已勾選筆數 */
  selectedCount: number;
  onDeleteSelected: () => void;
};

type OrgRoleTableRow = Pick<
  OrgRoleRow,
  "staffId" | "name" | "unitCode" | "unitName" | "role" | "title"
>;

/**
 * 角色表本體。單位編輯畫面（UnitEditBlocks）共用此表，不另 fork 一份。
 */
export function OrgRoleTable({
  rows,
  roleOptions,
  users,
  editable,
  busy,
  addLabel,
  toolbar,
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
  /** 預設工具列的新增按鈕文字（示意圖：幹部「＋新增人員（指定角色）」、
   * 小組「＋新增人員（組長／組員）」；有傳 toolbar 時由 toolbar 自行呈現）。 */
  addLabel: string;
  toolbar?: (api: OrgRoleTableToolbarApi) => ReactNode;
  onAdd: (staffId: string, role: string) => void;
  onChangeRole: (staffId: string, oldRole: string, newRole: string) => void;
  onRemoveOne: (staffId: string, role: string) => void;
  onRemoveSelected: (items: { staffId: string; role: string }[]) => void;
}) {
  const [checked, setChecked] = useState<string[]>([]);
  const [addRole, setAddRole] = useState(roleOptions[0]?.value ?? "");
  const [addOpen, setAddOpen] = useState(false);
  // v1.89.43：roleOptions 由 roles 集合非同步載入——初次掛載為空時 addRole
  // 為 ""，選項載入後若目前值不在選項內，改選第一項（避免新增時角色為空）。
  useEffect(() => {
    if (roleOptions.length === 0) return;
    if (!roleOptions.some((o) => o.value === addRole)) {
      setAddRole(roleOptions[0].value);
    }
  }, [roleOptions, addRole]);
  /** 正在逐筆編輯角色的列（操作欄「編輯」點後進入；選新角色即儲存）。 */
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const addRoleId = useId();
  const rowKey = (row: OrgRoleTableRow) => `${row.staffId}|${row.role}`;
  // 新增排除：已持有「本次指定角色」者不列入挑選（同一人可兼多角，僅同角色不重複加入）。
  const excludeStaffIds = rows
    .filter((r) => r.role === addRole)
    .map((r) => r.staffId);

  // 勾選只保留仍存在的列（批次移除成功、資料重載後自動清除；未變動時回傳
  // 原陣列，避免 effect 每次渲染都觸發重渲染）。
  useEffect(() => {
    const keys = new Set(rows.map(rowKey));
    setChecked((prev) => {
      const next = prev.filter((k) => keys.has(k));
      return next.length === prev.length ? prev : next;
    });
  }, [rows]);

  function deleteSelected() {
    const items = checked
      .map((key) => {
        const [staffId, role] = key.split("|");
        return { staffId, role };
      })
      .filter((item) => item.staffId && item.role);
    if (items.length === 0) return;
    onRemoveSelected(items);
  }

  const toolbarApi: OrgRoleTableToolbarApi = {
    addOpen,
    onToggleAdd: () => setAddOpen((v) => !v),
    selectedCount: checked.length,
    onDeleteSelected: deleteSelected,
  };

  return (
    <div>
      {toolbar ? (
        toolbar(toolbarApi)
      ) : (
        editable && (
          <div className="orgblock-tools">
            <button
              type="button"
              className="button button-outline button-sm"
              disabled={busy}
              onClick={() => setAddOpen((v) => !v)}
            >
              {addLabel}
            </button>
            <button
              type="button"
              className="button button-danger-line button-sm"
              disabled={checked.length === 0 || busy}
              onClick={deleteSelected}
            >
              刪除選取
            </button>
          </div>
        )
      )}
      {editable && addOpen && (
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
      {rows.length === 0 ? (
        <p className="org-role-empty">尚無人員，點右上「新增人員」加入。</p>
      ) : (
        <div className="table-scroll org-table-wrap">
          <table className="permission-table org-role-table">
            <thead>
              <tr>
                {/* 示意圖：選取欄 36px 置中，表頭只有「選取」文字，無全選 checkbox。 */}
                <th className="org-select-col">選取</th>
                <th>角色</th>
                <th>職稱</th>
                <th>單位</th>
                <th>職編</th>
                <th>人名</th>
                {editable && <th>操作</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const key = rowKey(row);
                const editing = editingKey === key;
                return (
                  <tr key={key}>
                    <td className="org-select-col">
                      <input
                        type="checkbox"
                        checked={checked.includes(key)}
                        disabled={!editable || busy}
                        onChange={(event) =>
                          setChecked((prev) =>
                            event.target.checked
                              ? [...prev, key]
                              : prev.filter((x) => x !== key),
                          )
                        }
                        aria-label={`選擇 ${row.staffId} 的${orgRoleShortLabel(row.role)}`}
                      />
                    </td>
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
                    <td>{row.title || "—"}</td>
                    <td>{row.unitName || row.unitCode || "—"}</td>
                    <td className="org-staff-id">{row.staffId}</td>
                    <td>{maskName(row.name)}</td>
                    {editable && (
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
                    )}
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

/* ================= 所屬單位矩陣（每格寬 200px，不列人數） ================= */

function OrgUnitMatrix({
  groupId,
  units,
  editable,
  busy,
  onRemoveUnits,
  onToggleUnit,
  onCreateUnit,
  onEditUnit,
  validateUnitRows,
  importUnitRows,
  loadMaster,
  onAction,
}: {
  groupId: string;
  units: UnitRow[];
  editable: boolean;
  busy: boolean;
  onRemoveUnits: (groupId: string, codes: string[]) => void;
  onToggleUnit: (groupId: string, code: string, member: boolean) => void;
  onCreateUnit: () => void;
  onEditUnit: (code: string) => void;
  validateUnitRows: (rows: string[][]) => Promise<PreviewRow[]>;
  importUnitRows: (rows: PreviewRow[]) => Promise<string | void>;
  loadMaster: () => Promise<void> | void;
  onAction: (message: string) => void;
}) {
  const [search, setSearch] = useState("");
  // D8 搬移：單位格內不再放「編輯」按鈕，改由頁尾下拉選取已加入單位再編輯。
  const [editCode, setEditCode] = useState("");

  // 示意圖：矩陣列出單位主檔全部單位，勾選＝加入此組（同一單位可加入多個品管組）。
  const memberUnits = useMemo(
    () =>
      units
        .filter((u) => u.groupIds.includes(groupId))
        .sort((a, b) => a.name.localeCompare(b.name, "zh-Hant")),
    [units, groupId],
  );
  const memberCodes = useMemo(
    () => new Set(memberUnits.map((u) => u.code)),
    [memberUnits],
  );
  // 已選單位離開本組時，頁尾編輯下拉的舊值自動失效。
  const editCodeValid = editCode && memberCodes.has(editCode) ? editCode : "";
  const visibleUnits = useMemo(() => {
    const kw = search.trim().toLowerCase();
    // v1.89.43：已包含集中上方、未包含集中下方（各組內再按名稱排序）。
    const all = [...units].sort(
      (a, b) =>
        (memberCodes.has(a.code) ? 0 : 1) - (memberCodes.has(b.code) ? 0 : 1) ||
        a.name.localeCompare(b.name, "zh-Hant"),
    );
    if (!kw) return all;
    return all.filter(
      (u) =>
        u.code.toLowerCase().includes(kw) ||
        u.name.toLowerCase().includes(kw),
    );
  }, [units, search, memberCodes]);
  // D9：刪除選取只刪「矩陣上勾選」的單位——以目前畫面可見且已勾選者為準，
  // 不再傳全部已加入單位（搜尋過濾時，被隱藏的已加入單位會保留）。
  const visibleMemberCodes = useMemo(
    () =>
      visibleUnits
        .filter((u) => memberCodes.has(u.code))
        .map((u) => u.code),
    [visibleUnits, memberCodes],
  );

  return (
    <div>
      <div className="orgblock-head">
        <h3>三、所屬單位</h3>
        <div className="orgblock-tools">
          <span className="org-unit-search">
            <input
              className="text-input"
              type="search"
              value={search}
              disabled={busy}
              placeholder="搜尋單位…"
              onChange={(event) => setSearch(event.target.value)}
              aria-label="搜尋單位"
            />
          </span>
          {editable && (
            <>
              <button
                type="button"
                className="button button-outline button-sm"
                disabled={busy}
                onClick={onCreateUnit}
              >
                ＋新增單位
              </button>
              <BatchImporter
                sampleBaseName="單位範例"
                sampleRows={UNIT_SAMPLE}
                header={UNIT_HEADER}
                validateRows={validateUnitRows}
                importRows={importUnitRows}
                uploadLabel="匯入單位"
                small
                onDone={() => loadMaster()}
                onAction={onAction}
              />
              <button
                type="button"
                className="button button-danger-line button-sm"
                disabled={visibleMemberCodes.length === 0 || busy}
                onClick={() => onRemoveUnits(groupId, visibleMemberCodes)}
              >
                刪除選取
              </button>
            </>
          )}
        </div>
      </div>
      {units.length === 0 ? (
        <p className="org-role-empty">尚無單位，請新增或匯入單位。</p>
      ) : visibleUnits.length === 0 ? (
        <p className="org-role-empty">無符合的單位。</p>
      ) : (
        <div className="org-unit-matrix">
          {visibleUnits.map((u) => {
            const member = memberCodes.has(u.code);
            return (
              <div
                key={u.code}
                className={`org-unit-cell${member ? " on" : ""}`}
              >
                <label className="org-unit-cell-main">
                  <input
                    type="checkbox"
                    checked={member}
                    disabled={!editable || busy}
                    onChange={(event) =>
                      void onToggleUnit(groupId, u.code, event.target.checked)
                    }
                    aria-label={`${member ? "移出" : "加入"} ${u.name}`}
                  />
                  <span className="org-unit-cell-text">
                    <span className="org-unit-cell-name">{u.name}</span>
                  </span>
                </label>
                {/* D8：示意圖單位格只有 checkbox＋名稱，不放「編輯」「成員管理」按鈕。 */}
              </div>
            );
          })}
        </div>
      )}
      <div className="unitfoot">
        <span>
          單位來源：單位主檔中所列單位，可直接勾選加入，或匯入後選取；同一單位可加入多個品管組。
        </span>
        <span>已選取 {memberUnits.length} 個單位</span>
        {editable && memberUnits.length > 0 && (
          <span className="org-unit-edit">
            <select
              className="text-input"
              value={editCodeValid}
              disabled={busy}
              onChange={(event) => setEditCode(event.target.value)}
              aria-label="選擇要編輯的單位"
            >
              <option value="">編輯單位…</option>
              {memberUnits.map((u) => (
                <option key={u.code} value={u.code}>
                  {u.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="button button-outline button-sm"
              disabled={!editCodeValid || busy}
              onClick={() => {
                if (editCodeValid) onEditUnit(editCodeValid);
              }}
            >
              編輯
            </button>
          </span>
        )}
      </div>
    </div>
  );
}

/* ================= 呈報鏈設定（Q13 B） ================= */

/**
 * 呈報鏈編輯器：顯示生效鏈（自訂鏈優先、未設用預設），可勾選層級＋上下移排序
 * 後儲存；「恢復預設」即清除自訂鏈（存空陣列，生效鏈退回預設）。
 * 寫回 groups 文件的 reportChain 欄位（rules 已允許管理員與召集人改自己組）。
 */
function ReportChainEditor({
  targetLabel,
  group,
  workGroup,
  editable,
  busy,
  onSave,
}: {
  targetLabel: string;
  group: OrgGroupInput | undefined;
  workGroup?: OrgGroupInput | undefined;
  editable: boolean;
  busy: boolean;
  onSave: (groupId: string, chain: string[]) => Promise<void>;
}) {
  const target = workGroup ?? group;
  const effective = resolveReportChain(group, workGroup);
  const isCustom = Boolean(
    target?.reportChain && target.reportChain.length > 0,
  );
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  function openEditor() {
    setDraft([...effective]);
    setError("");
    setEditing(true);
  }

  function moveLevel(level: string, delta: number) {
    setDraft((prev) => {
      const idx = prev.indexOf(level);
      const nextIdx = idx + delta;
      if (idx < 0 || nextIdx < 0 || nextIdx >= prev.length) return prev;
      const next = [...prev];
      next.splice(idx, 1);
      next.splice(nextIdx, 0, level);
      return next;
    });
  }

  async function save(chain: string[]) {
    if (!target) return;
    if (chain.length > 0) {
      const check = validateReportChain(normalizeReportChain(chain));
      if (!check.ok) {
        setError(check.reason);
        return;
      }
    }
    setSaving(true);
    setError("");
    try {
      await onSave(target.id, chain);
      setEditing(false);
    } catch {
      setError("儲存失敗，請再試一次。");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="panel-inset">
      <p className="settings-note">
        {targetLabel}生效呈報鏈：
        {effective.join(" → ")}
        {isCustom ? "（自訂）" : "（預設）"}
      </p>
      {editable && !editing && (
        <button
          type="button"
          className="button button-outline button-sm"
          disabled={busy}
          onClick={openEditor}
        >
          設定呈報鏈
        </button>
      )}
      {editable && editing && (
        <div>
          <p className="settings-note">
            勾選要納入的層級，順序即呈報順序（可用上移／下移調整）；至少保留一層。
          </p>
          <ul className="org-side-list">
            {draft.map((level, i) => (
              <li key={level}>
                <span className="org-side-item">
                  <span className="org-side-name">
                    {i + 1}. {level}
                  </span>
                  <span className="orgblock-tools">
                    <button
                      type="button"
                      className="text-button"
                      disabled={saving || i === 0}
                      onClick={() => moveLevel(level, -1)}
                    >
                      上移
                    </button>{" "}
                    <button
                      type="button"
                      className="text-button"
                      disabled={saving || i === draft.length - 1}
                      onClick={() => moveLevel(level, 1)}
                    >
                      下移
                    </button>{" "}
                    <button
                      type="button"
                      className="text-button"
                      disabled={saving || draft.length <= 1}
                      onClick={() =>
                        setDraft((prev) => prev.filter((x) => x !== level))
                      }
                    >
                      移除
                    </button>
                  </span>
                </span>
              </li>
            ))}
          </ul>
          <div className="orgblock-tools">
            {REPORT_CHAIN_LEVELS.filter((l) => !draft.includes(l)).map(
              (level) => (
                <button
                  key={level}
                  type="button"
                  className="button button-outline button-sm"
                  disabled={saving}
                  onClick={() => setDraft((prev) => [...prev, level])}
                >
                  ＋加入「{level}」
                </button>
              ),
            )}
          </div>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="form-actions">
            <button
              type="button"
              className="button button-primary button-sm"
              disabled={saving || draft.length === 0}
              onClick={() => void save(draft)}
            >
              {saving ? "儲存中…" : "儲存呈報鏈"}
            </button>
            <button
              type="button"
              className="button button-outline button-sm"
              disabled={saving || !isCustom}
              onClick={() => void save([])}
              title="清除自訂鏈，改回預設呈報鏈"
            >
              恢復預設
            </button>
            <button
              type="button"
              className="button button-outline button-sm"
              disabled={saving}
              onClick={() => setEditing(false)}
            >
              取消
            </button>
          </div>
          <p className="settings-note">
            預設呈報鏈：{[...DEFAULT_REPORT_CHAIN].join(" → ")}
          </p>
        </div>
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
    roleOptions,
    roleMeta,
    loadMaster,
    loadUsers,
    onAction,
    groupNameOf,
    usersLoadError,
    masterLoading,
    masterLoadError,
    openGroupCreate,
    openGroupEdit,
    openUnitCreate,
    openUnitEdit,
    setUnitForm,
    validateUnitRows,
    importUnitRows,
    handleGroupUnitsRemove,
    handleGroupUnitToggle,
  } = ctx;

  // v1.89.43 Q5 A：選中的品管組以快取為初始值、異動同步寫回，切頁回來還在；
  // 快取的組已被刪除時退回第一組。
  const [selectedGroupId, setSelectedGroupIdState] = useState(
    groupsPageUiState.selectedGroupId,
  );
  const setSelectedGroupId = (id: string) => {
    groupsPageUiState.selectedGroupId = id;
    setSelectedGroupIdState(id);
  };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [newWorkGroupName, setNewWorkGroupName] = useState("");
  const [showAddWorkGroup, setShowAddWorkGroup] = useState(false);
  const [renameDraft, setRenameDraft] = useState<Record<string, string>>({});
  const [editingWorkGroupId, setEditingWorkGroupId] = useState<string | null>(null);

  // 人員清單是角色清單與指派挑選的來源；管理員掛載時已預載，非管理員在此補載。
  useEffect(() => {
    if (users.length === 0) void loadUsers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (groups.length === 0) return;
    if (
      !selectedGroupId ||
      !groups.some((g) => g.id === selectedGroupId)
    )
      setSelectedGroupId(groups[0].id);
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

  // 本組組織角色列：幹部＝品管組層級列，工作小組＝各小組列。
  // v1.89.43 Q5：角色分類改讀 roles 集合（roleMeta 供 scope 判定）。
  const orgRows = useMemo(
    () =>
      selectedGroup
        ? buildOrgRoleRows(users, orgGroups, units, roleMeta).filter(
            (r) => r.groupId === selectedGroup.id,
          )
        : [],
    [users, orgGroups, units, roleMeta, selectedGroup],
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
    // v1.89.43 Q6：停用者不可再被選取（PersonPicker 已過濾，此為後端防線）。
    if (target.status === "停用") {
      setError(`人員 ${maskName(target.name)}（${staffId}）已停用，無法再指派角色。`);
      return;
    }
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
      onAction(`已將 ${maskName(target.name)}（${staffId}）設為「${groupNameOf(groupId)}」的${displayRoleName(role)}`);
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
        `確定移除 ${maskName(target.name)}（${staffId}）在「${groupNameOf(groupId)}」的「${displayRoleName(role)}」嗎？`,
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
      onAction(`已移除 ${maskName(target.name)}（${staffId}）的${displayRoleName(role)}`);
    } catch (cause) {
      setError(`移除失敗：${toErrorMessage(cause)}（若為權限不足，請聯絡系統管理員協助設定）`);
    } finally {
      setBusy(false);
    }
  }

  /** 逐筆改角色（操作欄「編輯」後在角色欄下拉）：改為召集人時沿用 Q1 A 取代確認。 */
  async function handleChangeOrgRole(
    groupId: string,
    staffId: string,
    oldRole: string,
    newRole: string,
  ) {
    const target = users.find((u) => u.staffId === staffId);
    if (!target || !user || oldRole === newRole) return;
    // v1.89.43 Q6：停用者不可再被指派角色（改角色亦同）。
    if (target.status === "停用") {
      setError(`人員 ${maskName(target.name)}（${staffId}）已停用，無法再變更角色。`);
      return;
    }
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

  /** 呈報鏈設定（Q13 B）：寫回 groups 文件的 reportChain 欄位（空陣列＝恢復預設）。 */
  async function handleSaveReportChain(groupId: string, chain: string[]) {
    if (!user) return;
    setBusy(true);
    setError("");
    try {
      await updateDoc(doc(getFirebaseDb(), "groups", groupId), {
        reportChain: chain,
        ...auditFields(user.staffId, false),
      });
      await loadMaster();
      onAction(
        chain.length === 0
          ? `「${groupNameOf(groupId)}」的呈報鏈已恢復預設（${[...DEFAULT_REPORT_CHAIN].join(" → ")}）`
          : `「${groupNameOf(groupId)}」的呈報鏈已儲存為：${normalizeReportChain(chain).join(" → ")}`,
      );
    } catch (cause) {
      setError(`呈報鏈儲存失敗：${toErrorMessage(cause)}（若為權限不足，請聯絡系統管理員協助設定）`);
      throw cause;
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
      setShowAddWorkGroup(false);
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

  return (
    <div className="org-layout">
      {/* 左側品管組清單（點選切換，附每組小組數／成員數）＋新增品管組按鈕。 */}
      <aside className="org-side panel" aria-label="品管組清單">
        <SectionTitle
          title="品管組清單"
          action={
            isAdmin ? (
              <button
                type="button"
                className="button button-primary button-sm"
                onClick={openGroupCreate}
              >
                <Plus size={15} />
                新增品管組
              </button>
            ) : undefined
          }
        />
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
        <p className="org-count">共 {groups.length} 個品管組</p>
      </aside>

      <div className="org-detail">
        <div className="org-detail-head">
          <h2>
            組織架構{" "}
            {selectedGroup && (
              <span className="gname-chip">{selectedGroup.name}</span>
            )}
          </h2>
          {selectedGroup && canEditSelected && (
            <button
              type="button"
              className="button button-outline button-sm"
              disabled={busy}
              onClick={() => openGroupEdit(selectedGroup.id)}
            >
              <Pencil size={14} />
              編輯品管組
            </button>
          )}
        </div>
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

        {selectedGroup && (
          <section className="panel org-block-officers">
            <OrgRoleTable
              rows={officerRows}
              roleOptions={officerRoleOptions(roleOptions)}
              users={users}
              editable={canEditSelected}
              busy={busy}
              addLabel="＋新增人員（指定角色）"
              toolbar={(api) => (
                <div className="orgblock-head">
                  <h3>一、幹部</h3>
                  {canEditSelected && (
                    <div className="orgblock-tools">
                      <button
                        type="button"
                        className="button button-outline button-sm"
                        disabled={busy}
                        onClick={api.onToggleAdd}
                      >
                        ＋新增人員（指定角色）
                      </button>
                      <button
                        type="button"
                        className="button button-danger-line button-sm"
                        disabled={api.selectedCount === 0 || busy}
                        onClick={api.onDeleteSelected}
                      >
                        刪除選取
                      </button>
                    </div>
                  )}
                </div>
              )}
              onAdd={(staffId, role) => void handleAddRole(selectedGroup.id, role, staffId)}
              onChangeRole={(staffId, oldRole, newRole) => void handleChangeOrgRole(selectedGroup.id, staffId, oldRole, newRole)}
              onRemoveOne={(staffId, role) => void handleRemoveRole(selectedGroup.id, role, staffId)}
              onRemoveSelected={(items) => void handleBatchRemoveOrgRoles(selectedGroup.id, items)}
            />
          </section>
        )}

        {selectedGroup && (
          <section className="panel org-block-workgroups">
            <div className="orgblock-head">
              <h3>二、工作小組</h3>
              {canEditSelected && (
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
              )}
            </div>
            {canEditSelected && showAddWorkGroup && (
              <div className="org-add-row">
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
            {selectedWorkGroups.length === 0 ? (
              <p className="org-role-empty">尚無工作小組，點右上「新增工作小組」建立。</p>
            ) : (
              selectedWorkGroups.map((wg) => (
                <div key={wg.id} className="org-workgroup">
                  <OrgRoleTable
                    rows={orgRows.filter((r) => r.workGroupId === wg.id)}
                    roleOptions={workgroupRoleOptions(roleOptions)}
                    users={users}
                    editable={canEditSelected}
                    busy={busy}
                    addLabel="＋新增人員（組長／組員）"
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
                          {canEditSelected && (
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
                                disabled={api.selectedCount === 0 || busy}
                                onClick={api.onDeleteSelected}
                              >
                                刪除選取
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
                          )}
                        </div>
                      )
                    }
                    onAdd={(staffId, role) => void handleAddRole(wg.id, role, staffId)}
                    onChangeRole={(staffId, oldRole, newRole) => void handleChangeOrgRole(wg.id, staffId, oldRole, newRole)}
                    onRemoveOne={(staffId, role) => void handleRemoveRole(wg.id, role, staffId)}
                    onRemoveSelected={(items) => void handleBatchRemoveOrgRoles(wg.id, items)}
                  />
                  <ReportChainEditor
                    targetLabel={`工作小組「${wg.name}」`}
                    group={selectedGroup ?? undefined}
                    workGroup={wg}
                    editable={canEditSelected}
                    busy={busy}
                    onSave={handleSaveReportChain}
                  />
                </div>
              ))
            )}
          </section>
        )}

        {selectedGroup && (
          <section className="panel org-block-units">
            <OrgUnitMatrix
              groupId={selectedGroup.id}
              units={units}
              editable={canEditSelected}
              busy={busy}
              onRemoveUnits={(gid, codes) => void handleGroupUnitsRemove(gid, codes)}
              onToggleUnit={(gid, code, member) => void handleGroupUnitToggle(gid, code, member)}
              onCreateUnit={handleCreateUnitForGroup}
              onEditUnit={(code) => openUnitEdit(code)}
              validateUnitRows={validateUnitRows}
              importUnitRows={importUnitRows}
              loadMaster={loadMaster}
              onAction={onAction}
            />
          </section>
        )}

        {selectedGroup && (
          <section className="panel org-block-report-chain">
            <div className="orgblock-head">
              <h3>四、呈報鏈</h3>
            </div>
            <ReportChainEditor
              targetLabel={`品管組「${selectedGroup.name}」`}
              group={selectedGroup}
              editable={canEditSelected}
              busy={busy}
              onSave={handleSaveReportChain}
            />
            <p className="settings-note">
              呈報鏈決定審查案件往上呈報的順序；工作小組自訂鏈優先，其次品管組自訂鏈，未設用預設。通知與逾期提醒尚未接上（待後續排程）。
            </p>
          </section>
        )}
      </div>
    </div>
  );
}
