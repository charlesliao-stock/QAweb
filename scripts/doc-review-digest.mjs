#!/usr/bin/env node
/**
* 定期修審彙整寄信 — NQMIS 三項 (b)（2026-12-05）。
*
* GitHub Actions 每日定時執行（.github/workflows/doc-review-digest.yml，
* 比照 quota-monitor.yml 的 Actions 定時 cron＋GCP_SERVICE_ACCOUNT_JSON 模式）：
* 1. 用 service account 讀 Firestore（guidelineDocs＋guidelineDocReviews＋
* systemParams/documentApprovalSettings），以與前端 src/lib/documents.ts
* 同等邏輯算出「即將到期／逾期」清單（每年審閱到期讀 nextReviewDate；
* 修訂到期＝修訂日期（無則制定日期）＋修訂間隔月數，皆吃設定值，不寫死）。
* 注意：下次審閱日欄位已從表單／範本隱藏（2026-12-05），新文件該欄恆空，
* 每年審閱對新文件永遠未排定；此處仍讀既有資料的 nextReviewDate，不擅自重算。
* 2. 按負責人彙整成一人一封 Email（收件信箱沿用開通帳號既有規則：
* 職編去掉開頭的 0＋@kmuh.org.tw；無 ownerId 者不寄、列入待補名單）。
* 3. 防重寄：同一案件同一到期區間內不重複寄——以 guidelineDocReviews 的
* remindCount／lastRemindedAt 為狀態，寄出後 remindCount＋1、
* lastRemindedAt 寫今天；remindCount 已達設定 remindTimes 上限者不再寄；
* 同一案件同一天只寄一次。
* 4. 寄信紀錄寫 docReviewMailLogs（不重用 mailLogs，其 rules 限 source=='client'）。
 *    寫回（提醒狀態＋寄信紀錄）皆由服務帳號經 Firestore REST 呼叫，依既有
 *    quota-monitor 模式繞過 rules；用戶端 rules 為 create/update/delete: false。
*
* 寄信憑證現況（未補齊前不可正式寄送）：
* - 本腳本預設為 dry-run（只列提醒名單與信件內容、不寄信、不寫回）；
* 加 --send 才實際寄信，且須提供 GMAIL_ACCESS_TOKEN（Gmail API
* users.messages.send 的 OAuth2 access token，寄件者為該 token 對應帳號）。
* - 正式寄送所需的 Gmail API 授權（服務帳號＋domain-wide delegation，或專用
* 寄信帳號的 OAuth refresh token）與寄件者信箱皆未定案、未存入 Secrets；
* 憑證取得方式與寄件者由他定案後，再把 token 取得方式接進來。
* --send 時若無 GMAIL_ACCESS_TOKEN，腳本直接失敗退出，不假裝寄出。
*
* 環境變數（只從 GitHub Secrets 注入，絕不寫進檔案）：
* - GCP_SERVICE_ACCOUNT_JSON（必填）：service account JSON
* （角色：Datastore User；讀 guidelineDocs／guidelineDocReviews／
* systemParams，寫回提醒狀態與寄信紀錄）
* - GMAIL_ACCESS_TOKEN（--send 才需）：Gmail API OAuth2 access token
* - GCP_PROJECT_ID（選填，預設 nurseboard-492316）
*
* 用法：
* node scripts/doc-review-digest.mjs [--dry-run] [--send] [--date YYYY-MM-DD]
* （不帶 --send 即 dry-run；--date 覆寫「今天」，預設 Asia/Taipei 當日）
*
* 本檔只用 Node 內建模組（node:crypto＋fetch），不需 npm install。
*/
import { createSign} from "node:crypto";
import { decodeFirestoreDoc} from "./quota-lib.mjs";

const PROJECT = process.env.GCP_PROJECT_ID?? "nurseboard-492316";
const FS_BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
const MAIL_DOMAIN = "kmuh.org.tw";

function log(msg) {
console.log(`[doc-review-digest] ${msg}`);
}

function taipeiDateString(date = new Date()) {
return new Intl.DateTimeFormat("en-CA", {
timeZone: "Asia/Taipei",
year: "numeric",
month: "2-digit",
day: "2-digit",
}).format(date);
}

function toISODate(value) {
if (typeof value!== "string" ||!/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return "";
const date = new Date(`${value.trim()}T00:00:00`);
return Number.isNaN(date.getTime())? "": value.trim();
}

/** 日期加月（與 src/lib/documents.ts addMonthsToISODate 同規則；月底順延）。 */
function addMonthsToISODate(iso, months) {
const base = toISODate(iso);
if (!base) return "";
const [y, m, d] = base.split("-").map(Number);
const total = y * 12 + (m - 1) + Math.floor(months);
const ty = Math.floor(total / 12);
const tm = total % 12;
const lastDay = new Date(ty, tm + 1, 0).getDate();
return `${ty}-${String(tm + 1).padStart(2, "0")}-${String(Math.min(d, lastDay)).padStart(2, "0")}`;
}

function daysToDue(todayISO, dueISO) {
const today = toISODate(todayISO);
const due = toISODate(dueISO);
if (!today ||!due) return null;
const msPerDay = 24 * 60 * 60 * 1000;
return Math.round(
(new Date(`${due}T00:00:00`).getTime() - new Date(`${today}T00:00:00`).getTime()) / msPerDay,
);
}

/** 設定正規化（與 src/lib/documents.ts normalizeDocumentApprovalSettings.review 同口徑）。 */
function normalizeReviewSettings(raw) {
const out = { remindDaysBefore: [30], remindTimes: 1, annualReviewMonths: 12, revisionIntervalMonths: 36};
if (!raw || typeof raw!== "object") return out;
const days = Array.isArray(raw.remindDaysBefore)
? raw.remindDaysBefore.map(Number).filter((n) => Number.isFinite(n) && n > 0)
: [];
if (days.length > 0) out.remindDaysBefore = days;
const months = (v, fallback) => {
const n = Number(v);
return Number.isFinite(n) && n > 0? Math.floor(n): fallback;
};
out.remindTimes = months(raw.remindTimes, 1);
out.annualReviewMonths = months(raw.annualReviewMonths, 12);
out.revisionIntervalMonths = months(raw.revisionIntervalMonths, 36);
return out;
}

/** Firestore REST 值遞迴解碼（quota-lib 的 decodeFirestoreDoc 只解純量；設定檔 review 是 map，需遞迴）。 */
function decodeValue(v) {
if (!v || typeof v!== "object") return null;
if ("stringValue" in v) return v.stringValue;
if ("booleanValue" in v) return v.booleanValue;
if ("integerValue" in v) return Number(v.integerValue);
if ("doubleValue" in v) return v.doubleValue;
if ("timestampValue" in v) return v.timestampValue;
if ("nullValue" in v) return null;
if ("mapValue" in v) {
const out = {};
for (const [k, val] of Object.entries(v.mapValue.fields?? {})) out[k] = decodeValue(val);
return out;
}
if ("arrayValue" in v) return (v.arrayValue.values?? []).map(decodeValue);
return null;
}

function decodeDocFields(json) {
if (!json?.fields) return null;
const out = {};
for (const [k, v] of Object.entries(json.fields)) out[k] = decodeValue(v);
return out;
}

/** service account JWT → OAuth2 access token（datastore scope）。 */
async function getAccessToken(sa) {
const nowSec = Math.floor(Date.now() / 1000);
const enc = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const unsigned = `${enc({ alg: "RS256", typ: "JWT", kid: sa.private_key_id})}.${enc({
iss: sa.client_email,
scope: "https://www.googleapis.com/auth/datastore",
aud: "https://oauth2.googleapis.com/token",
exp: nowSec + 3600,
iat: nowSec,
})}`;
const sig = createSign("RSA-SHA256").update(unsigned).sign(sa.private_key, "base64url");
const res = await fetch("https://oauth2.googleapis.com/token", {
method: "POST",
headers: { "Content-Type": "application/x-www-form-urlencoded"},
body: new URLSearchParams({
grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
assertion: `${unsigned}.${sig}`,
}),
signal: AbortSignal.timeout(30000),
});
if (!res.ok) throw new Error(`取 OAuth token 失敗：HTTP ${res.status}`);
const data = await res.json();
if (!data.access_token) throw new Error("取 OAuth token 失敗：無 access_token");
return data.access_token;
}

async function fetchJson(url, token, options = {}) {
const res = await fetch(url, {
...options,
headers: { Authorization: `Bearer ${token}`,...(options.headers?? {})},
signal: AbortSignal.timeout(30000),
});
if (!res.ok) {
const body = await res.text().catch(() => "");
throw new Error(`HTTP ${res.status} ${url.split("?")[0]}：${body.slice(0, 200)}`);
}
return res.json();
}

async function listCollection(collection, token) {
const rows = [];
let pageToken = "";
do {
const params = new URLSearchParams({ pageSize: "300"});
if (pageToken) params.set("pageToken", pageToken);
const res = await fetchJson(`${FS_BASE}/${collection}?${params}`, token);
for (const d of res.documents?? []) {
const id = decodeURIComponent(d.name.split("/").pop());
rows.push({ id,...decodeFirestoreDoc(d)});
}
pageToken = res.nextPageToken?? "";
} while (pageToken);
return rows;
}

async function getFirestoreDoc(path, token) {
const res = await fetch(`${FS_BASE}/${path}`, {
headers: { Authorization: `Bearer ${token}`},
signal: AbortSignal.timeout(30000),
});
if (res.status === 404) return null;
if (!res.ok) throw new Error(`Firestore 讀取失敗 ${path}：HTTP ${res.status}`);
return decodeDocFields(await res.json());
}

async function patchFirestoreDoc(path, values, token) {
const fields = {};
for (const [k, v] of Object.entries(values)) {
if (typeof v === "number") fields[k] = { integerValue: String(Math.trunc(v))};
else if (typeof v === "string") fields[k] = { stringValue: v};
else throw new Error(`不支援的寫回型別 ${k}`);
}
const mask = Object.keys(values)
.map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`)
.join("&");
await fetchJson(`${FS_BASE}/${path}?${mask}`, token, {
method: "PATCH",
headers: { "Content-Type": "application/json"},
body: JSON.stringify({ fields}),
});
}

async function createFirestoreDoc(collection, docId, fields, token) {
await fetchJson(
`${FS_BASE}/${collection}?documentId=${encodeURIComponent(docId)}`,
token,
{
method: "POST",
headers: { "Content-Type": "application/json"},
body: JSON.stringify({ fields}),
},
);
}

/** 收件信箱：沿用開通帳號既有規則（職編去掉開頭的 0＋@kmuh.org.tw）。 */
function staffEmail(staffId) {
return `${String(staffId).replace(/^0+/, "")}@${MAIL_DOMAIN}`;
}

function buildMail(toStaffId, items, today) {
const lines = items.map((item) => {
const dueText =
item.days === null
? `到期日 ${item.dueDate || "未排定"}`
: item.days < 0
? `已逾期 ${-item.days} 天（到期日 ${item.dueDate}）`
: `剩 ${item.days} 天（到期日 ${item.dueDate}）`;
return `・【${item.kind}】${item.doc.code}｜${item.doc.name}（${item.doc.version}）：${dueText}`;
});
const subject = `文件定期修審提醒（${today}，共 ${items.length} 件）`;
const body = [
`${toStaffId} 您好：`,
``,
`以下由您負責的文件即將到期或已逾期，請至文件管理頁處理定期修審：`,
``,
...lines,
``,
`文件管理：https://nurseboard-492316.web.app/（文件管理頁）`,
`本信由系統每日彙整寄送，請勿直接回覆。`,
].join("\n");
return { subject, body};
}

async function sendGmail(accessToken, toEmail, subject, body) {
const raw = Buffer.from(
`To: ${toEmail}\r\nSubject: ${subject}\r\nContent-Type: text/plain; charset="UTF-8"\r\n\r\n${body}`,
"utf8",
).toString("base64url");
const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
method: "POST",
headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json"},
body: JSON.stringify({ raw}),
signal: AbortSignal.timeout(30000),
});
if (!res.ok) {
const text = await res.text().catch(() => "");
throw new Error(`Gmail API 寄信失敗 ${toEmail}：HTTP ${res.status} ${text.slice(0, 200)}`);
}
return res.json();
}

async function main() {
const args = process.argv.slice(2);
const send = args.includes("--send");
const dryRun =!send || args.includes("--dry-run");
const dateArg = args[args.indexOf("--date") + 1];
const today = dateArg && /^\d{4}-\d{2}-\d{2}$/.test(dateArg)? dateArg: taipeiDateString();

const saJson = process.env.GCP_SERVICE_ACCOUNT_JSON;
if (!saJson) {
console.error("缺少 GCP_SERVICE_ACCOUNT_JSON：請在 GitHub Secrets 加入 service account JSON。");
process.exit(1);
}
let sa;
try {
sa = JSON.parse(saJson);
} catch {
console.error("GCP_SERVICE_ACCOUNT_JSON 不是合法 JSON。");
process.exit(1);
}
if (!sa.client_email ||!sa.private_key) {
console.error("service account JSON 缺少 client_email 或 private_key。");
process.exit(1);
}
let gmailToken = "";
if (send) {
gmailToken = process.env.GMAIL_ACCESS_TOKEN?? "";
if (!gmailToken) {
console.error(
"要實際寄信（--send）須提供 GMAIL_ACCESS_TOKEN（Gmail API OAuth2 access token）；憑證與寄件者未定案，本次不寄信。",
);
process.exit(1);
}
}

const token = await getAccessToken(sa);
const settingsRaw = await getFirestoreDoc("systemParams/documentApprovalSettings", token);
const settings = normalizeReviewSettings(settingsRaw?.review?? null);
log(
`設定：年度審閱 ${settings.annualReviewMonths} 個月、修訂 ${settings.revisionIntervalMonths} 個月、提醒到期前 ${settings.remindDaysBefore.join("、")} 天、${settings.remindTimes} 次（今天 ${today}，Asia/Taipei）。`,
);
const docs = await listCollection("guidelineDocs", token);
const cases = await listCollection("guidelineDocReviews", token);
const openCases = cases.filter((c) => c.status!== "已完成");

const windowDays = settings.remindDaysBefore.length > 0? Math.max(...settings.remindDaysBefore): 30;
// 待通知項目：正式文件、每年審閱或修訂即將到期／逾期者
const dueItems = [];
const missingOwner = [];
for (const doc of docs) {
if (doc.status!== "正式") continue;
const annualDue = addMonthsToISODate(
doc.lastReviewDate || doc.announceDate || "",
settings.annualReviewMonths,
);
const revisionDue = addMonthsToISODate(
doc.lastRevisionDate || doc.announceDate || "",
settings.revisionIntervalMonths,
);
for (const [kind, dueDate] of [
["每年審閱", annualDue],
["3年修訂", revisionDue],
]) {
const days = daysToDue(today, dueDate);
if (days === null) continue;
if (days < 0 || days <= windowDays) {
dueItems.push({ doc, kind, dueDate, days});
}
}
}
log(`到期／逾期項目共 ${dueItems.length} 件（正式文件 ${docs.filter((d) => d.status === "正式").length} 份）。`);

// 防重寄：同案 remindCount 已達上限、或今天已提醒過者跳過
const notifyItems = [];
for (const item of dueItems) {
const openCase = openCases.find((c) => c.docId === item.doc.id && c.kind === item.kind);
const remindCount = Number(openCase?.remindCount?? 0);
if (remindCount >= settings.remindTimes) {
log(`跳過 ${item.doc.code}（${item.kind}）：提醒次數已達上限 ${settings.remindTimes} 次。`);
continue;
}
if (openCase?.lastRemindedAt === today) {
log(`跳過 ${item.doc.code}（${item.kind}）：今天已提醒過。`);
continue;
}
const ownerId = openCase?.assignedTo || item.doc.ownerId || "";
if (!ownerId) {
missingOwner.push(item);
continue;
}
notifyItems.push({...item, ownerId, ownerName: openCase?.assignedName || item.doc.ownerName || "", caseId: openCase?.id?? "", remindCount});
}

// 按負責人彙整（一人一封）
const byOwner = new Map();
for (const item of notifyItems) {
if (!byOwner.has(item.ownerId)) byOwner.set(item.ownerId, []);
byOwner.get(item.ownerId).push(item);
}
log(`待通知 ${byOwner.size} 人、${notifyItems.length} 件；無負責人職編、無法寄信 ${missingOwner.length} 件。`);
for (const item of missingOwner) {
log(`待補負責人職編：${item.doc.code}｜${item.doc.name}（${item.kind}，到期 ${item.dueDate}，負責人僅登錄姓名「${item.doc.ownerName || "未填"}」）。`);
}

for (const [ownerId, items] of byOwner) {
const email = staffEmail(ownerId);
const { subject, body} = buildMail(ownerId, items, today);
if (dryRun) {
console.log(`\n===== dry-run：收件人 ${ownerId}（${email}）=====`);
console.log(`主旨：${subject}`);
console.log(body);
continue;
}
const sent = await sendGmail(gmailToken, email, subject, body);
log(`已寄給 ${ownerId}（${email}）：${items.length} 件，Gmail messageId ${sent.id?? "—"}。`);
for (const item of items) {
if (item.caseId) {
await patchFirestoreDoc(
`guidelineDocReviews/${item.caseId}`,
{ remindCount: item.remindCount + 1, lastRemindedAt: today},
token,
);
}
}
const mailLogId = `drm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
await createFirestoreDoc(
"docReviewMailLogs",
mailLogId,
{
sentAt: { timestampValue: new Date().toISOString()},
toStaffId: { stringValue: ownerId},
toEmail: { stringValue: email},
docIds: { arrayValue: { values: items.map((i) => ({ stringValue: i.doc.id}))}},
count: { integerValue: String(items.length)},
result: { stringValue: "sent"},
},
token,
);
}

if (dryRun) {
log(`dry-run 結束：未寄信、未寫回 Firestore。確認名單與內文無誤後，以 --send（須 GMAIL_ACCESS_TOKEN）正式寄送。`);
} else {
log(`寄送完成：${byOwner.size} 人、${notifyItems.length} 件。`);
}
}

main().catch((err) => {
console.error(`[doc-review-digest] 失敗：${err instanceof Error? err.message: String(err)}`);
process.exit(1);
});
