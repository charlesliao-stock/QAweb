/**
 * 文件匯入日期解析＋Supabase 角色對齊斷言測試（2026-12-05，v1.89.26）：
 * 根因見 doc_list_import_fix_plan.md §1–2：toISODate 只認 YYYY-MM-DD，
 * Excel 日期格（未開 cellDates）變序號後全被丟成空字串；Supabase is_ganshi()
 * 只認舊名「品管執行幹事」，只持新名帳號寫 Supabase 被 QA403 擋下。
 *
 * 1. parseImportDate：Excel 序號、斜線、點、短橫（月日 1–2 位）、民國年
 *    （斜線／中文）、中文年月日、YYYYMMDD、日期＋時間尾巴、全形字元皆應解析；
 *    空值、無效日期、超出範圍的序號回空字串。
 * 2. parseGuidelineDocImportRows（Excel 路）：序號／斜線／民國年三欄皆應進庫；
 *    無法解析的值警告應附原值、日期留空；缺值警告仍含「制定日期未填」等字樣。
 * 3. parseGuidelineDocFromWordText（Word 路）：內文日期走同一解析。
 * 4. 讀檔接線：sheetFile.ts 開 cellDates（靜態斷言）；normalizeSheetRows 的
 *    Date 分支已把 Date 物件轉 YYYY-MM-DD（見 import.ts）。
 * 5. Supabase 接線：03-rls.sql is_ganshi() 新舊名並認（靜態斷言）；
 *    真正的角色寫入行為由 scripts/test-supabase-rls.mjs（pglite）覆蓋。
 * 6. DataError 逐列處理：importGuidelineDocs 逐列 try/catch、失敗記錯誤續跑；
 *    QA403 錯誤訊息應附白話說明（describeWriteError）。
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
  "/tmp/documents-import-dates-test.ts",
  `export { parseImportDate, describeWriteError, parseGuidelineDocImportRows, parseGuidelineDocFromWordText, DOCUMENT_IMPORT_HEADERS } from "${ROOT}/src/lib/documents";\n`,
);
await build({
  entryPoints: ["/tmp/documents-import-dates-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/documents-import-dates-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/documents-import-dates-test.cjs")("/tmp/documents-import-dates-test.cjs");

const H = [...lib.DOCUMENT_IMPORT_HEADERS];
function row(values) {
  return H.map((h) => values[h] ?? "");
}

/* ---------------- 1. parseImportDate ---------------- */

check("parseImportDate：YYYY-MM-DD 原樣通過", () => {
  assert(lib.parseImportDate("2024-01-15") === "2024-01-15", "YYYY-MM-DD 應原樣通過");
  assert(lib.parseImportDate(" 2024-01-15 ") === "2024-01-15", "前後空白應去除");
});

check("parseImportDate：Excel 序號", () => {
  assert(lib.parseImportDate("46331") === "2026-11-05", `46331 應為 2026-11-05，實為 ${lib.parseImportDate("46331")}`);
  assert(lib.parseImportDate("44927") === "2023-01-01", "44927 應為 2023-01-01");
  assert(lib.parseImportDate("29580") === "1980-12-25", "範圍下限 29580 應解析");
  assert(lib.parseImportDate("73415") === "2100-12-31", "範圍上限 73415 應解析");
  assert(lib.parseImportDate("29579") === "", "低於範圍的序號應回空字串");
  assert(lib.parseImportDate("73416") === "", "高於範圍的序號應回空字串");
  assert(lib.parseImportDate("2024") === "", "4 位數字年份不應誤當序號");
});

check("parseImportDate：斜線／點／短橫、月日不用補 0", () => {
  assert(lib.parseImportDate("2024/01/15") === "2024-01-15", "斜線日期應解析");
  assert(lib.parseImportDate("2024/1/5") === "2024-01-05", "月日 1 位數應補 0");
  assert(lib.parseImportDate("2024.1.15") === "2024-01-15", "點分隔應解析");
  assert(lib.parseImportDate("2024-1-5") === "2024-01-05", "短橫月日 1 位數應解析");
});

check("parseImportDate：民國年", () => {
  assert(lib.parseImportDate("113/01/15") === "2024-01-15", "113/01/15 應為 2024-01-15");
  assert(lib.parseImportDate("113-1-5") === "2024-01-05", "113-1-5 應解析");
  assert(lib.parseImportDate("113.01.15") === "2024-01-15", "113.01.15 應解析");
  assert(lib.parseImportDate("113年1月15日") === "2024-01-15", "113年1月15日應解析");
  assert(lib.parseImportDate("民國113年1月15日") === "2024-01-15", "民國113年1月15日應解析");
  assert(lib.parseImportDate("113/02/30") === "", "民國年無效日期應回空字串");
});

check("parseImportDate：中文年月日、YYYYMMDD、時間尾巴、全形", () => {
  assert(lib.parseImportDate("2024年1月15日") === "2024-01-15", "中文年月日應解析");
  assert(lib.parseImportDate("20240115") === "2024-01-15", "YYYYMMDD 應解析");
  assert(lib.parseImportDate("2024-01-15 00:00:00") === "2024-01-15", "日期＋時間尾巴應取日期部分");
  assert(lib.parseImportDate("2024-01-15T00:00:00") === "2024-01-15", "ISO 時間尾巴應取日期部分");
  assert(lib.parseImportDate("２０２４／０１／１５") === "2024-01-15", "全形數字／標點應解析");
});

check("parseImportDate：無效值回空字串", () => {
  for (const bad of ["", "abc", "2024-02-30", "2024/13/1", "2024-13-01", "2024-11", "99999", "2024年13月1日"]) {
    assert(lib.parseImportDate(bad) === "", `「${bad}」應回空字串，實為 ${lib.parseImportDate(bad)}`);
  }
});

/* ---------------- 2. Excel 路：三欄皆應進庫 ---------------- */

check("Excel 匯入：序號／斜線／民國年三欄皆應正確寫入", () => {
  const rows = [
    H,
    row({ "類別": "照護標準", "編號": "D-001", "名稱": "甲文件", "負責單位": "9B", "負責人": "廖苡凱", "制定日期": "46331", "修訂日期": "2024/1/15", "審閱日期": "113/01/15", "狀態": "正式", "版次": "v1.0" }),
    row({ "類別": "照護標準", "編號": "D-002", "名稱": "乙文件", "負責單位": "9B", "負責人": "廖苡凱", "制定日期": "2024年1月15日", "修訂日期": "20240115", "審閱日期": "2024-01-15 00:00:00", "狀態": "正式", "版次": "v1.0" }),
  ];
  const { valid, errors, warnings } = lib.parseGuidelineDocImportRows(rows, new Set());
  assert(errors.length === 0, `應無錯誤，實為 ${errors.join("｜")}`);
  assert(valid.length === 2, "兩列皆應通過");
  assert(valid[0].announceDate === "2026-11-05", `D-001 制定日期（序號）不符，實為 ${valid[0].announceDate}`);
  assert(valid[0].lastRevisionDate === "2024-01-15", `D-001 修訂日期（斜線）不符，實為 ${valid[0].lastRevisionDate}`);
  assert(valid[0].lastReviewDate === "2024-01-15", `D-001 審閱日期（民國年）不符，實為 ${valid[0].lastReviewDate}`);
  assert(valid[1].announceDate === "2024-01-15", `D-002 制定日期（中文）不符，實為 ${valid[1].announceDate}`);
  assert(valid[1].lastRevisionDate === "2024-01-15", `D-002 修訂日期（YYYYMMDD）不符，實為 ${valid[1].lastRevisionDate}`);
  assert(valid[1].lastReviewDate === "2024-01-15", `D-002 審閱日期（時間尾巴）不符，實為 ${valid[1].lastReviewDate}`);
  assert(warnings.length === 0, `日期皆有值時不應有警告，實為 ${warnings.join("｜")}`);
});

check("Excel 匯入：無法解析的日期警告附原值、日期留空；缺值警告字樣不變", () => {
  const rows = [
    H,
    row({ "類別": "照護標準", "編號": "D-003", "名稱": "丙文件", "負責單位": "9B", "負責人": "廖苡凱", "制定日期": "2024/13/40", "修訂日期": "", "審閱日期": "abc", "狀態": "正式", "版次": "v1.0" }),
  ];
  const { valid, warnings } = lib.parseGuidelineDocImportRows(rows, new Set());
  assert(valid.length === 1, "無法解析的日期不擋列（寬鬆模式）");
  assert(valid[0].announceDate === "" && valid[0].lastRevisionDate === "" && valid[0].lastReviewDate === "", "無法解析／缺值的日期應留空");
  assert(warnings.length === 1, `應有 1 則警告，實為 ${warnings.length} 則`);
  const warning = warnings[0];
  assert(warning.includes("制定日期未填"), "警告應含「制定日期未填」");
  assert(warning.includes("2024/13/40") && warning.includes("無法解析"), `警告應附原值並註明無法解析，實為 ${warning}`);
  assert(warning.includes("修訂日期未填"), "缺值警告應含「修訂日期未填」");
  assert(warning.includes("審閱日期未填") && warning.includes("abc"), "警告應含「審閱日期未填」與原值 abc");
});

/* ---------------- 3. Word 路：同一解析 ---------------- */

check("Word 匯入：內文民國年／斜線日期走同一解析", () => {
  const text = [
    "編號：D-004",
    "主題：丁文件",
    "類別：照護標準",
    "負責單位：9B",
    "負責人：廖苡凱",
    "制定日期：113/1/15",
    "修訂日期：2024/2/1",
    "審閱日期：46331",
    "狀態：正式",
    "版次：v1.0",
  ].join("\n");
  const { row, error } = lib.parseGuidelineDocFromWordText(text, "丁文件.docx", new Set());
  assert(!error, `Word 解析應無錯誤，實為 ${error}`);
  assert(row !== null, "Word 解析應回傳一列");
  assert(row.announceDate === "2024-01-15", `Word 制定日期（民國年）不符，實為 ${row.announceDate}`);
  assert(row.lastRevisionDate === "2024-02-01", `Word 修訂日期（斜線）不符，實為 ${row.lastRevisionDate}`);
  assert(row.lastReviewDate === "2026-11-05", `Word 審閱日期（序號）不符，實為 ${row.lastReviewDate}`);
});

/* ---------------- 4. 讀檔接線 ---------------- */

check("讀檔開 cellDates：sheetFile.ts 應以 cellDates 讀取 xlsx", () => {
  const source = readFileSync(resolve(ROOT, "src/lib/sheetFile.ts"), "utf8");
  assert(source.includes("cellDates: true"), "XLSX.read 應開 cellDates: true，讓日期格以 Date 物件回傳");
});

check("匯入解析不再用嚴格 toISODate 讀日期欄", () => {
  const source = readFileSync(resolve(ROOT, "src/lib/documents.ts"), "utf8");
  const fn = source.slice(source.indexOf("export function parseGuidelineDocImportRows"));
  assert(!fn.includes('toISODate(cell(row, col("制定日期")))'), "制定日期不應再走嚴格 toISODate");
  assert(!fn.includes('toISODate(cell(row, col("修訂日期")))'), "修訂日期不應再走嚴格 toISODate");
  assert(!fn.includes('toISODate(cell(row, col("審閱日期")))'), "審閱日期不應再走嚴格 toISODate");
  assert(fn.includes("parseImportDate(announceRaw)"), "制定日期應走 parseImportDate");
  assert(fn.includes("parseImportDate(lastRevisionRaw)"), "修訂日期應走 parseImportDate");
  assert(fn.includes("parseImportDate(lastReviewRaw)"), "審閱日期應走 parseImportDate");
});

/* ---------------- 5. Supabase 角色對齊（靜態） ---------------- */

check("Supabase is_ganshi() 新舊名並認", () => {
  const rls = readFileSync(resolve(ROOT, "supabase/03-rls.sql"), "utf8");
  const fn = rls.slice(rls.indexOf("app.is_ganshi()"));
  assert(fn.includes("has_role('品管組執行幹事')"), "is_ganshi() 應認新名「品管組執行幹事」");
  assert(fn.includes("has_role('品管執行幹事')"), "is_ganshi() 應保留舊名「品管執行幹事」相容舊帳號");
});

/* ---------------- 6. DataError 逐列處理＋QA403 白話 ---------------- */

check("QA403 白話翻譯：describeWriteError", () => {
  const translated = lib.describeWriteError('supabase apply_ops 400 {"code":"QA403","message":"permission denied"}');
  assert(translated.includes("Supabase 權限拒絕"), "QA403 應翻為白話「Supabase 權限拒絕」");
  assert(translated.includes("supabase/03-rls.sql"), "應指出檢查 supabase/03-rls.sql");
  assert(translated.includes("該列未寫入"), "應說明該列未寫入（DataError 不轉備援）");
  assert(lib.describeWriteError("寫入失敗（主庫：timeout）") === "寫入失敗（主庫：timeout）", "非 QA403 應原樣回傳");
});

check("寫入單列失敗續跑且 QA403 帶白話：importGuidelineDocs 接線", () => {
  const source = readFileSync(resolve(ROOT, "src/lib/documents.ts"), "utf8");
  const fn = source.slice(source.indexOf("export async function importGuidelineDocs"));
  assert(fn.includes("try {") && fn.includes("} catch (cause)"), "importGuidelineDocs 應逐列 try/catch");
  assert(fn.includes("describeWriteError(reason)"), "寫入失敗原因應經 describeWriteError 翻譯");
  assert(fn.includes("其餘列已繼續匯入"), "寫入失敗應註明其餘列繼續匯入（寬鬆模式，不整批中斷）");
  const page = readFileSync(resolve(ROOT, "src/features/DocumentsPage.tsx"), "utf8");
  assert(page.includes("describeWriteError(toErrorMessage(cause"), "Word 路寫入失敗亦應經 describeWriteError 翻譯");
});

console.log(`\nPASS ${pass} checks`);
