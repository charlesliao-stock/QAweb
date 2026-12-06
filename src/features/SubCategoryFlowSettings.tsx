/**
 * 子類審核流程＋審核表欄位勾選設定（v1.89.34；示意圖 settingsFlowGrid／flowEditor）：
 * 設定頁內的子類方塊格，點方塊開編輯器，改該子類的審核流程與審核表欄位。
 *
 * - 流程：現行六關的開關＋排序（T1 B 模型），寫入既有 templates 紀錄
 *  （key＝子類名或「護理指標／結果類」等，見 documents.ts）；關卡名稱固定、
 *  不新增自訂關卡——自訂關卡（技術評核／數據驗證／易讀性
 *  審查等）須另案改狀態機（無審查員關時案件走不出「待指派」），本次不做。
 *  每關可設一位預設承接人（審查員除外，由組長指派；2026-12-06，D6／D7／P1），
 *  未填時建案由該案負責組／小組即時推導（見 orgStructure.resolveStepAssigneeDefaults）。
 * - 欄位：送審者作答內容 1 項、各項確認（REVIEW_CONFIRM_ITEMS）各 1 項、
 *   各關審核後簽章（照該子類流程關卡走，每一關 1 項），寫入
 *   reviewFormFields 紀錄；不含附件、修訂對照、閱讀簽收。
 * - 儲存只寫該子類（每子類一顆儲存鈕），新案才套用；已送審案件照原流程
 *   與原欄位走完（案件建立時已快照，見 reviewCases.ts）。
 * - 本元件不呈現審查表逐關 UI（另一路負責），只做設定與快照所需的解析。
 */
import { useState } from "react";
import {
  cloneTemplateSteps,
  confirmItemsForCategory,
  DEFAULT_APPROVAL_TEMPLATE_STEPS,
  defaultReviewFormFields,
  DOCUMENT_FLOW_TARGETS,
  INDICATOR_FLOW_TARGETS,
  normalizeReviewFormFields,
  resolveApprovalTemplateSteps,
  resolveReviewFormFields,
  saveApprovalSettings,
  templateKeyFor,
  validateSubCategoryFlowSteps,
  visibleConfirmItems,
  type DocumentApprovalSettings,
  type DocumentApprovalTemplateStep,
  type ReviewFormFieldSettings,
  type SubCategoryFlowTarget,
} from "../lib/documents";
import {
  findDeputyDirectors,
  findSupervisors,
  ORG_ROLE_CONVENER,
  ORG_ROLE_LEADER,
  ORG_ROLE_OFFICER,
  type OrgUserInput,
} from "../lib/orgStructure";
import { toErrorMessage } from "../lib/errors";
import "./SubCategoryFlowSettings.css";

export type SubCategoryFlowScope = "文件" | "指標";

interface SubCategoryFlowSettingsProps {
  scope: SubCategoryFlowScope;
  settings: DocumentApprovalSettings | null;
  actor: { id: string; name: string };
  onSaved: (next: DocumentApprovalSettings) => void;
  onError: (message: string) => void;
  /**
   * 人員名單（選填，供預設承接人下拉用；未傳或為空時改以職編＋姓名手填）。
   * 文件頁傳 reviewFormUsers（開過審查表才載入）、指標頁傳 users（進頁即載入）。
   */
  users?: OrgUserInput[];
}

function stepKey(step: DocumentApprovalTemplateStep): string {
  return `${step.phase}／${step.role}`;
}

/** 流程摘要：開啟的關卡角色以 → 串起，最後一關標「核准生效」（示意圖寫法）。 */
function flowSummary(steps: DocumentApprovalTemplateStep[]): string {
  const enabled = steps.filter((step) => step.enabled);
  if (enabled.length === 0) return "未設定關卡";
  return enabled
    .map((step, index) => (index === enabled.length - 1 ? `${step.role}核准生效` : step.role))
    .join(" → ");
}

/** 欄位摘要：確認顯示項數・簽章顯示關數（送審者作答隱藏時另註）。 */
function fieldsSummary(
  fields: ReviewFormFieldSettings,
  steps: DocumentApprovalTemplateStep[],
): string {
  const enabled = steps.filter((step) => step.enabled);
  const confirmCount = visibleConfirmItems(fields).length;
  const signatureCount = enabled.filter((step) => fields.stepSignatures[stepKey(step)] !== false).length;
  const parts = [`確認 ${confirmCount} 項`, `簽章 ${signatureCount} 關`];
  if (!fields.showSubmitterAnswers) parts.push("不顯示送審者作答");
  return `審核表：${parts.join("・")}`;
}

/**
 * 某關預設承接人的候選名單（模板層，無案件組別可限定，D6 預設值）：
 * 審查員不設模板預設（維持組長指派）；督導／副主任以職稱／角色篩全院；
 * 組長／執行幹事／召集人以 memberships 角色篩全院（案件成立時若模板未填，
 * 改由該案負責組／小組即時推導，見 resolveStepAssigneeDefaults）。
 * 候選人來源說明供編輯器顯示。
 */
function defaultAssigneeCandidates(
  role: string,
  users: OrgUserInput[],
): { people: OrgUserInput[]; hint: string } {
  const withRole = (roleName: string): OrgUserInput[] =>
    users.filter((u) => u.memberships.some((m) => m.roles.includes(roleName)));
  switch (role) {
    case "審查員":
      return { people: [], hint: "審查員由組長指派，不設模板預設承接人。" };
    case "督導":
      return { people: findSupervisors(users), hint: "候選人：職稱／角色含「督導」者。" };
    case "組長":
      return { people: withRole(ORG_ROLE_LEADER), hint: "候選人：各工作小組組長（未填時由該案負責小組推導）。" };
    case "執行幹事":
      return { people: withRole(ORG_ROLE_OFFICER), hint: "候選人：各品管組執行幹事（未填時由該案負責品管組推導）。" };
    case "品管組召集人":
      return { people: withRole(ORG_ROLE_CONVENER), hint: "候選人：各品管組召集人（未填時由該案負責品管組推導）。" };
    case "副主任":
      return { people: findDeputyDirectors(users), hint: "候選人：職稱／角色含「副主任」者。" };
    default:
      return { people: users, hint: "" };
  }
}

export default function SubCategoryFlowSettings({
  scope,
  settings,
  actor,
  onSaved,
  onError,
  users = [],
}: SubCategoryFlowSettingsProps) {
  const targets = scope === "文件" ? DOCUMENT_FLOW_TARGETS : INDICATOR_FLOW_TARGETS;
  const [selectedTarget, setSelectedTarget] = useState<SubCategoryFlowTarget | null>(null);
  const [selectedKey, setSelectedKey] = useState("");
  const [draftSteps, setDraftSteps] = useState<DocumentApprovalTemplateStep[]>([]);
  const [draftFields, setDraftFields] = useState<ReviewFormFieldSettings>(() =>
    defaultReviewFormFields(),
  );
  const [saving, setSaving] = useState(false);
  const [localError, setLocalError] = useState("");

  const openEditor = (target: SubCategoryFlowTarget) => {
    setSelectedTarget(target);
    setSelectedKey(templateKeyFor(target.category, target.subCategory));
    setDraftSteps(
      resolveApprovalTemplateSteps(settings?.templates ?? {}, target.category, target.subCategory),
    );
    setDraftFields(
      resolveReviewFormFields(settings?.reviewFormFields ?? {}, target.category, target.subCategory),
    );
    setLocalError("");
  };

  const moveStep = (index: number, delta: number) => {
    setDraftSteps((current) => {
      const next = [...current];
      const target = index + delta;
      if (target < 0 || target >= next.length) return current;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const saveSelected = async () => {
    if (!settings || !selectedTarget) {
      setLocalError("審核設定尚未載入，請稍候再試。");
      return;
    }
    const check = validateSubCategoryFlowSteps(draftSteps);
    if (!check.ok) {
      setLocalError(check.reason);
      return;
    }
    setSaving(true);
    setLocalError("");
    try {
      const next: DocumentApprovalSettings = {
        ...settings,
        templates: { ...settings.templates, [selectedKey]: cloneTemplateSteps(draftSteps) },
        reviewFormFields: {
          ...settings.reviewFormFields,
          [selectedKey]: normalizeReviewFormFields(draftFields),
        },
      };
      await saveApprovalSettings(next, actor);
      onSaved(next);
      setSelectedTarget(null);
      setSelectedKey("");
    } catch (cause) {
      const message = toErrorMessage(cause, "設定儲存失敗，請確認系統管理權限與資料庫連線。");
      setLocalError(message);
      onError(message);
    } finally {
      setSaving(false);
    }
  };

  const enabledSteps = draftSteps.filter((step) => step.enabled);

  return (
    <div>
      <p className="settings-note">
        各子類的審查流程與審核表欄位只在這裡設定：點方塊開編輯器，改流程（開關／排序現行六關）、每關預設承接人與審核表欄位（送審者作答內容、各項確認、各關審核後簽章）；每子類各自儲存，只寫該子類，新案才套用，已送審案件照原流程與原欄位走完。
      </p>
      <div className="subcat-flow-grid">
        {targets.map((target) => {
          const key = templateKeyFor(target.category, target.subCategory);
          const steps = resolveApprovalTemplateSteps(
            settings?.templates ?? {},
            target.category,
            target.subCategory,
          );
          const fields = resolveReviewFormFields(
            settings?.reviewFormFields ?? {},
            target.category,
            target.subCategory,
          );
          const enabledCount = steps.filter((step) => step.enabled).length;
          const defaultCount = steps.filter(
            (step) => step.enabled && step.defaultAssigneeId && step.defaultAssigneeName,
          ).length;
          return (
            <article
              key={key}
              className={`subcat-flow-card${selectedKey === key ? " is-selected" : ""}`}
            >
              <div className="subcat-flow-head">
                <b>{target.label}</b>
                <span className="subcat-flow-kind">{scope}</span>
              </div>
              <div className="subcat-flow-meta">{enabledCount} 關</div>
              <div className="subcat-flow-summary">{flowSummary(steps)}</div>
              <div className="subcat-flow-meta">{fieldsSummary(fields, steps)}</div>
              {defaultCount > 0 && (
                <div className="subcat-flow-meta">預設承接人 {defaultCount} 關</div>
              )}
              <div className="capa-action-bar">
                <button
                  type="button"
                  className="button button-outline button-sm"
                  onClick={() => openEditor(target)}
                >
                  設定流程
                </button>
              </div>
            </article>
          );
        })}
      </div>

      {selectedTarget && (
        <div className="subcat-flow-editor">
          <h4>
            編輯流程：{selectedTarget.label}（目前 {enabledSteps.length} 關）
          </h4>
          <p className="settings-note">
            可改關卡開關與順序，並為每關設一位預設承接人（審查員除外，由組長指派；未填時建案由該案負責組／小組推導）；關卡名稱固定為現行六關，不新增（自訂關卡須另案改狀態機）。儲存後，該子類方塊與新案審查表會立即套用新流程與欄位。
          </p>
          {localError && (
            <p className="settings-note" role="alert">
              {localError}
            </p>
          )}
          {draftSteps.map((step, index) => (
            <div key={`${step.phase}-${step.role}-${index}`} className="capa-approval-row">
              <span className={`approval-dot${step.enabled ? " approved" : ""}`}>{index + 1}</span>
              <div>
                <b>
                  第 {index + 1} 關 · {step.phase} · {step.role}
                </b>
                <small>{step.enabled ? "開啟" : "關閉（送審時不列入）"}</small>
                {(() => {
                  const { people, hint } = defaultAssigneeCandidates(step.role, users);
                  if (step.role === "審查員") {
                    return <small>{hint}</small>;
                  }
                  const setDefault = (id: string, name: string) =>
                    setDraftSteps((current) =>
                      current.map((row, idx) =>
                        idx === index
                          ? {
                              ...row,
                              ...(id.trim() && name.trim()
                                ? { defaultAssigneeId: id.trim(), defaultAssigneeName: name.trim() }
                                : { defaultAssigneeId: undefined, defaultAssigneeName: undefined }),
                            }
                          : row,
                      ),
                    );
                  return (
                    <>
                      <small>
                        預設承接人：
                        {step.defaultAssigneeId && step.defaultAssigneeName
                          ? `${step.defaultAssigneeName}（${step.defaultAssigneeId}）`
                          : "未設定（建案時由組織推導，推導不到留空待手動指定）"}
                      </small>
                      {hint && <small>{hint}</small>}
                      {users.length > 0 ? (
                        <select
                          className="text-input"
                          value={step.defaultAssigneeId ?? ""}
                          onChange={(event) => {
                            const person = people.find((u) => u.staffId === event.target.value);
                            setDefault(person?.staffId ?? "", person?.name ?? "");
                          }}
                          aria-label={`第 ${index + 1} 關預設承接人`}
                        >
                          <option value="">（未設定）</option>
                          {people.map((person) => (
                            <option key={person.staffId} value={person.staffId}>
                              {person.name}（{person.staffId}）
                            </option>
                          ))}
                        </select>
                      ) : (
                        <div className="approval-actions">
                          <input
                            className="text-input"
                            value={step.defaultAssigneeId ?? ""}
                            onChange={(event) =>
                              setDefault(event.target.value, step.defaultAssigneeName ?? "")
                            }
                            placeholder="預設承接人職編"
                            aria-label={`第 ${index + 1} 關預設承接人職編`}
                          />
                          <input
                            className="text-input"
                            value={step.defaultAssigneeName ?? ""}
                            onChange={(event) =>
                              setDefault(step.defaultAssigneeId ?? "", event.target.value)
                            }
                            placeholder="預設承接人姓名"
                            aria-label={`第 ${index + 1} 關預設承接人姓名`}
                          />
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
              <div className="approval-actions">
                <label className="form-field">
                  <input
                    type="checkbox"
                    checked={step.enabled}
                    onChange={(event) =>
                      setDraftSteps((current) =>
                        current.map((row, idx) =>
                          idx === index ? { ...row, enabled: event.target.checked } : row,
                        ),
                      )
                    }
                  />{" "}
                  開啟
                </label>
                <button
                  type="button"
                  className="button button-outline button-sm"
                  disabled={index === 0}
                  onClick={() => moveStep(index, -1)}
                >
                  上移
                </button>
                <button
                  type="button"
                  className="button button-outline button-sm"
                  disabled={index === draftSteps.length - 1}
                  onClick={() => moveStep(index, 1)}
                >
                  下移
                </button>
              </div>
            </div>
          ))}
          <div className="capa-action-bar">
            <button
              type="button"
              className="button button-outline"
              onClick={() => setDraftSteps(cloneTemplateSteps(DEFAULT_APPROVAL_TEMPLATE_STEPS))}
            >
              恢復預設六關
            </button>
          </div>

          <h4>審核表欄位（{selectedTarget.label}）</h4>
          <label className="form-field">
            <input
              type="checkbox"
              checked={draftFields.showSubmitterAnswers}
              onChange={(event) =>
                setDraftFields((current) => ({
                  ...current,
                  showSubmitterAnswers: event.target.checked,
                }))
              }
            />{" "}
            送審者作答內容（申請單位填寫區）
          </label>
          <h5>各項確認</h5>
          {confirmItemsForCategory(selectedTarget.category).map((item) => (
            <label key={item} className="form-field">
              <input
                type="checkbox"
                checked={draftFields.confirmItems[item] !== false}
                onChange={(event) =>
                  setDraftFields((current) => ({
                    ...current,
                    confirmItems: { ...current.confirmItems, [item]: event.target.checked },
                  }))
                }
              />{" "}
              {item === "衛教表面效度" ? "衛教表面效度（民眾表面效度）" : item}
            </label>
          ))}
          <h5>各關審核後簽章（照流程關卡走，每一關一個可勾項目）</h5>
          {enabledSteps.map((step, index) => {
            const key = stepKey(step);
            return (
              <label key={key} className="form-field">
                <input
                  type="checkbox"
                  checked={draftFields.stepSignatures[key] !== false}
                  onChange={(event) =>
                    setDraftFields((current) => ({
                      ...current,
                      stepSignatures: { ...current.stepSignatures, [key]: event.target.checked },
                    }))
                  }
                />{" "}
                第 {index + 1} 關 {step.role} 簽章
              </label>
            );
          })}
          <div className="capa-action-bar">
            <button
              type="button"
              className="button button-outline"
              onClick={() => {
                setSelectedTarget(null);
                setSelectedKey("");
                setLocalError("");
              }}
            >
              取消
            </button>
            <button
              type="button"
              className="button button-primary"
              onClick={() => void saveSelected()}
              disabled={saving || !settings}
            >
              {saving ? "儲存中…" : "儲存此子類設定"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
