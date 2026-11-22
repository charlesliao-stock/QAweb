/**
 * v1.88.46 斷言測試：結果匯入姓名反查＋審查日寫入（函式驗證，無需 emulator）。
 *
 * Q1a：reviewDate 改寫匯入的完整日期（只有年月時為當月 1 日）。
 * Q2a：日期格式維持現有（斜線／連字號／點／Excel 序號／Date 物件）。
 * Q3a+c：範本範例月份改 2026/10/11；欄名改「審查員（職編或姓名）」／
 *   「受審人員（職編或姓名）」；舊表頭仍可匯入。
 * Q4b：姓名比對去前後空白＋全形／中間空白。
 * Q5c/Q6d/Q7：查無／重複／姓名與職編不符進待處理清單（列號、欄位、
 *   匯入內容、原因、候選職編／姓名／單位／職稱），其餘列可先匯入。
 * Q8a：反查範圍全院 users（不排除停用／離職者）。
 * Q9a：受審人員欄一併支援姓名反查、同規則。
 * Q10b：姓名與職編同時出現時支援並核對是否同一人。
 * 舊行為保留：職編直填不存在時，審查員＝硬錯誤、受審人員＝軟錯誤；
 * 未提供 staffList 時沿用舊版 staffHas 檢查。
 */
import { createRequire } from "node:module";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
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
  "/tmp/v1-88-46-test.ts",
  `export { parseReviewDate, parseReviewMonth, normalizeStaffName, parsePersonCell, buildStaffNameIndex, resolvePersonCell, pendingReasonText, parseResultSheet, validateResultSheet, resultTemplateRows, RESULT_FIXED_HEADERS } from "${ROOT}/src/lib/import";`,
);
await build({
  entryPoints: ["/tmp/v1-88-46-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/v1-88-46-test.cjs",
  logLevel: "silent",
});
const lib = createRequire("/tmp/v1-88-46-test.cjs")("/tmp/v1-88-46-test.cjs");

// --- 人員清單夾具（id＝職編） ---
const STAFF_SINGLE = [
  { id: "A12345", name: "王小明", unitCode: "9A", title: "護理師" },
  { id: "B67890", name: "陳大華", unitCode: "9A", title: "護理長" },
  { id: "C11111", name: "林小美", unitCode: "9B", title: "護理師" },
];
const STAFF_DUP = [
  { id: "A12345", name: "王小明", unitCode: "9A", title: "護理師" },
  { id: "A99999", name: "王小明", unitCode: "9B", title: "護理師" },
  { id: "B67890", name: "陳大華", unitCode: "9A", title: "護理長" },
];
function indexes(list) {
  const byId = new Map(list.map((s) => [s.id, s]));
  const byIdLower = new Map(list.map((s) => [s.id.toLowerCase(), s]));
  return { byId, byIdLower, byName: lib.buildStaffNameIndex(list) };
}
const single = indexes(STAFF_SINGLE);
const dup = indexes(STAFF_DUP);

// --- Q1a/Q2a：審查日期解析 ---
check("parseReviewDate：2026/10/11 → 2026-10-11", () => {
  if (!eq(lib.parseReviewDate("2026/10/11"), { year: 2026, month: 10, day: 11 }))
    throw new Error("2026/10/11 解析失敗");
});
check("parseReviewDate：2025/8/12 → 2025-8-12", () => {
  if (!eq(lib.parseReviewDate("2025/8/12"), { year: 2025, month: 8, day: 12 }))
    throw new Error("2025/8/12 解析失敗");
});
check("parseReviewDate：只有年月時日為 1（2026-11 → 2026-11-01）", () => {
  if (!eq(lib.parseReviewDate("2026-11"), { year: 2026, month: 11, day: 1 }))
    throw new Error("2026-11 解析失敗");
});
check("parseReviewDate：Excel 序列 46306 → 2026-10-11", () => {
  if (!eq(lib.parseReviewDate("46306"), { year: 2026, month: 10, day: 11 }))
    throw new Error(`序列 46306 實為 ${JSON.stringify(lib.parseReviewDate("46306"))}`);
});
check("parseReviewDate：無效日期仍回傳 null（2026/02/31、2026-13）", () => {
  if (lib.parseReviewDate("2026/02/31") !== null) throw new Error("2026/02/31 應為 null");
  if (lib.parseReviewDate("2026-13") !== null) throw new Error("2026-13 應為 null");
});
check("parseReviewMonth 維持年月版（2026/10/11 → 2026-10）", () => {
  if (!eq(lib.parseReviewMonth("2026/10/11"), { year: 2026, month: 10 }))
    throw new Error("parseReviewMonth 變了");
});

// --- Q4b：姓名正規化 ---
check("normalizeStaffName：去前後＋全形／中間空白", () => {
  if (lib.normalizeStaffName("　王 小明 ") !== "王小明") throw new Error("空白未去除");
  if (lib.normalizeStaffName("王小明") !== "王小明") throw new Error("原名變了");
});

// --- Q10b：姓名＋職編並存解析 ---
check("parsePersonCell：王小明(A12345)／王小明（A12345）拆出姓名與職編", () => {
  const a = lib.parsePersonCell("王小明(A12345)");
  if (a.name !== "王小明" || a.empNo !== "A12345") throw new Error(`實為 ${JSON.stringify(a)}`);
  const b = lib.parsePersonCell("王小明（A12345）");
  if (b.name !== "王小明" || b.empNo !== "A12345") throw new Error(`實為 ${JSON.stringify(b)}`);
});
check("parsePersonCell：A12345(王小明) 對調亦可", () => {
  const a = lib.parsePersonCell("A12345(王小明)");
  if (a.name !== "王小明" || a.empNo !== "A12345") throw new Error(`實為 ${JSON.stringify(a)}`);
});
check("parsePersonCell：單一 token 回傳 token（職編或姓名由反查再判）", () => {
  if (lib.parsePersonCell("A12345").token !== "A12345") throw new Error("職編 token 變了");
  if (lib.parsePersonCell("王小明").token !== "王小明") throw new Error("姓名 token 變了");
});

// --- 姓名反查：唯一／查無／重複／不符 ---
check("反查：姓名唯一代入職編（王小明 → A12345）", () => {
  const r = lib.resolvePersonCell("王小明", single.byId, single.byIdLower, single.byName);
  if (r.status !== "resolved" || r.empNo !== "A12345") throw new Error(`實為 ${JSON.stringify(r)}`);
});
check("反查：職編直用（A12345）與大小寫忽略（a12345）", () => {
  const r = lib.resolvePersonCell("a12345", single.byId, single.byIdLower, single.byName);
  if (r.status !== "resolved" || r.empNo !== "A12345") throw new Error(`實為 ${JSON.stringify(r)}`);
});
check("反查：查無此人（林小明不在名單）", () => {
  const r = lib.resolvePersonCell("林小明", single.byId, single.byIdLower, single.byName);
  if (r.status !== "not-found" || r.inputName !== "林小明") throw new Error(`實為 ${JSON.stringify(r)}`);
});
check("反查：姓名重複列出全部候選人（王小明 → A12345、A99999）", () => {
  const r = lib.resolvePersonCell("王小明", dup.byId, dup.byIdLower, dup.byName);
  if (r.status !== "ambiguous" || r.candidates.length !== 2) throw new Error(`實為 ${JSON.stringify(r)}`);
  if (!eq(r.candidates.map((c) => c.id), ["A12345", "A99999"])) throw new Error("候選人錯誤");
});
check("反查：重複姓名以職編消歧（王小明(A99999) → A99999）", () => {
  const r = lib.resolvePersonCell("王小明(A99999)", dup.byId, dup.byIdLower, dup.byName);
  if (r.status !== "resolved" || r.empNo !== "A99999") throw new Error(`實為 ${JSON.stringify(r)}`);
});
check("反查：姓名與職編不符（王小明(B67890) → mismatch）", () => {
  const r = lib.resolvePersonCell("王小明(B67890)", single.byId, single.byIdLower, single.byName);
  if (r.status !== "mismatch") throw new Error(`實為 ${JSON.stringify(r)}`);
  if (!r.candidates.some((c) => c.id === "B67890")) throw new Error("候選人應含職編本人");
});
check("反查：職編不存在＋姓名唯一 → mismatch（王小明(Z99999)）", () => {
  const r = lib.resolvePersonCell("王小明(Z99999)", single.byId, single.byIdLower, single.byName);
  if (r.status !== "mismatch") throw new Error(`實為 ${JSON.stringify(r)}`);
});
check("反查：空白 → blank", () => {
  const r = lib.resolvePersonCell("  ", single.byId, single.byIdLower, single.byName);
  if (r.status !== "blank") throw new Error(`實為 ${JSON.stringify(r)}`);
});
check("待處理原因文字：查無／重複／不符各有對應文字", () => {
  const nf = lib.pendingReasonText({ lineNo: 3, field: "reviewer", rawValue: "林小明", reason: "not-found", inputName: "林小明", inputEmpNo: "", candidates: [] });
  if (!nf.includes("查無此人")) throw new Error(`查無文字實為 ${nf}`);
  const am = lib.pendingReasonText({ lineNo: 4, field: "reviewer", rawValue: "王小明", reason: "ambiguous", inputName: "王小明", inputEmpNo: "", candidates: STAFF_DUP.slice(0, 2) });
  if (!am.includes("姓名重複") || !am.includes("A12345") || !am.includes("A99999")) throw new Error(`重複文字實為 ${am}`);
  const mm = lib.pendingReasonText({ lineNo: 5, field: "person", rawValue: "王小明(B67890)", reason: "mismatch", inputName: "王小明", inputEmpNo: "B67890", candidates: [STAFF_SINGLE[1]] });
  if (!mm.includes("姓名與職編不符")) throw new Error(`不符文字實為 ${mm}`);
});

// --- 整合：validateResultSheet（含 staffList） ---
const HEADERS_NEW = ["指標代號", "受審單位", "審查月份", "審查員（職編或姓名）", "受審人員（職編或姓名）", "床號", "題1", "題2"];
const ctxSingle = {
  code: "QI-001",
  questionCount: 2,
  unitHas: (c) => ["9A", "9B"].includes(c),
  staffHas: (id) => STAFF_SINGLE.some((s) => s.id === id),
  staffLoaded: true,
  auditItems: [],
  hasAuditItemColumn: false,
  staffList: STAFF_SINGLE,
};
function validateSheet(rows) {
  const { headerErrors, data } = lib.parseResultSheet(rows);
  if (headerErrors.length > 0) throw new Error(`標題錯誤：${headerErrors}`);
  const { fileErrors, rows: out } = lib.validateResultSheet(data, ctxSingle);
  if (fileErrors.length > 0) throw new Error(`檔案錯誤：${fileErrors}`);
  return out;
}
check("整合：姓名反查＋審查日寫入（王小明／陳大華，2026/10/11）", () => {
  const out = validateSheet([
    HEADERS_NEW,
    ["QI-001", "9A", "2026/10/11", "王小明", "陳大華", "9A-01", "是", "否"],
  ]);
  if (!out[0].ok) throw new Error(`第 1 列應通過：${out[0].errors}`);
  const v = out[0].values;
  if (v.reviewerId !== "A12345") throw new Error(`審查員實為 ${v.reviewerId}`);
  if (v.personEmpNo !== "B67890") throw new Error(`受審人實為 ${v.personEmpNo}`);
  if (v.reviewDate !== "2026-10-11") throw new Error(`審查日實為 ${v.reviewDate}`);
  if (v.year !== 2026 || v.month !== 10) throw new Error("年月錯誤");
});
check("整合：只有年月時審查日為當月 1 日（2026-11 → 2026-11-01）", () => {
  const out = validateSheet([
    HEADERS_NEW,
    ["QI-001", "9A", "2026-11", "A12345", "陳大華", "9A-01", "是", "否"],
  ]);
  if (!out[0].ok) throw new Error(`應通過：${out[0].errors}`);
  if (out[0].values.reviewDate !== "2026-11-01") throw new Error(`審查日實為 ${out[0].values.reviewDate}`);
});
check("整合：查無姓名直接匯入原始值、不進待處理（審查員林小明，2026-11-23 寬鬆放行）", () => {
  const out = validateSheet([
    HEADERS_NEW,
    ["QI-001", "9A", "2025/8/12", "林小明", "陳大華", "9A-01", "是", "否"],
    ["QI-001", "9A", "2025/8/12", "王小明", "陳大華", "9A-02", "是", "否"],
  ]);
  if (!out[0].ok) throw new Error(`查無列應通過：${out[0].errors}`);
  if (out[0].pending.length !== 0) throw new Error(`待處理應為空：${JSON.stringify(out[0].pending)}`);
  if (out[0].values.reviewerId !== "" || out[0].values.reviewerName !== "林小明") throw new Error(`審查員應寫姓名原文、職編留空：${JSON.stringify(out[0].values)}`);
  if (!out[1].ok) throw new Error(`其他列應照常通過：${out[1].errors}`);
});
check("整合：姓名與職編不符直接匯入原始值（王小明(B67890)）", () => {
  const out = validateSheet([
    HEADERS_NEW,
    ["QI-001", "9A", "2026-11", "王小明(B67890)", "陳大華", "9A-01", "是", "否"],
  ]);
  if (!out[0].ok) throw new Error(`不符列應通過：${out[0].errors}`);
  if (out[0].pending.length !== 0) throw new Error("不符列不應進待處理");
  if (out[0].values.reviewerId !== "B67890" || out[0].values.reviewerName !== "王小明") throw new Error(`應寫職編原文＋姓名原文：${JSON.stringify(out[0].values)}`);
});
check("整合：姓名＋職編一致通過（王小明(A12345)）", () => {
  const out = validateSheet([
    HEADERS_NEW,
    ["QI-001", "9A", "2026-11", "王小明(A12345)", "陳大華(B67890)", "9A-01", "是", "否"],
  ]);
  if (!out[0].ok) throw new Error(`應通過：${out[0].errors}`);
  if (out[0].values.reviewerId !== "A12345" || out[0].values.personEmpNo !== "B67890")
    throw new Error("職編代入錯誤");
});
check("整合：受審人員姓名反查（王小明 → A12345）", () => {
  const out = validateSheet([
    HEADERS_NEW,
    ["QI-001", "9A", "2026-11", "A12345", "王小明", "9A-01", "是", "否"],
  ]);
  if (!out[0].ok) throw new Error(`應通過：${out[0].errors}`);
  if (out[0].values.personEmpNo !== "A12345") throw new Error(`受審人實為 ${out[0].values.personEmpNo}`);
});
check("整合：受審人員姓名查無直接匯入姓名原文（林小明）", () => {
  const out = validateSheet([
    HEADERS_NEW,
    ["QI-001", "9A", "2026-11", "A12345", "林小明", "9A-01", "是", "否"],
  ]);
  if (!out[0].ok) throw new Error(`查無列應通過：${out[0].errors}`);
  if (out[0].pending.length !== 0) throw new Error("查無列不應進待處理");
  if (out[0].values.personEmpNo !== "" || out[0].values.personName !== "林小明") throw new Error(`應寫姓名原文、職編留空：${JSON.stringify(out[0].values)}`);
});
check("整合：職編直填舊行為已改（審查員 Z99999、受審人 Z99999 皆直接匯入、無軟錯誤、無待處理）", () => {
  const out = validateSheet([
    HEADERS_NEW,
    ["QI-001", "9A", "2026-11", "Z99999", "陳大華", "9A-01", "是", "否"],
    ["QI-001", "9A", "2026-11", "A12345", "Z99999", "9A-02", "是", "否"],
  ]);
  if (!out[0].ok || out[0].values.reviewerId !== "Z99999") throw new Error(`審查員職編原文應直接匯入：${out[0].errors}`);
  if (out[0].pending.length !== 0 || out[0].softErrors.length !== 0) throw new Error("審查員職編查無不應有待處理或軟錯誤");
  if (!out[1].ok || out[1].values.personEmpNo !== "Z99999") throw new Error(`受審人職編原文應直接匯入：${out[1].errors}`);
  if (out[1].pending.length !== 0 || out[1].softErrors.length !== 0) throw new Error("受審人職編查無不應有待處理或軟錯誤");
});
check("整合：審查員空白仍留空通過；受審人員空白亦放行（2026-11-23 寬鬆放行）", () => {
  const out = validateSheet([
    HEADERS_NEW,
    ["QI-001", "9A", "2026-11", "", "陳大華", "9A-01", "是", "否"],
    ["QI-001", "9A", "2026-11", "A12345", "", "9A-02", "是", "否"],
  ]);
  if (!out[0].ok || out[0].values.reviewerId !== "") throw new Error("審查員空白應通過且留空");
  if (!out[1].ok || out[1].values.personEmpNo !== "" || out[1].values.personName !== "") throw new Error(`受審人員空白應放行：${out[1].errors}`);
});
check("整合：重複姓名直接匯入姓名原文、不進待處理、候選人不再列出", () => {
  const ctxDup = { ...ctxSingle, staffList: STAFF_DUP, staffHas: (id) => STAFF_DUP.some((s) => s.id === id) };
  const { data } = lib.parseResultSheet([
    HEADERS_NEW,
    ["QI-001", "9A", "2026-11", "王小明", "陳大華", "9A-01", "是", "否"],
  ]);
  const { rows } = lib.validateResultSheet(data, ctxDup);
  if (!rows[0].ok) throw new Error(`重複姓名列應通過：${rows[0].errors}`);
  if (rows[0].pending.length !== 0) throw new Error("重複姓名不應進待處理");
  if (rows[0].values.reviewerId !== "" || rows[0].values.reviewerName !== "王小明") throw new Error(`應寫姓名原文、職編留空：${JSON.stringify(rows[0].values)}`);
  const { rows: rows2 } = lib.validateResultSheet(
    lib.parseResultSheet([
      HEADERS_NEW,
      ["QI-001", "9A", "2026-11", "王小明(A99999)", "陳大華", "9A-01", "是", "否"],
    ]).data,
    ctxDup,
  );
  if (!rows2[0].ok || rows2[0].values.reviewerId !== "A99999") throw new Error("重複姓名以職編消歧應通過");
});
check("整合：未提供 staffList 時沿用舊版職編檢查、但查無亦放行寫原始值（無待處理、無錯誤）", () => {
  const ctxOld = { ...ctxSingle };
  delete ctxOld.staffList;
  const { data } = lib.parseResultSheet([
    HEADERS_NEW,
    ["QI-001", "9A", "2026-11", "王小明", "陳大華", "9A-01", "是", "否"],
  ]);
  const { rows } = lib.validateResultSheet(data, ctxOld);
  if (!rows[0].ok) throw new Error(`舊版檢查下姓名亦應放行：${rows[0].errors}`);
  if (rows[0].pending.length !== 0) throw new Error("舊版檢查不應有待處理");
  if (rows[0].values.reviewerId !== "王小明") throw new Error(`未提供人員清單時原始值整格寫職編欄：${rows[0].values.reviewerId}`);
});

// --- Q3：範本與舊表頭相容 ---
check("範本：第 4／5 欄為「審查員（職編或姓名）」／「受審人員（職編或姓名）」，範例月份為 2026/10/11", () => {
  if (lib.RESULT_FIXED_HEADERS[3] !== "審查員（職編或姓名）") throw new Error(`第 4 欄實為 ${lib.RESULT_FIXED_HEADERS[3]}`);
  if (lib.RESULT_FIXED_HEADERS[4] !== "受審人員（職編或姓名）") throw new Error(`第 5 欄實為 ${lib.RESULT_FIXED_HEADERS[4]}`);
  const rows = lib.resultTemplateRows("QI-001", ["題1"]);
  if (rows[0][3] !== "審查員（職編或姓名）" || rows[0][4] !== "受審人員（職編或姓名）")
    throw new Error(`範本標題實為 ${JSON.stringify(rows[0])}`);
  if (rows[1][2] !== "2026/10/11") throw new Error(`範例月份實為 ${rows[1][2]}`);
});
check("舊表頭「審查員」「審查員職編」仍可匯入", () => {
  for (const h of ["審查員", "審查員職編"]) {
    const { headerErrors, data } = lib.parseResultSheet([
      ["指標代號", "受審單位", "審查月份", h, "受審人員職編", "床號", "題1"],
      ["QI-001", "9A", "2026-11", "A12345", "B67890", "9A-01", "是"],
    ]);
    if (headerErrors.length > 0) throw new Error(`舊表頭 ${h} 被拒：${headerErrors}`);
    if (data[0].reviewerId !== "A12345") throw new Error(`舊表頭 ${h} 未解析`);
  }
  const { headerErrors, data } = lib.parseResultSheet([
    ["指標代號", "受審單位", "審查月份", "審查員職編", "受審人員", "床號", "題1"],
    ["QI-001", "9A", "2026-11", "A12345", "B67890", "9A-01", "是"],
  ]);
  if (headerErrors.length > 0) throw new Error(`舊表頭受審人員被拒：${headerErrors}`);
  if (data[0].personEmpNo !== "B67890") throw new Error("舊表頭受審人員未解析");
});

console.log(`\n${pass} passed`);
