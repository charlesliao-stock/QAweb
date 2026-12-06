/**
 * 角色改名＋角色成員管理六欄測試（2026-12-06，v1.89.42）：
 * 使用者定案：品管組組長→品管組工作小組組長、品管組組員（底層品管組審查員）
 * →品管組工作小組組員，只改顯示、儲存名不變；角色成員管理清單改為
 * 品管組、工作小組、角色、單位、職編、姓名六欄；單位名稱與代號相同時
 * 只顯示一次（舊版「9B 9B」）。
 *
 * 做法：esbuild 打包真正的 src/lib/orgLevels、orgStructure、roleIdentity
 * （皆為純函式，不連 Firestore／Supabase）。另以靜態接線檢查角色成員
 * 管理頁的六欄順序與 groupQiLabels 使用。
 *
 * 測試資料（使用者範例）：標準組（品管組）下有衛教教材組（工作小組），
 * 930462 廖O凱 9B 為衛教教材組組長；另有一位同小組組員、一位標準組
 * 召集人、一位兼兩小組者。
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
  "/tmp/role-display-test.ts",
  `export { displayRoleName, ROLE_DISPLAY_NAMES, ROLE_SEED_ORDER, NEW_ROLES } from "${ROOT}/src/lib/orgLevels";\n` +
    `export { ORG_ROLE_LEADER, ORG_ROLE_REVIEWER, resolveQiSubgroupLabels, buildOrgRoleRows } from "${ROOT}/src/lib/orgStructure";\n` +
    `export { groupedRolesSegments, groupedRolesLabel, formatUnitLabel } from "${ROOT}/src/lib/roleIdentity";\n`,
);
await build({
  entryPoints: ["/tmp/role-display-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/role-display-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/role-display-test.cjs")("/tmp/role-display-test.cjs");

/* ---------- 測試資料 ---------- */
const groups = [
  { id: "g-std", name: "標準組" },
  { id: "g-edu", name: "衛教教材組", parentGroupId: "g-std" },
  { id: "g-tumor", name: "腫瘤組" },
  { id: "g-doc", name: "作業指導書組", parentGroupId: "g-tumor" },
];
const units = [
  { code: "9B", name: "9B", groupId: "g-std" },
  { code: "10A", name: "10A", groupId: "g-tumor" },
  { code: "13EN", name: "13EN", groupId: "g-tumor" },
  { code: "9A", name: "9A 病房", groupId: "g-std" },
];
const users = [
  { staffId: "930462", name: "廖O凱", unitCode: "9B", title: "護理師", memberships: [{ groupId: "g-edu", roles: ["品管組組長"] }] },
  { staffId: "930463", name: "陳組員", unitCode: "9B", title: "護理師", memberships: [{ groupId: "g-edu", roles: ["品管組審查員"] }] },
  { staffId: "930464", name: "林召集", unitCode: "9A", title: "護理長", memberships: [{ groupId: "g-std", roles: ["品管組召集人"] }] },
  { staffId: "930465", name: "王兼任", unitCode: "10A", title: "護理師", memberships: [{ groupId: "g-edu", roles: ["品管組審查員"] }, { groupId: "g-doc", roles: ["品管組組長"] }] },
  { staffId: "930466", name: "張未歸", unitCode: "9A", title: "護理師", memberships: [{ groupId: "g-std", roles: ["品管組組長"] }] },
];

/* ---------- 1. 顯示名對照 ---------- */
check("1. 品管組組長顯示為品管組工作小組組長", () => {
  assert(lib.displayRoleName("品管組組長") === "品管組工作小組組長", "組長顯示名錯誤");
});
check("1b. 品管組審查員（使用者稱組員）顯示為品管組工作小組組員", () => {
  assert(lib.displayRoleName("品管組審查員") === "品管組工作小組組員", "組員顯示名錯誤");
});
check("1c. 其他角色名原樣回傳", () => {
  assert(lib.displayRoleName("品管組召集人") === "品管組召集人", "召集人不應改名");
  assert(lib.displayRoleName("品管組執行幹事") === "品管組執行幹事", "執行幹事不應改名");
  assert(lib.displayRoleName("系統管理員") === "系統管理員", "未知角色應原樣回傳");
});
check("1d. 儲存名不變（不需資料遷移）", () => {
  assert(lib.ORG_ROLE_LEADER === "品管組組長", "儲存名品管組組長不得改");
  assert(lib.ORG_ROLE_REVIEWER === "品管組審查員", "儲存名品管組審查員不得改");
  assert(lib.ROLE_SEED_ORDER["品管組組長"] === 3, "順序對照仍用儲存名");
  assert(lib.NEW_ROLES.some((r) => r.name === "品管組組長"), "種子角色仍用儲存名");
  assert(lib.ROLE_DISPLAY_NAMES["品管組組長"] === "品管組工作小組組長", "對照表須含組長");
  assert(lib.ROLE_DISPLAY_NAMES["品管組審查員"] === "品管組工作小組組員", "對照表須含組員");
});

/* ---------- 2. 品管組／工作小組兩欄推導 ---------- */
check("2. 工作小組列：品管組＝父層、 工作小組＝本身", () => {
  assert(eq(lib.resolveQiSubgroupLabels(groups, "g-edu"), { qiGroup: "標準組", subgroup: "衛教教材組" }), "衛教教材組應解析為標準組／衛教教材組");
  assert(eq(lib.resolveQiSubgroupLabels(groups, "g-doc"), { qiGroup: "腫瘤組", subgroup: "作業指導書組" }), "作業指導書組應解析為腫瘤組／作業指導書組");
});
check("2b. 頂層品管組列：品管組＝本身、工作小組為空", () => {
  assert(eq(lib.resolveQiSubgroupLabels(groups, "g-std"), { qiGroup: "標準組", subgroup: "" }), "直接指向品管組時工作小組應為空");
});
check("2c. 未知群組 id 不炸版", () => {
  assert(eq(lib.resolveQiSubgroupLabels(groups, "g-missing"), { qiGroup: "g-missing", subgroup: "" }), "未知 id 應回傳 id 本身");
});

/* ---------- 3. 使用者範例列（六欄） ---------- */
check("3. 範例列：930462 廖O凱＝標準組／衛教教材組／品管組工作小組組長／9B", () => {
  const rows = lib.buildOrgRoleRows(users, groups, units);
  const row = rows.find((r) => r.staffId === "930462");
  assert(row, "應有 930462 的列");
  assert(row.groupName === "標準組", `品管組應為標準組，實際 ${row.groupName}`);
  assert(row.workGroupName === "衛教教材組", `工作小組應為衛教教材組，實際 ${row.workGroupName}`);
  assert(row.roleLabel === "品管組工作小組組長", `角色應為品管組工作小組組長，實際 ${row.roleLabel}`);
  assert(row.role === "品管組組長", "底層角色仍為儲存名品管組組長");
  assert(row.unitCode === "9B", `單位應為 9B，實際 ${row.unitCode}`);
  assert(row.name === "廖O凱", `姓名應為廖O凱，實際 ${row.name}`);
});
check("3b. 同小組組員顯示為品管組工作小組組員", () => {
  const rows = lib.buildOrgRoleRows(users, groups, units);
  const row = rows.find((r) => r.staffId === "930463");
  assert(row && row.roleLabel === "品管組工作小組組員", `組員顯示名錯誤，實際 ${row?.roleLabel}`);
  assert(row && row.groupName === "標準組" && row.workGroupName === "衛教教材組", "組員亦應解析父層品管組");
});
check("3c. 品管組層級列不受影響（召集人原樣、無工作小組）", () => {
  const rows = lib.buildOrgRoleRows(users, groups, units);
  const row = rows.find((r) => r.staffId === "930464");
  assert(row && row.roleLabel === "品管組召集人", `召集人顯示名應原樣，實際 ${row?.roleLabel}`);
  assert(row && row.workGroupName === "", "召集人列工作小組應為空");
  assert(row && row.groupName === "標準組", "召集人品管組應為標準組");
});
check("3d. 一人兼兩小組出一人兩列", () => {
  const rows = lib.buildOrgRoleRows(users, groups, units);
  const mine = rows.filter((r) => r.staffId === "930465");
  assert(mine.length === 2, `兼任者應有兩列，實際 ${mine.length} 列`);
  assert(mine.some((r) => r.workGroupName === "衛教教材組" && r.roleLabel === "品管組工作小組組員"), "應含衛教教材組組員列");
  assert(mine.some((r) => r.workGroupName === "作業指導書組" && r.roleLabel === "品管組工作小組組長"), "應含作業指導書組組長列");
});
check("3e. 未歸屬小組的組長不列入組織角色清單（Q7 C：不自動指派，待管理員指派）", () => {
  const rows = lib.buildOrgRoleRows(users, groups, units);
  const row = rows.find((r) => r.staffId === "930466");
  assert(!row, "直接掛在品管組下的組長不應出現在組織角色清單");
  // 但角色成員管理頁的兩欄推導仍給出品管組名、工作小組為空（見 2b）。
  assert(eq(lib.resolveQiSubgroupLabels(groups, "g-std"), { qiGroup: "標準組", subgroup: "" }), "推導應為標準組／空");
});

/* ---------- 4. 人員清單角色欄（共用標籤） ---------- */
check("4. groupedRolesSegments 角色轉顯示名", () => {
  const groupNameOf = (id) => groups.find((g) => g.id === id)?.name ?? id;
  const segments = lib.groupedRolesSegments(
    [{ groupId: "g-edu", roles: ["品管組組長", "品管組審查員"] }],
    groupNameOf,
  );
  assert(segments.length === 1, "應有一段");
  assert(segments[0].label === "衛教教材組", "段標籤為工作小組名");
  assert(eq(segments[0].roles, ["品管組工作小組組長", "品管組工作小組組員"]), `段內角色應為顯示名，實際 ${JSON.stringify(segments[0].roles)}`);
});
check("4b. groupedRolesLabel 含顯示名", () => {
  const groupNameOf = (id) => groups.find((g) => g.id === id)?.name ?? id;
  const label = lib.groupedRolesLabel(
    [{ groupId: "g-edu", roles: ["品管組組長"] }],
    groupNameOf,
  );
  assert(label === "衛教教材組：品管組工作小組組長", `標籤錯誤，實際 ${label}`);
});

/* ---------- 5. 單位去重 ---------- */
check("5. 單位名稱與代號相同時只顯示一次", () => {
  assert(lib.formatUnitLabel({ code: "9B", name: "9B" }, "9B") === "9B", "9B 不應顯示為 9B 9B");
  assert(lib.formatUnitLabel({ code: "10A", name: "10A" }, "10A") === "10A", "10A 不應重複");
  assert(lib.formatUnitLabel({ code: "13EN", name: "13EN" }, "13EN") === "13EN", "13EN 不應重複");
  assert(lib.formatUnitLabel({ code: "ND", name: "ND" }, "ND") === "ND", "ND 不應重複");
});
check("5b. 名稱不同時維持「代號 名稱」", () => {
  assert(lib.formatUnitLabel({ code: "9A", name: "9A 病房" }, "9A") === "9A 9A 病房", "名稱不同時應保留兩者");
  assert(lib.formatUnitLabel({ code: "9B", name: "" }, "9B") === "9B", "無名稱時只顯示代號");
  assert(lib.formatUnitLabel(undefined, "9B") === "9B", "查無單位時回傳代號");
});

/* ---------- 6. 靜態接線：角色成員管理頁六欄 ---------- */
const panels = readFileSync(resolve(ROOT, "src/features/groups/hooks/useGroupsPanels.tsx"), "utf8");
check("6. 角色成員管理 leadingColumns 順序為品管組、工作小組、角色、單位", () => {
  const idx = (label) => panels.indexOf(`label: "${label}"`);
  assert(idx("品管組") > 0 && idx("工作小組") > 0 && idx("角色") > 0 && idx("單位") > 0, "四欄標籤皆須存在");
  assert(idx("品管組") < idx("工作小組") && idx("工作小組") < idx("角色") && idx("角色") < idx("單位"), "欄位順序須為品管組→工作小組→角色→單位");
});
check("6b. 成員列以 groupQiLabels 推導兩欄、以 displayRoleName 顯示角色", () => {
  assert(panels.includes("groupQiLabels(membership.groupId).qiGroup"), "品管組欄須用 groupQiLabels 推導");
  assert(panels.includes("groupQiLabels(membership.groupId).subgroup"), "工作小組欄須用 groupQiLabels 推導");
  assert(panels.includes("role: displayRoleName(managingRole.name)"), "角色欄須用顯示名");
  assert(panels.includes("title={`角色「${displayRoleName(managingRole.name)}」的成員`}"), "清單標題須用顯示名");
});
check("6c. 角色清單表用顯示名", () => {
  assert(panels.includes("{displayRoleName(row.name)}"), "角色清單表須用顯示名");
});
check("6d. 版號已升至 1.89.42", () => {
  const version = readFileSync(resolve(ROOT, "src/version.ts"), "utf8");
  assert(version.includes('VERSION = "1.89.42"'), "版號應為 1.89.42");
});

console.log(`\nPASS (${pass} checks)`);
