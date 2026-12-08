/**
 * QI v1.89.53 切換身分、模擬系統操作（DEV-ONLY）斷言測試（2026-12-08 定案）：
 * 1. 只有系統管理員可用；開關預設開、DEV-ONLY 標示清楚。
 * 2. 非管理員／停用帳號／切換成自己都不可切。
 * 3. 切換後前端身分讀被模擬者（auth user＝effective、usePermissions 吃 user）。
 * 4. 頂端常駐橫幅「正在模擬：姓名（職編），原管理者：姓名」＋一鍵回到管理者。
 * 5. 閒置 30 分鐘自動退出。
 * 6. 稽核雙身分：開始／結束／自動退出與模擬期間的寫入都帶「管理者以某人身分操作」。
 * 7. 開關關閉時功能不出現（側邊欄入口隱藏、start 拒絕）。
 * 8. 不碰被模擬者的密碼或 token。
 * 9. 版號 v1.89.54。
 */
import { createRequire } from "node:module";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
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
  "/tmp/impersonation-v18953-test.ts",
  `export { IMPERSONATION_ENABLED_TEST_MODE, IMPERSONATION_IDLE_TIMEOUT_MINUTES, IMPERSONATION_ACTION_CODES, canStartImpersonation, buildImpersonationSession, impersonationBannerText, shouldAutoExit, impersonationAuditDetail, matchImpersonationCandidate } from "${ROOT}/src/lib/impersonation";\n`,
);
await build({
  entryPoints: ["/tmp/impersonation-v18953-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/impersonation-v18953-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/impersonation-v18953-test.cjs")(
  "/tmp/impersonation-v18953-test.cjs",
);

const auth = readFileSync(resolve(ROOT, "src/lib/auth.tsx"), "utf8");
const audit = readFileSync(resolve(ROOT, "src/lib/audit.ts"), "utf8");
const adminPage = readFileSync(resolve(ROOT, "src/features/AdminPage.tsx"), "utf8");
const switcher = readFileSync(resolve(ROOT, "src/features/ImpersonationSwitcher.tsx"), "utf8");
const app = readFileSync(resolve(ROOT, "src/app/App.tsx"), "utf8");
const css = readFileSync(resolve(ROOT, "src/styles/management.css"), "utf8");
const versionTs = readFileSync(resolve(ROOT, "src/version.ts"), "utf8");
const pkg = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8"));
const impersonationTs = readFileSync(resolve(ROOT, "src/lib/impersonation.ts"), "utf8");

const admin = { staffId: "admin", name: "管理者", roles: ["系統管理員"] };
const target = {
  staffId: "930462",
  name: "廖苡凱",
  roles: ["品管組工作小組組長"],
  memberships: [],
  unitCode: "9B",
  unitName: "9B",
  title: "護理長",
  titleId: "",
  reviewerAccessExpiresAt: "",
  mustChangePassword: false,
  activatedAt: "",
};
const session = lib.buildImpersonationSession(admin, target, new Date("2026-12-08T08:00:00Z"));

check("1. 開關預設開、DEV-ONLY 標示、閒置 30 分鐘", () => {
  assert(lib.IMPERSONATION_ENABLED_TEST_MODE === true, "開關預設應為 true（開發階段）");
  assert(lib.IMPERSONATION_IDLE_TIMEOUT_MINUTES === 30, "閒置自動退出應為 30 分鐘");
  has(impersonationTs, "DEV-ONLY", "模組應標示 DEV-ONLY");
  has(impersonationTs, "正式全院上線前", "應寫明正式上線前移除");
  has(impersonationTs, "移除方式", "應寫明移除方式");
});

check("2. 非管理員／停用帳號／切換成自己都不可切；管理員切在職者可切", () => {
  assert(lib.canStartImpersonation(null, target).ok === false, "未登入不可切");
  assert(
    lib.canStartImpersonation({ staffId: "x", roles: ["一般人員"] }, target).ok === false,
    "非管理員不可切",
  );
  assert(
    lib.canStartImpersonation(admin, { staffId: "930462", status: "停用" }).ok === false,
    "停用帳號不可切",
  );
  assert(
    lib.canStartImpersonation(admin, { staffId: "admin" }).ok === false,
    "不可切換成自己",
  );
  assert(
    lib.canStartImpersonation(admin, { staffId: "930462", status: "在職" }).ok === true,
    "管理員切在職者應可切",
  );
  assert(
    lib.canStartImpersonation(admin, target, false).ok === false,
    "開關關閉時不可切",
  );
});

check("3. 切換後前端身分讀被模擬者：auth user＝effective、權限吃 user", () => {
  has(auth, "const effectiveUser = impersonation ? impersonation.target : user;", "應有 effectiveUser");
  has(auth, "user: effectiveUser,", "context 的 user 應為 effectiveUser");
  has(auth, "realUser: user,", "context 應同時暴露 realUser");
  has(auth, "loadStaffProfileForImpersonation", "應有被模擬者 profile 載入函式");
  has(auth, "startImpersonation", "應有 startImpersonation");
  has(auth, "stopImpersonation", "應有 stopImpersonation");
  const usePermissions = readFileSync(resolve(ROOT, "src/lib/usePermissions.ts"), "utf8");
  has(usePermissions, "const { user } = useAuth();", "usePermissions 應吃 useAuth().user（即 effectiveUser）");
});

check("4. 頂端常駐橫幅＋一鍵回到管理者身分", () => {
  assert(
    lib.impersonationBannerText(session) ===
      "正在模擬：廖苡凱（930462），原管理者：管理者（admin）",
    "橫幅文字應為「正在模擬：姓名（職編），原管理者：姓名（職編）」",
  );
  has(app, "impersonation-banner", "App 主內容區頂端應有模擬橫幅");
  has(app, "回到管理者身分", "橫幅應有一鍵回到管理者身分按鈕");
  has(app, "stopImpersonation(\"manual\")", "回到管理者應呼叫 stopImpersonation");
  has(css, ".impersonation-banner", "應有模擬橫幅樣式");
});

check("5. 閒置 30 分鐘自動退出（邊界：30 分整不退、31 分退）", () => {
  const start = Date.parse(session.startedAt);
  assert(lib.shouldAutoExit(session, start + 30 * 60_000) === false, "30 分整不應退出");
  assert(lib.shouldAutoExit(session, start + 31 * 60_000) === true, "31 分應退出");
  has(auth, "IMPERSONATION_IDLE_TIMEOUT_MINUTES", "應引用閒置分鐘數常數");
  has(auth, "stopImpersonation(\"auto\")", "逾時應呼叫 stopImpersonation(\"auto\")");
});

check("6. 稽核雙身分：開始／結束／期間寫入都帶管理者以某人身分操作", () => {
  const detail = lib.impersonationAuditDetail(session, "把審核送出");
  has(detail, "管理者（admin）", "稽核應寫管理者職編");
  has(detail, "廖苡凱（930462）", "稽核應寫被模擬者職編");
  has(detail, "把審核送出", "稽核應保留原本說明");
  assert(
    lib.IMPERSONATION_ACTION_CODES.start === "impersonation.start" &&
      lib.IMPERSONATION_ACTION_CODES.exit === "impersonation.exit" &&
      lib.IMPERSONATION_ACTION_CODES.autoExit === "impersonation.auto_exit",
    "應有開始／結束／自動退出三個 actionCode",
  );
  has(audit, "getActiveImpersonationSession", "logAudit 應在模擬期間自動標記");
  has(audit, "impersonationAuditDetail", "logAudit 應套用雙身分標記");
  has(auth, "actionCode: IMPERSONATION_ACTION_CODES.start", "開始模擬應寫稽核");
  has(auth, "IMPERSONATION_ACTION_CODES.exit", "結束模擬應寫稽核");
});

check("7. 入口在側邊欄底部管理者名字下方、系統管理頁籤已移除、開關關閉時功能不出現", () => {
  // 系統管理頁只剩一個入口：頁籤已拿掉，不要留兩個入口。
  lacks(adminPage, "impersonation", "系統管理頁不應再有切換身分頁籤");
  lacks(adminPage, "ImpersonationSection", "選人器不應留在系統管理頁");
  lacks(adminPage, "IMPERSONATION_ENABLED_TEST_MODE", "系統管理頁不應再引用切換開關");
  // 入口在側邊欄底部：profile-row（管理者名字）下方、版本號上方。
  has(app, "ImpersonationSidebarEntry", "App 側邊欄應掛切換身分入口元件");
  const sidebarBottom = app.slice(app.indexOf("sidebar-bottom"));
  assert(sidebarBottom.indexOf("ImpersonationSidebarEntry") !== -1, "入口應在側邊欄底部");
  assert(
    sidebarBottom.indexOf("ImpersonationSidebarEntry") <
      sidebarBottom.indexOf("sidebar-version"),
    "入口應在管理者名字下方、版本號上方",
  );
  // 入口只給實際登入的系統管理員：判斷用 realUser，不是 effective user
  //（模擬期間 effective user 是被模擬者，拿它判斷會把「回到管理者」一起藏起來）。
  has(switcher, "realUser", "入口判斷應用 realUser");
  has(switcher, 'realUser.roles.includes("系統管理員")', "入口只給系統管理員");
  has(switcher, "IMPERSONATION_ENABLED_TEST_MODE", "入口應受開關控制");
  has(switcher, "切換身分", "入口應有切換身分按鈕");
  has(switcher, "回到管理者身分", "模擬中入口應有一鍵回到管理者");
  has(switcher, "Modal", "點開入口應以彈窗選人");
  has(switcher, "已停用帳號不可切換", "選人清單應標示停用不可切");
  has(css, ".impersonation-sidebar-button", "應有側邊欄切換按鈕樣式");
  has(css, ".impersonation-sidebar-active", "應有側邊欄模擬中狀態樣式");
  has(auth, "切換身分功能已關閉", "開關關閉時 startImpersonation 應拒絕");
  has(auth, "if (impersonation) stopImpersonation(\"manual\");", "登出前應先結束模擬");
  has(auth, "clearRefCache()", "切換身分應清空參考快取");
});

check("8. 不碰被模擬者的密碼或 token", () => {
  lacks(impersonationTs, "signInWithEmailAndPassword", "模組不應登入被模擬者帳號");
  lacks(impersonationTs, "getIdToken", "模組不應取被模擬者 token");
  lacks(impersonationTs, "password", "模組不應處理密碼");
  has(impersonationTs, "不需對方密碼", "應寫明切換不需對方密碼");
  has(impersonationTs, "後端 Firestore／Supabase rules 認的是管理者本人的 Auth 身分", "應誠實寫明後端限制");
});

check("9. 版號 v1.89.54", () => {
  has(versionTs, 'VERSION = "1.89.54"', "version.ts 應為 1.89.54");
  assert(pkg.version === "1.89.54", "package.json 應為 1.89.54");
});

console.log(`\npass: ${pass}`);
