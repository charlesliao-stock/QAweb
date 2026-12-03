/**
 * 文件管理（第 1 期骨架，v1.89.15＋第 1 期；不升版）。
 *
 * - 集合名沿用 guidelineDocs：firestore.rules 與 supabase/03-rls.sql 已預先放行
 *  （ganshi 類：登入可讀、幹事可寫），全程式原本零引用，本模組首次使用。
 * - 資料層一律走 src/lib/db.ts 雙寫，勿直接 import "firebase/firestore"。
 * - 第 1 期只做：清單＋查詢、CRUD＋狀態、品管審核表欄位佔位。
 *   審核流程（第 2 期）、版本凍結（第 3 期）、定期修審提醒（第 4 期）
 *   皆未做；本檔的審查表欄位與狀態切換皆為佔位，待 T1／T4 定案後收斂。
 * - 第 2 期（2026-12-03 定案，T1 B／T4 可設定佔位）：動態簽核模板
 *   （依文件種類增減關卡，預設附件三段）、兩段審查閘門、退回重送、
 *   自審阻擋、審核完成才列正式文件；T4 提醒只存設定欄位佔位，
 *   不做自動提醒排程（第 4 期）。版本快照是第 3 期，本期不做。
 */
import { collection, doc, getDoc, getDocs, setDoc } from "./db";
import { getFirebaseDb } from "./firebase";
import { logAudit } from "./audit";

export const DOCUMENTS_COLLECTION = "guidelineDocs";

/** 五類文件（規劃書 §3.1；護理指標另分結構／過程／結果，衛教教材另分書面／影音／電子書）。 */
export const DOCUMENT_CATEGORIES = [
  "照護標準",
  "護理技術",
  "作業指導書",
  "護理指標",
  "衛教教材",
] as const;
export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];

/** 子類：照護標準（專科／技術／管路）、護理指標（結構／過程／結果）、衛教教材（書面／影音／電子書）。 */
export const DOCUMENT_SUBCATEGORIES: Record<DocumentCategory, string[]> = {
  照護標準: ["專科", "技術", "管路"],
  護理技術: [],
  作業指導書: [],
  護理指標: ["結構類", "過程類", "結果類"],
  衛教教材: ["書面", "影音", "電子書"],
};

/** 第 1 期狀態（規劃書 §3.3 的完整狀態機見第 2 期；廢止先只做狀態與前檢查佔位）。 */
export const DOCUMENT_STATUSES = ["草稿", "送審中", "正式", "廢止"] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];

/** 品管審查表確認項目（附件《護理標準文件審查表》第 4 項確認事項）。 */
export const REVIEW_CONFIRM_ITEMS = [
  "大綱",
  "編排",
  "日期",
  "字型",
  "參考資料",
  "內容",
  "衛教表面效度",
  "圖／照片／影片／音樂來源",
] as const;

/**
 * 品管審核表欄位佔位（規劃書 §3.2）：
 * 編號／主題由系統自動抓取（表單帶入，不另填）；
 * 確認項目由送審者勾選；
 * 簽名欄先雙留——系統簽核與手機／平板簽名／輸入記名三種方式都留欄位，
 * 待 T1／T4-4 定案後再收斂為一種，現階段不寫死只能一種。
 */
export interface DocumentReviewForm {
  /** 確認項目勾選（項目 → 是否已確認）。 */
  confirmChecked: Record<string, boolean>;
  /** 簽名方式（未定案前三種並列，擇一填寫）。 */
  signatureMethod: "" | "系統簽核" | "手機／平板簽名" | "輸入記名";
  /** 簽名人姓名（輸入記名時填；系統簽核時為簽核者姓名快照）。 */
  signedName: string;
  /** 簽名時間（ISO 日期字串）。 */
  signedAt: string;
  /** 簽名備註（例如手機／平板簽名圖檔存放位置，待 T1 加註定案）。 */
  signatureNote: string;
}

export function emptyReviewForm(): DocumentReviewForm {
  return {
    confirmChecked: {},
    signatureMethod: "",
    signedName: "",
    signedAt: "",
    signatureNote: "",
  };
}

/* ------------------------------------------------------------------ */
/* 第 2 期：審核流程（T1 B 動態模板＋兩段審查）                        */
/* ------------------------------------------------------------------ */

/** 審查段：專業審查在前，行政審查在後；專業未全部完成不開放行政。 */
export type ApprovalPhase = "專業審查" | "行政審查";
export type ApprovalDecision = "待審核" | "核准" | "退回";

/** 單一關卡（寫進文件主檔，隨文件走；退回後整鏈重置重跑，見 T2）。 */
export interface DocumentApprovalStep {
  phase: ApprovalPhase;
  /** 關卡角色：只可用下方固定清單，不可自創新名稱。 */
  role: string;
  /** 具名指派（專家、審查員須由送審／組長指定；未指定時依角色／職稱判斷）。 */
  assigneeId?: string;
  assigneeName?: string;
  decision: ApprovalDecision;
  note?: string;
  decidedBy?: string;
  decidedAt?: string;
}

/** 模板的一關：開關＋順序可調，角色與段別固定（不可新增關卡名稱）。 */
export interface DocumentApprovalTemplateStep {
  phase: ApprovalPhase;
  role: string;
  enabled: boolean;
}

/**
 * 預設模板＝附件三段（專業審查→督導→行政審查）：
 * 專業審查 2 位專家＋督導；行政審查 審查員→組長→品管組召集人→副主任。
 * 兩位專家是同一角色的兩個名額，順序即審核順序。
 */
export const DEFAULT_APPROVAL_TEMPLATE_STEPS: DocumentApprovalTemplateStep[] = [
  { phase: "專業審查", role: "專家", enabled: true },
  { phase: "專業審查", role: "專家", enabled: true },
  { phase: "專業審查", role: "督導", enabled: true },
  { phase: "行政審查", role: "審查員", enabled: true },
  { phase: "行政審查", role: "組長", enabled: true },
  { phase: "行政審查", role: "品管組召集人", enabled: true },
  { phase: "行政審查", role: "副主任", enabled: true },
];

/** 模板允許的（段別，角色）組合——設定頁只開關／排序這些，不新增。 */
export const APPROVAL_TEMPLATE_STEP_KEYS = DEFAULT_APPROVAL_TEMPLATE_STEPS.map(
  (step) => `${step.phase}／${step.role}`,
);

export function cloneTemplateSteps(
  steps: DocumentApprovalTemplateStep[] = DEFAULT_APPROVAL_TEMPLATE_STEPS,
): DocumentApprovalTemplateStep[] {
  return steps.map((step) => ({ ...step }));
}

/** 模板 key：子類優先（例如「衛教教材／影音」），無子類用類別；皆無用預設。 */
export function templateKeyFor(category: string, subCategory: string): string {
  if (subCategory.trim()) return `${category}／${subCategory.trim()}`;
  if (category.trim()) return category.trim();
  return "預設";
}

/** 依文件種類取模板（子類→類別→預設，缺值一律退回預設七關）。 */
export function resolveApprovalTemplateSteps(
  templates: Record<string, DocumentApprovalTemplateStep[]>,
  category: string,
  subCategory: string,
): DocumentApprovalTemplateStep[] {
  const key = templateKeyFor(category, subCategory);
  const exact = templates[key];
  if (Array.isArray(exact) && exact.length > 0) return cloneTemplateSteps(exact);
  if (subCategory.trim()) {
    const byCategory = templates[category.trim()];
    if (Array.isArray(byCategory) && byCategory.length > 0) return cloneTemplateSteps(byCategory);
  }
  const fallback = templates["預設"];
  if (Array.isArray(fallback) && fallback.length > 0) return cloneTemplateSteps(fallback);
  return cloneTemplateSteps();
}

/** 模板檢核：關卡須是固定清單內的組合，且專業、行政各至少保留一關。 */
export function validateTemplateSteps(steps: DocumentApprovalTemplateStep[]): {
  ok: boolean;
  reason: string;
} {
  const allowed = new Set(APPROVAL_TEMPLATE_STEP_KEYS);
  for (const step of steps) {
    if (!allowed.has(`${step.phase}／${step.role}`)) {
      return { ok: false, reason: `不支援的關卡「${step.phase}／${step.role}」，請只用預設關卡開關與排序。` };
    }
  }
  const enabled = steps.filter((step) => step.enabled);
  if (!enabled.some((step) => step.phase === "專業審查")) {
    return { ok: false, reason: "模板至少須保留一關專業審查。" };
  }
  if (!enabled.some((step) => step.phase === "行政審查")) {
    return { ok: false, reason: "模板至少須保留一關行政審查。" };
  }
  return { ok: true, reason: "" };
}

/** 由模板建出文件當次的關卡（只取開啟的關卡，順序即模板順序）。 */
export function buildApprovalSteps(
  templateSteps: DocumentApprovalTemplateStep[],
): DocumentApprovalStep[] {
  return templateSteps
    .filter((step) => step.enabled)
    .map((step) => ({ phase: step.phase, role: step.role, decision: "待審核" as const }));
}

/**
 * T4「可設定」佔位（第 2 期只存設定，不做自動提醒排程，那是第 4 期）：
 * 提醒天數／次數、逾期升級對象可設；手動發催繳按鈕另見頁面。
 * 預設值未定案（T4 只定「可設定」，未定時限與頻率）：提醒到期前 30 天、
 * 提醒 1 次、逾期升級對象未填，皆為佔位，待 T4 定案後改。
 */
export interface DocumentReviewSettings {
  /** 到期前幾天提醒（可多段，例 [60, 30, 7]；佔位預設 [30]）。 */
  remindDaysBefore: number[];
  /** 提醒次數（佔位預設 1）。 */
  remindTimes: number;
  /** 逾期催繳升級對象（角色名，例「組長／督導」；佔位預設空＝未設定）。 */
  overdueEscalateRole: string;
  /** 是否開放手動發催繳（佔位預設開啟）。 */
  manualRemindEnabled: boolean;
}

export const DEFAULT_DOCUMENT_REVIEW_SETTINGS: DocumentReviewSettings = {
  remindDaysBefore: [30],
  remindTimes: 1,
  overdueEscalateRole: "",
  manualRemindEnabled: true,
};

/** 審核設定（模板＋T4 佔位），存 systemParams/documentApprovalSettings。 */
export interface DocumentApprovalSettings {
  /** 模板：key（類別或類別／子類）→ 關卡清單；缺 key 者用預設七關。 */
  templates: Record<string, DocumentApprovalTemplateStep[]>;
  review: DocumentReviewSettings;
}

export const DOCUMENT_APPROVAL_SETTINGS_DOC = "documentApprovalSettings";

export const DEFAULT_DOCUMENT_APPROVAL_SETTINGS: DocumentApprovalSettings = {
  templates: {},
  review: { ...DEFAULT_DOCUMENT_REVIEW_SETTINGS },
};

function normalizeTemplateSteps(raw: unknown): DocumentApprovalTemplateStep[] | null {
  if (!Array.isArray(raw)) return null;
  const steps: DocumentApprovalTemplateStep[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const phase = row.phase === "行政審查" ? "行政審查" : "專業審查";
    const role = typeof row.role === "string" ? row.role : "";
    if (!role) continue;
    steps.push({ phase, role, enabled: row.enabled !== false });
  }
  return steps.length > 0 ? steps : null;
}

export function normalizeDocumentApprovalSettings(raw: unknown): DocumentApprovalSettings {
  const base: DocumentApprovalSettings = {
    templates: {},
    review: { ...DEFAULT_DOCUMENT_REVIEW_SETTINGS },
  };
  if (!raw || typeof raw !== "object") return base;
  const data = raw as Record<string, unknown>;
  if (data.templates && typeof data.templates === "object") {
    for (const [key, value] of Object.entries(data.templates as Record<string, unknown>)) {
      const steps = normalizeTemplateSteps(value);
      if (steps) base.templates[key] = steps;
    }
  }
  if (data.review && typeof data.review === "object") {
    const review = data.review as Record<string, unknown>;
    const days = Array.isArray(review.remindDaysBefore)
      ? (review.remindDaysBefore as unknown[])
          .map((item) => Number(item))
          .filter((item) => Number.isFinite(item) && item > 0)
      : [];
    base.review = {
      remindDaysBefore: days.length > 0 ? days : [30],
      remindTimes:
        Number.isFinite(Number(review.remindTimes)) && Number(review.remindTimes) > 0
          ? Math.floor(Number(review.remindTimes))
          : 1,
      overdueEscalateRole:
        typeof review.overdueEscalateRole === "string" ? review.overdueEscalateRole : "",
      manualRemindEnabled: review.manualRemindEnabled !== false,
    };
  }
  return base;
}

export async function loadApprovalSettings(): Promise<DocumentApprovalSettings> {
  const snapshot = await getDoc(doc(db(), "systemParams", DOCUMENT_APPROVAL_SETTINGS_DOC));
  if (!snapshot.exists()) return { templates: {}, review: { ...DEFAULT_DOCUMENT_REVIEW_SETTINGS } };
  return normalizeDocumentApprovalSettings(snapshot.data());
}

export async function saveApprovalSettings(
  settings: DocumentApprovalSettings,
  actor: { id: string; name: string },
): Promise<void> {
  await setDoc(
    doc(db(), "systemParams", DOCUMENT_APPROVAL_SETTINGS_DOC),
    { templates: settings.templates, review: settings.review },
    { merge: true },
  );
  logAudit(db(), {
    actor: actor.id,
    actorName: actor.name,
    action: "更新文件審核模板與定期審閱設定",
    targetType: "documentApprovalSettings",
    targetId: DOCUMENT_APPROVAL_SETTINGS_DOC,
    detail: "簽核模板（關卡開關／順序）與 T4 提醒設定佔位",
  });
}

/** 審核軌跡（隨文件主檔存；另寫 auditLogs，見 saveGuidelineDoc）。 */
export interface DocumentHistoryEntry {
  at: string;
  actorId: string;
  actorName: string;
  action: string;
  note?: string;
}

function historyEntry(
  actor: { id: string; name: string },
  action: string,
  note = "",
): DocumentHistoryEntry {
  return { at: new Date().toISOString(), actorId: actor.id, actorName: actor.name, action, ...(note ? { note } : {}) };
}

/** 目前待審的關卡序號（-1＝無待審關卡，即全部核准或尚未送審）。 */
export function currentApprovalStepIndex(item: GuidelineDoc): number {
  return item.approvalSteps.findIndex((step) => step.decision === "待審核");
}

/** 專業審查是否全部完成（行政審查的開門條件）。 */
export function professionalReviewComplete(item: GuidelineDoc): boolean {
  const professional = item.approvalSteps.filter((step) => step.phase === "專業審查");
  return professional.length > 0 && professional.every((step) => step.decision === "核准");
}

/** 審核完成（全部關卡核准）才列正式文件；草稿／審核中不列入。 */
export function isFormalDocument(item: GuidelineDoc): boolean {
  return item.status === "正式";
}

/** 正式文件清單：唯一可用於審查的文件（規劃書 §3.2 生效規則寫死）。 */
export function formalGuidelineDocs(rows: GuidelineDoc[]): GuidelineDoc[] {
  return rows.filter((item) => isFormalDocument(item));
}

export interface ApprovalActor {
  id: string;
  name: string;
  roles: string[];
  title: string;
  isAdmin: boolean;
}

/**
 * 本關可否由某人決定：
 * - 須是目前待審的第一關（依序審核，不可跳關）；
 * - 行政審查關卡須等專業審查全部完成（兩段閘門）；
 * - 送審者／文件負責人不可核准自己（自審阻擋，管理員亦同）；
 * - 資格：管理員，或該關具名指派者，或角色／職稱含該關角色名；
 *   專家無對應職稱／角色，須先具名指派，否則無人可審（刻意擋下）。
 */
export function canDecideStep(
  item: GuidelineDoc,
  index: number,
  actor: ApprovalActor,
): { ok: boolean; reason: string } {
  if (item.status !== "送審中") return { ok: false, reason: "文件不在送審中，無法審核。" };
  const step = item.approvalSteps[index];
  if (!step) return { ok: false, reason: "無此關卡。" };
  if (step.decision !== "待審核") return { ok: false, reason: "此關卡已決定，不可重複審核。" };
  if (index !== currentApprovalStepIndex(item)) {
    return { ok: false, reason: "請依序審核，不可跳關。" };
  }
  if (step.phase === "行政審查" && !professionalReviewComplete(item)) {
    return { ok: false, reason: "專業審查尚未全部完成，不開放行政審查。" };
  }
  if (actor.id === item.submittedBy || actor.id === item.ownerId) {
    return { ok: false, reason: "送審者／文件負責人不可核准自己送審的文件。" };
  }
  if (actor.isAdmin) return { ok: true, reason: "" };
  if (step.assigneeId && step.assigneeId === actor.id) return { ok: true, reason: "" };
  if (!step.assigneeId && (actor.roles.includes(step.role) || (actor.title && actor.title.includes(step.role)))) {
    return { ok: true, reason: "" };
  }
  if (step.role === "專家") {
    return { ok: false, reason: "專家須先具名指派（請管理員／幹事指定專家職編與姓名）。" };
  }
  return { ok: false, reason: `此關卡須由「${step.role}」審核。` };
}

/** 送審前置檢查：編號／主題、審查表全勾、簽名方式＋簽名人、模板兩段各至少一關。 */
export function submitForReview(
  item: GuidelineDoc,
  templateSteps: DocumentApprovalTemplateStep[],
  actor: { id: string; name: string },
): { ok: boolean; reason: string; doc?: GuidelineDoc } {
  if (item.status !== "草稿") return { ok: false, reason: "只有草稿可以送審（退回修改後會回到草稿再重送）。" };
  if (!item.code.trim()) return { ok: false, reason: "請先填寫編號。" };
  if (!item.name.trim()) return { ok: false, reason: "請先填寫文件名稱／主題。" };
  const unchecked = REVIEW_CONFIRM_ITEMS.filter(
    (name) => item.reviewForm.confirmChecked[name] !== true,
  );
  if (unchecked.length > 0) {
    return { ok: false, reason: `審查表確認項目尚未全部勾選（未勾：${unchecked.join("、")}）。` };
  }
  if (!item.reviewForm.signatureMethod || !item.reviewForm.signedName.trim()) {
    return { ok: false, reason: "審查表簽名尚未完成（請選簽名方式並填簽名人姓名）。" };
  }
  const templateCheck = validateTemplateSteps(templateSteps);
  if (!templateCheck.ok) return templateCheck;
  const steps = buildApprovalSteps(templateSteps);
  const next: GuidelineDoc = {
    ...item,
    status: "送審中",
    approvalSteps: steps,
    submittedBy: actor.id,
    submittedByName: actor.name,
    templateKey: templateKeyFor(item.category, item.subCategory),
    history: [
      ...item.history,
      historyEntry(actor, "送審", `依「${templateKeyFor(item.category, item.subCategory)}」模板，共 ${steps.length} 關`),
    ],
  };
  return { ok: true, reason: "", doc: next };
}

/**
 * 核准／退回一關（純函式，不寫庫）：
 * - 核准：記決定；全部關卡核准 → 狀態「正式」，公告日未填時填今天（公告日即生效日候選）。
 * - 退回：原因必填；整鏈重置為待審核、狀態回草稿，修改後重送（不限次數，T2 未定前先這樣）。
 */
export function decideApprovalStep(
  item: GuidelineDoc,
  index: number,
  actor: ApprovalActor,
  decision: "核准" | "退回",
  note: string,
): { ok: boolean; reason: string; doc?: GuidelineDoc } {
  const gate = canDecideStep(item, index, actor);
  if (!gate.ok) return gate;
  if (decision === "退回" && !note.trim()) {
    return { ok: false, reason: "退回時必須填寫原因。" };
  }
  const now = new Date().toISOString();
  const steps = item.approvalSteps.map((step, idx) =>
    idx === index
      ? { ...step, decision, note: note.trim(), decidedBy: actor.name, decidedAt: now }
      : step,
  );
  if (decision === "退回") {
    const reset = steps.map((step) => {
      const { note: _note, decidedBy: _by, decidedAt: _at, ...rest } = step;
      return { ...rest, decision: "待審核" as const };
    });
    const next: GuidelineDoc = {
      ...item,
      status: "草稿",
      approvalSteps: reset,
      lastReturnReason: note.trim(),
      returnCount: item.returnCount + 1,
      history: [
        ...item.history,
        historyEntry(actor, `第 ${index + 1} 關退回修改`, note.trim()),
      ],
    };
    return { ok: true, reason: "", doc: next };
  }
  const allApproved = steps.every((step) => step.decision === "核准");
  const next: GuidelineDoc = {
    ...item,
    approvalSteps: steps,
    ...(allApproved
      ? {
          status: "正式" as const,
          announceDate: item.announceDate || now.slice(0, 10),
        }
      : {}),
    history: [
      ...item.history,
      historyEntry(
        actor,
        allApproved ? "全部核准，列為正式文件" : `第 ${index + 1} 關核准`,
        note.trim(),
      ),
    ],
  };
  return { ok: true, reason: "", doc: next };
}

/** 具名指派一關的審查人（專家、審查員用；只在該關待審時可改）。 */
export function assignApprovalStepAssignee(
  item: GuidelineDoc,
  index: number,
  assigneeId: string,
  assigneeName: string,
  actor: { id: string; name: string },
): { ok: boolean; reason: string; doc?: GuidelineDoc } {
  const step = item.approvalSteps[index];
  if (!step) return { ok: false, reason: "無此關卡。" };
  if (step.decision !== "待審核") return { ok: false, reason: "此關卡已決定，不可再指派。" };
  if (!assigneeId.trim() || !assigneeName.trim()) {
    return { ok: false, reason: "請填寫指派對象的職編與姓名。" };
  }
  const steps = item.approvalSteps.map((row, idx) =>
    idx === index ? { ...row, assigneeId: assigneeId.trim(), assigneeName: assigneeName.trim() } : row,
  );
  const next: GuidelineDoc = {
    ...item,
    approvalSteps: steps,
    history: [
      ...item.history,
      historyEntry(actor, `第 ${index + 1} 關（${step.role}）指派 ${assigneeName.trim()}`, ""),
    ],
  };
  return { ok: true, reason: "", doc: next };
}


export interface GuidelineDoc {
  id: string;
  /** 編號：唯一、永不重用；格式與既有編號沿用問題見 T12（第 1 期先手填）。 */
  code: string;
  /** 主題／名稱（審查表主題由系統自動抓取此欄）。 */
  name: string;
  category: DocumentCategory;
  /** 子類（見 DOCUMENT_SUBCATEGORIES；無子類的類別留空）。 */
  subCategory: string;
  /** 擬定單位。 */
  ownerUnit: string;
  /** 文件負責人職編／姓名。 */
  ownerId: string;
  ownerName: string;
  /** 版次（第 1 期先手填，預設 v1.0；版次與生效日規則見 T4）。 */
  version: string;
  /** 公告日／最近修訂日／最近審閱日／下次審閱日（YYYY-MM-DD，可空）。 */
  announceDate: string;
  lastRevisionDate: string;
  lastReviewDate: string;
  nextReviewDate: string;
  status: DocumentStatus;
  /** 適用單位範圍：全院或指定單位（指定單位時 scopeUnitCodes 列出單位代碼）。 */
  scope: "全院" | "指定單位";
  scopeUnitCodes: string[];
  /** 附件（名稱／連結，每行一筆，存為陣列）。 */
  attachments: string[];
  /** 修訂摘要。 */
  revisionSummary: string;
  /** 關聯指標（系統自動產生；第 1 期尚未接指標模組，先留空陣列）。 */
  relatedIndicatorIds: string[];
  /** 品管審核表（第 1 期佔位，第 2 期審核流程才真正使用）。 */
  reviewForm: DocumentReviewForm;
  /** 廢止理由（狀態為廢止時必填；第 2 期廢止審核上線後改由審核流程填寫）。 */
  abolishReason: string;
  /** 第 2 期審核流程：當次送審的關卡（送審時依模板建出，退回後整鏈重置）。 */
  approvalSteps: DocumentApprovalStep[];
  /** 送審者（自審阻擋用；退回重送時更新）。 */
  submittedBy: string;
  submittedByName: string;
  /** 送審時套用的模板 key（類別或類別／子類）。 */
  templateKey: string;
  /** 最近一次退回原因；退回次數（不限次數重送，T2 未定前先這樣）。 */
  lastReturnReason: string;
  returnCount: number;
  /** 審核軌跡（申請／審閱／核准／退回／生效，隨主檔存，另寫 auditLogs）。 */
  history: DocumentHistoryEntry[];
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  updatedBy: string;
}

export function newGuidelineDocId(): string {
  return `gd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function emptyGuidelineDoc(): Omit<GuidelineDoc, "id" | "createdAt" | "updatedAt" | "createdBy" | "updatedBy"> {
  return {
    code: "",
    name: "",
    category: "照護標準",
    subCategory: "",
    ownerUnit: "",
    ownerId: "",
    ownerName: "",
    version: "v1.0",
    announceDate: "",
    lastRevisionDate: "",
    lastReviewDate: "",
    nextReviewDate: "",
    status: "草稿",
    scope: "全院",
    scopeUnitCodes: [],
    attachments: [],
    revisionSummary: "",
    relatedIndicatorIds: [],
    reviewForm: emptyReviewForm(),
    abolishReason: "",
    approvalSteps: [],
    submittedBy: "",
    submittedByName: "",
    templateKey: "",
    lastReturnReason: "",
    returnCount: 0,
    history: [],
  };
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => String(item)).filter(Boolean);
}

function normalizeReviewForm(raw: unknown): DocumentReviewForm {
  const base = emptyReviewForm();
  if (!raw || typeof raw !== "object") return base;
  const data = raw as Record<string, unknown>;
  const checked: Record<string, boolean> = {};
  if (data.confirmChecked && typeof data.confirmChecked === "object") {
    for (const [key, value] of Object.entries(data.confirmChecked as Record<string, unknown>)) {
      checked[key] = value === true;
    }
  }
  const method = asString(data.signatureMethod);
  return {
    confirmChecked: checked,
    signatureMethod:
      method === "系統簽核" || method === "手機／平板簽名" || method === "輸入記名" ? method : "",
    signedName: asString(data.signedName),
    signedAt: asString(data.signedAt),
    signatureNote: asString(data.signatureNote),
  };
}

function normalizeApprovalSteps(raw: unknown): DocumentApprovalStep[] {
  if (!Array.isArray(raw)) return [];
  const steps: DocumentApprovalStep[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const phase = row.phase === "行政審查" ? "行政審查" : "專業審查";
    const decision =
      row.decision === "核准" || row.decision === "退回" ? row.decision : "待審核";
    steps.push({
      phase,
      role: asString(row.role),
      ...(asString(row.assigneeId) ? { assigneeId: asString(row.assigneeId) } : {}),
      ...(asString(row.assigneeName) ? { assigneeName: asString(row.assigneeName) } : {}),
      decision,
      ...(asString(row.note) ? { note: asString(row.note) } : {}),
      ...(asString(row.decidedBy) ? { decidedBy: asString(row.decidedBy) } : {}),
      ...(asString(row.decidedAt) ? { decidedAt: asString(row.decidedAt) } : {}),
    });
  }
  return steps;
}

function normalizeHistory(raw: unknown): DocumentHistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => !!item && typeof item === "object")
    .map((row) => ({
      at: asString(row.at),
      actorId: asString(row.actorId),
      actorName: asString(row.actorName),
      action: asString(row.action),
      ...(asString(row.note) ? { note: asString(row.note) } : {}),
    }))
    .filter((entry) => entry.action !== "");
}

/** 防禦性正規化：舊筆／缺欄位的資料讀進來也不炸版，第 1 期欄位缺值補預設。 */
export function normalizeGuidelineDoc(id: string, raw: unknown): GuidelineDoc {
  const data = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const category = asString(data.category);
  const status = asString(data.status);
  const scope = asString(data.scope);
  return {
    id,
    code: asString(data.code),
    name: asString(data.name),
    category: (DOCUMENT_CATEGORIES as readonly string[]).includes(category)
      ? (category as DocumentCategory)
      : "照護標準",
    subCategory: asString(data.subCategory),
    ownerUnit: asString(data.ownerUnit),
    ownerId: asString(data.ownerId),
    ownerName: asString(data.ownerName),
    version: asString(data.version, "v1.0"),
    announceDate: asString(data.announceDate),
    lastRevisionDate: asString(data.lastRevisionDate),
    lastReviewDate: asString(data.lastReviewDate),
    nextReviewDate: asString(data.nextReviewDate),
    status: (DOCUMENT_STATUSES as readonly string[]).includes(status)
      ? (status as DocumentStatus)
      : "草稿",
    scope: scope === "指定單位" ? "指定單位" : "全院",
    scopeUnitCodes: asStringArray(data.scopeUnitCodes),
    attachments: asStringArray(data.attachments),
    revisionSummary: asString(data.revisionSummary),
    relatedIndicatorIds: asStringArray(data.relatedIndicatorIds),
    reviewForm: normalizeReviewForm(data.reviewForm),
    abolishReason: asString(data.abolishReason),
    approvalSteps: normalizeApprovalSteps(data.approvalSteps),
    submittedBy: asString(data.submittedBy),
    submittedByName: asString(data.submittedByName),
    templateKey: asString(data.templateKey),
    lastReturnReason: asString(data.lastReturnReason),
    returnCount: Number.isFinite(Number(data.returnCount)) ? Math.floor(Number(data.returnCount)) : 0,
    history: normalizeHistory(data.history),
    createdAt: asString(data.createdAt),
    updatedAt: asString(data.updatedAt),
    createdBy: asString(data.createdBy),
    updatedBy: asString(data.updatedBy),
  };
}

const db = () => getFirebaseDb();

export async function loadGuidelineDocs(): Promise<GuidelineDoc[]> {
  const snapshot = await getDocs(collection(db(), DOCUMENTS_COLLECTION));
  return snapshot.docs
    .map((item) => normalizeGuidelineDoc(item.id, item.data()))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.code.localeCompare(b.code, "zh-Hant", { numeric: true }));
}

export async function saveGuidelineDoc(
  item: GuidelineDoc,
  actor: { id: string; name: string },
  action: string,
  detail = "",
): Promise<void> {
  const { id, ...value } = item;
  const now = new Date().toISOString();
  await setDoc(
    doc(db(), DOCUMENTS_COLLECTION, id),
    { ...value, updatedAt: now, ...(item.createdAt ? {} : { createdAt: now }) },
    { merge: true },
  );
  logAudit(db(), {
    actor: actor.id,
    actorName: actor.name,
    action,
    targetType: "guidelineDoc",
    targetId: id,
    detail: detail || `${item.code}｜${item.name}｜${item.status}`,
  });
}

/**
 * 廢止前檢查佔位（第 1 期）：
 * 檢查是否仍有生效中指標引用——第 1 期關聯指標尚未接指標模組，
 * relatedIndicatorIds 為空即通過；第 2 期廢止審核上線後，改由審核流程
 * 列出引用該文件的生效中指標預警清單（規劃書 §3.3），不可直接廢止。
 */
export function abolishPrecheck(item: GuidelineDoc): { ok: boolean; reason: string } {
  if (item.status === "廢止") return { ok: false, reason: "此文件已廢止。" };
  if (item.relatedIndicatorIds.length > 0) {
    return {
      ok: false,
      reason: `仍有 ${item.relatedIndicatorIds.length} 支生效中指標引用此文件，請先處理指標，不可直接廢止。`,
    };
  }
  return { ok: true, reason: "" };
}

/** 清單篩選（抄 filterIndicators 模式：關鍵字＋類別＋狀態，排序另由頁面處理）。 */
export function filterGuidelineDocs(
  rows: GuidelineDoc[],
  filters: { keyword: string; category: string; status: string },
): GuidelineDoc[] {
  const word = filters.keyword.trim().toLowerCase();
  return rows.filter((item) => {
    const text = `${item.code} ${item.name} ${item.ownerUnit} ${item.ownerName} ${item.revisionSummary}`.toLowerCase();
    return (
      (!word || text.includes(word)) &&
      (!filters.category || item.category === filters.category) &&
      (!filters.status || item.status === filters.status)
    );
  });
}
