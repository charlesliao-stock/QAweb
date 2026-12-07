/**
 * 角色／職稱獨立頁第二批需求測試（v1.89.43，2026-12-07 R1–R7＋返回規則）：
 * - 返回規則：全部子頁返回一律回上一層（角色成員←角色頁、職稱成員←職稱頁、
 *   單位成員←單位頁、督導負責單位←職稱成員頁、單位編輯←單位頁），取代舊 Q4 B。
 * - R1 A：層級沿用現行角色／職稱的層級分組（titleLevels／roleLevels 集合）。
 * - R2 B：上下移分兩種——移動層級時整個層級移動；層級內移動時在層級內移動。
 * - R3 A：刪除層級時擋下，須先移出或刪除層級內的角色／職稱。
 * - R4 A：刪除角色／職稱時已有成員，擋下，須先移除成員。
 * - R5 B：角色成員管理清單維持六欄（品管組、工作小組、角色、單位、職編、姓名）。
 * - R6：下層級由系統抓下個層級的名稱（現行為單位）。
 * - R7 A：職稱成員管理「負責下層級名稱」點了跳到設定負責單位的畫面（現行 title-units）。
 * - 成員管理標題：「層級」-「角色／職稱」-成員管理；職稱成員表操作：編輯／刪除／負責「下層級名稱」。
 *
 * 做法：esbuild 打包真正的 src/lib/orgLevels（純函式）測層級規則；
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
  "/tmp/role-title-members-test.ts",
  `export { canDeleteLevel, sortedLevels, nextInLevel, groupByLevel, nextLevelOrder, nextOrderInLevel } from "${ROOT}/src/lib/orgLevels";\n`,
);
await build({
  entryPoints: ["/tmp/role-title-members-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/role-title-members-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/role-title-members-test.cjs")("/tmp/role-title-members-test.cjs");

const app = readFileSync(resolve(ROOT, "src/app/App.tsx"), "utf8");
const groupsPage = readFileSync(resolve(ROOT, "src/features/GroupsPage.tsx"), "utf8");
const ui = readFileSync(resolve(ROOT, "src/components/ui.tsx"), "utf8");
const rolesTab = readFileSync(resolve(ROOT, "src/features/groups/tabs/RolesTab.tsx"), "utf8");
const titlesTab = readFileSync(resolve(ROOT, "src/features/groups/tabs/TitlesTab.tsx"), "utf8");
const panels = readFileSync(resolve(ROOT, "src/features/groups/hooks/useGroupsPanels.tsx"), "utf8");
const memberActions = readFileSync(resolve(ROOT, "src/features/groups/hooks/useGroupsMemberActions.ts"), "utf8");
const orgActions = readFileSync(resolve(ROOT, "src/features/groups/hooks/useGroupsOrgActions.ts"), "utf8");
const checklist = readFileSync(resolve(ROOT, "src/features/groups/components/MemberChecklist.tsx"), "utf8");
const unitEditPage = readFileSync(resolve(ROOT, "src/features/groups/tabs/units/UnitEditPage.tsx"), "utf8");

/* ---------- R1–R3：層級純函式 ---------- */
check("R1/R2/R3. 層級純函式：排序／分組／下一個／刪除擋下／新增順序", () => {
  const levels = [
    { id: "tl-dept", name: "部級", order: 0 },
    { id: "tl-unit", name: "單位", order: 1 },
  ];
  assert(eq(lib.sortedLevels([...levels].reverse()).map((l) => l.id), ["tl-dept", "tl-unit"]), "sortedLevels 應按 order 排序");
  assert(lib.nextLevelOrder(levels) === 2, "新增層級 order 應接在最後");
  const items = [
    { id: "t1", name: "主任", levelId: "tl-dept", order: 0 },
    { id: "t2", name: "副主任", levelId: "tl-dept", order: 1 },
    { id: "t3", name: "督導", levelId: "tl-dept", order: 2 },
    { id: "t4", name: "護理師", levelId: "tl-unit", order: 1 },
  ];
  const sections = lib.groupByLevel(items, levels);
  assert(sections.length === 2 && sections[0].items.length === 3 && sections[1].items.length === 1, "groupByLevel 應按現行層級分組");
  assert(lib.nextInLevel(items, items[0])?.id === "t2", "nextInLevel 應取同層級 order 緊鄰的下一個");
  assert(lib.nextInLevel(items, items[2]) === undefined, "層級最末（督導）無同層級下一個，下層為下個層級（單位）");
  assert(lib.nextOrderInLevel(items, "tl-dept") === 3, "層級內新增 order 應為最大值＋1");
  assert(lib.canDeleteLevel(items, "tl-dept") === false, "R3 A：層級底下還有項目就不能刪");
  assert(lib.canDeleteLevel(items, "tl-missing") === true, "R3 A：空層級可以刪");
});

/* ---------- 返回規則（v1.89.49：上一層改為殼內頁籤） ---------- */
check("返回規則. App：成員子頁與單位編輯回上一層頁籤，側邊欄標示組織殼", () => {
  has(app, "memberOwnerPage", "App 應有 memberOwnerPage 對映");
  has(app, 'kind === "role" ? "roles"', "角色成員上一層頁籤為 roles");
  has(app, 'kind === "title" ? "titles"', "職稱成員上一層頁籤為 titles");
  has(app, 'kind === "unit" ? "units"', "單位成員上一層頁籤為 units");
  const closeMember = app.slice(app.indexOf("const closeMemberPage"));
  has(closeMember, "memberOwnerPage(memberTarget.kind)", "closeMemberPage 應回上一層頁籤");
  has(closeMember, 'setPage("groups")', "closeMemberPage 應回殼 groups");
  const closeUnit = app.slice(app.indexOf("const closeUnitEditPage"));
  has(closeUnit, 'setPage("groups")', "closeUnitEditPage 應回殼 groups");
  has(closeUnit, 'setOrgTab({ tab: "units", nonce: 0 })', "closeUnitEditPage 應回單位頁籤");
  const navBlock = app.slice(app.indexOf("const navPage"), app.indexOf("const navPage") + 300);
  has(navBlock, '"groups"', "navPage 成員子頁／單位編輯應標示組織殼為使用中");
  lacks(navBlock, "memberOwnerPage", "navPage 不應再以 memberOwnerPage 對映");
  lacks(app, 'setPage("units")', "App 不應再切到 units 頁");
  lacks(groupsPage, "返回人員管理", "GroupsPage 成員子頁不應再有「返回人員管理」");
  lacks(panels, "返回人員管理", "成員面板不應再有「返回人員管理」");
  lacks(unitEditPage, "返回人員管理", "單位編輯頁不應再有「返回人員管理」");
  has(groupsPage, "返回角色管理", "GroupsPage 角色成員返回鈕為「返回角色管理」");
  has(groupsPage, "返回職稱管理", "GroupsPage 職稱成員返回鈕為「返回職稱管理」");
  has(groupsPage, "返回單位管理", "GroupsPage 單位成員返回鈕為「返回單位管理」");
  has(panels, "返回角色管理", "角色成員面板返回鈕為「返回角色管理」");
  has(panels, "返回職稱管理", "職稱成員面板返回鈕為「返回職稱管理」");
  has(panels, "返回單位管理", "單位成員面板返回鈕為「返回單位管理」");
  has(unitEditPage, "返回單位管理", "單位編輯頁返回鈕為「返回單位管理」");
});

/* ---------- R1 A：層級沿用現行分組（v1.89.44 16 B：左側層級導覽卡） ---------- */
check("R1 A. 角色／職稱頁沿用現行層級分組（左側層級導覽卡：可新增／編輯／上下移／刪除層級）", () => {
  has(rolesTab, "renderLevelNav(\"role\")", "角色頁應掛左側層級導覽卡");
  has(titlesTab, "renderLevelNav(\"title\")", "職稱頁應掛左側層級導覽卡");
  has(panels, "renderLevelNav", "應有左側層級導覽卡（renderLevelNav）");
  has(panels, "renderLevelCreate(target)", "層級導覽卡應含新增層級");
  has(orgActions, '"titleLevels"', "職稱層級沿用 titleLevels 集合");
  has(orgActions, '"roleLevels"', "角色層級沿用 roleLevels 集合");
  has(panels, "handleLevelMove(target, entry.id, -1)", "層級導覽卡應有上移");
  has(panels, "handleLevelMove(target, entry.id, 1)", "層級導覽卡應有下移");
  has(panels, "handleLevelDelete(target, entry.level!)", "層級導覽卡應有刪除");
});

/* ---------- R2 B：兩種上下移 ---------- */
check("R2 B. 移動層級時整個層級移動；層級內移動時在層級內移動", () => {
  const levelMove = orgActions.slice(orgActions.indexOf("async function handleLevelMove"));
  has(levelMove, "sortedLevels(levels)", "層級移動應對層級清單排序後交換");
  has(levelMove, "order: sorted[swapIdx].order", "層級移動應交換兩個層級的 order（整層移動）");
  const itemMove = orgActions.slice(orgActions.indexOf("async function handleItemMove"));
  has(itemMove, 'items.filter((t) => (t.levelId ?? "") === (current.levelId ?? ""))', "層級內移動應只取同一層級的項目");
  has(panels, 'handleItemMove("title", row.id, -1)', "職稱表應有層級內上移");
  has(panels, 'handleItemMove("role", row.id, -1)', "角色表應有層級內上移");
});

/* ---------- R3 A：刪除層級擋下 ---------- */
check("R3 A. 刪除層級時底下有項目就擋下", () => {
  has(orgActions, "canDeleteLevel(items, level.id)", "handleLevelDelete 應以 canDeleteLevel 檢查");
  has(orgActions, "請先移出或刪除項目再刪除層級", "擋下訊息應提示先移出或刪除項目");
});

/* ---------- R4 A：刪除角色／職稱有成員就擋下 ---------- */
check("R4 A. 刪除角色／職稱時已有成員，擋下（不順便清成員）", () => {
  has(memberActions, "請先移除成員再刪除角色", "刪除角色有成員時應擋下並提示先移除成員");
  lacks(memberActions, "將同時從所有人員的角色中移除此角色", "刪除角色不應再順便從人員移除");
  has(orgActions, "請先移除成員再刪除職稱", "刪除職稱有成員時應擋下並提示先移除成員");
  lacks(orgActions, "職稱變成空白", "刪除職稱不應再把成員職稱清空");
  lacks(orgActions, "職稱已變空白", "刪除職稱不應再把成員職稱清空");
});

/* ---------- R5 B：角色成員六欄 ---------- */
check("R5 B. 角色成員管理清單維持六欄（品管組、工作小組、角色、單位、職編、姓名）", () => {
  has(panels, 'label: "品管組"', "角色成員表應有品管組欄");
  has(panels, 'label: "工作小組"', "角色成員表應有工作小組欄");
  has(panels, 'label: "角色"', "角色成員表應有角色欄");
  has(panels, 'label: "單位"', "角色成員表應有單位欄");
  has(panels, 'idLabel="職編"', "角色成員表應有職編欄");
  has(panels, 'nameLabel="姓名"', "角色成員表應有姓名欄");
});

/* ---------- 成員管理標題＋批次新增／刪除 ---------- */
check("成員管理標題為「層級」-「角色／職稱」-成員管理；批次新增／刪除保留", () => {
  has(ui, "titleOverride", "PageHeading 應支援標題覆寫（動態成員管理標題）");
  has(groupsPage, "memberTitleOverride", "GroupsPage 應算出成員子頁標題覆寫");
  has(groupsPage, "- 成員管理", "成員子頁標題格式為「層級」-「角色／職稱」-成員管理");
  has(groupsPage, "roleLevelName", "角色成員標題應帶層級名");
  has(groupsPage, "titleLevelName", "職稱成員標題應帶層級名");
  has(panels, "BatchImporter", "成員管理應保留批次新增（提供範本）");
  has(panels, 'removeLabel="批次移出"', "成員管理應保留勾選批次移出");
  has(panels, "handleRoleMembersRemove", "角色成員應有批次移出");
  has(panels, "handleTitleMembersRemove", "職稱成員應有批次移出");
});

/* ---------- R6／R7：職稱成員表操作（編輯／刪除／負責下層級名稱） ---------- */
check("R6/R7. 職稱成員表操作：編輯／刪除／負責「下層級名稱」，點了跳 title-units", () => {
  has(checklist, "onRowEdit", "MemberChecklist 應支援逐列編輯");
  has(checklist, "onRowDelete", "MemberChecklist 應支援逐列刪除");
  has(panels, "onRowEdit={openUserEdit}", "職稱成員表逐列編輯應開人員編輯");
  has(panels, "onRowDelete={handleTitleMemberRemoveOne}", "職稱成員表逐列刪除應單人移出");
  has(memberActions, "handleTitleMemberRemoveOne", "應有單人移出職稱的 handler");
  has(groupsPage, "GroupsFormOverlays", "成員子頁應掛覆蓋層，逐列編輯彈窗才開得了");
  has(panels, "nextLevelName", "下層級名稱應由系統抓下一個層級的名稱");
  has(panels, "sortedTitleLevels[titleLevelIdx + 1]", "下層級應取所屬層級的下一個層級");
  has(panels, "rowActionLabel={`負責${nextLevelName", "負責按鈕文案應為「負責」＋下層級名稱");
  has(panels, 'kind: "title-units"', "負責按鈕應跳到 title-units（設定負責單位畫面）");
  has(panels, "parent: {", "負責單位頁應帶 parent 回職稱成員頁");
});

console.log(`\n${pass} checks passed`);
