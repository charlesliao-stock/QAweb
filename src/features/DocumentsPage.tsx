/**
 * 文件管理（第 2 期：審核流程）。
 *
 * 第 1 期：清單＋查詢、新增／編輯、狀態切換、品管審核表欄位佔位。
 * 第 2 期：T1 B 動態簽核模板（依文件種類開關／排序關卡，預設附件三段）、
 *   兩段審查閘門（專業全過才進行政）、退回必填原因且不限次數重送、
 *   自審阻擋、審核完成才列正式文件；T4 提醒只存設定佔位，不做自動提醒。
 * 未做（第 3 期以後）：版本凍結、定期修審自動提醒、編號自動產生與
 *   舊文件批次匯入、閱讀簽收、廢止審核。
 * 資料走 guidelineDocs 集合，經 src/lib/db.ts 雙寫；
 * 模板與 T4 設定存 systemParams/documentApprovalSettings（管理員可寫）。
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, ChevronLeft, Plus, RefreshCw, X } from "lucide-react";
import "./capa/capa.css";
import {
  EmptyState,
  FilterPanel,
  FilterSearchField,
  FormSelect,
  ListPanel,
  Modal,
  PageHeading,
  SortableTh,
  useTableSort,
} from "../components/ui";
import { useAuth } from "../lib/auth";
import { usePermissions } from "../lib/usePermissions";
import { maskName } from "../lib/mask";
import { toErrorMessage } from "../lib/errors";
import {
  DEFAULT_APPROVAL_TEMPLATE_STEPS,
  DOCUMENT_CATEGORIES,
  DOCUMENT_STATUSES,
  DOCUMENT_SUBCATEGORIES,
  REVIEW_CONFIRM_ITEMS,
  abolishPrecheck,
  assignApprovalStepAssignee,
  canDecideStep,
  cloneTemplateSteps,
  currentApprovalStepIndex,
  decideApprovalStep,
  emptyGuidelineDoc,
  filterGuidelineDocs,
  isFormalDocument,
  loadApprovalSettings,
  loadGuidelineDocs,
  newGuidelineDocId,
  normalizeGuidelineDoc,
  professionalReviewComplete,
  resolveApprovalTemplateSteps,
  saveApprovalSettings,
  saveGuidelineDoc,
  submitForReview,
  templateKeyFor,
  validateTemplateSteps,
  type ApprovalActor,
  type DocumentApprovalSettings,
  type DocumentApprovalTemplateStep,
  type DocumentCategory,
  type DocumentStatus,
  type GuidelineDoc,
} from "../lib/documents";

type SortKey = "code" | "name" | "category" | "owner" | "version" | "status" | "nextReviewDate" | "updatedAt";

const STATUS_PILL: Record<DocumentStatus, string> = {
  草稿: "muted",
  送審中: "blue",
  正式: "green",
  廢止: "muted",
};

export function DocumentsPage({ onAction }: { onAction: (message: string) => void }) {
  const { user } = useAuth();
  const { isAdmin } = usePermissions();
  const roles = user?.roles ?? [];
  // 寫入規則只放行品管組執行幹事與系統管理員；前端同口徑收斂按鈕，
  // 後端規則仍是最後一道防線（非幹事寫入會被規則擋下並顯示錯誤）。
  const canEdit = isAdmin || roles.includes("品管組執行幹事");
  const canSeeAll = canEdit;
  const actorId = user?.staffId ?? "demo";
  const actorName = user?.name ?? "展示使用者";

  const [docs, setDocs] = useState<GuidelineDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [keywordDraft, setKeywordDraft] = useState("");
  const [keyword, setKeyword] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [draft, setDraft] = useState<GuidelineDoc | null>(null);
  const [abolishOpen, setAbolishOpen] = useState(false);
  const [abolishReason, setAbolishReason] = useState("");
  // 第 2 期：審核流程狀態
  const [settings, setSettings] = useState<DocumentApprovalSettings | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [templateKey, setTemplateKey] = useState("預設");
  const [templateSteps, setTemplateSteps] = useState<DocumentApprovalTemplateStep[]>(() => cloneTemplateSteps());
  const [remindDaysText, setRemindDaysText] = useState("30");
  const [remindTimes, setRemindTimes] = useState(1);
  const [escalateRole, setEscalateRole] = useState("");
  const [manualRemindEnabled, setManualRemindEnabled] = useState(true);
  const [decisionNote, setDecisionNote] = useState("");
  const [assignId, setAssignId] = useState("");
  const [assignName, setAssignName] = useState("");
  const [formalOnly, setFormalOnly] = useState(false);
  const [settingsSaving, setSettingsSaving] = useState(false);

  const actor: ApprovalActor = {
    id: actorId,
    name: actorName,
    roles,
    title: user?.title ?? "",
    isAdmin,
  };
  // 具名指派（專家／審查員）：管理員／幹事可指派；審查員另由組長分配。
  const canAssign = canEdit || roles.includes("組長");

  const reload = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setDocs(await loadGuidelineDocs());
    } catch (cause) {
      setError(toErrorMessage(cause, "無法載入文件資料；請確認登入狀態與資料權限。"));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void reload(); }, [reload]);

  // 審核設定（模板＋T4 佔位）：讀不到／未建過時用預設，頁面不因此報錯。
  useEffect(() => {
    let alive = true;
    loadApprovalSettings()
      .then((value) => { if (alive) setSettings(value); })
      .catch(() => { if (alive) setSettings(null); });
    return () => { alive = false; };
  }, []);

  // 切換模板對象時，載入該對象的關卡（未設定者用預設七關）。
  const openTemplateFor = (key: string) => {
    setTemplateKey(key);
    const steps = settings ? resolveApprovalTemplateSteps(settings.templates, key.includes("／") ? key.split("／")[0] : key, key.includes("／") ? key.split("／")[1] : "") : cloneTemplateSteps();
    setTemplateSteps(steps);
    if (settings) {
      setRemindDaysText(settings.review.remindDaysBefore.join("、"));
      setRemindTimes(settings.review.remindTimes);
      setEscalateRole(settings.review.overdueEscalateRole);
      setManualRemindEnabled(settings.review.manualRemindEnabled);
    }
  };

  const moveTemplateStep = (index: number, delta: number) => {
    setTemplateSteps((current) => {
      const next = [...current];
      const target = index + delta;
      if (target < 0 || target >= next.length) return current;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const saveSettings = async () => {
    if (!settings) return;
    const check = validateTemplateSteps(templateSteps);
    if (!check.ok) { setError(check.reason); return; }
    const days = remindDaysText.split("、").map((item) => Number(item.trim())).filter((item) => Number.isFinite(item) && item > 0);
    if (days.length === 0) { setError("提醒天數請填至少一個正整數（以頓號分隔，例如 60、30、7）。"); return; }
    setSettingsSaving(true);
    setError("");
    try {
      const next: DocumentApprovalSettings = {
        templates: { ...settings.templates, [templateKey]: cloneTemplateSteps(templateSteps) },
        review: {
          remindDaysBefore: days,
          remindTimes: Math.max(1, Math.floor(remindTimes) || 1),
          overdueEscalateRole: escalateRole.trim(),
          manualRemindEnabled,
        },
      };
      await saveApprovalSettings(next, { id: actorId, name: actorName });
      setSettings(next);
      onAction("審核模板與定期審閱設定已儲存（提醒自動排程是第 4 期，本期只存設定）");
    } catch (cause) {
      setError(toErrorMessage(cause, "設定儲存失敗，請確認系統管理權限與資料庫連線。"));
    } finally {
      setSettingsSaving(false);
    }
  };

  const persistReviewedDoc = async (value: GuidelineDoc, action: string, detail: string) => {
    setSaving(true);
    setError("");
    try {
      await saveGuidelineDoc(value, { id: actorId, name: actorName }, action, detail);
      setDocs((current) => [value, ...current.filter((item) => item.id !== value.id)]);
      onAction(detail);
    } catch (cause) {
      setError(toErrorMessage(cause, "儲存失敗，請確認文件管理權限與資料庫連線。"));
    } finally {
      setSaving(false);
    }
  };

  const submitDoc = async () => {
    if (!selected || !canEdit) return;
    const stepsForDoc = resolveApprovalTemplateSteps(settings?.templates ?? {}, selected.category, selected.subCategory);
    const result = submitForReview(selected, stepsForDoc, { id: actorId, name: actorName });
    if (!result.ok || !result.doc) { setError(result.reason); return; }
    setDecisionNote("");
    await persistReviewedDoc(result.doc, "送審文件", `已送審（${result.doc.templateKey}模板，共 ${result.doc.approvalSteps.length} 關）`);
  };

  const decideStep = async (decision: "核准" | "退回") => {
    if (!selected) return;
    const index = currentApprovalStepIndex(selected);
    if (index < 0) { setError("目前無待審關卡。"); return; }
    const result = decideApprovalStep(selected, index, actor, decision, decisionNote);
    if (!result.ok || !result.doc) { setError(result.reason); return; }
    setDecisionNote("");
    await persistReviewedDoc(
      result.doc,
      decision === "核准" ? "審核核准" : "審核退回",
      decision === "核准"
        ? result.doc.status === "正式" ? "全部核准，已列為正式文件，可用於審查" : `第 ${index + 1} 關核准`
        : `第 ${index + 1} 關退回修改（原因：${decisionNote.trim()}），請修改後重送`,
    );
  };

  const assignStep = async () => {
    if (!selected) return;
    const index = currentApprovalStepIndex(selected);
    if (index < 0) { setError("目前無待審關卡。"); return; }
    const result = assignApprovalStepAssignee(selected, index, assignId, assignName, { id: actorId, name: actorName });
    if (!result.ok || !result.doc) { setError(result.reason); return; }
    setAssignId("");
    setAssignName("");
    await persistReviewedDoc(result.doc, "指派審查人", `第 ${index + 1} 關（${selected.approvalSteps[index].role}）已指派 ${assignName.trim()}`);
  };

  const manualRemind = async () => {
    if (!selected) return;
    await persistReviewedDoc(
      selected,
      "手動發出定期審閱催繳",
      "已記錄手動催繳（第 4 期佔位：只記軌跡，未實際發通知；自動提醒排程是第 4 期）",
    );
  };

  // 適用單位範圍：指定單位的文件，非適用單位且非管理員／幹事者不列出
  //（第 1 期只做清單層過濾；誰可審查的範圍判斷見第 2 期）。
  const visibleDocs = useMemo(() => {
    if (canSeeAll) return docs;
    const unitCode = user?.unitCode ?? "";
    return docs.filter(
      (item) => item.scope === "全院" || item.scopeUnitCodes.includes(unitCode),
    );
  }, [docs, canSeeAll, user?.unitCode]);

  const filtered = useMemo(() => {
    const rows = filterGuidelineDocs(visibleDocs, { keyword, category: categoryFilter, status: statusFilter });
    return formalOnly ? rows.filter((item) => isFormalDocument(item)) : rows;
  }, [visibleDocs, keyword, categoryFilter, statusFilter, formalOnly]);
  const { sortedRows, sort, toggleSort } = useTableSort<GuidelineDoc, SortKey>(filtered, {
    code: (row) => row.code,
    name: (row) => row.name,
    category: (row) => row.category,
    owner: (row) => row.ownerName || row.ownerUnit,
    version: (row) => row.version,
    status: (row) => row.status,
    nextReviewDate: (row) => row.nextReviewDate,
    updatedAt: (row) => row.updatedAt,
  }, { key: "updatedAt", direction: "desc" });
  const SortTh = ({ label, k }: { label: string; k: SortKey }) => (
    <SortableTh label={label} sortKey={k} sort={sort} onSort={toggleSort} />
  );

  const selected = visibleDocs.find((item) => item.id === selectedId) ?? null;
  const inDetail = selected != null;

  const openCreate = () => {
    if (!canEdit) return;
    setDraft({ ...emptyGuidelineDoc(), id: newGuidelineDocId(), ownerId: actorId, ownerName: actorName, ownerUnit: user?.unitName ?? user?.unitCode ?? "", createdAt: "", updatedAt: "", createdBy: actorId, updatedBy: actorId });
    setFormOpen(true);
  };
  const openEdit = () => {
    if (!selected || !canEdit) return;
    if (selected.status === "送審中") { setError("送審中不可編輯；退回修改後回到草稿再編輯。"); return; }
    setDraft(structuredClone(selected));
    setFormOpen(true);
  };
  const updateDraft = (patch: Partial<GuidelineDoc>) =>
    setDraft((current) => (current ? { ...current, ...patch } : current));

  const saveForm = async () => {
    if (!draft) return;
    if (!draft.code.trim()) { setError("請填寫編號（格式與既有編號沿用問題見 T12，第 1 期先手填）。"); return; }
    if (!draft.name.trim()) { setError("請填寫文件名稱／主題。"); return; }
    setSaving(true);
    setError("");
    try {
      const isNew = !docs.some((item) => item.id === draft.id);
      const value: GuidelineDoc = {
        ...normalizeGuidelineDoc(draft.id, draft),
        code: draft.code.trim(),
        name: draft.name.trim(),
        createdAt: isNew ? new Date().toISOString() : draft.createdAt,
        createdBy: isNew ? actorId : draft.createdBy,
        updatedBy: actorId,
      };
      await saveGuidelineDoc(value, { id: actorId, name: actorName }, isNew ? "建立文件" : "編輯文件");
      setDocs((current) => [value, ...current.filter((item) => item.id !== value.id)]);
      setSelectedId(value.id);
      setFormOpen(false);
      setDraft(null);
      onAction(isNew ? "文件已建立" : "文件已儲存");
    } catch (cause) {
      setError(toErrorMessage(cause, "儲存失敗，請確認文件管理權限與資料庫連線。"));
    } finally {
      setSaving(false);
    }
  };

  const abolish = async () => {
    if (!selected || !canEdit) return;
    const reason = abolishReason.trim();
    if (!reason) { setError("廢止時必須填寫理由。"); return; }
    const check = abolishPrecheck(selected);
    if (!check.ok) { setError(check.reason); return; }
    setSaving(true);
    setError("");
    try {
      const value: GuidelineDoc = { ...selected, status: "廢止", abolishReason: reason, updatedBy: actorId };
      await saveGuidelineDoc(value, { id: actorId, name: actorName }, "廢止文件", reason);
      setDocs((current) => [value, ...current.filter((item) => item.id !== value.id)]);
      setAbolishOpen(false);
      setAbolishReason("");
      onAction("文件已廢止（第 1 期佔位：第 2 期廢止審核上線後，廢止須走審核流程）");
    } catch (cause) {
      setError(toErrorMessage(cause, "廢止失敗，請確認文件管理權限與資料庫連線。"));
    } finally {
      setSaving(false);
    }
  };

  const subCategories = draft ? DOCUMENT_SUBCATEGORIES[draft.category] : [];
  const checkedCount = draft
    ? REVIEW_CONFIRM_ITEMS.filter((item) => draft.reviewForm.confirmChecked[item]).length
    : 0;
  // 模板設定對象：預設＋五類＋有子類的類別／子類（不新增關卡名稱，只開關／排序）。
  const templateKeyOptions = useMemo(() => {
    const keys = ["預設", ...DOCUMENT_CATEGORIES];
    for (const category of DOCUMENT_CATEGORIES) {
      for (const sub of DOCUMENT_SUBCATEGORIES[category]) keys.push(`${category}／${sub}`);
    }
    return keys;
  }, []);
  // 內頁審核區共用：目前待審關卡、是否可由登入者決定、專業段是否完成。
  const currentStepIndex = selected ? currentApprovalStepIndex(selected) : -1;
  const currentStep = selected && currentStepIndex >= 0 ? selected.approvalSteps[currentStepIndex] : null;
  const currentGate = selected && currentStep ? canDecideStep(selected, currentStepIndex, actor) : null;
  const professionalDone = selected ? professionalReviewComplete(selected) : false;

  return (
    <div className="documents-page">
      <PageHeading
        page="documents"
        action={canEdit ? <button className="button button-primary" onClick={openCreate}><Plus size={16} />新增文件</button> : undefined}
      />
      <p className="settings-note">
        第 2 期審核流程：動態簽核模板（預設附件三段：專業審查 2 位專家＋督導→行政審查 審查員→組長→品管組召集人→副主任）、專業全過才進行政、退回必填原因且不限次數重送、送審者不可自審；審核完成才列正式文件、才能用於審查。定期審閱提醒本期只存設定，不做自動提醒（第 4 期）。
        {!canEdit && " 此帳號僅可查看（建立與編輯限系統管理員／品管組執行幹事）。"}
      </p>
      {error && <div className="capa-error" role="alert"><AlertTriangle size={17} />{error}<button aria-label="關閉錯誤" onClick={() => setError("")}><X size={16} /></button></div>}

      {!inDetail && (
        <>
          <FilterPanel
            actions={(keyword || categoryFilter || statusFilter) && (
              <button type="button" className="button button-outline" onClick={() => { setKeyword(""); setKeywordDraft(""); setCategoryFilter(""); setStatusFilter(""); }}>清除篩選</button>
            )}
          >
            <FormSelect label="文件類別" value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)}>
              <option value="">全部類別</option>
              {DOCUMENT_CATEGORIES.map((item) => <option key={item} value={item}>{item}</option>)}
            </FormSelect>
            <FormSelect label="狀態" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value="">全部狀態</option>
              {DOCUMENT_STATUSES.map((item) => <option key={item} value={item}>{item}</option>)}
            </FormSelect>
            <FilterSearchField label="關鍵字" placeholder="搜尋編號、主題、擬定單位、負責人" value={keywordDraft} onChange={setKeywordDraft} onSearch={() => setKeyword(keywordDraft)} />
            <label className="form-field">
              <input type="checkbox" checked={formalOnly} onChange={(event) => setFormalOnly(event.target.checked)} /> 只看正式文件（可用於審查）
            </label>
          </FilterPanel>
          {isAdmin && (
            <section className="panel">
              <button type="button" className="button button-ghost button-sm" onClick={() => { setSettingsOpen((open) => !open); if (!settingsOpen) openTemplateFor(templateKey); }}>
                {settingsOpen ? "收合簽核模板與定期審閱設定" : "展開簽核模板與定期審閱設定（管理員）"}
              </button>
              {settingsOpen && (
                <>
                  <p className="settings-note">
                    T1 B 動態模板：依文件種類開關關卡、調整順序；關卡名稱固定為預設七關，不新增。
                    未設定的種類沿用預設模板。T4 提醒本期只存設定佔位（提醒天數／次數、逾期升級對象可設、手動催繳），自動提醒排程是第 4 期。
                  </p>
                  <div className="capa-form-grid two">
                    <label className="form-field">模板對象
                      <select className="text-input" value={templateKey} onChange={(event) => openTemplateFor(event.target.value)}>
                        {templateKeyOptions.map((key) => <option key={key} value={key}>{key === "預設" ? "預設（全部種類未設定時沿用）" : key}</option>)}
                      </select>
                    </label>
                    <label className="form-field">提醒天數（到期前幾天，以頓號分隔；佔位預設 30，待 T4 定案）
                      <input className="text-input" value={remindDaysText} onChange={(event) => setRemindDaysText(event.target.value)} placeholder="例如 60、30、7" />
                    </label>
                    <label className="form-field">提醒次數（佔位預設 1，待 T4 定案）
                      <input type="number" min={1} className="text-input" value={remindTimes} onChange={(event) => setRemindTimes(Number(event.target.value))} />
                    </label>
                    <label className="form-field">逾期催繳升級對象（角色名，未填＝未設定，待 T4 定案）
                      <input className="text-input" value={escalateRole} onChange={(event) => setEscalateRole(event.target.value)} placeholder="例如 組長／督導" />
                    </label>
                  </div>
                  <label className="form-field">
                    <input type="checkbox" checked={manualRemindEnabled} onChange={(event) => setManualRemindEnabled(event.target.checked)} /> 開放手動發催繳（正式文件內頁按鈕；本期只記軌跡，未實際發通知）
                  </label>
                  <h3>關卡（{templateKey}，共 {templateSteps.length} 關；順序即審核順序）</h3>
                  {templateSteps.map((step, index) => (
                    <div key={`${step.phase}-${step.role}-${index}`} className="capa-approval-row">
                      <span className={`approval-dot${step.enabled ? " approved" : ""}`}>{index + 1}</span>
                      <div><b>第 {index + 1} 關 · {step.phase} · {step.role}</b><small>{step.enabled ? "開啟" : "關閉（送審時不列入）"}</small></div>
                      <div className="approval-actions">
                        <label className="form-field"><input type="checkbox" checked={step.enabled} onChange={(event) => setTemplateSteps((current) => current.map((row, idx) => idx === index ? { ...row, enabled: event.target.checked } : row))} /> 開啟</label>
                        <button type="button" className="button button-outline button-sm" disabled={index === 0} onClick={() => moveTemplateStep(index, -1)}>上移</button>
                        <button type="button" className="button button-outline button-sm" disabled={index === templateSteps.length - 1} onClick={() => moveTemplateStep(index, 1)}>下移</button>
                      </div>
                    </div>
                  ))}
                  <div className="capa-action-bar">
                    <button type="button" className="button button-outline" onClick={() => setTemplateSteps(cloneTemplateSteps(DEFAULT_APPROVAL_TEMPLATE_STEPS))}>恢復預設七關</button>
                    <button type="button" className="button button-primary" onClick={() => void saveSettings()} disabled={settingsSaving || !settings}>{settingsSaving ? "儲存中…" : "儲存模板與設定"}</button>
                  </div>
                </>
              )}
            </section>
          )}
          <ListPanel title="文件清單" count={sortedRows.length} actions={<button className="icon-button" onClick={() => void reload()} title="重新載入" aria-label="重新載入"><RefreshCw size={16} /></button>}>
            {loading ? <p className="muted-text" role="status">正在載入文件資料…</p>
              : visibleDocs.length === 0 ? <EmptyState title="目前尚無文件" description="點右上「新增文件」建立第一份文件；五類文件（照護標準、護理技術、作業指導書、護理指標、衛教教材）的新增／修訂／廢止，審核流程見第 2 期。" />
              : sortedRows.length === 0 ? <p className="muted-text">沒有符合篩選條件的文件。</p> : (
              <table className="data-table">
                <thead><tr>
                  <SortTh label="編號" k="code" />
                  <SortTh label="主題／名稱" k="name" />
                  <SortTh label="類別" k="category" />
                  <SortTh label="負責人／擬定單位" k="owner" />
                  <SortTh label="版次" k="version" />
                  <SortTh label="狀態" k="status" />
                  <SortTh label="下次審閱日" k="nextReviewDate" />
                  <SortTh label="更新時間" k="updatedAt" />
                </tr></thead>
                <tbody>
                  {sortedRows.map((item) => (
                    <tr key={item.id} tabIndex={0} onClick={() => setSelectedId(item.id)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setSelectedId(item.id); } }}>
                      <td><b>{item.code || "—"}</b></td>
                      <td>{item.name || "—"}</td>
                      <td>{item.category}{item.subCategory ? <small className="capa-cell-sub">{item.subCategory}</small> : null}</td>
                      <td>{item.ownerName ? maskName(item.ownerName) : "尚未指派"}{item.ownerUnit ? <small className="capa-cell-sub">{item.ownerUnit}</small> : null}</td>
                      <td>{item.version}</td>
                      <td><span className={`capa-pill ${STATUS_PILL[item.status]}`}>{item.status}</span></td>
                      <td>{item.nextReviewDate || "—"}</td>
                      <td>{item.updatedAt ? item.updatedAt.slice(0, 10) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </ListPanel>
        </>
      )}

      {inDetail && selected && (
        <section className="panel">
          <button type="button" className="button button-ghost button-sm" onClick={() => { setSelectedId(""); setAbolishOpen(false); setAbolishReason(""); }}><ChevronLeft size={15} />返回文件清單</button>
          <h2>{selected.name || "未命名文件"}</h2>
          <p className="settings-note">
            編號 {selected.code || "—"} · {selected.category}{selected.subCategory ? `／${selected.subCategory}` : ""} · 版次 {selected.version} · 狀態 {selected.status}
          </p>
          <div className="capa-detail-meta">
            <span><b>擬定單位</b>{selected.ownerUnit || "—"}</span>
            <span><b>文件負責人</b>{selected.ownerName ? maskName(selected.ownerName) : "—"}</span>
            <span><b>公告日</b>{selected.announceDate || "—"}</span>
            <span><b>最近修訂日</b>{selected.lastRevisionDate || "—"}</span>
            <span><b>最近審閱日</b>{selected.lastReviewDate || "—"}</span>
            <span><b>下次審閱日</b>{selected.nextReviewDate || "—"}</span>
            <span><b>適用範圍</b>{selected.scope}{selected.scope === "指定單位" && selected.scopeUnitCodes.length > 0 ? `（${selected.scopeUnitCodes.join("、")}）` : ""}</span>
            <span><b>關聯指標</b>{selected.relatedIndicatorIds.length > 0 ? `${selected.relatedIndicatorIds.length} 支` : "無（接指標模組後系統自動產生）"}</span>
          </div>
          {selected.revisionSummary && <p><b>修訂摘要：</b>{selected.revisionSummary}</p>}
          {selected.attachments.length > 0 && <p><b>附件：</b>{selected.attachments.join("、")}</p>}
          <p><b>品管審核表：</b>編號 {selected.code || "—"}、主題 {selected.name || "—"}（系統自動抓取）；確認項目已勾 {REVIEW_CONFIRM_ITEMS.filter((item) => selected.reviewForm.confirmChecked[item]).length}／{REVIEW_CONFIRM_ITEMS.length} 項；簽名方式 {selected.reviewForm.signatureMethod || "未填"}；簽名人 {selected.reviewForm.signedName ? maskName(selected.reviewForm.signedName) : "未填"}；送審時須全數勾選並完成簽名（審核與審查表同時完成）。</p>
          {selected.status === "正式" && <p><b>正式文件：</b>審核已完成，可用於審查。</p>}
          {selected.status === "草稿" && selected.lastReturnReason && <p><b>最近一次退回原因：</b>{selected.lastReturnReason}（已退回 {selected.returnCount} 次，可修改後重送，不限次數）</p>}

          <section className="panel">
            <h3>審核流程（{selected.templateKey ? `套用「${selected.templateKey}」模板` : "尚未送審"}）</h3>
            {selected.status === "草稿" && (
              <>
                <p className="settings-note">
                  送審前置檢查：確認項目 {REVIEW_CONFIRM_ITEMS.filter((item) => selected.reviewForm.confirmChecked[item]).length}／{REVIEW_CONFIRM_ITEMS.length} 項已勾；
                  簽名{selected.reviewForm.signatureMethod && selected.reviewForm.signedName ? "已完成" : "未完成"}；
                  模板「{templateKeyFor(selected.category, selected.subCategory)}」共 {resolveApprovalTemplateSteps(settings?.templates ?? {}, selected.category, selected.subCategory).filter((step) => step.enabled).length} 關（專業審查→行政審查）。
                  送審者：{selected.ownerName ? maskName(selected.ownerName) : actorName}。
                </p>
                {canEdit && <div className="capa-action-bar"><button className="button button-primary" onClick={() => void submitDoc()} disabled={saving}>送審</button></div>}
              </>
            )}
            {selected.status === "送審中" && (
              <>
                <p className="settings-note">
                  送審者：{selected.submittedByName ? maskName(selected.submittedByName) : "—"}；
                  專業審查{professionalDone ? "已全部完成，可進行政審查" : "尚未全部完成，行政審查不開放"}。
                </p>
                <div className="capa-approval-list">
                  {selected.approvalSteps.map((step, index) => (
                    <div className="capa-approval-row" key={`${step.phase}-${step.role}-${index}`}>
                      <span className={`approval-dot ${step.decision === "核准" ? "approved" : step.decision === "退回" ? "rejected" : ""}`}>{step.decision === "核准" ? "✓" : index + 1}</span>
                      <div>
                        <b>第 {index + 1} 關 · {step.phase} · {step.role}{step.assigneeName ? `（${maskName(step.assigneeName)}）` : ""}</b>
                        <small>{step.decision}{step.decidedBy ? ` · ${maskName(step.decidedBy)}` : ""}{step.decidedAt ? ` · ${step.decidedAt.slice(0, 10)}` : ""}{step.note ? ` · ${step.note}` : ""}</small>
                      </div>
                      {index === currentStepIndex && canAssign && (step.role === "專家" || step.role === "審查員") && !step.assigneeId && (
                        <div className="approval-actions">
                          <input className="text-input" value={assignId} onChange={(event) => setAssignId(event.target.value)} placeholder="指派對象職編" aria-label="指派對象職編" />
                          <input className="text-input" value={assignName} onChange={(event) => setAssignName(event.target.value)} placeholder="指派對象姓名" aria-label="指派對象姓名" />
                          <button className="button button-secondary" onClick={() => void assignStep()} disabled={saving}>指定{step.role === "審查員" ? "審查員（組長分配）" : "專家"}</button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                {currentStep && (
                  <>
                    {currentGate?.ok ? (
                      <>
                        <label className="form-field">核准意見／退回原因（退回時必填）
                          <textarea className="text-input" value={decisionNote} onChange={(event) => setDecisionNote(event.target.value)} placeholder="退回時請填寫具體原因；核准可留空" />
                        </label>
                        <div className="capa-action-bar">
                          <button className="button button-secondary" onClick={() => void decideStep("退回")} disabled={saving}>退回修改</button>
                          <button className="button button-primary" onClick={() => void decideStep("核准")} disabled={saving}>核准{currentStepIndex === selected.approvalSteps.length - 1 ? "（最後一關：列為正式文件）" : "，進下一關"}</button>
                        </div>
                      </>
                    ) : (
                      <p className="capa-warning-inline">目前第 {currentStepIndex + 1} 關（{currentStep.phase} · {currentStep.role}）待審：{currentGate?.reason ?? ""}</p>
                    )}
                  </>
                )}
              </>
            )}
            {selected.status === "正式" && settings?.review.manualRemindEnabled && canEdit && (
              <div className="capa-action-bar">
                <button className="button button-outline" onClick={() => void manualRemind()} disabled={saving}>手動發定期審閱催繳（只記軌跡，未實際發通知）</button>
              </div>
            )}
          </section>

          {selected.history.length > 0 && (
            <section className="panel">
              <h3>審核軌跡</h3>
              {selected.history.map((entry, index) => (
                <p key={`${entry.at}-${index}`}><small>{entry.at.slice(0, 10)} {entry.actorName ? maskName(entry.actorName) : ""}：{entry.action}{entry.note ? `（${entry.note}）` : ""}</small></p>
              ))}
            </section>
          )}
          {selected.status === "廢止" && selected.abolishReason && <p><b>廢止理由：</b>{selected.abolishReason}</p>}
          {canEdit && selected.status !== "廢止" && selected.status !== "送審中" && (
            <div className="capa-action-bar">
              <button className="button button-secondary" onClick={openEdit}>編輯</button>
              <button className="button button-outline" onClick={() => { setAbolishOpen((open) => !open); setAbolishReason(""); }}>廢止</button>
            </div>
          )}
          {canEdit && selected.status === "送審中" && (
            <p className="settings-note">送審中不可編輯或廢止；退回修改後回到草稿再編輯、重送。</p>
          )}
          {abolishOpen && canEdit && (
            <div className="capa-withdraw-panel">
              <label className="capa-wide-label">廢止理由（必填）
                <textarea value={abolishReason} onChange={(event) => setAbolishReason(event.target.value)} placeholder="填寫廢止理由；第 1 期只做狀態與前檢查佔位，第 2 期廢止審核上線後，廢止須走審核流程" />
              </label>
              <div className="capa-action-bar">
                <button className="button button-secondary" onClick={() => { setAbolishOpen(false); setAbolishReason(""); }}>取消</button>
                <button className="button button-danger" onClick={() => void abolish()} disabled={saving}>確認廢止</button>
              </div>
            </div>
          )}
        </section>
      )}

      {formOpen && draft && (
        <Modal title={docs.some((item) => item.id === draft.id) ? "編輯文件" : "新增文件"} note="狀態由審核流程決定，不可手填：草稿由內頁「送審」進入審核，全部核准後才列正式文件；送審中不可編輯。" onClose={() => { setFormOpen(false); setDraft(null); }} wide>
          <div className="capa-form-grid two">
            <label className="form-field">編號（必填，唯一、永不重用）
              <input className="text-input" value={draft.code} onChange={(event) => updateDraft({ code: event.target.value })} placeholder="例如 護理-腫瘤-3-0029" />
            </label>
            <label className="form-field">主題／名稱（必填）
              <input className="text-input" value={draft.name} onChange={(event) => updateDraft({ name: event.target.value })} placeholder="文件主題" />
            </label>
            <label className="form-field">文件類別
              <select className="text-input" value={draft.category} onChange={(event) => { const category = event.target.value as DocumentCategory; updateDraft({ category, subCategory: "" }); }}>
                {DOCUMENT_CATEGORIES.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            </label>
            <label className="form-field">子類
              <select className="text-input" value={draft.subCategory} onChange={(event) => updateDraft({ subCategory: event.target.value })} disabled={subCategories.length === 0}>
                <option value="">（無子類）</option>
                {subCategories.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            </label>
            <label className="form-field">擬定單位
              <input className="text-input" value={draft.ownerUnit} onChange={(event) => updateDraft({ ownerUnit: event.target.value })} />
            </label>
            <label className="form-field">文件負責人
              <input className="text-input" value={draft.ownerName} onChange={(event) => updateDraft({ ownerName: event.target.value })} placeholder="姓名" />
            </label>
            <label className="form-field">版次
              <input className="text-input" value={draft.version} onChange={(event) => updateDraft({ version: event.target.value })} />
            </label>
            <label className="form-field">狀態（由審核流程決定，不可手填）
              <input className="text-input" value={draft.status} disabled />
            </label>
            <label className="form-field">公告日
              <input type="date" className="text-input" value={draft.announceDate} onChange={(event) => updateDraft({ announceDate: event.target.value })} />
            </label>
            <label className="form-field">最近修訂日
              <input type="date" className="text-input" value={draft.lastRevisionDate} onChange={(event) => updateDraft({ lastRevisionDate: event.target.value })} />
            </label>
            <label className="form-field">最近審閱日
              <input type="date" className="text-input" value={draft.lastReviewDate} onChange={(event) => updateDraft({ lastReviewDate: event.target.value })} />
            </label>
            <label className="form-field">下次審閱日
              <input type="date" className="text-input" value={draft.nextReviewDate} onChange={(event) => updateDraft({ nextReviewDate: event.target.value })} />
            </label>
            <label className="form-field">適用單位範圍
              <select className="text-input" value={draft.scope} onChange={(event) => updateDraft({ scope: event.target.value as "全院" | "指定單位" })}>
                <option value="全院">全院</option>
                <option value="指定單位">指定單位</option>
              </select>
            </label>
            <label className="form-field">指定單位代碼（適用範圍為指定單位時填，以頓號分隔）
              <input className="text-input" value={draft.scopeUnitCodes.join("、")} onChange={(event) => updateDraft({ scopeUnitCodes: event.target.value.split("、").map((s) => s.trim()).filter(Boolean) })} disabled={draft.scope !== "指定單位"} />
            </label>
          </div>
          <label className="form-field">修訂摘要
            <textarea className="text-input" value={draft.revisionSummary} onChange={(event) => updateDraft({ revisionSummary: event.target.value })} placeholder="修訂內容摘要；修訂時附新舊 diff（第 3 期）" />
          </label>
          <label className="form-field">附件（名稱／連結，每行一筆）
            <textarea className="text-input" value={draft.attachments.join("\n")} onChange={(event) => updateDraft({ attachments: event.target.value.split("\n").map((s) => s.trim()).filter(Boolean) })} />
          </label>
          <h3>品管審核表（送審時須全部勾選並完成簽名，審核與審查表同時完成）</h3>
          <p className="settings-note">編號與主題由系統自動抓取（即上方編號／名稱欄位）。確認項目由送審者勾選；簽名方式三種並列（系統簽核、手機／平板簽名、輸入記名，T4-4 定案「都可以」，全留）；衛教教材表面效度請以手機／平板簽名。</p>
          <div className="capa-form-grid two">
            {REVIEW_CONFIRM_ITEMS.map((item) => (
              <label key={item} className="form-field">
                <input
                  type="checkbox"
                  checked={draft.reviewForm.confirmChecked[item] === true}
                  onChange={(event) => updateDraft({ reviewForm: { ...draft.reviewForm, confirmChecked: { ...draft.reviewForm.confirmChecked, [item]: event.target.checked } } })}
                /> {item}
              </label>
            ))}
          </div>
          <p className="settings-note">已勾選 {checkedCount}／{REVIEW_CONFIRM_ITEMS.length} 項。</p>
          <div className="capa-form-grid two">
            <label className="form-field">簽名方式（待定案，先並列）
              <select className="text-input" value={draft.reviewForm.signatureMethod} onChange={(event) => updateDraft({ reviewForm: { ...draft.reviewForm, signatureMethod: event.target.value as GuidelineDoc["reviewForm"]["signatureMethod"] } })}>
                <option value="">（未填）</option>
                <option value="系統簽核">系統簽核（護理職類）</option>
                <option value="手機／平板簽名">手機／平板簽名</option>
                <option value="輸入記名">輸入記名</option>
              </select>
            </label>
            <label className="form-field">簽名人姓名
              <input className="text-input" value={draft.reviewForm.signedName} onChange={(event) => updateDraft({ reviewForm: { ...draft.reviewForm, signedName: event.target.value } })} />
            </label>
            <label className="form-field">簽名時間
              <input type="date" className="text-input" value={draft.reviewForm.signedAt} onChange={(event) => updateDraft({ reviewForm: { ...draft.reviewForm, signedAt: event.target.value } })} />
            </label>
            <label className="form-field">簽名備註
              <input className="text-input" value={draft.reviewForm.signatureNote} onChange={(event) => updateDraft({ reviewForm: { ...draft.reviewForm, signatureNote: event.target.value } })} placeholder="簽名圖檔存放位置等，待 T1 加註定案" />
            </label>
          </div>
          <div className="capa-action-bar">
            <button className="button button-secondary" onClick={() => { setFormOpen(false); setDraft(null); }}>取消</button>
            <button className="button button-primary" onClick={() => void saveForm()} disabled={saving}>{saving ? "儲存中…" : "儲存"}</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
