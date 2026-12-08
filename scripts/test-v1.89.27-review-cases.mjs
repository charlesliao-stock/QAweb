/**
 * 審查表案斷言測試（2026-12-06，v1.89.27 第二批：審查表／派工／備註；
 * 2026-12-06 改依示意圖七階：提出申請＋審查員→督導→組長→執行幹事→召集人→副主任；
 * 2026-12-06 審查流程改版 v2 後，本檔釘住 v1 舊流程相容路徑（LEGACY 六關＋flowVersion v1），
 * 新案預設 v2 五關／待完成內容見 test-v1.89.39-review-flow-v2）：
 * 計畫檔 doc_indicator_reorg_impl_plan.md §3（七階依示意圖）、§4、§5、§8。
 *
 * 1. 審查表案建立：待指派、七階為提出申請＋六關審核（審查員→督導→組長→執行幹事→召集人→副主任）。
 * 2. 提出三分流：修訂／廢止／審閱送出後文件只改送審中（廢止不直接生效），重複提案擋下。
 * 3. 待指派→指派→審核中：組長指派一位組員（Q10 A），指派前審查員關不開放。
 * 4. 審查員關收緊：有指派只認 assigneeId、無指派無人可審；無綁定舊檔維持現況。
 * 5. 七階走完：全部核准→核准生效＋effect（修訂）；退回須填原因、整鏈重置、文件狀態恢復。
 * 6. 每年審閱到期日：lastReviewDate＋間隔重算（無則制定日期），不再讀 nextReviewDate。
 * 7. 備註多筆：清單只顯示最後一筆，歷史保留。
 * 8. 接線（靜態）：審核作業頁＋導覽、操作選單三分流、到期提出按鈕、規則層。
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
  "/tmp/review-cases-test.ts",
  `export { buildReviewCase, buildReviewCaseForDoc, assignCaseReviewer, assignCaseStepAssignee, canDecideCaseStep, currentCaseStepIndex, decideCaseStep, docStatusAfterCaseReturn, isCasePendingFor, openReviewCaseForTarget, REVIEW_CASE_STATUSES } from "${ROOT}/src/lib/reviewCases";\n` +
  `export { emptyGuidelineDoc, cloneTemplateSteps, LEGACY_APPROVAL_TEMPLATE_STEPS, DEFAULT_APPROVAL_TEMPLATE_STEPS, V3_APPROVAL_TEMPLATE_STEPS, canDecideStep, reviewDueDates, DEFAULT_DOCUMENT_REVIEW_SETTINGS, addDocNote, docNoteSummary } from "${ROOT}/src/lib/documents";\n` +
  `export { buildApprovalScope } from "${ROOT}/src/lib/orgStructure";\n`,
);
await build({
  entryPoints: ["/tmp/review-cases-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/review-cases-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/review-cases-test.cjs")("/tmp/review-cases-test.cjs");

const actor = { id: "9999", name: "提出人" };
const users = [
  { staffId: "1001", name: "陳召集", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward", roles: ["品管組召集人"] }] },
  { staffId: "1004", name: "張組長", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward-w1", roles: ["品管組組長"] }] },
  { staffId: "1006", name: "趙組員", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward-w1", roles: ["品管組審查員"] }] },
  { staffId: "1007", name: "錢組員", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward-w1", roles: ["品管組審查員"] }] },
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

function makeCase(kind = "修訂") {
  const doc = makeDoc();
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
    lib.cloneTemplateSteps(lib.LEGACY_APPROVAL_TEMPLATE_STEPS),
    { leaderIds: scope.leaderIds, leaderNames: ["張組長"], convenerIds: scope.convenerIds },
    actor,
    [],
    { flowVersion: "v1" },
  );
  assert(result.ok, `建案應成功（${kind}）：${result.reason}`);
  return { doc: result.doc, reviewCase: result.reviewCase };
}

/* ---------------- 1. 審查表案建立 ---------------- */

check("審查表案建立：狀態待指派、七階為提出申請＋六關審核（示意圖順序）", () => {
  const { reviewCase } = makeCase("修訂");
  assert(reviewCase.status === "待指派", `新案狀態應為待指派，實為 ${reviewCase.status}`);
  assert(reviewCase.approvalSteps.length === 6, `七階應為提出申請＋6 關審核，實為 ${reviewCase.approvalSteps.length} 關`);
  assert(
    JSON.stringify(reviewCase.approvalSteps.map((s) => s.role)) ===
      JSON.stringify(["審查員", "督導", "組長", "執行幹事", "品管組召集人", "副主任"]),
    "六關順序應為 審查員→督導→組長→執行幹事→召集人→副主任（示意圖第 2–7 階）",
  );
  assert(reviewCase.approvalSteps.every((s) => s.decision === "待審核"), "新案各關皆應為待審核");
  assert(reviewCase.targetCode === "TEST-001" && reviewCase.targetName === "測試文件", "對象應帶文件編號＋名稱");
  assert(reviewCase.reviewGroupId === "g-ward" && reviewCase.reviewWorkGroupId === "g-ward-w1", "負責組／小組應由文件自動帶入");
  assert(JSON.stringify(reviewCase.leaderIds) === JSON.stringify(["1004"]), "組長應為該小組組長 1004");
  assert(reviewCase.revisionOfVersion === "v1.0", "修訂案應記舊版版號 v1.0");
  assert(reviewCase.docStatusBefore === "正式", "應記提出前狀態為正式");
});

/* ---------------- 2. 提出三分流 ---------------- */

check("提出修訂：文件只改送審中（不直接生效），修訂內容寫進案內", () => {
  const { doc, reviewCase } = makeCase("修訂");
  assert(doc.status === "送審中", `修訂提出後文件應為送審中，實為 ${doc.status}`);
  assert(doc.revisionOfVersion === "v1.0", "修訂提出後應記舊版版號");
  assert(reviewCase.revisionContent === "修訂內容與理由", "修訂內容與理由應寫進案內");
});

check("提出廢止：文件只改送審中，不直接改廢止", () => {
  const { doc, reviewCase } = makeCase("廢止");
  assert(doc.status === "送審中", `廢止提出後文件應為送審中（不可直接生效），實為 ${doc.status}`);
  assert(doc.status !== "廢止", "廢止提出後文件不可直接變廢止");
  assert(reviewCase.abolishReason === "廢止理由", "廢止理由應寫進案內");
  assert(reviewCase.kind === "廢止", "案由應為廢止");
});

check("提出審閱：文件改送審中，審閱案即審查表案的一種", () => {
  const { doc, reviewCase } = makeCase("審閱");
  assert(doc.status === "送審中", `審閱提出後文件應為送審中，實為 ${doc.status}`);
  assert(reviewCase.kind === "審閱" && reviewCase.submitNote === "審閱說明", "審閱案應帶審閱說明");
});

check("重複提案擋下：同一文件已有進行中案件不可再提", () => {
  const doc = makeDoc();
  const scope = scopeOf(doc);
  const first = lib.buildReviewCaseForDoc(doc, "修訂", { revisionContent: "理由", abolishReason: "", submitNote: "", impactScope: "", alternativeDoc: "", revisionDiff: [] }, lib.cloneTemplateSteps(lib.LEGACY_APPROVAL_TEMPLATE_STEPS), { leaderIds: scope.leaderIds, leaderNames: ["張組長"], convenerIds: scope.convenerIds }, actor, [], { flowVersion: "v1" });
  assert(first.ok && first.reviewCase, "第一次提案應成功");
  const second = lib.buildReviewCaseForDoc(first.doc, "審閱", { revisionContent: "", abolishReason: "", submitNote: "說明", impactScope: "", alternativeDoc: "", revisionDiff: [] }, lib.cloneTemplateSteps(lib.LEGACY_APPROVAL_TEMPLATE_STEPS), { leaderIds: scope.leaderIds, leaderNames: ["張組長"], convenerIds: scope.convenerIds }, actor, [first.reviewCase], { flowVersion: "v1" });
  assert(second.ok === false && second.reason.includes("進行中"), "已有進行中案件時應擋下重複提案");
});

check("提出驗證：修訂未填理由、廢止未填理由皆擋下", () => {
  const doc = makeDoc();
  const scope = scopeOf(doc);
  const noReason = lib.buildReviewCaseForDoc(doc, "修訂", { revisionContent: "  ", abolishReason: "", submitNote: "", impactScope: "", alternativeDoc: "", revisionDiff: [] }, lib.cloneTemplateSteps(lib.LEGACY_APPROVAL_TEMPLATE_STEPS), { leaderIds: scope.leaderIds, leaderNames: [], convenerIds: scope.convenerIds }, actor, [], { flowVersion: "v1" });
  assert(noReason.ok === false, "修訂未填內容與理由應擋下");
  const noAbolishReason = lib.buildReviewCaseForDoc(doc, "廢止", { revisionContent: "", abolishReason: "", submitNote: "", impactScope: "", alternativeDoc: "", revisionDiff: [] }, lib.cloneTemplateSteps(lib.LEGACY_APPROVAL_TEMPLATE_STEPS), { leaderIds: scope.leaderIds, leaderNames: [], convenerIds: scope.convenerIds }, actor, [], { flowVersion: "v1" });
  assert(noAbolishReason.ok === false, "廢止未填理由應擋下");
});

/* ---------------- 3. 待指派→指派→審核中 ---------------- */

check("組長指派審查員：待指派→審核中，審查員關寫入具名指派", () => {
  const { reviewCase } = makeCase("修訂");
  const result = lib.assignCaseReviewer(reviewCase, { id: "1004", name: "張組長" }, { id: "1006", name: "趙組員" }, users);
  assert(result.ok, `組長指派應成功：${result.reason}`);
  assert(result.reviewCase.status === "審核中", `指派完成應改審核中，實為 ${result.reviewCase.status}`);
  const reviewerStep = result.reviewCase.approvalSteps.find((s) => s.role === "審查員");
  assert(reviewerStep.assigneeId === "1006" && reviewerStep.assigneeName === "趙組員", "審查員關應寫入被指派者");
  assert(result.reviewCase.assignedReviewerId === "1006", "案內應記被指派審查員");
});

check("指派驗證（Q10 A）：非組長、非組員、自己指派皆擋下", () => {
  const { reviewCase } = makeCase("修訂");
  const notLeader = lib.assignCaseReviewer(reviewCase, { id: "1006", name: "趙組員" }, { id: "1007", name: "錢組員" }, users);
  assert(notLeader.ok === false && notLeader.reason.includes("組長"), "非組長指派應擋下");
  const notMember = lib.assignCaseReviewer(reviewCase, { id: "1004", name: "張組長" }, { id: "9999", name: "外人" }, users);
  assert(notMember.ok === false && notMember.reason.includes("組員"), "被指派者非組員應擋下");
  const selfAssign = lib.assignCaseReviewer(reviewCase, { id: "1004", name: "張組長" }, { id: "1004", name: "張組長" }, users);
  assert(selfAssign.ok === false && /組員|兼任/.test(selfAssign.reason), `自己指派自己（Q4 C）應擋下，實為 ${JSON.stringify(selfAssign)}`);
});

check("審核作業輪到誰：待指派只列組長（與管理員），組員不列", () => {
  const { reviewCase } = makeCase("修訂");
  const scope = scopeOf(makeDoc());
  assert(lib.isCasePendingFor(reviewCase, actorOf("1004"), scope) === true, "組長應看到待指派案件（收案）");
  assert(lib.isCasePendingFor(reviewCase, actorOf("1006"), scope) === false, "組員不應看到待指派案件");
  assert(lib.isCasePendingFor(reviewCase, actorOf("0001", { isAdmin: true }), scope) === true, "管理員應看到待指派案件");
});

/* ---------------- 4. 審查員關收緊 ---------------- */

check("審查員關收緊（文件 canDecideStep）：有指派只認 assigneeId、無指派無人可審", () => {
  const base = lib.emptyGuidelineDoc();
  const doc = {
    ...base,
    id: "gd-test",
    code: "TEST-001",
    name: "測試文件",
    status: "送審中",
    submittedBy: "9999",
    submittedByName: "送審者",
    ownerId: "9998",
    ownerName: "負責人",
    reviewGroupId: "g-ward",
    reviewWorkGroupId: "g-ward-w1",
    approvalSteps: [
      { phase: "專業審查", role: "審查員", decision: "待審核" },
      { phase: "專業審查", role: "督導", decision: "待審核" },
      { phase: "行政審查", role: "組長", decision: "待審核" },
      { phase: "行政審查", role: "執行幹事", decision: "待審核" },
      { phase: "行政審查", role: "品管組召集人", decision: "待審核" },
      { phase: "行政審查", role: "副主任", decision: "待審核" },
    ],
  };
  const scope = scopeOf(doc);
  const noAssignee = lib.canDecideStep(doc, 0, actorOf("1006"), scope);
  assert(noAssignee.ok === false && noAssignee.reason.includes("尚未指派"), `無指派時無人可審（組員亦不可），實為 ${JSON.stringify(noAssignee)}`);
  const assigned = { ...doc, approvalSteps: doc.approvalSteps.map((s, i) => (i === 0 ? { ...s, assigneeId: "1006", assigneeName: "趙組員" } : s)) };
  assert(lib.canDecideStep(assigned, 0, actorOf("1006"), scope).ok === true, "有指派時被指派者可審");
  const other = lib.canDecideStep(assigned, 0, actorOf("1007"), scope);
  assert(other.ok === false && other.reason.includes("已指派"), "有指派時其他組員不可審");
});

check("審查員關收緊：無綁定舊檔維持現況（認角色名），以免舊案卡死", () => {
  const base = lib.emptyGuidelineDoc();
  const doc = {
    ...base,
    id: "gd-old",
    code: "OLD-001",
    name: "舊文件",
    status: "送審中",
    submittedBy: "9999",
    submittedByName: "送審者",
    ownerId: "9998",
    ownerName: "負責人",
    reviewGroupId: "",
    reviewWorkGroupId: "",
    approvalSteps: [
      { phase: "專業審查", role: "審查員", decision: "待審核" },
      { phase: "專業審查", role: "督導", decision: "待審核" },
      { phase: "行政審查", role: "組長", decision: "待審核" },
      { phase: "行政審查", role: "執行幹事", decision: "待審核" },
      { phase: "行政審查", role: "品管組召集人", decision: "待審核" },
      { phase: "行政審查", role: "副主任", decision: "待審核" },
    ],
  };
  assert(lib.buildApprovalScope(doc, users) === undefined, "無綁定 scope 須為 undefined");
  const legacy = lib.canDecideStep(doc, 0, actorOf("1008", { roles: ["審查員"] }), undefined);
  assert(legacy.ok === true, "舊檔無綁定時認角色名應可審（維持現況）");
});

check("審查表案未指派前無人可審：待指派狀態下 canDecideCaseStep 全擋", () => {
  const { reviewCase } = makeCase("修訂");
  const scope = scopeOf(makeDoc());
  const gate = lib.canDecideCaseStep(reviewCase, 0, actorOf("2001"), scope);
  assert(gate.ok === false && gate.reason.includes("待指派"), "待指派時無人可審，應提示先指派");
});

/* ---------------- 5. 七階走完 ---------------- */

function assignedCase(kind = "修訂") {
  const { reviewCase } = makeCase(kind);
  const result = lib.assignCaseReviewer(reviewCase, { id: "1004", name: "張組長" }, { id: "1006", name: "趙組員" }, users);
  assert(result.ok, `指派應成功：${result.reason}`);
  return result.reviewCase;
}

function approveAll(reviewCase) {
  const scope = scopeOf(makeDoc());
  let current = reviewCase;
  // 第 1 關審查員已由組長指派（assignedCase），被指派者核准
  const first = lib.decideCaseStep(current, 0, actorOf("1006"), "核准", "同意", scope);
  assert(first.ok, `審查員核准應成功：${first.reason}`);
  current = first.reviewCase;
  const steps = [
    [1, actorOf("1011", { title: "督導" })],
    [2, actorOf("1004")],
    [3, actorOf("1013", { roles: ["品管組執行幹事"] })],
    [4, actorOf("1001")],
    [5, actorOf("1012", { title: "副主任" })],
  ];
  let effect;
  for (const [index, stepActor] of steps) {
    const decided = lib.decideCaseStep(current, index, stepActor, "核准", "同意", scope);
    assert(decided.ok, `第 ${index + 1} 關核准應成功：${decided.reason}`);
    current = decided.reviewCase;
    if (decided.effect) effect = decided.effect;
  }
  return { current, effect };
}

check("七階走完：全部核准→核准生效＋修訂 effect（核准後才生效）", () => {
  const { current, effect } = approveAll(assignedCase("修訂"));
  assert(current.status === "核准生效", `全部核准後應為核准生效，實為 ${current.status}`);
  assert(effect && effect.type === "revision", "修訂案 effect 應為 revision");
  assert(effect.revisionOfVersion === "v1.0", "effect 應帶舊版版號供升版");
  assert(effect.approvedAt !== "", "effect 應帶核准日");
  assert(current.approvalSteps.every((s) => s.decision === "核准"), "六關皆應為核准");
});

check("七階走完：審閱案 effect 為 review（核准後更新審閱日期）", () => {
  const { current, effect } = approveAll(assignedCase("審閱"));
  assert(current.status === "核准生效", "審閱案全部核准後應為核准生效");
  assert(effect && effect.type === "review", "審閱案 effect 應為 review");
});

check("七階走完：廢止案 effect 為 abolish（核准後才改廢止）", () => {
  const { current, effect } = approveAll(assignedCase("廢止"));
  assert(current.status === "核准生效", "廢止案全部核准後應為核准生效");
  assert(effect && effect.type === "abolish" && effect.abolishReason === "廢止理由", "廢止案 effect 應為 abolish 且帶廢止理由");
});

check("退回：原因必填、整鏈重置、文件狀態恢復（修訂退回草稿）", () => {
  const scope = scopeOf(makeDoc());
  let current = assignedCase("修訂");
  const approved = lib.decideCaseStep(current, 0, actorOf("1006"), "核准", "同意", scope);
  assert(approved.ok, "審查員核准應成功");
  current = approved.reviewCase;
  const noReason = lib.decideCaseStep(current, 1, actorOf("1011", { title: "督導" }), "退回", "", scope);
  assert(noReason.ok === false && noReason.reason.includes("原因"), "退回未填原因應擋下");
  const returned = lib.decideCaseStep(current, 1, actorOf("1011", { title: "督導" }), "退回", "內容不完整", scope);
  assert(returned.ok, `退回應成功：${returned.reason}`);
  assert(returned.reviewCase.status === "退回", "退回後狀態應為退回");
  assert(returned.reviewCase.approvalSteps.every((s) => s.decision === "待審核"), "退回後整鏈應重置為待審核");
  assert(returned.reviewCase.returnCount === 1, "退回次數應為 1");
  assert(lib.docStatusAfterCaseReturn(returned.reviewCase) === "草稿", "修訂退回後文件應恢復為草稿");
  const reviewReturned = lib.docStatusAfterCaseReturn({ ...returned.reviewCase, kind: "審閱", docStatusBefore: "正式" });
  assert(reviewReturned === "正式", "審閱退回後文件應恢復為提出前狀態（正式）");
});

check("審核作業輪到誰：審核中只列目前待審關卡可決定者", () => {
  const scope = scopeOf(makeDoc());
  const current = assignedCase("修訂");
  // 目前第 1 關為審查員（已指派給 1006）：只有被指派者輪到，組長／其他組員不輪到，管理員可
  assert(lib.isCasePendingFor(current, actorOf("1006"), scope) === true, "被指派的審查員應輪到");
  assert(lib.isCasePendingFor(current, actorOf("1007"), scope) === false, "未被指派的組員不輪到");
  assert(lib.isCasePendingFor(current, actorOf("1004"), scope) === false, "組長在審查員關不輪到");
  assert(lib.isCasePendingFor(current, actorOf("0001", { isAdmin: true }), scope) === true, "管理員可決定任何關卡");
});

check("進行中案件查詢：openReviewCaseForTarget 只找待指派／審核中", () => {
  const { reviewCase } = makeCase("修訂");
  assert(lib.openReviewCaseForTarget("gd-test", [reviewCase])?.id === reviewCase.id, "待指派案件應找得到");
  assert(lib.openReviewCaseForTarget("gd-other", [reviewCase]) === null, "其他文件應找不到");
  const done = { ...reviewCase, status: "核准生效" };
  assert(lib.openReviewCaseForTarget("gd-test", [done]) === null, "已核准生效不算進行中");
});

/* ---------------- 6. 每年審閱到期日重算 ---------------- */

check("每年審閱到期日：lastReviewDate＋間隔重算，不再讀 nextReviewDate", () => {
  const doc = makeDoc({ lastReviewDate: "2024-01-15", announceDate: "2024-01-15", nextReviewDate: "2026-12-20" });
  const dates = lib.reviewDueDates(doc, lib.DEFAULT_DOCUMENT_REVIEW_SETTINGS);
  assert(dates.annualDue === "2025-01-15", `每年審閱到期應為 2025-01-15（審閱日＋12 個月），實為 ${dates.annualDue}`);
  const noReview = lib.reviewDueDates(makeDoc({ lastReviewDate: "", announceDate: "2024-01-15", nextReviewDate: "" }), lib.DEFAULT_DOCUMENT_REVIEW_SETTINGS);
  assert(noReview.annualDue === "2025-01-15", `無審閱日期時應以制定日期＋12 個月，實為 ${noReview.annualDue}`);
  const sixMonths = lib.reviewDueDates(doc, { ...lib.DEFAULT_DOCUMENT_REVIEW_SETTINGS, annualReviewMonths: 6 });
  assert(sixMonths.annualDue === "2024-07-15", `間隔改 6 個月應為 2024-07-15，實為 ${sixMonths.annualDue}`);
  assert(dates.revisionDue === "2027-01-15", "修訂到期仍為修訂日期＋36 個月");
});

/* ---------------- 7. 備註多筆 ---------------- */

check("備註多筆：新增不覆寫，清單只顯示最後一筆", () => {
  const doc = makeDoc();
  assert(lib.docNoteSummary(doc) === "—", "無備註時清單應顯示 —");
  const first = lib.addDocNote(doc, "第一筆備註", actor);
  assert(first.ok && first.doc.notes.length === 1, "第一筆應寫入");
  assert(lib.docNoteSummary(first.doc) === "第一筆備註", "只有一筆時清單顯示該筆");
  const second = lib.addDocNote(first.doc, "第二筆較長的備註文字", actor);
  assert(second.ok && second.doc.notes.length === 2, "第二筆應附加、不覆寫第一筆");
  assert(second.doc.notes[0].text === "第一筆備註", "歷史第一筆應保留");
  assert(lib.docNoteSummary(second.doc) === "第二筆較長的備註文字", "清單只顯示最後一筆");
  const blank = lib.addDocNote(second.doc, "   ", actor);
  assert(blank.ok === false, "空白備註應擋下");
});

/* ---------------- 8. 接線（靜態） ---------------- */

check("審核作業頁＋導覽接線：新頁、PageId、權限鍵、頁首文案、側邊欄與手機更多選單", () => {
  const page = readFileSync(resolve(ROOT, "src/features/MyReviewPage.tsx"), "utf8");
  assert(page.includes("審核作業") && page.includes("指派審查員") && page.includes("核准生效"), "審核作業頁應含看審查表／指派／核准生效");
  assert(page.includes("applyEffect") && page.includes("docStatusAfterCaseReturn"), "核准生效應套用 effect、退回應恢復文件狀態");
  const types = readFileSync(resolve(ROOT, "src/types.ts"), "utf8");
  assert(types.includes('"my-review"'), "PageId 應含 my-review");
  const perms = readFileSync(resolve(ROOT, "src/lib/permissions.ts"), "utf8");
  assert(perms.includes('"my-review": "page.documents"'), "審核作業應沿用文件管理權限鍵（不新增權限鍵）");
  const ui = readFileSync(resolve(ROOT, "src/components/ui.tsx"), "utf8");
  assert(ui.includes('"my-review"'), "PAGE_COPY 應含 my-review 頁首文案");
  const app = readFileSync(resolve(ROOT, "src/app/App.tsx"), "utf8");
  assert(app.includes('{ id: "my-review", label: "審核作業"'), "側邊欄應有審核作業入口");
  assert(app.includes('"my-review"') && app.includes("MyReviewPage"), "手機更多選單與路由應含審核作業");
  assert(app.includes('page === "my-review"'), "App 應渲染審核作業頁");
});

check("文件清單接線：操作選單三分流、送審中追蹤提示、到期提出按鈕、備註最後一筆", () => {
  const page = readFileSync(resolve(ROOT, "src/features/DocumentsPage.tsx"), "utf8");
  assert(page.includes('label: "提出審閱"'), "操作選單應加「提出審閱」（v1.89.34 改標籤）");
  assert(page.includes('openReviewForm(item, "修訂")'), "修訂應開審查表");
  assert(page.includes('openReviewForm(item, "廢止")'), "廢止應開審查表");
  assert(page.includes("先到「審核作業」追蹤"), "送審中列的操作選單應顯示先到審核作業追蹤");
  assert(!page.includes("void abolish()") && !page.includes("setAbolishOpen"), "直接廢止路徑應移除（廢止須走審查表）");
  // v1.89.50：定期修審展開區塊已移除（改由每類別修審提醒設定接手）；
  // 提出審閱／提出修訂仍可由操作選單／內頁發起。
  assert(!page.includes("展開定期修審（每年審閱"), "定期修審展開區塊應已移除");
  assert(page.includes('label: "提出審閱"') && page.includes('openReviewForm(selected, "修訂")'), "提出審閱／提出修訂應仍可由操作選單／內頁發起");
  assert(page.includes("docNoteSummary(item)"), "清單備註格應顯示最後一筆備註");
  assert(page.includes("新增備註") && page.includes("歷史備註"), "備註 Modal 應有新增備註輸入框＋歷史備註列表");
  assert(page.includes("formatWorkNotes(selected.workNotes)"), "內頁仍應顯示上傳摘要（舊 workNotes 四欄保留）");
  assert(page.includes("openReviewForm(selected, \"修訂\")"), "修訂草稿重提應開審查表");
});

check("規則層接線：firestore.rules 與 Supabase RLS 皆認 reviewCases", () => {
  const rules = readFileSync(resolve(ROOT, "firestore.rules"), "utf8");
  assert(rules.includes("match /reviewCases/{id}"), "firestore.rules 應有 reviewCases 規則");
  assert(rules.includes("leaderIds") && rules.includes("assignedReviewerId"), "規則應放行組長／被指派審查員寫入");
  const rls = readFileSync(resolve(ROOT, "supabase/03-rls.sql"), "utf8");
  assert(rls.includes("'reviewCases'"), "Supabase col_kind 應列入 reviewCases");
  assert(rls.includes("when 'reviewCases' then coalesce(d->>'submittedBy'"), "RLS 建案應限提出人本人或幹事");
  assert(rls.includes("when 'reviewCases' then app.is_admin() or app.is_ganshi()"), "RLS 更新應限管理員／幹事／提出人／組長／指派者");
});

check("七階模板已改依示意圖：預設六關＋執行幹事關、無專家關（v1／v2 時期）", () => {
  const src = readFileSync(resolve(ROOT, "src/lib/documents.ts"), "utf8");
  // v1.89.45 起新案預設走 v3（兩關專家關）；v1／v2 時期預設模板無專家關，
  // 此檢查改為釘住 v2 預設五關仍無專家關、v3 預設八關有兩關專家關。
  assert(!lib.DEFAULT_APPROVAL_TEMPLATE_STEPS.some((s) => s.role === "專家"), "v2 預設五關不應有專家關");
  assert(lib.V3_APPROVAL_TEMPLATE_STEPS.filter((s) => s.role === "專家").length === 2, "v3 預設八關應有兩關專家關");
  assert(src.includes('{ phase: "行政審查", role: "執行幹事", enabled: true }'), "應新增執行幹事關");
  assert(src.includes('"副主任核准生效"'), "審查順序應含副主任核准生效（七階第 7 階）");
  assert(src.includes('"執行幹事檢核"'), "審查順序應含執行幹事檢核（七階第 5 階）");
});

console.log(`\nPASS ${pass} checks`);
