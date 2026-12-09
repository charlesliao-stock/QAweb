/**
 * 審核表逐關進行 wizard 斷言測試（2026-12-06，v1.89.34）：
 * 示意圖 shen-he-biao-shi-yi-tu（逐關 wizard）＋ pin-guan-xi-tong-ui-she-ji-shi-yi-tu（開啟方式）。
 *
 * 1. 六關順序：申請單位填寫→確認事項→民眾簽名→專業審查→行政審查→公告。
 * 2. 進度計算：只顯示適用項目（子類對不上的大綱變體不列出、不呈現
 *    不適用選項）；非衛教民眾簽名／該段 0 關／公告關排除在分母之外。
 *    v1.89.47：舊「不適用」機制已移除（isCheckItemDefaultNotApplicable
 *    刪除；進度按顯示的適用項目計算）。
 * 3. 模板跟著類別走：五類大綱不同；共通項目（字型／參考資料／內容／圖影音來源）齊全；
 *    衛教教材多表面效度＋民眾簽名適用；未知類別 fallback 通用模板。
 * 4. 欄位設定 resolver：無設定→全顯示；有設定→只顯示勾選；未知 id 忽略。
 * 5. 簽核方式：專家無指派→sign，其餘→login；新案七階皆 login。
 * 6. 簽屬日期：簽名模式 decidedAt／signedAt 皆為送出當日，不可手改為過去日期。
 * 7. 舊案相容：無新欄位時預設空值，決定流程不變。
 * 8. 表尾回歸：全站不得出現「護理標準組制定」行。
 * 9. 接線（靜態）：待我審核頁含 wizard（進度條／關卡導覽／上一關／下一關／民眾簽名／簽核方式）。
 * 10. 提出後自動展開 wizard（修復「提出修訂沒跳填審查表」）：文件／指標送出成功後
 *     導向待我審核並自動展開新建案件的 wizard；找不到案時提示、不靜默失敗；
 *     核准閘門仍不檢查 wizard 進度（未擅自改硬擋，待使用者定案）。
 */
import { createRequire } from "node:module";
import { writeFileSync, readFileSync, readdirSync, existsSync } from "node:fs";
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
const today = () => new Date().toISOString().slice(0, 10);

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
  "/tmp/review-form-wizard-test.ts",
  `export { buildReviewCase, buildReviewCaseForDoc, decideCaseStep, normalizeReviewCase, updateReviewFormState } from "${ROOT}/src/lib/reviewCases";\n` +
    `export { emptyGuidelineDoc, cloneTemplateSteps } from "${ROOT}/src/lib/documents";\n` +
    `export { buildApprovalScope } from "${ROOT}/src/lib/orgStructure";\n` +
    `export { WIZARD_STEP_LABELS, REVIEW_FORM_TEMPLATES, GENERIC_REVIEW_FORM_TEMPLATE, resolveReviewFormTemplate, resolveWizardCheckItems, reviewAuthMode, computeWizardProgress } from "${ROOT}/src/lib/reviewFormWizard";\n`,
);
await build({
  entryPoints: ["/tmp/review-form-wizard-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/review-form-wizard-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/review-form-wizard-test.cjs")("/tmp/review-form-wizard-test.cjs");

const actor = { id: "9999", name: "提出人" };
const adminActor = { id: "0001", name: "管理員", roles: [], title: "", isAdmin: true };
const users = [
  { staffId: "1001", name: "陳召集", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward", roles: ["品管組召集人"] }] },
  { staffId: "1004", name: "張組長", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward-w1", roles: ["品管組組長"] }] },
  { staffId: "1006", name: "趙組員", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward-w1", roles: ["品管組審查員"] }] },
  { staffId: "1007", name: "錢組員", unitCode: "9A", title: "", memberships: [{ groupId: "g-ward-w1", roles: ["品管組審查員"] }] },
];
const scopeOf = (doc) => lib.buildApprovalScope(doc, users);

function makeDoc(over = {}) {
  const base = lib.emptyGuidelineDoc();
  return {
    ...base,
    id: over.id ?? "gd-test",
    code: over.code ?? "TEST-001",
    name: over.name ?? "測試文件",
    category: "照護標準",
    subCategory: "專科",
    ownerUnit: "9B",
    ownerId: "9998",
    ownerName: "負責人",
    version: "v1.0",
    announceDate: over.announceDate ?? "2024-01-15",
    lastRevisionDate: over.lastRevisionDate ?? "2024-01-15",
    lastReviewDate: over.lastReviewDate ?? "2024-01-15",
    nextReviewDate: over.nextReviewDate ?? "",
    status: over.status ?? "正式",
    reviewGroupId: "g-ward",
    reviewWorkGroupId: "g-ward-w1",
    ...over,
  };
}

function makeCase(kind = "修訂") {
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
    lib.cloneTemplateSteps(),
    { leaderIds: scope.leaderIds, leaderNames: ["張組長"], convenerIds: scope.convenerIds },
    actor,
    [],
    { flowVersion: "v2" },
  );
  assert(result.ok, `建案應成功（${kind}）：${result.reason}`);
  return { doc: result.doc, reviewCase: result.reviewCase };
}

function progressOf(reviewCase, category, subCategory, checklist = [], publicSignature = null) {
  const template = lib.resolveReviewFormTemplate(category);
  // v1.89.47：確認項目只顯示與該子類相關者（轉接時依子類篩選）。
  const fields = lib.resolveWizardCheckItems(template, reviewCase.reviewFormFields, subCategory);
  return {
    template,
    fields,
    progress: lib.computeWizardProgress({
      reviewCase,
      template,
      fields,
      checklist,
      publicSignature,
      subCategory,
    }),
  };
}

/* ---------------- 1. 六關順序 ---------------- */

check("六關順序：申請單位填寫→確認事項→民眾簽名→專業審查→行政審查→公告", () => {
  assert(
    JSON.stringify(lib.WIZARD_STEP_LABELS.map((s) => s.label)) ===
      JSON.stringify(["申請單位填寫", "確認事項", "民眾簽名", "專業審查", "行政審查", "公告"]),
    "六關順序應為示意圖順序",
  );
  assert(
    JSON.stringify(lib.WIZARD_STEP_LABELS.map((s) => s.id)) ===
      JSON.stringify(["apply", "confirm", "public", "professional", "admin", "publish"]),
    "六關 id 應為 apply／confirm／public／professional／admin／publish",
  );
});

/* ---------------- 2. 進度計算：只顯示適用項目 ---------------- */

check("新案進度結構：申請 100%、確認 0%／9 項（專科只列適用項目）、非衛教民眾簽名 null、專業 0/2、行政 0/3、公告 null", () => {
  const { reviewCase } = makeCase("修訂");
  const { progress } = progressOf(reviewCase, "照護標準", "專科");
  const byId = Object.fromEntries(progress.steps.map((s) => [s.id, s]));
  assert(byId.apply.pct === 100, `申請必填全填應為 100%，實為 ${byId.apply.pct}`);
  assert(byId.confirm.pct === 0 && byId.confirm.total === 9, `確認未勾選應為 0%／9 項，實為 ${byId.confirm.pct}%／${byId.confirm.total} 項`);
  assert(byId.public.pct === null, "非衛教教材的民眾簽名關應為 null（不適用）");
  assert(byId.professional.pct === 0 && byId.professional.total === 2, "專業審查應為 0%／2 關");
  assert(byId.admin.pct === 0 && byId.admin.total === 3, "行政審查應為 0%／3 關（v2：執行幹事→召集人→副主任）");
  assert(byId.publish.pct === null, "公告關不計入總進度分母，應為 null");
  assert(progress.published === false && progress.publishable === false, "新案不應可公告／已公告");
});

check("總進度排除不適用關：全填＋確認全勾＋審查未過時為 50%（非 40%）", () => {
  const { reviewCase } = makeCase("修訂");
  const template = lib.resolveReviewFormTemplate("照護標準");
  const fields = lib.resolveWizardCheckItems(template, reviewCase.reviewFormFields, "專科");
  const checklist = fields.map((item) => ({ id: item.id, checked: true, notApplicable: false }));
  const { progress } = progressOf(reviewCase, "照護標準", "專科", checklist);
  const byId = Object.fromEntries(progress.steps.map((s) => [s.id, s]));
  assert(byId.confirm.pct === 100, "確認全勾應為 100%");
  assert(progress.overall === 50, `總進度應為 (100+100+0+0)/4=50%，實為 ${progress.overall}%（民眾簽名 null 與公告 null 不可進分母）`);
});

check("只顯示適用項目：專科案只列專科大綱（不列技術／管路大綱），不呈現不適用選項；進度按顯示項目計算", () => {
  const { reviewCase } = makeCase("修訂");
  const template = lib.resolveReviewFormTemplate("照護標準");
  // 模板共 11 項：專科案只顯示 9 項（技術／管路大綱變體不列出）。
  const fields = lib.resolveWizardCheckItems(template, reviewCase.reviewFormFields, "專科");
  assert(fields.length === 9, `專科案確認項目應為 9 項（11-2），實為 ${fields.length} 項`);
  assert(fields.some((i) => i.id === "outline-specialty"), "專科案應列出專科大綱");
  assert(!fields.some((i) => i.id === "outline-technical-std"), "專科案不應列出技術標準大綱");
  assert(!fields.some((i) => i.id === "outline-tubing"), "專科案不應列出管路大綱");
  const { progress: p1 } = progressOf(reviewCase, "照護標準", "專科");
  const confirm1 = p1.steps.find((s) => s.id === "confirm");
  assert(confirm1.total === 9, `專科案確認分母應為顯示的 9 項，實為 ${confirm1.total}`);
  assert(!confirm1.detail.includes("不適用"), "確認明細不應再提及不適用");
  const checklist = fields.map((item) => ({ id: item.id, checked: true, notApplicable: false }));
  const { progress: p2 } = progressOf(reviewCase, "照護標準", "專科", checklist);
  const confirm2 = p2.steps.find((s) => s.id === "confirm");
  assert(confirm2.pct === 100 && confirm2.total === 9, "顯示項目全勾應為 100%／9 項");
});

check("子類對不上的大綱變體不列出：專科只列專科大綱、管路只列管路大綱、技術只列技術標準大綱、子類為空全列", () => {
  const template = lib.resolveReviewFormTemplate("照護標準");
  const bySub = (sub) => lib.resolveWizardCheckItems(template, null, sub).map((i) => i.id);
  const specialty = bySub("專科");
  assert(specialty.includes("outline-specialty"), "專科子類應列出專科大綱");
  assert(!specialty.includes("outline-tubing") && !specialty.includes("outline-technical-std"), "專科子類不應列出管路／技術大綱");
  const tubing = bySub("管路");
  assert(tubing.includes("outline-tubing"), "管路子類應列出管路大綱");
  assert(!tubing.includes("outline-specialty") && !tubing.includes("outline-technical-std"), "管路子類不應列出專科／技術大綱");
  const technical = bySub("技術");
  assert(technical.includes("outline-technical-std"), "技術子類應列出技術標準大綱");
  assert(!technical.includes("outline-specialty") && !technical.includes("outline-tubing"), "技術子類不應列出專科／管路大綱");
  assert(bySub("").length === template.items.length, "子類為空時不擅自排除（全列）");
  assert(bySub("不存在的子類").length === template.items.length, "無法對應的子類不擅自排除（全列）");
  const { progress } = progressOf(makeCase("修訂").reviewCase, "照護標準", "專科");
  const confirm = progress.steps.find((s) => s.id === "confirm");
  assert(confirm.total === 9, `專科案確認分母應為 11-2=9（v1.89.45 補共通著作權／肖像項），實為 ${confirm.total}`);
});

check("該段 0 關不適用：模板無專業關時專業 pct 為 null 且不計總進度", () => {
  const { reviewCase } = makeCase("修訂");
  const adminOnly = {
    ...reviewCase,
    approvalSteps: reviewCase.approvalSteps.filter((s) => s.phase === "行政審查"),
  };
  const { progress } = progressOf(adminOnly, "照護標準", "專科");
  const byId = Object.fromEntries(progress.steps.map((s) => [s.id, s]));
  assert(byId.professional.pct === null, "專業段 0 關應為 null");
  assert(byId.admin.pct === 0, "行政段 0/3 應為 0%");
  assert(progress.overall === 33, `總進度應為 (100+0+0)/3=33%，實為 ${progress.overall}%`);
});

check("民眾簽名進度（衛教教材）：3 項計分，非衛教不適用", () => {
  const { reviewCase } = makeCase("審閱");
  const { progress: p0 } = progressOf(reviewCase, "衛教教材", "書面");
  const pub0 = p0.steps.find((s) => s.id === "public");
  assert(pub0.pct === 0 && pub0.total === 3, `衛教教材民眾簽名未完成應為 0%／3 項，實為 ${pub0.pct}%／${pub0.total} 項`);
  const sig = {
    readerName: "王民眾",
    readDate: "2026-11-05",
    contentUnderstood: true,
    wordingUnderstood: true,
    signerName: "王民眾",
    method: "打字",
    signedAt: today(),
  };
  const { progress: p1 } = progressOf(reviewCase, "衛教教材", "書面", [], sig);
  const pub1 = p1.steps.find((s) => s.id === "public");
  assert(pub1.pct === 100, `民眾簽名完成應為 100%，實為 ${pub1.pct}%`);
  const partial = { ...sig, wordingUnderstood: false, signerName: "", signedAt: "" };
  const { progress: p2 } = progressOf(reviewCase, "衛教教材", "書面", [], partial);
  const pub2 = p2.steps.find((s) => s.id === "public");
  assert(pub2.pct === 33, `僅內容能了解應為 33%，實為 ${pub2.pct}%`);
});

check("全部適用關 100% 才可公告；核准生效視為已公告", () => {
  const { reviewCase } = makeCase("修訂");
  const template = lib.resolveReviewFormTemplate("照護標準");
  const fields = lib.resolveWizardCheckItems(template, reviewCase.reviewFormFields, "專科");
  const checklist = fields.map((item) => ({ id: item.id, checked: true, notApplicable: false }));
  const approved = {
    ...reviewCase,
    approvalSteps: reviewCase.approvalSteps.map((s) => ({ ...s, decision: "核准" })),
  };
  const { progress: p1 } = progressOf(approved, "照護標準", "專科", checklist);
  assert(p1.publishable === true && p1.published === false, "全過但未生效應為可公告、未已公告");
  assert(p1.overall === 100, "全過時總進度應為 100%");
  const effected = { ...approved, status: "核准生效" };
  const { progress: p2 } = progressOf(effected, "照護標準", "專科", checklist);
  assert(p2.published === true, "核准生效應視為已公告");
});

/* ---------------- 3. 模板跟著類別走 ---------------- */

check("五類大綱不同；共通項目齊全；衛教多表面效度＋民眾簽名", () => {
  const outlines = {
    照護標準: "專科照護標準：定義",
    護理技術: "技術標準：目的",
    作業指導書: "作業指導書：參考文件管制中心",
    護理指標: "護理指標：Ten steps",
    衛教教材: "衛教教材：參見「健康識能友善教材審查指引」",
  };
  for (const [category, text] of Object.entries(outlines)) {
    const template = lib.resolveReviewFormTemplate(category);
    assert(
      template.items.some((i) => i.group === "大綱" && i.text.startsWith(text)),
      `${category} 大綱應為「${text}」開頭`,
    );
    for (const id of ["font", "references", "content"]) {
      assert(template.items.some((i) => i.id === id), `${category} 應含共通項目 ${id}`);
    }
    assert(
      template.publicSignature === (category === "衛教教材"),
      `${category} 民眾簽名適用應為 ${category === "衛教教材"}`,
    );
  }
  const edu = lib.resolveReviewFormTemplate("衛教教材");
  assert(edu.items.some((i) => i.id === "public-validity"), "衛教教材應多民眾表面效度項目");
  assert(edu.items.some((i) => i.id === "media-source"), "衛教教材應含圖／影音來源項目");
  const indicator = lib.resolveReviewFormTemplate("護理指標");
  assert(indicator.items.some((i) => i.group === "日期" && i.text.includes("同一列")), "護理指標日期規則應為同一列標示");
});

check("公告方式跟著類別走；未知類別 fallback 通用模板", () => {
  assert(lib.resolveReviewFormTemplate("照護標準").publishChannel.includes("知識管理系統"), "照護標準公告應走 KM");
  assert(lib.resolveReviewFormTemplate("作業指導書").publishChannel.includes("文件管制中心"), "作業指導書公告應多文件管制中心登錄");
  assert(lib.resolveReviewFormTemplate("護理指標").publishChannel.includes("品管審查排程"), "護理指標公告應登錄品管審查排程");
  assert(lib.resolveReviewFormTemplate("衛教教材").publishChannel.includes("民眾衛教專區"), "衛教教材公告應上架民眾衛教專區");
  const generic = lib.resolveReviewFormTemplate("不存在的類別");
  assert(generic === lib.GENERIC_REVIEW_FORM_TEMPLATE, "未知類別應 fallback 通用模板");
  assert(generic.items.some((i) => i.id === "font"), "通用模板應含共通項目");
  assert(generic.publicSignature === false, "通用模板不應有民眾簽名");
});

/* ---------------- 4. 欄位設定 resolver ---------------- */

check("欄位設定轉接（documents.ts 模型，群組開關）：未傳／null 全顯示；群組關閉即濾掉該群組；未知 key 忽略；全關全不顯示", () => {
  const template = lib.resolveReviewFormTemplate("照護標準");
  const all = (settings) => lib.resolveWizardCheckItems(template, settings);
  assert(all().length === template.items.length, "未傳設定應全顯示");
  assert(all(null).length === template.items.length, "設定 null 應全顯示");
  const hideFont = all({ showSubmitterAnswers: true, confirmItems: { 字型: false }, stepSignatures: {} });
  const fontCount = template.items.filter((i) => i.group === "字型").length;
  assert(
    fontCount > 0 && !hideFont.some((i) => i.group === "字型") && hideFont.length === template.items.length - fontCount,
    "關閉字型群組應濾掉該群組全部項目",
  );
  const unknown = all({ showSubmitterAnswers: true, confirmItems: { 不存在的群組: false }, stepSignatures: {} });
  assert(unknown.length === template.items.length, "未知群組 key 應忽略");
  const groups = [...new Set(template.items.map((i) => i.group))];
  const allOff = all({
    showSubmitterAnswers: true,
    confirmItems: Object.fromEntries(groups.map((g) => [g, false])),
    stepSignatures: {},
  });
  assert(allOff.length === 0, "全部群組關閉應全不顯示");
  // 案內快照即設定來源：建案快照（預設全顯示）轉接後應與模板項目數一致。
  const { reviewCase } = makeCase("修訂");
  assert(
    lib.resolveWizardCheckItems(template, reviewCase.reviewFormFields).length === template.items.length,
    "建案快照預設全顯示時轉接應含全部項目",
  );
});

/* ---------------- 5. 簽核方式 ---------------- */

check("簽核方式：專家無指派為 sign，其餘為 login；新案六階皆 login", () => {
  const { reviewCase } = makeCase("修訂");
  assert(reviewCase.approvalSteps.every((s) => lib.reviewAuthMode(s) === "login"), "新案六階皆應為 login（指定人員登入後確認）");
  assert(lib.reviewAuthMode({ phase: "專業審查", role: "專家", decision: "待審核" }) === "sign", "專家無指派應為 sign（簽名／打字）");
  assert(
    lib.reviewAuthMode({ phase: "專業審查", role: "專家", assigneeId: "1234", assigneeName: "王醫師", decision: "待審核" }) === "login",
    "專家已具名指派應為 login",
  );
  assert(lib.reviewAuthMode({ phase: "行政審查", role: "組長", decision: "待審核" }) === "login", "組長關應為 login");
});

/* ---------------- 6. 簽屬日期 ---------------- */

check("簽名模式決定：decidedBy 記簽名人、decidedAt 為送出當日、history 註記簽核方式與經手人", () => {
  const { reviewCase } = makeCase("修訂");
  const expertCase = {
    ...reviewCase,
    status: "審核中",
    approvalSteps: [
      { phase: "專業審查", role: "專家", decision: "待審核" },
      ...reviewCase.approvalSteps.map((s) => ({ ...s })),
    ],
  };
  const result = lib.decideCaseStep(
    expertCase,
    0,
    adminActor,
    "核准",
    "同意",
    undefined,
    { name: "王醫師", method: "打字簽名" },
  );
  assert(result.ok, `簽名模式核准應成功：${result.reason}`);
  const step = result.reviewCase.approvalSteps[0];
  assert(step.decidedBy === "王醫師", `decidedBy 應為簽名人王醫師，實為 ${step.decidedBy}`);
  assert(step.decidedAt.slice(0, 10) === today(), `簽屬日應為送出當日 ${today()}，實為 ${step.decidedAt}`);
  const lastHistory = result.reviewCase.history[result.reviewCase.history.length - 1];
  assert(lastHistory.note.includes("簽核方式：打字簽名"), "history 應註記簽核方式");
  assert(lastHistory.note.includes("經手 管理員"), "history 應註記經手人");
});

check("簽名模式未填簽名人姓名應擋下；未傳 signer 時行為不變（decidedBy 為決定者）", () => {
  const { reviewCase } = makeCase("修訂");
  const expertCase = {
    ...reviewCase,
    status: "審核中",
    approvalSteps: [{ phase: "專業審查", role: "專家", decision: "待審核" }],
  };
  const empty = lib.decideCaseStep(expertCase, 0, adminActor, "核准", "同意", undefined, { name: "  ", method: "打字簽名" });
  assert(empty.ok === false, "簽名模式未填姓名應擋下");
  const plain = lib.decideCaseStep(expertCase, 0, adminActor, "核准", "同意", undefined);
  assert(plain.ok && plain.reviewCase.approvalSteps[0].decidedBy === "管理員", "未傳 signer 時 decidedBy 應為決定者本人");
});

check("民眾簽名 signedAt 一律以送出當日寫入（傳入過去日期亦被覆寫）；未填姓名擋下；結案不可改", () => {
  const { reviewCase } = makeCase("審閱");
  const past = lib.updateReviewFormState(
    reviewCase,
    {
      publicSignature: {
        readerName: "王民眾",
        readDate: "2026-11-05",
        contentUnderstood: true,
        wordingUnderstood: true,
        signerName: "王民眾",
        method: "打字",
        signedAt: "2020-01-01",
      },
    },
    actor,
  );
  assert(past.ok, `民眾簽名更新應成功：${past.reason}`);
  assert(past.reviewCase.publicSignature.signedAt === today(), `signedAt 應被覆寫為當日 ${today()}，實為 ${past.reviewCase.publicSignature.signedAt}`);
  const noName = lib.updateReviewFormState(
    reviewCase,
    {
      publicSignature: {
        readerName: "王民眾",
        readDate: "",
        contentUnderstood: false,
        wordingUnderstood: false,
        signerName: "  ",
        method: "打字",
        signedAt: "",
      },
    },
    actor,
  );
  assert(noName.ok === false, "民眾簽名未填姓名應擋下");
  const closed = lib.updateReviewFormState(
    { ...reviewCase, status: "核准生效" },
    { formChecklist: [] },
    actor,
  );
  assert(closed.ok === false, "結案後審核表內容不可再改");
});

check("確認事項更新：去重／去空白 id、布林正規化、寫入 history", () => {
  const { reviewCase } = makeCase("修訂");
  const result = lib.updateReviewFormState(
    reviewCase,
    {
      formChecklist: [
        { id: "font", checked: true, notApplicable: false },
        { id: "font", checked: false, notApplicable: false },
        { id: "  ", checked: true, notApplicable: false },
        { id: "content", checked: true, notApplicable: true },
      ],
    },
    actor,
  );
  assert(result.ok, `確認事項更新應成功：${result.reason}`);
  assert(result.reviewCase.formChecklist.length === 2, `應去重／去空白後剩 2 項，實為 ${result.reviewCase.formChecklist.length} 項`);
  assert(result.reviewCase.formChecklist[0].id === "font", "第一項應為 font");
  assert(result.reviewCase.history.some((h) => h.action.includes("更新審核表確認事項")), "應寫入 history 記事");
});

/* ---------------- 7. 舊案相容 ---------------- */

check("舊案相容：無新欄位時 normalize 預設空值；新案預設亦為空；進度可算、決定流程不變", () => {
  const old = lib.normalizeReviewCase("rc-old", {
    kind: "修訂",
    status: "審核中",
    targetKind: "文件",
    targetId: "gd-old",
    targetCode: "OLD-001",
    targetName: "舊文件",
    approvalSteps: [{ phase: "專業審查", role: "審查員", decision: "待審核" }],
  });
  assert(Array.isArray(old.formChecklist) && old.formChecklist.length === 0, "舊案 formChecklist 應預設空陣列");
  assert(old.publicSignature === null, "舊案 publicSignature 應預設 null");
  const { reviewCase } = makeCase("修訂");
  assert(reviewCase.formChecklist.length === 0 && reviewCase.publicSignature === null, "新案預設亦應為空／null");
  const { progress } = progressOf(old, "照護標準", "專科");
  assert(typeof progress.overall === "number", "舊案進度應可算出");
  assert(old.approvalSteps.length === 1, "舊案關卡快照不應被改寫");
});

/* ---------------- 8. 表尾回歸（靜態） ---------------- */

function walkFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === "dist") continue;
      walkFiles(full, out);
    } else if (/\.(ts|tsx|js|mjs|md|json)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

check("表尾回歸：全站不得出現「護理標準組制定：200605…」行（註解提及名稱本身不算）", () => {
  const hits = [];
  for (const file of [...walkFiles(join(ROOT, "src")), ...walkFiles(join(ROOT, "tests"))]) {
    const text = readFileSync(file, "utf8");
    if (text.includes("護理標準組制定：") || text.includes("200605")) hits.push(file);
  }
  assert(hits.length === 0, `不應出現表尾行，命中：${hits.join("、")}`);
  const myReview = readFileSync(join(ROOT, "src/features/MyReviewPage.tsx"), "utf8");
  assert(!myReview.includes("護理標準組制定："), "待我審核頁不得出現表尾行");
});

/* ---------------- 9. 接線（靜態） ---------------- */

check("接線：待我審核頁含 wizard（進度條／關卡導覽／上一關／下一關／民眾簽名／簽核方式）", () => {
  const myReview = readFileSync(join(ROOT, "src/features/MyReviewPage.tsx"), "utf8");
  for (const needle of [
    "computeWizardProgress",
    // v1.89.56：待我審核頁改走案件快照解析（resolveCaseReviewFormTemplate），不再直接呼叫 resolveReviewFormTemplate。
    "resolveCaseReviewFormTemplate",
    "reviewAuthMode",
    "review-wizard",
    "整體進度",
    "上一關",
    "下一關",
    "民眾簽名",
    "打字簽名",
    "指定人員・登入後確認",
    "無法指定人員・簽名／打字",
    "送出日期即為簽屬日期",
    "不適用・不計入進度",
    "看審查表",
  ]) {
    assert(myReview.includes(needle), `待我審核頁應含「${needle}」`);
  }
  assert(!myReview.includes("護理標準組制定："), "待我審核頁不得出現表尾行");
  const wizardLib = readFileSync(join(ROOT, "src/lib/reviewFormWizard.ts"), "utf8");
  assert(wizardLib.includes("computeWizardProgress"), "wizard lib 應匯出進度計算");
  assert(wizardLib.includes("resolveWizardCheckItems"), "wizard lib 應匯出快照轉接（resolveWizardCheckItems）");
  assert(!wizardLib.includes("interface ReviewFormFieldSettings"), "wizard lib 不得自訂 ReviewFormFieldSettings（模型唯一來源 documents.ts）");
  assert(!wizardLib.includes("enabledFieldIds"), "wizard lib 不得殘留舊 enabledFieldIds 模型");
  assert(!wizardLib.includes("護理標準組制定"), "wizard lib 不得出現表尾行");
});

check("接線：wizard 讀案內 reviewFormFields 快照（三組開關）", () => {
  const myReview = readFileSync(join(ROOT, "src/features/MyReviewPage.tsx"), "utf8");
  assert(
    myReview.includes("resolveWizardCheckItems(template, formFields, subCategory)"),
    "確認項目應以案內快照轉接＋子類篩選（resolveWizardCheckItems，v1.89.47 只顯示適用項目）",
  );
  assert(myReview.includes("normalizeReviewFormFields(item.reviewFormFields)"), "應讀案內 reviewFormFields 快照（舊案補全部顯示）");
  assert(myReview.includes("formFields.showSubmitterAnswers"), "第 1 關作答內容應受 showSubmitterAnswers 控制");
  assert(myReview.includes("formFields.stepSignatures["), "各關簽章欄應受 stepSignatures 控制");
  assert(!myReview.includes("resolveReviewFormFields"), "待我審核頁不得再用舊 wizard resolveReviewFormFields");
});

/* ---------------- 10. 提出後自動展開 wizard（修復提出修訂不跳表） ---------------- */

check("提出後導向：文件／指標送出成功後呼叫 onGoToReview（新建案件 id）", () => {
  const docs = readFileSync(join(ROOT, "src/features/DocumentsPage.tsx"), "utf8");
  const overview = readFileSync(join(ROOT, "src/features/IndicatorOverviewPage.tsx"), "utf8");
  for (const [name, text] of [["文件管理頁", docs], ["指標總覽頁", overview]]) {
    assert(text.includes("onGoToReview?: (caseId?: string) => void"), `${name} 應宣告 onGoToReview(caseId?)`);
    assert(text.includes("onGoToReview?.(caseToSave.id)"), `${name} 送出成功後應以新建案件 id 呼叫 onGoToReview`);
  }
  // 送出成功才導向：失敗分支（setError 後 return）不得出現在導向呼叫之前。
  assert(docs.indexOf("onGoToReview?.(caseToSave.id)") > docs.indexOf("setReviewFormTarget(null)"), "文件頁應先關 modal 再導向");
  assert(overview.indexOf("onGoToReview?.(caseToSave.id)") > overview.indexOf("setReviewFormTarget(null)"), "指標頁應先關 modal 再導向");
});

check("提出後導向：App 把 goToReview 傳給文件／指標頁，待我審核頁接 initialOpenCaseId", () => {
  const app = readFileSync(join(ROOT, "src/app/App.tsx"), "utf8");
  assert(app.includes("onGoToReview={goToReview}"), "App 應把 goToReview 傳給提出端");
  assert(app.includes("initialOpenCaseId={reviewLaunch?.caseId}"), "App 應把新建案件 id 帶進待我審核頁");
  assert(app.includes("my-review-${reviewLaunch?.nonce ?? 0}-${reviewTab?.nonce ?? 0}"), "帶案號切頁應換 key 強制重新掛載（initial 才重新生效）");
  assert(app.includes("setReviewLaunch(null)"), "一般導覽切頁應清除 reviewLaunch，避免殘留上次案件");
});

check("自動展開：待我審核頁載入後展開指定案件 wizard（一次、置頂提示、找不到案有提示）", () => {
  const myReview = readFileSync(join(ROOT, "src/features/MyReviewPage.tsx"), "utf8");
  assert(myReview.includes("initialOpenCaseId?: string"), "待我審核頁應接受 initialOpenCaseId");
  assert(myReview.includes("launchConsumedRef"), "自動展開應只消費一次（使用者收合後不重複展開）");
  assert(myReview.includes("if (!hasLoaded || launchConsumedRef.current || !initialOpenCaseId) return;"), "應等案件載完才找案，避免載入前誤判找不到");
  assert(myReview.includes("expandWizard(target)"), "找到新建案件應展開其 wizard");
  assert(myReview.includes("setHighlightedCaseId(target.id)"), "新建案件應醒目提示");
  assert(myReview.includes("review-launch-notice"), "應顯示已展開／找不到案的提示");
  assert(myReview.includes("請重新整理頁面再試一次"), "找不到新建案件時應提示重新整理、不靜默失敗");
  assert(myReview.includes('data-case-id={item.id}'), "案件卡片應帶 data-case-id 供捲動定位");
  assert(myReview.includes("scrollIntoView"), "自動展開後應捲動到該案件");
  assert(myReview.includes("已為你展開剛提出的審查表案"), "展開成功應提示使用者依序填寫六關");
});

check("核准閘門未擅改：canDecideCaseStep／decideCaseStep 仍不檢查 wizard 進度（待使用者定案）", () => {
  const reviewCases = readFileSync(join(ROOT, "src/lib/reviewCases.ts"), "utf8");
  assert(!reviewCases.includes("computeWizardProgress"), "reviewCases 不得引用 computeWizardProgress（未改硬擋）");
  assert(!reviewCases.includes("publishable"), "reviewCases 不得引用 publishable（未改硬擋）");
});

check("submitDoc 已刪：修訂草稿改走清單「發起修訂」重提，不再重算修訂 diff", () => {
  const docs = readFileSync(join(ROOT, "src/features/DocumentsPage.tsx"), "utf8");
  assert(!docs.includes("const submitDoc"), "v1.89.62 起內頁審核流程區塊與 submitDoc 一併移除");
  assert(!docs.includes("僅重新送審"), "submitDoc 內 unreachable 的修訂 diff 死碼應已刪除");
  // 修訂草稿（被退回，revisionOfVersion 有值）重提：reviewGuard 放行，模型層亦接受。
  assert(docs.includes('if (kind === "修訂" && item.revisionOfVersion) return "";'), "修訂草稿應可由清單「發起修訂」重提");
  assert(docs.includes('label: "發起修訂"'), "清單操作選單應有「發起修訂」");
});

console.log(`\nPASS ${pass} checks`);
