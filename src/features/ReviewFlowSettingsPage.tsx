/**
 * 獨立審核流程設定頁（v1.89.63，使用者 2026-12-09 重新整理流程定案）：
 * 審核作業區新項目，僅管理員（權限鍵 page.admin，同審核設定）。
 *
 * - 流程模板：先有一個共通的流程模板，再由各類帶入後個別設定。管理員可
 *   新增／編輯／刪除模板；每個模板可設定關卡順序、關卡名稱、負責人員
 *   （品管組內的角色，下拉選角色，不手填姓名），可上下調整順序；專家關
 *   的角色包含醫療科主治醫師、教育部部定教職者、此領域照護護理師，
 *   可標示系統內或系統外。
 * - 現有的三個公版保留為模板選項（制定／修訂共用流程 10 關、廢止流程 5 關；
 *   審閱流程 5 關、同廢止；制定自 Q2 B 起為 2 位專家，與修訂鏈相同），
 *   未存過設定時自動帶入，可選用、可改、可刪。
 * - 各類帶入流程是複製一份到各類自己改（Q6 A：模板改了不影響已帶入的；
 *   管理者手動同步各類，不做自動連動；帶入入口在設定負責小組內）。
 * - v1.89.70（使用者 2026-12-09 定案，Q11 B／Q14，測試用）：模板改成
 *   10 關／5 關後，各類已設好的舊流程（8 關／4 關）直接更換為新流程
 *   （建案時以新流程為準，舊流程不遷移）；進行中的申請案請管理者直接
 *   刪除重測（系統不自動刪庫）。
 * v1.89.64：模板列表緊湊收合——一次只展開一個模板編輯（編輯中卡片顯示
 * 「編輯中」、其餘卡片的編輯鈕停用、編輯區頂部有收合鈕）；關卡改由
 * ApprovalStepsEditor 緊湊列＋單關展開。收合是 UI 狀態，不進資料結構。
 * （v1.89.67 起緊湊版式只用於設定負責小組內各類流程編輯，本頁改左右兩欄。）
 * v1.89.67：照示意圖重做——兩張公版卡並排（制定／修訂共用流程 10 關、
 * 廢止流程 5 關，流程圖編號圓圈加箭頭、專業／行政審查徽章），編輯頁為
 * 左右兩欄（左關卡順序列表＋右第 N 關設定，見 ApprovalStepsEditor
 * layout="split"）；制定與修訂共用同一份關卡，儲存時同步寫回兩個模板
 * （見 documents.applySharedFlowSteps），其餘邏輯（帶入複製語義、模板更新
 * 不影響已帶入的、既有案件維持原流程）不變。
 * v1.89.68（使用者 2026-12-09 回報：新增關卡只能加行政審查－副主任）：
 * 編輯頁加流程維護區（FlowVocabularyEditor：流程名詞＋負責人，與關卡列表
 * 分開），維護區跟模板同一筆設定一起存；新增關卡時關卡名稱與負責人員
 * 皆從維護區自由選（白名單已放寬，見 documents.validateTemplateSteps）。
 * v1.89.70（使用者 2026-12-09 定案）：關卡三欄——關卡名稱＋負責人＋工作
 * （派工／審核／公告，每關一種，公告只能是最後一關）；負責人維護區整個
 * 拿掉，負責人（專家除外）直接讀組織人員管理的角色／職稱清單；關卡名稱
 * 維護區只留一列名詞；制定／修訂共用流程 10 關、廢止 5 關、審閱 5 關；
 * 新增關卡的負責人下拉給預設值（不再一直灰掉），關卡數不設硬上限。
 */
import { useEffect, useMemo, useState } from "react";
import { PageHeading } from "../components/ui";
import { useAuth } from "../lib/auth";
import { useOrgMeta } from "../lib/useOrgMeta";
import { usePermissions } from "../lib/usePermissions";
import {
  V4_ABOLISH_TEMPLATE_STEPS,
  V4_CREATE_TEMPLATE_STEPS,
  V4_REVISION_TEMPLATE_STEPS,
  applySharedFlowSteps,
  cloneFlowVocabulary,
  cloneReviewFlowTemplates,
  cloneTemplateSteps,
  defaultFlowVocabulary,
  formatTemplateStepName,
  loadApprovalSettings,
  normalizeReviewFlowTemplates,
  resolveSharedFlowSteps,
  updateApprovalSettings,
  validateReviewFlowTemplateSteps,
  type DocumentApprovalSettings,
  type DocumentApprovalTemplateStep,
  type FlowTemplateVocabulary,
  type ReviewFlowKind,
  type ReviewFlowTemplate,
} from "../lib/documents";
import { toErrorMessage } from "../lib/errors";
import { ApprovalStepsEditor } from "./ApprovalStepsEditor";
import { FlowVocabularyEditor } from "./FlowVocabularyEditor";

const FLOW_KIND_LABELS: Record<ReviewFlowKind, string> = {
  制定: "制定",
  修訂: "修訂",
  廢止: "廢止",
};

function defaultStepsForKind(kind: ReviewFlowKind): DocumentApprovalTemplateStep[] {
  if (kind === "制定") return cloneTemplateSteps(V4_CREATE_TEMPLATE_STEPS);
  if (kind === "廢止") return cloneTemplateSteps(V4_ABOLISH_TEMPLATE_STEPS);
  return cloneTemplateSteps(V4_REVISION_TEMPLATE_STEPS);
}

function newTemplateId(): string {
  return `flow-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** 共用流程卡的固定名稱（編輯時顯示，儲存時不覆寫兩模板各自的名稱）。 */
const SHARED_FLOW_NAME = "制定／修訂共用流程";

export function ReviewFlowSettingsPage({ onAction }: { onAction: (message: string) => void }) {
  const { user } = useAuth();
  const { isAdmin } = usePermissions();
  const actorId = user?.staffId ?? "";
  const actorName = user?.name ?? "";
  const [settings, setSettings] = useState<DocumentApprovalSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  // 編輯中的模板草稿（null＝未開啟編輯器；""＝新增；"shared"＝制定／修訂共用流程；
  // 其餘為模板 id）。
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftShared, setDraftShared] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [draftKind, setDraftKind] = useState<ReviewFlowKind>("修訂");
  const [draftSteps, setDraftSteps] = useState<DocumentApprovalTemplateStep[]>([]);
  // v1.89.68：編輯中的維護區草稿（流程名詞＋負責人，與關卡列表分開維護，
  // 儲存時跟模板同一筆設定一起寫回）。
  const [draftVocabulary, setDraftVocabulary] = useState<FlowTemplateVocabulary>(() =>
    defaultFlowVocabulary(),
  );
  // v1.89.68：負責人預設建議——專家＋組織與人員管理的角色／職稱
  // （useOrgMeta 讀 roles／titles 集合，不手寫死清單）。
  const { roleTargets, titleTargets } = useOrgMeta();
  const orgAssigneeSuggestions = useMemo(() => {
    const out: string[] = ["專家"];
    for (const role of roleTargets) {
      const name = (role.name ?? "").trim();
      if (name && !out.includes(name)) out.push(name);
    }
    for (const title of titleTargets) {
      const name = (title.name ?? "").trim();
      if (name && !out.includes(name)) out.push(name);
    }
    return out;
  }, [roleTargets, titleTargets]);

  /** 維護區草稿種子：既有模板沿用已存維護區；新模板負責人預設補組織
   * 角色／職稱（專家＋角色＋職稱，去重保序）。 */
  const seedVocabularyFor = (
    template: ReviewFlowTemplate | null,
    steps: DocumentApprovalTemplateStep[],
    isNew: boolean,
  ): FlowTemplateVocabulary => {
    const base = template
      ? cloneFlowVocabulary(template.vocabulary)
      : defaultFlowVocabulary(steps);
    if (!isNew) return base;
    const seeded = [...base.assignees];
    for (const name of orgAssigneeSuggestions) {
      if (!seeded.includes(name)) seeded.push(name);
    }
    return { ...base, assignees: seeded };
  };

  const templates = normalizeReviewFlowTemplates(settings?.reviewFlowTemplates);
  /** 制定／修訂共用流程關卡（修訂模板優先，缺失時取制定模板，再缺取預設修訂鏈）。 */
  const sharedSteps = resolveSharedFlowSteps(templates);
  const abolishTemplate = templates.find((template) => template.id === "abolish");
  const abolishSteps = abolishTemplate
    ? abolishTemplate.steps
    : cloneTemplateSteps(V4_ABOLISH_TEMPLATE_STEPS);
  /** 三個公版以外的自訂模板（仍以舊清單方式編輯／刪除）。 */
  const otherTemplates = templates.filter(
    (template) => !["create", "revise", "abolish"].includes(template.id),
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const loaded = await loadApprovalSettings();
        if (!cancelled) setSettings(loaded);
      } catch (cause) {
        if (!cancelled) {
          setError(toErrorMessage(cause, "審核流程設定載入失敗，請確認登入狀態與資料庫連線。"));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const openSharedEdit = () => {
    setEditingId("shared");
    setDraftShared(true);
    setDraftName(SHARED_FLOW_NAME);
    setDraftKind("修訂");
    const steps = cloneTemplateSteps(sharedSteps);
    setDraftSteps(steps);
    setDraftVocabulary(
      seedVocabularyFor(
        templates.find((template) => template.id === "revise") ??
          templates.find((template) => template.id === "create") ??
          null,
        steps,
        false,
      ),
    );
    setError("");
  };

  const openAbolishEdit = () => {
    if (abolishTemplate) {
      openEdit(abolishTemplate);
      return;
    }
    setEditingId("");
    setDraftShared(false);
    setDraftName("廢止流程");
    setDraftKind("廢止");
    const steps = cloneTemplateSteps(V4_ABOLISH_TEMPLATE_STEPS);
    setDraftSteps(steps);
    setDraftVocabulary(seedVocabularyFor(null, steps, true));
    setError("");
  };

  const openCreate = () => {
    setEditingId("");
    setDraftShared(false);
    setDraftName("");
    setDraftKind("修訂");
    const steps = defaultStepsForKind("修訂");
    setDraftSteps(steps);
    setDraftVocabulary(seedVocabularyFor(null, steps, true));
    setError("");
  };

  const openEdit = (template: ReviewFlowTemplate) => {
    setEditingId(template.id);
    setDraftShared(false);
    setDraftName(template.name);
    setDraftKind(template.kind);
    const steps = cloneTemplateSteps(template.steps);
    setDraftSteps(steps);
    setDraftVocabulary(seedVocabularyFor(template, steps, false));
    setError("");
  };

  const closeEditor = () => {
    setEditingId(null);
    setDraftShared(false);
    setDraftName("");
    setDraftSteps([]);
    setDraftVocabulary(defaultFlowVocabulary());
    setError("");
  };

  const saveTemplate = async () => {
    // 共用流程：名稱固定、不覆寫兩模板各自名稱；關卡同步寫回制定與修訂模板。
    if (draftShared) {
      const check = validateReviewFlowTemplateSteps({
        kind: "修訂",
        steps: draftSteps,
        vocabulary: draftVocabulary,
      });
      if (!check.ok) {
        setError(`流程模板設定有誤：${check.reason}`);
        return;
      }
      setSaving(true);
      setError("");
      try {
        const next = await updateApprovalSettings(
          { reviewFlowTemplates: applySharedFlowSteps(templates, draftSteps, draftVocabulary) },
          { id: actorId, name: actorName },
        );
        setSettings(next);
        closeEditor();
        onAction(
          "制定／修訂共用流程已儲存（各類已設好的舊流程直接更換為新流程；進行中的申請案請直接刪除重測）",
        );
      } catch (cause) {
        setError(toErrorMessage(cause, "設定儲存失敗，請確認系統管理權限與資料庫連線。"));
      } finally {
        setSaving(false);
      }
      return;
    }
    const name = draftName.trim();
    if (!name) {
      setError("請填寫流程模板名稱。");
      return;
    }
    const check = validateReviewFlowTemplateSteps({
      kind: draftKind,
      steps: draftSteps,
      vocabulary: draftVocabulary,
    });
    if (!check.ok) {
      setError(`流程模板設定有誤：${check.reason}`);
      return;
    }
    setSaving(true);
    setError("");
    try {
      // 三個公版缺失時以固定 id 補建（帶入解析以 id 找模板，見 reviewFlowTemplateIdForKind），
      // 其餘新增模板才用隨機 id。
      const canonicalId =
        editingId === "" && !templates.some((template) => template.id === "create") && draftKind === "制定"
          ? "create"
          : editingId === "" && !templates.some((template) => template.id === "revise") && draftKind === "修訂"
            ? "revise"
            : editingId === "" && !templates.some((template) => template.id === "abolish") && draftKind === "廢止"
              ? "abolish"
              : newTemplateId();
      const nextTemplates =
        editingId === ""
          ? [
              ...cloneReviewFlowTemplates(templates),
              {
                id: canonicalId,
                name,
                kind: draftKind,
                steps: cloneTemplateSteps(draftSteps),
                vocabulary: cloneFlowVocabulary(draftVocabulary),
              },
            ]
          : cloneReviewFlowTemplates(templates).map((template) =>
              template.id === editingId
                ? {
                    ...template,
                    name,
                    kind: draftKind,
                    steps: cloneTemplateSteps(draftSteps),
                    vocabulary: cloneFlowVocabulary(draftVocabulary),
                  }
                : template,
            );
      const next = await updateApprovalSettings(
        { reviewFlowTemplates: nextTemplates },
        { id: actorId, name: actorName },
      );
      setSettings(next);
      closeEditor();
      onAction(
        editingId === ""
          ? `審核流程模板「${name}」已新增（各類可在設定負責小組內帶入此模板）`
          : `審核流程模板「${name}」已儲存（各類已設好的舊流程直接更換為新流程；進行中的申請案請直接刪除重測）`,
      );
    } catch (cause) {
      setError(toErrorMessage(cause, "設定儲存失敗，請確認系統管理權限與資料庫連線。"));
    } finally {
      setSaving(false);
    }
  };

  const deleteTemplate = async (template: ReviewFlowTemplate) => {
    if (
      !window.confirm(
        `確定刪除流程模板「${template.name}」嗎？已帶入各類的流程不受影響（各類改的是自己的複本）。`,
      )
    ) {
      return;
    }
    setSaving(true);
    setError("");
    try {
      const next = await updateApprovalSettings(
        {
          reviewFlowTemplates: cloneReviewFlowTemplates(templates).filter(
            (item) => item.id !== template.id,
          ),
        },
        { id: actorId, name: actorName },
      );
      setSettings(next);
      if (editingId === template.id) closeEditor();
      onAction(`審核流程模板「${template.name}」已刪除（各類已設好的舊流程直接更換為新流程）`);
    } catch (cause) {
      setError(toErrorMessage(cause, "設定儲存失敗，請確認系統管理權限與資料庫連線。"));
    } finally {
      setSaving(false);
    }
  };

  /** 流程圖一關（編號圓圈：專業審查綠色、行政審查灰色；名稱＋段別徽章）。 */
  const flowStepNode = (step: DocumentApprovalTemplateStep, index: number) => (
    <div key={`${step.phase}-${step.role}-${index}`} className="flow-step">
      <span className={`flow-step-num${step.phase === "專業審查" ? " professional" : ""}`}>
        {index + 1}
      </span>
      <span className="flow-step-name">{formatTemplateStepName(step, index)}</span>
      <span className="flow-step-phase">{step.phase}</span>
    </div>
  );

  return (
    <div>
      <PageHeading page="review-flow-settings" />
      {!isAdmin && (
        <section className="panel">
          <p className="settings-note">審核流程設定僅限系統管理員設定。</p>
        </section>
      )}
      {isAdmin && (
        <>
          {error && (
            <p className="settings-note" role="alert">
              {error}
            </p>
          )}
          {loading && <p className="settings-note">載入中…</p>}
          {!loading && settings && editingId === null && (
            <>
              <p className="settings-note flow-settings-note">
                制定與修訂共用一般流程；廢止另走獨立流程。各類帶入後可再調整。
                舊的每類別流程設定已移除，請重新帶入模板設定；已送審案件照建案時流程走完，不受影響。
              </p>
              <div className="flow-cards">
                <section className="panel flow-card">
                  <div className="flow-card-head">
                    <h2>制定／修訂共用流程</h2>
                    <span className="flow-badge">共用公版</span>
                    <span className="flow-card-count">{sharedSteps.length} 個關卡</span>
                  </div>
                  <div className="flow-diagram flow-diagram-vertical" aria-label={`制定／修訂共用流程，共 ${sharedSteps.length} 關`}>
                    {sharedSteps.map((step, index) => flowStepNode(step, index))}
                  </div>
                  <div className="capa-action-bar">
                    <button
                      type="button"
                      className="button button-primary"
                      onClick={openSharedEdit}
                    >
                      編輯共用流程
                    </button>
                  </div>
                </section>
                <section className="panel flow-card">
                  <div className="flow-card-head">
                    <h2>廢止流程</h2>
                    <span className="flow-badge">獨立公版</span>
                    <span className="flow-card-count">{abolishSteps.length} 個關卡</span>
                  </div>
                  <div className="flow-diagram flow-diagram-vertical" aria-label={`廢止流程，共 ${abolishSteps.length} 關`}>
                    {abolishSteps.map((step, index) => flowStepNode(step, index))}
                  </div>
                  <div className="capa-action-bar">
                    <button
                      type="button"
                      className="button button-primary"
                      onClick={openAbolishEdit}
                    >
                      編輯廢止流程
                    </button>
                  </div>
                </section>
              </div>
              {otherTemplates.length > 0 && (
                <section className="panel">
                  <h2>其他流程模板（共 {otherTemplates.length} 個）</h2>
                  <div className="subcat-flow-grid">
                    {otherTemplates.map((template) => (
                      <article key={template.id} className="subcat-flow-card">
                        <div className="subcat-flow-head">
                          <b>{template.name}</b>
                          <span className="subcat-flow-kind">{FLOW_KIND_LABELS[template.kind]}流程</span>
                        </div>
                        <div className="subcat-flow-meta">共 {template.steps.length} 關</div>
                        <div className="subcat-flow-meta">
                          {template.steps
                            .map((step, index) => formatTemplateStepName(step, index))
                            .join(" → ")}
                        </div>
                        <div className="capa-action-bar">
                          <button
                            type="button"
                            className="button button-outline button-sm"
                            onClick={() => openEdit(template)}
                          >
                            編輯流程
                          </button>
                          <button
                            type="button"
                            className="button button-outline button-sm"
                            onClick={() => void deleteTemplate(template)}
                            disabled={saving}
                          >
                            刪除
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                </section>
              )}
              <div className="flow-settings-foot">
                <p className="settings-note">
                  模板改成 10 關／5 關後，各類已設好的舊流程直接更換為新流程（測試用）；
                  其餘自訂修改仍須管理者到各類手動同步。進行中的申請案請直接刪除重測。
                </p>
                <button type="button" className="button button-primary" onClick={openCreate}>
                  ＋ 新增流程模板
                </button>
              </div>
            </>
          )}
          {!loading && settings && editingId !== null && (
            <section className="panel flow-editor">
              <div className="flow-editor-head">
                <h2>
                  {draftShared
                    ? "編輯共用流程"
                    : editingId === ""
                      ? "新增流程模板"
                      : `編輯流程模板：${draftName || "（未命名）"}`}
                </h2>
                {draftShared && <span className="flow-badge">制定／修訂共用</span>}
              </div>
              <p className="settings-note">
                關卡順序即審核順序，可上下調整；關卡名稱由上方「流程維護區」的名詞選取（可自由增減，不限預設 10 關／5 關），負責人員直接讀組織人員管理的角色／職稱清單；每關另選一種工作（派工／審核／公告，公告只能是最後一關）。專家關的專家角色為醫療科主治醫師、教育部部定教職者、此領域照護護理師，可為系統內或系統外的人。
                {draftShared
                  ? "儲存後同時寫回制定與修訂兩個模板；各類已設好的舊流程直接更換為新流程。"
                  : editingId !== "" &&
                    "儲存後只改這個模板，各類已設好的舊流程直接更換為新流程。"}
              </p>
              <div className="capa-form-grid two">
                <label className="form-field">
                  流程名稱
                  <input
                    className="text-input"
                    value={draftName}
                    disabled={draftShared}
                    onChange={(event) => setDraftName(event.target.value)}
                    placeholder="例如 修訂流程"
                    aria-label="流程名稱"
                  />
                </label>
                {draftShared ? (
                  <p className="form-field">
                    適用於：制定、修訂
                  </p>
                ) : editingId === "" ? (
                  <label className="form-field">
                    流程類別（決定儲存檢核：制定至少 2 位專家、修訂至少 2 位專家、廢止走行政鏈）
                    <select
                      className="text-input"
                      value={draftKind}
                      onChange={(event) => {
                        const kind = event.target.value as ReviewFlowKind;
                        setDraftKind(kind);
                        setDraftSteps(defaultStepsForKind(kind));
                      }}
                      aria-label="流程類別"
                    >
                      <option value="制定">制定（預設 10 關：專家 2 位＋督導＋組長派工＋組員審核＋行政鏈＋公告）</option>
                      <option value="修訂">修訂（預設 10 關：專家 2 位＋督導＋組長派工＋組員審核＋行政鏈＋公告）</option>
                      <option value="廢止">廢止（預設 5 關：行政鏈＋公告）</option>
                    </select>
                  </label>
                ) : (
                  <p className="form-field">
                    流程類別：{FLOW_KIND_LABELS[draftKind]}流程
                  </p>
                )}
              </div>
              <FlowVocabularyEditor
                vocabulary={draftVocabulary}
                onChange={setDraftVocabulary}
                steps={draftSteps}
                label={draftName.trim() || "流程模板"}
              />
              <ApprovalStepsEditor
                label={draftName.trim() || "流程模板"}
                flowVersion="v4"
                defaultSteps={defaultStepsForKind(draftKind)}
                steps={draftSteps}
                onChange={setDraftSteps}
                layout="split"
                vocabulary={draftVocabulary}
                assigneeOptions={orgAssigneeSuggestions}
              />
              <div className="capa-action-bar flow-editor-actions">
                <button type="button" className="button button-secondary" onClick={closeEditor}>
                  取消
                </button>
                <button
                  type="button"
                  className="button button-primary"
                  onClick={() => void saveTemplate()}
                  disabled={saving}
                >
                  {saving ? "儲存中…" : "儲存流程"}
                </button>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
