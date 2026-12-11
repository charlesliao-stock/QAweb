/**
 * 側邊欄「審核作業」獨立成區（v1.89.46）靜態斷言測試：
 * 使用者需求（2026-12-07）：審核作業要另外獨立一區，並將各子項列出來。
 * 示意圖 pin-guan-shen-he-liu-cheng-shi-yi-tu 左側為獨立「審核作業」區，
 * 下有待派工／待審核／待回覆／進度查詢（附角標）與審核流程設定。
 *
 * 1. 側邊欄結構（v1.89.52 重排為六大區，覆蓋本版原「品質管理區內段落」寫法）：
 *    「審核作業」為獨立大區，其下五子項依序為待派工／待審核／待回覆／進度查詢／
 *    審核設定（原送審設定更名）；原單一「審核作業」入口不再出現在側邊欄
 *    （手機更多選單仍保留單一入口）。六大區順序與完整子項見
 *    test-v1.89.52-sidebar-nav.mjs，本支只驗審核作業區本身。
 * 2. 四子頁直達：同一頁 my-review 的四子頁，側邊欄以 reviewTab 直達；
 *    MyReviewPage 以 initialTab 掛載、頁內切換經 onTabChange 回寫 App 同步高亮；
 *    三種待辦件數由頁面既有分類回傳，側邊欄非零時粗體顯示件數，進度查詢不計入提醒。
 * 3. 送審設定獨立頁：新 PageId review-settings，內容與文件／指標管理
 *    「設定」Modal 內的 SubCategoryFlowSettings 相同；權限鍵 page.admin
 *    （原本兩處「設定」按鈕皆只對管理員顯示，不新增權限鍵）。
 * 4. 版號：src/version.ts 與 package.json 同為 1.89.46。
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

/* ---------------- 靜態：側邊欄結構 ---------------- */

check("側邊欄：審核作業獨立大區，五子項依序列出", () => {
  const app = readFileSync(resolve(ROOT, "src/app/App.tsx"), "utf8");
  // v1.89.52：六大區之一，不再是品質管理區內的分隔段落。
  const auditIdx = app.indexOf('label: "審核作業"');
  assert(auditIdx !== -1, "側邊欄應有獨立大區「審核作業」");
  assert(!app.includes('{ section: "審核作業" }'), "審核作業不應再是區內分隔標題");
  const subItems = [
    '{ id: "my-review", reviewTab: "assign", label: "待派工"',
    '{ id: "my-review", reviewTab: "review", label: "待審核"',
    '{ id: "my-review", reviewTab: "reply", label: "待回覆"',
    '{ id: "my-review", reviewTab: "progress", label: "進度查詢"',
    '{ id: "review-settings", label: "審核設定"',
  ];
  let prev = auditIdx;
  for (const item of subItems) {
    const idx = app.indexOf(item);
    assert(idx !== -1, `側邊欄「審核作業」區下應有子項 ${item}`);
    assert(idx > prev, `子項 ${item} 應在「審核作業」大區之後且依序排列`);
    prev = idx;
  }
  // 五子項之後才是下一大區「品管審查」（審核作業區不含其他頁）。
  const reviewIdx = app.indexOf('label: "品管審查"');
  assert(reviewIdx > prev, "「品管審查」大區應在審核作業五子項之後");
  // 側邊欄不再有單一「審核作業」入口（手機更多選單的單一入口保留，不在此斷言）。
  const sidebarSingle = app.indexOf('{ id: "my-review", label: "審核作業"');
  const moreMenuSingle = app.lastIndexOf('{ id: "my-review", label: "審核作業"');
  assert(sidebarSingle === moreMenuSingle, "單一「審核作業」入口應只剩手機更多選單一處");
});

check("四子頁直達：reviewTab 導覽＋高亮同步", () => {
  const app = readFileSync(resolve(ROOT, "src/app/App.tsx"), "utf8");
  assert(app.includes("reviewTab={reviewTab?.tab ?? \"review\"}"), "Sidebar 應傳入當前子頁");
  assert(app.includes("onReviewTab={goToReviewTab}"), "Sidebar 應傳入子頁直達回呼");
  assert(app.includes("reviewCounts={reviewCounts}"), "Sidebar 應接收審核頁回傳的待辦件數");
  assert(app.includes("onPendingCountsChange={setReviewCounts}"), "MyReviewPage 應將分類件數回傳給 App");
  assert(
    app.includes("pendingCount !== undefined && pendingCount > 0 ? <strong>{item.label}({pendingCount})</strong> : item.label"),
    "Sidebar 子項應只在待辦大於零時以粗體附上 (n)",
  );
  assert(
    /item\.reviewTab === "reply"\s*\?\s*reviewCounts\?\.reply\s*:\s*undefined/.test(app),
    "進度查詢不得顯示待辦件數",
  );
  assert(app.includes("goToReviewTab"), "App 應有子頁直達函式");
  assert(app.includes('key={`my-review-${reviewLaunch?.nonce ?? 0}-${reviewTab?.nonce ?? 0}`}'), "直達子頁應以 nonce key 強制重新掛載");
  assert(app.includes("initialTab={reviewTab?.tab}"), "審核作業頁應以 initialTab 掛載");
  assert(app.includes("onTabChange={handleReviewTabChange}"), "頁內切換子頁應回寫 App");
  assert(app.includes('page === "my-review" && reviewTab === item.reviewTab'), "側邊欄子項高亮應看當前子頁");
  assert(app.includes("key={`my-review-${item.reviewTab}`}"), "四子項 key 應帶子頁、不可同 id 撞 key");
  const page = readFileSync(resolve(ROOT, "src/features/MyReviewPage.tsx"), "utf8");
  assert(page.includes("initialTab?: ReviewWorkbenchTab"), "MyReviewPage 應接受 initialTab");
  assert(page.includes("onTabChange?: (tab: ReviewWorkbenchTab) => void"), "MyReviewPage 應接受 onTabChange");
  assert(page.includes("onPendingCountsChange?: (counts: { assign: number; review: number; reply: number }) => void"), "MyReviewPage 應提供待辦件數回呼");
  assert(page.includes("if (!hasLoaded) return;"), "待辦件數應在清單載入完成後回報，避免載入期間短暫歸零");
  for (const count of ["assign: assignCases.length", "review: todoCases.length", "reply: replyCases.length"]) {
    assert(page.includes(count), `Sidebar 件數應使用頁面既有分類 ${count}`);
  }
  assert(page.includes('useState<ReviewWorkbenchTab>(initialTab ?? "review")'), "初始子頁應由 initialTab 決定、預設待審核");
  // 件數僅在有待辦時以粗體顯示；零件數不附數字，進度查詢不作待辦提醒。
  for (const [count, label] of [
    ["assignCases.length", "待派工"],
    ["todoCases.length", "待審核"],
    ["replyCases.length", "待回覆"],
  ]) {
    assert(
      page.includes(`${count} > 0 ? <strong>${label}({${count}})</strong> : "${label}"`),
      `頁內「${label}」應只在件數大於零時粗體顯示件數，零件數不顯示數字`,
    );
  }
  assert(page.includes("進度查詢"), "進度查詢應保留無待辦件數的標題");
});

check("審核設定獨立頁：新 PageId＋管理員權限＋內容與原 Modal 相同", () => {
  const types = readFileSync(resolve(ROOT, "src/types.ts"), "utf8");
  assert(types.includes('"review-settings"'), "PageId 應含 review-settings");
  const perms = readFileSync(resolve(ROOT, "src/lib/permissions.ts"), "utf8");
  assert(perms.includes('"review-settings": "page.admin"'), "審核設定應沿用系統管理權限鍵（不新增權限鍵）");
  const ui = readFileSync(resolve(ROOT, "src/components/ui.tsx"), "utf8");
  assert(ui.includes('"review-settings": {'), "頁首文案應有 review-settings");
  // v1.89.52：更名為「審核設定」（僅側邊欄標籤與頁首標題）。
  assert(ui.includes('title: "審核設定"'), "頁首標題應為審核設定");
  const app = readFileSync(resolve(ROOT, "src/app/App.tsx"), "utf8");
  assert(app.includes('page === "review-settings" && <ReviewSettingsPage'), "App 應渲染送審設定獨立頁");
  const settingsPage = readFileSync(resolve(ROOT, "src/features/ReviewSettingsPage.tsx"), "utf8");
  assert(settingsPage.includes('PageHeading page="review-settings"'), "送審設定頁應有頁首");
  assert(settingsPage.includes("送審設定"), "送審設定頁應含送審設定區");
  // v1.89.47（Q4 B）：指標區已移除——文件／指標共用同一份設定，六類方塊只出現一次。
  assert(!settingsPage.includes("指標送審設定"), "送審設定頁不應再有獨立指標區（與文件區重複）");
  assert(!settingsPage.includes("hideSubmissionTargets"), "六類方塊隱藏開關應已移除（只出現一次，無需隱藏）");
  assert(settingsPage.includes("loadApprovalSettings"), "送審設定頁應讀同一份設定（與原 Modal 相同來源）");
  assert(settingsPage.includes("SubCategoryFlowSettings"), "送審設定頁應沿用原設定器元件");
  assert(settingsPage.includes("!isAdmin"), "送審設定頁內應再以管理員身分擋一次");
  const flow = readFileSync(resolve(ROOT, "src/features/SubCategoryFlowSettings.tsx"), "utf8");
  assert(!flow.includes("hideSubmissionTargets"), "設定器不應再支援隱藏六類方塊（v1.89.47 Q4 B：指標區已移除）");
});

check("版號一致", () => {
  const version = readFileSync(resolve(ROOT, "src/version.ts"), "utf8");
  const sourceVersion = version.match(/VERSION\s*=\s*"([^"]+)"/)?.[1];
  assert(sourceVersion, "src/version.ts 應定義 VERSION");
  const pkg = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8"));
  assert(pkg.version === sourceVersion, "package.json version 應與 src/version.ts 一致");
});

console.log(`\n${pass} checks passed`);
