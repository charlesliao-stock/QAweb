/**
 * 審核作業（v1.89.27 第二批，計畫 §4；第三批接指標案生效套用；
 * v1.89.34 展開檢視改逐關 wizard：進度條、一次只顯示一關、完成打勾／完成度，
 * 見 reviewFormWizard.ts；v1.89.45 包 C 改為左側「審核作業」四子頁：
 * 待派工／待審核／待回覆／進度查詢，取代「待我審核」單一入口）：
 * 列出輪到登入者這一關的審查表案（依 approvalSteps 待審關卡＋指派／scope 比對），
 * 可通過／退回（退回須填原因）、看審查表、組長可在此指派審查員。
 * 四子頁只顯示與自己相關的項目（見 reviewWorkbench.classifyReviewCaseForTabs）；
 * 進度查詢主畫面只呈現清單（最後審核進度＋日期），點選案件後 modal 內看完整流程
 * （含待回覆節點）。v3 回覆循環（要求修改／回覆）與附件、公告動作亦在本頁。
 * v1＝提出申請（第 1 階）＋六關審核（第 2–7 階：審查員→督導→組長→
 * 執行幹事→召集人→副主任）；v2（2026-12-06 審查流程改版）＝提出人先完成
 * 審查表內容（待完成內容，可暫存）→送組長（待組長分派）→組長分派組員→
 * 五關審核（審查員→督導→執行幹事→召集人→副主任；廢止只有行政三關，
 * 組長直接送行政審查）；制定案核准後初版列正式（effect type "create"）。
 * 審核表開啟時自動套用該子類流程（案內 approvalSteps 快照），不再全站共用同一套。
 * 核准生效後由本頁把 effect 套用到目標文件／指標（文件：審閱→更新審閱日期；
 * 修訂→升版列正式＋寫版本快照；廢止→改廢止；制定→初版列正式＋寫版本快照。
 * 指標：審閱→更新審閱日期；修訂→更新修訂日期、不升版；廢止→改停用，
 * 歷史區間資料保留查詢）；退回時恢復狀態。
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, X } from "lucide-react";
import "./capa/capa.css";
import { ListPanel, Modal, PageHeading } from "../components/ui";
import { useAuth } from "../lib/auth";
import { usePermissions } from "../lib/usePermissions";
import { loadRefCollection } from "../lib/refLoad";
import { getFirebaseDb } from "../lib/firebase";
import { collection, doc, serverTimestamp, setDoc, updateDoc } from "../lib/db";
import { logAudit } from "../lib/audit";
import { maskName } from "../lib/mask";
import { toErrorMessage } from "../lib/errors";
import { parseMemberships } from "../lib/roleIdentity";
import {
  buildCaseAnnouncement,
  uploadReviewAttachment,
} from "../lib/reviewAttachments";
import {
  classifyReviewCaseForTabs,
  countMemberDispatches,
  lastCaseProgress,
  type DispatchStatsPeriod,
  type ReviewWorkbenchTab,
} from "../lib/reviewWorkbench";
import {
  buildApprovalScope,
  findWorkGroupMembers,
  type ApprovalScope,
  type OrgGroupInput,
  type OrgUserInput,
} from "../lib/orgStructure";
import {
  diffGuidelineDoc,
  fitSignatureDimensions,
  formatCaseStepName,
  isAnnounceStep,
  isDispatchStep,
  loadGuidelineDocVersionSnapshot,
  loadGuidelineDocs,
  nextDocumentVersion,
  normalizeReviewFormFields,
  saveGuidelineDoc,
  saveGuidelineDocVersionSnapshot,
  type ApprovalActor,
  type GuidelineDoc,
} from "../lib/documents";
import {
  addCaseAttachment,
  applyCreateEffectToDoc,
  assignCaseReviewer,
  assignCaseStepAssignee,
  canDecideCaseStep,
  cancelReviewCase,
  currentCaseStepIndex,
  decideCaseStep,
  docStatusAfterCaseReturn,
  indicatorStatusAfterCaseEffect,
  isReplyTarget,
  loadReviewCases,
  OPEN_REVIEW_CASE_STATUSES,
  requestCaseRevision,
  returnCaseStepToPrevious,
  REPLY_TARGETS_BY_ROLE,
  saveReviewCase,
  startAbolishAdminReview,
  submitCaseReply,
  submitCaseToLeader,
  updateReviewCaseSubmission,
  updateReviewFormState,
  type ReviewCase,
  type ReviewCaseEffect,
  type ReviewCasePublicSignature,
  type ReviewCaseReplyTargetKind,
  type ReviewFormChecklistItemState,
  type ReviewFormSignatureState,
} from "../lib/reviewCases";
import {
  computeWizardProgress,
  isPublicSignatureNotApplicable,
  isReviewFormReadyForLeader,
  isRowSignatureNotApplicable,
  resolveCaseReviewFormTemplate,
  resolveWizardCheckItems,
  reviewAuthMode,
  toggleChecklistNotApplicable,
  REQUIRED_CHECK_ITEM_IDS,
  type PublicSignatureState,
  type ReviewFormCheckItem,
  type ReviewFormReadiness,
} from "../lib/reviewFormWizard";

/**
 * 廢止案組長送行政審查（v2，Q3）由模型 `startAbolishAdminReview` 處理：
 * 廢止案不需分派組員；組長在「待組長分派」時直接送行政審查，狀態改「審核中」，
 * 第一關（執行幹事）即開放。專業段為空時 canDecideStep 的
 * professionalReviewComplete 已視為完成，不會卡死。
 */

/** 手寫簽名板（民眾簽名用，打字／手寫擇一；簽屬日一律以送出當日自動帶入）。
 * onCapture 有傳時，每畫完一筆回傳降解析度後的 PNG data URL（最寬 480px，
 * v1.89.60 列級簽名欄存圖用），清除時回傳 ""；未傳時行為與舊版相同。 */
function SignaturePad({
  onDrawn,
  onClear,
  onCapture,
}: {
  onDrawn: () => void;
  onClear: () => void;
  onCapture?: (dataUrl: string) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef(false);
  const lastRef = useRef<{ x: number; y: number } | null>(null);
  const drawnRef = useRef(false);

  const posOf = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * (canvas.width / rect.width),
      y: (event.clientY - rect.top) * (canvas.height / rect.height),
    };
  };
  /** 取手寫圖（等比降解析度至最寬 480px 再存，避免 Firestore 單筆過大）。 */
  const capture = () => {
    const canvas = canvasRef.current;
    if (!canvas || !drawnRef.current) return;
    const target = fitSignatureDimensions(canvas.width, canvas.height, 480);
    if (target.width === canvas.width) {
      onCapture?.(canvas.toDataURL("image/png"));
      return;
    }
    const off = document.createElement("canvas");
    off.width = target.width;
    off.height = target.height;
    const ctx = off.getContext("2d");
    if (!ctx) {
      onCapture?.(canvas.toDataURL("image/png"));
      return;
    }
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, off.width, off.height);
    ctx.drawImage(canvas, 0, 0, off.width, off.height);
    onCapture?.(off.toDataURL("image/png"));
  };
  const clear = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
    drawnRef.current = false;
    onClear();
    onCapture?.("");
  };
  return (
    <div>
      <canvas
        ref={canvasRef}
        className="review-wizard-sig-canvas"
        width={640}
        height={130}
        onPointerDown={(event) => {
          drawingRef.current = true;
          lastRef.current = posOf(event);
          (event.target as HTMLCanvasElement).setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (!drawingRef.current) return;
          const canvas = canvasRef.current;
          const ctx = canvas?.getContext("2d");
          const last = lastRef.current;
          if (!canvas || !ctx || !last) return;
          const next = posOf(event);
          ctx.strokeStyle = "#1b2422";
          ctx.lineWidth = 2.2;
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          ctx.beginPath();
          ctx.moveTo(last.x, last.y);
          ctx.lineTo(next.x, next.y);
          ctx.stroke();
          lastRef.current = next;
          if (!drawnRef.current) {
            drawnRef.current = true;
            onDrawn();
          }
        }}
        onPointerUp={() => {
          drawingRef.current = false;
          capture();
        }}
        onPointerCancel={() => {
          drawingRef.current = false;
        }}
        onPointerLeave={() => {
          drawingRef.current = false;
        }}
      />
      <div className="review-wizard-sig-tools">
        <span>以滑鼠或手指簽名，或用上方打字輸入</span>
        <button type="button" className="button button-outline button-sm" onClick={clear}>
          清除重簽
        </button>
      </div>
    </div>
  );
}

export function MyReviewPage({
  onAction,
  initialOpenCaseId,
  // v1.89.46：側邊欄「審核作業」區直達子頁（待派工／待審核／待回覆／進度查詢）。
  // initialTab 只在掛載時生效（App 以 key＋nonce 強制重新掛載才換頁籤）；
  // 頁內切換經 onTabChange 回寫 App，只同步側邊欄高亮、不重新掛載。
  initialTab,
  onTabChange,
  onPendingCountsChange,
}: {
  onAction: (message: string) => void;
  initialOpenCaseId?: string;
  initialTab?: ReviewWorkbenchTab;
  onTabChange?: (tab: ReviewWorkbenchTab) => void;
  onPendingCountsChange?: (counts: { assign: number; review: number; reply: number }) => void;
}) {
  const { user } = useAuth();
  const { isAdmin } = usePermissions();
  const roles = user?.roles ?? [];
  const canEdit = isAdmin || roles.includes("品管組執行幹事");
  const actorId = user?.staffId ?? "demo";
  const actorName = user?.name ?? "展示使用者";
  const actor: ApprovalActor = {
    id: actorId,
    name: actorName,
    roles,
    title: user?.title ?? "",
    isAdmin,
  };

  const [cases, setCases] = useState<ReviewCase[]>([]);
  const [dispatchStatsPeriod, setDispatchStatsPeriod] = useState<DispatchStatsPeriod>("calendarYear");
  const [dispatchStatsYear, setDispatchStatsYear] = useState(new Date().getFullYear());
  const [docs, setDocs] = useState<GuidelineDoc[]>([]);
  const [groups, setGroups] = useState<OrgGroupInput[]>([]);
  const [indicators, setIndicators] = useState<
    Array<{ id: string; code: string; name: string; status: string; subCategory: string }>
  >([]);
  const [users, setUsers] = useState<OrgUserInput[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [expandedId, setExpandedId] = useState("");
  const [decisionNote, setDecisionNote] = useState("");
  const [assignMemberId, setAssignMemberId] = useState("");
  // 當前關承接人未定時的手動指定（管理員／執行幹事／組長用，沿用舊專家指派模式）。
  const [stepAssignId, setStepAssignId] = useState("");
  const [stepAssignName, setStepAssignName] = useState("");
  // 審核表 wizard（展開檢視用，一次只顯示一關；草稿為展開中案件的本地編輯態）。
  const [wizardStep, setWizardStep] = useState(0);
  const [checklistDraft, setChecklistDraft] = useState<ReviewFormChecklistItemState[]>([]);
  // 列級簽名欄草稿（v1.89.60）：以簽名欄 id 為鍵，簽名圖＋簽名人姓名＋簽署日。
  const [sigFieldDraft, setSigFieldDraft] = useState<ReviewFormSignatureState[]>([]);
  // 列級簽名欄改簽中（有已存圖者按「改簽」後顯示手寫板，舊圖保留至新圖畫好）。
  const [sigFieldEditing, setSigFieldEditing] = useState<string[]>([]);
  // 申請內容編輯草稿（第 1 關提交後編輯用，五欄全開，D1 預設值）。
  const [submissionDraft, setSubmissionDraft] = useState({
    revisionContent: "",
    submitNote: "",
    abolishReason: "",
    impactScope: "",
    alternativeDoc: "",
  });
  const [publicSigDraft, setPublicSigDraft] = useState<PublicSignatureState | null>(null);
  const [sigDrawn, setSigDrawn] = useState(false);
  const [signerName, setSignerName] = useState("");
  // 提出審查表後帶案號切頁進來時，自動展開該案 wizard（只消費一次，之後
  // 使用者可自行收合，不會重複展開）；找不到案時顯示提示、不靜默失敗。
  const [hasLoaded, setHasLoaded] = useState(false);
  const [launchNotice, setLaunchNotice] = useState("");
  const [highlightedCaseId, setHighlightedCaseId] = useState("");
  const launchConsumedRef = useRef(false);
  // 審核作業四子頁（v1.89.45 包 C）：待派工／待審核／待回覆／進度查詢。
  // v1.89.46：初始頁籤由側邊欄直達帶入；頁內切換同步回寫 App（側邊欄高亮）。
  const [subTab, setSubTabState] = useState<ReviewWorkbenchTab>(initialTab ?? "review");
  const setSubTab = (tab: ReviewWorkbenchTab) => {
    // A2：一次只呈現一件——切換子頁時回到列表（不殘留上一頁的單件檢視）。
    setExpandedId("");
    setSubTabState(tab);
    onTabChange?.(tab);
  };
  // 進度查詢 modal（點選案件後看完整流程，含待回覆節點）。
  const [progressModalCase, setProgressModalCase] = useState<ReviewCase | null>(null);
  // 要求修改表單（v3 回覆循環；展開中案件共用，展開切換時清空）。
  // v1.89.47（Q5 A）：審核通過為待選項目（勾選項）——勾選送往下一關，
  // 未勾選走要求修改／回覆流程；審核意見（decisionNote）兩路皆須填寫。
  const [revisionTarget, setRevisionTarget] = useState<ReviewCaseReplyTargetKind>("申請人");
  const [approveChecked, setApproveChecked] = useState(false);
  // 專家簽核手寫簽名（B2 代寫：打字或手寫擇一；簽名人為專家本人，經手人記代寫者）。
  const [expertSigDrawn, setExpertSigDrawn] = useState(false);
  // 回覆表單（待回覆案件用）。
  const [replyNote, setReplyNote] = useState("");
  const [replyFile, setReplyFile] = useState<File | null>(null);
  // 目前待審關夾帶檔案（組員審核／組長上呈／召集人上呈／專家審查等）。
  const [attachFile, setAttachFile] = useState<File | null>(null);
  const [attaching, setAttaching] = useState(false);

  const expandWizard = (item: ReviewCase) => {
    setExpandedId(item.id);
    setWizardStep(0);
    setChecklistDraft([...item.formChecklist]);
    setSigFieldDraft([...item.formSignatures]);
    setSigFieldEditing([]);
    setSubmissionDraft({
      revisionContent: item.revisionContent,
      submitNote: item.submitNote,
      abolishReason: item.abolishReason,
      impactScope: item.impactScope,
      alternativeDoc: item.alternativeDoc,
    });
    setPublicSigDraft(item.publicSignature ? { ...item.publicSignature } : null);
    setSigDrawn(false);
    setSignerName("");
    setExpertSigDrawn(false);
    setApproveChecked(false);
    setReplyNote("");
    setReplyFile(null);
    setAttachFile(null);
  };

  const openCaseWizard = (item: ReviewCase) => {
    if (expandedId === item.id) {
      setExpandedId("");
      return;
    }
    expandWizard(item);
  };

  useEffect(() => {
    if (!hasLoaded || launchConsumedRef.current || !initialOpenCaseId) return;
    launchConsumedRef.current = true;
    const target = cases.find((item) => item.id === initialOpenCaseId);
    if (!target) {
      setLaunchNotice("已提出審查表，但在此頁尚未找到該案件，請重新整理頁面再試一次。");
      return;
    }
    setHighlightedCaseId(target.id);
    setLaunchNotice(
      target.flowVersion === "v2"
        ? `已為你展開剛提出的審查表案（${target.targetCode || ""} ${target.targetName || ""}・${target.kind}），案件已暫存為「待完成內容」，請完成審查表內容後按「送組長」。`
        : target.flowVersion === "v3"
          ? `已為你展開剛提出的審查表案（${target.targetCode || ""} ${target.targetName || ""}・${target.kind}），案件已暫存為「待完成內容」，請在進度查詢完成審查表內容後送出（開始專家審查）。`
          : target.flowVersion === "v4"
            ? `已為你展開剛提出的審查表案（${target.targetCode || ""} ${target.targetName || ""}・${target.kind}），案件已暫存為「待完成內容」，請在進度查詢完成審查表內容（五關：申請→確認→專業審查1→專業審查2→行政審查）後送出（開始專家審查）。`
            : `已為你展開剛提出的審查表案（${target.targetCode || ""} ${target.targetName || ""}・${target.kind}），請依序填寫六關審查表。`,
    );
    // 剛提出的案在「進度查詢」（提出人相關）；待辦案則切到所屬待辦子頁。
    const placement = classifyReviewCaseForTabs(target, actor, scopeFor(target));
    setSubTab(
      placement.assign ? "assign" : placement.review ? "review" : placement.reply ? "reply" : "progress",
    );
    expandWizard(target);
    window.setTimeout(() => {
      document
        .querySelector(`[data-case-id="${CSS.escape(target.id)}"]`)
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 50);
    // 只在載入完成後消費一次 initialOpenCaseId。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasLoaded, cases, initialOpenCaseId]);

  const reload = async () => {
    setLoading(true);
    setError("");
    try {
      const [loadedCases, loadedDocs, snap, iSnap] = await Promise.all([
        loadReviewCases(),
        loadGuidelineDocs(),
        loadRefCollection("users"),
        loadRefCollection("indicators"),
      ]);
      setCases(loadedCases);
      setDocs(loadedDocs);
      setIndicators(
        iSnap.docs.map((entry) => {
          const data = entry.data() as Record<string, unknown>;
          return {
            id: entry.id,
            code: typeof data.code === "string" ? data.code : entry.id,
            name: typeof data.name === "string" ? data.name : entry.id,
            status: typeof data.status === "string" ? data.status : "",
            subCategory: typeof data.subCategory === "string" ? data.subCategory : "",
          };
        }),
      );
      setUsers(
        snap.docs.map((entry) => {
          const data = entry.data() as Record<string, unknown>;
          return {
            staffId: entry.id,
            name: typeof data.name === "string" ? data.name : entry.id,
            unitCode: typeof data.unitCode === "string" ? data.unitCode : "",
            title: typeof data.title === "string" ? data.title : "",
            // v1.89.43 Q6：membersWithRole 依此過濾停用者（組長分派組員＋呈報鏈 holder 查找）。
            status: typeof data.status === "string" ? data.status : "在職",
            // v1.89.72：進階層級（專家 N4 資格只認此欄位）。
            advancedLevel: typeof data.advancedLevel === "string" ? data.advancedLevel : "",
            memberships: parseMemberships(data.memberships, {
              roles: Array.isArray(data.roles) ? data.roles.map(String) : [],
              groupIds: Array.isArray(data.groupIds) ? data.groupIds.map(String) : [],
            }),
          };
        }),
      );
      // 負責組別名稱顯示用（讀不到時名稱顯示「—」，不擋案件清單）。
      try {
        const gSnap = await loadRefCollection("groups");
        setGroups(
          gSnap.docs.map((entry) => {
            const data = entry.data() as Record<string, unknown>;
            return {
              id: entry.id,
              name: typeof data.name === "string" ? data.name : entry.id,
              parentGroupId: typeof data.parentGroupId === "string" ? data.parentGroupId : "",
              reportChain: Array.isArray(data.reportChain) ? data.reportChain.map(String) : [],
            };
          }),
        );
      } catch {
        setGroups([]);
      }
    } catch (cause) {
      setError(toErrorMessage(cause, "無法載入待審案件；請確認登入狀態與資料權限。"));
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  };

  useEffect(() => {
    void reload();
    // 只在進頁載入一次；決定／指派後以本地 state 更新，不重讀。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const scopeFor = (item: ReviewCase): ApprovalScope | undefined =>
    buildApprovalScope(
      { reviewGroupId: item.reviewGroupId, reviewWorkGroupId: item.reviewWorkGroupId },
      users,
    );

  const groupName = (id: string): string =>
    groups.find((group) => group.id === id)?.name ?? "";

  /** wizard 上下文（類別／子類／模板／欄位設定／顯示欄位），供 renderWizard 與送組長判定共用。 */
  const wizardContextFor = (item: ReviewCase) => {
    const targetDoc = docs.find((row) => row.id === item.targetId);
    const targetIndicator = indicators.find((row) => row.id === item.targetId);
    const category = item.targetKind === "指標" ? "護理指標" : (targetDoc?.category ?? "");
    const subCategory =
      item.targetKind === "指標"
        ? (targetIndicator?.subCategory ?? "")
        : (targetDoc?.subCategory ?? "");
    // v1.89.56：有建案快照者用快照文字（管理員改寫後舊案不跟著變），無快照的舊案沿用程式常數。
    const template = resolveCaseReviewFormTemplate(item.checkItems, category);
    const formFields = normalizeReviewFormFields(item.reviewFormFields);
    // v1.89.47（新需求 1）：確認項目只顯示與該子類相關者（子類篩選在轉接時完成）。
    const fields = resolveWizardCheckItems(template, formFields, subCategory);
    return { targetDoc, targetIndicator, category, subCategory, template, formFields, fields };
  };

  /** 送組長完成判定（v2，Q1；模型 isReviewFormReadyForLeader：適用內容關 100% 才算完成，廢止案只看廢止理由）。 */
  const caseReadiness = (item: ReviewCase): ReviewFormReadiness => {
    const { template, fields, subCategory } = wizardContextFor(item);
    return isReviewFormReadyForLeader(item, { template, fields, subCategory });
  };

  // 審核作業四子頁（v1.89.45 包 C）：只顯示與自己相關的項目及數量；
  // 待派工／待審核／待回覆為待辦（角標＝該子頁待處理件數），
  // 進度查詢為相關案件清單（含已結案，依更新日期新→舊）。
  // 待完成內容（v2／v3）是提出人填寫中，不列入任何人的待辦（提出人在進度查詢追蹤）。
  const placementOf = (item: ReviewCase) =>
    classifyReviewCaseForTabs(item, actor, scopeFor(item));
  const byCreatedDesc = (a: ReviewCase, b: ReviewCase) =>
    b.createdAt.localeCompare(a.createdAt);
  const assignCases = useMemo(
    () => cases.filter((item) => placementOf(item).assign).sort(byCreatedDesc),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cases, users, actorId, isAdmin],
  );
  const todoCases = useMemo(
    () => cases.filter((item) => placementOf(item).review).sort(byCreatedDesc),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cases, users, actorId, isAdmin],
  );
  const replyCases = useMemo(
    () => cases.filter((item) => placementOf(item).reply).sort(byCreatedDesc),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cases, users, actorId, isAdmin],
  );
  const dispatchStatsCases = useMemo(
    () => cases.filter((item) => isAdmin || item.leaderIds.includes(actorId)),
    [cases, actorId, isAdmin],
  );
  const dispatchStatsYears = useMemo(() => {
    const years = new Set<number>([new Date().getFullYear(), dispatchStatsYear]);
    for (const item of dispatchStatsCases) {
      if (!item.assignedAt) continue;
      const date = item.assignedAt.slice(0, 10);
      const year = Number(date.slice(0, 4));
      const month = Number(date.slice(5, 7));
      if (!Number.isFinite(year) || !Number.isFinite(month)) continue;
      years.add(dispatchStatsPeriod === "academicYear" && month < 8 ? year - 1 : year);
    }
    return [...years].sort((a, b) => b - a);
  }, [dispatchStatsCases, dispatchStatsPeriod, dispatchStatsYear]);
  const dispatchStats = useMemo(
    () => countMemberDispatches(dispatchStatsCases, dispatchStatsPeriod, dispatchStatsYear),
    [dispatchStatsCases, dispatchStatsPeriod, dispatchStatsYear],
  );
  const canViewDispatchStats =
    isAdmin || cases.some((item) => item.leaderIds.includes(actorId));
  const progressCases = useMemo(
    () =>
      cases
        .filter((item) => placementOf(item).progress)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cases, users, actorId, isAdmin],
  );

  useEffect(() => {
    if (!hasLoaded) return;
    onPendingCountsChange?.({
      assign: assignCases.length,
      review: todoCases.length,
      reply: replyCases.length,
    });
  }, [assignCases.length, hasLoaded, onPendingCountsChange, replyCases.length, todoCases.length]);

  const updateCaseLocal = (next: ReviewCase) => {
    setCases((current) => current.map((row) => (row.id === next.id ? next : row)));
  };

  // A2：一次只呈現一件——展開某案時，該子頁只呈現該案內容（列表隱藏）；
  // 派工／審核／回覆完成後回到列表，不自動跳下一件（由列表處點選另一件）。
  const visibleCases = (list: ReviewCase[]): ReviewCase[] =>
    expandedId ? list.filter((item) => item.id === expandedId) : list;
  const updateDocLocal = (next: GuidelineDoc) => {
    setDocs((current) => current.map((row) => (row.id === next.id ? next : row)));
  };

  /** 公告時文件主檔同步寫入（v1.89.45 包 C，Q4 C／Q5 A）：
   * announceDate＝公告日；workNotes 上傳 KM 勾選＋日期（KM 為院外系統、無 API，
   * 系統內以此記錄「已公告 KM」）。只有 announceStatus 已公告時才寫入，
   * 公告前不得寫入。 */
  const announceDocPatch = (target: GuidelineDoc, reviewCase: ReviewCase): Partial<GuidelineDoc> => {
    if (reviewCase.announceStatus !== "已公告") return {};
    const date = reviewCase.announcedAt.slice(0, 10) || new Date().toISOString().slice(0, 10);
    return {
      announceDate: target.announceDate || date,
      workNotes: {
        ...target.workNotes,
        uploadKm: true,
        uploadKmDate: target.workNotes.uploadKmDate || date,
      },
    };
  };

  /** 核准生效後把 effect 套用到目標文件／指標（指標案：制定→改啟用＋制定日期；
   * 審閱→更新審閱日期；修訂→更新修訂日期、不升版；廢止→改停用，歷史區間資料保留查詢）。 */
  const applyEffect = async (effect: ReviewCaseEffect, reviewCase: ReviewCase): Promise<string> => {
    if (effect.targetKind === "指標") {
      const target = indicators.find((item) => item.id === effect.targetId);
      if (!target) return "找不到目標指標，生效套用未完成，請管理員手動處理。";
      const next = indicatorStatusAfterCaseEffect(effect, reviewCase.docStatusBefore);
      const patch: Record<string, string> = { status: next.status };
      if (next.lastReviewDate) patch.lastReviewDate = next.lastReviewDate;
      if (next.lastRevisionDate) patch.lastRevisionDate = next.lastRevisionDate;
      // v1.89.61，Q4 A：指標制定核准生效＝狀態改啟用、制定日期＝核准日。
      if (next.createdDate) patch.createdDate = next.createdDate;
      await updateDoc(doc(getFirebaseDb(), "indicators", target.id), patch);
      logAudit(getFirebaseDb(), {
        actor: actorId,
        actorName,
        action:
          effect.type === "review"
            ? "審閱核准生效"
            : effect.type === "abolish"
              ? "廢止核准生效"
              : effect.type === "create"
                ? "制定核准生效"
                : "修訂核准生效",
        targetType: "indicator",
        targetId: target.id,
        detail: `${target.code}｜狀態改為 ${next.status}${next.createdDate ? `，制定日期更新為 ${next.createdDate}` : ""}${next.lastReviewDate ? `，審閱日期更新為 ${next.lastReviewDate}` : ""}${next.lastRevisionDate ? `，修訂日期更新為 ${next.lastRevisionDate}` : ""}`,
      });
      setIndicators((current) =>
        current.map((row) => (row.id === target.id ? { ...row, status: next.status } : row)),
      );
      if (effect.type === "review") return `審閱核准生效：審閱日期已更新為 ${effect.approvedAt}`;
      if (effect.type === "abolish") return "廢止核准生效：指標狀態已改停用（歷史區間資料保留查詢）";
      if (effect.type === "create") return `制定核准生效：指標已列為啟用，制定日期 ${effect.approvedAt}`;
      // v1.89.70（規格 11）：修訂案公告時，修訂日與審閱日同時改成公告日。
      return `修訂核准生效：修訂日期與審閱日期已更新為 ${effect.approvedAt}`;
    }
    const target = docs.find((item) => item.id === effect.targetId);
    if (!target) return "找不到目標文件，生效套用未完成，請管理員手動處理。";
    if (effect.type === "create") {
      // 制定案（v2，Q3）：初版列正式文件、制定日期＝核准日、版號不變；
      // 不可餵給修訂分支（會誤升版），見 reviewCases.applyCreateEffectToDoc。
      const next = {
        ...applyCreateEffectToDoc(target, effect, { id: actorId, name: actorName }),
        ...announceDocPatch(target, reviewCase),
      };
      await saveGuidelineDocVersionSnapshot(next, "初版核准", { id: actorId, name: actorName });
      await saveGuidelineDoc(next, { id: actorId, name: actorName }, "制定核准生效", `${target.code}｜初版列為正式文件 ${target.version}`);
      updateDocLocal(next);
      return `制定核准生效：初版已列為正式文件 ${target.version}`;
    }
    if (effect.type === "review") {
      const next: GuidelineDoc = {
        ...target,
        status: (reviewCase.docStatusBefore || "正式") as GuidelineDoc["status"],
        lastReviewDate: effect.approvedAt,
        ...announceDocPatch(target, reviewCase),
        history: [
          ...target.history,
          { at: new Date().toISOString(), actorId, actorName, action: "審閱核准生效", note: `審閱日期更新為 ${effect.approvedAt}` },
        ],
      };
      await saveGuidelineDoc(next, { id: actorId, name: actorName }, "審閱核准生效", `${target.code}｜審閱日期更新為 ${effect.approvedAt}`);
      updateDocLocal(next);
      return `審閱核准生效：審閱日期已更新為 ${effect.approvedAt}`;
    }
    if (effect.type === "abolish") {
      const next: GuidelineDoc = {
        ...target,
        status: "廢止",
        abolishReason: effect.abolishReason,
        ...announceDocPatch(target, reviewCase),
        history: [
          ...target.history,
          { at: new Date().toISOString(), actorId, actorName, action: "廢止核准生效", note: effect.abolishReason },
        ],
      };
      await saveGuidelineDoc(next, { id: actorId, name: actorName }, "廢止核准生效", `${target.code}｜${effect.abolishReason}`);
      updateDocLocal(next);
      return "廢止核准生效：文件狀態已改廢止";
    }
    // 修訂：以最新內容與舊版快照重算 diff，升小版、列正式文件、寫版本快照。
    const oldSnapshot = effect.revisionOfVersion
      ? await loadGuidelineDocVersionSnapshot(target.id, effect.revisionOfVersion)
      : null;
    const diff = oldSnapshot
      ? diffGuidelineDoc(oldSnapshot, target)
      : [`舊版 ${effect.revisionOfVersion} 的快照不存在，無法比對新舊內容（請確認該版核准時是否已寫入快照）。`];
    const approvedVersion = nextDocumentVersion(effect.revisionOfVersion);
    const next: GuidelineDoc = {
      ...target,
      status: "正式",
      version: approvedVersion,
      revisionOfVersion: "",
      lastRevisionDate: effect.approvedAt,
      // v1.89.70（規格 11）：修訂案公告時，修訂日與審閱日同時改成公告日。
      lastReviewDate: effect.approvedAt,
      revisionDiff: diff.length > 0 ? diff : ["本次修訂無欄位變動（僅重新送審）。"],
      ...announceDocPatch(target, reviewCase),
      history: [
        ...target.history,
        { at: new Date().toISOString(), actorId, actorName, action: `修訂核准，版次 ${effect.revisionOfVersion} → ${approvedVersion}，列為正式文件`, note: `修訂日期與審閱日期更新為 ${effect.approvedAt}` },
      ],
    };
    await saveGuidelineDocVersionSnapshot(next, "修訂核准", { id: actorId, name: actorName });
    await saveGuidelineDoc(next, { id: actorId, name: actorName }, "修訂核准生效", `${target.code}｜版次 ${effect.revisionOfVersion} → ${approvedVersion}`);
    updateDocLocal(next);
    return `修訂核准生效：版次 ${effect.revisionOfVersion} → ${approvedVersion}，已列為正式文件，修訂日期與審閱日期已更新為 ${effect.approvedAt}`;
  };

  /** 退回後恢復文件／指標狀態（修訂退回草稿、審閱／廢止退回提出前狀態）。 */
  const applyReturn = async (reviewCase: ReviewCase): Promise<void> => {
    if (reviewCase.targetKind === "指標") {
      const target = indicators.find((item) => item.id === reviewCase.targetId);
      if (!target) return;
      const status = docStatusAfterCaseReturn(reviewCase);
      await updateDoc(doc(getFirebaseDb(), "indicators", target.id), { status });
      logAudit(getFirebaseDb(), {
        actor: actorId,
        actorName,
        action: "審查表案退回",
        targetType: "indicator",
        targetId: target.id,
        detail: `${target.code}｜指標狀態恢復為 ${status}`,
      });
      setIndicators((current) =>
        current.map((row) => (row.id === target.id ? { ...row, status } : row)),
      );
      return;
    }
    if (reviewCase.targetKind !== "文件") return;
    const target = docs.find((item) => item.id === reviewCase.targetId);
    if (!target) return;
    const next: GuidelineDoc = {
      ...target,
      status: docStatusAfterCaseReturn(reviewCase) as GuidelineDoc["status"],
      history: [
        ...target.history,
        { at: new Date().toISOString(), actorId, actorName, action: "審查表案退回", note: reviewCase.lastReturnReason },
      ],
    };
    await saveGuidelineDoc(next, { id: actorId, name: actorName }, "審查表案退回", `${target.code}｜文件狀態恢復為 ${next.status}`);
    updateDocLocal(next);
  };

  /** 申請人取消進行中的案件；案件結案並將文件／指標狀態還原至提出前快照。 */
  const cancelApplication = async (item: ReviewCase) => {
    const result = cancelReviewCase(item, { id: actorId, name: actorName });
    if (!result.ok || !result.reviewCase) { setError(result.reason); return; }
    const confirmed = window.confirm(
      `確定取消「${item.targetCode} ${item.targetName}」的${item.kind}申請嗎？取消後案件將結束，目標狀態會還原為提出前狀態。`,
    );
    if (!confirmed) return;
    setSaving(true);
    setError("");
    try {
      const originalStatus = item.docStatusBefore;
      let restoredDoc: GuidelineDoc | null = null;
      let restoredIndicator: { id: string; status: string } | null = null;
      if (item.targetKind === "指標") {
        const target = indicators.find((row) => row.id === item.targetId);
        if (target) {
          const status = originalStatus || target.status || "啟用";
          await updateDoc(doc(getFirebaseDb(), "indicators", target.id), { status });
          logAudit(getFirebaseDb(), {
            actor: actorId,
            actorName,
            action: "申請人取消審查表案",
            targetType: "indicator",
            targetId: target.id,
            detail: `${target.code}｜指標狀態恢復為 ${status}`,
          });
          restoredIndicator = { id: target.id, status };
        }
      } else {
        const target = docs.find((row) => row.id === item.targetId);
        if (target) {
          const next: GuidelineDoc = {
            ...target,
            status: (originalStatus || target.status) as GuidelineDoc["status"],
            history: [
              ...target.history,
              { at: new Date().toISOString(), actorId, actorName, action: "申請人取消審查表案", note: `${item.kind}申請取消，文件狀態恢復為 ${originalStatus || target.status}` },
            ],
          };
          await saveGuidelineDoc(next, { id: actorId, name: actorName }, "申請人取消申請", `${target.code}｜文件狀態恢復為 ${next.status}`);
          restoredDoc = next;
        }
      }
      // 先完成目標主檔狀態還原，再將案件標為終態；若主檔寫入失敗，案件仍保留進行中，
      // 申請人可重試，不會出現「已取消但主檔狀態未還原」的假完成狀態。
      await saveReviewCase(
        result.reviewCase,
        { id: actorId, name: actorName },
        "申請人取消申請",
        `${item.targetCode}｜${item.kind}申請已取消`,
      );
      if (restoredIndicator) {
        setIndicators((current) => current.map((row) => row.id === restoredIndicator!.id ? { ...row, status: restoredIndicator!.status } : row));
      }
      if (restoredDoc) updateDocLocal(restoredDoc);
      updateCaseLocal(result.reviewCase);
      setExpandedId("");
      onAction(`已取消申請：${item.targetCode}｜${item.kind}`);
    } catch (cause) {
      setError(toErrorMessage(cause, "取消申請未完整完成；請重新載入確認案件與文件／指標狀態。"));
    } finally {
      setSaving(false);
    }
  };

  const decide = async (item: ReviewCase, decision: "核准" | "退回") => {
    const index = currentCaseStepIndex(item);
    if (index < 0) { setError("目前無待審關卡。"); return; }
    const step = item.approvalSteps[index];
    // v1.89.70（規格 8）：審核通過時意見非必填（退回時必填，由 decideCaseStep
    // 擋下）；公告關是公告動作，不要求意見。
    // 簽名模式（舊案專家關無指派，無法指定人員）：打字簽名，送出日期即簽屬日期。
    // v1.89.55 Q4（專業審查1）：院外專家代寫改由申請人代寫，打字或手寫簽名皆可。
    const signMode = decision === "核准" && reviewAuthMode(step) === "sign";
    if (signMode && !signerName.trim()) {
      setError("本關以簽名／打字方式簽核，請先輸入簽名人姓名。");
      return;
    }
    const result = decideCaseStep(
      item,
      index,
      actor,
      decision,
      decisionNote,
      scopeFor(item),
      signMode ? { name: signerName, method: expertSigDrawn ? "手寫簽名" : "打字簽名" } : undefined,
      // 送關檢查用（D10）：核准時檢查下一關是否已有確定的承接人。
      users,
    );
    if (!result.ok || !result.reviewCase) { setError(result.reason); return; }
    setSaving(true);
    setError("");
    try {
      await saveReviewCase(
        result.reviewCase,
        { id: actorId, name: actorName },
        decision === "核准" ? "審查表核准" : "審查表退回",
        `${item.targetCode}｜第 ${index + 1} 關${decision}${result.effect ? "（全部核准，核准生效）" : ""}`,
      );
      updateCaseLocal(result.reviewCase);
      setDecisionNote("");
      setSignerName("");
      setExpertSigDrawn(false);
      setApproveChecked(false);
      // A2：審核後回到列表，不自動跳下一件（由列表處點選另一件）。
      setExpandedId("");
      if (result.effect) {
        const message = await applyEffect(result.effect, result.reviewCase);
        // v3 公告關核准（Q5 A）：召集人按「公告」後，系統同步公告 KM 與站內公告
        // （KM 以文件主檔記錄，見 announceDocPatch；站內公告見 publishAnnouncement）。
        const announceNote =
          result.reviewCase.announceStatus === "已公告"
            ? await publishAnnouncement(result.reviewCase)
            : "";
        onAction(announceNote ? `${message}；${announceNote}` : message);
      } else if (decision === "退回") {
        await applyReturn(result.reviewCase);
        onAction(
          `第 ${index + 1} 關退回修改（原因：${decisionNote.trim()}），${result.reviewCase.targetKind}狀態已恢復`,
        );
      } else {
        onAction(`第 ${index + 1} 關核准，進下一關`);
      }
    } catch (cause) {
      setError(toErrorMessage(cause, "審核決定儲存失敗，請確認權限與資料庫連線。"));
    } finally {
      setSaving(false);
    }
  };

  /** 退回上一關（D8 語義 (a)）：當前關決定者把案子退給上一關重審，
   * 上一關重置待審、狀態維持審核中；不動文件主檔、不計整案退回次數。 */
  const returnToPrevious = async (item: ReviewCase) => {
    const index = currentCaseStepIndex(item);
    if (index < 0) { setError("目前無待審關卡。"); return; }
    const result = returnCaseStepToPrevious(
      item,
      index,
      actor,
      decisionNote,
      scopeFor(item),
    );
    if (!result.ok || !result.reviewCase) { setError(result.reason); return; }
    setSaving(true);
    setError("");
    try {
      await saveReviewCase(
        result.reviewCase,
        { id: actorId, name: actorName },
        "審查表退回上一關",
        `${item.targetCode}｜第 ${index + 1} 關退回上一關（第 ${index} 關重新審核）`,
      );
      updateCaseLocal(result.reviewCase);
      setDecisionNote("");
      onAction(`已退回上一關：第 ${index} 關重新審核，案件維持審核中`);
    } catch (cause) {
      setError(toErrorMessage(cause, "退回上一關儲存失敗，請確認權限與資料庫連線。"));
    } finally {
      setSaving(false);
    }
  };

  /** 公告同步寫入（v1.89.45 包 C，Q4 C）：站內公告寫 announcements 集合；
   * firestore.rules 已放寬（v1.89.47，Q1 A）：召集人可直接建立站內公告，
   * 不需再經管理員補發；失敗不擋案件（案件本身已核准生效、announceStatus 已公告），
   * 回傳明確提示請管理員補發。KM 以文件主檔 workNotes 記錄（見 announceDocPatch）。 */
  const publishAnnouncement = async (reviewCase: ReviewCase): Promise<string> => {
    const announceDate =
      reviewCase.announcedAt.slice(0, 10) || new Date().toISOString().slice(0, 10);
    const content = buildCaseAnnouncement(reviewCase, announceDate);
    try {
      await setDoc(doc(collection(getFirebaseDb(), "announcements")), {
        ...content,
        createdBy: actorId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        readBy: [],
      });
      return `站內公告已發布（${announceDate}，KM 已記錄於文件主檔）`;
    } catch {
      return `站內公告發布失敗（請管理員補發；KM 已記錄於文件主檔）`;
    }
  };

  /** 目前待審關夾帶檔案的動作標籤（v3 附件契約建議值；未列者沿用關卡角色名）。 */
  const attachActionFor = (step: { role: string }): string => {
    if (step.role === "組員" || step.role === "組員審核" || step.role === "審查員") return "組員審核";
    if (step.role === "組長") return "組長上呈";
    if (step.role === "品管組召集人") return "召集人上呈";
    if (step.role === "專家") return "專家審查";
    if (step.role === "公告") return "公告";
    return step.role;
  };

  /** 回覆者夾帶檔案的動作標籤（依被指定的回覆對象）。 */
  const replyAttachActionFor = (targetKind: ReviewCaseReplyTargetKind): string =>
    targetKind === "申請人" ? "申請人回覆" : targetKind === "組員" ? "組員審核" : "組長上呈";

  /** 目前待審關夾帶檔案（v3 附件契約）：先上傳 Storage，再以 addCaseAttachment
   * 寫入案件（與核准／退回決定分開存，決定本身不受附件影響）。 */
  const uploadCurrentStepAttachment = async (item: ReviewCase) => {
    if (!attachFile) return;
    const index = currentCaseStepIndex(item);
    const step = index >= 0 ? item.approvalSteps[index] : null;
    const action = step ? attachActionFor(step) : "提出";
    setAttaching(true);
    setError("");
    try {
      const uploaded = await uploadReviewAttachment(attachFile, item.id);
      const result = addCaseAttachment(
        item,
        {
          fileName: uploaded.fileName,
          fileUrl: uploaded.fileUrl,
          driveFileId: uploaded.driveFileId,
          stepIndex: index,
          action,
          size: uploaded.size,
          mimeType: uploaded.mimeType,
        },
        { id: actorId, name: actorName },
      );
      if (!result.ok || !result.reviewCase) {
        setError(result.reason);
        return;
      }
      await saveReviewCase(
        result.reviewCase,
        { id: actorId, name: actorName },
        "加入附件",
        `${item.targetCode}｜加入附件「${uploaded.fileName}」（${action}）`,
      );
      updateCaseLocal(result.reviewCase);
      setAttachFile(null);
      onAction(`附件「${uploaded.fileName}」已上傳（${action}）`);
    } catch (cause) {
      setError(
        toErrorMessage(
          cause,
          "附件上傳失敗：請確認檔案未超過 10MB、網路連線正常，且 Google Drive 附件服務已設定完成。",
        ),
      );
    } finally {
      setAttaching(false);
    }
  };

  /** 要求修改（v3 回覆循環，Q8／Q9 B）：目前待審關的決定者指定回覆對象，
   * 案件改「待回覆」，不改任何關卡決定、不計整案退回。
   * v1.89.47（Q5 A）：審核意見即要求修改原因（與核准共用同一欄審核意見，
   * 通過與要求修改都要留）；送出後回到列表，不自動跳下一件。 */
  const requestRevision = async (item: ReviewCase) => {
    const index = currentCaseStepIndex(item);
    if (index < 0) {
      setError("目前無待審關卡。");
      return;
    }
    if (!decisionNote.trim()) {
      setError("要求修改時請填寫審核意見（通過與要求修改皆須留下審核意見）。");
      return;
    }
    const result = requestCaseRevision(
      item,
      index,
      actor,
      revisionTarget,
      decisionNote,
      scopeFor(item),
    );
    if (!result.ok || !result.reviewCase) {
      setError(result.reason);
      return;
    }
    setSaving(true);
    setError("");
    try {
      await saveReviewCase(
        result.reviewCase,
        { id: actorId, name: actorName },
        "要求修改",
        `${item.targetCode}｜第 ${index + 1} 關要求修改，請${revisionTarget}回覆`,
      );
      updateCaseLocal(result.reviewCase);
      setDecisionNote("");
      setApproveChecked(false);
      // A2：要求修改後回到列表，不自動跳下一件（由列表處點選另一件）。
      setExpandedId("");
      onAction(
        `已要求修改：請${result.reviewCase.replyPending?.targetKind} ${result.reviewCase.replyPending?.targetName} 回覆`,
      );
    } catch (cause) {
      setError(toErrorMessage(cause, "要求修改儲存失敗，請確認權限與資料庫連線。"));
    } finally {
      setSaving(false);
    }
  };

  /** 提交回覆（v3 回覆循環，Q9 B）：只限被指定的回覆者（或管理員）；
   * 有夾帶檔案時先上傳（動作依回覆對象），再與回覆說明一次存入。 */
  const submitReply = async (item: ReviewCase) => {
    const pending = item.replyPending;
    if (!pending) {
      setError("目前沒有待回覆事項。");
      return;
    }
    let next = item;
    if (replyFile) {
      try {
        const uploaded = await uploadReviewAttachment(replyFile, item.id);
        const added = addCaseAttachment(
          next,
          {
            fileName: uploaded.fileName,
            fileUrl: uploaded.fileUrl,
            driveFileId: uploaded.driveFileId,
            stepIndex: pending.returnStepIndex,
            action: replyAttachActionFor(pending.targetKind),
            size: uploaded.size,
            mimeType: uploaded.mimeType,
          },
          { id: actorId, name: actorName },
        );
        if (!added.ok || !added.reviewCase) {
          setError(added.reason);
          return;
        }
        next = added.reviewCase;
      } catch (cause) {
        setError(
          toErrorMessage(
            cause,
            "附件上傳失敗：請確認檔案未超過 10MB、網路連線正常，且 Google Drive 附件服務已設定完成。",
          ),
        );
        return;
      }
    }
    const result = submitCaseReply(next, { id: actorId, name: actorName, isAdmin }, replyNote);
    if (!result.ok || !result.reviewCase) {
      setError(result.reason);
      return;
    }
    setSaving(true);
    setError("");
    try {
      await saveReviewCase(
        result.reviewCase,
        { id: actorId, name: actorName },
        "提交回覆",
        `${item.targetCode}｜${pending.targetKind} ${pending.targetName} 回覆（第 ${pending.round} 輪），回到「${pending.returnStepRole}」關重審`,
      );
      updateCaseLocal(result.reviewCase);
      setReplyNote("");
      setReplyFile(null);
      // A2：回覆後回到列表，不自動跳下一件（由列表處點選另一件）。
      setExpandedId("");
      onAction(`已回覆（第 ${pending.round} 輪），回到「${pending.returnStepRole}」關重審`);
    } catch (cause) {
      setError(toErrorMessage(cause, "回覆儲存失敗，請確認權限與資料庫連線。"));
    } finally {
      setSaving(false);
    }
  };

  /** 進度查詢 modal 內「開審查表」：切到該案所屬子頁並展開 wizard。 */
  const openCaseInTab = (item: ReviewCase) => {
    const placement = classifyReviewCaseForTabs(item, actor, scopeFor(item));
    setSubTab(
      placement.assign ? "assign" : placement.review ? "review" : placement.reply ? "reply" : "progress",
    );
    setProgressModalCase(null);
    setHighlightedCaseId(item.id);
    expandWizard(item);
    window.setTimeout(() => {
      document
        .querySelector(`[data-case-id="${CSS.escape(item.id)}"]`)
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 50);
  };

  const assignReviewer = async (item: ReviewCase) => {
    const member = users.find((user) => user.staffId === assignMemberId);
    if (!member) { setError("請先選一位組員。"); return; }
    // v1.89.70：目前待審關為派工關時，assignCaseReviewer 走派工關執行
    // （派工關記核准、下一關組員關鎖定被指派者，直接進下一關）。
    const isDispatch = isDispatchStep(item.approvalSteps[currentCaseStepIndex(item)]);
    const result = assignCaseReviewer(item, { id: actorId, name: actorName }, { id: member.staffId, name: member.name }, users);
    if (!result.ok || !result.reviewCase) { setError(result.reason); return; }
    setSaving(true);
    setError("");
    try {
      await saveReviewCase(
        result.reviewCase,
        { id: actorId, name: actorName },
        isDispatch ? "組長派工" : "組長指派審查員",
        isDispatch
          ? `${item.targetCode}｜派工給 ${member.name}（${member.staffId}），組員審核關已鎖定該人`
          : `${item.targetCode}｜指派 ${member.name}（${member.staffId}），案件進入審核中`,
      );
      updateCaseLocal(result.reviewCase);
      setAssignMemberId("");
      // A2：派工後回到列表，不自動跳下一件（由列表處點選另一件）。
      setExpandedId("");
      onAction(
        isDispatch
          ? `已完成派工：指派 ${member.name} 為組員審核，進下一關`
          : `已指派審查員 ${member.name}，案件進入審核中`,
      );
    } catch (cause) {
      setError(toErrorMessage(cause, "指派儲存失敗，請確認權限與資料庫連線。"));
    } finally {
      setSaving(false);
    }
  };

  /** 送組長（v2，Q1）：提出人或管理員在「待完成內容」時送出，模型先以
   * isReviewFormReadyForLeader 判定內容完成（未完成硬擋，列出未完成項目）。 */
  const submitToLeader = async (item: ReviewCase) => {
    const readiness = caseReadiness(item);
    const result = submitCaseToLeader(
      item,
      { id: actorId, name: actorName, isAdmin },
      { ready: readiness.ready, reasons: readiness.reasons },
    );
    if (!result.ok || !result.reviewCase) { setError(result.reason); return; }
    setSaving(true);
    setError("");
    try {
      await saveReviewCase(result.reviewCase, { id: actorId, name: actorName }, "送組長", `${item.targetCode}｜審查表內容已完成，送組長分派組員`);
      updateCaseLocal(result.reviewCase);
      onAction(
        item.flowVersion === "v4" || item.flowVersion === "v3"
          ? "已送出：開始專家審查"
          : "已送組長：待負責小組組長分派組員審核",
      );
    } catch (cause) {
      setError(toErrorMessage(cause, "送組長儲存失敗，請確認權限與資料庫連線。"));
    } finally {
      setSaving(false);
    }
  };

  /** 廢止案組長送行政審查（v2，Q3）：廢止案不經組員審核，組長直接送行政三關。 */
  const sendAbolishToAdmin = async (item: ReviewCase) => {
    const result = startAbolishAdminReview(item, { id: actorId, name: actorName, isAdmin });
    if (!result.ok || !result.reviewCase) { setError(result.reason); return; }
    setSaving(true);
    setError("");
    try {
      await saveReviewCase(result.reviewCase, { id: actorId, name: actorName }, "組長送行政審查", `${item.targetCode}｜廢止案直接進行政審查（${item.flowVersion === "v4" ? "組長→副召集人→召集人→公告" : item.flowVersion === "v3" ? "組長→召集人→副主任→公告" : "執行幹事→召集人→副主任"}）`);
      updateCaseLocal(result.reviewCase);
      // A2：派工（收案）後回到列表，不自動跳下一件（由列表處點選另一件）。
      setExpandedId("");
      onAction(
        item.flowVersion === "v4"
          ? "廢止案已送行政審查：組長→副召集人→召集人→公告"
          : item.flowVersion === "v3"
            ? "廢止案已送行政審查：組長→召集人→副主任→公告"
            : "廢止案已送行政審查：執行幹事→召集人→副主任",
      );
    } catch (cause) {
      setError(toErrorMessage(cause, "送行政審查儲存失敗，請確認權限與資料庫連線。"));
    } finally {
      setSaving(false);
    }
  };

  /** 手動指定當前關承接人（D9 預設值）：管理員／執行幹事／組長可改某一關承接人，
   * 只在該關待審時可改；改動留 history／稽核（沿用 assignCaseStepAssignee）。 */
  const assignStepAssignee = async (item: ReviewCase) => {
    const index = currentCaseStepIndex(item);
    if (index < 0) { setError("目前無待審關卡。"); return; }
    const result = assignCaseStepAssignee(item, index, stepAssignId, stepAssignName, { id: actorId, name: actorName });
    if (!result.ok || !result.reviewCase) { setError(result.reason); return; }
    setSaving(true);
    setError("");
    try {
      await saveReviewCase(result.reviewCase, { id: actorId, name: actorName }, "指派審查人", `${item.targetCode}｜第 ${index + 1} 關指派 ${stepAssignName.trim()}`);
      updateCaseLocal(result.reviewCase);
      setStepAssignId("");
      setStepAssignName("");
      onAction(`第 ${index + 1} 關已指派 ${stepAssignName.trim()}`);
    } catch (cause) {
      setError(toErrorMessage(cause, "指派儲存失敗，請確認權限與資料庫連線。"));
    } finally {
      setSaving(false);
    }
  };

  /** 確認事項草稿切換（v1.89.47：只剩勾選，不再有「本案不適用」；儲存前只改本地，進度即時更新）。 */
  const toggleChecklist = (id: string) => {
    setChecklistDraft((current) => {
      const row = current.find((entry) => entry.id === id);
      if (!row) {
        return [...current, { id, checked: true, notApplicable: false }];
      }
      return current.map((entry) =>
        entry.id === id ? { ...entry, checked: !entry.checked } : entry,
      );
    });
  };

  /** v4：確認事項「不適用」切換（非必要項目可勾；必要項目由模型判定不採計）。
   * v1.89.75：父項切不適用時全部子項跟著變（共用 toggleChecklistNotApplicable，
   * 與提案 Modal 同一行為）；取消時子項恢復未勾選、未不適用。 */
  const toggleNotApplicable = (id: string, items: ReviewFormCheckItem[]) => {
    setChecklistDraft((current) => toggleChecklistNotApplicable(items, current, id));
  };

  /** 列級簽名欄草稿更新（v1.89.60）：以簽名欄 id 為鍵；無該筆時新增一筆空骨架。 */
  const updateSigField = (fieldId: string, patch: Partial<ReviewFormSignatureState>) => {
    setSigFieldDraft((current) => {
      const row = current.find((entry) => entry.fieldId === fieldId);
      if (!row) {
        return [...current, { fieldId, signerName: "", signedAt: "", imageDataUrl: "", ...patch }];
      }
      return current.map((entry) =>
        entry.fieldId === fieldId ? { ...entry, ...patch } : entry,
      );
    });
  };

  /** 列級簽名欄清除（v1.89.60）：整筆移除（進度退回未完成；儲存時不寫入該筆）。 */
  const clearSigField = (fieldId: string) => {
    setSigFieldDraft((current) => current.filter((entry) => entry.fieldId !== fieldId));
    setSigFieldEditing((current) => current.filter((id) => id !== fieldId));
  };

  /**
   * 儲存申請內容（提交後編輯，第 1 關，D1 五欄全開／D2 沿用 canEditForm）。
   * 修訂 diff 處理（C1）：核准生效時 applyEffect 會以「文件主檔最新內容」與
   * 舊版快照重算 diff——但它比的是文件主檔的修訂摘要，不是案內修訂內容，
   * 所以修訂內容有改時，須同步把文件主檔 revisionSummary 改為新內容，
   * 並先以新內容重算案內 revisionDiff，核准時的 diff 才會與編輯後內容一致。
   * 廢止理由則由 effect 帶進核准套用，不需同步主檔。
   */
  const saveSubmission = async (item: ReviewCase) => {
    const result = updateReviewCaseSubmission(
      item,
      { ...submissionDraft },
      { id: actorId, name: actorName, isAdmin },
    );
    if (!result.ok || !result.reviewCase) { setError(result.reason); return; }
    let nextCase = result.reviewCase;
    const revisionChanged =
      item.kind === "修訂" && submissionDraft.revisionContent.trim() !== item.revisionContent;
    const targetDoc =
      item.targetKind === "文件" ? docs.find((row) => row.id === item.targetId) : undefined;
    if (revisionChanged && targetDoc) {
      const updatedDoc: GuidelineDoc = {
        ...targetDoc,
        revisionSummary: submissionDraft.revisionContent.trim(),
      };
      const oldSnapshot = item.revisionOfVersion
        ? await loadGuidelineDocVersionSnapshot(targetDoc.id, item.revisionOfVersion)
        : null;
      nextCase = {
        ...nextCase,
        revisionDiff: oldSnapshot
          ? diffGuidelineDoc(oldSnapshot, updatedDoc)
          : [`舊版 ${item.revisionOfVersion} 的快照不存在，無法比對新舊內容（請確認該版核准時是否已寫入快照）。`],
      };
    }
    setSaving(true);
    setError("");
    try {
      await saveReviewCase(
        nextCase,
        { id: actorId, name: actorName },
        "更新審查表申請內容",
        `${item.targetCode}｜申請內容已更新`,
      );
      updateCaseLocal(nextCase);
      setSubmissionDraft({
        revisionContent: nextCase.revisionContent,
        submitNote: nextCase.submitNote,
        abolishReason: nextCase.abolishReason,
        impactScope: nextCase.impactScope,
        alternativeDoc: nextCase.alternativeDoc,
      });
      let message = "審查表申請內容已儲存";
      if (revisionChanged && targetDoc) {
        try {
          const updatedDoc: GuidelineDoc = {
            ...targetDoc,
            revisionSummary: submissionDraft.revisionContent.trim(),
          };
          await saveGuidelineDoc(updatedDoc, { id: actorId, name: actorName }, "更新審查表申請內容", `${targetDoc.code}｜修訂摘要已同步更新`);
          updateDocLocal(updatedDoc);
          message += "（修訂對照已同步重算）";
        } catch {
          message += "（注意：文件主檔修訂摘要同步失敗，核准時修訂對照可能與新內容不一致，請管理員確認）";
        }
      }
      onAction(message);
    } catch (cause) {
      setError(toErrorMessage(cause, "申請內容儲存失敗，請確認權限與資料庫連線。"));
    } finally {
      setSaving(false);
    }
  };

  const saveChecklist = async (item: ReviewCase) => {
    // 列級簽名欄（v1.89.60）：有圖者須填簽名人姓名，否則擋下（模型層亦擋）。
    const { fields: wizardFields } = wizardContextFor(item);
    for (const field of wizardFields) {
      for (const sigField of field.signatureFields ?? []) {
        const state = sigFieldDraft.find((entry) => entry.fieldId === sigField.id);
        if (state && state.imageDataUrl.trim() && !state.signerName.trim()) {
          setError(`「${sigField.title}」已有簽名圖，請填寫簽名人姓名後再儲存。`);
          return;
        }
      }
    }
    const result = updateReviewFormState(
      item,
      { formChecklist: checklistDraft, formSignatures: sigFieldDraft },
      { id: actorId, name: actorName },
    );
    if (!result.ok || !result.reviewCase) { setError(result.reason); return; }
    setSaving(true);
    setError("");
    try {
      await saveReviewCase(
        result.reviewCase,
        { id: actorId, name: actorName },
        "更新審核表確認事項",
        `${item.targetCode}｜確認事項已更新`,
      );
      updateCaseLocal(result.reviewCase);
      onAction("審核表確認事項已儲存");
    } catch (cause) {
      setError(toErrorMessage(cause, "確認事項儲存失敗，請確認權限與資料庫連線。"));
    } finally {
      setSaving(false);
    }
  };

  const savePublicSignature = async (item: ReviewCase) => {
    const sig = publicSigDraft;
    if (!sig) { setError("請先填寫民眾簽名資料。"); return; }
    // 手寫有畫、打字有姓名擇一；手寫時簽名人預設為閱讀民眾本人。
    const signer = sig.signerName.trim() || (sigDrawn ? sig.readerName.trim() : "");
    const result = updateReviewFormState(
      item,
      {
        publicSignature: {
          ...sig,
          signerName: signer,
          method: sigDrawn ? "手寫" : "打字",
        } as ReviewCasePublicSignature,
      },
      { id: actorId, name: actorName },
    );
    if (!result.ok || !result.reviewCase) { setError(result.reason); return; }
    setSaving(true);
    setError("");
    try {
      await saveReviewCase(
        result.reviewCase,
        { id: actorId, name: actorName },
        "更新民眾簽名",
        `${item.targetCode}｜民眾簽名已更新（簽屬日 ${result.reviewCase.publicSignature?.signedAt ?? ""}）`,
      );
      updateCaseLocal(result.reviewCase);
      setPublicSigDraft(
        result.reviewCase.publicSignature ? { ...result.reviewCase.publicSignature } : null,
      );
      onAction(`民眾簽名已儲存（簽屬日 ${result.reviewCase.publicSignature?.signedAt ?? ""}）`);
    } catch (cause) {
      setError(toErrorMessage(cause, "民眾簽名儲存失敗，請確認權限與資料庫連線。"));
    } finally {
      setSaving(false);
    }
  };

  const clearPublicSignature = async (item: ReviewCase) => {
    const result = updateReviewFormState(
      item,
      { publicSignature: null },
      { id: actorId, name: actorName },
    );
    if (!result.ok || !result.reviewCase) { setError(result.reason); return; }
    setSaving(true);
    setError("");
    try {
      await saveReviewCase(
        result.reviewCase,
        { id: actorId, name: actorName },
        "清除民眾簽名",
        `${item.targetCode}｜民眾簽名已清除`,
      );
      updateCaseLocal(result.reviewCase);
      setPublicSigDraft(null);
      setSigDrawn(false);
      onAction("民眾簽名已清除");
    } catch (cause) {
      setError(toErrorMessage(cause, "民眾簽名清除失敗，請確認權限與資料庫連線。"));
    } finally {
      setSaving(false);
    }
  };

  /**
   * 審核表逐關 wizard（示意圖 shen-he-biao-shi-yi-tu）：
   * 總進度條＋六關導覽，一次只顯示一關；不適用的關卡／欄位不計入進度。
   * 關卡內容跟著類別走（模板見 reviewFormWizard.ts）；專業／行政關卡取自案內
   * approvalSteps 快照（提出時依該子類流程建出），不寫死 Word 流程。
   * 表尾「護理標準組制定」行全站不呈現（程式內本無此行，此處亦不加）。
   */
  const renderWizard = (item: ReviewCase) => {
    const scope = scopeFor(item);
    const index = currentCaseStepIndex(item);
    const currentStep = index >= 0 ? item.approvalSteps[index] : null;
    const gate = currentStep ? canDecideCaseStep(item, index, actor, scope) : null;
    const isLeader = item.leaderIds.includes(actorId);
    const members = item.reviewWorkGroupId ? findWorkGroupMembers(users, item.reviewWorkGroupId) : [];
    const isV2 = item.flowVersion === "v2";
    const isV4 = item.flowVersion === "v4";
    const { category, subCategory, template, formFields, fields } =
      wizardContextFor(item);
    const progress = computeWizardProgress({
      reviewCase: item,
      template,
      fields,
      checklist: checklistDraft,
      publicSignature: publicSigDraft,
      formSignatures: sigFieldDraft,
      subCategory,
    });
    // 送組長判定（Q1）：適用內容關皆 100% 才算完成；廢止案只看廢止理由。
    // v2／v3／v4 皆在「待完成內容」時顯示（v4 為五關：申請／確認）。
    const readiness =
      (isV2 || item.flowVersion === "v3" || isV4) && item.status === "待完成內容"
        ? isReviewFormReadyForLeader(item, { template, fields, subCategory })
        : null;
    const canEditForm =
      (actorId === item.submittedBy || isAdmin) &&
      (item.status === "待指派" || item.status === "待完成內容" || item.status === "待組長分派" || item.status === "審核中");
    // 手動指定某一關承接人（D9 預設值）：組長／管理員／執行幹事。
    const canAssignStep = canEdit || item.leaderIds.includes(actorId);
    const activeProgress = progress.steps[wizardStep] ?? progress.steps[0];
    const panelClass = (stepIndex: number) =>
      `review-wizard-panel${wizardStep === stepIndex ? "" : " hidden"}`;
    const stepStatusText = (stepIndex: number) => {
      const step = progress.steps[stepIndex];
      if (!step) return "";
      if (step.id === "publish") {
        // 公告前不得顯示「已公告」：以案內 announceStatus 為準（公告關核准時才改已公告），
        // 不以「核准生效」推斷（舊流程 v1／v2 無公告關）。
        return item.announceStatus === "已公告"
          ? "✓ 已公告"
          : progress.publishable
            ? "可公告"
            : "待完成";
      }
      if (step.pct === null) return "不適用・不計入進度";
      return step.pct >= 100 ? "✓ 已完成" : `${step.pct}%・${step.detail}`;
    };
    const draftById = new Map(checklistDraft.map((row) => [row.id, row]));
    const sigFieldById = new Map(sigFieldDraft.map((row) => [row.fieldId, row]));
    const checklistGroups: { group: string; items: ReviewFormCheckItem[] }[] = [];
    for (const field of fields) {
      const found = checklistGroups.find((entry) => entry.group === field.group);
      if (found) found.items.push(field);
      else checklistGroups.push({ group: field.group, items: [field] });
    }
    const sig: PublicSignatureState = publicSigDraft ?? {
      readerName: "",
      readDate: "",
      contentUnderstood: false,
      wordingUnderstood: false,
      signerName: "",
      method: "打字",
      signedAt: "",
    };
    const professionalRows = item.approvalSteps.filter((step) => step.phase === "專業審查");
    const professionalDone =
      professionalRows.length > 0 &&
      professionalRows.every((step) => step.decision === "核准");

    const renderPhasePanel = (phase: "專業審查" | "行政審查", roles?: string[]) => {
      const rows = item.approvalSteps
        .map((step, stepIndex) => ({ step, stepIndex }))
        .filter(({ step }) => step.phase === phase && (!roles || roles.includes(step.role)));
      return (
        <>
          <p className="settings-note">
            {phase === "專業審查"
              ? "專業審查在前：關卡依該子類專屬流程，逐關由該關角色簽核，不能跳關。"
              : "行政審查在後：專業審查全部完成才開放。"}
            簽核方式分兩種：有指定人員者由該人員登入後按確認完成簽核；
            無法指定人員者（如醫師等外部專家）以打字簽名方式簽核，送出日期即為簽屬日期。
          </p>
          {rows.length === 0 ? (
            <p className="muted-text">本案此段無關卡：不列入流程進度追蹤、不計入完成度。</p>
          ) : (
            <div className="capa-approval-list">
              {rows.map(({ step, stepIndex }) => {
                const mode = reviewAuthMode(step);
                // 各關審核後簽章欄：依案內快照 stepSignatures（缺設定＝顯示）。
                const showStepSignature =
                  formFields.stepSignatures[`${step.phase}／${step.role}`] !== false;
                return (
                  <div className="capa-approval-row" key={`${step.phase}-${step.role}-${stepIndex}`}>
                    <span
                      className={`approval-dot ${step.decision === "核准" ? "approved" : step.decision === "退回" ? "rejected" : ""}`}
                    >
                      {step.decision === "核准" ? "✓" : stepIndex + 1}
                    </span>
                    <div>
                      <b>
                        {formatCaseStepName(step, stepIndex)}
                        {step.assigneeName ? `（${maskName(step.assigneeName)}${step.assigneeExternal ? "・院外" : ""}）` : ""}
                      </b>
                      <small>
                        {step.decision}
                        {showStepSignature && step.decidedBy ? ` · ${maskName(step.decidedBy)}` : ""}
                        {showStepSignature && step.decidedAt ? ` · 簽屬日 ${step.decidedAt.slice(0, 10)}` : ""}
                        {step.note ? ` · ${step.note}` : ""}
                        {step.assigneeExternal && step.assigneeQualification ? ` · ${step.assigneeQualification}` : ""}
                        {step.assigneeExternal && step.assigneeAffiliation ? ` · ${step.assigneeAffiliation}` : ""}
                      </small>
                      <small>
                        <span className={`review-wizard-auth-badge ${mode}`}>
                          {mode === "login"
                            ? "指定人員・登入後確認"
                            : "無法指定人員・簽名／打字"}
                        </span>
                      </small>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {(item.status === "待指派" || item.status === "待組長分派") && phase === "專業審查" && (!roles || roles.includes("專家")) && (
            <>
              {(isV2 || isV4) && item.kind === "廢止" ? (
                (isLeader || isAdmin) ? (
                  <>
                    <p className="settings-note">
                      廢止案不經組員審核：組長確認後直接送行政審查（{isV4 ? "組長→副召集人→召集人→公告" : isV2 ? "執行幹事→召集人→副主任" : "組長→召集人→副主任→公告"}）。
                    </p>
                    <div className="approval-actions">
                      <button
                        type="button"
                        className="button button-primary"
                        onClick={() => void sendAbolishToAdmin(item)}
                        disabled={saving}
                      >
                        送行政審查
                      </button>
                    </div>
                  </>
                ) : (
                  <p className="capa-warning-inline">
                    待組長直接送行政審查（組長：
                    {item.leaderNames.length > 0
                      ? item.leaderNames.map(maskName).join("、")
                      : "尚未指派組長"}
                    ）。
                  </p>
                )
              ) : (isLeader || isAdmin) ? (
                <>
                  <p className="settings-note">
                    {isV2 ? "組長分派：" : "組長收案："}指派一位組員任審查員（一次一位，同一案一人一角），指派完成案件進入審核中。
                  </p>
                  {members.length === 0 ? (
                    <p className="capa-warning-inline">
                      此案未綁定工作小組或小組尚無組員，請先到文件管理補綁定負責審核工作小組。
                    </p>
                  ) : (
                    <div className="approval-actions">
                      <select
                        className="text-input"
                        value={assignMemberId}
                        onChange={(event) => setAssignMemberId(event.target.value)}
                        aria-label="指派組員"
                      >
                        <option value="">（請選組員）</option>
                        {members.map((member) => (
                          <option key={member.staffId} value={member.staffId}>
                            {member.name}（{member.staffId}）
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="button button-primary"
                        onClick={() => void assignReviewer(item)}
                        disabled={saving || !assignMemberId}
                      >
                        指派審查員
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <p className="capa-warning-inline">
                  {isV2 ? "待組長分派審查員（組長：" : "待組長收案指派審查員（組長："}
                  {item.leaderNames.length > 0
                    ? item.leaderNames.map(maskName).join("、")
                    : "尚未指派組長"}
                  ）。
                </p>
              )}
            </>
          )}
          {phase === "行政審查" && !professionalDone && item.status === "審核中" && (
            <p className="capa-warning-inline">專業審查尚未全部完成，不開放行政審查。</p>
          )}
          {item.status === "審核中" && currentStep && currentStep.phase === phase && (!roles || roles.includes(currentStep.role)) && (
            <>
              {/* v1.89.48：具名院外專家（有姓名、無職編）不顯示此框——該關走簽名／代寫，不需再指定職編。 */}
              {!currentStep.assigneeId && !currentStep.assigneeName && canAssignStep && (
                <>
                  <p className="settings-note">
                    目前第 {index + 1} 關（{currentStep.role}）尚未指定承接人：管理員／執行幹事／組長可在此手動指定一位承接人（職編＋姓名），指定後只認該人審核。
                  </p>
                  <div className="approval-actions">
                    <input
                      className="text-input"
                      value={stepAssignId}
                      onChange={(event) => setStepAssignId(event.target.value)}
                      placeholder="承接人職編"
                      aria-label="承接人職編"
                    />
                    <input
                      className="text-input"
                      value={stepAssignName}
                      onChange={(event) => setStepAssignName(event.target.value)}
                      placeholder="承接人姓名"
                      aria-label="承接人姓名"
                    />
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() => void assignStepAssignee(item)}
                      disabled={saving}
                    >
                      指定承接人
                    </button>
                  </div>
                </>
              )}
              {isDispatchStep(currentStep) && gate?.ok ? (
                <>
                  {/* v1.89.70（規格 7）：派工關——負責人（組長）從該類負責工作
                   * 小組的全部成員中選一人，儲存後完成派工、直接進下一關；
                   * 下一關組員審核關的負責人鎖定派工指定的那一人，不能再換。
                   * 派工關不需留意見、不需夾帶檔案。 */}
                  <p className="settings-note">
                    派工關：請從負責工作小組的全部成員中選一位組員，儲存後完成派工、
                    直接進下一關（組員審核關）。下一關的負責人鎖定為被指派者，不能再換。
                  </p>
                  {members.length === 0 ? (
                    <p className="capa-warning-inline">
                      此案未綁定工作小組或小組尚無組員，請先到文件管理補綁定負責審核工作小組。
                    </p>
                  ) : (
                    <div className="approval-actions">
                      <select
                        className="text-input"
                        value={assignMemberId}
                        onChange={(event) => setAssignMemberId(event.target.value)}
                        aria-label="派工：選被派工人員"
                      >
                        <option value="">（請選被派工人員）</option>
                        {members.map((member) => (
                          <option key={member.staffId} value={member.staffId}>
                            {member.name}（{member.staffId}）
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="button button-primary"
                        onClick={() => void assignReviewer(item)}
                        disabled={saving || !assignMemberId}
                      >
                        完成派工
                      </button>
                    </div>
                  )}
                </>
              ) : gate?.ok ? (
                <>
                  {reviewAuthMode(currentStep) === "sign" && (
                    <>
                      <label className="form-field">
                        打字簽名（簽名人姓名，必填）
                        <input
                          className="text-input"
                          value={signerName}
                          onChange={(event) => setSignerName(event.target.value)}
                          placeholder="打字簽名：輸入審查者姓名"
                          aria-label="打字簽名"
                        />
                      </label>
                      <label className="form-field">
                        手寫簽名（與打字擇一）
                        <SignaturePad
                          onDrawn={() => setExpertSigDrawn(true)}
                          onClear={() => setExpertSigDrawn(false)}
                        />
                      </label>
                      <p className="settings-note">
                        本關審查者無法在系統預先指定（如醫師、院外專家），以簽名方式簽核：
                        打字輸入審查者姓名，或手寫簽名皆可。院外專家無職編時，由申請人
                        代寫（簽名人為專家本人，系統記錄代寫經手人）。
                        送出日期即為簽屬日期，送出後系統自動帶入當日日期，不需另填簽名日期。
                      </p>
                    </>
                  )}
                  <label className="form-field">
                    夾帶檔案（{attachActionFor(currentStep)}，可空，單檔上限 10MB）
                    <input
                      type="file"
                      onChange={(event) => setAttachFile(event.target.files?.[0] ?? null)}
                      aria-label="夾帶檔案"
                    />
                  </label>
                  {attachFile && (
                    <div className="capa-action-bar">
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={() => void uploadCurrentStepAttachment(item)}
                        disabled={saving || attaching}
                      >
                        {attaching ? "上傳中…" : `上傳附件（${attachFile.name}）`}
                      </button>
                    </div>
                  )}
                  <label className="form-field">
                    審核意見（通過時非必填、退回時必填）
                    <textarea
                      className="text-input"
                      value={decisionNote}
                      onChange={(event) => setDecisionNote(event.target.value)}
                      placeholder="請填寫審核意見：通過可不填；要求修改請寫具體修改項目（即要求修改原因）；退回／退回上一關時請填寫具體原因"
                    />
                  </label>
                  {!isAnnounceStep(currentStep) && (
                    <label className="form-field">
                      <input
                        type="checkbox"
                        checked={approveChecked}
                        onChange={(event) => {
                          setApproveChecked(event.target.checked);
                          if (!event.target.checked) {
                            setRevisionTarget(REPLY_TARGETS_BY_ROLE[currentStep.role]?.[0] ?? "申請人");
                          }
                        }}
                      />{" "}
                      審核通過（勾選後送往下一關；未勾選則走要求修改／回覆流程）
                    </label>
                  )}
                  <div className="capa-action-bar">
                    {index > 0 && (
                      <button
                        type="button"
                        className="button button-outline"
                        onClick={() => void returnToPrevious(item)}
                        disabled={saving}
                        title="把案子退給上一關重審（上一關重置待審，案件維持審核中；與「退回修改」退整案不同）"
                      >
                        退回上一關
                      </button>
                    )}
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() => void decide(item, "退回")}
                      disabled={saving}
                    >
                      退回並結案
                    </button>
                    {(approveChecked || isAnnounceStep(currentStep)) && (
                      <button
                        type="button"
                        className="button button-primary"
                        onClick={() => void decide(item, "核准")}
                        disabled={saving}
                        title={isAnnounceStep(currentStep) ? "" : "請先勾選「審核通過」"}
                      >
                        {isAnnounceStep(currentStep)
                          ? "公告（最後一關：公告並生效）"
                          : index === item.approvalSteps.length - 1
                            ? "核准（最後一關：核准生效）"
                            : "核准，進下一關"}
                      </button>
                    )}
                  </div>
                  {!approveChecked &&
                    !isAnnounceStep(currentStep) &&
                    REPLY_TARGETS_BY_ROLE[currentStep.role] && (
                      <div>
                        <label className="form-field">
                          指定回覆對象
                          <select
                            className="text-input"
                            value={revisionTarget}
                            onChange={(event) =>
                              setRevisionTarget(event.target.value as ReviewCaseReplyTargetKind)
                            }
                            aria-label="指定回覆對象"
                          >
                            {REPLY_TARGETS_BY_ROLE[currentStep.role].map((target) => (
                              <option key={target} value={target}>
                                {target}
                              </option>
                            ))}
                          </select>
                        </label>
                        <div className="capa-action-bar">
                          <button
                            type="button"
                            className="button button-primary"
                            onClick={() => void requestRevision(item)}
                            disabled={saving || !decisionNote.trim()}
                            title="未勾選「審核通過」時走要求修改／回覆流程：上方審核意見即為要求修改原因"
                          >
                            {revisionTarget === "申請人" ? "退回申請人（待回覆）" : `要求${revisionTarget}回覆`}
                          </button>
                        </div>
                        <p className="settings-note">
                          未勾選「審核通過」時走要求修改／回覆流程：上方審核意見即為要求修改原因，
                          送出後案件改為「待回覆」，被指定者回覆後回到同一關、同一負責人重審
                          （專家1退回回專家1，餘類推）；原關卡決定不變、不計整案退回。
                        </p>
                      </div>
                    )}
                </>
              ) : (
                <p className="capa-warning-inline">
                  目前{formatCaseStepName(currentStep, index)}待審：
                  {gate?.reason ?? ""}
                </p>
              )}
            </>
          )}
        </>
      );
    };

    // v4 Q1：民眾簽名不再獨立一關，併入確認事項——簽名區塊本體（v3 沿用第 3 關，
    // v4 在確認事項關內呈現；只有衛教教材才出現且為必要項目）。
    const publicSignatureBody = (
      <>

          {!template.publicSignature ? (
            <div className="review-wizard-na-box">
              <p>
                <b>本類別不需民眾簽名。</b>
                只有衛教教材有民眾表面效度簽名欄。
              </p>
              <p>本關不適用：不列入流程進度追蹤、不計入完成度。</p>
            </div>
          ) : (
            <>
              <p className="settings-note">
                只有衛教教材有這一欄：民眾實際閱讀教材後，確認內容與字義能了解並簽名
                （表面效度）。
              </p>
              {isPublicSignatureNotApplicable(checklistDraft) && (
                <div className="review-wizard-na-box">
                  <p>民眾表面效度已標不適用，民眾簽名不計入進度。</p>
                </div>
              )}
              {item.publicSignature && (
                <p>
                  <b>已存簽名：</b>
                  {maskName(item.publicSignature.signerName)}（
                  {item.publicSignature.method === "手寫" ? "手寫" : "打字"}簽名，簽屬日{" "}
                  {item.publicSignature.signedAt || "—"}）
                </p>
              )}
              <label className="form-field">
                民眾姓名
                <input
                  className="text-input"
                  value={sig.readerName}
                  onChange={(event) =>
                    setPublicSigDraft({ ...sig, readerName: event.target.value })
                  }
                  disabled={!canEditForm}
                  placeholder="實際閱讀本教材之民眾"
                />
              </label>
              <label className="form-field">
                閱讀日期
                <input
                  className="text-input"
                  value={sig.readDate}
                  onChange={(event) =>
                    setPublicSigDraft({ ...sig, readDate: event.target.value })
                  }
                  disabled={!canEditForm}
                  placeholder="例：2026-11-05"
                />
              </label>
              <p className="review-wizard-group-title">閱讀後確認（表面效度）</p>
              <div className="review-wizard-check">
                <button
                  type="button"
                  className="review-wizard-check-btn"
                  disabled={!canEditForm}
                  onClick={() =>
                    setPublicSigDraft({ ...sig, contentUnderstood: !sig.contentUnderstood })
                  }
                  aria-pressed={sig.contentUnderstood}
                >
                  <span className="review-wizard-box">
                    {sig.contentUnderstood ? "✓" : ""}
                  </span>
                  <span>教材內容能了解。</span>
                </button>
              </div>
              <div className="review-wizard-check">
                <button
                  type="button"
                  className="review-wizard-check-btn"
                  disabled={!canEditForm}
                  onClick={() =>
                    setPublicSigDraft({ ...sig, wordingUnderstood: !sig.wordingUnderstood })
                  }
                  aria-pressed={sig.wordingUnderstood}
                >
                  <span className="review-wizard-box">
                    {sig.wordingUnderstood ? "✓" : ""}
                  </span>
                  <span>教材字義能了解。</span>
                </button>
              </div>
              <label className="form-field">
                民眾簽名（打字輸入姓名，與手寫簽名擇一即可）
                <input
                  className="text-input"
                  value={sig.signerName}
                  onChange={(event) =>
                    setPublicSigDraft({
                      ...sig,
                      signerName: event.target.value,
                      method: "打字",
                    })
                  }
                  disabled={!canEditForm}
                  placeholder="打字簽名：輸入民眾姓名"
                />
              </label>
              <label className="form-field">
                手寫簽名
                {canEditForm ? (
                  <SignaturePad
                    onDrawn={() => setSigDrawn(true)}
                    onClear={() => setSigDrawn(false)}
                  />
                ) : (
                  <span className="muted-text">手寫簽名欄（僅提出人或管理員可填寫）。</span>
                )}
              </label>
              <p className="review-wizard-sign-note">
                送出日期即為簽屬日期：按下儲存後，系統自動以送出當日作為簽屬日期，
                不需另外填寫簽名日期；簽屬日期不可手改為過去日期。
              </p>
              {canEditForm && (
                <div className="capa-action-bar">
                  {item.publicSignature && (
                    <button
                      type="button"
                      className="button button-outline"
                      onClick={() => void clearPublicSignature(item)}
                      disabled={saving}
                    >
                      清除簽名
                    </button>
                  )}
                  <button
                    type="button"
                    className="button button-primary"
                    onClick={() => void savePublicSignature(item)}
                    disabled={saving}
                  >
                    儲存民眾簽名
                  </button>
                </div>
              )}
            </>
          )}
      </>
    );

    return (
      <div className="review-wizard">
        <div className="review-wizard-progress">
          <div className="review-wizard-progress-head">
            <span>
              整體進度 —— 目前在第 {wizardStep + 1} 關：
              {progress.steps[wizardStep]?.label ?? progress.steps[0]?.label ?? ""}
            </span>
            <span className="review-wizard-pct">
              {progress.overall}% <small>完成</small>
            </span>
          </div>
          <div
            className="review-wizard-track"
            role="progressbar"
            aria-label="整體完成度"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress.overall}
          >
            <div className="review-wizard-fill" style={{ width: `${progress.overall}%` }} />
          </div>
          <div className="review-wizard-meta">
            {progress.steps.map((step) => (
              <span key={step.id}>
                {step.id === "publish"
                  ? `公告 ${item.announceStatus === "已公告" ? "已公告" : progress.publishable ? "可公告" : "待完成"}`
                  : step.pct === null
                    ? `${step.label} 不適用・不計入`
                    : `${step.pct >= 100 ? "✓ " : ""}${step.label} ${step.pct}%`}
              </span>
            ))}
            <span>※ 確認事項只列出與本類別相關的項目，全部勾選完才算完成</span>
          </div>
        </div>

        <div className="review-wizard-nav" role="tablist" aria-label="審查關卡">
          {progress.steps.map((step, stepIndex) => (
            <button
              key={step.id}
              type="button"
              role="tab"
              aria-selected={wizardStep === stepIndex}
              className={`review-wizard-nav-btn${step.pct !== null && step.pct >= 100 ? " done" : ""}${step.pct === null && step.id !== "publish" ? " skip" : ""}${wizardStep === stepIndex ? " active" : ""}`}
              onClick={() => setWizardStep(stepIndex)}
            >
              <span className="review-wizard-dot">
                {step.id === "publish"
                  ? item.announceStatus === "已公告"
                    ? "✓"
                    : stepIndex + 1
                  : step.pct === null
                    ? "—"
                    : step.pct >= 100
                      ? "✓"
                      : stepIndex + 1}
              </span>
              <span>{step.label}</span>
              <span className="review-wizard-nav-pct">
                {step.id === "publish"
                  ? item.announceStatus === "已公告"
                    ? "✓ 已公告"
                    : progress.publishable
                      ? "可公告"
                      : "待完成"
                  : step.pct === null
                    ? "不適用・不計入進度"
                    : step.pct >= 100
                      ? "✓ 已完成・100%"
                      : `${step.pct}%・${step.detail}`}
              </span>
            </button>
          ))}
        </div>

        {/* 待回覆（v3 回覆循環，Q9 B）：被指定的回覆者在此回覆說明、可夾帶檔案；
            回覆後回到重審關（組員審核→申請人回覆→原組員審核，直到組員通過）。 */}
        {item.status === "待回覆" && item.replyPending && (
          <section className="panel review-reply-box" aria-label="待回覆">
            <h3>
              待回覆（第 {item.replyPending.round} 輪）
              <span className="review-wizard-step-status">
                請{item.replyPending.targetKind} {maskName(item.replyPending.targetName)} 回覆
              </span>
            </h3>
            <p>
              <b>審查結果（請參考後回覆）：</b>
              第 {item.replyPending.fromStepIndex + 1} 關（{item.replyPending.fromStepRole}）審核後要求修改。
            </p>
            <p>
              <b>要求者：</b>
              第 {item.replyPending.fromStepIndex + 1} 關（{item.replyPending.fromStepRole}）
              {maskName(item.replyPending.requestedByName)} ·{" "}
              {item.replyPending.requestedAt.slice(0, 10)}
            </p>
            <p>
              <b>審核意見（要求修改原因）：</b>
              {item.replyPending.reason}
            </p>
            <p>
              <b>回覆後回到：</b>「{item.replyPending.returnStepRole}」關重審
            </p>
            {item.approvalSteps.some((step) => step.decision === "核准" && step.note) && (
              <>
                <p>
                  <b>已通過關卡的審核意見（供回覆參考）：</b>
                </p>
                {item.approvalSteps.map((step, stepIndex) =>
                  step.decision === "核准" && step.note ? (
                    <p key={`${step.phase}-${step.role}-${stepIndex}`}>
                      <small>
                        第 {stepIndex + 1} 關（{step.role}）
                        {step.decidedBy ? ` ${maskName(step.decidedBy)}` : ""}：{step.note}
                      </small>
                    </p>
                  ) : null,
                )}
              </>
            )}
            {isReplyTarget(item, actorId) || isAdmin ? (
              <>
                <label className="form-field">
                  回覆說明（選填）
                  <textarea
                    className="text-input"
                    value={replyNote}
                    onChange={(event) => setReplyNote(event.target.value)}
                    placeholder="請填寫回覆說明（已如何修改；可空，附件亦可空）"
                  />
                </label>
                <label className="form-field">
                  夾帶檔案（可空，單檔上限 10MB）
                  <input
                    type="file"
                    onChange={(event) => setReplyFile(event.target.files?.[0] ?? null)}
                    aria-label="回覆夾帶檔案"
                  />
                </label>
                {replyFile && <p><small>已選檔案：{replyFile.name}</small></p>}
                <div className="capa-action-bar">
                  <button
                    type="button"
                    className="button button-primary"
                    onClick={() => void submitReply(item)}
                    disabled={saving}
                    title="回覆說明與附件皆為選填"
                  >
                    送出回覆
                  </button>
                </div>
              </>
            ) : (
              <p className="capa-warning-inline">
                等候{item.replyPending.targetKind} {maskName(item.replyPending.targetName)} 回覆。
              </p>
            )}
            {item.replyRounds.length > 0 && (
              <>
                <h3>歷次回覆（{item.replyRounds.length} 輪）</h3>
                {item.replyRounds.map((round) => (
                  <p key={`${round.round}-${round.requestedAt}`}>
                    <small>
                      第 {round.round} 輪：{round.fromStepRole}要求{round.targetKind}{" "}
                      {maskName(round.targetName)} 回覆
                      {round.repliedByName ? `，${maskName(round.repliedByName)}已回覆（${(round.repliedAt ?? "").slice(0, 10)}）` : "，尚未回覆"}
                      {round.replyNote ? `：${round.replyNote}` : ""}
                    </small>
                  </p>
                ))}
              </>
            )}
          </section>
        )}

        {item.attachments.length > 0 && (
          <section aria-label="附件">
            <h3>附件（{item.attachments.length}）</h3>
            {item.attachments.map((attachment) => (
              <p key={attachment.id}>
                <a href={attachment.fileUrl} target="_blank" rel="noreferrer">
                  {attachment.fileName}
                </a>
                <small>
                  {" "}· {attachment.action}
                  {attachment.stepRole ? ` · ${attachment.stepRole}` : ""} ·{" "}
                  {attachment.uploadedByName ? maskName(attachment.uploadedByName) : "—"} ·{" "}
                  {attachment.uploadedAt.slice(0, 10)}
                </small>
              </p>
            ))}
          </section>
        )}

        {isV2 && item.status === "待完成內容" && readiness && (
          <div className="capa-action-bar review-submit-leader-bar">
            <div>
              <b>送組長</b>
              {readiness.ready ? (
                <span>：審查表內容已完成，可以送組長分派組員審核。</span>
              ) : (
                <>
                  <span>：尚有未完成項目，無法送出（可先暫存）：</span>
                  <ul>
                    {readiness.reasons.map((reason) => (
                      <li key={reason}>{reason}</li>
                    ))}
                  </ul>
                </>
              )}
            </div>
            <button
              type="button"
              className="button button-primary"
              onClick={() => void submitToLeader(item)}
              disabled={saving || !readiness.ready || !(actorId === item.submittedBy || isAdmin)}
              title={!readiness.ready ? "審查表內容尚未完成" : ""}
            >
              送組長
            </button>
          </div>
        )}

        <section className={panelClass(0)} aria-label="申請單位填寫">
          <h3>
            1．申請單位填寫{" "}
            <span className="review-wizard-step-status">{stepStatusText(0)}</span>
          </h3>
          <p className="settings-note">
            送審項目：{category || "—"}
            {subCategory ? `／${subCategory}` : ""} · 大綱、編排、確認事項依該類別內容顯示。
          </p>
          <p>
            <b>編號：</b>
            {item.targetCode || "—"}
          </p>
          <p>
            <b>主題：</b>
            {item.targetName || "—"}（{item.targetVersion}）
          </p>
          <p>
            <b>種類：</b>
            {item.kind}（{item.targetKind}）
          </p>
          <p>
            <b>負責組別：</b>
            {item.reviewGroupId ? groupName(item.reviewGroupId) || item.reviewGroupId : "—"}
            {item.reviewWorkGroupId ? `／${groupName(item.reviewWorkGroupId) || item.reviewWorkGroupId}` : ""}
          </p>
          {canEditForm ? (
            <>
              <p className="settings-note">
                提交後編輯：提出人或管理員可在待完成內容／待組長分派／待指派／審核中修正申請內容（五欄全開），已核准的關不重走，修改會記入案件歷史。退回的案件不可再改，請重新提出。
              </p>
              <label className="form-field">
                審閱說明
                <textarea
                  className="text-input"
                  value={submissionDraft.submitNote}
                  onChange={(event) =>
                    setSubmissionDraft((current) => ({ ...current, submitNote: event.target.value }))
                  }
                  placeholder="審閱案填寫審閱說明"
                />
              </label>
              <label className="form-field">
                修訂內容與理由{isV4 ? "（選填）" : "（修訂案必填）"}
                <textarea
                  className="text-input"
                  value={submissionDraft.revisionContent}
                  onChange={(event) =>
                    setSubmissionDraft((current) => ({ ...current, revisionContent: event.target.value }))
                  }
                  placeholder="修訂案填寫修訂內容與理由"
                />
              </label>
              <label className="form-field">
                廢止理由（廢止案必填）
                <textarea
                  className="text-input"
                  value={submissionDraft.abolishReason}
                  onChange={(event) =>
                    setSubmissionDraft((current) => ({ ...current, abolishReason: event.target.value }))
                  }
                  placeholder="廢止案填寫廢止理由"
                />
              </label>
              <label className="form-field">
                替代文件（僅廢止用）
                <input
                  className="text-input"
                  value={submissionDraft.alternativeDoc}
                  onChange={(event) =>
                    setSubmissionDraft((current) => ({ ...current, alternativeDoc: event.target.value }))
                  }
                  placeholder="替代文件"
                />
              </label>
              <div className="capa-action-bar">
                <button
                  type="button"
                  className="button button-primary"
                  onClick={() => void saveSubmission(item)}
                  disabled={saving}
                >
                  儲存申請內容
                </button>
              </div>
            </>
          ) : formFields.showSubmitterAnswers ? (
            <>
              {item.submitNote && (
                <p>
                  <b>審閱說明：</b>
                  {item.submitNote}
                </p>
              )}
              {item.revisionContent && (
                <p>
                  <b>修訂內容與理由：</b>
                  {item.revisionContent}
                </p>
              )}
              {item.abolishReason && (
                <p>
                  <b>廢止理由：</b>
                  {item.abolishReason}
                </p>
              )}
              {isV4 && item.needsLinkedIndicatorRevision !== undefined && (
                <p>
                  <b>需要修改對應護理指標：</b>
                  {item.needsLinkedIndicatorRevision ? "是" : "否"}
                  {/* v1.89.61，Q6 B：只認真的提醒紀錄——linkedIndicatorReminders
                      非空才顯示「已提醒」；勾「否」、無對應、無負責人、寫入失敗時
                      紀錄為空，一律不顯示（舊寫法只看 linkedIndicatorIds 會假陽性）。 */}
                  {item.needsLinkedIndicatorRevision === true &&
                  item.linkedIndicatorReminders &&
                  item.linkedIndicatorReminders.length > 0
                    ? `（對應指標：${[...new Set(item.linkedIndicatorReminders.map((row) => row.indicatorCode || row.indicatorId))].join("、")}，已提醒負責人：${[...new Set(item.linkedIndicatorReminders.map((row) => row.ownerName || row.ownerStaffId))].join("、")}）`
                    : ""}
                </p>
              )}
              {isV4 && item.indicatorSubCategoryChoice && (
                <p>
                  <b>指標類別（申請時另選）：</b>
                  {item.indicatorSubCategoryChoice}
                </p>
              )}
              {isV4 && item.eduMediaKind && (
                <p>
                  <b>衛教媒體形式（申請時另選）：</b>
                  {item.eduMediaKind}
                </p>
              )}
              {item.alternativeDoc && (
                <p>
                  <b>替代文件：</b>
                  {item.alternativeDoc}
                </p>
              )}
            </>
          ) : (
            <p className="settings-note">依本案審核表欄位設定，不顯示送審者作答內容。</p>
          )}
          {item.revisionOfVersion && (
            <p>
              <b>修訂自舊版：</b>
              {item.revisionOfVersion}
            </p>
          )}
          <p>
            <b>提出人：</b>
            {item.submittedByName ? maskName(item.submittedByName) : "—"} ·{" "}
            {item.submittedAt.slice(0, 10)}
          </p>
          {item.revisionDiff.length > 0 && (
            <>
              <h3>修訂對照（新舊 diff）</h3>
              {item.revisionDiff.map((line, lineIndex) => (
                <p key={`${lineIndex}-${line.slice(0, 12)}`}>• {line}</p>
              ))}
            </>
          )}
          {item.lastReturnReason && (
            <p>
              <b>最近一次退回原因：</b>
              {item.lastReturnReason}
            </p>
          )}
        </section>

        <section className={panelClass(1)} aria-label="確認事項">
          <h3>
            2．確認事項{" "}
            <span className="review-wizard-step-status">{stepStatusText(1)}</span>
          </h3>
          <p className="settings-note">
            大綱與編排依送審項目而不同；字型、參考資料、內容、圖／影音來源為共通項目
            （衛教教材的內容多一項民眾表面效度）。只列出與本文件類別相關的確認項目，
            全部勾選完才算完成（未完成無法送組長，可先暫存）。
            {isV4 && " 新流程 v4：非必要項目可勾「不適用」；必要項目（內容正確、簡潔、流暢；衛教教材民眾表面效度）不可勾不適用。"}
            列級簽名欄為民眾手寫簽名（必填、計進度，手寫圖存檔），與下方「民眾簽名」
            案級簽名分開計算。
          </p>
          {!canEditForm && (
            <p className="capa-warning-inline">
              確認事項僅提出人或管理員於待指派／審核中可修改；你目前僅可檢視。
            </p>
          )}
          {checklistGroups.map((group) => {
            // v1.89.58：群組徽章以 kind 判定（specific＝類別專屬、common＝共通），
            // 不以關卡名稱字串比對——關卡名稱改寫後徽章仍正確；混合時顯示「混合」。
            const kinds = new Set(group.items.map((entry) => entry.kind));
            const kindBadge =
              kinds.size === 1
                ? kinds.has("common")
                  ? "共通"
                  : "類別專屬"
                : "混合";
            return (
            <div key={group.group}>
              <p className="review-wizard-group-title">
                {group.group}
                <span className="review-wizard-kind-badge">{kindBadge}</span>
              </p>
              {group.items.map((field) => {
                const state = draftById.get(field.id);
                const checked = state?.checked ?? false;
                const notApplicable = state?.notApplicable ?? false;
                const required = REQUIRED_CHECK_ITEM_IDS.includes(field.id);
                return (
                  <div key={field.id}>
                    <div className="review-wizard-check">
                      <button
                        type="button"
                        className="review-wizard-check-btn"
                        disabled={!canEditForm || notApplicable}
                        onClick={() => toggleChecklist(field.id)}
                        aria-pressed={checked}
                        aria-label={field.text}
                      >
                        <span className="review-wizard-box">{checked ? "✓" : ""}</span>
                        <span>
                          {field.text}
                          {required ? "（必要）" : ""}
                          {notApplicable ? "（不適用）" : ""}
                        </span>
                      </button>
                      {isV4 && !required && field.canBeNotApplicable !== false && (
                        <button
                          type="button"
                          className="button button-outline"
                          disabled={!canEditForm}
                          onClick={() => toggleNotApplicable(field.id, fields)}
                          aria-pressed={notApplicable}
                          title={notApplicable ? "取消不適用" : "本項不適用"}
                        >
                          {notApplicable ? "取消不適用" : "不適用"}
                        </button>
                      )}
                    </div>
                    {/* 子項目（v1.89.58 Q4 A）：往右偏 4 個字元，計進度、可勾不適用；
                        勾選狀態一律以子項目 id 識別，父項改名／移動不影響。 */}
                    {(field.subItems ?? []).map((sub) => {
                      const subState = draftById.get(sub.id);
                      const subChecked = subState?.checked ?? false;
                      // v1.89.75：父項不適用時子項跟著不適用（灰階、不可勾選）。
                      const subNotApplicable =
                        (subState?.notApplicable ?? false) || notApplicable;
                      return (
                        <div
                          key={sub.id}
                          className={`review-wizard-check review-wizard-subcheck${subNotApplicable ? " na" : ""}`}
                        >
                          <button
                            type="button"
                            className="review-wizard-check-btn"
                            disabled={!canEditForm || subNotApplicable}
                            onClick={() => toggleChecklist(sub.id)}
                            aria-pressed={subChecked}
                            aria-label={sub.text}
                          >
                            <span className="review-wizard-box">{subChecked ? "✓" : ""}</span>
                            <span>
                              {sub.text}
                              {subNotApplicable ? "（不適用）" : ""}
                            </span>
                          </button>
                          {isV4 && sub.canBeNotApplicable !== false && (
                            <button
                              type="button"
                              className="button button-outline"
                              disabled={!canEditForm || notApplicable}
                              onClick={() => toggleNotApplicable(sub.id, fields)}
                              aria-pressed={subNotApplicable}
                              title={subNotApplicable ? "取消不適用" : "本項不適用"}
                            >
                              {subNotApplicable ? "取消不適用" : "不適用"}
                            </button>
                          )}
                        </div>
                      );
                    })}
                    {/* 簽名欄（v1.89.60，Q3–Q6）：每列可掛多個民眾手寫簽名欄，
                        各算一個進度單位（必填、沒簽不算完成）；手寫圖存檔，
                        與下方案級「民眾簽名」分開計算、不互相覆蓋；
                        父項勾不適用時整列含簽名欄一起算不適用。 */}
                    {(field.signatureFields ?? []).map((sigField) => {
                      const saved = sigFieldById.get(sigField.id);
                      const hasImage = Boolean(saved?.imageDataUrl);
                      const editing = sigFieldEditing.includes(sigField.id);
                      // v1.89.74：父項勾不適用或子項目全部勾不適用時，本欄不適用
                      // （不計進度、不進遺漏清單、不顯示必填／尚未簽名）；取消不適用
                      // 後恢復必填。與提案 Modal 同一判定（isRowSignatureNotApplicable）。
                      const sigNotApplicable = isRowSignatureNotApplicable(
                        fields,
                        checklistDraft,
                        field.id,
                      );
                      return (
                        <div
                          key={sigField.id}
                          className={`review-wizard-sig-field${sigNotApplicable ? " review-wizard-dim" : ""}`}
                        >
                          <p className="review-wizard-group-title">
                            {sigNotApplicable
                              ? `${sigField.title}（不適用）`
                              : `${sigField.title}（民眾簽名・必填）`}
                            {!sigNotApplicable &&
                              (notApplicable
                                ? "（父項不適用）"
                                : hasImage
                                  ? "・✓ 已簽名"
                                  : "・尚未簽名")}
                          </p>
                          {hasImage && !editing ? (
                            <>
                              <img
                                className="review-wizard-sig-image"
                                src={saved?.imageDataUrl}
                                alt={`${sigField.title}手寫簽名`}
                              />
                              <p className="settings-note">
                                簽名人：
                                {saved?.signerName ? maskName(saved.signerName) : "（未填姓名）"}
                                ・簽屬日 {saved?.signedAt || "—"}
                              </p>
                            </>
                          ) : (
                            <>
                              <label className="form-field">
                                簽名人姓名（民眾）
                                <input
                                  className="text-input"
                                  value={saved?.signerName ?? ""}
                                  onChange={(event) =>
                                    updateSigField(sigField.id, {
                                      signerName: event.target.value,
                                    })
                                  }
                                  disabled={!canEditForm}
                                  placeholder="請輸入民眾姓名"
                                />
                              </label>
                              {canEditForm ? (
                                <SignaturePad
                                  onDrawn={() => {}}
                                  onClear={() =>
                                    updateSigField(sigField.id, { imageDataUrl: "" })
                                  }
                                  onCapture={(dataUrl) =>
                                    updateSigField(sigField.id, {
                                      imageDataUrl: dataUrl,
                                      signedAt: new Date().toISOString().slice(0, 10),
                                    })
                                  }
                                />
                              ) : (
                                <span className="muted-text">
                                  手寫簽名欄（僅提出人或管理員可填寫）。
                                </span>
                              )}
                              <p className="review-wizard-sign-note">
                                {sigNotApplicable
                                  ? "本欄不適用，不計入進度。"
                                  : "以滑鼠或手指在上方簽名；簽屬日為儲存當日，自動帶入。簽名圖會存檔（已降解析度），清除後進度退回未完成。"}
                              </p>
                            </>
                          )}
                          {canEditForm && (
                            <div className="capa-action-bar">
                              {hasImage && !editing && (
                                <button
                                  type="button"
                                  className="button button-outline"
                                  onClick={() =>
                                    setSigFieldEditing((current) => [...current, sigField.id])
                                  }
                                >
                                  改簽
                                </button>
                              )}
                              {editing && (
                                <button
                                  type="button"
                                  className="button button-outline"
                                  onClick={() =>
                                    setSigFieldEditing((current) =>
                                      current.filter((id) => id !== sigField.id),
                                    )
                                  }
                                >
                                  取消改簽
                                </button>
                              )}
                              {hasImage && (
                                <button
                                  type="button"
                                  className="button button-outline"
                                  onClick={() => clearSigField(sigField.id)}
                                >
                                  清除簽名
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
            );
          })}
          {canEditForm && (
            <div className="capa-action-bar">
              <button
                type="button"
                className="button button-primary"
                onClick={() => void saveChecklist(item)}
                disabled={saving}
              >
                儲存確認事項
              </button>
            </div>
          )}
          {isV4 && template.publicSignature && (
            <>
              <h4 className="review-wizard-group-title">
                民眾簽名（已併入確認事項，衛教教材必要項目）
              </h4>
              {publicSignatureBody}
            </>
          )}
        </section>

        {isV4 ? (
          <section className={panelClass(2)} aria-label="專業審查1">
            <h3>
              3．專業審查1（2 位專家）{" "}
              <span className="review-wizard-step-status">{stepStatusText(2)}</span>
            </h3>
            {renderPhasePanel("專業審查", ["專家"])}
          </section>
        ) : (
          <section className={panelClass(2)} aria-label="民眾簽名">
            <h3>
              3．民眾簽名{" "}
              <span className="review-wizard-step-status">{stepStatusText(2)}</span>
            </h3>
            {publicSignatureBody}
          </section>
        )}

        {isV4 ? (
          <section className={panelClass(3)} aria-label="專業審查2">
            <h3>
              4．專業審查2（督導）{" "}
              <span className="review-wizard-step-status">{stepStatusText(3)}</span>
            </h3>
            {renderPhasePanel("專業審查", ["督導"])}
          </section>
        ) : (
          <section className={panelClass(3)} aria-label="專業審查">
            <h3>
              4．專業審查{" "}
              <span className="review-wizard-step-status">{stepStatusText(3)}</span>
            </h3>
            {renderPhasePanel("專業審查")}
          </section>
        )}

        <section className={panelClass(4)} aria-label="行政審查">
          <h3>
            5．行政審查{" "}
            <span className="review-wizard-step-status">{stepStatusText(4)}</span>
          </h3>
          {renderPhasePanel("行政審查")}
        </section>

        {!isV4 && (
        <section className={panelClass(5)} aria-label="公告">
          <h3>
            6．公告{" "}
            <span className="review-wizard-step-status">{stepStatusText(5)}</span>
          </h3>
          <p className="settings-note">
            全部適用關卡完成（100%，不適用關卡不計入）後才可公告；公告方式依送審項目而不同。
          </p>
          <p>
            <b>公告方式：</b>
            {template.publishChannel}
          </p>
          {template.publishNote && <p>{template.publishNote}</p>}
          <p>
            <b>公告狀態：</b>
            {item.announceStatus === "已公告"
              ? `已公告（${item.announcedAt.slice(0, 10)}，公告者 ${item.announcedByName ? maskName(item.announcedByName) : "—"}，管道 ${item.announceChannels.length > 0 ? item.announceChannels.join("、") : "KM、站內公告"}）`
              : progress.publishable
                ? "可公告：全部適用關卡已完成，待召集人按「公告」。（副主任核准後由召集人手動公告，系統同步公告 KM 與站內公告）"
                : `待完成：整體進度 ${progress.overall}%，尚有適用關卡未完成。`}
          </p>
          <p>
            <b>公告日期：</b>
            {item.announceStatus === "已公告" ? item.announcedAt.slice(0, 10) : "—"}
          </p>
        </section>
        )}

        <div className="review-wizard-foot">
          <span>
            第 {wizardStep + 1} / {progress.steps.length} 關：{activeProgress.label}
            {activeProgress.id === "publish"
              ? `（${stepStatusText(5)}）`
              : activeProgress.pct === null
                ? "（不適用・不計入進度）"
                : `（${activeProgress.pct}%）`}
          </span>
          <span className="review-wizard-foot-btns">
            <button
              type="button"
              className="button button-outline"
              onClick={() => setWizardStep((step) => Math.max(0, step - 1))}
              disabled={wizardStep === 0}
            >
              ← 上一關
            </button>
            <button
              type="button"
              className="button button-primary"
              onClick={() =>
                setWizardStep((step) => Math.min(progress.steps.length - 1, step + 1))
              }
              disabled={wizardStep === progress.steps.length - 1}
            >
              {wizardStep === progress.steps.length - 2
                ? `到最後一關：${progress.steps[progress.steps.length - 1]?.label ?? ""} →`
                : "下一關 →"}
            </button>
          </span>
        </div>

        {item.history.length > 0 && (
          <>
            <h3>審查表案軌跡</h3>
            {item.history.map((entry, entryIndex) => (
              <p key={`${entry.at}-${entryIndex}`}>
                <small>
                  {entry.at.slice(0, 10)} {entry.actorName ? maskName(entry.actorName) : ""}：
                  {entry.action}
                  {entry.note ? `（${entry.note}）` : ""}
                </small>
              </p>
            ))}
          </>
        )}
      </div>
    );
  };

  const renderCase = (
    item: ReviewCase,
    options?: { showProgress?: boolean; onShowProgress?: (item: ReviewCase) => void },
  ) => {
    const index = currentCaseStepIndex(item);
    const currentStep = index >= 0 ? item.approvalSteps[index] : null;
    const expanded = expandedId === item.id;
    const lastProgress = options?.showProgress ? lastCaseProgress(item) : null;
    return (
      <div key={item.id} data-case-id={item.id} className={`panel${highlightedCaseId === item.id ? " review-case-highlight" : ""}`}>
        <div className="capa-approval-row">
          <span className={`approval-dot${item.status === "核准生效" ? " approved" : item.status === "退回" ? " rejected" : ""}`}>
            {item.kind === "審閱" ? "閱" : item.kind === "修訂" ? "修" : item.kind === "制定" ? "製" : "廢"}
          </span>
          <div>
            <b>{item.targetCode || "—"} · {item.targetName || "—"}（{item.targetVersion}）· {item.kind}{" · "}{item.flowVersion === "v2" ? "新流程" : item.flowVersion === "v3" ? "新流程 v3" : item.flowVersion === "v4" ? "新流程 v4" : "舊流程"}</b>
            <small>
              {item.status}
              {item.status === "待完成內容" ? "（待提出人完成審查表內容，可暫存）" : ""}
              {item.status === "待組長分派" ? (item.kind === "廢止" ? "（待組長直接送行政審查）" : "（待組長分派組員）") : ""}
              {item.status === "待指派" ? ` · 待組長收案（${item.leaderNames.length > 0 ? item.leaderNames.map(maskName).join("、") : "尚未指派組長"}）` : ""}
              {item.status === "審核中" && currentStep ? ` · 目前第 ${index + 1} 關（${currentStep.role}）` : ""}
              {item.status === "待回覆" && item.replyPending ? ` · 待${item.replyPending.targetKind} ${maskName(item.replyPending.targetName)} 回覆（第 ${item.replyPending.round} 輪）` : ""}
              {` · 提出人 ${item.submittedByName ? maskName(item.submittedByName) : "—"} · ${item.submittedAt.slice(0, 10)}`}
              {item.returnCount > 0 ? ` · 已退回 ${item.returnCount} 次` : ""}
              {item.replyCount > 0 ? ` · 已回覆 ${item.replyCount} 輪` : ""}
              {item.announceStatus === "已公告" ? ` · 已公告（${item.announcedAt.slice(0, 10)}）` : ""}
              {(item.reviewGroupId || item.reviewWorkGroupId) ? ` · 負責組別：${groupName(item.reviewGroupId) || "—"}${item.reviewWorkGroupId ? `／${groupName(item.reviewWorkGroupId) || "—"}` : ""}` : ""}
            </small>
            {lastProgress && (
              <small>
                最後進度：{lastProgress.text}
                {lastProgress.date ? `（${lastProgress.date}）` : ""}
              </small>
            )}
          </div>
          <div className="approval-actions">
            {item.submittedBy === actorId && (OPEN_REVIEW_CASE_STATUSES as readonly string[]).includes(item.status) && (
              <button
                type="button"
                className="button button-danger button-sm"
                onClick={() => void cancelApplication(item)}
                disabled={saving}
                title="僅申請人本人可取消尚未結案的申請"
              >
                取消申請
              </button>
            )}
            {options?.onShowProgress && (
              <button type="button" className="button button-outline button-sm" onClick={() => options.onShowProgress?.(item)}>
                看進度
              </button>
            )}
            <button type="button" className="button button-outline button-sm" onClick={() => openCaseWizard(item)}>
              {expanded ? "收合" : "看審查表"}
            </button>
          </div>
        </div>
        {expanded && renderWizard(item)}
      </div>
    );
  };

  /** 進度查詢 modal：完整流程（九關含待回覆節點，與主流程對齊）＋附件＋公告狀態；
   * 主畫面只呈現清單，不放上方詳細流程卡片。 */
  const renderProgressModal = (item: ReviewCase) => {
    return (
      <Modal
        title={`案件審核進度（${item.targetCode || "—"}）`}
        note={`${item.targetName || "—"} · ${item.kind} · ${item.status} · 流程 ${item.flowVersion ?? "v1"} · 提出人 ${item.submittedByName ? maskName(item.submittedByName) : "—"} · ${item.submittedAt.slice(0, 10)}`}
        onClose={() => setProgressModalCase(null)}
        medium
      >
        <div className="capa-approval-list">
          {item.approvalSteps.map((step, stepIndex) => (
            <div className="capa-approval-row" key={`${step.phase}-${step.role}-${stepIndex}`}>
              <span
                className={`approval-dot ${step.decision === "核准" ? "approved" : step.decision === "退回" ? "rejected" : ""}`}
              >
                {step.decision === "核准" ? "✓" : stepIndex + 1}
              </span>
              <div>
                <b>
                  第 {stepIndex + 1} 關 · {step.phase} · {step.role}
                  {step.assigneeName ? `（${maskName(step.assigneeName)}${step.assigneeExternal ? "・院外" : ""}）` : ""}
                </b>
                <small>
                  {step.decision}
                  {step.decidedBy ? ` · ${maskName(step.decidedBy)}` : ""}
                  {step.decidedAt ? ` · ${step.decidedAt.slice(0, 10)}` : ""}
                  {step.note ? ` · ${step.note}` : ""}
                  {step.assigneeExternal && step.assigneeQualification ? ` · ${step.assigneeQualification}` : ""}
                  {step.assigneeExternal && step.assigneeAffiliation ? ` · ${step.assigneeAffiliation}` : ""}
                </small>
              </div>
            </div>
          ))}
        </div>
        {item.replyPending && (
          <p className="capa-warning-inline">
            待回覆節點：第 {item.replyPending.fromStepIndex + 1} 關（{item.replyPending.fromStepRole}）
            {maskName(item.replyPending.requestedByName)} 要求修改，請{item.replyPending.targetKind}{" "}
            {maskName(item.replyPending.targetName)} 回覆（{item.replyPending.requestedAt.slice(0, 10)}）；
            回覆後回到「{item.replyPending.returnStepRole}」關重審。原因：{item.replyPending.reason}
          </p>
        )}
        {item.replyRounds.length > 0 && (
          <>
            <h3>回覆紀錄（{item.replyRounds.length} 輪）</h3>
            {item.replyRounds.map((round) => (
              <p key={`${round.round}-${round.requestedAt}`}>
                <small>
                  第 {round.round} 輪：{round.fromStepRole}要求{round.targetKind}{" "}
                  {maskName(round.targetName)} 回覆
                  {round.repliedByName ? `，${maskName(round.repliedByName)}已回覆（${(round.repliedAt ?? "").slice(0, 10)}）` : "，尚未回覆"}
                  {round.replyNote ? `：${round.replyNote}` : ""}
                </small>
              </p>
            ))}
          </>
        )}
        {item.attachments.length > 0 && (
          <>
            <h3>附件（{item.attachments.length}）</h3>
            {item.attachments.map((attachment) => (
              <p key={attachment.id}>
                <a href={attachment.fileUrl} target="_blank" rel="noreferrer">
                  {attachment.fileName}
                </a>
                <small>
                  {" "}· {attachment.action}
                  {attachment.stepRole ? ` · ${attachment.stepRole}` : ""} ·{" "}
                  {attachment.uploadedByName ? maskName(attachment.uploadedByName) : "—"} ·{" "}
                  {attachment.uploadedAt.slice(0, 10)}
                </small>
              </p>
            ))}
          </>
        )}
        <p>
          <b>公告狀態：</b>
          {item.announceStatus === "已公告"
            ? `已公告（${item.announcedAt.slice(0, 10)}，公告者 ${item.announcedByName ? maskName(item.announcedByName) : "—"}，管道 ${item.announceChannels.length > 0 ? item.announceChannels.join("、") : "KM、站內公告"}）`
            : "待公告"}
        </p>
        <div className="capa-action-bar">
          <button
            type="button"
            className="button button-secondary"
            onClick={() => setProgressModalCase(null)}
          >
            關閉
          </button>
          <button
            type="button"
            className="button button-primary"
            onClick={() => openCaseInTab(item)}
          >
            開審查表
          </button>
        </div>
      </Modal>
    );
  };

  return (
    <div className="my-review-page">
      <PageHeading page="my-review" />
      <p className="settings-note">
        審核作業（新案走新流程 v3，舊案 v1／v2 進行中案件走完舊流程）：待派工（組長派工，含待指派／待組長分派）／待審核（輪到你審核）／待回覆（等你回覆修改）／進度查詢（與你相關的案件，顯示最後審核進度＋日期，點選看完整流程）。
        四子頁只顯示與自己相關的項目；標題旁數字為該子頁待處理件數（新派）。派工／審核一次只呈現一件，完成後回到列表，由列表處點選另一件。審核意見通過與要求修改都要留（勾選「審核通過」送往下一關，未勾選走要求修改／回覆流程）；回覆說明與附件為選填。核准生效後才套用到文件（審閱更新審閱日期、修訂升版列正式、廢止改廢止、制定初版列正式）。
      </p>
      {launchNotice && <div className="review-launch-notice" role="status">{launchNotice}<button type="button" aria-label="關閉提示" onClick={() => setLaunchNotice("")}><X size={16} /></button></div>}
      {error && <div className="capa-error" role="alert"><AlertTriangle size={17} />{error}<button aria-label="關閉錯誤" onClick={() => setError("")}><X size={16} /></button></div>}
      {loading ? (
        <p className="muted-text" role="status">正在載入審核作業…</p>
      ) : (
        <>
          <div className="tabs" role="tablist" aria-label="審核作業子頁">
            <button
              type="button"
              role="tab"
              aria-selected={subTab === "assign"}
              className={`tab${subTab === "assign" ? " active" : ""}`}
              onClick={() => setSubTab("assign")}
            >
              {assignCases.length > 0 ? <strong>待派工({assignCases.length})</strong> : "待派工"}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === "review"}
              className={`tab${subTab === "review" ? " active" : ""}`}
              onClick={() => setSubTab("review")}
            >
              {todoCases.length > 0 ? <strong>待審核({todoCases.length})</strong> : "待審核"}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === "reply"}
              className={`tab${subTab === "reply" ? " active" : ""}`}
              onClick={() => setSubTab("reply")}
            >
              {replyCases.length > 0 ? <strong>待回覆({replyCases.length})</strong> : "待回覆"}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === "progress"}
              className={`tab${subTab === "progress" ? " active" : ""}`}
              onClick={() => setSubTab("progress")}
            >
              進度查詢
            </button>
          </div>
          {expandedId && (
            <div className="capa-action-bar">
              <button
                type="button"
                className="button button-outline"
                onClick={() => setExpandedId("")}
              >
                ← 回列表
              </button>
              <span className="settings-note">
                一次只呈現一件：派工／審核／回覆完成後回到列表，由列表處點選另一件。
              </span>
            </div>
          )}
          {subTab === "assign" && (
            <ListPanel title="待派工" count={assignCases.length}>
              {canViewDispatchStats && (
                <section className="review-dispatch-stats" aria-label="組員派工件數統計">
                  <div className="capa-action-bar">
                    <strong>組員派工件數</strong>
                    <label>
                      統計方式
                      <select
                        value={dispatchStatsPeriod}
                        onChange={(event) => setDispatchStatsPeriod(event.target.value as DispatchStatsPeriod)}
                      >
                        <option value="calendarYear">年度（1/1–12/31）</option>
                        <option value="academicYear">學年度（8/1–次年7/31）</option>
                      </select>
                    </label>
                    <label>
                      年度
                      <select
                        value={dispatchStatsYear}
                        onChange={(event) => setDispatchStatsYear(Number(event.target.value))}
                      >
                        {dispatchStatsYears.map((year) => (
                          <option key={year} value={year}>{dispatchStatsPeriod === "academicYear" ? `${year}–${year + 1} 學年度` : `${year} 年`}</option>
                        ))}
                      </select>
                    </label>
                    <span className="muted-text">統計區間：{dispatchStats.startDate} 至 {dispatchStats.endDate}（含）</span>
                  </div>
                  {dispatchStats.counts.length > 0 ? (
                    <div className="review-dispatch-stats-list">
                      {dispatchStats.counts.map((row) => (
                        <span key={row.memberId}>{row.memberName}：<strong>{row.count}</strong> 件</span>
                      ))}
                    </div>
                  ) : <p className="muted-text">此期間尚無組員派工紀錄。</p>}
                </section>
              )}
              {assignCases.length === 0 ? (
                <p className="muted-text">目前沒有待你派工的案件（待指派／待組長分派，或專業審查通過後待指派組員）。</p>
              ) : (
                visibleCases(assignCases).map((item) => renderCase(item))
              )}
            </ListPanel>
          )}
          {subTab === "review" && (
            <ListPanel title="待審核" count={todoCases.length}>
              {todoCases.length === 0 ? (
                <p className="muted-text">目前沒有輪到你審核的案件。</p>
              ) : (
                visibleCases(todoCases).map((item) => renderCase(item))
              )}
            </ListPanel>
          )}
          {subTab === "reply" && (
            <ListPanel title="待回覆" count={replyCases.length}>
              {replyCases.length === 0 ? (
                <p className="muted-text">目前沒有待你回覆的案件。</p>
              ) : (
                visibleCases(replyCases).map((item) => renderCase(item))
              )}
            </ListPanel>
          )}
          {subTab === "progress" && (
            <ListPanel title="進度查詢" count={progressCases.length}>
              {progressCases.length === 0 ? (
                <p className="muted-text">目前沒有與你相關的案件。</p>
              ) : (
                visibleCases(progressCases).map((item) =>
                  renderCase(item, {
                    showProgress: true,
                    onShowProgress: (target) => setProgressModalCase(target),
                  }),
                )
              )}
            </ListPanel>
          )}
        </>
      )}
      {saving && <p className="muted-text" role="status">儲存中…</p>}
      {progressModalCase && renderProgressModal(progressModalCase)}
    </div>
  );
}
