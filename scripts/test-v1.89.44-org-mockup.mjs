/**
 * 示意圖定案 UI 調整測試（v1.89.44，2026-12-07 使用者逐題定案 1–18，靜態接線，無需 emulator）：
 * 1 B：呈報鏈拿掉（品管組頁「四、呈報鏈」區塊＋工作小組方塊內編輯器皆移除；資料欄位與審查流程讀取保留）。
 * 10 B：單位刪除改為有人時擋下（須先改派／移出人員）。
 * 11 A：單位編輯頁補「編輯單位資料」按鈕；護理長仍自動帶出（表單內唯讀顯示，不做手動下拉）。
 * 12 A：角色成員補逐列編輯／刪除（比照職稱成員表）。
 * 13 B：頁首改為示意圖「ＸＸ設定」＋麵包屑（管理設定／組織與人員設定／當前頁）；側邊欄段落標題仍為「組織與人員管理」。
 * 14 B：單位列表拿掉類別欄與類別分組／篩選，加關鍵字＋品管組篩選。
 * 15 A：人員篩選維持草稿＋按「搜尋」才套用（不改，守衛）。
 * 16 B：角色／職稱頁加左側層級導覽卡，右側為選中層級清單。
 * 17 A：品管組標頭補「刪除品管組」按鈕（刪除規則沿用現行 handleGroupDelete）。
 * 18 A：單位編輯人員表補「狀態」欄。
 * 小版式：幹部／小組表欄位順序改為角色、人名、單位、職稱、職編、操作（勾選欄保留供批次刪除）；
 * 品管組單位區塊按鈕改為「下載單位範本」「匯入並加入此品管組」（功能不變）。
 * 其餘定案（2 A／3 A／4 A／5 A／6 A／7 A／8 A／9 A）維持現行，由既有測試守衛，此處只補 9 A 守衛。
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
const has = (text, sub, msg) => assert(text.includes(sub), msg ?? `缺少：${sub}`);
const lacks = (text, sub, msg) => assert(!text.includes(sub), msg ?? `不應出現：${sub}`);

const ui = readFileSync(resolve(ROOT, "src/components/ui.tsx"), "utf8");
const groupsPage = readFileSync(resolve(ROOT, "src/features/GroupsPage.tsx"), "utf8");
const orgTab = readFileSync(resolve(ROOT, "src/features/groups/tabs/OrgStructureTab.tsx"), "utf8");
const unitsTab = readFileSync(resolve(ROOT, "src/features/groups/tabs/UnitsTab.tsx"), "utf8");
const peopleTab = readFileSync(resolve(ROOT, "src/features/groups/tabs/PeopleTab.tsx"), "utf8");
const rolesTab = readFileSync(resolve(ROOT, "src/features/groups/tabs/RolesTab.tsx"), "utf8");
const titlesTab = readFileSync(resolve(ROOT, "src/features/groups/tabs/TitlesTab.tsx"), "utf8");
const unitEditPage = readFileSync(resolve(ROOT, "src/features/groups/tabs/units/UnitEditPage.tsx"), "utf8");
const unitEditBlocks = readFileSync(resolve(ROOT, "src/features/groups/tabs/units/UnitEditBlocks.tsx"), "utf8");
const unitFormTab = readFileSync(resolve(ROOT, "src/features/groups/tabs/units/UnitFormTab.tsx"), "utf8");
const panels = readFileSync(resolve(ROOT, "src/features/groups/hooks/useGroupsPanels.tsx"), "utf8");
const orgActions = readFileSync(resolve(ROOT, "src/features/groups/hooks/useGroupsOrgActions.ts"), "utf8");
const memberActions = readFileSync(resolve(ROOT, "src/features/groups/hooks/useGroupsMemberActions.ts"), "utf8");
const batchImporter = readFileSync(resolve(ROOT, "src/features/groups/components/BatchImporter.tsx"), "utf8");
const pageUiState = readFileSync(resolve(ROOT, "src/features/groups/model/pageUiState.ts"), "utf8");
const orgLib = readFileSync(resolve(ROOT, "src/lib/orgStructure.ts"), "utf8");
const versionTs = readFileSync(resolve(ROOT, "src/version.ts"), "utf8");
const pkg = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8"));

/* ---------- 1 B：呈報鏈拿掉 ---------- */
check("1 B. 呈報鏈 UI 已自品管組頁移除（資料層保留）", () => {
  // 檔案頭註解會說明移除事由，故只掃描元件本體（OrgStructureTab 起）。
  const orgTabBody = orgTab.slice(orgTab.indexOf("export function OrgStructureTab"));
  lacks(orgTabBody, "四、呈報鏈", "「四、呈報鏈」區塊應已移除");
  lacks(orgTabBody, "ReportChainEditor", "呈報鏈編輯器應已移除");
  lacks(orgTabBody, "handleSaveReportChain", "呈報鏈儲存處理應已移除");
  lacks(orgTabBody, "org-block-report-chain", "呈報鏈區塊 class 應已移除");
  // 資料欄位與審查流程讀取保留（只拿掉品管組頁 UI）。
  has(orgLib, "resolveReportChain", "orgStructure 應保留 resolveReportChain（審查流程用）");
  has(orgLib, "validateReportChain", "orgStructure 應保留 validateReportChain");
  has(orgLib, "DEFAULT_REPORT_CHAIN", "orgStructure 應保留 DEFAULT_REPORT_CHAIN");
});

/* ---------- 13 B：頁首「ＸＸ設定」＋麵包屑（v1.89.49：五頁合併為單一入口頁內五頁籤） ---------- */
check("13 B. 組織殼頁首固定「組織與人員設定」＋麵包屑（管理設定／組織與人員設定／當前頁籤）", () => {
  has(ui, 'groups: {\n      title: "品管組設定"', "PAGE_COPY groups 頁首應為「品管組設定」");
  for (const id of ["units", "people", "roles", "titles"]) {
    lacks(ui, `${id}: {`, `PAGE_COPY 不應再列獨立頁 ${id}（已合併為頁籤）`);
  }
  has(groupsPage, 'titleOverride="組織與人員設定"', "殼標題應固定「組織與人員設定」");
  has(groupsPage, "breadcrumbLeaf={ORG_TAB_COPY[orgTab].leaf}", "麵包屑第三段應隨頁籤變動（breadcrumbLeaf）");
  has(ui, "breadcrumbLeaf?: string", "PageHeading 應支援 breadcrumbLeaf prop");
  has(ui, 'className="breadcrumb"', "PageHeading 應渲染麵包屑");
  has(ui, '"管理設定"', "麵包屑第一層應為「管理設定」");
  has(ui, '"組織與人員設定"', "麵包屑第二層應為「組織與人員設定」");
  has(ui, '.replace(/設定$/, "")', "麵包屑當前頁應為頁首去「設定」（如品管組）");
});

/* ---------- 10 B：單位刪除有人時擋下 ---------- */
check("10 B. 單位刪除有人時擋下（須先改派／移出人員）", () => {
  has(orgActions, "尚有 ${memberCount} 位人員，請先將人員改派至其他單位後再刪除", "擋下訊息須寫明人數、提示先改派人員");
  lacks(orgActions, "將有 ${affected.length} 位人員的單位變成空白", "單位刪除不應再把人員單位清空");
  has(orgActions, "合併歷史來源，請先調整沿革設定，不能刪除", "合併歷史來源防呆須保留");
  has(unitsTab, "單位尚有人員時無法刪除，請先將人員改派至其他單位", "單位頁說明應同步改為擋下規則");
});

/* ---------- 14 B：單位列表關鍵字＋品管組篩選、無類別欄 ---------- */
check("14 B. 單位列表拿掉類別欄／分組／篩選，改關鍵字＋品管組篩選", () => {
  lacks(unitsTab, "<th>類別</th>", "單位表不應再有類別欄");
  lacks(unitsTab, "unitCatFilter", "單位頁不應再有類別篩選狀態");
  lacks(unitsTab, "unitGroups", "單位頁不應再按類別分組");
  has(unitsTab, "unitKeyword", "須有關鍵字篩選狀態");
  has(unitsTab, "unitGroupFilter", "須有品管組篩選狀態");
  has(unitsTab, "全部品管組", "須有品管組篩選下拉");
  has(unitsTab, "groupIds.includes(unitGroupFilter)", "品管組篩選應比對所屬品管組（含多組）");
  has(pageUiState, "unitKeyword", "快取應含單位關鍵字篩選");
  has(pageUiState, "unitGroupFilter", "快取應含單位品管組篩選");
  lacks(pageUiState, "unitCatFilter", "快取不應再有單位類別篩選");
});

/* ---------- 11 A：單位編輯頁「編輯單位資料」＋護理長唯讀 ---------- */
check("11 A. 單位編輯頁補「編輯單位資料」按鈕；護理長唯讀自動帶出", () => {
  has(unitEditPage, "編輯單位資料", "單位編輯頁應有「編輯單位資料」按鈕");
  has(unitEditPage, "basicFormOpen", "基本資料表單應預設收合、點按鈕才展開");
  has(unitEditPage, "單位護理長（自動帶出）", "基本資料摘要應顯示自動帶出的護理長");
  has(unitEditPage, "openUnitEdit(unitCode)", "展開表單應重新帶入單位資料（代號維持不可變更）");
  has(unitEditPage, "handleUnitSave", "存檔應走現行 handleUnitSave");
  // 表單內護理長欄位為唯讀顯示（自動帶出），不是手動下拉。
  has(unitFormTab, "單位護理長（自動帶出）", "單位表單應有護理長唯讀欄");
  const headBlock = unitFormTab.slice(unitFormTab.indexOf("單位護理長（自動帶出）"));
  has(headBlock, "disabled", "護理長欄位應為唯讀（disabled）");
  has(headBlock, "請到「人員」頁調整職稱", "護理長欄位應說明改職稱的路徑");
  lacks(unitFormTab, "ufHead", "護理長不應有手動下拉（示意圖舊寫法）");
  has(orgActions, "Promise<boolean>", "handleUnitSave 應回傳存檔成功與否（供編輯頁收合表單）");
});

/* ---------- 12 A：角色成員逐列編輯／刪除 ---------- */
check("12 A. 角色成員表補逐列編輯／刪除（比照職稱成員表）", () => {
  has(memberActions, "handleRoleMemberRemoveOne", "應有單人移出角色的 handler");
  has(memberActions, "removeRoleFromUser(target, role.name)", "單人移出應走 removeRoleFromUser（與批次同一寫入）");
  const rolePanel = panels.slice(panels.indexOf("renderRoleMemberPanel"), panels.indexOf("renderTitleMemberPanel"));
  has(rolePanel, 'actionLabel="操作"', "角色成員表應有操作欄");
  has(rolePanel, "onRowEdit={openUserEdit}", "角色成員逐列編輯應開人員編輯");
  has(rolePanel, "onRowDelete={handleRoleMemberRemoveOne}", "角色成員逐列刪除應單人移出");
});

/* ---------- 16 B：角色／職稱左側層級導覽卡 ---------- */
check("16 B. 角色／職稱頁加左側層級導覽卡，右側為選中層級清單", () => {
  has(panels, "renderLevelNav", "應有左側層級導覽卡（renderLevelNav）");
  has(panels, "selectedRoleLevelId", "應有角色層級選取狀態");
  has(panels, "selectedTitleLevelId", "應有職稱層級選取狀態");
  has(panels, "UNGROUPED_LEVEL_ID", "未分層級項目應另列可點選");
  has(pageUiState, "selectedRoleLevelId", "角色層級選取應寫入切頁快取");
  has(pageUiState, "selectedTitleLevelId", "職稱層級選取應寫入切頁快取");
  for (const [tab, kind, label] of [
    [rolesTab, "role", "角色層級"],
    [titlesTab, "title", "職稱層級"],
  ]) {
    has(tab, `renderLevelNav("${kind}")`, `${label}頁應掛左側層級導覽卡`);
    has(tab, "org-layout", `${label}頁應為左右兩欄（org-layout）`);
    has(tab, "selectedSection", `${label}頁右側只顯示選中層級`);
  }
  has(rolesTab, "此層級尚無角色", "選中層級無角色時應顯示空狀態");
  has(titlesTab, "此層級尚無職稱", "選中層級無職稱時應顯示空狀態");
  lacks(rolesTab, "renderLevelHead(", "角色頁不應再逐區段顯示層級標頭");
  lacks(titlesTab, "renderLevelHead(", "職稱頁不應再逐區段顯示層級標頭");
});

/* ---------- 17 A：品管組標頭「刪除品管組」 ---------- */
check("17 A. 品管組標頭補「刪除品管組」按鈕（規則沿用現行 handleGroupDelete）", () => {
  has(orgTab, "刪除品管組", "品管組標頭應有「刪除品管組」按鈕");
  has(orgTab, "handleGroupDelete(selectedGroup)", "刪除應走現行 handleGroupDelete");
  has(orgActions, "尚有單位歸屬，無法刪除", "品管組刪除規則：尚有單位歸屬時擋下");
  has(orgActions, "尚有工作小組，無法刪除", "品管組刪除規則：尚有工作小組時擋下");
});

/* ---------- 18 A：單位編輯人員表「狀態」欄 ---------- */
check("18 A. 單位編輯人員表補「狀態」欄", () => {
  has(unitEditBlocks, "<th>狀態</th>", "單位編輯人員表應有「狀態」欄");
  has(unitEditBlocks, "status-pill", "狀態應以 status-pill 呈現（在職／停用）");
});

/* ---------- 小版式：幹部／小組表欄位順序＋單位區塊按鈕 ---------- */
check("小版式. 幹部／小組表欄位順序為角色、人名、單位、職稱、職編、操作（勾選欄保留）", () => {
  const thead = orgTab.slice(orgTab.indexOf('<th className="org-select-col">選取</th>'));
  const order = ["選取", "角色", "人名", "單位", "職稱", "職編", "操作"].map((h) =>
    thead.indexOf(`>${h}</th>`),
  );
  for (let i = 0; i < order.length; i++) {
    assert(order[i] >= 0, `角色表缺少「${["選取", "角色", "人名", "單位", "職稱", "職編", "操作"][i]}」欄`);
    if (i > 0) assert(order[i] > order[i - 1], "角色表欄位順序應為選取、角色、人名、單位、職稱、職編、操作");
  }
  has(orgTab, "刪除選取", "勾選批次刪除應保留");
});
check("小版式. 品管組單位區塊按鈕為「下載單位範本」「匯入並加入此品管組」（功能不變）", () => {
  has(orgTab, "下載單位範本", "單位區塊應有「下載單位範本」按鈕");
  has(orgTab, "匯入並加入此品管組", "單位區塊應有「匯入並加入此品管組」按鈕");
  has(batchImporter, "downloadLabel", "BatchImporter 應支援下載按鈕文字覆寫");
});

/* ---------- 15 A／9 A 守衛（不改） ---------- */
check("15 A／9 A 守衛：人員篩選維持草稿＋按「搜尋」才套用；刪除維持輸入「刪除」確認", () => {
  has(peopleTab, "groupsPageUiState.peopleDraft", "人員篩選草稿應維持快取");
  has(peopleTab, "applySearch", "人員篩選應維持按「搜尋」才套用");
  has(peopleTab, "輸入「刪除」二字確認", "人員刪除應維持輸入「刪除」確認");
});

/* ---------- 版號 v1.89.49 ---------- */
check("版號升至 v1.89.49 且兩處同步", () => {
  has(versionTs, 'export const VERSION = "1.89.49"', "src/version.ts 應為 1.89.49");
  assert(pkg.version === "1.89.49", "package.json 應為 1.89.49");
  has(versionTs, 'export const BUILD_DATE = "2026-12-08"', "BUILD_DATE 應為當日 2026-12-08");
});

console.log(`\nPASS ${pass} checks`);
