/**
 * 品管組組織架構斷言測試（2026-12-05，純函式驗證＋靜態接線，無需 emulator）：
 * 1. 召集人一位（Q1 A）：已有召集人時選第二位回傳取代提示＋原因；無現任者直接通過。
 * 2. 工作小組 parentGroupId（Q5 A）：小組指向品管組；品管組清單排除小組。
 * 3. 組長多位平行（Q3 B）：findWorkGroupLeaders 回全部組長。
 * 4. 組長指派一位組員（Q10 A）：合法指派通過；指派非小組成員擋下；被指派者同時是組長擋下（Q4 C）；指派者非組長擋下。
 * 5. 角色清單一人多列（Q11 B）：兼兩小組者出兩列，欄位含工作小組名。
 * 6. 角色清單品管組層級列：無工作小組欄（空字串）、有品管組名。
 * 7. 自動帶入（文件，Q8 B）：類別同名組帶入；無同名組退回擬定單位所屬組；皆無留空不擋。
 * 8. 自動帶入（指標，Q8 B）：reviewGroupId＝groupId；工作小組留空。
 * 9. 七關組別限定（Q9 B）：審查員關只認該案小組組員，他組同名角色不可審；無綁定舊檔維持現況。
 * 10. 七關組別限定（Q9 B）：組長關只認該案小組組長；召集人關只認該案組召集人。
 * 11. 同一案一人一角（Q4 C）：同一人同時是組員＋組長時送審擋下並提示；單一角色通過。
 * 12. 遷移建議（Q7 C）：依 memberships 算出每組建議名單；召集人候選多位時警告請確認一位；未歸屬小組的組長列入。
 * 13. 遷移建議需確認才生效（Q7 C）：未確認前 confirmed 為 false；confirmMigration 只加確認欄位、不改 memberships。
 * 14. 呈報鏈（Q13 B）：預設組員→組長→召集人→副主任；自訂鏈依設定；未知層級退回預設不炸版；空鏈檢核不通過。
 * 15. 呈報上一層：組員審核後呈給組長（第一位為 primary，多位全列）；組長呈給召集人；最後一層回 null。
 * 16. 文件欄位：normalizeGuidelineDoc 舊檔缺兩欄補空；diffGuidelineDoc 含新欄位行；filterGuidelineDocs 可按 reviewGroupId 篩選。
 * 17. 靜態接線：GroupsPage 有「組織架構」頁籤；OrgStructureTab 引用 canEditOrgGroup；
 *     firestore.rules 含召集人更新／建小組／刪小組／改 memberships 的收斂 helper；
 *     文件表單有負責審核組下拉；指標表單有負責審核小組下拉。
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
  "/tmp/org-structure-test.ts",
  `export { checkConvenerReplacement, topLevelGroups, workGroupsOf, findWorkGroupLeaders, findWorkGroupMembers, findGroupConveners, assignReviewerToMember, buildOrgRoleRows, autoReviewGroupForDoc, autoReviewGroupForIndicator, buildApprovalScope, checkSingleRolePerCase, suggestOrgMigration, confirmMigration, DEFAULT_REPORT_CHAIN, resolveReportChain, validateReportChain, nextEscalationTarget, canEditOrgGroup, ORG_ROLE_CONVENER } from "${ROOT}/src/lib/orgStructure";\n` +
    `export { canDecideStep, decideApprovalStep, normalizeGuidelineDoc, emptyGuidelineDoc, diffGuidelineDoc, filterGuidelineDocs } from "${ROOT}/src/lib/documents";\n`,
);
await build({
  entryPoints: ["/tmp/org-structure-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/org-structure-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/org-structure-test.cjs")("/tmp/org-structure-test.cjs");

/* ---------- 測試資料 ---------- */
const groups = [
  { id: "g-ward", name: "病房組" },
  { id: "g-icu", name: "加護組" },
  { id: "g-ward-w1", name: "審查第一小組", parentGroupId: "g-ward" },
  { id: "g-ward-w2", name: "審查第二小組", parentGroupId: "g-ward" },
  { id: "照護標準", name: "照護標準" },
];
const units = [
  { code: "9A", name: "9A 病房", groupId: "g-ward" },
  { code: "ICU", name: "加護病房", groupId: "g-icu" },
];
const users = [
  { staffId: "1001", name: "陳召集", unitCode: "9A", title: "護理長", memberships: [{ groupId: "g-ward", roles: ["品管組召集人"] }] },
  { staffId: "1002", name: "林副召", unitCode: "9A", title: "護理師", memberships: [{ groupId: "g-ward", roles: ["品管組副召集人"] }] },
  { staffId: "1003", name: "王幹事", unitCode: "9A", title: "護理師", memberships: [{ groupId: "g-ward", roles: ["品管組執行幹事"] }] },
  { staffId: "1004", name: "張組長", unitCode: "9A", title: "組長", memberships: [{ groupId: "g-ward-w1", roles: ["品管組組長"] }] },
  { staffId: "1005", name: "李組長", unitCode: "9A", title: "護理師", memberships: [{ groupId: "g-ward-w1", roles: ["品管組組長"] }] },
  { staffId: "1006", name: "趙組員", unitCode: "9A", title: "護理師", memberships: [{ groupId: "g-ward-w1", roles: ["品管組審查員"] }] },
  { staffId: "1007", name: "錢組員", unitCode: "9A", title: "護理師", memberships: [{ groupId: "g-ward-w1", roles: ["品管組審查員"] }, { groupId: "g-ward-w2", roles: ["品管組審查員"] }] },
  { staffId: "1008", name: "孫他組", unitCode: "ICU", title: "護理師", memberships: [{ groupId: "g-icu", roles: ["品管組審查員"] }] },
  { staffId: "1009", name: "周雙角", unitCode: "9A", title: "護理師", memberships: [{ groupId: "g-ward-w1", roles: ["品管組審查員", "品管組組長"] }] },
  { staffId: "1010", name: "吳未歸", unitCode: "9A", title: "護理師", memberships: [{ groupId: "g-ward", roles: ["品管組組長"] }] },
  { staffId: "1011", name: "鄭副主任", unitCode: "9A", title: "副主任", memberships: [] },
];

/* ---------- 1. 召集人一位 ---------- */
check("1. 已有召集人時選第二位回傳取代提示＋原因", () => {
  const r = lib.checkConvenerReplacement(users, "g-ward", "1002");
  assert(r.ok === false, "應擋下並提示取代");
  assert(r.reason.includes("陳召集") && r.reason.includes("1001"), "原因須列出現任者姓名／職編");
  assert(r.reason.includes("只設一位"), "原因須說明召集人只設一位");
  assert(r.existing.length === 1 && r.existing[0].staffId === "1001", "existing 須為現任召集人");
});
check("1b. 無現任召集人／加入的就是現任者時直接通過", () => {
  assert(lib.checkConvenerReplacement(users, "g-icu", "1002").ok === true, "加護組無召集人應通過");
  assert(lib.checkConvenerReplacement(users, "g-ward", "1001").ok === true, "加入現任者本人應通過");
});

/* ---------- 2. 工作小組 ---------- */
check("2. workGroupsOf 只回該組小組；topLevelGroups 排除小組", () => {
  const wgs = lib.workGroupsOf(groups, "g-ward");
  assert(eq(wgs.map((g) => g.id), ["g-ward-w1", "g-ward-w2"]), "病房組應有兩小組");
  assert(lib.workGroupsOf(groups, "g-icu").length === 0, "加護組應無小組");
  const tops = lib.topLevelGroups(groups);
  assert(!tops.some((g) => g.id.startsWith("g-ward-w")), "頂層清單不可含工作小組");
  assert(tops.length === 3, "頂層應為病房組／加護組／照護標準");
});

/* ---------- 3. 組長多位平行 ---------- */
check("3. findWorkGroupLeaders 回全部組長", () => {
  const leaders = lib.findWorkGroupLeaders(users, "g-ward-w1");
  assert(eq(leaders.map((u) => u.staffId).sort(), ["1004", "1005", "1009"]), "第一小組應有 3 位組長（含雙角者）");
});

/* ---------- 4. 組長指派一位組員 ---------- */
check("4. 合法指派一位組員通過", () => {
  const r = lib.assignReviewerToMember("1004", "1006", "g-ward-w1", users);
  assert(r.ok === true, "組長指派同小組組員應通過");
  assert(eq(r.assignment, { workGroupId: "g-ward-w1", leaderId: "1004", memberId: "1006" }), "指派內容須正確");
});
check("4b. 指派非小組成員／指派者非組長擋下", () => {
  assert(lib.assignReviewerToMember("1004", "1008", "g-ward-w1", users).ok === false, "他組組員應擋下");
  assert(lib.assignReviewerToMember("1006", "1007", "g-ward-w1", users).ok === false, "非組長指派應擋下");
});
check("4c. 被指派者同時是組長擋下（Q4 C）", () => {
  const r = lib.assignReviewerToMember("1004", "1009", "g-ward-w1", users);
  assert(r.ok === false && r.reason.includes("一個角色"), "雙角者不得被指派為組員");
  assert(lib.assignReviewerToMember("1004", "1004", "g-ward-w1", users).ok === false, "指派自己應擋下");
});

/* ---------- 5-6. 角色清單 ---------- */
check("5. 角色清單一人多列：兼兩小組者出兩列", () => {
  const rows = lib.buildOrgRoleRows(users, groups, units);
  const qian = rows.filter((r) => r.staffId === "1007");
  assert(qian.length === 2, "錢組員兼兩小組應出兩列");
  assert(eq(qian.map((r) => r.workGroupName).sort(), ["審查第一小組", "審查第二小組"]), "兩列須各標工作小組");
  assert(qian.every((r) => r.groupName === "病房組"), "兩列品管組皆為病房組");
});
check("6. 品管組層級列無工作小組欄、有品管組名", () => {
  const rows = lib.buildOrgRoleRows(users, groups, units);
  const conv = rows.find((r) => r.staffId === "1001");
  assert(conv && conv.workGroupId === "" && conv.workGroupName === "", "召集人列工作小組須為空");
  assert(conv && conv.groupName === "病房組" && conv.role === "品管組召集人", "召集人列須標品管組與角色");
  const member = rows.find((r) => r.staffId === "1006");
  // v1.89.42：組員顯示名改為品管組工作小組組員（2026-12-06 定案，舊「組員／審查員」退役）。
  assert(member && member.roleLabel === "品管組工作小組組員", "組員顯示名須為品管組工作小組組員");
});

/* ---------- 7-8. 自動帶入 ---------- */
check("7. 文件自動帶入：類別同名組優先", () => {
  const r = lib.autoReviewGroupForDoc("照護標準", "9A", groups, units);
  assert(r.reviewGroupId === "照護標準", "類別同名品管組應帶入");
  assert(r.reviewWorkGroupId === "", "工作小組不自動帶入");
});
check("7b. 文件自動帶入：無同名組退回擬定單位所屬組；皆無留空", () => {
  const r = lib.autoReviewGroupForDoc("護理技術", "9A", groups, units);
  assert(r.reviewGroupId === "g-ward", "擬定單位 9A 所屬病房組應帶入");
  const none = lib.autoReviewGroupForDoc("護理技術", "未知單位", groups, units);
  assert(none.reviewGroupId === "" && none.reason.includes("留空"), "皆無對應應留空不擋");
});
check("8. 指標自動帶入：負責組＝所屬組別，工作小組留空", () => {
  const r = lib.autoReviewGroupForIndicator("g-ward");
  assert(r.reviewGroupId === "g-ward" && r.reviewWorkGroupId === "", "指標組別直接帶入、小組留空");
});

/* ---------- 9-11. 七關組別限定 ---------- */
function approvalDoc() {
  const base = lib.emptyGuidelineDoc();
  return {
    ...base,
    id: "gd-test",
    code: "TEST-001",
    name: "測試文件",
    status: "送審中",
    submittedBy: "9999",
    submittedByName: "送審者",
    ownerId: "9998",
    ownerName: "負責人",
    reviewGroupId: "g-ward",
    reviewWorkGroupId: "g-ward-w1",
    approvalSteps: [
      { phase: "專業審查", role: "專家", decision: "核准" },
      { phase: "專業審查", role: "專家", decision: "核准" },
      { phase: "專業審查", role: "督導", decision: "核准" },
      { phase: "行政審查", role: "審查員", decision: "待審核" },
      { phase: "行政審查", role: "組長", decision: "待審核" },
      { phase: "行政審查", role: "品管組召集人", decision: "待審核" },
      { phase: "行政審查", role: "副主任", decision: "待審核" },
    ],
  };
}
const actorOf = (id, roles = []) => ({ id, name: id, roles, title: "", isAdmin: false });
check("9. v1.89.27 審查員關收緊：無指派無人可審；有指派只認 assigneeId", () => {
  const doc = approvalDoc();
  const scope = lib.buildApprovalScope(doc, users);
  assert(scope && eq(scope.reviewerIds.sort(), ["1006", "1007", "1009"]), "scope 組員須為第一小組成員");
  const noAssignee = lib.canDecideStep(doc, 3, actorOf("1006"), scope);
  assert(noAssignee.ok === false && noAssignee.reason.includes("尚未指派"), "無指派時組員亦不可審（須組長先指派）");
  const assigned = { ...doc, approvalSteps: doc.approvalSteps.map((s, i) => (i === 3 ? { ...s, assigneeId: "1006", assigneeName: "趙組員" } : s)) };
  assert(lib.canDecideStep(assigned, 3, actorOf("1006"), scope).ok === true, "有指派時被指派者可審");
  const other = lib.canDecideStep(assigned, 3, actorOf("1008"), scope);
  assert(other.ok === false && other.reason.includes("已指派"), "有指派時其他人不可審");
});
check("9b. 無綁定舊檔維持現況（認角色名）", () => {
  const doc = { ...approvalDoc(), reviewGroupId: "", reviewWorkGroupId: "" };
  assert(lib.buildApprovalScope(doc, users) === undefined, "無綁定 scope 須為 undefined");
  const legacy = lib.canDecideStep(doc, 3, actorOf("1008", ["審查員"]), undefined);
  assert(legacy.ok === true, "舊檔無綁定時認角色名應可審");
});
check("10. 組長關只認該案小組組長；召集人關只認該案組召集人", () => {
  const doc = approvalDoc();
  doc.approvalSteps[3] = { ...doc.approvalSteps[3], decision: "核准", decidedBy: "趙組員" };
  const scope = lib.buildApprovalScope(doc, users);
  assert(lib.canDecideStep(doc, 4, actorOf("1004"), scope).ok === true, "該案組長可審組長關");
  assert(lib.canDecideStep(doc, 4, actorOf("1006"), scope).ok === false, "組員不可審組長關");
  doc.approvalSteps[4] = { ...doc.approvalSteps[4], decision: "核准", decidedBy: "張組長" };
  assert(lib.canDecideStep(doc, 5, actorOf("1001"), scope).ok === true, "該案召集人可審召集人關");
  assert(lib.canDecideStep(doc, 5, actorOf("1002"), scope).ok === false, "副召集人不可審召集人關");
});
check("11. 同一案一人一角：雙角者送審擋下並提示", () => {
  const doc = approvalDoc();
  const scope = lib.buildApprovalScope(doc, users);
  const r = lib.canDecideStep(doc, 3, actorOf("1009"), scope);
  assert(r.ok === false && r.reason.includes("兼任多個角色"), "雙角者不得決定任何一關");
  assert(lib.checkSingleRolePerCase("1009", ["品管組審查員", "品管組組長"]).ok === false, "checkSingleRolePerCase 雙角應擋下");
  assert(lib.checkSingleRolePerCase("1006", ["品管組審查員"]).ok === true, "單一角色應通過");
});

/* ---------- 12-13. 遷移建議 ---------- */
check("12. 遷移建議依 memberships 算出每組名單", () => {
  const sug = lib.suggestOrgMigration(users, groups);
  const ward = sug.find((s) => s.groupId === "g-ward");
  assert(ward && ward.conveners.map((u) => u.staffId).includes("1001"), "病房組召集人候選須含陳召集");
  assert(ward && ward.officers.map((u) => u.staffId).includes("1003"), "執行幹事候選須含王幹事");
  assert(
    ward && ward.leadersWithoutWorkGroup.map((u) => u.staffId).includes("1010"),
    "未歸屬小組的組長須列入",
  );
  assert(ward && !ward.leadersWithoutWorkGroup.map((u) => u.staffId).includes("1004"), "已有小組的組長不列入未歸屬");
});
check("12b. 召集人候選多位時警告請確認一位", () => {
  const more = [...users, { staffId: "1012", name: "陳二召", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward", roles: ["品管組召集人"] }] }];
  const sug = lib.suggestOrgMigration(more, groups);
  const ward = sug.find((s) => s.groupId === "g-ward");
  assert(ward && ward.warnings.some((w) => w.includes("多位") && w.includes("選一位")), "多位召集人須警告");
});
check("13. 遷移建議需確認才生效：未確認 false；確認只加欄位不改 memberships", () => {
  const sug = lib.suggestOrgMigration(users, groups);
  const ward = sug.find((s) => s.groupId === "g-ward");
  assert(ward && ward.confirmed === false, "未確認前 confirmed 須為 false");
  const before = JSON.stringify(users[0].memberships);
  const confirmed = lib.confirmMigration(groups[0], "0000", "2026-12-05T00:00:00.000Z");
  assert(confirmed.orgMigrationConfirmedBy === "0000" && confirmed.orgMigrationConfirmedAt === "2026-12-05T00:00:00.000Z", "確認須寫入確認者與時間");
  assert(JSON.stringify(users[0].memberships) === before, "確認不可改任何 memberships");
});

/* ---------- 14-15. 呈報鏈 ---------- */
check("14. 呈報鏈預設四層；自訂鏈依設定；未知層級退回預設", () => {
  assert(eq(lib.DEFAULT_REPORT_CHAIN, ["組員", "組長", "品管組召集人", "副主任"]), "預設鏈須為組員→組長→召集人→副主任");
  const custom = lib.resolveReportChain(groups[0], { ...groups[0], reportChain: ["組員", "品管組召集人", "副主任"] });
  assert(eq(custom, ["組員", "品管組召集人", "副主任"]), "自訂鏈（組員直呈召集人）須生效");
  const unknown = lib.resolveReportChain({ id: "g-x", name: "X", reportChain: ["組員", "不存在的層級"] });
  assert(eq(unknown, ["組員"]), "未知層級忽略、不炸版");
  const fallback = lib.resolveReportChain({ id: "g-x", name: "X" });
  assert(eq(fallback, ["組員", "組長", "品管組召集人", "副主任"]), "未設鏈用預設");
  assert(lib.validateReportChain([]).ok === false, "空鏈檢核不通過");
  assert(lib.validateReportChain(["組員", "組長"]).ok === true, "有效鏈檢核通過");
});
check("15. 呈報上一層：組員→組長（primary 為第一位）、組長→召集人、最後一層 null", () => {
  const args = { groupId: "g-ward", workGroupId: "g-ward-w1", users };
  const chain = [...lib.DEFAULT_REPORT_CHAIN];
  const toLeader = lib.nextEscalationTarget(chain, "組員", args);
  assert(toLeader && toLeader.level === "組長", "組員上一層須為組長");
  assert(toLeader && toLeader.primary && toLeader.primary.staffId === "1004", "primary 須為第一位組長");
  assert(toLeader && toLeader.all.length === 3, "多位組長須全列");
  const toConv = lib.nextEscalationTarget(chain, "組長", args);
  assert(toConv && toConv.level === "品管組召集人" && toConv.primary.staffId === "1001", "組長上一層須為召集人");
  assert(lib.nextEscalationTarget(chain, "副主任", args) === null, "最後一層須回 null");
});

/* ---------- 16. 文件欄位 ---------- */
check("16. normalize 舊檔缺兩欄補空；diff 含新欄位行；篩選可按負責組", () => {
  const oldDoc = lib.normalizeGuidelineDoc("gd-old", { code: "OLD-1", name: "舊檔" });
  assert(oldDoc.reviewGroupId === "" && oldDoc.reviewWorkGroupId === "", "舊檔缺欄位須補空字串");
  const a = { ...lib.emptyGuidelineDoc(), id: "gd-a", code: "A", name: "甲" };
  const b = { ...a, reviewGroupId: "g-ward", reviewWorkGroupId: "g-ward-w1" };
  const diff = lib.diffGuidelineDoc(a, b);
  assert(diff.some((l) => l.includes("負責審核品管組") && l.includes("g-ward")), "diff 須含負責審核品管組行");
  assert(diff.some((l) => l.includes("負責審核工作小組") && l.includes("g-ward-w1")), "diff 須含負責審核工作小組行");
  const rows = [
    { ...a, reviewGroupId: "g-ward" },
    { ...a, code: "B", reviewGroupId: "g-icu" },
    { ...a, code: "C", reviewGroupId: "" },
  ];
  const filtered = lib.filterGuidelineDocs(rows, { keyword: "", category: "", status: "", reviewGroupId: "g-ward" });
  assert(filtered.length === 1 && filtered[0].code === "A", "篩選應只回該組文件");
});

/* ---------- 17. 靜態接線 ---------- */
check("17. 靜態接線：頁籤／元件／rules／表單欄位", () => {
  const groupsPage = readFileSync(resolve(ROOT, "src/features/GroupsPage.tsx"), "utf8");
  assert(groupsPage.includes("組織架構") && groupsPage.includes("OrgStructureTab"), "GroupsPage 須有組織架構頁籤與元件");
  const tab = readFileSync(resolve(ROOT, "src/features/groups/tabs/OrgStructureTab.tsx"), "utf8");
  assert(tab.includes("canEditOrgGroup"), "組織架構頁須用 canEditOrgGroup 做 Q12 B 權限判斷");
  assert(tab.includes("checkConvenerReplacement"), "組織架構頁須處理召集人取代提示");
  // 2026-12-06：不做舊資料遷移建議功能，組織架構頁須移除遷移建議區塊
  assert(!tab.includes("suggestOrgMigration"), "組織架構頁不應再顯示遷移建議");
  assert(!tab.includes("舊資料遷移建議 — "), "組織架構頁不應再有遷移建議區塊");
  assert(!tab.includes("handleConfirmMigration"), "組織架構頁不應再有遷移確認處理");
  const rules = readFileSync(resolve(ROOT, "firestore.rules"), "utf8");
  for (const name of ["convenerGroupsUpdate", "convenerWorkGroupCreate", "convenerWorkGroupDelete", "convenerMembershipUpdate"]) {
    assert(rules.includes(name), `firestore.rules 須含 ${name}`);
  }
  const docsPage = readFileSync(resolve(ROOT, "src/features/DocumentsPage.tsx"), "utf8");
  assert(docsPage.includes("reviewGroupId") && docsPage.includes("負責審核的品管組"), "文件表單須有負責審核品管組下拉");
  assert(docsPage.includes("buildApprovalScope"), "文件送審須傳入組別限定 scope");
  const indPage = readFileSync(resolve(ROOT, "src/features/IndicatorsPage.tsx"), "utf8");
  assert(indPage.includes("reviewWorkGroupId") && indPage.includes("負責審核的工作小組"), "指標表單須有負責審核工作小組下拉");
  const orgLib = readFileSync(resolve(ROOT, "src/lib/orgStructure.ts"), "utf8");
  assert(orgLib.includes("TODO(呈報鏈通知)"), "呈報鏈通知未做須留註解");
});

console.log(`\nPASS ${pass} checks`);
