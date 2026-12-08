/**
 * 加入流程統一共用核心（QI v1.89.54 A 件）。
 *
 * 流程（使用者定案）：輸入 → 篩選 → 選取 → 加入（暫存畫面、標示未儲存、
 * 可取消）→ 每方塊一顆儲存鈕一次寫入。
 *
 * 本模組只放「所有加入方塊共用」的純邏輯，不碰任何畫面、不直接寫 Firestore：
 * 呼叫端（B／C 件：OrgStructureTab、UnitEditBlocks、useGroupsPanels、表單頁）
 * 各自負責畫面與寫入（commitInBatches），儲存完成後走 saveThenForceRefetch
 * 強制重讀。
 *
 * 逗號規則（使用者定案）：單一輸入框，只認半形逗號 U+002C 分隔；每一段可以是
 * 職編也可以是姓名，例如 `930462,王小明,789012`。全形逗號（U+FF0C）、空白、
 * 換行不當分隔符——它們只會留在段內（空白另見 trim 說明），對不上就進 unknown。
 * UI 必須顯示 UNIFIED_ADD_COMMA_HINT 註明。
 *
 * 比對規則：先職編精確比對，否則姓名精確比對（大小寫敏感的 ===；姓名不做
 * 包含比對，PersonPicker 的包含搜尋是另一條挑選路徑，不混用）。
 * 停用者一律過濾（v1.89.43 Q6 同款語意：PersonPicker 已過濾，此為邏輯層防線）。
 */
import { forceServerRefetch } from "../../../lib/cacheFirst";
import { clearRefCache } from "../../../lib/refCache";
import type { UserRow } from "./types";

/** 唯一分隔符：半形逗號 U+002C。 */
export const COMMA_SEPARATOR = ",";

/** 輸入框旁的註明文字（UI 直接顯示，不要改寫成程式內部名稱）。 */
export const UNIFIED_ADD_COMMA_HINT =
  "多位請以半形逗號（,）分隔，例如：930462,王小明,789012（全形逗號、空白、換行不當分隔符）";

/**
 * 逗號解析：只以半形逗號切段；每段 trim 掉前後空白（空白是裝飾、不是分隔符，
 * 所以 `930462, 王小明` 的第二段仍是 `王小明`）；空段丟棄；重複段只留第一次
 * 出現（保留輸入順序）。
 */
export function parseCommaList(input: string): string[] {
  if (typeof input !== "string") return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of input.split(COMMA_SEPARATOR)) {
    const token = raw.trim();
    if (!token || seen.has(token)) continue;
    seen.add(token);
    out.push(token);
  }
  return out;
}

/** 暫存待加入人員（尚未儲存；畫面標示「未儲存」，可取消）。 */
export interface PendingAdd {
  staffId: string;
  name: string;
  unitCode: string;
  /** 解析出此人的原始輸入段（職編或姓名）。 */
  token: string;
}

/** 對不上的輸入段。reason 語意：
 * - 查無此人：職編／姓名皆無精確比對；
 * - 已停用：比對到了，但該人員已停用（過濾）；
 * - 重複：同一人在本次輸入中已被另一段解析出來（跨段重複，例如 `930462,廖苡凱`）。 */
export interface UnknownToken {
  token: string;
  reason: "查無此人" | "已停用" | "重複";
}

/** 只打姓名遇到同名：列候選讓使用者挑一個（candidates 只含在職者）。 */
export interface AmbiguousToken {
  token: string;
  candidates: UserRow[];
}

export interface ResolveTokensResult {
  found: PendingAdd[];
  unknown: UnknownToken[];
  ambiguous: AmbiguousToken[];
}

function isDeactivated(user: UserRow): boolean {
  return user.status === "停用";
}

/**
 * 解析整串輸入：parseCommaList → 逐段職編精確比對，否則姓名精確比對。
 * - 職編命中：停用者進 unknown（已停用），否則進 found。
 * - 姓名命中 0 人：unknown（查無此人）；1 位在職者：found；多位在職者：
 *   ambiguous（候選由呼叫端讓使用者挑一個，挑中後以該 staffId 加入 found）；
 *   姓名命中的全是停用者：unknown（已停用）。
 * - 同一人在本次輸入中重複出現：第一次進 found，之後進 unknown（重複）。
 */
export function resolveTokens(
  input: string,
  users: readonly UserRow[],
): ResolveTokensResult {
  const found: PendingAdd[] = [];
  const unknown: UnknownToken[] = [];
  const ambiguous: AmbiguousToken[] = [];
  const seenStaffIds = new Set<string>();

  function accept(user: UserRow, token: string): void {
    if (seenStaffIds.has(user.staffId)) {
      unknown.push({ token, reason: "重複" });
      return;
    }
    seenStaffIds.add(user.staffId);
    found.push({
      staffId: user.staffId,
      name: user.name,
      unitCode: user.unitCode,
      token,
    });
  }

  for (const token of parseCommaList(input)) {
    const byStaffId = users.find((u) => u.staffId === token);
    if (byStaffId) {
      if (isDeactivated(byStaffId)) unknown.push({ token, reason: "已停用" });
      else accept(byStaffId, token);
      continue;
    }
    const byName = users.filter((u) => u.name === token);
    if (byName.length === 0) {
      unknown.push({ token, reason: "查無此人" });
      continue;
    }
    const active = byName.filter((u) => !isDeactivated(u));
    if (active.length === 0) {
      unknown.push({ token, reason: "已停用" });
    } else if (active.length === 1) {
      accept(active[0], token);
    } else {
      ambiguous.push({ token, candidates: active });
    }
  }
  return { found, unknown, ambiguous };
}

/** validatePending 的單筆問題（沿用 validateMemberRow 語意，見下）。 */
export interface PendingIssue {
  staffId: string;
  /** 重複：暫存清單內同一職編出現兩次；已停用：人員已停用；
   * 已是成員：已持有本次目標方塊的角色（呼叫端傳 existingStaffIds）。 */
  reason: "重複" | "已停用" | "已是成員";
  error: string;
}

/**
 * 儲存前驗證暫存清單。語意沿用 useGroupsImporters.validateMemberRow：
 * 職編須存在（resolveTokens 已保證）、姓名須相符（resolveTokens 以人員資料
 * 原值帶入，不再比對輸入段）、重複擋下；再加 validateMemberRow 沒有的兩項：
 * 停用者擋下、已是目標方塊成員者擋下（existingStaffIds 由呼叫端依方塊傳入，
 * 例如同角色的現有成員職編——OrgRoleTable 的 excludeStaffIds 同款邏輯）。
 * 回傳空陣列＝全部通過；有問題者呼叫端列出、不寫入。
 */
export function validatePending(
  pending: readonly PendingAdd[],
  opts: {
    /** 本次目標方塊已有的成員職編（同角色才算；同一人可兼多角）。 */
    existingStaffIds: ReadonlySet<string> | readonly string[];
    /** 停用檢查用（不傳＝跳過停用檢查；resolveTokens 已過濾過一次）。 */
    users?: readonly UserRow[];
  },
): PendingIssue[] {
  const existing = new Set(opts.existingStaffIds);
  const byStaffId = new Map((opts.users ?? []).map((u) => [u.staffId, u]));
  const seen = new Set<string>();
  const issues: PendingIssue[] = [];
  for (const item of pending) {
    if (seen.has(item.staffId)) {
      issues.push({
        staffId: item.staffId,
        reason: "重複",
        error: `重複：${item.staffId}`,
      });
      continue;
    }
    seen.add(item.staffId);
    const person = byStaffId.get(item.staffId);
    if (person && isDeactivated(person)) {
      issues.push({
        staffId: item.staffId,
        reason: "已停用",
        error: `已停用：${item.staffId}`,
      });
      continue;
    }
    if (existing.has(item.staffId)) {
      issues.push({
        staffId: item.staffId,
        reason: "已是成員",
        error: `已是成員：${item.staffId}`,
      });
    }
  }
  return issues;
}

/** 是否有未儲存的暫存加入（切頁籤／離開／返回前檢查）。 */
export function hasUnsavedPending(pending: readonly PendingAdd[]): boolean {
  return pending.length > 0;
}

/**
 * 未儲存提醒文字（有暫存時回傳訊息、無暫存回傳 null；呼叫端以 confirm／
 * 自訂對話框呈現，讓使用者選「儲存」或「放棄」——不要直接放棄，也不要
 * 靜默儲存）。
 */
export function unsavedLeaveMessage(pending: readonly PendingAdd[]): string | null {
  if (pending.length === 0) return null;
  return `尚有 ${pending.length} 位人員未儲存，離開將遺失未儲存的加入，是否放棄未儲存的內容？`;
}

/** v1.89.54 整合（Q2 A 遺留）：跨頁未儲存暫存登記。
 *
 * 背景：B1 只守住品管組內切換＋beforeunload、B2 只在方塊頂顯示提醒、
 * C 只守住面板內返回／下層導覽；切 Org 頁籤、離開單位編輯頁、成員子頁
 * 頂部返回鈕都會讓暫存靜默丟失。各件把自己的 pending 筆數登記在這裡
 * （module-level、與畫面無關的純登記），GroupsPage 切頁籤前與
 * UnitEditPage 返回前檢查登記、有未儲存就 confirm（放棄才繼續）。
 *
 * 各件只接登記＋攔截，不改既有暫存邏輯：登記的 getCount 讀現有 state、
 * clear 調現有清除函式；切換品管組（B1 requestSelectGroup）、面板內
 * 返回（C guardUnsavedThen）等原有守衛原地不動。
 */
export interface UnsavedPendingEntry {
  /** 該入口未儲存筆數（人員位數或單位異動個數）。 */
  getCount: () => number;
  /** 使用者確認放棄時清掉該入口暫存（調各件現有的 setState／clear）。 */
  clear: () => void;
}

const unsavedPendingRegistry = new Map<string, UnsavedPendingEntry>();

/** 登記一個入口的未儲存狀態；回傳取消登記（元件卸載時調用）。 */
export function registerUnsavedPending(
  key: string,
  entry: UnsavedPendingEntry,
): () => void {
  unsavedPendingRegistry.set(key, entry);
  return () => {
    if (unsavedPendingRegistry.get(key) === entry)
      unsavedPendingRegistry.delete(key);
  };
}

/** 全部已登記入口的未儲存筆數合計。 */
export function unsavedPendingCount(): number {
  let total = 0;
  for (const entry of unsavedPendingRegistry.values()) total += entry.getCount();
  return total;
}

/** 是否有任何已登記入口存在未儲存暫存。 */
export function hasAnyUnsavedPending(): boolean {
  return unsavedPendingCount() > 0;
}

/** 離開前提醒文字（無未儲存回傳 null；呼叫端以 confirm 呈現，
 * 使用者選放棄才清掉暫存、不要靜默儲存也不要直接放棄）。 */
export function unsavedPendingLeaveMessage(): string | null {
  const total = unsavedPendingCount();
  if (total === 0) return null;
  return `尚有 ${total} 項未儲存，離開將遺失未儲存的內容，是否放棄未儲存的內容？`;
}

/** 清掉全部已登記入口的暫存（使用者確認放棄後調用）。 */
export function clearAllUnsavedPending(): void {
  for (const entry of [...unsavedPendingRegistry.values()]) entry.clear();
}

/** 儲存後強制重讀的呼叫順序（寫死在這裡，各方塊共用同一套，不要各自拼裝）：
 * 1. await save() —— 先等寫入提交完成，否則重讀可能跑在寫入前面、拿到舊資料。
 * 2. forceServerRefetch(seconds) —— 開啟強制走伺服器窗口（預設 30 秒），
 *    讓 cache-first 讀法跳過可能過期的 IndexedDB 持久快取。
 * 3. clearRefCache() —— 清掉 refCache 記憶體快取「及」進行中去重
 *    （invalidateRefCollection 只清快取、不清 inflight；寫入前已在跑的
 *    讀取若只靠它，會把舊資料重新寫回快取——這正是現況「每加一次都有
 *    reloadAll 仍可能看到舊資料」的競態來源）。
 * 4. await reloadAll() —— 各頁現有的重讀（loadMaster＋loadUsers），此時
 *    一定發出新的伺服器查詢，儲存後不用手動重新整理也看得到。
 *
 * 誠實說明（殘留競態）：第 3 步清掉的是 inflight 登記，不是進行中的
 * Promise 本身——寫入前已發出、尚未 resolve 的舊讀取，resolve 後仍會把
 * 舊值寫回 refCache。根治需在 refCache 加世代（generation）防護，屬
 * lib 層改動、留待後續件處理；本 helper 保證的是「儲存完成後發出的
 * reloadAll 一定走伺服器、不吃記憶體／持久快取的舊資料」。
 *
 * 雙寫模式（dual）：forceServerRefetch 只影響 Firestore cache-first 路徑，
 * 雙寫讀 Supabase 時無作用；但 clearRefCache＋reloadAll 在雙寫下同樣生效，
 * 故順序不變。
 */
export async function saveThenForceRefetch(args: {
  /** 本次方塊的一次寫入（commitInBatches 等）；必須等它完成才重讀。 */
  save: () => Promise<void>;
  /** 各頁現有的重讀（例如 OrgStructureTab／UnitEditBlocks 的 reloadAll）。 */
  reloadAll: () => Promise<void>;
  /** 強制走伺服器窗口秒數，預設 30（與頁首「重新整理」同款語意）。 */
  forceSeconds?: number;
  /** 測試接縫：不傳＝用 lib/cacheFirst 的 forceServerRefetch。 */
  forceServerRefetchFn?: (seconds: number) => void;
  /** 測試接縫：不傳＝用 lib/refCache 的 clearRefCache。 */
  clearRefCacheFn?: () => void;
}): Promise<void> {
  const force = args.forceServerRefetchFn ?? forceServerRefetch;
  const clear = args.clearRefCacheFn ?? clearRefCache;
  await args.save();
  force(args.forceSeconds ?? 30);
  clear();
  await args.reloadAll();
}
