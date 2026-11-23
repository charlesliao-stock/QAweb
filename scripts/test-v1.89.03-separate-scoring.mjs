/**
 * 分開計分斷言測試（2026-11-22，函式驗證，無需 emulator）：
 * 1. 受審者「分開計分」開關：掛在非護理師開關下，預設開；審查項目
 *    不分開計分（2026-11-23 移除 auditItemSeparateScoring，舊檔該列忽略），
 *    只分開統計。受審者開關經審核表設定工作表匯入／匯出往返一致。
 * 2. 結果分析分開計分列：人次／單位兩種口徑，總列＋各組列並存，各組
 *    各自判達閾值；兩開關都開時各自獨立、不交叉。
 * 3. 結果匯入範本：受審者類別欄只在開非護理師時加、審核項目欄在其後；
 *    開關開時該欄必填且須在清單內；匯入寫入 reviewedPersonType；
 *    去重身分鍵納入受審者類別（空值時與舊版相同）。
 * 4. 匯入頁下拉為空：範圍內有未啟用且審核表題目為空的指標時，提示
 *    明確寫「審核表未建立完成」。
 * 5. recordDocToAnalysis 帶過 reviewedPersonType／auditItem；舊紀錄
 *    缺值視為護理師。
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
  "/tmp/separate-scoring-test.ts",
  `export { parseAuditSettingsSheet, auditSettingsTemplateRows, buildIndicatorExportSheets, parseResultSheet, validateResultSheet, resultTemplateRows, importIdentityDocId, importIndicatorEmptyHint } from "${ROOT}/src/lib/import";
export { personScoringBreakdownRows, unitScoringBreakdownRows, separateOptsFromIndicator, isSeparateScoringRowKey, revieweeGroupOf, auditItemStatsOptsFromIndicator, auditItemStatsPerson, auditItemStatsUnit, auditItemFilterOptions, auditItemMatches } from "${ROOT}/src/lib/analysisRates";
export { recordDocToAnalysis } from "${ROOT}/src/lib/summaryStore";
export { normalizeAuditFormValue, emptyAuditFormValue } from "${ROOT}/src/lib/indicators";`,
);
await build({
  entryPoints: ["/tmp/separate-scoring-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/separate-scoring-test.cjs",
  logLevel: "silent",
  // summaryStore 經 db 帶入 dual/bootstrap，頂層讀 import.meta.env；
  // Node CJS 沒有 import.meta.env，以空物件代入（測試不走雙寫）。
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/separate-scoring-test.cjs")("/tmp/separate-scoring-test.cjs");

// --- 1. 審核表設定：分開計分開關解析與預設 ---
check("審核表設定：受審者分開計分開關明確值可解析；舊版審查項目分開計分列忽略不報錯", () => {
  const { errors, value } = lib.parseAuditSettingsSheet([
    ["項目", "值", "說明"],
    ["題目分組（開關）", "否", ""],
    ["受審者包含護理師以外的人員（開關）", "是", ""],
    ["非護理師受審者類別（以；分隔）", "家屬；清潔人員", ""],
    ["受審者分開計分（開關）", "否", ""],
    ["審查項目（開關）", "是", ""],
    ["審查項目題目名稱", "引流管種類", ""],
    ["審查項目選項（以；分隔）", "JP；Hemovac", ""],
    ["審查項目分開計分（開關）", "是", ""],
  ]);
  if (errors.length > 0) throw new Error(`解析報錯：${errors.join("；")}`);
  if (value.revieweeSeparateScoring !== false)
    throw new Error("受審者分開計分應為否");
  if ("auditItemSeparateScoring" in value)
    throw new Error("審查項目分開計分開關已移除，解析後不應有此欄位");
});
check("審核表設定：未填時受審者分開計分預設開；審查項目無分開計分開關", () => {
  const { errors, value } = lib.parseAuditSettingsSheet([
    ["項目", "值", "說明"],
    ["受審者包含護理師以外的人員（開關）", "是", ""],
    ["非護理師受審者類別（以；分隔）", "家屬；清潔人員", ""],
    ["審查項目（開關）", "是", ""],
    ["審查項目題目名稱", "引流管種類", ""],
    ["審查項目選項（以；分隔）", "JP；Hemovac", ""],
  ]);
  if (errors.length > 0) throw new Error(`解析報錯：${errors.join("；")}`);
  if (value.revieweeSeparateScoring !== true)
    throw new Error("受審者分開計分預設應為開");
  if ("auditItemSeparateScoring" in value)
    throw new Error("審查項目分開計分開關已移除");
});
check("審核表設定範本含受審者分開計分列、不含審查項目分開計分列；匯出→解析往返一致", () => {
  const rows = lib.auditSettingsTemplateRows();
  if (!rows.some((r) => r[0] === "受審者分開計分（開關）")) throw new Error("範本缺受審者分開計分（開關）");
  if (rows.some((r) => r[0] === "審查項目分開計分（開關）")) throw new Error("範本不應再有審查項目分開計分（開關）");
  const sheets = lib.buildIndicatorExportSheets({
    groupName: "品管組",
    code: "QI-001",
    name: "測試指標",
    threshold: 80,
    owners: [],
    tenSteps: {
      step1: "", step2: "", step3: "",
      step4: { basis: "", subIndicators: [] },
      step5: { thresholds: [] },
      step6: { caseCount: "", auditors: "", auditDate: "", auditMethod: "" },
      step7: "", step8: "", step9: "", step10: "",
    },
    audit: {
      ...lib.emptyAuditFormValue(),
      includeNonNurseReviewee: true,
      nonNurseRevieweeOptions: ["家屬", "清潔人員"],
      revieweeSeparateScoring: false,
      useAuditItem: true,
      auditItemTitle: "引流管種類",
      auditItems: ["JP", "Hemovac"],
      questions: [],
      questionGroups: [],
    },
  });
  const settingsSheet = sheets.find((s) => s.name.includes("設定"));
  if (!settingsSheet) throw new Error("匯出缺審核表設定表");
  const { errors, value } = lib.parseAuditSettingsSheet(settingsSheet.rows);
  if (errors.length > 0) throw new Error(`匯出設定表解析報錯：${errors.join("；")}`);
  if (value.revieweeSeparateScoring !== false)
    throw new Error("匯出後受審者分開計分應為否");
  if ("auditItemSeparateScoring" in value)
    throw new Error("匯出後不應有審查項目分開計分欄位");
});
check("normalizeAuditFormValue：舊資料缺分開計分欄位時補預設；審查項目開關已移除", () => {
  const v = lib.normalizeAuditFormValue({});
  if (v.revieweeSeparateScoring !== true)
    throw new Error("舊資料受審者分開計分應補開");
  if ("auditItemSeparateScoring" in v)
    throw new Error("審查項目分開計分開關已移除");
  const withOld = lib.normalizeAuditFormValue({ auditItemSeparateScoring: true });
  if ("auditItemSeparateScoring" in withOld)
    throw new Error("舊資料的審查項目分開計分開關應被清掉");
  const off = lib.normalizeAuditFormValue({ auditFormVersion: 2, revieweeSeparateScoring: false });
  if (off.revieweeSeparateScoring !== false)
    throw new Error("明確關閉的受審者分開計分不應被補回開");
  // 舊模板文件（無 auditFormVersion: 2）走重置：分開計分回到預設開。
  const legacy = lib.normalizeAuditFormValue({ revieweeSeparateScoring: false });
  if (legacy.revieweeSeparateScoring !== true)
    throw new Error("舊模板重置後受審者分開計分應回預設開");
});

// --- 2. 結果分析分開計分列 ---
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
const PERSON_RECS = [
  rec("9A", 100, "護理師", "JP"),
  rec("9A", 0, "護理師", "JP"),
  rec("9A", 100, "家屬", "JP"),
  rec("9B", 0, "清潔人員", "Hemovac"),
  rec("9B", 0, "護理師", "Hemovac"),
];
const SEP_OPTS = {
  revieweeSeparate: true,
  revieweeOptions: ["家屬", "清潔人員"],
};
const AUDIT_ITEM_OPTS = lib.auditItemStatsOptsFromIndicator({
  useAuditItem: true,
  auditItemTitle: "引流管種類",
  auditItems: ["JP", "Hemovac"],
});
function rowByKey(rows, key) {
  const row = rows.find((r) => r.key === key);
  if (!row) throw new Error(`缺列 ${key}（現有：${rows.map((r) => r.key).join("、")}）`);
  return row;
}
check("人次口徑：總列＋受審者各組並存，各組各自判達閾值；審查項目不列計分列", () => {
  const rows = lib.personScoringBreakdownRows(PERSON_RECS, [Q1], 80, SEP_OPTS);
  const total = rowByKey(rows, "indicator-total");
  if (!eq([total.yes, total.valid, total.rate], [2, 5, 40]))
    throw new Error(`總列實為 ${total.yes}/${total.valid}/${total.rate}`);
  const nurse = rowByKey(rows, "reviewee-護理師");
  if (!eq([nurse.yes, nurse.valid, nurse.rate], [1, 3, 33.3]))
    throw new Error(`護理師組實為 ${nurse.yes}/${nurse.valid}/${nurse.rate}`);
  const family = rowByKey(rows, "reviewee-家屬");
  if (!eq([family.yes, family.valid, family.rate], [1, 1, 100]))
    throw new Error(`家屬組實為 ${family.yes}/${family.valid}/${family.rate}`);
  const cleaner = rowByKey(rows, "reviewee-清潔人員");
  if (!eq([cleaner.yes, cleaner.valid, cleaner.rate], [0, 1, 0]))
    throw new Error(`清潔人員組實為 ${cleaner.yes}/${cleaner.valid}/${cleaner.rate}`);
  if (rows.some((r) => r.key.startsWith("audititem-")))
    throw new Error("審查項目不分開計分，不應出現審查項目計分列");
});
check("審查項目分開統計：人次口徑各項目只算統計（全部／JP／Hemovac）", () => {
  const all = lib.auditItemStatsPerson(PERSON_RECS, 80, "all");
  if (!eq([all.pass, all.total, all.rate], [2, 5, 40]))
    throw new Error(`全部實為 ${all.pass}/${all.total}/${all.rate}`);
  const jp = lib.auditItemStatsPerson(PERSON_RECS, 80, "JP");
  if (!eq([jp.pass, jp.total, jp.rate], [2, 3, 66.7]))
    throw new Error(`JP 實為 ${jp.pass}/${jp.total}/${jp.rate}`);
  const hemo = lib.auditItemStatsPerson(PERSON_RECS, 80, "Hemovac");
  if (!eq([hemo.pass, hemo.total, hemo.rate], [0, 2, 0]))
    throw new Error(`Hemovac 實為 ${hemo.pass}/${hemo.total}/${hemo.rate}`);
  // 全部＝各項目疊加合併：人次與達標人次皆為各項目之和。
  if (all.total !== jp.total + hemo.total || all.pass !== jp.pass + hemo.pass)
    throw new Error("全部應為各項目疊加合併");
  const opts = lib.auditItemFilterOptions(PERSON_RECS, AUDIT_ITEM_OPTS);
  if (!eq(opts.map((o) => o.value), ["all", "JP", "Hemovac"]))
    throw new Error(`切換選項實為 ${opts.map((o) => o.value).join("、")}`);
  if (!lib.auditItemMatches("JP", PERSON_RECS[0]) || lib.auditItemMatches("JP", PERSON_RECS[3]))
    throw new Error("auditItemMatches 判斷錯誤");
});
check("人次口徑：未開分開計分時不出現分開計分列", () => {
  const rows = lib.personScoringBreakdownRows(PERSON_RECS, [Q1], 80, undefined);
  if (rows.some((r) => lib.isSeparateScoringRowKey(r.key)))
    throw new Error("未開分開計分不應出現分開計分列");
});
check("人次口徑：全部「否／無病人使用」的組回不列計", () => {
  const rows = lib.personScoringBreakdownRows(
    [rec("9A", 0, "清潔人員", "JP", false)],
    [Q1],
    80,
    SEP_OPTS,
  );
  const cleaner = rowByKey(rows, "reviewee-清潔人員");
  if (cleaner.notCounted !== true || cleaner.rate !== null)
    throw new Error(`全否組應不列計，實為 rate=${cleaner.rate}`);
});
check("單位口徑：分開計分列以達標單位期間數計", () => {
  const cols = [{ months: [{ year: 2026, month: 10 }] }];
  const rows = lib.unitScoringBreakdownRows(PERSON_RECS, [Q1], cols, 80, SEP_OPTS);
  const nurse = rowByKey(rows, "reviewee-護理師");
  // 護理師在 9A：1/2＝50 未達 80；在 9B：0/1＝0 未達 → 0/2
  if (!eq([nurse.yes, nurse.valid, nurse.rate], [0, 2, 0]))
    throw new Error(`單位口徑護理師組實為 ${nurse.yes}/${nurse.valid}/${nurse.rate}`);
  const family = rowByKey(rows, "reviewee-家屬");
  if (!eq([family.yes, family.valid, family.rate], [1, 1, 100]))
    throw new Error(`單位口徑家屬組實為 ${family.yes}/${family.valid}/${family.rate}`);
});
check("separateOptsFromIndicator：受審者缺值預設開；審查項目不經此路徑", () => {
  const opts = lib.separateOptsFromIndicator({
    includeNonNurseReviewee: true,
    nonNurseRevieweeOptions: ["家屬"],
    useAuditItem: true,
    auditItems: ["JP"],
  });
  if (!opts || opts.revieweeSeparate !== true || "auditItemSeparate" in opts)
    throw new Error(`選項實為 ${JSON.stringify(opts)}`);
  const none = lib.separateOptsFromIndicator({
    includeNonNurseReviewee: false,
    useAuditItem: false,
  });
  if (none !== undefined) throw new Error("受審者分開計分關時應回 undefined");
  const stats = lib.auditItemStatsOptsFromIndicator({ useAuditItem: true, auditItemTitle: "引流管種類", auditItems: ["JP"] });
  if (!stats || !eq(stats.items, ["JP"]) || stats.title !== "引流管種類")
    throw new Error(`審查項目統計選項實為 ${JSON.stringify(stats)}`);
  if (lib.auditItemStatsOptsFromIndicator({ useAuditItem: false }) !== undefined)
    throw new Error("未開審查項目時統計選項應為 undefined");
});
check("審查項目分開統計：單位口徑各項目只算統計", () => {
  const cols = [{ months: [{ year: 2026, month: 10 }] }];
  const all = lib.auditItemStatsUnit(PERSON_RECS, cols, 80, "all");
  if (!eq([all.pass, all.total, all.rate], [0, 2, 0]))
    throw new Error(`單位口徑全部實為 ${all.pass}/${all.total}/${all.rate}`);
  const jp = lib.auditItemStatsUnit(PERSON_RECS, cols, 80, "JP");
  if (!eq([jp.pass, jp.total, jp.rate], [0, 1, 0]))
    throw new Error(`單位口徑 JP 實為 ${jp.pass}/${jp.total}/${jp.rate}`);
});
check("revieweeGroupOf：舊紀錄缺類別視為護理師；「其他」取手動文字", () => {
  if (lib.revieweeGroupOf({}) !== "護理師") throw new Error("缺值應視為護理師");
  if (lib.revieweeGroupOf({ reviewedPersonType: "清潔人員" }) !== "清潔人員")
    throw new Error("清潔人員組別錯誤");
  if (lib.revieweeGroupOf({ reviewedPersonType: "其他", reviewedPersonTypeOther: "志工" }) !== "志工")
    throw new Error("「其他」應取手動文字");
});
check("recordDocToAnalysis：帶過受審者類別與審查項目", () => {
  const out = lib.recordDocToAnalysis("doc1", {
    indicatorId: "QI-001",
    unitId: "9A",
    year: 2026,
    month: 10,
    reviewedPersonEmpNo: "B67890",
    reviewedPersonName: "陳大華",
    reviewedPersonType: "清潔人員",
    auditItem: "JP",
    answers: [],
  });
  if (out.reviewedPersonType !== "清潔人員") throw new Error("未帶過受審者類別");
  if (out.auditItem !== "JP") throw new Error("未帶過審查項目");
  const legacy = lib.recordDocToAnalysis("doc2", {
    indicatorId: "QI-001",
    unitId: "9A",
    year: 2026,
    month: 10,
    reviewedPersonEmpNo: "B67890",
    reviewedPersonName: "陳大華",
    answers: [],
  });
  if (legacy.reviewedPersonType !== undefined || legacy.auditItem !== undefined)
    throw new Error("舊紀錄應保持缺值");
});

// --- 3. 結果匯入範本／解析／驗證 ---
check("結果範本：開非護理師時多「受審者類別」欄（床號後）、審查項目欄在其後", () => {
  const rows = lib.resultTemplateRows("QI-001", ["題一"], ["JP"], ["家屬", "清潔人員"]);
  if (!eq(rows[0].slice(0, 9), ["指標代號", "受審單位", "審查月份", "審查員（職編或姓名）", "受審人員（職編或姓名）", "床號", "受審者類別", "審核項目", "題一"]))
    throw new Error(`表頭實為 ${rows[0].join("｜")}`);
  if (rows[1][6] !== "護理師" || rows[1][7] !== "JP")
    throw new Error(`範例列實為 ${rows[1][6]}／${rows[1][7]}`);
  const plain = lib.resultTemplateRows("QI-001", ["題一"]);
  if (plain[0][6] !== "題一") throw new Error("未開非護理師／審查項目時不應多欄");
  const auditOnly = lib.resultTemplateRows("QI-001", ["題一"], ["JP"]);
  if (auditOnly[0][6] !== "審核項目") throw new Error("只開審查項目時審核項目欄應在第 7 欄");
});
const RESULT_HEADER = ["指標代號", "受審單位", "審查月份", "審查員（職編或姓名）", "受審人員（職編或姓名）", "床號", "受審者類別", "審核項目", "題一", "題二", "備註"];
function resultCtx() {
  return {
    code: "QI-001",
    questionCount: 2,
    unitHas: () => true,
    staffHas: () => true,
    staffLoaded: true,
    auditItems: ["JP", "Hemovac"],
    hasAuditItemColumn: true,
    revieweeOptions: ["家屬", "清潔人員"],
    hasRevieweeColumn: true,
  };
}
check("結果匯入：兩欄皆寫入 values，類別／審查項目正確", () => {
  const { headerErrors, data } = lib.parseResultSheet([
    RESULT_HEADER,
    ["QI-001", "9A", "2026/10/11", "A12345", "B67890", "9A-01", "清潔人員", "JP", "是", "是", ""],
    ["QI-001", "9A", "2026/10/11", "A12345", "B67890", "9A-01", "家屬", "Hemovac", "是", "否", ""],
  ], { questionTitles: ["題一", "題二"], auditItems: ["JP", "Hemovac"], revieweeOptions: ["家屬", "清潔人員"] });
  if (headerErrors.length > 0) throw new Error(`標題錯誤：${headerErrors.join("；")}`);
  if (data[0].reviewedPersonType !== "清潔人員" || data[0].auditItem !== "JP")
    throw new Error(`第 1 列解析實為 ${data[0].reviewedPersonType}／${data[0].auditItem}`);
  if (data[1].reviewedPersonType !== "家屬" || data[1].auditItem !== "Hemovac")
    throw new Error(`第 2 列解析實為 ${data[1].reviewedPersonType}／${data[1].auditItem}`);
  const { fileErrors, rows } = lib.validateResultSheet(data, resultCtx());
  if (fileErrors.length > 0) throw new Error(`檔案錯誤：${fileErrors.join("；")}`);
  if (!rows[0].ok || rows[0].values.reviewedPersonType !== "清潔人員")
    throw new Error(`第 1 列應通過且寫入清潔人員，實為 ${JSON.stringify(rows[0])}`);
  if (!rows[1].ok || rows[1].values.reviewedPersonType !== "家屬")
    throw new Error("第 2 列應通過且寫入家屬");
});
check("結果匯入：受審者類別未填／不在清單內皆為硬錯誤", () => {
  const { data } = lib.parseResultSheet([
    RESULT_HEADER,
    ["QI-001", "9A", "2026/10/11", "A12345", "B67890", "9A-01", "", "JP", "是", "是", ""],
    ["QI-001", "9A", "2026/10/11", "A12345", "B67890", "9A-01", "志工", "JP", "是", "是", ""],
    ["QI-001", "9A", "2026/10/11", "A12345", "B67890", "9A-01", "護理師", "JP", "是", "是", ""],
  ], { questionTitles: ["題一", "題二"], auditItems: ["JP", "Hemovac"], revieweeOptions: ["家屬", "清潔人員"] });
  const { rows } = lib.validateResultSheet(data, resultCtx());
  if (rows[0].ok || !rows[0].errors.some((e) => e.includes("受審者類別未填")))
    throw new Error(`未填列應報受審者類別未填，實為 ${rows[0].errors.join("；")}`);
  if (rows[1].ok || !rows[1].errors.some((e) => e.includes("不在指標受審者類別清單內")))
    throw new Error(`清單外列應報不在清單內，實為 ${rows[1].errors.join("；")}`);
  if (!rows[2].ok) throw new Error(`護理師列應通過，實為 ${rows[2].errors.join("；")}`);
});
check("結果匯入：未開非護理師時無類別欄、values 不寫類別", () => {
  const header = ["指標代號", "受審單位", "審查月份", "審查員（職編或姓名）", "受審人員（職編或姓名）", "床號", "審核項目", "題一", "題二", "備註"];
  const { data } = lib.parseResultSheet([
    header,
    ["QI-001", "9A", "2026/10/11", "A12345", "B67890", "9A-01", "JP", "是", "是", ""],
  ], { questionTitles: ["題一", "題二"], auditItems: ["JP", "Hemovac"], revieweeOptions: [] });
  const { rows } = lib.validateResultSheet(data, {
    ...resultCtx(),
    revieweeOptions: [],
    hasRevieweeColumn: false,
  });
  if (!rows[0].ok) throw new Error(`應通過，實為 ${rows[0].errors.join("；")}`);
  if (rows[0].values.reviewedPersonType !== "")
    throw new Error("未開非護理師時 values 不應寫類別");
  if (rows[0].values.auditItem !== "JP") throw new Error("審核項目仍應寫入");
});
check("去重身分鍵：同身分不同受審者類別為不同文件；空類別與舊版相同", () => {
  const base = { indicatorId: "QI-001", unitCode: "9A", year: 2026, month: 10, personEmpNo: "B67890" };
  const idPlain = lib.importIdentityDocId(base);
  const idNurse = lib.importIdentityDocId({ ...base, reviewedPersonType: "護理師" });
  const idCleaner = lib.importIdentityDocId({ ...base, reviewedPersonType: "清潔人員" });
  const idEmpty = lib.importIdentityDocId({ ...base, reviewedPersonType: "" });
  if (idNurse === idCleaner) throw new Error("不同類別應為不同文件");
  if (idEmpty !== idPlain) throw new Error("空類別應與舊版文件 ID 相同");
  if (idNurse === idPlain) throw new Error("有類別時應與無類別文件不同");
});

// --- 4. 匯入頁下拉為空的提示 ---
check("匯入頁下拉為空：審核表未建立時提示「審核表未建立完成」", () => {
  const hint = lib.importIndicatorEmptyHint(
    [{ status: "草稿", groupId: "g1" }],
    "",
    true,
  );
  if (!hint || !hint.includes("審核表未建立完成"))
    throw new Error(`提示實為 ${hint}`);
  const oldHint = lib.importIndicatorEmptyHint(
    [{ status: "草稿", groupId: "g1" }],
    "",
    false,
  );
  if (!oldHint || !oldHint.includes("尚無「啟用」狀態的指標"))
    throw new Error(`審核表已完成時應回舊提示，實為 ${oldHint}`);
  const groupHint = lib.importIndicatorEmptyHint(
    [{ status: "啟用", groupId: "g1" }, { status: "草稿", groupId: "g2" }],
    "g2",
    true,
  );
  if (!groupHint || !groupHint.includes("審核表未建立完成"))
    throw new Error(`組別提示實為 ${groupHint}`);
});

console.log(`\n${pass} passed`);
