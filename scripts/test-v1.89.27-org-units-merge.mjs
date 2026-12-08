/**
 * 品管組與人員組織架構改版斷言測試（示意圖「品管組與人員」頁，靜態接線，無需 emulator）：
 * 1. 單位管理併入組織架構「三、所屬單位」：不再有獨立「單位」頁籤／入口，
 *    也不做舊資料遷移建議；舊單位資料保留（只改 groupId／groupIds，不刪主檔）。
 * 2. v1.89.43：五個獨立頁（品管組／人員／職稱／角色／單位；原三頁籤
 *    品管組／人員／職稱・角色・單位已拆除）；v1.89.49（2026-12-08）五獨立頁
 *    合併回單一入口 groups，頁內五頁籤（OrgTab）：品管組頁即組織架構
 *    （左選組右詳情），人員頁籤為全員清單與角色總覽（一人多列），
 *    職稱／角色／單位三頁籤由 BasicsTab 三段拆出（TitlesTab／RolesTab／UnitsTab）。
 * 3. 左側品管組清單：標題「品管組清單」，名稱下顯示「工作小組N個，成員N人」，
 *    下方註「共 N 個品管組」。
 * 4. 右側組織架構：表頭「組織架構」＋組名徽章＋「編輯品管組」按鈕，無說明文字；
 *    呈報鏈設定區塊在 v1.89.31 找回（下方「四、呈報鏈」＋各工作小組方塊內），
 *    成員與角色表仍在人員頁。
 * 5. 一、幹部（淡藍 #eef4fb／#c3d9ef）：角色表比照角色設定 UI，欄位選取、角色、
 *    單位、職編、人名、操作（編輯／刪除）；右上「＋新增人員（指定角色）」「刪除選取」；
 *    新增時指定角色（召集人／副召集人／執行幹事），召集人一位、取代須提示。
 * 6. 二、工作小組（淡綠 #eaf5ee／#bfe0cc）：一個工作小組一個白色子方塊，同樣欄位
 *    與編輯方式；右上「編輯小組」「＋新增人員（組長／組員）」「刪除選取」「刪除小組」；
 *    區塊右上「＋新增工作小組」；新增時指定角色（組長／組員）。
 * 7. 三、所屬單位（淡黃 #fdf6e1／#ecd9a4）：矩陣列出單位主檔全部單位、每格寬 200px，
 *    勾選即加入，不列人數；右上為單位搜尋輸入框（非按鈕）、「＋新增單位」「匯入單位」
 *    「刪除選取」；下方註單位來源與「已選取 N 個單位」；同一單位可加入多個品管組
 *    （units 以 groupIds 陣列記錄所屬）。
 * 8. 三方塊淡色區分（淡藍／淡綠／淡黃，示意圖色碼）。
 * 9. 文件管理篩選列右上角的搜尋按鈕去除，只留關鍵字欄旁的搜尋按鈕。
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

const tab = readFileSync(
  resolve(ROOT, "src/features/groups/tabs/OrgStructureTab.tsx"),
  "utf8",
);
const groupsPage = readFileSync(
  resolve(ROOT, "src/features/GroupsPage.tsx"),
  "utf8",
);
const peopleTab = readFileSync(
  resolve(ROOT, "src/features/groups/tabs/PeopleTab.tsx"),
  "utf8",
);
const types = readFileSync(
  resolve(ROOT, "src/features/groups/model/types.ts"),
  "utf8",
);
const unitForm = readFileSync(
  resolve(ROOT, "src/features/groups/tabs/units/UnitFormTab.tsx"),
  "utf8",
);
const orgLib = readFileSync(
  resolve(ROOT, "src/lib/orgStructure.ts"),
  "utf8",
);
const css = readFileSync(
  resolve(ROOT, "src/styles/shared-components.css"),
  "utf8",
);
const app = readFileSync(resolve(ROOT, "src/app/App.tsx"), "utf8");
const docsPage = readFileSync(
  resolve(ROOT, "src/features/DocumentsPage.tsx"),
  "utf8",
);
const indicatorsPage = readFileSync(
  resolve(ROOT, "src/features/IndicatorsPage.tsx"),
  "utf8",
);
const loaders = readFileSync(
  resolve(ROOT, "src/features/groups/hooks/useGroupsLoaders.ts"),
  "utf8",
);
const memberActions = readFileSync(
  resolve(ROOT, "src/features/groups/hooks/useGroupsMemberActions.ts"),
  "utf8",
);
const orgActions = readFileSync(
  resolve(ROOT, "src/features/groups/hooks/useGroupsOrgActions.ts"),
  "utf8",
);
const importers = readFileSync(
  resolve(ROOT, "src/features/groups/hooks/useGroupsImporters.ts"),
  "utf8",
);

/* ---------- 1. 無獨立單位頁籤／入口（v1.89.49：五獨立頁合併回單一入口頁內五頁籤） ---------- */
check("1. 單一入口頁內五頁籤：GroupsPage 有頁籤列與五頁籤分支，不再有獨立頁", () => {
  assert(groupsPage.includes('role="tablist"'), "GroupsPage 應有頁籤列（v1.89.49 合併回頁籤制）");
  assert(groupsPage.includes('orgTab === "units"'), "GroupsPage 應有單位頁籤分支");
  assert(groupsPage.includes('orgTab === "groups"'), "GroupsPage 應有品管組頁籤分支");
  assert(!types.includes('export type Tab ='), "Tab 型別應已刪除（改由 OrgTab 頁籤值）");
  assert(!types.includes('kind: "role" | "title" | "group"'), "OrgMemberTarget 不應再有 group 入口");
  assert(!app.includes("group-units"), "App 不應再有 group-units 獨立頁");
  assert(!tab.includes("suggestOrgMigration"), "組織架構頁不應再顯示遷移建議");
  assert(!tab.includes("舊資料遷移建議 — "), "組織架構頁不應再有遷移建議區塊");
  assert(!tab.includes("handleConfirmMigration"), "組織架構頁不應再有遷移確認處理");
  assert(
    !existsSync(resolve(ROOT, "src/features/groups/tabs/BasicsTab.tsx")),
    "三頁籤共用的 BasicsTab 應已刪除（改拆為 TitlesTab／RolesTab／UnitsTab）",
  );
  for (const f of ["PeoplePage.tsx", "UnitsPage.tsx", "RolesPage.tsx", "TitlesPage.tsx"]) {
    assert(!existsSync(resolve(ROOT, `src/features/${f}`)), `五獨立頁已合併，${f} 應已刪除`);
  }
});
check("1b. 單位表單改由組織架構頁開啟（不再只限單位頁籤）", () => {
  assert(unitForm.includes('unitView.kind === "create"'), "UnitFormTab 應僅新增時顯示（編輯改走 unit-edit 獨立頁）");
  assert(!unitForm.includes('tab === "units"'), "UnitFormTab 不應再限單位頁籤才顯示");
  assert(tab.includes("handleCreateUnitForGroup"), "組織架構頁須有新增單位（預設歸屬目前品管組）");
  assert(tab.includes("openUnitEdit"), "單位矩陣須能開單位編輯");
});

/* ---------- 2. 單一入口五頁籤（v1.89.49） ---------- */
check("2. 單一入口五頁籤：品管組／單位／人員／角色／職稱，各掛對應內容", () => {
  const pageIds = readFileSync(resolve(ROOT, "src/types.ts"), "utf8");
  for (const id of ['"people"', '"units"', '"roles"', '"titles"']) {
    assert(!pageIds.includes(id), `PageId 不應再含獨立頁 ${id}（已合併為頁籤）`);
  }
  assert(
    groupsPage.includes("<OrgStructureTab ctx={ctx} />"),
    "品管組頁籤應掛組織架構（左選組右詳情）",
  );
  assert(
    groupsPage.includes("<PeopleTab ctx={ctx} />") &&
      groupsPage.includes("<UnitsTab ctx={ctx} />") &&
      groupsPage.includes("<RolesTab ctx={ctx} />") &&
      groupsPage.includes("<TitlesTab ctx={ctx} />"),
    "殼應掛人員／單位／角色／職稱四個 Tab（條件渲染）",
  );
  assert(groupsPage.includes("重新整理"), "頁首應有「重新整理」按鈕（示意圖）");
  assert(
    app.includes('{ id: "groups", label: "組織與人員管理"'),
    "側邊欄應為單一入口「組織與人員管理」（2026-12-08）",
  );
});

/* ---------- 3. 左側計數 ---------- */
check("3. 左側品管組清單：標題、計數、總數註", () => {
  assert(tab.includes('title="品管組清單"'), "左側標題應為「品管組清單」");
  assert(
    tab.includes("工作小組{counts.workGroups}個，成員{counts.members}人"),
    "左側每組說明應為「工作小組N個，成員N人」",
  );
  assert(
    !tab.includes("{counts.members} 人 · {counts.workGroups} 小組"),
    "舊格式「N 人 · N 小組」應已移除",
  );
  assert(
    tab.includes("共 {groups.length} 個品管組"),
    "左側下方應註「共 N 個品管組」",
  );
});

/* ---------- 4. 右側表頭與說明文字刪除 ---------- */
check("4. 右側組織架構表頭：徽章＋編輯品管組＋刪除品管組，無說明文字；呈報鏈已拿掉（v1.89.44 1 B）", () => {
  assert(tab.includes("org-detail-head"), "右側應有組織架構表頭列");
  assert(tab.includes("gname-chip"), "表頭應有組名徽章");
  assert(tab.includes("編輯品管組"), "表頭應有「編輯品管組」按鈕");
  assert(tab.includes("openGroupEdit(selectedGroup.id)"), "編輯品管組應開品管組編輯表單");
  assert(tab.includes("刪除品管組"), "表頭應有「刪除品管組」按鈕（v1.89.44 17 A）");
  assert(tab.includes("handleGroupDelete(selectedGroup)"), "刪除品管組應走現行 handleGroupDelete");
  assert(!tab.includes("底層沿用人員 memberships"), "組織架構說明文字應已刪除");
  assert(!tab.includes("派案連動"), "派案連動說明段落應已刪除");
  // 檔案頭註解會說明移除事由，故只掃描元件本體（OrgStructureTab 起）。
  const tabBody = tab.slice(tab.indexOf("export function OrgStructureTab"));
  assert(!tabBody.includes("四、呈報鏈"), "「四、呈報鏈」區塊應已拿掉");
  assert(!tab.includes("handleSaveReportChain"), "呈報鏈儲存處理應已移除");
  assert(!tab.includes("ReportChainEditor"), "呈報鏈編輯器應已移除");
  assert(!tab.includes("成員與角色表"), "成員與角色表應已移至人員頁籤");
  assert(!tab.includes("rosterSearch"), "組織架構頁不應再有角色表搜尋");
});

/* ---------- 5. 幹部方塊 ---------- */
check("5. 一、幹部：角色表欄位、右上新增／刪除選取、操作編輯／刪除", () => {
  assert(tab.includes("org-block-officers"), "幹部方塊須套淡藍 class");
  assert(tab.includes("一、幹部"), "幹部方塊標題應為「一、幹部」");
  assert(tab.includes("OFFICER_ROLE_OPTIONS"), "幹部新增須用角色選項");
  assert(
    tab.includes('value: ORG_ROLE_CONVENER, label: "召集人"') &&
      tab.includes('value: ORG_ROLE_VICE_CONVENER, label: "副召集人"') &&
      tab.includes('value: ORG_ROLE_OFFICER, label: "執行幹事"'),
    "幹部角色選項須為召集人／副召集人／執行幹事",
  );
  assert(tab.includes("＋新增人員（指定角色）"), "幹部右上應有「＋新增人員（指定角色）」");
  assert(tab.includes("刪除選取"), "幹部右上應有「刪除選取」");
  assert(tab.includes("選取"), "角色表須有「選取」欄");
  assert(tab.includes("<th>角色</th>"), "角色表須有「角色」欄");
  assert(tab.includes("<th>單位</th>"), "角色表須有「單位」欄");
  assert(tab.includes("<th>職編</th>"), "角色表須有「職編」欄");
  assert(tab.includes("<th>人名</th>"), "角色表須有「人名」欄");
  assert(tab.includes("<th>操作</th>"), "角色表須有「操作」欄");
  assert(tab.includes("setEditingKey(key)"), "操作欄須有「編輯」（逐筆改角色）");
  assert(tab.includes("onRemoveOne(row.staffId, row.role)"), "操作欄須有「刪除」");
  assert(tab.includes("handleChangeOrgRole"), "角色表須支援逐筆改角色");
  assert(tab.includes("handleBatchRemoveOrgRoles"), "角色表須支援勾選批次移除");
  assert(tab.includes("checkConvenerReplacement"), "召集人取代須經提示確認");
});
check("5b. 角色短名對照（召集人／副召集人／執行幹事／組長／組員）", () => {
  assert(orgLib.includes("export function orgRoleShortLabel"), "須有 orgRoleShortLabel");
  assert(
    orgLib.includes('case ORG_ROLE_CONVENER:\n      return "召集人"') &&
      orgLib.includes('case ORG_ROLE_REVIEWER:\n      return "組員"'),
    "短名對照須含召集人與組員",
  );
});

/* ---------- 6. 工作小組方塊 ---------- */
check("6. 二、工作小組：白色子方塊、右上四鈕、區塊右上新增工作小組", () => {
  assert(tab.includes("org-block-workgroups"), "工作小組方塊須套淡綠 class");
  assert(tab.includes("二、工作小組"), "工作小組方塊標題應為「二、工作小組」");
  assert(tab.includes('className="org-workgroup"'), "一個工作小組須為一個方塊");
  assert(tab.includes("selectedWorkGroups.map"), "方塊須按小組逐一產生");
  assert(tab.includes("WORKGROUP_ROLE_OPTIONS"), "小組新增須用角色選項");
  assert(
    tab.includes('value: ORG_ROLE_LEADER, label: "組長"') &&
      tab.includes('value: ORG_ROLE_REVIEWER, label: "組員"'),
    "小組角色選項須為組長／組員",
  );
  assert(tab.includes("編輯小組"), "小組方塊右上應有「編輯小組」");
  assert(tab.includes("＋新增人員（組長／組員）"), "小組方塊右上應有「＋新增人員（組長／組員）」");
  assert(tab.includes("刪除小組"), "小組方塊右上應有「刪除小組」");
  assert(tab.includes("＋新增工作小組"), "區塊右上應有「＋新增工作小組」");
  assert(
    css.includes(".org-workgroup") && css.includes("background: #fff"),
    "工作小組方塊應為白色子方塊",
  );
});

/* ---------- 7. 所屬單位矩陣 ---------- */
check("7. 三、所屬單位：全主檔矩陣 200px、不列人數、右上搜尋輸入框與四鈕、頁尾註（v1.89.44 示意圖按鈕文案；v1.89.54 B1 矩陣勾選改暫存＋儲存鈕）", () => {
  assert(tab.includes("org-block-units"), "所屬單位方塊須套淡黃 class");
  assert(tab.includes("三、所屬單位"), "所屬單位方塊標題應為「三、所屬單位」");
  assert(tab.includes("org-unit-matrix"), "所屬單位須採矩陣呈現");
  assert(
    css.includes("grid-template-columns: repeat(auto-fill, 200px)"),
    "矩陣每格寬度須為 200px",
  );
  assert(!tab.includes("memberCount"), "所屬單位不應列出人數");
  assert(tab.includes("搜尋單位…"), "右上應有單位搜尋輸入框（非按鈕）");
  assert(tab.includes("＋新增單位"), "右上應有「＋新增單位」");
  assert(tab.includes('uploadLabel="匯入並加入此品管組"'), "右上應有「匯入並加入此品管組」");
  assert(tab.includes('downloadLabel="下載單位範本"'), "右上應有「下載單位範本」");
  assert(tab.includes("stageUnitToggle"), "矩陣勾選應進暫存（v1.89.54 B1：即寫改暫存＋儲存鈕）");
  assert(tab.includes("onStageToggleUnit={stageUnitToggle}"), "矩陣勾選應接 stageUnitToggle");
  assert(
    tab.includes("pendingUnitAdd") && tab.includes("pendingUnitRemove"),
    "單位異動須以暫存持有（加入／移出互斥）",
  );
  assert(tab.includes("handleSavePendingUnits"), "單位方塊須有一顆儲存鈕一次寫入暫存");
  assert(tab.includes("移出選取（暫存）"), "「刪除選取」應改為「移出選取（暫存）」（按儲存才寫入）");
  assert(tab.includes("BatchImporter"), "須能匯入單位後再選取");
  assert(tab.includes("UNIT_SAMPLE") && tab.includes("UNIT_HEADER"), "單位匯入須用單位範本欄位");
  assert(tab.includes("新增單位"), "須能新增單位");
  assert(
    tab.includes("單位來源：單位主檔中所列單位，可直接勾選加入，或匯入後選取；同一單位可加入多個品管組。"),
    "下方應註單位來源（含同一單位可加入多個品管組）",
  );
  assert(tab.includes("已選取 {units.filter((u) => isEffectiveMember(u.code)).length} 個單位"), "下方應註「已選取 N 個單位」（v1.89.54 B1：含未儲存暫存的有效成員數）");
});
check("7b. 同一單位可加入多個品管組（groupIds 陣列）", () => {
  assert(loaders.includes("groupIds"), "載入器須衍生 groupIds");
  assert(loaders.includes("groupIds: allGroupIds"), "載入器須以 groupIds 計數歸屬");
  assert(memberActions.includes("groupIdsAfter"), "加入／移出須以 groupIds 聯集／差集維護");
  assert(memberActions.includes("handleGroupUnitToggle"), "須有單格勾選切換處理");
  assert(
    orgActions.includes('where("groupIds", "array-contains"'),
    "刪除品管組守衛須以 groupIds 查詢歸屬",
  );
  assert(importers.includes("patch.groupIds = ids"), "單位匯入更新須同步 groupIds");
  assert(importers.includes("groupIds: createIds"), "單位匯入新增須寫入 groupIds");
});

/* ---------- 8. 三方塊淡色區分（示意圖色碼） ---------- */
check("8. 三方塊淡色區分（淡藍／淡綠／淡黃，示意圖色碼）", () => {
  assert(css.includes(".org-block-officers"), "CSS 須有幹部淡藍 class");
  assert(css.includes(".org-block-workgroups"), "CSS 須有工作小組淡綠 class");
  assert(css.includes(".org-block-units"), "CSS 須有所屬單位淡黃 class");
  assert(
    css.includes("#eef4fb") && css.includes("#c3d9ef") &&
      css.includes("#eaf5ee") && css.includes("#bfe0cc") &&
      css.includes("#fdf6e1") && css.includes("#ecd9a4"),
    "三方塊底色／邊框須為示意圖色碼（淡藍／淡綠／淡黃）",
  );
  assert(
    !css.includes("#eef4ff") && !css.includes("#edf7ef") && !css.includes("#fff8e1"),
    "舊三方塊底色應已改為示意圖色碼",
  );
});

/* ---------- 9. 人員頁：全員清單與角色總覽（一人多列） ---------- */
check("9. 人員頁：全員清單與角色總覽，一人多列", () => {
  assert(peopleTab.includes("buildOrgRoleRows"), "人員頁應以組織角色列建立總覽");
  assert(peopleTab.includes("全員清單與角色總覽"), "人員頁應說明為全員清單與角色總覽");
  assert(peopleTab.includes("一人多列"), "一人兼多組／多角時應一人多列");
  assert(peopleTab.includes("openUserEdit"), "點姓名應可編輯人員資料");
  assert(peopleTab.includes("openUserCreate"), "人員頁應可新增人員");
  assert(peopleTab.includes("handleToggleStatus"), "人員頁應可停用／啟用");
});

/* ---------- 10. 文件管理篩選列搜尋按鈕 ---------- */
check("10. 文件管理：篩選列右上角搜尋按鈕去除，關鍵字欄旁的保留", () => {
  assert(
    !docsPage.includes('disabled={loading}>{loading ? "載入中…" : "搜尋"}'),
    "文件管理篩選列右上角不應再有搜尋按鈕",
  );
  assert(
    docsPage.includes("onSearch={() => void runSearch()}"),
    "關鍵字欄旁的搜尋按鈕應保留（onSearch → runSearch）",
  );
  assert(
    indicatorsPage.includes("onSearch={() => void loadList()}"),
    "指標管理關鍵字欄旁的搜尋按鈕應保留（onSearch → loadList）",
  );
});

console.log(`\nPASS ${pass} checks`);
