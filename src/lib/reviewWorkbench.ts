/**
 * 審核作業四子頁分類（v1.89.45 包 C，純函式，可在 node 單元測試）：
 * - 待派工：待指派（v1）／待組長分派（v2／v3 廢止）且登入者為負責小組組長
 *   （或管理員）；或 v3 審核中、目前待審為組員審核／審查員關且尚未指派
 *   （isCaseAwaitingAssignment，組長派工）。
 * - 待審核：審核中、目前待審關可由登入者決定（待派工的未指派組員關除外，
 *   該關無人可審，歸待派工）。
 * - 待回覆：狀態「待回覆」且登入者為被指定的回覆者（或管理員）。
 * - 進度查詢：與登入者相關的全部案件（提出人／組長／召集人／各關具名指派者／
 *   被指派組員／回覆對象／回覆輪次參與者；管理員視為與全部案件相關），
 *   含已結案（核准生效／退回）案件的進度追蹤。
 * 「新派」數量定義（包 C 採用）：各子頁標題旁角標＝該子頁內與自己相關的
 * 待處理案件數（即該子頁清單筆數）；進度查詢不顯示角標（非待辦）。
 */
import {
  canDecideCaseStep,
  currentCaseStepIndex,
  isCaseAwaitingAssignment,
  isReplyTarget,
  type ReviewCase,
} from "./reviewCases";
import type { ApprovalActor } from "./documents";
import type { ApprovalScope } from "./orgStructure";

export type ReviewWorkbenchTab = "assign" | "review" | "reply" | "progress";

export const REVIEW_WORKBENCH_TABS: Array<{ id: ReviewWorkbenchTab; label: string }> = [
  { id: "assign", label: "待派工" },
  { id: "review", label: "待審核" },
  { id: "reply", label: "待回覆" },
  { id: "progress", label: "進度查詢" },
];

/**
 * 案件是否與某人相關（進度查詢用）：提出人／組長／召集人／各關具名指派者／
 * 被指派組員／回覆對象／回覆輪次參與者。管理員視為與全部案件相關。
 */
export function isCaseRelatedTo(item: ReviewCase, actorId: string, isAdmin = false): boolean {
  if (isAdmin) return true;
  if (item.submittedBy === actorId) return true;
  if (item.leaderIds.includes(actorId)) return true;
  if (item.convenerIds.includes(actorId)) return true;
  if (item.stepAssigneeIds.includes(actorId)) return true;
  if (item.assignedReviewerId === actorId) return true;
  if (item.replyPending?.targetId === actorId) return true;
  if (
    item.replyRounds.some(
      (round) =>
        round.targetId === actorId ||
        round.requestedBy === actorId ||
        round.repliedBy === actorId,
    )
  ) {
    return true;
  }
  return false;
}

export interface ReviewWorkbenchPlacement {
  assign: boolean;
  review: boolean;
  reply: boolean;
  progress: boolean;
}

/** 一案在四子頁的歸屬（同一案可同時出現在待辦子頁與進度查詢）。 */
export function classifyReviewCaseForTabs(
  item: ReviewCase,
  actor: ApprovalActor,
  scope?: ApprovalScope,
): ReviewWorkbenchPlacement {
  const isLeader = actor.isAdmin || item.leaderIds.includes(actor.id);
  const assign =
    ((item.status === "待指派" || item.status === "待組長分派") && isLeader) ||
    (isCaseAwaitingAssignment(item) && isLeader);
  const currentIndex = currentCaseStepIndex(item);
  const review =
    item.status === "審核中" &&
    currentIndex >= 0 &&
    !isCaseAwaitingAssignment(item) &&
    canDecideCaseStep(item, currentIndex, actor, scope).ok;
  const reply = item.status === "待回覆" && (actor.isAdmin || isReplyTarget(item, actor.id));
  const progress = isCaseRelatedTo(item, actor.id, actor.isAdmin);
  return { assign, review, reply, progress };
}

export type DispatchStatsPeriod = "calendarYear" | "academicYear";

export interface MemberDispatchCount {
  memberId: string;
  memberName: string;
  count: number;
}

/**
 * 組員派工件數統計：每件申請案按目前承辦人計一次，依目前派工日期歸期；
 * 年度為 1/1–12/31，學年度為 8/1–次年 7/31。輸入可先由呼叫端篩選工作小組。
 */
export function countMemberDispatches(
  cases: ReviewCase[],
  period: DispatchStatsPeriod,
  startYear: number,
): { startDate: string; endDate: string; counts: MemberDispatchCount[] } {
  const startDate = period === "academicYear"
    ? `${startYear}-08-01`
    : `${startYear}-01-01`;
  const endDate = period === "academicYear"
    ? `${startYear + 1}-08-01`
    : `${startYear + 1}-01-01`;
  const counts = new Map<string, MemberDispatchCount>();
  for (const item of cases) {
    if (!item.assignedReviewerId || !item.assignedAt) continue;
    const assignedDate = item.assignedAt.slice(0, 10);
    if (assignedDate < startDate || assignedDate >= endDate) continue;
    const row = counts.get(item.assignedReviewerId) ?? {
      memberId: item.assignedReviewerId,
      memberName: item.assignedReviewerName || item.assignedReviewerId,
      count: 0,
    };
    row.count += 1;
    counts.set(item.assignedReviewerId, row);
  }
  return {
    startDate,
    endDate: period === "academicYear"
      ? `${startYear + 1}-07-31`
      : `${startYear}-12-31`,
    counts: [...counts.values()].sort((a, b) => b.count - a.count || a.memberName.localeCompare(b.memberName, "zh-Hant")),
  };
}

/**
 * 最後審核進度（進度查詢清單用，加日期）：
 * 有已決定關卡時取最後一關已決定的關卡＋決定日期；無已決定關卡時，
 * 待回覆顯示指定回覆對象＋要求日期，否則顯示目前待審關＋更新日期。
 */
export function lastCaseProgress(item: ReviewCase): { text: string; date: string } {
  for (let index = item.approvalSteps.length - 1; index >= 0; index--) {
    const step = item.approvalSteps[index];
    if (step.decision !== "待審核") {
      return {
        text: `第 ${index + 1} 關 ${step.phase}・${step.role} ${step.decision}`,
        date: (step.decidedAt ?? "").slice(0, 10),
      };
    }
  }
  if (item.replyPending) {
    return {
      text: `待回覆：請${item.replyPending.targetKind} ${item.replyPending.targetName} 回覆`,
      date: item.replyPending.requestedAt.slice(0, 10),
    };
  }
  const index = currentCaseStepIndex(item);
  if (index >= 0) {
    const step = item.approvalSteps[index];
    return {
      text: `待第 ${index + 1} 關 ${step.phase}・${step.role} 審核`,
      date: item.updatedAt.slice(0, 10),
    };
  }
  return { text: item.status, date: item.updatedAt.slice(0, 10) };
}
