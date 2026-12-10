// Supabase Edge Function：drive-attachments（v1.89.76）
// 附件改走「Supabase 做資料庫、Google Drive 做檔案儲存」。
// 做法（擁有者 OAuth＋resumable upload）：
//   create-session → 用擁有者的 refresh token 換 access token，向 Google 發起
//     resumable upload session，只回傳 session URI（uploadUrl），不收檔案本體
//     （Edge Function payload 上限 6MB，10MB 附件絕不能經過這裡轉發）。
//   前端直接用 session URI 分塊 PUT 到 Google，拿到檔案 id 後呼叫 complete。
//   complete → 確認檔案存在、設為「知道連結者可檢視」，回傳 webViewLink。
//   download-link → 回傳檔案的 webViewLink；delete → 刪除 Drive 上的檔案。
// 驗證：每個動作都要帶 Firebase ID token（前端登入者的 token），這裡用
//   Google tokeninfo 驗簽（aud 須等於 FIREBASE_PROJECT_ID、未過期）；未登入擋下。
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

/** 用 Google tokeninfo 驗證 Firebase ID token（aud＝專案 id、未過期）。 */
async function verifyFirebaseIdToken(
  token: string,
  projectId: string,
): Promise<boolean> {
  try {
    const res = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(token)}`,
    );
    if (!res.ok) return false;
    const info = (await res.json()) as Record<string, unknown>;
    const exp = Number(info.exp ?? 0);
    if (!info.aud || info.aud !== projectId) return false;
    if (!exp || exp * 1000 <= Date.now()) return false;
    const iss = String(info.iss ?? "");
    if (!iss.includes("securetoken.google.com")) return false;
    return true;
  } catch {
    return false;
  }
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

  // 驗證登入者（Firebase ID token，Bearer）。
  const authHeader = req.headers.get("Authorization") ?? "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  if (!token || !(await verifyFirebaseIdToken(token, projectId))) {
    return errorResponse(401, "unauthorized", "尚未登入或登入已過期。", origin);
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
      const res = await driveFetch(
        accessToken,
        "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json; charset=UTF-8",
            "X-Upload-Content-Type": mimeType,
            "X-Upload-Content-Length": String(size),
          },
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
