/**
 * QI v1.89.51 補修斷言測試（2026-12-08 定案，覆蓋 v1.89.50 舊定案）：
 * 本次測試直接讀三頁本體（IndicatorOverviewPage.tsx／DocumentsPage.tsx／
 * IndicatorsPage.tsx），不再只驗內頁：
 * 1. 第 5 項補修——總覽頁：頁首右上 [+新增指標][+批次新增][設定] 三鈕；
 *    「設定」導向 indicator-settings 獨立頁，不再開舊的送審設定 Modal；
 *    篩選器內的舊新增／批次新增已移出；清單批次列有「批次審閱」（與內頁
 *    同款：選取多筆、一次寫入審閱日期、寫稽核、確認 Modal）。
 * 2. 順序：三頁皆為「篩選器 → 統計結果 → 清單」。
 * 3. 按鈕文字：三頁統一為「批次審閱」，文件頁不再稱「批次定期審閱」。
 * 4. 內頁：清單檢視補四張統計卡（指標／新增／送審中／逾期未完成，
 *    與總覽頁同口徑 countIndicatorStats）。
 * 5. 設定頁：組織架構版式左右方塊（.org-layout 左清單＋右詳情）、刪除為
 *    每列小巧操作；修審提醒改回全類別一致的單一設定；送審設定每類別／
 *    每單位一個方塊，方塊內有 [設定負責小組及審核關卡] 彈窗按鈕。
 * 6. 版號 v1.89.52。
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
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const has = (text, sub, msg) => assert(text.includes(sub), msg ?? `缺少：${sub}`);
const lacks = (text, sub, msg) => assert(!text.includes(sub), msg ?? `不應出現：${sub}`);
const countOccurrences = (text, sub) => text.split(sub).length - 1;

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
  "/tmp/doc-indicator-settings-v18951-test.ts",
  `export { DEFAULT_INDICATOR_APPROVAL_SETTINGS, normalizeIndicatorApprovalSettings, normalizePerCategoryReviewReminder, parseRemindDaysBefore, resolveIndicatorReviewSettings, resolveReviewSettingsForCategory } from "${ROOT}/src/lib/documents";\n`,
);
await build({
  entryPoints: ["/tmp/doc-indicator-settings-v18951-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/doc-indicator-settings-v18951-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/doc-indicator-settings-v18951-test.cjs")(
  "/tmp/doc-indicator-settings-v18951-test.cjs",
);

const overviewPage = readFileSync(resolve(ROOT, "src/features/IndicatorOverviewPage.tsx"), "utf8");
const documentsPage = readFileSync(resolve(ROOT, "src/features/DocumentsPage.tsx"), "utf8");
const indicatorsPage = readFileSync(resolve(ROOT, "src/features/IndicatorsPage.tsx"), "utf8");
const docSettingsPage = readFileSync(resolve(ROOT, "src/features/DocumentSettingsPage.tsx"), "utf8");
const indSettingsPage = readFileSync(resolve(ROOT, "src/features/IndicatorSettingsPage.tsx"), "utf8");
// v1.89.56：修審提醒與送審設定已搬至審核設定頁。
const reviewSettingsPage = readFileSync(resolve(ROOT, "src/features/ReviewSettingsPage.tsx"), "utf8");
const app = readFileSync(resolve(ROOT, "src/app/App.tsx"), "utf8");
const versionTs = readFileSync(resolve(ROOT, "src/version.ts"), "utf8");
const pkg = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8"));

/** 順序斷言：篩選器（<FilterPanel）出現在統計（doc-stats）之前。 */
function assertFilterBeforeStats(name, text) {
  const filterAt = text.indexOf("<FilterPanel");
  const statsAt = text.indexOf('className="doc-stats"');
  assert(filterAt !== -1, `${name}：缺少篩選器 <FilterPanel`);
  assert(statsAt !== -1, `${name}：缺少統計 doc-stats`);
  assert(filterAt < statsAt, `${name}：順序應為篩選器在上、統計結果在下（FilterPanel@${filterAt}，doc-stats@${statsAt}）`);
}

/* ---------- 1. 總覽頁第 5 項補修 ---------- */
check("1. 總覽頁頁首右上 [+新增指標][+批次新增][設定] 三鈕；設定導向 indicator-settings", () => {
  has(overviewPage, 'page="overview"', "總覽頁應有 PageHeading overview");
  has(overviewPage, "新增指標", "總覽頁頁首應有「新增指標」鈕");
  has(overviewPage, "批次新增", "總覽頁頁首應有「批次新增」鈕");
  has(overviewPage, "onGoToIndicatorSettings", "總覽頁應有導向指標管理設定獨立頁的 prop");
  has(overviewPage, "onClick={() => onGoToIndicatorSettings?.()}", "總覽頁「設定」鈕應呼叫 onGoToIndicatorSettings");
  has(app, "onGoToIndicatorSettings={() => goPage(\"indicator-settings\")}", "App 應把總覽頁設定鈕接到 indicator-settings 路由");
  lacks(overviewPage, "filter-panel-end", "總覽頁篩選器內不應再有新增／批次新增（已移至頁首）");
  lacks(overviewPage, "indSettingsOpen", "總覽頁不應再有舊的送審設定 Modal 狀態");
  lacks(overviewPage, "SubCategoryFlowSettings", "總覽頁不應再內嵌送審設定元件（改導向設定獨立頁）");
  lacks(overviewPage, "setIndSettingsOpen(true)", "總覽頁不應再開舊的送審設定 Modal");
});

check("1b. 總覽頁清單批次列有「批次審閱」（與內頁同款：寫入審閱日期＋寫稽核＋確認 Modal）", () => {
  has(overviewPage, ">批次審閱</button>", "總覽頁批次列應有「批次審閱」按鈕");
  has(overviewPage, "batchReviewOpen", "總覽頁應有批次審閱確認視窗狀態");
  has(overviewPage, "lastReviewDate: batchReviewDate", "總覽頁批次審閱確認後應把所選指標的審閱日期寫入指定日期");
  has(overviewPage, "批次審閱指標", "總覽頁批次審閱應寫稽核「批次審閱指標」");
  has(overviewPage, "批次審閱完成", "總覽頁批次審閱完成應有回報訊息");
  has(overviewPage, "title=\"批次審閱\"", "總覽頁應有批次審閱確認視窗");
});

/* ---------- 2. 三頁順序：篩選器 → 統計 → 清單 ---------- */
check("2. 三頁順序皆為篩選器在上、統計結果在下", () => {
  assertFilterBeforeStats("總覽頁", overviewPage);
  assertFilterBeforeStats("文件頁", documentsPage);
  assertFilterBeforeStats("內頁", indicatorsPage);
});

/* ---------- 3. 按鈕文字統一「批次審閱」 ---------- */
check("3. 三頁按鈕文字統一為「批次審閱」；文件頁不再稱「批次定期審閱」", () => {
  has(documentsPage, ">批次審閱</button>", "文件頁應有「批次審閱」按鈕");
  has(indicatorsPage, ">批次審閱</button>", "內頁應有「批次審閱」按鈕");
  has(overviewPage, ">批次審閱</button>", "總覽頁應有「批次審閱」按鈕");
  lacks(documentsPage, "批次定期審閱", "文件頁不應再出現「批次定期審閱」");
  lacks(overviewPage, "批次定期審閱", "總覽頁不應出現「批次定期審閱」");
  lacks(indicatorsPage, "批次定期審閱", "內頁不應出現「批次定期審閱」");
});

/* ---------- 4. 內頁統計卡 ---------- */
check("4. 內頁清單檢視補四張統計卡（與總覽頁同口徑 countIndicatorStats）", () => {
  has(indicatorsPage, "countIndicatorStats(visibleRows", "內頁統計卡應以 countIndicatorStats 計（與總覽頁同口徑）");
  has(indicatorsPage, "innerStats", "內頁應有統計卡計數狀態");
  has(indicatorsPage, 'aria-label="指標統計"', "內頁應有指標統計區");
  for (const label of ["指標", "新增", "送審中", "逾期未完成"]) {
    has(indicatorsPage, `label: "${label}"`, `內頁統計卡應有「${label}」卡`);
  }
});

/* ---------- 5. 設定頁：組織架構版式左右方塊 ---------- */
check("5. 文件設定頁：左右方塊（組織架構版式）＋每列小巧刪除", () => {
  has(docSettingsPage, "org-layout", "文件設定頁應照組織架構版式用 .org-layout 左右分欄");
  has(docSettingsPage, "org-side-list", "文件設定頁左側應為清單");
  has(docSettingsPage, "org-side-item", "文件設定頁應有左側清單項目");
  has(docSettingsPage, "子類", "文件設定頁右方塊應為子類");
  has(docSettingsPage, "selectedCategory", "文件設定頁子類應依左邊選中的類別顯示");
  has(docSettingsPage, "新增子類", "文件設定頁右方塊應可新增子類");
  has(docSettingsPage, 'className="text-button"', "文件設定頁刪除應為每列小巧 text-button，不做長條大按鈕");
  lacks(docSettingsPage, "刪除</button>\n                    </div>\n                  </div>", "文件設定頁不應有長條刪除按鈕");
});

check("5b. 指標設定頁：左品管組供對照不可編輯、右子類可編輯增減", () => {
  has(indSettingsPage, "org-layout", "指標設定頁應照組織架構版式用 .org-layout 左右分欄");
  has(indSettingsPage, "品管組別", "指標設定頁左方塊應顯示品管組別");
  has(indSettingsPage, "改用「組織與人員管理」裡的品管組", "指標設定頁品管組別應說明共用組織與人員管理的品管組");
  lacks(indSettingsPage, "新增品管組", "指標設定頁不應再有品管組別編輯區");
  has(indSettingsPage, "新增子類", "指標設定頁右方塊應可新增子類");
  has(indSettingsPage, 'className="text-button"', "指標設定頁刪除應為每列小巧 text-button");
});

/* ---------- 5c. 修審提醒：單一設定 ---------- */
// v1.89.56：修審提醒已搬至審核設定頁（文件與指標共用同一套）；文件／指標設定頁不再有提醒欄位。
check("5c. 修審提醒為單一設定（審核設定頁一項，文件／指標設定頁皆無）", () => {
  assert(
    countOccurrences(reviewSettingsPage, "到期提醒（天，到期前幾天，以頓號分隔）") === 1,
    `審核設定頁：修審提醒到期提醒欄位應只有一項，實際 ${countOccurrences(reviewSettingsPage, "到期提醒（天，到期前幾天，以頓號分隔）")} 項`,
  );
  has(reviewSettingsPage, "文件與指標共用同一套設定", "審核設定頁：修審提醒應明示文件與指標共用同一套");
  has(reviewSettingsPage, "提醒次數（自動等於到期提醒個數）", "審核設定頁：修審提醒應顯示自動計算的提醒次數");
  for (const [name, text] of [["文件設定頁", docSettingsPage], ["指標設定頁", indSettingsPage]]) {
    assert(
      countOccurrences(text, "到期提醒（天，到期前幾天，以頓號分隔）") === 0,
      `${name}：修審提醒已搬走，不應再有到期提醒欄位`,
    );
    lacks(text, "每個文件類別各一套", `${name}不應再有每類別各一套的修審提醒`);
    lacks(text, "reminders[label]", `${name}不應再有每類別提醒草稿`);
    lacks(text, "reviewReminders: nextReviewReminders", `${name}儲存時不應再寫入每類別提醒`);
  }
  lacks(reviewSettingsPage, "reviewReminders: {}", "審核設定頁儲存時不清空舊的每類別提醒存值（舊值原地保留、不再讀取）");
  lacks(indSettingsPage, "每個分開單位各一套", "指標設定頁不應再有每分開單位各一套");
  lacks(indSettingsPage, "reminders[unit.key]", "指標設定頁不應再有每單位提醒草稿");
});

check("5d. 修審提醒解析：單一設定為準，舊的每類別／每單位存值不再讀取", () => {
  const docSettings = {
    review: { remindDaysBefore: [30], remindTimes: 1, overdueEscalateRole: "", manualRemindEnabled: true, annualReviewMonths: 12, revisionIntervalMonths: 36 },
    reviewReminders: { 護理指標: { remindDaysBefore: [60, 30], annualReviewMonths: 6, revisionIntervalMonths: 24 } },
  };
  assert(
    eq(lib.resolveReviewSettingsForCategory(docSettings, "護理指標").remindDaysBefore, [30]),
    "文件修審提醒應讀單一設定，不讀舊的每類別存值",
  );
  const indSettings = {
    indicator: lib.normalizeIndicatorApprovalSettings({
      mode: "分開設定",
      splitBy: "依品管組",
      reviewReminders: { g1: { remindDaysBefore: [60, 30], annualReviewMonths: 6, revisionIntervalMonths: 24 } },
    }),
  };
  const resolved = lib.resolveIndicatorReviewSettings(indSettings, "g1");
  assert(eq(resolved.remindDaysBefore, [30]), "指標修審提醒應讀單一設定，不讀舊的每單位存值");
  assert(resolved.annualReviewMonths === 12 && resolved.revisionIntervalMonths === 36, "指標修審提醒未設定時應為預設 12／36 個月");
  const custom = lib.normalizeIndicatorApprovalSettings({
    reviewReminder: { remindDaysBefore: [14, 7], annualReviewMonths: 6, revisionIntervalMonths: 24 },
  });
  const resolvedCustom = lib.resolveIndicatorReviewSettings({ indicator: custom }, "g1");
  // v1.89.56：指標舊的 reviewReminder 存值不再讀取，改以文件單一設定（此處未給 → 預設 [30]／12／36）為準。
  assert(eq(resolvedCustom.remindDaysBefore, [30]), "指標舊的單一修審提醒存值不再讀取，應改讀文件單一設定預設值");
  assert(resolvedCustom.annualReviewMonths === 12 && resolvedCustom.revisionIntervalMonths === 36, "指標舊的單一修審提醒間隔不再讀取，應為預設 12／36 個月");
});

/* ---------- 5e. 送審設定彈窗 ---------- */
// v1.89.56：送審設定已搬至審核設定頁；每類別／每單位一個方塊＋[設定審核關卡] 彈窗按鈕（負責小組另在同頁 (1) 區設定）。
// v1.89.63：審核設定頁的公版區與每類別關卡區已移除；關卡設定改在設定負責小組
// 內的「審核流程設定」（從獨立「審核流程設定」共通模板複製一份再個別設定）。
// v1.89.66：原「帶入審核流程」按鈕更名為「審核流程設定」。
check("5e. 審核設定頁送審設定：每類別一個方塊，關卡在設定負責小組內審核流程設定", () => {
  const subCategoryFlowSettings = readFileSync(resolve(ROOT, "src/features/SubCategoryFlowSettings.tsx"), "utf8");
  has(subCategoryFlowSettings, "審核流程設定", "設定負責小組內應有 [審核流程設定] 按鈕（v1.89.66 更名）");
  has(subCategoryFlowSettings, "subcat-flow-grid", "送審設定應為每類別一個方塊");
  has(subCategoryFlowSettings, "ApprovalStepsEditor", "帶入後應沿用 ApprovalStepsEditor 設定審核關卡");
  has(reviewSettingsPage, "SubCategoryFlowSettings", "審核設定頁：應沿用 SubCategoryFlowSettings 設定負責小組");
  lacks(reviewSettingsPage, "設定審核關卡", "審核設定頁不應再有 [設定審核關卡] 彈窗按鈕（v1.89.63 已移除）");
  lacks(reviewSettingsPage, "<h2>審核流程公版</h2>", "審核設定頁不應再有審核流程公版區");
  lacks(reviewSettingsPage, "<h2>每類別審核關卡</h2>", "審核設定頁不應再有每類別審核關卡區");
  lacks(docSettingsPage, "設定審核關卡", "文件設定頁不應再有送審設定彈窗按鈕（已搬至審核設定）");
  lacks(indSettingsPage, "設定審核關卡", "指標設定頁不應再有送審設定彈窗按鈕（已搬至審核設定）");
});

/* ---------- 6. 版號 ---------- */
check("6. 版號 v1.89.58（src/version.ts 與 package.json 同步）", () => {
  assert(versionTs.includes('VERSION = "1.89.71"'), "src/version.ts 應為 1.89.71");
  assert(pkg.version === "1.89.71", "package.json 應為 1.89.71");
  assert(versionTs.includes('BUILD_DATE = "2026-12-09"'), "BUILD_DATE 應為 2026-12-09");
});

console.log(`\nPASS ${pass} checks`);
