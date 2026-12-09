/**
 * QI 審查流程改版 v2 UI 層斷言測試（2026-12-06，v1.89.40；計畫
 * ~/workspace/goals/goal/hidden_files/review_flow_responsible_group_plan.md §二–§四）：
 *
 * 1. 負責組別解析鏈：子類設定＞類別／預設設定＞文件綁定＞自動帶入＞未設定；
 *    工作小組與品管組不一致時退回。
 * 2. 預設模板 v2 五關（審查員→督導→執行幹事→召集人→副主任）；v1 仍為六關。
 * 3. 建案 v2：狀態初值「待完成內容」、flowVersion "v2"；廢止只有行政三關；
 *    制定只限初版草稿；options.responsibleGroup 只寫案件、不改文件本身綁定。
 * 4. 送組長判定 isReviewFormReadyForLeader：廢止只看廢止理由；非廢止適用
 *    內容關 100% 才算完成；衛教民眾簽名計入。
 * 5. submitCaseToLeader：未完成／非提出人／v1 皆擋下；完成放行改待組長分派。
 * 6. assignCaseReviewer：v2 只在待組長分派可指派；v2 廢止擋下。
 * 7. startAbolishAdminReview（模型）：v2 廢止組長直接送行政審查，狀態改審核中。
 * 8. 制定生效：buildCreateEffect／applyCreateEffectToDoc 初版列正式、版號不變。
 * 9. 舊案相容：normalizeReviewCase 保留 flowVersion／新狀態。
 * 10. 接線（靜態）：三檔含 v2 入口與按鈕文字（負責品管組下拉、提出制定、
 *     送組長、待組長分派、送行政審查、制定 effect 分支）。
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
  "/tmp/review-flow-v2-ui-test.ts",
  `export { DEFAULT_APPROVAL_TEMPLATE_STEPS, LEGACY_APPROVAL_TEMPLATE_STEPS, cloneTemplateSteps, buildApprovalSteps, resolveApprovalTemplateSteps, templateKeyFor, resolveResponsibleGroup, normalizeResponsibleGroups, defaultReviewFormFields, emptyGuidelineDoc } from "${ROOT}/src/lib/documents";\n` +
  `export { buildReviewCaseForDoc, buildCreateEffect, applyCreateEffectToDoc, submitCaseToLeader, assignCaseReviewer, startAbolishAdminReview, normalizeReviewCase, OPEN_REVIEW_CASE_STATUSES } from "${ROOT}/src/lib/reviewCases";\n` +
  `export { isReviewFormReadyForLeader, resolveReviewFormTemplate, resolveWizardCheckItems } from "${ROOT}/src/lib/reviewFormWizard";\n` +
  `export { fallbackResponsibleGroup, autoReviewGroupForDoc } from "${ROOT}/src/lib/orgStructure";\n` +
  `export { resolveSubCategoryResponsibleGroup, resolveResponsibleGroupForDoc, responsibleGroupSummary, responsibleGroupsOf } from "${ROOT}/src/features/SubCategoryFlowSettings";\n`,
);
await build({
  entryPoints: ["/tmp/review-flow-v2-ui-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/review-flow-v2-ui-test.cjs",
  logLevel: "silent",
  loader: { ".css": "empty" },
  jsx: "automatic",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/review-flow-v2-ui-test.cjs")("/tmp/review-flow-v2-ui-test.cjs");

const actor = { id: "9999", name: "提出人" };
const leader = { id: "1001", name: "組長" };
const member = { id: "2001", name: "組員" };
const scope = { leaderIds: ["1001"], leaderNames: ["組長"], convenerIds: ["1002"] };
const input = {
  revisionContent: "",
  abolishReason: "",
  submitNote: "審閱說明",
  impactScope: "全院護理人員",
  alternativeDoc: "",
  revisionDiff: [],
};
const users = [
  {
    staffId: "1001",
    name: "組長",
    unitCode: "",
    title: "",
    memberships: [{ groupId: "wg1", roles: ["品管組組長"] }],
  },
  {
    staffId: "2001",
    name: "組員",
    unitCode: "",
    title: "",
    memberships: [{ groupId: "wg1", roles: ["品管組審查員"] }],
  },
];
const groups = [
  { id: "g1", name: "腫瘤品管組", parentGroupId: "", reportChain: [] },
  { id: "wg1", name: "腫瘤小組", parentGroupId: "g1", reportChain: [] },
  { id: "g2", name: "照護標準", parentGroupId: "", reportChain: [] },
  { id: "wg2", name: "照護小組", parentGroupId: "g2", reportChain: [] },
];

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
function makeCase(kind, docOverrides = {}, inputOverrides = {}, options = {}) {
  const r = lib.buildReviewCaseForDoc(
    makeDoc(docOverrides),
    kind,
    { ...input, ...inputOverrides },
    v2Steps(),
    scope,
    actor,
    [],
    { flowVersion: "v2", ...options },
  );
  assert(r.ok && r.reviewCase, `建案應成功（${kind}）：${r.reason}`);
  return r.reviewCase;
}
/** 內容關全數完成的審閱案（申請必填＋確認事項全勾；非衛教民眾簽名不適用）。 */
function completeReviewCase() {
  const reviewCase = makeCase("審閱");
  const template = lib.resolveReviewFormTemplate("照護標準");
  const fields = lib.resolveWizardCheckItems(template, lib.defaultReviewFormFields());
  return {
    ...reviewCase,
    formChecklist: fields.map((field) => ({ id: field.id, checked: true, notApplicable: false })),
  };
}
function readiness(reviewCase, category = "照護標準", subCategory = "") {
  const template = lib.resolveReviewFormTemplate(category);
  const fields = lib.resolveWizardCheckItems(template, lib.defaultReviewFormFields());
  return lib.isReviewFormReadyForLeader(reviewCase, { template, fields, subCategory });
}

check("負責組別解析鏈：子類設定＞類別／預設設定＞文件綁定＞自動帶入＞未設定", () => {
  const settings = {
    responsibleGroups: {
      "照護標準": { reviewGroupId: "g1", reviewWorkGroupId: "wg1" },
      "預設": { reviewGroupId: "g2", reviewWorkGroupId: "wg2" },
    },
  };
  const exact = lib.resolveResponsibleGroup(settings, "照護標準", { reviewGroupId: "", reviewWorkGroupId: "" });
  assert(exact.reviewGroupId === "g1" && exact.reviewWorkGroupId === "wg1" && exact.source === "子類設定", "子類專屬設定應優先");
  const byCategory = lib.resolveResponsibleGroup(settings, "照護標準／腫瘤", { reviewGroupId: "", reviewWorkGroupId: "" });
  assert(byCategory.reviewGroupId === "g1" && byCategory.source === "子類設定", "無子類專屬設定時應退回類別設定");
  const byDefault = lib.resolveResponsibleGroup(settings, "護理技術", { reviewGroupId: "", reviewWorkGroupId: "" });
  assert(byDefault.reviewGroupId === "g2" && byDefault.source === "子類設定", "無類別設定時應退回預設設定");
  const bound = lib.resolveResponsibleGroup(null, "照護標準", { reviewGroupId: "g1", reviewWorkGroupId: "wg1" });
  assert(bound.reviewGroupId === "g1" && bound.source === "文件綁定", "無設定時應退回文件本身綁定");
  const unset = lib.resolveResponsibleGroup(null, "照護標準", { reviewGroupId: "", reviewWorkGroupId: "" });
  assert(unset.reviewGroupId === "" && unset.source === "未設定", "皆無時應為未設定");
  const auto = lib.fallbackResponsibleGroup(
    { reviewGroupId: "", reviewWorkGroupId: "" },
    { reviewGroupId: "g2", reviewWorkGroupId: "" },
  );
  assert(auto.reviewGroupId === "g2" && auto.source === "自動帶入", "文件未綁定時應自動帶入");
  const autoUnset = lib.fallbackResponsibleGroup(
    { reviewGroupId: "", reviewWorkGroupId: "" },
    { reviewGroupId: "", reviewWorkGroupId: "" },
  );
  assert(autoUnset.source === "未設定", "自動帶入亦無時應為未設定");
  const norm = lib.normalizeResponsibleGroups({
    "照護標準": { reviewGroupId: "g1", reviewWorkGroupId: "wg1" },
    "護理技術": { reviewGroupId: "", reviewWorkGroupId: "wg1" },
    "作業指導書": { reviewGroupId: "  ", reviewWorkGroupId: "" },
  });
  assert(Object.keys(norm).length === 1 && norm["照護標準"].reviewGroupId === "g1", "正規化應捨棄 reviewGroupId 為空的項目");
});

check("UI 解析 helper：子類設定／提出端自動帶入／方塊摘要／工作小組不一致退回", () => {
  const settings = {
    responsibleGroups: {
      "照護標準": { reviewGroupId: "g1", reviewWorkGroupId: "wg1" },
    },
  };
  assert(
    lib.resolveSubCategoryResponsibleGroup(settings, "照護標準", "")?.reviewGroupId === "g1",
    "子類有設定時應回 ids",
  );
  assert(
    lib.resolveSubCategoryResponsibleGroup(null, "照護標準", "") === null,
    "子類無設定時應回 null（方塊顯示依文件自動帶入）",
  );
  assert(
    lib.responsibleGroupsOf(settings)["照護標準"].reviewGroupId === "g1",
    "responsibleGroupsOf 應讀 settings.responsibleGroups",
  );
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
  const bound = lib.resolveResponsibleGroupForDoc({
    settings: null,
    category: "照護標準",
    subCategory: "",
    docGroup: { reviewGroupId: "g1", reviewWorkGroupId: "wg1" },
    ownerUnit: "",
    groups,
    units: [],
  });
  assert(bound.reviewGroupId === "g1" && bound.source === "文件綁定", "文件有綁定時應優先於自動帶入");
  const mismatch = lib.resolveResponsibleGroupForDoc({
    settings: {
      responsibleGroups: {
        "照護標準": { reviewGroupId: "g1", reviewWorkGroupId: "wg2" },
      },
    },
    category: "照護標準",
    subCategory: "",
    docGroup: { reviewGroupId: "", reviewWorkGroupId: "" },
    ownerUnit: "",
    groups,
    units: [],
  });
  assert(
    mismatch.reviewGroupId === "g1" && mismatch.reviewWorkGroupId === "",
    "工作小組父組與品管組不一致時應退回工作小組、只留品管組",
  );
  assert(
    lib.responsibleGroupSummary(null, groups) === "依文件自動帶入",
    "未設負責組別時方塊摘要應顯示依文件自動帶入",
  );
  assert(
    lib.responsibleGroupSummary({ reviewGroupId: "g1", reviewWorkGroupId: "wg1" }, groups) === "負責：腫瘤品管組／腫瘤小組",
    "有設定時方塊摘要應顯示負責組別名稱",
  );
});

check("預設模板 v2 五關（審查員→督導→執行幹事→召集人→副主任）；v1 仍為六關", () => {
  assert(lib.DEFAULT_APPROVAL_TEMPLATE_STEPS.length === 5, "v2 預設模板應為五關");
  assert(
    lib.DEFAULT_APPROVAL_TEMPLATE_STEPS.map((s) => s.role).join("、") ===
      "審查員、督導、執行幹事、品管組召集人、副主任",
    "v2 五關順序應為審查員→督導→執行幹事→召集人→副主任",
  );
  assert(lib.DEFAULT_APPROVAL_TEMPLATE_STEPS.every((s) => s.role !== "組長"), "v2 模板不應含組長關");
  const v2 = lib.resolveApprovalTemplateSteps({}, "照護標準", "", "v2");
  assert(v2.length === 5, "顯式 v2 應為五關");
  // v1.89.45 起未傳 flowVersion 時預設走 v3 八關（新案走新流程）。
  const v3 = lib.resolveApprovalTemplateSteps({}, "照護標準", "");
  assert(v3.length === 8, "未傳 flowVersion 時預設應為 v3 八關");
  assert(lib.buildApprovalSteps(v2, undefined, "v2").length === 5, "v2 建案應建出五關");
  // 模型預設 fallback 為 v2 五關；v1 只在傳入舊六關模板時以 v1 過濾保留六關。
  assert(lib.LEGACY_APPROVAL_TEMPLATE_STEPS.length === 6, "舊六關常數應為六關");
  const v1 = lib.resolveApprovalTemplateSteps(
    { "照護標準": lib.cloneTemplateSteps(lib.LEGACY_APPROVAL_TEMPLATE_STEPS) },
    "照護標準",
    "",
    "v1",
  );
  assert(v1.length === 6, "v1 模板應仍為六關");
  assert(
    v1.map((s) => s.role).join("、") ===
      "審查員、督導、組長、執行幹事、品管組召集人、副主任",
    "v1 六關順序應含組長關",
  );
});

check("建案 v2：狀態初值待完成內容、flowVersion v2；廢止只有行政三關", () => {
  const review = makeCase("審閱");
  assert(review.status === "待完成內容", "v2 建案狀態初值應為待完成內容");
  assert(review.flowVersion === "v2", "v2 建案 flowVersion 應為 v2");
  assert(review.approvalSteps.length === 5, "v2 審閱案應有五關");
  assert(
    lib.OPEN_REVIEW_CASE_STATUSES.includes("待完成內容") &&
      lib.OPEN_REVIEW_CASE_STATUSES.includes("待組長分派"),
    "進行中狀態應含待完成內容與待組長分派",
  );
  const abolish = makeCase("廢止", {}, { abolishReason: "內容過時" });
  assert(abolish.approvalSteps.length === 3, "v2 廢止案應只有行政三關");
  assert(
    abolish.approvalSteps.map((s) => s.role).join("、") === "執行幹事、品管組召集人、副主任",
    "v2 廢止三關應為執行幹事→召集人→副主任",
  );
  assert(
    abolish.approvalSteps.every((s) => s.phase === "行政審查"),
    "v2 廢止案不應含專業段關卡",
  );
  const v1 = lib.buildReviewCaseForDoc(makeDoc(), "審閱", input, lib.cloneTemplateSteps(lib.LEGACY_APPROVAL_TEMPLATE_STEPS), scope, actor, [], { flowVersion: "v1" });
  assert(v1.ok && v1.reviewCase.status === "待指派" && v1.reviewCase.flowVersion === "v1", "v1 建案應仍為待指派");
});

check("制定：只限初版草稿；建案不改文件本身綁定（options.responsibleGroup 只寫案件）", () => {
  const draft = lib.buildReviewCaseForDoc(
    makeDoc({ status: "草稿", revisionOfVersion: "" }),
    "制定",
    { ...input, submitNote: "初版制定" },
    v2Steps(),
    scope,
    actor,
    [],
  );
  assert(draft.ok && draft.reviewCase.kind === "制定", "初版草稿應可提出制定");
  assert(draft.reviewCase.status === "待完成內容", "制定案亦為待完成內容暫存");
  assert(draft.doc.status === "送審中", "制定建案文件應改送審中");
  const notDraft = lib.buildReviewCaseForDoc(makeDoc({ status: "正式" }), "制定", input, v2Steps(), scope, actor, []);
  assert(!notDraft.ok, "正式文件不可提出制定");
  const revisedDraft = lib.buildReviewCaseForDoc(
    makeDoc({ status: "草稿", revisionOfVersion: "v1.0" }),
    "制定",
    input,
    v2Steps(),
    scope,
    actor,
    [],
  );
  assert(!revisedDraft.ok, "已發起修訂的草稿不可再發起制定");
  const overridden = lib.buildReviewCaseForDoc(
    makeDoc(),
    "審閱",
    input,
    v2Steps(),
    scope,
    actor,
    [],
    { responsibleGroup: { reviewGroupId: "g2", reviewWorkGroupId: "wg2" } },
  );
  assert(
    overridden.reviewCase.reviewGroupId === "g2" && overridden.reviewCase.reviewWorkGroupId === "wg2",
    "本次建案改選的負責組別應寫入案件",
  );
  assert(
    overridden.doc.reviewGroupId === "g1" && overridden.doc.reviewWorkGroupId === "wg1",
    "本次建案改選不應回寫文件本身綁定",
  );
});

check("送組長判定：廢止只看廢止理由；非廢止適用內容關 100% 才算完成；衛教民眾簽名計入", () => {
  const abolishOk = makeCase("廢止", {}, { abolishReason: "內容過時" });
  const emptyReady = readiness({ ...abolishOk, abolishReason: "" });
  assert(!emptyReady.ready && emptyReady.reasons.includes("請填寫廢止理由"), "廢止理由未填時應未完成");
  assert(readiness(abolishOk).ready, "廢止理由有填即算完成");
  const incomplete = makeCase("審閱");
  const incompleteReady = readiness(incomplete);
  assert(!incompleteReady.ready, "確認事項未勾選時應未完成");
  assert(
    incompleteReady.reasons.some((reason) => reason.includes("確認事項")),
    "未完成原因應列出確認事項",
  );
  const complete = completeReviewCase();
  const completeReady = readiness(complete);
  assert(completeReady.ready && completeReady.reasons.length === 0, "內容關全數完成時應算完成");
  const eduCase = makeCase("審閱", { category: "衛教教材", subCategory: "書面" });
  const eduTemplate = lib.resolveReviewFormTemplate("衛教教材");
  const eduFields = lib.resolveWizardCheckItems(eduTemplate, lib.defaultReviewFormFields());
  const eduReady = lib.isReviewFormReadyForLeader(
    {
      ...eduCase,
      formChecklist: eduFields.map((field) => ({ id: field.id, checked: true, notApplicable: false })),
    },
    { template: eduTemplate, fields: eduFields, subCategory: "書面" },
  );
  assert(!eduReady.ready, "衛教教材民眾簽名未完成時應未完成");
  assert(
    eduReady.reasons.some((reason) => reason.includes("民眾簽名")),
    "衛教未完成原因應列出民眾簽名",
  );
  const eduDone = lib.isReviewFormReadyForLeader(
    {
      ...eduCase,
      formChecklist: eduFields.map((field) => ({ id: field.id, checked: true, notApplicable: false })),
      publicSignature: {
        readerName: "民眾",
        readDate: "2026-12-06",
        contentUnderstood: true,
        wordingUnderstood: true,
        signerName: "民眾",
        method: "打字",
        signedAt: "2026-12-06",
      },
    },
    { template: eduTemplate, fields: eduFields, subCategory: "書面" },
  );
  assert(eduDone.ready, "衛教三項（申請／確認／民眾簽名）全完成時應算完成");
});

check("submitCaseToLeader：未完成／非提出人／v1 皆擋下；完成放行改待組長分派", () => {
  const incomplete = makeCase("審閱");
  const blocked = lib.submitCaseToLeader(incomplete, actor, readiness(incomplete));
  assert(!blocked.ok, "內容未完成時送組長應擋下");
  const complete = completeReviewCase();
  const byOther = lib.submitCaseToLeader(complete, { id: "8888", name: "他人" }, readiness(complete));
  assert(!byOther.ok, "非提出人且非管理員送組長應擋下");
  const byAdmin = lib.submitCaseToLeader(complete, { id: "8888", name: "管理員", isAdmin: true }, readiness(complete));
  assert(byAdmin.ok && byAdmin.reviewCase.status === "待組長分派", "管理員可代提出人送組長");
  const sent = lib.submitCaseToLeader(complete, actor, readiness(complete));
  assert(sent.ok && sent.reviewCase.status === "待組長分派", "完成時送組長應改待組長分派");
  assert(
    sent.reviewCase.history.some((h) => h.action.includes("送組長")),
    "送組長應留歷史",
  );
  const again = lib.submitCaseToLeader(sent.reviewCase, actor, readiness(sent.reviewCase));
  assert(!again.ok, "已送組長的案件不可重複送組長");
  const v1 = lib.buildReviewCaseForDoc(makeDoc(), "審閱", input, lib.cloneTemplateSteps(lib.LEGACY_APPROVAL_TEMPLATE_STEPS), scope, actor, [], { flowVersion: "v1" });
  const v1Send = lib.submitCaseToLeader(v1.reviewCase, actor);
  assert(!v1Send.ok, "v1 案件不走送組長");
});

check("assignCaseReviewer：v2 只在待組長分派可指派；v2 廢止擋下", () => {
  const pending = makeCase("審閱");
  const sent = lib.submitCaseToLeader(completeReviewCase(), actor, readiness(completeReviewCase()));
  assert(sent.ok && sent.reviewCase, "前置：送組長應成功");
  const assigned = lib.assignCaseReviewer(sent.reviewCase, leader, member, users);
  assert(assigned.ok && assigned.reviewCase.status === "審核中", "待組長分派時組長指派組員應進審核中");
  assert(
    assigned.reviewCase.approvalSteps.find((s) => s.role === "審查員")?.assigneeId === "2001",
    "指派後審查員關應寫入具名指派",
  );
  const tooEarly = lib.assignCaseReviewer(pending, leader, member, users);
  assert(!tooEarly.ok, "待完成內容時不可指派（須先送組長）");
  const abolish = makeCase("廢止", {}, { abolishReason: "內容過時" });
  const abolishSent = lib.submitCaseToLeader(abolish, actor, readiness(abolish));
  assert(abolishSent.ok && abolishSent.reviewCase, "前置：廢止送組長應成功");
  const abolishAssign = lib.assignCaseReviewer(abolishSent.reviewCase, leader, member, users);
  assert(!abolishAssign.ok, "v2 廢止案不需分派組員，應擋下指派");
});

check("startAbolishAdminReview：v2 廢止組長直接送行政審查，狀態改審核中", () => {
  const abolish = makeCase("廢止", {}, { abolishReason: "內容過時" });
  const sent = lib.submitCaseToLeader(abolish, actor, readiness(abolish));
  assert(sent.ok && sent.reviewCase, "前置：廢止送組長應成功");
  const byOther = lib.startAbolishAdminReview(sent.reviewCase, { id: "8888", name: "他人" });
  assert(!byOther.ok, "非組長且非管理員不可送行政審查");
  const done = lib.startAbolishAdminReview(sent.reviewCase, leader);
  assert(done.ok && done.reviewCase.status === "審核中", "組長送行政審查應改審核中");
  assert(
    done.reviewCase.history.some((h) => h.action.includes("行政審查")),
    "送行政審查應留歷史",
  );
  const notAbolish = lib.submitCaseToLeader(completeReviewCase(), actor, readiness(completeReviewCase()));
  const wrongKind = lib.startAbolishAdminReview(notAbolish.reviewCase, leader);
  assert(!wrongKind.ok, "非廢止案不可直接送行政審查");
  const v1 = lib.buildReviewCaseForDoc(makeDoc(), "廢止", { ...input, abolishReason: "內容過時" }, lib.cloneTemplateSteps(lib.LEGACY_APPROVAL_TEMPLATE_STEPS), scope, actor, [], { flowVersion: "v1" });
  const v1Send = lib.startAbolishAdminReview(v1.reviewCase, leader);
  assert(!v1Send.ok, "v1 廢止案不適用直接送行政審查");
});

check("制定生效：buildCreateEffect／applyCreateEffectToDoc 初版列正式、版號不變", () => {
  const draft = makeDoc({ status: "草稿", revisionOfVersion: "", version: "v1.0" });
  const built = lib.buildReviewCaseForDoc(draft, "制定", input, v2Steps(), scope, actor, []);
  assert(built.ok && built.reviewCase, "前置：制定建案應成功");
  const effect = lib.buildCreateEffect(built.reviewCase, "2026-12-06");
  assert(effect.type === "create", "制定核准 effect 應為 create");
  assert(effect.approvedAt === "2026-12-06", "制定核准日應為傳入日期");
  const next = lib.applyCreateEffectToDoc(draft, effect, actor);
  assert(next.status === "正式", "制定核准後文件應列正式");
  assert(next.version === "v1.0", "制定核准不應升版（版號不變）");
  assert(next.revisionOfVersion === "", "制定核准後 revisionOfVersion 應清空");
  assert(next.announceDate === "2026-12-06", "制定日期應為核准日");
  assert(
    next.history.some((h) => h.action.includes("制定核准")),
    "制定核准應記歷史",
  );
});

check("舊案相容：normalizeReviewCase 保留 flowVersion／新狀態", () => {
  const old = lib.normalizeReviewCase("rc-old", {
    kind: "審閱",
    status: "待指派",
    targetKind: "文件",
    targetId: "doc-1",
    approvalSteps: [],
  });
  assert(old.flowVersion === "v1", "無 flowVersion 的舊案應補 v1");
  const v2 = lib.normalizeReviewCase("rc-v2", {
    kind: "審閱",
    status: "待完成內容",
    flowVersion: "v2",
    targetKind: "文件",
    targetId: "doc-1",
    approvalSteps: [],
  });
  assert(v2.flowVersion === "v2" && v2.status === "待完成內容", "v2 案應保留 flowVersion 與待完成內容狀態");
  const pending = lib.normalizeReviewCase("rc-pending", {
    kind: "廢止",
    status: "待組長分派",
    flowVersion: "v2",
    targetKind: "文件",
    targetId: "doc-1",
    approvalSteps: [],
  });
  assert(pending.status === "待組長分派", "v2 案應保留待組長分派狀態");
});

check("接線（靜態）：三檔含 v2 入口與按鈕文字", () => {
  const settings = readFileSync(resolve(ROOT, "src/features/SubCategoryFlowSettings.tsx"), "utf8");
  assert(settings.includes("負責品管組／工作小組"), "子類編輯器應有負責品管組／工作小組區塊");
  assert(settings.includes("settings.responsibleGroups"), "子類編輯器儲存應寫入 settings.responsibleGroups");
  assert(settings.includes("依文件自動帶入"), "方塊摘要未設時應顯示依文件自動帶入");
  // v1.89.47（Q4 B）：舊子類流程編輯器已移除，「恢復預設五關」亦隨之移除
  // （新案流程一律走 v3 預設八關，不再提供子類流程模板編輯）。
  assert(!settings.includes("恢復預設五關"), "舊子類編輯器已移除，不應再有恢復預設五關");
  const docsPage = readFileSync(resolve(ROOT, "src/features/DocumentsPage.tsx"), "utf8");
  assert(docsPage.includes("提出制定"), "文件清單操作選單應有提出制定");
  // v1.89.62：內頁審核流程區塊與提案視窗負責組／小組顯示皆移除——
  // modal 不再有負責組別改選／來源顯示，內頁不再有「提出制定審查表」鈕
  //（草稿改走清單操作選單「提出制定」）；解析與建案邏輯不變。
  assert(!docsPage.includes("本次建案負責品管組"), "v1.89.62 起提案 modal 不應再有負責品管組改選");
  assert(!docsPage.includes("reviewFormGroupSource"), "v1.89.62 起提案 modal 不應再顯示負責組別來源");
  assert(!docsPage.includes(">提出制定審查表</button>"), "v1.89.62 起內頁不應再有提出制定審查表按鈕");
  // v1.89.50：設定改為獨立設定頁；子類流程設定器未傳 groups 時自行讀取
  // groups 集合（見 SubCategoryFlowSettings 內部載入），負責組別下拉仍可用。
  assert(settings.includes('loadRefCollection("groups")'), "子類流程設定器未傳 groups 時應自行讀取 groups 集合");
  const stepsEditor = readFileSync(resolve(ROOT, "src/features/ApprovalStepsEditor.tsx"), "utf8");
  assert(stepsEditor.includes("恢復預設八關"), "送審關卡編輯器應為 v3 八關口徑");
  assert(!docsPage.includes("submitForReview("), "制定送審不應再走舊 submitForReview 直審");
  const myReview = readFileSync(resolve(ROOT, "src/features/MyReviewPage.tsx"), "utf8");
  assert(myReview.includes("送組長"), "待我審核頁應有送組長鈕");
  assert(myReview.includes("待組長分派"), "待我審核頁應顯示待組長分派狀態");
  assert(myReview.includes("送行政審查"), "廢止案組長區應有送行政審查鈕");
  assert(myReview.includes("startAbolishAdminReview"), "廢止送行政審查應呼叫模型 startAbolishAdminReview");
  assert(myReview.includes("isReviewFormReadyForLeader"), "送組長判定應呼叫 isReviewFormReadyForLeader");
  assert(myReview.includes("submitCaseToLeader"), "送組長應呼叫模型 submitCaseToLeader");
  assert(myReview.includes("applyCreateEffectToDoc"), "核准生效應有制定 create 分支");
  assert(myReview.includes("制定核准生效"), "制定核准生效應有回傳文字");
  assert(myReview.includes("負責組別"), "案件列與 wizard 應顯示負責組別");
});

console.log(`\nPASS ${pass} checks`);
