/**
 * 審核表設定矩陣調整斷言測試（v1.89.58，2026-12-09 使用者定案 6 點＋Q1–Q6
 * ＋追加「關卡名稱也要能夠編輯」）：
 * 需求檔 goals/goal/hidden_files/review_form_matrix_adjust_20261209.md。
 *
 * 1. 關卡名稱欄寬固定 150px（換行顯示、不截斷），確認內容欄不被擠掉、矩陣可橫捲。
 * 2. 適用對象來源動態（文件管理設定類別＋「指標」即護理指標＋「共通項目」）；
 *    已刪類別標籤保留不靜默消失；「作業標準」不再自動附加。
 * 3. 共通項目列（kind=common）自動適用全部類別；建案解析取聯集。
 * 4. 指標管理頁修訂／廢止／審閱走同一套矩陣解析（制定不走審查表案，既有流程）。
 * 5. 上下移動以整個項目（父項＋子項目）為單位；篩選狀態下以可見列相對順序移動。
 * 6. 子項目：繼承父項適用類別／流程、計進度、可勾不適用、縮排 4em。
 * 7. 更名：矩陣表頭「是否可不適用」；wizard 不適用勾選明確可見。
 * 8. 篩選：流程＋適用類別兩個下拉皆可多選；篩選狀態下可編輯與調整上下。
 * 9. 關卡名稱可編輯：自由文字、快照存當時名稱、進度以 id 識別、重名以 id 區分。
 * 10. 版號 v1.89.58。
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
  "/tmp/review-form-matrix-v18958-test.ts",
  `export { DEFAULT_DOCUMENT_APPROVAL_SETTINGS, normalizeDocumentApprovalSettings, normalizeReviewFormMatrix, normalizeReviewCheckItemSetting, normalizeReviewFormCheckSubItems, resolveReviewFormMatrixItems, resolveReviewFormMatrixCategoryLabels, resolveReviewFormMatrixDefaultLabels, filterReviewFormMatrixRows, reviewFormMatrixRowMatchesFilter, moveReviewFormMatrixRow, MATRIX_COMMON_CATEGORY_LABEL, MATRIX_INDICATOR_CATEGORY_LABEL, labelsForLegacyReviewFormKey, resolveDocumentCategories, DEFAULT_DOCUMENT_CATEGORY_LABELS, REVIEW_FORM_FLOW_KINDS, REVIEW_CONFIRM_ITEMS, REQUIRED_REVIEW_CHECK_ITEM_IDS, cloneTemplateSteps, V4_REVISION_TEMPLATE_STEPS, V4_ABOLISH_TEMPLATE_STEPS, emptyGuidelineDoc } from "${ROOT}/src/lib/documents";\n` +
    `export { WORD_REVIEW_FORM_TEMPLATES, resolveWordReviewFormTemplate, resolveEffectiveReviewCheckItems, buildDefaultReviewFormMatrix, normalizeReviewCheckItems, flattenConfirmProgressUnits, computeWizardProgress, REQUIRED_CHECK_ITEM_IDS } from "${ROOT}/src/lib/reviewFormWizard";\n` +
    `export { buildReviewCase, buildReviewCaseForDoc, buildReviewCaseForIndicator, normalizeReviewCase } from "${ROOT}/src/lib/reviewCases";\n`,
);
await build({
  entryPoints: ["/tmp/review-form-matrix-v18958-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/review-form-matrix-v18958-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/review-form-matrix-v18958-test.cjs")(
  "/tmp/review-form-matrix-v18958-test.cjs",
);

const read = (rel) => readFileSync(resolve(ROOT, rel), "utf8");
const reviewFormSettingsPage = read("src/features/ReviewFormSettingsPage.tsx");
const myReviewPage = read("src/features/MyReviewPage.tsx");
const indicatorOverviewPage = read("src/features/IndicatorOverviewPage.tsx");
const documentsPage = read("src/features/DocumentsPage.tsx");
const reviewCss = read("src/styles/review.css");
const capaCss = read("src/features/capa/capa.css");
const versionTs = read("src/version.ts");
const pkg = JSON.parse(read("package.json"));

const LABELS = ["護理指標", "專科照護標準", "作業指導書", "衛教教材", "照護標準(管路)", "護理技術"];
const actor = { id: "900001", name: "測試管理員" };
function makeDoc() {
  return {
    ...lib.emptyGuidelineDoc(),
    category: "照護標準",
    subCategory: "專科",
    status: "正式",
    code: "DOC-001",
    name: "測試文件",
    version: "v1.0",
  };
}
function makeIndicator() {
  return {
    id: "IND-001",
    code: "3-0001",
    name: "測試指標",
    version: "v1.0",
    status: "啟用",
    groupId: "g1",
    reviewWorkGroupId: "wg1",
    subCategory: "結構類",
  };
}
function scopeOf() {
  return { leaderIds: ["1002"], leaderNames: ["張組長"], convenerIds: ["1003"] };
}
function confirmStepOf(progress) {
  return progress.steps.find((step) => step.id === "confirm");
}

/* ---------- 1. 欄寬 150px、換行不截斷、矩陣可橫捲 ---------- */
check("1. 欄寬：關卡名稱欄固定 150px、長名稱換行不截斷、確認內容欄不被擠掉、矩陣可橫捲", () => {
  has(reviewCss, ".review-form-matrix th:first-child", "CSS 應有關卡名稱欄寬規則");
  has(reviewCss, "width: 150px", "關卡名稱欄寬應為 150px");
  has(reviewCss, ".review-form-matrix .matrix-group-text", "CSS 應有關卡名稱輸入框寬度規則");
  const groupRuleStart = reviewCss.indexOf(".review-form-matrix .matrix-group-text");
  const groupRule = reviewCss.slice(groupRuleStart, reviewCss.indexOf("}", groupRuleStart));
  assert(!groupRule.includes("text-overflow: ellipsis"), "關卡名稱欄不應設截斷（ellipsis）");
  assert(!groupRule.includes("white-space: nowrap"), "關卡名稱欄不應禁止換行");
  has(reviewFormSettingsPage, "matrix-group-text", "關卡名稱欄應為可換行輸入框（textarea）");
  has(reviewFormSettingsPage, "<textarea", "關卡名稱應為 textarea（長名稱換行顯示）");
  lacks(reviewFormSettingsPage, "關卡名稱（第 ${index + 1} 列）", "不應再有舊版以 select 為主的寫法殘留");
  has(reviewCss, ".review-form-matrix .matrix-text", "確認內容欄應保留");
  has(reviewCss, "min-width: 320px", "確認內容欄 min-width 320px 應保留（不被擠掉）");
  has(reviewCss, ".review-form-matrix {\n  min-width: 1080px;", "矩陣表應維持 min-width（窄螢幕橫捲）");
  has(reviewFormSettingsPage, "table-scroll", "矩陣應在可橫捲容器內");
  // 12 字關卡名稱「圖／照片／影片／音樂來源」在 150px 內換行：textarea 會換行，無截斷規則。
  assert("圖／照片／影片／音樂來源".length === 12, "測試前提：該名稱為 12 字");
});

/* ---------- 2. 適用來源動態＋已刪標籤保留 ---------- */
check("2. 適用來源動態：文件類別動態＋指標（護理指標，不另建標籤）＋共通項目；已刪標籤保留", () => {
  const labels = lib.resolveReviewFormMatrixCategoryLabels({ categories: ["自訂類別A", "護理指標", "衛教教材"] });
  assert(eq(labels, ["自訂類別A", "護理指標", "衛教教材", "共通項目"]), `自訂類別應反映，指標不重複，共通項目在尾，實際 ${labels.join("、")}`);
  const withoutIndicator = lib.resolveReviewFormMatrixCategoryLabels({ categories: ["自訂類別A"] });
  assert(withoutIndicator.includes("護理指標"), "文件類別移除護理指標時，指標選項仍應補上（指標建案才有目標可勾）");
  assert(!labels.includes("作業標準"), "「作業標準」不應再自動附加");
  assert(lib.MATRIX_INDICATOR_CATEGORY_LABEL === "護理指標", "「指標」即護理指標標籤，不另建重複標籤");
  assert(lib.MATRIX_COMMON_CATEGORY_LABEL === "共通項目", "共通項目選項常數應為「共通項目」");
  has(reviewFormSettingsPage, "resolveReviewFormMatrixCategoryLabels", "設定頁適用選項應走動態解析");
  lacks(reviewFormSettingsPage, "EXTRA_MATRIX_CATEGORY", "設定頁不應再有寫死的作業標準附加常數");
  // 預設矩陣：6 類標籤 → 26 列（v1.89.57 的 27 列含作業標準專屬列，v1.89.58 不再自動附加）。
  const matrix = lib.buildDefaultReviewFormMatrix(LABELS);
  assert(matrix.length === 26, `預設矩陣應為 26 列（無作業標準專屬列），實際 ${matrix.length} 列`);
  assert(!matrix.some((r) => r.id === "outline-qc"), "預設矩陣不應再有品管大綱列（作業標準專屬）");
  const fontGeneral = matrix.filter((r) => r.id === "font")[0];
  assert(!fontGeneral.appliesToCategories.includes("作業標準"), "字型一般版不應再適用作業標準");
  // 已刪類別標籤：正規化保留，不靜默消失；設定頁標示。
  const [stale] = lib.normalizeReviewFormMatrix([
    { id: "x", group: "大綱", kind: "specific", text: "t", appliesToCategories: ["作業標準"], appliesToFlows: ["制定"] },
  ]);
  assert(eq(stale.appliesToCategories, ["作業標準"]), "已刪類別標籤正規化時應保留");
  has(reviewFormSettingsPage, "已刪除類別", "設定頁應標示已刪除類別（不靜默消失）");
  has(reviewFormSettingsPage, "仍保留，不會靜默消失", "設定頁應說明已刪標籤仍保留");
});

/* ---------- 3. 共通自動適用 ---------- */
check("3. 共通自動適用：kind=common 列自動適用全部類別，解析取聯集、同 id 第一列優先", () => {
  const settings = {
    reviewFormMatrix: lib.normalizeReviewFormMatrix([
      { id: "specific-1", group: "大綱", kind: "specific", text: "專科專屬。", appliesToCategories: ["專科照護標準"], appliesToFlows: ["制定", "修訂", "廢止"], canBeNotApplicable: true },
      { id: "common-1", group: "內容", kind: "common", text: "共通項目文字。", appliesToCategories: [], appliesToFlows: ["制定", "修訂", "廢止"], canBeNotApplicable: false },
      { id: "common-1", group: "內容", kind: "common", text: "共通項目另一版文字。", appliesToCategories: ["衛教教材"], appliesToFlows: ["修訂"], canBeNotApplicable: false },
      { id: "edu-only", group: "字型", kind: "specific", text: "衛教專用。", appliesToCategories: ["衛教教材"], appliesToFlows: ["修訂"], canBeNotApplicable: true },
    ]),
  };
  const specialty = lib.resolveReviewFormMatrixItems(settings, "照護標準", "專科", "修訂");
  assert(specialty && eq(specialty.map((i) => i.id), ["specific-1", "common-1"]), "專科／修訂應解析到專屬列＋共通列（聯集，矩陣順）");
  assert(specialty[1].text === "共通項目文字。", "同 id 多列時第一列優先");
  const edu = lib.resolveReviewFormMatrixItems(settings, "衛教教材", "", "修訂");
  assert(edu && eq(edu.map((i) => i.id), ["common-1", "edu-only"]), "衛教／修訂應解析到共通列＋衛教專屬列");
  // 無獨立標籤的子類（技術）：specific 列比對不到，但共通列仍自動適用，不回 null。
  const tech = lib.resolveReviewFormMatrixItems(settings, "照護標準", "技術", "修訂");
  assert(tech && eq(tech.map((i) => i.id), ["common-1"]), "技術子類應解析到共通列（不再因無標籤回 null）");
  // 全是 specific 且無命中時才回 null（走舊值／Word 預設）。
  const none = lib.resolveReviewFormMatrixItems(
    { reviewFormMatrix: [{ id: "s", group: "大綱", kind: "specific", text: "t", appliesToCategories: ["衛教教材"], appliesToFlows: ["修訂"], canBeNotApplicable: true }] },
    "照護標準", "專科", "修訂",
  );
  assert(none === null, "無共通列且無命中時應回 null");
  // 流程過濾仍對共通列生效。
  const abolish = lib.resolveReviewFormMatrixItems(settings, "照護標準", "專科", "廢止");
  assert(abolish && eq(abolish.map((i) => i.id), ["specific-1", "common-1"]), "廢止應解析到流程含廢止的專屬列＋共通列");
});

/* ---------- 4. 指標頁走審核表 ---------- */
check("4. 指標頁走審核表：修訂／廢止／審閱共用同一套矩陣解析；建案快照含矩陣文字", () => {
  has(indicatorOverviewPage, "resolveEffectiveReviewCheckItems(", "指標建案應呼叫矩陣解析");
  has(indicatorOverviewPage, 'resolveEffectiveReviewCheckItems(\n      settings,\n      "護理指標",', "指標建案應以「護理指標」類別解析矩陣");
  has(indicatorOverviewPage, "row.subCategory,\n      kind,", "指標建案應傳子類與流程 kind 解析矩陣");
  has(documentsPage, "resolveEffectiveReviewCheckItems(settings, item.category, item.subCategory, kind)", "文件建案應傳 kind 解析矩陣（對照）");
  const settings = {
    templates: {},
    reviewFormMatrix: lib.normalizeReviewFormMatrix([
      { id: "ind-specific", group: "大綱", kind: "specific", text: "指標專屬確認。", appliesToCategories: ["護理指標"], appliesToFlows: ["修訂"], canBeNotApplicable: true },
      { id: "content", group: "內容", kind: "common", text: "內容正確、簡潔、流暢。", appliesToCategories: [], appliesToFlows: ["制定", "修訂", "廢止"], canBeNotApplicable: false },
    ]),
  };
  const items = lib.resolveEffectiveReviewCheckItems(settings, "護理指標", "結構類", "修訂");
  assert(items.some((i) => i.id === "ind-specific"), "指標／修訂應解析到指標專屬列");
  assert(items.some((i) => i.id === "content"), "指標／修訂應解析到共通列（自動適用）");
  const built = lib.buildReviewCaseForIndicator(
    makeIndicator(),
    "修訂",
    { revisionContent: "理由", abolishReason: "", submitNote: "", impactScope: "", alternativeDoc: "", revisionDiff: [] },
    lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS),
    scopeOf(),
    actor,
    [],
    { flowVersion: "v4", checkItems: items },
  );
  assert(built.ok, "指標修訂建案應成功");
  assert(built.reviewCase.checkItems.some((i) => i.id === "ind-specific" && i.text === "指標專屬確認。"), "指標修訂案快照應含矩陣文字");
  const abolished = lib.buildReviewCaseForIndicator(
    makeIndicator(),
    "廢止",
    { revisionContent: "", abolishReason: "理由", submitNote: "", impactScope: "", alternativeDoc: "", revisionDiff: [] },
    lib.cloneTemplateSteps(lib.V4_ABOLISH_TEMPLATE_STEPS),
    scopeOf(),
    actor,
    [],
    { flowVersion: "v4", checkItems: lib.resolveEffectiveReviewCheckItems(settings, "護理指標", "結構類", "廢止") },
  );
  assert(abolished.ok, "指標廢止建案應成功");
  assert(abolished.reviewCase.checkItems.some((i) => i.id === "content"), "指標廢止案快照應含共通列（流程含廢止）");
  assert(!abolished.reviewCase.checkItems.some((i) => i.id === "ind-specific"), "指標廢止案快照不應含只修訂的專屬列");
  // 指標「制定」不走審查表案（既有流程，buildReviewCaseForIndicator 擋下），矩陣解析本身仍支援制定。
  const createRejected = lib.buildReviewCaseForIndicator(
    makeIndicator(), "制定",
    { revisionContent: "", abolishReason: "", submitNote: "", impactScope: "", alternativeDoc: "", revisionDiff: [] },
    lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS), scopeOf(), actor, [],
    { flowVersion: "v4", checkItems: items },
  );
  assert(!createRejected.ok, "指標制定不走審查表案（既有流程，建案應擋下）");
  const createItems = lib.resolveEffectiveReviewCheckItems(settings, "護理指標", "結構類", "制定");
  assert(createItems.some((i) => i.id === "content"), "矩陣解析本身支援制定流程（共通列命中）");
});

/* ---------- 5. 上下移動整塊 ---------- */
check("5. 上下移動：整個項目（父項＋子項目）一起移動；篩選狀態下以可見列相對順序移動", () => {
  const rows = lib.normalizeReviewFormMatrix([
    { id: "a", group: "大綱", kind: "specific", text: "A", appliesToCategories: ["專科照護標準"], appliesToFlows: ["制定"], subItems: [{ id: "a-s1", text: "A 子項", canBeNotApplicable: true }] },
    { id: "b", group: "編排", kind: "specific", text: "B", appliesToCategories: ["衛教教材"], appliesToFlows: ["修訂"] },
    { id: "c", group: "內容", kind: "common", text: "C", appliesToCategories: [], appliesToFlows: ["廢止"] },
  ]);
  const moved = lib.moveReviewFormMatrixRow(rows, 0, 1);
  assert(eq(moved.map((r) => r.id), ["b", "a", "c"]), "下移一列應與下一列交換");
  assert(moved[1].subItems?.[0]?.id === "a-s1", "子項目應跟著父項一起移動");
  const movedUp = lib.moveReviewFormMatrixRow(rows, 2, 1);
  assert(eq(movedUp.map((r) => r.id), ["a", "c", "b"]), "上移一列應與上一列交換");
  assert(lib.moveReviewFormMatrixRow(rows, 0, 0) === rows, "原地移動應回傳原陣列");
  assert(lib.moveReviewFormMatrixRow(rows, 0, 5) === rows, "越界移動應回傳原陣列");
  // 篩選狀態：只看流程「制定」＋「廢止」的列（可見 a、c），b 未篩出；c 上移應與 a 交換，b 位置不動。
  const filter = { flows: ["制定", "廢止"], categories: [] };
  const visible = rows.map((row, index) => ({ row, index })).filter(({ row }) => lib.reviewFormMatrixRowMatchesFilter(row, filter)).map(({ index }) => index);
  assert(eq(visible, [0, 2]), "制定／廢止篩選應只看見 a、c 兩列");
  const afterFilteredMove = lib.moveReviewFormMatrixRow(rows, visible[1], visible[0]);
  assert(eq(afterFilteredMove.map((r) => r.id), ["c", "a", "b"]), "篩選狀態下 c 上移應排到可見的 a 之前，b 仍在最後（相對順序不變）");
  has(reviewFormSettingsPage, "上移", "設定頁每列應有上移按鈕");
  has(reviewFormSettingsPage, "下移", "設定頁每列應有下移按鈕");
  has(reviewFormSettingsPage, "moveReviewFormMatrixRow", "設定頁應走矩陣移動純函式");
  lacks(reviewFormSettingsPage, "drag", "移動應走上移／下移按鈕，不用拖曳");
});

/* ---------- 6. 子項目 ---------- */
check("6. 子項目：繼承父項適用類別／流程、計進度、可勾不適用、縮排 4em、建案快照含子項目", () => {
  // 正規化：空文字／重複 id 捨棄。
  const subs = lib.normalizeReviewFormCheckSubItems([
    { id: "s1", text: "子項一", canBeNotApplicable: true },
    { id: "s2", text: "   ", canBeNotApplicable: true },
    { id: "s1", text: "重複 id", canBeNotApplicable: true },
    { id: "s3", text: "子項三" },
  ]);
  assert(eq(subs.map((s) => s.id), ["s1", "s3"]), "子項目應捨棄空文字與重複 id");
  assert(subs[1].canBeNotApplicable === true, "子項目開關未填預設可勾");
  // 解析：子項目跟著父項快照。
  const settings = {
    reviewFormMatrix: lib.normalizeReviewFormMatrix([
      { id: "a", group: "大綱", kind: "specific", text: "A", appliesToCategories: ["專科照護標準"], appliesToFlows: ["修訂"], canBeNotApplicable: true, subItems: [{ id: "a-s1", text: "A 子項", canBeNotApplicable: true }] },
      { id: "b", group: "內容", kind: "common", text: "B", appliesToCategories: [], appliesToFlows: ["修訂"], canBeNotApplicable: true },
    ]),
  };
  const items = lib.resolveReviewFormMatrixItems(settings, "照護標準", "專科", "修訂");
  assert(items[0].subItems?.[0]?.id === "a-s1", "解析結果應含子項目");
  assert(items[1].subItems === undefined, "無子項目的列解析後不應憑空產生子項目");
  // 建案快照含子項目；舊案無子項目欄位相容（正規化後無子項目，進度只計父項）。
  const built = lib.buildReviewCaseForDoc(
    makeDoc(), "修訂",
    { revisionContent: "理由", abolishReason: "", submitNote: "", impactScope: "", alternativeDoc: "", revisionDiff: [] },
    lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS), scopeOf(), actor, [],
    { flowVersion: "v4", checkItems: lib.resolveEffectiveReviewCheckItems(settings, "照護標準", "專科", "修訂") },
  );
  assert(built.ok, "含子項目的建案應成功");
  assert(built.reviewCase.checkItems.some((i) => i.id === "a" && i.subItems?.[0]?.id === "a-s1"), "建案快照應含子項目");
  const oldCaseItems = lib.normalizeReviewCheckItems([{ id: "a", group: "大綱", kind: "specific", text: "A", canBeNotApplicable: true }]);
  assert(oldCaseItems[0].subItems === undefined, "舊案無子項目欄位應相容（視為無子項目）");
  assert(lib.flattenConfirmProgressUnits(oldCaseItems).length === 1, "舊案進度單位只計父項");
  // 進度：父項＋2 子項＝3 單位（v4）；勾選／不適用皆計；關掉不適用的子項勾了不算。
  const fields = [
    { id: "a", group: "大綱", kind: "specific", text: "A", canBeNotApplicable: true, subItems: [
      { id: "a-s1", text: "A 子項一", canBeNotApplicable: true },
      { id: "a-s2", text: "A 子項二", canBeNotApplicable: false },
    ] },
  ];
  const template = lib.resolveWordReviewFormTemplate("照護標準");
  const reviewCase = lib.buildReviewCaseForDoc(
    { ...makeDoc(), status: "草稿" }, "制定",
    { revisionContent: "理由", abolishReason: "", submitNote: "", impactScope: "", alternativeDoc: "", revisionDiff: [] },
    lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS), scopeOf(), actor, [],
    { flowVersion: "v4", checkItems: fields },
  ).reviewCase;
  const progressOf = (checklist) =>
    confirmStepOf(lib.computeWizardProgress({ reviewCase, template, fields, checklist, publicSignature: null, subCategory: "專科" }));
  assert(progressOf([]).total === 3, "確認事項總數應含父項＋2 子項＝3");
  assert(progressOf([{ id: "a", checked: true, notApplicable: false }]).done === 1, "只勾父項應完成 1 項");
  assert(progressOf([
    { id: "a", checked: true, notApplicable: false },
    { id: "a-s1", checked: false, notApplicable: true },
  ]).done === 2, "子項勾不適用應算完成");
  assert(progressOf([
    { id: "a-s2", checked: false, notApplicable: true },
  ]).done === 0, "關掉不適用的子項勾不適用不應算完成");
  assert(progressOf([
    { id: "a", checked: true, notApplicable: false },
    { id: "a-s1", checked: true, notApplicable: false },
    { id: "a-s2", checked: true, notApplicable: false },
  ]).pct === 100, "父項＋子項全勾應為 100%");
  // 縮排 4em：設定頁與送審呈現都要。
  has(reviewCss, ".review-form-matrix .matrix-subitems", "設定頁子項目區塊應有樣式");
  has(reviewCss, "margin-left: 4em", "設定頁子項目應往右偏 4em");
  has(capaCss, ".review-wizard-subcheck", "送審呈現子項目應有樣式");
  assert(capaCss.includes(".review-wizard-subcheck{margin-left:4em}"), "送審呈現子項目應往右偏 4em");
  has(myReviewPage, "review-wizard-subcheck", "wizard 應以縮排樣式呈現子項目");
  has(myReviewPage, "field.subItems", "wizard 應讀取快照的子項目");
  has(reviewFormSettingsPage, "＋新增子項目", "設定頁應可新增子項目");
  has(reviewFormSettingsPage, "子項目是否可不適用", "設定頁子項目應有可不適用開關");
});

/* ---------- 7. 更名「是否可不適用」 ---------- */
check("7. 更名：矩陣表頭為「是否可不適用」；wizard 不適用勾選明確可見", () => {
  has(reviewFormSettingsPage, "<th>是否可不適用</th>", "矩陣表頭應為「是否可不適用」");
  lacks(reviewFormSettingsPage, "<th>是否不適用</th>", "矩陣表頭不應再是舊名「是否不適用」");
  has(reviewFormSettingsPage, "是否可不適用（第", "是否可不適用 aria-label 應一併更名");
  has(myReviewPage, "不適用", "wizard 應有明確可見的不適用勾選按鈕（不只進度文字）");
  has(myReviewPage, "取消不適用", "wizard 不適用勾選應可取消");
  // 子項目也有不適用按鈕（見第 6 項進度斷言；此處再確認呈現）。
  const subBlock = myReviewPage.slice(myReviewPage.indexOf("review-wizard-subcheck"));
  assert(subBlock.slice(0, 2000).includes("不適用"), "子項目列也應有不適用勾選");
});

/* ---------- 8. 篩選多選 ---------- */
check("8. 篩選多選：流程＋適用類別皆可多選；篩選狀態下可編輯、調整上下", () => {
  const rows = lib.normalizeReviewFormMatrix([
    { id: "a", group: "大綱", kind: "specific", text: "A", appliesToCategories: ["專科照護標準"], appliesToFlows: ["制定"] },
    { id: "b", group: "內容", kind: "common", text: "B", appliesToCategories: [], appliesToFlows: ["修訂"] },
    { id: "c", group: "字型", kind: "specific", text: "C", appliesToCategories: ["衛教教材"], appliesToFlows: ["廢止"] },
  ]);
  const byFlow = lib.filterReviewFormMatrixRows(rows, { flows: ["制定", "修訂"], categories: [] });
  assert(eq(byFlow.map((r) => r.id), ["a", "b"]), "流程多選應為 OR（制定或修訂）");
  const byCat = lib.filterReviewFormMatrixRows(rows, { flows: [], categories: ["專科照護標準", "衛教教材"] });
  assert(eq(byCat.map((r) => r.id), ["a", "b", "c"]), "類別多選應為 OR；共通列自動適用任一類別故列入");
  const both = lib.filterReviewFormMatrixRows(rows, { flows: ["修訂"], categories: ["衛教教材"] });
  assert(eq(both.map((r) => r.id), ["b"]), "流程且類別兩維度應為 AND");
  const commonOnly = lib.filterReviewFormMatrixRows(rows, { flows: [], categories: ["共通項目"] });
  assert(eq(commonOnly.map((r) => r.id), ["b"]), "選「共通項目」只列共通項目列");
  const all = lib.filterReviewFormMatrixRows(rows, { flows: [], categories: [] });
  assert(all.length === 3, "未篩選應列出全部列");
  has(reviewFormSettingsPage, "FilterMultiSelect", "矩陣頁頂應有可多選篩選下拉");
  has(reviewFormSettingsPage, "清除篩選", "篩選列應有清除篩選");
  has(reviewFormSettingsPage, "篩選顯示", "篩選狀態應顯示可見列數");
  has(reviewFormSettingsPage, "visibleIndices", "篩選狀態下調整上下應以可見列相對順序為準");
});

/* ---------- 9. 關卡名稱可編輯 ---------- */
check("9. 關卡名稱可編輯：自由文字、快照存當時名稱、進度以 id 識別、重名以 id 區分", () => {
  // 正規化保留自訂群組名稱（不再限八群）。
  const custom = lib.normalizeReviewCheckItemSetting({ id: "x", group: "自訂關卡", kind: "specific", text: "t", canBeNotApplicable: true });
  assert(custom && custom.group === "自訂關卡", "自訂關卡名稱正規化時應保留");
  const empty = lib.normalizeReviewCheckItemSetting({ id: "x", group: "   ", kind: "specific", text: "t" });
  assert(empty === null, "空群組名稱仍應捨棄");
  // 建案快照存關卡 id 與當時名稱。
  const settings = {
    reviewFormMatrix: lib.normalizeReviewFormMatrix([
      { id: "a", group: "自訂關卡", kind: "specific", text: "A", appliesToCategories: ["專科照護標準"], appliesToFlows: ["修訂"], canBeNotApplicable: true },
    ]),
  };
  const items = lib.resolveReviewFormMatrixItems(settings, "照護標準", "專科", "修訂");
  assert(items[0].group === "自訂關卡", "解析結果應帶改寫後的關卡名稱");
  const built = lib.buildReviewCaseForDoc(
    makeDoc(), "修訂",
    { revisionContent: "理由", abolishReason: "", submitNote: "", impactScope: "", alternativeDoc: "", revisionDiff: [] },
    lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS), scopeOf(), actor, [],
    { flowVersion: "v4", checkItems: items },
  );
  assert(built.ok && built.reviewCase.checkItems[0].group === "自訂關卡", "建案快照應存當時關卡名稱");
  // 之後改名，舊案快照名稱不變；新案取新名稱；進度以 id 計，改名前後相同。
  const renamed = lib.normalizeReviewFormMatrix([
    { id: "a", group: "改名後的關卡", kind: "specific", text: "A", appliesToCategories: ["專科照護標準"], appliesToFlows: ["修訂"], canBeNotApplicable: true },
  ]);
  assert(renamed[0].group === "改名後的關卡", "矩陣改名應寫入新名稱");
  const oldSnapshot = lib.normalizeReviewCheckItems(built.reviewCase.checkItems);
  assert(oldSnapshot[0].group === "自訂關卡", "舊案照建案時快照名稱顯示，不受之後改名影響");
  const fieldsBefore = [{ id: "a", group: "自訂關卡", kind: "specific", text: "A", canBeNotApplicable: true }];
  const fieldsAfter = [{ id: "a", group: "改名後的關卡", kind: "specific", text: "A", canBeNotApplicable: true }];
  const template = lib.resolveWordReviewFormTemplate("照護標準");
  const progressBefore = confirmStepOf(lib.computeWizardProgress({ reviewCase: built.reviewCase, template, fields: fieldsBefore, checklist: [{ id: "a", checked: true, notApplicable: false }], publicSignature: null, subCategory: "專科" }));
  const progressAfter = confirmStepOf(lib.computeWizardProgress({ reviewCase: built.reviewCase, template, fields: fieldsAfter, checklist: [{ id: "a", checked: true, notApplicable: false }], publicSignature: null, subCategory: "專科" }));
  assert(progressBefore.done === 1 && progressBefore.total === 1, "改名前進度應為 1/1");
  assert(eq(progressAfter, progressBefore), "改名後進度應與改名前相同（以 id 識別，不以名稱比對）");
  // 重名允許：同名不同 id 各自獨立解析；wizard 以名稱分組顯示時合併標題。
  const dup = lib.resolveReviewFormMatrixItems(
    { reviewFormMatrix: lib.normalizeReviewFormMatrix([
      { id: "a", group: "同名關卡", kind: "specific", text: "A", appliesToCategories: ["專科照護標準"], appliesToFlows: ["修訂"], canBeNotApplicable: true },
      { id: "b", group: "同名關卡", kind: "common", text: "B", appliesToCategories: [], appliesToFlows: ["修訂"], canBeNotApplicable: true },
    ]) },
    "照護標準", "專科", "修訂",
  );
  assert(dup && eq(dup.map((i) => i.id), ["a", "b"]), "重名列應以 id 區分、兩列皆解析");
  lacks(reviewFormSettingsPage, "套用預設", "關卡名稱欄不應再有套用預設下拉（v1.89.59 移除）");
  has(reviewFormSettingsPage, "自由文字可改寫", "設定頁應說明關卡名稱自由文字可改寫");
  lacks(myReviewPage, 'group.group === "大綱"', "wizard 群組徽章不應再以名稱字串比對（應以 kind 判定）");
  has(myReviewPage, "kindBadge", "wizard 群組徽章應改以 kind 判定");
  // 必要項目對應不因改名失效：改名後的 content 列仍鎖定不可不適用。
  const locked = lib.normalizeReviewFormMatrix([
    { id: "content", group: "改名後的內容關卡", kind: "common", text: "內容正確、簡潔、流暢。", appliesToCategories: [], appliesToFlows: ["制定"], canBeNotApplicable: true },
  ]);
  assert(locked[0].canBeNotApplicable === false, "必要項目改名後仍應鎖定不可不適用（以 id 識別）");
});

/* ---------- 10. 版號 ---------- */
check("版號：v1.89.58（src/version.ts 與 package.json 同步）", () => {
  assert(versionTs.includes('VERSION = "1.89.68"'), "src/version.ts 應為 1.89.68");
  assert(pkg.version === "1.89.68", "package.json 應為 1.89.68");
});

console.log(`\nPASS ${pass} checks`);
