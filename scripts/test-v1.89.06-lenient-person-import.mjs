/**
 * 結果匯入人員寬鬆放行斷言測試（2026-11-23，函式驗證，無需 emulator）：
 * 過去資料人員可能異動，審查員／受審人員查無／重複／不符皆不擋、
 * 不進待處理清單，直接寫原始值；受審人員空白亦放行；人員檔未載入
 * 亦不報軟錯誤。
 * - 反查成功：職編＝反查出的職編，姓名＝人員檔姓名。
 * - 姓名輸入查無／重複／不符：職編欄留空、姓名欄寫姓名原文。
 * - 職編直填查無：職編欄寫職編原文、姓名欄 ""。
 * - 姓名＋職編並存但不符：職編欄寫職編原文、姓名欄寫姓名原文。
 * - 空白：職編、姓名皆 ""。
 * 注意：職編欄留空時同月多個空白受審人員會撞身分鍵互蓋；同一人用
 * 姓名、職編兩種寫法會是兩筆不同文件（本測試只驗證此行為存在）。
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
  "/tmp/lenient-person-import-test.ts",
  `export { parseResultSheet, validateResultSheet, importIdentityDocId } from "${ROOT}/src/lib/import";`,
);
await build({
  entryPoints: ["/tmp/lenient-person-import-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/lenient-person-import-test.cjs",
  logLevel: "silent",
});
const lib = createRequire("/tmp/lenient-person-import-test.cjs")("/tmp/lenient-person-import-test.cjs");

const STAFF = [
  { id: "A12345", name: "王小明", unitCode: "9A", title: "護理師" },
  { id: "B67890", name: "陳大華", unitCode: "9A", title: "護理長" },
];
const STAFF_DUP = [
  ...STAFF,
  { id: "A99999", name: "王小明", unitCode: "9B", title: "護理師" },
];
const HEADERS = ["指標代號", "受審單位", "審查月份", "審查員（職編或姓名）", "受審人員（職編或姓名）", "床號", "題1"];
function ctx(staffList = STAFF, staffLoaded = true) {
  return {
    code: "QI-001",
    questionCount: 1,
    unitHas: (c) => ["9A", "9B"].includes(c),
    staffHas: (id) => (staffList ?? []).some((s) => s.id === id),
    staffLoaded,
    auditItems: [],
    hasAuditItemColumn: false,
    revieweeOptions: [],
    hasRevieweeColumn: false,
    showReviewable: false,
    hasReviewableColumn: false,
    staffList,
  };
}
function validateRows(rows, c = ctx()) {
  const { headerErrors, data } = lib.parseResultSheet(rows, { questionTitles: ["題1"] });
  if (headerErrors.length > 0) throw new Error(`標題錯誤：${headerErrors}`);
  const { fileErrors, rows: out } = lib.validateResultSheet(data, c);
  if (fileErrors.length > 0) throw new Error(`檔案錯誤：${fileErrors}`);
  return out;
}
const row = (reviewer, person) => ["QI-001", "9A", "2026-11", reviewer, person, "9A-01", "是"];

check("查無姓名：審查員寫姓名原文、職編留空；受審人員同理", () => {
  const out = validateRows([HEADERS, row("林小明", "李不存在")]);
  if (!out[0].ok) throw new Error(`應通過：${out[0].errors}`);
  if (out[0].pending.length !== 0 || out[0].softErrors.length !== 0) throw new Error("不應有待處理或軟錯誤");
  if (out[0].values.reviewerId !== "" || out[0].values.reviewerName !== "林小明") throw new Error(`審查員實為 ${JSON.stringify(out[0].values)}`);
  if (out[0].values.personEmpNo !== "" || out[0].values.personName !== "李不存在") throw new Error(`受審人員實為 ${JSON.stringify(out[0].values)}`);
});
check("職編直填查無：寫職編原文，姓名欄留空", () => {
  const out = validateRows([HEADERS, row("Z99999", "Y88888")]);
  if (!out[0].ok) throw new Error(`應通過：${out[0].errors}`);
  if (out[0].values.reviewerId !== "Z99999" || out[0].values.reviewerName !== "") throw new Error(`審查員實為 ${JSON.stringify(out[0].values)}`);
  if (out[0].values.personEmpNo !== "Y88888" || out[0].values.personName !== "") throw new Error(`受審人員實為 ${JSON.stringify(out[0].values)}`);
});
check("姓名重複：寫姓名原文、職編留空，不進待處理", () => {
  const out = validateRows([HEADERS, row("王小明", "陳大華")], ctx(STAFF_DUP));
  if (!out[0].ok) throw new Error(`應通過：${out[0].errors}`);
  if (out[0].pending.length !== 0) throw new Error("重複姓名不應進待處理");
  if (out[0].values.reviewerId !== "" || out[0].values.reviewerName !== "王小明") throw new Error(`審查員實為 ${JSON.stringify(out[0].values)}`);
});
check("姓名與職編不符：寫職編原文＋姓名原文", () => {
  const out = validateRows([HEADERS, row("王小明(B67890)", "陳大華(A12345)")]);
  if (!out[0].ok) throw new Error(`應通過：${out[0].errors}`);
  if (out[0].values.reviewerId !== "B67890" || out[0].values.reviewerName !== "王小明") throw new Error(`審查員實為 ${JSON.stringify(out[0].values)}`);
  if (out[0].values.personEmpNo !== "A12345" || out[0].values.personName !== "陳大華") throw new Error(`受審人員實為 ${JSON.stringify(out[0].values)}`);
});
check("姓名＋不存在的職編不符：寫該職編原文＋姓名原文", () => {
  const out = validateRows([HEADERS, row("王小明(Z99999)", "陳大華")]);
  if (!out[0].ok) throw new Error(`應通過：${out[0].errors}`);
  if (out[0].values.reviewerId !== "Z99999" || out[0].values.reviewerName !== "王小明") throw new Error(`審查員實為 ${JSON.stringify(out[0].values)}`);
});
check("反查成功仍代入職編與人員檔姓名", () => {
  const out = validateRows([HEADERS, row("王小明", "陳大華")]);
  if (!out[0].ok) throw new Error(`應通過：${out[0].errors}`);
  if (out[0].values.reviewerId !== "A12345" || out[0].values.reviewerName !== "王小明") throw new Error(`審查員實為 ${JSON.stringify(out[0].values)}`);
  if (out[0].values.personEmpNo !== "B67890" || out[0].values.personName !== "陳大華") throw new Error(`受審人員實為 ${JSON.stringify(out[0].values)}`);
});
check("受審人員空白放行：職編、姓名皆空，其他列照常", () => {
  const out = validateRows([HEADERS, row("A12345", ""), row("A12345", "陳大華")]);
  if (!out[0].ok) throw new Error(`空白列應通過：${out[0].errors}`);
  if (out[0].values.personEmpNo !== "" || out[0].values.personName !== "") throw new Error("空白受審人員應留空");
  if (!out[1].ok) throw new Error(`其他列應通過：${out[1].errors}`);
});
check("審查員空白仍留空通過", () => {
  const out = validateRows([HEADERS, row("", "陳大華")]);
  if (!out[0].ok || out[0].values.reviewerId !== "" || out[0].values.reviewerName !== "") throw new Error(`審查員空白實為 ${JSON.stringify(out[0].values)}`);
});
check("人員檔未載入：不報軟錯誤、直接寫原始值", () => {
  const out = validateRows([HEADERS, row("Z99999", "林小明")], ctx(STAFF, false));
  if (!out[0].ok) throw new Error(`應通過：${out[0].errors}`);
  if (out[0].softErrors.length !== 0) throw new Error(`不應有軟錯誤：${out[0].softErrors}`);
  if (out[0].values.reviewerId !== "Z99999") throw new Error(`審查員實為 ${out[0].values.reviewerId}`);
  if (out[0].values.personEmpNo !== "林小明") throw new Error(`未載入時原始值整格寫職編欄：${out[0].values.personEmpNo}`);
});
check("未提供 staffList：原始值整格寫職編欄、不報錯", () => {
  const c = ctx();
  delete c.staffList;
  const out = validateRows([HEADERS, row("王小明", "林小明")], c);
  if (!out[0].ok) throw new Error(`應通過：${out[0].errors}`);
  if (out[0].values.reviewerId !== "王小明" || out[0].values.personEmpNo !== "林小明") throw new Error(`實為 ${JSON.stringify(out[0].values)}`);
});
check("其他錯誤仍擋：單位不存在、答案非法照常為硬錯誤", () => {
  const out = validateRows([
    HEADERS,
    ["QI-001", "ZZ", "2026-11", "林小明", "李不存在", "9A-01", "是"],
    ["QI-001", "9A", "2026-11", "林小明", "李不存在", "9A-01", "也許"],
  ]);
  if (out[0].ok || !out[0].errors.some((e) => e.includes("受審單位"))) throw new Error("單位錯誤應擋");
  if (out[1].ok || !out[1].errors.some((e) => e.includes("答案須為"))) throw new Error("答案錯誤應擋");
});
check("身分鍵：空白受審人員同月同單位會撞鍵（已知限制，僅驗證行為）", () => {
  const a = lib.importIdentityDocId({ indicatorId: "QI-001", unitCode: "9A", year: 2026, month: 11, personEmpNo: "", auditItem: "", reviewedPersonType: "" });
  const b = lib.importIdentityDocId({ indicatorId: "QI-001", unitCode: "9A", year: 2026, month: 11, personEmpNo: "", auditItem: "", reviewedPersonType: "" });
  if (a !== b) throw new Error("空白職編身分鍵應相同（會互蓋）");
  const c = lib.importIdentityDocId({ indicatorId: "QI-001", unitCode: "9A", year: 2026, month: 11, personEmpNo: "林小明", auditItem: "", reviewedPersonType: "" });
  if (a === c) throw new Error("姓名寫法與空白寫法身分鍵應不同");
});

console.log(`\n${pass} passed`);
