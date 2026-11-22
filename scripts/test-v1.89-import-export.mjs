/**
 * 審核表匯入／批次 4 表／匯出 zip（2026-11-22 定案）斷言測試：
 * - 選項文字寫出端用半形「正確/不正確」，解析端全形、半形都認；OPTION_SET_LABELS 改用正確文字
 * - 非護理師預設只剩家屬／清潔人員；舊文件讀取時「其他」被清掉
 * - 審核表設定解析（5 開關＋審查項目＋非護理師類別）；「其他」報錯
 * - 單一審查題目解析（未分組留白、常見錯誤以；分隔）
 * - 10 steps 解析（4-1／4-2 子指標名稱／分子／分母＋步驟 5 獨立閾值列，缺一不可；整表留白略過）
 * - 匯入檔名核對：只核對組別與編號，指標名稱不擋；指標名稱可含底線
 * - 匯出 4 表建表＋檔名「組別_編號_指標名稱」；匯出再解析回來一致（round-trip）
 * - ZIP 打包：STORE 格式、檔名與 CRC 正確
 * 用 esbuild 打包後在 node 執行（被測函式皆零依賴／純函式）。
 */
import { build } from "esbuild";
import { writeFileSync } from "fs";
import { createRequire } from "module";

const ROOT = process.cwd();

const entry = `
import {
  DEFAULT_NON_NURSE_REVIEWEE_OPTIONS,
  OPTION_SET_LABELS,
  emptyAuditFormValue,
  normalizeAuditFormValue,
} from "${ROOT}/src/lib/indicators";
import {
  parseOptionSetLabel,
  optionSetToCorrectLabel,
  parseAuditSheet,
  auditTemplateRows,
  singleAuditQuestionsTemplateRows,
  COMMON_ERRORS_HEADER,
  parseAuditSettingsSheet,
  parseSingleAuditQuestionsSheet,
  parseTenStepsSheet,
  parseImportFileName,
  validateImportFileName,
  indicatorExportFileName,
  buildIndicatorExportSheets,
  batchIndicatorTemplateSheets,
  singleAuditTemplateSheets,
} from "${ROOT}/src/lib/import";
import { buildZip, crc32 } from "${ROOT}/src/lib/zipFile";
export {
  DEFAULT_NON_NURSE_REVIEWEE_OPTIONS,
  OPTION_SET_LABELS,
  emptyAuditFormValue,
  normalizeAuditFormValue,
  parseOptionSetLabel,
  optionSetToCorrectLabel,
  parseAuditSheet,
  auditTemplateRows,
  singleAuditQuestionsTemplateRows,
  COMMON_ERRORS_HEADER,
  parseAuditSettingsSheet,
  parseSingleAuditQuestionsSheet,
  parseTenStepsSheet,
  parseImportFileName,
  validateImportFileName,
  indicatorExportFileName,
  buildIndicatorExportSheets,
  batchIndicatorTemplateSheets,
  singleAuditTemplateSheets,
  buildZip,
  crc32,
};
`;
writeFileSync("/tmp/import-export-test-entry.ts", entry);
await build({
  entryPoints: ["/tmp/import-export-test-entry.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/import-export-test-bundle.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const require2 = createRequire("/tmp/import-export-test-bundle.cjs");
const L = require2("/tmp/import-export-test-bundle.cjs");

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

// ---------- 1. 選項文字 ----------
{
  eq("正確／不正確（全形）→yes-no", L.parseOptionSetLabel("正確／不正確"), "yes-no");
  eq("正確/不正確（半形）→yes-no", L.parseOptionSetLabel("正確/不正確"), "yes-no");
  eq(
    "正確／不正確／不適用（全形）→yes-no-na",
    L.parseOptionSetLabel("正確／不正確／不適用"),
    "yes-no-na",
  );
  eq(
    "正確/不正確/不適用（半形）→yes-no-na",
    L.parseOptionSetLabel("正確/不正確/不適用"),
    "yes-no-na",
  );
  eq("是/否仍認", L.parseOptionSetLabel("是/否"), "yes-no");
  eq("是/否/不適用仍認", L.parseOptionSetLabel("是/否/不適用"), "yes-no-na");
  eq("無效選項→null", L.parseOptionSetLabel("正確"), null);
  eq("標籤 yes-no（半形）", L.OPTION_SET_LABELS["yes-no"], "正確/不正確");
  eq("標籤 yes-no-na（半形）", L.OPTION_SET_LABELS["yes-no-na"], "正確/不正確/不適用");
  eq("匯出標籤 yes-no（半形）", L.optionSetToCorrectLabel("yes-no"), "正確/不正確");
  eq(
    "匯出標籤 yes-no-na（半形）",
    L.optionSetToCorrectLabel("yes-no-na"),
    "正確/不正確/不適用",
  );
}

// ---------- 2. 非護理師預設（移除「其他」） ----------
{
  eq(
    "預設類別",
    JSON.stringify(L.DEFAULT_NON_NURSE_REVIEWEE_OPTIONS),
    JSON.stringify(["家屬", "清潔人員"]),
  );
  const v = L.normalizeAuditFormValue({
    auditFormVersion: 2,
    includeNonNurseReviewee: true,
    nonNurseRevieweeOptions: ["家屬", "其他", "志工"],
  });
  eq(
    "舊值「其他」被清掉",
    JSON.stringify(v.nonNurseRevieweeOptions),
    JSON.stringify(["家屬", "志工"]),
  );
  eq("空值預設不含其他", JSON.stringify(L.emptyAuditFormValue().nonNurseRevieweeOptions), JSON.stringify(["家屬", "清潔人員"]));
}

// ---------- 3. 審核表設定解析 ----------
{
  const rows = [
    ["項目", "值", "說明"],
    ["題目分組（開關）", "是", ""],
    ["分組計分（開關）", "是", ""],
    ["需要病人床號（開關）", "否", ""],
    ["受審者包含護理師以外的人員（開關）", "是", ""],
    ["顯示是否可進行審查（開關）", "是", ""],
    ["審查項目（開關）", "是", ""],
    ["審查項目題目名稱", "引流管種類", ""],
    ["審查項目選項（以；分隔）", "JP；Pigtail；Hemovac", ""],
    ["非護理師受審者類別（以；分隔）", "家屬；清潔人員", ""],
  ];
  const r = L.parseAuditSettingsSheet(rows);
  eq("設定無錯誤", r.errors.length, 0);
  eq("設定分組開", r.value.useQuestionGroups, true);
  eq("設定分組計分開", r.value.groupScoring, true);
  eq("設定床號關", r.value.requireBedNo, false);
  eq("設定審查項目題目", r.value.auditItemTitle, "引流管種類");
  eq("設定審查項目選項數", r.value.auditItems.length, 3);
  eq("設定非護理師類別數", r.value.nonNurseRevieweeOptions.length, 2);
  const bad = L.parseAuditSettingsSheet([
    ["項目", "值", "說明"],
    ["題目分組（開關）", "否", ""],
    ["分組計分（開關）", "是", ""],
    ["非護理師受審者類別（以；分隔）", "家屬；其他", ""],
  ]);
  assert("分組計分未開分組報錯", bad.errors.some((e) => e.includes("分組計分")));
  assert("類別含其他報錯", bad.errors.some((e) => e.includes("其他")));
  const badSwitch = L.parseAuditSettingsSheet([
    ["項目", "值", "說明"],
    ["題目分組（開關）", "開啟", ""],
  ]);
  assert("開關非是／否報錯", badSwitch.errors.length > 0);
}

// ---------- 4. 單一審查題目解析 ----------
{
  const rows = [
    ["分組", "題目", "選項", "審查指引", "常見錯誤"],
    ["置放前評估", "確認固定位置正確", "正確／不正確／不適用", "查核固定方式", "膠帶鬆脫；管路扭曲"],
    ["", "護理紀錄與照護內容一致", "正確／不正確", "查核紀錄", ""],
    ["日常照護", "保持通暢", "是/否", "", ""],
  ];
  const r = L.parseSingleAuditQuestionsSheet(rows);
  eq("題目無錯誤", r.errors.length, 0);
  eq("題目數", r.data.length, 3);
  eq("未分組留白", r.data[1].groupName, "");
  eq("常見錯誤拆分", r.data[0].commonErrors.length, 2);
  eq("舊是／否仍認", L.parseOptionSetLabel(r.data[2].optionSetRaw), "yes-no");
  const bad = L.parseSingleAuditQuestionsSheet([
    ["分組", "題目", "選項", "審查指引", "常見錯誤"],
    ["", "題目未填選項", "好／不好", "", ""],
  ]);
  assert("無效選項報錯", bad.errors.length > 0);
  const paren = L.parseSingleAuditQuestionsSheet([
    ["分組", "題目", "選項", "審查指引", "常見錯誤（以；分隔，可留白）"],
    ["", "欄頭帶括號仍認得", "正確／不正確", "", "甲；乙"],
  ]);
  eq("欄頭括號題目數", paren.data.length, 1);
  eq("欄頭括號常見錯誤數", paren.data[0].commonErrors.length, 2);
}

// ---------- 4b. 常見錯誤欄標題「常見錯誤（以；分隔，可留白）」 ----------
{
  eq("新標題常數", L.COMMON_ERRORS_HEADER, "常見錯誤（以；分隔，可留白）");
  eq("舊審核表範本標題", L.auditTemplateRows()[0][6], "常見錯誤（以；分隔，可留白）");
  eq(
    "舊審核表範本例常見錯誤 2 項",
    L.auditTemplateRows()[1][6].split("；").length,
    2,
  );
  const tpl = L.singleAuditQuestionsTemplateRows();
  eq("單一範本標題", tpl[0][4], "常見錯誤（以；分隔，可留白）");
  eq("單一範本 2 道題", tpl.length, 3);
  const parsedTpl = L.parseSingleAuditQuestionsSheet(tpl);
  eq("單一範本解析題數", parsedTpl.data.length, 2);
  eq("單一範本第 1 題常見錯誤 2 項", parsedTpl.data[0].commonErrors.length, 2);
  eq("單一範本第 2 題常見錯誤可留白", parsedTpl.data[1].commonErrors.length, 0);
  const oldHeader = L.parseSingleAuditQuestionsSheet([
    ["分組", "題目", "選項", "審查指引", "常見錯誤"],
    ["", "舊標題仍認得", "正確/不正確", "", "甲；乙"],
  ]);
  eq("舊標題「常見錯誤」仍認得", oldHeader.data.length, 1);
  eq("舊標題常見錯誤 2 項", oldHeader.data[0].commonErrors.length, 2);
  const legacy = L.parseAuditSheet([
    ["組別", "指標編號", "分組", "題目", "選項", "審查指引", "常見錯誤（以；分隔，可留白）"],
    ["病房組", "QI-001", "執行前", "接觸病人前執行手部衛生", "正確/不正確", "查核", "甲；乙"],
  ]);
  eq("舊版匯入新標題無標題錯誤", legacy.headerErrors.length, 0);
  eq("舊版匯入新標題常見錯誤 2 項", legacy.data[0].commonErrors.length, 2);
}

// ---------- 5. 10 steps 解析 ----------
{
  const rows = [
    ["步驟", "項目", "內容"],
    ["1", "負責單位", "病房組"],
    ["2", "照護範圍", "全院"],
    ["3", "照護面", "引流管照護正確性"],
    ["4", "標準依據", "照護指引"],
    ["4-1", "子指標 1 名稱", "引流管照護正確率"],
    ["4-1", "子指標 1 分子", "正確件數"],
    ["4-1", "子指標 1 分母", "總件數"],
    ["4-2", "子指標 2 名稱", "引流液記錄正確率"],
    ["4-2", "子指標 2 分子", "正確件數"],
    ["4-2", "子指標 2 分母", "總件數"],
    ["5", "閾值 1（主閾值，對應子指標 1）", "90"],
    ["5", "閾值 2（各細項閾值，對應子指標 2）", "85"],
    ["6", "個案數", "每月抽查 30 件"],
    ["6", "審核人員", "品管組審查員"],
    ["6", "審核日期", "每月 10 日前完成"],
    ["6", "審核方式", "現場查核"],
    ["7", "評值", "每月彙整"],
    ["8", "採取行動", "未達標提改善"],
    ["9", "評估活動之有效性", "次月複查"],
    ["10", "溝通", "品管會議報告"],
  ];
  const r = L.parseTenStepsSheet(rows);
  eq("10 steps 無錯誤", r.errors.length, 0);
  eq("10 steps 有內容", r.hasContent, true);
  eq("子指標數", r.tenSteps.step4.subIndicators.length, 2);
  eq("閾值 1", r.tenSteps.step5.thresholds[0].value, 90);
  eq("閾值 2", r.tenSteps.step5.thresholds[1].value, 85);
  eq("閾值名稱對子指標", r.tenSteps.step5.thresholds[1].name, "引流液記錄正確率");
  const blank = L.parseTenStepsSheet([["步驟", "項目", "內容"]]);
  eq("整表留白略過", blank.hasContent, false);
  eq("整表留白無錯誤", blank.errors.length, 0);
  // 整表留白回傳 emptyTenSteps：固定格式的 2 列空子指標＋2 列空閾值，
  // 但實質內容為空（有效子指標 0 個）
  eq("整表留白內建空列數", blank.tenSteps.step4.subIndicators.length, 2);
  eq(
    "整表留白有效子指標 0 個",
    blank.tenSteps.step4.subIndicators.filter(
      (sub) => sub.name || sub.numerator || sub.denominator,
    ).length,
    0,
  );
  // 子指標 2 全空整組略過：只填子指標 1，子指標 2 列留白不報錯
  // （其餘 10 steps 項目皆填滿，才符合「全有或全空」規則）
  const skip2 = L.parseTenStepsSheet([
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
  ]);
  eq("子指標 2 全空略過無錯誤", skip2.errors.length, 0);
  eq("子指標 2 全空只留子指標 1", skip2.tenSteps.step4.subIndicators.length, 1);
  // 只填子指標 1、其餘步驟留白：依「全有或全空」規則要報缺少其他步驟
  const onlySub1 = L.parseTenStepsSheet([
    ["步驟", "項目", "內容"],
    ["4-1", "子指標 1 名稱", "照護正確率"],
    ["4-1", "子指標 1 分子", "正確件數"],
    ["4-1", "子指標 1 分母", "總件數"],
    ["5", "閾值 1（主閾值，對應子指標 1）", "90"],
  ]);
  assert("只填子指標 1、缺其他步驟報錯", onlySub1.errors.some((e) => e.includes("10 steps 缺少")));
  // 只填步驟 1 等其他內容、沒有子指標 1，要報錯
  const onlyStep1 = L.parseTenStepsSheet([
    ["步驟", "項目", "內容"],
    ["1", "負責單位", "病房組"],
  ]);
  assert("只有其他步驟內容、無子指標 1 報錯", onlyStep1.errors.some((e) => e.includes("子指標 1")));
  const missing = L.parseTenStepsSheet([
    ["步驟", "項目", "內容"],
    ["4-1", "子指標 1 名稱", "照護正確率"],
    ["4-1", "子指標 1 分子", "正確件數"],
  ]);
  assert("子指標缺分母／閾值報錯", missing.errors.some((e) => e.includes("子指標 1")));
}

// ---------- 6. 匯入檔名核對 ----------
{
  const parsed = L.parseImportFileName("病房組_QI-002_引流管照護正確率.xlsx");
  eq("檔名組別", parsed.group, "病房組");
  eq("檔名編號", parsed.code, "QI-002");
  eq("檔名指標名稱", parsed.name, "引流管照護正確率");
  eq("檔名相符無錯誤", L.validateImportFileName("病房組_QI-002_引流管照護正確率.xlsx", "病房組", "QI-002").length, 0);
  const groupErr = L.validateImportFileName("加護組_QI-002_引流管照護正確率.xlsx", "病房組", "QI-002");
  assert("組別不符擋下", groupErr.some((e) => e.includes("組別")));
  const codeErr = L.validateImportFileName("病房組_QI-001_引流管照護正確率.xlsx", "病房組", "QI-002");
  assert("編號不符擋下", codeErr.some((e) => e.includes("編號")));
  const nameDiff = L.validateImportFileName("病房組_QI-002_手部衛生遵從率.xlsx", "病房組", "QI-002");
  eq("名稱不同不擋", nameDiff.length, 0);
  const bothErr = L.validateImportFileName("加護組_QI-001_引流管照護正確率.xlsx", "病房組", "QI-002");
  eq("兩項都錯列兩項", bothErr.length, 2);
  const underName = L.parseImportFileName("病房組_QI-002_引流管_照護正確率.xlsx");
  eq("指標名稱可含底線", underName.name, "引流管_照護正確率");
  eq("底線名稱檔名核對通過", L.validateImportFileName("病房組_QI-002_引流管_照護正確率.xlsx", "病房組", "QI-002").length, 0);
  assert("檔名格式不對擋下", L.validateImportFileName("QI-002.xlsx", "病房組", "QI-002").length > 0);
  eq(
    "匯出檔名",
    L.indicatorExportFileName("病房組", "QI-002", "引流管照護正確率"),
    "病房組_QI-002_引流管照護正確率",
  );
}

// ---------- 7. 匯出 4 表＋round-trip ----------
{
  const audit = {
    questions: [
      { id: "q1", itemText: "確認固定位置正確", optionSet: "yes-no-na", guidance: "查核固定", commonErrors: ["膠帶鬆脫"], groupId: "g1", groupName: "置放前評估", order: 0 },
      { id: "q2", itemText: "護理紀錄一致", optionSet: "yes-no", guidance: "", commonErrors: [], groupId: null, groupName: "", order: 1 },
    ],
    auditItems: ["JP", "Pigtail"],
    questionGroups: [{ id: "g1", name: "置放前評估", order: 0 }],
    useQuestionGroups: true,
    groupScoring: true,
    requireBedNo: true,
    useAuditItem: true,
    auditItemTitle: "引流管種類",
    includeNonNurseReviewee: true,
    nonNurseRevieweeOptions: ["家屬", "清潔人員"],
    showReviewable: true,
  };
  const tenSteps = {
    step1: "病房組",
    step2: "全院",
    step3: "引流管照護正確性",
    step4: {
      basis: "照護指引",
      subIndicators: [{ name: "照護正確率", numerator: "正確件數", denominator: "總件數" }],
    },
    step5: { thresholds: [{ name: "照護正確率", value: 90 }] },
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
    audit,
  });
  eq("匯出 4 表", sheets.length, 4);
  eq("匯出表名", sheets.map((s) => s.name).join("、"), "基本資料、10 steps、審核表設定、審查題目");
  eq("基本資料編號", sheets[0].rows[1][1], "QI-002");
  eq("基本資料閾值", sheets[0].rows[1][3], "90");
  eq("匯出未分組留白", sheets[3].rows[2][0], "");
  eq("匯出選項正確文字（半形）", sheets[3].rows[1][2], "正確/不正確/不適用");
  eq("匯出常見錯誤標題", sheets[3].rows[0][4], "常見錯誤（以；分隔，可留白）");
  // 匯出設定表說明欄不再是空字串（從範本帶回）
  eq(
    "匯出設定說明欄有內容",
    sheets[2].rows.slice(1).every((r) => (r[2] ?? "").trim() !== ""),
    true,
  );
  // 匯出 10 steps：只有 1 個子指標時仍保留 4-2 與閾值 2 空列
  const stepRowsExport = sheets[1].rows;
  eq(
    "匯出保留 4-2 空列",
    stepRowsExport.some((r) => r[0] === "4-2" && r[1] === "子指標 2 名稱" && r[2] === ""),
    true,
  );
  eq(
    "匯出保留閾值 2 空列",
    stepRowsExport.some((r) => r[0] === "5" && r[1] === "閾值 2（各細項閾值，對應子指標 2）" && r[2] === ""),
    true,
  );
  // round-trip：匯出的設定與題目再解析回來
  const settingsBack = L.parseAuditSettingsSheet(sheets[2].rows);
  eq("回解析設定無錯誤", settingsBack.errors.length, 0);
  eq("回解析審查項目題目", settingsBack.value.auditItemTitle, "引流管種類");
  const questionsBack = L.parseSingleAuditQuestionsSheet(sheets[3].rows);
  eq("回解析題目數", questionsBack.data.length, 2);
  eq("回解析題目選項", L.parseOptionSetLabel(questionsBack.data[0].optionSetRaw), "yes-no-na");
  const stepsBack = L.parseTenStepsSheet(sheets[1].rows);
  eq("回解析子指標數", stepsBack.tenSteps.step4.subIndicators.length, 1);
  eq("回解析子指標閾值", stepsBack.tenSteps.step5.thresholds[0].value, 90);
  eq("批次範本 4 表", L.batchIndicatorTemplateSheets().length, 4);
  eq("單一範本 3 表", L.singleAuditTemplateSheets().length, 3);
}

// ---------- 8. ZIP 打包 ----------
{
  const a = new TextEncoder().encode("hello");
  const b = new TextEncoder().encode("world!");
  const zip = L.buildZip([
    { name: "病房組_QI-002_引流管照護正確率.xlsx", data: a },
    { name: "病房組_QI-003_手部衛生遵從率.xlsx", data: b },
  ]);
  eq("zip 開頭 PK", zip[0], 0x50);
  eq("zip 開頭 K", zip[1], 0x4b);
  const text = new TextDecoder().decode(zip);
  assert("zip 含檔名 1", text.includes("病房組_QI-002_引流管照護正確率.xlsx"));
  assert("zip 含檔名 2", text.includes("病房組_QI-003_手部衛生遵從率.xlsx"));
  assert("zip 含內容 hello", text.includes("hello"));
  eq("crc32 hello", L.crc32(a), 0x3610a686);
  const empty = L.buildZip([]);
  eq("空 zip 只有 EOCD", empty.length, 22);
}

console.log(`import-export: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
