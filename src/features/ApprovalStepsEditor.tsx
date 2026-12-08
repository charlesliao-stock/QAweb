/**
 * 送審關卡編輯器（v1.89.50）：每類別各自的關卡增減／順序／開關。
 * 關卡角色固定為 v3 白名單（專家×2／督導／組員審核／組長／品管組召集人／
 * 副主任／公告），不新增關卡名稱；某類別不走專家審查時刪掉專家關即可。
 * 未設定該類別時呼叫端傳入 v3 預設八關；儲存時呼叫端以
 * validateSubCategoryFlowSteps 檢核（至少一關組員審核＋兩關專家，見
 * documents.ts；廢止路徑建案時另行過濾）。
 */
import { useState } from "react";
import {
  V3_APPROVAL_TEMPLATE_STEPS,
  cloneTemplateSteps,
  type DocumentApprovalTemplateStep,
} from "../lib/documents";

/** v3 白名單（段別，角色）對照：新增關卡下拉用。 */
const V3_ROLE_OPTIONS: { phase: DocumentApprovalTemplateStep["phase"]; role: string }[] =
  V3_APPROVAL_TEMPLATE_STEPS.map((step) => ({ phase: step.phase, role: step.role }));

export function ApprovalStepsEditor({
  steps,
  onChange,
  label,
}: {
  steps: DocumentApprovalTemplateStep[];
  onChange: (next: DocumentApprovalTemplateStep[]) => void;
  label: string;
}) {
  const [addRole, setAddRole] = useState("");

  const moveStep = (index: number, delta: number) => {
    const next = [...steps];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };

  const removeStep = (index: number) => {
    onChange(steps.filter((_, idx) => idx !== index));
  };

  /** 可新增的關卡：白名單內、尚未用滿的（專家最多 2 關，其餘最多 1 關）。 */
  const addable = V3_ROLE_OPTIONS.filter((option) => {
    const used = steps.filter(
      (step) => step.phase === option.phase && step.role === option.role,
    ).length;
    return used < (option.role === "專家" ? 2 : 1);
  });

  const addStep = () => {
    const option = V3_ROLE_OPTIONS.find(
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
        <p className="settings-note">目前無關卡（未設定時沿用預設八關）。</p>
      )}
      {steps.map((step, index) => (
        <div key={`${step.phase}-${step.role}-${index}`} className="capa-approval-row">
          <span className={`approval-dot${step.enabled ? " approved" : ""}`}>{index + 1}</span>
          <div>
            <b>
              第 {index + 1} 關 · {step.phase} · {step.role}
            </b>
            <small>{step.enabled ? "開啟" : "關閉（送審時不列入）"}</small>
          </div>
          <div className="approval-actions">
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
      ))}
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
          onClick={() => onChange(cloneTemplateSteps(V3_APPROVAL_TEMPLATE_STEPS))}
        >
          恢復預設八關
        </button>
      </div>
    </div>
  );
}
