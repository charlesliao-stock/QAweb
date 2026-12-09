/**
 * 審查流程改版 v3 斷言測試（2026-12-07，Q1–Q10 定案；檔名 v1.89.45）：
 * 需求檔 goals/goal/hidden_files/review_flow_mockup_feedback_20261207.md、
 * review_form_word_summary_20261207.md。
 *
 * 1. v3 預設八關（專家→專家→督導→組員審核→組長→召集人→副主任→公告），
 *    白名單含專家／組員審核／公告；v2 白名單不變（無專家關）。
 * 2. 解析／檢核預設走 v3：空設定退回 v3 八關；v2 模板在 v3 解析下濾空後退回 v3；
 *    顯式傳 "v2" 仍得五關。子類檢核 v3：專家少於 2 關擋下、缺組員審核擋下；
 *    廢止路徑（abolishPath）跳過組員審核亦通過、缺組長擋下。
 * 3. 專家候選推導（findExpertCandidates）：v1.89.72 Q5 B 起主治醫師／部定教職
 *    不認職稱（以識別證搜尋為準），N4 只認進階層級欄位；停用排除。
 * 4. 建案 v3：修訂八關、廢止四關（組長→召集人→副主任→公告）；新欄位預設值。
 * 5. 送組長 v3：未選定 2 位專家擋下；選定後非廢止直進審核中、廢止改待組長分派。
 * 6. 全程 v3：專家×2→督導（D10 覆蓋兩位專家關；督導核准不預檢組員審核關）→
 *    派工（須等專業審查全過、目前待審為組員審核關）→組員審核→組長→召集人→
 *    副主任→公告（公告關核准才核准生效，announceStatus 已公告、管道 KM＋站內公告）。
 * 7. 回覆循環：組員審核要求修改→申請人回覆→原組員審核；組長指定回覆組員、
 *    召集人指定回覆組長時，v1.89.70 起回覆後回到要求的那一關（同一負責人重審，
 *    不再回到組員關）；專家需修改回到專家關；錯誤指定／非指定者回覆／重複要求
 *    皆擋下；整鏈重置退回不被復用。
 * 8. 附件欄位契約：加入成功、欄位齊全；無效關卡／已結案擋下。
 * 9. 待派工／待回覆待辦（isCasePendingFor／isCaseAwaitingAssignment）。
 * 10. normalize：v3 保留、缺 flowVersion 視為 v1（fallback 不動）、待回覆保留。
 * 11. 審核表模板按 Word 表補齊：照護標準／技術大綱、共通著作權／肖像項。
 * 12. 舊行為釘住：顯式 v1 六關、顯式 v2 五關與送組長→待組長分派不變。
 * 13. 院外專家手填（v1.89.48）：系統內候選或手填院外專家並用，合計 2 位；
 *    院外專家姓名必填、無職編，寫入關卡後走既有簽名／代寫機制。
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
  "/tmp/review-flow-v3-test.ts",
  `export { DEFAULT_APPROVAL_TEMPLATE_STEPS, V3_APPROVAL_TEMPLATE_STEPS, LEGACY_APPROVAL_TEMPLATE_STEPS, APPROVAL_TEMPLATE_STEP_KEYS, V3_APPROVAL_TEMPLATE_STEP_KEYS, LEGACY_APPROVAL_TEMPLATE_STEP_KEYS, approvalTemplateStepKeysFor, cloneTemplateSteps, buildApprovalSteps, resolveApprovalTemplateSteps, validateTemplateSteps, validateSubCategoryFlowSteps, emptyGuidelineDoc, templateKeyFor } from "${ROOT}/src/lib/documents";\n` +
    `export { buildReviewCase, buildReviewCaseForDoc, buildReviewCaseForIndicator, assignCaseReviewer, submitCaseToLeader, startAbolishAdminReview, canDecideCaseStep, decideCaseStep, returnCaseStepToPrevious, requestCaseRevision, submitCaseReply, addCaseAttachment, isCaseAwaitingAssignment, isReplyTarget, isCasePendingFor, currentCaseStepIndex, normalizeReviewCase, resolveExpertAssigneeDefaults, expertPicksValid, expertPickComplete, normalizeExternalExpert, emptyExternalExpert, emptyExpertPick, EXTERNAL_EXPERT_QUALIFICATIONS, OPEN_REVIEW_CASE_STATUSES, REVIEW_CASE_STATUSES, REVIEW_CASE_ATTACHMENT_ACTIONS, REPLY_TARGETS_BY_ROLE } from "${ROOT}/src/lib/reviewCases";\n` +
    `export { buildApprovalScope, resolveStepAssigneeDefaults, stepHasCandidate, findExpertCandidates, isExpertQualified, findSupervisors, findDeputyDirectors } from "${ROOT}/src/lib/orgStructure";\n` +
    `export { resolveReviewFormTemplate, REVIEW_FORM_TEMPLATES } from "${ROOT}/src/lib/reviewFormWizard";\n`,
);
await build({
  entryPoints: ["/tmp/review-flow-v3-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/review-flow-v3-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/review-flow-v3-test.cjs")("/tmp/review-flow-v3-test.cjs");

const actor = { id: "9999", name: "提出人" };
const users = [
  { staffId: "1001", name: "陳召集", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward", roles: ["品管組召集人"] }] },
  { staffId: "1002", name: "王督導", unitCode: "9A", title: "督導", memberships: [] },
  { staffId: "1003", name: "李副主任", unitCode: "9A", title: "副主任", memberships: [] },
  { staffId: "1004", name: "張組長", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward-w1", roles: ["品管組組長"] }] },
  { staffId: "1005", name: "林幹事", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward", roles: ["品管組執行幹事"] }] },
  { staffId: "1006", name: "趙組員", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward-w1", roles: ["品管組審查員"] }] },
  { staffId: "1007", name: "錢組員", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward-w1", roles: ["品管組審查員"] }] },
  { staffId: "1008", name: "吳醫師", unitCode: "9A", title: "主治醫師", memberships: [] },
  { staffId: "1009", name: "鄭教授", unitCode: "9A", title: "教授", memberships: [] },
  { staffId: "1010", name: "周護理師", unitCode: "9A", title: "N4", memberships: [] },
  { staffId: "1011", name: "何講師", unitCode: "9A", title: "講師", memberships: [] },
  { staffId: "1012", name: "沈一般", unitCode: "9A", title: "護理師", memberships: [] },
  { staffId: "1013", name: "停用醫師", unitCode: "9A", title: "主治醫師", status: "停用", memberships: [] },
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

/** v3 專家＋督導＋組長＋召集人＋副主任＋公告的預設承接人（與 V3 模板同順序對齊）。 */
function v3Defaults() {
  return [
    { assigneeId: "1008", assigneeName: "吳醫師" },
    { assigneeId: "1009", assigneeName: "鄭教授" },
    { assigneeId: "1002", assigneeName: "王督導" },
    { assigneeId: "", assigneeName: "" },
    { assigneeId: "1004", assigneeName: "張組長" },
    { assigneeId: "1001", assigneeName: "陳召集" },
    { assigneeId: "1003", assigneeName: "李副主任" },
    { assigneeId: "1001", assigneeName: "陳召集" },
  ];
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
    lib.cloneTemplateSteps(lib.V3_APPROVAL_TEMPLATE_STEPS),
    { leaderIds: scope.leaderIds, leaderNames: ["張組長"], convenerIds: scope.convenerIds },
    actor,
    [],
    { stepAssigneeDefaults: v3Defaults(), ...options },
  );
  assert(result.ok, `建案應成功（${kind}）：${result.reason}`);
  return { doc: result.doc, reviewCase: result.reviewCase };
}

function fillContent(reviewCase) {
  const template = lib.resolveReviewFormTemplate("照護標準");
  const fields = template.items;
  const formChecklist = fields.map((item) => ({ id: item.id, checked: true, notApplicable: false }));
  return { ...reviewCase, formChecklist };
}

/** 送出（v3）：填內容→送出→審核中（專家審查）。 */
function submitV3(reviewCase) {
  const filled = fillContent(reviewCase);
  const sent = lib.submitCaseToLeader(filled, actor);
  assert(sent.ok, `送出應成功：${sent.reason}`);
  return sent.reviewCase;
}

function decide(reviewCase, index, actorId, over = {}) {
  const scope = scopeOf(makeDoc());
  const result = lib.decideCaseStep(
    reviewCase,
    index,
    actorOf(actorId, over),
    "核准",
    "同意",
    scope,
    undefined,
    users,
  );
  assert(result.ok, `第 ${index + 1} 關核准應成功（${actorId}）：${result.reason}`);
  return result.reviewCase;
}

/* ---------------- 1. v3 模板與白名單 ---------------- */

check("v3 預設八關：專家→專家→督導→組員審核→組長→召集人→副主任→公告", () => {
  assert(lib.V3_APPROVAL_TEMPLATE_STEPS.length === 8, "v3 預設應為八關");
  assert(
    eq(lib.V3_APPROVAL_TEMPLATE_STEPS.map((s) => `${s.phase}／${s.role}`), [
      "專業審查／專家", "專業審查／專家", "專業審查／督導",
      "行政審查／組員審核", "行政審查／組長", "行政審查／品管組召集人",
      "行政審查／副主任", "行政審查／公告",
    ]),
    "v3 八關順序不符",
  );
  assert(lib.V3_APPROVAL_TEMPLATE_STEP_KEYS.includes("專業審查／專家"), "v3 白名單應含專家");
  assert(lib.V3_APPROVAL_TEMPLATE_STEP_KEYS.includes("行政審查／組員審核"), "v3 白名單應含組員審核");
  assert(lib.V3_APPROVAL_TEMPLATE_STEP_KEYS.includes("行政審查／公告"), "v3 白名單應含公告");
  assert(!lib.APPROVAL_TEMPLATE_STEP_KEYS.some((k) => k.includes("專家")), "v2 白名單不應含專家關");
  assert(lib.DEFAULT_APPROVAL_TEMPLATE_STEPS.length === 5, "v2 預設五關仍保留供相容路徑使用");
  assert(lib.LEGACY_APPROVAL_TEMPLATE_STEPS.length === 6, "v1 舊六關仍保留供相容路徑使用");
});

check("解析預設走 v3：空設定退回 v3 八關；v2 模板濾空後退回 v3；顯式 v2 得五關", () => {
  assert(lib.resolveApprovalTemplateSteps({}, "照護標準", "").length === 8, "預設解析應為 v3 八關");
  const v2stored = { "照護標準": lib.cloneTemplateSteps(lib.DEFAULT_APPROVAL_TEMPLATE_STEPS) };
  const resolved = lib.resolveApprovalTemplateSteps(v2stored, "照護標準", "");
  assert(resolved.length === 8, "v2 舊模板在 v3 解析下應濾空後退回 v3 八關");
  const resolvedV2 = lib.resolveApprovalTemplateSteps(v2stored, "照護標準", "", "v2");
  assert(resolvedV2.length === 5, "顯式 v2 解析應保留五關");
  const resolvedV1 = lib.resolveApprovalTemplateSteps(
    { "照護標準": lib.cloneTemplateSteps(lib.LEGACY_APPROVAL_TEMPLATE_STEPS) }, "照護標準", "", "v1",
  );
  assert(resolvedV1.length === 6, "顯式 v1 解析應保留六關");
});

check("模板檢核預設走 v3：v3 八關通過；v2 五關在 v3 下擋下、在 v2 下通過", () => {
  assert(lib.validateTemplateSteps(lib.cloneTemplateSteps(lib.V3_APPROVAL_TEMPLATE_STEPS)).ok, "v3 預設八關應通過檢核");
  assert(!lib.validateTemplateSteps(lib.cloneTemplateSteps()).ok, "v2 五關在 v3 檢核下應擋下（審查員／執行幹事不在 v3 白名單）");
  assert(lib.validateTemplateSteps(lib.cloneTemplateSteps(), "v2").ok, "v2 五關在 v2 檢核下應通過");
  assert(lib.validateSubCategoryFlowSteps(lib.cloneTemplateSteps(lib.V3_APPROVAL_TEMPLATE_STEPS)).ok, "v3 預設應通過子類流程檢核");
  const oneExpert = lib.cloneTemplateSteps(lib.V3_APPROVAL_TEMPLATE_STEPS).map((s, i) => ({ ...s, enabled: i !== 1 }));
  assert(!lib.validateSubCategoryFlowSteps(oneExpert).ok, "專家只剩一關應擋下（至少二位專家）");
  const noMember = lib.cloneTemplateSteps(lib.V3_APPROVAL_TEMPLATE_STEPS).map((s) => ({ ...s, enabled: s.role !== "組員審核" }));
  assert(!lib.validateSubCategoryFlowSteps(noMember).ok, "缺組員審核關應擋下");
  const abolishFiltered = lib.cloneTemplateSteps(lib.V3_APPROVAL_TEMPLATE_STEPS).filter((s) =>
    ["組長", "品管組召集人", "副主任", "公告"].includes(s.role),
  );
  assert(lib.validateSubCategoryFlowSteps(abolishFiltered, { abolishPath: true }).ok, "廢止路徑跳過組員審核亦應通過同一檢核");
  const abolishNoLeader = abolishFiltered.map((s) => ({ ...s, enabled: s.role !== "組長" }));
  assert(!lib.validateSubCategoryFlowSteps(abolishNoLeader, { abolishPath: true }).ok, "廢止路徑缺組長關應擋下");
  assert(lib.validateSubCategoryFlowSteps(lib.cloneTemplateSteps(), { flowVersion: "v2" }).ok, "v2 預設在 v2 檢核下應通過");
  const noReviewerV2 = lib.cloneTemplateSteps().map((s) => ({ ...s, enabled: s.role !== "審查員" }));
  assert(!lib.validateSubCategoryFlowSteps(noReviewerV2, { flowVersion: "v2" }).ok, "v2 缺審查員關應擋下");
});

/* ---------------- 2. 專家候選推導 ---------------- */

check("專家候選（v1.89.72 Q5 B）：主治醫師／部定教職不認職稱，任何在職人員皆可，停用排除", () => {
  const found = lib.findExpertCandidates(users).map((u) => u.staffId);
  assert(found.includes("1008") && found.includes("1009") && found.includes("1010") && found.includes("1011"), "四位舊合格者應仍全列");
  assert(found.includes("1012"), "一般護理師現亦可為主治醫師／部定教職身分（以識別證搜尋為準）");
  assert(!found.includes("1013"), "停用者不應列入");
  assert(lib.isExpertQualified({ staffId: "x", name: "y", unitCode: "", title: "副教授", memberships: [] }), "副教授應合格");
  assert(lib.isExpertQualified({ staffId: "x", name: "y", unitCode: "", title: "助理教授", memberships: [] }), "助理教授應合格");
  assert(lib.isExpertQualified({ staffId: "x", name: "y", unitCode: "", title: "護理師", memberships: [] }), "護理師現亦合格（主治醫師／部定教職不認職稱）");
  const scope = scopeOf(makeDoc());
  assert(eq(scope.expertCandidateIds, found), "scope 應含專家候選職編");
});

check("承接人推導：專家／組員審核不自動推導；公告取召集人；督導／副主任取第一位", () => {
  const scope = scopeOf(makeDoc());
  const defaults = lib.resolveStepAssigneeDefaults(lib.V3_APPROVAL_TEMPLATE_STEPS, {
    scope, reviewGroupId: "g-ward", reviewWorkGroupId: "g-ward-w1", users,
  });
  assert(defaults[0].assigneeId === "" && defaults[1].assigneeId === "", "專家關不自動推導");
  assert(defaults[2].assigneeId === "1002", "督導關應推導第一位督導");
  assert(defaults[3].assigneeId === "", "組員審核關不推導（組長派工）");
  assert(defaults[4].assigneeId === "1004", "組長關應推導負責小組組長");
  assert(defaults[5].assigneeId === "1001", "召集人關應推導召集人");
  assert(defaults[6].assigneeId === "1003", "副主任關應推導第一位副主任");
  assert(defaults[7].assigneeId === "1001", "公告關應推導召集人");
  assert(lib.stepHasCandidate({ role: "專家" }, scope, users) === false, "專家無具名時 D10 應視為無候選人");
  assert(lib.stepHasCandidate({ role: "專家", assigneeId: "1008" }, scope, users) === true, "專家具名時 D10 應視為有候選人");
  assert(lib.stepHasCandidate({ role: "組員審核" }, scope, users) === false, "組員審核無具名時 D10 應視為無候選人");
  assert(lib.stepHasCandidate({ role: "公告" }, scope, users) === true, "公告關有召集人名單時 D10 應視為有候選人");
});

/* ---------------- 3. 建案 v3 ---------------- */

check("建案 v3 修訂：八關快照、狀態待完成內容、新欄位預設值", () => {
  const { reviewCase } = makeCase("修訂");
  assert(reviewCase.flowVersion === "v3", "v3 新案應快照 flowVersion v3");
  assert(reviewCase.status === "待完成內容", "v3 新案狀態應為待完成內容");
  assert(reviewCase.approvalSteps.length === 8, "v3 修訂案應為八關");
  assert(
    eq(reviewCase.approvalSteps.map((s) => s.role), ["專家", "專家", "督導", "組員審核", "組長", "品管組召集人", "副主任", "公告"]),
    "v3 八關順序不符",
  );
  assert(reviewCase.approvalSteps[0].assigneeId === "1008" && reviewCase.approvalSteps[1].assigneeId === "1009", "兩位專家應具名寫入關卡");
  assert(!reviewCase.approvalSteps[3].assigneeId, "組員審核關建案時應無具名（等組長派工）");
  assert(reviewCase.stepAssigneeIds.includes("1008") && reviewCase.stepAssigneeIds.includes("1009"), "專家職編應收進 stepAssigneeIds（規則層放行依據）");
  assert(eq(reviewCase.attachments, []) && reviewCase.replyPending === null && eq(reviewCase.replyRounds, []) && reviewCase.replyCount === 0, "新案附件／回覆預設應為空");
  assert(reviewCase.announceStatus === "待公告" && eq(reviewCase.announceChannels, []), "新案公告接縫預設應為待公告");
});

check("建案 v3 廢止：只剩組長→召集人→副主任→公告四關", () => {
  const { reviewCase } = makeCase("廢止");
  assert(reviewCase.flowVersion === "v3", "廢止案亦為 v3");
  assert(
    eq(reviewCase.approvalSteps.map((s) => s.role), ["組長", "品管組召集人", "副主任", "公告"]),
    "v3 廢止案應為四關（跳過組員審核）",
  );
});

check("建案 v3 預設承接人：專家自選寫入、組員審核不帶預設", () => {
  const built = lib.buildApprovalSteps(lib.cloneTemplateSteps(lib.V3_APPROVAL_TEMPLATE_STEPS), v3Defaults());
  assert(built[0].assigneeId === "1008" && built[1].assigneeId === "1009", "專家關應帶入送審人自選的承接人");
  assert(!built[3].assigneeId, "組員審核關不帶預設承接人");
  assert(built[7].assigneeId === "1001", "公告關應帶入召集人預設承接人");
});

/* ---------------- 4. 送組長 v3 ---------------- */

check("送組長 v3：未選定 2 位專家擋下；選定後直進審核中；廢止改待組長分派", () => {
  const noExpert = makeCase("修訂", {}, { stepAssigneeDefaults: v3Defaults().map((d, i) => (i < 2 ? { assigneeId: "", assigneeName: "" } : d)) });
  const filled = fillContent(noExpert.reviewCase);
  const blocked = lib.submitCaseToLeader(filled, actor);
  assert(!blocked.ok, "未選定專家應擋下送出");
  const sent = submitV3(makeCase("修訂").reviewCase);
  assert(sent.status === "審核中", "v3 非廢止送出後應直進審核中（專家審查）");
  assert(lib.currentCaseStepIndex(sent) === 0 && sent.approvalSteps[0].role === "專家", "送出後目前待審應為第一位專家");
  const abolish = makeCase("廢止");
  const abolishFilled = fillContent(abolish.reviewCase);
  const abolishSent = lib.submitCaseToLeader(abolishFilled, actor);
  assert(abolishSent.ok && abolishSent.reviewCase.status === "待組長分派", "v3 廢止送出後應為待組長分派（等組長收案）");
});

/* ---------------- 5. 全程 v3 ---------------- */

check("全程 v3：專家×2→督導→派工→組員審核→組長→召集人→副主任→公告核准生效", () => {
  let item = submitV3(makeCase("修訂").reviewCase);
  const scope = scopeOf(makeDoc());
  // D10 覆蓋兩位專家關：第二位專家具名被清空時，第一位專家核准應擋下。
  const cleared = {
    ...item,
    approvalSteps: item.approvalSteps.map((s, i) => (i === 1 ? { ...s, assigneeId: "", assigneeName: "" } : s)),
  };
  const d10 = lib.decideCaseStep(cleared, 0, actorOf("1008"), "核准", "同意", scope, undefined, users);
  assert(!d10.ok, "D10：第二位專家未具名時，第一位專家核准應擋下");
  // 派工時機：專業審查未過時不可派工。
  const early = lib.assignCaseReviewer(item, { id: "1004", name: "張組長" }, { id: "1006", name: "趙組員" }, users);
  assert(!early.ok, "專業審查未過時派工應擋下");
  item = decide(item, 0, "1008");
  item = decide(item, 1, "1009");
  // 督導核准：下一關組員審核未指派是正常狀態，D10 不可擋下。
  item = decide(item, 2, "1002", { title: "督導" });
  assert(lib.isCaseAwaitingAssignment(item), "督導通過後應為待派工（組員審核關未指派）");
  assert(lib.isCasePendingFor(item, actorOf("1004")), "待派工時組長應列入待辦");
  assert(!lib.isCasePendingFor(item, actorOf("1006")), "待派工時組員不列入待辦");
  const assigned = lib.assignCaseReviewer(item, { id: "1004", name: "張組長" }, { id: "1006", name: "趙組員" }, users);
  assert(assigned.ok, `派工應成功：${assigned.reason}`);
  item = assigned.reviewCase;
  assert(item.status === "審核中" && item.assignedReviewerId === "1006", "派工後狀態維持審核中、組員寫入");
  item = decide(item, 3, "1006");
  item = decide(item, 4, "1004");
  item = decide(item, 5, "1001");
  item = decide(item, 6, "1003", { title: "副主任" });
  assert(item.status === "審核中" && item.announceStatus === "待公告", "副主任核准後仍待公告、未生效");
  const announced = lib.decideCaseStep(item, 7, actorOf("1001"), "核准", "公告", scope, undefined, users);
  assert(announced.ok, `公告關核准應成功：${announced.reason}`);
  assert(announced.reviewCase.status === "核准生效", "公告關核准後應核准生效");
  assert(announced.reviewCase.announceStatus === "已公告", "公告關核准後 announceStatus 應為已公告");
  assert(eq(announced.reviewCase.announceChannels, ["KM", "站內公告"]), "公告管道應為 KM＋站內公告");
  assert(announced.reviewCase.announcedBy === "1001" && announced.reviewCase.announcedAt !== "", "公告者與公告時間應寫入");
  assert(announced.effect && announced.effect.type === "revision", "修訂案 effect 應為 revision");
});

check("全程 v3 廢止：組長收案→組長→召集人→副主任→公告", () => {
  let item = makeCase("廢止").reviewCase;
  item = fillContent(item);
  const sent = lib.submitCaseToLeader(item, actor);
  assert(sent.ok && sent.reviewCase.status === "待組長分派", "廢止送出後應待組長分派");
  item = sent.reviewCase;
  const received = lib.startAbolishAdminReview(item, { id: "1004", name: "張組長" });
  assert(received.ok, `組長收案應成功：${received.reason}`);
  item = received.reviewCase;
  assert(item.status === "審核中" && item.approvalSteps[0].role === "組長", "收案後第一關應為組長審核");
  item = decide(item, 0, "1004");
  item = decide(item, 1, "1001");
  item = decide(item, 2, "1003", { title: "副主任" });
  const scope = scopeOf(makeDoc());
  const announced = lib.decideCaseStep(item, 3, actorOf("1001"), "核准", "公告", scope, undefined, users);
  assert(announced.ok && announced.reviewCase.status === "核准生效", "廢止公告後應核准生效");
  assert(announced.effect && announced.effect.type === "abolish", "廢止案 effect 應為 abolish");
});

/* ---------------- 6. 回覆循環 ---------------- */

check("回覆循環：組員審核要求修改→申請人回覆→原組員審核，直到組員通過", () => {
  let item = submitV3(makeCase("修訂").reviewCase);
  item = decide(item, 0, "1008");
  item = decide(item, 1, "1009");
  item = decide(item, 2, "1002", { title: "督導" });
  const assigned = lib.assignCaseReviewer(item, { id: "1004", name: "張組長" }, { id: "1006", name: "趙組員" }, users);
  assert(assigned.ok, `派工應成功：${assigned.reason}`);
  item = assigned.reviewCase;
  const scope = scopeOf(makeDoc());
  // 組員要求修改只能指定申請人。
  const wrongTarget = lib.requestCaseRevision(item, 3, actorOf("1006"), "組長", "請補資料", scope);
  assert(!wrongTarget.ok, "組員審核只能指定回覆申請人，不可指定組長");
  const requested = lib.requestCaseRevision(item, 3, actorOf("1006"), "申請人", "請補充參考資料", scope);
  assert(requested.ok, `要求修改應成功：${requested.reason}`);
  item = requested.reviewCase;
  assert(item.status === "待回覆" && item.replyPending !== null, "要求修改後狀態應為待回覆");
  assert(item.replyPending.targetKind === "申請人" && item.replyPending.returnStepIndex === 3, "回覆後應回到組員審核關");
  assert(item.approvalSteps[3].decision === "待審核", "要求修改不重置關卡決定（不走整鏈重置）");
  assert(lib.isCasePendingFor(item, actorOf("9999")), "待回覆時申請人應列入待辦");
  assert(!lib.isCasePendingFor(item, actorOf("1006")), "待回覆時組員不列入待辦");
  const gate = lib.canDecideCaseStep(item, 3, actorOf("1006"), scope);
  assert(!gate.ok, "待回覆期間不可審核");
  const doubleRequest = lib.requestCaseRevision(item, 3, actorOf("1006"), "申請人", "再補", scope);
  assert(!doubleRequest.ok, "待回覆期間不可再要求修改");
  const wrongReplier = lib.submitCaseReply(item, { id: "1006", name: "趙組員" }, "我來回");
  assert(!wrongReplier.ok, "非指定回覆者不可提交回覆");
  const replied = lib.submitCaseReply(item, { id: "9999", name: "提出人" }, "已補充參考資料");
  assert(replied.ok, `申請人回覆應成功：${replied.reason}`);
  item = replied.reviewCase;
  assert(item.status === "審核中" && item.replyPending === null, "回覆後狀態應回審核中");
  assert(item.replyCount === 1 && item.replyRounds.length === 1, "回覆輪次應記 1 輪");
  assert(item.replyRounds[0].replyNote === "已補充參考資料", "回覆說明應寫入輪次紀錄");
  assert(lib.currentCaseStepIndex(item) === 3, "回覆後目前待審應回到原組員審核關");
  // 組員再次審核通過→組長。
  item = decide(item, 3, "1006");
  assert(item.approvalSteps[4].role === "組長" && lib.currentCaseStepIndex(item) === 4, "組員通過後應進組長審核");
});

check("回覆循環：組長／召集人要求修改，回覆後回到要求的那一關（v1.89.70）", () => {
  const scope = scopeOf(makeDoc());
  const walkTo = (index) => {
    let item = submitV3(makeCase("修訂").reviewCase);
    item = decide(item, 0, "1008");
    item = decide(item, 1, "1009");
    item = decide(item, 2, "1002", { title: "督導" });
    item = lib.assignCaseReviewer(item, { id: "1004", name: "張組長" }, { id: "1006", name: "趙組員" }, users).reviewCase;
    item = decide(item, 3, "1006");
    if (index >= 4) item = decide(item, 4, "1004");
    return item;
  };
  // 召集人指定回覆組長：回覆後回到召集人自己的關（組員＋組長兩關維持核准，不重置）。
  let item = walkTo(4);
  const requested = lib.requestCaseRevision(item, 5, actorOf("1001"), "組長", "請組長說明", scope);
  assert(requested.ok, `召集人指定回覆組長應成功：${requested.reason}`);
  item = requested.reviewCase;
  assert(item.replyPending.returnStepIndex === 5, "召集人指定回覆後應回到召集人自己的關");
  const replied = lib.submitCaseReply(item, { id: "1004", name: "張組長" }, "已說明");
  assert(replied.ok, `組長回覆應成功：${replied.reason}`);
  item = replied.reviewCase;
  assert(item.approvalSteps[3].decision === "核准" && item.approvalSteps[4].decision === "核准", "組員＋組長兩關應維持核准（不重置）");
  assert(lib.currentCaseStepIndex(item) === 5, "回覆後目前待審應為召集人關");
  // 組長指定回覆組員：回覆後回到組長自己的關（組員關維持核准）。
  item = walkTo(3);
  const requested2 = lib.requestCaseRevision(item, 4, actorOf("1004"), "組員", "請組員補件", scope);
  assert(requested2.ok, `組長指定回覆組員應成功：${requested2.reason}`);
  item = requested2.reviewCase;
  assert(item.replyPending.returnStepIndex === 4, "組長指定回覆組員後應回到組長自己的關");
  const replied2 = lib.submitCaseReply(item, { id: "1006", name: "趙組員" }, "已補件");
  assert(replied2.ok, `組員回覆應成功：${replied2.reason}`);
  item = replied2.reviewCase;
  assert(item.approvalSteps[3].decision === "核准" && item.approvalSteps[4].decision === "待審核", "組員關應維持核准、組長關維持待審核");
  assert(lib.currentCaseStepIndex(item) === 4, "回覆後目前待審應為組長關");
});

check("回覆循環：專家需修改回到專家關；公告關不可要求修改", () => {
  let item = submitV3(makeCase("修訂").reviewCase);
  const scope = scopeOf(makeDoc());
  const requested = lib.requestCaseRevision(item, 0, actorOf("1008"), "申請人", "請修正定義段落", scope);
  assert(requested.ok, `專家需修改應成功：${requested.reason}`);
  item = requested.reviewCase;
  assert(item.replyPending.returnStepIndex === 0 && item.replyPending.returnStepRole === "專家", "專家要求修改應回到專家關");
  const replied = lib.submitCaseReply(item, { id: "9999", name: "提出人" }, "已修正");
  assert(replied.ok, `申請人回覆應成功：${replied.reason}`);
  item = replied.reviewCase;
  assert(lib.currentCaseStepIndex(item) === 0, "回覆後應回到第一位專家關");
  // 公告關不可要求修改：先走完整流程到公告關。
  item = decide(item, 0, "1008");
  item = decide(item, 1, "1009");
  item = decide(item, 2, "1002", { title: "督導" });
  item = lib.assignCaseReviewer(item, { id: "1004", name: "張組長" }, { id: "1006", name: "趙組員" }, users).reviewCase;
  item = decide(item, 3, "1006");
  item = decide(item, 4, "1004");
  item = decide(item, 5, "1001");
  item = decide(item, 6, "1003", { title: "副主任" });
  const noRevise = lib.requestCaseRevision(item, 7, actorOf("1001"), "申請人", "不應成功", scope);
  assert(!noRevise.ok, "公告關不可要求修改");
});

/* ---------------- 7. 附件 ---------------- */

check("附件欄位契約：加入成功、欄位齊全；無效關卡／已結案擋下", () => {
  let item = makeCase("修訂").reviewCase;
  const added = lib.addCaseAttachment(item, {
    fileName: "修訂草案.docx",
    fileUrl: "https://example.invalid/files/draft.docx",
    stepIndex: -1,
    action: "提出",
    size: 12345,
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  }, actor);
  assert(added.ok, `加入附件應成功：${added.reason}`);
  item = added.reviewCase;
  assert(item.attachments.length === 1, "附件應記 1 筆");
  const att = item.attachments[0];
  assert(att.fileName === "修訂草案.docx" && att.uploadedBy === "9999" && att.uploadedByName === "提出人" && att.action === "提出", "附件欄位（檔名／上傳者／動作）應齊全");
  assert(att.stepIndex === -1 && att.uploadedAt !== "" && att.size === 12345, "附件欄位（關卡／時間／大小）應齊全");
  assert(lib.REVIEW_CASE_ATTACHMENT_ACTIONS.includes("申請人回覆"), "附件動作建議值應含申請人回覆");
  const badStep = lib.addCaseAttachment(item, { fileName: "x", fileUrl: "https://example.invalid/x", stepIndex: 99, action: "提出" }, actor);
  assert(!badStep.ok, "無效關卡序號應擋下");
  const noUrl = lib.addCaseAttachment(item, { fileName: "x", fileUrl: " ", action: "提出" }, actor);
  assert(!noUrl.ok, "缺連結應擋下");
  // 回覆時亦可夾帶附件。
  item = submitV3(item);
  const replyAtt = lib.addCaseAttachment(item, { fileName: "補充資料.pdf", fileUrl: "https://example.invalid/files/supp.pdf", stepIndex: 0, action: "專家審查" }, actor);
  assert(replyAtt.ok && replyAtt.reviewCase.attachments[1].stepRole === "專家", "審核中附件應自動補關卡角色");
});

/* ---------------- 8. normalize 與舊行為 ---------------- */

check("normalize：v3 保留、缺 flowVersion 視為 v1、待回覆與新欄位保留", () => {
  const v3 = lib.normalizeReviewCase("rc-v3", {
    kind: "修訂", status: "待回覆", flowVersion: "v3", targetId: "gd-1",
    replyPending: { round: 1, fromStepIndex: 3, fromStepRole: "組員審核", targetKind: "申請人", targetId: "9999", targetName: "提出人", reason: "補件", requestedBy: "1006", requestedByName: "趙組員", requestedAt: "2026-12-07T00:00:00.000Z", returnStepIndex: 3, returnStepRole: "組員審核" },
    replyRounds: [], replyCount: 2, announceStatus: "已公告", announcedAt: "2026-12-07T00:00:00.000Z", announcedBy: "1001", announcedByName: "陳召集", announceChannels: ["KM"],
    attachments: [{ id: "att-1", fileName: "a.docx", fileUrl: "https://example.invalid/a", uploadedBy: "9999", uploadedByName: "提出人", uploadedAt: "2026-12-07T00:00:00.000Z", stepIndex: -1, stepRole: "", action: "提出" }],
  });
  assert(v3.flowVersion === "v3" && v3.status === "待回覆", "v3／待回覆應保留");
  assert(v3.replyPending !== null && v3.replyPending.round === 1, "進行中回覆應保留");
  assert(v3.replyCount === 2 && v3.announceStatus === "已公告" && v3.announceChannels[0] === "KM", "回覆次數／公告接縫應保留");
  assert(v3.attachments.length === 1 && v3.attachments[0].fileName === "a.docx", "附件應保留");
  const old = lib.normalizeReviewCase("rc-old", { kind: "修訂", status: "審核中" });
  assert(old.flowVersion === "v1", "舊案缺 flowVersion 應視為 v1（fallback 不動）");
  assert(old.replyPending === null && old.attachments.length === 0 && old.announceStatus === "待公告", "舊案新欄位應預設空值");
  const unknown = lib.normalizeReviewCase("rc-x", { kind: "修訂", status: "未知狀態", flowVersion: "v9" });
  assert(unknown.flowVersion === "v1" && unknown.status === "待指派", "未知版本／狀態應退回 v1／待指派");
  assert(lib.OPEN_REVIEW_CASE_STATUSES.includes("待回覆"), "待回覆應列入進行中狀態");
  assert(lib.REVIEW_CASE_STATUSES.includes("待回覆"), "待回覆應列入狀態清單");
});

check("舊行為釘住：顯式 v1 六關、顯式 v2 五關與送組長→待組長分派不變", () => {
  const docV1 = makeDoc();
  const scopeV1 = scopeOf(docV1);
  const v1result = lib.buildReviewCaseForDoc(
    docV1, "修訂",
    { revisionContent: "理由", abolishReason: "", submitNote: "", impactScope: "全院", alternativeDoc: "", revisionDiff: [] },
    lib.cloneTemplateSteps(lib.LEGACY_APPROVAL_TEMPLATE_STEPS),
    { leaderIds: scopeV1.leaderIds, leaderNames: ["張組長"], convenerIds: scopeV1.convenerIds },
    actor, [], { flowVersion: "v1" },
  );
  assert(v1result.ok, `v1 建案應成功：${v1result.reason}`);
  assert(v1result.reviewCase.flowVersion === "v1" && v1result.reviewCase.approvalSteps.length === 6, "顯式 v1 應為六關");
  const v1sent = lib.submitCaseToLeader(v1result.reviewCase, actor);
  assert(!v1sent.ok, "v1 不走送組長");
  const doc = makeDoc();
  const scope = scopeOf(doc);
  const v2result = lib.buildReviewCaseForDoc(
    doc, "修訂",
    { revisionContent: "理由", abolishReason: "", submitNote: "", impactScope: "全院", alternativeDoc: "", revisionDiff: [] },
    lib.cloneTemplateSteps(lib.DEFAULT_APPROVAL_TEMPLATE_STEPS),
    { leaderIds: scope.leaderIds, leaderNames: ["張組長"], convenerIds: scope.convenerIds },
    actor, [], { flowVersion: "v2" },
  );
  assert(v2result.ok && v2result.reviewCase.approvalSteps.length === 5, "顯式 v2 應為五關");
  const filled = fillContent(v2result.reviewCase);
  const sent = lib.submitCaseToLeader(filled, actor);
  assert(sent.ok && sent.reviewCase.status === "待組長分派", "v2 送組長後仍為待組長分派");
  const assigned = lib.assignCaseReviewer(sent.reviewCase, { id: "1004", name: "張組長" }, { id: "1006", name: "趙組員" }, users);
  assert(assigned.ok && assigned.reviewCase.status === "審核中", "v2 指派後仍進審核中");
});

/* ---------------- 9. 審核表模板按 Word 表補齊 ---------------- */

check("審核表模板：照護標準／技術大綱、共通著作權／肖像項齊全", () => {
  const std = lib.resolveReviewFormTemplate("照護標準");
  const techStd = std.items.find((i) => i.id === "outline-technical-std");
  assert(techStd && techStd.appliesToSubCategories.includes("技術"), "照護標準應有技術標準大綱（子類「技術」）");
  assert(std.items.some((i) => i.id === "media-copyright"), "照護標準應有著作權確認項（共通項目）");
  assert(std.items.some((i) => i.id === "media-portrait"), "照護標準應有肖像授權確認項（共通項目）");
  const ind = lib.resolveReviewFormTemplate("護理指標");
  assert(ind.items.some((i) => i.id === "outline-tensteps"), "護理指標應有 Ten steps 大綱");
  assert(ind.items.some((i) => i.id === "media-copyright"), "護理指標應有著作權確認項");
  const guide = lib.resolveReviewFormTemplate("作業指導書");
  assert(guide.items.some((i) => i.id === "media-copyright"), "作業指導書應有著作權確認項");
  const edu = lib.resolveReviewFormTemplate("衛教教材");
  assert(edu.publicSignature === true, "衛教教材應有民眾簽名關（民眾效度僅衛教教材走）");
  assert(edu.items.some((i) => i.id === "public-validity"), "衛教教材應有表面效度確認項");
  assert(std.publicSignature === false && ind.publicSignature === false, "非衛教類不應有民眾簽名關");
});

/* ---------------- 13. 院外專家手填（v1.89.48） ---------------- */

const expertCandidates = lib.findExpertCandidates(users);
const externalPick = (name, qualification = "主治醫師", affiliation = "外院") => ({
  source: "external",
  expert: { name, qualification, affiliation },
});

check("院外專家解析：系統內＋院外並用寫入關卡，院外無職編、具名、帶資格／所屬單位", () => {
  const resolved = lib.resolveExpertAssigneeDefaults(
    [{ source: "internal", staffId: "1008" }, externalPick("王院外", "教授", "某醫學中心")],
    [0, 1],
    v3Defaults(),
    expertCandidates,
  );
  assert(resolved.ok, `解析應成功：${resolved.reason}`);
  assert(resolved.defaults[0].assigneeId === "1008" && resolved.defaults[0].assigneeName === "吳醫師", "系統內專家應寫入職編＋姓名");
  const ext = resolved.defaults[1];
  assert(ext.assigneeId === "" && ext.assigneeName === "王院外", "院外專家不應編造職編，只寫姓名");
  assert(ext.assigneeExternal === true, "院外專家應標記 assigneeExternal");
  assert(ext.assigneeQualification === "教授" && ext.assigneeAffiliation === "某醫學中心", "院外專家資格／所屬單位應寫入");
  assert(!resolved.defaults[2].assigneeExternal, "非專家關不應帶院外標記");
});

check("院外專家解析：兩位皆院外可並用；未填姓名／重複姓名／不在候選名單皆擋下", () => {
  const both = lib.resolveExpertAssigneeDefaults(
    [externalPick("王院外"), externalPick("李院外", "N4", "")],
    [0, 1],
    v3Defaults(),
    expertCandidates,
  );
  assert(both.ok, `兩位院外應可並用：${both.reason}`);
  assert(both.defaults[0].assigneeExternal && both.defaults[1].assigneeExternal, "兩關皆應為院外專家");
  const noName = lib.resolveExpertAssigneeDefaults(
    [{ source: "internal", staffId: "1008" }, externalPick("   ")],
    [0, 1],
    v3Defaults(),
    expertCandidates,
  );
  assert(!noName.ok, "院外專家未填姓名應擋下");
  const dupName = lib.resolveExpertAssigneeDefaults(
    [externalPick("王院外"), externalPick("王院外", "教授", "另一醫院")],
    [0, 1],
    v3Defaults(),
    expertCandidates,
  );
  assert(!dupName.ok, "兩位院外同姓名應擋下");
  const dupInternal = lib.resolveExpertAssigneeDefaults(
    [{ source: "internal", staffId: "1008" }, { source: "internal", staffId: "1008" }],
    [0, 1],
    v3Defaults(),
    expertCandidates,
  );
  assert(!dupInternal.ok, "兩位系統內同職編應擋下");
  const crossDup = lib.resolveExpertAssigneeDefaults(
    [{ source: "internal", staffId: "1008" }, externalPick("吳醫師")],
    [0, 1],
    v3Defaults(),
    expertCandidates,
  );
  assert(!crossDup.ok, "院外姓名與系統內專家姓名相同應擋下");
  const notCandidate = lib.resolveExpertAssigneeDefaults(
    [{ source: "internal", staffId: "9999" }, externalPick("王院外")],
    [0, 1],
    v3Defaults(),
    expertCandidates,
  );
  assert(!notCandidate.ok, "系統內非候選者（人員檔查無此職編）應擋下");
  const stopped = lib.resolveExpertAssigneeDefaults(
    [{ source: "internal", staffId: "1013" }, externalPick("王院外")],
    [0, 1],
    v3Defaults(),
    expertCandidates,
  );
  assert(!stopped.ok, "已停用者應擋下");
  assert(
    !lib.expertPicksValid([{ source: "internal", staffId: "1008" }, { source: "internal", staffId: "1008" }]),
    "送出鈕禁用判定：重複選擇應視為無效",
  );
  assert(
    lib.expertPicksValid([{ source: "internal", staffId: "1008" }, externalPick("王院外")]),
    "送出鈕禁用判定：系統內＋院外填妥應視為有效",
  );
});

check("院外專家寫入關卡：buildApprovalSteps 保留姓名與標記，不因無職編丟掉", () => {
  const resolved = lib.resolveExpertAssigneeDefaults(
    [{ source: "internal", staffId: "1008" }, externalPick("王院外", "教授", "某醫學中心")],
    [0, 1],
    v3Defaults(),
    expertCandidates,
  );
  const built = lib.buildApprovalSteps(lib.cloneTemplateSteps(lib.V3_APPROVAL_TEMPLATE_STEPS), resolved.defaults);
  assert(built[1].assigneeName === "王院外" && !built[1].assigneeId, "院外專家關應有姓名、無職編");
  assert(built[1].assigneeExternal === true, "院外標記應進關卡");
  assert(built[1].assigneeQualification === "教授" && built[1].assigneeAffiliation === "某醫學中心", "資格／所屬單位應進關卡");
  const cased = makeCase("修訂", {}, { stepAssigneeDefaults: resolved.defaults });
  assert(cased.reviewCase.approvalSteps[1].assigneeExternal === true, "建案後院外標記應保留");
  assert(!cased.reviewCase.stepAssigneeIds.includes(""), "stepAssigneeIds 不應含空字串");
  const roundTripped = lib.normalizeReviewCase(cased.reviewCase.id, cased.reviewCase);
  assert(roundTripped.approvalSteps[1].assigneeExternal === true, "normalize 讀回應保留院外標記");
  assert(roundTripped.approvalSteps[1].assigneeQualification === "教授", "normalize 讀回應保留資格");
});

check("送組長 v3：系統內＋院外專家可送出；兩關皆未具名仍擋下", () => {
  const resolved = lib.resolveExpertAssigneeDefaults(
    [{ source: "internal", staffId: "1008" }, externalPick("王院外")],
    [0, 1],
    v3Defaults(),
    expertCandidates,
  );
  const mixed = makeCase("修訂", {}, { stepAssigneeDefaults: resolved.defaults });
  const sent = lib.submitCaseToLeader(fillContent(mixed.reviewCase), actor);
  assert(sent.ok && sent.reviewCase.status === "審核中", `系統內＋院外專家應可送出：${sent.reason}`);
  const bothExternal = lib.resolveExpertAssigneeDefaults(
    [externalPick("王院外"), externalPick("李院外")],
    [0, 1],
    v3Defaults(),
    expertCandidates,
  );
  const extCase = makeCase("修訂", {}, { stepAssigneeDefaults: bothExternal.defaults });
  const extSent = lib.submitCaseToLeader(fillContent(extCase.reviewCase), actor);
  assert(extSent.ok && extSent.reviewCase.status === "審核中", `兩位院外專家應可送出：${extSent.reason}`);
  const noExpert = makeCase("修訂", {}, { stepAssigneeDefaults: v3Defaults().map((d, i) => (i < 2 ? { assigneeId: "", assigneeName: "" } : d)) });
  assert(!lib.submitCaseToLeader(fillContent(noExpert.reviewCase), actor).ok, "兩關皆未具名仍應擋下送出");
});

check("院外專家審查走代寫機制：v1.89.55 Q4 改由申請人代勾（幹事代寫已取消），D10 認具名院外為已確定承接人", () => {
  const resolved = lib.resolveExpertAssigneeDefaults(
    [externalPick("王院外"), { source: "internal", staffId: "1009" }],
    [0, 1],
    v3Defaults(),
    expertCandidates,
  );
  let item = submitV3(makeCase("修訂", {}, { stepAssigneeDefaults: resolved.defaults }).reviewCase);
  assert(lib.currentCaseStepIndex(item) === 0 && item.approvalSteps[0].role === "專家", "送出後目前待審應為第一位專家（院外）");
  // D10：第一位專家（院外）核准時，第二位專家（系統內具名）已確定，不應擋下。
  assert(lib.stepHasCandidate(item.approvalSteps[1], scopeOf(makeDoc()), users) === true, "D10：第二位專家具名時應視為有候選人");
  assert(lib.stepHasCandidate({ role: "專家", assigneeExternal: true, assigneeName: "王院外" }, scopeOf(makeDoc()), users) === true, "D10：具名院外專家應視為有候選人");
  assert(lib.stepHasCandidate({ role: "專家" }, scopeOf(makeDoc()), users) === false, "D10：專家無具名時仍視為無候選人");
  const scope = scopeOf(makeDoc());
  const applicantActor = actorOf("9999");
  const gate = lib.canDecideCaseStep(item, 0, applicantActor, scope);
  assert(gate.ok, `申請人代勾院外專家關應放行：${gate.reason}`);
  const officer = actorOf("1005", { roles: ["品管組執行幹事"] });
  assert(!lib.canDecideCaseStep(item, 0, officer, scope).ok, "幹事代寫已於 v1.89.55 取消，不應再放行");
  const plain = lib.canDecideCaseStep(item, 0, actorOf("1012"), scope);
  assert(!plain.ok, "一般人員不應可審院外專家關");
  const decided = lib.decideCaseStep(item, 0, applicantActor, "核准", "同意", scope, { name: "王院外", method: "打字簽名" }, users);
  assert(decided.ok, `申請人代勾核准應成功：${decided.reason}`);
  assert(decided.reviewCase.approvalSteps[0].decidedBy === "王院外", "代寫時 decidedBy 應記簽名人（專家本人），非經手人");
  assert(
    decided.reviewCase.history.some((h) => h.action.includes("第 1 關核准") && h.note.includes("代寫")),
    "代寫核准 history 應註記代寫",
  );
  assert(lib.currentCaseStepIndex(decided.reviewCase) === 1, "院外專家核准後應進第二位專家關");
});

console.log(`\n${pass} passed`);
