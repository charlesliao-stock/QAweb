/**
 * 審查表：提交後編輯＋每關預設承接人斷言測試（2026-12-06，v1.89.39 未升版）：
 * 計畫檔 review_form_edit_next_step_plan.md §4.1／§4.2，定案點 D1–D12 採計畫建議預設值。
 * 2026-12-06 審查流程改版 v2 後，本檔釘住 v1 舊流程相容路徑（LEGACY 六關＋flowVersion v1），
 * 因本檔斷言含組長關預設承接人、下一關組長送關檢查等 v1 專屬行為；
 * 新案預設 v2 五關／待完成內容見 test-v1.89.39-review-flow-v2。
 *
 * 1. 提交後編輯 updateReviewCaseSubmission：五欄全開（D1）、窗口沿用 canEditForm（D2）、
 *    已核准關不重走（D3，只留 history）、不通知（D4）、退回案不可改（D5）。
 * 2. 模板預設承接人：DocumentApprovalTemplateStep.defaultAssigneeId／Name、
 *    normalize 解析、buildApprovalSteps 快照（模板優先於組織推導；審查員關不帶預設）。
 * 3. 組織即時推導 resolveStepAssigneeDefaults（D6 預設值）：組長／召集人／執行幹事取
 *    負責組小組第一位；督導／副主任取職稱含該名者第一位；審查員不推導。
 * 4. 送關檢查 decideCaseStep（D10 硬擋／D11 舊案以現行資格邏輯為準）：核准時下一關
 *    無具名指派且無候選人即擋下；最後一關不檢查；退回不檢查；users 未傳不檢查。
 * 5. 一人具名制（D7）：有關具名指派時只認被指派者一人（管理員除外）。
 * 6. 退回上一關 returnCaseStepToPrevious（D8 語義 (a)）：上一關重置待審、
 *    狀態維持審核中、不動主檔、不計整案退回次數。
 * 7. 接線（靜態）：待我審核頁、子類設定頁、文件／指標提出端。
 */
import { createRequire } from "node:module";
import { writeFileSync, readFileSync, readdirSync } from "node:fs";
import { resolve, join } from "node:path";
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
  "/tmp/review-form-edit-assignee-test.ts",
  `export { buildReviewCaseForDoc, assignCaseReviewer, assignCaseStepAssignee, decideCaseStep, returnCaseStepToPrevious, updateReviewCaseSubmission, currentCaseStepIndex, normalizeReviewCase } from "${ROOT}/src/lib/reviewCases";\n` +
    `export { emptyGuidelineDoc, cloneTemplateSteps, LEGACY_APPROVAL_TEMPLATE_STEPS, buildApprovalSteps, normalizeDocumentApprovalSettings, DEFAULT_APPROVAL_TEMPLATE_STEPS } from "${ROOT}/src/lib/documents";\n` +
    `export { buildApprovalScope, resolveStepAssigneeDefaults, stepHasCandidate, findSupervisors, findDeputyDirectors } from "${ROOT}/src/lib/orgStructure";\n`,
);
await build({
  entryPoints: ["/tmp/review-form-edit-assignee-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/review-form-edit-assignee-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/review-form-edit-assignee-test.cjs")("/tmp/review-form-edit-assignee-test.cjs");

const actor = { id: "9999", name: "提出人" };
const users = [
  { staffId: "1001", name: "陳召集", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward", roles: ["品管組召集人"] }] },
  { staffId: "1002", name: "王督導", unitCode: "9A", title: "督導", memberships: [] },
  { staffId: "1009", name: "周督導", unitCode: "9A", title: "督導", memberships: [] },
  { staffId: "1003", name: "李副主任", unitCode: "9A", title: "副主任", memberships: [] },
  { staffId: "1004", name: "張組長", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward-w1", roles: ["品管組組長"] }] },
  { staffId: "1008", name: "陳組長", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward-w1", roles: ["品管組組長"] }] },
  { staffId: "1005", name: "林幹事", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward", roles: ["品管組執行幹事"] }] },
  { staffId: "1006", name: "趙組員", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward-w1", roles: ["品管組審查員"] }] },
  { staffId: "1007", name: "錢組員", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward-w1", roles: ["品管組審查員"] }] },
];
const usersWithoutLeader = users.filter((u) => u.staffId !== "1004" && u.staffId !== "1008");
const usersWithoutSupervisor = users.filter((u) => u.staffId !== "1002" && u.staffId !== "1009");
const scopeOf = (doc, list = users) => lib.buildApprovalScope(doc, list);
const actorOf = (id, over = {}) => ({
  id,
  name: users.find((u) => u.staffId === id)?.name ?? id,
  roles: over.roles ?? [],
  title: over.title ?? users.find((u) => u.staffId === id)?.title ?? "",
  isAdmin: over.isAdmin ?? false,
});

function makeDoc(over = {}) {
  const base = lib.emptyGuidelineDoc();
  return {
    ...base,
    id: over.id ?? "gd-test",
    code: over.code ?? "TEST-001",
    name: over.name ?? "測試文件",
    category: "照護標準",
    subCategory: "專科",
    ownerUnit: "9B",
    ownerId: "9998",
    ownerName: "負責人",
    version: "v1.0",
    announceDate: over.announceDate ?? "2024-01-15",
    lastRevisionDate: over.lastRevisionDate ?? "2024-01-15",
    lastReviewDate: over.lastReviewDate ?? "2024-01-15",
    nextReviewDate: over.nextReviewDate ?? "",
    status: over.status ?? "正式",
    reviewGroupId: "g-ward",
    reviewWorkGroupId: "g-ward-w1",
    ...over,
  };
}

function makeCase(kind = "修訂", opts = {}) {
  const doc = makeDoc();
  const scope = scopeOf(doc);
  // v1 相容路徑：舊六關模板＋flowVersion v1（組長關、待指派初值）。
  const steps = opts.templateSteps ?? lib.cloneTemplateSteps(lib.LEGACY_APPROVAL_TEMPLATE_STEPS);
  const defaults =
    opts.withDefaults === false
      ? undefined
      : lib.resolveStepAssigneeDefaults(steps, {
          scope,
          reviewGroupId: doc.reviewGroupId,
          reviewWorkGroupId: doc.reviewWorkGroupId,
          users,
        });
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
    steps,
    { leaderIds: scope.leaderIds, leaderNames: ["張組長"], convenerIds: scope.convenerIds },
    actor,
    [],
    defaults ? { stepAssigneeDefaults: defaults, flowVersion: "v1" } : { flowVersion: "v1" },
  );
  assert(result.ok, `建案應成功（${kind}）：${result.reason}`);
  return { doc: result.doc, reviewCase: result.reviewCase };
}

/** 指派審查員並核准第 1 關，回到審核中、目前待審為第 2 關（督導）。
 * assignList 供指派用（須含組長），decideList 供核准／送關檢查用（可受限，測擋下用）。 */
function approveReviewer(reviewCase, assignList = users, decideList = assignList) {
  const doc = makeDoc();
  const scope = scopeOf(doc, decideList);
  const assigned = lib.assignCaseReviewer(
    reviewCase,
    { id: "1004", name: "張組長" },
    { id: "1006", name: "趙組員" },
    assignList,
  );
  assert(assigned.ok, `指派審查員應成功：${assigned.reason}`);
  const decided = lib.decideCaseStep(
    assigned.reviewCase,
    0,
    actorOf("1006"),
    "核准",
    "同意",
    scope,
    undefined,
    decideList,
  );
  assert(decided.ok, `審查員核准應成功：${decided.reason}`);
  return decided.reviewCase;
}

/* ---------------- 1. 提交後編輯 ---------------- */

check("提交後編輯：五欄全開、覆寫正確、history 列出實際改動欄位名", () => {
  const { reviewCase } = makeCase("修訂");
  const result = lib.updateReviewCaseSubmission(
    reviewCase,
    { revisionContent: "新修訂內容", impactScope: "9A 病房", alternativeDoc: "ALT-001" },
    { id: "9999", name: "提出人" },
  );
  assert(result.ok, `提出人編輯應成功：${result.reason}`);
  assert(result.reviewCase.revisionContent === "新修訂內容", "修訂內容應更新");
  assert(result.reviewCase.impactScope === "9A 病房", "影響範圍應更新");
  assert(result.reviewCase.alternativeDoc === "ALT-001", "替代文件應更新");
  assert(result.reviewCase.submitNote === "", "未傳欄位應不變");
  const last = result.reviewCase.history[result.reviewCase.history.length - 1];
  assert(
    last.action === "更新申請內容（修訂內容、影響範圍、替代文件）",
    `history 應列出改動欄位，實為「${last.action}」`,
  );
});

check("提交後編輯：管理員可改、非提出人非管理員擋下、結案擋下、無變更擋下", () => {
  const { reviewCase } = makeCase("修訂");
  const byAdmin = lib.updateReviewCaseSubmission(
    reviewCase,
    { impactScope: "全院" },
    { id: "0001", name: "管理員", isAdmin: true },
  );
  // 影響範圍本已為「全院」，無變更應擋下（管理員身分本身不擋）。
  assert(byAdmin.ok === false && byAdmin.reason.includes("沒有要更新"), "無變更應擋下");
  const byAdmin2 = lib.updateReviewCaseSubmission(
    reviewCase,
    { impactScope: "9B 病房" },
    { id: "0001", name: "管理員", isAdmin: true },
  );
  assert(byAdmin2.ok, `管理員編輯應成功：${byAdmin2.reason}`);
  const byOther = lib.updateReviewCaseSubmission(
    reviewCase,
    { impactScope: "9B 病房" },
    { id: "1004", name: "張組長" },
  );
  assert(byOther.ok === false && byOther.reason.includes("只有提出人或管理員"), "非提出人非管理員應擋下");
  const closed = lib.updateReviewCaseSubmission(
    { ...reviewCase, status: "核准生效" },
    { impactScope: "9B 病房" },
    { id: "9999", name: "提出人" },
  );
  assert(closed.ok === false && closed.reason.includes("已結案"), "結案後不可再改");
  const returned = lib.updateReviewCaseSubmission(
    { ...reviewCase, status: "退回" },
    { impactScope: "9B 病房" },
    { id: "9999", name: "提出人" },
  );
  assert(returned.ok === false, "退回案維持終端狀態、不可編輯（D5）");
});

check("提交後編輯：修訂案修訂內容不可改為空、廢止案廢止理由不可改為空", () => {
  const revision = makeCase("修訂").reviewCase;
  const emptyRevision = lib.updateReviewCaseSubmission(
    revision,
    { revisionContent: "   " },
    { id: "9999", name: "提出人" },
  );
  assert(emptyRevision.ok === false, "修訂內容改為空應擋下");
  const abolish = makeCase("廢止").reviewCase;
  const emptyAbolish = lib.updateReviewCaseSubmission(
    abolish,
    { abolishReason: "" },
    { id: "9999", name: "提出人" },
  );
  assert(emptyAbolish.ok === false, "廢止理由改為空應擋下");
  const okAbolish = lib.updateReviewCaseSubmission(
    abolish,
    { abolishReason: "新廢止理由" },
    { id: "9999", name: "提出人" },
  );
  assert(okAbolish.ok && okAbolish.reviewCase.abolishReason === "新廢止理由", "廢止理由改為非空應成功");
});

/* ---------------- 2. 模板預設承接人 ---------------- */

check("模板預設承接人：buildApprovalSteps 快照進關卡；審查員關模板預設被忽略", () => {
  const steps = lib.cloneTemplateSteps(lib.LEGACY_APPROVAL_TEMPLATE_STEPS);
  steps[0].defaultAssigneeId = "1006";
  steps[0].defaultAssigneeName = "趙組員";
  steps[1].defaultAssigneeId = "1002";
  steps[1].defaultAssigneeName = "王督導";
  const built = lib.buildApprovalSteps(steps, undefined, "v1");
  assert(built.length === 6, "應建出六關");
  assert(!built[0].assigneeId, "審查員關維持組長指派，模板預設承接人應被忽略");
  assert(built[1].assigneeId === "1002" && built[1].assigneeName === "王督導", "督導關應帶入模板預設承接人");
  assert(built[1].decision === "待審核", "快照關卡仍為待審核");
});

check("模板預設承接人：模板優先於組織推導；關閉的關不錯位對齊", () => {
  const steps = lib.cloneTemplateSteps(lib.LEGACY_APPROVAL_TEMPLATE_STEPS);
  steps[1].defaultAssigneeId = "1009";
  steps[1].defaultAssigneeName = "周督導";
  steps[2].enabled = false; // 組長關關閉
  const derived = lib.resolveStepAssigneeDefaults(steps, {
    scope: scopeOf(makeDoc()),
    reviewGroupId: "g-ward",
    reviewWorkGroupId: "g-ward-w1",
    users,
  });
  const built = lib.buildApprovalSteps(steps, derived, "v1");
  const byRole = Object.fromEntries(built.map((s) => [s.role, s]));
  assert(byRole["督導"].assigneeId === "1009", "模板有填時應優先於組織推導（周督導，非王督導）");
  assert(!byRole["組長"], "關閉的組長關不應建出");
  assert(byRole["執行幹事"].assigneeId === "1005", "關閉關之後的關仍應對齊正確的推導值（執行幹事＝林幹事）");
  assert(byRole["品管組召集人"].assigneeId === "1001", "召集人應為陳召集");
});

check("模板預設承接人：normalize 解析（職編＋姓名齊全才收）、缺一視為未設定", () => {
  const normalized = lib.normalizeDocumentApprovalSettings({
    templates: {
      "照護標準": [
        { phase: "專業審查", role: "督導", enabled: true, defaultAssigneeId: "1002", defaultAssigneeName: "王督導" },
        { phase: "行政審查", role: "組長", enabled: true, defaultAssigneeId: "1004" },
      ],
    },
    reviewFormFields: {},
    review: {},
    subCategories: {},
  });
  const steps = normalized.templates["照護標準"];
  assert(steps[0].defaultAssigneeId === "1002", "齊全的預設承接人應解析保留");
  assert(!steps[1].defaultAssigneeId, "只有職編、缺姓名時應視為未設定");
});

/* ---------------- 3. 組織即時推導 ---------------- */

check("組織推導（D6 預設值）：組長／召集人／執行幹事取負責組小組第一位；督導／副主任取職稱第一位；審查員留空", () => {
  const scope = scopeOf(makeDoc());
  const defaults = lib.resolveStepAssigneeDefaults(lib.cloneTemplateSteps(lib.LEGACY_APPROVAL_TEMPLATE_STEPS), {
    scope,
    reviewGroupId: "g-ward",
    reviewWorkGroupId: "g-ward-w1",
    users,
  });
  const byRole = {};
  lib.cloneTemplateSteps(lib.LEGACY_APPROVAL_TEMPLATE_STEPS).forEach((step, i) => {
    byRole[step.role] = defaults[i];
  });
  assert(byRole["審查員"].assigneeId === "", "審查員不推導（維持組長指派）");
  assert(byRole["督導"].assigneeId === "1002", "督導應為職稱含督導的第一位（王督導）");
  assert(byRole["組長"].assigneeId === "1004", "組長應為負責小組組長第一位（張組長）");
  assert(byRole["執行幹事"].assigneeId === "1005", "執行幹事應為負責品管組執行幹事第一位（林幹事）");
  assert(byRole["品管組召集人"].assigneeId === "1001", "召集人應為負責品管組召集人第一位（陳召集）");
  assert(byRole["副主任"].assigneeId === "1003", "副主任應為職稱含副主任的第一位（李副主任）");
  assert(lib.findSupervisors(users).map((u) => u.staffId).join(",") === "1002,1009", "findSupervisors 應列出兩位督導");
  assert(lib.findDeputyDirectors(users).map((u) => u.staffId).join(",") === "1003", "findDeputyDirectors 應列出副主任");
});

check("建案寫入預設承接人：各關 assignee 快照、stepAssigneeIds 收齊（規則層放行依據）", () => {
  const { reviewCase } = makeCase("修訂");
  const byRole = Object.fromEntries(reviewCase.approvalSteps.map((s) => [s.role, s]));
  assert(byRole["督導"].assigneeId === "1002", "建案督導關應有預設承接人");
  assert(byRole["組長"].assigneeId === "1004", "建案組長關應有預設承接人");
  assert(byRole["副主任"].assigneeId === "1003", "建案副主任關應有預設承接人");
  assert(!byRole["審查員"].assigneeId, "建案審查員關應無預設承接人");
  for (const id of ["1001", "1002", "1003", "1004", "1005"]) {
    assert(reviewCase.stepAssigneeIds.includes(id), `stepAssigneeIds 應含 ${id}`);
  }
  assert(!reviewCase.stepAssigneeIds.includes("1006"), "stepAssigneeIds 不應含尚未指派的審查員");
});

/* ---------------- 4. 送關檢查 ---------------- */

check("送關檢查：下一關無具名且無候選人時硬擋核准（D10）、不寫入", () => {
  // 舊案語義：不帶預設承接人（withDefaults false），下一關組長在 scope 與 users 皆無人。
  const { reviewCase } = makeCase("修訂", { withDefaults: false });
  const inReview = approveReviewer(reviewCase, users, usersWithoutLeader);
  const scope = scopeOf(makeDoc(), usersWithoutLeader);
  assert(scope.leaderIds.length === 0, "無組長名單的 scope 應為空");
  const blocked = lib.decideCaseStep(
    inReview,
    1,
    actorOf("1002"),
    "核准",
    "同意",
    scope,
    undefined,
    usersWithoutLeader,
  );
  assert(blocked.ok === false, "下一關組長無人應擋下核准");
  assert(blocked.reason.includes("下一關") && blocked.reason.includes("組長"), `原因應指明下一關組長，實為「${blocked.reason}」`);
  assert(blocked.reviewCase === undefined, "被擋下時不應回傳新案");
});

check("送關檢查：下一關有候選人時放行；users 未傳時不檢查（舊呼叫端不卡死）", () => {
  const { reviewCase } = makeCase("修訂", { withDefaults: false });
  const inReview = approveReviewer(reviewCase);
  const scope = scopeOf(makeDoc());
  const allowed = lib.decideCaseStep(inReview, 1, actorOf("1002"), "核准", "同意", scope, undefined, users);
  assert(allowed.ok, `下一關組長有候選人應放行：${allowed.reason}`);
  const noUsers = lib.decideCaseStep(inReview, 1, actorOf("1002"), "核准", "同意", scope);
  assert(noUsers.ok, "users 未傳時不檢查、不擋核准");
  const noSupervisor = lib.stepHasCandidate({ role: "督導" }, scope, usersWithoutSupervisor);
  assert(noSupervisor === false, "無督導候選人時 stepHasCandidate 應為 false");
  assert(lib.stepHasCandidate({ role: "督導" }, scope, undefined) === true, "users 未傳時 stepHasCandidate 不擋");
});

check("送關檢查：最後一關不檢查下一關（全關核准生效＋effect）；退回不檢查", () => {
  const { reviewCase } = makeCase("修訂");
  let current = approveReviewer(reviewCase);
  const scope = scopeOf(makeDoc());
  const order = ["1002", "1004", "1005", "1001", "1003"];
  let last;
  order.forEach((id, i) => {
    const result = lib.decideCaseStep(current, i + 1, actorOf(id), "核准", "同意", scope, undefined, users);
    assert(result.ok, `第 ${i + 2} 關核准應成功：${result.reason}`);
    last = result;
    current = result.reviewCase;
  });
  assert(last.reviewCase.status === "核准生效", "全部核准應為核准生效");
  assert(last.effect && last.effect.type === "revision", "修訂案應回傳 revision effect");
  // 退回不檢查下一關：督導關退回，即使下一關組長無人也不擋。
  const fresh = approveReviewer(makeCase("修訂", { withDefaults: false }).reviewCase, users, usersWithoutLeader);
  const returned = lib.decideCaseStep(
    fresh,
    1,
    actorOf("1002"),
    "退回",
    "內容需修正",
    scopeOf(makeDoc(), usersWithoutLeader),
    undefined,
    usersWithoutLeader,
  );
  assert(returned.ok && returned.reviewCase.status === "退回", "退回不檢查下一關承接人");
});

/* ---------------- 5. 一人具名制 ---------------- */

check("一人具名制（D7）：有關具名指派時，非被指派者即使角色／職稱相符也不可代審", () => {
  const { reviewCase } = makeCase("修訂", { withDefaults: false });
  const inReview = approveReviewer(reviewCase);
  // 手動指定督導關承接人為王督導（D9），再由另一位督導周督導嘗試決定。
  const assigned = lib.assignCaseStepAssignee(inReview, 1, "1002", "王督導", { id: "0001", name: "管理員" });
  assert(assigned.ok, `手動指定承接人應成功：${assigned.reason}`);
  assert(assigned.reviewCase.stepAssigneeIds.includes("1002"), "手動指定後 stepAssigneeIds 應收進承接人");
  const scope = scopeOf(makeDoc());
  const byOther = lib.decideCaseStep(assigned.reviewCase, 1, actorOf("1009"), "核准", "同意", scope, undefined, users);
  assert(byOther.ok === false && byOther.reason.includes("已指派"), "非被指派的督導應被擋下");
  const byAssignee = lib.decideCaseStep(assigned.reviewCase, 1, actorOf("1002"), "核准", "同意", scope, undefined, users);
  assert(byAssignee.ok, `被指派者本人應可核准：${byAssignee.reason}`);
  // 組長關同理：預設承接人為張組長，另一位組長陳組長不可代審。
  const withDefaults = makeCase("修訂").reviewCase;
  let current = approveReviewer(withDefaults);
  current = lib.decideCaseStep(current, 1, actorOf("1002"), "核准", "同意", scope, undefined, users).reviewCase;
  const leaderOther = lib.decideCaseStep(current, 2, actorOf("1008"), "核准", "同意", scope, undefined, users);
  assert(leaderOther.ok === false && leaderOther.reason.includes("已指派"), "非被指派的組長應被擋下");
});

/* ---------------- 6. 退回上一關 ---------------- */

check("退回上一關（D8 (a)）：上一關重置待審、保留承接人、狀態維持審核中、不計整案退回次數", () => {
  const { reviewCase } = makeCase("修訂");
  let current = approveReviewer(reviewCase);
  const scope = scopeOf(makeDoc());
  current = lib.decideCaseStep(current, 1, actorOf("1002"), "核准", "同意", scope, undefined, users).reviewCase;
  assert(lib.currentCaseStepIndex(current) === 2, "核准兩關後目前待審應為第 3 關（組長）");
  const result = lib.returnCaseStepToPrevious(current, 2, actorOf("1004"), "督導意見需補充", scope);
  assert(result.ok, `退回上一關應成功：${result.reason}`);
  const next = result.reviewCase;
  assert(next.status === "審核中", "退回上一關後狀態應維持審核中");
  assert(next.approvalSteps[0].decision === "核准", "第 1 關（審查員）應維持核准");
  assert(next.approvalSteps[1].decision === "待審核", "上一關（督導）應重置為待審核");
  assert(next.approvalSteps[1].assigneeId === "1002", "上一關承接人應保留");
  assert(next.approvalSteps[1].decidedBy === undefined, "上一關簽核人應清除");
  assert(next.returnCount === 0, "退回上一關不計入整案退回次數");
  assert(next.lastReturnReason === "", "退回上一關不寫入整案 lastReturnReason");
  const last = next.history[next.history.length - 1];
  assert(last.action.includes("退回上一關"), `history 應記退回上一關，實為「${last.action}」`);
  assert(lib.currentCaseStepIndex(next) === 1, "退回後目前待審應回到第 2 關（督導）");
  // 上一關可重新核准，流程繼續。
  const redo = lib.decideCaseStep(next, 1, actorOf("1002"), "核准", "已補充", scope, undefined, users);
  assert(redo.ok && lib.currentCaseStepIndex(redo.reviewCase) === 2, "上一關重新核准後應回到第 3 關");
});

check("退回上一關閘門：第一關無上一關、非決定者、原因空白、上一關未核准皆擋下", () => {
  const { reviewCase } = makeCase("修訂");
  const scope = scopeOf(makeDoc());
  const inReview = approveReviewer(reviewCase);
  const first = lib.returnCaseStepToPrevious(inReview, 0, actorOf("1006"), "原因", scope);
  assert(first.ok === false, "第一關退回上一關應擋下");
  const byNonDecider = lib.returnCaseStepToPrevious(
    lib.decideCaseStep(inReview, 1, actorOf("1002"), "核准", "同意", scope, undefined, users).reviewCase,
    2,
    actorOf("1006"),
    "原因",
    scope,
  );
  assert(byNonDecider.ok === false, "非當前關決定者應擋下");
  const noReason = lib.returnCaseStepToPrevious(
    lib.decideCaseStep(inReview, 1, actorOf("1002"), "核准", "同意", scope, undefined, users).reviewCase,
    2,
    actorOf("1004"),
    "   ",
    scope,
  );
  assert(noReason.ok === false && noReason.reason.includes("原因"), "原因空白應擋下");
  // 上一關未核准：手造第 1 關 decision 為「退回」的案，目前待審第 2 關。
  const odd = lib.normalizeReviewCase("rc-odd", {
    kind: "修訂",
    status: "審核中",
    targetKind: "文件",
    targetId: "gd-test",
    targetCode: "TEST-001",
    targetName: "測試文件",
    approvalSteps: [
      { phase: "專業審查", role: "審查員", decision: "退回" },
      { phase: "專業審查", role: "督導", decision: "待審核" },
    ],
    submittedBy: "9999",
  });
  const notApproved = lib.returnCaseStepToPrevious(odd, 1, actorOf("1002"), "原因", scope);
  assert(notApproved.ok === false, "上一關未核准時應擋下");
});

/* ---------------- 7. 接線（靜態） ---------------- */

check("接線：待我審核頁含提交後編輯、退回上一關、手動指定承接人、送關檢查", () => {
  const myReview = readFileSync(join(ROOT, "src/features/MyReviewPage.tsx"), "utf8");
  for (const needle of [
    "updateReviewCaseSubmission",
    "saveSubmission",
    "儲存申請內容",
    "returnCaseStepToPrevious",
    "退回上一關",
    "assignStepAssignee",
    "指定承接人",
    "承接人職編",
    "尚未指定承接人",
  ]) {
    assert(myReview.includes(needle), `待我審核頁應含「${needle}」`);
  }
  assert(!myReview.includes("assignExpert"), "舊專家指派入口應已改為通用承接人指定");
  assert(!myReview.includes("expertAssignId"), "舊專家指派 state 應已移除");
});

check("接線：子類設定頁不再編輯每關預設承接人（Q4 B 舊編輯器已移除）；提出端建案仍以組織推導帶入預設承接人", () => {
  const settings = readFileSync(join(ROOT, "src/features/SubCategoryFlowSettings.tsx"), "utf8");
  // v1.89.47（Q4 B）：舊子類流程編輯器已移除，預設承接人不再由設定頁編輯，
  // 改由組織推導（resolveStepAssigneeDefaults）帶入建案。
  for (const needle of ["defaultAssigneeId", "defaultAssigneeCandidates"]) {
    assert(!settings.includes(needle), `子類設定頁不應再含「${needle}」（舊編輯器已移除）`);
  }
  assert(settings.includes("儲存負責小組設定"), "子類設定頁應保留六類方塊（只設定負責小組）");
  const docs = readFileSync(join(ROOT, "src/features/DocumentsPage.tsx"), "utf8");
  const overview = readFileSync(join(ROOT, "src/features/IndicatorOverviewPage.tsx"), "utf8");
  for (const [name, text] of [["文件管理頁", docs], ["指標總覽頁", overview]]) {
    assert(text.includes("resolveStepAssigneeDefaults"), `${name} 應以組織推導補預設承接人`);
    assert(text.includes("stepAssigneeDefaults"), `${name} 應把預設承接人帶入建案`);
  }
  const reviewCases = readFileSync(join(ROOT, "src/lib/reviewCases.ts"), "utf8");
  assert(reviewCases.includes("returnCaseStepToPrevious"), "reviewCases 應匯出退回上一關");
  assert(reviewCases.includes("updateReviewCaseSubmission"), "reviewCases 應匯出提交後編輯");
  assert(!reviewCases.includes("computeWizardProgress"), "核准閘門仍不引用 wizard 進度（未擅改硬擋）");
});

console.log(`\nPASS ${pass} checks`);
