/**
 * 審查表案附件上傳（v1.89.76：改走「Supabase 做資料庫、Google Drive 做檔案儲存」）：
 * - Firebase Storage 自 2026-02-03 起要 Blaze 才能用，Spark 專案建不了 bucket，
 *   附件送出時必然報 storage/unknown；本版起不再用 Firebase Storage。
 * - 上傳路徑：前端 → Supabase Edge Function `drive-attachments`
 *  （發起 resumable upload session）→ 前端直接用 session URI 分塊上傳到 Google
 *   → Edge Function 完成回報（設「知道連結者可檢視」＋回傳 webViewLink）。
 *   Edge Function payload 上限 6MB，檔案本身絕不經過 Edge Function 轉發。
 * - 檔案歸屬：擁有者（系統管理員）的個人 Google Drive（Gemini Pro 5TB），
 *   資料庫只存 driveFileId＋webViewLink；分享實務上為「知道連結者可檢視」，
 *   連結只放在案件頁面裡、靠案件權限間接保護（見
 *   supabase/functions/drive-attachments/README.md）。
 * - 單檔上限 10MB 維持不變。簽名圖不走這裡（canvas data URL 直接存案件）。
 * - 金鑰（OAuth refresh token 等）只放在 Edge Function Secrets，絕不進前端、絕不進 repo。
 * - 站內公告內文（buildCaseAnnouncement）與 v1.89.45 相同，見檔尾。
 */
import { getFirebaseAuth } from "./firebase";
import type { ReviewCase } from "./reviewCases";

/** 單檔上限 10MB。 */
export const MAX_REVIEW_ATTACHMENT_SIZE = 10 * 1024 * 1024;

/** Resumable upload 分塊大小：Google 要求 chunk 為 256KB 的倍數。 */
export const DRIVE_UPLOAD_CHUNK_SIZE = 256 * 1024;

/** Edge Function 名稱（Supabase Dashboard 部署，見 README）。 */
export const DRIVE_ATTACHMENTS_FUNCTION = "drive-attachments";

const env = import.meta.env as Record<string, string | undefined>;
const SUPABASE_URL = (env.VITE_SUPABASE_URL ?? "").replace(/\/+$/, "");

export interface DriveAttachmentDeps {
  fetchImpl?: typeof fetch;
  /** 回傳登入者的 Firebase ID token；未登入回 null。測試時可注入。 */
  getIdToken?: () => Promise<string | null>;
  supabaseUrl?: string;
}

export interface DriveAttachmentUploadResult {
  fileName: string;
  fileUrl: string;
  driveFileId: string;
  size: number;
  mimeType: string;
}

async function defaultIdToken(): Promise<string | null> {
  try {
    const user = getFirebaseAuth().currentUser;
    if (!user) return null;
    return await user.getIdToken();
  } catch {
    return null;
  }
}

/** Drive 檔名：案件編號＋時間戳＋清洗後原檔名（Drive 是扁平結構，檔名帶案件編號以便辨識）。 */
export function reviewAttachmentDriveFileName(caseId: string, fileName: string): string {
  const safe = fileName.replace(/[\\/:*?"<>|#%]/g, "_").slice(0, 120) || "未命名檔案";
  return `${caseId.trim()}-${Date.now()}-${safe}`;
}

/** 依檔案大小切分 resumable 上傳區段（[start, end)，end 為不含）。 */
export function driveUploadChunkRanges(
  fileSize: number,
  chunkSize: number = DRIVE_UPLOAD_CHUNK_SIZE,
): Array<{ start: number; end: number }> {
  const ranges: Array<{ start: number; end: number }> = [];
  if (fileSize <= 0) return ranges;
  for (let start = 0; start < fileSize; start += chunkSize) {
    ranges.push({ start, end: Math.min(start + chunkSize, fileSize) });
  }
  return ranges;
}

function driveFunctionUrl(deps: DriveAttachmentDeps): string {
  const base = (deps.supabaseUrl ?? SUPABASE_URL).replace(/\/+$/, "");
  if (!base) {
    throw new Error(
      "附件上傳功能尚未設定：Google Drive 附件服務（Supabase Edge Function）未設定完成，請管理員依 supabase/functions/drive-attachments/README.md 完成設定後再重新送出。",
    );
  }
  return `${base}/functions/v1/${DRIVE_ATTACHMENTS_FUNCTION}`;
}

async function callDriveFunction(
  action: string,
  body: Record<string, unknown>,
  deps: DriveAttachmentDeps,
): Promise<Record<string, unknown>> {
  const token = await (deps.getIdToken ?? defaultIdToken)();
  if (!token) throw new Error("請先登入再上傳附件。");
  const fetchImpl = deps.fetchImpl ?? fetch;
  const url = driveFunctionUrl(deps);
  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ action, ...body }),
    });
  } catch {
    throw new Error("附件上傳失敗：無法連到 Google Drive 附件服務，請確認網路連線正常後再試。");
  }
  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    data = {};
  }
  if (!res.ok) {
    const code = typeof data.error === "string" ? data.error : "";
    // v1.89.77：Edge Function 驗 token 失敗各有代碼，不再把所有 401 都當成過期。
    // jwks_unavailable 是服務連線問題（抓不到 Google 驗證金鑰），不是登入問題。
    if (code === "jwks_unavailable") {
      throw new Error(
        "附件上傳失敗：附件服務暫時無法確認登入狀態（連不到 Google 驗證金鑰），請稍後再試；不是登入已過期，重新登入沒有用。",
      );
    }
    if (res.status === 401) {
      if (code === "token_expired") {
        throw new Error("附件上傳失敗：登入已過期，請重新登入後再試。");
      }
      throw new Error("附件上傳失敗：登入狀態無效，請重新登入後再試。");
    }
    if (res.status === 404 || code === "drive_function_not_deployed") {
      throw new Error(
        "附件上傳失敗：Google Drive 附件服務尚未部署，請管理員依 supabase/functions/drive-attachments/README.md 在 Supabase Dashboard 部署 Edge Function 後再重新送出。",
      );
    }
    if (res.status === 403 || code === "drive_not_configured") {
      throw new Error(
        "附件上傳失敗：Google Drive 附件服務尚未設定完成（缺少授權或資料夾設定），請管理員依 supabase/functions/drive-attachments/README.md 完成設定後再重新送出。",
      );
    }
    throw new Error(reviewAttachmentUploadErrorMessage(data.message ?? data.error ?? ""));
  }
  return data;
}

/** 依 session URI 分塊上傳；最後一塊回傳 Drive 檔案資訊（含 id、webViewLink）。 */
async function uploadToDriveSession(
  uploadUrl: string,
  file: File,
  deps: DriveAttachmentDeps,
): Promise<{ driveFileId: string; webViewLink: string }> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const ranges = driveUploadChunkRanges(file.size);
  let last: Record<string, unknown> = {};
  for (const { start, end } of ranges) {
    let res: Response;
    try {
      res = await fetchImpl(uploadUrl, {
        method: "PUT",
        headers: {
          "Content-Length": String(end - start),
          "Content-Range": `bytes ${start}-${end - 1}/${file.size}`,
        },
        body: file.slice(start, end),
      });
    } catch {
      throw new Error("附件上傳失敗：上傳到 Google Drive 時網路中斷，請確認網路連線正常後再試。");
    }
    if (res.status === 308) continue; // 區段已收、未完成，繼續下一塊
    if (!res.ok) {
      throw new Error(
        `附件上傳失敗：上傳到 Google Drive 時被拒絕（HTTP ${res.status}），請確認檔案未超過 10MB、Google Drive 仍有空間後再試。`,
      );
    }
    try {
      last = (await res.json()) as Record<string, unknown>;
    } catch {
      last = {};
    }
  }
  const driveFileId = typeof last.id === "string" ? last.id : "";
  const webViewLink = typeof last.webViewLink === "string" ? last.webViewLink : "";
  if (!driveFileId) {
    throw new Error("附件上傳失敗：Google Drive 未回傳檔案編號，請重新上傳一次。");
  }
  return { driveFileId, webViewLink };
}

export async function uploadReviewAttachment(
  file: File,
  caseId: string,
  deps: DriveAttachmentDeps = {},
): Promise<DriveAttachmentUploadResult> {
  if (!file.name.trim()) throw new Error("請選擇要上傳的檔案。");
  if (file.size <= 0) throw new Error(`「${file.name}」是空檔案，無法上傳。`);
  if (file.size > MAX_REVIEW_ATTACHMENT_SIZE) {
    throw new Error(`「${file.name}」超過 10MB 上限，無法上傳。`);
  }
  if (!caseId.trim()) throw new Error("案件編號缺失，無法上傳附件。");
  const fileName = file.name.trim();
  try {
    // 1. Edge Function 發起 resumable upload session（只傳 metadata，不傳檔案本體）。
    const session = await callDriveFunction(
      "create-session",
      {
        fileName: reviewAttachmentDriveFileName(caseId, fileName),
        mimeType: file.type || "application/octet-stream",
        size: file.size,
        caseId: caseId.trim(),
      },
      deps,
    );
    const uploadUrl = typeof session.uploadUrl === "string" ? session.uploadUrl : "";
    if (!uploadUrl) {
      throw new Error("附件上傳失敗：Google Drive 附件服務未回傳上傳位置，請重新上傳一次。");
    }
    // 2. 前端直接用 session URI 分塊上傳到 Google（不經過 Edge Function，避開 6MB 上限）。
    const uploaded = await uploadToDriveSession(uploadUrl, file, deps);
    // 3. Edge Function 完成回報：確認檔案存在、設為「知道連結者可檢視」。
    const done = await callDriveFunction("complete", { driveFileId: uploaded.driveFileId }, deps);
    const fileUrl =
      typeof done.webViewLink === "string" && done.webViewLink
        ? done.webViewLink
        : uploaded.webViewLink;
    if (!fileUrl) {
      throw new Error("附件上傳失敗：Google Drive 未回傳檔案連結，請重新上傳一次。");
    }
    return {
      fileName,
      fileUrl,
      driveFileId: uploaded.driveFileId,
      size: file.size,
      mimeType: file.type || "",
    };
  } catch (cause) {
    if (cause instanceof Error) throw cause;
    throw new Error(reviewAttachmentUploadErrorMessage(cause));
  }
}

/** 取得附件下載連結（Edge Function 簽發；目前 fileUrl 即 Drive 連結，直接開啟即可）。 */
export async function getDriveAttachmentDownloadLink(
  driveFileId: string,
  deps: DriveAttachmentDeps = {},
): Promise<string> {
  if (!driveFileId.trim()) throw new Error("附件連結缺失，無法下載。");
  const data = await callDriveFunction("download-link", { driveFileId: driveFileId.trim() }, deps);
  const link = typeof data.webViewLink === "string" ? data.webViewLink : "";
  if (!link) throw new Error("附件下載連結取得失敗，請重新整理頁面後再試。");
  return link;
}

/** 刪除 Drive 上的附件檔案（案件內的中繼資料由呼叫端另行移除）。 */
export async function deleteDriveAttachment(
  driveFileId: string,
  deps: DriveAttachmentDeps = {},
): Promise<boolean> {
  if (!driveFileId.trim()) return false;
  const data = await callDriveFunction("delete", { driveFileId: driveFileId.trim() }, deps);
  return data.deleted === true;
}

/**
 * 上傳失敗訊息對照（v1.89.76）：不再走 Firebase Storage，舊的 storage/* 代碼
 * 不應再出現；Edge Function／Google 回傳的原文一律轉成人話。
 * v1.89.77：Edge Function 驗 token 失敗各有代碼（見 callDriveFunction），
 * 401 只在 token_expired 時顯示「登入已過期」，其餘顯示「登入狀態無效」；
 * jwks_unavailable（502）顯示服務連線問題、不叫使用者重新登入。
 */
export function reviewAttachmentUploadErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error.trim()) return error;
  return "送審檔案上傳失敗：請確認檔案未超過 10MB、網路連線正常，且 Google Drive 附件服務已依 supabase/functions/drive-attachments/README.md 設定完成。";
}

/** 站內公告內文（純函式；實際寫入 announcements 集合由呼叫端執行）。 */
export function buildCaseAnnouncement(
  item: ReviewCase,
  announceDate: string,
): {
  title: string;
  body: string;
  audience: "all";
  startDate: string;
  endDate: string;
  active: boolean;
} {
  return {
    title: `${item.targetCode} ${item.targetName}（${item.kind}）已公告`,
    body: `${item.targetCode} ${item.targetName}（${item.targetVersion}）${item.kind}審查表案已於 ${announceDate} 核准公告，公告管道：KM 與站內公告。`,
    audience: "all",
    startDate: announceDate,
    endDate: "",
    active: true,
  };
}
