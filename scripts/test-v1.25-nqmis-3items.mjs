// NQMIS 三項單元測試（2026-12-05）：
// (a) approvalChecklistProgress 進度計算
// (b) addMonthsToISODate 月底順延、reviewDueDates 吃修訂間隔設定、
//     normalizeDocumentApprovalSettings 新設定項校驗、dueReviewDocs 隨設定變化
// (c) filterPersonalDataQueryRows 篩選
//
// 執行方式：node scripts/test-v1.25-nqmis-3items.mjs
// （bundle 測試：以 esbuild 打包 src/lib/documents.ts 與 src/lib/audit.ts 後
// 在 node 執行斷言；import.meta.env 以空物件取代，見 test-v1.24 前例。
// 本機 pnpm 隔離佈局下 esbuild 須從 node_modules/.pnpm 解析，見 loadEsbuild；
/// 找不到時印 SKIP 退出 0，不偽裝通過。）
import { build } from "./load-esbuild.mjs";
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";

const ROOT = process.cwd();
const entry = `
import { approvalChecklistProgress, addMonthsToISODate, addYearsToISODate, reviewDueDates, normalizeDocumentApprovalSettings, DEFAULT_DOCUMENT_REVIEW_SETTINGS, dueReviewDocs, emptyGuidelineDoc, buildApprovalSteps, cloneTemplateSteps, LEGACY_APPROVAL_TEMPLATE_STEPS } from "${ROOT}/src/lib/documents";
import { filterPersonalDataQueryRows } from "${ROOT}/src/lib/audit";
export { approvalChecklistProgress, addMonthsToISODate, addYearsToISODate, reviewDueDates, normalizeDocumentApprovalSettings, DEFAULT_DOCUMENT_REVIEW_SETTINGS, dueReviewDocs, emptyGuidelineDoc, buildApprovalSteps, cloneTemplateSteps, LEGACY_APPROVAL_TEMPLATE_STEPS, filterPersonalDataQueryRows };
`;
writeFileSync("/tmp/v125-nqmis-3items-entry.ts", entry);
await build({
  entryPoints: ["/tmp/v125-nqmis-3items-entry.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/v125-nqmis-3items-bundle.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const require2 = createRequire("/tmp/v125-nqmis-3items-bundle.cjs");
const L = require2("/tmp/v125-nqmis-3items-bundle.cjs");

let passed = 0;
let failed = 0;
function assert(name, condition) {
  if (condition) {
    passed++;
    console.log(`PASS ${name}`);
  } else {
    failed++;
    console.error(`FAIL ${name}`);
  }
}

function makeDoc(over = {}) {
  return {
    ...L.emptyGuidelineDoc(),
    id: "gd-test",
    code: "護理-測試-001",
    name: "測試文件",
    status: "送審中",
    // (a) 以 v1 六關模板建案，驗 checklist 進度算術（v2 新案為五關，見 test-v1.89.39-review-flow-v2）。
    approvalSteps: L.buildApprovalSteps(L.cloneTemplateSteps(L.LEGACY_APPROVAL_TEMPLATE_STEPS), undefined, "v1"),
    announceDate: "",
    createdAt: "",
    updatedAt: "",
    createdBy: "",
    updatedBy: "",
    ...over,
  };
}

/* ---- (a) checklist 進度 ---- */
{
  const fresh = makeDoc();
  const p0 = L.approvalChecklistProgress(fresh);
  assert("(a) 六關模板剛送審：0／6、公告未填", p0.approved === 0 && p0.total === 6 && p0.announced === false && p0.done === 0 && p0.totalWithAnnounce === 7);
  const three = makeDoc({
    approvalSteps: fresh.approvalSteps.map((s, i) => (i < 3 ? { ...s, decision: "核准" } : s)),
  });
  const p3 = L.approvalChecklistProgress(three);
  assert("(a) 核准 3 關：3／6、公告未填不算完成", p3.approved === 3 && p3.total === 6 && p3.announced === false && p3.done === 3);
  const all = makeDoc({
    status: "正式",
    approvalSteps: fresh.approvalSteps.map((s) => ({ ...s, decision: "核准" })),
    announceDate: "2026-12-05",
  });
  const pAll = L.approvalChecklistProgress(all);
  assert("(a) 全部核准＋公告日已填：6／6、共 7／7 項", pAll.approved === 6 && pAll.total === 6 && pAll.announced === true && pAll.done === 7 && pAll.totalWithAnnounce === 7);
  const allNoAnnounce = makeDoc({
    status: "送審中",
    approvalSteps: fresh.approvalSteps.map((s) => ({ ...s, decision: "核准" })),
    announceDate: "",
  });
  const pNoAnn = L.approvalChecklistProgress(allNoAnnounce);
  assert("(a) 全部核准但公告日未填：公告不算完成（6／7）", pNoAnn.done === 6 && pNoAnn.announced === false);
  const draft = makeDoc({ status: "草稿", approvalSteps: [] });
  const pDraft = L.approvalChecklistProgress(draft);
  assert("(a) 草稿未送審：0／0 關", pDraft.approved === 0 && pDraft.total === 0);
}

/* ---- (b) 加月與到期計算 ---- */
assert("(b) 2024-01-31＋1 個月＝2024-02-29（閏年）", L.addMonthsToISODate("2024-01-31", 1) === "2024-02-29");
assert("(b) 2023-01-31＋1 個月＝2023-02-28", L.addMonthsToISODate("2023-01-31", 1) === "2023-02-28");
assert("(b) 2024-02-29＋12 個月＝2025-02-28", L.addMonthsToISODate("2024-02-29", 12) === "2025-02-28");
assert("(b) 2023-03-15＋36 個月＝2026-03-15", L.addMonthsToISODate("2023-03-15", 36) === "2026-03-15");
assert("(b) 日期非法回空字串", L.addMonthsToISODate("不是日期", 12) === "");
assert("(b) addYearsToISODate 未動：2024-02-29＋1 年＝2025-02-28", L.addYearsToISODate("2024-02-29", 1) === "2025-02-28");

{
  const doc = makeDoc({ status: "正式", lastRevisionDate: "2024-01-15", announceDate: "2024-01-15", nextReviewDate: "2026-12-20" });
  const d36 = L.reviewDueDates(doc, L.DEFAULT_DOCUMENT_REVIEW_SETTINGS);
  assert("(b) 預設修訂間隔 36 個月：2024-01-15→2027-01-15", d36.revisionDue === "2027-01-15");
  assert("(b) v1.89.27 每年審閱到期＝審閱日（無則制定日 2024-01-15）＋12 個月，不再讀 nextReviewDate", d36.annualDue === "2025-01-15");
  const d12 = L.reviewDueDates(doc, { ...L.DEFAULT_DOCUMENT_REVIEW_SETTINGS, revisionIntervalMonths: 12 });
  assert("(b) 修訂間隔改 12 個月：2024-01-15→2025-01-15", d12.revisionDue === "2025-01-15");
  const dDefault = L.reviewDueDates(doc);
  assert("(b) 未傳設定用預設 36 個月（與舊 ＋3 年一致）", dDefault.revisionDue === "2027-01-15");
}

{
  const bad = L.normalizeDocumentApprovalSettings({ review: { annualReviewMonths: 0, revisionIntervalMonths: "x", remindDaysBefore: [30], remindTimes: 1 } });
  assert("(b) 非法月數（0／文字）退回預設 12／36", bad.review.annualReviewMonths === 12 && bad.review.revisionIntervalMonths === 36);
  const good = L.normalizeDocumentApprovalSettings({ review: { annualReviewMonths: 6, revisionIntervalMonths: 12, remindDaysBefore: [7], remindTimes: 2 } });
  assert("(b) 合法月數 6／12 保留", good.review.annualReviewMonths === 6 && good.review.revisionIntervalMonths === 12);
  assert("(b) 舊設定無新欄位時補預設 12／36", L.normalizeDocumentApprovalSettings({ review: { remindDaysBefore: [30], remindTimes: 1 } }).review.annualReviewMonths === 12);
}

{
  const doc = makeDoc({ status: "正式", lastRevisionDate: "2024-01-15", announceDate: "2024-01-15", nextReviewDate: "" });
  const today = "2026-12-05";
  const with36 = L.dueReviewDocs([doc], today, L.DEFAULT_DOCUMENT_REVIEW_SETTINGS);
  assert("(b) v1.89.27 修訂間隔 36 個月：2027-01-15 未到期，但每年審閱 2025-01-15 已逾期，列入到期清單", with36.length === 1 && with36[0].annual === "逾期");
  const with12 = L.dueReviewDocs([doc], today, { ...L.DEFAULT_DOCUMENT_REVIEW_SETTINGS, revisionIntervalMonths: 12 });
  assert("(b) 修訂間隔改 12 個月：2025-01-15 已逾期，列入到期清單", with12.length === 1 && with12[0].revision === "逾期");
}

/* ---- (c) 查詢紀錄篩選 ---- */
{
  const rows = [
    { actorLabel: "1111111 王小明", targetLabel: "2222222 陳大文", purpose: "結果下鑽（個人審查結果）", authCode: "", status: "未授權查閱", dateKey: "2026-12-05" },
    { actorLabel: "3333333 李小華", targetLabel: "4444444 張小花", purpose: "結果下鑽（個人審查結果）", authCode: "AUTH-2026-0001", status: "已授權", dateKey: "2026-12-04" },
  ];
  assert("(c) 關鍵字比對對象姓名", L.filterPersonalDataQueryRows(rows, "陳大文", "").length === 1);
  assert("(c) 關鍵字比對授權編號", L.filterPersonalDataQueryRows(rows, "AUTH-2026", "").length === 1);
  assert("(c) 日期篩選只留當日", L.filterPersonalDataQueryRows(rows, "", "2026-12-05").length === 1);
  assert("(c) 空條件回全部", L.filterPersonalDataQueryRows(rows, "", "").length === 2);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
