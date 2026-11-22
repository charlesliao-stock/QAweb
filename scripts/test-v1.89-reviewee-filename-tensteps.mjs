/**
 * 2026-11-22 三項改動斷言測試（本機、未改版號）：
 * 1. 移除「需要受審人員資料」：受審人員一律必填，舊值不再讀取
 * 2. 檔名核對改比組別＋編號（指標名稱不擋）；指標名稱可含底線
 * 3. 10 steps 閾值改回步驟 5 獨立列（閾值 N 對應子指標 N）
 * 用 esbuild 打包後在 node 執行（被測函式皆零依賴／純函式）。
 */
import { build } from "esbuild";
import { writeFileSync } from "fs";
import { createRequire } from "module";

const ROOT = process.cwd();

const entry = `
import {
  emptyAuditFormValue,
  normalizeAuditFormValue,
} from "${ROOT}/src/lib/indicators";
import {
  parseImportFileName,
  validateImportFileName,
  parseTenStepsSheet,
  tenStepsTemplateRows,
  buildIndicatorExportSheets,
} from "${ROOT}/src/lib/import";
export {
  emptyAuditFormValue,
  normalizeAuditFormValue,
  parseImportFileName,
  validateImportFileName,
  parseTenStepsSheet,
  tenStepsTemplateRows,
  buildIndicatorExportSheets,
};
`;
writeFileSync("/tmp/fix3-test-entry.ts", entry);
await build({
  entryPoints: ["/tmp/fix3-test-entry.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/fix3-test-bundle.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const require2 = createRequire("/tmp/fix3-test-bundle.cjs");
const L = require2("/tmp/fix3-test-bundle.cjs");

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

// ---------- 1. 移除 requireReviewee ----------
{
  const v = L.emptyAuditFormValue();
  eq("預設值無 requireReviewee 欄位", "requireReviewee" in v, false);
  const oldDoc = {
    auditFormVersion: 2,
    requireReviewee: true,
    requireBedNo: true,
    questions: [],
    questionGroups: [],
  };
  const nv = L.normalizeAuditFormValue(oldDoc);
  eq("舊值 requireReviewee 不再讀取", "requireReviewee" in nv, false);
  eq("舊值床號仍讀取", nv.requireBedNo, true);
}

// ---------- 2. 檔名核對：組別＋編號 ----------
{
  const ok = L.validateImportFileName("病房組_QI-002_引流管照護正確率.xlsx", "病房組", "QI-002");
  eq("組別編號相符無錯誤", ok.length, 0);
  const gErr = L.validateImportFileName("加護組_QI-002_引流管照護正確率.xlsx", "病房組", "QI-002");
  assert("組別不符擋下", gErr.some((e) => e.includes("組別")));
  const cErr = L.validateImportFileName("病房組_QI-001_引流管照護正確率.xlsx", "病房組", "QI-002");
  assert("編號不符擋下", cErr.some((e) => e.includes("編號")));
  const nDiff = L.validateImportFileName("病房組_QI-002_手部衛生遵從率.xlsx", "病房組", "QI-002");
  eq("指標名稱不同不擋", nDiff.length, 0);
  const both = L.validateImportFileName("加護組_QI-001_手部衛生遵從率.xlsx", "病房組", "QI-002");
  eq("組別編號都錯列兩項", both.length, 2);
  const parsed = L.parseImportFileName("病房組_QI-002_引流管_照護正確率.xlsx");
  eq("底線名稱組別", parsed.group, "病房組");
  eq("底線名稱編號", parsed.code, "QI-002");
  eq("底線名稱完整保留", parsed.name, "引流管_照護正確率");
  eq(
    "底線名稱核對通過",
    L.validateImportFileName("病房組_QI-002_引流管_照護正確率.xlsx", "病房組", "QI-002").length,
    0,
  );
  assert("檔名缺段擋下", L.validateImportFileName("QI-002.xlsx", "病房組", "QI-002").length > 0);
}

// ---------- 3. 10 steps：步驟 5 獨立閾值列 ----------
{
  const rows = L.tenStepsTemplateRows();
  eq("樣板無 4-N 閾值列", rows.filter((r) => /^4-\d+$/.test(r[0]) && r[1].includes("閾值")).length, 0);
  // 固定格式：樣板 4-1、4-2、閾值 1、閾值 2 為空白內建列（不是範例值）
  eq(
    "樣板 4-1 內容留白",
    rows.filter((r) => r[0] === "4-1").every((r) => r[2] === ""),
    true,
  );
  eq(
    "樣板 4-2 內容留白",
    rows.filter((r) => r[0] === "4-2").every((r) => r[2] === ""),
    true,
  );
  eq(
    "樣板閾值列內容留白",
    rows.filter((r) => r[0] === "5").every((r) => r[2] === ""),
    true,
  );
  // 樣板原樣匯入：其他步驟有範例內容、子指標全空，要報錯（至少要有 4-1＋閾值 1）
  const rBlank = L.parseTenStepsSheet(rows);
  assert("樣板原樣匯入要求填 4-1", rBlank.errors.some((e) => e.includes("子指標 1")));
  // 填入 4-1、4-2、閾值 1、閾值 2 後解析通過
  const filled = rows.map((r) => [...r]);
  const fill = (step, itemPart, value) => {
    const row = filled.find((r) => r[0] === step && r[1].includes(itemPart));
    if (row) row[2] = value;
  };
  fill("4-1", "名稱", "引流管照護正確率");
  fill("4-1", "分子", "引流管照護正確件數");
  fill("4-1", "分母", "引流管照護總件數");
  fill("4-2", "名稱", "引流管引流液記錄正確率");
  fill("4-2", "分子", "引流管引流液記錄正確件數");
  fill("4-2", "分母", "引流管照護總件數");
  fill("5", "閾值 1", "90");
  fill("5", "閾值 2", "90");
  const r = L.parseTenStepsSheet(filled);
  eq("填入後解析無錯誤", r.errors.length, 0);
  eq("樣板子指標數", r.tenSteps.step4.subIndicators.length, 2);
  eq("樣板閾值 1", r.tenSteps.step5.thresholds[0].value, 90);
  eq("樣板閾值 2", r.tenSteps.step5.thresholds[1].value, 90);
  eq("樣板閾值名稱對子指標 2", r.tenSteps.step5.thresholds[1].name, "引流管引流液記錄正確率");

  // 子指標 3 以此類推（仍須有子指標 1＋閾值 1；其餘步驟皆填滿）
  const three = L.parseTenStepsSheet([
    ["步驟", "項目", "內容"],
    ["1", "負責單位", "病房組"],
    ["2", "照護範圍", "全院"],
    ["3", "照護面", "引流管照護正確性"],
    ["4", "標準依據", "照護指引"],
    ["4-1", "子指標 1 名稱", "第一項"],
    ["4-1", "子指標 1 分子", "分子"],
    ["4-1", "子指標 1 分母", "分母"],
    ["5", "閾值 1（主閾值，對應子指標 1）", "90"],
    ["4-3", "子指標 3 名稱", "第三項"],
    ["4-3", "子指標 3 分子", "分子"],
    ["4-3", "子指標 3 分母", "分母"],
    ["5", "閾值 3（各細項閾值，對應子指標 3）", "80"],
    ["6", "個案數", "每月抽查 30 件"],
    ["6", "審核人員", "品管組審查員"],
    ["6", "審核日期", "每月 10 日前完成"],
    ["6", "審核方式", "現場查核"],
    ["7", "評值", "每月彙整"],
    ["8", "採取行動", "未達標提改善"],
    ["9", "評估活動之有效性", "次月複查"],
    ["10", "溝通", "品管會議報告"],
  ]);
  eq("子指標 3 解析無錯誤", three.errors.length, 0);
  eq("子指標 3 閾值", three.tenSteps.step5.thresholds[1].value, 80);
  // 只有子指標 3、沒有子指標 1，要報錯
  const only3 = L.parseTenStepsSheet([
    ["步驟", "項目", "內容"],
    ["4-3", "子指標 3 名稱", "第三項"],
    ["4-3", "子指標 3 分子", "分子"],
    ["4-3", "子指標 3 分母", "分母"],
    ["5", "閾值 3（各細項閾值，對應子指標 3）", "80"],
  ]);
  assert("只有子指標 3、無子指標 1 報錯", only3.errors.some((e) => e.includes("子指標 1")));

  // 缺步驟 5 閾值＝子指標缺閾值
  const noTh = L.parseTenStepsSheet([
    ["步驟", "項目", "內容"],
    ["4-1", "子指標 1 名稱", "照護正確率"],
    ["4-1", "子指標 1 分子", "正確件數"],
    ["4-1", "子指標 1 分母", "總件數"],
    ["5", "閾值 1（主閾值，對應子指標 1）", "90"],
    ["4-2", "子指標 2 名稱", "記錄正確率"],
    ["4-2", "子指標 2 分子", "正確件數"],
    ["4-2", "子指標 2 分母", "總件數"],
  ]);
  assert("子指標 2 缺閾值報錯", noTh.errors.some((e) => e.includes("子指標 2") && e.includes("閾值")));

  // 步驟 5 閾值無對應子指標
  const orphan = L.parseTenStepsSheet([
    ["步驟", "項目", "內容"],
    ["4-1", "子指標 1 名稱", "照護正確率"],
    ["4-1", "子指標 1 分子", "正確件數"],
    ["4-1", "子指標 1 分母", "總件數"],
    ["5", "閾值 1（主閾值，對應子指標 1）", "90"],
    ["5", "閾值 2（各細項閾值，對應子指標 2）", "85"],
  ]);
  assert("孤兒閾值報錯", orphan.errors.some((e) => e.includes("閾值 2") && e.includes("沒有對應")));

  // 步驟 5 項目寫錯不再是「無法辨識」以外的錯誤形式：應明確指出應為閾值 N
  const bad5 = L.parseTenStepsSheet([
    ["步驟", "項目", "內容"],
    ["5", "主閾值", "90"],
  ]);
  assert("步驟 5 項目不明報錯", bad5.errors.some((e) => e.includes("步驟 5")));

  // 移除相容性：4-N 閾值列要報錯，不再接受
  const legacy = L.parseTenStepsSheet([
    ["步驟", "項目", "內容"],
    ["4-1", "子指標 1 名稱", "照護正確率"],
    ["4-1", "子指標 1 分子", "正確件數"],
    ["4-1", "子指標 1 分母", "總件數"],
    ["4-1", "子指標 1 閾值", "88"],
  ]);
  assert(
    "舊格式 4-N 閾值報錯",
    legacy.errors.some((e) => e.includes("4-1") && e.includes("閾值")),
  );
  eq("舊格式 4-N 閾值不寫入", legacy.tenSteps.step5.thresholds.length, 0);

  // 匯出寫步驟 5 列、round-trip 回來一致（10 steps 全項皆填，符合全有規則）
  const tenSteps = {
    step1: "病房組",
    step2: "全院",
    step3: "引流管照護正確性",
    step4: {
      basis: "照護指引",
      subIndicators: [
        { name: "照護正確率", numerator: "正確件數", denominator: "總件數" },
        { name: "記錄正確率", numerator: "正確件數", denominator: "總件數" },
      ],
    },
    step5: {
      thresholds: [
        { name: "照護正確率", value: 90 },
        { name: "記錄正確率", value: 85 },
      ],
    },
    step6: { caseCount: "每月抽查 30 件", auditors: "品管組審查員", auditDate: "每月 10 日前完成", auditMethod: "現場查核" },
    step7: "每月彙整",
    step8: "未達標提改善",
    step9: "次月複查",
    step10: "品管會議報告",
  };
  const sheets = L.buildIndicatorExportSheets({
    groupName: "病房組",
    code: "QI-002",
    name: "引流管照護正確率",
    threshold: 90,
    owners: ["A12345"],
    tenSteps,
    audit: {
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
    },
  });
  const stepRows = sheets[1].rows;
  eq("匯出無 4-N 閾值列", stepRows.filter((r) => /^4-\d+$/.test(r[0]) && r[1].includes("閾值")).length, 0);
  eq(
    "匯出有步驟 5 閾值 1",
    stepRows.some((r) => r[0] === "5" && r[1] === "閾值 1（主閾值，對應子指標 1）" && r[2] === "90"),
    true,
  );
  eq(
    "匯出有步驟 5 閾值 2",
    stepRows.some((r) => r[0] === "5" && r[1] === "閾值 2（各細項閾值，對應子指標 2）" && r[2] === "85"),
    true,
  );
  const back = L.parseTenStepsSheet(stepRows);
  eq("匯出回解析無錯誤", back.errors.length, 0);
  eq("回解析閾值 2", back.tenSteps.step5.thresholds[1].value, 85);
}

console.log(`fix3: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
