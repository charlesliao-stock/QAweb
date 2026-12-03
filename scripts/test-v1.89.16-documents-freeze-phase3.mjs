/**
 * 文件管理第 3 期版本凍結斷言測試（2026-12-03，函式驗證＋靜態接線，無需 emulator）：
 * 1. 凍結選題：快照存在用凍結版題目；快照不存在退回最新版並留「退回最新版」註記；
 *    舊任務無凍結版號沿用舊版（2026-12-04 定案）：以任務建立時間為錨點，
 *    取該時間前最新建立的版本快照；錨點前完全無快照才退回最新版並留註記。
 * 2. 題目 diff：新增／刪除／修改逐題列出；相同無變動回空；摘要行人看得懂。
 * 3. 計分變更等同改版：分組計分／分組開關／受審者分開計分任一翻轉即 true。
 * 4. 文件修訂：只有正式文件可發起修訂（回草稿、記舊版版號）；欄位 diff 檢出變動。
 * 5. 修訂核准升版：修訂案全部核准後版次 v1.0→v1.1、revisionOfVersion 清空；
 *    初版核准版次不變；版次小版＋1 規則。
 * 6. 舊結果不追溯：指標儲存路徑不寫 reviewRecords（只讀取判定有無審查資料）。
 * 7. 靜態接線：執行頁改讀 versions/{凍結版}、排程凍結審查表版、規則層放行
 *    guidelineDocs versions 子集合（Firestore rules＋Supabase RLS）。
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
  "/tmp/documents-freeze-test.ts",
  `export { pickFrozenAuditForm, pickLegacyFrozenAuditForm, diffAuditQuestions, hasQuestionDiff, buildQuestionDiffSummary, isScoringChange, changedScoringFields } from "${ROOT}/src/lib/indicators";\n` +
  `export { submitForReview, decideApprovalStep, assignApprovalStepAssignee, startRevision, diffGuidelineDoc, nextDocumentVersion, buildGuidelineDocVersionSnapshot, emptyGuidelineDoc, cloneTemplateSteps, REVIEW_CONFIRM_ITEMS } from "${ROOT}/src/lib/documents";`,
);
await build({
  entryPoints: ["/tmp/documents-freeze-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/documents-freeze-test.cjs",
  logLevel: "silent",
  // documents.ts／indicators.ts 經 db.ts 牽連 dual/bootstrap 的 import.meta.env；靜態測試不連庫，以空物件代之。
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/documents-freeze-test.cjs")("/tmp/documents-freeze-test.cjs");

const q = (id, itemText, optionSet = "yes-no-na", guidance = "", groupId = null, groupName = "") => ({
  id, itemText, optionSet, guidance, commonErrors: [], groupId, groupName, order: 0,
});
const frozenData = {
  version: "v1.0",
  auditFormVersion: 2,
  questions: [q("q1", "舊題一"), q("q2", "舊題二")],
  questionGroups: [],
  useQuestionGroups: false,
  groupScoring: false,
  requireBedNo: false,
  useAuditItem: false,
  auditItemTitle: "",
  includeNonNurseReviewee: false,
  nonNurseRevieweeOptions: ["家屬", "清潔人員"],
  revieweeSeparateScoring: true,
  showReviewable: false,
};
const latestData = {
  ...frozenData,
  version: "v1.1",
  questions: [q("q1", "新題一"), q("q3", "新增題三")],
  groupScoring: true,
};

check("凍結選題：快照存在用凍結版題目（進行中審查沿用舊版）", () => {
  const picked = lib.pickFrozenAuditForm(frozenData, latestData, "v1.0");
  if (picked.fellBack) throw new Error("凍結版命中不應退回");
  if (picked.note !== "") throw new Error(`凍結版命中註記應為空，實為：${picked.note}`);
  if (picked.usedVersion !== "v1.0") throw new Error(`應使用 v1.0，實為 ${picked.usedVersion}`);
  if (picked.auditFormVersion !== 2) throw new Error(`審查表版應為 2，實為 ${picked.auditFormVersion}`);
  if (!eq(picked.audit.questions.map((item) => item.itemText), ["舊題一", "舊題二"])) {
    throw new Error("應讀凍結版題目，不是最新版題目");
  }
});

check("凍結選題：快照不存在退回最新版並留「退回最新版」註記", () => {
  const picked = lib.pickFrozenAuditForm(null, latestData, "v1.0");
  if (!picked.fellBack) throw new Error("快照不存在應退回");
  if (!picked.note.includes("退回最新版")) throw new Error(`註記應含「退回最新版」，實為：${picked.note}`);
  if (picked.usedVersion !== "v1.1") throw new Error(`退回後應使用最新版 v1.1，實為 ${picked.usedVersion}`);
  if (!eq(picked.audit.questions.map((item) => item.itemText), ["新題一", "新增題三"])) {
    throw new Error("退回後應讀最新版題目");
  }
});

check("凍結選題：舊任務無凍結版號沿用舊版（2026-12-04 定案）", () => {
  const anchor = Date.parse("2025-03-01T00:00:00.000Z");
  const versions = [
    { version: "v1.0", createdAt: "2025-01-10T00:00:00.000Z", data: { ...latestData, version: "v1.0", questions: [q("q1", "舊題一")] } },
    { version: "v1.1", createdAt: "2025-06-01T00:00:00.000Z", data: latestData },
  ];
  const picked = lib.pickLegacyFrozenAuditForm(versions, latestData, anchor);
  if (picked.fellBack) throw new Error("舊任務有舊版快照，不應退回最新版");
  if (picked.usedVersion !== "v1.0") throw new Error(`應沿用舊版 v1.0，實為 ${picked.usedVersion}`);
  if (!picked.note.includes("沿用舊版")) throw new Error(`註記應含「沿用舊版」，實為：${picked.note}`);
  if (!eq(picked.audit.questions.map((item) => item.itemText), ["舊題一"])) {
    throw new Error("應讀舊版題目，不是最新版題目");
  }
  const empty = lib.pickLegacyFrozenAuditForm([], latestData, anchor);
  if (!empty.fellBack || empty.usedVersion !== "v1.1") throw new Error("完全無快照才退回最新版");
});

check("題目 diff：新增／刪除／修改逐題列出；相同無變動回空", () => {
  const diff = lib.diffAuditQuestions(frozenData.questions, latestData.questions);
  if (diff.added.length !== 1 || diff.added[0].id !== "q3") throw new Error("應檢出新增 q3");
  if (diff.removed.length !== 1 || diff.removed[0].id !== "q2") throw new Error("應檢出刪除 q2");
  if (diff.changed.length !== 1 || diff.changed[0].id !== "q1") throw new Error("應檢出修改 q1");
  if (!lib.hasQuestionDiff(diff)) throw new Error("有變動時 hasQuestionDiff 應為 true");
  const summary = lib.buildQuestionDiffSummary(diff);
  if (summary.length !== 3) throw new Error(`摘要應為 3 行，實為 ${summary.length} 行`);
  if (!summary.some((line) => line.includes("新增題目") && line.includes("新增題三"))) throw new Error("摘要應列新增題目");
  if (!summary.some((line) => line.includes("刪除題目") && line.includes("舊題二"))) throw new Error("摘要應列刪除題目");
  const same = lib.diffAuditQuestions(frozenData.questions, frozenData.questions);
  if (lib.hasQuestionDiff(same)) throw new Error("相同題目不應有 diff");
  if (lib.buildQuestionDiffSummary(same).length !== 0) throw new Error("相同題目摘要應為空");
});

check("計分變更等同改版：三個計分開關任一翻轉即 true，皆同即 false", () => {
  const base = { useQuestionGroups: false, groupScoring: false, revieweeSeparateScoring: true };
  if (lib.isScoringChange(base, base)) throw new Error("計分皆同不應判定變更");
  if (!lib.isScoringChange(base, { ...base, groupScoring: true })) throw new Error("分組計分翻轉應判定變更");
  if (!lib.isScoringChange(base, { ...base, useQuestionGroups: true })) throw new Error("分組開關翻轉應判定變更");
  if (!lib.isScoringChange(base, { ...base, revieweeSeparateScoring: false })) throw new Error("受審者分開計分翻轉應判定變更");
  const fields = lib.changedScoringFields(base, { ...base, groupScoring: true, revieweeSeparateScoring: false });
  if (!eq(fields, ["分組計分", "受審者分開計分"])) throw new Error(`變更欄位實為 ${JSON.stringify(fields)}`);
});

const submitter = { id: "U1", name: "送審者", roles: ["護理長"], title: "護理長", isAdmin: false };
const expert1 = { id: "E1", name: "專家甲", roles: [], title: "", isAdmin: false };
const expert2 = { id: "E2", name: "專家乙", roles: [], title: "", isAdmin: false };
const supervisor = { id: "S1", name: "督導", roles: [], title: "護理部督導", isAdmin: false };
const reviewer = { id: "R1", name: "審查員", roles: [], title: "", isAdmin: false };
const leader = { id: "L1", name: "組長", roles: ["品管組組長"], title: "組長", isAdmin: false };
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

/** 依序核准全部七關（專家／審查員須先具名指派）。 */
function approveAll(doc) {
  let current = doc;
  const actors = [expert1, expert2, supervisor, reviewer, leader, convener, deputy];
  const assignees = { 0: expert1, 1: expert2, 3: reviewer };
  for (let index = 0; index < 7; index++) {
    const assignee = assignees[index];
    if (assignee) {
      const assigned = lib.assignApprovalStepAssignee(current, index, assignee.id, assignee.name, submitter);
      if (!assigned.ok || !assigned.doc) throw new Error(`第 ${index + 1} 關指派應通過，實為：${assigned.reason}`);
      current = assigned.doc;
    }
    const result = lib.decideApprovalStep(current, index, actors[index], "核准", "");
    if (!result.ok || !result.doc) throw new Error(`第 ${index + 1} 關核准應通過，實為：${result.reason}`);
    current = result.doc;
  }
  return current;
}

check("文件修訂：只有正式文件可發起修訂（回草稿、記舊版版號）", () => {
  const formal = { ...submitOk(makeDraft()), status: "正式", version: "v1.0" };
  const started = lib.startRevision(formal, submitter);
  if (!started.ok || !started.doc) throw new Error(`正式文件修訂應可發起，實為：${started.reason}`);
  if (started.doc.status !== "草稿") throw new Error("修訂後應回草稿");
  if (started.doc.revisionOfVersion !== "v1.0") throw new Error("修訂應記下舊版 v1.0");
  const draft = makeDraft();
  if (lib.startRevision(draft, submitter).ok) throw new Error("草稿不可發起修訂");
  const again = lib.startRevision(started.doc, submitter);
  if (again.ok) throw new Error("已有進行中修訂案不可重複發起");
});

check("文件 diff：欄位變動逐項列出；相同回空", () => {
  const oldDoc = { ...makeDraft(), version: "v1.0", attachments: ["a.pdf"] };
  const newDoc = { ...oldDoc, name: "測試文件（修訂）", attachments: ["a.pdf", "b.pdf"], revisionSummary: "補圖" };
  const diff = lib.diffGuidelineDoc(oldDoc, newDoc);
  if (diff.length !== 3) throw new Error(`diff 應為 3 項，實為 ${JSON.stringify(diff)}`);
  if (!diff.some((line) => line.includes("名稱／主題"))) throw new Error("diff 應列名稱變動");
  if (!diff.some((line) => line.includes("附件"))) throw new Error("diff 應列附件變動");
  if (lib.diffGuidelineDoc(oldDoc, oldDoc).length !== 0) throw new Error("相同文件 diff 應為空");
});

check("修訂核准升版：修訂案全部核准後 v1.0→v1.1、舊版記號清空；初版核准版次不變", () => {
  if (lib.nextDocumentVersion("v1.0") !== "v1.1") throw new Error("v1.0 應升 v1.1");
  if (lib.nextDocumentVersion("v1.9") !== "v1.10") throw new Error("v1.9 應升 v1.10");
  if (lib.nextDocumentVersion("未定") !== "v1.1") throw new Error("格式不符應回 v1.1");
  const formal = { ...submitOk(makeDraft()), status: "正式", version: "v1.0" };
  const revised = lib.startRevision(formal, submitter).doc;
  const submitted = submitOk({ ...revised, name: "測試文件（修訂）" });
  const approved = approveAll(submitted);
  if (approved.status !== "正式") throw new Error("修訂核准後應列正式文件");
  if (approved.version !== "v1.1") throw new Error(`修訂核准後版次應為 v1.1，實為 ${approved.version}`);
  if (approved.revisionOfVersion !== "") throw new Error("核准後修訂記號應清空");
  const firstApproved = approveAll(submitOk(makeDraft()));
  if (firstApproved.version !== "v1.0") throw new Error(`初版核准版次應維持 v1.0，實為 ${firstApproved.version}`);
});

check("版本快照：全文快照含版次、名稱、審查表與修訂 diff", () => {
  const doc = { ...makeDraft(), version: "v1.1", revisionDiff: ["名稱／主題：「測試文件」→「測試文件（修訂）」"] };
  const snapshot = lib.buildGuidelineDocVersionSnapshot(doc, "修訂核准");
  if (snapshot.version !== "v1.1" || snapshot.name !== "測試文件") throw new Error("快照應含版次與名稱全文");
  if (snapshot.note !== "修訂核准") throw new Error("快照應含註記");
  if (!eq(snapshot.revisionDiff, doc.revisionDiff)) throw new Error("快照應含修訂 diff");
  if (!snapshot.reviewForm || typeof snapshot.reviewForm !== "object") throw new Error("快照應含品管審核表");
});

check("舊結果不追溯：指標儲存路徑不寫 reviewRecords（只讀取判定有無審查資料）", () => {
  const source = readFileSync(resolve(ROOT, "src/features/IndicatorsPage.tsx"), "utf8");
  if (/setDoc\(doc\(db, "reviewRecords"|updateDoc\(doc\(db, "reviewRecords"/.test(source)) {
    throw new Error("指標儲存不應寫入 reviewRecords");
  }
});

check("靜態接線：執行頁讀凍結快照、排程凍結審查表版、規則層放行文件版本子集合", () => {
  const execSource = readFileSync(resolve(ROOT, "src/features/ReviewExecutePage.tsx"), "utf8");
  if (!execSource.includes("pickFrozenAuditForm")) throw new Error("執行頁應使用 pickFrozenAuditForm 選題");
  if (!execSource.includes('"versions", t.indicatorVersionAtSchedule')) throw new Error("執行頁應讀 indicators/{id}/versions/{凍結版}");
  if (!execSource.includes("auditFormVersionAtSchedule")) throw new Error("執行頁應透傳凍結的審查表版");
  const builderSource = readFileSync(resolve(ROOT, "src/lib/scheduleTaskBuilder.ts"), "utf8");
  if (!builderSource.includes("auditFormVersionAtSchedule")) throw new Error("排程應凍結審查表版");
  const rules = readFileSync(resolve(ROOT, "firestore.rules"), "utf8");
  if (!rules.includes("match /guidelineDocs/{id}/versions/{vid}")) throw new Error("firestore.rules 應放行 guidelineDocs versions 子集合");
  const rls = readFileSync(resolve(ROOT, "supabase/03-rls.sql"), "utf8");
  if (!rls.includes("guidelineDocs/%/versions")) throw new Error("supabase RLS col_kind 應分類 guidelineDocs versions 子集合");
});

console.log(`\n${pass} passed`);
