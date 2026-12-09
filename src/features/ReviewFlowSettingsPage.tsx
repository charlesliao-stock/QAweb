/**
 * 獨立審核流程設定頁（v1.89.63，使用者 2026-12-09 重新整理流程定案）：
 * 審核作業區新項目，僅管理員（權限鍵 page.admin，同審核設定）。
 *
 * - 流程模板：先有一個共通的流程模板，再由各類帶入後個別設定。管理員可
 *   新增／編輯／刪除模板；每個模板可設定關卡順序、關卡名稱、負責人員
 *   （品管組內的角色，下拉選角色，不手填姓名），可上下調整順序；專家關
 *   的角色包含醫療科主治醫師、教育部部定教職者、此領域照護護理師，
 *   可標示系統內或系統外。
 * - 現有的三個公版保留為模板選項（制定流程、修訂流程皆 8 關、廢止流程 4 關；
 *   制定自 Q2 B 起為 2 位專家，與修訂鏈相同），未存過設定時自動帶入，可選用、可改、可刪。
 * - 各類帶入流程是複製一份到各類自己改（Q6 A：模板改了不影響已帶入的；
 *   管理者手動同步各類，不做自動連動；帶入入口在設定負責小組內）。
 * - Q7 B：舊的每類別流程設定不遷移，各類須重新帶入模板設定；進行中的
 *   案件照建案時快照走完，不受影響。
 * v1.89.64：模板列表緊湊收合——一次只展開一個模板編輯（編輯中卡片顯示
 * 「編輯中」、其餘卡片的編輯鈕停用、編輯區頂部有收合鈕）；關卡改由
 * ApprovalStepsEditor 緊湊列＋單關展開。收合是 UI 狀態，不進資料結構。
 */
import { useEffect, useState } from "react";
import { PageHeading } from "../components/ui";
import { useAuth } from "../lib/auth";
import { usePermissions } from "../lib/usePermissions";
import {
  V4_ABOLISH_TEMPLATE_STEPS,
  V4_CREATE_TEMPLATE_STEPS,
  V4_REVISION_TEMPLATE_STEPS,
  cloneReviewFlowTemplates,
  cloneTemplateSteps,
  formatTemplateStepName,
  loadApprovalSettings,
  normalizeReviewFlowTemplates,
  updateApprovalSettings,
  validateReviewFlowTemplateSteps,
  type DocumentApprovalSettings,
  type DocumentApprovalTemplateStep,
  type ReviewFlowKind,
  type ReviewFlowTemplate,
} from "../lib/documents";
import { toErrorMessage } from "../lib/errors";
import { ApprovalStepsEditor } from "./ApprovalStepsEditor";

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

export function ReviewFlowSettingsPage({ onAction }: { onAction: (message: string) => void }) {
  const { user } = useAuth();
  const { isAdmin } = usePermissions();
  const actorId = user?.staffId ?? "";
  const actorName = user?.name ?? "";
  const [settings, setSettings] = useState<DocumentApprovalSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  // 編輯中的模板草稿（null＝未開啟編輯器；id 為空字串＝新增）。
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const [draftKind, setDraftKind] = useState<ReviewFlowKind>("修訂");
  const [draftSteps, setDraftSteps] = useState<DocumentApprovalTemplateStep[]>([]);

  const templates = normalizeReviewFlowTemplates(settings?.reviewFlowTemplates);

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

  const openCreate = () => {
    setEditingId("");
    setDraftName("");
    setDraftKind("修訂");
    setDraftSteps(defaultStepsForKind("修訂"));
    setError("");
  };

  const openEdit = (template: ReviewFlowTemplate) => {
    setEditingId(template.id);
    setDraftName(template.name);
    setDraftKind(template.kind);
    setDraftSteps(cloneTemplateSteps(template.steps));
    setError("");
  };

  const closeEditor = () => {
    setEditingId(null);
    setDraftName("");
    setDraftSteps([]);
    setError("");
  };

  const saveTemplate = async () => {
    const name = draftName.trim();
    if (!name) {
      setError("請填寫流程模板名稱。");
      return;
    }
    const check = validateReviewFlowTemplateSteps({ kind: draftKind, steps: draftSteps });
    if (!check.ok) {
      setError(`流程模板設定有誤：${check.reason}`);
      return;
    }
    setSaving(true);
    setError("");
    try {
      const nextTemplates =
        editingId === ""
          ? [
              ...cloneReviewFlowTemplates(templates),
              { id: newTemplateId(), name, kind: draftKind, steps: cloneTemplateSteps(draftSteps) },
            ]
          : cloneReviewFlowTemplates(templates).map((template) =>
              template.id === editingId
                ? { ...template, name, kind: draftKind, steps: cloneTemplateSteps(draftSteps) }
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
          : `審核流程模板「${name}」已儲存（已帶入各類的流程不受影響，須由管理者手動同步）`,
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
      onAction(`審核流程模板「${template.name}」已刪除（已帶入各類的流程不受影響）`);
    } catch (cause) {
      setError(toErrorMessage(cause, "設定儲存失敗，請確認系統管理權限與資料庫連線。"));
    } finally {
      setSaving(false);
    }
  };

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
          {!loading && settings && (
            <>
              <p className="settings-note">
                審核流程先在這裡設定共通的流程模板（關卡順序、關卡名稱、負責人員），再由各類在「審核設定／負責小組」內點「審核流程設定」，複製一份到該類自己改；模板改了不影響已帶入的流程，管理者須手動同步各類。舊的每類別流程設定已移除，請重新帶入模板設定；已送審案件照建案時流程走完，不受影響。
              </p>
              <section className="panel">
                <h2>流程模板（共 {templates.length} 個）</h2>
                <div className="subcat-flow-grid">
                  {templates.map((template) => (
                    <article key={template.id} className="subcat-flow-card">
                      <div className="subcat-flow-head">
                        <b>{template.name}</b>
                        <span className="subcat-flow-kind">{FLOW_KIND_LABELS[template.kind]}流程</span>
                        {editingId === template.id && (
                          <span className="subcat-flow-kind">編輯中</span>
                        )}
                      </div>
                      <div className="subcat-flow-meta">共 {template.steps.length} 關</div>
                      <div className="subcat-flow-meta">
                        {template.steps
                          .map((step, index) => formatTemplateStepName(step, index))
                          .join(" → ")}
                      </div>
                      <div className="capa-action-bar">
                        {editingId === template.id ? (
                          <button
                            type="button"
                            className="button button-outline button-sm"
                            onClick={closeEditor}
                          >
                            收合
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="button button-outline button-sm"
                            onClick={() => openEdit(template)}
                            disabled={editingId !== null}
                            title={editingId !== null ? "請先收合正在編輯的模板" : undefined}
                          >
                            編輯流程
                          </button>
                        )}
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
                {templates.length === 0 && (
                  <p className="settings-note">
                    目前沒有流程模板；請新增一個（新增時依流程類別帶入預設關卡，再自行調整）。
                  </p>
                )}
                <div className="capa-action-bar">
                  <button
                    type="button"
                    className="button button-primary"
                    onClick={openCreate}
                    disabled={editingId !== null}
                  >
                    新增流程模板
                  </button>
                </div>
              </section>

              {editingId !== null && (
                <section className="panel">
                  <h2>{editingId === "" ? "新增流程模板" : `編輯流程模板：${draftName || "（未命名）"}`}</h2>
                  <div className="capa-action-bar">
                    <button type="button" className="button button-outline button-sm" onClick={closeEditor}>
                      收合（不儲存）
                    </button>
                  </div>
                  <p className="settings-note">
                    關卡順序即審核順序，可上下調整；負責人員為品管組內的角色（下拉選角色，不手填姓名）；專家關的專家角色為醫療科主治醫師、教育部部定教職者、此領域照護護理師，可為系統內或系統外的人。
                    {editingId !== "" &&
                      "儲存後只改這個模板，已帶入各類的流程不受影響，須由管理者到各類手動同步。"}
                  </p>
                  <div className="capa-form-grid two">
                    <label className="form-field">
                      流程模板名稱
                      <input
                        className="text-input"
                        value={draftName}
                        onChange={(event) => setDraftName(event.target.value)}
                        placeholder="例如 修訂流程"
                        aria-label="流程模板名稱"
                      />
                    </label>
                    <label className="form-field">
                      流程類別（決定儲存檢核：制定至少 1 位專家、修訂至少 2 位專家、廢止走行政鏈）
                      <select
                        className="text-input"
                        value={draftKind}
                        onChange={(event) => {
                          const kind = event.target.value as ReviewFlowKind;
                          setDraftKind(kind);
                          // 新增時切換類別即換預設關卡；編輯既有模板時只改類別標示，不動已編關卡。
                          if (editingId === "") setDraftSteps(defaultStepsForKind(kind));
                        }}
                        aria-label="流程類別"
                      >
                        <option value="制定">制定（預設 8 關：專家 2 位＋督導＋行政鏈）</option>
                        <option value="修訂">修訂（預設 8 關：專家 2 位＋督導＋行政鏈）</option>
                        <option value="廢止">廢止（預設 4 關：行政鏈 only）</option>
                      </select>
                    </label>
                  </div>
                  <ApprovalStepsEditor
                    label={draftName.trim() || "流程模板"}
                    flowVersion="v4"
                    defaultSteps={defaultStepsForKind(draftKind)}
                    steps={draftSteps}
                    onChange={setDraftSteps}
                  />
                  <div className="capa-action-bar">
                    <button type="button" className="button button-secondary" onClick={closeEditor}>
                      取消
                    </button>
                    <button
                      type="button"
                      className="button button-primary"
                      onClick={() => void saveTemplate()}
                      disabled={saving}
                    >
                      {saving ? "儲存中…" : "儲存流程模板"}
                    </button>
                  </div>
                </section>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
