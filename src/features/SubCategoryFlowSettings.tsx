/**
 * 送審設定（v1.89.34 子類審核流程＋審核表欄位勾選設定；示意圖 settingsFlowGrid／flowEditor）：
 * 主要入口（2026-12-07）：新規六類方塊（REVIEW_SUBMISSION_TARGETS），每類只設定
 * 由哪個工作小組負責，派工由組長派工；儲存只寫該類 settings.responsibleGroups[模板 key]，
 * 新案才套用，已送審案件照原流程與原欄位走完。
 * v1.89.47（Q4 B）：舊子類流程與審核表設定（舊案相容）區已移除——舊案 v1／v2
 * 進行中案件仍以案內快照走完舊流程（案件本身的流程資料保留，不受設定 UI
 * 移除影響）；新案流程一律走 v3 預設八關，不再提供子類流程模板／欄位勾選編輯。
 * v1.89.47（Q3 A）：「作業標準」空殼方塊已刪除（文件子類方塊現為 5 類）。
 *
 * 六類模板 key（以 templateKeyFor(類別, 子類) 完整比對，不可用簡名比對）：
 *   護理指標＝「護理指標」（類別 key）；專科照護標準＝「照護標準／專科」；
 *   作業指導書＝「作業指導書」（類別 key）；衛教教材＝「衛教教材」（類別 key）；
 *   照護標準(管路)＝「照護標準／管路」；護理技術＝「護理技術」（類別 key）。
 * 注意「護理技術」類別 key 與照護標準下子類「技術」名稱碰撞：
 * templateKeyFor("護理技術", "") ＝「護理技術」，templateKeyFor("照護標準", "技術")
 * ＝「照護標準／技術」，兩者 key 不同，不可只以「技術」簡名比對。
 *
 * - 本元件不呈現審查表逐關 UI（另一路負責），只做設定與快照所需的解析。
 */
import { useEffect, useMemo, useState } from "react";
import {
  V4_ABOLISH_TEMPLATE_STEPS,
  V4_REVISION_TEMPLATE_STEPS,
  cloneFlowVocabulary,
  cloneTemplateSteps,
  defaultFlowVocabulary,
  formatTemplateStepName,
  mergeFlowVocabularies,
  normalizeCategoryFlows,
  normalizeResponsibleGroups,
  normalizeReviewFlowTemplates,
  resolveResponsibleGroup,
  templateKeyFor,
  updateApprovalSettings,
  validateReviewFlowTemplateSteps,
  type CategoryFlowSetting,
  type DocumentApprovalSettings,
  type DocumentApprovalTemplateStep,
  type FlowTemplateVocabulary,
  type ReviewFlowTemplate,
  type SubCategoryFlowTarget,
  type SubCategoryResponsibleGroup,
} from "../lib/documents";
import {
  autoReviewGroupForDoc,
  topLevelGroups,
  workGroupsOf,
  type OrgGroupInput,
  type OrgUnitInput,
} from "../lib/orgStructure";
import { loadRefCollection } from "../lib/refLoad";
import { toErrorMessage } from "../lib/errors";
import { useOrgMeta } from "../lib/useOrgMeta";
import { ApprovalStepsEditor } from "./ApprovalStepsEditor";
import { FlowVocabularyEditor } from "./FlowVocabularyEditor";
import "./SubCategoryFlowSettings.css";

/**
 * 送審設定新規六類方塊（2026-12-07 定案：送審設定只要設定以下六類由哪個工作小組負責）。
 * 寫入位置：settings.responsibleGroups[模板 key]（DocumentApprovalSettings，經
 * saveApprovalSettings 持久化至 systemParams/documentApprovalSettings）。
 * 模板 key 格式：templateKeyFor(類別, 子類)——有子類為「類別／子類」，無子類為類別 key。
 * 六類 key：護理指標、照護標準／專科、作業指導書、衛教教材、照護標準／管路、護理技術。
 * 注意「護理技術」類別 key 與照護標準下子類「技術」名稱碰撞：本表一律以
 * (category, subCategory) 完整比對取 key，不可用 label 或子類簡名比對。
 */
export const REVIEW_SUBMISSION_TARGETS: SubCategoryFlowTarget[] = [
  { label: "護理指標", category: "護理指標", subCategory: "" },
  { label: "專科照護標準", category: "照護標準", subCategory: "專科" },
  { label: "作業指導書", category: "作業指導書", subCategory: "" },
  { label: "衛教教材", category: "衛教教材", subCategory: "" },
  { label: "照護標準(管路)", category: "照護標準", subCategory: "管路" },
  { label: "護理技術", category: "護理技術", subCategory: "" },
];

interface SubCategoryFlowSettingsProps {
  settings: DocumentApprovalSettings | null;
  actor: { id: string; name: string };
  onSaved: (next: DocumentApprovalSettings) => void;
  onError: (message: string) => void;
  /**
   * 組織架構群組（選填，供負責品管組／工作小組下拉用；未傳時本元件自行
   * 讀取 groups 集合，讀不到時下拉停用、不擋其他設定）。
   */
  groups?: OrgGroupInput[];
  /**
   * 送審設定目標清單（v1.89.50：文件管理設定頁傳入管理員編輯後的
   * 文件類別；未傳時用 REVIEW_SUBMISSION_TARGETS 六類初始值）。
   */
  targets?: SubCategoryFlowTarget[];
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
  settings,
  actor,
  onSaved,
  onError,
  groups,
  targets = REVIEW_SUBMISSION_TARGETS,
}: SubCategoryFlowSettingsProps) {
  // 新規六類方塊編輯器：只設定負責工作小組。
  const [groupTarget, setGroupTarget] = useState<SubCategoryFlowTarget | null>(null);
  const [groupKey, setGroupKey] = useState("");
  // 負責品管組／工作小組草稿：只存該類 key 的設定值，皆空＝未設。
  const [draftGroupId, setDraftGroupId] = useState("");
  const [draftWorkGroupId, setDraftWorkGroupId] = useState("");
  const [saving, setSaving] = useState(false);
  const [localError, setLocalError] = useState("");
  // v1.89.63：各類審核流程（帶入模板後個別設定）。
  // v1.89.66：每類兩個獨立流程——制定／修訂流程與廢止流程。
  // flowTarget＝正在編輯流程的類別；flowKey＝該類模板 key；
  // createReviseDraft／abolishDraft＝兩流程草稿；
  // createRevisePickerId／abolishPickerId＝各流程帶入時選的模板 id
  //（空字串＝尚未挑模板，編輯器顯示模板挑選器；
  // "__existing__"＝該流程已設定，編輯器直接顯示現有流程）。
  const [flowTarget, setFlowTarget] = useState<SubCategoryFlowTarget | null>(null);
  const [flowKey, setFlowKey] = useState("");
  const [createReviseDraft, setCreateReviseDraft] = useState<DocumentApprovalTemplateStep[]>([]);
  const [abolishDraft, setAbolishDraft] = useState<DocumentApprovalTemplateStep[]>([]);
  const [createRevisePickerId, setCreateRevisePickerId] = useState("");
  const [abolishPickerId, setAbolishPickerId] = useState("");
  // v1.89.68：該類流程維護區草稿（流程名詞＋負責人，兩流程共用同一套；
  // 帶入模板時聯集複製，儲存時跟該類流程同一筆設定一起寫回）。
  const [flowVocabulary, setFlowVocabulary] = useState<FlowTemplateVocabulary>(() =>
    defaultFlowVocabulary(),
  );
  // v1.89.68：負責人預設建議——專家＋組織與人員管理的角色／職稱。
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
  const flowTemplates = normalizeReviewFlowTemplates(settings?.reviewFlowTemplates);
  const categoryFlows: Record<string, CategoryFlowSetting> = normalizeCategoryFlows(
    settings?.categoryFlows,
  );
  // 組織架構未由呼叫端傳入時自行讀取。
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

  /** 新規六類方塊編輯器：開啟時只載入該類的負責組別草稿。 */
  const openGroupEditor = (target: SubCategoryFlowTarget) => {
    closeFlowEditor();
    setGroupTarget(target);
    setGroupKey(templateKeyFor(target.category, target.subCategory));
    const stored = responsibleGroupsOf(settings)[templateKeyFor(target.category, target.subCategory)];
    setDraftGroupId(stored?.reviewGroupId ?? "");
    setDraftWorkGroupId(stored?.reviewWorkGroupId ?? "");
    setLocalError("");
  };

  /**
   * 新規六類方塊儲存：只寫入該類的負責組別（settings.responsibleGroups[key]），
   * 不動 templates／reviewFormFields；皆空＝刪除該類設定（退回依文件自動帶入）。
   * v1.89.56：走 updateApprovalSettings 欄位級合併寫入（先讀最新值再合併），
   * 不以頁面舊快照覆寫他人欄位。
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
      const next = await updateApprovalSettings(
        { responsibleGroups: nextResponsibleGroups },
        actor,
      );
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

  /**
   * v1.89.63：各類審核流程——帶入模板（深拷貝，Q6 A：模板改了不影響已帶入的）
   * 後個別設定（加關卡、刪關卡、改順序、改名稱、改負責人員）。
   * v1.89.66：每類兩個獨立流程（制定／修訂流程、廢止流程），各自帶入
   * 模板、各自增減／改順序／改名稱／改負責人員，互不影響；六類各自存，
   * 改 A 類不影響 B 類。
   * - openFlowSettings：開啟該類的審核流程設定（兩流程各一區；已設定者
   *   載入現有流程，未設定者顯示模板挑選器）。
   * - applyFlowTemplate：從挑選的模板複製一份關卡到該流程草稿，再於
   *   編輯器調整後儲存（只影響該流程，不動另一流程）。
   * - saveFlowSetting：只寫入該類的兩個流程
   *   （settings.categoryFlows[key] = { createReviseSteps, abolishSteps }），
   *   不動 templates／responsibleGroups；兩流程皆空＝刪除該類設定
   *   （退回未帶入，建案時改走流程模板）。Q7 B：舊 templates 不遷移、
   *   不讀取，未帶入前該類流程為空。
   * - clearFlowDraft：清除該流程草稿（改回未帶入），須按儲存才寫入；
   *   只影響該流程，不動另一流程。
   */
  const openFlowSettings = (target: SubCategoryFlowTarget) => {
    const key = templateKeyFor(target.category, target.subCategory);
    setGroupTarget(null);
    setGroupKey("");
    setFlowTarget(target);
    setFlowKey(key);
    const stored = categoryFlows[key];
    const createReviseSteps = cloneTemplateSteps(stored?.createReviseSteps ?? []);
    const abolishSteps = cloneTemplateSteps(stored?.abolishSteps ?? []);
    setCreateReviseDraft(createReviseSteps);
    setAbolishDraft(abolishSteps);
    // v1.89.68：載入該類已存維護區；未帶入過時以兩流程關卡補預設值。
    setFlowVocabulary(
      stored
        ? cloneFlowVocabulary(stored.vocabulary)
        : defaultFlowVocabulary([...createReviseSteps, ...abolishSteps]),
    );
    setCreateRevisePickerId(
      stored && stored.createReviseSteps.length > 0 ? "__existing__" : "",
    );
    setAbolishPickerId(stored && stored.abolishSteps.length > 0 ? "__existing__" : "");
    setLocalError("");
  };

  const closeFlowEditor = () => {
    setFlowTarget(null);
    setFlowKey("");
    setCreateReviseDraft([]);
    setAbolishDraft([]);
    setCreateRevisePickerId("");
    setAbolishPickerId("");
    setFlowVocabulary(defaultFlowVocabulary());
    setLocalError("");
  };

  const applyFlowTemplate = (
    templateId: string,
    which: "createRevise" | "abolish",
  ) => {
    const template: ReviewFlowTemplate | undefined = flowTemplates.find(
      (item) => item.id === templateId,
    );
    if (!template) return;
    if (which === "createRevise") {
      setCreateRevisePickerId(templateId);
      setCreateReviseDraft(cloneTemplateSteps(template.steps));
    } else {
      setAbolishPickerId(templateId);
      setAbolishDraft(cloneTemplateSteps(template.steps));
    }
    // v1.89.68：帶入時把模板的維護區聯集複製進來（複製語義，模板改了
    // 不影響已帶入的；自訂名稱與負責人一併帶入）。
    setFlowVocabulary((prev) =>
      mergeFlowVocabularies(prev, cloneFlowVocabulary(template.vocabulary)),
    );
    setLocalError("");
  };

  const clearFlowDraft = (which: "createRevise" | "abolish") => {
    if (which === "createRevise") {
      setCreateReviseDraft([]);
      setCreateRevisePickerId("");
    } else {
      setAbolishDraft([]);
      setAbolishPickerId("");
    }
    setLocalError("");
  };

  /**
   * 單一流程區（制定／修訂流程或廢止流程）：模板挑選器＋關卡編輯器＋清除。
   * 制定／修訂區只列制定／修訂類模板，廢止區只列廢止類模板；已設定者
   * 直接顯示現有流程（不再顯示挑選器，須先清除才能重新帶入模板）。
   */
  const renderFlowSection = (which: "createRevise" | "abolish") => {
    const isCreateRevise = which === "createRevise";
    const title = isCreateRevise ? "制定／修訂流程" : "廢止流程";
    const draft = isCreateRevise ? createReviseDraft : abolishDraft;
    const pickerId = isCreateRevise ? createRevisePickerId : abolishPickerId;
    const setDraft = isCreateRevise ? setCreateReviseDraft : setAbolishDraft;
    const options = flowTemplates.filter((template) =>
      isCreateRevise ? template.kind !== "廢止" : template.kind === "廢止",
    );
    return (
      <section key={which}>
        <h4>
          {title}（{flowTarget?.label}）
        </h4>
        {pickerId !== "__existing__" && (
          <label className="form-field">
            從共通模板複製{title}
            <select
              className="text-input"
              value={pickerId}
              onChange={(event) => applyFlowTemplate(event.target.value, which)}
              aria-label={`從共通模板複製${title}模板`}
            >
              <option value="">（請選擇流程模板…）</option>
              {options.map((template) => (
                <option key={template.id} value={template.id}>
                  {template.name}（{template.kind}，共 {template.steps.length} 關）
                </option>
              ))}
            </select>
          </label>
        )}
        {pickerId !== "" && (
          <>
            <p className="settings-note">
              {pickerId === "__existing__"
                ? `目前${title}共 ${draft.length} 關：${draft.map((step, index) => formatTemplateStepName(step, index)).join(" → ")}`
                : `已從模板複製 ${draft.length} 關，可再調整後儲存。`}
            </p>
            <ApprovalStepsEditor
              label={`${flowTarget?.label}・${title}（${flowKey}）`}
              flowVersion="v4"
              defaultSteps={
                isCreateRevise ? V4_REVISION_TEMPLATE_STEPS : V4_ABOLISH_TEMPLATE_STEPS
              }
              steps={draft}
              onChange={setDraft}
              vocabulary={flowVocabulary}
              assigneeOptions={orgAssigneeSuggestions}
            />
            <div className="capa-action-bar">
              <button
                type="button"
                className="button button-outline"
                onClick={() => clearFlowDraft(which)}
                disabled={saving}
              >
                清除{title}（改回未帶入）
              </button>
            </div>
          </>
        )}
      </section>
    );
  };

  const saveFlowSetting = async () => {
    if (!settings || !flowTarget) {
      setLocalError("審核設定尚未載入，請稍候再試。");
      return;
    }
    if (createReviseDraft.length > 0) {
      const check = validateReviewFlowTemplateSteps({
        kind: "修訂",
        steps: createReviseDraft,
        vocabulary: flowVocabulary,
      });
      if (!check.ok) {
        setLocalError(`「${flowTarget.label}」制定／修訂流程設定有誤：${check.reason}`);
        return;
      }
    }
    if (abolishDraft.length > 0) {
      const check = validateReviewFlowTemplateSteps({
        kind: "廢止",
        steps: abolishDraft,
        vocabulary: flowVocabulary,
      });
      if (!check.ok) {
        setLocalError(`「${flowTarget.label}」廢止流程設定有誤：${check.reason}`);
        return;
      }
    }
    setSaving(true);
    setLocalError("");
    try {
      const nextFlows = normalizeCategoryFlows(settings.categoryFlows);
      if (createReviseDraft.length === 0 && abolishDraft.length === 0) {
        delete nextFlows[flowKey];
      } else {
        nextFlows[flowKey] = {
          createReviseSteps: cloneTemplateSteps(createReviseDraft),
          abolishSteps: cloneTemplateSteps(abolishDraft),
          vocabulary: cloneFlowVocabulary(flowVocabulary),
        };
      }
      const next = await updateApprovalSettings({ categoryFlows: nextFlows }, actor);
      onSaved(next);
      closeFlowEditor();
    } catch (cause) {
      const message = toErrorMessage(cause, "設定儲存失敗，請確認系統管理權限與資料庫連線。");
      setLocalError(message);
      onError(message);
    } finally {
      setSaving(false);
    }
  };

  /** 負責品管組／工作小組下拉（新規六類編輯器用）。 */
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
      <p className="settings-note">
        送審設定：下方每類方塊只設定每類由哪個工作小組負責（派工由組長派工）；點方塊開編輯器，只儲存該類的負責組別，新案才套用，已送審案件照原流程與原欄位走完。每類另可點「審核流程設定」，從「審核流程設定」的共通模板複製一份到該類自己改（加關卡、刪關卡、改順序、改名稱、改負責人員）；模板改了不影響已帶入的流程。舊的每類別流程設定已移除，請重新帶入模板設定。
      </p>
      <div className="subcat-flow-grid">
        {targets.map((target) => {
          const key = templateKeyFor(target.category, target.subCategory);
          const groupSetting = resolveSubCategoryResponsibleGroup(
            settings,
            target.category,
            target.subCategory,
          );
          const flowSetting = categoryFlows[key];
          const createReviseSteps = flowSetting?.createReviseSteps ?? [];
          const abolishSteps = flowSetting?.abolishSteps ?? [];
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
              <div className="subcat-flow-meta">
                制定／修訂流程：
                {createReviseSteps.length > 0
                  ? `已設定・共 ${createReviseSteps.length} 關`
                  : "尚未設定（舊流程設定已移除，請在審核流程設定內帶入模板）"}
              </div>
              <div className="subcat-flow-meta">
                廢止流程：
                {abolishSteps.length > 0
                  ? `已設定・共 ${abolishSteps.length} 關`
                  : "尚未設定（舊流程設定已移除，請在審核流程設定內帶入模板）"}
              </div>
              <div className="capa-action-bar">
                <button
                  type="button"
                  className="button button-outline button-sm"
                  onClick={() => openGroupEditor(target)}
                >
                  設定負責小組
                </button>
                <button
                  type="button"
                  className="button button-outline button-sm"
                  onClick={() => openFlowSettings(target)}
                >
                  審核流程設定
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

      {flowTarget && (
        <div className="subcat-flow-editor">
          <h4>
            審核流程設定：{flowTarget.label}（模板 key：{flowKey}）
          </h4>
          <p className="settings-note">
            每類兩個獨立流程：制定／修訂流程（制定與修訂共用）與廢止流程，各自從「審核流程設定」的共通模板複製一份到此類，再於當中增減關卡、調整順序、改名稱、改負責人員、改工作；模板改成 10 關／5 關後，各類已設好的舊流程直接更換為新流程（測試用），其餘自訂修改仍須由管理者手動同步。關卡名稱由上方維護區的名詞選取（帶入時模板的維護區一併複製進來），負責人員直接讀組織人員管理的角色／職稱清單。儲存後只寫入此類的兩個流程設定，新案才套用；進行中的申請案請直接刪除重測。
          </p>
          {localError && (
            <p className="settings-note" role="alert">
              {localError}
            </p>
          )}
          <FlowVocabularyEditor
            vocabulary={flowVocabulary}
            onChange={setFlowVocabulary}
            steps={[...createReviseDraft, ...abolishDraft]}
            label={`${flowTarget.label}（${flowKey}）`}
          />
          {renderFlowSection("createRevise")}
          {renderFlowSection("abolish")}
          <div className="capa-action-bar">
            <button type="button" className="button button-secondary" onClick={closeFlowEditor}>
              取消
            </button>
            <button
              type="button"
              className="button button-primary"
              onClick={() => void saveFlowSetting()}
              disabled={
                saving ||
                !settings ||
                (createRevisePickerId === "" && abolishPickerId === "")
              }
            >
              {saving ? "儲存中…" : "儲存審核流程"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
