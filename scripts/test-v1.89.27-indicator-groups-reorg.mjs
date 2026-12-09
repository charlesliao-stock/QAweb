/**
 * 指標管理重整＋品管組與人員 UI 斷言測試（2026-12-06，v1.89.27 第三批）：
 * 計畫檔 doc_indicator_reorg_impl_plan.md §1.3、§7、§9、§10（指標部分）。
 *
 * 1. 指標資料模型：subCategory（三值沿用文件護理指標子類）、createdDate／
 *    lastRevisionDate／lastReviewDate、notes 多筆（同文件 DocumentNote 形狀）；
 *    舊指標留空顯示 —，不回填假資料。
 * 2. 狀態映射（§10.3 草案）：草稿→--、退回→--、送審→送審中（不帶人名）、
 *    核准→送審完成，待公告、啟用→--、停用→--。
 * 3. 修審排程沿用文件 reviewScheduleText 同一公式＋同一五段顏色 class；
 *    逾期定義：修訂到期日（修訂日，無則制定日＋36 個月）＜今天且仍啟用。
 * 4. 統計卡四張（指標／新增嚴格版草稿／送審中／逾期未完成），數字跟著其他篩選變動。
 * 5. 篩選器：年份、年別、品管組、狀態、關鍵字＋搜尋按鈕，草稿化按搜尋才套用；
 *    類別篩選不做（指標皆屬護理指標類別）；子類篩選不做（2026-12-07 定案 Q2 B，
 *    清單與篩選器皆拿掉子類，子類只留在資料模型／匯入／模板解析）。
 * 6. 操作選單四項（編輯基本資料／提出審閱／發起修訂／發起廢止，v1.89.34 改標籤）＋「更多功能」分組（管理／排程／審查／
 *    結果／CAPA；「管理」深連現有編輯頁）；審閱／修訂／廢止開審查表走 reviewCases
 *   （targetKind=指標），廢止核准後狀態改停用，歷史區間資料保留查詢。
 * 7. 匯入範本加子類／制定／修訂／審閱四欄（舊欄名作別名）；錯值清空＋警告，不擋列。
 * 8. 組織架構左選組右詳情（靜態斷言）：左側清單＋新增品管組、幹部角色表、
 *    工作小組方塊、所屬單位矩陣；成員與角色表移至人員頁籤（可搜尋、點人編輯）；
 *    三個子頁籤（品管組／人員／職稱・角色・單位；v1.89.31 找回基礎清單入口），
 *    呈報鏈設定區塊亦於 v1.89.31 找回（四、呈報鏈）。
 */
import { createRequire } from "node:module";
import { existsSync, writeFileSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { ROOT } from "./lib/paths.mjs";

let pass = 0;
function check(name, fn) {
  fn();
  pass++;
  console.log(`ok - ${name}`);
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const esbuildPackage = readdirSync(resolve(ROOT, "node_modules/.pnpm")).find(
  (entry) => entry.startsWith("esbuild@"),
);
if (!esbuildPackage) throw new Error("pnpm esbuild package not found");
const { build } = await import(
  pathToFileURL(
    resolve(ROOT, "node_modules/.pnpm", esbuildPackage, "node_modules/esbuild/lib/main.js"),
  ).href,
);
writeFileSync(
  "/tmp/indicator-groups-reorg-test.ts",
  `export { INDICATOR_SUBCATEGORIES, indicatorReviewStatusText, INDICATOR_REVIEW_STATUS_OPTIONS, isIndicatorRevisionOverdue, indicatorRevisionDueDate, countIndicatorStats, formatIndicatorOwners, normalizeIndicatorNotes, addIndicatorNote, lastIndicatorNote, indicatorNoteSummary, indicatorISODate, addMonthsToISODate } from "${ROOT}/src/lib/indicators";\n` +
  `export { filterOverviewRows } from "${ROOT}/src/lib/indicatorOverview";\n` +
  `export { buildReviewCaseForIndicator, indicatorStatusAfterCaseEffect, openReviewCaseForTarget } from "${ROOT}/src/lib/reviewCases";\n` +
  `export { DOCUMENT_SUBCATEGORIES, reviewScheduleText, reviewScheduleClass, cloneTemplateSteps } from "${ROOT}/src/lib/documents";\n` +
  `export { BASIC_TEMPLATE_HEADERS, basicTemplateRows, parseBasicSheet, validateBasicRows, parseBasicImportDate, buildIndicatorExportSheets } from "${ROOT}/src/lib/import";\n` +
  `export { emptyTenSteps, emptyAuditFormValue } from "${ROOT}/src/lib/indicators";\n`,
);
await build({
  entryPoints: ["/tmp/indicator-groups-reorg-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/indicator-groups-reorg-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/indicator-groups-reorg-test.cjs")("/tmp/indicator-groups-reorg-test.cjs");

const TODAY = "2026-12-06";
const NOW = new Date(2026, 11, 6);

function makeRow(over) {
  return {
    id: over.id ?? `g1__${over.code ?? "QI-001"}`,
    code: over.code ?? "QI-001",
    name: over.name ?? "測試指標",
    groupId: over.groupId ?? "g1",
    groupName: over.groupName ?? "病房組",
    threshold: 90,
    status: over.status ?? "草稿",
    subCategory: over.subCategory ?? "",
    owners: over.owners ?? [],
    ownerDisplay: over.ownerDisplay ?? "尚未指派",
    createdDate: over.createdDate ?? "",
    lastRevisionDate: over.lastRevisionDate ?? "",
    lastReviewDate: over.lastReviewDate ?? "",
    lastNoteText: over.lastNoteText ?? "—",
    notesCount: 0,
    notes: over.notes ?? [],
    reviewWorkGroupId: over.reviewWorkGroupId ?? "",
    version: over.version ?? "v1.0",
  };
}

/* ---------------- 1. 子類三值沿用文件 ---------------- */

check("指標子類三值沿用文件 DOCUMENT_SUBCATEGORIES[護理指標]", () => {
  assert(
    JSON.stringify(lib.INDICATOR_SUBCATEGORIES) ===
      JSON.stringify(lib.DOCUMENT_SUBCATEGORIES["護理指標"]),
    `INDICATOR_SUBCATEGORIES 應等於文件護理指標子類，實為 ${JSON.stringify(lib.INDICATOR_SUBCATEGORIES)}`,
  );
  assert(
    JSON.stringify(lib.INDICATOR_SUBCATEGORIES) ===
      JSON.stringify(["結構類", "過程類", "結果類"]),
    "子類三值應為 結構類／過程類／結果類",
  );
});

/* ---------------- 2. 狀態映射（§10.3 草案） ---------------- */

check("指標狀態六態 → 審核流程三種呈現（§10.3 草案）", () => {
  assert(lib.indicatorReviewStatusText("草稿") === "--", "草稿應為 --");
  assert(lib.indicatorReviewStatusText("退回") === "--", "退回應為 --");
  assert(lib.indicatorReviewStatusText("送審") === "送審中", "送審應為 送審中（不帶人名）");
  assert(
    lib.indicatorReviewStatusText("核准") === "送審完成，待公告",
    "核准應為 送審完成，待公告（語意存疑，待使用者確認）",
  );
  assert(lib.indicatorReviewStatusText("啟用") === "--", "啟用應為 --");
  assert(lib.indicatorReviewStatusText("停用") === "--", "停用應為 --");
  assert(
    JSON.stringify(lib.INDICATOR_REVIEW_STATUS_OPTIONS) ===
      JSON.stringify(["--", "送審中", "送審完成，待公告"]),
    "狀態篩選選項應為 --／送審中／送審完成，待公告",
  );
});

/* ---------------- 3. 修審排程共用＋逾期 ---------------- */

check("修審排程沿用文件 reviewScheduleText 同一公式＋同一 class", () => {
  assert(
    lib.reviewScheduleText("2024-06-15", NOW) === "預設2026年審閱，2027年須修訂",
    "2024-06-15 修訂應顯示 預設2026年審閱，2027年須修訂",
  );
  assert(
    lib.reviewScheduleClass("2024-06-15", NOW) === "doc-schedule-review-revise",
    "2024-06-15 修訂 class 應為 doc-schedule-review-revise",
  );
  assert(lib.reviewScheduleText("", NOW) === "", "無修訂日期應顯示空白（清單顯示 —）");
  assert(lib.reviewScheduleClass("", NOW) === "", "無修訂日期 class 應為空");
});

check("修訂到期日＝修訂日期（無則制定日期）＋36 個月", () => {
  assert(
    lib.indicatorRevisionDueDate({ lastRevisionDate: "2023-01-15", createdDate: "2022-01-01" }) === "2026-01-15",
    "修訂 2023-01-15＋36 個月應為 2026-01-15",
  );
  assert(
    lib.indicatorRevisionDueDate({ lastRevisionDate: "", createdDate: "2023-06-30" }) === "2026-06-30",
    "無修訂日期時應以制定日期 2023-06-30＋36 個月為 2026-06-30",
  );
  assert(
    lib.indicatorRevisionDueDate({ lastRevisionDate: "", createdDate: "" }) === "",
    "兩日期皆無應回空字串",
  );
  assert(lib.addMonthsToISODate("2023-01-31", 1) === "2023-02-28", "月底溢位應收斂（1/31＋1 個月＝2/28）");
});

check("逾期：修訂到期日＜今天且仍啟用；草稿／送審／停用／未到期不計", () => {
  assert(
    lib.isIndicatorRevisionOverdue({ status: "啟用", lastRevisionDate: "2023-01-15", createdDate: "" }, TODAY) === true,
    "啟用且修訂到期 2026-01-15 已過，應逾期",
  );
  assert(
    lib.isIndicatorRevisionOverdue({ status: "啟用", lastRevisionDate: "2026-01-01", createdDate: "" }, TODAY) === false,
    "啟用但修訂到期 2029-01-01 未到，不應逾期",
  );
  assert(
    lib.isIndicatorRevisionOverdue({ status: "草稿", lastRevisionDate: "2023-01-15", createdDate: "" }, TODAY) === false,
    "草稿不應計逾期",
  );
  assert(
    lib.isIndicatorRevisionOverdue({ status: "停用", lastRevisionDate: "2023-01-15", createdDate: "" }, TODAY) === false,
    "停用不應計逾期",
  );
  assert(
    lib.isIndicatorRevisionOverdue({ status: "啟用", lastRevisionDate: "", createdDate: "" }, TODAY) === false,
    "無日期算不出到期日，不應計逾期",
  );
});

/* ---------------- 4. 統計卡計數 ---------------- */

const STAT_ROWS = [
  makeRow({ code: "A", status: "草稿", subCategory: "結構類" }),
  makeRow({ code: "B", status: "送審", subCategory: "過程類" }),
  makeRow({ code: "C", status: "啟用", subCategory: "結果類", lastRevisionDate: "2023-01-15" }),
  makeRow({ code: "D", status: "啟用", subCategory: "結果類", lastRevisionDate: "2026-01-01" }),
  makeRow({ code: "E", status: "核准", subCategory: "結構類" }),
  makeRow({ code: "F", status: "停用", subCategory: "過程類", lastRevisionDate: "2023-01-15" }),
];

check("統計卡計數：總數／新增嚴格版／送審中／逾期未完成", () => {
  const stats = lib.countIndicatorStats(STAT_ROWS, TODAY);
  assert(stats.total === 6, `總數應為 6，實為 ${stats.total}`);
  assert(stats.draft === 1, `新增（嚴格版 status === 草稿）應為 1，實為 ${stats.draft}`);
  assert(stats.inReview === 1, `送審中應為 1，實為 ${stats.inReview}`);
  assert(stats.overdue === 1, `逾期未完成應為 1（只有 C），實為 ${stats.overdue}`);
});

check("統計卡計數跟著其他篩選變動：先以子類過濾再計，不含狀態／逾期條件", () => {
  const subOnly = lib.filterOverviewRows(STAT_ROWS, { groupId: "", keyword: "", subCategory: "結果類" });
  const stats = lib.countIndicatorStats(subOnly, TODAY);
  assert(stats.total === 2 && stats.draft === 0 && stats.inReview === 0 && stats.overdue === 1, "只看子類「結果類」時計數應為 總數 2／新增 0／送審中 0／逾期 1");
});

/* ---------------- 5. 篩選 ---------------- */

check("篩選：子類相等比對、空值＝全部", () => {
  const rows = lib.filterOverviewRows(STAT_ROWS, { groupId: "", keyword: "", subCategory: "結構類" });
  assert(rows.length === 2 && rows.every((r) => r.subCategory === "結構類"), "子類「結構類」應只留 A、E");
  const all = lib.filterOverviewRows(STAT_ROWS, { groupId: "", keyword: "", subCategory: "" });
  assert(all.length === 6, "子類空值應為全部");
});

check("篩選：狀態用 indicatorReviewStatusText 比對（三種審核流程呈現）", () => {
  const dashed = lib.filterOverviewRows(STAT_ROWS, { groupId: "", keyword: "", status: "--" });
  assert(dashed.length === 4 && dashed.every((r) => ["A", "C", "D", "F"].includes(r.code)), "-- 應含草稿／啟用／停用（A、C、D、F）");
  const inReview = lib.filterOverviewRows(STAT_ROWS, { groupId: "", keyword: "", status: "送審中" });
  assert(inReview.length === 1 && inReview[0].code === "B", "送審中應只留 B");
  const done = lib.filterOverviewRows(STAT_ROWS, { groupId: "", keyword: "", status: "送審完成，待公告" });
  assert(done.length === 1 && done[0].code === "E", "送審完成，待公告應只留 E（核准）");
});

check("篩選：新增卡 rawStatus 嚴格版、逾期卡 overdueOnly", () => {
  const draftOnly = lib.filterOverviewRows(STAT_ROWS, { groupId: "", keyword: "", rawStatus: "草稿" });
  assert(draftOnly.length === 1 && draftOnly[0].code === "A", "rawStatus 草稿應只留 A");
  const overdueOnly = lib.filterOverviewRows(STAT_ROWS, { groupId: "", keyword: "", overdueOnly: true, todayISO: TODAY });
  assert(overdueOnly.length === 1 && overdueOnly[0].code === "C", "overdueOnly 應只留 C");
  const combined = lib.filterOverviewRows(STAT_ROWS, { groupId: "", keyword: "", subCategory: "結果類", overdueOnly: true, todayISO: TODAY });
  assert(combined.length === 1 && combined[0].code === "C", "逾期卡與其他篩選 AND：結果類＋逾期應只留 C");
});

check("負責人顯示：第一位／多位「等 N 位」／空為「尚未指派」", () => {
  assert(lib.formatIndicatorOwners([]) === "尚未指派", "無負責人應顯示 尚未指派");
  assert(lib.formatIndicatorOwners(["王小明"]) === "王小明", "一位負責人應顯示姓名");
  assert(lib.formatIndicatorOwners(["王小明", "陳大同", "林小華"]) === "王小明 等 3 位", "多位負責人應顯示「第一位 等 N 位」");
});

/* ---------------- 6. 備註多筆 ---------------- */

check("指標備註：新增附加不覆寫、清單只顯示最後一筆、空白不新增", () => {
  const first = lib.addIndicatorNote([], "第一筆備註", { id: "A001", name: "王小明" });
  assert(first.ok && first.notes.length === 1, "新增第一筆應成功");
  const second = lib.addIndicatorNote(first.notes, "第二筆備註", { id: "A001", name: "王小明" });
  assert(second.ok && second.notes.length === 2, "新增第二筆應附加、不覆寫第一筆");
  assert(lib.lastIndicatorNote(second.notes).text === "第二筆備註", "最後一筆應為第二筆");
  assert(lib.indicatorNoteSummary(second.notes) === "第二筆備註", "清單摘要應只顯示最後一筆");
  assert(lib.indicatorNoteSummary([]) === "—", "無備註摘要應為 —");
  const blank = lib.addIndicatorNote(second.notes, "   ", { id: "A001", name: "王小明" });
  assert(blank.ok === false, "空白備註不應新增");
  const normalized = lib.normalizeIndicatorNotes([{ id: "x", text: "舊備註", authorId: "A", authorName: "王", createdAt: "2026-01-01" }, { text: "" }, "not-an-object"]);
  assert(normalized.length === 1 && normalized[0].text === "舊備註", "正規化應只留有文字的備註");
});

/* ---------------- 7. 審查表案（指標） ---------------- */

const TEMPLATE_STEPS = lib.cloneTemplateSteps();

function makeIndicator(over) {
  return {
    id: over.id ?? "g1__QI-001",
    code: over.code ?? "QI-001",
    name: over.name ?? "測試指標",
    version: over.version ?? "v1.0",
    status: over.status ?? "啟用",
    groupId: over.groupId ?? "g1",
    reviewWorkGroupId: over.reviewWorkGroupId ?? "",
    subCategory: over.subCategory ?? "結果類",
  };
}

check("指標審查表案：建案待完成內容、targetKind=指標、負責組由 groupId 帶入", () => {
  const result = lib.buildReviewCaseForIndicator(
    makeIndicator({}),
    "審閱",
    { revisionContent: "", abolishReason: "", submitNote: "年度審閱", impactScope: "", alternativeDoc: "", revisionDiff: [] },
    TEMPLATE_STEPS,
    { leaderIds: ["L1"], leaderNames: ["組長"], convenerIds: ["C1"] },
    { id: "A001", name: "王小明" },
    [],
  );
  assert(result.ok && result.reviewCase, "啟用指標提審閱應成功");
  assert(result.reviewCase.targetKind === "指標", "targetKind 應為 指標");
  assert(result.reviewCase.status === "待完成內容", "新案狀態一律 待完成內容");
  assert(result.reviewCase.reviewGroupId === "g1", "負責品管組應由 groupId 帶入");
  assert(result.docStatusBefore === "啟用", "應記下提出前狀態 啟用");
});

check("指標審查表案守衛：修訂限啟用＋理由必填、廢止理由必填、重複提案擋下", () => {
  const draft = makeIndicator({ status: "草稿" });
  const reviseDraft = lib.buildReviewCaseForIndicator(
    draft, "修訂",
    { revisionContent: "改閾值", abolishReason: "", submitNote: "", impactScope: "", alternativeDoc: "", revisionDiff: [] },
    TEMPLATE_STEPS, { leaderIds: [], leaderNames: [], convenerIds: [] }, { id: "A001", name: "王小明" }, [],
  );
  assert(reviseDraft.ok === false, "草稿指標不可發起修訂");
  const reviseNoContent = lib.buildReviewCaseForIndicator(
    makeIndicator({}), "修訂",
    { revisionContent: "   ", abolishReason: "", submitNote: "", impactScope: "", alternativeDoc: "", revisionDiff: [] },
    TEMPLATE_STEPS, { leaderIds: [], leaderNames: [], convenerIds: [] }, { id: "A001", name: "王小明" }, [],
  );
  assert(reviseNoContent.ok === false, "修訂未填內容與理由應擋下");
  const abolishNoReason = lib.buildReviewCaseForIndicator(
    makeIndicator({}), "廢止",
    { revisionContent: "", abolishReason: "", submitNote: "", impactScope: "", alternativeDoc: "", revisionDiff: [] },
    TEMPLATE_STEPS, { leaderIds: [], leaderNames: [], convenerIds: [] }, { id: "A001", name: "王小明" }, [],
  );
  assert(abolishNoReason.ok === false, "廢止未填理由應擋下");
  const openCase = { targetId: "g1__QI-001", status: "待指派" };
  const dup = lib.buildReviewCaseForIndicator(
    makeIndicator({}), "審閱",
    { revisionContent: "", abolishReason: "", submitNote: "", impactScope: "", alternativeDoc: "", revisionDiff: [] },
    TEMPLATE_STEPS, { leaderIds: [], leaderNames: [], convenerIds: [] }, { id: "A001", name: "王小明" }, [openCase],
  );
  assert(dup.ok === false, "已有進行中案件時應擋重複提案");
  assert(lib.openReviewCaseForTarget("g1__QI-001", [openCase]) === openCase, "openReviewCaseForTarget 應找到進行中案件");
});

check("指標案核准生效後狀態：審閱更新審閱日、修訂更新修訂日不升版、廢止改停用", () => {
  const review = lib.indicatorStatusAfterCaseEffect(
    { type: "review", targetKind: "指標", targetId: "g1__QI-001", targetCode: "QI-001", targetName: "測試指標", revisionOfVersion: "", abolishReason: "", approvedAt: "2026-12-06" },
    "啟用",
  );
  assert(review.status === "啟用" && review.lastReviewDate === "2026-12-06", "審閱核准應恢復啟用、審閱日期＝核准日");
  const revision = lib.indicatorStatusAfterCaseEffect(
    { type: "revision", targetKind: "指標", targetId: "g1__QI-001", targetCode: "QI-001", targetName: "測試指標", revisionOfVersion: "", abolishReason: "", approvedAt: "2026-12-06" },
    "啟用",
  );
  assert(revision.status === "啟用" && revision.lastRevisionDate === "2026-12-06", "修訂核准應恢復啟用、修訂日期＝核准日（不升版）");
  const abolish = lib.indicatorStatusAfterCaseEffect(
    { type: "abolish", targetKind: "指標", targetId: "g1__QI-001", targetCode: "QI-001", targetName: "測試指標", revisionOfVersion: "", abolishReason: "不再適用", approvedAt: "2026-12-06" },
    "啟用",
  );
  assert(abolish.status === "停用", "廢止核准後狀態應改停用");
});

/* ---------------- 8. 匯入範本四欄 ---------------- */

check("匯入範本：基本資料範本加子類／制定／修訂／審閱四欄", () => {
  const headers = lib.BASIC_TEMPLATE_HEADERS;
  for (const col of ["子類", "制定日期", "修訂日期", "審閱日期"]) {
    assert(headers.includes(col), `範本標題列應含「${col}」`);
  }
  const rows = lib.basicTemplateRows();
  assert(rows[0].length === 9, `範本標題列應為 9 欄，實為 ${rows[0].length}`);
  assert(rows[1][5] === "結果類" && rows[1][6] === "2026-01-05", "範例列應帶子類與制定日期");
});

check("匯入解析：舊欄名作別名（子類別／制定日／修訂日／審閱日）", () => {
  const parsed = lib.parseBasicSheet([
    ["組別", "編號", "指標名稱", "閾值(%)", "負責人", "子類別", "制定日", "修訂日", "審閱日"],
    ["病房組", "QI-001", "手部衛生遵從率", "90", "A12345", "過程類", "2026/1/5", "2026-02-01", ""],
  ]);
  assert(parsed.headerErrors.length === 0, `別名標題列不應報錯：${parsed.headerErrors.join("；")}`);
  assert(parsed.data.length === 1, "應解析出 1 列");
  assert(parsed.data[0].subCategoryRaw === "過程類", "子類別別名應對到子類");
  assert(parsed.data[0].createdDateRaw === "2026/1/5", "制定日別名應對到制定日期原文");
});

check("匯入驗證：子類／日期錯值清空＋警告，不擋列；斜線日期正規化", () => {
  const ctx = {
    groupByName: new Map([["病房組", "g1"]]),
    existingCodes: new Set(),
    staffHas: () => true,
    staffLoaded: true,
  };
  const parsed = lib.parseBasicSheet([
    ["組別", "編號", "指標名稱", "閾值(%)", "負責人", "子類", "制定日期", "修訂日期", "審閱日期"],
    ["病房組", "QI-001", "手部衛生遵從率", "90", "A12345", "亂填的子類", "2026/1/5", "2026-13-40", "2026-02-01"],
  ]);
  const results = lib.validateBasicRows(parsed.data, ctx);
  assert(results.length === 1 && results[0].ok === true, "子類／日期錯值不應擋列");
  assert(results[0].values.subCategory === "", "錯的子類應清空");
  assert(results[0].values.createdDate === "2026-01-05", "斜線制定日期應正規化為 YYYY-MM-DD");
  assert(results[0].values.lastRevisionDate === "", "無效修訂日期應清空");
  assert(results[0].values.lastReviewDate === "2026-02-01", "有效審閱日期應保留");
  assert(results[0].warnings.length === 2, `應有 2 則警告（子類＋修訂日期），實為 ${results[0].warnings.length}`);
  assert(lib.parseBasicImportDate("2026/1/5") === "2026-01-05", "parseBasicImportDate 應認斜線日期");
  assert(lib.parseBasicImportDate("2026-02-30") === "", "無效日期應回空字串");
});

check("匯出：基本資料表含子類／三日期欄", () => {
  const sheets = lib.buildIndicatorExportSheets({
    groupName: "病房組",
    code: "QI-001",
    name: "手部衛生遵從率",
    threshold: 90,
    owners: ["A12345"],
    subCategory: "結果類",
    createdDate: "2026-01-05",
    lastRevisionDate: "",
    lastReviewDate: "2026-02-01",
    tenSteps: lib.emptyTenSteps(),
    audit: lib.emptyAuditFormValue(),
  });
  const basic = sheets.find((s) => s.name === "基本資料");
  assert(basic, "匯出應含基本資料表");
  assert(basic.rows[0].includes("子類") && basic.rows[0].includes("制定日期"), "匯出基本資料標題列應含子類／制定日期");
  assert(basic.rows[1][5] === "結果類" && basic.rows[1][6] === "2026-01-05" && basic.rows[1][8] === "2026-02-01", "匯出基本資料列應帶子類與三日期");
});

/* ---------------- 9. 指標管理頁接線（靜態） ---------------- */

check("指標管理頁：11 欄順序（無子類）、統計卡、五篩選草稿化、搜尋按鈕", () => {
  const page = readFileSync(resolve(ROOT, "src/features/IndicatorOverviewPage.tsx"), "utf8");
  const heads = ["編號", "名稱", "負責單位", "負責人", "制定日期", "修訂日期", "審閱日期", "修審排程", "狀態", "備註", "操作"];
  let lastAt = -1;
  for (const h of heads) {
    // v1.89.62：操作欄加凍結 class（<th className="indicator-overview-col-actions">），
    // 表頭仍為 11 欄、順序不變；比對時容許 th 帶屬性。
    const m = page.match(new RegExp(`<th(\\s[^>]*)?>${h}</th>`));
    const at = m?.index ?? -1;
    assert(at > lastAt, `清單表頭應依序含「${h}」欄（11 欄）`);
    lastAt = at;
  }
  assert(!page.includes("<th>子類</th>"), "清單不應再有「子類」欄");
  assert(!page.includes("<dt>子類</dt>"), "手機卡片版不應再有「子類」欄");
  assert(page.includes('className="doc-stats"'), "指標管理頁上方應有四張統計卡（沿用 doc-stats）");
  assert(page.includes("onStatCardClick"), "點卡應設對應篩選＋自動搜尋");
  assert(page.includes("countIndicatorStats"), "統計卡計數應走 countIndicatorStats");
  assert(page.includes("groupDraft") && page.includes("statusDraft"), "品管組／狀態篩選應草稿化");
  assert(!page.includes("subCategoryDraft"), "子類篩選草稿應已移除");
  assert(!page.includes("setSubCategoryFilter"), "子類篩選 applied 應已移除");
  // v1.89.29：篩選列右上角「搜尋」按鈕已去除（與文件管理 v1.89.28 同版式）；
  // 唯一搜尋按鈕是關鍵字旁 FilterSearchField 的長方形按鈕（onSearch=runSearch）。
  assert(!page.includes('{loading ? "載入中…" : "搜尋"}'), "篩選列右上角不應再有「搜尋」按鈕");
  assert(page.includes("onSearch={runSearch}"), "關鍵字旁「搜尋」按鈕應保留（FilterSearchField onSearch=runSearch）");
  assert(page.includes("清除篩選") && page.includes("setAppliedOverdueOnly(false)"), "清除篩選應一併清逾期旗標");
  assert(page.includes('label="品管組"'), "篩選列應有品管組下拉");
  assert(!page.includes('label="子類"'), "篩選列不應再有子類下拉");
  assert(page.includes("INDICATOR_REVIEW_STATUS_OPTIONS"), "狀態下拉應為 INDICATOR_REVIEW_STATUS_OPTIONS");
  assert(page.includes("reviewScheduleText(row.lastRevisionDate, row.createdDate)"), "修審排程格應沿用文件 reviewScheduleText（無修訂日以制定日期 fallback，v1.89.34）");
  assert(page.includes("reviewScheduleClass(row.lastRevisionDate, row.createdDate)"), "修審排程格應套同一五段顏色 class（無修訂日以制定日期 fallback，v1.89.34）");
  assert(page.includes("indicatorReviewStatusText"), "狀態格應以 indicatorReviewStatusText 呈現");
  assert(page.includes('{row.createdDate || "—"}'), "制定日期空值應顯示 —");
  assert(page.includes("formatIndicatorOwners"), "負責人欄應走 formatIndicatorOwners（空為「尚未指派」，多位「等 N 位」）");
  assert(page.includes("row.ownerDisplay"), "負責人欄應顯示 ownerDisplay（職編反查姓名後的多位格式）");
});

check("指標管理頁：操作選單四項＋更多功能分組、備註 Modal、審查表 Modal", () => {
  const page = readFileSync(resolve(ROOT, "src/features/IndicatorOverviewPage.tsx"), "utf8");
  for (const label of ['label: "編輯基本資料"', 'label: "提出審閱"', 'label: "發起修訂"', 'label: "發起廢止"']) {
    assert(page.includes(label), `操作選單應含${label}`);
  }
  assert(page.includes('group: "更多功能"'), "現況五項應收進「更多功能」分組");
  assert(page.includes('label: ACTION_LABELS[action]'), "更多功能分組應含管理／排程／審查／結果／CAPA");
  assert(page.includes("buildReviewCaseForIndicator"), "審閱／修訂／廢止應走 buildReviewCaseForIndicator（targetKind=指標）");
  assert(page.includes("openReviewCaseForTarget(row.id, approvalCases)"), "應以 openReviewCaseForTarget 擋重複提案");
  assert(page.includes("只有啟用中的指標可以發起修訂"), "修訂守衛應限啟用中指標");
  assert(page.includes("addIndicatorNote"), "備註新增應走 addIndicatorNote（多筆歷史）");
  assert(page.includes("歷史備註"), "備註 Modal 應顯示歷史備註");
  assert(page.includes("Pencil"), "備註格應有鉛筆按鈕開 Modal");
  // v1.89.67：提案 Modal 標題改為示意圖 1 的「發起＋種類」（原「提出＋種類＋審查表」）。
  assert(page.includes("`發起${reviewFormTarget.kind}`"), "審查表 Modal 標題應含提出種類");
  assert(page.includes('status: "送審"'), "送出審查表後指標狀態應改送審");
});

check("操作選單分組：RowActionMenu 支援 group 標題", () => {
  const ui = readFileSync(resolve(ROOT, "src/components/ui.tsx"), "utf8");
  assert(ui.includes("group?: string"), "RowActionMenuItem 應有 group 欄位");
  assert(ui.includes("row-action-menu-group"), "選單應渲染分組標題");
  const css = readFileSync(resolve(ROOT, "src/styles/shared-components.css"), "utf8");
  assert(css.includes(".row-action-menu-group"), "CSS 應有 .row-action-menu-group");
  assert(css.includes(".indicator-overview-status.is-review"), "CSS 應有送審中徽章樣式");
  assert(css.includes(".indicator-overview-status.is-done"), "CSS 應有送審完成徽章樣式");
  assert(css.includes(".indicator-overview-note"), "CSS 應有備註格樣式");
});

/* ---------------- 10. 指標基本資料表單與儲存（靜態） ---------------- */

check("指標基本資料表單：子類下拉＋三日期欄，儲存／批次／匯出皆帶新欄位", () => {
  const page = readFileSync(resolve(ROOT, "src/features/IndicatorsPage.tsx"), "utf8");
  // v1.89.50：指標子類改讀指標管理設定（不再沿用文件「護理指標」子類）。
  assert(page.includes('label="子類（指標管理設定）"'), "基本資料表單應有子類下拉");
  assert(page.includes("indicatorSubCategories"), "子類下拉選項應為指標管理設定值");
  assert(page.includes('label className="field-label">制定日期<'), "基本資料表單應有制定日期欄");
  assert(page.includes('label className="field-label">修訂日期<'), "基本資料表單應有修訂日期欄");
  assert(page.includes('label className="field-label">審閱日期<'), "基本資料表單應有審閱日期欄");
  assert(page.includes("subCategory: form.subCategory,"), "儲存 base 應含子類");
  assert(page.includes("createdDate: form.createdDate,"), "儲存 base 應含制定日期");
  assert(page.includes("lastRevisionDate: form.lastRevisionDate,"), "儲存 base 應含修訂日期");
  assert(page.includes("lastReviewDate: form.lastReviewDate,"), "儲存 base 應含審閱日期");
  assert(page.includes("subCategory: row.subCategory,"), "批次儲存應含子類");
  assert(page.includes("row.subCategory = v.subCategory;"), "基本資料匯入應把子類帶入批次列");
  assert(page.includes("row.subCategory = bv.subCategory;"), "4 表匯入應把子類帶入批次列");
  assert(page.includes("subCategory: form.subCategory,"), "匯出應含子類");
  assert(page.includes("indicatorISODate(data.createdDate)"), "讀取舊指標日期應以 indicatorISODate 驗證（非法值留空）");
});

/* ---------------- 11. 待我審核：指標案生效套用（靜態） ---------------- */

check("待我審核：指標案核准生效套用（審閱／修訂／廢止）＋退回恢復", () => {
  const page = readFileSync(resolve(ROOT, "src/features/MyReviewPage.tsx"), "utf8");
  assert(page.includes("indicatorStatusAfterCaseEffect"), "核准生效應走 indicatorStatusAfterCaseEffect");
  assert(page.includes('effect.targetKind === "指標"'), "applyEffect 應接指標案分支");
  assert(page.includes('doc(getFirebaseDb(), "indicators", target.id)'), "指標案生效應寫回 indicators 主檔");
  assert(page.includes("歷史區間資料保留查詢"), "廢止核准訊息應註明歷史區間資料保留查詢");
  assert(!page.includes("指標案的生效套用尚未實作"), "指標案未套用的佔位文字應已移除");
  assert(page.includes('reviewCase.targetKind === "指標"'), "applyReturn 應接指標案退回恢復");
});

/* ---------------- 12. 組織架構左選組右詳情（靜態） ---------------- */

check("組織架構：左選組右詳情版式、新增品管組、所屬單位", () => {
  const tab = readFileSync(resolve(ROOT, "src/features/groups/tabs/OrgStructureTab.tsx"), "utf8");
  assert(tab.includes('className="org-layout"'), "組織架構頁籤應為左選組右詳情版式（org-layout）");
  assert(tab.includes('className="org-side panel"'), "左側應為品管組清單（org-side）");
  assert(tab.includes("org-side-item"), "左側清單每組應可點選切換");
  // 2026-12-06：左側說明改為「工作小組N個，成員N人」，下方註「共 N 個品管組」
  assert(tab.includes("工作小組{counts.workGroups}個，成員{counts.members}人"), "左側清單應顯示「工作小組N個，成員N人」");
  assert(tab.includes("共 {groups.length} 個品管組"), "左側下方應註「共 N 個品管組」");
  assert(tab.includes("新增品管組"), "左側應有「新增品管組」按鈕");
  assert(tab.includes("openGroupCreate"), "新增品管組應開建立表單");
  assert(tab.includes('className="org-detail"'), "右側應為詳情區（org-detail）");
  // 2026-12-06：幹部三卡改為角色表（OrgRoleTable），工作小組一個小組一個方塊
  assert(tab.includes('className="panel org-block-officers"'), "幹部應為淡藍方塊");
  assert(tab.includes("OrgRoleTable"), "幹部／工作小組應共用角色表（OrgRoleTable）");
  assert(tab.includes('className="org-workgroup"'), "工作小組應為一個小組一個方塊");
  assert(tab.includes("所屬單位"), "右側應有所屬單位");
  assert(tab.includes("org-unit-matrix"), "所屬單位應為矩陣呈現");
  // v1.89.44 1 B：呈報鏈 UI 已自品管組頁拿掉（資料欄位與審查流程讀取保留）。
  // 檔案頭註解會說明移除事由，故只掃描元件本體（OrgStructureTab 起）。
  const tabBody = tab.slice(tab.indexOf("export function OrgStructureTab"));
  assert(!tab.includes("成員與角色表"), "成員與角色表應已移至人員頁");
  assert(!tabBody.includes("四、呈報鏈"), "「四、呈報鏈」區塊應已拿掉");
  assert(!tab.includes("ReportChainEditor"), "呈報鏈編輯器應已自品管組頁移除");
  assert(tab.includes("gname-chip"), "右側表頭應有組名徽章");
  assert(tab.includes("編輯品管組"), "右側表頭應有「編輯品管組」按鈕");
  // 2026-12-06：組織架構說明文字與派案連動說明已刪除
  assert(!tab.includes("派案連動"), "派案連動說明應已刪除");
  assert(!tab.includes("底層沿用人員 memberships"), "組織架構說明文字應已刪除");
  assert(!tab.includes('label="品管組"'), "上方下拉選組應已改為左側清單（不再有品管組下拉）");
  const css = readFileSync(resolve(ROOT, "src/styles/shared-components.css"), "utf8");
  assert(css.includes(".org-layout") && css.includes(".org-side-item.is-selected"), "CSS 應有 org-layout 與左選組選中態");
  assert(css.includes(".org-block-officers") && css.includes(".org-block-workgroups") && css.includes(".org-block-units"), "CSS 應有三方塊淡色樣式");
  // 人員頁：全員清單與角色總覽（一人多列），可搜尋、點人編輯
  const people = readFileSync(resolve(ROOT, "src/features/groups/tabs/PeopleTab.tsx"), "utf8");
  assert(people.includes("成員與角色表") || people.includes("全員清單與角色總覽"), "人員頁應為全員清單與角色總覽");
  assert(people.includes("openUserEdit"), "人員頁點人應可編輯該人");
});

check("五個頁籤：品管組／單位／人員／角色／職稱（v1.89.49，合併回單一入口頁內五頁籤）", () => {
  const page = readFileSync(resolve(ROOT, "src/features/GroupsPage.tsx"), "utf8");
  assert(page.includes('role="tablist"'), "殼應有頁籤列");
  assert(page.includes('orgTab === "groups"'), "應有「品管組」頁籤分支");
  assert(page.includes('orgTab === "people"'), "應有「人員」頁籤分支");
  assert(page.includes('orgTab === "units"'), "應有「單位」頁籤分支");
  assert(page.includes('orgTab === "roles"'), "應有「角色」頁籤分支");
  assert(page.includes('orgTab === "titles"'), "應有「職稱」頁籤分支");
  assert(page.includes("<OrgStructureTab ctx={ctx} />"), "品管組頁籤應掛組織架構");
  assert(page.includes("<PeopleTab ctx={ctx} />"), "人員頁籤應掛全員清單與角色總覽");
  assert(page.includes("<TitlesTab ctx={ctx} />"), "職稱頁籤應掛職稱主檔清單");
  assert(page.includes("<RolesTab ctx={ctx} />"), "角色頁籤應掛角色主檔清單");
  assert(page.includes("<UnitsTab ctx={ctx} />"), "單位頁籤應掛單位主檔清單");
  for (const f of ["PeoplePage.tsx", "TitlesPage.tsx", "RolesPage.tsx", "UnitsPage.tsx"]) {
    assert(!existsSync(resolve(ROOT, `src/features/${f}`)), `五獨立頁已合併，${f} 應已刪除`);
  }
});

/* ---------------- 13. 規則層與雙寫層 ---------------- */

check("規則層與雙寫層：indicators 寫入為通用規則（無欄位白名單），新欄位不需改 rules；雙寫走 db.ts 通用出口", () => {
  const rules = readFileSync(resolve(ROOT, "firestore.rules"), "utf8");
  assert(rules.includes("match /indicators/{id}"), "firestore.rules 應有 indicators 規則");
  assert(rules.includes("allow write: if isGanShi();"), "indicators 寫入應為通用 isGanShi（無欄位白名單，新欄位直接放行）");
  const db = readFileSync(resolve(ROOT, "src/lib/db.ts"), "utf8");
  assert(db.includes("dualOn()") && db.includes("dual.setDoc"), "指標寫入應走 db.ts 雙寫通用出口（新欄位隨 setDoc／updateDoc 雙寫，不需改雙寫層）");
});

console.log(`\nPASS ${pass} checks`);
