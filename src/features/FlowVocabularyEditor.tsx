/**
 * 流程模板維護區編輯器（v1.89.68，使用者 2026-12-09 回報：新增關卡只能加
 * 行政審查－副主任、8／4 關看起來像寫死）：
 *
 * 兩區與關卡列表分開、各自維護，資料跟流程模板／各類流程同一筆設定一起存
 * （草稿由呼叫端持有，儲存時一併寫回；只放 useState 一關掉就丟的
 * 作法已排除）：
 * - 流程名詞：維護流程中的名詞（例 關卡名稱），預設專業審查／行政審查；
 *   每個名詞屬於一個段別（專業審查／行政審查；段別仍是引擎判定依據，
 *   名詞只影響顯示）。新增的名詞出現在關卡設定的關卡名稱下拉；
 *   已被關卡使用的名詞不可刪（按鈕停用＋註明使用關數）。
 * - 負責人：維護流程中的負責人，預設專家＋系統內的角色／職稱
 *   （由呼叫端從組織與人員管理的角色／職稱讀入建議 chips，不手寫死清單）；
 *   新增的負責人出現在關卡設定的負責人員下拉；已被關卡使用的負責人
 *   不可刪（按鈕停用＋註明使用關數）。
 * 使用中判斷以草稿關卡為準（兩流程共用同一套維護區時，呼叫端傳兩流程
 * 關卡合併；見 SubCategoryFlowSettings）。
 */
import { useState } from "react";
import {
  effectiveStepNoun,
  type ApprovalPhase,
  type DocumentApprovalTemplateStep,
  type FlowTemplateVocabulary,
} from "../lib/documents";

const SEGMENTS: ApprovalPhase[] = ["專業審查", "行政審查"];

export function FlowVocabularyEditor({
  vocabulary,
  onChange,
  steps,
  orgSuggestions = [],
  label,
}: {
  vocabulary: FlowTemplateVocabulary;
  onChange: (next: FlowTemplateVocabulary) => void;
  /** 該維護區對應的全部關卡（供使用中判斷）。 */
  steps: DocumentApprovalTemplateStep[];
  /** 組織角色／職稱建議（尚未在名單內者顯示為可一鍵加入的 chips）。 */
  orgSuggestions?: string[];
  label: string;
}) {
  const [nounInput, setNounInput] = useState("");
  const [nounSegment, setNounSegment] = useState<ApprovalPhase>("專業審查");
  const [nounError, setNounError] = useState("");
  const [assigneeInput, setAssigneeInput] = useState("");
  const [assigneeError, setAssigneeError] = useState("");

  const nounUseCount = (name: string): number =>
    steps.filter((step) => effectiveStepNoun(step) === name).length;
  const assigneeUseCount = (role: string): number =>
    steps.filter((step) => step.role === role).length;

  const addNoun = () => {
    const name = nounInput.trim();
    if (!name) {
      setNounError("請填寫名詞。");
      return;
    }
    if (vocabulary.phaseNames.some((item) => item.name === name)) {
      setNounError(`名詞「${name}」已存在。`);
      return;
    }
    setNounError("");
    setNounInput("");
    onChange({
      ...vocabulary,
      phaseNames: [...vocabulary.phaseNames, { name, segment: nounSegment }],
    });
  };

  const removeNoun = (name: string) => {
    if (nounUseCount(name) > 0) return;
    onChange({
      ...vocabulary,
      phaseNames: vocabulary.phaseNames.filter((item) => item.name !== name),
    });
  };

  const addAssignee = (raw?: string) => {
    const role = (raw ?? assigneeInput).trim();
    if (!role) {
      setAssigneeError("請填寫負責人。");
      return;
    }
    if (vocabulary.assignees.includes(role)) {
      setAssigneeError(`負責人「${role}」已存在。`);
      return;
    }
    setAssigneeError("");
    setAssigneeInput("");
    onChange({ ...vocabulary, assignees: [...vocabulary.assignees, role] });
  };

  const removeAssignee = (role: string) => {
    if (assigneeUseCount(role) > 0) return;
    onChange({
      ...vocabulary,
      assignees: vocabulary.assignees.filter((item) => item !== role),
    });
  };

  const pendingSuggestions = orgSuggestions.filter(
    (name) => name.trim() && !vocabulary.assignees.includes(name),
  );

  return (
    <div className="flow-vocab">
      <h4>流程維護區（{label}）</h4>
      <p className="settings-note">
        名詞與負責人在此維護，與關卡列表分開；新增的名稱與負責人會出現在關卡設定的下拉選項。
        已被關卡使用的名稱／負責人不可刪除（先把使用它的關卡改掉或刪除）。
      </p>
      <section>
        <h5>流程名詞（關卡名稱）</h5>
        {SEGMENTS.map((segment) => {
          const nouns = vocabulary.phaseNames.filter((item) => item.segment === segment);
          return (
            <div key={segment} className="flow-vocab-group">
              <span className="flow-vocab-group-label">{segment}</span>
              {nouns.length === 0 && (
                <span className="settings-note">（尚無名詞）</span>
              )}
              {nouns.map((noun) => {
                const used = nounUseCount(noun.name);
                return (
                  <span key={noun.name} className="flow-vocab-chip">
                    {noun.name}
                    {used > 0 && <small>（{used} 關使用中）</small>}
                    <button
                      type="button"
                      className="button button-outline button-sm"
                      onClick={() => removeNoun(noun.name)}
                      disabled={used > 0}
                      title={used > 0 ? `已有 ${used} 關使用，不可刪除` : "刪除此名詞"}
                      aria-label={`刪除名詞 ${noun.name}`}
                    >
                      刪除
                    </button>
                  </span>
                );
              })}
            </div>
          );
        })}
        <div className="capa-action-bar">
          <input
            className="text-input"
            value={nounInput}
            onChange={(event) => setNounInput(event.target.value)}
            placeholder="新增名詞，例如 初審"
            aria-label={`新增流程名詞（${label}）`}
          />
          <select
            className="text-input"
            value={nounSegment}
            onChange={(event) => setNounSegment(event.target.value as ApprovalPhase)}
            aria-label="新增名詞所屬段別"
          >
            {SEGMENTS.map((segment) => (
              <option key={segment} value={segment}>
                屬於：{segment}
              </option>
            ))}
          </select>
          <button type="button" className="button button-outline button-sm" onClick={addNoun}>
            新增名詞
          </button>
        </div>
        {nounError && (
          <p className="settings-note" role="alert">
            {nounError}
          </p>
        )}
      </section>
      <section>
        <h5>負責人</h5>
        <div className="flow-vocab-group">
          {vocabulary.assignees.length === 0 && (
            <span className="settings-note">（尚無負責人）</span>
          )}
          {vocabulary.assignees.map((role) => {
            const used = assigneeUseCount(role);
            return (
              <span key={role} className="flow-vocab-chip">
                {role}
                {used > 0 && <small>（{used} 關使用中）</small>}
                <button
                  type="button"
                  className="button button-outline button-sm"
                  onClick={() => removeAssignee(role)}
                  disabled={used > 0}
                  title={used > 0 ? `已有 ${used} 關使用，不可刪除` : "刪除此負責人"}
                  aria-label={`刪除負責人 ${role}`}
                >
                  刪除
                </button>
              </span>
            );
          })}
        </div>
        <div className="capa-action-bar">
          <input
            className="text-input"
            value={assigneeInput}
            onChange={(event) => setAssigneeInput(event.target.value)}
            placeholder="新增負責人，例如 品管組執行秘書"
            aria-label={`新增負責人（${label}）`}
          />
          <button
            type="button"
            className="button button-outline button-sm"
            onClick={() => addAssignee()}
          >
            新增負責人
          </button>
        </div>
        {assigneeError && (
          <p className="settings-note" role="alert">
            {assigneeError}
          </p>
        )}
        {pendingSuggestions.length > 0 && (
          <p className="settings-note">
            從組織角色／職稱加入：
            {pendingSuggestions.map((name) => (
              <button
                key={name}
                type="button"
                className="button button-outline button-sm flow-vocab-suggest"
                onClick={() => addAssignee(name)}
                aria-label={`加入負責人 ${name}`}
              >
                ＋ {name}
              </button>
            ))}
          </p>
        )}
      </section>
    </div>
  );
}
