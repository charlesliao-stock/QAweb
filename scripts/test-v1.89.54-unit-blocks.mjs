/**
 * QI v1.89.54 B2 件：單位編輯三方塊暫存加入（src/features/groups/tabs/units/UnitEditBlocks.tsx）
 * 斷言測試（2026-12-09 定案，照 M1 接線計畫）：
 * 1. 逗號解析接線：resolveTokens → stageResolvedPending，found 進 pending（帶本次指定角色）、
 *    unknown 列出（查無此人／已停用／重複）、ambiguous 不自動進 pending。
 * 2. 工作小組角色：planRoleMembershipWrites 以小組 id 為 groupId、角色為組長／組員類，
 *    每小組 pending 各自獨立（key 用 wg.id）；memberships／groupIds／roles 依 mergeMembership 推導。
 * 3. 同名挑選：只打姓名遇同名列候選，挑一個後進 pending（另一位不進）；挑中後該 token 不再列候選。
 * 4. 部分成功：對得上進 pending、對不上列 unknown；暫存內重複列為重複；停用者不進 pending。
 * 5. 未儲存提醒：三方塊 pending 合計以 hasUnsavedPending 檢查，各方塊 pending 存在時
 *    unsavedLeaveMessage 有提醒文字；儲存鈕「儲存（N 位未儲存）」無 pending 時 disabled。
 * 6. 儲存後強制重讀：幹部／小組／人員三條儲存路徑皆走 saveThenForceRefetch
 *    （save＝commitInBatches → reloadAll），且原始碼確實接 lib 的 forceServerRefetch＋clearRefCache。
 * 7. 召集人一位取代：儲存時才檢查（isConvenerLikeRole＝幹部層級＋名稱含「召集人」，不寫死常數）；
 *    現任者以 stripRoleEverywhere 一併移除該角色、同批 commit；同一批兩位新任召集人擋下。
 * 8. 人員寫入差異：planMemberUnitWrites 改 unitCode、職稱保留原值（titleId 優先、否則 title 名稱），
 *    含異動前後（auditLogs 人員單位異動用）；儲存後同樣 saveThenForceRefetch。
 * 9. 接線範圍：只改 UnitEditBlocks.tsx＋本測試；不動 OrgStructureTab／useGroupsPanels／表單頁；
 *    編輯角色／移除／新增／更名／刪除小組維持即寫即存（原 handler 仍在）。
 *    UnitEditPage 離開攔截由 v1.89.54 整合補上（登記中心＋返回前攔截），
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
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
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
// 只取 UnitEditBlocks 匯出的純邏輯（esbuild tree-shaking 會捨棄元件的 React／Firebase 依賴）。
writeFileSync(
  "/tmp/unit-blocks-v18954-test.ts",
  `export { stageResolvedPending, isConvenerLikeRole, findConvenerReplacements, findDuplicateConvenerPending, planRoleMembershipWrites, planMemberUnitWrites, stripRoleEverywhere } from "${ROOT}/src/features/groups/tabs/units/UnitEditBlocks";\n` +
    `export { resolveTokens, validatePending, hasUnsavedPending, unsavedLeaveMessage, saveThenForceRefetch, UNIFIED_ADD_COMMA_HINT } from "${ROOT}/src/features/groups/model/unifiedAdd";\n`,
);
await build({
  entryPoints: ["/tmp/unit-blocks-v18954-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/unit-blocks-v18954-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/unit-blocks-v18954-test.cjs")(
  "/tmp/unit-blocks-v18954-test.cjs",
);

const blocksTs = readFileSync(
  resolve(ROOT, "src/features/groups/tabs/units/UnitEditBlocks.tsx"),
  "utf8",
);
const versionTs = readFileSync(resolve(ROOT, "src/version.ts"), "utf8");

/** 測試用人員：含一對同名（王小明 ×2，單位不同）、一位停用者、一位現任單位召集人。 */
const users = [
  { staffId: "930462", name: "廖苡凱", unitCode: "9B", title: "護理長", titleId: "t1", roles: ["單位召集人"], memberships: [{ groupId: "g9b", roles: ["單位召集人"] }], status: "在職" },
  { staffId: "789012", name: "王小明", unitCode: "9B", title: "護理師", titleId: "t2", roles: [], memberships: [], status: "在職" },
  { staffId: "789013", name: "王小明", unitCode: "10A", title: "護理師", titleId: "t2", roles: [], memberships: [], status: "在職" },
  { staffId: "111111", name: "陳大同", unitCode: "9B", title: "護理師", titleId: "t2", roles: [], memberships: [], status: "停用" },
  { staffId: "333333", name: "張組長", unitCode: "9B", title: "護理師", titleId: "t2", roles: ["單位組長"], memberships: [{ groupId: "wg-1", roles: ["單位組長"] }], status: "在職" },
];
const titles = [
  { id: "t1", name: "護理長" },
  { id: "t2", name: "護理師" },
];

check("1. 逗號解析接線：found 進 pending 帶角色；unknown 列出；ambiguous 不自動進", () => {
  const r = lib.resolveTokens("930462,王小明,789012", users);
  assert(r.found.length === 2, "職編段（930462、789012）應命中 found");
  assert(r.found.some((f) => f.staffId === "930462"), "930462 應命中 found");
  assert(r.ambiguous.length === 1 && r.ambiguous[0].token === "王小明", "同名段應進 ambiguous，不自動挑");
  const staged = lib.stageResolvedPending([], r.found, "單位執行幹事");
  assert(staged.next.length === 2, "found 應進 pending");
  assert(staged.next[0].role === "單位執行幹事", "pending 應帶本次下拉選的角色（整批同一角色）");
  assert(staged.next[0].token === "930462", "pending 應保留原始輸入段");
  assert(staged.duplicates.length === 0, "首次加入無重複");
  // 對不上段：查無此人進 unknown，不影響已解析段。
  const partial = lib.resolveTokens("930462,999999", users);
  assert(partial.found.length === 1 && partial.unknown.length === 1, "部分成功：對得上進 found、對不上進 unknown");
  assert(partial.unknown[0].reason === "查無此人", "不存在者 reason 為查無此人");
  const staged2 = lib.stageResolvedPending([], partial.found, "單位執行幹事");
  assert(staged2.next.length === 1, "部分成功時對得上的段仍進 pending");
});

check("2. 工作小組角色：groupId 為小組 id、角色為組長類；各小組 pending 各自獨立", () => {
  const pending = [
    { staffId: "789012", name: "王小明", unitCode: "9B", token: "789012", role: "單位組長" },
    { staffId: "789013", name: "王小明", unitCode: "10A", token: "789013", role: "單位組員" },
  ];
  const plans = lib.planRoleMembershipWrites({ pending, users, groupId: "wg-1", replacements: [] });
  assert(plans.length === 2, "兩人各一筆寫入計畫");
  const p1 = plans.find((p) => p.staffId === "789012");
  assert(eq(p1.memberships, [{ groupId: "wg-1", roles: ["單位組長"] }]), "組長應登記於該小組 groupId");
  assert(p1.groupIds.includes("wg-1"), "groupIds 應含小組 id");
  assert(p1.roles.includes("單位組長"), "roles 應含新角色");
  const p2 = plans.find((p) => p.staffId === "789013");
  assert(eq(p2.memberships, [{ groupId: "wg-1", roles: ["單位組員"] }]), "組員同樣登記於該小組 groupId");
  // 已在小組者：mergeMembership 合併、不產生第二列（333333 已是 wg-1 組長，再加組員）。
  const merge = lib.planRoleMembershipWrites({
    pending: [{ staffId: "333333", name: "張組長", unitCode: "9B", token: "333333", role: "單位組員" }],
    users,
    groupId: "wg-1",
    replacements: [],
  });
  assert(merge.length === 1, "已在小組者仍一筆");
  assert(eq(merge[0].memberships, [{ groupId: "wg-1", roles: ["單位組長", "單位組員"] }]), "同群組合併角色、不產生第二列");
  has(blocksTs, "wgPending[wg.id]", "工作小組 pending 應按 wg.id 分開存放");
  has(blocksTs, "handleSaveWorkgroupMember", "每小組應有各自的儲存 handler");
});

check("3. 同名挑選：列候選、挑一個進 pending，另一位不進", () => {
  const r = lib.resolveTokens("王小明", users);
  assert(r.found.length === 0 && r.ambiguous.length === 1, "同名不自動進 found");
  assert(r.ambiguous[0].candidates.length === 2, "候選為兩位王小明");
  // 挑 789013（10A 的王小明）。
  const picked = r.ambiguous[0].candidates.find((c) => c.staffId === "789013");
  const staged = lib.stageResolvedPending([], [{ staffId: picked.staffId, name: picked.name, unitCode: picked.unitCode, token: "王小明" }], "單位組員");
  assert(staged.next.length === 1 && staged.next[0].staffId === "789013", "挑中的才進 pending");
  assert(!staged.next.some((p) => p.staffId === "789012"), "沒挑的另一位不進 pending");
  has(blocksTs, "pickOfficerAmbiguous", "幹部應有同名挑選後進暫存的接線");
  has(blocksTs, "pickWorkgroupAmbiguous", "工作小組應有同名挑選後進暫存的接線");
  has(blocksTs, "pickMemberAmbiguous", "人員應有同名挑選後進暫存的接線");
  has(blocksTs, "有多位同名，請挑一位", "同名應顯示候選挑選提示");
});

check("4. 部分成功與重複、停用：unknown 分流；暫存內重複列為重複；停用者不進 pending", () => {
  const r = lib.resolveTokens("930462,999999,111111", users);
  assert(r.found.length === 1, "只對得上的進 found");
  assert(r.unknown.some((u) => u.token === "999999" && u.reason === "查無此人"), "查無此人列出");
  assert(r.unknown.some((u) => u.token === "111111" && u.reason === "已停用"), "停用者列為已停用、不進 found");
  // 暫存內重複：同一人第二次加入（不同輸入段）列為重複。
  const first = lib.stageResolvedPending([], r.found, "單位執行幹事");
  const again = lib.stageResolvedPending(first.next, [{ staffId: "930462", name: "廖苡凱", unitCode: "9B", token: "廖苡凱" }], "單位執行幹事");
  assert(again.next.length === 1, "重複加入不應多一筆 pending");
  assert(again.duplicates.length === 1 && again.duplicates[0].reason === "重複", "暫存內重複應列為重複");
  // 儲存前驗證：已是同角色成員擋下（同一人可兼多角，僅同角色擋）。
  const issues = lib.validatePending(
    [{ staffId: "930462", name: "廖苡凱", unitCode: "9B", token: "930462", role: "單位召集人" }],
    { existingStaffIds: ["930462"], users },
  );
  assert(issues.length === 1 && issues[0].reason === "已是成員", "已持同角色者儲存時擋下");
  const otherRole = lib.validatePending(
    [{ staffId: "930462", name: "廖苡凱", unitCode: "9B", token: "930462", role: "單位執行幹事" }],
    { existingStaffIds: [], users },
  );
  assert(otherRole.length === 0, "兼任不同角色不應被已是成員擋下");
  has(blocksTs, "validatePending", "儲存時應先 validatePending，有問題列出不寫入");
});

check("5. 未儲存提醒：三方塊 pending 合計檢查；各方塊有 pending 才提醒；儲存鈕標示人數、無 pending 時 disabled", () => {
  const officer = [{ staffId: "789012", name: "王小明", unitCode: "9B", token: "789012", role: "單位執行幹事" }];
  const wg = [{ staffId: "789013", name: "王小明", unitCode: "10A", token: "789013", role: "單位組員" }];
  const member = [{ staffId: "333333", name: "張組長", unitCode: "9B", token: "333333" }];
  assert(lib.hasUnsavedPending([]) === false, "無暫存不提醒");
  assert(lib.hasUnsavedPending([...officer, ...wg, ...member]) === true, "三方塊 pending 合計有暫存即提醒");
  const msg = lib.unsavedLeaveMessage(officer);
  assert(typeof msg === "string" && msg.includes("1 位") && msg.includes("未儲存"), "提醒應含人數與未儲存");
  assert(lib.unsavedLeaveMessage([]) === null, "無暫存回傳 null");
  has(blocksTs, "hasUnsavedPending(officerPending)", "幹部方塊應以 hasUnsavedPending 檢查");
  has(blocksTs, "hasUnsavedPending(wgPending[wg.id]", "工作小組方塊應以 hasUnsavedPending 檢查");
  has(blocksTs, "hasUnsavedPending(memberPending)", "人員方塊應以 hasUnsavedPending 檢查");
  has(blocksTs, "unsavedLeaveMessage(officerPending)", "幹部方塊頂應顯示 unsavedLeaveMessage 提醒");
  has(blocksTs, "unsavedLeaveMessage(wgPending[wg.id]", "工作小組方塊頂應顯示提醒");
  has(blocksTs, "unsavedLeaveMessage(memberPending)", "人員方塊頂應顯示提醒");
  has(blocksTs, "儲存（{pending.length} 位未儲存）", "角色表儲存鈕應標示未儲存人數");
  has(blocksTs, "儲存（{memberPending.length} 位未儲存）", "人員儲存鈕應標示未儲存人數");
  has(blocksTs, "disabled={busy || pending.length === 0}", "無 pending 時儲存鈕應 disabled");
});

await check("6. 儲存後強制重讀：三條儲存路徑皆走 saveThenForceRefetch（commitInBatches → reloadAll）", async () => {
  const order = [];
  await lib.saveThenForceRefetch({
    save: async () => { order.push("save"); },
    reloadAll: async () => { order.push("reloadAll"); },
    forceServerRefetchFn: (s) => { order.push(`forceServerRefetch:${s}`); },
    clearRefCacheFn: () => { order.push("clearRefCache"); },
  });
  assert(
    eq(order, ["save", "forceServerRefetch:30", "clearRefCache", "reloadAll"]),
    `順序應為 save → forceServerRefetch → clearRefCache → reloadAll，實際為 ${order.join(" → ")}`,
  );
  has(blocksTs, "saveThenForceRefetch", "儲存後應走 saveThenForceRefetch");
  has(blocksTs, "commitInBatches", "寫入應走 commitInBatches");
  has(blocksTs, "handleSaveOfficer", "幹部應有儲存 handler");
  has(blocksTs, "handleSaveMember", "人員應有儲存 handler");
  has(blocksTs, "reloadAll", "儲存後應 reloadAll（經 saveThenForceRefetch 強制重讀）");
});

check("7. 召集人一位取代：儲存時才檢查；現任者同批移除；同批兩位新任擋下", () => {
  // 角色判定：幹部層級＋名稱含「召集人」，不寫死「品管組召集人」常數。
  assert(lib.isConvenerLikeRole("單位召集人") === true, "單位召集人應判定為召集人類角色");
  assert(lib.isConvenerLikeRole("單位執行幹事") === false, "執行幹事不是召集人類角色");
  assert(lib.isConvenerLikeRole("單位組長") === false, "組長不是召集人類角色");
  lacks(blocksTs, "ORG_ROLE_CONVENER", "不應寫死品管組召集人常數");
  // 現任 930462 為單位召集人；暫存加入 789012 為同一角色 → 列出現任者。
  const pending = [{ staffId: "789012", name: "王小明", unitCode: "9B", token: "789012", role: "單位召集人" }];
  const existingRows = [{ staffId: "930462", role: "單位召集人" }];
  const reps = lib.findConvenerReplacements(pending, existingRows);
  assert(reps.length === 1 && reps[0].holderStaffId === "930462", "應找出另一位現任召集人");
  // 同批寫入計畫：新任者取得角色、現任者被 stripRoleEverywhere 移除該角色。
  const plans = lib.planRoleMembershipWrites({ pending, users, groupId: "g9b", replacements: reps });
  const next = plans.find((p) => p.staffId === "789012");
  assert(eq(next.memberships, [{ groupId: "g9b", roles: ["單位召集人"] }]), "新任者應取得召集人角色");
  const prev = plans.find((p) => p.staffId === "930462");
  assert(eq(prev.memberships, []), "現任者該角色應被一併移除（其餘角色不受影響，此例無其他角色）");
  assert(!prev.roles.includes("單位召集人"), "現任者 roles 亦不應再含召集人");
  // 無現任者、或加入的就是現任者本人時不取代。
  assert(lib.findConvenerReplacements(pending, []).length === 0, "無現任者不取代");
  assert(
    lib.findConvenerReplacements(
      [{ staffId: "930462", name: "廖苡凱", unitCode: "9B", token: "930462", role: "單位召集人" }],
      existingRows,
    ).length === 0,
    "加入的就是現任者本人不取代",
  );
  // 同一批兩位新任召集人擋下。
  const dups = lib.findDuplicateConvenerPending([
    ...pending,
    { staffId: "789013", name: "王小明", unitCode: "10A", token: "789013", role: "單位召集人" },
  ]);
  assert(dups.length === 1 && dups[0] === "單位召集人", "同一批兩位新任召集人應擋下");
  has(blocksTs, "window.confirm", "召集人取代應於儲存時 window.confirm 後才寫入");
  has(blocksTs, "findConvenerReplacements", "應接 findConvenerReplacements");
  has(blocksTs, "findDuplicateConvenerPending", "應擋同一批兩位新任召集人");
});

check("8. 人員寫入差異：改 unitCode、職稱保留原值、含異動前後", () => {
  const plans = lib.planMemberUnitWrites({
    pending: [
      { staffId: "789012", name: "王小明", unitCode: "9B", token: "789012" },
      { staffId: "930462", name: "廖苡凱", unitCode: "9B", token: "930462" },
    ],
    users,
    titles,
  });
  assert(plans.length === 2, "兩人各一筆寫入計畫");
  const p1 = plans.find((p) => p.staffId === "789012");
  assert(p1.title === "護理師" && p1.titleId === "t2", "職稱應保留原值（titleId 優先）");
  assert(p1.beforeUnitCode === "9B", "應保留異動前單位（auditLogs before 用）");
  const p2 = plans.find((p) => p.staffId === "930462");
  assert(p2.title === "護理長" && p2.titleId === "t1", "護理長職稱亦保留原值");
  // titleId 為空時以 title 名稱找職稱。
  const noId = lib.planMemberUnitWrites({
    pending: [{ staffId: "789013", name: "王小明", unitCode: "10A", token: "789013" }],
    users: [{ staffId: "789013", name: "王小明", unitCode: "10A", title: "護理師", titleId: "", roles: [], memberships: [], status: "在職" }],
    titles,
  });
  assert(noId[0].title === "護理師" && noId[0].titleId === "t2", "titleId 為空時以 title 名稱找職稱");
  has(blocksTs, "planMemberUnitWrites", "人員儲存應接 planMemberUnitWrites");
  has(blocksTs, "人員單位異動", "人員寫入應記 auditLogs 人員單位異動 before/after");
  has(blocksTs, "before: { unitCode: p.beforeUnitCode", "auditLogs before 應含異動前單位與職稱");
});

check("9. 接線與範圍：逗號框＋提示＋本單位註記；挑選路徑進暫存；即寫 handler 只剩編輯／移除／小組管理", () => {
  has(blocksTs, "UNIFIED_ADD_COMMA_HINT", "逗號框旁應顯示 UNIFIED_ADD_COMMA_HINT");
  has(blocksTs, "本單位固定，不需選單位；加入後即歸屬本單位", "應加註本單位固定、不需選單位");
  has(blocksTs, "stageOfficerComma", "幹部應有逗號進暫存 handler");
  has(blocksTs, "stageWorkgroupComma", "工作小組應有逗號進暫存 handler");
  has(blocksTs, "stageMemberComma", "人員應有逗號進暫存 handler");
  has(blocksTs, "stageOfficerPick", "幹部 PersonPicker 挑選應進暫存、不即寫");
  has(blocksTs, "stageWorkgroupPick", "工作小組 PersonPicker 挑選應進暫存、不即寫");
  has(blocksTs, "stageMemberPick", "人員搜尋候選點選應進暫存、不即寫");
  has(blocksTs, "officerPending", "幹部應有獨立 pending 狀態");
  has(blocksTs, "memberPending", "人員應有獨立 pending 狀態");
  has(blocksTs, "handleChangeOfficer", "編輯角色維持即寫即存");
  has(blocksTs, "handleChangeWorkgroupMember", "小組編輯角色維持即寫即存");
  has(blocksTs, "handleRemoveOfficer", "移除幹部維持即寫即存");
  has(blocksTs, "handleRemoveWorkgroupMember", "移除小組成員維持即寫即存");
  has(blocksTs, "handleMemberRemove", "移出人員維持即寫即存");
  has(blocksTs, "handleCreateWorkGroup", "新增小組維持即寫即存");
  has(blocksTs, "handleRenameWorkGroup", "更名小組維持即寫即存");
  has(blocksTs, "handleDeleteWorkGroup", "刪除小組維持即寫即存");
  lacks(blocksTs, "handleAddOfficer(", "即寫加入幹部 handler 應已改為暫存");
  lacks(blocksTs, "handleAddWorkgroupMember(", "即寫加入小組成員 handler 應已改為暫存");
  lacks(blocksTs, "handleMemberAdd(", "即寫加入人員 handler 應已改為暫存");
  has(blocksTs, "mergeMembership", "寫入仍沿用 mergeMembership 語意");
  has(blocksTs, "deriveGroupIds", "寫入應推導 groupIds");
  has(blocksTs, "deriveStoredRoles", "寫入應推導 roles");
  has(blocksTs, "auditFields", "寫入應帶 auditFields");
});

check("10. 整合升版：v1.89.55；UnitEditPage 離開攔截由整合補上（登記中心＋返回前攔截＋beforeunload）", () => {
  has(versionTs, 'VERSION = "1.89.64"', "整合升版後應為 1.89.64");
  has(blocksTs, "beforeunload", "整合應補 beforeunload 離開提醒（比照 B1）");
  has(blocksTs, 'registerUnsavedPending("unit-edit-blocks"', "整合應登記 unit-edit-blocks");
});

console.log(`\npass: ${pass}`);
