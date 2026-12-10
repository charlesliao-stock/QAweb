import { build } from "esbuild";
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT } from "./lib/paths.mjs";

const entry = `
import { can, emptyPermissions, GROUP_ONLY_PERM_KEYS, PAGE_PERMISSION_ITEMS, pagePermissionKey, SHARED_PERM_KEYS } from "${ROOT}/src/lib/permissions";
export { can, emptyPermissions, GROUP_ONLY_PERM_KEYS, PAGE_PERMISSION_ITEMS, pagePermissionKey, SHARED_PERM_KEYS };
`;
writeFileSync("/tmp/review-permissions-test.ts", entry);
await build({
  entryPoints: ["/tmp/review-permissions-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/review-permissions-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/review-permissions-test.cjs")("/tmp/review-permissions-test.cjs");
const appSource = readFileSync(resolve(ROOT, "src/app/App.tsx"), "utf8");

let passed = 0;
function check(name, condition) {
  if (!condition) throw new Error(`FAIL: ${name}`);
  passed++;
  console.log(`ok - ${name}`);
}
function template(category, name, enabled, cross = false) {
  const permissions = lib.emptyPermissions();
  permissions["page.review"] = enabled;
  return { category, name, permissions, cross };
}

check("my-review maps to dedicated page.review key", lib.pagePermissionKey("my-review") === "page.review");
check("App sidebar uses canViewPage to filter each page entry", appSource.includes("group.items.filter((item) => canViewPage(item.id as PageId))"));
check("App page guard uses pagePermissionKey and redirects inaccessible pages", appSource.includes("const key = pagePermissionKey(target);") && appSource.includes("if (!permissionsReady || canViewPage(page)) return;"));
check("App mobile menu includes 審核作業 and applies the same page guard", appSource.includes('{ id: "my-review", label: "審核作業"') && appSource.includes("].filter((item) => canViewPage(item.id as PageId))"));
check("page.review is shown in permission matrix", lib.PAGE_PERMISSION_ITEMS.some((item) => item.key === "page.review"));
check("page.review is shared by title and role categories", lib.SHARED_PERM_KEYS.includes("page.review"));
check("page.review is not accidentally group-only", !lib.GROUP_ONLY_PERM_KEYS.includes("page.review"));

const titleCatalog = {
  templates: { "unit:督導": template("unit", "督導", true, true) },
  unitGroups: {},
};
const supervisor = { roles: [], memberships: [], title: "督導", unitCode: "unit-103" };
check("督導職稱範本授權可顯示審核作業", lib.can(supervisor, "page.review", titleCatalog));
check("審核作業授權不會連帶授予文件管理", !lib.can(supervisor, "page.documents", titleCatalog));

const nurseCatalog = {
  templates: { "unit:護理師": template("unit", "護理師", true) },
  unitGroups: {},
  titleNamesById: { "title-nurse": "護理師" },
};
const nurseWithLegacyLabel = {
  roles: ["一般人員"],
  memberships: [],
  title: "護理師/護士",
  titleId: "title-nurse",
  unitCode: "unit-103",
};
check("titleId 以職稱主檔對齊別名，使用管理頁範本授權護理師", lib.can(nurseWithLegacyLabel, "page.review", nurseCatalog));
check("titleId 對齊後仍以權限範本勾選控制授權", !lib.can(nurseWithLegacyLabel, "page.review", { ...nurseCatalog, templates: { "unit:護理師": template("unit", "護理師", false) } }));

const groupRoleCatalog = {
  templates: { "group:委員會召集人": template("group", "委員會召集人", true) },
  unitGroups: {},
};
const groupRoleUser = {
  roles: ["委員會召集人"],
  memberships: [{ groupId: "g-committee", roles: ["委員會召集人"] }],
  title: "",
  unitCode: "unit-103",
};
check("群組角色範本授權可顯示審核作業", lib.can(groupRoleUser, "page.review", groupRoleCatalog));
check("群組角色未跨範圍時不能取得其他群組資料的頁面授權", !lib.can(groupRoleUser, "page.review", groupRoleCatalog, "g-other"));

const unitRoleCatalog = {
  templates: { "unitRole:單位召集人": template("unitRole", "單位召集人", true, true) },
  unitGroups: {},
};
const unitRoleUser = {
  roles: ["單位召集人"],
  memberships: [{ groupId: "g-unit", roles: ["單位召集人"] }],
  title: "",
  unitCode: "unit-103",
};
check("單位角色範本授權可顯示審核作業", lib.can(unitRoleUser, "page.review", unitRoleCatalog));
check("新權限鍵缺省維持 false", !lib.can(supervisor, "page.review", { templates: { "unit:督導": template("unit", "督導", false) }, unitGroups: {} }));

console.log(`\n${passed} permission checks passed`);
