/**
 * QI v1.89.63 提案視窗當場填完整審核表＋專家數與路由（工人 A）：
 *
 * 1. 制定 2 位專家（Q2 B）：制定公版 10 關（v1.89.70）、已存 7 關公版讀取時升級、
 *    依案由裁切不再砍制定專家；submitCaseToLeader 制定亦要求 2 位。
 * 2. 提案 Modal 當場填審核表（Q1 A）：制定／修訂提案時確認事項狀態
 *    （formChecklist／formSignatures／publicSignature）一併寫入案件，
 *    wizard 進度照算、送組長閘門通過；送出後直接進審核中（不再暫存待完成內容）。
 * 3. 廢止（v1.89.67 Q6 B，推翻本檔原 Q4 B）：廢止也要填確認事項
 *    （提案 Modal 有 02 區、無專家區）；只憑廢止理由仍可送組長
 *    （isReviewFormReadyForLeader 廢止只看廢止理由），帶入已填確認
 *    事項時一併寫入案件。
 * 4. 審閱維持現況（Q5 B）：不帶確認事項時送組長閘門不通過，走 wizard 補填。
 * 5. 專家路由（Q3）：兩位皆院外＋代填通過 → 待審關直接落在督導；
 *    一位系統內＋一位院外代填 → 先走系統內專家審查再到督導；
 *    院外專家意見需修改 → 建案擋下。
 * 6. 送出後不自動跳 wizard：兩提案頁皆不再呼叫 onGoToReview 自動展開新案。
 * 7. 衛教教材：列級簽名欄（手寫圖＋簽名人）與案級民眾簽名皆計進度，
 *    缺一項即不通過。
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
function has(src, frag, msg) {
  assert(src.includes(frag), msg);
}
function lacks(src, frag, msg) {
  assert(!src.includes(frag), msg);
}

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
  "/tmp/proposal-review-form-test.ts",
  `export { V4_CREATE_TEMPLATE_STEPS, normalizePublicApprovalTemplates, resolveV4TemplateSteps, v4TemplateStepsForKind, emptyGuidelineDoc } from "${ROOT}/src/lib/documents";\n` +
    `export { buildReviewCaseForDoc, buildReviewCaseForIndicator, addCaseAttachment, submitCaseToLeader, currentCaseStepIndex, applyExpertProxyDecisions } from "${ROOT}/src/lib/reviewCases";\n` +
    `export { resolveEffectiveReviewCheckItems, resolveCaseReviewFormTemplate, resolveWizardCheckItems, isReviewFormReadyForLeader, computeWizardProgress, proposalChecklistProgress } from "${ROOT}/src/lib/reviewFormWizard";\n`,
);
await build({
  entryPoints: ["/tmp/proposal-review-form-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/proposal-review-form-test.cjs",
  logLevel: "silent",
  loader: { ".css": "empty" },
  jsx: "automatic",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/proposal-review-form-test.cjs")(
  "/tmp/proposal-review-form-test.cjs",
);

const docsPage = readFileSync(resolve(ROOT, "src/features/DocumentsPage.tsx"), "utf8");
const indicatorsPage = readFileSync(
  resolve(ROOT, "src/features/IndicatorOverviewPage.tsx"),
  "utf8",
);
const sectionSrc = readFileSync(
  resolve(ROOT, "src/features/ProposalReviewFormSection.tsx"),
  "utf8",
);
const expertFieldSrc = readFileSync(
  resolve(ROOT, "src/features/ExpertPickField.tsx"),
  "utf8",
);

const actor = { id: "9999", name: "提出人" };
const scope = { leaderIds: ["1001"], leaderNames: ["組長"], convenerIds: ["1002"] };
const TINY_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function makeDoc(overrides = {}) {
  return {
    ...lib.emptyGuidelineDoc(),
    id: "doc-1",
    code: "護理-腫瘤-3-0029",
    name: "非黑色素瘤皮膚癌照護標準",
    category: "照護標準",
    subCategory: "",
    status: "草稿",
    version: "v1.0",
    reviewGroupId: "g1",
    reviewWorkGroupId: "wg1",
    ...overrides,
  };
}
function defaultsFor(steps, expertPicks) {
  let order = 0;
  return steps.map((step) => {
    if (step.role === "專家") {
      const pick = expertPicks[order++];
      return pick.external
        ? { assigneeId: "", assigneeName: pick.name, assigneeExternal: true }
        : { assigneeId: pick.id, assigneeName: pick.name };
    }
    if (step.role === "督導") return { assigneeId: "3001", assigneeName: "督導" };
    return { assigneeId: "", assigneeName: "" };
  });
}
function fullChecklist(checkItems) {
  const rows = [];
  for (const item of checkItems) {
    rows.push({ id: item.id, checked: true, notApplicable: false });
    for (const sub of item.subItems ?? []) {
      rows.push({ id: sub.id, checked: true, notApplicable: false });
    }
  }
  return rows;
}
function attachFile(reviewCase) {
  const withFile = lib.addCaseAttachment(
    reviewCase,
    {
      fileName: "送審.pdf",
      fileUrl: "https://example.invalid/送審.pdf",
      stepIndex: -1,
      action: "提出",
    },
    actor,
  );
  assert(withFile.ok, `夾帶應成功：${withFile.reason}`);
  return withFile.reviewCase;
}
function submitReady(reviewCase, checkItems, category, subCategory = "") {
  const template = lib.resolveCaseReviewFormTemplate(checkItems, category);
  const fields = lib.resolveWizardCheckItems(template, undefined, subCategory);
  const readiness = lib.isReviewFormReadyForLeader(reviewCase, {
    template,
    fields,
    subCategory,
  });
  assert(readiness.ready, `應已完成：${readiness.reasons.join("；")}`);
  const submitted = lib.submitCaseToLeader(attachFile(reviewCase), {
    ...actor,
    isAdmin: false,
  }, readiness);
  assert(submitted.ok, `送出應成功：${submitted.reason}`);
  return submitted.reviewCase;
}

/* ---------------- 1. 制定 2 位專家（Q2 B） ---------------- */

check("制定公版 10 關、2 位專家；已存 7 關公版讀取時升級；裁切不再砍制定", () => {
  assert(
    lib.V4_CREATE_TEMPLATE_STEPS.length === 10,
    `制定公版應為 10 關，實為 ${lib.V4_CREATE_TEMPLATE_STEPS.length}`,
  );
  assert(
    lib.V4_CREATE_TEMPLATE_STEPS.filter((s) => s.role === "專家").length === 2,
    "制定公版應有 2 位專家",
  );
  // 已存舊 7 關制定公版（只有 1 位專家，v1.89.63 Q2 B 之前）。
  const stored7 = {
    create: ["專家", "督導", "組員審核", "組長", "品管組副召集人", "品管組召集人", "公告"].map((role, i) => ({
      phase: i < 3 ? "專業審查" : "行政審查",
      role,
      enabled: true,
    })),
    revise: null,
    abolish: null,
  };
  const normalized = lib.normalizePublicApprovalTemplates(stored7);
  assert(normalized.create.length === 10, `已存 7 關應升級為 10 關，實為 ${normalized.create.length}`);
  assert(
    normalized.create.filter((s) => s.role === "專家").length === 2,
    "升級後應有 2 位專家",
  );
  const cut = lib.v4TemplateStepsForKind(lib.V4_CREATE_TEMPLATE_STEPS, "制定");
  assert(cut.length === 10, "裁切不應再砍制定專家");
  const resolved = lib.resolveV4TemplateSteps({}, "照護標準", "", "制定", null);
  assert(
    resolved.filter((s) => s.role === "專家").length === 2,
    "解析制定應有 2 位專家",
  );
});

/* ---------------- 2. 提案當場填審核表（Q1 A，文件制定） ---------------- */

check("文件制定：提案帶入已填確認事項，wizard 進度 100%、送出後直接審核中", () => {
  const steps = lib.resolveV4TemplateSteps({}, "照護標準", "", "制定", null);
  const checkItems = lib.resolveEffectiveReviewCheckItems(null, "照護標準", "", "制定");
  const result = lib.buildReviewCaseForDoc(
    makeDoc(),
    "制定",
    {
      revisionContent: "",
      abolishReason: "",
      submitNote: "",
      impactScope: "",
      alternativeDoc: "",
      revisionDiff: [],
    },
    steps,
    scope,
    actor,
    [],
    {
      checkItems,
      formChecklist: fullChecklist(checkItems),
      stepAssigneeDefaults: defaultsFor(steps, [
        { id: "2001", name: "專家甲" },
        { id: "2002", name: "專家乙" },
      ]),
      flowVersion: "v4",
      expertProxyResults: [{ approved: true }, { approved: true }],
    },
  );
  assert(result.ok, `建案應成功：${result.reason}`);
  const reviewCase = result.reviewCase;
  assert(
    reviewCase.formChecklist.length === fullChecklist(checkItems).length,
    "提案填好的確認事項應寫入案件",
  );
  const template = lib.resolveCaseReviewFormTemplate(checkItems, "照護標準");
  const fields = lib.resolveWizardCheckItems(template, undefined, "");
  const progress = lib.computeWizardProgress({
    reviewCase,
    template,
    fields,
    checklist: reviewCase.formChecklist,
    subCategory: "",
  });
  const confirm = progress.steps.find((s) => s.id === "confirm");
  assert(confirm.pct === 100, `確認事項應為 100%，實為 ${confirm.pct}（${confirm.detail}）`);
  const submitted = submitReady(reviewCase, checkItems, "照護標準");
  assert(submitted.status === "審核中", `制定送出後應為審核中，實為 ${submitted.status}`);
});

/* ---------------- 3. 提案當場填審核表（Q1 A，指標修訂） ---------------- */

check("指標修訂：提案帶入已填確認事項，送出後直接審核中", () => {
  const steps = lib.resolveV4TemplateSteps({}, "護理指標", "", "修訂", null);
  const checkItems = lib.resolveEffectiveReviewCheckItems(null, "護理指標", "", "修訂");
  const result = lib.buildReviewCaseForIndicator(
    {
      id: "ind-1",
      code: "3-0001",
      name: "疼痛控制成效完整率",
      version: "v1.0",
      status: "啟用",
      groupId: "g1",
      reviewWorkGroupId: "wg1",
      subCategory: "",
    },
    "修訂",
    {
      revisionContent: "修訂閾值",
      abolishReason: "",
      submitNote: "",
      impactScope: "",
      alternativeDoc: "",
      revisionDiff: [],
    },
    steps,
    scope,
    actor,
    [],
    {
      checkItems,
      formChecklist: fullChecklist(checkItems),
      stepAssigneeDefaults: defaultsFor(steps, [
        { id: "2001", name: "專家甲" },
        { id: "2002", name: "專家乙" },
      ]),
      flowVersion: "v4",
      expertProxyResults: [{ approved: true }, { approved: true }],
    },
  );
  assert(result.ok, `建案應成功：${result.reason}`);
  const submitted = submitReady(result.reviewCase, checkItems, "護理指標");
  assert(submitted.status === "審核中", `修訂送出後應為審核中，實為 ${submitted.status}`);
});

/* ---------------- 4. 廢止（v1.89.67 Q6 B） ---------------- */

check("廢止：無確認事項、只憑廢止理由即可送組長（待組長分派）", () => {
  const steps = lib.resolveV4TemplateSteps({}, "照護標準", "", "廢止", null);
  const checkItems = lib.resolveEffectiveReviewCheckItems(null, "照護標準", "", "廢止");
  const result = lib.buildReviewCaseForDoc(
    makeDoc({ status: "正式" }),
    "廢止",
    {
      revisionContent: "",
      abolishReason: "不再適用",
      submitNote: "",
      impactScope: "",
      alternativeDoc: "",
      revisionDiff: [],
    },
    steps,
    scope,
    actor,
    [],
    { checkItems, flowVersion: "v4" },
  );
  assert(result.ok, `廢止建案應成功：${result.reason}`);
  assert(result.reviewCase.formChecklist.length === 0, "未帶入確認事項時廢止 formChecklist 為空");
  assert(
    result.reviewCase.approvalSteps.every((s) => s.role !== "專家"),
    "廢止不應有專家關",
  );
  const template = lib.resolveCaseReviewFormTemplate(checkItems, "照護標準");
  const fields = lib.resolveWizardCheckItems(template, undefined, "");
  const readiness = lib.isReviewFormReadyForLeader(result.reviewCase, {
    template,
    fields,
    subCategory: "",
  });
  assert(readiness.ready, `廢止應已完成：${readiness.reasons.join("；")}`);
  const submitted = lib.submitCaseToLeader(result.reviewCase, { ...actor, isAdmin: false }, readiness);
  assert(
    submitted.ok && submitted.reviewCase.status === "待組長分派",
    `廢止送出後應為待組長分派，實為 ${submitted.reviewCase?.status}／${submitted.reason}`,
  );
});

check("廢止（v1.89.67 Q6 B）：帶入已填確認事項時寫入案件，閘門仍通過", () => {
  const steps = lib.resolveV4TemplateSteps({}, "照護標準", "", "廢止", null);
  const checkItems = lib.resolveEffectiveReviewCheckItems(null, "照護標準", "", "廢止");
  const result = lib.buildReviewCaseForDoc(
    makeDoc({ status: "正式" }),
    "廢止",
    {
      revisionContent: "",
      abolishReason: "不再適用",
      submitNote: "",
      impactScope: "",
      alternativeDoc: "",
      revisionDiff: [],
    },
    steps,
    scope,
    actor,
    [],
    { checkItems, formChecklist: fullChecklist(checkItems), flowVersion: "v4" },
  );
  assert(result.ok, `廢止建案應成功：${result.reason}`);
  assert(
    result.reviewCase.formChecklist.length === fullChecklist(checkItems).length,
    "廢止提案填好的確認事項應寫入案件",
  );
  const template = lib.resolveCaseReviewFormTemplate(checkItems, "照護標準");
  const fields = lib.resolveWizardCheckItems(template, undefined, "");
  const readiness = lib.isReviewFormReadyForLeader(result.reviewCase, {
    template,
    fields,
    subCategory: "",
  });
  assert(readiness.ready, `廢止帶入確認事項後應已完成：${readiness.reasons.join("；")}`);
});

/* ---------------- 5. 審閱維持現況（Q5 B） ---------------- */

check("審閱：不帶確認事項時送組長閘門不通過（維持現況、走 wizard 補填）", () => {
  const steps = lib.resolveV4TemplateSteps({}, "照護標準", "", "審閱", null);
  const checkItems = lib.resolveEffectiveReviewCheckItems(null, "照護標準", "", "審閱");
  const result = lib.buildReviewCaseForDoc(
    makeDoc({ status: "正式" }),
    "審閱",
    {
      revisionContent: "",
      abolishReason: "",
      submitNote: "例行審閱",
      impactScope: "",
      alternativeDoc: "",
      revisionDiff: [],
    },
    steps,
    scope,
    actor,
    [],
    {
      checkItems,
      stepAssigneeDefaults: defaultsFor(steps, [
        { id: "2001", name: "專家甲" },
        { id: "2002", name: "專家乙" },
      ]),
      flowVersion: "v4",
      expertProxyResults: [{ approved: true }, { approved: true }],
    },
  );
  assert(result.ok, `審閱建案應成功：${result.reason}`);
  const template = lib.resolveCaseReviewFormTemplate(checkItems, "照護標準");
  const fields = lib.resolveWizardCheckItems(template, undefined, "");
  const readiness = lib.isReviewFormReadyForLeader(result.reviewCase, {
    template,
    fields,
    subCategory: "",
  });
  assert(!readiness.ready, "審閱未填確認事項時閘門應不通過");
});

/* ---------------- 6. 專家路由（Q3） ---------------- */

check("專家路由：兩位皆院外＋代填通過 → 待審關直接落在督導", () => {
  const steps = lib.resolveV4TemplateSteps({}, "照護標準", "", "制定", null);
  const checkItems = lib.resolveEffectiveReviewCheckItems(null, "照護標準", "", "制定");
  const result = lib.buildReviewCaseForDoc(
    makeDoc(),
    "制定",
    {
      revisionContent: "",
      abolishReason: "",
      submitNote: "",
      impactScope: "",
      alternativeDoc: "",
      revisionDiff: [],
    },
    steps,
    scope,
    actor,
    [],
    {
      checkItems,
      formChecklist: fullChecklist(checkItems),
      stepAssigneeDefaults: defaultsFor(steps, [
        { external: true, name: "院外甲" },
        { external: true, name: "院外乙" },
      ]),
      flowVersion: "v4",
      expertProxyResults: [
        { approved: true, note: "已審閱，通過" },
        { approved: true, note: "已審閱，通過" },
      ],
    },
  );
  assert(result.ok, `建案應成功：${result.reason}`);
  assert(
    result.reviewCase.approvalSteps
      .filter((s) => s.role === "專家")
      .every((s) => s.decision === "核准"),
    "兩位院外專家關建案即應為核准",
  );
  const submitted = submitReady(result.reviewCase, checkItems, "照護標準");
  const idx = lib.currentCaseStepIndex(submitted);
  assert(
    submitted.approvalSteps[idx].role === "督導",
    `待審關應為督導，實為 ${submitted.approvalSteps[idx].role}`,
  );
});

check("專家路由：一位系統內＋一位院外代填 → 先走系統內專家審查再到督導", () => {
  const steps = lib.resolveV4TemplateSteps({}, "照護標準", "", "制定", null);
  const checkItems = lib.resolveEffectiveReviewCheckItems(null, "照護標準", "", "制定");
  const result = lib.buildReviewCaseForDoc(
    makeDoc(),
    "制定",
    {
      revisionContent: "",
      abolishReason: "",
      submitNote: "",
      impactScope: "",
      alternativeDoc: "",
      revisionDiff: [],
    },
    steps,
    scope,
    actor,
    [],
    {
      checkItems,
      formChecklist: fullChecklist(checkItems),
      stepAssigneeDefaults: defaultsFor(steps, [
        { external: true, name: "院外甲" },
        { id: "2002", name: "專家乙" },
      ]),
      flowVersion: "v4",
      expertProxyResults: [{ approved: true, note: "已審閱，通過" }, { approved: true }],
    },
  );
  assert(result.ok, `建案應成功：${result.reason}`);
  const expertSteps = result.reviewCase.approvalSteps.filter((s) => s.role === "專家");
  assert(
    expertSteps[0].decision === "核准" && expertSteps[1].decision === "待審核",
    "院外關核准、系統內關待審核",
  );
  const submitted = submitReady(result.reviewCase, checkItems, "照護標準");
  const idx = lib.currentCaseStepIndex(submitted);
  assert(
    submitted.approvalSteps[idx].role === "專家" &&
      submitted.approvalSteps[idx].assigneeId === "2002",
    `待審關應為系統內專家乙，實為 ${submitted.approvalSteps[idx].role}／${submitted.approvalSteps[idx].assigneeName}`,
  );
});

check("專家路由：院外專家意見需修改 → 建案擋下", () => {
  const steps = lib.resolveV4TemplateSteps({}, "照護標準", "", "制定", null);
  const checkItems = lib.resolveEffectiveReviewCheckItems(null, "照護標準", "", "制定");
  const result = lib.buildReviewCaseForDoc(
    makeDoc(),
    "制定",
    {
      revisionContent: "",
      abolishReason: "",
      submitNote: "",
      impactScope: "",
      alternativeDoc: "",
      revisionDiff: [],
    },
    steps,
    scope,
    actor,
    [],
    {
      checkItems,
      formChecklist: fullChecklist(checkItems),
      stepAssigneeDefaults: defaultsFor(steps, [
        { external: true, name: "院外甲" },
        { id: "2002", name: "專家乙" },
      ]),
      flowVersion: "v4",
      expertProxyResults: [{ approved: false, note: "內容需修正" }, { approved: true }],
    },
  );
  assert(
    !result.ok && result.reason.includes("需修改"),
    `應擋下，實為 ok=${result.ok}／${result.reason}`,
  );
});

/* ---------------- 7. 衛教教材簽名欄計進度 ---------------- */

check("衛教教材：列級簽名欄＋民眾簽名缺一即不通過，齊全才通過", () => {
  const items = [
    {
      id: "public-validity",
      group: "衛教表面效度",
      kind: "common",
      text: "民眾閱讀後對教材內容、字義能了解，並於下方民眾簽名欄簽名。",
      canBeNotApplicable: false,
      signatureFields: [{ id: "sig-1", title: "民眾簽名 1", required: true }],
      subItems: [{ id: "sub-1", text: "字義能了解", canBeNotApplicable: true }],
    },
    {
      id: "content",
      group: "內容",
      kind: "common",
      text: "內容正確、簡潔、流暢。",
      canBeNotApplicable: false,
    },
  ];
  const base = {
    items,
    checklist: [
      { id: "public-validity", checked: true, notApplicable: false },
      { id: "sub-1", checked: true, notApplicable: false },
      { id: "content", checked: true, notApplicable: false },
    ],
    publicSignatureNeeded: true,
  };
  const unsigned = lib.proposalChecklistProgress({
    ...base,
    formSignatures: [],
    publicSignature: null,
  });
  assert(!unsigned.complete, "簽名欄與民眾簽名皆未簽時應不通過");
  const signedNoName = lib.proposalChecklistProgress({
    ...base,
    formSignatures: [
      { fieldId: "sig-1", signerName: "", signedAt: "2026-12-09", imageDataUrl: TINY_PNG },
    ],
    publicSignature: {
      readerName: "",
      readDate: "",
      contentUnderstood: true,
      wordingUnderstood: true,
      signerName: "民眾甲",
      method: "打字",
      signedAt: "2026-12-09",
    },
  });
  assert(!signedNoName.complete, "列級簽名無簽名人姓名時應不通過");
  const allSigned = lib.proposalChecklistProgress({
    ...base,
    formSignatures: [
      { fieldId: "sig-1", signerName: "民眾甲", signedAt: "2026-12-09", imageDataUrl: TINY_PNG },
    ],
    publicSignature: {
      readerName: "",
      readDate: "",
      contentUnderstood: true,
      wordingUnderstood: true,
      signerName: "民眾甲",
      method: "打字",
      signedAt: "2026-12-09",
    },
  });
  assert(allSigned.complete, "列級簽名＋民眾簽名齊全時應通過");

  // 同一組狀態寫入案件後，wizard 送組長閘門亦通過（衛教教材修訂）。
  const steps = lib.resolveV4TemplateSteps({}, "衛教教材", "", "修訂", null);
  const result = lib.buildReviewCaseForDoc(
    makeDoc({ status: "正式", category: "衛教教材", name: "心臟手術後自我照顧須知" }),
    "修訂",
    {
      revisionContent: "",
      abolishReason: "",
      submitNote: "",
      impactScope: "",
      alternativeDoc: "",
      revisionDiff: [],
    },
    steps,
    scope,
    actor,
    [],
    {
      checkItems: items,
      formChecklist: base.checklist,
      formSignatures: [
        {
          fieldId: "sig-1",
          signerName: "民眾甲",
          signedAt: "2026-12-09",
          imageDataUrl: TINY_PNG,
        },
      ],
      publicSignature: {
        readerName: "",
        readDate: "",
        contentUnderstood: true,
        wordingUnderstood: true,
        signerName: "民眾甲",
        method: "打字",
        signedAt: "2026-12-09",
      },
      stepAssigneeDefaults: defaultsFor(steps, [
        { id: "2001", name: "專家甲" },
        { id: "2002", name: "專家乙" },
      ]),
      flowVersion: "v4",
      expertProxyResults: [{ approved: true }, { approved: true }],
    },
  );
  assert(result.ok, `衛教建案應成功：${result.reason}`);
  const submitted = submitReady(result.reviewCase, items, "衛教教材");
  assert(submitted.status === "審核中", `衛教修訂送出後應為審核中，實為 ${submitted.status}`);
});

/* ---------------- 8. 提案 Modal 接線（靜態） ---------------- */

check("兩提案頁：確認事項區在制定／修訂／廢止顯示，審閱不顯示", () => {
  for (const [name, src] of [
    ["文件", docsPage],
    ["指標", indicatorsPage],
  ]) {
    has(
      src,
      `reviewFormTarget.kind === "制定" || reviewFormTarget.kind === "修訂" || reviewFormTarget.kind === "廢止") && (`,
      `${name}頁確認事項區應在制定／修訂／廢止顯示（v1.89.67 Q6 B）`,
    );
    has(src, "<ProposalReviewFormSection", `${name}頁應使用共用確認事項區元件`);
    has(src, "reviewFormProposalItems", `${name}頁應持有提案確認事項顯示項目`);
    has(src, "buildInitialProposalChecklist(", `${name}頁開 Modal 應初始化勾選狀態`);
  }
  has(sectionSrc, "收合確認事項", "確認事項區應可收合（Modal 很長時送出鈕找得到）");
  has(sectionSrc, "SignaturePad", "列級簽名欄應有手寫簽名板（沿用 v1.89.60 做法）");
  has(sectionSrc, "民眾簽名（衛教教材", "衛教教材應有案級民眾簽名區");
});

check("兩提案頁：送出後不自動跳 wizard，訊息改為已完成／待組長分派／審閱補填", () => {
  for (const [name, src] of [
    ["文件", docsPage],
    ["指標", indicatorsPage],
  ]) {
    lacks(src, "onGoToReview?.(caseToSave.id)", `${name}頁送出後不應再自動跳 wizard`);
    lacks(src, "已為你展開該案的審查表", `${name}頁不應再有展開 wizard 的提示`);
    has(src, "送出後不自動跳審核作業 wizard", `${name}頁應註明不自動跳 wizard`);
    has(src, "審核表已在提案時完成", `${name}頁送出訊息應說明審核表已完成`);
  }
});

check("兩提案頁：制定改 2 位專家、院外專家代填結果欄位齊全", () => {
  // v1.89.67：院外專家代填結果欄位在共用 ExpertPickField 元件內（兩頁共用），
  // 標題字串改由該元件持有；兩頁仍傳 expertProxyResults 進建案。
  has(expertFieldSrc, "院外專家審查結果（申請人代填）", "共用專家選擇器應有院外專家代填結果欄位");
  for (const [name, src] of [
    ["文件", docsPage],
    ["指標", indicatorsPage],
  ]) {
    lacks(src, "制定 1 位", `${name}頁不應再有制定 1 位專家文字`);
    lacks(src, "制定\" ? \" 1 位\"", `${name}頁不應再有制定 1 位條件文字`);
    lacks(src, 'kind !== "制定" && expertPickField', `${name}頁專家 2 欄位不應再只在非制定顯示`);
    has(src, "自選 2 位", `${name}頁專家說明應為自選 2 位`);
    has(src, "expertProxyResults", `${name}頁送出應傳院外專家代填結果`);
    has(src, "formChecklist: proposalNeedsForm", `${name}頁送出應傳提案填好的確認事項狀態`);
    has(src, "submitCaseToLeader(", `${name}頁送出應直接送出（不再暫存待完成內容）`);
  }
});

console.log(`\n${pass} passed`);
