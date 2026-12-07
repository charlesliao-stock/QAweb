/**
 * 待我審核（v1.89.27 第二批，計畫 §4；第三批接指標案生效套用；
 * v1.89.34 展開檢視改逐關 wizard：進度條、一次只顯示一關、完成打勾／完成度，
 * 見 reviewFormWizard.ts）：
 * 列出輪到登入者這一關的審查表案（依 approvalSteps 待審關卡＋指派／scope 比對），
 * 可通過／退回（退回須填原因）、看審查表、組長可在此指派審查員。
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
import { ListPanel, PageHeading } from "../components/ui";
import { useAuth } from "../lib/auth";
import { usePermissions } from "../lib/usePermissions";
import { loadRefCollection } from "../lib/refLoad";
import { getFirebaseDb } from "../lib/firebase";
import { doc, updateDoc } from "../lib/db";
import { logAudit } from "../lib/audit";
import { maskName } from "../lib/mask";
import { toErrorMessage } from "../lib/errors";
import { parseMemberships } from "../lib/roleIdentity";
import {
  buildApprovalScope,
  findWorkGroupMembers,
  type ApprovalScope,
  type OrgGroupInput,
  type OrgUserInput,
} from "../lib/orgStructure";
import {
  diffGuidelineDoc,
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
  applyCreateEffectToDoc,
  assignCaseReviewer,
  assignCaseStepAssignee,
  canDecideCaseStep,
  currentCaseStepIndex,
  decideCaseStep,
  docStatusAfterCaseReturn,
  indicatorStatusAfterCaseEffect,
  isCasePendingFor,
  loadReviewCases,
  returnCaseStepToPrevious,
  saveReviewCase,
  startAbolishAdminReview,
  submitCaseToLeader,
  updateReviewCaseSubmission,
  updateReviewFormState,
  type ReviewCase,
  type ReviewCaseEffect,
  type ReviewCasePublicSignature,
  type ReviewCaseStatus,
  type ReviewFormChecklistItemState,
} from "../lib/reviewCases";
import {
  computeWizardProgress,
  isCheckItemDefaultNotApplicable,
  isReviewFormReadyForLeader,
  resolveReviewFormTemplate,
  resolveWizardCheckItems,
  reviewAuthMode,
  WIZARD_STEP_LABELS,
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

/** 手寫簽名板（民眾簽名用，打字／手寫擇一；簽屬日一律以送出當日自動帶入）。 */
function SignaturePad({ onDrawn, onClear }: { onDrawn: () => void; onClear: () => void }) {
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
  const clear = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
    drawnRef.current = false;
    onClear();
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

export function MyReviewPage({ onAction, initialOpenCaseId }: { onAction: (message: string) => void; initialOpenCaseId?: string }) {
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

  const expandWizard = (item: ReviewCase) => {
    setExpandedId(item.id);
    setWizardStep(0);
    setChecklistDraft([...item.formChecklist]);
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
        : `已為你展開剛提出的審查表案（${target.targetCode || ""} ${target.targetName || ""}・${target.kind}），請依序填寫六關審查表。`,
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
    const template = resolveReviewFormTemplate(category);
    const formFields = normalizeReviewFormFields(item.reviewFormFields);
    const fields = resolveWizardCheckItems(template, formFields);
    return { targetDoc, targetIndicator, category, subCategory, template, formFields, fields };
  };

  /** 送組長完成判定（v2，Q1；模型 isReviewFormReadyForLeader：適用內容關 100% 才算完成，廢止案只看廢止理由）。 */
  const caseReadiness = (item: ReviewCase): ReviewFormReadiness => {
    const { template, fields, subCategory } = wizardContextFor(item);
    return isReviewFormReadyForLeader(item, { template, fields, subCategory });
  };

  // 輪到登入者的案件：待指派（v1）／待組長分派（v2，組長收案）或審核中（目前待審關卡可由登入者決定）。
  // 待完成內容（v2）是提出人填寫中，不列入任何人的待辦（提出人在「我提出的案件」追蹤）。
  const myCases = useMemo(
    () =>
      cases
        .filter((item) => isCasePendingFor(item, actor, scopeFor(item)))
        .sort((a, b) => {
          const order = (status: ReviewCaseStatus) =>
            status === "待指派" || status === "待組長分派" ? 0 : 1;
          return order(a.status) - order(b.status) || b.createdAt.localeCompare(a.createdAt);
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cases, users, actorId, isAdmin],
  );
  // 我提出的案件（任何狀態，追蹤用）。
  const mySubmitted = useMemo(
    () =>
      cases
        .filter((item) => item.submittedBy === actorId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [cases, actorId],
  );

  const updateCaseLocal = (next: ReviewCase) => {
    setCases((current) => current.map((row) => (row.id === next.id ? next : row)));
  };
  const updateDocLocal = (next: GuidelineDoc) => {
    setDocs((current) => current.map((row) => (row.id === next.id ? next : row)));
  };

  /** 核准生效後把 effect 套用到目標文件／指標（指標案：審閱→更新審閱日期；
   * 修訂→更新修訂日期、不升版；廢止→改停用，歷史區間資料保留查詢）。 */
  const applyEffect = async (effect: ReviewCaseEffect, reviewCase: ReviewCase): Promise<string> => {
    if (effect.targetKind === "指標") {
      const target = indicators.find((item) => item.id === effect.targetId);
      if (!target) return "找不到目標指標，生效套用未完成，請管理員手動處理。";
      const next = indicatorStatusAfterCaseEffect(effect, reviewCase.docStatusBefore);
      const patch: Record<string, string> = { status: next.status };
      if (next.lastReviewDate) patch.lastReviewDate = next.lastReviewDate;
      if (next.lastRevisionDate) patch.lastRevisionDate = next.lastRevisionDate;
      await updateDoc(doc(getFirebaseDb(), "indicators", target.id), patch);
      logAudit(getFirebaseDb(), {
        actor: actorId,
        actorName,
        action:
          effect.type === "review"
            ? "審閱核准生效"
            : effect.type === "abolish"
              ? "廢止核准生效"
              : "修訂核准生效",
        targetType: "indicator",
        targetId: target.id,
        detail: `${target.code}｜狀態改為 ${next.status}${next.lastReviewDate ? `，審閱日期更新為 ${next.lastReviewDate}` : ""}${next.lastRevisionDate ? `，修訂日期更新為 ${next.lastRevisionDate}` : ""}`,
      });
      setIndicators((current) =>
        current.map((row) => (row.id === target.id ? { ...row, status: next.status } : row)),
      );
      if (effect.type === "review") return `審閱核准生效：審閱日期已更新為 ${effect.approvedAt}`;
      if (effect.type === "abolish") return "廢止核准生效：指標狀態已改停用（歷史區間資料保留查詢）";
      return `修訂核准生效：修訂日期已更新為 ${effect.approvedAt}`;
    }
    const target = docs.find((item) => item.id === effect.targetId);
    if (!target) return "找不到目標文件，生效套用未完成，請管理員手動處理。";
    if (effect.type === "create") {
      // 制定案（v2，Q3）：初版列正式文件、制定日期＝核准日、版號不變；
      // 不可餵給修訂分支（會誤升版），見 reviewCases.applyCreateEffectToDoc。
      const next = applyCreateEffectToDoc(target, effect, { id: actorId, name: actorName });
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
      revisionDiff: diff.length > 0 ? diff : ["本次修訂無欄位變動（僅重新送審）。"],
      history: [
        ...target.history,
        { at: new Date().toISOString(), actorId, actorName, action: `修訂核准，版次 ${effect.revisionOfVersion} → ${approvedVersion}，列為正式文件`, note: "" },
      ],
    };
    await saveGuidelineDocVersionSnapshot(next, "修訂核准", { id: actorId, name: actorName });
    await saveGuidelineDoc(next, { id: actorId, name: actorName }, "修訂核准生效", `${target.code}｜版次 ${effect.revisionOfVersion} → ${approvedVersion}`);
    updateDocLocal(next);
    return `修訂核准生效：版次 ${effect.revisionOfVersion} → ${approvedVersion}，已列為正式文件`;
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

  const decide = async (item: ReviewCase, decision: "核准" | "退回") => {
    const index = currentCaseStepIndex(item);
    if (index < 0) { setError("目前無待審關卡。"); return; }
    const step = item.approvalSteps[index];
    // 簽名模式（舊案專家關無指派，無法指定人員）：打字簽名，送出日期即簽屬日期。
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
      signMode ? { name: signerName, method: "打字簽名" } : undefined,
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
      if (result.effect) {
        const message = await applyEffect(result.effect, result.reviewCase);
        onAction(message);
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

  const assignReviewer = async (item: ReviewCase) => {
    const member = users.find((user) => user.staffId === assignMemberId);
    if (!member) { setError("請先選一位組員。"); return; }
    const result = assignCaseReviewer(item, { id: actorId, name: actorName }, { id: member.staffId, name: member.name }, users);
    if (!result.ok || !result.reviewCase) { setError(result.reason); return; }
    setSaving(true);
    setError("");
    try {
      await saveReviewCase(result.reviewCase, { id: actorId, name: actorName }, "組長指派審查員", `${item.targetCode}｜指派 ${member.name}（${member.staffId}），案件進入審核中`);
      updateCaseLocal(result.reviewCase);
      setAssignMemberId("");
      onAction(`已指派審查員 ${member.name}，案件進入審核中`);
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
      onAction("已送組長：待負責小組組長分派組員審核");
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
      await saveReviewCase(result.reviewCase, { id: actorId, name: actorName }, "組長送行政審查", `${item.targetCode}｜廢止案直接進行政審查（執行幹事→召集人→副主任）`);
      updateCaseLocal(result.reviewCase);
      onAction("廢止案已送行政審查：執行幹事→召集人→副主任");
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

  /** 確認事項草稿切換（標不適用時一併取消勾選；儲存前只改本地，進度即時更新）。 */
  const toggleChecklist = (id: string, key: "checked" | "notApplicable") => {
    setChecklistDraft((current) => {
      const row = current.find((entry) => entry.id === id);
      if (!row) {
        return [
          ...current,
          { id, checked: key === "checked", notApplicable: key === "notApplicable" },
        ];
      }
      const next = {
        ...row,
        [key]: !row[key],
        ...(key === "notApplicable" && !row.notApplicable ? { checked: false } : {}),
      };
      return current.map((entry) => (entry.id === id ? next : entry));
    });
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
    const result = updateReviewFormState(
      item,
      { formChecklist: checklistDraft },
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
    const { category, subCategory, template, formFields, fields } =
      wizardContextFor(item);
    const progress = computeWizardProgress({
      reviewCase: item,
      template,
      fields,
      checklist: checklistDraft,
      publicSignature: publicSigDraft,
      subCategory,
    });
    // v2 送組長判定（Q1）：適用內容關皆 100% 才算完成；廢止案只看廢止理由。
    const readiness = isV2 && item.status === "待完成內容"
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
        return progress.published ? "✓ 已公告" : progress.publishable ? "可公告" : "待完成";
      }
      if (step.pct === null) return "不適用・不計入進度";
      return step.pct >= 100 ? "✓ 已完成" : `${step.pct}%・${step.detail}`;
    };
    const draftById = new Map(checklistDraft.map((row) => [row.id, row]));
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

    const renderPhasePanel = (phase: "專業審查" | "行政審查") => {
      const rows = item.approvalSteps
        .map((step, stepIndex) => ({ step, stepIndex }))
        .filter(({ step }) => step.phase === phase);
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
                        第 {stepIndex + 1} 關 · {step.phase} · {step.role}
                        {step.assigneeName ? `（${maskName(step.assigneeName)}）` : ""}
                      </b>
                      <small>
                        {step.decision}
                        {showStepSignature && step.decidedBy ? ` · ${maskName(step.decidedBy)}` : ""}
                        {showStepSignature && step.decidedAt ? ` · 簽屬日 ${step.decidedAt.slice(0, 10)}` : ""}
                        {step.note ? ` · ${step.note}` : ""}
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
          {(item.status === "待指派" || item.status === "待組長分派") && phase === "專業審查" && (
            <>
              {isV2 && item.kind === "廢止" ? (
                (isLeader || isAdmin) ? (
                  <>
                    <p className="settings-note">
                      廢止案不經組員審核：組長確認後直接送行政審查（執行幹事→召集人→副主任）。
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
          {item.status === "審核中" && currentStep && currentStep.phase === phase && (
            <>
              {!currentStep.assigneeId && canAssignStep && (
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
              {gate?.ok ? (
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
                      <p className="settings-note">
                        本關審查者無法在系統預先指定（如醫師、外部專家），以打字簽名方式簽核。
                        送出日期即為簽屬日期，送出後系統自動帶入當日日期，不需另填簽名日期。
                      </p>
                    </>
                  )}
                  <label className="form-field">
                    核准意見／退回原因（退回、退回上一關時必填）
                    <textarea
                      className="text-input"
                      value={decisionNote}
                      onChange={(event) => setDecisionNote(event.target.value)}
                      placeholder="退回／退回上一關時請填寫具體原因；核准可留空"
                    />
                  </label>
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
                      退回修改
                    </button>
                    <button
                      type="button"
                      className="button button-primary"
                      onClick={() => void decide(item, "核准")}
                      disabled={saving}
                    >
                      核准
                      {index === item.approvalSteps.length - 1
                        ? "（最後一關：核准生效）"
                        : "，進下一關"}
                    </button>
                  </div>
                </>
              ) : (
                <p className="capa-warning-inline">
                  目前第 {index + 1} 關（{currentStep.phase} · {currentStep.role}）待審：
                  {gate?.reason ?? ""}
                </p>
              )}
            </>
          )}
        </>
      );
    };

    return (
      <div className="review-wizard">
        <div className="review-wizard-progress">
          <div className="review-wizard-progress-head">
            <span>
              整體進度 —— 目前在第 {wizardStep + 1} 關：
              {WIZARD_STEP_LABELS[wizardStep].label}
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
                  ? `公告 ${progress.published ? "已公告" : progress.publishable ? "可公告" : "待完成"}`
                  : step.pct === null
                    ? `${step.label} 不適用・不計入`
                    : `${step.pct >= 100 ? "✓ " : ""}${step.label} ${step.pct}%`}
              </span>
            ))}
            <span>※ 不適用項目不列入計算</span>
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
                  ? progress.published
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
                  ? progress.published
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
                修訂內容與理由（修訂案必填）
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
                影響範圍
                <input
                  className="text-input"
                  value={submissionDraft.impactScope}
                  onChange={(event) =>
                    setSubmissionDraft((current) => ({ ...current, impactScope: event.target.value }))
                  }
                  placeholder="影響範圍"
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
              {item.impactScope && (
                <p>
                  <b>影響範圍：</b>
                  {item.impactScope}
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
            （衛教教材的內容多一項民眾表面效度）。標示「本案不適用」的項目不列入進度追蹤、
            不計入完成度分母。
          </p>
          {!canEditForm && (
            <p className="capa-warning-inline">
              確認事項僅提出人或管理員於待指派／審核中可修改；你目前僅可檢視。
            </p>
          )}
          {checklistGroups.map((group) => (
            <div key={group.group}>
              <p className="review-wizard-group-title">
                {group.group}
                <span className="review-wizard-kind-badge">
                  {group.group === "大綱" || group.group === "編排" || group.group === "日期"
                    ? "類別專屬"
                    : "共通"}
                </span>
              </p>
              {group.items.map((field) => {
                const state = draftById.get(field.id);
                const notApplicable =
                  state?.notApplicable ??
                  isCheckItemDefaultNotApplicable(field, subCategory);
                const checked = state?.checked ?? false;
                return (
                  <div
                    key={field.id}
                    className={`review-wizard-check${notApplicable ? " na" : ""}`}
                  >
                    <button
                      type="button"
                      className="review-wizard-check-btn"
                      disabled={!canEditForm || notApplicable}
                      onClick={() => toggleChecklist(field.id, "checked")}
                      aria-pressed={checked}
                      aria-label={field.text}
                    >
                      <span className="review-wizard-box">{checked ? "✓" : ""}</span>
                      <span>{field.text}</span>
                    </button>
                    <button
                      type="button"
                      className="button button-outline button-sm"
                      disabled={!canEditForm}
                      onClick={() => toggleChecklist(field.id, "notApplicable")}
                    >
                      {notApplicable ? "取消不適用" : "本案不適用"}
                    </button>
                  </div>
                );
              })}
            </div>
          ))}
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
        </section>

        <section className={panelClass(2)} aria-label="民眾簽名">
          <h3>
            3．民眾簽名{" "}
            <span className="review-wizard-step-status">{stepStatusText(2)}</span>
          </h3>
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
        </section>

        <section className={panelClass(3)} aria-label="專業審查">
          <h3>
            4．專業審查{" "}
            <span className="review-wizard-step-status">{stepStatusText(3)}</span>
          </h3>
          {renderPhasePanel("專業審查")}
        </section>

        <section className={panelClass(4)} aria-label="行政審查">
          <h3>
            5．行政審查{" "}
            <span className="review-wizard-step-status">{stepStatusText(4)}</span>
          </h3>
          {renderPhasePanel("行政審查")}
        </section>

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
            {progress.published
              ? `已公告（核准生效 ${item.updatedAt.slice(0, 10)}）`
              : progress.publishable
                ? "可公告：全部適用關卡已完成，待最後一關核准生效後公告。"
                : `待完成：整體進度 ${progress.overall}%，尚有適用關卡未完成。`}
          </p>
          <p>
            <b>公告日期：</b>
            {progress.published ? item.updatedAt.slice(0, 10) : "—"}
          </p>
        </section>

        <div className="review-wizard-foot">
          <span>
            第 {wizardStep + 1} / 6 關：{WIZARD_STEP_LABELS[wizardStep].label}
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
                setWizardStep((step) => Math.min(WIZARD_STEP_LABELS.length - 1, step + 1))
              }
              disabled={wizardStep === WIZARD_STEP_LABELS.length - 1}
            >
              {wizardStep === WIZARD_STEP_LABELS.length - 2 ? "到最後一關：公告 →" : "下一關 →"}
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

  const renderCase = (item: ReviewCase) => {
    const index = currentCaseStepIndex(item);
    const currentStep = index >= 0 ? item.approvalSteps[index] : null;
    const expanded = expandedId === item.id;
    return (
      <div key={item.id} data-case-id={item.id} className={`panel${highlightedCaseId === item.id ? " review-case-highlight" : ""}`}>
        <div className="capa-approval-row">
          <span className={`approval-dot${item.status === "核准生效" ? " approved" : item.status === "退回" ? " rejected" : ""}`}>
            {item.kind === "審閱" ? "閱" : item.kind === "修訂" ? "修" : item.kind === "制定" ? "製" : "廢"}
          </span>
          <div>
            <b>{item.targetCode || "—"} · {item.targetName || "—"}（{item.targetVersion}）· {item.kind}{item.flowVersion === "v2" ? " · 新流程" : " · 舊流程"}</b>
            <small>
              {item.status}
              {item.status === "待完成內容" ? "（待提出人完成審查表內容，可暫存）" : ""}
              {item.status === "待組長分派" ? (item.kind === "廢止" ? "（待組長直接送行政審查）" : "（待組長分派組員）") : ""}
              {item.status === "待指派" ? ` · 待組長收案（${item.leaderNames.length > 0 ? item.leaderNames.map(maskName).join("、") : "尚未指派組長"}）` : ""}
              {item.status === "審核中" && currentStep ? ` · 目前第 ${index + 1} 關（${currentStep.role}）` : ""}
              {` · 提出人 ${item.submittedByName ? maskName(item.submittedByName) : "—"} · ${item.submittedAt.slice(0, 10)}`}
              {item.returnCount > 0 ? ` · 已退回 ${item.returnCount} 次` : ""}
              {(item.reviewGroupId || item.reviewWorkGroupId) ? ` · 負責組別：${groupName(item.reviewGroupId) || "—"}${item.reviewWorkGroupId ? `／${groupName(item.reviewWorkGroupId) || "—"}` : ""}` : ""}
            </small>
          </div>
          <div className="approval-actions">
            <button type="button" className="button button-outline button-sm" onClick={() => openCaseWizard(item)}>
              {expanded ? "收合" : "看審查表"}
            </button>
          </div>
        </div>
        {expanded && renderWizard(item)}
      </div>
    );
  };

  return (
    <div className="my-review-page">
      <PageHeading page="my-review" />
      <p className="settings-note">
        輪到你這一關的審查表案（審閱／修訂／廢止／制定）：新流程的案先由提出人完成審查表內容（待完成內容，可暫存），送組長後由負責小組組長分派組員（廢止案直接送行政審查），分派後進五關；
        審查員關只認被指派者一人，未指派無人可審。核准生效後才套用到文件（審閱更新審閱日期、修訂升版列正式、廢止改廢止、制定初版列正式）。
      </p>
      {launchNotice && <div className="review-launch-notice" role="status">{launchNotice}<button type="button" aria-label="關閉提示" onClick={() => setLaunchNotice("")}><X size={16} /></button></div>}
      {error && <div className="capa-error" role="alert"><AlertTriangle size={17} />{error}<button aria-label="關閉錯誤" onClick={() => setError("")}><X size={16} /></button></div>}
      {loading ? (
        <p className="muted-text" role="status">正在載入待審案件…</p>
      ) : (
        <>
          <ListPanel title="輪到我處理" count={myCases.length}>
            {myCases.length === 0 ? (
              <p className="muted-text">目前沒有輪到你的審查表案。</p>
            ) : (
              myCases.map((item) => renderCase(item))
            )}
          </ListPanel>
          <ListPanel title="我提出的案件" count={mySubmitted.length}>
            {mySubmitted.length === 0 ? (
              <p className="muted-text">你尚未提出審查表案。</p>
            ) : (
              mySubmitted.map((item) => renderCase(item))
            )}
          </ListPanel>
        </>
      )}
      {saving && <p className="muted-text" role="status">儲存中…</p>}
    </div>
  );
}
