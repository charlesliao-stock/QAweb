import { loadRefCollection } from "../lib/refLoad";
import { toErrorMessage } from "../lib/errors";
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ChevronDown,
  ChevronUp,
  Download,
  Plus,
  Settings,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { collection, doc, getDoc, getDocs, limit, orderBy, query, serverTimestamp, setDoc, updateDoc, where, writeBatch } from "../lib/db";
import {
  EmptyState,
  FilterPanel,
  FilterSearchField,
  ListPanel,
  LoadingState,
  Modal,
  PageHeading,
  RowActionMenu,
  SectionTitle,
  SortableTh,
  FormSelect,
  useSortState,
  useCompactLayout,
} from "../components/ui";
import { getFirebaseDb } from "../lib/firebase";
import { useAuth } from "../lib/auth";
import { canBatchCompleteReview } from "../lib/orgStructure";
import { usePermissions } from "../lib/usePermissions";
import {
  DEFAULT_INDICATOR_SUBCATEGORIES,
  loadApprovalSettings,
  resolveIndicatorSubCategories,
} from "../lib/documents";
import { staffLabel } from "../lib/mask";
import { logAudit } from "../lib/audit";
import {
  TEN_STEP_TITLES,
  AUDIT_FORM_VERSION,
  DEFAULT_NON_NURSE_REVIEWEE_OPTIONS,
  alignThresholds,
  buildQuestionDiffSummary,
  changedScoringFields,
  compareIndicatorRows,
  createQuestionGroup,
  deleteIndicator,
  diffAuditQuestions,
  displayThreshold,
  emptyAuditFormValue,
  emptyAuditQuestion,
  emptyTenSteps,
  ensureTenStepsDefaultRows,
  filterIndicators,
  countIndicatorStats,
  hasAuditQuestionFor,
  hasTenStepsContent,
  indicatorCodeOf,
  indicatorDocId,
  indicatorISODate,
  isBasicCompleteFor,
  isIndicatorBatchDeleteConfirmed,
  batchDeletePartialFailureMessage,
  isScoringChange,
  meetsEnableConditions,
  moveQuestionInList,
  moveQuestionToGroupInList,
  newQid,
  normalizeAuditFormValue,
  normalizeQuestions,
  normalizeTenSteps,
  optionLabelsOf,
  parseIndicatorDocId,
  planBatchDeleteIndicators,
  primaryThreshold,
  removeQuestionGroupFromList,
  renameQuestionGroupInList,
  validateBasicThreshold,
  OPTION_SET_LABELS,
  type AuditFormValue,
  type AuditQuestion,
  type IndicatorSortKey,
  type NamedThreshold,
  type OptionSet,
  type QuestionGroup,
  type SubIndicator,
  type TenSteps,
} from "../lib/indicators";
import {
  auditTemplateRows,
  basicTemplateRows,
  batchIndicatorTemplateSheets,
  buildIndicatorExportSheets,
  indicatorExportFileName,
  parseAuditSettingsSheet,
  parseAuditSheet,
  parseBasicSheet,
  parseSingleAuditQuestionsSheet,
  parseTenStepsSheet,
  singleAuditTemplateSheets,
  type StaffEntry,
  validateAuditRows,
  validateBasicRows,
  validateImportFileName,
} from "../lib/import";
import {
  buildWorkbookBytes,
  downloadTemplate,
  downloadWorkbook,
  readSheetFile,
  readWorkbookFile,
} from "../lib/sheetFile";
import { buildZip, downloadZipFile } from "../lib/zipFile";
import { fmtDateTime } from "../lib/ym";
import {
  mergeImportedAuditForm,
  resolveAuditImportGroup,
  type ImportedAuditForm,
} from "../lib/auditFormImport";

export type IndicatorStatus =
  | "草稿"
  | "送審"
  | "核准"
  | "退回"
  | "啟用"
  | "停用";

const STATUSES: IndicatorStatus[] = [
  "草稿",
  "送審",
  "核准",
  "退回",
  "啟用",
  "停用",
];

const STATUS_PILL: Record<IndicatorStatus, string> = {
  草稿: "muted",
  送審: "info",
  核准: "success",
  退回: "danger",
  啟用: "success",
  停用: "warning",
};

/** 指標表單的三個頁籤：基本資料 / 10 Steps / 審核表 */
type FormTab = "basic" | "steps" | "audit";

interface StaffOption {
  staffId: string;
  name: string;
  unitCode: string;
}

interface IndicatorRow {
  /** Firestore 文件 ID（v1.21：`${groupId}__${code}` 複合 ID） */
  id: string;
  /** 指標編號（組別內唯一；顯示層只顯示此值） */
  code: string;
  name: string;
  groupId: string;
  /** 組織架構（2026-12-05，Q8 B）：負責審核的工作小組 id（空＝未設；其 parentGroupId 須等於 groupId）。 */
  reviewWorkGroupId: string;
  owners: string[];
  mainThreshold: number;
  /** 基本資料閾值（v1.15.1）；null＝未填，清單顯示時 fallback 主閾值 */
  basicThreshold: number | null;
  status: IndicatorStatus;
  version: string;
  /** 子類（v1.89.27；舊指標為 ""）。 */
  subCategory: string;
  /** 制定／修訂／審閱日期（v1.89.27；舊指標為 ""）。 */
  createdDate: string;
  lastRevisionDate: string;
  lastReviewDate: string;
  /** 是否具備啟用條件（v1.45.0：基本資料完成＋審核表至少一題；供清單列 [啟用] 按鈕顯示判定） */
  canEnable: boolean;
}

interface VersionRow {
  id: string;
  version: string;
  status: string;
  effectiveDate: string;
  createdBy: string;
  createdAtText: string;
}

interface IndicatorForm {
  groupId: string;
  /** 組織架構（2026-12-05，Q8 B）：負責審核的工作小組 id（空＝未設；不自動帶入，組長接單後再分）。 */
  reviewWorkGroupId: string;
  code: string;
  name: string;
  /** 基本資料閾值（v1.17 起必填；""＝未填） */
  basicThreshold: number | "";
  owners: string[];
  status: IndicatorStatus;
  /** 子類（v1.89.27；選填，舊值不在現行清單時保留顯示）。 */
  subCategory: string;
  /** 制定／修訂／審閱日期（v1.89.27；選填，YYYY-MM-DD）。 */
  createdDate: string;
  lastRevisionDate: string;
  lastReviewDate: string;
  steps: TenSteps;
  questions: AuditQuestion[];
  auditItems: string[];
  /** 題目分組（「啟用題目分組」開關控制；不是每一份指標都有） */
  questionGroups: QuestionGroup[];
  useQuestionGroups: boolean;
  groupScoring: boolean;
  /** 需要病人床號（v1.15.0）：審查表單顯示床號欄位且列為必填（新模板預設關） */
  requireBedNo: boolean;
  /** 審查項目開關（新模板） */
  useAuditItem: boolean;
  /** 審查項目題目名稱（分類用） */
  auditItemTitle: string;
  /** 受審者含非護理師開關（新模板） */
  includeNonNurseReviewee: boolean;
  /** 非護理師受審者類別選項（手動輸入） */
  nonNurseRevieweeOptions: string[];
  /** 受審者分開計分開關（分開計分 2026-11-22；預設開） */
  revieweeSeparateScoring: boolean;
  /** 顯示是否可進行審查開關（新模板） */
  showReviewable: boolean;
}

function emptyForm(): IndicatorForm {
  // 固定格式：emptyTenSteps 預設直接保留 4-1、4-2 兩列空子指標與對應閾值列
  const steps = emptyTenSteps();
  return {
    groupId: "",
    reviewWorkGroupId: "",
    code: "",
    name: "",
    basicThreshold: "",
    owners: [],
    status: "草稿",
    subCategory: "",
    createdDate: "",
    lastRevisionDate: "",
    lastReviewDate: "",
    steps,
    questions: [],
    auditItems: [],
    questionGroups: [],
    useQuestionGroups: false,
    groupScoring: false,
    requireBedNo: false,
    useAuditItem: false,
    auditItemTitle: "",
    includeNonNurseReviewee: false,
    nonNurseRevieweeOptions: [...DEFAULT_NON_NURSE_REVIEWEE_OPTIONS],
    revieweeSeparateScoring: true,
    showReviewable: false,
  };
}

function nextVersion(version: string): string {
  const m = /^v(\d+)\.(\d+)$/.exec(version.trim());
  if (!m) return "v1.1";
  return `v${m[1]}.${Number(m[2]) + 1}`;
}

function OptionListEditor({
  label,
  values,
  onChange,
  placeholder,
}: {
  label: string;
  values: string[];
  onChange: (values: string[]) => void;
  placeholder: string;
}) {
  const [draft, setDraft] = useState("");
  function addValue() {
    const value = draft.trim();
    if (!value || values.includes(value)) return;
    onChange([...values, value]);
    setDraft("");
  }
  return (
    <div className="audit-option-editor">
      {values.length > 0 && (
        <div className="audit-option-chips">
          {values.map((value) => (
            <span className="chip" key={value}>
              {value}
              <button
                type="button"
                aria-label={`移除${label}：${value}`}
                onClick={() =>
                  onChange(values.filter((item) => item !== value))
                }
              >
                <X size={13} />
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="audit-option-add">
        <input
          className="text-input"
          value={draft}
          placeholder={placeholder}
          aria-label={`新增${label}`}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              addValue();
            }
          }}
        />
        <button
          type="button"
          className="button button-outline"
          onClick={addValue}
          disabled={!draft.trim() || values.includes(draft.trim())}
        >
          <Plus size={14} />
          新增
        </button>
      </div>
    </div>
  );
}

/** 負責人多選（職編／姓名搜尋；單筆表單＋批次新增共用，v1.18 抽取） */
function OwnerMultiSelect({
  staffMap,
  staffLoaded,
  owners,
  onChange,
}: {
  staffMap: Map<string, StaffOption>;
  staffLoaded: boolean;
  owners: string[];
  onChange: (owners: string[]) => void;
}) {
  const [search, setSearch] = useState("");
  const suggestions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q || !staffLoaded) return [];
    return [...staffMap.values()]
      .filter(
        (s) =>
          !owners.includes(s.staffId) &&
          (s.staffId.toLowerCase().includes(q) ||
            s.name.toLowerCase().includes(q)),
      )
      .slice(0, 8);
  }, [search, owners, staffMap, staffLoaded]);

  function ownerLabel(staffId: string): string {
    const s = staffMap.get(staffId);
    return s && s.name !== staffId
      ? staffLabel(staffId, s.name)
      : staffId;
  }

  return (
    <>
      {owners.length > 0 && (
        <div className="chip-row">
          {owners.map((id) => (
            <span className="chip" key={id}>
              {ownerLabel(id)}
              <button
                type="button"
                aria-label={`移除 ${ownerLabel(id)}`}
                onClick={() => onChange(owners.filter((x) => x !== id))}
              >
                <X size={13} />
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="suggest-wrap">
        <input
          className="text-input"
          value={search}
          placeholder="輸入職編或姓名搜尋…"
          onChange={(e) => setSearch(e.target.value)}
        />
        {suggestions.length > 0 && (
          <ul className="suggest-list">
            {suggestions.map((s) => (
              <li key={s.staffId}>
                <button
                  type="button"
                  onClick={() => {
                    onChange([...owners, s.staffId]);
                    setSearch("");
                  }}
                >
                  {staffLabel(s.staffId, s.name)}
                  {s.unitCode ? `・${s.unitCode}` : ""}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {!staffLoaded && (
        <p className="settings-note">
          人員清單載入失敗（可能無查詢權限），請確認帳號角色後重試。
        </p>
      )}
    </>
  );
}

/**
 * 審核表編輯器（v1.18 自單筆表單抽取，單筆＋批次共用）：
 * 題目分組開關＋分組管理＋題目橫向表格＋需要病人床號。
 */
function AuditFormEditor({
  value,
  onChange,
}: {
  value: AuditFormValue;
  onChange: (patch: Partial<AuditFormValue>) => void;
}) {
  function groupNameOf(groupId: string | null): string {
    if (!groupId) return "";
    return value.questionGroups.find((g) => g.id === groupId)?.name ?? "";
  }

  function addQuestion(groupId: string | null) {
    const q = emptyAuditQuestion(groupId, groupNameOf(groupId));
    onChange({ questions: [...value.questions, q] });
  }

  function updateQuestion(id: string, patch: Partial<AuditQuestion>) {
    onChange({
      questions: value.questions.map((q) =>
        q.id === id ? { ...q, ...patch } : q,
      ),
    });
  }

  function removeQuestion(id: string) {
    // v1.88.19：先確認，確認後只改草稿，按「儲存修改」才真正刪除
    if (!window.confirm("確定刪除這道題目？按「儲存修改」後才真正刪除。")) return;
    onChange({ questions: value.questions.filter((q) => q.id !== id) });
  }

  /** 題目在所屬區段（同分組或未分組）內上／下移 */
  function moveQuestion(id: string, dir: -1 | 1) {
    onChange({ questions: moveQuestionInList(value.questions, id, dir) });
  }

  /** 題目跨分組移動（下拉選擇目標，含「未分組」） */
  function moveQuestionToGroup(id: string, targetGroupId: string | null) {
    onChange({
      questions: moveQuestionToGroupInList(
        value.questions,
        value.questionGroups,
        id,
        targetGroupId,
      ),
    });
  }

  /**
   * 題目分組開關（v1.22）：關閉僅隱藏分組顯示，分組資訊（questionGroups
   * 與題目歸屬）完整保留，重開後恢復；不刪除任何資料。
   */
  function toggleQuestionGroups() {
    onChange({ useQuestionGroups: !value.useQuestionGroups });
  }

  /**
   * 新增分組（v1.22）：只新增一個新分組。未分組題目只是「無分組題目」的
   * 虛擬顯示區，不是真正的 QuestionGroup，此處不產生額外的未分組群組。
   */
  function addQuestionGroup() {
    onChange({
      questionGroups: [
        ...value.questionGroups,
        createQuestionGroup(value.questionGroups),
      ],
    });
  }

  function renameQuestionGroup(id: string, name: string) {
    onChange(
      renameQuestionGroupInList(
        value.questionGroups,
        value.questions,
        id,
        name,
      ),
    );
  }

  function moveQuestionGroup(id: string, dir: -1 | 1) {
    const gs = [...value.questionGroups].sort((a, b) => a.order - b.order);
    const idx = gs.findIndex((g) => g.id === id);
    const j = idx + dir;
    if (idx < 0 || j < 0 || j >= gs.length) return;
    [gs[idx], gs[j]] = [gs[j], gs[idx]];
    onChange({ questionGroups: gs.map((g, i) => ({ ...g, order: i })) });
  }

  /**
   * 刪除分組（v1.22）：其下題目移回「未分組」，題目本身不刪除。
   */
  function removeQuestionGroup(id: string) {
    const count = value.questions.filter((q) => q.groupId === id).length;
    if (
      !window.confirm(
        count > 0
          ? `刪除此分組後，其下 ${count} 個題目將移回「未分組」，確定嗎？`
          : "確定刪除此分組嗎？",
      )
    ) {
      return;
    }
    onChange(
      removeQuestionGroupFromList(value.questionGroups, value.questions, id),
    );
  }

  const sortedQuestionGroups = useMemo(
    () => [...value.questionGroups].sort((a, b) => a.order - b.order),
    [value.questionGroups],
  );

  /** 改分組：只顯示「改分組」三字；點了才跳下拉（openGroupMenuFor 為題目 id）。 */
  const [openGroupMenuFor, setOpenGroupMenuFor] = useState<string | null>(null);
  /** 單一審核表匯入（審核表頁籤）：匯入方式為取代。 */
  const singleAuditFileRef = useRef<HTMLInputElement>(null);
  const [singleImportMsg, setSingleImportMsg] = useState<string | null>(null);
  const [singleImportErrors, setSingleImportErrors] = useState<string[]>([]);

  async function handleImportSingleAudit(file: File) {
    setSingleImportMsg(null);
    setSingleImportErrors([]);
    try {
      const sheets = await readWorkbookFile(file);
      const settingsRows = sheets.get("審核表設定") ?? [];
      const questionRows = sheets.get("審查題目") ?? sheets.get("") ?? [];
      if (questionRows.length === 0 && settingsRows.length === 0) {
        setSingleImportErrors(["檔案內無「審核表設定」或「審查題目」工作表"]);
        return;
      }
      const settings = parseAuditSettingsSheet(settingsRows);
      const questions = parseSingleAuditQuestionsSheet(questionRows);
      const errors = [
        ...settings.headerErrors,
        ...settings.errors,
        ...questions.headerErrors,
        ...questions.errors,
      ];
      if (errors.length > 0) {
        setSingleImportErrors(errors);
        return;
      }
      const optionSetOf = (raw: string) => {
        const t = raw.trim().replace(/／/g, "/").replace(/\s+/g, "");
        if (t === "是/否" || t === "正確/不正確") return "yes-no" as const;
        return "yes-no-na" as const;
      };
      const groups: QuestionGroup[] = [];
      const groupIdByName = new Map<string, string>();
      const builtQuestions: AuditQuestion[] = questions.data.map((row, i) => {
        let groupId: string | null = null;
        let groupName = "";
        if (row.groupName) {
          const existing = groupIdByName.get(row.groupName);
          if (existing) {
            groupId = existing;
            groupName = row.groupName;
          } else {
            const g = { id: newQid(), name: row.groupName, order: groups.length };
            groups.push(g);
            groupIdByName.set(row.groupName, g.id);
            groupId = g.id;
            groupName = g.name;
          }
        }
        const q = emptyAuditQuestion(groupId, groupName);
        q.itemText = row.itemText;
        q.optionSet = optionSetOf(row.optionSetRaw);
        q.guidance = row.guidance;
        q.commonErrors = row.commonErrors;
        q.order = i;
        return q;
      });
      const sv = settings.value;
      const replaced: AuditFormValue = {
        questions: builtQuestions,
        auditItems: sv.useAuditItem ? sv.auditItems : [],
        questionGroups: groups,
        useQuestionGroups: sv.useQuestionGroups || groups.length > 0,
        groupScoring: sv.groupScoring,
        requireBedNo: sv.requireBedNo,
        useAuditItem: sv.useAuditItem,
        auditItemTitle: sv.useAuditItem ? sv.auditItemTitle : "",
        includeNonNurseReviewee: sv.includeNonNurseReviewee,
        nonNurseRevieweeOptions:
          sv.includeNonNurseReviewee && sv.nonNurseRevieweeOptions.length > 0
            ? sv.nonNurseRevieweeOptions
            : [...DEFAULT_NON_NURSE_REVIEWEE_OPTIONS],
        revieweeSeparateScoring: sv.revieweeSeparateScoring,
        showReviewable: sv.showReviewable,
      };
      onChange(replaced);
      setOpenGroupMenuFor(null);
      setSingleImportMsg(
        `審核表匯入完成（取代）：${builtQuestions.length} 題、${groups.length} 個分組；按「儲存修改」才真正寫入。`,
      );
    } catch (error) {
      setSingleImportErrors([`讀取檔案失敗：${toErrorMessage(error)}`]);
    }
  }

  /**
   * 審核表題目橫向表格（新模板 2026-11-22）：
   * 欄位＝題目／選項／審核指引／常見錯誤／操作；分組不再放左邊欄位，
   * 改在操作裡「改分組」時才挑選審核表中的分組名稱。
   */
  function renderQuestionTable(qs: AuditQuestion[]) {
    return (
      <div className="table-scroll">
        <table className="permission-table">
          <thead>
            <tr>
              <th>題目</th>
              <th>選項</th>
              <th>審核指引</th>
              <th>常見錯誤（可複選）</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {qs.map((q) => {
              const gid = q.groupId ?? null;
              const section = value.questions.filter(
                (x) => (x.groupId ?? null) === gid,
              );
              const pos = section.findIndex((x) => x.id === q.id);
              return (
                <tr key={q.id}>
                  <td>
                    <input
                      className="text-input"
                      value={q.itemText}
                      placeholder="指標項目"
                      aria-label="題目"
                      onChange={(e) =>
                        updateQuestion(q.id, { itemText: e.target.value })
                      }
                    />
                  </td>
                  <td>
                    <div className="select-wrap">
                      <select
                        value={q.optionSet}
                        aria-label="選項"
                        onChange={(e) =>
                          updateQuestion(q.id, {
                            optionSet: e.target.value as OptionSet,
                          })
                        }
                      >
                        {(Object.keys(OPTION_SET_LABELS) as OptionSet[]).map(
                          (s) => (
                            <option key={s} value={s}>
                              {OPTION_SET_LABELS[s]}
                            </option>
                          ),
                        )}
                      </select>
                      <ChevronDown size={15} />
                    </div>
                  </td>
                  <td>
                    <input
                      className="text-input"
                      value={q.guidance}
                      placeholder="審核指引（審查員填寫時的判斷依據）"
                      aria-label="審核指引"
                      onChange={(e) =>
                        updateQuestion(q.id, { guidance: e.target.value })
                      }
                    />
                  </td>
                  <td>
                    <OptionListEditor
                      label="常見錯誤"
                      values={q.commonErrors ?? []}
                      placeholder="輸入後按 Enter"
                      onChange={(commonErrors) =>
                        updateQuestion(q.id, { commonErrors })
                      }
                    />
                  </td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    {value.useQuestionGroups && (
                      <span style={{ marginRight: 4, position: "relative" }}>
                        <button
                          type="button"
                          className="text-button"
                          aria-label="改分組"
                          title={
                            sortedQuestionGroups.length === 0
                              ? "尚未建立分組"
                              : "改分組"
                          }
                          disabled={sortedQuestionGroups.length === 0}
                          onClick={() =>
                            setOpenGroupMenuFor((prev) =>
                              prev === q.id ? null : q.id,
                            )
                          }
                        >
                          改分組
                        </button>
                        {openGroupMenuFor === q.id &&
                          sortedQuestionGroups.length > 0 && (
                            <span
                              className="select-wrap"
                              style={{ marginLeft: 4 }}
                            >
                              <select
                                value={q.groupId ?? ""}
                                aria-label="改分組"
                                title="改分組"
                                autoFocus
                                onBlur={() => setOpenGroupMenuFor(null)}
                                onChange={(e) => {
                                  moveQuestionToGroup(
                                    q.id,
                                    e.target.value || null,
                                  );
                                  setOpenGroupMenuFor(null);
                                }}
                              >
                                <option value="">未分組</option>
                                {sortedQuestionGroups.map((g) => (
                                  <option key={g.id} value={g.id}>
                                    {g.name}
                                  </option>
                                ))}
                              </select>
                              <ChevronDown size={15} />
                            </span>
                          )}
                      </span>
                    )}
                    <button
                      className="icon-button"
                      aria-label="題目上移"
                      disabled={pos <= 0}
                      onClick={() => moveQuestion(q.id, -1)}
                    >
                      <ChevronUp size={15} />
                    </button>
                    <button
                      className="icon-button"
                      aria-label="題目下移"
                      disabled={pos >= section.length - 1}
                      onClick={() => moveQuestion(q.id, 1)}
                    >
                      <ChevronDown size={15} />
                    </button>
                    <button
                      className="icon-button"
                      aria-label="刪除題目"
                      onClick={() => removeQuestion(q.id)}
                    >
                      <X size={15} />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <>
      <div className="batch-toolbar" style={{ marginBottom: 8 }}>
        <button
          type="button"
          className="button button-outline button-sm"
          onClick={() => singleAuditFileRef.current?.click()}
        >
          <Upload size={14} /> 匯入審核表
        </button>
        <button
          type="button"
          className="button button-outline button-sm"
          onClick={() => {
            void downloadWorkbook(
              singleAuditTemplateSheets(),
              "審核表匯入範本",
            ).then((fmt) => {
              if (fmt === "csv")
                setSingleImportMsg("Excel 元件載入失敗，已改下載 CSV 範本");
            });
          }}
        >
          <Download size={14} /> 下載匯入範本
        </button>
        <span className="muted-text">匯入方式為取代：整份審核表換成檔案內容</span>
        <input
          ref={singleAuditFileRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          style={{ display: "none" }}
          aria-label="匯入審核表檔案"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void handleImportSingleAudit(f);
          }}
        />
      </div>
      {singleImportMsg && (
        <p className="settings-note" role="status">
          {singleImportMsg}
        </p>
      )}
      {singleImportErrors.length > 0 && (
        <div style={{ maxHeight: 160, overflow: "auto", marginBottom: 8 }}>
          {singleImportErrors.map((msg, i) => (
            <div key={i} className="field-error">
              {msg}
            </div>
          ))}
        </div>
      )}
      <SectionTitle
        title="審核表題目"
        note="每題含指標項目、選項與審核指引（審查員填寫時的判斷依據）"
      />
      <button
        type="button"
        className={`mode-toggle${value.useQuestionGroups ? " on" : ""}`}
        onClick={toggleQuestionGroups}
        aria-pressed={value.useQuestionGroups}
      >
        <span>啟用題目分組</span>
        <span className="toggle-track" />
      </button>
      <p className="settings-note">
        開啟後可建立多個分組、一個分組下可建多個題目；關閉僅隱藏分組顯示，分組與題目歸屬保留，重新開啟後恢復。
      </p>
      <button
        type="button"
        className={`mode-toggle${value.groupScoring ? " on" : ""}`}
        onClick={() => onChange({ groupScoring: !value.groupScoring })}
        aria-pressed={value.groupScoring}
        disabled={!value.useQuestionGroups}
        title={!value.useQuestionGroups ? "請先啟用題目分組" : undefined}
      >
        <span>啟用分組計分</span>
        <span className="toggle-track" />
      </button>
      <p className="settings-note">
        開啟後結果分析同時顯示總分與各分組計分、各自達閾值；需先啟用題目分組。關閉時只顯示總分。
      </p>
      <label className="check-row" style={{ marginTop: 8 }}>
        <input
          type="checkbox"
          checked={value.requireBedNo}
          onChange={(e) => onChange({ requireBedNo: e.target.checked })}
        />
        <span>
          需要病人床號
          <span className="muted-text">
            （勾選後，審查表單會顯示「病人床號」欄位並列為必填）
          </span>
        </span>
      </label>
      <button
        type="button"
        className={`mode-toggle${value.includeNonNurseReviewee ? " on" : ""}`}
        onClick={() =>
          onChange({
            includeNonNurseReviewee: !value.includeNonNurseReviewee,
          })
        }
        aria-pressed={value.includeNonNurseReviewee}
      >
        <span>受審者包含護理師以外的人員</span>
        <span className="toggle-track" />
      </button>
      <p className="settings-note">
        開啟後審查時可選非護理師受審者類別；非護理師時姓名或職編填一項即可，選了那項沒填會擋下。
      </p>
      {value.includeNonNurseReviewee && (
        <div className="audit-items-setting">
          <label className="field-label">非護理師受審者類別（手動輸入）</label>
          <OptionListEditor
            label="受審者類別"
            values={value.nonNurseRevieweeOptions}
            placeholder="輸入後按 Enter（例如：志工）"
            onChange={(nonNurseRevieweeOptions) =>
              onChange({ nonNurseRevieweeOptions })
            }
          />
          <button
            type="button"
            className={`mode-toggle${value.revieweeSeparateScoring ? " on" : ""}`}
            onClick={() =>
              onChange({
                revieweeSeparateScoring: !value.revieweeSeparateScoring,
              })
            }
            aria-pressed={value.revieweeSeparateScoring}
          >
            <span>受審者分開計分</span>
            <span className="toggle-track" />
          </button>
          <p className="settings-note">
            開啟後結果分析分開呈現：護理師一組、每個非護理師類別各一組，各組各自判達閾值，總分也同時呈現。預設開。
          </p>
        </div>
      )}
      <button
        type="button"
        className={`mode-toggle${value.showReviewable ? " on" : ""}`}
        onClick={() => onChange({ showReviewable: !value.showReviewable })}
        aria-pressed={value.showReviewable}
      >
        <span>顯示是否可進行審查</span>
        <span className="toggle-track" />
      </button>
      <p className="settings-note">
        開啟後審核表第一題為「是否可進行審查」（是，可審／否／無病人使用）；選「否」時題目可不答直接送出，算已審查件數、不計分。
      </p>
      <div className="audit-items-setting">
        <button
          type="button"
          className={`mode-toggle${value.useAuditItem ? " on" : ""}`}
          onClick={() =>
            onChange(
              value.useAuditItem
                ? { useAuditItem: false, auditItems: [] }
                : { useAuditItem: true },
            )
          }
          aria-pressed={value.useAuditItem}
        >
          <span>審查項目</span>
          <span className="toggle-track" />
        </button>
        <p className="settings-note">
          獨立題目、審查時第二題；只有他的選項為手動輸入，做為日後分析時分類用（例如引流管種類：JP、Pigtail、Hemovac）。不是每一份審查表都要，關閉時審查不選審查項目。
        </p>
        {value.useAuditItem && (
          <>
            <label className="field-label">題目名稱</label>
            <input
              className="text-input"
              value={value.auditItemTitle}
              placeholder="例如：引流管種類"
              aria-label="審查項目題目名稱"
              onChange={(e) => onChange({ auditItemTitle: e.target.value })}
            />
            <label className="field-label" style={{ marginTop: 8 }}>
              選項（手動輸入，每一項為獨立選項）
            </label>
            <OptionListEditor
              label="審核項目"
              values={value.auditItems}
              placeholder="輸入後按 Enter"
              onChange={(auditItems) => onChange({ auditItems })}
            />
            <p className="settings-note">
              審查項目不分開計分；結果分析的曲線圖與詳細資料可切換「全部／各審查項目」分別統計。
            </p>
          </>
        )}
      </div>
      {value.useQuestionGroups ? (
        <>
          <div className="group-actions">
            <button className="text-button" onClick={addQuestionGroup}>
              <Plus size={14} /> 新增分組
            </button>
          </div>
          {sortedQuestionGroups.map((g, gi) => {
            const qs = value.questions.filter((x) => x.groupId === g.id);
            return (
              <div className="question-group-block" key={g.id}>
                <div className="question-group-head">
                  <input
                    className="text-input"
                    value={g.name}
                    placeholder="分組名稱"
                    onChange={(e) => renameQuestionGroup(g.id, e.target.value)}
                  />
                  <span className="settings-note">{qs.length} 題</span>
                  <button
                    className="icon-button"
                    aria-label="分組上移"
                    disabled={gi === 0}
                    onClick={() => moveQuestionGroup(g.id, -1)}
                  >
                    <ChevronUp size={15} />
                  </button>
                  <button
                    className="icon-button"
                    aria-label="分組下移"
                    disabled={gi === sortedQuestionGroups.length - 1}
                    onClick={() => moveQuestionGroup(g.id, 1)}
                  >
                    <ChevronDown size={15} />
                  </button>
                  <button
                    className="icon-button"
                    aria-label="刪除分組"
                    onClick={() => removeQuestionGroup(g.id)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
                {renderQuestionTable(qs)}
                <button
                  className="text-button"
                  onClick={() => addQuestion(g.id)}
                >
                  <Plus size={14} /> 在此分組新增題目
                </button>
              </div>
            );
          })}
          {/*
            未分組題目（v1.22）：只是「無分組題目」的虛擬顯示區，不是真正的
            QuestionGroup——僅在有未分組題目時渲染、與真分組區分樣式、不顯示
            刪除按鈕；「新增題目」移至表格下方。
          */}
          {value.questions.filter((x) => !x.groupId).length > 0 && (
            <div className="question-group-block ungrouped">
              <div className="question-group-head">
                <b>未分組題目</b>
                <span className="settings-note">（虛擬顯示區，非分組）</span>
                <span className="settings-note">
                  {value.questions.filter((x) => !x.groupId).length} 題
                </span>
              </div>
              {renderQuestionTable(value.questions.filter((x) => !x.groupId))}
              <button className="text-button" onClick={() => addQuestion(null)}>
                <Plus size={14} /> 新增題目
              </button>
            </div>
          )}
          {value.questions.filter((x) => !x.groupId).length === 0 && (
            <div className="group-actions">
              <button className="text-button" onClick={() => addQuestion(null)}>
                <Plus size={14} /> 新增未分組題目
              </button>
            </div>
          )}
        </>
      ) : (
        <>
          {value.questions.length === 0 ? (
            <p className="settings-note">
              尚未建立題目（未建立審核表仍可進行審查，依規格書）。
            </p>
          ) : (
            renderQuestionTable(value.questions)
          )}
          <div className="group-actions">
            <button className="text-button" onClick={() => addQuestion(null)}>
              <Plus size={14} /> 新增題目
            </button>
          </div>
        </>
      )}
    </>
  );
}

export function IndicatorsPage({
  onAction,
  initialEditId,
  initialCreate,
  initialBatch,
  fromOverview,
  onBackToOverview,
  onGoToIndicatorSettings,
  onProposeCreateReview,
}: {
  onAction: (message: string) => void;
  /**
   * 指標管理帶入：掛載時直接開啟該指標的編輯頁
   * （基本資料／10 Steps／審核表三頁籤）。無此參數時停在清單頁。
   */
  initialEditId?: string;
  /**
   * 指標管理頁首「新增指標」帶入：掛載時直接進建立表單。
   * 「批次新增」帶入：掛載時停在清單頁並開啟批次彈窗。
   * 兩者皆由指標管理進來，返回／取消／儲存成功後回到指標管理。
   */
  initialCreate?: boolean;
  initialBatch?: boolean;
  /**
   * 從指標管理進來：編輯頁的返回／取消／儲存成功後回到指標管理，
   * 而不是指標管理清單。直接由導覽進來時不帶，行為與現行相同。
   */
  fromOverview?: boolean;
  onBackToOverview?: () => void;
  onGoToIndicatorSettings?: () => void;
  /**
   * v1.89.61，Q4 A：指標制定走審查表案——內頁「提出制定審查表」按鈕與
   * 新建草稿儲存後的下一步皆走此回呼（App 帶指標 id 回指標管理、
   * 自動開啟制定審查表提案 Modal）。
   */
  onProposeCreateReview?: (indicatorId: string) => void;
}) {
  const { user } = useAuth();
  const { isAdmin } = usePermissions();
  // 指標子類（v1.89.50）：讀指標管理設定頁的設定值，未載入時用 3 子類初始值。
  const [indicatorSubCategories, setIndicatorSubCategories] = useState<string[]>([
    ...DEFAULT_INDICATOR_SUBCATEGORIES,
  ]);
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const loaded = await loadApprovalSettings();
        if (alive) setIndicatorSubCategories(resolveIndicatorSubCategories(loaded));
      } catch {
        /* 設定讀不到時用 3 子類初始值，不擋表單 */
      }
    })();
    return () => {
      alive = false;
    };
  }, []);
  // 帶 initialEditId 掛載時直接以編輯 view 起始，不先顯示清單頁
  // （舊行為：先掛 list view、等 openEdit 讀完才切編輯，中間會閃過
  // 清單頁的「請先查詢」空狀態，看起來像先跳清單再跳轉）。
  // 載入完成前以 editLoading 擋住空表單，只顯示載入狀態。
  const [view, setView] = useState<
    { kind: "list" } | { kind: "create" } | { kind: "edit"; id: string }
  >(
    initialEditId
      ? { kind: "edit", id: initialEditId }
      : initialCreate
        ? { kind: "create" }
        : { kind: "list" },
  );
  const [editLoading, setEditLoading] = useState(Boolean(initialEditId));
  const [rows, setRows] = useState<IndicatorRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [queried, setQueried] = useState(false);
  const [searchKw, setSearchKw] = useState("");
  const [groupFilter, setGroupFilter] = useState("");
  const { sortKey, sortDir, toggleSort, tableSort } = useSortState<IndicatorSortKey>("code");
  const compact = useCompactLayout();
  const [form, setForm] = useState<IndicatorForm>(emptyForm);
  const [formError, setFormError] = useState("");
  const [formTab, setFormTab] = useState<FormTab>("basic");
  const [saving, setSaving] = useState(false);
  const [hasReviewData, setHasReviewData] = useState(false);
  /**
   * 載入時是否已符合啟用條件（v1.22）：單筆儲存後若「新符合」啟用條件
   * 才提示是否啟用；新指標視為不符合。
   */
  const [wasEnableEligible, setWasEnableEligible] = useState(false);
  const [versions, setVersions] = useState<VersionRow[]>([]);
  const [batchOpen, setBatchOpen] = useState(Boolean(initialBatch));
  // v1.89.38：指標清單勾選批次刪除（仿文件管理 v1.89.30 批次處理列）。
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);
  const [batchDeleteText, setBatchDeleteText] = useState("");
  // v1.89.50：批次審閱——一次把選取的多筆標記為已審閱、更新審閱日期
  //（不是一次送出多筆審閱申請）。
  const [batchReviewOpen, setBatchReviewOpen] = useState(false);
  const [batchReviewDate, setBatchReviewDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [batchBusy, setBatchBusy] = useState(false);
  // 批次刪除中途失敗的持久錯誤（Modal 內顯示，不只靠 2.6 秒 toast；開 Modal／成功時清空）。
  const [batchDeleteError, setBatchDeleteError] = useState<string | null>(null);
  // 批次刪除預查：開 Modal 前逐筆查 reviewRecords，id → 是否有審查資料。
  const [batchReviewData, setBatchReviewData] = useState<Map<string, boolean>>(new Map());
  const [groupMap, setGroupMap] = useState<Map<string, string>>(new Map());
  /** 組織架構（2026-12-05，Q8 B）：工作小組清單（parentGroupId 指向品管組），供基本資料下拉。 */
  const [workGroups, setWorkGroups] = useState<{ id: string; name: string; parentGroupId: string }[]>([]);
  const [staffMap, setStaffMap] = useState<Map<string, StaffOption>>(new Map());
  const [staffLoaded, setStaffLoaded] = useState(false);
  const formErrorRef = useRef<HTMLDivElement>(null);

  /**
   * 顯示表單錯誤並捲動到可視範圍。
   * 表單很長（基本資料＋10 steps＋審核表）、按鈕在最下方，
   * 錯誤訊息若只出現在頂端，使用者會以為「點了沒反應」。
   */
  function showFormError(message: string) {
    setFormError(message);
    window.setTimeout(() => {
      formErrorRef.current?.scrollIntoView?.({
        behavior: "smooth",
        block: "center",
      });
    }, 60);
  }

  const loadMeta = useCallback(async () => {
    try {
      const gsnap = await loadRefCollection("groups");
      const gm = new Map<string, string>();
      const wgs: { id: string; name: string; parentGroupId: string }[] = [];
      gsnap.docs.forEach((d) => {
        const data = d.data();
        const n = data.name;
        const parent = typeof data.parentGroupId === "string" ? data.parentGroupId : "";
        // 組織架構（Q5 A）：工作小組不混進品管組下拉，另存清單供負責審核小組下拉。
        if (parent) {
          if (typeof n === "string") wgs.push({ id: d.id, name: n, parentGroupId: parent });
          return;
        }
        if (typeof n === "string") gm.set(d.id, n);
      });
      setGroupMap(gm);
      setWorkGroups(wgs);
    } catch {
      /* 群組讀取失敗時下拉為空，表單會提示 */
    }
    try {
      const usnap = await loadRefCollection("users");
      const sm = new Map<string, StaffOption>();
      usnap.docs.forEach((d) => {
        const data = d.data();
        sm.set(d.id, {
          staffId: d.id,
          name: typeof data.name === "string" ? data.name : d.id,
          unitCode: typeof data.unitCode === "string" ? data.unitCode : "",
        });
      });
      setStaffMap(sm);
      setStaffLoaded(true);
    } catch {
      setStaffLoaded(false);
    }
  }, []);

  const loadList = useCallback(async () => {
    setQueried(true);
    // v1.89.38：重新查詢後清空勾選，避免誤選已不在清單的列（仿文件頁 applySearchValues）。
    setSelectedIds(new Set());
    setLoading(true);
    try {
      const snap = await loadRefCollection("indicators");
      const list: IndicatorRow[] = snap.docs.map((d) => {
        const data = d.data();
        const groupId = typeof data.groupId === "string" ? data.groupId : "";
        const code =
          parseIndicatorDocId(d.id)?.code ??
          (typeof data.code === "string" ? data.code : d.id);
        const name = typeof data.name === "string" ? data.name : "";
        const basicThreshold =
          typeof data.basicThreshold === "number"
            ? data.basicThreshold
            : null;
        const owners: string[] = Array.isArray(data.owners)
          ? data.owners.map(String)
          : [];
        return {
          id: d.id,
          code,
          name,
          groupId,
          reviewWorkGroupId:
            typeof data.reviewWorkGroupId === "string" ? data.reviewWorkGroupId : "",
          owners,
          mainThreshold: primaryThreshold(data),
          basicThreshold,
          status: STATUSES.includes(data.status) ? data.status : "草稿",
          version: typeof data.version === "string" ? data.version : "v1.0",
          subCategory:
            typeof data.subCategory === "string" ? data.subCategory : "",
          createdDate: indicatorISODate(data.createdDate),
          lastRevisionDate: indicatorISODate(data.lastRevisionDate),
          lastReviewDate: indicatorISODate(data.lastReviewDate),
          // v1.45.0：清單列 [啟用] 按鈕只在具備啟用條件時顯示；清單已讀回整份文件，不另讀取
          canEnable: meetsEnableConditions(
            {
              groupId,
              code,
              name,
              basicThreshold: basicThreshold ?? "",
              owners,
            },
            normalizeQuestions(data.questions).questions,
            false,
          ),
        };
      });
      list.sort((a, b) => a.code.localeCompare(b.code, "zh-Hant"));
      setRows(list);
    } catch (error) {
      onAction(`讀取指標清單失敗：${toErrorMessage(error)}`);
    } finally {
      setLoading(false);
    }
  }, [onAction]);

  /** 搜尋（編號＋名稱）＋排序後的清單列 */
  const visibleRows = useMemo(() => {
    const byGroup = groupFilter
      ? rows.filter((row) => row.groupId === groupFilter)
      : rows;
    const filtered = filterIndicators(byGroup, searchKw);
    const groupNameOf = (id: string) => groupMap.get(id) || "";
    return [...filtered].sort((a, b) =>
      compareIndicatorRows(a, b, sortKey, sortDir, groupNameOf),
    );
  }, [rows, searchKw, groupFilter, sortKey, sortDir, groupMap]);

  // v1.89.51：內頁清單統計卡（指標／新增／送審中／逾期未完成，與總覽頁
  // 同口徑 countIndicatorStats；跟著組別／關鍵字篩選變動，僅顯示、不點卡篩選，
  // 內頁篩選器無狀態篩選）。
  const todayISO = new Date().toISOString().slice(0, 10);
  const innerStats = useMemo(
    () => countIndicatorStats(visibleRows, todayISO),
    [visibleRows, todayISO],
  );

  // v1.89.38：批次刪除勾選（清單無分頁，全選即全選篩選結果 visibleRows；選取以 id 為 key 存於整頁 state，換篩選條件不清空、重新查詢才清空）。
  const selectedIndicators = useMemo(
    () => rows.filter((row) => selectedIds.has(row.id)),
    [rows, selectedIds],
  );
  const allVisibleSelected =
    visibleRows.length > 0 &&
    visibleRows.every((row) => selectedIds.has(row.id));
  const someVisibleSelected = visibleRows.some((row) =>
    selectedIds.has(row.id),
  );
  const toggleSelectAllVisible = () => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (allVisibleSelected) {
        for (const row of visibleRows) next.delete(row.id);
      } else {
        for (const row of visibleRows) next.add(row.id);
      }
      return next;
    });
  };
  const toggleSelectOne = (id: string) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  useEffect(() => {
    loadMeta();
  }, [loadMeta]);

  function setField<K extends keyof IndicatorForm>(
    key: K,
    value: IndicatorForm[K],
  ) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  /** 清單負責人欄顯示：職編/遮罩姓名（v1.50.0） */
  function ownerLabel(staffId: string): string {
    const s = staffMap.get(staffId);
    return s && s.name !== staffId
      ? staffLabel(staffId, s.name)
      : staffId;
  }

  function setStep<K extends keyof TenSteps>(key: K, value: TenSteps[K]) {
    setForm((prev) => ({ ...prev, steps: { ...prev.steps, [key]: value } }));
  }

  async function checkReviewData(code: string): Promise<boolean> {
    try {
      const snap = await getDocs(
        query(
          collection(getFirebaseDb(), "reviewRecords"),
          where("indicatorId", "==", code),
          limit(1),
        ),
      );
      return !snap.empty;
    } catch {
      return false;
    }
  }

  /**
   * v1.45.0：該指標是否尚在排程中。
   * 新集合 indicatorSchedules（一列＝指標＋類別＋週期；排程頁的「刪除排程」即刪此文件）
   * 或舊集合 indicatorYearSchedules（審查總覽頁仍直接讀舊集合）任一有文件即視為排程中。
   * 查詢失敗回 false（視為未排程，不擋）。
   */
  async function checkScheduled(docId: string): Promise<boolean> {
    try {
      const db = getFirebaseDb();
      const snap = await getDocs(
        query(
          collection(db, "indicatorSchedules"),
          where("indicatorId", "==", docId),
          limit(1),
        ),
      );
      if (!snap.empty) return true;
      const legacy = await getDocs(
        query(
          collection(db, "indicatorYearSchedules"),
          where("indicatorId", "==", docId),
          limit(1),
        ),
      );
      return !legacy.empty;
    } catch {
      return false;
    }
  }

  async function openCreate() {
    setForm(emptyForm());
    setFormError("");
    setFormTab("basic");
    setHasReviewData(false);
    setWasEnableEligible(false);
    setVersions([]);
    setView({ kind: "create" });
  }

  async function openEdit(code: string): Promise<boolean> {
    setFormError("");
    setFormTab("basic");
    setEditLoading(true);
    try {
      const snap = await getDoc(doc(getFirebaseDb(), "indicators", code));
      if (!snap.exists()) {
        onAction("找不到該指標");
        setEditLoading(false);
        return false;
      }
      const data = snap.data();
      const steps = normalizeTenSteps(data.tenSteps, data.steps);
      if (
        steps.step4.subIndicators.length > 0 &&
        steps.step5.thresholds.length === 0 &&
        typeof data.threshold === "number"
      ) {
        steps.step5.thresholds = [{ name: "主閾值", value: data.threshold }];
      }
      // 閾值與步驟四「指標」一一對應：多退少補（保留既有值）
      steps.step5.thresholds = alignThresholds(
        steps.step5.thresholds,
        steps.step4.subIndicators.length,
      );
      // 固定格式：顯示層至少保留 4-1、4-2 兩列與對應閾值列
      const displaySteps = ensureTenStepsDefaultRows(steps);
      let groupId = typeof data.groupId === "string" ? data.groupId : "";
      if (!groupId && typeof data.group === "string" && data.group) {
        const found = [...groupMap.entries()].find(
          ([, name]) => name === data.group,
        );
        if (found) groupId = found[0];
      }
      // 新模板 2026-11-22：共用正規化；舊模板文件（無 auditFormVersion: 2）
      // 在此重置（開關全關、連資料一起清掉），存檔時才寫回。
      const audit = normalizeAuditFormValue(data);
      const questions = audit.questions;
      setForm({
        groupId,
        reviewWorkGroupId:
          typeof data.reviewWorkGroupId === "string" ? data.reviewWorkGroupId : "",
        code: indicatorCodeOf(snap.id),
        name: typeof data.name === "string" ? data.name : "",
        basicThreshold:
          typeof data.basicThreshold === "number" ? data.basicThreshold : "",
        owners: Array.isArray(data.owners) ? data.owners.map(String) : [],
        status: STATUSES.includes(data.status) ? data.status : "草稿",
        subCategory:
          typeof data.subCategory === "string" ? data.subCategory : "",
        createdDate: indicatorISODate(data.createdDate),
        lastRevisionDate: indicatorISODate(data.lastRevisionDate),
        lastReviewDate: indicatorISODate(data.lastReviewDate),
        steps: displaySteps,
        questions,
        auditItems: audit.auditItems,
        questionGroups: audit.questionGroups,
        useQuestionGroups: audit.useQuestionGroups,
        groupScoring: audit.groupScoring,
        requireBedNo: audit.requireBedNo,
        useAuditItem: audit.useAuditItem,
        auditItemTitle: audit.auditItemTitle,
        includeNonNurseReviewee: audit.includeNonNurseReviewee,
        nonNurseRevieweeOptions: audit.nonNurseRevieweeOptions,
        revieweeSeparateScoring: audit.revieweeSeparateScoring,
        showReviewable: audit.showReviewable,
      });
      // v1.22：記下載入時是否已符合啟用條件，供儲存後「新符合」提示判定
      setWasEnableEligible(
        meetsEnableConditions(
          {
            groupId,
            code: indicatorCodeOf(snap.id),
            name: typeof data.name === "string" ? data.name : "",
            basicThreshold:
              typeof data.basicThreshold === "number"
                ? data.basicThreshold
                : "",
            owners: Array.isArray(data.owners) ? data.owners.map(String) : [],
          },
          questions,
          false,
        ),
      );
      const locked = await checkReviewData(snap.id);
      setHasReviewData(locked);
      try {
        const vsnap = await getDocs(
          query(
            collection(getFirebaseDb(), "indicators", snap.id, "versions"),
            orderBy("createdAt", "desc"),
          ),
        );
        setVersions(
          vsnap.docs.map((v) => {
            const vd = v.data();
            const createdAt = vd.createdAt?.toDate?.();
            return {
              id: v.id,
              version: typeof vd.version === "string" ? vd.version : v.id,
              status: typeof vd.status === "string" ? vd.status : "",
              effectiveDate:
                typeof vd.effectiveDate === "string" ? vd.effectiveDate : "",
              createdBy: typeof vd.createdBy === "string" ? vd.createdBy : "",
              createdAtText: createdAt
                ? fmtDateTime(createdAt)
                : "",
            };
          }),
        );
      } catch {
        setVersions([]);
      }
      setView({ kind: "edit", id: snap.id });
      setEditLoading(false);
      return true;
    } catch (error) {
      onAction(`讀取指標失敗：${toErrorMessage(error)}`);
      setEditLoading(false);
      return false;
    }
  }

  /**
   * 離開編輯頁：從指標管理進來回總覽，否則回清單（現行行為）。
   * 儲存成功、取消、頁頂返回鈕共用。
   */
  const exitEdit = useCallback(() => {
    if (fromOverview && onBackToOverview) onBackToOverview();
    else setView({ kind: "list" });
  }, [fromOverview, onBackToOverview]);

  // 指標管理帶入：掛載時直接開啟該指標的編輯頁（只跑一次）。
  // view 已在 useState 以編輯起始，此處只負責載入資料；讀不到時
  // （指標不存在／讀取失敗）回到總覽，不留在清單頁。
  const initialEditRef = useRef(initialEditId ?? "");
  useEffect(() => {
    if (initialEditRef.current) {
      void openEdit(initialEditRef.current).then((ok) => {
        if (!ok) {
          if (fromOverview && onBackToOverview) onBackToOverview();
          else setView({ kind: "list" });
        }
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- 步驟四「指標」 / 步驟五「閾值」（兩者一一對應、同步增刪） ----
  function addSubIndicator() {
    setForm((prev) => ({
      ...prev,
      steps: {
        ...prev.steps,
        step4: {
          ...prev.steps.step4,
          subIndicators: [
            ...prev.steps.step4.subIndicators,
            { name: "", numerator: "", denominator: "" },
          ],
        },
        step5: {
          ...prev.steps.step5,
          thresholds: [
            ...prev.steps.step5.thresholds,
            { name: "", value: NaN },
          ],
        },
      },
    }));
  }

  function updateSubIndicator(index: number, patch: Partial<SubIndicator>) {
    setForm((prev) => ({
      ...prev,
      steps: {
        ...prev.steps,
        step4: {
          ...prev.steps.step4,
          subIndicators: prev.steps.step4.subIndicators.map((s, i) =>
            i === index ? { ...s, ...patch } : s,
          ),
        },
      },
    }));
  }

  function removeSubIndicator(index: number) {
    setForm((prev) => {
      // 固定格式：只剩 4-1、4-2 兩列時，刪除改為清空該列內容，不移除列
      if (prev.steps.step4.subIndicators.length <= 2) {
        return {
          ...prev,
          steps: {
            ...prev.steps,
            step4: {
              ...prev.steps.step4,
              subIndicators: prev.steps.step4.subIndicators.map((s, i) =>
                i === index
                  ? { name: "", numerator: "", denominator: "" }
                  : s,
              ),
            },
            step5: {
              ...prev.steps.step5,
              thresholds: prev.steps.step5.thresholds.map((t, i) =>
                i === index ? { name: "", value: NaN } : t,
              ),
            },
          },
        };
      }
      return {
        ...prev,
        steps: {
          ...prev.steps,
          step4: {
            ...prev.steps.step4,
            subIndicators: prev.steps.step4.subIndicators.filter(
              (_, i) => i !== index,
            ),
          },
          step5: {
            ...prev.steps.step5,
            thresholds: prev.steps.step5.thresholds.filter(
              (_, i) => i !== index,
            ),
          },
        },
      };
    });
  }

  function updateThreshold(index: number, patch: Partial<NamedThreshold>) {
    setForm((prev) => ({
      ...prev,
      steps: {
        ...prev.steps,
        step5: {
          thresholds: prev.steps.step5.thresholds.map((t, i) =>
            i === index ? { ...t, ...patch } : t,
          ),
        },
      },
    }));
  }

  /** 基本資料六欄是否皆有效（狀態「啟用」的前置條件之一） */
  function isBasicComplete(): boolean {
    return isBasicCompleteFor(
      {
        groupId: form.groupId,
        code: form.code,
        name: form.name,
        basicThreshold: form.basicThreshold,
        owners: form.owners,
      },
      view.kind === "create",
    );
  }

  /** 審核表是否至少一題（有題目文字；「啟用」的前置條件之二） */
  function hasAuditQuestion(): boolean {
    return hasAuditQuestionFor(form.questions);
  }

  /** 是否可切到「啟用」：基本資料六欄全填＋審核表至少一題 */
  function canEnable(): boolean {
    return isBasicComplete() && hasAuditQuestion();
  }

  /** 驗證表單：回傳錯誤訊息與錯誤欄位所在的頁籤（成功時訊息為空）。 */
  function validate(): { message: string; tab: FormTab | null } {
    if (!form.groupId) return { message: "請選擇分類組別", tab: "basic" };
    if (view.kind === "create" && !form.code.trim())
      return { message: "請填寫指標編號", tab: "basic" };
    if (!form.name.trim()) return { message: "請填寫指標名稱", tab: "basic" };
    const thErr = validateBasicThreshold(form.basicThreshold);
    if (thErr) return { message: thErr, tab: "basic" };
    if (form.owners.length === 0)
      return { message: "請選擇至少一位負責人", tab: "basic" };
    // 10 Steps：固定格式。整表全空可略過（草稿建立後補填）；有填寫時
    // 不是全有、就是全空——除子指標 2（4-2＋閾值 2）可以全空略過外，
    // 其餘項目（步驟 1、2、3、4 標準依據、4-1、閾值 1、步驟 6 四欄、
    // 步驟 7、8、9、10）都要有，缺了要擋下；子指標 2 以上任一欄
    // 有填就缺一不可（名稱、分子、分母、閾值）。
    if (hasTenStepsContent(form.steps)) {
      const missingSteps: string[] = [];
      if (!form.steps.step1.trim()) missingSteps.push("步驟 1 負責單位");
      if (!form.steps.step2.trim()) missingSteps.push("步驟 2 照護範圍");
      if (!form.steps.step3.trim()) missingSteps.push("步驟 3 照護面");
      if (!form.steps.step4.basis.trim()) missingSteps.push("步驟 4 標準依據");
      if (!form.steps.step6.caseCount.trim()) missingSteps.push("步驟 6 個案數");
      if (!form.steps.step6.auditors.trim()) missingSteps.push("步驟 6 審核人員");
      if (!form.steps.step6.auditDate.trim()) missingSteps.push("步驟 6 審核日期");
      if (!form.steps.step6.auditMethod.trim()) missingSteps.push("步驟 6 審核方式");
      if (!form.steps.step7.trim()) missingSteps.push("步驟 7 評值");
      if (!form.steps.step8.trim()) missingSteps.push("步驟 8 採取行動");
      if (!form.steps.step9.trim()) missingSteps.push("步驟 9 評估活動之有效性");
      if (!form.steps.step10.trim()) missingSteps.push("步驟 10 溝通");
      if (missingSteps.length > 0)
        return { message: `10 steps 缺少：${missingSteps.join("、")}`, tab: "steps" };
      const subs = form.steps.step4.subIndicators;
      const ths = form.steps.step5.thresholds;
      for (let i = 0; i < subs.length; i++) {
        const sub = subs[i];
        const v = ths[i]?.value;
        const thFilled = typeof v === "number" && Number.isFinite(v);
        const filled =
          (sub.name.trim() ? 1 : 0) +
          (sub.numerator.trim() ? 1 : 0) +
          (sub.denominator.trim() ? 1 : 0) +
          (thFilled ? 1 : 0);
        if (i > 0 && filled === 0) continue;
        const missing: string[] = [];
        if (!sub.name.trim()) missing.push("名稱");
        if (!sub.numerator.trim()) missing.push("分子");
        if (!sub.denominator.trim()) missing.push("分母");
        if (!thFilled) missing.push("閾值");
        if (missing.length > 0)
          return {
            message: `10 steps 子指標 ${i + 1}（4-${i + 1}）缺少：${missing.join("、")}`,
            tab: "steps",
          };
        if (!Number.isInteger(v) || v < 1 || v > 100)
          return {
            message: `10 steps 閾值 ${i + 1} 須為 1–100 的整數`,
            tab: "steps",
          };
      }
      if (subs.length === 0)
        return {
          message: "10 steps 至少要有子指標 1（4-1 名稱／分子／分母）與閾值 1",
          tab: "steps",
        };
    }
    for (const [i, q] of form.questions.entries()) {
      const where =
        form.useQuestionGroups && q.groupName
          ? `第 ${i + 1} 題（${q.groupName}）`
          : `第 ${i + 1} 題`;
      if (!q.itemText.trim())
        return { message: `${where}尚未填寫指標項目`, tab: "audit" };
    }
    if (form.useAuditItem) {
      if (!form.auditItemTitle.trim())
        return { message: "審查項目已開啟，請填寫題目名稱", tab: "audit" };
      if (form.auditItems.length === 0)
        return { message: "審查項目已開啟，請至少設定一個選項", tab: "audit" };
    }
    if (
      form.includeNonNurseReviewee &&
      form.nonNurseRevieweeOptions.length === 0
    )
      return {
        message: "受審者含非護理師已開啟，請至少設定一個受審者類別",
        tab: "audit",
      };
    if (form.status === "啟用" && !canEnable())
      return {
        message: "啟用前需完成基本資料（六欄）與審核表（至少一題）",
        tab: "basic",
      };
    return { message: "", tab: null };
  }

  /** 單筆匯出：下載該指標的 4 表 Excel，檔名「組別_編號_指標名稱.xlsx」；修改後可再匯入（取代）。 */
  async function handleExportSingle() {
    if (!form.code.trim() || !form.name.trim()) {
      showFormError("請先填寫指標編號與指標名稱再匯出");
      return;
    }
    const groupName = groupMap.get(form.groupId) ?? form.groupId;
    try {
      const fmt = await downloadWorkbook(
        buildIndicatorExportSheets({
          groupName,
          code: form.code.trim(),
          name: form.name.trim(),
          threshold: form.basicThreshold,
          owners: form.owners,
          subCategory: form.subCategory,
          createdDate: form.createdDate,
          lastRevisionDate: form.lastRevisionDate,
          lastReviewDate: form.lastReviewDate,
          tenSteps: form.steps,
          audit: {
            questions: form.questions,
            auditItems: form.auditItems,
            questionGroups: form.questionGroups,
            useQuestionGroups: form.useQuestionGroups,
            groupScoring: form.groupScoring,
            requireBedNo: form.requireBedNo,
            useAuditItem: form.useAuditItem,
            auditItemTitle: form.auditItemTitle,
            includeNonNurseReviewee: form.includeNonNurseReviewee,
            nonNurseRevieweeOptions: form.nonNurseRevieweeOptions,
            revieweeSeparateScoring: form.revieweeSeparateScoring,
            showReviewable: form.showReviewable,
          },
        }),
        indicatorExportFileName(groupName, form.code.trim(), form.name.trim()),
      );
      if (fmt === "csv") onAction("Excel 元件載入失敗，已改下載 CSV 匯出檔");
      else
        onAction(
          `已匯出 ${indicatorExportFileName(groupName, form.code.trim(), form.name.trim())}.xlsx`,
        );
    } catch (error) {
      onAction(`匯出失敗：${toErrorMessage(error)}`);
    }
  }

  async function handleSave() {
    const validation = validate();
    if (validation.message) {
      // 錯誤欄位若不在目前頁籤，先自動切到該頁籤再顯示錯誤
      if (validation.tab && validation.tab !== formTab)
        setFormTab(validation.tab);
      showFormError(validation.message);
      return;
    }
    if (!user) {
      showFormError("請先登入");
      return;
    }
    setFormError("");
    setSaving(true);
    try {
      const db = getFirebaseDb();
      // 閾值與步驟四「指標」一一對應：名稱取自指標名稱
      //（v1.17 起 10 Steps 取消必填；非有限值正規化為 0，避免寫入 NaN）
      // 子指標與閾值成對過濾：固定格式的空列不存入，只存有效的組
      const effectivePairs = form.steps.step4.subIndicators
        .map((sub, i) => ({
          sub,
          value: form.steps.step5.thresholds[i]?.value,
        }))
        .filter(
          ({ sub, value }) =>
            sub.name.trim() !== "" ||
            sub.numerator.trim() !== "" ||
            sub.denominator.trim() !== "" ||
            (typeof value === "number" && Number.isFinite(value)),
        );
      const thresholds = effectivePairs.map(({ sub, value }) => ({
        name: sub.name.trim(),
        value: typeof value === "number" && Number.isFinite(value) ? value : 0,
      }));
      const steps: TenSteps = {
        step1: form.steps.step1.trim(),
        step2: form.steps.step2.trim(),
        step3: form.steps.step3.trim(),
        step4: {
          basis: form.steps.step4.basis.trim(),
          subIndicators: effectivePairs.map(({ sub }) => ({
            name: sub.name.trim(),
            numerator: sub.numerator.trim(),
            denominator: sub.denominator.trim(),
          })),
        },
        step5: { thresholds },
        step6: {
          caseCount: form.steps.step6.caseCount.trim(),
          auditors: form.steps.step6.auditors.trim(),
          auditDate: form.steps.step6.auditDate.trim(),
          auditMethod: form.steps.step6.auditMethod.trim(),
        },
        step7: form.steps.step7.trim(),
        step8: form.steps.step8.trim(),
        step9: form.steps.step9.trim(),
        step10: form.steps.step10.trim(),
      };
      // v1.22：分組資訊一律保存（分組開關關閉僅隱藏顯示，不刪除資料）
      const questions = form.questions.map((q, i) => ({
        id: q.id,
        itemText: q.itemText.trim(),
        optionSet: q.optionSet,
        guidance: q.guidance.trim(),
        commonErrors: (q.commonErrors ?? [])
          .map((item) => item.trim())
          .filter(Boolean),
        groupId: q.groupId,
        groupName: q.groupName.trim(),
        order: i,
      }));
      const questionGroups = [...form.questionGroups]
        .sort((a, b) => a.order - b.order)
        .map((g, i) => ({
          id: g.id,
          name: g.name.trim() || `分組 ${i + 1}`,
          order: i,
        }));
      // v1.17：頂層 threshold 改寫基本資料閾值（必填，驗證已確保為數字）
      const basicThreshold =
        typeof form.basicThreshold === "number" ? form.basicThreshold : 0;
      // 新模板 2026-11-22：審查項目開關關掉時選項清單一起清掉；存檔一律寫入模板版本。
      const savedAuditItems = form.useAuditItem
        ? form.auditItems.map((item) => item.trim()).filter(Boolean)
        : [];
      const savedAuditItemTitle = form.useAuditItem
        ? form.auditItemTitle.trim()
        : "";
      const savedNonNurseOptions = form.includeNonNurseReviewee
        ? form.nonNurseRevieweeOptions.map((item) => item.trim()).filter(Boolean)
        : [...DEFAULT_NON_NURSE_REVIEWEE_OPTIONS];
      const base = {
        name: form.name.trim(),
        groupId: form.groupId,
        reviewWorkGroupId: form.reviewWorkGroupId,
        owners: form.owners,
        threshold: basicThreshold,
        basicThreshold,
        status: form.status,
        subCategory: form.subCategory,
        createdDate: form.createdDate,
        lastRevisionDate: form.lastRevisionDate,
        lastReviewDate: form.lastReviewDate,
        tenSteps: steps,
        questions,
        auditItems: savedAuditItems,
        questionGroups,
        useQuestionGroups: form.useQuestionGroups,
        groupScoring: form.groupScoring,
        requireBedNo: form.requireBedNo,
        useAuditItem: form.useAuditItem,
        auditItemTitle: savedAuditItemTitle,
        includeNonNurseReviewee: form.includeNonNurseReviewee,
        nonNurseRevieweeOptions: savedNonNurseOptions,
        revieweeSeparateScoring: form.revieweeSeparateScoring,
        showReviewable: form.showReviewable,
        auditFormVersion: AUDIT_FORM_VERSION,
        updatedAt: serverTimestamp(),
        updatedBy: user.staffId,
      };

      let savedDocId = "";
      // v1.89.61，Q4 A：新建草稿儲存後直開制定審查表提案（只在本次為新建
      // 草稿、且未被 v1.22 啟用提示直接改為啟用時成立；編輯不觸發）。
      let autoProposeCreate = false;
      if (view.kind === "create") {
        const code = form.code.trim();
        // v1.21：文件 ID＝`${groupId}__${code}`；code 另存欄位供顯示
        const docId = indicatorDocId(form.groupId, code);
        savedDocId = docId;
        const ref = doc(db, "indicators", docId);
        const exists = await getDoc(ref);
        if (exists.exists()) {
          setFormTab("basic");
          showFormError(`指標編號 ${code} 在此組別已存在`);
          setSaving(false);
          return;
        }
        await setDoc(ref, {
          ...base,
          code,
          version: "v1.0",
          hasReviewData: false,
          createdAt: serverTimestamp(),
          createdBy: user.staffId,
        });
        await setDoc(doc(db, "indicators", docId, "versions", "v1.0"), {
          version: "v1.0",
          status: form.status,
          threshold: basicThreshold,
          tenSteps: steps,
          questions,
          auditItems: savedAuditItems,
          questionGroups,
          useQuestionGroups: form.useQuestionGroups,
          groupScoring: form.groupScoring,
          useAuditItem: form.useAuditItem,
          auditItemTitle: savedAuditItemTitle,
          includeNonNurseReviewee: form.includeNonNurseReviewee,
          nonNurseRevieweeOptions: savedNonNurseOptions,
          revieweeSeparateScoring: form.revieweeSeparateScoring,
          showReviewable: form.showReviewable,
          auditFormVersion: AUDIT_FORM_VERSION,
          effectiveDate: new Date().toISOString().slice(0, 10),
          note: "初版",
          createdAt: serverTimestamp(),
          createdBy: user.staffId,
        });
        onAction(`已新增指標 ${code}`);
        logAudit(db, {
          actor: user.staffId,
          actorName: user.name,
          action: "建立指標",
          targetType: "indicator",
          targetId: docId,
          detail: form.name.trim(),
        });
        // v1.89.61，Q4 A：新建草稿儲存成功——下一步直開制定審查表提案，
        // 草稿不只建完就不見了；狀態非草稿（建立時已選啟用）不直開。
        autoProposeCreate = form.status === "草稿";
      } else {
        const docId = view.kind === "edit" ? view.id : "";
        if (!docId) {
          showFormError("狀態異常，請重新開啟編輯");
          setSaving(false);
          return;
        }
        savedDocId = docId;
        // 第 3 期：計分變更等同改版——即使無審查資料，改動計分開關也要建
        // 新版，不可直接覆蓋舊版計分；舊結果不追溯改寫。
        // 修訂送審附新舊 diff：比對舊版快照全文（題目＋計分），審查人
        // （此處為編輯者確認對話框）看得到 diff 才生效；快照不存在時
        // 明確註明無法比對，不靜默存檔。
        const current = rows.find((r) => r.id === docId);
        const currentVersion = current?.version ?? "v1.0";
        const newScoring = {
          useQuestionGroups: form.useQuestionGroups,
          groupScoring: form.groupScoring,
          revieweeSeparateScoring: form.revieweeSeparateScoring,
        };
        let scoringChanged = false;
        let oldSnapshotData: Record<string, unknown> | null = null;
        try {
          const currentSnap = await getDoc(doc(db, "indicators", docId));
          if (currentSnap.exists()) {
            scoringChanged = isScoringChange(
              normalizeAuditFormValue(currentSnap.data() as Record<string, unknown>),
              newScoring,
            );
          }
          const vsnap = await getDoc(doc(db, "indicators", docId, "versions", currentVersion));
          if (vsnap.exists()) oldSnapshotData = vsnap.data() as Record<string, unknown>;
        } catch {
          /* 舊版讀不到就不擋儲存，diff 註明無法比對 */
        }
        const needsNewVersion = hasReviewData || scoringChanged;
        if (needsNewVersion) {
          let diffLines: string[] = [];
          if (oldSnapshotData) {
            const oldAudit = normalizeAuditFormValue(oldSnapshotData);
            diffLines = buildQuestionDiffSummary(diffAuditQuestions(oldAudit.questions, questions));
            const scoringFields = changedScoringFields(oldAudit, newScoring);
            if (scoringFields.length > 0) {
              diffLines.unshift(`計分變更：${scoringFields.join("、")}（計分變更等同改版）`);
            }
            if (diffLines.length === 0) diffLines = ["本次修訂無題目／計分變動。"];
          } else {
            diffLines = [`舊版 ${currentVersion} 的快照不存在，無法比對新舊題目。`];
          }
          const reason = hasReviewData
            ? "此指標已有審查資料（含草稿），依版本控管規則將以新版本儲存，原版本保留。"
            : "本次修訂改動計分方式（計分變更等同改版），依版本凍結規則將以新版本儲存，原版本保留。";
          const ok = window.confirm(
            `${reason}\n\n新舊題目 diff：\n${diffLines.map((line) => `• ${line}`).join("\n")}\n\n確定繼續？`,
          );
          if (!ok) {
            setSaving(false);
            return;
          }
          const newVersion = nextVersion(currentVersion);
          await setDoc(doc(db, "indicators", docId, "versions", newVersion), {
            version: newVersion,
            previousVersion: currentVersion,
            status: form.status,
            threshold: basicThreshold,
            tenSteps: steps,
            questions,
            auditItems: savedAuditItems,
            // 第 3 期補漏：手動編輯路徑先前未寫 questionGroups／groupScoring，
            // 與新建／批次路徑不一致；凍結快照須含完整題目與計分設定，補上。
            questionGroups,
            useQuestionGroups: form.useQuestionGroups,
            groupScoring: form.groupScoring,
            useAuditItem: form.useAuditItem,
            auditItemTitle: savedAuditItemTitle,
            includeNonNurseReviewee: form.includeNonNurseReviewee,
            nonNurseRevieweeOptions: savedNonNurseOptions,
            revieweeSeparateScoring: form.revieweeSeparateScoring,
            showReviewable: form.showReviewable,
            auditFormVersion: AUDIT_FORM_VERSION,
            effectiveDate: new Date().toISOString().slice(0, 10),
            diffSummary: diffLines,
            scoringChanged,
            note: scoringChanged && !hasReviewData ? "計分變更，以新版本儲存" : "審查資料鎖定後修訂",
            createdAt: serverTimestamp(),
            createdBy: user.staffId,
          });
          await updateDoc(doc(db, "indicators", docId), {
            ...base,
            version: newVersion,
            hasReviewData: true,
          });
          onAction(`已儲存為新版本 ${newVersion}`);
          logAudit(db, {
            actor: user.staffId,
            actorName: user.name,
            action: "編輯指標",
            targetType: "indicator",
            targetId: docId,
            detail: `新版本 ${newVersion}：${form.name.trim()}；diff：${diffLines.join("｜")}`,
          });
        } else {
          await updateDoc(doc(db, "indicators", docId), base);
          onAction("已儲存指標修改");
          logAudit(db, {
            actor: user.staffId,
            actorName: user.name,
            action: "編輯指標",
            targetType: "indicator",
            targetId: docId,
            detail: form.name.trim(),
          });
        }
      }
      // v1.22：儲存後自動提示啟用（僅單筆表單）——僅在「新符合」啟用條件
      // （儲存前不符合、儲存後符合）且狀態非「啟用」時提示一次；已符合者
      // 再次儲存不再提示。
      const nowEligible = canEnable();
      if (!wasEnableEligible && nowEligible && form.status !== "啟用") {
        const ok = window.confirm(
          "基本資料與審核表皆已完成，是否將此指標設為啟用？",
        );
        if (ok && savedDocId) {
          await updateDoc(doc(db, "indicators", savedDocId), {
            status: "啟用",
            updatedAt: serverTimestamp(),
            updatedBy: user.staffId,
          });
          // v1.89.61：已直接改為啟用，不再直開制定提案（制定限草稿）。
          autoProposeCreate = false;
          logAudit(db, {
            actor: user.staffId,
            actorName: user.name,
            action: "啟用指標",
            targetType: "indicator",
            targetId: savedDocId,
            detail: form.name.trim(),
          });
          onAction(`已將指標 ${form.code.trim()} 設為啟用`);
        }
      }
      setWasEnableEligible(nowEligible);
      // v1.89.61，Q4 A：從指標管理新建草稿儲存後，回總覽並直開制定審查表
      // 提案 Modal（送出建案後自動導向 wizard）；其餘情況照現行返回。
      if (autoProposeCreate && savedDocId && fromOverview && onProposeCreateReview) {
        onProposeCreateReview(savedDocId);
      } else if (fromOverview && onBackToOverview) {
        onBackToOverview();
      } else {
        setView({ kind: "list" });
        await loadList();
      }
    } catch (error) {
      showFormError(`儲存失敗：${toErrorMessage(error)}`);
    } finally {
      setSaving(false);
    }
  }

  /** v1.45.0：清單列 [啟用]。點擊時重驗啟用條件（防資料已變），符合才寫入。 */
  async function handleEnable(docId: string) {
    if (!user) return;
    try {
      const snap = await getDoc(doc(getFirebaseDb(), "indicators", docId));
      if (!snap.exists()) {
        onAction("找不到該指標");
        return;
      }
      const data = snap.data();
      const eligible = meetsEnableConditions(
        {
          groupId: typeof data.groupId === "string" ? data.groupId : "",
          code: indicatorCodeOf(snap.id),
          name: typeof data.name === "string" ? data.name : "",
          basicThreshold:
            typeof data.basicThreshold === "number"
              ? data.basicThreshold
              : "",
          owners: Array.isArray(data.owners) ? data.owners.map(String) : [],
        },
        normalizeQuestions(data.questions).questions,
        false,
      );
      if (!eligible) {
        onAction("此指標尚未完成基本資料與審核表，無法啟用");
        return;
      }
      await updateDoc(doc(getFirebaseDb(), "indicators", docId), {
        status: "啟用",
        updatedAt: serverTimestamp(),
        updatedBy: user.staffId,
      });
      onAction(`指標 ${indicatorCodeOf(docId)} 已啟用`);
      logAudit(getFirebaseDb(), {
        actor: user.staffId,
        actorName: user.name,
        action: "啟用指標",
        targetType: "indicator",
        targetId: docId,
      });
      await loadList();
    } catch (error) {
      onAction(`啟用失敗：${toErrorMessage(error)}`);
    }
  }

  async function handleDeactivate(docId: string) {
    if (!user) return;
    // v1.45.0：停用不再被審查資料擋（有資料但未列排程者可停用）；改擋「排程中」
    const scheduled = await checkScheduled(docId);
    if (scheduled) {
      onAction("此指標尚在排程中，請先停止排程才能停用");
      return;
    }
    const code = indicatorCodeOf(docId);
    const ok = window.confirm(
      `確定將指標 ${code} 設為停用？（僅標記停用，不會刪除資料）`,
    );
    if (!ok) return;
    try {
      await updateDoc(doc(getFirebaseDb(), "indicators", docId), {
        status: "停用",
        updatedAt: serverTimestamp(),
        updatedBy: user.staffId,
      });
      onAction(`指標 ${code} 已停用`);
      logAudit(getFirebaseDb(), {
        actor: user.staffId,
        actorName: user.name,
        action: "停用指標",
        targetType: "indicator",
        targetId: docId,
      });
      await loadList();
    } catch (error) {
      onAction(`停用失敗：${toErrorMessage(error)}`);
    }
  }

  /** v1.45.0：清單列 [刪除]。已有已審紀錄（reviewRecords）者擋下；無紀錄者確認後刪主檔＋版本子集合（寫入走 src/lib/indicators.ts deleteIndicator，與批次刪除共用）。 */
  async function handleDelete(docId: string) {
    if (!user) return;
    const code = indicatorCodeOf(docId);
    const hasData = await checkReviewData(docId);
    if (hasData) {
      onAction("此指標已有審查資料，無法刪除");
      return;
    }
    const ok = window.confirm(
      `確定刪除指標 ${code}？（將一併刪除版本紀錄，此操作無法復原）`,
    );
    if (!ok) return;
    try {
      await deleteIndicator(
        { id: docId, code },
        { id: user.staffId, name: user.name },
        "刪除指標",
      );
      onAction(`指標 ${code} 已刪除`);
      await loadList();
    } catch (error) {
      onAction(`刪除失敗：${toErrorMessage(error)}`);
    }
  }

  // v1.89.38：批次刪除（仿文件管理 v1.89.30：開 Modal 前逐筆預查審查資料，Modal 內輸入「刪除」二字確認）。
  const openBatchDelete = async () => {
    if (selectedIndicators.length === 0 || batchBusy) return;
    setBatchDeleteText("");
    setBatchDeleteError(null);
    const checks = new Map<string, boolean>();
    for (const row of selectedIndicators) {
      checks.set(row.id, await checkReviewData(row.id));
    }
    setBatchReviewData(checks);
    setBatchDeleteOpen(true);
  };

  const confirmBatchDelete = async () => {
    if (!user || !isIndicatorBatchDeleteConfirmed(batchDeleteText)) return;
    const { deletable, blocked } = planBatchDeleteIndicators(
      selectedIndicators,
      batchReviewData,
    );
    if (deletable.length === 0) {
      onAction("所選指標皆不可刪除（送審中或已有審查資料）。");
      return;
    }
    setBatchBusy(true);
    // deletedIds 須宣告在 try 外：逐筆 await 迴圈第 N 筆拋錯即中斷，
    // 前面的已提交；catch 內要拿它回報已刪筆數、刷新清單、清空選取，
    // 不可像舊版在 try 內宣告、catch 直接丟棄。
    const deletedIds: string[] = [];
    try {
      for (const item of deletable) {
        await deleteIndicator(
          item,
          { id: user.staffId, name: user.name },
          "批次刪除指標",
        );
        deletedIds.push(item.id);
      }
      setSelectedIds(new Set());
      setBatchDeleteOpen(false);
      setBatchDeleteError(null);
      setBatchDeleteText("");
      onAction(
        `批次刪除完成：刪除 ${deletedIds.length} 筆${blocked.length > 0 ? `，略過 ${blocked.length} 筆（送審中或已有審查資料）` : ""}（刪除後無法復原，稽核已寫入 auditLogs）`,
      );
      await loadList();
    } catch (error) {
      const message = batchDeletePartialFailureMessage(
        deletable,
        deletedIds,
        toErrorMessage(error),
      );
      // 中途失敗：已刪者已提交，重新查詢刷新清單（loadList 會清空選取、
      // 內部 catch 讀取失敗）；Modal 保持開啟、錯誤持久顯示於 Modal 內
      // （不要只靠 2.6 秒 toast）；輸入框保留「刪除」，可直接重試其餘未刪者。
      setBatchDeleteError(message);
      onAction(message);
      await loadList();
      // loadList 清空全部選取；把未刪者（失敗筆＋其後）恢復勾選，
      // Modal 內仍列出可刪除筆數、可直接重試，已刪者不再出現。
      setSelectedIds(
        new Set(deletable.slice(deletedIds.length).map((item) => item.id)),
      );
    } finally {
      setBatchBusy(false);
    }
  };

  // v1.89.50：批次審閱——所選指標的審閱日期一次寫入指定日期（標記為已審閱）。
  const confirmBatchReview = async () => {
    if (!user || !canBatchReview || selectedIndicators.length === 0 || !batchReviewDate || batchBusy) return;
    setBatchBusy(true);
    try {
      const db = getFirebaseDb();
      for (const item of selectedIndicators) {
        await updateDoc(doc(db, "indicators", item.id), { lastReviewDate: batchReviewDate });
      }
      logAudit(db, {
        actor: user.staffId,
        actorName: user.name,
        action: "批次審閱指標",
        targetType: "indicator",
        targetId: selectedIndicators.map((item) => item.id).join("、"),
        detail: `審閱日期寫入 ${batchReviewDate}（${selectedIndicators.length} 筆）`,
      });
      const count = selectedIndicators.length;
      setSelectedIds(new Set());
      setBatchReviewOpen(false);
      onAction(`批次審閱完成：${count} 筆審閱日期已更新為 ${batchReviewDate}`);
      await loadList();
    } catch (error) {
      onAction(`批次審閱失敗：${toErrorMessage(error)}`);
    } finally {
      setBatchBusy(false);
    }
  };

  const isEditing = view.kind === "edit";
  // v1.89.61，Q4 A：提出制定與總覽頁同一寫入權限（管理員或品管組執行幹事）。
  const canProposeReview =
    isAdmin || (user?.roles ?? []).includes("品管組執行幹事");
  // v1.89.70（規格 6）：批次完成審閱的執行者為品管組內執行幹事級以上
  // （執行幹事、副召集人、召集人）或管理員。
  const canBatchReview = canBatchCompleteReview({
    roles: user?.roles ?? [],
    title: user?.title ?? "",
    isAdmin,
  });

  return (
    <>
      <PageHeading
        page="indicators"
        action={
          view.kind !== "list" ? (
            <button
              className="button button-outline"
              onClick={exitEdit}
            >
              <X size={15} />
              {fromOverview ? "返回指標管理" : "返回清單"}
            </button>
          ) : (
            // v1.89.50：與文件管理同一版式——右上 [+新增][+批次新增][設定]。
            <span className="heading-actions">
              {fromOverview && (
                <button
                  className="button button-outline"
                  onClick={exitEdit}
                >
                  <X size={15} />
                  返回指標管理
                </button>
              )}
              <button className="button button-primary" onClick={openCreate}>
                <Plus size={16} />
                新增指標
              </button>
              <button
                className="button button-outline"
                onClick={() => setBatchOpen(true)}
              >
                <Plus size={16} />
                批次新增
              </button>
              {isAdmin && (
                <button className="button button-outline" onClick={() => onGoToIndicatorSettings?.()}>
                  <Settings size={16} />
                  設定
                </button>
              )}
            </span>
          )
        }
      />

      {view.kind === "list" && (
        <FilterPanel
          actions={
            (groupFilter || searchKw) && (
              <button
                type="button"
                className="button button-outline"
                onClick={() => {
                  setGroupFilter("");
                  setSearchKw("");
                }}
              >
                清除篩選
              </button>
            )
          }
        >
          <FormSelect
            label="組別"
            value={groupFilter}
            aria-label="依組別篩選"
            onChange={(e) => setGroupFilter(e.target.value)}
          >
            <option value="">全部組別</option>
            {[...groupMap.entries()]
              .sort((a, b) => a[1].localeCompare(b[1], "zh-Hant"))
              .map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
          </FormSelect>
          <FilterSearchField
            label="指標關鍵字"
            placeholder="搜尋指標名稱或編號"
            value={searchKw}
            onChange={setSearchKw}
            onSearch={() => void loadList()}
            disabled={loading}
          />
        </FilterPanel>
      )}

      {/* v1.89.51：統計結果（篩選器 → 統計 → 清單，三頁一致；與總覽頁同口徑）。 */}
      {view.kind === "list" && queried && (
        <div className="doc-stats" aria-label="指標統計">
          {([
            { key: "total", label: "指標", count: innerStats.total },
            { key: "draft", label: "新增", count: innerStats.draft },
            { key: "inReview", label: "送審中", count: innerStats.inReview },
            { key: "overdue", label: "逾期未完成", count: innerStats.overdue },
          ] as const).map((card) => (
            <div key={card.key} className="doc-stat">
              <strong>{card.count}</strong>
              <span>{card.label}</span>
            </div>
          ))}
        </div>
      )}

      {/* v1.89.38：批次刪除列（勾選後可批次刪除；仿文件管理 v1.89.30 批次處理列）。 */}
      {view.kind === "list" && queried && (
        <div className="doc-batch-bar">
          <span>已選取 {selectedIds.size} 筆</span>
          <button type="button" className="button button-outline button-sm" disabled={selectedIds.size === 0 || batchBusy || !canBatchReview} onClick={() => setBatchReviewOpen(true)} title={canBatchReview ? "" : "批次審閱須由品管組內執行幹事級以上人員執行"}>批次審閱</button>
          <button type="button" className="button button-danger button-sm" disabled={selectedIds.size === 0 || batchBusy} onClick={() => void openBatchDelete()}>批次刪除</button>
          {selectedIds.size === 0 && <small className="muted-text">請先勾選要刪除的指標。</small>}
        </div>
      )}

      {view.kind === "list" ? (
        !queried ? (
          <EmptyState
            title="請先查詢"
            description="設定篩選條件後，按上方「查詢」載入指標清單。"
          />
        ) : loading ? (
          <section className="panel">
            <p className="settings-note">讀取中…</p>
          </section>
        ) : rows.length === 0 ? (
          <EmptyState
            title="尚無指標"
            description="使用上方篩選區的「新增指標」建立第一支指標，分類組別、編號、名稱、負責人與閾值為必填。"
          />
        ) : (
          <>
            <p className="doc-counter-line" role="status">
              顯示 {visibleRows.length} 筆 · 已選取 {selectedIds.size} 筆
            </p>
          <ListPanel
            title="指標清單"
            count={visibleRows.length}
          >
              <table className="permission-table has-select">
                <thead>
                  <tr>
                    {/* v1.89.38：批次刪除勾選欄（全選＝全選篩選結果）。 */}
                    <th className="doc-col-select">
                      <input
                        type="checkbox"
                        checked={allVisibleSelected}
                        ref={(el) => { if (el) el.indeterminate = someVisibleSelected && !allVisibleSelected; }}
                        onChange={toggleSelectAllVisible}
                        aria-label="全選篩選結果"
                        title="全選篩選結果"
                      />
                    </th>
                    {compact ? (
                      <>
                        <SortableTh label="組別" sortKey="group" sort={tableSort} onSort={toggleSort} />
                        <SortableTh label="編號／指標名稱" sortKey="code" sort={tableSort} onSort={toggleSort} />
                      </>
                    ) : (
                      <>
                        <SortableTh label="編號" sortKey="code" sort={tableSort} onSort={toggleSort} />
                        <SortableTh label="指標名稱" sortKey="name" sort={tableSort} onSort={toggleSort} />
                        <SortableTh label="組別" sortKey="group" sort={tableSort} onSort={toggleSort} />
                        <th>負責人</th>
                        {/* v1.89.34：自帶清單加制定／修訂／審閱三欄（缺值顯示「—」，與總覽頁一致；窄版 compact 維持精簡欄位）。 */}
                        <th>制定日期</th>
                        <th>修訂日期</th>
                        <th>審閱日期</th>
                      </>
                    )}
                    <SortableTh label="閾值" sortKey="threshold" sort={tableSort} onSort={toggleSort} />
                    <SortableTh label="狀態" sortKey="status" sort={tableSort} onSort={toggleSort} />
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.length === 0 ? (
                    <tr>
                      <td colSpan={compact ? 5 : 11} className="muted-text">
                        沒有符合篩選條件的指標
                      </td>
                    </tr>
                  ) : (
                    visibleRows.map((row) => (
                      <tr key={row.id}>
                        {/* v1.89.38：批次刪除勾選。 */}
                        <td className="doc-col-select" onClick={(event) => event.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={selectedIds.has(row.id)}
                            onChange={() => toggleSelectOne(row.id)}
                            aria-label={`選取 ${row.code || row.name || "指標"}`}
                          />
                        </td>
                        {compact ? (
                          <>
                            <td>{groupMap.get(row.groupId) || "—"}</td>
                            <td>
                              <div>
                                <b>{row.code}</b>
                              </div>
                              <div>{row.name}</div>
                            </td>
                          </>
                        ) : (
                          <>
                            <td>
                              <b>{row.code}</b>
                            </td>
                            <td>{row.name}</td>
                            <td>{groupMap.get(row.groupId) || "—"}</td>
                            <td>
                              {row.owners.length > 0
                                ? row.owners.map(ownerLabel).join("、")
                                : "—"}
                            </td>
                            <td>{row.createdDate || "—"}</td>
                            <td>{row.lastRevisionDate || "—"}</td>
                            <td>{row.lastReviewDate || "—"}</td>
                          </>
                        )}
                        <td>
                          {displayThreshold(
                            row.basicThreshold,
                            row.mainThreshold,
                          )}
                          %
                        </td>
                        <td>
                          <span
                            className={`status-pill ${STATUS_PILL[row.status]}`}
                          >
                            {row.status}
                          </span>
                        </td>
                        <td>
                          <div className={compact ? "row-actions row-actions-vertical" : undefined}>
                          {/* v1.89.62：操作收進 RowActionMenu 下拉（與總覽頁同一元件；
                              選單＋遮罩 portal 到 body，不再被 sticky 操作欄裁切／蓋住）。
                              四項與舊文字按鈕一致，依狀態與 canEnable 決定 disabled：
                              草稿／送審／核准／退回／停用：啟用（僅具備啟用條件時可用）＋刪除；
                              啟用：停用；啟用中啟用與刪除改為 disabled（須先停用才能刪）。
                              無 canEdit 門檻（沿用總覽頁做法）。審查表入口不放內頁下拉，
                              留在總覽頁操作選單與編輯表單的「提出制定審查表」按鈕。 */}
                          <RowActionMenu
                            items={[
                              {
                                label: "編輯",
                                onSelect: () => openEdit(row.id),
                              },
                              {
                                label: "啟用",
                                disabled: row.status === "啟用" || !row.canEnable,
                                title:
                                  row.status === "啟用"
                                    ? "此指標已啟用"
                                    : row.canEnable
                                      ? ""
                                      : "此指標尚未完成基本資料與審核表，無法啟用",
                                onSelect: () => handleEnable(row.id),
                              },
                              {
                                label: "停用",
                                disabled: row.status !== "啟用",
                                title: row.status === "啟用" ? "" : "僅啟用狀態可停用",
                                onSelect: () => handleDeactivate(row.id),
                              },
                              {
                                label: "刪除",
                                danger: true,
                                disabled: row.status === "啟用",
                                title: row.status === "啟用" ? "啟用中須先停用才能刪除" : "",
                                onSelect: () => handleDelete(row.id),
                              },
                            ]}
                          />
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
          </ListPanel>
          </>
        )
      ) : editLoading ? (
        <section className="panel">
          <LoadingState label="載入指標資料中…" />
        </section>
      ) : (
        <section className="panel data-panel indicator-form">
          <SectionTitle
            title={isEditing ? `編輯指標 ${form.code}` : "新增指標"}
            note={
              isEditing && hasReviewData
                ? "此指標已有審查資料，儲存時將自動產生新版本"
                : undefined
            }
          />
          {formError && (
            <div
              className="login-error"
              ref={formErrorRef}
              aria-live="assertive"
            >
              {formError}
            </div>
          )}

          <div className="tabs" style={{ marginBottom: 12 }}>
            <button
              type="button"
              className={`tab${formTab === "basic" ? " active" : ""}`}
              onClick={() => setFormTab("basic")}
            >
              指標基本資料
            </button>
            <button
              type="button"
              className={`tab${formTab === "steps" ? " active" : ""}`}
              onClick={() => setFormTab("steps")}
            >
              10 Steps
            </button>
            <button
              type="button"
              className={`tab${formTab === "audit" ? " active" : ""}`}
              onClick={() => setFormTab("audit")}
            >
              審核表
            </button>
          </div>

          {formTab === "basic" && (
            <>
              <SectionTitle title="基本資料" note="六欄皆為必填；子類與三日期為選填（舊指標留空）" />
              <div className="form-stack">
                <FormSelect label="組別 *" value={form.groupId}
                      disabled={isEditing}
                      onChange={(e) => { const next = e.target.value; setForm((prev) => ({ ...prev, groupId: next, reviewWorkGroupId: next === prev.groupId ? prev.reviewWorkGroupId : "" })); }}>
                      <option value="">請選擇組別</option>
                      {[...groupMap.entries()].map(([id, name]) => (
                        <option key={id} value={id}>
                          {name}
                        </option>
                      ))}
                    </FormSelect>
                <FormSelect label="負責審核的工作小組（未設不擋；先選組別）" value={form.reviewWorkGroupId}
                      disabled={!form.groupId}
                      onChange={(e) => setField("reviewWorkGroupId", e.target.value)}>
                      <option value="">（未設定，組長接單後再分）</option>
                      {workGroups.filter((w) => w.parentGroupId === form.groupId).map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name}
                        </option>
                      ))}
                    </FormSelect>
                <div className="form-field">
                  <label className="field-label">指標編號 *</label>
                  <input
                    className="text-input"
                    value={form.code}
                    disabled={isEditing}
                    placeholder="例如 QI-001"
                    onChange={(e) => setField("code", e.target.value)}
                  />
                </div>
                <div className="form-field">
                  <label className="field-label">指標名稱 *</label>
                  <input
                    className="text-input"
                    value={form.name}
                    placeholder="例如 手部衛生遵從率"
                    onChange={(e) => setField("name", e.target.value)}
                  />
                </div>
                <FormSelect label="子類（指標管理設定）" value={form.subCategory}
                      onChange={(e) => setField("subCategory", e.target.value)}>
                      <option value="">（未設定）</option>
                      {([...indicatorSubCategories, ...(!form.subCategory || (indicatorSubCategories as readonly string[]).includes(form.subCategory) ? [] : [form.subCategory])] as string[]).map((item) => (
                        <option key={item} value={item}>
                          {item}{form.subCategory === item && !(indicatorSubCategories as readonly string[]).includes(item) ? "（舊值，不在現行清單）" : ""}
                        </option>
                      ))}
                    </FormSelect>
                <div className="form-field">
                  <label className="field-label">制定日期</label>
                  <input
                    className="text-input"
                    type="date"
                    value={form.createdDate}
                    onChange={(e) => setField("createdDate", e.target.value)}
                  />
                </div>
                <div className="form-field">
                  <label className="field-label">修訂日期</label>
                  <input
                    className="text-input"
                    type="date"
                    value={form.lastRevisionDate}
                    onChange={(e) => setField("lastRevisionDate", e.target.value)}
                  />
                </div>
                <div className="form-field">
                  <label className="field-label">審閱日期</label>
                  <input
                    className="text-input"
                    type="date"
                    value={form.lastReviewDate}
                    onChange={(e) => setField("lastReviewDate", e.target.value)}
                  />
                </div>
                <div className="form-field">
                  <label className="field-label">閾值（%） *</label>
                  <input
                    className="text-input"
                    type="number"
                    min={1}
                    max={100}
                    step={1}
                    placeholder="1～100 的正整數"
                    value={
                      typeof form.basicThreshold === "number" &&
                      Number.isFinite(form.basicThreshold)
                        ? String(form.basicThreshold)
                        : ""
                    }
                    onChange={(e) =>
                      setField(
                        "basicThreshold",
                        e.target.value === "" ? "" : Number(e.target.value),
                      )
                    }
                  />
                </div>
                <div className="form-field">
                  <label className="field-label">
                    負責人 *（輸入職編或姓名搜尋，可多選）
                  </label>
                  <OwnerMultiSelect
                    staffMap={staffMap}
                    staffLoaded={staffLoaded}
                    owners={form.owners}
                    onChange={(owners) => setField("owners", owners)}
                  />
                </div>
                <div className="form-field">
                  <label className="field-label">狀態 *</label>
                  <div className="select-wrap">
                    <select
                      value={form.status}
                      onChange={(e) =>
                        setField("status", e.target.value as IndicatorStatus)
                      }
                    >
                      {STATUSES.map((s) => (
                        <option
                          key={s}
                          value={s}
                          disabled={s === "啟用" && !canEnable()}
                        >
                          {s}
                        </option>
                      ))}
                    </select>
                    <ChevronDown size={15} />
                  </div>
                  {!canEnable() && (
                    <p className="settings-note">
                      需完成基本資料（六欄）與審核表（至少一題）才能啟用。
                    </p>
                  )}
                </div>
              </div>
            </>
          )}

          {formTab === "steps" && (
            <>
              <SectionTitle title="10 steps" note="全院統一標題" />
              {(
                [
                  ["step1", 1],
                  ["step2", 2],
                  ["step3", 3],
                ] as const
              ).map(([key, n]) => (
                <div className="form-field" key={key}>
                  <label className="field-label">
                    {n}. {TEN_STEP_TITLES[n - 1]}
                  </label>
                  <textarea
                    className="text-input"
                    value={form.steps[key]}
                    onChange={(e) => setStep(key, e.target.value)}
                  />
                </div>
              ))}

              <div className="form-field">
                <label className="field-label">4. {TEN_STEP_TITLES[3]}</label>
                <textarea
                  className="text-input"
                  value={form.steps.step4.basis}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      steps: {
                        ...prev.steps,
                        step4: { ...prev.steps.step4, basis: e.target.value },
                      },
                    }))
                  }
                />
              </div>
              <div className="sub-block">
                <SectionTitle
                  title="指標"
                  note="可自行新增；每支指標自動編號，公式呈現為「分子／分母 ×100%」"
                  action={
                    <button className="text-button" onClick={addSubIndicator}>
                      <Plus size={14} /> 新增指標
                    </button>
                  }
                />
                {form.steps.step4.subIndicators.length === 0 ? (
                  <p className="settings-note">尚未新增指標。</p>
                ) : (
                  form.steps.step4.subIndicators.map((s, i) => (
                    <div key={i} className="indicator-card">
                      <div className="indicator-head">
                        <span className="indicator-num">{i + 1}</span>
                        <input
                          className="text-input"
                          value={s.name}
                          placeholder="指標名稱"
                          onChange={(e) =>
                            updateSubIndicator(i, { name: e.target.value })
                          }
                        />
                        <button
                          className="icon-button"
                          aria-label="刪除指標"
                          onClick={() => removeSubIndicator(i)}
                        >
                          <X size={15} />
                        </button>
                      </div>
                      <div className="indicator-formula">
                        <div className="fraction">
                          <input
                            className="text-input fraction-input"
                            value={s.numerator}
                            placeholder="分子（自由輸入）"
                            onChange={(e) =>
                              updateSubIndicator(i, {
                                numerator: e.target.value,
                              })
                            }
                          />
                          <div className="fraction-bar" aria-hidden="true" />
                          <input
                            className="text-input fraction-input"
                            value={s.denominator}
                            placeholder="分母（自由輸入）"
                            onChange={(e) =>
                              updateSubIndicator(i, {
                                denominator: e.target.value,
                              })
                            }
                          />
                        </div>
                        <span className="fraction-times">×100%</span>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <SectionTitle
                title={`5. ${TEN_STEP_TITLES[4]}`}
                note="每支指標一列、自動編號（與步驟四對應）；第一筆為主閾值，用於達標判斷"
              />
              {form.steps.step4.subIndicators.length === 0 ? (
                <p className="settings-note">
                  請先在步驟四新增指標，閾值會依指標自動產生對應列。
                </p>
              ) : (
                form.steps.step4.subIndicators.map((s, i) => {
                  const v = form.steps.step5.thresholds[i]?.value;
                  return (
                    <div key={i}>
                      <div className="threshold-row">
                        <span className="threshold-num">{i + 1}</span>
                        <span className="threshold-name">
                          {s.name.trim() || `指標 ${i + 1}`}
                        </span>
                        <input
                          className="text-input"
                          type="number"
                          min={0}
                          max={100}
                          placeholder="0～100"
                          value={
                            typeof v === "number" && Number.isFinite(v)
                              ? String(v)
                              : ""
                          }
                          onChange={(e) =>
                            updateThreshold(i, {
                              value:
                                e.target.value === ""
                                  ? NaN
                                  : Number(e.target.value),
                            })
                          }
                        />
                      </div>
                      {i === 0 && (
                        <span className="main-threshold-tag">
                          主閾值，用於達標判斷
                        </span>
                      )}
                    </div>
                  );
                })
              )}

              <div className="form-field" style={{ marginTop: 14 }}>
                <label className="field-label">6. {TEN_STEP_TITLES[5]}</label>
              </div>
              <div className="form-stack">
                <div className="form-field">
                  <label className="field-label">1.個案數</label>
                  <input
                    className="text-input"
                    value={form.steps.step6.caseCount}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        steps: {
                          ...prev.steps,
                          step6: {
                            ...prev.steps.step6,
                            caseCount: e.target.value,
                          },
                        },
                      }))
                    }
                  />
                </div>
                <div className="form-field">
                  <label className="field-label">2.審核人員</label>
                  <input
                    className="text-input"
                    value={form.steps.step6.auditors}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        steps: {
                          ...prev.steps,
                          step6: {
                            ...prev.steps.step6,
                            auditors: e.target.value,
                          },
                        },
                      }))
                    }
                  />
                </div>
                <div className="form-field">
                  <label className="field-label">3.審核日期</label>
                  <input
                    className="text-input"
                    value={form.steps.step6.auditDate}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        steps: {
                          ...prev.steps,
                          step6: {
                            ...prev.steps.step6,
                            auditDate: e.target.value,
                          },
                        },
                      }))
                    }
                  />
                </div>
                <div className="form-field">
                  <label className="field-label">4.審核方式</label>
                  <input
                    className="text-input"
                    value={form.steps.step6.auditMethod}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        steps: {
                          ...prev.steps,
                          step6: {
                            ...prev.steps.step6,
                            auditMethod: e.target.value,
                          },
                        },
                      }))
                    }
                  />
                </div>
              </div>

              {(
                [
                  ["step7", 7],
                  ["step8", 8],
                  ["step9", 9],
                  ["step10", 10],
                ] as const
              ).map(([key, n]) => (
                <div className="form-field" key={key}>
                  <label className="field-label">
                    {n}. {TEN_STEP_TITLES[n - 1]}
                  </label>
                  <textarea
                    className="text-input"
                    value={form.steps[key]}
                    onChange={(e) => setStep(key, e.target.value)}
                  />
                </div>
              ))}
            </>
          )}

          {formTab === "audit" && (
            <>
              <AuditFormEditor
                value={{
                  questions: form.questions,
                  auditItems: form.auditItems,
                  questionGroups: form.questionGroups,
                  useQuestionGroups: form.useQuestionGroups,
                  groupScoring: form.groupScoring,
                  requireBedNo: form.requireBedNo,
                  useAuditItem: form.useAuditItem,
                  auditItemTitle: form.auditItemTitle,
                  includeNonNurseReviewee: form.includeNonNurseReviewee,
                  nonNurseRevieweeOptions: form.nonNurseRevieweeOptions,
                  revieweeSeparateScoring: form.revieweeSeparateScoring,
                  showReviewable: form.showReviewable,
                }}
                onChange={(patch) => setForm((prev) => ({ ...prev, ...patch }))}
              />

              {isEditing && versions.length > 0 && (
                <>
                  <SectionTitle title="版本紀錄" note="歷史版本快照" />
                  <div className="table-scroll">
                    <table className="permission-table">
                      <thead>
                        <tr>
                          <th>版本</th>
                          <th>狀態</th>
                          <th>生效日</th>
                          <th>建立者</th>
                          <th>建立時間</th>
                        </tr>
                      </thead>
                      <tbody>
                        {versions.map((v) => (
                          <tr key={v.id}>
                            <td>
                              <b>{v.version}</b>
                            </td>
                            <td>{v.status}</td>
                            <td>{v.effectiveDate || "—"}</td>
                            <td>{v.createdBy || "—"}</td>
                            <td>{v.createdAtText || "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </>
          )}

          <div className="form-actions">
            <button
              className="button button-primary"
              disabled={saving}
              onClick={handleSave}
            >
              {saving ? "儲存中…" : isEditing ? "儲存修改" : "建立指標"}
            </button>
            {isEditing && (
              <button
                type="button"
                className="button button-outline"
                disabled={saving}
                onClick={() => void handleExportSingle()}
              >
                <Download size={14} /> 匯出指標（Excel）
              </button>
            )}
            {/* v1.89.61，Q4 A：內頁「提出制定」入口（草稿限定）——回指標管理
                自動開啟制定審查表提案 Modal，與總覽頁操作選單同一入口。 */}
            {isEditing && form.status === "草稿" && onProposeCreateReview && (
              <button
                type="button"
                className="button button-outline"
                disabled={saving || !canProposeReview}
                title={canProposeReview ? "" : "無指標管理寫入權限，請聯絡系統管理員"}
                onClick={() => onProposeCreateReview(view.kind === "edit" ? view.id : "")}
              >
                提出制定審查表
              </button>
            )}
            <button
              className="button button-outline"
              onClick={exitEdit}
            >
              取消
            </button>
          </div>
        </section>
      )}

      {batchOpen && (
        <BatchAddDialog
          groupMap={groupMap}
          staffMap={staffMap}
          staffLoaded={staffLoaded}
          existingCodes={new Set(
            rows
              .filter((row) => row.groupId && row.code.trim())
              .map((row) => indicatorDocId(row.groupId, row.code.trim())),
          )}
          existingIndicatorIds={new Map(
            rows
              .filter((row) => row.groupId && row.code.trim())
              .map((row) => [
                indicatorDocId(row.groupId, row.code.trim()),
                row.id,
              ]),
          )}
          user={user ? { staffId: user.staffId, name: user.name } : null}
          onAction={onAction}
          onClose={() => setBatchOpen(false)}
          onDone={() => {
            setBatchOpen(false);
            loadList();
          }}
        />
      )}

      {/* v1.89.50：批次審閱（確認後，所選指標的審閱日期一次寫入指定日期；不是一次送出多筆審閱申請）。 */}
      {batchReviewOpen && (
        <Modal title="批次審閱" note="確認後，所選指標的審閱日期一次寫入指定日期（標記為已審閱）。" onClose={() => setBatchReviewOpen(false)}>
          <label className="form-field">本次審閱日期
            <input type="date" className="text-input" value={batchReviewDate} onChange={(event) => setBatchReviewDate(event.target.value)} />
          </label>
          <p>將更新 {selectedIndicators.length} 筆。</p>
          {selectedIndicators.length > 0 && <p><small>{selectedIndicators.map((item) => `${item.code} ${item.name}`).join("、")}</small></p>}
          <div className="capa-action-bar">
            <button type="button" className="button button-secondary" onClick={() => setBatchReviewOpen(false)}>取消</button>
            <button type="button" className="button button-primary" onClick={() => void confirmBatchReview()} disabled={batchBusy || !canBatchReview || selectedIndicators.length === 0 || !batchReviewDate}>{batchBusy ? "更新中…" : `確認更新 ${selectedIndicators.length} 筆審閱日期`}</button>
          </div>
        </Modal>
      )}

      {/* v1.89.38：批次刪除（輸入「刪除」確認；刪除後無法復原，稽核寫入 auditLogs；仿文件管理 v1.89.30）。 */}
      {batchDeleteOpen && (() => {
        const { deletable, blocked } = planBatchDeleteIndicators(selectedIndicators, batchReviewData);
        return (
          <Modal title="批次刪除" note="刪除後無法復原：所選指標將自清單移除，版本快照連動刪除。" onClose={() => { setBatchDeleteOpen(false); setBatchDeleteText(""); setBatchDeleteError(null); }}>
            <p>可刪除 {deletable.length} 筆{blocked.length > 0 ? `，略過 ${blocked.length} 筆` : ""}。</p>
            {batchDeleteError && (
              <p className="settings-note" role="alert">{batchDeleteError}</p>
            )}
            {deletable.length > 0 && <p><small>{deletable.map((item) => `${item.code} ${item.name}`).join("、")}</small></p>}
            {blocked.map((entry) => <p key={entry.row.id}><small>略過：{entry.row.code}（{entry.reason}）</small></p>)}
            <label className="form-field">請輸入「刪除」以確認
              <input className="text-input" value={batchDeleteText} onChange={(event) => setBatchDeleteText(event.target.value)} placeholder="刪除" />
            </label>
            <div className="capa-action-bar">
              <button type="button" className="button button-secondary" onClick={() => { setBatchDeleteOpen(false); setBatchDeleteText(""); setBatchDeleteError(null); }}>取消</button>
              <button type="button" className="button button-danger" onClick={() => void confirmBatchDelete()} disabled={batchBusy || deletable.length === 0 || !isIndicatorBatchDeleteConfirmed(batchDeleteText)}>{batchBusy ? "刪除中…" : `確認刪除 ${deletable.length} 筆`}</button>
            </div>
          </Modal>
        );
      })()}
    </>
  );
}

/* ================= 批次新增指標（v1.18） ================= */

interface BatchRow {
  key: string;
  groupId: string;
  code: string;
  name: string;
  /** 閾值（必填、>0 正整數、≤100；""＝未填） */
  threshold: number | "";
  owners: string[];
  /** 子類／制定／修訂／審閱日期（v1.89.27；基本資料匯入時帶入，選填；批次表格亦可手動填寫）。 */
  subCategory: string;
  createdDate: string;
  lastRevisionDate: string;
  lastReviewDate: string;
  /** 10 steps（批次 4 表匯入時填入；留白＝emptyTenSteps，草稿建立後補填） */
  tenSteps: TenSteps;
  /** 既有指標（匯出後修改再匯入、或編號已存在時）：取代該指標，而非新建 */
  existingIndicatorId?: string;
  audit: AuditFormValue;
  showAudit: boolean;
  errors: Record<string, string>;
}

function emptyBatchRow(): BatchRow {
  return {
    key: newQid(),
    groupId: "",
    code: "",
    name: "",
    threshold: "",
    owners: [],
    subCategory: "",
    createdDate: "",
    lastRevisionDate: "",
    lastReviewDate: "",
    tenSteps: emptyTenSteps(),
    audit: emptyAuditFormValue(),
    showAudit: false,
    errors: {},
  };
}

function batchRowHasContent(row: BatchRow): boolean {
  return Boolean(
    row.groupId ||
      row.code.trim() ||
      row.name.trim() ||
      row.threshold !== "" ||
      row.owners.length > 0 ||
      row.subCategory ||
      row.createdDate ||
      row.lastRevisionDate ||
      row.lastReviewDate ||
      row.audit.questions.length > 0 ||
      tenStepsHasContent(row.tenSteps),
  );
}

/** 10 steps 是否有任何實質內容（固定格式的空列不算）。 */
function tenStepsHasContent(steps: TenSteps): boolean {
  return hasTenStepsContent(steps);
}

interface ExistingAuditImport {
  indicatorId: string;
  groupId: string;
  groupName: string;
  code: string;
  name: string;
  originalAudit: AuditFormValue;
  originalSignature: string;
  importedAudit: AuditFormValue;
}

interface PreparedExistingAuditImport extends ExistingAuditImport {
  currentAudit: AuditFormValue;
  latestData: Record<string, unknown>;
  hasReviewData: boolean;
}

interface BatchSavePlan {
  newRows: BatchRow[];
  existing: PreparedExistingAuditImport[];
}

function auditFormFromIndicatorData(
  data: Record<string, unknown>,
): AuditFormValue {
  // 新模板 2026-11-22：共用正規化（含舊模板重置）
  return normalizeAuditFormValue(data);
}

function auditFormSignature(form: AuditFormValue): string {
  return JSON.stringify({
    questionGroups: form.questionGroups
      .map(({ id, name, order }) => ({ id, name, order }))
      .sort((a, b) => a.order - b.order),
    questions: form.questions
      .map((question) => ({
        id: question.id,
        itemText: question.itemText,
        optionSet: question.optionSet,
        guidance: question.guidance,
        commonErrors: question.commonErrors ?? [],
        groupId: question.groupId,
        groupName: question.groupName,
        order: question.order,
      }))
      .sort((a, b) => a.order - b.order),
    useQuestionGroups: form.useQuestionGroups,
  });
}

function importedAuditPart(form: AuditFormValue): ImportedAuditForm {
  return {
    questions: form.questions,
    questionGroups: form.questionGroups,
    useQuestionGroups: form.useQuestionGroups,
    groupScoring: form.groupScoring,
  };
}

function BatchAddDialog({
  groupMap,
  staffMap,
  staffLoaded,
  existingCodes,
  existingIndicatorIds,
  user,
  onAction,
  onClose,
  onDone,
}: {
  groupMap: Map<string, string>;
  staffMap: Map<string, StaffOption>;
  staffLoaded: boolean;
  existingCodes: Set<string>;
  existingIndicatorIds: Map<string, string>;
  user: { staffId: string; name: string } | null;
  onAction: (m: string) => void;
  onClose: () => void;
  onDone: () => void;
}) {
  const [rows, setRows] = useState<BatchRow[]>(() => [emptyBatchRow()]);
  const [saving, setSaving] = useState(false);
  const [existingAuditImports, setExistingAuditImports] = useState<
    ExistingAuditImport[]
  >([]);
  const [saveChoice, setSaveChoice] = useState<BatchSavePlan | null>(null);

  // v1.20：匯入（基本資料／審核表，Excel／CSV）＋範本下載
  const [importSummary, setImportSummary] = useState<string | null>(null);
  const [importErrors, setImportErrors] = useState<string[]>([]);
  // v1.28 階段 5（A2）：xlsx 動態載入，首次讀 .xlsx 檔要多等一次 chunk 下載，顯示讀取中
  const [importing, setImporting] = useState(false);
  const basicFileRef = useRef<HTMLInputElement>(null);
  const auditFileRef = useRef<HTMLInputElement>(null);
  /** 批次 4 表多檔匯入：每檔一支指標 */
  const indicatorFileRef = useRef<HTMLInputElement>(null);
  const [importFileResults, setImportFileResults] = useState<
    { fileName: string; ok: boolean; errors: string[]; warnings?: string[] }[]
  >([]);
  /** 打包匯出既有指標（批次頁）：組別篩選＋關鍵字，勾選後一次匯出成 zip */
  const [exportGroupFilter, setExportGroupFilter] = useState("");
  const [exportKeyword, setExportKeyword] = useState("");
  const [exportList, setExportList] = useState<
    { id: string; groupId: string; groupName: string; code: string; name: string }[] | null
  >(null);
  const [exportLoading, setExportLoading] = useState(false);
  const [exportSelected, setExportSelected] = useState<string[]>([]);
  const [exportMsg, setExportMsg] = useState<string | null>(null);

  /** 組別名稱（或代號）→組別 id（匯入驗證用） */
  const groupByName = useMemo(() => {
    const m = new Map<string, string>();
    groupMap.forEach((name, id) => {
      if (!m.has(name)) m.set(name, id);
      if (!m.has(id)) m.set(id, id);
    });
    return m;
  }, [groupMap]);

  /** 人員清單（StaffEntry 形狀；指標匯入負責人姓名反查用，v1.89.37） */
  const staffEntries = useMemo<StaffEntry[]>(
    () =>
      [...staffMap.values()].map((s) => ({
        id: s.staffId,
        name: s.name,
        unitCode: s.unitCode,
        title: "",
      })),
    [staffMap],
  );

  /**
   * 批次 4 表多檔匯入：一個檔案一支指標（基本資料／10 steps／審核表設定／
   * 審查題目）。檔名須為「組別_編號_指標名稱.xlsx」，匯入時核對檔名中的
   * 組別、編號與基本資料工作表（指標名稱不核對）；有一項不符就擋下該檔。
   * 只擋錯誤的檔，通過的檔照常加入批次；錯誤檔列表並說明錯誤點。
   */
  async function handleImportIndicatorFiles(files: FileList | File[]) {
    const list = Array.from(files);
    if (list.length === 0) return;
    setImporting(true);
    const results: { fileName: string; ok: boolean; errors: string[]; warnings?: string[] }[] = [];
    const newRows: BatchRow[] = [];
    try {
      for (const file of list) {
        const errors: string[] = [];
        try {
          const sheets = await readWorkbookFile(file);
          const basicRows = sheets.get("基本資料") ?? [];
          const stepsRows = sheets.get("10 steps") ?? [];
          const settingsRows = sheets.get("審核表設定") ?? [];
          const questionRows = sheets.get("審查題目") ?? [];
          if (basicRows.length === 0) {
            errors.push("缺少「基本資料」工作表");
            results.push({ fileName: file.name, ok: false, errors });
            continue;
          }
          const basicParsed = parseBasicSheet(basicRows);
          errors.push(...basicParsed.headerErrors);
          if (basicParsed.data.length === 0)
            errors.push("基本資料工作表內無資料列");
          else if (basicParsed.data.length > 1)
            errors.push("一個檔案只有一支指標，基本資料請只填 1 列");
          if (errors.length > 0) {
            results.push({ fileName: file.name, ok: false, errors });
            continue;
          }
          const basic = basicParsed.data[0];
          // 檔名核對：只核對組別與編號，指標名稱不擋
          errors.push(
            ...validateImportFileName(file.name, basic.groupName, basic.code),
          );
          const codeSet = new Set<string>([...existingCodes]);
          rows.forEach((r) => {
            const c = r.code.trim();
            if (c && r.groupId) codeSet.add(indicatorDocId(r.groupId, c));
          });
          newRows.forEach((r) => {
            if (r.groupId) codeSet.add(indicatorDocId(r.groupId, r.code));
          });
          const basicResults = validateBasicRows([basic], {
            groupByName,
            existingCodes: codeSet,
            staffHas: (id) => staffMap.has(id),
            staffList: staffEntries,
            staffLoaded,
          });
          // validateBasicRows 會把已存在編號判為重複；4 表匯入改以取代更新，
          // 故只取「已存在」以外的錯誤，存在與否另行以 existingIndicatorId 標記。
          // v1.89.34：警告（子類／日期填錯已清空）不擋列，見 v1.89.27 定案——
          // 只收進結果提醒顯示，不再推入 errors 造成整檔被拒。
          const basicWarnings: string[] = [];
          for (const r of basicResults) {
            for (const e of r.errors) {
              if (e.includes("已存在")) continue;
              errors.push(`第 ${r.lineNo} 列：${e}`);
            }
            for (const w of r.warnings ?? []) {
              basicWarnings.push(`第 ${r.lineNo} 列：${w}`);
            }
          }
          const stepsParsed = parseTenStepsSheet(stepsRows);
          errors.push(...stepsParsed.headerErrors, ...stepsParsed.errors);
          const settingsParsed = parseAuditSettingsSheet(settingsRows);
          errors.push(...settingsParsed.headerErrors, ...settingsParsed.errors);
          const questionsParsed =
            parseSingleAuditQuestionsSheet(questionRows);
          errors.push(
            ...questionsParsed.headerErrors,
            ...questionsParsed.errors,
          );
          if (errors.length > 0) {
            results.push({ fileName: file.name, ok: false, errors });
            continue;
          }
          const bv = basicResults[0]?.values;
          if (!bv) {
            errors.push("基本資料驗證未通過");
            results.push({ fileName: file.name, ok: false, errors });
            continue;
          }
          const docId = indicatorDocId(bv.groupId, bv.code);
          const isUpdate = existingCodes.has(docId);
          // 批次內重複（同一組別＋編號出現兩次）才擋
          const dupInBatch =
            rows.some(
              (r) => r.groupId === bv.groupId && r.code.trim() === bv.code,
            ) ||
            newRows.some(
              (r) => r.groupId === bv.groupId && r.code.trim() === bv.code,
            );
          if (dupInBatch) {
            errors.push(`編號 ${bv.code} 在本次批次內重複`);
            results.push({ fileName: file.name, ok: false, errors });
            continue;
          }
          const sv = settingsParsed.value;
          const groups: QuestionGroup[] = [];
          const groupIdByName = new Map<string, string>();
          const optionSetOf = (raw: string) => {
            const t = raw.trim().replace(/／/g, "/").replace(/\s+/g, "");
            if (t === "是/否" || t === "正確/不正確") return "yes-no" as const;
            return "yes-no-na" as const;
          };
          const builtQuestions: AuditQuestion[] = questionsParsed.data.map(
            (row, i) => {
              let groupId: string | null = null;
              let groupName = "";
              if (row.groupName) {
                const existing = groupIdByName.get(row.groupName);
                if (existing) {
                  groupId = existing;
                  groupName = row.groupName;
                } else {
                  const g = {
                    id: newQid(),
                    name: row.groupName,
                    order: groups.length,
                  };
                  groups.push(g);
                  groupIdByName.set(row.groupName, g.id);
                  groupId = g.id;
                  groupName = g.name;
                }
              }
              const q = emptyAuditQuestion(groupId, groupName);
              q.itemText = row.itemText;
              q.optionSet = optionSetOf(row.optionSetRaw);
              q.guidance = row.guidance;
              q.commonErrors = row.commonErrors;
              q.order = i;
              return q;
            },
          );
          const audit: AuditFormValue = {
            questions: builtQuestions,
            auditItems: sv.useAuditItem ? sv.auditItems : [],
            questionGroups: groups,
            useQuestionGroups: sv.useQuestionGroups || groups.length > 0,
            groupScoring: sv.groupScoring,
            requireBedNo: sv.requireBedNo,
            useAuditItem: sv.useAuditItem,
            auditItemTitle: sv.useAuditItem ? sv.auditItemTitle : "",
            includeNonNurseReviewee: sv.includeNonNurseReviewee,
            nonNurseRevieweeOptions:
              sv.includeNonNurseReviewee &&
              sv.nonNurseRevieweeOptions.length > 0
                ? sv.nonNurseRevieweeOptions
                : [...DEFAULT_NON_NURSE_REVIEWEE_OPTIONS],
            revieweeSeparateScoring: sv.revieweeSeparateScoring,
            showReviewable: sv.showReviewable,
          };
          const row = emptyBatchRow();
          row.groupId = bv.groupId;
          row.code = bv.code;
          row.name = bv.name;
          row.threshold = bv.threshold;
          row.owners = bv.owners;
          row.subCategory = bv.subCategory;
          row.createdDate = bv.createdDate;
          row.lastRevisionDate = bv.lastRevisionDate;
          row.lastReviewDate = bv.lastReviewDate;
          row.tenSteps = stepsParsed.tenSteps;
          row.audit = audit;
          if (isUpdate) row.existingIndicatorId = docId;
          newRows.push(row);
          results.push({ fileName: file.name, ok: true, errors: [], warnings: basicWarnings });
        } catch (error) {
          results.push({
            fileName: file.name,
            ok: false,
            errors: [`讀取檔案失敗：${toErrorMessage(error)}`],
          });
        }
      }
      if (newRows.length > 0) setRows((prev) => [...prev, ...newRows]);
      setImportFileResults(results);
      const okCount = results.filter((r) => r.ok).length;
      const msg = `指標檔案匯入：通過 ${okCount} 檔、失敗 ${results.length - okCount} 檔`;
      setImportSummary(msg);
      onAction(msg);
    } finally {
      setImporting(false);
    }
  }

  async function handleImportBasic(file: File) {
    setImportSummary(null);
    setImportErrors([]);
    setImporting(true);
    try {
      const sheet = await readSheetFile(file);
      const { headerErrors, data } = parseBasicSheet(sheet);
      if (headerErrors.length > 0) {
        setImportErrors(headerErrors);
        onAction("基本資料匯入失敗：標題列不符，請下載範本對照");
        return;
      }
      if (data.length === 0) {
        setImportErrors(["檔案內無資料列"]);
        return;
      }
      const codeSet = new Set<string>([...existingCodes]);
      rows.forEach((r) => {
        const c = r.code.trim();
        if (c && r.groupId) codeSet.add(indicatorDocId(r.groupId, c));
      });
      const results = validateBasicRows(data, {
        groupByName,
        existingCodes: codeSet,
        staffHas: (id) => staffMap.has(id),
        staffList: staffEntries,
        staffLoaded,
      });
      const ok = results.filter((r) => r.ok && r.values);
      const bad = results.filter((r) => !r.ok);
      if (ok.length > 0) {
        setRows((prev) => [
          ...prev,
          ...ok.map((r) => {
            const v = r.values!;
            const row = emptyBatchRow();
            row.groupId = v.groupId;
            row.code = v.code;
            row.name = v.name;
            row.threshold = v.threshold;
            row.owners = v.owners;
            row.subCategory = v.subCategory;
            row.createdDate = v.createdDate;
            row.lastRevisionDate = v.lastRevisionDate;
            row.lastReviewDate = v.lastReviewDate;
            return row;
          }),
        ]);
      }
      setImportErrors([
        ...bad.map((r) => `第 ${r.lineNo} 列：${r.errors.join("；")}`),
        ...ok.flatMap((r) =>
          (r.warnings ?? []).map((w) => `第 ${r.lineNo} 列：${w}`),
        ),
      ]);
      const msg = `基本資料匯入：成功 ${ok.length} 列、失敗 ${bad.length} 列`;
      setImportSummary(msg);
      onAction(msg);
    } catch (error) {
      setImportErrors([`讀取檔案失敗：${toErrorMessage(error)}`]);
    } finally {
      setImporting(false);
    }
  }

  async function handleImportAudit(file: File) {
    setImportSummary(null);
    setImportErrors([]);
    setImporting(true);
    setSaveChoice(null);
    try {
      const sheet = await readSheetFile(file);
      const { headerErrors, data } = parseAuditSheet(sheet);
      if (headerErrors.length > 0) {
        setImportErrors(headerErrors);
        onAction("審核表匯入失敗：標題列不符，請下載範本對照");
        return;
      }
      if (data.length === 0) {
        setImportErrors(["檔案內無資料列"]);
        return;
      }

      const groupOptions = [...groupMap.entries()].map(([id, name]) => ({
        id,
        name,
      }));
      const resolutionByLine = new Map<
        number,
        ReturnType<typeof resolveAuditImportGroup>
      >();
      const normalizedData = data.map((row) => {
        const resolution = resolveAuditImportGroup(
          row.indicatorGroup,
          groupOptions,
        );
        resolutionByLine.set(row.lineNo, resolution);
        return {
          ...row,
          indicatorGroup: resolution.ok
            ? resolution.groupName
            : row.indicatorGroup.trim(),
        };
      });

      const pairByKey = new Map<
        string,
        { groupId: string; groupName: string; code: string }
      >();
      for (const row of data) {
        const resolution = resolutionByLine.get(row.lineNo);
        const code = row.code.trim();
        if (!resolution?.ok || !code) continue;
        const key = indicatorDocId(resolution.groupId, code);
        pairByKey.set(key, {
          groupId: resolution.groupId,
          groupName: resolution.groupName,
          code,
        });
      }

      // 以複合文件 ID 精確讀取既有指標；組別名稱／編號不會跨組誤配。
      const db = getFirebaseDb();
      const existingByKey = new Map<string, ExistingAuditImport>();
      // 讀取改為分批並行（每批 20 筆），讀取次數不變、只縮短等待；
      // 之後仍依原順序逐筆檢查，錯誤訊息順序與先前一致。
      const pairEntries = [...pairByKey.entries()];
      const IMPORT_READ_CONCURRENCY = 20;
      const existingSnaps: Awaited<ReturnType<typeof getDoc>>[] = [];
      for (let i = 0; i < pairEntries.length; i += IMPORT_READ_CONCURRENCY) {
        const chunk = pairEntries.slice(i, i + IMPORT_READ_CONCURRENCY);
        existingSnaps.push(
          ...(await Promise.all(
            chunk.map(([key, pair]) =>
              getDoc(
                doc(
                  db,
                  "indicators",
                  existingIndicatorIds.get(key) ??
                    indicatorDocId(pair.groupId, pair.code),
                ),
              ),
            ),
          )),
        );
      }
      for (const [index, [key, pair]] of pairEntries.entries()) {
        const snap = existingSnaps[index]!;
        if (!snap.exists()) {
          if (existingIndicatorIds.has(key))
            throw new Error(
              `既有指標 ${pair.groupName}／${pair.code} 已不存在，請重新整理指標清單`,
            );
          continue;
        }
        const raw = snap.data() as Record<string, unknown>;
        const parsedId = parseIndicatorDocId(snap.id);
        if (
          (typeof raw.groupId === "string" && raw.groupId !== pair.groupId) ||
          (typeof raw.code === "string" && raw.code.trim() !== pair.code) ||
          (parsedId &&
            (parsedId.groupId !== pair.groupId || parsedId.code !== pair.code))
        ) {
          throw new Error(
            `既有指標 ${pair.groupName}／${pair.code} 的文件資料不一致，請先檢查指標主檔`,
          );
        }
        const originalAudit = auditFormFromIndicatorData(raw);
        existingByKey.set(key, {
          indicatorId: snap.id,
          groupId: pair.groupId,
          groupName: pair.groupName,
          code: pair.code,
          name: typeof raw.name === "string" ? raw.name : pair.code,
          originalAudit,
          originalSignature: auditFormSignature(originalAudit),
          importedAudit: emptyAuditFormValue(),
        });
      }

      // 驗證範圍包含本次批次新增列和已存在的精確目標。
      const batchByCode = new Map<string, string[]>();
      const addBatchTarget = (code: string, groupId: string) => {
        const trimmedCode = code.trim();
        const groupName = groupMap.get(groupId) || "";
        if (!trimmedCode || !groupName) return;
        const list = batchByCode.get(trimmedCode) ?? [];
        if (!list.includes(groupName)) list.push(groupName);
        batchByCode.set(trimmedCode, list);
      };
      rows.forEach((row) => addBatchTarget(row.code, row.groupId));
      for (const target of existingByKey.values())
        addBatchTarget(target.code, target.groupId);

      const validation = validateAuditRows(normalizedData, { batchByCode });
      const results = validation.map((result) => {
        const resolution = resolutionByLine.get(result.lineNo);
        if (!resolution || resolution.ok) return result;
        const reason =
          resolution.reason === "missing"
            ? "組別未填"
            : resolution.reason === "ambiguous"
              ? `組別「${data.find((row) => row.lineNo === result.lineNo)?.indicatorGroup.trim() || ""}」不唯一，請填組別 ID`
              : `找不到組別「${data.find((row) => row.lineNo === result.lineNo)?.indicatorGroup.trim() || ""}」`;
        return {
          ...result,
          ok: false,
          errors: [...new Set([...result.errors, reason])],
          values: null,
        };
      });
      const ok = results.filter((r) => r.ok && r.values);
      const bad = results.filter((r) => !r.ok);

      const importedByKey = new Map<string, AuditFormValue>();
      const addImportedQuestion = (
        audit: AuditFormValue,
        value: NonNullable<(typeof ok)[number]["values"]>,
      ) => {
        let groupId: string | null = null;
        let groupName = "";
        if (value.groupName) {
          const existingGroup = audit.questionGroups.find(
            (group) => group.name.trim() === value.groupName,
          );
          if (existingGroup) {
            groupId = existingGroup.id;
            groupName = existingGroup.name;
          } else {
            const group = {
              id: newQid(),
              name: value.groupName,
              order: audit.questionGroups.length,
            };
            audit.questionGroups = [...audit.questionGroups, group];
            groupId = group.id;
            groupName = group.name;
          }
          audit.useQuestionGroups = true;
        }
        const question = emptyAuditQuestion(groupId, groupName);
        question.itemText = value.itemText;
        question.optionSet = value.optionSet;
        question.guidance = value.guidance;
        question.commonErrors = value.commonErrors ?? [];
        question.order = audit.questions.length;
        audit.questions = [...audit.questions, question];
      };

      for (const result of ok) {
        const value = result.values!;
        const resolution = resolutionByLine.get(result.lineNo);
        if (!resolution?.ok) continue;
        const key = indicatorDocId(resolution.groupId, value.code);
        const imported = importedByKey.get(key) ?? emptyAuditFormValue();
        addImportedQuestion(imported, value);
        importedByKey.set(key, imported);
      }

      if (ok.length > 0) {
        setRows((prev) => {
          const next = prev.map((r) => ({
            ...r,
            audit: {
              ...r.audit,
              questions: [...r.audit.questions],
              questionGroups: [...r.audit.questionGroups],
            },
          }));
          for (const [key, imported] of importedByKey) {
            if (existingByKey.has(key)) continue;
            const target = pairByKey.get(key);
            if (!target) continue;
            const idx = next.findIndex(
              (row) =>
                row.code.trim() === target.code &&
                row.groupId === target.groupId,
            );
            if (idx < 0) continue;
            const row = next[idx];
            const merged = mergeImportedAuditForm(
              importedAuditPart(row.audit),
              importedAuditPart(imported),
              "append",
            );
            next[idx] = {
              ...row,
              audit: { ...row.audit, ...merged },
              showAudit: true,
            };
          }
          return next;
        });
      }

      const existingImports = [...importedByKey.entries()]
        .filter(([key]) => existingByKey.has(key))
        .map(([key, imported]) => ({
          ...existingByKey.get(key)!,
          importedAudit: imported,
        }));
      if (existingImports.length > 0) {
        setExistingAuditImports((previous) => {
          const byId = new Map(
            previous.map((target) => [target.indicatorId, target]),
          );
          for (const target of existingImports) {
            const old = byId.get(target.indicatorId);
            if (!old) {
              byId.set(target.indicatorId, target);
              continue;
            }
            const merged = mergeImportedAuditForm(
              importedAuditPart(old.importedAudit),
              importedAuditPart(target.importedAudit),
              "append",
            );
            byId.set(target.indicatorId, {
              ...old,
              importedAudit: { ...old.importedAudit, ...merged },
            });
          }
          return [...byId.values()];
        });
      }

      setImportErrors(
        bad.map((r) => `第 ${r.lineNo} 列：${r.errors.join("；")}`),
      );
      const msg = `審核表匯入：成功 ${ok.length} 題、比對既有指標 ${existingImports.length} 支、失敗 ${bad.length} 列`;
      setImportSummary(msg);
      onAction(msg);
    } catch (error) {
      setImportErrors([`讀取檔案失敗：${toErrorMessage(error)}`]);
    } finally {
      setImporting(false);
    }
  }

  /** 載入可匯出的既有指標（組別／編號／名稱，供打包匯出篩選勾選）。 */
  async function loadExportList() {
    setExportLoading(true);
    setExportMsg(null);
    try {
      const snap = await loadRefCollection("indicators");
      const list = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        const parsed = parseIndicatorDocId(d.id);
        const groupId = typeof data.groupId === "string" ? data.groupId : (parsed?.groupId ?? "");
        const code =
          parsed?.code ??
          (typeof data.code === "string" ? data.code : d.id);
        return {
          id: d.id,
          groupId,
          groupName: groupMap.get(groupId) ?? groupId,
          code,
          name: typeof data.name === "string" ? data.name : "",
        };
      });
      list.sort((a, b) => a.code.localeCompare(b.code, "zh-Hant"));
      setExportList(list);
      setExportSelected([]);
    } catch (error) {
      onAction(`載入可匯出指標失敗：${toErrorMessage(error)}`);
    } finally {
      setExportLoading(false);
    }
  }

  /** 打包匯出：只匯出勾選／篩選到的指標；無指標或未勾選時提示、不產空 zip。 */
  async function handleExportZip() {
    if (!exportList) {
      onAction("請先按「載入可匯出指標」");
      return;
    }
    const kw = exportKeyword.trim().toLowerCase();
    const filtered = exportList.filter(
      (item) =>
        (!exportGroupFilter || item.groupId === exportGroupFilter) &&
        (!kw ||
          item.code.toLowerCase().includes(kw) ||
          item.name.toLowerCase().includes(kw)),
    );
    const targets = filtered.filter((item) => exportSelected.includes(item.id));
    if (targets.length === 0) {
      onAction("請先篩選並勾選要匯出的指標，不產生空壓縮檔");
      return;
    }
    setExportLoading(true);
    setExportMsg(null);
    try {
      const db = getFirebaseDb();
      const files: { name: string; data: Uint8Array }[] = [];
      const usedNames = new Set<string>();
      for (const target of targets) {
        const snap = await getDoc(doc(db, "indicators", target.id));
        if (!snap.exists()) {
          onAction(`指標 ${target.groupName}／${target.code} 已不存在，已跳過`);
          continue;
        }
        const data = snap.data() as Record<string, unknown>;
        const audit = normalizeAuditFormValue(data);
        const sheets = buildIndicatorExportSheets({
          groupName: target.groupName,
          code: target.code,
          name: target.name,
          threshold:
            typeof data.basicThreshold === "number" ? data.basicThreshold : "",
          owners: Array.isArray(data.owners) ? data.owners.map(String) : [],
          subCategory: typeof data.subCategory === "string" ? data.subCategory : "",
          createdDate: indicatorISODate(data.createdDate),
          lastRevisionDate: indicatorISODate(data.lastRevisionDate),
          lastReviewDate: indicatorISODate(data.lastReviewDate),
          tenSteps: normalizeTenSteps(data.tenSteps, data.steps),
          audit,
        });
        let fileName = `${indicatorExportFileName(target.groupName, target.code, target.name)}.xlsx`;
        let n = 2;
        while (usedNames.has(fileName)) {
          fileName = `${indicatorExportFileName(target.groupName, target.code, target.name)}-${n}.xlsx`;
          n++;
        }
        usedNames.add(fileName);
        files.push({ name: fileName, data: await buildWorkbookBytes(sheets) });
      }
      if (files.length === 0) {
        onAction("沒有可匯出的指標，不產生空壓縮檔");
        return;
      }
      downloadZipFile(buildZip(files), "指標批次匯出.zip");
      const msg = `已打包匯出 ${files.length} 支指標（zip）`;
      setExportMsg(msg);
      onAction(msg);
    } catch (error) {
      onAction(`打包匯出失敗：${toErrorMessage(error)}`);
    } finally {
      setExportLoading(false);
    }
  }

  function updateRow(
    key: string,
    patch: Partial<BatchRow>,
    clearErrKeys: string[] = [],
  ) {
    setRows((prev) =>
      prev.map((r) => {
        if (r.key !== key) return r;
        const errors = { ...r.errors };
        for (const k of clearErrKeys) delete errors[k];
        return { ...r, ...patch, errors };
      }),
    );
  }

  function removeRow(key: string) {
    setRows((prev) =>
      prev.length <= 1 ? prev : prev.filter((r) => r.key !== key),
    );
  }

  function validateRow(
    r: BatchRow,
    codeCounts: Map<string, number>,
  ): Record<string, string> {
    const errs: Record<string, string> = {};
    if (!r.groupId) errs.groupId = "請選擇組別";
    const code = r.code.trim();
    // v1.21：編號唯一以 (groupId, code) 計；不同組別同編號不報錯
    const dupKey = r.groupId ? indicatorDocId(r.groupId, code) : code;
    if (!code) errs.code = "請填寫編號";
    else if ((codeCounts.get(dupKey) ?? 0) > 1) errs.code = "批次內編號重複";
    else if (existingCodes.has(dupKey) && r.existingIndicatorId !== dupKey)
      errs.code = "編號已存在";
    if (!r.name.trim()) errs.name = "請填寫指標名稱";
    const thErr = validateBasicThreshold(r.threshold);
    if (thErr) errs.threshold = thErr;
    if (r.owners.length === 0) errs.owners = "請選擇至少一位負責人";
    r.audit.questions.forEach((q, i) => {
      if (!q.itemText.trim())
        errs[`q_${q.id}`] = `第 ${i + 1} 題尚未填寫指標項目`;
    });
    return errs;
  }

  async function handleSave() {
    if (!user) {
      onAction("請先登入");
      return;
    }
    const activeRows = rows.filter(batchRowHasContent);
    if (activeRows.length === 0 && existingAuditImports.length === 0) {
      onAction("請先新增指標或匯入審核表");
      return;
    }
    const codeCounts = new Map<string, number>();
    for (const r of activeRows) {
      const c = r.code.trim();
      if (!c) continue;
      const k = r.groupId ? indicatorDocId(r.groupId, c) : c;
      codeCounts.set(k, (codeCounts.get(k) ?? 0) + 1);
    }
    let hasError = false;
    const checked = activeRows.map((r) => {
      const errors = validateRow(r, codeCounts);
      if (Object.keys(errors).length > 0) {
        hasError = true;
        const qErr = Object.keys(errors).some((k) => k.startsWith("q_"));
        return { ...r, errors, showAudit: r.showAudit || qErr };
      }
      return { ...r, errors };
    });
    const checkedByKey = new Map(checked.map((row) => [row.key, row]));
    setRows((previous) =>
      previous.map((row) => checkedByKey.get(row.key) ?? row),
    );
    if (hasError) {
      onAction("批次資料有誤（紅字標示），請修正後再儲存");
      return;
    }
    setSaving(true);
    try {
      const preparedExisting = await prepareExistingAuditImports();
      const plan: BatchSavePlan = {
        newRows: checked,
        existing: preparedExisting,
      };
      const requiresDecision = preparedExisting.some(
        (target) =>
          target.currentAudit.questions.length > 0 || target.hasReviewData,
      );
      if (requiresDecision) {
        setSaveChoice(plan);
        return;
      }
      await commitBatchSave(plan, "replace");
    } catch (error) {
      onAction(
        `批次新增失敗：${toErrorMessage(error, "讀寫失敗")}`,
      );
    } finally {
      setSaving(false);
    }
  }

  async function prepareExistingAuditImports(): Promise<
    PreparedExistingAuditImport[]
  > {
    const db = getFirebaseDb();
    return Promise.all(
      existingAuditImports.map(async (target) => {
        const snapshot = await getDoc(doc(db, "indicators", target.indicatorId));
        if (!snapshot.exists())
          throw new Error(
            `找不到既有指標 ${target.groupName}／${target.code}，請重新匯入審核表`,
          );
        const latestData = snapshot.data() as Record<string, unknown>;
        const parsedId = parseIndicatorDocId(snapshot.id);
        const latestGroupId =
          typeof latestData.groupId === "string"
            ? latestData.groupId
            : (parsedId?.groupId ?? target.groupId);
        const latestCode =
          typeof latestData.code === "string"
            ? latestData.code.trim()
            : (parsedId?.code ?? target.code);
        if (latestGroupId !== target.groupId || latestCode !== target.code)
          throw new Error(
            `既有指標 ${target.groupName}／${target.code} 的組別或編號已變更，請重新匯入`,
          );

        const currentAudit = auditFormFromIndicatorData(latestData);
        if (auditFormSignature(currentAudit) !== target.originalSignature)
          throw new Error(
            `指標 ${target.groupName}／${target.code} 的審核表在預覽後已變更，請重新匯入以免覆蓋他人修改`,
          );

        // 查詢失敗時中止，不把未知狀態誤當成沒有歷史審查。
        const reviewSnapshot = await getDocs(
          query(
            collection(db, "reviewRecords"),
            where("indicatorId", "==", target.indicatorId),
            limit(1),
          ),
        );
        return {
          ...target,
          currentAudit,
          latestData,
          hasReviewData:
            latestData.hasReviewData === true || !reviewSnapshot.empty,
        };
      }),
    );
  }

  async function commitBatchSave(
    plan: BatchSavePlan,
    mode: "replace" | "append",
  ) {
    if (!user) throw new Error("請先登入");
    const db = getFirebaseDb();
    const totalTargets = plan.newRows.length + plan.existing.length;
    if (totalTargets === 0) throw new Error("沒有可儲存的指標或審核表");
    // 每個目標最多三次寫入（主檔、版本、稽核），低於 Firestore 的 500 次限制。
    if (totalTargets > 150)
      throw new Error("單次最多儲存 150 支指標，請分批匯入");

    // 使用者選擇取代/追加後再次檢查，避免預覽期間他人修改遭覆蓋。
    const refreshed = await prepareExistingAuditImports();
    const refreshedById = new Map(
      refreshed.map((target) => [target.indicatorId, target]),
    );
    for (const target of plan.existing) {
      const latest = refreshedById.get(target.indicatorId);
      if (!latest || latest.hasReviewData !== target.hasReviewData)
        throw new Error("既有審查資料狀態已變更，請重新按儲存確認");
    }

    const batch = writeBatch(db);
    const writeAudit = (action: string, targetId: string, detail: string) => {
      batch.set(doc(collection(db, "auditLogs")), {
        actor: user.staffId,
        actorName: user.name,
        action,
        targetType: "indicator",
        targetId,
        detail,
        createdAt: serverTimestamp(),
      });
    };

    for (const row of plan.newRows) {
      const code = row.code.trim();
      const indicatorId = row.existingIndicatorId ?? indicatorDocId(row.groupId, code);
      const ref = doc(db, "indicators", indicatorId);
      const exists = await getDoc(ref);
      if (exists.exists() && !row.existingIndicatorId)
        throw new Error(`指標編號 ${code} 在此組別已存在`);

      const basicThreshold = typeof row.threshold === "number" ? row.threshold : 0;
      const questions = row.audit.questions.map((question, order) => ({
        id: question.id,
        itemText: question.itemText.trim(),
        optionSet: question.optionSet,
        guidance: question.guidance.trim(),
        commonErrors: (question.commonErrors ?? [])
          .map((item) => item.trim())
          .filter(Boolean),
        groupId: question.groupId,
        groupName: question.groupName.trim(),
        order,
      }));
      const questionGroups = [...row.audit.questionGroups]
        .sort((a, b) => a.order - b.order)
        .map((group, order) => ({
          id: group.id,
          name: group.name.trim() || `分組 ${order + 1}`,
          order,
        }));
      // 子指標與閾值成對過濾：固定格式的空列不存入，只存有效的組
      const batchEffectivePairs = row.tenSteps.step4.subIndicators
        .map((sub, i) => ({
          sub,
          value: row.tenSteps.step5.thresholds[i]?.value,
        }))
        .filter(
          ({ sub, value }) =>
            sub.name.trim() !== "" ||
            sub.numerator.trim() !== "" ||
            sub.denominator.trim() !== "" ||
            (typeof value === "number" && Number.isFinite(value)),
        );
      const steps: TenSteps = {
        ...row.tenSteps,
        step4: {
          basis: row.tenSteps.step4.basis.trim(),
          subIndicators: batchEffectivePairs.map(({ sub }) => ({
            name: sub.name.trim(),
            numerator: sub.numerator.trim(),
            denominator: sub.denominator.trim(),
          })),
        },
        step5: {
          thresholds: batchEffectivePairs.map(({ sub, value }) => ({
            name: sub.name.trim(),
            value: typeof value === "number" && Number.isFinite(value) ? value : 0,
          })),
        },
      };
      // 匯出後修改再匯入：既有指標以「取代」更新，不重置狀態／版本／建立者
      if (row.existingIndicatorId && exists.exists()) {
        const prev = exists.data() as Record<string, unknown>;
        const prevStatus =
          typeof prev.status === "string" && STATUSES.includes(prev.status as never)
            ? (prev.status as IndicatorStatus)
            : "草稿";
        const prevHasReview = prev.hasReviewData === true;
        const prevVersion =
          typeof prev.version === "string" ? prev.version : "v1.0";
        const updatedFields = {
          code,
          name: row.name.trim(),
          groupId: row.groupId,
          owners: row.owners,
          threshold: basicThreshold,
          basicThreshold,
          status: prevStatus,
          ...(row.subCategory ? { subCategory: row.subCategory } : {}),
          ...(row.createdDate ? { createdDate: row.createdDate } : {}),
          ...(row.lastRevisionDate ? { lastRevisionDate: row.lastRevisionDate } : {}),
          ...(row.lastReviewDate ? { lastReviewDate: row.lastReviewDate } : {}),
          tenSteps: steps,
          questions,
          auditItems: row.audit.useAuditItem
            ? row.audit.auditItems.map((item) => item.trim()).filter(Boolean)
            : [],
          questionGroups,
          useQuestionGroups: row.audit.useQuestionGroups,
          groupScoring: row.audit.groupScoring,
          requireBedNo: row.audit.requireBedNo,
          useAuditItem: row.audit.useAuditItem,
          auditItemTitle: row.audit.useAuditItem ? row.audit.auditItemTitle.trim() : "",
          includeNonNurseReviewee: row.audit.includeNonNurseReviewee,
          nonNurseRevieweeOptions: row.audit.nonNurseRevieweeOptions
            .map((item) => item.trim())
            .filter(Boolean),
          revieweeSeparateScoring: row.audit.revieweeSeparateScoring,
          showReviewable: row.audit.showReviewable,
          auditFormVersion: AUDIT_FORM_VERSION,
          updatedAt: serverTimestamp(),
          updatedBy: user.staffId,
        };
        if (prevHasReview) {
          const newVersion = nextVersion(prevVersion);
          batch.set(
            doc(db, "indicators", indicatorId, "versions", newVersion),
            {
              version: newVersion,
              status: prevStatus,
              threshold: basicThreshold,
              tenSteps: steps,
              questions,
              auditItems: updatedFields.auditItems,
              questionGroups,
              useQuestionGroups: row.audit.useQuestionGroups,
              groupScoring: row.audit.groupScoring,
              useAuditItem: row.audit.useAuditItem,
              auditItemTitle: updatedFields.auditItemTitle,
              includeNonNurseReviewee: row.audit.includeNonNurseReviewee,
              nonNurseRevieweeOptions: updatedFields.nonNurseRevieweeOptions,
              revieweeSeparateScoring: row.audit.revieweeSeparateScoring,
              showReviewable: row.audit.showReviewable,
              auditFormVersion: AUDIT_FORM_VERSION,
              effectiveDate: new Date().toISOString().slice(0, 10),
              note: "匯入取代",
              createdAt: serverTimestamp(),
              createdBy: user.staffId,
            },
          );
          batch.update(ref, {
            ...updatedFields,
            version: newVersion,
            hasReviewData: true,
          });
        } else {
          batch.update(ref, updatedFields);
        }
        writeAudit("匯入取代指標", indicatorId, row.name.trim());
        continue;
      }
      batch.set(ref, {
        code,
        name: row.name.trim(),
        groupId: row.groupId,
        owners: row.owners,
        threshold: basicThreshold,
        basicThreshold,
        status: "草稿",
        subCategory: row.subCategory,
        createdDate: row.createdDate,
        lastRevisionDate: row.lastRevisionDate,
        lastReviewDate: row.lastReviewDate,
        tenSteps: steps,
        questions,
        auditItems: row.audit.useAuditItem
          ? row.audit.auditItems.map((item) => item.trim()).filter(Boolean)
          : [],
        questionGroups,
        useQuestionGroups: row.audit.useQuestionGroups,
        groupScoring: row.audit.groupScoring,
        requireBedNo: row.audit.requireBedNo,
        useAuditItem: row.audit.useAuditItem,
        auditItemTitle: row.audit.useAuditItem ? row.audit.auditItemTitle.trim() : "",
        includeNonNurseReviewee: row.audit.includeNonNurseReviewee,
        nonNurseRevieweeOptions: row.audit.nonNurseRevieweeOptions
          .map((item) => item.trim())
          .filter(Boolean),
        revieweeSeparateScoring: row.audit.revieweeSeparateScoring,
        showReviewable: row.audit.showReviewable,
        auditFormVersion: AUDIT_FORM_VERSION,
        version: "v1.0",
        hasReviewData: false,
        createdAt: serverTimestamp(),
        createdBy: user.staffId,
        updatedAt: serverTimestamp(),
        updatedBy: user.staffId,
      });
      batch.set(doc(db, "indicators", indicatorId, "versions", "v1.0"), {
        version: "v1.0",
        status: "草稿",
        threshold: basicThreshold,
        tenSteps: steps,
        questions,
        auditItems: row.audit.useAuditItem
          ? row.audit.auditItems.map((item) => item.trim()).filter(Boolean)
          : [],
        questionGroups,
        useQuestionGroups: row.audit.useQuestionGroups,
        groupScoring: row.audit.groupScoring,
        useAuditItem: row.audit.useAuditItem,
        auditItemTitle: row.audit.useAuditItem ? row.audit.auditItemTitle.trim() : "",
        includeNonNurseReviewee: row.audit.includeNonNurseReviewee,
        nonNurseRevieweeOptions: row.audit.nonNurseRevieweeOptions
          .map((item) => item.trim())
          .filter(Boolean),
        revieweeSeparateScoring: row.audit.revieweeSeparateScoring,
        showReviewable: row.audit.showReviewable,
        auditFormVersion: AUDIT_FORM_VERSION,
        effectiveDate: new Date().toISOString().slice(0, 10),
        note: "初版",
        createdAt: serverTimestamp(),
        createdBy: user.staffId,
      });
      writeAudit("建立指標", indicatorId, row.name.trim());
    }

    for (const plannedTarget of plan.existing) {
      const target = refreshedById.get(plannedTarget.indicatorId)!;
      const mergeMode =
        target.currentAudit.questions.length > 0 ? mode : "replace";
      const merged = mergeImportedAuditForm(
        importedAuditPart(target.currentAudit),
        importedAuditPart(target.importedAudit),
        mergeMode,
      );
      const questions = merged.questions.map((question, order) => ({
        id: question.id,
        itemText: question.itemText.trim(),
        optionSet: question.optionSet,
        guidance: question.guidance.trim(),
        commonErrors: (question.commonErrors ?? [])
          .map((item) => item.trim())
          .filter(Boolean),
        groupId: question.groupId,
        groupName: question.groupName.trim(),
        order,
      }));
      const questionGroups = [...merged.questionGroups]
        .sort((a, b) => a.order - b.order)
        .map((group, order) => ({ ...group, order }));
      const indicatorRef = doc(db, "indicators", target.indicatorId);
      let versionDetail = "";
      if (target.hasReviewData) {
        const currentVersion =
          typeof target.latestData.version === "string"
            ? target.latestData.version
            : "v1.0";
        const newVersion = nextVersion(currentVersion);
        batch.set(
          doc(db, "indicators", target.indicatorId, "versions", newVersion),
          {
            version: newVersion,
            status:
              typeof target.latestData.status === "string"
                ? target.latestData.status
                : "草稿",
            threshold: primaryThreshold(target.latestData),
            tenSteps: target.latestData.tenSteps ?? emptyTenSteps(),
            questions,
            auditItems: Array.isArray(target.latestData.auditItems)
              ? target.latestData.auditItems.map(String).filter(Boolean)
              : [],
            questionGroups,
            useQuestionGroups: merged.useQuestionGroups,
            groupScoring: merged.groupScoring,
            effectiveDate: new Date().toISOString().slice(0, 10),
            note: `批次匯入審核表（${mergeMode === "replace" ? "取代" : "追加"}）`,
            createdAt: serverTimestamp(),
            createdBy: user.staffId,
          },
        );
        batch.update(indicatorRef, {
          questions,
          questionGroups,
          useQuestionGroups: merged.useQuestionGroups,
          groupScoring: merged.groupScoring,
          version: newVersion,
          hasReviewData: true,
          updatedAt: serverTimestamp(),
          updatedBy: user.staffId,
        });
        versionDetail = `，新版本 ${newVersion}`;
      } else {
        batch.update(indicatorRef, {
          questions,
          questionGroups,
          useQuestionGroups: merged.useQuestionGroups,
          groupScoring: merged.groupScoring,
          updatedAt: serverTimestamp(),
          updatedBy: user.staffId,
        });
      }
      writeAudit(
        "匯入審核表",
        target.indicatorId,
        `${mergeMode === "replace" ? "取代" : "追加"}：${target.currentAudit.questions.length} 題 → ${questions.length} 題${versionDetail}`,
      );
    }

    await batch.commit();
    const createdCount = plan.newRows.filter((r) => !r.existingIndicatorId).length;
    const replacedCount = plan.newRows.filter((r) => r.existingIndicatorId).length;
    const summary = [
      createdCount ? `建立 ${createdCount} 支新指標` : "",
      replacedCount ? `取代更新 ${replacedCount} 支既有指標` : "",
      plan.existing.length ? `更新 ${plan.existing.length} 支既有指標審核表` : "",
    ]
      .filter(Boolean)
      .join("；");
    onAction(`批次儲存完成：${summary}`);
    onDone();
  }

  async function handleSaveChoice(mode: "replace" | "append") {
    if (!saveChoice) return;
    setSaving(true);
    try {
      await commitBatchSave(saveChoice, mode);
      setSaveChoice(null);
    } catch (error) {
      setSaveChoice(null);
      onAction(
        `批次儲存失敗：${toErrorMessage(error, "讀寫失敗")}`,
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="reviewer-modal-backdrop" onClick={onClose}>
      <div
        className="reviewer-modal panel batch-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="批次新增指標"
      >
        <div className="reviewer-modal-head">
          <div>
            <h2>批次新增指標</h2>
            <p>
              新增指標須填基本資料；匯入既有指標的審核表時，依組別及指標編號匹配並先預覽。若原審核表已有題目，按儲存後可選擇取代或追加。
            </p>
          </div>
          <button
            className="button button-ghost"
            onClick={onClose}
            aria-label="關閉"
          >
            <X size={16} />
          </button>
        </div>
        <div className="batch-toolbar">
          <button
            className="button button-outline button-sm"
            onClick={() => setRows((prev) => [...prev, emptyBatchRow()])}
          >
            <Plus size={14} /> 新增一列
          </button>
          <button
            className="button button-outline button-sm"
            onClick={() => basicFileRef.current?.click()}
            disabled={importing}
          >
            <Upload size={14} /> 匯入基本資料
          </button>
          <button
            className="button button-outline button-sm"
            onClick={() => {
              // v1.28 階段 5：downloadTemplate 為 async；xlsx 元件載入失敗時退回 CSV，提示使用者
              void downloadTemplate(
                basicTemplateRows(),
                "基本資料",
                "指標基本資料範本",
              ).then((fmt) => {
                if (fmt === "csv")
                  onAction("Excel 元件載入失敗，已改下載 CSV 範本");
              });
            }}
          >
            <Download size={14} /> 下載基本資料範本
          </button>
          <button
            className="button button-outline button-sm"
            onClick={() => auditFileRef.current?.click()}
            disabled={importing}
          >
            <Upload size={14} /> 匯入審核表
          </button>
          <button
            className="button button-outline button-sm"
            onClick={() => {
              void downloadTemplate(
                auditTemplateRows(),
                "審核表",
                "指標審核表範本",
              ).then((fmt) => {
                if (fmt === "csv")
                  onAction("Excel 元件載入失敗，已改下載 CSV 範本");
              });
            }}
          >
            <Download size={14} /> 下載審核表範本
          </button>
          <button
            className="button button-outline button-sm"
            onClick={() => indicatorFileRef.current?.click()}
            disabled={importing}
          >
            <Upload size={14} /> 匯入指標檔案（4表，可多選）
          </button>
          <button
            className="button button-outline button-sm"
            onClick={() => {
              void downloadWorkbook(
                batchIndicatorTemplateSheets(),
                "批次新增範本",
              ).then((fmt) => {
                if (fmt === "csv")
                  onAction("Excel 元件載入失敗，已改下載 CSV 範本");
              });
            }}
          >
            <Download size={14} /> 下載批次新增範本
          </button>
          <span className="muted-text">
            新指標 {rows.filter(batchRowHasContent).length} 列
          </span>
          {importing && (
            <span className="muted-text" role="status">
              讀取檔案中…
            </span>
          )}
          <input
            ref={basicFileRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            style={{ display: "none" }}
            aria-label="匯入基本資料檔案"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void handleImportBasic(f);
            }}
          />
          <input
            ref={auditFileRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            style={{ display: "none" }}
            aria-label="匯入審核表檔案"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void handleImportAudit(f);
            }}
          />
          <input
            ref={indicatorFileRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            multiple
            style={{ display: "none" }}
            aria-label="匯入指標檔案（4表，可多選）"
            onChange={(e) => {
              const files = e.target.files;
              e.target.value = "";
              if (files && files.length > 0)
                void handleImportIndicatorFiles(files);
            }}
          />
        </div>
        {importSummary && (
          <p className="settings-note" role="status">
            {importSummary}
          </p>
        )}
        {importErrors.length > 0 && (
          <div style={{ maxHeight: 160, overflow: "auto", marginBottom: 8 }}>
            {importErrors.map((msg, i) => (
              <div key={i} className="field-error">
                {msg}
              </div>
            ))}
          </div>
        )}
        {importFileResults.length > 0 && (
          <div style={{ maxHeight: 200, overflow: "auto", marginBottom: 8 }}>
            <h3 style={{ margin: "4px 0" }}>指標檔案匯入結果（一個檔案一支指標）</h3>
            {importFileResults.map((r, i) => (
              <div key={i} className={r.ok ? "settings-note" : "field-error"}>
                {r.ok
                  ? `✓ ${r.fileName}：通過${(r.warnings ?? []).length > 0 ? `（提醒：${(r.warnings ?? []).join("；")}）` : ""}`
                  : `✗ ${r.fileName}：${r.errors.join("；")}`}
              </div>
            ))}
          </div>
        )}
        <section className="batch-existing-audit-preview">
          <h3>打包匯出既有指標</h3>
          <p className="muted-text">
            依組別篩選、勾選要匯出的指標，一次打包成一個 zip 下載；每支指標一個 Excel 檔（4 個工作表），檔名為「組別_編號_指標名稱.xlsx」。未選任何指標時不產生空壓縮檔。
          </p>
          <div className="batch-toolbar">
            <button
              className="button button-outline button-sm"
              onClick={() => void loadExportList()}
              disabled={exportLoading}
            >
              {exportLoading ? "載入中…" : "載入可匯出指標"}
            </button>
            <div className="select-wrap">
              <select
                value={exportGroupFilter}
                aria-label="匯出篩選組別"
                onChange={(e) => setExportGroupFilter(e.target.value)}
              >
                <option value="">全部組別</option>
                {[...groupMap.entries()].map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
              <ChevronDown size={15} />
            </div>
            <input
              className="text-input"
              style={{ width: 180 }}
              value={exportKeyword}
              placeholder="搜尋編號／指標名稱"
              aria-label="匯出搜尋編號或指標名稱"
              onChange={(e) => setExportKeyword(e.target.value)}
            />
            <button
              className="button button-outline button-sm"
              disabled={exportLoading || !exportList}
              onClick={() => {
                const kw = exportKeyword.trim().toLowerCase();
                const filtered = (exportList ?? []).filter(
                  (item) =>
                    (!exportGroupFilter || item.groupId === exportGroupFilter) &&
                    (!kw ||
                      item.code.toLowerCase().includes(kw) ||
                      item.name.toLowerCase().includes(kw)),
                );
                setExportSelected(filtered.map((item) => item.id));
              }}
            >
              全選篩選結果
            </button>
            <button
              className="button button-primary button-sm"
              disabled={exportLoading}
              onClick={() => void handleExportZip()}
            >
              <Download size={14} /> 打包匯出所選指標（zip）
            </button>
            {exportMsg && (
              <span className="settings-note" role="status">
                {exportMsg}
              </span>
            )}
          </div>
          {exportList && (
            <div style={{ maxHeight: 220, overflow: "auto" }}>
              {(exportList ?? [])
                .filter(
                  (item) =>
                    (!exportGroupFilter || item.groupId === exportGroupFilter) &&
                    (!exportKeyword.trim() ||
                      item.code
                        .toLowerCase()
                        .includes(exportKeyword.trim().toLowerCase()) ||
                      item.name
                        .toLowerCase()
                        .includes(exportKeyword.trim().toLowerCase())),
                )
                .map((item) => (
                  <label
                    key={item.id}
                    className="check-row"
                    style={{ display: "flex", gap: 8, alignItems: "center" }}
                  >
                    <input
                      type="checkbox"
                      checked={exportSelected.includes(item.id)}
                      onChange={(e) =>
                        setExportSelected((prev) =>
                          e.target.checked
                            ? [...prev, item.id]
                            : prev.filter((id) => id !== item.id),
                        )
                      }
                    />
                    <span>
                      {item.groupName}／{item.code} {item.name}
                    </span>
                  </label>
                ))}
              {exportList.filter(
                (item) =>
                  (!exportGroupFilter || item.groupId === exportGroupFilter) &&
                  (!exportKeyword.trim() ||
                    item.code
                      .toLowerCase()
                      .includes(exportKeyword.trim().toLowerCase()) ||
                    item.name
                      .toLowerCase()
                      .includes(exportKeyword.trim().toLowerCase())),
              ).length === 0 && (
                <p className="muted-text">篩選後無指標。</p>
              )}
            </div>
          )}
        </section>
        {existingAuditImports.length > 0 && (
          <section className="batch-existing-audit-preview">
            <h3>既有指標審核表匯入預覽</h3>
            <p className="muted-text">
              已找到 {existingAuditImports.length} 支指標；以下變更尚未儲存。按儲存後，原審核表已有題目時會再詢問取代或追加。
            </p>
            <div className="batch-existing-audit-list">
              {existingAuditImports.map((target) => (
                <article
                  className="batch-existing-audit-card"
                  key={target.indicatorId}
                >
                  <div className="batch-existing-audit-heading">
                    <strong>{target.name}</strong>
                    <span>
                      {target.groupName}／{target.code}
                    </span>
                  </div>
                  <p>
                    原審核表 {target.originalAudit.questions.length} 題；本次匯入 {target.importedAudit.questions.length} 題
                  </p>
                  <details>
                    <summary>預覽本次匯入題目</summary>
                    <ol>
                      {target.importedAudit.questions.map((question) => (
                        <li key={question.id}>
                          <strong>{question.itemText}</strong>
                          <div className="muted-text">
                            分組：{question.groupName || "未分組"}；選項：
                            {optionLabelsOf(question.optionSet).join("、")}
                          </div>
                          {question.guidance && (
                            <div className="muted-text">
                              指引：{question.guidance}
                            </div>
                          )}
                        </li>
                      ))}
                    </ol>
                  </details>
                </article>
              ))}
            </div>
          </section>
        )}
        <div className="table-scroll">
          <table className="permission-table">
            <thead>
              <tr>
                <th style={{ width: 36 }}>#</th>
                <th>組別 *</th>
                <th>編號 *</th>
                <th>指標名稱 *</th>
                <th>閾值% *</th>
                <th>負責人 *</th>
                <th>制定日期</th>
                <th>修訂日期</th>
                <th>審閱日期</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <Fragment key={r.key}>
                  <tr>
                    <td>{ri + 1}</td>
                    <td>
                      <div className="select-wrap">
                        <select
                          value={r.groupId}
                          aria-label={`第${ri + 1}列組別`}
                          onChange={(e) =>
                            updateRow(r.key, { groupId: e.target.value }, [
                              "groupId",
                            ])
                          }
                        >
                          <option value="">請選擇</option>
                          {[...groupMap.entries()].map(([id, name]) => (
                            <option key={id} value={id}>
                              {name}
                            </option>
                          ))}
                        </select>
                        <ChevronDown size={15} />
                      </div>
                      {r.errors.groupId && (
                        <div className="field-error">{r.errors.groupId}</div>
                      )}
                    </td>
                    <td>
                      <input
                        className="text-input"
                        value={r.code}
                        placeholder="QI-001"
                        aria-label={`第${ri + 1}列編號`}
                        onChange={(e) =>
                          updateRow(r.key, { code: e.target.value }, ["code"])
                        }
                      />
                      {r.errors.code && (
                        <div className="field-error">{r.errors.code}</div>
                      )}
                    </td>
                    <td>
                      <input
                        className="text-input"
                        value={r.name}
                        placeholder="指標名稱"
                        aria-label={`第${ri + 1}列指標名稱`}
                        onChange={(e) =>
                          updateRow(r.key, { name: e.target.value }, ["name"])
                        }
                      />
                      {r.errors.name && (
                        <div className="field-error">{r.errors.name}</div>
                      )}
                    </td>
                    <td>
                      <input
                        className="text-input"
                        type="number"
                        min={1}
                        max={100}
                        step={1}
                        style={{ width: 90 }}
                        placeholder="1–100"
                        aria-label={`第${ri + 1}列閾值`}
                        value={
                          typeof r.threshold === "number" &&
                          Number.isFinite(r.threshold)
                            ? String(r.threshold)
                            : ""
                        }
                        onChange={(e) =>
                          updateRow(
                            r.key,
                            {
                              threshold:
                                e.target.value === ""
                                  ? ""
                                  : Number(e.target.value),
                            },
                            ["threshold"],
                          )
                        }
                      />
                      {r.errors.threshold && (
                        <div className="field-error">{r.errors.threshold}</div>
                      )}
                    </td>
                    <td style={{ minWidth: 230 }}>
                      <OwnerMultiSelect
                        staffMap={staffMap}
                        staffLoaded={staffLoaded}
                        owners={r.owners}
                        onChange={(owners) =>
                          updateRow(r.key, { owners }, ["owners"])
                        }
                      />
                      {r.errors.owners && (
                        <div className="field-error">{r.errors.owners}</div>
                      )}
                    </td>
                    <td>
                      <input
                        className="text-input"
                        type="date"
                        style={{ width: 132 }}
                        value={r.createdDate}
                        aria-label={`第${ri + 1}列制定日期`}
                        onChange={(e) =>
                          updateRow(r.key, { createdDate: e.target.value })
                        }
                      />
                    </td>
                    <td>
                      <input
                        className="text-input"
                        type="date"
                        style={{ width: 132 }}
                        value={r.lastRevisionDate}
                        aria-label={`第${ri + 1}列修訂日期`}
                        onChange={(e) =>
                          updateRow(r.key, {
                            lastRevisionDate: e.target.value,
                          })
                        }
                      />
                    </td>
                    <td>
                      <input
                        className="text-input"
                        type="date"
                        style={{ width: 132 }}
                        value={r.lastReviewDate}
                        aria-label={`第${ri + 1}列審閱日期`}
                        onChange={(e) =>
                          updateRow(r.key, { lastReviewDate: e.target.value })
                        }
                      />
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      <button
                        className="text-button"
                        onClick={() =>
                          updateRow(r.key, { showAudit: !r.showAudit })
                        }
                      >
                        {r.showAudit
                          ? "收合審核表"
                          : `審核表（${r.audit.questions.length}題）`}
                      </button>{" "}
                      <button
                        className="icon-button"
                        aria-label={`刪除第${ri + 1}列`}
                        disabled={rows.length <= 1}
                        onClick={() => removeRow(r.key)}
                      >
                        <Trash2 size={15} />
                      </button>
                    </td>
                  </tr>
                  {r.showAudit && (
                    <tr>
                      <td colSpan={10}>
                        <AuditFormEditor
                          value={r.audit}
                          onChange={(patch) =>
                            updateRow(
                              r.key,
                              { audit: { ...r.audit, ...patch } },
                              Object.keys(r.errors).filter((k) =>
                                k.startsWith("q_"),
                              ),
                            )
                          }
                        />
                        {Object.entries(r.errors)
                          .filter(([k]) => k.startsWith("q_"))
                          .map(([k, msg]) => (
                            <div key={k} className="field-error">
                              {msg}
                            </div>
                          ))}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
        <div className="form-actions">
          <button
            className="button button-primary"
            disabled={saving || !!saveChoice}
            onClick={handleSave}
          >
            {saving
              ? "儲存中…"
              : `儲存批次（新指標 ${rows.filter(batchRowHasContent).length} 支、既有審核表 ${existingAuditImports.length} 支）`}
          </button>
          <button className="button button-ghost" onClick={onClose}>
            取消
          </button>
        </div>
      </div>
      {saveChoice && (
        <div
          className="reviewer-modal-backdrop batch-save-choice-backdrop"
          onClick={(event) => {
            event.stopPropagation();
            if (!saving) setSaveChoice(null);
          }}
        >
          <div
            className="reviewer-modal panel batch-save-choice"
            role="dialog"
            aria-modal="true"
            aria-label="選擇既有審核表處理方式"
            onClick={(event) => event.stopPropagation()}
          >
            <h2>選擇審核表儲存方式</h2>
            {saveChoice.existing.some(
              (target) => target.currentAudit.questions.length > 0,
            ) ? (
              <p>
                本次有既有審核表含有題目。請選擇此批所有既有指標的處理方式：取代原有整份審核表，或將匯入題目追加在後。
              </p>
            ) : (
              <p>原審核表目前沒有題目，確認後將儲存匯入的審核題目。</p>
            )}
            {saveChoice.existing.some((target) => target.hasReviewData) && (
              <p className="settings-note">
                部分指標已有審查歷史；系統將依版本控管建立新版本，保留既有歷史審查資料。
              </p>
            )}
            <div className="batch-save-choice-actions">
              {saveChoice.existing.some(
                (target) => target.currentAudit.questions.length > 0,
              ) ? (
                <>
                  <button
                    className="button button-outline"
                    disabled={saving}
                    onClick={() => void handleSaveChoice("replace")}
                  >
                    取代原有整份審核表
                  </button>
                  <button
                    className="button button-primary"
                    disabled={saving}
                    onClick={() => void handleSaveChoice("append")}
                  >
                    追加到原有審核表後
                  </button>
                </>
              ) : (
                <button
                  className="button button-primary"
                  disabled={saving}
                  onClick={() => void handleSaveChoice("replace")}
                >
                  確認儲存審核表
                </button>
              )}
              <button
                className="button button-ghost"
                disabled={saving}
                onClick={() => setSaveChoice(null)}
              >
                取消
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
