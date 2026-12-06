/**
 * 指標匯入負責人職編／姓名解析斷言測試（2026-12-06，v1.89.37）：
 * 根因：validateBasicRows（src/lib/import.ts）負責人只以 staffHas（staffMap.has，
 * 鍵＝職編）檢查；檔案寫姓名（如許莉宛）即報「負責人職編不存在」且整列被擋。
 * 使用者定案：負責人寫職編或姓名都可以。
 *
 * 修復（src/lib/import.ts validateBasicRows＋resolveOwnerTokens；
 * src/features/IndicatorsPage.tsx 兩處呼叫端傳 staffList）：
 * 1. 職編精確比對優先（大小寫忽略），找不到再以姓名精確比對（沿用 v1.88.46
 *    審查結果匯入的 resolvePersonCell／buildStaffNameIndex／normalizeStaffName）。
 * 2. 姓名重名：警告並取第一筆（候選職編列於警告文字供辨認），不擋列。
 * 3. 姓名＋職編不符：警告並依職編匯入。
 * 4. 查無此人：警告、保留原文 token 匯入，不擋列（沿用文件匯入寬鬆行為；
 *    清單 ownerLabel 查無人員時顯示原文，不破版）。
 * 5. 空白負責人仍擋列（「負責人未填」不變）；staffLoaded=false 時不檢查（現行行為）。
 * 6. 解析後 owners 去重；最終存職編（姓名命中時代入職編），查無者存原文。
 * 7. 批次 4 表匯入與單一基本資料匯入兩路共用 validateBasicRows，同一修復生效。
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
function eqArr(a, b) {
  return (
    Array.isArray(a) &&
    Array.isArray(b) &&
    a.length === b.length &&
    a.every((v, i) => v === b[i])
  );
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
  "/tmp/indicator-owner-import-test.ts",
  `export { parseBasicSheet, validateBasicRows } from "${ROOT}/src/lib/import";\n`,
);
await build({
  entryPoints: ["/tmp/indicator-owner-import-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/indicator-owner-import-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/indicator-owner-import-test.cjs")(
  "/tmp/indicator-owner-import-test.cjs",
);

/* ---------------- 人員清單夾具（id＝職編） ---------------- */

const STAFF_SINGLE = [
  { id: "A12345", name: "王小明", unitCode: "9A", title: "護理師" },
  { id: "B67890", name: "陳大華", unitCode: "9A", title: "護理長" },
  { id: "C11111", name: "林小美", unitCode: "9B", title: "護理師" },
  { id: "D22222", name: "許莉宛", unitCode: "9B", title: "護理師" },
];
const STAFF_DUP = [
  { id: "A12345", name: "王小明", unitCode: "9A", title: "護理師" },
  { id: "A99999", name: "王小明", unitCode: "9B", title: "護理師" },
  { id: "B67890", name: "陳大華", unitCode: "9A", title: "護理長" },
];

function baseCtx(staffList, overrides = {}) {
  const ids = new Set((staffList ?? []).map((s) => s.id));
  return {
    groupByName: new Map([["測試組", "g1"]]),
    existingCodes: new Set(),
    staffHas: (id) => ids.has(id),
    staffLoaded: true,
    ...(staffList ? { staffList } : {}),
    ...overrides,
  };
}
function basicInput(ownersRaw) {
  return {
    lineNo: 2,
    groupName: "測試組",
    code: "I-001",
    name: "測試指標",
    thresholdRaw: "80",
    ownersRaw,
    subCategoryRaw: "結果類",
    createdDateRaw: "",
    lastRevisionDateRaw: "",
    lastReviewDateRaw: "",
  };
}
function validateOne(ownersRaw, staffList, overrides) {
  const [r] = lib.validateBasicRows([basicInput(ownersRaw)], baseCtx(staffList, overrides));
  return r;
}

/* ---------------- 1. 職編命中 ---------------- */

check("職編命中：A12345 → owners 存職編、無警告、列 ok", () => {
  const r = validateOne("A12345", STAFF_SINGLE);
  assert(r.ok, `應 ok，實為 errors=${JSON.stringify(r.errors)}`);
  assert(eqArr(r.values.owners, ["A12345"]), `owners 應為 ["A12345"]，實為 ${JSON.stringify(r.values?.owners)}`);
  assert(r.warnings.length === 0, `不應有警告，實為 ${JSON.stringify(r.warnings)}`);
});

check("職編大小寫忽略：a12345 → A12345", () => {
  const r = validateOne("a12345", STAFF_SINGLE);
  assert(r.ok, `應 ok，實為 ${JSON.stringify(r.errors)}`);
  assert(eqArr(r.values.owners, ["A12345"]), `owners 應為 ["A12345"]，實為 ${JSON.stringify(r.values?.owners)}`);
});

/* ---------------- 2. 姓名命中 ---------------- */

check("姓名命中：王小明 → 代入職編 A12345", () => {
  const r = validateOne("王小明", STAFF_SINGLE);
  assert(r.ok, `應 ok，實為 ${JSON.stringify(r.errors)}`);
  assert(eqArr(r.values.owners, ["A12345"]), `owners 應為 ["A12345"]，實為 ${JSON.stringify(r.values?.owners)}`);
  assert(r.warnings.length === 0, `不應有警告，實為 ${JSON.stringify(r.warnings)}`);
});

check("姓名命中：許莉宛 → 代入職編 D22222（原回報案例）", () => {
  const r = validateOne("許莉宛", STAFF_SINGLE);
  assert(r.ok, `應 ok，實為 ${JSON.stringify(r.errors)}`);
  assert(eqArr(r.values.owners, ["D22222"]), `owners 應為 ["D22222"]，實為 ${JSON.stringify(r.values?.owners)}`);
});

check("姓名＋職編括號：王小明(A12345) → A12345", () => {
  const r = validateOne("王小明(A12345)", STAFF_SINGLE);
  assert(r.ok, `應 ok，實為 ${JSON.stringify(r.errors)}`);
  assert(eqArr(r.values.owners, ["A12345"]), `owners 應為 ["A12345"]，實為 ${JSON.stringify(r.values?.owners)}`);
});

/* ---------------- 3. 重名警告 ---------------- */

check("重名警告：王小明對應 2 人 → 取第一位 A12345、警告列出兩職編、列仍 ok", () => {
  const r = validateOne("王小明", STAFF_DUP);
  assert(r.ok, `應 ok（不擋列），實為 ${JSON.stringify(r.errors)}`);
  assert(eqArr(r.values.owners, ["A12345"]), `owners 應取第一位 ["A12345"]，實為 ${JSON.stringify(r.values?.owners)}`);
  assert(r.warnings.length === 1, `應有 1 警告，實為 ${JSON.stringify(r.warnings)}`);
  assert(
    r.warnings[0].includes("姓名重複") && r.warnings[0].includes("A12345") && r.warnings[0].includes("A99999"),
    `警告應提及重複與兩職編，實為 ${r.warnings[0]}`,
  );
});

/* ---------------- 4. 找不到警告匯入 ---------------- */

check("找不到警告匯入：查無此人 → ok、警告、owners 保留原文", () => {
  const r = validateOne("張無名", STAFF_SINGLE);
  assert(r.ok, `應 ok（不擋列），實為 ${JSON.stringify(r.errors)}`);
  assert(eqArr(r.values.owners, ["張無名"]), `owners 應保留原文 ["張無名"]，實為 ${JSON.stringify(r.values?.owners)}`);
  assert(r.warnings.length === 1, `應有 1 警告，實為 ${JSON.stringify(r.warnings)}`);
  assert(r.warnings[0].includes("查無此人"), `警告應提及查無此人，實為 ${r.warnings[0]}`);
});

/* ---------------- 5. 空白 ---------------- */

check("空白負責人：仍擋列「負責人未填」", () => {
  const r = validateOne("", STAFF_SINGLE);
  assert(!r.ok, "空白負責人應擋列");
  assert(r.errors.includes("負責人未填"), `錯誤應為「負責人未填」，實為 ${JSON.stringify(r.errors)}`);
  assert(r.values === null, "擋列時 values 應為 null");
});

check("職編／姓名皆空（僅分隔符「、，」）：仍擋列「負責人未填」", () => {
  const r = validateOne("、，", STAFF_SINGLE);
  assert(!r.ok, "僅分隔符應擋列");
  assert(r.errors.includes("負責人未填"), `錯誤應為「負責人未填」，實為 ${JSON.stringify(r.errors)}`);
});

/* ---------------- 6. 混合與邊界 ---------------- */

check("多位混合：A12345、陳大華、張無名 → 職編代入＋原文保留、1 警告、ok", () => {
  const r = validateOne("A12345、陳大華、張無名", STAFF_SINGLE);
  assert(r.ok, `應 ok，實為 ${JSON.stringify(r.errors)}`);
  assert(
    eqArr(r.values.owners, ["A12345", "B67890", "張無名"]),
    `owners 應為 ["A12345","B67890","張無名"]，實為 ${JSON.stringify(r.values?.owners)}`,
  );
  assert(r.warnings.length === 1, `應有 1 警告，實為 ${JSON.stringify(r.warnings)}`);
});

check("姓名與職編不符：王小明(B67890) → 警告、依職編 B67890 匯入", () => {
  const r = validateOne("王小明(B67890)", STAFF_SINGLE);
  assert(r.ok, `應 ok，實為 ${JSON.stringify(r.errors)}`);
  assert(eqArr(r.values.owners, ["B67890"]), `owners 應依職編 ["B67890"]，實為 ${JSON.stringify(r.values?.owners)}`);
  assert(r.warnings.length === 1 && r.warnings[0].includes("不符"), `應有不符警告，實為 ${JSON.stringify(r.warnings)}`);
});

check("同一人職編＋姓名重複寫入：王小明、A12345 → 去重僅留 A12345", () => {
  const r = validateOne("王小明、A12345", STAFF_SINGLE);
  assert(r.ok, `應 ok，實為 ${JSON.stringify(r.errors)}`);
  assert(eqArr(r.values.owners, ["A12345"]), `owners 應去重為 ["A12345"]，實為 ${JSON.stringify(r.values?.owners)}`);
});

/* ---------------- 7. 舊行為相容 ---------------- */

check("staffList 未提供時舊行為保留：未知職編仍擋列「負責人職編不存在」", () => {
  const r = validateOne("Z99999", undefined);
  assert(!r.ok, "舊行為下未知職編應擋列");
  assert(r.errors.some((e) => e.includes("負責人職編不存在")), `錯誤應提及職編不存在，實為 ${JSON.stringify(r.errors)}`);
});

check("staffLoaded=false 時不檢查：姓名原文直接通過、無警告", () => {
  const r = validateOne("王小明", STAFF_SINGLE, { staffLoaded: false });
  assert(r.ok, `應 ok，實為 ${JSON.stringify(r.errors)}`);
  assert(eqArr(r.values.owners, ["王小明"]), `未載入人員檔時 owners 應保留原文，實為 ${JSON.stringify(r.values?.owners)}`);
  assert(r.warnings.length === 0, `不應有警告，實為 ${JSON.stringify(r.warnings)}`);
});

/* ---------------- 8. 批次 4 表與單一匯入兩路一致 ---------------- */

check("批次與單一兩路一致：同一列在兩路 ctx 下結果相同，且兩呼叫端皆傳 staffList", () => {
  // 兩路 ctx 唯一差別是 existingCodes（4 表路在取代更新情境下會把已存在編號
  // 也放進 codeSet，validateBasicRows 照常報「已存在」，由呼叫端過濾——
  // 此處先驗證 owners／warnings 兩路相同，再驗證「已存在」是唯一差異）。
  const batchCtx = baseCtx(STAFF_SINGLE);
  const singleCtx = baseCtx(STAFF_SINGLE);
  const [br] = lib.validateBasicRows([basicInput("許莉宛")], batchCtx);
  const [sr] = lib.validateBasicRows([basicInput("許莉宛")], singleCtx);
  for (const [label, r] of [["4表", br], ["單一", sr]]) {
    assert(r.ok, `${label}路應 ok，實為 ${JSON.stringify(r.errors)}`);
    assert(eqArr(r.values.owners, ["D22222"]), `${label}路 owners 應為 ["D22222"]，實為 ${JSON.stringify(r.values?.owners)}`);
    assert(r.warnings.length === 0, `${label}路不應有警告，實為 ${JSON.stringify(r.warnings)}`);
  }
  const [er] = lib.validateBasicRows(
    [basicInput("許莉宛")],
    baseCtx(STAFF_SINGLE, { existingCodes: new Set(["g1__I-001"]) }),
  );
  assert(
    er.errors.length === 1 && er.errors[0].includes("已存在"),
    `4 表取代更新情境下唯一錯誤應為「已存在」（呼叫端過濾），實為 ${JSON.stringify(er.errors)}`,
  );
  const page = readFileSync(resolve(ROOT, "src/features/IndicatorsPage.tsx"), "utf8");
  const hits = page.match(/staffList: staffEntries,/g) ?? [];
  assert(hits.length === 2, `兩處 validateBasicRows 呼叫端皆應傳 staffList，實為 ${hits.length} 處`);
});

console.log(`\nPASS ${pass} checks`);
