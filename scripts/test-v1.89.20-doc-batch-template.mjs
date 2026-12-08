/**
 * 文件管理批次匯入範本與驗證規則斷言測試（2026-12-05，純函式驗證＋靜態接線，無需 emulator）：
 * 1. 範本表頭依序為類別、子類、編號、名稱、負責單位、負責人、制定日期、修訂日期、
 *    審閱日期、狀態，其餘欄（版次、附件、修訂摘要）在後；下次審閱日／適用範圍已不在範本
 *    （2026-12-05 基本資料改動）；子類於同日加回，插在類別之後；範例列欄位與表頭對齊。
 * 2. 舊欄名別名相容：舊範本表頭（主題／擬定單位／文件負責人／公告日／最近修訂日／
 *    最近審閱日）仍可解析，值正確對位。
 * 3. 測試期間寬鬆驗證（DOCUMENT_IMPORT_LENIENT_TEST_MODE＝true）：名稱缺值不擋、
 *    負責人查無此人不擋，通過並列警告（註明缺了什麼、負責人找不到）；其餘缺值欄位
 *    （類別／負責單位／制定／修訂／審閱日期／狀態）亦列警告，預設值正確。
 * 4. 仍擋列者：編號缺失／重複、類別不在五類、版次格式錯、狀態不在四項；
 *    子類不合仍擋列（子類已加回範本，走主路徑驗證；見子類測試檔）。
 * 5. 狀態欄：有填用填的（草稿／送審中／正式／廢止），未填預設正式；buildImportedGuidelineDoc
 *    依列狀態寫入，不再寫死正式。
 * 6. Word 路徑：新標記（名稱／負責單位／負責人／制定日期／修訂日期／審閱日期／狀態）
 *    與舊標記皆認；回傳含 warnings；缺值／負責人查無此人同 Excel 路徑寬鬆處理。
 * 7. 靜態接線：文件頁匯入結果顯示 warnings（提醒）、載入 users 姓名比對負責人、
 *    匯入說明提到狀態欄與測試期間寬鬆驗證。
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
  "/tmp/documents-batch-template-test.ts",
  `export { documentImportTemplateRows, parseGuidelineDocImportRows, parseGuidelineDocFromWordText, buildImportedGuidelineDoc, emptyGuidelineDoc, DOCUMENT_IMPORT_HEADERS, DOCUMENT_IMPORT_LENIENT_TEST_MODE } from "${ROOT}/src/lib/documents";\n`,
);
await build({
  entryPoints: ["/tmp/documents-batch-template-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/documents-batch-template-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/documents-batch-template-test.cjs")("/tmp/documents-batch-template-test.cjs");

const actor = { id: "A1", name: "幹事" };
const H = [...lib.DOCUMENT_IMPORT_HEADERS];
const knownNames = new Set(["廖苡凱", "王小明"]);

/** 依表頭順序組一列（未指定的欄留空）。 */
function row(values) {
  return H.map((header) => values[header] ?? "");
}

/* ---------------- 1. 範本表頭順序與範例列 ---------------- */

check("範本表頭前 10 欄依序為類別／子類／編號／名稱／負責單位／負責人／制定日期／修訂日期／審閱日期／狀態", () => {
  const expected = ["類別", "子類", "編號", "名稱", "負責單位", "負責人", "制定日期", "修訂日期", "審閱日期", "狀態"];
  assert(eq(H.slice(0, 10), expected), `前 10 欄應為 ${expected.join("／")}，實為 ${H.slice(0, 10).join("／")}`);
  const rest = ["版次", "附件", "修訂摘要"];
  assert(eq(H.slice(10), rest), `其餘欄應為 ${rest.join("／")}，實為 ${H.slice(10).join("／")}`);
});

check("範本範例列欄位與表頭對齊（類別照護標準、編號、名稱、狀態正式）", () => {
  const template = lib.documentImportTemplateRows();
  assert(template.length === 2, "範本應為表頭＋一列範例");
  assert(template[1].length === template[0].length, "範例列欄數應與表頭一致");
  const example = Object.fromEntries(template[0].map((header, i) => [header, template[1][i]]));
  assert(example["類別"] === "照護標準", `範例類別應為照護標準，實為 ${example["類別"]}`);
  assert(example["編號"] === "護理-腫瘤-3-0029", `範例編號不符，實為 ${example["編號"]}`);
  assert(example["名稱"] === "非黑色素瘤皮膚癌照護標準", `範例名稱不符，實為 ${example["名稱"]}`);
  assert(example["狀態"] === "正式", `範例狀態應為正式，實為 ${example["狀態"]}`);
  assert(example["版次"] === "v1.0", `範例版次應為 v1.0，實為 ${example["版次"]}`);
});

/* ---------------- 2. 舊欄名別名相容 ---------------- */

check("舊範本表頭（主題／擬定單位／文件負責人／公告日／最近修訂日／最近審閱日）仍可解析", () => {
  const oldHeader = ["編號", "主題", "類別", "子類", "擬定單位", "文件負責人", "版次", "公告日", "最近修訂日", "最近審閱日", "下次審閱日", "適用範圍", "附件", "修訂摘要"];
  const rows = [
    oldHeader,
    ["護理-腫瘤-3-0029", "非黑色素瘤皮膚癌照護標準", "照護標準", "專科", "9B", "廖苡凱", "v1.0", "2024-01-15", "2024-01-15", "2024-01-15", "2025-01-15", "全院", "", ""],
  ];
  const { valid, errors } = lib.parseGuidelineDocImportRows(rows, new Set(), { knownOwnerNames: knownNames });
  assert(errors.length === 0, `舊表頭應無錯誤，實為 ${errors.join("｜")}`);
  assert(valid.length === 1, "舊表頭應通過 1 列");
  assert(valid[0].name === "非黑色素瘤皮膚癌照護標準", "主題別名應對到名稱");
  assert(valid[0].ownerUnit === "9B", "擬定單位別名應對到負責單位");
  assert(valid[0].ownerName === "廖苡凱", "文件負責人別名應對到負責人");
  assert(valid[0].announceDate === "2024-01-15", "公告日別名應對到制定日期");
  assert(valid[0].lastRevisionDate === "2024-01-15", "最近修訂日別名應對到修訂日期");
  assert(valid[0].lastReviewDate === "2024-01-15", "最近審閱日別名應對到審閱日期");
  assert(valid[0].status === "正式", "舊表頭無狀態欄應預設正式");
});

/* ---------------- 3. 測試期間寬鬆驗證 ---------------- */

check("寬鬆驗證開關為 true（測試期間），且程式內有正式上線改回嚴格的註解", () => {
  assert(lib.DOCUMENT_IMPORT_LENIENT_TEST_MODE === true, "測試期間開關應為 true");
  const source = readFileSync(resolve(ROOT, "src/lib/documents.ts"), "utf8");
  assert(
    source.includes("DOCUMENT_IMPORT_LENIENT_TEST_MODE") && source.includes("正式上線前"),
    "開關旁應有正式上線前改回嚴格驗證的註解",
  );
});

check("名稱缺值不擋、通過並列警告；其餘缺值欄位亦列警告、預設值正確", () => {
  const rows = [
    H,
    row({ "類別": "", "編號": "C-001", "名稱": "", "負責單位": "", "負責人": "", "制定日期": "", "修訂日期": "", "審閱日期": "", "狀態": "" }),
  ];
  const { valid, errors, warnings } = lib.parseGuidelineDocImportRows(rows, new Set(), { knownOwnerNames: knownNames });
  assert(errors.length === 0, `缺值列應無錯誤，實為 ${errors.join("｜")}`);
  assert(valid.length === 1, "缺值列應通過");
  assert(valid[0].category === "照護標準", "類別未填應預設照護標準");
  assert(valid[0].version === "v1.0", "版次未填應預設 v1.0");
  assert(valid[0].status === "正式", "狀態未填應預設正式");
  assert(warnings.length === 1, `應有 1 則警告，實為 ${warnings.length} 則`);
  const warning = warnings[0];
  for (const missing of ["名稱未填", "類別未填", "負責單位未填", "負責人未填", "制定日期未填", "修訂日期未填", "審閱日期未填", "狀態未填"]) {
    assert(warning.includes(missing), `警告應註明「${missing}」，實為 ${warning}`);
  }
  assert(warning.includes("C-001"), "警告應註明編號");
});

check("負責人查無此人不擋、通過並列警告；找得到的不警告", () => {
  const rows = [
    H,
    row({ "類別": "照護標準", "編號": "C-002", "名稱": "甲文件", "負責單位": "9B", "負責人": "查無此人", "制定日期": "2024-01-15", "修訂日期": "2024-01-15", "審閱日期": "2024-01-15", "狀態": "正式" }),
    row({ "類別": "照護標準", "編號": "C-003", "名稱": "乙文件", "負責單位": "9B", "負責人": "廖苡凱", "制定日期": "2024-01-15", "修訂日期": "2024-01-15", "審閱日期": "2024-01-15", "狀態": "正式" }),
  ];
  const { valid, errors, warnings } = lib.parseGuidelineDocImportRows(rows, new Set(), { knownOwnerNames: knownNames });
  assert(errors.length === 0, `應無錯誤，實為 ${errors.join("｜")}`);
  assert(valid.length === 2, "兩列皆應通過");
  assert(warnings.length === 1, `應只有查無此人那列有警告，實為 ${warnings.length} 則`);
  assert(warnings[0].includes("查無此人") && warnings[0].includes("C-002"), `警告應註明負責人找不到與編號，實為 ${warnings[0]}`);
});

check("未傳人員名單時不比對負責人、不警告", () => {
  const rows = [
    H,
    row({ "類別": "照護標準", "編號": "C-004", "名稱": "丙文件", "負責單位": "9B", "負責人": "任何人", "制定日期": "2024-01-15", "修訂日期": "2024-01-15", "審閱日期": "2024-01-15", "狀態": "正式" }),
  ];
  const { valid, errors, warnings } = lib.parseGuidelineDocImportRows(rows, new Set());
  assert(errors.length === 0 && valid.length === 1, "未傳名單時應通過");
  assert(warnings.length === 0, `未傳名單時不應有警告，實為 ${warnings.join("｜")}`);
});

/* ---------------- 4. 寬鬆匯入：只有編號未填擋列 ---------------- */

check("寬鬆匯入：編號未填唯一擋列；重複編號改為覆蓋不擋其他列（v1.89.30 新檔蓋舊檔）；類別／版次／狀態填錯改警告、仍匯入", () => {
  const rows = [
    H,
    row({ "類別": "照護標準", "編號": "", "名稱": "缺編號" }),
    row({ "類別": "照護標準", "編號": "C-010", "名稱": "重複一" }),
    row({ "類別": "照護標準", "編號": "C-010", "名稱": "重複二" }),
    row({ "類別": "不是五類", "編號": "C-011", "名稱": "類別錯誤" }),
    row({ "類別": "照護標準", "編號": "C-013", "名稱": "版次錯誤", "版次": "第一版" }),
    row({ "類別": "照護標準", "編號": "C-014", "名稱": "狀態錯誤", "狀態": "已核准" }),
  ];
  const { valid, errors, warnings, skipped, overwrites } = lib.parseGuidelineDocImportRows(rows, new Set(), { knownOwnerNames: knownNames });
  assert(valid.length === 4, `應通過 4 列（C-010 覆蓋後只算一筆、類別／版次／狀態錯誤列），實為 ${valid.length} 列`);
  assert(valid[0].code === "C-010", "通過的第一列應為 C-010");
  assert(valid[0].action === "覆蓋" && valid[0].name === "重複二", "同批重複編號應以後一列為準、action 為覆蓋");
  assert(overwrites.length === 1 && overwrites[0].includes("C-010"), `應列覆蓋 1 筆，實為 ${overwrites.join("｜")}`);
  assert(skipped.length === 0, `重複編號不再跳過，skipped 應為空，實為 ${skipped.join("｜")}`);
  assert(valid.find((item) => item.code === "C-011")?.category === "照護標準", "類別不在五類應警告並預設照護標準匯入");
  assert(valid.find((item) => item.code === "C-013")?.version === "v1.0", "版次格式錯應警告並預設 v1.0 匯入");
  assert(valid.find((item) => item.code === "C-014")?.status === "正式", "狀態不在四項應警告並預設正式匯入");
  assert(errors.length === 1 && errors[0].includes("編號未填"), `應只擋編號未填 1 列，實為 ${errors.join("｜")}`);
  assert(warnings.some((w) => w.includes("C-011") && w.includes("不在文件類別清單")), "類別錯誤應列警告");
  assert(warnings.some((w) => w.includes("C-013") && w.includes("版次")), "版次錯誤應列警告");
  assert(warnings.some((w) => w.includes("C-014") && w.includes("狀態")), "狀態錯誤應列警告");
});

check("寬鬆匯入：與庫內已存在編號重複改為覆蓋（v1.89.30），檔內重複以後一列為準", () => {
  const rows = [
    H,
    row({ "類別": "照護標準", "編號": "C-100", "名稱": "庫內重複" }),
    row({ "類別": "照護標準", "編號": "C-101", "名稱": "第一筆" }),
    row({ "類別": "照護標準", "編號": "C-101", "名稱": "檔內重複" }),
  ];
  const { valid, errors, skipped, overwrites } = lib.parseGuidelineDocImportRows(rows, new Set(["C-100"]), { knownOwnerNames: knownNames });
  assert(valid.length === 2, `應通過 2 列（C-100 覆蓋、C-101 覆蓋後只算一筆），實為 ${valid.length} 列`);
  assert(valid.find((item) => item.code === "C-100")?.action === "覆蓋", "庫內重複編號應為覆蓋");
  assert(valid.find((item) => item.code === "C-101")?.name === "檔內重複", "檔內重複編號應以後一列為準");
  assert(errors.length === 0, `應無擋列錯誤，實為 ${errors.join("｜")}`);
  assert(skipped.length === 0, `重複編號不再跳過，skipped 應為空，實為 ${skipped.join("｜")}`);
  assert(overwrites.length === 2, `應列覆蓋 2 筆，實為 ${overwrites.join("｜")}`);
  assert(overwrites[0].includes("已存在") && overwrites[0].includes("C-100"), "庫內重複應註明已存在、將覆蓋舊檔");
  assert(overwrites[1].includes("第 3 列") && overwrites[1].includes("第 4 列") && overwrites[1].includes("重複"), `檔內重複應註明與第幾列重複，實為 ${overwrites[1]}`);
});

check("舊檔 legacy：下次審閱日／適用範圍欄仍讀入、子類不合改警告並清空匯入", () => {
  const oldHeader = ["類別", "編號", "名稱", "負責單位", "負責人", "制定日期", "修訂日期", "審閱日期", "狀態", "子類", "版次", "下次審閱日", "適用範圍", "附件", "修訂摘要"];
  const rows = [
    oldHeader,
    ["照護標準", "C-030", "子類正確", "9B", "廖苡凱", "2024-01-15", "2024-01-15", "2024-01-15", "正式", "專科", "v1.0", "2025-01-15", "全院", "", ""],
    ["照護標準", "C-031", "子類錯誤", "9B", "廖苡凱", "2024-01-15", "2024-01-15", "2024-01-15", "正式", "結構類", "v1.0", "2025-01-15", "全院", "", ""],
  ];
  const { valid, errors, warnings } = lib.parseGuidelineDocImportRows(rows, new Set(), { knownOwnerNames: knownNames });
  assert(valid.length === 2, `兩列皆應通過（子類不合改警告清空），實為 ${valid.length} 列`);
  assert(valid[0].code === "C-030", "通過的第一列應為 C-030");
  assert(valid[0].subCategory === "專科", "舊檔子類應存入模型");
  assert(valid[0].nextReviewDate === "2025-01-15", "舊檔下次審閱日應存入模型");
  assert(valid[0].scope === "全院", "舊檔適用範圍應存入模型");
  assert(valid[1].subCategory === "", "子類不合應清空子類匯入");
  assert(errors.length === 0, `應無擋列錯誤，實為 ${errors.join("｜")}`);
  assert(warnings.length === 1 && warnings[0].includes("不屬於") && warnings[0].includes("C-031"), `子類不合應列警告，實為 ${warnings.join("｜")}`);
});

/* ---------------- 5. 狀態欄 ---------------- */

check("狀態欄四項皆可匯入，buildImportedGuidelineDoc 依列狀態寫入", () => {
  const rows = [
    H,
    row({ "類別": "照護標準", "編號": "C-020", "名稱": "草稿文件", "狀態": "草稿" }),
    row({ "類別": "照護標準", "編號": "C-021", "名稱": "送審文件", "狀態": "送審中" }),
    row({ "類別": "照護標準", "編號": "C-022", "名稱": "廢止文件", "狀態": "廢止" }),
  ];
  const { valid, errors } = lib.parseGuidelineDocImportRows(rows, new Set());
  assert(errors.length === 0, `四項狀態應無錯誤，實為 ${errors.join("｜")}`);
  assert(valid.length === 3, "三列皆應通過");
  const statuses = valid.map((item) => lib.buildImportedGuidelineDoc(item, actor).status);
  assert(eq(statuses, ["草稿", "送審中", "廢止"]), `匯入狀態應依列寫入，實為 ${statuses.join("、")}`);
});

/* ---------------- 6. Word 路徑 ---------------- */

check("Word 新標記（名稱／負責單位／負責人／制定日期／修訂日期／審閱日期／狀態）皆認，回傳含 warnings", () => {
  const text = [
    "編號：護理-腫瘤-3-0040",
    "名稱：Word 新標記文件",
    "類別：照護標準",
    "負責單位：9B",
    "負責人：王小明",
    "制定日期：2024-01-15",
    "修訂日期：2024-02-01",
    "審閱日期：2024-03-01",
    "狀態：草稿",
    "版次：v2.0",
  ].join("\n");
  const { row, error, warnings } = lib.parseGuidelineDocFromWordText(text, "word.docx", new Set(), { knownOwnerNames: knownNames });
  assert(!error, `應無錯誤，實為 ${error}`);
  assert(row, "應解析出列");
  assert(row.name === "Word 新標記文件", `名稱不符，實為 ${row.name}`);
  assert(row.ownerUnit === "9B", `負責單位不符，實為 ${row.ownerUnit}`);
  assert(row.ownerName === "王小明", `負責人不符，實為 ${row.ownerName}`);
  assert(row.announceDate === "2024-01-15", `制定日期不符，實為 ${row.announceDate}`);
  assert(row.lastRevisionDate === "2024-02-01", `修訂日期不符，實為 ${row.lastRevisionDate}`);
  assert(row.lastReviewDate === "2024-03-01", `審閱日期不符，實為 ${row.lastReviewDate}`);
  assert(row.status === "草稿", `狀態應為草稿，實為 ${row.status}`);
  assert(row.version === "v2.0", `版次應為 v2.0，實為 ${row.version}`);
  assert(Array.isArray(warnings), "Word 回傳應含 warnings 陣列");
});

check("Word 缺值／負責人查無此人同樣寬鬆通過並列警告；舊標記仍認", () => {
  const text = [
    "編號：護理-腫瘤-3-0041",
    "主題：Word 舊標記寬鬆文件",
    "類別：照護標準",
    "擬定單位：9B",
    "文件負責人：查無此人",
    "公告日：2024-01-15",
    "版次：v1.0",
  ].join("\n");
  const { row, error, warnings } = lib.parseGuidelineDocFromWordText(text, "word2.docx", new Set(), { knownOwnerNames: knownNames });
  assert(!error, `應無錯誤，實為 ${error}`);
  assert(row, "應解析出列");
  assert(row.name === "Word 舊標記寬鬆文件", "主題舊標記應對到名稱");
  assert(row.ownerUnit === "9B", "擬定單位舊標記應對到負責單位");
  assert(row.announceDate === "2024-01-15", "公告日舊標記應對到制定日期");
  assert(row.status === "正式", "未填狀態應預設正式");
  assert(warnings.length >= 1, "應有警告");
  assert(warnings.some((w) => w.includes("查無此人")), `警告應註明負責人找不到，實為 ${warnings.join("｜")}`);
  assert(warnings.some((w) => w.includes("修訂日期未填") && w.includes("審閱日期未填")), `警告應註明缺的日期，實為 ${warnings.join("｜")}`);
});

check("Word 狀態非法改警告並預設正式匯入（與 Excel 同一套寬鬆邏輯）", () => {
  const text = "編號：護理-腫瘤-3-0042\n\n名稱：狀態錯誤文件\n\n狀態：已核准";
  const { row, error, warnings } = lib.parseGuidelineDocFromWordText(text, "word3.docx", new Set());
  assert(row && row.status === "正式", `狀態非法應警告並預設正式匯入，實為 ${row?.status}`);
  assert(!error, `應無錯誤，實為 ${error}`);
  assert(warnings.some((w) => w.includes("狀態") && w.includes("已核准")), `警告應提到狀態原值，實為 ${warnings.join("｜")}`);
});

/* ---------------- 7. 靜態接線 ---------------- */

check("文件頁匯入結果顯示 warnings（提醒）、載入 users 姓名比對負責人、說明提到狀態欄與寬鬆驗證", () => {
  const page = readFileSync(resolve(ROOT, "src/features/DocumentsPage.tsx"), "utf8");
  assert(page.includes("提醒：{line}"), "匯入結果應顯示 warnings（提醒）");
  assert(page.includes("loadKnownOwnerNames"), "匯入前應載入人員名單姓名");
  assert(page.includes('loadRefCollection("users")'), "人員名單應取自 users 集合");
  assert(page.includes("狀態：草稿／送審中／正式／廢止"), "匯入說明應提到狀態欄選項");
  assert(page.includes("測試期間寬鬆驗證"), "匯入說明應提到測試期間寬鬆驗證");
  // v1.89.30：Excel／Word 兩路共用寫入前比對＋確認後寫入，結果統一顯示新增／覆蓋／警告。
  assert(page.includes("result.warnings.map"), "匯入結果應顯示 warnings（提醒）");
  assert(page.includes("overwritten"), "匯入結果應顯示覆蓋筆數");
  assert(page.includes("確認寫入"), "匯入應經寫入前比對確認後才寫入");
});

console.log(`\nPASS ${pass} checks`);
