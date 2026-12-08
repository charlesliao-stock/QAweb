/**
 * 文件管理清單重整斷言測試（2026-12-06，v1.89.27 第一批：只做文件清單部分）：
 * 計畫檔 doc_indicator_reorg_impl_plan.md §1.1、§2、§9、§10（文件部分），
 * 另以任務書的使用者最新定案為準（中間三段加「預設」前綴、卡片數字跟篩選變動）。
 *
 * 1. 修審排程五段文字（中間三段含「預設」前綴）＋顏色 class（獨立 class，不用 inline style）。
 * 2. 類別欄（2026-12-07，取代舊子類欄）：清單第 1 欄（編號之前），文件大類，
 *    可排序，空值顯示 —（靜態斷言＋排序鍵）；子類不再是清單欄位。
 * 3. 統計卡計數：總數／新增（嚴格版 status === 草稿）／送審中／逾期未完成
 *    （定義一：修訂到期日 < 今天且狀態正式）；計數跟著其他篩選條件變動
 *    （類別／子類／品管組／關鍵字過濾後計，但不含狀態／逾期條件本身）。
 * 4. 七篩選：子類依類別連動（切類別清空子類草稿、無子類時停用）、狀態下拉改
 *    三種審核流程呈現（documentReviewStatusText 比對）、七篩選統一草稿化按
 *    搜尋才套用、清除篩選一併清草稿＋applied＋逾期旗標＋卡片選中態。
 */
import { createRequire } from "node:module";
import { writeFileSync, readFileSync, readdirSync } from "node:fs";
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
  "/tmp/documents-list-reorg-test.ts",
  `export { reviewScheduleText, reviewScheduleClass, documentReviewStatusText, filterGuidelineDocs, countDocStats, isDocRevisionOverdue, emptyGuidelineDoc, resolveSubCategories, DOCUMENT_SUBCATEGORIES } from "${ROOT}/src/lib/documents";\n`,
);
await build({
  entryPoints: ["/tmp/documents-list-reorg-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/documents-list-reorg-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/documents-list-reorg-test.cjs")("/tmp/documents-list-reorg-test.cjs");

const TODAY = "2026-12-06";
const NOW = new Date(2026, 11, 6);

function makeDoc(over) {
  const base = lib.emptyGuidelineDoc();
  return {
    ...base,
    id: over.id ?? `doc-${over.code}`,
    code: over.code ?? "",
    name: over.name ?? "測試文件",
    category: over.category ?? "照護標準",
    subCategory: over.subCategory ?? "",
    ownerUnit: over.ownerUnit ?? "9B",
    ownerName: over.ownerName ?? "王小明",
    announceDate: over.announceDate ?? "",
    lastRevisionDate: over.lastRevisionDate ?? "",
    lastReviewDate: over.lastReviewDate ?? "",
    status: over.status ?? "草稿",
    reviewGroupId: over.reviewGroupId ?? "",
    approvalSteps: over.approvalSteps ?? [],
    createdAt: "",
    updatedAt: "",
    createdBy: "",
    updatedBy: "",
  };
}

/* ---------------- 1. 修審排程：五段文字＋顏色 class ---------------- */

check("修審排程五段文字：中間三段含「預設」前綴，首段與空白段不加", () => {
  assert(lib.reviewScheduleText("2022-05-15", NOW) === "2026年10月必須完成修訂", "D>=4 不加預設");
  assert(lib.reviewScheduleText("2023-08-10", NOW) === "2026年必須修訂", "D>=3+7/12 應為「2026年必須修訂」（示意圖此段不加預設）");
  assert(lib.reviewScheduleText("2024-06-15", NOW) === "預設2026年審閱，2027年須修訂", "D>=2+7/12 應為「預設2026年審閱，2027年須修訂」");
  assert(lib.reviewScheduleText("2025-09-01", NOW) === "預設2026-2027年審閱", "D>=1+7/12 應為「預設2026-2027年審閱」（示意圖用連字號）");
  assert(lib.reviewScheduleText("2026-03-15", NOW) === "預設2027年審閱", "D>=7/12 應為「預設2027年審閱」");
  assert(lib.reviewScheduleText("", NOW) === "", "無修訂日期回空白");
  assert(lib.reviewScheduleText("不是日期", NOW) === "", "無效日期回空白");
});

check("修審排程顏色 class：五段各有獨立 class，空白段回空字串", () => {
  assert(lib.reviewScheduleClass("2022-05-15", NOW) === "doc-schedule-overdue", "D>=4 應為 doc-schedule-overdue（粉紅底紅字）");
  assert(lib.reviewScheduleClass("2023-08-10", NOW) === "doc-schedule-must-revise", "D>=3+7/12 應為 doc-schedule-must-revise（紅字）");
  assert(lib.reviewScheduleClass("2024-06-15", NOW) === "doc-schedule-review-revise", "D>=2+7/12 應為 doc-schedule-review-revise（橘色）");
  assert(lib.reviewScheduleClass("2025-09-01", NOW) === "doc-schedule-review-2y", "D>=1+7/12 應為 doc-schedule-review-2y（藍色）");
  assert(lib.reviewScheduleClass("2026-03-15", NOW) === "doc-schedule-review-1y", "D>=7/12 應為 doc-schedule-review-1y（綠色）");
  assert(lib.reviewScheduleClass("", NOW) === "", "無修訂日期 class 應為空");
  assert(lib.reviewScheduleClass("不是日期", NOW) === "", "無效日期 class 應為空");
});

check("修審排程文字與 class 一致：有文字必有 class、無文字必無 class", () => {
  for (const date of ["2022-05-15", "2023-08-10", "2024-06-15", "2025-09-01", "2026-03-15", "", "不是日期"]) {
    const hasText = lib.reviewScheduleText(date, NOW) !== "";
    const hasClass = lib.reviewScheduleClass(date, NOW) !== "";
    assert(hasText === hasClass, `「${date}」文字與 class 有無應一致`);
  }
});

/* ---------------- 2. 類別欄（2026-12-07：子類欄改為類別欄，移至第一欄） ---------------- */

check("類別欄：清單第 1 欄（編號之前），可排序，空值顯示 —", () => {
  const page = readFileSync(resolve(ROOT, "src/features/DocumentsPage.tsx"), "utf8");
  assert(page.includes('<SortTh label="類別" k="category"'), "清單表頭應有可排序的「類別」欄");
  // 類別欄在編號欄之前、名稱欄之前（以表頭 SortTh 為準）
  const catAt = page.indexOf('<SortTh label="類別"');
  const codeAt = page.indexOf('<SortTh label="編號"');
  const nameAt = page.indexOf('<SortTh label="名稱"');
  assert(catAt > 0 && catAt < codeAt && codeAt < nameAt, "類別欄位置應在編號之前、名稱之前");
  assert(!page.includes('<SortTh label="子類"'), "清單不應再有「子類」欄");
  assert(page.includes("category: (row) => row.category"), "排序鍵應含 category");
  assert(page.includes('type SortKey = "code" | "name" | "category"'), "SortKey 型別應含 category");
  assert(page.includes('{item.category || "—"}'), "類別空值應顯示 —");
  assert(page.includes("表格共 12 欄"), "表格應為 12 欄（類別、編號、名稱、負責單位、負責人、制定日期、修訂日期、審閱日期、修審排程、狀態、備註、操作）");
});

check("子類來源沿用現有 resolveSubCategories／DOCUMENT_SUBCATEGORIES", () => {
  const page = readFileSync(resolve(ROOT, "src/features/DocumentsPage.tsx"), "utf8");
  // v1.89.50：子類對照改為依文件類別標籤解析（resolveDocumentSubCategories，
  // 底層仍沿用 resolveSubCategories／DOCUMENT_SUBCATEGORIES 預設值）。
  assert(page.includes("resolveDocumentSubCategories"), "清單子類來源應依文件類別標籤解析");
  assert(JSON.stringify(lib.DOCUMENT_SUBCATEGORIES["照護標準"]) === JSON.stringify(["專科", "技術", "管路"]), "照護標準預設子類應為 專科／技術／管路");
  assert(JSON.stringify(lib.resolveSubCategories(null)["護理技術"]) === JSON.stringify([]), "護理技術預設無子類");
  assert(lib.resolveSubCategories({ "照護標準": ["專科"] })["照護標準"].join("、") === "專科", "管理值有該類別 key 時應以管理值為準");
});

/* ---------------- 3. 統計卡計數 ---------------- */

const STAT_DOCS = [
  makeDoc({ code: "A", status: "草稿", category: "照護標準", subCategory: "專科" }),
  makeDoc({ code: "B", status: "送審中", category: "護理技術", subCategory: "" }),
  makeDoc({ code: "C", status: "正式", category: "照護標準", subCategory: "技術", announceDate: "2023-01-01" }),
  makeDoc({ code: "D", status: "正式", category: "照護標準", subCategory: "管路", announceDate: "2025-01-01", lastRevisionDate: "2026-01-01" }),
  makeDoc({ code: "E", status: "廢止", category: "照護標準", subCategory: "專科", announceDate: "2023-01-01" }),
];

check("逾期定義一：修訂到期日 < 今天且狀態正式；草稿／廢止／未到期不計", () => {
  // C：無修訂日期，修訂到期＝制定日 2023-01-01＋36 個月＝2026-01-01 < 2026-12-06，且正式 → 逾期
  assert(lib.isDocRevisionOverdue(STAT_DOCS[2], TODAY) === true, "C 正式且修訂到期 2026-01-01 已過，應逾期");
  // D：修訂 2026-01-01＋36 個月＝2029-01-01，未到期 → 不逾期
  assert(lib.isDocRevisionOverdue(STAT_DOCS[3], TODAY) === false, "D 修訂到期 2029-01-01 未到，不應逾期");
  // E：同 C 的日期但已廢止 → 不逾期
  assert(lib.isDocRevisionOverdue(STAT_DOCS[4], TODAY) === false, "E 已廢止，不應計逾期");
  // A：草稿 → 不逾期
  assert(lib.isDocRevisionOverdue(STAT_DOCS[0], TODAY) === false, "A 草稿，不應計逾期");
});

check("統計卡計數：總數／新增嚴格版／送審中／逾期未完成", () => {
  const stats = lib.countDocStats(STAT_DOCS, TODAY);
  assert(stats.total === 5, `總數應為 5，實為 ${stats.total}`);
  assert(stats.draft === 1, `新增（嚴格版 status === 草稿）應為 1，實為 ${stats.draft}`);
  assert(stats.inReview === 1, `送審中應為 1，實為 ${stats.inReview}`);
  assert(stats.overdue === 1, `逾期未完成應為 1（只有 C），實為 ${stats.overdue}`);
});

check("統計卡計數跟著其他篩選變動：先以類別／子類過濾再計，不含狀態／逾期條件", () => {
  const techOnly = lib.filterGuidelineDocs(STAT_DOCS, { keyword: "", category: "護理技術", status: "", subCategory: "" });
  const techStats = lib.countDocStats(techOnly, TODAY);
  assert(techStats.total === 1 && techStats.draft === 0 && techStats.inReview === 1 && techStats.overdue === 0, "只看護理技術時計數應為 總數 1／新增 0／送審中 1／逾期 0");
  const subOnly = lib.filterGuidelineDocs(STAT_DOCS, { keyword: "", category: "", status: "", subCategory: "專科" });
  const subStats = lib.countDocStats(subOnly, TODAY);
  assert(subStats.total === 2 && subStats.draft === 1 && subStats.overdue === 0, "只看子類「專科」時計數應為 總數 2／新增 1／逾期 0（廢止 E 不計逾期）");
});

/* ---------------- 4. 七篩選 ---------------- */

check("篩選：子類相等比對、空值＝全部", () => {
  const rows = lib.filterGuidelineDocs(STAT_DOCS, { keyword: "", category: "", status: "", subCategory: "專科" });
  assert(rows.length === 2 && rows.every((r) => r.subCategory === "專科"), "子類「專科」應只留 A、E");
  const all = lib.filterGuidelineDocs(STAT_DOCS, { keyword: "", category: "", status: "", subCategory: "" });
  assert(all.length === 5, "子類空值應為全部");
});

check("篩選：狀態用 documentReviewStatusText 比對（三種審核流程呈現）", () => {
  const pending = makeDoc({ code: "F", status: "正式", announceDate: "" });
  const rows = [...STAT_DOCS, pending];
  const dashed = lib.filterGuidelineDocs(rows, { keyword: "", category: "", status: "--", subCategory: "" });
  assert(dashed.some((r) => r.code === "A") && dashed.some((r) => r.code === "C") && dashed.some((r) => r.code === "E"), "-- 應含草稿／正式（已公告）／廢止");
  assert(!dashed.some((r) => r.code === "F"), "-- 不應含送審完成，待公告（正式但制定日期未填）");
  const inReview = lib.filterGuidelineDocs(rows, { keyword: "", category: "", status: "送審中", subCategory: "" });
  assert(inReview.length === 1 && inReview[0].code === "B", "送審中應只留 B（前綴比對，含「送審中：待○○○確認」）");
  const done = lib.filterGuidelineDocs(rows, { keyword: "", category: "", status: "送審完成，待公告", subCategory: "" });
  assert(done.length === 1 && done[0].code === "F", "送審完成，待公告應只留 F");
});

check("篩選：新增卡 rawStatus 嚴格版、逾期卡 overdueOnly", () => {
  const draftOnly = lib.filterGuidelineDocs(STAT_DOCS, { keyword: "", category: "", status: "", subCategory: "", rawStatus: "草稿" });
  assert(draftOnly.length === 1 && draftOnly[0].code === "A", "rawStatus 草稿應只留 A（不含正式／廢止的 --）");
  const overdueOnly = lib.filterGuidelineDocs(STAT_DOCS, { keyword: "", category: "", status: "", subCategory: "", overdueOnly: true, todayISO: TODAY });
  assert(overdueOnly.length === 1 && overdueOnly[0].code === "C", "overdueOnly 應只留 C");
  const combined = lib.filterGuidelineDocs(STAT_DOCS, { keyword: "", category: "照護標準", status: "", subCategory: "技術", overdueOnly: true, todayISO: TODAY });
  assert(combined.length === 1 && combined[0].code === "C", "逾期卡與其他篩選 AND：照護標準＋技術＋逾期應只留 C");
});

/* ---------------- 5. 七篩選接線（靜態） ---------------- */

check("七篩選接線：子類連動、狀態三種、草稿套用、搜尋按鈕、清除篩選、統計卡", () => {
  const page = readFileSync(resolve(ROOT, "src/features/DocumentsPage.tsx"), "utf8");
  // 子類草稿＋applied
  assert(page.includes("subCategoryFilter") && page.includes("appliedSubCategory"), "應有子類草稿 subCategoryFilter 與 appliedSubCategory");
  // 切類別清空子類草稿
  assert(page.includes('setCategoryFilter(event.target.value); setSubCategoryFilter("")'), "切換類別時應清空子類草稿");
  // 該類別無子類時停用
  assert(page.includes("filterSubCategories.length === 0"), "該類別無子類時子類下拉應停用");
  // 狀態下拉三種審核流程呈現
  assert(page.includes('DOCUMENT_REVIEW_STATUS_OPTIONS'), "狀態下拉應改三種審核流程呈現");
  assert(page.includes('"--", "送審中", "送審完成，待公告"'), "狀態選項應為 --／送審中／送審完成，待公告");
  // 七篩選統一草稿化，按搜尋才套用
  assert(page.includes("setAppliedSubCategory(values.subCategory)"), "runSearch 應一次寫入子類 applied");
  // 2026-12-06：篩選列右上角的搜尋按鈕已去除，只留關鍵字欄旁的搜尋按鈕（FilterSearchField onSearch → runSearch）
  assert(!page.includes('disabled={loading}>{loading ? "載入中…" : "搜尋"}'), "篩選列右上角不應再有搜尋按鈕");
  assert(page.includes("onSearch={() => void runSearch()}"), "關鍵字欄旁的搜尋按鈕應保留（onSearch → runSearch）");
  // 篩選標籤依示意圖：類別／品管組；狀態 -- 顯示為「--尚未送審」（值仍為 --）
  assert(page.includes('label="類別"'), "類別篩選標籤應為「類別」");
  assert(page.includes('label="品管組"'), "品管組篩選標籤應為「品管組」");
  assert(page.includes('item === "--" ? "--尚未送審" : item'), "狀態 -- 選項應顯示為「--尚未送審」");
  // 狀態藥丸：送審中藍藥丸、送審完成待公告綠藥丸、-- 灰字；審查表案進行中以案內關卡找待審者
  assert(page.includes('className="capa-pill blue"'), "送審中狀態應為藍藥丸");
  assert(page.includes('className="capa-pill green"'), "送審完成，待公告狀態應為綠藥丸");
  assert(page.includes("documentReviewStatusText(item, openCase?.approvalSteps)"), "狀態文字應以審查表案內關卡為準");
  // 廢止為紅字操作；送審中列點審閱／修訂／廢止先彈提示、導向待我審核
  assert(page.includes("pendingCasePrompt"), "送審中重提應先彈提示（pendingCasePrompt）");
  assert(page.includes("onGoToReview"), "提示應可導向待我審核（onGoToReview）");
  assert(page.includes("danger: true"), "廢止操作應為紅字（danger）");
  assert(!page.includes('label: "先到「待我審核」追蹤"'), "不應再有停用的假追蹤選項");
  // 備註鉛筆按鈕（示意圖）：清單備註旁為鉛筆 icon 按鈕
  assert(page.includes("<Pencil size={14} />"), "備註旁應為鉛筆按鈕");
  // 清除篩選一併清草稿＋applied＋逾期旗標＋卡片選中態（rawStatus／overdueOnly）
  assert(page.includes("setAppliedOverdueOnly(false)") && page.includes('setAppliedRawStatus("")'), "清除篩選應一併清 overdueOnly 與 rawStatus（卡片選中態）");
  assert(page.includes("setSubCategoryFilter(\"\")"), "清除篩選應清子類草稿");
  // 統計卡四張＋點卡
  assert(page.includes('className="doc-stats"'), "文件管理頁上方應有四張統計卡（doc-stats）");
  assert(page.includes("onStatCardClick"), "點卡應設對應篩選＋自動搜尋");
  assert(page.includes("is-selected"), "卡片應有選中態");
  assert(page.includes("appliedOverdueOnly"), "逾期卡應設 overdueOnly 旗標");
  // 只看正式文件勾選保留在篩選列末
  assert(page.includes("只看正式文件"), "「只看正式文件」勾選應保留在篩選列末");
  // 修審排程格套顏色 class（不用 inline style）
  assert(page.includes("reviewScheduleClass(item.lastRevisionDate, item.announceDate)"), "修審排程格應套 reviewScheduleClass（無修訂日以制定日期 fallback，v1.89.34）");
  assert(!page.includes("reviewScheduleText(item.lastRevisionDate) || \"—\""), "修審排程格不應再是純文字＋— 的舊寫法");
});

check("統計卡與排程顏色 CSS：獨立 class 存在於 shared-components.css", () => {
  const css = readFileSync(resolve(ROOT, "src/styles/shared-components.css"), "utf8");
  for (const cls of ["doc-schedule-overdue", "doc-schedule-must-revise", "doc-schedule-review-revise", "doc-schedule-review-2y", "doc-schedule-review-1y", "doc-stats", "doc-stat"]) {
    assert(css.includes(`.${cls}`), `CSS 應有 .${cls}`);
  }
  assert(css.includes(".doc-schedule-overdue") && css.includes("background: #fde8e8"), "逾期段應為粉紅底");
});

console.log(`\nPASS ${pass} checks`);
