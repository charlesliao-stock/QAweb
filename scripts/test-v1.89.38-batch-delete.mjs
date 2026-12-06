/**
 * 指標／文件清單批次刪除斷言測試（2026-12-06，v1.89.38）：
 * 1. planBatchDeleteIndicators（純函式）：狀態「送審」者擋、有審查資料
 *    （reviewRecords）者擋；其餘可刪；混合選取時分流正確、原因字串正確。
 * 2. isIndicatorBatchDeleteConfirmed：完整輸入「刪除」才通過（前後空白忽略）；
 *    簡體「删除」、空字串、「刪除刪除」皆不通過。
 * 3. 跨頁選取計數：selectedIds 以 id 為 key 存於整頁 state；表頭全選＝全選
 *    篩選結果（visibleRows）；批次列顯示「已選取 N 筆」；重新查詢清空選取。
 * 4. 刪除含版本快照：deleteIndicator 先刪 indicators/{id}/versions 子集合
 *    再刪主檔（writeBatch，每批 ≤450）、寫稽核「批次刪除指標」；單筆
 *    handleDelete 改共用同一函式、稽核仍為「刪除指標」。
 * 5. 文件側入口：批次刪除按鈕為紅色危險樣式（button-danger），未勾選時
 *    顯示「請先勾選要刪除的文件」。
 * 6. 指標批次 Modal 接線：標題「批次刪除」、輸入「刪除」確認、確認鈕
 *    「確認刪除 N 筆」、未輸對前 disabled。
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
  "/tmp/indicator-batch-delete-test.ts",
  `export { planBatchDeleteIndicators, isIndicatorBatchDeleteConfirmed } from "${ROOT}/src/lib/indicators";\n`,
);
await build({
  entryPoints: ["/tmp/indicator-batch-delete-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/indicator-batch-delete-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/indicator-batch-delete-test.cjs")(
  "/tmp/indicator-batch-delete-test.cjs",
);
const { planBatchDeleteIndicators, isIndicatorBatchDeleteConfirmed } = lib;

const indicatorsSource = readFileSync(
  resolve(ROOT, "src/lib/indicators.ts"),
  "utf8",
);
const pageSource = readFileSync(
  resolve(ROOT, "src/features/IndicatorsPage.tsx"),
  "utf8",
);
const docsPageSource = readFileSync(
  resolve(ROOT, "src/features/DocumentsPage.tsx"),
  "utf8",
);
const cssSource = readFileSync(
  resolve(ROOT, "src/styles/shared-components.css"),
  "utf8",
);

/* ---------------- 擋刪分流夾具 ---------------- */

const ROWS = [
  { id: "g1__I-001", code: "I-001", name: "可刪指標", status: "草稿" },
  { id: "g1__I-002", code: "I-002", name: "送審指標", status: "送審" },
  { id: "g1__I-003", code: "I-003", name: "有審查資料指標", status: "停用" },
  { id: "g1__I-004", code: "I-004", name: "送審且有資料指標", status: "送審" },
  { id: "g1__I-005", code: "I-005", name: "啟用中指標", status: "啟用" },
];
const REVIEWED = new Map([
  ["g1__I-003", true],
  ["g1__I-004", true],
]);

check("送審中擋刪、有審查資料擋刪、其餘可刪", () => {
  const { deletable, blocked } = planBatchDeleteIndicators(ROWS, REVIEWED);
  assert(
    deletable.map((r) => r.id).join(",") === "g1__I-001,g1__I-005",
    `deletable 應為 I-001、I-005，實際為 ${deletable.map((r) => r.code).join("、")}`,
  );
  assert(blocked.length === 3, `blocked 應為 3 筆，實際 ${blocked.length} 筆`);
  const reasons = new Map(blocked.map((b) => [b.row.id, b.reason]));
  assert(
    reasons.get("g1__I-002") === "送審中有進行中的審查，不可刪除",
    `I-002 原因應為送審中，實際為 ${reasons.get("g1__I-002")}`,
  );
  assert(
    reasons.get("g1__I-003") === "已有審查資料，無法刪除",
    `I-003 原因應為已有審查資料，實際為 ${reasons.get("g1__I-003")}`,
  );
  // 送審＋有審查資料：送審原因優先（只列一筆原因）。
  assert(
    reasons.get("g1__I-004") === "送審中有進行中的審查，不可刪除",
    `I-004 原因應為送審中優先，實際為 ${reasons.get("g1__I-004")}`,
  );
});

check("無擋刪條件時非送審者全數可刪、空選取回傳空分流", () => {
  const all = planBatchDeleteIndicators(ROWS, new Map());
  assert(
    all.deletable.map((r) => r.id).join(",") === "g1__I-001,g1__I-003,g1__I-005",
    `無預查命中時可刪應為 I-001、I-003、I-005，實際為 ${all.deletable.map((r) => r.code).join("、")}`,
  );
  assert(all.blocked.length === 2, "無預查命中時 blocked 應為 2 筆送審");
  const empty = planBatchDeleteIndicators([], new Map());
  assert(
    empty.deletable.length === 0 && empty.blocked.length === 0,
    "空選取應回傳空分流",
  );
});

check("確認字串：完整輸入「刪除」才通過", () => {
  assert(isIndicatorBatchDeleteConfirmed("刪除") === true, "「刪除」應通過");
  assert(
    isIndicatorBatchDeleteConfirmed(" 刪除 ") === true,
    "前後空白應忽略並通過",
  );
  assert(
    isIndicatorBatchDeleteConfirmed("删除") === false,
    "簡體「删除」不應通過",
  );
  assert(isIndicatorBatchDeleteConfirmed("") === false, "空字串不應通過");
  assert(
    isIndicatorBatchDeleteConfirmed("刪除刪除") === false,
    "「刪除刪除」不應通過",
  );
  assert(
    isIndicatorBatchDeleteConfirmed("刪") === false,
    "單字「刪」不應通過",
  );
});

/* ---------------- 跨頁選取計數（靜態接線） ---------------- */

check("跨頁選取：selectedIds 以 id 為 key、表頭全選＝全選篩選結果", () => {
  assert(
    pageSource.includes("const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())"),
    "應有 selectedIds: Set<string> state",
  );
  assert(
    pageSource.includes("visibleRows.every((row) => selectedIds.has(row.id))"),
    "全選判定應以篩選結果 visibleRows 為範圍",
  );
  assert(
    pageSource.includes("for (const row of visibleRows) next.add(row.id)"),
    "全選應把篩選結果全部加入選取",
  );
  assert(
    pageSource.includes("rows.filter((row) => selectedIds.has(row.id))"),
    "已選取清單應由 rows 按 selectedIds 過濾（跨頁保留）",
  );
});

check("批次列：已選取 N 筆＋未勾選時按鈕 disabled＋未勾選提示", () => {
  assert(
    pageSource.includes("已選取 {selectedIds.size} 筆"),
    "批次列應顯示「已選取 N 筆」",
  );
  assert(
    pageSource.includes("disabled={selectedIds.size === 0 || batchBusy}"),
    "未勾選時批次刪除按鈕應 disabled",
  );
  assert(
    pageSource.includes("請先勾選要刪除的指標。"),
    "未勾選時應顯示提示文字",
  );
  assert(
    pageSource.includes("setSelectedIds(new Set());\n    setLoading(true);"),
    "重新查詢（loadList）應清空選取",
  );
});

/* ---------------- 刪除含版本快照＋稽核（靜態接線） ---------------- */

check("deleteIndicator：先刪版本快照再刪主檔、寫稽核「批次刪除指標」", () => {
  assert(
    indicatorsSource.includes("export async function deleteIndicator("),
    "src/lib/indicators.ts 應匯出 deleteIndicator",
  );
  assert(
    indicatorsSource.includes('collection(db, "indicators", item.id, "versions")'),
    "應先讀 indicators/{id}/versions 子集合",
  );
  assert(
    indicatorsSource.includes("writeBatch(db)"),
    "應以 writeBatch 刪版本＋主檔",
  );
  assert(
    indicatorsSource.includes('doc(db, "indicators", item.id)'),
    "應刪除主檔",
  );
  assert(
    indicatorsSource.includes('action: auditAction,'),
    "稽核 action 應由呼叫端傳入（單筆／批次區分）",
  );
  assert(
    pageSource.includes('"批次刪除指標"'),
    "批次刪除呼叫端應傳 auditAction「批次刪除指標」",
  );
  assert(
    pageSource.includes('"刪除指標"'),
    "單筆刪除呼叫端應傳 auditAction「刪除指標」",
  );
});

check("單筆 handleDelete 改共用 deleteIndicator、行為不變", () => {
  assert(
    pageSource.includes("await deleteIndicator("),
    "handleDelete 應呼叫 deleteIndicator",
  );
  assert(
    pageSource.includes('onAction("此指標已有審查資料，無法刪除")'),
    "單筆有審查資料仍擋",
  );
  assert(
    pageSource.includes("確定刪除指標 ${code}？（將一併刪除版本紀錄，此操作無法復原）"),
    "單筆仍用 window.confirm 確認（不動）",
  );
  // 舊 inline 刪除寫入已抽走：頁面內不應再有指標主檔 writeBatch 刪除迴圈。
  assert(
    !pageSource.includes("DELETE_BATCH_SIZE"),
    "頁面不應再留舊 inline 刪除批次常數（已抽到 lib）",
  );
});

check("批次確認流程：開 Modal 前預查審查資料、確認鈕須輸對「刪除」", () => {
  assert(
    pageSource.includes("checks.set(row.id, await checkReviewData(row.id))"),
    "開 Modal 前應逐筆預查 reviewRecords",
  );
  assert(
    pageSource.includes('planBatchDeleteIndicators(selectedIndicators, batchReviewData)'),
    "Modal 與確認應共用 planBatchDeleteIndicators 分流",
  );
  assert(
    pageSource.includes('title="批次刪除"'),
    "Modal 標題應為「批次刪除」",
  );
  assert(
    pageSource.includes("請輸入「刪除」以確認"),
    "Modal 應有輸入「刪除」確認欄",
  );
  assert(
    pageSource.includes("!isIndicatorBatchDeleteConfirmed(batchDeleteText)"),
    "確認鈕未輸對「刪除」前應 disabled",
  );
  assert(
    pageSource.includes("確認刪除 ${deletable.length} 筆"),
    "確認鈕文字應為「確認刪除 N 筆」",
  );
  assert(
    pageSource.includes("批次刪除完成：刪除 ${deletedIds.length} 筆"),
    "成功回報應含刪除筆數",
  );
});

/* ---------------- 文件側入口（靜態接線） ---------------- */

check("文件批次刪除按鈕為紅色危險樣式、未勾選顯示提示", () => {
  assert(
    docsPageSource.includes('className="button button-danger button-sm"'),
    "文件批次刪除按鈕應為 button-danger",
  );
  assert(
    docsPageSource.includes("請先勾選要刪除的文件。"),
    "未勾選時應顯示「請先勾選要刪除的文件。」",
  );
  assert(
    docsPageSource.includes("hasSearched && ("),
    "批次列仍只在查詢後出現（hasSearched 邏輯不動）",
  );
});

check("指標表勾選欄有寬度規則、不擠壓編號欄", () => {
  assert(
    pageSource.includes('className="permission-table has-select"'),
    "指標表應加 has-select",
  );
  assert(
    cssSource.includes(".permission-table.has-select .doc-col-select"),
    "CSS 應有指標表勾選欄寬度規則",
  );
});

console.log(`\nPASS ${pass} checks`);
