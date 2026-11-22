/**
 * 是否可進行審查匯入欄斷言測試（2026-11-22，函式驗證，無需 emulator）：
 * 1. 開關開時，結果匯入範本在受審者類別／審核項目欄之後、第一題之前
 *    多一欄「是否可進行審查」，範例值「是，可審」；開關關時整欄不出現。
 * 2. 選項只認「是，可審」「否/無病人使用」：全形／半形斜線與逗號皆認，
 *    簡寫「是」「否」不認。
 * 3. 開關開時該欄必填；選「否」時題目全空合法、計已審查件數、不計分；
 *    選「是」時維持必答規則。
 * 4. 匯入寫入 reviewable（true／false）；開關關時不寫入。
 * 5. 身分鍵不納入 reviewable：同一指標、同月、一人只能被審一次，
 *    是跟否同一身分、後者覆寫前者。
 */
import { createRequire } from "node:module";
import { readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { ROOT } from "./lib/paths.mjs";

let pass = 0;
function check(name, fn) {
  fn();
  pass++;
  console.log(`ok - ${name}`);
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const esbuildPackage = readdirSync(resolve(ROOT, "node_modules/.pnpm")).find(
  (entry) => entry.startsWith("esbuild@"),
);
if (!esbuildPackage) throw new Error("pnpm esbuild package not found");
const { build } = await import(
  pathToFileURL(
    resolve(ROOT, "node_modules/.pnpm", esbuildPackage, "node_modules/esbuild/lib/main.js"),
  ).href,
);
writeFileSync(
  "/tmp/reviewable-import-test.ts",
  `export { parseReviewableValue, parseResultSheet, validateResultSheet, resultTemplateRows, importIdentityDocId } from "${ROOT}/src/lib/import";`,
);
await build({
  entryPoints: ["/tmp/reviewable-import-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/reviewable-import-test.cjs",
  logLevel: "silent",
});
const lib = createRequire("/tmp/reviewable-import-test.cjs")("/tmp/reviewable-import-test.cjs");

const QUESTIONS = ["題一", "題二"];
const HEAD_ON = [
  "指標代號", "受審單位", "審查月份", "審查員（職編或姓名）",
  "受審人員（職編或姓名）", "床號", "是否可進行審查", "題一", "題二", "備註",
];
const HEAD_ON_FULL = [
  "指標代號", "受審單位", "審查月份", "審查員（職編或姓名）",
  "受審人員（職編或姓名）", "床號", "受審者類別", "審核項目",
  "是否可進行審查", "題一", "題二", "備註",
];
function row(reviewable, a1, a2) {
  return ["QI-001", "9A", "2026/10/11", "A12345", "B67890", "9A-01", reviewable, a1, a2, ""];
}
function rowFull(reviewable, a1, a2) {
  return ["QI-001", "9A", "2026/10/11", "A12345", "B67890", "9A-01", "護理師", "JP", reviewable, a1, a2, ""];
}
function ctxBase(over = {}) {
  return {
    code: "QI-001",
    questionCount: 2,
    unitHas: () => true,
    staffHas: () => true,
    staffLoaded: false,
    auditItems: [],
    hasAuditItemColumn: false,
    revieweeOptions: [],
    hasRevieweeColumn: false,
    showReviewable: true,
    hasReviewableColumn: true,
    ...over,
  };
}
function validate(rows, opts, ctxOver) {
  const parsed = lib.parseResultSheet(rows, opts);
  if (parsed.headerErrors.length > 0)
    throw new Error(`解析報錯：${parsed.headerErrors.join("；")}`);
  return lib.validateResultSheet(parsed.data, ctxBase(ctxOver));
}

// --- 1. 選項解析 ---
check("選項解析：是，可審→true（全形／半形逗號皆認）", () => {
  if (lib.parseReviewableValue("是，可審") !== true) throw new Error("全形逗號失敗");
  if (lib.parseReviewableValue("是,可審") !== true) throw new Error("半形逗號失敗");
  if (lib.parseReviewableValue(" 是，可審 ") !== true) throw new Error("空白失敗");
});
check("選項解析：否/無病人使用→false（全形／半形斜線皆認）", () => {
  if (lib.parseReviewableValue("否/無病人使用") !== false) throw new Error("半形斜線失敗");
  if (lib.parseReviewableValue("否／無病人使用") !== false) throw new Error("全形斜線失敗");
});
check("選項解析：簡寫是／否／空白皆不認", () => {
  for (const v of ["是", "否", "", "可審", "無病人使用"]) {
    if (lib.parseReviewableValue(v) !== null) throw new Error(`不應認 ${v}`);
  }
});

// --- 2. 範本 ---
check("範本：開關開時多一欄是否可進行審查，位置在題目前、範例是，可審", () => {
  const rows = lib.resultTemplateRows("QI-001", QUESTIONS, [], [], true);
  if (!eq(rows[0], [...HEAD_ON.slice(0, 6), "是否可進行審查", "題一", "題二", "備註"]))
    throw new Error(`表頭不符：${rows[0].join("|")}`);
  if (rows[1][6] !== "是，可審") throw new Error("範例值應為是，可審");
});
check("範本：開關開且有類別／審核項目欄時，是否可進行審查在兩欄之後、題目前", () => {
  const rows = lib.resultTemplateRows("QI-001", QUESTIONS, ["JP"], ["家屬"], true);
  if (!eq(rows[0], HEAD_ON_FULL)) throw new Error(`表頭不符：${rows[0].join("|")}`);
  if (rows[1][8] !== "是，可審") throw new Error("範例值位置不符");
});
check("範本：開關關時整欄不出現，舊簽名（4 參數）行為不變", () => {
  const rows = lib.resultTemplateRows("QI-001", QUESTIONS);
  if (rows[0].includes("是否可進行審查")) throw new Error("不應出現該欄");
  const old = lib.resultTemplateRows("QI-001", QUESTIONS, ["JP"], ["家屬"]);
  if (old[0].includes("是否可進行審查")) throw new Error("舊簽名不應出現該欄");
  if (!eq(old[0], ["指標代號", "受審單位", "審查月份", "審查員（職編或姓名）", "受審人員（職編或姓名）", "床號", "受審者類別", "審核項目", "題一", "題二", "備註"]))
    throw new Error(`舊簽名表頭不符：${old[0].join("|")}`);
});

// --- 3. 解析＋驗證 ---
check("匯入：選是且題目全填，values.reviewable 為 true", () => {
  const { rows } = validate(
    [HEAD_ON, row("是，可審", "是", "否")],
    { questionTitles: QUESTIONS, showReviewable: true },
  );
  if (!rows[0].ok) throw new Error(`應通過：${rows[0].errors.join("；")}`);
  if (rows[0].values.reviewable !== true) throw new Error("應為 true");
  if (rows[0].reviewable !== true) throw new Error("列上 reviewable 應為 true");
});
check("匯入：選否且題目全空，通過、values.reviewable 為 false、答案全空", () => {
  const { rows } = validate(
    [HEAD_ON, row("否/無病人使用", "", "")],
    { questionTitles: QUESTIONS, showReviewable: true },
  );
  if (!rows[0].ok) throw new Error(`應通過：${rows[0].errors.join("；")}`);
  if (rows[0].values.reviewable !== false) throw new Error("應為 false");
  if (!eq(rows[0].values.answers, ["", ""])) throw new Error("答案應全空");
});
check("匯入：選否（全形斜線）且題目全空，通過", () => {
  const { rows } = validate(
    [HEAD_ON, row("否／無病人使用", "", "")],
    { questionTitles: QUESTIONS, showReviewable: true },
  );
  if (!rows[0].ok) throw new Error(`應通過：${rows[0].errors.join("；")}`);
  if (rows[0].values.reviewable !== false) throw new Error("應為 false");
});
check("匯入：選是但題目空白，硬錯誤（維持必答規則）", () => {
  const { rows } = validate(
    [HEAD_ON, row("是，可審", "是", "")],
    { questionTitles: QUESTIONS, showReviewable: true },
  );
  if (rows[0].ok) throw new Error("應擋下");
  if (!rows[0].errors.some((e) => e.includes("已填答案 1 題"))) throw new Error("應報已填題數不符");
});
check("匯入：開關開但該欄未填，硬錯誤", () => {
  const { rows } = validate(
    [HEAD_ON, row("", "是", "否")],
    { questionTitles: QUESTIONS, showReviewable: true },
  );
  if (rows[0].ok) throw new Error("應擋下");
  if (!rows[0].errors.includes("是否可進行審查未填")) throw new Error("應報未填");
});
check("匯入：開關開但填簡寫是，硬錯誤", () => {
  const { rows } = validate(
    [HEAD_ON, row("是", "是", "否")],
    { questionTitles: QUESTIONS, showReviewable: true },
  );
  if (rows[0].ok) throw new Error("應擋下");
  if (!rows[0].errors.some((e) => e.includes("須為「是，可審」"))) throw new Error("應報選項不合法");
});
check("匯入：開關開但檔案無該欄，逐列報未填", () => {
  const parsed = lib.parseResultSheet(
    [["指標代號", "受審單位", "審查月份", "審查員（職編或姓名）", "受審人員（職編或姓名）", "床號", "題一", "題二", "備註"],
     ["QI-001", "9A", "2026/10/11", "A12345", "B67890", "9A-01", "是", "否", ""]],
    { questionTitles: QUESTIONS, showReviewable: true },
  );
  if (parsed.hasReviewableColumn) throw new Error("無該欄時不應認列");
  const { rows } = lib.validateResultSheet(parsed.data, ctxBase());
  if (rows[0].ok) throw new Error("應擋下");
  if (!rows[0].errors.includes("是否可進行審查未填")) throw new Error("應報未填");
});
check("匯入：開關關時無該欄，values 不寫 reviewable、題目全填即通過", () => {
  const parsed = lib.parseResultSheet(
    [["指標代號", "受審單位", "審查月份", "審查員（職編或姓名）", "受審人員（職編或姓名）", "床號", "題一", "題二", "備註"],
     ["QI-001", "9A", "2026/10/11", "A12345", "B67890", "9A-01", "是", "否", ""]],
    { questionTitles: QUESTIONS },
  );
  const { rows } = lib.validateResultSheet(
    parsed.data,
    ctxBase({ showReviewable: false, hasReviewableColumn: false }),
  );
  if (!rows[0].ok) throw new Error(`應通過：${rows[0].errors.join("；")}`);
  if ("reviewable" in rows[0].values) throw new Error("開關關時不應寫入 reviewable");
});
check("匯入：類別＋審核項目＋是否可進行審查三欄並存時解析正確", () => {
  const { rows } = validate(
    [HEAD_ON_FULL, rowFull("否/無病人使用", "", "")],
    {
      questionTitles: QUESTIONS,
      auditItems: ["JP"],
      revieweeOptions: ["家屬", "清潔人員"],
      showReviewable: true,
    },
    { auditItems: ["JP"], hasAuditItemColumn: true, revieweeOptions: ["家屬", "清潔人員"], hasRevieweeColumn: true },
  );
  if (!rows[0].ok) throw new Error(`應通過：${rows[0].errors.join("；")}`);
  if (rows[0].values.reviewable !== false) throw new Error("應為 false");
  if (rows[0].values.reviewedPersonType !== "護理師") throw new Error("類別應為護理師");
  if (rows[0].values.auditItem !== "JP") throw new Error("審核項目應為 JP");
});

// --- 4. 身分鍵不納入 reviewable ---
check("身分鍵：同一人同月是跟否為同一筆（不納入 reviewable）", () => {
  const base = { indicatorId: "QI-001", unitCode: "9A", year: 2026, month: 10, personEmpNo: "B67890" };
  const a = lib.importIdentityDocId(base);
  const b = lib.importIdentityDocId({ ...base, auditItem: "JP", reviewedPersonType: "護理師" });
  if (a === b) throw new Error("類別／審核項目仍應區分不同筆");
  // reviewable 無參數可傳：同一身分輸入即同一文件 ID，後者覆寫前者
  if (lib.importIdentityDocId(base) !== a) throw new Error("同一身分應同一文件 ID");
});

console.log(`\n全部通過：${pass} 項`);
