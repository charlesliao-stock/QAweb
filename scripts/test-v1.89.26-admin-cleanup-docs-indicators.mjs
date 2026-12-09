/**
 * 文件／指標精細清理斷言測試（2026-12-05，v1.89.26，純函式驗證＋靜態接線，無需 emulator）：
 * 1. D1 重複編號：保留 updatedAt 最新一筆，其餘刪除，版本快照列為連動刪除。
 * 2. D2 空列：編號或名稱為空列出；兩者皆空只列一筆不重複。
 * 3. D3 負責單位／負責人為空列出；正式文件 finding 帶 isFormal。
 * 4. D4 狀態非系統選項列出（讀原始 status，不經 normalize 洗成草稿）。
 * 5. D5 孤兒版本快照：父文件不存在才列；現存父文件的版本不列。
 * 6. D6 孤兒審閱案／簽收：docId 指向不存在文件（含空值）列出。
 * 7. D7 反向孤兒引用：清除引用（不刪文件），patch 只留現存指標。
 * 8. I1 重複編號指標：重複鍵為組別＋編號；同編號不同組別不列。
 * 9. I2 空列指標列出；I3 孤兒版本快照（指標）列出。
 * 10. I4 孤兒排程／指派／任務／紀錄：indicatorId 指向不存在指標列出；
 *     年度排程由文件 ID `{indicatorId}__{year}` 解析；格式異常亦列出。
 * 11. I5 審核表題目指向不存在分組：清除該題分組歸屬（groupId→null），不刪指標。
 * 12. 執行去重：同一路徑只刪一次；同時被刪的文件不再執行清除引用。
 * 13. CSV 備份：BOM＋表頭＋逗號／引號跳脫。
 * 14. 集合群組列舉（demoStore）：indicators versions 列舉出 demo 資料兩筆，
 *     guidelineDocs versions 為空；父集合前綴過濾正確。
 * 15. colMatchesPattern：`*` 匹配任意字元含 `/`。
 * 16. 靜態接線：集合名稱與 documents.ts／firestore.rules 一致；清理頁含新群組、
 *     掃描／正式排除／CSV／精細執行文案；db／dual／demo／supabase／firestore
 *     皆有 collectionGroup／listColLike；僅管理員可用的 gate 未動。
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
  "/tmp/admin-cleanup-scan-test.ts",
  `export { scanDocCleanup, scanIndicatorCleanup, dedupeFindingsForExecution, findingsToCsv, toMs, groupVersionsByParent, FINE_ITEMS, DOC_STATUSES, FINDINGS_PER_ITEM_LIMIT } from "${ROOT}/src/lib/adminCleanupScan";\n` +
    `export { collectionGroup, getDocs, ensureSeeded } from "${ROOT}/src/lib/demoStore";\n` +
    `export { colMatchesPattern } from "${ROOT}/src/lib/dual/dualStore";\n`,
);
await build({
  entryPoints: ["/tmp/admin-cleanup-scan-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/admin-cleanup-scan-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const {
  scanDocCleanup,
  scanIndicatorCleanup,
  dedupeFindingsForExecution,
  findingsToCsv,
  toMs,
  groupVersionsByParent,
  FINE_ITEMS,
  DOC_STATUSES,
  FINDINGS_PER_ITEM_LIMIT,
  collectionGroup,
  getDocs,
  ensureSeeded,
  colMatchesPattern,
} = createRequire(import.meta.url)("/tmp/admin-cleanup-scan-test.cjs");

const byItem = (list, itemId) => list.filter((f) => f.itemId === itemId);
const row = (id, data) => ({ id, data });
const ver = (parentId, parentCollection, vid) => ({
  id: vid,
  parentId,
  parentCollection,
  path: `${parentCollection}/${parentId}/versions/${vid}`,
  data: { version: vid },
});

// ---------- 文件掃描假資料 ----------
const docFindings = scanDocCleanup({
  docs: [
    row("d1", { code: "A-001", name: "甲", updatedAt: "2026-01-10", ownerUnit: "U1", ownerName: "N1", status: "草稿", relatedIndicatorIds: ["g1__QI-001"] }),
    row("d2", { code: "A-001", name: "甲舊版", updatedAt: "2026-01-01", ownerUnit: "U1", ownerName: "N1", status: "草稿", relatedIndicatorIds: [] }),
    row("d3", { code: "", name: "無編號", updatedAt: "2026-01-02", ownerUnit: "U1", ownerName: "N1", status: "草稿" }),
    row("d4", { code: "A-002", name: "", updatedAt: "2026-01-02", ownerUnit: "U1", ownerName: "N1", status: "草稿" }),
    row("d5", { code: "A-003", name: "缺單位", updatedAt: "2026-01-02", ownerUnit: "", ownerName: "N1", status: "草稿" }),
    row("d6", { code: "A-004", name: "壞狀態", updatedAt: "2026-01-02", ownerUnit: "U1", ownerName: "N1", status: "已發布" }),
    row("d7", { code: "A-005", name: "正式缺人", updatedAt: "2026-01-02", ownerUnit: "U1", ownerName: "", status: "正式" }),
    row("d8", { code: "A-006", name: "斷引用", updatedAt: "2026-01-02", ownerUnit: "U1", ownerName: "N1", status: "正式", relatedIndicatorIds: ["g1__QI-001", "g1__MISSING"] }),
  ],
  versions: [
    ver("d2", "guidelineDocs", "v1.0"),
    ver("ghost-doc", "guidelineDocs", "v1.0"),
  ],
  reviews: [
    row("r1", { docId: "d1", code: "A-001", name: "甲" }),
    row("r2", { docId: "ghost", code: "X", name: "孤兒案" }),
    row("r3", { docId: "", code: "X", name: "空指向案" }),
  ],
  receipts: [row("c1", { docId: "ghost", code: "X", name: "孤兒簽收" })],
  indicatorIds: ["g1__QI-001"],
});

check("D1 重複編號保留最新、連動版本快照", () => {
  const list = byItem(docFindings, "D1");
  assert(list.length === 1, `D1 應為 1 筆，實際 ${list.length}`);
  assert(list[0].docId === "d2", "應刪除較舊的 d2");
  assert(list[0].action === "delete", "D1 動作為刪除");
  assert(list[0].cascadePaths.includes("guidelineDocs/d2/versions/v1.0"), "d2 的版本快照應連動刪除");
  assert(list[0].detail.includes("d1"), "明細應註明保留 d1");
});

check("D2 空列：編號或名稱為空各一筆", () => {
  const list = byItem(docFindings, "D2");
  assert(list.length === 2, `D2 應為 2 筆，實際 ${list.length}`);
  assert(list.some((f) => f.docId === "d3" && f.reason === "編號未填"), "d3 編號未填");
  assert(list.some((f) => f.docId === "d4" && f.reason === "名稱未填"), "d4 名稱未填");
});

check("D3 負責單位／負責人為空，正式文件帶 isFormal", () => {
  const list = byItem(docFindings, "D3");
  assert(list.length === 2, `D3 應為 2 筆，實際 ${list.length}`);
  const formal = list.find((f) => f.docId === "d7");
  assert(formal && formal.isFormal === true, "d7 為正式文件，isFormal 應為 true");
  assert(list.find((f) => f.docId === "d5")?.isFormal === false, "d5 非正式");
});

check("D4 狀態非系統選項（原始值，不經 normalize）", () => {
  const list = byItem(docFindings, "D4");
  assert(list.length === 1 && list[0].docId === "d6", "只有狀態「已發布」的 d6");
  assert(list[0].reason.includes("已發布"), "原因應含原始狀態值");
  assert(DOC_STATUSES.includes("正式") && !DOC_STATUSES.includes("已發布"), "系統選項不含已發布");
});

check("D5 孤兒版本快照只列父文件不存在者", () => {
  const list = byItem(docFindings, "D5");
  assert(list.length === 1, `D5 應為 1 筆，實際 ${list.length}`);
  assert(list[0].refPath === "guidelineDocs/ghost-doc/versions/v1.0", "孤兒快照路徑");
  assert(!docFindings.some((f) => f.itemId === "D5" && f.refPath.includes("/d2/")), "d2 的版本是連動刪除，不是孤兒");
});

check("D6 孤兒審閱案／簽收（含空 docId）", () => {
  const list = byItem(docFindings, "D6");
  assert(list.length === 3, `D6 應為 3 筆，實際 ${list.length}`);
  assert(list.some((f) => f.docId === "r2") && list.some((f) => f.docId === "r3") && list.some((f) => f.docId === "c1"), "r2／r3／c1 皆列");
});

check("D7 引用不存在指標：清除引用不刪文件", () => {
  const list = byItem(docFindings, "D7");
  assert(list.length === 1 && list[0].docId === "d8", "只有 d8");
  assert(list[0].action === "clearRefs", "D7 動作為清除引用");
  assert(list[0].isFormal === true, "d8 為正式文件，預設排除由 UI 層處理");
  assert(eq(list[0].patch.relatedIndicatorIds, ["g1__QI-001"]), "patch 只留現存指標");
});

// ---------- 指標掃描假資料 ----------
const indFindings = scanIndicatorCleanup({
  indicators: [
    row("g1__QI-001", { code: "QI-001", groupId: "g1", name: "指標一", updatedAt: "2026-02-01", status: "啟用", questions: [], questionGroups: [] }),
    row("g1__QI-001-old", { code: "QI-001", groupId: "g1", name: "舊", updatedAt: "2026-01-01", status: "啟用", questions: [], questionGroups: [] }),
    row("g2__QI-001", { code: "QI-001", groupId: "g2", name: "他組同編號", updatedAt: "2026-01-15", status: "啟用", questions: [], questionGroups: [] }),
    row("x1", { code: "", groupId: "g1", name: "空編號", updatedAt: "2026-01-02", status: "啟用", questions: [], questionGroups: [] }),
    row("g1__QI-002", {
      code: "QI-002", groupId: "g1", name: "指標二", updatedAt: "2026-01-02", status: "啟用",
      questionGroups: [{ id: "grp-ok", name: "分組一" }],
      questions: [
        { id: "q1", groupId: "grp-missing", groupName: "失蹤組" },
        { id: "q2", groupId: "grp-ok", groupName: "分組一" },
        { id: "q3", groupId: null, groupName: "" },
      ],
    }),
  ],
  versions: [ver("ghost-ind", "indicators", "v1.0")],
  schedules: [
    row("s1", { indicatorId: "g1__QI-001" }),
    row("s2", { indicatorId: "ghost" }),
  ],
  assignments: [row("a1", { indicatorId: "" })],
  yearSchedules: [
    row("g1__QI-001__2026", {}),
    row("ghost__2026", {}),
    row("weird-id", {}),
  ],
  tasks: [
    row("t1", { indicatorId: "g1__QI-001" }),
    row("t2", { indicatorId: "ghost" }),
  ],
  records: [row("rr1", { indicatorId: "ghost" })],
});

check("I1 重複編號指標：組別＋編號為鍵，他組同編號不列", () => {
  const list = byItem(indFindings, "I1");
  assert(list.length === 1 && list[0].docId === "g1__QI-001-old", "只刪同組較舊者");
  assert(!indFindings.some((f) => f.itemId === "I1" && f.docId === "g2__QI-001"), "g2 同編號合法");
});

check("I2 空列指標、I3 孤兒版本快照", () => {
  assert(byItem(indFindings, "I2").length === 1, "I2 應為 1 筆");
  const i3 = byItem(indFindings, "I3");
  assert(i3.length === 1 && i3[0].refPath === "indicators/ghost-ind/versions/v1.0", "I3 孤兒快照");
});

check("I4 孤兒排程／指派／任務／紀錄（只清孤兒）", () => {
  const list = byItem(indFindings, "I4");
  assert(list.length === 6, `I4 應為 6 筆（s2／a1／ghost 年度／weird-id／t2／rr1），實際 ${list.length}：${list.map((f) => f.docId).join(",")}`);
  for (const id of ["s2", "a1", "ghost__2026", "weird-id", "t2", "rr1"]) {
    assert(list.some((f) => f.docId === id), `應含 ${id}`);
  }
  assert(!list.some((f) => ["s1", "t1", "g1__QI-001__2026"].includes(f.docId)), "現存指標的關聯不列");
});

check("I5 審核表題目指向不存在分組：清除分組歸屬", () => {
  const list = byItem(indFindings, "I5");
  assert(list.length === 1 && list[0].docId === "g1__QI-002", "只有 QI-002");
  assert(list[0].action === "clearRefs", "I5 動作為清除引用");
  const qs = list[0].patch.questions;
  assert(qs.find((q) => q.id === "q1").groupId === null, "q1 groupId 清為 null");
  assert(qs.find((q) => q.id === "q2").groupId === "grp-ok", "q2 不動");
  assert(qs.find((q) => q.id === "q3").groupId === null, "q3 原本未分組不動");
});

// ---------- 執行去重／CSV／工具函式 ----------
check("執行去重：同一路徑只刪一次，被刪文件不再清除引用", () => {
  const plan = dedupeFindingsForExecution([
    { itemId: "D1", action: "delete", refPath: "guidelineDocs/d2", docId: "d2", code: "A-001", name: "甲舊版", reason: "", detail: "", isFormal: false, cascadePaths: ["guidelineDocs/d2/versions/v1.0"] },
    { itemId: "D2", action: "delete", refPath: "guidelineDocs/d2", docId: "d2", code: "", name: "甲舊版", reason: "", detail: "", isFormal: false, cascadePaths: ["guidelineDocs/d2/versions/v1.0"] },
    { itemId: "D7", action: "clearRefs", refPath: "guidelineDocs/d2", docId: "d2", code: "A-001", name: "甲舊版", reason: "", detail: "", isFormal: false, cascadePaths: [], patch: { relatedIndicatorIds: [] } },
    { itemId: "D7", action: "clearRefs", refPath: "guidelineDocs/d1", docId: "d1", code: "A-001", name: "甲", reason: "", detail: "", isFormal: false, cascadePaths: [], patch: { relatedIndicatorIds: [] } },
  ]);
  assert(eq(plan.toDelete, ["guidelineDocs/d2", "guidelineDocs/d2/versions/v1.0"]), `toDelete 應去重，實際 ${JSON.stringify(plan.toDelete)}`);
  assert(plan.toFix.length === 1 && plan.toFix[0].refPath === "guidelineDocs/d1", "只剩 d1 的清除引用");
});

check("CSV 備份：BOM＋表頭＋逗號／引號跳脫", () => {
  const csv = findingsToCsv([
    { itemId: "D1", action: "delete", refPath: "guidelineDocs/d2", docId: "d2", code: "A-001", name: '甲，"舊版"', reason: "重複編號", detail: "", isFormal: false, cascadePaths: ["guidelineDocs/d2/versions/v1.0"] },
  ]);
  assert(csv.charCodeAt(0) === 0xfeff, "應以 BOM 開頭");
  assert(csv.includes("項目,動作,文件路徑,編號,名稱,原因,明細,狀態,附帶版本快照數"), "表頭");
  assert(csv.includes('"甲，""舊版"""'), "名稱含逗號／引號應跳脫");
});

check("toMs：ISO 字串／毫秒數／Timestamp／非法值", () => {
  assert(toMs("2026-01-10") === Date.parse("2026-01-10"), "ISO 字串");
  assert(toMs(1767993600000) === 1767993600000, "毫秒數");
  assert(toMs({ toMillis: () => 123 }) === 123, "Timestamp");
  assert(toMs({ __t: 456 }) === 456, "雙寫 __t");
  assert(toMs("不是日期") === 0 && toMs(undefined) === 0, "非法回 0");
});

check("groupVersionsByParent：依父文件分組", () => {
  const map = groupVersionsByParent([
    ver("d1", "guidelineDocs", "v1.0"),
    ver("d1", "guidelineDocs", "v2.0"),
    ver("d2", "guidelineDocs", "v1.0"),
  ]);
  assert(map.get("d1").length === 2 && map.get("d2").length === 1, "分組正確");
});

check("FINE_ITEMS：D1–D7／I1–I5 共 12 項，每項上限 200 列", () => {
  assert(FINE_ITEMS.length === 12, `應為 12 項，實際 ${FINE_ITEMS.length}`);
  assert(FINDINGS_PER_ITEM_LIMIT === 200, "每項上限 200 列");
});

// ---------- 集合群組列舉（demoStore） ----------
check("demoStore collectionGroup：indicators versions 兩筆，guidelineDocs 為空", () => {
  ensureSeeded();
  const indVers = getDocs(collectionGroup("indicators", "versions"));
  assert(indVers.size === 2, `indicators versions 應為 2 筆，實際 ${indVers.size}`);
  assert(indVers.docs.every((d) => d.ref.collPath.startsWith("indicators/")), "路徑皆為 indicators 下");
  assert(indVers.docs.some((d) => d.ref.collPath === "indicators/g-ward__QI-001/versions"), "含 QI-001 版本");
  const docVers = getDocs(collectionGroup("guidelineDocs", "versions"));
  assert(docVers.size === 0, "demo 無文件版本快照");
});

// ---------- colMatchesPattern ----------
check("colMatchesPattern：`*` 匹配任意字元含 `/`", () => {
  assert(colMatchesPattern("guidelineDocs/gd-x/versions", "guidelineDocs/*/versions") === true, "命中");
  assert(colMatchesPattern("indicators/g-ward__QI-001/versions", "guidelineDocs/*/versions") === false, "父集合不同不命中");
  assert(colMatchesPattern("guidelineDocs/gd-x/versions", "guidelineDocs/*/drafts") === false, "子集合不同不命中");
});

// ---------- 靜態接線 ----------
const src = (p) => readFileSync(resolve(ROOT, p), "utf8");
const cleanupSection = src("src/features/AdminCleanupSection.tsx");
const scanLib = src("src/lib/adminCleanupScan.ts");
const dbLib = src("src/lib/db.ts");

check("靜態：集合名稱與權威來源一致（未猜集合名）", () => {
  assert(src("src/lib/documents.ts").includes('DOCUMENTS_COLLECTION = "guidelineDocs"'), "guidelineDocs");
  assert(src("src/lib/documents.ts").includes('REVIEW_CASES_COLLECTION = "guidelineDocReviews"'), "guidelineDocReviews");
  // v1.89.62：閱讀簽收整功能移除，documents.ts 的 RECEIPTS_COLLECTION 已刪；
  // guidelineDocReceipts 集合名權威來源改為清理掃描模組（仍讀舊簽收資料）＋規則層。
  assert(src("src/lib/adminCleanupScan.ts").includes('DOC_RECEIPTS_COLLECTION = "guidelineDocReceipts"'), "guidelineDocReceipts");
  assert(src("firestore.rules").includes("match /guidelineDocReceipts/{id}"), "rules 仍放行 guidelineDocReceipts");
  assert(src("firestore.rules").includes("match /guidelineDocs/{id}/versions/{vid}"), "rules 有文件 versions");
  assert(src("firestore.rules").includes("match /indicators/{id}/versions/{vid}"), "rules 有指標 versions");
  assert(src("src/lib/scheduling.ts").includes('"indicatorYearSchedules"'), "indicatorYearSchedules");
  assert(src("src/lib/documents.ts").includes('DOCUMENT_STATUSES = ["草稿", "送審中", "正式", "廢止"]'), "文件狀態選項");
  assert(scanLib.includes('DOCS_COLLECTION = "guidelineDocs"'), "掃描模組集合名一致");
});

check("靜態：清理頁含新群組、掃描、正式排除、CSV、精細執行，且管理員 gate 未動", () => {
  for (const s of ["文件管理（精細清理）", "指標管理（精細清理）", "掃描待清理清單", "包含正式文件", "下載待刪清單 CSV", "執行已勾選的精細清理", "scanDocCleanup", "scanIndicatorCleanup", "collectionGroup", "dedupeFindingsForExecution"]) {
    assert(cleanupSection.includes(s), `清理頁應含「${s}」`);
  }
  assert(cleanupSection.includes('if (!isAdmin) return <p className="settings-note">此功能僅供系統管理員使用。</p>'), "僅管理員 gate 未動");
});

check("靜態：collectionGroup／listColLike 接線完整", () => {
  assert(dbLib.includes("export function collectionGroup"), "db.ts 匯出 collectionGroup");
  assert(dbLib.includes("collectionGroup as fsCollectionGroup"), "db.ts 匯入 Firestore collectionGroup");
  assert(src("src/lib/dual/dualDb.ts").includes("export function collectionGroup"), "dualDb 有 collectionGroup");
  assert(src("src/lib/demoStore.ts").includes("export function collectionGroup"), "demoStore 有 collectionGroup");
  assert(src("src/lib/dual/supabaseDocs.ts").includes("listColLike"), "supabaseDocs 有 listColLike");
  assert(src("src/lib/dual/firestoreDocs.ts").includes("listColLike"), "firestoreDocs 有 listColLike");
  assert(src("src/lib/dual/dualStore.ts").includes("async listColLike"), "dualStore 有 listColLike");
  assert(src("src/lib/dual/bootstrap.ts").includes("collectionGroup"), "bootstrap 注入 collectionGroup");
});

console.log(`\nPASS ${pass} checks`);
