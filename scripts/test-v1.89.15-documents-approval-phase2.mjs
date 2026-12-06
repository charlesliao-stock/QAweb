/**
 * 文件管理第 2 期審核流程斷言測試（2026-12-03，函式驗證，無需 emulator；
 * 2026-12-06 改依示意圖七階：提出申請＋審查員→督導→組長→執行幹事→召集人→副主任）：
 * 1. 送審前置檢查：編號／主題未填、模板兩段缺關皆擋下；齊全才送審，建出預設六關。
 *    （2026-12-05 品管審核表已從文件管理頁移除，送審不再以審查表全勾／簽名擋下；
 *    既有 reviewForm 資料保留在文件主檔內，不刪除。）
 * 2. T1 B 動態模板：預設六關順序正確；關卡可關閉；專業／行政各至少留一關；
 *    不可發明關卡名稱；子類模板優先於類別，類別優先於預設。
 * 3. 兩段審查閘門：依序審核不可跳關；專業未全部完成不開放行政審查；
 *    送審→專業（審查員＋督導）→行政（組長→執行幹事→召集人→副主任）→正式。
 * 4. 自審阻擋：送審者／文件負責人不可核准自己，管理員亦同。
 * 5. 退回：原因必填；退回後整鏈重置、回草稿、次數＋1，可修改重送（不限次數）。
 * 6. 正式文件：只有狀態「正式」列入可用於審查的清單。
 * 7. 審查員須具名指派：未指派時無人可審；執行幹事關只認品管組執行幹事。
 * 8. T4 佔位設定：預設提醒到期前 30 天、1 次、升級對象未填；自訂值保留。
 */
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { ROOT } from "./lib/paths.mjs";
import { readdirSync } from "node:fs";

let pass = 0;
function check(name, fn) {
  fn();
  pass++;
  console.log(`ok - ${name}`);
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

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
  "/tmp/documents-approval-test.ts",
  `export { submitForReview, decideApprovalStep, canDecideStep, assignApprovalStepAssignee, currentApprovalStepIndex, professionalReviewComplete, buildApprovalSteps, resolveApprovalTemplateSteps, validateTemplateSteps, cloneTemplateSteps, templateKeyFor, isFormalDocument, formalGuidelineDocs, emptyGuidelineDoc, normalizeDocumentApprovalSettings, DEFAULT_APPROVAL_TEMPLATE_STEPS, REVIEW_CONFIRM_ITEMS } from "${ROOT}/src/lib/documents";`,
);
await build({
  entryPoints: ["/tmp/documents-approval-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/documents-approval-test.cjs",
  logLevel: "silent",
  // documents.ts 經 db.ts 牽連 dual/bootstrap 的 import.meta.env；靜態測試不連庫，以空物件代之。
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/documents-approval-test.cjs")("/tmp/documents-approval-test.cjs");

const submitter = { id: "U1", name: "送審者", roles: ["護理長"], title: "護理長", isAdmin: false };
const supervisor = { id: "S1", name: "督導", roles: [], title: "護理部督導", isAdmin: false };
const reviewer = { id: "R1", name: "審查員", roles: [], title: "", isAdmin: false };
const leader = { id: "L1", name: "組長", roles: ["品管組組長"], title: "組長", isAdmin: false };
const officer = { id: "O1", name: "執行幹事", roles: ["品管組執行幹事"], title: "", isAdmin: false };
const convener = { id: "C1", name: "召集人", roles: ["品管組召集人"], title: "", isAdmin: false };
const deputy = { id: "D1", name: "副主任", roles: [], title: "護理部副主任", isAdmin: false };

function makeDraft() {
  const doc = {
    ...lib.emptyGuidelineDoc(),
    id: "t1",
    code: "C-001",
    name: "測試文件",
    category: "照護標準",
    subCategory: "",
    ownerId: "U1",
    ownerName: "送審者",
  };
  doc.reviewForm.confirmChecked = Object.fromEntries(
    lib.REVIEW_CONFIRM_ITEMS.map((item) => [item, true]),
  );
  doc.reviewForm.signatureMethod = "系統簽核";
  doc.reviewForm.signedName = "送審者";
  return doc;
}

function submitOk(doc) {
  const result = lib.submitForReview(doc, lib.cloneTemplateSteps(), submitter);
  if (!result.ok || !result.doc) throw new Error(`送審應通過，實為：${result.reason}`);
  return result.doc;
}

check("送審前置檢查：品管審核表已移除，未全勾／未簽名不再擋送審", () => {
  const unchecked = makeDraft();
  unchecked.reviewForm.confirmChecked["內容"] = false;
  const r1 = lib.submitForReview(unchecked, lib.cloneTemplateSteps(), submitter);
  if (!r1.ok) throw new Error(`審核表未全勾不應再擋送審，實為：${r1.reason}`);
  const unsigned = makeDraft();
  unsigned.reviewForm.signedName = "";
  const r2 = lib.submitForReview(unsigned, lib.cloneTemplateSteps(), submitter);
  if (!r2.ok) throw new Error(`審核表未簽名不應再擋送審，實為：${r2.reason}`);
});
check("送審前置檢查：編號／主題未填仍擋下", () => {
  const noCode = makeDraft();
  noCode.code = "";
  const r1 = lib.submitForReview(noCode, lib.cloneTemplateSteps(), submitter);
  if (r1.ok) throw new Error("編號未填應擋下");
  const noName = makeDraft();
  noName.name = "";
  const r2 = lib.submitForReview(noName, lib.cloneTemplateSteps(), submitter);
  if (r2.ok) throw new Error("名稱未填應擋下");
});

check("送審成功：狀態送審中、預設六關、送審者與模板 key 正確", () => {
  const doc = submitOk(makeDraft());
  if (doc.status !== "送審中") throw new Error(`狀態實為 ${doc.status}`);
  if (doc.approvalSteps.length !== 6) throw new Error(`關卡數實為 ${doc.approvalSteps.length}`);
  if (!eq(doc.approvalSteps.map((step) => `${step.phase}／${step.role}`), [
    "專業審查／審查員", "專業審查／督導",
    "行政審查／組長", "行政審查／執行幹事", "行政審查／品管組召集人", "行政審查／副主任",
  ])) throw new Error("預設六關順序不符");
  if (doc.submittedBy !== "U1" || doc.templateKey !== "照護標準") {
    throw new Error(`送審者／模板 key 實為 ${doc.submittedBy}／${doc.templateKey}`);
  }
});

check("模板：關卡可關閉；專業／行政各至少留一關；不可發明關卡名稱", () => {
  const oneOff = lib.cloneTemplateSteps();
  oneOff[0].enabled = false;
  if (lib.buildApprovalSteps(oneOff).length !== 5) throw new Error("關閉一關應剩 5 關");
  const noAdmin = lib.cloneTemplateSteps().map((step) => ({ ...step, enabled: step.phase === "專業審查" }));
  if (lib.validateTemplateSteps(noAdmin).ok) throw new Error("行政全關應不通過檢核");
  const invented = lib.cloneTemplateSteps();
  invented[0] = { phase: "專業審查", role: "院長", enabled: true };
  if (lib.validateTemplateSteps(invented).ok) throw new Error("發明關卡名稱應不通過檢核");
});

check("模板解析：子類優先於類別，類別優先於預設", () => {
  const templates = {
    照護標準: lib.cloneTemplateSteps().slice(0, 5),
    "衛教教材／影音": lib.cloneTemplateSteps().slice(0, 3),
  };
  if (lib.resolveApprovalTemplateSteps(templates, "衛教教材", "影音").length !== 3) throw new Error("子類模板應優先");
  if (lib.resolveApprovalTemplateSteps(templates, "照護標準", "").length !== 5) throw new Error("類別模板應次之");
  if (lib.resolveApprovalTemplateSteps(templates, "護理技術", "").length !== 6) throw new Error("未設定者應用預設六關");
  if (lib.templateKeyFor("衛教教材", "影音") !== "衛教教材／影音") throw new Error("模板 key 應為類別／子類");
});

check("兩段閘門：不可跳關；專業未完不開放行政；審查員須先具名指派", () => {
  const doc = submitOk(makeDraft());
  if (lib.canDecideStep(doc, 1, supervisor).ok) throw new Error("第 1 關未決前，第 2 關應不可審");
  if (lib.canDecideStep(doc, 2, leader).ok) throw new Error("專業未完，行政關卡應不可審");
  if (lib.professionalReviewComplete(doc)) throw new Error("送審當下專業審查應未完成");
  const gate = lib.canDecideStep(doc, 0, reviewer);
  if (gate.ok) throw new Error("審查員未具名指派前應無人可審");
  if (!gate.reason.includes("審查員")) throw new Error(`擋下原因應指明審查員關，實為：${gate.reason}`);
  // 審查員具名指派後可審
  const assigned = lib.assignApprovalStepAssignee(doc, 0, reviewer.id, reviewer.name, leader);
  if (!assigned.ok || !assigned.doc) throw new Error("組長分配審查員應成功");
  if (!lib.canDecideStep(assigned.doc, 0, reviewer).ok) throw new Error("指派後被指派的審查員應可審");
});

check("自審阻擋：送審者不可核准自己，管理員亦同", () => {
  const doc = submitOk(makeDraft());
  const assigned = lib.assignApprovalStepAssignee(doc, 0, "U1", "送審者", submitter);
  if (!assigned.ok || !assigned.doc) throw new Error("指派應成功");
  if (lib.canDecideStep(assigned.doc, 0, submitter).ok) throw new Error("送審者不可審自己的文件");
  const adminSubmitter = { ...submitter, isAdmin: true };
  if (lib.canDecideStep(assigned.doc, 0, adminSubmitter).ok) throw new Error("管理員若是送審者亦不可自審");
});

check("完整流程：送審→專業→行政→核准→正式；每關依序、退回整鏈重置", () => {
  let doc = submitOk(makeDraft());
  // 審查員：組長分配後核准
  const assigned = lib.assignApprovalStepAssignee(doc, 0, reviewer.id, reviewer.name, leader);
  if (!assigned.ok || !assigned.doc) throw new Error("組長分配審查員應成功");
  doc = assigned.doc;
  const rev = lib.decideApprovalStep(doc, 0, reviewer, "核准", "");
  if (!rev.ok || !rev.doc) throw new Error(`審查員核准應成功，實為：${rev.reason}`);
  doc = rev.doc;
  // 督導（職稱含督導）核准
  const sup = lib.decideApprovalStep(doc, 1, supervisor, "核准", "");
  if (!sup.ok || !sup.doc) throw new Error(`督導核准應成功，實為：${sup.reason}`);
  doc = sup.doc;
  if (!lib.professionalReviewComplete(doc)) throw new Error("督導核准後專業審查應全部完成");
  // 組長核准（第 3 關）
  const lead = lib.decideApprovalStep(doc, 2, leader, "核准", "");
  if (!lead.ok || !lead.doc) throw new Error(`組長核准應成功，實為：${lead.reason}`);
  doc = lead.doc;
  // 執行幹事關只認品管組執行幹事：組長不可審，執行幹事可審
  if (lib.canDecideStep(doc, 3, leader).ok) throw new Error("執行幹事關不應由組長審核");
  if (!lib.canDecideStep(doc, 3, officer).ok) throw new Error("執行幹事關應由品管組執行幹事審核");
  // 執行幹事→召集人→副主任
  for (const [index, actor] of [[3, officer], [4, convener], [5, deputy]]) {
    const decided = lib.decideApprovalStep(doc, index, actor, "核准", "");
    if (!decided.ok || !decided.doc) throw new Error(`第 ${index + 1} 關核准應成功，實為：${decided.reason}`);
    doc = decided.doc;
  }
  if (doc.status !== "正式") throw new Error(`全部核准後狀態應為正式，實為 ${doc.status}`);
  if (!doc.announceDate) throw new Error("列正式時制定日期應自動填入");
  if (!lib.isFormalDocument(doc)) throw new Error("正式文件應列入可用於審查");
});

check("退回：原因必填；退回後整鏈重置、回草稿、可重送且不限次數", () => {
  let doc = submitOk(makeDraft());
  const assigned = lib.assignApprovalStepAssignee(doc, 0, reviewer.id, reviewer.name, submitter);
  doc = assigned.doc;
  const noReason = lib.decideApprovalStep(doc, 0, reviewer, "退回", "  ");
  if (noReason.ok) throw new Error("退回無原因應擋下");
  const returned = lib.decideApprovalStep(doc, 0, reviewer, "退回", "內容須補參考資料");
  if (!returned.ok || !returned.doc) throw new Error(`退回應成功，實為：${returned.reason}`);
  doc = returned.doc;
  if (doc.status !== "草稿") throw new Error(`退回後應回草稿，實為 ${doc.status}`);
  if (doc.returnCount !== 1) throw new Error(`退回次數應為 1，實為 ${doc.returnCount}`);
  if (doc.lastReturnReason !== "內容須補參考資料") throw new Error("退回原因應留存");
  if (!doc.approvalSteps.every((step) => step.decision === "待審核")) throw new Error("退回後整鏈應重置為待審核");
  // 修改後重送：第二次送審仍可建出六關
  const resubmitted = submitOk(doc);
  if (resubmitted.status !== "送審中" || resubmitted.approvalSteps.length !== 6) {
    throw new Error("重送應可再次送審並建出六關");
  }
});

check("正式文件篩選：草稿／送審中不列入可用於審查的清單", () => {
  const draft = makeDraft();
  const submitted = submitOk(makeDraft());
  const formal = { ...submitted, status: "正式" };
  const rows = lib.formalGuidelineDocs([draft, submitted, formal]);
  if (rows.length !== 1 || rows[0] !== formal) throw new Error("只應列出正式文件");
});

check("T4 佔位設定：預設提醒到期前 30 天、1 次、升級對象未填；自訂值保留", () => {
  const defaults = lib.normalizeDocumentApprovalSettings({});
  if (!eq(defaults.review.remindDaysBefore, [30])) throw new Error(`預設提醒天數實為 ${JSON.stringify(defaults.review.remindDaysBefore)}`);
  if (defaults.review.remindTimes !== 1) throw new Error("預設提醒次數應為 1");
  if (defaults.review.overdueEscalateRole !== "") throw new Error("預設升級對象應為未設定");
  if (defaults.review.manualRemindEnabled !== true) throw new Error("手動催繳預設應開啟");
  const custom = lib.normalizeDocumentApprovalSettings({
    review: { remindDaysBefore: [60, 30, 7], remindTimes: 3, overdueEscalateRole: "組長／督導", manualRemindEnabled: true },
  });
  if (!eq(custom.review.remindDaysBefore, [60, 30, 7])) throw new Error("自訂提醒天數應保留");
  if (custom.review.overdueEscalateRole !== "組長／督導") throw new Error("自訂升級對象應保留");
});

console.log(`\n${pass} passed`);
