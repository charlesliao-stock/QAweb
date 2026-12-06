/**
 * 指標管理篩選列搜尋按鈕去除＋分頁＋名稱小字斷言測試（2026-12-06，v1.89.29）：
 *
 * 1. 篩選列右上角「搜尋」按鈕去除（與文件管理 v1.89.28 同版式）：FilterPanel
 *    actions 只剩「清除篩選」；全程式碼無圓形／圖示搜尋按鈕（FilterSearchField
 *    內長方形「搜尋」按鈕是唯一搜尋按鈕，見 ui.tsx）。
 * 2. 關鍵字旁長方形「搜尋」按鈕保留（FilterSearchField onSearch=runSearch，
 *    按搜尋才套用全部草稿篩選；點卡／清除篩選仍可自動套用）。
 * 3. 清單分頁在下方（與文件管理頁同：每頁 50 筆，上一頁／頁碼／下一頁＋筆數；
 *    桌機表與手機卡皆只渲染當頁；搜尋／點卡／清除篩選回第 1 頁）。
 * 4. 指標名稱下方小字：閾值＋「每年 4 區間」（桌機表與手機卡皆有）。
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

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

const PAGE = "src/features/IndicatorOverviewPage.tsx";
const page = readFileSync(resolve(ROOT, PAGE), "utf8");
const ui = readFileSync(resolve(ROOT, "src/components/ui.tsx"), "utf8");

check("篩選列右上角無搜尋按鈕：FilterPanel actions 只剩清除篩選", () => {
  assert(!page.includes('{loading ? "載入中…" : "搜尋"}'), "不應再有篩選列右上角「搜尋」按鈕");
  assert(!page.includes("onClick={runSearch}"), "不應再有直接掛 runSearch 的右上角按鈕");
  const actionsAt = page.indexOf("<FilterPanel");
  const bodyAt = page.indexOf("<FormSelect", actionsAt);
  const actionsBlock = page
    .slice(actionsAt, bodyAt)
    .replace(/\/\/.*$/gm, "")
    .replace(/\/\*[\s\S]*?\*\//g, "");
  assert(actionsBlock.includes("清除篩選"), "actions 應保留「清除篩選」");
  assert(!actionsBlock.includes("搜尋"), "actions 區塊內不應含「搜尋」");
  assert(!actionsBlock.includes("button-primary"), "actions 區塊內不應有主要按鈕");
});

check("全程式碼無圓形／圖示-only 搜尋按鈕", () => {
  // 共用 FilterSearchField 是唯一含搜尋圖示的按鈕，且帶「搜尋」文字（長方形）。
  assert(ui.includes("<Search size={16} />"), "FilterSearchField 應含搜尋圖示");
  assert(ui.includes("搜尋"), "FilterSearchField 按鈕應含「搜尋」文字");
  const searchIconUses = page.match(/<Search/g) ?? [];
  assert(searchIconUses.length === 0, "指標管理頁本身不應直接放搜尋圖示按鈕");
  assert(!page.includes("icon-button") && !page.includes("iconButton"), "指標管理頁不應有用 icon-button 類圓形按鈕");
});

check("關鍵字旁長方形搜尋按鈕保留：FilterSearchField onSearch=runSearch", () => {
  assert(page.includes("<FilterSearchField"), "篩選列應仍有 FilterSearchField（關鍵字＋搜尋）");
  assert(page.includes("onSearch={runSearch}"), "關鍵字搜尋應呼叫 runSearch（套用全部草稿篩選）");
  assert(page.includes('placeholder="搜尋指標名稱或編號"'), "關鍵字框 placeholder 應保留");
});

check("清單分頁在下方：每頁 50 筆，桌機表與手機卡皆只渲染當頁", () => {
  assert(page.includes("const PAGE_SIZE = 50;"), "分頁筆數應為每頁 50 筆（與文件管理頁同）");
  assert(page.includes("const [page, setPage] = useState(1);"), "應有分頁頁碼 state");
  assert(page.includes("const pageRows = filtered.slice("), "清單應以 pageRows 切片");
  assert(!page.includes("{filtered.map((row) => ("), "桌機表／手機卡不應再直接渲染全部 filtered");
  assert(page.includes("{pageRows.map((row) => ("), "桌機表／手機卡應渲染 pageRows（當頁）");
  assert(page.includes('className="doc-list-pagination"'), "分頁列應在清單下方（沿用 doc-list-pagination）");
  assert(page.includes("上一頁") && page.includes("下一頁"), "分頁應有上一頁／下一頁");
  assert(page.includes("共 {filtered.length} 筆"), "分頁應顯示總筆數與頁碼");
  assert(page.includes("totalPages > 1"), "只有超過 1 頁才顯示分頁列");
});

check("搜尋／點卡／清除篩選回第 1 頁", () => {
  const runSearchAt = page.indexOf("const runSearch = () => {");
  const runSearchBlock = page.slice(runSearchAt, page.indexOf("};", runSearchAt));
  assert(runSearchBlock.includes("setPage(1)"), "按搜尋應回第 1 頁");
  const clearAt = page.indexOf("const clearFilters = () => {");
  const clearBlock = page.slice(clearAt, page.indexOf("};", clearAt));
  assert(clearBlock.includes("setPage(1)"), "清除篩選應回第 1 頁");
  const cardAt = page.indexOf("const onStatCardClick");
  const cardBlock = page.slice(cardAt, page.indexOf("};", cardAt));
  assert(cardBlock.includes("setPage(1)"), "點統計卡應回第 1 頁");
});

check("指標名稱下方小字：閾值＋每年 4 區間（桌機表與手機卡皆有）", () => {
  assert(page.includes("閾值 {row.threshold}% · 每年 4 區間"), "桌機表名稱下方小字應為「閾值 X% · 每年 4 區間」");
  assert(page.includes("{row.threshold}% · 每年 4 區間"), "手機卡閾值列亦應標「每年 4 區間」");
});

console.log(`\nPASS ${pass} checks`);
