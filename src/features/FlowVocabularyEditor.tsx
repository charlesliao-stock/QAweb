/**
 * 流程模板維護區編輯器（v1.89.68 起；v1.89.70 改為只留關卡名稱一列）：
 *
 * 只有一區——流程名詞（關卡名稱），與關卡列表分開維護，資料跟流程模板／
 * 各類流程同一筆設定一起存（草稿由呼叫端持有，儲存時一併寫回）：
 * - 流程名詞：維護流程中的名詞（例 關卡名稱），預設專業審查／行政審查；
 *   每個名詞屬於一個段別（專業審查／行政審查；段別仍是引擎判定依據，
 *   名詞只影響顯示）。新增的名詞出現在關卡設定的關卡名稱下拉；
 *   已被關卡使用的名詞不可刪（按鈕停用＋註明使用關數）。
 * - 負責人（v1.89.70 已拿掉）：不再在此維護——負責人（專家除外）直接讀
 *   「系統管理－組織人員管理－品管組的角色清單、職稱清單」，關卡設定的
 *   負責人員下拉由呼叫端以 assigneeOptions 傳入。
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
  label,
}: {
  vocabulary: FlowTemplateVocabulary;
  onChange: (next: FlowTemplateVocabulary) => void;
  /** 該維護區對應的全部關卡（供使用中判斷）。 */
  steps: DocumentApprovalTemplateStep[];
  label: string;
}) {
  const [nounInput, setNounInput] = useState("");
  const [nounSegment, setNounSegment] = useState<ApprovalPhase>("專業審查");
  const [nounError, setNounError] = useState("");

  const nounUseCount = (name: string): number =>
    steps.filter((step) => effectiveStepNoun(step) === name).length;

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

  return (
    <div className="flow-vocab">
      <h4>流程維護區（{label}）</h4>
      <p className="settings-note">
        關卡名稱（流程名詞）在此維護，與關卡列表分開；新增的名稱會出現在關卡設定的下拉選項。
        已被關卡使用的名稱不可刪除（先把使用它的關卡改掉或刪除）。
        負責人不在此維護：專家除外，其餘直接讀組織人員管理的角色／職稱清單。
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
    </div>
  );
}
