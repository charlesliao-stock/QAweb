/**
 * 審查流程改版 v2 斷言測試（2026-12-06，Q1–Q4 定案；檔名先用 v1.89.40，推版時再改版號）：
 * 注意：v1.89.45 起新案預設走 v3，此檔釘住 v2 行為，一律顯式傳 flowVersion "v2"。
 * 計畫檔 review_flow_responsible_group_plan.md §二–§四。
 *
 * 1. 子類負責組別：normalize 解析、子類→類別→預設→文件綁定→自動帶入→留空的 fallback 鏈。
 * 2. v2 預設五關（審查員→督導→執行幹事→召集人→副主任），組長複審關移除；舊模板含組長關者新案不再建出；
 *    v1 相容路徑（flowVersion "v1"＋舊六關）仍可建出舊案。
 * 3. 建案：v2 狀態初值「待完成內容」、flowVersion 快照；廢止案 v2 只有行政三關；制定走審查表案。
 * 4. 送組長閘門（Q1）：適用內容關 100% 才可送；非衛教民眾簽名不計入；廢止案只看廢止理由。
 * 5. 狀態機 v2：待完成內容→送組長→待組長分派→分派組員→審核中→核准生效／退回；
 *    v1 維持待指派→審核中；廢止案組長收案直送行政審查。
 * 6. 決定閘門：行政段須等專業段全過；v2 廢止案無專業段時行政關可直接審；
 *    D10 下一關承接人檢查沿用新順序（審查員核准查督導、督導核准查執行幹事）。
 * 7. 制定生效：effect type "create"、不升版、applyCreateEffectToDoc 列正式＋制定日期。
 * 8. 舊案相容：normalize 缺 flowVersion 視為 v1；舊案狀態與關卡快照不被改寫。
 */
import { createRequire } from "node:module";
import { writeFileSync, readdirSync } from "node:fs";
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
  "/tmp/review-flow-v2-test.ts",
  `export { DEFAULT_APPROVAL_TEMPLATE_STEPS, LEGACY_APPROVAL_TEMPLATE_STEPS, APPROVAL_TEMPLATE_STEP_KEYS, LEGACY_APPROVAL_TEMPLATE_STEP_KEYS, cloneTemplateSteps, buildApprovalSteps, resolveApprovalTemplateSteps, validateTemplateSteps, validateSubCategoryFlowSteps, normalizeDocumentApprovalSettings, normalizeResponsibleGroups, resolveResponsibleGroup, emptyGuidelineDoc, templateKeyFor } from "${ROOT}/src/lib/documents";\n` +
    `export { buildReviewCase, buildReviewCaseForDoc, buildReviewCaseForIndicator, assignCaseReviewer, submitCaseToLeader, startAbolishAdminReview, canDecideCaseStep, decideCaseStep, docStatusAfterCaseReturn, isCasePendingFor, openReviewCaseForTarget, normalizeReviewCase, buildCreateEffect, applyCreateEffectToDoc, OPEN_REVIEW_CASE_STATUSES, REVIEW_CASE_STATUSES } from "${ROOT}/src/lib/reviewCases";\n` +
    `export { buildApprovalScope, resolveStepAssigneeDefaults, fallbackResponsibleGroup, autoReviewGroupForDoc } from "${ROOT}/src/lib/orgStructure";\n` +
    `export { resolveReviewFormTemplate, resolveWizardCheckItems, computeWizardProgress, isReviewFormReadyForLeader } from "${ROOT}/src/lib/reviewFormWizard";\n`,
);
await build({
  entryPoints: ["/tmp/review-flow-v2-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/review-flow-v2-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/review-flow-v2-test.cjs")("/tmp/review-flow-v2-test.cjs");

const actor = { id: "9999", name: "提出人" };
const users = [
  { staffId: "1001", name: "陳召集", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward", roles: ["品管組召集人"] }] },
  { staffId: "1002", name: "王督導", unitCode: "9A", title: "督導", memberships: [] },
  { staffId: "1003", name: "李副主任", unitCode: "9A", title: "副主任", memberships: [] },
  { staffId: "1004", name: "張組長", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward-w1", roles: ["品管組組長"] }] },
  { staffId: "1005", name: "林幹事", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward", roles: ["品管組執行幹事"] }] },
  { staffId: "1006", name: "趙組員", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward-w1", roles: ["品管組審查員"] }] },
  { staffId: "1007", name: "錢組員", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward-w1", roles: ["品管組審查員"] }] },
];
const groups = [
  { id: "g-ward", name: "照護標準" },
  { id: "g-ward-w1", name: "第一小組", parentGroupId: "g-ward" },
];
const units = [{ code: "9B", name: "9B 病房", groupId: "g-ward" }];
const scopeOf = (doc) => lib.buildApprovalScope(doc, users);
const actorOf = (id, over = {}) => ({ id, name: id, roles: over.roles ?? [], title: over.title ?? "", isAdmin: over.isAdmin ?? false });

function makeDoc(over = {}) {
  const base = lib.emptyGuidelineDoc();
  return {
    ...base,
    id: over.id ?? "gd-test",
    code: over.code ?? "TEST-001",
    name: over.name ?? "測試文件",
    category: over.category ?? "照護標準",
    subCategory: over.subCategory ?? "專科",
    ownerUnit: "9B",
    ownerId: "9998",
    ownerName: "負責人",
    version: "v1.0",
    status: over.status ?? "正式",
    ...(over.revisionOfVersion !== undefined ? { revisionOfVersion: over.revisionOfVersion } : {}),
    reviewGroupId: over.reviewGroupId !== undefined ? over.reviewGroupId : "g-ward",
    reviewWorkGroupId: over.reviewWorkGroupId !== undefined ? over.reviewWorkGroupId : "g-ward-w1",
  };
}

function makeCase(kind = "修訂", docOver = {}, options = {}) {
  const doc = makeDoc(docOver);
  const scope = scopeOf(doc);
  const result = lib.buildReviewCaseForDoc(
    doc,
    kind,
    {
      revisionContent: kind === "修訂" ? "修訂內容與理由" : "",
      abolishReason: kind === "廢止" ? "廢止理由" : "",
      submitNote: kind === "審閱" ? "審閱說明" : "",
      impactScope: "全院",
      alternativeDoc: "",
      revisionDiff: [],
    },
    lib.cloneTemplateSteps(),
    { leaderIds: scope.leaderIds, leaderNames: ["張組長"], convenerIds: scope.convenerIds },
    actor,
    [],
    { flowVersion: "v2", ...options },
  );
  assert(result.ok, `建案應成功（${kind}）：${result.reason}`);
  return { doc: result.doc, reviewCase: result.reviewCase };
}

/** 填滿 wizard 內容關：確認事項全勾選（非衛教類無民眾簽名關）。 */
function fillContent(reviewCase, category = "照護標準") {
  const template = lib.resolveReviewFormTemplate(category);
  const fields = lib.resolveWizardCheckItems(template, reviewCase.reviewFormFields);
  const formChecklist = fields.map((item) => ({ id: item.id, checked: true, notApplicable: false }));
  return { ...reviewCase, formChecklist };
}

function toLeaderReady(reviewCase, category = "照護標準") {
  const filled = fillContent(reviewCase, category);
  const template = lib.resolveReviewFormTemplate(category);
  const fields = lib.resolveWizardCheckItems(template, filled.reviewFormFields);
  const readiness = lib.isReviewFormReadyForLeader(filled, { template, fields, subCategory: "專科" });
  assert(readiness.ready, `送組長前內容應已完成：${readiness.reasons.join("；")}`);
  const sent = lib.submitCaseToLeader(filled, actor, readiness);
  assert(sent.ok, `送組長應成功：${sent.reason}`);
  return sent.reviewCase;
}

function assignV2(reviewCase) {
  const assigned = lib.assignCaseReviewer(
    reviewCase,
    { id: "1004", name: "張組長" },
    { id: "1006", name: "趙組員" },
    users,
  );
  assert(assigned.ok, `組長分派應成功：${assigned.reason}`);
  return assigned.reviewCase;
}

/* ---------------- 1. 子類負責組別 ---------------- */

check("負責組別 normalize：只認 reviewGroupId 非空的項目、去空白", () => {
  const normalized = lib.normalizeDocumentApprovalSettings({
    responsibleGroups: {
      "照護標準／專科": { reviewGroupId: " g-a ", reviewWorkGroupId: " g-a-w1 " },
      "護理技術": { reviewGroupId: "  ", reviewWorkGroupId: "g-b-w1" },
      "衛教教材": { reviewGroupId: "g-c", reviewWorkGroupId: "" },
    },
  });
  assert(eq(normalized.responsibleGroups["照護標準／專科"], { reviewGroupId: "g-a", reviewWorkGroupId: "g-a-w1" }), "子類設定應保留並去空白");
  assert(!normalized.responsibleGroups["護理技術"], "品管組為空的項目應視為未設定、捨棄");
  assert(eq(normalized.responsibleGroups["衛教教材"], { reviewGroupId: "g-c", reviewWorkGroupId: "" }), "工作小組可空");
  assert(eq(lib.normalizeDocumentApprovalSettings({}).responsibleGroups, {}), "舊設定檔無此欄位時視為全部未設");
});

check("負責組別解析鏈：子類＞類別＞預設＞文件綁定＞未設定", () => {
  const settings = {
    responsibleGroups: {
      "照護標準／專科": { reviewGroupId: "g-sub", reviewWorkGroupId: "g-sub-w1" },
      "護理技術": { reviewGroupId: "g-cat", reviewWorkGroupId: "" },
      "預設": { reviewGroupId: "g-def", reviewWorkGroupId: "" },
    },
  };
  const docGroup = { reviewGroupId: "g-doc", reviewWorkGroupId: "g-doc-w1" };
  const sub = lib.resolveResponsibleGroup(settings, "照護標準／專科", docGroup);
  assert(sub.reviewGroupId === "g-sub" && sub.reviewWorkGroupId === "g-sub-w1" && sub.source === "子類設定", "子類設定應優先");
  const cat = lib.resolveResponsibleGroup(settings, "護理技術", docGroup);
  assert(cat.reviewGroupId === "g-cat" && cat.source === "子類設定", "無子類時類別設定次之（Q4：無子類不直接走文件綁定，須先看類別設定）");
  const def = lib.resolveResponsibleGroup(settings, "作業指導書", docGroup);
  assert(def.reviewGroupId === "g-def" && def.source === "子類設定", "皆無時預設設定再之");
  const doc = lib.resolveResponsibleGroup({ responsibleGroups: {} }, "照護標準／專科", docGroup);
  assert(doc.reviewGroupId === "g-doc" && doc.reviewWorkGroupId === "g-doc-w1" && doc.source === "文件綁定", "設定皆無時走文件本身綁定");
  const blank = lib.resolveResponsibleGroup({ responsibleGroups: {} }, "照護標準／專科", { reviewGroupId: "", reviewWorkGroupId: "" });
  assert(blank.reviewGroupId === "" && blank.source === "未設定", "皆無時留空不擋");
});

check("負責組別後半鏈：文件綁定＞自動帶入＞留空", () => {
  const doc = lib.fallbackResponsibleGroup({ reviewGroupId: "g-doc", reviewWorkGroupId: "" }, { reviewGroupId: "g-auto", reviewWorkGroupId: "" });
  assert(doc.reviewGroupId === "g-doc" && doc.source === "文件綁定", "文件有綁定時優先於自動帶入");
  const auto = lib.fallbackResponsibleGroup({ reviewGroupId: "", reviewWorkGroupId: "" }, { reviewGroupId: "g-auto", reviewWorkGroupId: "" });
  assert(auto.reviewGroupId === "g-auto" && auto.source === "自動帶入", "文件未綁定時用自動帶入");
  const blank = lib.fallbackResponsibleGroup({ reviewGroupId: "", reviewWorkGroupId: "" }, { reviewGroupId: "", reviewWorkGroupId: "" });
  assert(blank.reviewGroupId === "" && blank.source === "未設定", "皆無時留空");
  const autoDoc = lib.autoReviewGroupForDoc("照護標準", "9B", groups, units);
  assert(autoDoc.reviewGroupId === "g-ward", "自動帶入：類別同名品管組優先");
  const autoUnit = lib.autoReviewGroupForDoc("未知類別", "9B", groups, units);
  assert(autoUnit.reviewGroupId === "g-ward", "自動帶入：無同名組時退回擬定單位所屬品管組");
});

/* ---------------- 2. v2 模板 ---------------- */

check("v2 預設五關：審查員→督導→執行幹事→召集人→副主任，無組長複審關", () => {
  assert(lib.DEFAULT_APPROVAL_TEMPLATE_STEPS.length === 5, "v2 預設應為五關");
  assert(
    eq(lib.DEFAULT_APPROVAL_TEMPLATE_STEPS.map((s) => `${s.phase}／${s.role}`), [
      "專業審查／審查員", "專業審查／督導",
      "行政審查／執行幹事", "行政審查／品管組召集人", "行政審查／副主任",
    ]),
    "v2 五關順序不符",
  );
  assert(!lib.APPROVAL_TEMPLATE_STEP_KEYS.some((k) => k.includes("組長")), "v2 白名單不應含組長關");
  assert(lib.LEGACY_APPROVAL_TEMPLATE_STEPS.length === 6, "v1 舊六關仍保留供相容路徑使用");
});

check("舊模板含組長關者新案不再建出：normalize 與 v2 解析皆濾掉組長關", () => {
  const normalized = lib.normalizeDocumentApprovalSettings({
    templates: { "照護標準": lib.cloneTemplateSteps(lib.LEGACY_APPROVAL_TEMPLATE_STEPS) },
  });
  assert(normalized.templates["照護標準"].length === 6, "normalize 保留原始模板列（過濾發生在解析／建案時）");
  const resolved = lib.resolveApprovalTemplateSteps(normalized.templates, "照護標準", "", "v2");
  assert(resolved.length === 5 && !resolved.some((s) => s.role === "組長"), "v2 解析應濾掉組長關");
  const resolvedV1 = lib.resolveApprovalTemplateSteps(normalized.templates, "照護標準", "", "v1");
  assert(resolvedV1.length === 6, "v1 相容解析應保留組長關");
  const builtV1 = lib.buildApprovalSteps(lib.cloneTemplateSteps(lib.LEGACY_APPROVAL_TEMPLATE_STEPS), undefined, "v1");
  assert(builtV1.length === 6 && builtV1[2].role === "組長", "v1 建案應建出組長關");
});

check("模板檢核：專業、行政各至少一關；審查員關由子類儲存檢核另擋", () => {
  assert(lib.validateTemplateSteps(lib.cloneTemplateSteps(), "v2").ok, "v2 預設五關應通過檢核");
  const noProfessional = lib.cloneTemplateSteps().map((s) => ({ ...s, enabled: s.phase === "行政審查" }));
  assert(!lib.validateTemplateSteps(noProfessional, "v2").ok, "專業全關應擋下");
  const noAdmin = lib.cloneTemplateSteps().map((s) => ({ ...s, enabled: s.phase === "專業審查" }));
  assert(!lib.validateTemplateSteps(noAdmin, "v2").ok, "行政全關應擋下");
  const noReviewer = lib.cloneTemplateSteps().map((s) => ({ ...s, enabled: s.role !== "審查員" }));
  assert(!lib.validateSubCategoryFlowSteps(noReviewer, { flowVersion: "v2" }).ok, "子類流程儲存檢核應擋下審查員關關閉");
  assert(lib.validateSubCategoryFlowSteps(lib.cloneTemplateSteps(), { flowVersion: "v2" }).ok, "v2 預設五關應通過子類流程檢核");
});

/* ---------------- 3. 建案 v2／v1 ---------------- */

check("建案 v2：狀態待完成內容、flowVersion v2、五關快照", () => {
  const { reviewCase } = makeCase("修訂");
  assert(reviewCase.status === "待完成內容", `v2 新案狀態應為待完成內容，實為 ${reviewCase.status}`);
  assert(reviewCase.flowVersion === "v2", "v2 新案應快照 flowVersion v2");
  assert(reviewCase.approvalSteps.length === 5, "v2 修訂案應為五關");
  assert(
    eq(reviewCase.approvalSteps.map((s) => s.role), ["審查員", "督導", "執行幹事", "品管組召集人", "副主任"]),
    "v2 五關順序不符",
  );
  assert(reviewCase.reviewGroupId === "g-ward" && reviewCase.reviewWorkGroupId === "g-ward-w1", "未傳負責組別時用文件本身綁定");
});

check("建案 v2 負責組別：options.responsibleGroup 優先於文件綁定", () => {
  const { reviewCase } = makeCase("修訂", {}, { responsibleGroup: { reviewGroupId: "g-sub", reviewWorkGroupId: "g-sub-w1" } });
  assert(reviewCase.reviewGroupId === "g-sub" && reviewCase.reviewWorkGroupId === "g-sub-w1", "子類設定解析值應寫入案件");
});

check("建案 v2 廢止案：只有行政三關", () => {
  const { reviewCase } = makeCase("廢止");
  assert(reviewCase.approvalSteps.length === 3, `v2 廢止案應為三關，實為 ${reviewCase.approvalSteps.length} 關`);
  assert(
    eq(reviewCase.approvalSteps.map((s) => s.role), ["執行幹事", "品管組召集人", "副主任"]),
    "v2 廢止案應只有行政三關",
  );
  assert(reviewCase.approvalSteps.every((s) => s.phase === "行政審查"), "v2 廢止案不應有專業段關卡");
});

check("建案 v2 廢止案：預設承接人依原序號對齊、不錯位", () => {
  const doc = makeDoc();
  const scope = scopeOf(doc);
  const steps = lib.cloneTemplateSteps();
  const derived = lib.resolveStepAssigneeDefaults(steps, { scope, reviewGroupId: "g-ward", reviewWorkGroupId: "g-ward-w1", users });
  const result = lib.buildReviewCaseForDoc(doc, "廢止",
    { revisionContent: "", abolishReason: "廢止理由", submitNote: "", impactScope: "全院", alternativeDoc: "", revisionDiff: [] },
    steps, { leaderIds: scope.leaderIds, leaderNames: ["張組長"], convenerIds: scope.convenerIds }, actor, [],
    { stepAssigneeDefaults: derived, flowVersion: "v2" });
  assert(result.ok, `建案應成功：${result.reason}`);
  const byRole = Object.fromEntries(result.reviewCase.approvalSteps.map((s) => [s.role, s]));
  assert(byRole["執行幹事"].assigneeId === "1005", "廢止案執行幹事應對齊推導值（林幹事）");
  assert(byRole["品管組召集人"].assigneeId === "1001", "廢止案召集人應對齊推導值（陳召集）");
});

check("建案 v1 相容：傳 flowVersion v1＋舊六關時狀態待指派、六關含組長", () => {
  const doc = makeDoc();
  const scope = scopeOf(doc);
  const result = lib.buildReviewCaseForDoc(doc, "修訂",
    { revisionContent: "修訂內容與理由", abolishReason: "", submitNote: "", impactScope: "全院", alternativeDoc: "", revisionDiff: [] },
    lib.cloneTemplateSteps(lib.LEGACY_APPROVAL_TEMPLATE_STEPS),
    { leaderIds: scope.leaderIds, leaderNames: ["張組長"], convenerIds: scope.convenerIds }, actor, [],
    { flowVersion: "v1" });
  assert(result.ok, `v1 建案應成功：${result.reason}`);
  assert(result.reviewCase.status === "待指派", `v1 新案狀態應為待指派，實為 ${result.reviewCase.status}`);
  assert(result.reviewCase.flowVersion === "v1", "v1 新案應快照 flowVersion v1");
  assert(result.reviewCase.approvalSteps.length === 6, "v1 修訂案應為六關");
  assert(result.reviewCase.approvalSteps[2].role === "組長", "v1 第三關應為組長複審關");
});

check("建案 v2 制定：初版草稿走審查表案、文件改送審中", () => {
  const { doc, reviewCase } = makeCase("制定", { status: "草稿" });
  assert(reviewCase.kind === "制定", "案由應為制定");
  assert(reviewCase.status === "待完成內容" && reviewCase.flowVersion === "v2", "制定案亦為 v2 待完成內容");
  assert(reviewCase.approvalSteps.length === 5, "制定案應為五關");
  assert(doc.status === "送審中", "制定提出後文件應為送審中");
  assert(reviewCase.docStatusBefore === "草稿", "制定案應記提出前狀態為草稿");
});

check("建案 v2 制定：正式文件與已發起修訂的草稿皆擋下", () => {
  const doc = makeDoc({ status: "正式" });
  const scope = scopeOf(doc);
  const input = { revisionContent: "", abolishReason: "", submitNote: "", impactScope: "全院", alternativeDoc: "", revisionDiff: [] };
  const r1 = lib.buildReviewCaseForDoc(doc, "制定", input, lib.cloneTemplateSteps(), { leaderIds: scope.leaderIds, leaderNames: [], convenerIds: scope.convenerIds }, actor, [], { flowVersion: "v2" });
  assert(!r1.ok, "正式文件發起制定應擋下");
  const draftRevising = makeDoc({ status: "草稿", revisionOfVersion: "v1.0" });
  const r2 = lib.buildReviewCaseForDoc(draftRevising, "制定", input, lib.cloneTemplateSteps(), { leaderIds: scope.leaderIds, leaderNames: [], convenerIds: scope.convenerIds }, actor, [], { flowVersion: "v2" });
  assert(!r2.ok, "已發起修訂的草稿發起制定應擋下");
});

check("重複提案擋下：待完成內容的案件亦算進行中", () => {
  const doc = makeDoc();
  const scope = scopeOf(doc);
  const first = lib.buildReviewCaseForDoc(doc, "修訂",
    { revisionContent: "理由", abolishReason: "", submitNote: "", impactScope: "", alternativeDoc: "", revisionDiff: [] },
    lib.cloneTemplateSteps(), { leaderIds: scope.leaderIds, leaderNames: ["張組長"], convenerIds: scope.convenerIds }, actor, [], { flowVersion: "v2" });
  assert(first.ok && first.reviewCase, "第一次提案應成功");
  assert(lib.openReviewCaseForTarget("gd-test", [first.reviewCase])?.id === first.reviewCase.id, "待完成內容的案件應找得到");
  const second = lib.buildReviewCaseForDoc(first.doc, "審閱",
    { revisionContent: "", abolishReason: "", submitNote: "說明", impactScope: "", alternativeDoc: "", revisionDiff: [] },
    lib.cloneTemplateSteps(), { leaderIds: scope.leaderIds, leaderNames: ["張組長"], convenerIds: scope.convenerIds }, actor, [first.reviewCase], { flowVersion: "v2" });
  assert(!second.ok && second.reason.includes("進行中"), "已有待完成內容案件時應擋下重複提案");
});

check("指標案制定擋下（第一期只做文件制定）", () => {
  const result = lib.buildReviewCaseForIndicator(
    { id: "ind-1", code: "IND-001", name: "測試指標", version: "v1.0", status: "啟用", groupId: "g-ward", reviewWorkGroupId: "", subCategory: "結果類" },
    "制定",
    { revisionContent: "", abolishReason: "", submitNote: "", impactScope: "", alternativeDoc: "", revisionDiff: [] },
    lib.cloneTemplateSteps(), { leaderIds: ["1004"], leaderNames: ["張組長"], convenerIds: ["1001"] }, actor, [],
  );
  assert(!result.ok, "指標制定應擋下");
});

/* ---------------- 4. 送組長閘門 ---------------- */

check("送組長判定：非衛教類內容完成時可送（民眾簽名不適用不計入）", () => {
  const { reviewCase } = makeCase("修訂");
  const template = lib.resolveReviewFormTemplate("照護標準");
  const fields = lib.resolveWizardCheckItems(template, reviewCase.reviewFormFields);
  const empty = lib.isReviewFormReadyForLeader(reviewCase, { template, fields, subCategory: "專科" });
  assert(!empty.ready, "確認事項未填時應判定未完成");
  assert(empty.reasons.some((r) => r.includes("確認事項")), "未完成原因應指明確認事項");
  const filled = fillContent(reviewCase);
  const ready = lib.isReviewFormReadyForLeader(filled, { template, fields, subCategory: "專科" });
  assert(ready.ready, `內容填完應判定完成：${ready.reasons.join("；")}`);
});

check("送組長判定：衛教教材民眾簽名未完成時擋下、完成時放行", () => {
  const doc = makeDoc({ category: "衛教教材", subCategory: "書面" });
  const scope = scopeOf(doc);
  const result = lib.buildReviewCaseForDoc(doc, "修訂",
    { revisionContent: "修訂內容與理由", abolishReason: "", submitNote: "", impactScope: "全院", alternativeDoc: "", revisionDiff: [] },
    lib.cloneTemplateSteps(), { leaderIds: scope.leaderIds, leaderNames: ["張組長"], convenerIds: scope.convenerIds }, actor, [], { flowVersion: "v2" });
  assert(result.ok, `衛教建案應成功：${result.reason}`);
  const template = lib.resolveReviewFormTemplate("衛教教材");
  const fields = lib.resolveWizardCheckItems(template, result.reviewCase.reviewFormFields);
  const filled = { ...result.reviewCase, formChecklist: fields.map((item) => ({ id: item.id, checked: true, notApplicable: false })) };
  const noSig = lib.isReviewFormReadyForLeader(filled, { template, fields, subCategory: "書面" });
  assert(!noSig.ready && noSig.reasons.some((r) => r.includes("民眾簽名")), "民眾簽名未完成時應擋下");
  const signed = {
    ...filled,
    publicSignature: { readerName: "民眾", readDate: "2026-12-06", contentUnderstood: true, wordingUnderstood: true, signerName: "民眾", method: "打字", signedAt: "2026-12-06" },
  };
  const ready = lib.isReviewFormReadyForLeader(signed, { template, fields, subCategory: "書面" });
  assert(ready.ready, `民眾簽名完成應判定完成：${ready.reasons.join("；")}`);
});

check("送組長判定：廢止案只要廢止理由有填即算完成，其餘項目不用填", () => {
  const { reviewCase } = makeCase("廢止");
  const template = lib.resolveReviewFormTemplate("照護標準");
  const fields = lib.resolveWizardCheckItems(template, reviewCase.reviewFormFields);
  const ready = lib.isReviewFormReadyForLeader(reviewCase, { template, fields, subCategory: "專科" });
  assert(ready.ready, `廢止理由已填應判定完成：${ready.reasons.join("；")}`);
  const noReason = { ...reviewCase, abolishReason: "  " };
  const notReady = lib.isReviewFormReadyForLeader(noReason, { template, fields, subCategory: "專科" });
  assert(!notReady.ready && notReady.reasons.some((r) => r.includes("廢止理由")), "廢止理由未填應擋下");
});

check("送組長動作：待完成內容→待組長分派；未完成／非提出人／v1 案皆擋下", () => {
  const { reviewCase } = makeCase("修訂");
  const template = lib.resolveReviewFormTemplate("照護標準");
  const fields = lib.resolveWizardCheckItems(template, reviewCase.reviewFormFields);
  const notReady = lib.isReviewFormReadyForLeader(reviewCase, { template, fields, subCategory: "專科" });
  assert(!notReady.ready, "確認事項未填時完整判定應為未完成");
  const blocked = lib.submitCaseToLeader(reviewCase, actor, notReady);
  assert(!blocked.ok && blocked.reason.includes("尚未完成"), "內容未完成時送組長應擋下");
  const filled = fillContent(reviewCase);
  const notSubmitter = lib.submitCaseToLeader(filled, { id: "0001", name: "路人" });
  assert(!notSubmitter.ok, "非提出人送組長應擋下");
  const sent = lib.submitCaseToLeader(filled, actor);
  assert(sent.ok && sent.reviewCase.status === "待組長分派", `送組長後狀態應為待組長分派，實為 ${sent.reviewCase?.status}`);
  const again = lib.submitCaseToLeader(sent.reviewCase, actor);
  assert(!again.ok, "已送組長的案件不可重複送組長");
  const v1 = makeCase("修訂", {}, { flowVersion: "v1" }).reviewCase;
  const v1Filled = fillContent(v1);
  const v1Sent = lib.submitCaseToLeader(v1Filled, actor);
  assert(!v1Sent.ok, "v1 案件不走送組長動作");
});

/* ---------------- 5. 狀態機 v2 ---------------- */

check("指派 v2：待完成內容不可指派，待組長分派才可指派，指派後進審核中", () => {
  const { reviewCase } = makeCase("修訂");
  const early = lib.assignCaseReviewer(reviewCase, { id: "1004", name: "張組長" }, { id: "1006", name: "趙組員" }, users);
  assert(!early.ok && early.reason.includes("待組長分派"), "待完成內容時指派應擋下並提示先送組長");
  const sent = toLeaderReady(reviewCase);
  assert(sent.status === "待組長分派", "送組長後應為待組長分派");
  const notLeader = lib.assignCaseReviewer(sent, { id: "1006", name: "趙組員" }, { id: "1007", name: "錢組員" }, users);
  assert(!notLeader.ok && notLeader.reason.includes("組長"), "非組長指派應擋下");
  const assigned = assignV2(sent);
  assert(assigned.status === "審核中", "分派後應進審核中");
  assert(assigned.approvalSteps[0].assigneeId === "1006", "審查員關應寫入被指派者");
});

check("廢止案 v2：不需分派組員，組長收案直送行政審查", () => {
  const { reviewCase } = makeCase("廢止");
  const sent = toLeaderReady(reviewCase);
  const assign = lib.assignCaseReviewer(sent, { id: "1004", name: "張組長" }, { id: "1006", name: "趙組員" }, users);
  assert(!assign.ok && assign.reason.includes("不需分派組員"), "廢止案指派組員應擋下");
  const notLeader = lib.startAbolishAdminReview(sent, { id: "1006", name: "趙組員" });
  assert(!notLeader.ok, "非組長收案應擋下");
  const started = lib.startAbolishAdminReview(sent, { id: "1004", name: "張組長" });
  assert(started.ok && started.reviewCase.status === "審核中", "組長收案後廢止案應直接進審核中");
  assert(started.reviewCase.approvalSteps[0].role === "執行幹事", "廢止案第一關應為執行幹事");
});

check("待我審核輪到誰 v2：待組長分派只列組長，待完成內容不列入", () => {
  const { reviewCase } = makeCase("修訂");
  const scope = scopeOf(makeDoc());
  assert(!lib.isCasePendingFor(reviewCase, actorOf("1004"), scope), "待完成內容不列入待辦");
  assert(!lib.isCasePendingFor(reviewCase, actorOf("9999"), scope), "提出人自己的待完成內容不列入待辦");
  const sent = toLeaderReady(reviewCase);
  assert(lib.isCasePendingFor(sent, actorOf("1004"), scope), "待組長分派應列組長");
  assert(!lib.isCasePendingFor(sent, actorOf("1006"), scope), "待組長分派不列組員");
  assert(lib.isCasePendingFor(sent, actorOf("0001", { isAdmin: true }), scope), "待組長分派應列管理員");
});

check("v1 指派維持舊規則：待指派可指派、指派後進審核中", () => {
  const doc = makeDoc();
  const scope = scopeOf(doc);
  const result = lib.buildReviewCaseForDoc(doc, "修訂",
    { revisionContent: "修訂內容與理由", abolishReason: "", submitNote: "", impactScope: "全院", alternativeDoc: "", revisionDiff: [] },
    lib.cloneTemplateSteps(lib.LEGACY_APPROVAL_TEMPLATE_STEPS),
    { leaderIds: scope.leaderIds, leaderNames: ["張組長"], convenerIds: scope.convenerIds }, actor, [],
    { flowVersion: "v1" });
  assert(result.ok, `v1 建案應成功：${result.reason}`);
  const assigned = lib.assignCaseReviewer(result.reviewCase, { id: "1004", name: "張組長" }, { id: "1006", name: "趙組員" }, users);
  assert(assigned.ok && assigned.reviewCase.status === "審核中", "v1 待指派指派後應進審核中");
});

/* ---------------- 6. 決定閘門與全程走完 ---------------- */

check("決定閘門 v2：待完成內容／待組長分派時無人可審，訊息指明原因", () => {
  const { reviewCase } = makeCase("修訂");
  const scope = scopeOf(makeDoc());
  const g1 = lib.canDecideCaseStep(reviewCase, 0, actorOf("1006"), scope);
  assert(!g1.ok && g1.reason.includes("送組長"), "待完成內容時應提示先送組長");
  const sent = toLeaderReady(reviewCase);
  const g2 = lib.canDecideCaseStep(sent, 0, actorOf("1006"), scope);
  assert(!g2.ok && g2.reason.includes("待組長分派"), "待組長分派時應提示先指派");
});

check("決定閘門 v2：廢止案無專業段，行政關可直接審（不被兩段閘門卡死）", () => {
  const { reviewCase } = makeCase("廢止");
  const sent = toLeaderReady(reviewCase);
  const started = lib.startAbolishAdminReview(sent, { id: "1004", name: "張組長" });
  assert(started.ok, `廢止案應可進審核中：${started.reason}`);
  const scope = scopeOf(makeDoc());
  const gate = lib.canDecideCaseStep(started.reviewCase, 0, actorOf("1013", { roles: ["品管組執行幹事"] }), scope);
  assert(gate.ok, `廢止案第一關（執行幹事）應可審：${gate.reason}`);
});

check("D10 下一關承接人檢查（新順序）：審查員核准查督導、督導核准查執行幹事", () => {
  const noSupervisorUsers = users.filter((u) => u.staffId !== "1002");
  const { reviewCase } = makeCase("修訂");
  const assigned = assignV2(toLeaderReady(reviewCase));
  const scope = scopeOf(makeDoc());
  const blocked = lib.decideCaseStep(assigned, 0, actorOf("1006"), "核准", "同意", scope, undefined, noSupervisorUsers);
  assert(!blocked.ok && blocked.reason.includes("督導"), "無督導候選人時審查員核准應擋下並指明督導關");
  const okFirst = lib.decideCaseStep(assigned, 0, actorOf("1006"), "核准", "同意", scope, undefined, users);
  assert(okFirst.ok, `有督導候選人時審查員核准應通過：${okFirst.reason}`);
  // 督導核准查執行幹事：須 scope 的 officerIds 為空且 users 無幹事才算無候選人，
  // 故另建 reviewGroupId 為空的案件（scope 有工作小組但無品管組幹事名單）。
  const { reviewCase: noOfficerCase } = makeCase("修訂", { reviewGroupId: "" });
  const noOfficerAssigned = assignV2(toLeaderReady(noOfficerCase));
  const noOfficerScope = scopeOf(makeDoc({ reviewGroupId: "" }));
  assert(eq(noOfficerScope.officerIds, []), "reviewGroupId 為空時 scope 不應有幹事名單");
  const noOfficerFirst = lib.decideCaseStep(noOfficerAssigned, 0, actorOf("1006"), "核准", "同意", noOfficerScope, undefined, users);
  assert(noOfficerFirst.ok, `審查員核准應成功：${noOfficerFirst.reason}`);
  const noOfficerUsers = users.filter((u) => u.staffId !== "1005");
  const blocked2 = lib.decideCaseStep(noOfficerFirst.reviewCase, 1, actorOf("1002", { title: "督導" }), "核准", "同意", noOfficerScope, undefined, noOfficerUsers);
  assert(!blocked2.ok && blocked2.reason.includes("執行幹事"), "無執行幹事候選人時督導核准應擋下並指明執行幹事關");
  const okSecond = lib.decideCaseStep(noOfficerFirst.reviewCase, 1, actorOf("1002", { title: "督導" }), "核准", "同意", noOfficerScope, undefined, users);
  assert(okSecond.ok, `有執行幹事候選人（users 含林幹事）時督導核准應通過：${okSecond.reason}`);
});

check("v2 全程走完：修訂案五關核准→核准生效＋revision effect", () => {
  const { reviewCase } = makeCase("修訂");
  let current = assignV2(toLeaderReady(reviewCase));
  const scope = scopeOf(makeDoc());
  const first = lib.decideCaseStep(current, 0, actorOf("1006"), "核准", "同意", scope, undefined, users);
  assert(first.ok, `審查員核准應成功：${first.reason}`);
  current = first.reviewCase;
  const steps = [
    [1, actorOf("1002", { title: "督導" })],
    [2, actorOf("1013", { roles: ["品管組執行幹事"] })],
    [3, actorOf("1001")],
    [4, actorOf("1003", { title: "副主任" })],
  ];
  let effect;
  for (const [index, stepActor] of steps) {
    const decided = lib.decideCaseStep(current, index, stepActor, "核准", "同意", scope, undefined, users);
    assert(decided.ok, `第 ${index + 1} 關核准應成功：${decided.reason}`);
    current = decided.reviewCase;
    if (decided.effect) effect = decided.effect;
  }
  assert(current.status === "核准生效", `全部核准後應為核准生效，實為 ${current.status}`);
  assert(effect && effect.type === "revision" && effect.revisionOfVersion === "v1.0", "修訂案 effect 應為 revision 且帶舊版版號");
  assert(current.approvalSteps.every((s) => s.decision === "核准"), "五關皆應為核准");
});

check("v2 全程走完：廢止案三關核准→核准生效＋abolish effect", () => {
  const { reviewCase } = makeCase("廢止");
  const sent = toLeaderReady(reviewCase);
  let current = lib.startAbolishAdminReview(sent, { id: "1004", name: "張組長" }).reviewCase;
  const scope = scopeOf(makeDoc());
  const steps = [
    [0, actorOf("1013", { roles: ["品管組執行幹事"] })],
    [1, actorOf("1001")],
    [2, actorOf("1003", { title: "副主任" })],
  ];
  let effect;
  for (const [index, stepActor] of steps) {
    const decided = lib.decideCaseStep(current, index, stepActor, "核准", "同意", scope, undefined, users);
    assert(decided.ok, `廢止第 ${index + 1} 關核准應成功：${decided.reason}`);
    current = decided.reviewCase;
    if (decided.effect) effect = decided.effect;
  }
  assert(current.status === "核准生效", "廢止案全部核准後應為核准生效");
  assert(effect && effect.type === "abolish" && effect.abolishReason === "廢止理由", "廢止案 effect 應為 abolish 且帶廢止理由");
});

check("v2 全程走完：制定案五關核准→核准生效＋create effect、不升版", () => {
  const { doc, reviewCase } = makeCase("制定", { status: "草稿" });
  let current = assignV2(toLeaderReady(reviewCase));
  const scope = scopeOf(makeDoc());
  const first = lib.decideCaseStep(current, 0, actorOf("1006"), "核准", "同意", scope, undefined, users);
  assert(first.ok, `審查員核准應成功：${first.reason}`);
  current = first.reviewCase;
  const steps = [
    [1, actorOf("1002", { title: "督導" })],
    [2, actorOf("1013", { roles: ["品管組執行幹事"] })],
    [3, actorOf("1001")],
    [4, actorOf("1003", { title: "副主任" })],
  ];
  let effect;
  for (const [index, stepActor] of steps) {
    const decided = lib.decideCaseStep(current, index, stepActor, "核准", "同意", scope, undefined, users);
    assert(decided.ok, `制定第 ${index + 1} 關核准應成功：${decided.reason}`);
    current = decided.reviewCase;
    if (decided.effect) effect = decided.effect;
  }
  assert(current.status === "核准生效", "制定案全部核准後應為核准生效");
  assert(effect && effect.type === "create", "制定案 effect 應為 create");
  assert(effect.approvedAt !== "", "制定 effect 應帶核准日");
  assert(lib.docStatusAfterCaseReturn({ ...current, kind: "制定", docStatusBefore: "草稿" }) === "草稿", "制定退回後文件應恢復為草稿");
  const applied = lib.applyCreateEffectToDoc(doc, effect, actor);
  assert(applied.status === "正式", "制定生效後文件應為正式");
  assert(applied.version === "v1.0", "制定生效不升版（初版版號即目標版號）");
  assert(applied.announceDate === effect.approvedAt, "制定生效應填制定日期為核准日");
  const rebuilt = lib.buildCreateEffect(current, "2026-12-06");
  assert(rebuilt.type === "create" && rebuilt.approvedAt === "2026-12-06", "buildCreateEffect 應可獨立建出 create effect");
});

check("v2 退回：原因必填、整鏈重置、修訂退回草稿", () => {
  const { reviewCase } = makeCase("修訂");
  const scope = scopeOf(makeDoc());
  let current = assignV2(toLeaderReady(reviewCase));
  const approved = lib.decideCaseStep(current, 0, actorOf("1006"), "核准", "同意", scope, undefined, users);
  assert(approved.ok, "審查員核准應成功");
  current = approved.reviewCase;
  const noReason = lib.decideCaseStep(current, 1, actorOf("1002", { title: "督導" }), "退回", "", scope);
  assert(!noReason.ok && noReason.reason.includes("原因"), "退回未填原因應擋下");
  const returned = lib.decideCaseStep(current, 1, actorOf("1002", { title: "督導" }), "退回", "內容不完整", scope);
  assert(returned.ok && returned.reviewCase.status === "退回", "退回應成功且狀態改退回");
  assert(returned.reviewCase.approvalSteps.every((s) => s.decision === "待審核"), "退回後整鏈應重置為待審核");
  assert(lib.docStatusAfterCaseReturn(returned.reviewCase) === "草稿", "修訂退回後文件應恢復為草稿");
});

check("v1 全程走完仍照舊六關：待指派→指派→六關核准→核准生效", () => {
  const doc = makeDoc();
  const scope = scopeOf(doc);
  const result = lib.buildReviewCaseForDoc(doc, "修訂",
    { revisionContent: "修訂內容與理由", abolishReason: "", submitNote: "", impactScope: "全院", alternativeDoc: "", revisionDiff: [] },
    lib.cloneTemplateSteps(lib.LEGACY_APPROVAL_TEMPLATE_STEPS),
    { leaderIds: scope.leaderIds, leaderNames: ["張組長"], convenerIds: scope.convenerIds }, actor, [],
    { flowVersion: "v1" });
  assert(result.ok, `v1 建案應成功：${result.reason}`);
  let current = lib.assignCaseReviewer(result.reviewCase, { id: "1004", name: "張組長" }, { id: "1006", name: "趙組員" }, users).reviewCase;
  const first = lib.decideCaseStep(current, 0, actorOf("1006"), "核准", "同意", scope, undefined, users);
  assert(first.ok, `v1 審查員核准應成功：${first.reason}`);
  current = first.reviewCase;
  const steps = [
    [1, actorOf("1002", { title: "督導" })],
    [2, actorOf("1004")],
    [3, actorOf("1013", { roles: ["品管組執行幹事"] })],
    [4, actorOf("1001")],
    [5, actorOf("1003", { title: "副主任" })],
  ];
  let effect;
  for (const [index, stepActor] of steps) {
    const decided = lib.decideCaseStep(current, index, stepActor, "核准", "同意", scope, undefined, users);
    assert(decided.ok, `v1 第 ${index + 1} 關核准應成功：${decided.reason}`);
    current = decided.reviewCase;
    if (decided.effect) effect = decided.effect;
  }
  assert(current.status === "核准生效", "v1 全部核准後應為核准生效");
  assert(effect && effect.type === "revision", "v1 修訂案 effect 應為 revision");
});

/* ---------------- 7. 舊案相容 ---------------- */

check("normalize 舊案相容：缺 flowVersion 視為 v1、缺 kind 視為審閱、新狀態保留", () => {
  const old = lib.normalizeReviewCase("rc-old", {
    kind: "修訂", status: "待指派", targetId: "gd-old", approvalSteps: [],
  });
  assert(old.flowVersion === "v1", "舊案缺 flowVersion 應視為 v1");
  assert(old.kind === "修訂" && old.status === "待指派", "舊案 kind／狀態應保留");
  const v2 = lib.normalizeReviewCase("rc-new", {
    kind: "制定", status: "待組長分派", flowVersion: "v2", targetId: "gd-new", approvalSteps: [],
  });
  assert(v2.flowVersion === "v2" && v2.kind === "制定" && v2.status === "待組長分派", "v2 案件 normalize 應保留 flowVersion／制定／新狀態");
  const unknown = lib.normalizeReviewCase("rc-x", { kind: "制定", status: "未知狀態", flowVersion: "v9" });
  assert(unknown.flowVersion === "v1" && unknown.status === "待指派", "未知版本／狀態應退回 v1／待指派");
});

check("舊案關卡快照不被改寫：v1 六關舊案仍以案內快照為準", () => {
  const old = lib.normalizeReviewCase("rc-old", {
    kind: "修訂", status: "審核中", flowVersion: "v1", targetId: "gd-old",
    approvalSteps: [
      { phase: "專業審查", role: "審查員", decision: "核准" },
      { phase: "專業審查", role: "督導", decision: "待審核" },
      { phase: "行政審查", role: "組長", decision: "待審核" },
    ],
  });
  assert(old.approvalSteps.length === 3, "舊案關卡快照不應被改寫");
  assert(old.approvalSteps[2].role === "組長", "舊案組長關快照應保留");
  const scope = scopeOf(makeDoc());
  const gate = lib.canDecideCaseStep(old, 1, actorOf("1002", { title: "督導" }), scope);
  assert(gate.ok, "舊案督導關應仍可依舊順序審核");
});

console.log(`\n${pass} passed`);
