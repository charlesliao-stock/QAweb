/**
 * QI v1.89.54 C 件：角色／職稱／單位成員面板統一加入流程
 * （src/features/groups/hooks/useGroupsPanels.tsx＋useGroupsMemberActions.ts）
 * 斷言測試（2026-12-09 定案）：
 * 1. 逗號解析接線：三面板皆有逗號輸入框＋UNIFIED_ADD_COMMA_HINT，
 *    解析走 A 件 resolveTokens（職編／姓名混打、只認半形逗號）。
 * 2. 同名挑選：三面板皆列同名候選、挑一個進暫存（Q13 A）。
 * 3. 部分成功：對得上進暫存、對不上列出（查無此人／已停用／重複／已是成員）。
 * 4. 單位成員補勾選：單位面板改勾選＋加入暫存，不再逐列立刻寫入。
 * 5. 未儲存提醒：返回／下層導覽走 guardUnsavedThen（hasUnsavedPending＋
 *    unsavedLeaveMessage）；頁籤層級攔截由 v1.89.54 整合接手（登記中心＋
 *    GroupsPage 層級攔截，本件當下不改 GroupsPage.tsx）。
 * 6. 儲存後強制重讀：三面板儲存皆走 validatePending＋commitInBatches＋
 *    saveThenForceRefetch；角色／職稱／單位各有自己的 reloadAll。
 * 7. 範圍：只改兩檔；Excel 批次匯入（BatchImporter）保留、不動。
 *    整合升版時版號改為 1.89.54。
 */
import { createRequire } from "node:module";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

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
const count = (text, sub) =>
  text.split(sub).length - 1;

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
  "/tmp/member-panels-v18954-test.ts",
  `export { parseCommaList, resolveTokens, validatePending, hasUnsavedPending, unsavedLeaveMessage, saveThenForceRefetch } from "${ROOT}/src/features/groups/model/unifiedAdd";\n`,
);
await build({
  entryPoints: ["/tmp/member-panels-v18954-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/member-panels-v18954-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/member-panels-v18954-test.cjs")(
  "/tmp/member-panels-v18954-test.cjs",
);

const panelsTs = readFileSync(
  resolve(ROOT, "src/features/groups/hooks/useGroupsPanels.tsx"),
  "utf8",
);
const actionsTs = readFileSync(
  resolve(ROOT, "src/features/groups/hooks/useGroupsMemberActions.ts"),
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

check("1. 逗號解析接線：三面板皆有逗號輸入框＋半形逗號註明，解析走 resolveTokens", () => {
  has(actionsTs, 'from "../model/unifiedAdd"', "actions 應 import A 件共用核心");
  has(actionsTs, "resolveTokens", "actions 應以 resolveTokens 解析逗號輸入");
  has(actionsTs, "handleRolePendingResolve", "角色應有逗號解析 handler");
  has(actionsTs, "handleTitlePendingResolve", "職稱應有逗號解析 handler");
  has(actionsTs, "handleUnitPendingResolve", "單位應有逗號解析 handler");
  has(panelsTs, "UNIFIED_ADD_COMMA_HINT", "面板應顯示 A 件的半形逗號註明");
  assert(count(panelsTs, "{UNIFIED_ADD_COMMA_HINT}") === 3, "三面板各應顯示一次半形逗號註明");
  assert(count(panelsTs, "placeholder=\"輸入職編或姓名，例如：930462,王小明,789012\"") === 3, "三面板各應有一個逗號輸入框");
  has(panelsTs, "value={rolePendingInput}", "角色逗號框應綁 rolePendingInput");
  has(panelsTs, "value={titlePendingInput}", "職稱逗號框應綁 titlePendingInput");
  has(panelsTs, "value={unitPendingInput}", "單位逗號框應綁 unitPendingInput");
  // 執行期：混打解析（A 件語意：職編精確優先、否則姓名精確、全形逗號不切段）。
  const r = lib.resolveTokens("930462,王小明,999999", users);
  assert(r.found.length === 1 && r.found[0].staffId === "930462", "職編應命中進 found");
  assert(r.unknown.length === 1 && r.unknown[0].reason === "查無此人", "對不上者進 unknown");
  assert(r.ambiguous.length === 1, "同名段進 ambiguous");
  assert(JSON.stringify(lib.parseCommaList("930462，王小明")) === JSON.stringify(["930462，王小明"]), "全形逗號不切段");
});

check("2. 同名挑選：三面板皆列候選、挑一個進暫存，不自動挑", () => {
  assert(count(panelsTs, "有多位同名，請挑一位") === 1, "共用 renderPendingNotices 應有一處同名挑選標題（三面板共用同一渲染）");
  assert(count(panelsTs, "renderPendingNotices({") === 3, "三面板各應渲染一次對不上／同名區塊");
  has(actionsTs, "handleRolePendingPick", "角色應有同名挑選 handler");
  has(actionsTs, "handleTitlePendingPick", "職稱應有同名挑選 handler");
  has(actionsTs, "handleUnitPendingPick", "單位應有同名挑選 handler");
  has(actionsTs, "pickAmbiguousIntoPending", "挑選應走共用 pickAmbiguousIntoPending");
  // 執行期：同名不自動進 found，候選為兩位在職王小明。
  const r = lib.resolveTokens("王小明", users);
  assert(r.found.length === 0 && r.ambiguous.length === 1, "同名不應自動進 found");
  assert(r.ambiguous[0].candidates.length === 2, "候選應為兩位王小明");
  assert(
    r.ambiguous[0].candidates.some((c) => c.staffId === "789012") &&
      r.ambiguous[0].candidates.some((c) => c.staffId === "789013"),
    "候選應含兩位不同職編",
  );
});

check("3. 部分成功：對得上進暫存、對不上列出；停用者過濾；已是成員／重複列出", () => {
  has(actionsTs, "mergeFoundIntoPending", "暫存合併應走共用 mergeFoundIntoPending");
  has(actionsTs, 'reason: "已是成員"', "已是成員應列入對不上清單");
  has(actionsTs, 'reason: "重複"', "重複應列入對不上清單");
  has(panelsTs, "對不上的人員", "面板應列出對不上的人員");
  // 執行期：部分成功分流＋停用過濾。
  const r = lib.resolveTokens("930462,999999,111111", users);
  assert(r.found.length === 1, "只對得上的進 found");
  assert(r.unknown.some((u) => u.token === "999999" && u.reason === "查無此人"), "查無此人列出");
  assert(r.unknown.some((u) => u.token === "111111" && u.reason === "已停用"), "停用者列為已停用、不進 found");
  // 執行期：儲存前驗證擋下重複／已是成員／已停用（validateMemberRow 語意）。
  const pending = [
    { staffId: "930462", name: "廖苡凱", unitCode: "9B", token: "930462" },
    { staffId: "789012", name: "王小明", unitCode: "9B", token: "789012" },
  ];
  assert(lib.validatePending(pending, { existingStaffIds: new Set(), users }).length === 0, "全部通過應回傳空陣列");
  const member = lib.validatePending(pending, { existingStaffIds: new Set(["789012"]), users });
  assert(member.length === 1 && member[0].reason === "已是成員", "已是成員應擋下");
  const dup = lib.validatePending([...pending, pending[0]], { existingStaffIds: new Set(), users });
  assert(dup.length === 1 && dup[0].reason === "重複", "暫存內重複應擋下");
});

check("4. 單位成員補勾選：單位面板有勾選＋加入暫存，不再逐列立刻寫入", () => {
  has(panelsTs, "unitAddChecked.includes(u.staffId)", "單位面板候選表應有勾選（unitAddChecked）");
  has(panelsTs, "setUnitAddChecked(", "單位面板全選／勾選應寫回 unitAddChecked");
  has(panelsTs, "加入暫存（{unitAddChecked.length}）", "單位面板應有加入暫存鈕");
  has(actionsTs, "unitAddChecked", "actions 應有單位勾選 state");
  lacks(actionsTs, "handleUnitMemberAdd(staffId: string)", "單位加入不應再有逐列立刻寫入的單人簽名");
  lacks(panelsTs, "handleUnitMemberAdd(u.staffId)", "單位面板不應再有逐列立刻加入按鈕");
  lacks(panelsTs, "加入所選（{roleAddChecked.length}）", "角色舊的立刻寫入鈕應已改為加入暫存");
  lacks(panelsTs, "加入所選（{titleAddChecked.length}）", "職稱舊的立刻寫入鈕應已改為加入暫存");
  // 唯一剩下的「加入所選」是督導負責單位面板（title-units，不在 C 件三面板範圍）。
  assert(count(panelsTs, "加入所選") === 1, "只剩督導負責單位面板還在用加入所選（不在 C 件範圍）");
  assert(count(panelsTs, "加入暫存（{") === 3, "三面板各應有一顆加入暫存鈕");
  // 單位篩選：三面板加入區皆有依單位篩選候選人。
  assert(count(panelsTs, "依單位篩選候選人") === 3, "三面板加入區各應有單位篩選");
});

check("5. 未儲存提醒：返回／下層導覽走 hasUnsavedPending＋unsavedLeaveMessage", () => {
  has(panelsTs, "hasUnsavedPending", "面板應以 hasUnsavedPending 檢查暫存");
  has(panelsTs, "unsavedLeaveMessage", "面板應以 unsavedLeaveMessage 產生提醒文字");
  has(panelsTs, "guardUnsavedThen", "面板應有共用離開守衛 guardUnsavedThen");
  assert(count(panelsTs, "guardUnsavedThen(") >= 7, "守衛應接在三顆返回鈕＋三處下層／督導導覽（至少 7 處呼叫，含定義）");
  // 執行期：無暫存不提醒，有暫存提醒含人數。
  assert(lib.hasUnsavedPending([]) === false, "無暫存應為 false");
  assert(lib.unsavedLeaveMessage([]) === null, "無暫存應回傳 null");
  const msg = lib.unsavedLeaveMessage([
    { staffId: "930462", name: "廖苡凱", unitCode: "9B", token: "930462" },
    { staffId: "789012", name: "王小明", unitCode: "9B", token: "789012" },
  ]);
  assert(typeof msg === "string" && msg.includes("2 位") && msg.includes("未儲存"), "提醒應含未儲存人數");
});

check("6. 儲存後強制重讀：三面板儲存皆走 validatePending＋commitInBatches＋saveThenForceRefetch", () => {
  for (const name of ["Role", "Title", "Unit"]) {
    has(actionsTs, `handle${name}PendingSave`, `${name} 應有暫存儲存 handler`);
  }
  has(actionsTs, "validatePending", "儲存前應以 validatePending 校驗");
  has(actionsTs, "saveThenForceRefetch", "儲存後應走 saveThenForceRefetch 強制重讀");
  assert(count(actionsTs, "saveThenForceRefetch({") === 3, "三面板儲存各應走一次 saveThenForceRefetch");
  // 各面板 reloadAll：角色 loadUsers、職稱 loadUsers＋loadTitles、單位 loadUsers＋loadMaster。
  const roleSave = actionsTs.slice(actionsTs.indexOf("async function handleRolePendingSave"));
  has(roleSave.slice(0, 8000), "await loadUsers();", "角色儲存後應重讀 loadUsers");
  const titleSave = actionsTs.slice(actionsTs.indexOf("async function handleTitlePendingSave"));
  has(titleSave.slice(0, 8000), "await loadTitles();", "職稱儲存後應重讀 loadTitles");
  const unitSave = actionsTs.slice(actionsTs.indexOf("async function handleUnitPendingSave"));
  has(unitSave.slice(0, 8000), "await loadMaster();", "單位儲存後應重讀 loadMaster");
  // 加入鈕不再立刻寫入：staging handler 內無 commitInBatches。
  const staging = actionsTs.slice(
    actionsTs.indexOf("function handleRoleMembersAdd()"),
    actionsTs.indexOf("async function handleRolePendingSave"),
  );
  lacks(staging, "await commitInBatches", "角色加入暫存不應寫入（註解提及不算）");
  // 角色儲存保留品管組要求（非單位級／非委員會）。
  has(actionsTs, "請先選擇此角色適用的品管組", "角色儲存仍須先選適用品管組");
  // 執行期：save → force → clear → reload 順序固定。
  return (async () => {
    const order = [];
    await lib.saveThenForceRefetch({
      save: async () => { order.push("save"); },
      reloadAll: async () => { order.push("reloadAll"); },
      forceServerRefetchFn: () => { order.push("forceServerRefetch"); },
      clearRefCacheFn: () => { order.push("clearRefCache"); },
    });
    assert(
      JSON.stringify(order) === JSON.stringify(["save", "forceServerRefetch", "clearRefCache", "reloadAll"]),
      `呼叫順序應為 save → forceServerRefetch → clearRefCache → reloadAll，實際為 ${order.join(" → ")}`,
    );
  })();
});

check("7. 每面板一顆儲存鈕、暫存標示未儲存、可取消；BatchImporter 保留", () => {
  assert(count(panelsTs, "renderPendingSave({") === 3, "三面板各應有一顆儲存鈕（共用 renderPendingSave）");
  has(panelsTs, "未儲存", "暫存清單應標示未儲存");
  has(panelsTs, "全部取消", "暫存應可全部取消");
  has(panelsTs, "儲存（{pending.length} 位）", "儲存鈕應顯示待儲存人數");
  assert(count(panelsTs, "BatchImporter") >= 2, "角色／職稱面板的 Excel 批次匯入應保留");
  has(actionsTs, "clearPending", "儲存成功／取消應清掉暫存");
});

check("8. 整合升版：v1.89.55；C 當下不動 GroupsPage／OrgStructureTab／UnitEditBlocks（頁籤攔截由整合接登記中心）", () => {
  has(versionTs, 'VERSION = "1.89.73"', "整合升版後應為 1.89.73");
  assert(!/import\s+.*GroupsPage(?!Props)/.test(panelsTs), "面板不應 import GroupsPage（頁籤層級攔截由整合接手；GroupsPageProps 型別不算）");
  assert(!/import\s+.*GroupsPage(?!Props)/.test(actionsTs), "actions 不應 import GroupsPage");
  assert(!/import\s+.*OrgStructureTab/.test(panelsTs + actionsTs), "兩檔不應碰 OrgStructureTab");
  assert(!/import\s+.*UnitEditBlocks/.test(panelsTs + actionsTs), "兩檔不應碰 UnitEditBlocks");
  has(panelsTs, "v1.89.54 整合接手", "面板應註明頁籤層級攔截由 v1.89.54 整合接手");
});

console.log(`\npass: ${pass}`);
