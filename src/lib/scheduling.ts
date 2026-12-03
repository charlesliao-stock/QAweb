/** 指標排程資料模型與共用邏輯（v1.8.0 新增；v1.16.0 新增三類別排程） */
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from "./db";
import { logAudit } from "./audit";
import { isReviewerRole } from "./roleIdentity";
import {
  categoryLabel,
  monthToCalendarYear,
  periodLabel,
  type CycleCategory,
} from "./cycle";
import { normalizeReviewMonths, pad2, shiftYm } from "./ym";

/** 審查頻次：一年幾次（v1.18 排程設定下拉） */
export type ReviewFrequency = 2 | 3 | 4;
/**
 * 審查區間：每次審查連續涵蓋幾個月。
 * v1.23 起下拉只提供 1／2／3（獨立於頻次）；4／6 為 v1.18–v1.20 舊資料相容
 *（v1.18 下拉 2／3／4；v1.20 由頻次衍生 12／頻次：2次→6、3次→4、4次→3）。
 */
export type ReviewInterval = 1 | 2 | 3 | 4 | 6;

export const FREQUENCY_OPTIONS: ReviewFrequency[] = [2, 3, 4];

/** 審查區間下拉選項（v1.23：1／2／3 個月） */
export const INTERVAL_OPTIONS: Array<1 | 2 | 3> = [1, 2, 3];

/** 預設審查頻次（v1.18：季審） */
export const DEFAULT_FREQUENCY: ReviewFrequency = 4;

/** 新排程預設審查區間（v1.23：3 個月；與預設頻次 4次/年 的舊衍生值一致） */
export const DEFAULT_INTERVAL_MONTHS: 1 | 2 | 3 = 3;

/** 頻次 → 每次間隔月數（12 個月平分；v1.20） */
export function intervalMonthsForFrequency(f: ReviewFrequency): ReviewInterval {
  return (12 / f) as ReviewInterval;
}

export function frequencyLabel(f: ReviewFrequency): string {
  return `${f}次/年`;
}
export function intervalLabel(m: number): string {
  return `${m}個月`;
}

/** 防禦性解析頻次（只接受 2／3／4） */
export function parseFrequency(raw: unknown): ReviewFrequency | null {
  return raw === 2 || raw === 3 || raw === 4 ? raw : null;
}

/**
 * 防禦性解析區間（接受 1／2／3／4／6；4／6 為 v1.18–v1.20 舊值相容）。
 */
export function parseIntervalMonths(raw: unknown): ReviewInterval | null {
  return raw === 1 || raw === 2 || raw === 3 || raw === 4 || raw === 6
    ? raw
    : null;
}

/**
 * 編輯器用的區間初值（v1.23）：已存 1／2／3 照用；舊值 4／6 或 null → 3
 *（4／6 已不在下拉選項內，以最接近的 3 個月取代；儲存後即寫為 3）。
 */
export function clampIntervalForEditor(raw: unknown): 1 | 2 | 3 {
  return raw === 1 || raw === 2 || raw === 3 ? raw : 3;
}

/**
 * 有效區間月數（v1.23）：已存值優先；無則由頻次推導（12／頻次，舊規則：
 * 2次→6、3次→4、4次→3）；皆無 → null（臨時／舊排程）。
 */
export function resolveIntervalMonths(
  frequency: ReviewFrequency | null,
  intervalMonths: ReviewInterval | null,
): number | null {
  if (intervalMonths != null) return intervalMonths;
  if (frequency != null) return 12 / frequency;
  return null;
}

/** 年份篩選選項：2024～2033（v1.18） */
export const YEAR_FILTER_OPTIONS: number[] = Array.from(
  { length: 10 },
  (_, i) => 2024 + i,
);

/** 年份選項顯示：「2024 (113)」（西元年＋民國年） */
export function yearOptionLabel(year: number): string {
  return `${year} (${year - 1911})`;
}

/**
 * 篩選器（年份＋年別）→ 排程週期鍵（v1.18）。
 * 年度→西元年字串；學年度→民國學年字串（該年 8 月起算的新學年）。
 */
export function periodForFilter(
  cycle: "year" | "academic",
  year: number,
): string {
  return cycle === "academic" ? String(year - 1911) : String(year);
}

/**
 * 依頻次自動預選起始月份（v1.20，純函式）：12 個月依頻次平分。
 * 從週期月份序列第 0 個起，每隔 12／頻次 取一個，共 frequency 個。
 * 年度：[1..12] 從 1 月起（2次→[1,7]、3次→[1,5,9]、4次→[1,4,7,10]）；
 * 學年度：[8..12,1..7] 從 8 月起（2次→[8,2]、3次→[8,12,4]、4次→[8,11,2,5]）。
 * 回傳依曆月排序（1–12）。
 */
export function autoSelectMonths(
  frequency: ReviewFrequency,
  monthOrder: number[],
): number[] {
  if (monthOrder.length === 0) return [];
  const step = 12 / frequency;
  const out: number[] = [];
  for (let i = 0; i < frequency; i++) {
    out.push(monthOrder[(i * step) % monthOrder.length]);
  }
  return [...new Set(out)].sort((a, b) => a - b);
}

/**
 * 排程／單位設定是否完成（v1.18）：受審單位≥1、月份≥1、審查件數>0。
 * 「已排」燈號與「產生排程」啟用條件共用此判定。
 * v1.51.0：不限單位（unlimitedUnits）時單位條件即滿足。
 */
export function scheduleSetupComplete(
  s: {
    unitIds?: unknown;
    months?: unknown;
    caseCount?: unknown;
    unlimitedUnits?: unknown;
  } | null,
): boolean {
  if (!s) return false;
  const units = Array.isArray(s.unitIds) ? s.unitIds : [];
  const months = Array.isArray(s.months) ? s.months : [];
  const cc = s.caseCount;
  return (
    (s.unlimitedUnits === true || units.length > 0) &&
    months.length > 0 &&
    typeof cc === "number" &&
    Number.isInteger(cc) &&
    cc > 0
  );
}

export const MONTH_LABELS = [
  "1月",
  "2月",
  "3月",
  "4月",
  "5月",
  "6月",
  "7月",
  "8月",
  "9月",
  "10月",
  "11月",
  "12月",
];

/**
 * 起始月份（呼叫端已依週期順序排好）＋區間月數 → 各期區間文字。
 * 例：[8,12,4]＋2 → ["8-9月","12-1月","4-5月"]；1 個月時只顯示單月。
 */
export function intervalRangeLabels(
  orderedStarts: number[],
  len: number,
): string[] {
  return orderedStarts
    .filter((m) => Number.isInteger(m) && m >= 1 && m <= 12)
    .map((m) => {
      if (len <= 1) return MONTH_LABELS[m - 1];
      const end = ((m - 1 + len - 1) % 12) + 1;
      return `${m}-${end}月`;
    });
}

/**
 * 審核排程設定（每支指標每年一份；v1.16.0 起改用 IndicatorSchedule，
 * 本介面僅供舊資料相容讀取）。
 * @deprecated 改用 IndicatorSchedule（三類別：年度／學年度／臨時）
 */
export interface IndicatorYearSchedule {
  indicatorId: string;
  year: number;
  /** 審查起始月份（1-12，可複選） */
  months: number[];
  /** 一次涵蓋幾個月（1-3，顯示用） */
  monthsPerAudit: number;
  /** 該年度審查件數（v1.10.1 起：全單位共用單一值；null＝未設定） */
  caseCount: number | null;
  /**
   * 該年度各單位每輪審查件數（v1.10.0 舊格式；保留欄位供舊資料相容，
   * v1.10.1 起 UI 與產生任務皆改讀 caseCount，不再寫入此欄）
   * key＝單位代碼
   */
  unitCaseCounts: Record<string, number>;
  notes: string;
  updatedAt: unknown;
}

/**
 * 防禦性解析單一審查件數（只接受 ≥1 整數，否則 null）。
 */
export function parseCaseCount(raw: unknown): number | null {
  return typeof raw === "number" && Number.isInteger(raw) && raw >= 1
    ? raw
    : null;
}

/** 分工表：一位審查員負責的單位＋每輪審查件數（v1.9.0） */
export interface AssignedUnit {
  /** 單位代碼（units 文件 id） */
  unitId: string;
  /** 每輪審查件數；null＝未設定 */
  caseCount: number | null;
}

/** 分工表項目：一位審查員 → 負責單位清單（含每輪件數） */
export interface AssignmentItem {
  /** 審查員職編 */
  reviewerId: string;
  units: AssignedUnit[];
  /**
   * 不限單位（v1.51.0）：此審查員不固定單位，units 為空；
   * 任務產生時每月份生一筆 unitId: "" 的任務。未設＝有單位。
   */
  unlimitedUnits?: boolean;
  /**
   * 審查月份（v1.88.13）："yyyy/mm" 字串陣列，排序去重；
   * 一位審查員名下所有單位共用同一組月份。
   * 缺值／空陣列＝全部月份（舊資料相容，不需回填）。
   */
  reviewMonths?: string[];
}

/**
 * 分工表項目正規化（含舊格式相容）。
 * v1.8.0 舊格式 {reviewerId, unitIds: string[]} 會自動轉為件數 null 的新格式。
 */
export function normalizeAssignmentItem(raw: unknown): AssignmentItem | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const reviewerId = typeof r.reviewerId === "string" ? r.reviewerId : "";
  if (!reviewerId) return null;
  let units: AssignedUnit[] = [];
  if (Array.isArray(r.units)) {
    units = r.units
      .map((u) => {
        const o = (u ?? {}) as Record<string, unknown>;
        const unitId = typeof o.unitId === "string" ? o.unitId : "";
        if (!unitId) return null;
        const cc = o.caseCount;
        const caseCount =
          typeof cc === "number" && Number.isInteger(cc) && cc >= 1
            ? cc
            : null;
        return { unitId, caseCount };
      })
      .filter((u): u is AssignedUnit => u !== null);
  } else if (Array.isArray(r.unitIds)) {
    units = (r.unitIds as unknown[])
      .filter((u): u is string => typeof u === "string")
      .map((unitId) => ({ unitId, caseCount: null as number | null }));
  }
  // v1.51.0：不限單位旗標（只在 true 時寫入，避免舊文件被改寫形狀）
  // v1.88.13：審查月份（缺值／空陣列＝全部月份，舊資料相容）
  const reviewMonths = normalizeReviewMonths(r.reviewMonths);
  const base: AssignmentItem =
    r.unlimitedUnits === true
      ? { reviewerId, units, unlimitedUnits: true as const }
      : { reviewerId, units };
  return reviewMonths.length > 0 ? { ...base, reviewMonths } : base;
}

/** 單位／審查員設定（每支指標一份，不分年度） */
export interface IndicatorAssignment {
  indicatorId: string;
  items: AssignmentItem[];
  updatedAt: unknown;
}

/**
 * 審查月份合併（v1.88.13）：同一審查員多列／多次加入時月份取聯集；
 * 既有為空（＝全部月份，舊資料）時，新填的月份直接取代（不再是全部月份）。
 * 回傳排序去重的 "yyyy/mm" 陣列。
 */
export function mergeReviewMonths(
  prev: string[] | undefined,
  next: string[],
): string[] {
  const p = normalizeReviewMonths(prev);
  if (p.length === 0) return normalizeReviewMonths(next);
  return normalizeReviewMonths([...p, ...next]);
}

export type ReviewTaskStatus = "pending" | "done" | "locked";

/** 解鎖申請 doc id：taskId__unlock_<隨機>（一任務可多次申請，以時間區分） */
export function unlockRequestDocId(taskId: string): string {
  return `${taskId}__unlock_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * 是否應鎖定（v1.15.0）：今天已超過截止日（次月10日，吃系統參數快照的 deadline）
 * 且任務未完成 → locked。純函式可單元測試。
 */
export function shouldLockTask(
  deadline: string,
  status: ReviewTaskStatus,
  today: string = todayStr(),
): boolean {
  return status !== "done" && status !== "locked" && deadline < today;
}

/** 審查任務（由「產生排程」展開：年度 months × 分工表配對） */
export interface ReviewTask {
  indicatorId: string;
  year: number;
  month: number;
  unitId: string;
  reviewerId: string;
  /** 每輪審查件數（產生時自該年度單一 caseCount 快照；null＝未設定） */
  caseCount: number | null;
  /** 僅新產生的年度／學年度任務：同指標、單位與區間共用 N 件；舊任務及 temp 不含此欄。 */
  quotaVersion?: 1;
  quotaGroupId?: string;
  quotaCategory?: "year" | "academic";
  quotaIntervalStartYear?: number;
  quotaIntervalStartMonth?: number;
  quotaIntervalEndYear?: number;
  quotaIntervalEndMonth?: number;
  /** 新任務來源快照，用於重新產生時只重建同一排程，不波及其他類別。 */
  scheduleCategory?: "year" | "academic" | "temp";
  schedulePeriod?: string;
  /** 指標排程建立時的不可變摘要依據；舊任務缺值時由讀取端相容處理。 */
  indicatorVersionAtSchedule?: string;
  /** 第 3 期：審查表版次凍結（排程當下指標主檔的 auditFormVersion）。 */
  auditFormVersionAtSchedule?: number;
  /**
   * 第 3 期：文件版凍結（三元組的文件版）。
   * 指標尚未連結文件（第 2 期「指標與文件連結」未做），目前無來源、
   * 排程時不寫入；待指標補上「依據文件＋版次」欄位後，排程自動帶入。
   */
  documentVersionAtSchedule?: string;
  thresholdAtSchedule?: number;
  thresholdRuleAtSchedule?: ">=";
  scheduleStartYear?: number;
  scheduleStartMonth?: number;
  scheduleEndYear?: number;
  scheduleEndMonth?: number;
  /** 截止日 YYYY-MM-DD（審查月份次月＋系統參數「補審截止（次月幾日）」） */
  deadline: string;
  status: ReviewTaskStatus;
  completedAt: unknown;
  createdAt: unknown;
}

export function todayStr(): string {
  const d = new Date();
  const m = pad2(d.getMonth() + 1);
  const day = pad2(d.getDate());
  return `${d.getFullYear()}-${m}-${day}`;
}

/**
 * 截止日＝審查月份的次月第 day 日；12 月→隔年 1 月。
 * day 超過該月天數時取該月最後一日。
 */
export function deadlineFor(year: number, month: number, day: number): string {
  const { year: y, month: m } = shiftYm(year, month, 1);
  const lastDay = new Date(y, m, 0).getDate();
  const d = Math.min(Math.max(day, 1), lastDay);
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

export function isOverdue(deadline: string, status: ReviewTaskStatus): boolean {
  return status !== "done" && deadline < todayStr();
}

export function reviewerDocId(groupId: string, personId: string): string {
  return `${groupId}__${personId}`;
}

/** 審查員自動連動用的「未分類」組別代號（v1.12.0，非真實群組） */
export const UNCATEGORIZED_GROUP_ID = "__uncategorized__";

/**
 * 人員儲存時是否應自動加入審查員名單（純函式）：roles 含任一審查員身分。
 * 移除角色時，同步移除自動加入的「未分類」審查員（手動指派的不動）。
 * v1.40.5：審查員身分改以角色詮釋資料判斷（傳入 roleMeta；未傳時以舊名稱推導）。
 */
export function shouldAutoLinkReviewer(
  roles: string[],
  roleMeta?: import("./orgMeta").RoleMetaMap,
): boolean {
  return isReviewerRole(roles, roleMeta);
}

/**
 * @deprecated 改用 scheduleDocId(indicatorId, category, period)
 */
export function yearScheduleDocId(indicatorId: string, year: number): string {
  return `${indicatorId}__${year}`;
}

/**
 * 找出被 2 位以上審查員選中的單位（重複指派警示用）。
 * 回傳：單位代碼 → 選中它的審查員職編清單。
 */
export function findDuplicateUnits(
  items: AssignmentItem[],
): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const it of items) {
    for (const u of it.units) {
      const arr = map.get(u.unitId) ?? [];
      if (!arr.includes(it.reviewerId)) arr.push(it.reviewerId);
      map.set(u.unitId, arr);
    }
  }
  const dup = new Map<string, string[]>();
  for (const [u, arr] of map) {
    if (arr.length > 1) dup.set(u, arr);
  }
  return dup;
}

/**
 * v1.88.16：分工表篩選（純函式）。
 * reviewerKw：審查員關鍵字（姓名／職編，大小寫不敏感；空白＝不過濾）。
 * unitFilter：負責單位單選（""＝全部、"__unlimited__"＝不限單位、其餘為單位代號）。
 * monthFilter：審查月份單選（""＝全部月份，否則為 "yyyy/mm" 儲存制式）；
 * 缺值／空（＝全部月份）的列篩選任一月份都算符合（與任務產生語意一致）。
 * 不限單位項目只有在 unitFilter 為 "__unlimited__" 或 "" 時才出現；
 * 篩選只影響顯示，不清除已選狀態（由呼叫端維護勾選）。
 */
export const ASSIGNMENT_UNIT_FILTER_UNLIMITED = "__unlimited__";

export function filterAssignmentItems(
  items: AssignmentItem[],
  reviewerKw: string,
  unitFilter: string,
  nameOf: (reviewerId: string) => string,
  monthFilter = "",
): AssignmentItem[] {
  const kw = reviewerKw.trim().toLowerCase();
  return items.filter((it) => {
    if (kw !== "") {
      const haystack = `${it.reviewerId} ${nameOf(it.reviewerId)}`.toLowerCase();
      if (!haystack.includes(kw)) return false;
    }
    if (unitFilter !== "") {
      if (unitFilter === ASSIGNMENT_UNIT_FILTER_UNLIMITED)
        return it.unlimitedUnits === true;
      if (it.unlimitedUnits === true) return false;
      if (!it.units.some((u) => u.unitId === unitFilter)) return false;
    }
    if (monthFilter !== "") {
      // 缺值／空＝全部月份，篩選任一月份都算符合。
      const months = normalizeReviewMonths(it.reviewMonths);
      if (months.length > 0 && !months.includes(monthFilter)) return false;
    }
    return true;
  });
}

/**
 * v1.88.16：分工表三元組（審查員、單位、月份）。
 * 不限單位列的單位取 ""（與任務產生的 unitId: "" 一致）。
 */
export interface AssignmentTriple {
  reviewerId: string;
  unitId: string;
  /** "yyyy/mm"（儲存制式，補零） */
  month: string;
}

export interface DuplicateAssignmentTriple extends AssignmentTriple {
  count: number;
}

/**
 * v1.88.16：展開分工表為三元組清單（存檔重複檢測用）。
 * 指定單位列＝去重後單位 × 有效月份；不限單位列單位取 ""。
 * effectiveMonthsOf：月份缺值／空（＝全部月份）時傳入該期排程曆月；
 * 回傳 []（排程曆月未知）時缺值列不參與比對，只比對明確月份。
 */
export function expandAssignmentTriples(
  items: AssignmentItem[],
  effectiveMonthsOf: (it: AssignmentItem) => string[],
): AssignmentTriple[] {
  const out: AssignmentTriple[] = [];
  for (const it of items) {
    const explicit = normalizeReviewMonths(it.reviewMonths);
    const months =
      explicit.length > 0
        ? explicit
        : normalizeReviewMonths(effectiveMonthsOf(it));
    if (months.length === 0) continue;
    const unitIds =
      it.unlimitedUnits === true
        ? [""]
        : [...new Set(it.units.map((u) => u.unitId))];
    for (const unitId of unitIds) {
      for (const month of months) {
        out.push({ reviewerId: it.reviewerId, unitId, month });
      }
    }
  }
  return out;
}

/**
 * v1.88.16：找出重疊的三元組（同一 (審查員、單位、月份) 出現 2 次以上）。
 * 不限單位（unitId ""）與任何具體單位都不相等，不算重疊。
 * 回傳每組重疊三元組及其出現次數（依審查員／單位／月份排序）。
 */
export function findDuplicateAssignmentTriples(
  items: AssignmentItem[],
  effectiveMonthsOf: (it: AssignmentItem) => string[],
): DuplicateAssignmentTriple[] {
  const map = new Map<string, DuplicateAssignmentTriple>();
  for (const t of expandAssignmentTriples(items, effectiveMonthsOf)) {
    const key = JSON.stringify([t.reviewerId, t.unitId, t.month]);
    const prev = map.get(key);
    if (prev) prev.count += 1;
    else map.set(key, { ...t, count: 1 });
  }
  return [...map.values()]
    .filter((d) => d.count > 1)
    .sort(
      (a, b) =>
        a.reviewerId.localeCompare(b.reviewerId, "zh-Hant") ||
        a.unitId.localeCompare(b.unitId, "zh-Hant") ||
        a.month.localeCompare(b.month),
    );
}

/**
 * v1.88.16：受限時鎖定的分工列（不限單位項目涵蓋所有單位，
 * 單位排程者不得勾選／刪除；全選時自動排除）。
 */
export function isLockedAssignmentItem(
  it: AssignmentItem,
  restricted: boolean,
): boolean {
  return restricted && it.unlimitedUnits === true;
}

/**
 * @deprecated 改用 buildReviewTasksPerCalendar（經 monthToCalendarYear 換算）或 buildTasksFromSchedule
 */
export interface GenerateInput {
  indicatorId: string;
  year: number;
  months: number[];
  items: AssignmentItem[];
  /** 該年度審查件數（v1.10.1 起單一值，全單位共用；null＝未設定） */
  caseCount?: number | null;
  /** 系統參數「補審截止（次月幾日）」 */
  deadlineDay: number;
}

/**
 * 展開全年審查任務（純函式，可單元測試）。
 * @deprecated v1.16.0：跨年週期（學年度）請改用 buildTasksFromSchedule
 *（內部按曆年分組後仍呼叫本函式，reviewTasks 欄位結構不變）
 * 每（月份 × 審查員 × 單位）一筆，截止日＝次月 deadlineDay 日，
 * 件數為該年度單一值快照（未設則 null）。
 * 注意：重建時已完成（done）的任務由呼叫端保留（不得刪除或覆寫），
 * 此處只負責產生新任務；只有 pending 任務會被刪除重建。
 */
export function buildReviewTasks(
  input: GenerateInput,
): Omit<ReviewTask, "createdAt" | "completedAt">[] {
  const tasks: Omit<ReviewTask, "createdAt" | "completedAt">[] = [];
  for (const month of input.months) {
    for (const it of input.items) {
      // v1.88.13：審查月份過濾——該審查員有指定月份時，只對清單內的曆月
      // 產生任務；缺值／空陣列＝全部月份（舊資料相容）。
      const months = normalizeReviewMonths(it.reviewMonths);
      if (
        months.length > 0 &&
        !months.includes(`${input.year}/${pad2(month)}`)
      ) {
        continue;
      }
      // v1.51.0：不限單位項目每月份生一筆 unitId: "" 的任務（不固定單位）
      if (it.unlimitedUnits === true) {
        tasks.push({
          indicatorId: input.indicatorId,
          year: input.year,
          month,
          unitId: "",
          reviewerId: it.reviewerId,
          caseCount: input.caseCount ?? null,
          deadline: deadlineFor(input.year, month, input.deadlineDay),
          status: "pending",
        });
        continue;
      }
      for (const u of it.units) {
        tasks.push({
          indicatorId: input.indicatorId,
          year: input.year,
          month,
          unitId: u.unitId,
          reviewerId: it.reviewerId,
          caseCount: input.caseCount ?? null,
          deadline: deadlineFor(input.year, month, input.deadlineDay),
          status: "pending",
        });
      }
    }
  }
  return tasks;
}

/* =====================================================================
 * v1.16.0：三類別排程（年度／學年度／臨時）
 * ===================================================================== */

/** 排程類別（與 cycle.ts 的 CycleCategory 同一聯集） */
export type ScheduleCategory = CycleCategory;

/**
 * 指標排程（v1.16.0，新集合 indicatorSchedules；一列＝一支指標＋一個類別）。
 * doc id：scheduleDocId(indicatorId, category, period)
 */
export interface IndicatorSchedule {
  indicatorId: string;
  category: ScheduleCategory;
  /** 週期鍵：年度＝西元年字串（如 "2026"）；學年度＝民國學年字串（如 "115"）；臨時＝建立時間戳字串 */
  period: string;
  /** 顯示標籤：「2026年度」／「115學年度」／「臨時」 */
  periodLabel: string;
  /** 審查起始月份（1–12，可複選） */
  months: number[];
  /**
   * 明確曆年月清單（v1.88.19，僅臨時排程）："yyyy/mm" 排序後清單。
   * 臨時排程的月份選項為 13 個月（該年度／學年度 12 個月＋結束後下一個
   * 月），可能跨曆年，單一 refYear 無法表達，故以此欄為準；舊排程
   * 無此欄時退回 months＋refYear 的舊行為。
   */
  calendarMonths?: string[];
  /** 審查頻次：一年幾次（v1.18；null＝未設定／舊資料） */
  frequency: ReviewFrequency | null;
  /** 審查區間：每次審查連續涵蓋幾個月（v1.18；null＝未設定／舊資料） */
  intervalMonths: ReviewInterval | null;
  /** 關聯年份（臨時排程用，v1.18；null＝未設定） */
  refYear: number | null;
  /** 週期排程每個單位每區間的審查件數 N（設定值對所有單位相同；null＝未設定） */
  caseCount: number | null;
  /** 受審單位 id 清單（各組複選／全選） */
  unitIds: string[];
  /**
   * 不限單位（v1.51.0）：不固定單位、沒有單位限制；unitIds 為空，
   * 任務／紀錄的 unitId 存 ""、顯示為 NA。舊排程無此欄＝false。
   */
  unlimitedUnits: boolean;
  notes: string;
  /** 自審（護理長為自己單位審查） */
  selfReview: boolean;
  /** 最後編輯人員職編 */
  updatedBy: string;
  /** 最後編輯人員姓名（快照） */
  updatedByName: string;
  updatedAt: unknown;
}

/** 排程文件 id：`{indicatorId}__{category}__{period}` */
export function scheduleDocId(
  indicatorId: string,
  category: ScheduleCategory,
  period: string,
): string {
  return `${indicatorId}__${category}__${period}`;
}

/** 防禦性解析類別（只接受 year／academic／temp） */
export function parseScheduleCategory(raw: unknown): ScheduleCategory | null {
  return raw === "year" || raw === "academic" || raw === "temp" ? raw : null;
}

/** 防禦性解析月份陣列（只接受 1–12 整數，排序去重） */
export function parseScheduleMonths(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const set = new Set<number>();
  for (const m of raw) {
    if (typeof m === "number" && Number.isInteger(m) && m >= 1 && m <= 12) {
      set.add(m);
    }
  }
  return [...set].sort((a, b) => a - b);
}

/**
 * 防禦性解析排程文件（純函式，可單元測試）。
 * indicatorId／category／period 任一缺失 → null。
 */
export function parseIndicatorSchedule(raw: unknown): IndicatorSchedule | null {
  const d = (raw ?? {}) as Record<string, unknown>;
  const indicatorId = typeof d.indicatorId === "string" ? d.indicatorId : "";
  const category = parseScheduleCategory(d.category);
  const period = typeof d.period === "string" ? d.period : "";
  if (!indicatorId || !category || !period) return null;
  const unitIds = Array.isArray(d.unitIds)
    ? (d.unitIds as unknown[]).filter((u): u is string => typeof u === "string")
    : [];
  return {
    indicatorId,
    category,
    period,
    periodLabel:
      typeof d.periodLabel === "string" && d.periodLabel
        ? d.periodLabel
        : periodLabel(category, period),
    months: parseScheduleMonths(d.months),
    // v1.88.19：臨時排程明確曆年月（有值才帶，舊排程無此欄）
    ...(normalizeReviewMonths(d.calendarMonths).length > 0
      ? { calendarMonths: normalizeReviewMonths(d.calendarMonths) }
      : {}),
    frequency: parseFrequency(d.frequency),
    intervalMonths: parseIntervalMonths(d.intervalMonths),
    refYear:
      typeof d.refYear === "number" && Number.isInteger(d.refYear)
        ? d.refYear
        : null,
    caseCount: parseCaseCount(d.caseCount),
    unitIds,
    unlimitedUnits: d.unlimitedUnits === true,
    notes: typeof d.notes === "string" ? d.notes : "",
    selfReview: d.selfReview === true,
    updatedBy: typeof d.updatedBy === "string" ? d.updatedBy : "",
    updatedByName: typeof d.updatedByName === "string" ? d.updatedByName : "",
    updatedAt: d.updatedAt,
  };
}

/**
 * 舊集合 indicatorYearSchedules（docId `{indicatorId}__{year}`）→
 * 新 IndicatorSchedule 相容物件（category:'year', period:String(year)）。
 * 純函式，可單元測試。
 */
export function legacyYearScheduleToIndicatorSchedule(
  raw: unknown,
): IndicatorSchedule | null {
  const d = (raw ?? {}) as Record<string, unknown>;
  const indicatorId = typeof d.indicatorId === "string" ? d.indicatorId : "";
  const year = typeof d.year === "number" ? d.year : 0;
  if (!indicatorId || !year) return null;
  const period = String(year);
  return {
    indicatorId,
    category: "year",
    period,
    periodLabel: periodLabel("year", period),
    months: parseScheduleMonths(d.months),
    frequency: null,
    intervalMonths: null,
    refYear: null,
    caseCount: parseCaseCount(d.caseCount),
    unitIds: [],
    unlimitedUnits: false,
    notes: typeof d.notes === "string" ? d.notes : "",
    selfReview: false,
    updatedBy: "",
    updatedByName: "",
    updatedAt: d.updatedAt,
  };
}

/** 排程稽核：fire-and-forget，不擋主流程 */
export function auditSchedule(
  db: any,
  actor: { id: string; name: string },
  action: string,
  sched: IndicatorSchedule,
  detail = "",
): void {
  logAudit(db, {
    actor: actor.id,
    actorName: actor.name,
    action,
    targetType: "schedule",
    targetId: scheduleDocId(sched.indicatorId, sched.category, sched.period),
    detail:
      detail ||
      `${sched.indicatorId}・${sched.periodLabel}・${categoryLabel(sched.category)}`,
  });
}

/**
 * 列出全部排程：讀新集合 indicatorSchedules；
 * 舊集合 indicatorYearSchedules 只在新集合完全無資料時才讀取 fallback
 *（v1.28 階段 6 B5：現況每次雙集合並讀；遷移已於 v1.21 完成）。
 * 注意：新集合已有任何資料時，舊集合殘留的排程不再併入。
 */
export async function listSchedules(db: any): Promise<IndicatorSchedule[]> {
  const newSnap = await getDocs(collection(db, "indicatorSchedules"));
  const byId = new Map<string, IndicatorSchedule>();
  newSnap.docs.forEach((d) => {
    const s = parseIndicatorSchedule(d.data());
    if (s) byId.set(scheduleDocId(s.indicatorId, s.category, s.period), s);
  });
  if (newSnap.empty) {
    const oldSnap = await getDocs(collection(db, "indicatorYearSchedules"));
    oldSnap.docs.forEach((d) => {
      const s = legacyYearScheduleToIndicatorSchedule(d.data());
      if (!s) return;
      const id = scheduleDocId(s.indicatorId, s.category, s.period);
      if (!byId.has(id)) byId.set(id, s); // 新集合優先，舊資料只補缺
    });
  }
  return [...byId.values()].sort((a, b) =>
    a.indicatorId.localeCompare(b.indicatorId, "zh-Hant") ||
    a.category.localeCompare(b.category) ||
    a.period.localeCompare(b.period, undefined, { numeric: true }),
  );
}

/**
 * 讀取單一排程；category:'year' 時若新集合無資料，
 * 回退讀舊集合 indicatorYearSchedules（docId `{indicatorId}__{year}`）。
 */
export async function getSchedule(
  db: any,
  indicatorId: string,
  category: ScheduleCategory,
  period: string,
): Promise<IndicatorSchedule | null> {
  const snap = await getDoc(
    doc(db, "indicatorSchedules", scheduleDocId(indicatorId, category, period)),
  );
  if (snap.exists()) return parseIndicatorSchedule(snap.data());
  if (category === "year") {
    const legacy = await getDoc(
      doc(db, "indicatorYearSchedules", yearScheduleDocId(indicatorId, Number(period))),
    );
    if (legacy.exists()) {
      return legacyYearScheduleToIndicatorSchedule(legacy.data());
    }
  }
  return null;
}

/**
 * 儲存排程（setDoc merge，寫 updatedBy／updatedByName／updatedAt）。
 * 依文件是否存在自動判別「建立排程」或「修訂排程」，稽核 fire-and-forget。
 */
export async function saveSchedule(
  db: any,
  sched: IndicatorSchedule,
  actor: { id: string; name: string },
): Promise<void> {
  const ref = doc(
    db,
    "indicatorSchedules",
    scheduleDocId(sched.indicatorId, sched.category, sched.period),
  );
  const existed = (await getDoc(ref)).exists();
  await setDoc(
    ref,
    {
      indicatorId: sched.indicatorId,
      category: sched.category,
      period: sched.period,
      periodLabel: periodLabel(sched.category, sched.period),
      months: parseScheduleMonths(sched.months),
      // v1.88.19：臨時排程明確曆年月（有值才存）
      ...(sched.category === "temp" &&
      normalizeReviewMonths(sched.calendarMonths).length > 0
        ? { calendarMonths: normalizeReviewMonths(sched.calendarMonths) }
        : {}),
      frequency: parseFrequency(sched.frequency),
      intervalMonths: parseIntervalMonths(sched.intervalMonths),
      refYear:
        typeof sched.refYear === "number" && Number.isInteger(sched.refYear)
          ? sched.refYear
          : null,
      caseCount: parseCaseCount(sched.caseCount),
      unitIds: sched.unitIds.filter((u) => typeof u === "string"),
      unlimitedUnits: sched.unlimitedUnits === true,
      notes: sched.notes ?? "",
      selfReview: sched.selfReview === true,
      updatedBy: actor.id,
      updatedByName: actor.name,
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );
  auditSchedule(db, actor, existed ? "修訂排程" : "建立排程", sched);
}

/**
 * 刪除排程（audit「刪除排程」；已產生的任務不受影響）。
 */
export async function deleteSchedule(
  db: any,
  indicatorId: string,
  category: ScheduleCategory,
  period: string,
  actor: { id: string; name: string },
): Promise<void> {
  await deleteDoc(
    doc(db, "indicatorSchedules", scheduleDocId(indicatorId, category, period)),
  );
  auditSchedule(
    db,
    actor,
    "刪除排程",
    {
      indicatorId,
      category,
      period,
      periodLabel: periodLabel(category, period),
      months: [],
      frequency: null,
      intervalMonths: null,
      refYear: null,
      caseCount: null,
      unitIds: [],
      unlimitedUnits: false,
      notes: "",
      selfReview: false,
      updatedBy: actor.id,
      updatedByName: actor.name,
      updatedAt: null,
    },
  );
}

/**
 * 前一期週期鍵（純函式）：year／academic 取 period−1；temp 回 null。
 */
export function previousPeriodKey(
  category: ScheduleCategory,
  period: string,
): string | null {
  if (category === "temp") return null;
  const p = parseInt(period, 10);
  return Number.isFinite(p) ? String(p - 1) : null;
}

/** 前一期排程（複製前一期用；無資料或 temp 回 null） */
export async function previousPeriodSchedule(
  db: any,
  indicatorId: string,
  category: ScheduleCategory,
  period: string,
): Promise<IndicatorSchedule | null> {
  const prev = previousPeriodKey(category, period);
  if (prev == null) return null;
  return getSchedule(db, indicatorId, category, prev);
}

function addCalMonths(
  y: number,
  m: number,
  n: number,
): { year: number; month: number } {
  const total = y * 12 + (m - 1) + n;
  return { year: Math.floor(total / 12), month: (total % 12) + 1 };
}

/**
 * 排程 → 全部審查曆年月（v1.23）。
 * 年度／學年度＋頻次：每個起始月起連續 len 個月（len＝有效區間月數），可跨年；
 * 臨時／無頻次區間：回傳原月份。依曆年月排序、去重。
 */
export function scheduleReviewCalendarMonths(sched: {
  category: ScheduleCategory;
  period: string;
  months: number[];
  frequency: ReviewFrequency | null;
  intervalMonths: ReviewInterval | null;
  calendarMonths?: string[];
}): { year: number; month: number }[] {
  // v1.88.19：臨時排程有明確曆年月時直接採用（13 個月可能跨曆年，
  // months＋單一 refYear 無法表達；舊排程無此欄時走舊路徑）。
  if (sched.category === "temp") {
    const explicit = normalizeReviewMonths(sched.calendarMonths);
    if (explicit.length > 0) {
      const out = new Map<string, { year: number; month: number }>();
      for (const ym of explicit) {
        const m = ym.match(/^(\d{4})\/(\d{2})$/);
        if (!m) continue;
        out.set(ym, { year: Number(m[1]), month: Number(m[2]) });
      }
      return [...out.values()].sort((a, b) => a.year - b.year || a.month - b.month);
    }
  }
  const starts = parseScheduleMonths(sched.months);
  const len =
    sched.category === "temp"
      ? null
      : resolveIntervalMonths(sched.frequency, sched.intervalMonths);
  const out = new Map<string, { year: number; month: number }>();
  for (const m of starts) {
    const y = monthToCalendarYear(sched.category, sched.period, m);
    const count = len ?? 1;
    for (let i = 0; i < count; i++) {
      const ym = addCalMonths(y, m, i);
      out.set(`${ym.year}-${ym.month}`, ym);
    }
  }
  return [...out.values()].sort((a, b) => a.year - b.year || a.month - b.month);
}

/** 建立任務時才動態載入 builder，避免 dashboard 首屏包含排程寫入邏輯。 */
export async function buildTasksFromSchedule(
  db: any,
  sched: IndicatorSchedule,
  assignments: IndicatorAssignment,
  actor: { id: string; name: string },
  deadlineDay = 10,
): Promise<number> {
  const { buildTasksFromSchedule: build } = await import("./scheduleTaskBuilder");
  return build(db, sched, assignments, actor, deadlineDay);
}

/** 穩定的週期配額組 ID：同指標／單位／排程輪次共用，刻意不含 reviewerId。 */
export function periodicQuotaGroupId(input: {
  indicatorId: string;
  unitId: string;
  category: "year" | "academic";
  period: string;
  start: { year: number; month: number };
}): string {
  return [
    "quota-v1",
    input.indicatorId,
    input.category,
    input.period,
    `${input.start.year}-${pad2(input.start.month)}`,
    input.unitId,
  ]
    .map(encodeURIComponent)
    .join("|");
}

/** 週期共用配額：每個 group 的每個名額固定對應一個 document。 */
export function periodicQuotaSlotDocId(quotaGroupId: string, slot: number): string {
  return `${quotaGroupId}__slot__${slot}`;
}

/** createTempSchedule 輸入（加審／自審） */
export interface TempScheduleInput {
  indicatorId: string;
  /** 受審單位 id 清單 */
  unitIds: string[];
  /** 審查月份（1–12） */
  months: number[];
  /**
   * 明確曆年月（v1.88.19，臨時排程 13 個月用）："yyyy/mm" 清單。
   * 提供時以此為準產生任務（可跨曆年）；months 欄仍同步寫入月份
   * 數字（供舊版顯示／重複偵測退回用）。
   */
  calendarMonths?: string[];
  caseCount: number | null;
  /** 負責審查員職編清單（每位審查員負責全部 unitIds；items 提供時忽略） */
  reviewerIds: string[];
  /**
   * 分工表項目：審查員→負責單位配對（v1.18 加審；
   * 提供且非空時優先使用，不再用 reviewerIds×unitIds 交叉）。
   */
  items?: AssignmentItem[];
  /** 關聯年份（v1.18 加審；顯示／查閱用） */
  refYear?: number;
  /**
   * 目標曆年（v1.60.0 未達閾值挑選用）：指定時 period 時間戳的年份
   * 取此值（任務曆年跟著走），refYear 亦同步為此值；未指定時沿用舊
   * 行為（period＝建立當下時間戳，任務曆年＝建立當年）。
   */
  yearOverride?: number;
  /** true＝自審（護理長為自己單位），false＝加審 */
  selfReview: boolean;
  notes?: string;
  actor: { id: string; name: string };
  deadlineDay?: number;
}

/**
 * 建立臨時排程（加審／自審）：period 用建立時間戳字串；
 * 建排程後直接產生任務。audit：「加審」或「自審排程」。
 */
export async function createTempSchedule(
  db: any,
  input: TempScheduleInput,
): Promise<{ scheduleId: string; taskCount: number }> {
  const unitIds = (input.unitIds ?? []).filter((u) => typeof u === "string");
  const reviewerIds = (input.reviewerIds ?? []).filter(
    (r) => typeof r === "string" && r,
  );
  // 分工表：items 優先；否則每位審查員負責全部受審單位
  //（件數透傳 null；件數以排程單一值為準）
  const items: AssignmentItem[] =
    input.items && input.items.length > 0
      ? input.items.map((it) => ({
          reviewerId: it.reviewerId,
          // v1.51.0：不限單位旗標透傳（units 為空）；NA 加審必須走 items 分支
          ...(it.unlimitedUnits === true
            ? { unlimitedUnits: true as const }
            : {}),
          // v1.88.13：審查月份透傳（加審任務產生時同樣按月份過濾）
          ...(normalizeReviewMonths(it.reviewMonths).length > 0
            ? { reviewMonths: normalizeReviewMonths(it.reviewMonths) }
            : {}),
          units: it.units
            .filter((u) => typeof u.unitId === "string" && u.unitId)
            .map((u) => ({
              unitId: u.unitId,
              caseCount: null as number | null,
            })),
        }))
      : reviewerIds.map((reviewerId) => ({
          reviewerId,
          units: unitIds.map((unitId) => ({
            unitId,
            caseCount: null as number | null,
          })),
        }));
  const allUnitIds = [
    ...new Set(items.flatMap((it) => it.units.map((u) => u.unitId))),
  ];
  // v1.60.0：未達閾值挑選可指定目標曆年。temp 的任務曆年由 period
  // 時間戳的年份決定（monthToCalendarYear 的 temp 分支），故以當下
  // 時間換年產生 period，毫秒精度不變、唯一性與 Date.now() 相同。
  const periodMs = (() => {
    if (
      typeof input.yearOverride === "number" &&
      Number.isInteger(input.yearOverride)
    ) {
      const d = new Date();
      d.setFullYear(input.yearOverride);
      return d.getTime();
    }
    return Date.now();
  })();
  const sched: IndicatorSchedule = {
    indicatorId: input.indicatorId,
    category: "temp",
    period: String(periodMs),
    periodLabel: "臨時",
    // v1.88.19：有明確曆年月時 months 寫月份數字（去重排序）供舊版顯示，
    // 曆年以 calendarMonths 為準。
    months: (() => {
      const cal = normalizeReviewMonths(input.calendarMonths);
      if (cal.length > 0) {
        return [
          ...new Set(cal.map((ym) => Number(ym.slice(5, 7)))),
        ].sort((a, b) => a - b);
      }
      return parseScheduleMonths(input.months);
    })(),
    ...(normalizeReviewMonths(input.calendarMonths).length > 0
      ? { calendarMonths: normalizeReviewMonths(input.calendarMonths) }
      : {}),
    frequency: null,
    intervalMonths: null,
    refYear:
      typeof input.yearOverride === "number" &&
      Number.isInteger(input.yearOverride)
        ? input.yearOverride
        : typeof input.refYear === "number" &&
            Number.isInteger(input.refYear)
          ? input.refYear
          : null,
    caseCount: parseCaseCount(input.caseCount),
    unitIds: allUnitIds.length > 0 ? allUnitIds : unitIds,
    unlimitedUnits: items.some((it) => it.unlimitedUnits === true),
    notes: input.notes ?? "",
    selfReview: input.selfReview === true,
    updatedBy: input.actor.id,
    updatedByName: input.actor.name,
    updatedAt: serverTimestamp(),
  };
  await saveSchedule(db, sched, input.actor);
  const taskCount = await buildTasksFromSchedule(
    db,
    sched,
    { indicatorId: input.indicatorId, items, updatedAt: null },
    input.actor,
    input.deadlineDay ?? 10,
  );
  auditSchedule(
    db,
    input.actor,
    sched.selfReview ? "自審排程" : "加審",
    sched,
    `${input.indicatorId}・${sched.unlimitedUnits ? "不限單位" : `${sched.unitIds.length} 單位`}・${items.length} 位審查員・${taskCount} 筆任務`,
  );
  return {
    scheduleId: scheduleDocId(sched.indicatorId, sched.category, sched.period),
    taskCount,
  };
}

/* ================= v1.60.0：刪除排程連帶任務、重複加審偵測 ================= */

/** 任務是否屬於該排程（純函式）：以任務的 scheduleCategory／schedulePeriod 標記判定；未標記的舊任務不歸屬，不誤刪。 */
export function isTaskOfSchedule(
  task: {
    scheduleCategory?: unknown;
    schedulePeriod?: unknown;
  },
  sched: { category: ScheduleCategory; period: string },
): boolean {
  return (
    task.scheduleCategory === sched.category &&
    String(task.schedulePeriod ?? "") === sched.period
  );
}

/**
 * 刪除排程＋其未完成任務（v1.60.0）。
 * - 排程文件刪除（沿用 deleteSchedule，稽核「刪除排程」）。
 * - 只刪標記屬於該排程（scheduleCategory／schedulePeriod 相符）且
 *   status 非 done 的任務；已完成任務與已提交的審查紀錄（reviewRecords）
 *   一律保留；未標記的舊任務因無法歸屬而不刪。
 * - 另寫稽核「刪除排程任務」，附刪除／保留筆數。
 */
export async function deleteScheduleWithTasks(
  db: any,
  indicatorId: string,
  category: ScheduleCategory,
  period: string,
  actor: { id: string; name: string },
): Promise<{
  deletedTasks: number;
  keptDoneTasks: number;
  scheduleFound: boolean;
}> {
  const sched = await getSchedule(db, indicatorId, category, period);
  let deletedTasks = 0;
  let keptDoneTasks = 0;
  if (sched) {
    const snap = await getDocs(
      query(
        collection(db, "reviewTasks"),
        where("indicatorId", "==", indicatorId),
      ),
    );
    const BATCH_LIMIT = 400;
    let batch = writeBatch(db);
    let ops = 0;
    const commits: Promise<void>[] = [];
    const flush = () => {
      if (ops > 0) {
        commits.push(batch.commit());
        batch = writeBatch(db);
        ops = 0;
      }
    };
    snap.docs.forEach((d) => {
      const data = d.data() as Record<string, unknown>;
      if (!isTaskOfSchedule(data, sched)) return;
      if (data.status === "done") {
        keptDoneTasks += 1;
        return;
      }
      batch.delete(d.ref);
      ops += 1;
      deletedTasks += 1;
      if (ops >= BATCH_LIMIT) flush();
    });
    flush();
    await Promise.all(commits);
  }
  await deleteSchedule(db, indicatorId, category, period, actor);
  if (sched) {
    auditSchedule(
      db,
      actor,
      "刪除排程任務",
      sched,
      `${indicatorId}・${periodLabel(category, period)}：刪除 ${deletedTasks} 筆未完成任務（已完成 ${keptDoneTasks} 筆保留）`,
    );
  }
  return { deletedTasks, keptDoneTasks, scheduleFound: sched != null };
}

/** 近期重複加審比對用的臨時排程最小欄位 */
export interface TempScheduleLike {
  category: ScheduleCategory;
  period: string;
  months: number[];
  /** v1.88.19：明確曆年月（有值時重複比對以此為準） */
  calendarMonths?: string[];
  unitIds: string[];
  unlimitedUnits: boolean;
  selfReview: boolean;
}

/**
 * 近期重複加審偵測（v1.60.0，純函式）。
 * 同指標、同一類臨時排程（加審／自審分開比）、相同排序月份、
 * 相同單位集合（含不限單位）且建立時間在 windowMs 內（預設 10 分鐘）
 * → 回傳該筆排程，否則 null。
 * 只擋短時間內的重複建立；正常第二次加審（不同月份／單位／隔天以上）
 * 不受影響。period 非時間戳的舊臨時排程不參與比對。
 */
export function findDuplicateTempSchedule(
  temps: TempScheduleLike[],
  input: {
    months: number[];
    /** v1.88.19：明確曆年月（有值時以此比對，可跨曆年） */
    calendarMonths?: string[];
    unitIds: string[];
    unlimitedUnits: boolean;
    selfReview: boolean;
  },
  nowMs: number,
  windowMs = 10 * 60 * 1000,
): TempScheduleLike | null {
  // v1.88.19：任一方有明確曆年月就比曆年月，否則退回月份數字比對。
  const inputCal = normalizeReviewMonths(input.calendarMonths);
  const monthsKey = [...input.months].sort((a, b) => a - b).join(",");
  const calKey = inputCal.join(",");
  const unitsKey = input.unlimitedUnits
    ? "NA"
    : [...input.unitIds].sort().join(",");
  for (const t of temps) {
    if (t.category !== "temp" || t.selfReview !== input.selfReview) continue;
    const tMs = Number(t.period);
    if (!Number.isFinite(tMs) || tMs <= 0) continue;
    if (nowMs - tMs > windowMs || tMs > nowMs + 60 * 1000) continue;
    const tCal = normalizeReviewMonths(t.calendarMonths);
    if (inputCal.length > 0 || tCal.length > 0) {
      if (tCal.join(",") !== calKey) continue;
    } else if (
      [...t.months].sort((a, b) => a - b).join(",") !== monthsKey
    ) {
      continue;
    }
    const tUnits = t.unlimitedUnits
      ? "NA"
      : [...t.unitIds].sort().join(",");
    if (tUnits !== unitsKey) continue;
    return t;
  }
  return null;
}
