/**
 * QI v1.89.65 資料層：衛教教材類別修復（使用者 2026-12-09 回報）。
 *
 * 背景：3.xlsx 的 276 筆衛教教材，類別欄寫「衛教指導教材」，不在程式接受
 * 清單，寬鬆匯入時被強制改存為「照護標準」；文件管理清單選「衛教教材」
 * 因此為 0 筆（見 hidden_files/health_edu_missing_investigation_20261209.md）。
 *
 * 本棒只做資料層（不動 DocumentsPage.tsx、不動版號、不推版）：
 * 1. DOCUMENT_CATEGORY_TARGETS 補「衛教指導教材」→「衛教教材」映射。
 * 2. 編號規則：編號含「護理-衛教」時類別強制為「衛教教材」，不受 Excel
 *    類別欄影響（storedDocumentCategory／parseGuidelineDocImportRows／
 *    normalizeGuidelineDoc／buildImportedGuidelineDoc／
 *    buildOverwriteGuidelineDoc 共用同一規則；「指標」109 筆不動）。
 * 3. 新增 batchFixHealthEduCategory（給下一棒 UI 按鈕呼叫）：全量讀取後
 *    前端依編號過濾，把其中類別非衛教教材者改為衛教教材；子類不動、
 *    冪等、單筆失敗列入 failed。
 *
 * 第二棒（UI＋推版，v1.89.65）補第 5 節：DocumentsPage 清單上方
 * 「批次更正衛教類別」按鈕僅管理員可見，點按呼叫批次函式、跑完顯示
 * 更正筆數與失敗編號並重新載入清單；版號升為 1.89.65。
 *
 * 註：批次更正函式本體需登入 Firestore，本機不呼叫（不寫線上資料）；
 * 以純函式 planHealthEduCategoryFix（假資料）驗更正邏輯，以原始碼
 * 靜態斷言驗本體接線（全量讀取、setDoc merge、failed 蒐集）。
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
function has(src, frag, msg) {
  assert(src.includes(frag), msg);
}
function lacks(src, frag, msg) {
  assert(!src.includes(frag), msg);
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
  "/tmp/documents-health-edu-category-fix-test.ts",
  `export { DOCUMENT_CATEGORY_TARGETS, documentCategoryTarget, storedDocumentCategory, isHealthEduCode, parseGuidelineDocImportRows, normalizeGuidelineDoc, buildImportedGuidelineDoc, buildOverwriteGuidelineDoc, planHealthEduCategoryFix, batchFixHealthEduCategory, emptyGuidelineDoc, DOCUMENT_IMPORT_HEADERS } from "${ROOT}/src/lib/documents";\n`,
);
await build({
  entryPoints: ["/tmp/documents-health-edu-category-fix-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/documents-health-edu-category-fix-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/documents-health-edu-category-fix-test.cjs")("/tmp/documents-health-edu-category-fix-test.cjs");

const docsLib = readFileSync(resolve(ROOT, "src/lib/documents.ts"), "utf8");
const docsPage = readFileSync(resolve(ROOT, "src/features/DocumentsPage.tsx"), "utf8");
const versionTs = readFileSync(resolve(ROOT, "src/version.ts"), "utf8");
const packageJson = readFileSync(resolve(ROOT, "package.json"), "utf8");

const H = [...lib.DOCUMENT_IMPORT_HEADERS];
/** 依表頭順序組一列（未指定的欄留空）。 */
function row(values) {
  return H.map((header) => values[header] ?? "");
}

/* ---------------- 1. 「衛教指導教材」→「衛教教材」映射 ---------------- */

check("對照表補別名：衛教指導教材 → 衛教教材（子類空）", () => {
  assert(
    eq(lib.DOCUMENT_CATEGORY_TARGETS["衛教指導教材"], { category: "衛教教材", subCategory: "" }),
    `對照表應有衛教指導教材 → 衛教教材，實為 ${JSON.stringify(lib.DOCUMENT_CATEGORY_TARGETS["衛教指導教材"])}`,
  );
  assert(
    lib.documentCategoryTarget("衛教指導教材").category === "衛教教材",
    "documentCategoryTarget(衛教指導教材) 應為衛教教材",
  );
  assert(
    lib.storedDocumentCategory("衛教指導教材") === "衛教教材",
    "storedDocumentCategory(衛教指導教材) 應為衛教教材",
  );
});

/* ---------------- 2. 編號規則：含「護理-衛教」強制衛教教材 ---------------- */

check("isHealthEduCode：含護理-衛教為真，其餘為假", () => {
  assert(lib.isHealthEduCode("護理-衛教-1-001") === true, "護理-衛教-1-001 應為真");
  assert(lib.isHealthEduCode("護理-衛教-30-001") === true, "護理-衛教-30-001 應為真");
  assert(lib.isHealthEduCode("護理-腫瘤-3-0029") === false, "護理-腫瘤-3-0029 應為假");
  assert(lib.isHealthEduCode("") === false, "空編號應為假");
});

check("storedDocumentCategory：編號規則優先於類別欄與未知值退回", () => {
  assert(
    lib.storedDocumentCategory("照護標準", "護理-衛教-30-001") === "衛教教材",
    "類別欄照護標準＋衛教編號應強制為衛教教材",
  );
  assert(
    lib.storedDocumentCategory("未知類別", "護理-衛教-1-001") === "衛教教材",
    "未知類別＋衛教編號應為衛教教材（不退回照護標準）",
  );
  assert(
    lib.storedDocumentCategory("照護標準", "護理-腫瘤-3-0029") === "照護標準",
    "非衛教編號應維持原類別",
  );
  assert(
    lib.storedDocumentCategory("未知類別", "護理-腫瘤-3-0029") === "照護標準",
    "非衛教編號＋未知類別仍退回照護標準（舊行為不變）",
  );
});

check("parseGuidelineDocImportRows：類別欄衛教指導教材 → 衛教教材（3.xlsx 實況）", () => {
  const rows = [
    H,
    row({ 類別: "衛教指導教材", 子類: "", 編號: "護理-衛教-1-001", 名稱: "心臟手術後自我照顧須知", 負責單位: "10A", 負責人: "周安妮", 狀態: "正式" }),
  ];
  const { valid, errors } = lib.parseGuidelineDocImportRows(rows, new Set());
  assert(errors.length === 0, `不應有錯誤，實為 ${JSON.stringify(errors)}`);
  assert(valid.length === 1 && valid[0].category === "衛教教材", `解析後類別應為衛教教材，實為 ${valid[0]?.category}`);
});

check("parseGuidelineDocImportRows：編號規則覆蓋類別欄（誤填照護標準亦改回衛教教材）", () => {
  const rows = [
    H,
    row({ 類別: "照護標準", 子類: "", 編號: "護理-衛教-30-001", 名稱: "衛教X", 負責單位: "10A", 負責人: "周安妮", 狀態: "正式" }),
    row({ 類別: "照護標準", 子類: "專科", 編號: "護理-腫瘤-3-0029", 名稱: "腫瘤照護", 負責單位: "9B", 負責人: "廖苡凱", 狀態: "正式" }),
    row({ 類別: "指標", 子類: "", 編號: "護理-指標-1-001", 名稱: "指標X", 負責單位: "10A", 負責人: "周安妮", 狀態: "正式" }),
  ];
  const { valid, errors, warnings } = lib.parseGuidelineDocImportRows(rows, new Set());
  assert(errors.length === 0, `不應有錯誤，實為 ${JSON.stringify(errors)}`);
  assert(valid[0].category === "衛教教材", `衛教編號＋照護標準欄應為衛教教材，實為 ${valid[0].category}`);
  assert(valid[1].category === "照護標準", `非衛教編號應維持照護標準，實為 ${valid[1].category}`);
  assert(valid[2].category === "照護標準", `「指標」類別欄仍走舊邏輯（本次不動），實為 ${valid[2].category}`);
  assert(
    warnings.some((w) => w.includes("護理-衛教") && w.includes("衛教教材")),
    `編號規則改寫時應留警告，實為 ${JSON.stringify(warnings)}`,
  );
});

check("normalizeGuidelineDoc：已入庫的照護標準＋衛教編號，讀取時正規化為衛教教材", () => {
  const norm = lib.normalizeGuidelineDoc("id1", { code: "護理-衛教-1-001", category: "照護標準", status: "正式" });
  assert(norm.category === "衛教教材", `讀取正規化應為衛教教材，實為 ${norm.category}`);
  const other = lib.normalizeGuidelineDoc("id2", { code: "護理-腫瘤-3-0029", category: "照護標準", status: "正式" });
  assert(other.category === "照護標準", "非衛教編號讀取時應維持照護標準");
});

check("buildImportedGuidelineDoc／buildOverwriteGuidelineDoc：建檔時亦套用編號規則", () => {
  const actor = { id: "A1", name: "幹事" };
  const importRow = {
    code: "護理-衛教-30-001", name: "衛教X", category: "照護標準", subCategory: "",
    ownerUnit: "10A", ownerName: "周安妮", version: "v1.0",
    announceDate: "", lastRevisionDate: "", lastReviewDate: "", nextReviewDate: "",
    status: "正式", scope: "全院", attachments: [], revisionSummary: "",
  };
  const built = lib.buildImportedGuidelineDoc(importRow, actor);
  assert(built.category === "衛教教材", `新增建檔應為衛教教材，實為 ${built.category}`);
  const oldDoc = { ...lib.emptyGuidelineDoc(), id: "old1", code: "護理-衛教-30-001", category: "照護標準", status: "正式" };
  const overwritten = lib.buildOverwriteGuidelineDoc(oldDoc, importRow, actor);
  assert(overwritten.ok === true, `覆蓋應成功，實為 ${JSON.stringify(overwritten.reason)}`);
  assert(overwritten.doc.category === "衛教教材", `覆蓋建檔應為衛教教材，實為 ${overwritten.doc.category}`);
});

/* ---------------- 3. 批次更正：待辦清單（假資料驗邏輯） ---------------- */

function fakeDoc(id, code, category, subCategory = "") {
  return { ...lib.emptyGuidelineDoc(), id, code, category, subCategory };
}

check("planHealthEduCategoryFix：matched 含全部衛教編號，toUpdate 只含類別未更正者", () => {
  const docs = [
    fakeDoc("1", "護理-衛教-1-001", "照護標準"),
    fakeDoc("2", "護理-衛教-30-001", "照護標準"),
    fakeDoc("3", "護理-衛教-2-005", "衛教教材"),
    fakeDoc("4", "護理-腫瘤-3-0029", "照護標準"),
    fakeDoc("5", "護理-指標-1-001", "照護標準"),
  ];
  const { matched, toUpdate } = lib.planHealthEduCategoryFix(docs);
  assert(matched.length === 3, `matched 應為 3 筆衛教編號，實為 ${matched.length}`);
  assert(eq(matched.map((d) => d.id), ["1", "2", "3"]), "matched 應為 id 1／2／3");
  assert(eq(toUpdate.map((d) => d.id), ["1", "2"]), `toUpdate 應只含 id 1／2，實為 ${JSON.stringify(toUpdate.map((d) => d.id))}`);
  assert(toUpdate.every((d) => d.category !== "衛教教材"), "toUpdate 不應含已是衛教教材者");
});

check("planHealthEduCategoryFix 冪等：全部已是衛教教材時 toUpdate 為空", () => {
  const docs = [
    fakeDoc("1", "護理-衛教-1-001", "衛教教材"),
    fakeDoc("2", "護理-衛教-30-001", "衛教教材"),
  ];
  const { matched, toUpdate } = lib.planHealthEduCategoryFix(docs);
  assert(matched.length === 2, "matched 應仍為 2 筆");
  assert(toUpdate.length === 0, "toUpdate 應為 0 筆（不重寫）");
});

check("planHealthEduCategoryFix：子類不列入判斷（不動子類）", () => {
  const docs = [fakeDoc("1", "護理-衛教-1-001", "照護標準", "心臟血管疾病")];
  const { toUpdate } = lib.planHealthEduCategoryFix(docs);
  assert(toUpdate.length === 1, "類別錯誤者應列入更正");
  assert(toUpdate[0].subCategory === "心臟血管疾病", "待辦清單不應改動子類");
});

/* ---------------- 4. batchFixHealthEduCategory 本體接線（靜態斷言） ---------------- */

check("batchFixHealthEduCategory 簽名固定：export async，Promise<{ matched; updated; failed: string[] }>", () => {
  assert(typeof lib.batchFixHealthEduCategory === "function", "應 export batchFixHealthEduCategory 函式");
  has(docsLib, "export async function batchFixHealthEduCategory(): Promise<{", "簽名應為 export async function batchFixHealthEduCategory(): Promise<{");
  has(docsLib, "matched: number;", "回傳應含 matched: number");
  has(docsLib, "updated: number;", "回傳應含 updated: number");
  has(docsLib, "failed: string[];", "回傳應含 failed: string[]");
});

check("批次更正讀取：走 loadGuidelineDocs 全量讀取（Firestore 無子字串查詢，不用 where 掩蓋）", () => {
  const body = docsLib.slice(docsLib.indexOf("export async function batchFixHealthEduCategory"));
  const fnBody = body.slice(0, body.indexOf("\n}\n") + 3);
  has(fnBody, "await loadGuidelineDocs()", "應以 loadGuidelineDocs 全量取回再前端過濾");
  has(fnBody, "planHealthEduCategoryFix(docs)", "應以 planHealthEduCategoryFix 決定待辦清單");
  lacks(fnBody, "where(", "批次更正本體不應以 where 做子字串查詢（Firestore 不支援）");
});

check("批次更正寫入：setDoc merge 只改 category 為衛教教材，失敗列入 failed、不靜默跳過", () => {
  const body = docsLib.slice(docsLib.indexOf("export async function batchFixHealthEduCategory"));
  const fnBody = body.slice(0, body.indexOf("\n}\n") + 3);
  has(fnBody, '{ category: "衛教教材", updatedAt:', "寫入應只改 category 為衛教教材（＋updatedAt）");
  has(fnBody, "{ merge: true }", "寫入應為 setDoc merge（與 saveGuidelineDoc 同一原語）");
  has(fnBody, "failed.push(item.code)", "單筆寫入失敗應把編號列入 failed");
  has(fnBody, "return { matched: matched.length, updated, failed };", "回傳應為 { matched, updated, failed }");
  lacks(fnBody, "subCategory", "批次更正不應動子類");
});

/* ---------------- 5. UI 接線：批次更正按鈕（僅管理員，v1.89.65） ---------------- */

check("按鈕僅管理員可見：isAdmin 守衛內放「批次更正衛教類別」按鈕（非 canEdit 通用區）", () => {
  has(docsPage, "batchFixHealthEduCategory,", "DocumentsPage 應 import batchFixHealthEduCategory");
  has(docsPage, "批次更正衛教類別", "應有「批次更正衛教類別」按鈕文字");
  has(
    docsPage,
    "{isAdmin && (\n            <div className=\"doc-batch-bar\">",
    "按鈕應放在 {isAdmin && ...} 守衛內的 doc-batch-bar（僅管理員可見）",
  );
  const btnIdx = docsPage.indexOf('"批次更正衛教類別"'); // JSX 三元內的按鈕文字（註解用「」括號，不會誤命中）
  assert(btnIdx !== -1, "應有按鈕 JSX 文字 \"批次更正衛教類別\"");
  const guardIdx = docsPage.lastIndexOf("{isAdmin && (", btnIdx);
  assert(guardIdx !== -1, "按鈕前最近的守衛應為 {isAdmin && (");
  const between = docsPage.slice(guardIdx, btnIdx);
  assert(!between.includes("批次審閱") && !between.includes("批次刪除"), "按鈕不應混在通用批次處理列（該列限幹事亦可見）");
});

check("按鈕執行：點按呼叫批次函式，執行中 disable 防重複點擊", () => {
  has(docsPage, "onClick={() => void runHealthEduCategoryFix()}", "按鈕 onClick 應呼叫 runHealthEduCategoryFix");
  has(docsPage, "disabled={healthEduFixRunning}", "按鈕執行中應 disable");
  has(docsPage, 'healthEduFixRunning ? "更正中…" : "批次更正衛教類別"', "執行中按鈕文字應為「更正中…」");
  const handler = docsPage.slice(docsPage.indexOf("const runHealthEduCategoryFix"));
  has(handler, "await batchFixHealthEduCategory()", "handler 應呼叫 batchFixHealthEduCategory()");
  has(handler, "if (healthEduFixRunning) return;", "handler 應防重複執行");
});

check("按鈕跑完：顯示 matched／updated／failed，失敗列編號，並重新載入清單", () => {
  has(docsPage, "setHealthEduFixResult(result)", "跑完應存結果 state");
  has(docsPage, "await reload();", "跑完應重新載入清單（更正後類別立刻顯示）");
  has(docsPage, "批次更正完成：符合 {healthEduFixResult.matched} 筆、已更正 {healthEduFixResult.updated} 筆、失敗 {healthEduFixResult.failed.length} 筆", "結果應顯示符合／已更正／失敗筆數");
  has(docsPage, "失敗編號：${healthEduFixResult.failed.join(\"、\")}", "failed 非空時應列出失敗編號");
  has(docsPage, "{isAdmin && healthEduFixResult && (", "結果顯示亦只對管理員呈現");
});

check("按鈕不寫假稽核：handler 不寫 auditLogs（批次函式簽名不帶操作人）", () => {
  const handler = docsPage.slice(
    docsPage.indexOf("const runHealthEduCategoryFix"),
    docsPage.indexOf("const runHealthEduCategoryFix") + 1200,
  );
  lacks(handler, "auditLog", "handler 不應以假身分寫稽核");
});

/* ---------------- 6. 版號：升為 1.89.69 ---------------- */

check("版號升為 1.89.69：src/version.ts 與 package.json 一致", () => {
  has(versionTs, 'VERSION = "1.89.69"', "src/version.ts 應為 1.89.69");
  has(packageJson, '"version": "1.89.69"', "package.json 應為 1.89.69");
});

console.log(`\n${pass} checks passed`);
