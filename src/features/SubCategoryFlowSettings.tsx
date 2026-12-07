/**
 * 送審設定（v1.89.34 子類審核流程＋審核表欄位勾選設定；示意圖 settingsFlowGrid／flowEditor）：
 * 主要入口（2026-12-07）：新規六類方塊（REVIEW_SUBMISSION_TARGETS），每類只設定
 * 由哪個工作小組負責，派工由組長派工；儲存只寫該類 settings.responsibleGroups[模板 key]，
 * 新案才套用，已送審案件照原流程與原欄位走完。
 * 既有的子類流程模板／審核表勾選設定資料與元件不刪除（舊案快照仍引用），
 * 移入下方「舊子類流程與審核表設定（舊案相容）」區，照舊以 DOCUMENT_FLOW_TARGETS／
 * INDICATOR_FLOW_TARGETS 方塊編輯流程（開關／排序現行五關）、每關預設承接人、
 * 審核表欄位與負責組別。
 * 「作業標準」空殼方塊保留原樣（去留未定案；見 documents.ts DOCUMENT_FLOW_TARGETS 註解，
 * 目前沒有文件會套用）。
 *
 * 六類模板 key（以 templateKeyFor(類別, 子類) 完整比對，不可用簡名比對）：
 *   護理指標＝「護理指標」（類別 key）；專科照護標準＝「照護標準／專科」；
 *   作業指導書＝「作業指導書」（類別 key）；衛教教材＝「衛教教材」（類別 key）；
 *   照護標準(管路)＝「照護標準／管路」；護理技術＝「護理技術」（類別 key）。
 * 注意「護理技術」類別 key 與照護標準下子類「技術」名稱碰撞：
 * templateKeyFor("護理技術", "") ＝「護理技術」，templateKeyFor("照護標準", "技術")
 * ＝「照護標準／技術」，兩者 key 不同，不可只以「技術」簡名比對。
 *
 * - 流程：現行五關的開關＋排序（T1 B 模型），寫入既有 templates 紀錄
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
 * v1.89.39-review-flow-v2-ui（2026-12-06，新流程 UI 層，未推版）：
 * 每子類編輯器加「負責品管組／工作小組」下拉（品管組→工作小組連動，
 * 皆可留空＝未設），方塊摘要顯示負責組別（未設顯示「依文件自動帶入」），
 * 儲存寫入 settings.responsibleGroups[templateKey]（模型已擴充
 * DocumentApprovalSettings，saveApprovalSettings 會持久化）。
 */
import { useEffect, useState } from "react";
import {
  cloneTemplateSteps,
  confirmItemsForCategory,
  DEFAULT_APPROVAL_TEMPLATE_STEPS,
  defaultReviewFormFields,
  DOCUMENT_FLOW_TARGETS,
  INDICATOR_FLOW_TARGETS,
  normalizeResponsibleGroups,
  normalizeReviewFormFields,
  resolveApprovalTemplateSteps,
  resolveResponsibleGroup,
  resolveReviewFormFields,
  saveApprovalSettings,
  templateKeyFor,
  validateSubCategoryFlowSteps,
  visibleConfirmItems,
  type DocumentApprovalSettings,
  type DocumentApprovalTemplateStep,
  type ReviewFormFieldSettings,
  type SubCategoryFlowTarget,
  type SubCategoryResponsibleGroup,
} from "../lib/documents";
import {
  autoReviewGroupForDoc,
  findDeputyDirectors,
  findSupervisors,
  ORG_ROLE_CONVENER,
  ORG_ROLE_LEADER,
  ORG_ROLE_OFFICER,
  topLevelGroups,
  workGroupsOf,
  type OrgGroupInput,
  type OrgUnitInput,
  type OrgUserInput,
} from "../lib/orgStructure";
import { loadRefCollection } from "../lib/refLoad";
import { toErrorMessage } from "../lib/errors";
import "./SubCategoryFlowSettings.css";

/**
 * 送審設定新規六類方塊（2026-12-07 定案：送審設定只要設定以下六類由哪個工作小組負責）。
 * 寫入位置：settings.responsibleGroups[模板 key]（DocumentApprovalSettings，經
 * saveApprovalSettings 持久化至 systemParams/documentApprovalSettings）。
 * 模板 key 格式：templateKeyFor(類別, 子類)——有子類為「類別／子類」，無子類為類別 key。
 * 六類 key：護理指標、照護標準／專科、作業指導書、衛教教材、照護標準／管路、護理技術。
 * 注意「護理技術」類別 key 與照護標準下子類「技術」名稱碰撞：本表一律以
 * (category, subCategory) 完整比對取 key，不可用 label 或子類簡名比對。
 * 本常數定義於此檔（不動 src/lib/documents.ts）：舊 DOCUMENT_FLOW_TARGETS／
 * INDICATOR_FLOW_TARGETS 仍在該檔，供下方舊案相容區沿用。
 */
export const REVIEW_SUBMISSION_TARGETS: SubCategoryFlowTarget[] = [
  { label: "護理指標", category: "護理指標", subCategory: "" },
  { label: "專科照護標準", category: "照護標準", subCategory: "專科" },
  { label: "作業指導書", category: "作業指導書", subCategory: "" },
  { label: "衛教教材", category: "衛教教材", subCategory: "" },
  { label: "照護標準(管路)", category: "照護標準", subCategory: "管路" },
  { label: "護理技術", category: "護理技術", subCategory: "" },
];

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
  /**
   * 組織架構群組（選填，供負責品管組／工作小組下拉用；未傳時本元件自行
   * 讀取 groups 集合，讀不到時下拉停用、不擋其他設定）。
   */
  groups?: OrgGroupInput[];
  /**
   * 隱藏新規六類方塊（v1.89.46 送審設定獨立頁的指標區用：六類方塊已在
   * 文件區出現過，指標區只留下方舊子類流程與審核表設定；預設顯示）。
   */
  hideSubmissionTargets?: boolean;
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

/* ================= 負責品管組／工作小組（v2 新流程，2026-12-06） ================= */

/** 子類負責組別設定值（存 settings.responsibleGroups[templateKey]，型別見 documents.ts）。 */
export type ResponsibleGroupSetting = SubCategoryResponsibleGroup;

export type ResponsibleGroupSource =
  | "子類設定"
  | "類別／預設設定"
  | "文件綁定"
  | "自動帶入"
  | "未設定";

export interface ResponsibleGroupResolution extends ResponsibleGroupSetting {
  source: ResponsibleGroupSource;
}

/** 讀取 settings.responsibleGroups（正規化：只認 reviewGroupId 非空的項目）。 */
export function responsibleGroupsOf(
  settings: DocumentApprovalSettings | null,
): Record<string, ResponsibleGroupSetting> {
  return normalizeResponsibleGroups(settings?.responsibleGroups ?? {});
}

/** 子類負責組別設定解析（子類→類別→「預設」，不含文件綁定／自動帶入）；皆無回 null。 */
export function resolveSubCategoryResponsibleGroup(
  settings: DocumentApprovalSettings | null,
  category: string,
  subCategory: string,
): ResponsibleGroupSetting | null {
  const resolved = resolveResponsibleGroup(
    settings,
    templateKeyFor(category, subCategory),
    { reviewGroupId: "", reviewWorkGroupId: "" },
  );
  if (resolved.source === "未設定") return null;
  return { reviewGroupId: resolved.reviewGroupId, reviewWorkGroupId: resolved.reviewWorkGroupId };
}

/** 工作小組與品管組一致性：工作小組的 parentGroupId 須等於品管組；
 * 品管組未填時由工作小組反推父組；群組資料未載入（查無該小組）時不擅自清空，沿用原值。 */
function consistentResponsibleGroup(
  groups: OrgGroupInput[],
  setting: ResponsibleGroupSetting,
): ResponsibleGroupSetting {
  const { reviewGroupId, reviewWorkGroupId } = setting;
  if (!reviewWorkGroupId) return setting;
  const workGroup = groups.find((g) => g.id === reviewWorkGroupId);
  if (!workGroup) return setting;
  const parentId = workGroup.parentGroupId ?? "";
  if (!reviewGroupId) return { reviewGroupId: parentId, reviewWorkGroupId };
  if (!parentId || parentId === reviewGroupId) return setting;
  return { reviewGroupId, reviewWorkGroupId: "" };
}

/**
 * 提出端負責組別解析（Q4：無子類走文件本身的負責組別），完整優先順序：
 * 子類設定 ＞ 類別／預設設定（documents.resolveResponsibleGroup）＞ 文件本身綁定
 * ＞ 自動帶入（autoReviewGroupForDoc：類別同名品管組→擬定單位所屬品管組）＞ 未設定。
 * 模型函式本身不做自動帶入：文件未綁定時先把自動帶入結果代入 docGroup 再呼叫，
 * 來源為自動帶入時顯示「自動帶入」而非「文件綁定」。
 * 工作小組與品管組不一致時，工作小組視為無效、只留品管組。
 */
export function resolveResponsibleGroupForDoc(args: {
  settings: DocumentApprovalSettings | null;
  category: string;
  subCategory: string;
  docGroup: ResponsibleGroupSetting;
  ownerUnit: string;
  groups: OrgGroupInput[];
  units: OrgUnitInput[];
}): ResponsibleGroupResolution {
  const { settings, category, subCategory, docGroup, ownerUnit, groups, units } = args;
  const templateKey = templateKeyFor(category, subCategory);
  const auto = autoReviewGroupForDoc(category, ownerUnit, groups, units);
  const docBound = docGroup.reviewGroupId.trim() || docGroup.reviewWorkGroupId.trim();
  const effectiveDocGroup = docBound
    ? {
        reviewGroupId: docGroup.reviewGroupId.trim(),
        reviewWorkGroupId: docGroup.reviewWorkGroupId.trim(),
      }
    : { reviewGroupId: auto.reviewGroupId, reviewWorkGroupId: auto.reviewWorkGroupId };
  const resolved = resolveResponsibleGroup(settings, templateKey, effectiveDocGroup);
  const source: ResponsibleGroupSource =
    resolved.source === "文件綁定" && !docBound && !!auto.reviewGroupId
      ? "自動帶入"
      : resolved.source;
  return {
    ...consistentResponsibleGroup(groups, {
      reviewGroupId: resolved.reviewGroupId,
      reviewWorkGroupId: resolved.reviewWorkGroupId,
    }),
    source,
  };
}

/** 方塊摘要用負責組別文字（未設顯示「依文件自動帶入」）。 */
export function responsibleGroupSummary(
  setting: ResponsibleGroupSetting | null,
  groups: OrgGroupInput[],
): string {
  if (!setting) return "依文件自動帶入";
  const name = (id: string) => groups.find((g) => g.id === id)?.name ?? "";
  const parts: string[] = [];
  if (setting.reviewGroupId) parts.push(name(setting.reviewGroupId) || "已設定");
  if (setting.reviewWorkGroupId) parts.push(name(setting.reviewWorkGroupId) || "已設定");
  return parts.length > 0 ? `負責：${parts.join("／")}` : "依文件自動帶入";
}

export default function SubCategoryFlowSettings({
  scope,
  settings,
  actor,
  onSaved,
  onError,
  users = [],
  groups,
  hideSubmissionTargets = false,
}: SubCategoryFlowSettingsProps) {
  const legacyTargets = scope === "文件" ? DOCUMENT_FLOW_TARGETS : INDICATOR_FLOW_TARGETS;
  const [selectedTarget, setSelectedTarget] = useState<SubCategoryFlowTarget | null>(null);
  const [selectedKey, setSelectedKey] = useState("");
  // 新規六類方塊編輯器：只設定負責工作小組（與舊子類編輯器互斥開啟）。
  const [groupTarget, setGroupTarget] = useState<SubCategoryFlowTarget | null>(null);
  const [groupKey, setGroupKey] = useState("");
  const [draftSteps, setDraftSteps] = useState<DocumentApprovalTemplateStep[]>([]);
  const [draftFields, setDraftFields] = useState<ReviewFormFieldSettings>(() =>
    defaultReviewFormFields(),
  );
  // 負責品管組／工作小組草稿（v2）：只存該子類 key 的設定值，皆空＝未設。
  const [draftGroupId, setDraftGroupId] = useState("");
  const [draftWorkGroupId, setDraftWorkGroupId] = useState("");
  const [saving, setSaving] = useState(false);
  const [localError, setLocalError] = useState("");
  // 組織架構未由呼叫端傳入時自行讀取（指標頁設定入口未傳 groups 時用）。
  const [internalGroups, setInternalGroups] = useState<OrgGroupInput[] | null>(null);
  useEffect(() => {
    if (groups !== undefined) return;
    let alive = true;
    void (async () => {
      try {
        const snap = await loadRefCollection("groups");
        if (!alive) return;
        setInternalGroups(
          snap.docs.map((d) => {
            const data = d.data() as Record<string, unknown>;
            return {
              id: d.id,
              name: typeof data.name === "string" ? data.name : d.id,
              parentGroupId: typeof data.parentGroupId === "string" ? data.parentGroupId : "",
              reportChain: Array.isArray(data.reportChain) ? data.reportChain.map(String) : [],
            };
          }),
        );
      } catch {
        if (alive) setInternalGroups([]);
      }
    })();
    return () => {
      alive = false;
    };
  }, [groups]);
  const effectiveGroups = groups ?? internalGroups ?? [];

  const openEditor = (target: SubCategoryFlowTarget) => {
    setSelectedTarget(target);
    setGroupTarget(null);
    setGroupKey("");
    setSelectedKey(templateKeyFor(target.category, target.subCategory));
    setDraftSteps(
      resolveApprovalTemplateSteps(settings?.templates ?? {}, target.category, target.subCategory),
    );
    setDraftFields(
      resolveReviewFormFields(settings?.reviewFormFields ?? {}, target.category, target.subCategory),
    );
    const stored = responsibleGroupsOf(settings)[templateKeyFor(target.category, target.subCategory)];
    setDraftGroupId(stored?.reviewGroupId ?? "");
    setDraftWorkGroupId(stored?.reviewWorkGroupId ?? "");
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
      const storedGroups = responsibleGroupsOf(settings);
      const nextResponsibleGroups = { ...storedGroups };
      if (draftGroupId.trim() || draftWorkGroupId.trim()) {
        nextResponsibleGroups[selectedKey] = {
          reviewGroupId: draftGroupId.trim(),
          reviewWorkGroupId: draftWorkGroupId.trim(),
        };
      } else {
        delete nextResponsibleGroups[selectedKey];
      }
      const next = {
        ...settings,
        templates: { ...settings.templates, [selectedKey]: cloneTemplateSteps(draftSteps) },
        reviewFormFields: {
          ...settings.reviewFormFields,
          [selectedKey]: normalizeReviewFormFields(draftFields),
        },
        responsibleGroups: nextResponsibleGroups,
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

  /** 新規六類方塊編輯器：開啟時只載入該類的負責組別草稿（與舊子類編輯器互斥）。 */
  const openGroupEditor = (target: SubCategoryFlowTarget) => {
    setGroupTarget(target);
    setGroupKey(templateKeyFor(target.category, target.subCategory));
    setSelectedTarget(null);
    setSelectedKey("");
    const stored = responsibleGroupsOf(settings)[templateKeyFor(target.category, target.subCategory)];
    setDraftGroupId(stored?.reviewGroupId ?? "");
    setDraftWorkGroupId(stored?.reviewWorkGroupId ?? "");
    setLocalError("");
  };

  /**
   * 新規六類方塊儲存：只寫入該類的負責組別（settings.responsibleGroups[key]），
   * 不動 templates／reviewFormFields；皆空＝刪除該類設定（退回依文件自動帶入）。
   */
  const saveGroupSetting = async () => {
    if (!settings || !groupTarget) {
      setLocalError("審核設定尚未載入，請稍候再試。");
      return;
    }
    setSaving(true);
    setLocalError("");
    try {
      const nextResponsibleGroups = { ...responsibleGroupsOf(settings) };
      if (draftGroupId.trim() || draftWorkGroupId.trim()) {
        nextResponsibleGroups[groupKey] = {
          reviewGroupId: draftGroupId.trim(),
          reviewWorkGroupId: draftWorkGroupId.trim(),
        };
      } else {
        delete nextResponsibleGroups[groupKey];
      }
      const next = { ...settings, responsibleGroups: nextResponsibleGroups };
      await saveApprovalSettings(next, actor);
      onSaved(next);
      setGroupTarget(null);
      setGroupKey("");
    } catch (cause) {
      const message = toErrorMessage(cause, "設定儲存失敗，請確認系統管理權限與資料庫連線。");
      setLocalError(message);
      onError(message);
    } finally {
      setSaving(false);
    }
  };

  const enabledSteps = draftSteps.filter((step) => step.enabled);

  /** 負責品管組／工作小組下拉（新規六類編輯器與舊子類編輯器共用同一組草稿 state）。 */
  const renderResponsibleGroupFields = () => {
    if (effectiveGroups.length === 0) {
      return (
        <p className="settings-note">組織架構尚未載入，負責組別下拉無法使用；請確認組織架構資料後再設定。</p>
      );
    }
    return (
      <>
        <label className="form-field">
          負責品管組（未設＝依文件自動帶入）
          <select
            className="text-input"
            value={draftGroupId}
            onChange={(event) => {
              setDraftGroupId(event.target.value);
              setDraftWorkGroupId("");
            }}
            aria-label="負責品管組"
          >
            <option value="">（未設定）</option>
            {topLevelGroups(effectiveGroups).map((group) => (
              <option key={group.id} value={group.id}>
                {group.name}
              </option>
            ))}
          </select>
        </label>
        <label className="form-field">
          負責工作小組（未設＝不指定小組；先選品管組）
          <select
            className="text-input"
            value={draftWorkGroupId}
            onChange={(event) => setDraftWorkGroupId(event.target.value)}
            disabled={!draftGroupId}
            aria-label="負責工作小組"
          >
            <option value="">（未設定）</option>
            {workGroupsOf(effectiveGroups, draftGroupId).map((group) => (
              <option key={group.id} value={group.id}>
                {group.name}
              </option>
            ))}
          </select>
        </label>
      </>
    );
  };

  return (
    <div>
      {/* v1.89.46：hideSubmissionTargets 時六類方塊（含說明與編輯器）整段
          不渲染，指標區只留下方舊子類流程與審核表設定。 */}
      {!hideSubmissionTargets && (
        <>
      <p className="settings-note">
        送審設定：上方六類方塊只設定每類由哪個工作小組負責（派工由組長派工）；點方塊開編輯器，只儲存該類的負責組別，新案才套用，已送審案件照原流程與原欄位走完。既有的子類流程模板與審核表勾選設定保留在下方舊案相容區，不刪除。
      </p>
      <div className="subcat-flow-grid">
        {REVIEW_SUBMISSION_TARGETS.map((target) => {
          const key = templateKeyFor(target.category, target.subCategory);
          const groupSetting = resolveSubCategoryResponsibleGroup(
            settings,
            target.category,
            target.subCategory,
          );
          return (
            <article
              key={key}
              className={`subcat-flow-card${groupKey === key ? " is-selected" : ""}`}
            >
              <div className="subcat-flow-head">
                <b>{target.label}</b>
                <span className="subcat-flow-kind">送審設定</span>
              </div>
              <div className="subcat-flow-meta">模板 key：{key}</div>
              <div className="subcat-flow-meta">
                {responsibleGroupSummary(groupSetting, effectiveGroups)}
              </div>
              <div className="capa-action-bar">
                <button
                  type="button"
                  className="button button-outline button-sm"
                  onClick={() => openGroupEditor(target)}
                >
                  設定負責小組
                </button>
              </div>
            </article>
          );
        })}
      </div>

      {groupTarget && (
        <div className="subcat-flow-editor">
          <h4>
            設定負責工作小組：{groupTarget.label}（模板 key：{groupKey}）
          </h4>
          <p className="settings-note">
            只設定由哪個工作小組負責此類送審案；派工由組長派工。未設時依文件本身的負責組別帶入（無子類走文件本身的負責組別）。儲存後只寫入此類的負責組別設定，新案才套用，已送審案件不受影響。
          </p>
          {localError && (
            <p className="settings-note" role="alert">
              {localError}
            </p>
          )}
          <h4>負責品管組／工作小組（{groupTarget.label}）</h4>
          {renderResponsibleGroupFields()}
          <div className="capa-action-bar">
            <button
              type="button"
              className="button button-outline"
              onClick={() => {
                setGroupTarget(null);
                setGroupKey("");
                setLocalError("");
              }}
            >
              取消
            </button>
            <button
              type="button"
              className="button button-primary"
              onClick={() => void saveGroupSetting()}
              disabled={saving || !settings}
            >
              {saving ? "儲存中…" : "儲存負責小組設定"}
            </button>
          </div>
        </div>
      )}
        </>
      )}

      <h3>舊子類流程與審核表設定（舊案相容）</h3>
      <p className="settings-note">
        既有的子類流程模板與審核表勾選設定保留在此：已送審案件建立時已快照此處的流程與欄位，改設定只影響新案。以下方塊只在需要調整舊模板時使用；日常送審設定請用上方六類方塊。
        {scope === "文件" ? "「作業標準」方塊保留原樣（去留未定案；目前沒有文件會套用）。" : ""}
      </p>
      <div className="subcat-flow-grid">
        {legacyTargets.map((target) => {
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
          const groupSetting = resolveSubCategoryResponsibleGroup(
            settings,
            target.category,
            target.subCategory,
          );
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
              <div className="subcat-flow-meta">
                {responsibleGroupSummary(groupSetting, effectiveGroups)}
              </div>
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
            可改關卡開關與順序，並為每關設一位預設承接人（審查員除外，由組長指派；未填時建案由該案負責組／小組推導）；關卡名稱固定為現行五關，不新增（自訂關卡須另案改狀態機）。儲存後，該子類方塊與新案審查表會立即套用新流程與欄位。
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
              恢復預設五關
            </button>
          </div>

          <h4>審核表欄位（{selectedTarget.label}）</h4>
          <h4>負責品管組／工作小組（{selectedTarget.label}）</h4>
          <p className="settings-note">
            此子類審查表案的負責品管組與工作小組；未設時依文件本身的負責組別帶入（無子類走文件本身的負責組別）。提出時可再改選本次建案值，不回寫此處設定。
          </p>
          {renderResponsibleGroupFields()}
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
