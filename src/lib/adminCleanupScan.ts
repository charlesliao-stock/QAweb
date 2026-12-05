/**
 * 系統管理資料清理：文件管理／指標管理精細項目掃描（v1.89.26，僅系統管理員）。
 *
 * 純函式模組：不 import db／firebase／features，只對「原始列」做判定，
 * 方便以假資料單元測試。UI 層（AdminCleanupSection）負責取資料與執行。
 *
 * 集合名稱來源（不要猜，以下列檔案為準；測試會靜態比對）：
 * - guidelineDocs／guidelineDocReviews／guidelineDocReceipts：src/lib/documents.ts
 *   （DOCUMENTS_COLLECTION／REVIEW_CASES_COLLECTION／RECEIPTS_COLLECTION）
 * - indicators：src/lib/indicators.ts（文件 ID 為 `${groupId}__${code}` 複合 ID）
 * - indicatorSchedules／indicatorAssignments：src/lib/scheduling.ts
 * - indicatorYearSchedules：src/lib/scheduling.ts（文件 ID 為 `{indicatorId}__{year}`）
 * - reviewTasks／reviewRecords：indicatorId 欄位（見 scheduleTaskBuilder.ts／reviewRecords.ts）
 * - 版本快照子集合：一律名為 versions（guidelineDocs/{id}/versions、indicators/{id}/versions）
 *
 * 判定一律讀原始欄位，不經 normalizeGuidelineDoc——它會把未知狀態洗成「草稿」，
 * 會讓 D4（狀態非系統選項）永遠掃不到。
 *
 * 保留規則（推版前請使用者確認，見 AdminCleanupSection 說明）：
 * - D1／I1 重複編號：保留 updatedAt 最新一筆，其餘刪除；
 * - 正式文件（status＝正式）預設排除在可清理清單外，須另勾「包含正式文件」；
 * - D7／I5 不是刪除整份文件，而是「清除引用」（updateDoc 寫回修正後欄位）。
 */

export const DOCS_COLLECTION = "guidelineDocs";
export const DOC_REVIEWS_COLLECTION = "guidelineDocReviews";
export const DOC_RECEIPTS_COLLECTION = "guidelineDocReceipts";
export const INDICATORS_COLLECTION = "indicators";
export const INDICATOR_SCHEDULES_COLLECTION = "indicatorSchedules";
export const INDICATOR_ASSIGNMENTS_COLLECTION = "indicatorAssignments";
export const INDICATOR_YEAR_SCHEDULES_COLLECTION = "indicatorYearSchedules";
export const REVIEW_TASKS_COLLECTION = "reviewTasks";
export const REVIEW_RECORDS_COLLECTION = "reviewRecords";
export const VERSIONS_SUBCOLLECTION = "versions";

/** 文件狀態系統選項（src/lib/documents.ts DOCUMENT_STATUSES）。 */
export const DOC_STATUSES = ["草稿", "送審中", "正式", "廢止"] as const;
/** 指標狀態系統選項（啟用／停用）。 */
export const INDICATOR_STATUSES = ["啟用", "停用"] as const;

/** 掃描清單一列上限（超出顯示「還有 N 筆」）。 */
export const FINDINGS_PER_ITEM_LIMIT = 200;

export interface RawRow {
  id: string;
  data: Record<string, unknown>;
}

/** 版本快照一列：path 為完整文件路徑，如 guidelineDocs/gd-x/versions/v1.0。 */
export interface VersionRow {
  id: string;
  parentId: string;
  parentCollection: string;
  path: string;
  data: Record<string, unknown>;
}

export type FindingAction = "delete" | "clearRefs";

export interface CleanupFinding {
  /** D1..D7／I1..I5 */
  itemId: string;
  /** delete＝刪除整份文件；clearRefs＝只清除錯誤引用（updateDoc 寫回 patch） */
  action: FindingAction;
  /** 完整文件路徑（delete 時的刪除目標；clearRefs 時的更新目標） */
  refPath: string;
  docId: string;
  code: string;
  name: string;
  reason: string;
  detail: string;
  /** 文件狀態為「正式」（預設排除，須另勾才列入） */
  isFormal: boolean;
  /** 刪除主檔時一併刪除的版本快照路徑 */
  cascadePaths: string[];
  /** clearRefs 時寫回的欄位 */
  patch?: Record<string, unknown>;
}

export const FINE_ITEMS: { id: string; label: string; group: "doc" | "indicator"; note: string }[] = [
  { id: "D1", label: "重複編號文件", group: "doc", note: "同一編號多筆時保留最新一筆，其餘刪除（含版本快照）" },
  { id: "D2", label: "空列／缺關鍵欄文件", group: "doc", note: "編號或名稱為空" },
  { id: "D3", label: "負責單位／負責人為空", group: "doc", note: "負責單位或負責人為空；建議先補填" },
  { id: "D4", label: "狀態非系統選項", group: "doc", note: "狀態不在 草稿／送審中／正式／廢止；建議先改為草稿" },
  { id: "D5", label: "孤兒版本快照（文件）", group: "doc", note: "父文件已不存在的版本快照" },
  { id: "D6", label: "孤兒審閱案／簽收", group: "doc", note: "指向不存在文件的審閱案或簽收紀錄" },
  { id: "D7", label: "引用不存在指標（文件）", group: "doc", note: "清除該引用，不刪文件" },
  { id: "I1", label: "重複編號指標", group: "indicator", note: "同一組別＋編號多筆時保留最新一筆，其餘刪除（含版本快照）" },
  { id: "I2", label: "空列／缺關鍵欄指標", group: "indicator", note: "編號或名稱為空" },
  { id: "I3", label: "孤兒版本快照（指標）", group: "indicator", note: "父指標已不存在的版本快照" },
  { id: "I4", label: "孤兒排程／指派／任務／紀錄", group: "indicator", note: "indicatorId 指向不存在的指標，只清孤兒" },
  { id: "I5", label: "審核表指向不存在的分組", group: "indicator", note: "題目 groupId 不在分組清單內；清除該題目的分組歸屬，不刪指標" },
];

function asStr(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asStrArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => String(item)).filter(Boolean);
}

/** updatedAt 可能是 ISO 字串／毫秒數／Timestamp（toMillis）／雙寫 {__t}。非法回 0。 */
export function toMs(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const ms = Date.parse(value.trim());
    return Number.isNaN(ms) ? 0 : ms;
  }
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    if (typeof obj.toMillis === "function") {
      const ms = (obj.toMillis as () => unknown)();
      return typeof ms === "number" ? ms : 0;
    }
    if (typeof obj.__t === "number") return obj.__t;
  }
  return 0;
}

function fmtTime(ms: number): string {
  if (!ms) return "未知時間";
  try {
    return new Date(ms).toISOString().slice(0, 10);
  } catch {
    return "未知時間";
  }
}

/** 版本快照按父文件分組：parentId → 快照路徑清單。 */
export function groupVersionsByParent(versions: VersionRow[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const v of versions) {
    const list = map.get(v.parentId) ?? [];
    list.push(v.path);
    map.set(v.parentId, list);
  }
  return map;
}

function baseFinding(
  itemId: string,
  action: FindingAction,
  row: RawRow,
  code: string,
  name: string,
  reason: string,
  detail: string,
  versionsByParent: Map<string, string[]>,
  patch?: Record<string, unknown>,
): CleanupFinding {
  return {
    itemId,
    action,
    refPath: "",
    docId: row.id,
    code,
    name,
    reason,
    detail,
    isFormal: asStr(row.data.status) === "正式",
    cascadePaths: action === "delete" ? [...(versionsByParent.get(row.id) ?? [])] : [],
    ...(patch !== undefined ? { patch } : {}),
  };
}

/** 重複鍵分組：同一鍵 ≥2 筆時，除最新一筆外全部列為刪除候選。 */
function findDuplicates(
  rows: RawRow[],
  keyOf: (row: RawRow) => string,
  itemId: string,
  label: string,
  versionsByParent: Map<string, string[]>,
  refPathOf: (row: RawRow) => string,
): CleanupFinding[] {
  const groups = new Map<string, RawRow[]>();
  for (const row of rows) {
    const key = keyOf(row);
    if (!key) continue;
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }
  const out: CleanupFinding[] = [];
  for (const [key, list] of groups) {
    if (list.length < 2) continue;
    const sorted = [...list].sort((a, b) => {
      const d = toMs(b.data.updatedAt) - toMs(a.data.updatedAt);
      return d !== 0 ? d : b.id.localeCompare(a.id);
    });
    const [kept, ...rest] = sorted;
    for (const row of rest) {
      const f = baseFinding(
        itemId,
        "delete",
        row,
        asStr(row.data.code),
        asStr(row.data.name),
        `${label}「${key}」共 ${list.length} 筆`,
        `保留最新一筆（${kept.id}，更新於 ${fmtTime(toMs(kept.data.updatedAt))}）`,
        versionsByParent,
      );
      f.refPath = refPathOf(row);
      out.push(f);
    }
  }
  return out;
}

function findEmptyKeyRows(
  rows: RawRow[],
  itemId: string,
  versionsByParent: Map<string, string[]>,
  refPathOf: (row: RawRow) => string,
): CleanupFinding[] {
  const out: CleanupFinding[] = [];
  for (const row of rows) {
    const code = asStr(row.data.code).trim();
    const name = asStr(row.data.name).trim();
    if (code !== "" && name !== "") continue;
    const reason = code === "" && name === "" ? "編號與名稱皆未填" : code === "" ? "編號未填" : "名稱未填";
    const f = baseFinding(itemId, "delete", row, code, name, reason, "空列／缺關鍵欄", versionsByParent);
    f.refPath = refPathOf(row);
    out.push(f);
  }
  return out;
}

/** 孤兒版本快照：父文件 id 不在現存父集合內。 */
export function findOrphanVersions(
  versions: VersionRow[],
  parentIds: Set<string>,
  itemId: string,
): CleanupFinding[] {
  const out: CleanupFinding[] = [];
  for (const v of versions) {
    if (parentIds.has(v.parentId)) continue;
    out.push({
      itemId,
      action: "delete",
      refPath: v.path,
      docId: v.id,
      code: v.parentId,
      name: asStr(v.data.version) || v.id,
      reason: "父文件不存在",
      detail: `版本快照 ${v.path} 的父文件 ${v.parentId} 已不存在`,
      isFormal: false,
      cascadePaths: [],
    });
  }
  return out;
}

/** 通用孤兒引用列：某欄位（docId／indicatorId）指向不存在的對象。 */
function findOrphanRefs(
  rows: RawRow[],
  parentIds: Set<string>,
  field: string,
  itemId: string,
  label: string,
  refPathOf: (row: RawRow) => string,
  resolveId?: (row: RawRow) => string,
): CleanupFinding[] {
  const out: CleanupFinding[] = [];
  for (const row of rows) {
    const target = resolveId ? resolveId(row) : asStr(row.data[field]).trim();
    if (target !== "" && parentIds.has(target)) continue;
    const f = baseFinding(
      itemId,
      "delete",
      row,
      asStr(row.data.code),
      asStr(row.data.name),
      target === "" ? `${label}未填` : `${label}「${target}」不存在`,
      `指向的對象已不存在（${field}＝${target || "（空）"}）`,
      new Map(),
    );
    f.refPath = refPathOf(row);
    out.push(f);
  }
  return out;
}

export interface DocScanInput {
  docs: RawRow[];
  versions: VersionRow[];
  reviews: RawRow[];
  receipts: RawRow[];
  /** 現存指標文件 id 集合（D7 對照用）。 */
  indicatorIds: string[];
}

export function scanDocCleanup(input: DocScanInput): CleanupFinding[] {
  const versionsByParent = groupVersionsByParent(input.versions);
  const docIds = new Set(input.docs.map((d) => d.id));
  const indicatorIdSet = new Set(input.indicatorIds);
  const refPathOf = (row: RawRow): string => `${DOCS_COLLECTION}/${row.id}`;
  const out: CleanupFinding[] = [];

  // D1 重複編號（保留 updatedAt 最新一筆）
  out.push(
    ...findDuplicates(
      input.docs,
      (row) => asStr(row.data.code).trim(),
      "D1",
      "重複編號",
      versionsByParent,
      refPathOf,
    ),
  );
  // D2 空列／缺關鍵欄
  out.push(...findEmptyKeyRows(input.docs, "D2", versionsByParent, refPathOf));
  // D3 負責單位／負責人為空
  for (const row of input.docs) {
    const ownerUnit = asStr(row.data.ownerUnit).trim();
    const ownerName = asStr(row.data.ownerName).trim();
    if (ownerUnit !== "" && ownerName !== "") continue;
    const reason = ownerUnit === "" && ownerName === "" ? "負責單位與負責人皆未填" : ownerUnit === "" ? "負責單位未填" : "負責人未填";
    const f = baseFinding("D3", "delete", row, asStr(row.data.code), asStr(row.data.name), reason, "建議先補填，確認非建立中草稿再刪", versionsByParent);
    f.refPath = refPathOf(row);
    out.push(f);
  }
  // D4 狀態非系統選項（讀原始 status，不經 normalize）
  for (const row of input.docs) {
    const status = asStr(row.data.status);
    if ((DOC_STATUSES as readonly string[]).includes(status)) continue;
    const f = baseFinding(
      "D4",
      "delete",
      row,
      asStr(row.data.code),
      asStr(row.data.name),
      `狀態「${status || "（空）"}」不在系統選項`,
      "系統選項：草稿／送審中／正式／廢止；建議先改為草稿",
      versionsByParent,
    );
    f.refPath = refPathOf(row);
    out.push(f);
  }
  // D5 孤兒版本快照
  out.push(...findOrphanVersions(input.versions, docIds, "D5"));
  // D6 孤兒審閱案／簽收（docId 指向不存在的文件）
  out.push(
    ...findOrphanRefs(input.reviews, docIds, "docId", "D6", "審閱案文件", (row) => `${DOC_REVIEWS_COLLECTION}/${row.id}`),
    ...findOrphanRefs(input.receipts, docIds, "docId", "D6", "簽收文件", (row) => `${DOC_RECEIPTS_COLLECTION}/${row.id}`),
  );
  // D7 反向孤兒引用：relatedIndicatorIds 指向不存在的指標（清除引用，不刪文件）
  for (const row of input.docs) {
    const refs = asStrArray(row.data.relatedIndicatorIds);
    const missing = refs.filter((id) => !indicatorIdSet.has(id));
    if (missing.length === 0) continue;
    const kept = refs.filter((id) => indicatorIdSet.has(id));
    const f = baseFinding(
      "D7",
      "clearRefs",
      row,
      asStr(row.data.code),
      asStr(row.data.name),
      `引用不存在的指標 ${missing.length} 支`,
      `不存在：${missing.join("、")}`,
      versionsByParent,
      { relatedIndicatorIds: kept },
    );
    f.refPath = refPathOf(row);
    out.push(f);
  }

  return sortFindings(out);
}

export interface IndicatorScanInput {
  indicators: RawRow[];
  versions: VersionRow[];
  schedules: RawRow[];
  assignments: RawRow[];
  yearSchedules: RawRow[];
  tasks: RawRow[];
  records: RawRow[];
}

export function scanIndicatorCleanup(input: IndicatorScanInput): CleanupFinding[] {
  const versionsByParent = groupVersionsByParent(input.versions);
  const indicatorIds = new Set(input.indicators.map((d) => d.id));
  const refPathOf = (row: RawRow): string => `${INDICATORS_COLLECTION}/${row.id}`;
  const out: CleanupFinding[] = [];

  // I1 重複編號：指標編號在「組別內」唯一，不同組別可同編號，
  // 故重複鍵為組別＋編號（groupId 取欄位，缺欄位時由文件 ID 前綴解析）。
  out.push(
    ...findDuplicates(
      input.indicators,
      (row) => {
        const code = asStr(row.data.code).trim();
        if (!code) return "";
        const groupId = asStr(row.data.groupId).trim() || row.id.split("__")[0];
        return `${groupId}__${code}`;
      },
      "I1",
      "重複編號",
      versionsByParent,
      refPathOf,
    ),
  );
  // I2 空列／缺關鍵欄
  out.push(...findEmptyKeyRows(input.indicators, "I2", versionsByParent, refPathOf));
  // I3 孤兒版本快照
  out.push(...findOrphanVersions(input.versions, indicatorIds, "I3"));
  // I4 孤兒排程／指派／任務／紀錄（只清孤兒，不動整集合）
  const orphanOf = (rows: RawRow[], label: string, refPathOfRow: (row: RawRow) => string, resolveId?: (row: RawRow) => string) =>
    findOrphanRefs(rows, indicatorIds, "indicatorId", "I4", label, refPathOfRow, resolveId);
  out.push(
    ...orphanOf(input.schedules, "排程指標", (row) => `${INDICATOR_SCHEDULES_COLLECTION}/${row.id}`),
    ...orphanOf(input.assignments, "指派指標", (row) => `${INDICATOR_ASSIGNMENTS_COLLECTION}/${row.id}`),
    ...orphanOf(input.tasks, "任務指標", (row) => `${REVIEW_TASKS_COLLECTION}/${row.id}`),
    ...orphanOf(input.records, "紀錄指標", (row) => `${REVIEW_RECORDS_COLLECTION}/${row.id}`),
    // 年度排程文件 ID 為 `{indicatorId}__{year}`，由文件 ID 解析指標（欄位無 indicatorId）
    ...orphanOf(
      input.yearSchedules,
      "年度排程指標",
      (row) => `${INDICATOR_YEAR_SCHEDULES_COLLECTION}/${row.id}`,
      (row) => {
        const m = /^(.*)__(\d{4})$/.exec(row.id);
        if (m) return m[1];
        return indicatorIds.has(row.id) ? row.id : "";
      },
    ),
  );
  // I5 審核表題目指向不存在的分組（清除該題目的分組歸屬，不刪指標）
  for (const row of input.indicators) {
    const groups = Array.isArray(row.data.questionGroups)
      ? (row.data.questionGroups as Record<string, unknown>[]).map((g) => asStr(g.id)).filter(Boolean)
      : [];
    const groupSet = new Set(groups);
    const questions = Array.isArray(row.data.questions) ? (row.data.questions as Record<string, unknown>[]) : [];
    const bad = questions.filter((q) => {
      const gid = asStr(q.groupId);
      return gid !== "" && !groupSet.has(gid);
    });
    if (bad.length === 0) continue;
    const badIds = new Set(bad.map((q) => asStr(q.groupId)));
    const fixed = questions.map((q) => (badIds.has(asStr(q.groupId)) ? { ...q, groupId: null, groupName: "" } : q));
    const f = baseFinding(
      "I5",
      "clearRefs",
      row,
      asStr(row.data.code),
      asStr(row.data.name),
      `審核表 ${bad.length} 題指向不存在的分組`,
      `不存在的分組：${[...badIds].join("、")}`,
      versionsByParent,
      { questions: fixed },
    );
    f.refPath = refPathOf(row);
    out.push(f);
  }

  return sortFindings(out);
}

function sortFindings(findings: CleanupFinding[]): CleanupFinding[] {
  return [...findings].sort((a, b) => {
    if (a.itemId !== b.itemId) return a.itemId.localeCompare(b.itemId);
    if (a.code !== b.code) return a.code.localeCompare(b.code);
    return a.refPath.localeCompare(b.refPath);
  });
}

/**
 * 執行前去重：同一文件路徑只刪一次；同時被刪的文件不再執行清除引用。
 * 回傳待刪除路徑（含連動版本快照）與待清除引用的更新清單。
 */
export function dedupeFindingsForExecution(findings: CleanupFinding[]): {
  toDelete: string[];
  toFix: { refPath: string; patch: Record<string, unknown> }[];
} {
  const toDelete: string[] = [];
  const seenDelete = new Set<string>();
  const addDelete = (path: string) => {
    if (!path || seenDelete.has(path)) return;
    seenDelete.add(path);
    toDelete.push(path);
  };
  for (const f of findings) {
    if (f.action !== "delete") continue;
    addDelete(f.refPath);
    for (const p of f.cascadePaths) addDelete(p);
  }
  const toFix: { refPath: string; patch: Record<string, unknown> }[] = [];
  const seenFix = new Set<string>();
  for (const f of findings) {
    if (f.action !== "clearRefs" || !f.patch) continue;
    if (seenDelete.has(f.refPath) || seenFix.has(f.refPath)) continue;
    seenFix.add(f.refPath);
    toFix.push({ refPath: f.refPath, patch: f.patch });
  }
  return { toDelete, toFix };
}

/** 待刪／待修清單匯出 CSV（UTF-8 BOM，Excel 可直接開啟；執行前備份用）。 */
export function findingsToCsv(findings: CleanupFinding[]): string {
  const esc = (v: string | number): string => {
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [
    ["項目", "動作", "文件路徑", "編號", "名稱", "原因", "明細", "狀態", "附帶版本快照數"].map(esc).join(","),
  ];
  for (const f of findings) {
    lines.push(
      [
        f.itemId,
        f.action === "delete" ? "刪除" : "清除引用",
        f.refPath,
        f.code,
        f.name,
        f.reason,
        f.detail,
        f.isFormal ? "正式" : "",
        f.cascadePaths.length,
      ]
        .map(esc)
        .join(","),
    );
  }
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}
