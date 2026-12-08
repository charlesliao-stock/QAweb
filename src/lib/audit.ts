/**
 * 稽核軌跡寫入（最小可行版本）。
 * 寫入 auditLogs collection（append-only；查詢限系統管理員，見 firestore.rules）。
 * 寫入失敗不影響主流程：稽核是附加紀錄，不該擋下使用者的儲存操作。
 *
 * v1.89.11：登入／登出／登入失敗歷程。
 * - 成功登入／明確登出寫 auditLogs（走雙寫，見 src/lib/db.ts），actionCode
 *   為 auth.login／auth.logout；登入類事件保留 12 個月（文件註明，清理另立——
 *   Spark 無 Functions，本次不做自動清理機制）。
 * - 登入失敗寫 authLoginAttempts（未登入時寫不進 auditLogs，見
 *   hidden_files/20261124-audit-auth-login-logout-investigation.md §7）：
 *   raw Firestore 繞過雙寫只寫 Firebase，比照 auth.tsx logMailAttempt 前例；
 *   attemptedStaffId 為輸入職編原文、未驗證，不可與已驗證 actor 混用。
 */
import { collection, doc, serverTimestamp, setDoc } from "./db";
import {
  getActiveImpersonationSession,
  impersonationAuditDetail,
  IMPERSONATION_ACTION_CODES,
} from "./impersonation";
// 失敗登入在未登入時寫入，不能走雙寫層（Supabase 需登入身分），直接寫 Firestore
import {
  addDoc,
  collection as rawCollection,
  serverTimestamp as rawServerTimestamp,
} from "firebase/firestore";
import { getFirebaseDb } from "./firebase";
/* eslint-disable @typescript-eslint/no-explicit-any */

/** 登入類事件 actionCode（中文 action 另見 Q4：中文＋actionCode 並存） */
export const AUTH_ACTION_CODES = {
  login: "auth.login",
  logout: "auth.logout",
  loginFailed: "auth.login_failed",
} as const;

export interface AuditEntry {
  /** 操作人員職編 */
  actor: string;
  /** 操作人員姓名（寫入當下快照，方便列表顯示） */
  actorName?: string;
  /** 動作，例如：建立指標、編輯指標、停用指標；登入類為「登入／登出／登入失敗」 */
  action: string;
  /** 對象類型，例如：indicator；登入類為 "auth" */
  targetType: string;
  /** 對象 ID，例如指標編號；登入類為本人職編 */
  targetId: string;
  /** 補充說明 */
  detail?: string;
  /** 客戶端出口 IP（完整存、顯示遮罩；取不到記 ""，見 src/lib/clientIp.ts） */
  ip?: string;
  /** 瀏覽器 userAgent（≤500） */
  userAgent?: string;
  /** 失敗原因說明（≤40） */
  reason?: string;
  /** 失敗錯誤碼，如 invalid-credential（≤40；只記 Firebase 回的粒度） */
  failureCode?: string;
  /** 是否為展示模式（demo 登入不寫稽核，此欄備用） */
  isDemo?: boolean;
  /** 程式化動作代碼，如 auth.login／auth.logout／auth.login_failed */
  actionCode?: string;
}

export async function writeAuditLog(db: any, entry: AuditEntry): Promise<void> {
  // v1.89.53 模擬身分（DEV-ONLY）：模擬期間經 logAudit 寫入的稽核，detail 自動帶上
  // 雙身分標記（管理者以某人身分操作）；開始／結束／自動退出三筆本身已寫明雙身分，
  // 不重複標記。actor 欄位本身仍是實際登入的管理者。
  const session = getActiveImpersonationSession();
  const isImpersonationEvent =
    entry.actionCode === IMPERSONATION_ACTION_CODES.start ||
    entry.actionCode === IMPERSONATION_ACTION_CODES.exit ||
    entry.actionCode === IMPERSONATION_ACTION_CODES.autoExit;
  const detail =
    session && !isImpersonationEvent
      ? impersonationAuditDetail(session, entry.detail)
      : (entry.detail ?? "");
  const data: Record<string, any> = {
    actor: entry.actor,
    actorName: entry.actorName ?? "",
    action: entry.action,
    targetType: entry.targetType,
    targetId: entry.targetId,
    detail,
    createdAt: serverTimestamp(),
  };
  if (entry.ip !== undefined) data.ip = entry.ip.slice(0, 45);
  if (entry.userAgent !== undefined) data.userAgent = entry.userAgent.slice(0, 500);
  if (entry.reason !== undefined) data.reason = entry.reason.slice(0, 40);
  if (entry.failureCode !== undefined) data.failureCode = entry.failureCode.slice(0, 40);
  if (entry.isDemo !== undefined) data.isDemo = entry.isDemo;
  if (entry.actionCode !== undefined) data.actionCode = entry.actionCode.slice(0, 40);
  await setDoc(doc(collection(db, "auditLogs")), data);
}

/** fire-and-forget：失敗時靜默忽略，不影響主流程 */
export function logAudit(db: any, entry: AuditEntry): void {
  writeAuditLog(db, entry).catch(() => {
    /* 稽核寫入失敗不擋主流程 */
  });
}

export interface LoginFailureAttempt {
  /** 輸入的職編原文（未驗證，不可與已驗證 actor 混用） */
  attemptedStaffId: string;
  /** Firebase 回的錯誤碼，如 invalid-credential（不區分帳號不存在 vs 密碼錯） */
  failureCode: string;
  /** 失敗原因說明（≤40，如「找不到人員資料」「帳號已停用」） */
  reason?: string;
  /** 客戶端出口 IP（取不到記 ""） */
  ip?: string;
  /** 瀏覽器 userAgent（≤500） */
  userAgent?: string;
}

/* ------------------------------------------------------------------ */
/* NQMIS 三項 (c)：個人資料查詢留痕（讀取稽核）                        */
/* ------------------------------------------------------------------ */

/**
 * 個人資料查詢紀錄（新集合 personalDataQueryLogs，與 auditLogs 分開，
 * 避免讀取紀錄污染寫入軌跡與保留政策）。
 * 欄位即原型治理頁七欄：時間、查詢人、對象、用途、來源 IP、授權編號、狀態。
 * - 授權編號機制未定案：authCode 現行一律空字串，status 記「未授權查閱」；
 *   授權申請／核准／效期流程定案後再由該流程填入，不在此自創授權流程。
 * - 寫入點只限個人資料查詢（結果下鑽到個人；現行站無獨立個人檔案頁），
 *   不做全站無差別讀取紀錄；不記密碼／token。
 * - 寫入走 raw Firestore（比照 logLoginFailureAttempt），不走雙寫層
 *   （Supabase 尚無此表）；寫入失敗靜默忽略，不擋主流程。
 */
export const PERSONAL_DATA_QUERY_LOGS_COLLECTION = "personalDataQueryLogs";

/** 查詢狀態：授權編號未定案前，有編號記已授權、無編號記未授權查閱。 */
export type PersonalDataQueryStatus = "已授權" | "未授權查閱" | "授權逾期";

export interface PersonalDataQueryEntry {
  /** 查詢人職編（已驗證） */
  actor: string;
  /** 查詢人姓名快照 */
  actorName?: string;
  /** 查詢對象職編 */
  targetStaffId: string;
  /** 查詢對象姓名快照 */
  targetName?: string;
  /** 用途（必填，例如「結果下鑽（個人審查結果）」） */
  purpose: string;
  /** 客戶端出口 IP（完整存；取不到記 ""） */
  ip?: string;
  /** 授權編號（未定案，現行空字串） */
  authCode?: string;
  /** 狀態（未傳時由有無授權編號推導） */
  status?: PersonalDataQueryStatus;
  /** 來源頁面（例如「結果下鑽」） */
  source?: string;
}

export function logPersonalDataQuery(entry: PersonalDataQueryEntry): void {
  if (!entry.actor || !entry.targetStaffId || !entry.purpose.trim()) return;
  const authCode = (entry.authCode ?? "").slice(0, 40);
  try {
    void addDoc(rawCollection(getFirebaseDb(), PERSONAL_DATA_QUERY_LOGS_COLLECTION), {
      actor: entry.actor.slice(0, 32),
      actorName: (entry.actorName ?? "").slice(0, 50),
      targetStaffId: entry.targetStaffId.slice(0, 32),
      targetName: (entry.targetName ?? "").slice(0, 50),
      purpose: entry.purpose.slice(0, 100),
      ip: (entry.ip ?? "").slice(0, 45),
      authCode,
      status: entry.status ?? (authCode ? "已授權" : "未授權查閱"),
      source: (entry.source ?? "").slice(0, 40),
      queriedAt: rawServerTimestamp(),
    }).catch(() => undefined);
  } catch {
    /* 記錄失敗不影響查詢主流程 */
  }
}

export interface PersonalDataQueryFilterRow {
  actorLabel: string;
  targetLabel: string;
  purpose: string;
  authCode: string;
  status: string;
  /** YYYY-MM-DD（本地日期） */
  dateKey: string;
}

/** 個人資料查詢紀錄篩選（純函式）：關鍵字比對查詢人／對象／用途／授權編號／狀態＋日期相等。 */
export function filterPersonalDataQueryRows<T extends PersonalDataQueryFilterRow>(
  rows: T[],
  keyword: string,
  dateFilter: string,
): T[] {
  const kw = keyword.trim().toLowerCase();
  return rows.filter((r) => {
    if (dateFilter && r.dateKey !== dateFilter) return false;
    if (!kw) return true;
    return [r.actorLabel, r.targetLabel, r.purpose, r.authCode, r.status].some((f) =>
      f.toLowerCase().includes(kw),
    );
  });
}

/**
 * 登入失敗寫入 authLoginAttempts（raw Firestore，只寫 Firebase，不進 Supabase）。
 * 未登入／已登出狀態皆可寫（rules 只驗欄位形狀）；寫入失敗靜默忽略，不擋登入流程。
 */
export function logLoginFailureAttempt(attempt: LoginFailureAttempt): void {
  try {
    void addDoc(rawCollection(getFirebaseDb(), "authLoginAttempts"), {
      attemptedStaffId: attempt.attemptedStaffId.slice(0, 32),
      failureCode: attempt.failureCode.slice(0, 40),
      reason: attempt.reason ? attempt.reason.slice(0, 40) : "",
      ip: attempt.ip ? attempt.ip.slice(0, 45) : "",
      userAgent: attempt.userAgent ? attempt.userAgent.slice(0, 500) : "",
      createdAt: rawServerTimestamp(),
    }).catch(() => undefined);
  } catch {
    /* 記錄失敗不影響登入流程 */
  }
}

export interface AuditFilterRow {
  actorLabel: string;
  action: string;
  target: string;
  detail: string;
  /** YYYY-MM-DD（本地日期） */
  dateKey: string;
  /** 程式化動作代碼（有則優先用於登入類判斷） */
  actionCode?: string;
}

export type AuditActionFilter = "all" | "auth" | "ops";

/** 登入類動作（中文 action 對照；actionCode 為 auth.* 時亦算登入類） */
const AUTH_ACTIONS = new Set(["登入", "登出", "登入失敗"]);

function isAuthRow(r: AuditFilterRow): boolean {
  if (r.actionCode) return r.actionCode.startsWith("auth.");
  return AUTH_ACTIONS.has(r.action);
}

/**
 * 稽核列表篩選（純函式）：關鍵字比對人員／動作／對象／說明＋日期相等＋動作分類。
 * actionFilter：all 全部／auth 僅登入類／ops 僅操作類。供 AdminPage 稽核軌跡用，可單元測試。
 */
export function filterAuditRows<T extends AuditFilterRow>(
  rows: T[],
  keyword: string,
  dateFilter: string,
  actionFilter: AuditActionFilter = "all",
): T[] {
  const kw = keyword.trim().toLowerCase();
  return rows.filter((r) => {
    if (dateFilter && r.dateKey !== dateFilter) return false;
    if (actionFilter === "auth" && !isAuthRow(r)) return false;
    if (actionFilter === "ops" && isAuthRow(r)) return false;
    if (!kw) return true;
    return [r.actorLabel, r.action, r.target, r.detail].some((f) =>
      f.toLowerCase().includes(kw),
    );
  });
}
