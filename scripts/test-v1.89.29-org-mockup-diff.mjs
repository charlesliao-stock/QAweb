/**
 * 組織架構示意圖核對修復斷言測試（示意圖 artifact「品管組與人員」頁，v1.89.29 後修復 D1–D10，靜態接線）：
 * D1 選取欄 36px 置中，表頭無全選 checkbox，保留每列 checkbox。
 * D2 角色欄為灰底膠囊 pill（底色 #eef2f4、文字 #43586b、13px 粗體）。
 * D3 職編欄粗體深藍（#16456e）。
 * D4 刪除選取／刪除小組為 danger-line（白底紅字 #c22f2f、紅框 #eec5c5）；新增人員維持白底描邊。
 * D5 三方塊圓角 12px、內距 16px 18px 18px、間距 16px、標題 h3 17px 深藍；
 *    表格白底圓角 10px、表頭底色 #f4f8fa、字體 14px、儲存格內距 9px×12px、最小寬 560px；
 *    工作小組內方塊半透明白底 rgba(255,255,255,.65)、圓角 10px、內距 13px 15px 15px。
 * D6 左欄 308px、間距 18px；≤1080px 改單欄。
 * D7 所屬單位搜尋框寬 170px。
 * D8 單位格內無「編輯」「成員管理」按鈕；「編輯」入口移至所屬單位區塊頁尾
 *    （下拉選取已加入單位再編輯，舊測試 1b 守護此入口仍在）。
 * D9 所屬單位「刪除選取」只刪矩陣上勾選的單位，不刪全部已加入單位。
 * D10 「選取」表頭為一行（white-space: nowrap，不自行加寬）。
 * 共用 .permission-table 本體不動（文件／指標清單不受影響）：組織架構表格樣式皆以 .org-detail 作用域覆寫。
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

const tab = readFileSync(
  resolve(ROOT, "src/features/groups/tabs/OrgStructureTab.tsx"),
  "utf8",
);
const css = readFileSync(
  resolve(ROOT, "src/styles/shared-components.css"),
  "utf8",
);
const foundation = readFileSync(
  resolve(ROOT, "src/styles/foundation.css"),
  "utf8",
);
const management = readFileSync(
  resolve(ROOT, "src/styles/management.css"),
  "utf8",
);

/* ---------- D1：選取欄 36px 置中、無全選 checkbox、保留每列 checkbox ---------- */
check("D1. 選取欄無全選 checkbox，表頭只有「選取」文字", () => {
  assert(!tab.includes('aria-label="全選"'), "不應再有全選 checkbox");
  assert(!tab.includes("allChecked"), "不應再有全選狀態 allChecked");
  assert(!tab.includes("width: 72"), "選取欄不應再是 72px");
  assert(
    tab.includes('<th className="org-select-col">選取</th>'),
    "選取表頭應為 org-select-col 的「選取」文字",
  );
  assert(
    tab.includes('aria-label={`選擇 ${row.staffId}'),
    "每列 checkbox 應保留",
  );
});
check("D1. 選取欄 CSS：36px 置中、不換行", () => {
  assert(css.includes(".org-select-col"), "應有 .org-select-col 樣式");
  assert(css.includes("width: 36px"), "選取欄應為 36px");
  assert(css.includes("text-align: center"), "選取欄應置中");
});

/* ---------- D2：角色灰底膠囊 pill ---------- */
check("D2. 角色欄為灰底膠囊 pill", () => {
  assert(
    tab.includes('<span className="org-role-pill">'),
    "角色欄應包 org-role-pill",
  );
  assert(css.includes(".org-role-pill"), "應有 .org-role-pill 樣式");
  assert(css.includes("background: #eef2f4"), "pill 底色應為 #eef2f4");
  assert(css.includes("color: #43586b"), "pill 文字應為 #43586b");
  assert(css.includes("border-radius: 999px"), "pill 應為膠囊圓角");
});

/* ---------- D3：職編粗體深藍 ---------- */
check("D3. 職編欄粗體深藍 #16456e", () => {
  assert(
    tab.includes('<td className="org-staff-id">{row.staffId}</td>'),
    "職編欄應套 org-staff-id",
  );
  assert(css.includes(".org-staff-id"), "應有 .org-staff-id 樣式");
  assert(css.includes("color: #16456e"), "職編／標題深藍應為 #16456e");
});

/* ---------- D4：刪除選取／刪除小組／刪除品管組 danger-line，新增人員維持白底描邊 ---------- */
check("D4. 刪除選取／刪除小組／刪除品管組為 danger-line（共 6 處，v1.89.44 17 A 加刪除品管組）", () => {
  const count = tab.match(/button-danger-line/g)?.length ?? 0;
  assert(count === 6, `應有 6 處 button-danger-line，實際 ${count} 處`);
  assert(
    foundation.includes(".button-danger-line"),
    "foundation.css 應定義 .button-danger-line",
  );
  assert(foundation.includes("color: #c22f2f"), "danger-line 紅字應為 #c22f2f");
  assert(
    foundation.includes("border-color: #eec5c5"),
    "danger-line 紅框應為 #eec5c5",
  );
});
check("D4. 新增人員維持白底描邊 button-outline", () => {
  assert(
    tab.includes('className="button button-outline button-sm"'),
    "新增人員等按鈕應仍為 button-outline",
  );
});

/* ---------- D5：方塊／表格尺寸照示意圖 ---------- */
check("D5. 三方塊圓角 12px、內距 16px 18px 18px、間距 16px、標題 h3 17px 深藍", () => {
  assert(css.includes("border-radius: 12px"), "三方塊圓角應為 12px");
  assert(css.includes("padding: 16px 18px 18px"), "三方塊內距應為 16px 18px 18px");
  assert(css.includes("gap: 16px"), "方塊間距應為 16px");
  assert(css.includes("font-size: 17px"), "方塊標題 h3 應為 17px");
});
check("D5. 工作小組內方塊半透明白底、圓角 10px、內距 13px 15px 15px", () => {
  assert(
    css.includes("background: rgba(255, 255, 255, 0.65)"),
    "工作小組內方塊應為半透明白底",
  );
  assert(css.includes("padding: 13px 15px 15px"), "內方塊內距應為 13px 15px 15px");
});
check("D5. 角色表白底圓角 10px、表頭 #f4f8fa、14px、內距 9px×12px、最小寬 560px", () => {
  assert(tab.includes("org-table-wrap"), "角色表應包 org-table-wrap");
  assert(tab.includes("org-role-table"), "角色表應套 org-role-table");
  assert(css.includes("min-width: 560px"), "角色表最小寬應為 560px");
  assert(css.includes("background: #f4f8fa"), "表頭底色應為 #f4f8fa");
  assert(css.includes("padding: 9px 12px"), "儲存格內距應為 9px 12px");
});
check("D5. 共用 .permission-table 本體不動（文件／指標清單不受影響）", () => {
  assert(
    management.includes("min-width: 850px"),
    "management.css 的 .permission-table 最小寬應仍為 850px",
  );
  assert(
    css.includes(".org-detail .org-role-table"),
    "組織架構表格覆寫應以 .org-detail 作用域限定",
  );
});

/* ---------- D6：左欄 308px、間距 18px、≤1080px 單欄 ---------- */
check("D6. 左欄 308px、間距 18px、≤1080px 改單欄", () => {
  assert(css.includes("grid-template-columns: 308px"), "左欄應為 308px");
  assert(css.includes("gap: 18px"), "左右欄間距應為 18px");
  assert(css.includes("@media (max-width: 1080px)"), "≤1080px 應改單欄");
});

/* ---------- D7：所屬單位搜尋框寬 170px ---------- */
check("D7. 所屬單位搜尋框寬 170px", () => {
  assert(css.includes(".org-unit-search .text-input"), "應有單位搜尋框樣式");
  assert(css.includes("width: 170px"), "單位搜尋框應為 170px");
});

/* ---------- D8：單位格內無「編輯」「成員管理」按鈕；編輯入口移至頁尾 ---------- */
check("D8. 單位格內無「編輯」「成員管理」按鈕，編輯入口移至頁尾", () => {
  assert(!tab.includes("org-unit-cell-actions"), "不應再有單位格內操作列");
  assert(!tab.includes("成員管理</button>"), "不應再有「成員管理」按鈕");
  assert(!tab.includes("onOpenUnitMembers"), "不應再有單位格成員管理入口 prop");
  assert(tab.includes("org-unit-edit"), "編輯入口應移至單位區塊頁尾");
  assert(tab.includes("選擇要編輯的單位"), "頁尾應有選擇要編輯的單位下拉");
  assert(tab.includes("onEditUnit"), "單位編輯入口應保留在頁尾（舊測試 1b 守護）");
});

/* ---------- D9：移出選取只對矩陣上勾選的單位進移出暫存 ---------- */
check("D9. 所屬單位「移出選取（暫存）」只對矩陣上勾選的單位進暫存（v1.89.54 B1：即寫改暫存）", () => {
  assert(
    tab.includes("移出選取（暫存）"),
    "「刪除選取」應改為「移出選取（暫存）」（勾選進暫存、儲存才寫入）",
  );
  assert(
    tab.includes("onStageToggleUnit(code, false)"),
    "移出選取應把矩陣上可見已勾選的單位代碼逐一進移出暫存",
  );
  assert(
    tab.includes("visibleMemberCodes.length === 0"),
    "無勾選時刪除選取應為 disabled",
  );
  assert(
    !tab.includes("memberUnits.map((u) => u.code),\n"),
    "刪除選取不應再傳全部已加入單位",
  );
});

/* ---------- D10：「選取」表頭為一行 ---------- */
check("D10. 「選取」表頭不換行（不自行加寬）", () => {
  const selectCol = css.slice(css.indexOf(".org-select-col"));
  assert(
    selectCol.includes("white-space: nowrap"),
    "選取欄應設 white-space: nowrap 使「選取」為一行",
  );
});

console.log(`\n${pass} checks passed`);
