/**
 * 審查表案（v1.89.27 第二批，計畫 §4.2 選項 A；2026-12-06 改依示意圖七階）：
 * 審查表獨立集合 `reviewCases`，每案一份（每一次提出產生一份，歷史不覆寫）。
 * 七階＝提出申請（第 1 階）＋六關審核（第 2–7 階：審查員→督導→組長→
 * 執行幹事→召集人→副主任），以 DEFAULT_APPROVAL_TEMPLATE_STEPS 為準；
 * 舊鏈（專家×2→督導→審查員→組長→召集人→副主任）已取消，新案不再建出，
 * 已在跑的舊案仍以案內既有關卡走完（canDecideStep 保留專家相容分支）。
 *
 * 狀態：待指派（組長收案前）→ 審核中（組長指派審查員後）→ 核准生效／退回。
 * 核准生效後對目標主檔的套用（審閱→更新 lastReviewDate；修訂→升版列正式；
 * 廢止→改廢止）由呼叫端（待我審核頁）依 decideCaseStep 回傳的 effect 執行，
 * 本檔只算 effect、不寫目標主檔。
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
  startRevision,
  type ApprovalActor,
  type DocumentApprovalStep,
  type DocumentApprovalTemplateStep,
  type DocumentHistoryEntry,
  type GuidelineDoc,
} from "./documents";
import {
  assignReviewerToMember,
  type ApprovalScope,
  type OrgUserInput,
} from "./orgStructure";

export const REVIEW_CASES_COLLECTION = "reviewCases";

/** 案由：審閱／修訂／廢止（審閱案即審查表案的一種，走七階）。 */
export type ReviewCaseKind = "審閱" | "修訂" | "廢止";
export const REVIEW_CASE_KINDS: ReviewCaseKind[] = ["審閱", "修訂", "廢止"];

/** 審查表案狀態：待指派 → 審核中 → 核准生效／退回。 */
export type ReviewCaseStatus = "待指派" | "審核中" | "核准生效" | "退回";
export const REVIEW_CASE_STATUSES: ReviewCaseStatus[] = ["待指派", "審核中", "核准生效", "退回"];

/** 對象：文件或指標的 id＋編號＋名稱（指標案資料模型已留，UI 先只開文件案）。 */
export type ReviewCaseTargetKind = "文件" | "指標";

export interface ReviewCase {
  id: string;
  kind: ReviewCaseKind;
  status: ReviewCaseStatus;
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
  /** 各關具名指派者職編（專家／審查員指派後寫入；規則層 update 判斷用）。 */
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
  /** 七階進度（沿用現有模板七關，不改順序）。 */
  approvalSteps: DocumentApprovalStep[];
  /** 組長指派的審查員（Q10 A，一位；指派完成才進審核中）。 */
  assignedReviewerId: string;
  assignedReviewerName: string;
  assignedBy: string;
  assignedAt: string;
  /** 提出前的文件狀態（退回時恢復用：審閱／廢止退回原狀態；修訂退回草稿）。 */
  docStatusBefore: string;
  lastReturnReason: string;
  returnCount: number;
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
 * 建審查表案（純函式）：狀態一律「待指派」，七階依模板建出；
 * 提出人不直接生效，須組長收案指派後才進審核中。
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
  actor: { id: string; name: string };
}): ReviewCase {
  const now = new Date().toISOString();
  return {
    id: newReviewCaseId(),
    kind: args.kind,
    status: "待指派",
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
    stepAssigneeIds: [],
    revisionContent: args.revisionContent,
    submitNote: args.submitNote,
    abolishReason: args.abolishReason,
    impactScope: args.impactScope,
    alternativeDoc: args.alternativeDoc,
    revisionOfVersion: args.revisionOfVersion,
    revisionDiff: [...args.revisionDiff],
    approvalSteps: buildApprovalSteps(args.templateSteps),
    assignedReviewerId: "",
    assignedReviewerName: "",
    assignedBy: "",
    assignedAt: "",
    docStatusBefore: args.docStatusBefore,
    lastReturnReason: "",
    returnCount: 0,
    history: [
      historyEntry(
        args.actor,
        `提出${args.kind}`,
        `${args.targetCode}｜${args.targetName}｜${args.targetVersion}`,
      ),
    ],
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * 提出審查表（純函式，文件案用）：建案＋文件狀態改送審中。
 * - 修訂：先走 startRevision（回草稿、記舊版版號），再改送審中；修訂內容與
 *   理由寫進 revisionSummary（審查表理由另存案內 revisionContent）。
 * - 廢止：狀態只改送審中，不直接改廢止（廢止核准後才改廢止）。
 * - 審閱：狀態改送審中，核准後恢復原狀態並更新 lastReviewDate。
 * 已有進行中案件（待指派／審核中）時擋下，避免同一文件重複提案。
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
): { ok: boolean; reason: string; reviewCase?: ReviewCase; doc?: GuidelineDoc } {
  if (openCases.some((c) => c.targetId === item.id && (c.status === "待指派" || c.status === "審核中"))) {
    return { ok: false, reason: "此文件已有進行中的審查表案，請先到「待我審核」追蹤。" };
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
  const reviewCase = buildReviewCase({
    kind,
    targetKind: "文件",
    targetId: item.id,
    targetCode: item.code,
    targetName: item.name,
    targetVersion: item.version,
    reviewGroupId: item.reviewGroupId,
    reviewWorkGroupId: item.reviewWorkGroupId,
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
    actor,
  });
  const nextDoc: GuidelineDoc = {
    ...base,
    status: "送審中",
    ...(kind === "修訂" ? { revisionSummary: input.revisionContent.trim() } : {}),
    history: [
      ...base.history,
      historyEntry(actor, `提出${kind}審查表`, `審查表案已建立（待指派），須走七階核准才生效`),
    ],
  };
  return { ok: true, reason: "", reviewCase, doc: nextDoc };
}

/**
 * 組長指派審查員（純函式，Q10 A）：
 * - 只在待指派時可指派；指派者須為該小組組長、被指派者須為該小組組員、
 *   一次一位、同一案一人一角（沿用 assignReviewerToMember）。
 * - 指派完成：審查員關寫入具名指派、狀態改審核中（指派前審查員關不開放）。
 */
export function assignCaseReviewer(
  item: ReviewCase,
  leader: { id: string; name: string },
  member: { id: string; name: string },
  users: OrgUserInput[],
): { ok: boolean; reason: string; reviewCase?: ReviewCase } {
  if (item.status !== "待指派") return { ok: false, reason: "只有待指派的案件可以指派審查員。" };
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
 * 本關可否由某人決定（沿用文件 canDecideStep，含兩段閘門、自審阻擋、
 * scope 組別限定與審查員關收緊）：
 * - 案件須在審核中（待指派時無人可審，須先由組長指派審查員）；
 * - 審查員關只認被指派者一人；無指派時無人可審（舊案無 scope 時維持現況）。
 */
export function canDecideCaseStep(
  item: ReviewCase,
  index: number,
  actor: ApprovalActor,
  scope?: ApprovalScope,
): { ok: boolean; reason: string } {
  if (item.status !== "審核中") {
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

/** 核准生效後對目標主檔的套用動作（由呼叫端執行，本檔只算、不寫主檔）。 */
export interface ReviewCaseEffect {
  type: "review" | "revision" | "abolish";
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
 */
export function decideCaseStep(
  item: ReviewCase,
  index: number,
  actor: ApprovalActor,
  decision: "核准" | "退回",
  note: string,
  scope?: ApprovalScope,
): { ok: boolean; reason: string; reviewCase?: ReviewCase; effect?: ReviewCaseEffect } {
  const gate = canDecideCaseStep(item, index, actor, scope);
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
        note.trim(),
      ),
    ],
  };
  if (!allApproved) return { ok: true, reason: "", reviewCase: next };
  const effect: ReviewCaseEffect = {
    type: item.kind === "審閱" ? "review" : item.kind === "修訂" ? "revision" : "abolish",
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

/** 退回後文件應恢復的狀態：修訂退回草稿（可改後重提）、審閱／廢止退回提出前狀態。 */
export function docStatusAfterCaseReturn(item: ReviewCase): string {
  return item.kind === "修訂" ? "草稿" : item.docStatusBefore || "正式";
}

/**
 * 是否輪到登入者處理（待我審核清單用）：
 * - 待指派：登入者為該案負責小組組長（多位皆可）或管理員；
 * - 審核中：目前待審關卡可由登入者決定；
 * - 其餘狀態不列入。
 */
export function isCasePendingFor(
  item: ReviewCase,
  actor: ApprovalActor,
  scope?: ApprovalScope,
): boolean {
  if (item.status === "待指派") {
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
 * - 修訂：只有啟用中的指標可發起（指標無 startRevision／revisionOfVersion 欄位，
 *   修訂核准後只更新修訂日期、不升版）；修訂內容與理由必填。
 * - 審閱／廢止：啟用或草稿可提出；廢止理由必填，核准後狀態才改停用。
 * - 審閱核准後更新審閱日期、狀態恢復提出前狀態；廢止核准後狀態改停用，
 *   歷史區間資料保留查詢（指標停用不刪資料）。
 * 已有進行中案件（待指派／審核中）時擋下，避免同一指標重複提案。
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
): { ok: boolean; reason: string; reviewCase?: ReviewCase; docStatusBefore?: string } {
  if (openCases.some((c) => c.targetId === item.id && (c.status === "待指派" || c.status === "審核中"))) {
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
  if (effect.type === "review") {
    return { status: docStatusBefore || "啟用", lastReviewDate: effect.approvedAt, lastRevisionDate: "" };
  }
  if (effect.type === "abolish") {
    return { status: "停用", lastReviewDate: "", lastRevisionDate: "" };
  }
  return { status: docStatusBefore || "啟用", lastReviewDate: "", lastRevisionDate: effect.approvedAt };
}

/** 某目標的進行中案件（待指派／審核中），有則擋重複提案、文件清單顯示追蹤提示。 */
export function openReviewCaseForTarget(targetId: string, cases: ReviewCase[]): ReviewCase | null {
  return (
    cases.find(
      (item) => item.targetId === targetId && (item.status === "待指派" || item.status === "審核中"),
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
    kind: kind === "修訂" || kind === "廢止" ? (kind as ReviewCaseKind) : "審閱",
    status: (["待指派", "審核中", "核准生效", "退回"] as readonly string[]).includes(status)
      ? (status as ReviewCaseStatus)
      : "待指派",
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
    assignedReviewerId: asString(data.assignedReviewerId),
    assignedReviewerName: asString(data.assignedReviewerName),
    assignedBy: asString(data.assignedBy),
    assignedAt: asString(data.assignedAt),
    docStatusBefore: asString(data.docStatusBefore),
    lastReturnReason: asString(data.lastReturnReason),
    returnCount: Number.isFinite(Number(data.returnCount)) ? Math.floor(Number(data.returnCount)) : 0,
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
