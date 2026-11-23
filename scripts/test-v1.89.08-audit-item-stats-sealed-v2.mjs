/**
 * 審查項目分開統計＋封存摘要 v2 斷言測試（2026-11-23，函式驗證，無需 emulator）：
 * 1. buildReviewSummary 寫出 schema v2：每格含受審者類別／審查項目拆分
 *    （total／pass／reviewed），「否／無病人使用」只計 reviewed。
 * 2. 由格子重算的分開計分列（人次／單位）與逐筆路徑口徑一致；審查項目
 *    不列計分列，只以拆分算統計；全部＝各項目疊加合併。
 * 3. isSummaryBreakdownStale：舊版摘要、分類清單不符時須重新封存；
 *    無分類需求時不算過期；isSummaryUsable 只認 v2。
 * 4. separateKeysFromIndicator：由指標設定推出封存當時的分類清單。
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
  "/tmp/audit-item-stats-sealed-v2-test.ts",
  `export { buildReviewSummary, passRateFromCellsForBreakdown, unitPassRateFromCellsForBreakdown, unitPeriodPassRateFromCellsForBreakdown, personScoringRowsFromCells, unitScoringRowsFromCells, isSummaryBreakdownStale, isSummaryUsable, separateKeysFromIndicator, SUMMARY_SCHEMA_VERSION } from "${ROOT}/src/lib/reviewSummary";
export { auditItemStatsPerson, auditItemStatsUnit, separateOptsFromIndicator, personScoringBreakdownRows, unitScoringBreakdownRows } from "${ROOT}/src/lib/analysisRates";`,
);
await build({
  entryPoints: ["/tmp/audit-item-stats-sealed-v2-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/audit-item-stats-sealed-v2-test.cjs",
  logLevel: "silent",
});
const lib = createRequire("/tmp/audit-item-stats-sealed-v2-test.cjs")("/tmp/audit-item-stats-sealed-v2-test.cjs");

const Q1 = { id: "q1", itemText: "題一", optionSet: "yes-no", guidance: "", commonErrors: [], groupId: null, groupName: "", order: 0 };
function rec(unit, rate, type, item, reviewable = true) {
  return {
    indicatorId: "QI-001",
    taskId: "",
    unitId: unit,
    year: 2026,
    month: 10,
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
// 10 月：護理師 JP 100/100、家屬 JP 0、清潔人員 Hemovac 100、護理師 Hemovac 0、護理師 Hemovac（否）
const RECS = [
  rec("9A", 100, "護理師", "JP"),
  rec("9A", 100, "護理師", "JP"),
  rec("9A", 0, "家屬", "JP"),
  rec("9B", 100, "清潔人員", "Hemovac"),
  rec("9B", 0, "護理師", "Hemovac"),
  rec("9A", 100, "護理師", "Hemovac", false),
];
const KEYS = { reviewee: ["護理師", "家屬", "清潔人員"], auditItems: ["JP", "Hemovac"] };
const SUMMARY = lib.buildReviewSummary({
  indicatorId: "QI-001",
  scheduleCategory: "regular",
  schedulePeriod: "2026-10",
  start: { year: 2026, month: 10 },
  end: { year: 2026, month: 10 },
  records: RECS,
  questions: [Q1],
  threshold: 80,
  separateKeys: KEYS,
});
const CELLS = SUMMARY.cells;
const COLS = [{ months: [{ year: 2026, month: 10 }] }];

check("封存摘要為 schema v2，格子含受審者／審查項目拆分", () => {
  if (lib.SUMMARY_SCHEMA_VERSION !== 2) throw new Error("schema 應為 v2");
  if (SUMMARY.schemaVersion !== 2) throw new Error("建出摘要應為 v2");
  if (!eq(SUMMARY.separateKeys, KEYS)) throw new Error("separateKeys 應為封存當時清單");
  const cell9A = CELLS.find((c) => c.unitId === "9A");
  if (!cell9A) throw new Error("缺 9A 格");
  // 9A：護理師 total 2 pass 2、家屬 total 1 pass 0；JP total 3 pass 2；Hemovac total 0 pass 0、reviewed 1（否）
  if (!eq([cell9A.separate.reviewee["護理師"].total, cell9A.separate.reviewee["護理師"].pass], [2, 2]))
    throw new Error(`9A 護理師拆分實為 ${JSON.stringify(cell9A.separate.reviewee["護理師"])}`);
  if (!eq([cell9A.separate.reviewee["家屬"].total, cell9A.separate.reviewee["家屬"].pass], [1, 0]))
    throw new Error("9A 家屬拆分不符");
  if (!eq([cell9A.separate.auditItem["JP"].total, cell9A.separate.auditItem["JP"].pass], [3, 2]))
    throw new Error("9A JP 拆分不符");
  const hemo9A = cell9A.separate.auditItem["Hemovac"];
  if (!hemo9A || hemo9A.total !== 0 || hemo9A.reviewed !== 1)
    throw new Error(`9A Hemovac「否」應只計 reviewed，實為 ${JSON.stringify(hemo9A)}`);
});
check("格子重算審查項目統計與逐筆路徑一致；全部＝各項目疊加合併", () => {
  for (const item of ["all", "JP", "Hemovac"]) {
    const fromCells = lib.passRateFromCellsForBreakdown(CELLS, "auditItem", item);
    const fromRecs = lib.auditItemStatsPerson(RECS, 80, item);
    if (!eq([fromCells.pass, fromCells.total, fromCells.rate], [fromRecs.pass, fromRecs.total, fromRecs.rate]))
      throw new Error(`${item} 格子 ${fromCells.pass}/${fromCells.total}/${fromCells.rate} vs 逐筆 ${fromRecs.pass}/${fromRecs.total}/${fromRecs.rate}`);
  }
  const jp = lib.passRateFromCellsForBreakdown(CELLS, "auditItem", "JP");
  const he = lib.passRateFromCellsForBreakdown(CELLS, "auditItem", "Hemovac");
  const all = lib.passRateFromCellsForBreakdown(CELLS, "auditItem", "all");
  if (!eq([jp.pass, jp.total, jp.rate], [2, 3, 66.7])) throw new Error(`JP 實為 ${jp.pass}/${jp.total}/${jp.rate}`);
  if (!eq([he.pass, he.total, he.rate], [1, 2, 50])) throw new Error(`Hemovac 實為 ${he.pass}/${he.total}/${he.rate}`);
  if (all.total !== jp.total + he.total || all.pass !== jp.pass + he.pass)
    throw new Error("全部應為各項目疊加合併");
});
check("格子重算受審者分開計分列與逐筆路徑一致；審查項目不列計分列", () => {
  const separate = lib.separateOptsFromIndicator({
    includeNonNurseReviewee: true,
    nonNurseRevieweeOptions: ["家屬", "清潔人員"],
    revieweeSeparateScoring: true,
  });
  const rows = lib.personScoringRowsFromCells(CELLS, [Q1], separate);
  const raw = lib.personScoringBreakdownRows(RECS, [Q1], 80, separate);
  for (const row of raw) {
    const cellRow = rows.find((r) => r.key === row.key);
    if (!cellRow) throw new Error(`格子缺列 ${row.key}`);
    if (!eq([cellRow.yes, cellRow.valid, cellRow.rate], [row.yes, row.valid, row.rate]))
      throw new Error(`${row.key} 格子 ${cellRow.yes}/${cellRow.valid}/${cellRow.rate} vs 逐筆 ${row.yes}/${row.valid}/${row.rate}`);
  }
  if (rows.some((r) => r.key.startsWith("audititem-")))
    throw new Error("格子不應有審查項目計分列");
  const nurse = rows.find((r) => r.key === "reviewee-護理師");
  if (!eq([nurse.yes, nurse.valid, nurse.rate], [2, 3, 66.7]))
    throw new Error(`護理師列實為 ${nurse.yes}/${nurse.valid}/${nurse.rate}`);
});
check("格子重算單位口徑：審查項目統計與受審者分開計分列皆與逐筆一致", () => {
  const separate = lib.separateOptsFromIndicator({
    includeNonNurseReviewee: true,
    nonNurseRevieweeOptions: ["家屬", "清潔人員"],
    revieweeSeparateScoring: true,
  });
  for (const item of ["all", "JP", "Hemovac"]) {
    const fromCells = lib.unitPeriodPassRateFromCellsForBreakdown(CELLS, COLS, 80, "auditItem", item);
    const fromRecs = lib.auditItemStatsUnit(RECS, COLS, 80, item);
    if (!eq([fromCells.pass, fromCells.total, fromCells.rate], [fromRecs.pass, fromRecs.total, fromRecs.rate]))
      throw new Error(`單位 ${item} 格子 ${fromCells.pass}/${fromCells.total}/${fromCells.rate} vs 逐筆 ${fromRecs.pass}/${fromRecs.total}/${fromRecs.rate}`);
  }
  const rows = lib.unitScoringRowsFromCells(CELLS, [Q1], COLS, 80, separate);
  const raw = lib.unitScoringBreakdownRows(RECS, [Q1], COLS, 80, separate);
  for (const row of raw) {
    const cellRow = rows.find((r) => r.key === row.key);
    if (!cellRow) throw new Error(`單位格子缺列 ${row.key}`);
    if (!eq([cellRow.yes, cellRow.valid, cellRow.rate], [row.yes, row.valid, row.rate]))
      throw new Error(`單位 ${row.key} 格子與逐筆不符`);
  }
  const cleaner = rows.find((r) => r.key === "reviewee-清潔人員");
  if (!eq([cleaner.yes, cleaner.valid, cleaner.rate], [1, 1, 100]))
    throw new Error(`單位清潔人員列實為 ${cleaner.yes}/${cleaner.valid}/${cleaner.rate}`);
});
check("isSummaryBreakdownStale：舊版／分類變更須重新封存；無分類需求不算過期", () => {
  if (!lib.isSummaryBreakdownStale({ schemaVersion: 1 }, KEYS))
    throw new Error("v1 摘要應算分類過期");
  if (!lib.isSummaryBreakdownStale({ schemaVersion: 1, separateKeys: KEYS }, KEYS))
    throw new Error("schema 不是 v2 即算分類過期");
  if (lib.isSummaryBreakdownStale(SUMMARY, KEYS))
    throw new Error("同一清單的 v2 摘要不應算過期");
  if (!lib.isSummaryBreakdownStale(SUMMARY, { reviewee: [...KEYS.reviewee, "志工"], auditItems: KEYS.auditItems }))
    throw new Error("新增受審者類別後舊摘要應算過期");
  if (!lib.isSummaryBreakdownStale(SUMMARY, { reviewee: KEYS.reviewee, auditItems: [...KEYS.auditItems, "Pigtail"] }))
    throw new Error("新增審查項目後舊摘要應算過期");
  if (lib.isSummaryBreakdownStale(SUMMARY, { reviewee: [], auditItems: [] }))
    throw new Error("無分類需求時不應算過期");
  if (lib.isSummaryBreakdownStale({ schemaVersion: 1 }, { reviewee: [], auditItems: [] }))
    throw new Error("無分類需求時舊版摘要也不應算過期");
});
check("isSummaryUsable 只認 v2", () => {
  if (lib.isSummaryUsable({ schemaVersion: 1, noSnapshotCount: 0, thresholdUsed: 80 }, 80)) throw new Error("v1 摘要應不可用");
  if (!lib.isSummaryUsable(SUMMARY, 80)) throw new Error("v2 摘要應可用");
});
check("separateKeysFromIndicator：由指標設定推出分類清單", () => {
  const keys = lib.separateKeysFromIndicator({
    includeNonNurseReviewee: true,
    nonNurseRevieweeOptions: ["家屬", "清潔人員"],
    useAuditItem: true,
    auditItems: ["JP", "Hemovac"],
  });
  if (!eq(keys, KEYS)) throw new Error(`清單實為 ${JSON.stringify(keys)}`);
  const none = lib.separateKeysFromIndicator({ includeNonNurseReviewee: false, useAuditItem: false });
  if (!eq(none, { reviewee: [], auditItems: [] })) throw new Error("未開分類時清單應為空");
});

console.log(`\n${pass} passed`);
