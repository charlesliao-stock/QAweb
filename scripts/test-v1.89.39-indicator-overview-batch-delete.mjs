/**
 * 總覽頁批次刪除斷言測試（2026-12-06，v1.89.39 補遺，未升版）：
 * v1.89.39 的批次刪除只加在指標編輯頁（IndicatorsPage），使用者實際看到的
 * 指標管理總覽頁（IndicatorOverviewPage）完全沒有批次刪除。本測試斷言總覽頁
 * 已補上同規格批次刪除，並確認文件管理無同樣問題（文件只有一頁）。
 * 1. OverviewRow 可直接餵 planBatchDeleteIndicators（id／code／name／status
 *    子集）：送審擋、有審查資料擋、其餘可刪。
 * 2. 總覽頁重用 lib 三函式（planBatchDeleteIndicators／
 *    isIndicatorBatchDeleteConfirmed／deleteIndicator），不另造刪除邏輯。
 * 3. 選取：selectedIds 以 id 為 key；表頭全選＝全選當前頁 pageRows（總覽頁
 *    有分頁，每頁 50 筆，不選看不見的其他頁列）；已選清單由 rows 過濾，跨頁保留。
 * 4. 批次列：只對可寫入者（canEdit）顯示；「已選取 N 筆」＋未勾選時按鈕
 *    disabled＋提示「請先勾選要刪除的指標。」。
 * 5. 批次確認流程：開 Modal 前逐筆預查審查資料、Modal 輸入「刪除」確認、
 *    確認鈕「確認刪除 N 筆」、稽核「批次刪除指標」、刪後自 rows 移除已刪列並清空選取。
 * 6. 勾選欄：桌機表 has-select＋表頭／每列 checkbox；手機卡片亦有勾選；
 *    CSS 有 .data-table.has-select .doc-col-select 寬度規則。
 * 7. 文件管理無同問題：DocumentsPage 本身有批次刪除；App 只有一處 documents
 *    掛載；features 下無第二個文件清單頁。
 *
 * 純函式以 esbuild 打包 src/lib/indicators.ts 後在 node 執行斷言；
 * 頁面接線以讀原始碼字串斷言，無需 emulator、不寫入正式資料。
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
  "/tmp/indicator-overview-batch-delete-test.ts",
  `export { planBatchDeleteIndicators } from "${ROOT}/src/lib/indicators";\n`,
);
await build({
  entryPoints: ["/tmp/indicator-overview-batch-delete-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/indicator-overview-batch-delete-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/indicator-overview-batch-delete-test.cjs")(
  "/tmp/indicator-overview-batch-delete-test.cjs",
);
const { planBatchDeleteIndicators } = lib;

const indicatorsSource = readFileSync(
  resolve(ROOT, "src/lib/indicators.ts"),
  "utf8",
);
const overviewSource = readFileSync(
  resolve(ROOT, "src/features/IndicatorOverviewPage.tsx"),
  "utf8",
);
const editPageSource = readFileSync(
  resolve(ROOT, "src/features/IndicatorsPage.tsx"),
  "utf8",
);
const docsPageSource = readFileSync(
  resolve(ROOT, "src/features/DocumentsPage.tsx"),
  "utf8",
);
const appSource = readFileSync(resolve(ROOT, "src/app/App.tsx"), "utf8");
const cssSource = readFileSync(
  resolve(ROOT, "src/styles/shared-components.css"),
  "utf8",
);
const featureFiles = readdirSync(resolve(ROOT, "src/features"));

/* ---------------- OverviewRow 直接餵 planBatchDeleteIndicators ---------------- */

// 總覽列（OverviewRow 子集：id／code／name／status；status 為原始狀態字串）。
const ROWS = [
  { id: "g1__3-0001", code: "3-0001", name: "可刪指標", status: "草稿" },
  { id: "g1__3-0002", code: "3-0002", name: "送審指標", status: "送審" },
  { id: "g1__3-0003", code: "3-0003", name: "有審查資料指標", status: "停用" },
  { id: "g1__3-0004", code: "3-0004", name: "啟用中指標", status: "啟用" },
];
const REVIEWED = new Map([["g1__3-0003", true]]);

check("OverviewRow 可直接餵 planBatchDeleteIndicators：送審擋、有審查資料擋、其餘可刪", () => {
  const { deletable, blocked } = planBatchDeleteIndicators(ROWS, REVIEWED);
  assert(
    deletable.map((r) => r.id).join(",") === "g1__3-0001,g1__3-0004",
    `deletable 應為 3-0001、3-0004，實際為 ${deletable.map((r) => r.code).join("、")}`,
  );
  assert(blocked.length === 2, `blocked 應為 2 筆，實際 ${blocked.length} 筆`);
  const reasons = new Map(blocked.map((b) => [b.row.id, b.reason]));
  assert(
    reasons.get("g1__3-0002") === "送審中有進行中的審查，不可刪除",
    `3-0002 原因應為送審中，實際為 ${reasons.get("g1__3-0002")}`,
  );
  assert(
    reasons.get("g1__3-0003") === "已有審查資料，無法刪除",
    `3-0003 原因應為已有審查資料，實際為 ${reasons.get("g1__3-0003")}`,
  );
});

/* ---------------- 總覽頁重用 lib 三函式 ---------------- */

check("總覽頁 import 並使用 lib 三函式，不另造刪除邏輯", () => {
  assert(
    overviewSource.includes("planBatchDeleteIndicators,"),
    "應 import planBatchDeleteIndicators",
  );
  assert(
    overviewSource.includes("isIndicatorBatchDeleteConfirmed,"),
    "應 import isIndicatorBatchDeleteConfirmed",
  );
  assert(
    overviewSource.includes("deleteIndicator,"),
    "應 import deleteIndicator",
  );
  assert(
    overviewSource.includes('planBatchDeleteIndicators(selectedIndicators, batchReviewData)'),
    "Modal 與確認應共用 planBatchDeleteIndicators 分流",
  );
  assert(
    overviewSource.includes('"批次刪除指標"'),
    "批次刪除呼叫端應傳 auditAction「批次刪除指標」",
  );
  assert(
    !overviewSource.includes("DELETE_BATCH_SIZE"),
    "總覽頁不應自造刪除批次常數（刪除寫入在 lib）",
  );
  assert(
    !overviewSource.includes('collection(db, "indicators"'),
    "總覽頁不應自寫 indicators 刪除寫入（走 lib deleteIndicator）",
  );
});

/* ---------------- 選取：全選＝當前頁、跨頁保留 ---------------- */

check("選取：selectedIds 以 id 為 key、表頭全選＝全選當前頁 pageRows", () => {
  assert(
    overviewSource.includes("const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())"),
    "應有 selectedIds: Set<string> state",
  );
  assert(
    overviewSource.includes("pageRows.every((row) => selectedIds.has(row.id))"),
    "全選判定應以當前頁 pageRows 為範圍（總覽頁有分頁，不選其他頁）",
  );
  assert(
    overviewSource.includes("for (const row of pageRows) next.add(row.id)"),
    "全選應把當前頁全部加入選取",
  );
  assert(
    overviewSource.includes("rows.filter((row) => selectedIds.has(row.id))"),
    "已選取清單應由 rows 按 selectedIds 過濾（跨頁保留）",
  );
  assert(
    !overviewSource.includes("filtered.every((row) => selectedIds.has(row.id))"),
    "全選不應擴及全部篩選結果（會選到看不見的其他頁列）",
  );
});

/* ---------------- 批次列：canEdit 顯示、已選取 N 筆 ---------------- */

check("批次列：只對可寫入者顯示、已選取 N 筆、未勾選 disabled＋提示", () => {
  assert(
    overviewSource.includes("{canEdit && (\n            <div className=\"doc-batch-bar\">"),
    "批次列應只在 canEdit 時顯示",
  );
  assert(
    overviewSource.includes("已選取 {selectedIds.size} 筆"),
    "批次列應顯示「已選取 N 筆」",
  );
  assert(
    overviewSource.includes("disabled={selectedIds.size === 0 || batchBusy}"),
    "未勾選時批次刪除按鈕應 disabled",
  );
  assert(
    overviewSource.includes("請先勾選要刪除的指標。"),
    "未勾選時應顯示提示文字",
  );
  assert(
    overviewSource.includes('className="button button-danger button-sm"'),
    "總覽頁批次刪除按鈕應為 button-danger",
  );
});

/* ---------------- 批次確認流程 ---------------- */

check("批次確認流程：開 Modal 前預查審查資料、輸入「刪除」確認、刪後移除已刪列並清空選取", () => {
  assert(
    overviewSource.includes("checks.set(row.id, await checkReviewData(row.id))"),
    "開 Modal 前應逐筆預查 reviewRecords",
  );
  assert(
    overviewSource.includes('where("indicatorId", "==", id)'),
    "預查應以 indicatorId 查 reviewRecords（與編輯頁同查詢）",
  );
  assert(
    overviewSource.includes('title="批次刪除"'),
    "Modal 標題應為「批次刪除」",
  );
  assert(
    overviewSource.includes("請輸入「刪除」以確認"),
    "Modal 應有輸入「刪除」確認欄",
  );
  assert(
    overviewSource.includes("!isIndicatorBatchDeleteConfirmed(batchDeleteText)"),
    "確認鈕未輸對「刪除」前應 disabled",
  );
  assert(
    overviewSource.includes("確認刪除 ${deletable.length} 筆"),
    "確認鈕文字應為「確認刪除 N 筆」",
  );
  assert(
    overviewSource.includes("批次刪除完成：刪除 ${deletedIds.length} 筆"),
    "成功回報應含刪除筆數",
  );
  assert(
    overviewSource.includes("current.filter((row) => !deletedIds.includes(row.id))"),
    "刪除成功後應自 rows 移除已刪列（總覽頁無重新查詢，改以 state 移除）",
  );
  assert(
    overviewSource.includes("setSelectedIds(new Set());\n      setBatchDeleteOpen(false);"),
    "刪除成功後應清空選取並關閉 Modal",
  );
});

/* ---------------- 勾選欄：桌機表＋手機卡片＋CSS ---------------- */

check("勾選欄：桌機表 has-select＋表頭／每列 checkbox、手機卡片亦有勾選、CSS 有寬度規則", () => {
  assert(
    overviewSource.includes('className="data-table has-select"'),
    "總覽表應加 has-select",
  );
  assert(
    overviewSource.includes('aria-label="全選當前頁"'),
    "表頭全選應標示「全選當前頁」",
  );
  assert(
    overviewSource.includes("ref={(el) => { if (el) el.indeterminate = somePageSelected && !allPageSelected; }}"),
    "表頭全選應有部分選取 indeterminate 態",
  );
  assert(
    overviewSource.includes('aria-label={`選取 ${row.code || row.name || "指標"}`}'),
    "每列／每卡勾選應有 aria-label",
  );
  assert(
    overviewSource.includes('className="indicator-overview-card-select"'),
    "手機卡片應有勾選列",
  );
  assert(
    cssSource.includes(".data-table.has-select .doc-col-select"),
    "CSS 應有總覽表勾選欄寬度規則",
  );
  assert(
    cssSource.includes(".indicator-overview-card-select"),
    "CSS 應有手機卡片勾選列規則",
  );
  // 勾選欄只對可寫入者顯示（表頭與每列、卡片三處皆以 canEdit 包住）。
  const selectHeads = overviewSource.split("{canEdit && (").length - 1;
  assert(selectHeads >= 3, `勾選欄／批次列應有至少 3 處 canEdit 包裝，實際 ${selectHeads} 處`);
});

/* ---------------- 文件管理無同樣問題 ---------------- */

check("文件管理無同問題：批次刪除在使用者看到的同一頁（單一清單頁）", () => {
  assert(
    docsPageSource.includes("請先勾選要刪除的文件。"),
    "文件管理頁本身應有批次刪除",
  );
  const docMounts = (appSource.match(/page === "documents"/g) ?? []).length;
  assert(docMounts === 1, `App 應只有一處 documents 掛載，實際 ${docMounts} 處`);
  const docOverviewPages = featureFiles.filter((f) =>
    /^Document.*Overview.*\.tsx$/.test(f) || /^DocumentsOverview.*\.tsx$/.test(f),
  );
  assert(
    docOverviewPages.length === 0,
    `不應有第二個文件清單頁，實際有 ${docOverviewPages.join("、")}`,
  );
  // 指標編輯頁的批次刪除仍在（本次只補總覽頁，不動編輯頁）。
  assert(
    editPageSource.includes('title="批次刪除"'),
    "編輯頁批次刪除應仍在（不動）",
  );
});

console.log(`\nPASS ${pass} checks`);
