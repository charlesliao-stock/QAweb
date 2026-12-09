/**
 * QI v1.89.64 審核流程設定頁緊湊版式：模板一次只展開一個、關卡緊湊列＋單關展開。
 *
 * v1.89.67：示意圖 3／4 取代 v1.89.64 的單一展開模板列表——設定頁改為兩張
 * 流程卡並排（制定／修訂共用流程、廢止流程）＋流程圖（編號圓圈＋箭頭）；
 * 編輯頁改為左右兩欄（左關卡順序列表＋右第 N 關設定，ApprovalStepsEditor
 * layout="split"）。第 1 節已按新版式重寫；第 2–4 節（緊湊收合編輯器
 * 本身、收合不進資料結構、流程邏輯不動）仍適用，因為 split 版式與
 * compact 版式共用同一份關卡編輯邏輯，compact 預設行為未改。
 *
 * 註：本機無 jsdom，點擊行為以原始碼結構斷言（預設收合值、條件渲染位置、
 * 按鈕所在區塊）覆蓋；真實點擊請走瀏覽器實測。
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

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

const reviewFlowPage = readFileSync(
  resolve(ROOT, "src/features/ReviewFlowSettingsPage.tsx"),
  "utf8",
);
const stepsEditor = readFileSync(
  resolve(ROOT, "src/features/ApprovalStepsEditor.tsx"),
  "utf8",
);
const docsLib = readFileSync(resolve(ROOT, "src/lib/documents.ts"), "utf8");
const typesTs = readFileSync(resolve(ROOT, "src/types.ts"), "utf8");
const versionTs = readFileSync(resolve(ROOT, "src/version.ts"), "utf8");
const packageJson = readFileSync(resolve(ROOT, "package.json"), "utf8");
const capaCss = readFileSync(
  resolve(ROOT, "src/features/capa/capa.css"),
  "utf8",
);

/* ---------------- 1. 兩張流程卡並排（v1.89.67 示意圖 3） ---------------- */

check("流程設定頁：兩張卡並排（制定／修訂共用、廢止獨立），各有關卡數與流程圖", () => {
  has(reviewFlowPage, "flow-cards", "兩張流程卡應以 flow-cards 並排");
  has(reviewFlowPage, "制定／修訂共用流程", "左卡應為制定／修訂共用流程");
  has(reviewFlowPage, "共用公版", "左卡應有共用公版徽章");
  has(reviewFlowPage, "廢止流程", "右卡應為廢止流程");
  has(reviewFlowPage, "獨立公版", "右卡應有獨立公版徽章");
  has(reviewFlowPage, "{sharedSteps.length} 個關卡", "左卡應顯示共用流程關卡數");
  has(reviewFlowPage, "{abolishSteps.length} 個關卡", "右卡應顯示廢止流程關卡數");
  has(reviewFlowPage, "flow-diagram", "共用流程應有橫式流程圖（4 個一排）");
  has(reviewFlowPage, "flow-diagram-vertical", "廢止流程應有直式流程圖");
  has(reviewFlowPage, "flow-step-num", "流程圖每關應有編號圓圈");
  has(reviewFlowPage, "編輯共用流程", "左卡底部應有編輯共用流程按鈕");
  has(reviewFlowPage, "編輯廢止流程", "右卡底部應有編輯廢止流程按鈕");
  has(
    reviewFlowPage,
    "制定與修訂共用一般流程；廢止另走獨立流程。各類帶入後可再調整。",
    "頁首提示應說明共用／獨立流程",
  );
  has(
    reviewFlowPage,
    "模板改成 10 關／5 關後，各類已設好的舊流程直接更換為新流程（測試用）",
    "底部提示應說明模板改 10／5 關後各類舊流程直接更換（v1.89.70）",
  );
  has(reviewFlowPage, "＋ 新增流程模板", "右下角應有新增流程模板按鈕");
  has(reviewFlowPage, "共 {template.steps.length} 關", "其他模板列表仍顯示關卡數");
});

check("編輯頁左右兩欄（v1.89.67 示意圖 4）：左關卡順序列表＋右第 N 關設定", () => {
  has(reviewFlowPage, 'layout="split"', "編輯器應以 split 左右欄版式呈現");
  has(reviewFlowPage, "flow-editor-head", "編輯頁應有標題列（名稱＋適用徽章）");
  has(reviewFlowPage, "適用於：制定、修訂", "共用流程編輯頁應標示適用制定、修訂");
  has(reviewFlowPage, "儲存流程", "編輯頁底部應有儲存流程按鈕");
  has(stepsEditor, "approval-split", "左右欄編輯器應有 approval-split 佈局");
  has(stepsEditor, "approval-split-list", "左欄應有關卡順序列表");
  has(stepsEditor, "approval-split-detail", "右欄應有第 N 關設定區");
  has(stepsEditor, "編輯中", "左欄選中關卡應顯示編輯中徽章");
  has(stepsEditor, "未設定", "左欄未完成關卡應顯示未設定徽章");
});

/* ---------------- 2. 關卡緊湊列：預設全收合、單關展開 ---------------- */

check("關卡預設全部收合：expandedIndex 預設 null，一次只展開一關", () => {
  has(stepsEditor, "useState<number | null>(null)", "展開狀態預設應為 null（全部收合）");
  has(stepsEditor, "setExpandedIndex(expanded === index ? null : index)", "點同一關應收合，點別關應切換展開");
  has(stepsEditor, "expandedIndex < steps.length ? expandedIndex : null", "增減關卡後越界索引應視為全部收合");
  has(stepsEditor, 'aria-expanded={isOpen}', "展開鈕應有 aria-expanded");
});

check("緊湊列顯示順序、名稱、負責人員摘要；完整編輯區只在展開時渲染", () => {
  has(stepsEditor, "approval-step-toggle", "緊湊列應有可點的名稱區（展開／收合）");
  has(stepsEditor, "{formatTemplateStepName(step, index)}", "緊湊列應顯示關卡名稱");
  has(
    stepsEditor,
    '`${effectiveStepNoun(step)} · ${expertDisplayRole(step)} · ${effectiveStepWork(step)}`',
    "緊湊列摘要應含名詞、負責角色與工作（v1.89.70：摘要改顯示名詞・負責人・工作）",
  );
  has(stepsEditor, "{isOpen && (", "完整編輯區只在該關展開時渲染");
  has(stepsEditor, "approval-step-detail", "展開的編輯區應有獨立區塊");
  has(stepsEditor, "{stepDetailFields(index)}", "展開區應渲染共用的單關設定欄位");
  // 展開區內仍有全部編輯欄位（v1.89.68 起兩版式共用 stepDetailFields，欄位本身不動，只改出現時機）。
  const detail = stepsEditor.slice(stepsEditor.indexOf("const stepDetailFields"));
  has(detail, "關卡名稱", "展開區應有可編關卡名稱");
  has(detail, "負責人員（組織角色／職稱）", "展開區應有負責人員下拉（v1.89.70：改讀組織角色／職稱清單）");
  has(detail, "專家角色", "展開區專家關應有專家角色");
  has(detail, "專家來源", "展開區專家關應有專家來源");
  has(detail, "開啟", "展開區應有開啟勾選");
});

/* ---------------- 3. 上下移／刪除在收合狀態仍可操作 ---------------- */

check("上移／下移／刪除留在緊湊列上（在展開條件區塊之外），不用展開即可操作", () => {
  const actionsAt = stepsEditor.indexOf('className="approval-actions"');
  const conditionalAt = stepsEditor.indexOf("{isOpen && (");
  assert(actionsAt > conditionalAt, "操作列應在展開條件區塊之後（條件區塊之外）");
  const actions = stepsEditor.slice(actionsAt);
  has(actions, "上移", "緊湊列應有上移");
  has(actions, "下移", "緊湊列應有下移");
  has(actions, "刪除", "緊湊列應有刪除");
  has(actions, "moveStep(index, -1)", "上移應直接呼叫 moveStep，不經展開狀態");
  has(actions, "moveStep(index, 1)", "下移應直接呼叫 moveStep，不經展開狀態");
  has(actions, "removeStep(index)", "刪除應直接呼叫 removeStep，不經展開狀態");
  assert(
    !actions.includes("isOpen &&"),
    "操作列不應包在展開條件內",
  );
});

check("展開中的關卡上下移／刪除時，展開索引跟著走，不殘留錯關", () => {
  has(stepsEditor, "if (expanded === index) setExpandedIndex(target);", "上移／下移時展開索引應跟著關卡走");
  has(stepsEditor, "else if (expanded === target) setExpandedIndex(index);", "與展開關卡交換時索引應對調");
  has(stepsEditor, "if (expanded === index) setExpandedIndex(null);", "刪展開中的關卡應收合");
  has(
    stepsEditor,
    "else if (expanded !== null && expanded > index) setExpandedIndex(expanded - 1);",
    "刪展開關卡前面的關卡，展開索引應前移一格",
  );
});

/* ---------------- 4. 收合是 UI 狀態，不改資料結構／流程邏輯 ---------------- */

check("收合狀態不進資料結構：documents.ts／types.ts 無展開狀態", () => {
  lacks(docsLib, "expandedIndex", "資料層不應有展開狀態");
  lacks(docsLib, "approval-step-detail", "資料層不應有 UI 區塊");
  lacks(typesTs, "expandedIndex", "型別層不應有展開狀態");
});

check("流程邏輯與儲存不動：檢核、複製、欄位級寫入原樣保留", () => {
  has(reviewFlowPage, "validateReviewFlowTemplateSteps", "儲存檢核應原樣保留");
  has(reviewFlowPage, "cloneTemplateSteps", "模板複製應原樣保留");
  has(reviewFlowPage, "cloneReviewFlowTemplates", "模板清單複製應原樣保留");
  has(reviewFlowPage, "updateApprovalSettings", "儲存仍走欄位級合併寫入");
  has(reviewFlowPage, "reviewFlowTemplates", "仍存 settings.reviewFlowTemplates");
  has(docsLib, "validateTemplateSteps", "關卡檢核函式應保留（由呼叫端檢核，編輯器本身不動）");
  // v1.89.68：編輯器選項改由維護區決定，不再用寫死白名單（白名單常數保留供 v1／v2／v3 相容路徑）。
  has(stepsEditor, "vocabulary", "編輯器選項應改由維護區決定");
  lacks(stepsEditor, "approvalTemplateStepKeysFor", "編輯器不應再用寫死白名單");
  has(docsLib, "V4_APPROVAL_TEMPLATE_STEP_KEYS", "v4 白名單常數保留供舊路徑使用");
  has(docsLib, "V4_CREATE_TEMPLATE_STEPS", "制定公版常數應保留");
  has(docsLib, "V4_REVISION_TEMPLATE_STEPS", "修訂公版常數應保留");
  has(docsLib, "V4_ABOLISH_TEMPLATE_STEPS", "廢止公版常數應保留");
});

check("緊湊列樣式存在：切換鈕與展開編輯區有對應 CSS", () => {
  has(capaCss, ".approval-step-toggle", "緊湊列切換鈕應有樣式");
  has(capaCss, ".approval-step-detail", "展開編輯區應有樣式");
});

/* ---------------- 5. 版號 1.89.70 ---------------- */

check("版號升為 1.89.70：src/version.ts 與 package.json 一致", () => {
  has(versionTs, 'VERSION = "1.89.73"', "src/version.ts 應為 1.89.73");
  has(packageJson, '"version": "1.89.73"', "package.json 應為 1.89.73");
});

console.log(`\n${pass} checks passed`);
