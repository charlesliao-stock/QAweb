/**
 * 指標匯入日期解析＋修審排程 fallback 斷言測試（2026-12-06，v1.89.34）：
 * 根因：指標匯入 parseBasicImportDate 只認 YYYY-MM-DD／YYYY/M/D，
 * YYYY/MM、Excel 序號、民國年、YYYYMMDD、中文日期全被丟成空字串
 * （文件匯入 v1.89.32 已修 parseImportDate，指標沒吃到）；
 * 總覽頁修審排程只認修訂日期、無修訂日顯示「—」，與逾期統計
 * （修訂日期無則制定日期＋36 個月）口徑不一致；
 * IndicatorsPage 自帶清單不渲染制定／修訂／審閱三欄。
 *
 * 1. parseBasicImportDate 改用共用 parseImportDate（src/lib/dateParse.ts）：
 *    YYYY/MM、Excel 序號、民國年、YYYYMMDD、中文年月日、時間尾巴、全形皆應解析；
 *    無效日期（2026-02-30）、超出範圍的序號回空字串。
 * 2. validateBasicRows：三日期以新解析寫入；無法解析清空＋警告、不擋列；
 *    空值不警告。
 * 3. 覆蓋寫入保留舊值：空值不覆蓋既有日期（IndicatorsPage 寫入路徑條件展開）。
 * 4. 修審排程 fallback：無修訂日時以制定日期為準（指標總覽＋文件清單共用函式）；
 *    兩者皆無回空白；修訂日期優先。
 * 5. IndicatorsPage 自帶清單渲染制定／修訂／審閱三欄，缺值顯示「—」。
 * 6. 批次 4 表匯入：日期／子類警告不再整檔被拒，改收進結果提醒顯示。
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
  "/tmp/indicator-import-dates-test.ts",
  `export { parseImportDate } from "${ROOT}/src/lib/dateParse";\n` +
    `export { parseImportDate as parseImportDateFromDocuments, reviewScheduleText, reviewScheduleClass } from "${ROOT}/src/lib/documents";\n` +
    `export { parseBasicImportDate, parseBasicSheet, validateBasicRows } from "${ROOT}/src/lib/import";\n`,
);
await build({
  entryPoints: ["/tmp/indicator-import-dates-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/indicator-import-dates-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/indicator-import-dates-test.cjs")("/tmp/indicator-import-dates-test.cjs");

/* ---------------- 1. parseBasicImportDate：共用解析 ---------------- */

check("parseBasicImportDate：YYYY/MM 視為當月 1 日", () => {
  assert(lib.parseBasicImportDate("2024/10") === "2024-10-01", "2024/10 應為 2024-10-01");
  assert(lib.parseBasicImportDate("2015/10") === "2015-10-01", "2015/10 應為 2015-10-01");
  assert(lib.parseBasicImportDate("2024-01") === "2024-01-01", "2024-01 應為 2024-01-01");
  assert(lib.parseBasicImportDate("2024/13") === "", "月份超出範圍應回空字串");
});

check("parseBasicImportDate：Excel 序號", () => {
  assert(lib.parseBasicImportDate("46331") === "2026-11-05", `46331 應為 2026-11-05，實為 ${lib.parseBasicImportDate("46331")}`);
  assert(lib.parseBasicImportDate("44927") === "2023-01-01", "44927 應為 2023-01-01");
  assert(lib.parseBasicImportDate("29579") === "", "低於範圍的序號應回空字串");
  assert(lib.parseBasicImportDate("73416") === "", "高於範圍的序號應回空字串");
});

check("parseBasicImportDate：民國年、YYYYMMDD、中文日期、時間尾巴、全形", () => {
  assert(lib.parseBasicImportDate("113/01/15") === "2024-01-15", "113/01/15 應為 2024-01-15");
  assert(lib.parseBasicImportDate("113年1月15日") === "2024-01-15", "113年1月15日應解析");
  assert(lib.parseBasicImportDate("民國113年1月15日") === "2024-01-15", "民國113年1月15日應解析");
  assert(lib.parseBasicImportDate("20240115") === "2024-01-15", "YYYYMMDD 應解析");
  assert(lib.parseBasicImportDate("2024年1月15日") === "2024-01-15", "中文年月日應解析");
  assert(lib.parseBasicImportDate("2024-01-15 00:00:00") === "2024-01-15", "日期＋時間尾巴應取日期部分");
  assert(lib.parseBasicImportDate("２０２４／０１／１５") === "2024-01-15", "全形數字／標點應解析");
  assert(lib.parseBasicImportDate("2024/1/5") === "2024-01-05", "月日 1 位數應補 0");
});

check("parseBasicImportDate：無效日期回空字串（2026-02-30 應丟棄）", () => {
  for (const bad of ["", "abc", "2026-02-30", "2024-02-30", "2024/13/1", "99999", "2024年13月1日"]) {
    assert(lib.parseBasicImportDate(bad) === "", `「${bad}」應回空字串，實為 ${lib.parseBasicImportDate(bad)}`);
  }
});

check("共用解析：dateParse 與 documents re-export 同一結果", () => {
  const samples = ["2024/10", "46331", "113/01/15", "20240115", "2024年1月15日", "2026-02-30", ""];
  for (const s of samples) {
    assert(
      lib.parseImportDate(s) === lib.parseImportDateFromDocuments(s),
      `「${s}」兩路結果應一致：${lib.parseImportDate(s)} vs ${lib.parseImportDateFromDocuments(s)}`,
    );
  }
  const documentsSource = readFileSync(resolve(ROOT, "src/lib/documents.ts"), "utf8");
  assert(documentsSource.includes('export { parseImportDate } from "./dateParse"'), "documents.ts 應 re-export 共用解析");
  const importSource = readFileSync(resolve(ROOT, "src/lib/import.ts"), "utf8");
  assert(importSource.includes('from "./dateParse"'), "import.ts 應引用共用解析模組");
  assert(!importSource.includes('from "./documents"'), "import.ts 不應引用 documents.ts（避免循環依賴）");
});

/* ---------------- 2. validateBasicRows：三日期寫入＋警告不擋列 ---------------- */

const ctx = {
  groupByName: new Map([["測試組", "g1"]]),
  existingCodes: new Set(),
  staffHas: () => true,
  staffLoaded: true,
};
function basicInput(overrides) {
  return {
    lineNo: 2,
    groupName: "測試組",
    code: "I-001",
    name: "測試指標",
    thresholdRaw: "80",
    ownersRaw: "0001",
    subCategoryRaw: "結果類",
    createdDateRaw: "",
    lastRevisionDateRaw: "",
    lastReviewDateRaw: "",
    ...overrides,
  };
}

check("validateBasicRows：三日期以新解析寫入（YYYY/MM／序號／民國年）", () => {
  const [r] = lib.validateBasicRows(
    [basicInput({ createdDateRaw: "2024/10", lastRevisionDateRaw: "46331", lastReviewDateRaw: "113/01/15" })],
    ctx,
  );
  assert(r.ok, `應通過，實為 ${r.errors.join("｜")}`);
  assert(r.values.createdDate === "2024-10-01", `制定日期應為 2024-10-01，實為 ${r.values.createdDate}`);
  assert(r.values.lastRevisionDate === "2026-11-05", `修訂日期應為 2026-11-05，實為 ${r.values.lastRevisionDate}`);
  assert(r.values.lastReviewDate === "2024-01-15", `審閱日期應為 2024-01-15，實為 ${r.values.lastReviewDate}`);
  assert((r.warnings ?? []).length === 0, "日期皆可解析時不應有警告");
});

check("validateBasicRows：無效日期清空＋警告、不擋列；空值不警告", () => {
  const [r] = lib.validateBasicRows(
    [basicInput({ createdDateRaw: "2026-02-30", lastRevisionDateRaw: "", lastReviewDateRaw: "abc" })],
    ctx,
  );
  assert(r.ok, `無效日期不應擋列，實為 ${r.errors.join("｜")}`);
  assert(r.values.createdDate === "" && r.values.lastRevisionDate === "" && r.values.lastReviewDate === "", "無法解析／空值的日期應留空");
  assert((r.warnings ?? []).length === 2, `應有 2 則警告，實為 ${(r.warnings ?? []).join("｜")}`);
  assert(r.warnings.some((w) => w.includes("2026-02-30") && w.includes("無法解析")), "警告應附原值並註明無法解析");
  assert(r.warnings.some((w) => w.includes("abc")), "審閱日期 abc 警告應附原值");
  const [empty] = lib.validateBasicRows([basicInput({})], ctx);
  assert(empty.ok && (empty.warnings ?? []).length === 0, "三日期皆空時不應有警告");
});

check("validateBasicRows：parseBasicSheet 三日期欄位對應", () => {
  const { headerErrors, data } = lib.parseBasicSheet([
    ["組別", "編號", "指標名稱", "閾值", "負責人", "子類", "制定日期", "修訂日期", "審閱日期"],
    ["測試組", "I-002", "測試指標二", "80", "0001", "結果類", "2024/10", "46331", "113/01/15"],
  ]);
  assert(headerErrors.length === 0, `標題列應無錯誤，實為 ${headerErrors.join("｜")}`);
  assert(data.length === 1, "應解析出 1 列");
  assert(data[0].createdDateRaw === "2024/10" && data[0].lastRevisionDateRaw === "46331" && data[0].lastReviewDateRaw === "113/01/15", "三日期原文應正確對應");
  const [r] = lib.validateBasicRows(data, ctx);
  assert(r.ok && r.values.createdDate === "2024-10-01" && r.values.lastRevisionDate === "2026-11-05" && r.values.lastReviewDate === "2024-01-15", "整路三日期應正確解析寫入");
});

/* ---------------- 3. 覆蓋寫入保留舊值（靜態接線） ---------------- */

check("覆蓋寫入：空值不覆蓋既有日期（IndicatorsPage 寫入路徑）", () => {
  const page = readFileSync(resolve(ROOT, "src/features/IndicatorsPage.tsx"), "utf8");
  assert(page.includes("...(row.createdDate ? { createdDate: row.createdDate } : {})"), "覆蓋時制定日期空值應保留舊值");
  assert(page.includes("...(row.lastRevisionDate ? { lastRevisionDate: row.lastRevisionDate } : {})"), "覆蓋時修訂日期空值應保留舊值");
  assert(page.includes("...(row.lastReviewDate ? { lastReviewDate: row.lastReviewDate } : {})"), "覆蓋時審閱日期空值應保留舊值");
});

/* ---------------- 4. 修審排程 fallback ---------------- */

const NOW = new Date(2026, 11, 6); // 2026-12-06，nowTime＝2026＋11/12

check("修審排程 fallback：無修訂日時以制定日期為準", () => {
  assert(lib.reviewScheduleText("", "2023-01-15", NOW) === "2026年必須修訂", `應以制定年 2023 計段，實為 ${lib.reviewScheduleText("", "2023-01-15", NOW)}`);
  assert(lib.reviewScheduleClass("", "2023-01-15", NOW) === "doc-schedule-must-revise", "顏色 class 應同步 fallback");
  assert(lib.reviewScheduleText("", "", NOW) === "", "兩者皆無應回空白");
  assert(lib.reviewScheduleClass("", "", NOW) === "", "兩者皆無 class 應回空字串");
});

check("修審排程 fallback：修訂日期優先於制定日期", () => {
  assert(lib.reviewScheduleText("2025-06-01", "2020-01-01", NOW) === "預設2026-2027年審閱", `應以修訂年 2025 計段，實為 ${lib.reviewScheduleText("2025-06-01", "2020-01-01", NOW)}`);
});

check("修審排程 fallback：舊單參數呼叫行為不變", () => {
  assert(lib.reviewScheduleText("2023-01-15", NOW) === "2026年必須修訂", "單參數呼叫應與修復前一致");
  assert(lib.reviewScheduleText("", NOW) === "", "單參數空值應回空白");
});

check("修審排程 fallback：兩頁皆傳制定日期（靜態接線）", () => {
  const overview = readFileSync(resolve(ROOT, "src/features/IndicatorOverviewPage.tsx"), "utf8");
  assert(overview.includes("reviewScheduleText(row.lastRevisionDate, row.createdDate)"), "總覽頁應傳制定日期作 fallback");
  assert(overview.includes("reviewScheduleClass(row.lastRevisionDate, row.createdDate)"), "總覽頁 class 應同步 fallback");
  const docs = readFileSync(resolve(ROOT, "src/features/DocumentsPage.tsx"), "utf8");
  assert(docs.includes("reviewScheduleText(item.lastRevisionDate, item.announceDate)"), "文件頁應傳制定日期作 fallback（共用函式一併受益）");
  assert(docs.includes("reviewScheduleClass(item.lastRevisionDate, item.announceDate)"), "文件頁 class 應同步 fallback");
});

/* ---------------- 5. IndicatorsPage 自帶清單三欄 ---------------- */

check("IndicatorsPage 自帶清單：制定／修訂／審閱三欄，缺值顯示「—」", () => {
  const page = readFileSync(resolve(ROOT, "src/features/IndicatorsPage.tsx"), "utf8");
  for (const h of ["<th>制定日期</th>", "<th>修訂日期</th>", "<th>審閱日期</th>"]) {
    assert(page.includes(h), `清單應有表頭 ${h}`);
  }
  assert(page.includes('<td>{row.createdDate || "—"}</td>'), "制定日期缺值應顯示「—」");
  assert(page.includes('<td>{row.lastRevisionDate || "—"}</td>'), "修訂日期缺值應顯示「—」");
  assert(page.includes('<td>{row.lastReviewDate || "—"}</td>'), "審閱日期缺值應顯示「—」");
  assert(page.includes("colSpan={compact ? 5 : 11}"), "空列 colSpan 應隨三欄＋批次刪除勾選欄改為 11（v1.89.38 多一欄勾選欄）");
});

/* ---------------- 6. 批次 4 表匯入：警告不再整檔被拒 ---------------- */

check("批次 4 表匯入：日期／子類警告收進結果提醒、不推入 errors", () => {
  const page = readFileSync(resolve(ROOT, "src/features/IndicatorsPage.tsx"), "utf8");
  assert(page.includes("const basicWarnings: string[] = [];"), "4 表路徑應另收警告陣列");
  assert(page.includes("warnings: basicWarnings"), "通過結果應帶 warnings 供顯示");
  assert(!page.includes("errors.push(`第 ${r.lineNo} 列：${w}`)"), "警告不應再推入 errors 造成整檔被拒");
  assert(page.includes("（提醒："), "通過結果呈現應顯示提醒文字");
});

console.log(`\nPASS ${pass} checks`);
