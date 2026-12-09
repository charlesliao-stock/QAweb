/**
 * QI v1.89.62 文件內頁清理＋提案視窗拿掉負責組／小組（工人 A：任務 1＋任務 4）：
 *
 * 1. 文件內頁（DocumentsPage.tsx）拿掉「審核流程」與「閱讀簽收」兩個區塊，
 *    閱讀簽收整功能移除（state／useEffect／signReceipt／documents.ts 簽收
 *    helper 一併刪除；guidelineDocReceipts 舊資料與規則層保留，不動資料庫）。
 *    舊直審 handler（submitDoc／decideStep／assignStep／manualRemind／
 *    persistReviewedDoc）只被審核流程區塊呼叫，一併刪除；清單操作選單的
 *    「提出制定」與內頁其他區塊（基本資料、修訂對照、審核軌跡、底部按鈕）保留。
 * 2. 提案視窗負責組／小組四種（制定／修訂／審閱／廢止）都拿掉顯示：
 *    文件提案 Modal 的摘要行與兩個 select、指標提案 Modal 的摘要行；
 *    建案邏輯不改——值仍在開 Modal 時解析好寫入 state（文件）或取指標
 *    主檔（指標），送出時原樣寫入案件（以下用現有解析／建案函式實測，
 *    不只測字串）。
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
  "/tmp/doc-detail-cleanup-test.ts",
  `export { emptyGuidelineDoc, resolveApprovalTemplateSteps } from "${ROOT}/src/lib/documents";\n` +
  `export { buildReviewCaseForDoc } from "${ROOT}/src/lib/reviewCases";\n` +
  `export { resolveResponsibleGroupForDoc } from "${ROOT}/src/features/SubCategoryFlowSettings";\n`,
);
await build({
  entryPoints: ["/tmp/doc-detail-cleanup-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/doc-detail-cleanup-test.cjs",
  logLevel: "silent",
  loader: { ".css": "empty" },
  jsx: "automatic",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/doc-detail-cleanup-test.cjs")("/tmp/doc-detail-cleanup-test.cjs");

const docsPage = readFileSync(resolve(ROOT, "src/features/DocumentsPage.tsx"), "utf8");
const indicatorsPage = readFileSync(resolve(ROOT, "src/features/IndicatorOverviewPage.tsx"), "utf8");
const docsLib = readFileSync(resolve(ROOT, "src/lib/documents.ts"), "utf8");

/* ---------------- 1. 文件內頁：兩區塊與舊直審 handler 皆移除 ---------------- */

check("內頁無審核流程／閱讀簽收區塊文字", () => {
  lacks(docsPage, "審核流程（", "內頁不應再有審核流程區塊標題");
  lacks(docsPage, "閱讀簽收（", "內頁不應再有閱讀簽收區塊標題");
  lacks(docsPage, "簽收進度：", "內頁不應再有簽收進度文字");
  lacks(docsPage, "未簽收清單", "內頁不應再有未簽收清單");
  lacks(docsPage, ">提出制定審查表</button>", "內頁不應再有提出制定審查表按鈕（改走清單操作選單「提出制定」）");
});

check("內頁舊直審 handler 與簽收接線皆刪除", () => {
  for (const name of [
    "const submitDoc",
    "const decideStep",
    "const assignStep",
    "const manualRemind",
    "const signReceipt",
    "const persistReviewedDoc",
    "loadReceiptsForDoc",
    "saveReceipt",
    "buildReceipt",
    "canSignReceipt",
    "receiptAudience",
    "receiptProgress",
    "reviewFormGroupSource",
    "currentApprovalStepIndex",
    "canDecideStep",
    "professionalReviewComplete",
    "approvalChecklistProgress",
    "templateKeyFor",
    "DOCUMENT_REVIEW_ORDER",
  ]) {
    lacks(docsPage, name, `內頁不應再有 ${name}`);
  }
});

check("documents.ts 簽收 helper 皆刪除（舊資料與規則層保留）", () => {
  for (const name of [
    "receiptAudience",
    "receiptProgress",
    "buildReceipt",
    "canSignReceipt",
    "loadReceiptsForDoc",
    "saveReceipt",
    "normalizeReceipt",
    "receiptIdFor",
    "RECEIPTS_COLLECTION",
    "DocumentReceipt",
  ]) {
    lacks(docsLib, name, `documents.ts 不應再有 ${name}`);
  }
  const rules = readFileSync(resolve(ROOT, "firestore.rules"), "utf8");
  has(rules, "match /guidelineDocReceipts/{id}", "規則層應保留 guidelineDocReceipts（舊資料不動）");
});

check("內頁其他區塊保留：基本資料、修訂對照、審核軌跡、底部按鈕、清單提出制定", () => {
  has(docsPage, "擬定單位", "內頁基本資料 meta 應保留");
  has(docsPage, "修訂對照（新舊 diff）", "內頁修訂對照區塊應保留");
  has(docsPage, "審核軌跡", "內頁審核軌跡區塊應保留");
  has(docsPage, 'openReviewForm(selected, "修訂")', "內頁底部發起修訂按鈕應保留");
  has(docsPage, 'openReviewForm(selected, "廢止")', "內頁底部廢止按鈕應保留");
  has(docsPage, 'label: "提出制定"', "清單操作選單「提出制定」應保留");
  has(docsPage, 'onSelect: () => openReviewForm(item, "制定")', "清單提出制定應仍走 openReviewForm");
  has(docsPage, "請在清單操作選單按「提出制定」送審", "新建草稿導引應改指清單操作選單");
});

/* ---------------- 2. 提案視窗：四種都無負責組／小組顯示 ---------------- */

check("文件提案 Modal：摘要行與兩個負責組／小組 select 皆移除（四種共用同一 Modal）", () => {
  lacks(docsPage, "本次建案負責品管組", "文件提案 Modal 不應再有負責品管組 select");
  lacks(docsPage, "本次建案負責工作小組", "文件提案 Modal 不應再有負責工作小組 select");
  lacks(docsPage, "（來源：", "文件提案 Modal 不應再有負責組別來源摘要");
  // 四種流程共用同一個 Modal（只有一處「發起${kind}」標題；v1.89.67 示意圖 1
  // 將原「提出${kind}審查表」改為「發起${kind}」）。
  const titles = docsPage.match(/發起\$\{reviewFormTarget\.kind\}/g) ?? [];
  assert(titles.length === 1, `文件提案 Modal 應只有一個共用標題，實為 ${titles.length} 處`);
});

check("指標提案 Modal：摘要行不再顯示負責組／小組", () => {
  // 指標提案 Modal 的摘要改為本次指標資訊卡（類別／編號／名稱／版次／負責單位）。
  // v1.89.67：版次改為資訊卡內的「目前版次」列（原摘要 <p> 的「版次 {…}」寫法已隨示意圖重做移除）。
  const modalStart = indicatorsPage.indexOf("{reviewFormTarget && (");
  assert(modalStart >= 0, "指標提案 Modal 應存在");
  const modal = indicatorsPage.slice(modalStart, modalStart + 3000);
  lacks(modal, "負責審核品管組", "指標提案 Modal 摘要不應再顯示負責審核品管組");
  lacks(modal, "工作小組", "指標提案 Modal 摘要不應再顯示工作小組");
  has(modal, "目前版次", "指標提案 Modal 摘要應保留版次");
  has(modal, '{reviewFormTarget.row.version || "—"}', "指標提案 Modal 版次應顯示現行版次");
});

/* ---------------- 3. 建案邏輯不改：解析＋建案函式實測 ---------------- */

const groups = [
  { id: "g1", name: "腫瘤品管組", parentGroupId: "", reportChain: [] },
  { id: "wg1", name: "腫瘤小組", parentGroupId: "g1", reportChain: [] },
  { id: "g2", name: "照護標準", parentGroupId: "", reportChain: [] },
  { id: "wg2", name: "照護小組", parentGroupId: "g2", reportChain: [] },
];
const actor = { id: "9999", name: "提出人" };
const scope = { leaderIds: ["1001"], leaderNames: ["組長"], convenerIds: ["1002"] };
const input = {
  revisionContent: "",
  abolishReason: "不再適用",
  submitNote: "審閱說明",
  impactScope: "全院護理人員",
  alternativeDoc: "",
  revisionDiff: [],
};
function v2Steps() {
  return lib.resolveApprovalTemplateSteps({}, "照護標準", "", "v2");
}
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

check("解析：文件綁定組別優先、未綁定自動帶入（開 Modal 時寫入 state 的同一函式）", () => {
  const bound = lib.resolveResponsibleGroupForDoc({
    settings: null,
    category: "照護標準",
    subCategory: "",
    docGroup: { reviewGroupId: "g1", reviewWorkGroupId: "wg1" },
    ownerUnit: "",
    groups,
    units: [],
  });
  assert(bound.reviewGroupId === "g1" && bound.reviewWorkGroupId === "wg1", "文件有綁定時解析應取綁定組別");
  const auto = lib.resolveResponsibleGroupForDoc({
    settings: null,
    category: "照護標準",
    subCategory: "",
    docGroup: { reviewGroupId: "", reviewWorkGroupId: "" },
    ownerUnit: "",
    groups,
    units: [],
  });
  assert(auto.reviewGroupId === "g2" && auto.source === "自動帶入", "文件未綁定時應以類別同名品管組自動帶入");
});

check("文件提案四種建案皆寫入解析後的正確組別（不改文件本身綁定）", () => {
  // openReviewForm 寫入 state 的值＝解析結果；submitReviewForm 拿 state 建案。
  // 此處直接以解析值當 options.responsibleGroup 驗 buildReviewCaseForDoc。
  const cases = [
    { kind: "制定", doc: makeDoc({ status: "草稿", revisionOfVersion: "" }), input: { ...input, submitNote: "初版制定" } },
    { kind: "修訂", doc: makeDoc(), input: { ...input, revisionContent: "修訂內容" } },
    { kind: "審閱", doc: makeDoc(), input },
    { kind: "廢止", doc: makeDoc(), input },
    // v1.89.62：修訂草稿（被退回，revisionOfVersion 有值）重提修訂，模型層亦應接受。
    { kind: "修訂", doc: makeDoc({ status: "草稿", revisionOfVersion: "v1.0" }), input: { ...input, revisionContent: "修訂重提" } },
  ];
  for (const { kind, doc, input: caseInput } of cases) {
    const resolution = lib.resolveResponsibleGroupForDoc({
      settings: null,
      category: doc.category,
      subCategory: doc.subCategory,
      docGroup: { reviewGroupId: doc.reviewGroupId, reviewWorkGroupId: doc.reviewWorkGroupId },
      ownerUnit: doc.ownerUnit,
      groups,
      units: [],
    });
    const result = lib.buildReviewCaseForDoc(
      doc,
      kind,
      caseInput,
      v2Steps(),
      scope,
      actor,
      [],
      {
        flowVersion: "v2",
        responsibleGroup: { reviewGroupId: resolution.reviewGroupId, reviewWorkGroupId: resolution.reviewWorkGroupId },
      },
    );
    assert(result.ok && result.reviewCase, `${kind} 建案應成功：${result.reason}`);
    assert(
      result.reviewCase.reviewGroupId === "g1" && result.reviewCase.reviewWorkGroupId === "wg1",
      `${kind} 案件應寫入解析後的組別 g1／wg1，實為 ${result.reviewCase.reviewGroupId}／${result.reviewCase.reviewWorkGroupId}`,
    );
    assert(
      result.doc.reviewGroupId === "g1" && result.doc.reviewWorkGroupId === "wg1",
      `${kind} 建案不應改寫文件本身綁定`,
    );
  }
});

check("接線：修訂草稿重提改走清單「發起修訂」（reviewGuard 放行）", () => {
  has(docsPage, 'if (kind === "修訂" && item.revisionOfVersion) return "";', "reviewGuard 應放行修訂草稿重提修訂");
  has(docsPage, 'label: "發起修訂"', "清單操作選單應有「發起修訂」");
  lacks(docsPage, "const submitDoc", "submitDoc 應已隨內頁審核流程區塊刪除");
});

check("接線：文件 openReviewForm 仍解析＋寫入 state，submitReviewForm 仍拿 state 建案", () => {
  has(docsPage, "resolveResponsibleGroupForDoc({", "openReviewForm 應仍呼叫解析");
  has(docsPage, "setReviewFormGroupId(resolution.reviewGroupId)", "openReviewForm 應仍把解析組別寫入 state");
  has(docsPage, "setReviewFormWorkGroupId(resolution.reviewWorkGroupId)", "openReviewForm 應仍把解析小組寫入 state");
  has(docsPage, "reviewGroupId: reviewFormGroupId", "submitReviewForm 應仍拿 state 組別建案");
  has(docsPage, "reviewWorkGroupId: reviewFormWorkGroupId", "submitReviewForm 應仍拿 state 小組建案");
});

check("接線：指標送出仍取主檔 groupId／reviewWorkGroupId 寫入案件", () => {
  has(indicatorsPage, "reviewGroupId: row.groupId", "指標送出應仍取主檔 groupId 建案");
  has(indicatorsPage, "reviewWorkGroupId: row.reviewWorkGroupId", "指標送出應仍取主檔 reviewWorkGroupId 建案");
});

console.log(`\n${pass} passed`);
