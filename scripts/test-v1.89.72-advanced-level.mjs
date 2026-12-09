/**
 * QI v1.89.72 人員「進階層級」欄位＋專家資格改判（使用者 2026-12-09 定案 Q1–Q5）
 * ＋審核流程負責人下拉來源（補充定案：組織與人員設定－角色－品管組角色清單，
 * 及職稱清單）：
 *
 * 1. 新增欄位「進階層級」（N／N1／N2／N3／N4，另加空白／未填），只有護理職類
 *    才顯示；三處都要有：人員編輯表單下拉、人員清單一欄＋篩選器、批次匯入範本
 *    一欄（匯入解析／驗證／範本同步更新）。
 * 2. 專家資格改判：此領域照護護理師只認進階層級是 N4（職稱含 N4 不再算，
 *    不自動遷移）；醫療科主治醫師／教育部部定教職者不認職稱、不加欄位，
 *    以識別證搜尋為準（輸職編找得到人即符合）。
 * 3. 職編搜尋去前導 0：輸 0930462 找得到存檔的 930462。
 * 4. 流程負責人下拉：只讀品管組角色清單（品管組層級）＋職稱清單，不寫死、
 *    不讀流程模板自己的維護區；新增角色／職稱後下拉跟著變。
 * 5. 系統外專家維持現況，不動。
 * 6. 版號 1.89.73。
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
function has(src, frag, msg) {
  assert(src.includes(frag), msg);
}
function lacks(src, frag, msg) {
  assert(!src.includes(frag), msg);
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const esbuildPackage = readdirSync(resolve(ROOT, "node_modules/.pnpm")).find((entry) =>
  entry.startsWith("esbuild@"),
);
if (!esbuildPackage) throw new Error("pnpm esbuild package not found");
const { build } = await import(
  pathToFileURL(
    resolve(ROOT, "node_modules/.pnpm", esbuildPackage, "node_modules/esbuild/lib/main.js"),
  ).href
);
writeFileSync(
  "/tmp/advanced-level-test.ts",
  `export { ADVANCED_LEVELS, normalizeAdvancedLevel, isNursingTitle, isExpertRoleQualified, isExpertQualified, findExpertCandidates, filterExpertCandidatesByRole, searchExpertCandidates, canonicalExpertStaffId, buildFlowAssigneeOptions, isQualityGroupRole } from "${ROOT}/src/lib/orgStructure";\n` +
    `export { parseUserSheet, validateUserRows, USER_TEMPLATE_HEADERS, userTemplateRows } from "${ROOT}/src/lib/orgImport";\n`,
);
await build({
  entryPoints: ["/tmp/advanced-level-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/advanced-level-test.cjs",
  logLevel: "silent",
  loader: { ".css": "empty" },
  jsx: "automatic",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/advanced-level-test.cjs")("/tmp/advanced-level-test.cjs");

const versionTs = readFileSync(resolve(ROOT, "src/version.ts"), "utf8");
const packageJson = readFileSync(resolve(ROOT, "package.json"), "utf8");
const userFormSrc = readFileSync(
  resolve(ROOT, "src/features/groups/tabs/users/UserFormTab.tsx"),
  "utf8",
);
const peopleSrc = readFileSync(
  resolve(ROOT, "src/features/groups/tabs/PeopleTab.tsx"),
  "utf8",
);
const loadersSrc = readFileSync(
  resolve(ROOT, "src/features/groups/hooks/useGroupsLoaders.ts"),
  "utf8",
);
const userActionsSrc = readFileSync(
  resolve(ROOT, "src/features/groups/hooks/useGroupsUserActions.ts"),
  "utf8",
);
const flowEditorSrc = readFileSync(
  resolve(ROOT, "src/features/ApprovalStepsEditor.tsx"),
  "utf8",
);
const flowPageSrc = readFileSync(
  resolve(ROOT, "src/features/ReviewFlowSettingsPage.tsx"),
  "utf8",
);
const subFlowSrc = readFileSync(
  resolve(ROOT, "src/features/SubCategoryFlowSettings.tsx"),
  "utf8",
);
const documentsPageSrc = readFileSync(resolve(ROOT, "src/features/DocumentsPage.tsx"), "utf8");
const indicatorsPageSrc = readFileSync(
  resolve(ROOT, "src/features/IndicatorOverviewPage.tsx"),
  "utf8",
);
const myReviewSrc = readFileSync(resolve(ROOT, "src/features/MyReviewPage.tsx"), "utf8");

/* ---------------- 1. 進階層級正規化 ---------------- */

check("進階層級正規化：N／N1／N2／N3／N4 有效，大小寫／空白容忍，其餘回空", () => {
  assert(lib.normalizeAdvancedLevel("N4") === "N4", "N4 應原值通過");
  assert(lib.normalizeAdvancedLevel("n4") === "N4", "小寫 n4 應轉大寫");
  assert(lib.normalizeAdvancedLevel(" N3 ") === "N3", "前後空白應去掉");
  assert(lib.normalizeAdvancedLevel("N") === "N", "N 應通過");
  assert(lib.normalizeAdvancedLevel("N5") === "", "N5 不在範圍內應回空");
  assert(lib.normalizeAdvancedLevel("") === "", "空字串應回空");
  assert(lib.normalizeAdvancedLevel(undefined) === "", "未填應回空");
  assert(eq([...lib.ADVANCED_LEVELS], ["N", "N1", "N2", "N3", "N4"]), "層級清單應為 N／N1／N2／N3／N4");
});

/* ---------------- 2. 護理職類判斷 ---------------- */

check("護理職類判斷：護理職稱才顯示進階層級欄位，非護理職稱不顯示", () => {
  for (const title of ["護理師", "護士", "護理長", "副護理長", "護理長/副護理長", "督導", "主任", "副主任", "護理部督導", "護理部主任"]) {
    assert(lib.isNursingTitle(title), `「${title}」應算護理職類`);
  }
  for (const title of ["主治醫師", "教授", "副教授", "助理教授", "講師", "", "一般人員"]) {
    assert(!lib.isNursingTitle(title), `「${title}」不應算護理職類`);
  }
});

/* ---------------- 3. N4 只認新欄位 ---------------- */

check("N4 只認進階層級欄位：職稱含 N4 但欄位空白＝不符合，欄位 N4＝符合，N3＝不符合", () => {
  const base = { staffId: "930462", name: "廖苡凱", unitCode: "9B", memberships: [] };
  assert(
    !lib.isExpertRoleQualified({ ...base, title: "N4 護理師", advancedLevel: "" }, "此領域照護護理師"),
    "職稱含 N4 但欄位空白應不符合（不自動遷移）",
  );
  assert(
    !lib.isExpertRoleQualified({ ...base, title: "護理長/副護理長", advancedLevel: "" }, "此領域照護護理師"),
    "職稱護理長／副護理長、欄位空白應不符合（即 0930462 原回報案例）",
  );
  assert(
    lib.isExpertRoleQualified({ ...base, title: "護理長/副護理長", advancedLevel: "N4" }, "此領域照護護理師"),
    "欄位 N4 應符合",
  );
  assert(
    !lib.isExpertRoleQualified({ ...base, title: "護理師", advancedLevel: "N3" }, "此領域照護護理師"),
    "欄位 N3 不應符合",
  );
  assert(
    !lib.isExpertRoleQualified({ ...base, title: "護理師", advancedLevel: "", memberships: [{ groupId: "g", roles: ["N4"] }] }, "此領域照護護理師"),
    "角色含 N4 但欄位空白應不符合",
  );
});

/* ---------------- 4. 主治醫師／部定教職者以識別證搜尋為準 ---------------- */

check("主治醫師／部定教職者不認職稱：輸職編找得到人即符合，不論職稱", () => {
  const nurse = { staffId: "930462", name: "廖苡凱", unitCode: "9B", title: "護理師", advancedLevel: "", memberships: [] };
  assert(lib.isExpertRoleQualified(nurse, "醫療科主治醫師"), "護理師亦可為主治醫師身分（不認職稱）");
  assert(lib.isExpertRoleQualified(nurse, "教育部部定教職者"), "護理師亦可為部定教職者身分（不認職稱）");
  assert(lib.isExpertQualified(nurse), "一般護理師應在專家候選池內");
  const found = lib.findExpertCandidates([nurse], "second").map((u) => u.staffId);
  assert(found.includes("930462"), "第 2 位候選池亦應含一般人員（Q5 B：第 1／2 位不再以職稱區分）");
});

/* ---------------- 5. 職編前導 0 搜尋 ---------------- */

check("職編前導 0 搜尋：0930462 找得到 930462，01234567 找得到 1234567，姓名搜尋不變", () => {
  assert(lib.canonicalExpertStaffId("0930462") === "930462", "0930462 應正規化為 930462");
  assert(lib.canonicalExpertStaffId("01234567") === "1234567", "01234567 應正規化為 1234567");
  assert(lib.canonicalExpertStaffId("930462") === "930462", "無前導 0 應不變");
  const users = [
    { staffId: "930462", name: "廖苡凱", unitCode: "9B", title: "護理長/副護理長", advancedLevel: "N4", memberships: [] },
    { staffId: "1234567", name: "陳護理師", unitCode: "9B", title: "護理師", advancedLevel: "N4", memberships: [] },
    { staffId: "1001", name: "王醫師", unitCode: "9B", title: "主治醫師", advancedLevel: "", memberships: [] },
  ];
  assert(
    lib.searchExpertCandidates(users, "0930462", "此領域照護護理師").map((u) => u.staffId).join() === "930462",
    "輸 0930462 應找到 930462（N4 角色）",
  );
  assert(
    lib.searchExpertCandidates(users, "01234567", "此領域照護護理師").map((u) => u.staffId).join() === "1234567",
    "輸 01234567 應找到 1234567",
  );
  assert(
    lib.searchExpertCandidates(users, "930462", "此領域照護護理師").length === 1,
    "輸 930462 仍應找到",
  );
  assert(
    lib.searchExpertCandidates(users, "廖", "此領域照護護理師").map((u) => u.staffId).join() === "930462",
    "姓名搜尋維持現況",
  );
  assert(
    lib.searchExpertCandidates(users, "0930462", "醫療科主治醫師").map((u) => u.staffId).join() === "930462",
    "主治醫師身分亦應以前導 0 搜尋找到人",
  );
});

/* ---------------- 6. 流程負責人下拉來源 ---------------- */

check("流程負責人下拉：只取品管組層級角色＋職稱清單，單位／委員會級角色排除", () => {
  const roles = [
    { name: "品管組召集人", levelId: "rl-qi" },
    { name: "品管組副召集人", levelId: "rl-qi" },
    { name: "單位召集人", levelId: "rl-unit" },
    { name: "委員會召集人", levelId: "rl-committee" },
    { name: "組長", levelId: "" },
    { name: "品管組執行秘書", levelId: "rl-qi" },
    { name: "品管組組員", levelId: "rl-qi" },
  ];
  const titles = [{ name: "督導" }, { name: "護理師" }, { name: "主治醫師" }];
  assert(
    eq(lib.buildFlowAssigneeOptions(roles, titles), [
      "專家",
      "品管組召集人",
      "品管組副召集人",
      "組長",
      "品管組執行秘書",
      "品管組組員",
      "督導",
      "護理師",
      "主治醫師",
    ]),
    "下拉應為專家＋品管組角色＋職稱（保序去重），不含單位／委員會級角色",
  );
  assert(!lib.isQualityGroupRole({ name: "單位審查員", levelId: "" }), "無層級資料且含單位者應歸單位級");
  assert(lib.isQualityGroupRole({ name: "審查員", levelId: "" }), "無層級資料且不含單位者應歸品管組級");
  assert(!lib.isQualityGroupRole({ name: "委員會執行秘書", levelId: "" }), "含委員會者應排除");
  // 新增角色／職稱後下拉跟著變。
  const grown = lib.buildFlowAssigneeOptions(
    [...roles, { name: "品管組品質幹事", levelId: "rl-qi" }],
    [...titles, { name: "副主任" }],
  );
  assert(grown.includes("品管組品質幹事") && grown.includes("副主任"), "新增角色／職稱後下拉應跟著變");
});

/* ---------------- 7. 三處 UI 接線 ---------------- */

check("人員編輯表單：進階層級下拉只在護理職類顯示，換非護理職稱時清空", () => {
  has(userFormSrc, "進階層級", "編輯表單應有進階層級欄位");
  has(userFormSrc, "isNursingTitle(userForm.title)", "進階層級應以護理職類判斷顯示");
  has(userFormSrc, "ADVANCED_LEVELS", "下拉選項應讀進階層級常數");
  has(userFormSrc, "advancedLevel", "表單 state 應有 advancedLevel");
  has(userActionsSrc, "advancedLevel", "儲存應寫入 advancedLevel");
  has(userActionsSrc, "isNursingTitle(selectedTitle?.name ?? userForm.title)", "非護理職類儲存時應清空進階層級");
});

check("人員清單：一欄＋篩選器，篩選含未填", () => {
  has(peopleSrc, "進階層級", "人員清單應有進階層級欄位");
  has(peopleSrc, "advancedLevel", "清單篩選應有 advancedLevel");
  has(peopleSrc, "未填", "篩選器應可篩未填者");
  has(peopleSrc, "person?.advancedLevel", "清單格子應顯示人員的進階層級");
  has(loadersSrc, "advancedLevel", "人員載入應讀 advancedLevel");
});

check("提案視窗人員載入：進階層級帶到專家選擇，否則 N4 搜尋永遠找不到人", () => {
  has(documentsPageSrc, 'advancedLevel: typeof data.advancedLevel === "string" ? data.advancedLevel : ""', "文件提案人員載入應帶進階層級");
  has(indicatorsPageSrc, 'advancedLevel: typeof data.advancedLevel === "string" ? data.advancedLevel : ""', "指標提案人員載入應帶進階層級");
  has(myReviewSrc, 'advancedLevel: typeof data.advancedLevel === "string" ? data.advancedLevel : ""', "審核人員載入應帶進階層級");
});

check("流程負責人下拉來源：兩設定頁皆讀品管組角色＋職稱清單，編輯器不再退回維護區", () => {
  has(flowPageSrc, "buildFlowAssigneeOptions(roleTargets, titleTargets)", "審核流程設定頁負責人選項應由品管組角色＋職稱清單產生");
  has(subFlowSrc, "buildFlowAssigneeOptions(roleTargets, titleTargets)", "各類流程設定負責人選項應由品管組角色＋職稱清單產生");
  lacks(flowEditorSrc, "vocabulary.assignees", "編輯器不應再退回流程模板自己的維護區負責人名單");
  has(flowEditorSrc, 'assigneeOptions ?? ["專家"]', "未傳選項時編輯器只剩專家，不讀維護區");
});

/* ---------------- 8. 批次匯入 ---------------- */

check("批次匯入：範本一欄、解析認欄位、非法值與非護理職類填寫皆擋下", () => {
  assert(lib.USER_TEMPLATE_HEADERS.includes("進階層級"), "匯入範本標題列應含進階層級");
  const rows = lib.userTemplateRows();
  for (const row of rows) {
    assert(row.length === lib.USER_TEMPLATE_HEADERS.length, "範本每列欄數應與標題列一致");
  }
  const ctx = {
    existingStaffIds: new Set(),
    groupByName: new Map(),
    roleNames: new Set(),
    titleNames: new Set(["護理師", "主治醫師"]),
    unitCodes: new Set(["9B"]),
  };
  const parsed = lib.parseUserSheet([
    ["職編", "姓名", "單位代號", "職稱", "進階層級"],
    ["0930462", "廖苡凱", "9B", "護理師", "N4"],
    ["0930463", "王小明", "9B", "護理師", "N5"],
    ["0930464", "李醫師", "9B", "主治醫師", "N4"],
    ["0930465", "陳護理師", "9B", "護理師", ""],
  ]);
  assert(parsed.headerErrors.length === 0, `範本標題列應無錯誤：${parsed.headerErrors.join("、")}`);
  assert(parsed.data[0].advancedLevel === "N4", "解析應讀到進階層級 N4");
  const results = lib.validateUserRows(parsed.data, ctx);
  assert(results[0].ok && results[0].values?.advancedLevel === "N4", "護理師填 N4 應通過");
  assert(!results[1].ok && results[1].errors.some((e) => e.includes("N5")), "進階層級 N5 應擋下");
  assert(!results[2].ok && results[2].errors.some((e) => e.includes("僅限護理職類")), "主治醫師填 N4 應擋下（只限護理職類）");
  assert(results[3].ok && results[3].values?.advancedLevel === null, "未填進階層級應通過（更新時忽略）");
});

/* ---------------- 9. 版號 ---------------- */

check("版號 1.89.73：src/version.ts 與 package.json 一致", () => {
  has(versionTs, '"1.89.73"', "src/version.ts 應為 1.89.73");
  has(packageJson, '"version": "1.89.73"', "package.json 應為 1.89.73");
});

console.log(`\n${pass} passed`);
