# Google Drive 附件設定（v1.89.77）

附件改走「Supabase 做資料庫、Google Drive 做檔案儲存」：資料庫（案件、附件中繼
資料）仍在 Supabase／Firestore 雙寫，檔案本體存在系統管理員的個人 Google
Drive（Gemini Pro 5TB），資料庫只存 `driveFileId`＋`webViewLink`。

> 目前用途是測試：先讓整個系統能運作，拿非正式文件測試。正式上線前，須另行
> 確認院內資安規定是否允許院內審查資料存於個人 Drive。

## 架構

- 前端上傳：呼叫 Edge Function `drive-attachments` 的 `create-session`（只傳檔名、
  檔案類型、大小，不傳檔案本體）→ 拿到 resumable upload session URI → 前端
  直接用該 URI 分塊 PUT 到 Google（單檔上限 10MB；Edge Function payload 上限
  6MB，檔案絕不經過 Edge Function 轉發）→ 呼叫 `complete` 確認檔案、設分享。
- 下載：案件頁直接開 `webViewLink`；刪除：Edge Function `delete` 刪 Drive 上的檔。
- 驗證：每個動作都要帶登入者的 Firebase ID token，Edge Function 以 Google
  公開金鑰 JWKS 在本地驗 RS256 簽章，再檢查 aud（須等於 Firebase 專案 id）、
  iss（須等於 `https://securetoken.google.com/<專案 id>`）、exp；未登入直接擋下。
  失敗原因各有錯誤代碼：`missing_token`（沒帶 token）、`malformed_token`（格式
  不對）、`invalid_signature`（簽章不符）、`wrong_audience`（aud 不符）、
  `wrong_issuer`（iss 不符）、`token_expired`（已過期，唯一真正要重新登入的）、
  `jwks_unavailable`（抓不到 Google 驗證金鑰，502 服務連線問題、不是登入已過期）。
  v1.89.77 起不再用 Google tokeninfo 驗簽（舊版 tokeninfo 一出錯就靜默回 false、
  一律誤報 401「登入已過期」，有效 token 也會被擋）。

## 管理員要做的設定（程式這邊做不了，須手動做）

### 1. Google Cloud：開專案、啟用 Drive API、建 OAuth Client

1. 到 [Google Cloud Console](https://console.cloud.google.com/)，建一個專案
   （或用現有專案），啟用 **Google Drive API**。
2. 「API 和服務」→「憑證」→「建立憑證」→「OAuth 用戶端 ID」，應用程式類型選
   **網頁應用程式**。
3. 授權的重新導向 URI 先填 `https://developers.google.com/oauthplayground`
   （只用來取 refresh token，取完就可刪）。
4. 記下 **Client ID** 與 **Client Secret**（下一步要用，不要貼進對話、不要進 repo）。

### 2. 授權一次，取得 refresh token

1. 到 [Google OAuth Playground](https://developers.google.com/oauthplayground/)，
   右上角齒輪 → 勾「Use your own OAuth credentials」，填入上一步的 Client ID／Secret。
2. 左邊選 **Drive API v3** → 勾 `https://www.googleapis.com/auth/drive.file`
   （窄範圍：只能存取本應用程式建立的檔案）。
3. 按「Authorize APIs」，用**擁有 Drive 的那個 Google 帳號**（管理員個人帳號，
   Gemini Pro 5TB）登入授權。
4. 按「Exchange authorization code for tokens」，記下 **Refresh token**。
   （Access token 會過期，系統只用 refresh token 換新的；refresh token 不要貼進
   對話、不要進 repo。）

### 3. Drive 目標資料夾

1. 在該 Google 帳號的 Drive 建一個資料夾（例如 `QI-審查附件`）。
2. 開啟資料夾，網址列 `folders/` 後面那串就是 **資料夾 ID**（`DRIVE_FOLDER_ID`）。

### 4. Supabase Dashboard：部署 Edge Function＋設 Secrets

1. Supabase Dashboard → 左邊 **Edge Functions** → 新增 function，名稱填
   `drive-attachments`，把 `supabase/functions/drive-attachments/index.ts`
   整份貼上部署（不用 CLI）。**改版後務必用新版 index.ts 重新部署一次才生效，
   只推前端不會修好驗證問題**（v1.89.77 的驗 token 改動在 Edge Function 這邊）。
2. 同頁 **Secrets**（或專案 Settings → Edge Functions → Secrets）填入 5 個：
   - `GOOGLE_OAUTH_CLIENT_ID`
   - `GOOGLE_OAUTH_CLIENT_SECRET`
   - `GOOGLE_OAUTH_REFRESH_TOKEN`
   - `DRIVE_FOLDER_ID`
   - `FIREBASE_PROJECT_ID`（Firebase 專案 id，例：`nurseboard-492316`）
3. 存檔後重新部署一次 function，讓 Secrets 生效。

### 5. 實測

1. 開站（頁尾應為 v1.89.77），提一筆測試案、夾一個附件送出。
2. 確認：送出成功、Drive 資料夾出現該檔案、案件頁點附件連結能開啟、
   刪除附件後 Drive 上的檔案消失。
3. 換另一個帳號開同一案件頁，確認能開連結下載（連結為「知道連結者可檢視」）。

## 分享權限（重要，務必看）

- 檔案預設只有擁有者可看；`complete` 會把檔案設為**「知道連結者可檢視」**，
  連結只放在案件頁面裡，靠案件權限（只有相關人員能開案件頁）間接保護。
- 這不是嚴格的逐人授權：**連結外流就等同外洩**。正式上線前，須確認院內資安
  規定是否接受這種做法；若不接受，這條路整條不成立，須改回 Supabase Storage
  或其他院內核可的儲存。
- 全部附件存在管理員個人帳號：帳號被盜、被停用、離職，附件全數受影響；
  沒有醫院 AD／稽核、DLP、保留／刪除政策可用。

## 失敗時怎麼看

- 「附件服務尚未部署」：Edge Function 還沒部署或名稱不對，回去做步驟 4。
- 「附件服務尚未設定完成」：Secrets 缺了其中一個，回去做步驟 4。
- 「Google Drive 授權已失效」：refresh token 失效（例如帳號改密碼／撤銷授權），
  重做步驟 2，更新 `GOOGLE_OAUTH_REFRESH_TOKEN`。
- 「登入已過期」：只有 token 真的過期才會出現，重新登入再試。
- 「登入狀態無效」：token 格式不對、簽章不符、或不是本站帳號的 token，重新登入
  再試；若反覆出現，請看 Edge Function Logs 的 `verify Firebase ID token failed`
  後面那個代碼（`wrong_audience`／`wrong_issuer`／`invalid_signature`）。
- 「暫時無法確認登入狀態」：Edge Function 抓不到 Google 驗證金鑰（JWKS），是服務
  連線問題、不是登入問題，重新登入沒有用，稍後再試或看 Logs 的 `fetch JWKS failed`。
