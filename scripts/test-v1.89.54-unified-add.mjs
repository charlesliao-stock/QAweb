/**
 * QI v1.89.54 A 件：加入流程統一共用核心（src/features/groups/model/unifiedAdd.ts）
 * 斷言測試（2026-12-09 定案）：
 * 1. 逗號解析：只認半形逗號 U+002C；混打、空白 trim、空段丟棄、全形逗號不分隔、重複去重。
 * 2. 解析比對：職編精確比對優先，否則姓名精確比對；對得上進 found、對不上進 unknown。
 * 3. 同名挑選：只打姓名遇同名列候選（ambiguous），由使用者挑一個。
 * 4. 部分成功：found／unknown 分流；停用者過濾（已停用不進 found）。
 * 5. 儲存前驗證：沿用 validateMemberRow 語意——重複、停用、已是成員擋下。
 * 6. 未儲存提醒 helper：有暫存才提醒、訊息含人數與「未儲存」。
 * 7. 儲存後強制重讀：save → forceServerRefetch → clearRefCache → reloadAll
 *    順序固定，且原始碼確實接 lib/cacheFirst 的 forceServerRefetch 與
 *    lib/refCache 的 clearRefCache（不是各自拼裝的假重讀）。
 * 8. 本件只加共用新檔＋新測試：不動 OrgStructureTab／UnitEditBlocks／
 *    useGroupsPanels／表單頁；A 件當下不升版號，整合升版時改為 1.89.54。
 * 12. 整合（Q2 A 遺留）：跨頁未儲存暫存登記 register／unregister／
 *    unsavedPendingCount／hasAnyUnsavedPending／unsavedPendingLeaveMessage／
 *    clearAllUnsavedPending——切 Org 頁籤、離開單位編輯頁、成員子頁頂部
 *    返回前檢查登記，有未儲存就提醒（放棄才清掉）。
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
  "/tmp/unified-add-v18954-test.ts",
  `export { COMMA_SEPARATOR, UNIFIED_ADD_COMMA_HINT, parseCommaList, resolveTokens, validatePending, hasUnsavedPending, unsavedLeaveMessage, saveThenForceRefetch, registerUnsavedPending, unsavedPendingCount, hasAnyUnsavedPending, unsavedPendingLeaveMessage, clearAllUnsavedPending } from "${ROOT}/src/features/groups/model/unifiedAdd";\n`,
);
await build({
  entryPoints: ["/tmp/unified-add-v18954-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/unified-add-v18954-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/unified-add-v18954-test.cjs")(
  "/tmp/unified-add-v18954-test.cjs",
);

const unifiedAddTs = readFileSync(
  resolve(ROOT, "src/features/groups/model/unifiedAdd.ts"),
  "utf8",
);
const versionTs = readFileSync(resolve(ROOT, "src/version.ts"), "utf8");

/** 測試用人員：含一對同名（王小明 ×2，單位不同）、一位停用者。 */
const users = [
  { staffId: "930462", name: "廖苡凱", unitCode: "9B", status: "在職" },
  { staffId: "789012", name: "王小明", unitCode: "9B", status: "在職" },
  { staffId: "789013", name: "王小明", unitCode: "10A", status: "在職" },
  { staffId: "111111", name: "陳大同", unitCode: "9B", status: "停用" },
  { staffId: "222222", name: "林停用", unitCode: "9B", status: "停用" },
];

check("1. 逗號解析：只認半形逗號；混打、空白 trim、空段丟棄、重複去重", () => {
  assert(lib.COMMA_SEPARATOR === ",", "分隔符應為半形逗號 U+002C");
  assert(
    JSON.stringify(lib.parseCommaList("930462,王小明,789012")) ===
      JSON.stringify(["930462", "王小明", "789012"]),
    "混打職編＋姓名應逐段解析",
  );
  assert(
    JSON.stringify(lib.parseCommaList(" 930462 , 王小明 ")) ===
      JSON.stringify(["930462", "王小明"]),
    "每段前後空白應 trim（空白不當分隔符、只是裝飾）",
  );
  assert(
    JSON.stringify(lib.parseCommaList("930462,,789012,")) ===
      JSON.stringify(["930462", "789012"]),
    "空段應丟棄（含首尾逗號）",
  );
  assert(
    JSON.stringify(lib.parseCommaList("930462,930462,王小明")) ===
      JSON.stringify(["930462", "王小明"]),
    "重複段只留第一次出現",
  );
  assert(lib.parseCommaList("").length === 0, "空字串應為空清單");
  assert(lib.parseCommaList("   ").length === 0, "只有空白應為空清單");
});

check("2. 全形逗號、換行不當分隔符", () => {
  assert(
    JSON.stringify(lib.parseCommaList("930462，王小明")) ===
      JSON.stringify(["930462，王小明"]),
    "全形逗號不切段，整段對不上才進 unknown",
  );
  assert(
    JSON.stringify(lib.parseCommaList("930462\n789012")) ===
      JSON.stringify(["930462\n789012"]),
    "換行不切段",
  );
  const r = lib.resolveTokens("930462，王小明", users);
  assert(r.found.length === 0, "全形逗號整段不應命中");
  assert(r.unknown.length === 1 && r.unknown[0].reason === "查無此人", "應列為查無此人");
  has(lib.UNIFIED_ADD_COMMA_HINT, "半形逗號", "UI 註明應寫半形逗號");
  has(lib.UNIFIED_ADD_COMMA_HINT, "全形逗號", "UI 註明應提醒全形逗號不當分隔符");
  has(lib.UNIFIED_ADD_COMMA_HINT, "930462,王小明,789012", "UI 註明應給範例");
});

check("3. 解析比對：職編優先、否則姓名；對得上進 found、對不上進 unknown", () => {
  const r = lib.resolveTokens("930462,王小明,999999", users);
  assert(r.found.length === 1 && r.found[0].staffId === "930462", "職編應精確命中");
  assert(r.found[0].token === "930462", "found 應保留原始輸入段");
  assert(r.unknown.length === 1 && r.unknown[0].token === "999999", "不存在的職編進 unknown");
  assert(r.unknown[0].reason === "查無此人", "不存在者 reason 為查無此人");
  // 姓名精確比對：包含不算（PersonPicker 的包含搜尋是另一條路，不混用）。
  const partial = lib.resolveTokens("王小", users);
  assert(partial.found.length === 0 && partial.unknown.length === 1, "姓名部分比對不應命中");
  const nameHit = lib.resolveTokens("廖苡凱", users);
  assert(nameHit.found.length === 1 && nameHit.found[0].staffId === "930462", "姓名精確比對應命中");
});

check("4. 同名挑選：只打姓名遇同名列候選，不自動挑", () => {
  const r = lib.resolveTokens("王小明", users);
  assert(r.found.length === 0, "同名不應自動進 found");
  assert(r.ambiguous.length === 1, "同名應進 ambiguous");
  assert(r.ambiguous[0].token === "王小明", "ambiguous 應保留原始 token");
  assert(r.ambiguous[0].candidates.length === 2, "候選應為兩位王小明");
  assert(
    r.ambiguous[0].candidates.some((c) => c.staffId === "789012") &&
      r.ambiguous[0].candidates.some((c) => c.staffId === "789013"),
    "候選應含兩位不同職編",
  );
});

check("5. 部分成功：對得上進 found、對不上進 unknown；跨段重複列為重複", () => {
  const r = lib.resolveTokens("930462,999999,王小明,廖苡凱", users);
  assert(r.found.length === 1 && r.found[0].staffId === "930462", "只對得上的進 found");
  assert(r.unknown.length === 2, "對不上的與重複的都進 unknown");
  assert(r.unknown.some((u) => u.token === "999999" && u.reason === "查無此人"), "查無此人列出");
  assert(r.unknown.some((u) => u.token === "廖苡凱" && u.reason === "重複"), "同一人跨段重複列為重複");
  assert(r.ambiguous.length === 1, "同名段仍進 ambiguous，不影響其他段");
});

check("6. 停用者過濾：職編直指停用者、姓名全是停用者、同名含停用者", () => {
  const byStaff = lib.resolveTokens("111111", users);
  assert(byStaff.found.length === 0, "停用者不進 found");
  assert(byStaff.unknown[0].reason === "已停用", "職編直指停用者應列已停用");
  const byName = lib.resolveTokens("林停用", users);
  assert(byName.found.length === 0 && byName.unknown[0].reason === "已停用", "姓名命中的全是停用者應列已停用");
  // 同名一人停用、一人在職：只列在職者為候選（停用者不過濾進候選）。
  const mixed = lib.resolveTokens("王小明", [
    ...users,
    { staffId: "789014", name: "王小明", unitCode: "11B", status: "停用" },
  ]);
  assert(mixed.ambiguous[0].candidates.length === 2, "候選只含在職者");
  assert(
    !mixed.ambiguous[0].candidates.some((c) => c.staffId === "789014"),
    "停用同名者不應出現在候選",
  );
});

check("7. 儲存前驗證：重複、停用、已是成員擋下；通過回傳空陣列", () => {
  const pending = [
    { staffId: "930462", name: "廖苡凱", unitCode: "9B", token: "930462" },
    { staffId: "789012", name: "王小明", unitCode: "9B", token: "789012" },
  ];
  assert(
    lib.validatePending(pending, { existingStaffIds: new Set(), users }).length === 0,
    "全部通過應回傳空陣列",
  );
  const dup = lib.validatePending([...pending, pending[0]], { existingStaffIds: new Set(), users });
  assert(dup.length === 1 && dup[0].reason === "重複", "暫存內重複應擋下");
  const member = lib.validatePending(pending, { existingStaffIds: new Set(["789012"]), users });
  assert(member.length === 1 && member[0].reason === "已是成員", "已是成員應擋下");
  const deactivated = lib.validatePending(
    [{ staffId: "111111", name: "陳大同", unitCode: "9B", token: "111111" }],
    { existingStaffIds: new Set(), users },
  );
  assert(deactivated.length === 1 && deactivated[0].reason === "已停用", "停用者應擋下");
  // existingStaffIds 傳陣列亦可（呼叫端不一定用 Set）。
  const asArray = lib.validatePending(pending, { existingStaffIds: ["930462"], users });
  assert(asArray.length === 1 && asArray[0].staffId === "930462", "existingStaffIds 陣列應同樣生效");
});

check("8. 未儲存提醒 helper：無暫存不提醒，有暫存提醒含人數", () => {
  assert(lib.hasUnsavedPending([]) === false, "無暫存應為 false");
  assert(
    lib.hasUnsavedPending([{ staffId: "930462", name: "廖苡凱", unitCode: "9B", token: "930462" }]) === true,
    "有暫存應為 true",
  );
  assert(lib.unsavedLeaveMessage([]) === null, "無暫存應回傳 null（不提醒）");
  const msg = lib.unsavedLeaveMessage([
    { staffId: "930462", name: "廖苡凱", unitCode: "9B", token: "930462" },
    { staffId: "789012", name: "王小明", unitCode: "9B", token: "789012" },
  ]);
  assert(typeof msg === "string" && msg.includes("2 位"), "提醒應含未儲存人數");
  has(msg, "未儲存", "提醒應寫明未儲存");
  has(msg, "放棄", "提醒應讓使用者選放棄（不是靜默丟棄）");
});

await check("9. 儲存後強制重讀：save → force → clear → reload 順序固定", async () => {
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
  // 預設秒數 30：不傳 forceSeconds 亦為 30。
  let seconds = 0;
  await lib.saveThenForceRefetch({
    save: async () => {},
    reloadAll: async () => {},
    forceServerRefetchFn: (s) => { seconds = s; },
    clearRefCacheFn: () => {},
  });
  assert(seconds === 30, "forceServerRefetch 預設窗口應為 30 秒");
});

check("10. 原始碼接線：helper 預設用 lib 的 forceServerRefetch＋clearRefCache", () => {
  has(unifiedAddTs, 'from "../../../lib/cacheFirst"', "應 import lib/cacheFirst");
  has(unifiedAddTs, "forceServerRefetch", "應呼叫 forceServerRefetch");
  has(unifiedAddTs, 'from "../../../lib/refCache"', "應 import lib/refCache");
  has(unifiedAddTs, "clearRefCache", "應呼叫 clearRefCache（清快取＋inflight，不只 invalidateRefCollection）");
  has(unifiedAddTs, "invalidateRefCollection", "應在註解說明為何不用 invalidateRefCollection（只清快取、不清 inflight）");
  has(unifiedAddTs, "saveThenForceRefetch", "應 export saveThenForceRefetch");
  has(unifiedAddTs, "resolveTokens", "應 export resolveTokens");
  has(unifiedAddTs, "parseCommaList", "應 export parseCommaList");
  has(unifiedAddTs, "validatePending", "應 export validatePending");
  has(unifiedAddTs, "unsavedLeaveMessage", "應 export unsavedLeaveMessage");
});

check("11. 整合升版：v1.89.55（A 件當下不升版，整合時改為 1.89.54）", () => {
  has(versionTs, 'VERSION = "1.89.73"', "整合升版後應為 1.89.73");
});

check("12. 跨頁未儲存登記：register／合計／提醒／放棄清除／取消登記", () => {
  assert(lib.unsavedPendingCount() === 0, "初始無登記應為 0");
  assert(lib.hasAnyUnsavedPending() === false, "初始無登記應為 false");
  assert(lib.unsavedPendingLeaveMessage() === null, "初始無登記應回傳 null（不提醒）");
  let clearedA = 0;
  let clearedB = 0;
  const unregA = lib.registerUnsavedPending("org-structure", {
    getCount: () => 2,
    clear: () => { clearedA++; },
  });
  const unregB = lib.registerUnsavedPending("unit-edit-blocks", {
    getCount: () => 3,
    clear: () => { clearedB++; },
  });
  assert(lib.unsavedPendingCount() === 5, "兩入口合計應為 5");
  assert(lib.hasAnyUnsavedPending() === true, "有登記且筆數 > 0 應為 true");
  const msg = lib.unsavedPendingLeaveMessage();
  assert(typeof msg === "string" && msg.includes("5 項"), "提醒應含未儲存合計項數");
  has(msg, "未儲存", "提醒應寫明未儲存");
  has(msg, "放棄", "提醒應讓使用者選放棄（不是靜默丟棄）");
  // 同 key 重新登記應取代舊入口（不重複計數）。
  const unregA2 = lib.registerUnsavedPending("org-structure", {
    getCount: () => 1,
    clear: () => { clearedA++; },
  });
  assert(lib.unsavedPendingCount() === 4, "同 key 取代後合計應為 1＋3＝4");
  // 舊的取消登記函式不應刪掉新入口（guard：只有同一 entry 才刪）。
  unregA();
  assert(lib.unsavedPendingCount() === 4, "舊 unregister 不應刪掉取代後的新入口");
  // 取消登記：該入口不再計數。
  unregB();
  assert(lib.unsavedPendingCount() === 1, "取消登記後只剩 org-structure 的 1 項");
  // 放棄清除：調用各入口 clear，合計歸零。
  lib.clearAllUnsavedPending();
  assert(clearedA === 1, "clearAll 應調用 org-structure 的 clear");
  assert(clearedB === 0, "已取消登記的入口不應再被 clear");
  unregA2();
  assert(lib.unsavedPendingCount() === 0, "全部取消登記後應為 0");
  assert(lib.unsavedPendingLeaveMessage() === null, "歸零後應回傳 null");
  // 原始碼接線：三件登記、兩殼攔截。
  has(unifiedAddTs, "registerUnsavedPending", "應 export registerUnsavedPending");
  has(unifiedAddTs, "clearAllUnsavedPending", "應 export clearAllUnsavedPending");
  has(unifiedAddTs, "hasAnyUnsavedPending", "應 export hasAnyUnsavedPending");
  has(unifiedAddTs, "unsavedPendingLeaveMessage", "應 export unsavedPendingLeaveMessage");
  const orgTs = readFileSync(resolve(ROOT, "src/features/groups/tabs/OrgStructureTab.tsx"), "utf8");
  has(orgTs, 'registerUnsavedPending("org-structure"', "B1 應登記 org-structure");
  const blocksTs = readFileSync(resolve(ROOT, "src/features/groups/tabs/units/UnitEditBlocks.tsx"), "utf8");
  has(blocksTs, 'registerUnsavedPending("unit-edit-blocks"', "B2 應登記 unit-edit-blocks");
  const actionsTs = readFileSync(resolve(ROOT, "src/features/groups/hooks/useGroupsMemberActions.ts"), "utf8");
  has(actionsTs, 'registerUnsavedPending("member-panels"', "C 應登記 member-panels");
  const groupsTs = readFileSync(resolve(ROOT, "src/features/GroupsPage.tsx"), "utf8");
  has(groupsTs, "hasAnyUnsavedPending()", "GroupsPage 切頁籤／返回前應檢查登記");
  has(groupsTs, "clearAllUnsavedPending()", "GroupsPage 放棄時應清掉全部暫存");
  const editTs = readFileSync(resolve(ROOT, "src/features/groups/tabs/units/UnitEditPage.tsx"), "utf8");
  has(editTs, "hasAnyUnsavedPending()", "UnitEditPage 返回前應檢查登記");
  has(editTs, "clearAllUnsavedPending()", "UnitEditPage 放棄時應清掉全部暫存");
});

console.log(`\npass: ${pass}`);
