/**
 * 不匯入清單斷言測試（2026-11-22，函式驗證，無需 emulator）：
 * 1. 清單欄位只有列號、欄位、錯誤原因；錯誤文字對應回欄位名，
 *    對應不到的填「—」。
 * 2. 不論軟、硬錯誤，只要無法匯入就列入；軟錯誤列勾選「仍要匯入」
 *    後能匯入，即自清單移除；軟錯誤未勾選被跳過的列也列入。
 * 3. 待處理列（姓名反查失敗）帶硬錯誤，一併列入。
 * 4. 檔案級錯誤不顯示清單（沿用整檔中止、只跳錯誤訊息的行為）。
 * 5. 清單由預覽列即時衍生：面板在確認匯入完成後清空預覽，清單
 *    隨之消失（面板行為，本測試只驗衍生邏輯本身）。
 */
import { createRequire } from "node:module";
import { readdirSync, writeFileSync } from "node:fs";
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
  "/tmp/not-imported-list-test.ts",
  `export { resultErrorFieldLabel, buildNotImportedList, parseResultSheet, validateResultSheet } from "${ROOT}/src/lib/import";`,
);
await build({
  entryPoints: ["/tmp/not-imported-list-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/not-imported-list-test.cjs",
  logLevel: "silent",
});
const lib = createRequire("/tmp/not-imported-list-test.cjs")("/tmp/not-imported-list-test.cjs");

// --- 1. 錯誤文字對應欄位 ---
check("欄位對照：固定欄錯誤對應受審單位／審查月份", () => {
  if (lib.resultErrorFieldLabel("受審單位未填") !== "受審單位") throw new Error("受審單位未填");
  if (lib.resultErrorFieldLabel("受審單位 ZZ 不存在") !== "受審單位") throw new Error("受審單位不存在");
  if (lib.resultErrorFieldLabel("審查月份「2026/13」格式須為 YYYY-MM") !== "審查月份") throw new Error("審查月份");
});
check("欄位對照：人員欄錯誤對應審查員／受審人員（含待處理原因文字）", () => {
  if (lib.resultErrorFieldLabel("審查員職編 A99999 不存在") !== "審查員") throw new Error("審查員職編");
  if (lib.resultErrorFieldLabel("受審人員職編未填") !== "受審人員") throw new Error("受審人員未填");
  if (lib.resultErrorFieldLabel("受審人員職編 Z99999 不在人員檔（非建檔人員）") !== "受審人員") throw new Error("受審人員軟錯誤");
  if (lib.resultErrorFieldLabel("人員檔未載入，無法驗證審查員職編") !== "審查員") throw new Error("人員檔未載入審查員");
  if (lib.resultErrorFieldLabel("人員檔未載入，無法驗證受審人員職編") !== "受審人員") throw new Error("人員檔未載入受審人員");
  if (lib.resultErrorFieldLabel("審查員查無此人：姓名「王O明」在人員檔中找不到") !== "審查員") throw new Error("待處理審查員");
  if (lib.resultErrorFieldLabel("受審人員姓名重複：姓名「王O明」對應 2 位人員") !== "受審人員") throw new Error("待處理受審人員");
  if (lib.resultErrorFieldLabel("受審人員姓名與職編不符：職編「A12345」為「陳O華」") !== "受審人員") throw new Error("待處理姓名不符");
});
check("欄位對照：題目／審核項目／受審者類別／是否可進行審查", () => {
  if (lib.resultErrorFieldLabel("答案須為 是／否／不適用（正確＝是、不正確＝否）：也許") !== "審查題目") throw new Error("答案非法");
  if (lib.resultErrorFieldLabel("已填答案 1 題，與題數 2 題不符（空白答案不計入，未作答請填「不適用」）") !== "審查題目") throw new Error("題數不符");
  if (lib.resultErrorFieldLabel("審核項目未填") !== "審核項目") throw new Error("審核項目未填");
  if (lib.resultErrorFieldLabel("審核項目「XX」不在指標審核項目清單內") !== "審核項目") throw new Error("審核項目不在清單");
  if (lib.resultErrorFieldLabel("受審者類別未填") !== "受審者類別") throw new Error("受審者類別未填");
  if (lib.resultErrorFieldLabel("是否可進行審查未填") !== "是否可進行審查") throw new Error("是否可進行審查未填");
  if (lib.resultErrorFieldLabel("是否可進行審查「是」須為「是，可審」或「否/無病人使用」") !== "是否可進行審查") throw new Error("是否可進行審查非法");
});
check("欄位對照：對應不到的填「—」", () => {
  if (lib.resultErrorFieldLabel("未知錯誤文字") !== "—") throw new Error("未知應為 —");
  if (lib.resultErrorFieldLabel("") !== "—") throw new Error("空白應為 —");
});

// --- 2. 清單衍生規則 ---
const hardRow = { lineNo: 3, errors: ["受審單位 ZZ 不存在", "審核項目未填"], softErrors: [], forceImport: false };
const softRow = { lineNo: 4, errors: [], softErrors: ["受審人員職編 Z99999 不在人員檔（非建檔人員）"], forceImport: false };
const forcedRow = { lineNo: 5, errors: [], softErrors: ["受審人員職編 Z99999 不在人員檔（非建檔人員）"], forceImport: true };
const cleanRow = { lineNo: 6, errors: [], softErrors: [], forceImport: false };
check("清單：硬錯誤列每則錯誤一列，欄位與原因分開", () => {
  const items = lib.buildNotImportedList([hardRow]);
  if (!eq(items, [
    { lineNo: 3, field: "受審單位", reason: "受審單位 ZZ 不存在" },
    { lineNo: 3, field: "審核項目", reason: "審核項目未填" },
  ])) throw new Error(`不符：${JSON.stringify(items)}`);
});
check("清單：軟錯誤未勾選列入，勾選後自清單移除", () => {
  if (lib.buildNotImportedList([softRow]).length !== 1) throw new Error("未勾選應列入");
  if (lib.buildNotImportedList([forcedRow]).length !== 0) throw new Error("勾選後應移除");
  const item = lib.buildNotImportedList([softRow])[0];
  if (item.field !== "受審人員") throw new Error("軟錯誤欄位應為受審人員");
});
check("清單：可匯入列不列入，混合多列保持列號順序", () => {
  const items = lib.buildNotImportedList([cleanRow, hardRow, softRow, forcedRow]);
  if (items.length !== 3) throw new Error(`應為 3 項，實為 ${items.length}`);
  if (!eq(items.map((i) => i.lineNo), [3, 3, 4])) throw new Error("列號順序不符");
});
check("清單：硬錯誤列同時帶軟錯誤，兩種原因都列入", () => {
  const items = lib.buildNotImportedList([
    { lineNo: 7, errors: ["受審單位未填"], softErrors: ["人員檔未載入，無法驗證審查員職編"], forceImport: false },
  ]);
  if (items.length !== 2) throw new Error("應列入硬＋軟共 2 項");
  if (!eq(items.map((i) => i.field), ["受審單位", "審查員"])) throw new Error("欄位不符");
});

// --- 3. 與真實驗證串接 ---
const QUESTIONS = ["題一", "題二"];
const HEAD = [
  "指標代號", "受審單位", "審查月份", "審查員（職編或姓名）",
  "受審人員（職編或姓名）", "床號", "題一", "題二", "備註",
];
const STAFF = [
  { id: "A12345", name: "王小明", unitCode: "9A", title: "護理師" },
  { id: "B67890", name: "陳大華", unitCode: "9A", title: "護理長" },
];
function ctxBase() {
  return {
    code: "QI-001",
    questionCount: 2,
    unitHas: (c) => c === "9A",
    staffHas: (id) => ["A12345", "B67890"].includes(id),
    staffLoaded: true,
    auditItems: [],
    hasAuditItemColumn: false,
    revieweeOptions: [],
    hasRevieweeColumn: false,
    showReviewable: false,
    hasReviewableColumn: false,
    staffList: STAFF,
  };
}
check("串接：驗證產生的硬錯誤列＋軟錯誤列＋待處理列都進清單，乾淨列不進", () => {
  const parsed = lib.parseResultSheet(
    [HEAD,
     ["QI-001", "ZZ", "2026/10/11", "A12345", "B67890", "9A-01", "是", "否", ""], // 單位不存在（硬）
     ["QI-001", "9A", "2026/10/11", "A12345", "Z99999", "9A-01", "是", "否", ""], // 受審人不在檔（軟）
     ["QI-001", "9A", "2026/10/11", "A12345", "王不存在", "9A-01", "是", "否", ""], // 姓名查無（待處理＋硬）
     ["QI-001", "9A", "2026/10/11", "A12345", "B67890", "9A-01", "是", "否", ""], // 乾淨
    ],
    { questionTitles: QUESTIONS },
  );
  if (parsed.headerErrors.length > 0) throw new Error(`解析報錯：${parsed.headerErrors.join("；")}`);
  const { fileErrors, rows } = lib.validateResultSheet(parsed.data, ctxBase());
  if (fileErrors.length > 0) throw new Error(`不應有檔案級錯誤：${fileErrors.join("；")}`);
  if (!rows[3].ok) throw new Error(`乾淨列應通過：${rows[3].errors.join("；")}`);
  if (rows[2].pending.length !== 1) throw new Error("第 3 列應進待處理");
  const items = lib.buildNotImportedList(
    rows.map((r) => ({ lineNo: r.lineNo, errors: r.errors, softErrors: r.softErrors, forceImport: false })),
  );
  const byLine = {};
  for (const it of items) (byLine[it.lineNo] ??= []).push(it);
  const lines = Object.keys(byLine).map(Number).sort((a, b) => a - b);
  if (!eq(lines, [rows[0].lineNo, rows[1].lineNo, rows[2].lineNo])) throw new Error(`列號不符：${lines.join("、")}`);
  if (byLine[rows[0].lineNo][0].field !== "受審單位") throw new Error("第 1 列欄位應為受審單位");
  if (byLine[rows[1].lineNo][0].field !== "受審人員") throw new Error("第 2 列欄位應為受審人員");
  if (byLine[rows[2].lineNo][0].field !== "受審人員") throw new Error("第 3 列欄位應為受審人員");
});
check("串接：檔案級錯誤（指標代號不符）時驗證回傳每列皆錯，面板不產生預覽故無清單", () => {
  const parsed = lib.parseResultSheet(
    [HEAD, ["QI-999", "9A", "2026/10/11", "A12345", "B67890", "9A-01", "是", "否", ""]],
    { questionTitles: QUESTIONS },
  );
  const { fileErrors, rows } = lib.validateResultSheet(parsed.data, ctxBase());
  if (fileErrors.length === 0) throw new Error("應有檔案級錯誤");
  if (rows[0].values !== null) throw new Error("檔案級錯誤時 values 應為 null");
  // 面板在 fileErrors > 0 時直接 return、不產生預覽，清單無來源
});

console.log(`\n全部通過：${pass} 項`);
