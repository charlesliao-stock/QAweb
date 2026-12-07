/**
 * 品管組與人員頁找回斷言測試（v1.89.31，靜態接線，無需 emulator）：
 * v1.89.29 把品管組與人員改成 2 頁籤，刪了職稱／角色／單位清單入口與呈報鏈
 * 設定入口；本次依示意圖定案找回來（不刪三方塊、不動單位矩陣）：
 * 1. 人員頁籤全員清單欄位：職編／人名／職稱／單位／品管組／工作小組／角色／狀態／操作；
 *    一人多列（buildOrgRoleRows），職稱取自人員 title（職稱主檔名稱，不寫死）。
 * 2. 人員頁六向篩選：品管組、工作小組（隨品管組連動）、單位、角色、職稱、
 *    關鍵字（姓名／職編），附搜尋與清除篩選，計數隨篩選結果更新；
 *    篩選改動只改草稿，按搜尋才套用（沿用文件管理查詢後顯示的做法）。
 * 3. 組織架構幹部／工作小組表格補上「職稱」欄；新增／編輯人員視窗可同時
 *    指定角色與職稱（UserFormTab 既有，不重寫）。
 * 4. v1.89.43：三頁籤制拆除，「職稱・角色・單位」頁籤改為三個獨立頁
 *    （TitlesPage／RolesPage／UnitsPage，各掛 TitlesTab／RolesTab／UnitsTab）；
 *    v1.89.49：三獨立頁合併回殼內三頁籤；職稱、角色、單位三份基礎清單
 *    連同各自人數一併保留維護。
 * 5. 呈報鏈設定入口 v1.89.31 找回，v1.89.44 1 B 再拿掉：組織架構頁不再有
 *    「四、呈報鏈」區塊與各工作小組方塊內的編輯器；reportChain 資料欄位與
 *    審查流程讀取保留，rules 仍放行（不需改 rules）。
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

const people = readFileSync(
  resolve(ROOT, "src/features/groups/tabs/PeopleTab.tsx"),
  "utf8",
);
const orgTab = readFileSync(
  resolve(ROOT, "src/features/groups/tabs/OrgStructureTab.tsx"),
  "utf8",
);
const orgLib = readFileSync(
  resolve(ROOT, "src/lib/orgStructure.ts"),
  "utf8",
);
const page = readFileSync(
  resolve(ROOT, "src/features/GroupsPage.tsx"),
  "utf8",
);
const titlesTab = readFileSync(
  resolve(ROOT, "src/features/groups/tabs/TitlesTab.tsx"),
  "utf8",
);
const rolesTab = readFileSync(
  resolve(ROOT, "src/features/groups/tabs/RolesTab.tsx"),
  "utf8",
);
const unitsTab = readFileSync(
  resolve(ROOT, "src/features/groups/tabs/UnitsTab.tsx"),
  "utf8",
);
const panels = readFileSync(
  resolve(ROOT, "src/features/groups/hooks/useGroupsPanels.tsx"),
  "utf8",
);
const userForm = readFileSync(
  resolve(ROOT, "src/features/groups/tabs/users/UserFormTab.tsx"),
  "utf8",
);
const rules = readFileSync(resolve(ROOT, "firestore.rules"), "utf8");

/* ---------- 1. 人員清單欄位（一人多列＋職稱＋品管組） ---------- */
check("1. 人員清單欄位：職編／人名／職稱／單位／品管組／工作小組／角色", () => {
  for (const th of [
    "<th>職編</th>",
    "<th>人名</th>",
    "<th>職稱</th>",
    "<th>單位</th>",
    "<th>品管組</th>",
    "<th>工作小組</th>",
    "<th>角色</th>",
  ]) {
    assert(people.includes(th), `人員表應有 ${th}`);
  }
  assert(people.includes("buildOrgRoleRows"), "人員清單應由 buildOrgRoleRows 產生（一人多列）");
  assert(
    people.includes("<td>{row.title || \"—\"}</td>"),
    "人員表職稱欄應顯示 row.title",
  );
  assert(
    people.includes("<td>{row.groupName || \"—\"}</td>"),
    "人員表品管組欄應顯示 row.groupName",
  );
  assert(
    orgLib.includes("title: user.title ?? \"\""),
    "buildOrgRoleRows 應輸出 title（取自人員 title，不寫死）",
  );
  assert(
    orgLib.includes("  /** 職稱（取自人員 title，職稱主檔名稱；無則空字串）。 */"),
    "OrgRoleRow 應有 title 欄位說明",
  );
});

/* ---------- 2. 六向篩選（草稿＋搜尋套用＋計數） ---------- */
check("2. 人員頁六向篩選：品管組／工作小組／單位／角色／職稱／關鍵字", () => {
  for (const label of [
    'label="品管組"',
    'label="工作小組"',
    'label="單位"',
    'label="角色"',
    'label="職稱"',
    'label="人員關鍵字"',
  ]) {
    assert(people.includes(label), `篩選列應有「${label}」`);
  }
  assert(people.includes("<FilterPanel"), "篩選應採共用 FilterPanel");
  assert(people.includes("<FilterSearchField"), "關鍵字應採 FilterSearchField（附搜尋按鈕）");
  assert(people.includes("清除篩選"), "篩選列應有「清除篩選」");
  assert(
    people.includes("篩選結果共 ${visibleRows.length} 筆"),
    "計數應隨篩選結果更新",
  );
  assert(
    people.includes("onSearch={applySearch}"),
    "按搜尋才套用篩選（applySearch）",
  );
  assert(
    people.includes("setApplied(draft)"),
    "搜尋應把草稿寫入已套用篩選",
  );
  assert(
    people.includes('setDraft((prev) => ({ ...prev, keyword: value }))') ||
      people.includes("keyword: value"),
    "關鍵字改動應只改草稿",
  );
});

check("2b. 工作小組選項隨品管組連動", () => {
  assert(
    people.includes("workGroupsOf(workGroups, draft.groupId)"),
    "選了品管組時工作小組選項只列其小組",
  );
  assert(
    people.includes("workGroupId: \"\""),
    "切換品管組應清空工作小組草稿",
  );
  assert(
    people.includes('value="none">無角色</option>'),
    "角色篩選應有「無角色」選項",
  );
  assert(
    people.includes("orgRoleShortLabel(r.role)"),
    "角色篩選應以短名（召集人／組長／組員）比對",
  );
});

/* ---------- 3. 職稱欄（組織架構表＋人員視窗） ---------- */
check("3. 幹部／工作小組表格補上「職稱」欄", () => {
  assert(orgTab.includes("<th>職稱</th>"), "OrgRoleTable 表頭應有「職稱」欄");
  assert(
    orgTab.includes("<td>{row.title || \"—\"}</td>"),
    "OrgRoleTable 每列應顯示職稱",
  );
  assert(
    orgTab.includes('"staffId" | "name" | "unitCode" | "unitName" | "role" | "title"'),
    "OrgRoleTableRow 應含 title",
  );
});

check("3b. 新增／編輯人員視窗可同時指定角色與職稱", () => {
  assert(userForm.includes('title="職稱"'), "人員視窗應有職稱段（選層級再選職稱）");
  assert(userForm.includes('title="品管組與角色"'), "人員視窗應有品管組與角色段");
  assert(userForm.includes("userForm.titleId"), "人員視窗應以職稱主檔 titles 選職稱");
});

/* ---------- 4. 職稱／角色／單位三個頁籤（v1.89.49，合併回殼，拆自 BasicsTab） ---------- */
check("4. 職稱／角色／單位三個頁籤存在於殼內且各掛對應清單", () => {
  assert(
    page.includes('orgTab === "titles"'),
    "GroupsPage 應有職稱頁籤分支",
  );
  assert(
    page.includes('orgTab === "roles"'),
    "GroupsPage 應有角色頁籤分支",
  );
  assert(
    page.includes('orgTab === "units"'),
    "GroupsPage 應有單位頁籤分支",
  );
  assert(
    !existsSync(resolve(ROOT, "src/features/groups/tabs/BasicsTab.tsx")),
    "BasicsTab.tsx 應已刪除（拆為三頁籤）",
  );
  assert(
    !existsSync(resolve(ROOT, "src/features/TitlesPage.tsx")),
    "TitlesPage.tsx 應已刪除（合併為殼內頁籤）",
  );
  assert(
    !existsSync(resolve(ROOT, "src/features/RolesPage.tsx")),
    "RolesPage.tsx 應已刪除（合併為殼內頁籤）",
  );
  assert(
    !existsSync(resolve(ROOT, "src/features/UnitsPage.tsx")),
    "UnitsPage.tsx 應已刪除（合併為殼內頁籤）",
  );
  assert(
    existsSync(resolve(ROOT, "src/features/groups/tabs/TitlesTab.tsx")),
    "TitlesTab.tsx 應存在",
  );
  assert(
    existsSync(resolve(ROOT, "src/features/groups/tabs/RolesTab.tsx")),
    "RolesTab.tsx 應存在",
  );
  assert(
    existsSync(resolve(ROOT, "src/features/groups/tabs/UnitsTab.tsx")),
    "UnitsTab.tsx 應存在",
  );
  assert(
    existsSync(resolve(ROOT, "src/features/groups/tabs/titles/TitleFormTab.tsx")),
    "TitleFormTab.tsx 應已恢復",
  );
  assert(page.includes("<TitleFormTab ctx={ctx} />"), "GroupsPage 應掛載職稱表單");
  assert(page.includes("<RoleEditDialog ctx={ctx} />"), "GroupsPage 應掛載角色編輯對話框");
});

check("4b. 職稱清單：層級分組表＋人數＋新增／匯入（v1.89.44 16 B：左側層級導覽卡）", () => {
  assert(titlesTab.includes("職稱清單"), "基礎清單應有職稱清單區（層級名｜職稱清單）");
  assert(titlesTab.includes("renderTitleTable"), "職稱應沿用既有層級分組表");
  assert(titlesTab.includes("titleSections"), "職稱應按層級分組");
  assert(panels.includes("userCount"), "職稱清單應含人數（renderTitleTable）");
  assert(panels.includes("{entry.count} 個{kindLabel}"), "層級導覽卡應顯示各層級人數");
  assert(titlesTab.includes("新增職稱"), "職稱區應有新增入口");
  assert(titlesTab.includes("<TitleImportBar ctx={ctx} />"), "職稱區應有批次匯入");
});

check("4c. 角色清單：層級分組表＋人數（含審查員）＋新增／匯入（v1.89.44 16 B：左側層級導覽卡）", () => {
  assert(rolesTab.includes("角色清單"), "基礎清單應有角色清單區（層級名｜角色清單）");
  assert(rolesTab.includes("renderRoleTable"), "角色應沿用既有層級分組表");
  assert(rolesTab.includes("roleSections"), "角色應按層級分組");
  assert(panels.includes("memberCount"), "角色清單應含成員數（renderRoleTable）");
  assert(panels.includes("{entry.count} 個{kindLabel}"), "層級導覽卡應顯示各層級人數");
  assert(rolesTab.includes("新增角色"), "角色區應有新增入口");
  assert(rolesTab.includes("<RoleImportBar ctx={ctx} />"), "角色區應有批次匯入");
  assert(rolesTab.includes("handleRoleCreate"), "角色新增應沿用既有 handleRoleCreate");
});

check("4d. 單位清單：名稱／代碼／所屬品管組／人數＋增刪改", () => {
  assert(unitsTab.includes('title="單位"'), "基礎清單應有單位區");
  assert(unitsTab.includes("<th>單位名稱</th>"), "單位表應有單位名稱欄");
  assert(unitsTab.includes("<th>單位代碼</th>"), "單位表應有單位代碼欄");
  assert(unitsTab.includes("<th>所屬品管組</th>"), "單位表應有所屬品管組欄");
  assert(unitsTab.includes("<th>人數</th>"), "單位表應有人數欄");
  assert(unitsTab.includes("新增單位"), "單位區應有新增入口");
  assert(unitsTab.includes("匯入單位"), "單位區應有批次匯入");
  assert(unitsTab.includes("openUnitEdit(row.code)"), "單位應可編輯");
  assert(unitsTab.includes("handleUnitDelete(row.code)"), "單位應可刪除");
  assert(unitsTab.includes('kind: "unit"'), "單位應可進成員管理獨立頁");
});

/* ---------- 5. 呈報鏈已拿掉（v1.89.44 1 B） ---------- */
check("5. 呈報鏈 UI 已自品管組頁拿掉（資料欄位與審查流程讀取保留）", () => {
  // 檔案頭註解會說明移除事由，故只掃描元件本體（OrgStructureTab 起）。
  const orgTabBody = orgTab.slice(orgTab.indexOf("export function OrgStructureTab"));
  assert(!orgTabBody.includes("四、呈報鏈"), "組織架構頁不應再有「四、呈報鏈」區塊");
  assert(!orgTab.includes("ReportChainEditor"), "呈報鏈編輯器應已移除");
  assert(!orgTab.includes("handleSaveReportChain"), "呈報鏈儲存處理應已移除");
  assert(
    !orgTab.includes("targetLabel={`工作小組「${wg.name}」`}"),
    "各工作小組方塊內不應再有呈報鏈設定",
  );
  assert(
    !orgTab.includes("resolveReportChain(group, workGroup)"),
    "生效鏈推導不應再出現在品管組頁",
  );
  assert(
    orgLib.includes("resolveReportChain"),
    "orgStructure 應保留 resolveReportChain（審查流程仍讀呈報鏈）",
  );
});

check("5b. 呈報鏈寫入 rules 已放行，不需新增欄位或改 rules", () => {
  assert(
    rules.includes("onlyKeysChanged(['reportChain'"),
    "rules 應允許召集人改自己組呈報鏈",
  );
  assert(
    orgLib.includes("reportChain?: string[]"),
    "reportChain 為既有欄位（model 已有），本次不新增欄位",
  );
});

console.log(`\nPASS ${pass} checks`);
