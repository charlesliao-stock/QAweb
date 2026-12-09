/**
 * 審核表放寬刪除＋列級簽名欄＋子項目上下移斷言測試（v1.89.60，2026-12-09 使用者定案 Q1–Q7）：
 *
 * Q1 A：內容（id=content，標準版與衛教版兩列）與衛教表面效度（id=public-validity，一列）
 *   共 3 列都改成可刪。
 * Q2 A：只放刪除，不放可勾不適用——刪除按鈕解除鎖定，但「是否可不適用」仍維持鎖定：
 *   必要項目 canBeNotApplicable 仍強制 false，勾選框仍停用，正規化與進度計算的 N/A 鎖不用動。
 *   只改設定頁刪除相關三處（deleteRow、disabled、頁面說明文字）。
 * Q3 B：簽名欄像子項目一樣，可以一直新增多個，不是每列固定一個。
 * Q4 A：簽名欄誰簽：民眾。
 * Q5 B：簽名形式是手寫板，且手寫筆跡圖要存起來（存 PNG data URL 進案件資料，
 *   儲存前降解析度，單張上限 200KB）。
 * Q6 A：簽名必填、計進度——每個簽名欄算一個進度單位，沒簽不算完成。
 * Q7 A：子項目移動是同一父項內調換，用上移／下移按鈕，不可跨父項（簽名欄亦同）。
 *
 * 1. 放寬刪除：設定頁 deleteRow 不再擋必要列、刪除按鈕解除鎖定、說明文字補上已放寬
 *    （不再寫「不可刪除」）；REQUIRED 常數本身保留（N/A 鎖仍用它）。
 * 2. N/A 鎖不動：勾選框仍停用、儲存與正規化仍強制 false、進度仍不算 N/A 完成。
 * 3. 刪後重開不復活：刪 content 列後該類別＋流程解析不再含 content，正規化重開仍無；
 *    只有某類別＋流程被刪到一列不剩時，Word 預設才把它們帶回來（fallback 不改）。
 * 4. 子項目上下移：同一父項內調換、越界不動、不可跨父項（兩父項陣列各自獨立）。
 * 5. 簽名欄模型：正規化攜帶 signatureFields（空標題／重複 id 捨棄、必填預設 true）；
 *    矩陣解析與建案快照跟著父項存；舊案無此欄位相容。
 * 6. 簽名欄新增多個：設定頁可重複新增（標題可編輯、可刪除、同一父項內上下移）。
 * 7. 手寫存圖：位元組換算與降解析度尺寸、updateReviewFormState 存圖（圖＋姓名＋當日簽署日）、
 *    超大圖擋下、無姓名擋下、正規化 round-trip 保留。
 * 8. 必填計進度：每個簽名欄一個單位；沒簽不算、簽了算、只有圖無姓名不算；
 *    與案級 publicSignature 分開算；清除後進度退回未完成。
 * 9. 簽名欄 N/A：本身不可勾不適用；父項可勾不適用且被勾時整列含簽名欄一起算不適用；
 *    必要父項勾不適用不算。
 * 10. 呈現：設定頁簽名欄 UI、wizard 簽名欄 UI（手寫板＋已存圖預覽＋改簽／清除）、
 *     案級「民眾簽名」與列級標題區分、CSS。
 * 11. 版號 v1.89.63。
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
  "/tmp/review-form-signature-v18960-test.ts",
  `export { normalizeDocumentApprovalSettings, normalizeReviewFormMatrix, normalizeReviewCheckItemSetting, normalizeReviewFormCheckSubItems, normalizeReviewFormSignatureFields, resolveReviewFormMatrixItems, resolveReviewFormMatrixDefaultLabels, moveReviewFormMatrixRow, moveReviewFormSubItem, moveReviewFormSignatureField, moveReviewFormListItem, REQUIRED_REVIEW_CHECK_ITEM_IDS, REVIEW_SIGNATURE_IMAGE_MAX_BYTES, signatureImageByteSize, fitSignatureDimensions, cloneTemplateSteps, V4_REVISION_TEMPLATE_STEPS, emptyGuidelineDoc } from "${ROOT}/src/lib/documents";\n` +
    `export { WORD_REVIEW_FORM_TEMPLATES, resolveWordReviewFormTemplate, resolveEffectiveReviewCheckItems, buildDefaultReviewFormMatrix, normalizeReviewCheckItems, flattenConfirmProgressUnits, computeWizardProgress, isReviewFormSignatureDone, REQUIRED_CHECK_ITEM_IDS } from "${ROOT}/src/lib/reviewFormWizard";\n` +
    `export { buildReviewCase, buildReviewCaseForDoc, normalizeReviewCase, updateReviewFormState } from "${ROOT}/src/lib/reviewCases";\n`,
);
await build({
  entryPoints: ["/tmp/review-form-signature-v18960-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/review-form-signature-v18960-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/review-form-signature-v18960-test.cjs")(
  "/tmp/review-form-signature-v18960-test.cjs",
);

const read = (rel) => readFileSync(resolve(ROOT, rel), "utf8");
const documentsTs = read("src/lib/documents.ts");
const wizardTs = read("src/lib/reviewFormWizard.ts");
const reviewCasesTs = read("src/lib/reviewCases.ts");
const reviewFormSettingsPage = read("src/features/ReviewFormSettingsPage.tsx");
const myReviewPage = read("src/features/MyReviewPage.tsx");
const capaCss = read("src/features/capa/capa.css");
const versionTs = read("src/version.ts");
const pkg = JSON.parse(read("package.json"));

const LABELS = ["護理指標", "專科照護標準", "作業指導書", "衛教教材", "照護標準(管路)", "護理技術"];
const actor = { id: "900001", name: "測試管理員" };
const TODAY = new Date().toISOString().slice(0, 10);
/** 8 位元組真實 PNG 開頭的 base64（data URL 位元組數應為 8）。 */
const SMALL_PNG = "data:image/png;base64,iVBORw0KGgo=";
function makeDoc(category = "照護標準", subCategory = "專科") {
  return {
    ...lib.emptyGuidelineDoc(),
    category,
    subCategory,
    status: "正式",
    code: "DOC-001",
    name: "測試文件",
    version: "v1.0",
  };
}
function scopeOf() {
  return { leaderIds: ["1002"], leaderNames: ["張組長"], convenerIds: ["1003"] };
}
function confirmStepOf(progress) {
  return progress.steps.find((step) => step.id === "confirm");
}
function makeV4Case(fields) {
  const built = lib.buildReviewCaseForDoc(
    { ...makeDoc(), status: "草稿" }, "制定",
    { revisionContent: "理由", abolishReason: "", submitNote: "", impactScope: "", alternativeDoc: "", revisionDiff: [] },
    lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS), scopeOf(), actor, [],
    { flowVersion: "v4", checkItems: fields },
  );
  assert(built.ok, "建案應成功");
  return built.reviewCase;
}

/* ---------- 1. 放寬刪除：必要列可刪，常數本身保留 ---------- */
check("1. 放寬刪除：deleteRow 不再擋必要列、刪除按鈕解除鎖定、說明補上已放寬、常數保留", () => {
  has(documentsTs, 'export const REQUIRED_REVIEW_CHECK_ITEM_IDS', "必要項目常數本身應保留（N/A 鎖仍用它）");
  has(reviewFormSettingsPage, "REQUIRED_REVIEW_CHECK_ITEM_IDS", "設定頁應仍引用必要項目常數（N/A 鎖）");
  // deleteRow 不再以 isRequiredRow 擋下。
  const deleteRowBlock = reviewFormSettingsPage.slice(reviewFormSettingsPage.indexOf("const deleteRow"));
  assert(deleteRowBlock.slice(0, 400).includes("if (!row) return;"), "deleteRow 應只擋空列");
  assert(!deleteRowBlock.slice(0, 400).includes("isRequiredRow"), "deleteRow 不應再引用 isRequiredRow 擋刪除");
  // 刪除按鈕不再 disabled（該按鈕區塊內無 disabled={required}）。
  const deleteBtn = reviewFormSettingsPage.slice(reviewFormSettingsPage.indexOf("onClick={() => deleteRow(draftIndex)}"));
  assert(!deleteBtn.slice(0, 200).includes("disabled"), "刪除按鈕不應再有 disabled 鎖定");
  // 說明文字：補上已放寬，不再寫不可刪除。
  has(reviewFormSettingsPage, "刪除已放寬", "頁面說明應補上必要項目刪除已放寬");
  has(reviewFormSettingsPage, "必要項目也可刪除", "頁面說明應寫明必要項目也可刪除");
  lacks(reviewFormSettingsPage, "不可勾不適用、不可刪除", "頁面不應再寫必要項目不可刪除");
  has(reviewFormSettingsPage, "（必要項目，不可勾不適用；刪除已放寬）", "列旁標示應改為不可勾不適用、刪除已放寬");
});

/* ---------- 2. N/A 鎖不動 ---------- */
check("2. N/A 鎖不動：勾選框仍停用、儲存與正規化仍強制 false、進度仍不算 N/A 完成", () => {
  // 設定頁：N/A 勾選框仍 disabled={required}、儲存仍強制 false。
  has(reviewFormSettingsPage, "disabled={required}", "N/A 勾選框應仍以 required 停用");
  has(reviewFormSettingsPage, "canBeNotApplicable: isRequiredRow(row) ? false : row.canBeNotApplicable !== false", "儲存時必要項目應仍強制寫回 false");
  // 正規化：content／public-validity 的 canBeNotApplicable 仍強制 false。
  const normalized = lib.normalizeReviewFormMatrix([
    { id: "content", group: "內容", kind: "common", text: "內容正確、簡潔、流暢。", appliesToCategories: ["衛教教材"], appliesToFlows: ["修訂"], canBeNotApplicable: true },
    { id: "public-validity", group: "衛教表面效度", kind: "specific", text: "民眾閱讀後對教材內容、字義能了解，並於下方民眾簽名欄簽名。", appliesToCategories: ["衛教教材"], appliesToFlows: ["修訂"], canBeNotApplicable: true },
  ]);
  assert(normalized.length === 2, "兩列皆應保留");
  assert(normalized.every((row) => row.canBeNotApplicable === false), "必要項目正規化後 canBeNotApplicable 應仍強制 false");
  // 進度：必要項目勾不適用不算完成。
  const template = lib.resolveWordReviewFormTemplate("照護標準");
  const reviewCase = makeV4Case([
    { id: "content", group: "內容", kind: "common", text: "內容正確、簡潔、流暢。", canBeNotApplicable: false },
  ]);
  const progress = confirmStepOf(lib.computeWizardProgress({ reviewCase, template, fields: reviewCase.checkItems, checklist: [{ id: "content", checked: false, notApplicable: true }], publicSignature: null, subCategory: "專科" }));
  assert(progress.done === 0 && progress.total === 1, "必要項目勾不適用進度應仍為 0/1");
});

/* ---------- 3. 刪後重開不復活；刪到一列不剩才走 Word 預設 ---------- */
check("3. 刪後重開不復活：刪 content 列後解析不再含它、正規化重開仍無；刪到一列不剩才走 Word 預設", () => {
  const settings = {
    reviewFormMatrix: lib.normalizeReviewFormMatrix([
      { id: "content", group: "內容", kind: "common", text: "內容正確、簡潔、流暢。", appliesToCategories: ["衛教教材"], appliesToFlows: ["修訂"], canBeNotApplicable: false },
      { id: "font", group: "字型", kind: "common", text: "字型一致。", appliesToCategories: ["衛教教材"], appliesToFlows: ["修訂"], canBeNotApplicable: true },
    ]),
  };
  // 刪 content 列後儲存、正規化、重開：仍無 content。
  const afterDelete = lib.normalizeReviewFormMatrix(
    settings.reviewFormMatrix.filter((row) => row.id !== "content"),
  );
  assert(afterDelete.length === 1 && afterDelete[0].id === "font", "刪 content 列後應只剩 font 列");
  const items = lib.resolveReviewFormMatrixItems({ reviewFormMatrix: afterDelete }, "衛教教材", "", "修訂");
  assert(items && items.every((item) => item.id !== "content"), "該類別＋流程還有其他列時，解析不應再含 content");
  // 只有某類別＋流程被刪到一列不剩時，Word 預設才把它們帶回來（fallback 不改）。
  const emptied = lib.resolveEffectiveReviewCheckItems({ reviewFormMatrix: [] }, "衛教教材", "", "修訂");
  assert(emptied.some((item) => item.id === "content"), "矩陣全空時應走 Word 預設、content 回來");
  const noHit = lib.resolveEffectiveReviewCheckItems(
    { reviewFormMatrix: lib.normalizeReviewFormMatrix([
      { id: "font", group: "字型", kind: "specific", text: "字型一致。", appliesToCategories: ["專科照護標準"], appliesToFlows: ["修訂"], canBeNotApplicable: true },
    ]) },
    "衛教教材", "", "修訂",
  );
  assert(noHit.some((item) => item.id === "content"), "該類別＋流程零命中時應走 Word 預設、content 回來");
  // 預設矩陣本身未加簽名欄（本版不預設簽名欄，由管理員新增）。
  assert(lib.buildDefaultReviewFormMatrix(LABELS).length === 26, "預設矩陣應仍為 26 列");
  assert(lib.buildDefaultReviewFormMatrix(LABELS).every((row) => !row.signatureFields), "預設矩陣不應預設簽名欄");
});

/* ---------- 4. 子項目上下移：同一父項內、越界不動、不可跨父項 ---------- */
check("4. 子項目上下移：同一父項內調換、越界不動、不可跨父項", () => {
  const subs = [
    { id: "a-s1", text: "一", canBeNotApplicable: true },
    { id: "a-s2", text: "二", canBeNotApplicable: true },
    { id: "a-s3", text: "三", canBeNotApplicable: true },
  ];
  assert(eq(lib.moveReviewFormSubItem(subs, 0, 1).map((s) => s.id), ["a-s2", "a-s1", "a-s3"]), "下移應與相鄰子項交換");
  assert(eq(lib.moveReviewFormSubItem(subs, 2, 1).map((s) => s.id), ["a-s1", "a-s3", "a-s2"]), "上移應與相鄰子項交換");
  assert(lib.moveReviewFormSubItem(subs, 0, 0) === subs, "原地應回傳原陣列");
  assert(lib.moveReviewFormSubItem(subs, 0, 3) === subs, "越界應回傳原陣列");
  assert(lib.moveReviewFormSubItem(subs, -1, 0) === subs, "負下標應回傳原陣列");
  // 不可跨父項：兩父項陣列各自獨立，移動 A 的子項不影響 B。
  const parentA = [{ id: "a-s1", text: "A1", canBeNotApplicable: true }, { id: "a-s2", text: "A2", canBeNotApplicable: true }];
  const parentB = [{ id: "b-s1", text: "B1", canBeNotApplicable: true }, { id: "b-s2", text: "B2", canBeNotApplicable: true }];
  const movedA = lib.moveReviewFormSubItem(parentA, 0, 1);
  assert(eq(movedA.map((s) => s.id), ["a-s2", "a-s1"]), "A 父項內調換應生效");
  assert(eq(parentB.map((s) => s.id), ["b-s1", "b-s2"]), "B 父項應完全不受影響（不可跨父項）");
  has(reviewFormSettingsPage, "子項目上移", "設定頁子項目應有上移按鈕");
  has(reviewFormSettingsPage, "子項目下移", "設定頁子項目應有下移按鈕");
  has(reviewFormSettingsPage, "moveSubItem(draftIndex, subPosition, -1)", "子項目上移應走同一父項內調換");
  has(reviewFormSettingsPage, "moveSubItem(draftIndex, subPosition, 1)", "子項目下移應走同一父項內調換");
});

/* ---------- 5. 簽名欄模型：正規化攜帶、解析與快照跟著父項、舊案相容 ---------- */
check("5. 簽名欄模型：正規化攜帶 signatureFields、解析與快照跟著父項、舊案相容", () => {
  const sigs = lib.normalizeReviewFormSignatureFields([
    { id: "a-sig-1", title: "簽名欄 1", required: true },
    { id: "a-sig-2", title: "簽名欄 2" },
    { id: "a-sig-2", title: "重複 id", required: true },
    { id: "a-sig-3", title: "   ", required: true },
    { id: "", title: "無 id", required: true },
    { id: "a-sig-4", title: "非必填", required: false },
  ]);
  assert(eq(sigs.map((s) => s.id), ["a-sig-1", "a-sig-2", "a-sig-4"]), "空標題／重複 id／無 id 者應捨棄");
  assert(sigs[0].required === true && sigs[1].required === true, "必填旗標預設應為 true");
  assert(sigs[2].required === false, "明確設 false 者應保留 false");
  assert(eq(lib.normalizeReviewFormSignatureFields(null), []), "非陣列應回空陣列");
  // 矩陣正規化攜帶；解析攜帶；建案快照攜帶。
  const settings = {
    reviewFormMatrix: lib.normalizeReviewFormMatrix([
      { id: "a", group: "內容", kind: "common", text: "A", appliesToCategories: ["衛教教材"], appliesToFlows: ["修訂"], canBeNotApplicable: true,
        signatureFields: [{ id: "a-sig-1", title: "簽名欄 1", required: true }, { id: "a-sig-2", title: "簽名欄 2", required: true }] },
    ]),
  };
  assert(settings.reviewFormMatrix[0].signatureFields?.length === 2, "矩陣正規化應攜帶 signatureFields");
  const items = lib.resolveReviewFormMatrixItems(settings, "衛教教材", "", "修訂");
  assert(items[0].signatureFields?.length === 2, "矩陣解析應攜帶 signatureFields");
  const built = lib.buildReviewCaseForDoc(
    makeDoc("衛教教材", ""), "修訂",
    { revisionContent: "理由", abolishReason: "", submitNote: "", impactScope: "", alternativeDoc: "", revisionDiff: [] },
    lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS), scopeOf(), actor, [],
    { flowVersion: "v4", checkItems: lib.resolveEffectiveReviewCheckItems(settings, "衛教教材", "", "修訂") },
  );
  assert(built.ok && built.reviewCase.checkItems[0].signatureFields?.length === 2, "建案快照應含簽名欄（跟著父項存）");
  // 舊案無此欄位相容：正規化後無簽名欄，進度只計父項。
  const oldItems = lib.normalizeReviewCheckItems([{ id: "a", group: "內容", kind: "common", text: "A", canBeNotApplicable: true }]);
  assert(oldItems[0].signatureFields === undefined, "舊案無簽名欄欄位應相容（視為無簽名欄）");
  assert(lib.flattenConfirmProgressUnits(oldItems).length === 1, "舊案進度單位只計父項");
  // 遷移不丟簽名欄：舊版每類別設定含 signatureFields 時，矩陣遷移應帶著走。
  const migrated = lib.normalizeDocumentApprovalSettings({
    reviewFormItems: { "預設": [{ id: "a", group: "內容", kind: "common", text: "A", canBeNotApplicable: true, signatureFields: [{ id: "a-sig-1", title: "簽名欄 1", required: true }] }] },
  });
  assert(migrated.reviewFormMatrix?.some((row) => row.id === "a" && row.signatureFields?.[0]?.id === "a-sig-1"), "舊版設定遷移為矩陣時簽名欄應跟著走");
});

/* ---------- 6. 簽名欄新增多個：設定頁可重複新增、編輯標題、刪除、上下移 ---------- */
check("6. 簽名欄新增多個：設定頁可重複新增（標題可編輯、可刪除、同一父項內上下移）", () => {
  has(reviewFormSettingsPage, "＋新增簽名欄", "設定頁每列應有新增簽名欄按鈕");
  has(reviewFormSettingsPage, "簽名欄標題", "簽名欄標題應可編輯（輸入框 aria-label）");
  has(reviewFormSettingsPage, "簽名欄上移", "簽名欄應有上移按鈕（同一父項內）");
  has(reviewFormSettingsPage, "簽名欄下移", "簽名欄應有下移按鈕（同一父項內）");
  has(reviewFormSettingsPage, "刪除簽名欄", "簽名欄應可刪除");
  has(reviewFormSettingsPage, "addSignatureField(draftIndex)", "新增簽名欄應走 addSignatureField");
  has(reviewFormSettingsPage, "moveSignatureField(draftIndex, sigPosition, -1)", "簽名欄上移應走同一父項內調換");
  has(reviewFormSettingsPage, "民眾簽名・必填・計進度", "設定頁應標示簽名欄為民眾簽名、必填、計進度");
  const sigs = [
    { id: "a-sig-1", title: "簽名欄 1", required: true },
    { id: "a-sig-2", title: "簽名欄 2", required: true },
    { id: "a-sig-3", title: "簽名欄 3", required: true },
  ];
  assert(eq(lib.moveReviewFormSignatureField(sigs, 0, 2).map((s) => s.id), ["a-sig-2", "a-sig-3", "a-sig-1"]), "簽名欄下移兩格應依序調換");
  assert(lib.moveReviewFormSignatureField(sigs, 0, 3) === sigs, "簽名欄越界應回傳原陣列");
  const parentA = [{ id: "a-sig-1", title: "A1", required: true }, { id: "a-sig-2", title: "A2", required: true }];
  const parentB = [{ id: "b-sig-1", title: "B1", required: true }];
  lib.moveReviewFormSignatureField(parentA, 0, 1);
  assert(eq(parentB.map((s) => s.id), ["b-sig-1"]), "簽名欄移動不可跨父項（B 父項不受影響）");
});

/* ---------- 7. 手寫存圖：位元組換算、降解析度、儲存、擋下、round-trip ---------- */
check("7. 手寫存圖：位元組換算與降解析度尺寸、儲存（圖＋姓名＋當日）、超大圖與無姓名擋下、round-trip", () => {
  assert(lib.signatureImageByteSize(SMALL_PNG) === 8, "小 PNG data URL 位元組數應為 8");
  assert(lib.signatureImageByteSize("") === 0, "空字串應為 0 位元組");
  assert(lib.signatureImageByteSize("not-a-data-url") === 0, "非圖片 data URL 應為 0 位元組");
  assert(lib.signatureImageByteSize("data:image/png;base64," + "A".repeat(4)) === 3, "4 字元 base64 應為 3 位元組");
  assert(lib.REVIEW_SIGNATURE_IMAGE_MAX_BYTES === 200000, "單張手寫圖上限應為 200000 位元組");
  assert(eq(lib.fitSignatureDimensions(640, 130, 480), { width: 480, height: 98 }), "640×130 降解析度至最寬 480 應為 480×98");
  assert(eq(lib.fitSignatureDimensions(320, 65, 480), { width: 320, height: 65 }), "已夠小的圖應維持原尺寸");
  // 儲存：圖＋姓名＋簽署日（當日寫入，不可手改為過去日期）。
  const reviewCase = makeV4Case([
    { id: "a", group: "內容", kind: "common", text: "A", canBeNotApplicable: true,
      signatureFields: [{ id: "a-sig-1", title: "簽名欄 1", required: true }] },
  ]);
  const saved = lib.updateReviewFormState(reviewCase,
    { formSignatures: [{ fieldId: "a-sig-1", signerName: "王民眾", signedAt: "2020-01-01", imageDataUrl: SMALL_PNG }] },
    actor);
  assert(saved.ok && saved.reviewCase, "有圖＋姓名應可儲存");
  assert(saved.reviewCase.formSignatures.length === 1, "應存 1 筆簽名欄狀態");
  assert(saved.reviewCase.formSignatures[0].imageDataUrl === SMALL_PNG, "手寫圖 data URL 應存檔");
  assert(saved.reviewCase.formSignatures[0].signerName === "王民眾", "簽名人姓名應存檔");
  assert(saved.reviewCase.formSignatures[0].signedAt === TODAY, "簽署日應以儲存當日寫入（傳入的過去日期應被覆寫）");
  // 無姓名擋下；超大圖擋下；無圖的筆捨棄。
  const noName = lib.updateReviewFormState(reviewCase,
    { formSignatures: [{ fieldId: "a-sig-1", signerName: "   ", signedAt: "", imageDataUrl: SMALL_PNG }] },
    actor);
  assert(!noName.ok, "有圖無姓名應擋下");
  const huge = lib.updateReviewFormState(reviewCase,
    { formSignatures: [{ fieldId: "a-sig-1", signerName: "王民眾", signedAt: "", imageDataUrl: "data:image/png;base64," + "A".repeat(300000) }] },
    actor);
  assert(!huge.ok, "超大圖（>200KB）應擋下");
  const cleared = lib.updateReviewFormState(
    { ...reviewCase, formSignatures: [{ fieldId: "a-sig-1", signerName: "王民眾", signedAt: TODAY, imageDataUrl: SMALL_PNG }] },
    { formSignatures: [] },
    actor);
  assert(cleared.ok && cleared.reviewCase.formSignatures.length === 0, "清除（不傳該筆）後應無簽名欄狀態");
  // 正規化 round-trip 保留圖；非圖片 URL 的圖捨棄為空。
  const reloaded = lib.normalizeReviewCase(reviewCase.id, JSON.parse(JSON.stringify(saved.reviewCase)));
  assert(reloaded.formSignatures[0].imageDataUrl === SMALL_PNG, "重開後手寫圖應仍在");
  const badImage = lib.normalizeReviewCase(reviewCase.id, { ...JSON.parse(JSON.stringify(saved.reviewCase)), formSignatures: [{ fieldId: "a-sig-1", signerName: "王民眾", signedAt: TODAY, imageDataUrl: "https://example.com/sig.png" }] });
  assert(badImage.formSignatures[0].imageDataUrl === "", "非圖片 data URL 的圖正規化時應捨棄為空");
  // 舊案無 formSignatures 欄位相容。
  const oldCase = lib.normalizeReviewCase(reviewCase.id, { ...JSON.parse(JSON.stringify(reviewCase)), formSignatures: undefined });
  assert(eq(oldCase.formSignatures, []), "舊案無 formSignatures 應相容為空陣列");
  // 案級 publicSignature 不受列級簽名影響（分開存）。
  assert(saved.reviewCase.publicSignature === null, "列級簽名不應動到案級 publicSignature");
});

/* ---------- 8. 必填計進度：每欄一單位、沒簽不算、簽了算、與案級分開、清除退回 ---------- */
check("8. 必填計進度：每個簽名欄一個單位；沒簽不算、簽了算、只有圖無姓名不算；與案級分開；清除退回", () => {
  const fields = [
    { id: "a", group: "內容", kind: "common", text: "A", canBeNotApplicable: true,
      signatureFields: [
        { id: "a-sig-1", title: "簽名欄 1", required: true },
        { id: "a-sig-2", title: "簽名欄 2", required: true },
      ] },
  ];
  const units = lib.flattenConfirmProgressUnits(fields);
  assert(units.length === 3, "父項＋2 簽名欄應為 3 個進度單位");
  assert(units.filter((u) => u.kind === "signature").length === 2, "應有 2 個簽名欄單位");
  assert(units.every((u) => u.kind !== "signature" || (u.canBeNotApplicable === false && u.required === true)), "簽名欄單位應為不可勾不適用、必填");
  const template = lib.resolveWordReviewFormTemplate("照護標準");
  const reviewCase = makeV4Case(fields);
  const progressOf = (checklist, formSignatures) =>
    confirmStepOf(lib.computeWizardProgress({ reviewCase, template, fields, checklist, publicSignature: null, formSignatures, subCategory: "專科" }));
  assert(progressOf([], []).total === 3, "總數應為 3（父項＋2 簽名欄）");
  assert(progressOf([], []).done === 0, "未簽應為 0/3");
  assert(progressOf([{ id: "a", checked: true, notApplicable: false }], []).done === 1, "只勾父項應為 1/3");
  const oneSigned = progressOf([{ id: "a", checked: true, notApplicable: false }],
    [{ fieldId: "a-sig-1", signerName: "王民眾", signedAt: TODAY, imageDataUrl: SMALL_PNG }]);
  assert(oneSigned.done === 2, "簽 1 欄＋勾父項應為 2/3");
  const bothSigned = progressOf([{ id: "a", checked: true, notApplicable: false }],
    [
      { fieldId: "a-sig-1", signerName: "王民眾", signedAt: TODAY, imageDataUrl: SMALL_PNG },
      { fieldId: "a-sig-2", signerName: "李民眾", signedAt: TODAY, imageDataUrl: SMALL_PNG },
    ]);
  assert(bothSigned.done === 3 && bothSigned.pct === 100, "兩欄皆簽＋勾父項應為 100%");
  const imageOnly = progressOf([{ id: "a", checked: true, notApplicable: false }],
    [{ fieldId: "a-sig-1", signerName: "", signedAt: TODAY, imageDataUrl: SMALL_PNG }]);
  assert(imageOnly.done === 1, "只有圖無姓名不應算完成");
  const nameOnly = progressOf([{ id: "a", checked: true, notApplicable: false }],
    [{ fieldId: "a-sig-1", signerName: "王民眾", signedAt: TODAY, imageDataUrl: "" }]);
  assert(nameOnly.done === 1, "只有姓名無圖不應算完成");
  // 清除後進度退回未完成。
  const afterClear = progressOf([{ id: "a", checked: true, notApplicable: false }], []);
  assert(afterClear.done === 1, "清除簽名後應退回 1/3");
  // 與案級 publicSignature 分開算：衛教模板案級另計 1 單位，不重複、不互相覆蓋。
  const eduTemplate = lib.resolveWordReviewFormTemplate("衛教教材");
  assert(eduTemplate.publicSignature === true, "衛教教材模板應有案級民眾簽名");
  const eduFields = [
    { id: "content", group: "內容", kind: "common", text: "內容正確、簡潔、流暢。", canBeNotApplicable: false,
      signatureFields: [{ id: "content-sig-1", title: "簽名欄 1", required: true }] },
  ];
  const eduCase = makeV4Case(eduFields);
  const eduProgress = confirmStepOf(lib.computeWizardProgress({ reviewCase: eduCase, template: eduTemplate, fields: eduFields,
    checklist: [{ id: "content", checked: true, notApplicable: false }],
    publicSignature: null,
    formSignatures: [{ fieldId: "content-sig-1", signerName: "王民眾", signedAt: TODAY, imageDataUrl: SMALL_PNG }],
    subCategory: "" }));
  assert(eduProgress.total === 3, "衛教案總數應為父項＋列級簽名欄＋案級民眾簽名＝3");
  assert(eduProgress.done === 2, "列級簽完、案級未簽應為 2/3（不互相覆蓋）");
  const eduDone = confirmStepOf(lib.computeWizardProgress({ reviewCase: eduCase, template: eduTemplate, fields: eduFields,
    checklist: [{ id: "content", checked: true, notApplicable: false }],
    publicSignature: { readerName: "王民眾", readDate: TODAY, contentUnderstood: true, wordingUnderstood: true, signerName: "王民眾", method: "手寫", signedAt: TODAY },
    formSignatures: [{ fieldId: "content-sig-1", signerName: "王民眾", signedAt: TODAY, imageDataUrl: SMALL_PNG }],
    subCategory: "" }));
  assert(eduDone.done === 3 && eduDone.pct === 100, "列級＋案級皆簽完應為 100%");
  assert(lib.isReviewFormSignatureDone({ fieldId: "x", signerName: "王民眾", signedAt: TODAY, imageDataUrl: SMALL_PNG }) === true, "圖＋姓名皆有應算簽了");
  assert(lib.isReviewFormSignatureDone(undefined) === false, "無狀態應算未簽");
});

/* ---------- 9. 簽名欄 N/A：本身不可勾；父項勾不適用時整列一起算 ---------- */
check("9. 簽名欄 N/A：本身不可勾不適用；父項可勾且被勾時整列含簽名欄一起算不適用；必要父項不算", () => {
  const template = lib.resolveWordReviewFormTemplate("照護標準");
  // 父項可勾不適用且被勾：父項＋簽名欄一起算不適用（2/2）。
  const fields = [
    { id: "x", group: "字型", kind: "common", text: "X", canBeNotApplicable: true,
      signatureFields: [{ id: "x-sig-1", title: "簽名欄 1", required: true }] },
  ];
  const reviewCase = makeV4Case(fields);
  const naProgress = confirmStepOf(lib.computeWizardProgress({ reviewCase, template, fields,
    checklist: [{ id: "x", checked: false, notApplicable: true }], publicSignature: null, formSignatures: [], subCategory: "專科" }));
  assert(naProgress.done === 2 && naProgress.total === 2, "父項勾不適用時簽名欄應一起算不適用（2/2）");
  // 必要父項勾不適用：父項與簽名欄皆不算。
  const reqFields = [
    { id: "content", group: "內容", kind: "common", text: "內容正確、簡潔、流暢。", canBeNotApplicable: false,
      signatureFields: [{ id: "content-sig-1", title: "簽名欄 1", required: true }] },
  ];
  const reqCase = makeV4Case(reqFields);
  const reqProgress = confirmStepOf(lib.computeWizardProgress({ reviewCase: reqCase, template, fields: reqFields,
    checklist: [{ id: "content", checked: false, notApplicable: true }], publicSignature: null, formSignatures: [], subCategory: "專科" }));
  assert(reqProgress.done === 0 && reqProgress.total === 2, "必要父項勾不適用時父項與簽名欄皆不應算完成");
  // 簽名欄本身沒有不適用開關：簽名欄區塊不應有不適用切換；
  // 「（父項不適用）」標示是父項狀態的顯示，有意保留。
  const sigBlock = myReviewPage.slice(myReviewPage.indexOf("review-wizard-sig-field"));
  assert(!sigBlock.slice(0, 6000).includes("toggleNotApplicable"), "簽名欄區塊不應有不適用切換");
  assert(sigBlock.slice(0, 6000).includes("（父項不適用）"), "父項勾不適用時簽名欄標題應標示父項不適用");
});

/* ---------- 10. 呈現：設定頁與 wizard 簽名欄 UI、案級與列級區分 ---------- */
check("10. 呈現：設定頁與 wizard 簽名欄 UI、案級與列級區分、CSS", () => {
  has(myReviewPage, "review-wizard-sig-field", "wizard 每列簽名欄應以簽名欄區塊呈現");
  has(myReviewPage, "field.signatureFields", "wizard 應讀取快照的 signatureFields");
  has(myReviewPage, "onCapture", "wizard 簽名板應回傳手寫圖 data URL（存圖）");
  has(myReviewPage, "fitSignatureDimensions", "wizard 存圖前應降解析度");
  has(myReviewPage, "review-wizard-sig-image", "已存簽名圖應以圖片預覽呈現");
  has(myReviewPage, "改簽", "已存簽名應可改簽");
  has(myReviewPage, "清除簽名", "已存簽名應可清除");
  has(myReviewPage, "取消改簽", "改簽應可取消（舊圖保留）");
  has(myReviewPage, "民眾簽名・必填", "列級簽名欄應標示民眾簽名、必填");
  has(myReviewPage, "formSignatures: sigFieldDraft", "確認事項進度應以列級簽名草稿計算");
  has(myReviewPage, "formSignatures: sigFieldDraft", "儲存確認事項應一併儲存列級簽名");
  has(myReviewPage, "民眾簽名（已併入確認事項，衛教教材必要項目）", "案級民眾簽名標題應保留，與列級簽名欄區分");
  has(myReviewPage, "與下方「民眾簽名」", "確認事項說明應區分列級簽名欄與案級民眾簽名");
  has(myReviewPage, "sigFieldDraft", "wizard 應有列級簽名草稿狀態");
  has(myReviewPage, "updateSigField", "wizard 應有列級簽名草稿更新函式");
  has(myReviewPage, "clearSigField", "wizard 應有列級簽名清除函式");
  has(capaCss, ".review-wizard-sig-field", "簽名欄區塊應有 CSS");
  assert(capaCss.includes(".review-wizard-sig-field{margin-left:4em"), "簽名欄區塊應往右偏 4em（同子項目）");
  has(capaCss, ".review-wizard-sig-image", "已存簽名圖預覽應有 CSS");
  has(reviewFormSettingsPage, "簽名欄", "設定頁應有簽名欄相關文案");
  has(reviewFormSettingsPage, "手寫圖存檔", "設定頁應說明簽名欄手寫圖存檔");
  has(documentsTs, "REVIEW_SIGNATURE_IMAGE_MAX_BYTES", "模型應有手寫圖上限常數");
  has(wizardTs, "isReviewFormSignatureDone", "wizard 應有簽名欄完成判定函式");
  has(reviewCasesTs, "formSignatures", "案件模型應有 formSignatures 欄位");
});

/* ---------- 11. 版號 v1.89.63 ---------- */
check("11. 版號 v1.89.63：src/version.ts 與 package.json 一致", () => {
  assert(versionTs.includes('VERSION = "1.89.72"'), "src/version.ts 應為 1.89.72");
  assert(pkg.version === "1.89.72", "package.json 應為 1.89.72");
});

console.log(`\nPASS ${pass} checks`);
