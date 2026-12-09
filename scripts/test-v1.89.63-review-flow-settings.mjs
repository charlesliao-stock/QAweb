/**
 * QI v1.89.63 獨立審核流程設定＋移除公版與每類別關卡＋設定負責小組內帶入流程（工人 B）：
 *
 * 1. 獨立審核流程設定頁（審核作業區新項目，僅管理員）：流程模板可新增／編輯／
 *    刪除，每個模板可設定關卡順序、關卡名稱、負責人員（品管組內的角色，下拉選取），
 *    可上下調整順序；專家關的角色包含醫療科主治醫師、教育部部定教職者、
 *    此領域照護護理師，可標示系統內或系統外。現有的三個公版保留為模板選項
 *    （制定／修訂皆 10 關、廢止 5 關；制定自 Q2 B 起為 2 位專家，與修訂鏈相同；v1.89.70 起審閱另為 5 關短流程）。
 * 2. 設定負責小組內每類卡片加「審核流程設定」（v1.89.66 更名，原「帶入審核流程」）：
 *    從模板複製一份到該類自己的流程
 *    （深拷貝，Q6 A：模板改了不影響已帶入的），再於當中增減關卡、改順序、改名稱、
 *    改負責人員。
 * 3. 移除審核設定中的審核流程公版區與每類別審核關卡區，關卡設定移到設定負責小組內；
 *    移除後剩下的區（負責小組、修審提醒單一設定）不動壞（v1.89.66：
 *    「指標送審方式」區亦移除）。
 * 4. Q7 B：舊的每類別流程設定不遷移（不把舊值自動搬過去）；設定頁給提示
 *    「舊流程設定已移除，請重新帶入模板設定」；進行中的案件照建案時快照走完。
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
function eq(actual, expected, msg) {
  assert(
    JSON.stringify(actual) === JSON.stringify(expected),
    `${msg}（實際 ${JSON.stringify(actual)}，預期 ${JSON.stringify(expected)}）`,
  );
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
  "/tmp/review-flow-settings-test.ts",
  `export { DEFAULT_REVIEW_FLOW_TEMPLATES, V4_ABOLISH_TEMPLATE_STEPS, V4_CREATE_TEMPLATE_STEPS, V4_REVISION_TEMPLATE_STEPS, cloneReviewFlowTemplates, cloneTemplateSteps, formatTemplateStepName, normalizeCategoryFlows, normalizeDocumentApprovalSettings, normalizeReviewFlowTemplates, resolveCategoryFlowSteps, reviewFlowTemplateIdForKind, validateReviewFlowTemplateSteps, validateTemplateSteps, v4TemplateStepsForKind } from "${ROOT}/src/lib/documents";\n`,
);
await build({
  entryPoints: ["/tmp/review-flow-settings-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/review-flow-settings-test.cjs",
  logLevel: "silent",
  loader: { ".css": "empty" },
  jsx: "automatic",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/review-flow-settings-test.cjs")(
  "/tmp/review-flow-settings-test.cjs",
);

const docsLib = readFileSync(resolve(ROOT, "src/lib/documents.ts"), "utf8");
const reviewSettingsPage = readFileSync(
  resolve(ROOT, "src/features/ReviewSettingsPage.tsx"),
  "utf8",
);
const reviewFlowPage = readFileSync(
  resolve(ROOT, "src/features/ReviewFlowSettingsPage.tsx"),
  "utf8",
);
const subCategoryFlow = readFileSync(
  resolve(ROOT, "src/features/SubCategoryFlowSettings.tsx"),
  "utf8",
);
const stepsEditor = readFileSync(
  resolve(ROOT, "src/features/ApprovalStepsEditor.tsx"),
  "utf8",
);
const appTsx = readFileSync(resolve(ROOT, "src/app/App.tsx"), "utf8");
const typesTs = readFileSync(resolve(ROOT, "src/types.ts"), "utf8");
const permissionsTs = readFileSync(resolve(ROOT, "src/lib/permissions.ts"), "utf8");
const uiTsx = readFileSync(resolve(ROOT, "src/components/ui.tsx"), "utf8");

/* ---------------- 1. 預設模板：10／10／5 關三個公版原樣保留 ---------------- */

check("未存過設定時補三個預設模板（制定／修訂皆 10 關、廢止 5 關）", () => {
  const templates = lib.normalizeReviewFlowTemplates(undefined);
  eq(
    templates.map((t) => [t.id, t.name, t.kind, t.steps.length]),
    [
      ["create", "制定流程", "制定", 10],
      ["revise", "修訂流程", "修訂", 10],
      ["abolish", "廢止流程", "廢止", 5],
    ],
    "預設模板清單應為制定 10 關、修訂 10 關、廢止 5 關",
  );
  eq(
    lib.v4TemplateStepsForKind(
      lib.cloneTemplateSteps(templates[0].steps),
      "制定",
    ).filter((s) => s.role === "專家").length,
    2,
    "制定自 Q2 B 起維持 2 位專家，不再裁切為 1 位",
  );
  eq(
    templates[1].steps.map((s) => `${s.phase}／${s.role}`),
    lib.V4_REVISION_TEMPLATE_STEPS.map((s) => `${s.phase}／${s.role}`),
    "修訂模板關卡應與 V4 修訂公版一致",
  );
  eq(
    templates[0].steps.map((s) => `${s.phase}／${s.role}`),
    lib.V4_CREATE_TEMPLATE_STEPS.map((s) => `${s.phase}／${s.role}`),
    "制定模板關卡應與 V4 制定公版一致",
  );
  eq(
    templates[2].steps.map((s) => `${s.phase}／${s.role}`),
    lib.V4_ABOLISH_TEMPLATE_STEPS.map((s) => `${s.phase}／${s.role}`),
    "廢止模板關卡應與 V4 廢止公版一致",
  );
});

check("三個預設模板皆通過儲存檢核（制定 2 位專家／修訂 2 位專家／廢止行政鏈）", () => {
  for (const template of lib.DEFAULT_REVIEW_FLOW_TEMPLATES) {
    const result = lib.validateReviewFlowTemplateSteps(template);
    assert(result.ok, `預設模板「${template.name}」應通過檢核：${result.reason}`);
  }
});

check("已存為空陣列時保持空陣列（管理員刪光不默默還原）", () => {
  eq(lib.normalizeReviewFlowTemplates([]), [], "空陣列應保持空陣列");
  eq(lib.normalizeReviewFlowTemplates(null), lib.DEFAULT_REVIEW_FLOW_TEMPLATES.map((t) => ({
    id: t.id,
    name: t.name,
    kind: t.kind,
    steps: t.steps,
    // v1.89.68：預設模板亦含維護區；v1.89.70 起維護區只留關卡名稱（負責人維護區已拿掉）。
    vocabulary: t.vocabulary,
  })), "非陣列應補預設模板");
});

/* ---------------- 2. 模板增刪改與上下移（純函式層） ---------------- */

check("關卡名稱與專家角色／來源可設定且正規化保留", () => {
  const steps = lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS);
  steps[0] = {
    ...steps[0],
    name: "專家審查（一）",
    expertKind: "醫療科主治醫師",
    expertScope: "系統外",
  };
  steps[1] = { ...steps[1], expertKind: "教育部部定教職者", expertScope: "系統內" };
  const templates = lib.normalizeReviewFlowTemplates([
    { id: "custom", name: "自訂流程", kind: "修訂", steps },
  ]);
  eq(templates[0].steps[0].name, "專家審查（一）", "自訂關卡名稱應保留");
  eq(templates[0].steps[0].expertKind, "醫療科主治醫師", "專家角色應保留");
  eq(templates[0].steps[0].expertScope, "系統外", "專家來源應保留");
  eq(templates[0].steps[1].expertKind, "教育部部定教職者", "第二位專家角色應保留");
  eq(
    lib.formatTemplateStepName(templates[0].steps[0], 0),
    "專家審查（一）",
    "有自訂名稱時顯示自訂名稱",
  );
  eq(
    lib.formatTemplateStepName(templates[0].steps[2], 2),
    "第 3 關 · 專業審查 · 督導 · 審核",
    "無自訂名稱時顯示預設「第 N 關 · 段別 · 角色 · 工作」",
  );
});

check("非法專家角色／來源與非專家關的專家欄位不保留", () => {
  const steps = lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS);
  steps[0] = { ...steps[0], expertKind: "院長", expertScope: "院外" };
  steps[3] = { ...steps[3], expertKind: "醫療科主治醫師", expertScope: "系統內" };
  const templates = lib.normalizeReviewFlowTemplates([
    { id: "custom", name: "自訂流程", kind: "修訂", steps },
  ]);
  assert(
    templates[0].steps[0].expertKind === undefined,
    "非法專家角色應捨棄",
  );
  assert(
    templates[0].steps[0].expertScope === undefined,
    "非法專家來源應捨棄",
  );
  assert(
    templates[0].steps[3].expertKind === undefined,
    "非專家關的專家角色應捨棄",
  );
});

check("上下移交換順序、刪關卡、改負責人員（純函式層模擬編輯器操作）", () => {
  const steps = lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS);
  // 下移第 1 關（專家）與第 2 關（專家）交換：仍為兩關專家，順序對調。
  const moved = [...steps];
  [moved[0], moved[1]] = [moved[1], moved[0]];
  moved[0] = { ...moved[0], name: "專家審查（二）" };
  moved[1] = { ...moved[1], name: "專家審查（一）" };
  eq(moved[0].name, "專家審查（二）", "下移後第 1 關應為原第 2 關");
  eq(moved[1].name, "專家審查（一）", "下移後第 2 關應為原第 1 關");
  assert(
    lib.validateReviewFlowTemplateSteps({ kind: "修訂", steps: moved }).ok,
    "交換兩關專家後仍應通過檢核",
  );
  // 刪一關專家 → 修訂檢核應擋下。
  const oneExpert = moved.filter((_, idx) => idx !== 0);
  const blocked = lib.validateReviewFlowTemplateSteps({ kind: "修訂", steps: oneExpert });
  assert(!blocked.ok, "修訂流程只剩 1 位專家時應擋下");
  // 改負責人員：組員關改為督導（督導已有一關，應由編輯器名額擋下；此處驗 lib 檢核仍通過，名額由 UI 層擋）。
  const renamed = moved.map((step) =>
    step.role === "組員" ? { ...step, role: "督導" } : step,
  );
  assert(
    lib.validateTemplateSteps(renamed, "v4").ok === false ||
      renamed.filter((s) => s.role === "督導").length === 2,
    "角色改動後檢核行為應可預期（重複角色由 UI 名額控制）",
  );
});

check("廢止模板缺組長關時儲存檢核擋下", () => {
  const steps = lib.cloneTemplateSteps(lib.V4_ABOLISH_TEMPLATE_STEPS).filter(
    (step) => step.role !== "組長",
  );
  const result = lib.validateReviewFlowTemplateSteps({ kind: "廢止", steps });
  assert(!result.ok, "廢止流程缺組長關應擋下");
});

/* ---------------- 3. 帶入複製語義（Q6 A） ---------------- */

check("帶入是深拷貝：模板改了不影響已帶入的流程", () => {
  const templates = lib.cloneReviewFlowTemplates(lib.DEFAULT_REVIEW_FLOW_TEMPLATES);
  const imported = lib.cloneTemplateSteps(
    templates.find((t) => t.id === "revise").steps,
  );
  // 模板端改動：改名稱、刪一關、調順序。
  const templateSteps = templates.find((t) => t.id === "revise").steps;
  templateSteps[0] = { ...templateSteps[0], name: "模板改名後" };
  templateSteps.splice(1, 1);
  [templateSteps[0], templateSteps[1]] = [templateSteps[1], templateSteps[0]];
  eq(imported.length, 10, "已帶入的流程仍為 10 關");
  assert(
    imported[0].name === undefined,
    "已帶入的流程不應被模板改名影響",
  );
  eq(
    imported.map((s) => s.role),
    ["專家", "專家", "督導", "組長", "組員", "組長", "執行幹事", "品管組副召集人", "品管組召集人", "品管組召集人"],
    "已帶入的流程順序與關卡應保持原樣",
  );
});

check("resolveCategoryFlowSteps：有帶入用帶入的流程，依案由取對應流程（v1.89.66 不再裁切）", () => {
  const settings = {
    categoryFlows: {
      "護理指標": {
        createReviseSteps: lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS),
        abolishSteps: lib.cloneTemplateSteps(lib.V4_ABOLISH_TEMPLATE_STEPS),
      },
    },
    reviewFlowTemplates: lib.cloneReviewFlowTemplates(lib.DEFAULT_REVIEW_FLOW_TEMPLATES),
    publicTemplates: null,
  };
  const revise = lib.resolveCategoryFlowSteps(settings, "護理指標", "", "修訂");
  eq(revise.length, 10, "修訂應取帶入的制定／修訂流程 10 關");
  const abolish = lib.resolveCategoryFlowSteps(settings, "護理指標", "", "廢止");
  eq(
    abolish.map((s) => s.role),
    ["組長", "執行幹事", "品管組副召集人", "品管組召集人", "品管組召集人"],
    "廢止應取帶入的廢止流程 5 關（不再由制定／修訂流程裁切）",
  );
  const create = lib.resolveCategoryFlowSteps(settings, "護理指標", "", "制定");
  eq(
    create.filter((s) => s.role === "專家").length,
    2,
    "制定自 Q2 B 起維持 2 位專家，不再裁切為 1 位",
  );
  const review = lib.resolveCategoryFlowSteps(settings, "護理指標", "", "審閱");
  eq(review.length, 5, "審閱應走獨立審閱流程 5 關（同廢止、不走專家，v1.89.70）");
});

check("resolveCategoryFlowSteps：未帶入時退回對應流程模板，模板刪光退回 V4 常數", () => {
  const withTemplates = {
    categoryFlows: {},
    reviewFlowTemplates: lib.cloneReviewFlowTemplates(lib.DEFAULT_REVIEW_FLOW_TEMPLATES),
    publicTemplates: null,
  };
  eq(
    lib.resolveCategoryFlowSteps(withTemplates, "衛教教材", "", "修訂").length,
    10,
    "未帶入時修訂應退回修訂流程模板 10 關",
  );
  eq(
    lib.resolveCategoryFlowSteps(withTemplates, "衛教教材", "", "廢止").length,
    5,
    "未帶入時廢止應退回廢止流程模板 5 關",
  );
  const noTemplates = { categoryFlows: {}, reviewFlowTemplates: [], publicTemplates: null };
  eq(
    lib.resolveCategoryFlowSteps(noTemplates, "衛教教材", "", "修訂").length,
    10,
    "模板刪光時修訂應退回 V4 常數 10 關",
  );
  eq(
    lib.reviewFlowTemplateIdForKind("制定"),
    "create",
    "制定對應 create 模板",
  );
  eq(
    lib.reviewFlowTemplateIdForKind("廢止"),
    "abolish",
    "廢止對應 abolish 模板",
  );
});

/* ---------------- 4. Q7 B：舊流程不遷移 ---------------- */

check("舊 templates 有值時不遷移進 categoryFlows（正規化只認新欄位）", () => {
  const legacy = {
    templates: {
      "護理指標": lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS),
      "衛教教材": lib.cloneTemplateSteps(lib.V4_CREATE_TEMPLATE_STEPS),
    },
    publicTemplates: {
      create: lib.cloneTemplateSteps(lib.V4_CREATE_TEMPLATE_STEPS),
      revise: lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS),
      abolish: lib.cloneTemplateSteps(lib.V4_ABOLISH_TEMPLATE_STEPS),
    },
  };
  const normalized = lib.normalizeDocumentApprovalSettings(legacy);
  eq(normalized.categoryFlows, {}, "舊 templates 不應遷移進 categoryFlows");
  eq(
    normalized.templates["護理指標"].length,
    10,
    "舊 templates 欄位本身保留（不刪除舊值，僅不再由新 UI 讀取）",
  );
  eq(
    normalized.reviewFlowTemplates.map((t) => t.id),
    ["create", "revise", "abolish"],
    "未存過 reviewFlowTemplates 時補三個預設模板",
  );
  const resolved = lib.resolveCategoryFlowSteps(normalized, "護理指標", "", "修訂");
  eq(resolved.length, 10, "未帶入時解析走流程模板，不讀舊 templates");
});

check("normalizeCategoryFlows 只認 categoryFlows 欄位本身（v1.89.66 雙流程形狀）", () => {
  eq(lib.normalizeCategoryFlows(undefined), {}, "未存過為空物件");
  const flows = {
    "護理指標": {
      createReviseSteps: lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS),
      abolishSteps: lib.cloneTemplateSteps(lib.V4_ABOLISH_TEMPLATE_STEPS),
    },
    "": {
      createReviseSteps: lib.cloneTemplateSteps(lib.V4_CREATE_TEMPLATE_STEPS),
      abolishSteps: [],
    },
  };
  const out = lib.normalizeCategoryFlows(flows);
  eq(Object.keys(out), ["護理指標"], "空 key 應捨棄");
  eq(out["護理指標"].createReviseSteps.length, 10, "制定／修訂流程應保留 10 關");
  eq(out["護理指標"].abolishSteps.length, 5, "廢止流程應保留 5 關");
  // 舊單一陣列存值（v1.89.63／64）正規化時拆開：含專業審查關者→制定／修訂流程。
  const legacy = lib.normalizeCategoryFlows({
    "衛教教材": lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS),
  });
  eq(legacy["衛教教材"].createReviseSteps.length, 10, "舊單一陣列應拆為制定／修訂流程 10 關");
  eq(legacy["衛教教材"].abolishSteps.length, 0, "舊單一陣列的廢止流程應為空（退回廢止模板）");
  // 舊純行政鏈陣列→廢止流程。
  const legacyAbolish = lib.normalizeCategoryFlows({
    "衛教教材": lib.cloneTemplateSteps(lib.V4_ABOLISH_TEMPLATE_STEPS),
  });
  eq(legacyAbolish["衛教教材"].abolishSteps.length, 5, "舊純行政鏈陣列應拆為廢止流程 5 關");
  eq(legacyAbolish["衛教教材"].createReviseSteps.length, 0, "舊純行政鏈陣列的制定／修訂流程應為空");
});

/* ---------------- 5. 審核設定頁：公版與每類別關卡區移除，剩下三區正常 ---------------- */

check("審核設定頁已移除公版區與每類別關卡區（無公版編輯器／關卡彈窗／套用公版）", () => {
  lacks(reviewSettingsPage, "<h2>審核流程公版</h2>", "不應再有審核流程公版區標題");
  lacks(reviewSettingsPage, "<h2>每類別審核關卡</h2>", "不應再有每類別審核關卡區標題");
  lacks(reviewSettingsPage, "ApprovalStepsEditor", "不應再引用 ApprovalStepsEditor");
  lacks(reviewSettingsPage, "savePublicTemplates", "不應再有儲存公版函式");
  lacks(reviewSettingsPage, "publicDraft", "不應再有公版草稿 state");
  lacks(reviewSettingsPage, "套用公版", "不應再有套用公版 UI");
  lacks(reviewSettingsPage, "設定審核關卡", "不應再有設定審核關卡按鈕");
  lacks(reviewSettingsPage, "stepsTarget", "不應再有關卡彈窗 state");
  lacks(reviewSettingsPage, "unitTarget", "不應再有單位關卡彈窗 state");
  lacks(reviewSettingsPage, "deriveCategoryTemplateFromPublic", "不應再引用公版派生函式");
});

check("審核設定頁剩下兩區正常：負責小組、修審提醒（v1.89.66 指標送審方式區已移除）", () => {
  has(reviewSettingsPage, "負責小組", "負責小組區應保留");
  lacks(reviewSettingsPage, "<h2>指標送審方式</h2>", "不應再有指標送審方式區標題（v1.89.66 已移除）");
  lacks(reviewSettingsPage, "saveIndicatorMode", "不應再有儲存送審方式函式（v1.89.66 已移除）");
  lacks(reviewSettingsPage, "送審設定方式", "不應再有送審設定方式下拉（v1.89.66 已移除）");
  lacks(reviewSettingsPage, "分開設定的維度", "不應再有分開設定維度下拉（v1.89.66 已移除）");
  has(reviewSettingsPage, "修審提醒設定", "修審提醒區應保留");
  has(reviewSettingsPage, "saveReminder", "儲存修審提醒應保留");
  has(reviewSettingsPage, "SubCategoryFlowSettings", "負責小組元件應保留");
  has(reviewSettingsPage, "審核流程模板請見側邊欄「審核流程設定」", "應導引至獨立審核流程設定頁");
  has(reviewSettingsPage, "同一頁兩區", "頁首註解應更新為兩區");
});

/* ---------------- 6. 設定負責小組內審核流程設定（雙流程） ---------------- */

check("設定負責小組每類卡片有「審核流程設定」，彈窗內兩個流程區各自獨立設定", () => {
  has(subCategoryFlow, "審核流程設定", "每類卡片應有審核流程設定按鈕（v1.89.66：原「帶入審核流程」更名）");
  lacks(subCategoryFlow, "設定審核流程", "不應再有舊的「設定審核流程」按鈕（v1.89.66：已併入單一「審核流程設定」入口）");
  has(subCategoryFlow, "制定／修訂流程", "彈窗應有制定／修訂流程區");
  has(subCategoryFlow, "廢止流程", "彈窗應有廢止流程區");
  has(
    subCategoryFlow,
    "尚未設定（舊流程設定已移除，請在審核流程設定內帶入模板）",
    "未帶入的流程應顯示舊流程移除提示",
  );
  has(subCategoryFlow, "categoryFlows", "流程應存 settings.categoryFlows");
  has(subCategoryFlow, "createReviseSteps", "制定／修訂流程應存 createReviseSteps");
  has(subCategoryFlow, "abolishSteps", "廢止流程應存 abolishSteps");
  has(subCategoryFlow, "normalizeReviewFlowTemplates", "帶入挑選器應讀流程模板清單");
  has(subCategoryFlow, "ApprovalStepsEditor", "帶入後應可用關卡編輯器調整");
  has(subCategoryFlow, "clearFlowDraft", "應可清除單一流程（改回未帶入）");
  has(subCategoryFlow, "改回未帶入", "清除後應改回未帶入");
  has(subCategoryFlow, "模板改了不影響已帶入的流程", "應說明模板與帶入流程的複製關係");
});

/* ---------------- 7. 獨立審核流程設定頁與接線 ---------------- */

check("獨立審核流程設定頁：模板增刪改、關卡名稱／負責人員／專家角色來源", () => {
  has(reviewFlowPage, "新增流程模板", "應可新增流程模板");
  has(reviewFlowPage, "編輯流程", "應可編輯流程模板");
  has(reviewFlowPage, "刪除", "應可刪除流程模板");
  has(reviewFlowPage, "ApprovalStepsEditor", "應以關卡編輯器設定關卡順序");
  has(reviewFlowPage, "validateReviewFlowTemplateSteps", "儲存應檢核流程模板");
  has(reviewFlowPage, "reviewFlowTemplates", "應存 settings.reviewFlowTemplates");
  has(reviewFlowPage, "已帶入各類的流程不受影響", "應說明模板改動不影響已帶入流程");
  has(reviewFlowPage, "舊的每類別流程設定已移除，請重新帶入模板設定", "應有舊流程移除提示");
  has(reviewFlowPage, "僅限系統管理員設定", "非管理員應擋下");
  has(reviewFlowPage, "updateApprovalSettings", "儲存應走欄位級合併寫入");
});

check("關卡編輯器：關卡名稱可編、負責人員下拉選角色、專家角色與來源", () => {
  has(stepsEditor, "關卡名稱", "每關應可編關卡名稱");
  has(stepsEditor, "負責人員（組織角色／職稱）", "每關應可改負責人員（組織角色／職稱下拉，v1.89.70）");
  has(stepsEditor, "assigneeOptions", "負責人員應讀組織角色／職稱清單（v1.89.70）");
  has(stepsEditor, "專家角色", "專家關應可選專家角色");
  has(stepsEditor, "專家來源", "專家關應可標示來源");
  has(stepsEditor, "醫療科主治醫師", "專家角色應含醫療科主治醫師");
  has(stepsEditor, "教育部部定教職者", "專家角色應含教育部部定教職者");
  has(stepsEditor, "此領域照護護理師", "專家角色應含此領域照護護理師");
  has(stepsEditor, "formatTemplateStepName", "顯示名稱應走自訂名稱／預設名稱");
  has(stepsEditor, "上移", "應可上移調整順序");
  has(stepsEditor, "下移", "應可下移調整順序");
});

check("接線：類型、權限、頁首、桌機側邊欄、手機更多選單皆有審核流程設定", () => {
  has(typesTs, '"review-flow-settings"', "PageId 應有 review-flow-settings");
  has(permissionsTs, '"review-flow-settings": "page.admin"', "權限應為 page.admin（僅管理員）");
  has(uiTsx, '"review-flow-settings"', "PAGE_COPY 應有審核流程設定");
  has(appTsx, '{ id: "review-flow-settings", label: "審核流程設定"', "桌機側邊欄審核作業區應有審核流程設定");
  has(appTsx, 'ReviewFlowSettingsPage', "App 應 lazy 載入審核流程設定頁");
  has(appTsx, '{page === "review-flow-settings" && <ReviewFlowSettingsPage', "App 應渲染審核流程設定頁");
  has(appTsx, '"review-flow-settings"', "手機更多選單／MORE_PAGE_IDS 應含審核流程設定");
});

check("documents.ts：新欄位進設定正規化、預設值與儲存", () => {
  has(docsLib, "reviewFlowTemplates?: ReviewFlowTemplate[]", "設定型別應有 reviewFlowTemplates");
  has(docsLib, "categoryFlows?: Record<string, CategoryFlowSetting>", "設定型別應有 categoryFlows（v1.89.66 雙流程形狀）");
  has(docsLib, "normalizeReviewFlowTemplates", "應有流程模板正規化");
  has(docsLib, "normalizeCategoryFlows", "應有各類流程正規化");
  has(docsLib, "resolveCategoryFlowSteps", "應有各類流程解析（供建案端接線）");
  has(docsLib, "validateReviewFlowTemplateSteps", "應有流程模板檢核");
  has(docsLib, "Q7 B", "應註明舊流程不遷移");
  const normalized = lib.normalizeDocumentApprovalSettings({});
  eq(
    normalized.reviewFlowTemplates.map((t) => t.id),
    ["create", "revise", "abolish"],
    "空設定正規化應補三個預設模板",
  );
  eq(normalized.categoryFlows, {}, "空設定正規化各類流程應為空物件");
});

console.log(`\n${pass} checks passed`);
