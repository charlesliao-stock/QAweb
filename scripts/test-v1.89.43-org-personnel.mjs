/**
 * 組織與人員管理新需求測試（v1.89.43，2026-12-07 定案 Q1–Q9＋使用者重提版單位需求）：
 * - 五頁順序品管組、單位、人員、角色、職稱；段落標題「組織與人員管理」。
 * - 單位列表：名稱／代碼／所屬品管組（全部列出）／單位護理長／人數／操作[編輯/刪除]。
 * - 單位編輯獨立頁（三方塊直向排列，版式比照品管組）：幹部／工作小組／人員；
 *   幹部／小組清單欄位為角色、人名、職稱、職編、操作[編輯/刪除]（無單位欄）；
 *   人員清單為職編、姓名、職稱（與人員頁同一份資料連動）。
 * - 單位小組與品管組小組分屬兩套（groups＋unitCode 標記，loader 三路分流）。
 * - 停用者不可被選取（Q6）；人員刪除須輸入「刪除」二字確認，不可刪除自己（Q7 B）。
 * - 品管組頁幹部下拉讀 roles 集合（Q5）；單位矩陣已包含在上、未包含在下。
 * - 人員批次匯入入口恢復（拆頁遺漏）。
 *
 * 做法：esbuild 打包真正的 src/lib/orgStructure（純函式）測推導；
 * 其餘為靜態接線斷言（無需 emulator）。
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
const has = (text, sub, msg) => assert(text.includes(sub), msg ?? `缺少：${sub}`);
const lacks = (text, sub, msg) => assert(!text.includes(sub), msg ?? `不應出現：${sub}`);
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const esbuildPackage = readdirSync(resolve(ROOT, "node_modules/.pnpm")).find(
  (entry) => entry.startsWith("esbuild@"),
);
if (!esbuildPackage) throw new Error("pnpm esbuild package not found");
const { build } = await import(
  pathToFileURL(
    resolve(ROOT, "node_modules/.pnpm", esbuildPackage, "node_modules/esbuild/lib/main.js"),
  ).href,
);
writeFileSync(
  "/tmp/org-personnel-test.ts",
  `export { unitHeadNurseNames, isUnitWorkGroup, unitWorkGroupsOf, isWorkGroup, workGroupsOf, membersWithRole } from "${ROOT}/src/lib/orgStructure";\n`,
);
await build({
  entryPoints: ["/tmp/org-personnel-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/org-personnel-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/org-personnel-test.cjs")("/tmp/org-personnel-test.cjs");

const app = readFileSync(resolve(ROOT, "src/app/App.tsx"), "utf8");
const groupsPage = readFileSync(resolve(ROOT, "src/features/GroupsPage.tsx"), "utf8");
const pageIds = readFileSync(resolve(ROOT, "src/types.ts"), "utf8");
const perms = readFileSync(resolve(ROOT, "src/lib/permissions.ts"), "utf8");
const ui = readFileSync(resolve(ROOT, "src/components/ui.tsx"), "utf8");
const orgTab = readFileSync(resolve(ROOT, "src/features/groups/tabs/OrgStructureTab.tsx"), "utf8");
const unitsTab = readFileSync(resolve(ROOT, "src/features/groups/tabs/UnitsTab.tsx"), "utf8");
const peopleTab = readFileSync(resolve(ROOT, "src/features/groups/tabs/PeopleTab.tsx"), "utf8");
const unitEditPage = readFileSync(resolve(ROOT, "src/features/groups/tabs/units/UnitEditPage.tsx"), "utf8");
const unitEditBlocks = readFileSync(resolve(ROOT, "src/features/groups/tabs/units/UnitEditBlocks.tsx"), "utf8");
const unitFormTab = readFileSync(resolve(ROOT, "src/features/groups/tabs/units/UnitFormTab.tsx"), "utf8");
const loaders = readFileSync(resolve(ROOT, "src/features/groups/hooks/useGroupsLoaders.ts"), "utf8");
const userActions = readFileSync(resolve(ROOT, "src/features/groups/hooks/useGroupsUserActions.ts"), "utf8");
const scheduleData = readFileSync(resolve(ROOT, "src/features/schedule/hooks/useScheduleData.ts"), "utf8");
const myReview = readFileSync(resolve(ROOT, "src/features/MyReviewPage.tsx"), "utf8");
const pageUiState = readFileSync(resolve(ROOT, "src/features/groups/model/pageUiState.ts"), "utf8");

/* ---------- 1. 單一入口＋頁內五頁籤（v1.89.49 合併；順序品管組、單位、人員、角色、職稱） ---------- */
check("1. 側邊欄單一入口「組織與人員管理」，頁內五頁籤順序品管組、單位、人員、角色、職稱", () => {
  has(app, '{ id: "groups", label: "組織與人員管理"', "側邊欄應為單一入口「組織與人員管理」");
  lacks(app, '{ section: "組織與人員管理" }', "「組織與人員管理」不應再是段落標題");
  const order = ["groups", "units", "people", "roles", "titles"].map((id) =>
    groupsPage.indexOf(`["${id}",`),
  );
  for (let i = 1; i < order.length; i++) {
    assert(order[i] > order[i - 1], "頁籤順序應為品管組、單位、人員、角色、職稱");
  }
  lacks(app, '{ section: "品管組與人員" }', "舊段落標題「品管組與人員」不應再出現");
  has(ui, 'groups: {\n      title: "品管組設定"', "品管組頁首維持「品管組設定」（PAGE_COPY groups）");
});

/* ---------- 2. 單位護理長推導（Q3 A：多位／零位／職稱覆核） ---------- */
check("2a. 單位護理長：多位全列（依職編排序）、零位空陣列（畫面顯示「—」）", () => {
  const users = [
    { staffId: "930462", name: "廖O凱", unitCode: "9B", title: "護理長/副護理長" },
    { staffId: "1090270", name: "曾O文", unitCode: "9B", title: "護理長" },
    { staffId: "0930462", name: "陳O明", unitCode: "9B", title: "護理師" },
    { staffId: "1234567", name: "林O華", unitCode: "9C", title: "護理長" },
  ];
  assert(
    eq(lib.unitHeadNurseNames(users, [], "9B"), ["曾O文", "廖O凱"]),
    "9B 應列兩位護理長（依職編 1090270＜930462 排序），護理師不列",
  );
  assert(eq(lib.unitHeadNurseNames(users, [], "9C"), ["林O華"]), "9C 應列一位");
  assert(eq(lib.unitHeadNurseNames(users, [], "9D"), []), "無護理長的單位應回空陣列");
});
check("2b. 單位護理長：titleId 有值時以職稱主檔名稱覆核", () => {
  const users = [
    { staffId: "111", name: "甲", unitCode: "9B", title: "護理師", titleId: "t1" },
    { staffId: "222", name: "乙", unitCode: "9B", title: "護理長", titleId: "t2" },
  ];
  const titles = [
    { id: "t1", name: "護理長/副護理長" },
    { id: "t2", name: "護理師" },
  ];
  assert(
    eq(lib.unitHeadNurseNames(users, titles, "9B"), ["甲"]),
    "titleId 覆核：甲的職稱主檔為護理長應列入，乙的職稱主檔為護理師不列入",
  );
});
check("2c. 單位頁清單有「單位護理長」欄，零位顯示「—」", () => {
  has(unitsTab, "<th>單位護理長</th>", "單位清單應有「單位護理長」欄");
  has(unitsTab, "unitHeadNurseNames", "應使用 unitHeadNurseNames 推導");
  has(unitsTab, 'join("、")', "多位護理長以「、」分隔");
  has(unitsTab, '"—"', "零位顯示「—」");
});

/* ---------- 3. 所屬品管組全部列出（Q8 A） ---------- */
check("3. 單位「所屬品管組」全部列出（groupNames）", () => {
  has(unitsTab, "<th>所屬品管組</th>", "單位清單應有「所屬品管組」欄");
  has(unitsTab, 'row.groupNames.join("、")', "所屬品管組應全部以「、」列出");
  has(loaders, "groupNames", "loader 應建 groupNames（原只取第一組）");
});

/* ---------- 4. 單位列表欄位（使用者重提版） ---------- */
check("4. 單位列表欄位：名稱／代碼／所屬品管組／單位護理長／人數／操作[編輯/刪除]（v1.89.44 14 B 拿掉類別欄）", () => {
  for (const th of ["<th>單位名稱</th>", "<th>單位代碼</th>", "<th>所屬品管組</th>", "<th>單位護理長</th>", "<th>人數</th>"]) {
    has(unitsTab, th, `單位清單缺少 ${th}`);
  }
  // v1.89.44 14 B：類別欄／分組／篩選自單位清單移除（類別資料欄位與表單／匯入保留）。
  lacks(unitsTab, "<th>類別</th>", "單位清單不應再有「類別」欄（v1.89.44 14 B）");
  has(unitsTab, "編輯", "操作應有「編輯」");
  has(unitsTab, "刪除", "操作應有「刪除」");
  lacks(unitsTab, "成員管理", "單位列操作不應再有「成員管理」（人員管理已在單位編輯頁三、人員方塊）");
});

/* ---------- 5. 單位小組與品管組小組分離（Q4 B） ---------- */
check("5a. 單位工作小組與品管組工作小組分離（純函式）", () => {
  const groups = [
    { id: "g1", name: "標準組", parentGroupId: "" },
    { id: "w1", name: "衛教教材組", parentGroupId: "g1" },
    { id: "u1", name: "9B 第一小組", parentGroupId: "", unitCode: "9B" },
  ];
  assert(!lib.isWorkGroup(groups[2]), "帶 unitCode 的小組不是品管組工作小組");
  assert(lib.isUnitWorkGroup(groups[2]), "帶 unitCode 的小組是單位工作小組");
  assert(!lib.isUnitWorkGroup(groups[1]), "品管組工作小組不是單位工作小組");
  assert(eq(lib.workGroupsOf(groups, "g1").map((g) => g.id), ["w1"]), "品管組小組清單不應含單位小組");
  assert(eq(lib.unitWorkGroupsOf(groups, "9B").map((g) => g.id), ["u1"]), "單位小組清單不應含品管組小組");
});
check("5b. loader 三路分流：單位小組（unitCode）與品管組小組互不混入", () => {
  has(loaders, "unitCode", "loader 應讀取 groups 文件的 unitCode");
  has(loaders, "setUnitWorkGroups", "loader 應分流出單位工作小組（setUnitWorkGroups）");
  has(loaders, 'parentGroupId', "loader 仍以 parentGroupId 區分品管組／工作小組");
});

/* ---------- 6. 單位編輯獨立頁（另一個頁面，非彈窗；三方塊直向排列） ---------- */
check("6a. 單位編輯為獨立頁（PageId／權限／頁首／App 導覽／回單位頁籤）", () => {
  has(pageIds, '"unit-edit"', "PageId 應有 unit-edit");
  has(perms, '"unit-edit": "page.groups"', "unit-edit 應共用 page.groups 權限，不新增權限鍵");
  has(ui, '"unit-edit": {\n      title: "編輯單位"', "PAGE_COPY 應有 unit-edit 頁首");
  has(app, "unitEditCode", "App 應有 unitEditCode state");
  has(app, "openUnitEditPage", "App 應有 openUnitEditPage");
  has(app, "closeUnitEditPage", "App 應有 closeUnitEditPage");
  has(app, 'page === "unit-edit"', "App 應渲染 unit-edit 分支");
  has(app, "onOpenUnitEditPage", "App 應把 onOpenUnitEditPage 傳進組織殼");
  has(groupsPage, "UnitEditPage", "GroupsPage 應在 unitEditCode 時渲染 UnitEditPage");
});
check("6b. 單位編輯頁返回按 2026-12-07 返回規則回單位頁籤（navPage 與 closeUnitEditPage 一致）", () => {
  const closeBlock = app.slice(app.indexOf("const closeUnitEditPage"));
  has(closeBlock, 'setPage("groups")', "closeUnitEditPage 應回殼 groups");
  has(closeBlock, 'setOrgTab({ tab: "units", nonce: 0 })', "closeUnitEditPage 應回單位頁籤");
  has(unitEditPage, "返回單位管理", "單位編輯頁返回鈕文字應為「返回單位管理」");
  has(app, 'page === "unit-edit"', "navPage 應把 unit-edit 標示為組織殼（側邊欄使用中）");
});
check("6c. 單位編輯頁含基本資料＋幹部／工作小組／人員三方塊直向排列", () => {
  has(unitEditPage, "基本資料", "單位編輯頁應有基本資料區塊");
  has(unitEditPage, "UnitEditBlocks", "單位編輯頁應掛 UnitEditBlocks 三方塊");
  has(unitEditBlocks, "一、幹部", "三方塊應有一、幹部");
  has(unitEditBlocks, "二、工作小組", "三方塊應有二、工作小組");
  has(unitEditBlocks, "三、人員", "三方塊應有三、人員");
  lacks(unitFormTab, "UnitEditBlocks", "新增單位 Modal 不應含三方塊（編輯才進獨立頁）");
  has(unitFormTab, 'unitView.kind === "create"', "UnitFormTab 僅新增用 Modal");
});
check("6d. 幹部／小組清單欄位：角色、人名、職稱、職編、操作（無單位欄、無選取欄）", () => {
  has(unitEditBlocks, "function UnitRoleTable", "單位內角色表應為專用 UnitRoleTable（欄位與品管組頁不同）");
  const tableBlock = unitEditBlocks.slice(
    unitEditBlocks.indexOf("function UnitRoleTable"),
    unitEditBlocks.indexOf("export function UnitEditBlocks"),
  );
  for (const th of ["<th>角色</th>", "<th>人名</th>", "<th>職稱</th>", "<th>職編</th>", "<th>操作</th>"]) {
    has(tableBlock, th, `UnitRoleTable 缺少 ${th}`);
  }
  lacks(tableBlock, "<th>單位</th>", "UnitRoleTable 不應有「單位」欄（已在該單位內）");
  lacks(tableBlock, "選取", "UnitRoleTable 不應有選取／批次刪除（逐筆編輯／刪除）");
  has(unitEditBlocks, "刪除小組", "工作小組應可刪除小組");
  has(unitEditBlocks, "尚有成員（組長／組員），無法刪除", "刪除小組應有「尚有成員無法刪除」攔截");
});
check("6e. 人員清單欄位：職編、姓名、職稱（與人員頁同一份資料連動）", () => {
  has(unitEditBlocks, "<th>職編</th>", "人員清單應以「職編」為欄名");
  has(unitEditBlocks, "<th>姓名</th>", "人員清單應有「姓名」欄");
  has(unitEditBlocks, "<th>職稱</th>", "人員清單應有「職稱」欄");
  lacks(unitEditBlocks, "<th>識別證編號</th>", "人員清單欄頭不應再有「識別證編號」（已統一為「職編」）");
  has(unitEditBlocks, "saveUserMemberships", "人員異動應沿用同一 users 寫入路徑（同一份人員資料）");
});

/* ---------- 7. 品管組頁幹部下拉讀 roles 集合（Q5） ---------- */
check("7. 品管組頁幹部／小組下拉改讀 roles 集合，不再寫死角色名單", () => {
  lacks(orgTab, "const OFFICER_ROLE_OPTIONS =", "寫死的幹部角色選項宣告應移除（僅留 roles 為空時的 FALLBACK 退回）");
  lacks(orgTab, "const WORKGROUP_ROLE_OPTIONS =", "寫死的小組角色選項宣告應移除（僅留 roles 為空時的 FALLBACK 退回）");
  has(orgTab, "officerRoleOptions(roleOptions)", "幹部下拉應由 roleOptions 衍生");
  has(orgTab, "workgroupRoleOptions(roleOptions)", "小組下拉應由 roleOptions 衍生");
  has(orgTab, "刪除選取", "品管組頁角色表保留批次刪除選取（與單位頁逐筆刪除不同）");
});

/* ---------- 8. 單位矩陣已包含在上、未包含在下 ---------- */
check("8. 品管組頁單位矩陣：已包含在上、未包含在下", () => {
  has(orgTab, "visibleUnits", "應有 visibleUnits 排序");
  const block = orgTab.slice(orgTab.indexOf("visibleUnits"));
  has(block, "memberCodes", "已包含判定應依 memberCodes");
});

/* ---------- 9. 停用者不可被選取（Q6） ---------- */
check("9a. membersWithRole 過濾停用者（純函式）", () => {
  const users = [
    { staffId: "a", status: "在職", memberships: [{ groupId: "g1", roles: ["品管組組長"] }] },
    { staffId: "b", status: "停用", memberships: [{ groupId: "g1", roles: ["品管組組長"] }] },
    { staffId: "c", memberships: [{ groupId: "g1", roles: ["品管組組長"] }] },
  ];
  assert(
    eq(lib.membersWithRole(users, "g1", "品管組組長").map((u) => u.staffId), ["a", "c"]),
    "停用者應被過濾，status 缺值視為在職",
  );
});
check("9b. 停用攔截點：挑選器／指派／編輯／排程審查員／分派", () => {
  has(orgTab, 'u.status !== "停用"', "PersonPicker 應過濾停用者");
  has(orgTab, "已停用，無法再指派角色", "handleAddRole／handleChangeOrgRole 應擋停用者");
  has(userActions, "該人員已停用，無法再加入群組與角色", "人員編輯 membership 加入／更新應擋停用者");
  has(scheduleData, '(person.data().status ?? "在職") !== "停用"', "排程審查員候選應排除停用者");
  has(myReview, 'status: typeof data.status === "string" ? data.status : "在職"', "MyReviewPage users 映射應帶 status（membersWithRole 過濾用）");
  has(unitEditBlocks, 'target.status === "停用"', "單位編輯三方塊指派應擋停用者");
});

/* ---------- 10. 人員刪除打字確認（Q7 B） ---------- */
check("10. 人員刪除：打字「刪除」確認＋不可刪自己＋清 reviewers 殘留", () => {
  has(peopleTab, 'deleteInput.trim() !== "刪除"', "刪除確認鈕應在輸入「刪除」前 disable");
  has(peopleTab, "handleUserDelete", "人員頁應掛 handleUserDelete");
  has(userActions, "handleUserDelete", "應有 handleUserDelete");
  has(userActions, "不能刪除自己的帳號", "不可刪除自己（比照停用禁止停用自己）");
  has(userActions, 'query(collection(db, "reviewReviewers"), where("personId", "==", row.staffId))', "應清除 reviewReviewers 殘留");
  has(userActions, 'batch.delete(doc(db, "users", row.staffId))', "應刪 users 文件（memberships 存於文件內，連帶消失）");
  lacks(userActions, "deleteUser(", "不應直接刪 Firebase Auth 帳號（每小時對帳流程處理）");
});

/* ---------- 11. 人員頁：狀態篩選＋批次匯入入口恢復 ---------- */
check("11. 人員頁狀態篩選＋批次匯入入口", () => {
  has(peopleTab, 'label="狀態"', "人員篩選器應有「狀態」");
  has(peopleTab, "<UserImportBar ctx={ctx} />", "人員頁應掛載 UserImportBar（拆頁遺漏補回）");
  has(pageUiState, 'status: ""', "PeopleFilter 應有 status（預設全部狀態）");
});

console.log(`\n${pass} checks passed`);
