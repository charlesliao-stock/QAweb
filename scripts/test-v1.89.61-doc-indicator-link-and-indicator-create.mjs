/**
 * 文件↔指標對應單選、對應設定頁、指標制定補審查表（v1.89.61，2026-12-09 使用者定案 Q1–Q4）：
 *
 * Q1 B：對應指標改單選。修訂提案 UI 從多選 checkbox 改 radio（一次一支）；
 *   底層 GuidelineDoc.relatedIndicatorIds 保持 string[] 陣列，不改成字串；
 *   文件已有 2 支對應時修訂提案整組保留、不可再加。
 * Q2 B：新增管理員設定頁「文件與指標對應設定」——選一份文件、選對應指標
 *   （最多 2 支，超過擋下並提示），儲存寫回 relatedIndicatorIds；也可由指標
 *   反查對應到它的文件。不另建獨立對應表，沿用現有模型；權限僅管理員。
 * Q3 B：只有修訂能選對應指標。文件制定、審閱、廢止不顯示選取，維持現況。
 * Q4 A：文件或指標的制定、修訂、廢止都要走審查表。缺的是指標制定——解開
 *   buildReviewCaseForIndicator 的制定阻擋，總覽頁操作選單＋指標內頁按鈕
 *   皆有「提出制定」入口；指標制定專家數沿用公版制定鏈（V4_CREATE_TEMPLATE_STEPS，
 *   v1.89.63 Q2 B 起為 8 關、專家 2 位），類別自訂模板存在時用模板（不再裁切）；
 *   核准後指標列為啟用、制定日期＝核准日。
 *
 * 1. 上限與檢核：常數 2；0–2 支通過、3 支擋下並說明；去重、去空白。
 * 2. 修訂單選解析：未滿 2 支時單選一支／不對應；已有 2 支時整組保留。
 * 3. 反查：由指標找對應文件；空 id 回空陣列。
 * 4. 模型不變：linkDocToIndicators 回傳仍是 string[] 陣列。
 * 5. 指標制定建案：草稿可建（kind 制定、targetKind 指標、v4、專家 2 位）；
 *   非草稿擋下；已有進行中案件擋下；修訂／審閱／廢止仍可建。
 * 6. 指標制定生效：create effect → 啟用＋制定日期＝核准日；審閱／修訂／廢止不動。
 * 7. 模板：無自訂時用公版制定鏈（8 關、專家 2 位）；類別自訂模板存在時
 *   用模板（不再裁切）；修訂仍維持 2 位專家。
 * 8. 審核表矩陣解析不變：只看類別／子類／流程，不看 linkedIndicatorIds；
 *   制定／修訂／廢止皆解析得出確認項目。
 * 9. 呈現：文件修訂 Modal 為 radio 單選、2 支時唯讀顯示；誤導文案已改；
 *   總覽頁與內頁皆有提出制定入口；新設定頁已接線（路由／權限／側邊欄）；
 *   MyReviewPage 指標路有制定生效分支；舊阻擋文案已移除。
 * 10. 版號不動：版號已隨 v1.89.63 升版為 1.89.63。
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
  "/tmp/doc-indicator-link-v18961-test.ts",
  `export { MAX_DOC_LINKED_INDICATORS, validateLinkedIndicatorIds, resolveRevisionLinkedIndicatorIds, linkedDocsForIndicator, linkedIndicatorsForDoc, linkDocToIndicators, emptyGuidelineDoc, resolveIndicatorApprovalTemplateSteps, resolveV4TemplateSteps, V4_CREATE_TEMPLATE_STEPS, V4_REVISION_TEMPLATE_STEPS, cloneTemplateSteps } from "${ROOT}/src/lib/documents";\n` +
    `export { resolveEffectiveReviewCheckItems } from "${ROOT}/src/lib/reviewFormWizard";\n` +
    `export { buildReviewCaseForIndicator, buildReviewCaseForDoc, indicatorStatusAfterCaseEffect } from "${ROOT}/src/lib/reviewCases";\n`,
);
await build({
  entryPoints: ["/tmp/doc-indicator-link-v18961-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/doc-indicator-link-v18961-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/doc-indicator-link-v18961-test.cjs")(
  "/tmp/doc-indicator-link-v18961-test.cjs",
);

const read = (rel) => readFileSync(resolve(ROOT, rel), "utf8");
const documentsTs = read("src/lib/documents.ts");
const reviewCasesTs = read("src/lib/reviewCases.ts");
const wizardTs = read("src/lib/reviewFormWizard.ts");
const documentsPage = read("src/features/DocumentsPage.tsx");
const overviewPage = read("src/features/IndicatorOverviewPage.tsx");
const indicatorsPage = read("src/features/IndicatorsPage.tsx");
const linkSettingsPage = read("src/features/DocIndicatorLinkSettingsPage.tsx");
const myReviewPage = read("src/features/MyReviewPage.tsx");
const appTsx = read("src/app/App.tsx");
const typesTs = read("src/types.ts");
const permissionsTs = read("src/lib/permissions.ts");
const uiTsx = read("src/components/ui.tsx");
const versionTs = read("src/version.ts");
const pkg = JSON.parse(read("package.json"));

const actor = { id: "900001", name: "測試管理員" };
function scopeOf() {
  return { leaderIds: ["1002"], leaderNames: ["張組長"], convenerIds: ["1003"] };
}
function makeIndicator(status = "草稿") {
  return {
    id: "3-0001",
    code: "3-0001",
    name: "測試指標",
    version: "v1.0",
    status,
    groupId: "g1",
    reviewWorkGroupId: "wg1",
    subCategory: "結構類",
  };
}
function makeIndicatorInput() {
  return {
    revisionContent: "",
    abolishReason: "",
    submitNote: "制定說明",
    impactScope: "",
    alternativeDoc: "",
    revisionDiff: [],
  };
}
function expertCount(steps) {
  return steps.filter((step) => step.role === "專家").length;
}

/* ---------- 1. 上限與檢核 ---------- */
check("1. 上限常數 2：0–2 支通過、3 支擋下並說明、去重去空白", () => {
  assert(lib.MAX_DOC_LINKED_INDICATORS === 2, "上限常數應為 2");
  assert(lib.validateLinkedIndicatorIds([]).ok, "0 支應通過");
  assert(lib.validateLinkedIndicatorIds(["a"]).ok, "1 支應通過");
  assert(lib.validateLinkedIndicatorIds(["a", "b"]).ok, "2 支應通過");
  const over = lib.validateLinkedIndicatorIds(["a", "b", "c"]);
  assert(!over.ok, "3 支應擋下");
  assert(over.reason.includes("最多 2 支"), "擋下原因應說明上限 2 支");
  assert(lib.validateLinkedIndicatorIds(["a", "a", " ", "b"]).ok, "去重、去空白後 2 支應通過");
  assert(!lib.validateLinkedIndicatorIds(["a", "b", "b", "c"]).ok, "去重後仍 3 支應擋下");
});

/* ---------- 2. 修訂單選解析 ---------- */
check("2. 修訂單選解析：未滿 2 支單選一支／不對應；已有 2 支整組保留", () => {
  assert(eq(lib.resolveRevisionLinkedIndicatorIds([], "a"), ["a"]), "無對應＋選 a 應為 [a]");
  assert(eq(lib.resolveRevisionLinkedIndicatorIds([], ""), []), "無對應＋不選應為 []");
  assert(eq(lib.resolveRevisionLinkedIndicatorIds(["a"], "b"), ["b"]), "已有 1 支＋改選 b 應取代為 [b]");
  assert(eq(lib.resolveRevisionLinkedIndicatorIds(["a"], "a"), ["a"]), "已有 1 支＋選同一支應維持 [a]");
  assert(eq(lib.resolveRevisionLinkedIndicatorIds(["a"], ""), []), "已有 1 支＋改不對應應為 []");
  assert(
    eq(lib.resolveRevisionLinkedIndicatorIds(["a", "b"], "c"), ["a", "b"]),
    "已有 2 支＋選 c 應整組保留 [a, b]、不可再加",
  );
  assert(
    eq(lib.resolveRevisionLinkedIndicatorIds(["a", "b"], ""), ["a", "b"]),
    "已有 2 支＋改不對應亦整組保留（修訂提案不動設定頁建的 2 支）",
  );
  assert(
    eq(lib.resolveRevisionLinkedIndicatorIds(["a", "a", " "], "b"), ["b"]),
    "既有去重後未滿 2 支仍可單選",
  );
});

/* ---------- 3. 反查 ---------- */
check("3. 反查：由指標找對應文件；空 id 回空陣列", () => {
  const docs = [
    { id: "d1", relatedIndicatorIds: ["i1"] },
    { id: "d2", relatedIndicatorIds: ["i1", "i2"] },
    { id: "d3", relatedIndicatorIds: [] },
    { id: "d4" },
  ];
  assert(eq(lib.linkedDocsForIndicator(docs, "i1").map((d) => d.id), ["d1", "d2"]), "對應到 i1 的應為 d1、d2");
  assert(eq(lib.linkedDocsForIndicator(docs, "i2").map((d) => d.id), ["d2"]), "對應到 i2 的應為 d2");
  assert(eq(lib.linkedDocsForIndicator(docs, "i9"), []), "無文件對應的指標應回空陣列");
  assert(eq(lib.linkedDocsForIndicator(docs, ""), []), "空指標 id 應回空陣列");
  assert(eq(lib.linkedDocsForIndicator(docs, "  "), []), "空白指標 id 應回空陣列");
});

/* ---------- 4. 模型不變 ---------- */
check("4. 模型不變：linkDocToIndicators 回傳仍是 string[] 陣列", () => {
  const doc = { ...lib.emptyGuidelineDoc(), relatedIndicatorIds: [] };
  const next = lib.linkDocToIndicators(doc, ["i1"]);
  assert(Array.isArray(next.relatedIndicatorIds), "relatedIndicatorIds 應仍是陣列，不可改成字串");
  assert(eq(next.relatedIndicatorIds, ["i1"]), "寫回一支應為 [i1]");
  assert(eq(lib.linkDocToIndicators(doc, ["i1", "i2"]).relatedIndicatorIds, ["i1", "i2"]), "寫回兩支應為 [i1, i2]");
  has(documentsTs, "relatedIndicatorIds: string[]", "GuidelineDoc 模型應仍宣告 string[]");
  lacks(documentsTs, "relatedIndicatorIds: string;", "模型不可把陣列改成字串");
});

/* ---------- 5. 指標制定建案 ---------- */
check("5. 指標制定建案：草稿可建（制定／指標／v4／專家 2 位）；非草稿與重複提案擋下", () => {
  lacks(reviewCasesTs, "指標制定不走審查表案", "舊制定阻擋文案應已移除");
  const steps = lib.resolveIndicatorApprovalTemplateSteps(null, {
    groupId: "g1",
    subCategory: "結構類",
    kind: "制定",
  });
  const built = lib.buildReviewCaseForIndicator(
    makeIndicator("草稿"),
    "制定",
    makeIndicatorInput(),
    steps,
    scopeOf(),
    actor,
    [],
    { flowVersion: "v4", checkItems: [] },
  );
  assert(built.ok && built.reviewCase, `草稿指標制定應可建案：${built.reason}`);
  assert(built.reviewCase.kind === "制定", "案件案由應為制定");
  assert(built.reviewCase.targetKind === "指標", "案件目標應為指標");
  assert(built.reviewCase.flowVersion === "v4", "新案流程版本應為 v4");
  assert(
    expertCount(built.reviewCase.approvalSteps) === 2,
    `指標制定專家應為 2 位，實際 ${expertCount(built.reviewCase.approvalSteps)} 位`,
  );
  const notDraft = lib.buildReviewCaseForIndicator(
    makeIndicator("啟用"),
    "制定",
    makeIndicatorInput(),
    steps,
    scopeOf(),
    actor,
    [],
    { flowVersion: "v4" },
  );
  assert(!notDraft.ok && notDraft.reason.includes("只有草稿可以提出制定"), "啟用指標提制定應擋下");
  const dup = lib.buildReviewCaseForIndicator(
    makeIndicator("草稿"),
    "制定",
    makeIndicatorInput(),
    steps,
    scopeOf(),
    actor,
    [{ targetId: "3-0001", status: "待完成內容" }],
    { flowVersion: "v4" },
  );
  assert(!dup.ok && dup.reason.includes("已有進行中的審查表案"), "已有進行中案件時制定應擋下");
});

/* ---------- 5b. 修訂／審閱／廢止仍可建 ---------- */
check("5b. 指標修訂／審閱／廢止仍可建；文件制定仍可建（不要動壞）", () => {
  const reviseSteps = lib.resolveIndicatorApprovalTemplateSteps(null, {
    groupId: "g1",
    subCategory: "結構類",
    kind: "修訂",
  });
  const revised = lib.buildReviewCaseForIndicator(
    makeIndicator("啟用"),
    "修訂",
    { ...makeIndicatorInput(), revisionContent: "修訂理由" },
    reviseSteps,
    scopeOf(),
    actor,
    [],
    { flowVersion: "v4" },
  );
  assert(revised.ok && revised.reviewCase, `啟用指標修訂應可建案：${revised.reason}`);
  assert(expertCount(revised.reviewCase.approvalSteps) === 2, "指標修訂專家仍為 2 位");
  const reviewed = lib.buildReviewCaseForIndicator(
    makeIndicator("啟用"),
    "審閱",
    makeIndicatorInput(),
    reviseSteps,
    scopeOf(),
    actor,
    [],
    { flowVersion: "v4" },
  );
  assert(reviewed.ok, `啟用指標審閱應可建案：${reviewed.reason}`);
  const abolished = lib.buildReviewCaseForIndicator(
    makeIndicator("啟用"),
    "廢止",
    { ...makeIndicatorInput(), abolishReason: "廢止理由" },
    reviseSteps,
    scopeOf(),
    actor,
    [],
    { flowVersion: "v4" },
  );
  assert(abolished.ok, `啟用指標廢止應可建案：${abolished.reason}`);
  const doc = { ...lib.emptyGuidelineDoc(), category: "照護標準", subCategory: "專科", status: "草稿", code: "DOC-001", name: "測試文件", version: "v1.0" };
  const docBuilt = lib.buildReviewCaseForDoc(
    doc,
    "制定",
    { revisionContent: "", abolishReason: "", submitNote: "制定說明", impactScope: "", alternativeDoc: "", revisionDiff: [] },
    lib.cloneTemplateSteps(lib.V4_CREATE_TEMPLATE_STEPS),
    scopeOf(),
    actor,
    [],
    { flowVersion: "v4", checkItems: [] },
  );
  assert(docBuilt.ok && docBuilt.reviewCase, `文件制定應仍可建案：${docBuilt.reason}`);
  assert(expertCount(docBuilt.reviewCase.approvalSteps) === 2, "文件制定專家應為 2 位（v1.89.63 Q2 B）");
});

/* ---------- 6. 指標制定生效 ---------- */
check("6. 指標制定生效：create effect → 啟用＋制定日期＝核准日；其餘案由不動", () => {
  const created = lib.indicatorStatusAfterCaseEffect(
    { type: "create", approvedAt: "2026-12-09" },
    "草稿",
  );
  assert(created.status === "啟用", "制定核准後指標狀態應為啟用");
  assert(created.createdDate === "2026-12-09", "制定核准後制定日期應為核准日");
  const reviewed = lib.indicatorStatusAfterCaseEffect(
    { type: "review", approvedAt: "2026-12-09" },
    "啟用",
  );
  assert(reviewed.status === "啟用" && reviewed.lastReviewDate === "2026-12-09", "審閱核准仍更新審閱日期");
  const revised = lib.indicatorStatusAfterCaseEffect(
    { type: "revision", approvedAt: "2026-12-09" },
    "啟用",
  );
  assert(revised.status === "啟用" && revised.lastRevisionDate === "2026-12-09", "修訂核准仍更新修訂日期、不升版");
  const abolished = lib.indicatorStatusAfterCaseEffect(
    { type: "abolish", approvedAt: "2026-12-09" },
    "啟用",
  );
  assert(abolished.status === "停用", "廢止核准仍改停用");
});

/* ---------- 7. 模板 ---------- */
check("7. 模板：無自訂用公版制定鏈（8 關、專家 2 位）；自訂模板不再裁切；修訂維持 2 位", () => {
  const pub = lib.resolveIndicatorApprovalTemplateSteps(null, {
    groupId: "",
    subCategory: "",
    kind: "制定",
  });
  assert(pub.length === 8, `公版制定鏈應為 8 關，實際 ${pub.length} 關`);
  assert(expertCount(pub) === 2, "公版制定鏈專家應為 2 位");
  assert(
    eq(pub, lib.V4_CREATE_TEMPLATE_STEPS),
    "無自訂模板時指標制定應沿用公版制定鏈 V4_CREATE_TEMPLATE_STEPS",
  );
  // 類別自訂模板存在時用模板的，不再裁切專家（v1.89.63 Q2 B：制定亦為 2 位；此處自訂為修訂鏈去尾一關，與預設不同故不被視為預設）。
  const custom = lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS).slice(0, 7);
  const fromCustom = lib.resolveIndicatorApprovalTemplateSteps(
    { templates: { "護理指標": custom } },
    { groupId: "", subCategory: "", kind: "制定" },
  );
  assert(expertCount(fromCustom) === 2, "自訂模板制定案不再裁切專家，應為 2 位");
  const reviseCustom = lib.resolveIndicatorApprovalTemplateSteps(
    { templates: { "護理指標": custom } },
    { groupId: "", subCategory: "", kind: "修訂" },
  );
  assert(expertCount(reviseCustom) === 2, "同一自訂模板修訂案應維持 2 位專家");
});

/* ---------- 8. 審核表矩陣解析不變 ---------- */
check("8. 審核表矩陣解析不變：只看類別／子類／流程，不看 linkedIndicatorIds", () => {
  const matrixFn = wizardTs.slice(wizardTs.indexOf("export function resolveEffectiveReviewCheckItems"));
  const fnBody = matrixFn.slice(0, matrixFn.indexOf("\n}\n") + 3);
  assert(!fnBody.includes("linkedIndicator"), "矩陣解析不應引用 linkedIndicatorIds");
  for (const kind of ["制定", "修訂", "廢止"]) {
    const items = lib.resolveEffectiveReviewCheckItems(null, "護理指標", "", kind);
    assert(Array.isArray(items) && items.length > 0, `護理指標 ${kind} 應解析得出確認項目`);
  }
  const createItems = lib.resolveEffectiveReviewCheckItems(null, "護理指標", "", "制定");
  const reviseItems = lib.resolveEffectiveReviewCheckItems(null, "護理指標", "", "修訂");
  assert(createItems.length > 0 && reviseItems.length > 0, "制定與修訂皆應有確認項目");
});

/* ---------- 9. 呈現 ---------- */
check("9. 呈現：修訂 Modal 單選 radio、2 支唯讀；誤導文案已改；兩處提出制定入口；設定頁已接線", () => {
  // 文件修訂 Modal：radio 單選，舊多選 checkbox 邏輯已移除。
  has(documentsPage, 'type="radio"', "修訂對應選取應為 radio 單選");
  has(documentsPage, 'name="review-linked-indicator"', "單選 radio 應同組 name");
  lacks(documentsPage, "reviewFormLinkedIds.includes(indicator.id)", "修訂對應不應再有多選 checkbox 勾選邏輯");
  has(documentsPage, "已對應 2 支指標（上限）", "已有 2 支時應顯示上限、唯讀保留");
  has(documentsPage, "resolveRevisionLinkedIndicatorIds", "送出時應以單選解析函式收斂對應");
  // Q3 B：只有修訂顯示選取——選取區塊仍只在 kind === 修訂且三類下出現。
  has(
    documentsPage,
    'reviewFormTarget.kind === "修訂" && (reviewFormTarget.doc.category === "照護標準"',
    "對應選取應只在修訂提案出現",
  );
  // 誤導文案。
  lacks(documentsPage, "接指標模組後系統自動產生", "舊誤導文案應已移除");
  has(documentsPage, "尚未設定對應指標", "無對應時應如實寫尚未設定對應指標");
  // 新建草稿導引（v1.89.62：內頁「提出制定審查表」鈕已隨審核流程區塊移除，改指清單操作選單）。
  has(documentsPage, "請在清單操作選單按「提出制定」送審", "新建文件草稿儲存後應導引至清單操作選單提出制定");
  // 總覽頁：操作選單＋制定守衛＋2 位專家（v1.89.63 Q2 B）＋深連自動開提案。
  has(overviewPage, '"提出制定"', "總覽頁操作選單應有提出制定");
  has(overviewPage, 'if (kind === "制定")', "總覽頁守衛應有制定分支");
  has(overviewPage, "只有草稿可以提出制定", "總覽頁制定守衛應限草稿");
  has(overviewPage, "initialReviewProposal", "總覽頁應接深連提案參數");
  has(overviewPage, 'openReviewForm(row, "制定")', "深連帶入時應自動開制定提案");
  has(overviewPage, "制定說明", "制定 Modal 應有制定說明欄位");
  has(overviewPage, "expertPicksValid(reviewFormExperts)", "制定送出檢核應看 2 位專家（v1.89.63 Q2 B）");
  // 指標內頁：提出制定按鈕＋新建草稿直開提案。
  has(indicatorsPage, "提出制定審查表", "指標內頁應有提出制定審查表按鈕");
  has(indicatorsPage, "onProposeCreateReview", "指標內頁應接提出制定回呼");
  has(indicatorsPage, "autoProposeCreate", "新建草稿儲存後應直開制定提案");
  // 設定頁：功能與接線。
  has(linkSettingsPage, "validateLinkedIndicatorIds", "設定頁儲存應檢核上限");
  has(linkSettingsPage, "linkedDocsForIndicator", "設定頁反查應用 linkedDocsForIndicator");
  has(linkSettingsPage, "由指標反查文件", "設定頁應有反查區");
  has(linkSettingsPage, "saveGuidelineDoc", "設定頁儲存應寫回文件主檔");
  has(linkSettingsPage, "修訂提案時一次只能選一支", "設定頁應說明修訂單選與本頁 2 支的關係");
  has(typesTs, '"doc-indicator-link-settings"', "PageId 應新增對應設定頁");
  has(permissionsTs, '"doc-indicator-link-settings": "page.admin"', "對應設定頁權限應為 page.admin（僅管理員）");
  has(uiTsx, '"doc-indicator-link-settings"', "頁首文案應新增對應設定頁");
  has(appTsx, "DocIndicatorLinkSettingsPage", "App 應掛載對應設定頁");
  has(appTsx, 'label: "文件與指標對應設定"', "側邊欄應有對應設定入口");
  has(appTsx, "onProposeCreateReview={openIndicatorReviewProposal}", "App 應串起內頁提出制定深連");
  // MyReviewPage 指標路制定生效分支。
  has(myReviewPage, "制定核准生效", "審核作業指標路應有制定核准生效分支");
  has(myReviewPage, "if (next.createdDate) patch.createdDate = next.createdDate", "制定生效應寫入制定日期");
});

/* ---------- 10. 版號不動 ---------- */
check("10. 版號不動：版號已隨 v1.89.63 升版為 1.89.63", () => {
  assert(versionTs.includes('VERSION = "1.89.65"'), "src/version.ts 應為 1.89.65");
  assert(pkg.version === "1.89.65", "package.json 應為 1.89.65");
});

console.log(`\nPASS ${pass} checks`);
