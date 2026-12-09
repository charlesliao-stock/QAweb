/**
 * 設定搬移斷言測試（v1.89.56，2026-12-09 規格 review_settings_move_20261209.md）：
 * 需求檔 goals/goal/hidden_files/review_settings_move_20261209.md（§11 測試清單）。
 *
 * 1. 審核設定頁三區皆在（v1.89.57：第 6 區審核表設定已移出為獨立頁）；
 *    文件設定頁只剩類別／子類，指標設定頁只剩品管組別對照（唯讀）與指標子類。
 * 2. 搬移後文件／指標設定頁無「送審設定」「審核關卡」「修審提醒」「負責小組」等殘留區塊、按鈕與殘留文字（Q3 B）。
 * 3. 儲存拆分（mergeApprovalSettingsPatch 純函式）：改關卡再改類別名稱，關卡不得被清空或還原；反向亦同；負責小組、修審提醒同理。
 * 4. 關卡編輯：每類別／每單位各改一次，建新案時解析正確（類別模板優先於公版；未設定沿用公版；指標分開設定生效）。
 * 5. 公版編輯：改公版制定／修訂／廢止鏈，已挑用但未自訂的類別跟著變；已自訂的類別不變；已送審案件不受影響。
 * 6. 修審提醒合併：單一設定改一次，文件與指標到期日計算皆跟著變；指標舊值保留、不再讀取。
 * 7. 審核表設定（舊版每類別設定，v1.89.57 已改矩陣，見
 *    test-v1.89.57-review-form-settings.mjs；此處只驗舊值 fallback 仍通）：
 *    流程、關卡、確認項目內容、適用文件或指標、是否可為不適用五項皆可儲存且建新案時生效。
 * 8. 確認項目文字改寫：改寫一條文字後建新案，新案顯示新文字；已送審舊案仍顯示舊文字（快照）。
 * 9. 不適用開關：非必要項目可勾不適用且進度計算正確；content／public-validity 鎖定不可勾不適用。
 * 10. 適用對象：改某類別的審核表設定，不影響其他類別；子類 fallback（子類→類別→「預設」）正確。
 * 11. 權限：非管理員看不到審核設定入口，頁內再擋一次（與現行 ReviewSettingsPage 一致）。
 * 12. Word 版預設清單：審核表設定預設帶入 §7.3 Word 文字（非程式 §7.2 文字），著作權含攝影／錄音、肖像含聲音與其他個人資料註1；範例填寫值不得出現。
 * 13. Word 差異點：專家資格第 1 位／第 2 位分開（第 1 位含主治醫師，第 2 位只列部定教職或 N4）——
 *    v1.89.72 Q5 B 起不認職稱，兩位候選池不再區分，此項隨之失效；程式多出的衛教兩項保留；品管類大綱收錄、標無入口；行政鏈不得拿 Word 鏈覆蓋公版新定案。
 * 另：Q2 舊案影響範圍值完全不顯示（v1.89.55 定案 Q2 A：舊案已填的值也不顯示）——MyReviewPage 不再顯示／編輯影響範圍。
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
  "/tmp/settings-move-v18956-test.ts",
  `export { DEFAULT_DOCUMENT_APPROVAL_SETTINGS, DEFAULT_INDICATOR_APPROVAL_SETTINGS, normalizeDocumentApprovalSettings, normalizeIndicatorApprovalSettings, normalizePublicApprovalTemplates, resolvePublicTemplateSteps, resolveV4TemplateSteps, resolveApprovalTemplateSteps, resolveCategoryFlowSteps, resolveIndicatorReviewSettings, resolveReviewSettingsForCategory, mergeApprovalSettingsPatch, normalizeReviewFormItems, resolveReviewFormItems, V4_APPROVAL_TEMPLATE_STEPS, V4_REVISION_TEMPLATE_STEPS, V4_CREATE_TEMPLATE_STEPS, V4_ABOLISH_TEMPLATE_STEPS, cloneTemplateSteps, validateSubCategoryFlowSteps, validateTemplateSteps, templateKeyFor, emptyGuidelineDoc } from "${ROOT}/src/lib/documents";\n` +
    `export { WORD_REVIEW_FORM_TEMPLATES, REVIEW_FORM_TEMPLATES, resolveWordReviewFormTemplate, resolveEffectiveReviewCheckItems, resolveCaseReviewFormTemplate, resolveReviewFormTemplate, resolveWizardCheckItems, computeWizardProgress, normalizeReviewCheckItems, REQUIRED_CHECK_ITEM_IDS } from "${ROOT}/src/lib/reviewFormWizard";\n` +
    `export { buildReviewCase, buildReviewCaseForDoc, normalizeReviewCase, resolveExpertAssigneeDefaults, emptyExpertPick } from "${ROOT}/src/lib/reviewCases";\n` +
    `export { findExpertCandidates, isExpertQualified, buildApprovalScope } from "${ROOT}/src/lib/orgStructure";\n`,
);
await build({
  entryPoints: ["/tmp/settings-move-v18956-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/settings-move-v18956-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/settings-move-v18956-test.cjs")(
  "/tmp/settings-move-v18956-test.cjs",
);

const read = (rel) => readFileSync(resolve(ROOT, rel), "utf8");
const reviewSettingsPage = read("src/features/ReviewSettingsPage.tsx");
const docSettingsPage = read("src/features/DocumentSettingsPage.tsx");
const indSettingsPage = read("src/features/IndicatorSettingsPage.tsx");
const myReviewPage = read("src/features/MyReviewPage.tsx");
const versionTs = read("src/version.ts");
const pkg = JSON.parse(read("package.json"));

const actor = { id: "900001", name: "測試管理員" };
function makeDoc() {
  return {
    ...lib.emptyGuidelineDoc(),
    category: "照護標準",
    subCategory: "專科",
    status: "正式",
    code: "DOC-001",
    name: "測試文件",
    version: "v1.0",
  };
}
function scopeOf() {
  return { leaderIds: ["1002"], leaderNames: ["張組長"], convenerIds: ["1003"] };
}

/* ---------- 1. 三區皆在；文件／指標設定頁只留非審核設定 ---------- */
// v1.89.57：原第 6 區「審核表設定」已移出為獨立頁 review-form-settings
//（見 test-v1.89.57-review-form-settings.mjs），本頁剩三區。
check("1. 審核設定頁三區皆在；文件／指標設定頁只剩非審核設定", () => {
  has(reviewSettingsPage, "負責小組", "審核設定頁應有負責小組區");
  lacks(reviewSettingsPage, "<h2>審核流程公版</h2>", "審核設定頁不應再有審核流程公版區（v1.89.63 已移除，改為獨立審核流程設定頁）");
  lacks(reviewSettingsPage, "<h2>每類別審核關卡</h2>", "審核設定頁不應再有每類別審核關卡區（v1.89.63 已移除，關卡改在設定負責小組內）");
  lacks(reviewSettingsPage, "<h2>指標送審方式</h2>", "審核設定頁不應再有指標送審方式區（v1.89.66 已移除，指標流程走各類審核流程設定）");
  has(reviewSettingsPage, "修審提醒設定", "審核設定頁應有修審提醒單一設定區");
  lacks(reviewSettingsPage, "<h2>審核表設定</h2>", "審核設定頁不應再有審核表設定區（v1.89.57 已移出為獨立頁）");
  lacks(reviewSettingsPage, "openCheckModal", "審核設定頁不應再有審核表彈窗開啟函式");
  lacks(reviewSettingsPage, "reviewFormItems", "審核設定頁不應再讀寫舊版每類別設定");
  has(reviewSettingsPage, "SubCategoryFlowSettings", "負責小組區應沿用 SubCategoryFlowSettings");
  lacks(reviewSettingsPage, "ApprovalStepsEditor", "審核設定頁不應再沿用關卡編輯器（v1.89.63：關卡編輯器改在獨立流程設定頁與設定負責小組內）");
  has(docSettingsPage, "文件類別", "文件設定頁應留文件類別");
  has(docSettingsPage, "子類", "文件設定頁應留子類");
  has(indSettingsPage, "品管組別", "指標設定頁應留品管組別對照");
  has(indSettingsPage, "子類", "指標設定頁應留指標子類");
});

/* ---------- 2. Q3 B：無殘留區塊、按鈕與殘留文字 ---------- */
check("2. 搬移後文件／指標設定頁無殘留區塊、按鈕與殘留文字（Q3 B）", () => {
  lacks(docSettingsPage, "<h2>送審設定</h2>", "文件設定頁不應留送審設定區塊");
  lacks(docSettingsPage, "設定負責小組及審核關卡", "文件設定頁不應留送審設定彈窗按鈕");
  lacks(docSettingsPage, "修審提醒設定", "文件設定頁不應留修審提醒區塊");
  lacks(docSettingsPage, "ApprovalStepsEditor", "文件設定頁不應留關卡編輯器");
  lacks(docSettingsPage, "SubCategoryFlowSettings", "文件設定頁不應留負責小組元件");
  lacks(docSettingsPage, "已移至審核作業", "文件設定頁不應留提示加連結（Q3 B 直接拿掉）");
  lacks(indSettingsPage, "送審設定方式", "指標設定頁不應留送審設定方式");
  lacks(indSettingsPage, "分開設定的維度", "指標設定頁不應留分開設定維度");
  lacks(indSettingsPage, "修審提醒設定", "指標設定頁不應留修審提醒區塊");
  lacks(indSettingsPage, "ApprovalStepsEditor", "指標設定頁不應留關卡編輯器");
  lacks(indSettingsPage, "SubCategoryFlowSettings", "指標設定頁不應留負責小組元件");
  lacks(indSettingsPage, "已移至審核作業", "指標設定頁不應留提示加連結（Q3 B 直接拿掉）");
});

/* ---------- 3. 儲存拆分 ---------- */
check("3. 儲存拆分：欄位級合併寫入，他人欄位不得被清空或還原", () => {
  const current = lib.normalizeDocumentApprovalSettings({
    templates: { "照護標準": lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS) },
    review: { remindDaysBefore: [30], remindTimes: 1, overdueEscalateRole: "", manualRemindEnabled: true, annualReviewMonths: 12, revisionIntervalMonths: 36 },
    responsibleGroups: { "照護標準": { reviewGroupId: "g1", reviewWorkGroupId: "w1" } },
    categories: ["照護標準", "衛教教材"],
    indicator: { mode: "分開設定", splitBy: "依子類", subCategories: ["結構類"], templatesByGroup: {}, templatesBySubCategory: {} },
  });
  // 審核設定頁改關卡：只寫 templates，其餘欄位原值保留。
  const afterSteps = lib.mergeApprovalSettingsPatch(current, {
    templates: { "照護標準": [{ phase: "專業審查", role: "督導", enabled: true }] },
  });
  assert(afterSteps.templates["照護標準"][0].role === "督導", "關卡應寫入新值");
  assert(eq(afterSteps.categories, ["照護標準", "衛教教材"]), "改關卡不應動到文件類別");
  assert(eq(afterSteps.review.remindDaysBefore, [30]), "改關卡不應動到修審提醒");
  assert(afterSteps.responsibleGroups["照護標準"].reviewGroupId === "g1", "改關卡不應動到負責小組");
  assert(afterSteps.indicator.mode === "分開設定", "改關卡不應動到指標舊存值（mode 存值保留，v1.89.66 起解析器不再讀取）");
  // 文件設定頁改類別名稱：只寫 categories／subCategories，關卡不得被清空或還原。
  const afterCategories = lib.mergeApprovalSettingsPatch(afterSteps, {
    categories: ["照護標準", "衛教教材", "新類別"],
    subCategories: { "照護標準": ["專科"] },
  });
  assert(afterCategories.templates["照護標準"][0].role === "督導", "改類別後關卡不得被還原");
  assert(eq(afterCategories.categories, ["照護標準", "衛教教材", "新類別"]), "類別應寫入新值");
  // 指標設定頁改子類：只寫 indicator.subCategories，mode／分開關卡不得被清空。
  const afterIndicator = lib.mergeApprovalSettingsPatch(afterCategories, {
    indicator: { subCategories: ["結構類", "過程類", "結果類", "新子類"] },
  });
  assert(afterIndicator.indicator.mode === "分開設定", "改指標子類不應動到送審方式");
  assert(afterIndicator.indicator.splitBy === "依子類", "改指標子類不應動到分開維度");
  assert(eq(afterIndicator.indicator.subCategories, ["結構類", "過程類", "結果類", "新子類"]), "指標子類應寫入新值");
  assert(afterIndicator.templates["照護標準"][0].role === "督導", "改指標子類不應動到文件關卡");
  // 負責小組、修審提醒同理交叉驗證。
  const afterGroup = lib.mergeApprovalSettingsPatch(afterIndicator, {
    responsibleGroups: { "照護標準": { reviewGroupId: "g2", reviewWorkGroupId: "" } },
  });
  assert(afterGroup.responsibleGroups["照護標準"].reviewGroupId === "g2", "負責小組應寫入新值");
  assert(afterGroup.templates["照護標準"][0].role === "督導", "改負責小組不應動到關卡");
  const afterReminder = lib.mergeApprovalSettingsPatch(afterGroup, {
    review: { remindDaysBefore: [60, 30], remindTimes: 2, overdueEscalateRole: "", manualRemindEnabled: true, annualReviewMonths: 12, revisionIntervalMonths: 36 },
  });
  assert(eq(afterReminder.review.remindDaysBefore, [60, 30]), "修審提醒應寫入新值");
  assert(afterReminder.responsibleGroups["照護標準"].reviewGroupId === "g2", "改修審提醒不應動到負責小組");
});

/* ---------- 4. 關卡編輯解析 ---------- */
check("4. 關卡編輯：類別模板優先於公版；未設定沿用公版；指標分開設定舊存值不再讀取（v1.89.66）", () => {
  const customSteps = [
    { phase: "專業審查", role: "督導", enabled: true },
    { phase: "行政審查", role: "組員審核", enabled: true },
    { phase: "行政審查", role: "組長", enabled: true },
    { phase: "行政審查", role: "品管組副召集人", enabled: true },
    { phase: "行政審查", role: "品管組召集人", enabled: true },
    { phase: "行政審查", role: "公告", enabled: true },
  ];
  const settings = {
    templates: { "照護標準": customSteps },
    publicTemplates: lib.normalizePublicApprovalTemplates({}),
    indicator: lib.normalizeIndicatorApprovalSettings({
      mode: "分開設定",
      splitBy: "依品管組",
      templatesByGroup: { g1: customSteps },
    }),
  };
  const resolvedCustom = lib.resolveV4TemplateSteps(settings.templates, "照護標準", "", "修訂", settings.publicTemplates);
  assert(eq(resolvedCustom.map((s) => s.role), ["督導", "組員審核", "組長", "品管組副召集人", "品管組召集人", "公告"]), "類別自訂模板應優先於公版");
  const resolvedDefault = lib.resolveV4TemplateSteps(settings.templates, "衛教教材", "", "修訂", settings.publicTemplates);
  assert(resolvedDefault.length === 10 && resolvedDefault[0].role === "專家", "未設定類別應沿用公版修訂鏈 10 關");
  const resolvedCreate = lib.resolveV4TemplateSteps(settings.templates, "衛教教材", "", "制定", settings.publicTemplates);
  assert(resolvedCreate.length === 10 && resolvedCreate.filter((s) => s.role === "專家").length === 2, "未設定類別制定應沿用公版 10 關（專家 2 位，v1.89.63 Q2 B）");
  const resolvedAbolish = lib.resolveV4TemplateSteps(settings.templates, "衛教教材", "", "廢止", settings.publicTemplates);
  assert(eq(resolvedAbolish.map((s) => s.role), ["組長", "執行幹事", "品管組副召集人", "品管組召集人", "品管組召集人"]), "未設定類別廢止應沿用公版 5 關行政鏈");
  // v1.89.66：指標分開設定舊存值不再由解析器讀取，指標一律走各類審核流程設定。
  const split = lib.resolveCategoryFlowSteps(settings, "護理指標", "", "修訂");
  assert(split.length === 10 && split[0].role === "專家", "指標分開設定舊存值不應再被讀到，應退回修訂流程模板 10 關");
  const splitAbolish = lib.resolveCategoryFlowSteps(settings, "護理指標", "", "廢止");
  assert(splitAbolish.length === 5, "指標廢止應退回廢止流程模板 5 關");
});

/* ---------- 5. 公版編輯 ---------- */
check("5. 公版編輯：未自訂類別跟著變；已自訂類別不變；已送審案件不受影響", () => {
  const editedPublic = lib.normalizePublicApprovalTemplates({
    create: lib.cloneTemplateSteps(lib.V4_CREATE_TEMPLATE_STEPS),
    revise: [
      { phase: "專業審查", role: "專家", enabled: true },
      { phase: "專業審查", role: "專家", enabled: true },
      { phase: "專業審查", role: "督導", enabled: true },
      { phase: "行政審查", role: "組員審核", enabled: true },
      { phase: "行政審查", role: "組長", enabled: true },
      { phase: "行政審查", role: "品管組副召集人", enabled: true },
      { phase: "行政審查", role: "品管組召集人", enabled: true },
      { phase: "行政審查", role: "副主任", enabled: true },
      { phase: "行政審查", role: "公告", enabled: true },
    ],
    abolish: lib.cloneTemplateSteps(lib.V4_ABOLISH_TEMPLATE_STEPS),
  });
  const customSteps = [
    { phase: "專業審查", role: "督導", enabled: true },
    { phase: "行政審查", role: "組員審核", enabled: true },
    { phase: "行政審查", role: "組長", enabled: true },
    { phase: "行政審查", role: "品管組副召集人", enabled: true },
    { phase: "行政審查", role: "品管組召集人", enabled: true },
    { phase: "行政審查", role: "公告", enabled: true },
  ];
  const settings = { templates: { "照護標準": customSteps }, publicTemplates: editedPublic };
  const followsPublic = lib.resolveV4TemplateSteps(settings.templates, "衛教教材", "", "修訂", settings.publicTemplates);
  assert(followsPublic.length === 9 && followsPublic.some((s) => s.role === "副主任"), "未自訂類別應跟著改版後的公版變（9 關，含副主任）");
  const staysCustom = lib.resolveV4TemplateSteps(settings.templates, "照護標準", "", "修訂", settings.publicTemplates);
  assert(eq(staysCustom.map((s) => s.role), ["督導", "組員審核", "組長", "品管組副召集人", "品管組召集人", "公告"]), "已自訂類別不應跟著公版變");
  // 已送審案件不受影響：建案快照的關卡不因公版再改而變。
  const doc = makeDoc();
  const built = lib.buildReviewCaseForDoc(
    doc,
    "修訂",
    { revisionContent: "理由", abolishReason: "", submitNote: "", impactScope: "", alternativeDoc: "", revisionDiff: [] },
    lib.resolveV4TemplateSteps(settings.templates, "衛教教材", "", "修訂", settings.publicTemplates),
    scopeOf(),
    actor,
    [],
    { flowVersion: "v4" },
  );
  assert(built.ok && built.reviewCase.approvalSteps.length === 9, "建案時應快照當下公版（9 關）");
  const editedAgain = lib.normalizePublicApprovalTemplates({});
  const afterReEdit = lib.resolveV4TemplateSteps(settings.templates, "衛教教材", "", "修訂", editedAgain);
  assert(afterReEdit.length === 10, "公版改回後新案應為 10 關");
  assert(built.reviewCase.approvalSteps.length === 9, "已送審案件快照仍為 9 關，不受公版再改影響");
});

/* ---------- 6. 修審提醒合併 ---------- */
check("6. 修審提醒合併：單一設定；指標舊值保留、不再讀取", () => {
  const settings = lib.normalizeDocumentApprovalSettings({
    review: { remindDaysBefore: [30], remindTimes: 1, overdueEscalateRole: "", manualRemindEnabled: true, annualReviewMonths: 12, revisionIntervalMonths: 36 },
    indicator: {
      mode: "共用設定",
      splitBy: "依品管組",
      subCategories: ["結構類", "過程類", "結果類"],
      reviewReminder: { remindDaysBefore: [60, 14], annualReviewMonths: 6, revisionIntervalMonths: 24 },
      reviewReminders: {},
      templatesByGroup: {},
      templatesBySubCategory: {},
    },
  });
  // 指標舊值與文件值不同時，以文件設定值為單一值（§8，不得靜默覆蓋的記錄見實作報告）。
  const forIndicator = lib.resolveIndicatorReviewSettings(settings, "共用設定");
  assert(eq(forIndicator.remindDaysBefore, [30]), "指標到期提醒應讀單一設定 30 天，不讀指標舊值 60、14 天");
  assert(forIndicator.annualReviewMonths === 12 && forIndicator.revisionIntervalMonths === 36, "指標間隔月數應讀單一設定 12／36 個月");
  const forDoc = lib.resolveReviewSettingsForCategory(settings, "護理指標");
  assert(eq(forDoc.remindDaysBefore, forIndicator.remindDaysBefore), "文件與指標應讀同一套單一設定");
  // 舊存值保留不刪（正規化仍收），只是不再讀取。
  assert(eq(settings.indicator.reviewReminder.remindDaysBefore, [60, 14]), "指標舊提醒值應保留在設定檔內、不刪除");
  // 單一設定改一次，兩邊到期日計算皆跟著變。
  const changed = lib.normalizeDocumentApprovalSettings({
    ...settings,
    review: { remindDaysBefore: [45], remindTimes: 1, overdueEscalateRole: "", manualRemindEnabled: true, annualReviewMonths: 10, revisionIntervalMonths: 30 },
  });
  assert(eq(lib.resolveIndicatorReviewSettings(changed).remindDaysBefore, [45]), "單一設定改天數後指標應跟著變");
  assert(lib.resolveReviewSettingsForCategory(changed, "衛教教材").annualReviewMonths === 10, "單一設定改月數後文件應跟著變");
});

/* ---------- 7. 審核表設定五項 ---------- */
check("7. 審核表設定：確認項目可存取、建新案時生效；子類 fallback 正確", () => {
  const stored = {
    "照護標準": [
      { id: "outline-specialty", group: "大綱", kind: "specific", text: "專科自訂大綱文字。", appliesToSubCategories: ["專科"], canBeNotApplicable: true },
      { id: "content", group: "內容", kind: "common", text: "內容正確、簡潔、流暢。", canBeNotApplicable: false },
    ],
  };
  const settings = { reviewFormItems: lib.normalizeReviewFormItems(stored) };
  const items = lib.resolveEffectiveReviewCheckItems(settings, "照護標準", "專科");
  assert(items.length === 2 && items[0].text === "專科自訂大綱文字。", "已存設定應優先於 Word 預設");
  // 子類 fallback：管路無專屬 key 時沿用類別 key。
  const forTubing = lib.resolveEffectiveReviewCheckItems(settings, "照護標準", "管路");
  assert(forTubing.length === 2, "子類無專屬設定時應沿用類別設定");
  // 未設定類別沿用 Word 預設。
  const wordDefault = lib.resolveEffectiveReviewCheckItems(settings, "衛教教材", "");
  assert(wordDefault.length === 9, "未設定類別應沿用 Word 預設（衛教教材 9 項）");
  // 必要項目正規化鎖定不可不適用。
  const locked = lib.normalizeReviewFormItems({
    "照護標準": [{ id: "content", group: "內容", kind: "common", text: "x", canBeNotApplicable: true }],
  });
  assert(locked["照護標準"][0].canBeNotApplicable === false, "必要項目 content 正規化時應鎖定不可不適用");
});

/* ---------- 8. 文字改寫快照 ---------- */
check("8. 確認項目文字改寫：新案顯示新文字；已送審舊案仍顯示舊文字（快照）", () => {
  const editedItems = lib.resolveEffectiveReviewCheckItems(null, "照護標準", "專科").map((item) =>
    item.id === "format-size" ? { ...item, text: "改寫後的字型大小文字。" } : item,
  );
  const doc = makeDoc();
  const built = lib.buildReviewCaseForDoc(
    doc,
    "修訂",
    { revisionContent: "理由", abolishReason: "", submitNote: "", impactScope: "", alternativeDoc: "", revisionDiff: [] },
    lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS),
    scopeOf(),
    actor,
    [],
    { flowVersion: "v4", checkItems: editedItems },
  );
  assert(built.ok, "建案應成功");
  const snapshot = built.reviewCase.checkItems;
  assert(snapshot.find((i) => i.id === "format-size").text === "改寫後的字型大小文字。", "新案快照應為改寫後文字");
  // 管理員再改寫一次，舊案快照不跟著變（normalize 回讀亦同）。
  const reloaded = lib.normalizeReviewCase(built.reviewCase.id, JSON.parse(JSON.stringify(built.reviewCase)));
  assert(reloaded.checkItems.find((i) => i.id === "format-size").text === "改寫後的字型大小文字。", "舊案快照回讀後仍為建案時文字");
  const template = lib.resolveCaseReviewFormTemplate(reloaded.checkItems, "照護標準");
  assert(template.items.find((i) => i.id === "format-size").text === "改寫後的字型大小文字。", "wizard 應讀快照文字，不讀現行設定");
  // 無快照的舊案沿用程式常數（建案當時的文字）。
  const legacy = lib.resolveCaseReviewFormTemplate([], "照護標準");
  assert(legacy.items.find((i) => i.id === "format-size").text.includes("標題 18 號"), "無快照舊案應沿用程式常數文字");
});

/* ---------- 9. 不適用開關與進度 ---------- */
check("9. 不適用開關：非必要項目可勾且進度正確；必要項目鎖定不可勾", () => {
  const fields = lib.resolveEffectiveReviewCheckItems(null, "照護標準", "專科");
  const template = { category: "照護標準", items: fields, publicSignature: false, publishChannel: "KM" };
  const reviewCase = lib.buildReviewCase({
    kind: "修訂",
    targetKind: "文件",
    targetId: "d1",
    targetCode: "DOC-001",
    targetName: "測試文件",
    targetVersion: "v1.0",
    reviewGroupId: "",
    reviewWorkGroupId: "",
    leaderIds: [],
    leaderNames: [],
    convenerIds: [],
    revisionContent: "理由",
    abolishReason: "",
    submitNote: "",
    impactScope: "",
    alternativeDoc: "",
    revisionOfVersion: "",
    revisionDiff: [],
    docStatusBefore: "正式",
    templateSteps: lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS),
    flowVersion: "v4",
    actor,
  });
  const progressOf = (checklist) =>
    lib.computeWizardProgress({ reviewCase, template, fields, checklist, publicSignature: null, subCategory: "專科" });
  // 全部勾不適用（必要項目除外）應算完成：非必要項目勾不適用即完成，必要項目仍須勾選。
  const allNotApplicable = fields
    .filter((item) => !lib.REQUIRED_CHECK_ITEM_IDS.includes(item.id))
    .map((item) => ({ id: item.id, checked: false, notApplicable: true }));
  const partial = progressOf(allNotApplicable);
  const confirmPartial = partial.steps.find((s) => s.id === "confirm");
  assert(confirmPartial.done === fields.length - lib.REQUIRED_CHECK_ITEM_IDS.filter((id) => fields.some((f) => f.id === id)).length, "非必要項目勾不適用應計入完成");
  // 必要項目勾不適用也不算完成。
  const withRequiredNA = [
    ...allNotApplicable,
    { id: "content", checked: false, notApplicable: true },
  ];
  const confirmRequired = progressOf(withRequiredNA).steps.find((s) => s.id === "confirm");
  assert(confirmRequired.done === confirmPartial.done, "必要項目勾不適用不應計入完成");
  // 逐項開關關掉不適用的項目，勾不適用也不算完成。
  const lockedFields = fields.map((item) =>
    item.id === "format-size" ? { ...item, canBeNotApplicable: false } : item,
  );
  const lockedTemplate = { ...template, items: lockedFields };
  const lockedProgress = lib.computeWizardProgress({
    reviewCase,
    template: lockedTemplate,
    fields: lockedFields,
    checklist: [{ id: "format-size", checked: false, notApplicable: true }],
    publicSignature: null,
    subCategory: "專科",
  });
  assert(lockedProgress.steps.find((s) => s.id === "confirm").done === 0, "開關關掉不適用的項目，勾不適用不應計入完成");
  // wizard 顯示項目仍依子類篩選（專科大綱只列專科變體）。
  const shown = lib.resolveWizardCheckItems(template, { showSubmitterAnswers: true, confirmItems: {}, stepSignatures: {} }, "專科");
  assert(shown.some((i) => i.id === "outline-specialty") && !shown.some((i) => i.id === "outline-tubing"), "專科子類應只顯示專科大綱變體");
});

/* ---------- 10. 適用對象隔離 ---------- */
check("10. 適用對象：改某類別不影響其他類別；子類 fallback 正確", () => {
  const settings = {
    reviewFormItems: lib.normalizeReviewFormItems({
      "照護標準": [{ id: "content", group: "內容", kind: "common", text: "照護標準專用內容文字。", canBeNotApplicable: false }],
    }),
  };
  const care = lib.resolveEffectiveReviewCheckItems(settings, "照護標準", "");
  assert(care.find((i) => i.id === "content").text === "照護標準專用內容文字。", "照護標準應讀自己的設定");
  const edu = lib.resolveEffectiveReviewCheckItems(settings, "衛教教材", "");
  assert(edu.find((i) => i.id === "content").text.includes("用語適合民眾閱讀"), "衛教教材不應被照護標準設定影響，應沿用 Word 預設");
  const withDefault = {
    reviewFormItems: lib.normalizeReviewFormItems({
      "照護標準": [{ id: "content", group: "內容", kind: "common", text: "照護標準專用內容文字。", canBeNotApplicable: false }],
      "預設": [{ id: "content", group: "內容", kind: "common", text: "預設內容文字。", canBeNotApplicable: false }],
    }),
  };
  const fallback = lib.resolveEffectiveReviewCheckItems(withDefault, "護理技術", "");
  assert(fallback.find((i) => i.id === "content").text === "預設內容文字。", "無類別設定時應沿用「預設」key");
  const subFallback = lib.resolveReviewFormItems(withDefault, "照護標準", "管路");
  assert(subFallback && subFallback[0].text === "照護標準專用內容文字。", "子類無專屬 key 時應沿用類別 key");
});

/* ---------- 11. 權限 ---------- */
check("11. 權限：審核設定頁僅管理員，頁內再擋一次", () => {
  has(reviewSettingsPage, "isAdmin", "審核設定頁應以 isAdmin 判斷");
  has(reviewSettingsPage, "送審設定僅限系統管理員設定", "非管理員應看到僅限管理員提示");
  has(reviewSettingsPage, "page.admin", "審核設定入口權限鍵應為 page.admin（見 v1.89.46 測試）");
  has(reviewSettingsPage, "updateApprovalSettings", "審核設定頁儲存應走欄位級合併寫入");
});

/* ---------- 12. Word 版預設清單 ---------- */
check("12. Word 版預設清單：著作權含攝影／錄音、肖像含聲音與其他個人資料；範例填寫值不得出現", () => {
  const wordJson = JSON.stringify(lib.WORD_REVIEW_FORM_TEMPLATES);
  const copyright = lib.WORD_REVIEW_FORM_TEMPLATES["照護標準"].items.find((i) => i.id === "media-copyright");
  assert(copyright.text === "有繪圖／拍照／攝影／錄音者，須附著作權轉讓同意書。", "著作權預設文字應含攝影／錄音（Word 版）");
  const portrait = lib.WORD_REVIEW_FORM_TEMPLATES["照護標準"].items.find((i) => i.id === "media-portrait");
  assert(portrait.text.includes("聲音、其他個人資料"), "肖像預設文字應含聲音、其他個人資料（Word 版）");
  assert(portrait.text.includes("註1"), "肖像預設文字應含註1（Word 版）");
  const programCopyright = lib.REVIEW_FORM_TEMPLATES["照護標準"].items.find((i) => i.id === "media-copyright");
  assert(!programCopyright.text.includes("攝影"), "程式版對照仍維持舊文字（只作對照，不當定稿）");
  for (const value of ["護理-腫瘤-3-0029", "非黑色素瘤皮膚癌照護標準", "廖O凱", "114/10/31"]) {
    assert(!wordJson.includes(value), `Word 預設清單不應出現範例填寫值「${value}」`);
  }
  assert(!wordJson.includes("9B"), "Word 預設清單不應出現範例單位「9B」");
  const wordCare = lib.resolveWordReviewFormTemplate("照護標準");
  assert(wordCare.items.some((i) => i.id === "outline-specialty"), "Word 預設應含專科大綱變體");
  const wordEdu = lib.resolveWordReviewFormTemplate("衛教教材");
  assert(wordEdu.items.length === 9, "衛教教材 Word 預設應為 9 項");
});

/* ---------- 13. Word 差異點 ---------- */
check("13. Word 差異點：專家資格分位、衛教多出兩項保留、品管類收錄、行政鏈不拿 Word 鏈覆蓋", () => {
  const users = [
    { staffId: "A1", name: "主治醫師甲", title: "主治醫師", status: "啟用", memberships: [] },
    { staffId: "A2", name: "教授乙", title: "教授", status: "啟用", memberships: [] },
    { staffId: "A3", name: "N4 丙", title: "護理師", status: "啟用", memberships: [{ groupId: "g", roles: ["N4"] }] },
    { staffId: "A4", name: "停用丁", title: "主治醫師", status: "停用", memberships: [] },
  ];
  const first = lib.findExpertCandidates(users, "first").map((u) => u.staffId);
  const second = lib.findExpertCandidates(users, "second").map((u) => u.staffId);
  assert(first.includes("A1"), "第 1 位專家候選應含主治醫師");
  // v1.89.72 Q5 B：主治醫師／部定教職不認職稱（以識別證搜尋為準），第 1／2 位
  // 候選池不再以職稱區分；v1.89.56「第 2 位不含僅具主治醫師資格者」隨之失效。
  assert(second.includes("A1"), "第 2 位專家候選現亦含主治醫師（Q5 B：不認職稱）");
  assert(second.includes("A2") && second.includes("A3"), "第 2 位專家候選應含部定教職與 N4");
  assert(!first.includes("A4") && !second.includes("A4"), "停用者兩格皆應排除");
  // 逐格核對：第 2 格選主治醫師現應通過（Q5 B）。
  const resolved = lib.resolveExpertAssigneeDefaults(
    [{ source: "internal", staffId: "A2" }, { source: "internal", staffId: "A1" }],
    [0, 1],
    [{}, {}],
    lib.findExpertCandidates(users, "first"),
    [lib.findExpertCandidates(users, "first"), lib.findExpertCandidates(users, "second")],
  );
  assert(resolved.ok, "第 2 格選主治醫師現應通過逐格核對（Q5 B）");
  const resolvedOk = lib.resolveExpertAssigneeDefaults(
    [{ source: "internal", staffId: "A1" }, { source: "internal", staffId: "A2" }],
    [0, 1],
    [{}, {}],
    lib.findExpertCandidates(users, "first"),
    [lib.findExpertCandidates(users, "first"), lib.findExpertCandidates(users, "second")],
  );
  assert(resolvedOk.ok, "第 1 位主治醫師＋第 2 位教授應通過逐格核對");
  // 程式多出的衛教兩項保留（§7.5 第 2 點，待使用者確認是否保留，本版先保留）。
  const wordEdu = lib.WORD_REVIEW_FORM_TEMPLATES["衛教教材"].items;
  assert(wordEdu.some((i) => i.id === "media-source"), "衛教「圖／照片／影片／音樂來源已註明」應保留（待確認）");
  assert(wordEdu.find((i) => i.id === "content").text.includes("用語適合民眾閱讀"), "衛教內容「用語適合民眾閱讀」應保留（待確認）");
  // 品管類大綱收錄於作業標準模板（系統無此類別，暫無入口，不新增類別）。
  const qc = lib.WORD_REVIEW_FORM_TEMPLATES["作業標準"].items.find((i) => i.id === "outline-qc");
  assert(qc && qc.text.startsWith("品管類："), "品管類大綱應收錄於作業標準模板");
  // 行政鏈以公版新定案為準，不得拿 Word 鏈覆蓋。
  assert(eq(lib.V4_ABOLISH_TEMPLATE_STEPS.map((s) => s.role), ["組長", "執行幹事", "品管組副召集人", "品管組召集人", "品管組召集人"]), "廢止公版應為組長→執行幹事→副召集人→召集人→公告體系的行政鏈（非 Word 標準組審查人員→召集人→副主任）");
  assert(!lib.V4_REVISION_TEMPLATE_STEPS.some((s) => s.role === "副主任"), "修訂公版預設鏈不應含副主任（範本仍可選）");
});

/* ---------- Q2 舊案影響範圍值完全不顯示 ---------- */
check("Q2 舊案影響範圍：MyReviewPage 不再顯示／編輯影響範圍（舊案已填的值也不顯示）", () => {
  lacks(myReviewPage, "影響範圍：", "審核作業不應再顯示影響範圍值（舊案已填者亦同）");
  lacks(myReviewPage, 'placeholder="影響範圍"', "審核作業不應再有影響範圍輸入欄");
  lacks(myReviewPage, "item.impactScope &&", "審核作業不應再以 impactScope 有值為顯示條件");
});

/* ---------- 版號 ---------- */
check("版號：v1.89.58（src/version.ts 與 package.json 同步）", () => {
  assert(versionTs.includes('VERSION = "1.89.72"'), "src/version.ts 應為 1.89.72");
  assert(pkg.version === "1.89.72", "package.json 應為 1.89.72");
});

console.log(`\nPASS ${pass} checks`);
