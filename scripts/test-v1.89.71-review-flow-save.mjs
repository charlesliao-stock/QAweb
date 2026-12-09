/**
 * QI v1.89.71 流程修訂完無法儲存（使用者 2026-12-09 回報）：
 * 「應該要能全部改好再一起存」——編輯器讓他把全部修改做完再一次儲存，
 * 不要中途被擋、不要叫他先按恢復預設再重做。
 *
 * 根因 1：舊存檔 8 關沒有 work 欄位，effectiveStepWork 預設全部算審核，
 * 派工數 0，validateSubCategoryFlowSteps 要求至少一關派工，儲存前檢核
 * 直接 return、不寫庫。normalizeReviewFlowTemplates 載入時沒有呼叫
 * upgradeLegacyV4FlowSteps，舊 8 關原樣進編輯器；公版與生效流程讀取時
 * 會升級，唯獨編輯儲存這條路沒有。
 * 根因 2：ApprovalStepsEditor 的 addStep 把新關直接 append 到陣列尾端
 * （工作預設審核），若公告關已在最後，新關會落在公告關之後，
 * validateTemplateSteps 要求公告只能有一關且必須是最後一關，儲存被擋。
 *
 * 1. 舊 8 關經 normalizeReviewFlowTemplates 載入 → 編輯 → 儲存檢核通過
 *    （共用流程路徑：resolveSharedFlowSteps → validate → applySharedFlowSteps）。
 * 2. 舊 8 關各類流程同樣路徑通過（normalizeCategoryFlows → 制定／修訂 10 關
 *    儲存通過；舊 4 關廢止 → 5 關儲存通過）。
 * 3. 新 10 關後新增第 11 關再儲存通過（新關在公告關之前、公告仍是最後一關；
 *    對照：加在公告之後仍擋下）。
 * 4. 暫時不合規的草稿可以繼續編輯、按儲存才顯示錯誤（工作下拉不再編輯期
 *    擋人；草稿狀態可暫時沒有派工關、公告暫時不在最後）。
 * 5. 廢止 5 關儲存通過（abolishPath 繞過派工檢核，不誤擋）。
 * 6. 儲存失敗錯誤訊息顯示在頁面上（兩儲存頁 setError／setLocalError 路徑
 *    保留，儲存鈕只在儲存中停用，不永久 disable）。
 * 7. 自訂流程不受載入升級影響；舊 7 關制定公版載入亦升為 10 關。
 * 8. 版號 1.89.71。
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
  "/tmp/review-flow-save-test.ts",
  `export { V4_REVISION_TEMPLATE_STEPS, V4_ABOLISH_TEMPLATE_STEPS, cloneTemplateSteps, cloneReviewFlowTemplates, normalizeReviewFlowTemplates, normalizeCategoryFlows, normalizeDocumentApprovalSettings, validateReviewFlowTemplateSteps, validateTemplateSteps, upgradeLegacyV4FlowSteps, resolveSharedFlowSteps, applySharedFlowSteps, effectiveStepWork, isDispatchStep, isAnnounceStep, defaultFlowVocabulary } from "${ROOT}/src/lib/documents";\n`,
);
await build({
  entryPoints: ["/tmp/review-flow-save-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/review-flow-save-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/review-flow-save-test.cjs")(
  "/tmp/review-flow-save-test.cjs",
);

const documentsSrc = readFileSync(resolve(ROOT, "src/lib/documents.ts"), "utf8");
const editorSrc = readFileSync(resolve(ROOT, "src/features/ApprovalStepsEditor.tsx"), "utf8");
const settingsSrc = readFileSync(resolve(ROOT, "src/features/ReviewFlowSettingsPage.tsx"), "utf8");
const subCatSrc = readFileSync(resolve(ROOT, "src/features/SubCategoryFlowSettings.tsx"), "utf8");
const versionSrc = readFileSync(resolve(ROOT, "src/version.ts"), "utf8");
const packageJson = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8"));

/** 舊存檔 v4 8 關修訂流程（無 work 欄位；第 8 關角色即「公告」）。 */
const OLD_8_REVISE = [
  { phase: "專業審查", role: "專家", enabled: true },
  { phase: "專業審查", role: "專家", enabled: true },
  { phase: "專業審查", role: "督導", enabled: true },
  { phase: "行政審查", role: "組員審核", enabled: true },
  { phase: "行政審查", role: "組長", enabled: true },
  { phase: "行政審查", role: "品管組副召集人", enabled: true },
  { phase: "行政審查", role: "品管組召集人", enabled: true },
  { phase: "行政審查", role: "公告", enabled: true },
];
/** 舊存檔 v4 4 關廢止流程（無 work 欄位）。 */
const OLD_4_ABOLISH = [
  { phase: "行政審查", role: "組長", enabled: true },
  { phase: "行政審查", role: "品管組副召集人", enabled: true },
  { phase: "行政審查", role: "品管組召集人", enabled: true },
  { phase: "行政審查", role: "公告", enabled: true },
];
/** 更舊的 7 關制定公版（只有 1 位專家）。 */
const OLD_7_CREATE = [
  { phase: "專業審查", role: "專家", enabled: true },
  { phase: "專業審查", role: "督導", enabled: true },
  { phase: "行政審查", role: "組員審核", enabled: true },
  { phase: "行政審查", role: "組長", enabled: true },
  { phase: "行政審查", role: "品管組副召集人", enabled: true },
  { phase: "行政審查", role: "品管組召集人", enabled: true },
  { phase: "行政審查", role: "公告", enabled: true },
];

/**
 * 模擬 UI 儲存路徑（ReviewFlowSettingsPage.saveTemplate／
 * SubCategoryFlowSettings.saveFlowSetting 的 lib 層等價操作）：
 * 載入正規化 → 打開編輯器（clone 當草稿）→ 改關卡 → 儲存檢核。
 */
function uiSavePath(template) {
  const draft = lib.cloneTemplateSteps(template.steps);
  return {
    draft,
    check: lib.validateReviewFlowTemplateSteps({
      kind: template.kind,
      steps: draft,
      vocabulary: template.vocabulary,
    }),
  };
}

/* ---------------- 1. 舊 8 關共用流程：載入 → 編輯 → 儲存通過 ---------------- */

check("舊 8 關共用流程：normalize 載入即升 10 關，編輯後儲存檢核通過", () => {
  // v1.89.70 的 bug：舊 8 關原樣進編輯器，work 全預設審核、派工數 0，儲存被擋。
  const raw8 = lib.cloneTemplateSteps(OLD_8_REVISE);
  assert(
    !raw8.some((s) => lib.effectiveStepWork(s) === "派工"),
    "舊 8 關本身應無派工關（bug 前提）",
  );
  assert(
    !lib.validateReviewFlowTemplateSteps({ kind: "修訂", steps: raw8 }).ok,
    "舊 8 關未升級直接儲存應被擋（對照，確認 bug 前提成立）",
  );
  // 真實 UI 載入路徑：normalizeDocumentApprovalSettings → normalizeReviewFlowTemplates。
  const settings = lib.normalizeDocumentApprovalSettings({
    reviewFlowTemplates: [
      { id: "create", name: "制定流程", kind: "制定", steps: lib.cloneTemplateSteps(OLD_7_CREATE) },
      { id: "revise", name: "修訂流程", kind: "修訂", steps: lib.cloneTemplateSteps(OLD_8_REVISE) },
      { id: "abolish", name: "廢止流程", kind: "廢止", steps: lib.cloneTemplateSteps(OLD_4_ABOLISH) },
    ],
  });
  const revise = settings.reviewFlowTemplates.find((t) => t.id === "revise");
  assert(revise.steps.length === 10, "載入後修訂模板應為 10 關");
  assert(lib.isDispatchStep(revise.steps[3]) && revise.steps[3].role === "組長", "載入後第 4 關應為組長派工關");
  assert(lib.isAnnounceStep(revise.steps[9]), "載入後最後一關應為公告關");
  // 打開編輯器（clone 當草稿）、改一關名稱、一次儲存。
  const { draft, check: saved } = uiSavePath(revise);
  draft[0] = { ...draft[0], name: "專家審查（一）" };
  const afterEdit = lib.validateReviewFlowTemplateSteps({
    kind: "修訂",
    steps: draft,
    vocabulary: revise.vocabulary,
  });
  assert(afterEdit.ok, `改完一次儲存應通過：${afterEdit.reason}`);
  assert(saved.ok, `未改直接儲存亦應通過：${saved.reason}`);
  // 共用流程路徑：resolveSharedFlowSteps 取修訂模板 → 儲存寫回制定＋修訂。
  const shared = lib.resolveSharedFlowSteps(settings.reviewFlowTemplates);
  assert(shared.length === 10, "共用流程應取升級後的 10 關");
  const sharedCheck = lib.validateReviewFlowTemplateSteps({
    kind: "修訂",
    steps: shared,
    vocabulary: revise.vocabulary,
  });
  assert(sharedCheck.ok, `共用流程儲存檢核應通過：${sharedCheck.reason}`);
  const synced = lib.applySharedFlowSteps(settings.reviewFlowTemplates, shared, revise.vocabulary);
  assert(
    synced.find((t) => t.id === "create").steps.length === 10 &&
      synced.find((t) => t.id === "revise").steps.length === 10,
    "共用流程儲存應同步寫回制定與修訂兩個模板（各 10 關）",
  );
  // 舊 7 關制定公版載入亦升為 10 關。
  const create = settings.reviewFlowTemplates.find((t) => t.id === "create");
  assert(create.steps.length === 10, "舊 7 關制定載入後應為 10 關");
});

/* ---------------- 2. 舊 8 關各類流程：載入 → 編輯 → 儲存通過 ---------------- */

check("舊 8 關各類流程：normalizeCategoryFlows 載入即升 10／5 關，儲存通過", () => {
  const settings = lib.normalizeDocumentApprovalSettings({
    categoryFlows: {
      "照護標準": {
        createReviseSteps: lib.cloneTemplateSteps(OLD_8_REVISE),
        abolishSteps: lib.cloneTemplateSteps(OLD_4_ABOLISH),
      },
      "衛教教材": lib.cloneTemplateSteps(OLD_8_REVISE),
      "護理技術": lib.cloneTemplateSteps(OLD_4_ABOLISH),
    },
  });
  const flows = settings.categoryFlows;
  assert(flows["照護標準"].createReviseSteps.length === 10, "照護標準制定／修訂應升為 10 關");
  assert(flows["照護標準"].abolishSteps.length === 5, "照護標準廢止應升為 5 關");
  assert(flows["衛教教材"].createReviseSteps.length === 10, "舊單一陣列 8 關應拆為制定／修訂 10 關");
  assert(flows["衛教教材"].abolishSteps.length === 0, "舊單一陣列 8 關的廢止流程應為空");
  assert(flows["護理技術"].abolishSteps.length === 5, "舊純行政鏈 4 關應拆為廢止 5 關");
  assert(flows["護理技術"].createReviseSteps.length === 0, "舊純行政鏈 4 關的制定／修訂流程應為空");
  // 各類儲存路徑（SubCategoryFlowSettings.saveFlowSetting 的檢核）：
  // 制定／修訂走修訂檢核、廢止走廢止檢核（abolishPath）。
  const createReviseCheck = lib.validateReviewFlowTemplateSteps({
    kind: "修訂",
    steps: flows["照護標準"].createReviseSteps,
    vocabulary: flows["照護標準"].vocabulary,
  });
  assert(createReviseCheck.ok, `各類制定／修訂儲存應通過：${createReviseCheck.reason}`);
  const abolishCheck = lib.validateReviewFlowTemplateSteps({
    kind: "廢止",
    steps: flows["照護標準"].abolishSteps,
    vocabulary: flows["照護標準"].vocabulary,
  });
  assert(abolishCheck.ok, `各類廢止儲存應通過：${abolishCheck.reason}`);
  // 改一關再存：組員關改名後仍通過。
  const edited = lib.cloneTemplateSteps(flows["照護標準"].createReviseSteps);
  edited[4] = { ...edited[4], name: "組員審核" };
  const editedCheck = lib.validateReviewFlowTemplateSteps({
    kind: "修訂",
    steps: edited,
    vocabulary: flows["照護標準"].vocabulary,
  });
  assert(editedCheck.ok, `各類流程改完一次儲存應通過：${editedCheck.reason}`);
});

/* ---------------- 3. 新 10 關新增第 11 關再儲存通過 ---------------- */

check("新 10 關新增第 11 關：新關在公告關之前、公告仍最後，儲存通過", () => {
  const steps = lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS);
  const eleventh = { phase: "行政審查", role: "副主任", work: "審核", enabled: true };
  // 模擬修復後的 addStep：插在公告關之前。
  const announceIndex = steps.findIndex((s) => lib.effectiveStepWork(s) === "公告");
  assert(announceIndex === 9, "公告關應在第 10 關（索引 9）");
  const grown = [...steps];
  grown.splice(announceIndex, 0, eleventh);
  assert(grown.length === 11, "應為 11 關");
  assert(grown[9].role === "副主任", "第 11 關應插在公告關之前（第 10 關位置）");
  assert(lib.isAnnounceStep(grown[10]), "公告仍應是最後一關");
  assert(lib.validateTemplateSteps(grown, "v4").ok, "11 關（新關在公告前）儲存檢核應通過");
  assert(
    lib.validateReviewFlowTemplateSteps({ kind: "修訂", steps: grown }).ok,
    "11 關修訂模板儲存檢核應通過",
  );
  // 對照：舊 addStep 行為（append 到尾端）仍應被擋。
  const appended = [...steps, eleventh];
  assert(!lib.validateTemplateSteps(appended, "v4").ok, "第 11 關加在公告之後仍應擋下");
  // 編輯器原始碼：addStep 應插在公告關之前，不是 append 到尾端。
  const addStepSrc = editorSrc.slice(
    editorSrc.indexOf("const addStep = () => {"),
    editorSrc.indexOf("/** 關卡名稱下拉"),
  );
  assert(addStepSrc.includes("findIndex"), "addStep 應先找公告關位置（findIndex）");
  assert(addStepSrc.includes("splice(insertAt, 0"), "addStep 應以 splice 插在公告關之前");
  assert(!addStepSrc.includes("[...steps,"), "addStep 不應再把新關 append 到尾端");
  assert(addStepSrc.includes("setSplitSelected(insertAt)"), "新增後應選中插入位置的關卡");
});

/* ---------------- 4. 暫時不合規的草稿可以繼續編輯，儲存才顯示錯誤 ---------------- */

check("暫時不合規草稿可繼續編輯：編輯期不擋人，只有儲存時檢核並顯示錯誤", () => {
  // 草稿暫時沒有派工關：狀態本身可存在、可以繼續改，儲存時才擋。
  const noDispatch = lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS);
  noDispatch[3] = { ...noDispatch[3], work: "審核" };
  const draftCheck = lib.validateReviewFlowTemplateSteps({ kind: "修訂", steps: noDispatch });
  assert(!draftCheck.ok && draftCheck.reason.includes("派工"), "暫無派工關的草稿儲存時應擋下並說明派工");
  // 草稿公告暫時不在最後：狀態本身可存在，儲存時才擋。
  const announceEarly = lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS);
  announceEarly[5] = { ...announceEarly[5], work: "公告" };
  const earlyCheck = lib.validateTemplateSteps(announceEarly, "v4");
  assert(!earlyCheck.ok && earlyCheck.reason.includes("公告"), "公告暫不在最後的草稿儲存時應擋下");
  // 兩種草稿改回來就能存（不用先按恢復預設重做）。
  noDispatch[3] = { ...noDispatch[3], work: "派工" };
  assert(lib.validateReviewFlowTemplateSteps({ kind: "修訂", steps: noDispatch }).ok, "把派工改回來即可儲存");
  announceEarly[5] = { ...announceEarly[5], work: "審核" };
  assert(lib.validateTemplateSteps(announceEarly, "v4").ok, "把公告改回審核即可儲存");
  // 編輯器原始碼：工作下拉不得在編輯期靜默拒改／灰掉公告選項。
  assert(
    !editorSrc.includes('if (work === "公告" && index !== steps.length - 1) return;'),
    "工作下拉不應再以非最後一關為由靜默拒改",
  );
  assert(
    !editorSrc.includes('disabled={work === "公告" && index !== steps.length - 1}'),
    "工作下拉不應再把非最後一關的公告選項灰掉",
  );
  assert(editorSrc.includes("儲存時檢核"), "工作下拉應提示公告須為最後一關、儲存時檢核");
  // 儲存頁：檢核只在儲存時跑，錯誤顯示在頁面，儲存鈕不永久 disable。
  assert(settingsSrc.includes("流程模板設定有誤：${check.reason}"), "共用／模板儲存失敗應把檢核原因寫進錯誤訊息");
  assert(settingsSrc.includes('role="alert"'), "流程設定頁錯誤訊息應以 alert 顯示在頁面");
  assert(subCatSrc.includes("流程設定有誤：${check.reason}"), "各類流程儲存失敗應把檢核原因寫進錯誤訊息");
  assert(subCatSrc.includes('role="alert"'), "各類流程頁錯誤訊息應以 alert 顯示在頁面");
  const saveBtnIdx = settingsSrc.indexOf("儲存流程");
  const saveBtn = settingsSrc.slice(Math.max(0, saveBtnIdx - 400), saveBtnIdx + 100);
  assert(saveBtn.includes("disabled={saving}"), "儲存流程鈕只在儲存中停用，不以檢核結果永久 disable");
  assert(documentsSrc.includes("normalizeReviewFlowTemplates"), "documents 應有 normalizeReviewFlowTemplates");
  assert(
    documentsSrc.includes("upgradeLegacyV4FlowSteps(rawSteps)") ||
      documentsSrc.includes("upgradeLegacyV4FlowSteps("),
    "normalize 應呼叫 upgradeLegacyV4FlowSteps",
  );
});

/* ---------------- 5. 廢止 5 關儲存通過（不受派工檢核影響） ---------------- */

check("廢止 5 關儲存通過：abolishPath 繞過派工檢核，不誤擋", () => {
  const steps = lib.cloneTemplateSteps(lib.V4_ABOLISH_TEMPLATE_STEPS);
  assert(!steps.some((s) => lib.effectiveStepWork(s) === "派工"), "廢止 5 關本身無派工關");
  assert(
    lib.validateReviewFlowTemplateSteps({ kind: "廢止", steps }).ok,
    "廢止 5 關儲存應通過（不要求派工關）",
  );
  // 對照：同一份關卡走修訂檢核應擋（缺專家／派工），確認兩條路徑確實分開。
  assert(!lib.validateReviewFlowTemplateSteps({ kind: "修訂", steps }).ok, "廢止關卡走修訂檢核應擋下（對照）");
  // 舊 4 關廢止經 normalize 載入 → 5 關 → 儲存通過。
  const loaded = lib.normalizeCategoryFlows({
    "照護標準": {
      createReviseSteps: [],
      abolishSteps: lib.cloneTemplateSteps(OLD_4_ABOLISH),
    },
  });
  assert(loaded["照護標準"].abolishSteps.length === 5, "舊 4 關廢止載入後應為 5 關");
  assert(
    lib.validateReviewFlowTemplateSteps({
      kind: "廢止",
      steps: loaded["照護標準"].abolishSteps,
      vocabulary: loaded["照護標準"].vocabulary,
    }).ok,
    "舊 4 關廢止載入升級後儲存應通過",
  );
});

/* ---------------- 6. 自訂流程不受載入升級影響 ---------------- */

check("自訂流程不受載入升級影響：11 關自訂流程原樣保留", () => {
  const custom = lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS);
  custom.splice(5, 0, { phase: "行政審查", role: "副主任", work: "審核", enabled: true });
  assert(custom.length === 11, "自訂流程為 11 關");
  const templates = lib.normalizeReviewFlowTemplates([
    { id: "custom", name: "自訂流程", kind: "修訂", steps: custom },
  ]);
  assert(templates[0].steps.length === 11, "自訂 11 關載入後應原樣保留 11 關");
  assert(
    lib.validateReviewFlowTemplateSteps({ kind: "修訂", steps: templates[0].steps, vocabulary: templates[0].vocabulary }).ok,
    "自訂 11 關儲存應通過",
  );
  const flows = lib.normalizeCategoryFlows({
    "照護標準": { createReviseSteps: custom, abolishSteps: [] },
  });
  assert(flows["照護標準"].createReviseSteps.length === 11, "各類自訂 11 關載入後應原樣保留");
});

/* ---------------- 7. 版號 ---------------- */

check("版號 1.89.71", () => {
  assert(versionSrc.includes('"1.89.72"'), "src/version.ts 應為 1.89.72");
  assert(packageJson.version === "1.89.72", "package.json 應為 1.89.72");
});

console.log(`\nAll ${pass} checks passed.`);
