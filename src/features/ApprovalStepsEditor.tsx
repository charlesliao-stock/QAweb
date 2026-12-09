/**
 * 送審關卡編輯器（v1.89.50；v1.89.55 加 v4 白名單）：每類別各自的關卡增減／
 * 順序／開關。關卡角色依 flowVersion 取白名單——v3（專家×2／督導／組員審核／
 * 組長／品管組召集人／副主任／公告）、v4 另加品管組副召集人（Q10；副主任仍可選，
 * 但不在 v4 預設鏈），不新增關卡名稱；某類別不走專家審查時刪掉專家關即可。
 * 未設定該類別時呼叫端傳入預設關卡（v4 為 V4_APPROVAL_TEMPLATE_STEPS）；儲存時
 * 呼叫端以 validateSubCategoryFlowSteps 檢核（至少一關組員審核＋兩關專家，見
 * documents.ts；廢止路徑建案時另行過濾）。
 * v1.89.63（獨立審核流程設定）：每關可編關卡名稱（自訂名稱，未填顯示
 * 「第 N 關 · 段別 · 角色」）、可改負責人員（品管組內的角色，下拉選取，
 * 專家最多 2 關、其餘最多 1 關）；專家關另可選專家角色（醫療科主治醫師／
 * 教育部部定教職者／此領域照護護理師）與來源（系統內／系統外）。
 * v1.89.64：關卡緊湊列——預設全部收合，只顯示順序、名稱與負責人員摘要；
 * 點某一關才展開完整編輯區（一次只展開一關），上移／下移／刪除留在緊湊列
 * 上可直接操作，不用展開。收合是 UI 狀態（useState），不進資料結構。
 * v1.89.67：新增左右兩欄版式（layout="split"，審核流程設定頁的模板編輯用，
 * 示意圖 4：左關卡順序列表＋右第 N 關設定）；緊湊版式為預設，設定負責小組內
 * 各類流程編輯沿用緊湊版式，流程邏輯與資料結構兩版式共用、不變。
 * 此元件亦用於設定負責小組內各類流程編輯（SubCategoryFlowSettings），
 * 緊湊版式兩處共用，流程邏輯與資料結構不變。
 */
import { useState } from "react";
import {
  EXPERT_KINDS,
  EXPERT_SCOPES,
  V3_APPROVAL_TEMPLATE_STEPS,
  V4_APPROVAL_TEMPLATE_STEPS,
  approvalTemplateStepKeysFor,
  cloneTemplateSteps,
  formatTemplateStepName,
  type DocumentApprovalTemplateStep,
} from "../lib/documents";


export function ApprovalStepsEditor({
  steps,
  onChange,
  label,
  flowVersion = "v3",
  defaultSteps,
  /** 版式：compact＝緊湊收合列（預設，各類流程編輯用）；split＝左右兩欄
   * （左關卡順序列表＋右第 N 關設定，審核流程設定頁模板編輯用，示意圖 4）。 */
  layout = "compact",
}: {
  steps: DocumentApprovalTemplateStep[];
  onChange: (next: DocumentApprovalTemplateStep[]) => void;
  label: string;
  /** 流程版本：決定白名單與預設關卡（v4 含品管組副召集人；預設 "v3" 相容舊呼叫）。 */
  flowVersion?: "v3" | "v4";
  /** 恢復預設時用的關卡；未傳時依 flowVersion 取對應公版。 */
  defaultSteps?: DocumentApprovalTemplateStep[];
  layout?: "compact" | "split";
}) {
  const [addRole, setAddRole] = useState("");
  /** v1.89.64：展開中的關卡（null＝全部收合，只顯示緊湊列；一次只展開一關）。 */
  const [expandedIndex, setExpandedIndex] = useState<number | null>(null);
  /** v1.89.67 split：左右兩欄選中的關卡（預設第 1 關；增減後越界視為最後一關）。 */
  const [splitSelected, setSplitSelected] = useState(0);
  /** 關卡順序列表的選中關（split 用；空關卡時為 -1）。 */
  const splitIndex = steps.length === 0 ? -1 : Math.min(splitSelected, steps.length - 1);
  /** 關卡增減後索引可能越界，越界視為全部收合。 */
  const expanded =
    expandedIndex !== null && expandedIndex < steps.length ? expandedIndex : null;
  const toggleStep = (index: number) =>
    setExpandedIndex(expanded === index ? null : index);

  /** 白名單（段別，角色）對照：新增關卡下拉用（v4 含品管組副召集人）。 */
  const roleOptions: { phase: DocumentApprovalTemplateStep["phase"]; role: string }[] =
    approvalTemplateStepKeysFor(flowVersion).map((key) => {
      const [phase, role] = key.split("／");
      return { phase: phase as DocumentApprovalTemplateStep["phase"], role: role ?? "" };
    });
  const fallbackSteps =
    defaultSteps ??
    (flowVersion === "v4"
      ? V4_APPROVAL_TEMPLATE_STEPS
      : V3_APPROVAL_TEMPLATE_STEPS);

  const moveStep = (index: number, delta: number) => {
    const next = [...steps];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    // 展開中的關卡跟著移動。
    if (expanded === index) setExpandedIndex(target);
    else if (expanded === target) setExpandedIndex(index);
    // split 選中的關卡跟著移動。
    if (splitIndex === index) setSplitSelected(target);
    else if (splitIndex === target) setSplitSelected(index);
    onChange(next);
  };

  const removeStep = (index: number) => {
    // 刪展開中的關卡即收合；刪它前面的關卡，展開索引跟著前移一格。
    if (expanded === index) setExpandedIndex(null);
    else if (expanded !== null && expanded > index) setExpandedIndex(expanded - 1);
    // split：刪選中的關卡改選同一位置的下一關（刪最後一關改選前一關）；
    // 刪它前面的關卡，選中索引跟著前移一格。
    if (splitIndex === index) setSplitSelected(Math.max(0, index - 1));
    else if (splitIndex > index) setSplitSelected(splitIndex - 1);
    onChange(steps.filter((_, idx) => idx !== index));
  };

  /** 關卡負責人員摘要（段別・角色／專家角色／來源／開關；緊湊列與 split 列表共用）。 */
  const stepSummary = (step: DocumentApprovalTemplateStep): string =>
    [
      `${step.phase} · ${step.role}`,
      step.role === "專家" && step.expertKind ? step.expertKind : null,
      step.role === "專家" && step.expertScope ? step.expertScope : null,
      step.enabled ? "開啟" : "關閉（送審時不列入）",
    ]
      .filter(Boolean)
      .join(" ／ ");

  /**
   * split 列表徽章（示意圖 4）：選中的關卡為「編輯中」；其餘關卡有自訂名稱
   * 或專家角色＋來源皆已設定者為「已設定」，否則為「未設定」（預設公版關卡
   * 皆為未設定，符合示意圖第 2–8 關皆顯示「未設定」）。
   */
  const stepConfigured = (step: DocumentApprovalTemplateStep): boolean =>
    Boolean(step.name) ||
    (step.role === "專家" && Boolean(step.expertKind) && Boolean(step.expertScope));

  /** 改某關的負責人員（品管組內的角色，下拉選取；非專家關改角色時清掉專家欄位）。 */
  const changeStepRole = (index: number, key: string) => {
    const option = roleOptions.find((item) => `${item.phase}／${item.role}` === key);
    if (!option) return;
    // 名額檢查（不含本關自己）：專家最多 2 關，其餘最多 1 關。
    const used = steps.filter(
      (step, idx) =>
        idx !== index && step.phase === option.phase && step.role === option.role,
    ).length;
    if (used >= (option.role === "專家" ? 2 : 1)) return;
    onChange(
      steps.map((step, idx) => {
        if (idx !== index) return step;
        const next: DocumentApprovalTemplateStep = {
          ...step,
          phase: option.phase,
          role: option.role,
        };
        if (option.role !== "專家") {
          delete next.expertKind;
          delete next.expertScope;
        }
        return next;
      }),
    );
  };

  /** 某關可改成的負責人員選項（本關現值＋未用滿的白名單組合）。 */
  const roleOptionsFor = (index: number): { phase: DocumentApprovalTemplateStep["phase"]; role: string }[] => {
    const current = steps[index];
    return roleOptions.filter((option) => {
      if (current && option.phase === current.phase && option.role === current.role) return true;
      const used = steps.filter(
        (step, idx) =>
          idx !== index && step.phase === option.phase && step.role === option.role,
      ).length;
      return used < (option.role === "專家" ? 2 : 1);
    });
  };

  const updateStep = (
    index: number,
    patch: Partial<DocumentApprovalTemplateStep> & {
      clearName?: boolean;
      clearExpertKind?: boolean;
      clearExpertScope?: boolean;
    },
  ) => {
    const { clearName, clearExpertKind, clearExpertScope, ...fields } = patch;
    onChange(
      steps.map((step, idx) => {
        if (idx !== index) return step;
        const next: DocumentApprovalTemplateStep = { ...step, ...fields };
        if (clearName) delete next.name;
        if (clearExpertKind) delete next.expertKind;
        if (clearExpertScope) delete next.expertScope;
        return next;
      }),
    );
  };

  /** 可新增的關卡：白名單內、尚未用滿的（專家最多 2 關，其餘最多 1 關）。 */
  const addable = roleOptions.filter((option) => {
    const used = steps.filter(
      (step) => step.phase === option.phase && step.role === option.role,
    ).length;
    return used < (option.role === "專家" ? 2 : 1);
  });

  const addStep = () => {
    const option = roleOptions.find(
      (item) => `${item.phase}／${item.role}` === addRole,
    );
    if (!option) return;
    if (!addable.some((item) => `${item.phase}／${item.role}` === addRole)) return;
    onChange([...steps, { phase: option.phase, role: option.role, enabled: true }]);
    setAddRole("");
    // split：新增後直接選中新增的關卡，方便接著設定。
    setSplitSelected(steps.length);
  };

  /** 新增關卡＋恢復預設列（兩版式共用；split 放在左列表下方，compact 放在底部）。 */
  const addBar = (
    <div className="capa-action-bar">
      <select
        className="text-input"
        value={addRole}
        onChange={(event) => setAddRole(event.target.value)}
        aria-label={`新增關卡（${label}）`}
      >
        <option value="">（新增關卡…）</option>
        {addable.map((option) => (
          <option key={`${option.phase}／${option.role}`} value={`${option.phase}／${option.role}`}>
            {option.phase} · {option.role}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="button button-outline button-sm"
        onClick={addStep}
        disabled={!addRole}
      >
        新增關卡
      </button>
      <button
        type="button"
        className="button button-outline button-sm"
        onClick={() => onChange(cloneTemplateSteps(fallbackSteps))}
      >
        {flowVersion === "v4" ? "恢復預設 v4 關卡" : "恢復預設八關"}
      </button>
    </div>
  );

  // v1.89.67 split：左右兩欄（示意圖 4）——左關卡順序列表（點選切換編輯中關卡，
  // 上移／下移在列表上直接操作），右第 N 關設定（關卡名稱、負責人員、專家角色、
  // 專家來源、開啟此關）；新增關卡列在左列表下方。
  if (layout === "split") {
    const selectedStep = splitIndex >= 0 ? steps[splitIndex] : undefined;
    return (
      <div className="approval-split">
        <div className="approval-split-list">
          <h4>關卡順序</h4>
          {steps.length === 0 && (
            <p className="settings-note">
              目前無關卡（未設定時沿用{flowVersion === "v4" ? " v4 預設關卡" : "預設八關"}）。
            </p>
          )}
          {steps.map((step, index) => {
            const isSelected = splitIndex === index;
            return (
              <div
                key={`${step.phase}-${step.role}-${index}`}
                className={`approval-split-item${isSelected ? " is-selected" : ""}`}
              >
                <button
                  type="button"
                  className="approval-split-select"
                  aria-current={isSelected}
                  aria-label={`編輯第 ${index + 1} 關`}
                  onClick={() => setSplitSelected(index)}
                >
                  <span className={`approval-split-num${step.enabled ? " enabled" : ""}`}>
                    {index + 1}
                  </span>
                  <span className="approval-split-name">
                    <b>{formatTemplateStepName(step, index)}</b>
                    <small>{stepSummary(step)}</small>
                  </span>
                  <span className="approval-split-badge">
                    {isSelected ? "編輯中" : stepConfigured(step) ? "已設定" : "未設定"}
                  </span>
                </button>
                <span className="approval-split-move">
                  <button
                    type="button"
                    className="button button-outline button-sm"
                    disabled={index === 0}
                    onClick={() => moveStep(index, -1)}
                    aria-label={`第 ${index + 1} 關上移`}
                  >
                    上移
                  </button>
                  <button
                    type="button"
                    className="button button-outline button-sm"
                    disabled={index === steps.length - 1}
                    onClick={() => moveStep(index, 1)}
                    aria-label={`第 ${index + 1} 關下移`}
                  >
                    下移
                  </button>
                </span>
              </div>
            );
          })}
          {addBar}
        </div>
        <div className="approval-split-detail">
          {selectedStep ? (
            <>
              <h4>第 {splitIndex + 1} 關設定</h4>
              {/* v1.89.63：關卡名稱可編（留空＝顯示預設「第 N 關 · 段別 · 角色」）。 */}
              <label className="form-field">
                關卡名稱
                <input
                  className="text-input"
                  value={selectedStep.name ?? ""}
                  placeholder={formatTemplateStepName({ ...selectedStep, name: undefined }, splitIndex)}
                  onChange={(event) => {
                    const value = event.target.value.trim();
                    if (value) updateStep(splitIndex, { name: value });
                    else updateStep(splitIndex, { clearName: true });
                  }}
                  aria-label={`第 ${splitIndex + 1} 關名稱`}
                />
              </label>
              {/* v1.89.63：負責人員為品管組內的角色（下拉選角色，不手填姓名）。 */}
              <label className="form-field">
                負責人員（品管組內的角色）
                <select
                  className="text-input"
                  value={`${selectedStep.phase}／${selectedStep.role}`}
                  onChange={(event) => changeStepRole(splitIndex, event.target.value)}
                  aria-label={`第 ${splitIndex + 1} 關負責人員`}
                >
                  {roleOptionsFor(splitIndex).map((option) => (
                    <option key={`${option.phase}／${option.role}`} value={`${option.phase}／${option.role}`}>
                      {option.phase} · {option.role}
                    </option>
                  ))}
                </select>
              </label>
              {/* v1.89.63：專家關的專家角色與來源（可為系統內或系統外的人）。 */}
              {selectedStep.role === "專家" && (
                <>
                  <label className="form-field">
                    專家角色
                    <select
                      className="text-input"
                      value={selectedStep.expertKind ?? ""}
                      onChange={(event) => {
                        const value = event.target.value;
                        if (value) {
                          updateStep(splitIndex, {
                            expertKind: value as DocumentApprovalTemplateStep["expertKind"],
                          });
                        } else {
                          updateStep(splitIndex, { clearExpertKind: true });
                        }
                      }}
                      aria-label={`第 ${splitIndex + 1} 關專家角色`}
                    >
                      <option value="">（未指定）</option>
                      {EXPERT_KINDS.map((kind) => (
                        <option key={kind} value={kind}>
                          {kind}
                        </option>
                      ))}
                    </select>
                    <span className="settings-note">專家角色可從系統支援的類別中選擇。</span>
                  </label>
                  <label className="form-field">
                    專家來源
                    <select
                      className="text-input"
                      value={selectedStep.expertScope ?? ""}
                      onChange={(event) => {
                        const value = event.target.value;
                        if (value) {
                          updateStep(splitIndex, {
                            expertScope: value as DocumentApprovalTemplateStep["expertScope"],
                          });
                        } else {
                          updateStep(splitIndex, { clearExpertScope: true });
                        }
                      }}
                      aria-label={`第 ${splitIndex + 1} 關專家來源`}
                    >
                      <option value="">（未指定）</option>
                      {EXPERT_SCOPES.map((scope) => (
                        <option key={scope} value={scope}>
                          {scope}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              )}
              <label className="form-field">
                <input
                  type="checkbox"
                  checked={selectedStep.enabled}
                  onChange={(event) =>
                    onChange(
                      steps.map((row, idx) =>
                        idx === splitIndex ? { ...row, enabled: event.target.checked } : row,
                      ),
                    )
                  }
                />{" "}
                開啟此關
              </label>
              <div className="capa-action-bar">
                <button
                  type="button"
                  className="button button-outline button-sm"
                  onClick={() => removeStep(splitIndex)}
                >
                  刪除此關
                </button>
              </div>
            </>
          ) : (
            <p className="settings-note">請先新增關卡，再設定第 1 關。</p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div>
      <h4>
        送審關卡（{label}，共 {steps.length} 關；順序即審核順序）
      </h4>
      {steps.length === 0 && (
        <p className="settings-note">
          目前無關卡（未設定時沿用{flowVersion === "v4" ? " v4 預設關卡" : "預設八關"}）。
        </p>
      )}
      {steps.map((step, index) => {
        const isOpen = expanded === index;
        const summary = stepSummary(step);
        return (
          <div key={`${step.phase}-${step.role}-${index}`} className="capa-approval-row">
            <span className={`approval-dot${step.enabled ? " approved" : ""}`}>{index + 1}</span>
            <div>
              {/* 緊湊列：順序、名稱、負責人員摘要；點名稱區展開／收合編輯區。 */}
              <button
                type="button"
                className="approval-step-toggle"
                aria-expanded={isOpen}
                aria-label={`${isOpen ? "收合" : "展開"}第 ${index + 1} 關`}
                onClick={() => toggleStep(index)}
              >
                <b>{formatTemplateStepName(step, index)}</b>
                <small>{summary}</small>
              </button>
              {isOpen && (
                <div className="approval-step-detail">
                  {/* v1.89.63：關卡名稱可編（留空＝顯示預設「第 N 關 · 段別 · 角色」）。 */}
                  <label className="form-field">
                    關卡名稱
                    <input
                      className="text-input"
                      value={step.name ?? ""}
                      placeholder={formatTemplateStepName({ ...step, name: undefined }, index)}
                      onChange={(event) => {
                        const value = event.target.value.trim();
                        if (value) updateStep(index, { name: value });
                        else updateStep(index, { clearName: true });
                      }}
                      aria-label={`第 ${index + 1} 關名稱`}
                    />
                  </label>
                  {/* v1.89.63：負責人員為品管組內的角色（下拉選角色，不手填姓名）。 */}
                  <label className="form-field">
                    負責人員（品管組內的角色）
                    <select
                      className="text-input"
                      value={`${step.phase}／${step.role}`}
                      onChange={(event) => changeStepRole(index, event.target.value)}
                      aria-label={`第 ${index + 1} 關負責人員`}
                    >
                      {roleOptionsFor(index).map((option) => (
                        <option key={`${option.phase}／${option.role}`} value={`${option.phase}／${option.role}`}>
                          {option.phase} · {option.role}
                        </option>
                      ))}
                    </select>
                  </label>
                  {/* v1.89.63：專家關的專家角色與來源（可為系統內或系統外的人）。 */}
                  {step.role === "專家" && (
                    <>
                      <label className="form-field">
                        專家角色
                        <select
                          className="text-input"
                          value={step.expertKind ?? ""}
                          onChange={(event) => {
                            const value = event.target.value;
                            if (value) {
                              updateStep(index, {
                                expertKind: value as DocumentApprovalTemplateStep["expertKind"],
                              });
                            } else {
                              updateStep(index, { clearExpertKind: true });
                            }
                          }}
                          aria-label={`第 ${index + 1} 關專家角色`}
                        >
                          <option value="">（未指定）</option>
                          {EXPERT_KINDS.map((kind) => (
                            <option key={kind} value={kind}>
                              {kind}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="form-field">
                        專家來源
                        <select
                          className="text-input"
                          value={step.expertScope ?? ""}
                          onChange={(event) => {
                            const value = event.target.value;
                            if (value) {
                              updateStep(index, {
                                expertScope: value as DocumentApprovalTemplateStep["expertScope"],
                              });
                            } else {
                              updateStep(index, { clearExpertScope: true });
                            }
                          }}
                          aria-label={`第 ${index + 1} 關專家來源`}
                        >
                          <option value="">（未指定）</option>
                          {EXPERT_SCOPES.map((scope) => (
                            <option key={scope} value={scope}>
                              {scope}
                            </option>
                          ))}
                        </select>
                      </label>
                    </>
                  )}
                  <label className="form-field">
                    <input
                      type="checkbox"
                      checked={step.enabled}
                      onChange={(event) =>
                        onChange(
                          steps.map((row, idx) =>
                            idx === index ? { ...row, enabled: event.target.checked } : row,
                          ),
                        )
                      }
                    />{" "}
                    開啟
                  </label>
                </div>
              )}
            </div>
            <div className="approval-actions">
              <button
                type="button"
                className="button button-outline button-sm"
                aria-expanded={isOpen}
                aria-label={`${isOpen ? "收合" : "展開"}第 ${index + 1} 關編輯區`}
                onClick={() => toggleStep(index)}
              >
                {isOpen ? "收合" : "展開"}
              </button>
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
                disabled={index === steps.length - 1}
                onClick={() => moveStep(index, 1)}
              >
                下移
              </button>
              <button
                type="button"
                className="button button-outline button-sm"
                onClick={() => removeStep(index)}
              >
                刪除
              </button>
            </div>
          </div>
        );
      })}
      {addBar}
    </div>
  );
}
