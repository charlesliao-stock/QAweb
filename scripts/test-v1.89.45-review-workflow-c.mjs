/**
 * 審核作業四子頁＋wizard 回覆／附件／公告（v1.89.45 包 C）斷言測試：
 * 需求檔 goals/goal/hidden_files/doc_indicator_list_columns_20261207.md、
 * review_flow_mockup_feedback_20261207.md（Q1–Q10 定案）。
 *
 * 1. 入口改名：左側＋手機更多選單「審核作業」（page id 為 my-review，使用獨立 page.review 權限），
 *    頁首文案同步改名；舊名「待我審核」不應殘留於導覽／頁首。
 * 2. 四子頁分類（reviewWorkbench.classifyReviewCaseForTabs）：待派工／待審核／
 *    待回覆／進度查詢只顯示與自己相關的項目；角標＝該子頁待處理件數。
 * 3. 進度查詢：最後審核進度＋日期（lastCaseProgress）；舊案 v1／v2 仍可分類顯示。
 * 4. 回覆循環 UI 接線：要求修改／提交回覆／附件上傳／公告按鈕皆在 MyReviewPage；
 *    公告前不顯示「已公告」（以 announceStatus 為準）。
 * 5. 專家自選＋夾帶檔案：文件／指標提出表單皆有專家 1／2 下拉（findExpertCandidates）
 *    與夾帶送審檔案 input，未選齊 2 位擋下；上傳走 Storage（reviewCases/ 路徑）。
 * 6. Supabase 白名單檢查（唯讀）：02-apply-ops.sql 為整份文件 JSON 寫入、無欄位白名單；
 *    03-rls.sql reviewCases 更新分支只認角色、無欄位白名單——新欄位（附件／回覆／
 *    公告）隨整份文件寫入，不需改 Supabase。
 */
import { createRequire } from "node:module";
import { writeFileSync, readdirSync, readFileSync } from "node:fs";
import { resolve, join } from "node:path";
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

/* ---------------- 靜態：入口／四子頁／wizard 接線 ---------------- */

check("入口：左側＋手機更多選單為「審核作業」，page id 與權限鍵不變", () => {
  const app = readFileSync(resolve(ROOT, "src/app/App.tsx"), "utf8");
  // v1.89.46：側邊欄「審核作業」獨立成區、五子項直達（單一入口改為四子頁＋
  // 送審設定）；手機更多選單仍保留單一「審核作業」入口。
  // v1.89.52：六大區重排，「審核作業」改為獨立大區（label），不再是區內
  // 分隔段落標題（{ section } 已移除）。
  assert(app.includes('{ id: "my-review", label: "審核作業"'), "手機更多選單應仍為審核作業");
  assert(app.includes('label: "審核作業"'), "側邊欄應有獨立「審核作業」大區");
  assert(app.includes('page === "my-review"'), "App 仍以 my-review 渲染審核作業頁");
  assert(!app.includes("待我審核"), "App 不應殘留舊名待我審核");
  const ui = readFileSync(resolve(ROOT, "src/components/ui.tsx"), "utf8");
  assert(ui.includes('title: "審核作業"'), "頁首文案應為審核作業");
  const types = readFileSync(resolve(ROOT, "src/types.ts"), "utf8");
  assert(types.includes('"my-review"'), "PageId 仍含 my-review");
  const perms = readFileSync(resolve(ROOT, "src/lib/permissions.ts"), "utf8");
  assert(perms.includes('"my-review": "page.review"'), "審核作業使用獨立權限鍵");
});

check("四子頁：待派工／待審核／待回覆角標＋進度查詢（清單＋modal）", () => {
  const page = readFileSync(resolve(ROOT, "src/features/MyReviewPage.tsx"), "utf8");
  for (const needle of ["待派工(", "待審核(", "待回覆(", "進度查詢"]) {
    assert(page.includes(needle), `審核作業應有子頁「${needle}」`);
  }
  assert(page.includes("classifyReviewCaseForTabs"), "四子頁應走 reviewWorkbench 分類");
  assert(page.includes("renderProgressModal"), "進度查詢點選應開完整流程 modal");
  assert(page.includes("看進度"), "進度查詢清單應有「看進度」按鈕");
  assert(!page.includes("我提出的案件"), "舊「我提出的案件」面板應併入進度查詢");
  assert(!page.includes("輪到我處理"), "舊「輪到我處理」面板應由四子頁取代");
  assert(page.includes("最後進度"), "進度查詢清單應顯示最後審核進度");
});

check("回覆循環 UI：要求修改／提交回覆／歷次回覆", () => {
  const page = readFileSync(resolve(ROOT, "src/features/MyReviewPage.tsx"), "utf8");
  for (const needle of [
    "requestCaseRevision",
    "submitCaseReply",
    // 未勾選「審核通過」時顯示要求修改區，按鈕名稱明確標示待回覆語意。
    "審核通過",
    "退回申請人（待回覆）",
    "要求${revisionTarget}回覆",
    "送出回覆",
    "回覆說明",
    "待回覆（第",
    "歷次回覆",
  ]) {
    assert(page.includes(needle), `審核作業應含「${needle}」`);
  }
});

check("附件 UI：目前待審關／回覆／提出皆可夾帶（Storage 上傳＋addCaseAttachment）", () => {
  const page = readFileSync(resolve(ROOT, "src/features/MyReviewPage.tsx"), "utf8");
  for (const needle of ["uploadReviewAttachment", "addCaseAttachment", "夾帶檔案", "上傳附件"]) {
    assert(page.includes(needle), `審核作業應含「${needle}」`);
  }
  const docs = readFileSync(resolve(ROOT, "src/features/DocumentsPage.tsx"), "utf8");
  const inds = readFileSync(resolve(ROOT, "src/features/IndicatorOverviewPage.tsx"), "utf8");
  for (const [name, text] of [["文件頁", docs], ["指標頁", inds]]) {
    for (const needle of ["夾帶送審檔案", "uploadReviewAttachment", "addCaseAttachment"]) {
      assert(text.includes(needle), `${name}提出表單應含「${needle}」`);
    }
  }
  const rules = readFileSync(resolve(ROOT, "storage.rules"), "utf8");
  assert(rules.includes("match /reviewCases/{caseId}/{file}"), "storage.rules 應有 reviewCases 附件路徑");
  assert(rules.includes("10 * 1024 * 1024"), "storage.rules 附件單檔上限應為 10MB");
});

check("公告 UI：召集人手動按「公告」，公告前不顯示「已公告」", () => {
  const page = readFileSync(resolve(ROOT, "src/features/MyReviewPage.tsx"), "utf8");
  assert(page.includes("公告（最後一關：公告並生效）"), "公告關應顯示「公告」按鈕（非核准）");
  assert(page.includes("publishAnnouncement"), "公告後應同步寫站內公告");
  assert(page.includes("announceStatus === \"已公告\""), "已公告顯示應以 announceStatus 為準");
  assert(page.includes("announceDate"), "公告應寫入文件主檔 announceDate");
  assert(page.includes("uploadKm"), "公告應以 workNotes 記錄上傳 KM");
  assert(page.includes("buildCaseAnnouncement"), "站內公告內文應由 buildCaseAnnouncement 組裝");
});

check("專家自選 UI：文件／指標提出表單皆有專家 1／2（系統內自選或手填院外專家），未選齊擋下", () => {
  for (const file of ["src/features/DocumentsPage.tsx", "src/features/IndicatorOverviewPage.tsx"]) {
    const text = readFileSync(resolve(ROOT, file), "utf8");
    assert(text.includes("findExpertCandidates"), `${file} 應以 findExpertCandidates 帶候選名單`);
    assert(text.includes('expertPickField(0, "專家 1")'), `${file} 應有專家 1 自選欄`);
    assert(text.includes('expertPickField(1, "專家 2")'), `${file} 應有專家 2 自選欄`);
    assert(text.includes("手填院外專家"), `${file} 專家自選應有手填院外專家入口`);
    assert(text.includes("resolveExpertAssigneeDefaults"), `${file} 未選齊 2 位應擋下並提示（共用解析）`);
    // v1.89.73：送出鈕不再因未選齊而 disable，改為點送出後以遺漏清單擋下。
    assert(text.includes("disabled={reviewFormSaving}"), `${file} 送出鈕應只在儲存中停用`);
    assert(text.includes("buildProposalMissingList"), `${file} 送出時應以遺漏清單檢核 2 位專家`);
    assert(text.includes("reviewFormExperts"), `${file} 應有專家自選 state（系統內／院外兩格）`);
  }
});

check("Supabase 白名單檢查（唯讀）：整份文件 JSON 寫入、無欄位白名單", () => {
  const ops = readFileSync(resolve(ROOT, "supabase/02-apply-ops.sql"), "utf8");
  assert(
    ops.includes("insert into public.docs (col, id, data, ts, deleted)"),
    "02-apply-ops.sql 應為整份文件 JSON 寫入（無欄位白名單）",
  );
  assert(!/allowed_fields|field_whitelist|whitelist/.test(ops), "02-apply-ops.sql 不應有欄位白名單");
  const rls = readFileSync(resolve(ROOT, "supabase/03-rls.sql"), "utf8");
  const marker = "when 'reviewCases' then app.is_admin() or app.is_ganshi()\n          or coalesce(o->>'submittedBy', '') = app.staff_id()";
  const at = rls.indexOf(marker);
  assert(at >= 0, "03-rls.sql 應有 reviewCases 更新分支（角色判斷）");
  const branch = rls.slice(at, at + 600);
  assert(!branch.includes("- array["), "reviewCases 更新分支不應有欄位白名單（只認角色）");
  assert(!branch.includes("attachments") && !branch.includes("replyPending"), "reviewCases 更新分支不應列舉新欄位");
});

/* ---------------- bundle：四子頁分類＋進度＋公告組裝 ---------------- */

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
  "/tmp/review-workflow-c-test.ts",
  `export { DEFAULT_APPROVAL_TEMPLATE_STEPS, V3_APPROVAL_TEMPLATE_STEPS, LEGACY_APPROVAL_TEMPLATE_STEPS, cloneTemplateSteps, buildApprovalSteps, emptyGuidelineDoc } from "${ROOT}/src/lib/documents";\n` +
    `export { buildReviewCaseForDoc, assignCaseReviewer, submitCaseToLeader, startAbolishAdminReview, canDecideCaseStep, decideCaseStep, requestCaseRevision, submitCaseReply, addCaseAttachment, cancelReviewCase, isCaseAwaitingAssignment, isCasePendingFor, currentCaseStepIndex, normalizeReviewCase } from "${ROOT}/src/lib/reviewCases";\n` +
    `export { buildApprovalScope, resolveStepAssigneeDefaults, findExpertCandidates } from "${ROOT}/src/lib/orgStructure";\n` +
    `export { classifyReviewCaseForTabs, countMemberDispatches, isCaseRelatedTo, lastCaseProgress } from "${ROOT}/src/lib/reviewWorkbench";\n` +
    `export { buildCaseAnnouncement, MAX_REVIEW_ATTACHMENT_SIZE } from "${ROOT}/src/lib/reviewAttachments";\n`,
);
await build({
  entryPoints: ["/tmp/review-workflow-c-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/review-workflow-c-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/review-workflow-c-test.cjs")("/tmp/review-workflow-c-test.cjs");

const actor = { id: "9999", name: "提出人" };
const users = [
  { staffId: "1001", name: "陳召集", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward", roles: ["品管組召集人"] }] },
  { staffId: "1002", name: "王督導", unitCode: "9A", title: "督導", memberships: [] },
  { staffId: "1003", name: "李副主任", unitCode: "9A", title: "副主任", memberships: [] },
  { staffId: "1004", name: "張組長", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward-w1", roles: ["品管組組長"] }] },
  { staffId: "1005", name: "林幹事", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward", roles: ["品管組執行幹事"] }] },
  { staffId: "1006", name: "趙組員", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward-w1", roles: ["品管組審查員"] }] },
  { staffId: "1007", name: "錢組員", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward-w1", roles: ["品管組審查員"] }] },
  { staffId: "1008", name: "吳醫師", unitCode: "9A", title: "主治醫師", memberships: [] },
  { staffId: "1009", name: "鄭教授", unitCode: "9A", title: "教授", memberships: [] },
  { staffId: "1010", name: "周護理師", unitCode: "9A", title: "N4", memberships: [] },
  { staffId: "1012", name: "沈一般", unitCode: "9A", title: "護理師", memberships: [] },
];
const scopeOf = (doc) => lib.buildApprovalScope(doc, users);
const actorOf = (id, over = {}) => ({ id, name: id, roles: over.roles ?? [], title: over.title ?? "", isAdmin: over.isAdmin ?? false });

function makeDoc(over = {}) {
  const base = lib.emptyGuidelineDoc();
  return {
    ...base,
    id: over.id ?? "gd-test",
    code: over.code ?? "TEST-001",
    name: over.name ?? "測試文件",
    category: over.category ?? "照護標準",
    subCategory: over.subCategory ?? "專科",
    ownerUnit: "9B",
    ownerId: "9998",
    ownerName: "負責人",
    version: "v1.0",
    status: over.status ?? "正式",
    ...(over.revisionOfVersion !== undefined ? { revisionOfVersion: over.revisionOfVersion } : {}),
    reviewGroupId: over.reviewGroupId !== undefined ? over.reviewGroupId : "g-ward",
    reviewWorkGroupId: over.reviewWorkGroupId !== undefined ? over.reviewWorkGroupId : "g-ward-w1",
  };
}

function v3Defaults() {
  return [
    { assigneeId: "1008", assigneeName: "吳醫師" },
    { assigneeId: "1009", assigneeName: "鄭教授" },
    { assigneeId: "1002", assigneeName: "王督導" },
    { assigneeId: "", assigneeName: "" },
    { assigneeId: "1004", assigneeName: "張組長" },
    { assigneeId: "1001", assigneeName: "陳召集" },
    { assigneeId: "1003", assigneeName: "李副主任" },
    { assigneeId: "1001", assigneeName: "陳召集" },
  ];
}

function makeCase(kind = "修訂", options = {}, templateSteps = lib.V3_APPROVAL_TEMPLATE_STEPS) {
  const doc = makeDoc();
  const scope = scopeOf(doc);
  const result = lib.buildReviewCaseForDoc(
    doc,
    kind,
    {
      revisionContent: kind === "修訂" ? "修訂內容與理由" : "",
      abolishReason: kind === "廢止" ? "廢止理由" : "",
      submitNote: kind === "審閱" ? "審閱說明" : "",
      impactScope: "全院",
      alternativeDoc: "",
      revisionDiff: [],
    },
    lib.cloneTemplateSteps(templateSteps),
    { leaderIds: scope.leaderIds, leaderNames: ["張組長"], convenerIds: scope.convenerIds },
    actor,
    [],
    { stepAssigneeDefaults: v3Defaults(), ...options },
  );
  assert(result.ok, `建案應成功（${kind}）：${result.reason}`);
  return result.reviewCase;
}

function fillContent(reviewCase) {
  const fields = [
    { id: "c1", checked: true, notApplicable: false },
    { id: "c2", checked: true, notApplicable: false },
  ];
  return { ...reviewCase, formChecklist: fields };
}

function submitV3(reviewCase) {
  const sent = lib.submitCaseToLeader(fillContent(reviewCase), actor);
  assert(sent.ok, `送出應成功：${sent.reason}`);
  return sent.reviewCase;
}

function decide(reviewCase, index, actorId, over = {}) {
  const scope = scopeOf(makeDoc());
  const result = lib.decideCaseStep(
    reviewCase,
    index,
    actorOf(actorId, over),
    "核准",
    "同意",
    scope,
    undefined,
    users,
  );
  assert(result.ok, `第 ${index + 1} 關核准應成功（${actorId}）：${result.reason}`);
  return result.reviewCase;
}

function toMemberReview() {
  let item = submitV3(makeCase("修訂"));
  item = decide(item, 0, "1008");
  item = decide(item, 1, "1009");
  item = decide(item, 2, "1002", { title: "督導" });
  const assigned = lib.assignCaseReviewer(item, { id: "1004", name: "張組長" }, { id: "1006", name: "趙組員" }, users);
  assert(assigned.ok, `派工應成功：${assigned.reason}`);
  return assigned.reviewCase;
}

const classify = (item, actorId, over = {}) =>
  lib.classifyReviewCaseForTabs(item, actorOf(actorId, over), scopeOf(makeDoc()));

check("分類：待完成內容只進進度查詢（提出人相關），不進三個待辦", () => {
  const item = makeCase("修訂");
  assert(eq(classify(item, "9999"), { assign: false, review: false, reply: false, progress: true }), "提出人應只在進度查詢看到待完成內容案");
  assert(eq(classify(item, "1012"), { assign: false, review: false, reply: false, progress: false }), "無關者不應在任何子頁看到此案");
  assert(lib.isCaseRelatedTo(item, "9999"), "提出人應與案件相關");
  assert(!lib.isCaseRelatedTo(item, "1012"), "無關者應與案件無關");
  assert(lib.isCaseRelatedTo(item, "1012", true), "管理員視為與全部案件相關");
});

check("分類：專家審查中輪到該位專家（待審核），組長與提出人不進待辦", () => {
  const item = submitV3(makeCase("修訂"));
  assert(classify(item, "1008").review, "第一位專家應在待審核");
  assert(!classify(item, "1009").review, "第二位專家尚未輪到，不應在待審核");
  assert(!classify(item, "1004").assign && !classify(item, "1004").review, "組長在專家審查階段不進待辦");
  assert(!classify(item, "9999").review, "提出人在審核中不進待審核");
  assert(classify(item, "1008").progress, "專家亦在進度查詢看到此案（具名指派者相關）");
});

check("分類：待派工只給組長（與管理員），組員不進待辦", () => {
  let item = submitV3(makeCase("修訂"));
  item = decide(item, 0, "1008");
  item = decide(item, 1, "1009");
  item = decide(item, 2, "1002", { title: "督導" });
  assert(lib.isCaseAwaitingAssignment(item), "督導通過後應為待派工");
  assert(classify(item, "1004").assign, "組長應在待派工");
  assert(classify(item, "1004", { isAdmin: true }).assign, "管理員亦在待派工");
  assert(!classify(item, "1006").assign && !classify(item, "1006").review, "組員在待派工時不進待辦");
});

check("分類：派工後輪到該位組員（待審核），組長退出待辦", () => {
  const item = toMemberReview();
  assert(classify(item, "1006").review, "被指派組員應在待審核");
  assert(!classify(item, "1007").review, "未被指派的組員不應在待審核");
  assert(!classify(item, "1004").review && !classify(item, "1004").assign, "派工後組長不進待辦");
});

check("分類：待回覆只給被指定者（申請人），回覆後回到原組員待審核", () => {
  let item = toMemberReview();
  const scope = scopeOf(makeDoc());
  const requested = lib.requestCaseRevision(item, 3, actorOf("1006"), "申請人", "請補充參考資料", scope);
  assert(requested.ok, `要求修改應成功：${requested.reason}`);
  item = requested.reviewCase;
  assert(item.status === "待回覆", "要求修改後狀態應為待回覆");
  assert(classify(item, "9999").reply, "申請人應在待回覆");
  assert(!classify(item, "1006").reply && !classify(item, "1006").review, "組員在待回覆時不進待辦");
  const replied = lib.submitCaseReply(item, { id: "9999", name: "提出人" }, "已補充參考資料");
  assert(replied.ok, `申請人回覆應成功：${replied.reason}`);
  item = replied.reviewCase;
  assert(classify(item, "1006").review, "回覆後應回到原組員待審核");
  assert(!classify(item, "9999").reply, "回覆後申請人退出待回覆");
});

check("取消申請：僅申請人可取消進行中案件，終態不可取消且可正規化", () => {
  const item = toMemberReview();
  assert(!lib.cancelReviewCase(item, actorOf("1006")).ok, "非申請人不得取消");
  const cancelled = lib.cancelReviewCase(item, actor);
  assert(cancelled.ok && cancelled.reviewCase.status === "取消申請", "申請人可取消進行中案件");
  assert(!lib.cancelReviewCase(cancelled.reviewCase, actor).ok, "已取消案件不可再次取消");
  assert(lib.normalizeReviewCase(item.id, cancelled.reviewCase).status === "取消申請", "取消狀態應可正規化");
});

check("組員派工統計：依目前承辦人每案計一次，年度與學年度日期邊界正確", () => {
  const base = toMemberReview();
  const rows = [
    { ...base, id: "d1", assignedReviewerId: "1006", assignedReviewerName: "趙組員", assignedAt: "2025-01-01T00:00:00.000Z" },
    { ...base, id: "d2", assignedReviewerId: "1006", assignedReviewerName: "趙組員", assignedAt: "2025-12-31T23:59:59.000Z" },
    { ...base, id: "d3", assignedReviewerId: "1007", assignedReviewerName: "錢組員", assignedAt: "2026-01-01T00:00:00.000Z" },
    { ...base, id: "d4", assignedReviewerId: "1007", assignedReviewerName: "錢組員", assignedAt: "2025-08-01T00:00:00.000Z" },
    { ...base, id: "d5", assignedReviewerId: "1007", assignedReviewerName: "錢組員", assignedAt: "2026-07-31T23:59:59.000Z" },
  ];
  const calendar = lib.countMemberDispatches(rows, "calendarYear", 2025);
  assert(calendar.startDate === "2025-01-01" && calendar.endDate === "2025-12-31", "年度顯示區間應含 12/31");
  assert(calendar.counts.find((row) => row.memberId === "1006")?.count === 2, "年度應計入 1006 的兩案");
  assert(calendar.counts.find((row) => row.memberId === "1007")?.count === 1, "年度應計入 1007 的年內案件並排除隔年");
  const academic = lib.countMemberDispatches(rows, "academicYear", 2025);
  assert(academic.startDate === "2025-08-01" && academic.endDate === "2026-07-31", "學年度應為 8/1 至次年 7/31");
  assert(academic.counts.find((row) => row.memberId === "1007")?.count === 3, "學年度含次年 1 月、8/1 與 7/31");
});

check("分類＋進度：公告關輪到召集人；公告後只剩進度查詢，最後進度為公告核准", () => {
  let item = toMemberReview();
  item = decide(item, 3, "1006");
  item = decide(item, 4, "1004");
  item = decide(item, 5, "1001");
  item = decide(item, 6, "1003", { title: "副主任" });
  assert(item.announceStatus === "待公告", "副主任核准後仍待公告（公告前不得顯示已公告）");
  assert(classify(item, "1001").review, "公告關應輪到召集人（待審核）");
  const scope = scopeOf(makeDoc());
  const announced = lib.decideCaseStep(item, 7, actorOf("1001"), "核准", "公告", scope, undefined, users);
  assert(announced.ok, `公告關核准應成功：${announced.reason}`);
  item = announced.reviewCase;
  assert(item.status === "核准生效" && item.announceStatus === "已公告", "公告後應核准生效且已公告");
  assert(eq(classify(item, "1001"), { assign: false, review: false, reply: false, progress: true }), "結案後召集人只在進度查詢看到此案");
  const last = lib.lastCaseProgress(item);
  assert(last.text.includes("第 8 關") && last.text.includes("公告") && last.text.includes("核准"), `最後進度應為第 8 關公告核准，實際：${last.text}`);
  assert(last.date !== "", "最後進度應有日期");
});

check("進度：無已決定關卡時顯示目前待審關", () => {
  const item = makeCase("修訂");
  const last = lib.lastCaseProgress(item);
  assert(last.text.includes("待第 1 關") && last.text.includes("專家"), `待完成內容案最後進度應為待第 1 關專家，實際：${last.text}`);
});

check("舊案：v1 待指派歸組長待派工；v2 待完成內容只進進度查詢", () => {
  const v1 = makeCase("修訂", { flowVersion: "v1" }, lib.LEGACY_APPROVAL_TEMPLATE_STEPS);
  assert(v1.flowVersion === "v1" && v1.status === "待指派", "v1 案應為待指派");
  assert(classify(v1, "1004").assign, "v1 待指派案組長應在待派工");
  assert(!classify(v1, "1006").review, "v1 待指派案組員不進待審核");
  assert(classify(v1, "9999").progress, "v1 案提出人仍在進度查詢追蹤");
  const v2 = makeCase("修訂", { flowVersion: "v2" }, lib.DEFAULT_APPROVAL_TEMPLATE_STEPS);
  assert(v2.flowVersion === "v2" && v2.status === "待完成內容", "v2 案應為待完成內容");
  assert(eq(classify(v2, "9999"), { assign: false, review: false, reply: false, progress: true }), "v2 待完成內容案提出人只在進度查詢");
});

check("公告組裝＋附件限制：站內公告內文與附件上限", () => {
  const item = makeCase("修訂");
  const content = lib.buildCaseAnnouncement(item, "2026-12-07");
  assert(content.title.includes("TEST-001") && content.title.includes("測試文件"), "公告標題應含編號與名稱");
  assert(content.body.includes("2026-12-07"), "公告內文應含公告日期");
  assert(content.audience === "all" && content.active === true, "公告對象應為全員且啟用");
  assert(lib.MAX_REVIEW_ATTACHMENT_SIZE === 10 * 1024 * 1024, "附件單檔上限應為 10MB");
});

console.log(`\n${pass} checks passed`);
