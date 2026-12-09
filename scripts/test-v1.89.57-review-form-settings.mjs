/**
 * 審核表設定獨立頁斷言測試（v1.89.57，2026-12-09 使用者定案 Q1–Q5＋矩陣補充）：
 * 需求檔 goals/goal/hidden_files/review_form_settings_standalone_20261209.md。
 *
 * 矩陣版表格：五欄——關卡名稱（八群，可改選）、流程類別（制定／修訂／廢止，
 * 可多選）、適用文件類別或指標（六類標籤＋「作業標準」，可多選）、確認內容
 * （Word 2024 文字，可編輯、可新增／刪除）、是否不適用（逐項勾選，
 * 必要項目 content／public-validity 鎖定不可勾）。
 *
 * 1. 獨立項目：新 PageId review-form-settings、權限 page.admin（同審核設定，
 *    不新增權限鍵）、側邊欄審核作業區在審核設定之後、為該區最後一項、
 *    App 渲染獨立頁、頁首文案、頁內 isAdmin 再擋一次。
 * 2. 移出：審核設定頁剩三區，無第 6 區（無標題、無彈窗、無舊寫入），
 *    儲存改欄位級合併、不把矩陣／舊值寫回或清空。
 * 3. 表格五欄：五個欄標題皆在；刪除／新增確認項目／恢復 Word 2024 預設／
 *    儲存設定按鈕皆在；關卡名稱為八群下拉選（非自由文字，初步版不開放自訂群組名）。
 * 4. 模型：normalizeReviewFormMatrix——有效列保留、空文字／未知群組捨棄、
 *    必要項目鎖定不可不適用、流程只認制定／修訂／廢止、適用類別去重去空白、
 *    矩陣列不帶 appliesToSubCategories（標籤已編碼子類）。
 * 5. 預設矩陣：buildDefaultReviewFormMatrix——列數與八群順序、同 id 同文字
 *    合併（字型／內容一般版適用五類＋作業標準）、同 id 不同文字分列
 *    （字型／內容衛教版只適用衛教教材）、子類變體只勾對應標籤
 *    （專科大綱→專科照護標準、管路大綱→照護標準(管路)、品管大綱→作業標準）、
 *    流程預設全選、範例填寫值不得出現。
 * 6. 解析：矩陣按標籤＋流程比對；審閱視同修訂；同 id 多列第一列優先；
 *    無命中回 null（呼叫端退回舊值／Word 預設，不擋送審）。
 * 7. 遷移：舊每類別設定→矩陣（類別 key→對應標籤、子類 key→單一標籤、
 *    「預設」→全部標籤、子類限制跟著走、流程全選）；舊欄保留；
 *    只在設定檔尚未存有 reviewFormMatrix 時遷移一次（已存矩陣者管理員
 *    取消勾選／刪除列不會被舊值還原；重複正規化不重複產生）。
 * 8. 建案快照：制定與廢止解析到不同列（流程多選生效），快照文字為矩陣文字；
 *    找不到適用列時沿用 Word 2024 預設、建案成功不擋送審。
 * 9. 確認項目新增／刪除／改寫／不適用鎖定：新增列可解析、刪除列不再解析、
 *    改寫文字快照進新案、必要項目正規化鎖定、頁面有新增／刪除入口。
 * 10. 關卡沿用現行解析：矩陣列不帶關卡（無 steps 欄位）；建案關卡仍走
 *     resolveV4TemplateSteps（公版＋每類別關卡），建案呼叫點傳 kind。
 * 11. 版號：v1.89.57（src/version.ts 與 package.json 同步）。
 *
 * v1.89.58 調整（本檔隨新規格更新，標 v1.89.58 處）：
 * - 表頭「是否不適用」→「是否可不適用」（§3）。
 * - 關卡名稱自由文字：自訂群組不再捨棄（§4 bad-group 改為保留）。
 * - 適用來源動態：預設矩陣 27 列→26 列（不再自動附加「作業標準」專屬列）（§5）。
 * - 共通列自動適用全部類別：解析改取聯集，無標籤子類也不再回 null（§6、§7）。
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
  "/tmp/review-form-settings-v18957-test.ts",
  `export { DEFAULT_DOCUMENT_APPROVAL_SETTINGS, normalizeDocumentApprovalSettings, normalizeReviewFormItems, normalizeReviewFormMatrix, migrateLegacyReviewFormItemsToMatrix, labelsForLegacyReviewFormKey, resolveReviewFormItems, resolveReviewFormMatrixItems, resolveV4TemplateSteps, V4_REVISION_TEMPLATE_STEPS, V4_CREATE_TEMPLATE_STEPS, V4_ABOLISH_TEMPLATE_STEPS, cloneTemplateSteps, mergeApprovalSettingsPatch, templateKeyFor, emptyGuidelineDoc, REVIEW_FORM_FLOW_KINDS, REVIEW_CONFIRM_ITEMS } from "${ROOT}/src/lib/documents";\n` +
    `export { WORD_REVIEW_FORM_TEMPLATES, resolveWordReviewFormTemplate, resolveEffectiveReviewCheckItems, buildDefaultReviewFormMatrix, REQUIRED_CHECK_ITEM_IDS } from "${ROOT}/src/lib/reviewFormWizard";\n` +
    `export { buildReviewCase, buildReviewCaseForDoc, normalizeReviewCase } from "${ROOT}/src/lib/reviewCases";\n`,
);
await build({
  entryPoints: ["/tmp/review-form-settings-v18957-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/review-form-settings-v18957-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/review-form-settings-v18957-test.cjs")(
  "/tmp/review-form-settings-v18957-test.cjs",
);

const read = (rel) => readFileSync(resolve(ROOT, rel), "utf8");
const typesTs = read("src/types.ts");
const permsTs = read("src/lib/permissions.ts");
const appTsx = read("src/app/App.tsx");
const uiTsx = read("src/components/ui.tsx");
const reviewSettingsPage = read("src/features/ReviewSettingsPage.tsx");
const reviewFormSettingsPage = read("src/features/ReviewFormSettingsPage.tsx");
const documentsPage = read("src/features/DocumentsPage.tsx");
const indicatorOverviewPage = read("src/features/IndicatorOverviewPage.tsx");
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
function scopeOf() {
  return { leaderIds: ["1002"], leaderNames: ["張組長"], convenerIds: ["1003"] };
}

/* ---------- 1. 獨立項目：路由與權限 ---------- */
check("1. 獨立項目：新 PageId＋管理員權限＋側邊欄在審核設定之後、為審核作業區最後一項", () => {
  has(typesTs, '"review-form-settings"', "PageId 應含 review-form-settings");
  has(permsTs, '"review-form-settings": "page.admin"', "審核表設定應沿用系統管理權限鍵（不新增權限鍵）");
  has(uiTsx, '"review-form-settings": {', "頁首文案應有 review-form-settings");
  has(uiTsx, 'title: "審核表設定"', "頁首標題應為審核表設定");
  has(appTsx, '{ id: "review-form-settings", label: "審核表設定"', "側邊欄審核作業區應有審核表設定項");
  has(appTsx, 'page === "review-form-settings" && <ReviewFormSettingsPage', "App 應渲染審核表設定獨立頁");
  has(reviewFormSettingsPage, 'PageHeading page="review-form-settings"', "審核表設定頁應有頁首");
  has(reviewFormSettingsPage, "isAdmin", "審核表設定頁應以 isAdmin 判斷");
  has(reviewFormSettingsPage, "審核表設定僅限系統管理員設定", "非管理員應看到僅限管理員提示");
  has(reviewFormSettingsPage, "updateApprovalSettings", "審核表設定頁儲存應走欄位級合併寫入");
  const auditStart = appTsx.indexOf('label: "審核作業"');
  const reviewStart = appTsx.indexOf('label: "品管審查"');
  const auditGroup = appTsx.slice(auditStart, reviewStart);
  assert(
    auditGroup.indexOf('{ id: "review-form-settings"') > auditGroup.indexOf('{ id: "review-settings"'),
    "審核表設定應在審核設定之後",
  );
  assert(
    auditGroup.indexOf('{ id: "review-form-settings"') > auditGroup.indexOf('reviewTab: "progress"'),
    "審核表設定應在進度查詢之後、為審核作業區最後一項",
  );
});

/* ---------- 2. 移出：審核設定頁剩三區 ---------- */
check("2. 移出：審核設定頁剩三區，無第 6 區、無舊寫入", () => {
  has(reviewSettingsPage, "負責小組", "審核設定頁應有負責小組區");
  lacks(reviewSettingsPage, "<h2>審核流程公版</h2>", "審核設定頁不應再有審核流程公版區（v1.89.63 已移除）");
  lacks(reviewSettingsPage, "<h2>每類別審核關卡</h2>", "審核設定頁不應再有每類別審核關卡區（v1.89.63 已移除）");
  lacks(reviewSettingsPage, "<h2>指標送審方式</h2>", "審核設定頁不應再有指標送審方式區（v1.89.66 已移除）");
  has(reviewSettingsPage, "修審提醒設定", "審核設定頁應有修審提醒單一設定區");
  lacks(reviewSettingsPage, "<h2>審核表設定</h2>", "審核設定頁不應再有審核表設定區（已移出為獨立頁）");
  lacks(reviewSettingsPage, "openCheckModal", "審核設定頁不應再有審核表彈窗開啟函式");
  lacks(reviewSettingsPage, "saveCheckModal", "審核設定頁不應再有審核表儲存函式");
  lacks(reviewSettingsPage, "clearCheckCustom", "審核設定頁不應再有審核表取消自訂函式");
  lacks(reviewSettingsPage, "CHECK_ITEM_CATEGORIES", "審核設定頁不應再有審核表類別卡片常數");
  lacks(reviewSettingsPage, "設定確認項目", "審核設定頁不應再有設定確認項目按鈕");
  lacks(reviewSettingsPage, "reviewFormItems", "審核設定頁不應再讀寫舊版每類別設定（矩陣由獨立頁寫入）");
  lacks(reviewSettingsPage, "reviewFormMatrix", "審核設定頁不應讀寫矩陣（矩陣由獨立頁寫入）");
});

/* ---------- 3. 表格五欄 ---------- */
check("3. 表格五欄：關卡名稱／流程類別／適用文件類別或指標／確認內容／是否可不適用＋新增／刪除／恢復預設／儲存", () => {
  has(reviewFormSettingsPage, "<th>關卡名稱</th>", "表格應有關卡名稱欄");
  has(reviewFormSettingsPage, "<th>流程類別</th>", "表格應有流程類別欄");
  has(reviewFormSettingsPage, "<th>適用文件類別或指標</th>", "表格應有適用文件類別或指標欄");
  has(reviewFormSettingsPage, "<th>確認內容</th>", "表格應有確認內容欄");
  has(reviewFormSettingsPage, "<th>是否可不適用</th>", "表格應有是否可不適用欄（v1.89.58 更名）");
  has(reviewFormSettingsPage, "review-form-matrix", "表格應為矩陣表（review-form-matrix）");
  has(reviewFormSettingsPage, "新增確認項目", "應有新增確認項目入口");
  has(reviewFormSettingsPage, "刪除", "每列應有刪除按鈕（必要項目除外）");
  has(reviewFormSettingsPage, "恢復 Word 2024 預設", "應有恢復 Word 2024 預設鈕");
  has(reviewFormSettingsPage, "儲存設定", "應有儲存設定鈕");
  lacks(reviewFormSettingsPage, "REVIEW_CONFIRM_ITEMS", "關卡名稱欄已無套用預設下拉，不應再引用八群常數（v1.89.59）");
  has(reviewFormSettingsPage, "REVIEW_FORM_FLOW_KINDS", "流程類別應取制定／修訂／廢止常數");
  has(reviewFormSettingsPage, "buildDefaultReviewFormMatrix", "未設定時應顯示 Word 2024 預設矩陣");
});

/* ---------- 4. 模型正規化 ---------- */
check("4. 模型：矩陣列正規化（有效保留、空文字捨棄、必要鎖定、流程過濾、類別去重、無子類欄；v1.89.58：自訂群組保留）", () => {
  const rows = lib.normalizeReviewFormMatrix([
    { id: "content", group: "內容", kind: "common", text: "內容正確、簡潔、流暢。", appliesToCategories: ["專科照護標準", "專科照護標準", " ", "衛教教材"], appliesToFlows: ["制定", "修訂", "審閱", "廢止"], canBeNotApplicable: true },
    { id: "custom-1", group: "大綱", kind: "specific", text: "自訂大綱。", appliesToCategories: ["護理指標"], appliesToFlows: ["制定"], canBeNotApplicable: true },
    { id: "bad-empty", group: "大綱", kind: "specific", text: "   ", appliesToCategories: ["護理指標"], appliesToFlows: ["制定"] },
    { id: "bad-group", group: "自訂群組", kind: "specific", text: "群組不在八群內。", appliesToCategories: ["護理指標"], appliesToFlows: ["制定"] },
    { id: "outline-x", group: "大綱", kind: "specific", text: "子類欄應捨棄。", appliesToSubCategories: ["專科"], appliesToCategories: ["專科照護標準"], appliesToFlows: [] },
  ]);
  assert(rows.length === 4, `應只保留 4 列有效列（空文字捨棄，自訂群組自 v1.89.58 起保留），實際 ${rows.length} 列`);
  assert(rows.some((r) => r.id === "bad-group" && r.group === "自訂群組"), "自訂群組名稱正規化時應保留（v1.89.58 關卡名稱自由文字）");
  const content = rows.find((r) => r.id === "content");
  assert(content.canBeNotApplicable === false, "必要項目 content 正規化時應鎖定不可不適用");
  assert(eq(content.appliesToCategories, ["專科照護標準", "衛教教材"]), "適用類別應去重去空白");
  assert(eq(content.appliesToFlows, ["制定", "修訂", "廢止"]), "流程只認制定／修訂／廢止（審閱應濾掉），空值預設全選不適用於此列");
  const outline = rows.find((r) => r.id === "outline-x");
  assert(!("appliesToSubCategories" in outline), "矩陣列不應帶 appliesToSubCategories（標籤已編碼子類）");
  assert(eq(outline.appliesToFlows, []), "流程空陣列應保留（不適用於任何流程），不得預設全選");
  // 未傳流程時預設全選。
  const [def] = lib.normalizeReviewFormMatrix([
    { id: "x", group: "內容", kind: "common", text: "t", appliesToCategories: ["護理指標"] },
  ]);
  assert(eq(def.appliesToFlows, ["制定", "修訂", "廢止"]), "未傳流程時應預設全選");
});

/* ---------- 5. 預設矩陣 ---------- */
check("5. 預設矩陣：26 列、八群順序、同文合併／異文分列、子類變體只勾對應標籤、流程全選、無範例填寫值", () => {
  const matrix = lib.buildDefaultReviewFormMatrix(LABELS);
  assert(matrix.length === 26, `預設矩陣應為 26 列（v1.89.58：不再自動附加作業標準專屬列），實際 ${matrix.length} 列`);
  const groups = [...new Set(matrix.map((r) => r.group))];
  assert(
    eq(groups, ["大綱", "編排", "日期", "字型", "參考資料", "內容", "衛教表面效度", "圖／照片／影片／音樂來源"]),
    `列順應依八群排列，實際為 ${groups.join("／")}`,
  );
  const fontRows = matrix.filter((r) => r.id === "font");
  assert(fontRows.length === 2, "字型同 id 不同文字應分兩列（一般版／衛教版）");
  assert(
    eq(fontRows[0].appliesToCategories, ["護理指標", "專科照護標準", "作業指導書", "照護標準(管路)", "護理技術"]),
    "字型一般版應適用五類（衛教教材、作業標準除外）",
  );
  assert(eq(fontRows[1].appliesToCategories, ["衛教教材"]), "字型衛教版應只適用衛教教材");
  assert(!matrix.some((r) => r.id === "outline-qc"), "預設矩陣不應再有品管大綱列（作業標準專屬，v1.89.58）");
  const contentRows = matrix.filter((r) => r.id === "content");
  assert(contentRows.length === 2, "內容同 id 不同文字應分兩列（一般版／衛教版）");
  assert(contentRows[1].text.includes("用語適合民眾閱讀"), "內容衛教版應含「用語適合民眾閱讀」");
  assert(matrix.find((r) => r.id === "outline-specialty").appliesToCategories.join() === "專科照護標準", "專科大綱應只勾專科照護標準");
  assert(matrix.find((r) => r.id === "outline-tubing").appliesToCategories.join() === "照護標準(管路)", "管路大綱應只勾照護標準(管路)");
  assert(matrix.find((r) => r.id === "outline-tubing").appliesToCategories.join() === "照護標準(管路)", "管路大綱應只勾照護標準(管路)");
  assert(matrix.every((r) => eq(r.appliesToFlows, ["制定", "修訂", "廢止"])), "預設矩陣每列流程應全選");
  assert(matrix.every((r) => r.text.trim() !== ""), "預設矩陣每列確認內容皆不可為空");
  const json = JSON.stringify(matrix);
  for (const value of ["護理-腫瘤-3-0029", "非黑色素瘤皮膚癌照護標準", "廖O凱", "114/10/31", "9B"]) {
    assert(!json.includes(value), `預設矩陣不應出現範例填寫值「${value}」`);
  }
  // 一列範例（回報用）：專科大綱列。
  const example = matrix.find((r) => r.id === "outline-specialty");
  assert(example.group === "大綱" && example.appliesToFlows.length === 3, "範例列應為大綱關卡、流程全選");
});

/* ---------- 6. 解析：標籤＋流程 ---------- */
check("6. 解析：矩陣按標籤＋流程比對；共通列自動適用全部類別（v1.89.58）；審閱視同修訂；同 id 第一列優先；全無命中才回 null", () => {
  const settings = {
    reviewFormMatrix: lib.normalizeReviewFormMatrix([
      { id: "a", group: "大綱", kind: "specific", text: "A 只修訂。", appliesToCategories: ["專科照護標準", "衛教教材"], appliesToFlows: ["修訂"], canBeNotApplicable: true },
      { id: "b", group: "內容", kind: "common", text: "B 制定修訂。", appliesToCategories: ["專科照護標準"], appliesToFlows: ["制定", "修訂"], canBeNotApplicable: false },
      { id: "b", group: "內容", kind: "common", text: "B 廢止版文字。", appliesToCategories: ["專科照護標準"], appliesToFlows: ["廢止"], canBeNotApplicable: false },
      { id: "c", group: "字型", kind: "common", text: "C 衛教專用。", appliesToCategories: ["衛教教材"], appliesToFlows: ["制定", "修訂", "廢止"], canBeNotApplicable: true },
    ]),
  };
  const revise = lib.resolveReviewFormMatrixItems(settings, "照護標準", "專科", "修訂");
  assert(revise && eq(revise.map((i) => i.id), ["a", "b", "c"]), "專科／修訂應解析到 A、B、C 三列（C 為共通列，自動適用）");
  const review = lib.resolveReviewFormMatrixItems(settings, "照護標準", "專科", "審閱");
  assert(review && eq(review.map((i) => i.id), ["a", "b", "c"]), "審閱應視同修訂解析");
  const abolish = lib.resolveReviewFormMatrixItems(settings, "照護標準", "專科", "廢止");
  assert(abolish && abolish.length === 2 && abolish[0].text === "B 廢止版文字。", "專科／廢止應解析到 B 廢止版文字＋C（同 id 第一列優先於該流程）");
  assert(abolish && eq(abolish.map((i) => i.id), ["b", "c"]), "專科／廢止應為 B、C 兩列");
  const create = lib.resolveReviewFormMatrixItems(settings, "照護標準", "專科", "制定");
  assert(create && eq(create.map((i) => i.id), ["b", "c"]), "專科／制定應解析到 B、C（A 只修訂；C 共通列自動適用）");
  const edu = lib.resolveReviewFormMatrixItems(settings, "衛教教材", "", "修訂");
  assert(edu && eq(edu.map((i) => i.id), ["a", "b", "c"]), "衛教／修訂應解析到 A、B、C 三列（B 共通列自動適用）");
  const none = lib.resolveReviewFormMatrixItems(settings, "照護標準", "技術", "修訂");
  assert(none && eq(none.map((i) => i.id), ["b", "c"]), "無獨立標籤的子類（技術）應解析到共通列 B、C（v1.89.58 不再回 null）");
  const noKind = lib.resolveReviewFormMatrixItems(settings, "照護標準", "專科", "");
  assert(noKind && eq(noKind.map((i) => i.id), ["a", "b", "c"]), "未傳流程時不過濾流程，但同 id 去重（B 兩版文字只取第一列）");
});

/* ---------- 7. 遷移 ---------- */
check("7. 遷移：舊每類別設定→矩陣（標籤對照、子類限制跟著走、流程全選、舊欄保留、只遷移一次）", () => {
  assert(eq(lib.labelsForLegacyReviewFormKey("照護標準", LABELS), ["專科照護標準", "照護標準(管路)"]), "類別 key 應對應全部標籤");
  assert(eq(lib.labelsForLegacyReviewFormKey("照護標準／專科", LABELS), ["專科照護標準"]), "子類 key 應對應單一標籤");
  assert(eq(lib.labelsForLegacyReviewFormKey("預設", LABELS), LABELS), "「預設」應對應全部標籤");
  assert(eq(lib.labelsForLegacyReviewFormKey("未知類別", LABELS), []), "未知 key 應對應空標籤（舊值由 fallback 覆蓋）");
  const legacy = {
    "照護標準": [
      { id: "content", group: "內容", kind: "common", text: "內容正確、簡潔、流暢。", canBeNotApplicable: false },
      { id: "outline-specialty", group: "大綱", kind: "specific", text: "專科大綱文字。", appliesToSubCategories: ["專科"], canBeNotApplicable: true },
    ],
    "衛教教材": [
      { id: "content", group: "內容", kind: "common", text: "內容正確、簡潔、流暢，用語適合民眾閱讀。", canBeNotApplicable: false },
    ],
  };
  const norm = lib.normalizeDocumentApprovalSettings({ reviewFormItems: legacy });
  assert(norm.reviewFormMatrix.length === 3, `遷移後應為 3 列（content 一般版、專科大綱、content 衛教版），實際 ${norm.reviewFormMatrix.length} 列`);
  const contentGeneral = norm.reviewFormMatrix.find((r) => r.id === "content" && !r.text.includes("用語"));
  assert(eq(contentGeneral.appliesToCategories, ["專科照護標準", "照護標準(管路)"]), "content 一般版應勾專科＋管路兩欄");
  assert(eq(contentGeneral.appliesToFlows, ["制定", "修訂", "廢止"]), "遷移列流程應全選");
  const specialty = norm.reviewFormMatrix.find((r) => r.id === "outline-specialty");
  assert(eq(specialty.appliesToCategories, ["專科照護標準"]), "專科大綱遷移後應只勾專科照護標準（子類限制跟著走）");
  assert(eq(Object.keys(norm.reviewFormItems), ["照護標準", "衛教教材"]), "舊欄應保留在設定檔內（作 fallback）");
  // 冪等：正規化遷移結果不重複產生。
  const norm2 = lib.normalizeDocumentApprovalSettings(JSON.parse(JSON.stringify(norm)));
  assert(norm2.reviewFormMatrix.length === 3, "重複正規化不應重複產生列");
  // 只遷移一次：已存矩陣時，管理員取消勾選／刪除列不會被舊值還原。
  const edited = lib.normalizeDocumentApprovalSettings({
    reviewFormItems: legacy,
    reviewFormMatrix: [
      { id: "content", group: "內容", kind: "common", text: "內容正確、簡潔、流暢。", appliesToCategories: ["專科照護標準"], appliesToFlows: ["制定", "修訂", "廢止"], canBeNotApplicable: false },
    ],
  });
  assert(edited.reviewFormMatrix.length === 1, "已存矩陣時不應再遷移舊值（管理員取消勾選管路欄應保留）");
  assert(eq(edited.reviewFormMatrix[0].appliesToCategories, ["專科照護標準"]), "已存矩陣的適用類別不應被舊值聯集還原");
  // 遷移不丟值：舊值解析（矩陣優先）與舊 fallback 一致。
  const eff = lib.resolveEffectiveReviewCheckItems(norm, "照護標準", "專科", "修訂");
  assert(eff.some((i) => i.id === "outline-specialty" && i.text === "專科大綱文字。"), "遷移後專科案應解析到舊專科大綱文字");
  const effTubing = lib.resolveEffectiveReviewCheckItems(norm, "照護標準", "管路", "修訂");
  assert(!effTubing.some((i) => i.id === "outline-specialty"), "遷移後管路案不應解析到專科大綱");
  const effTech = lib.resolveEffectiveReviewCheckItems(norm, "照護標準", "技術", "修訂");
  assert(effTech.some((i) => i.id === "content"), "無標籤子類（技術）應解析到矩陣共通列（v1.89.58：共通列自動適用，矩陣有命中即不再走舊值 fallback）");
  assert(!effTech.some((i) => i.id === "outline-specialty"), "無標籤子類（技術）不應解析到只勾專科的專科大綱");
});

/* ---------- 8. 建案快照 ---------- */
check("8. 建案快照：制定與廢止解析到不同列；找不到適用列時沿用 Word 預設、不擋送審", () => {
  const settings = {
    templates: {},
    publicTemplates: undefined,
    reviewFormMatrix: lib.normalizeReviewFormMatrix([
      { id: "create-only", group: "大綱", kind: "specific", text: "制定專用確認。", appliesToCategories: ["專科照護標準"], appliesToFlows: ["制定"], canBeNotApplicable: true },
      { id: "revise-only", group: "大綱", kind: "specific", text: "修訂專用確認。", appliesToCategories: ["專科照護標準"], appliesToFlows: ["修訂"], canBeNotApplicable: true },
      { id: "shared", group: "內容", kind: "common", text: "內容正確、簡潔、流暢。", appliesToCategories: ["專科照護標準"], appliesToFlows: ["制定", "修訂", "廢止"], canBeNotApplicable: false },
    ]),
  };
  const doc = makeDoc();
  const draftDoc = { ...makeDoc(), status: "草稿" };
  const build = (kind) =>
    lib.buildReviewCaseForDoc(
      kind === "制定" ? draftDoc : doc,
      kind,
      { revisionContent: "理由", abolishReason: "理由", submitNote: "", impactScope: "", alternativeDoc: "", revisionDiff: [] },
      lib.cloneTemplateSteps(kind === "廢止" ? lib.V4_ABOLISH_TEMPLATE_STEPS : lib.V4_REVISION_TEMPLATE_STEPS),
      scopeOf(),
      actor,
      [],
      {
        flowVersion: "v4",
        checkItems: lib.resolveEffectiveReviewCheckItems(settings, "照護標準", "專科", kind),
      },
    );
  const created = build("制定");
  assert(created.ok, "制定建案應成功");
  assert(created.reviewCase.checkItems.some((i) => i.id === "create-only"), "制定案快照應含制定專用列");
  assert(!created.reviewCase.checkItems.some((i) => i.id === "revise-only"), "制定案快照不應含修訂專用列");
  const revised = build("修訂");
  assert(revised.ok, "修訂建案應成功");
  assert(revised.reviewCase.checkItems.some((i) => i.id === "revise-only"), "修訂案快照應含修訂專用列");
  assert(!revised.reviewCase.checkItems.some((i) => i.id === "create-only"), "修訂案快照不應含制定專用列");
  // 找不到適用列：矩陣全不勾該類別時沿用 Word 預設，建案不擋。
  const emptySettings = {
    templates: {},
    reviewFormMatrix: lib.normalizeReviewFormMatrix([
      { id: "x", group: "大綱", kind: "specific", text: "只適用衛教。", appliesToCategories: ["衛教教材"], appliesToFlows: ["制定", "修訂", "廢止"], canBeNotApplicable: true },
    ]),
  };
  const fallbackItems = lib.resolveEffectiveReviewCheckItems(emptySettings, "照護標準", "專科", "修訂");
  assert(fallbackItems.some((i) => i.id === "outline-specialty"), "找不到適用列時應沿用 Word 2024 預設（專科大綱）");
  const fallbackBuilt = lib.buildReviewCaseForDoc(
    doc,
    "修訂",
    { revisionContent: "理由", abolishReason: "", submitNote: "", impactScope: "", alternativeDoc: "", revisionDiff: [] },
    lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS),
    scopeOf(),
    actor,
    [],
    { flowVersion: "v4", checkItems: fallbackItems },
  );
  assert(fallbackBuilt.ok, "沿用 Word 預設建案應成功，不擋送審");
});

/* ---------- 9. 新增／刪除／改寫／不適用鎖定 ---------- */
check("9. 確認項目新增／刪除／改寫／不適用鎖定", () => {
  const base = lib.buildDefaultReviewFormMatrix(LABELS);
  // 新增列：解析得到。
  const withAdded = {
    reviewFormMatrix: [
      ...base,
      { id: "custom-1", group: "大綱", kind: "common", text: "新增的確認項目。", appliesToCategories: ["專科照護標準"], appliesToFlows: ["修訂"], canBeNotApplicable: true },
    ],
  };
  const added = lib.resolveEffectiveReviewCheckItems(withAdded, "照護標準", "專科", "修訂");
  assert(added.some((i) => i.id === "custom-1" && i.text === "新增的確認項目。"), "新增列應可被解析");
  // 刪除列：不再解析。
  const removed = {
    reviewFormMatrix: base.filter((r) => r.id !== "format-size"),
  };
  const afterDelete = lib.resolveEffectiveReviewCheckItems(removed, "照護標準", "專科", "修訂");
  assert(!afterDelete.some((i) => i.id === "format-size"), "刪除列後不應再被解析");
  // 改寫文字：新案快照為新文字。
  const rewritten = {
    reviewFormMatrix: base.map((r) =>
      r.id === "format-size" ? { ...r, text: "改寫後的字型大小文字。" } : r,
    ),
  };
  const items = lib.resolveEffectiveReviewCheckItems(rewritten, "照護標準", "專科", "修訂");
  assert(items.find((i) => i.id === "format-size").text === "改寫後的字型大小文字。", "改寫後新案應顯示新文字");
  // 必要項目鎖定（v1.89.60 Q2 A：不適用鎖不動，正規化仍強制 false；
  // Q1 A：刪除已放寬，頁面刪除鈕對必要列不再停用）。
  const locked = lib.normalizeReviewFormMatrix([
    { id: "content", group: "內容", kind: "common", text: "x", appliesToCategories: ["專科照護標準"], appliesToFlows: ["制定"], canBeNotApplicable: true },
    { id: "public-validity", group: "衛教表面效度", kind: "common", text: "y", appliesToCategories: ["衛教教材"], appliesToFlows: ["制定"], canBeNotApplicable: true },
  ]);
  assert(locked.every((r) => r.canBeNotApplicable === false), "必要項目 content／public-validity 正規化時應鎖定不可不適用");
  has(reviewFormSettingsPage, "disabled={required}", "頁面必要列的不適用勾選框應仍停用");
  has(reviewFormSettingsPage, "（必要項目，不可勾不適用；刪除已放寬）", "頁面應標示必要項目不可勾不適用、刪除已放寬");
  lacks(reviewFormSettingsPage, "必要項目，不可勾不適用、不可刪除", "頁面不應再寫必要項目不可刪除（v1.89.60 Q1 A 已放寬）");
  // 刪除鈕不再以 required 停用：刪除按鈕區塊內不應有 disabled。
  const deleteBtn = reviewFormSettingsPage.slice(reviewFormSettingsPage.indexOf("onClick={() => deleteRow(draftIndex)}"));
  assert(!deleteBtn.slice(0, 200).includes("disabled"), "頁面必要列的刪除鈕不應再停用");
});

/* ---------- 10. 關卡沿用現行解析 ---------- */
check("10. 關卡沿用現行解析：矩陣列不帶關卡；建案關卡改走各類帶入流程解析，呼叫點傳 kind", () => {
  const [row] = lib.normalizeReviewFormMatrix([
    { id: "x", group: "內容", kind: "common", text: "t", appliesToCategories: ["護理指標"], appliesToFlows: ["制定"], steps: [{ phase: "專業審查", role: "專家" }] },
  ]);
  assert(!("steps" in row), "矩陣列不應帶 steps 欄位（關卡不另造一套）");
  has(documentsPage, "resolveCategoryFlowSteps(settings, item.category, item.subCategory, kind)", "文件建案關卡改走各類帶入流程解析（v1.89.63，未帶入退回獨立流程模板）");
  has(documentsPage, "resolveEffectiveReviewCheckItems(settings, item.category, item.subCategory, kind)", "文件建案應傳 kind 解析矩陣");
  has(indicatorOverviewPage, "resolveEffectiveReviewCheckItems(", "指標建案應呼叫矩陣解析");
  has(indicatorOverviewPage, "row.subCategory,\n      kind,", "指標建案應傳 kind 解析矩陣");
  // 欄位級合併：只寫矩陣不動其他欄位。
  const current = lib.normalizeDocumentApprovalSettings({
    templates: { "照護標準": lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS) },
    review: { remindDaysBefore: [30], remindTimes: 1, overdueEscalateRole: "", manualRemindEnabled: true, annualReviewMonths: 12, revisionIntervalMonths: 36 },
    categories: ["護理指標", "專科照護標準"],
  });
  const after = lib.mergeApprovalSettingsPatch(current, {
    reviewFormMatrix: lib.buildDefaultReviewFormMatrix(LABELS).slice(0, 1),
  });
  assert(after.reviewFormMatrix.length === 1, "只寫矩陣應寫入新值");
  assert(after.templates["照護標準"].length === 10, "只寫矩陣不應動到關卡");
  assert(eq(after.review.remindDaysBefore, [30]), "只寫矩陣不應動到修審提醒");
  assert(eq(after.categories, ["護理指標", "專科照護標準"]), "只寫矩陣不應動到文件類別");
});

/* ---------- 11. 版號 ---------- */
check("版號：v1.89.58（src/version.ts 與 package.json 同步）", () => {
  assert(versionTs.includes('VERSION = "1.89.71"'), "src/version.ts 應為 1.89.71");
  assert(pkg.version === "1.89.71", "package.json 應為 1.89.71");
});

console.log(`\nPASS ${pass} checks`);
