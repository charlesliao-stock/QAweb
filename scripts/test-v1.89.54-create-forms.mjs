/**
 * QI v1.89.54 D 件：建立流程統一（新增人員／單位／品管組／角色／職稱）
 * 靜態斷言測試（2026-12-09 定案，寫法照 test-v1.89.54-unified-add.mjs）：
 * 1. 五個建立表單儲存鈕文字一致：一律「儲存」，儲存中一律「儲存中…」；
 *    舊的「建立＋項目」／「儲存修改」／「建立中…」主按鈕文字不得殘留。
 * 2. 必填提示：必填欄位一致標示（label 有 *、aria-required、每表單有
 *    「* 為必填欄位」說明）；未填時錯誤區明確指出哪一欄未填（「請修正以下問題」
 *    摘要＋role="alert"，handler 錯誤訊息指名欄位），不靜默失敗。
 * 3. 儲存行為：按「儲存」才寫入（表單 onClick 接 handler）、寫入成功才關閉／
 *    收合、失敗留原地顯示錯誤（handler 成功分支關閉、catch 設錯誤不關閉）。
 * 4. 副標題說明建立哪一項；單位建立的所屬品管組單選維持現況；
 *    各 Excel 匯入（ImportBar／BatchImporter）保留、不動。
 * 5. 範圍：整合升版時版號改為 1.89.54；不動禁改檔（OrgStructureTab、
 *    UnitEditBlocks、useGroupsPanels、useGroupsMemberActions、GroupsPage.tsx、
 *    tests/test-baseline.json）；角色建立表單在 RolesTab 內嵌區塊，
 *    RoleEditDialog 只負責編輯。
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

const read = (rel) => readFileSync(resolve(ROOT, rel), "utf8");

// 五個建立表單檔＋角色建立區塊所在的 RolesTab。
const groupForm = read("src/features/groups/tabs/groups/GroupFormTab.tsx");
const unitForm = read("src/features/groups/tabs/units/UnitFormTab.tsx");
const userForm = read("src/features/groups/tabs/users/UserFormTab.tsx");
const titleForm = read("src/features/groups/tabs/titles/TitleFormTab.tsx");
const roleDialog = read("src/features/groups/tabs/roles/RoleEditDialog.tsx");
const rolesTab = read("src/features/groups/tabs/RolesTab.tsx");
const titlesTab = read("src/features/groups/tabs/TitlesTab.tsx");
const unitsTab = read("src/features/groups/tabs/UnitsTab.tsx");
// 寫入邏輯在 hooks（本件只讀不斷言改動，驗證成功關閉／失敗留原地語意）。
const orgActions = read("src/features/groups/hooks/useGroupsOrgActions.ts");
const userActions = read("src/features/groups/hooks/useGroupsUserActions.ts");
const memberActions = read("src/features/groups/hooks/useGroupsMemberActions.ts");
const versionTs = read("src/version.ts");

const formFiles = { groupForm, unitForm, userForm, titleForm, roleDialog, rolesTab };

check("1. 儲存鈕文字一致：六處主按鈕一律「儲存」，儲存中一律「儲存中…」", () => {
  for (const [name, text] of Object.entries(formFiles)) {
    has(text, '"儲存中…" : "儲存"', `${name} 主按鈕應為「儲存中…」／「儲存」`);
  }
});

check("2. 舊主按鈕文字不得殘留：建立＋項目／儲存修改／建立中…", () => {
  for (const text of Object.values(formFiles)) {
    lacks(text, "儲存修改", "舊編輯鈕文字「儲存修改」應已統一為「儲存」");
    lacks(text, '"建立中…"', "角色建立舊儲存中文字「建立中…」應已統一為「儲存中…」");
  }
  lacks(groupForm, ': "建立品管組"', "品管組舊建立鈕文字應移除");
  lacks(unitForm, ': "建立單位"', "單位舊建立鈕文字應移除");
  lacks(userForm, ': "建立人員"', "人員舊建立鈕文字應移除");
  lacks(titleForm, ': "建立職稱"', "職稱舊建立鈕文字應移除");
  lacks(rolesTab, ': "建立角色"', "角色舊建立鈕文字應移除");
});

check("3. 必填標示：label 有 *、aria-required、每表單有「* 為必填欄位」說明", () => {
  has(groupForm, "品管組名稱 *", "品管組名稱應標 *");
  has(unitForm, "單位代號 *", "單位代號應標 *");
  has(unitForm, "單位名稱 *", "單位名稱應標 *");
  has(userForm, "職編 *", "職編應標 *");
  has(userForm, "姓名 *", "姓名應標 *");
  has(titleForm, "職稱名稱 *", "職稱名稱應標 *");
  has(roleDialog, "角色名稱 *", "角色編輯名稱應標 *");
  has(rolesTab, "角色名稱 *", "角色建立名稱應標 *");
  for (const [name, text] of Object.entries(formFiles)) {
    has(text, 'aria-required="true"', `${name} 必填欄位應有 aria-required`);
    has(text, "* 為必填欄位", `${name} 應有「* 為必填欄位」說明`);
  }
});

check("4. 未填提示：錯誤摘要區＋role=alert，handler 錯誤訊息指名欄位", () => {
  for (const [name, text] of Object.entries(formFiles)) {
    has(text, "form-error-summary", `${name} 錯誤應為摘要區（form-error-summary）`);
    has(text, "請修正以下問題", `${name} 錯誤摘要應寫「請修正以下問題」`);
    has(text, 'role="alert"', `${name} 錯誤區應有 role="alert"`);
  }
  // 未填不靜默失敗：handler 在寫入前先驗證、錯誤訊息指名欄位。
  has(orgActions, 'setGroupError("請填寫品管組名稱")', "品管組未填應指名品管組名稱");
  has(orgActions, 'setUnitError("請填寫單位代號")', "單位未填應指名單位代號");
  has(orgActions, 'setUnitError("請填寫單位名稱")', "單位未填應指名單位名稱");
  has(orgActions, 'setTitleError("請填寫職稱名稱")', "職稱未填應指名職稱名稱");
  has(userActions, 'setUserError("請填寫職編")', "人員未填應指名職編");
  has(userActions, 'setUserError("請填寫姓名")', "人員未填應指名姓名");
  has(memberActions, 'setRoleCreateError("請輸入角色名稱")', "角色未填應指名角色名稱");
});

check("5. 儲存行為：按儲存才寫入（onClick 接 handler），成功才關閉／收合", () => {
  has(groupForm, "onClick={handleGroupSave}", "品管組表單儲存鈕應接 handleGroupSave");
  has(unitForm, "onClick={handleUnitSave}", "單位表單儲存鈕應接 handleUnitSave");
  has(userForm, "onClick={handleUserSave}", "人員表單儲存鈕應接 handleUserSave");
  has(titleForm, "onClick={handleTitleSave}", "職稱表單儲存鈕應接 handleTitleSave");
  has(roleDialog, "onClick={handleRoleRename}", "角色編輯儲存鈕應接 handleRoleRename");
  has(rolesTab, "onClick={handleRoleCreate}", "角色建立儲存鈕應接 handleRoleCreate");
  // 成功分支關閉／收合（handler 成功才設回 list／收合；失敗分支只設錯誤）。
  has(orgActions, "setGroupView({ kind: \"list\" })", "品管組儲存成功應回清單關閉");
  has(orgActions, "setUnitView({ kind: \"list\" })", "單位儲存成功應回清單關閉");
  has(orgActions, "setTitleView({ kind: \"list\" })", "職稱儲存成功應回清單關閉");
  has(userActions, "setUserView({ kind: \"list\" })", "人員儲存成功應回清單關閉");
  has(memberActions, "setRoleCreateOpen(false)", "角色建立成功應收合建立區");
  has(memberActions, "setEditingRoleId(\"\")", "角色編輯成功應關閉對話框");
  // 失敗留原地：catch 設錯誤、不關閉。
  has(orgActions, "setGroupError(`儲存失敗", "品管組儲存失敗應顯示錯誤（留原地）");
  has(orgActions, "setUnitError(`儲存失敗", "單位儲存失敗應顯示錯誤（留原地）");
  has(orgActions, "setTitleError(`儲存失敗", "職稱儲存失敗應顯示錯誤（留原地）");
  has(userActions, "setUserError(`儲存失敗", "人員儲存失敗應顯示錯誤（留原地）");
  has(memberActions, "setRoleCreateError(`新增失敗", "角色建立失敗應顯示錯誤（留原地）");
});

check("6. 副標題說明建立哪一項；人員暫存＋儲存模式保留", () => {
  has(groupForm, "建立新的品管組", "品管組副標題應說明建立品管組");
  has(unitForm, "建立新的單位", "單位副標題應說明建立單位");
  has(userForm, "建立新的人員", "人員副標題應說明建立人員");
  has(titleForm, "建立新的職稱", "職稱副標題應說明建立職稱");
  has(rolesTab, "建立新的角色", "角色副標題應說明建立角色");
  // 人員加入區仍是暫存、按儲存才生效（不改語意）。
  has(userForm, "按「儲存」才生效", "人員品管組與角色加入後應註明按「儲存」才生效");
  has(userForm, "* 為必填欄位。", "人員基本資料應有必填說明");
  // 角色編輯對話框無建立分支（建立在 RolesTab 內嵌區塊）。
  lacks(roleDialog, "建立新的角色", "RoleEditDialog 只負責編輯，不應有建立分支");
});

check("7. 單位所屬品管組單選維持現況；必填欄位與匯入不動", () => {
  has(unitForm, 'label="所屬品管組"', "單位所屬品管組單選應保留");
  // 建立入口按鈕文字不動（選擇要建立的項目步驟）。
  has(titlesTab, "新增職稱", "職稱建立入口按鈕應保留「新增職稱」");
  has(unitsTab, "新增單位", "單位建立入口按鈕應保留「新增單位」");
  has(rolesTab, "新增角色", "角色建立入口按鈕應保留「新增角色」");
  // Excel 匯入保留。
  has(rolesTab, "RoleImportBar", "角色匯入列應保留");
  has(titlesTab, "TitleImportBar", "職稱匯入列應保留");
  has(unitsTab, "BatchImporter", "單位匯入應保留");
});

check("8. 整合升版：v1.89.55；D 當下不動禁改檔", () => {
  has(versionTs, 'VERSION = "1.89.71"', "整合升版後應為 1.89.71");
  for (const rel of [
    "src/features/groups/tabs/OrgStructureTab.tsx",
    "src/features/groups/tabs/units/UnitEditBlocks.tsx",
    "src/features/groups/hooks/useGroupsPanels.tsx",
    "src/features/groups/hooks/useGroupsMemberActions.ts",
    "src/features/GroupsPage.tsx",
  ]) {
    lacks(read(rel), "v1.89.54 D 件", `${rel} 不應有 D 件改動標記`);
  }
});

console.log(`\npass: ${pass}`);
