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
  const data: Record<string, any> = {
    actor: entry.actor,
    actorName: entry.actorName ?? "",
    action: entry.action,
    targetType: entry.targetType,
    targetId: entry.targetId,
    detail: entry.detail ?? "",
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
