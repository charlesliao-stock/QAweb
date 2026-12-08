/**
* 切換身分、模擬系統操作（v1.89.53，DEV-ONLY 開發階段測試功能）。
*
* 使用者定案（2026-12-08）：
* 1. 只有系統管理員可用；2. 只有一個網站（正式站），功能上正式站、用開關控制；
* 3. 開發階段用完就拿掉，正式全院上線前移除；4. 被模擬者可完整操作（含把審核送出）；
* 5. 可切換成任何人（含其他管理員；現無其他管理員）；6. 稽核記成「管理者以某人身分
* 操作」，兩個身分都寫；7. 頂端常駐橫幅、一鍵回管理者、閒置自動退出。
*
* 移除方式（正式上線前）：刪本檔＋auth.tsx 內的模擬身分狀態與 start/stop、
* 側邊欄底部的切換身分入口（App.tsx Sidebar 內的 ImpersonationSidebarEntry、
* src/features/ImpersonationSwitcher.tsx）、App.tsx 的模擬橫幅、audit.ts 的模擬標記、
* management.css 的.impersonation-banner 與.impersonation-sidebar-*、scripts/test-v1.89.53-*.mjs，
* 並把 IMPERSONATION_ENABLED_TEST_MODE 視為已移除（見下方開關註解）。
*
* 誠實的限制（現行架構 Spark、無後端 Function 代理，做不到完全模擬）：
* - 前端身分（useAuth().user、usePermissions、側邊欄、待辦數量、審核流程指派）
* 一律改讀被模擬者的 profile（roles／範本／單位／memberships），寫入前也按
* 被模擬者權限擋下；被模擬者本來不能做的事，前端不會放行。
* - 但後端 Firestore／Supabase rules 認的是管理者本人的 Auth 身分（token 沒換），
* 所以 rules 層仍以管理者身分放行：被模擬者「理論上」不能寫的東西，若有人繞過
* 前端直接呼叫 API，後端擋不住——這是本功能的已知限制，只能靠前端擋＋稽核
* 雙身分標記事後追查，不能假裝後端也模擬了。
* - 更真的做法是經 Admin SDK 換發被模擬者的 token，但那等於管理員可任意取得
* 他人登入權杖、口子更大，所以不做。
* - 模擬期間不碰被模擬者的密碼或 token：切換不需對方密碼，管理員也不需要知道。
*/
import type { StaffProfile} from "./auth";

/**
* DEV-ONLY 測試開關（沿用文件匯入寬鬆驗證 DOCUMENT_IMPORT_LENIENT_TEST_MODE
* 的做法：常數開關，正式上線前改回 false／整塊移除）。
* false 時：側邊欄底部不顯示切換身分入口、App 不顯示模擬橫幅、
* startImpersonation 直接拒絕（見 auth.tsx）。
*/
export const IMPERSONATION_ENABLED_TEST_MODE = true;

/** 閒置自動退出：30 分鐘無操作即自動回到管理者身分。 */
export const IMPERSONATION_IDLE_TIMEOUT_MINUTES = 30;

/** 模擬身分相關稽核 actionCode（中文 action 另見 audit.ts）。 */
export const IMPERSONATION_ACTION_CODES = {
start: "impersonation.start",
exit: "impersonation.exit",
autoExit: "impersonation.auto_exit",
} as const;

export interface ImpersonationSession {
/** 實際登入的管理者職編（Auth 身分，後端 rules 認的仍是這個人）。 */
adminStaffId: string;
adminName: string;
/** 被模擬者職編（前端身分，UI／權限／寫入 actor 都以這個人為準）。 */
targetStaffId: string;
targetName: string;
startedAt: string;
lastActivityAt: string;
}

export interface ImpersonationCandidate {
staffId: string;
name: string;
unitName: string;
title: string;
status: string;
}

/**
* 切換前檢查（純函式，可單元測試）：
* - 功能開關關閉 → 不可切；非管理員 → 不可切；
* - 目標不存在／職編空白 → 不可切；目標停用 → 不可切；切換成自己 → 不可切。
*/
export function canStartImpersonation(
realUser: { staffId: string; roles: string[]} | null | undefined,
target: { staffId: string; status?: string} | null | undefined,
enabled: boolean = IMPERSONATION_ENABLED_TEST_MODE,
): { ok: boolean; reason: string} {
if (!enabled) return { ok: false, reason: "切換身分功能已關閉（開發測試開關）"};
if (!realUser ||!realUser.roles.includes("系統管理員")) {
return { ok: false, reason: "只有系統管理員可以使用切換身分"};
}
if (!target ||!target.staffId) return { ok: false, reason: "請先選擇要模擬的人員"};
if (target.status === "停用") return { ok: false, reason: "此帳號已停用，不可切換"};
if (target.staffId === realUser.staffId) return { ok: false, reason: "不可切換成自己"};
return { ok: true, reason: ""};
}

export function buildImpersonationSession(
admin: StaffProfile,
target: StaffProfile,
now: Date = new Date(),
): ImpersonationSession {
const at = now.toISOString();
return {
adminStaffId: admin.staffId,
adminName: admin.name,
targetStaffId: target.staffId,
targetName: target.name,
startedAt: at,
lastActivityAt: at,
};
}

/** 頂端橫幅文字：正在模擬：姓名（職編），原管理者：姓名（職編）。 */
export function impersonationBannerText(session: ImpersonationSession): string {
return `正在模擬：${session.targetName}（${session.targetStaffId}），原管理者：${session.adminName}（${session.adminStaffId}）`;
}

/** 閒置是否已超過上限（純函式；nowMs 預設 Date.now()）。 */
export function shouldAutoExit(
session: ImpersonationSession,
nowMs: number = Date.now(),
timeoutMinutes: number = IMPERSONATION_IDLE_TIMEOUT_MINUTES,
): boolean {
const last = Date.parse(session.lastActivityAt);
if (Number.isNaN(last)) return true;
return nowMs - last > timeoutMinutes * 60_000;
}

/**
* 稽核雙身分標記（定案 6.A）：稽核記成「管理者以某人身分操作」，兩個身分都寫。
* actor 欄位本身仍是實際登入的管理者（Auth 身分），detail 帶上被模擬者，
* 所以單看一筆稽核就能知道是誰、以誰的身分、做了什麼。
*/
export function impersonationAuditDetail(
session: ImpersonationSession,
detail?: string,
): string {
const prefix =
`管理者 ${session.adminName}（${session.adminStaffId}）` +
`以 ${session.targetName}（${session.targetStaffId}）身分操作`;
return detail? `${prefix}：${detail}`: prefix;
}

/** 選人搜尋：職編／姓名／單位含關鍵字即命中（不分大小寫，純函式）。 */
export function matchImpersonationCandidate(
candidate: ImpersonationCandidate,
keyword: string,
): boolean {
const kw = keyword.trim().toLowerCase();
if (!kw) return true;
return [candidate.staffId, candidate.name, candidate.unitName, candidate.title]
.some((field) => field.toLowerCase().includes(kw));
}

/* ------------------------------------------------------------------ */
/* 模組層級的進行中 session（僅供 audit.ts 的 logAudit 自動標記用） */
/* ------------------------------------------------------------------ */
/** 模擬期間所有經 logAudit 寫入的稽核，detail 都會自動帶上雙身分標記。 */
let activeSession: ImpersonationSession | null = null;

export function setActiveImpersonationSession(
session: ImpersonationSession | null,
): void {
activeSession = session;
}

export function getActiveImpersonationSession(): ImpersonationSession | null {
return activeSession;
}
