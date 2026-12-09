/**
 * 操作選單錯亂修復＋指標內頁補操作按鈕（v1.89.62，2026-12-09）：
 *
 * 任務 2——RowActionMenu（src/components/ui.tsx）：
 * 1. portal：選單＋遮罩經 createPortal 掛到 document.body，脫離操作欄
 *    sticky td（z-index 2）的 stacking context；往下不再被下列表格列蓋住，
 *    往上不再被表頭（z-index 3/4）蓋住，遮罩真正蓋住全視窗。
 * 2. 單例：開啟時廣播 ROW_ACTION_MENU_OPEN_EVENT，其他已開的選單關閉；
 *    點別列按鈕先關舊選單，不會同時開兩個（雙保險）。
 * 3. menuHeight 含分組標題：每項 36px＋每組標題 28px＋padding 8px；總覽選單
 *    10 項＋1 組＝396px（舊算法 368px，翻轉晚約 28px）；top 下限 clamp ≥ 8。
 * 4. 未用無效修法：不只調 z-index、不改 absolute（仍會被 .table-scroll 裁切）。
 *
 * 任務 3——指標內頁 IndicatorsPage.tsx 操作欄補 RowActionMenu：
 * 5. 內頁操作欄有 RowActionMenu，四項為編輯／啟用／停用／刪除，依狀態與
 *    canEnable 決定 disabled（啟用：非啟用且具備啟用條件才可用；停用：僅
 *    啟用時可用；刪除：僅非啟用時可用）；無 canEdit 門檻（沿用總覽頁做法）。
 * 6. 審查表入口不進內頁下拉（留在總覽頁操作選單與編輯表單的「提出制定審查表」按鈕）。
 *
 * 追加——指標總覽表操作欄凍結右欄（IndicatorOverviewPage.tsx 桌機表格）：
 * 7. 截圖是總覽頁不是內頁：操作按鈕本來就有、無條件渲染，但 12 欄自然寬約
 *    1700px 超過容器寬，操作欄（約 110px）被裁在右緣之外，要往右捲才看得到；
 *    截圖每列最右邊的鉛筆是備註欄的「編輯備註」，不是操作鈕。修法不是再加按鈕，
 *    而是操作欄比照文件管理凍結右欄（sticky right: 0＋底色＋z-index，表頭同步凍結），
 *    表格再怎麼橫捲，操作按鈕永遠釘在右緣。portal 化只解決「選單被蓋住」，
 *    不能解決「觸發鈕本身被捲出視野」，兩者併做。
 *
 * 8. 版號不動：本次不推版、不改版號，仍為 v1.89.61。
 */
import { createRequire } from "node:module";
import { writeFileSync, readdirSync, readFileSync } from "node:fs";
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
const has = (text, sub, msg) => assert(text.includes(sub), msg ?? `缺少：${sub}`);
const lacks = (text, sub, msg) => assert(!text.includes(sub), msg ?? `不應出現：${sub}`);

const ui = readFileSync(resolve(ROOT, "src/components/ui.tsx"), "utf8");
const indicators = readFileSync(resolve(ROOT, "src/features/IndicatorsPage.tsx"), "utf8");
const overview = readFileSync(resolve(ROOT, "src/features/IndicatorOverviewPage.tsx"), "utf8");
const documents = readFileSync(resolve(ROOT, "src/features/DocumentsPage.tsx"), "utf8");
const css = readFileSync(resolve(ROOT, "src/styles/shared-components.css"), "utf8");

// ---- 任務 2：portal（bundle rowActionMenuHeight 實算＋原始碼斷言）----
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
  "/tmp/row-action-menu-v18962-test.ts",
  `export { rowActionMenuHeight, ROW_ACTION_MENU_OPEN_EVENT } from "${ROOT}/src/components/ui";\n`,
);
await build({
  entryPoints: ["/tmp/row-action-menu-v18962-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/row-action-menu-v18962-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/row-action-menu-v18962-test.cjs")(
  "/tmp/row-action-menu-v18962-test.cjs",
);
const item = (label, group) => ({ label, ...(group ? { group } : {}), onSelect: () => {} });
const overviewItems = [
  item("編輯基本資料"),
  item("提出制定"),
  item("提出審閱"),
  item("發起修訂"),
  item("發起廢止"),
  item("管理", "更多功能"),
  item("匯出", "更多功能"),
  item("新增備註", "更多功能"),
  item("檢視歷程", "更多功能"),
  item("複製連結", "更多功能"),
];

check("menuHeight：總覽 10 項＋1 組分組標題＝396px（舊算法 368px）", () => {
  assert(lib.rowActionMenuHeight(overviewItems) === 396, `應為 396，實得 ${lib.rowActionMenuHeight(overviewItems)}`);
  assert(overviewItems.length * 36 + 8 === 368, "舊算法應為 368，確認新算法確實多算 28px");
});
check("menuHeight：無分組 4 項＝152px", () => {
  assert(lib.rowActionMenuHeight([item("編輯"), item("啟用"), item("停用"), item("刪除")]) === 152, "4*36+8 應為 152");
});
check("menuHeight：連續同組只計一次標題（3 項 2 組＝172px）", () => {
  assert(
    lib.rowActionMenuHeight([item("a", "A"), item("b", "A"), item("c", "B")]) === 172,
    "3*36+2*28+8 應為 172",
  );
});
check("menuHeight：非連續同組各計一次標題（3 項 3 組＝200px）", () => {
  assert(
    lib.rowActionMenuHeight([item("a", "A"), item("b", "B"), item("c", "A")]) === 200,
    "3*36+3*28+8 應為 200",
  );
});
check("menuHeight：空選單＝8px（只有 padding）", () => {
  assert(lib.rowActionMenuHeight([]) === 8, "空選單應為 8");
});

check("portal：選單＋遮罩經 createPortal 掛到 document.body", () => {
  has(ui, `import { createPortal } from "react-dom"`, "缺少 createPortal 匯入");
  has(ui, "createPortal(", "缺少 createPortal 呼叫");
  has(ui, "document.body", "選單未掛到 document.body");
  const portalIdx = ui.indexOf("createPortal(");
  const backdropIdx = ui.indexOf("row-action-menu-backdrop", portalIdx);
  const menuIdx = ui.indexOf("row-action-menu\"", portalIdx);
  const bodyIdx = ui.indexOf("document.body", portalIdx);
  assert(backdropIdx !== -1 && menuIdx !== -1 && bodyIdx !== -1, "遮罩／選單／document.body 須在同一 createPortal 內");
  assert(backdropIdx < bodyIdx && menuIdx < bodyIdx, "遮罩與選單須包在 portal 內（在 document.body 之前）");
});
check("單例：開選單廣播事件、已開的選單收到即關（雙保險）", () => {
  has(ui, `export const ROW_ACTION_MENU_OPEN_EVENT = "row-action-menu:open"`, "缺少單例事件常數匯出");
  assert(lib.ROW_ACTION_MENU_OPEN_EVENT === "row-action-menu:open", "事件名稱須為 row-action-menu:open");
  has(ui, "window.dispatchEvent(", "開啟時未廣播事件");
  has(ui, "new CustomEvent(ROW_ACTION_MENU_OPEN_EVENT", "廣播未用單例事件");
  has(ui, "window.addEventListener(ROW_ACTION_MENU_OPEN_EVENT, onOtherOpen)", "已開選單未監聽單例事件");
  has(ui, ".detail?.id !== menuId", "未比對 id：自己廣播的事件會把自己關掉");
  has(ui, "window.removeEventListener(ROW_ACTION_MENU_OPEN_EVENT, onOtherOpen)", "監聽未在 cleanup 移除");
});
check("翻轉時機用含分組標題的高度、top 下限 clamp ≥ 8", () => {
  has(ui, "const menuHeight = rowActionMenuHeight(items);", "toggle 未用 rowActionMenuHeight 算高度");
  has(ui, "top = Math.max(8, rect.top - menuHeight - 4);", "翻轉後 top 未 clamp ≥ 8");
});
check("未用無效修法：選單仍為 fixed、z-index 未灌水", () => {
  lacks(ui, "zIndex: 600", "不應只調 z-index（被關在 td 的 stacking context 內無效）");
  assert(!/position:\s*"absolute"/.test(ui.slice(ui.indexOf("RowActionMenu"), ui.indexOf("FilterSearchField"))), "不應改 absolute（會被 .table-scroll 裁切）");
  has(css, ".row-action-menu {\n  position: fixed;\n  z-index: 60;", "選單樣式應維持 fixed、z-index 60");
  has(css, ".row-action-menu-backdrop {\n  position: fixed;", "遮罩應維持 fixed 全視窗");
});
check("文件／指標共用同一元件：兩頁仍用 RowActionMenu，改一處兩邊同效", () => {
  has(documents, "<RowActionMenu", "文件清單未用 RowActionMenu");
  has(overview, "<RowActionMenu", "指標總覽未用 RowActionMenu");
});

// ---- 任務 3：指標內頁操作欄 ----
const menuStart = indicators.indexOf("<RowActionMenu");
assert(menuStart !== -1, "指標內頁操作欄缺少 RowActionMenu");
const menuEnd = indicators.indexOf("/>", menuStart);
const menuBlock = indicators.slice(menuStart, menuEnd);

check("指標內頁操作欄有 RowActionMenu（全頁唯一）", () => {
  assert(indicators.split("<RowActionMenu").length - 1 === 1, "內頁應恰有一處 RowActionMenu");
  has(indicators, `  RowActionMenu,\n  SectionTitle,`, "RowActionMenu 未自 ../components/ui 匯入");
});
check("內頁下拉四項為編輯／啟用／停用／刪除", () => {
  for (const label of ["編輯", "啟用", "停用", "刪除"]) {
    has(menuBlock, `label: "${label}"`, `下拉缺少「${label}」`);
  }
});
check("內頁下拉 disabled 依狀態與 canEnable（無 canEdit 門檻）", () => {
  has(menuBlock, 'disabled: row.status === "啟用" || !row.canEnable,', "啟用 disabled 應為「已啟用或不具備啟用條件」");
  has(menuBlock, 'disabled: row.status !== "啟用",', "停用 disabled 應為「非啟用」");
  has(menuBlock, 'disabled: row.status === "啟用",', "刪除 disabled 應為「啟用中」");
  has(menuBlock, "danger: true,", "刪除應為 danger（紅字）");
  lacks(menuBlock, "canEdit", "內頁下拉不應照文件管理的 canEdit 門檻（無編輯權顯示「—」）");
});
check("內頁下拉四項分別接既有 handler（編輯／啟用／停用／刪除）", () => {
  has(menuBlock, "onSelect: () => openEdit(row.id)", "編輯未接 openEdit");
  has(menuBlock, "onSelect: () => handleEnable(row.id)", "啟用未接 handleEnable");
  has(menuBlock, "onSelect: () => handleDeactivate(row.id)", "停用未接 handleDeactivate");
  has(menuBlock, "onSelect: () => handleDelete(row.id)", "刪除未接 handleDelete");
});
check("內頁下拉不含審查表入口（留在總覽頁與表單按鈕）", () => {
  for (const label of ["提出制定", "提出審閱", "發起修訂", "發起廢止", "審查表"]) {
    lacks(menuBlock, label, `內頁下拉不應含「${label}」`);
  }
  has(indicators, "提出制定審查表", "編輯表單的「提出制定審查表」按鈕應保留");
});
check("舊四顆文字按鈕已移除（圖示 import 亦同步清掉）", () => {
  lacks(indicators, "<Pencil size={13} /> 編輯", "舊編輯文字按鈕殘留");
  lacks(indicators, "<Check size={13} /> 啟用", "舊啟用文字按鈕殘留");
  lacks(indicators, "<Ban size={13} /> 停用", "舊停用文字按鈕殘留");
  lacks(indicators, "<Trash2 size={13} /> 刪除", "舊刪除文字按鈕殘留");
});

// ---- 追加：指標總覽表操作欄凍結右欄 ----
check("總覽表操作欄 th／td 有凍結 class（恰兩處，手機卡片不動）", () => {
  has(overview, `<th className="indicator-overview-col-actions">操作</th>`, "總覽表頭操作欄缺少凍結 class");
  has(overview, `<td className="indicator-overview-col-actions">{renderActions(row)}</td>`, "總覽表身操作欄缺少凍結 class");
  assert(
    overview.split("indicator-overview-col-actions").length - 1 === 2,
    "凍結 class 應恰出現 2 次（表頭 th＋表身 td），手機卡片的 renderActions 不應多掛",
  );
  has(overview, `<div className="table-scroll indicator-overview-table">`, "總覽表應包在 .table-scroll 橫捲容器內");
});
check("總覽操作欄凍結右欄：sticky right: 0、z-index 2、左緣分隔線", () => {
  has(
    css,
    `.indicator-overview-table .indicator-overview-col-actions {\n  position: sticky;\n  right: 0;\n  z-index: 2;\n  box-shadow: -1px 0 0 #edf0f1;`,
    "操作欄未比照文件管理凍結右欄（sticky right: 0、z-index 2）",
  );
  has(documents, "doc-col-actions", "文件清單對照組：應仍有 doc-col-actions 凍結欄");
  has(
    css,
    `.doc-list-table .doc-col-actions {\n  position: sticky;\n  right: 0;\n  z-index: 2;`,
    "文件管理凍結欄規則應維持不動（總覽是比照它，不是改它）",
  );
});
check("總覽表頭同步凍結：thead sticky top、角落格 z-index 4", () => {
  has(
    css,
    `.indicator-overview-table .data-table thead th {\n  position: sticky;\n  top: 0;\n  z-index: 3;`,
    "總覽表頭未同步凍結（thead th sticky top: 0、z-index 3）",
  );
  has(
    css,
    `.indicator-overview-table thead .indicator-overview-col-actions {\n  z-index: 4;`,
    "表頭操作角落格 z-index 應為 4（高於表身凍結欄 2 與表頭列 3）",
  );
});
check("總覽凍結欄底色跟斑馬紋／hover 一致（不透出捲動中的欄位）", () => {
  has(
    css,
    `.indicator-overview-table .data-table tbody tr td.indicator-overview-col-actions {\n  background: #fff;`,
    "凍結欄奇數列底色應為白底",
  );
  has(
    css,
    `.indicator-overview-table .data-table tbody tr:nth-child(even) td.indicator-overview-col-actions {\n  background: #fbfcfc;`,
    "凍結欄偶數列底色應跟斑馬紋一致（#fbfcfc）",
  );
  has(
    css,
    `.indicator-overview-table .data-table tbody tr:hover td.indicator-overview-col-actions {\n  background: #f6f9fa;`,
    "凍結欄 hover 底色應跟列 hover 一致（#f6f9fa）",
  );
});
check("窄螢幕橫捲容器存在：表格超寬時在面板內橫捲、操作欄釘右緣", () => {
  has(css, `.table-scroll {\n  width: 100%;\n  overflow-x: auto;`, "橫捲容器 .table-scroll 應為 overflow-x: auto");
  assert(
    css.indexOf(".indicator-overview-table .indicator-overview-col-actions") >
      css.indexOf(".indicator-overview-table .data-table tbody tr:hover td {"),
    "凍結欄底色規則須在斑馬紋／hover 規則之後，否則同權重會被蓋掉",
  );
});
check("往右捲後操作按鈕與選單都能點開：觸發鈕在凍結 td 內、選單 portal 到 body", () => {
  has(overview, `<td className="indicator-overview-col-actions">{renderActions(row)}</td>`, "操作觸發鈕須在凍結 td 內（往右捲仍看得到才點得到）");
  has(overview, "<RowActionMenu", "總覽操作選單應仍用 RowActionMenu");
  has(ui, "createPortal(", "選單須經 portal 掛到 body，否則在凍結格內仍可能被蓋住");
  has(ui, "document.body", "選單 portal 目標應為 document.body");
});

console.log(`\nPASS ${pass} checks`);
