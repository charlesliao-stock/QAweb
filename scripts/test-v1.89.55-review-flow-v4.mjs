/**
 * 審查流程改版 v4 斷言測試（2026-12-09，Q1–Q12 定案；檔名 v1.89.55）：
 * 需求檔 goals/goal/hidden_files/review_flow_v4_20261209.md。
 *
 * 1. v4 公版（Q1／Q7／Q10；v1.89.70 改 10 關／5 關）：修訂 10 關＝專家1→專家2→
 *    督導→組長派工→組員審核→組長→執行幹事→品管組副召集人→品管組召集人→公告；
 *    制定 10 關（專家 2 位，v1.89.63 Q2 B）；廢止 5 關（組長→執行幹事→副召集人→召集人→公告）
 *    （行政鏈 only）；白名單含副召集人、仍可選副主任（副主任不在預設鏈）。
 * 2. 公版解析（Q8 B）：類別自訂模板優先於公版；未自訂依案由取公版。
 * 3. 指標分開設定不再由解析器讀取（v1.89.66，已移除）：
 *    指標一律走各類審核流程設定（resolveCategoryFlowSteps），
 *    分開設定舊存值保留在資料裡、不再被讀到。
 * 4. Q2：影響範圍整欄刪除——v4 新案 impactScope 一律 ""、wizard 第 1 關
 *    不再要求、update 忽略舊值；v3 舊案相容保留。
 * 5. Q3：修訂內容整欄改選填——v4 修訂空修訂內容可建案、可清空；只有廢止
 *    必填廢止理由；v3 維持必填。
 * 6. Q4：提出時完成到 2 位專家＋夾帶檔案才能送出——缺專家／缺督導配對／
 *    缺附件皆擋下；齊全後送出直進審核中。
 * 7. Q5：審閱限期限月——上次 2026/10，下次 2027/10，2027/09 擋下、
 *    2027/10 整月開放；從未審閱過的新文件以制定日為基準亦同。
 * 8. Q6：文件↔指標對應——linkDocToIndicators 去重、提醒對象只取對應指標負責人。
 * 9. Q11：督導同單位配對——同單位優先、同品管組次之、全院再次之、皆無為無；
 *    建案預設承接人走同單位配對。
 * 10. Wizard v4 五關：申請→確認→專業審查1（專家）→專業審查2（督導）→行政審查；
 *     民眾簽名併入確認事項（衛教教材必要）；非必要項目可勾不適用、必要項目不可。
 * 11. 全程 v4：專家×2→督導→派工→組員→組長→副召集人→召集人→公告（手動），
 *     核准生效；副召集人關只認該品管組副召集人；申請人可代勾系統外專家。
 * 12. 舊行為釘住：未傳 flowVersion 的新案仍為 v3（預設不動）、v3 八關與
 *     v2 五關解析不變；廢止案 v4 走組長收案（startAbolishAdminReview）。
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

const esbuildPackage = readdirSync(resolve(ROOT, "node_modules/.pnpm")).find((entry) =>
  entry.startsWith("esbuild@"),
);
if (!esbuildPackage) throw new Error("pnpm esbuild package not found");
const { build } = await import(
  pathToFileURL(
    resolve(ROOT, "node_modules/.pnpm", esbuildPackage, "node_modules/esbuild/lib/main.js"),
  ).href
);
writeFileSync(
  "/tmp/review-flow-v4-test.ts",
  `export { DEFAULT_APPROVAL_TEMPLATE_STEPS, V3_APPROVAL_TEMPLATE_STEPS, V4_APPROVAL_TEMPLATE_STEPS, V4_REVISION_TEMPLATE_STEPS, V4_CREATE_TEMPLATE_STEPS, V4_ABOLISH_TEMPLATE_STEPS, V4_APPROVAL_TEMPLATE_STEP_KEYS, approvalTemplateStepKeysFor, cloneTemplateSteps, buildApprovalSteps, resolveApprovalTemplateSteps, resolveV4TemplateSteps, v4TemplateStepsForKind, deriveCategoryTemplateFromPublic, validateTemplateSteps, validateSubCategoryFlowSteps, resolveCategoryFlowSteps, emptyGuidelineDoc, templateKeyFor, isReviewMonthOpen, linkDocToIndicators, linkedIndicatorsForDoc, linkedIndicatorReminderTargets } from "${ROOT}/src/lib/documents";\n` +
    `export { buildReviewCase, buildReviewCaseForDoc, buildReviewCaseForIndicator, assignCaseReviewer, startAbolishAdminReview, submitCaseToLeader, updateReviewCaseSubmission, canDecideCaseStep, decideCaseStep, requestCaseRevision, addCaseAttachment, currentCaseStepIndex, normalizeReviewCase, resolveExpertAssigneeDefaults, emptyExpertPick, OPEN_REVIEW_CASE_STATUSES } from "${ROOT}/src/lib/reviewCases";\n` +
    `export { buildApprovalScope, resolveStepAssigneeDefaults, stepHasCandidate, findExpertCandidates, findSupervisorForApplicant, findSupervisors } from "${ROOT}/src/lib/orgStructure";\n` +
    `export { resolveReviewFormTemplate, resolveWizardCheckItems, computeWizardProgress, isReviewFormReadyForLeader, V4_WIZARD_STEP_LABELS, WIZARD_STEP_LABELS } from "${ROOT}/src/lib/reviewFormWizard";\n`,
);
await build({
  entryPoints: ["/tmp/review-flow-v4-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/review-flow-v4-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/review-flow-v4-test.cjs")("/tmp/review-flow-v4-test.cjs");

const actor = { id: "9999", name: "提出人" };
const users = [
  { staffId: "1001", name: "陳召集", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward", roles: ["品管組召集人"] }] },
  { staffId: "1015", name: "林副召集", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward", roles: ["品管組副召集人"] }] },
  { staffId: "1016", name: "王幹事", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward", roles: ["品管組執行幹事"] }] },
  { staffId: "1002", name: "王督導", unitCode: "9B", title: "督導", memberships: [] },
  { staffId: "1014", name: "他單位督導", unitCode: "9A", title: "督導", memberships: [] },
  { staffId: "1003", name: "李副主任", unitCode: "9A", title: "副主任", memberships: [] },
  { staffId: "1004", name: "張組長", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward-w1", roles: ["品管組組長"] }] },
  { staffId: "1006", name: "趙組員", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward-w1", roles: ["品管組審查員"] }] },
  { staffId: "1008", name: "吳醫師", unitCode: "9A", title: "主治醫師", memberships: [] },
  { staffId: "1009", name: "鄭教授", unitCode: "9A", title: "教授", memberships: [] },
  { staffId: "1010", name: "周護理師", unitCode: "9A", title: "N4", memberships: [] },
  { staffId: "9999", name: "提出人", unitCode: "9B", title: "護理師", memberships: [] },
];
const groups = [
  { id: "g-ward", name: "照護標準" },
  { id: "g-ward-w1", name: "第一小組", parentGroupId: "g-ward" },
];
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
    reviewGroupId: over.reviewGroupId !== undefined ? over.reviewGroupId : "g-ward",
    reviewWorkGroupId: over.reviewWorkGroupId !== undefined ? over.reviewWorkGroupId : "g-ward-w1",
  };
}

/** v4 修訂鏈預設承接人（與 V4 修訂模板同順序對齊；督導為同單位配對 1002；
 * 派工關為組長 1004；組員關不預填（派工才鎖定）；執行幹事 1016）。 */
function v4Defaults() {
  return [
    { assigneeId: "1008", assigneeName: "吳醫師" },
    { assigneeId: "1009", assigneeName: "鄭教授" },
    { assigneeId: "1002", assigneeName: "王督導" },
    { assigneeId: "1004", assigneeName: "張組長" },
    { assigneeId: "", assigneeName: "" },
    { assigneeId: "1004", assigneeName: "張組長" },
    { assigneeId: "1016", assigneeName: "王幹事" },
    { assigneeId: "1015", assigneeName: "林副召集" },
    { assigneeId: "1001", assigneeName: "陳召集" },
    { assigneeId: "1001", assigneeName: "陳召集" },
  ];
}

function makeCaseV4(kind = "修訂", docOver = {}, options = {}) {
  const doc = makeDoc(docOver);
  const scope = scopeOf(doc);
  const steps = lib.resolveV4TemplateSteps({}, doc.category, doc.subCategory, kind);
  const result = lib.buildReviewCaseForDoc(
    doc,
    kind,
    {
      revisionContent: kind === "修訂" ? (options.revisionContent ?? "修訂內容與理由") : "",
      abolishReason: kind === "廢止" ? "廢止理由" : "",
      submitNote: kind === "審閱" ? "審閱說明" : "",
      impactScope: "全院",
      alternativeDoc: "",
      revisionDiff: [],
    },
    steps,
    { leaderIds: scope.leaderIds, leaderNames: ["張組長"], convenerIds: scope.convenerIds },
    actor,
    [],
    { stepAssigneeDefaults: v4Defaults(), flowVersion: "v4", ...options },
  );
  assert(result.ok, `v4 建案應成功（${kind}）：${result.reason}`);
  return { doc: result.doc, reviewCase: result.reviewCase };
}

function fillContent(reviewCase) {
  const template = lib.resolveReviewFormTemplate("照護標準");
  const formChecklist = template.items.map((item) => ({ id: item.id, checked: true, notApplicable: false }));
  return { ...reviewCase, formChecklist };
}

function attachOne(reviewCase) {
  const added = lib.addCaseAttachment(
    reviewCase,
    { fileName: "送審檔.pdf", fileUrl: "https://example.invalid/送審檔.pdf", stepIndex: -1, action: "提出", size: 1234, mimeType: "application/pdf" },
    actor,
  );
  assert(added.ok, `夾帶檔案應成功：${added.reason}`);
  return added.reviewCase;
}

function decide(reviewCase, index, actorId, over = {}, note = "同意") {
  const scope = scopeOf(makeDoc());
  const result = lib.decideCaseStep(reviewCase, index, actorOf(actorId, over), "核准", note, scope, undefined, users);
  assert(result.ok, `第 ${index + 1} 關核准應成功（${actorId}）：${result.reason}`);
  return result.reviewCase;
}

/* ---------------- 1. v4 公版與白名單 ---------------- */

check("v4 公版：修訂 10 關＝專家1→專家2→督導→組長派工→組員→組長→執行幹事→副召集人→召集人→公告（副主任不在預設鏈）", () => {
  assert(eq(lib.V4_REVISION_TEMPLATE_STEPS.map((s) => `${s.phase}／${s.role}`), [
    "專業審查／專家", "專業審查／專家", "專業審查／督導",
    "行政審查／組長", "行政審查／組員", "行政審查／組長",
    "行政審查／執行幹事", "行政審查／品管組副召集人",
    "行政審查／品管組召集人", "行政審查／品管組召集人",
  ]), "v4 修訂鏈順序不符");
  assert(!lib.V4_REVISION_TEMPLATE_STEPS.some((s) => s.role === "副主任"), "v4 預設鏈不應含副主任");
  assert(lib.V4_APPROVAL_TEMPLATE_STEP_KEYS.includes("行政審查／品管組副召集人"), "v4 白名單應含副召集人");
  assert(lib.V4_APPROVAL_TEMPLATE_STEP_KEYS.includes("行政審查／副主任"), "v4 範本仍可選副主任");
  assert(eq(lib.V4_CREATE_TEMPLATE_STEPS.map((s) => s.role), ["專家", "專家", "督導", "組長", "組員", "組長", "執行幹事", "品管組副召集人", "品管組召集人", "品管組召集人"]), "制定應為 10 關、專家 2 位（v1.89.63 Q2 B）");
  assert(eq(lib.V4_ABOLISH_TEMPLATE_STEPS.map((s) => s.role), ["組長", "執行幹事", "品管組副召集人", "品管組召集人", "品管組召集人"]), "廢止應為行政鏈 only 5 關");
});

check("v4 檢核：缺副召集人／缺第 2 位專家擋下；廢止路徑通過", () => {
  assert(lib.validateSubCategoryFlowSteps(lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS), { flowVersion: "v4" }).ok, "v4 修訂預設應通過");
  const noVice = lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS).map((s) => ({ ...s, enabled: s.role !== "品管組副召集人" }));
  assert(!lib.validateSubCategoryFlowSteps(noVice, { flowVersion: "v4" }).ok, "缺副召集人關應擋下");
  const oneExpert = lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS).map((s, i) => ({ ...s, enabled: i !== 1 }));
  assert(!lib.validateSubCategoryFlowSteps(oneExpert, { flowVersion: "v4" }).ok, "專家只剩一關應擋下");
  assert(lib.validateSubCategoryFlowSteps(lib.cloneTemplateSteps(lib.V4_ABOLISH_TEMPLATE_STEPS), { flowVersion: "v4", kind: "廢止", abolishPath: true }).ok, "廢止 5 關應通過廢止路徑檢核");
  assert(lib.validateSubCategoryFlowSteps(lib.cloneTemplateSteps(lib.V4_CREATE_TEMPLATE_STEPS), { flowVersion: "v4", kind: "制定" }).ok, "制定 10 關應通過制定檢核");
});

/* ---------------- 2. 公版解析（Q8 B） ---------------- */

check("Q8 B：類別自訂模板優先於公版；未自訂依案由取公版", () => {
  const custom = lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS);
  custom.splice(5, 0, { phase: "行政審查", role: "副主任", enabled: true });
  const resolved = lib.resolveV4TemplateSteps({ "照護標準": custom }, "照護標準", "", "修訂");
  assert(resolved.length === 11 && resolved[5].role === "副主任", "類別自訂（公版＋副主任）應優先於公版");
  assert(lib.resolveV4TemplateSteps({}, "照護標準", "", "修訂").length === 10, "未自訂修訂應取公版 10 關");
  assert(lib.resolveV4TemplateSteps({}, "照護標準", "", "制定").length === 10, "未自訂制定應取公版 10 關");
  assert(lib.resolveV4TemplateSteps({}, "照護標準", "", "廢止").length === 5, "未自訂廢止應取公版 5 關");
  assert(eq(lib.deriveCategoryTemplateFromPublic("修訂").map((s) => s.role), lib.V4_REVISION_TEMPLATE_STEPS.map((s) => s.role)), "套用公版應複製修訂鏈");
});

/* ---------------- 3. 指標分開設定不再由解析器讀取（v1.89.66） ---------------- */

check("指標分開設定不再由解析器讀取：舊存值保留，走各類審核流程設定", () => {
  const splitSteps = lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS);
  splitSteps.splice(5, 0, { phase: "行政審查", role: "副主任", enabled: true });
  const settings = {
    categoryFlows: {},
    reviewFlowTemplates: undefined,
    publicTemplates: null,
    indicator: {
      mode: "分開設定",
      splitBy: "依品管組",
      templatesByGroup: { "g-ward": splitSteps },
      templatesBySubCategory: {},
    },
  };
  const resolved = lib.resolveCategoryFlowSteps(settings, "護理指標", "", "修訂");
  assert(resolved.length === 10 && !resolved.some((s) => s.role === "副主任"), "分開設定＋依品管組的自訂模板不應再被讀到，應退回修訂流程模板 10 關");
  const abolish = lib.resolveCategoryFlowSteps(settings, "護理指標", "", "廢止");
  assert(abolish.length === 5, "廢止應退回廢止流程模板 5 關");
});

/* ---------------- 4. Q2 影響範圍刪除 ---------------- */

check("Q2：v4 新案 impactScope 一律空、wizard 不要求、update 忽略舊值", () => {
  const { reviewCase } = makeCaseV4("修訂");
  assert(reviewCase.impactScope === "", "v4 新案 impactScope 應為空（即使傳入全院）");
  assert(reviewCase.flowVersion === "v4", "v4 建案應快照 flowVersion v4");
  const template = lib.resolveReviewFormTemplate("照護標準");
  const fields = lib.resolveWizardCheckItems(template, undefined, "專科");
  const progress = lib.computeWizardProgress({ reviewCase, template, fields, checklist: [], publicSignature: null, subCategory: "專科" });
  assert(progress.steps[0].total === 2 && progress.steps[0].done === 2, "v4 第 1 關只計編號＋主題（2 項皆填即 100%）");
  const updated = lib.updateReviewCaseSubmission(reviewCase, { revisionContent: "改" }, actor);
  assert(updated.ok && updated.reviewCase.impactScope === "", "update 後 impactScope 仍應為空");
});

/* ---------------- 5. Q3 修訂選填 ---------------- */

check("Q3：v4 修訂空修訂內容可建案、可清空；只有廢止必填理由；v3 維持必填", () => {
  const { reviewCase } = makeCaseV4("修訂", {}, { revisionContent: "" });
  assert(reviewCase.revisionContent === "", "v4 修訂空修訂內容應可建案");
  const withContent = makeCaseV4("修訂").reviewCase;
  const cleared = lib.updateReviewCaseSubmission(withContent, { revisionContent: "" }, actor);
  assert(cleared.ok && cleared.reviewCase.revisionContent === "", "v4 修訂內容改為空應可儲存");
  const doc = makeDoc();
  const scope = scopeOf(doc);
  const v3empty = lib.buildReviewCaseForDoc(doc, "修訂",
    { revisionContent: "", abolishReason: "", submitNote: "", impactScope: "", alternativeDoc: "", revisionDiff: [] },
    lib.cloneTemplateSteps(lib.V3_APPROVAL_TEMPLATE_STEPS),
    { leaderIds: scope.leaderIds, leaderNames: ["張組長"], convenerIds: scope.convenerIds },
    actor, [], { flowVersion: "v3" });
  assert(!v3empty.ok, "v3 修訂空修訂內容仍應擋下");
  const v4abolishEmpty = lib.buildReviewCaseForDoc(doc, "廢止",
    { revisionContent: "", abolishReason: "", submitNote: "", impactScope: "", alternativeDoc: "", revisionDiff: [] },
    lib.resolveV4TemplateSteps({}, "照護標準", "", "廢止"),
    { leaderIds: scope.leaderIds, leaderNames: ["張組長"], convenerIds: scope.convenerIds },
    actor, [], { flowVersion: "v4" });
  assert(!v4abolishEmpty.ok, "v4 廢止空廢止理由仍應擋下");
});

/* ---------------- 6. Q4 提出時專家＋夾帶 ---------------- */

check("Q4：v4 送出閘門——缺專家／缺督導／缺附件皆擋下，齊全後直進審核中", () => {
  const { reviewCase } = makeCaseV4("修訂");
  const filled = fillContent(reviewCase);
  const noAttach = lib.submitCaseToLeader(filled, actor);
  assert(!noAttach.ok && noAttach.reason.includes("夾帶"), "無附件應擋下送出");
  const withAttach = attachOne(filled);
  const sent = lib.submitCaseToLeader(withAttach, actor);
  assert(sent.ok && sent.reviewCase.status === "審核中", "專家＋督導＋附件齊全應送出並進審核中");
  // 缺督導配對：督導關留空時擋下。
  const noSupervisor = { ...withAttach, approvalSteps: withAttach.approvalSteps.map((s) => (s.role === "督導" ? { ...s, assigneeId: "", assigneeName: "" } : s)) };
  const blocked = lib.submitCaseToLeader(noSupervisor, actor);
  assert(!blocked.ok && blocked.reason.includes("督導"), "督導未配對應擋下送出");
  // 缺專家：第一位專家留空時擋下。
  const noExpert = { ...withAttach, approvalSteps: withAttach.approvalSteps.map((s, i) => (i === 0 ? { ...s, assigneeId: "", assigneeName: "" } : s)) };
  assert(!lib.submitCaseToLeader(noExpert, actor).ok, "缺第 1 位專家應擋下送出");
});

/* ---------------- 7. Q5 審閱期限月 ---------------- */

check("Q5 B：審閱限期限月——2027/09 擋下、2027/10 整月開放；新文件以制定日為基準", () => {
  const before = lib.isReviewMonthOpen({ lastReviewDate: "2026-10-15", announceDate: "" }, undefined, "2027-09-30");
  assert(!before.allowed && before.dueMonth === "2027-10", "2027/09 尚未到期限月 2027/10");
  const inMonth = lib.isReviewMonthOpen({ lastReviewDate: "2026-10-15", announceDate: "" }, undefined, "2027-10-01");
  assert(inMonth.allowed, "2027/10/01（期限月首日）應開放");
  const late = lib.isReviewMonthOpen({ lastReviewDate: "2026-10-15", announceDate: "" }, undefined, "2027-11-20");
  assert(late.allowed, "逾期後仍可審閱");
  const fresh = lib.isReviewMonthOpen({ lastReviewDate: "", announceDate: "2026-10-05" }, undefined, "2027-09-01");
  assert(!fresh.allowed && fresh.dueMonth === "2027-10", "從未審閱的新文件亦須等到期限月（以制定日計）");
  const noBase = lib.isReviewMonthOpen({ lastReviewDate: "", announceDate: "" }, undefined, "2027-10-01");
  assert(!noBase.allowed, "無基準日不擅自放行");
});

/* ---------------- 8. Q6 文件↔指標對應 ---------------- */

check("Q6 A：文件↔指標對應建立＋提醒只取對應指標負責人", () => {
  const doc = makeDoc();
  const linked = lib.linkDocToIndicators(doc, ["ind-1", "ind-2", "ind-1", "  "]);
  assert(eq(linked.relatedIndicatorIds, ["ind-1", "ind-2"]), "對應建立應去重、去空白");
  const indicators = [
    { id: "ind-1", code: "3-0001", name: "指標一", owners: ["2001", "2002"], ownerNames: ["甲", "乙"] },
    { id: "ind-2", code: "3-0002", name: "指標二", owners: ["2003"], ownerNames: ["丙"] },
    { id: "ind-9", code: "3-0009", name: "無關指標", owners: ["2009"], ownerNames: ["丁"] },
  ];
  const targets = lib.linkedIndicatorReminderTargets(linked, indicators);
  assert(targets.length === 2, "提醒對象只應含 2 支對應指標");
  assert(eq(targets[0].ownerIds, ["2001", "2002"]) && targets[1].ownerIds[0] === "2003", "提醒對象應為對應指標負責人");
  assert(!targets.some((t) => t.indicatorId === "ind-9"), "無關指標負責人不應被提醒");
});

/* ---------------- 9. Q11 督導同單位配對 ---------------- */

check("Q11 A：督導同單位配對——同單位＞同品管組＞全院＞無；建案預設承接人走同單位", () => {
  const applicant = { staffId: "9999", unitCode: "9B", memberships: [] };
  const sameUnit = lib.findSupervisorForApplicant(applicant, users);
  assert(sameUnit.supervisor?.staffId === "1002" && sameUnit.source === "同單位", "申請人 9B 應配對同單位督導 1002");
  const noUnitSupervisor = lib.findSupervisorForApplicant(
    { staffId: "9999", unitCode: "9C", memberships: [{ groupId: "g-ward", roles: ["品管組審查員"] }] },
    users.map((u) => (u.staffId === "1002" ? { ...u, unitCode: "9B", memberships: [{ groupId: "g-ward", roles: ["督導"] }] } : u)),
  );
  assert(noUnitSupervisor.source === "同品管組", "該單位無督導時應 fallback 同品管組督導");
  const none = lib.findSupervisorForApplicant(applicant, users.filter((u) => u.title !== "督導"));
  assert(none.supervisor === null && none.source === "無", "全院無督導時應回無（不擅自指派）");
  // 建案預設承接人：督導關應為同單位 1002（非全院第一位 1014 所在的 9A 順序）。
  const steps = lib.resolveV4TemplateSteps({}, "照護標準", "", "修訂");
  const scope = scopeOf(makeDoc());
  const defaults = lib.resolveStepAssigneeDefaults(steps, { scope, reviewGroupId: "g-ward", reviewWorkGroupId: "g-ward-w1", users, applicant });
  assert(defaults[2].assigneeId === "1002", "督導關預設承接人應為同單位配對的 1002");
  assert(defaults[7].assigneeId === "1015", "副召集人關預設承接人應為該品管組副召集人 1015");
  assert(defaults[6].assigneeId === "1016", "執行幹事關預設承接人應為該品管組執行幹事 1016");
  assert(!defaults[4].assigneeId, "組員關不預填承接人（派工才鎖定）");
});

/* ---------------- 10. Wizard v4 五關 ---------------- */

check("Wizard v4 五關：無民眾簽名獨立關；專業拆 1／2；確認事項不適用規則", () => {
  assert(lib.V4_WIZARD_STEP_LABELS.length === 5, "v4 應為五關");
  assert(eq(lib.V4_WIZARD_STEP_LABELS.map((s) => s.id), ["apply", "confirm", "professional1", "professional2", "admin"]), "v4 五關順序不符");
  const { reviewCase } = makeCaseV4("修訂");
  const template = lib.resolveReviewFormTemplate("照護標準");
  const fields = lib.resolveWizardCheckItems(template, undefined, "專科");
  const progress = lib.computeWizardProgress({ reviewCase, template, fields, checklist: [], publicSignature: null, subCategory: "專科" });
  assert(progress.steps.length === 5, "v4 進度應為五關");
  assert(progress.steps[2].id === "professional1" && progress.steps[2].total === 2, "專業審查1應為 2 位專家");
  assert(progress.steps[3].id === "professional2" && progress.steps[3].total === 1, "專業審查2應為督導 1 關");
  assert(!progress.steps.some((s) => s.id === "public"), "v4 不應有民眾簽名獨立關");
  // 確認事項：非必要項目勾不適用算完成；必要項目（content）勾不適用不算完成。
  const filled = fillContent(reviewCase);
  const ready = lib.isReviewFormReadyForLeader(filled, { template, fields, subCategory: "專科" });
  assert(ready.ready, "確認事項全勾應算完成");
  const naOptional = { ...filled, formChecklist: filled.formChecklist.map((row) => (row.id === "font" ? { ...row, checked: false, notApplicable: true } : row)) };
  assert(lib.isReviewFormReadyForLeader(naOptional, { template, fields, subCategory: "專科" }).ready, "非必要項目勾不適用應算完成");
  const naRequired = { ...filled, formChecklist: filled.formChecklist.map((row) => (row.id === "content" ? { ...row, checked: false, notApplicable: true } : row)) };
  assert(!lib.isReviewFormReadyForLeader(naRequired, { template, fields, subCategory: "專科" }).ready, "必要項目勾不適用不應算完成");
  // 衛教教材：民眾簽名併入確認事項——未簽名時確認事項未完成。
  const eduCase = makeCaseV4("修訂", { category: "衛教教材", subCategory: "" }).reviewCase;
  const eduTemplate = lib.resolveReviewFormTemplate("衛教教材");
  const eduFields = lib.resolveWizardCheckItems(eduTemplate, undefined, "");
  const eduChecklist = eduFields.map((item) => ({ id: item.id, checked: true, notApplicable: false }));
  const eduNoSig = { ...eduCase, formChecklist: eduChecklist };
  const eduProgress = lib.computeWizardProgress({ reviewCase: eduNoSig, template: eduTemplate, fields: eduFields, checklist: eduChecklist, publicSignature: null, subCategory: "" });
  assert(eduProgress.steps[1].pct !== 100, "衛教教材未簽名時確認事項不應 100%（簽名併入本關）");
  const sig = { readerName: "民眾", readDate: "2026-12-09", contentUnderstood: true, wordingUnderstood: true, signerName: "民眾", method: "打字", signedAt: "2026-12-09" };
  const eduWithSig = lib.isReviewFormReadyForLeader({ ...eduNoSig, publicSignature: sig }, { template: eduTemplate, fields: eduFields, subCategory: "" });
  assert(eduWithSig.ready, "衛教教材確認事項全勾＋民眾簽名完成應算完成");
});

/* ---------------- 11. 全程 v4 ---------------- */

check("全程 v4：專家×2→督導→派工→組員→組長→執行幹事→副召集人→召集人→公告，核准生效", () => {
  let item = lib.submitCaseToLeader(attachOne(fillContent(makeCaseV4("修訂").reviewCase)), actor).reviewCase;
  assert(item.status === "審核中", "送出後應為審核中");
  item = decide(item, 0, "1008");
  item = decide(item, 1, "1009");
  item = decide(item, 2, "1002");
  // 派工：組長指派組員。
  const assigned = lib.assignCaseReviewer(item, { id: "1004", name: "張組長" }, { id: "1006", name: "趙組員" }, users);
  assert(assigned.ok, `派工應成功：${assigned.reason}`);
  item = assigned.reviewCase;
  assert(item.approvalSteps[3].decision === "核准", "派工關應已記核准（v1.89.70 派工關執行）");
  assert(item.approvalSteps[4].assigneeId === "1006", "組員關應鎖定被指派者");
  item = decide(item, 4, "1006");
  item = decide(item, 5, "1004");
  item = decide(item, 6, "1016");
  // 副召集人關：只認該品管組副召集人 1015；召集人 1001 不可代審。
  const scope = scopeOf(makeDoc());
  const wrongVice = lib.canDecideCaseStep(item, 7, actorOf("1001"), scope);
  assert(!wrongVice.ok, "召集人不可代審副召集人關");
  item = decide(item, 7, "1015");
  item = decide(item, 8, "1001");
  const announced = lib.decideCaseStep(item, 9, actorOf("1001"), "核准", "", scope, undefined, users);
  assert(announced.ok, `公告關核准應成功：${announced.reason}`);
  item = announced.reviewCase;
  assert(item.status === "核准生效" && item.announceStatus === "已公告", "公告關核准後應核准生效＋已公告");
  // 申請人代勾系統外專家：未具名專家關由申請人代寫可審（v4 Q4）。
  const extCase = makeCaseV4("修訂").reviewCase;
  const extSent = lib.submitCaseToLeader(attachOne(fillContent({ ...extCase, approvalSteps: extCase.approvalSteps.map((s, i) => (i === 0 ? { ...s, assigneeId: "", assigneeName: "" } : s)) })), actor);
  assert(!extSent.ok, "送出時專家未具名仍應擋下（代寫是審查時，不是送出時）");
});

/* ---------------- 12. 舊行為釘住＋廢止 v4 ---------------- */

check("舊行為釘住：未傳 flowVersion 仍為 v3；v3 八關解析不變；廢止 v4 組長收案", () => {
  const doc = makeDoc();
  const scope = scopeOf(doc);
  const v3 = lib.buildReviewCaseForDoc(doc, "修訂",
    { revisionContent: "理由", abolishReason: "", submitNote: "", impactScope: "全院", alternativeDoc: "", revisionDiff: [] },
    lib.cloneTemplateSteps(lib.V3_APPROVAL_TEMPLATE_STEPS),
    { leaderIds: scope.leaderIds, leaderNames: ["張組長"], convenerIds: scope.convenerIds },
    actor, []);
  assert(v3.ok && v3.reviewCase.flowVersion === "v3" && v3.reviewCase.approvalSteps.length === 8, "未傳 flowVersion 的新案仍應為 v3 八關");
  assert(lib.resolveApprovalTemplateSteps({}, "照護標準", "").length === 8, "預設解析仍為 v3 八關");
  const { reviewCase } = makeCaseV4("廢止");
  assert(eq(reviewCase.approvalSteps.map((s) => s.role), ["組長", "執行幹事", "品管組副召集人", "品管組召集人", "品管組召集人"]), "v4 廢止應為 5 關行政鏈");
  const sent = lib.submitCaseToLeader({ ...reviewCase, abolishReason: "廢止理由" }, actor);
  assert(sent.ok && sent.reviewCase.status === "待組長分派", "v4 廢止送出後應待組長分派");
  const started = lib.startAbolishAdminReview(sent.reviewCase, { id: "1004", name: "張組長" });
  assert(started.ok && started.reviewCase.status === "審核中", "v4 廢止組長收案應進審核中");
});

/* ---------------- 13. UI 接線（靜態斷言） ---------------- */

const read = (rel) => readFileSync(resolve(ROOT, rel), "utf8");
const has = (text, sub, msg) => assert(text.includes(sub), msg ?? `缺少：${sub}`);
const lacks = (text, sub, msg) => assert(!text.includes(sub), msg ?? `不應出現：${sub}`);

check("UI：文件頁提出 Modal 修訂選填＋修訂時負責組別唯讀＋無影響範圍欄位", () => {
  const page = read("src/features/DocumentsPage.tsx");
  // v1.89.67：01 區標題依示意圖 1 改為「修訂說明（選填）」（原「修訂內容與理由（選填）」）。
  has(page, "修訂說明（選填）", "文件頁修訂欄應標示選填");
  has(page, "flowVersion: \"v4\"", "文件頁建案應明確傳 v4");
  has(page, "reviewFormGroupId", "文件頁應有負責品管組欄位");
  lacks(page, "setReviewFormImpact", "文件頁不應再有影響範圍 state 寫入");
  has(page, "需要修改對應護理指標", "文件頁應有對應指標勾選");
});

check("UI：指標頁建案走各類帶入流程解析＋修訂選填＋v4", () => {
  const page = read("src/features/IndicatorOverviewPage.tsx");
  has(page, "resolveCategoryFlowSteps", "指標頁建案應走各類帶入流程解析（v1.89.63，未帶入退回獨立流程模板）");
  has(page, "flowVersion: \"v4\"", "指標頁建案應明確傳 v4");
  // v1.89.67：同文件頁，01 區標題改為「修訂說明（選填）」。
  has(page, "修訂說明（選填）", "指標頁修訂欄應標示選填");
  lacks(page, "setReviewFormImpact", "指標頁不應再有影響範圍 state 寫入");
});

check("UI：審核作業 wizard 走 v4 五關＋副召集人回覆對象＋申請人代寫說明", () => {
  const page = read("src/features/MyReviewPage.tsx");
  has(page, "專業審查1", "審核作業應有專業審查1");
  has(page, "專業審查2", "審核作業應有專業審查2");
  has(page, "新流程 v4", "審核作業應標示 v4");
  has(page, "由申請人代寫", "院外專家代寫說明應改為申請人代寫");
});

check("UI：關卡編輯器 v4 白名單含副召集人；獨立流程設定頁套用 v4 模板（v1.89.63：公版區已移出審核設定頁）", () => {
  const editor = read("src/features/ApprovalStepsEditor.tsx");
  has(editor, "品管組副召集人", "關卡編輯器應可新增副召集人關");
  has(editor, "V4_APPROVAL_TEMPLATE_STEPS", "關卡編輯器預設應走 v4 公版");
  const flowSettings = read("src/features/ReviewFlowSettingsPage.tsx");
  // v1.89.63：共通流程模板改由獨立「審核流程設定」頁維護（常數 V4_APPROVAL_TEMPLATE_STEPS 留在 documents.ts 內部）。
  has(flowSettings, "normalizeReviewFlowTemplates", "獨立審核流程設定頁應以 v4 模板為預設（未存過補三個預設模板）");
  has(flowSettings, "ApprovalStepsEditor", "獨立審核流程設定頁應沿用 ApprovalStepsEditor");
  const reviewSettings = read("src/features/ReviewSettingsPage.tsx");
  lacks(reviewSettings, "<h2>審核流程公版</h2>", "審核設定頁不應再有審核流程公版區（v1.89.63 已移除）");
  const docSettings = read("src/features/DocumentSettingsPage.tsx");
  lacks(docSettings, "V4_APPROVAL_TEMPLATE_STEPS", "v1.89.56：文件設定頁不應再有審核關卡編輯（已搬至審核設定）");
  const indSettings = read("src/features/IndicatorSettingsPage.tsx");
  lacks(indSettings, "V4_APPROVAL_TEMPLATE_STEPS", "v1.89.56：指標設定頁不應再有審核關卡編輯（已搬至審核設定）");
});

check("版號：v1.89.70", () => {
  const version = read("src/version.ts");
  has(version, '"1.89.71"', "src/version.ts 應為 1.89.71");
  const pkg = JSON.parse(read("package.json"));
  assert(pkg.version === "1.89.71", "package.json 應為 1.89.71");
});

console.log(`\nPASS ${pass} checks`);
