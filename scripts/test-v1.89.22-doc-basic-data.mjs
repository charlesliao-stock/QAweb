/**
 * 文件管理基本資料改動斷言測試（2026-12-05，純函式驗證＋靜態接線，無需 emulator）：
 * 1. 兩欄不再出現：新範本表頭／範例列無下次審閱日／適用範圍；表單與內頁無這兩欄。
 *    子類已於同日加回（見 test-v1.89.22-doc-subcategory.mjs），本檔只斷言其餘兩欄仍去除。
 * 2. 舊檔仍可匯入：舊 Excel 表頭含下次審閱日／適用範圍時值存入模型（不刪資料）；舊 Word 標記
 *    （適用範圍／公告日／最近修訂日／最近審閱日）仍認，值存入模型；子類標記見子類測試檔。
 * 3. 改名一致：表單、內頁、範本、Word 新標記皆用制定日期／修訂日期／審閱日期；
 *    舊名只作匯入／Word 解析別名，不再出現在表單與內頁顯示。
 * 4. 狀態測試開關：DOCUMENT_STATUS_MANUAL_TEST_MODE＝true，開關旁有正式上線改回
 *    false 的註解；表單狀態欄依開關切換可改下拉／不可手填。
 * 5. 品管審核表不顯示：頁面無該表單區塊與內頁摘要行；送審不再以審核表擋下；
 *    reviewForm 資料仍保留（normalize／快照含該欄位）。
 * 6. 影響面寫明：新文件下次審閱日恆空 → 每年審閱到期「未排定」；diff 不再比對
 *    適用範圍（子類已加回，diff 恢復比對）；既有子類模板 key 仍可解析。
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
  "/tmp/documents-basic-data-test.ts",
  `export { documentImportTemplateRows, parseGuidelineDocImportRows, parseGuidelineDocFromWordText, buildImportedGuidelineDoc, buildGuidelineDocVersionSnapshot, diffGuidelineDoc, emptyGuidelineDoc, normalizeGuidelineDoc, reviewDueDates, submitForReview, cloneTemplateSteps, templateKeyFor, DOCUMENT_IMPORT_HEADERS, DOCUMENT_STATUS_MANUAL_TEST_MODE, DOCUMENT_STATUSES } from "${ROOT}/src/lib/documents";\n`,
);
await build({
  entryPoints: ["/tmp/documents-basic-data-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/documents-basic-data-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/documents-basic-data-test.cjs")("/tmp/documents-basic-data-test.cjs");

const actor = { id: "A1", name: "幹事" };
const H = [...lib.DOCUMENT_IMPORT_HEADERS];
const page = readFileSync(resolve(ROOT, "src/features/DocumentsPage.tsx"), "utf8");
const libSource = readFileSync(resolve(ROOT, "src/lib/documents.ts"), "utf8");
const REMOVED = ["下次審閱日", "適用範圍"];

/* ---------------- 1. 兩欄不再出現（子類已加回，見子類測試檔） ---------------- */

check("新範本表頭 13 欄，含子類、不含下次審閱日／適用範圍；範例列對齊", () => {
  const expected = ["類別", "子類", "編號", "名稱", "負責單位", "負責人", "制定日期", "修訂日期", "審閱日期", "狀態", "版次", "附件", "修訂摘要"];
  assert(eq(H, expected), `表頭應為 ${expected.join("／")}，實為 ${H.join("／")}`);
  const template = lib.documentImportTemplateRows();
  assert(template.length === 2, "範本應為表頭＋一列範例");
  assert(template[1].length === template[0].length, "範例列欄數應與表頭一致");
  for (const field of REMOVED) {
    assert(!template[0].includes(field), `表頭不應含「${field}」`);
    assert(!template[1].includes(field), `範例列不應含「${field}」`);
  }
  assert(template[1][10] === "v1.0", `範例版次應為 v1.0，實為 ${template[1][10]}`);
});

check("表單無下次審閱日／適用範圍欄位；內頁無這兩欄顯示（子類已加回）", () => {
  assert(!page.includes('<label className="form-field">下次審閱日'), "表單不應有下次審閱日欄位");
  assert(!page.includes('<label className="form-field">適用單位範圍'), "表單不應有適用範圍欄位");
  assert(!page.includes("指定單位代碼"), "表單不應有指定單位代碼欄位");
  assert(!page.includes("<b>下次審閱日</b>"), "內頁不應顯示下次審閱日");
  assert(!page.includes("<b>適用範圍</b>"), "內頁不應顯示適用範圍");
  // 註：「子類」已加回表單與內頁（見 test-v1.89.22-doc-subcategory.mjs），此處不再斷言其不存在。
});

/* ---------------- 2. 舊檔仍可匯入（資料不刪） ---------------- */

check("舊 Excel 表頭含下次審閱日／適用範圍仍可匯入，值存入模型", () => {
  const oldHeader = ["類別", "編號", "名稱", "負責單位", "負責人", "制定日期", "修訂日期", "審閱日期", "狀態", "子類", "版次", "下次審閱日", "適用範圍", "附件", "修訂摘要"];
  const rows = [
    oldHeader,
    ["照護標準", "C-100", "舊檔文件", "9B", "廖苡凱", "2024-01-15", "2024-01-15", "2024-01-15", "正式", "專科", "v1.0", "2025-01-15", "全院", "", ""],
  ];
  const { valid, errors } = lib.parseGuidelineDocImportRows(rows, new Set(), { knownOwnerNames: new Set(["廖苡凱"]) });
  assert(errors.length === 0, `舊檔應無錯誤，實為 ${errors.join("｜")}`);
  assert(valid.length === 1, "舊檔應通過 1 列");
  assert(valid[0].subCategory === "專科", "子類應存入模型");
  assert(valid[0].nextReviewDate === "2025-01-15", "下次審閱日應存入模型");
  assert(valid[0].scope === "全院", "適用範圍應存入模型");
  const doc = lib.buildImportedGuidelineDoc(valid[0], actor);
  assert(doc.subCategory === "專科" && doc.nextReviewDate === "2025-01-15" && doc.scope === "全院", "匯入建檔應保留子類／下次審閱日／適用範圍值");
  const snapshot = lib.buildGuidelineDocVersionSnapshot(doc, "測試");
  assert(snapshot.subCategory === "專科" && snapshot.nextReviewDate === "2025-01-15" && snapshot.scope === "全院", "版本快照應保留子類／下次審閱日／適用範圍值");
});

check("舊 Word 標記（適用範圍／公告日／最近修訂日／最近審閱日）仍認，值存入模型；子類標記見子類測試檔", () => {
  const text = [
    "編號：護理-腫瘤-3-0100",
    "主題：舊 Word 文件",
    "類別：照護標準",
    "子類：專科",
    "適用範圍：全院",
    "公告日：2024-01-15",
    "最近修訂日：2024-02-01",
    "最近審閱日：2024-03-01",
  ].join("\n");
  const { row, error } = lib.parseGuidelineDocFromWordText(text, "old.docx", new Set());
  assert(!error, `應無錯誤，實為 ${error}`);
  assert(row, "應解析出列");
  assert(row.subCategory === "專科", `子類舊標記應存入，實為 ${row.subCategory}`);
  assert(row.scope === "全院", `適用範圍舊標記應存入，實為 ${row.scope}`);
  assert(row.announceDate === "2024-01-15", "公告日舊標記應對到制定日期");
  assert(row.lastRevisionDate === "2024-02-01", "最近修訂日舊標記應對到修訂日期");
  assert(row.lastReviewDate === "2024-03-01", "最近審閱日舊標記應對到審閱日期");
});

check("normalize 既有資料子類／下次審閱日／適用範圍值不丟失", () => {
  const doc = lib.normalizeGuidelineDoc("g1", {
    code: "C-101", name: "既有文件", category: "照護標準",
    subCategory: "技術", nextReviewDate: "2025-06-01",
    scope: "指定單位", scopeUnitCodes: ["9B"], status: "正式",
  });
  assert(doc.subCategory === "技術", "normalize 應保留子類");
  assert(doc.nextReviewDate === "2025-06-01", "normalize 應保留下次審閱日");
  assert(doc.scope === "指定單位" && doc.scopeUnitCodes[0] === "9B", "normalize 應保留適用範圍");
});

/* ---------------- 3. 改名一致 ---------------- */

check("表單與內頁用制定日期／修訂日期／審閱日期，舊名不再作顯示", () => {
  assert(page.includes('<label className="form-field">制定日期'), "表單應有制定日期");
  assert(page.includes('<label className="form-field">修訂日期'), "表單應有修訂日期");
  assert(page.includes('<label className="form-field">審閱日期'), "表單應有審閱日期");
  assert(page.includes("<b>制定日期</b>"), "內頁應顯示制定日期");
  assert(page.includes("<b>修訂日期</b>"), "內頁應顯示修訂日期");
  assert(page.includes("<b>審閱日期</b>"), "內頁應顯示審閱日期");
  assert(!page.includes("<b>公告日</b>"), "內頁不應再顯示公告日");
  assert(!page.includes('<label className="form-field">公告日'), "表單不應再顯示公告日");
  assert(!page.includes("最近修訂日") && !page.includes("最近審閱日"), "頁面不應再出現最近修訂日／最近審閱日");
  assert(page.includes('SortTh label="制定日期"'), "清單應顯示制定日期");
  assert(page.includes('SortTh label="修訂日期"'), "清單應顯示修訂日期");
  assert(page.includes('SortTh label="審閱日期"'), "清單應顯示審閱日期");
});

check("Word 新標記用新名；舊名只作別名（lib 內保留對照）", () => {
  const text = [
    "編號：護理-腫瘤-3-0101",
    "名稱：新標記文件",
    "制定日期：2024-01-15",
    "修訂日期：2024-02-01",
    "審閱日期：2024-03-01",
  ].join("\n");
  const { row, error } = lib.parseGuidelineDocFromWordText(text, "new.docx", new Set());
  assert(!error, `應無錯誤，實為 ${error}`);
  assert(row && row.announceDate === "2024-01-15", "制定日期新標記應解析");
  assert(row.lastRevisionDate === "2024-02-01", "修訂日期新標記應解析");
  assert(row.lastReviewDate === "2024-03-01", "審閱日期新標記應解析");
  assert(libSource.includes('"公告日": "制定日期"'), "匯入別名應保留公告日→制定日期");
  assert(libSource.includes('"最近修訂日": "修訂日期"'), "匯入別名應保留最近修訂日→修訂日期");
  assert(libSource.includes('"最近審閱日": "審閱日期"'), "匯入別名應保留最近審閱日→審閱日期");
});

/* ---------------- 4. 狀態測試開關 ---------------- */

check("狀態手動調整測試開關為 true，且有正式上線改回 false 的註解", () => {
  assert(lib.DOCUMENT_STATUS_MANUAL_TEST_MODE === true, "測試期間開關應為 true");
  assert(
    libSource.includes("DOCUMENT_STATUS_MANUAL_TEST_MODE") && libSource.includes("正式上線前") && libSource.includes("改回 false"),
    "開關旁應有正式上線前改回 false 的註解",
  );
  assert(libSource.includes("狀態由審核流程決定"), "開關註解應說明改回後狀態由審核流程決定");
});

check("表單狀態欄依開關切換：測試期為可改下拉，正式為不可手填", () => {
  assert(page.includes("DOCUMENT_STATUS_MANUAL_TEST_MODE ? ("), "表單狀態欄應依開關切換");
  assert(page.includes("測試期間可手動調整"), "測試期狀態欄應標明可手動調整");
  assert(page.includes("狀態（由審核流程決定，不可手填）"), "正式模式狀態欄應標明不可手填");
  assert(page.includes("正式上線前改回依審核流程"), "表單說明應提到正式上線前改回依審核流程");
});

/* ---------------- 5. 品管審核表不顯示 ---------------- */

check("頁面無品管審核表區塊與內頁摘要行", () => {
  assert(!page.includes("<h3>品管審核表"), "表單不應有品管審核表區塊");
  assert(!page.includes("<b>品管審核表：</b>"), "內頁不應有品管審核表摘要行");
  assert(!page.includes("REVIEW_CONFIRM_ITEMS"), "頁面不應再引用確認項目清單");
  assert(!page.includes("draft.reviewForm"), "頁面不應再讀寫 reviewForm");
});

check("送審不再以審核表擋下；reviewForm 資料仍保留在模型內", () => {
  const doc = {
    ...lib.emptyGuidelineDoc(),
    id: "t1", code: "C-102", name: "測試文件",
    category: "照護標準", subCategory: "", ownerId: "U1", ownerName: "送審者",
  };
  // 審核表全空（未勾、未簽名）仍可送審
  const result = lib.submitForReview(doc, lib.cloneTemplateSteps(), { id: "U1", name: "送審者" });
  assert(result.ok && result.doc, `未填審核表應可送審，實為：${result.reason}`);
  assert(result.doc.status === "送審中", "送審後狀態應為送審中");
  const normalized = lib.normalizeGuidelineDoc("t1", {
    code: "C-102", reviewForm: { confirmChecked: { 內容: true }, signatureMethod: "系統簽核", signedName: "甲", signedAt: "2026-01-01", signatureNote: "" },
  });
  assert(normalized.reviewForm.confirmChecked["內容"] === true, "normalize 應保留既有 reviewForm 勾選");
  assert(normalized.reviewForm.signedName === "甲", "normalize 應保留既有 reviewForm 簽名人");
  const snapshot = lib.buildGuidelineDocVersionSnapshot(normalized, "測試");
  assert(snapshot.reviewForm && typeof snapshot.reviewForm === "object", "版本快照應保留 reviewForm");
});

/* ---------------- 6. 影響面 ---------------- */

check("v1.89.27 每年審閱到期改重算：新文件無審閱日亦有到期日（制定日＋12 個月），不再恆空未排定", () => {
  const doc = { ...lib.emptyGuidelineDoc(), id: "t2", nextReviewDate: "", lastRevisionDate: "2024-01-15", announceDate: "2024-01-15" };
  const dates = lib.reviewDueDates(doc);
  assert(dates.annualDue === "2025-01-15", `新文件每年審閱到期應為制定日＋12 個月＝2025-01-15（不再讀恆空的 nextReviewDate），實為 ${dates.annualDue}`);
  assert(dates.revisionDue === "2027-01-15", `修訂到期應為修訂日期＋36 個月，實為 ${dates.revisionDue}`);
  assert(libSource.includes("不再讀恆空的"), "程式內應註明每年審閱到期不再讀恆空的 nextReviewDate");
});

check("diff 不再比對適用範圍、恢復比對子類；既有子類模板 key 仍可解析", () => {
  const oldDoc = { ...lib.emptyGuidelineDoc(), id: "t3", code: "C-103", name: "甲", category: "照護標準", subCategory: "專科", scope: "全院", scopeUnitCodes: [] };
  const scopeOnly = { ...oldDoc, scope: "指定單位", scopeUnitCodes: ["9B"] };
  assert(lib.diffGuidelineDoc(oldDoc, scopeOnly).length === 0, "只改適用範圍時 diff 應為空");
  const subOnly = { ...oldDoc, subCategory: "技術" };
  const subLines = lib.diffGuidelineDoc(oldDoc, subOnly);
  assert(subLines.length === 1 && subLines[0].includes("類別"), `只改子類時 diff 應有一行類別，實為 ${subLines.join("｜")}`);
  assert(lib.templateKeyFor("照護標準", "專科") === "照護標準／專科", "既有子類模板 key 仍應解析");
  assert(lib.templateKeyFor("照護標準", "") === "照護標準", "新文件（無子類）模板 key 應為類別");
});

console.log(`\nPASS ${pass} checks`);
