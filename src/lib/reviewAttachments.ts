/**
* 審查表案附件上傳＋公告內文（v1.89.45 包 C）：
* - 附件走 Firebase Storage，路徑 reviewCases/{caseId}/{timestamp}-{檔名}
* （見 storage.rules；規則未部署前上傳會被擋，呼叫端須顯示錯誤）。
* 單檔上限 10MB（與 storage.rules 一致）。
* - KM 為院外系統、無 API 可寫：系統內「同步公告 KM」以文件主檔 workNotes
* 上傳 KM 勾選＋日期記錄（見 MyReviewPage 公告流程），非真的寫入 KM。
* - 站內公告內文由 buildCaseAnnouncement 組裝，實際寫入 announcements
* 集合由呼叫端執行（firestore.rules：建立限管理員與品管組召集人，
* v1.89.47 Q1 A；寫入失敗時呼叫端須提示管理員補發，見 MyReviewPage.publishAnnouncement）。
*/
import { getDownloadURL, getStorage, ref, uploadBytes} from "firebase/storage";
import { getFirebaseApp} from "./firebase";
import type { ReviewCase} from "./reviewCases";

/** 單檔上限 10MB（與 storage.rules 一致）。 */
export const MAX_REVIEW_ATTACHMENT_SIZE = 10 * 1024 * 1024;

export const REVIEW_ATTACHMENT_BUCKET_PATH = "reviewCases";

export function reviewAttachmentStoragePath(caseId: string, fileName: string): string {
const safe = fileName.replace(/[\\/:*?"<>|#%]/g, "_").slice(0, 120) || "未命名檔案";
return `${REVIEW_ATTACHMENT_BUCKET_PATH}/${caseId}/${Date.now()}-${safe}`;
}

export async function uploadReviewAttachment(
file: File,
caseId: string,
): Promise<{ fileName: string; fileUrl: string; size: number; mimeType: string}> {
if (!file.name.trim()) throw new Error("請選擇要上傳的檔案。");
if (file.size <= 0) throw new Error(`「${file.name}」是空檔案，無法上傳。`);
if (file.size > MAX_REVIEW_ATTACHMENT_SIZE) {
throw new Error(`「${file.name}」超過 10MB 上限，無法上傳。`);
}
if (!caseId.trim()) throw new Error("案件編號缺失，無法上傳附件。");
const storage = getStorage(getFirebaseApp());
const path = reviewAttachmentStoragePath(caseId, file.name.trim());
try {
const snapshot = await uploadBytes(ref(storage, path), file, {
contentType: file.type || undefined,
});
const fileUrl = await getDownloadURL(snapshot.ref);
return { fileName: file.name.trim(), fileUrl, size: file.size, mimeType: file.type || ""};
} catch (cause) {
throw new Error(reviewAttachmentUploadErrorMessage(cause));
}
}

/**
 * 上傳失敗訊息對照（v1.89.75）：Firebase 原文 storage/unknown 不說明原因，
 * 使用者無從下手。實查：本專案 bucket nurseboard-492316.firebasestorage.app
 * 在 GCS 不存在（NoSuchBucket），即 Storage 從未在 Console 啟用／建立 bucket，
 * 送出時上傳必然失敗；另 push 到 main 的 workflow 只部署 hosting＋firestore，
 * Storage 規則只在手動 workflow_dispatch 勾 deploy_storage 時才部署。
 * 此處只改錯誤文字、不改設定：bucket 與規則仍須管理員在 Console／手動部署處理。
 */
export function reviewAttachmentUploadErrorMessage(error: unknown): string {
const code = (error as { code?: unknown } | null)?.code;
if (code === "storage/unknown") {
return "送審檔案上傳失敗（storage/unknown）：Firebase Storage bucket 尚未建立，檔案無處可存。請管理員到 Firebase Console → Storage → 開始使用，建立 bucket 後再重新送出；建立後另需部署 Storage 規則（Actions 手動執行 Deploy to Firebase Hosting 並勾選 deploy_storage，或 firebase deploy --only storage）。";
}
if (code === "storage/unauthorized") {
return "送審檔案上傳失敗（storage/unauthorized）：Storage 規則未部署或目前帳號無上傳權限。請管理員部署 Storage 規則（Actions 手動執行 Deploy to Firebase Hosting 並勾選 deploy_storage，或 firebase deploy --only storage）後再重新送出。";
}
if (error instanceof Error && error.message) return error.message;
return "送審檔案上傳失敗：請確認檔案未超過 10MB、網路連線正常，且 Storage 規則已部署。";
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
