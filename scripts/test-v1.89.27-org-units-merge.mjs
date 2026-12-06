/**
 * 品管組與人員組織架構改版斷言測試（2026-12-06，靜態接線，無需 emulator）：
 * 1. 單位管理併入組織架構「三、所屬單位」：不再有獨立「單位」頁籤／入口，
 *    也不做舊資料遷移建議；舊單位資料保留（只改 groupId，不刪主檔）。
 * 2. 左側品管組清單：名稱下顯示「工作小組N個，成員N人」。
 * 3. 右側組織架構說明文字刪除。
 * 4. 一、幹部（淡藍）：角色表比照角色設定 UI，欄位角色、單位、職編、人名；
 *    新增時指定角色（召集人／副召集人／執行幹事），召集人一位、取代須提示。
 * 5. 二、工作小組（淡綠）：一個工作小組一個方塊，同樣欄位與編輯方式；
 *    新增時指定角色（組長／組員）。
 * 6. 三、所屬單位（淡黃）：矩陣式、每格寬 200px，不列人數；單位來源為單位主檔
 *    選取或匯入後選取；可新增單位、移出所選。
 * 7. 三方塊淡色區分（淡藍／淡綠／淡黃）。
 * 8. 文件管理篩選列右上角的搜尋按鈕去除，只留關鍵字欄旁的搜尋按鈕。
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
const groupsPage = readFileSync(
  resolve(ROOT, "src/features/GroupsPage.tsx"),
  "utf8",
);
const tabSwitch = readFileSync(
  resolve(ROOT, "src/features/groups/tabs/GroupsTabSwitch.tsx"),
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

/* ---------- 1. 無獨立單位頁籤／入口 ---------- */
check("1. 無獨立「單位」頁籤：GroupsPage 與 Tab 型別皆無 units", () => {
  assert(!groupsPage.includes('tab === "units"'), "GroupsPage 不應再有單位頁籤分支");
  assert(!groupsPage.includes("單位<span>"), "GroupsPage 不應再有單位頁籤按鈕");
  assert(!types.includes('"units"'), "Tab 型別不應再含 units");
  assert(!tabSwitch.includes('tab === "units"'), "GroupsTabSwitch 不應再有單位分頁");
  assert(!tabSwitch.includes("單位管理"), "品管組清單不應再有「單位管理」入口");
  assert(!types.includes('kind: "role" | "title" | "group"'), "OrgMemberTarget 不應再有 group 入口");
  assert(!app.includes("group-units"), "App 不應再有 group-units 獨立頁");
  assert(!tab.includes("suggestOrgMigration"), "組織架構頁不應再顯示遷移建議");
  assert(!tab.includes("舊資料遷移建議 — "), "組織架構頁不應再有遷移建議區塊");
  assert(!tab.includes("handleConfirmMigration"), "組織架構頁不應再有遷移確認處理");
});
check("1b. 單位表單改由組織架構頁開啟（不再只限單位頁籤）", () => {
  assert(unitForm.includes('unitView.kind !== "list"'), "UnitFormTab 應以 unitView 判斷顯示");
  assert(!unitForm.includes('tab === "units"'), "UnitFormTab 不應再限單位頁籤才顯示");
  assert(tab.includes("handleCreateUnitForGroup"), "組織架構頁須有新增單位（預設歸屬目前品管組）");
  assert(tab.includes("openUnitEdit"), "單位矩陣須能開單位編輯");
});

/* ---------- 2. 左側計數 ---------- */
check("2. 左側品管組清單顯示「工作小組N個，成員N人」", () => {
  assert(
    tab.includes("工作小組{counts.workGroups}個，成員{counts.members}人"),
    "左側每組說明應為「工作小組N個，成員N人」",
  );
  assert(
    !tab.includes("{counts.members} 人 · {counts.workGroups} 小組"),
    "舊格式「N 人 · N 小組」應已移除",
  );
});

/* ---------- 3. 組織架構說明文字刪除 ---------- */
check("3. 右側組織架構說明文字已刪除", () => {
  assert(!tab.includes("底層沿用人員 memberships"), "組織架構說明文字應已刪除");
  assert(!tab.includes("派案連動"), "派案連動說明段落應已刪除");
});

/* ---------- 4. 幹部方塊 ---------- */
check("4. 一、幹部：角色表欄位與新增指定角色", () => {
  assert(tab.includes("org-block-officers"), "幹部方塊須套淡藍 class");
  assert(tab.includes("一、幹部"), "幹部方塊標題應為「一、幹部」");
  assert(tab.includes("OFFICER_ROLE_OPTIONS"), "幹部新增須用角色選項");
  assert(
    tab.includes('value: ORG_ROLE_CONVENER, label: "召集人"') &&
      tab.includes('value: ORG_ROLE_VICE_CONVENER, label: "副召集人"') &&
      tab.includes('value: ORG_ROLE_OFFICER, label: "執行幹事"'),
    "幹部角色選項須為召集人／副召集人／執行幹事",
  );
  assert(tab.includes("<th>角色</th>"), "角色表須有「角色」欄");
  assert(tab.includes("<th>單位</th>"), "角色表須有「單位」欄");
  assert(tab.includes("<th>職編</th>"), "角色表須有「職編」欄");
  assert(tab.includes("<th>人名</th>"), "角色表須有「人名」欄");
  assert(tab.includes("handleChangeOrgRole"), "角色表須支援逐筆改角色");
  assert(tab.includes("handleBatchRemoveOrgRoles"), "角色表須支援勾選批次移除");
  assert(tab.includes("checkConvenerReplacement"), "召集人取代須經提示確認");
});
check("4b. 角色短名對照（召集人／副召集人／執行幹事／組長／組員）", () => {
  assert(orgLib.includes("export function orgRoleShortLabel"), "須有 orgRoleShortLabel");
  assert(
    orgLib.includes('case ORG_ROLE_CONVENER:\n      return "召集人"') &&
      orgLib.includes('case ORG_ROLE_REVIEWER:\n      return "組員"'),
    "短名對照須含召集人與組員",
  );
});

/* ---------- 5. 工作小組方塊 ---------- */
check("5. 二、工作小組：一個小組一個方塊，同欄位與編輯方式", () => {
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
});

/* ---------- 6. 所屬單位矩陣 ---------- */
check("6. 三、所屬單位：矩陣 200px、不列人數、主檔選取或匯入後選取", () => {
  assert(tab.includes("org-block-units"), "所屬單位方塊須套淡黃 class");
  assert(tab.includes("三、所屬單位"), "所屬單位方塊標題應為「三、所屬單位」");
  assert(tab.includes("org-unit-matrix"), "所屬單位須採矩陣呈現");
  assert(
    css.includes("grid-template-columns: repeat(auto-fill, 200px)"),
    "矩陣每格寬度須為 200px",
  );
  assert(!tab.includes("memberCount"), "所屬單位不應列出人數");
  assert(tab.includes("handleGroupUnitsAdd"), "須能由單位主檔勾選加入");
  assert(tab.includes("handleGroupUnitsRemove"), "須能移出所選單位");
  assert(tab.includes("BatchImporter"), "須能匯入單位後再選取");
  assert(tab.includes("UNIT_SAMPLE") && tab.includes("UNIT_HEADER"), "單位匯入須用單位範本欄位");
  assert(tab.includes("新增單位"), "須能新增單位");
});

/* ---------- 7. 三方塊淡色區分 ---------- */
check("7. 三方塊淡色區分（淡藍／淡綠／淡黃）", () => {
  assert(css.includes(".org-block-officers"), "CSS 須有幹部淡藍 class");
  assert(css.includes(".org-block-workgroups"), "CSS 須有工作小組淡綠 class");
  assert(css.includes(".org-block-units"), "CSS 須有所屬單位淡黃 class");
  assert(
    css.includes("#eef4ff") && css.includes("#edf7ef") && css.includes("#fff8e1"),
    "三方塊底色須為淡藍／淡綠／淡黃三色",
  );
});

/* ---------- 8. 文件管理篩選列搜尋按鈕 ---------- */
check("8. 文件管理：篩選列右上角搜尋按鈕去除，關鍵字欄旁的保留", () => {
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
