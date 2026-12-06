// UI 改動單元測試（2026-12-05）：
// (1) 修審排程公式翻譯 reviewScheduleText 各區間＋缺失／無效回空白
// (2) 清單狀態顯示 documentReviewStatusText 三種顯示＋待確認人取指派者／角色
// (3) 工讀生備註 workNotes 正規化／摘要／當天日期
// (4) 指標管理狀態篩選 filterOverviewRows
// (5) 靜態斷言：篩選器無「篩選條件」標題、導覽順序、更名、新欄位、批次新增按鈕不動
//
// 執行方式：node scripts/test-v1.89.20-ui-changes.mjs
// （bundle 測試：以 esbuild 打包 src/lib/documents.ts 與
// src/lib/indicatorOverview.ts 後在 node 執行斷言；import.meta.env 以空物件取代，
// 見 test-v1.25-nqmis-3items.mjs 前例。找不到 esbuild 時印 SKIP 退出 0，不偽裝通過。）
import { build } from "./load-esbuild.mjs";
import { writeFileSync, readFileSync } from "node:fs";

const ROOT = process.cwd();
const entry = `
import { reviewScheduleText, documentReviewStatusText, formatWorkNotes, normalizeWorkNotes, emptyGuidelineDoc, normalizeGuidelineDoc, buildApprovalSteps, cloneTemplateSteps, todayLocalISODate } from "${ROOT}/src/lib/documents";
import { filterOverviewRows } from "${ROOT}/src/lib/indicatorOverview";
export { reviewScheduleText, documentReviewStatusText, formatWorkNotes, normalizeWorkNotes, emptyGuidelineDoc, normalizeGuidelineDoc, buildApprovalSteps, cloneTemplateSteps, todayLocalISODate, filterOverviewRows };
`;
writeFileSync("/tmp/v18920-ui-changes-entry.ts", entry);
await build({
  entryPoints: ["/tmp/v18920-ui-changes-entry.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/v18920-ui-changes-bundle.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
import { createRequire } from "node:module";
const require2 = createRequire("/tmp/v18920-ui-changes-bundle.cjs");
const L = require2("/tmp/v18920-ui-changes-bundle.cjs");

let passed = 0;
let failed = 0;
function assert(name, condition) {
  if (condition) {
    passed++;
    console.log(`PASS ${name}`);
  } else {
    failed++;
    console.error(`FAIL ${name}`);
  }
}

function makeDoc(over = {}) {
  return {
    ...L.emptyGuidelineDoc(),
    id: "gd-test",
    code: "護理-測試-001",
    name: "測試文件",
    status: "草稿",
    approvalSteps: [],
    announceDate: "",
    createdAt: "",
    updatedAt: "",
    createdBy: "",
    updatedBy: "",
    ...over,
  };
}

/* ---- (1) 修審排程公式 ---- */
{
  // TODAY()＝2026-12-05 → nowTime＝2026＋11/12＝2026.9167
  // 中間三段文字含「預設」前綴（2026-12-06 使用者最新定案，推翻計畫 §2.3 建議不加）。
  const now = new Date(2026, 11, 5);
  assert("(1) R=2026 → D=0.9167 → 預設2027年審閱", L.reviewScheduleText("2026-03-01", now) === "預設2027年審閱");
  assert("(1) 同年 1 月與 12 月修訂結果相同（只看年份）", L.reviewScheduleText("2026-01-05", now) === L.reviewScheduleText("2026-12-01", now));
  assert("(1) R=2025 → D=1.9167 → 預設2026-2027年審閱", L.reviewScheduleText("2025-06-15", now) === "預設2026-2027年審閱");
  assert("(1) R=2024 → D=2.9167 → 預設2026年審閱，2027年須修訂", L.reviewScheduleText("2024-01-15", now) === "預設2026年審閱，2027年須修訂");
  assert("(1) R=2023 → D=3.9167 → 2026年必須修訂", L.reviewScheduleText("2023-12-31", now) === "2026年必須修訂");
  assert("(1) R=2022 → D=4.9167 → 2026年10月必須完成修訂", L.reviewScheduleText("2022-05-01", now) === "2026年10月必須完成修訂");
  assert("(1) 修訂日期缺失回空白", L.reviewScheduleText("", now) === "");
  assert("(1) 修訂日期無效回空白", L.reviewScheduleText("不是日期", now) === "");
  assert("(1) 修訂日期格式錯誤回空白", L.reviewScheduleText("2026/12/05", now) === "");
  // 區間下界附近：now＝2026-07-01 → nowTime＝2026.5；Y=2026 → D=0.5 < 7/12 → 空白
  assert("(1) D=0.5（<7/12）回空白", L.reviewScheduleText("2026-01-01", new Date(2026, 6, 1)) === "");
  // now＝2026-09-01 → nowTime＝2026.6667；Y=2026 → D=0.6667 → 預設2027年審閱
  assert("(1) D=0.6667（>=7/12）→ 預設2027年審閱", L.reviewScheduleText("2026-01-01", new Date(2026, 8, 1)) === "預設2027年審閱");
}

/* ---- (2) 清單狀態顯示 ---- */
{
  assert("(2) 草稿顯示 --", L.documentReviewStatusText(makeDoc({ status: "草稿" })) === "--");
  assert("(2) 廢止顯示 --", L.documentReviewStatusText(makeDoc({ status: "廢止" })) === "--");
  assert("(2) 正式且制定日期已填顯示 --", L.documentReviewStatusText(makeDoc({ status: "正式", announceDate: "2026-01-01" })) === "--");
  assert("(2) 正式但制定日期未填顯示 送審完成，待公告", L.documentReviewStatusText(makeDoc({ status: "正式", announceDate: "" })) === "送審完成，待公告");
  const withAssignee = makeDoc({
    status: "送審中",
    approvalSteps: L.buildApprovalSteps(L.cloneTemplateSteps()),
  });
  withAssignee.approvalSteps[0].assigneeName = "王小明";
  assert("(2) 送審中：待具名指派者確認（遮罩）", L.documentReviewStatusText(withAssignee) === "送審中：待王O明確認");
  const withRoleOnly = makeDoc({
    status: "送審中",
    approvalSteps: [{ phase: "專業審查", role: "督導", decision: "待審核" }],
  });
  assert("(2) 送審中未具名指派時以關卡角色代之", L.documentReviewStatusText(withRoleOnly) === "送審中：待督導確認");
  const allApproved = makeDoc({
    status: "送審中",
    approvalSteps: [{ phase: "專業審查", role: "督導", decision: "核准" }],
  });
  assert("(2) 送審中但無待審關卡時只顯示 送審中", L.documentReviewStatusText(allApproved) === "送審中");
}

/* ---- (3) 工讀生備註 ---- */
{
  assert("(3) 新文件備註預設全空", JSON.stringify(L.emptyGuidelineDoc().workNotes) === JSON.stringify({ uploadKm: false, uploadKmDate: "", uploadWeb: false, uploadWebDate: "" }));
  const old = L.normalizeGuidelineDoc("gd-old", { code: "X", name: "舊文件" });
  assert("(3) 舊筆無 workNotes 欄位時補預設、不炸版", old.workNotes.uploadKm === false && old.workNotes.uploadKmDate === "" && old.workNotes.uploadWeb === false && old.workNotes.uploadWebDate === "");
  const notes = L.normalizeWorkNotes({ uploadKm: true, uploadKmDate: "2026-12-05", uploadWeb: false, uploadWebDate: "bad-date" });
  assert("(3) 備註正規化：合法日期保留、非法日期清空", notes.uploadKm === true && notes.uploadKmDate === "2026-12-05" && notes.uploadWeb === false && notes.uploadWebDate === "");
  assert("(3) 備註摘要：皆未上傳", L.formatWorkNotes({ uploadKm: false, uploadKmDate: "", uploadWeb: false, uploadWebDate: "" }) === "上傳KM：未上傳；上傳網頁：未上傳");
  assert("(3) 備註摘要：含日期", L.formatWorkNotes({ uploadKm: true, uploadKmDate: "2026-12-05", uploadWeb: true, uploadWebDate: "2026-12-06" }) === "上傳KM：2026-12-05；上傳網頁：2026-12-06");
  assert("(3) 當天日期為本地 YYYY-MM-DD", L.todayLocalISODate(new Date(2026, 11, 5)) === "2026-12-05");
}

/* ---- (4) 指標管理狀態篩選 ----
 * v1.89.27 第三批：狀態篩選改三種審核流程呈現（--／送審中／送審完成，待公告，
 * 以 indicatorReviewStatusText 比對）；原始狀態嚴格篩選改走 rawStatus。 */
{
  const rows = [
    { id: "g1__01", code: "01", name: "甲指標", groupId: "g1", status: "啟用" },
    { id: "g1__02", code: "02", name: "乙指標", groupId: "g1", status: "停用" },
    { id: "g2__01", code: "01", name: "丙指標", groupId: "g2", status: "草稿" },
    { id: "g2__02", code: "02", name: "丁指標", groupId: "g2", status: "送審" },
  ];
  assert("(4) 狀態 -- 只留 -- 呈現者（啟用／停用／草稿）", L.filterOverviewRows(rows, { groupId: "", keyword: "", status: "--" }).length === 3);
  assert("(4) 狀態 送審中只留送審", L.filterOverviewRows(rows, { groupId: "", keyword: "", status: "送審中" }).map((r) => r.name).join() === "丁指標");
  assert("(4) 狀態為空＝全部", L.filterOverviewRows(rows, { groupId: "", keyword: "", status: "" }).length === 4);
  assert("(4) 狀態＋組別可疊加", L.filterOverviewRows(rows, { groupId: "g1", keyword: "", status: "--" }).length === 2);
  assert("(4) 原始狀態嚴格篩選改走 rawStatus（草稿＋關鍵字可疊加）", L.filterOverviewRows(rows, { groupId: "", keyword: "丙", rawStatus: "草稿" }).length === 1);
  assert("(4) 舊呼叫（無 status）仍可用", L.filterOverviewRows(rows, { groupId: "", keyword: "甲" }).length === 1);
}

/* ---- (5) 靜態斷言 ---- */
{
  const read = (p) => readFileSync(`${ROOT}/${p}`, "utf8");
  const ui = read("src/components/ui.tsx");
  assert("(5) FilterPanel 不再有「篩選條件」預設標題", !ui.includes('title = "篩選條件"') && !ui.includes("篩選條件"));
  assert("(5) 全站無 FilterPanel title 參數", !read("src/features/ScheduleDetailPage.tsx").includes("FilterPanel title=") && !read("src/features/TaskHandoffPage.tsx").includes("FilterPanel title="));
  assert("(5) FilterPanel 仍有 aria-label 篩選", ui.includes('aria-label="篩選"'));
  assert("(5) 共用操作下拉選單 RowActionMenu 存在", ui.includes("export function RowActionMenu"));

  const app = read("src/app/App.tsx");
  assert("(5) 導覽：文件管理排在指標管理前面", app.indexOf('{ id: "documents"') < app.indexOf('{ id: "overview"'));
  assert("(5) 導覽 label 已更名為指標管理", app.includes('{ id: "overview", label: "指標管理"'));
  assert("(5) PAGE_COPY 總覽標題已更名", ui.includes('title: "指標管理"'));
  const overviewMentions = (read("src/app/App.tsx").match(/指標總覽/g) || []).length
    + (read("src/features/IndicatorOverviewPage.tsx").match(/指標總覽/g) || []).length;
  assert("(5) 「指標總覽」只剩 2 處歷史註解（App／總覽頁首）", overviewMentions === 2);

  const overview = read("src/features/IndicatorOverviewPage.tsx");
  assert("(5) 指標管理篩選器有狀態下拉（品管組與關鍵字之間）", overview.includes('label="狀態"') && overview.indexOf('label="品管組"') < overview.indexOf('label="狀態"') && overview.indexOf('label="狀態"') < overview.indexOf('label="指標名稱"'));
  assert("(5) 狀態選項改三種審核流程呈現（--／送審中／送審完成，待公告；v1.89.27）", overview.includes("INDICATOR_REVIEW_STATUS_OPTIONS"));
  assert("(5) 狀態篩選預設為全部狀態", overview.includes('<option value="">全部狀態</option>'));
  assert("(5) 五項操作改走 RowActionMenu，不再五顆平鋪", overview.includes("<RowActionMenu") && !overview.includes("indicator-overview-actions"));
  assert("(5) 批次新增按鈕原地不動（仍在 filter-panel-end、仍叫 onBatchCreateIndicator）", overview.includes("onBatchCreateIndicator?.()") && overview.includes("批次新增"));

  const docs = read("src/features/DocumentsPage.tsx");
  // (5) 文件篩選器有年份／年別（類別之前）
  assert("(5) 文件篩選器有年份／年別（類別之前）", docs.includes('label="年份"') && docs.includes('label="年別"') && docs.indexOf('label="年份"') < docs.indexOf('label="類別"'));
  assert("(5) 文件篩選器年別 disabled（跟隨系統設定）", docs.includes('label="年別"') && docs.includes("title=\"年別跟隨系統管理「統計週期」設定\""));
  for (const h of ["編號", "名稱", "負責單位", "負責人", "制定日期", "修訂日期", "審閱日期", "修審排程", "狀態", "備註", "操作"]) {
    assert(`(5) 文件清單有「${h}」欄`, docs.includes(`label="${h}"`) || docs.includes(`<th>${h}</th>`) || docs.includes(`>${h}</th>`));
  }
  assert("(5) 文件清單舊表頭已移除（主題／名稱、下次審閱日、更新時間、版次）", !docs.includes('SortTh label="主題／名稱"') && !docs.includes('SortTh label="下次審閱日"') && !docs.includes('SortTh label="更新時間"') && !docs.includes('SortTh label="版次"'));
  assert("(5) 文件清單用 reviewScheduleText／documentReviewStatusText", docs.includes("reviewScheduleText(item.lastRevisionDate, item.announceDate)") && docs.includes("documentReviewStatusText(item, openCase?.approvalSteps)"));
  assert("(5) v1.89.27 文件清單備註改多筆（最後一筆＋新增備註 Modal）、操作用 RowActionMenu", docs.includes("docNoteSummary(item)") && docs.includes("新增備註") && docs.includes("<RowActionMenu"));
  assert("(5) 文件批次匯入區改為標題列「批次新增」按鈕＋面板（v1.89.30，舊展開按鈕已移除）", docs.includes("批次新增") && docs.includes("doc-import-panel") && !docs.includes("展開批次匯入（紙本／Word）"));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
