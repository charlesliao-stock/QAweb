/**
 * v1.89.75：父項不適用連動＋民眾簽名全部簽完才送出。
 * 截圖案例：父項「圖／照片／影片／音樂來源已註明」已標不適用，
 * 下面兩格子項目「有繪圖／拍照／攝影／錄音者，須附著作權轉讓同意書。」
 * 與「拍照／攝影內有拍攝模特註1，須附肖像授權同意書」仍未勾選、各自還有
 * 「不適用」按鈕，沒有跟著變。
 * 規則：
 * - 父項勾不適用→全部子項自動 notApplicable=true、checked=false（不計進度、
 *   不進遺漏清單）；父項的簽名欄亦免填（v1.89.74 規則 A／B，不打架）。
 * - 父項取消不適用→子項恢復為未勾選、未不適用（不自動恢復成已勾選，
 *   也不保留舊的不適用狀態）；簽名欄恢復必填。
 * - 只切單一子項時不動父項與其他子項；必要父項不可勾不適用。
 * - 舊狀態（父項已不適用、子項仍未勾選／未不適用）計分亦視同不適用。
 * 第 1 點（民眾簽名全部簽完）：主閘門 proposalChecklistProgress 實測已要求
 * 全部單位（列級簽名欄缺一、只有姓名沒有手寫圖、案級簽名未完成皆擋下），
 * 以下為迴歸鎖定；另補模型層最小檢查 minimalFormReadiness（submitCaseToLeader
 * 未傳 readiness 時的最後防線）以往不看簽名的缺口。
 * 附件上傳：storage/unknown 對照為 bucket 尚未建立的明確訊息（純函式）。
 *
 * 用法：node scripts/test-v1.89.75-parent-na-cascade.mjs
 */
import { buildSync } from "esbuild";
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");

let pass = 0;
function check(name, fn) {
  try {
    fn();
    pass += 1;
    console.log(`ok - ${name}`);
  } catch (cause) {
    console.log(`FAIL - ${name}: ${cause instanceof Error ? cause.message : cause}`);
    process.exitCode = 1;
  }
}
function assert(condition, message) {
  if (!condition) throw new Error(message);
}
function eq(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

writeFileSync(
  "/tmp/parent-na-cascade-entry.ts",
  `export { proposalChecklistProgress, toggleChecklistNotApplicable, isRowSignatureNotApplicable } from ${JSON.stringify(resolve(ROOT, "src/lib/reviewFormWizard.ts"))};\nexport { buildProposalMissingList } from ${JSON.stringify(resolve(ROOT, "src/lib/proposalSubmitCheck.ts"))};\nexport { reviewAttachmentUploadErrorMessage } from ${JSON.stringify(resolve(ROOT, "src/lib/reviewAttachments.ts"))};\nexport { submitCaseToLeader } from ${JSON.stringify(resolve(ROOT, "src/lib/reviewCases.ts"))};\n`,
);

buildSync({
  entryPoints: ["/tmp/parent-na-cascade-entry.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/parent-na-cascade-test.cjs",
  logLevel: "silent",
  loader: { ".css": "empty" },
  jsx: "automatic",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/parent-na-cascade-test.cjs")(
  "/tmp/parent-na-cascade-test.cjs",
);
const {
  proposalChecklistProgress,
  toggleChecklistNotApplicable,
  isRowSignatureNotApplicable,
} = lib;
const { buildProposalMissingList } = lib;
const { reviewAttachmentUploadErrorMessage } = lib;
const { submitCaseToLeader } = lib;

// ---- 夾具 ----
// 截圖案例：media-source 父項＋兩個子項＋簽名欄 1、2；另 public-validity＋案級簽名。
const mediaItem = {
  id: "media-source",
  group: "圖／照片／影片／音樂來源",
  kind: "common",
  text: "圖／照片／影片／音樂來源已註明。",
  subItems: [
    { id: "media-copyright", text: "有繪圖／拍照／攝影／錄音者，須附著作權轉讓同意書。" },
    { id: "media-portrait", text: "拍照／攝影內有拍攝模特註1，須附肖像授權同意書" },
  ],
  signatureFields: [
    { id: "media-sig-1", title: "簽名欄 1" },
    { id: "media-sig-2", title: "簽名欄 2" },
  ],
};
const publicItem = {
  id: "public-validity",
  group: "衛教表面效度",
  kind: "common",
  text: "民眾閱讀後對教材內容、字義能了解，並於下方民眾簽名欄簽名。",
};
const contentItem = {
  id: "content",
  group: "內容",
  kind: "specific",
  text: "內容正確、簡潔、流暢。",
};
const items = [mediaItem, publicItem, contentItem];
const freshChecklist = () => [
  { id: "media-source", checked: false, notApplicable: false },
  { id: "media-copyright", checked: false, notApplicable: false },
  { id: "media-portrait", checked: false, notApplicable: false },
  { id: "public-validity", checked: false, notApplicable: false },
  { id: "content", checked: false, notApplicable: false },
];
const allChecked = () => [
  { id: "media-source", checked: true, notApplicable: false },
  { id: "media-copyright", checked: true, notApplicable: false },
  { id: "media-portrait", checked: true, notApplicable: false },
  { id: "public-validity", checked: true, notApplicable: false },
  { id: "content", checked: true, notApplicable: false },
];
const sigBoth = [
  { fieldId: "media-sig-1", signerName: "王小明", signedAt: "2026-12-10", imageDataUrl: "data:image/png;base64,AAA" },
  { fieldId: "media-sig-2", signerName: "陳大華", signedAt: "2026-12-10", imageDataUrl: "data:image/png;base64,AAA" },
];
const pubDone = {
  readerName: "王小明",
  readDate: "2026-12-10",
  contentUnderstood: true,
  wordingUnderstood: true,
  signerName: "王小明",
  method: "打字",
  signedAt: "2026-12-10",
};
const progress = (checklist, sigs, pub) =>
  proposalChecklistProgress({
    items,
    checklist,
    formSignatures: sigs,
    publicSignatureNeeded: true,
    publicSignature: pub,
  });

// ---- 第 2 點：父項不適用連動 ----
check("1. 父項勾不適用→全部子項自動不適用、未勾選", () => {
  const next = toggleChecklistNotApplicable(items, freshChecklist(), "media-source");
  const byId = new Map(next.map((row) => [row.id, row]));
  assert(byId.get("media-source")?.notApplicable === true, "父項應不適用");
  assert(byId.get("media-copyright")?.notApplicable === true, "子項 1 應跟著不適用");
  assert(byId.get("media-portrait")?.notApplicable === true, "子項 2 應跟著不適用");
  assert(byId.get("media-copyright")?.checked === false, "子項 1 應未勾選");
  assert(byId.get("public-validity")?.notApplicable === false, "無關項目不應被動到");
  assert(byId.get("content")?.notApplicable === false, "無關父項不應被動到");
});

check("2. 父項取消不適用→子項恢復未勾選、未不適用（不恢復已勾選）", () => {
  const na = toggleChecklistNotApplicable(items, freshChecklist(), "media-source");
  const back = toggleChecklistNotApplicable(items, na, "media-source");
  const byId = new Map(back.map((row) => [row.id, row]));
  assert(byId.get("media-source")?.notApplicable === false, "父項應取消不適用");
  assert(byId.get("media-copyright")?.notApplicable === false, "子項 1 應取消不適用");
  assert(byId.get("media-portrait")?.notApplicable === false, "子項 2 應取消不適用");
  assert(byId.get("media-copyright")?.checked === false, "子項 1 不應自動恢復已勾選");
  assert(byId.get("media-portrait")?.checked === false, "子項 2 不應自動恢復已勾選");
});

check("3. 只切單一子項時不動父項與另一子項", () => {
  const next = toggleChecklistNotApplicable(items, freshChecklist(), "media-copyright");
  const byId = new Map(next.map((row) => [row.id, row]));
  assert(byId.get("media-copyright")?.notApplicable === true, "該子項應不適用");
  assert(byId.get("media-source")?.notApplicable === false, "父項不應被動到");
  assert(byId.get("media-portrait")?.notApplicable === false, "另一子項不應被動到");
});

check("4. 必要父項（content）不可勾不適用", () => {
  const before = freshChecklist();
  const next = toggleChecklistNotApplicable(items, before, "content");
  assert(eq(next, before), "必要父項切換應原樣回傳");
});

check("5. 父項不適用後計分完成、遺漏清單無子項、簽名欄免填", () => {
  const na = toggleChecklistNotApplicable(items, allChecked(), "media-source");
  const result = progress(na, [], pubDone);
  assert(result.complete === true, `應完成，實際 ${result.done}/${result.total}，遺漏 ${JSON.stringify(result.missing.map((m) => m.id))}`);
  assert(result.missing.length === 0, "遺漏清單應為空");
  assert(
    isRowSignatureNotApplicable(items, na, "media-source") === true,
    "父項不適用時簽名欄應免填",
  );
});

check("6. 舊狀態（父項已不適用、子項尚未跟著改）計分亦視同不適用", () => {
  const stale = [
    { id: "media-source", checked: false, notApplicable: true },
    { id: "media-copyright", checked: false, notApplicable: false },
    { id: "media-portrait", checked: false, notApplicable: false },
    { id: "public-validity", checked: true, notApplicable: false },
    { id: "content", checked: true, notApplicable: false },
  ];
  const result = progress(stale, [], pubDone);
  assert(result.complete === true, `舊狀態應完成，實際 ${result.done}/${result.total}，遺漏 ${JSON.stringify(result.missing.map((m) => m.id))}`);
});

check("7. 取消不適用後簽名欄恢復必填、送出被擋進遺漏清單", () => {
  const na = toggleChecklistNotApplicable(items, allChecked(), "media-source");
  const back = toggleChecklistNotApplicable(items, na, "media-source");
  assert(
    isRowSignatureNotApplicable(items, back, "media-source") === false,
    "取消後簽名欄應恢復必填",
  );
  const result = progress(back, [], pubDone);
  assert(result.complete === false, "取消後簽名欄未簽應未完成");
  const missingIds = result.missing.map((m) => m.id);
  assert(missingIds.includes("media-sig-1"), "遺漏清單應含簽名欄 1");
  assert(missingIds.includes("media-sig-2"), "遺漏清單應含簽名欄 2");
  const list = buildProposalMissingList({
    kind: "制定",
    codeRequired: true,
    codeLabel: "文件編號",
    nameLabel: "文件名稱",
    createCode: "9B-001",
    createName: "測試教材",
    main: "",
    items,
    checklist: back,
    formSignatures: [],
    publicSignatureNeeded: true,
    publicSignature: pubDone,
    experts: [
      { source: "internal", staffId: "001", role: "專家", expert: { name: "" } },
      { source: "internal", staffId: "002", role: "專家", expert: { name: "" } },
    ],
    expertResults: [{ result: "通過", note: "" }, { result: "通過", note: "" }],
    filesCount: 1,
  });
  assert(list.complete === false, "送出遺漏清單應擋下");
  assert(
    list.items.some((entry) => entry.id === "02-media-sig-1"),
    "02 區遺漏清單應列出簽名欄 1",
  );
});

// ---- 第 1 點：民眾簽名全部簽完才送出（迴歸鎖定） ----
check("8. 兩個列級簽名欄只簽一個→擋下，遺漏列出未簽那欄", () => {
  const result = progress(allChecked(), [sigBoth[0]], pubDone);
  assert(result.complete === false, "只簽一個簽名欄應未完成");
  assert(
    eq(result.missing.map((m) => m.id), ["media-sig-2"]),
    `遺漏應只有 media-sig-2，實際 ${JSON.stringify(result.missing.map((m) => m.id))}`,
  );
});

check("9. 簽名欄只有姓名、沒有手寫圖→擋下", () => {
  const nameOnly = [
    { fieldId: "media-sig-1", signerName: "王小明", signedAt: "2026-12-10", imageDataUrl: "" },
    sigBoth[1],
  ];
  const result = progress(allChecked(), nameOnly, pubDone);
  assert(result.complete === false, "無手寫圖應未完成");
  assert(result.missing.some((m) => m.id === "media-sig-1"), "遺漏應含 media-sig-1");
});

check("10. 列級簽名全簽、案級民眾簽名未完成→擋下，遺漏列出案級簽名", () => {
  const pubHalf = { ...pubDone, contentUnderstood: false, wordingUnderstood: false };
  const result = progress(allChecked(), sigBoth, pubHalf);
  assert(result.complete === false, "案級簽名未完成應擋下");
  assert(result.missing.some((m) => m.id === "public"), "遺漏應含案級民眾簽名 public");
});

check("11. 列級簽名全簽＋案級簽名完成→放行", () => {
  const result = progress(allChecked(), sigBoth, pubDone);
  assert(result.complete === true, `應完成，實際 ${result.done}/${result.total}`);
  assert(result.missing.length === 0, "遺漏清單應為空");
});

// ---- 附件上傳錯誤訊息 ----
check("12. v1.89.76 起不再走 Firebase Storage：舊 storage/unknown 不再指 bucket", () => {
  const msg = reviewAttachmentUploadErrorMessage({ code: "storage/unknown" });
  assert(!msg.includes("bucket 尚未建立"), "不應再指 bucket 尚未建立");
  assert(!msg.includes("Firebase Console"), "不應再指 Firebase Console");
  assert(msg.includes("Google Drive"), "應指明改走 Google Drive 附件服務");
});

check("13. storage/unauthorized 亦不再指 Storage 規則", () => {
  const msg = reviewAttachmentUploadErrorMessage({ code: "storage/unauthorized" });
  assert(!msg.includes("Storage 規則"), "不應再指 Storage 規則");
  assert(msg.includes("Google Drive"), "應指明改走 Google Drive 附件服務");
});

check("14. 其他錯誤保留原訊息", () => {
  const msg = reviewAttachmentUploadErrorMessage(new Error("網路中斷"));
  assert(msg === "網路中斷", "其他錯誤應保留原訊息");
});

// ---- 第 1 點：模型層最小檢查（submitCaseToLeader 未傳 readiness 時） ----
const actor = { id: "9999", name: "提出人" };
function makeV2Case(overrides = {}) {
  return {
    id: "case-1",
    flowVersion: "v2",
    kind: "制定",
    status: "待完成內容",
    submittedBy: "9999",
    targetCode: "9B-001",
    targetName: "測試教材",
    impactScope: "全院",
    revisionContent: "",
    abolishReason: "",
    checkItems: [mediaItem, publicItem],
    formChecklist: [
      { id: "media-source", checked: true, notApplicable: false },
      { id: "media-copyright", checked: true, notApplicable: false },
      { id: "media-portrait", checked: true, notApplicable: false },
      { id: "public-validity", checked: true, notApplicable: false },
    ],
    formSignatures: [],
    publicSignature: null,
    approvalSteps: [],
    attachments: [],
    history: [],
    ...overrides,
  };
}

check("15. 最小檢查：簽名欄未簽、案級簽名未填時，不傳 readiness 也應擋下送組長", () => {
  const result = submitCaseToLeader(makeV2Case(), actor);
  assert(result.ok === false, "簽名未完成應擋下");
  assert(result.reason.includes("民眾簽名"), `原因應提到民眾簽名，實際：${result.reason}`);
});

check("16. 最小檢查：列級＋案級簽名全部完成時放行", () => {
  const result = submitCaseToLeader(
    makeV2Case({ formSignatures: sigBoth, publicSignature: pubDone }),
    actor,
  );
  assert(result.ok === true, `應放行，實際：${result.reason}`);
  assert(result.reviewCase.status === "待組長分派", "應轉待組長分派");
});

check("17. 最小檢查：public-validity 標不適用時案級簽名免填", () => {
  const next = makeV2Case({ formSignatures: sigBoth, publicSignature: null });
  next.formChecklist = next.formChecklist.map((row) =>
    row.id === "public-validity" ? { ...row, checked: false, notApplicable: true } : row,
  );
  const result = submitCaseToLeader(next, actor);
  assert(result.ok === true, `不適用時應放行，實際：${result.reason}`);
});

console.log(`\n${pass} checks passed`);
