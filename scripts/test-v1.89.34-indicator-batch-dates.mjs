/**
 * 指標批次新增日期欄位測試（2026-12-06，v1.89.34 現行碼，未推版）：
 *
 * 親自驗證的結論（非沿用先前三路調查）：
 * 1. 批次新增 4 頁籤範本的基本資料頁籤，自 v1.89.27 起已有制定／修訂／審閱
 *    三欄（BASIC_TEMPLATE_HEADERS 第 7–9 欄），與單一基本資料範本共用
 *    basicTemplateRows()、表頭完全相同；v1.89.27 之前的舊範本只有 5 欄。
 * 2. 批次 4 表匯入（handleImportIndicatorFiles）與單表基本資料匯入
 *    （handleImportBasic）皆走 parseBasicSheet＋validateBasicRows，日期會
 *    讀進 BatchRow、儲存時寫入主檔 createdDate／lastRevisionDate／
 *    lastReviewDate（新建無條件寫入、取代僅非空覆蓋）。
 * 3. 真正的缺口在批次新增對話框的手動表格：BatchRow 自 v1.89.27 就有
 *    三日期欄位、儲存也會寫，但表格只有組別／編號／名稱／閾值／負責人／
 *    操作六欄，沒有日期輸入格——手動新增無法填日期，匯入帶入的日期在
 *    儲存前也看不見、無法核對或修改。本測試鎖定此修復：表格加三個
 *    type="date" 輸入格，審核表展開列 colSpan 由 7 改為 10。
 * 4. 相容舊範本：無日期欄的舊檔（5 欄或 6 欄含子類）仍可匯入、不報錯，
 *    缺日期為空字串，清單顯示「—」。
 *
 * 不碰 Firestore、不推版、不部署。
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
  "/tmp/indicator-batch-dates-test.ts",
  `export { batchIndicatorTemplateSheets, basicTemplateRows, BASIC_TEMPLATE_HEADERS, parseBasicSheet, validateBasicRows } from "${ROOT}/src/lib/import";\n`,
);
await build({
  entryPoints: ["/tmp/indicator-batch-dates-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/indicator-batch-dates-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/indicator-batch-dates-test.cjs")(
  "/tmp/indicator-batch-dates-test.cjs",
);

const ctx = {
  groupByName: new Map([["病房組", "g1"]]),
  existingCodes: new Set(),
  staffHas: () => true,
  staffLoaded: true,
};

/* ---------------- 1. 批次新增範本：基本資料頁籤有三日期欄 ---------------- */

check("批次新增範本為 4 頁籤，基本資料表頭 9 欄、7–9 欄為三日期", () => {
  const sheets = lib.batchIndicatorTemplateSheets();
  assert(sheets.length === 4, `應為 4 個工作表，實為 ${sheets.length}`);
  assert(
    sheets.map((s) => s.name).join("/") === "基本資料/10 steps/審核表設定/審查題目",
    `工作表名稱不符：${sheets.map((s) => s.name).join("/")}`,
  );
  assert(
    JSON.stringify(sheets[0].rows[0]) ===
      JSON.stringify(["組別", "編號", "指標名稱", "閾值(%)", "負責人", "子類", "制定日期", "修訂日期", "審閱日期"]),
    `基本資料表頭不符：${JSON.stringify(sheets[0].rows[0])}`,
  );
  assert(sheets[0].rows[1][6] === "2026-01-05", "範例列應帶制定日期 2026-01-05");
});

check("單一基本資料範本與批次基本資料頁籤表頭相同", () => {
  assert(
    JSON.stringify(lib.basicTemplateRows()[0]) ===
      JSON.stringify(lib.batchIndicatorTemplateSheets()[0].rows[0]),
    "basicTemplateRows 與批次範本基本資料表頭應相同",
  );
  assert(
    JSON.stringify(lib.BASIC_TEMPLATE_HEADERS) ===
      JSON.stringify(lib.batchIndicatorTemplateSheets()[0].rows[0]),
    "BASIC_TEMPLATE_HEADERS 應與批次範本基本資料表頭相同",
  );
});

/* ---------------- 2. 新範本：三日期可匯入 ---------------- */

check("新範本三日期可匯入（YYYY-MM-DD／YYYY/MM／民國年）", () => {
  const rows = [
    lib.BASIC_TEMPLATE_HEADERS,
    ["病房組", "QI-001", "手部衛生遵從率", "90", "A12345", "結果類", "2024-01-15", "2024-03-20", "2024-06-01"],
    ["病房組", "QI-002", "手部衛生遵從率", "90", "A12345", "結果類", "2024/02", "113/01/15", "2024-06-01"],
  ];
  const parsed = lib.parseBasicSheet(rows);
  assert(parsed.headerErrors.length === 0, `新範本不應有標題錯誤：${parsed.headerErrors}`);
  const results = lib.validateBasicRows(parsed.data, ctx);
  assert(results.length === 2 && results.every((r) => r.ok), "新範本兩列皆應通過");
  assert(results[0].values.createdDate === "2024-01-15", "QI-001 制定日期應為 2024-01-15");
  assert(results[0].values.lastRevisionDate === "2024-03-20", "QI-001 修訂日期應為 2024-03-20");
  assert(results[0].values.lastReviewDate === "2024-06-01", "QI-001 審閱日期應為 2024-06-01");
  assert(results[1].values.createdDate === "2024-02-01", "YYYY/MM 應視為當月 1 日");
  assert(results[1].values.lastRevisionDate === "2024-01-15", "民國年應解析為 2024-01-15");
});

/* ---------------- 3. 舊範本：無日期欄仍可匯入、不報錯 ---------------- */

check("舊範本（v1.89.27 之前 5 欄）無日期欄仍可匯入、不報錯，日期為空", () => {
  const rows = [
    ["組別", "編號", "指標名稱", "閾值(%)", "負責人"],
    ["病房組", "QI-003", "手部衛生遵從率", "90", "A12345"],
  ];
  const parsed = lib.parseBasicSheet(rows);
  assert(parsed.headerErrors.length === 0, `舊範本不應有標題錯誤：${parsed.headerErrors}`);
  const results = lib.validateBasicRows(parsed.data, ctx);
  assert(results.length === 1 && results[0].ok, "舊範本應通過");
  assert(results[0].values.createdDate === "", "舊範本制定日期應為空");
  assert(results[0].values.lastRevisionDate === "", "舊範本修訂日期應為空");
  assert(results[0].values.lastReviewDate === "", "舊範本審閱日期應為空");
  assert((results[0].warnings ?? []).length === 0, "缺日期欄不應產生警告");
});

check("舊範本（6 欄含子類、無日期）仍可匯入、不報錯，日期為空", () => {
  const rows = [
    ["組別", "編號", "指標名稱", "閾值(%)", "負責人", "子類"],
    ["病房組", "QI-004", "手部衛生遵從率", "90", "A12345", "結果類"],
  ];
  const parsed = lib.parseBasicSheet(rows);
  assert(parsed.headerErrors.length === 0, `6 欄舊範本不應有標題錯誤：${parsed.headerErrors}`);
  const results = lib.validateBasicRows(parsed.data, ctx);
  assert(results.length === 1 && results[0].ok, "6 欄舊範本應通過");
  assert(results[0].values.subCategory === "結果類", "子類應保留");
  assert(
    results[0].values.createdDate === "" &&
      results[0].values.lastRevisionDate === "" &&
      results[0].values.lastReviewDate === "",
    "6 欄舊範本三日期應為空",
  );
});

/* ---------------- 4. 批次表格：三日期輸入格＋儲存寫入 ---------------- */

const pageSource = readFileSync(resolve(ROOT, "src/features/IndicatorsPage.tsx"), "utf8");

check("批次表格表頭有制定／修訂／審閱三欄", () => {
  for (const h of ["<th>制定日期</th>", "<th>修訂日期</th>", "<th>審閱日期</th>"]) {
    assert(pageSource.includes(h), `批次表格應有表頭 ${h}`);
  }
});

check("批次表格每列有三個日期輸入格，分別綁定三日期欄位", () => {
  for (const [field, label] of [
    ["createdDate", "制定日期"],
    ["lastRevisionDate", "修訂日期"],
    ["lastReviewDate", "審閱日期"],
  ]) {
    assert(
      pageSource.includes(`value={r.${field}}`) && pageSource.includes(`第\${ri + 1}列${label}`),
      `批次表格應有 ${label} 日期輸入格（綁定 r.${field}）`,
    );
    assert(
      pageSource.includes(`updateRow(r.key, { ${field}: e.target.value })`) ||
        pageSource.includes(`updateRow(r.key, {\n                            ${field}: e.target.value,`),
      `批次表格 ${label} 應經 updateRow 寫回 ${field}`,
    );
  }
  assert(
    pageSource.includes('type="date"'),
    "批次表格日期欄應為 type=date 輸入格",
  );
});

check("審核表展開列 colSpan 隨表格欄數改為 10", () => {
  assert(pageSource.includes("<td colSpan={10}>"), "展開列 colSpan 應為 10（#＋組別＋編號＋名稱＋閾值＋負責人＋三日期＋操作）");
  assert(!pageSource.includes("<td colSpan={7}>"), "不應殘留 colSpan={7}");
});

check("批次儲存寫入主檔三日期（新建無條件、取代僅非空覆蓋）", () => {
  assert(pageSource.includes("createdDate: row.createdDate"), "新建應無條件寫入 createdDate");
  assert(pageSource.includes("lastRevisionDate: row.lastRevisionDate"), "新建應無條件寫入 lastRevisionDate");
  assert(pageSource.includes("lastReviewDate: row.lastReviewDate"), "新建應無條件寫入 lastReviewDate");
  assert(
    pageSource.includes("...(row.createdDate ? { createdDate: row.createdDate } : {})"),
    "取代時應僅非空才覆蓋 createdDate",
  );
});

check("缺日期的指標在清單顯示「—」（不回填假資料）", () => {
  assert(
    pageSource.includes('<td>{row.createdDate || "—"}</td>'),
    "IndicatorsPage 清單缺制定日期應顯示 —",
  );
  const overviewSource = readFileSync(
    resolve(ROOT, "src/features/IndicatorOverviewPage.tsx"),
    "utf8",
  );
  assert(
    overviewSource.includes('<td>{row.createdDate || "—"}</td>'),
    "總覽頁清單缺制定日期應顯示 —",
  );
});

console.log(`\n${pass} 項全數通過`);
