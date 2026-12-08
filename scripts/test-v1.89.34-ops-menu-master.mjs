/**
 * 操作選單＋文件主畫面邊界＋職稱・角色・單位左右版（v1.89.34，靜態接線，無需 emulator）：
 * 1. 文件／指標操作選單四項改標籤：編輯基本資料／提出審閱／發起修訂／發起廢止（廢止 danger）。
 * 2. 文件頁補 reviewGuard（比照指標頁）：審查中案件存在時審閱／修訂／廢止入口停用並顯示
 *    「請先到「審核作業」追蹤」；編輯基本資料不經守衛、直接改。
 * 3. 操作選單不透明：純白底＋深陰影（示意圖 #actionMenu）；文件清單面板右緣內收 34px，≤760px 歸 0。
 * 4. v1.89.43：職稱・角色・單位左右版拆除，改為三個獨立頁
 *    （TitlesTab／RolesTab／UnitsTab，各掛於 TitlesPage／RolesPage／UnitsPage）；
 *    v1.89.49：三獨立頁合併回殼內三頁籤；
 *    左邊三方塊切換（masterCat）移除，各頁直接顯示對應清單（重用現行渲染／表單）。
 * 5. 刪除：職稱／角色刪除有成員擋下（R4 A）；單位刪除 v1.89.44 起有人時擋下
 *    （10 B，推翻舊「不擋刪＋刪後人員單位變空白」）；合併歷史來源防呆保留。
 * 6. 單位類別：units 加 category 欄位（表單／載入／儲存／匯入／rules 註解皆含）；
 *    v1.89.44 14 B 起單位清單不再呈現類別欄／分組／篩選，改關鍵字＋品管組篩選。
 * 7. 單位↔人員互連：單位成員頁含職編／人名／職稱三欄；人員清單單位欄可點進單位成員頁；
 *    人員清單列同時顯示職稱與單位。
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

const docs = readFileSync(resolve(ROOT, "src/features/DocumentsPage.tsx"), "utf8");
const inds = readFileSync(resolve(ROOT, "src/features/IndicatorOverviewPage.tsx"), "utf8");
const ui = readFileSync(resolve(ROOT, "src/components/ui.tsx"), "utf8");
const css = readFileSync(resolve(ROOT, "src/styles/shared-components.css"), "utf8");
const unitsTab = readFileSync(resolve(ROOT, "src/features/groups/tabs/UnitsTab.tsx"), "utf8");
const titlesTab = readFileSync(resolve(ROOT, "src/features/groups/tabs/TitlesTab.tsx"), "utf8");
const rolesTab = readFileSync(resolve(ROOT, "src/features/groups/tabs/RolesTab.tsx"), "utf8");
const orgActions = readFileSync(resolve(ROOT, "src/features/groups/hooks/useGroupsOrgActions.ts"), "utf8");
const memberActions = readFileSync(resolve(ROOT, "src/features/groups/hooks/useGroupsMemberActions.ts"), "utf8");
const types = readFileSync(resolve(ROOT, "src/features/groups/model/types.ts"), "utf8");
const forms = readFileSync(resolve(ROOT, "src/features/groups/model/forms.ts"), "utf8");
const loaders = readFileSync(resolve(ROOT, "src/features/groups/hooks/useGroupsLoaders.ts"), "utf8");
const unitForm = readFileSync(resolve(ROOT, "src/features/groups/tabs/units/UnitFormTab.tsx"), "utf8");
const orgImport = readFileSync(resolve(ROOT, "src/lib/orgImport.ts"), "utf8");
const importers = readFileSync(resolve(ROOT, "src/features/groups/hooks/useGroupsImporters.ts"), "utf8");
const panels = readFileSync(resolve(ROOT, "src/features/groups/hooks/useGroupsPanels.tsx"), "utf8");
const people = readFileSync(resolve(ROOT, "src/features/groups/tabs/PeopleTab.tsx"), "utf8");
const rules = readFileSync(resolve(ROOT, "firestore.rules"), "utf8");
const rulesTest = readFileSync(resolve(ROOT, "tests/rules.test.mjs"), "utf8");

/* ---------- 1. 操作選單四項標籤 ---------- */
check("1. 文件選單四項標籤", () => {
  for (const label of ["編輯基本資料", "提出審閱", "發起修訂", "發起廢止"]) {
    has(docs, `label: "${label}"`, `文件選單缺少 ${label}`);
  }
  has(docs, `label: "發起廢止",\n                                danger: true,`, "廢止須為 danger");
});
check("1. 指標選單四項標籤", () => {
  for (const label of ["編輯基本資料", "提出審閱", "發起修訂", "發起廢止"]) {
    has(inds, `label: "${label}"`, `指標選單缺少 ${label}`);
  }
});

/* ---------- 2. 文件頁 reviewGuard ---------- */
check("2. 文件頁 reviewGuard 擋進行中案件", () => {
  has(docs, "const reviewGuard = (item: GuidelineDoc, kind: ReviewCaseKind)", "文件頁缺少 reviewGuard");
  has(docs, "此文件已有進行中的審查表案，請先到「審核作業」追蹤。", "進行中案件原因文案缺失");
  has(docs, `disabled: reviewGuard(item, "審閱") !== ""`, "審閱未接 reviewGuard");
  has(docs, `disabled: reviewGuard(item, "修訂") !== ""`, "修訂未接 reviewGuard");
  has(docs, `disabled: reviewGuard(item, "廢止") !== ""`, "廢止未接 reviewGuard");
  has(docs, 'title: reviewGuard(item, "廢止")', "廢止未顯示停用原因");
  has(docs, "此文件已廢止。", "已廢止原因文案缺失");
  // 編輯基本資料不經守衛：其 disabled 只看狀態，不含 reviewGuard
  const editBlock = docs.slice(docs.indexOf('label: "編輯基本資料"'), docs.indexOf('label: "提出審閱"'));
  lacks(editBlock, "reviewGuard", "編輯基本資料不應經 reviewGuard");
});

/* ---------- 3. 選單不透明＋文件清單邊界 ---------- */
check("3. 操作選單純白底＋深陰影", () => {
  const menuBlock = css.slice(css.indexOf(".row-action-menu {"), css.indexOf(".row-action-menu-item {"));
  has(menuBlock, "background: #ffffff;", "選單須為純白底");
  has(menuBlock, "opacity: 1;", "選單須明確不透明");
  has(menuBlock, "box-shadow: 0 14px 36px rgba(10, 40, 66, 0.28);", "選單陰影須加深（示意圖值）");
  has(menuBlock, "min-width: 172px;", "選單寬度須為 172px（示意圖值）");
});
// v1.89.50：文件清單方塊寬度與篩選器對齊（右緣內收 34px 已移除）。
check("3. 文件清單面板寬度與篩選器對齊（不再右收 34px）", () => {
  has(css, ".doc-list-panel {", "缺少 .doc-list-panel");
  has(css, "margin-right: 0;", "文件清單方塊應與篩選器同寬，不再右收");
  lacks(css, "margin-right: 34px;", "文件清單不應再右收 34px");
  has(docs, 'className="doc-list-panel"', "文件清單 ListPanel 未帶邊界 class");
  lacks(inds, "doc-list-panel", "指標頁不應被文件邊界影響");
});
check("3. ListPanel 接受 className（共用元件最小擴充）", () => {
  has(ui, "className?: string;", "ListPanel 缺少 className 參數");
});

/* ---------- 4. 三個頁籤（v1.89.49，合併回殼；左右版拆除） ---------- */
check("4. 三頁籤：各直接顯示對應清單，不再有左邊三方塊切換", () => {
  assert(
    !existsSync(resolve(ROOT, "src/features/groups/tabs/BasicsTab.tsx")),
    "BasicsTab.tsx 應已刪除",
  );
  const groupsPage = readFileSync(resolve(ROOT, "src/features/GroupsPage.tsx"), "utf8");
  for (const [file, tab] of [
    ["TitlesPage.tsx", "TitlesTab"],
    ["RolesPage.tsx", "RolesTab"],
    ["UnitsPage.tsx", "UnitsTab"],
  ]) {
    assert(
      !existsSync(resolve(ROOT, `src/features/${file}`)),
      `${file} 應已刪除（合併為殼內頁籤）`,
    );
    has(groupsPage, `<${tab} ctx={ctx} />`, `殼應掛 ${tab}`);
  }
  lacks(titlesTab, "masterCat", "職稱頁不應再有三方塊切換狀態");
  lacks(rolesTab, "masterCat", "角色頁不應再有三方塊切換狀態");
  lacks(unitsTab, "masterCat", "單位頁不應再有三方塊切換狀態");
  has(titlesTab, "renderTitleTable", "職稱須重用現行層級分組表");
  has(rolesTab, "renderRoleTable", "角色須重用現行層級分組表");
  has(titlesTab, "openTitleCreate", "職稱新增入口須保留");
  has(unitsTab, "openUnitCreate", "單位新增入口須保留");
  has(titlesTab, "尚無職稱", "空狀態文案不應被重構誤刪");
});

/* ---------- 5. 刪除：職稱／角色有成員擋下（R4 A，2026-12-07，翻轉舊「不擋刪＋同步清空」）；單位刪除有人時擋下（10 B，v1.89.44，翻轉舊「不擋刪＋清空」） ---------- */
check("5. 職稱／角色刪除有成員擋下（R4 A）；單位刪除有人時擋下（10 B，v1.89.44）", () => {
  has(orgActions, "請先移除成員再刪除職稱", "職稱刪除有成員時應擋下並提示先移除成員");
  lacks(orgActions, "將有 ${affected.length} 位人員的職稱變成空白", "職稱刪除不應再把成員職稱清空");
  has(memberActions, "請先移除成員再刪除角色", "角色刪除有成員時應擋下並提示先移除成員");
  has(orgActions, "尚有 ${memberCount} 位人員，請先將人員改派至其他單位後再刪除", "單位刪除有人時應擋下並寫明人數、提示先改派人員");
  lacks(orgActions, "將有 ${affected.length} 位人員的單位變成空白", "單位刪除不應再把人員單位清空");
  has(orgActions, "合併歷史來源，請先調整沿革設定，不能刪除", "合併歷史來源防呆須保留");
});
check("5. 角色成員移出仍用 removeRoleFromUser（批次移出）", () => {
  has(memberActions, "removeRoleFromUser", "角色成員移出須用 removeRoleFromUser");
});

/* ---------- 6. 單位類別 ---------- */
check("6. 單位類別欄位貫穿型別／表單／載入／儲存", () => {
  assert((types.match(/category: string;/g) ?? []).length >= 2, "UnitRow 與 UnitForm 皆須有 category");
  has(forms, 'category: ""', "emptyUnitForm 須含 category");
  has(loaders, 'category: typeof data.category === "string" ? data.category : ""', "載入須映射 category（舊文件補空）");
  has(orgActions, "category: unitForm.category.trim(),", "儲存須寫入 category");
  has(unitForm, "unitForm.category", "單位表單須有類別欄位");
  has(unitForm, "unit-category-list", "類別欄須附既有類別 datalist");
});
check("6. 單位清單不再有類別欄／分組／篩選（v1.89.44 14 B）；改關鍵字＋品管組篩選", () => {
  lacks(unitsTab, "<th>類別</th>", "單位表不應再有類別欄");
  lacks(unitsTab, "unitCatFilter", "單位頁不應再有類別篩選狀態");
  lacks(unitsTab, "unitGroups", "單位頁不應再按類別分組");
  lacks(unitsTab, "未分類", "單位頁不應再有未分類組");
  has(unitsTab, "unitKeyword", "須有關鍵字篩選狀態");
  has(unitsTab, "unitGroupFilter", "須有品管組篩選狀態");
  has(unitsTab, "關鍵字", "須有關鍵字輸入框");
  has(unitsTab, "全部品管組", "須有品管組篩選下拉");
  has(unitsTab, "groupIds.includes(unitGroupFilter)", "品管組篩選應比對所屬品管組（含多組）");
});
check("6. 單位匯入可選類別欄（舊版三欄檔仍可匯入）", () => {
  has(orgImport, '類別: "category"', "匯入標題對應須含類別");
  has(orgImport, 'category: get("category")', "解析須帶 category");
  has(orgImport, 'UNIT_TEMPLATE_HEADERS = ["單位代號", "單位名稱", "所屬群組", "類別"]', "範本標題須含類別");
  has(importers, "patch.category = v.category", "匯入更新須寫 category");
  has(importers, "category: v.category ?? \"\",", "匯入新增須寫 category");
});
check("6. rules 載明單位類別欄位", () => {
  has(rules, "category（單位類別", "firestore.rules units 段須載明 category");
  has(rulesTest, "units 類別欄位", "rules 回歸測試須有 units 類別案");
});

/* ---------- 7. 單位↔人員互連 ---------- */
check("7. 單位成員頁含職編／人名／職稱三欄", () => {
  has(panels, 'columns={[{ key: "title", label: "職稱" }]}', "單位成員頁須有獨立職稱欄");
});
check("7. 人員清單單位欄可點進單位成員頁、列含職稱與單位", () => {
  has(people, "<th>職稱</th>", "人員清單須有職稱欄");
  has(people, "<th>單位</th>", "人員清單須有單位欄");
  has(people, "kind: \"unit\",", "人員清單單位欄須連進單位成員頁");
  has(people, "id: row.unitCode", "跳轉須帶單位代碼");
});

console.log(`\n${pass} 項斷言通過`);
