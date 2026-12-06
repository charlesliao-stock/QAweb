/**
 * 待我審核（v1.89.27 第二批，計畫 §4；第三批接指標案生效套用）：
 * 列出輪到登入者這一關的審查表案（依 approvalSteps 待審關卡＋指派／scope 比對），
 * 可通過／退回（退回須填原因）、看審查表、組長可在此指派審查員。
 * 七階＝提出申請（第 1 階）＋六關審核（第 2–7 階：審查員→督導→組長→
 * 執行幹事→召集人→副主任），以 DEFAULT_APPROVAL_TEMPLATE_STEPS 為準。
 * 核准生效後由本頁把 effect 套用到目標文件／指標（文件：審閱→更新審閱日期；
 * 修訂→升版列正式＋寫版本快照；廢止→改廢止。指標：審閱→更新審閱日期；
 * 修訂→更新修訂日期、不升版；廢止→改停用，歷史區間資料保留查詢）；退回時恢復狀態。
 */
import { useEffect, useMemo, useState } from "react";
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
  type OrgUserInput,
} from "../lib/orgStructure";
import {
  diffGuidelineDoc,
  loadGuidelineDocVersionSnapshot,
  loadGuidelineDocs,
  nextDocumentVersion,
  saveGuidelineDoc,
  saveGuidelineDocVersionSnapshot,
  type ApprovalActor,
  type GuidelineDoc,
} from "../lib/documents";
import {
  assignCaseReviewer,
  assignCaseStepAssignee,
  canDecideCaseStep,
  currentCaseStepIndex,
  decideCaseStep,
  docStatusAfterCaseReturn,
  indicatorStatusAfterCaseEffect,
  isCasePendingFor,
  loadReviewCases,
  saveReviewCase,
  type ReviewCase,
  type ReviewCaseEffect,
} from "../lib/reviewCases";

export function MyReviewPage({ onAction }: { onAction: (message: string) => void }) {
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
  const [indicators, setIndicators] = useState<
    Array<{ id: string; code: string; name: string; status: string }>
  >([]);
  const [users, setUsers] = useState<OrgUserInput[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [expandedId, setExpandedId] = useState("");
  const [decisionNote, setDecisionNote] = useState("");
  const [assignMemberId, setAssignMemberId] = useState("");
  const [expertAssignId, setExpertAssignId] = useState("");
  const [expertAssignName, setExpertAssignName] = useState("");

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
            memberships: parseMemberships(data.memberships, {
              roles: Array.isArray(data.roles) ? data.roles.map(String) : [],
              groupIds: Array.isArray(data.groupIds) ? data.groupIds.map(String) : [],
            }),
          };
        }),
      );
    } catch (cause) {
      setError(toErrorMessage(cause, "無法載入待審案件；請確認登入狀態與資料權限。"));
    } finally {
      setLoading(false);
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

  // 輪到登入者的案件：待指派（組長收案）或審核中（目前待審關卡可由登入者決定）。
  const myCases = useMemo(
    () =>
      cases
        .filter((item) => isCasePendingFor(item, actor, scopeFor(item)))
        .sort((a, b) => (a.status === b.status ? b.createdAt.localeCompare(a.createdAt) : a.status === "待指派" ? -1 : 1)),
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
    const result = decideCaseStep(item, index, actor, decision, decisionNote, scopeFor(item));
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

  const assignExpert = async (item: ReviewCase) => {
    const index = currentCaseStepIndex(item);
    if (index < 0) { setError("目前無待審關卡。"); return; }
    const result = assignCaseStepAssignee(item, index, expertAssignId, expertAssignName, { id: actorId, name: actorName });
    if (!result.ok || !result.reviewCase) { setError(result.reason); return; }
    setSaving(true);
    setError("");
    try {
      await saveReviewCase(result.reviewCase, { id: actorId, name: actorName }, "指派審查人", `${item.targetCode}｜第 ${index + 1} 關指派 ${expertAssignName.trim()}`);
      updateCaseLocal(result.reviewCase);
      setExpertAssignId("");
      setExpertAssignName("");
      onAction(`第 ${index + 1} 關已指派 ${expertAssignName.trim()}`);
    } catch (cause) {
      setError(toErrorMessage(cause, "指派儲存失敗，請確認權限與資料庫連線。"));
    } finally {
      setSaving(false);
    }
  };

  const renderCase = (item: ReviewCase) => {
    const scope = scopeFor(item);
    const index = currentCaseStepIndex(item);
    const currentStep = index >= 0 ? item.approvalSteps[index] : null;
    const gate = currentStep ? canDecideCaseStep(item, index, actor, scope) : null;
    const isLeader = item.leaderIds.includes(actorId);
    const members = item.reviewWorkGroupId ? findWorkGroupMembers(users, item.reviewWorkGroupId) : [];
    const expanded = expandedId === item.id;
    return (
      <div key={item.id} className="panel">
        <div className="capa-approval-row">
          <span className={`approval-dot${item.status === "核准生效" ? " approved" : item.status === "退回" ? " rejected" : ""}`}>
            {item.kind === "審閱" ? "閱" : item.kind === "修訂" ? "修" : "廢"}
          </span>
          <div>
            <b>{item.targetCode || "—"} · {item.targetName || "—"}（{item.targetVersion}）· {item.kind}</b>
            <small>
              {item.status}
              {item.status === "待指派" ? ` · 待組長收案（${item.leaderNames.length > 0 ? item.leaderNames.map(maskName).join("、") : "尚未指派組長"}）` : ""}
              {item.status === "審核中" && currentStep ? ` · 目前第 ${index + 1} 關（${currentStep.role}）` : ""}
              {` · 提出人 ${item.submittedByName ? maskName(item.submittedByName) : "—"} · ${item.submittedAt.slice(0, 10)}`}
              {item.returnCount > 0 ? ` · 已退回 ${item.returnCount} 次` : ""}
            </small>
          </div>
          <div className="approval-actions">
            <button type="button" className="button button-outline button-sm" onClick={() => setExpandedId(expanded ? "" : item.id)}>
              {expanded ? "收合" : "看審查表"}
            </button>
          </div>
        </div>
        {expanded && (
          <>
            {item.submitNote && <p><b>審閱說明：</b>{item.submitNote}</p>}
            {item.revisionContent && <p><b>修訂內容與理由：</b>{item.revisionContent}</p>}
            {item.abolishReason && <p><b>廢止理由：</b>{item.abolishReason}</p>}
            {item.impactScope && <p><b>影響範圍：</b>{item.impactScope}</p>}
            {item.alternativeDoc && <p><b>替代文件：</b>{item.alternativeDoc}</p>}
            {item.revisionOfVersion && <p><b>修訂自舊版：</b>{item.revisionOfVersion}</p>}
            {item.revisionDiff.length > 0 && (
              <>
                <h3>修訂對照（新舊 diff）</h3>
                {item.revisionDiff.map((line, lineIndex) => (
                  <p key={`${lineIndex}-${line.slice(0, 12)}`}>• {line}</p>
                ))}
              </>
            )}
            <h3>七階進度（提出申請＋共 {item.approvalSteps.length} 關審核）</h3>
            <div className="capa-approval-list">
              {item.approvalSteps.map((step, stepIndex) => (
                <div className="capa-approval-row" key={`${step.phase}-${step.role}-${stepIndex}`}>
                  <span className={`approval-dot ${step.decision === "核准" ? "approved" : step.decision === "退回" ? "rejected" : ""}`}>{step.decision === "核准" ? "✓" : stepIndex + 1}</span>
                  <div>
                    <b>第 {stepIndex + 1} 關 · {step.phase} · {step.role}{step.assigneeName ? `（${maskName(step.assigneeName)}）` : ""}</b>
                    <small>{step.decision}{step.decidedBy ? ` · ${maskName(step.decidedBy)}` : ""}{step.decidedAt ? ` · ${step.decidedAt.slice(0, 10)}` : ""}{step.note ? ` · ${step.note}` : ""}</small>
                  </div>
                </div>
              ))}
            </div>
            {item.lastReturnReason && <p><b>最近一次退回原因：</b>{item.lastReturnReason}</p>}
            {item.status === "待指派" && (isLeader || isAdmin) && (
              <>
                <p className="settings-note">組長收案：指派一位組員任審查員（一次一位，同一案一人一角），指派完成案件進入審核中。</p>
                {members.length === 0 ? (
                  <p className="capa-warning-inline">此案未綁定工作小組或小組尚無組員，請先到文件管理補綁定負責審核工作小組。</p>
                ) : (
                  <div className="approval-actions">
                    <select className="text-input" value={assignMemberId} onChange={(event) => setAssignMemberId(event.target.value)} aria-label="指派組員">
                      <option value="">（請選組員）</option>
                      {members.map((member) => (
                        <option key={member.staffId} value={member.staffId}>{member.name}（{member.staffId}）</option>
                      ))}
                    </select>
                    <button type="button" className="button button-primary" onClick={() => void assignReviewer(item)} disabled={saving || !assignMemberId}>指派審查員</button>
                  </div>
                )}
              </>
            )}
            {item.status === "待指派" && !isLeader && !isAdmin && (
              <p className="capa-warning-inline">待組長收案指派審查員（組長：{item.leaderNames.length > 0 ? item.leaderNames.map(maskName).join("、") : "尚未指派組長"}）。</p>
            )}
            {item.status === "審核中" && currentStep && currentStep.role === "專家" && !currentStep.assigneeId && canEdit && (
              <div className="approval-actions">
                <input className="text-input" value={expertAssignId} onChange={(event) => setExpertAssignId(event.target.value)} placeholder="專家職編" aria-label="專家職編" />
                <input className="text-input" value={expertAssignName} onChange={(event) => setExpertAssignName(event.target.value)} placeholder="專家姓名" aria-label="專家姓名" />
                <button type="button" className="button button-secondary" onClick={() => void assignExpert(item)} disabled={saving}>指定專家</button>
              </div>
            )}
            {item.status === "審核中" && currentStep && (
              <>
                {gate?.ok ? (
                  <>
                    <label className="form-field">核准意見／退回原因（退回時必填）
                      <textarea className="text-input" value={decisionNote} onChange={(event) => setDecisionNote(event.target.value)} placeholder="退回時請填寫具體原因；核准可留空" />
                    </label>
                    <div className="capa-action-bar">
                      <button type="button" className="button button-secondary" onClick={() => void decide(item, "退回")} disabled={saving}>退回修改</button>
                      <button type="button" className="button button-primary" onClick={() => void decide(item, "核准")} disabled={saving}>核准{index === item.approvalSteps.length - 1 ? "（最後一關：核准生效）" : "，進下一關"}</button>
                    </div>
                  </>
                ) : (
                  <p className="capa-warning-inline">目前第 {index + 1} 關（{currentStep.phase} · {currentStep.role}）待審：{gate?.reason ?? ""}</p>
                )}
              </>
            )}
            {item.history.length > 0 && (
              <>
                <h3>審查表案軌跡</h3>
                {item.history.map((entry, entryIndex) => (
                  <p key={`${entry.at}-${entryIndex}`}><small>{entry.at.slice(0, 10)} {entry.actorName ? maskName(entry.actorName) : ""}：{entry.action}{entry.note ? `（${entry.note}）` : ""}</small></p>
                ))}
              </>
            )}
          </>
        )}
      </div>
    );
  };

  return (
    <div className="my-review-page">
      <PageHeading page="my-review" />
      <p className="settings-note">
        輪到你這一關的審查表案（審閱／修訂／廢止）：待指派的案由負責小組組長收案指派審查員，指派後進七階；
        審查員關只認被指派者一人，未指派無人可審。核准生效後才套用到文件（審閱更新審閱日期、修訂升版列正式、廢止改廢止）。
      </p>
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
