/**
 * 文件管理清單調整斷言測試（2026-12-06，v1.89.30：依 UI 示意圖，純函式驗證＋靜態接線，無需 emulator）：
 * 1. 覆蓋比對分類：批次匯入（Excel 與 Word 兩路）以編號為準，同編號列為覆蓋
 *    （不再跳過／擋列，寬鬆／嚴格兩種模式皆覆蓋）；同批同編號多列以後一列為準。
 * 2. 覆蓋保留快照／稽核：覆蓋建檔保留同一筆 id、追加「批次匯入覆蓋」軌跡；
 *    寫入時先存覆蓋前舊版快照（獨立鍵）再寫新檔＋新快照；送審中不可覆蓋；
 *    日期解析為空不蓋掉舊值（保留舊值，比對／軌跡列出保留原因）。
 * 3. 批次刪除確認流程：輸入「刪除」才放行；送審中／仍有指標引用者不可刪；
 *    刪除連動刪版本快照、寫 auditLogs。
 * 4. 設定入口權限：設定按鈕與設定視窗只給管理員；清單頁不再展開設定區。
 * 5. 計數器位置：計數器在篩選器下方、清單上方；清單標頭與底部不再重複顯示同一計數。
 * 6. 其餘版面：批次新增在新增文件右邊、清除篩選在搜尋右邊、標題下方說明移除、
 *    清單勾選欄＋批次定期審閱／批次刪除、匯入寫入前比對確認。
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
  "/tmp/documents-list-adjust-test.ts",
  `export { parseGuidelineDocImportRows, parseGuidelineDocFromWordText, buildImportedGuidelineDoc, buildOverwriteGuidelineDoc, diffImportRowChanges, overwriteSnapshotKey, emptyGuidelineDoc, planBatchReview, buildBatchReview, planBatchDelete, isBatchDeleteConfirmed } from "${ROOT}/src/lib/documents";\n`,
);
await build({
  entryPoints: ["/tmp/documents-list-adjust-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/documents-list-adjust-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/documents-list-adjust-test.cjs")("/tmp/documents-list-adjust-test.cjs");

const actor = { id: "A1", name: "幹事" };
const TODAY = "2026-12-06";
const page = readFileSync(resolve(ROOT, "src/features/DocumentsPage.tsx"), "utf8");
const source = readFileSync(resolve(ROOT, "src/lib/documents.ts"), "utf8");

function makeDoc(over) {
  const base = lib.emptyGuidelineDoc();
  return {
    ...base,
    id: over.id ?? `doc-${over.code}`,
    code: over.code ?? "",
    name: over.name ?? "測試文件",
    category: over.category ?? "照護標準",
    subCategory: over.subCategory ?? "",
    ownerUnit: over.ownerUnit ?? "9B",
    ownerId: over.ownerId ?? "",
    ownerName: over.ownerName ?? "王小明",
    announceDate: over.announceDate ?? "",
    lastRevisionDate: over.lastRevisionDate ?? "",
    lastReviewDate: over.lastReviewDate ?? "",
    status: over.status ?? "草稿",
    version: over.version ?? "v1.0",
    reviewGroupId: over.reviewGroupId ?? "",
    relatedIndicatorIds: over.relatedIndicatorIds ?? [],
    approvalSteps: over.approvalSteps ?? [],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    createdBy: "A0",
    updatedBy: "A0",
  };
}

const H = ["類別", "子類", "編號", "名稱", "負責單位", "負責人", "制定日期", "修訂日期", "審閱日期", "狀態", "版次", "附件", "修訂摘要"];
const row = (values) => H.map((h) => values[h] ?? "");

/* ---------------- 1. 覆蓋比對分類 ---------------- */

check("覆蓋比對分類（Excel）：既有編號列為覆蓋、新編號列為新增、重複不再跳過", () => {
  const rows = [
    H,
    row({ "類別": "照護標準", "子類": "專科", "編號": "A-001", "名稱": "既有文件新版", "制定日期": "2024-01-15", "修訂日期": "2025-01-15", "審閱日期": "2025-06-01", "狀態": "正式", "版次": "v1.1" }),
    row({ "類別": "照護標準", "子類": "專科", "編號": "A-002", "名稱": "全新文件", "狀態": "正式", "版次": "v1.0" }),
    row({ "類別": "照護標準", "子類": "專科", "編號": "", "名稱": "缺編號" }),
  ];
  const { valid, errors, warnings, skipped, overwrites } = lib.parseGuidelineDocImportRows(rows, new Set(["A-001"]));
  assert(valid.length === 2, `應通過 2 列，實為 ${valid.length} 列`);
  const old = valid.find((item) => item.code === "A-001");
  const fresh = valid.find((item) => item.code === "A-002");
  assert(old?.action === "覆蓋", "既有編號應為覆蓋");
  assert(fresh?.action === "新增", "新編號應為新增");
  assert(errors.length === 1 && errors[0].includes("編號未填"), "應只擋編號未填 1 列");
  assert(skipped.length === 0, "重複編號不再列入 skipped");
  assert(overwrites.length === 1 && overwrites[0].includes("A-001") && overwrites[0].includes("將覆蓋舊檔"), `應列覆蓋 1 筆並註明將覆蓋舊檔，實為 ${overwrites.join("｜")}`);
  assert(warnings.every((w) => w.includes("未填")), `警告應只關於缺欄位，實為 ${warnings.join("｜")}`);
});

check("覆蓋比對分類（Excel）：同批同編號多列以後一列為準、仍只算一筆", () => {
  const rows = [
    H,
    row({ "類別": "照護標準", "編號": "B-001", "名稱": "第一版", "修訂日期": "2024-01-15", "版次": "v1.0" }),
    row({ "類別": "照護標準", "編號": "B-001", "名稱": "第二版", "修訂日期": "2025-01-15", "版次": "v1.1" }),
  ];
  const { valid, overwrites } = lib.parseGuidelineDocImportRows(rows, new Set());
  assert(valid.length === 1, `同批重複編號應只算一筆，實為 ${valid.length} 筆`);
  assert(valid[0].name === "第二版" && valid[0].version === "v1.1", "應以後一列內容為準");
  assert(valid[0].action === "覆蓋", "同批較早列已存在時後一列應為覆蓋");
  assert(overwrites.length === 1 && overwrites[0].includes("檔內第 2 列"), `應註明與檔內第幾列重複，實為 ${overwrites.join("｜")}`);
});

check("覆蓋比對分類（Word）：既有編號產出覆蓋列，不再跳過", () => {
  const result = lib.parseGuidelineDocFromWordText(
    ["編號：C-001", "主題：Word 覆蓋", "類別：照護標準", "修訂日期：2025-01-15"].join("\n"),
    "cover.docx",
    new Set(["C-001"]),
  );
  assert(result.row !== null && result.row.action === "覆蓋", "Word 既有編號應產出覆蓋列");
  assert(result.row.lastRevisionDate === "2025-01-15", "Word 修訂日期應解析");
  assert(!result.error && !result.skipped, "覆蓋不應是錯誤或跳過");
});

check("覆蓋比對：日期異動列出新舊值、相同不列、其餘欄位異動亦列出", () => {
  const oldDoc = makeDoc({ code: "D-001", name: "舊名", announceDate: "2024-01-15", lastRevisionDate: "2024-01-15", lastReviewDate: "2024-06-01", version: "v1.0", status: "正式" });
  const rowData = {
    code: "D-001", action: "覆蓋", name: "舊名", category: "照護標準", subCategory: "",
    ownerUnit: "9B", ownerName: "王小明", version: "v1.1",
    announceDate: "2024-01-15", lastRevisionDate: "2025-01-15", lastReviewDate: "2024-06-01",
    nextReviewDate: "", status: "正式", scope: "全院", attachments: [], revisionSummary: "",
  };
  const changes = lib.diffImportRowChanges(oldDoc, rowData);
  assert(changes.some((line) => line === "修訂日期 2024-01-15 → 2025-01-15"), `應列修訂日期異動，實為 ${changes.join("｜")}`);
  assert(changes.some((line) => line === "版次 v1.0 → v1.1"), "應列版次異動");
  assert(!changes.some((line) => line.startsWith("制定日期")), "未變的制定日期不應列出");
  assert(!changes.some((line) => line.startsWith("審閱日期")), "未變的審閱日期不應列出");
  assert(!changes.some((line) => line.startsWith("名稱")), "未變的名稱不應列出");
  assert(lib.diffImportRowChanges(oldDoc, { ...rowData, version: "v1.0", lastRevisionDate: "2024-01-15" }).length === 0, "內容相同時異動應為空");
});

/* ---------------- 2. 覆蓋保留快照／稽核 ---------------- */

check("覆蓋建檔：同一筆 id、日期與版次更新、非匯入欄位沿用、軌跡追加批次匯入覆蓋", () => {
  const oldDoc = makeDoc({ code: "E-001", name: "舊名", announceDate: "2024-01-15", lastRevisionDate: "2024-01-15", lastReviewDate: "2024-06-01", version: "v1.0", status: "正式", reviewGroupId: "g1" });
  const rowData = {
    code: "E-001", action: "覆蓋", name: "新名", category: "照護標準", subCategory: "專科",
    ownerUnit: "9B", ownerName: "王小明", version: "v1.1",
    announceDate: "2024-01-15", lastRevisionDate: "2025-01-15", lastReviewDate: "2025-06-01",
    nextReviewDate: "", status: "正式", scope: "全院", attachments: [], revisionSummary: "",
  };
  const built = lib.buildOverwriteGuidelineDoc(oldDoc, rowData, actor);
  assert(built.ok && built.doc, `覆蓋應成功，實為 ${built.reason}`);
  assert(built.doc.id === oldDoc.id, "覆蓋應保留同一筆 id，不換新");
  assert(built.doc.createdAt === oldDoc.createdAt && built.doc.createdBy === "A0", "建立時間／建立人應沿用舊檔");
  assert(built.doc.reviewGroupId === "g1", "負責審核組（匯入列沒有的欄位）應沿用舊檔");
  assert(built.doc.name === "新名" && built.doc.lastRevisionDate === "2025-01-15" && built.doc.version === "v1.1", "名稱／修訂日期／版次應更新");
  const last = built.doc.history[built.doc.history.length - 1];
  assert(last.action === "批次匯入覆蓋" && (last.note ?? "").includes("修訂日期 2024-01-15 → 2025-01-15"), `軌跡應追加批次匯入覆蓋並註明異動，實為 ${last.action} ${last.note ?? ""}`);
});

check("覆蓋建檔：送審中不可覆蓋", () => {
  const oldDoc = makeDoc({ code: "E-002", status: "送審中" });
  const rowData = { ...lib.parseGuidelineDocImportRows([H, row({ "編號": "E-002", "名稱": "x" })], new Set()).valid[0] };
  const built = lib.buildOverwriteGuidelineDoc(oldDoc, rowData, actor);
  assert(!built.ok && built.reason.includes("送審中"), `送審中應拒絕覆蓋，實為 ${built.reason}`);
});

check("覆蓋建檔：解析為空的日期不蓋掉舊值（保留舊值）、比對列出無法解析", () => {
  const oldDoc = makeDoc({ code: "E-003", name: "測試文件", announceDate: "2024-01-15", lastRevisionDate: "2024-06-01", lastReviewDate: "2025-01-01", version: "v1.0", status: "正式" });
  const rowData = lib.parseGuidelineDocImportRows([H, row({ "編號": "E-003", "名稱": "測試文件", "類別": "照護標準", "負責單位": "9B", "負責人": "王小明", "制定日期": "2015/06/31", "修訂日期": "", "審閱日期": "abc", "狀態": "正式", "版次": "v1.0" })], new Set(["E-003"])).valid[0];
  assert(rowData.action === "覆蓋", "既有編號應為覆蓋");
  assert(rowData.announceDate === "" && rowData.lastRevisionDate === "" && rowData.lastReviewDate === "", "無法解析／未填的日期解析結果應為空");
  const changes = lib.diffImportRowChanges(oldDoc, rowData);
  assert(changes.some((line) => line === "制定日期「2015/06/31」無法解析，保留舊值 2024-01-15"), `比對應列無法解析的制定日期與保留的舊值，實為 ${changes.join("｜")}`);
  assert(changes.some((line) => line === "修訂日期未填，保留舊值 2024-06-01"), `比對應列未填的修訂日期與保留的舊值，實為 ${changes.join("｜")}`);
  assert(changes.some((line) => line === "審閱日期「abc」無法解析，保留舊值 2025-01-01"), `比對應列無法解析的審閱日期與保留的舊值，實為 ${changes.join("｜")}`);
  const built = lib.buildOverwriteGuidelineDoc(oldDoc, rowData, actor);
  assert(built.ok && built.doc, `覆蓋應成功，實為 ${built.reason}`);
  assert(built.doc.announceDate === "2024-01-15" && built.doc.lastRevisionDate === "2024-06-01" && built.doc.lastReviewDate === "2025-01-01", `空字串不應蓋掉舊日期，實為 ${[built.doc.announceDate, built.doc.lastRevisionDate, built.doc.lastReviewDate].join("／")}`);
  const last = built.doc.history[built.doc.history.length - 1];
  assert((last.note ?? "").includes("無法解析，保留舊值"), `軌跡應註明日期無法解析、保留舊值，實為 ${last.note ?? ""}`);
  assert(!(last.note ?? "").includes("與舊檔內容相同"), `有日期被保留時軌跡不應寫「與舊檔內容相同」，實為 ${last.note ?? ""}`);
});

check("覆蓋比對：三日期全空且舊檔有值時不顯示與舊檔內容相同", () => {
  const oldDoc = makeDoc({ code: "E-004", name: "測試文件", announceDate: "2024-01-15", lastRevisionDate: "2024-06-01", lastReviewDate: "2025-01-01", version: "v1.0", status: "正式" });
  const rowData = lib.parseGuidelineDocImportRows([H, row({ "編號": "E-004", "名稱": "測試文件", "類別": "照護標準", "負責單位": "9B", "負責人": "王小明", "制定日期": "", "修訂日期": "", "審閱日期": "", "狀態": "正式", "版次": "v1.0" })], new Set(["E-004"])).valid[0];
  const changes = lib.diffImportRowChanges(oldDoc, rowData);
  assert(changes.length === 3 && changes.every((line) => line.includes("未填，保留舊值")), `三日期全空時比對應列三則保留舊值，實為 ${changes.join("｜")}`);
  const built = lib.buildOverwriteGuidelineDoc(oldDoc, rowData, actor);
  assert(built.ok && built.doc, `覆蓋應成功，實為 ${built.reason}`);
  assert(built.doc.announceDate === "2024-01-15" && built.doc.lastRevisionDate === "2024-06-01" && built.doc.lastReviewDate === "2025-01-01", "三日期全空時舊日期應全數保留");
  const last = built.doc.history[built.doc.history.length - 1];
  assert(!(last.note ?? "").includes("與舊檔內容相同"), `三日期全空且舊檔有值時軌跡不應寫「與舊檔內容相同」，實為 ${last.note ?? ""}`);
});

check("覆蓋建檔：舊值為空、匯入值無法解析時留空並列出原值", () => {
  const oldDoc = makeDoc({ code: "E-005", name: "測試文件", version: "v1.0", status: "正式" });
  const rowData = lib.parseGuidelineDocImportRows([H, row({ "編號": "E-005", "名稱": "測試文件", "類別": "照護標準", "負責單位": "9B", "負責人": "王小明", "制定日期": "2015/06/31", "修訂日期": "", "審閱日期": "", "狀態": "正式", "版次": "v1.0" })], new Set(["E-005"])).valid[0];
  const changes = lib.diffImportRowChanges(oldDoc, rowData);
  assert(changes.length === 1 && changes[0] === "制定日期「2015/06/31」無法解析，已留空", `舊值為空時比對應列無法解析、已留空，實為 ${changes.join("｜")}`);
  const built = lib.buildOverwriteGuidelineDoc(oldDoc, rowData, actor);
  assert(built.ok && built.doc && built.doc.announceDate === "", "舊值為空時無法解析的日期應留空");
});

check("覆蓋前快照鍵：版次＋覆蓋前＋時間戳、無斜線、每次唯一", () => {
  const key = lib.overwriteSnapshotKey("v1.0", "2026-12-06T10:25:30.000Z");
  assert(key === "v1.0__覆蓋前-20261206-102530", `快照鍵格式應為 v1.0__覆蓋前-20261206-102530，實為 ${key}`);
  assert(!key.includes("/"), "快照鍵不可含斜線（Firestore 文件 id 不可含斜線）");
  assert(lib.overwriteSnapshotKey("v1.0", "2026-12-06T10:25:31.000Z") !== key, "不同時間應產生不同鍵");
});

check("覆蓋寫入接線：先存覆蓋前舊版快照（獨立鍵），再寫新檔＋新快照", () => {
  const fn = source.slice(source.indexOf("export async function writeImportedGuidelineDoc"));
  const snapOldAt = fn.indexOf('saveGuidelineDocVersionSnapshot(\n      oldDoc');
  const saveNewAt = fn.indexOf("await saveGuidelineDoc(\n      built.doc");
  const snapNewAt = fn.indexOf('saveGuidelineDocVersionSnapshot(built.doc, "批次匯入覆蓋"');
  assert(snapOldAt >= 0 && saveNewAt > snapOldAt, "應先寫入覆蓋前舊版快照，再寫新檔");
  assert(snapNewAt > saveNewAt, "寫新檔後應再寫新內容快照");
  assert(fn.includes("overwriteSnapshotKey(oldDoc.version"), "覆蓋前舊版快照應使用獨立鍵（不覆蓋既有同版快照）");
  assert(fn.includes('"批次匯入覆蓋前舊版"') && fn.includes('"批次匯入覆蓋"'), "快照與主檔寫入皆應有覆蓋軌跡");
});

/* ---------------- 3. 批次刪除確認流程 ---------------- */

check("批次刪除確認：只有完整輸入「刪除」才放行", () => {
  assert(lib.isBatchDeleteConfirmed("刪除") === true, "輸入「刪除」應放行");
  assert(lib.isBatchDeleteConfirmed(" 刪除 ") === true, "前後空白應忽略");
  assert(lib.isBatchDeleteConfirmed("") === false, "空白不應放行");
  assert(lib.isBatchDeleteConfirmed("删除") === false, "簡體「删除」不應放行");
  assert(lib.isBatchDeleteConfirmed("確認") === false, "其他文字不應放行");
});

check("批次刪除規劃：送審中與仍有指標引用者不可刪，其餘可刪", () => {
  const { deletable, blocked } = lib.planBatchDelete([
    makeDoc({ code: "F-001", status: "正式" }),
    makeDoc({ code: "F-002", status: "草稿" }),
    makeDoc({ code: "F-003", status: "廢止" }),
    makeDoc({ code: "F-004", status: "送審中" }),
    makeDoc({ code: "F-005", status: "正式", relatedIndicatorIds: ["ind-1", "ind-2"] }),
  ]);
  assert(deletable.map((item) => item.code).join(",") === "F-001,F-002,F-003", `可刪應為 F-001／F-002／F-003，實為 ${deletable.map((item) => item.code).join("、")}`);
  assert(blocked.length === 2, "應阻擋 2 筆");
  assert(blocked.find((entry) => entry.doc.code === "F-004")?.reason.includes("送審中"), "送審中應註明有進行中的審查表案");
  assert(blocked.find((entry) => entry.doc.code === "F-005")?.reason.includes("2 支"), "引用指標應註明支數");
});

check("批次刪除寫入接線：連動刪版本快照、刪主檔、寫 auditLogs", () => {
  const fn = source.slice(source.indexOf("export async function deleteGuidelineDoc"));
  assert(fn.includes('collection(db(), DOCUMENTS_COLLECTION, item.id, "versions")'), "應先列舉版本快照子集合");
  assert(fn.includes("await deleteDoc(doc(db(), DOCUMENTS_COLLECTION, item.id))"), "應刪除主檔");
  assert(fn.includes('action: "批次刪除文件"') && fn.includes("logAudit"), "應寫 auditLogs 稽核（含編號／版次／快照筆數）");
  assert(fn.includes("刪除後無法復原"), "稽核明細應註明刪除後無法復原");
});

/* ---------------- 批次定期審閱 ---------------- */

check("批次定期審閱規劃：只有正式文件可建案、已有進行中案件不重複建", () => {
  const formal = makeDoc({ code: "G-001", status: "正式", ownerId: "U1", ownerName: "王小明" });
  const draft = makeDoc({ code: "G-002", status: "草稿" });
  const hasCase = makeDoc({ code: "G-003", status: "正式", ownerId: "U1", ownerName: "王小明" });
  const openCases = [{
    id: "rc-1", docId: hasCase.id, code: "G-003", name: "x", version: "v1.0",
    kind: "每年審閱", dueDate: "2026-12-20", status: "待審閱",
    assignedTo: "U1", assignedName: "王小明", createdAt: "", remindCount: 0,
    lastRemindedAt: "", manualRemindCount: 0, escalatedTo: "", history: [],
  }];
  const { creatable, skipped } = lib.planBatchReview([formal, draft, hasCase], openCases);
  assert(creatable.length === 1 && creatable[0].code === "G-001", "只有 G-001 可建案");
  assert(skipped.length === 2, "應略過 2 筆");
  assert(skipped.find((entry) => entry.doc.code === "G-002")?.reason.includes("非正式"), "草稿應註明非正式文件");
  assert(skipped.find((entry) => entry.doc.code === "G-003")?.reason.includes("已有進行中"), "已有案件者應註明不重複建立");
});

check("批次定期審閱建案：審閱案為每年審閱、審閱日期寫入文件、雙方皆有軌跡", () => {
  const doc = makeDoc({ code: "G-001", status: "正式", ownerId: "U1", ownerName: "王小明", lastReviewDate: "2025-06-01" });
  const { reviewCase, doc: next } = lib.buildBatchReview(doc, "2026-12-06", actor, TODAY);
  assert(reviewCase.kind === "每年審閱" && reviewCase.docId === doc.id, "應建立每年審閱案");
  assert(reviewCase.assignedTo === "U1", "審閱案應派給文件負責人（沿用系統自動派案）");
  assert(next.lastReviewDate === "2026-12-06", "審閱日期應寫入文件");
  assert(next.history.some((entry) => entry.action === "批次定期審閱"), "文件軌跡應記批次定期審閱");
  assert(reviewCase.history.some((entry) => entry.action === "批次定期審閱"), "審閱案軌跡應記批次定期審閱");
});

/* ---------------- 4. 設定入口權限 ---------------- */

// v1.89.50：設定改為獨立設定頁（右上「設定」導向文件管理設定頁，不再開 Modal）。
check("設定入口權限：設定按鈕只給管理員，點按導向文件管理設定獨立頁", () => {
  assert(page.includes("<Settings size={16} />設定"), "標題列應有設定按鈕");
  assert(page.includes("onGoToDocumentSettings"), "設定按鈕應導向文件管理設定獨立頁");
  assert(!page.includes("{settingsOpen && isAdmin && ("), "清單頁不應再有設定 Modal");
  const settingsPage = readFileSync(resolve(ROOT, "src/features/DocumentSettingsPage.tsx"), "utf8");
  assert(settingsPage.includes("僅限系統管理員設定"), "文件管理設定獨立頁應只給管理員");
  assert(settingsPage.includes("文件類別"), "文件管理設定獨立頁應有文件類別方塊");
  assert(!page.includes("展開簽核模板與定期審閱設定"), "清單頁不再有展開設定區的按鈕");
  assert(!page.includes("收合簽核模板與定期審閱設定"), "清單頁不再有收合設定區的按鈕");
});

/* ---------------- 5. 計數器位置 ---------------- */

check("計數器位置：在篩選器下方、清單上方；清單標頭與底部不再重複顯示同一計數", () => {
  const filterAt = page.indexOf("<FilterPanel>");
  const counterAt = page.indexOf("doc-counter-line");
  const listAt = page.indexOf("<ListPanel");
  assert(filterAt >= 0 && counterAt > filterAt, "計數器應在篩選器之後");
  assert(listAt > counterAt, "計數器應在清單之前");
  assert(page.includes("顯示 {sortedRows.length === 0 ? 0"), "計數器應顯示當頁範圍與共幾筆");
  assert(page.includes("已選取 {selectedIds.size} 筆"), "計數器應隨選取即時更新");
  assert(!page.includes("<ListPanel title=\"文件清單\" count="), "清單標頭不應再顯示共幾筆");
  assert(page.includes('<span className="page-info">第 {safePage}／{totalPages} 頁（每頁 {PAGE_SIZE} 筆）</span>'), "底部只留頁碼資訊，不重複顯示共幾筆");
});

/* ---------------- 6. 其餘版面 ---------------- */

check("版面：批次新增在新增文件右邊、清除篩選在搜尋右邊、標題下方說明移除", () => {
  const createAt = page.indexOf(">新增文件</button>");
  const batchAt = page.indexOf(">批次新增</button>");
  const settingsAt = page.indexOf("<Settings size={16} />設定");
  assert(createAt >= 0 && batchAt > createAt, "批次新增應在新增文件右邊");
  assert(settingsAt > batchAt, "設定應在批次新增右邊");
  assert(page.includes("doc-import-panel"), "批次新增面板應存在（點按鈕展開）");
  assert(!page.includes("展開批次匯入（紙本／Word）"), "原位置的展開批次匯入按鈕應移除");
  assert(page.includes("afterSearch={"), "清除篩選應掛在搜尋按鈕右側（FilterSearchField afterSearch）");
  assert(page.includes(">清除篩選</button>"), "應有清除篩選按鈕");
  assert(page.includes("<FilterPanel>"), "篩選區塊不應再有右上角 actions 列");
  assert(page.includes("hideDescription"), "文件管理標題下方說明應隱藏（PageHeading hideDescription）");
  assert(!page.includes("第 2 期審核流程：動態簽核模板"), "標題下方長篇說明應移除");
});

check("版面：清單勾選欄＋批次處理列", () => {
  assert(page.includes("doc-col-select"), "清單應有勾選欄");
  assert(page.includes("toggleSelectAllFiltered"), "表頭應有全選（篩選結果範圍）");
  assert(page.includes("doc-batch-bar"), "應有批次處理列");
  assert(page.includes(">批次定期審閱</button>"), "應有批次定期審閱按鈕");
  assert(page.includes(">批次刪除</button>"), "應有批次刪除按鈕");
  assert(page.includes('title="批次定期審閱"'), "應有批次定期審閱確認視窗");
  assert(page.includes('title="批次刪除"'), "應有批次刪除確認視窗");
  assert(page.includes("請輸入「刪除」以確認"), "批次刪除應要求輸入「刪除」確認");
});

check("版面：匯入寫入前比對確認（新增／覆蓋＋異動內容，確認後才寫入）", () => {
  assert(page.includes('title="批次匯入確認"'), "應有匯入寫入前比對確認視窗");
  assert(page.includes("確認寫入"), "比對視窗應有確認寫入按鈕");
  assert(page.includes("writeImportedGuidelineDoc(item.row"), "確認後才逐列寫入");
  assert(page.includes("setImportPlan(null)"), "取消比對視窗應不寫入");
  assert(page.includes("新檔蓋舊檔"), "批次新增面板應說明新檔蓋舊檔規則");
  assert(page.includes("紙本掃描匯入"), "批次新增面板應含紙本掃描匯入說明");
});

console.log(`\nPASS ${pass} checks`);
