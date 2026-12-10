/**
 * v1.89.77：Edge Function drive-attachments 驗 Firebase ID token 回 401 的修復。
 * - 舊版用 Google tokeninfo 驗簽：tokeninfo 一出錯（非 200、逾時、限流）就靜默回
 *   false、handler 一律回 401「登入已過期」——token 本身有效也會被擋，Logs 完全
 *   看不出原因（2026-12-10 實測：aud／iss／exp 都對的 token 照樣 401）。
 * - 新版用 Google 公開金鑰 JWKS 在本地驗 RS256 簽章，再檢查 exp／aud／iss／sub；
 *   每種失敗各有錯誤代碼與 log，JWKS 抓不到回 502（服務連線問題，不是登入已過期）。
 * - 前端配合：401 只在 token_expired 時顯示「登入已過期」，其餘顯示「登入狀態無效」；
 *   jwks_unavailable 顯示服務連線問題、不叫使用者重新登入。
 * - 驗法：用合成 RSA 金鑰簽假 JWT，mock fetch（JWKS／Google token／resumable），
 *   直接呼叫 Edge Function 的 handler（Deno.serve 攔截）；不碰真實金鑰與真實服務。
 *
 * 用法：node scripts/test-v1.89.77-drive-token-verify.mjs
 */
import { buildSync } from "esbuild";
import { createRequire } from "node:module";
import { generateKeyPairSync, sign } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const PROJECT = "nurseboard-492316";
const JWKS_URL =
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

let pass = 0;
const checks = [];
function check(name, fn) {
  // 循序執行：各 check 共用 globalThis.Deno／fetch（Edge Function 攔截用），
  // 不能像舊測試那樣一建好就同時起跑，否則會互相蓋掉對方的 mock。
  checks.push(async () => {
    try {
      await fn();
      pass += 1;
      console.log(`ok - ${name}`);
    } catch (cause) {
      console.log(`FAIL - ${name}: ${cause instanceof Error ? cause.message : cause}`);
      process.exitCode = 1;
    }
  });
}
function assert(condition, message) {
  if (!condition) throw new Error(message);
}

// ---- 合成 RSA 金鑰與假 JWT（只用於測試，絕非真實金鑰） ----
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const { privateKey: otherPrivateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const JWKS_KEY = {
  ...publicKey.export({ format: "jwk" }),
  kid: "test-kid-1",
  alg: "RS256",
  use: "sig",
};
function b64url(input) {
  return Buffer.from(input).toString("base64url");
}
function makeToken(options = {}) {
  const {
    kid = "test-kid-1",
    alg = "RS256",
    aud = PROJECT,
    iss = `https://securetoken.google.com/${PROJECT}`,
    exp = Math.floor(Date.now() / 1000) + 3600,
    sub = "user-1",
    signKey = privateKey,
  } = options;
  const header = { alg, typ: "JWT", kid };
  const payload = { aud, iss, exp, sub, iat: Math.floor(Date.now() / 1000) - 60, auth_time: Math.floor(Date.now() / 1000) - 60 };
  const data = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  const sig = sign(null, Buffer.from(data), signKey);
  return `${data}.${sig.toString("base64url")}`;
}

// ---- 載入 Edge Function：攔截 Deno.serve 取 handler，mock 全域 fetch ----
const originalFetch = globalThis.fetch;
const originalDeno = globalThis.Deno;
let loadSeq = 0;
function loadFunction(jwksBehavior = "ok") {
  const n = ++loadSeq;
  const outfile = `/tmp/drive-token-verify-77-${n}.cjs`;
  buildSync({
    entryPoints: [resolve(ROOT, "supabase/functions/drive-attachments/index.ts")],
    bundle: true,
    format: "cjs",
    platform: "node",
    outfile,
    logLevel: "silent",
  });
  let captured = null;
  const env = {
    GOOGLE_OAUTH_CLIENT_ID: "test-client",
    GOOGLE_OAUTH_CLIENT_SECRET: "test-secret",
    GOOGLE_OAUTH_REFRESH_TOKEN: "test-refresh",
    DRIVE_FOLDER_ID: "test-folder",
    FIREBASE_PROJECT_ID: PROJECT,
  };
  const state = { jwksCalls: 0, fetchCalls: [] };
  globalThis.Deno = {
    serve: (handler) => {
      captured = handler;
    },
    env: { toObject: () => ({ ...env }) },
  };
  globalThis.fetch = async (url) => {
    const u = String(url);
    state.fetchCalls.push(u);
    if (u === JWKS_URL) {
      state.jwksCalls += 1;
      if (jwksBehavior === "fail500") {
        return new Response(JSON.stringify({ error: "boom" }), { status: 500 });
      }
      if (jwksBehavior === "throw") throw new Error("network down");
      return new Response(JSON.stringify({ keys: [JWKS_KEY] }), { status: 200 });
    }
    if (u === "https://oauth2.googleapis.com/token") {
      return new Response(JSON.stringify({ access_token: "ya29.test", expires_in: 3600 }), { status: 200 });
    }
    if (u.startsWith("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable")) {
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { Location: "https://upload.example/session-1" },
      });
    }
    return new Response(JSON.stringify({ error: "not_found" }), { status: 404 });
  };
  createRequire(import.meta.url)(outfile);
  if (typeof captured !== "function") throw new Error("Edge Function 未呼叫 Deno.serve");
  return { handler: captured, state };
}

async function callCreateSession(handler, token) {
  const headers = { "Content-Type": "application/json" };
  if (token !== null) headers.Authorization = `Bearer ${token}`;
  const req = new Request("https://xyz.supabase.co/functions/v1/drive-attachments", {
    method: "POST",
    headers,
    body: JSON.stringify({
      action: "create-session",
      fileName: "case-1-1-a.pdf",
      mimeType: "application/pdf",
      size: 1024,
    }),
  });
  const res = await handler(req);
  let data = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }
  return { status: res.status, data };
}

// ---- 前端 bundle（沿用 v1.89.76 的做法，只測錯誤對應） ----
writeFileSync(
  "/tmp/drive-token-verify-77-entry.ts",
  `export { uploadReviewAttachment } from ${JSON.stringify(resolve(ROOT, "src/lib/reviewAttachments.ts"))};\n`,
);
buildSync({
  entryPoints: ["/tmp/drive-token-verify-77-entry.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/drive-token-verify-77-frontend.cjs",
  logLevel: "silent",
  loader: { ".css": "empty" },
  jsx: "automatic",
  define: { "import.meta.env": "{}" },
});
const { uploadReviewAttachment } = createRequire("/tmp/drive-token-verify-77-frontend.cjs")(
  "/tmp/drive-token-verify-77-frontend.cjs",
);
const makeFile = (bytes, name = "測試教材.pdf") =>
  new File([new Uint8Array(bytes)], name, { type: "application/pdf" });
async function uploadExpectingError(status, code) {
  const deps = {
    fetchImpl: async (url) => {
      if (String(url).includes("/functions/v1/drive-attachments")) {
        return new Response(JSON.stringify({ error: code, message: "server msg" }), { status });
      }
      return new Response(JSON.stringify({ error: "not_found" }), { status: 404 });
    },
    getIdToken: async () => "fake-token",
    supabaseUrl: "https://xyz.supabase.co",
  };
  let message = "";
  try {
    await uploadReviewAttachment(makeFile(1024), "case-1", deps);
  } catch (e) {
    message = e instanceof Error ? e.message : "";
  }
  return message;
}

check("1. 有效 token（aud／iss／exp 都對、簽章真）：create-session 200＋回 uploadUrl", async () => {
    const { handler } = loadFunction("ok");
    const { status, data } = await callCreateSession(handler, makeToken());
    assert(status === 200, `應為 200，實際 ${status}：${JSON.stringify(data)}`);
    assert(data.uploadUrl === "https://upload.example/session-1", "應回傳 resumable session URI");
  });
check("2. JWKS 有快取：同一 handler 第二次呼叫不再抓 JWKS", async () => {
    const { handler, state } = loadFunction("ok");
    await callCreateSession(handler, makeToken());
    await callCreateSession(handler, makeToken());
    assert(state.jwksCalls === 1, `JWKS 應只抓 1 次，實際 ${state.jwksCalls} 次`);
  });
check("3. aud 錯：401 wrong_audience、不顯示「已過期」", async () => {
    const { handler } = loadFunction("ok");
    const { status, data } = await callCreateSession(handler, makeToken({ aud: "other-project" }));
    assert(status === 401, `應為 401，實際 ${status}`);
    assert(data.error === "wrong_audience", `錯誤代碼應為 wrong_audience，實際 ${data.error}`);
    assert(!String(data.message ?? "").includes("已過期"), "aud 錯不應顯示已過期");
  });
check("4. iss 錯：401 wrong_issuer", async () => {
    const { handler } = loadFunction("ok");
    const { status, data } = await callCreateSession(
      handler,
      makeToken({ iss: "https://accounts.google.com" }),
    );
    assert(status === 401, `應為 401，實際 ${status}`);
    assert(data.error === "wrong_issuer", `錯誤代碼應為 wrong_issuer，實際 ${data.error}`);
  });
check("5. 已過期：401 token_expired、訊息說登入已過期", async () => {
    const { handler } = loadFunction("ok");
    const { status, data } = await callCreateSession(
      handler,
      makeToken({ exp: Math.floor(Date.now() / 1000) - 60 }),
    );
    assert(status === 401, `應為 401，實際 ${status}`);
    assert(data.error === "token_expired", `錯誤代碼應為 token_expired，實際 ${data.error}`);
    assert(String(data.message ?? "").includes("已過期"), "過期應顯示已過期");
  });
check("6. 簽章假（另一把私鑰簽、kid 相同）：401 invalid_signature", async () => {
    const { handler } = loadFunction("ok");
    const { status, data } = await callCreateSession(handler, makeToken({ signKey: otherPrivateKey }));
    assert(status === 401, `應為 401，實際 ${status}`);
    assert(data.error === "invalid_signature", `錯誤代碼應為 invalid_signature，實際 ${data.error}`);
    assert(!String(data.message ?? "").includes("已過期"), "簽章假不應顯示已過期");
  });
check("7. kid 不在 JWKS：401 invalid_signature，且有強制重抓一次 JWKS", async () => {
    const { handler, state } = loadFunction("ok");
    const { status, data } = await callCreateSession(handler, makeToken({ kid: "unknown-kid" }));
    assert(status === 401, `應為 401，實際 ${status}`);
    assert(data.error === "invalid_signature", `錯誤代碼應為 invalid_signature，實際 ${data.error}`);
    assert(state.jwksCalls === 2, `kid 找不到應重抓 JWKS，實際抓 ${state.jwksCalls} 次`);
  });
check("8. JWKS 回 500：502 jwks_unavailable、不是 401", async () => {
    const { handler } = loadFunction("fail500");
    const { status, data } = await callCreateSession(handler, makeToken());
    assert(status === 502, `應為 502，實際 ${status}`);
    assert(data.error === "jwks_unavailable", `錯誤代碼應為 jwks_unavailable，實際 ${data.error}`);
    assert(String(data.message ?? "").includes("不是登入已過期"), "應明說不是登入已過期");
  });
check("9. JWKS 連線失敗（fetch 丟錯）：502 jwks_unavailable、不是 401", async () => {
    const { handler } = loadFunction("throw");
    const { status, data } = await callCreateSession(handler, makeToken());
    assert(status === 502, `應為 502，實際 ${status}`);
    assert(data.error === "jwks_unavailable", `錯誤代碼應為 jwks_unavailable，實際 ${data.error}`);
  });
check("10. 缺 Authorization header：401 missing_token", async () => {
    const { handler } = loadFunction("ok");
    const { status, data } = await callCreateSession(handler, null);
    assert(status === 401, `應為 401，實際 ${status}`);
    assert(data.error === "missing_token", `錯誤代碼應為 missing_token，實際 ${data.error}`);
  });
check("11. 格式不對（兩段／alg=none／空簽章）：401 malformed_token", async () => {
    const { handler } = loadFunction("ok");
    const twoPart = await callCreateSession(handler, "abc.def");
    assert(twoPart.status === 401 && twoPart.data.error === "malformed_token", `兩段 token 應為 malformed_token，實際 ${JSON.stringify(twoPart.data)}`);
    const noneAlg = await callCreateSession(handler, makeToken({ alg: "none" }));
    assert(noneAlg.status === 401 && noneAlg.data.error === "malformed_token", `alg=none 應為 malformed_token，實際 ${JSON.stringify(noneAlg.data)}`);
    const good = makeToken();
    const emptySig = await callCreateSession(handler, good.split(".").slice(0, 2).join(".") + ".");
    assert(emptySig.status === 401 && emptySig.data.error === "malformed_token", `空簽章應為 malformed_token，實際 ${JSON.stringify(emptySig.data)}`);
  });
check("12. 前端：token_expired 顯示登入已過期；wrong_audience／missing_token 顯示登入狀態無效、不顯示已過期", async () => {
    const expired = await uploadExpectingError(401, "token_expired");
    assert(expired.includes("登入已過期"), `過期應顯示登入已過期，實際：${expired}`);
    const wrongAud = await uploadExpectingError(401, "wrong_audience");
    assert(wrongAud.includes("登入狀態無效"), `aud 錯應顯示登入狀態無效，實際：${wrongAud}`);
    assert(!wrongAud.includes("已過期"), "aud 錯不應顯示已過期");
    const missing = await uploadExpectingError(401, "missing_token");
    assert(missing.includes("登入狀態無效"), `缺 token 應顯示登入狀態無效，實際：${missing}`);
  });
check("13. 前端：jwks_unavailable 顯示服務連線問題、不叫使用者重新登入", async () => {
    const msg = await uploadExpectingError(502, "jwks_unavailable");
    assert(msg.includes("暫時無法確認登入狀態"), `應顯示暫時無法確認登入狀態，實際：${msg}`);
    assert(msg.includes("不是登入已過期"), "應明說不是登入已過期");
  });
check("14. 來源檢查：JWKS＋RS256 驗簽、無 tokeninfo、失敗有 log 且不印 token、不用 Supabase JWT secret", () => {
    const src = readFileSync(resolve(ROOT, "supabase/functions/drive-attachments/index.ts"), "utf-8");
    assert(src.includes("securetoken@system.gserviceaccount.com"), "應抓 Google JWKS");
    assert(src.includes("RSASSA-PKCS1-v1_5"), "應驗 RS256 簽章");
    assert(src.includes("jwks_unavailable"), "應有 JWKS 失敗代碼");
    assert(!src.includes("tokeninfo?id_token"), "不應再打 tokeninfo 驗證（失敗原因無法區分，會把有效 token 誤判為過期）");
    assert(!src.includes("oauth2.googleapis.com/tokeninfo"), "不應再呼叫 tokeninfo 端點");
    assert(src.includes("verify Firebase ID token failed"), "驗證失敗應記 log");
    assert(!src.includes("${token}"), "log 不應印 token 本身");
    assert(!src.includes("SUPABASE_JWT_SECRET") && !src.includes("service_role"), "不應用 Supabase JWT secret 驗 Firebase token");
    const fnSrc = readFileSync(resolve(ROOT, "src/lib/reviewAttachments.ts"), "utf-8");
    assert(fnSrc.includes("jwks_unavailable"), "前端應對應 jwks_unavailable");
    assert(fnSrc.includes("token_expired"), "前端應區分 token_expired");
  });
check("15. 版號為 1.89.77（package.json 與 src/version.ts 一致）", () => {
    const pkg = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf-8"));
    const versionSrc = readFileSync(resolve(ROOT, "src/version.ts"), "utf-8");
    assert(pkg.version === "1.89.77", `package.json 應為 1.89.77，實際 ${pkg.version}`);
    assert(versionSrc.includes('"1.89.77"'), "src/version.ts 應為 1.89.77");
  });

for (const run of checks) await run();
globalThis.fetch = originalFetch;
if (originalDeno === undefined) delete globalThis.Deno;
else globalThis.Deno = originalDeno;
console.log(`\n${pass} checks passed`);
