/**
 * QI v1.89.66 審核流程設定改雙流程＋更名＋刪除指標送審方式：
 *
 * 使用者 2026-12-09 17:02：
 * 1. 負責小組方塊裡的「帶入審核流程」更名為「審核流程設定」（按鈕、彈窗標題、
 *    相關提示一併改，全 repo 不留舊名稱）。
 * 2. 彈窗內改為 2 個流程要設定：制定／修訂流程、廢止流程，各自獨立帶入模板、
 *    增減關卡、改順序、改名稱、改負責人員，不混成同一流程清單。
 * 3. 各類別的流程各自設定：6 類各自的制定／修訂流程與廢止流程獨立存，
 *    改 A 類不影響 B 類；帶入仍是複製語義（模板改了不影響已帶入的）。
 * 4. 刪除「指標送審方式」這一項：審核設定頁拿掉該區，不留提示、不留連結；
 *    解析器裡對分開設定的讀取一併清掉（舊存值保留在資料裡、不刪除），
 *    不留死碼。
 * 5. 審核設定頁刪完後剩兩區（負責小組、修審提醒），版式不破。
 *
 * 資料結構：settings.categoryFlows[模板 key] 由單一關卡陣列改為
 * { createReviseSteps, abolishSteps }；舊單一陣列正規化時拆開
 * （全行政關→廢止流程，其餘→制定／修訂流程）。
 * 建案解析 resolveCategoryFlowSteps：制定／修訂／審閱走該類的制定／修訂流程，
 * 廢止走該類的廢止流程；未設定退回獨立流程模板的對應模板，再退回公版預設。
 */
import { createRequire } from "node:module";
import { writeFileSync, readFileSync, readdirSync, statSync } from "node:fs";
import { resolve, join } from "node:path";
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
function eq(actual, expected, msg) {
  assert(
    JSON.stringify(actual) === JSON.stringify(expected),
    `${msg}（實際 ${JSON.stringify(actual)}，預期 ${JSON.stringify(expected)}）`,
  );
}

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
  "/tmp/two-flows-settings-test.ts",
  `export { DEFAULT_REVIEW_FLOW_TEMPLATES, V4_ABOLISH_TEMPLATE_STEPS, V4_CREATE_TEMPLATE_STEPS, V4_REVISION_TEMPLATE_STEPS, cloneReviewFlowTemplates, cloneTemplateSteps, normalizeCategoryFlows, normalizeDocumentApprovalSettings, normalizeIndicatorApprovalSettings, normalizeReviewFlowTemplates, resolveCategoryFlowSteps, reviewFlowTemplateIdForKind, validateReviewFlowTemplateSteps } from "${ROOT}/src/lib/documents";\n`,
);
await build({
  entryPoints: ["/tmp/two-flows-settings-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/two-flows-settings-test.cjs",
  logLevel: "silent",
  loader: { ".css": "empty" },
  jsx: "automatic",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/two-flows-settings-test.cjs")(
  "/tmp/two-flows-settings-test.cjs",
);

const docsLib = readFileSync(resolve(ROOT, "src/lib/documents.ts"), "utf8");
const reviewSettingsPage = readFileSync(
  resolve(ROOT, "src/features/ReviewSettingsPage.tsx"),
  "utf8",
);
const subCategoryFlow = readFileSync(
  resolve(ROOT, "src/features/SubCategoryFlowSettings.tsx"),
  "utf8",
);
const reviewFlowPage = readFileSync(
  resolve(ROOT, "src/features/ReviewFlowSettingsPage.tsx"),
  "utf8",
);
const versionTs = readFileSync(resolve(ROOT, "src/version.ts"), "utf8");

function walkSrc(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walkSrc(full));
    else if (/\.(ts|tsx)$/.test(entry)) out.push(full);
  }
  return out;
}

/* ---------------- 1. 更名：全 repo 不留舊名稱 ---------------- */

check("更名：負責小組方塊按鈕為「審核流程設定」，src 全無「帶入審核流程」", () => {
  has(subCategoryFlow, "審核流程設定", "每類卡片應有審核流程設定按鈕");
  has(subCategoryFlow, "審核流程設定：", "彈窗標題應為「審核流程設定：…」");
  const offenders = walkSrc(resolve(ROOT, "src")).filter((file) =>
    readFileSync(file, "utf8").includes("帶入審核流程"),
  );
  eq(offenders, [], "src 下不應再有「帶入審核流程」字串（歷史註解亦已改寫）");
  lacks(reviewFlowPage, "帶入審核流程", "獨立審核流程設定頁說明亦不應留舊名稱");
  lacks(docsLib, "帶入審核流程", "documents.ts 註解亦不應留舊名稱");
});

/* ---------------- 2. 雙流程資料結構 ---------------- */

check("雙流程資料結構：每類 { createReviseSteps, abolishSteps }，正規化拆舊陣列", () => {
  has(docsLib, "interface CategoryFlowSetting", "應有 CategoryFlowSetting 型別");
  has(docsLib, "createReviseSteps: DocumentApprovalTemplateStep[]", "應有制定／修訂流程欄位");
  has(docsLib, "abolishSteps: DocumentApprovalTemplateStep[]", "應有廢止流程欄位");
  const out = lib.normalizeCategoryFlows({
    "護理指標": {
      createReviseSteps: lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS),
      abolishSteps: lib.cloneTemplateSteps(lib.V4_ABOLISH_TEMPLATE_STEPS),
    },
  });
  eq(out["護理指標"].createReviseSteps.length, 10, "制定／修訂流程應為 10 關");
  eq(out["護理指標"].abolishSteps.length, 5, "廢止流程應為 5 關");
  eq(lib.normalizeCategoryFlows(undefined), {}, "未存過為空物件");
  const normalized = lib.normalizeDocumentApprovalSettings({
    categoryFlows: {
      "護理指標": {
        createReviseSteps: lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS),
        abolishSteps: [],
      },
    },
  });
  eq(normalized.categoryFlows["護理指標"].abolishSteps, [], "空廢止流程應保留為空陣列（未設定）");
});

check("雙流程檢核：制定／修訂缺專家擋下；廢止缺組長擋下；預設兩流程皆通過", () => {
  const oneExpert = lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS).filter(
    (_, idx) => idx !== 0,
  );
  const blocked = lib.validateReviewFlowTemplateSteps({ kind: "修訂", steps: oneExpert });
  assert(!blocked.ok, "制定／修訂流程只剩 1 位專家時應擋下");
  const noLeader = lib.cloneTemplateSteps(lib.V4_ABOLISH_TEMPLATE_STEPS).filter(
    (step) => step.role !== "組長",
  );
  const blockedAbolish = lib.validateReviewFlowTemplateSteps({ kind: "廢止", steps: noLeader });
  assert(!blockedAbolish.ok, "廢止流程缺組長關應擋下");
  for (const template of lib.DEFAULT_REVIEW_FLOW_TEMPLATES) {
    const result = lib.validateReviewFlowTemplateSteps(template);
    assert(result.ok, `預設模板「${template.name}」應通過檢核：${result.reason}`);
  }
});

/* ---------------- 3. 彈窗兩個流程區各自獨立設定 ---------------- */

check("彈窗兩個流程區：制定／修訂區與廢止區各自有挑選器、編輯器、清除", () => {
  has(subCategoryFlow, "制定／修訂流程", "彈窗應有制定／修訂流程區");
  has(subCategoryFlow, "廢止流程", "彈窗應有廢止流程區");
  has(subCategoryFlow, "從共通模板複製{title}", "制定／修訂區與廢止區應有模板挑選器（依流程區標題帶入）");
  has(subCategoryFlow, "從共通模板複製${title}模板", "挑選器應有對應流程區的 aria-label");
  has(subCategoryFlow, "createRevisePickerId", "制定／修訂流程應有獨立挑選器 state");
  has(subCategoryFlow, "abolishPickerId", "廢止流程應有獨立挑選器 state");
  has(subCategoryFlow, "createReviseDraft", "制定／修訂流程應有獨立草稿");
  has(subCategoryFlow, "abolishDraft", "廢止流程應有獨立草稿");
  has(subCategoryFlow, "V4_ABOLISH_TEMPLATE_STEPS", "廢止區編輯器預設應為廢止鏈");
  has(subCategoryFlow, "validateReviewFlowTemplateSteps", "儲存應按流程類別分別檢核");
  has(subCategoryFlow, "renderFlowSection", "兩流程區應由同一區段函式渲染（結構一致）");
});

/* ---------------- 4. 各類獨立：改 A 類不影響 B 類 ---------------- */

check("各類獨立：改 A 類制定流程不影響 B 類，改制定流程不影響廢止流程", () => {
  const customCreateRevise = lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS);
  customCreateRevise[0] = { ...customCreateRevise[0], name: "專家審查（甲）" };
  customCreateRevise.splice(9, 1); // 刪公告關，剩 9 關（仍通過解析，檢核另擋）
  const customAbolish = lib.cloneTemplateSteps(lib.V4_ABOLISH_TEMPLATE_STEPS).slice(0, 3);
  const settings = {
    categoryFlows: {
      "護理指標": {
        createReviseSteps: customCreateRevise,
        abolishSteps: customAbolish,
      },
      "衛教教材": {
        createReviseSteps: lib.cloneTemplateSteps(lib.V4_CREATE_TEMPLATE_STEPS),
        abolishSteps: [],
      },
    },
    reviewFlowTemplates: lib.cloneReviewFlowTemplates(lib.DEFAULT_REVIEW_FLOW_TEMPLATES),
    publicTemplates: null,
  };
  // A 類制定／修訂走自訂 9 關，廢止走自訂 3 關，互不影響。
  const aCreate = lib.resolveCategoryFlowSteps(settings, "護理指標", "", "制定");
  eq(aCreate.length, 9, "A 類制定應取自訂制定／修訂流程 9 關");
  eq(aCreate[0].name, "專家審查（甲）", "A 類制定應保留自訂關卡名稱");
  const aRevise = lib.resolveCategoryFlowSteps(settings, "護理指標", "", "修訂");
  eq(aRevise.length, 9, "A 類修訂應走同一制定／修訂流程 9 關");
  const aAbolish = lib.resolveCategoryFlowSteps(settings, "護理指標", "", "廢止");
  eq(aAbolish.length, 3, "A 類廢止應取自訂廢止流程 3 關（不受制定流程改動影響）");
  // B 類不受 A 類影響。
  const bCreate = lib.resolveCategoryFlowSteps(settings, "衛教教材", "", "制定");
  eq(bCreate.length, 10, "B 類制定應為自己的 10 關，不受 A 類影響");
  assert(bCreate[0].name === undefined, "B 類制定不應有 A 類的自訂關卡名稱");
  const bAbolish = lib.resolveCategoryFlowSteps(settings, "衛教教材", "", "廢止");
  eq(bAbolish.length, 5, "B 類廢止未設定時應退回廢止流程模板 5 關");
  // 指標子類先找「類別／子類」，找不到再找類別 key。
  const aSub = lib.resolveCategoryFlowSteps(settings, "護理指標", "結構類", "修訂");
  eq(aSub.length, 9, "指標子類修訂應退回類別 key「護理指標」的制定／修訂流程");
});

/* ---------------- 5. 建案解析：制定走制定流程、廢止走廢止流程 ---------------- */

check("建案解析：制定走制定流程、廢止走廢止流程；未設定退回模板再退回公版", () => {
  const settings = {
    categoryFlows: {
      "照護標準": {
        createReviseSteps: lib.cloneTemplateSteps(lib.V4_CREATE_TEMPLATE_STEPS),
        abolishSteps: lib.cloneTemplateSteps(lib.V4_ABOLISH_TEMPLATE_STEPS),
      },
    },
    reviewFlowTemplates: lib.cloneReviewFlowTemplates(lib.DEFAULT_REVIEW_FLOW_TEMPLATES),
    publicTemplates: null,
  };
  eq(
    lib.resolveCategoryFlowSteps(settings, "照護標準", "專科", "制定").filter((s) => s.role === "專家").length,
    2,
    "制定應走該類制定／修訂流程（專家 2 位）",
  );
  eq(
    lib.resolveCategoryFlowSteps(settings, "照護標準", "專科", "廢止").map((s) => s.role),
    ["組長", "執行幹事", "品管組副召集人", "品管組召集人", "品管組召集人"],
    "廢止應走該類廢止流程（行政鏈 5 關）",
  );
  eq(
    lib.resolveCategoryFlowSteps(settings, "照護標準", "專科", "審閱").length,
    5,
    "審閱應走獨立審閱流程 5 關（同廢止、不走專家，v1.89.70）",
  );
  const noCategoryFlow = {
    categoryFlows: {},
    reviewFlowTemplates: lib.cloneReviewFlowTemplates(lib.DEFAULT_REVIEW_FLOW_TEMPLATES),
    publicTemplates: null,
  };
  eq(
    lib.resolveCategoryFlowSteps(noCategoryFlow, "衛教教材", "", "制定").length,
    10,
    "未設定時制定應退回制定流程模板 10 關",
  );
  eq(
    lib.resolveCategoryFlowSteps(noCategoryFlow, "衛教教材", "", "廢止").length,
    5,
    "未設定時廢止應退回廢止流程模板 5 關",
  );
  const noTemplates = { categoryFlows: {}, reviewFlowTemplates: [], publicTemplates: null };
  eq(
    lib.resolveCategoryFlowSteps(noTemplates, "衛教教材", "", "制定").length,
    10,
    "模板刪光時制定應退回公版 10 關",
  );
  eq(
    lib.resolveCategoryFlowSteps(noTemplates, "衛教教材", "", "廢止").length,
    5,
    "模板刪光時廢止應退回公版 5 關",
  );
  // 只設定其中一流程時，另一流程退回模板，不互相牽連。
  const onlyCreate = {
    categoryFlows: {
      "護理技術": {
        createReviseSteps: lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS),
        abolishSteps: [],
      },
    },
    reviewFlowTemplates: lib.cloneReviewFlowTemplates(lib.DEFAULT_REVIEW_FLOW_TEMPLATES),
    publicTemplates: null,
  };
  eq(
    lib.resolveCategoryFlowSteps(onlyCreate, "護理技術", "", "廢止").length,
    5,
    "只設定制定／修訂流程時，廢止應退回廢止流程模板",
  );
});

/* ---------------- 6. 指標送審方式區已移除且無殘留引用 ---------------- */

check("指標送審方式區已移除：審核設定頁剩兩區，無殘留引用與死碼", () => {
  has(reviewSettingsPage, "負責小組", "負責小組區應保留");
  has(reviewSettingsPage, "修審提醒設定", "修審提醒區應保留");
  lacks(reviewSettingsPage, "<h2>指標送審方式</h2>", "不應再有指標送審方式區標題");
  lacks(reviewSettingsPage, "saveIndicatorMode", "不應再有儲存送審方式函式");
  lacks(reviewSettingsPage, "IndicatorApprovalMode", "不應再引用指標送審方式型別");
  lacks(reviewSettingsPage, "送審設定方式", "不應再有送審設定方式下拉");
  lacks(reviewSettingsPage, "分開設定的維度", "不應再有分開設定維度下拉");
  lacks(reviewSettingsPage, "同一頁三區", "頁首註解不應再寫三區");
  has(reviewSettingsPage, "同一頁兩區", "頁首註解應更新為兩區");
  lacks(docsLib, "resolveIndicatorApprovalTemplateSteps", "解析器不應再有分開設定解析函式（已刪除，無死碼）");
  lacks(subCategoryFlow, "指標送審方式", "負責小組元件不應引用指標送審方式");
});

check("指標分開設定舊存值保留在資料裡、解析不再讀取", () => {
  const stored = lib.normalizeIndicatorApprovalSettings({
    mode: "分開設定",
    splitBy: "依子類",
    templatesByGroup: { g1: lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS) },
    templatesBySubCategory: { 結構類: lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS) },
  });
  eq(stored.templatesByGroup.g1.length, 10, "舊分開設定存值應保留（不刪除使用者已存的值）");
  eq(stored.templatesBySubCategory["結構類"].length, 10, "舊依子類存值應保留");
  const settings = {
    categoryFlows: {},
    reviewFlowTemplates: undefined,
    publicTemplates: null,
    indicator: stored,
  };
  const resolved = lib.resolveCategoryFlowSteps(settings, "護理指標", "結構類", "修訂");
  eq(resolved.length, 10, "解析應走流程模板，不讀舊分開設定存值");
});

/* ---------------- 7. 版號 ---------------- */

check("版號 v1.89.70", () => {
  has(versionTs, 'VERSION = "1.89.70"', "src/version.ts 應為 1.89.70");
  has(versionTs, 'BUILD_DATE = "2026-12-09"', "BUILD_DATE 應為 2026-12-09");
});

console.log(`\n${pass} checks passed`);
