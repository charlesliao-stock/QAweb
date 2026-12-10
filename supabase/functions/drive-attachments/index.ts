// Supabase Edge Function：drive-attachments（v1.89.77）
// 附件改走「Supabase 做資料庫、Google Drive 做檔案儲存」。
// 做法（擁有者 OAuth＋resumable upload）：
//   create-session → 用擁有者的 refresh token 換 access token，向 Google 發起
//     resumable upload session，只回傳 session URI（uploadUrl），不收檔案本體
//     （Edge Function payload 上限 6MB，10MB 附件絕不能經過這裡轉發）。
//   前端直接用 session URI 分塊 PUT 到 Google，拿到檔案 id 後呼叫 complete。
//   complete → 確認檔案存在、設為「知道連結者可檢視」，回傳 webViewLink。
//   download-link → 回傳檔案的 webViewLink；delete → 刪除 Drive 上的檔案。
// 驗證（v1.89.77 起）：每個動作都要帶 Firebase ID token（前端登入者的 token），
//   這裡用 Google 公開金鑰 JWKS 在本地驗 RS256 簽章，再檢查 aud／iss／exp。
//   v1.89.76 用 Google tokeninfo 驗簽：每次請求都要對外打一通 tokeninfo，
//   tokeninfo 一出錯（非 200、逾時、限流）就靜默回 false、handler 一律回 401
//   「登入已過期」——token 本身有效也會被誤判，Logs 完全看不出原因。
//   本版起不用 tokeninfo：簽章在本地驗，JWKS 抓不到時回 502（服務連線問題，
//   不是登入已過期）；每種失敗各有錯誤代碼與 log，絕不把 token 印進 log。
//   也不用 Supabase 自己的 JWT secret 驗 Firebase token（兩邊簽發者不同）。
// Secrets（Supabase Dashboard → Edge Functions → Secrets 設定，絕不進 repo）：
//   GOOGLE_OAUTH_CLIENT_ID、GOOGLE_OAUTH_CLIENT_SECRET、
//   GOOGLE_OAUTH_REFRESH_TOKEN、DRIVE_FOLDER_ID、FIREBASE_PROJECT_ID
// 部署：Supabase Dashboard → Edge Functions → 新增，貼上本檔部署（不用 CLI）。
//   注意：改程式不會自動生效，改版後務必在 Dashboard 用本檔重新部署一次。
// Secrets（Supabase Dashboard → Edge Functions → Secrets 設定，絕不進 repo）：
//   GOOGLE_OAUTH_CLIENT_ID、GOOGLE_OAUTH_CLIENT_SECRET、
//   GOOGLE_OAUTH_REFRESH_TOKEN、DRIVE_FOLDER_ID、FIREBASE_PROJECT_ID
// 部署：Supabase Dashboard → Edge Functions → 新增，貼上本檔部署（不用 CLI）。
// 檔案歸屬為擁有者的個人 Google Drive；分享為「知道連結者可檢視」，連結只放
// 在案件頁面裡、靠案件權限間接保護（詳見同目錄 README.md）。

const ALLOWED_ORIGINS = new Set([
  "https://nurseboard-492316.web.app",
  "https://charlesliao-stock.github.io",
  "http://localhost:5173",
  "http://localhost:4173",
]);

function corsHeaders(origin: string | null): Record<string, string> {
  const allow = origin && ALLOWED_ORIGINS.has(origin) ? origin : "";
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Headers": "authorization, content-type, apikey",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  };
}

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
  origin: string | null,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders(origin) },
  });
}

function errorResponse(
  status: number,
  code: string,
  message: string,
  origin: string | null,
): Response {
  return jsonResponse({ error: code, message }, status, origin);
}

/** Firebase ID token 簽發者的 Google 公開金鑰（JWKS）。 */
const FIREBASE_JWKS_URL =
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
/** JWKS 快取 1 小時（Google 會輪換金鑰，快取過久會驗不過新 token；kid 找不到時會強制重抓一次）。 */
const JWKS_CACHE_TTL_MS = 60 * 60 * 1000;

type TokenVerifyErrorCode =
  | "missing_token"
  | "malformed_token"
  | "jwks_unavailable"
  | "invalid_signature"
  | "wrong_audience"
  | "wrong_issuer"
  | "token_expired";

type TokenVerifyResult =
  | { ok: true; uid: string }
  | { ok: false; code: TokenVerifyErrorCode; status: number; message: string };

const TOKEN_VERIFY_MESSAGES: Record<TokenVerifyErrorCode, { status: number; message: string }> = {
  missing_token: { status: 401, message: "尚未登入，請先登入再上傳附件。" },
  malformed_token: { status: 401, message: "登入狀態無效，請重新登入後再試。" },
  invalid_signature: { status: 401, message: "登入狀態無效，請重新登入後再試。" },
  wrong_audience: { status: 401, message: "登入狀態無效（非本站帳號），請重新登入後再試。" },
  wrong_issuer: { status: 401, message: "登入狀態無效，請重新登入後再試。" },
  token_expired: { status: 401, message: "登入已過期，請重新登入後再試。" },
  // 上游連線問題絕不是「登入已過期」：回 502，讓前端顯示服務連線問題。
  jwks_unavailable: {
    status: 502,
    message: "附件服務暫時無法確認登入狀態（無法取得 Google 驗證金鑰），請稍後再試；不是登入已過期，重新登入沒有用。",
  },
};

/** 驗證失敗：記 log（只記原因代碼與非敏感細節，絕不印 token 本身）。 */
function verifyFail(code: TokenVerifyErrorCode, detail?: string): TokenVerifyResult {
  const { status, message } = TOKEN_VERIFY_MESSAGES[code];
  console.error(
    `[drive-attachments] verify Firebase ID token failed: ${code}${detail ? ` (${detail})` : ""}`,
  );
  return { ok: false, code, status, message };
}

function base64UrlDecode(input: string): Uint8Array {
  const base64 = input.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function decodeJwtPart(part: string): Record<string, unknown> | null {
  try {
    const json = new TextDecoder().decode(base64UrlDecode(part));
    const value: unknown = JSON.parse(json);
    if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
    return value as Record<string, unknown>;
  } catch {
    return null;
  }
}

let cachedJwks: { keys: Array<Record<string, unknown>>; fetchedAt: number } | null = null;
let jwksInflight: Promise<Array<Record<string, unknown>> | null> | null = null;

async function fetchJwks(): Promise<Array<Record<string, unknown>> | null> {
  try {
    const res = await fetch(FIREBASE_JWKS_URL);
    if (!res.ok) {
      console.error(`[drive-attachments] fetch JWKS failed: HTTP ${res.status}`);
      return null;
    }
    const doc = (await res.json()) as { keys?: unknown };
    if (!Array.isArray(doc.keys)) {
      console.error("[drive-attachments] fetch JWKS failed: keys 不是陣列");
      return null;
    }
    return doc.keys as Array<Record<string, unknown>>;
  } catch (cause) {
    console.error(
      `[drive-attachments] fetch JWKS failed: ${cause instanceof Error ? cause.message : String(cause)}`,
    );
    return null;
  }
}

async function getJwks(forceRefresh: boolean): Promise<Array<Record<string, unknown>> | null> {
  if (!forceRefresh && cachedJwks && Date.now() - cachedJwks.fetchedAt < JWKS_CACHE_TTL_MS) {
    return cachedJwks.keys;
  }
  if (!jwksInflight) {
    jwksInflight = fetchJwks().then((keys) => {
      if (keys) cachedJwks = { keys, fetchedAt: Date.now() };
      return keys;
    }).finally(() => {
      jwksInflight = null;
    });
  }
  return await jwksInflight;
}

/**
 * 用 Google 公開金鑰 JWKS 驗證 Firebase ID token：先驗 RS256 簽章（簽章不過，
 * payload 的聲明一個字都不能信），再檢查 exp／aud／iss／sub。
 * 每種失敗回各自的錯誤代碼，JWKS 抓不到回 502、不冒充 401 過期。
 */
async function verifyFirebaseIdToken(
  token: string,
  projectId: string,
): Promise<TokenVerifyResult> {
  const parts = token.split(".");
  if (parts.length !== 3 || parts.some((p) => !p)) {
    return verifyFail("malformed_token", "JWT 不是三段式");
  }
  const [headerB64, payloadB64, signatureB64] = parts;
  const header = decodeJwtPart(headerB64);
  const payload = decodeJwtPart(payloadB64);
  if (!header || !payload) {
    return verifyFail("malformed_token", "header／payload 解不開");
  }
  if (header.alg !== "RS256") {
    return verifyFail("malformed_token", `alg 不是 RS256（${String(header.alg ?? "")}）`);
  }
  const kid = typeof header.kid === "string" ? header.kid : "";
  if (!kid) return verifyFail("malformed_token", "缺少 kid");
  let signature: Uint8Array;
  try {
    signature = base64UrlDecode(signatureB64);
  } catch {
    return verifyFail("malformed_token", "簽章解不開");
  }

  // 簽章驗證（Google 公開金鑰 JWKS，本地驗、不再打 tokeninfo）。
  let keys = await getJwks(false);
  if (!keys) return verifyFail("jwks_unavailable", "抓不到 JWKS");
  let jwk = keys.find((k) => k.kid === kid);
  if (!jwk) {
    // 金鑰可能剛輪換：強制重抓一次，再找不到就是簽章用的金鑰不對。
    keys = await getJwks(true);
    if (!keys) return verifyFail("jwks_unavailable", "重抓 JWKS 失敗");
    jwk = keys.find((k) => k.kid === kid);
    if (!jwk) return verifyFail("invalid_signature", `kid 不在 JWKS（${kid}）`);
  }
  let valid = false;
  try {
    const key = await crypto.subtle.importKey(
      "jwk",
      jwk as unknown as JsonWebKey,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    valid = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      key,
      signature,
      new TextEncoder().encode(`${headerB64}.${payloadB64}`),
    );
  } catch (cause) {
    return verifyFail(
      "invalid_signature",
      `金鑰匯入／驗簽出錯：${cause instanceof Error ? cause.message : String(cause)}`,
    );
  }
  if (!valid) return verifyFail("invalid_signature", "簽章不符");

  // 聲明檢查（簽章已驗過，payload 可信）。
  const exp = Number(payload.exp ?? NaN);
  if (!Number.isFinite(exp)) return verifyFail("malformed_token", "缺少 exp");
  if (exp * 1000 <= Date.now()) {
    return verifyFail("token_expired", `exp=${new Date(exp * 1000).toISOString()}`);
  }
  if (payload.aud !== projectId) {
    return verifyFail("wrong_audience", `aud=${String(payload.aud ?? "")}`);
  }
  const expectedIss = `https://securetoken.google.com/${projectId}`;
  if (payload.iss !== expectedIss) {
    return verifyFail("wrong_issuer", `iss=${String(payload.iss ?? "")}`);
  }
  const uid = typeof payload.sub === "string" ? payload.sub : "";
  if (!uid) return verifyFail("malformed_token", "缺少 sub");
  return { ok: true, uid };
}

/** 用 refresh token 換 Drive access token。 */
async function getDriveAccessToken(env: Record<string, string>): Promise<string> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: env.GOOGLE_OAUTH_CLIENT_ID ?? "",
      client_secret: env.GOOGLE_OAUTH_CLIENT_SECRET ?? "",
      refresh_token: env.GOOGLE_OAUTH_REFRESH_TOKEN ?? "",
    }),
  });
  if (!res.ok) {
    throw new Error("drive_auth_failed");
  }
  const data = (await res.json()) as Record<string, unknown>;
  if (typeof data.access_token !== "string" || !data.access_token) {
    throw new Error("drive_auth_failed");
  }
  return data.access_token;
}

async function driveFetch(
  accessToken: string,
  url: string,
  init: RequestInit,
): Promise<Response> {
  return await fetch(url, {
    ...init,
    headers: {
      ...(init.headers as Record<string, string> | undefined),
      Authorization: `Bearer ${accessToken}`,
    },
  });
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(origin) });
  }
  if (req.method !== "POST") {
    return errorResponse(405, "method_not_allowed", "只接受 POST。", origin);
  }

  const env = Deno.env.toObject() as Record<string, string>;
  const projectId = env.FIREBASE_PROJECT_ID ?? "";
  const folderId = env.DRIVE_FOLDER_ID ?? "";
  if (
    !env.GOOGLE_OAUTH_CLIENT_ID ||
    !env.GOOGLE_OAUTH_CLIENT_SECRET ||
    !env.GOOGLE_OAUTH_REFRESH_TOKEN ||
    !folderId ||
    !projectId
  ) {
    return errorResponse(
      403,
      "drive_not_configured",
      "Google Drive 附件服務尚未設定完成（缺少授權或資料夾設定）。",
      origin,
    );
  }

  // 驗證登入者（Firebase ID token，Bearer；失敗原因各有代碼，不再全算過期）。
  const authHeader = req.headers.get("Authorization") ?? "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) {
    console.error("[drive-attachments] verify Firebase ID token failed: missing_token");
    return errorResponse(
      TOKEN_VERIFY_MESSAGES.missing_token.status,
      "missing_token",
      TOKEN_VERIFY_MESSAGES.missing_token.message,
      origin,
    );
  }
  const verified = await verifyFirebaseIdToken(token, projectId);
  if (!verified.ok) {
    return errorResponse(verified.status, verified.code, verified.message, origin);
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return errorResponse(400, "bad_request", "請求內容無法解析。", origin);
  }
  const action = typeof body.action === "string" ? body.action : "";
  const driveFileId = typeof body.driveFileId === "string" ? body.driveFileId : "";

  let accessToken: string;
  try {
    accessToken = await getDriveAccessToken(env);
  } catch {
    return errorResponse(
      403,
      "drive_auth_failed",
      "Google Drive 授權已失效，請管理員重新授權取得 refresh token。",
      origin,
    );
  }

  try {
    if (action === "create-session") {
      const fileName = typeof body.fileName === "string" ? body.fileName : "";
      const mimeType =
        typeof body.mimeType === "string" && body.mimeType
          ? body.mimeType
          : "application/octet-stream";
      const size = Number(body.size ?? 0);
      if (!fileName || !Number.isFinite(size) || size <= 0 || size > 10 * 1024 * 1024) {
        return errorResponse(400, "bad_request", "檔案名稱或大小不正確（單檔上限 10MB）。", origin);
      }
      const requestHeaders: Record<string, string> = {
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": mimeType,
        "X-Upload-Content-Length": String(size),
      };
      // Google binds resumable-session CORS to the Origin used at session creation.
      // Forward only origins already allowed by this function's CORS allowlist.
      if (origin && ALLOWED_ORIGINS.has(origin)) requestHeaders.Origin = origin;
      const res = await driveFetch(
        accessToken,
        "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable",
        {
          method: "POST",
          headers: requestHeaders,
          body: JSON.stringify({
            name: fileName,
            mimeType,
            parents: [folderId],
          }),
        },
      );
      if (!res.ok) {
        return errorResponse(502, "drive_upload_failed", "Google Drive 無法建立上傳位置，請稍後再試。", origin);
      }
      const uploadUrl = res.headers.get("Location") ?? "";
      if (!uploadUrl) {
        return errorResponse(502, "drive_upload_failed", "Google Drive 未回傳上傳位置，請稍後再試。", origin);
      }
      return jsonResponse({ uploadUrl }, 200, origin);
    }

    if (action === "complete" || action === "download-link") {
      if (!driveFileId) {
        return errorResponse(400, "bad_request", "缺少檔案編號。", origin);
      }
      if (action === "complete") {
        // 設為「知道連結者可檢視」（連結只放在案件頁面裡、靠案件權限間接保護）。
        await driveFetch(
          accessToken,
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFileId)}/permissions`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ role: "reader", type: "anyone" }),
          },
        );
      }
      const meta = await driveFetch(
        accessToken,
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFileId)}?fields=id,name,webViewLink`,
        { method: "GET" },
      );
      if (!meta.ok) {
        return errorResponse(404, "drive_file_not_found", "Google Drive 上找不到這個附件。", origin);
      }
      const file = (await meta.json()) as Record<string, unknown>;
      return jsonResponse(
        {
          driveFileId: file.id ?? driveFileId,
          fileName: file.name ?? "",
          webViewLink: file.webViewLink ?? "",
        },
        200,
        origin,
      );
    }

    if (action === "delete") {
      if (!driveFileId) {
        return errorResponse(400, "bad_request", "缺少檔案編號。", origin);
      }
      const res = await driveFetch(
        accessToken,
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFileId)}`,
        { method: "DELETE" },
      );
      if (!res.ok && res.status !== 404) {
        return errorResponse(502, "drive_delete_failed", "Google Drive 刪除附件失敗，請稍後再試。", origin);
      }
      return jsonResponse({ deleted: true }, 200, origin);
    }

    return errorResponse(400, "bad_request", "不支援的操作。", origin);
  } catch {
    return errorResponse(502, "drive_error", "Google Drive 服務暫時無法使用，請稍後再試。", origin);
  }
});
