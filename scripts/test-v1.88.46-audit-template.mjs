/**
 * 新審核表模板（2026-11-22）斷言測試：
 * - 5 個開關全部預設關；舊模板文件讀取時重置（開關全關、連資料一起清掉）
 * - 新模板文件（auditFormVersion: 2）照存的值走
 * - 「否／無病人使用」算已審查件數、不計入分組或總分；全部皆否顯示「不列計」
 * - 分組與總分同時各自計分、達閾值（兩者並存）
 * - 題目上下移動只在組內
 * 用 esbuild 打包後在 node 執行（被測函式皆零依賴／純函式）。
 */
import { build } from "esbuild";
import { writeFileSync } from "fs";
import { createRequire } from "module";

const ROOT = process.cwd();

const entry = `
import {
  AUDIT_FORM_VERSION,
  DEFAULT_NON_NURSE_REVIEWEE_OPTIONS,
  emptyAuditFormValue,
  normalizeAuditFormValue,
  resetAuditFormValue,
  moveQuestionInList,
  emptyAuditQuestion,
} from "${ROOT}/src/lib/indicators";
import {
  formatPassRate,
  passRateOf,
  unitPassRate,
  unitPeriodPassRate,
  personScoringBreakdownRows,
  unitScoringBreakdownRows,
  sectionPassRateOf,
} from "${ROOT}/src/lib/analysisRates";
import {
  reviewedPersonTypeLabel,
  computeOptionSetScore,
} from "${ROOT}/src/lib/reviewRecords";
import {
  buildReviewSummary,
  passRateFromCells,
  unitPassRateFromCells,
} from "${ROOT}/src/lib/reviewSummary";
export {
  AUDIT_FORM_VERSION,
  DEFAULT_NON_NURSE_REVIEWEE_OPTIONS,
  emptyAuditFormValue,
  normalizeAuditFormValue,
  resetAuditFormValue,
  moveQuestionInList,
  emptyAuditQuestion,
  formatPassRate,
  passRateOf,
  unitPassRate,
  unitPeriodPassRate,
  personScoringBreakdownRows,
  unitScoringBreakdownRows,
  sectionPassRateOf,
  reviewedPersonTypeLabel,
  computeOptionSetScore,
  buildReviewSummary,
  passRateFromCells,
  unitPassRateFromCells,
};
`;
writeFileSync("/tmp/audit-template-test-entry.ts", entry);
await build({
  entryPoints: ["/tmp/audit-template-test-entry.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/audit-template-test-bundle.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const require2 = createRequire("/tmp/audit-template-test-bundle.cjs");
const L = require2("/tmp/audit-template-test-bundle.cjs");

let passed = 0;
let failed = 0;
function assert(name, cond) {
  if (cond) {
    passed++;
  } else {
    failed++;
    console.error("FAIL:", name);
  }
}
function eq(name, actual, expected) {
  assert(`${name}（預期 ${JSON.stringify(expected)}，實際 ${JSON.stringify(actual)}）`, actual === expected);
}

// ---------- 1. 預設值：5 個開關全部關 ----------
{
  const v = L.emptyAuditFormValue();
  eq("預設 useQuestionGroups 關", v.useQuestionGroups, false);
  eq("預設 groupScoring 關", v.groupScoring, false);
  eq("預設 requireBedNo 關", v.requireBedNo, false);
  eq("預設 requireReviewee 關", v.requireReviewee, false);
  eq("預設 useAuditItem 關", v.useAuditItem, false);
  eq("預設 includeNonNurseReviewee 關", v.includeNonNurseReviewee, false);
  eq("預設 showReviewable 關", v.showReviewable, false);
  eq(
    "預設非護理師選項",
    JSON.stringify(v.nonNurseRevieweeOptions),
    JSON.stringify(["家屬", "清潔人員", "其他"]),
  );
}

// ---------- 2. 舊模板文件：讀取即重置（連資料一起清掉） ----------
{
  const oldDoc = {
    useQuestionGroups: true,
    groupScoring: true,
    requireBedNo: true,
    requireReviewee: true,
    auditItems: ["JP", "Pigtail"],
    useAuditItem: true,
    auditItemTitle: "引流管種類",
    includeNonNurseReviewee: true,
    nonNurseRevieweeOptions: ["家屬", "志工"],
    showReviewable: true,
    questionGroups: [{ id: "g1", name: "照護", order: 0 }],
    questions: [
      { id: "q1", itemText: "題一", optionSet: "yes-no", guidance: "", commonErrors: [], groupId: "g1", groupName: "照護", order: 0 },
      { id: "q2", itemText: "題二", optionSet: "yes-no-na", guidance: "", commonErrors: [], groupId: null, groupName: "", order: 1 },
    ],
  };
  const v = L.normalizeAuditFormValue(oldDoc);
  eq("舊文件重置：分組關", v.useQuestionGroups, false);
  eq("舊文件重置：分組計分關", v.groupScoring, false);
  eq("舊文件重置：床號關", v.requireBedNo, false);
  eq("舊文件重置：受審人員關", v.requireReviewee, false);
  eq("舊文件重置：審查項目關", v.useAuditItem, false);
  eq("舊文件重置：非護理師關", v.includeNonNurseReviewee, false);
  eq("舊文件重置：是否可進行審查關", v.showReviewable, false);
  eq("舊文件重置：分組清掉", v.questionGroups.length, 0);
  eq("舊文件重置：審查項目清單清掉", v.auditItems.length, 0);
  eq("舊文件重置：審查項目題目名稱清掉", v.auditItemTitle, "");
  eq("舊文件重置：題目回未分組", v.questions[0].groupId, null);
  eq("舊文件重置：題目文字保留", v.questions[0].itemText, "題一");
  eq("舊文件重置：非護理師選項回預設", JSON.stringify(v.nonNurseRevieweeOptions), JSON.stringify(["家屬", "清潔人員", "其他"]));
}

// ---------- 3. 新模板文件：照存的值走 ----------
{
  const newDoc = {
    auditFormVersion: 2,
    useQuestionGroups: true,
    groupScoring: true,
    requireBedNo: false,
    requireReviewee: true,
    auditItems: ["JP", "Pigtail"],
    useAuditItem: true,
    auditItemTitle: "引流管種類",
    includeNonNurseReviewee: true,
    nonNurseRevieweeOptions: ["家屬", "清潔人員", "其他"],
    showReviewable: true,
    questionGroups: [{ id: "g1", name: "照護", order: 0 }],
    questions: [
      { id: "q1", itemText: "題一", optionSet: "yes-no", guidance: "", commonErrors: [], groupId: "g1", groupName: "照護", order: 0 },
    ],
  };
  const v = L.normalizeAuditFormValue(newDoc);
  eq("新文件保留分組", v.useQuestionGroups, true);
  eq("新文件保留分組計分", v.groupScoring, true);
  eq("新文件保留審查項目清單", v.auditItems.length, 2);
  eq("新文件保留審查項目題目名稱", v.auditItemTitle, "引流管種類");
  eq("新文件保留題目分組歸屬", v.questions[0].groupId, "g1");
  eq("模板版本常數", L.AUDIT_FORM_VERSION, 2);
}

// ---------- 4. 計分：否不計入分母；全部皆否＝不列計 ----------
function rec(rate, unit, reviewable) {
  return {
    indicatorId: "QI-001",
    unitId: unit,
    year: 2026,
    month: 11,
    rate,
    answers: [],
    personEmpNo: "A1",
    personName: "測試",
    reviewable,
  };
}
{
  const mixed = [
    rec(100, "U1", true),
    rec(100, "U1", true),
    rec(50, "U1", true),
    rec(null, "U1", false),
    rec(null, "U2", false),
  ];
  const pr = L.passRateOf(mixed, 90);
  eq("混合：計分分母排除否", pr.total, 3);
  eq("混合：達標人次", pr.pass, 2);
  eq("混合：正確率", pr.rate, 66.7);
  eq("混合：不是不列計", pr.notCounted, undefined);
  eq("混合顯示", L.formatPassRate(pr, true), "66.7% (2/3)");

  const allNo = [rec(null, "U1", false), rec(null, "U1", false)];
  const prNo = L.passRateOf(allNo, 90);
  eq("全否：分母 0", prNo.total, 0);
  eq("全否：rate null", prNo.rate, null);
  eq("全否：notCounted", prNo.notCounted, true);
  eq("全否顯示不列計", L.formatPassRate(prNo, true), "不列計");

  const empty = L.passRateOf([], 90);
  eq("無紀錄：不是不列計", empty.notCounted, undefined);
  eq("無紀錄顯示 —", L.formatPassRate(empty, true), "—");

  // 舊紀錄（無 reviewable 欄位）視為可審
  const legacy = [rec(100, "U1", undefined), rec(50, "U1", undefined)];
  eq("舊紀錄照常計分", L.passRateOf(legacy, 90).total, 2);

  // 單位模式：全否單位不計入分母
  const units = [rec(100, "U1", true), rec(null, "U2", false)];
  const upr = L.unitPassRate(units, 90);
  eq("單位模式：全否單位不計分母", upr.total, 1);
  eq("單位模式：達標單位", upr.pass, 1);
  const uprNo = L.unitPassRate(allNo, 90);
  eq("單位模式全否：不列計", uprNo.notCounted, true);
  eq("單位模式全否顯示", L.formatPassRate(uprNo, true), "不列計");

  // 區間彙總
  const cols = [{ months: [{ year: 2026, month: 11 }] }];
  eq("區間全否不列計", L.unitPeriodPassRate(allNo, cols, 90).notCounted, true);
  eq("區間混合分母", L.unitPeriodPassRate(mixed, cols, 90).total, 1);
}

// ---------- 5. 分組與總分同時各自計分 ----------
{
  const qs = [
    { id: "q1", itemText: "題一", optionSet: "yes-no", guidance: "", commonErrors: [], groupId: "g1", groupName: "照護", order: 0 },
    { id: "q2", itemText: "題二", optionSet: "yes-no", guidance: "", commonErrors: [], groupId: "g1", groupName: "照護", order: 1 },
    { id: "q3", itemText: "題三", optionSet: "yes-no", guidance: "", commonErrors: [], groupId: "g2", groupName: "紀錄", order: 2 },
  ];
  const ans = (qid, label) => ({ questionId: qid, itemText: "", optionLabel: label, score: label === "是" ? 1 : 0, excluded: false });
  const r1 = { indicatorId: "QI-001", unitId: "U1", year: 2026, month: 11, rate: 100, answers: [ans("q1", "是"), ans("q2", "是"), ans("q3", "是")], personEmpNo: "A1", personName: "甲", reviewable: true };
  const r2 = { indicatorId: "QI-001", unitId: "U1", year: 2026, month: 11, rate: 33.3, answers: [ans("q1", "否"), ans("q2", "否"), ans("q3", "是")], personEmpNo: "A2", personName: "乙", reviewable: true };
  const rNo = { indicatorId: "QI-001", unitId: "U1", year: 2026, month: 11, rate: null, answers: [], personEmpNo: "A3", personName: "丙", reviewable: false };
  const rows = L.personScoringBreakdownRows([r1, r2, rNo], qs, 90);
  const total = rows.find((r) => r.isTotal);
  const g1 = rows.find((r) => r.key === "group-g1");
  const g2 = rows.find((r) => r.key === "group-g2");
  eq("總分列存在", Boolean(total), true);
  eq("總分列分母排除否", total.valid, 2);
  eq("總分列達標 1 人", total.yes, 1);
  eq("分組列存在", Boolean(g1), true);
  eq("分組 g1 達標 1 人", g1.yes, 1);
  eq("分組 g1 分母 2 人", g1.valid, 2);
  eq("分組 g2 達標 2 人", g2.yes, 2);
  const rowsNo = L.personScoringBreakdownRows([rNo], qs, 90);
  eq("全否：總分列不列計", rowsNo.find((r) => r.isTotal).notCounted, true);

  const cols = [{ months: [{ year: 2026, month: 11 }] }];
  const urows = L.unitScoringBreakdownRows([r1, r2, rNo], qs, cols, 90);
  eq("單位模式總分列存在", Boolean(urows.find((r) => r.isTotal)), true);
  eq("單位模式分組列存在", urows.some((r) => r.key === "group-g1"), true);
  eq("單位模式全否總分列不列計", L.unitScoringBreakdownRows([rNo], qs, cols, 90).find((r) => r.isTotal).notCounted, true);

  // 下探分組口徑
  eq("分組下探分母排除否", L.sectionPassRateOf([r1, r2, rNo], ["q1", "q2"], "group", 90).total, 2);
  eq("分組下探全否不列計", L.sectionPassRateOf([rNo], ["q1", "q2"], "group", 90).notCounted, true);
}

// ---------- 6. 題目上下移動只在組內 ----------
{
  const qs = [
    { id: "q1", itemText: "一", optionSet: "yes-no", guidance: "", commonErrors: [], groupId: "g1", groupName: "A", order: 0 },
    { id: "q2", itemText: "二", optionSet: "yes-no", guidance: "", commonErrors: [], groupId: "g1", groupName: "A", order: 1 },
    { id: "q3", itemText: "三", optionSet: "yes-no", guidance: "", commonErrors: [], groupId: "g2", groupName: "B", order: 2 },
  ];
  const moved = L.moveQuestionInList(qs, "q1", 1);
  eq("組內下移換位", moved[0].id, "q2");
  eq("組內下移不跨組", moved[2].id, "q3");
  const top = L.moveQuestionInList(qs, "q2", -1);
  eq("組內上移換位", top[0].id, "q2");
  const edge = L.moveQuestionInList(qs, "q3", 1);
  eq("單題分組移到底不動", edge[2].id, "q3");
}

// ---------- 7. 摘要：否算件數、不計分 ----------
{
  const qs = [
    { id: "q1", itemText: "題一", optionSet: "yes-no", guidance: "", commonErrors: [], groupId: null, groupName: "", order: 0 },
  ];
  const ans = (label) => ({ questionId: "q1", itemText: "題一", optionLabel: label, score: label === "是" ? 1 : 0, excluded: false });
  const r1 = { indicatorId: "QI-001", unitId: "U1", year: 2026, month: 11, rate: 100, answers: [ans("是")], personEmpNo: "A1", personName: "甲", reviewable: true };
  const rNo = { indicatorId: "QI-001", unitId: "U1", year: 2026, month: 11, rate: null, answers: [], personEmpNo: "A2", personName: "乙", reviewable: false };
  const s = L.buildReviewSummary({
    indicatorId: "QI-001",
    scheduleCategory: "month",
    schedulePeriod: "2026-11",
    start: { year: 2026, month: 11 },
    end: { year: 2026, month: 11 },
    records: [r1, rNo],
    questions: qs,
    threshold: 90,
  });
  eq("摘要格數", s.cells.length, 1);
  eq("摘要格：已審查件數含否", s.cells[0].reviewedTotal, 2);
  eq("摘要格：可計分件數排除否", s.cells[0].total, 1);
  eq("摘要格：達標 1", s.cells[0].pass, 1);
  eq("摘要格人次率分母 1", L.passRateFromCells(s.cells).total, 1);
  const sNo = L.buildReviewSummary({
    indicatorId: "QI-001",
    scheduleCategory: "month",
    schedulePeriod: "2026-11",
    start: { year: 2026, month: 11 },
    end: { year: 2026, month: 11 },
    records: [rNo],
    questions: qs,
    threshold: 90,
  });
  eq("摘要全否：格子仍有件數", sNo.cells[0].reviewedTotal, 1);
  eq("摘要全否：可計分 0", sNo.cells[0].total, 0);
  eq("摘要全否：不列計", L.passRateFromCells(sNo.cells).notCounted, true);
  eq("摘要單位模式全否不列計", L.unitPassRateFromCells(sNo.cells, 90).notCounted, true);
}

// ---------- 8. 受審者類別顯示＋舊計分不變 ----------
{
  eq("其他有手動輸入顯示輸入值", L.reviewedPersonTypeLabel("其他", "志工"), "志工");
  eq("家屬顯示家屬", L.reviewedPersonTypeLabel("家屬", ""), "家屬");
  eq("缺值顯示空", L.reviewedPersonTypeLabel(undefined, undefined), "");
  const sc = L.computeOptionSetScore([
    { score: 1, excluded: false },
    { score: 0, excluded: false },
    { score: 0, excluded: true },
  ]);
  eq("舊計分：總分 1", sc.totalScore, 1);
  eq("舊計分：滿分 2", sc.maxScore, 2);
  eq("舊計分：正確率 50", sc.rate, 50);
}

console.log(`audit-template: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
