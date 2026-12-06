/**
 * 審查表案（v1.89.27 第二批，計畫 §4.2 選項 A；2026-12-06 改依示意圖七階；
 * 2026-12-06 審查流程改版 v2：五關新流程，舊案 v1 維持原流程）：
 * 審查表獨立集合 `reviewCases`，每案一份（每一次提出產生一份，歷史不覆寫）。
 * v1＝提出申請（第 1 階）＋六關審核（第 2–7 階：審查員→督導→組長→
 * 執行幹事→召集人→副主任），舊案以案內快照走完；
 * v2＝提出人先完成審查表內容（待完成內容）→送組長（待組長分派）→組長分派組員
 * →審核中，五關審核：審查員（組員審核）→督導（專業審查段）→執行幹事→
 * 召集人→副主任（行政審查段）；廢止案 v2 只有行政三關，不需分派組員。
 * 舊鏈（專家×2→督導→審查員→組長→召集人→副主任）已取消，新案不再建出，
 * 已在跑的舊案仍以案內既有關卡走完（canDecideStep 保留專家相容分支）。
 * v1.89.34：建案時快照流程 key 與審核表欄位設定（flowKey／reviewFormFields，
 * 見 documents.ts resolveReviewFormFields；子類設定變更不影響已建案件）。
 * v2：建案時另快照流程版本 flowVersion（舊案缺欄位視為 v1）。
 *
 * 狀態：v1：待指派（組長收案前）→ 審核中（組長指派審查員後）→ 核准生效／退回。
 * 狀態：v2：待完成內容（暫存，提出人填寫審查表內容）→ 待組長分派（送組長後）
 * → 審核中（組長分派組員後）→ 核准生效／退回。
 * 核准生效後對目標主檔的套用（審閱→更新 lastReviewDate；修訂→升版列正式；
 * 廢止→改廢止；制定→初版列正式，見 buildCreateEffect／applyCreateEffectToDoc）
 * 由呼叫端（待我審核頁）依 decideCaseStep 回傳的 effect 執行，
 * 本檔只算 effect、不寫目標主檔。
 * 注意：制定 effect（type "create"）不可直接餵給修訂分支（會誤升版）；
 * 待我審核頁 applyEffect 已有制定分支（呼叫本檔 applyCreateEffectToDoc
 * 後儲存＋寫版本快照）。
 *
 * 寫入規則（firestore.rules／supabase/03-rls.sql）：提出人／組長／各關審查人／
 * 管理員可寫。規則層以案內快照欄位判斷（leaderIds／convenerIds／
 * assignedReviewerId／stepAssigneeIds），督導／副主任關無具名指派、規則層
 * 無法以職稱比對——沿用 Q12 B 殘留模式：UI 層 canDecideCaseStep 擋下，
 * 規則層放行幹事／管理員寫入，督導／副主任審核時須由幹事身分寫入
 * （與現行 guidelineDocs 寫入只認 isGanShi() 的限制相同，未擴大）。
 * Supabase 對應：docs 表 col='reviewCases'，col_kind='special'，
 * 見 supabase/03-rls.sql（SQL 須手動跑到 Supabase 專案才生效）。
 */
import { collection, doc, getDocs, setDoc } from "./db";
import { getFirebaseDb } from "./firebase";
import { logAudit } from "./audit";
import {
  buildApprovalSteps,
  canDecideStep,
  defaultReviewFormFields,
  normalizeReviewFormFields,
  startRevision,
  templateKeyFor,
  type ApprovalActor,
  type DocumentApprovalStep,
  type DocumentApprovalTemplateStep,
  type DocumentHistoryEntry,
  type GuidelineDoc,
  type ReviewFormFieldSettings,
} from "./documents";
import {
  assignReviewerToMember,
  stepHasCandidate,
  type ApprovalScope,
  type OrgUserInput,
} from "./orgStructure";

export const REVIEW_CASES_COLLECTION = "reviewCases";

/** 案由：審閱／修訂／廢止／制定（v2 起制定亦走審查表案，Q3）。 */
export type ReviewCaseKind = "審閱" | "修訂" | "廢止" | "制定";
export const REVIEW_CASE_KINDS: ReviewCaseKind[] = ["審閱", "修訂", "廢止", "制定"];

/** 流程版本：v1＝舊流程（六關、待指派）；v2＝新流程（五關／廢止三關、待完成內容→待組長分派）。 */
export type ReviewFlowVersion = "v1" | "v2";

/** 審查表案狀態：v1 待指派 → 審核中 → 核准生效／退回；
 * v2 待完成內容 → 待組長分派 → 審核中 → 核准生效／退回。 */
export type ReviewCaseStatus =
  | "待指派"
  | "待完成內容"
  | "待組長分派"
  | "審核中"
  | "核准生效"
  | "退回";
export const REVIEW_CASE_STATUSES: ReviewCaseStatus[] = [
  "待指派",
  "待完成內容",
  "待組長分派",
  "審核中",
  "核准生效",
  "退回",
];

/** 進行中狀態（重複提案檢查與進行中案件查詢共用；v1＋v2 皆含）。 */
export const OPEN_REVIEW_CASE_STATUSES: ReviewCaseStatus[] = [
  "待指派",
  "待完成內容",
  "待組長分派",
  "審核中",
];

/** v2 提出後、審核前可編輯申請內容／審核表內容的狀態（沿用 v1 待指派的編輯窗口語義）。 */
export const REVIEW_CASE_EDITABLE_STATUSES: ReviewCaseStatus[] = [
  "待指派",
  "待完成內容",
  "待組長分派",
  "審核中",
];

/** 對象：文件或指標的 id＋編號＋名稱（指標案資料模型已留，UI 先只開文件案）。 */
export type ReviewCaseTargetKind = "文件" | "指標";

/**
 * 審核表確認事項逐項狀態（wizard 第 2 關，見 reviewFormWizard.ts）：
 * 舊案無此欄位時視為空（全部未勾選、由模板預設不適用判斷），決定流程不受影響。
 */
export interface ReviewFormChecklistItemState {
  id: string;
  checked: boolean;
  notApplicable: boolean;
}

/**
 * 民眾簽名（wizard 第 3 關，僅衛教教材適用）：
 * signedAt 一律為送出當日（updateReviewFormState 寫入時以當日覆寫，不可手改為過去日期）。
 */
export interface ReviewCasePublicSignature {
  readerName: string;
  readDate: string;
  contentUnderstood: boolean;
  wordingUnderstood: boolean;
  signerName: string;
  method: "打字" | "手寫";
  signedAt: string;
}

export interface ReviewCase {
  id: string;
  kind: ReviewCaseKind;
  status: ReviewCaseStatus;
  /** 流程版本（v2 改版新增；舊案缺欄位視為 "v1"，見 normalizeReviewCase）。 */
  flowVersion: ReviewFlowVersion;
  targetKind: ReviewCaseTargetKind;
  targetId: string;
  targetCode: string;
  targetName: string;
  targetVersion: string;
  /** 提出人（規則層 create／update 判斷用）。 */
  submittedBy: string;
  submittedByName: string;
  submittedAt: string;
  reviewGroupId: string;
  reviewWorkGroupId: string;
  /** 負責工作小組組長（多位全列，任一位可收案指派，Q3 B；規則層 update 判斷用）。 */
  leaderIds: string[];
  leaderNames: string[];
  /** 負責品管組召集人（規則層 update 判斷用；召集人關）。 */
  convenerIds: string[];
  /** 各關具名指派者職編（建案時預設承接人、專家／審查員指派後寫入；規則層 update 判斷用）。 */
  stepAssigneeIds: string[];
  /** 修訂內容與理由（修訂案必填）。 */
  revisionContent: string;
  /** 提出說明（審閱案用，可空）。 */
  submitNote: string;
  /** 廢止理由（廢止案必填；核准後才寫進文件主檔 abolishReason）。 */
  abolishReason: string;
  /** 影響範圍。 */
  impactScope: string;
  /** 替代文件（廢止案用，可空）。 */
  alternativeDoc: string;
  /** 修訂案的舊版版號（提出時記下；核准後升小版）。 */
  revisionOfVersion: string;
  /** 提出時比對舊版快照產生的新舊 diff（核准時呼叫端以最新內容重算）。 */
  revisionDiff: string[];
  /** 關卡快照（建案時依流程版本與案由建出：v1 六關；v2 五關，廢止案三關行政）。 */
  approvalSteps: DocumentApprovalStep[];
  /** 建案時快照的流程 key（例如「照護標準」或「護理指標／結果類」，供追溯；舊案為空）。 */
  flowKey: string;
  /**
   * 建案時快照的審核表欄位設定（resolveReviewFormFields 的當下解析值）：
   * 設定變更不影響已在審查中的案件（新案才套用新設定）；舊案無快照時
   * normalize 補全部顯示。
   */
  reviewFormFields: ReviewFormFieldSettings;
  /** 組長指派的審查員（Q10 A，一位；指派完成才進審核中）。 */
  assignedReviewerId: string;
  assignedReviewerName: string;
  assignedBy: string;
  assignedAt: string;
  /** 提出前的文件狀態（退回時恢復用：審閱／廢止退回原狀態；修訂退回草稿）。 */
  docStatusBefore: string;
  lastReturnReason: string;
  returnCount: number;
  /** 審核表確認事項逐項狀態（wizard 第 2 關；舊案無欄位時為空陣列）。 */
  formChecklist: ReviewFormChecklistItemState[];
  /** 民眾簽名（wizard 第 3 關，僅衛教教材適用；舊案／非衛教教材為 null）。 */
  publicSignature: ReviewCasePublicSignature | null;
  history: DocumentHistoryEntry[];
  createdAt: string;
  updatedAt: string;
}

function historyEntry(
  actor: { id: string; name: string },
  action: string,
  note = "",
): DocumentHistoryEntry {
  return {
    at: new Date().toISOString(),
    actorId: actor.id,
    actorName: actor.name,
    action,
    ...(note ? { note } : {}),
  };
}

export function newReviewCaseId(): string {
  return `rc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * 建審查表案（純函式）：
 * - flowVersion 未傳時預設 "v2"（新案一律新流程）；傳 "v1" 時走舊流程
 *   （狀態「待指派」、六關白名單含組長關），只供舊案相容路徑與測試使用。
 * - v2 狀態初值為「待完成內容」（暫存）：提出人填完審查表內容、
 *   以 submitCaseToLeader 送組長後才改「待組長分派」。
 * - v2 廢止案只有行政三關（執行幹事→召集人→副主任）：建案時濾掉專業段，
 *   stepAssigneeDefaults 依原序號對齊後同步過濾，不錯位。
 * - 提出人不直接生效，須組長分派組員後才進審核中。
 */
export function buildReviewCase(args: {
  kind: ReviewCaseKind;
  targetKind: ReviewCaseTargetKind;
  targetId: string;
  targetCode: string;
  targetName: string;
  targetVersion: string;
  reviewGroupId: string;
  reviewWorkGroupId: string;
  leaderIds: string[];
  leaderNames: string[];
  convenerIds: string[];
  revisionContent: string;
  abolishReason: string;
  submitNote: string;
  impactScope: string;
  alternativeDoc: string;
  revisionOfVersion: string;
  revisionDiff: string[];
  docStatusBefore: string;
  templateSteps: DocumentApprovalTemplateStep[];
  /** 建案時快照的審核表欄位設定（未傳＝全部顯示）；流程 key 未傳時由呼叫端補。 */
  reviewFormFields?: ReviewFormFieldSettings;
  flowKey?: string;
  /** 流程版本（未傳＝"v2"）；舊案相容時傳 "v1"。 */
  flowVersion?: ReviewFlowVersion;
  /**
   * 各關預設承接人（與 templateSteps 同順序對齊，見 orgStructure
   * resolveStepAssigneeDefaults；模板預設值優先，見 documents.buildApprovalSteps）。
   * 未傳時只帶模板預設值。寫入關卡後一併收進 stepAssigneeIds（規則層放行依據）。
   */
  stepAssigneeDefaults?: Array<{ assigneeId: string; assigneeName: string }>;
  actor: { id: string; name: string };
}): ReviewCase {
  const now = new Date().toISOString();
  const flowVersion: ReviewFlowVersion = args.flowVersion ?? "v2";
  let templateSteps = args.templateSteps;
  let stepAssigneeDefaults = args.stepAssigneeDefaults;
  if (flowVersion === "v2" && args.kind === "廢止") {
    // 廢止案 v2 只有行政三關：濾掉專業段，預設承接人依原序號同步過濾。
    const kept: number[] = [];
    templateSteps = args.templateSteps.filter((step, index) => {
      const keep = step.phase === "行政審查";
      if (keep) kept.push(index);
      return keep;
    });
    if (stepAssigneeDefaults) {
      stepAssigneeDefaults = kept.map((index) => stepAssigneeDefaults?.[index] ?? { assigneeId: "", assigneeName: "" });
    }
  }
  const approvalSteps = buildApprovalSteps(templateSteps, stepAssigneeDefaults, flowVersion);
  return {
    id: newReviewCaseId(),
    kind: args.kind,
    status: flowVersion === "v2" ? "待完成內容" : "待指派",
    flowVersion,
    targetKind: args.targetKind,
    targetId: args.targetId,
    targetCode: args.targetCode,
    targetName: args.targetName,
    targetVersion: args.targetVersion,
    submittedBy: args.actor.id,
    submittedByName: args.actor.name,
    submittedAt: now,
    reviewGroupId: args.reviewGroupId,
    reviewWorkGroupId: args.reviewWorkGroupId,
    leaderIds: [...args.leaderIds],
    leaderNames: [...args.leaderNames],
    convenerIds: [...args.convenerIds],
    stepAssigneeIds: [
      ...new Set(
        approvalSteps
          .map((step) => step.assigneeId?.trim() ?? "")
          .filter(Boolean),
      ),
    ],
    revisionContent: args.revisionContent,
    submitNote: args.submitNote,
    abolishReason: args.abolishReason,
    impactScope: args.impactScope,
    alternativeDoc: args.alternativeDoc,
    revisionOfVersion: args.revisionOfVersion,
    revisionDiff: [...args.revisionDiff],
    approvalSteps,
    flowKey: args.flowKey ?? "",
    reviewFormFields: args.reviewFormFields ? normalizeReviewFormFields(args.reviewFormFields) : defaultReviewFormFields(),
    assignedReviewerId: "",
    assignedReviewerName: "",
    assignedBy: "",
    assignedAt: "",
    docStatusBefore: args.docStatusBefore,
    lastReturnReason: "",
    returnCount: 0,
    formChecklist: [],
    publicSignature: null,
    history: [
      historyEntry(
        args.actor,
        `提出${args.kind}`,
        `${args.targetCode}｜${args.targetName}｜${args.targetVersion}｜流程 ${flowVersion}`,
      ),
    ],
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * 提出審查表（純函式，文件案用）：建案＋文件狀態改送審中。
 * - 制定（v2，Q3）：初版草稿走審查表案；須為草稿且未發起修訂（revisionOfVersion 為空），
 *   核准後初版列正式（effect type "create"，見 buildCreateEffect／applyCreateEffectToDoc）。
 * - 修訂：先走 startRevision（回草稿、記舊版版號），再改送審中；修訂內容與
 *   理由寫進 revisionSummary（審查表理由另存案內 revisionContent）。
 * - 廢止：狀態只改送審中，不直接改廢止（廢止核准後才改廢止）。
 * - 審閱：狀態改送審中，核准後恢復原狀態並更新 lastReviewDate。
 * 已有進行中案件（待指派／待完成內容／待組長分派／審核中）時擋下，避免同一文件重複提案。
 * 負責組別（Q4）：options.responsibleGroup 有值時用它（呼叫端先以
 * documents.resolveResponsibleGroup 解析：子類設定＞類別／預設設定＞文件本身＞自動帶入）；
 * 未傳時用文件本身綁定。
 */
export function buildReviewCaseForDoc(
  item: GuidelineDoc,
  kind: ReviewCaseKind,
  input: {
    revisionContent: string;
    abolishReason: string;
    submitNote: string;
    impactScope: string;
    alternativeDoc: string;
    revisionDiff: string[];
  },
  templateSteps: DocumentApprovalTemplateStep[],
  scope: { leaderIds: string[]; leaderNames: string[]; convenerIds: string[] },
  actor: { id: string; name: string },
  openCases: ReviewCase[] = [],
  options?: {
    reviewFormFields?: ReviewFormFieldSettings;
    stepAssigneeDefaults?: Array<{ assigneeId: string; assigneeName: string }>;
    /** 流程版本（未傳＝"v2"）；舊案相容時傳 "v1"。 */
    flowVersion?: ReviewFlowVersion;
    /** 解析後的負責組別（見上方說明）；未傳＝文件本身綁定。 */
    responsibleGroup?: { reviewGroupId: string; reviewWorkGroupId: string };
  },
): { ok: boolean; reason: string; reviewCase?: ReviewCase; doc?: GuidelineDoc } {
  if (openCases.some((c) => c.targetId === item.id && (OPEN_REVIEW_CASE_STATUSES as readonly string[]).includes(c.status))) {
    return { ok: false, reason: "此文件已有進行中的審查表案，請先到「待我審核」追蹤。" };
  }
  if (kind === "制定") {
    if (item.status !== "草稿") {
      return { ok: false, reason: "只有草稿可以發起制定（正式文件請走修訂、審閱或廢止）。" };
    }
    if (item.revisionOfVersion) {
      return { ok: false, reason: "已發起修訂的草稿請走修訂，不可再發起制定。" };
    }
  }
  if (kind === "修訂" && !input.revisionContent.trim()) {
    return { ok: false, reason: "請填寫修訂內容與理由。" };
  }
  if (kind === "廢止" && !input.abolishReason.trim()) {
    return { ok: false, reason: "廢止時必須填寫理由。" };
  }
  if (kind === "修訂" && item.status !== "正式" && !item.revisionOfVersion) {
    return { ok: false, reason: "只有正式文件可以發起修訂（或已發起修訂的草稿重提）。" };
  }
  if ((kind === "審閱" || kind === "廢止") && item.status !== "正式" && item.status !== "草稿") {
    return { ok: false, reason: "送審中的文件已有進行中的審查流程。" };
  }
  let base = item;
  let revisionOfVersion = "";
  if (kind === "修訂") {
    if (item.status === "正式") {
      const started = startRevision(item, actor);
      if (!started.ok || !started.doc) return { ok: false, reason: started.reason };
      base = started.doc;
    }
    revisionOfVersion = base.revisionOfVersion;
  }
  const responsibleGroup = options?.responsibleGroup ?? {
    reviewGroupId: item.reviewGroupId,
    reviewWorkGroupId: item.reviewWorkGroupId,
  };
  const flowVersion: ReviewFlowVersion = options?.flowVersion ?? "v2";
  const reviewCase = buildReviewCase({
    kind,
    targetKind: "文件",
    targetId: item.id,
    targetCode: item.code,
    targetName: item.name,
    targetVersion: item.version,
    reviewGroupId: responsibleGroup.reviewGroupId,
    reviewWorkGroupId: responsibleGroup.reviewWorkGroupId,
    leaderIds: scope.leaderIds,
    leaderNames: scope.leaderNames,
    convenerIds: scope.convenerIds,
    revisionContent: input.revisionContent.trim(),
    abolishReason: input.abolishReason.trim(),
    submitNote: input.submitNote.trim(),
    impactScope: input.impactScope.trim(),
    alternativeDoc: input.alternativeDoc.trim(),
    revisionOfVersion,
    revisionDiff: input.revisionDiff,
    docStatusBefore: item.status,
    templateSteps,
    reviewFormFields: options?.reviewFormFields,
    flowKey: templateKeyFor(item.category, item.subCategory),
    flowVersion,
    stepAssigneeDefaults: options?.stepAssigneeDefaults,
    actor,
  });
  const nextDoc: GuidelineDoc = {
    ...base,
    status: "送審中",
    ...(kind === "修訂" ? { revisionSummary: input.revisionContent.trim() } : {}),
    history: [
      ...base.history,
      historyEntry(actor, `提出${kind}審查表`, `審查表案已建立（流程 ${flowVersion}，${flowVersion === "v2" ? "待完成審查表內容" : "待指派"}），須走核准才生效`),
    ],
  };
  return { ok: true, reason: "", reviewCase, doc: nextDoc };
}

/**
 * 組長指派審查員（純函式，Q10 A）：
 * - v1：只在待指派時可指派；v2：只在待組長分派時可指派（提出人須先完成
 *   審查表內容並送組長）；v2 廢止案不需分派組員（組長收到後直接送行政審查）。
 * - 指派者須為該小組組長、被指派者須為該小組組員、一次一位、同一案一人一角
 *   （沿用 assignReviewerToMember）。
 * - 指派完成：審查員關寫入具名指派、狀態改審核中（指派前審查員關不開放）。
 */
export function assignCaseReviewer(
  item: ReviewCase,
  leader: { id: string; name: string },
  member: { id: string; name: string },
  users: OrgUserInput[],
): { ok: boolean; reason: string; reviewCase?: ReviewCase } {
  const flowVersion: ReviewFlowVersion = item.flowVersion ?? "v1";
  if (flowVersion === "v2") {
    if (item.kind === "廢止") {
      return { ok: false, reason: "廢止案不需分派組員：組長收到後直接送行政審查。" };
    }
    if (item.status !== "待組長分派") {
      return { ok: false, reason: "只有待組長分派的案件可以指派審查員（請提出人先完成審查表內容並送組長）。" };
    }
  } else if (item.status !== "待指派") {
    return { ok: false, reason: "只有待指派的案件可以指派審查員。" };
  }
  const check = assignReviewerToMember(leader.id, member.id, item.reviewWorkGroupId, users);
  if (!check.ok) return check;
  const reviewerIndex = item.approvalSteps.findIndex((step) => step.role === "審查員");
  if (reviewerIndex < 0) return { ok: false, reason: "此案模板無審查員關卡，無法指派。" };
  const steps = item.approvalSteps.map((step, index) =>
    index === reviewerIndex
      ? { ...step, assigneeId: member.id.trim(), assigneeName: member.name.trim() }
      : step,
  );
  const now = new Date().toISOString();
  const next: ReviewCase = {
    ...item,
    status: "審核中",
    approvalSteps: steps,
    assignedReviewerId: member.id.trim(),
    assignedReviewerName: member.name.trim(),
    assignedBy: leader.id,
    assignedAt: now,
    stepAssigneeIds: [...new Set([...item.stepAssigneeIds, member.id.trim()])],
    updatedAt: now,
    history: [
      ...item.history,
      historyEntry(leader, `組長指派審查員 ${member.name.trim()}`, "指派完成，案件進入審核中"),
    ],
  };
  return { ok: true, reason: "", reviewCase: next };
}

/**
 * 廢止案直送行政審查（純函式，v2 廢止案專用，Q3）：
 * 廢止案不需分派組員——組長在「待組長分派」收到案件後，以此動作直接送行政審查，
 * 狀態改「審核中」，第一關（執行幹事）即開放。assignCaseReviewer 對廢止案不適用。
 * 只限提出案的負責小組組長（leaderIds 任一）或管理員。
 */
export function startAbolishAdminReview(
  item: ReviewCase,
  leader: { id: string; name: string; isAdmin?: boolean },
): { ok: boolean; reason: string; reviewCase?: ReviewCase } {
  const flowVersion: ReviewFlowVersion = item.flowVersion ?? "v1";
  if (flowVersion !== "v2" || item.kind !== "廢止") {
    return { ok: false, reason: "此動作只適用於新流程（v2）的廢止案。" };
  }
  if (item.status !== "待組長分派") {
    return { ok: false, reason: `只有待組長分派的廢止案可以直接送行政審查（目前狀態：${item.status}）。` };
  }
  if (!leader.isAdmin && !item.leaderIds.includes(leader.id)) {
    return { ok: false, reason: "只有負責小組的組長可以收案並送行政審查。" };
  }
  const now = new Date().toISOString();
  const next: ReviewCase = {
    ...item,
    status: "審核中",
    updatedAt: now,
    history: [
      ...item.history,
      historyEntry(leader, "組長收案，直接送行政審查", "廢止案不需分派組員"),
    ],
  };
  return { ok: true, reason: "", reviewCase: next };
}

/**
 * 送組長（純函式，v2 專用，Q1）：
 * 狀態「待完成內容」→「待組長分派」，收案對象為案內 leaderIds（負責小組組長）。
 * - 只限 v1 以外的 v2 案件；v1 案件建案即為待指派，不走此動作。
 * - 只限提出人本人或管理員送出。
 * - readiness 有傳時以它為準（UI 路先以 reviewFormWizard.isReviewFormReadyForLeader
 *   算出完整判定：適用關 100% 才算完成；非衛教類民眾簽名不適用不計入；
 *   廢止案只要廢止理由有填即算完成）；未傳時只做案內最小檢查
 *   （廢止看廢止理由；其餘看申請必填欄＋確認事項逐項皆已勾選或標不適用；
 *   無模板對照時，未列入 formChecklist 的確認項目檢查不到——完整判定請走
 *   isReviewFormReadyForLeader）。
 */
export function submitCaseToLeader(
  item: ReviewCase,
  actor: { id: string; name: string; isAdmin?: boolean },
  readiness?: { ready: boolean; reasons: string[] },
): { ok: boolean; reason: string; reviewCase?: ReviewCase } {
  const flowVersion: ReviewFlowVersion = item.flowVersion ?? "v1";
  if (flowVersion !== "v2") {
    return { ok: false, reason: "舊流程（v1）案件建案即為待指派，不需送組長。" };
  }
  if (item.status !== "待完成內容") {
    return { ok: false, reason: `只有待完成內容的案件可以送組長（目前狀態：${item.status}）。` };
  }
  if (actor.id !== item.submittedBy && !actor.isAdmin) {
    return { ok: false, reason: "只有提出人或管理員可以送組長。" };
  }
  const check = readiness ?? minimalFormReadiness(item);
  if (!check.ready) {
    return { ok: false, reason: `審查表內容尚未完成，無法送組長：${check.reasons.join("；")}` };
  }
  const now = new Date().toISOString();
  const next: ReviewCase = {
    ...item,
    status: "待組長分派",
    updatedAt: now,
    history: [
      ...item.history,
      historyEntry(actor, "送組長（待組長分派）", "審查表內容已完成，請組長分派組員審核"),
    ],
  };
  return { ok: true, reason: "", reviewCase: next };
}

/** 案內最小完成檢查（無模板對照時用；完整判定見 reviewFormWizard.isReviewFormReadyForLeader）。 */
function minimalFormReadiness(item: ReviewCase): { ready: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (item.kind === "廢止") {
    if (!item.abolishReason.trim()) reasons.push("請填寫廢止理由");
    return { ready: reasons.length === 0, reasons };
  }
  if (!item.targetCode.trim()) reasons.push("編號未填");
  if (!item.targetName.trim()) reasons.push("主題未填");
  if (!item.impactScope.trim()) reasons.push("影響範圍未填");
  if (item.kind === "修訂" && !item.revisionContent.trim()) reasons.push("請填寫修訂內容與理由");
  const unresolved = item.formChecklist.filter((row) => !row.checked && !row.notApplicable);
  if (unresolved.length > 0) reasons.push(`確認事項尚有 ${unresolved.length} 項未勾選或標不適用`);
  return { ready: reasons.length === 0, reasons };
}

/** 具名指派某一關的審查人（專家關用；只在該關待審時可改，沿用文件指派規則）。 */
export function assignCaseStepAssignee(
  item: ReviewCase,
  index: number,
  assigneeId: string,
  assigneeName: string,
  actor: { id: string; name: string },
): { ok: boolean; reason: string; reviewCase?: ReviewCase } {
  const step = item.approvalSteps[index];
  if (!step) return { ok: false, reason: "無此關卡。" };
  if (step.decision !== "待審核") return { ok: false, reason: "此關卡已決定，不可再指派。" };
  if (!assigneeId.trim() || !assigneeName.trim()) {
    return { ok: false, reason: "請填寫指派對象的職編與姓名。" };
  }
  const steps = item.approvalSteps.map((row, idx) =>
    idx === index ? { ...row, assigneeId: assigneeId.trim(), assigneeName: assigneeName.trim() } : row,
  );
  const now = new Date().toISOString();
  const next: ReviewCase = {
    ...item,
    approvalSteps: steps,
    stepAssigneeIds: [...new Set([...item.stepAssigneeIds, assigneeId.trim()])],
    updatedAt: now,
    history: [
      ...item.history,
      historyEntry(actor, `第 ${index + 1} 關（${step.role}）指派 ${assigneeName.trim()}`, ""),
    ],
  };
  return { ok: true, reason: "", reviewCase: next };
}

/** 目前待審的關卡序號（-1＝無待審關卡）。 */
export function currentCaseStepIndex(item: ReviewCase): number {
  return item.approvalSteps.findIndex((step) => step.decision === "待審核");
}

/**
 * 更新審核表確認事項／民眾簽名（純函式，wizard 第 2／3 關用）：
 * - 僅案件待指派／待完成內容／待組長分派／審核中可改；已結案（核准生效／退回）不可再改。
 * - 民眾簽名 signedAt 一律以當日寫入（呼叫端傳入的日期一律覆寫，不可手改為過去日期）；
 *   有簽名時 signerName 必填，否則擋下。
 * - 實際寫入由呼叫端沿用 saveReviewCase（merge）執行，本函式只算、不寫庫。
 */
export function updateReviewFormState(
  item: ReviewCase,
  patch: {
    formChecklist?: ReviewFormChecklistItemState[];
    publicSignature?: ReviewCasePublicSignature | null;
  },
  actor: { id: string; name: string },
): { ok: boolean; reason: string; reviewCase?: ReviewCase } {
  if (!(REVIEW_CASE_EDITABLE_STATUSES as readonly string[]).includes(item.status)) {
    return { ok: false, reason: "案件已結案，審核表內容不可再修改。" };
  }
  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  let next: ReviewCase = { ...item, updatedAt: now };
  const actions: string[] = [];
  if (patch.formChecklist !== undefined) {
    const seen = new Set<string>();
    const cleaned: ReviewFormChecklistItemState[] = [];
    for (const row of patch.formChecklist) {
      if (!row || typeof row.id !== "string") continue;
      const id = row.id.trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      cleaned.push({
        id,
        checked: row.checked === true,
        notApplicable: row.notApplicable === true,
      });
    }
    next = { ...next, formChecklist: cleaned };
    actions.push("更新審核表確認事項");
  }
  if (patch.publicSignature !== undefined) {
    if (patch.publicSignature === null) {
      next = { ...next, publicSignature: null };
      actions.push("清除民眾簽名");
    } else {
      const sig = patch.publicSignature;
      if (!sig.signerName.trim()) {
        return { ok: false, reason: "請填寫民眾簽名姓名（打字簽名或手寫簽名擇一）。" };
      }
      next = {
        ...next,
        publicSignature: {
          readerName: sig.readerName.trim(),
          readDate: sig.readDate.trim(),
          contentUnderstood: sig.contentUnderstood === true,
          wordingUnderstood: sig.wordingUnderstood === true,
          signerName: sig.signerName.trim(),
          method: sig.method === "手寫" ? "手寫" : "打字",
          signedAt: today,
        },
      };
      actions.push("更新民眾簽名");
    }
  }
  if (actions.length === 0) return { ok: false, reason: "沒有要更新的審核表內容。" };
  next = {
    ...next,
    history: [...item.history, historyEntry(actor, actions.join("、"), "")],
  };
  return { ok: true, reason: "", reviewCase: next };
}

/**
 * 更新審查表申請內容（純函式，wizard 第 1 關「提交後編輯」用，2026-12-06）：
 * - 五欄全開（D1 預設值）：修訂內容／審閱說明／廢止理由／影響範圍／替代文件；
 *   targetCode／targetName／targetVersion／revisionDiff 不開放改
 *   （revisionDiff 由呼叫端依 C1 在儲存時重算，見 MyReviewPage.saveSubmission）。
 * - 窗口沿用 canEditForm（D2 預設值）：提出人或管理員，且案件待指派／待完成內容／
 *   待組長分派／審核中；已結案（核准生效／退回）不可改（D5：退回案維持終端狀態）。
 * - 必填重檢：修訂案 revisionContent、廢止案 abolishReason 不可改為空
 *   （對齊 buildReviewCaseForDoc 提出時檢核）。
 * - 已核准的關不重走（D3 預設值 (a)）：只留 history／稽核紀錄；
 *   不通知承接人（D4 預設值 (a)，只留 history／auditLogs）。
 * - 實際寫入由呼叫端沿用 saveReviewCase（merge）執行，本函式只算、不寫庫。
 */
export function updateReviewCaseSubmission(
  item: ReviewCase,
  patch: {
    revisionContent?: string;
    submitNote?: string;
    abolishReason?: string;
    impactScope?: string;
    alternativeDoc?: string;
  },
  actor: { id: string; name: string; isAdmin?: boolean },
): { ok: boolean; reason: string; reviewCase?: ReviewCase } {
  if (!(REVIEW_CASE_EDITABLE_STATUSES as readonly string[]).includes(item.status)) {
    return { ok: false, reason: "案件已結案，審核表內容不可再修改。" };
  }
  if (actor.id !== item.submittedBy && !actor.isAdmin) {
    return { ok: false, reason: "只有提出人或管理員可以修改申請內容。" };
  }
  const labels = {
    revisionContent: "修訂內容",
    submitNote: "審閱說明",
    abolishReason: "廢止理由",
    impactScope: "影響範圍",
    alternativeDoc: "替代文件",
  } as const;
  type SubmissionKey = keyof typeof labels;
  const changed: string[] = [];
  let next: ReviewCase = { ...item, updatedAt: new Date().toISOString() };
  for (const key of Object.keys(labels) as SubmissionKey[]) {
    if (patch[key] === undefined) continue;
    const value = patch[key]?.trim() ?? "";
    if (item.kind === "修訂" && key === "revisionContent" && !value) {
      return { ok: false, reason: "請填寫修訂內容與理由。" };
    }
    if (item.kind === "廢止" && key === "abolishReason" && !value) {
      return { ok: false, reason: "廢止時必須填寫理由。" };
    }
    if (value !== (item[key] ?? "")) {
      next = { ...next, [key]: value };
      changed.push(labels[key]);
    }
  }
  if (changed.length === 0) return { ok: false, reason: "沒有要更新的申請內容。" };
  next = {
    ...next,
    history: [
      ...item.history,
      historyEntry(actor, `更新申請內容（${changed.join("、")}）`, ""),
    ],
  };
  return { ok: true, reason: "", reviewCase: next };
}

/**
 * 本關可否由某人決定（沿用文件 canDecideStep，含兩段閘門、自審阻擋、
 * scope 組別限定與審查員關收緊）：
 * - 案件須在審核中（v1 待指派／v2 待完成內容／待組長分派時無人可審，
 *   須先由組長指派審查員）；
 * - 審查員關只認被指派者一人；無指派時無人可審（舊案無 scope 時維持現況）。
 */
export function canDecideCaseStep(
  item: ReviewCase,
  index: number,
  actor: ApprovalActor,
  scope?: ApprovalScope,
): { ok: boolean; reason: string } {
  if (item.status !== "審核中") {
    const flowVersion: ReviewFlowVersion = item.flowVersion ?? "v1";
    if (flowVersion === "v2" && item.status === "待完成內容") {
      return { ok: false, reason: "案件尚未送組長：請先完成審查表內容並送組長，組長分派後才開放審核。" };
    }
    if (flowVersion === "v2" && item.status === "待組長分派") {
      return { ok: false, reason: "案件待組長分派，請組長先指派審查員。" };
    }
    return {
      ok: false,
      reason: item.status === "待指派" ? "案件待指派，請組長先指派審查員。" : "案件不在審核中，無法審核。",
    };
  }
  // canDecideStep 吃 GuidelineDoc 形狀：狀態以「送審中」對應審核中，
  // ownerId 留空（自審阻擋只認提出人 submittedBy）。
  const pseudo = {
    status: "送審中",
    approvalSteps: item.approvalSteps,
    submittedBy: item.submittedBy,
    ownerId: "",
  } as unknown as GuidelineDoc;
  return canDecideStep(pseudo, index, actor, scope);
}

/** 核准生效後對目標主檔的套用動作（由呼叫端執行，本檔只算、不寫主檔）。
 * type "create"＝制定案：初版列正式（見 buildCreateEffect／applyCreateEffectToDoc）。
 * 注意：MyReviewPage.applyEffect 目前沒有 create 分支，UI 路須先補上。 */
export interface ReviewCaseEffect {
  type: "review" | "revision" | "abolish" | "create";
  targetKind: ReviewCaseTargetKind;
  targetId: string;
  targetCode: string;
  targetName: string;
  revisionOfVersion: string;
  abolishReason: string;
  /** 核准日（YYYY-MM-DD；審閱案以此更新 lastReviewDate）。 */
  approvedAt: string;
}

/**
 * 核准／退回一關（純函式）：
 * - 核准：記決定；全部關卡核准 → 狀態「核准生效」，回 effect（呼叫端套用主檔）。
 * - 退回：原因必填；整鏈重置、狀態改「退回」，呼叫端依 docStatusAfterCaseReturn
 *   恢復文件狀態（修訂退回草稿、審閱／廢止退回提出前狀態）。
 * - 送關檢查（2026-12-06，D10 預設值 (a) 硬擋）：核准時檢查下一關是否已有
 *   確定的承接人（具名指派，或依現行資格邏輯至少有一位候選人，
 *   見 orgStructure.stepHasCandidate；D11 舊案亦以此為準，不回填預設承接人）；
 *   未確定時擋下核准、不寫入、不改狀態。最後一關不檢查下一關；
 *   退回不檢查（退回是整案退回，不需要下一關有人）。
 *   users 未傳或為空時不檢查（呼叫端未載入人員名單時不擋，避免舊呼叫端卡死）。
 * - signer（簽名模式，wizard 專家關用）：有傳時 decidedBy 記簽名人姓名
 *   （非經手人），history 註記簽核方式與經手人；簽屬日一律為送出當日（decidedAt＝now，
 *   無日期輸入欄，不可手改為過去日期）。未傳時行為完全不變。
 */
export function decideCaseStep(
  item: ReviewCase,
  index: number,
  actor: ApprovalActor,
  decision: "核准" | "退回",
  note: string,
  scope?: ApprovalScope,
  signer?: { name: string; method: "打字簽名" | "手寫簽名" },
  users?: OrgUserInput[],
): { ok: boolean; reason: string; reviewCase?: ReviewCase; effect?: ReviewCaseEffect } {
  const gate = canDecideCaseStep(item, index, actor, scope);
  if (!gate.ok) return gate;
  if (decision === "退回" && !note.trim()) {
    return { ok: false, reason: "退回時必須填寫原因。" };
  }
  const signerName = signer?.name.trim() ?? "";
  if (decision === "核准" && signer && !signerName) {
    return { ok: false, reason: "簽名模式須填寫簽名人姓名。" };
  }
  if (decision === "核准" && users && users.length > 0) {
    const nextIndex = index + 1;
    const nextStep = item.approvalSteps[nextIndex];
    if (nextStep && !stepHasCandidate(nextStep, scope, users)) {
      return {
        ok: false,
        reason: `下一關（${nextStep.phase}・${nextStep.role}）尚未設定承接人，請先指定承接人再核准。`,
      };
    }
  }
  const now = new Date().toISOString();
  const steps = item.approvalSteps.map((step, idx) =>
    idx === index
      ? { ...step, decision, note: note.trim(), decidedBy: signerName || actor.name, decidedAt: now }
      : step,
  );
  if (decision === "退回") {
    const reset = steps.map((step) => {
      const { note: _note, decidedBy: _by, decidedAt: _at, ...rest } = step;
      return { ...rest, decision: "待審核" as const };
    });
    const next: ReviewCase = {
      ...item,
      status: "退回",
      approvalSteps: reset,
      lastReturnReason: note.trim(),
      returnCount: item.returnCount + 1,
      updatedAt: now,
      history: [
        ...item.history,
        historyEntry(actor, `第 ${index + 1} 關退回修改`, note.trim()),
      ],
    };
    return { ok: true, reason: "", reviewCase: next };
  }
  const allApproved = steps.every((step) => step.decision === "核准");
  const historyNote = [
    note.trim(),
    signerName
      ? `簽核方式：${signer?.method ?? "打字簽名"}（簽名人 ${signerName}，經手 ${actor.name}）`
      : "",
  ]
    .filter(Boolean)
    .join("；");
  const next: ReviewCase = {
    ...item,
    approvalSteps: steps,
    ...(allApproved ? { status: "核准生效" as const } : {}),
    updatedAt: now,
    history: [
      ...item.history,
      historyEntry(
        actor,
        allApproved ? "全部核准，核准生效" : `第 ${index + 1} 關核准`,
        historyNote,
      ),
    ],
  };
  if (!allApproved) return { ok: true, reason: "", reviewCase: next };
  const effect: ReviewCaseEffect = {
    type:
      item.kind === "審閱"
        ? "review"
        : item.kind === "修訂"
          ? "revision"
          : item.kind === "廢止"
            ? "abolish"
            : "create",
    targetKind: item.targetKind,
    targetId: item.targetId,
    targetCode: item.targetCode,
    targetName: item.targetName,
    revisionOfVersion: item.revisionOfVersion,
    abolishReason: item.abolishReason,
    approvedAt: now.slice(0, 10),
  };
  return { ok: true, reason: "", reviewCase: next, effect };
}

/**
 * 制定案核准生效的 effect（純函式；decideCaseStep 全部核准時亦回傳同型 effect，
 * 本函式供呼叫端在需要時獨立建出，例如重算／補套用時）。
 * 制定不升版：初版版號即目標版號（例 v1.0），生效只改狀態為正式＋制定日期。
 */
export function buildCreateEffect(
  item: ReviewCase,
  approvedAt: string = new Date().toISOString().slice(0, 10),
): ReviewCaseEffect {
  return {
    type: "create",
    targetKind: item.targetKind,
    targetId: item.targetId,
    targetCode: item.targetCode,
    targetName: item.targetName,
    revisionOfVersion: "",
    abolishReason: "",
    approvedAt,
  };
}

/**
 * 制定案核准生效後，文件主檔應改的內容（純函式，由呼叫端寫入主檔）：
 * 狀態改正式、制定日期＝核准日、版號不變、revisionOfVersion 清空、記一筆歷史。
 * 呼叫端另須寫版本快照（saveGuidelineDocVersionSnapshot，初版全文快照），
 * 本函式只算主檔 patch、不寫庫、不寫快照。
 * 注意：MyReviewPage.applyEffect 目前沒有 create 分支——UI 路須補分支：
 * 以本函式算出 next 後 saveGuidelineDoc＋寫版本快照，不可把 create effect
 * 餵給現行的修訂分支（會誤升版）。
 */
export function applyCreateEffectToDoc(
  target: GuidelineDoc,
  effect: ReviewCaseEffect,
  actor: { id: string; name: string },
): GuidelineDoc {
  return {
    ...target,
    status: "正式",
    revisionOfVersion: "",
    announceDate: target.announceDate || effect.approvedAt,
    history: [
      ...target.history,
      {
        at: new Date().toISOString(),
        actorId: actor.id,
        actorName: actor.name,
        action: "制定核准，列為正式文件",
        note: `${target.code}｜${target.name}｜${target.version}`,
      },
    ],
  };
}

/**
 * 退回上一關（純函式，2026-12-06，D8 預設值 (a)）：
 * 由當前待審關（index，須為 currentCaseStepIndex）的決定者發起，把上一關
 * （index - 1）重置為「待審核」，清除其 note／decidedBy／decidedAt
 * （保留 assigneeId／assigneeName）；案件狀態維持「審核中」；
 * index 之後的關維持「待審核」不變；不動文件主檔、不重置其他關。
 * 與整案退回（decideCaseStep「退回」）的區別：不改 status、不動主檔、
 * 不計入 returnCount／lastReturnReason（退回次數只計整案退回），
 * 只在 history 留一筆「第 N 關退回上一關」＋原因；不通知（D4／D12 預設值）。
 * 閘門：index > 0；案件須為「審核中」；發起人須通過 canDecideCaseStep
 * （即當前關的決定者）；上一關須為已核准（否則無關可退）；原因必填。
 */
export function returnCaseStepToPrevious(
  item: ReviewCase,
  index: number,
  actor: ApprovalActor,
  note: string,
  scope?: ApprovalScope,
): { ok: boolean; reason: string; reviewCase?: ReviewCase } {
  if (index <= 0) return { ok: false, reason: "第一關沒有上一關可以退回。" };
  if (index !== currentCaseStepIndex(item)) {
    return { ok: false, reason: "只能由目前待審的關卡退回上一關。" };
  }
  const gate = canDecideCaseStep(item, index, actor, scope);
  if (!gate.ok) return gate;
  if (!note.trim()) return { ok: false, reason: "退回上一關時必須填寫原因。" };
  const previous = item.approvalSteps[index - 1];
  if (!previous || previous.decision !== "核准") {
    return { ok: false, reason: "上一關尚未核准，沒有可以退回重審的關卡。" };
  }
  const now = new Date().toISOString();
  const steps = item.approvalSteps.map((step, idx) => {
    if (idx !== index - 1) return step;
    const { note: _note, decidedBy: _by, decidedAt: _at, ...rest } = step;
    return { ...rest, decision: "待審核" as const };
  });
  const next: ReviewCase = {
    ...item,
    approvalSteps: steps,
    updatedAt: now,
    history: [
      ...item.history,
      historyEntry(
        actor,
        `第 ${index + 1} 關退回上一關（第 ${index} 關重新審核）`,
        note.trim(),
      ),
    ],
  };
  return { ok: true, reason: "", reviewCase: next };
}

/** 退回後文件應恢復的狀態：修訂／制定退回草稿（可改後重提）、審閱／廢止退回提出前狀態。 */
export function docStatusAfterCaseReturn(item: ReviewCase): string {
  return item.kind === "修訂" || item.kind === "制定" ? "草稿" : item.docStatusBefore || "正式";
}

/**
 * 是否輪到登入者處理（待我審核清單用）：
 * - 待指派（v1）／待組長分派（v2）：登入者為該案負責小組組長（多位皆可）或管理員；
 * - 待完成內容（v2）：提出人填寫中，不列入待辦；
 * - 審核中：目前待審關卡可由登入者決定；
 * - 其餘狀態不列入。
 */
export function isCasePendingFor(
  item: ReviewCase,
  actor: ApprovalActor,
  scope?: ApprovalScope,
): boolean {
  if (item.status === "待指派" || item.status === "待組長分派") {
    return actor.isAdmin || item.leaderIds.includes(actor.id);
  }
  if (item.status === "審核中") {
    const index = currentCaseStepIndex(item);
    if (index < 0) return false;
    return canDecideCaseStep(item, index, actor, scope).ok;
  }
  return false;
}

/**
 * 提出審查表（純函式，指標案用）：建案＋指標狀態改送審。
 * - 制定不走指標審查表案（第一期只做文件制定，指標制定另案）。
 * - 修訂：只有啟用中的指標可發起（指標無 startRevision／revisionOfVersion 欄位，
 *   修訂核准後只更新修訂日期、不升版）；修訂內容與理由必填。
 * - 審閱／廢止：啟用或草稿可提出；廢止理由必填，核准後狀態才改停用。
 * - 審閱核准後更新審閱日期、狀態恢復提出前狀態；廢止核准後狀態改停用，
 *   歷史區間資料保留查詢（指標停用不刪資料）。
 * 已有進行中案件（待指派／待完成內容／待組長分派／審核中）時擋下，避免同一指標重複提案。
 */
export function buildReviewCaseForIndicator(
  item: {
    id: string;
    code: string;
    name: string;
    version: string;
    status: string;
    groupId: string;
    reviewWorkGroupId: string;
    subCategory: string;
  },
  kind: ReviewCaseKind,
  input: {
    revisionContent: string;
    abolishReason: string;
    submitNote: string;
    impactScope: string;
    alternativeDoc: string;
    revisionDiff: string[];
  },
  templateSteps: DocumentApprovalTemplateStep[],
  scope: { leaderIds: string[]; leaderNames: string[]; convenerIds: string[] },
  actor: { id: string; name: string },
  openCases: ReviewCase[] = [],
  options?: {
    reviewFormFields?: ReviewFormFieldSettings;
    stepAssigneeDefaults?: Array<{ assigneeId: string; assigneeName: string }>;
    /** 流程版本（未傳＝"v2"）；舊案相容時傳 "v1"。 */
    flowVersion?: ReviewFlowVersion;
  },
): { ok: boolean; reason: string; reviewCase?: ReviewCase; docStatusBefore?: string } {
  if (kind === "制定") {
    return { ok: false, reason: "指標制定不走審查表案（第一期只做文件制定）。" };
  }
  if (openCases.some((c) => c.targetId === item.id && (OPEN_REVIEW_CASE_STATUSES as readonly string[]).includes(c.status))) {
    return { ok: false, reason: "此指標已有進行中的審查表案，請先到「待我審核」追蹤。" };
  }
  if (kind === "修訂" && !input.revisionContent.trim()) {
    return { ok: false, reason: "請填寫修訂內容與理由。" };
  }
  if (kind === "廢止" && !input.abolishReason.trim()) {
    return { ok: false, reason: "廢止時必須填寫理由。" };
  }
  if (kind === "修訂" && item.status !== "啟用") {
    return { ok: false, reason: "只有啟用中的指標可以發起修訂。" };
  }
  if ((kind === "審閱" || kind === "廢止") && item.status !== "啟用" && item.status !== "草稿") {
    return { ok: false, reason: "送審中的指標已有進行中的審查流程。" };
  }
  const reviewCase = buildReviewCase({
    kind,
    targetKind: "指標",
    targetId: item.id,
    targetCode: item.code,
    targetName: item.name,
    targetVersion: item.version,
    reviewGroupId: item.groupId,
    reviewWorkGroupId: item.reviewWorkGroupId,
    leaderIds: scope.leaderIds,
    leaderNames: scope.leaderNames,
    convenerIds: scope.convenerIds,
    revisionContent: input.revisionContent.trim(),
    abolishReason: input.abolishReason.trim(),
    submitNote: input.submitNote.trim(),
    impactScope: input.impactScope.trim(),
    alternativeDoc: input.alternativeDoc.trim(),
    revisionOfVersion: "",
    revisionDiff: input.revisionDiff,
    docStatusBefore: item.status,
    templateSteps,
    reviewFormFields: options?.reviewFormFields,
    flowKey: templateKeyFor("護理指標", item.subCategory),
    flowVersion: options?.flowVersion ?? "v2",
    stepAssigneeDefaults: options?.stepAssigneeDefaults,
    actor,
  });
  return { ok: true, reason: "", reviewCase, docStatusBefore: item.status };
}

/**
 * 指標案核准生效後，指標主檔應改的狀態（純函式，由呼叫端寫入主檔）：
 * - 審閱：狀態恢復提出前狀態，審閱日期＝核准日；
 * - 修訂：狀態恢復提出前狀態（啟用），修訂日期＝核准日（指標修訂不升版）；
 * - 廢止：狀態改停用（歷史區間資料保留查詢）。
 */
export function indicatorStatusAfterCaseEffect(
  effect: ReviewCaseEffect,
  docStatusBefore: string,
): { status: string; lastReviewDate: string; lastRevisionDate: string } {
  if (effect.type === "create") {
    // 指標制定不走審查表案（buildReviewCaseForIndicator 已擋）；防禦性分支：狀態不動。
    return { status: docStatusBefore || "啟用", lastReviewDate: "", lastRevisionDate: "" };
  }
  if (effect.type === "review") {
    return { status: docStatusBefore || "啟用", lastReviewDate: effect.approvedAt, lastRevisionDate: "" };
  }
  if (effect.type === "abolish") {
    return { status: "停用", lastReviewDate: "", lastRevisionDate: "" };
  }
  return { status: docStatusBefore || "啟用", lastReviewDate: "", lastRevisionDate: effect.approvedAt };
}

/** 某目標的進行中案件（待指派／待完成內容／待組長分派／審核中），有則擋重複提案、文件清單顯示追蹤提示。 */
export function openReviewCaseForTarget(targetId: string, cases: ReviewCase[]): ReviewCase | null {
  return (
    cases.find(
      (item) => item.targetId === targetId && (OPEN_REVIEW_CASE_STATUSES as readonly string[]).includes(item.status),
    ) ?? null
  );
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => String(item)).filter(Boolean);
}

function normalizeApprovalSteps(raw: unknown): DocumentApprovalStep[] {
  if (!Array.isArray(raw)) return [];
  const steps: DocumentApprovalStep[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const phase = row.phase === "行政審查" ? "行政審查" : "專業審查";
    const decision = row.decision === "核准" || row.decision === "退回" ? row.decision : "待審核";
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

function normalizeFormChecklist(raw: unknown): ReviewFormChecklistItemState[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: ReviewFormChecklistItemState[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const id = asString(row.id).trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      checked: row.checked === true,
      notApplicable: row.notApplicable === true,
    });
  }
  return out;
}

function normalizePublicSignature(raw: unknown): ReviewCasePublicSignature | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  if (!asString(row.signerName).trim()) return null;
  return {
    readerName: asString(row.readerName),
    readDate: asString(row.readDate),
    contentUnderstood: row.contentUnderstood === true,
    wordingUnderstood: row.wordingUnderstood === true,
    signerName: asString(row.signerName),
    method: row.method === "手寫" ? "手寫" : "打字",
    signedAt: asString(row.signedAt),
  };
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

export function normalizeReviewCase(id: string, raw: unknown): ReviewCase {
  const data = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const kind = asString(data.kind);
  const status = asString(data.status);
  const targetKind = asString(data.targetKind);
  return {
    id,
    kind: kind === "修訂" || kind === "廢止" || kind === "制定" ? (kind as ReviewCaseKind) : "審閱",
    status: (["待指派", "待完成內容", "待組長分派", "審核中", "核准生效", "退回"] as readonly string[]).includes(status)
      ? (status as ReviewCaseStatus)
      : "待指派",
    flowVersion: asString(data.flowVersion) === "v2" ? "v2" : "v1",
    targetKind: targetKind === "指標" ? "指標" : "文件",
    targetId: asString(data.targetId),
    targetCode: asString(data.targetCode),
    targetName: asString(data.targetName),
    targetVersion: asString(data.targetVersion, "v1.0"),
    submittedBy: asString(data.submittedBy),
    submittedByName: asString(data.submittedByName),
    submittedAt: asString(data.submittedAt),
    reviewGroupId: asString(data.reviewGroupId),
    reviewWorkGroupId: asString(data.reviewWorkGroupId),
    leaderIds: asStringArray(data.leaderIds),
    leaderNames: asStringArray(data.leaderNames),
    convenerIds: asStringArray(data.convenerIds),
    stepAssigneeIds: asStringArray(data.stepAssigneeIds),
    revisionContent: asString(data.revisionContent),
    submitNote: asString(data.submitNote),
    abolishReason: asString(data.abolishReason),
    impactScope: asString(data.impactScope),
    alternativeDoc: asString(data.alternativeDoc),
    revisionOfVersion: asString(data.revisionOfVersion),
    revisionDiff: asStringArray(data.revisionDiff),
    approvalSteps: normalizeApprovalSteps(data.approvalSteps),
    flowKey: asString(data.flowKey),
    reviewFormFields: normalizeReviewFormFields(data.reviewFormFields),
    assignedReviewerId: asString(data.assignedReviewerId),
    assignedReviewerName: asString(data.assignedReviewerName),
    assignedBy: asString(data.assignedBy),
    assignedAt: asString(data.assignedAt),
    docStatusBefore: asString(data.docStatusBefore),
    lastReturnReason: asString(data.lastReturnReason),
    returnCount: Number.isFinite(Number(data.returnCount)) ? Math.floor(Number(data.returnCount)) : 0,
    formChecklist: normalizeFormChecklist(data.formChecklist),
    publicSignature: normalizePublicSignature(data.publicSignature),
    history: normalizeHistory(data.history),
    createdAt: asString(data.createdAt),
    updatedAt: asString(data.updatedAt),
  };
}

const db = () => getFirebaseDb();

export async function loadReviewCases(): Promise<ReviewCase[]> {
  const snapshot = await getDocs(collection(db(), REVIEW_CASES_COLLECTION));
  return snapshot.docs
    .map((item) => normalizeReviewCase(item.id, item.data()))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.targetCode.localeCompare(b.targetCode, "zh-Hant"));
}

export async function saveReviewCase(
  item: ReviewCase,
  actor: { id: string; name: string },
  action: string,
  detail = "",
): Promise<void> {
  const { id, ...value } = item;
  const now = new Date().toISOString();
  await setDoc(
    doc(db(), REVIEW_CASES_COLLECTION, id),
    { ...value, updatedAt: now, ...(item.createdAt ? {} : { createdAt: now }) },
    { merge: true },
  );
  logAudit(db(), {
    actor: actor.id,
    actorName: actor.name,
    action,
    targetType: "reviewCase",
    targetId: id,
    detail: detail || `${item.targetCode}｜${item.targetName}｜${item.kind}｜${item.status}`,
  });
}
