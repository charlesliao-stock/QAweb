/**
 * 文件管理子類欄位加回斷言測試（2026-12-05，純函式驗證＋靜態接線，無需 emulator）：
 * 1. 範本表頭 13 欄：類別、子類、編號、名稱、負責單位、負責人、制定日期、修訂日期、
 *    審閱日期、狀態、版次、附件、修訂摘要；範例列對齊、範例子類為專科。
 * 2. 表單子類在類別之後（原位）、選項依類別連動（DOCUMENT_SUBCATEGORIES 對照；
 *    無子類類別下拉停用、值留空）；內頁標題行恢復「類別／子類」後綴。
 * 3. 列表不加子類欄（任務明定）。
 * 4. Excel：子類正確通過、留空通過；不合改警告並清空匯入、無子類類別填了改警告並清空匯入。
 * 5. Word：子類標記直通主解析、不合改警告並清空匯入、無子類類別填了改警告並清空匯入。
 * 6. 修訂 diff 恢復比對類別／子類。
 * 7. 寬鬆驗證開關 DOCUMENT_IMPORT_LENIENT_TEST_MODE 仍為 true，不擅自改開關。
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
  "/tmp/documents-subcategory-test.ts",
  `export { documentImportTemplateRows, parseGuidelineDocImportRows, parseGuidelineDocFromWordText, buildImportedGuidelineDoc, diffGuidelineDoc, emptyGuidelineDoc, DOCUMENT_IMPORT_HEADERS, DOCUMENT_SUBCATEGORIES, DOCUMENT_IMPORT_LENIENT_TEST_MODE } from "${ROOT}/src/lib/documents";\n`,
);
await build({
  entryPoints: ["/tmp/documents-subcategory-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/documents-subcategory-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/documents-subcategory-test.cjs")("/tmp/documents-subcategory-test.cjs");

const H = [...lib.DOCUMENT_IMPORT_HEADERS];
const page = readFileSync(resolve(ROOT, "src/features/DocumentsPage.tsx"), "utf8");
const actor = { id: "A1", name: "幹事" };

/** 依表頭順序組一列（未指定的欄留空）。 */
function row(values) {
  return H.map((header) => values[header] ?? "");
}

/* ---------------- 1. 範本表頭與範例列 ---------------- */

check("範本表頭 13 欄：類別、子類、編號、名稱、負責單位、負責人、制定日期、修訂日期、審閱日期、狀態、版次、附件、修訂摘要", () => {
  const expected = ["類別", "子類", "編號", "名稱", "負責單位", "負責人", "制定日期", "修訂日期", "審閱日期", "狀態", "版次", "附件", "修訂摘要"];
  assert(eq(H, expected), `表頭應為 ${expected.join("／")}，實為 ${H.join("／")}`);
  const template = lib.documentImportTemplateRows();
  assert(template.length === 2, "範本應為表頭＋一列範例");
  assert(template[1].length === template[0].length, "範例列欄數應與表頭一致");
  const example = Object.fromEntries(template[0].map((header, i) => [header, template[1][i]]));
  assert(example["類別"] === "照護標準", `範例類別應為照護標準，實為 ${example["類別"]}`);
  assert(example["子類"] === "專科", `範例子類應為專科，實為 ${example["子類"]}`);
  assert(example["編號"] === "護理-腫瘤-3-0029", `範例編號不符，實為 ${example["編號"]}`);
  assert(example["版次"] === "v1.0", `範例版次應為 v1.0，實為 ${example["版次"]}`);
});

/* ---------------- 2. 表單位置與連動、內頁後綴 ---------------- */

check("子類對照：三類有子類、兩類無子類", () => {
  const subs = lib.DOCUMENT_SUBCATEGORIES;
  assert(eq(subs["照護標準"], ["專科", "技術", "管路"]), "照護標準子類應為專科／技術／管路");
  assert(eq(subs["護理指標"], ["結構類", "過程類", "結果類"]), "護理指標子類應為結構類／過程類／結果類");
  assert(eq(subs["衛教教材"], ["書面", "影音", "電子書"]), "衛教教材子類應為書面／影音／電子書");
  assert(eq(subs["護理技術"], []), "護理技術應無子類");
  assert(eq(subs["作業指導書"], []), "作業指導書應無子類");
});

check("表單子類在類別之後、擬定單位之前；選項依類別連動（管理端設定＋預設 fallback），無子類時停用；舊值保留", () => {
  const categoryIdx = page.indexOf('<label className="form-field">文件類別');
  const subIdx = page.indexOf('<label className="form-field">子類');
  const unitIdx = page.indexOf('<label className="form-field">擬定單位');
  assert(categoryIdx >= 0 && subIdx > categoryIdx, "表單應有子類欄位，且在類別之後");
  assert(unitIdx > subIdx, "子類欄位應在擬定單位之前");
  assert(page.includes("effectiveSubCategories[draft.category]"), "子類選項應依生效對照（管理端設定＋預設 fallback）取 draft.category");
  assert(page.includes("formSubCategories"), "表單應以 formSubCategories 呈現選項（含舊值保留）");
  assert(page.includes("disabled={subCategories.length === 0 && !draft.subCategory}"), "無子類類別且無舊值時子類下拉應停用");
  assert(page.includes('<option value="">（無子類）</option>'), "子類下拉應有（無子類）留空選項");
  assert(page.includes("（舊值，不在現行清單）"), "舊子類值不在清單時應標示舊值保留、不靜默清空");
  // v1.89.50：類別下拉改為畫面六類標籤；切換時以標籤對應的底層（類別，子類）為準
  //（無自帶子類的標籤重置為空，例如專科照護標準→專科）。
  assert(page.includes("documentCategoryTarget(event.target.value)"), "切換類別時應以標籤對應到底層（類別，子類）");
  assert(page.includes("labelForDocumentCategory(draft.category, draft.subCategory)"), "類別下拉值應為畫面標籤（底層類別／子類對應顯示）");
});

check("內頁標題行恢復類別／子類後綴；匯入說明文字含子類欄序", () => {
  assert(page.includes("selected.subCategory ? `／${selected.subCategory}` : \"\""), "內頁標題應顯示類別／子類後綴");
  assert(page.includes("欄位依序為類別、子類、編號"), "匯入說明應列出類別、子類、編號的欄位順序");
});

/* ---------------- 3. 列表加類別欄（2026-12-07 定案 Q1 A，推翻本檔與 v1.89.27 的「子類」欄） ----------------
 * 2026-12-07：文件清單「子類」欄改為文件大類「類別」欄並移至第一欄（可排序、空值 —）；
 * 子類仍留在資料模型／篩選器／表單／匯入，不再是清單欄位。 */

check("列表加類別欄（第一欄）", () => {
  assert(page.includes('SortTh label="類別" k="category"'), "列表第一欄應為可排序的「類別」欄");
  assert(!page.includes('SortTh label="子類"'), "列表不應再有「子類」欄");
  assert(page.includes('{item.category || "—"}'), "列表類別空值應顯示 —");
});

/* ---------------- 4. Excel 子類驗證 ---------------- */

check("Excel：子類正確通過、留空通過；不合改警告並清空匯入、無子類類別填了改警告並清空匯入", () => {
  const rows = [
    H,
    row({ "類別": "照護標準", "子類": "專科", "編號": "C-200", "名稱": "子類正確" }),
    row({ "類別": "照護標準", "子類": "", "編號": "C-201", "名稱": "子類留空" }),
    row({ "類別": "護理指標", "子類": "過程類", "編號": "C-202", "名稱": "指標子類正確" }),
    row({ "類別": "照護標準", "子類": "結構類", "編號": "C-203", "名稱": "子類不合" }),
    row({ "類別": "護理技術", "子類": "專科", "編號": "C-204", "名稱": "無子類卻填了" }),
  ];
  const { valid, errors, warnings } = lib.parseGuidelineDocImportRows(rows, new Set());
  assert(valid.length === 5, `五列皆應通過（子類不合改警告清空），實為 ${valid.length} 列`);
  assert(valid[0].subCategory === "專科", "通過列的子類應存入模型");
  assert(valid[1].subCategory === "", "留空的子類應為空字串");
  assert(valid[3].subCategory === "", "子類不合應清空子類匯入");
  assert(valid[4].subCategory === "", "無子類類別填了子類應清空子類匯入");
  assert(errors.length === 0, `應無擋列錯誤，實為 ${errors.join("｜")}`);
  assert(warnings.some((w) => w.includes("C-203") && w.includes("結構類") && w.includes("不屬於")), "子類不合應列警告並說明不屬於該類別");
  assert(warnings.some((w) => w.includes("C-204") && w.includes("護理技術") && w.includes("無子類")), "無子類類別填子類應列警告");
  const doc = lib.buildImportedGuidelineDoc(valid[0], actor);
  assert(doc.subCategory === "專科", "匯入建檔應保留子類");
});

/* ---------------- 5. Word 子類標記 ---------------- */

check("Word：子類標記直通主解析；不合改警告並清空匯入、無子類類別填了改警告並清空匯入", () => {
  const ok = lib.parseGuidelineDocFromWordText(
    ["編號：護理-腫瘤-3-0200", "主題：Word 子類正確", "類別：照護標準", "子類：專科"].join("\n"),
    "ok.docx",
    new Set(),
  );
  assert(!ok.error && !ok.skipped, `應無錯誤與跳過，實為 ${ok.error}${ok.skipped}`);
  assert(ok.row && ok.row.subCategory === "專科", `Word 子類應直通存入，實為 ${ok.row?.subCategory}`);
  const bad = lib.parseGuidelineDocFromWordText(
    ["編號：護理-腫瘤-3-0201", "主題：Word 子類錯誤", "類別：照護標準", "子類：結構類"].join("\n"),
    "bad.docx",
    new Set(),
  );
  assert(bad.row && bad.row.subCategory === "" && !bad.error, `Word 子類不合應警告並清空匯入，實為 row=${bad.row?.subCategory} error=${bad.error}`);
  assert(bad.warnings.some((w) => w.includes("不屬於")), `Word 子類不合應列警告，實為 ${bad.warnings.join("｜")}`);
  const noSub = lib.parseGuidelineDocFromWordText(
    ["編號：護理-腫瘤-3-0202", "主題：Word 無子類卻填", "類別：護理技術", "子類：專科"].join("\n"),
    "nosub.docx",
    new Set(),
  );
  assert(noSub.row && noSub.row.subCategory === "" && !noSub.error, `無子類類別填子類應警告並清空匯入，實為 row=${noSub.row?.subCategory} error=${noSub.error}`);
  assert(noSub.warnings.some((w) => w.includes("無子類")), `無子類類別填子類應列警告，實為 ${noSub.warnings.join("｜")}`);
});

/* ---------------- 6. diff 恢復比對子類 ---------------- */

check("修訂 diff 恢復比對類別／子類", () => {
  const oldDoc = { ...lib.emptyGuidelineDoc(), id: "t1", code: "C-205", name: "甲", category: "照護標準", subCategory: "專科" };
  const changed = { ...oldDoc, subCategory: "技術" };
  const lines = lib.diffGuidelineDoc(oldDoc, changed);
  assert(lines.length === 1 && lines[0].includes("照護標準／專科") && lines[0].includes("照護標準／技術"), `只改子類 diff 應有一行類別／子類，實為 ${lines.join("｜")}`);
  const same = lib.diffGuidelineDoc(oldDoc, { ...oldDoc });
  assert(same.length === 0, "未改動時 diff 應為空");
});

/* ---------------- 7. 寬鬆開關不動 ---------------- */

check("寬鬆驗證開關仍為 true（不擅自改開關）", () => {
  assert(lib.DOCUMENT_IMPORT_LENIENT_TEST_MODE === true, "DOCUMENT_IMPORT_LENIENT_TEST_MODE 應仍為 true");
});

console.log(`\nPASS ${pass} checks`);
