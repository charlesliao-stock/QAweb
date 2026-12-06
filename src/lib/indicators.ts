/** 指標資料模型（需求規格書 v2.1＋2026-11-03 新規格） */

import type { DocumentNote } from "./documents";

export const TEN_STEP_TITLES = [
  "負責單位",
  "照護範圍",
  "照護面",
  "標準依據",
  "閾值",
  "資料收集",
  "評值",
  "採取行動",
  "評估活動之有效性",
  "溝通",
] as const;

export type OptionSet = "yes-no-na" | "yes-no";

/** 審核表模板版本（2026-11-22 新模板）：2。舊文件無此欄位＝舊模板。 */
export const AUDIT_FORM_VERSION = 2;

/** 受審者含非護理師時的預設選項（手動輸入新增；不含「其他」） */
export const DEFAULT_NON_NURSE_REVIEWEE_OPTIONS: string[] = [
  "家屬",
  "清潔人員",
];

/** 選項集顯示名稱（審核表題目編輯用下拉；作答仍存「是／否」） */
export const OPTION_SET_LABELS: Record<OptionSet, string> = {
  "yes-no": "正確/不正確",
  "yes-no-na": "正確/不正確/不適用",
};

/** 選項集對應的作答選項文字（依序，即 radio 順序） */
export function optionLabelsOf(set: OptionSet): string[] {
  return set === "yes-no" ? ["是", "否"] : ["是", "否", "不適用"];
}

/** 題目分組（由「啟用題目分組」開關控制；不是每一份指標都有） */
export interface QuestionGroup {
  id: string;
  name: string;
  order: number;
}

export interface AuditQuestion {
  id: string;
  /** 指標項目（必填） */
  itemText: string;
  /** 選項集（v1.17 起：每題二選一，不再自由編輯選項文字＋分數） */
  optionSet: OptionSet;
  /** 審核指引（多行） */
  guidance: string;
  /** 常見錯誤（可複選；不納入指標分數） */
  commonErrors: string[];
  /** 所屬題目分組 id；null＝未分組（扁平） */
  groupId: string | null;
  /** 分組名稱（冗餘儲存，讀取容錯） */
  groupName: string;
  /** 全域排序 */
  order: number;
}

/** 題目 id／分組 id 產生器（前端暫用，存檔時一併寫入） */
export function newQid(): string {
  return `q${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/** 新題目預設選項集：是／否（v1.22；舊資料缺值仍由 asOptionSet 視為是／否／不適用） */
export function defaultOptionSet(): OptionSet {
  return "yes-no";
}

export function emptyAuditQuestion(
  groupId: string | null,
  groupName: string,
): AuditQuestion {
  return {
    id: newQid(),
    itemText: "",
    optionSet: defaultOptionSet(),
    guidance: "",
    commonErrors: [],
    groupId,
    groupName,
    order: 0,
  };
}

/* ================= 審核表分組純函式（v1.22；供編輯器與測試共用） ================= */

/**
 * 新增分組：只產生一個新分組。未分組題目只是「無分組題目」的虛擬顯示區，
 * 不是真正的 QuestionGroup，不得在此產生額外的未分組群組。
 */
export function createQuestionGroup(existing: QuestionGroup[]): QuestionGroup {
  return {
    id: newQid(),
    name: `分組 ${existing.length + 1}`,
    order: existing.length,
  };
}

/** 分組改名：同步更新分組表與其下題目的 groupName */
export function renameQuestionGroupInList(
  groups: QuestionGroup[],
  questions: AuditQuestion[],
  id: string,
  name: string,
): { questionGroups: QuestionGroup[]; questions: AuditQuestion[] } {
  return {
    questionGroups: groups.map((g) => (g.id === id ? { ...g, name } : g)),
    questions: questions.map((q) =>
      q.groupId === id ? { ...q, groupName: name } : q,
    ),
  };
}

/** 題目在所屬區段（同分組或未分組）內上／下移 */
export function moveQuestionInList(
  questions: AuditQuestion[],
  id: string,
  dir: -1 | 1,
): AuditQuestion[] {
  const qs = [...questions];
  const idx = qs.findIndex((q) => q.id === id);
  if (idx < 0) return qs;
  const gid = qs[idx].groupId;
  const sectionIdx: number[] = [];
  qs.forEach((q, i) => {
    if ((q.groupId ?? null) === (gid ?? null)) sectionIdx.push(i);
  });
  const pos = sectionIdx.indexOf(idx);
  const swap = pos + dir;
  if (swap < 0 || swap >= sectionIdx.length) return qs;
  const j = sectionIdx[swap];
  [qs[idx], qs[j]] = [qs[j], qs[idx]];
  return qs;
}

/** 題目跨分組移動（目標含 null＝未分組；移入目標分組尾端） */
export function moveQuestionToGroupInList(
  questions: AuditQuestion[],
  groups: QuestionGroup[],
  id: string,
  targetGroupId: string | null,
): AuditQuestion[] {
  const q = questions.find((x) => x.id === id);
  if (!q) return questions;
  const rest = questions.filter((x) => x.id !== id);
  const gname = targetGroupId
    ? (groups.find((g) => g.id === targetGroupId)?.name ?? "")
    : "";
  return [...rest, { ...q, groupId: targetGroupId, groupName: gname }];
}

/**
 * 刪除分組：其下題目移回未分組（groupId／groupName 清空，題目本身不刪除），
 * 其餘分組重排 order。
 */
export function removeQuestionGroupFromList(
  groups: QuestionGroup[],
  questions: AuditQuestion[],
  id: string,
): { questionGroups: QuestionGroup[]; questions: AuditQuestion[] } {
  return {
    questionGroups: groups
      .filter((g) => g.id !== id)
      .map((g, i) => ({ ...g, order: i })),
    questions: questions.map((q) =>
      q.groupId === id ? { ...q, groupId: null, groupName: "" } : q,
    ),
  };
}

/* ================= 審查畫面分組區段純函式（v1.24；供審查執行頁與檢視共用） ================= */

/** 審查畫面的一個分組方框：一個組別一段；未分組題目自成一段、不掛組別名稱 */
export interface QuestionSection {
  /** 分組 id；null＝未分組 */
  groupId: string | null;
  /** 分組名稱；未分組為 "" */
  groupName: string;
  questions: AuditQuestion[];
}

/**
 * 依題目順序切分分組區段（v1.24）：
 * - 同一分組的題目合併為一段（以首次出現順序排列）
 * - 未分組題目合併為一段（不掛組別名稱）
 * - showGroups=false 時全部題目為一段、不顯示分組
 */
export function groupQuestionsIntoSections(
  questions: AuditQuestion[],
  showGroups: boolean,
): QuestionSection[] {
  if (questions.length === 0) return [];
  if (!showGroups) {
    return [{ groupId: null, groupName: "", questions: [...questions] }];
  }
  const sections: QuestionSection[] = [];
  const byKey = new Map<string, QuestionSection>();
  for (const q of questions) {
    const key = q.groupId ?? "";
    let sec = byKey.get(key);
    if (!sec) {
      sec = {
        groupId: q.groupId ?? null,
        groupName: q.groupId ? q.groupName || "未命名分組" : "",
        questions: [],
      };
      byKey.set(key, sec);
      sections.push(sec);
    }
    sec.questions.push(q);
  }
  return sections;
}

/* ================= 啟用前置條件純函式（v1.22；供儲存後啟用提示共用） ================= */

/** 基本資料六欄輸入（啟用前置條件之一） */
export interface BasicCompleteInput {
  groupId: string;
  code: string;
  name: string;
  basicThreshold: number | "";
  owners: string[];
}

/** 基本資料六欄是否皆有效 */
export function isBasicCompleteFor(
  b: BasicCompleteInput,
  isCreate: boolean,
): boolean {
  if (!b.groupId) return false;
  if (isCreate && !b.code.trim()) return false;
  if (!b.name.trim()) return false;
  if (validateBasicThreshold(b.basicThreshold) !== "") return false;
  if (b.owners.length === 0) return false;
  return true;
}

/** 審核表是否至少一題（有題目文字） */
export function hasAuditQuestionFor(questions: AuditQuestion[]): boolean {
  return questions.some((q) => q.itemText.trim() !== "");
}

/** 是否符合啟用條件：基本資料六欄全填有效＋審核表至少一題 */
export function meetsEnableConditions(
  b: BasicCompleteInput,
  questions: AuditQuestion[],
  isCreate: boolean,
): boolean {
  return isBasicCompleteFor(b, isCreate) && hasAuditQuestionFor(questions);
}

export interface SubIndicator {
  name: string;
  numerator: string;
  denominator: string;
}

export interface NamedThreshold {
  name: string;
  value: number;
}

/**
 * 閾值與步驟四「指標」一一對應：多退少補（保留既有值）。
 * 步驟四增刪指標時呼叫此函式，讓步驟五的閾值列數同步。
 * 補齊的新列 value 為 NaN（表單顯示為空）；存檔前驗證會確保皆為 0～100 的數字。
 */
export function alignThresholds(
  thresholds: NamedThreshold[],
  count: number,
): NamedThreshold[] {
  const list = thresholds.slice(0, count);
  while (list.length < count) list.push({ name: "", value: NaN });
  return list;
}

export function emptySubIndicator(): SubIndicator {
  return { name: "", numerator: "", denominator: "" };
}

export function emptyThreshold(): NamedThreshold {
  return { name: "", value: NaN };
}

/**
 * 10 steps 是否有任何實質內容（固定格式的空列不算）：
 * 步驟 1-3、4 標準依據、6-10 任一非空，或任一子指標名稱／分子／
 * 分母非空、任一閾值為有限數字。
 */
export function hasTenStepsContent(steps: TenSteps): boolean {
  if (
    steps.step1.trim() ||
    steps.step2.trim() ||
    steps.step3.trim() ||
    steps.step4.basis.trim() ||
    steps.step6.caseCount.trim() ||
    steps.step6.auditors.trim() ||
    steps.step6.auditDate.trim() ||
    steps.step6.auditMethod.trim() ||
    steps.step7.trim() ||
    steps.step8.trim() ||
    steps.step9.trim() ||
    steps.step10.trim()
  )
    return true;
  return steps.step4.subIndicators.some((sub, i) => {
    const th = steps.step5.thresholds[i]?.value;
    return (
      sub.name.trim() !== "" ||
      sub.numerator.trim() !== "" ||
      sub.denominator.trim() !== "" ||
      (typeof th === "number" && Number.isFinite(th))
    );
  });
}

/**
 * 剔除全空的子指標組（名稱／分子／分母／閾值皆未填）：資料層只存
 * 有效的子指標，顯示層再用 ensureTenStepsDefaultRows 補齊空列。
 */
export function stripEmptySubIndicatorPairs(steps: TenSteps): TenSteps {
  const pairs = steps.step4.subIndicators.map((sub, i) => ({
    sub,
    th: steps.step5.thresholds[i],
  }));
  const kept = pairs.filter(({ sub, th }) => {
    const thValue = th?.value;
    return (
      sub.name.trim() !== "" ||
      sub.numerator.trim() !== "" ||
      sub.denominator.trim() !== "" ||
      (typeof thValue === "number" && Number.isFinite(thValue))
    );
  });
  return {
    ...steps,
    step4: {
      ...steps.step4,
      subIndicators: kept.map(({ sub }) => ({ ...sub })),
    },
    step5: {
      thresholds: kept.map(({ th }) =>
        th ? { ...th } : { name: "", value: NaN },
      ),
    },
  };
}

/**
 * 固定格式：顯示層至少保留 4-1、4-2 兩列子指標與對應的閾值列
 * （空列）。資料層的空組先剔除再補齊，3 個以上子指標不受影響。
 */
export function ensureTenStepsDefaultRows(steps: TenSteps): TenSteps {
  const cleaned = stripEmptySubIndicatorPairs(steps);
  const subs = [...cleaned.step4.subIndicators];
  while (subs.length < 2) subs.push(emptySubIndicator());
  const thresholds = alignThresholds(cleaned.step5.thresholds, subs.length);
  return {
    ...cleaned,
    step4: { ...cleaned.step4, subIndicators: subs },
    step5: { thresholds },
  };
}

export interface TenSteps {
  step1: string;
  step2: string;
  step3: string;
  step4: { basis: string; subIndicators: SubIndicator[] };
  step5: { thresholds: NamedThreshold[] };
  step6: {
    caseCount: string;
    auditors: string;
    auditDate: string;
    auditMethod: string;
  };
  step7: string;
  step8: string;
  step9: string;
  step10: string;
}

export function emptyTenSteps(): TenSteps {
  return {
    step1: "",
    step2: "",
    step3: "",
    // 固定格式：預設直接保留 4-1、4-2 兩列空子指標與對應的閾值列
    step4: { basis: "", subIndicators: [emptySubIndicator(), emptySubIndicator()] },
    step5: { thresholds: [emptyThreshold(), emptyThreshold()] },
    step6: { caseCount: "", auditors: "", auditDate: "", auditMethod: "" },
    step7: "",
    step8: "",
    step9: "",
    step10: "",
  };
}

function asString(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function asSubIndicators(v: unknown): SubIndicator[] {
  if (!Array.isArray(v)) return [];
  return v.map((s) => {
    const r = (s ?? {}) as Record<string, unknown>;
    return {
      name: asString(r.name),
      numerator: asString(r.numerator),
      denominator: asString(r.denominator),
    };
  });
}

function asThresholds(v: unknown): NamedThreshold[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((t) => {
      const r = (t ?? {}) as Record<string, unknown>;
      const num = Number(r.value);
      return {
        name: asString(r.name),
        value: Number.isFinite(num) ? num : 0,
      };
    })
    .filter((t) => t.name !== "" || t.value !== 0);
}

/**
 * 正規化 tenSteps：支援新結構；舊資料（title-keyed steps 物件或頂層 threshold 數字）
 * 盡量對應轉換，缺失欄位給預設空值。
 */
export function normalizeTenSteps(raw: unknown, legacy?: unknown): TenSteps {
  const base = emptyTenSteps();
  if (raw && typeof raw === "object") {
    const r = raw as Record<string, unknown>;
    base.step1 = asString(r.step1);
    base.step2 = asString(r.step2);
    base.step3 = asString(r.step3);
    if (r.step4 && typeof r.step4 === "object") {
      const s4 = r.step4 as Record<string, unknown>;
      base.step4 = {
        basis: asString(s4.basis),
        subIndicators: asSubIndicators(s4.subIndicators),
      };
    }
    if (r.step5 && typeof r.step5 === "object") {
      const s5 = r.step5 as Record<string, unknown>;
      const th = asThresholds(s5.thresholds);
      base.step5 = { thresholds: th.length > 0 ? th : base.step5.thresholds };
    }
    if (r.step6 && typeof r.step6 === "object") {
      const s6 = r.step6 as Record<string, unknown>;
      base.step6 = {
        caseCount: asString(s6.caseCount),
        auditors: asString(s6.auditors),
        auditDate: asString(s6.auditDate),
        auditMethod: asString(s6.auditMethod),
      };
    }
    base.step7 = asString(r.step7);
    base.step8 = asString(r.step8);
    base.step9 = asString(r.step9);
    base.step10 = asString(r.step10);
    return stripEmptySubIndicatorPairs(base);
  }
  // 舊格式：steps 為 {標題: 內容} 物件
  if (legacy && typeof legacy === "object") {
    const l = legacy as Record<string, unknown>;
    base.step1 = asString(l["負責單位"]);
    base.step2 = asString(l["照護範圍"]);
    base.step3 = asString(l["照護面"]);
    base.step4 = { basis: asString(l["標準依據"]), subIndicators: [] };
    base.step7 = asString(l["評值"]);
    base.step8 = asString(l["採取行動"]);
    base.step9 = asString(l["評估活動之有效性"]);
    base.step10 = asString(l["溝通"]);
  }
  return stripEmptySubIndicatorPairs(base);
}

/** 第一筆為主閾值（v1.17 起僅作 fallback；達標判定改吃基本資料閾值） */
export function primaryThreshold(
  ind: { tenSteps?: unknown } | null | undefined,
): number {
  const ts = normalizeTenSteps(ind?.tenSteps);
  const v = ts.step5.thresholds[0]?.value;
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/**
 * 達標判定用閾值（v1.17）：基本資料閾值優先；
 * 缺值（舊資料未填）時 fallback 主閾值。
 */
export function effectiveThreshold(
  ind: { basicThreshold?: unknown; tenSteps?: unknown } | null | undefined,
): number {
  const b = (ind as Record<string, unknown> | null | undefined)?.basicThreshold;
  if (typeof b === "number" && Number.isFinite(b)) return b;
  return primaryThreshold(ind);
}

/** 指標清單列（搜尋／排序／閾值顯示共用） */
export interface IndicatorListRow {
  /** Firestore 文件 ID（v1.21：`${groupId}__${code}` 複合 ID） */
  id: string;
  /** 指標編號（組別內唯一；顯示層只顯示此值） */
  code: string;
  name: string;
  groupId: string;
  status: string;
  version: string;
  mainThreshold: number;
  /** 基本資料閾值；null＝未填 */
  basicThreshold: number | null;
  /** 子類（v1.89.27：沿用文件 DOCUMENT_SUBCATEGORIES["護理指標"]＝結構類／過程類／結果類；舊指標留空）。 */
  subCategory?: string;
  /** 制定日期（YYYY-MM-DD；舊指標留空）。 */
  createdDate?: string;
  /** 修訂日期（YYYY-MM-DD；舊指標留空）。 */
  lastRevisionDate?: string;
  /** 審閱日期（YYYY-MM-DD；舊指標留空）。 */
  lastReviewDate?: string;
  /** 負責人職編陣列。 */
  owners?: string[];
  /** 多筆文字備註（同文件 DocumentNote 形狀；舊指標留空陣列）。 */
  notes?: IndicatorNote[];
}

/**
 * 指標文件 ID（v1.21.0）：`${groupId}__${code}`，組別＋編號唯一。
 * 不同組別可使用相同編號；顯示層仍只顯示 code。
 */
export function indicatorDocId(groupId: string, code: string): string {
  return `${groupId.trim()}__${code.trim()}`;
}

/** 解析複合文件 ID；非複合格式回傳 null（舊測試資料或手動建立的文件） */
export function parseIndicatorDocId(
  id: string,
): { groupId: string; code: string } | null {
  const i = id.indexOf("__");
  if (i <= 0 || i >= id.length - 2) return null;
  return { groupId: id.slice(0, i), code: id.slice(i + 2) };
}

/**
 * 去除內部識別前綴（v1.88.7：顯示層共用，全站不再顯示 `__` 之前的前綴）。
 * `TW4MOYmeUb1oFctiO5ZN__3-0002` → `3-0002`；無 `__` 前綴、或 `__` 在開頭／
 * 末尾（無有效後綴）時原樣回傳。只改顯示，不動資料庫存的值。
 */
export function stripInternalIdPrefix(value: string): string {
  const i = value.indexOf("__");
  if (i <= 0 || i >= value.length - 2) return value;
  return value.slice(i + 2);
}

/** 由文件 ID 取顯示用編號：複合 ID 取 code；舊格式回傳原 ID */
export function indicatorCodeOf(id: string): string {
  return stripInternalIdPrefix(id);
}

/**
 * 清單「閾值」欄顯示值：基本資料閾值優先；
 * 為空則 fallback 主閾值（僅顯示，不寫回）。
 */
export function displayThreshold(
  basicThreshold: number | null | undefined,
  mainThreshold: number,
): number {
  return typeof basicThreshold === "number" ? basicThreshold : mainThreshold;
}

export function indicatorDisplayThreshold(row: IndicatorListRow): number {
  return displayThreshold(row.basicThreshold, row.mainThreshold);
}

/** 指標清單搜尋過濾：範圍＝指標編號＋指標名稱 */
export function filterIndicators<T extends { code: string; name: string }>(
  rows: T[],
  keyword: string,
): T[] {
  const kw = keyword.trim().toLowerCase();
  if (!kw) return rows;
  return rows.filter(
    (r) =>
      r.code.toLowerCase().includes(kw) || r.name.toLowerCase().includes(kw),
  );
}

/** 指標清單可排序欄位（v1.17：移除版本欄；v1.89.27：加子類／三日期） */
export type IndicatorSortKey =
  | "code"
  | "name"
  | "group"
  | "threshold"
  | "status"
  | "subCategory"
  | "createdDate"
  | "lastRevisionDate"
  | "lastReviewDate";

export function indicatorSortValue(
  row: IndicatorListRow,
  key: IndicatorSortKey,
  groupName: string,
): string | number {
  switch (key) {
    case "code":
      return row.code;
    case "name":
      return row.name;
    case "group":
      return groupName;
    case "threshold":
      return indicatorDisplayThreshold(row);
    case "status":
      return row.status;
    case "subCategory":
      return row.subCategory ?? "";
    case "createdDate":
      return row.createdDate ?? "";
    case "lastRevisionDate":
      return row.lastRevisionDate ?? "";
    case "lastReviewDate":
      return row.lastReviewDate ?? "";
  }
}

export function compareIndicatorRows(
  a: IndicatorListRow,
  b: IndicatorListRow,
  key: IndicatorSortKey,
  dir: 1 | -1,
  groupNameOf: (groupId: string) => string,
): number {
  const va = indicatorSortValue(a, key, groupNameOf(a.groupId));
  const vb = indicatorSortValue(b, key, groupNameOf(b.groupId));
  const c =
    typeof va === "number" && typeof vb === "number"
      ? va - vb
      : String(va).localeCompare(String(vb), "zh-Hant");
  return dir === 1 ? c : -c;
}

/* ================= 指標重整（v1.89.27 第三批，計畫 §1.3、§9、§10） ================= */

/**
 * 指標子類三值：沿用文件 DOCUMENT_SUBCATEGORIES["護理指標"]（結構類／過程類／
 * 結果類）。此處寫死同一組值（不 import documents.ts，避免 import.ts 的零依賴
 * 被拉入 db／firebase；兩邊相等由測試鎖定）。
 */
export const INDICATOR_SUBCATEGORIES: readonly string[] = [
  "結構類",
  "過程類",
  "結果類",
];

/** 多筆文字備註：與文件 DocumentNote 同型（見 documents.ts；只用 type import，不拉執行期依賴）。 */
export type IndicatorNote = DocumentNote;

/** 備註 id 產生器（指標用前綴 in-，與文件 dn- 區分）。 */
export function newIndicatorNoteId(): string {
  return `in-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function asNoteString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** 正規化指標備註陣列（舊資料／缺值回空陣列；空白文字的筆不保留）。 */
export function normalizeIndicatorNotes(raw: unknown): import("./documents").DocumentNote[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => !!item && typeof item === "object")
    .map((row) => ({
      id: asNoteString(row.id),
      text: asNoteString(row.text),
      authorId: asNoteString(row.authorId),
      authorName: asNoteString(row.authorName),
      createdAt: asNoteString(row.createdAt),
    }))
    .filter((note) => note.text !== "");
}

/** 最後一筆備註（清單顯示用；無備註回 null）。 */
export function lastIndicatorNote(
  notes: import("./documents").DocumentNote[],
): import("./documents").DocumentNote | null {
  return notes.length > 0 ? notes[notes.length - 1] : null;
}

/** 清單備註格摘要：只顯示最後一筆文字，無備註顯示「—」。 */
export function indicatorNoteSummary(notes: import("./documents").DocumentNote[]): string {
  const last = lastIndicatorNote(notes);
  return last ? last.text : "—";
}

/** 新增一筆備註（純函式）：附加到陣列尾端，歷史不覆寫；空白不新增。 */
export function addIndicatorNote(
  notes: import("./documents").DocumentNote[],
  text: string,
  actor: { id: string; name: string },
): { ok: boolean; reason: string; notes?: import("./documents").DocumentNote[] } {
  if (!text.trim()) return { ok: false, reason: "請填寫備註內容。" };
  const note: import("./documents").DocumentNote = {
    id: newIndicatorNoteId(),
    text: text.trim(),
    authorId: actor.id,
    authorName: actor.name,
    createdAt: new Date().toISOString(),
  };
  return { ok: true, reason: "", notes: [...(notes ?? []), note] };
}

/**
 * 指標狀態 → 審核流程三種呈現（計畫 §10.3 草案，核准映射語意存疑、待使用者確認）：
 * 草稿→--、退回→--、送審→送審中（不帶人名，指標無關卡指派者）、
 * 核准→送審完成，待公告、啟用→--、停用→--。
 */
export function indicatorReviewStatusText(status: string): string {
  if (status === "送審") return "送審中";
  if (status === "核准") return "送審完成，待公告";
  return "--";
}

/** 指標狀態篩選三種審核流程呈現（與文件 DOCUMENT_REVIEW_STATUS_OPTIONS 同值）。 */
export const INDICATOR_REVIEW_STATUS_OPTIONS = [
  "--",
  "送審中",
  "送審完成，待公告",
] as const;

/** 嚴格 YYYY-MM-DD 才採認，否則回空字串（舊資料／匯入髒值不進計算）。 */
export function indicatorISODate(value: unknown): string {
  if (typeof value !== "string") return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!m) return "";
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (
    d.getFullYear() !== Number(m[1]) ||
    d.getMonth() !== Number(m[2]) - 1 ||
    d.getDate() !== Number(m[3])
  )
    return "";
  return value.trim();
}

/** 依月份加 N 個月（修訂到期日＝修訂日期＋36 個月，無則制定日期＋36 個月；月底溢位自動收斂）。 */
export function addMonthsToISODate(dateISO: string, months: number): string {
  const base = indicatorISODate(dateISO);
  if (!base) return "";
  const y = Number(base.slice(0, 4));
  const m = Number(base.slice(5, 7));
  const d = Number(base.slice(8, 10));
  const total = (y * 12 + (m - 1) + months);
  const ny = Math.floor(total / 12);
  const nm = total - ny * 12 + 1;
  const lastDay = new Date(ny, nm, 0).getDate();
  const nd = Math.min(d, lastDay);
  return `${ny}-${String(nm).padStart(2, "0")}-${String(nd).padStart(2, "0")}`;
}

/** 指標修訂到期日：修訂日期（無則制定日期）＋36 個月；兩者皆無回空字串。 */
export function indicatorRevisionDueDate(row: {
  lastRevisionDate?: string;
  createdDate?: string;
}): string {
  const base = indicatorISODate(row.lastRevisionDate) || indicatorISODate(row.createdDate);
  if (!base) return "";
  return addMonthsToISODate(base, 36);
}

/**
 * 指標統計卡「逾期未完成」：修訂到期日＜今天，且狀態仍啟用（指標的正式態；
 * 防禦性亦認「正式」，若未來出現該狀態值）。草稿／送審／停用不計。
 */
export function isIndicatorRevisionOverdue(
  row: { status?: string; lastRevisionDate?: string; createdDate?: string },
  todayISO: string,
): boolean {
  if (row.status !== "啟用" && row.status !== "正式") return false;
  const due = indicatorRevisionDueDate(row);
  return !!due && due < todayISO;
}

/**
 * 指標統計卡計數（純函式）：總數／新增（嚴格版 status === 草稿）／
 * 送審中（status === 送審）／逾期未完成（見 isIndicatorRevisionOverdue）。
 * 呼叫端傳入的列應已先以「其他篩選條件」（品管組／子類／關鍵字）過濾，
 * 但不含狀態／逾期條件本身（同文件 countDocStats 的約定）。
 */
export function countIndicatorStats(
  rows: Array<{ status?: string; lastRevisionDate?: string; createdDate?: string }>,
  todayISO: string,
): { total: number; draft: number; inReview: number; overdue: number } {
  return {
    total: rows.length,
    draft: rows.filter((item) => item.status === "草稿").length,
    inReview: rows.filter((item) => item.status === "送審").length,
    overdue: rows.filter((item) => isIndicatorRevisionOverdue(item, todayISO)).length,
  };
}

/** 負責人顯示：第一位姓名，多位時「張○○ 等 N 位」，空為「尚未指派」（姓名由呼叫端以職編反查後傳入）。 */
export function formatIndicatorOwners(names: string[]): string {
  const list = names.map((n) => n.trim()).filter(Boolean);
  if (list.length === 0) return "尚未指派";
  if (list.length === 1) return list[0];
  return `${list[0]} 等 ${list.length} 位`;
}

/** 選項集正規化：非法／缺值一律視為 "yes-no-na"（v1.17 規格） */
export function asOptionSet(v: unknown): OptionSet {
  return v === "yes-no" || v === "yes-no-na" ? v : "yes-no-na";
}

/**
 * 基本資料閾值驗證（v1.17：必填、>0 的正整數、≤100）。
 * 回傳錯誤訊息；空字串＝通過。
 */
export function validateBasicThreshold(value: number | ""): string {
  if (value === "") return "請填寫閾值（%）";
  if (typeof value !== "number" || !Number.isFinite(value))
    return "閾值須為數字";
  if (!Number.isInteger(value) || value <= 0) return "閾值須為大於 0 的正整數";
  if (value > 100) return "閾值不可大於 100";
  return "";
}

export interface NormalizedQuestions {
  questions: AuditQuestion[];
  /** 由題目 groupId／舊 group 字串推導出的分組（供合併用） */
  groups: QuestionGroup[];
  /** 是否有任何題目帶分組（舊資料推斷用） */
  useGroups: boolean;
}

/**
 * 正規化審核表題目（v1.17）：
 * - 新格式：{id, itemText, optionSet, guidance, groupId, groupName, order}
 * - v1.16 格式：{itemText, options:[{label,score}], ...} → optionSet 缺值視為 "yes-no-na"
 * - 舊格式：{text, optionSet, guidance, group} → 轉新格式；
 *   舊 group 字串（題組名）會轉為真正的分組並啟用分組。
 */
export function normalizeQuestions(raw: unknown): NormalizedQuestions {
  if (!Array.isArray(raw))
    return { questions: [], groups: [], useGroups: false };
  const groupByName = new Map<string, QuestionGroup>();
  const questions: AuditQuestion[] = raw.map((q, i) => {
    const r = (q ?? {}) as Record<string, unknown>;
    const isNew = typeof r.itemText === "string" || Array.isArray(r.options);
    let groupId: string | null = null;
    let groupName = "";
    if (isNew) {
      groupId = typeof r.groupId === "string" && r.groupId ? r.groupId : null;
      groupName = asString(r.groupName);
    } else {
      const g = asString(r.group);
      if (g) {
        let grp = groupByName.get(g);
        if (!grp) {
          grp = { id: newQid(), name: g, order: groupByName.size };
          groupByName.set(g, grp);
        }
        groupId = grp.id;
        groupName = g;
      }
    }
    if (groupId && groupName && !groupByName.has(groupName)) {
      groupByName.set(groupName, {
        id: groupId,
        name: groupName,
        order: groupByName.size,
      });
    }
    const ord = Number(r.order);
    return {
      id: asString(r.id) || newQid(),
      itemText: isNew ? asString(r.itemText) : asString(r.text),
      optionSet: asOptionSet(r.optionSet),
      guidance: asString(r.guidance),
      commonErrors: Array.isArray(r.commonErrors)
        ? r.commonErrors.map(asString).filter(Boolean)
        : [],
      groupId,
      groupName,
      order: Number.isFinite(ord) ? ord : i,
    };
  });
  questions.sort((a, b) => a.order - b.order);
  const groups = [...groupByName.values()].sort((a, b) => a.order - b.order);
  return {
    questions,
    groups,
    useGroups: questions.some((q) => q.groupId !== null),
  };
}

function asQuestionGroups(v: unknown): QuestionGroup[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((g, i) => {
      const r = (g ?? {}) as Record<string, unknown>;
      const ord = Number(r.order);
      return {
        id: asString(r.id) || newQid(),
        name: asString(r.name),
        order: Number.isFinite(ord) ? ord : i,
      };
    })
    .filter((g) => g.id !== "")
    .sort((a, b) => a.order - b.order);
}

/**
 * 合併分組：已儲存的 questionGroups 為主（含無題目的空分組），
 * 再補上題目中引用到但分組表沒有的（容錯）。
 */
export function mergeQuestionGroups(
  stored: unknown,
  derived: QuestionGroup[],
): QuestionGroup[] {
  const list = asQuestionGroups(stored);
  const ids = new Set(list.map((g) => g.id));
  for (const g of derived) {
    if (!ids.has(g.id)) {
      list.push({ ...g, order: list.length });
      ids.add(g.id);
    }
  }
  return list.sort((a, b) => a.order - b.order);
}

/* ================= 新模板設定（2026-11-22） ================= */

/** 是否為新模板文件：存檔時一律寫入 auditFormVersion: 2；舊文件無此欄位。 */
export function isNewAuditFormTemplate(
  data: Record<string, unknown> | null | undefined,
): boolean {
  return data?.auditFormVersion === AUDIT_FORM_VERSION;
}

/** 審核表編輯值（單筆表單＋批次新增共用；新模板欄位見下方註記） */
export interface AuditFormValue {
  questions: AuditQuestion[];
  auditItems: string[];
  questionGroups: QuestionGroup[];
  useQuestionGroups: boolean;
  groupScoring: boolean;
  requireBedNo: boolean;
  /** 審查項目開關（新模板）：開時審查第二題為「審查項目」 */
  useAuditItem: boolean;
  /** 審查項目題目名稱（例如「引流管種類」；分類用） */
  auditItemTitle: string;
  /** 受審者含非護理師開關（新模板） */
  includeNonNurseReviewee: boolean;
  /** 非護理師受審者類別選項（手動輸入；預設家屬／清潔人員） */
  nonNurseRevieweeOptions: string[];
  /**
   * 受審者分開計分開關（2026-11-22）：掛在「受審者包含護理師以外的人員」
   * 之下；預設開。開啟後結果分析同時顯示總分與護理師／各非護理師類別
   * 計分、各自達閾值；關閉時只顯示總分。
   */
  revieweeSeparateScoring: boolean;
  /** 顯示是否可進行審查開關（新模板）：開時審核表第一題為該題 */
  showReviewable: boolean;
}

export function emptyAuditFormValue(): AuditFormValue {
  return {
    questions: [],
    auditItems: [],
    questionGroups: [],
    useQuestionGroups: false,
    groupScoring: false,
    requireBedNo: false,
    useAuditItem: false,
    auditItemTitle: "",
    includeNonNurseReviewee: false,
    nonNurseRevieweeOptions: [...DEFAULT_NON_NURSE_REVIEWEE_OPTIONS],
    revieweeSeparateScoring: true,
    showReviewable: false,
  };
}

/**
 * 新模板重置（2026-11-22）：舊模板文件第一次以新模板讀取時，5 個開關
 * 全部關、並連資料一起清掉：分組、分組歸屬、審查項目清單皆清，題目回
 * 未分組。只清模板資料，不清已送出的審查紀錄；重置在讀取時正規化、
 * 存檔時才寫回，未存檔不動 Firestore。
 */
export function resetAuditFormValue(form: AuditFormValue): AuditFormValue {
  return {
    ...form,
    questions: form.questions.map((q) => ({
      ...q,
      groupId: null,
      groupName: "",
    })),
    auditItems: [],
    questionGroups: [],
    useQuestionGroups: false,
    groupScoring: false,
    requireBedNo: false,
    useAuditItem: false,
    auditItemTitle: "",
    includeNonNurseReviewee: false,
    nonNurseRevieweeOptions: [...DEFAULT_NON_NURSE_REVIEWEE_OPTIONS],
    revieweeSeparateScoring: true,
    showReviewable: false,
  };
}

/**
 * 由指標文件正規化審核表編輯值（單筆編輯／批次匯入／審查執行共用）：
 * 題目與分組沿用 normalizeQuestions／mergeQuestionGroups（分組表沒有的
 * groupId 視為未分組，避免題目消失）；舊模板文件（無 auditFormVersion: 2）
 * 再套用重置（開關全關、連資料一起清掉）。
 */
export function normalizeAuditFormValue(
  data: Record<string, unknown>,
): AuditFormValue {
  const normalized = normalizeQuestions(data.questions);
  const questionGroups = mergeQuestionGroups(
    data.questionGroups,
    normalized.groups,
  );
  const groupIds = new Set(questionGroups.map((group) => group.id));
  const questions = normalized.questions.map((question) => {
    const validGroup =
      question.groupId && groupIds.has(question.groupId);
    return {
      ...question,
      groupId: validGroup ? question.groupId : null,
      groupName: validGroup
        ? (questionGroups.find((group) => group.id === question.groupId)
            ?.name ?? "")
        : "",
    };
  });
  const value: AuditFormValue = {
    questions,
    auditItems: Array.isArray(data.auditItems)
      ? data.auditItems.map(String).filter(Boolean)
      : [],
    questionGroups,
    useQuestionGroups:
      typeof data.useQuestionGroups === "boolean"
        ? data.useQuestionGroups
        : normalized.useGroups,
    groupScoring: data.groupScoring === true,
    requireBedNo: data.requireBedNo === true,
    useAuditItem: data.useAuditItem === true,
    auditItemTitle:
      typeof data.auditItemTitle === "string" ? data.auditItemTitle : "",
    includeNonNurseReviewee: data.includeNonNurseReviewee === true,
    nonNurseRevieweeOptions: Array.isArray(data.nonNurseRevieweeOptions)
      ? data.nonNurseRevieweeOptions
          .map(String)
          .filter((item) => item.trim() !== "" && item.trim() !== "其他")
      : [...DEFAULT_NON_NURSE_REVIEWEE_OPTIONS],
    revieweeSeparateScoring:
      typeof data.revieweeSeparateScoring === "boolean"
        ? data.revieweeSeparateScoring
        : true,
    showReviewable: data.showReviewable === true,
  };
  return isNewAuditFormTemplate(data) ? value : resetAuditFormValue(value);
}

/* ================= 第 3 期：版本凍結（2026-12-03；不升版） ================= */

/**
 * 計分欄位（改動即等同改版，見 isScoringChange）：
 * 分組計分、分組開關、受審者分開計分。改其中任一項，舊結果的計分
 * 方式就不再適用，必須以新版本儲存、走新版審查，舊結果不追溯改寫。
 */
export interface ScoringFlags {
  useQuestionGroups?: unknown;
  groupScoring?: unknown;
  revieweeSeparateScoring?: unknown;
}

/** 計分是否變更：三個計分開關任一不同即 true。 */
export function isScoringChange(oldForm: ScoringFlags, newForm: ScoringFlags): boolean {
  return (
    Boolean(oldForm.useQuestionGroups) !== Boolean(newForm.useQuestionGroups) ||
    Boolean(oldForm.groupScoring) !== Boolean(newForm.groupScoring) ||
    Boolean(oldForm.revieweeSeparateScoring) !== Boolean(newForm.revieweeSeparateScoring)
  );
}

/** 計分變更的欄位名（供 diff 摘要顯示，繁中）。 */
export function changedScoringFields(oldForm: ScoringFlags, newForm: ScoringFlags): string[] {
  const changed: string[] = [];
  if (Boolean(oldForm.useQuestionGroups) !== Boolean(newForm.useQuestionGroups)) changed.push("題目分組開關");
  if (Boolean(oldForm.groupScoring) !== Boolean(newForm.groupScoring)) changed.push("分組計分");
  if (Boolean(oldForm.revieweeSeparateScoring) !== Boolean(newForm.revieweeSeparateScoring)) changed.push("受審者分開計分");
  return changed;
}

/** 新舊題目 diff：以題目 id 對齊；新增／刪除／修改（文字、選項集、指引、分組）逐題列出。 */
export interface AuditQuestionDiff {
  added: AuditQuestion[];
  removed: AuditQuestion[];
  changed: { id: string; itemText: string; changes: string[] }[];
}

export function diffAuditQuestions(
  oldQuestions: AuditQuestion[],
  newQuestions: AuditQuestion[],
): AuditQuestionDiff {
  const oldById = new Map(oldQuestions.map((q) => [q.id, q]));
  const newById = new Map(newQuestions.map((q) => [q.id, q]));
  const added = newQuestions.filter((q) => !oldById.has(q.id));
  const removed = oldQuestions.filter((q) => !newById.has(q.id));
  const changed: AuditQuestionDiff["changed"] = [];
  for (const next of newQuestions) {
    const prev = oldById.get(next.id);
    if (!prev) continue;
    const changes: string[] = [];
    if (prev.itemText !== next.itemText) changes.push(`題目文字「${prev.itemText}」→「${next.itemText}」`);
    if (prev.optionSet !== next.optionSet) changes.push(`選項集 ${prev.optionSet}→${next.optionSet}`);
    if (prev.guidance !== next.guidance) changes.push("審核指引已修改");
    if ((prev.groupId ?? null) !== (next.groupId ?? null)) {
      changes.push(`分組「${prev.groupName || "未分組"}」→「${next.groupName || "未分組"}」`);
    }
    if (changes.length > 0) {
      changed.push({ id: next.id, itemText: next.itemText, changes });
    }
  }
  return { added, removed, changed };
}

/** 題目 diff 是否有任何變動。 */
export function hasQuestionDiff(diff: AuditQuestionDiff): boolean {
  return diff.added.length > 0 || diff.removed.length > 0 || diff.changed.length > 0;
}

/** 題目 diff 轉成人看的摘要行（修訂送審時附在版本快照 note 與確認訊息內）。 */
export function buildQuestionDiffSummary(diff: AuditQuestionDiff): string[] {
  const lines: string[] = [];
  for (const q of diff.added) lines.push(`新增題目：${q.itemText || "（未填題目文字）"}`);
  for (const q of diff.removed) lines.push(`刪除題目：${q.itemText || "（未填題目文字）"}`);
  for (const row of diff.changed) {
    lines.push(`修改題目「${row.itemText}」：${row.changes.join("；")}`);
  }
  return lines;
}

/** 凍結選題結果：用哪一版題目、是否退回最新版、畫面顯示的註記。 */
export interface FrozenAuditFormPick {
  audit: AuditFormValue;
  /** 實際使用的審查表版次（AUDIT_FORM_VERSION 或快照內的 auditFormVersion）。 */
  auditFormVersion: number;
  /** 實際使用的指標版號。 */
  usedVersion: string;
  /** true＝凍結快照不存在或任務未凍結，改讀最新版（不可靜默，須顯示 note）。 */
  fellBack: boolean;
  /** 顯示給審查員的註記；凍結版正常命中時為空字串。 */
  note: string;
}

function auditFormVersionOf(data: Record<string, unknown>): number {
  if (typeof data.auditFormVersion === "number") return data.auditFormVersion;
  return isNewAuditFormTemplate(data) ? AUDIT_FORM_VERSION : 1;
}

/**
 * 時間戳轉毫秒（舊任務錨點用）：
 * Firestore Timestamp（toDate／seconds）、毫秒數、ISO 字串、Date 皆可；
 * 解析不到回 null，呼叫端改用排程起始年月當錨點。
 */
export function parseTimestampMs(value: unknown): number | null {
  if (value == null) return null;
  if (typeof value === "number" && Number.isFinite(value)) {
    return value > 1e12 ? value : value * 1000;
  }
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value === "string") {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value === "object") {
    const row = value as Record<string, unknown>;
    if (typeof row.toDate === "function") {
      const date = (row.toDate as () => unknown)();
      if (date instanceof Date) {
        const ms = date.getTime();
        return Number.isFinite(ms) ? ms : null;
      }
    }
    if (typeof row.seconds === "number") {
      const ms = row.seconds * 1000 + (typeof row.nanoseconds === "number" ? Math.floor(row.nanoseconds / 1e6) : 0);
      return Number.isFinite(ms) ? ms : null;
    }
  }
  return null;
}

/** 版號轉數字（v1.0→1.0、v1.10→1.10；格式不符回 0，排序時排最前）。 */
function versionNumber(version: string): number {
  const m = /^v(\d+)\.(\d+)$/.exec(version.trim());
  if (!m) return 0;
  return Number(m[1]) + Number(m[2]) / 100;
}

/** 舊任務用的版本快照一筆（版號＋建立時間＋全文資料）。 */
export interface LegacyVersionSnapshot {
  version: string;
  createdAt?: unknown;
  data: Record<string, unknown>;
}

/**
 * 舊任務選題（2026-12-04 定案：舊任務沒有凍結版號時，繼續沿用舊版）：
 * 以任務建立時間為錨點，取該時間前最新建立的指標版本快照；
 * 錨點未給時，取最舊的一版快照（任務建立時唯一可能生效的舊版）。
 * 完全找不到舊版快照（例如錨點前一版都還沒建）才退回最新版，並留註記說明原因。
 * 任務有凍結版號者不走這裡，仍走 pickFrozenAuditForm。
 * 舊結果不追溯：此函式只決定本次執行讀哪份題目，不改寫任何已送出的紀錄。
 */
export function pickLegacyFrozenAuditForm(
  versions: LegacyVersionSnapshot[],
  latestData: Record<string, unknown>,
  anchorMs?: number | null,
): FrozenAuditFormPick {
  const latestVersion =
    typeof latestData.version === "string" && latestData.version
      ? latestData.version
      : "v1.0";
  const sorted = [...versions]
    .filter((item) => item.version)
    .sort((a, b) => {
      const aMs = parseTimestampMs(a.createdAt);
      const bMs = parseTimestampMs(b.createdAt);
      if (aMs !== null && bMs !== null && aMs !== bMs) return aMs - bMs;
      return versionNumber(a.version) - versionNumber(b.version);
    });
  if (sorted.length === 0) {
    return {
      audit: normalizeAuditFormValue(latestData),
      auditFormVersion: auditFormVersionOf(latestData),
      usedVersion: latestVersion,
      fellBack: true,
      note: "此任務建立時未凍結版本，沿用舊版：建立時尚無任何版本快照，改讀最新版。",
    };
  }
  const candidates =
    anchorMs != null
      ? sorted.filter((item) => {
          const ms = parseTimestampMs(item.createdAt);
          return ms === null || ms <= anchorMs;
        })
      : sorted;
  // 錨點前完全沒有快照（全部快照都在任務建立後才建）→ 無舊版可沿用，退回最新版。
  if (candidates.length === 0) {
    return {
      audit: normalizeAuditFormValue(latestData),
      auditFormVersion: auditFormVersionOf(latestData),
      usedVersion: latestVersion,
      fellBack: true,
      note: "此任務建立時未凍結版本，沿用舊版：任務建立時尚無任何版本快照，改讀最新版。",
    };
  }
  const legacy = anchorMs != null ? candidates[candidates.length - 1] : candidates[0];
  return {
    audit: normalizeAuditFormValue(legacy.data),
    auditFormVersion: auditFormVersionOf(legacy.data),
    usedVersion: legacy.version,
    fellBack: false,
    note: `此任務建立時未凍結版本，沿用舊版 ${legacy.version} 的題目快照。`,
  };
}

/**
 * 凍結選題（第 3 期核心規則）：
 * - 任務有凍結版號且快照存在 → 用快照題目（進行中審查沿用舊版）。
 * - 任務有凍結版號但快照不存在 → 退回最新版，並留「退回最新版」註記。
 * - 任務無凍結版號（排程凍結上線前的舊任務）→ 請改用 pickLegacyFrozenAuditForm
 *   沿用舊版（2026-12-04 定案）；本函式此分支僅為最後防線，仍沿用最新版
 *   並留「未凍結」註記，不可靜默用新版。
 * 舊結果不追溯：此函式只決定本次執行讀哪份題目，不改寫任何已送出的紀錄。
 */
export function pickFrozenAuditForm(
  frozenData: Record<string, unknown> | null,
  latestData: Record<string, unknown>,
  frozenVersion?: string,
): FrozenAuditFormPick {
  if (frozenVersion && frozenData) {
    return {
      audit: normalizeAuditFormValue(frozenData),
      auditFormVersion: auditFormVersionOf(frozenData),
      usedVersion: frozenVersion,
      fellBack: false,
      note: "",
    };
  }
  const latestVersion =
    typeof latestData.version === "string" && latestData.version
      ? latestData.version
      : "v1.0";
  return {
    audit: normalizeAuditFormValue(latestData),
    auditFormVersion: auditFormVersionOf(latestData),
    usedVersion: latestVersion,
    fellBack: true,
    note: frozenVersion
      ? `凍結版 ${frozenVersion} 的題目快照已不存在，改讀最新版 ${latestVersion}（退回最新版）。`
      : "此任務建立時未凍結版本，沿用最新版題目。",
  };
}

/* ------------------------------------------------------------------ */
/* v1.89.38：指標清單批次刪除（仿文件管理 v1.89.30 三函式：          */
/* planBatchDelete／isBatchDeleteConfirmed／deleteGuidelineDoc）。    */
/* ------------------------------------------------------------------ */

/** 批次刪除候選列（planBatchDeleteIndicators 的輸入；IndicatorListRow 的子集）。 */
export interface IndicatorBatchDeleteCandidate {
  id: string;
  code: string;
  name: string;
  status: string;
}

/**
 * 批次刪除規劃（純函式）：狀態「送審」者擋（送審中有進行中的審查，不可刪除）；
 * 已有審查資料（reviewRecords 有該指標）者擋；其餘可刪除。
 * hasReviewDataById 為開 Modal 前逐筆 checkReviewData 的預查結果
 * （id → 是否有審查資料；純函式內不讀庫）。
 * 啟用中不另擋：單筆刪除亦只在 UI 層隱藏 [刪除]（須先停用），handleDelete 本身不擋狀態。
 */
export function planBatchDeleteIndicators(
  rows: IndicatorBatchDeleteCandidate[],
  hasReviewDataById: ReadonlyMap<string, boolean>,
): {
  deletable: IndicatorBatchDeleteCandidate[];
  blocked: { row: IndicatorBatchDeleteCandidate; reason: string }[];
} {
  const deletable: IndicatorBatchDeleteCandidate[] = [];
  const blocked: { row: IndicatorBatchDeleteCandidate; reason: string }[] = [];
  for (const row of rows) {
    if (row.status === "送審") {
      blocked.push({ row, reason: "送審中有進行中的審查，不可刪除" });
      continue;
    }
    if (hasReviewDataById.get(row.id)) {
      blocked.push({ row, reason: "已有審查資料，無法刪除" });
      continue;
    }
    deletable.push(row);
  }
  return { deletable, blocked };
}

/** 批次刪除輸入確認（純函式）：輸入框須完整輸入「刪除」才放行（前後空白忽略；與文件側 isBatchDeleteConfirmed 同口徑）。 */
export function isIndicatorBatchDeleteConfirmed(input: string): boolean {
  return input.trim() === "刪除";
}

/**
 * 批次刪除中途失敗的回報訊息（純函式）：
 * confirmBatchDelete 是逐筆 await 迴圈，第 N 筆拋錯即中斷，前面的已提交、
 * 後面的未動；deletedIds 須寫進訊息，不可丟棄。失敗筆即 deletable 中
 * deletedIds 之後的第一筆（deletable[deletedIds.length]）。
 * 回傳格式：「批次刪除失敗：已刪除 N 筆：〈編號 名稱、…〉，第 M 筆（〈編號 名稱〉）失敗：〈錯〉，其餘未刪除。」
 * （0 筆已刪時「已刪除 N 筆」改為「尚未刪除任何指標」；呼叫端須把此訊息
 * 持久顯示於 Modal 內，不要只靠 2.6 秒 toast。）
 */
export function batchDeletePartialFailureMessage(
  deletable: IndicatorBatchDeleteCandidate[],
  deletedIds: readonly string[],
  errorMessage: string,
): string {
  const deleted = deletable.filter((item) => deletedIds.includes(item.id));
  const failed = deletable[deletedIds.length];
  const failedText = failed
    ? `第 ${deletedIds.length + 1} 筆（${failed.code} ${failed.name}）`
    : "刪除";
  const deletedText =
    deleted.length > 0
      ? `已刪除 ${deleted.length} 筆：${deleted.map((item) => `${item.code} ${item.name}`).join("、")}`
      : "尚未刪除任何指標";
  return `批次刪除失敗：${deletedText}，${failedText}失敗：${errorMessage}，其餘未刪除。`;
}

/**
 * 刪除一支指標（寫庫；批次與單筆共用）：先以 writeBatch（每批 ≤ 450 筆）
 * 刪 versions 子集合各文件、主檔放最後一批（中途失敗主檔仍在、可重試），
 * 再寫稽核 auditLogs。auditAction 由呼叫端傳：單筆「刪除指標」、
 * 批次「批次刪除指標」，以便稽核區分。
 * 規則層：indicators 與 versions 子集合寫入皆限幹事／管理員（見 firestore.rules），
 * Supabase RLS 同口徑。
 * 注意：db／firebase／audit 採動態 import——本檔原本是純模型（僅 type import），
 * 多支 node 測試打包本檔時不帶 import.meta.env；頂層靜態 import 會在載入時
 * 拉起 dual/bootstrap 而在測試環境拋錯，寫庫依賴只在真正刪除時才載入。
 */
export async function deleteIndicator(
  item: { id: string; code: string },
  actor: { id: string; name: string },
  auditAction: "刪除指標" | "批次刪除指標",
): Promise<{ versionsDeleted: number }> {
  const { collection, doc, getDocs, writeBatch } = await import("./db");
  const { getFirebaseDb } = await import("./firebase");
  const { logAudit } = await import("./audit");
  const db = getFirebaseDb();
  // Firestore 無級聯刪除：先刪 versions 子集合各文件，再刪主檔。
  const vsnap = await getDocs(collection(db, "indicators", item.id, "versions"));
  const refs = [
    ...vsnap.docs.map((v) => doc(db, "indicators", item.id, "versions", v.id)),
    doc(db, "indicators", item.id),
  ];
  const DELETE_BATCH_SIZE = 450;
  for (let i = 0; i < refs.length; i += DELETE_BATCH_SIZE) {
    const batch = writeBatch(db);
    for (const ref of refs.slice(i, i + DELETE_BATCH_SIZE)) batch.delete(ref);
    await batch.commit();
  }
  logAudit(db, {
    actor: actor.id,
    actorName: actor.name,
    action: auditAction,
    targetType: "indicator",
    targetId: item.id,
    detail: item.code,
  });
  return { versionsDeleted: vsnap.docs.length };
}
