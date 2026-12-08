/**
 * 文件管理第 5 期 Word 批次匯入斷言測試（2026-12-05，純函式驗證＋靜態接線，無需 emulator）：
 * 0. mammoth 抽全文：程式產生的最小 .docx（zip＋word/document.xml）作夾具，
 *    段落＋表格皆抽得出（表格每格各成一段）。
 * 1. 標記解析：段落「標記：值」對照計畫 §3.2（編號／主題／類別／子類／
 *    擬定單位／負責人／版次／日期／適用範圍／修訂摘要）。
 * 2. 表格鍵值對：鍵一行、值在下一行。
 * 3. 主題備援：第一個標題行 → 檔名（去副檔名）；版次未填預設 v1.0。
 * 4. 編號缺失失敗、編號重複改為覆蓋（既有＋本批內，v1.89.30 新檔蓋舊檔）、類別／子類／版次錯誤失敗。
 * 5. 通過的列轉 GuidelineDocImportRow 正確，且 buildImportedGuidelineDoc
 *    為正式文件、軌跡批次匯入。
 * 6. 靜態接線：文件頁有 Word 入口（與 Excel 入口並列）、.docx 限定、
 *    不支援格式逐檔擋下；mammoth 為動態載入。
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
async function checkAsync(name, fn) {
  await fn();
  pass++;
  console.log(`ok - ${name}`);
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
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
  "/tmp/documents-word-import-test.ts",
  `export { parseGuidelineDocFromWordText, buildImportedGuidelineDoc, emptyGuidelineDoc } from "${ROOT}/src/lib/documents";\n`,
);
await build({
  entryPoints: ["/tmp/documents-word-import-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/documents-word-import-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/documents-word-import-test.cjs")("/tmp/documents-word-import-test.cjs");

const mammoth = await import("mammoth/mammoth.browser.js");

const actor = { id: "A1", name: "幹事" };

/* ---------------- 最小 .docx 夾具（stored zip，無壓縮） ---------------- */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function buildZip(entries) {
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, "utf8");
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    chunks.push(local, nameBuf, data);
    const cent = Buffer.alloc(46);
    cent.writeUInt32LE(0x02014b50, 0);
    cent.writeUInt16LE(20, 4);
    cent.writeUInt16LE(20, 6);
    cent.writeUInt16LE(0x0800, 8);
    cent.writeUInt16LE(0, 10);
    cent.writeUInt16LE(0, 12);
    cent.writeUInt16LE(0, 14);
    cent.writeUInt32LE(crc, 16);
    cent.writeUInt32LE(data.length, 20);
    cent.writeUInt32LE(data.length, 24);
    cent.writeUInt16LE(nameBuf.length, 28);
    cent.writeUInt16LE(0, 30);
    cent.writeUInt16LE(0, 32);
    cent.writeUInt16LE(0, 34);
    cent.writeUInt16LE(0, 36);
    cent.writeUInt32LE(0, 38);
    cent.writeUInt32LE(offset, 42);
    central.push(cent, nameBuf);
    offset += local.length + nameBuf.length + data.length;
  }
  const centralSize = central.reduce((s, b) => s + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...chunks, ...central, end]);
}
const esc = (s) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const para = (text) => `<w:p><w:r><w:t>${esc(text)}</w:t></w:r></w:p>`;
const table = (rows) =>
  `<w:tbl>${rows
    .map(
      (cells) =>
        `<w:tr>${cells.map((cell) => `<w:tc>${para(cell)}</w:tc>`).join("")}</w:tr>`,
    )
    .join("")}</w:tbl>`;
function makeDocx(bodyInner) {
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${bodyInner}</w:body></w:document>`;
  return buildZip([
    { name: "[Content_Types].xml", data: Buffer.from(contentTypes, "utf8") },
    { name: "_rels/.rels", data: Buffer.from(rels, "utf8") },
    { name: "word/document.xml", data: Buffer.from(documentXml, "utf8") },
  ]);
}
/** 夾具 buffer → mammoth 全文（走與 src/lib/docxFile.ts 相同的瀏覽器版入口）。 */
async function extractFixtureText(buf) {
  const arrayBuffer = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const result = await mammoth.extractRawText({ arrayBuffer });
  return result.value;
}
/** 夾具全文 → 解析（走 src/lib/documents.ts 的純函式）。 */
async function parseFixture(buf, fileName, existingCodes = new Set()) {
  return lib.parseGuidelineDocFromWordText(await extractFixtureText(buf), fileName, existingCodes);
}

/* ---------------- 0. mammoth 抽全文：段落＋表格 ---------------- */
await checkAsync("mammoth 抽全文：段落＋表格皆抽得出、保留順序", async () => {
  const buf = makeDocx(
    para("編號：護理-腫瘤-3-0029") +
      para("主題：測試文件") +
      table([
        ["擬定單位", "9B"],
        ["版次", "v2.0"],
      ]),
  );
  const text = await extractFixtureText(buf);
  assert(text.includes("編號：護理-腫瘤-3-0029"), "應抽出編號段落");
  assert(text.includes("擬定單位") && text.includes("9B"), "應抽出表格鍵與值");
  assert(text.indexOf("編號") < text.indexOf("擬定單位"), "應保留段落順序");
});

/* ---------------- 1. 標記解析 ---------------- */
await checkAsync("標記解析：段落「標記：值」全欄位對照正確", async () => {
  const buf = makeDocx(
    [
      "編號：護理-腫瘤-3-0029",
      "主題：非黑色素瘤皮膚癌照護標準",
      "類別：照護標準",
      "子類：專科",
      "擬定單位：9B",
      "文件負責人：廖O凱",
      "版次：v1.0",
      "公告日：2024-01-15",
      "最近修訂日：2024-01-15",
      "最近審閱日：2024-01-15",
      "適用範圍：全院",
      "修訂摘要：紙本既有文件批次匯入",
    ]
      .map(para)
      .join(""),
  );
  const { row, error } = await parseFixture(buf, "照護標準.docx");
  assert(!error, `應無錯誤，實際：${error}`);
  assert(row !== null, "應解析出匯入列");
  assert(
    eq(
      {
        code: row.code,
        name: row.name,
        category: row.category,
        subCategory: row.subCategory,
        ownerUnit: row.ownerUnit,
        ownerName: row.ownerName,
        version: row.version,
        announceDate: row.announceDate,
        lastRevisionDate: row.lastRevisionDate,
        lastReviewDate: row.lastReviewDate,
        scope: row.scope,
        revisionSummary: row.revisionSummary,
      },
      {
        code: "護理-腫瘤-3-0029",
        name: "非黑色素瘤皮膚癌照護標準",
        category: "照護標準",
        subCategory: "專科",
        ownerUnit: "9B",
        ownerName: "廖O凱",
        version: "v1.0",
        announceDate: "2024-01-15",
        lastRevisionDate: "2024-01-15",
        lastReviewDate: "2024-01-15",
        scope: "全院",
        revisionSummary: "紙本既有文件批次匯入",
      },
    ),
    `欄位對照不符：${JSON.stringify(row)}`,
  );
});

check("標記解析：半形冒號與「文件編號／名稱／版本／負責人」別名皆認", () => {
  const { row, error } = lib.parseGuidelineDocFromWordText(
    ["文件編號:護理-腫瘤-3-0030", "名稱:別名測試文件", "負責人:王O明", "版本:1.0"].join("\n\n"),
    "別名.docx",
    new Set(),
  );
  assert(!error, `應無錯誤，實際：${error}`);
  assert(row.code === "護理-腫瘤-3-0030", `編號應為 護理-腫瘤-3-0030，實際 ${row.code}`);
  assert(row.name === "別名測試文件", `主題應為 別名測試文件，實際 ${row.name}`);
  assert(row.ownerName === "王O明", `負責人應為 王O明，實際 ${row.ownerName}`);
  assert(row.version === "v1.0", `版本 1.0 應正規化為 v1.0，實際 ${row.version}`);
});

/* ---------------- 2. 表格鍵值對 ---------------- */
await checkAsync("表格鍵值對：鍵一行、值在下一行，皆解析正確", async () => {
  const buf = makeDocx(
    table([
      ["編號", "護理-腫瘤-3-0031"],
      ["主題", "表格鍵值對文件"],
      ["類別", "護理技術"],
      ["版次", "v2.0"],
    ]),
  );
  const { row, error } = await parseFixture(buf, "表格.docx");
  assert(!error, `應無錯誤，實際：${error}`);
  assert(row.code === "護理-腫瘤-3-0031", `編號應為 護理-腫瘤-3-0031，實際 ${row.code}`);
  assert(row.name === "表格鍵值對文件", `主題應為 表格鍵值對文件，實際 ${row.name}`);
  assert(row.category === "護理技術", `類別應為 護理技術，實際 ${row.category}`);
  assert(row.version === "v2.0", `版次應為 v2.0，實際 ${row.version}`);
});

/* ---------------- 3. 主題備援、版次／類別／範圍預設 ---------------- */
await checkAsync("主題備援：無主題標記時取第一個標題行", async () => {
  const buf = makeDocx(para("無標記標題文件") + para("編號：護理-腫瘤-3-0032"));
  const { row, error } = await parseFixture(buf, "檔名備援.docx");
  assert(!error, `應無錯誤，實際：${error}`);
  assert(row.name === "無標記標題文件", `主題應取第一個標題行，實際 ${row.name}`);
});

await checkAsync("主題備援：全文皆為標記行時取檔名（去副檔名）", async () => {
  const buf = makeDocx(para("編號：護理-腫瘤-3-0033") + para("類別：照護標準"));
  const { row, error } = await parseFixture(buf, "檔名當主題.docx");
  assert(!error, `應無錯誤，實際：${error}`);
  assert(row.name === "檔名當主題", `主題應取檔名去副檔名，實際 ${row.name}`);
});

check("版次預設：未填為 v1.0；類別未填預設照護標準；適用範圍未填預設全院", () => {
  const { row, error } = lib.parseGuidelineDocFromWordText(
    "編號：護理-腫瘤-3-0034\n\n主題：預設值測試",
    "預設.docx",
    new Set(),
  );
  assert(!error, `應無錯誤，實際：${error}`);
  assert(row.version === "v1.0", `版次未填應預設 v1.0，實際 ${row.version}`);
  assert(row.category === "照護標準", `類別未填應預設 照護標準，實際 ${row.category}`);
  assert(row.scope === "全院", `適用範圍未填應預設 全院，實際 ${row.scope}`);
});

/* ---------------- 4. 失敗只擋該檔 ---------------- */
check("編號缺失失敗：全文無編號，該檔不匯入", () => {
  const { row, error } = lib.parseGuidelineDocFromWordText(
    "主題：沒有編號的文件\n\n類別：照護標準",
    "無編號.docx",
    new Set(),
  );
  assert(row === null, "編號缺失應無匯入列");
  assert(error.includes("編號未填"), `錯誤應提及編號未填，實際：${error}`);
});

check("編號重複覆蓋（既有，v1.89.30 新檔蓋舊檔）：編號已在系統，該檔列為覆蓋、不擋其他檔", () => {
  const { row, error, skipped } = lib.parseGuidelineDocFromWordText(
    "編號：護理-腫瘤-3-0029\n\n主題：重複編號文件",
    "重複.docx",
    new Set(["護理-腫瘤-3-0029"]),
  );
  assert(row !== null && row.action === "覆蓋", "編號重複應產出匯入列、action 為覆蓋");
  assert(!error, `重複編號不應是錯誤，實際：${error}`);
  assert(!skipped, `重複編號不再跳過，skipped 應為空，實際：${skipped}`);
});

check("編號重複覆蓋（本批內，v1.89.30）：同批第二檔用同一編號，該檔列為覆蓋", () => {
  const seen = new Set();
  const first = lib.parseGuidelineDocFromWordText(
    "編號：護理-腫瘤-3-0035\n\n主題：第一檔",
    "第一檔.docx",
    seen,
  );
  assert(first.row !== null, "第一檔應通過");
  assert(first.row.action === "新增", "第一檔應為新增");
  seen.add(first.row.code);
  const second = lib.parseGuidelineDocFromWordText(
    "編號：護理-腫瘤-3-0035\n\n主題：第二檔",
    "第二檔.docx",
    seen,
  );
  assert(second.row !== null && second.row.action === "覆蓋", "同批重複編號應產出匯入列、action 為覆蓋");
  assert(second.row.name === "第二檔", "同批重複編號應以後一檔內容為準");
  assert(!second.error, `重複編號不應是錯誤，實際：${second.error}`);
  assert(!second.skipped, `重複編號不再跳過，skipped 應為空，實際：${second.skipped}`);
});

check("類別錯誤改警告並預設照護標準匯入（與 Excel 同一套寬鬆邏輯）", () => {
  const { row, error, warnings } = lib.parseGuidelineDocFromWordText(
    "編號：護理-腫瘤-3-0036\n\n主題：類別錯誤\n\n類別：不知道的類別",
    "類別錯誤.docx",
    new Set(),
  );
  assert(row && row.category === "照護標準", `類別錯誤應預設照護標準匯入，實際：${row?.category}`);
  assert(!error, `應無錯誤，實際：${error}`);
  assert(warnings.some((w) => w.includes("不在文件類別清單")), `警告應提及不在文件類別清單，實際：${warnings.join("｜")}`);
});

check("子類錯誤改警告並清空匯入：子類不屬於該類別，該檔仍匯入（子類留空）", () => {
  const { row, error, warnings } = lib.parseGuidelineDocFromWordText(
    "編號：護理-腫瘤-3-0037\n\n主題：子類錯誤\n\n類別：照護標準\n\n子類：結構類",
    "子類錯誤.docx",
    new Set(),
  );
  assert(row && row.subCategory === "", `子類不合應清空子類匯入，實際：${row?.subCategory}`);
  assert(!error, `應無錯誤，實際：${error}`);
  assert(warnings.some((w) => w.includes("不屬於")), `警告應提及子類不屬於類別，實際：${warnings.join("｜")}`);
});

check("版次錯誤改警告並預設 v1.0 匯入：版次非 vX.Y，該檔仍匯入", () => {
  const { row, error, warnings } = lib.parseGuidelineDocFromWordText(
    "編號：護理-腫瘤-3-0038\n\n主題：版次錯誤\n\n版次：v1.0.0",
    "版次錯誤.docx",
    new Set(),
  );
  assert(row && row.version === "v1.0", `版次錯誤應預設 v1.0 匯入，實際：${row?.version}`);
  assert(!error, `應無錯誤，實際：${error}`);
  assert(warnings.some((w) => w.includes("版次")), `警告應提及版次，實際：${warnings.join("｜")}`);
});

/* ---------------- 5. 通過的列轉正式文件 ---------------- */
check("通過的列轉正式文件：狀態正式、軌跡批次匯入、版次登錄", () => {
  const { row } = lib.parseGuidelineDocFromWordText(
    "編號：護理-腫瘤-3-0039\n\n主題：轉檔測試\n\n類別：作業指導書\n\n版次：v2.0",
    "轉檔.docx",
    new Set(),
  );
  assert(row !== null, "應解析出匯入列");
  const doc = lib.buildImportedGuidelineDoc(row, actor);
  assert(doc.code === "護理-腫瘤-3-0039", `編號應沿用，實際 ${doc.code}`);
  assert(doc.name === "轉檔測試", `主題應沿用，實際 ${doc.name}`);
  assert(doc.status === "正式", `狀態應為正式，實際 ${doc.status}`);
  assert(doc.version === "v2.0", `版次應為 v2.0，實際 ${doc.version}`);
  assert(doc.history.length === 1 && doc.history[0].action === "批次匯入", "軌跡應記批次匯入");
});

/* ---------------- 6. 靜態接線 ---------------- */
check("靜態接線：文件頁有 Word 入口（與 Excel 入口並列）、.docx 限定、不支援格式逐檔擋下", () => {
  const page = readFileSync(resolve(ROOT, "src/features/DocumentsPage.tsx"), "utf8");
  assert(page.includes("選擇 Word 檔（.docx，可多選）"), "文件頁應有 Word 選擇按鈕");
  assert(page.includes("handleImportWordFiles"), "文件頁應有 Word 批次匯入處理器");
  assert(page.includes('accept=".docx"'), "Word 選擇器應限定 .docx");
  assert(page.includes("parseGuidelineDocFromWordText"), "文件頁應走 Word 全文解析");
  assert(page.includes("僅支援 .docx"), "不支援格式應逐檔擋下並列原因");
  assert(page.includes("成功") && page.includes("失敗"), "Word 彙總應顯示成功／失敗件數");
  const docx = readFileSync(resolve(ROOT, "src/lib/docxFile.ts"), "utf8");
  assert(docx.includes('import("mammoth/mammoth.browser.js")'), "mammoth 應為動態載入（首屏不載）");
  assert(docx.includes("extractRawText"), "應以 mammoth 抽全文");
  const pkg = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8"));
  assert(pkg.dependencies?.mammoth, "package.json 應登記 mammoth 依賴");
  const rules = readFileSync(resolve(ROOT, "firestore.rules"), "utf8");
  assert(!rules.includes("guidelineDocWordImports"), "不新增集合：firestore.rules 不應新增 Word 匯入集合");
});

console.log(`\n${pass} passed`);
