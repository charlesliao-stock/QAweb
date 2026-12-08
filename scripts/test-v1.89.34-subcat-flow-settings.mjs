/**
 * 子類審核流程＋審核表欄位勾選設定斷言測試（2026-12-06，v1.89.34；計畫
 * ~/workspace/goals/goal/hidden_files/subcat_flow_settings_plan.md）：
 *
 * 1. 無設定時回退預設五關（v2，組長複審關已移除）＋全部欄位顯示。
 * 2. 每子類流程開關＋排序＋檢核（專業／行政各至少一關、審查員關必須開啟）。
 * 3. 欄位解析鏈（子類→類別→預設）；衛教表面效度只在衛教教材顯示。
 * 4. 快照：建案後改設定，舊案流程與欄位不變；新案套用新設定；flowKey 正確。
 * 5. 舊案相容：normalizeReviewCase 無快照欄位時補全部顯示。
 * 6. Key 對照：lib 文件 5 卡（v1.89.47 Q3 A：作業標準已刪）、指標 3 卡的
 *    模板 key 與欄位 key 保留（舊案相容）；2026-12-07 新增：送審設定主要
 *    入口改為新規六類方塊（REVIEW_SUBMISSION_TARGETS），key 以
 *    templateKeyFor(類別, 子類) 完整比對；「護理技術」類別 key 不可與
 *    「照護標準／技術」混淆。v1.89.47（Q4 B）：舊子類流程與審核表設定
 *    （舊案相容）區已移除，元件只剩六類方塊（只設定負責小組）。
 * 7. 接線（靜態）：設定視窗掛載元件、指標頁有設定入口、兩處建案傳入
 *    reviewFormFields；rules／RLS 不需改（systemParams／reviewCases 無欄位白名單）。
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
  "/tmp/subcat-flow-settings-test.ts",
  `export { DEFAULT_APPROVAL_TEMPLATE_STEPS, cloneTemplateSteps, buildApprovalSteps, resolveApprovalTemplateSteps, templateKeyFor, validateTemplateSteps, validateSubCategoryFlowSteps, REVIEW_CONFIRM_ITEMS, DOCUMENT_FLOW_TARGETS, INDICATOR_FLOW_TARGETS, resolveReviewFormFields, defaultReviewFormFields, normalizeReviewFormFields, normalizeDocumentApprovalSettings, confirmItemsForCategory, visibleConfirmItems, visibleStepSignatures, emptyGuidelineDoc } from "${ROOT}/src/lib/documents";\n` +
  `export { buildReviewCaseForDoc, buildReviewCaseForIndicator, normalizeReviewCase } from "${ROOT}/src/lib/reviewCases";\n`,
);
await build({
  entryPoints: ["/tmp/subcat-flow-settings-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/subcat-flow-settings-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/subcat-flow-settings-test.cjs")("/tmp/subcat-flow-settings-test.cjs");

const actor = { id: "9999", name: "提出人" };
const scope = { leaderIds: ["1001"], leaderNames: ["組長"], convenerIds: ["1002"] };
const input = {
  revisionContent: "",
  abolishReason: "",
  submitNote: "審閱說明",
  impactScope: "",
  alternativeDoc: "",
  revisionDiff: [],
};
function makeDoc() {
  return {
    ...lib.emptyGuidelineDoc(),
    id: "doc-1",
    code: "護理-腫瘤-3-0029",
    name: "非黑色素瘤皮膚癌照護標準",
    category: "照護標準",
    subCategory: "",
    status: "正式",
    version: "v1.0",
    reviewGroupId: "g1",
    reviewWorkGroupId: "wg1",
  };
}

check("無設定時回退預設五關＋全部欄位顯示", () => {
  const steps = lib.resolveApprovalTemplateSteps({}, "照護標準", "", "v2");
  assert(steps.length === 5, "預設模板應為五關");
  assert(lib.buildApprovalSteps(steps, undefined, "v2").length === 5, "預設五關應全數建出");
  assert(
    lib.buildApprovalSteps(steps, undefined, "v2").map((s) => s.role).join("、") ===
      "審查員、督導、執行幹事、品管組召集人、副主任",
    "預設五關順序應為審查員→督導→執行幹事→召集人→副主任",
  );
  const fields = lib.resolveReviewFormFields({}, "照護標準", "");
  assert(fields.showSubmitterAnswers === true, "預設應顯示送審者作答內容");
  assert(
    lib.visibleConfirmItems(fields).length === 7,
    "非衛教類別確認項目應為 7 項（衛教表面效度不適用）",
  );
  assert(
    lib.visibleStepSignatures(fields, lib.buildApprovalSteps(steps, undefined, "v2")).length === 5,
    "預設五關簽章應全數顯示",
  );
  const indFields = lib.resolveReviewFormFields({}, "護理指標", "結果類");
  assert(indFields.showSubmitterAnswers === true, "指標無設定時亦應全部顯示");
});

check("每子類流程開關＋排序：關掉督導／副主任後建案只剩 3 關、順序即模板順序", () => {
  const custom = lib
    .cloneTemplateSteps()
    .map((step) => ({ ...step, enabled: !(step.role === "督導" || step.role === "副主任") }));
  const resolved = lib.resolveApprovalTemplateSteps({ "照護標準": custom }, "照護標準", "", "v2");
  const built = lib.buildApprovalSteps(resolved, undefined, "v2");
  assert(built.length === 3, "關掉 2 關後應剩 3 關");
  assert(
    built.map((s) => s.role).join("、") === "審查員、執行幹事、品管組召集人",
    "剩餘關卡順序應即模板順序",
  );
  const reordered = [
    { phase: "行政審查", role: "執行幹事", enabled: true },
    { phase: "專業審查", role: "審查員", enabled: true },
    { phase: "專業審查", role: "督導", enabled: true },
    { phase: "行政審查", role: "品管組召集人", enabled: true },
    { phase: "行政審查", role: "副主任", enabled: true },
  ];
  const builtReordered = lib.buildApprovalSteps(
    lib.resolveApprovalTemplateSteps({ "作業指導書": reordered }, "作業指導書", "", "v2"),
    undefined,
    "v2",
  );
  assert(builtReordered[0].role === "執行幹事", "上移後的順序應為建案順序");
});

check("流程檢核：專業／行政各至少一關、審查員關必須開啟", () => {
  const noProfessional = lib
    .cloneTemplateSteps()
    .map((step) => ({ ...step, enabled: step.phase === "行政審查" }));
  assert(!lib.validateTemplateSteps(noProfessional, "v2").ok, "專業全關應擋下");
  const noAdmin = lib
    .cloneTemplateSteps()
    .map((step) => ({ ...step, enabled: step.phase === "專業審查" }));
  assert(!lib.validateTemplateSteps(noAdmin, "v2").ok, "行政全關應擋下");
  const noReviewer = lib
    .cloneTemplateSteps()
    .map((step) => ({ ...step, enabled: step.role !== "審查員" }));
  assert(lib.validateTemplateSteps(noReviewer, "v2").ok, "舊模板檢核不擋審查員關（既有缺口）");
  assert(
    !lib.validateSubCategoryFlowSteps(noReviewer, { flowVersion: "v2" }).ok,
    "子類流程儲存檢核應擋下審查員關關閉（否則案件走不出待指派）",
  );
  assert(
    lib.validateSubCategoryFlowSteps(lib.cloneTemplateSteps(), { flowVersion: "v2" }).ok,
    "預設五關應通過子類流程檢核",
  );
});

check("欄位解析鏈：子類→類別→預設", () => {
  const fields = {
    "護理指標": {
      showSubmitterAnswers: false,
      confirmItems: {},
      stepSignatures: {},
    },
    "護理指標／結果類": {
      showSubmitterAnswers: true,
      confirmItems: { "內容": false },
      stepSignatures: { "專業審查／審查員": false },
    },
  };
  const exact = lib.resolveReviewFormFields(fields, "護理指標", "結果類");
  assert(exact.showSubmitterAnswers === true, "子類專屬設定應優先於類別設定");
  assert(exact.confirmItems["內容"] === false, "子類專屬確認項目設定應生效");
  assert(
    exact.stepSignatures["專業審查／審查員"] === false,
    "子類專屬簽章設定應生效",
  );
  const byCategory = lib.resolveReviewFormFields(fields, "護理指標", "過程類");
  assert(
    byCategory.showSubmitterAnswers === false,
    "無子類專屬設定時應退回類別設定",
  );
  const fallback = lib.resolveReviewFormFields(fields, "作業指導書", "");
  assert(fallback.showSubmitterAnswers === true, "無類別設定時應退回全部顯示");
});

check("衛教表面效度只在衛教教材顯示", () => {
  assert(lib.confirmItemsForCategory("衛教教材").length === 8, "衛教教材確認項目為 8 項");
  assert(lib.confirmItemsForCategory("照護標準").length === 7, "非衛教類別確認項目為 7 項");
  const edu = lib.resolveReviewFormFields({}, "衛教教材", "書面");
  assert(lib.visibleConfirmItems(edu).length === 8, "衛教教材應顯示衛教表面效度");
  const forced = lib.resolveReviewFormFields(
    {
      "照護標準": {
        showSubmitterAnswers: true,
        confirmItems: { "衛教表面效度": true },
        stepSignatures: {},
      },
    },
    "照護標準",
    "",
  );
  assert(
    lib.visibleConfirmItems(forced).length === 7,
    "非衛教類別即使設定寫 true，衛教表面效度仍強制不顯示",
  );
});

check("快照：建案後改設定，舊案流程與欄位不變；新案套用新設定", () => {
  const fieldsV1 = lib.resolveReviewFormFields(
    {
      "照護標準": {
        showSubmitterAnswers: true,
        confirmItems: { "內容": false },
        stepSignatures: { "行政審查／副主任": false },
      },
    },
    "照護標準",
    "",
  );
  const steps = lib.resolveApprovalTemplateSteps({}, "照護標準", "", "v2");
  const r1 = lib.buildReviewCaseForDoc(makeDoc(), "審閱", input, steps, scope, actor, [], {
    reviewFormFields: fieldsV1,
    flowVersion: "v2",
  });
  assert(r1.ok && r1.reviewCase, "建案應成功");
  assert(r1.reviewCase.flowKey === "照護標準", "文件案 flowKey 應為子類名");
  assert(
    r1.reviewCase.reviewFormFields.confirmItems["內容"] === false,
    "建案應快照當下欄位設定",
  );
  assert(
    r1.reviewCase.reviewFormFields.stepSignatures["行政審查／副主任"] === false,
    "建案應快照當下簽章設定",
  );
  assert(r1.reviewCase.approvalSteps.length === 5, "建案應快照當下流程");
  // 設定變更後，舊案快照不變
  const fieldsV2 = lib.resolveReviewFormFields(
    {
      "照護標準": {
        showSubmitterAnswers: false,
        confirmItems: {},
        stepSignatures: {},
      },
    },
    "照護標準",
    "",
  );
  assert(
    r1.reviewCase.reviewFormFields.showSubmitterAnswers === true,
    "舊案快照不應隨設定變更",
  );
  const r2 = lib.buildReviewCaseForDoc(makeDoc(), "審閱", input, steps, scope, actor, [], {
    reviewFormFields: fieldsV2,
    flowVersion: "v2",
  });
  assert(
    r2.reviewCase.reviewFormFields.showSubmitterAnswers === false,
    "新案應套用新設定",
  );
  // 自訂流程建案只剩 3 關
  const steps4 = lib
    .cloneTemplateSteps()
    .map((step) => ({ ...step, enabled: !(step.role === "督導" || step.role === "副主任") }));
  const r3 = lib.buildReviewCaseForDoc(makeDoc(), "審閱", input, steps4, scope, actor, [], {
    reviewFormFields: fieldsV1,
    flowVersion: "v2",
  });
  assert(r3.reviewCase.approvalSteps.length === 3, "自訂流程建案應只建出開啟的關卡");
  // 指標案 flowKey
  const ind = lib.buildReviewCaseForIndicator(
    {
      id: "ind-1",
      code: "護理-品管-3-0056",
      name: "跌倒發生率",
      version: "v1.0",
      status: "啟用",
      groupId: "g1",
      reviewWorkGroupId: "wg1",
      subCategory: "結果類",
    },
    "審閱",
    input,
    lib.resolveApprovalTemplateSteps({}, "護理指標", "結果類", "v2"),
    scope,
    actor,
    [],
    { reviewFormFields: fieldsV1, flowVersion: "v2" },
  );
  assert(ind.ok && ind.reviewCase, "指標建案應成功");
  assert(ind.reviewCase.flowKey === "護理指標／結果類", "指標案 flowKey 應為模板 key");
});

check("舊案相容：normalizeReviewCase 無快照欄位時補全部顯示", () => {
  const old = lib.normalizeReviewCase("rc-old", {
    kind: "審閱",
    status: "待指派",
    targetKind: "文件",
    targetId: "doc-1",
    approvalSteps: [],
  });
  assert(old.flowKey === "", "舊案 flowKey 應為空字串");
  assert(old.reviewFormFields.showSubmitterAnswers === true, "舊案應補全部顯示");
  assert(
    lib.visibleConfirmItems(old.reviewFormFields).length === 8,
    "舊案無快照時確認項目全數顯示",
  );
  const withSnap = lib.normalizeReviewCase("rc-new", {
    kind: "審閱",
    status: "待指派",
    targetKind: "文件",
    targetId: "doc-1",
    approvalSteps: [],
    flowKey: "衛教教材",
    reviewFormFields: {
      showSubmitterAnswers: false,
      confirmItems: { "內容": false },
      stepSignatures: {},
    },
  });
  assert(withSnap.flowKey === "衛教教材", "有快照時 flowKey 應保留");
  assert(
    withSnap.reviewFormFields.showSubmitterAnswers === false &&
      withSnap.reviewFormFields.confirmItems["內容"] === false,
    "有快照時欄位設定應保留",
  );
});

check("Key 對照：lib 文件 5 卡（作業標準已刪）、指標 3 卡的模板 key 與欄位 key（舊案相容）＋新規六類方塊 key", () => {
  assert(
    lib.DOCUMENT_FLOW_TARGETS.map((t) => t.label).join("、") ===
      "照護標準、護理技術、作業指導書、護理指標、衛教教材",
    "文件子類設定（lib DOCUMENT_FLOW_TARGETS，v1.89.47 Q3 A 刪除作業標準）應為 5 個子類方塊",
  );
  assert(
    lib.INDICATOR_FLOW_TARGETS.map((t) => lib.templateKeyFor(t.category, t.subCategory)).join(
      "、",
    ) === "護理指標／結構類、護理指標／過程類、護理指標／結果類",
    "指標設定頁 3 卡應對到護理指標／子類模板 key",
  );
  assert(
    lib.templateKeyFor("護理指標", "結果類") === "護理指標／結果類",
    "指標模板 key 應為類別／子類",
  );
  const norm = lib.normalizeDocumentApprovalSettings({
    templates: {},
    reviewFormFields: {
      "衛教教材": {
        showSubmitterAnswers: false,
        confirmItems: { "內容": false },
        stepSignatures: {},
      },
    },
    review: {},
    subCategories: {},
  });
  assert(
    norm.reviewFormFields["衛教教材"].showSubmitterAnswers === false &&
      norm.reviewFormFields["衛教教材"].confirmItems["內容"] === false,
    "normalize 應解析 reviewFormFields",
  );
  // 2026-12-07：送審設定主要入口改為新規六類方塊（元件內 REVIEW_SUBMISSION_TARGETS），
  // key 以 templateKeyFor(類別, 子類) 完整比對；「護理技術」類別 key 不可與「照護標準／技術」混淆。
  const comp = readFileSync(
    resolve(ROOT, "src/features/SubCategoryFlowSettings.tsx"),
    "utf8",
  );
  assert(comp.includes("REVIEW_SUBMISSION_TARGETS"), "送審設定主要入口應為新規六類方塊 REVIEW_SUBMISSION_TARGETS");
  for (const label of ["護理指標", "專科照護標準", "作業指導書", "衛教教材", "照護標準(管路)", "護理技術"]) {
    assert(comp.includes(`label: "${label}"`), `六類方塊應含「${label}」`);
  }
  assert(lib.templateKeyFor("照護標準", "專科") === "照護標準／專科", "專科照護標準模板 key 應為類別／子類");
  assert(lib.templateKeyFor("照護標準", "管路") === "照護標準／管路", "照護標準(管路)模板 key 應為類別／子類");
  assert(lib.templateKeyFor("護理技術", "") === "護理技術", "護理技術模板 key 應為類別 key");
  assert(lib.templateKeyFor("護理指標", "") === "護理指標", "護理指標模板 key 應為類別 key");
  assert(
    lib.templateKeyFor("照護標準", "技術") === "照護標準／技術" &&
      lib.templateKeyFor("照護標準", "技術") !== lib.templateKeyFor("護理技術", ""),
    "照護標準／技術與護理技術 key 應不同（不可簡名比對）",
  );
  assert(comp.includes("儲存負責小組設定"), "六類方塊編輯器應有隻存負責組別的儲存鈕");
  assert(comp.includes("saveGroupSetting"), "六類方塊儲存應走只寫 responsibleGroups 的 saveGroupSetting");
  // v1.89.47（Q4 B）：舊子類流程與審核表設定（舊案相容）區已移除——元件
  // 不再含舊子類編輯器（流程開關／預設承接人／欄位勾選／每子類儲存鈕）。
  // 註：檔頭註解會提及「已移除」，故以舊編輯器識別碼（非敘述文字）斷言。
  assert(!comp.includes("legacyTargets"), "舊子類編輯器（legacyTargets）應已移除");
  assert(!comp.includes("saveSelected"), "舊子類編輯器（saveSelected）應已移除");
  assert(!comp.includes("draftSteps"), "舊子類編輯器（draftSteps）應已移除");
  assert(!comp.includes("儲存此子類設定"), "舊子類編輯器（每子類儲存鈕）應已移除");
  assert(!comp.includes("各關審核後簽章"), "舊子類編輯器（各關簽章勾選）應已移除");
  assert(!comp.includes("DOCUMENT_FLOW_TARGETS"), "元件不應再引用舊子類方塊 DOCUMENT_FLOW_TARGETS");
  assert(!comp.includes("INDICATOR_FLOW_TARGETS"), "元件不應再引用舊子類方塊 INDICATOR_FLOW_TARGETS");
  assert(!comp.includes("hideSubmissionTargets"), "隱藏六類方塊的舊開關應已移除（指標區不再另設）");
});

check("接線（靜態）：設定視窗掛載元件、指標頁有設定入口、兩處建案傳入快照", () => {
  // v1.89.50：送審設定改在文件管理設定獨立頁（不再是文件管理頁的設定視窗）。
  // v1.89.56：送審設定已搬至審核設定獨立頁（文件／指標設定頁只留非審核設定）。
  const docsPage = readFileSync(resolve(ROOT, "src/features/ReviewSettingsPage.tsx"), "utf8");
  assert(
    docsPage.includes("<SubCategoryFlowSettings"),
    "審核設定獨立頁應掛載送審設定",
  );
  assert(
    docsPage.includes("送審設定"),
    "審核設定獨立頁應以每類別方塊為送審設定入口",
  );
  const docsListPage = readFileSync(resolve(ROOT, "src/features/DocumentsPage.tsx"), "utf8");
  assert(
    docsListPage.includes("resolveReviewFormFields(settings?.reviewFormFields"),
    "文件建案應解析審核表欄位設定",
  );
  // v1.89.55：建案選項改為多行物件（含 flowVersion 等 v4 欄位），逐鍵斷言。
  assert(
    docsListPage.includes("reviewFormFields: fieldsForDoc,") &&
      docsListPage.includes("stepAssigneeDefaults: expertDefaults,") &&
      docsListPage.includes("responsibleGroup,") &&
      docsListPage.includes('flowVersion: "v4"'),
    "文件建案應快照審核表欄位設定與預設承接人（v2 另帶 responsibleGroup；v1.89.45 包 C 專家自選覆寫為 expertDefaults；v1.89.55 加 flowVersion 等 v4 欄位）",
  );
  const indPage = readFileSync(
    resolve(ROOT, "src/features/IndicatorOverviewPage.tsx"),
    "utf8",
  );
  // v1.89.51：總覽頁不再開舊的送審設定 Modal（改導向指標管理設定獨立頁）；
  // 送審設定改掛在指標管理設定獨立頁的彈窗內。
  assert(
    !indPage.includes("<SubCategoryFlowSettings"),
    "總覽頁不應再內嵌送審設定（改導向指標管理設定獨立頁）",
  );
  assert(!indPage.includes("indSettingsOpen"), "總覽頁不應再有舊的送審設定 Modal 入口");
  assert(
    indPage.includes("onGoToIndicatorSettings"),
    "總覽頁設定鈕應導向指標管理設定獨立頁",
  );
  // v1.89.56：送審設定已搬至審核設定獨立頁（不再掛在指標管理設定獨立頁）。
  const indSettingsPage = readFileSync(
    resolve(ROOT, "src/features/ReviewSettingsPage.tsx"),
    "utf8",
  );
  assert(
    indSettingsPage.includes("<SubCategoryFlowSettings"),
    "審核設定獨立頁應掛載送審設定",
  );
  assert(indSettingsPage.includes("送審設定已儲存"), "審核設定儲存後應顯示送審設定已儲存");
  assert(
    indPage.includes("reviewFormFields: fieldsForIndicator,") &&
      indPage.includes("stepAssigneeDefaults: expertDefaults,") &&
      indPage.includes('flowVersion: "v4"'),
    "指標建案應快照審核表欄位設定與預設承接人（v1.89.45 包 C 專家自選覆寫為 expertDefaults；v1.89.55 加 flowVersion 等 v4 欄位）",
  );
  const comp = readFileSync(
    resolve(ROOT, "src/features/SubCategoryFlowSettings.tsx"),
    "utf8",
  );
  // v1.89.47（Q4 B）：舊子類編輯器已移除，元件只剩六類方塊（只設定負責小組）。
  assert(comp.includes("儲存負責小組設定"), "六類方塊編輯器應有隻存負責組別的儲存鈕");
  assert(comp.includes("設定負責工作小組"), "六類方塊編輯器應有負責小組設定標題");
  assert(comp.includes("負責品管組／工作小組"), "六類方塊編輯器應有負責組別下拉");
  assert(!comp.includes("儲存此子類設定"), "舊子類編輯器應已移除");
});

check("規則層不需改：systemParams／reviewCases 無欄位白名單", () => {
  const rules = readFileSync(resolve(ROOT, "firestore.rules"), "utf8");
  assert(rules.includes("match /systemParams/{id}"), "firestore.rules 應有 systemParams 規則");
  assert(
    rules.includes("match /reviewCases/{id}"),
    "firestore.rules 應有 reviewCases 規則",
  );
  const rls = readFileSync(resolve(ROOT, "supabase/03-rls.sql"), "utf8");
  assert(rls.includes("'reviewCases'"), "Supabase col_kind 應列入 reviewCases");
  assert(
    !rules.includes("reviewFormFields") && !rls.includes("reviewFormFields"),
    "新欄位在既有文件內、規則層無欄位白名單，不需補 rules／RLS",
  );
});

console.log(`\nPASS ${pass} checks`);
