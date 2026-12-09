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
}: {
  steps: DocumentApprovalTemplateStep[];
  onChange: (next: DocumentApprovalTemplateStep[]) => void;
  label: string;
  /** 流程版本：決定白名單與預設關卡（v4 含品管組副召集人；預設 "v3" 相容舊呼叫）。 */
  flowVersion?: "v3" | "v4";
  /** 恢復預設時用的關卡；未傳時依 flowVersion 取對應公版。 */
  defaultSteps?: DocumentApprovalTemplateStep[];
}) {
  const [addRole, setAddRole] = useState("");
  /** v1.89.64：展開中的關卡（null＝全部收合，只顯示緊湊列；一次只展開一關）。 */
  const [expandedIndex, setExpandedIndex] = useState<number | null>(null);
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
    onChange(next);
  };

  const removeStep = (index: number) => {
    // 刪展開中的關卡即收合；刪它前面的關卡，展開索引跟著前移一格。
    if (expanded === index) setExpandedIndex(null);
    else if (expanded !== null && expanded > index) setExpandedIndex(expanded - 1);
    onChange(steps.filter((_, idx) => idx !== index));
  };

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
  };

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
        const summary = [
          `${step.phase} · ${step.role}`,
          step.role === "專家" && step.expertKind ? step.expertKind : null,
          step.role === "專家" && step.expertScope ? step.expertScope : null,
          step.enabled ? "開啟" : "關閉（送審時不列入）",
        ]
          .filter(Boolean)
          .join(" ／ ");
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
    </div>
  );
}
