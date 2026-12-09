/**
 * v1.89.73：提案視窗送出時自動指出錯誤／遺漏位置（Q1 C＋Q2 A＋Q3）。
 * 送出鈕可點、點後在 Modal 內列出 01／02／03／04 全部遺漏（點按跳轉＋紅框標示）、
 * 沒填完擋下不給送。只驗提案視窗（制定／修訂；廢止順帶同一元件）。
 *
 * 用法：node scripts/test-v1.89.73-proposal-submit-errors.mjs
 */
import { buildSync } from "esbuild";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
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
function has(src, needle, message) {
  assert(src.includes(needle), message);
}
function lacks(src, needle, message) {
  assert(!src.includes(needle), message);
}

import { writeFileSync } from "node:fs";

// esbuild 單一入口需 re-export 兩個模組（多入口要用 outdir，改走單一入口檔）。
writeFileSync(
  "/tmp/proposal-submit-errors-entry.ts",
  `export { proposalChecklistProgress } from ${JSON.stringify(resolve(ROOT, "src/lib/reviewFormWizard.ts"))};\nexport { buildProposalMissingList } from ${JSON.stringify(resolve(ROOT, "src/lib/proposalSubmitCheck.ts"))};\n`,
);

buildSync({
  entryPoints: ["/tmp/proposal-submit-errors-entry.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/proposal-submit-errors-test.cjs",
  logLevel: "silent",
  loader: { ".css": "empty" },
  jsx: "automatic",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/proposal-submit-errors-test.cjs")(
  "/tmp/proposal-submit-errors-test.cjs",
);

const documentsPageSrc = readFileSync(resolve(ROOT, "src/features/DocumentsPage.tsx"), "utf8");
const indicatorsPageSrc = readFileSync(
  resolve(ROOT, "src/features/IndicatorOverviewPage.tsx"),
  "utf8",
);
const sectionSrc = readFileSync(resolve(ROOT, "src/features/ProposalReviewFormSection.tsx"), "utf8");
const cssSrc = readFileSync(resolve(ROOT, "src/styles/review.css"), "utf8");
const versionTs = readFileSync(resolve(ROOT, "src/version.ts"), "utf8");
const packageJson = readFileSync(resolve(ROOT, "package.json"), "utf8");

/** 02 區題庫：content（必要，不適用不算完成）、outline（可不適用、含子項＋簽名欄）、font。 */
const items = [
  {
    id: "content",
    group: "內容",
    kind: "common",
    text: "內容正確、簡潔、流暢",
    canBeNotApplicable: false,
    subItems: [{ id: "content-sub1", text: "內容子項目一", canBeNotApplicable: true }],
  },
  {
    id: "outline",
    group: "大綱",
    kind: "specific",
    text: "大綱完整",
    canBeNotApplicable: true,
    signatureFields: [{ id: "sig-1", title: "簽名欄一", required: true }],
  },
  { id: "font", group: "內容", kind: "common", text: "字型一致", canBeNotApplicable: true },
];

function baseInput(overrides = {}) {
  return {
    kind: "修訂",
    codeRequired: false,
    codeLabel: "指標編號",
    nameLabel: "指標名稱",
    createCode: "",
    createName: "測試指標",
    main: "修訂說明",
    items,
    checklist: [
      { id: "content", checked: true, notApplicable: false },
      { id: "content-sub1", checked: true, notApplicable: false },
      { id: "outline", checked: true, notApplicable: false },
      { id: "font", checked: true, notApplicable: false },
    ],
    formSignatures: [
      { fieldId: "sig-1", signerName: "王小民", signedAt: "2026-12-10", imageDataUrl: "data:image/png;base64,xxx" },
    ],
    publicSignatureNeeded: false,
    publicSignature: {
      contentUnderstood: true,
      wordingUnderstood: true,
      signerName: "陳小華",
      signedAt: "2026-12-10",
    },
    experts: [
      { source: "internal", staffId: "111", role: "此領域照護護理師", expert: { name: "", qualification: "", affiliation: "" } },
      { source: "internal", staffId: "222", role: "主治醫師", expert: { name: "", qualification: "", affiliation: "" } },
    ],
    expertResults: [
      { result: "通過", note: "" },
      { result: "通過", note: "" },
    ],
    filesCount: 1,
    candidatesByPick: [[{ staffId: "111" }], [{ staffId: "222" }]],
    ...overrides,
  };
}

/* ---------------- 1. 02 未完成逐項列出（群組＋文字＋定位目標） ---------------- */

check("02 未完成逐項列出：群組＋項目文字＋定位目標 id（子項、簽名欄亦列）", () => {
  const result = lib.buildProposalMissingList(
    baseInput({
      checklist: [
        { id: "content", checked: true, notApplicable: false },
        { id: "content-sub1", checked: false, notApplicable: false },
        { id: "outline", checked: false, notApplicable: false },
        { id: "font", checked: true, notApplicable: false },
      ],
      formSignatures: [],
    }),
  );
  assert(!result.complete, "應為未完成");
  const byId = Object.fromEntries(result.items.map((entry) => [entry.id, entry]));
  assert(byId["02-outline"], "應列出大綱項目 outline");
  assert(byId["02-outline"].text.includes("大綱") && byId["02-outline"].text.includes("大綱完整"), "outline 應含群組與項目文字");
  assert(byId["02-outline"].targetId === "proposal-check-outline", "outline 定位目標應為 proposal-check-outline");
  assert(byId["02-content-sub1"], "應列出未勾的子項目 content-sub1");
  assert(byId["02-sig-1"], "應列出未簽的簽名欄 sig-1");
  assert(byId["02-sig-1"].text.includes("簽名欄一") && byId["02-sig-1"].text.includes("尚未簽名"), "簽名欄應寫明哪個欄位尚未簽名");
  assert(result.items.every((entry) => entry.section === "02"), "此例應只有 02 區遺漏");
});

check("02 必要項目 content／public-validity 勾不適用不算完成", () => {
  const result = lib.buildProposalMissingList(
    baseInput({
      checklist: [
        { id: "content", checked: false, notApplicable: true },
        { id: "content-sub1", checked: true, notApplicable: false },
        { id: "outline", checked: true, notApplicable: false },
        { id: "font", checked: true, notApplicable: false },
      ],
    }),
  );
  assert(!result.complete, "content 勾不適用仍應為未完成");
  assert(result.items.some((entry) => entry.id === "02-content"), "應列出 content 未完成");
});

check("02 民眾簽名缺哪一格：未勾的理解項、空的簽名姓名與日期都要列", () => {
  const result = lib.buildProposalMissingList(
    baseInput({
      publicSignatureNeeded: true,
      publicSignature: { contentUnderstood: true, wordingUnderstood: false, signerName: "", signedAt: "" },
    }),
  );
  assert(!result.complete, "民眾簽名未完成應擋下");
  const publicEntry = result.items.find((entry) => entry.id === "02-public");
  assert(publicEntry, "應列出民眾簽名未完成");
  assert(publicEntry.text.includes("字義"), "應指出未勾「字義」理解");
  assert(publicEntry.text.includes("簽名姓名"), "應指出簽名姓名未填");
  assert(publicEntry.text.includes("簽屬日"), "應指出簽屬日未填");
  assert(publicEntry.targetId === "proposal-check-public", "民眾簽名定位目標應為 proposal-check-public");
});

check("proposalChecklistProgress 回傳未完成單位清單（id＋文字＋群組＋kind）", () => {
  const progress = lib.proposalChecklistProgress({
    items,
    checklist: [
      { id: "content", checked: true, notApplicable: false },
      { id: "content-sub1", checked: false, notApplicable: false },
      { id: "outline", checked: false, notApplicable: false },
      { id: "font", checked: true, notApplicable: false },
    ],
    formSignatures: [],
    publicSignatureNeeded: false,
    publicSignature: { contentUnderstood: true, wordingUnderstood: true, signerName: "陳小華", signedAt: "2026-12-10" },
  });
  assert(!progress.complete, "應為未完成");
  assert(Array.isArray(progress.missing) && progress.missing.length === 3, `missing 應有 3 筆（outline、content-sub1、sig-1），實際 ${progress.missing.length}`);
  const outline = progress.missing.find((entry) => entry.id === "outline");
  assert(outline && outline.group === "大綱" && outline.text === "大綱完整" && outline.kind === "check", "outline 應帶群組與文字");
  const sig = progress.missing.find((entry) => entry.id === "sig-1");
  assert(sig && sig.kind === "signature", "簽名欄應為 kind signature");
});

/* ---------------- 2. 01 基本資料 ---------------- */

check("01 文件制定：編號／名稱空都列（定位目標 proposal-01-code／proposal-01-name）", () => {
  const result = lib.buildProposalMissingList(
    baseInput({ kind: "制定", codeRequired: true, codeLabel: "文件編號", nameLabel: "文件名稱", createCode: "", createName: "" }),
  );
  assert(!result.complete, "應為未完成");
  const code = result.items.find((entry) => entry.id === "01-code");
  const name = result.items.find((entry) => entry.id === "01-name");
  assert(code && code.targetId === "proposal-01-code" && code.text.includes("文件編號"), "應列出文件編號未填");
  assert(name && name.targetId === "proposal-01-name" && name.text.includes("文件名稱"), "應列出文件名稱未填");
});

check("01 指標制定：編號由系統帶出、不列編號，只列名稱", () => {
  const result = lib.buildProposalMissingList(
    baseInput({ kind: "制定", codeRequired: false, createName: "" }),
  );
  assert(!result.items.some((entry) => entry.id === "01-code"), "指標制定不應列編號");
  assert(result.items.some((entry) => entry.id === "01-name"), "指標制定應列名稱未填");
});

check("01 廢止：主文（廢止理由）空才列，編號／名稱不列", () => {
  const result = lib.buildProposalMissingList(
    baseInput({ kind: "廢止", main: "", experts: [], expertResults: [], filesCount: 0 }),
  );
  assert(result.items.some((entry) => entry.id === "01-main" && entry.targetId === "proposal-01-main"), "廢止應列主文未填");
  assert(!result.items.some((entry) => entry.id === "01-code" || entry.id === "01-name"), "廢止不應列編號／名稱");
});

/* ---------------- 3. 03 專家 ---------------- */

check("03 專家缺角色／缺人／院外缺姓名都列（角色未選時先列角色，人選等選了角色再列）", () => {
  const result = lib.buildProposalMissingList(
    baseInput({
      experts: [
        { source: "internal", staffId: "", role: "此領域照護護理師", expert: { name: "", qualification: "", affiliation: "" } },
        { source: "external", staffId: "", role: "主治醫師", expert: { name: "", qualification: "", affiliation: "" } },
      ],
    }),
  );
  const byId = Object.fromEntries(result.items.map((entry) => [entry.id, entry]));
  assert(byId["03-expert-1-person"], "專家 1 角色已選、缺人應列出");
  assert(byId["03-expert-2-person"], "專家 2 院外缺姓名應列出");
  assert(byId["03-expert-1-person"].targetId === "proposal-expert-1", "專家 1 定位目標應為 proposal-expert-1");
  const roleOnly = lib.buildProposalMissingList(
    baseInput({
      experts: [
        { source: "internal", staffId: "", role: "", expert: { name: "", qualification: "", affiliation: "" } },
        { source: "internal", staffId: "222", role: "主治醫師", expert: { name: "", qualification: "", affiliation: "" } },
      ],
    }),
  );
  assert(roleOnly.items.some((entry) => entry.id === "03-expert-1-role"), "專家 1 缺角色應列出");
  assert(!roleOnly.items.some((entry) => entry.id === "03-expert-1-person"), "角色未選時不列缺人（人選要選了角色才能選）");
});

check("03 專家 2 與專家 1 同一人應列重複、院外結果需修改應列", () => {
  const duplicate = lib.buildProposalMissingList(
    baseInput({
      experts: [
        { source: "internal", staffId: "111", role: "此領域照護護理師", expert: { name: "", qualification: "", affiliation: "" } },
        { source: "internal", staffId: "111", role: "主治醫師", expert: { name: "", qualification: "", affiliation: "" } },
      ],
    }),
  );
  assert(duplicate.items.some((entry) => entry.id === "03-expert-2-duplicate"), "專家 2 與專家 1 同一人應列重複");
  const blocked = lib.buildProposalMissingList(
    baseInput({
      experts: [
        { source: "internal", staffId: "111", role: "此領域照護護理師", expert: { name: "", qualification: "", affiliation: "" } },
        { source: "external", staffId: "", role: "主治醫師", expert: { name: "陳醫師", qualification: "", affiliation: "" } },
      ],
      expertResults: [
        { result: "通過", note: "" },
        { result: "需修改", note: "" },
      ],
    }),
  );
  assert(blocked.items.some((entry) => entry.id === "03-expert-2-blocked" && entry.text.includes("需修改")), "院外專家結果需修改應列出");
});

check("03 廢止不檢核專家", () => {
  const result = lib.buildProposalMissingList(
    baseInput({ kind: "廢止", experts: [], expertResults: [], filesCount: 0 }),
  );
  assert(!result.items.some((entry) => entry.section === "03"), "廢止不應有 03 區遺漏");
});

/* ---------------- 4. 04 附件 ---------------- */

check("04 附件 0 個應列，廢止附件 0 個不列", () => {
  const result = lib.buildProposalMissingList(baseInput({ filesCount: 0 }));
  const files = result.items.find((entry) => entry.id === "04-files");
  assert(files && files.section === "04" && files.targetId === "proposal-section-04", "附件 0 個應列出（定位 proposal-section-04）");
  const abolish = lib.buildProposalMissingList(
    baseInput({ kind: "廢止", main: "廢止理由", experts: [], expertResults: [], filesCount: 0 }),
  );
  assert(!abolish.items.some((entry) => entry.section === "04"), "廢止附件 0 個不應列");
});

/* ---------------- 5. 排序與全部完成 ---------------- */

check("第一次送出自動捲到第一個錯誤：制定編號空時第一項是 01-code", () => {
  const result = lib.buildProposalMissingList(
    baseInput({
      kind: "制定",
      codeRequired: true,
      codeLabel: "文件編號",
      nameLabel: "文件名稱",
      createCode: "",
      createName: "",
      checklist: [
        { id: "content", checked: false, notApplicable: false },
        { id: "content-sub1", checked: true, notApplicable: false },
        { id: "outline", checked: true, notApplicable: false },
        { id: "font", checked: true, notApplicable: false },
      ],
      filesCount: 0,
    }),
  );
  assert(result.items[0].id === "01-code", `第一項應為 01-code，實際 ${result.items[0]?.id}`);
  assert(eq(result.items.map((entry) => entry.section), ["01", "01", "02", "04"]), "遺漏應依 01／02／03／04 順序排列");
});

check("全部完成才能送出：完整填寫回 complete、無遺漏", () => {
  const result = lib.buildProposalMissingList(baseInput());
  assert(result.complete, "完整填寫應為 complete");
  assert(result.items.length === 0, "完整填寫應無遺漏");
});

/* ---------------- 6. 靜態：兩頁送出鈕、遺漏清單、跳轉、紅框 ---------------- */

check("兩頁送出鈕：未完成時不再 disabled，只在儲存中停用", () => {
  for (const [name, src] of [["文件頁", documentsPageSrc], ["指標頁", indicatorsPageSrc]]) {
    has(src, "disabled={reviewFormSaving}", `${name}送出鈕應只在 reviewFormSaving 時停用`);
    lacks(src, "proposalIncomplete ||", `${name}送出鈕不應再看 proposalIncomplete`);
    lacks(src, "proposalExternalBlocked", `${name}不應再有 proposalExternalBlocked`);
    lacks(src, "expertPicksValid(reviewFormExperts)", `${name}送出鈕不應再看 expertPicksValid`);
  }
});

check("兩頁 Modal 內渲染遺漏清單（分組、可點）＋Modal 內錯誤", () => {
  for (const [name, src] of [["文件頁", documentsPageSrc], ["指標頁", indicatorsPageSrc]]) {
    has(src, "reviewFormSubmitMissing", `${name}應有遺漏清單狀態`);
    has(src, "proposal-missing-list", `${name}應渲染遺漏清單`);
    has(src, "focusProposalMissingItem(entry)", `${name}清單項目應可點按跳轉`);
    has(src, "setReviewFormSubmitError", `${name}錯誤應寫入 Modal 內狀態（非頁面層級 setError）`);
  }
});

check("兩頁點清單項：scrollIntoView 置中、02 區自動展開、定位目標 id 存在", () => {
  for (const [name, src] of [["文件頁", documentsPageSrc], ["指標頁", indicatorsPageSrc]]) {
    has(src, "scrollIntoView({ behavior: \"smooth\", block: \"center\" })", `${name}應以 scrollIntoView 置中捲動`);
    has(src, "setReviewFormChecklistOpen(true)", `${name}點 02 項目應自動展開 02 區`);
    has(src, "id=\"proposal-expert-1\"", `${name}應有專家 1 定位目標`);
    has(src, "id=\"proposal-expert-2\"", `${name}應有專家 2 定位目標`);
    has(src, "id=\"proposal-section-04\"", `${name}應有 04 區定位目標`);
    has(src, "id=\"proposal-01-name\"", `${name}應有 01 名稱定位目標`);
    has(src, "id=\"proposal-01-main\"", `${name}應有 01 主文定位目標`);
    has(src, "highlightId={reviewFormHighlightId}", `${name}應把紅框標示傳進 02 區`);
  }
  has(documentsPageSrc, "id=\"proposal-01-code\"", "文件頁應有 01 編號定位目標");
  has(sectionSrc, "highlightId", "02 區應接收 highlightId");
  has(sectionSrc, "proposal-missing", "02 區未完成項目應套用 proposal-missing 紅框");
  has(sectionSrc, "id={`proposal-check-${", "02 區各單位應有 proposal-check-<id> 定位目標");
  has(sectionSrc, "id=\"proposal-check-public\"", "02 區民眾簽名應有 proposal-check-public 定位目標");
});

check("樣式：遺漏清單、紅框、紅色輸入框樣式存在", () => {
  has(cssSrc, ".proposal-missing-list", "應有遺漏清單樣式");
  has(cssSrc, ".proposal-missing", "應有紅框樣式");
  has(cssSrc, ".proposal-input-error", "應有紅色輸入框樣式");
});

check("版號 1.89.73：src/version.ts 與 package.json 一致", () => {
  has(versionTs, '"1.89.73"', "src/version.ts 應為 1.89.73");
  has(packageJson, '"version": "1.89.73"', "package.json 應為 1.89.73");
});

console.log(`\n${pass} passed`);
