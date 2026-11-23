/**
 * 分開計分曲線圖斷言測試（2026-11-23，函式驗證，無需 emulator）：
 * 1. 曲線取值口徑：逐欄取該組子集的整體率（人次／單位），與
 *    matrixScoringDetails／personScoringBreakdownRows 同口徑；
 *    每組各一條曲線、各自判達閾值；全「否／無病人使用」的組該欄
 *    不列計（rate null，曲線跳過該點）。
 * 2. useResultsCompute.ts 的 sectionCellValue 對分開計分 key
 *    （reviewee-…）走分開計分子集，不再經 resolveDrillSection 回 null；
 *    審查項目不分開計分，改以 auditItemStatsPerson／Unit 做分開統計
 *    （全部／各項目切換，同一時間只一條曲線）。
 * 3. IndicatorTab.tsx 分開計分列開放曲線圖按鈕，整列仍不可點
 *    （不開下探），選項明細仍不開。
 * 4. 總分列口徑不變。
 * 封存 v2：格子自帶受審者／審查項目拆分，sectionChartSeries 的封存分支
 * 可直接出分開計分列與審查項目總列的點；分組列與項目交叉仍需原始紀錄。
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
  "/tmp/separate-chart-test.ts",
  `export { personScoringBreakdownRows, unitScoringBreakdownRows, separateBreakdownRowsPerson, separateBreakdownRowsUnit, separateOptsFromIndicator, isSeparateScoringRowKey, auditItemStatsPerson, auditItemStatsUnit } from "${ROOT}/src/lib/analysisRates";`,
);
await build({
  entryPoints: ["/tmp/separate-chart-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/separate-chart-test.cjs",
  logLevel: "silent",
});
const lib = createRequire("/tmp/separate-chart-test.cjs")("/tmp/separate-chart-test.cjs");

const Q1 = { id: "q1", itemText: "題一", optionSet: "yes-no", guidance: "", commonErrors: [], groupId: null, groupName: "", order: 0 };
function rec(unit, year, month, rate, type, item, reviewable = true) {
  return {
    indicatorId: "QI-001",
    taskId: "",
    unitId: unit,
    year,
    month,
    rate,
    answers: [{
      questionId: "q1",
      itemText: "題一",
      optionLabel: rate === 100 ? "是" : "否",
      score: rate === 100 ? 1 : 0,
      excluded: false,
    }],
    personEmpNo: "B67890",
    personName: "陳大華",
    reviewedPersonType: type,
    auditItem: item,
    ...(reviewable ? {} : { reviewable: false }),
  };
}
// 10 月：護理師 JP 100/0、家屬 JP 100、清潔人員 Hemovac 0、護理師 Hemovac 0
// 11 月：護理師 JP 100/100、家屬 JP 0、清潔人員 Hemovac 100
const RECS = [
  rec("9A", 2026, 10, 100, "護理師", "JP"),
  rec("9A", 2026, 10, 0, "護理師", "JP"),
  rec("9A", 2026, 10, 100, "家屬", "JP"),
  rec("9B", 2026, 10, 0, "清潔人員", "Hemovac"),
  rec("9B", 2026, 10, 0, "護理師", "Hemovac"),
  rec("9A", 2026, 11, 100, "護理師", "JP"),
  rec("9A", 2026, 11, 100, "護理師", "JP"),
  rec("9A", 2026, 11, 0, "家屬", "JP"),
  rec("9B", 2026, 11, 100, "清潔人員", "Hemovac"),
];
const SEP_OPTS = {
  revieweeSeparate: true,
  revieweeOptions: ["家屬", "清潔人員"],
};
const COL_OCT = { months: [{ year: 2026, month: 10 }] };
const COL_NOV = { months: [{ year: 2026, month: 11 }] };
function inMonths(records, col) {
  return records.filter((r) =>
    col.months.some((m) => m.year === r.year && m.month === r.month),
  );
}
function rowByKey(rows, key) {
  const row = rows.find((r) => r.key === key);
  if (!row) throw new Error(`缺列 ${key}（現有：${rows.map((r) => r.key).join("、")}）`);
  return row;
}
// 模擬 sectionCellValue 的分開計分分支：逐欄取子集、找 key。
function sectionRatePerson(records, col, key) {
  const rows = lib.separateBreakdownRowsPerson(inMonths(records, col), 80, SEP_OPTS);
  return rowByKey(rows, key).rate;
}
function sectionRateUnit(records, col, key) {
  const rows = lib.separateBreakdownRowsUnit(inMonths(records, col), [col], 80, SEP_OPTS);
  return rowByKey(rows, key).rate;
}

check("人次口徑：受審者各組逐欄曲線點有數值、每月不同", () => {
  if (!eq([sectionRatePerson(RECS, COL_OCT, "reviewee-護理師"), sectionRatePerson(RECS, COL_NOV, "reviewee-護理師")], [33.3, 100]))
    throw new Error(`護理師曲線實為 ${sectionRatePerson(RECS, COL_OCT, "reviewee-護理師")}/${sectionRatePerson(RECS, COL_NOV, "reviewee-護理師")}`);
  if (!eq([sectionRatePerson(RECS, COL_OCT, "reviewee-家屬"), sectionRatePerson(RECS, COL_NOV, "reviewee-家屬")], [100, 0]))
    throw new Error("家屬曲線不符");
  if (!eq([sectionRatePerson(RECS, COL_OCT, "reviewee-清潔人員"), sectionRatePerson(RECS, COL_NOV, "reviewee-清潔人員")], [0, 100]))
    throw new Error("清潔人員曲線不符");
});
check("人次口徑：審查項目分開統計逐欄曲線點有數值（只算統計、不判達標）", () => {
  const jpOct = lib.auditItemStatsPerson(inMonths(RECS, COL_OCT), 80, "JP");
  const jpNov = lib.auditItemStatsPerson(inMonths(RECS, COL_NOV), 80, "JP");
  if (!eq([jpOct.rate, jpNov.rate], [66.7, 66.7]))
    throw new Error(`JP 曲線實為 ${jpOct.rate}/${jpNov.rate}`);
  const heOct = lib.auditItemStatsPerson(inMonths(RECS, COL_OCT), 80, "Hemovac");
  const heNov = lib.auditItemStatsPerson(inMonths(RECS, COL_NOV), 80, "Hemovac");
  if (!eq([heOct.rate, heNov.rate], [0, 100]))
    throw new Error(`Hemovac 曲線實為 ${heOct.rate}/${heNov.rate}`);
  const allOct = lib.auditItemStatsPerson(inMonths(RECS, COL_OCT), 80, "all");
  if (!eq([allOct.pass, allOct.total, allOct.rate], [2, 5, 40]))
    throw new Error(`全部曲線 10 月實為 ${allOct.pass}/${allOct.total}/${allOct.rate}`);
});
check("單位口徑：受審者／審查項目各組逐欄曲線點有數值", () => {
  if (!eq([sectionRateUnit(RECS, COL_OCT, "reviewee-護理師"), sectionRateUnit(RECS, COL_NOV, "reviewee-護理師")], [0, 100]))
    throw new Error("單位口徑護理師曲線不符");
  if (!eq([sectionRateUnit(RECS, COL_OCT, "reviewee-家屬"), sectionRateUnit(RECS, COL_NOV, "reviewee-家屬")], [100, 0]))
    throw new Error("單位口徑家屬曲線不符");
  if (!eq([sectionRateUnit(RECS, COL_OCT, "reviewee-清潔人員"), sectionRateUnit(RECS, COL_NOV, "reviewee-清潔人員")], [0, 100]))
    throw new Error("單位口徑清潔人員曲線不符");
  const jpOct = lib.auditItemStatsUnit(inMonths(RECS, COL_OCT), [COL_OCT], 80, "JP");
  const jpNov = lib.auditItemStatsUnit(inMonths(RECS, COL_NOV), [COL_NOV], 80, "JP");
  if (!eq([jpOct.rate, jpNov.rate], [0, 0]))
    throw new Error(`單位口徑 JP 曲線實為 ${jpOct.rate}/${jpNov.rate}`);
  const heOct = lib.auditItemStatsUnit(inMonths(RECS, COL_OCT), [COL_OCT], 80, "Hemovac");
  const heNov = lib.auditItemStatsUnit(inMonths(RECS, COL_NOV), [COL_NOV], 80, "Hemovac");
  if (!eq([heOct.rate, heNov.rate], [0, 100]))
    throw new Error(`單位口徑 Hemovac 曲線實為 ${heOct.rate}/${heNov.rate}`);
});
check("人次口徑：曲線點與分開計分列全期間口徑一致（同一組子集）", () => {
  // 全期間護理師 1/3 達標＝33.3；逐欄 33.3（10 月）與 100（11 月）為
  // 同一子集按欄切分，不是另一套算法。
  const all = lib.personScoringBreakdownRows(RECS, [Q1], 80, SEP_OPTS);
  const nurse = rowByKey(all, "reviewee-護理師");
  if (!eq([nurse.yes, nurse.valid, nurse.rate], [3, 5, 60]))
    throw new Error(`全期間護理師列實為 ${nurse.yes}/${nurse.valid}/${nurse.rate}`);
});
check("全「否／無病人使用」的組該欄不列計（曲線跳過該點）", () => {
  const rows = lib.separateBreakdownRowsPerson(
    [rec("9B", 2026, 11, 0, "清潔人員", "Hemovac", false)],
    80,
    SEP_OPTS,
  );
  const cleaner = rowByKey(rows, "reviewee-清潔人員");
  if (cleaner.rate !== null || cleaner.notCounted !== true)
    throw new Error(`全否組該欄應不列計，實為 rate=${cleaner.rate}`);
});
check("總分列口徑不變", () => {
  const rows = lib.personScoringBreakdownRows(RECS, [Q1], 80, SEP_OPTS);
  const total = rowByKey(rows, "indicator-total");
  if (!eq([total.yes, total.valid, total.rate], [5, 9, 55.6]))
    throw new Error(`總列實為 ${total.yes}/${total.valid}/${total.rate}`);
});
check("sectionCellValue：分開計分 key 走分開計分子集、紀錄先按審查項目過濾（原始碼檢查）", () => {
  const src = readFileSync(resolve(ROOT, "src/features/results/hooks/useResultsCompute.ts"), "utf8");
  const idxSeparate = src.indexOf("isSeparateScoringRowKey(sectionKey)");
  const idxResolve = src.indexOf("resolveDrillSection(indicator.questions, sectionKey, filteredRecords)");
  if (idxSeparate < 0) throw new Error("sectionCellValue 缺分開計分分支");
  if (idxResolve < 0 || idxSeparate > idxResolve)
    throw new Error("分開計分分支應在 resolveDrillSection 之前");
  if (!src.includes("filterRecordsByAuditItem(periodRecords, indicator.id"))
    throw new Error("sectionCellValue 未先按審查項目過濾紀錄");
  if (!src.includes("separateBreakdownRowsPerson(filteredRecords, indicator.threshold, separate)"))
    throw new Error("人次口徑未用 separateBreakdownRowsPerson（過濾後紀錄）");
  if (!src.includes("separateBreakdownRowsUnit(filteredRecords, [column], indicator.threshold, separate)"))
    throw new Error("單位口徑未用 separateBreakdownRowsUnit（或未傳 separate）");
  if (!src.includes("passRateFromCellsForBreakdown(hcs, \"auditItem\", itemFilter)"))
    throw new Error("封存分支未以格子拆分出審查項目總列");
});
check("IndicatorTab：分開計分列有曲線按鈕、整列仍不可點、選項明細仍不開（原始碼檢查）", () => {
  const src = readFileSync(resolve(ROOT, "src/features/results/tabs/IndicatorTab.tsx"), "utf8");
  if (src.includes("!row.isTotal && !isSeparateRow && ("))
    throw new Error("曲線按鈕仍被 !isSeparateRow 擋住");
  if (!src.includes("!row.isTotal && ("))
    throw new Error("曲線按鈕區應改為 !row.isTotal");
  if (!src.includes("!isSeparateRow && !row.key.startsWith(\"historical-\")"))
    throw new Error("選項明細仍應被 isSeparateRow 擋住");
  if (!src.includes("const clickable = row.rate != null && !isSeparateRow"))
    throw new Error("整列下探仍應被 isSeparateRow 擋住");
});

console.log(`\n${pass} passed`);
