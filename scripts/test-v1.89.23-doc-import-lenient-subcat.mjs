/**
 * 文件批次匯入寬鬆化＋子類管理斷言測試（2026-12-05，純函式驗證＋靜態接線，無需 emulator）：
 * 實作 1（錯誤不阻擋、先匯入，沿用 DOCUMENT_IMPORT_LENIENT_TEST_MODE＝true）：
 * 1. 錯誤列不擋整批：混合檔中只有編號未填擋列，其餘列皆匯入。
 * 2. 重複編號列改為覆蓋、不擋其他列（v1.89.30 新檔蓋舊檔）；全檔皆重複時 valid 全為覆蓋、errors 為空（不再 855 列全滅）。
 * 3. 護理技術子類填了值：警告並清空匯入（Excel 與 Word 兩路）。
 * 4. 類別／版次／狀態填錯：警告並以預設值匯入。
 * 實作 2（各文件類別的子類別可管理編輯，存 systemParams/documentApprovalSettings）：
 * 5. resolveSubCategories：無管理資料時全用預設值；缺某類別時該類別用預設；
 *    空陣列＝該類別無子類；未知類別 key 忽略；去空白、去重。
 * 6. normalizeDocumentApprovalSettings 解析 subCategories；saveApprovalSettings 一併寫入
 *    subCategories（零 rules 改動：沿用 systemParams 管理員寫入權限）。
 * 7. 管理後的值同步：匯入驗證讀管理後對照（新子類通過、舊子類改警告清空）；
 *    頁面設定區有「子類設定」小節、與模板同一顆儲存按鈕；模板對象下拉含「類別／子類」；
 *    表單子類下拉讀生效對照。
 * 8. 寫入單列失敗續跑：靜態接線——importGuidelineDocs 逐列 try/catch、失敗記錯誤續跑、
 *    成功編號即時加入去重集合（多檔同批亦去重）；Word 路寫入失敗亦逐檔記錯誤續跑。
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
  "/tmp/documents-lenient-subcat-test.ts",
  `export { parseGuidelineDocImportRows, parseGuidelineDocFromWordText, buildImportedGuidelineDoc, normalizeSubCategories, resolveSubCategories, normalizeDocumentApprovalSettings, DEFAULT_DOCUMENT_APPROVAL_SETTINGS, DOCUMENT_IMPORT_HEADERS, DOCUMENT_SUBCATEGORIES, DOCUMENT_IMPORT_LENIENT_TEST_MODE } from "${ROOT}/src/lib/documents";\n`,
);
await build({
  entryPoints: ["/tmp/documents-lenient-subcat-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/documents-lenient-subcat-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/documents-lenient-subcat-test.cjs")("/tmp/documents-lenient-subcat-test.cjs");

const H = [...lib.DOCUMENT_IMPORT_HEADERS];
const page = readFileSync(resolve(ROOT, "src/features/DocumentsPage.tsx"), "utf8");
const source = readFileSync(resolve(ROOT, "src/lib/documents.ts"), "utf8");

/** 依表頭順序組一列（未指定的欄留空）。 */
function row(values) {
  return H.map((header) => values[header] ?? "");
}

/* ---------------- 實作 1：錯誤不阻擋、先匯入 ---------------- */

check("錯誤列不擋整批：混合檔只有編號未填擋列，其餘列皆匯入", () => {
  const rows = [
    H,
    row({ "類別": "照護標準", "子類": "專科", "編號": "L-001", "名稱": "正常列" }),
    row({ "類別": "照護標準", "編號": "", "名稱": "缺編號" }),
    row({ "類別": "不是五類", "編號": "L-002", "名稱": "類別錯誤" }),
    row({ "類別": "照護標準", "編號": "L-003", "名稱": "版次錯誤", "版次": "第一版" }),
    row({ "類別": "照護標準", "編號": "L-004", "名稱": "狀態錯誤", "狀態": "已核准" }),
    row({ "類別": "照護標準", "子類": "結構類", "編號": "L-005", "名稱": "子類不合" }),
  ];
  const { valid, errors, warnings, skipped } = lib.parseGuidelineDocImportRows(rows, new Set());
  assert(valid.length === 5, `應通過 5 列，實為 ${valid.length} 列`);
  assert(errors.length === 1 && errors[0].includes("編號未填"), `應只擋編號未填 1 列，實為 ${errors.join("｜")}`);
  assert(skipped.length === 0, "無重複編號，不應有跳過");
  assert(warnings.some((w) => w.includes("L-002") && w.includes("不在文件類別清單")), "類別錯誤列應列警告");
  assert(valid.find((item) => item.code === "L-002")?.category === "照護標準", "類別錯誤列應預設照護標準");
  assert(warnings.some((w) => w.includes("L-003") && w.includes("版次")), "版次錯誤列應列警告");
  assert(warnings.some((w) => w.includes("L-004") && w.includes("狀態")), "狀態錯誤列應列警告");
  assert(warnings.some((w) => w.includes("L-005") && w.includes("不屬於")), "子類不合列應列警告");
  assert(valid.find((item) => item.code === "L-003")?.version === "v1.0", "版次錯誤列應預設 v1.0");
  assert(valid.find((item) => item.code === "L-004")?.status === "正式", "狀態錯誤列應預設正式");
  assert(valid.find((item) => item.code === "L-005")?.subCategory === "", "子類不合列應清空子類");
});

check("重複編號列不擋其他列；全檔皆重複時 valid 全為覆蓋、errors 為空（v1.89.30 新檔蓋舊檔）", () => {
  const rows = [
    H,
    row({ "類別": "照護標準", "編號": "L-010", "名稱": "新列" }),
    row({ "類別": "照護標準", "編號": "L-011", "名稱": "庫內重複" }),
    row({ "類別": "照護標準", "編號": "L-010", "名稱": "檔內重複" }),
  ];
  const { valid, errors, skipped, overwrites } = lib.parseGuidelineDocImportRows(rows, new Set(["L-011"]));
  assert(valid.length === 2, `應通過 2 列（L-010 覆蓋後只算一筆、L-011 覆蓋），實為 ${valid.length} 列`);
  assert(valid.find((item) => item.code === "L-010")?.name === "檔內重複", "檔內重複編號應以後一列為準");
  assert(valid.every((item) => item.action === "覆蓋"), "兩列皆應為覆蓋");
  assert(errors.length === 0, `重複編號不應擋列，實為 ${errors.join("｜")}`);
  assert(skipped.length === 0, `重複編號不再跳過，skipped 應為空，實為 ${skipped.join("｜")}`);
  assert(overwrites.length === 2, `應列覆蓋 2 筆，實為 ${overwrites.join("｜")}`);
  // 855 列全滅情境：全檔編號皆已存在
  const allDup = [
    H,
    ...Array.from({ length: 5 }, (_, i) => row({ "類別": "照護標準", "編號": `DUP-${i}`, "名稱": `重複檔 ${i}` })),
  ];
  const all = lib.parseGuidelineDocImportRows(allDup, new Set(["DUP-0", "DUP-1", "DUP-2", "DUP-3", "DUP-4"]));
  assert(all.valid.length === 5 && all.valid.every((item) => item.action === "覆蓋"), "全檔重複時 valid 應為 5 筆覆蓋");
  assert(all.skipped.length === 0, "全檔重複時 skipped 應為空");
  assert(all.overwrites.length === 5, `全檔重複時應列覆蓋 5 筆，實為 ${all.overwrites.length} 筆`);
  assert(all.errors.length === 0, "全檔重複時不應有擋列錯誤（不再 855 列全滅）");
});

check("護理技術子類填了值：警告並清空匯入（Excel 路）", () => {
  const rows = [
    H,
    row({ "類別": "護理技術", "子類": "技術", "編號": "L-020", "名稱": "護理技術填了子類" }),
    row({ "類別": "作業指導書", "子類": "專科", "編號": "L-021", "名稱": "作業指導書填了子類" }),
  ];
  const { valid, errors, warnings } = lib.parseGuidelineDocImportRows(rows, new Set());
  assert(valid.length === 2, "兩列皆應通過");
  assert(valid[0].subCategory === "" && valid[1].subCategory === "", "無子類類別的子類應清空匯入");
  assert(errors.length === 0, `應無擋列錯誤，實為 ${errors.join("｜")}`);
  assert(warnings.length === 2, `兩列皆應列警告，實為 ${warnings.join("｜")}`);
  assert(warnings[0].includes("護理技術") && warnings[0].includes("無子類") && warnings[0].includes("技術"), "警告應註明原值與已清空");
});

check("護理技術子類填了值：警告並清空匯入（Word 路，與 Excel 同一套邏輯）", () => {
  const result = lib.parseGuidelineDocFromWordText(
    ["編號：L-022", "主題：Word 護理技術", "類別：護理技術", "子類：技術"].join("\n"),
    "nursing.docx",
    new Set(),
  );
  assert(result.row && result.row.subCategory === "", `Word 護理技術子類應清空匯入，實為 ${result.row?.subCategory}`);
  assert(!result.error && !result.skipped, `應無錯誤與跳過，實為 ${result.error}${result.skipped}`);
  assert(result.warnings.some((w) => w.includes("無子類")), `應列警告，實為 ${result.warnings.join("｜")}`);
});

check("Word 重複編號：改為覆蓋（v1.89.30 新檔蓋舊檔），不擋其他檔", () => {
  const result = lib.parseGuidelineDocFromWordText(
    ["編號：L-023", "主題：Word 重複編號", "類別：照護標準", "子類：專科"].join("\n"),
    "dup.docx",
    new Set(["L-023"]),
  );
  assert(result.row !== null && result.row.action === "覆蓋", "重複編號的 Word 檔應產出匯入列、action 為覆蓋");
  assert(!result.error, `重複編號不應是錯誤，實為 ${result.error}`);
  assert(!result.skipped, `重複編號不再跳過，skipped 應為空，實為 ${result.skipped}`);
});

check("寬鬆開關仍為 true（不另開新開關、不改回嚴格）", () => {
  assert(lib.DOCUMENT_IMPORT_LENIENT_TEST_MODE === true, "DOCUMENT_IMPORT_LENIENT_TEST_MODE 應仍為 true");
  assert(!source.includes("DOCUMENT_IMPORT_STRICT"), "不應另開新開關");
});

/* ---------------- 實作 2：子類管理 ---------------- */

check("resolveSubCategories：無管理資料時全用預設值", () => {
  assert(eq(lib.resolveSubCategories(null), lib.DOCUMENT_SUBCATEGORIES), "null 應全用預設值");
  assert(eq(lib.resolveSubCategories(undefined), lib.DOCUMENT_SUBCATEGORIES), "undefined 應全用預設值");
  assert(eq(lib.resolveSubCategories({}), lib.DOCUMENT_SUBCATEGORIES), "空物件應全用預設值");
});

check("resolveSubCategories：缺某類別時該類別用預設；空陣列＝該類別無子類；未知 key 忽略", () => {
  const resolved = lib.resolveSubCategories({
    "照護標準": ["甲", "乙"],
    "護理技術": [],
    "不是五類": ["X"],
  });
  assert(eq(resolved["照護標準"], ["甲", "乙"]), "有設定的類別應用設定值");
  assert(eq(resolved["護理技術"], []), "設為空陣列即表示該類別無子類");
  assert(eq(resolved["護理指標"], ["結構類", "過程類", "結果類"]), "缺設定的類別應用預設值");
  assert(eq(resolved["衛教教材"], ["書面", "影音", "電子書"]), "缺設定的類別應用預設值");
  assert(!("不是五類" in resolved), "未知類別 key 應忽略");
});

check("normalizeSubCategories：去空白、去空字串、去重；非陣列值忽略", () => {
  const out = lib.normalizeSubCategories({
    "照護標準": [" 專科 ", "", "專科", "技術"],
    "護理指標": "不是陣列",
    "衛教教材": ["書面", 123, "影音"],
  });
  assert(eq(out["照護標準"], ["專科", "技術"]), `應去空白去重，實為 ${JSON.stringify(out["照護標準"])}`);
  assert(!("護理指標" in out), "非陣列值應忽略");
  assert(eq(out["衛教教材"], ["書面", "影音"]), "非字串元素應忽略");
});

check("normalizeDocumentApprovalSettings 解析 subCategories；預設值含空 subCategories", () => {
  assert(eq(lib.DEFAULT_DOCUMENT_APPROVAL_SETTINGS.subCategories, {}), "預設設定 subCategories 應為空物件（全 fallback）");
  const settings = lib.normalizeDocumentApprovalSettings({
    templates: {},
    review: {},
    subCategories: { "照護標準": ["甲"], "護理技術": [] },
  });
  assert(eq(settings.subCategories["照護標準"], ["甲"]), "應解析出設定的子類");
  assert(eq(settings.subCategories["護理技術"], []), "空陣列應保留（有意義值）");
  const legacy = lib.normalizeDocumentApprovalSettings({ templates: {}, review: {} });
  assert(eq(legacy.subCategories, {}), "舊設定檔無 subCategories 欄位時應為空物件、全用預設值");
});

check("管理後的值同步到匯入驗證：新子類通過、舊子類改警告清空", () => {
  const managed = lib.resolveSubCategories({ "照護標準": ["甲", "乙"], "護理技術": ["技術"] });
  const rows = [
    H,
    row({ "類別": "照護標準", "子類": "甲", "編號": "L-030", "名稱": "新子類通過" }),
    row({ "類別": "照護標準", "子類": "專科", "編號": "L-031", "名稱": "舊子類已不在清單" }),
    row({ "類別": "護理技術", "子類": "技術", "編號": "L-032", "名稱": "護理技術新增子類" }),
  ];
  const { valid, errors, warnings } = lib.parseGuidelineDocImportRows(rows, new Set(), { subCategories: managed });
  assert(valid.length === 3, "三列皆應通過");
  assert(valid[0].subCategory === "甲", "管理後的新子類應通過並存入");
  assert(valid[1].subCategory === "", "舊子類不在新清單時應警告並清空匯入");
  assert(valid[2].subCategory === "技術", "護理技術新增子類後填該子類應通過");
  assert(errors.length === 0, `應無擋列錯誤，實為 ${errors.join("｜")}`);
  assert(warnings.some((w) => w.includes("L-031") && w.includes("不屬於")), "舊子類應列警告");
});

check("未傳 subCategories 時匯入驗證用預設值（舊行為不斷）", () => {
  const rows = [H, row({ "類別": "照護標準", "子類": "專科", "編號": "L-040", "名稱": "預設值通過" })];
  const { valid, errors } = lib.parseGuidelineDocImportRows(rows, new Set());
  assert(valid.length === 1 && valid[0].subCategory === "專科" && errors.length === 0, "未傳管理值時應以預設值驗證");
});

/* ---------------- 靜態接線：設定頁、表單、匯入、寫入 ---------------- */

// v1.89.50：子類設定改在文件管理設定獨立頁（與送審關卡共用同一顆「儲存設定」按鈕）。
// v1.89.51：子類改為左右方塊逐項增減（左選類別、右側清單＋新增子類，不再用頓號文字框）。
check("設定頁：管理員設定區有「子類」小節、與送審關卡同一顆儲存按鈕", () => {
  const settingsPage = readFileSync(resolve(ROOT, "src/features/DocumentSettingsPage.tsx"), "utf8");
  assert(settingsPage.includes("子類"), "設定頁應有「子類」小節");
  assert(settingsPage.includes("僅限系統管理員設定"), "子類設定應在僅管理員可見的設定獨立頁內");
  assert(!page.includes("展開簽核模板與定期審閱設定"), "清單頁不再有展開設定區的按鈕");
  assert(settingsPage.includes("subLists"), "子類設定應有草稿 state（依類別分的子類清單）");
  assert(settingsPage.includes("mergedSubCategories"), "儲存時應一併寫入子類設定");
  assert(settingsPage.includes("儲存設定"), "子類設定與送審關卡共用同一顆儲存按鈕");
  assert(settingsPage.includes("新增子類"), "子類設定應可逐項新增子類");
});

// v1.89.50：模板對象下拉已由每類別送審關卡編輯器取代（每類別各自一組關卡，
// key 仍為 templateKeyFor 的「類別／子類」；未設專屬模板者送審時退回類別模板）。
// v1.89.56：關卡編輯器已搬至審核設定頁（文件設定頁只留類別／子類）。
// v1.89.63：審核設定頁的公版區與每類別關卡區已移除；關卡編輯器改在獨立
// 「審核流程設定」頁與設定負責小組內的「審核流程設定」編輯器（v1.89.66 更名）。
check("設定頁：每類別送審關卡編輯器，新子類可設專屬模板", () => {
  const settingsPage = readFileSync(resolve(ROOT, "src/features/SubCategoryFlowSettings.tsx"), "utf8");
  assert(settingsPage.includes("ApprovalStepsEditor"), "每類別應有送審關卡編輯器（設定負責小組內審核流程設定）");
  assert(settingsPage.includes("審核流程設定"), "每類應有「審核流程設定」入口");
  assert(settingsPage.includes("templateKeyFor(target.category, target.subCategory)"), "關卡應以 templateKeyFor 的「類別／子類」為 key");
});

check("表單子類下拉與匯入皆讀生效對照（管理後的值）", () => {
  assert(page.includes("effectiveSubCategories"), "頁面應有生效子類對照");
  // v1.89.50：生效對照改為依文件類別標籤解析（resolveDocumentSubCategories）。
  assert(page.includes("resolveDocumentSubCategories(settings?.subCategories ?? null, documentCategories)"), "生效對照應由設定＋預設 fallback 解析");
  assert(page.includes("effectiveSubCategories[draft.category]"), "表單子類下拉應讀生效對照");
  assert(page.includes("subCategories: effectiveSubCategories"), "Excel／Word 匯入皆應傳入生效對照");
});

check("寫入單列失敗續跑：importGuidelineDocs 逐列 try/catch、成功編號即時加入去重集合", () => {
  assert(source.includes("existingCodes.add(row.code)"), "寫入成功的編號應即時加入去重集合（多檔同批亦去重）");
  const fn = source.slice(source.indexOf("export async function importGuidelineDocs"));
  assert(fn.includes("try {") && fn.includes("} catch (cause)"), "importGuidelineDocs 應逐列 try/catch");
  assert(fn.includes("寫入失敗") && fn.includes("其餘列已繼續匯入"), "寫入失敗應記錯誤並註明其餘列繼續匯入");
  assert(page.includes("寫入失敗") && page.includes("其餘列已繼續匯入"), "Word 路寫入失敗亦應逐列記錯誤續跑（v1.89.30 兩路共用確認後寫入）");
});

check("匯入結果分開列：新增／覆蓋／警告／失敗（v1.89.30）", () => {
  assert(page.includes("新增 ${result.imported} 筆、覆蓋"), "匯入結果應分開列新增／覆蓋筆數");
  assert(page.includes("覆蓋：{line}"), "匯入結果應逐列列出覆蓋原因");
  assert(page.includes("跳過：{line}"), "匯入結果仍保留跳過列顯示（相容欄位）");
  assert(page.includes("overwrites:"), "匯入結果應含 overwrites（覆蓋清單）");
  assert(page.includes("確認寫入"), "匯入應經寫入前比對確認後才寫入");
});

console.log(`\nPASS ${pass} checks`);
