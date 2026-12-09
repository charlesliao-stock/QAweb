/**
 * QI v1.89.68 流程模板維護區（使用者 2026-12-09 回報）：
 * 審核流程設定新增關卡只能加行政審查－副主任、8／4 關看起來像寫死。
 *
 * 根因（見摘要）：寫死白名單 V4_APPROVAL_TEMPLATE_STEP_KEYS（9 組）＋
 * 每角色最多 1 關（專家最多 2 關）——預設 8 關已佔 8 組，只剩行政審查／
 * 副主任可加；儲存檢核、解析、建案三處亦以白名單過濾／擋下。
 *
 * 1. 舊模板／舊各類流程無維護區時，正規化自動補預設（名詞兩段預設、
 *    負責人專家＋關卡已用負責人），不壞掉舊資料。
 * 2. 名詞增刪：自訂名詞可新增（段別分組）、重複擋下、關卡用到的名詞補進維護區。
 * 3. 負責人增刪：自訂負責人可新增、重複擋下、關卡用到的負責人補進維護區。
 * 4. 新增關卡可選任意名稱與負責人：自訂名詞＋自訂負責人的關卡檢核通過、
 *    建案保留、快照帶流程名詞。
 * 5. 刪除使用中的名稱／負責人被擋：lib 使用中判斷＋編輯器按鈕停用。
 * 6. 關卡增減後編號重排：顯示名稱依順序編號，刪／移後跟著重排。
 * 7. 刪到 0 關被擋：空流程檢核不通過；編輯器剩 1 關時刪除停用。
 * 8. 帶入複製語義：模板維護區深拷貝、帶入時聯集複製，模板改了不影響已帶入的。
 * 9. 廢止保留自訂行政負責人：廢止裁切與建案皆以段別判定，不再用寫死角色清單。
 * 10. v4 仍擋已取消的審查員關；v2 白名單路徑不變。
 * 11. 版號 1.89.70。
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
  "/tmp/flow-template-maintain-test.ts",
  `export { emptyGuidelineDoc, normalizeReviewFlowTemplates, normalizeCategoryFlows, defaultFlowVocabulary, normalizeFlowVocabulary, cloneFlowVocabulary, mergeFlowVocabularies, isFlowNounInUse, isFlowAssigneeInUse, validateReviewFlowTemplateSteps, validateTemplateSteps, validateSubCategoryFlowSteps, buildApprovalSteps, v4TemplateStepsForKind, formatTemplateStepName, effectiveStepNoun, cloneReviewFlowTemplates, applySharedFlowSteps, V4_REVISION_TEMPLATE_STEPS, V4_ABOLISH_TEMPLATE_STEPS } from "${ROOT}/src/lib/documents";\n` +
    `export { buildReviewCaseForDoc } from "${ROOT}/src/lib/reviewCases";\n`,
);
await build({
  entryPoints: ["/tmp/flow-template-maintain-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/flow-template-maintain-test.cjs",
  logLevel: "silent",
  loader: { ".css": "empty" },
  jsx: "automatic",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/flow-template-maintain-test.cjs")(
  "/tmp/flow-template-maintain-test.cjs",
);

const documentsSrc = readFileSync(resolve(ROOT, "src/lib/documents.ts"), "utf8");
const reviewCasesSrc = readFileSync(resolve(ROOT, "src/lib/reviewCases.ts"), "utf8");
const flowPage = readFileSync(resolve(ROOT, "src/features/ReviewFlowSettingsPage.tsx"), "utf8");
const flowEditorSrc = readFileSync(resolve(ROOT, "src/features/ApprovalStepsEditor.tsx"), "utf8");
const vocabEditorSrc = readFileSync(resolve(ROOT, "src/features/FlowVocabularyEditor.tsx"), "utf8");
const subCatFlowSrc = readFileSync(resolve(ROOT, "src/features/SubCategoryFlowSettings.tsx"), "utf8");
const reviewCss = readFileSync(resolve(ROOT, "src/styles/review.css"), "utf8");
const versionTs = readFileSync(resolve(ROOT, "src/version.ts"), "utf8");
const packageJson = readFileSync(resolve(ROOT, "package.json"), "utf8");

const actor = { id: "9999", name: "提出人" };
const scope = { leaderIds: ["1001"], leaderNames: ["組長"], convenerIds: ["1002"] };

function makeDoc(overrides = {}) {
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
    ...overrides,
  };
}

/** 9 關自訂流程：第一關用自訂名詞「初審」，最後一關行政用自訂負責人。 */
function customSteps() {
  return [
    { phase: "專業審查", phaseName: "初審", role: "專家", enabled: true },
    { phase: "專業審查", role: "專家", enabled: true },
    { phase: "專業審查", role: "督導", enabled: true },
    { phase: "行政審查", role: "組員審核", enabled: true },
    { phase: "行政審查", role: "組長", work: "派工", enabled: true },
    { phase: "行政審查", role: "品管組副召集人", enabled: true },
    { phase: "行政審查", role: "品管組召集人", enabled: true },
    { phase: "行政審查", role: "品管組執行秘書", enabled: true },
    { phase: "行政審查", role: "公告", enabled: true },
  ];
}
function customVocabulary(steps) {
  return lib.normalizeFlowVocabulary(
    {
      phaseNames: [{ name: "初審", segment: "專業審查" }],
      assignees: ["品管組執行秘書"],
    },
    steps,
  );
}

/* ---------------- 1. 舊模板無維護區自動補預設 ---------------- */

check("舊模板無 vocabulary：正規化自動補預設，不壞舊資料", () => {
  const out = lib.normalizeReviewFlowTemplates([
    { id: "revise", name: "修訂流程", kind: "修訂", steps: lib.V4_REVISION_TEMPLATE_STEPS },
    { id: "abolish", name: "廢止流程", kind: "廢止", steps: lib.V4_ABOLISH_TEMPLATE_STEPS },
  ]);
  assert(out.length === 2, "模板數不變");
  for (const template of out) {
    assert(template.vocabulary.phaseNames.length === 2, "名詞應補兩段預設");
    assert(
      template.vocabulary.phaseNames.some((n) => n.name === "專業審查" && n.segment === "專業審查"),
      "應補專業審查名詞",
    );
    assert(
      template.vocabulary.phaseNames.some((n) => n.name === "行政審查" && n.segment === "行政審查"),
      "應補行政審查名詞",
    );
    assert(template.vocabulary.assignees[0] === "專家", "負責人預設首位為專家");
  }
  assert(
    out[0].vocabulary.assignees.includes("品管組副召集人"),
    "修訂模板負責人應含關卡已用角色",
  );
  assert(
    lib.normalizeReviewFlowTemplates(undefined).length === 3,
    "未存過仍補三個預設模板",
  );
  assert(
    lib.normalizeReviewFlowTemplates(undefined)[0].vocabulary.assignees.includes("專家"),
    "預設模板亦有維護區",
  );
});

check("舊各類流程無 vocabulary：正規化補預設、空流程不壞", () => {
  const out = lib.normalizeCategoryFlows({
    護理指標: { createReviseSteps: lib.V4_REVISION_TEMPLATE_STEPS, abolishSteps: [] },
  });
  assert(out["護理指標"].vocabulary.phaseNames.length === 2, "各類流程應補名詞預設");
  assert(out["護理指標"].vocabulary.assignees.includes("專家"), "各類流程應補專家");
  assert(Object.keys(lib.normalizeCategoryFlows(undefined)).length === 0, "未存過為空物件");
  const legacy = lib.normalizeCategoryFlows({
    護理指標: lib.V4_REVISION_TEMPLATE_STEPS,
  });
  assert(legacy["護理指標"].vocabulary.assignees.includes("專家"), "舊單一陣列存值亦補維護區");
});

/* ---------------- 2. 名詞增刪 ---------------- */

check("名詞增刪：自訂名詞可新增、重複不重複收、段別分組、關卡用到的名詞補進", () => {
  const vocab = lib.normalizeFlowVocabulary(
    {
      phaseNames: [
        { name: "初審", segment: "專業審查" },
        { name: "初審", segment: "專業審查" },
        { name: "核決", segment: "行政審查" },
      ],
      assignees: [],
    },
    [{ phase: "專業審查", phaseName: "複審", role: "督導", enabled: true }],
  );
  assert(vocab.phaseNames.filter((n) => n.name === "初審").length === 1, "同名名詞不重複收");
  assert(vocab.phaseNames.some((n) => n.name === "初審" && n.segment === "專業審查"), "初審屬專業段");
  assert(vocab.phaseNames.some((n) => n.name === "核決" && n.segment === "行政審查"), "核決屬行政段");
  assert(vocab.phaseNames.some((n) => n.name === "複審"), "關卡用到的複審應補進維護區");
  assert(vocab.phaseNames.some((n) => n.segment === "專業審查"), "專業段至少一名詞");
  assert(vocab.phaseNames.some((n) => n.segment === "行政審查"), "行政段至少一名詞");
  const empty = lib.normalizeFlowVocabulary({ phaseNames: [], assignees: [] }, []);
  assert(empty.phaseNames.length === 2, "空維護區補兩段預設名詞");
});

check("名詞維護區 UI：兩段分組、新增名詞欄、刪除按鈕", () => {
  has(vocabEditorSrc, "流程名詞（關卡名稱）", "應有名詞區標題");
  has(vocabEditorSrc, "新增名詞，例如 初審", "應有新增名詞輸入框");
  has(vocabEditorSrc, "屬於：", "新增名詞應可選所屬段別");
  has(vocabEditorSrc, "刪除名詞", "應有刪除名詞按鈕");
  has(reviewCss, ".flow-vocab", "維護區應有樣式");
});

/* ---------------- 3. 負責人增刪 ---------------- */

check("負責人增刪：自訂負責人可新增、重複不重複收、關卡用到的負責人補進", () => {
  const vocab = lib.normalizeFlowVocabulary(
    { phaseNames: [], assignees: ["品管組執行秘書", "品管組執行秘書", "執行幹事"] },
    [{ phase: "行政審查", role: "督導", enabled: true }],
  );
  assert(vocab.assignees.filter((r) => r === "品管組執行秘書").length === 1, "同名負責人不重複收");
  assert(vocab.assignees.includes("執行幹事"), "應含執行幹事");
  assert(vocab.assignees.includes("督導"), "關卡用到的督導應補進維護區");
  assert(vocab.assignees.includes("專家"), "專家應補進維護區（有已存名單時保留原順序、補在後面）");
});

check("負責人維護區已拿掉（v1.89.70）：無新增負責人欄、無建議 chips、無刪除按鈕", () => {
  lacks(vocabEditorSrc, "新增負責人，例如 品管組執行秘書", "不應再有新增負責人輸入框");
  lacks(vocabEditorSrc, "從組織角色／職稱加入", "不應再有組織角色／職稱建議 chips");
  lacks(vocabEditorSrc, "刪除負責人", "不應再有刪除負責人按鈕");
  has(vocabEditorSrc, "負責人不在此維護", "維護區應說明負責人改讀組織清單");
  has(flowPage, "useOrgMeta", "模板頁應讀組織角色／職稱");
  has(flowPage, "orgAssigneeSuggestions", "模板頁應組負責人建議清單");
  has(flowPage, "assigneeOptions={orgAssigneeSuggestions}", "模板頁應把組織清單傳給編輯器");
  has(subCatFlowSrc, "useOrgMeta", "各類流程頁亦應讀組織角色／職稱");
});

/* ---------------- 4. 新增關卡可選任意名稱與負責人 ---------------- */

check("新增關卡可選任意名稱與負責人：自訂名詞＋自訂負責人檢核通過、建案保留", () => {
  const steps = customSteps();
  const vocab = customVocabulary(steps);
  const result = lib.validateReviewFlowTemplateSteps({ kind: "修訂", steps, vocabulary: vocab });
  assert(result.ok, `自訂關卡檢核應通過：${result.reason}`);
  const built = lib.buildApprovalSteps(steps, undefined, "v4");
  assert(built.length === 9, `建案應保留 9 關，實際 ${built.length}`);
  assert(built[0].phaseName === "初審", "建案快照應保留流程名詞");
  assert(built[7].role === "品管組執行秘書", "建案應保留自訂負責人關卡");
  const noVocab = lib.validateReviewFlowTemplateSteps({ kind: "修訂", steps });
  assert(noVocab.ok, "未傳維護區時只核對段別與核心關，亦應通過");
});

check("新增關卡 UI：名稱與負責人員皆為維護區下拉、不再用寫死白名單", () => {
  lacks(flowEditorSrc, "approvalTemplateStepKeysFor", "編輯器不應再用寫死白名單");
  has(flowEditorSrc, "新增關卡名稱", "新增關卡應有關卡名稱下拉");
  has(flowEditorSrc, "新增關卡負責人員", "新增關卡應有負責人員下拉");
  has(flowEditorSrc, "optgroup", "關卡名稱下拉應按段別分組");
  has(flowEditorSrc, "關卡名稱（流程名詞）", "單關設定應有關卡名稱下拉");
  has(flowEditorSrc, "負責人員（組織角色／職稱）", "單關設定應有負責人員下拉（v1.89.70：改讀組織清單）");
  has(flowEditorSrc, "canUseTriple", "新增／改關應以四元組去重（含工作；專家同組最多 2 關）");
  has(documentsSrc, "只擋已取消的審查員關", "v4 解析／建案只擋審查員關");
});

/* ---------------- 5. 刪除使用中的名稱／負責人被擋 ---------------- */

check("刪除使用中的名稱／負責人被擋：lib 使用中判斷", () => {
  const steps = customSteps();
  assert(lib.isFlowNounInUse(steps, "初審"), "初審使用中應為真");
  assert(lib.isFlowNounInUse(steps, "專業審查"), "未填名詞的關卡以段別名計，使用中應為真");
  assert(!lib.isFlowNounInUse(steps, "核決"), "未用名詞應為假");
  assert(lib.isFlowAssigneeInUse(steps, "品管組執行秘書"), "執行秘書使用中應為真");
  assert(!lib.isFlowAssigneeInUse(steps, "執行幹事"), "未用負責人應為假");
});

check("刪除使用中的名稱／負責人被擋：編輯器按鈕停用＋註明使用關數", () => {
  has(vocabEditorSrc, "已有 ${used} 關使用，不可刪除", "使用中刪除應有不可刪提示");
  has(vocabEditorSrc, "關使用中", "使用中應註明使用關數");
  has(vocabEditorSrc, "disabled={used > 0}", "使用中刪除按鈕應停用");
});

/* ---------------- 6. 關卡增減後編號重排 ---------------- */

check("關卡增減後編號重排：顯示名稱依順序編號，刪／移後跟著重排", () => {
  const steps = customSteps();
  assert(
    lib.formatTemplateStepName(steps[0], 0) === "第 1 關 · 初審 · 專家 · 審核",
    "第 1 關應顯示初審與工作",
  );
  assert(
    lib.formatTemplateStepName(steps[8], 8) === "第 9 關 · 行政審查 · 公告 · 公告",
    "第 9 關應顯示公告與工作",
  );
  const removed = steps.filter((_, idx) => idx !== 0);
  assert(
    lib.formatTemplateStepName(removed[0], 0) === "第 1 關 · 專業審查 · 專家 · 審核",
    "刪第 1 關後原第 2 關變第 1 關",
  );
  assert(
    lib.formatTemplateStepName(removed[7], 7) === "第 8 關 · 行政審查 · 公告 · 公告",
    "刪關後總數 9 變 8，末關編號跟著變",
  );
  const moved = [...steps];
  [moved[7], moved[8]] = [moved[8], moved[7]];
  assert(
    lib.formatTemplateStepName(moved[7], 7) === "第 8 關 · 行政審查 · 公告 · 公告",
    "上移後編號跟著重排",
  );
  assert(lib.effectiveStepNoun(steps[0]) === "初審", "有效名詞為初審");
  assert(lib.effectiveStepNoun(steps[1]) === "專業審查", "未填名詞時有效名詞為段別名");
});

/* ---------------- 7. 刪到 0 關被擋 ---------------- */

check("刪到 0 關被擋：空流程檢核不通過、編輯器剩 1 關時刪除停用", () => {
  const empty = lib.validateReviewFlowTemplateSteps({ kind: "修訂", steps: [] });
  assert(!empty.ok, "空流程檢核應不通過");
  const one = lib.validateReviewFlowTemplateSteps({
    kind: "修訂",
    steps: [{ phase: "專業審查", role: "專家", enabled: true }],
  });
  assert(!one.ok, "只剩 1 關檢核亦不通過（缺行政段與核心關）");
  has(flowEditorSrc, "steps.length <= 1", "編輯器刪關應有至少留 1 關的判斷");
  has(flowEditorSrc, "至少須保留 1 關", "剩 1 關時應提示至少保留 1 關");
  const single = lib.validateTemplateSteps(
    [{ phase: "專業審查", role: "專家", enabled: true }],
    "v4",
  );
  assert(!single.ok, "單關模板檢核應不通過");
});

/* ---------------- 8. 帶入複製語義 ---------------- */

check("帶入複製語義：模板維護區深拷貝、共用流程同步、帶入聯集複製", () => {
  const templates = lib.normalizeReviewFlowTemplates([
    {
      id: "revise",
      name: "修訂流程",
      kind: "修訂",
      steps: lib.V4_REVISION_TEMPLATE_STEPS,
      vocabulary: customVocabulary(customSteps()),
    },
  ]);
  const cloned = lib.cloneReviewFlowTemplates(templates);
  cloned[0].vocabulary.assignees.push("自訂新增");
  cloned[0].vocabulary.phaseNames.push({ name: "自訂名詞", segment: "專業審查" });
  assert(!templates[0].vocabulary.assignees.includes("自訂新增"), "深拷貝改了不影響原模板");
  assert(
    !templates[0].vocabulary.phaseNames.some((n) => n.name === "自訂名詞"),
    "深拷貝名詞改了不影響原模板",
  );
  const shared = lib.applySharedFlowSteps(
    templates,
    customSteps(),
    customVocabulary(customSteps()),
  );
  const create = shared.find((t) => t.id === "create");
  const revise = shared.find((t) => t.id === "revise");
  assert(create && revise, "共用流程應同時寫回制定與修訂模板");
  assert(create.vocabulary.assignees.includes("品管組執行秘書"), "共用流程應同步維護區到制定模板");
  assert(revise.vocabulary.assignees.includes("品管組執行秘書"), "共用流程應同步維護區到修訂模板");
  const merged = lib.mergeFlowVocabularies(
    lib.defaultFlowVocabulary([]),
    customVocabulary(customSteps()),
  );
  assert(merged.phaseNames.some((n) => n.name === "初審"), "帶入聯集應含模板自訂名詞");
  assert(merged.assignees.includes("品管組執行秘書"), "帶入聯集應含模板自訂負責人");
  assert(merged.assignees.filter((r) => r === "專家").length === 1, "聯集不應重複收專家");
});

check("各類流程帶入 UI：維護區隨流程儲存、帶入時聯集複製", () => {
  has(subCatFlowSrc, "FlowVocabularyEditor", "各類流程編輯器應有維護區");
  has(subCatFlowSrc, "mergeFlowVocabularies", "帶入時應聯集複製模板維護區");
  has(subCatFlowSrc, "vocabulary: cloneFlowVocabulary(flowVocabulary)", "各類流程儲存應寫回維護區");
  has(subCatFlowSrc, "vocabulary: flowVocabulary", "各類流程檢核應帶維護區");
  has(flowPage, "FlowVocabularyEditor", "模板編輯頁應有維護區");
  has(flowPage, "applySharedFlowSteps(templates, draftSteps, draftVocabulary)", "共用流程儲存應同步維護區");
  has(flowPage, "vocabulary: cloneFlowVocabulary(draftVocabulary)", "模板儲存應寫回維護區");
});

/* ---------------- 9. 廢止保留自訂行政負責人 ---------------- */

check("廢止保留自訂行政負責人：裁切與建案皆以段別判定", () => {
  const cut = lib.v4TemplateStepsForKind(customSteps(), "廢止");
  assert(cut.length === 4, `廢止應留 4 關行政段（不含組員審核關與派工關），實際 ${cut.length}`);
  assert(cut.some((s) => s.role === "品管組執行秘書"), "自訂行政負責人應保留");
  assert(cut.every((s) => s.phase === "行政審查"), "廢止只留行政段");
  has(reviewCasesSrc, "step.phase === \"行政審查\"", "廢止建案應以段別過濾");
  const result = lib.buildReviewCaseForDoc(
    makeDoc(),
    "廢止",
    {
      revisionContent: "",
      abolishReason: "不再適用",
      submitNote: "",
      impactScope: "",
      alternativeDoc: "",
      revisionDiff: [],
    },
    cut,
    scope,
    actor,
    [],
    { flowVersion: "v4" },
  );
  assert(result.ok, `廢止建案應成功：${result.reason}`);
  assert(
    result.reviewCase.approvalSteps.some((s) => s.role === "品管組執行秘書"),
    "廢止案件應保留自訂行政負責人關卡",
  );
  assert(
    result.reviewCase.approvalSteps.every((s) => s.role !== "專家"),
    "廢止流程仍無專家關",
  );
});

/* ---------------- 10. v4 仍擋審查員關；v2 白名單不變 ---------------- */

check("v4 仍擋已取消的審查員關；v2 白名單路徑不變", () => {
  const bad = [
    { phase: "專業審查", role: "審查員", enabled: true },
    { phase: "行政審查", role: "組長", enabled: true },
  ];
  assert(!lib.validateTemplateSteps(bad, "v4").ok, "v4 檢核應擋審查員關");
  const built = lib.buildApprovalSteps(bad, undefined, "v4");
  assert(built.length === 1 && built[0].role === "組長", "v4 建案應濾掉審查員關");
  const v2bad = [
    { phase: "專業審查", role: "自訂角色", enabled: true },
    { phase: "行政審查", role: "組長", enabled: true },
  ];
  assert(!lib.validateTemplateSteps(v2bad, "v2").ok, "v2 檢核仍應擋非白名單關卡");
  assert(!lib.validateTemplateSteps(v2bad, "v3").ok, "v3 檢核仍應擋非白名單關卡");
  const sub = lib.validateSubCategoryFlowSteps(
    [{ phase: "行政審查", role: "自訂角色", enabled: true }],
    { flowVersion: "v4", abolishPath: true },
  );
  assert(!sub.ok, "廢止路徑缺組長關仍應擋下");
});

/* ---------------- 11. 版號 1.89.70 ---------------- */

check("版號升為 1.89.70：src/version.ts 與 package.json 一致", () => {
  has(versionTs, 'VERSION = "1.89.73"', "src/version.ts 應為 1.89.73");
  has(packageJson, '"version": "1.89.73"', "package.json 應為 1.89.73");
});

console.log(`\n${pass} checks passed`);
