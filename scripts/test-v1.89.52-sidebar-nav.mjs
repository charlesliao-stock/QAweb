/**
 * QI v1.89.52 側邊欄重排＋設定頁寬度斷言測試（2026-12-08 定案）：
 * 1. 側邊欄重排為六大區（順序照定案）：工作臺／文件指標管理／審核作業／
 *    品管審查／改善分析／系統管理；16 個入口一個不少（權限過濾、角標不動）。
 * 2. 審核作業為獨立大區（不再是品質管理區內的分隔標題）；待派工／待審核／
 *    待回覆／進度查詢仍是同一頁 my-review 的四子頁，不拆頁；進度查詢留在
 *    審核作業內。
 * 3. 更名只改標籤與頁首標題：review-settings 側邊欄＋頁首改「審核設定」
 *    （文件／指標設定頁裡的送審設定不改名）；schedule 改「審查排程」；
 *    audit 改「審查作業」；admin 側邊欄改「系統設定」（頁首維持「系統管理」）；
 *    groups 側邊欄改「組織人員管理」（頁首維持原樣）。
 * 4. 設定頁類別、子類左右兩方塊各 50%（文件／指標兩頁都一樣），用專屬
 *    .settings-half-layout 覆蓋，不動共用 .org-layout（左 308px 仍留給
 *    組織架構、角色、職稱頁）；窄螢幕 ≤1080px 維持單欄堆疊。
 * 5. 版號 v1.89.52。
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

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

const app = readFileSync(resolve(ROOT, "src/app/App.tsx"), "utf8");
const ui = readFileSync(resolve(ROOT, "src/components/ui.tsx"), "utf8");
const css = readFileSync(resolve(ROOT, "src/styles/shared-components.css"), "utf8");
const docSettings = readFileSync(resolve(ROOT, "src/features/DocumentSettingsPage.tsx"), "utf8");
const indSettings = readFileSync(resolve(ROOT, "src/features/IndicatorSettingsPage.tsx"), "utf8");

// 只取 NAV_GROUPS 定義（手機底部導覽是另一套獨立清單，本次不動，不在此斷言）。
const navStart = app.indexOf("const NAV_GROUPS = [");
assert(navStart !== -1, "App 應有 NAV_GROUPS 定義");
const navEnd = app.indexOf("] as const;", navStart);
assert(navEnd !== -1, "NAV_GROUPS 應以 ] as const 結尾");
const nav = app.slice(navStart, navEnd);

check("1. 六大區依序排列：工作臺／文件指標管理／審核作業／品管審查／改善分析／系統管理", () => {
  const labels = ["工作臺", "文件指標管理", "審核作業", "品管審查", "改善分析", "系統管理"];
  let prev = -1;
  for (const label of labels) {
    const idx = nav.indexOf(`label: "${label}"`);
    assert(idx !== -1, `側邊欄應有大區「${label}」`);
    assert(idx > prev, `大區「${label}」順序應在前一區之後`);
    prev = idx;
  }
  lacks(nav, 'label: "品質管理"', "舊大區「品質管理」應已拆分，不再出現");
  lacks(nav, 'label: "組織與設定"', "舊大區「組織與設定」應已更名為「系統管理」");
  lacks(nav, 'label: "工作台"', "大區名應為使用者寫法「工作臺」，不是「工作台」");
  lacks(nav, "{ section:", "審核作業不再是區內分隔標題，應為獨立大區");
});

check("2. 六大區子項依序排列，16 個入口一個不少", () => {
  const expected = [
    // 工作臺
    '{ id: "dashboard", label: "總覽儀表板"',
    // 文件指標管理
    '{ id: "documents", label: "文件管理"',
    '{ id: "overview", label: "指標管理"',
    // 審核作業
    '{ id: "my-review", reviewTab: "assign", label: "待派工"',
    '{ id: "my-review", reviewTab: "review", label: "待審核"',
    '{ id: "my-review", reviewTab: "reply", label: "待回覆"',
    '{ id: "my-review", reviewTab: "progress", label: "進度查詢"',
    '{ id: "review-settings", label: "審核設定"',
    // 品管審查
    '{ id: "schedule", label: "審查排程"',
    '{ id: "audit", label: "審查作業"',
    '{ id: "results", label: "結果分析"',
    '{ id: "handoff", label: "任務交接"',
    // 改善分析
    '{ id: "capa", label: "CAPA 改善追蹤"',
    // 系統管理
    '{ id: "groups", label: "組織人員管理"',
    '{ id: "admin", label: "系統設定"',
    '{ id: "permissions", label: "權限管理"',
  ];
  let prev = -1;
  for (const item of expected) {
    const idx = nav.indexOf(item);
    assert(idx !== -1, `側邊欄應有子項 ${item}`);
    assert(idx > prev, `子項 ${item} 應依序排列`);
    prev = idx;
  }
});

check("3. 進度查詢留在審核作業區，待派工四子頁仍是同一頁 my-review", () => {
  const auditStart = nav.indexOf('label: "審核作業"');
  const reviewStart = nav.indexOf('label: "品管審查"');
  const auditGroup = nav.slice(auditStart, reviewStart);
  for (const tab of ["assign", "review", "reply", "progress"]) {
    assert(
      auditGroup.includes(`{ id: "my-review", reviewTab: "${tab}"`),
      `審核作業區內應有 my-review 子頁 ${tab}`,
    );
  }
  assert(
    auditGroup.indexOf('reviewTab: "progress"') > auditGroup.indexOf('reviewTab: "reply"'),
    "進度查詢應在待回覆之後",
  );
  assert(
    auditGroup.indexOf('{ id: "review-settings"') > auditGroup.indexOf('reviewTab: "progress"'),
    "審核設定應在進度查詢之後",
  );
  // v1.89.57：審核表設定獨立頁在審核設定之後、為審核作業區最後一項。
  assert(
    auditGroup.indexOf('{ id: "review-form-settings"') > auditGroup.indexOf('{ id: "review-settings"'),
    "審核表設定應在審核設定之後、為審核作業區最後一項",
  );
  // 不拆頁：四子頁仍共用同一頁面元件 MyReviewPage（App 只有一處掛載）。
  const mounts = app.split("<MyReviewPage").length - 1;
  assert(mounts === 1, `App 應只有一處掛載 MyReviewPage，實際 ${mounts} 處`);
});

check("4. 更名：頁首標題同步改，admin／groups 頁首維持原樣", () => {
  // review-settings：側邊欄標籤與頁首標題都改「審核設定」。
  has(ui, '"review-settings": {', "頁首文案應有 review-settings");
  has(ui, 'title: "審核設定"', "review-settings 頁首標題應為「審核設定」");
  // schedule／audit：側邊欄標籤與頁首標題都改。
  has(ui, 'title: "審查排程"', "schedule 頁首標題應為「審查排程」");
  has(ui, 'title: "審查作業"', "audit 頁首標題應為「審查作業」");
  lacks(ui, 'title: "品管審查排程"', "舊頁首標題「品管審查排程」應已更名");
  lacks(ui, 'title: "品管審查"', "舊頁首標題「品管審查」應已更名");
  // admin：只改側邊欄標籤，頁首維持「系統管理」。
  has(ui, 'admin: { title: "系統管理"', "admin 頁首標題維持「系統管理」");
  // groups：側邊欄改「組織人員管理」，頁首維持原樣（GroupsPage 以頁籤文案帶入）。
  lacks(nav, '{ id: "groups", label: "組織與人員管理"', "groups 側邊欄標籤應改為「組織人員管理」");
});

check("5. 設定頁左右兩方塊各 50%，專屬 class、不動共用 .org-layout", () => {
  has(docSettings, 'className="org-layout settings-half-layout"', "文件設定頁應掛專屬各 50% 版式");
  has(indSettings, 'className="org-layout settings-half-layout"', "指標設定頁應掛專屬各 50% 版式");
  has(css, ".settings-half-layout {", "CSS 應有專屬 .settings-half-layout");
  has(css, "grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);", "左右兩方塊應各 50%（1fr＋1fr）");
  // 共用 .org-layout 不動：左 308px 仍留給組織架構、角色、職稱頁。
  has(css, "grid-template-columns: 308px minmax(0, 1fr);", "共用 .org-layout 應仍為左 308px");
  // 窄螢幕維持單欄堆疊。
  const halfIdx = css.indexOf(".settings-half-layout {");
  const mediaIdx = css.indexOf("@media (max-width: 1080px)", halfIdx);
  assert(mediaIdx !== -1, "專屬版式應有 ≤1080px 媒體查詢");
  const mediaBlock = css.slice(mediaIdx, mediaIdx + 200);
  assert(mediaBlock.includes(".settings-half-layout"), "≤1080px 時專屬版式應改為單欄");
  assert(mediaBlock.includes("grid-template-columns: 1fr;"), "≤1080px 時專屬版式應為單欄堆疊");
});

check("6. 版號 v1.89.58（src/version.ts 與 package.json 同步）", () => {
  const version = readFileSync(resolve(ROOT, "src/version.ts"), "utf8");
  assert(version.includes('VERSION = "1.89.66"'), "src/version.ts 應為 1.89.66");
  const pkg = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8"));
  assert(pkg.version === "1.89.66", "package.json 應為 1.89.66");
});

console.log(`\n${pass} checks passed`);
