/**
 * 審查表案（v1.89.27 第二批，計畫 §4.2 選項 A；2026-12-06 改依示意圖七階；
 * 2026-12-06 審查流程改版 v2：五關新流程，舊案 v1 維持原流程）：
 * 審查表獨立集合 `reviewCases`，每案一份（每一次提出產生一份，歷史不覆寫）。
 * v1＝提出申請（第 1 階）＋六關審核（第 2–7 階：審查員→督導→組長→
 * 執行幹事→召集人→副主任），舊案以案內快照走完；
 * v2＝提出人先完成審查表內容（待完成內容）→送組長（待組長分派）→組長分派組員
 * →審核中，五關審核：審查員（組員審核）→督導（專業審查段）→執行幹事→
 * 召集人→副主任（行政審查段）；廢止案 v2 只有行政三關，不需分派組員。
 * v3（2026-12-07，取代 v2；新案預設走 v3，舊案 v1／v2 進行中案件走完舊流程）：
 * 修訂／審閱／制定八關＝專家→專家→督導（專業審查段）→組員審核→組長→
 * 召集人→副主任→公告（行政審查段）；提出申請與待派工是流程動作（非決定關）：
 * 提出後直接進審核中跑專家審查（專家由送審人自選、須先具名），專業審查全過後
 * 組長派工給組員（1 位）；副主任核准後召集人手動公告（公告關核准才算全部核准）。
 * 廢止案 v3 只有組長→召集人→副主任→公告（跳過組員審核，但仍需組長收案派工）。
 * 回覆循環（v3，Q8／Q9 B）：「需修改」不走 decideCaseStep 的整鏈重置退回，
 * 改走 requestCaseRevision／submitCaseReply——狀態改「待回覆」，回覆後回到
 * 組員審核關（專家／督導／組員關要求修改時回到要求的那一關），直到組員通過。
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
  effectiveStepWork,
  isAnnounceStep,
  isDispatchStep,
  isMemberStepRole,
  normalizeReviewFormFields,
  REVIEW_SIGNATURE_IMAGE_MAX_BYTES,
  signatureImageByteSize,
  startRevision,
  templateKeyFor,
  type ApprovalActor,
  type DocumentApprovalStep,
  type DocumentApprovalTemplateStep,
  type DocumentHistoryEntry,
  type GuidelineDoc,
  type ReviewFormFieldSettings,
  type StepAssigneeDefault,
} from "./documents";
import {
  assignReviewerToMember,
  stepHasCandidate,
  type ApprovalScope,
  type OrgUserInput,
} from "./orgStructure";
import {
  isReviewFormSignatureDone,
  isRowSignatureNotApplicable,
  normalizeReviewCheckItems,
  type ReviewFormCheckItem,
} from "./reviewFormWizard";

export const REVIEW_CASES_COLLECTION = "reviewCases";

/** 案由：審閱／修訂／廢止／制定（v2 起制定亦走審查表案，Q3）。 */
export type ReviewCaseKind = "審閱" | "修訂" | "廢止" | "制定";
export const REVIEW_CASE_KINDS: ReviewCaseKind[] = ["審閱", "修訂", "廢止", "制定"];

/** 流程版本：v1＝舊流程（六關、待指派）；v2＝五關／廢止三關（待完成內容→待組長分派）；
 * v3＝八關／廢止四關（專家×2＋督導→組員審核→組長→召集人→副主任→公告）。
 * v4（2026-12-09，Q1–Q12 定案；新案預設）：修訂走五關呈現
 * （申請單位填寫→確認事項→專業審查1→專業審查2→行政審查），決定關 8 關＝
 * 專家→專家→督導→組員審核→組長→品管組副召集人→品管組召集人→公告；
 * 制定 8 關（專家 2 位，v1.89.63 Q2 B）、廢止 4 關（行政鏈 only）；影響範圍欄位刪除、
 * 修訂內容改選填、提出時須完成到 2 位專家＋夾帶檔案、審閱限期限月、
 * 督導同單位自動配對。舊案 v1／v2／v3 以案內快照走完舊流程。 */
export type ReviewFlowVersion = "v1" | "v2" | "v3" | "v4";

/** 審查表案狀態：v1 待指派 → 審核中 → 核准生效／退回；
 * v2 待完成內容 → 待組長分派 → 審核中 → 核准生效／退回；
 * v3 待完成內容 → 審核中（專家審查→待派工→組員審核→…→公告）→ 核准生效／退回，
 * 廢止案 v3 待完成內容 → 待組長分派 → 審核中 → 核准生效／退回；
 * 「待回覆」為回覆循環中的暫留狀態（審核中 ↔ 待回覆，見 requestCaseRevision）。 */
export type ReviewCaseStatus =
  | "待指派"
  | "待完成內容"
  | "待組長分派"
  | "審核中"
  | "待回覆"
  | "核准生效"
  | "退回"
  | "取消申請";
export const REVIEW_CASE_STATUSES: ReviewCaseStatus[] = [
  "待指派",
  "待完成內容",
  "待組長分派",
  "審核中",
  "待回覆",
  "核准生效",
  "退回",
  "取消申請",
];

/** 進行中狀態（重複提案檢查與進行中案件查詢共用；v1＋v2＋v3 皆含）。 */
export const OPEN_REVIEW_CASE_STATUSES: ReviewCaseStatus[] = [
  "待指派",
  "待完成內容",
  "待組長分派",
  "審核中",
  "待回覆",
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
 * 列級簽名欄狀態（v1.89.60，Q3–Q6；存於 ReviewCase.formSignatures）：
 * 每個簽名欄一筆，以 fieldId 對應快照 checkItems 內 signatureFields 的 id。
 * - 簽名人為民眾（Q4 A）；手寫板簽署，手寫圖存 PNG data URL（Q5 B）；
 * - 與案級 publicSignature 分開存、分開計進度（不同欄位，不重複計算、
 *   不互相覆蓋）；signedAt 一律為儲存當日（見 updateReviewFormState）。
 * - 舊案無此欄位時視為空（無簽名欄、進度不受影響）。
 */
export interface ReviewFormSignatureState {
  fieldId: string;
  signerName: string;
  signedAt: string;
  imageDataUrl: string;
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

/** 回覆對象（v3 回覆循環，Q9 B）：申請人／組員／組長。
 * 各關可指定的回覆對象見 REPLY_TARGETS_BY_ROLE。 */
export type ReviewCaseReplyTargetKind = "申請人" | "組員" | "組長";

/** 各關「需修改」可指定的回覆對象（v3；v1.89.70 補組員與執行幹事）：
 * 專家／督導／組員審核 → 申請人；組長 → 申請人／組員；
 * 執行幹事／召集人／副主任 → 申請人／組員／組長。公告關不可要求修改。 */
export const REPLY_TARGETS_BY_ROLE: Record<string, ReviewCaseReplyTargetKind[]> = {
  "專家": ["申請人"],
  "督導": ["申請人"],
  "組員審核": ["申請人"],
  "組員": ["申請人"],
  "審查員": ["申請人"],
  "組長": ["申請人", "組員"],
  "執行幹事": ["申請人", "組員", "組長"],
  "品管組召集人": ["申請人", "組員", "組長"],
  "品管組副召集人": ["申請人", "組員", "組長"],
  "副主任": ["申請人", "組員", "組長"],
};

/** 回覆循環一輪（v3）：要求修改 → 被指定者回覆 → 回到回覆關重審。
 * replyPending 為進行中的一輪（狀態「待回覆」時非 null）；回覆完成後
 * 整輪移入 replyRounds（repliedAt／repliedBy／replyNote 補齊），replyPending 清空。
 * returnStepIndex：回覆後回到重審的關卡序號——v1.89.70 起一律回到要求的那一關、
 * 同一負責人重審（專家1退回回專家1，餘類推）。 */
export interface ReviewCaseReply {
  round: number;
  fromStepIndex: number;
  fromStepRole: string;
  targetKind: ReviewCaseReplyTargetKind;
  targetId: string;
  targetName: string;
  reason: string;
  requestedBy: string;
  requestedByName: string;
  requestedAt: string;
  returnStepIndex: number;
  returnStepRole: string;
  repliedAt?: string;
  repliedBy?: string;
  repliedByName?: string;
  replyNote?: string;
}

/** 附件（v3；只定欄位契約，不做上傳邏輯——上傳＋UI 由包 C 做）。
 * action 建議值：提出／專家審查／組員審核／申請人回覆／組長上呈／召集人上呈／公告。
 * stepIndex：所屬關卡序號（-1＝提出階段，無關卡）；stepRole 為該關角色名。 */
export interface ReviewCaseAttachment {
  id: string;
  fileName: string;
  fileUrl: string;
  /** Google Drive 檔案 id（v1.89.76；附件改存 Drive，刪除／下載靠它）。 */
  driveFileId?: string;
  uploadedBy: string;
  uploadedByName: string;
  uploadedAt: string;
  stepIndex: number;
  stepRole: string;
  action: string;
  size?: number;
  mimeType?: string;
}

export const REVIEW_CASE_ATTACHMENT_ACTIONS = [
  "提出",
  "專家審查",
  "組員審核",
  "申請人回覆",
  "組長上呈",
  "召集人上呈",
  "公告",
] as const;

export function newReviewCaseAttachmentId(): string {
  return `att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * 對應指標負責人提醒紀錄（v1.89.61，Q6 B；做法 B：案件內嵌）。
 * 一筆＝一個（指標 × 負責人）配對，且對應的 notifications 文件已成功寫入
 * （notificationId 即該文件 id；同一負責人對多指標只收一則通知時，
 * 該負責人的多筆紀錄共用同一個 notificationId）。
 * createdAt 為寫入當下的 ISO 字串（案件內嵌欄位不存 serverTimestamp）。
 */
export interface LinkedIndicatorReminder {
  reviewCaseId: string;
  docId: string;
  docCode: string;
  indicatorId: string;
  indicatorCode: string;
  indicatorName: string;
  ownerStaffId: string;
  ownerName: string;
  notificationId: string;
  createdBy: string;
  createdAt: string;
}

/** 提醒紀錄正規化（舊案無欄位時為空陣列；缺 notificationId／ownerStaffId 者捨棄，不算已提醒）。 */
export function normalizeLinkedIndicatorReminders(raw: unknown): LinkedIndicatorReminder[] {
  if (!Array.isArray(raw)) return [];
  const out: LinkedIndicatorReminder[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const indicatorId = asString(row.indicatorId);
    const ownerStaffId = asString(row.ownerStaffId);
    const notificationId = asString(row.notificationId);
    if (!indicatorId || !ownerStaffId || !notificationId) continue;
    const key = `${indicatorId}｜${ownerStaffId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      reviewCaseId: asString(row.reviewCaseId),
      docId: asString(row.docId),
      docCode: asString(row.docCode),
      indicatorId,
      indicatorCode: asString(row.indicatorCode),
      indicatorName: asString(row.indicatorName),
      ownerStaffId,
      ownerName: asString(row.ownerName),
      notificationId,
      createdBy: asString(row.createdBy),
      createdAt: asString(row.createdAt),
    });
  }
  return out;
}

/** 公告狀態（v3 接縫，Q4 C／Q5 A）：召集人手動按按鈕公告，系統同步公告 KM
 * 與站內公告。公告關核准時由 decideCaseStep 寫入 announcedAt／announcedBy／
 * announceChannels（["KM", "站內公告"]）；實際公告寫入動作（KM＋站內公告、
 * 文件主檔 announceDate）由呼叫端（包 C）執行，本檔只留狀態／欄位接縫。 */
export type ReviewCaseAnnounceStatus = "待公告" | "已公告";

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
  /**
   * 影響範圍（v4 已刪除：Q2 A 整欄刪掉，提出 Modal＋wizard 第 1 關＋進度
   * 計算＋顯示四處全刪；欄位僅供舊案相容保留，normalize 補 ""，新案一律 ""，
   * 不再顯示、不再必填、不再參與完成判定）。
   */
  impactScope: string;
  /** v4 申請時選擇（Q1 規格第 1 關；記在案內，不回寫主檔子類）： */
  /** 是否需要修改對應護理指標（Q6 A；只提醒對應指標負責人）。 */
  needsLinkedIndicatorRevision: boolean;
  /** 對應護理指標 id（文件主檔 relatedIndicatorIds 的當下快照）。 */
  linkedIndicatorIds: string[];
  /**
   * 對應指標負責人提醒紀錄（v1.89.61，Q6 B；做法 B：案件內嵌）。
   * 只有真的成功寫入 notifications 的（指標 × 負責人）配對才列入；
   * 空陣列＝未提醒（無對應、無負責人、勾「否」、或寫入全失敗）。
   * 案件詳情「已提醒」只認此欄位非空（見 MyReviewPage）。
   */
  linkedIndicatorReminders: LinkedIndicatorReminder[];
  /** 護理指標案申請時另選的類別（結構類／過程類／結果類；不回寫主檔子類）。 */
  indicatorSubCategoryChoice: string;
  /** 衛教教材案申請時另選的媒體形式（書面／影音／電子書；不回寫主檔子類）。 */
  eduMediaKind: string;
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
  /**
   * 建案時快照的確認項目文字（v1.89.56，Q4 B）：生效的確認項目清單
   * （設定值或 Word 2024 預設，含文字＋逐項不適用開關）；管理員改寫
   * 設定文字後，舊案仍照此快照走完。無快照的舊案為空陣列，wizard
   * 改讀程式常數（建案當時的文字）。
   */
  checkItems: ReviewFormCheckItem[];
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
  /** 列級簽名欄狀態（v1.89.60；wizard 第 2 關簽名欄，舊案無欄位時為空陣列）。 */
  formSignatures: ReviewFormSignatureState[];
  /** 民眾簽名（wizard 第 3 關，僅衛教教材適用；舊案／非衛教教材為 null）。 */
  publicSignature: ReviewCasePublicSignature | null;
  /** 附件（v3 欄位契約；上傳＋UI 由包 C 做，見 ReviewCaseAttachment）。 */
  attachments: ReviewCaseAttachment[];
  /** 進行中的回覆（v3；狀態「待回覆」時非 null，其餘狀態為 null）。 */
  replyPending: ReviewCaseReply | null;
  /** 已完成的回覆輪次（v3；每輪回覆完成後由 replyPending 移入）。 */
  replyRounds: ReviewCaseReply[];
  /** 回覆輪次累計（v3；每完成一輪＋1）。 */
  replyCount: number;
  /** 公告狀態（v3 接縫；公告關核准時改「已公告」，見 ReviewCaseAnnounceStatus）。 */
  announceStatus: ReviewCaseAnnounceStatus;
  /** 公告時間（ISO；公告關核准時寫入）。 */
  announcedAt: string;
  /** 公告者職編／姓名（公告關核准者＝召集人）。 */
  announcedBy: string;
  announcedByName: string;
  /** 公告管道（Q4 C：KM 與站內公告兩者都要；公告關核准時寫入）。 */
  announceChannels: string[];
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
 * - flowVersion 未傳時預設 "v3"（新案一律新流程）；傳 "v2"／"v1" 時走舊流程
 *   （只供舊案相容路徑與測試使用；v2 狀態「待完成內容」、五關／廢止三關；
 *   v1 狀態「待指派」、六關）。
 * - v3 狀態初值為「待完成內容」（暫存）：提出人填完審查表內容、
 *   以 submitCaseToLeader 送出後，非廢止案直接進「審核中」跑專家審查，
 *   廢止案改「待組長分派」等組長收案。
 * - v3 廢止案只有組長→召集人→副主任→公告（跳過組員審核，但仍需組長收案）：
 *   建案時依角色過濾，stepAssigneeDefaults 依原序號對齊後同步過濾，不錯位。
 * - v2 廢止案只有行政三關（執行幹事→召集人→副主任）：建案時濾掉專業段，
 *   stepAssigneeDefaults 依原序號對齊後同步過濾，不錯位。
 * - 提出人不直接生效，v3 須專家審查＋組長派工後才進組員審核。
 */
/** 院外專家手填資料（v1.89.48）：無職編，姓名必填；資格／所屬單位為顯示用，
 * 依現行專家資格結構（主治醫師／部定教職／N4，見 orgStructure
 * EXPERT_QUALIFICATION_KEYWORDS）取資格選項，另加「其他」。 */
export interface ExternalExpertInput {
  name: string;
  qualification: string;
  affiliation: string;
}

/** 院外專家資格選項（顯示用，不參與資格判定；手填時由送審人確認領域相符）。 */
export const EXTERNAL_EXPERT_QUALIFICATIONS = [
  "主治醫師",
  "教授",
  "副教授",
  "助理教授",
  "講師",
  "N4",
  "其他",
] as const;

export function emptyExternalExpert(): ExternalExpertInput {
  return { name: "", qualification: "", affiliation: "" };
}

/** 正規化一筆手填院外專家：姓名必填；資格只認清單內值（清單外視為未填）。 */
export function normalizeExternalExpert(input: ExternalExpertInput): {
  ok: boolean;
  reason: string;
  expert?: ExternalExpertInput;
} {
  const name = input.name.trim();
  if (!name) return { ok: false, reason: "請填寫院外專家姓名。" };
  const qualification = (EXTERNAL_EXPERT_QUALIFICATIONS as readonly string[]).includes(
    input.qualification.trim(),
  )
    ? input.qualification.trim()
    : "";
  return {
    ok: true,
    reason: "",
    expert: { name, qualification, affiliation: input.affiliation.trim() },
  };
}

/**
 * 專家自選一格：系統內候選（職編）或手填院外專家（無職編）。
 * v1.89.67，Q5 A：先選專家角色（醫療科主治醫師／教育部部定教職者／
 * 此領域照護護理師），再選系統內或系統外人員；role 為提案 UI 的篩選條件，
 * 不參與送出檢核（檢核仍以 staffId／姓名為準，見 expertPickComplete）。
 */
export type ExpertPick =
  | { source: "internal"; staffId: string; role?: string }
  | { source: "external"; expert: ExternalExpertInput; role?: string };

export function emptyExpertPick(): ExpertPick {
  return { source: "internal", staffId: "", role: "" };
}

/** 單格是否已填妥（系統內須選職編；院外須填姓名）。 */
export function expertPickComplete(pick: ExpertPick): boolean {
  return pick.source === "internal"
    ? pick.staffId.trim().length > 0
    : pick.expert.name.trim().length > 0;
}

/** 兩格是否皆填妥且不重複（同來源比職編／姓名；內外姓名互比由
 * resolveExpertAssigneeDefaults 以候選人名單核對，此處只擋同鍵重複）。 */
export function expertPicksValid(picks: ExpertPick[]): boolean {
  if (picks.length !== 2 || picks.some((pick) => !expertPickComplete(pick))) return false;
  const keys = picks.map((pick) =>
    pick.source === "internal" ? `id:${pick.staffId.trim()}` : `name:${pick.expert.name.trim()}`,
  );
  return keys[0] !== keys[1];
}

/**
 * 專家自選解析（v1.89.48，文件／指標兩頁共用；v1.89.63 Q2 B 起 v4 制定亦為
 * 2 位專家，與修訂／審閱相同）：
 * 專家格數＝流程模板專家關數（制定／修訂／審閱皆 2 格），
 * 系統內候選或手填院外寫入專家關的預設承接人。
 * - 系統內：須在候選名單內（資格不符或已停用擋下），寫入職編＋姓名。
 *   candidatesByPick 有給時逐格核對（v1.89.56：第 1 位含主治醫師、
 *   第 2 位只列部定教職或 N4，兩格資格不同）；未給時全格共用同一份名單。
 * - 院外：姓名必填，寫入姓名＋資格／所屬單位、assigneeExternal 為 true，
 *   assigneeId 留空（不編造職編）；審查結果由申請人在提案時代填
 *   （見 applyExpertProxyDecisions），未代填時走既有簽名／代寫機制
 *   （reviewAuthMode 為 sign，幹事／管理員代寫）。
 * - 兩格重複（同職編或同姓名）擋下。
 */
export function resolveExpertAssigneeDefaults(
  picks: ExpertPick[],
  expertIndexes: number[],
  baseDefaults: StepAssigneeDefault[],
  candidates: OrgUserInput[],
  candidatesByPick?: OrgUserInput[][],
): { ok: boolean; reason: string; defaults?: StepAssigneeDefault[] } {
  if (expertIndexes.length < 1) {
    return { ok: false, reason: "本案流程模板無專家關，請檢查子類流程設定。" };
  }
  const expected = expertIndexes.length;
  if (picks.length !== expected) {
    return { ok: false, reason: `請選定 ${expected} 位專家（送審人自選），再送出。` };
  }
  if (picks.some((pick) => !expertPickComplete(pick))) {
    return { ok: false, reason: `請選定 ${expected} 位專家（系統內自選或手填院外專家），再送出。` };
  }
  const resolved: StepAssigneeDefault[] = [];
  for (let pickIndex = 0; pickIndex < picks.length; pickIndex++) {
    const pick = picks[pickIndex]!;
    if (pick.source === "internal") {
      const pool = candidatesByPick?.[pickIndex] ?? candidates;
      const user = pool.find((candidate) => candidate.staffId === pick.staffId.trim());
      if (!user) {
        return { ok: false, reason: "所選專家不在候選名單（資格不符或已停用），請重新選擇。" };
      }
      resolved.push({ assigneeId: user.staffId, assigneeName: user.name });
    } else {
      const normalized = normalizeExternalExpert(pick.expert);
      if (!normalized.ok || !normalized.expert) {
        return { ok: false, reason: normalized.reason };
      }
      resolved.push({
        assigneeId: "",
        assigneeName: normalized.expert.name,
        assigneeExternal: true,
        ...(normalized.expert.qualification
          ? { assigneeQualification: normalized.expert.qualification }
          : {}),
        ...(normalized.expert.affiliation
          ? { assigneeAffiliation: normalized.expert.affiliation }
          : {}),
      });
    }
  }
  const names = resolved.map((entry) => entry.assigneeName.trim());
  const ids = resolved.map((entry) => entry.assigneeId.trim()).filter(Boolean);
  if (
    new Set(names).size !== names.length ||
    new Set(ids).size !== ids.length
  ) {
    return { ok: false, reason: `請選定 ${expected} 位不同的專家（送審人自選），再送出。` };
  }
  const defaults = baseDefaults.map((entry, index) => {
    const expertOrder = expertIndexes.indexOf(index);
    if (expertOrder < 0) return entry;
    return resolved[expertOrder]!;
  });
  return { ok: true, reason: "", defaults };
}

/**
 * 提案時代填的院外專家審查結果（v1.89.63，Q3）：
 * 與專家關同順序對齊（一筆對一位專家）；只有 assigneeExternal 的專家關採計，
 * 系統內專家關忽略此筆（仍走專家審查派送）。
 * - approved 為 true：該關建案即記為核准（decidedBy＝申請人姓名、
 *   decidedAt＝建案當下，note 記代填意見；與 decideCaseStep 的 decidedBy
 *   語意一致——皆為姓名）。
 * - approved 為 false：建案擋下（院外專家意見為需修改，請申請人先修正內容再提，
 *   不建一個開局即卡住的案子）。
 * - 未傳該位結果：該關維持待審核（舊行為，之後由 wizard 代寫）。
 */
export interface ExpertProxyResult {
  approved: boolean;
  note?: string;
}

export function applyExpertProxyDecisions(
  item: ReviewCase,
  proxyResults: ExpertProxyResult[],
  actor: { id: string; name: string },
): { ok: boolean; reason: string; reviewCase?: ReviewCase } {
  const expertIndexes = item.approvalSteps
    .map((step, index) => ({ step, index }))
    .filter(({ step }) => step.role === "專家")
    .map(({ index }) => index);
  const externalNames: string[] = [];
  for (let order = 0; order < expertIndexes.length; order++) {
    const index = expertIndexes[order]!;
    const step = item.approvalSteps[index]!;
    if (!step.assigneeExternal) continue;
    const result = proxyResults[order];
    if (!result) {
      return {
        ok: false,
        reason: `院外專家「${step.assigneeName || "未具名"}」的審查結果未填（提案時由申請人代填）。`,
      };
    }
    if (!result.approved) {
      return {
        ok: false,
        reason: `院外專家「${step.assigneeName || "未具名"}」意見為需修改，請先修正內容再提出。`,
      };
    }
    externalNames.push(step.assigneeName || "未具名");
  }
  if (externalNames.length === 0) return { ok: true, reason: "", reviewCase: item };
  const now = new Date().toISOString();
  const steps = item.approvalSteps.map((step, index) => {
    const order = expertIndexes.indexOf(index);
    if (order < 0 || !step.assigneeExternal) return step;
    const result = proxyResults[order]!;
    return {
      ...step,
      decision: "核准" as const,
      note: result.note?.trim() || "院外專家審查通過（申請人代填）",
      decidedBy: actor.name,
      decidedAt: now,
    };
  });
  const bothExternal = externalNames.length === expertIndexes.length;
  return {
    ok: true,
    reason: "",
    reviewCase: {
      ...item,
      approvalSteps: steps,
      updatedAt: now,
      history: [
        ...item.history,
        historyEntry(
          actor,
          "院外專家審查通過（申請人代填）",
          `${externalNames.join("、")}${bothExternal ? "；兩位專家皆為院外，跳過專家派送關、直接送督導審查" : "；系統內專家仍走專家審查派送"}`,
        ),
      ],
    },
  };
}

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
  /** Q2 A：v4 已刪，舊呼叫端相容保留（新案一律存 ""）。 */
  impactScope: string;
  alternativeDoc: string;
  revisionOfVersion: string;
  revisionDiff: string[];
  docStatusBefore: string;
  templateSteps: DocumentApprovalTemplateStep[];
  /** 建案時快照的審核表欄位設定（未傳＝全部顯示）；流程 key 未傳時由呼叫端補。 */
  reviewFormFields?: ReviewFormFieldSettings;
  /** 建案時快照的確認項目文字（v1.89.56：設定值或 Word 預設；未傳＝空陣列，舊案相容）。 */
  checkItems?: ReviewFormCheckItem[];
  /**
   * 提案時已填好的審核表狀態（v1.89.63，Q1 A：制定／修訂在提案 Modal 當場填
   * 完確認事項＋列級簽名欄＋民眾簽名，建案即寫入；未傳＝空／null，舊行為不變。
   * 廢止／審閱不傳——廢止無確認事項（Q4 B）、審閱維持 wizard 填寫（Q5 B）。
   * 寫入前以 normalize* 正規化（去重、非圖片簽名圖捨棄、無簽名人姓名的
   * 民眾簽名捨棄）；進度與送組長閘門仍由 wizard 函式依案內值重算。 */
  formChecklist?: ReviewFormChecklistItemState[];
  formSignatures?: ReviewFormSignatureState[];
  publicSignature?: ReviewCasePublicSignature | null;
  flowKey?: string;
  /** 流程版本（未傳＝"v3"；v4 新案由提出頁明確傳 "v4"；舊案相容時傳 "v2"／"v1"）。 */
  flowVersion?: ReviewFlowVersion;
  /** v4 申請時選擇（見 ReviewCase 欄位說明；未傳＝預設值）。 */
  needsLinkedIndicatorRevision?: boolean;
  linkedIndicatorIds?: string[];
  /** 對應指標負責人提醒紀錄（v1.89.61，Q6 B；建案時一律空陣列，送出後寫入成功才補，見 documents.createLinkedIndicatorReminders）。 */
  linkedIndicatorReminders?: LinkedIndicatorReminder[];
  indicatorSubCategoryChoice?: string;
  eduMediaKind?: string;
  /**
   * 各關預設承接人（與 templateSteps 同順序對齊，見 orgStructure
   * resolveStepAssigneeDefaults；模板預設值優先，見 documents.buildApprovalSteps）。
   * 未傳時只帶模板預設值。寫入關卡後一併收進 stepAssigneeIds（規則層放行依據）。
   */
  stepAssigneeDefaults?: Array<StepAssigneeDefault>;
  actor: { id: string; name: string };
}): ReviewCase {
  const now = new Date().toISOString();
  const flowVersion: ReviewFlowVersion = args.flowVersion ?? "v3";
  // v1.89.63，Q2 B：制定不再裁切為 1 位專家（維持 2 位）；廢止的裁切在下方
  // 廢止分支做，須以 args.templateSteps 原序號對齊預設承接人。
  let templateSteps = args.templateSteps;
  let stepAssigneeDefaults = args.stepAssigneeDefaults;
  // v1.89.70：審閱走 5 關短流程只適用 v4；v2／v3 審閱維持舊行為（不裁切）。
  if (args.kind === "廢止" || (args.kind === "審閱" && flowVersion === "v4")) {
    if (flowVersion === "v4") {
      // 廢止／審閱案 v4 只有行政段、且不含派工關與組員關（v1.89.70：
      // 廢止／審閱 5 關：組長審核→執行幹事→副召集人→召集人→公告）。
      // 依段別＋工作過濾，預設承接人依原序號同步過濾。
      const kept: number[] = [];
      templateSteps = args.templateSteps.filter((step, index) => {
        const keep =
          step.phase === "行政審查" &&
          effectiveStepWork(step) !== "派工" &&
          !isMemberStepRole(step.role);
        if (keep) kept.push(index);
        return keep;
      });
      if (stepAssigneeDefaults) {
        stepAssigneeDefaults = kept.map((index) => stepAssigneeDefaults?.[index] ?? { assigneeId: "", assigneeName: "" });
      }
    } else if (flowVersion === "v3") {
      // 廢止案 v3 只有組長→召集人→副主任→公告：依角色過濾，預設承接人依原序號同步過濾。
      const kept: number[] = [];
      const keepRoles = new Set(["組長", "品管組召集人", "副主任", "公告"]);
      templateSteps = args.templateSteps.filter((step, index) => {
        const keep = keepRoles.has(step.role);
        if (keep) kept.push(index);
        return keep;
      });
      if (stepAssigneeDefaults) {
        stepAssigneeDefaults = kept.map((index) => stepAssigneeDefaults?.[index] ?? { assigneeId: "", assigneeName: "" });
      }
    } else if (flowVersion === "v2") {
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
  }
  const approvalSteps = buildApprovalSteps(templateSteps, stepAssigneeDefaults, flowVersion);
  return {
    id: newReviewCaseId(),
    kind: args.kind,
    status: flowVersion === "v1" ? "待指派" : "待完成內容",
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
    // Q2 A：v4 新案影響範圍一律 ""（舊版新案沿用傳入值供相容）。
    impactScope: flowVersion === "v4" ? "" : args.impactScope,
    needsLinkedIndicatorRevision: args.needsLinkedIndicatorRevision ?? false,
    linkedIndicatorIds: [...(args.linkedIndicatorIds ?? [])],
    linkedIndicatorReminders: [...(args.linkedIndicatorReminders ?? [])],
    indicatorSubCategoryChoice: (args.indicatorSubCategoryChoice ?? "").trim(),
    eduMediaKind: (args.eduMediaKind ?? "").trim(),
    alternativeDoc: args.alternativeDoc,
    revisionOfVersion: args.revisionOfVersion,
    revisionDiff: [...args.revisionDiff],
    approvalSteps,
    flowKey: args.flowKey ?? "",
    reviewFormFields: args.reviewFormFields ? normalizeReviewFormFields(args.reviewFormFields) : defaultReviewFormFields(),
    checkItems: normalizeReviewCheckItems(args.checkItems ?? []),
    assignedReviewerId: "",
    assignedReviewerName: "",
    assignedBy: "",
    assignedAt: "",
    docStatusBefore: args.docStatusBefore,
    lastReturnReason: "",
    returnCount: 0,
    formChecklist: normalizeFormChecklist(args.formChecklist ?? []),
    formSignatures: normalizeFormSignatures(args.formSignatures ?? []),
    publicSignature: normalizePublicSignature(args.publicSignature ?? null),
    attachments: [],
    replyPending: null,
    replyRounds: [],
    replyCount: 0,
    announceStatus: "待公告",
    announcedAt: "",
    announcedBy: "",
    announcedByName: "",
    announceChannels: [],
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
    /** 建案時快照的確認項目文字（v1.89.56；未傳＝空陣列，舊案相容）。 */
    checkItems?: ReviewFormCheckItem[];
    /** 提案時已填好的審核表狀態（v1.89.63，Q1 A：制定／修訂當場填完才傳；
     * v1.89.67，Q6 B：廢止亦當場填完才傳；審閱不傳）。 */
    formChecklist?: ReviewFormChecklistItemState[];
    formSignatures?: ReviewFormSignatureState[];
    publicSignature?: ReviewCasePublicSignature | null;
    /** 提案時代填的院外專家審查結果（v1.89.63，Q3：與專家關同順序對齊；未傳＝舊行為，wizard 代寫）。 */
    expertProxyResults?: ExpertProxyResult[];
    stepAssigneeDefaults?: Array<StepAssigneeDefault>;
    /** 流程版本（未傳＝"v3"；v4 新案由提出頁明確傳 "v4"）。 */
    flowVersion?: ReviewFlowVersion;
    /** 解析後的負責組別（見上方說明）；未傳＝文件本身綁定。 */
    responsibleGroup?: { reviewGroupId: string; reviewWorkGroupId: string };
    /** v4 申請時選擇（見 ReviewCase 欄位說明）。 */
    needsLinkedIndicatorRevision?: boolean;
    linkedIndicatorIds?: string[];
    /** 對應指標負責人提醒紀錄（v1.89.61，Q6 B；建案時一律空陣列，送出後寫入成功才補）。 */
    linkedIndicatorReminders?: LinkedIndicatorReminder[];
    indicatorSubCategoryChoice?: string;
    eduMediaKind?: string;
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
  // Q3 A（v4）：修訂內容與理由整欄改選填，不再必填；v3（含）以前維持必填。
  if (kind === "修訂" && (options?.flowVersion ?? "v3") !== "v4" && !input.revisionContent.trim()) {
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
  const flowVersion: ReviewFlowVersion = options?.flowVersion ?? "v3";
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
    checkItems: options?.checkItems,
    formChecklist: options?.formChecklist,
    formSignatures: options?.formSignatures,
    publicSignature: options?.publicSignature,
    flowKey: templateKeyFor(item.category, item.subCategory),
    flowVersion,
    stepAssigneeDefaults: options?.stepAssigneeDefaults,
    needsLinkedIndicatorRevision: options?.needsLinkedIndicatorRevision,
    linkedIndicatorIds: options?.linkedIndicatorIds,
    linkedIndicatorReminders: options?.linkedIndicatorReminders,
    indicatorSubCategoryChoice: options?.indicatorSubCategoryChoice,
    eduMediaKind: options?.eduMediaKind,
    actor,
  });
  // v1.89.63，Q3：院外專家審查結果已在提案時代填者，建案即記為核准
  // （兩位皆院外時兩關皆核准，現行待審關直接落在督導；有一位系統內時
  // 該關仍待審核，先走專家審查再到督導）。
  let finalCase = reviewCase;
  if (options?.expertProxyResults) {
    const proxied = applyExpertProxyDecisions(reviewCase, options.expertProxyResults, actor);
    if (!proxied.ok || !proxied.reviewCase) return { ok: false, reason: proxied.reason };
    finalCase = proxied.reviewCase;
  }
  const nextDoc: GuidelineDoc = {
    ...base,
    status: "送審中",
    ...(kind === "修訂" ? { revisionSummary: input.revisionContent.trim() } : {}),
    history: [
      ...base.history,
      historyEntry(actor, `提出${kind}審查表`, `審查表案已建立（流程 ${flowVersion}，${flowVersion === "v1" ? "待指派" : "待完成審查表內容"}），須走核准才生效`),
    ],
  };
  return { ok: true, reason: "", reviewCase: finalCase, doc: nextDoc };
}

/**
 * 派工關執行（v1.89.70，純函式）：目前待審關為派工關（工作＝派工）時，
 * 負責人（組長）從該類負責工作小組的全部成員中選一人指派，儲存後完成派工、
 * 直接進下一關。下一關組員審核關的負責人鎖定派工指定的那一人，不能再換。
 * - 指派者須為該小組組長（或管理員）、被指派者須為該小組組員、一次一位、
 *   同一案一人一角（沿用 assignReviewerToMember）。
 * - 派工關本身記為核准（note 記「派工給某人」），下一關組員關寫入具名指派。
 */
export function dispatchCaseStep(
  item: ReviewCase,
  leader: { id: string; name: string; isAdmin?: boolean },
  member: { id: string; name: string },
  users: OrgUserInput[],
): { ok: boolean; reason: string; reviewCase?: ReviewCase } {
  if (item.status !== "審核中") {
    return { ok: false, reason: `派工須在審核中進行（目前狀態：${item.status}）。` };
  }
  const index = currentCaseStepIndex(item);
  const step = item.approvalSteps[index];
  if (!step || !isDispatchStep(step)) {
    return { ok: false, reason: "目前尚未輪到派工關，不可派工。" };
  }
  if (!leader.isAdmin && !item.leaderIds.includes(leader.id)) {
    return { ok: false, reason: "只有負責小組的組長可以派工。" };
  }
  const check = assignReviewerToMember(leader.id, member.id, item.reviewWorkGroupId, users);
  if (!check.ok) return check;
  const memberIndex = item.approvalSteps.findIndex(
    (row, idx) => idx > index && isMemberStepRole(row.role),
  );
  if (memberIndex < 0) {
    return { ok: false, reason: "此案派工關之後無組員審核關，無法指派。" };
  }
  const now = new Date().toISOString();
  const steps = item.approvalSteps.map((row, idx) => {
    if (idx === index) {
      return {
        ...row,
        decision: "核准" as const,
        note: `派工給 ${member.name.trim()}`,
        decidedBy: leader.name,
        decidedAt: now,
      };
    }
    if (idx === memberIndex) {
      return { ...row, assigneeId: member.id.trim(), assigneeName: member.name.trim() };
    }
    return row;
  });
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
      historyEntry(leader, `組長派工指派組員 ${member.name.trim()}`, "派工完成，組員審核關開放（負責人鎖定為被指派者）"),
    ],
  };
  return { ok: true, reason: "", reviewCase: next };
}

/**
 * 組長指派審查員（純函式，Q10 A）：
 * - v1：只在待指派時可指派；v2：只在待組長分派時可指派（提出人須先完成
 *   審查表內容並送組長）；v2 廢止案不需分派組員（組長收到後直接送行政審查）。
 * - v3（Q2 A）：派工在專業審查全過後——只在「審核中」且目前待審為組員審核關
 *   時可指派（待派工）；v3 廢止案跳過組員審核、不走此動作（走 startAbolishAdminReview
 *   組長收案）。指派後該件由該組員負責，除非組長換人（換人請再呼叫本函式覆寫指派）。
 * - v1.89.70：目前待審關為派工關時，改走派工關執行（dispatchCaseStep）——
 *   派工關記核准、下一關組員關鎖定被指派者；舊模板（目前待審為組員審核關）
 *   維持舊路徑。
 * - 指派者須為該小組組長、被指派者須為該小組組員、一次一位、同一案一人一角
 *   （沿用 assignReviewerToMember）。
 * - 指派完成：組員審核關寫入具名指派；v1／v2 狀態改審核中（v3 本已在審核中，維持）。
 */
export function assignCaseReviewer(
  item: ReviewCase,
  leader: { id: string; name: string },
  member: { id: string; name: string },
  users: OrgUserInput[],
): { ok: boolean; reason: string; reviewCase?: ReviewCase } {
  const flowVersion: ReviewFlowVersion = item.flowVersion ?? "v1";
  if (flowVersion === "v3" || flowVersion === "v4") {
    if (item.kind === "廢止") {
      return { ok: false, reason: "廢止案跳過組員審核、不需分派組員：請組長收案並送行政審查。" };
    }
    if (item.status !== "審核中") {
      return { ok: false, reason: `${flowVersion} 派工須在專業審查通過後（案件審核中、目前待審為組員審核關時）才可指派組員。` };
    }
    const currentIndex = currentCaseStepIndex(item);
    const currentStep = item.approvalSteps[currentIndex];
    // v1.89.70：目前待審關為派工關時，走派工關執行（派工關記核准、下一關鎖定被指派者）。
    if (currentStep && isDispatchStep(currentStep)) {
      return dispatchCaseStep(item, leader, member, users);
    }
    if (!currentStep || !isMemberStepRole(currentStep.role)) {
      return { ok: false, reason: "目前尚未輪到組員審核（須等專家審查與督導全部通過），不可派工。" };
    }
    // 已指派時允許組長換人（Q2 A：除非組長換人）；覆寫具名指派，不重設其他關卡。
  } else if (flowVersion === "v2") {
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
  const reviewerRole = flowVersion === "v3" || flowVersion === "v4" ? "組員審核" : "審查員";
  const reviewerIndex = item.approvalSteps.findIndex((step) => step.role === reviewerRole);
  if (reviewerIndex < 0) return { ok: false, reason: `此案模板無${reviewerRole}關卡，無法指派。` };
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
      historyEntry(
        leader,
        flowVersion === "v3" || flowVersion === "v4"
          ? `組長派工指派組員 ${member.name.trim()}`
          : `組長指派審查員 ${member.name.trim()}`,
        flowVersion === "v3" || flowVersion === "v4" ? "派工完成，組員審核關開放" : "指派完成，案件進入審核中",
      ),
    ],
  };
  return { ok: true, reason: "", reviewCase: next };
}

/**
 * 廢止案直送行政審查（純函式，v2／v3 廢止案專用，Q3）：
 * 廢止案不需分派組員——組長在「待組長分派」收到案件後，以此動作直接送行政審查，
 * 狀態改「審核中」：v2 第一關為執行幹事、v3 第一關為組長審核。
 * 廢止案仍需派工（組長收案即為派工，Q3 B 修正：v2 時期稱「不需分派組員」，
 * v3 明確為組長收案派工）。assignCaseReviewer 對廢止案不適用。
 * 只限提出案的負責小組組長（leaderIds 任一）或管理員。
 */
export function startAbolishAdminReview(
  item: ReviewCase,
  leader: { id: string; name: string; isAdmin?: boolean },
): { ok: boolean; reason: string; reviewCase?: ReviewCase } {
  const flowVersion: ReviewFlowVersion = item.flowVersion ?? "v1";
  if ((flowVersion !== "v2" && flowVersion !== "v3" && flowVersion !== "v4") || item.kind !== "廢止") {
    return { ok: false, reason: "此動作只適用於新流程（v2／v3／v4）的廢止案。" };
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
 * 送組長（純函式，v2／v3 專用，Q1）：
 * - v2：狀態「待完成內容」→「待組長分派」，收案對象為案內 leaderIds（負責小組組長）。
 * - v3：狀態「待完成內容」→「審核中」，直接開始專家審查（九關第 2 關）；
 *   廢止案 v3 例外，改「待組長分派」等組長收案（走 startAbolishAdminReview）。
 *   v3 非廢止案送出前須先選定 2 位專家（Q1 A，專家由送審人自選；專家關具名
 *   未齊全時擋下——否則第一關無人可審；督導關承接人由 D10 在專家核准時再檢查）。
 * - 只限 v1 以外的 v2／v3 案件；v1 案件建案即為待指派，不走此動作。
 * - 只限提出人本人或管理員送出。
 * - readiness 有傳時以它為準（UI 路先以 reviewFormWizard.isReviewFormReadyForLeader
 *   算出完整判定：適用關 100% 才算完成；非衛教類民眾簽名不適用不計入；
 *   廢止案只要廢止理由有填即算完成）；未傳時只做案內最小檢查
 *   （廢止看廢止理由；其餘看申請必填欄＋確認事項逐項皆已勾選或標不適用＋
 *   民眾簽名全部完成（v1.89.75：列級簽名欄須姓名＋手寫圖齊全、案級民眾簽名
 *   須兩項了解＋姓名＋簽屬日齊全，不適用者除外）；
 *   無模板對照時，未列入 formChecklist 的確認項目檢查不到——完整判定請走
 *   isReviewFormReadyForLeader）。
 */
export function submitCaseToLeader(
  item: ReviewCase,
  actor: { id: string; name: string; isAdmin?: boolean },
  readiness?: { ready: boolean; reasons: string[] },
): { ok: boolean; reason: string; reviewCase?: ReviewCase } {
  const flowVersion: ReviewFlowVersion = item.flowVersion ?? "v1";
  if (flowVersion === "v1") {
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
  if (flowVersion === "v3" && item.kind !== "廢止") {
    const expertSteps = item.approvalSteps.filter((step) => step.role === "專家");
    // v1.89.48：具名＝有職編，或院外專家具名（assigneeExternal＋姓名，無職編）；
    // 兩者皆無才算未選定（舊案未具名專家關仍擋下）。
    const unassigned = expertSteps.filter(
      (step) => !step.assigneeId?.trim() && !(step.assigneeExternal && step.assigneeName?.trim()),
    );
    if (expertSteps.length < 2) {
      return { ok: false, reason: "v3 流程至少須有 2 位專家（請檢查子類流程設定是否保留兩關專家）。" };
    }
    if (unassigned.length > 0) {
      return { ok: false, reason: "請先選定 2 位專家（送審人自選），再送出開始專家審查。" };
    }
  }
  // v1.89.70：審閱走 5 關短流程、不走專家，不套用專家／督導／夾帶檔案檢查。
  if (flowVersion === "v4" && item.kind !== "廢止" && item.kind !== "審閱") {
    // Q4：提出時就要完成到 2 位專家審查的資料輸入，夾帶檔案後才能送出。
    // v1.89.63，Q2 B：制定／修訂／審閱皆 2 位專家；督導須已由系統自動配對
    // （Q11 A，建案時 resolveStepAssigneeDefaults 以申請人同單位配對；
    // 配對不到任何督導時在此擋下，請管理員補督導或手動指定）。
    const expertSteps = item.approvalSteps.filter((step) => step.role === "專家");
    const expectedExperts = 2;
    if (expertSteps.length < expectedExperts) {
      return { ok: false, reason: `v4 流程至少須有 ${expectedExperts} 位專家（請檢查流程公版／類別設定是否保留專家關）。` };
    }
    const unassigned = expertSteps.filter(
      (step) => !step.assigneeId?.trim() && !(step.assigneeExternal && step.assigneeName?.trim()),
    );
    if (unassigned.length > 0) {
      return { ok: false, reason: `請先選定 ${expectedExperts} 位專家（送審人自選），再送出開始專家審查。` };
    }
    const supervisorStep = item.approvalSteps.find((step) => step.role === "督導");
    if (supervisorStep && !supervisorStep.assigneeId?.trim() && !supervisorStep.assigneeName?.trim()) {
      return { ok: false, reason: "督導尚未自動配對（申請人所屬單位、同品管組、全院皆無督導），請管理員補督導或手動指定督導後再送出。" };
    }
    if (item.attachments.length === 0) {
      return { ok: false, reason: "請先夾帶送審檔案（至少 1 個檔案），再送出開始專家審查。" };
    }
  }
  const now = new Date().toISOString();
  const isV3Abolish = flowVersion === "v3" && item.kind === "廢止";
  const isV4Abolish = flowVersion === "v4" && item.kind === "廢止";
  const next: ReviewCase = {
    ...item,
    status: isV3Abolish || isV4Abolish ? "待組長分派" : flowVersion === "v3" || flowVersion === "v4" ? "審核中" : "待組長分派",
    updatedAt: now,
    history: [
      ...item.history,
      historyEntry(
        actor,
        isV3Abolish || isV4Abolish
          ? "送組長（待組長分派）"
          : flowVersion === "v3" || flowVersion === "v4"
            ? "送出，開始專家審查"
            : "送組長（待組長分派）",
        isV3Abolish || isV4Abolish
          ? "廢止案審查表內容已完成，請組長收案並送行政審查"
          : flowVersion === "v3" || flowVersion === "v4"
            ? "審查表內容已完成，專家審查開始"
            : "審查表內容已完成，請組長分派組員審核",
      ),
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
  // Q2 A／Q3 A（v4）：影響範圍已刪、修訂內容改選填，不再檢查。
  // v3（含）以前的案件維持舊檢查（建案時已必填，舊案皆有值，不影響實務）。
  if ((item.flowVersion ?? "v1") !== "v4") {
    if (!item.impactScope.trim()) reasons.push("影響範圍未填");
    if (item.kind === "修訂" && !item.revisionContent.trim()) reasons.push("請填寫修訂內容與理由");
  }
  const unresolved = item.formChecklist.filter((row) => !row.checked && !row.notApplicable);
  if (unresolved.length > 0) reasons.push(`確認事項尚有 ${unresolved.length} 項未勾選或標不適用`);
  // v1.89.75（第 1 點）：最小檢查以往只看確認事項勾選，未看民眾簽名——
  // 沒傳 readiness 時，簽名欄全空也能送組長。改為與 proposalChecklistProgress
  // 同一口徑：非不適用狀態的列級簽名欄須姓名＋手寫圖齊全；衛教教材的案級
  // 民眾簽名（public-validity 未標不適用時）須兩項了解＋姓名＋簽屬日齊全。
  // （UI 三路皆傳 readiness，本分支實務上走不到；此處為模型層最後防線。）
  const sigById = new Map(item.formSignatures.map((sig) => [sig.fieldId, sig]));
  for (const field of item.checkItems) {
    for (const sigField of field.signatureFields ?? []) {
      if (isRowSignatureNotApplicable(item.checkItems, item.formChecklist, field.id)) continue;
      if (!isReviewFormSignatureDone(sigById.get(sigField.id))) {
        reasons.push(`「${sigField.title}」民眾簽名尚未完成（須姓名＋手寫圖齊全）`);
      }
    }
  }
  const hasPublicItem = item.checkItems.some((entry) => entry.id === "public-validity");
  const publicRowNA =
    item.formChecklist.find((row) => row.id === "public-validity")?.notApplicable === true;
  if (hasPublicItem && !publicRowNA) {
    const pub = item.publicSignature;
    const pubDone =
      pub !== null &&
      pub !== undefined &&
      pub.contentUnderstood === true &&
      pub.wordingUnderstood === true &&
      pub.signerName.trim() !== "" &&
      pub.signedAt.trim() !== "";
    if (!pubDone) reasons.push("民眾簽名尚未完成（須內容／字義了解＋姓名＋簽屬日齊全）");
  }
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

/** 目前是否在等組長派工（v3，九關第 3 關）：審核中、目前待審為組員審核／
 * 審查員關且尚未具名指派。審核作業「待派工」子頁即以此條件篩選（包 C）。 */
export function isCaseAwaitingAssignment(item: ReviewCase): boolean {
  if (item.status !== "審核中") return false;
  const index = currentCaseStepIndex(item);
  const step = item.approvalSteps[index];
  if (!step) return false;
  // v1.89.70：目前待審為派工關時亦為待派工（組長尚未選人派工）。
  if (isDispatchStep(step)) return true;
  return (isMemberStepRole(step.role) || step.role === "審查員") && !step.assigneeId?.trim();
}

/** 某人是否為目前待回覆的指定回覆者（v3）：
 * 申請人→提出人本人；組員→被指派的組員；組長→負責小組組長任一位。 */
export function isReplyTarget(item: ReviewCase, actorId: string): boolean {
  const pending = item.replyPending;
  if (!pending) return false;
  if (pending.targetKind === "申請人") return actorId === item.submittedBy;
  if (pending.targetKind === "組員") return actorId === item.assignedReviewerId;
  return item.leaderIds.includes(actorId);
}

/**
 * 要求修改（v3 回覆循環，Q8／Q9 B；純函式）：
 * 不可復用 decideCaseStep 的「退回」整鏈重置——本動作不改任何關卡決定、
 * 不改狀態為退回、不計 returnCount：只把狀態改「待回覆」，記一輪 replyPending，
 * 等被指定者回覆後由 submitCaseReply 回到回覆關重審。
 * - 只限審核中、目前待審關的決定者發起（canDecideCaseStep 閘門）。
 * - 回覆對象依關卡限定（見 REPLY_TARGETS_BY_ROLE）：組員審核→申請人；
 *   組長→申請人／組員；召集人→申請人／組員／組長；專家「需修改」亦走此循環。
 * - 回到哪一關（v1.89.70）：一律回到要求的那一關、同一負責人重審
 *   （專家1退回回專家1，組長／召集人／執行幹事要求時亦回到自己的關，不再回到組員審核關）。
 * - 原因必填；已有待回覆事項時不可再要求（須等回覆完成）。
 */
export function requestCaseRevision(
  item: ReviewCase,
  index: number,
  actor: ApprovalActor,
  targetKind: ReviewCaseReplyTargetKind,
  reason: string,
  scope?: ApprovalScope,
): { ok: boolean; reason: string; reviewCase?: ReviewCase } {
  if (item.status !== "審核中") {
    return { ok: false, reason: `只有審核中的案件可以要求修改（目前狀態：${item.status}）。` };
  }
  if (item.replyPending) {
    return { ok: false, reason: "已有待回覆事項，請等被指定者回覆完成後再要求修改。" };
  }
  if (index !== currentCaseStepIndex(item)) {
    return { ok: false, reason: "只能由目前待審的關卡要求修改。" };
  }
  const gate = canDecideCaseStep(item, index, actor, scope);
  if (!gate.ok) return gate;
  const step = item.approvalSteps[index];
  const allowedTargets = REPLY_TARGETS_BY_ROLE[step.role];
  if (!allowedTargets) {
    return { ok: false, reason: `「${step.role}」關不可要求修改。` };
  }
  if (!allowedTargets.includes(targetKind)) {
    return { ok: false, reason: `「${step.role}」關只能指定回覆${allowedTargets.join("／")}，不可指定回覆${targetKind}。` };
  }
  if (!reason.trim()) {
    return { ok: false, reason: "要求修改時必須填寫原因。" };
  }
  let targetId = "";
  let targetName = "";
  if (targetKind === "申請人") {
    targetId = item.submittedBy;
    targetName = item.submittedByName;
  } else if (targetKind === "組員") {
    targetId = item.assignedReviewerId;
    targetName = item.assignedReviewerName;
  } else {
    targetId = item.leaderIds[0] ?? "";
    targetName = item.leaderNames[0] ?? "";
  }
  if (!targetId.trim()) {
    return { ok: false, reason: `無法指定回覆${targetKind}（該角色目前無人）。` };
  }
  // v1.89.70：退回補充後一律回到同一關、同一負責人重審。
  const returnStepIndex = index;
  const returnStep = item.approvalSteps[returnStepIndex];
  const now = new Date().toISOString();
  const reply: ReviewCaseReply = {
    round: item.replyCount + 1,
    fromStepIndex: index,
    fromStepRole: step.role,
    targetKind,
    targetId: targetId.trim(),
    targetName: targetName.trim(),
    reason: reason.trim(),
    requestedBy: actor.id,
    requestedByName: actor.name,
    requestedAt: now,
    returnStepIndex,
    returnStepRole: returnStep?.role ?? step.role,
  };
  const next: ReviewCase = {
    ...item,
    status: "待回覆",
    replyPending: reply,
    updatedAt: now,
    history: [
      ...item.history,
      historyEntry(actor, `第 ${index + 1} 關（${step.role}）要求修改，請${targetKind} ${targetName.trim()} 回覆`, reason.trim()),
    ],
  };
  return { ok: true, reason: "", reviewCase: next };
}

/**
 * 提交回覆（v3 回覆循環，Q9 B；純函式）：
 * 只限待回覆的指定回覆者本人（或管理員代辦）；回覆說明、附件皆為選填
 * （v1.89.47 新需求 3：申請人回覆時回覆說明不一定要有）。
 * 回覆後狀態回「審核中」，該輪移入 replyRounds（replyCount＋1），
 * 並把回覆關到要求關之間的已核准關卡重置為「待審核」（回到組員審核關重審；
 * 要求關本身維持待審核，不動；已核准的專家／督導關不受影響——
 * 回覆關在它們之後時不重置，見 returnStepIndex 計算）。
 * 循環為組員審核→申請人回覆→原組員審核→（通過→組長／不通過→申請人），
 * 直到組員通過（組員再次要求修改時再走 requestCaseRevision）。
 */
export function submitCaseReply(
  item: ReviewCase,
  actor: { id: string; name: string; isAdmin?: boolean },
  note: string,
): { ok: boolean; reason: string; reviewCase?: ReviewCase } {
  const pending = item.replyPending;
  if (item.status !== "待回覆" || !pending) {
    return { ok: false, reason: "目前沒有待回覆事項。" };
  }
  if (!actor.isAdmin && !isReplyTarget(item, actor.id)) {
    return { ok: false, reason: "只有被指定的回覆者可以提交回覆。" };
  }
  const now = new Date().toISOString();
  const completed: ReviewCaseReply = {
    ...pending,
    repliedAt: now,
    repliedBy: actor.id,
    repliedByName: actor.name,
    replyNote: note.trim(),
  };
  const steps = item.approvalSteps.map((step, idx) => {
    if (idx < pending.returnStepIndex || idx >= pending.fromStepIndex) return step;
    if (step.decision !== "核准") return step;
    const { note: _note, decidedBy: _by, decidedAt: _at, ...rest } = step;
    return { ...rest, decision: "待審核" as const };
  });
  const next: ReviewCase = {
    ...item,
    status: "審核中",
    approvalSteps: steps,
    replyPending: null,
    replyRounds: [...item.replyRounds, completed],
    replyCount: item.replyCount + 1,
    updatedAt: now,
    history: [
      ...item.history,
      historyEntry(
        actor,
        `${pending.targetKind} ${pending.targetName} 回覆（第 ${pending.round} 輪），回到「${pending.returnStepRole}」關重審`,
        note.trim(),
      ),
    ],
  };
  return { ok: true, reason: "", reviewCase: next };
}

/**
 * 加入附件（v3 欄位契約；純函式，只定欄位、不做上傳邏輯——上傳＋UI 由包 C 做）。
 * 提出修訂時夾帶送審檔案；組員審核、申請人回覆、組長上呈、召集人上呈皆可夾帶。
 * - 僅進行中案件可加（待指派／待完成內容／待組長分派／審核中／待回覆）；
 *   已結案（核准生效／退回）不可再加。
 * - fileName／fileUrl／action 必填；stepIndex 為 -1（提出階段）或有效關卡序號，
 *   未傳時預設 -1；stepRole 未傳時以 stepIndex 對應關卡角色補齊。
 */
export function addCaseAttachment(
  item: ReviewCase,
  input: {
    fileName: string;
    fileUrl: string;
    driveFileId?: string;
    stepIndex?: number;
    stepRole?: string;
    action: string;
    size?: number;
    mimeType?: string;
  },
  actor: { id: string; name: string },
): { ok: boolean; reason: string; reviewCase?: ReviewCase } {
  if (
    !(REVIEW_CASE_EDITABLE_STATUSES as readonly string[]).includes(item.status) &&
    item.status !== "待回覆"
  ) {
    return { ok: false, reason: "案件已結案，不可再加入附件。" };
  }
  if (!input.fileName.trim() || !input.fileUrl.trim()) {
    return { ok: false, reason: "請提供附件檔名與連結。" };
  }
  if (!input.action.trim()) {
    return { ok: false, reason: "請註明附件上傳動作（例：提出／組員審核／申請人回覆）。" };
  }
  const stepIndex = input.stepIndex ?? -1;
  if (stepIndex !== -1 && (stepIndex < 0 || stepIndex >= item.approvalSteps.length)) {
    return { ok: false, reason: "附件所屬關卡序號無效。" };
  }
  const now = new Date().toISOString();
  const attachment: ReviewCaseAttachment = {
    id: newReviewCaseAttachmentId(),
    fileName: input.fileName.trim(),
    fileUrl: input.fileUrl.trim(),
    ...(input.driveFileId?.trim() ? { driveFileId: input.driveFileId.trim() } : {}),
    uploadedBy: actor.id,
    uploadedByName: actor.name,
    uploadedAt: now,
    stepIndex,
    stepRole: input.stepRole?.trim() || (stepIndex >= 0 ? item.approvalSteps[stepIndex].role : ""),
    action: input.action.trim(),
    ...(typeof input.size === "number" ? { size: input.size } : {}),
    ...(input.mimeType?.trim() ? { mimeType: input.mimeType.trim() } : {}),
  };
  const next: ReviewCase = {
    ...item,
    attachments: [...item.attachments, attachment],
    updatedAt: now,
    history: [
      ...item.history,
      historyEntry(actor, `加入附件「${attachment.fileName}」（${attachment.action}）`, ""),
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
 * - 列級簽名欄（v1.89.60）：同樣 signedAt 以當日寫入；有圖者 signerName 必填，
 *   圖超限（REVIEW_SIGNATURE_IMAGE_MAX_BYTES）擋下；無圖的筆捨棄（清除＝不傳該筆）。
 * - 實際寫入由呼叫端沿用 saveReviewCase（merge）執行，本函式只算、不寫庫。
 */
export function updateReviewFormState(
  item: ReviewCase,
  patch: {
    formChecklist?: ReviewFormChecklistItemState[];
    formSignatures?: ReviewFormSignatureState[];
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
  if (patch.formSignatures !== undefined) {
    const seen = new Set<string>();
    const cleaned: ReviewFormSignatureState[] = [];
    for (const row of patch.formSignatures) {
      if (!row || typeof row.fieldId !== "string") continue;
      const fieldId = row.fieldId.trim();
      if (!fieldId || seen.has(fieldId)) continue;
      const imageDataUrl = (row.imageDataUrl ?? "").trim();
      // 無圖的筆捨棄（清除＝不傳該筆）；非圖片 data URL 視為無圖。
      if (!imageDataUrl.startsWith("data:image/") || signatureImageByteSize(imageDataUrl) === 0) {
        continue;
      }
      if (signatureImageByteSize(imageDataUrl) > REVIEW_SIGNATURE_IMAGE_MAX_BYTES) {
        return { ok: false, reason: "簽名圖過大，請清除後重新簽署（系統會自動降解析度再存）。" };
      }
      if (!row.signerName.trim()) {
        return { ok: false, reason: "已有簽名圖的簽名欄請填寫簽名人姓名。" };
      }
      seen.add(fieldId);
      cleaned.push({
        fieldId,
        signerName: row.signerName.trim(),
        signedAt: today,
        imageDataUrl,
      });
    }
    next = { ...next, formSignatures: cleaned };
    actions.push("更新審核表簽名欄");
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
    /** v3（含）以前保留：影響範圍（Q2 A 只在 v4 刪除，舊案仍可改）。 */
    impactScope?: string;
    alternativeDoc?: string;
    /** v4 申請時選擇（Q6／Q1 規格第 1 關）。 */
    needsLinkedIndicatorRevision?: boolean;
    linkedIndicatorIds?: string[];
    indicatorSubCategoryChoice?: string;
    eduMediaKind?: string;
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
    indicatorSubCategoryChoice: "指標類別選擇",
    eduMediaKind: "衛教媒體形式",
  } as const;
  type SubmissionKey = keyof typeof labels;
  const changed: string[] = [];
  let next: ReviewCase = { ...item, updatedAt: new Date().toISOString() };
  for (const key of Object.keys(labels) as SubmissionKey[]) {
    if (patch[key] === undefined) continue;
    // Q2 A：影響範圍只在 v4 刪除——v4 案件的 patch 內若仍帶舊值一律忽略
    // （不寫入、不報錯、不計變更）；v3（含）以前舊案仍可更新。
    if (key === "impactScope" && (item.flowVersion ?? "v1") === "v4") continue;
    const value = patch[key]?.trim() ?? "";
    // Q3 A（v4）：修訂內容改選填，不再擋空值；v3（含）以前維持舊檢查。
    if ((item.flowVersion ?? "v1") !== "v4" && item.kind === "修訂" && key === "revisionContent" && !value) {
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
  if (patch.needsLinkedIndicatorRevision !== undefined && patch.needsLinkedIndicatorRevision !== item.needsLinkedIndicatorRevision) {
    next = { ...next, needsLinkedIndicatorRevision: patch.needsLinkedIndicatorRevision };
    changed.push("是否修改對應護理指標");
  }
  if (patch.linkedIndicatorIds !== undefined) {
    const ids = [...new Set(patch.linkedIndicatorIds.map((id) => id.trim()).filter(Boolean))];
    if (JSON.stringify(ids) !== JSON.stringify(item.linkedIndicatorIds)) {
      next = { ...next, linkedIndicatorIds: ids };
      changed.push("對應護理指標");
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
    if (item.status === "待回覆") {
      const pending = item.replyPending;
      return {
        ok: false,
        reason: pending
          ? `案件待回覆：請等候${pending.targetKind} ${pending.targetName} 回覆完成後再審核。`
          : "案件待回覆：請等候回覆完成後再審核。",
      };
    }
    if ((flowVersion === "v3" || flowVersion === "v4") && item.status === "待組長分派") {
      return { ok: false, reason: "案件待組長收案：廢止案請組長收案並送行政審查。" };
    }
    if ((flowVersion === "v3" || flowVersion === "v4") && item.status === "待完成內容") {
      return { ok: false, reason: "案件尚未送出：請先完成審查表內容並送出，開始專家審查後才開放審核。" };
    }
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
 * type "create"＝制定案：初版列正式（文件）／列為啟用（指標，見
 * indicatorStatusAfterCaseEffect create 分支；MyReviewPage.applyEffect
 * 文件與指標兩路皆有 create 分支）。
 */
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
 * - v1.89.47（新需求 3／Q5 A）：審核意見通過與要求修改都要留——核准時
 *   亦須填寫審核意見（note 必填），未填擋下；公告關是召集人的公告動作
 *   （非審核意見，召集人意見已留於召集人關），不要求意見。
 *   簽名模式下簽名人與經手人不同時，history 註記「代寫」
 *   （院外專家無職編，由幹事／管理員代寫，見 Q2 A）。
 * - 送關檢查（2026-12-06，D10 預設值 (a) 硬擋）：核准時檢查下一關是否已有
 *   確定的承接人（具名指派，或依現行資格邏輯至少有一位候選人，
 *   見 orgStructure.stepHasCandidate；D11 舊案亦以此為準，不回填預設承接人）；
 *   未確定時擋下核准、不寫入、不改狀態。最後一關不檢查下一關；
 *   退回不檢查（退回是整案退回，不需要下一關有人）。
 *   v3 例外：下一關為組員審核／審查員關時不檢查——組員由組長於專業審查通過後
 *   派工（九關第 3 關），核准督導時組員尚未指派是正常狀態，不可擋下。
 *   v3 D10 覆蓋兩位專家關：第一位專家核准時檢查第二位專家是否已具名
 *   （stepHasCandidate「專家」無具名即 false），未具名時擋下。
 *   users 未傳或為空時不檢查（呼叫端未載入人員名單時不擋，避免舊呼叫端卡死）。
 * - 公告接縫（v3，Q4 C／Q5 A）：核准公告關時寫入 announceStatus「已公告」、
 *   announcedAt／announcedBy／announceChannels（["KM", "站內公告"]）；
 *   實際公告寫入動作（KM＋站內公告、文件主檔 announceDate）由呼叫端執行。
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
  const currentStep = item.approvalSteps[index];
  const announce = currentStep ? isAnnounceStep(currentStep) : false;
  // v1.89.70（規格 8）：審核通過時意見非必填，退回時必填；公告關不用留意見。
  const signerName = signer?.name.trim() ?? "";
  if (decision === "核准" && signer && !signerName) {
    return { ok: false, reason: "簽名模式須填寫簽名人姓名。" };
  }
  if (decision === "核准" && users && users.length > 0) {
    const nextIndex = index + 1;
    const nextStep = item.approvalSteps[nextIndex];
    // 派工關不預檢（見上方 D10 說明）：下一關為組員審核／審查員時跳過檢查。
    if (nextStep && !isMemberStepRole(nextStep.role) && nextStep.role !== "審查員" && !stepHasCandidate(nextStep, scope, users)) {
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
      ? `簽核方式：${signer?.method ?? "打字簽名"}（簽名人 ${signerName}，經手 ${actor.name}${signerName !== actor.name ? "，代寫" : ""}）`
      : "",
  ]
    .filter(Boolean)
    .join("；");
  // v3 公告接縫：核准公告關時記下公告狀態／時間／公告者／管道（Q4 C：KM＋站內公告），
  // 實際公告寫入動作由呼叫端（包 C）執行。
  const next: ReviewCase = {
    ...item,
    approvalSteps: steps,
    ...(allApproved ? { status: "核准生效" as const } : {}),
    ...(announce
      ? {
          announceStatus: "已公告" as const,
          announcedAt: now,
          announcedBy: actor.id,
          announcedByName: actor.name,
          announceChannels: ["KM", "站內公告"],
        }
      : {}),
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
 * 本函式只算主檔 patch、不寫庫、不寫快照（MyReviewPage.applyEffect 文件路
 * 有 create 分支：以本函式算出 next 後 saveGuidelineDoc＋寫版本快照，
 * 不可把 create effect 餵給修訂分支，會誤升版）。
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
 * 與 v3 回覆循環（requestCaseRevision／submitCaseReply）的區別：本動作用於
 * 「上一關重審」（退回已核准的上一關），回覆循環用於「需修改請對方回覆後
 * 回到回覆關」——兩者不互通；v3 與 v2 共用同一上一關語義（按 flowVersion
 * 分支檢查通過：v3 無額外限制，組員審核關的指派在退回後保留）。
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

/** 申請人取消申請（純函式）：僅案件提出人可取消尚未結案的進行中案件。 */
export function cancelReviewCase(
  item: ReviewCase,
  actor: { id: string; name: string },
): { ok: boolean; reason: string; reviewCase?: ReviewCase } {
  if (actor.id !== item.submittedBy) {
    return { ok: false, reason: "只有申請人本人可以取消申請。" };
  }
  if (!(OPEN_REVIEW_CASE_STATUSES as readonly string[]).includes(item.status)) {
    return { ok: false, reason: `案件目前狀態為「${item.status}」，不可取消申請。` };
  }
  const now = new Date().toISOString();
  return {
    ok: true,
    reason: "",
    reviewCase: {
      ...item,
      status: "取消申請",
      updatedAt: now,
      history: [...item.history, historyEntry(actor, "申請人取消申請", `原案件狀態：${item.status}`)],
    },
  };
}

/**
 * 是否輪到登入者處理（待我審核清單用）：
 * - 待指派（v1）／待組長分派（v2／v3 廢止）：登入者為該案負責小組組長（多位皆可）或管理員；
 * - 待完成內容（v2／v3）：提出人填寫中，不列入待辦；
 * - 待回覆（v3）：登入者為被指定的回覆者（或管理員）；
 * - 審核中：目前待審關卡可由登入者決定；v3 待派工（目前待審為組員審核關且尚未指派）
 *   時，負責小組組長（或管理員）列入待辦；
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
  if (item.status === "待回覆") {
    return actor.isAdmin || isReplyTarget(item, actor.id);
  }
  if (item.status === "審核中") {
    if (isCaseAwaitingAssignment(item)) {
      return actor.isAdmin || item.leaderIds.includes(actor.id);
    }
    const index = currentCaseStepIndex(item);
    if (index < 0) return false;
    return canDecideCaseStep(item, index, actor, scope).ok;
  }
  return false;
}

/**
 * 提出審查表（純函式，指標案用）：建案＋指標狀態改送審。
 * - 制定（v1.89.61，Q4 A）：草稿指標走審查表案（與文件制定同規格：公版
 *   制定鏈 8 關、專家 2 位，v1.89.63 Q2 B，見 documents.resolveCategoryFlowSteps
 *   依案由取各類流程／流程模板，不再裁切為 1 位專家）；核准後狀態改啟用、
 *   制定日期＝核准日（見 indicatorStatusAfterCaseEffect create 分支）。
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
    /** 建案時快照的確認項目文字（v1.89.56；未傳＝空陣列，舊案相容）。 */
    checkItems?: ReviewFormCheckItem[];
    /** 提案時已填好的審核表狀態（v1.89.63，Q1 A：制定／修訂當場填完才傳；
     * v1.89.67，Q6 B：廢止亦當場填完才傳；審閱不傳）。 */
    formChecklist?: ReviewFormChecklistItemState[];
    formSignatures?: ReviewFormSignatureState[];
    publicSignature?: ReviewCasePublicSignature | null;
    /** 提案時代填的院外專家審查結果（v1.89.63，Q3：與專家關同順序對齊；未傳＝舊行為，wizard 代寫）。 */
    expertProxyResults?: ExpertProxyResult[];
    stepAssigneeDefaults?: Array<StepAssigneeDefault>;
    /** 流程版本（未傳＝"v3"；v4 新案由提出頁明確傳 "v4"）。 */
    flowVersion?: ReviewFlowVersion;
    /** v4 申請時選擇（見 ReviewCase 欄位說明）。 */
    needsLinkedIndicatorRevision?: boolean;
    linkedIndicatorIds?: string[];
    indicatorSubCategoryChoice?: string;
    eduMediaKind?: string;
  },
): { ok: boolean; reason: string; reviewCase?: ReviewCase; docStatusBefore?: string } {
  // v1.89.61，Q4 A：指標制定走審查表案（草稿限定；其餘狀態擋下）。
  // v1.89.63，Q2 B：制定鏈 8 關、專家 2 位（見 documents.resolveCategoryFlowSteps
  // 依案由取各類流程／流程模板，不再裁切為 1 位專家）。
  if (kind === "制定" && item.status !== "草稿") {
    return { ok: false, reason: "只有草稿可以提出制定。" };
  }
  if (openCases.some((c) => c.targetId === item.id && (OPEN_REVIEW_CASE_STATUSES as readonly string[]).includes(c.status))) {
    return { ok: false, reason: "此指標已有進行中的審查表案，請先到「待我審核」追蹤。" };
  }
  // Q3 A（v4）：修訂內容與理由整欄改選填，不再必填；v3（含）以前維持必填。
  if (kind === "修訂" && (options?.flowVersion ?? "v3") !== "v4" && !input.revisionContent.trim()) {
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
    checkItems: options?.checkItems,
    formChecklist: options?.formChecklist,
    formSignatures: options?.formSignatures,
    publicSignature: options?.publicSignature,
    flowKey: templateKeyFor("護理指標", item.subCategory),
    flowVersion: options?.flowVersion ?? "v3",
    stepAssigneeDefaults: options?.stepAssigneeDefaults,
    needsLinkedIndicatorRevision: options?.needsLinkedIndicatorRevision,
    linkedIndicatorIds: options?.linkedIndicatorIds,
    indicatorSubCategoryChoice: options?.indicatorSubCategoryChoice,
    eduMediaKind: options?.eduMediaKind,
    actor,
  });
  // v1.89.63，Q3：院外專家審查結果已在提案時代填者，建案即記為核准
  // （兩位皆院外時兩關皆核准，現行待審關直接落在督導；有一位系統內時
  // 該關仍待審核，先走專家審查再到督導）。與文件建案同一邏輯。
  let finalCase = reviewCase;
  if (options?.expertProxyResults) {
    const proxied = applyExpertProxyDecisions(reviewCase, options.expertProxyResults, actor);
    if (!proxied.ok || !proxied.reviewCase) return { ok: false, reason: proxied.reason };
    finalCase = proxied.reviewCase;
  }
  return { ok: true, reason: "", reviewCase: finalCase, docStatusBefore: item.status };
}

/**
 * 指標案核准生效後，指標主檔應改的狀態（純函式，由呼叫端寫入主檔）：
 * - 制定：狀態改啟用、制定日期（createdDate）＝核准日（v1.89.61，Q4 A）；
 * - 審閱：狀態恢復提出前狀態，審閱日期＝核准日；
 * - 修訂：狀態恢復提出前狀態（啟用），修訂日期＝核准日（指標修訂不升版）；
 * - 廢止：狀態改停用（歷史區間資料保留查詢）。
 */
export function indicatorStatusAfterCaseEffect(
  effect: ReviewCaseEffect,
  docStatusBefore: string,
): { status: string; lastReviewDate: string; lastRevisionDate: string; createdDate?: string } {
  if (effect.type === "create") {
    // v1.89.61，Q4 A：指標制定核准生效＝初版列為啟用指標、制定日期＝核准日。
    return { status: "啟用", lastReviewDate: "", lastRevisionDate: "", createdDate: effect.approvedAt };
  }
  if (effect.type === "review") {
    return { status: docStatusBefore || "啟用", lastReviewDate: effect.approvedAt, lastRevisionDate: "" };
  }
  if (effect.type === "abolish") {
    return { status: "停用", lastReviewDate: "", lastRevisionDate: "" };
  }
  // v1.89.70（規格 11）：修訂案公告時，修訂日與審閱日同時改成公告日。
  return { status: docStatusBefore || "啟用", lastReviewDate: effect.approvedAt, lastRevisionDate: effect.approvedAt };
}

/**
 * 公告日更新規則（v1.89.70，規格 11）：制定日永遠不變（制定案的制定日
 * 只在初版核准時寫入，不在此列）；修訂案公告時修訂日、審閱日同時改成
 * 公告日；僅審閱案公告時只改審閱日；廢止不改日期。
 */
export function announceDatePatch(
  kind: ReviewCaseKind,
  approvedAt: string,
): { lastRevisionDate: string; lastReviewDate: string } {
  if (kind === "修訂") return { lastRevisionDate: approvedAt, lastReviewDate: approvedAt };
  if (kind === "審閱") return { lastRevisionDate: "", lastReviewDate: approvedAt };
  return { lastRevisionDate: "", lastReviewDate: "" };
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
    const work =
      row.work === "派工" || row.work === "審核" || row.work === "公告"
        ? (row.work as "派工" | "審核" | "公告")
        : undefined;
    const expertSlot = row.expertSlot === 1 || row.expertSlot === 2 ? row.expertSlot : undefined;
    steps.push({
      phase,
      role: asString(row.role),
      ...(work ? { work } : {}),
      ...(expertSlot ? { expertSlot } : {}),
      // v1.89.68：流程名詞快照（讀庫時保留，只影響顯示）。
      ...(asString(row.phaseName) ? { phaseName: asString(row.phaseName) } : {}),
      ...(asString(row.assigneeId) ? { assigneeId: asString(row.assigneeId) } : {}),
      ...(asString(row.assigneeName) ? { assigneeName: asString(row.assigneeName) } : {}),
      // v1.89.48：院外專家標記與資格／所屬單位（讀庫時保留，否則代寫閘門認不出具名院外專家）。
      ...(row.assigneeExternal === true ? { assigneeExternal: true } : {}),
      ...(asString(row.assigneeQualification)
        ? { assigneeQualification: asString(row.assigneeQualification) }
        : {}),
      ...(asString(row.assigneeAffiliation)
        ? { assigneeAffiliation: asString(row.assigneeAffiliation) }
        : {}),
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

/** 正規化列級簽名欄狀態（v1.89.60）：fieldId 去重；非圖片 data URL 的圖捨棄為空。 */
function normalizeFormSignatures(raw: unknown): ReviewFormSignatureState[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: ReviewFormSignatureState[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const fieldId = asString(row.fieldId).trim();
    if (!fieldId || seen.has(fieldId)) continue;
    seen.add(fieldId);
    const imageDataUrl = asString(row.imageDataUrl).trim();
    out.push({
      fieldId,
      signerName: asString(row.signerName).trim(),
      signedAt: asString(row.signedAt).trim(),
      imageDataUrl:
        imageDataUrl.startsWith("data:image/") && signatureImageByteSize(imageDataUrl) > 0
          ? imageDataUrl
          : "",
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

function normalizeAttachments(raw: unknown): ReviewCaseAttachment[] {
  if (!Array.isArray(raw)) return [];
  const out: ReviewCaseAttachment[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const fileName = asString(row.fileName).trim();
    const fileUrl = asString(row.fileUrl).trim();
    if (!fileName || !fileUrl) continue;
    const stepIndex = Number.isFinite(Number(row.stepIndex)) ? Math.floor(Number(row.stepIndex)) : -1;
    out.push({
      id: asString(row.id) || newReviewCaseAttachmentId(),
      fileName,
      fileUrl,
      ...(asString(row.driveFileId) ? { driveFileId: asString(row.driveFileId) } : {}),
      uploadedBy: asString(row.uploadedBy),
      uploadedByName: asString(row.uploadedByName),
      uploadedAt: asString(row.uploadedAt),
      stepIndex,
      stepRole: asString(row.stepRole),
      action: asString(row.action),
      ...(typeof row.size === "number" ? { size: row.size } : {}),
      ...(asString(row.mimeType) ? { mimeType: asString(row.mimeType) } : {}),
    });
  }
  return out;
}

function normalizeReply(raw: unknown): ReviewCaseReply | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const targetKind = asString(row.targetKind);
  if (targetKind !== "申請人" && targetKind !== "組員" && targetKind !== "組長") return null;
  if (!asString(row.targetId).trim()) return null;
  const reply: ReviewCaseReply = {
    round: Number.isFinite(Number(row.round)) ? Math.floor(Number(row.round)) : 1,
    fromStepIndex: Number.isFinite(Number(row.fromStepIndex)) ? Math.floor(Number(row.fromStepIndex)) : 0,
    fromStepRole: asString(row.fromStepRole),
    targetKind,
    targetId: asString(row.targetId),
    targetName: asString(row.targetName),
    reason: asString(row.reason),
    requestedBy: asString(row.requestedBy),
    requestedByName: asString(row.requestedByName),
    requestedAt: asString(row.requestedAt),
    returnStepIndex: Number.isFinite(Number(row.returnStepIndex)) ? Math.floor(Number(row.returnStepIndex)) : 0,
    returnStepRole: asString(row.returnStepRole),
    ...(asString(row.repliedAt) ? { repliedAt: asString(row.repliedAt) } : {}),
    ...(asString(row.repliedBy) ? { repliedBy: asString(row.repliedBy) } : {}),
    ...(asString(row.repliedByName) ? { repliedByName: asString(row.repliedByName) } : {}),
    ...(asString(row.replyNote) ? { replyNote: asString(row.replyNote) } : {}),
  };
  return reply;
}

function normalizeReplyRounds(raw: unknown): ReviewCaseReply[] {
  if (!Array.isArray(raw)) return [];
  const out: ReviewCaseReply[] = [];
  for (const item of raw) {
    const reply = normalizeReply(item);
    if (reply) out.push(reply);
  }
  return out;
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
    status: (["待指派", "待完成內容", "待組長分派", "審核中", "待回覆", "核准生效", "退回", "取消申請"] as readonly string[]).includes(status)
      ? (status as ReviewCaseStatus)
      : "待指派",
    // 缺欄位視為 "v1"（fallback 不可動，見檔頭）；"v2"／"v3" 原樣保留，未知值退回 "v1"。
    flowVersion:
      asString(data.flowVersion) === "v2"
        ? "v2"
        : asString(data.flowVersion) === "v3"
          ? "v3"
          : asString(data.flowVersion) === "v4"
            ? "v4"
            : "v1",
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
    needsLinkedIndicatorRevision: data.needsLinkedIndicatorRevision === true,
    linkedIndicatorIds: asStringArray(data.linkedIndicatorIds),
    linkedIndicatorReminders: normalizeLinkedIndicatorReminders(data.linkedIndicatorReminders),
    indicatorSubCategoryChoice: asString(data.indicatorSubCategoryChoice),
    eduMediaKind: asString(data.eduMediaKind),
    alternativeDoc: asString(data.alternativeDoc),
    revisionOfVersion: asString(data.revisionOfVersion),
    revisionDiff: asStringArray(data.revisionDiff),
    approvalSteps: normalizeApprovalSteps(data.approvalSteps),
    flowKey: asString(data.flowKey),
    reviewFormFields: normalizeReviewFormFields(data.reviewFormFields),
    checkItems: normalizeReviewCheckItems(data.checkItems),
    assignedReviewerId: asString(data.assignedReviewerId),
    assignedReviewerName: asString(data.assignedReviewerName),
    assignedBy: asString(data.assignedBy),
    assignedAt: asString(data.assignedAt),
    docStatusBefore: asString(data.docStatusBefore),
    lastReturnReason: asString(data.lastReturnReason),
    returnCount: Number.isFinite(Number(data.returnCount)) ? Math.floor(Number(data.returnCount)) : 0,
    formChecklist: normalizeFormChecklist(data.formChecklist),
    formSignatures: normalizeFormSignatures(data.formSignatures),
    publicSignature: normalizePublicSignature(data.publicSignature),
    attachments: normalizeAttachments(data.attachments),
    replyPending: normalizeReply(data.replyPending),
    replyRounds: normalizeReplyRounds(data.replyRounds),
    replyCount: Number.isFinite(Number(data.replyCount)) ? Math.floor(Number(data.replyCount)) : 0,
    announceStatus: asString(data.announceStatus) === "已公告" ? "已公告" : "待公告",
    announcedAt: asString(data.announcedAt),
    announcedBy: asString(data.announcedBy),
    announcedByName: asString(data.announcedByName),
    announceChannels: asStringArray(data.announceChannels),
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
