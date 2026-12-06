/**
 * 批次刪除失敗重現測試（2026-12-06，v1.89.41）：
 * 使用者回報：指標 3-0001～3-0008（8 支）批次刪除失敗。
 *
 * 做法：esbuild 打包真正的 src/lib/indicators.ts（planBatchDeleteIndicators／
 * isIndicatorBatchDeleteConfirmed／deleteIndicator），以 esbuild plugin 把
 * deleteIndicator 動態 import 的 ./db、./firebase、./audit 換成可控 mock db
 *（in-memory Firestore 假層：可指定第幾批 commit 失敗、versions 讀取失敗、
 * 稽核寫入失敗）。不連真實 Firestore／Supabase、不寫正式資料。
 * 另以與頁面相同的迴圈複刻 confirmBatchDelete（兩頁共用邏輯），測中途失敗。
 *
 * 先驗事實（讀碼確認，見檔尾 NOTES）：
 * - 「3-0001」是編號 code，不是文件 id；文件 id 是 `<組別>__3-0001`
 *  （indicatorDocId，v1.21.0；或內部前綴 `XXX__3-0001`，v1.88.7）。
 *   兩頁 rows 皆以 `id: d.id`（Firestore 文件 id）建列，code 由
 *   parseIndicatorDocId(d.id) 解析；selectedIds 以 id 為 key，
 *   deleteIndicator 以 item.id 當文件路徑——三者一致。
 * - plan 只擋 status === "送審"（庫內儲存值；顯示「送審中」是衍生文字）與
 *   reviewRecords 有資料者；「啟用」不擋（單筆 UI 藏刪除鈕，批次不檢查）。
 * - checkReviewData 查 reviewRecords where indicatorId == <文件 id>；
 *   reviewRecords.indicatorId 寫入端（排程 task.indicatorId）同為文件 id，
 *   查詢口徑一致；但查詢失敗時 catch 回 false（視為無審查資料，不擋）。
 */
import { createRequire } from "node:module";
import { writeFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { ROOT } from "./lib/paths.mjs";

let pass = 0;
let repro = 0;
function check(name, fn) {
  fn();
  pass++;
  console.log(`ok - ${name}`);
}
function reproduced(name, detail) {
  repro++;
  console.log(`REPRODUCED - ${name}: ${detail}`);
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* ---------------- mock db（in-memory Firestore 假層） ---------------- */
// 全域劇本：各測試前重設。failCommitBatch：第幾個 commit（1-based）起拋錯，
// 0＝不失敗；failGetVersions：getDocs(versions) 拋錯；failAudit：稽核寫入失敗。
const MOCK = {
  docs: new Map(), // path -> data
  auditCalls: [],
  auditWritten: [],
  failCommitBatch: 0,
  failGetVersions: false,
  failAudit: false,
  commitCount: 0,
};
globalThis.__mock = MOCK;

function mockDbCode() {
  return `
    const M = globalThis.__mock;
    export function collection(db, ...segs) { return { __path: segs.join("/") }; }
    export function doc(db, ...segs) { return { __path: segs.join("/") }; }
    export async function getDocs(ref) {
      if (M.failGetVersions && ref.__path.endsWith("/versions")) {
        throw new Error("permission-denied: versions read failed (mock)");
      }
      const prefix = ref.__path + "/";
      const docs = [];
      for (const [path, data] of M.docs) {
        if (path.startsWith(prefix) && !path.slice(prefix.length).includes("/")) {
          docs.push({ id: path.slice(prefix.length), data: () => data });
        }
      }
      return { docs, empty: docs.length === 0 };
    }
    export function writeBatch(db) {
      const dels = [];
      return {
        delete(ref) { dels.push(ref.__path); },
        async commit() {
          M.commitCount++;
          if (M.failCommitBatch && M.commitCount >= M.failCommitBatch) {
            throw new Error("mock commit failed at batch " + M.commitCount);
          }
          for (const p of dels) M.docs.delete(p);
        },
      };
    }
  `;
}
function mockFirebaseCode() {
  return `export function getFirebaseDb() { return {}; }`;
}
function mockAuditCode() {
  // 貼近真實 logAudit：寫入失敗不擋主流程（內部 catch 吞掉）。
  return `
    const M = globalThis.__mock;
    export function logAudit(db, entry) {
      M.auditCalls.push(entry);
      if (M.failAudit) return; // 寫入失敗，靜默吞掉（真實行為）
      M.auditWritten.push(entry);
    }
  `;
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
const mockPlugin = {
  name: "mock-firebase",
  setup(b) {
    b.onResolve({ filter: /^\.\/db$/ }, () => ({ path: "mock-db", namespace: "mock" }));
    b.onResolve({ filter: /^\.\/firebase$/ }, () => ({ path: "mock-firebase", namespace: "mock" }));
    b.onResolve({ filter: /^\.\/audit$/ }, () => ({ path: "mock-audit", namespace: "mock" }));
    b.onLoad({ filter: /.*/, namespace: "mock" }, (args) => ({
      contents:
        args.path === "mock-db"
          ? mockDbCode()
          : args.path === "mock-firebase"
            ? mockFirebaseCode()
            : mockAuditCode(),
      loader: "js",
    }));
  },
};
writeFileSync(
  "/tmp/indicator-batch-delete-repro-test.ts",
  `export { planBatchDeleteIndicators, isIndicatorBatchDeleteConfirmed, deleteIndicator, batchDeletePartialFailureMessage } from "${ROOT}/src/lib/indicators";\n`,
);
await build({
  entryPoints: ["/tmp/indicator-batch-delete-repro-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/indicator-batch-delete-repro-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
  plugins: [mockPlugin],
});
const lib = createRequire("/tmp/indicator-batch-delete-repro-test.cjs")(
  "/tmp/indicator-batch-delete-repro-test.cjs",
);
const { planBatchDeleteIndicators, isIndicatorBatchDeleteConfirmed, deleteIndicator, batchDeletePartialFailureMessage } = lib;

const ACTOR = { id: "1090001", name: "測試幹事" };
const CODES = ["3-0001", "3-0002", "3-0003", "3-0004", "3-0005", "3-0006", "3-0007", "3-0008"];
// 8 支的標準列：文件 id 為 g1__<code>（組別 g1），code 為編號。
const rowsFor = (statuses, reviewMap = new Map()) => ({
  rows: CODES.map((code, i) => ({
    id: `g1__${code}`,
    code,
    name: `指標 ${code}`,
    status: statuses[i],
  })),
  reviewMap,
});
function resetMock() {
  MOCK.docs.clear();
  MOCK.auditCalls = [];
  MOCK.auditWritten = [];
  MOCK.failCommitBatch = 0;
  MOCK.failGetVersions = false;
  MOCK.failAudit = false;
  MOCK.commitCount = 0;
}
function seedIndicator(id, versionCount) {
  MOCK.docs.set(`indicators/${id}`, { code: id.split("__")[1] });
  for (let i = 0; i < versionCount; i++) {
    MOCK.docs.set(`indicators/${id}/versions/v${i + 1}`, { version: `v${i + 1}` });
  }
}
// 與兩頁 confirmBatchDelete 相同的迴圈（逐筆 await deleteIndicator，
// 失敗即 catch 報「批次刪除失敗」，已刪筆數不回報、列不更新、Modal 不關）。
async function confirmBatchDeleteLikeCaller(deletable) {
  const deletedIds = [];
  try {
    for (const item of deletable) {
      await deleteIndicator(item, ACTOR, "批次刪除指標");
      deletedIds.push(item.id);
    }
    return { ok: true, deletedIds };
  } catch (error) {
    return { ok: false, deletedIds, error: String(error) };
  }
}

/* ---------------- 1. plan 分流：8 支在各種狀態下 ---------------- */

check("8 支全為草稿、無審查資料 → 8 支全可刪（plan 不擋）", () => {
  const { rows, reviewMap } = rowsFor(Array(8).fill("草稿"));
  const { deletable, blocked } = planBatchDeleteIndicators(rows, reviewMap);
  assert(deletable.length === 8 && blocked.length === 0, `應 8 可刪 0 擋，實際 ${deletable.length} 可刪 ${blocked.length} 擋`);
});

check("8 支全為送審 → 8 支全擋、可刪 0（UI 只顯示「所選指標皆不可刪除」，無任何寫入）", () => {
  const { rows, reviewMap } = rowsFor(Array(8).fill("送審"));
  const { deletable, blocked } = planBatchDeleteIndicators(rows, reviewMap);
  assert(deletable.length === 0 && blocked.length === 8, `應 0 可刪 8 擋，實際 ${deletable.length} 可刪 ${blocked.length} 擋`);
  assert(blocked.every((b) => b.reason === "送審中有進行中的審查，不可刪除"), "擋刪原因應全為送審中");
});
reproduced(
  "全數被擋看起來像失敗",
  "若 3-0001～3-0008 全為「送審」，plan 擋下全部 8 支，confirm 直接 onAction「所選指標皆不可刪除（送審中或已有審查資料）。」且不做任何刪除——使用者看到的就是「批次刪除失敗」，但程式認為是正常擋刪、無錯誤訊息、無失敗字樣可供區分。",
);

check("8 支全有審查資料 → 8 支全擋、可刪 0", () => {
  const reviewMap = new Map(CODES.map((c) => [`g1__${c}`, true]));
  const { rows } = rowsFor(Array(8).fill("停用"));
  const { deletable, blocked } = planBatchDeleteIndicators(rows, reviewMap);
  assert(deletable.length === 0 && blocked.length === 8, `應 0 可刪 8 擋，實際 ${deletable.length} 可刪 ${blocked.length} 擋`);
  assert(blocked.every((b) => b.reason === "已有審查資料，無法刪除"), "擋刪原因應全為已有審查資料");
});

check("8 支混合（2 送審、2 有審查資料、4 乾淨）→ 4 可刪 4 擋", () => {
  const statuses = ["送審", "送審", "停用", "停用", "草稿", "啟用", "草稿", "啟用"];
  const reviewMap = new Map([["g1__3-0003", true], ["g1__3-0004", true]]);
  const { rows } = rowsFor(statuses);
  const { deletable, blocked } = planBatchDeleteIndicators(rows, reviewMap);
  assert(eq(deletable.map((r) => r.code), ["3-0005", "3-0006", "3-0007", "3-0008"]), `可刪應為 3-0005～3-0008，實際 ${deletable.map((r) => r.code).join("、")}`);
  assert(blocked.length === 4, `應擋 4 筆，實際 ${blocked.length} 筆`);
});

check("8 支全為啟用中 → plan 全可刪（啟用不擋批次刪除）", () => {
  const { rows, reviewMap } = rowsFor(Array(8).fill("啟用"));
  const { deletable, blocked } = planBatchDeleteIndicators(rows, reviewMap);
  assert(deletable.length === 8 && blocked.length === 0, `啟用應 8 可刪，實際 ${deletable.length} 可刪`);
});
reproduced(
  "啟用中不擋是分流缺口（待使用者確認 8 支狀態）",
  "單筆刪除 UI 會藏起 [刪除] 鈕（須先停用），但 planBatchDeleteIndicators 不檢查「啟用」，8 支若全為啟用中會直接進刪除寫入並真的刪掉（rules 只認幹事／管理員身分、不認狀態）；若使用者預期「啟用中不可刪」，看到刪掉會認為是錯誤。plan 與單筆 UI 的擋刪口徑不一致。",
);

check("狀態寫成顯示字「送審中」而非儲存值「送審」→ plan 不擋（精確比對缺口）", () => {
  const { rows, reviewMap } = rowsFor(Array(8).fill("送審中"));
  const { deletable } = planBatchDeleteIndicators(rows, reviewMap);
  assert(deletable.length === 8, `「送審中」應被誤判為可刪 8 筆，實際 ${deletable.length} 筆`);
});
reproduced(
  "狀態字串精確比對缺口",
  "plan 只認 status === \"送審\"；若 8 支庫內 status 存的是顯示字「送審中」（或任何其他寫法），8 支全數繞過送審擋刪直接刪除。庫內應存「送審」（indicators.ts:729 顯示層才轉「送審中」），但本地無法查 live 庫驗證這 8 支的實際 status 值。",
);

/* ---------------- 2. 確認輸入變體 ---------------- */

check("確認輸入：只有完整「刪除」通過（含前後空白）", () => {
  assert(isIndicatorBatchDeleteConfirmed("刪除") === true, "「刪除」應通過");
  assert(isIndicatorBatchDeleteConfirmed(" 刪除 ") === true, "前後半形空白應通過");
  assert(isIndicatorBatchDeleteConfirmed("　刪除　") === true, "前後全形空白應通過（trim 會清 U+3000）");
  assert(isIndicatorBatchDeleteConfirmed("删除") === false, "簡體不應通過");
  assert(isIndicatorBatchDeleteConfirmed("") === false, "空字串不應通過");
  assert(isIndicatorBatchDeleteConfirmed("刪除刪除") === false, "重複不應通過");
  assert(isIndicatorBatchDeleteConfirmed("刪除\n") === true, "尾端換行 trim 後應通過");
  assert(isIndicatorBatchDeleteConfirmed("請刪除") === false, "多字不應通過");
});

/* ---------------- 3. id 一致性：code vs 文件 id ---------------- */

{
  resetMock();
  seedIndicator("g1__3-0001", 2);
  const r = await deleteIndicator({ id: "g1__3-0001", code: "3-0001" }, ACTOR, "批次刪除指標");
  assert(r.versionsDeleted === 2, `應刪 2 個版本，實際 ${r.versionsDeleted}`);
  assert(!MOCK.docs.has("indicators/g1__3-0001"), "主檔應已刪除");
  assert(!MOCK.docs.has("indicators/g1__3-0001/versions/v1"), "版本 v1 應已刪除");
  assert(MOCK.auditWritten.length === 1 && MOCK.auditWritten[0].action === "批次刪除指標", "應寫 1 筆「批次刪除指標」稽核");
  check("id 正確（文件 id g1__3-0001）→ 真刪主檔＋版本，稽核 1 筆", () => {});
}

{
  resetMock();
  seedIndicator("g1__3-0001", 2);
  // 若某處把編號 code 當成 id 傳入（id="3-0001"）：delete 指向不存在的文件
  // indicators/3-0001——Firestore 刪不存在文件不報錯，commit 成功。
  const r = await deleteIndicator({ id: "3-0001", code: "3-0001" }, ACTOR, "批次刪除指標");
  assert(r.versionsDeleted === 0, `誤用 code 當 id 時 versions 讀不到，應為 0，實際 ${r.versionsDeleted}`);
  assert(MOCK.docs.has("indicators/g1__3-0001"), "真正的文件 g1__3-0001 應還在（未被刪到）");
  assert(MOCK.auditWritten.length === 1, "稽核仍寫了 1 筆，UI 會報成功");
  reproduced(
    "id 誤用編號時靜默成功（最可疑的失敗樣態）",
    "deleteIndicator({id:'3-0001'}) 回傳成功、稽核照寫、呼叫端報「批次刪除完成：刪除 1 筆」，但 indicators/g1__3-0001 連同 2 個版本原封不動；重新整理後 8 支全部回來，使用者看到的就是「刪了又回來＝刪除失敗」。現行兩頁 rows 的 id 皆取 d.id（文件 id），理論上不會誤用；但若這 8 支是舊格式文件（id 本身就是 3-0001、無 __ 前綴）或匯入時 code 被寫進 id，同一程式會走這條路。需以 live 庫查這 8 支的文件 id 才能排除。",
  );
  check("id 誤用編號（id='3-0001'）→ 回傳成功但真文件未動（靜默失敗）", () => {});
}

/* ---------------- 4. 中途失敗：部分刪除 ---------------- */

{
  resetMock();
  for (const c of CODES) seedIndicator(`g1__${c}`, 1);
  MOCK.failCommitBatch = 2; // 第 2 支的 commit 拋錯
  const { rows, reviewMap } = rowsFor(Array(8).fill("草稿"));
  const { deletable } = planBatchDeleteIndicators(rows, reviewMap);
  const result = await confirmBatchDeleteLikeCaller(deletable);
  assert(result.ok === false, "第 2 支失敗時整體應回報失敗");
  assert(!MOCK.docs.has("indicators/g1__3-0001"), "第 1 支已刪（部分刪除）");
  assert(MOCK.docs.has("indicators/g1__3-0002"), "第 2 支未刪（失敗點）");
  assert(MOCK.docs.has("indicators/g1__3-0008"), "第 3～8 支未刪（迴圈中斷）");
  assert(result.deletedIds.length === 1, `呼叫端內部 deletedIds 應為 1 筆，實際 ${result.deletedIds.length}`);
  reproduced(
    "中途失敗造成部分刪除、且已刪筆數不回報",
    "8 支中第 2 支 commit 失敗：第 1 支已從庫刪除，第 2～8 支全留著；confirmBatchDelete 的 catch 只報「批次刪除失敗：<錯>」，deletedIds（已刪 1 筆）是區域變數、未寫進訊息也未更新 rows——UI 上 8 支全留著、Modal 不關、選取不清空，使用者無法知道第 1 支其實已刪；重試時第 1 支會再走一次刪除（刪不存在文件＝成功 no-op）並再寫 1 筆稽核。",
  );
  check("第 2 支 commit 失敗 → 第 1 支已刪、其餘全留（部分刪除）", () => {});
}

{
  resetMock();
  seedIndicator("g1__3-0001", 500); // 500 個版本 → 501 個 refs，分 2 批（450＋51）
  MOCK.failCommitBatch = 2; // 第 2 批 commit 失敗
  let threw = null;
  try {
    await deleteIndicator({ id: "g1__3-0001", code: "3-0001" }, ACTOR, "批次刪除指標");
  } catch (e) {
    threw = e;
  }
  assert(threw !== null, "第 2 批失敗應拋錯");
  let remaining = 0;
  for (const p of MOCK.docs.keys()) if (p.startsWith("indicators/g1__3-0001/versions/")) remaining++;
  assert(remaining === 50, `第 1 批 450 個版本已刪、應剩 50 個，實際剩 ${remaining}`);
  assert(MOCK.docs.has("indicators/g1__3-0001"), "主檔應還在（主檔排在最後一批）");
  assert(MOCK.auditWritten.length === 0, "失敗時不寫稽核");
  reproduced(
    "版本快照很多時第一批已刪、主檔還在",
    "500 個版本的指標：第 1 批（450 個版本）commit 成功、第 2 批失敗 → 450 個版本已永久刪除、主檔與剩餘 50 個版本還在；重試可完成（剩餘版本＋主檔），但第一次的 450 個版本刪除無法復原，且錯誤訊息不說明已刪 450 個版本。3-0001～3-0008 若有任一支版本數眾多（多次修訂／審閱），即走此路徑。",
  );
  check("500 個版本、第 2 批失敗 → 450 版本已刪、主檔還在", () => {});
}

{
  resetMock();
  seedIndicator("g1__3-0001", 3);
  MOCK.failGetVersions = true; // versions 子集合讀取失敗（例如 rules 拒絕）
  let threw = null;
  try {
    await deleteIndicator({ id: "g1__3-0001", code: "3-0001" }, ACTOR, "批次刪除指標");
  } catch (e) {
    threw = e;
  }
  assert(threw !== null, "versions 讀取失敗應拋錯");
  assert(MOCK.docs.has("indicators/g1__3-0001"), "讀取失敗時主檔應完全未動");
  assert(MOCK.auditWritten.length === 0, "失敗時不寫稽核");
  check("versions 讀取失敗 → 什麼都沒刪、直接拋錯", () => {});
}

/* ---------------- 5. 稽核寫入失敗 ---------------- */

{
  resetMock();
  seedIndicator("g1__3-0001", 1);
  MOCK.failAudit = true; // 稽核寫不進去（真實 logAudit 內部 catch 吞掉）
  const r = await deleteIndicator({ id: "g1__3-0001", code: "3-0001" }, ACTOR, "批次刪除指標");
  assert(r.versionsDeleted === 1, "稽核失敗不應擋刪除");
  assert(!MOCK.docs.has("indicators/g1__3-0001"), "主檔應已刪除");
  assert(MOCK.auditCalls.length === 1 && MOCK.auditWritten.length === 0, "稽核有嘗試、但未寫入");
  reproduced(
    "稽核寫入失敗完全無聲、但 UI 照報「稽核已寫入」",
    "logAudit 內部 .catch 吞掉失敗，deleteIndicator 仍回傳成功，confirmBatchDelete 報「…（刪除後無法復原，稽核已寫入 auditLogs）」——實際 auditLogs 沒有這筆。若使用者是去稽核查「到底刪了沒」會查無紀錄，誤判為刪除失敗。稽核失敗本身不造成刪除失敗，但會造成事後查證失敗。",
  );
  check("稽核寫入失敗 → 刪除照樣成功、無任何提示", () => {});
}

/* ---------------- 6. 預查失敗被當成無審查資料 ---------------- */

{
  // 複刻兩頁 checkReviewData 的 try/catch（頁面函式無法在 node 直接跑，
  // 此處驗的是該 catch 分支的語意：任何查詢錯誤都等同「無審查資料」）。
  async function checkReviewDataLikePage(queryFn) {
    try {
      const snap = await queryFn();
      return !snap.empty;
    } catch {
      return false;
    }
  }
  // 查詢成功且有資料 → true（擋）；查詢拋錯（例如 reviewRecords 讀取被
  // canReadReviewRecord 擋下）→ false（不擋，誤放行）。
  assert((await checkReviewDataLikePage(async () => ({ empty: false }))) === true, "有資料應回 true");
  assert((await checkReviewDataLikePage(async () => { throw new Error("permission-denied"); })) === false, "查詢失敗應回 false（誤放行）");
  check("checkReviewData 邏輯複刻：查詢拋錯 → catch 回 false（有審查資料者被誤判可刪）", () => {});
}
reproduced(
  "預查查詢失敗被靜默當成無審查資料",
  "checkReviewData 的 catch 一律回 false：若 reviewRecords 查詢因權限（canReadReviewRecord）或網路失敗，8 支中有審查資料者會被誤判為可刪而真的刪掉（或反過來：預查 map 全 false，plan 放行全部，刪除寫入再被 rules 擋下報失敗）。預查失敗與「查無資料」在程式裡完全無法區分，Modal 也不顯示預查失敗。",
);

/* ---------------- 7. 修復後：中途失敗回報＋清單刷新（本次實作） ---------------- */
// 與兩頁修復後的 confirmBatchDelete 相同邏輯：deletedIds 宣告在 try 外，
// catch 內以 batchDeletePartialFailureMessage 回報已刪筆數與編號、過濾已刪列、
// 清空已刪者選取、Modal 保持開啟、錯誤持久顯示（此處以 modalOpen／persistentError
// 兩個旗標代表頁面 state）。第 4 節的 confirmBatchDeleteLikeCaller 是修復前
// 呼叫端（區域變數丟棄），本節是修復後呼叫端。
async function confirmBatchDeleteFixed(deletable, rows, selectedIds) {
  const deletedIds = [];
  let modalOpen = true;
  let persistentError = null;
  let message = "";
  try {
    for (const item of deletable) {
      await deleteIndicator(item, ACTOR, "批次刪除指標");
      deletedIds.push(item.id);
    }
    message = `批次刪除完成：刪除 ${deletedIds.length} 筆`;
    modalOpen = false;
  } catch (error) {
    message = batchDeletePartialFailureMessage(deletable, deletedIds, String(error));
    rows = rows.filter((row) => !deletedIds.includes(row.id));
    for (const id of deletedIds) selectedIds.delete(id);
    persistentError = message; // Modal 內持久顯示，不只靠 toast
    // modalOpen 維持 true：Modal 保持開啟，可直接重試其餘未刪者
  }
  return { ok: persistentError === null, message, rows, selectedIds, modalOpen, persistentError };
}

check("修復 helper：中途失敗訊息含已刪筆數、編號、失敗筆、其餘未刪除", () => {
  const { rows } = rowsFor(Array(8).fill("草稿"));
  const msg = batchDeletePartialFailureMessage(rows, ["g1__3-0001"], "mock commit failed at batch 2");
  assert(msg.includes("已刪除 1 筆：3-0001 指標 3-0001"), `應含已刪 1 筆與編號，實際：${msg}`);
  assert(msg.includes("第 2 筆（3-0002 指標 3-0002）失敗"), `應指出第 2 筆失敗，實際：${msg}`);
  assert(msg.includes("mock commit failed at batch 2"), "應含原始錯誤訊息");
  assert(msg.includes("其餘未刪除"), "應說明其餘未刪除");
});

check("修復 helper：第一筆即失敗 → 「尚未刪除任何指標」，失敗筆為第 1 筆", () => {
  const { rows } = rowsFor(Array(8).fill("草稿"));
  const msg = batchDeletePartialFailureMessage(rows, [], "mock commit failed at batch 1");
  assert(msg.includes("尚未刪除任何指標"), `0 筆已刪應寫尚未刪除任何指標，實際：${msg}`);
  assert(msg.includes("第 1 筆（3-0001 指標 3-0001）失敗"), `失敗筆應為第 1 筆，實際：${msg}`);
});

{
  resetMock();
  for (const c of CODES) seedIndicator(`g1__${c}`, 1);
  MOCK.failCommitBatch = 2; // 第 2 支的 commit 拋錯（與第 4 節同一劇本）
  const { rows, reviewMap } = rowsFor(Array(8).fill("草稿"));
  const { deletable } = planBatchDeleteIndicators(rows, reviewMap);
  const selectedIds = new Set(CODES.map((c) => `g1__${c}`));
  const result = await confirmBatchDeleteFixed(deletable, rows, selectedIds);
  assert(result.ok === false, "第 2 支失敗時整體仍應回報失敗");
  assert(result.message.includes("已刪除 1 筆：3-0001"), `訊息應回報已刪 1 筆 3-0001，實際：${result.message}`);
  assert(result.message.includes("第 2 筆（3-0002"), "訊息應指出第 2 筆失敗");
  assert(result.rows.length === 7 && !result.rows.some((r) => r.id === "g1__3-0001"), "清單應已刷新、移除已刪的 3-0001");
  assert(result.rows.some((r) => r.id === "g1__3-0002"), "清單應保留失敗筆 3-0002");
  assert(!result.selectedIds.has("g1__3-0001"), "選取應清空已刪的 3-0001");
  assert(result.selectedIds.has("g1__3-0002") && result.selectedIds.size === 7, "選取應保留其餘 7 筆（可直接重試）");
  assert(result.modalOpen === true, "Modal 應保持開啟");
  assert(result.persistentError === result.message, "錯誤應持久顯示於 Modal（不只靠 toast）");
  check("修復後呼叫端：第 2 支失敗 → 訊息報已刪 1 筆 3-0001、清單刷新、選取清空已刪者、Modal 開著", () => {});
}

{
  resetMock();
  for (const c of CODES) seedIndicator(`g1__${c}`, 1);
  MOCK.failCommitBatch = 1; // 第一筆即失敗：零筆生效
  const { rows, reviewMap } = rowsFor(Array(8).fill("草稿"));
  const { deletable } = planBatchDeleteIndicators(rows, reviewMap);
  const selectedIds = new Set(CODES.map((c) => `g1__${c}`));
  const result = await confirmBatchDeleteFixed(deletable, rows, selectedIds);
  assert(result.ok === false, "第一筆失敗時整體應回報失敗");
  assert(result.message.includes("尚未刪除任何指標"), `訊息應寫尚未刪除任何指標，實際：${result.message}`);
  assert(result.rows.length === 8, "零筆生效時清單應維持 8 筆");
  assert(result.selectedIds.size === 8, "零筆生效時選取應全保留");
  assert(result.modalOpen === true && result.persistentError !== null, "Modal 應保持開啟且錯誤持久顯示");
  check("修復後呼叫端：第一筆即失敗 → 訊息報尚未刪除任何指標、清單與選取不變、Modal 開著", () => {});
}

console.log(`\nPASS ${pass} checks, REPRODUCED ${repro} failure modes`);
console.log("NOTES: 3-0001 是 code；文件 id 形如 g1__3-0001（組別前綴＋__＋編號）。");
console.log("本地無法查 live 庫：8 支的實際 status、文件 id、reviewRecords 有無、版本數、操作者角色皆需使用者提供（見回報）。");
