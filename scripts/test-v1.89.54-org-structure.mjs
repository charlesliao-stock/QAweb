/**
 * QI v1.89.54 B1 件：品管組頁（幹部＋工作小組＋品管組加入單位）統一加入流程
 * 斷言測試（2026-12-09 定案）：
 * 1. 逗號解析接線：OrgStructureTab 用 resolveTokens／parseCommaList 解析、
 *    畫面顯示 UNIFIED_ADD_COMMA_HINT；功能面沿用 A 件核心驗證半形逗號規則。
 * 2. 同名挑選：只打姓名遇同名列候選（ambiguous），由使用者挑一個（Q13 A），
 *    不自動挑；功能面驗 resolveTokens ambiguous，原始碼面驗候選挑選 UI。
 * 3. 部分成功：對得上先加入暫存、對不上列出（查無此人／已停用／重複／已是成員）。
 * 4. 未儲存提醒：hasUnsavedPending＋unsavedLeaveMessage 接線——切換品管組守衛、
 *    beforeunload 離開提醒；頁籤切換攔截由 v1.89.54 整合接手（登記中心＋
 *    GroupsPage 層級攔截，本件當下不改 GroupsPage）。
 * 5. 儲存後強制重讀：每方塊一顆儲存鈕，校驗沿用 validatePending、寫入沿用
 *    saveUserMemberships（人員）／commitInBatches（單位），儲存後走
 *    saveThenForceRefetch(save, reloadAll)；功能面驗順序固定。
 * 6. 範圍：只改 OrgStructureTab（不動 UnitEditBlocks、useGroupsPanels、表單頁、
 *    GroupsPage.tsx）；召集人取代確認延到儲存時再問；Excel 匯入保留。
 *    整合升版時版號改為 1.89.54，頁籤攔截由整合補上。
 */
import { createRequire } from "node:module";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { writeFileSync } from "node:fs";

import { ROOT } from "./lib/paths.mjs";

let pass = 0;
function check(name, fn) {
  const r = fn();
  if (r && typeof r.then === "function") return r.then(() => { pass++; console.log(`ok - ${name}`); });
  pass++;
  console.log(`ok - ${name}`);
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
const has = (text, sub, msg) => assert(text.includes(sub), msg ?? `缺少：${sub}`);
const lacks = (text, sub, msg) => assert(!text.includes(sub), msg ?? `不應出現：${sub}`);

const esbuildPackage = readdirSync(resolve(ROOT, "node_modules/.pnpm")).find((entry) =>
  entry.startsWith("esbuild@"),
);
if (!esbuildPackage) throw new Error("pnpm esbuild package not found");
const { build } = await import(
  pathToFileURL(
    resolve(ROOT, "node_modules/.pnpm", esbuildPackage, "node_modules/esbuild/lib/main.js"),
  ).href,
);
writeFileSync(
  "/tmp/org-structure-v18954-test.ts",
  `export { parseCommaList, resolveTokens, validatePending, hasUnsavedPending, unsavedLeaveMessage, saveThenForceRefetch } from "${ROOT}/src/features/groups/model/unifiedAdd";\n`,
);
await build({
  entryPoints: ["/tmp/org-structure-v18954-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/org-structure-v18954-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/org-structure-v18954-test.cjs")(
  "/tmp/org-structure-v18954-test.cjs",
);

const tabTs = readFileSync(
  resolve(ROOT, "src/features/groups/tabs/OrgStructureTab.tsx"),
  "utf8",
);
const versionTs = readFileSync(resolve(ROOT, "src/version.ts"), "utf8");

/** 測試用人員：含一對同名（王小明 ×2，單位不同）、一位停用者。 */
const users = [
  { staffId: "930462", name: "廖苡凱", unitCode: "9B", status: "在職" },
  { staffId: "789012", name: "王小明", unitCode: "9B", status: "在職" },
  { staffId: "789013", name: "王小明", unitCode: "10A", status: "在職" },
  { staffId: "111111", name: "陳大同", unitCode: "9B", status: "停用" },
];

check("1. 逗號解析接線：表用 resolveTokens／parseCommaList，畫面顯示半形逗號註明", () => {
  has(tabTs, 'from "../model/unifiedAdd"', "應 import 統一共用核心 unifiedAdd");
  has(tabTs, "resolveTokens(commaInput, users)", "人員逗號輸入應走 resolveTokens");
  has(tabTs, "parseCommaList(unitCommaInput)", "單位逗號輸入應走 parseCommaList");
  has(tabTs, "{UNIFIED_ADD_COMMA_HINT}", "應顯示 UNIFIED_ADD_COMMA_HINT（不改寫）");
  has(tabTs, "加入暫存", "應有「加入暫存」按鈕（暫存畫面、非直接寫入）");
  // 功能面：半形逗號混打職編＋姓名逐段解析。
  assert(
    JSON.stringify(lib.parseCommaList("930462,王小明,789012")) ===
      JSON.stringify(["930462", "王小明", "789012"]),
    "混打職編＋姓名應逐段解析",
  );
  assert(
    JSON.stringify(lib.parseCommaList("930462，王小明")) ===
      JSON.stringify(["930462，王小明"]),
    "全形逗號不切段",
  );
});

check("2. 同名挑選：只打姓名遇同名列候選挑一個，不自動挑（Q13 A）", () => {
  const r = lib.resolveTokens("王小明", users);
  assert(r.found.length === 0, "同名不應自動進 found");
  assert(r.ambiguous.length === 1 && r.ambiguous[0].candidates.length === 2, "同名應列兩位候選");
  has(tabTs, "pickAmbiguous", "應有同名候選挑選 handler（挑一個進暫存）");
  has(tabTs, "有多位同名，請挑一位", "應顯示同名候選挑選 UI");
  has(tabTs, "ambiguous", "應持有 ambiguous 暫存狀態");
});

check("3. 部分成功：對得上進暫存、對不上列出；停用者過濾", () => {
  const r = lib.resolveTokens("930462,999999,王小明,廖苡凱", users);
  assert(r.found.length === 1 && r.found[0].staffId === "930462", "只對得上的進 found");
  assert(r.unknown.some((u) => u.token === "999999" && u.reason === "查無此人"), "查無此人列出");
  assert(r.unknown.some((u) => u.token === "廖苡凱" && u.reason === "重複"), "跨段重複列為重複");
  assert(r.ambiguous.length === 1, "同名段仍進 ambiguous，不影響其他段");
  const deactivated = lib.resolveTokens("111111", users);
  assert(deactivated.found.length === 0 && deactivated.unknown[0].reason === "已停用", "停用者不進 found、列為已停用");
  has(tabTs, "對不上、未加入", "對不上的段應列出（unmatched）");
  has(tabTs, 'reason: "已是成員"', "已是同角色成員者應列為已是成員、不進暫存");
  has(tabTs, 'reason: "已停用"', "停用者應列為已停用、不進暫存");
});

check("4. 未儲存提醒：切換品管組守衛＋離開提醒（Q2 A）", () => {
  assert(lib.hasUnsavedPending([]) === false, "無暫存不提醒");
  const pending = [{ staffId: "930462", name: "廖苡凱", unitCode: "9B", token: "930462" }];
  assert(lib.hasUnsavedPending(pending) === true, "有暫存應提醒");
  const msg = lib.unsavedLeaveMessage(pending);
  assert(typeof msg === "string" && msg.includes("未儲存") && msg.includes("放棄"), "提醒應寫明未儲存、讓使用者選放棄");
  has(tabTs, "hasUnsavedPending(allPendingPeople)", "父層應彙總各方塊暫存判未儲存");
  has(tabTs, "unsavedLeaveMessage(allPendingPeople)", "提醒文字應走 unsavedLeaveMessage");
  has(tabTs, "requestSelectGroup", "切換品管組應先過未儲存守衛（confirm 放棄才切換）");
  has(tabTs, 'addEventListener("beforeunload"', "離開頁面前應掛 beforeunload 提醒");
  has(tabTs, "GroupsPage 層級", "應註明頁籤切換攔截屬 GroupsPage 層級遺留（本件不改 GroupsPage）");
});

await check("5. 儲存後強制重讀：每方塊一顆儲存鈕，save → force → clear → reload", async () => {
  const order = [];
  await lib.saveThenForceRefetch({
    save: async () => { order.push("save"); },
    reloadAll: async () => { order.push("reloadAll"); },
    forceSeconds: 30,
    forceServerRefetchFn: (s) => { order.push(`forceServerRefetch:${s}`); },
    clearRefCacheFn: () => { order.push("clearRefCache"); },
  });
  assert(
    JSON.stringify(order) ===
      JSON.stringify(["save", "forceServerRefetch:30", "clearRefCache", "reloadAll"]),
    `呼叫順序應為 save → forceServerRefetch → clearRefCache → reloadAll，實際為 ${order.join(" → ")}`,
  );
  has(tabTs, "handleSavePendingRoles", "應有暫存儲存 handler（人員）");
  has(tabTs, "handleSavePendingUnits", "應有暫存儲存 handler（單位）");
  has(tabTs, "validatePending(list,", "儲存前校驗應沿用 validatePending（按角色分組）");
  has(tabTs, "saveThenForceRefetch({", "儲存後應走 saveThenForceRefetch");
  has(tabTs, "reloadAll,", "saveThenForceRefetch 應接 reloadAll（不用手動重新整理）");
  has(tabTs, "saveUserMemberships(", "人員寫入應沿用 saveUserMemberships");
  has(tabTs, "commitInBatches([", "單位寫入應沿用 commitInBatches");
  has(tabTs, "儲存（{pending.length} 位）", "每方塊應有一顆儲存鈕（人員）");
  has(tabTs, "儲存單位異動", "每方塊應有一顆儲存鈕（單位）");
  has(tabTs, "未儲存", "暫存應標示未儲存、可取消");
});

check("6. 幹部／工作小組皆走暫存流程（Q4 A：先選角色、整批同一角色）", () => {
  has(tabTs, "stageAdd", "OrgRoleTable 應支援 stageAdd 暫存模式");
  has(tabTs, "onSavePending={(items) => handleSavePendingRoles(selectedGroup.id, items)}", "幹部方塊應接暫存儲存");
  has(tabTs, "onSavePending={(items) => handleSavePendingRoles(wg.id, items)}", "工作小組方塊應接暫存儲存");
  has(tabTs, "onPendingChange", "各方塊暫存異動應回報父層彙總");
  has(tabTs, "checkConvenerReplacement(users, groupId, item.staffId)", "召集人取代確認應延到儲存時再問");
});

check("7. 單位矩陣：勾選即寫入改成勾選進暫存＋儲存鈕；匯入保留", () => {
  lacks(tabTs, "onToggleUnit(groupId", "矩陣勾選不應再直接呼叫即寫入的 onToggleUnit");
  lacks(tabTs, "handleGroupUnitToggle", "本頁不應再用即寫入的 handleGroupUnitToggle");
  lacks(tabTs, "handleGroupUnitsRemove", "本頁不應再用即寫入的 handleGroupUnitsRemove");
  has(tabTs, "onStageToggleUnit", "矩陣勾選應進暫存（stage）");
  has(tabTs, "isEffectiveMember", "矩陣應以暫存生效後的成員狀態顯示");
  has(tabTs, "pendingAdd", "應持有單位加入暫存");
  has(tabTs, "pendingRemove", "應持有單位移出暫存");
  has(tabTs, "BatchImporter", "Excel 匯入（GroupImportBar）應保留、不動");
  has(tabTs, "查無此單位", "單位對不上應列為查無此單位");
});

check("8. 整合升版：v1.89.55；B1 當下不改 GroupsPage／表單頁（頁籤攔截由整合接登記中心）", () => {
  has(versionTs, 'VERSION = "1.89.64"', "整合升版後應為 1.89.64");
  lacks(tabTs, "GroupsPage.tsx", "B1 不應改 GroupsPage.tsx（頁籤攔截由整合接手）");
  has(tabTs, "GroupsPage 層級", "應註明頁籤切換攔截屬 GroupsPage 層級");
});

console.log(`\npass: ${pass}`);
