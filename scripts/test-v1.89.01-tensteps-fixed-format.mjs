/**
 * 10 steps 固定格式斷言測試（2026-11-22 定案，本機、未改版號）：
 * 1. emptyTenSteps 預設 2 列空子指標＋2 列空閾值；網頁與範本直接保留
 *    4-1、4-2、5 的欄位；規則為「全有或全空」：整表全空可略過，
 *    有任何內容時除子指標 2 可以全空略過外，其餘都要有
 * 2. 子指標 2 全空整組略過；部分填寫缺欄報錯（缺一不可）
 * 3. 匯出審核表設定說明欄從範本帶回完整說明
 * 4. 審查題目選項寫出端用半形「/」，解析端全形、半形都認
 * 用 esbuild 打包後在 node 執行（被測函式皆零依賴／純函式）。
 */
import { build } from "esbuild";
import { writeFileSync } from "fs";
import { createRequire } from "module";

const ROOT = process.cwd();

const entry = `
import {
  emptyTenSteps,
  ensureTenStepsDefaultRows,
  hasTenStepsContent,
  normalizeTenSteps,
  stripEmptySubIndicatorPairs,
} from "${ROOT}/src/lib/indicators";
import {
  parseTenStepsSheet,
  tenStepsTemplateRows,
  buildIndicatorExportSheets,
  auditSettingsTemplateRows,
} from "${ROOT}/src/lib/import";
export {
  emptyTenSteps,
  ensureTenStepsDefaultRows,
  hasTenStepsContent,
  normalizeTenSteps,
  stripEmptySubIndicatorPairs,
  parseTenStepsSheet,
  tenStepsTemplateRows,
  buildIndicatorExportSheets,
  auditSettingsTemplateRows,
};
`;
writeFileSync("/tmp/fixed-format-test-entry.ts", entry);
await build({
  entryPoints: ["/tmp/fixed-format-test-entry.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/fixed-format-test-bundle.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const require2 = createRequire("/tmp/fixed-format-test-bundle.cjs");
const L = require2("/tmp/fixed-format-test-bundle.cjs");

let passed = 0;
let failed = 0;
function assert(name, cond) {
  if (cond) passed++;
  else {
    failed++;
    console.error("FAIL:", name);
  }
}
function eq(name, actual, expected) {
  assert(
    `${name}（預期 ${JSON.stringify(expected)}，實際 ${JSON.stringify(actual)}）`,
    actual === expected,
  );
}
const emptySub = () => ({ name: "", numerator: "", denominator: "" });
const audit = {
  questions: [],
  auditItems: [],
  questionGroups: [],
  useQuestionGroups: false,
  groupScoring: false,
  requireBedNo: false,
  useAuditItem: false,
  auditItemTitle: "",
  includeNonNurseReviewee: false,
  nonNurseRevieweeOptions: ["家屬", "清潔人員"],
  showReviewable: false,
};
const exportInput = (tenSteps) => ({
  groupName: "病房組",
  code: "QI-002",
  name: "引流管照護正確率",
  threshold: 90,
  owners: ["A12345"],
  tenSteps,
  audit,
});

// ---------- 1. emptyTenSteps 固定格式 ----------
{
  const t = L.emptyTenSteps();
  eq("預設子指標 2 列", t.step4.subIndicators.length, 2);
  eq("預設閾值 2 列", t.step5.thresholds.length, 2);
  eq(
    "預設子指標皆空",
    t.step4.subIndicators.every((s) => !s.name && !s.numerator && !s.denominator),
    true,
  );
  eq("預設空列不算內容", L.hasTenStepsContent(t), false);
  const filled = L.emptyTenSteps();
  filled.step1 = "病房組";
  eq("填步驟 1 算有內容", L.hasTenStepsContent(filled), true);
  const thOnly = L.emptyTenSteps();
  thOnly.step5.thresholds[0] = { name: "", value: 90 };
  eq("只填閾值算有內容", L.hasTenStepsContent(thOnly), true);
}

// ---------- 2. ensureTenStepsDefaultRows / strip ----------
{
  const zero = {
    step1: "",
    step2: "",
    step3: "",
    step4: { basis: "", subIndicators: [] },
    step5: { thresholds: [] },
    step6: { caseCount: "", auditors: "", auditDate: "", auditMethod: "" },
    step7: "",
    step8: "",
    step9: "",
    step10: "",
  };
  eq("0 組補齊到 2 組", L.ensureTenStepsDefaultRows(zero).step4.subIndicators.length, 2);
  const one = L.ensureTenStepsDefaultRows({
    ...zero,
    step4: { basis: "", subIndicators: [{ name: "甲", numerator: "a", denominator: "b" }] },
    step5: { thresholds: [{ name: "甲", value: 90 }] },
  });
  eq("1 組補齊到 2 組", one.step4.subIndicators.length, 2);
  eq("1 組原值保留", one.step4.subIndicators[0].name, "甲");
  eq("1 組閾值保留", one.step5.thresholds[0].value, 90);
  const three = L.ensureTenStepsDefaultRows({
    ...zero,
    step4: {
      basis: "",
      subIndicators: [
        { name: "甲", numerator: "a", denominator: "b" },
        { name: "乙", numerator: "a", denominator: "b" },
        { name: "丙", numerator: "a", denominator: "b" },
      ],
    },
    step5: {
      thresholds: [
        { name: "甲", value: 90 },
        { name: "乙", value: 85 },
        { name: "丙", value: 80 },
      ],
    },
  });
  eq("3 組不補也不刪", three.step4.subIndicators.length, 3);
  eq("3 組第 3 組保留", three.step4.subIndicators[2].name, "丙");
  // 空組先剔除再補齊：3 組中有 2 組全空，只留有效組再補到 2 組
  const withEmpty = L.ensureTenStepsDefaultRows({
    ...zero,
    step4: {
      basis: "",
      subIndicators: [emptySub(), emptySub(), { name: "丙", numerator: "a", denominator: "b" }],
    },
    step5: { thresholds: [{ name: "", value: NaN }, { name: "", value: NaN }, { name: "丙", value: 80 }] },
  });
  eq("空組剔除後補齊到 2 組", withEmpty.step4.subIndicators.length, 2);
  eq("空組剔除後有效組移到第 1 組", withEmpty.step4.subIndicators[0].name, "丙");
  const stripped = L.stripEmptySubIndicatorPairs({
    ...zero,
    step4: {
      basis: "",
      subIndicators: [
        { name: "甲", numerator: "a", denominator: "b" },
        emptySub(),
      ],
    },
    step5: { thresholds: [{ name: "甲", value: 90 }, { name: "", value: NaN }] },
  });
  eq("剔除全空組只留 1 組", stripped.step4.subIndicators.length, 1);
  eq("剔除後閾值對齊", stripped.step5.thresholds[0].value, 90);
}

// ---------- 3. normalizeTenSteps 剔除空組 ----------
{
  const n = L.normalizeTenSteps({
    step1: "",
    step2: "",
    step3: "",
    step4: { basis: "", subIndicators: [emptySub(), emptySub()] },
    step5: { thresholds: [] },
    step6: { caseCount: "", auditors: "", auditDate: "", auditMethod: "" },
    step7: "",
    step8: "",
    step9: "",
    step10: "",
  });
  eq("正規化空組剔除", n.step4.subIndicators.length, 0);
  const n1 = L.normalizeTenSteps({
    step4: { basis: "指引", subIndicators: [{ name: "甲", numerator: "a", denominator: "b" }] },
    step5: { thresholds: [{ name: "甲", value: 90 }] },
  });
  eq("正規化有效組保留", n1.step4.subIndicators.length, 1);
  eq("正規化閾值保留", n1.step5.thresholds[0].value, 90);
}

// ---------- 4. parse：子指標 2 全空略過、部分填寫報錯、全有或全空 ----------
{
  const filled = [
    ["步驟", "項目", "內容"],
    ["1", "負責單位", "病房組"],
    ["2", "照護範圍", "全院"],
    ["3", "照護面", "引流管照護正確性"],
    ["4", "標準依據", "照護指引"],
    ["4-1", "子指標 1 名稱", "照護正確率"],
    ["4-1", "子指標 1 分子", "正確件數"],
    ["4-1", "子指標 1 分母", "總件數"],
    ["4-2", "子指標 2 名稱", ""],
    ["4-2", "子指標 2 分子", ""],
    ["4-2", "子指標 2 分母", ""],
    ["5", "閾值 1（主閾值，對應子指標 1）", "90"],
    ["5", "閾值 2（各細項閾值，對應子指標 2）", ""],
    ["6", "個案數", "每月抽查 30 件"],
    ["6", "審核人員", "品管組審查員"],
    ["6", "審核日期", "每月 10 日前完成"],
    ["6", "審核方式", "現場查核"],
    ["7", "評值", "每月彙整"],
    ["8", "採取行動", "未達標提改善"],
    ["9", "評估活動之有效性", "次月複查"],
    ["10", "溝通", "品管會議報告"],
  ];
  const r = L.parseTenStepsSheet(filled);
  eq("子指標 2 全空略過無錯誤", r.errors.length, 0);
  eq("子指標 2 全空只留 1 組", r.tenSteps.step4.subIndicators.length, 1);

  // 只填子指標 1、其餘步驟留白：依「全有或全空」規則要報缺少其他步驟
  const onlySub1 = L.parseTenStepsSheet([
    ["步驟", "項目", "內容"],
    ["4-1", "子指標 1 名稱", "照護正確率"],
    ["4-1", "子指標 1 分子", "正確件數"],
    ["4-1", "子指標 1 分母", "總件數"],
    ["5", "閾值 1（主閾值，對應子指標 1）", "90"],
  ]);
  assert("只填子指標 1、缺其他步驟報錯", onlySub1.errors.some((e) => e.includes("10 steps 缺少")));

  const partial = L.parseTenStepsSheet([
    ["步驟", "項目", "內容"],
    ["1", "負責單位", "病房組"],
    ["2", "照護範圍", "全院"],
    ["3", "照護面", "引流管照護正確性"],
    ["4", "標準依據", "照護指引"],
    ["4-1", "子指標 1 名稱", "照護正確率"],
    ["4-1", "子指標 1 分子", "正確件數"],
    ["4-1", "子指標 1 分母", "總件數"],
    ["5", "閾值 1（主閾值，對應子指標 1）", "90"],
    ["4-2", "子指標 2 名稱", "記錄正確率"],
    ["4-2", "子指標 2 分子", ""],
    ["4-2", "子指標 2 分母", ""],
    ["6", "個案數", "每月抽查 30 件"],
    ["6", "審核人員", "品管組審查員"],
    ["6", "審核日期", "每月 10 日前完成"],
    ["6", "審核方式", "現場查核"],
    ["7", "評值", "每月彙整"],
    ["8", "採取行動", "未達標提改善"],
    ["9", "評估活動之有效性", "次月複查"],
    ["10", "溝通", "品管會議報告"],
  ]);
  assert("子指標 2 只填名稱報錯", partial.errors.some((e) => e.includes("子指標 2")));
}

// ---------- 5. 範本 4-1／4-2／閾值為空白內建列 ----------
{
  const rows = L.tenStepsTemplateRows();
  eq(
    "範本 4-1／4-2 內容留白",
    rows.filter((r) => /^4-[12]$/.test(r[0])).every((r) => r[2] === ""),
    true,
  );
  eq(
    "範本閾值列內容留白",
    rows.filter((r) => r[0] === "5").every((r) => r[2] === ""),
    true,
  );
  eq(
    "範本仍保留 4-1／4-2／5 的列",
    rows.filter((r) => r[0] === "4-1" || r[0] === "4-2" || r[0] === "5").length,
    8,
  );
}

// ---------- 6. 匯出：設定說明欄、至少 4-1／閾值 1 空列 ----------
{
  const sheets = L.buildIndicatorExportSheets(exportInput(L.emptyTenSteps()));
  const settings = sheets.find((s) => s.name === "審核表設定");
  eq(
    "匯出設定說明欄皆有內容",
    settings.rows.slice(1).every((r) => (r[2] ?? "").trim() !== ""),
    true,
  );
  eq(
    "匯出設定說明與範本一致",
    settings.rows[1][2],
    L.auditSettingsTemplateRows()[1][2],
  );
  const steps = sheets.find((s) => s.name === "10 steps").rows;
  eq(
    "0 組匯出仍有 4-1 空列",
    steps.some((r) => r[0] === "4-1" && r[1] === "子指標 1 名稱" && r[2] === ""),
    true,
  );
  eq(
    "0 組匯出仍有閾值 1 空列",
    steps.some((r) => r[0] === "5" && r[1] === "閾值 1（主閾值，對應子指標 1）" && r[2] === ""),
    true,
  );
  // 0 組匯出再解析回來：整表有其他步驟範例內容嗎？匯出只有空列＋空字串，
  // 10 steps 有內容（步驟標題列以外皆空字串時 hasContent 為 false）
  const back = L.parseTenStepsSheet(steps);
  eq("0 組匯出回解析無錯誤", back.errors.length, 0);
  eq("0 組匯出回解析無內容", back.hasContent, false);
}

console.log(`fixed-format: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
