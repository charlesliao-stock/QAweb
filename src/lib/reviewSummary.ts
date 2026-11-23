/**
 * 已結束區間的預存摘要（v1.64.0）。純函式，可在 node 單元測試。
 *
 * 設計：一份摘要＝指標×排程區間，內含「單位×月份」格（cells）。每格只存可相加
 * 的計數（人次、達標人次、各分組／逐題的達標與有效人次、逐題是／否／不適用），
 * 因此結果分析不論選哪個期間欄（單月、季、累計）都能把格子相加後，沿用
 * analysisRates 同一口徑重算，不必讀逐筆紀錄。
 *
 * 口徑一致性：
 * - 逐筆達標＝isPassing(rate, thresholdAtSchedule)。無排程快照的紀錄（匯入）
 *   其達標與否取決於「當下指標閾值」，無法預存；摘要記 noSnapshotCount 與
 *   thresholdUsed，讀取端以 isSummaryUsable 判斷，不符就退回讀原始紀錄。
 * - 單位層達標一律在讀取時以「當前指標閾值」由相加後的計數重判（與
 *   unitPassRate／unitScoringBreakdownRows 相同）。
 */
import {
  columnThresholdOf,
  isPassing,
  isUnitPassing,
  revieweeGroupOf,
  round1,
  scoringSections,
  type AnalysisRecord,
  type PassRate,
  type ScoringBreakdownRow,
} from "./analysisRates";
import type { AuditQuestion } from "./indicators";

export const SUMMARY_SCHEMA_VERSION = 2;

/** 封存格內某一分類的計數（可相加）：分開計分／分開統計用。 */
export interface SummaryBreakdownCount {
  /** 可計分人次（排除「否／無病人使用」） */
  total: number;
  /** 達閾值人次（紀錄 rate ≥ 排程快照閾值） */
  pass: number;
  /** 總審查件數（含「否／無病人使用」） */
  reviewed: number;
}

export interface SummarySectionCount {
  label: string;
  /** 該分組（或單題）rate 達標的人次（每人先算分組 rate 再判 ≥ 閾值） */
  pass: number;
  /** 該分組有適用題（是＋否>0）的人次 */
  applicable: number;
  /** 無分組逐題列：該題答「是」的人次 */
  hit: number;
}

export interface SummaryQuestionCount {
  questionId: string;
  itemText: string;
  yes: number;
  no: number;
  notApplicable: number;
}

export interface SummaryCell {
  unitId: string;
  year: number;
  month: number;
  /** 可計分人次（排除「否／無病人使用」的紀錄） */
  total: number;
  pass: number;
  /**
   * 總審查件數（含「否／無病人使用」；新模板 2026-11-22）。
   * 缺值＝舊摘要，以 total 計。
   */
  reviewedTotal?: number;
  /** 該格紀錄的排程快照閾值（眾數；全無快照為 null）— 曲線圖逐月畫閾值線用 */
  threshold: number | null;
  /** 該格各快照閾值的人次（同欄多格相加後取眾數，與逐筆算法一致） */
  thresholdVotes: { value: number; count: number }[];
  /** 該格紀錄涉及的指標版本（核對用） */
  indicatorVersions: string[];
  sections: Record<string, SummarySectionCount>;
  questionsByVersion: {
    indicatorVersion: string;
    questionOptions: SummaryQuestionCount[];
  }[];
  /**
   * 分開計分／分開統計拆分（schema v2）：每格按受審者類別與審查項目
   * 分別計數；缺值＝舊版（v1）摘要，無拆分，需重新封存。
   * 鍵：受審者＝類別名稱；審查項目＝項目名稱，未填者為 "__empty__"。
   */
  separate?: {
    reviewee: Record<string, SummaryBreakdownCount>;
    auditItem: Record<string, SummaryBreakdownCount>;
  };
}

export type SummaryStatus = "valid" | "pending_review";

export interface ReviewSummary {
  indicatorId: string;
  scheduleCategory: string;
  schedulePeriod: string;
  start: { year: number; month: number };
  end: { year: number; month: number };
  schemaVersion: number;
  status: SummaryStatus;
  thresholdUsed: number;
  noSnapshotCount: number;
  recordCount: number;
  hasGroups: boolean;
  /**
   * 封存當時的分類清單（schema v2）：受審者類別（護理師＋非護理師選項）
   * 與審查項目選項。日後指標新增分組／類別／項目時，舊摘要的清單與
   * 現行不符，即須重新封存（見 isSummaryBreakdownStale）。
   */
  separateKeys?: {
    reviewee: string[];
    auditItems: string[];
  };
  cells: SummaryCell[];
}

export function summaryDocId(
  indicatorId: string,
  category: string,
  period: string,
  start: { year: number; month: number },
): string {
  return `${indicatorId}__${category}__${period}__${start.year}-${start.month}`;
}

/** 摘要可否取代原始紀錄：口徑版本一致、無「依當下閾值」的紀錄或閾值未變 */
export function isSummaryUsable(
  s: Pick<ReviewSummary, "schemaVersion" | "noSnapshotCount" | "thresholdUsed">,
  currentThreshold: number,
): boolean {
  return (
    s.schemaVersion === SUMMARY_SCHEMA_VERSION &&
    (s.noSnapshotCount === 0 || s.thresholdUsed === currentThreshold)
  );
}

/** 摘要已過期：口徑版本相同，但含「依當下閾值」的紀錄，且指標閾值已與封存時不同。
 *  過期摘要仍可顯示（數字為封存當時口徑），畫面須提示重新封存。 */
export function isSummaryStale(
  s: Pick<ReviewSummary, "schemaVersion" | "noSnapshotCount" | "thresholdUsed">,
  currentThreshold: number,
): boolean {
  return (
    s.schemaVersion === SUMMARY_SCHEMA_VERSION &&
    s.noSnapshotCount > 0 &&
    s.thresholdUsed !== currentThreshold
  );
}

/**
 * 摘要分類已過期（需重新封存）：舊版 schema（v1，無分類拆分），或
 * 封存當時的分類清單與現行指標設定不符（日後新增題目分組／受審者類別／
 * 審查項目時，舊摘要沒有新分類的拆分）。現行無分類需求（兩清單皆空）
 * 時不算過期。
 */
export function isSummaryBreakdownStale(
  s: Pick<ReviewSummary, "schemaVersion" | "separateKeys">,
  expected: { reviewee: string[]; auditItems: string[] },
): boolean {
  const wantReviewee = [...expected.reviewee];
  const wantItems = [...expected.auditItems];
  if (wantReviewee.length === 0 && wantItems.length === 0) return false;
  if (s.schemaVersion !== SUMMARY_SCHEMA_VERSION) return true;
  const stored = s.separateKeys;
  if (!stored) return true;
  const same = (a: string[], b: string[]) =>
    a.length === b.length && a.every((x) => b.includes(x));
  return !same(stored.reviewee ?? [], wantReviewee) || !same(stored.auditItems ?? [], wantItems);
}

/** 由指標設定推出封存當時的分類清單（受審者＋審查項目）。 */
export function separateKeysFromIndicator(ind: {
  includeNonNurseReviewee?: boolean;
  nonNurseRevieweeOptions?: string[];
  useAuditItem?: boolean;
  auditItems?: string[];
}): { reviewee: string[]; auditItems: string[] } {
  return {
    reviewee:
      ind.includeNonNurseReviewee === true
        ? ["護理師", ...(ind.nonNurseRevieweeOptions ?? []).map((x) => x.trim()).filter((x) => x !== "" && x !== "護理師")]
        : [],
    auditItems:
      ind.useAuditItem === true
        ? (ind.auditItems ?? []).map((x) => x.trim()).filter(Boolean)
        : [],
  };
}

type Counts = { yes: number; no: number };
function countsOf(record: AnalysisRecord, ids: Set<string>): Counts {
  let yes = 0;
  let no = 0;
  for (const a of record.answers) {
    if (!ids.has(a.questionId) || a.excluded) continue;
    if (a.optionLabel === "是") yes += 1;
    else if (a.optionLabel === "否") no += 1;
  }
  return { yes, no };
}
function rateOf(c: Counts): number | null {
  return c.yes + c.no > 0 ? round1((c.yes / (c.yes + c.no)) * 100) : null;
}

export function buildReviewSummary(opts: {
  indicatorId: string;
  scheduleCategory: string;
  schedulePeriod: string;
  start: { year: number; month: number };
  end: { year: number; month: number };
  records: AnalysisRecord[];
  questions: AuditQuestion[];
  threshold: number;
  /** 封存當時的分類清單（未傳時由紀錄現有的類別／項目推導）。 */
  separateKeys?: { reviewee: string[]; auditItems: string[] };
}): ReviewSummary {
  const { records, questions, threshold } = opts;
  const hasGroups = questions.some((q) => Boolean(q.groupId));
  const known = new Set(questions.map((q) => q.id));
  const sections = scoringSections(questions);
  const cells = new Map<string, SummaryCell>();
  let noSnapshotCount = 0;
  const thr = (r: AnalysisRecord) =>
    typeof r.thresholdAtSchedule === "number" ? r.thresholdAtSchedule : threshold;
  const derivedReviewee = new Set<string>();
  const derivedItems = new Set<string>();

  for (const r of records) {
    if (typeof r.thresholdAtSchedule !== "number") noSnapshotCount += 1;
    const ck = `${r.unitId}|${r.year}-${r.month}`;
    let cell = cells.get(ck);
    if (!cell) {
      cell = {
        unitId: r.unitId,
        year: r.year,
        month: r.month,
        total: 0,
        pass: 0,
        reviewedTotal: 0,
        threshold: null,
        thresholdVotes: [],
        indicatorVersions: [],
        sections: {},
        questionsByVersion: [],
      };
      cells.set(ck, cell);
    }
    // 新模板 2026-11-22：「否／無病人使用」算已審查件數（reviewedTotal），
    // 不計入可計分人次（total）與達標人次（pass）。
    cell.reviewedTotal = (cell.reviewedTotal ?? 0) + 1;
    // 分開計分／分開統計拆分（schema v2）：受審者類別與審查項目分別計數；
    // 「否」紀錄只計 reviewed，不計 total／pass。
    const bumpSeparate = (
      map: Record<string, SummaryBreakdownCount>,
      key: string,
      scored: boolean,
      passing: boolean,
    ) => {
      const c = (map[key] ??= { total: 0, pass: 0, reviewed: 0 });
      c.reviewed += 1;
      if (scored) {
        c.total += 1;
        if (passing) c.pass += 1;
      }
    };
    if (!cell.separate) cell.separate = { reviewee: {}, auditItem: {} };
    const revieweeKey = revieweeGroupOf(r);
    const auditItemKey = (r.auditItem ?? "").trim() || "__empty__";
    derivedReviewee.add(revieweeKey);
    if (auditItemKey !== "__empty__") derivedItems.add(auditItemKey);
    const passingNow = r.reviewable !== false && isPassing(r.rate, thr(r));
    bumpSeparate(cell.separate.reviewee, revieweeKey, r.reviewable !== false, passingNow);
    bumpSeparate(cell.separate.auditItem, auditItemKey, r.reviewable !== false, passingNow);
    if (r.reviewable === false) continue;
    cell.total += 1;
    if (typeof r.thresholdAtSchedule === "number") {
      const tv = cell.thresholdVotes.find((x) => x.value === r.thresholdAtSchedule);
      if (tv) tv.count += 1;
      else cell.thresholdVotes.push({ value: r.thresholdAtSchedule, count: 1 });
    }
    if (r.indicatorVersion && !cell.indicatorVersions.includes(r.indicatorVersion))
      cell.indicatorVersions.push(r.indicatorVersion);
    if (isPassing(r.rate, thr(r))) cell.pass += 1;

    const bump = (key: string, label: string, rate: number | null, hasApplicable: boolean, hit: boolean) => {
      const sc = (cell!.sections[key] ??= { label, pass: 0, applicable: 0, hit: 0 });
      if (hasApplicable) sc.applicable += 1;
      if (isPassing(rate, thr(r))) sc.pass += 1;
      if (hit) sc.hit += 1;
    };
    const hitOf = (ids: Set<string>) =>
      r.answers.some((a) => ids.has(a.questionId) && !a.excluded && a.optionLabel === "是");
    for (const sec of sections) {
      const c = countsOf(r, sec.ids);
      bump(sec.key, sec.label, rateOf(c), c.yes + c.no > 0, hasGroups ? false : hitOf(sec.ids));
    }
    if (hasGroups) {
      const hist = new Set<string>();
      for (const a of r.answers) if (!known.has(a.questionId)) hist.add(a.questionId);
      if (hist.size > 0) {
        const c = countsOf(r, hist);
        bump("historical-questions", "其他／歷史題目", rateOf(c), c.yes + c.no > 0, false);
      }
    } else {
      const seen = new Set<string>();
      for (const a of r.answers) {
        if (known.has(a.questionId)) continue;
        const key = `${a.questionId}::${a.itemText}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const ids = new Set([a.questionId]);
        const c = countsOf(r, ids);
        bump(`historical-${key}`, `歷史題目：${a.itemText || "未命名項目"}`, rateOf(c), c.yes + c.no > 0, hitOf(ids));
      }
    }

    // 逐題錯誤統計（同 questionErrorRows：同題只計最後一個答案）
    const version = r.indicatorVersion || "版本未記錄";
    let vb = cell.questionsByVersion.find((v) => v.indicatorVersion === version);
    if (!vb) {
      vb = { indicatorVersion: version, questionOptions: [] };
      cell.questionsByVersion.push(vb);
    }
    const latest = new Map<string, (typeof r.answers)[number]>();
    for (const a of r.answers) if (a.questionId) latest.set(a.questionId, a);
    for (const a of latest.values()) {
      const text = (a.itemText || "（題目文字未保存）").trim().replace(/\s+/g, " ");
      let q = vb.questionOptions.find((x) => x.itemText === text);
      if (!q) {
        q = { questionId: a.questionId, itemText: text, yes: 0, no: 0, notApplicable: 0 };
        vb.questionOptions.push(q);
      }
      if (a.optionLabel === "是") q.yes += 1;
      else if (a.optionLabel === "否") q.no += 1;
      else if (a.optionLabel === "不適用") q.notApplicable += 1;
    }
  }

  for (const cell of cells.values()) {
    cell.threshold = columnThresholdOf(
      records.filter(
        (r) => r.unitId === cell.unitId && r.year === cell.year && r.month === cell.month,
      ),
      0,
    );
    cell.indicatorVersions.sort();
  }

  return {
    indicatorId: opts.indicatorId,
    scheduleCategory: opts.scheduleCategory,
    schedulePeriod: opts.schedulePeriod,
    start: opts.start,
    end: opts.end,
    schemaVersion: SUMMARY_SCHEMA_VERSION,
    status: "valid",
    thresholdUsed: threshold,
    noSnapshotCount,
    recordCount: records.length,
    hasGroups,
    separateKeys: opts.separateKeys ?? {
      reviewee: [...derivedReviewee],
      auditItems: [...derivedItems],
    },
    cells: [...cells.values()].sort(
      (a, b) => a.year - b.year || a.month - b.month || a.unitId.localeCompare(b.unitId),
    ),
  };
}

/* ---------------- 讀取端：由格子重算（與 analysisRates 同口徑） ---------------- */

export interface MonthRef {
  year: number;
  month: number;
}
export function cellsInMonths(cells: SummaryCell[], months: MonthRef[]): SummaryCell[] {
  const keys = new Set(months.map((m) => `${m.year}-${m.month}`));
  return cells.filter((c) => keys.has(`${c.year}-${c.month}`));
}

/** 曲線圖用：期間欄閾值（格閾值眾數，以人次加權；無則 fallback；≤0 回 null） */
export function columnThresholdFromCells(cells: SummaryCell[], fallback: number): number | null {
  const votes = new Map<number, number>();
  for (const c of cells)
    for (const tv of c.thresholdVotes) votes.set(tv.value, (votes.get(tv.value) ?? 0) + tv.count);
  let best: number | null = null;
  let bv = 0;
  for (const [t, v] of votes)
    if (v > bv || (v === bv && best != null && t > best)) {
      best = t;
      bv = v;
    }
  const t = best ?? fallback;
  return t > 0 ? t : null;
}

function pooledByUnit(cells: SummaryCell[]): Map<string, SummaryCell[]> {
  const m = new Map<string, SummaryCell[]>();
  for (const c of cells) {
    const arr = m.get(c.unitId);
    if (arr) arr.push(c);
    else m.set(c.unitId, [c]);
  }
  return m;
}

/** 人次率（同 passRateOf） */
export function passRateFromCells(cells: SummaryCell[]): PassRate {
  const total = cells.reduce((n, c) => n + c.total, 0);
  const pass = cells.reduce((n, c) => n + c.pass, 0);
  const reviewed = cells.reduce((n, c) => n + (c.reviewedTotal ?? c.total), 0);
  return {
    pass,
    total,
    rate: total > 0 ? round1((pass / total) * 100) : null,
    ...(reviewed > 0 && total === 0 ? { notCounted: true as const } : {}),
  };
}

/** 單位率（同 unitPassRate；單一期間欄） */
export function unitPassRateFromCells(cells: SummaryCell[], threshold: number): PassRate {
  let pass = 0;
  let total = 0;
  let reviewedOnlyUnits = 0;
  for (const cs of pooledByUnit(cells).values()) {
    const scored = cs.reduce((n, c) => n + c.total, 0);
    if (scored === 0) {
      if (cs.reduce((n, c) => n + (c.reviewedTotal ?? c.total), 0) > 0)
        reviewedOnlyUnits += 1;
      continue;
    }
    total += 1;
    if (isUnitPassing(passRateFromCells(cs).rate, threshold)) pass += 1;
  }
  return {
    pass,
    total,
    rate: total > 0 ? round1((pass / total) * 100) : null,
    ...(total === 0 && reviewedOnlyUnits > 0
      ? { notCounted: true as const }
      : {}),
  };
}

/** unit-period 彙總（同 unitPeriodPassRate） */
export function unitPeriodPassRateFromCells(
  cells: SummaryCell[],
  columns: { months: MonthRef[] }[],
  threshold: number,
): PassRate {
  let pass = 0;
  let total = 0;
  for (const col of columns) {
    const r = unitPassRateFromCells(cellsInMonths(cells, col.months), threshold);
    pass += r.pass;
    total += r.total;
  }
  const reviewed = cells.reduce((n, c) => n + (c.reviewedTotal ?? c.total), 0);
  return {
    pass,
    total,
    rate: total > 0 ? round1((pass / total) * 100) : null,
    ...(reviewed > 0 && total === 0 ? { notCounted: true as const } : {}),
  };
}

function sectionRowsOrder(
  cells: SummaryCell[],
  questions: AuditQuestion[],
): { key: string; label: string }[] {
  const out = scoringSections(questions).map((s) => ({ key: s.key, label: s.label }));
  const knownKeys = new Set(out.map((s) => s.key));
  const hist = new Map<string, string>();
  for (const c of cells)
    for (const [k, v] of Object.entries(c.sections))
      if (!knownKeys.has(k) && !hist.has(k)) hist.set(k, v.label);
  for (const [key, label] of hist) out.push({ key, label });
  return out;
}

/** 封存格內某一分類的人次率（同 passRateOf；key＝類別／項目名稱，"__empty__"＝未填，"all"＝全部＝各鍵加總）。 */
export function passRateFromCellsForBreakdown(
  cells: SummaryCell[],
  kind: "reviewee" | "auditItem",
  key: string,
): PassRate {
  let total = 0;
  let pass = 0;
  let reviewed = 0;
  const add = (b: SummaryBreakdownCount | undefined) => {
    if (!b) return;
    total += b.total;
    pass += b.pass;
    reviewed += b.reviewed;
  };
  for (const c of cells) {
    const map = c.separate?.[kind];
    if (!map) continue;
    if (key === "all") {
      for (const b of Object.values(map)) add(b);
    } else {
      add(map[key]);
    }
  }
  return {
    pass,
    total,
    rate: total > 0 ? round1((pass / total) * 100) : null,
    ...(reviewed > 0 && total === 0 ? { notCounted: true as const } : {}),
  };
}

/** 封存格內某一分類的單位率（同 unitPassRate；單一期間欄；"all"＝總率）。 */
export function unitPassRateFromCellsForBreakdown(
  cells: SummaryCell[],
  threshold: number,
  kind: "reviewee" | "auditItem",
  key: string,
): PassRate {
  if (key === "all") return unitPassRateFromCells(cells, threshold);
  let pass = 0;
  let total = 0;
  let reviewedOnlyUnits = 0;
  for (const cs of pooledByUnit(cells).values()) {
    const pr = passRateFromCellsForBreakdown(cs, kind, key);
    if (pr.total === 0) {
      if (pr.notCounted) reviewedOnlyUnits += 1;
      continue;
    }
    total += 1;
    if (isUnitPassing(pr.rate, threshold)) pass += 1;
  }
  return {
    pass,
    total,
    rate: total > 0 ? round1((pass / total) * 100) : null,
    ...(total === 0 && reviewedOnlyUnits > 0
      ? { notCounted: true as const }
      : {}),
  };
}

/** 封存格內某一分類的 unit-period 彙總（同 unitPeriodPassRate；"all"＝總率）。 */
export function unitPeriodPassRateFromCellsForBreakdown(
  cells: SummaryCell[],
  columns: { months: MonthRef[] }[],
  threshold: number,
  kind: "reviewee" | "auditItem",
  key: string,
): PassRate {
  if (key === "all") return unitPeriodPassRateFromCells(cells, columns, threshold);
  let pass = 0;
  let total = 0;
  for (const col of columns) {
    const r = unitPassRateFromCellsForBreakdown(cellsInMonths(cells, col.months), threshold, kind, key);
    pass += r.pass;
    total += r.total;
  }
  const reviewed = cells.reduce(
    (n, c) => n + (c.separate?.[kind]?.[key]?.reviewed ?? 0),
    0,
  );
  return {
    pass,
    total,
    rate: total > 0 ? round1((pass / total) * 100) : null,
    ...(reviewed > 0 && total === 0 ? { notCounted: true as const } : {}),
  };
}

function separateRowsFromCellsPerson(
  cells: SummaryCell[],
  opts: import("./analysisRates").SeparateBreakdownOptions,
): ScoringBreakdownRow[] {
  if (!opts.revieweeSeparate) return [];
  const groups = ["護理師", ...(opts.revieweeOptions ?? []).map((x) => x.trim()).filter((x) => x !== "" && x !== "護理師")];
  const seen = new Set<string>();
  const keys: string[] = [];
  for (const g of groups) {
    if (seen.has(g)) continue;
    seen.add(g);
    keys.push(g);
  }
  for (const c of cells)
    for (const k of Object.keys(c.separate?.reviewee ?? {}))
      if (!seen.has(k)) {
        seen.add(k);
        keys.push(k);
      }
  return keys.map((group) => {
    const pr = passRateFromCellsForBreakdown(cells, "reviewee", group);
    return {
      key: `reviewee-${group}`,
      label: `受審者：${group}`,
      yes: pr.pass,
      valid: pr.total,
      rate: pr.rate,
      isTotal: false,
      ...(pr.notCounted ? { notCounted: true as const } : {}),
    };
  });
}

function separateRowsFromCellsUnit(
  cells: SummaryCell[],
  columns: { months: MonthRef[] }[],
  threshold: number,
  opts: import("./analysisRates").SeparateBreakdownOptions,
): ScoringBreakdownRow[] {
  if (!opts.revieweeSeparate) return [];
  const groups = ["護理師", ...(opts.revieweeOptions ?? []).map((x) => x.trim()).filter((x) => x !== "" && x !== "護理師")];
  const seen = new Set<string>();
  const keys: string[] = [];
  for (const g of groups) {
    if (seen.has(g)) continue;
    seen.add(g);
    keys.push(g);
  }
  for (const c of cells)
    for (const k of Object.keys(c.separate?.reviewee ?? {}))
      if (!seen.has(k)) {
        seen.add(k);
        keys.push(k);
      }
  return keys.map((group) => {
    const pr = unitPeriodPassRateFromCellsForBreakdown(cells, columns, threshold, "reviewee", group);
    return {
      key: `reviewee-${group}`,
      label: `受審者：${group}`,
      yes: pr.pass,
      valid: pr.total,
      rate: pr.rate,
      isTotal: false,
      ...(pr.notCounted ? { notCounted: true as const } : {}),
    };
  });
}

/** 人次模式分組／逐題（同 personScoringBreakdownRows） */
export function personScoringRowsFromCells(
  cells: SummaryCell[],
  questions: AuditQuestion[],
  separate?: import("./analysisRates").SeparateBreakdownOptions,
): ScoringBreakdownRow[] {
  const total = passRateFromCells(cells);
  const hasGroups = questions.some((q) => Boolean(q.groupId));
  const rows: ScoringBreakdownRow[] = [
    { key: "indicator-total", label: "", yes: total.pass, valid: total.total, rate: total.rate, isTotal: true, ...(total.notCounted ? { notCounted: true as const } : {}) },
  ];
  for (const sec of sectionRowsOrder(cells, questions)) {
    let yes = 0;
    for (const c of cells) {
      const s = c.sections[sec.key];
      if (s) yes += hasGroups ? s.pass : s.hit;
    }
    rows.push({
      key: sec.key,
      label: sec.label,
      yes,
      valid: total.total,
      rate: total.total > 0 ? round1((yes / total.total) * 100) : null,
      isTotal: false,
    });
  }
  if (separate) rows.push(...separateRowsFromCellsPerson(cells, separate));
  return rows;
}

/** 單位模式分組／逐題（同 unitScoringBreakdownRows） */
export function unitScoringRowsFromCells(
  cells: SummaryCell[],
  questions: AuditQuestion[],
  columns: { months: MonthRef[] }[],
  threshold: number,
  separate?: import("./analysisRates").SeparateBreakdownOptions,
): ScoringBreakdownRow[] {
  const total = unitPeriodPassRateFromCells(cells, columns, threshold);
  const rows: ScoringBreakdownRow[] = [
    { key: "indicator-total", label: "", yes: total.pass, valid: total.total, rate: total.rate, isTotal: true, ...(total.notCounted ? { notCounted: true as const } : {}) },
  ];
  // 單位模式只列題庫現有分組（與原函式一致：不含歷史分組）
  for (const sec of scoringSections(questions)) {
    let pass = 0;
    let valid = 0;
    for (const col of columns) {
      for (const cs of pooledByUnit(cellsInMonths(cells, col.months)).values()) {
        // 單位正確率＝全部人次中達標比例；該分組全部「不適用」的人次（total − applicable）視為答對
        let persons = 0;
        let p = 0;
        for (const c of cs) {
          const s = c.sections[sec.key];
          if (!s) continue;
          persons += c.total;
          p += s.pass + (c.total - s.applicable);
        }
        if (persons === 0) continue;
        valid += 1;
        if (isUnitPassing(round1((p / persons) * 100), threshold)) pass += 1;
      }
    }
    rows.push({
      key: sec.key,
      label: sec.label,
      yes: pass,
      valid,
      rate: valid > 0 ? round1((pass / valid) * 100) : null,
      isTotal: false,
    });
  }
  if (separate) rows.push(...separateRowsFromCellsUnit(cells, columns, threshold, separate));
  return rows;
}

/** 供 questionErrorRowsFromSummaries 使用 */
export function questionSummariesFromCells(cells: SummaryCell[]) {
  const byVersion = new Map<string, Map<string, SummaryQuestionCount>>();
  for (const c of cells)
    for (const vb of c.questionsByVersion) {
      const m = byVersion.get(vb.indicatorVersion) ?? new Map<string, SummaryQuestionCount>();
      byVersion.set(vb.indicatorVersion, m);
      for (const q of vb.questionOptions) {
        const t = m.get(q.itemText);
        if (t) {
          t.yes += q.yes;
          t.no += q.no;
          t.notApplicable += q.notApplicable;
        } else m.set(q.itemText, { ...q });
      }
    }
  return [...byVersion].map(([indicatorVersion, m]) => ({
    indicatorVersion,
    questionOptions: [...m.values()],
  }));
}
