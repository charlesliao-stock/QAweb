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
 * v1.89.68（使用者 2026-12-09 回報：新增關卡只能加行政審查－副主任）：
 * 寫死白名單（V4_APPROVAL_TEMPLATE_STEP_KEYS，9 組）＋每角色最多 1 關
 * （專家最多 2 關）是根因——預設 8 關已佔 8 組，只剩行政審查／副主任可加。
 * 改由呼叫端傳入的維護區（vocabulary：流程名詞＋負責人名單）決定選項：
 * 新增關卡時關卡名稱（名詞，按段別分組）與負責人員皆可自由選，不設硬上限；
 * 8 關／4 關只是預設數。同一組（段別／名詞／負責人）不可重複（專家同組
 * 最多 2 關，其餘最多 1 關）；想加第二位督導時，改用不同名詞即可
 * （例 初審－督導）。刪除關卡至少留 1 關，刪到 0 關在編輯器即擋下
 * （儲存檢核亦擋）。段別（phase）仍是引擎判定依據，名詞只影響顯示。
 * v1.89.70（使用者 2026-12-09 定案）：關卡組成改三欄——關卡名稱＋負責人＋
 * 工作（派工／審核／公告，每關一種，公告只能是最後一關）；負責人維護區
 * 整個拿掉，負責人（專家除外）直接讀組織人員管理的角色／職稱清單
 * （呼叫端以 assigneeOptions 傳入）；關卡名稱維護區只留一列名詞。
 * 三元組去重改含工作（段別／名詞／負責人／工作），同一負責人可同時出現在
 * 不同工作的關卡（例 組長派工關＋組長審核關、召集人審核關＋召集人公告關）。
 * 新增關卡的負責人下拉像名詞下拉一樣給預設值（第一個可選負責人），
 * 不再因負責人未選就一直灰掉；關卡數不設硬上限。
 * v1.89.71（流程修訂完無法儲存）：新增關卡改插在公告關之前（公告只能是
 * 最後一關），不再 append 到尾端；工作下拉編輯中不擋人（草稿可暫時不合規，
 * 公告暫時不在最後一關亦可選，儲存時才檢核）。
 */
import { useState } from "react";
import {
  EXPERT_KINDS,
  EXPERT_SCOPES,
  STEP_WORKS,
  V3_APPROVAL_TEMPLATE_STEPS,
  V4_APPROVAL_TEMPLATE_STEPS,
  cloneTemplateSteps,
  effectiveStepNoun,
  effectiveStepWork,
  expertDisplayRole,
  formatTemplateStepName,
  type ApprovalPhase,
  type DocumentApprovalTemplateStep,
  type FlowPhaseNoun,
  type FlowTemplateVocabulary,
  type StepWork,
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
  /** 流程維護區（v1.89.68，必填）：流程名詞，決定新增／改關的關卡名稱
   * 下拉選項；舊版寫死白名單已不再使用。 */
  vocabulary,
  /** 負責人選項（v1.89.70）：專家＋組織人員管理的品管組角色／職稱清單，
   * 由呼叫端傳入；未傳時只剩「專家」（不讀流程模板自己的維護區，v1.89.72 補充定案）。 */
  assigneeOptions,
}: {
  steps: DocumentApprovalTemplateStep[];
  onChange: (next: DocumentApprovalTemplateStep[]) => void;
  label: string;
  /** 流程版本：決定白名單與預設關卡（v4 含品管組副召集人；預設 "v3" 相容舊呼叫）。 */
  flowVersion?: "v3" | "v4";
  /** 恢復預設時用的關卡；未傳時依 flowVersion 取對應公版。 */
  defaultSteps?: DocumentApprovalTemplateStep[];
  layout?: "compact" | "split";
  vocabulary: FlowTemplateVocabulary;
  assigneeOptions?: string[];
}) {
  /** v1.89.70：負責人下拉來源——組織品管組角色／職稱清單（呼叫端傳入，
   * v1.89.72 補充定案：只讀這兩個清單；未傳時只剩「專家」，不再退回
   * 流程模板自己的維護區名單。 */
  const assigneeList = assigneeOptions ?? ["專家"];
  /** v1.89.68：新增關卡的兩個下拉（關卡名稱＋負責人員），預設第一個名詞。 */
  const [addNoun, setAddNoun] = useState("");
  const [addAssignee, setAddAssignee] = useState("");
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

  /** 維護區名詞查表（名稱→名詞；名詞決定段別）。 */
  const nounFor = (name: string): FlowPhaseNoun | undefined =>
    vocabulary.phaseNames.find((item) => item.name === name);
  /** 某四元組（段別／名詞／負責人／工作）在關卡中的筆數（排除指定索引者）。
   * v1.89.70：去重含工作——同一負責人可同時出現在不同工作的關卡
   * （組長派工＋組長審核、召集人審核＋召集人公告）。 */
  const tripleCount = (
    phase: ApprovalPhase,
    nounName: string,
    role: string,
    work: StepWork,
    excludeIndex = -1,
  ): number =>
    steps.filter(
      (step, idx) =>
        idx !== excludeIndex &&
        step.phase === phase &&
        effectiveStepNoun(step) === nounName &&
        step.role === role &&
        effectiveStepWork(step) === work,
    ).length;
  /** 某四元組是否還能用（專家同組最多 2 關，其餘最多 1 關）。 */
  const canUseTriple = (
    phase: ApprovalPhase,
    nounName: string,
    role: string,
    work: StepWork,
    excludeIndex = -1,
  ): boolean =>
    tripleCount(phase, nounName, role, work, excludeIndex) < (role === "專家" ? 2 : 1);

  /** 新增關卡可選的負責人（已選名詞下、尚未用滿的四元組；新關預設工作為審核）。 */
  const addableAssigneesFor = (nounName: string, work: StepWork = "審核"): string[] => {
    const noun = nounFor(nounName);
    if (!noun) return [];
    return assigneeList.filter((role) =>
      canUseTriple(noun.segment, noun.name, role, work),
    );
  };
  /** 新增關卡下拉的預設名詞（未選時取第一個名詞）。 */
  const effectiveAddNoun = addNoun || vocabulary.phaseNames[0]?.name || "";
  const addableAssignees = addableAssigneesFor(effectiveAddNoun);
  /** v1.89.70（bug 修復）：新增關卡的負責人下拉像名詞下拉一樣給預設值
   * （第一個可選負責人），不再因負責人未選就一直灰掉。 */
  const effectiveAddAssignee = addAssignee || addableAssignees[0] || "";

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
    // v1.89.68：刪除關卡至少留 1 關，刪到 0 關在編輯器即擋下。
    if (steps.length <= 1) return;
    // 刪展開中的關卡即收合；刪它前面的關卡，展開索引跟著前移一格。
    if (expanded === index) setExpandedIndex(null);
    else if (expanded !== null && expanded > index) setExpandedIndex(expanded - 1);
    // split：刪選中的關卡改選同一位置的下一關（刪最後一關改選前一關）；
    // 刪它前面的關卡，選中索引跟著前移一格。
    if (splitIndex === index) setSplitSelected(Math.max(0, index - 1));
    else if (splitIndex > index) setSplitSelected(splitIndex - 1);
    onChange(steps.filter((_, idx) => idx !== index));
  };

  /** 關卡負責人員摘要（名詞・負責人・工作／專家角色／來源／開關；緊湊列與 split 列表共用）。 */
  const stepSummary = (step: DocumentApprovalTemplateStep): string =>
    [
      `${effectiveStepNoun(step)} · ${expertDisplayRole(step)} · ${effectiveStepWork(step)}`,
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

  const updateStep = (
    index: number,
    patch: Partial<DocumentApprovalTemplateStep> & {
      clearName?: boolean;
      clearPhaseName?: boolean;
      clearExpertKind?: boolean;
      clearExpertScope?: boolean;
    },
  ) => {
    const { clearName, clearPhaseName, clearExpertKind, clearExpertScope, ...fields } = patch;
    onChange(
      steps.map((step, idx) => {
        if (idx !== index) return step;
        const next: DocumentApprovalTemplateStep = { ...step, ...fields };
        if (clearName) delete next.name;
        if (clearPhaseName) delete next.phaseName;
        if (clearExpertKind) delete next.expertKind;
        if (clearExpertScope) delete next.expertScope;
        return next;
      }),
    );
  };

  /** 改某關的關卡名稱（名詞下拉；名詞決定段別，名詞＝段別名時不存 phaseName）。 */
  const changeStepNoun = (index: number, nounName: string) => {
    const noun = nounFor(nounName);
    if (!noun) return;
    const current = steps[index];
    if (!current) return;
    // 四元組去重（不含本關自己）：同組已用滿時不改。
    if (!canUseTriple(noun.segment, noun.name, current.role, effectiveStepWork(current), index)) return;
    if (noun.name === noun.segment) {
      updateStep(index, { phase: noun.segment, clearPhaseName: true });
    } else {
      updateStep(index, { phase: noun.segment, phaseName: noun.name });
    }
  };

  /** 改某關的負責人員（組織角色／職稱下拉；四元組去重，專家同組最多 2 關）。 */
  const changeStepRole = (index: number, role: string) => {
    const current = steps[index];
    if (!current) return;
    if (!assigneeList.includes(role)) return;
    if (!canUseTriple(current.phase, effectiveStepNoun(current), role, effectiveStepWork(current), index)) return;
    if (role !== "專家") {
      updateStep(index, { role, clearExpertKind: true, clearExpertScope: true });
    } else {
      updateStep(index, { role });
    }
  };

  /** 某關可改成的負責人員選項（本關現值＋未用滿的組織角色／職稱）。 */
  const roleOptionsFor = (index: number): string[] => {
    const current = steps[index];
    if (!current) return [];
    return assigneeList.filter((role) => {
      if (role === current.role) return true;
      return canUseTriple(current.phase, effectiveStepNoun(current), role, effectiveStepWork(current), index);
    });
  };

  /** 某關可改成的關卡名稱選項（本關現值＋未用滿的維護區名詞）。 */
  const nounOptionsFor = (index: number): FlowPhaseNoun[] => {
    const current = steps[index];
    if (!current) return [];
    return vocabulary.phaseNames.filter((noun) => {
      if (noun.name === effectiveStepNoun(current)) return true;
      return canUseTriple(noun.segment, noun.name, current.role, effectiveStepWork(current), index);
    });
  };

  const addStep = () => {
    const noun = nounFor(effectiveAddNoun);
    if (!noun || !effectiveAddAssignee) return;
    if (!canUseTriple(noun.segment, noun.name, effectiveAddAssignee, "審核")) return;
    // 專家關自動補序號（專家1／專家2）：以現有關卡中同名詞專家關的筆數＋1。
    const expertSlot =
      effectiveAddAssignee === "專家"
        ? ((steps.filter(
            (step) =>
              step.role === "專家" && effectiveStepNoun(step) === noun.name,
          ).length + 1) as 1 | 2)
        : undefined;
    const newStep: DocumentApprovalTemplateStep = {
      phase: noun.segment,
      ...(noun.name !== noun.segment ? { phaseName: noun.name } : {}),
      role: effectiveAddAssignee,
      work: "審核" as const,
      ...(expertSlot ? { expertSlot } : {}),
      enabled: true,
    };
    // v1.89.71：新關插在公告關之前（公告只能是最後一關），不是 append 到尾端；
    // 沒有公告關時才加在尾端。
    const announceIndex = steps.findIndex((step) => effectiveStepWork(step) === "公告");
    const insertAt = announceIndex === -1 ? steps.length : announceIndex;
    const next = [...steps];
    next.splice(insertAt, 0, newStep);
    onChange(next);
    setAddNoun("");
    setAddAssignee("");
    // split：新增後直接選中新增的關卡，方便接著設定。
    setSplitSelected(insertAt);
  };

  /** 關卡名稱下拉（名詞按段別分組；現值不在維護區時額外補一項，避免空白）。 */
  const nounSelectOptions = (index: number) => {
    const current = effectiveStepNoun(steps[index]);
    const options = nounOptionsFor(index);
    const groups = (["專業審查", "行政審查"] as const).map((segment) => ({
      segment,
      nouns: options.filter((noun) => noun.segment === segment),
    }));
    const missing =
      current && !options.some((noun) => noun.name === current)
        ? [{ name: current, segment: steps[index].phase }]
        : [];
    return { groups, missing };
  };

  /** 新增關卡＋恢復預設列（兩版式共用；split 放在左列表下方，compact 放在底部）。 */
  const addBar = (
    <div className="capa-action-bar">
      <select
        className="text-input"
        value={effectiveAddNoun}
        onChange={(event) => {
          const value = event.target.value;
          setAddNoun(value);
          // 換名詞後原選負責人若已用滿，清空重選。
          if (addAssignee && !addableAssigneesFor(value).includes(addAssignee)) {
            setAddAssignee("");
          }
        }}
        aria-label={`新增關卡名稱（${label}）`}
      >
        <option value="">（新增關卡名稱…）</option>
        {(["專業審查", "行政審查"] as const).map((segment) => {
          const nouns = vocabulary.phaseNames.filter((noun) => noun.segment === segment);
          if (nouns.length === 0) return null;
          return (
            <optgroup key={segment} label={segment}>
              {nouns.map((noun) => (
                <option key={noun.name} value={noun.name}>
                  {noun.name}
                </option>
              ))}
            </optgroup>
          );
        })}
      </select>
      <select
        className="text-input"
        value={effectiveAddAssignee}
        onChange={(event) => setAddAssignee(event.target.value)}
        disabled={!effectiveAddNoun}
        aria-label={`新增關卡負責人員（${label}）`}
      >
        <option value="">（新增關卡負責人員…）</option>
        {addableAssignees.map((role) => (
          <option key={role} value={role}>
            {role}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="button button-outline button-sm"
        onClick={addStep}
        disabled={!effectiveAddNoun || !effectiveAddAssignee}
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

  /** 單關設定欄位（兩版式共用：關卡名稱、負責人員、專家角色／來源、開關、刪除）。 */
  const stepDetailFields = (index: number) => {
    const step = steps[index];
    if (!step) return null;
    const { groups, missing } = nounSelectOptions(index);
    const roleOptions = roleOptionsFor(index);
    return (
      <>
        {/* v1.89.68：關卡名稱改為維護區名詞下拉（名詞決定段別）。 */}
        <label className="form-field">
          關卡名稱（流程名詞）
          <select
            className="text-input"
            value={effectiveStepNoun(step)}
            onChange={(event) => changeStepNoun(index, event.target.value)}
            aria-label={`第 ${index + 1} 關名稱`}
          >
            {groups.map(
              ({ segment, nouns }) =>
                nouns.length > 0 && (
                  <optgroup key={segment} label={segment}>
                    {nouns.map((noun) => (
                      <option key={noun.name} value={noun.name}>
                        {noun.name}
                      </option>
                    ))}
                  </optgroup>
                ),
            )}
            {missing.map((noun) => (
              <option key={noun.name} value={noun.name}>
                {noun.name}
              </option>
            ))}
          </select>
        </label>
        {/* v1.89.63：自訂顯示名稱（選填，留空＝顯示「第 N 關 · 名詞 · 負責人」）。 */}
        <label className="form-field">
          自訂顯示名稱（選填）
          <input
            className="text-input"
            value={step.name ?? ""}
            placeholder={formatTemplateStepName({ ...step, name: undefined }, index)}
            onChange={(event) => {
              const value = event.target.value.trim();
              if (value) updateStep(index, { name: value });
              else updateStep(index, { clearName: true });
            }}
            aria-label={`第 ${index + 1} 關自訂顯示名稱`}
          />
        </label>
        {/* v1.89.70：負責人員直接讀組織人員管理的角色／職稱清單（專家除外）。 */}
        <label className="form-field">
          負責人員（組織角色／職稱）
          <select
            className="text-input"
            value={step.role}
            onChange={(event) => changeStepRole(index, event.target.value)}
            aria-label={`第 ${index + 1} 關負責人員`}
          >
            {roleOptions.map((role) => (
              <option key={role} value={role}>
                {role}
              </option>
            ))}
            {!roleOptions.includes(step.role) && (
              <option key={step.role} value={step.role}>
                {step.role}
              </option>
            )}
          </select>
        </label>
        {/* v1.89.70：工作——每關只能選一種（派工／審核／公告），公告只能是最後一關。 */}
        <label className="form-field">
          工作
          <select
            className="text-input"
            value={effectiveStepWork(step)}
            onChange={(event) => {
              // v1.89.71：編輯中不擋人——草稿可暫時不合規（例如公告暫時不在
              // 最後一關），只有按「儲存流程」時才跑完整檢核並顯示錯誤。
              updateStep(index, { work: event.target.value as StepWork });
            }}
            aria-label={`第 ${index + 1} 關工作`}
          >
            {STEP_WORKS.map((work) => (
              <option key={work} value={work}>
                {work}
                {work === "公告" && index !== steps.length - 1 ? "（須為最後一關，儲存時檢核）" : ""}
              </option>
            ))}
          </select>
          <span className="settings-note">
            派工：負責人指派下一關審核人；審核：負責人審核；公告：最後一關，召集人按公告按鈕。
          </span>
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
              <span className="settings-note">專家角色可從系統支援的類別中選擇。</span>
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
          開啟此關
        </label>
        <div className="capa-action-bar">
          <button
            type="button"
            className="button button-outline button-sm"
            onClick={() => removeStep(index)}
            disabled={steps.length <= 1}
            title={steps.length <= 1 ? "至少須保留 1 關" : "刪除此關"}
          >
            刪除此關
          </button>
        </div>
      </>
    );
  };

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
                key={`${step.phase}-${effectiveStepNoun(step)}-${step.role}-${index}`}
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
              {stepDetailFields(splitIndex)}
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
          <div key={`${step.phase}-${effectiveStepNoun(step)}-${step.role}-${index}`} className="capa-approval-row">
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
                <div className="approval-step-detail">{stepDetailFields(index)}</div>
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
                disabled={steps.length <= 1}
                title={steps.length <= 1 ? "至少須保留 1 關" : "刪除此關"}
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
