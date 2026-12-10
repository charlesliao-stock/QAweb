/**
 * v1.89.76：附件改走「Supabase 做資料庫、Google Drive 做檔案儲存」。
 * - 前端不再用 Firebase Storage：uploadReviewAttachment 改呼叫 Edge Function
 *   drive-attachments 發起 resumable session，前端直接用 session URI 分塊 PUT
 *   到 Google，complete 回報後取 webViewLink；ReviewCaseAttachment 加 driveFileId。
 * - Edge Function payload 上限 6MB，檔案絕不經過 Edge Function 轉發；10MB 附件
 *   走 256KB 倍數分塊。
 * - 金鑰絕不進前端／repo：Edge Function 只讀 Secrets；本測試只斷言環境變數名稱。
 * - 服務帳號走不通（無額度、不能擁有檔案）、Supabase Storage 不在本版範圍。
 *
 * 用法：node scripts/test-v1.89.76-drive-attachments.mjs
 */
import { buildSync } from "esbuild";
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");

let pass = 0;
function check(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      pass += 1;
      console.log(`ok - ${name}`);
    })
    .catch((cause) => {
      console.log(`FAIL - ${name}: ${cause instanceof Error ? cause.message : cause}`);
      process.exitCode = 1;
    });
}
function assert(condition, message) {
  if (!condition) throw new Error(message);
}
function eq(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

writeFileSync(
  "/tmp/drive-attachments-entry.ts",
  `export { uploadReviewAttachment, getDriveAttachmentDownloadLink, deleteDriveAttachment, driveUploadChunkRanges, reviewAttachmentDriveFileName, reviewAttachmentUploadErrorMessage, MAX_REVIEW_ATTACHMENT_SIZE, DRIVE_UPLOAD_CHUNK_SIZE } from ${JSON.stringify(resolve(ROOT, "src/lib/reviewAttachments.ts"))};\nexport { addCaseAttachment, normalizeReviewCase } from ${JSON.stringify(resolve(ROOT, "src/lib/reviewCases.ts"))};\n`,
);

buildSync({
  entryPoints: ["/tmp/drive-attachments-entry.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/drive-attachments-test.cjs",
  logLevel: "silent",
  loader: { ".css": "empty" },
  jsx: "automatic",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/drive-attachments-test.cjs")(
  "/tmp/drive-attachments-test.cjs",
);
const {
  uploadReviewAttachment,
  getDriveAttachmentDownloadLink,
  deleteDriveAttachment,
  driveUploadChunkRanges,
  reviewAttachmentDriveFileName,
  reviewAttachmentUploadErrorMessage,
  MAX_REVIEW_ATTACHMENT_SIZE,
  DRIVE_UPLOAD_CHUNK_SIZE,
} = lib;
const { addCaseAttachment, normalizeReviewCase } = lib;

// ---- 夾具：模擬 Edge Function＋Google 上傳 ----
function makeMockFetch(calls) {
  return async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method ?? "GET", headers: init.headers ?? {}, body: init.body });
    const u = String(url);
    if (u.includes("/functions/v1/drive-attachments")) {
      const payload = JSON.parse(String(init.body ?? "{}"));
      if (payload.action === "create-session") {
        return new Response(JSON.stringify({ uploadUrl: "https://upload.example/session-1" }), { status: 200 });
      }
      if (payload.action === "complete") {
        return new Response(
          JSON.stringify({ driveFileId: "FILE1", webViewLink: "https://drive.google.com/file/d/FILE1/view" }),
          { status: 200 },
        );
      }
      if (payload.action === "download-link") {
        return new Response(
          JSON.stringify({ driveFileId: payload.driveFileId, webViewLink: "https://drive.google.com/file/d/FILE1/view" }),
          { status: 200 },
        );
      }
      if (payload.action === "delete") {
        return new Response(JSON.stringify({ deleted: true }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: "bad_request" }), { status: 400 });
    }
    if (u.startsWith("https://upload.example/session-1")) {
      const range = String((init.headers ?? {})["Content-Range"] ?? "");
      const m = /bytes (\d+)-(\d+)\/(\d+)/.exec(range);
      // 最後一塊（end+1==total）回 200＋檔案資訊，其餘回 308 繼續
      if (m && Number(m[2]) + 1 === Number(m[3])) {
        return new Response(
          JSON.stringify({ id: "FILE1", webViewLink: "https://drive.google.com/file/d/FILE1/view" }),
          { status: 200 },
        );
      }
      return new Response(null, { status: 308 });
    }
    return new Response(JSON.stringify({ error: "not_found" }), { status: 404 });
  };
}
const baseDeps = (calls) => ({
  fetchImpl: makeMockFetch(calls),
  getIdToken: async () => "fake-firebase-id-token",
  supabaseUrl: "https://xyz.supabase.co",
});
const makeFile = (bytes, name = "測試教材.pdf") =>
  new File([new Uint8Array(bytes)], name, { type: "application/pdf" });

const checks = [
  check("1. 單檔上限仍為 10MB、分塊為 256KB", () => {
    assert(MAX_REVIEW_ATTACHMENT_SIZE === 10 * 1024 * 1024, "上限應為 10MB");
    assert(DRIVE_UPLOAD_CHUNK_SIZE === 256 * 1024, "分塊應為 256KB");
  }),
  check("2. 600KB 檔案切成 3 塊（256KB／256KB／88KB）", () => {
    assert(
      eq(driveUploadChunkRanges(600 * 1024), [
        { start: 0, end: 262144 },
        { start: 262144, end: 524288 },
        { start: 524288, end: 614400 },
      ]),
      "區段應為 3 塊",
    );
  }),
  check("3. 10MB 檔案切成 40 塊、每塊皆為 256KB 倍數", () => {
    const ranges = driveUploadChunkRanges(10 * 1024 * 1024);
    assert(ranges.length === 40, `應為 40 塊，實際 ${ranges.length}`);
    assert(ranges.every((r) => (r.end - r.start) % (256 * 1024) === 0), "每塊應為 256KB 倍數");
    assert(ranges[39].end === 10 * 1024 * 1024, "最後一塊應到檔尾");
  }),
  check("4. Drive 檔名含案件編號、非法字元被清洗", () => {
    const name = reviewAttachmentDriveFileName("case-1", 'a/b:c?.pdf');
    assert(name.startsWith("case-1-"), `檔名應以案件編號開頭，實際 ${name}`);
    assert(!name.includes("/") && !name.includes(":") && !name.includes("?"), "非法字元應被清洗");
  }),
  check("5. 上傳全流程：create-session→分塊 PUT→complete，回傳 driveFileId＋webViewLink", async () => {
    const calls = [];
    const result = await uploadReviewAttachment(makeFile(600 * 1024), "case-1", baseDeps(calls));
    assert(result.driveFileId === "FILE1", `應回傳 driveFileId，實際 ${result.driveFileId}`);
    assert(result.fileUrl === "https://drive.google.com/file/d/FILE1/view", "應回傳 complete 的 webViewLink");
    assert(result.fileName === "測試教材.pdf", "應回傳原檔名");
    assert(result.size === 600 * 1024, "應回傳檔案大小");
    assert(result.mimeType === "application/pdf", "應回傳 mimeType");
  }),
  check("6. create-session 只傳 metadata、不傳檔案本體", async () => {
    const calls = [];
    await uploadReviewAttachment(makeFile(1024), "case-1", baseDeps(calls));
    const session = calls.find((c) => c.url.includes("/functions/v1/drive-attachments"));
    assert(session, "應呼叫 Edge Function");
    const payload = JSON.parse(String(session.body));
    assert(payload.action === "create-session", "應為 create-session");
    assert(payload.fileName.includes("case-1-"), "檔名應帶案件編號");
    assert(payload.size === 1024, "應傳檔案大小");
    assert(!String(session.body).includes("AAAA"), "不應傳檔案本體");
    assert(
      String(session.headers.Authorization ?? "").startsWith("Bearer fake-firebase-id-token"),
      "應帶 Firebase ID token",
    );
  }),
  check("7. 分塊 PUT 帶正確 Content-Range、依序上傳", async () => {
    const calls = [];
    await uploadReviewAttachment(makeFile(600 * 1024), "case-1", baseDeps(calls));
    const puts = calls.filter((c) => c.url.startsWith("https://upload.example/session-1"));
    assert(puts.length === 3, `應 PUT 3 次，實際 ${puts.length}`);
    assert(puts[0].headers["Content-Range"] === "bytes 0-262143/614400", "第 1 塊區段應正確");
    assert(puts[2].headers["Content-Range"] === "bytes 524288-614399/614400", "最後一塊區段應正確");
  }),
  check("8. 未登入（無 token）上傳被擋", async () => {
    const calls = [];
    let message = "";
    try {
      await uploadReviewAttachment(makeFile(1024), "case-1", {
        ...baseDeps(calls),
        getIdToken: async () => null,
      });
    } catch (e) {
      message = e instanceof Error ? e.message : "";
    }
    assert(message.includes("請先登入"), `應提示先登入，實際：${message}`);
    assert(calls.length === 0, "未登入不應發出任何請求");
  }),
  check("9. 未設定 Supabase URL 時上傳被擋、訊息指明設定文件", async () => {
    const calls = [];
    let message = "";
    try {
      await uploadReviewAttachment(makeFile(1024), "case-1", {
        ...baseDeps(calls),
        supabaseUrl: "",
      });
    } catch (e) {
      message = e instanceof Error ? e.message : "";
    }
    assert(message.includes("尚未設定"), `應提示尚未設定，實際：${message}`);
    assert(message.includes("README"), "應指明設定文件");
  }),
  check("10. 超過 10MB 的檔案上傳被擋", async () => {
    const calls = [];
    let message = "";
    try {
      await uploadReviewAttachment(makeFile(10 * 1024 * 1024 + 1), "case-1", baseDeps(calls));
    } catch (e) {
      message = e instanceof Error ? e.message : "";
    }
    assert(message.includes("超過 10MB"), `應提示超過 10MB，實際：${message}`);
    assert(calls.length === 0, "超大檔不應發出任何請求");
  }),
  check("11. 空檔案上傳被擋", async () => {
    let message = "";
    try {
      await uploadReviewAttachment(makeFile(0), "case-1", baseDeps([]));
    } catch (e) {
      message = e instanceof Error ? e.message : "";
    }
    assert(message.includes("空檔案"), `應提示空檔案，實際：${message}`);
  }),
  check("12. 刪除附件呼叫 Edge Function delete、回傳 true", async () => {
    const calls = [];
    const ok = await deleteDriveAttachment("FILE1", baseDeps(calls));
    assert(ok === true, "刪除應回傳 true");
    const payload = JSON.parse(String(calls[0].body));
    assert(payload.action === "delete" && payload.driveFileId === "FILE1", "應傳 delete＋driveFileId");
  }),
  check("13. 下載連結由 Edge Function 簽發", async () => {
    const calls = [];
    const link = await getDriveAttachmentDownloadLink("FILE1", baseDeps(calls));
    assert(link === "https://drive.google.com/file/d/FILE1/view", "應回傳 webViewLink");
  }),
  check("14. addCaseAttachment 會存 driveFileId", () => {
    const item = {
      id: "case-1",
      status: "審核中",
      approvalSteps: [{ role: "組員審核" }],
      attachments: [],
      history: [],
    };
    const result = addCaseAttachment(
      item,
      { fileName: "a.pdf", fileUrl: "https://drive.google.com/file/d/FILE1/view", driveFileId: "FILE1", stepIndex: -1, action: "提出", size: 100, mimeType: "application/pdf" },
      { id: "9999", name: "提出人" },
    );
    assert(result.ok === true, "應加入成功");
    assert(result.reviewCase.attachments[0].driveFileId === "FILE1", "附件應存 driveFileId");
  }),
  check("15. normalizeReviewCase 讀回附件時保留 driveFileId", () => {
    const normalized = normalizeReviewCase("case-1", {
      kind: "制定",
      status: "審核中",
      attachments: [
        { id: "att-1", fileName: "a.pdf", fileUrl: "https://drive.google.com/file/d/FILE1/view", driveFileId: "FILE1", uploadedBy: "9999", uploadedAt: "2026-12-10", stepIndex: -1, action: "提出" },
      ],
    });
    assert(normalized.attachments.length === 1, "應讀回 1 個附件");
    assert(normalized.attachments[0].driveFileId === "FILE1", "讀回時應保留 driveFileId");
  }),
  check("16. 錯誤訊息為人話、不含 Firebase 原文", () => {
    const msg = reviewAttachmentUploadErrorMessage(new Error("網路中斷"));
    assert(msg === "網路中斷", "其他錯誤應保留原訊息");
    const fallback = reviewAttachmentUploadErrorMessage(null);
    assert(fallback.includes("Google Drive"), "預設訊息應提到 Google Drive");
    assert(!fallback.includes("storage/"), "不應再出現 storage 原文");
  }),
  check("17. Edge Function 來源檢查：resumable、驗證 token、讀 Secrets、無寫死金鑰", () => {
    const src = readFileSync(resolve(ROOT, "supabase/functions/drive-attachments/index.ts"), "utf-8");
    assert(src.includes("uploadType=resumable"), "應使用 resumable upload");
    assert(src.includes("securetoken@system.gserviceaccount.com"), "應以 Google JWKS 驗證 Firebase ID token（v1.89.77 起不再用 tokeninfo）");
    assert(!src.includes("tokeninfo?id_token"), "不應再打 tokeninfo 驗證（失敗原因無法區分，會把有效 token 誤判為過期）");
    assert(src.includes("GOOGLE_OAUTH_REFRESH_TOKEN"), "應讀 refresh token Secret");
    assert(src.includes("DRIVE_FOLDER_ID"), "應讀資料夾 ID Secret");
    assert(src.includes("create-session") && src.includes("complete") && src.includes("delete"), "應有四個動作");
    assert(!/AIza[0-9A-Za-z_-]{20}/.test(src), "不應有寫死的 API 金鑰");
    assert(!src.includes("firebase/storage") && !src.includes("uploadBytes"), "不應再用 Firebase Storage");
    const fnSrc = readFileSync(resolve(ROOT, "src/lib/reviewAttachments.ts"), "utf-8");
    assert(!fnSrc.includes("firebase/storage") && !fnSrc.includes("uploadBytes"), "前端不應再 import Firebase Storage");
    assert(fnSrc.includes("drive-attachments"), "前端應呼叫 drive-attachments");
  }),
  check("18. 版號為 1.89.76（package.json 與 src/version.ts 一致）", () => {
    const pkg = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf-8"));
    const versionSrc = readFileSync(resolve(ROOT, "src/version.ts"), "utf-8");
    assert(pkg.version === "1.89.76", `package.json 應為 1.89.76，實際 ${pkg.version}`);
    assert(versionSrc.includes('"1.89.76"'), "src/version.ts 應為 1.89.76");
  }),
];

for (const run of checks) await run;
console.log(`\n${pass} checks passed`);
