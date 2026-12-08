/**
 * 「品管組」獨立頁內容（v1.89.43，拆自三頁籤制「品管組」頁籤）：
 * 左窄右寬兩欄——左「品管組清單」＋「新增品管組」，右「組織架構」＋三方塊。
 * - 左側每組名稱下為「工作小組 N 個，成員 N 人」，下方註「共 N 個品管組」；
 *   無獨立單位頁籤、無舊資料遷移建議。
 * - 右側表頭為「組織架構」＋所選組名徽章＋「編輯品管組」按鈕，無說明文字。
 * - 三方塊：一、幹部（淡藍 #eef4fb／#c3d9ef）：欄位選取／角色／人名／單位／職稱／職編／操作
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
 * - 呈報鏈（v1.89.44 1 B，示意圖定案）：呈報鏈 UI 已自本頁移除（品管組級
 *   「四、呈報鏈」區塊與各工作小組方塊內的編輯器皆移除）；reportChain 資料欄位
 *   與審查流程的讀取邏輯保留（見 orgStructure.ts／DocumentsPage 等），
 *   呈報鏈通知與逾期提醒仍未做（TODO 見 orgStructure.ts）。
 */
import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { EmptyState, SectionTitle } from "../../../components/ui";
import { maskName } from "../../../lib/mask";
import { getFirebaseDb } from "../../../lib/firebase";
import { collection, doc, deleteDoc, setDoc, updateDoc, type WriteBatch } from "../../../lib/db";
import {
  deriveGroupIds,
  deriveStoredRoles,
  type Membership,
} from "../../../lib/roleIdentity";
import { auditFields, commitInBatches } from "../model/forms";
import {
  hasUnsavedPending,
  parseCommaList,
  registerUnsavedPending,
  resolveTokens,
  saveThenForceRefetch,
  UNIFIED_ADD_COMMA_HINT,
  unsavedLeaveMessage,
  validatePending,
  type AmbiguousToken,
  type PendingAdd,
} from "../model/unifiedAdd";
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
  addRoleToMembership,
  buildOrgRoleRows,
  canEditOrgGroup,
  checkConvenerReplacement,
  isOfficerLevelRole,
  isWorkgroupLevelRole,
  orgRoleShortLabel,
  removeRoleFromMembership,
  roleScopeOf,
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
 * 權限推導仍以已知五角常數為準，不動。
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
            u.name.toLowerCase().includes(kw) ||
            // v1.89.54 B1：另支援單位篩選（單位代號包含比對）。
            u.unitCode.toLowerCase().includes(kw)),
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

/** 暫存待加入人員（v1.89.54 B1 統一流程：PendingAdd＋本次指定角色）。 */
export type PendingRoleAdd = PendingAdd & { role: string };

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
  stageAdd,
  onSavePending,
  onPendingChange,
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
  /** v1.89.54 B1 統一加入流程：true 時挑選／逗號輸入只進暫存、不直接寫入，
   * 每方塊一顆儲存鈕一次寫入；不傳時維持舊的立即寫入（其他共用端行為不動）。 */
  stageAdd?: boolean;
  /** 暫存儲存（父層：validatePending 校驗＋召集人取代確認＋saveThenForceRefetch）；
   * resolve 後本表自行清空暫存，reject 時暫存保留、錯誤由父層顯示。 */
  onSavePending?: (items: PendingRoleAdd[]) => Promise<void>;
  /** 暫存異動回報（父層彙總各方塊、供未儲存提醒用；只在異動時呼叫，不用 effect）。 */
  onPendingChange?: (items: PendingRoleAdd[]) => void;
  onChangeRole: (staffId: string, oldRole: string, newRole: string) => void;
  onRemoveOne: (staffId: string, role: string) => void;
  onRemoveSelected: (items: { staffId: string; role: string }[]) => void;
}) {
  const [checked, setChecked] = useState<string[]>([]);
  const [addRole, setAddRole] = useState(roleOptions[0]?.value ?? "");
  const [addOpen, setAddOpen] = useState(false);
  // v1.89.54 B1 暫存加入：逗號輸入、對不上的段、同名候選。
  const [commaInput, setCommaInput] = useState("");
  const [pending, setPending] = useState<PendingRoleAdd[]>([]);
  const [unmatched, setUnmatched] = useState<{ token: string; reason: string }[]>([]);
  const [ambiguous, setAmbiguous] = useState<AmbiguousToken[]>([]);
  const commaInputId = useId();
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
  // v1.89.54 B1：暫存中的同角色人員亦排除（挑選器不再列出）。
  const excludeStaffIds = [
    ...rows.filter((r) => r.role === addRole).map((r) => r.staffId),
    ...pending.filter((p) => p.role === addRole).map((p) => p.staffId),
  ];

  /** 暫存異動：更新本表 state 並同步回報父層（供未儲存提醒彙總）。 */
  function updatePending(next: PendingRoleAdd[]) {
    setPending(next);
    onPendingChange?.(next);
  }

  /** 單人進暫存（挑選器／同名候選共用）：已是成員、重複、停用者列入對不上、不進暫存。 */
  function stagePerson(user: UserRow, token: string, role: string) {
    if (rows.some((r) => r.role === role && r.staffId === user.staffId)) {
      setUnmatched((prev) => [...prev, { token, reason: "已是成員" }]);
      return;
    }
    if (pending.some((p) => p.role === role && p.staffId === user.staffId)) {
      setUnmatched((prev) => [...prev, { token, reason: "重複" }]);
      return;
    }
    if (user.status === "停用") {
      setUnmatched((prev) => [...prev, { token, reason: "已停用" }]);
      return;
    }
    updatePending([
      ...pending,
      {
        staffId: user.staffId,
        name: user.name,
        unitCode: user.unitCode,
        token,
        role,
      },
    ]);
  }

  /** 逗號輸入進暫存：resolveTokens 分流 found／unknown／ambiguous；
   * 對得上先加入暫存、對不上列出、同名列候選挑一個。 */
  function handleCommaAdd() {
    const result = resolveTokens(commaInput, users);
    const next = [...pending];
    const bad: { token: string; reason: string }[] = [];
    for (const item of result.found) {
      if (rows.some((r) => r.role === addRole && r.staffId === item.staffId)) {
        bad.push({ token: item.token, reason: "已是成員" });
        continue;
      }
      if (next.some((p) => p.role === addRole && p.staffId === item.staffId)) {
        bad.push({ token: item.token, reason: "重複" });
        continue;
      }
      next.push({ ...item, role: addRole });
    }
    updatePending(next);
    setUnmatched((prev) => [
      ...prev,
      ...result.unknown.map((u) => ({ token: u.token, reason: u.reason })),
      ...bad,
    ]);
    setAmbiguous((prev) => {
      const seen = new Set(prev.map((a) => a.token));
      return [...prev, ...result.ambiguous.filter((a) => !seen.has(a.token))];
    });
    setCommaInput("");
  }

  /** 同名候選挑一個進暫存（Q13 A：不自動挑）。 */
  function pickAmbiguous(token: string, user: UserRow) {
    stagePerson(user, token, addRole);
    setAmbiguous((prev) => prev.filter((a) => a.token !== token));
  }

  /** 每方塊一顆儲存鈕：父層寫入成功才清空暫存，失敗保留暫存、錯誤由父層顯示。 */
  async function savePending() {
    if (!onSavePending || pending.length === 0) return;
    try {
      await onSavePending(pending);
      updatePending([]);
      setUnmatched([]);
      setAmbiguous([]);
      setCommaInput("");
    } catch {
      // 父層已寫入 error，暫存保留。
    }
  }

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
            {stageAdd
              ? "新增人員（先選角色，再輸入職編或姓名加入暫存，儲存後才寫入）"
              : "新增人員（先選角色，再輸入職編或姓名點選加入）"}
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
              onPick={(staffId) => {
                if (stageAdd) {
                  const target = users.find((u) => u.staffId === staffId);
                  if (target) stagePerson(target, staffId, addRole);
                } else {
                  onAdd(staffId, addRole);
                }
              }}
            />
          </span>
          {stageAdd && (
            <>
              <span className="org-add-controls">
                <input
                  id={commaInputId}
                  className="text-input"
                  value={commaInput}
                  disabled={busy}
                  placeholder="多位請以半形逗號分隔，如 930462,王小明,789012"
                  onChange={(event) => setCommaInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      handleCommaAdd();
                    }
                  }}
                  aria-label="以半形逗號分隔輸入多位職編或姓名"
                />
                <button
                  type="button"
                  className="button button-outline button-sm"
                  disabled={busy || !commaInput.trim()}
                  onClick={handleCommaAdd}
                >
                  加入暫存
                </button>
              </span>
              <p className="org-add-hint">{UNIFIED_ADD_COMMA_HINT}</p>
              {unmatched.length > 0 && (
                <p className="org-add-unmatched" role="status">
                  對不上、未加入：
                  {unmatched.map((u) => `${u.token}（${u.reason}）`).join("、")}
                  <button
                    type="button"
                    className="text-button"
                    disabled={busy}
                    onClick={() => setUnmatched([])}
                  >
                    清除
                  </button>
                </p>
              )}
              {ambiguous.map((a) => (
                <p key={a.token} className="org-add-ambiguous" role="status">
                  「{a.token}」有多位同名，請挑一位：
                  {a.candidates.map((c) => (
                    <button
                      key={c.staffId}
                      type="button"
                      className="text-button"
                      disabled={busy}
                      onClick={() => pickAmbiguous(a.token, c)}
                    >
                      {maskName(c.name)}（{c.staffId}
                      {c.unitCode ? `・${c.unitCode}` : ""}）
                    </button>
                  ))}
                  <button
                    type="button"
                    className="text-button"
                    disabled={busy}
                    onClick={() =>
                      setAmbiguous((prev) => prev.filter((x) => x.token !== a.token))
                    }
                  >
                    取消
                  </button>
                </p>
              ))}
            </>
          )}
        </div>
      )}
      {editable && stageAdd && pending.length > 0 && (
        <div className="org-pending">
          <p className="org-pending-note" role="status">
            未儲存（{pending.length} 位）：以下人員尚未寫入，離開前請先按「儲存」。
          </p>
          <ul className="org-pending-list">
            {pending.map((p) => (
              <li key={`${p.staffId}|${p.role}`}>
                {maskName(p.name)}（{p.staffId}）・{orgRoleShortLabel(p.role)}
                {p.unitCode ? `・${p.unitCode}` : ""}{" "}
                <span className="org-pending-badge">未儲存</span>{" "}
                <button
                  type="button"
                  className="text-button"
                  disabled={busy}
                  onClick={() =>
                    updatePending(
                      pending.filter(
                        (x) => !(x.staffId === p.staffId && x.role === p.role),
                      ),
                    )
                  }
                >
                  取消
                </button>
              </li>
            ))}
          </ul>
          <div className="orgblock-tools">
            <button
              type="button"
              className="button button-primary button-sm"
              disabled={busy}
              onClick={() => void savePending()}
            >
              儲存（{pending.length} 位）
            </button>
            <button
              type="button"
              className="button button-outline button-sm"
              disabled={busy}
              onClick={() => updatePending([])}
            >
              全部取消
            </button>
          </div>
        </div>
      )}
      {rows.length === 0 ? (
        <p className="org-role-empty">尚無人員，點右上「新增人員」加入。</p>
      ) : (
        <div className="table-scroll org-table-wrap">
          <table className="permission-table org-role-table">
            <thead>
              <tr>
                {/* v1.89.44 示意圖定案：欄位順序改為角色、人名、單位、職稱、職編；
                 * 選取欄保留供批次刪除（示意圖無勾選欄，但批次刪除功能保留）。 */}
                <th className="org-select-col">選取</th>
                <th>角色</th>
                <th>人名</th>
                <th>單位</th>
                <th>職稱</th>
                <th>職編</th>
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
                    <td>{maskName(row.name)}</td>
                    <td>{row.unitName || row.unitCode || "—"}</td>
                    <td>{row.title || "—"}</td>
                    <td className="org-staff-id">{row.staffId}</td>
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
  // v1.89.54 B1：矩陣勾選即寫入改成勾選進暫存＋本方塊儲存鈕一次寫入
  //（暫存由父層持有，跨切換品管組時由父層的未儲存提醒守住）。
  pendingAdd,
  pendingRemove,
  onStageToggleUnit,
  onSavePendingUnits,
  onCancelPendingUnits,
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
  pendingAdd: string[];
  pendingRemove: string[];
  onStageToggleUnit: (code: string, nextMember: boolean) => void;
  onSavePendingUnits: () => Promise<void>;
  onCancelPendingUnits: () => void;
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
  // v1.89.54 B1 單位逗號輸入暫存：對不上的段、同名候選（代號／名稱精確比對）。
  const [unitCommaInput, setUnitCommaInput] = useState("");
  const [unmatchedUnits, setUnmatchedUnits] = useState<
    { token: string; reason: string }[]
  >([]);
  const [ambiguousUnits, setAmbiguousUnits] = useState<
    { token: string; candidates: UnitRow[] }[]
  >([]);
  const unitCommaInputId = useId();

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
  /** 暫存生效後的成員狀態（勾選只改暫存，不直接寫入）。 */
  const isEffectiveMember = (code: string) =>
    memberCodes.has(code)
      ? !pendingRemove.includes(code)
      : pendingAdd.includes(code);
  const isStaged = (code: string) =>
    pendingAdd.includes(code) || pendingRemove.includes(code);
  const pendingUnitCount = pendingAdd.length + pendingRemove.length;
  /** 暫存儲存：父層寫入成功才清空本區的對不上／同名候選，失敗保留。 */
  async function savePendingUnits() {
    if (pendingUnitCount === 0) return;
    try {
      await onSavePendingUnits();
      setUnmatchedUnits([]);
      setAmbiguousUnits([]);
      setUnitCommaInput("");
    } catch {
      // 父層已寫入 error，暫存保留。
    }
  }

  /** 單位逗號輸入進暫存：代號精確比對優先，否則名稱精確比對；
   * 對得上進暫存、對不上列出、同名列候選挑一個（類推人員五步流程）。 */
  function stageUnit(unit: UnitRow) {
    if (isEffectiveMember(unit.code)) {
      setUnmatchedUnits((prev) => [
        ...prev,
        { token: unit.code, reason: "已加入" },
      ]);
      return;
    }
    onStageToggleUnit(unit.code, true);
  }
  function handleUnitCommaAdd() {
    const bad: { token: string; reason: string }[] = [];
    for (const token of parseCommaList(unitCommaInput)) {
      const byCode = units.find((u) => u.code === token);
      if (byCode) {
        stageUnit(byCode);
        continue;
      }
      const byName = units.filter((u) => u.name === token);
      if (byName.length === 0) {
        bad.push({ token, reason: "查無此單位" });
      } else if (byName.length === 1) {
        stageUnit(byName[0]);
      } else {
        setAmbiguousUnits((prev) => {
          if (prev.some((a) => a.token === token)) return prev;
          return [...prev, { token, candidates: byName }];
        });
      }
    }
    setUnmatchedUnits((prev) => [...prev, ...bad]);
    setUnitCommaInput("");
  }
  // 已選單位離開本組時，頁尾編輯下拉的舊值自動失效。
  const editCodeValid = editCode && memberCodes.has(editCode) ? editCode : "";
  const visibleUnits = useMemo(() => {
    const kw = search.trim().toLowerCase();
    // v1.89.43：已包含集中上方、未包含集中下方（各組內再按名稱排序）。
    // v1.89.54 B1：以暫存生效後的成員狀態排序（暫存加入者亦集中上方）。
    const all = [...units].sort(
      (a, b) =>
        (isEffectiveMember(a.code) ? 0 : 1) - (isEffectiveMember(b.code) ? 0 : 1) ||
        a.name.localeCompare(b.name, "zh-Hant"),
    );
    if (!kw) return all;
    return all.filter(
      (u) =>
        u.code.toLowerCase().includes(kw) ||
        u.name.toLowerCase().includes(kw),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [units, search, memberCodes, pendingAdd, pendingRemove]);
  // D9：刪除選取只刪「矩陣上勾選」的單位——以目前畫面可見且已勾選者為準，
  // 不再傳全部已加入單位（搜尋過濾時，被隱藏的已加入單位會保留）。
  // v1.89.54 B1：改成暫存移出（進暫存、按儲存才寫入），不直接寫入。
  const visibleMemberCodes = useMemo(
    () =>
      visibleUnits
        .filter((u) => isEffectiveMember(u.code))
        .map((u) => u.code),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visibleUnits, memberCodes, pendingAdd, pendingRemove],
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
                uploadLabel="匯入並加入此品管組"
                downloadLabel="下載單位範本"
                small
                onDone={() => loadMaster()}
                onAction={onAction}
              />
              <button
                type="button"
                className="button button-danger-line button-sm"
                disabled={visibleMemberCodes.length === 0 || busy}
                onClick={() => {
                  for (const code of visibleMemberCodes) {
                    onStageToggleUnit(code, false);
                  }
                }}
              >
                移出選取（暫存）
              </button>
            </>
          )}
        </div>
      </div>
      {editable && (
        <div className="org-add-row">
          <label className="field-label" htmlFor={unitCommaInputId}>
            加入單位（輸入單位代號或名稱，加入暫存，儲存後才寫入）
          </label>
          <span className="org-add-controls">
            <input
              id={unitCommaInputId}
              className="text-input"
              value={unitCommaInput}
              disabled={busy}
              placeholder="多位請以半形逗號分隔，如 9B,10A"
              onChange={(event) => setUnitCommaInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  handleUnitCommaAdd();
                }
              }}
              aria-label="以半形逗號分隔輸入多個單位代號或名稱"
            />
            <button
              type="button"
              className="button button-outline button-sm"
              disabled={busy || !unitCommaInput.trim()}
              onClick={handleUnitCommaAdd}
            >
              加入暫存
            </button>
          </span>
          <p className="org-add-hint">
            多位請以半形逗號（,）分隔，例如：9B,10A（單位代號或名稱；全形逗號、空白、換行不當分隔符）
          </p>
          {unmatchedUnits.length > 0 && (
            <p className="org-add-unmatched" role="status">
              對不上、未加入：
              {unmatchedUnits.map((u) => `${u.token}（${u.reason}）`).join("、")}
              <button
                type="button"
                className="text-button"
                disabled={busy}
                onClick={() => setUnmatchedUnits([])}
              >
                清除
              </button>
            </p>
          )}
          {ambiguousUnits.map((a) => (
            <p key={a.token} className="org-add-ambiguous" role="status">
              「{a.token}」有多個同名單位，請挑一個：
              {a.candidates.map((c) => (
                <button
                  key={c.code}
                  type="button"
                  className="text-button"
                  disabled={busy}
                  onClick={() => {
                    stageUnit(c);
                    setAmbiguousUnits((prev) =>
                      prev.filter((x) => x.token !== a.token),
                    );
                  }}
                >
                  {c.name}（{c.code}）
                </button>
              ))}
              <button
                type="button"
                className="text-button"
                disabled={busy}
                onClick={() =>
                  setAmbiguousUnits((prev) =>
                    prev.filter((x) => x.token !== a.token),
                  )
                }
              >
                取消
              </button>
            </p>
          ))}
        </div>
      )}
      {editable && pendingUnitCount > 0 && (
        <div className="org-pending">
          <p className="org-pending-note" role="status">
            未儲存（{pendingUnitCount} 個單位異動：加入 {pendingAdd.length} 個、移出{" "}
            {pendingRemove.length} 個）：尚未寫入，離開前請先按「儲存」。
          </p>
          <div className="orgblock-tools">
            <button
              type="button"
              className="button button-primary button-sm"
              disabled={busy}
              onClick={() => void savePendingUnits()}
            >
              儲存單位異動（{pendingUnitCount} 個）
            </button>
            <button
              type="button"
              className="button button-outline button-sm"
              disabled={busy}
              onClick={onCancelPendingUnits}
            >
              全部取消
            </button>
          </div>
        </div>
      )}
      {units.length === 0 ? (
        <p className="org-role-empty">尚無單位，請新增或匯入單位。</p>
      ) : visibleUnits.length === 0 ? (
        <p className="org-role-empty">無符合的單位。</p>
      ) : (
        <div className="org-unit-matrix">
          {visibleUnits.map((u) => {
            const member = isEffectiveMember(u.code);
            const staged = isStaged(u.code);
            return (
              <div
                key={u.code}
                className={`org-unit-cell${member ? " on" : ""}${staged ? " is-pending" : ""}`}
              >
                <label className="org-unit-cell-main">
                  <input
                    type="checkbox"
                    checked={member}
                    disabled={!editable || busy}
                    onChange={(event) =>
                      onStageToggleUnit(u.code, event.target.checked)
                    }
                    aria-label={`${member ? "移出" : "加入"} ${u.name}`}
                  />
                  <span className="org-unit-cell-text">
                    <span className="org-unit-cell-name">{u.name}</span>
                    {staged && <span className="org-pending-badge">未儲存</span>}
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
        <span>
          已選取 {units.filter((u) => isEffectiveMember(u.code)).length} 個單位
          {pendingUnitCount > 0 ? `（含 ${pendingUnitCount} 個未儲存異動）` : ""}
        </span>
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
    handleGroupDelete,
    openUnitCreate,
    openUnitEdit,
    setUnitForm,
    validateUnitRows,
    importUnitRows,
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
  // v1.89.54 B1 統一加入流程暫存（父層彙總，供未儲存提醒用）：
  // 各角色方塊的暫存由 OrgRoleTable 持有、經 onPendingChange 回報；
  // 單位異動暫存由父層直接持有（矩陣＋逗號輸入共用同一組暫存）。
  const [pendingByBlock, setPendingByBlock] = useState<
    Record<string, PendingRoleAdd[]>
  >({});
  const [pendingUnitAdd, setPendingUnitAdd] = useState<string[]>([]);
  const [pendingUnitRemove, setPendingUnitRemove] = useState<string[]>([]);

  /** 各方塊暫存回報（內容相同時回傳原物件，避免無謂重渲染）。 */
  function handleBlockPendingChange(blockKey: string, items: PendingRoleAdd[]) {
    setPendingByBlock((prev) => {
      const cur = prev[blockKey] ?? [];
      if (
        cur.length === items.length &&
        cur.every(
          (p, i) => p.staffId === items[i].staffId && p.role === items[i].role,
        )
      )
        return prev;
      if (items.length === 0) {
        if (!(blockKey in prev)) return prev;
        const next = { ...prev };
        delete next[blockKey];
        return next;
      }
      return { ...prev, [blockKey]: items };
    });
  }

  /** 全部未儲存人員（各方塊彙總）與單位異動。 */
  const allPendingPeople = useMemo(
    () => Object.values(pendingByBlock).flat(),
    [pendingByBlock],
  );
  const pendingUnitCount = pendingUnitAdd.length + pendingUnitRemove.length;
  const hasAnyUnsaved =
    hasUnsavedPending(allPendingPeople) || pendingUnitCount > 0;

  /** 未儲存提醒文字（Q2 A：切換品管組／離開前確認是否放棄）。 */
  function unsavedMessage(): string {
    const peopleMsg = unsavedLeaveMessage(allPendingPeople);
    if (peopleMsg && pendingUnitCount > 0)
      return `${peopleMsg}另有 ${pendingUnitCount} 個單位異動未儲存。`;
    if (pendingUnitCount > 0)
      return `尚有 ${pendingUnitCount} 個單位異動未儲存，離開將遺失未儲存的異動，是否放棄未儲存的內容？`;
    return peopleMsg ?? "";
  }

  // v1.89.54 整合（Q2 A 遺留）：把本頁未儲存暫存登記到跨頁登記中心，
  // 供 GroupsPage 切頁籤前攔截（本頁原有的切換品管組守衛＋beforeunload 不動）。
  useEffect(() => {
    return registerUnsavedPending("org-structure", {
      getCount: () =>
        allPendingPeople.length + pendingUnitAdd.length + pendingUnitRemove.length,
      clear: () => {
        setPendingByBlock({});
        setPendingUnitAdd([]);
        setPendingUnitRemove([]);
      },
    });
  }, [allPendingPeople, pendingUnitAdd, pendingUnitRemove]);

  /** 切換品管組守衛：有未儲存暫存時先確認，放棄才切換（暫存隨方塊卸載丟棄）。 */
  function requestSelectGroup(id: string) {
    if (id === selectedGroupId) return;
    if (hasAnyUnsaved) {
      if (!window.confirm(unsavedMessage())) return;
      setPendingByBlock({});
      setPendingUnitAdd([]);
      setPendingUnitRemove([]);
    }
    setSelectedGroupId(id);
  }

  // Q2 A：離開頁面（關閉／重新整理／跳走）前提醒未儲存暫存。
  // 注意：頁籤切換由 GroupsPage 層級控制，本頁攔不到；v1.89.54 整合已把
  // 本頁暫存登記到跨頁登記中心，由 GroupsPage 層級切頁籤前攔截。
  useEffect(() => {
    if (!hasAnyUnsaved) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [hasAnyUnsaved]);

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

  /**
   * v1.89.54 B1：暫存儲存（每方塊一顆儲存鈕一次寫入）。
   * 流程：按角色分組 validatePending 校驗（重複／停用／已是成員擋下，不寫入、
   * 暫存保留）→ 召集人取代確認延到儲存時再問（Q1 A 語意）→ 寫入後
   * saveThenForceRefetch(save, reloadAll)，不用手動重新整理也看得到。
   * 校驗或確認失敗時 throw，OrgRoleTable 保留暫存、錯誤由本頁 error 顯示。
   */
  async function handleSavePendingRoles(groupId: string, items: PendingRoleAdd[]) {
    if (items.length === 0 || !user) return;
    const byRole = new Map<string, PendingRoleAdd[]>();
    for (const item of items) {
      const list = byRole.get(item.role) ?? [];
      list.push(item);
      byRole.set(item.role, list);
    }
    const issues: { staffId: string; error: string }[] = [];
    for (const [role, list] of byRole) {
      const existing = new Set(
        users
          .filter((u) =>
            u.memberships.some(
              (m) => m.groupId === groupId && m.roles.includes(role),
            ),
          )
          .map((u) => u.staffId),
      );
      issues.push(...validatePending(list, { existingStaffIds: existing, users }));
    }
    if (issues.length > 0) {
      setError(
        `以下 ${issues.length} 筆無法儲存：${issues.map((i) => i.error).join("、")}（暫存已保留，請先取消問題人員再儲存）`,
      );
      throw new Error("validatePending failed");
    }
    // 召集人一位：儲存時才問取代確認（暫存階段不問）。
    const toRemove: { row: UserRow; role: string }[] = [];
    for (const item of items.filter((i) => i.role === ORG_ROLE_CONVENER)) {
      const check = checkConvenerReplacement(users, groupId, item.staffId);
      if (check.ok) continue;
      if (
        !window.confirm(
          `${check.reason}\n\n確定由 ${maskName(item.name)}（${item.staffId}）取代嗎？`,
        )
      ) {
        setError("已取消儲存（召集人取代未確認），暫存已保留。");
        throw new Error("convener replacement declined");
      }
      for (const old of check.existing) {
        const oldRow = users.find((u) => u.staffId === old.staffId);
        if (oldRow) toRemove.push({ row: oldRow, role: ORG_ROLE_CONVENER });
      }
    }
    setBusy(true);
    setError("");
    try {
      await saveThenForceRefetch({
        save: async () => {
          for (const { row, role } of toRemove) {
            await saveUserMemberships(
              row,
              removeRoleFromMembership(row.memberships, groupId, role),
            );
          }
          for (const item of items) {
            const target = users.find((u) => u.staffId === item.staffId);
            if (!target) continue;
            await saveUserMemberships(
              target,
              addRoleToMembership(target.memberships, groupId, item.role),
            );
          }
        },
        reloadAll,
      });
      onAction(
        `已儲存 ${items.length} 位人員加入「${groupNameOf(groupId)}」`,
      );
    } catch (cause) {
      setError(
        `儲存失敗：${toErrorMessage(cause)}（若為權限不足，請聯絡系統管理員協助設定）`,
      );
      throw cause;
    } finally {
      setBusy(false);
    }
  }

  /** 單位 groupIds 異動（沿用 useGroupsMemberActions.groupIdsAfter 語意）。 */
  function groupIdsAfterUnit(code: string, groupId: string, join: boolean) {
    const prev = units.find((u) => u.code === code)?.groupIds ?? [];
    const groupIds = join
      ? prev.includes(groupId)
        ? prev
        : [...prev, groupId]
      : prev.filter((g) => g !== groupId);
    return { groupIds, groupId: groupIds[0] ?? "" };
  }

  /** 單位矩陣勾選／逗號輸入進暫存（加入與移出互斥：後一次覆蓋前一次）。 */
  function stageUnitToggle(code: string, nextMember: boolean) {
    if (nextMember) {
      setPendingUnitRemove((prev) => prev.filter((c) => c !== code));
      setPendingUnitAdd((prev) => (prev.includes(code) ? prev : [...prev, code]));
    } else {
      setPendingUnitAdd((prev) => prev.filter((c) => c !== code));
      setPendingUnitRemove((prev) =>
        prev.includes(code) ? prev : [...prev, code],
      );
    }
  }

  /**
   * v1.89.54 B1：單位暫存儲存（本方塊一顆儲存鈕一次寫入）。
   * 寫入沿用 commitInBatches（units 文件 groupIds／groupId），儲存後
   * saveThenForceRefetch(save, reloadAll)；失敗 throw，暫存保留。
   */
  async function handleSavePendingUnits(groupId: string) {
    if (!user) return;
    const actorId = user.staffId;
    const adds = pendingUnitAdd.filter((code) => {
      const unit = units.find((u) => u.code === code);
      return unit && !unit.groupIds.includes(groupId);
    });
    const removes = pendingUnitRemove.filter((code) => {
      const unit = units.find((u) => u.code === code);
      return unit && unit.groupIds.includes(groupId);
    });
    if (adds.length === 0 && removes.length === 0) {
      setPendingUnitAdd([]);
      setPendingUnitRemove([]);
      return;
    }
    setBusy(true);
    setError("");
    try {
      await saveThenForceRefetch({
        save: async () => {
          await commitInBatches([
            ...adds.map(
              (code) => (b: WriteBatch) =>
                b.update(doc(getFirebaseDb(), "units", code), {
                  ...groupIdsAfterUnit(code, groupId, true),
                  ...auditFields(actorId, false),
                }),
            ),
            ...removes.map(
              (code) => (b: WriteBatch) =>
                b.update(doc(getFirebaseDb(), "units", code), {
                  ...groupIdsAfterUnit(code, groupId, false),
                  ...auditFields(actorId, false),
                }),
            ),
          ]);
        },
        reloadAll,
      });
      setPendingUnitAdd([]);
      setPendingUnitRemove([]);
      onAction(
        `已儲存單位異動：加入 ${adds.length} 個、移出 ${removes.length} 個單位（品管組「${groupNameOf(groupId)}」）`,
      );
    } catch (cause) {
      setError(`儲存單位失敗：${toErrorMessage(cause)}`);
      throw cause;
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
                  onClick={() => requestSelectGroup(g.id)}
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
            <>
              <button
                type="button"
                className="button button-outline button-sm"
                disabled={busy}
                onClick={() => openGroupEdit(selectedGroup.id)}
              >
                <Pencil size={14} />
                編輯品管組
              </button>
              {/* v1.89.44 17 A（示意圖定案）：品管組標頭補刪除入口；
               * 刪除規則沿用現行 handleGroupDelete：尚有單位歸屬或工作小組時擋下，
               * 否則 confirm 後刪除。 */}
              <button
                type="button"
                className="button button-danger-line button-sm"
                disabled={busy}
                onClick={() => void handleGroupDelete(selectedGroup)}
              >
                <Trash2 size={14} />
                刪除品管組
              </button>
            </>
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
              stageAdd
              onSavePending={(items) => handleSavePendingRoles(selectedGroup.id, items)}
              onPendingChange={(items) =>
                handleBlockPendingChange(`officer:${selectedGroup.id}`, items)
              }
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
                    stageAdd
                    onSavePending={(items) => handleSavePendingRoles(wg.id, items)}
                    onPendingChange={(items) =>
                      handleBlockPendingChange(`wg:${wg.id}`, items)
                    }
                    onChangeRole={(staffId, oldRole, newRole) => void handleChangeOrgRole(wg.id, staffId, oldRole, newRole)}
                    onRemoveOne={(staffId, role) => void handleRemoveRole(wg.id, role, staffId)}
                    onRemoveSelected={(items) => void handleBatchRemoveOrgRoles(wg.id, items)}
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
              pendingAdd={pendingUnitAdd}
              pendingRemove={pendingUnitRemove}
              onStageToggleUnit={stageUnitToggle}
              onSavePendingUnits={() => handleSavePendingUnits(selectedGroup.id)}
              onCancelPendingUnits={() => {
                setPendingUnitAdd([]);
                setPendingUnitRemove([]);
              }}
              onCreateUnit={handleCreateUnitForGroup}
              onEditUnit={(code) => openUnitEdit(code)}
              validateUnitRows={validateUnitRows}
              importUnitRows={importUnitRows}
              loadMaster={loadMaster}
              onAction={onAction}
            />
          </section>
        )}

      </div>
    </div>
  );
}
