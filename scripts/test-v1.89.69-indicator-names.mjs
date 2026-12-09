/**
 * QI v1.89.69 問題 1（指標名稱）：
 * 發起修訂展開審核表帶了幾百隻指標名稱。根因是修訂提案 Modal 內的
 * 「對應護理指標」單選區：開 Modal 即全量載入 Firestore indicators
 * 集合（853 筆），逐支渲染成 radio 清單；不勾「需要修改對應護理指標」
 * 也全列；只有「已有 2 支」的分支正確。
 *
 * 方案 B（保留 v1.89.61「對應指標單選」定案）：
 * 1. 全量 radio 改可搜尋單選：依編號／名稱關鍵字過濾，未輸入關鍵字
 *    不渲染任何指標名稱（顯示提示文字）。
 * 2. 開 Modal 即全取改為延遲／按關鍵字查詢：勾選且輸入關鍵字後才取
 *    （refCache 快取，同一工作階段只取一次），最多顯示 20 筆，超過
 *    提示縮小關鍵字。
 * 3. 該區僅勾選「需要修改對應護理指標」時才展開；不勾不渲染、不查詢、不載入。
 * 4. 送出提醒只取已選的 1 支（已有 2 支時為該 2 支），不再依賴全量載入。
 * 5. 指標提案 Modal（IndicatorOverviewPage.tsx）沒有這個問題，不動。
 * 6. 不動 ProposalReviewFormSection.tsx、capa.css、Modal 寬度、02 區順序、
 *    src/version.ts、package.json。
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
function has(src, frag, msg) {
  assert(src.includes(frag), msg);
}
function lacks(src, frag, msg) {
  assert(!src.includes(frag), msg);
}

const esbuildPackage = readdirSync(resolve(ROOT, "node_modules/.pnpm")).find((entry) =>
  entry.startsWith("esbuild@"),
);
if (!esbuildPackage) throw new Error("pnpm esbuild package not found");
const { build } = await import(
  pathToFileURL(
    resolve(ROOT, "node_modules/.pnpm", esbuildPackage, "node_modules/esbuild/lib/main.js"),
  ).href,
);
writeFileSync(
  "/tmp/linked-indicator-search-test.ts",
  `export { filterIndicatorsByKeyword, LINKED_INDICATOR_SEARCH_LIMIT, linkedIndicatorsForDoc, linkedIndicatorReminderTargets, resolveRevisionLinkedIndicatorIds } from "${ROOT}/src/lib/documents";\n`,
);
await build({
  entryPoints: ["/tmp/linked-indicator-search-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/linked-indicator-search-test.cjs",
  logLevel: "silent",
  loader: { ".css": "empty" },
  jsx: "automatic",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/linked-indicator-search-test.cjs")(
  "/tmp/linked-indicator-search-test.cjs",
);

const documentsSrc = readFileSync(resolve(ROOT, "src/lib/documents.ts"), "utf8");
const docPageSrc = readFileSync(resolve(ROOT, "src/features/DocumentsPage.tsx"), "utf8");

const { filterIndicatorsByKeyword, LINKED_INDICATOR_SEARCH_LIMIT } = lib;

// 853 筆量級的縮影：編號前綴相同、名稱含共同關鍵字者超過上限。
const indicators = Array.from({ length: 25 }, (_, index) => ({
  id: `ind-${String(index + 1).padStart(2, "0")}`,
  code: `3-${String(index + 1).padStart(4, "0")}`,
  name: `疼痛控制成效完整率${index + 1}`,
  owners: ["930001"],
}));
indicators.push(
  { id: "ind-90", code: "1-0001", name: "跌倒發生率", owners: [] },
  { id: "ind-91", code: "2-0001", name: "壓傷發生率", owners: ["930002"] },
);

check("未輸入關鍵字不回傳任何指標（空字串／空白皆然）", () => {
  assert(filterIndicatorsByKeyword(indicators, "").results.length === 0, "空字串應無結果");
  assert(filterIndicatorsByKeyword(indicators, "   ").results.length === 0, "空白應無結果");
  assert(filterIndicatorsByKeyword(indicators, "").truncated === false, "空字串不應截斷");
});

check("依編號關鍵字過濾（前綴／片段皆可）", () => {
  const { results } = filterIndicatorsByKeyword(indicators, "3-000");
  assert(results.length === 9, `3-000 應命中 9 筆，實際 ${results.length}`);
  assert(results.every((item) => item.code.includes("3-000")), "結果應皆含關鍵字");
});

check("依名稱關鍵字過濾（子字串、不分大小寫）", () => {
  const byName = filterIndicatorsByKeyword(indicators, "跌倒");
  assert(byName.results.length === 1 && byName.results[0].id === "ind-90", "名稱應命中跌倒 1 筆");
  const byLower = filterIndicatorsByKeyword(
    [{ id: "x", code: "9-0001", name: "Fall Rate", owners: [] }],
    "fall",
  );
  assert(byLower.results.length === 1, "英文關鍵字應不分大小寫命中");
});

check("關鍵字前後空白不影響過濾", () => {
  const { results } = filterIndicatorsByKeyword(indicators, "  壓傷  ");
  assert(results.length === 1 && results[0].id === "ind-91", "去空白後應命中壓傷 1 筆");
});

check("超過上限只回前 20 筆並標 truncated，呼叫端提示縮小關鍵字", () => {
  assert(LINKED_INDICATOR_SEARCH_LIMIT === 20, "上限應為 20 筆");
  const { results, truncated } = filterIndicatorsByKeyword(indicators, "疼痛");
  assert(results.length === 20, `疼痛應只回前 20 筆，實際 ${results.length}`);
  assert(truncated === true, "25 筆命中應標 truncated");
});

check("未超過上限不標 truncated", () => {
  const { results, truncated } = filterIndicatorsByKeyword(indicators, "3-001");
  assert(results.length === 10, `3-001 應命中 10 筆，實際 ${results.length}`);
  assert(truncated === false, "10 筆命中不應標 truncated");
});

check("查無結果回空陣列（呼叫端顯示找不到提示）", () => {
  const { results, truncated } = filterIndicatorsByKeyword(indicators, "不存在的指標");
  assert(results.length === 0 && truncated === false, "查無應回空且不截斷");
});

check("開 Modal 不再全量載入 indicators：全量取改為搜尋 effect 內延遲載入", () => {
  has(
    docPageSrc,
    "reviewFormIndicatorPoolRef.current = iSnap.docs.map",
    "全量載入應只出現在搜尋 effect 的延遲載入（pool ref），不是開 Modal 時",
  );
  has(
    docPageSrc,
    "if (!reviewFormTarget || reviewFormTarget.kind !== \"修訂\" || !reviewFormNeedsIndicator) return;",
    "搜尋 effect 應以修訂 Modal 開著且勾選為條件才查詢",
  );
  has(
    docPageSrc,
    "const keyword = reviewFormIndicatorQuery.trim();\n    if (!keyword) {",
    "未輸入關鍵字應直接清空結果、不查詢",
  );
});

check("開 Modal 只取已對應指標（按 id 單取），搜尋狀態重置", () => {
  has(
    docPageSrc,
    'getDocCacheFirst(doc(getFirebaseDb(), "indicators", id))',
    "已對應／已選指標應按 id 單取（getDocCacheFirst）",
  );
  has(docPageSrc, 'setReviewFormIndicatorQuery("");', "開 Modal 應重置搜尋關鍵字");
  has(
    docPageSrc,
    "reviewFormIndicatorPoolRef.current = null;",
    "開 Modal 應清空指標池，下次關鍵字查詢才重取",
  );
  assert(
    docPageSrc.split('loadRefCollection("indicators")').length - 1 === 1,
    "全量 indicators 載入應只剩搜尋 effect 內的一處延遲載入（開 Modal 時不得再有）",
  );
});

check("對應指標區僅勾選時才展開；未輸入關鍵字顯示提示、不渲染指標名稱", () => {
  has(
    docPageSrc,
    "{reviewFormNeedsIndicator && (",
    "對應指標區應以勾選為條件才渲染",
  );
  has(
    docPageSrc,
    "請輸入編號或名稱關鍵字搜尋（未輸入關鍵字前不列出指標）。",
    "未輸入關鍵字應顯示提示文字",
  );
  has(
    docPageSrc,
    'placeholder="請輸入編號或名稱關鍵字搜尋"',
    "應有編號／名稱關鍵字搜尋輸入框",
  );
  lacks(
    docPageSrc,
    "{reviewFormIndicators.map((indicator) => (",
    "全量 radio 渲染應已移除（改為搜尋結果渲染）",
  );
  lacks(docPageSrc, "尚無指標資料可對應。", "舊的空清單提示應已移除");
});

check("搜尋結果上限 20 筆、超過提示縮小關鍵字；已選指標選後仍顯示", () => {
  has(
    docPageSrc,
    "僅顯示前 20 筆，請縮小關鍵字範圍。",
    "超過 20 筆應提示縮小關鍵字",
  );
  has(docPageSrc, "reviewFormIndicatorTruncated", "應有超過上限旗標 state");
  has(
    docPageSrc,
    "setReviewFormIndicators((current) => current.some((row) => row.id === indicator.id) ? current : [...current, indicator]);",
    "選取搜尋結果應併入已選清單，清空關鍵字後已選項仍顯示",
  );
});

check("「已有 2 支」分支仍只列已連結的指標（不動）", () => {
  has(
    docPageSrc,
    "此文件已對應 2 支指標（上限），修訂提案不可再加，兩支皆保留。",
    "已有 2 支的唯讀分支應保留",
  );
  has(
    docPageSrc,
    "linkedIndicatorsForDoc({ relatedIndicatorIds: reviewFormTarget.doc.relatedIndicatorIds ?? [] }, reviewFormIndicators)",
    "已有 2 支分支仍以已對應清單顯示",
  );
});

check("送出提醒只取已選的指標，不再依賴全量載入", () => {
  has(docPageSrc, "for (const id of revisionLinkedIds) {", "提醒應逐一取已選的 revisionLinkedIds");
  lacks(
    docPageSrc,
    "reviewFormIndicators.map((indicator) => ({",
    "送出提醒的全量 map 應已移除",
  );
  has(
    documentsSrc,
    "export function linkedIndicatorReminderTargets(",
    "提醒對象解析仍走既有 lib（只餵已選指標）",
  );
});

console.log(`\nPASS test-v1.89.69-indicator-names (${pass} checks)`);
