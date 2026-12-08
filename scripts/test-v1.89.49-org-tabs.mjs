/**
 * 組織與人員管理合併回單一入口、頁內五頁籤斷言測試（v1.89.49，靜態接線，無需 emulator）：
 * 定案（2026-12-08）：將組織與人員管理以下的 5 個子分頁（品管組、單位、人員、
 * 角色、職稱），像結果分析頁面一樣，進入頁面後在裡面提供 5 個頁籤做為切換。
 * 實作（完全比照結果分析，v1.89.43 五獨立頁推翻）：
 * 1. 單一入口沿用 PageId groups，側邊欄 label「組織與人員管理」；types.ts
 *    刪 people/units/roles/titles 四個 PageId；另立 OrgTab 作頁籤值。
 *    權限鍵 page.groups 不變，不新增鍵；手機「更多」選單同步合併為一項。
 * 2. App Shell 加 orgTab state（比照 MyReviewPage 的 reviewTab 模式）；
 *    memberOwnerPage 改回 OrgTab；navPage 子頁→殼（groups）；
 *    closeUnitEditPage 回殼＋單位頁籤。
 * 3. 殼沿用 GroupsPage：內部頁籤 state（預設 groups），頂部 .results-tabs
 *    頁籤列（五個按鈕，role="tab"＋aria-selected）；單一 PageHeading＋單一
 *    「重新整理」按鈕置於頁籤列上方；五個 Tab 常駐 JSX 條件渲染；
 *    GroupsFormOverlays 只掛一份；成員子頁／unitEditCode 分支保留在殼內。
 * 4. PeoplePage／UnitsPage／RolesPage／TitlesPage 四檔刪除，App 的 lazy
 *    import 與五個條件分支同步刪除。
 * 5. PageHeading 標題固定「組織與人員設定」，麵包屑第三段隨頁籤變動
 *    （breadcrumbLeaf prop）；說明文字沿用現行五頁的 PAGE_COPY 描述隨頁籤切換。
 * 6. pageUiState 保留，責任由「切頁保留」改為「進出子頁保留」，欄位不變。
 * 7. 兩層導覽並存不合併：頂部頁籤切主頁，左側導覽維持切組／層級。
 * 8. 五個頁籤全部顯示，不做權限條件渲染；寫入 gate 仍在各 Tab 內部 isAdmin。
 * 9. 殼掛載時一次載入全量主檔，不再按頁籤分段載入；tab 衍生改由內部頁籤值決定。
 * 10. 不做 URL／深連結，initialTab 只供 App 內部返回使用。
 * 11. GroupsPageProps.page?: GroupsPageId 改為 initialTab?: OrgTab。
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
const groupsPage = readFileSync(resolve(ROOT, "src/features/GroupsPage.tsx"), "utf8");
const pageProps = readFileSync(resolve(ROOT, "src/features/groups/model/pageProps.ts"), "utf8");
const state = readFileSync(resolve(ROOT, "src/features/groups/hooks/useGroupsState.ts"), "utf8");
const uiState = readFileSync(resolve(ROOT, "src/features/groups/model/pageUiState.ts"), "utf8");
const versionTs = readFileSync(resolve(ROOT, "src/version.ts"), "utf8");
const pkg = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8"));

/* ---------- 1. PageId 與 OrgTab ---------- */
check("1. PageId 刪 people/units/roles/titles；另立 OrgTab 作頁籤值", () => {
  for (const id of ['"people"', '"units"', '"roles"', '"titles"']) {
    lacks(pageIds, id, `PageId 不應再含 ${id}`);
  }
  has(pageIds, '"groups"', "PageId 應保留 groups（單一入口）");
  for (const id of ['"role-members"', '"title-members"', '"unit-members"', '"title-units"', '"unit-edit"']) {
    has(pageIds, id, `PageId 應保留子頁 ${id}`);
  }
  has(pageProps, 'export type OrgTab = "groups" | "units" | "people" | "roles" | "titles"', "應另立 OrgTab（字面量沿用舊 id）");
  lacks(pageProps, "GroupsPageId", "GroupsPageId 應已刪除");
  has(pageProps, "initialTab?: OrgTab", "GroupsPageProps 應有 initialTab?: OrgTab");
  has(pageProps, "onTabChange?: (tab: OrgTab) => void", "GroupsPageProps 應有 onTabChange");
  lacks(pageProps, "page?: GroupsPageId", "GroupsPageProps 不應再有 page?: GroupsPageId");
});

/* ---------- 2. 側邊欄與手機更多選單：單一入口 ---------- */
check("2. 側邊欄單一入口「組織與人員管理」；手機更多選單同步合併為一項", () => {
  has(app, '{ id: "groups", label: "組織與人員管理"', "側邊欄應為單一入口「組織與人員管理」");
  lacks(app, '{ section: "組織與人員管理" }', "「組織與人員管理」不應再是段落標題");
  for (const entry of ['{ id: "units", label:', '{ id: "people", label:', '{ id: "roles", label:', '{ id: "titles", label:']) {
    lacks(app, entry, `側邊欄／更多選單不應再有獨立入口 ${entry}`);
  }
  const moreMenu = app.slice(app.indexOf("mobile-bottom-nav-more"));
  has(moreMenu, '{ id: "groups", label: "組織與人員管理"', "手機更多選單應為單一入口「組織與人員管理」");
  has(app, '"groups", "admin", "permissions"', "MORE_PAGE_IDS 應只留 groups，不含 people／units／roles／titles");
});

/* ---------- 3. App Shell：orgTab state 與返回 ---------- */
check("3. App Shell 有 orgTab state（比照 reviewTab 模式）；memberOwnerPage 回 OrgTab", () => {
  has(app, "const [orgTab, setOrgTab] = useState<{ tab: OrgTab; nonce: number } | null>(null)", "App 應有 orgTab state");
  has(app, "handleOrgTabChange", "App 應有 handleOrgTabChange（頁內切換回寫）");
  has(app, "const memberOwnerPage = (kind: OrgMemberTarget[\"kind\"]): OrgTab", "memberOwnerPage 應回 OrgTab");
  has(app, 'kind === "role" ? "roles"', "角色成員上一層頁籤為 roles");
  has(app, 'kind === "title" ? "titles"', "職稱成員上一層頁籤為 titles");
  has(app, 'kind === "unit" ? "units"', "單位成員上一層頁籤為 units");
  const closeMember = app.slice(app.indexOf("const closeMemberPage"));
  has(closeMember, "setOrgTab(memberTarget ? { tab: memberOwnerPage(memberTarget.kind), nonce: 0 } : null)", "closeMemberPage 應經 initialTab 回上一層頁籤");
  has(closeMember, 'setPage("groups")', "closeMemberPage 應回殼 groups");
  const closeUnit = app.slice(app.indexOf("const closeUnitEditPage"));
  has(closeUnit, 'setOrgTab({ tab: "units", nonce: 0 })', "closeUnitEditPage 應回單位頁籤");
  has(closeUnit, 'setPage("groups")', "closeUnitEditPage 應回殼 groups");
  const navBlock = app.slice(app.indexOf("const navPage"), app.indexOf("const navPage") + 300);
  has(navBlock, '"groups"', "navPage 子頁應標示殼 groups 為使用中");
  lacks(navBlock, "memberOwnerPage", "navPage 不應再以 memberOwnerPage 對映");
  lacks(app, 'setPage("units")', "App 不應再切到 units 頁");
  has(app, "initialTab={orgTab?.tab}", "GroupsPage 分支應傳 initialTab");
  has(app, "onTabChange={handleOrgTabChange}", "GroupsPage 分支應傳 onTabChange");
  has(app, "key={`groups-${orgTab?.nonce ?? 0}`}", "GroupsPage 分支 key 應帶 orgTab nonce");
});

/* ---------- 4. 四頁檔刪除；殼掛五 Tab ---------- */
check("4. PeoplePage／UnitsPage／RolesPage／TitlesPage 四檔刪除；殼掛五 Tab", () => {
  for (const f of ["PeoplePage.tsx", "UnitsPage.tsx", "RolesPage.tsx", "TitlesPage.tsx"]) {
    assert(!existsSync(resolve(ROOT, `src/features/${f}`)), `${f} 應已刪除`);
  }
  for (const name of ["PeoplePage", "UnitsPage", "RolesPage", "TitlesPage"]) {
    lacks(app, name, `App 不應再引用 ${name}`);
  }
  has(groupsPage, 'role="tablist"', "殼應有頁籤列（role=tablist）");
  has(groupsPage, 'className="results-tabs"', "頁籤列應沿用 .results-tabs 樣式（不新寫第三套）");
  has(groupsPage, 'aria-label="組織與人員管理"', "頁籤列應有 aria-label");
  const order = ["groups", "units", "people", "roles", "titles"].map((id) =>
    groupsPage.indexOf(`["${id}",`),
  );
  for (let i = 0; i < order.length; i++) {
    assert(order[i] >= 0, `ORG_TABS 缺少 ${["groups", "units", "people", "roles", "titles"][i]}`);
    if (i > 0) assert(order[i] > order[i - 1], "頁籤順序應為品管組、單位、人員、角色、職稱");
  }
  for (const tab of ["<OrgStructureTab ctx={ctx} />", "<UnitsTab ctx={ctx} />", "<PeopleTab ctx={ctx} />", "<RolesTab ctx={ctx} />", "<TitlesTab ctx={ctx} />"]) {
    has(groupsPage, tab, `殼應掛 ${tab}`);
  }
  has(groupsPage, 'orgTab === "groups" && <OrgStructureTab', "品管組 Tab 應以 orgTab 條件渲染");
  has(groupsPage, 'orgTab === "people" && <PeopleTab', "人員 Tab 應以 orgTab 條件渲染");
  assert(
    groupsPage.split("<GroupsFormOverlays ctx={ctx} />").length - 1 <= 2,
    "GroupsFormOverlays 主分支只掛一份（成員子頁分支一份）",
  );
  has(groupsPage, "renderRoleMemberPanel()", "成員子頁面板仍由殼渲染（不 fork）");
  has(groupsPage, "renderUnitMemberPanel()", "單位成員面板仍由殼渲染（不 fork）");
  has(groupsPage, "UnitEditPage", "單位編輯分支仍保留在殼內");
});

/* ---------- 5. 單一 PageHeading：標題固定、麵包屑隨頁籤、說明隨頁籤 ---------- */
check("5. 殼單一 PageHeading：標題固定「組織與人員設定」，麵包屑第三段與說明隨頁籤", () => {
  has(groupsPage, 'titleOverride="組織與人員設定"', "殼標題應固定「組織與人員設定」");
  has(groupsPage, "breadcrumbLeaf={ORG_TAB_COPY[orgTab].leaf}", "麵包屑第三段應由 breadcrumbLeaf 隨頁籤傳入");
  has(groupsPage, "descriptionOverride={ORG_TAB_COPY[orgTab].description}", "說明文字應隨頁籤切換");
  for (const [tab, desc] of [
    ["groups", "維護品管組幹部、工作小組與所屬單位"],
    ["units", "管理單位主檔，編輯單位幹部、工作小組及所屬人員"],
    ["people", "維護人員主檔與在職狀態，資料與組織架構連動"],
    ["roles", "依層級維護角色清單與成員"],
    ["titles", "依層級維護職稱、成員及其負責管理的下層單位"],
  ]) {
    has(groupsPage, `${tab}: { leaf:`, `ORG_TAB_COPY 應有 ${tab}`);
    has(groupsPage, desc, `ORG_TAB_COPY ${tab} 說明應沿用舊 PAGE_COPY 描述`);
  }
  has(ui, "breadcrumbLeaf?: string", "PageHeading 應支援 breadcrumbLeaf prop");
  has(ui, "breadcrumbLeaf ?? (titleOverride ?? copy.title)", "麵包屑第三段應優先取 breadcrumbLeaf");
  for (const id of ["people", "units", "roles", "titles"]) {
    lacks(ui, `${id}: {`, `PAGE_COPY 不應再列 ${id}`);
  }
  has(ui, 'groups: {\n      title: "品管組設定"', "PAGE_COPY 應保留 groups");
  assert(groupsPage.split("<PageHeading").length - 1 === 2, "殼只應有兩個 PageHeading（主分支＋成員子頁分支）");
  has(groupsPage, "重新整理", "殼應有單一「重新整理」按鈕（loadMaster＋loadUsers）");
});

/* ---------- 6. pageUiState 保留，責任改為進出子頁保留 ---------- */
check("6. pageUiState 保留（欄位不變），責任改為進出子頁保留", () => {
  assert(existsSync(resolve(ROOT, "src/features/groups/model/pageUiState.ts")), "應保留 model/pageUiState.ts");
  has(uiState, "selectedGroupId", "快取應含選中的品管組");
  has(uiState, "peopleDraft", "快取應含人員篩選草稿");
  has(uiState, "peopleApplied", "快取應含人員已套用篩選");
  has(uiState, "unitKeyword", "快取應含單位關鍵字篩選");
  has(uiState, "unitGroupFilter", "快取應含單位品管組篩選");
  has(uiState, "selectedRoleLevelId", "快取應含角色層級選取");
  has(uiState, "selectedTitleLevelId", "快取應含職稱層級選取");
  has(uiState, "進出子頁保留", "快取責任應改為進出子頁保留");
});

/* ---------- 7. 權限鍵不變 ---------- */
check("7. 權限鍵 page.groups 不變，不新增鍵", () => {
  has(perms, 'groups: "page.groups"', "groups 應對應 page.groups");
  for (const id of ["people", "units", "roles", "titles"]) {
    lacks(perms, `${id}: "page.groups"`, `permissions 不應再列 ${id}`);
  }
  assert(
    !perms.includes("page.people") && !perms.includes("page.units") &&
      !perms.includes("page.roles") && !perms.includes("page.titles"),
    "不應新增 page.people／page.units／page.roles／page.titles 權限鍵",
  );
});

/* ---------- 9. tab 衍生改由內部頁籤值決定 ---------- */
check("9. useGroupsState 的 tab 衍生改由殼的 orgTab／initialTab 決定", () => {
  has(state, "const { orgTab, initialTab, memberPage } = props", "useGroupsState 應讀 orgTab／initialTab");
  has(state, 'const currentTab = orgTab ?? initialTab ?? "groups"', "tab 應由當前頁籤衍生（預設 groups）");
  has(state, 'currentTab === "people" ? "users"', "people 頁籤應衍生為 users");
  has(state, 'currentTab === "units" || currentTab === "roles" || currentTab === "titles" ? "basics"', "units／roles／titles 頁籤應衍生為 basics");
  has(groupsPage, "useGroupsCtx({ ...props, orgTab })", "殼應把當前頁籤帶入 useGroupsCtx");
});

/* ---------- 版號 ---------- */
check("版號升至 v1.89.50 且兩處同步", () => {
  has(versionTs, 'export const VERSION = "1.89.50"', "src/version.ts 應為 1.89.50");
  assert(pkg.version === "1.89.50", "package.json 應為 1.89.50");
  has(versionTs, 'export const BUILD_DATE = "2026-12-08"', "BUILD_DATE 應為當日 2026-12-08");
});

console.log(`\nPASS ${pass} checks`);
