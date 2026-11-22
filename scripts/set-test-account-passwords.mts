/**
 * 測試帳號 user_hn、user_rn、user_sv 設為同一組已知密碼，並把 mustChangePassword 設為 false，
 * 讓三個測試帳號不經開通寄信、直接登入可用。
 *
 * 背景：三個帳號的 Auth 帳號已由 provision 排程建立，但密碼是隨機值、無人知道；
 * 開通流程寄認證連結到 user_hn@kmuh.org.tw 等信箱，該信箱不存在、信收不到。
 * 程式裡沒有 email 驗證關卡，設一組已知密碼即可直接登入。
 * provision 排程不會重設既有帳號密碼，設好的密碼不會被每小時對帳洗掉。
 *
 * 在「你自己的電腦」執行（需要 Firebase 管理員金鑰，絕對不要提交或貼給別人）：
 *   npm install --no-save firebase-admin tsx
 *   export GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account.json
 *   TEST_ACCOUNTS_PASSWORD='<共用密碼>' npx tsx scripts/set-test-account-passwords.mts
 *
 * 密碼只從環境變數 TEST_ACCOUNTS_PASSWORD 讀取（至少 6 字元，Firebase Auth 下限），
 * 腳本內不寫任何密碼值，執行過程也不印出密碼。
 * 每個帳號只做兩件事：設密碼、把 users 文件的 mustChangePassword 設為 false，其餘欄位不動。
 */
import { applicationDefault, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

const STAFF_IDS = ["user_hn", "user_rn", "user_sv"] as const;
const MAIL_DOMAIN = "kmuh.org.tw";

const password = process.env.TEST_ACCOUNTS_PASSWORD;
if (!password) {
  console.error("錯誤：未設定環境變數 TEST_ACCOUNTS_PASSWORD，無法設密碼。");
  process.exit(1);
}
if (password.length < 6) {
  console.error("錯誤：TEST_ACCOUNTS_PASSWORD 少於 6 字元，Firebase Auth 密碼至少 6 字元。");
  process.exit(1);
}

initializeApp({ credential: applicationDefault() });
const auth = getAuth();
const db = getFirestore();

const done: string[] = [];
for (const staffId of STAFF_IDS) {
  const email = `${staffId}@${MAIL_DOMAIN}`;
  const user = await auth.getUserByEmail(email);
  console.log(
    `\n${staffId}（${email}）：uid=${user.uid} disabled=${user.disabled} ` +
      `emailVerified=${user.emailVerified} claims=${JSON.stringify(user.customClaims ?? {})}`,
  );

  await auth.updateUser(user.uid, { password });
  console.log(`${staffId}：密碼已設定`);

  const snap = await db.collection("users").doc(staffId).get();
  if (!snap.exists) {
    console.log(`${staffId}：users 文件不存在，未改 mustChangePassword（登入後會因找不到人員資料被登出，請先在人員管理建立此人）。`);
    continue;
  }
  const data = snap.data() as Record<string, unknown>;
  console.log(
    `${staffId}：mustChangePassword=${String(data.mustChangePassword)} status=${String(data.status)} ` +
      `title=${String(data.title)} roles=${JSON.stringify(data.roles ?? null)} unitCode=${String(data.unitCode)}`,
  );

  await db.collection("users").doc(staffId).update({ mustChangePassword: false });
  console.log(`${staffId}：mustChangePassword 已設為 false`);
  done.push(staffId);
}

console.log(`\n完成：${done.length > 0 ? done.join("、") : "無"} 已設為共用密碼且 mustChangePassword=false，可直接登入。`);
console.log("提醒：共用密碼僅供測試使用，正式全院上線前應停用或刪除測試帳號。");
