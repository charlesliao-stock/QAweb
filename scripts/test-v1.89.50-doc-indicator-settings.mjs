/**
 * 文件／指標管理設定改版斷言測試（v1.89.50，2026-12-08 定案）：
 * 1. 文件類別：六類為初始值（護理指標、專科照護標準、作業指導書、衛教教材、
 *    照護標準(管路)、護理技術），管理員編輯增減後以設定值為準；六類標籤對應
 *    底層（類別，子類）；匯入接受六類標籤（專科照護標準→照護標準／專科）。
 * 2. 子類依文件類別分：每類別各自一份清單；自訂類別無預設子類。
 * 3. 修審提醒（v1.89.51 改回全類別一致的單一設定，覆蓋本版原「每類別各一套」）：
 *    到期提醒頓號解析（「30、14、7」＝提醒 3 次，提醒次數自動等於個數）；
 *    舊的每類別存值不再讀取，一律以全域 review 單一設定為準（預設 30 天／
 *    修訂 36 個月／審閱 12 個月）；到期日、自動派案與逾期統計皆讀單一設定。
 * 4. 送審關卡自訂：每類別可自訂關卡增減／順序（例如不走專家審查），執行面
 *    resolveApprovalTemplateSteps 真的讀取該類別模板；未設定者沿用 v3 預設八關。
 * 5. 指標審核設定：預設共用設定（沿用文件同一套 v3）；切換成分開設定後，
 *    依品管組／依子類分開讀取各自關卡，未設定該單位者沿用共用；指標子類
 *    初始值為 3 子類，不混文件子類。
 * 6. 批次審閱：指標管理頁有「批次審閱」按鈕與確認視窗，確認後把所選指標的
 *    審閱日期一次寫入指定日期（靜態斷言接線＋lib 層日期寫入語意由
 *    lastReviewDate 欄位覆蓋）。
 * 7. 版式與路由：文件管理頁不再有「展開定期修審」區塊，設定鈕導向文件管理
 *    設定獨立頁；指標管理頁首為 [+新增][+批次新增][設定]；清單方塊寬度與
 *    篩選器對齊；版號 v1.89.51（v1.89.50 原版號已隨 v1.89.51 升版更新）。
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
  "/tmp/doc-indicator-settings-v18950-test.ts",
  `export { DEFAULT_DOCUMENT_CATEGORY_LABELS, DOCUMENT_CATEGORY_TARGETS, documentCategoryTarget, labelForDocumentCategory, normalizeDocumentCategories, resolveDocumentCategories, isAcceptedDocumentCategory, storedDocumentCategory, storedDocumentSubCategory, normalizeSubCategories, resolveSubCategories, resolveDocumentSubCategories, DEFAULT_PER_CATEGORY_REVIEW_REMINDER, parseRemindDaysBefore, formatRemindDaysBefore, reviewReminderCount, normalizePerCategoryReviewReminder, normalizeReviewReminders, resolveReviewSettingsForCategory, reviewSettingsForDoc, resolveApprovalTemplateSteps, validateTemplateSteps, V3_APPROVAL_TEMPLATE_STEPS, cloneTemplateSteps, reviewDueDates, isDocRevisionOverdue, countDocStats, autoAssignReviewCases, shouldAutoAssign, emptyGuidelineDoc, parseGuidelineDocImportRows, DEFAULT_DOCUMENT_APPROVAL_SETTINGS, normalizeDocumentApprovalSettings, DEFAULT_INDICATOR_SUBCATEGORIES, DEFAULT_INDICATOR_APPROVAL_SETTINGS, normalizeIndicatorSubCategories, resolveIndicatorSubCategories, normalizeIndicatorApprovalSettings, resolveIndicatorApprovalTemplateSteps, resolveIndicatorReviewSettings } from "${ROOT}/src/lib/documents";\n`,
);
await build({
  entryPoints: ["/tmp/doc-indicator-settings-v18950-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/doc-indicator-settings-v18950-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/doc-indicator-settings-v18950-test.cjs")(
  "/tmp/doc-indicator-settings-v18950-test.cjs",
);

const documentsPage = readFileSync(resolve(ROOT, "src/features/DocumentsPage.tsx"), "utf8");
const indicatorsPage = readFileSync(resolve(ROOT, "src/features/IndicatorsPage.tsx"), "utf8");
const app = readFileSync(resolve(ROOT, "src/app/App.tsx"), "utf8");
const ui = readFileSync(resolve(ROOT, "src/components/ui.tsx"), "utf8");
const css = readFileSync(resolve(ROOT, "src/styles/shared-components.css"), "utf8");
const versionTs = readFileSync(resolve(ROOT, "src/version.ts"), "utf8");
const pkg = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8"));
const docSettingsPage = readFileSync(resolve(ROOT, "src/features/DocumentSettingsPage.tsx"), "utf8");
const indSettingsPage = readFileSync(resolve(ROOT, "src/features/IndicatorSettingsPage.tsx"), "utf8");

/* ---------- 1. 文件類別 ---------- */
check("1. 文件類別初始值為送審設定六類；設定值優先；標籤對應底層（類別，子類）", () => {
  assert(
    eq(lib.DEFAULT_DOCUMENT_CATEGORY_LABELS, [
      "護理指標",
      "專科照護標準",
      "作業指導書",
      "衛教教材",
      "照護標準(管路)",
      "護理技術",
    ]),
    "初始六類不符",
  );
  assert(
    eq(lib.resolveDocumentCategories(null), [...lib.DEFAULT_DOCUMENT_CATEGORY_LABELS]),
    "未設定時應退回六類初始值",
  );
  assert(
    eq(lib.resolveDocumentCategories({ categories: ["自訂類別", "護理指標"] }), ["自訂類別", "護理指標"]),
    "設定有值時應以設定值為準",
  );
  assert(eq(lib.documentCategoryTarget("專科照護標準"), { category: "照護標準", subCategory: "專科" }), "專科照護標準應對應照護標準／專科");
  assert(eq(lib.documentCategoryTarget("照護標準(管路)"), { category: "照護標準", subCategory: "管路" }), "照護標準(管路)應對應照護標準／管路");
  assert(lib.labelForDocumentCategory("照護標準", "專科") === "專科照護標準", "底層照護標準／專科應顯示為專科照護標準");
  assert(lib.labelForDocumentCategory("照護標準", "技術") === "照護標準／技術", "舊值照護標準／技術無六類標籤時應保留原值顯示");
  assert(lib.storedDocumentCategory("專科照護標準") === "照護標準", "匯入標籤應轉底層類別");
  assert(lib.storedDocumentSubCategory("專科照護標準", "") === "專科", "匯入標籤未填子類時應帶入標籤子類");
  assert(lib.isAcceptedDocumentCategory("專科照護標準"), "六類標籤應為可接受的類別值");
  assert(lib.isAcceptedDocumentCategory("照護標準"), "底層五值應為可接受的類別值");
  assert(!lib.isAcceptedDocumentCategory("不存在的類別"), "未知類別不應被接受");
});

/* ---------- 2. 子類依類別分 ---------- */
check("2. 子類依文件類別分，各類別各自一份清單；自訂類別無預設子類", () => {
  const resolved = lib.resolveDocumentSubCategories(
    { 照護標準: ["專科", "管路"], 護理指標: ["結構類"] },
    ["專科照護標準", "照護標準(管路)", "護理指標", "自訂類別"],
  );
  assert(eq(resolved["專科照護標準"], ["專科", "管路"]), "專科照護標準子類應取照護標準設定");
  assert(eq(resolved["照護標準(管路)"], ["專科", "管路"]), "照護標準(管路)子類應取同一底層設定");
  assert(eq(resolved["護理指標"], ["結構類"]), "護理指標子類應取自訂設定");
  assert(eq(resolved["自訂類別"], []), "自訂類別無預設子類，應為空陣列");
  const defaults = lib.resolveDocumentSubCategories(null, ["衛教教材"]);
  assert(eq(defaults["衛教教材"], ["書面", "影音", "電子書"]), "未設定時衛教教材應退回預設子類");
});

/* ---------- 3. 修審提醒改回全類別一致的單一設定（v1.89.51，2026-12-08 定案，
   覆蓋 v1.89.50「每類別各一套」） ---------- */
check("3. 單一修審提醒：到期提醒頓號解析（提醒次數自動等於個數）；每類別存值不再讀取", () => {
  assert(eq(lib.parseRemindDaysBefore("30、14、7"), [30, 14, 7]), "「30、14、7」應解析為三個提醒天數");
  assert(eq(lib.parseRemindDaysBefore("30"), [30]), "單一提醒應為一個");
  assert(eq(lib.parseRemindDaysBefore(""), []), "空白應為零個");
  assert(lib.reviewReminderCount({ remindDaysBefore: [30, 14, 7], annualReviewMonths: 12, revisionIntervalMonths: 36 }) === 3, "提醒次數應自動等於天數個數");
  const settings = {
    review: { remindDaysBefore: [30], remindTimes: 1, overdueEscalateRole: "", manualRemindEnabled: true, annualReviewMonths: 12, revisionIntervalMonths: 36 },
    reviewReminders: {
      護理指標: { remindDaysBefore: [60, 30], annualReviewMonths: 6, revisionIntervalMonths: 24 },
    },
  };
  // 舊的每類別存值不再讀取：不論查哪一類，都以全域 review 單一設定為準。
  const forDoc = lib.resolveReviewSettingsForCategory(settings, "護理指標");
  assert(eq(forDoc.remindDaysBefore, [30]), "已存每類別提醒天數不應再被讀取，應取單一設定 30 天");
  assert(forDoc.remindTimes === 1, "單一設定提醒次數應為 1");
  assert(forDoc.annualReviewMonths === 12 && forDoc.revisionIntervalMonths === 36, "單一設定應取全域 12／36 個月");
  const fallback = lib.resolveReviewSettingsForCategory(settings, "衛教教材");
  assert(eq(fallback.remindDaysBefore, [30]), "未設定類別亦應取單一設定 30 天");
  assert(eq(forDoc.remindDaysBefore, fallback.remindDaysBefore), "兩類別解析結果應一致（單一設定）");
});

check("3b. 到期日依單一設定間隔算；自動派案與逾期統計讀單一設定", () => {
  const doc = {
    ...lib.emptyGuidelineDoc(),
    category: "護理指標",
    subCategory: "",
    status: "正式",
    announceDate: "2025-01-01",
    lastRevisionDate: "",
    lastReviewDate: "2025-06-01",
  };
  const settings = {
    review: { remindDaysBefore: [30], remindTimes: 1, overdueEscalateRole: "", manualRemindEnabled: true, annualReviewMonths: 12, revisionIntervalMonths: 36 },
    reviewReminders: {
      護理指標: { remindDaysBefore: [30], annualReviewMonths: 12, revisionIntervalMonths: 24 },
    },
  };
  const effective = lib.resolveReviewSettingsForCategory(settings, "護理指標");
  const dates = lib.reviewDueDates(doc, effective);
  assert(dates.revisionDue === "2028-01-01", `修訂到期應為制定日期＋36 個月（單一設定），實際 ${dates.revisionDue}`);
  assert(dates.annualDue === "2026-06-01", `審閱到期應為審閱日期＋12 個月，實際 ${dates.annualDue}`);
  // 逾期統計：單一設定修訂間隔 36 個月，2027-02-01 未逾期（舊每類別 24 個月才會逾期）。
  assert(lib.isDocRevisionOverdue(doc, "2027-02-01", settings) === false, "單一設定 36 個月時 2027-02-01 不應判定逾期");
  assert(lib.isDocRevisionOverdue(doc, "2028-02-01", settings) === true, "單一設定 36 個月時 2028-02-01 應判定逾期");
  const stats = lib.countDocStats([doc], "2028-02-01", settings);
  assert(stats.overdue === 1, "統計卡逾期數應讀單一設定");
  // 自動派案：每年審閱到期（2026-06-01）在 2026-05-15 的 30 天提醒窗內，應建案。
  const created = lib.autoAssignReviewCases([doc], [], { id: "1", name: "測試" }, "2026-05-15", settings);
  assert(created.some((item) => item.kind === "每年審閱"), "自動派案應依單一提醒設定建每年審閱案");
});

/* ---------- 4. 送審關卡自訂 ---------- */
check("4. 每類別送審關卡自訂（不走專家審查亦可）；未設定者沿用 v3 預設八關", () => {
  const noExpert = [
    { phase: "專業審查", role: "督導", enabled: true },
    { phase: "行政審查", role: "組員審核", enabled: true },
    { phase: "行政審查", role: "組長", enabled: true },
    { phase: "行政審查", role: "品管組召集人", enabled: true },
    { phase: "行政審查", role: "副主任", enabled: true },
    { phase: "行政審查", role: "公告", enabled: true },
  ];
  const templates = { "照護標準／專科": noExpert };
  const resolved = lib.resolveApprovalTemplateSteps(templates, "照護標準", "專科");
  assert(eq(resolved.map((step) => step.role), ["督導", "組員審核", "組長", "品管組召集人", "副主任", "公告"]), "自訂關卡應真的被送審執行面讀取（含不走專家審查）");
  assert(lib.validateTemplateSteps(noExpert).ok, "不走專家審查但留專業審查關（督導）時應通過檢核");
  const fallback = lib.resolveApprovalTemplateSteps({}, "衛教教材", "");
  assert(fallback.length === 8 && fallback[0].role === "專家", "未設定類別應沿用 v3 預設八關");
});

/* ---------- 5. 指標審核設定 ---------- */
check("5. 指標送審設定：預設共用設定；切成分開設定後依品管組／依子類分開", () => {
  const base = lib.normalizeIndicatorApprovalSettings({});
  assert(base.mode === "共用設定", "預設應為共用設定");
  assert(eq(base.subCategories, ["結構類", "過程類", "結果類"]), "指標子類初始值應為 3 子類");
  const shared = lib.resolveIndicatorApprovalTemplateSteps(
    { templates: {}, indicator: base },
    { groupId: "g1", subCategory: "結構類" },
  );
  assert(shared.length === 8 && shared[0].role === "專家", "共用設定應沿用文件同一套 v3 八關");
  const customSteps = [
    { phase: "專業審查", role: "督導", enabled: true },
    { phase: "行政審查", role: "組員審核", enabled: true },
    { phase: "行政審查", role: "品管組召集人", enabled: true },
    { phase: "行政審查", role: "副主任", enabled: true },
    { phase: "行政審查", role: "公告", enabled: true },
  ];
  const splitByGroup = lib.normalizeIndicatorApprovalSettings({
    mode: "分開設定",
    splitBy: "依品管組",
    templatesByGroup: { g1: customSteps },
  });
  assert(
    eq(
      lib.resolveIndicatorApprovalTemplateSteps({ templates: {}, indicator: splitByGroup }, { groupId: "g1", subCategory: "" }).map((s) => s.role),
      ["督導", "組員審核", "品管組召集人", "副主任", "公告"],
    ),
    "分開設定＋依品管組應讀取該組自訂關卡",
  );
  assert(
    lib.resolveIndicatorApprovalTemplateSteps({ templates: {}, indicator: splitByGroup }, { groupId: "g2", subCategory: "" }).length === 8,
    "未設定該品管組者應沿用共用設定",
  );
  const splitBySub = lib.normalizeIndicatorApprovalSettings({
    mode: "分開設定",
    splitBy: "依子類",
    templatesBySubCategory: { 結構類: customSteps },
  });
  assert(
    lib.resolveIndicatorApprovalTemplateSteps({ templates: {}, indicator: splitBySub }, { groupId: "g1", subCategory: "結構類" }).length === 5,
    "分開設定＋依子類應讀取該子類自訂關卡",
  );
  assert(
    lib.resolveIndicatorApprovalTemplateSteps({ templates: {}, indicator: splitBySub }, { groupId: "g1", subCategory: "過程類" }).length === 8,
    "未設定該子類者應沿用共用設定",
  );
  // 指標子類不混文件子類；指標修審提醒預設值。
  assert(eq(lib.resolveIndicatorSubCategories({ indicator: { subCategories: ["自訂子類"] } }), ["自訂子類"]), "指標子類設定有值時應以設定值為準");
  assert(eq(lib.resolveIndicatorSubCategories(null), ["結構類", "過程類", "結果類"]), "未設定時指標子類應為 3 子類");
  const reminder = lib.resolveIndicatorReviewSettings({ indicator: base }, "共用設定");
  assert(eq(reminder.remindDaysBefore, [30]) && reminder.annualReviewMonths === 12 && reminder.revisionIntervalMonths === 36, "指標修審提醒未設定時應沿用預設值");
});

/* ---------- 6. 匯入接受六類標籤 ---------- */
check("6. 匯入類別接受六類標籤：專科照護標準→照護標準／專科", () => {
  const rows = [
    ["類別", "子類", "編號", "名稱", "負責單位", "負責人", "制定日期", "修訂日期", "審閱日期", "狀態"],
    ["專科照護標準", "", "DOC-001", "測試文件", "9B", "負責人", "2025-01-01", "", "", "正式"],
  ];
  const parsed = lib.parseGuidelineDocImportRows(rows, new Set());
  assert(parsed.valid.length === 1, `應解析出 1 筆，實際 ${parsed.valid.length}，錯誤：${parsed.errors.join("；")}`);
  assert(parsed.valid[0].category === "照護標準", "匯入標籤應轉底層類別「照護標準」");
  assert(parsed.valid[0].subCategory === "專科", "匯入標籤未填子類時應帶入「專科」");
});

/* ---------- 7. 版式、路由與定期修審區塊移除 ---------- */
check("7. 文件管理頁：定期修審展開區塊已移除；設定鈕導向文件管理設定獨立頁", () => {
  lacks(documentsPage, "展開定期修審（每年審閱", "文件管理頁不應再有「展開定期修審」按鈕");
  lacks(documentsPage, "收合定期修審（每年審閱", "文件管理頁不應再有「收合定期修審」按鈕");
  lacks(documentsPage, "<h3>進行中審閱案", "文件管理頁不應再有進行中審閱案清單區塊");
  has(documentsPage, "onGoToDocumentSettings", "文件管理頁設定鈕應導向文件管理設定獨立頁");
  has(documentsPage, "resolveDocumentCategories(settings)", "文件類別應讀設定值");
  has(documentsPage, "批次審閱", "文件管理頁應保留批次審閱（清單修審排程欄位不動）");
  lacks(documentsPage, "批次定期審閱", "文件管理頁按鈕文字應統一為「批次審閱」，不再稱「批次定期審閱」");
  has(docSettingsPage, "文件類別", "文件管理設定頁應有文件類別方塊");
  // v1.89.56（設定搬移）：修審提醒與送審設定已搬至審核作業「審核設定」頁，
  // 文件管理設定頁只留類別／子類，不留提示、不留連結（Q3 B）。
  lacks(docSettingsPage, "修審提醒設定", "v1.89.56：文件管理設定頁不應再有修審提醒設定方塊（已搬至審核設定）");
  lacks(docSettingsPage, "提醒次數（自動等於到期提醒個數）", "v1.89.56：文件管理設定頁不應再有修審提醒欄位");
  lacks(docSettingsPage, "<h2>送審設定</h2>", "v1.89.56：文件管理設定頁不應再有送審設定方塊（已搬至審核設定）");
  lacks(docSettingsPage, "設定負責小組及審核關卡", "v1.89.56：文件管理設定頁不應再有送審設定彈窗按鈕");
  lacks(docSettingsPage, "提醒次數（可設定", "修審提醒不應再有獨立次數輸入欄");
});

check("7b. 指標管理頁：頁首 [+新增][+批次新增][設定]；有批次審閱（更新審閱日期）", () => {
  has(indicatorsPage, "onGoToIndicatorSettings", "指標管理頁設定鈕應導向指標管理設定獨立頁");
  has(indicatorsPage, "批次審閱", "指標管理頁應有批次審閱");
  has(indicatorsPage, "lastReviewDate: batchReviewDate", "批次審閱確認後應把所選指標的審閱日期寫入指定日期");
  has(indicatorsPage, "批次審閱完成", "批次審閱完成應有回報訊息");
  has(indicatorsPage, "indicatorSubCategories", "指標子類應讀指標管理設定值");
  has(indSettingsPage, "品管組別", "指標管理設定頁應有品管組別說明");
  has(indSettingsPage, "改用「組織與人員管理」裡的品管組", "指標管理設定頁品管組別應說明共用組織與人員管理的品管組");
  lacks(indSettingsPage, "新增品管組", "指標管理設定頁不應再有品管組別編輯區");
  // v1.89.56（設定搬移）：送審方式與修審提醒已搬至審核作業「審核設定」頁，
  // 指標管理設定頁只留品管組別對照與指標子類，不留提示、不留連結（Q3 B）。
  lacks(indSettingsPage, "送審設定方式", "v1.89.56：指標管理設定頁不應再有送審設定方式（已搬至審核設定）");
  lacks(indSettingsPage, "分開設定的維度", "v1.89.56：指標管理設定頁不應再有分開設定維度（已搬至審核設定）");
  lacks(indSettingsPage, "修審提醒設定", "v1.89.56：指標管理設定頁不應再有修審提醒設定方塊（已搬至審核設定）");
});

check("7c. 路由與版號：兩設定獨立頁已掛路由；清單寬度與篩選器對齊；版號 v1.89.58", () => {
  has(app, '"document-settings"', "App 應有文件管理設定路由");
  has(app, '"indicator-settings"', "App 應有指標管理設定路由");
  has(app, "DocumentSettingsPage", "App 應載入文件管理設定頁");
  has(app, "IndicatorSettingsPage", "App 應載入指標管理設定頁");
  has(ui, '"document-settings"', "頁首文案應有文件管理設定");
  has(ui, '"indicator-settings"', "頁首文案應有指標管理設定");
  lacks(css, "margin-right: 34px", "文件清單方塊不應再右收 34px（應與篩選器同寬）");
  assert(versionTs.includes('VERSION = "1.89.58"'), "src/version.ts 應為 1.89.56");
  assert(pkg.version === "1.89.58", "package.json 應為 1.89.56");
});

console.log(`\nPASS ${pass} checks`);
