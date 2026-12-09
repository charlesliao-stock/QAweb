/**
 * QI v1.89.64 審核流程設定頁緊湊版式：模板一次只展開一個、關卡緊湊列＋單關展開。
 *
 * 背景（使用者 2026-12-09 回報）：編輯流程模板時頁面拉很長。現況確認——
 * v1.89.63 的模板列表本身已是卡片（名稱／關卡數／摘要行），點編輯只開一個
 * 編輯區；真正拉長的是編輯區內的 ApprovalStepsEditor：8 關全部展開，每關
 * 都有完整表單（關卡名稱、負責人員、專家角色、專家來源、開啟、上移／下移／
 * 刪除），一次顯示 20 關份量的表單。另編輯中點別的模板會無聲捨棄草稿。
 *
 * 改版（UI 狀態，不改資料結構／流程邏輯／帶入複製語義／Q1–Q7 定案）：
 * 1. 模板列表：一次只展開一個模板；編輯中的卡片顯示「編輯中」且編輯鈕變
 *    「收合」，其他卡片的編輯鈕停用；編輯區頂部有「收合（不儲存）」鈕。
 * 2. 關卡列表：預設全部收合的緊湊列（順序、名稱、負責人員摘要），點某一關
 *    才展開完整編輯區，一次只展開一關；上移／下移／刪除留在緊湊列上，
 *    不用展開即可操作；展開中的關卡上下移／刪除時索引跟著走。
 * 3. 收合狀態只用 useState，不寫進資料結構、不改儲存格式。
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

/* ---------------- 1. 模板收合預設狀態 ---------------- */

check("模板列表預設收合：卡片只顯示名稱、關卡數、摘要行，編輯區只在編輯時出現", () => {
  has(reviewFlowPage, "共 {template.steps.length} 關", "卡片應顯示關卡數");
  has(
    reviewFlowPage,
    '.map((step, index) => formatTemplateStepName(step, index))\n                          .join(" → ")',
    "卡片應有摘要行（關卡名稱以 → 串連）",
  );
  has(reviewFlowPage, "{editingId !== null && (", "編輯區只在有 editingId 時渲染");
  has(reviewFlowPage, "收合（不儲存）", "編輯區頂部應有收合鈕");
  has(reviewFlowPage, "編輯中", "編輯中的卡片應顯示「編輯中」");
  has(
    reviewFlowPage,
    'title={editingId !== null ? "請先收合正在編輯的模板" : undefined}',
    "編輯中應提示先收合正在編輯的模板",
  );
});

check("點編輯展開單一模板：其餘卡片編輯鈕停用，編輯中卡片的編輯鈕變收合", () => {
  has(reviewFlowPage, "setEditingId(template.id)", "點編輯應以單一 editingId 展開該模板");
  has(reviewFlowPage, "editingId === template.id ? (", "編輯中卡片應切換為收合鈕");
  const disabledCount = reviewFlowPage.split("disabled={editingId !== null}").length - 1;
  assert(
    disabledCount >= 2,
    `編輯中應停用其他模板的編輯鈕與新增鈕（實際 ${disabledCount} 處）`,
  );
  has(reviewFlowPage, "setEditingId(null)", "收合／取消應清空 editingId");
  has(reviewFlowPage, "onClick={closeEditor}", "收合鈕應呼叫 closeEditor");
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
    '`${step.phase} · ${step.role}`',
    "緊湊列摘要應含段別與負責角色",
  );
  has(stepsEditor, "{isOpen && (", "完整編輯區只在該關展開時渲染");
  has(stepsEditor, "approval-step-detail", "展開的編輯區應有獨立區塊");
  // 展開區內仍有全部編輯欄位（欄位本身不動，只改出現時機）。
  const detail = stepsEditor.slice(stepsEditor.indexOf("{isOpen && ("));
  has(detail, "關卡名稱", "展開區應有可編關卡名稱");
  has(detail, "負責人員（品管組內的角色）", "展開區應有負責人員下拉");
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
  has(stepsEditor, "approvalTemplateStepKeysFor", "編輯器角色白名單邏輯應保留");
  has(docsLib, "V4_CREATE_TEMPLATE_STEPS", "制定公版常數應保留");
  has(docsLib, "V4_REVISION_TEMPLATE_STEPS", "修訂公版常數應保留");
  has(docsLib, "V4_ABOLISH_TEMPLATE_STEPS", "廢止公版常數應保留");
});

check("緊湊列樣式存在：切換鈕與展開編輯區有對應 CSS", () => {
  has(capaCss, ".approval-step-toggle", "緊湊列切換鈕應有樣式");
  has(capaCss, ".approval-step-detail", "展開編輯區應有樣式");
});

/* ---------------- 5. 版號 1.89.65 ---------------- */

check("版號升為 1.89.65：src/version.ts 與 package.json 一致", () => {
  has(versionTs, 'VERSION = "1.89.65"', "src/version.ts 應為 1.89.65");
  has(packageJson, '"version": "1.89.65"', "package.json 應為 1.89.65");
});

console.log(`\n${pass} checks passed`);
