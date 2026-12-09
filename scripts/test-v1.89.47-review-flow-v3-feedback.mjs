/**
 * 審查流程 v3 回饋斷言測試（2026-12-07，v1.89.47：審查流程新需求三項＋五項定案）：
 *
 * A1. 確認事項只呈現與該文件類別相關的項目（子類篩選），不呈現不適用選項；
 *     進度按顯示的適用項目計算（全部勾選完才算完成）。
 * A2. 派工／審核一次只呈現一件；完成後回到列表，不自動跳下一件。
 * A3. 審核意見：v1.89.70 起通過時非必填、退回時必填（公告關除外）；
 *     要求回覆時呈現審查結果；申請人回覆說明與附件為選填。
 * B1（Q1 A）. firestore.rules：召集人可直接發站內公告（建立放寬到召集人，刪除仍限管理員）。
 * B2（Q2 A）. 院外專家代寫：專家關未具名指派時（簽名模式）幹事可代寫簽核；
 *     UI 提供打字或手寫簽名欄。
 *     v1.89.55 Q4 定案變更：院外專家代寫改由申請人代勾（幹事代寫已取消）。
 * B3（Q3 A）. 刪除「作業標準」空殼方塊（DOCUMENT_FLOW_TARGETS 剩 5 類）。
 * B4（Q4 B）. 舊案相容區（舊子類流程／審核表設定）已移除。
 * B5（Q5 A）. 審核通過為待選項目（勾選項）：勾選送往下一關，未勾選走要求修改／回覆流程；
 *     審核意見與要求修改原因共用同一欄。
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
  ).href,
);
writeFileSync(
  "/tmp/review-flow-v3-feedback-test.ts",
  `export { buildReviewCaseForDoc, assignCaseReviewer, submitCaseToLeader, canDecideCaseStep, decideCaseStep, requestCaseRevision, submitCaseReply, currentCaseStepIndex } from "${ROOT}/src/lib/reviewCases";\n` +
  `export { DOCUMENT_FLOW_TARGETS, V3_APPROVAL_TEMPLATE_STEPS, cloneTemplateSteps, buildApprovalSteps, emptyGuidelineDoc, canDecideStep } from "${ROOT}/src/lib/documents";\n` +
  `export { resolveReviewFormTemplate, resolveWizardCheckItems, computeWizardProgress } from "${ROOT}/src/lib/reviewFormWizard";\n` +
  `export { buildApprovalScope } from "${ROOT}/src/lib/orgStructure";\n`,
);
await build({
  entryPoints: ["/tmp/review-flow-v3-feedback-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/review-flow-v3-feedback-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/review-flow-v3-feedback-test.cjs")("/tmp/review-flow-v3-feedback-test.cjs");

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
  { staffId: "1012", name: "沈一般", unitCode: "9A", title: "護理師", memberships: [] },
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

function makeCase(kind = "修訂", options = {}) {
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
    lib.cloneTemplateSteps(lib.V3_APPROVAL_TEMPLATE_STEPS),
    { leaderIds: scope.leaderIds, leaderNames: ["張組長"], convenerIds: scope.convenerIds },
    actor,
    [],
    { stepAssigneeDefaults: v3Defaults(), ...options },
  );
  assert(result.ok, `建案應成功（${kind}）：${result.reason}`);
  return result.reviewCase;
}

function submitV3(reviewCase) {
  const filled = {
    ...reviewCase,
    formChecklist: [
      { id: "c1", checked: true, notApplicable: false },
      { id: "c2", checked: true, notApplicable: false },
    ],
  };
  const sent = lib.submitCaseToLeader(filled, actor);
  assert(sent.ok, `送出應成功：${sent.reason}`);
  return sent.reviewCase;
}

function decideNote(reviewCase, index, actorId, note, over = {}) {
  const scope = scopeOf(makeDoc());
  return lib.decideCaseStep(
    reviewCase,
    index,
    actorOf(actorId, over),
    "核准",
    note,
    scope,
    undefined,
    users,
  );
}

function decide(reviewCase, index, actorId, over = {}) {
  const result = decideNote(reviewCase, index, actorId, "同意", over);
  assert(result.ok, `第 ${index + 1} 關核准應成功（${actorId}）：${result.reason}`);
  return result.reviewCase;
}

function toMemberReview() {
  let item = submitV3(makeCase("修訂"));
  item = decide(item, 0, "1008");
  item = decide(item, 1, "1009");
  item = decide(item, 2, "1002", { title: "督導" });
  const assigned = lib.assignCaseReviewer(item, { id: "1004", name: "張組長" }, { id: "1006", name: "趙組員" }, users);
  assert(assigned.ok, `派工應成功：${assigned.reason}`);
  return assigned.reviewCase;
}

/* ---------------- A1. 確認事項只顯示適用項目 ---------------- */

check("A1：專科案只列 9 項（不列技術／管路大綱），管路案 9 項，子類為空全列 11 項", () => {
  const template = lib.resolveReviewFormTemplate("照護標準");
  assert(template.items.length === 11, `照護標準模板應為 11 項，實為 ${template.items.length}`);
  const specialty = lib.resolveWizardCheckItems(template, null, "專科");
  assert(specialty.length === 9, `專科案應只列 9 項，實為 ${specialty.length}`);
  assert(specialty.some((i) => i.id === "outline-specialty"), "專科案應列專科大綱");
  assert(!specialty.some((i) => i.id === "outline-technical-std"), "專科案不應列技術標準大綱");
  assert(!specialty.some((i) => i.id === "outline-tubing"), "專科案不應列管路大綱");
  const tubing = lib.resolveWizardCheckItems(template, null, "管路");
  assert(tubing.length === 9, `管路案應只列 9 項，實為 ${tubing.length}`);
  assert(tubing.some((i) => i.id === "outline-tubing"), "管路案應列管路大綱");
  const empty = lib.resolveWizardCheckItems(template, null, "");
  assert(empty.length === 11, "子類為空時不擅自排除（全列 11 項）");
});

check("A1：進度按顯示的適用項目計算——專科案確認分母為 9，全部勾選才 100%", () => {
  const reviewCase = makeCase("修訂");
  const template = lib.resolveReviewFormTemplate("照護標準");
  const fields = lib.resolveWizardCheckItems(template, reviewCase.reviewFormFields, "專科");
  const p0 = lib.computeWizardProgress({
    reviewCase,
    template,
    fields,
    checklist: reviewCase.formChecklist ?? [],
    publicSignature: reviewCase.publicSignature ?? null,
    subCategory: "專科",
  });
  const confirm0 = p0.steps.find((s) => s.id === "confirm");
  assert(confirm0.total === 9, `專科案確認分母應為 9，實為 ${confirm0.total}`);
  assert(confirm0.pct === 0, "未勾選時確認進度應為 0%");
  const checklist = fields.map((item) => ({ id: item.id, checked: true, notApplicable: false }));
  const p1 = lib.computeWizardProgress({
    reviewCase: { ...reviewCase, formChecklist: checklist },
    template,
    fields,
    checklist,
    publicSignature: reviewCase.publicSignature ?? null,
    subCategory: "專科",
  });
  const confirm1 = p1.steps.find((s) => s.id === "confirm");
  assert(confirm1.pct === 100 && confirm1.total === 9, "顯示項目全勾應為 100%／9 項");
});

/* ---------------- A3. 審核意見必填／公告關除外／回覆選填 ---------------- */

check("A3：核准時審核意見非必填（v1.89.70）；退回時必填", () => {
  const item = submitV3(makeCase("修訂"));
  const okEmpty = decideNote(item, 0, "1008", "");
  assert(okEmpty.ok, `核准無審核意見應放行（通過非必填）：${okEmpty.reason}`);
  const scope = scopeOf(makeDoc());
  const retBlocked = lib.decideCaseStep(item, 0, actorOf("1008"), "退回", "", scope, undefined, users);
  assert(retBlocked.ok === false && retBlocked.reason.includes("退回"), `退回無原因應擋下：${retBlocked.reason}`);
  const retOk = lib.decideCaseStep(item, 0, actorOf("1008"), "退回", "內容不完整", scope, undefined, users);
  assert(retOk.ok, `退回填寫原因應成功：${retOk.reason}`);
  const ok = decideNote(item, 0, "1008", "同意，內容完整。");
  assert(ok.ok, `填寫審核意見後核准應成功：${ok.reason}`);
});

check("A3：公告關核准不須審核意見（意見已留於召集人關）", () => {
  let item = toMemberReview();
  item = decide(item, 3, "1006");
  item = decide(item, 4, "1004");
  item = decide(item, 5, "1001");
  item = decide(item, 6, "1003", { title: "副主任" });
  const announced = decideNote(item, 7, "1001", "");
  assert(announced.ok, `公告關無意見核准應成功：${announced.reason}`);
  assert(announced.reviewCase.status === "核准生效", "公告後應核准生效");
});

check("A3：申請人回覆說明為選填——空說明可送出回覆", () => {
  let item = toMemberReview();
  const scope = scopeOf(makeDoc());
  const requested = lib.requestCaseRevision(item, 3, actorOf("1006"), "申請人", "請補充參考資料", scope);
  assert(requested.ok, `要求修改應成功：${requested.reason}`);
  item = requested.reviewCase;
  assert(item.status === "待回覆", "要求修改後狀態應為待回覆");
  const replied = lib.submitCaseReply(item, { id: "9999", name: "提出人" }, "");
  assert(replied.ok, `空回覆說明應可送出（選填）：${replied.reason}`);
  assert(replied.reviewCase.status === "審核中", "回覆後應回到審核中");
  assert(replied.reviewCase.replyRounds[0].replyNote === "", "空回覆說明應以空字串記錄");
});

/* ---------------- B2. 院外專家代寫閘門 ---------------- */

check("B2：專家關未具名指派時，v1.89.55 Q4 改由申請人代勾（幹事代寫已取消），一般人員仍擋下", () => {
  const doc = {
    ...makeDoc({ status: "送審中" }),
    submittedBy: "9999",
    approvalSteps: lib.buildApprovalSteps(lib.cloneTemplateSteps(lib.V3_APPROVAL_TEMPLATE_STEPS)),
  };
  assert(doc.approvalSteps[0].role === "專家", "v3 第 1 關應為專家");
  assert(!doc.approvalSteps[0].assigneeId, "測試用專家關應為未具名指派（簽名模式）");
  const applicant = lib.canDecideStep(doc, 0, actorOf("9999"));
  assert(applicant.ok, `申請人代勾未具名專家關應放行：${applicant.reason}`);
  const officer = lib.canDecideStep(doc, 0, actorOf("1005", { roles: ["品管組執行幹事"] }));
  assert(officer.ok === false, "幹事代寫已於 v1.89.55 取消，不應再放行");
  const plain = lib.canDecideStep(doc, 0, actorOf("1012"));
  assert(plain.ok === false, "一般人員不應可審未具名專家關");
  const admin = lib.canDecideStep(doc, 0, actorOf("1000", { isAdmin: true }));
  assert(admin.ok, "管理員原已放行（不受代寫規則影響）");
});

check("B2：專家關已有具名指派時，幹事不可代審（D7 一人具名制未動）", () => {
  const steps = lib.buildApprovalSteps(lib.cloneTemplateSteps(lib.V3_APPROVAL_TEMPLATE_STEPS));
  steps[0] = { ...steps[0], assigneeId: "1008", assigneeName: "吳醫師" };
  const doc = { ...makeDoc({ status: "送審中" }), submittedBy: "9999", approvalSteps: steps };
  const officer = lib.canDecideStep(doc, 0, actorOf("1005", { roles: ["品管組執行幹事"] }));
  assert(officer.ok === false, "具名專家關應只認被指派者，幹事不可代審");
  const assignee = lib.canDecideStep(doc, 0, actorOf("1008"));
  assert(assignee.ok, "被指派的專家本人應可審");
});

/* ---------------- B3. 作業標準方塊刪除 ---------------- */

check("B3：DOCUMENT_FLOW_TARGETS 剩 5 類，不含作業標準", () => {
  const labels = lib.DOCUMENT_FLOW_TARGETS.map((t) => t.label);
  assert(
    eq(labels, ["照護標準", "護理技術", "作業指導書", "護理指標", "衛教教材"]),
    `文件子類方塊應為 5 類（無作業標準），實為：${labels.join("、")}`,
  );
});

/* ---------------- 靜態接線：B1／B4／A2／Q5／B2 UI ---------------- */

check("B1：firestore.rules 召集人可建立站內公告，刪除仍限管理員", () => {
  const rules = readFileSync(resolve(ROOT, "firestore.rules"), "utf8");
  assert(
    rules.includes("allow create: if isAdmin() || hasRole('品管組召集人')"),
    "announcements 建立權限應放寬到品管組召集人",
  );
  assert(rules.includes("allow delete: if isAdmin()"), "announcements 刪除應仍限管理員");
});

check("B4：設定器不含舊案相容區（舊子類流程／審核表設定已移除）", () => {
  const comp = readFileSync(resolve(ROOT, "src/features/SubCategoryFlowSettings.tsx"), "utf8");
  // 註：檔頭註解會提及「已移除」，故以舊編輯器識別碼（非敘述文字）斷言。
  assert(!comp.includes("legacyTargets"), "舊子類編輯器（legacyTargets）應已移除");
  assert(!comp.includes("saveSelected"), "舊子類編輯器（saveSelected）應已移除");
  assert(!comp.includes("draftSteps"), "舊子類編輯器（draftSteps）應已移除");
  assert(!comp.includes("儲存此子類設定"), "舊子類編輯器應已移除");
  assert(!comp.includes("各關審核後簽章"), "舊子類編輯器簽章勾選應已移除");
  assert(comp.includes("儲存負責小組設定"), "六類方塊（只設定負責小組）應保留");
});

check("A2／Q5／B2：審核作業頁單件檢視＋審核通過勾選＋共用審核意見＋代寫簽名欄＋回覆選填", () => {
  const page = readFileSync(resolve(ROOT, "src/features/MyReviewPage.tsx"), "utf8");
  assert(page.includes("← 回列表"), "展開單件時應有「回列表」按鈕");
  assert(page.includes("一次只呈現一件"), "頁面應說明一次只呈現一件");
  assert(page.includes("審核通過"), "決定區應有「審核通過」勾選項（Q5 A）");
  assert(page.includes("審核意見（通過時非必填、退回時必填）"), "意見欄應標明通過時非必填、退回時必填（v1.89.70）");
  assert(page.includes("手寫簽名（與打字擇一）"), "專家簽核應提供手寫簽名欄（B2 代寫）");
  assert(page.includes("院外專家無職編時，由申請人"), "代寫說明應出現在簽名欄（v1.89.55 Q4：改由申請人代寫）");
  assert(page.includes("回覆說明（選填）"), "回覆說明應標為選填（A3）");
  assert(page.includes("審查結果（請參考後回覆）"), "待回覆區應呈現審查結果給申請人參考（A3）");
  const backCount = page.split('setExpandedId("")').length - 1;
  assert(backCount >= 5, `派工／審核／回覆／要求修改後應回到列表（setExpandedId("") 至少 5 處，實為 ${backCount} 處）`);
  // v1.89.55 Q1 定案變更：逐項不適用加回來——v4 非必要項目可勾不適用（必要項目除外），
  // 取代 v1.89.47 A1「不呈現不適用選項」。
  assert(page.includes("toggleNotApplicable"), "v4 應加回逐項不適用切換（非必要項目可勾）");
  assert(page.includes("REQUIRED_CHECK_ITEM_IDS"), "v4 不適用應排除必要項目");
});

check("v1.89.48：送審時加「手填院外專家」入口（文件／指標兩頁），院外關卡標記「院外」", () => {
  // v1.89.67：院外專家姓名欄與資格選項在共用 ExpertPickField 元件內（兩頁共用），
  // 不再逐頁重寫；其餘接線仍逐頁斷言。
  const expertField = readFileSync(
    resolve(ROOT, "src/features/ExpertPickField.tsx"),
    "utf8",
  );
  assert(expertField.includes("院外專家姓名（必填）"), "共用專家選擇器院外專家應有必填姓名欄");
  assert(
    expertField.includes("EXTERNAL_EXPERT_QUALIFICATIONS"),
    "共用專家選擇器院外專家資格應走共用選項",
  );
  for (const file of ["src/features/DocumentsPage.tsx", "src/features/IndicatorOverviewPage.tsx"]) {
    const page = readFileSync(resolve(ROOT, file), "utf8");
    assert(page.includes("手填院外專家"), `${file} 應有「手填院外專家」入口`);
    assert(page.includes("resolveExpertAssigneeDefaults"), `${file} 專家自選應走共用解析（系統內／院外並用）`);
    assert(page.includes("院外專家無職編，審查結果由申請人在提案時代填"), `${file} 應說明院外專家審查結果由申請人提案時代填（v1.89.63 Q3）`);
    assert(!page.includes("reviewFormExpert1"), `${file} 不應再有舊版 reviewFormExpert1 狀態`);
  }
  const review = readFileSync(resolve(ROOT, "src/features/MyReviewPage.tsx"), "utf8");
  assert(review.includes("・院外"), "審核作業關卡顯示應標記院外專家");
  assert(review.includes("具名院外專家（有姓名、無職編）不顯示此框"), "具名院外專家關不應顯示手動指定承接人框");
});

check("版號 v1.89.58", () => {
  const version = readFileSync(resolve(ROOT, "src/version.ts"), "utf8");
  assert(version.includes('VERSION = "1.89.72"'), "src/version.ts 應為 1.89.72");
  const pkg = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8"));
  assert(pkg.version === "1.89.72", "package.json 應為 1.89.72");
});

console.log(`\n${pass} checks passed`);
