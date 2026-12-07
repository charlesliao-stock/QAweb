/**
 * 品管組與人員拆為五個獨立頁斷言測試（v1.89.43，靜態接線，無需 emulator）：
 * 定案（2026-12-07，含更正，以最新一句為準）：
 * Q1 A（2026-12-07 補定，覆蓋 Q1 B）：五頁順序為品管組、單位、人員、角色、職稱；
 * Q2 A（2026-12-07 補定）：段落標題改為「組織與人員管理」，品管組頁首維持「品管組」
 * （v1.89.44 13 B 推翻頁首部分：五頁頁首改為「ＸＸ設定」＋麵包屑）。
 * Q3 A：品管組頁保留完整組織架構：幹部、工作小組、單位三方塊
 * （v1.89.44 1 B 拿掉呈報鏈）。
 * Q4 B：品管組的工作小組與單位的工作小組分屬兩套（與返回規則無關）。
 * 返回規則（2026-12-07，取代舊「成員子頁一律回人員頁」）：成員子頁返回上一層。
 * Q5 A：切頁保留狀態，選中的組、篩選條件回來還在。
 * Q6 A：五頁共用 page.groups 權限。
 * Q7 A：品管組沿用 PageId groups，其餘用新 id。
 * Q8 A：等改名合併後再拆（已滿足，基準為 v1.89.42）。
 */
import { existsSync, readFileSync } from "node:fs";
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

const app = readFileSync(resolve(ROOT, "src/app/App.tsx"), "utf8");
const pageIds = readFileSync(resolve(ROOT, "src/types.ts"), "utf8");
const perms = readFileSync(resolve(ROOT, "src/lib/permissions.ts"), "utf8");
const ui = readFileSync(resolve(ROOT, "src/components/ui.tsx"), "utf8");
const css = readFileSync(resolve(ROOT, "src/styles/foundation.css"), "utf8");
const groupsPage = readFileSync(resolve(ROOT, "src/features/GroupsPage.tsx"), "utf8");
const peoplePage = readFileSync(resolve(ROOT, "src/features/PeoplePage.tsx"), "utf8");
const titlesPage = readFileSync(resolve(ROOT, "src/features/TitlesPage.tsx"), "utf8");
const rolesPage = readFileSync(resolve(ROOT, "src/features/RolesPage.tsx"), "utf8");
const unitsPage = readFileSync(resolve(ROOT, "src/features/UnitsPage.tsx"), "utf8");
const orgTab = readFileSync(resolve(ROOT, "src/features/groups/tabs/OrgStructureTab.tsx"), "utf8");
const peopleTab = readFileSync(resolve(ROOT, "src/features/groups/tabs/PeopleTab.tsx"), "utf8");
const unitsTab = readFileSync(resolve(ROOT, "src/features/groups/tabs/UnitsTab.tsx"), "utf8");
const uiState = readFileSync(resolve(ROOT, "src/features/groups/model/pageUiState.ts"), "utf8");
const versionTs = readFileSync(resolve(ROOT, "src/version.ts"), "utf8");
const pkg = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8"));

/* ---------- Q1 A／Q2 A：側邊欄順序＋段落標題 ---------- */
check("Q1. 側邊欄組織與人員管理區：段落標題＋五頁順序品管組、單位、人員、角色、職稱", () => {
  has(app, '{ section: "組織與人員管理" }', "NAV_GROUPS 應有「組織與人員管理」段落標題");
  has(app, '"section" in item', "側邊欄渲染須處理段落標題");
  has(app, "nav-section-label", "段落標題須有專用 class");
  has(css, ".nav-group-label.nav-section-label", "段落標題須有 CSS");
  // 順序：品管組、單位、人員、角色、職稱（NAV_GROUPS 內的出現位置即順序）。
  const order = ["groups", "units", "people", "roles", "titles"].map((id) =>
    app.indexOf(`{ id: "${id}", label:`),
  );
  for (let i = 0; i < order.length; i++) {
    assert(order[i] >= 0, `側邊欄缺少入口 ${["groups", "units", "people", "roles", "titles"][i]}`);
    if (i > 0) assert(order[i] > order[i - 1], "側邊欄五頁順序應為品管組、單位、人員、角色、職稱");
  }
  lacks(app, '{ id: "groups", label: "品管組與人員"', "「品管組與人員」不應再是可點頁面入口");
  // 手機「更多」選單同樣列出五頁（原單一「品管組與人員」入口已拆開），同順序。
  const moreMenu = app.slice(app.indexOf("mobile-bottom-nav-more"));
  const moreOrder = ["groups", "units", "people", "roles", "titles"].map((id) =>
    moreMenu.indexOf(`{ id: "${id}", label:`),
  );
  for (let i = 0; i < moreOrder.length; i++) {
    assert(moreOrder[i] >= 0, `手機更多選單缺少入口 ${["groups", "units", "people", "roles", "titles"][i]}`);
    if (i > 0) assert(moreOrder[i] > moreOrder[i - 1], "手機更多選單五頁順序應為品管組、單位、人員、角色、職稱");
  }
});

/* ---------- Q2：單位獨立頁＋組織架構三、所屬單位保留＋共用主檔 ---------- */
check("Q2. 單位獨立頁為單位主檔清單；組織架構「三、所屬單位」保留；共用主檔", () => {
  has(unitsPage, "<UnitsTab ctx={ctx} />", "單位頁應掛 UnitsTab");
  has(unitsTab, "<th>單位名稱</th>", "單位頁應為單位主檔清單");
  has(orgTab, "三、所屬單位", "組織架構應保留「三、所屬單位」方塊");
  has(orgTab, "org-unit-matrix", "所屬單位應保留矩陣勾選");
  has(orgTab, "handleGroupUnitToggle", "所屬單位矩陣勾選應保留");
  lacks(orgTab, "三、所屬單位已移", "不得宣稱所屬單位已移除");
  // 兩邊共用同一份單位主檔：皆取 ctx.units、同一 loadMaster。
  has(unitsTab, "units,", "單位頁應取共用 ctx.units");
  has(orgTab, "units,", "組織架構應取共用 ctx.units");
});

/* ---------- Q3 A：品管組頁完整組織架構（v1.89.44 1 B 拿掉呈報鏈） ---------- */
check("Q3. 品管組頁保留完整組織架構：三方塊（呈報鏈已拿掉）", () => {
  has(groupsPage, "<OrgStructureTab ctx={ctx} />", "品管組頁應掛 OrgStructureTab");
  has(orgTab, "一、幹部", "應保留「一、幹部」方塊");
  has(orgTab, "二、工作小組", "應保留「二、工作小組」方塊");
  has(orgTab, "三、所屬單位", "應保留「三、所屬單位」方塊");
  // 檔案頭註解會說明移除事由，故只掃描元件本體（OrgStructureTab 起）。
  const orgTabBody = orgTab.slice(orgTab.indexOf("export function OrgStructureTab"));
  lacks(orgTabBody, "四、呈報鏈", "「四、呈報鏈」區塊應已拿掉（v1.89.44 1 B）");
  lacks(orgTab, "ReportChainEditor", "呈報鏈編輯器應已自品管組頁移除");
  lacks(orgTab, "handleSaveReportChain", "呈報鏈儲存處理應已自品管組頁移除");
});

/* ---------- 返回規則（2026-12-07）：成員子頁返回上一層，取代 Q4 B 回人員頁 ---------- */
check("Q4. 四個成員子頁返回上一層（角色／職稱／單位頁）", () => {
  has(app, "memberOwnerPage", "App 應有成員子頁上一層對映（memberOwnerPage）");
  has(app, '"role-members"', "memberOwnerPage 應對映角色成員子頁");
  has(app, 'kind === "role" ? "roles"', "角色成員子頁上一層為角色頁");
  has(app, 'kind === "title" ? "titles"', "職稱成員子頁上一層為職稱頁");
  has(app, 'kind === "unit" ? "units"', "單位成員子頁上一層為單位頁");
  const closeBlock = app.slice(app.indexOf("const closeMemberPage"));
  has(closeBlock, "memberOwnerPage(memberTarget.kind)", "closeMemberPage 應回上一層，不再寫死 people");
  lacks(closeBlock.slice(0, closeBlock.indexOf("}")), 'setPage("people")', "closeMemberPage 不應再回人員頁");
  lacks(app, "groupsTab", "App 不應再記住上次頁籤（groupsTab 已拆除）");
  has(app, "memberPageId && page === memberPageId", "成員子頁導覽應標示上一層為使用中");
  has(groupsPage, "返回角色管理", "角色成員子頁返回按鈕文字為「返回角色管理」");
  has(groupsPage, "返回職稱管理", "職稱成員子頁返回按鈕文字為「返回職稱管理」");
  has(groupsPage, "返回單位管理", "單位成員子頁返回按鈕文字為「返回單位管理」");
  for (const id of ["role-members", "title-members", "title-units", "unit-members"]) {
    assert(pageIds.includes(`"${id}"`), `PageId 應保留成員子頁 ${id}`);
  }
});

/* ---------- Q5 A：切頁保留選中組與篩選狀態 ---------- */
check("Q5. 切頁保留狀態：選中組／人員篩選／單位關鍵字＋品管組篩選寫入共用快取", () => {
  assert(
    existsSync(resolve(ROOT, "src/features/groups/model/pageUiState.ts")),
    "應有共用畫面狀態快取 model/pageUiState.ts",
  );
  has(uiState, "selectedGroupId", "快取應含選中的品管組");
  has(uiState, "peopleDraft", "快取應含人員篩選草稿");
  has(uiState, "peopleApplied", "快取應含人員已套用篩選");
  has(uiState, "unitKeyword", "快取應含單位關鍵字篩選（v1.89.44 14 B）");
  has(uiState, "unitGroupFilter", "快取應含單位品管組篩選（v1.89.44 14 B）");
  has(orgTab, "groupsPageUiState.selectedGroupId", "品管組頁應以快取為選中組初始值並寫回");
  has(peopleTab, "groupsPageUiState.peopleDraft", "人員頁應以快取為篩選草稿初始值");
  has(peopleTab, "groupsPageUiState.peopleApplied", "人員頁應以快取為已套用篩選初始值");
  has(unitsTab, "groupsPageUiState.unitKeyword", "單位頁應以快取為關鍵字篩選初始值並寫回");
  has(unitsTab, "groupsPageUiState.unitGroupFilter", "單位頁應以快取為品管組篩選初始值並寫回");
  lacks(groupsPage, 'role="tablist"', "三頁籤制已拆除，不再有頁籤切換（狀態保留改走快取）");
});

/* ---------- Q6 A：五頁共用 page.groups 權限 ---------- */
check("Q6. 五頁共用 page.groups 權限，不新增權限鍵", () => {
  for (const id of ["groups", "people", "units", "roles", "titles"]) {
    has(perms, `${id}: "page.groups"`, `${id} 應對應 page.groups`);
  }
  assert(
    !perms.includes("page.people") && !perms.includes("page.units") &&
      !perms.includes("page.roles") && !perms.includes("page.titles"),
    "不應新增 page.people／page.units／page.roles／page.titles 權限鍵",
  );
});

/* ---------- Q7 A：品管組沿用 groups，其餘用新 id ---------- */
check("Q7. PageId：品管組沿用 groups，其餘四頁為新 id；頁首標題對應", () => {
  for (const id of ['"groups"', '"people"', '"units"', '"roles"', '"titles"']) {
    assert(pageIds.includes(id), `PageId 應含 ${id}`);
  }
  has(groupsPage, 'page="groups"', "品管組頁首應為 groups");
  has(peoplePage, 'page="people"', "人員頁首應為 people");
  has(titlesPage, 'page="titles"', "職稱頁首應為 titles");
  has(rolesPage, 'page="roles"', "角色頁首應為 roles");
  has(unitsPage, 'page="units"', "單位頁首應為 units");
  for (const entry of [
    'groups: {\n      title: "品管組設定"',
    'people: {\n      title: "人員設定"',
    'units: {\n      title: "單位設定"',
    'roles: {\n      title: "角色設定"',
    'titles: {\n      title: "職稱設定"',
  ]) {
    has(ui, entry, `PAGE_COPY 缺少 ${entry}`);
  }
});

/* ---------- Q8 A＋版號 ---------- */
check("Q8. 拆頁基準為改名版 v1.89.42 之上；版號升至 v1.89.44 且兩處同步", () => {
  has(versionTs, 'export const VERSION = "1.89.44"', "src/version.ts 應為 1.89.44");
  assert(pkg.version === "1.89.44", "package.json 應為 1.89.44");
  has(versionTs, 'export const BUILD_DATE = "2026-12-07"', "BUILD_DATE 應為當日 2026-12-07");
});

/* ---------- 共用 ctx 不 fork ---------- */
check("共用面板不 fork：五頁共用 useGroupsCtx，成員面板仍由 GroupsPage 渲染", () => {
  for (const src of [peoplePage, titlesPage, rolesPage, unitsPage]) {
    has(src, "useGroupsCtx(props)", "各頁應共用 useGroupsCtx");
    has(src, "<GroupsFormOverlays ctx={ctx} />", "各頁應共用表單覆蓋層");
  }
  has(groupsPage, "renderRoleMemberPanel()", "角色成員面板仍由 GroupsPage 渲染（不 fork）");
  has(groupsPage, "renderTitleMemberPanel()", "職稱成員面板仍由 GroupsPage 渲染（不 fork）");
  has(groupsPage, "renderTitleUnitPanel()", "督導單位面板仍由 GroupsPage 渲染（不 fork）");
  has(groupsPage, "renderUnitMemberPanel()", "單位成員面板仍由 GroupsPage 渲染（不 fork）");
});

console.log(`\nPASS ${pass} checks`);
