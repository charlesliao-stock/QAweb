/**
 * 審核表設定矩陣移除「套用預設」斷言測試（v1.89.59，2026-12-09 使用者回報）：
 * 需求檔 goals/goal/hidden_files/review_form_matrix_remove_apply_default_20261209.md。
 *
 * 使用者回報：關卡名稱欄位旁的「套用預設…」下拉蓋在流程類別與適用類別的
 * 勾選區上面，該欄不需要。修正：把矩陣頁關卡名稱欄的套用預設整個拿掉
 * （每列下拉＋新增列下拉，皆為實際移除、不是隱藏），關卡名稱保持自由文字
 * 可編輯（textarea，進度以 id 識別），150px 欄寬不變。
 *
 * 1. 矩陣頁全文不再出現「套用預設」；頁內不再有 <select>（篩選用
 *    details＋checkboxes，不是 select）。
 * 2. 關卡名稱仍可編輯：每列 textarea＋updateRow 改 group；新增列 textarea
 *    ＋setNewGroup；小樣本：改一列名稱經正規化後名稱還在、id 不變。
 * 3. 排版不變：關卡名稱欄寬 150px、矩陣可橫捲；流程類別／適用類別勾選區保留。
 * 4. 其他頁的套用功能不受影響：審核設定頁「套用公版」仍在；
 *    REVIEW_CONFIRM_ITEMS 常數仍供預設矩陣排序與 wizard 使用。
 * 5. 版號 v1.89.59。
 */
import { createRequire } from "node:module";
import { writeFileSync, readdirSync, readFileSync } from "node:fs";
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
const has = (text, sub, msg) => assert(text.includes(sub), msg ?? `缺少：${sub}`);
const lacks = (text, sub, msg) => assert(!text.includes(sub), msg ?? `不應出現：${sub}`);

const esbuildPackage = readdirSync(resolve(ROOT, "node_modules/.pnpm")).find((entry) =>
  entry.startsWith("esbuild@"),
);
if (!esbuildPackage) throw new Error("pnpm esbuild package not found");
const { build } = await import(
  pathToFileURL(
    resolve(ROOT, "node_modules/.pnpm", esbuildPackage, "node_modules/esbuild/lib/main.js"),
  ).href,
);
writeFileSync(
  "/tmp/review-form-matrix-v18959-test.ts",
  `export { normalizeReviewFormMatrix, REVIEW_CONFIRM_ITEMS } from "${ROOT}/src/lib/documents";\n` +
    `export { buildDefaultReviewFormMatrix } from "${ROOT}/src/lib/reviewFormWizard";\n`,
);
await build({
  entryPoints: ["/tmp/review-form-matrix-v18959-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/review-form-matrix-v18959-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/review-form-matrix-v18959-test.cjs")(
  "/tmp/review-form-matrix-v18959-test.cjs",
);

const read = (rel) => readFileSync(resolve(ROOT, rel), "utf8");
const reviewFormSettingsPage = read("src/features/ReviewFormSettingsPage.tsx");
const reviewSettingsPage = read("src/features/ReviewSettingsPage.tsx");
const reviewCss = read("src/styles/review.css");
const versionTs = read("src/version.ts");
const pkg = JSON.parse(read("package.json"));

/* ---------- 1. 矩陣頁無套用預設 ---------- */
check("1. 矩陣頁無套用預設：全文無「套用預設」字串、頁內無 <select>", () => {
  lacks(reviewFormSettingsPage, "套用預設", "矩陣頁不應再有套用預設文案（每列＋新增列下拉皆已移除）");
  lacks(reviewFormSettingsPage, "套用預設關卡名稱", "每列關卡名稱不應再有套用預設下拉的 aria-label");
  lacks(reviewFormSettingsPage, "新增列套用預設關卡名稱", "新增列不應再有套用預設下拉的 aria-label");
  lacks(reviewFormSettingsPage, "REVIEW_CONFIRM_ITEMS", "矩陣頁不應再引用八群常數作套用預設（常數仍由預設矩陣與 wizard 使用）");
  lacks(reviewFormSettingsPage, "<select", "矩陣頁不應再有任何 <select>（篩選為 details＋checkboxes）");
});

/* ---------- 2. 關卡名稱仍可編輯 ---------- */
check("2. 關卡名稱仍可編輯：每列＋新增列皆為自由文字 textarea，小樣本改名後正規化保留", () => {
  has(reviewFormSettingsPage, "關卡名稱（第 ${draftIndex + 1} 列）", "每列關卡名稱應仍為可編輯輸入框");
  has(
    reviewFormSettingsPage,
    "updateRow(draftIndex, { group: event.target.value })",
    "每列關卡名稱改寫應仍走 updateRow 改 group（自由文字）",
  );
  has(reviewFormSettingsPage, "新增列的關卡名稱", "新增列關卡名稱應仍為可編輯輸入框");
  has(
    reviewFormSettingsPage,
    "setNewGroup(event.target.value)",
    "新增列關卡名稱改寫應仍走 setNewGroup（自由文字）",
  );
  has(reviewFormSettingsPage, "自由文字可改寫", "設定頁應說明關卡名稱自由文字可改寫");
  // 小樣本：把第一列關卡名稱「大綱」改成自訂名稱，正規化後名稱還在、id 不變。
  const renamed = lib.normalizeReviewFormMatrix([
    { id: "outline", group: "自訂關卡名稱", kind: "specific", text: "自訂確認內容。", appliesToCategories: ["專科照護標準"], appliesToFlows: ["制定"], canBeNotApplicable: true },
  ]);
  assert(renamed.length === 1, "改名後應仍保留 1 列");
  assert(renamed[0].id === "outline", "改名後 id 應不變（進度以 id 識別）");
  assert(renamed[0].group === "自訂關卡名稱", "改名後新名稱應保留（存檔重開仍在）");
  // 預設矩陣不受影響：八群常數仍在，預設仍為 26 列。
  assert(lib.REVIEW_CONFIRM_ITEMS.length === 8, "八群常數應仍為 8 群（僅設定頁下拉移除）");
  assert(lib.buildDefaultReviewFormMatrix(["護理指標", "專科照護標準", "作業指導書", "衛教教材", "照護標準(管路)", "護理技術"]).length === 26, "預設矩陣應仍為 26 列");
});

/* ---------- 3. 排版不變 ---------- */
check("3. 排版不變：關卡名稱欄寬 150px、矩陣可橫捲、流程／適用類別勾選區保留", () => {
  has(reviewCss, ".review-form-matrix th:first-child", "CSS 應有關卡名稱欄寬規則");
  has(reviewCss, "width: 150px", "關卡名稱欄寬應仍為 150px");
  has(reviewFormSettingsPage, "table-scroll", "矩陣應仍在可橫捲容器內");
  has(reviewFormSettingsPage, "matrix-checks", "流程類別勾選區應保留");
  has(reviewFormSettingsPage, "REVIEW_FORM_FLOW_KINDS", "流程類別應仍取制定／修訂／廢止常數");
  has(reviewFormSettingsPage, "matrix-group-text", "關卡名稱輸入框樣式應保留");
});

/* ---------- 4. 套用公版已由獨立流程設定取代 ---------- */
// v1.89.63：審核設定頁的公版區已移除；共通流程模板改由獨立「審核流程設定」頁
// 維護，各類在設定負責小組內點「審核流程設定」複製一份再個別設定（v1.89.66 更名）。
check("4. 套用公版已移除：改由獨立審核流程設定＋各類審核流程設定", () => {
  lacks(reviewSettingsPage, "套用公版", "審核設定頁不應再有套用公版功能（v1.89.63 已移除公版區）");
  const flowSettingsPage = read("src/features/ReviewFlowSettingsPage.tsx");
  has(flowSettingsPage, "ApprovalStepsEditor", "獨立審核流程設定頁應有 ApprovalStepsEditor");
  const subCategoryFlowSettings = read("src/features/SubCategoryFlowSettings.tsx");
  has(subCategoryFlowSettings, "審核流程設定", "設定負責小組內應有「審核流程設定」");
});

/* ---------- 5. 版號 ---------- */
check("版號：v1.89.63（src/version.ts 與 package.json 同步）", () => {
  assert(versionTs.includes('VERSION = "1.89.69"'), "src/version.ts 應為 1.89.69");
  assert(pkg.version === "1.89.69", "package.json 應為 1.89.69");
});

console.log(`\nPASS ${pass} checks`);
