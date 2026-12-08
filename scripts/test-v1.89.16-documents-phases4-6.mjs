/**
 * 文件管理第 4–6 期斷言測試（2026-12-04，函式驗證＋靜態接線，無需 emulator）：
 * 0. 舊任務沿用舊版（2026-12-04 定案）：無凍結版號的舊任務以建立時間為錨點，
 *    取該時間前最新建立的版本快照；改版後仍讀舊題目，不退回最新版。
 * 1. 第 4 期定期修審：每年審閱到期日／3 年修訂到期日、到期狀態、系統自動派案
 *    （到期才派、已有進行中案件不重複派）、手動催繳只記軌跡。
 * 2. 第 5 期編號與匯入：編號沿用既有編號、重複編號改為覆蓋舊檔（v1.89.30 新檔蓋舊檔）、版次預設 v1.0、
 *    匯入成正式文件＋版本快照欄位齊全。
 * 3. 第 6 期閱讀簽收：適用範圍篩選、人×版本進度、同一版不可重複簽收、
 *    非正式文件不可簽收。
 * 4. 靜態接線：新集合規則層放行（Firestore rules＋Supabase RLS）、
 *    文件頁有定期修審／批次匯入／閱讀簽收區塊。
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
  "/tmp/documents-phases4-6-test.ts",
  `export { pickLegacyFrozenAuditForm, parseTimestampMs } from "${ROOT}/src/lib/indicators";\n` +
  `export { reviewDueDates, reviewDueState, reviewDueStatus, dueReviewDocs, buildReviewCase, shouldAutoAssign, autoAssignReviewCases, manualRemindReviewCase, completeReviewCase, refreshReviewCaseStatus, parseGuidelineDocImportRows, buildImportedGuidelineDoc, documentImportTemplateRows, receiptAudience, receiptProgress, buildReceipt, canSignReceipt, emptyGuidelineDoc, DEFAULT_DOCUMENT_REVIEW_SETTINGS } from "${ROOT}/src/lib/documents";`,
);
await build({
  entryPoints: ["/tmp/documents-phases4-6-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/documents-phases4-6-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/documents-phases4-6-test.cjs")("/tmp/documents-phases4-6-test.cjs");

const settings = { ...lib.DEFAULT_DOCUMENT_REVIEW_SETTINGS };
const actor = { id: "A1", name: "幹事" };

function makeDoc(overrides = {}) {
  return {
    ...lib.emptyGuidelineDoc(),
    id: "gd-1",
    code: "護理-腫瘤-3-0029",
    name: "測試文件",
    category: "照護標準",
    subCategory: "專科",
    ownerId: "U1",
    ownerName: "負責人",
    ownerUnit: "9B",
    version: "v1.0",
    announceDate: "2024-01-15",
    lastRevisionDate: "2024-01-15",
    lastReviewDate: "2024-01-15",
    nextReviewDate: "2025-01-15",
    status: "正式",
    scope: "全院",
    scopeUnitCodes: [],
    ...overrides,
  };
}

/* ---------------- 0. 舊任務沿用舊版 ---------------- */

const q = (id, itemText) => ({ id, itemText, optionSet: "yes-no-na", guidance: "", commonErrors: [], groupId: null, groupName: "", order: 0 });
const latestData = {
  version: "v1.1",
  auditFormVersion: 2,
  questions: [q("q1", "新題一")],
  questionGroups: [],
  useQuestionGroups: false,
  groupScoring: false,
  requireBedNo: false,
  useAuditItem: false,
  auditItemTitle: "",
  includeNonNurseReviewee: false,
  nonNurseRevieweeOptions: [],
  revieweeSeparateScoring: true,
  showReviewable: false,
};
const versions = [
  { version: "v1.0", createdAt: "2025-01-10T00:00:00.000Z", data: { ...latestData, version: "v1.0", questions: [q("q1", "舊題一")] } },
  { version: "v1.1", createdAt: "2025-06-01T00:00:00.000Z", data: latestData },
];

check("舊任務沿用舊版：任務建於改版前，改版後仍讀舊題目（不退回最新版）", () => {
  const anchor = Date.parse("2025-03-01T00:00:00.000Z");
  const picked = lib.pickLegacyFrozenAuditForm(versions, latestData, anchor);
  if (picked.fellBack) throw new Error("舊任務有舊版快照，不應退回最新版");
  if (picked.usedVersion !== "v1.0") throw new Error(`應沿用舊版 v1.0，實為 ${picked.usedVersion}`);
  if (!picked.note.includes("沿用舊版")) throw new Error(`註記應含「沿用舊版」，實為：${picked.note}`);
  if (!eq(picked.audit.questions.map((item) => item.itemText), ["舊題一"])) {
    throw new Error("應讀舊版題目，不是最新版題目");
  }
});

check("舊任務沿用舊版：錨點前完全無快照才退回最新版並留註記", () => {
  const anchor = Date.parse("2024-01-01T00:00:00.000Z");
  const picked = lib.pickLegacyFrozenAuditForm(versions, latestData, anchor);
  if (!picked.fellBack) throw new Error("錨點前無快照應退回最新版");
  if (picked.usedVersion !== "v1.1") throw new Error("退回後應使用最新版 v1.1");
  if (!picked.note.includes("沿用舊版")) throw new Error(`註記應含「沿用舊版」，實為：${picked.note}`);
});

check("舊任務沿用舊版：時間戳解析（ISO 字串／毫秒數／秒數物件）", () => {
  if (lib.parseTimestampMs("2025-03-01T00:00:00.000Z") !== Date.parse("2025-03-01T00:00:00.000Z")) throw new Error("ISO 字串解析錯誤");
  if (lib.parseTimestampMs(1740787200000) !== 1740787200000) throw new Error("毫秒數解析錯誤");
  if (lib.parseTimestampMs({ seconds: 1740787200, nanoseconds: 0 }) !== 1740787200000) throw new Error("秒數物件解析錯誤");
  if (lib.parseTimestampMs("不是日期") !== null) throw new Error("非法日期應回 null");
  if (lib.parseTimestampMs(null) !== null) throw new Error("null 應回 null");
});

/* ---------------- 1. 第 4 期定期修審 ---------------- */

check("第 4 期：到期日——每年審閱取下次審閱日，3 年修訂取最近修訂日＋3 年", () => {
  const dates = lib.reviewDueDates(makeDoc());
  if (dates.annualDue !== "2025-01-15") throw new Error(`每年審閱到期日應為 2025-01-15，實為 ${dates.annualDue}`);
  if (dates.revisionDue !== "2027-01-15") throw new Error(`3 年修訂到期日應為 2027-01-15，實為 ${dates.revisionDue}`);
  const noRevision = lib.reviewDueDates(makeDoc({ lastRevisionDate: "", announceDate: "2023-02-28" }));
  if (noRevision.revisionDue !== "2026-02-28") throw new Error(`無修訂日時應以制定日期＋3 年，實為 ${noRevision.revisionDue}`);
});

check("第 4 期：到期狀態——逾期／即將到期（設定天數內）／正常／未排定", () => {
  if (lib.reviewDueState("2025-01-15", "2025-02-01", [30]) !== "逾期") throw new Error("已過期應為逾期");
  if (lib.reviewDueState("2025-01-15", "2025-01-01", [30]) !== "即將到期") throw new Error("到期前 30 天內應為即將到期");
  if (lib.reviewDueState("2025-01-15", "2024-06-01", [30]) !== "正常") throw new Error("到期前超過設定天數應為正常");
  if (lib.reviewDueState("", "2025-01-01", [30]) !== "未排定") throw new Error("無到期日應為未排定");
});

check("第 4 期：系統自動派案——到期才派、已有進行中案件不重複派、非正式不派", () => {
  const doc = makeDoc();
  const created = lib.autoAssignReviewCases([doc], [], actor, "2025-01-01", settings);
  if (created.length !== 1) throw new Error(`到期前 30 天內應派 1 案，實為 ${created.length} 案`);
  if (created[0].kind !== "每年審閱") throw new Error("應先派每年審閱案");
  if (created[0].assignedTo !== "U1") throw new Error("應派給文件負責人");
  if (created[0].status !== "待審閱") throw new Error("未逾期應為待審閱");
  const again = lib.autoAssignReviewCases([doc], created, actor, "2025-01-01", settings);
  if (again.length !== 0) throw new Error("已有進行中案件不應重複派案");
  const draft = makeDoc({ status: "草稿" });
  if (lib.autoAssignReviewCases([draft], [], actor, "2025-01-01", settings).length !== 0) {
    throw new Error("草稿不應派案");
  }
  const overdue = lib.autoAssignReviewCases([doc], [], actor, "2025-02-01", settings);
  if (overdue.length !== 1 || overdue[0].status !== "逾期") throw new Error("逾期派案狀態應記逾期");
  const done = [{ ...created[0], status: "已完成" }];
  if (lib.autoAssignReviewCases([doc], done, actor, "2025-01-01", settings).length !== 1) {
    throw new Error("已完成案件不擋下次派案（下次到期應可再派）");
  }
  if (lib.shouldAutoAssign(doc, "每年審閱", [], "2024-06-01", settings)) {
    throw new Error("未到提醒天數不應派案");
  }
});

check("第 4 期：到期清單只列正式文件且到期者；手動催繳只記軌跡＋記次", () => {
  const rows = lib.dueReviewDocs([makeDoc(), makeDoc({ id: "gd-2", code: "C-002", status: "草稿" })], "2025-01-01", settings);
  if (rows.length !== 1) throw new Error(`到期清單應只列 1 份正式文件，實為 ${rows.length} 份`);
  const created = lib.autoAssignReviewCases([makeDoc()], [], actor, "2025-02-01", settings)[0];
  const reminded = lib.manualRemindReviewCase(created, actor, "組長／督導");
  if (reminded.manualRemindCount !== 1) throw new Error("手動催繳應記次 1");
  if (reminded.escalatedTo !== "組長／督導") throw new Error("手動催繳應寫入升級對象");
  if (reminded.status !== "逾期") throw new Error("手動催繳不應改狀態");
  const done = lib.completeReviewCase(reminded, actor);
  if (done.status !== "已完成") throw new Error("完成後狀態應為已完成");
  const refreshed = lib.refreshReviewCaseStatus(
    { ...created, status: "待審閱", dueDate: "2025-01-15" },
    "2025-02-01",
  );
  if (refreshed.status !== "逾期") throw new Error("已過期應刷新為逾期");
});

/* ---------------- 2. 第 5 期編號與匯入 ---------------- */

check("第 5 期：匯入範本表頭依序為類別／子類／編號／名稱／負責單位／負責人／制定日期／修訂日期／審閱日期／狀態；解析只擋錯誤的列", () => {
  const template = lib.documentImportTemplateRows();
  const expectedHead = ["類別", "子類", "編號", "名稱", "負責單位", "負責人", "制定日期", "修訂日期", "審閱日期", "狀態"];
  if (JSON.stringify(template[0].slice(0, 10)) !== JSON.stringify(expectedHead)) {
    throw new Error(`範本表頭前 10 欄應為 ${expectedHead.join("／")}，實為 ${template[0].slice(0, 10).join("／")}`);
  }
  if (!template[0].includes("版次")) throw new Error("範本表頭應含版次");
  // 2026-12-05：範本改為 13 欄（子類加回、插在類別之後；下次審閱日／適用範圍仍不在範本），列資料同步新表頭。
  const header = template[0];
  const rows = [
    header,
    ["照護標準", "專科", "護理-腫瘤-3-0029", "照護標準甲", "9B", "廖O凱", "2024-01-15", "2024-01-15", "2024-01-15", "正式", "v2.0", "", ""],
    ["照護標準", "專科", "護理-腫瘤-3-0029", "重複編號", "9B", "廖O凱", "", "", "", "", "", "", ""],
    ["照護標準", "專科", "", "缺編號", "", "", "", "", "", "", "", "", ""],
    ["不是五類", "", "C-999", "類別錯誤", "", "", "", "", "", "", "", "", ""],
    ["護理技術", "", "C-100", "版次預設", "", "", "", "", "", "", "", "", ""],
  ];
  // v1.89.30 新檔蓋舊檔：同批重複編號以後一列為準覆蓋前一列（仍只算一筆），不再跳過。
  const { valid, errors, warnings, skipped, overwrites } = lib.parseGuidelineDocImportRows(rows, new Set());
  if (valid.length !== 3) throw new Error(`應通過 3 列（重複編號覆蓋後只算一筆、類別錯誤改警告匯入），實為 ${valid.length} 列`);
  if (errors.length !== 1) throw new Error(`應只擋編號未填 1 列，實為 ${errors.length} 列：${errors.join("｜")}`);
  if (skipped.length !== 0) throw new Error(`重複編號不再跳過，skipped 應為空，實為 ${skipped.join("｜")}`);
  if (overwrites.length !== 1 || !overwrites[0].includes("護理-腫瘤-3-0029")) throw new Error(`應列覆蓋 1 筆，實為 ${overwrites.join("｜")}`);
  const dup = valid.find((item) => item.code === "護理-腫瘤-3-0029");
  if (!dup || dup.action !== "覆蓋" || dup.name !== "重複編號") throw new Error("同批重複編號應以後一列為準、action 為覆蓋");
  if (!warnings.some((w) => w.includes("C-999") && w.includes("不在文件類別清單"))) throw new Error("類別錯誤列應列警告");
  if (dup.version !== "v1.0") throw new Error("覆蓋列版次未填應預設 v1.0");
  if (valid[2].version !== "v1.0") throw new Error("版次未填應預設 v1.0");
  if (valid[0].status !== "正式") throw new Error("狀態有填「正式」應用填的狀態");
  if (valid[2].status !== "正式") throw new Error("狀態未填應預設正式");
  const existing = lib.parseGuidelineDocImportRows(rows, new Set(["護理-腫瘤-3-0029"]));
  if (existing.valid.length !== 3) throw new Error("既有編號兩列應覆蓋（以後一列為準）、其餘兩列（類別錯誤改警告、C-100）應通過");
  if (existing.overwrites.length !== 2) throw new Error(`既有編號應列覆蓋 2 筆，實為 ${existing.overwrites.join("｜")}`);
  if (existing.skipped.length !== 0) throw new Error("重複編號不再跳過，skipped 應為空");
});

check("第 5 期：匯入成正式文件，版次於匯入時登錄、軌跡記批次匯入", () => {
  const { valid } = lib.parseGuidelineDocImportRows(lib.documentImportTemplateRows().slice(0, 1).concat([
    ["照護標準", "專科", "護理-腫瘤-3-0029", "非黑色素瘤皮膚癌照護標準", "9B", "廖O凱", "2024-01-15", "2024-01-15", "2024-01-15", "正式", "v1.0", "", "紙本匯入"],
  ]), new Set());
  const doc = lib.buildImportedGuidelineDoc(valid[0], actor);
  if (doc.status !== "正式") throw new Error("匯入文件狀態應為正式");
  if (doc.version !== "v1.0") throw new Error("匯入版次應為登錄的 v1.0");
  if (doc.code !== "護理-腫瘤-3-0029") throw new Error("編號應沿用院內既有編號");
  if (!doc.history.some((entry) => entry.action === "批次匯入")) throw new Error("軌跡應記批次匯入");
});

/* ---------------- 3. 第 6 期閱讀簽收 ---------------- */

const users = [
  { staffId: "N1", name: "護理師甲", unitCode: "9B" },
  { staffId: "N2", name: "護理師乙", unitCode: "9C" },
  { staffId: "N3", name: "護理師丙", unitCode: "9B" },
];

check("第 6 期：適用範圍篩選——全院全員，指定單位只列該單位人員", () => {
  if (lib.receiptAudience(makeDoc(), users).length !== 3) throw new Error("全院應含全部人員");
  const scoped = lib.receiptAudience(makeDoc({ scope: "指定單位", scopeUnitCodes: ["9B"] }), users);
  if (scoped.length !== 2) throw new Error("指定單位應只列 9B 人員");
});

check("第 6 期：人×版本進度——已簽／未簽分開，同一版不可重複簽收", () => {
  const doc = makeDoc();
  const receipt = lib.buildReceipt(doc, users[0], "系統簽核");
  if (receipt.id !== "gd-1__v1.0__N1") throw new Error(`簽收 id 應為文件＋版次＋職編，實為 ${receipt.id}`);
  if (receipt.version !== "v1.0") throw new Error("簽收應記版次");
  const progress = lib.receiptProgress(users, [receipt]);
  if (progress.total !== 3 || progress.signed !== 1 || progress.pending.length !== 2) {
    throw new Error(`進度應為 1／3、未簽 2 人，實為 ${progress.signed}／${progress.total}、未簽 ${progress.pending.length} 人`);
  }
  if (!lib.canSignReceipt(doc, users[1], [receipt], "輸入記名").ok) throw new Error("未簽者應可簽收");
  if (lib.canSignReceipt(doc, users[0], [receipt], "系統簽核").ok) throw new Error("同一版已簽收不可重複簽收");
  if (lib.canSignReceipt(doc, users[1], [receipt], "").ok) throw new Error("未選簽收方式不可簽收");
  if (lib.canSignReceipt(makeDoc({ status: "草稿" }), users[1], [], "系統簽核").ok) {
    throw new Error("非正式文件不可簽收");
  }
  const scoped = makeDoc({ scope: "指定單位", scopeUnitCodes: ["9B"] });
  if (lib.canSignReceipt(scoped, users[1], [], "系統簽核").ok) throw new Error("適用範圍外不須簽收");
});

check("靜態接線：新集合規則層放行、文件頁有定期修審／批次匯入／閱讀簽收區塊", () => {
  const rules = readFileSync(resolve(ROOT, "firestore.rules"), "utf8");
  if (!rules.includes("match /guidelineDocReviews/{id}")) throw new Error("firestore.rules 應放行 guidelineDocReviews");
  if (!rules.includes("match /guidelineDocReceipts/{id}")) throw new Error("firestore.rules 應放行 guidelineDocReceipts");
  if (!rules.includes("request.resource.data.get('staffId', '') == staffId()")) throw new Error("簽收建立應限本人職編");
  const rls = readFileSync(resolve(ROOT, "supabase/03-rls.sql"), "utf8");
  if (!rls.includes("'guidelineDocReviews'")) throw new Error("supabase RLS col_kind 應分類 guidelineDocReviews");
  if (!rls.includes("'guidelineDocReceipts'")) throw new Error("supabase RLS col_kind 應分類 guidelineDocReceipts");
  if (!rls.includes("when 'guidelineDocReceipts' then coalesce(d->>'staffId', '') = app.staff_id()")) {
    throw new Error("supabase RLS 應限本人建簽收");
  }
  const page = readFileSync(resolve(ROOT, "src/features/DocumentsPage.tsx"), "utf8");
  if (!page.includes("定期修審")) throw new Error("文件頁應有定期修審區塊");
  if (!page.includes("批次匯入")) throw new Error("文件頁應有批次匯入區塊");
  if (!page.includes("閱讀簽收")) throw new Error("文件頁應有閱讀簽收區塊");
  if (!page.includes("loadReviewCases") || !page.includes("loadReceiptsForDoc")) {
    throw new Error("文件頁應載入審閱案與簽收紀錄");
  }
  const exec = readFileSync(resolve(ROOT, "src/features/ReviewExecutePage.tsx"), "utf8");
  if (!exec.includes("pickLegacyFrozenAuditForm")) throw new Error("執行頁舊任務應走沿用舊版選題");
  if (!exec.includes("setFrozenVersionNote(picked.note)")) throw new Error("執行頁應把選題註記顯示出來");
  const indicators = readFileSync(resolve(ROOT, "src/lib/indicators.ts"), "utf8");
  if (!indicators.includes("此任務建立時未凍結版本，沿用舊版")) throw new Error("舊任務註記應寫沿用舊版");
});

console.log(`\n${pass} passed`);
