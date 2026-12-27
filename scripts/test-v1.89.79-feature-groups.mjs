import { build } from "esbuild";
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT } from "./lib/paths.mjs";

const entry = `
import { FEATURE_GROUPS, DEFAULT_FEATURE_GROUP_SETTINGS, normalizeFeatureGroupSettings, featureGroupOfPage, isPageGroupEnabled } from "${ROOT}/src/lib/featureGroups";
export { FEATURE_GROUPS, DEFAULT_FEATURE_GROUP_SETTINGS, normalizeFeatureGroupSettings, featureGroupOfPage, isPageGroupEnabled };
`;
writeFileSync("/tmp/feature-groups-test.ts", entry);
await build({
  entryPoints: ["/tmp/feature-groups-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/feature-groups-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/feature-groups-test.cjs")("/tmp/feature-groups-test.cjs");
const appSource = readFileSync(resolve(ROOT, "src/app/App.tsx"), "utf8");
const adminSource = readFileSync(resolve(ROOT, "src/features/AdminPage.tsx"), "utf8");
const sectionSource = readFileSync(resolve(ROOT, "src/features/FeatureGroupsSection.tsx"), "utf8");

let passed = 0;
function check(name, condition) {
  if (!condition) throw new Error(`FAIL: ${name}`);
  passed++;
  console.log(`ok - ${name}`);
}

// 預設：文件指標管理、審核作業停用，其餘啟用
check("default documentsIndicators disabled", lib.DEFAULT_FEATURE_GROUP_SETTINGS.documentsIndicators === false);
check("default review disabled", lib.DEFAULT_FEATURE_GROUP_SETTINGS.review === false);
check("default dashboard enabled", lib.DEFAULT_FEATURE_GROUP_SETTINGS.dashboard === true);
check("default qualityAudit enabled", lib.DEFAULT_FEATURE_GROUP_SETTINGS.qualityAudit === true);
check("default improvement enabled", lib.DEFAULT_FEATURE_GROUP_SETTINGS.improvement === true);
check("default systemAdmin enabled", lib.DEFAULT_FEATURE_GROUP_SETTINGS.systemAdmin === true);

// normalize：無紀錄用預設、boolean 覆寫、非 boolean 退回預設、系統管理強制啟用
check("normalize null uses defaults", lib.normalizeFeatureGroupSettings(null).review === false);
check("normalize override enables review", lib.normalizeFeatureGroupSettings({ review: true }).review === true);
check("normalize non-boolean falls back", lib.normalizeFeatureGroupSettings({ review: "yes" }).review === false);
check("normalize forces systemAdmin on", lib.normalizeFeatureGroupSettings({ systemAdmin: false }).systemAdmin === true);

// 頁面歸屬與停用判斷
const defaults = lib.normalizeFeatureGroupSettings(null);
check("documents page disabled by default", lib.isPageGroupEnabled("documents", defaults) === false);
check("overview page disabled by default", lib.isPageGroupEnabled("overview", defaults) === false);
check("my-review page disabled by default", lib.isPageGroupEnabled("my-review", defaults) === false);
check("review settings pages disabled by default", lib.isPageGroupEnabled("review-flow-settings", defaults) === false);
check("doc-indicator link settings disabled with documents group", lib.isPageGroupEnabled("doc-indicator-link-settings", defaults) === false);
check("audit page still enabled (指標資料供品管審查)", lib.isPageGroupEnabled("audit", defaults) === true);
check("schedule/results enabled", lib.isPageGroupEnabled("schedule", defaults) && lib.isPageGroupEnabled("results", defaults));
check("admin page always enabled", lib.isPageGroupEnabled("admin", lib.normalizeFeatureGroupSettings({ systemAdmin: false })) === true);
check("every nav page belongs to a group", ["dashboard","documents","overview","my-review","schedule","audit","results","handoff","capa","groups","admin","permissions"].every((p) => lib.featureGroupOfPage(p) !== null));
check("systemAdmin not toggleable", lib.FEATURE_GROUPS.find((g) => g.key === "systemAdmin").toggleable === false);

// App 接線：側邊欄隱藏、canViewPage 擋下、停用訊息、設定載入
check("sidebar hides disabled group", appSource.includes("if (!featureGroups[group.groupKey]) return null;"));
check("canViewPage blocks disabled group pages", appSource.includes("if (!isPageGroupEnabled(target, featureGroups)) return false;"));
check("disabled page shows message", appSource.includes("此功能暫時停用"));
check("settings loaded from system config", appSource.includes("normalizeFeatureGroupSettings(data?.featureGroups)"));
check("notification review link hidden when review disabled", appSource.includes("featureGroups.review && ("));

// 設定頁：僅管理員、存 systemParams/config
check("admin tab only for system admin", adminSource.includes('isAdmin ? [{ id: "feature-groups"'));
check("section saves to systemParams/config featureGroups", sectionSource.includes('"systemParams", "config"') && sectionSource.includes("featureGroups: next"));
check("section explains default-off reason", sectionSource.includes("院內文件不能上院外系統"));

console.log(`\n${passed} checks passed`);
