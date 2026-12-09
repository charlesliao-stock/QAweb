/**
 * QI v1.89.70 流程關卡三欄（使用者 2026-12-09 定案）：
 * 關卡＝關卡名稱＋負責人＋工作（派工／審核／公告，每關一種，公告只能是
 * 最後一關）；負責人維護區整個拿掉（專家除外，其餘直接讀組織人員管理的
 * 角色／職稱清單）；制定／修訂共用流程 10 關、廢止 5 關、審閱 5 關（同廢止、
 * 不走專家）；批次完成審閱由品管組內執行幹事級以上人員執行。
 *
 * 1. 10 關／5 關範本與工作欄位（制定／修訂 10 關、廢止 5 關、審閱 5 關）。
 * 2. 公告只能在最後一關（檢核擋非最後一關的公告、通過最後一關公告）。
 * 3. 派工鎖定組員：派工關執行後下一關組員關鎖定被指派者、不能再換；
 *    派工關本身記核准、直接進下一關。
 * 4. 專家退回回同一關：專家1要求修改→回覆後回到專家1（同一負責人重審）。
 * 5. 日期更新規則：修訂公告修訂日與審閱日同改公告日；僅審閱公告只改審閱日；
 *    制定日永遠不變。
 * 6. 批次審閱權限：執行幹事／副召集人／召集人＋管理員可，組長／組員／
 *    單位召集人不可。
 * 7. 預設 10 關範本還能新增第 11 關（新增關卡負責人下拉有預設值、不設硬上限）。
 * 8. 舊流程直接更換：舊 8 關／4 關流程讀到即升為新 10 關／5 關。
 * 9. 審核通過意見非必填、退回必填；審閱案不走專家檢查即可送出。
 * 10. 版號 1.89.70。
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
  "/tmp/review-flow-work-test.ts",
  `export { V4_REVISION_TEMPLATE_STEPS, V4_CREATE_TEMPLATE_STEPS, V4_ABOLISH_TEMPLATE_STEPS, V4_REVIEW_TEMPLATE_STEPS, cloneTemplateSteps, buildApprovalSteps, resolveV4TemplateSteps, resolvePublicTemplateSteps, v4TemplateStepsForKind, validateTemplateSteps, validateSubCategoryFlowSteps, upgradeLegacyV4FlowSteps, normalizeCategoryFlowSetting, resolveCategoryFlowSteps, effectiveStepWork, effectiveStepNoun, expertDisplayRole, isDispatchStep, isAnnounceStep, isMemberStepRole, formatTemplateStepName, emptyGuidelineDoc, normalizeReviewFlowTemplates, defaultFlowVocabulary } from "${ROOT}/src/lib/documents";\n` +
    `export { buildReviewCaseForDoc, assignCaseReviewer, dispatchCaseStep, submitCaseToLeader, canDecideCaseStep, decideCaseStep, requestCaseRevision, submitCaseReply, addCaseAttachment, currentCaseStepIndex, indicatorStatusAfterCaseEffect, announceDatePatch, normalizeReviewCase } from "${ROOT}/src/lib/reviewCases";\n` +
    `export { buildApprovalScope, canBatchCompleteReview, stepHasCandidate } from "${ROOT}/src/lib/orgStructure";\n` +
    `export { resolveReviewFormTemplate } from "${ROOT}/src/lib/reviewFormWizard";\n`,
);
await build({
  entryPoints: ["/tmp/review-flow-work-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/review-flow-work-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/review-flow-work-test.cjs")(
  "/tmp/review-flow-work-test.cjs",
);

const documentsSrc = readFileSync(resolve(ROOT, "src/lib/documents.ts"), "utf8");
const reviewCasesSrc = readFileSync(resolve(ROOT, "src/lib/reviewCases.ts"), "utf8");
const orgSrc = readFileSync(resolve(ROOT, "src/lib/orgStructure.ts"), "utf8");
const editorSrc = readFileSync(resolve(ROOT, "src/features/ApprovalStepsEditor.tsx"), "utf8");
const vocabSrc = readFileSync(resolve(ROOT, "src/features/FlowVocabularyEditor.tsx"), "utf8");
const settingsSrc = readFileSync(resolve(ROOT, "src/features/ReviewFlowSettingsPage.tsx"), "utf8");
const myReviewSrc = readFileSync(resolve(ROOT, "src/features/MyReviewPage.tsx"), "utf8");
const versionSrc = readFileSync(resolve(ROOT, "src/version.ts"), "utf8");
const packageJson = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8"));

const actor = { id: "9999", name: "提出人" };
const users = [
  { staffId: "1001", name: "陳召集", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward", roles: ["品管組召集人"] }] },
  { staffId: "1015", name: "林副召集", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward", roles: ["品管組副召集人"] }] },
  { staffId: "1016", name: "王幹事", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward", roles: ["品管組執行幹事"] }] },
  { staffId: "1002", name: "王督導", unitCode: "9B", title: "督導", memberships: [] },
  { staffId: "1004", name: "張組長", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward-w1", roles: ["品管組組長"] }] },
  { staffId: "1006", name: "趙組員", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward-w1", roles: ["品管組審查員"] }] },
  { staffId: "1007", name: "錢組員", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward-w1", roles: ["品管組審查員"] }] },
  { staffId: "1008", name: "吳醫師", unitCode: "9A", title: "主治醫師", memberships: [] },
  { staffId: "1009", name: "鄭教授", unitCode: "9A", title: "教授", memberships: [] },
  { staffId: "1010", name: "周護理師", unitCode: "9A", title: "N4", memberships: [] },
  { staffId: "1020", name: "孫單位召集", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward", roles: ["單位召集人"] }] },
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

/** v4 10 關預設承接人（與 V4 修訂模板同順序對齊；督導為同單位配對 1002；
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
    { stepAssigneeDefaults: options.stepAssigneeDefaults ?? v4Defaults(), flowVersion: "v4", ...options },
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

function decide(reviewCase, index, actorId, over = {}, note = "") {
  const scope = scopeOf(makeDoc());
  const result = lib.decideCaseStep(reviewCase, index, actorOf(actorId, over), "核准", note, scope, undefined, users);
  assert(result.ok, `第 ${index + 1} 關核准應成功（${actorId}）：${result.reason}`);
  return result.reviewCase;
}

function submitToLeader(reviewCase) {
  const filled = fillContent(attachOne(reviewCase));
  const result = lib.submitCaseToLeader(
    filled,
    { id: actor.id, name: actor.name, isAdmin: false },
    { ready: true, reasons: [] },
  );
  assert(result.ok, `送出應成功：${result.reason}`);
  return result.reviewCase;
}

/* ---------------- 1. 10 關／5 關範本與工作欄位 ---------------- */

check("10 關範本：制定／修訂共用 10 關，名稱・負責人・工作與定案一致", () => {
  assert(eq(
    lib.V4_REVISION_TEMPLATE_STEPS.map((s) => `${lib.effectiveStepNoun(s)}／${lib.expertDisplayRole(s)}／${lib.effectiveStepWork(s)}`),
    [
      "專業審查／專家1／審核", "專業審查／專家2／審核", "專業審查／督導／審核",
      "行政審查／組長／派工", "行政審查／組員／審核", "行政審查／組長／審核",
      "行政審查／執行幹事／審核", "行政審查／品管組副召集人／審核",
      "行政審查／品管組召集人／審核", "行政審查／品管組召集人／公告",
    ],
  ), "修訂 10 關順序／工作不符");
  assert(eq(lib.V4_CREATE_TEMPLATE_STEPS, lib.V4_REVISION_TEMPLATE_STEPS), "制定應與修訂共用同一份 10 關");
  assert(eq(
    lib.V4_ABOLISH_TEMPLATE_STEPS.map((s) => `${lib.effectiveStepNoun(s)}／${s.role}／${lib.effectiveStepWork(s)}`),
    [
      "行政審查／組長／審核", "行政審查／執行幹事／審核",
      "行政審查／品管組副召集人／審核", "行政審查／品管組召集人／審核",
      "行政審查／品管組召集人／公告",
    ],
  ), "廢止 5 關不符");
  assert(eq(lib.V4_REVIEW_TEMPLATE_STEPS, lib.V4_ABOLISH_TEMPLATE_STEPS), "審閱 5 關應同廢止");
  assert(lib.isDispatchStep(lib.V4_REVISION_TEMPLATE_STEPS[3]), "第 4 關應為派工關");
  assert(lib.isAnnounceStep(lib.V4_REVISION_TEMPLATE_STEPS[9]), "第 10 關應為公告關");
  assert(lib.isMemberStepRole(lib.V4_REVISION_TEMPLATE_STEPS[4].role), "第 5 關應為組員審核關");
  assert(lib.resolveV4TemplateSteps({}, "照護標準", "", "審閱").length === 5, "未自訂審閱應取公版 5 關");
  assert(lib.resolveV4TemplateSteps({}, "照護標準", "", "廢止").length === 5, "未自訂廢止應取公版 5 關");
});

/* ---------------- 2. 公告只能在最後一關 ---------------- */

check("公告只能在最後一關：非最後一關設公告檢核擋下，最後一關公告通過", () => {
  assert(lib.validateTemplateSteps(lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS), "v4").ok, "預設 10 關應通過檢核");
  const early = lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS);
  early[5] = { ...early[5], work: "公告" };
  const bad = lib.validateTemplateSteps(early, "v4");
  assert(!bad.ok && bad.reason.includes("公告"), "第 6 關設公告應擋下");
  const noAnnounce = lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS);
  noAnnounce[9] = { ...noAnnounce[9], work: "審核" };
  const bad2 = lib.validateTemplateSteps(noAnnounce, "v4");
  assert(!bad2.ok, "最後一關不是公告應擋下");
  assert(lib.formatTemplateStepName(lib.V4_REVISION_TEMPLATE_STEPS[9], 9) === "第 10 關 · 行政審查 · 品管組召集人 · 公告", "公告關顯示應含工作");
});

/* ---------------- 3. 派工鎖定組員 ---------------- */

check("派工鎖定組員：派工關執行後組員關鎖定被指派者、直接進下一關", () => {
  const { reviewCase } = makeCaseV4("修訂");
  // 走完專家1、專家2、督導（意見可空，通過非必填）
  let c = submitToLeader(reviewCase);
  c = decide(c, 0, "1008", {}, "");
  c = decide(c, 1, "1009", {}, "");
  c = decide(c, 2, "1002", {}, "");
  assert(lib.currentCaseStepIndex(c) === 3, "督導通過後應輪到第 4 關派工關");
  assert(lib.isDispatchStep(c.approvalSteps[3]), "第 4 關應為派工關");
  assert(!c.approvalSteps[4].assigneeId, "派工前組員關應無承接人");
  const dispatched = lib.assignCaseReviewer(
    c,
    { id: "1004", name: "張組長" },
    { id: "1006", name: "趙組員" },
    users,
  );
  assert(dispatched.ok, `組長派工應成功：${dispatched.reason}`);
  const next = dispatched.reviewCase;
  assert(next.approvalSteps[3].decision === "核准", "派工關本身應記核准");
  assert(next.approvalSteps[4].assigneeId === "1006", "組員關應鎖定被指派者趙組員");
  assert(lib.currentCaseStepIndex(next) === 4, "派工完成應直接進下一關（組員審核）");
  // 組員關鎖定：再指派另一人應擋下（同一案一人一角、組員關已有承接人）
  const again = lib.assignCaseReviewer(
    next,
    { id: "1004", name: "張組長" },
    { id: "1007", name: "錢組員" },
    users,
  );
  assert(!again.ok, "組員關已鎖定被指派者，不可再換人");
  // 派工關直接呼叫 dispatchCaseStep 亦同
  const direct = lib.dispatchCaseStep(
    c,
    { id: "1004", name: "張組長" },
    { id: "1007", name: "錢組員" },
    users,
  );
  assert(direct.ok && direct.reviewCase.approvalSteps[4].assigneeId === "1007", "dispatchCaseStep 應鎖定被指派者");
});

/* ---------------- 4. 專家退回回同一關 ---------------- */

check("專家退回回同一關：專家1要求修改→回覆後回到專家1重審", () => {
  const { reviewCase } = makeCaseV4("修訂");
  let c = submitToLeader(reviewCase);
  const req = lib.requestCaseRevision(c, 0, actorOf("1008"), "申請人", "請補充文獻", scopeOf(makeDoc()));
  assert(req.ok, `專家1要求修改應成功：${req.reason}`);
  const returned = req.reviewCase;
  assert(returned.status === "待回覆", "要求修改後狀態應為待回覆");
  assert(returned.replyPending?.returnStepIndex === 0, "回覆後應回到第 1 關（專家1）");
  assert(returned.approvalSteps[0].decision === "待審核", "專家1關應重置待審");
  const replied = lib.submitCaseReply(returned, actor, "已補充文獻");
  assert(replied.ok, `申請人回覆應成功：${replied.reason}`);
  assert(lib.currentCaseStepIndex(replied.reviewCase) === 0, "回覆後應回到專家1重審");
  assert(replied.reviewCase.approvalSteps[0].assigneeId === "1008", "重審負責人仍為專家1本人");
  // 組長要求修改亦回到自己的關（不再回到組員審核關）
  let c2 = submitToLeader(makeCaseV4("修訂").reviewCase);
  c2 = decide(c2, 0, "1008", {}, "");
  c2 = decide(c2, 1, "1009", {}, "");
  c2 = decide(c2, 2, "1002", {}, "");
  // 派工關由組長執行（組員審核由趙組員執行）
  const d = lib.assignCaseReviewer(c2, { id: "1004", name: "張組長" }, { id: "1006", name: "趙組員" }, users);
  assert(d.ok, `派工應成功：${d.reason}`);
  let c3 = decide(d.reviewCase, 4, "1006", {}, "");
  const reqLeader = lib.requestCaseRevision(c3, 5, actorOf("1004"), "申請人", "請補充說明", scopeOf(makeDoc()));
  assert(reqLeader.ok, `組長要求修改應成功：${reqLeader.reason}`);
  assert(reqLeader.reviewCase.replyPending?.returnStepIndex === 5, "組長要求修改應回到組長自己的關（第 6 關）");
});

/* ---------------- 5. 日期更新規則 ---------------- */

check("日期更新規則：修訂公告修訂日＋審閱日同改；審閱公告只改審閱日；制定日不變", () => {
  const approvedAt = "2026-12-09";
  const rev = lib.indicatorStatusAfterCaseEffect({ type: "revise", approvedAt }, "啟用");
  assert(rev.lastRevisionDate === approvedAt && rev.lastReviewDate === approvedAt, "修訂應同時更新修訂日與審閱日");
  const review = lib.indicatorStatusAfterCaseEffect({ type: "review", approvedAt }, "啟用");
  assert(review.lastReviewDate === approvedAt && !review.lastRevisionDate, "審閱應只更新審閱日");
  const patchRev = lib.announceDatePatch("修訂", approvedAt);
  assert(patchRev.lastRevisionDate === approvedAt && patchRev.lastReviewDate === approvedAt, "修訂公告 patch 應含兩日");
  const patchReview = lib.announceDatePatch("審閱", approvedAt);
  assert(!patchReview.lastRevisionDate && patchReview.lastReviewDate === approvedAt, "審閱公告 patch 應只含審閱日");
  const patchCreate = lib.announceDatePatch("制定", approvedAt);
  assert(!patchCreate.lastRevisionDate && !patchCreate.lastReviewDate, "制定不應經此 patch 改日期");
  // 制定案建案：制定日只在初版核准時寫入（announceDatePatch 不碰制定日）
  assert(documentsSrc.includes("制定日"), "文件應載明制定日規則");
});

/* ---------------- 6. 批次審閱權限 ---------------- */

check("批次審閱權限：執行幹事級以上＋管理員可，組長／組員／單位召集人不可", () => {
  assert(lib.canBatchCompleteReview({ isAdmin: true }), "管理員可批次審閱");
  assert(lib.canBatchCompleteReview({ roles: ["品管組執行幹事"] }), "品管組執行幹事可批次審閱");
  assert(lib.canBatchCompleteReview({ roles: ["品管組副召集人"] }), "品管組副召集人可批次審閱");
  assert(lib.canBatchCompleteReview({ roles: ["品管組召集人"] }), "品管組召集人可批次審閱");
  assert(lib.canBatchCompleteReview({ title: "執行幹事" }), "職稱執行幹事可批次審閱");
  assert(!lib.canBatchCompleteReview({ roles: ["品管組組長"] }), "組長不可批次審閱");
  assert(!lib.canBatchCompleteReview({ roles: ["品管組審查員"] }), "組員不可批次審閱");
  assert(!lib.canBatchCompleteReview({ roles: ["單位召集人"] }), "單位召集人不可批次審閱");
  assert(!lib.canBatchCompleteReview({ roles: [] }), "無角色不可批次審閱");
  assert(orgSrc.includes("canBatchCompleteReview"), "orgStructure 應提供批次審閱權限函式");
});

/* ---------------- 7. 預設 10 關還能新增第 11 關 ---------------- */

check("預設 10 關還能新增第 11 關：新增關卡負責人下拉有預設值、不設硬上限", () => {
  const steps = lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS);
  // 第 11 關插在公告關之前（公告只能是最後一關）。
  const eleventh = { phase: "行政審查", role: "副主任", work: "審核", enabled: true };
  const grown = [...steps.slice(0, 9), eleventh, steps[9]];
  assert(lib.validateTemplateSteps(grown, "v4").ok, "10 關＋副主任第 11 關應通過檢核");
  assert(grown.length === 11, "應為 11 關");
  const afterAnnounce = [...steps, eleventh];
  assert(!lib.validateTemplateSteps(afterAnnounce, "v4").ok, "第 11 關加在公告之後應擋下（公告只能是最後一關）");
  assert(editorSrc.includes("effectiveAddAssignee"), "編輯器新增關卡應有負責人預設值（effectiveAddAssignee）");
  assert(editorSrc.includes("assigneeOptions"), "編輯器負責人應讀組織角色／職稱清單（assigneeOptions）");
  assert(!/disabled=\{!effectiveAddNoun \|\| !addAssignee\}/.test(editorSrc), "新增按鈕不應再以未選負責人為停用條件");
  assert(editorSrc.includes("工作"), "編輯器每關應有工作欄位");
  assert(!vocabSrc.includes("負責人</h5>") && !vocabSrc.includes("addAssignee"), "維護區應已拿掉負責人整區");
  assert(settingsSrc.includes("10 關"), "設定頁文案應為 10 關");
});

/* ---------------- 8. 舊流程直接更換 ---------------- */

check("舊流程直接更換：舊 8 關／4 關流程讀到即升為新 10 關／5 關", () => {
  const old8 = [
    { phase: "專業審查", role: "專家", enabled: true },
    { phase: "專業審查", role: "專家", enabled: true },
    { phase: "專業審查", role: "督導", enabled: true },
    { phase: "行政審查", role: "組員審核", enabled: true },
    { phase: "行政審查", role: "組長", enabled: true },
    { phase: "行政審查", role: "品管組副召集人", enabled: true },
    { phase: "行政審查", role: "品管組召集人", enabled: true },
    { phase: "行政審查", role: "公告", enabled: true },
  ];
  const upgraded = lib.upgradeLegacyV4FlowSteps(old8);
  assert(upgraded.length === 10, "舊 8 關應升為 10 關");
  assert(lib.isDispatchStep(upgraded[3]) && upgraded[3].role === "組長", "升級後第 4 關應為組長派工關");
  assert(upgraded[4].role === "組員", "升級後第 5 關負責人應為組員");
  assert(lib.isAnnounceStep(upgraded[9]), "升級後最後一關應為公告關");
  const old4 = [
    { phase: "行政審查", role: "組長", enabled: true },
    { phase: "行政審查", role: "品管組副召集人", enabled: true },
    { phase: "行政審查", role: "品管組召集人", enabled: true },
    { phase: "行政審查", role: "公告", enabled: true },
  ];
  const upgradedAbolish = lib.upgradeLegacyV4FlowSteps(old4);
  assert(upgradedAbolish.length === 5, "舊 4 關廢止應升為 5 關");
  assert(upgradedAbolish[1].role === "執行幹事", "升級後第 2 關應為執行幹事");
  const custom = lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS);
  custom.splice(5, 0, { phase: "行政審查", role: "副主任", work: "審核", enabled: true });
  assert(lib.upgradeLegacyV4FlowSteps(custom).length === 11, "自訂 11 關流程不應被升級改寫");
});

/* ---------------- 9. 通過意見非必填、退回必填；審閱不走專家 ---------------- */

check("通過意見非必填、退回必填；審閱案不走專家檢查即可送出", () => {
  const { reviewCase } = makeCaseV4("修訂");
  let c = submitToLeader(reviewCase);
  // 通過時意見為空應成功（舊版會擋）
  c = decide(c, 0, "1008", {}, "");
  assert(c.approvalSteps[0].decision === "核准", "通過意見為空應核准成功");
  // 退回時意見為空應擋下
  const scope = scopeOf(makeDoc());
  const ret = lib.decideCaseStep(c, 1, actorOf("1009"), "退回", "", scope, undefined, users);
  assert(!ret.ok && ret.reason.includes("退回"), "退回意見為空應擋下");
  // 審閱案：無專家、無附件亦可送出（走 5 關短流程）
  const reviewCase2 = makeCaseV4("審閱", {}, { stepAssigneeDefaults: [
    { assigneeId: "1004", assigneeName: "張組長" },
    { assigneeId: "1016", assigneeName: "王幹事" },
    { assigneeId: "1015", assigneeName: "林副召集" },
    { assigneeId: "1001", assigneeName: "陳召集" },
    { assigneeId: "1001", assigneeName: "陳召集" },
  ] });
  assert(reviewCase2.reviewCase.approvalSteps.length === 5, "審閱案應為 5 關");
  assert(!reviewCase2.reviewCase.approvalSteps.some((s) => s.role === "專家"), "審閱案不應含專家關");
  const submitted = lib.submitCaseToLeader(
    fillContent(reviewCase2.reviewCase),
    { id: actor.id, name: actor.name, isAdmin: false },
    { ready: true, reasons: [] },
  );
  assert(submitted.ok, `審閱案無專家／無附件應可送出：${submitted.reason}`);
  // 審核工作台：派工關分支與公告關工作判斷
  assert(myReviewSrc.includes("isDispatchStep(currentStep)"), "審核工作台應有派工關分支");
  assert(myReviewSrc.includes("isAnnounceStep(currentStep)"), "審核工作台公告關應以工作判斷");
  assert(myReviewSrc.includes("完成派工"), "審核工作台派工關應有完成派工按鈕");
  assert(myReviewSrc.includes("通過時非必填"), "審核意見欄位應標示通過時非必填");
});

/* ---------------- 10. 版號 ---------------- */

check("版號 1.89.70", () => {
  assert(versionSrc.includes('"1.89.71"'), "src/version.ts 應為 1.89.71");
  assert(packageJson.version === "1.89.71", "package.json 應為 1.89.71");
});

console.log(`\nAll ${pass} checks passed.`);
