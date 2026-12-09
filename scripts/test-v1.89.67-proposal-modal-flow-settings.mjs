/**
 * QI v1.89.67 提案視窗照示意圖 1／2 重做＋審核流程設定頁兩卡／左右欄
 * （示意圖 3／4）＋審核表設定頁 UI 重做（追加示意圖）：
 *
 * 1. 提案確認事項依類別帶出適用項目（Q3 B／Q4 B）：同一份矩陣，文件與
 *    指標共用；只顯示該類別有的分組（照護標準有「日期」，衛教教材有
 *    「衛教表面效度」＋民眾簽名）。
 * 2. 制定手動填寫（Q2 B）：文件制定手動填編號、名稱、負責單位，版次空白；
 *    指標制定編號由草稿帶入不可改、名稱可改、負責單位唯讀。
 * 3. 廢止也要填確認事項（Q6 B，推翻 2026-12-09 14:50 Q4 B）：廢止提案
 *    有 02 區、無 03 專家區；帶入已填確認事項時寫入案件，閘門仍通過。
 * 4. 不適用只在設定可為不適用時出現（追加規則）：正規化時必要項目鎖定
 *    false；未設可為不適用者不顯示不適用選項。
 * 5. 專家先選角色再選內外（Q5 A）：角色三選一 → 系統內職編／姓名搜尋
 *    或系統外輸入姓名；角色過濾後才搜尋。
 * 6. 審核流程設定頁兩卡（示意圖 3）＋編輯頁左右欄（示意圖 4）。
 * 7. 審核表設定頁 UI（追加示意圖）：統計卡、篩選列（含搜尋＋新增項目）、
 *    矩陣欄位、底部未儲存變更提示；內容、邏輯、資料結構不變。
 * 8. 版號 1.89.69。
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
  "/tmp/proposal-modal-flow-settings-test.ts",
  `export { emptyGuidelineDoc, resolveV4TemplateSteps } from "${ROOT}/src/lib/documents";\n` +
    `export { buildReviewCaseForDoc, submitCaseToLeader } from "${ROOT}/src/lib/reviewCases";\n` +
    `export { resolveEffectiveReviewCheckItems, normalizeReviewCheckItems, resolveCaseReviewFormTemplate, resolveWizardCheckItems, isReviewFormReadyForLeader } from "${ROOT}/src/lib/reviewFormWizard";\n` +
    `export { EXPERT_ROLES, searchExpertCandidates, filterExpertCandidatesByRole } from "${ROOT}/src/lib/orgStructure";\n`,
);
await build({
  entryPoints: ["/tmp/proposal-modal-flow-settings-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/proposal-modal-flow-settings-test.cjs",
  logLevel: "silent",
  loader: { ".css": "empty" },
  jsx: "automatic",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/proposal-modal-flow-settings-test.cjs")(
  "/tmp/proposal-modal-flow-settings-test.cjs",
);

const docsPage = readFileSync(resolve(ROOT, "src/features/DocumentsPage.tsx"), "utf8");
const indicatorsPage = readFileSync(
  resolve(ROOT, "src/features/IndicatorOverviewPage.tsx"),
  "utf8",
);
const sectionSrc = readFileSync(
  resolve(ROOT, "src/features/ProposalReviewFormSection.tsx"),
  "utf8",
);
const expertFieldSrc = readFileSync(
  resolve(ROOT, "src/features/ExpertPickField.tsx"),
  "utf8",
);
const flowPage = readFileSync(
  resolve(ROOT, "src/features/ReviewFlowSettingsPage.tsx"),
  "utf8",
);
const flowEditorSrc = readFileSync(
  resolve(ROOT, "src/features/ApprovalStepsEditor.tsx"),
  "utf8",
);
const reviewFormPage = readFileSync(
  resolve(ROOT, "src/features/ReviewFormSettingsPage.tsx"),
  "utf8",
);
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
function fullChecklist(checkItems) {
  const rows = [];
  for (const item of checkItems) {
    rows.push({ id: item.id, checked: true, notApplicable: false });
    for (const sub of item.subItems ?? []) {
      rows.push({ id: sub.id, checked: true, notApplicable: false });
    }
  }
  return rows;
}

/* ---------------- 1. 提案確認事項依類別帶出適用項目（Q3 B／Q4 B） ---------------- */

check("確認事項依類別帶出適用項目：照護標準與衛教教材分組不同，廢止也有項目", () => {
  const careCreate = lib.resolveEffectiveReviewCheckItems(null, "照護標準", "", "制定");
  const careAbolish = lib.resolveEffectiveReviewCheckItems(null, "照護標準", "", "廢止");
  const eduCreate = lib.resolveEffectiveReviewCheckItems(null, "衛教教材", "", "制定");
  const eduAbolish = lib.resolveEffectiveReviewCheckItems(null, "衛教教材", "", "廢止");
  assert(careCreate.length > 0, "照護標準制定應有確認事項");
  assert(careAbolish.length > 0, "照護標準廢止應有確認事項");
  assert(eduCreate.length > 0, "衛教教材制定應有確認事項");
  assert(eduAbolish.length > 0, "衛教教材廢止應有確認事項");
  assert(
    careCreate.some((item) => item.group === "日期"),
    "照護標準應有「日期」分組",
  );
  assert(
    !eduCreate.some((item) => item.group === "日期"),
    "衛教教材不應有「日期」分組",
  );
  assert(
    eduCreate.some((item) => item.id === "public-validity"),
    "衛教教材應有民眾表面效度項目（民眾簽名）",
  );
  assert(
    !careCreate.some((item) => item.id === "public-validity"),
    "照護標準不應有民眾表面效度項目",
  );
  assert(
    JSON.stringify(careCreate.map((item) => item.id)) !==
      JSON.stringify(eduCreate.map((item) => item.id)),
    "兩類別的確認事項清單應不同（只顯示該類別有的適用項目）",
  );
});

check("兩提案頁：01–04 區結構齊全（說明／確認事項／專家／附件）", () => {
  for (const [name, src] of [
    ["文件", docsPage],
    ["指標", indicatorsPage],
  ]) {
    has(src, "proposal-flow-note", `${name}頁應有送審流程提示（淺綠資訊框）`);
    has(src, "proposal-doc-card", `${name}頁應有本次文件／指標資訊卡`);
    has(src, "proposal-section", `${name}頁應有 01–04 區段結構`);
    has(src, "<ProposalReviewFormSection", `${name}頁 02 區應使用共用確認事項區元件`);
    has(src, "03 專家審查", `${name}頁應有 03 專家審查區`);
    has(src, "04 送審附件", `${name}頁應有 04 送審附件區`);
    has(src, "proposal-dropzone", `${name}頁附件區應有拖曳區`);
    has(src, "proposal-file-list", `${name}頁應有已選取檔案列`);
    has(src, "proposal-footer", `${name}頁底部應有左側提示＋取消／送出`);
    has(src, "至少 1 個檔案", `${name}頁附件區應標示至少 1 個檔案`);
  }
  has(sectionSrc, "02 審核表確認事項", "確認事項區標題應為 02 審核表確認事項");
  has(reviewCss, ".proposal-flow-note", "提案流程提示應有樣式");
  has(reviewCss, ".proposal-doc-card", "本次文件資訊卡應有樣式");
  has(reviewCss, ".proposal-dropzone", "拖曳區應有樣式");
  has(reviewCss, ".proposal-file-row", "已選取檔案列應有樣式");
  has(reviewCss, ".proposal-footer", "提案底部列應有樣式");
});

/* ---------------- 2. 制定手動填寫（Q2 B） ---------------- */

check("制定手動填寫：文件制定手動填編號、名稱、負責單位，版次空白", () => {
  has(docsPage, "reviewFormCreateCode", "文件制定應有手動編號 state");
  has(docsPage, "reviewFormCreateName", "文件制定應有手動名稱 state");
  has(docsPage, "reviewFormCreateOwnerUnit", "文件制定應有手動負責單位 state");
  has(docsPage, 'aria-label="制定文件編號"', "文件制定編號應為手動輸入框");
  has(docsPage, 'aria-label="制定文件名稱"', "文件制定名稱應為手動輸入框");
  has(docsPage, 'aria-label="制定負責單位"', "文件制定負責單位應為手動輸入框");
  has(docsPage, "code: reviewFormCreateCode.trim()", "送出應以手動編號建案");
  has(docsPage, "name: reviewFormCreateName.trim()", "送出應以手動名稱建案");
});

check("制定手動填寫：指標制定編號由草稿帶入不可改、名稱可改", () => {
  has(indicatorsPage, "reviewFormCreateName", "指標制定應有手動名稱 state");
  has(
    indicatorsPage,
    'aria-label="制定指標編號（由草稿帶入，不可改）"',
    "指標制定編號應為不可改的唯讀輸入框",
  );
  has(indicatorsPage, 'aria-label="制定指標名稱"', "指標制定名稱應為手動輸入框");
  has(
    indicatorsPage,
    "編號由草稿帶入（文件 ID 衍生，提案視窗內不可改）",
    "指標制定應說明編號不可改的原因",
  );
});

/* ---------------- 3. 廢止也要填確認事項（Q6 B） ---------------- */

check("廢止：帶入已填確認事項時寫入案件，閘門仍通過（Q6 B）", () => {
  const steps = lib.resolveV4TemplateSteps({}, "照護標準", "", "廢止", null);
  const checkItems = lib.resolveEffectiveReviewCheckItems(null, "照護標準", "", "廢止");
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
    steps,
    scope,
    actor,
    [],
    { checkItems, formChecklist: fullChecklist(checkItems), flowVersion: "v4" },
  );
  assert(result.ok, `廢止建案應成功：${result.reason}`);
  assert(
    result.reviewCase.formChecklist.length === fullChecklist(checkItems).length,
    "廢止提案填好的確認事項應寫入案件",
  );
  assert(
    result.reviewCase.approvalSteps.every((s) => s.role !== "專家"),
    "廢止流程仍無專家關",
  );
  const template = lib.resolveCaseReviewFormTemplate(checkItems, "照護標準");
  const fields = lib.resolveWizardCheckItems(template, undefined, "");
  const readiness = lib.isReviewFormReadyForLeader(result.reviewCase, {
    template,
    fields,
    subCategory: "",
  });
  assert(readiness.ready, `廢止應已完成：${readiness.reasons.join("；")}`);
  const submitted = lib.submitCaseToLeader(result.reviewCase, { ...actor, isAdmin: false }, readiness);
  assert(
    submitted.ok && submitted.reviewCase.status === "待組長分派",
    `廢止送出後應為待組長分派，實為 ${submitted.reviewCase?.status}／${submitted.reason}`,
  );
});

check("兩提案頁：廢止有 02 確認事項區、無 03 專家區", () => {
  for (const [name, src] of [
    ["文件", docsPage],
    ["指標", indicatorsPage],
  ]) {
    has(
      src,
      `reviewFormTarget.kind === "制定" || reviewFormTarget.kind === "修訂" || reviewFormTarget.kind === "廢止") && (`,
      `${name}頁確認事項區應含廢止`,
    );
    has(src, "03 專家審查", `${name}頁應有 03 專家審查區`);
    has(
      src,
      'reviewFormTarget.kind !== "廢止"',
      `${name}頁專家區應在廢止時不顯示`,
    );
  }
});

/* ---------------- 4. 不適用只在設定可為不適用時出現（追加規則） ---------------- */

check("不適用條件顯示：正規化保留可為不適用設定，必要項目一律鎖定", () => {
  const normalized = lib.normalizeReviewCheckItems([
    { id: "a1", group: "內容", kind: "specific", text: "項目甲", canBeNotApplicable: false },
    { id: "a2", group: "內容", kind: "specific", text: "項目乙", canBeNotApplicable: true },
    {
      id: "content",
      group: "內容",
      kind: "common",
      text: "內容正確、簡潔、流暢。",
      canBeNotApplicable: true,
    },
  ]);
  const byId = new Map(normalized.map((item) => [item.id, item]));
  assert(byId.get("a1").canBeNotApplicable === false, "設不可為不適用者應為 false");
  assert(byId.get("a2").canBeNotApplicable === true, "設可為不適用者應為 true");
  assert(
    byId.get("content").canBeNotApplicable === false,
    "必要項目即使設可為不適用也應鎖定 false",
  );
});

check("不適用條件顯示：確認事項區只在可為不適用時渲染不適用選項", () => {
  has(sectionSrc, "field.canBeNotApplicable !== false", "父項不適用選項應以設定可為不適用為條件");
  has(sectionSrc, "sub.canBeNotApplicable !== false", "子項不適用選項應以設定可為不適用為條件");
  has(sectionSrc, "不適用", "確認事項區應有不適用選項文字");
});

/* ---------------- 5. 專家先選角色再選內外（Q5 A） ---------------- */

check("專家角色先行：三角色常數齊全，角色過濾後才依職編／姓名搜尋", () => {
  assert(lib.EXPERT_ROLES.length === 3, `專家角色應為 3 個，實為 ${lib.EXPERT_ROLES.length}`);
  assert(lib.EXPERT_ROLES.includes("醫療科主治醫師"), "應含醫療科主治醫師");
  assert(lib.EXPERT_ROLES.includes("教育部部定教職者"), "應含教育部部定教職者");
  assert(lib.EXPERT_ROLES.includes("此領域照護護理師"), "應含此領域照護護理師");
  const users = [
    { staffId: "1001", name: "王醫師", unitCode: "9B", title: "主治醫師", memberships: [] },
    { staffId: "1002", name: "李教授", unitCode: "9B", title: "教授", memberships: [] },
    // v1.89.72 Q4 A：N4 只認進階層級欄位（職稱含 N4 不再算），故此人以欄位 N4 標示。
    { staffId: "1003", name: "陳護理師", unitCode: "9B", title: "護理師", advancedLevel: "N4", memberships: [] },
    { staffId: "1004", name: "林護理師", unitCode: "9B", title: "護理師", memberships: [] },
  ];
  // v1.89.72 Q5 B：主治醫師／部定教職不認職稱（以識別證搜尋為準），故這兩角色
  // 皆回全部在職人員；N4 角色只回進階層級是 N4 者。
  assert(
    lib.searchExpertCandidates(users, "", "醫療科主治醫師").map((u) => u.name).join() ===
      "王醫師,李教授,陳護理師,林護理師",
    "醫療科主治醫師角色不認職稱，找得到人即符合",
  );
  assert(
    lib.searchExpertCandidates(users, "", "教育部部定教職者").map((u) => u.name).join() ===
      "王醫師,李教授,陳護理師,林護理師",
    "教育部部定教職者角色不認職稱，找得到人即符合",
  );
  assert(
    lib.searchExpertCandidates(users, "", "此領域照護護理師").map((u) => u.name).join() ===
      "陳護理師",
    "此領域照護護理師角色應只留進階層級 N4 者",
  );
  assert(
    lib.searchExpertCandidates(users, "1001", "醫療科主治醫師").length === 1,
    "職編搜尋應在角色過濾後進行",
  );
  assert(
    lib.searchExpertCandidates(users, "王", "此領域照護護理師").length === 0,
    "跨角色搜尋不應撈到他角色的人",
  );
  assert(
    lib.filterExpertCandidatesByRole(users, "").length === 4,
    "未選角色時不過濾",
  );
});

check("專家選擇 UI：先選角色，再選系統內搜尋或系統外輸入姓名", () => {
  has(expertFieldSrc, "EXPERT_ROLES", "專家選擇器應讀三角色常數");
  has(expertFieldSrc, "searchExpertCandidates", "系統內搜尋應走角色過濾搜尋");
  has(expertFieldSrc, "專家角色（先選角色，再選系統內或系統外人員）", "應先選角色");
  has(expertFieldSrc, "請先選擇專家角色，再選系統內或系統外人員。", "未選角色應提示先選角色");
  has(expertFieldSrc, "系統內自選", "應有系統內自選");
  has(expertFieldSrc, "輸入職編或姓名搜尋", "系統內應以職編或姓名搜尋");
  has(expertFieldSrc, "院外專家姓名（必填）", "系統外應輸入姓名");
  for (const [name, src] of [
    ["文件", docsPage],
    ["指標", indicatorsPage],
  ]) {
    has(src, "ExpertPickField", `${name}頁專家欄位應使用共用專家選擇器`);
  }
});

/* ---------------- 6. 流程設定頁兩卡＋編輯頁左右欄（示意圖 3／4） ---------------- */

check("流程設定頁：兩張卡並排、流程圖編號圓圈、編輯按鈕、新增模板、底部提示", () => {
  has(flowPage, "flow-cards", "應有兩張流程卡並排");
  has(flowPage, "制定／修訂共用流程", "左卡應為制定／修訂共用流程");
  has(flowPage, "共用公版", "左卡應有共用公版徽章");
  has(flowPage, "廢止流程", "右卡應為廢止流程");
  has(flowPage, "獨立公版", "右卡應有獨立公版徽章");
  has(flowPage, "flow-diagram", "共用流程應有橫式流程圖");
  has(flowPage, "flow-diagram-vertical", "廢止流程應有直式流程圖");
  has(flowPage, "flow-step-num", "流程圖每關應有編號圓圈");
  has(flowPage, "編輯共用流程", "左卡應有編輯共用流程按鈕");
  has(flowPage, "編輯廢止流程", "右卡應有編輯廢止流程按鈕");
  has(flowPage, "＋ 新增流程模板", "應有新增流程模板按鈕");
  has(
    flowPage,
    "模板改成 10 關／5 關後，各類已設好的舊流程直接更換為新流程（測試用）",
    "底部應有模板改 10／5 關後各類舊流程直接更換的提示（v1.89.70）",
  );
  lacks(flowPage, "帶入審核流程", "不應再有舊版「帶入審核流程」按鈕");
  has(reviewCss, ".flow-cards", "流程卡並排應有樣式");
  has(reviewCss, ".flow-diagram", "流程圖應有樣式");
  has(reviewCss, ".flow-step-num", "編號圓圈應有樣式");
});

check("流程編輯頁：左關卡順序列表＋右第 N 關設定（split 左右欄）", () => {
  has(flowPage, 'layout="split"', "編輯器應以 split 左右欄呈現");
  has(flowPage, "儲存流程", "編輯頁應有儲存流程按鈕");
  has(flowEditorSrc, "approval-split", "編輯器應有左右欄佈局");
  has(flowEditorSrc, "approval-split-list", "左欄應有關卡順序列表");
  has(flowEditorSrc, "approval-split-detail", "右欄應有第 N 關設定區");
  has(flowEditorSrc, "編輯中", "左欄選中關卡應顯示編輯中");
  has(flowEditorSrc, "未設定", "左欄未完成關卡應顯示未設定");
  has(flowEditorSrc, "恢復預設 v4 關卡", "編輯器應有恢復預設關卡");
  has(reviewCss, ".approval-split", "左右欄佈局應有樣式");
});

/* ---------------- 7. 審核表設定頁 UI（追加示意圖） ---------------- */

check("審核表設定頁：標題副標、設定說明、影響範圍提示、四張統計卡", () => {
  has(reviewFormPage, "編輯各流程與文件類別適用的確認項目", "副標應為編輯各流程與文件類別適用的確認項目");
  has(reviewFormPage, "設定說明", "右上角應有設定說明下拉");
  has(
    reviewFormPage,
    "設定影響範圍，變更只套用於新建立的案件；已送審案件依建案時快照的設定完成審查。",
    "應有設定影響範圍提示框",
  );
  has(reviewFormPage, "doc-stats", "應有四張統計卡");
  has(reviewFormPage, "確認項目", "統計卡應有確認項目");
  has(reviewFormPage, "適用類別／指標", "統計卡應有適用類別／指標");
  has(reviewFormPage, "流程類別", "統計卡應有流程類別");
  has(reviewFormPage, "必要項目", "統計卡應有必要項目");
  has(reviewFormPage, "matrixStats", "統計卡數字應即時計算");
});

check("審核表設定頁：篩選列（流程／類別／搜尋／清除／新增項目）與矩陣標題", () => {
  has(reviewFormPage, "搜尋確認項目", "篩選列應有搜尋確認項目輸入框");
  has(reviewFormPage, "searchText", "搜尋應有獨立狀態");
  has(reviewFormPage, "清除篩選", "篩選列應有清除篩選");
  has(reviewFormPage, "＋新增項目", "篩選列應有新增項目按鈕");
  has(reviewFormPage, "審核表矩陣（顯示", "矩陣標題應顯示可見／總列數");
  has(reviewFormPage, "恢復 Word 2024 預設", "矩陣右上角應有恢復 Word 2024 預設");
  has(reviewFormPage, "FilterMultiSelect", "流程／類別篩選應維持多選下拉");
  lacks(reviewFormPage, "<select", "篩選仍不得用 <select>（v1.89.59 定案）");
  has(reviewFormPage, "<th>是否可不適用</th>", "矩陣應有是否可不適用欄");
  has(reviewFormPage, "matrix-na-toggle", "可勾不適用應為開關樣式");
  has(reviewFormPage, "disabled={required}", "必要項目應鎖定不可勾不適用");
});

check("審核表設定頁：底部未儲存變更提示列（取消變更／儲存設定）", () => {
  has(reviewFormPage, "review-form-dirty-bar", "底部應有未儲存變更提示列");
  has(reviewFormPage, "尚有未儲存變更，儲存後只影響新建立案件", "有變更時應提示儲存後只影響新案");
  has(reviewFormPage, "目前沒有未儲存變更", "無變更時應提示目前沒有未儲存變更");
  has(reviewFormPage, "取消變更", "應有取消變更按鈕");
  has(reviewFormPage, "baseline", "應以載入／儲存快照比對未儲存變更");
  has(reviewCss, ".review-form-dirty-bar", "未儲存變更提示列應有樣式");
  has(reviewCss, ".matrix-na-toggle", "不適用開關應有樣式");
});

/* ---------------- 8. 版號 1.89.70 ---------------- */

check("版號升為 1.89.70：src/version.ts 與 package.json 一致", () => {
  has(versionTs, 'VERSION = "1.89.73"', "src/version.ts 應為 1.89.73");
  has(packageJson, '"version": "1.89.73"', "package.json 應為 1.89.73");
});

console.log(`\n${pass} checks passed`);
