/**
 * v1.89.74：民眾簽名「不適用卻還是必填紅框」修正。
 * 截圖案例：父項「內容正確、簡潔、流暢」（必要、已勾）下的子項目「民眾閱讀後
 * 對教材內容、字義能了解，並於下方民眾簽名欄簽名。」已標不適用，但掛在父項
 * 下的簽名欄 1 仍計分、仍在遺漏清單、仍紅框必填。
 * 規則：
 * - 父項子項目全部勾不適用時，該列簽名欄免填（不計分母、不算未完成、不進遺漏清單）。
 * - 取消不適用後簽名欄恢復必填。
 * - 既有規則不變：非必要父項勾不適用→整列含簽名欄算完成；必要父項勾不適用→
 *   父項與簽名欄皆不算完成；子項目未全勾不適用時簽名欄仍必填。
 * - 案級民眾簽名：所屬項目 public-validity 勾不適用時免填。
 *
 * 用法：node scripts/test-v1.89.74-signature-na-exemption.mjs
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
  "/tmp/signature-na-exemption-entry.ts",
  `export { proposalChecklistProgress, isRowSignatureNotApplicable, isPublicSignatureNotApplicable } from ${JSON.stringify(resolve(ROOT, "src/lib/reviewFormWizard.ts"))};\nexport { buildProposalMissingList } from ${JSON.stringify(resolve(ROOT, "src/lib/proposalSubmitCheck.ts"))};\n`,
);

buildSync({
  entryPoints: ["/tmp/signature-na-exemption-entry.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/signature-na-exemption-test.cjs",
  logLevel: "silent",
  loader: { ".css": "empty" },
  jsx: "automatic",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/signature-na-exemption-test.cjs")(
  "/tmp/signature-na-exemption-test.cjs",
);
const { proposalChecklistProgress, isRowSignatureNotApplicable, isPublicSignatureNotApplicable } = lib;
const { buildProposalMissingList } = lib;

// ---- 夾具 ----
// 截圖案例：content（必要）＋民眾子項目＋簽名欄 1。
const contentItem = {
  id: "content",
  group: "內容",
  kind: "specific",
  text: "內容正確、簡潔、流暢。",
  subItems: [
    {
      id: "content-sub-public",
      text: "民眾閱讀後對教材內容、字義能了解，並於下方民眾簽名欄簽名。",
    },
  ],
  signatureFields: [{ id: "content-sig-1", title: "簽名欄 1" }],
};
// 非必要父項＋簽名欄（既有規則 A 對照組）。
const outlineItem = {
  id: "outline",
  group: "大綱",
  kind: "specific",
  text: "大綱完整。",
  signatureFields: [{ id: "outline-sig-1", title: "簽名欄 1" }],
};
// 兩個子項目＋簽名欄（部分不適用對照組）。
const mixedItem = {
  id: "mixed",
  group: "編排",
  kind: "specific",
  text: "編排清楚。",
  subItems: [
    { id: "mixed-a", text: "子項 A。" },
    { id: "mixed-b", text: "子項 B。" },
  ],
  signatureFields: [{ id: "mixed-sig-1", title: "簽名欄 1" }],
};
// 案級民眾簽名所屬項目。
const publicValidityItem = {
  id: "public-validity",
  group: "衛教表面效度",
  kind: "specific",
  text: "民眾閱讀後對教材內容、字義能了解。",
};

const row = (id, state) => ({ id, checked: state === "checked", notApplicable: state === "na" });
const missingIds = (progress) => progress.missing.map((unit) => unit.id);

check("1. 截圖案例：民眾子項標不適用→簽名欄不計分母、不在遺漏清單、送出可通過", () => {
  const progress = proposalChecklistProgress({
    items: [contentItem],
    checklist: [row("content", "checked"), row("content-sub-public", "na")],
    formSignatures: [],
    publicSignatureNeeded: false,
  });
  assert(progress.total === 2, `總分母應為 2（父項＋子項），實際 ${progress.total}`);
  assert(progress.done === 2, `應全完成，實際 ${progress.done}/${progress.total}`);
  assert(progress.complete === true, "應判定完成");
  assert(!missingIds(progress).includes("content-sig-1"), "簽名欄不應在遺漏清單");
  assert(progress.missing.length === 0, `遺漏清單應為空，實際 ${JSON.stringify(progress.missing)}`);
});

check("2. 反向：取消不適用（子項未勾）→簽名欄恢復必填、未簽算未完成、送出被擋", () => {
  const progress = proposalChecklistProgress({
    items: [contentItem],
    checklist: [row("content", "checked"), row("content-sub-public", "unchecked")],
    formSignatures: [],
    publicSignatureNeeded: false,
  });
  assert(progress.total === 3, `總分母應為 3（含簽名欄），實際 ${progress.total}`);
  assert(progress.complete === false, "未簽應判定未完成");
  assert(missingIds(progress).includes("content-sig-1"), "簽名欄應在遺漏清單");
  assert(missingIds(progress).includes("content-sub-public"), "子項未勾亦應在遺漏清單");
});

check("3. 反向：子項已勾（非不適用）→簽名欄仍必填", () => {
  const progress = proposalChecklistProgress({
    items: [contentItem],
    checklist: [row("content", "checked"), row("content-sub-public", "checked")],
    formSignatures: [],
    publicSignatureNeeded: false,
  });
  assert(progress.total === 3, `總分母應為 3，實際 ${progress.total}`);
  assert(missingIds(progress).includes("content-sig-1"), "簽名欄應在遺漏清單");
});

check("4. 子項部分不適用（一個已勾、一個不適用）→簽名欄仍必填", () => {
  const progress = proposalChecklistProgress({
    items: [mixedItem],
    checklist: [row("mixed", "checked"), row("mixed-a", "checked"), row("mixed-b", "na")],
    formSignatures: [],
    publicSignatureNeeded: false,
  });
  assert(progress.total === 4, `總分母應為 4，實際 ${progress.total}`);
  assert(missingIds(progress).includes("mixed-sig-1"), "簽名欄應在遺漏清單");
});

check("5. 子項全部不適用但父項未勾→簽名欄免填，父項仍擋下送出", () => {
  const progress = proposalChecklistProgress({
    items: [mixedItem],
    checklist: [row("mixed", "unchecked"), row("mixed-a", "na"), row("mixed-b", "na")],
    formSignatures: [],
    publicSignatureNeeded: false,
  });
  assert(!missingIds(progress).includes("mixed-sig-1"), "簽名欄不應在遺漏清單");
  assert(missingIds(progress).includes("mixed"), "父項未勾仍應在遺漏清單");
  assert(progress.complete === false, "父項未勾應判定未完成");
});

check("6. 既有規則 A 不變：非必要父項勾不適用→整列含簽名欄算完成", () => {
  const progress = proposalChecklistProgress({
    items: [outlineItem],
    checklist: [row("outline", "na")],
    formSignatures: [],
    publicSignatureNeeded: false,
  });
  assert(progress.total === 2, `總分母應為 2，實際 ${progress.total}`);
  assert(progress.done === 2, `應算完成 2/2，實際 ${progress.done}/${progress.total}`);
  assert(progress.missing.length === 0, "遺漏清單應為空");
});

check("7. 既有規則不變：必要父項勾不適用→父項與簽名欄皆不算完成", () => {
  const progress = proposalChecklistProgress({
    items: [contentItem],
    checklist: [row("content", "na"), row("content-sub-public", "unchecked")],
    formSignatures: [],
    publicSignatureNeeded: false,
  });
  assert(progress.done === 0, `應 0 完成，實際 ${progress.done}`);
  assert(missingIds(progress).includes("content"), "父項應在遺漏清單");
  assert(missingIds(progress).includes("content-sig-1"), "簽名欄應在遺漏清單");
});

check("8. 既有規則不變：已簽名的簽名欄照常算完成", () => {
  const progress = proposalChecklistProgress({
    items: [contentItem],
    checklist: [row("content", "checked"), row("content-sub-public", "checked")],
    formSignatures: [
      { fieldId: "content-sig-1", signerName: "王小明", signedAt: "2026-12-10", imageDataUrl: "data:image/png;base64,xxx" },
    ],
    publicSignatureNeeded: false,
  });
  assert(progress.complete === true, "簽名完成應判定完成");
  assert(progress.missing.length === 0, "遺漏清單應為空");
});

check("9. 案級民眾簽名：public-validity 勾不適用→案級簽名免填、不進遺漏清單", () => {
  const progress = proposalChecklistProgress({
    items: [publicValidityItem],
    checklist: [row("public-validity", "na")],
    formSignatures: [],
    publicSignatureNeeded: true,
    publicSignature: null,
  });
  assert(progress.total === 1, `總分母應為 1（只剩父項本身），實際 ${progress.total}`);
  assert(!missingIds(progress).includes("public"), "案級民眾簽名不應在遺漏清單");
});

check("10. 案級民眾簽名：public-validity 未勾不適用→案級簽名仍必填", () => {
  const progress = proposalChecklistProgress({
    items: [publicValidityItem],
    checklist: [row("public-validity", "checked")],
    formSignatures: [],
    publicSignatureNeeded: true,
    publicSignature: null,
  });
  assert(progress.total === 2, `總分母應為 2，實際 ${progress.total}`);
  assert(missingIds(progress).includes("public"), "案級民眾簽名應在遺漏清單");
});

check("11. 非衛教（不需民眾簽名）→無案級單位，不受影響", () => {
  const progress = proposalChecklistProgress({
    items: [contentItem],
    checklist: [row("content", "checked"), row("content-sub-public", "na")],
    formSignatures: [],
    publicSignatureNeeded: false,
    publicSignature: null,
  });
  assert(progress.total === 2, `總分母應為 2，實際 ${progress.total}`);
  assert(progress.complete === true, "應判定完成");
});

check("12. 遺漏清單（v1.89.73）：子項不適用時 02 區無簽名欄、送出可通過；取消後有簽名欄、送出被擋", () => {
  const base = {
    kind: "制定",
    codeRequired: true,
    codeLabel: "文件編號",
    nameLabel: "文件名稱",
    createCode: "1-0001",
    createName: "測試文件",
    main: "",
    items: [contentItem],
    formSignatures: [],
    publicSignatureNeeded: false,
    publicSignature: null,
    experts: [],
    expertResults: [],
    filesCount: 1,
  };
  const naResult = buildProposalMissingList({
    ...base,
    checklist: [row("content", "checked"), row("content-sub-public", "na")],
  });
  assert(naResult.complete === true, "子項不適用時送出應可通過");
  assert(!naResult.items.some((entry) => entry.id === "02-content-sig-1"), "遺漏清單不應有簽名欄");
  const backResult = buildProposalMissingList({
    ...base,
    checklist: [row("content", "checked"), row("content-sub-public", "unchecked")],
  });
  assert(backResult.complete === false, "取消不適用後送出應被擋");
  const sigEntry = backResult.items.find((entry) => entry.id === "02-content-sig-1");
  assert(sigEntry, "遺漏清單應有簽名欄");
  assert(sigEntry.targetId === "proposal-check-content-sig-1", `定位 id 應為 proposal-check-content-sig-1，實際 ${sigEntry.targetId}`);
});

check("13. helper：isRowSignatureNotApplicable 各種組合", () => {
  assert(isRowSignatureNotApplicable([outlineItem], [row("outline", "na")], "outline") === true, "非必要父項不適用應為 true");
  assert(isRowSignatureNotApplicable([contentItem], [row("content", "checked"), row("content-sub-public", "na")], "content") === true, "子項全不適用應為 true");
  assert(isRowSignatureNotApplicable([contentItem], [row("content", "checked"), row("content-sub-public", "checked")], "content") === false, "子項已勾應為 false");
  assert(isRowSignatureNotApplicable([mixedItem], [row("mixed", "checked"), row("mixed-a", "checked"), row("mixed-b", "na")], "mixed") === false, "子項部分不適用應為 false");
  assert(isRowSignatureNotApplicable([outlineItem], [row("outline", "checked")], "outline") === false, "無子項、父項已勾應為 false");
  assert(isRowSignatureNotApplicable([contentItem], [row("content", "checked")], "missing-parent") === false, "父項不存在應為 false");
});

check("14. helper：isPublicSignatureNotApplicable", () => {
  assert(isPublicSignatureNotApplicable([row("public-validity", "na")]) === true, "public-validity 不適用應為 true");
  assert(isPublicSignatureNotApplicable([row("public-validity", "checked")]) === false, "public-validity 已勾應為 false");
  assert(isPublicSignatureNotApplicable([row("content", "na")]) === false, "其他項目不適用不應觸發");
});

console.log(`\n${pass} checks passed`);
// 來源檔檢查：UI 不適用狀態文字與灰階 class 存在。
const sectionSrc = readFileSync(resolve(ROOT, "src/features/ProposalReviewFormSection.tsx"), "utf8");
const wizardSrc = readFileSync(resolve(ROOT, "src/features/MyReviewPage.tsx"), "utf8");
const cssSrc = readFileSync(resolve(ROOT, "src/features/capa/capa.css"), "utf8");
check("15. 提案 Modal 簽名欄不適用時顯示「（不適用）」而非「尚未簽名」", () => {
  assert(sectionSrc.includes("（不適用）"), "應有（不適用）標示");
  assert(sectionSrc.includes("本欄不適用，不計入進度。"), "應有不適用說明文字");
});
check("16. wizard 簽名欄不適用顯示與提案 Modal 一致", () => {
  assert(wizardSrc.includes("本欄不適用，不計入進度。"), "wizard 應有相同不適用說明文字");
});
check("17. 灰階 class 存在", () => {
  assert(cssSrc.includes(".review-wizard-dim"), "capa.css 應有 .review-wizard-dim");
  assert(sectionSrc.includes("review-wizard-dim"), "提案 Modal 應套用灰階 class");
  assert(wizardSrc.includes("review-wizard-dim"), "wizard 應套用灰階 class");
});
