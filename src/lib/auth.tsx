import { loadRefCollection } from "./refLoad";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
  type User as FirebaseUser,
} from "firebase/auth";
import { doc, getDoc, updateDoc } from "./db";
// 寄信記錄在「尚未登入」時寫入，不能走雙寫層（Supabase 需登入身分），直接寫 Firestore
import { addDoc, collection as rawCollection, serverTimestamp } from "firebase/firestore";
import { getFirebaseAuth, getFirebaseDb } from "./firebase";
import { isDemoMode, setDemoMode } from "./demoMode";
import { loadDemoStore } from "./demoLoader";
import { clearRefCache } from "./refCache";
import { activeRolesForReviewerExpiry, isReviewerAccessActive } from "./reviewerValidity";
import { parseMemberships, type Membership } from "./roleIdentity";
import { buildRoleMetaMap, type RoleMetaMap } from "./orgMeta";
import { setMaintenanceAdmin } from "./maintenance";
import { getClientIp } from "./clientIp";
import {
  AUTH_ACTION_CODES,
  logAudit,
  logLoginFailureAttempt,
  writeAuditLog,
} from "./audit";
import {
  buildImpersonationSession,
  canStartImpersonation,
  IMPERSONATION_ACTION_CODES,
  IMPERSONATION_ENABLED_TEST_MODE,
  IMPERSONATION_IDLE_TIMEOUT_MINUTES,
  impersonationAuditDetail,
  setActiveImpersonationSession,
  shouldAutoExit,
  type ImpersonationSession,
} from "./impersonation";

/** 登入時載入的角色詮釋資料快取（效期計時器共用，避免每 30 秒重讀）。 */
let cachedRoleMeta: RoleMetaMap | undefined;

/** 取 Firebase 錯誤碼（去 auth/ 前綴，限 40 字；只記 Firebase 回的粒度） */
function authErrorCode(error: unknown): string {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code: unknown }).code)
      : "";
  return code.replace(/^auth\//, "").slice(0, 40) || "unknown";
}

function currentUserAgent(): string {
  return typeof navigator !== "undefined" ? navigator.userAgent : "";
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

/** 認證信與登入共用的信箱網域：帳號信箱一律是「職編@kmuh.org.tw」。 */
export const STAFF_MAIL_DOMAIN = "kmuh.org.tw";

/**
 * 整理使用者輸入的職編：全形轉半形、移除所有空白；
 * 若誤輸入完整信箱（含 @），只取 @ 前面的職編。
 */
export function normalizeStaffId(input: string): string {
  const folded = input.normalize("NFKC").replace(/\s+/g, "");
  const at = folded.indexOf("@");
  return at >= 0 ? folded.slice(0, at) : folded;
}

/**
 * 院內信箱的帳號部分：職編去掉開頭的 0（例如職編 0930462 → 信箱 930462@kmuh.org.tw）。
 * 全是 0 時保留原值，避免變成空字串。
 */
export function staffMailLocal(staffId: string): string {
  const id = normalizeStaffId(staffId);
  const stripped = id.replace(/^0+/, "");
  return stripped === "" ? id : stripped;
}

/**
 * 查人用的職編正規化（v1.88.10）：先 normalizeStaffId，再去掉開頭的 0
 * （例如條碼掃到 0930462 → 930462；人員檔職編本來就不帶開頭 0，掃描／手輸含 0
 * 會比對不到）。全是 0 時保留一位 0，避免變成空字串。
 */
export function canonicalStaffId(input: string): string {
  const id = normalizeStaffId(input);
  if (id === "") return "";
  const stripped = id.replace(/^0+/, "");
  return stripped === "" ? "0" : stripped;
}

/** 登入用 email 合成規則：信箱＝職編去掉開頭 0＋@kmuh.org.tw（認證連結也寄到此信箱） */
export function staffEmail(staffId: string): string {
  return `${staffMailLocal(staffId)}@${STAFF_MAIL_DOMAIN}`;
}

/**
 * 由登入帳號還原「人員檔的職編」：信箱去掉了開頭的 0，所以優先讀 Firebase 自訂標記 staffId
 * （建立帳號時寫入，Firestore 規則與 Supabase 也讀同一個標記）；沒有標記的帳號
 * （例如手動建立的 admin@kmuh.org.tw）退回信箱 @ 前面的部分。
 */
async function resolveStaffId(user: FirebaseUser, forceRefresh = false): Promise<string> {
  try {
    const token = await user.getIdTokenResult(forceRefresh);
    const claim = token.claims.staffId;
    if (typeof claim === "string" && claim !== "") return claim;
  } catch {
    /* 取不到標記時退回信箱 */
  }
  return (user.email ?? "").split("@")[0] ?? "";
}

/**
 * 帳號開通（v1.83.0）：管理員匯入人員檔後，由 GitHub Actions（provision-auth-accounts）
 * 為尚無登入帳號者建立 Firebase 帳號（隨機密碼、無人知道）。人員在登入頁按「開通帳號／
 * 忘記密碼」，系統以 Firebase 內建信寄認證連結到「職編@kmuh.org.tw」，點連結自設密碼。
 * 不再有「初始密碼＝職編」的約定。展示帳號 demo／demo 不適用。
 */

export interface StaffProfile {
  staffId: string;
  name: string;
  unitCode: string;
  unitName: string;
  /** 職稱名稱（v1.12.0：權限交集判斷用；""＝未設定） */
  title: string;
  /** 新版職稱主檔 ID；舊人員資料可能為空，授權時再以職稱＋單位唯一比對。 */
  titleId: string;
  roles: string[];
  /** 僅保留明確儲存的群組成員角色，不把舊角色聯集擴散至多個群組。 */
  memberships: Membership[];
  reviewerAccessExpiresAt: string;
  /** v1.58.0：督導負責的單位代碼（僅督導職稱時設定；承接舊督導轄區群組）；v1.87.0：改由職稱成員管理頁的督導頁設定 */
  titleUnitCodes: string[];
  mustChangePassword: boolean;
  /** 首次成功登入時間（ISO；空字串＝尚未開通／從未登入） */
  activatedAt: string;
}

interface AuthContextValue {
  /**
   * 目前前端身分：未模擬時＝實際登入者；模擬期間＝被模擬者
   * （權限、側邊欄、待辦、審核指派都以這個人為準）。
   */
  user: StaffProfile | null;
  /** 實際登入者（Auth 身分；模擬期間與 user 不同，後端 rules 認的仍是這個人）。 */
  realUser: StaffProfile | null;
  firebaseUser: FirebaseUser | null;
  loading: boolean;
  needsPasswordChange: boolean;
  login: (staffId: string, password: string) => Promise<void>;
  changePassword: (newPassword: string) => Promise<void>;
  logout: () => Promise<void>;
  /** 進行中的模擬 session（null＝未模擬）。DEV-ONLY，見 src/lib/impersonation.ts。 */
  impersonation: ImpersonationSession | null;
  /** 閒置自動退出後的提示（顯示過後由 clearImpersonationNotice 清除）。 */
  impersonationNotice: string;
  clearImpersonationNotice: () => void;
  /** 開始模擬（只限系統管理員；失敗時 throw 中文訊息）。 */
  startImpersonation: (staffId: string) => Promise<StaffProfile>;
  /** 結束模擬、回到管理者身分（manual＝手動，auto＝閒置逾時）。 */
  stopImpersonation: (reason?: "manual" | "auto") => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

/** 展示模式假使用者：不經 Firebase Auth，所有資料走記憶體 */
const DEMO_USER: StaffProfile = {
  staffId: "demo",
  name: "展示管理員",
  unitCode: "",
  unitName: "",
  title: "督導",
  titleId: "",
  roles: ["系統管理員"],
  memberships: [],
  reviewerAccessExpiresAt: "",
  titleUnitCodes: [],
  mustChangePassword: false,
  activatedAt: "",
};

function toAuthErrorMessage(error: unknown): string {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code: unknown }).code)
      : "";
  switch (code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "職編或密碼錯誤";
    case "auth/invalid-email":
      return "職編格式不正確，請只輸入職編（不是輸入完整Email信箱）";
    case "auth/user-disabled":
      return "此帳號已停用，請聯絡系統管理員";
    case "auth/too-many-requests":
      return "嘗試次數過多，請稍後再試";
    case "auth/quota-exceeded":
      return "今日寄信額度已用完，請明天再試或聯絡系統管理員";
    case "auth/network-request-failed":
      return "網路連線失敗，請檢查網路後再試";
    case "auth/operation-not-allowed":
      return "登入功能尚未啟用，請聯絡系統管理員";
    case "auth/weak-password":
      return "新密碼強度不足，請使用至少 6 個字元";
    case "auth/requires-recent-login":
      return "安全驗證逾時，請重新登入後再變更密碼";
    default:
      return error instanceof Error && error.message
        ? error.message
        : "登入失敗，請稍後再試";
  }
}

/**
 * 寄送開通／重設密碼認證連結（Firebase 內建信，Spark 每日上限 150 封，見 README）。
 * 一律回傳成功訊息，不透露職編是否存在；實際錯誤只擋格式與頻率。
 */
/**
 * 寄信記錄（v1.84.0，前端回報、僅供參考）：寄信當下尚未登入，Spark 沒有後端可可靠記錄，
 * 所以由登入頁回報到 mailLogs（規則限制欄位與大小，僅管理員可讀）。任何人都可能偽造或灌入，
 * 記錄失敗也不影響寄信。
 */
function logMailAttempt(staffId: string, result: string): void {
  try {
    void addDoc(rawCollection(getFirebaseDb(), "mailLogs"), {
      staffId: staffId.slice(0, 32),
      result,
      source: "client",
      at: serverTimestamp(),
    }).catch(() => undefined);
  } catch {
    /* 記錄失敗不影響寄信 */
  }
}

export async function requestActivationMail(staffId: string): Promise<void> {
  const id = normalizeStaffId(staffId);
  if (!id) throw new Error("請輸入職編");
  try {
    await sendPasswordResetEmail(getFirebaseAuth(), staffEmail(id));
    logMailAttempt(id, "accepted");
  } catch (error) {
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? String((error as { code: unknown }).code)
        : "other";
    logMailAttempt(id, code.replace(/^auth\//, "").slice(0, 40));
    // 帳號不存在（尚未建立／職編錯誤）不告知，避免被拿來探測職編
    if (code === "auth/user-not-found") return;
    throw new Error(toAuthErrorMessage(error));
  }
}

/** 人員檔 raw → StaffProfile（登入與模擬身分共用；不做 signOut 等副作用）。 */
function profileFromRaw(
  staffId: string,
  raw: Record<string, unknown>,
  roleMeta: RoleMetaMap | undefined,
): StaffProfile {
  const storedRoles = Array.isArray(raw.roles) ? raw.roles.map(String) : [];
  const memberships = parseMemberships(raw.memberships);
  const reviewerAccessExpiresAt =
    typeof raw.reviewerAccessExpiresAt === "string" ? raw.reviewerAccessExpiresAt : "";
  const roles = activeRolesForReviewerExpiry(storedRoles, reviewerAccessExpiresAt, new Date(), roleMeta);
  const titleUnitCodes = Array.isArray(raw.titleUnitCodes)
    ? raw.titleUnitCodes.map(String)
    : [];
  return {
    staffId,
    name: typeof raw.name === "string" ? raw.name : staffId,
    unitCode: typeof raw.unitCode === "string" ? raw.unitCode : "",
    unitName: typeof raw.unitName === "string" ? raw.unitName : "",
    title: typeof raw.title === "string" ? raw.title : "",
    titleId: typeof raw.titleId === "string" ? raw.titleId : "",
    roles,
    memberships,
    reviewerAccessExpiresAt,
    titleUnitCodes,
    mustChangePassword: raw.mustChangePassword === true,
    activatedAt: typeof raw.activatedAt === "string" ? raw.activatedAt : "",
  };
}

/**
 * 模擬身分載入被模擬者 profile（v1.89.53 DEV-ONLY）：
 * 讀 users 文件；不存在或停用回傳 null（不登出、不報錯，由呼叫端決定訊息）；
 * 不碰對方密碼或 token。
 */
export async function loadStaffProfileForImpersonation(
  staffId: string,
): Promise<StaffProfile | null> {
  const snapshot = await getDoc(doc(getFirebaseDb(), "users", staffId));
  if (!snapshot.exists()) return null;
  const raw = snapshot.data() as Record<string, unknown>;
  if (raw.status === "停用") return null;
  let roleMeta = cachedRoleMeta;
  if (!roleMeta) {
    try {
      const roleSnap = await loadRefCollection("roles");
      roleMeta = buildRoleMetaMap(
        roleSnap.docs.map((d) => {
          const v = d.data() as Record<string, unknown>;
          return {
            name: typeof v.name === "string" ? v.name : d.id,
            levelId: v.levelId,
          };
        }),
      );
    } catch {
      roleMeta = undefined;
    }
    cachedRoleMeta = roleMeta;
  }
  return profileFromRaw(staffId, raw, roleMeta);
}

async function loadProfile(
  staffId: string,
  onSecondStageFailure?: (failureCode: string, reason: string) => void,
): Promise<StaffProfile> {
  const db = getFirebaseDb();
  const snapshot = await getDoc(doc(db, "users", staffId));
  if (!snapshot.exists()) {
    // v1.89.11：第二階段失敗（Auth 成功、人員檔不存在）在 signOut 之前記一筆
    // 登入失敗（寫 authLoginAttempts，未登入／登出後仍可寫），再登出、再報錯。
    onSecondStageFailure?.("profile-not-found", "找不到人員資料");
    await signOut(getFirebaseAuth());
    throw new Error("找不到人員資料，請聯絡系統管理員");
  }
  const raw = snapshot.data();
  if (raw.status === "停用") {
    // v1.89.11：同上，帳號停用亦在 signOut 之前記一筆登入失敗。
    onSecondStageFailure?.("account-disabled", "帳號已停用");
    await signOut(getFirebaseAuth());
    throw new Error("此帳號已停用，請聯絡系統管理員");
  }
  // v1.40.5：效期清理改以角色類別判斷（載入 roles 集合建詮釋資料；
  // 讀取失敗時退回舊名稱推導，不阻擋登入）
  let roleMeta;
  try {
    const roleSnap = await loadRefCollection("roles");
    roleMeta = buildRoleMetaMap(
      roleSnap.docs.map((d) => {
        const v = d.data() as Record<string, unknown>;
        return {
          name: typeof v.name === "string" ? v.name : d.id,
          levelId: v.levelId,
        };
      }),
    );
  } catch {
    roleMeta = undefined;
  }
  cachedRoleMeta = roleMeta;
  return profileFromRaw(staffId, raw, roleMeta);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [user, setUser] = useState<StaffProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [needsPasswordChange, setNeedsPasswordChange] = useState(false);
  // v1.89.53 模擬身分（DEV-ONLY）：user 仍是實際登入的管理者；
  // effectiveUser 才是前端各處看到的身分（模擬期間＝被模擬者）。
  const [impersonation, setImpersonation] = useState<{
    session: ImpersonationSession;
    target: StaffProfile;
  } | null>(null);
  const [impersonationNotice, setImpersonationNotice] = useState("");
  const lastImpersonationActivityRef = useRef(0);
  const effectiveUser = impersonation ? impersonation.target : user;

  useEffect(() => {
    // 展示模式：直接恢復 demo session，不訂閱 Firebase Auth
    if (isDemoMode()) {
      setFirebaseUser(null);
      setUser(DEMO_USER);
      setNeedsPasswordChange(false);
      setLoading(false);
      return;
    }
    const auth = getFirebaseAuth();
    const unsubscribe = onAuthStateChanged(auth, async (current) => {
      setFirebaseUser(current);
      if (!current?.email) {
        // 登出／Auth 失效時模擬一併結束（後端身分已不在，模擬無意義）。
        setImpersonation(null);
        setActiveImpersonationSession(null);
        setUser(null);
        setNeedsPasswordChange(false);
        setLoading(false);
        return;
      }
      try {
        const staffId = await resolveStaffId(current);
        const profile = await loadProfile(staffId);
        setUser(profile);
        // v1.41.0 流量控管：管理員在維護期間豁免攔截
        setMaintenanceAdmin(profile.roles.includes("系統管理員"));
        setNeedsPasswordChange(profile.mustChangePassword);
      } catch {
        setUser(null);
        setMaintenanceAdmin(false);
        setNeedsPasswordChange(false);
      } finally {
        setLoading(false);
      }
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    const expiry = user?.reviewerAccessExpiresAt;
    if (!expiry || !isReviewerAccessActive(expiry)) return;
    const timer = window.setInterval(() => {
      if (isReviewerAccessActive(expiry)) return;
      window.clearInterval(timer);
      setUser((current) => {
        if (!current) return current;
        const roles = activeRolesForReviewerExpiry(current.roles, expiry, new Date(), cachedRoleMeta);
        return roles.length === current.roles.length ? current : { ...current, roles };
      });
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [user?.reviewerAccessExpiresAt]);

  /* ---------------------------------------------------------------- */
  /* v1.89.53 模擬身分（DEV-ONLY，見 src/lib/impersonation.ts）        */
  /* ---------------------------------------------------------------- */
  const stopImpersonation = useCallback((reason: "manual" | "auto" = "manual") => {
    if (!impersonation) return;
    const { session } = impersonation;
    setActiveImpersonationSession(null);
    setImpersonation(null);
    // 換回管理者：清空參考快取（換身分不沿用上一人的記憶體快取，見 v1.28 登出做法）。
    clearRefCache();
    if (reason === "auto") {
      setImpersonationNotice(
        `已因閒置 ${IMPERSONATION_IDLE_TIMEOUT_MINUTES} 分鐘，自動回到管理者身分。`,
      );
    }
    logAudit(getFirebaseDb(), {
      actor: session.adminStaffId,
      actorName: session.adminName,
      action: reason === "auto" ? "模擬身分自動退出" : "結束模擬身分",
      actionCode:
        reason === "auto"
          ? IMPERSONATION_ACTION_CODES.autoExit
          : IMPERSONATION_ACTION_CODES.exit,
      targetType: "impersonation",
      targetId: session.targetStaffId,
      detail: impersonationAuditDetail(
        session,
        reason === "auto" ? "閒置逾時自動退出" : "回到管理者身分",
      ),
    });
  }, [impersonation]);

  const startImpersonation = useCallback(
    async (staffId: string): Promise<StaffProfile> => {
      if (!IMPERSONATION_ENABLED_TEST_MODE) {
        throw new Error("切換身分功能已關閉（開發測試開關）");
      }
      if (isDemoMode()) throw new Error("展示模式不可切換身分");
      if (!user || !user.roles.includes("系統管理員")) {
        throw new Error("只有系統管理員可以使用切換身分");
      }
      const trimmed = normalizeStaffId(staffId);
      const preCheck = canStartImpersonation(user, { staffId: trimmed }, true);
      if (!preCheck.ok) throw new Error(preCheck.reason);
      // 不需對方密碼：只讀人員檔載入被模擬者的 roles／單位／memberships。
      const target = await loadStaffProfileForImpersonation(trimmed);
      if (!target) throw new Error("找不到人員資料或帳號已停用");
      const finalCheck = canStartImpersonation(user, { staffId: target.staffId }, true);
      if (!finalCheck.ok) throw new Error(finalCheck.reason);
      clearRefCache();
      const session = buildImpersonationSession(user, target);
      setActiveImpersonationSession(session);
      setImpersonation({ session, target });
      lastImpersonationActivityRef.current = Date.now();
      setImpersonationNotice("");
      logAudit(getFirebaseDb(), {
        actor: user.staffId,
        actorName: user.name,
        action: "開始模擬身分",
        actionCode: IMPERSONATION_ACTION_CODES.start,
        targetType: "impersonation",
        targetId: target.staffId,
        detail: impersonationAuditDetail(session, "開始模擬"),
      });
      return target;
    },
    [user],
  );

  const clearImpersonationNotice = useCallback(() => {
    setImpersonationNotice("");
  }, []);

  // 閒置自動退出：操作（點擊／按鍵）即刷新最後活動時間；每 30 秒檢查一次。
  useEffect(() => {
    if (!impersonation) return;
    const bump = () => {
      lastImpersonationActivityRef.current = Date.now();
    };
    window.addEventListener("pointerdown", bump);
    window.addEventListener("keydown", bump);
    const timer = window.setInterval(() => {
      const session = {
        ...impersonation.session,
        lastActivityAt: new Date(lastImpersonationActivityRef.current).toISOString(),
      };
      if (shouldAutoExit(session)) stopImpersonation("auto");
    }, 30_000);
    return () => {
      window.removeEventListener("pointerdown", bump);
      window.removeEventListener("keydown", bump);
      window.clearInterval(timer);
    };
  }, [impersonation, stopImpersonation]);

  // 維護期間豁免改看前端身分：管理者模擬非管理者時不再豁免攔截。
  useEffect(() => {
    setMaintenanceAdmin(effectiveUser?.roles.includes("系統管理員") ?? false);
  }, [effectiveUser]);

  const login = useCallback(async (staffId: string, password: string) => {
    const trimmed = normalizeStaffId(staffId);
    if (!trimmed || !password) {
      throw new Error("請輸入職編與密碼");
    }
    // 展示帳號：不經 Firebase，所有操作只寫入記憶體；demo 登入不記稽核（Q6）
    if (trimmed === "demo" && password === "demo") {
      await loadDemoStore(); // 展示資料層延遲載入：先載入再切換模式
      setDemoMode(true);
      setFirebaseUser(null);
      setUser(DEMO_USER);
      setNeedsPasswordChange(false);
      return;
    }
    // v1.89.11：IP 與 signIn 並行取得，不阻塞登入；取不到記空，絕不擋登入（Q2）
    const ipPromise = getClientIp();
    // 第二階段失敗（人員檔不存在／帳號停用）由 loadProfile 回呼記一筆，
    // catch 不再重記，避免同一失敗記兩筆。
    let secondStageFailureLogged = false;
    const onSecondStageFailure = (failureCode: string, reason: string) => {
      secondStageFailureLogged = true;
      void ipPromise.then((ip) =>
        logLoginFailureAttempt({
          attemptedStaffId: trimmed,
          failureCode,
          reason,
          ip,
          userAgent: currentUserAgent(),
        }),
      );
    };
    try {
      const auth = getFirebaseAuth();
      const cred = await signInWithEmailAndPassword(auth, staffEmail(trimmed), password);
      // 以標記還原人員檔職編（輸入 930462 或 0930462 都會對到同一個人）
      const resolvedId = (await resolveStaffId(cred.user, true)) || trimmed;
      let profile = await loadProfile(resolvedId, onSecondStageFailure);
      // v1.83.0：首次成功登入記下開通時間（供排程提醒「尚未開通的審查員」；失敗不擋登入）
      if (!profile.activatedAt) {
        const activatedAt = new Date().toISOString();
        try {
          await updateDoc(doc(getFirebaseDb(), "users", resolvedId), { activatedAt });
          profile = { ...profile, activatedAt };
        } catch {
          /* 寫入失敗不影響登入，下次登入再補 */
        }
      }
      setUser(profile);
      // v1.41.0 流量控管：管理員在維護期間豁免攔截
      setMaintenanceAdmin(profile.roles.includes("系統管理員"));
      setNeedsPasswordChange(profile.mustChangePassword);
      // v1.89.11：成功登入寫稽核（走雙寫，fire-and-forget，寫入失敗不擋登入）
      void ipPromise.then((ip) =>
        logAudit(getFirebaseDb(), {
          actor: resolvedId,
          actorName: profile.name,
          action: "登入",
          actionCode: AUTH_ACTION_CODES.login,
          targetType: "auth",
          targetId: resolvedId,
          ip,
          userAgent: currentUserAgent(),
        }),
      );
    } catch (error) {
      // v1.89.11：Auth 失敗（職編或密碼錯誤等）寫登入失敗紀錄（authLoginAttempts，
      // raw Firestore 只寫 Firebase）；失敗原因只記 Firebase 回的粒度，
      // 不區分帳號不存在 vs 密碼錯。第二階段失敗已由回呼記過，不重記。
      if (!secondStageFailureLogged) {
        const failureCode = authErrorCode(error);
        void ipPromise.then((ip) =>
          logLoginFailureAttempt({
            attemptedStaffId: trimmed,
            failureCode,
            ip,
            userAgent: currentUserAgent(),
          }),
        );
      }
      throw new Error(toAuthErrorMessage(error));
    }
  }, []);

  const changePassword = useCallback(
    async (newPassword: string) => {
      // 展示模式：直接成功，不做任何事
      if (isDemoMode()) {
        setNeedsPasswordChange(false);
        return;
      }
      const auth = getFirebaseAuth();
      const current = auth.currentUser;
      if (!current || !user) {
        throw new Error("請先登入");
      }
      if (newPassword.length < 6) {
        throw new Error("新密碼至少需要 6 個字元");
      }
      try {
        await updatePassword(current, newPassword);
        await updateDoc(doc(getFirebaseDb(), "users", user.staffId), {
          mustChangePassword: false,
        });
        setNeedsPasswordChange(false);
        setUser({ ...user, mustChangePassword: false });
      } catch (error) {
        throw new Error(toAuthErrorMessage(error));
      }
    },
    [user],
  );

  const logout = useCallback(async () => {
    // v1.89.53：登出前先結束模擬（寫結束稽核），再走原本的登出流程。
    if (impersonation) stopImpersonation("manual");
    setActiveImpersonationSession(null);
    // v1.28 階段 4：登出清空參考快取（換帳號不沿用上一人的記憶體快取）
    clearRefCache();
    // v1.41.0 流量控管：登出即取消管理員豁免
    setMaintenanceAdmin(false);
    if (isDemoMode()) {
      setDemoMode(false);
      setUser(null);
      setFirebaseUser(null);
      setNeedsPasswordChange(false);
      return;
    }
    // v1.89.11：明確按登出才記（Q5，關分頁不記）。signOut 之前寫稽核（走雙寫），
    // 寫入失敗或逾時不擋登出：IP 最多等 1.5 秒、寫入最多等 3 秒。
    if (user) {
      try {
        const ip = await Promise.race([
          getClientIp(),
          delay(1500).then(() => ""),
        ]);
        await Promise.race([
          writeAuditLog(getFirebaseDb(), {
            actor: user.staffId,
            actorName: user.name,
            action: "登出",
            actionCode: AUTH_ACTION_CODES.logout,
            targetType: "auth",
            targetId: user.staffId,
            ip,
            userAgent: currentUserAgent(),
          }),
          delay(3000),
        ]);
      } catch {
        /* 稽核寫入失敗不擋登出 */
      }
    }
    await signOut(getFirebaseAuth());
    setUser(null);
    setFirebaseUser(null);
    setNeedsPasswordChange(false);
  }, [user, impersonation, stopImpersonation]);

  const value = useMemo(
    () => ({
      // 前端身分：模擬期間是被模擬者；realUser 才是實際登入的管理者。
      user: effectiveUser,
      realUser: user,
      firebaseUser,
      loading,
      needsPasswordChange,
      login,
      changePassword,
      logout,
      impersonation: impersonation?.session ?? null,
      impersonationNotice,
      clearImpersonationNotice,
      startImpersonation,
      stopImpersonation,
    }),
    [
      effectiveUser,
      user,
      firebaseUser,
      loading,
      needsPasswordChange,
      login,
      changePassword,
      logout,
      impersonation,
      impersonationNotice,
      clearImpersonationNotice,
      startImpersonation,
      stopImpersonation,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth 必須在 AuthProvider 內使用");
  }
  return context;
}
