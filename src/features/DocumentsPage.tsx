/**
 * 文件管理（第 1–6 期）。
 *
 * 第 1 期：清單＋查詢、新增／編輯、狀態切換。
 * 品管審核表已從本頁移除（2026-12-05，使用者要求：只移除 UI，資料不刪）；
 * 送審不再以審核表擋下，見 src/lib/documents.ts 的 submitForReview。
 * 第 2 期：T1 B 動態簽核模板（依文件種類開關／排序關卡，預設附件三段）、
 *   兩段審查閘門（專業全過才進行政）、退回必填原因且不限次數重送、
 *   自審阻擋、審核完成才列正式文件；T4 提醒只存設定佔位，不做自動提醒。
 * 第 3 期：版本凍結——核准列正式文件時寫入版本快照（全文，append-only）；
 *   正式文件修訂走「發起修訂→草稿→送審附舊版快照全文與新舊 diff→核准
 *   後自動升小版」；直接編輯正式文件已擋下，須先發起修訂。
 * 第 4 期：定期修審——每年審閱系統自動派案（頁面載入時執行，無後台排程）、
 *   到期／逾期清單、提醒天數／次數與逾期升級對象可設定、手動發催繳（只記軌跡）。
 * 第 5 期：編號沿用院內既有編號、紙本／Word 批次匯入（匯入時登錄各項資料及版本、
 *   版本快照全文一併寫入）；衛教檔案本體維持現狀存放。
 * 第 6 期：閱讀簽收——v1.89.62 起整功能移除（內頁區塊、簽收 state／函式、
 *   documents.ts 簽收 helper 一併刪除；guidelineDocReceipts 舊資料與規則層保留，不動資料庫）。
 * 2026-12-05：清單改查詢後顯示（進頁不載入、不渲染，按「查詢」才首次載入，
 *   篩選條件改動不再即時重算）＋每頁 50 筆＋固定欄寬／凍結首末欄；
 *   備註欄改文字摘要，點「編輯備註」才開彈窗編輯（清單每列不再放日期輸入框）。
 * v1.89.27：審閱／修訂／廢止改走審查表案（reviewCases 獨立集合，七階）——
 *   清單操作選單加「審閱」，修訂／廢止先開審查表、送出後建案、文件改送審中，
 *   廢止核准後狀態才改廢止；到期清單每列可直接提出審閱／修訂；備註改多筆文字
 *   （清單只顯示最後一筆，歷史保留在備註 Modal 內；舊 workNotes 四欄保留）。
 * v1.89.30：依 UI 示意圖調整文件管理清單——批次匯入改新檔蓋舊檔（寫入前比對確認、
 *   覆蓋保留快照與稽核）、清單勾選批次審閱／批次刪除、設定收進設定視窗、
 *   批次新增移至新增文件右邊、清除篩選移至搜尋右邊、計數器移至篩選器下方、
 *   標題下方說明移除。
 * v1.89.34：子類審核流程＋審核表欄位勾選設定（設定頁子類方塊，建案快照流程與欄位）。
 * v1.89.50：移除「展開定期修審」區塊（定期修審改由文件管理設定頁的每類別
 *   修審提醒設定接手；自動派案邏輯保留在載入時，改讀每類別修審提醒設定）；
 *   設定改為獨立設定頁（右上「設定」導向文件管理設定頁，不再開 Modal）；
 *   文件類別改讀設定值（六類為初始值），清單方塊寬度與篩選器對齊。
 * 2026-12-07：清單改 12 欄（類別、編號、名稱、負責單位、負責人、制定日期、修訂
 *   日期、審閱日期、修審排程、狀態、備註、操作），「子類」欄改為文件大類「類別」欄
 *   並移至第一欄、可排序；類別篩選沿用既有類別下拉。
 * v1.89.39-review-flow-v2-ui（2026-12-06，新流程 UI 層，未推版）：
 * 提出端改走新流程——制定改開審查表建案（ReviewCaseKind「制定」，不再走舊
 * submitForReview 直審）；建案狀態為「待完成內容」（暫存），提出端負責組別
 * 開表單時解析好寫入 state、送出時直接建案（v1.89.62 起 modal 不再顯示／改選，不回寫子類設定）。
 * 模型路（reviewCases／documents／reviewFormWizard）已提供 v2 介面：
 * buildReviewCaseForDoc 直接建 v2 案（狀態「待完成內容」、flowVersion "v2"、
 * 五關／廢止三關；options.responsibleGroup 帶入解析後的負責組別）。
 * 資料走 guidelineDocs 集合，經 src/lib/db.ts 雙寫；
 * 模板與 T4 設定存 systemParams/documentApprovalSettings（管理員可寫）。
 * v1.89.65：清單上方加管理員專用「批次更正衛教類別」按鈕——呼叫
 *   batchFixHealthEduCategory（編號含「護理-衛教」者類別改回衛教教材，
 *   子類不動、冪等），跑完顯示更正筆數與失敗編號並重新載入清單。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ChevronLeft, Pencil, Plus, RefreshCw, Settings, X } from "lucide-react";
import "./capa/capa.css";
import {
  resolveResponsibleGroupForDoc,
} from "./SubCategoryFlowSettings";
import {
  EmptyState,
  FilterPanel,
  FilterSearchField,
  FormSelect,
  ListPanel,
  Modal,
  PageHeading,
  RowActionMenu,
  SortableTh,
  useTableSort,
} from "../components/ui";
import { useAuth } from "../lib/auth";
import { usePermissions } from "../lib/usePermissions";
import { loadRefCollection } from "../lib/refLoad";
import { getCachedRef, SYSTEM_CONFIG_KEY } from "../lib/refCache";
import { getDocCacheFirst } from "../lib/cacheFirst";
import { doc } from "../lib/db";
import { getFirebaseDb } from "../lib/firebase";
import { yearOptionLabel } from "../lib/scheduling";
import { overviewYearOptions } from "../lib/indicatorOverview";
import { downloadTemplate, readWorkbookFile } from "../lib/sheetFile";
import { extractDocxText } from "../lib/docxFile";
import { maskName } from "../lib/mask";
import { toErrorMessage } from "../lib/errors";
import { parseMemberships } from "../lib/roleIdentity";
import {
  autoReviewGroupForDoc,
  buildApprovalScope,
  canBatchCompleteReview,
  findExpertCandidates,
  resolveStepAssigneeDefaults,
  topLevelGroups,
  workGroupsOf,
  type OrgGroupInput,
  type OrgUnitInput,
  type OrgUserInput,
} from "../lib/orgStructure";
import {
  DOCUMENT_STATUSES,
  DOCUMENT_STATUS_MANUAL_TEST_MODE,
  abolishPrecheck,
  addDocNote,
  autoAssignReviewCases,
  batchFixHealthEduCategory,
  buildBatchReview,
  countDocStats,
  deleteGuidelineDoc,
  describeWriteError,
  diffGuidelineDoc,
  diffImportRowChanges,
  docNoteSummary,
  documentImportTemplateRows,
  documentReviewStatusText,
  emptyGuidelineDoc,
  filterGuidelineDocs,
  formatWorkNotes,
  isBatchDeleteConfirmed,
  isFormalDocument,
  loadApprovalSettings,
  loadGuidelineDocVersionSnapshot,
  loadGuidelineDocs,
  loadReviewCases,
  newGuidelineDocId,
  normalizeGuidelineDoc,
  parseGuidelineDocFromWordText,
  parseGuidelineDocImportRows,
  planBatchDelete,
  planBatchReview,
  refreshReviewCaseStatus,
  documentCategoryTarget,
  labelForDocumentCategory,
  isReviewMonthOpen,
  createLinkedIndicatorReminders,
  filterIndicatorsByKeyword,
  linkDocToIndicators,
  linkedIndicatorReminderTargets,
  linkedIndicatorsForDoc,
  resolveRevisionLinkedIndicatorIds,
  resolveDocumentCategories,
  resolveDocumentSubCategories,
  resolveReviewFormFields,
  resolveCategoryFlowSteps,
  reviewScheduleClass,
  reviewScheduleText,
  saveGuidelineDoc,
  saveReviewCase,
  todayLocalISODate,
  writeImportedGuidelineDoc,
  type DocumentApprovalSettings,
  type DocumentCategory,
  type DocumentReviewCase,
  type GuidelineDoc,
  type GuidelineDocImportRow,
} from "../lib/documents";
import {
  addCaseAttachment,
  buildReviewCaseForDoc,
  emptyExpertPick,
  loadReviewCases as loadApprovalCases,
  openReviewCaseForTarget,
  resolveExpertAssigneeDefaults,
  saveReviewCase as saveApprovalCase,
  submitCaseToLeader,
  type ExpertPick,
  type ReviewCase,
  type ReviewCaseKind,
  type ReviewFormChecklistItemState,
  type ReviewFormSignatureState,
} from "../lib/reviewCases";
import { uploadReviewAttachment } from "../lib/reviewAttachments";
import {
  isReviewFormReadyForLeader,
  proposalChecklistProgress,
  resolveCaseReviewFormTemplate,
  resolveEffectiveReviewCheckItems,
  resolveWizardCheckItems,
  type PublicSignatureState,
  type ReviewFormCheckItem,
} from "../lib/reviewFormWizard";
import {
  ProposalReviewFormSection,
  buildInitialProposalChecklist,
} from "./ProposalReviewFormSection";
import { buildProposalMissingList, type ProposalMissingItem } from "../lib/proposalSubmitCheck";
import { ExpertPickField } from "./ExpertPickField";

type SortKey = "code" | "name" | "category" | "ownerUnit" | "ownerName" | "announceDate" | "lastRevisionDate" | "lastReviewDate" | "status" | "updatedAt";

/** 統計卡鍵：total 總數／draft 新增（嚴格版 status === 草稿）／inReview 送審中／overdue 逾期未完成。 */
type DocStatCardKey = "total" | "draft" | "inReview" | "overdue";

/** 狀態篩選三種審核流程呈現（2026-12-06）：--／送審中／送審完成，待公告。 */
const DOCUMENT_REVIEW_STATUS_OPTIONS = ["--", "送審中", "送審完成，待公告"] as const;

/** 清單分頁筆數（2026-12-05，客戶端分頁；資料已全量在記憶體）。 */
const PAGE_SIZE = 50;

/** v1.89.30 匯入寫入前比對：每筆是新增或覆蓋、覆蓋的異動內容；確認後才寫入。 */
type ImportPlanItem = {
  fileName: string;
  source: "Excel" | "Word";
  row: GuidelineDocImportRow;
  oldDoc: GuidelineDoc | null;
  changes: string[];
};
type ImportPlan = {
  items: ImportPlanItem[];
  errors: string[];
  warnings: string[];
};

export function DocumentsPage({ onAction, onGoToReview, onGoToDocumentSettings }: { onAction: (message: string) => void; onGoToReview?: (caseId?: string) => void; onGoToDocumentSettings?: () => void }) {
  const { user } = useAuth();
  const { isAdmin } = usePermissions();
  const roles = user?.roles ?? [];
  // 寫入規則只放行品管組執行幹事與系統管理員；前端同口徑收斂按鈕，
  // 後端規則仍是最後一道防線（非幹事寫入會被規則擋下並顯示錯誤）。
  const canEdit = isAdmin || roles.includes("品管組執行幹事");
  // v1.89.70（規格 6）：批次完成審閱的執行者為品管組內執行幹事級以上
  // （執行幹事、副召集人、召集人，含品管組-前綴的角色／職稱）或管理員。
  const canBatchReview = canBatchCompleteReview({
    roles,
    title: user?.title ?? "",
    isAdmin,
  });
  const canSeeAll = canEdit;
  const actorId = user?.staffId ?? "demo";
  const actorName = user?.name ?? "展示使用者";

  const [docs, setDocs] = useState<GuidelineDoc[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [keywordDraft, setKeywordDraft] = useState("");
  const [keyword, setKeyword] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [subCategoryFilter, setSubCategoryFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  // 組織架構（2026-12-05，Q8 B）：負責審核的品管組／工作小組。
  // groups＋units 只讀一次（自動帶入與下拉選項用）；scope 用人員 memberships 供五關組別限定。
  const [reviewGroups, setReviewGroups] = useState<OrgGroupInput[]>([]);
  const [reviewUnits, setReviewUnits] = useState<OrgUnitInput[]>([]);
  const [reviewGroupFilter, setReviewGroupFilter] = useState("");
  // 年份／年別：照抄指標管理（總覽）定義與選項——年份為今年往前 2 年～往後 1 年，
  // 年別跟隨系統管理「統計週期」設定（不可手動切換）；兩者皆為年度上下文，
  // 不隱藏文件列（文件無年度生命週期欄位可對應）。
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [statsCycle, setStatsCycle] = useState<"year" | "academic">("year");
  const [selectedId, setSelectedId] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [draft, setDraft] = useState<GuidelineDoc | null>(null);
  // v1.89.27：審查表（提出審閱／修訂／廢止一律先開審查表，送出後建案、進五關）
  // v1.89.39-review-flow-v2-ui：制定亦走審查表案（kind 加「制定」）；建案為
  // 「待完成內容」（暫存），提出人填完 wizard 內容後送組長。
  const [reviewFormTarget, setReviewFormTarget] = useState<{ doc: GuidelineDoc; kind: ReviewCaseKind } | null>(null);
  // 提出 modal 本次建案的負責組別（開表單時解析好寫入 state，送出時直接建案；v1.89.62 起 modal 不再顯示／改選）。
  const [reviewFormGroupId, setReviewFormGroupId] = useState("");
  const [reviewFormWorkGroupId, setReviewFormWorkGroupId] = useState("");
  // 送審中重提提示（示意圖）：已有進行中審查表案時不直接開表單，先彈提示、導向審核作業。
  const [pendingCasePrompt, setPendingCasePrompt] = useState<{ doc: GuidelineDoc; openCase: ReviewCase } | null>(null);
  const [reviewFormMain, setReviewFormMain] = useState("");
  // v4 Q2：影響範圍欄位已刪除（state 一併移除）。
  const [reviewFormAlternative, setReviewFormAlternative] = useState("");
  // v4 申請時選擇（Q1 規格第 1 關／Q6 A）：對應指標勾選＋對應清單、
  // 護理指標類別另選、衛教媒體形式另選（皆記在案內，不回寫主檔子類）。
  const [reviewFormNeedsIndicator, setReviewFormNeedsIndicator] = useState(false);
  const [reviewFormLinkedIds, setReviewFormLinkedIds] = useState<string[]>([]);
  const [reviewFormIndicatorChoice, setReviewFormIndicatorChoice] = useState("");
  const [reviewFormEduMedia, setReviewFormEduMedia] = useState("");
  // v1.89.69，問題 1：reviewFormIndicators 只放「已對應／已選取」的指標
  // （開 Modal 時按 id 單取，最多 2 支），不再是全量清單。
  const [reviewFormIndicators, setReviewFormIndicators] = useState<{ id: string; code: string; name: string; owners: string[] }[]>([]);
  // v1.89.69，問題 1：對應指標改可搜尋單選——關鍵字、搜尋結果（上限 20 筆）、
  // 搜尋中、超過上限旗標；全量清單只在勾選且輸入關鍵字後才延遲載入
  // （pool ref；refCache 快取，同一工作階段只取一次），開 Modal 不再全取。
  const [reviewFormIndicatorQuery, setReviewFormIndicatorQuery] = useState("");
  const [reviewFormIndicatorResults, setReviewFormIndicatorResults] = useState<{ id: string; code: string; name: string; owners: string[] }[]>([]);
  const [reviewFormIndicatorSearching, setReviewFormIndicatorSearching] = useState(false);
  const [reviewFormIndicatorTruncated, setReviewFormIndicatorTruncated] = useState(false);
  const reviewFormIndicatorPoolRef = useRef<{ id: string; code: string; name: string; owners: string[] }[] | null>(null);
  const reviewFormIndicatorSearchSeqRef = useRef(0);
  // v1.89.69，問題 1：對應指標關鍵字搜尋——只在修訂 Modal 開著、勾選
  // 「需要修改對應護理指標」且有關鍵字時才查詢；未輸入關鍵字不渲染、不查詢。
  useEffect(() => {
    if (!reviewFormTarget || reviewFormTarget.kind !== "修訂" || !reviewFormNeedsIndicator) return;
    const keyword = reviewFormIndicatorQuery.trim();
    if (!keyword) {
      setReviewFormIndicatorResults([]);
      setReviewFormIndicatorTruncated(false);
      setReviewFormIndicatorSearching(false);
      return;
    }
    const seq = ++reviewFormIndicatorSearchSeqRef.current;
    setReviewFormIndicatorSearching(true);
    void (async () => {
      try {
        if (!reviewFormIndicatorPoolRef.current) {
          const iSnap = await loadRefCollection("indicators");
          reviewFormIndicatorPoolRef.current = iSnap.docs.map((entry) => {
            const data = entry.data() as Record<string, unknown>;
            return {
              id: entry.id,
              code: typeof data.code === "string" ? data.code : entry.id,
              name: typeof data.name === "string" ? data.name : entry.id,
              owners: Array.isArray(data.owners) ? data.owners.map(String) : [],
            };
          });
        }
        if (reviewFormIndicatorSearchSeqRef.current !== seq) return;
        const { results, truncated } = filterIndicatorsByKeyword(reviewFormIndicatorPoolRef.current, keyword);
        setReviewFormIndicatorResults(results);
        setReviewFormIndicatorTruncated(truncated);
      } catch {
        if (reviewFormIndicatorSearchSeqRef.current !== seq) return;
        setReviewFormIndicatorResults([]);
        setReviewFormIndicatorTruncated(false);
      } finally {
        if (reviewFormIndicatorSearchSeqRef.current === seq) setReviewFormIndicatorSearching(false);
      }
    })();
  }, [reviewFormTarget, reviewFormNeedsIndicator, reviewFormIndicatorQuery]);
  const [reviewFormUsers, setReviewFormUsers] = useState<OrgUserInput[]>([]);
  const [reviewFormSaving, setReviewFormSaving] = useState(false);
  // v1.89.45 包 C：專家自選 2 位（Q1 A；廢止案無專家關）＋提出時夾帶送審檔案。
  // v1.89.48：系統內候選或手填院外專家並用，合計 2 位。
  // v1.89.63，Q2 B：制定亦為 2 位專家（與修訂／審閱相同）。
  const [reviewFormExperts, setReviewFormExperts] = useState<[ExpertPick, ExpertPick]>([
    emptyExpertPick(),
    emptyExpertPick(),
  ]);
  // v1.89.63，Q3：院外專家審查結果由申請人在提案時代填（一格一筆：通過／需修改＋
  // 代填意見；需修改者擋下送出，請先修正內容再提）。系統內專家不填此筆。
  const [reviewFormExpertResults, setReviewFormExpertResults] = useState<
    [{ result: "通過" | "需修改"; note: string }, { result: "通過" | "需修改"; note: string }]
  >([
    { result: "通過", note: "" },
    { result: "通過", note: "" },
  ]);
  const updateReviewFormExpertResult = (
    index: 0 | 1,
    patch: Partial<{ result: "通過" | "需修改"; note: string }>,
  ) => {
    setReviewFormExpertResults((current) => {
      const next: [
        { result: "通過" | "需修改"; note: string },
        { result: "通過" | "需修改"; note: string },
      ] = [{ ...current[0] }, { ...current[1] }];
      next[index] = { ...next[index], ...patch };
      return next;
    });
  };
  const updateReviewFormExpert = (index: 0 | 1, pick: ExpertPick) => {
    setReviewFormExperts((current) => {
      const next: [ExpertPick, ExpertPick] = [current[0], current[1]];
      next[index] = pick;
      return next;
    });
  };
  // v1.89.67，Q2 B：制定時本次文件區手動填寫編號、名稱、負責單位（版次空白，
  // 開 Modal 時以草稿現值預填，送出時寫回文件）。
  const [reviewFormCreateCode, setReviewFormCreateCode] = useState("");
  const [reviewFormCreateName, setReviewFormCreateName] = useState("");
  const [reviewFormCreateOwnerUnit, setReviewFormCreateOwnerUnit] = useState("");
  // v1.89.67，Q5 A：系統內專家搜尋字串（職編或姓名），每格各自持有。
  const [reviewFormExpertQueries, setReviewFormExpertQueries] = useState<[string, string]>([
    "",
    "",
  ]);
  const updateReviewFormExpertQuery = (index: 0 | 1, query: string) => {
    setReviewFormExpertQueries((current) => {
      const next: [string, string] = [current[0], current[1]];
      next[index] = query;
      return next;
    });
  };
  // v1.89.67，Q5 A：專家自選一格改走共用 ExpertPickField——先選專家角色，
  // 再選系統內（職編或姓名搜尋）或系統外（手填院外專家）；院外審查結果代填保留。
  const expertPickField = (index: 0 | 1, label: string) => {
    const pick = reviewFormExperts[index];
    const other = reviewFormExperts[index === 0 ? 1 : 0];
    const otherStaffId = other.source === "internal" ? other.staffId : "";
    return (
      <ExpertPickField
        label={label}
        pick={pick}
        onChange={(next) => updateReviewFormExpert(index, next)}
        candidates={findExpertCandidates(reviewFormUsers, index === 0 ? "first" : "second").filter(
          (user) => user.staffId !== otherStaffId,
        )}
        query={reviewFormExpertQueries[index]}
        onQueryChange={(query) => updateReviewFormExpertQuery(index, query)}
        proxyResult={reviewFormExpertResults[index]}
        onProxyResultChange={(patch) => updateReviewFormExpertResult(index, patch)}
      />
    );
  };
  const [reviewFormFiles, setReviewFormFiles] = useState<File[]>([]);
  // v1.89.63，Q1 A：制定／修訂在提案 Modal 當場填完的審核表狀態——
  // 確認事項顯示項目（開 Modal 時依類別／子類／流程解析）、逐項勾選狀態、
  // 列級簽名欄、衛教民眾簽名（僅衛教教材需要）；送出時一併寫入案件。
  // v1.89.67，Q6 B：廢止亦顯示確認事項區（推翻 v1.89.63 Q4 B）；
  // 審閱（Q5 B）不顯示確認事項區，此組 state 保持空值。
  const [reviewFormProposalItems, setReviewFormProposalItems] = useState<ReviewFormCheckItem[]>([]);
  const [reviewFormChecklist, setReviewFormChecklist] = useState<ReviewFormChecklistItemState[]>([]);
  const [reviewFormSignatures, setReviewFormSignatures] = useState<ReviewFormSignatureState[]>([]);
  const [reviewFormPublicSignature, setReviewFormPublicSignature] = useState<PublicSignatureState | null>(null);
  const [reviewFormPublicNeeded, setReviewFormPublicNeeded] = useState(false);
  const [reviewFormChecklistOpen, setReviewFormChecklistOpen] = useState(true);
  // v1.89.73：提案送出遺漏清單（Modal 內顯示、點按跳轉、紅框標示）——
  // 送出鈕可點，點後依 01／02／03／04 列出全部遺漏、擋下送出。
  const [reviewFormSubmitMissing, setReviewFormSubmitMissing] = useState<ProposalMissingItem[]>([]);
  const [reviewFormSubmitError, setReviewFormSubmitError] = useState("");
  const [reviewFormHighlightId, setReviewFormHighlightId] = useState("");
  const computeProposalMissing = (): ProposalMissingItem[] => {
    if (!reviewFormTarget) return [];
    return buildProposalMissingList({
      kind: reviewFormTarget.kind,
      codeRequired: true,
      codeLabel: "文件編號",
      nameLabel: "文件名稱",
      createCode: reviewFormCreateCode,
      createName: reviewFormCreateName,
      main: reviewFormMain,
      items: reviewFormProposalItems,
      checklist: reviewFormChecklist,
      formSignatures: reviewFormSignatures,
      publicSignatureNeeded: reviewFormPublicNeeded,
      publicSignature: reviewFormPublicSignature,
      experts: reviewFormExperts,
      expertResults: reviewFormExpertResults,
      filesCount: reviewFormFiles.length,
      candidatesByPick: [
        findExpertCandidates(reviewFormUsers, "first"),
        findExpertCandidates(reviewFormUsers, "second"),
      ],
    }).items;
  };
  const focusProposalMissingItem = (item: ProposalMissingItem) => {
    if (item.section === "02" && !reviewFormChecklistOpen) setReviewFormChecklistOpen(true);
    setReviewFormHighlightId(item.targetId);
    const delay = item.section === "02" && !reviewFormChecklistOpen ? 100 : 0;
    window.setTimeout(
      () => document.getElementById(item.targetId)?.scrollIntoView({ behavior: "smooth", block: "center" }),
      delay,
    );
  };
  // 遺漏清單顯示期間，使用者補填一項即即時更新清單（修完最後一項清單消失）。
  useEffect(() => {
    if (reviewFormSubmitMissing.length === 0 || !reviewFormTarget) return;
    const next = computeProposalMissing();
    setReviewFormSubmitMissing(next);
    if (next.length === 0) setReviewFormSubmitError("");
    else if (!next.some((entry) => entry.targetId === reviewFormHighlightId)) setReviewFormHighlightId("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reviewFormChecklist, reviewFormSignatures, reviewFormPublicSignature, reviewFormExperts, reviewFormExpertResults, reviewFormFiles, reviewFormCreateCode, reviewFormCreateName, reviewFormMain]);

  // 第 2 期：審核流程狀態
  const [settings, setSettings] = useState<DocumentApprovalSettings | null>(null);
  const [formalOnly, setFormalOnly] = useState(false);
  // 查詢後顯示（2026-12-05）：進頁不載入、不渲染清單；按「查詢」才首次載入，
  // 並把草稿篩選條件一次套用為正式條件；下拉改動本身不再即時重算清單。
  const [hasSearched, setHasSearched] = useState(false);
  const [dataLoaded, setDataLoaded] = useState(false);
  const [appliedCategory, setAppliedCategory] = useState("");
  const [appliedSubCategory, setAppliedSubCategory] = useState("");
  const [appliedStatus, setAppliedStatus] = useState("");
  const [appliedReviewGroup, setAppliedReviewGroup] = useState("");
  const [appliedFormalOnly, setAppliedFormalOnly] = useState(false);
  // 統計卡篩選（2026-12-06）：逾期卡設 overdueOnly 旗標；新增卡設 rawStatus="草稿"
  //（嚴格版，狀態下拉三種值無「草稿」選項，故另以原始狀態篩選）。
  const [appliedOverdueOnly, setAppliedOverdueOnly] = useState(false);
  const [appliedRawStatus, setAppliedRawStatus] = useState("");
  // 分頁：每頁 50 筆。
  const [page, setPage] = useState(1);
  // 備註改為點開才編輯（清單每列不再放兩組日期輸入框）。
  const [notesEditId, setNotesEditId] = useState("");
  const [newNoteText, setNewNoteText] = useState("");
  // 第 4 期：定期修審案（載入時系統自動派案；提醒管道為系統內清單）
  // v1.89.50：定期修審展開區塊已移除（改由文件管理設定頁的每類別修審提醒
  // 設定接手）；自動派案邏輯保留，改讀每類別修審提醒設定。
  const [reviewCases, setReviewCases] = useState<DocumentReviewCase[]>([]);
  const autoAssignedRef = useRef(false);
  // v1.89.27：審查表案（reviewCases；提出審閱／修訂／廢止／制定的審查表案件）
  const [approvalCases, setApprovalCases] = useState<ReviewCase[]>([]);
  // 第 5 期：批次匯入
  const [importOpen, setImportOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importResults, setImportResults] = useState<{ fileName: string; imported: number; overwritten?: number; errors: string[]; warnings: string[]; skipped: string[]; overwrites?: string[]; code?: string; version?: string }[]>([]);
  const importFileRef = useRef<HTMLInputElement>(null);
  const importWordFileRef = useRef<HTMLInputElement>(null);
  // v1.89.30：匯入寫入前比對（確認後才寫入）＋清單勾選批次處理
  const [importPlan, setImportPlan] = useState<ImportPlan | null>(null);
  const [importConfirming, setImportConfirming] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [batchReviewOpen, setBatchReviewOpen] = useState(false);
  const [batchReviewDate, setBatchReviewDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);
  const [batchDeleteText, setBatchDeleteText] = useState("");
  const [batchBusy, setBatchBusy] = useState(false);
  // v1.89.65：衛教教材類別批次更正（僅管理員按鈕）——執行中／執行結果。
  const [healthEduFixRunning, setHealthEduFixRunning] = useState(false);
  const [healthEduFixResult, setHealthEduFixResult] = useState<{ matched: number; updated: number; failed: string[] } | null>(null);

  // 回傳載入的列（成功）或 null（失敗，錯誤已顯示）；匯入前需先確保資料已載入時用。
  const reload = useCallback(async (): Promise<GuidelineDoc[] | null> => {
    setLoading(true);
    setError("");
    try {
      const rows = await loadGuidelineDocs();
      setDocs(rows);
      // 第 4 期：定期修審案一併載入；系統自動派案（T4-2 定案）——到期正式文件
      // 無進行中審閱案即建案（只由管理員／幹事執行一次寫入，寫入失敗不擋清單）。
      // 提醒管道為系統內清單，不發 LINE、不做即時通知。
      try {
        const cases = await loadReviewCases();
        setReviewCases(cases);
        const today = new Date().toISOString().slice(0, 10);
        const refreshed = cases.map((item) => refreshReviewCaseStatus(item, today));
        const overdueChanged = refreshed.filter((item, index) => item.status !== cases[index].status);
        const reviewSettings = await loadApprovalSettings();
        const created = canEdit
          ? autoAssignReviewCases(rows, refreshed, { id: actorId, name: actorName }, today, reviewSettings)
          : [];
        for (const item of overdueChanged) {
          await saveReviewCase(item, { id: actorId, name: actorName }, "審閱案逾期", `到期日 ${item.dueDate} 已過，狀態改記逾期`);
        }
        for (const item of created) {
          await saveReviewCase(item, { id: actorId, name: actorName }, "系統自動派案", `${item.kind}到期，派給文件負責人 ${item.assignedName || item.assignedTo}`);
        }
        if (overdueChanged.length > 0 || created.length > 0) {
          setReviewCases([...refreshed.filter((item) => !created.some((c) => c.id === item.id)), ...created]);
        }
        autoAssignedRef.current = true;
      } catch {
        /* 審閱案載入／派案失敗不擋文件清單 */
      }
      // v1.89.27：審查表案一併載入（清單追蹤提示、重複提案阻擋、修訂送審中編輯放行用）；
      // 載入失敗不擋文件清單。
      try {
        setApprovalCases(await loadApprovalCases());
      } catch {
        /* 審查表案載入失敗不擋文件清單 */
      }
      setDataLoaded(true);
      return rows;
    } catch (cause) {
      setError(toErrorMessage(cause, "無法載入文件資料；請確認登入狀態與資料權限。"));
      return null;
    } finally {
      setLoading(false);
    }
  }, [canEdit, actorId, actorName]);

  // v1.89.65：衛教教材類別批次更正（僅管理員）——呼叫資料層批次函式，
  // 跑完重新載入清單，讓更正後的類別立刻顯示；結果顯示更正筆數與
  // 失敗編號；重跑應為 0 筆更新（冪等）。執行中按鈕 disable 防重複點擊。
  // 批次函式簽名不帶操作人，故本處不寫 auditLogs（不以假身分偽造稽核）。
  const runHealthEduCategoryFix = useCallback(async () => {
    if (healthEduFixRunning) return;
    setHealthEduFixRunning(true);
    setHealthEduFixResult(null);
    try {
      const result = await batchFixHealthEduCategory();
      setHealthEduFixResult(result);
      await reload();
    } catch (cause) {
      setError(toErrorMessage(cause, "批次更正衛教類別失敗；請稍後再試。"));
    } finally {
      setHealthEduFixRunning(false);
    }
  }, [healthEduFixRunning, reload]);

  // 七篩選統一草稿化（2026-12-06）：草稿條件按「搜尋」才一次套用為正式條件；
  // 統計卡點卡亦走同一套用（卡片只動狀態／逾期／原始狀態條件，其餘不動）。
  const applySearchValues = useCallback(async (values: {
    keyword: string;
    category: string;
    subCategory: string;
    status: string;
    reviewGroup: string;
    formalOnly: boolean;
    overdueOnly: boolean;
    rawStatus: string;
  }) => {
    setKeyword(values.keyword);
    setAppliedCategory(values.category);
    setAppliedSubCategory(values.subCategory);
    setAppliedStatus(values.status);
    setAppliedReviewGroup(values.reviewGroup);
    setAppliedFormalOnly(values.formalOnly);
    setAppliedOverdueOnly(values.overdueOnly);
    setAppliedRawStatus(values.rawStatus);
    setPage(1);
    setHasSearched(true);
    // v1.89.30：篩選結果改變時清除勾選（勾選以當次篩選結果為範圍，避免誤選已不在清單的列）。
    setSelectedIds(new Set());
    if (!dataLoaded) await reload();
  }, [dataLoaded, reload]);

  // 查詢（2026-12-05）：首次按查詢才載入資料（進頁不載入）；之後按查詢只把
  // 草稿條件一次套用為正式篩選條件，不重讀資料庫（資料已全量在記憶體，篩選在
  // 客戶端做；要重讀請按清單右上「重新載入」）。
  const runSearch = useCallback(async () => {
    // v1.89.50：篩選列的類別是畫面標籤，套用時轉底層（類別，子類）再比對；
    // 標籤自帶子類（例如專科照護標準→專科）時，子類下拉未選即以該子類為準。
    const categoryTarget = categoryFilter ? documentCategoryTarget(categoryFilter) : null;
    await applySearchValues({
      keyword: keywordDraft,
      category: categoryTarget ? categoryTarget.category : "",
      subCategory: subCategoryFilter || (categoryTarget?.subCategory ?? ""),
      status: statusFilter,
      reviewGroup: reviewGroupFilter,
      formalOnly,
      overdueOnly: appliedOverdueOnly,
      rawStatus: appliedRawStatus,
    });
  }, [applySearchValues, keywordDraft, categoryFilter, subCategoryFilter, statusFilter, reviewGroupFilter, formalOnly, appliedOverdueOnly, appliedRawStatus]);

  // 統計卡點卡（2026-12-06）：設對應篩選＋自動搜尋、跳第 1 頁；再點同一張取消。
  // 其餘篩選條件（年份／類別／子類／品管組／關鍵字）維持原值；草稿同步跟著改，
  // 以免篩選列顯示與實際套用的條件不一致。
  const onStatCardClick = useCallback(async (key: DocStatCardKey) => {
    const active: DocStatCardKey | "" = appliedOverdueOnly
      ? "overdue"
      : appliedRawStatus === "草稿"
        ? "draft"
        : appliedStatus === "送審中"
          ? "inReview"
          : appliedStatus === "" && !appliedOverdueOnly && appliedRawStatus === ""
            ? "total"
            : "";
    const next = key === active ? "total" : key;
    const status = next === "inReview" ? "送審中" : "";
    const overdueOnly = next === "overdue";
    const rawStatus = next === "draft" ? "草稿" : "";
    setStatusFilter(status);
    await applySearchValues({
      keyword,
      category: appliedCategory,
      subCategory: appliedSubCategory,
      status,
      reviewGroup: appliedReviewGroup,
      formalOnly: appliedFormalOnly,
      overdueOnly,
      rawStatus,
    });
  }, [appliedOverdueOnly, appliedRawStatus, appliedStatus, applySearchValues, keyword, appliedCategory, appliedSubCategory, appliedReviewGroup, appliedFormalOnly]);

  // 年別跟隨系統管理「統計週期」設定（與指標管理、排程頁、結果分析頁讀同一份
  // systemParams/config；讀不到就用預設「年度」）。
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const snap = await getCachedRef(SYSTEM_CONFIG_KEY, () =>
          getDocCacheFirst(doc(getFirebaseDb(), "systemParams", "config")),
        );
        if (cancelled) return;
        const data = snap.data() as Record<string, unknown> | undefined;
        setStatsCycle(data?.statsCycle === "academic" ? "academic" : "year");
      } catch {
        if (!cancelled) setStatsCycle("year");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // 審核設定（模板＋T4 佔位）：讀不到／未建過時用預設，頁面不因此報錯。
  useEffect(() => {
    let alive = true;
    loadApprovalSettings()
      .then((value) => {
        if (!alive) return;
        setSettings(value);
      })
      .catch(() => { if (alive) setSettings(null); });
    return () => { alive = false; };
  }, []);

  // 組織架構（2026-12-05，Q8 B）：品管組／工作小組／單位只讀一次，
  // 供負責審核組下拉與自動帶入；讀不到時下拉為空、自動帶入留空，不擋表單。
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const [gsnap, usnap] = await Promise.all([
          loadRefCollection("groups"),
          loadRefCollection("units"),
        ]);
        if (!alive) return;
        setReviewGroups(
          gsnap.docs.map((d) => {
            const data = d.data() as Record<string, unknown>;
            return {
              id: d.id,
              name: typeof data.name === "string" ? data.name : d.id,
              parentGroupId: typeof data.parentGroupId === "string" ? data.parentGroupId : "",
              reportChain: Array.isArray(data.reportChain) ? data.reportChain.map(String) : [],
            };
          }),
        );
        setReviewUnits(
          usnap.docs.map((d) => {
            const data = d.data() as Record<string, unknown>;
            return {
              code: d.id,
              name: typeof data.name === "string" ? data.name : d.id,
              groupId: typeof data.groupId === "string" ? data.groupId : "",
            };
          }),
        );
      } catch {
        if (alive) {
          setReviewGroups([]);
          setReviewUnits([]);
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  // 生效的文件類別清單（管理端設定＋六類初始值 fallback；設定未載入時全用初始值）。
  const documentCategories = useMemo(
    () => resolveDocumentCategories(settings),
    [settings],
  );

  // 生效的子類對照（依文件類別標籤；另補底層類別 key 供表單依 draft.category 取用）。
  const effectiveSubCategories = useMemo(() => {
    const byLabel = resolveDocumentSubCategories(settings?.subCategories ?? null, documentCategories);
    const out: Record<string, string[]> = { ...byLabel };
    for (const label of documentCategories) {
      out[documentCategoryTarget(label).category] = byLabel[label];
    }
    return out;
  }, [settings?.subCategories, documentCategories]);

  // 篩選列子類選項依類別連動：選了類別只列該類別子類；未選類別列全部子類。
  const filterSubCategories = useMemo(() => {
    if (categoryFilter) {
      return effectiveSubCategories[documentCategoryTarget(categoryFilter).category] ?? [];
    }
    const all: string[] = [];
    for (const label of documentCategories) {
      for (const sub of effectiveSubCategories[label] ?? []) {
        if (!all.includes(sub)) all.push(sub);
      }
    }
    return all;
  }, [categoryFilter, effectiveSubCategories, documentCategories]);

  // v1.89.27：新增一筆文字備註（多筆歷史保留，寫入主檔 notes 陣列；舊 workNotes
  // 四欄不動，內頁仍顯示上傳摘要）。失敗顯示錯誤，清單先樂觀更新。
  const addNote = async (item: GuidelineDoc) => {
    if (!canEdit) return;
    const text = newNoteText.trim();
    const result = addDocNote(item, text, { id: actorId, name: actorName });
    if (!result.ok || !result.doc) { setError(result.reason); return; }
    const value = result.doc;
    setDocs((current) => current.map((row) => (row.id === item.id ? value : row)));
    setNewNoteText("");
    try {
      await saveGuidelineDoc(value, { id: actorId, name: actorName }, "新增備註", `${item.code}｜${text}`);
      onAction("已新增備註");
    } catch (cause) {
      setError(toErrorMessage(cause, "備註儲存失敗，請確認文件管理權限與資料庫連線。"));
    }
  };

  // v1.89.34：審查表提出守衛（比照指標頁 reviewGuard）——審查中案件存在時，審閱／修訂／
  // 廢止入口直接停用並顯示原因（不再點了才彈提示）；編輯基本資料不經此守衛。
  // v1.89.34：審查表提出守衛（比照指標頁 reviewGuard）——審查中案件存在時，審閱／修訂／
  // 廢止入口直接停用並顯示原因（不再點了才彈提示）；編輯基本資料不經此守衛。
  // v1.89.39-review-flow-v2-ui：加「制定」（只有初版草稿可提）；進行中案件檢查
  // 已含 v2 狀態（待完成內容／待組長分派，見 reviewCases.openReviewCaseForTarget）。
  const reviewGuard = (item: GuidelineDoc, kind: ReviewCaseKind): string => {
    if (!canEdit) return "無文件管理寫入權限，請聯絡系統管理員";
    if (openReviewCaseForTarget(item.id, approvalCases)) {
      return "此文件已有進行中的審查表案，請先到「審核作業」追蹤。";
    }
    if (kind === "廢止") {
      if (item.status === "廢止") return "此文件已廢止。";
      return "";
    }
    if (kind === "制定") {
      if (item.status !== "草稿" || item.revisionOfVersion) {
        return "只有初版草稿可以提出制定。";
      }
      return "";
    }
    // 審閱／修訂：沿用現行狀態限制（正式或送審中可提）。
    // v1.89.62：修訂草稿（已發起修訂被退回，revisionOfVersion 有值）可重提修訂——
    // 舊內頁 submitDoc 的分流已隨審核流程區塊移除，改由清單「發起修訂」承接
    //（模型層 buildReviewCaseForDoc 本就接受修訂草稿重提）。
    if (item.status !== "正式" && item.status !== "送審中") {
      if (kind === "修訂" && item.revisionOfVersion) return "";
      return kind === "修訂"
        ? "只有正式文件可以發起修訂。"
        : "只有正式文件可以提出審閱。";
    }
    // v4 Q5 B：審閱只在審閱期限月才能發起（整月開放）；新增／修訂／廢止不受限。
    if (kind === "審閱") {
      const monthCheck = isReviewMonthOpen(item, settings?.review, todayLocalISODate());
      if (!monthCheck.allowed) return monthCheck.reason;
    }
    return "";
  };

  // v1.89.27：開審查表（提出審閱／修訂／廢止三分流；負責組／小組由文件自動帶入，
  // 送出後建案、文件改送審中，進入五關，不能直接生效）。
  // v1.89.39-review-flow-v2-ui：加「制定」；開表單時先解析負責組別
  // （子類設定＞類別／預設設定＞文件綁定＞自動帶入，見 resolveResponsibleGroupForDoc），
  // v1.89.62 起 modal 不再顯示／改選，解析值直接寫入 state、送出時建案（不回寫子類設定）。
  const openReviewForm = (item: GuidelineDoc, kind: ReviewCaseKind) => {
    if (!canEdit) return;
    const openCase = openReviewCaseForTarget(item.id, approvalCases);
    if (openCase) {
      // 已有進行中審查表案：不開表單，先彈提示、導向審核作業（示意圖）。
      setPendingCasePrompt({ doc: item, openCase });
      return;
    }
    setReviewFormMain("");
    setReviewFormAlternative("");
    // v4 Q1／Q6：申請時選擇重置；對應指標預設為文件主檔現有對應。
    setReviewFormNeedsIndicator(false);
    setReviewFormLinkedIds([...(item.relatedIndicatorIds ?? [])]);
    // v1.89.69，問題 1：搜尋狀態重置；全量指標池清空，改為勾選且輸入關鍵字
    // 後才延遲載入（見搜尋 effect），開 Modal 不再全取。
    setReviewFormIndicatorQuery("");
    setReviewFormIndicatorResults([]);
    setReviewFormIndicatorSearching(false);
    setReviewFormIndicatorTruncated(false);
    reviewFormIndicatorPoolRef.current = null;
    setReviewFormIndicatorChoice("");
    setReviewFormEduMedia("");
    setReviewFormExperts([emptyExpertPick(), emptyExpertPick()]);
    setReviewFormExpertResults([
      { result: "通過", note: "" },
      { result: "通過", note: "" },
    ]);
    setReviewFormFiles([]);
    setReviewFormCreateCode(item.code);
    setReviewFormCreateName(item.name);
    setReviewFormCreateOwnerUnit(item.ownerUnit);
    setReviewFormExpertQueries(["", ""]);
    // v1.89.63，Q1 A：制定／修訂開 Modal 即帶出該類別／流程的確認事項
    // （與 wizard 第 2 關同一組顯示項目：子類篩選＋欄位設定），提案當場填完；
    // v1.89.67，Q6 B：廢止亦帶出確認事項（推翻 Q4 B）；審閱（Q5 B）不顯示。
    const proposalNeedsForm = kind === "制定" || kind === "修訂" || kind === "廢止";
    const proposalItems = proposalNeedsForm
      ? resolveWizardCheckItems(
          resolveCaseReviewFormTemplate(
            resolveEffectiveReviewCheckItems(settings, item.category, item.subCategory, kind),
            item.category,
          ),
          resolveReviewFormFields(settings?.reviewFormFields ?? {}, item.category, item.subCategory),
          item.subCategory,
        )
      : [];
    setReviewFormProposalItems(proposalItems);
    setReviewFormChecklist(buildInitialProposalChecklist(proposalItems));
    setReviewFormSignatures([]);
    setReviewFormPublicSignature(null);
    setReviewFormPublicNeeded(
      proposalNeedsForm &&
        resolveCaseReviewFormTemplate(
          resolveEffectiveReviewCheckItems(settings, item.category, item.subCategory, kind),
          item.category,
        ).publicSignature === true,
    );
    setReviewFormChecklistOpen(true);
    const resolution = resolveResponsibleGroupForDoc({
      settings,
      category: item.category,
      subCategory: item.subCategory,
      docGroup: { reviewGroupId: item.reviewGroupId, reviewWorkGroupId: item.reviewWorkGroupId },
      ownerUnit: item.ownerUnit,
      groups: reviewGroups,
      units: reviewUnits,
    });
    setReviewFormGroupId(resolution.reviewGroupId);
    setReviewFormWorkGroupId(resolution.reviewWorkGroupId);
    setReviewFormTarget({ doc: item, kind });
    setReviewFormSubmitMissing([]);
    setReviewFormSubmitError("");
    setReviewFormHighlightId("");
    setError("");
    // v1.89.69，問題 1：開 Modal 只取文件已對應的指標（按 id 單取，最多 2 支，
    // 供「已有 2 支」唯讀顯示與已選項顯示），不再全量載入 indicators。
    void (async () => {
      try {
        const linkedIds = [...(item.relatedIndicatorIds ?? [])]
          .map((id) => id.trim())
          .filter(Boolean);
        if (linkedIds.length === 0) {
          setReviewFormIndicators([]);
          return;
        }
        const loaded: { id: string; code: string; name: string; owners: string[] }[] = [];
        for (const id of linkedIds) {
          try {
            const snap = await getDocCacheFirst(doc(getFirebaseDb(), "indicators", id));
            if (!snap.exists()) continue;
            const data = snap.data() as Record<string, unknown>;
            loaded.push({
              id: snap.id,
              code: typeof data.code === "string" ? data.code : snap.id,
              name: typeof data.name === "string" ? data.name : snap.id,
              owners: Array.isArray(data.owners) ? data.owners.map(String) : [],
            });
          } catch {
            // 單支已對應指標讀不到時跳過，不擋開表單。
          }
        }
        setReviewFormIndicators(loaded);
      } catch {
        setReviewFormIndicators([]);
      }
    })();
    void (async () => {
      try {
        const snap = await loadRefCollection("users");
        setReviewFormUsers(snap.docs.map((entry) => {
          const data = entry.data() as Record<string, unknown>;
          return {
            staffId: entry.id,
            name: typeof data.name === "string" ? data.name : entry.id,
            unitCode: typeof data.unitCode === "string" ? data.unitCode : "",
            title: typeof data.title === "string" ? data.title : "",
            // v1.89.72：進階層級（專家 N4 資格只認此欄位）。
            advancedLevel: typeof data.advancedLevel === "string" ? data.advancedLevel : "",
            memberships: parseMemberships(data.memberships, {
              roles: Array.isArray(data.roles) ? data.roles.map(String) : [],
              groupIds: Array.isArray(data.groupIds) ? data.groupIds.map(String) : [],
            }),
          };
        }));
      } catch {
        setReviewFormUsers([]);
      }
    })();
  };

  // v1.89.27：送出審查表——建審查表案（待完成內容）、文件改送審中、進五關。
  // 修訂先比對舊版快照產生 diff；廢止只改送審中，核准後才改廢止。
  // v1.89.39-review-flow-v2-ui：建案直接走模型 v2（狀態「待完成內容」、
  // flowVersion "v2"、五關／廢止三關）；負責組別用 modal 本次建案值
  // （options.responsibleGroup），scope 與預設承接人亦依該組別推導；
  // 文件本身綁定不因本次改選而改寫，只寫案件。
  const submitReviewForm = async () => {
    if (!reviewFormTarget || !canEdit) return;
    const { doc: item, kind } = reviewFormTarget;
    if (openReviewCaseForTarget(item.id, approvalCases)) {
      setReviewFormSubmitError("此文件已有進行中的審查表案，請先到「審核作業」追蹤。");
      return;
    }
    // v1.89.67，Q2 B：制定時編號／名稱／負責單位以本次手動填寫為準（版次空白，
    // 不動草稿版次）；未填編號或名稱時擋下。修訂／廢止／審閱沿用現行文件值。
    const docForSubmit =
      kind === "制定"
        ? {
            ...item,
            code: reviewFormCreateCode.trim(),
            name: reviewFormCreateName.trim(),
            ownerUnit: reviewFormCreateOwnerUnit.trim(),
          }
        : item;
    if (kind === "廢止") {
      const check = abolishPrecheck(item);
      if (!check.ok) { setReviewFormSubmitError(check.reason); return; }
    }
    // v1.89.73：送出時依 01／02／03／04 列出全部遺漏（Modal 內顯示、點按跳轉），
    // 沒填完擋下不給送；與畫面送出鈕同一口徑（buildProposalMissingList）。
    const submitMissing = computeProposalMissing();
    if (submitMissing.length > 0) {
      setReviewFormSubmitMissing(submitMissing);
      setReviewFormSubmitError(`尚有 ${submitMissing.length} 項未完成，請依下方清單補齊後再送出。`);
      focusProposalMissingItem(submitMissing[0]!);
      return;
    }
    setReviewFormSubmitMissing([]);
    setReviewFormSubmitError("");
    // 制定／修訂／廢止把提案時填好的審核表狀態一併寫入案件（審閱不傳）。
    const proposalNeedsForm = kind === "制定" || kind === "修訂" || kind === "廢止";
    let revisionDiff: string[] = [];
    if (kind === "修訂") {
      const oldVersion = item.status === "正式" ? item.version : item.revisionOfVersion;
      if (oldVersion) {
        const oldSnapshot = await loadGuidelineDocVersionSnapshot(item.id, oldVersion);
        revisionDiff = oldSnapshot
          ? diffGuidelineDoc(oldSnapshot, item)
          : [`舊版 ${oldVersion} 的快照不存在，無法比對新舊內容（請確認該版核准時是否已寫入快照）。`];
      }
    }
    const responsibleGroup = {
      reviewGroupId: reviewFormGroupId,
      reviewWorkGroupId: reviewFormWorkGroupId,
    };
    const scope = buildApprovalScope(responsibleGroup, reviewFormUsers);
    const leaderNames = (scope?.leaderIds ?? []).map(
      (id) => reviewFormUsers.find((user) => user.staffId === id)?.name ?? id,
    );
    // v1.89.63：各類帶入的流程優先（設定負責小組帶入模板複製而來；未帶入退回
    // 獨立流程模板，再退回公版。依案由取流程：修訂 8 關／制定 8 關／廢止 4 關）。
    const stepsForDoc = resolveCategoryFlowSteps(settings, item.category, item.subCategory, kind);
    // v1.89.34：建案時快照審核表欄位設定（子類設定變更不影響已建案件）。
    const fieldsForDoc = resolveReviewFormFields(settings?.reviewFormFields ?? {}, item.category, item.subCategory);
    // v1.89.56：建案時快照確認項目文字（設定值或 Word 2024 預設；管理員改寫後舊案不跟著變）。
    // v1.89.57：矩陣解析改按類別＋流程（定／修／廢）找適用的列。
    const checkItemsForDoc = resolveEffectiveReviewCheckItems(settings, item.category, item.subCategory, kind);
    // 2026-12-06 每關預設承接人（P1＋P2）：模板預設值已在 stepsForDoc 內，
    // 未填的關由該案負責組／小組即時推導補（D6 預設值），建案時快照進各關。
    // v4 Q11 A：督導由系統自動配對申請人所屬督導（同單位＞同品管組＞全院）。
    const applicantUser = reviewFormUsers.find((user) => user.staffId === actorId);
    const stepAssigneeDefaults = resolveStepAssigneeDefaults(stepsForDoc, {
      scope,
      reviewGroupId: responsibleGroup.reviewGroupId,
      reviewWorkGroupId: responsibleGroup.reviewWorkGroupId,
      users: reviewFormUsers,
      applicant: applicantUser,
    });
    // v1.89.45 包 C：專家由送審人自選（Q1 A；廢止案無專家關，不選）。
    // v1.89.48：系統內候選或手填院外專家並用，合計 2 位（v1.89.63，Q2 B：
    // 制定亦為 2 位）。未選齊／重複／不在候選名單時擋下，配合 submitCaseToLeader 的閘門。
    let expertDefaults = stepAssigneeDefaults;
    if (kind !== "廢止") {
      // v1.89.56：專家第 1 位含主治醫師，第 2 位只列部定教職或 N4（Word 2024），兩格逐格核對。
      const expertCandidatesByPick = [
        findExpertCandidates(reviewFormUsers, "first"),
        findExpertCandidates(reviewFormUsers, "second"),
      ];
      const expertCandidates = expertCandidatesByPick[0];
      const expertIndexes = stepsForDoc
        .map((step, index) => ({ step, index }))
        .filter(({ step }) => step.role === "專家")
        .map(({ index }) => index);
      const resolved = resolveExpertAssigneeDefaults(
        reviewFormExperts.slice(0, expertIndexes.length),
        expertIndexes,
        stepAssigneeDefaults,
        expertCandidates,
        expertCandidatesByPick,
      );
      if (!resolved.ok || !resolved.defaults) {
        setReviewFormSubmitError(resolved.reason);
        return;
      }
      expertDefaults = resolved.defaults;
    }
    // v1.89.73：確認事項＋院外專家意見檢核已由上方的送出遺漏清單同一口徑覆蓋。
    // v1.89.61，Q1 B：修訂提案對應指標單選（UI 為 radio；已有 2 支對應時
    // 整組保留、不可再加，見 resolveRevisionLinkedIndicatorIds）。
    const revisionLinkedIds =
      kind === "修訂"
        ? resolveRevisionLinkedIndicatorIds(item.relatedIndicatorIds ?? [], reviewFormLinkedIds[0] ?? "")
        : reviewFormLinkedIds;
    const result = buildReviewCaseForDoc(
      docForSubmit,
      kind,
      {
        revisionContent: kind === "修訂" ? reviewFormMain : "",
        abolishReason: kind === "廢止" ? reviewFormMain : "",
        submitNote: kind === "審閱" || kind === "制定" ? reviewFormMain : "",
        impactScope: "",
        alternativeDoc: reviewFormAlternative,
        revisionDiff,
      },
      stepsForDoc,
      { leaderIds: scope?.leaderIds ?? [], leaderNames, convenerIds: scope?.convenerIds ?? [] },
      { id: actorId, name: actorName },
      approvalCases,
      {
        reviewFormFields: fieldsForDoc,
        checkItems: checkItemsForDoc,
        // v1.89.63，Q1 A：制定／修訂把提案時填好的審核表狀態一併寫入案件；
        // v1.89.67，Q6 B：廢止亦同（審閱不傳，維持舊行為）；
        // Q3：院外專家代填結果一併寫入
        // （兩位皆院外時兩關建案即核准，現行待審關直接落在督導）。
        formChecklist: proposalNeedsForm ? reviewFormChecklist : undefined,
        formSignatures: proposalNeedsForm ? reviewFormSignatures : undefined,
        publicSignature:
          proposalNeedsForm && reviewFormPublicNeeded ? reviewFormPublicSignature : undefined,
        expertProxyResults:
          kind === "廢止"
            ? undefined
            : reviewFormExperts.map((pick, index) => ({
                approved:
                  pick.source === "internal"
                    ? true
                    : reviewFormExpertResults[index]?.result !== "需修改",
                note:
                  pick.source === "internal"
                    ? ""
                    : (reviewFormExpertResults[index]?.note ?? "").trim(),
              })),
        stepAssigneeDefaults: expertDefaults,
        responsibleGroup,
        flowVersion: "v4",
        // v4 Q1／Q6：申請時選擇記在案內（不回寫主檔子類）。
        needsLinkedIndicatorRevision: kind === "修訂" ? reviewFormNeedsIndicator : false,
        linkedIndicatorIds: kind === "修訂" ? revisionLinkedIds : [...(item.relatedIndicatorIds ?? [])],
        indicatorSubCategoryChoice: item.category === "護理指標" ? reviewFormIndicatorChoice : "",
        eduMediaKind: item.category === "衛教教材" ? reviewFormEduMedia : "",
      },
    );
    if (!result.ok || !result.reviewCase || !result.doc) { setReviewFormSubmitError(result.reason); return; }
    // v4 Q6：提出修訂時一併建立／更新文件↔指標對應（只影響主檔對應欄位）。
    const docToSave =
      kind === "修訂" && (item.category === "照護標準" || item.category === "護理技術" || item.category === "作業指導書")
        ? linkDocToIndicators(result.doc, revisionLinkedIds)
        : result.doc;
    setReviewFormSaving(true);
    setReviewFormSubmitError("");
    // v1.89.45 包 C：提出時夾帶送審檔案（Storage 上傳＋addCaseAttachment，動作「提出」；
    // 上傳失敗時整案不建立，錯誤直接顯示）。
    let caseToSave = result.reviewCase;
    try {
      for (const file of reviewFormFiles) {
        const uploaded = await uploadReviewAttachment(file, result.reviewCase.id);
        const added = addCaseAttachment(
          caseToSave,
          {
            fileName: uploaded.fileName,
            fileUrl: uploaded.fileUrl,
            driveFileId: uploaded.driveFileId,
            stepIndex: -1,
            action: "提出",
            size: uploaded.size,
            mimeType: uploaded.mimeType,
          },
          { id: actorId, name: actorName },
        );
        if (!added.ok || !added.reviewCase) throw new Error(added.reason);
        caseToSave = added.reviewCase;
      }
    } catch (cause) {
      setReviewFormSubmitError(
        toErrorMessage(cause, "送審檔案上傳失敗：請確認檔案未超過 10MB、網路連線正常，且 Google Drive 附件服務已設定完成。"),
      );
      setReviewFormSaving(false);
      return;
    }
    try {
      // v1.89.63，Q1 A：制定／修訂／廢止提案已填完，建案後直接送出（不再暫存
      // 「待完成內容」等 wizard 補填）：制定／修訂進審核中開始專家審查，
      // 廢止待組長分派；審閱維持現況（待完成內容，之後到審核作業完成內容再送出）。
      // 送出失敗時整案不建立（文件狀態亦不改送審中），錯誤直接顯示。
      let caseToSubmit = caseToSave;
      if (kind !== "審閱") {
        const submitTemplate = resolveCaseReviewFormTemplate(checkItemsForDoc, item.category);
        const submitFields = resolveWizardCheckItems(submitTemplate, fieldsForDoc, item.subCategory);
        const readiness = isReviewFormReadyForLeader(caseToSave, {
          template: submitTemplate,
          fields: submitFields,
          subCategory: item.subCategory,
        });
        const submitted = submitCaseToLeader(
          caseToSave,
          { id: actorId, name: actorName, isAdmin },
          { ready: readiness.ready, reasons: readiness.reasons },
        );
        if (!submitted.ok || !submitted.reviewCase) {
          setReviewFormSubmitError(submitted.reason);
          return;
        }
        caseToSubmit = submitted.reviewCase;
      }
      const submitStatusNote =
        kind === "審閱"
          ? "待完成內容（請到審核作業完成審查表內容後送出）"
          : caseToSubmit.status === "審核中"
            ? "審核中（審核表已於提案時完成，開始專家審查）"
            : "待組長分派（廢止案，待組長收案送行政審查）";
      await saveApprovalCase(caseToSubmit, { id: actorId, name: actorName }, `提出${kind}審查表`, `${docForSubmit.code}｜${docForSubmit.name}｜${submitStatusNote}`);
      await saveGuidelineDoc(docToSave, { id: actorId, name: actorName }, `提出${kind}審查表`, `${docForSubmit.code}｜已送審中（審查表案${submitStatusNote}）`);
      // v1.89.61，Q6 B：送出修訂（且勾選需要修改對應護理指標）時，送出當下
      // 真的發提醒給對應指標負責人（做法 A 寫 notifications＋做法 B 案件內嵌紀錄）。
      // 提醒寫入失敗／無對應／無負責人都不擋送出：案件已建立，失敗者只留稽核。
      let remindedCount = 0;
      if (kind === "修訂" && reviewFormNeedsIndicator) {
        try {
          // v1.89.69，問題 1：提醒只取已選的指標（revisionLinkedIds：新選最多 1 支、
          // 已有 2 支時為該 2 支），不再依賴開 Modal 時的全量載入；記憶體內
          // （已對應／搜尋結果）找不到時才按 id 單取一支。
          const reminderSource = [...reviewFormIndicators, ...reviewFormIndicatorResults];
          const reminderIndicators: { id: string; code: string; name: string; owners: string[] }[] = [];
          for (const id of revisionLinkedIds) {
            const found = reminderSource.find((item) => item.id === id);
            if (found) {
              reminderIndicators.push(found);
              continue;
            }
            try {
              const snap = await getDocCacheFirst(doc(getFirebaseDb(), "indicators", id));
              if (!snap.exists()) continue;
              const data = snap.data() as Record<string, unknown>;
              reminderIndicators.push({
                id: snap.id,
                code: typeof data.code === "string" ? data.code : snap.id,
                name: typeof data.name === "string" ? data.name : snap.id,
                owners: Array.isArray(data.owners) ? data.owners.map(String) : [],
              });
            } catch {
              // 單支提醒對象讀不到時跳過，不擋送出。
            }
          }
          const reminderTargets = linkedIndicatorReminderTargets(
            { relatedIndicatorIds: revisionLinkedIds },
            reminderIndicators.map((indicator) => ({
              ...indicator,
              ownerNames: indicator.owners.map((id) => reviewFormUsers.find((user) => user.staffId === id)?.name ?? id),
            })),
          );
          if (reminderTargets.some((target) => target.ownerIds.some((id) => id.trim()))) {
            const sent = await createLinkedIndicatorReminders({
              reviewCaseId: caseToSubmit.id,
              docId: item.id,
              docCode: item.code,
              docName: item.name,
              targets: reminderTargets,
              createdBy: actorId,
              createdByName: actorName,
            });
            remindedCount = sent.notifiedStaffIds.length;
            if (sent.records.length > 0) {
              const caseWithReminders: ReviewCase = { ...caseToSubmit, linkedIndicatorReminders: sent.records };
              try {
                await saveApprovalCase(caseWithReminders, { id: actorId, name: actorName }, "建立對應指標提醒", `${item.code}｜已提醒對應指標負責人 ${sent.notifiedStaffIds.length} 位`);
                caseToSubmit = caseWithReminders;
              } catch {
                // 提醒紀錄寫回失敗不擋送出：通知本身已發出，案件詳情暫不顯示已提醒；
                // 寫入失敗已由 createLinkedIndicatorReminders 記稽核，此處不再重記。
              }
            }
          }
        } catch {
          // 提醒整段失敗不擋送出（案件已建立）；失敗已在寫入層記稽核。
        }
      }
      setApprovalCases((current) => [caseToSubmit!, ...current]);
      setDocs((current) => [docToSave, ...current.filter((row) => row.id !== docToSave.id)]);
      setReviewFormTarget(null);
      setReviewFormSubmitMissing([]);
      setReviewFormSubmitError("");
      setReviewFormHighlightId("");
      setReviewFormExperts([emptyExpertPick(), emptyExpertPick()]);
      setReviewFormExpertResults([
        { result: "通過", note: "" },
        { result: "通過", note: "" },
      ]);
      setReviewFormFiles([]);
      setReviewFormProposalItems([]);
      setReviewFormChecklist([]);
      setReviewFormSignatures([]);
      setReviewFormPublicSignature(null);
      setReviewFormCreateCode("");
      setReviewFormCreateName("");
      setReviewFormCreateOwnerUnit("");
      setReviewFormExpertQueries(["", ""]);
      // v1.89.63，Q1 A：送出後不自動跳審核作業 wizard（提案已填完），留在管理頁；
      // 進度查詢見「審核作業」。審閱仍是待完成內容，訊息指引到審核作業補填。
      const bothExternal =
        kind !== "廢止" && reviewFormExperts.every((pick) => pick.source === "external");
      onAction(
        kind === "審閱"
          ? `已提出審閱審查表，案件暫存為「待完成內容」，請到「審核作業」完成審查表內容後送出（開始專家審查，核准才生效）`
          : kind === "廢止"
            ? `已提出廢止審查表：審核表已在提案時完成，案件待組長收案送行政審查（組長→副召集人→召集人→公告），廢止核准後狀態才改廢止`
            : `已提出${kind}審查表：審核表已在提案時完成，案件已送${bothExternal ? "督導審查（兩位專家皆為院外，已跳過專家派送）" : "專家審查"}，核准才生效${remindedCount > 0 ? `；已提醒對應指標負責人 ${remindedCount} 位` : ""}`,
      );
    } catch (cause) {
      setReviewFormSubmitError(toErrorMessage(cause, "審查表送出失敗，請確認文件管理權限與資料庫連線。"));
    } finally {
      setReviewFormSaving(false);
    }
  };

  // 第 5 期：下載批次匯入範本（工作表「文件清單」，一列一份文件）。
  const downloadImportTemplate = async () => {
    try {
      await downloadTemplate(documentImportTemplateRows(), "文件清單", "文件批次匯入範本");
      onAction("已下載文件批次匯入範本（工作表「文件清單」）");
    } catch (cause) {
      setError(toErrorMessage(cause, "範本下載失敗，請稍後再試。"));
    }
  };

  // 第 5 期：批次匯入（Excel／CSV；錯誤不阻擋、先匯入：只有編號未填擋列，其餘驗證錯誤
  // 改警告並以預設值／清空子類匯入；寫入單列失敗續跑其他列；
  // 多檔同批共用去重集合，後面的檔含前面已匯入的編號亦判定覆蓋）。
  // v1.89.30：改兩段式——先解析產生寫入前比對清單（新增／覆蓋＋日期異動），
  // 使用者確認後才寫入；取消則不寫入。
  // 負責人比對用人員名單（users 集合姓名）：載入失敗時回傳 undefined，略過比對、不擋匯入。
  const loadKnownOwnerNames = async (): Promise<Set<string> | undefined> => {
    try {
      const snap = await loadRefCollection("users");
      return new Set(snap.docs.map((item) => {
        const data = item.data() as Record<string, unknown>;
        return typeof data.name === "string" ? data.name.trim() : "";
      }).filter(Boolean));
    } catch {
      return undefined;
    }
  };

  // 匯入列轉比對項目（覆蓋列以編號對照舊檔算異動；同批重複的新編號無舊檔可對照時註明）。
  const toPlanItem = (
    fileName: string,
    source: "Excel" | "Word",
    row: GuidelineDocImportRow,
    byCode: Map<string, GuidelineDoc>,
  ): ImportPlanItem => {
    const oldDoc = row.action === "覆蓋" ? (byCode.get(row.code) ?? null) : null;
    return {
      fileName,
      source,
      row,
      oldDoc,
      changes: oldDoc
        ? diffImportRowChanges(oldDoc, row)
        : row.action === "覆蓋"
          ? ["同批重複編號，以本列為準（覆蓋同批較早列）"]
          : [],
    };
  };

  const handleImportFiles = async (files: FileList | File[]) => {
    const list = Array.from(files);
    if (list.length === 0 || !canEdit) return;
    setImporting(true);
    setError("");
    try {
      const knownOwnerNames = await loadKnownOwnerNames();
      // 查詢前匯入時資料尚未載入，先載入再取編號，否則去重集合為空、重複編號會誤判新增。
      const rows = dataLoaded ? docs : await reload();
      if (rows === null) return;
      const seen = new Set(rows.map((item) => item.code.trim()).filter(Boolean));
      const byCode = new Map(rows.map((item) => [item.code.trim(), item]));
      const itemsByCode = new Map<string, ImportPlanItem>();
      const errors: string[] = [];
      const warnings: string[] = [];
      for (const file of list) {
        const sheets = await readWorkbookFile(file);
        const sheetRows = sheets.get("文件清單") ?? [...sheets.values()][0] ?? [];
        const parsed = parseGuidelineDocImportRows(sheetRows, seen, { knownOwnerNames, subCategories: effectiveSubCategories });
        errors.push(...parsed.errors);
        warnings.push(...parsed.warnings);
        for (const row of parsed.valid) {
          seen.add(row.code);
          itemsByCode.set(row.code, toPlanItem(file.name, "Excel", row, byCode));
        }
      }
      const items = [...itemsByCode.values()];
      if (items.length === 0) {
        setImportResults([{ fileName: "批次匯入", imported: 0, overwritten: 0, errors, warnings, skipped: [], overwrites: [] }]);
        return;
      }
      setImportPlan({ items, errors, warnings });
    } catch (cause) {
      setError(toErrorMessage(cause, "批次匯入失敗，請確認檔案格式（Excel／CSV，工作表「文件清單」）。"));
    } finally {
      setImporting(false);
      if (importFileRef.current) importFileRef.current.value = "";
    }
  };

  // 第 5 期：Word 批次匯入（.docx 一檔一份文件；錯誤不阻擋、先匯入：重複編號改為覆蓋、
  // 其餘驗證錯誤改警告並以預設值／清空子類匯入，只有編號未填擋該檔；
  // 狀態依內文「狀態：」標記，未填預設正式；測試期間欄位缺值／負責人查無此人只警告不擋）。
  // 不支援 .doc（舊版二進位格式）、PDF、圖片掃描檔——選到時逐檔擋下並列原因，不擋其他正確檔案。
  const handleImportWordFiles = async (files: FileList | File[]) => {
    const list = Array.from(files);
    if (list.length === 0 || !canEdit) return;
    setImporting(true);
    setError("");
    try {
      const knownOwnerNames = await loadKnownOwnerNames();
      // 查詢前匯入時資料尚未載入，先載入再取編號，否則去重集合為空、重複編號會誤判新增。
      const rows = dataLoaded ? docs : await reload();
      if (rows === null) return;
      const seen = new Set(rows.map((item) => item.code.trim()).filter(Boolean));
      const byCode = new Map(rows.map((item) => [item.code.trim(), item]));
      const itemsByCode = new Map<string, ImportPlanItem>();
      const errors: string[] = [];
      const warnings: string[] = [];
      for (const file of list) {
        if (!/\.docx$/i.test(file.name)) {
          const ext = file.name.includes(".") ? file.name.slice(file.name.lastIndexOf(".")) : "（無副檔名）";
          errors.push(`「${file.name}」：不支援的檔案格式「${ext}」：僅支援 .docx（Word 2007 以上）；.doc 舊檔、PDF 與圖片掃描檔無法匯入。`);
          continue;
        }
        try {
          const text = await extractDocxText(file);
          const { row, error, warnings: fileWarnings } = parseGuidelineDocFromWordText(text, file.name, seen, { knownOwnerNames, subCategories: effectiveSubCategories });
          warnings.push(...fileWarnings);
          if (!row) {
            if (error) errors.push(`「${file.name}」：${error}`);
            continue;
          }
          seen.add(row.code);
          itemsByCode.set(row.code, toPlanItem(file.name, "Word", row, byCode));
        } catch (cause) {
          errors.push(`「${file.name}」：${toErrorMessage(cause, "Word 檔讀取失敗，請確認檔案未損毀且為 .docx 格式。")}`);
        }
      }
      const items = [...itemsByCode.values()];
      if (items.length === 0) {
        setImportResults([{ fileName: "批次匯入", imported: 0, overwritten: 0, errors, warnings, skipped: [], overwrites: [] }]);
        return;
      }
      setImportPlan({ items, errors, warnings });
    } catch (cause) {
      setError(toErrorMessage(cause, "Word 批次匯入失敗，請確認檔案格式（.docx，一檔一份文件）。"));
    } finally {
      setImporting(false);
      if (importWordFileRef.current) importWordFileRef.current.value = "";
    }
  };

  // v1.89.30：匯入寫入前比對確認後才寫入（取消則不寫入）；逐列寫入，
  // 單列失敗只記該列、其餘列繼續；覆蓋列先保留舊版快照再覆蓋。
  const confirmImportPlan = async () => {
    if (!importPlan || !canEdit) return;
    setImportConfirming(true);
    setError("");
    try {
      const byCode = new Map(docs.map((item) => [item.code.trim(), item]));
      let imported = 0;
      let overwritten = 0;
      const errors: string[] = [...importPlan.errors];
      const warnings: string[] = [...importPlan.warnings];
      for (const item of importPlan.items) {
        try {
          const result = await writeImportedGuidelineDoc(item.row, byCode, { id: actorId, name: actorName });
          if (result.action === "覆蓋") overwritten++;
          else imported++;
          byCode.set(item.row.code, result.doc);
        } catch (cause) {
          errors.push(`編號「${item.row.code}」（${item.fileName}）：${describeWriteError(toErrorMessage(cause, "寫入失敗"))}，其餘列已繼續匯入。`);
        }
      }
      setImportResults([{
        fileName: "批次匯入",
        imported,
        overwritten,
        errors,
        warnings,
        skipped: [],
        overwrites: importPlan.items
          .filter((item) => item.row.action === "覆蓋")
          .map((item) => `編號 ${item.row.code}：已覆蓋舊檔${item.changes.length > 0 ? `（${item.changes.join("；")}）` : ""}`),
      }]);
      setImportPlan(null);
      setSelectedIds(new Set());
      await reload();
      setHasSearched(true);
      setPage(1);
      onAction(`批次匯入完成：新增 ${imported} 筆、覆蓋 ${overwritten} 筆（版次於匯入時登錄；覆蓋前舊版已保留快照）`);
    } catch (cause) {
      setError(toErrorMessage(cause, "批次匯入寫入失敗，請稍後再試。"));
    } finally {
      setImportConfirming(false);
    }
  };

  // v1.89.30：批次處理（勾選）——批次審閱／批次刪除。
  const openBatchReview = () => {
    if (selectedDocs.length === 0 || !canBatchReview) return;
    setBatchReviewDate(new Date().toISOString().slice(0, 10));
    setBatchReviewOpen(true);
  };

  const confirmBatchReview = async () => {
    if (!canBatchReview || !batchReviewDate) return;
    const { creatable, skipped } = planBatchReview(selectedDocs, reviewCases);
    if (creatable.length === 0) { setError("所選文件皆無法建立定期審閱案（非正式文件或已有進行中的每年審閱案）。"); return; }
    setBatchBusy(true);
    setError("");
    try {
      const today = new Date().toISOString().slice(0, 10);
      const newCases: DocumentReviewCase[] = [];
      const updatedDocs: GuidelineDoc[] = [];
      for (const item of creatable) {
        const built = buildBatchReview(item, batchReviewDate, { id: actorId, name: actorName }, today);
        await saveReviewCase(built.reviewCase, { id: actorId, name: actorName }, "批次審閱", `${item.code}｜每年審閱｜本次定期審閱日期 ${batchReviewDate}`);
        await saveGuidelineDoc(built.doc, { id: actorId, name: actorName }, "批次審閱", `${item.code}｜審閱日期寫入 ${batchReviewDate}`);
        newCases.push(built.reviewCase);
        updatedDocs.push(built.doc);
      }
      setReviewCases((current) => [...newCases, ...current]);
      setDocs((current) => current.map((row) => updatedDocs.find((next) => next.id === row.id) ?? row));
      setSelectedIds(new Set());
      setBatchReviewOpen(false);
      onAction(`批次審閱完成：建立 ${newCases.length} 筆審閱案、審閱日期寫入 ${batchReviewDate}${skipped.length > 0 ? `，略過 ${skipped.length} 筆` : ""}`);
    } catch (cause) {
      setError(toErrorMessage(cause, "批次審閱失敗，請確認權限與資料庫連線。"));
    } finally {
      setBatchBusy(false);
    }
  };

  const openBatchDelete = () => {
    if (selectedDocs.length === 0 || !canEdit) return;
    setBatchDeleteText("");
    setBatchDeleteOpen(true);
  };

  const confirmBatchDelete = async () => {
    if (!canEdit || !isBatchDeleteConfirmed(batchDeleteText)) return;
    const { deletable, blocked } = planBatchDelete(selectedDocs);
    if (deletable.length === 0) { setError("所選文件皆不可刪除（送審中或仍有指標引用）。"); return; }
    setBatchBusy(true);
    setError("");
    try {
      const deletedIds: string[] = [];
      for (const item of deletable) {
        await deleteGuidelineDoc(item, { id: actorId, name: actorName });
        deletedIds.push(item.id);
      }
      setDocs((current) => current.filter((row) => !deletedIds.includes(row.id)));
      setSelectedIds(new Set());
      setBatchDeleteOpen(false);
      setBatchDeleteText("");
      onAction(`批次刪除完成：刪除 ${deletedIds.length} 筆${blocked.length > 0 ? `，略過 ${blocked.length} 筆（送審中或仍有指標引用）` : ""}（刪除後無法復原，稽核已寫入 auditLogs）`);
    } catch (cause) {
      setError(toErrorMessage(cause, "批次刪除失敗，請確認權限與資料庫連線。"));
    } finally {
      setBatchBusy(false);
    }
  };


  // 今天（YYYY-MM-DD；逾期卡計數與到期清單共用）。
  const todayISO = new Date().toISOString().slice(0, 10);

  // 適用單位範圍：指定單位的文件，非適用單位且非管理員／幹事者不列出
  //（第 1 期只做清單層過濾；誰可審查的範圍判斷見第 2 期）。
  const visibleDocs = useMemo(() => {
    if (canSeeAll) return docs;
    const unitCode = user?.unitCode ?? "";
    return docs.filter(
      (item) => item.scope === "全院" || item.scopeUnitCodes.includes(unitCode),
    );
  }, [docs, canSeeAll, user?.unitCode]);

  // 篩選只看「已套用的條件」（草稿條件按「搜尋」才生效）。
  const filtered = useMemo(() => {
    const rows = filterGuidelineDocs(visibleDocs, {
      keyword,
      category: appliedCategory,
      subCategory: appliedSubCategory,
      status: appliedStatus,
      reviewGroupId: appliedReviewGroup,
      rawStatus: appliedRawStatus,
      overdueOnly: appliedOverdueOnly,
      todayISO,
      reviewSettings: settings ?? undefined,
    });
    return appliedFormalOnly ? rows.filter((item) => isFormalDocument(item)) : rows;
  }, [visibleDocs, keyword, appliedCategory, appliedSubCategory, appliedStatus, appliedReviewGroup, appliedRawStatus, appliedOverdueOnly, todayISO, settings, appliedFormalOnly]);

  // 統計卡計數（2026-12-06 定案：跟著篩選變動）：以當前其他篩選條件
  //（類別／子類／品管組／關鍵字）過濾後的列數計，但不含狀態／逾期／原始狀態
  //條件本身（避免點卡後數字歸零的邏輯矛盾）；「只看正式文件」亦不計入。
  const statBaseRows = useMemo(() => filterGuidelineDocs(visibleDocs, {
    keyword,
    category: appliedCategory,
    subCategory: appliedSubCategory,
    status: "",
    reviewGroupId: appliedReviewGroup,
  }), [visibleDocs, keyword, appliedCategory, appliedSubCategory, appliedReviewGroup]);
  const docStats = useMemo(
    () => countDocStats(statBaseRows, todayISO, settings ?? undefined),
    [statBaseRows, todayISO, settings],
  );
  // 卡片選中態由已套用的狀態＋逾期旗標＋原始狀態推導（點卡／下拉改狀態皆同步）。
  const activeCard: DocStatCardKey | "" = appliedOverdueOnly
    ? "overdue"
    : appliedRawStatus === "草稿"
      ? "draft"
      : appliedStatus === "送審中"
        ? "inReview"
        : appliedStatus === "" && appliedRawStatus === ""
          ? "total"
          : "";
  const { sortedRows, sort, toggleSort } = useTableSort<GuidelineDoc, SortKey>(filtered, {
    code: (row) => row.code,
    name: (row) => row.name,
    category: (row) => row.category,
    ownerUnit: (row) => row.ownerUnit,
    ownerName: (row) => row.ownerName,
    announceDate: (row) => row.announceDate,
    lastRevisionDate: (row) => row.lastRevisionDate,
    lastReviewDate: (row) => row.lastReviewDate,
    status: (row) => row.status,
    updatedAt: (row) => row.updatedAt,
  }, { key: "updatedAt", direction: "desc" });
  const SortTh = ({ label, k, className }: { label: string; k: SortKey; className?: string }) => (
    <SortableTh label={label} sortKey={k} sort={sort} onSort={toggleSort} className={className} />
  );

  // 分頁（2026-12-05）：每頁 50 筆；頁碼隨篩選結果縮水自動收斂（例如刪除／匯入後）。
  const totalPages = Math.max(1, Math.ceil(sortedRows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = sortedRows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const pageNumbers = useMemo(() => {
    const pages: (number | "…")[] = [];
    const push = (value: number | "…") => { if (pages[pages.length - 1] !== value) pages.push(value); };
    for (let p = 1; p <= totalPages; p++) {
      if (p === 1 || p === totalPages || Math.abs(p - safePage) <= 2) push(p);
      else if (p === safePage - 3 || p === safePage + 3) push("…");
    }
    return pages;
  }, [totalPages, safePage]);
  useEffect(() => { if (page > totalPages) setPage(totalPages); }, [page, totalPages]);

  // v1.89.30：批次處理勾選（以篩選後全部列為範圍，可跨頁；全選即全選篩選結果）。
  const selectedDocs = useMemo(() => docs.filter((item) => selectedIds.has(item.id)), [docs, selectedIds]);
  const allFilteredSelected = sortedRows.length > 0 && sortedRows.every((item) => selectedIds.has(item.id));
  const someFilteredSelected = sortedRows.some((item) => selectedIds.has(item.id));
  const toggleSelectAllFiltered = () => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (allFilteredSelected) {
        for (const item of sortedRows) next.delete(item.id);
      } else {
        for (const item of sortedRows) next.add(item.id);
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
  // 篩選列有任一條件（草稿或已套用）時顯示「清除篩選」。
  const hasActiveFilter = Boolean(
    keywordDraft || keyword || categoryFilter || subCategoryFilter || statusFilter
    || reviewGroupFilter || formalOnly || appliedSubCategory || appliedStatus
    || appliedReviewGroup || appliedOverdueOnly || appliedRawStatus,
  );
  const clearFilters = () => {
    setKeyword(""); setKeywordDraft(""); setCategoryFilter(""); setSubCategoryFilter("");
    setStatusFilter(""); setReviewGroupFilter(""); setFormalOnly(false);
    setAppliedCategory(""); setAppliedSubCategory(""); setAppliedStatus("");
    setAppliedReviewGroup(""); setAppliedFormalOnly(false);
    setAppliedOverdueOnly(false); setAppliedRawStatus(""); setPage(1);
  };

  const selected = visibleDocs.find((item) => item.id === selectedId) ?? null;
  const inDetail = selected != null;

  const openCreate = () => {
    if (!canEdit) return;
    // 組織架構（2026-12-05，Q8 B）：新增時按類別／擬定單位自動帶入負責審核組（可手動改；對應不上留空不擋）。
    const base = emptyGuidelineDoc();
    const ownerUnit = user?.unitName ?? user?.unitCode ?? "";
    const auto = autoReviewGroupForDoc(base.category, ownerUnit, reviewGroups, reviewUnits);
    setDraft({ ...base, id: newGuidelineDocId(), ownerId: actorId, ownerName: actorName, ownerUnit, reviewGroupId: auto.reviewGroupId, reviewWorkGroupId: auto.reviewWorkGroupId, createdAt: "", updatedAt: "", createdBy: actorId, updatedBy: actorId });
    setFormOpen(true);
  };
  const openEditFor = (item: GuidelineDoc) => {
    if (!canEdit) return;
    // v1.89.27：送審中一般不可編輯；修訂審查表案進行中（待指派／審核中）時，
    // 內容仍可修改（核准時以最新內容與舊版快照重算 diff），其餘送審中仍擋下。
    if (item.status === "送審中") {
      const openCase = openReviewCaseForTarget(item.id, approvalCases);
      if (!openCase || openCase.kind !== "修訂") {
        setError("送審中不可編輯；退回修改後回到草稿再編輯。");
        return;
      }
    }
    // 第 3 期：正式文件不可直接編輯（否則繞過修訂送審、舊版快照也對不上），須先按「發起修訂」。
    if (item.status === "正式") { setError("正式文件請先按「發起修訂」，修訂須重新送審、核准後才生效（版次自動升小版）。"); return; }
    setDraft(structuredClone(item));
    setFormOpen(true);
  };
  const openEdit = () => {
    if (!selected) return;
    openEditFor(selected);
  };
  const updateDraft = (patch: Partial<GuidelineDoc>) =>
    setDraft((current) => (current ? { ...current, ...patch } : current));

  const saveForm = async () => {
    if (!draft) return;
    if (!draft.code.trim()) { setError("請填寫編號（格式與既有編號沿用問題見 T12，第 1 期先手填）。"); return; }
    if (!draft.name.trim()) { setError("請填寫文件名稱／主題。"); return; }
    setSaving(true);
    setError("");
    try {
      const isNew = !docs.some((item) => item.id === draft.id);
      const value: GuidelineDoc = {
        ...normalizeGuidelineDoc(draft.id, draft),
        code: draft.code.trim(),
        name: draft.name.trim(),
        createdAt: isNew ? new Date().toISOString() : draft.createdAt,
        createdBy: isNew ? actorId : draft.createdBy,
        updatedBy: actorId,
      };
      await saveGuidelineDoc(value, { id: actorId, name: actorName }, isNew ? "建立文件" : "編輯文件");
      setDocs((current) => [value, ...current.filter((item) => item.id !== value.id)]);
      setSelectedId(value.id);
      setFormOpen(false);
      setDraft(null);
      // v1.89.61：新建草稿不只建完就不見了——下一步就是在清單操作選單按「提出制定」送審。
      // v1.89.62：內頁「提出制定審查表」按鈕已隨審核流程區塊移除，導引改指清單操作選單。
      onAction(isNew ? "文件草稿已建立，請在清單操作選單按「提出制定」送審（全部核准後才列正式文件）" : "文件已儲存");
    } catch (cause) {
      setError(toErrorMessage(cause, "儲存失敗，請確認文件管理權限與資料庫連線。"));
    } finally {
      setSaving(false);
    }
  };

  // 表單子類選項依類別連動（讀管理端設定＋預設值 fallback；無子類的類別下拉停用、值留空）。
  // 舊文件子類值若已不在現行清單內，仍保留為選項（顯示「（舊值）」），不靜默清空。
  const subCategories = draft ? effectiveSubCategories[draft.category] : [];
  const formSubCategories = draft && draft.subCategory && !subCategories.includes(draft.subCategory)
    ? [...subCategories, draft.subCategory]
    : subCategories;

  // v1.89.63，Q1 A：提案 Modal 送出鈕放行條件（制定／修訂／廢止須填完確認事項；
  // 院外專家意見為需修改者擋下）。與 submitReviewForm 內的模型層檢核同一口徑。
  const proposalProgress = proposalChecklistProgress({
    items: reviewFormProposalItems,
    checklist: reviewFormChecklist,
    formSignatures: reviewFormSignatures,
    publicSignatureNeeded: reviewFormPublicNeeded,
    publicSignature: reviewFormPublicSignature,
  });

  return (
    <div className="documents-page">
      <PageHeading
        page="documents"
        hideDescription
        action={canEdit ? (
          <span className="heading-actions">
            <button className="button button-primary" onClick={openCreate}><Plus size={16} />新增文件</button>
            <button className="button button-primary" onClick={() => setImportOpen((open) => !open)} aria-expanded={importOpen}><Plus size={16} />批次新增</button>
            {isAdmin && (
              <button className="button button-outline" onClick={() => onGoToDocumentSettings?.()}><Settings size={16} />設定</button>
            )}
          </span>
        ) : undefined}
      />
      {/* v1.89.30：批次新增面板（點標題列「批次新增」展開；原清單下方的展開按鈕已移除）。 */}
      {canEdit && importOpen && (
        <section className="panel doc-import-panel" aria-label="批次新增">
          <h3>批次新增 — 批次匯入（Excel／Word／紙本）</h3>
          <p className="settings-note">
            一次匯入多筆文件。已匯入但日期缺漏的資料，可直接用同一份新檔重新匯入補齊，不需先刪除。
            <b>新檔蓋舊檔（以編號為準）：</b>匯入時編號相同 → 新檔資料直接覆蓋舊檔，含制定、修訂、審閱日期一併更新，不再擋重複、不用先刪舊檔；編號不存在 → 新增一筆。寫入前會列出「新增幾筆、覆蓋幾筆、哪幾筆日期有變」供確認，取消則不寫入；覆蓋前舊版會保留版本快照並寫入稽核軌跡。
          </p>
          <div className="doc-import-blocks">
            <div className="doc-import-block">
              <h4>Excel 批次匯入</h4>
              <p>上傳文件清單 Excel，日期 YYYY/MM/DD 自動轉為 YYYY-MM-DD。匯入前先比對編號，顯示新增／覆蓋清單再確認。</p>
              <button type="button" className="button button-primary" onClick={() => importFileRef.current?.click()} disabled={importing}>{importing ? "匯入中…" : "選擇 Excel 檔"}</button>
              <input ref={importFileRef} type="file" accept=".xlsx,.xls,.csv" multiple hidden onChange={(event) => void handleImportFiles(event.target.files ?? [])} />
            </div>
            <div className="doc-import-block">
              <h4>Word 批次匯入</h4>
              <p>多選 .docx 逐檔解析（編號、名稱、制定／修訂／審閱日期）；同編號以新檔內容為準。</p>
              <button type="button" className="button button-primary" onClick={() => importWordFileRef.current?.click()} disabled={importing}>{importing ? "匯入中…" : "選擇 Word 檔（.docx，可多選）"}</button>
              <input ref={importWordFileRef} type="file" accept=".docx" multiple hidden onChange={(event) => void handleImportWordFiles(event.target.files ?? [])} />
            </div>
            <div className="doc-import-block">
              <h4>紙本掃描匯入</h4>
              <p>紙本文件掃描後請先整理為 Excel（依範本填寫）或 Word（.docx）再匯入；掃描圖片／PDF 無法直接匯入。若編號與既有文件相同，視為更新該筆，不重複建檔。</p>
              <button type="button" className="button button-outline" onClick={() => void downloadImportTemplate()}>下載匯入範本</button>
            </div>
          </div>
          <p className="settings-note">
            匯入檔為 Excel／CSV，工作表「文件清單」，一列一份文件，欄位依序為類別、子類、編號、名稱、負責單位、負責人、制定日期、修訂日期、審閱日期、狀態：草稿／送審中／正式／廢止（未填預設正式）；或 Word 檔（.docx），一檔一份文件（內文標記「編號：／名稱：／類別：／子類：／狀態：／版次：」等，編號找不到則該檔不匯入；不支援 .doc 舊檔、PDF 與圖片掃描檔）。
            匯入版次於匯入時登錄（未填預設 v1.0），版本快照全文一併寫入。衛教影音／電子書檔案本體維持現狀存放，匯入只登錄附件名稱／連結。
            測試期間寬鬆驗證：只有編號未填擋列；類別、子類、版次、狀態填錯只提醒、仍匯入（子類填錯／對不上時清空子類匯入，無子類類別填了子類亦清空匯入；版次格式錯預設 v1.0、狀態不在四項預設正式、類別不在文件類別清單、已預設照護標準）；欄位缺值、負責人查無此人只提醒、不擋匯入，請事後補齊；正式上線前改回嚴格驗證。寫入時單列失敗亦只記該列、其餘列繼續匯入。
          </p>
          {importResults.map((result, index) => (
            <div key={`${result.fileName}-${index}`}>
              <p><b>{result.fileName}：</b>{result.code ? `匯入成功：編號 ${result.code}（${result.version}）。` : `新增 ${result.imported} 筆、覆蓋 ${result.overwritten ?? 0} 筆${result.skipped.length > 0 ? `，跳過重複編號 ${result.skipped.length} 列` : ""}${result.errors.length > 0 ? `，${result.errors.length} 列未匯入` : "，無錯誤"}${result.warnings.length > 0 ? `，${result.warnings.length} 則提醒` : ""}。`}</p>
              {result.overwrites?.map((line, lineIndex) => <p key={`over-${lineIndex}`}><small>覆蓋：{line}</small></p>)}
              {result.skipped.map((line, lineIndex) => <p key={`skip-${lineIndex}`}><small>跳過：{line}</small></p>)}
              {result.errors.map((line, lineIndex) => <p key={lineIndex}><small>• {line}</small></p>)}
              {result.warnings.map((line, lineIndex) => <p key={`warn-${lineIndex}`}><small>提醒：{line}</small></p>)}
            </div>
          ))}
        </section>
      )}
      {error && <div className="capa-error" role="alert"><AlertTriangle size={17} />{error}<button aria-label="關閉錯誤" onClick={() => setError("")}><X size={16} /></button></div>}

      {!inDetail && (
        <>
          {/* v1.89.51：順序一律「篩選器 → 統計結果 → 清單」（三頁一致）。 */}
          <FilterPanel>
            <FormSelect label="年份" value={year} onChange={(event) => setYear(Number(event.target.value))}>
              {overviewYearOptions().map((y) => (
                <option key={y} value={y}>
                  {yearOptionLabel(y)}
                </option>
              ))}
            </FormSelect>
            <FormSelect
              label="年別"
              value={statsCycle}
              disabled
              title="年別跟隨系統管理「統計週期」設定"
            >
              <option value="year">年度</option>
              <option value="academic">學年度</option>
            </FormSelect>
            <FormSelect label="類別" value={categoryFilter} onChange={(event) => { setCategoryFilter(event.target.value); setSubCategoryFilter(""); }}>
              <option value="">全部類別</option>
              {documentCategories.map((item) => <option key={item} value={item}>{item}</option>)}
            </FormSelect>
            <FormSelect label="子類" value={subCategoryFilter} onChange={(event) => setSubCategoryFilter(event.target.value)} disabled={categoryFilter !== "" && filterSubCategories.length === 0}>
              <option value="">全部子類</option>
              {filterSubCategories.map((item) => <option key={item} value={item}>{item}</option>)}
            </FormSelect>
            <FormSelect label="狀態" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value="">全部狀態</option>
              {DOCUMENT_REVIEW_STATUS_OPTIONS.map((item) => <option key={item} value={item}>{item === "--" ? "--尚未送審" : item}</option>)}
            </FormSelect>
            <FormSelect label="品管組" value={reviewGroupFilter} onChange={(event) => setReviewGroupFilter(event.target.value)}>
              <option value="">全部品管組</option>
              {topLevelGroups(reviewGroups).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </FormSelect>
            <FilterSearchField
              label="關鍵字"
              placeholder="搜尋編號、主題、擬定單位、負責人"
              value={keywordDraft}
              onChange={setKeywordDraft}
              onSearch={() => void runSearch()}
              afterSearch={
                <button type="button" className="button button-outline" disabled={!hasActiveFilter} onClick={clearFilters}>清除篩選</button>
              }
            />
            <label className="form-field">
              <input type="checkbox" checked={formalOnly} onChange={(event) => setFormalOnly(event.target.checked)} /> 只看正式文件（可用於審查）
            </label>
          </FilterPanel>
          {/* 統計卡（2026-12-06）：點卡設對應篩選＋自動搜尋、跳第 1 頁，再點同一張取消；
              數字跟著其他篩選條件變動（見 docStats，不含狀態／逾期條件本身）。 */}
          <div className="doc-stats" aria-label="文件統計">
            {([
              { key: "total", label: "文件", count: docStats.total },
              { key: "draft", label: "新增", count: docStats.draft },
              { key: "inReview", label: "送審中", count: docStats.inReview },
              { key: "overdue", label: "逾期未完成", count: docStats.overdue },
            ] as const).map((card) => (
              <button
                key={card.key}
                type="button"
                className={`doc-stat${activeCard === card.key ? " is-selected" : ""}`}
                aria-pressed={activeCard === card.key}
                onClick={() => void onStatCardClick(card.key)}
              >
                <strong>{card.count}</strong>
                <span>{card.label}</span>
              </button>
            ))}
          </div>
          {/* v1.89.30：文件計數器（篩選器下方、清單上方；隨篩選與選取即時更新）。 */}
          {hasSearched && (
            <p className="doc-counter-line" role="status">
              顯示 {sortedRows.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1} – {Math.min(safePage * PAGE_SIZE, sortedRows.length)} 筆，共 {sortedRows.length} 筆 · 已選取 {selectedIds.size} 筆
            </p>
          )}
          {/* v1.89.30：批次處理列（勾選後可批次審閱／批次刪除）。 */}
          {hasSearched && (
            <div className="doc-batch-bar">
              <span>已選取 {selectedIds.size} 筆</span>
              <button type="button" className="button button-outline button-sm" disabled={selectedIds.size === 0 || !canBatchReview || batchBusy} onClick={openBatchReview} title={canBatchReview ? "" : "批次審閱須由品管組內執行幹事級以上人員執行"}>批次審閱</button>
              <button type="button" className="button button-danger button-sm" disabled={selectedIds.size === 0 || !canEdit || batchBusy} onClick={openBatchDelete}>批次刪除</button>
              {canEdit && selectedIds.size === 0 && <small className="muted-text">請先勾選要刪除的文件。</small>}
              {!canEdit && <small className="muted-text">批次處理限系統管理員／品管組執行幹事。</small>}
            </div>
          )}

          {/* v1.89.65：衛教教材類別批次更正（僅管理員）——編號含「護理-衛教」但類別非衛教教材者一次改回；子類不動；重跑為 0 筆更新。 */}
          {isAdmin && (
            <div className="doc-batch-bar">
              <button type="button" className="button button-outline button-sm" disabled={healthEduFixRunning} onClick={() => void runHealthEduCategoryFix()}>
                {healthEduFixRunning ? "更正中…" : "批次更正衛教類別"}
              </button>
              <small className="muted-text">將編號含「護理-衛教」的文件類別一次改為「衛教教材」（子類不動）。</small>
            </div>
          )}
          {isAdmin && healthEduFixResult && (
            <p className="doc-counter-line" role="status">
              批次更正完成：符合 {healthEduFixResult.matched} 筆、已更正 {healthEduFixResult.updated} 筆、失敗 {healthEduFixResult.failed.length} 筆
              {healthEduFixResult.failed.length > 0 ? `；失敗編號：${healthEduFixResult.failed.join("、")}` : "。"}
            </p>
          )}

          <ListPanel title="文件清單" className="doc-list-panel" actions={<button className="icon-button" onClick={() => void reload()} title="重新載入" aria-label="重新載入"><RefreshCw size={16} /></button>}>
            {!hasSearched ? <p className="muted-text" role="status">尚未查詢：請設定上方篩選條件後按「搜尋」，即可載入並查看文件清單（每頁 50 筆）。</p>
              : loading ? <p className="muted-text" role="status">正在載入文件資料…</p>
              : visibleDocs.length === 0 ? <EmptyState title="目前尚無文件" description="點右上「新增文件」建立第一份文件；文件的新增／修訂／廢止，審核流程見第 2 期。" />
              : sortedRows.length === 0 ? <p className="muted-text">沒有符合篩選條件的文件。</p> : (
              <>
              <table className={`data-table doc-list-table${canEdit ? " has-select" : ""}`}>
                <colgroup>
                  {canEdit && <col style={{ width: 36 }} />}
                  <col style={{ width: 96 }} />
                  <col style={{ width: 150 }} />
                  <col />
                  <col style={{ width: 96 }} />
                  <col style={{ width: 88 }} />
                  <col style={{ width: 104 }} />
                  <col style={{ width: 104 }} />
                  <col style={{ width: 104 }} />
                  <col style={{ width: 116 }} />
                  <col style={{ width: 76 }} />
                  <col style={{ width: 200 }} />
                  <col style={{ width: 64 }} />
                </colgroup>
                <thead><tr>
                  {canEdit && (
                    <th className="doc-col-select">
                      <input
                        type="checkbox"
                        checked={allFilteredSelected}
                        ref={(el) => { if (el) el.indeterminate = someFilteredSelected && !allFilteredSelected; }}
                        onChange={toggleSelectAllFiltered}
                        aria-label="全選篩選結果"
                        title="全選篩選結果"
                      />
                    </th>
                  )}
                  <SortTh label="類別" k="category" className="doc-col-category" />
                  <SortTh label="編號" k="code" className="doc-col-code" />
                  <SortTh label="名稱" k="name" className="doc-col-name" />
                  <SortTh label="負責單位" k="ownerUnit" />
                  <SortTh label="負責人" k="ownerName" />
                  <SortTh label="制定日期" k="announceDate" />
                  <SortTh label="修訂日期" k="lastRevisionDate" />
                  <SortTh label="審閱日期" k="lastReviewDate" />
                  <th>修審排程</th>
                  <SortTh label="狀態" k="status" />
                  <th>備註</th>
                  <th className="doc-col-actions">操作</th>
                </tr></thead>
                <tbody>
                  {pageRows.map((item) => (
                    <tr key={item.id} tabIndex={0} onClick={() => setSelectedId(item.id)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setSelectedId(item.id); } }}>
                      {canEdit && (
                        <td className="doc-col-select" onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={selectedIds.has(item.id)}
                            onChange={() => toggleSelectOne(item.id)}
                            aria-label={`選取 ${item.code || item.name || "文件"}`}
                          />
                        </td>
                      )}
                      <td title={item.category || ""}><span className="doc-cell-ellipsis">{item.category || "—"}</span></td>
                      <td className="doc-col-code"><b>{item.code || "—"}</b></td>
                      <td className="doc-col-name" title={item.name || ""}><span className="doc-cell-ellipsis">{item.name || "—"}</span></td>
                      <td title={item.ownerUnit || ""}><span className="doc-cell-ellipsis">{item.ownerUnit || "—"}</span></td>
                      <td>{item.ownerName ? maskName(item.ownerName) : "尚未指派"}</td>
                      <td>{item.announceDate || "—"}</td>
                      <td>{item.lastRevisionDate || "—"}</td>
                      <td>{item.lastReviewDate || "—"}</td>
                      <td>{(() => { const text = reviewScheduleText(item.lastRevisionDate, item.announceDate); const cls = reviewScheduleClass(item.lastRevisionDate, item.announceDate); return text ? <span className={cls}>{text}</span> : "—"; })()}</td>
                      <td>{(() => {
                        // 狀態藥丸（示意圖）：送審中藍藥丸、送審完成待公告綠藥丸、-- 灰字；
                        // 審查表案進行中時以案內關卡找待審者（文件主檔不寫案內關卡）。
                        const openCase = openReviewCaseForTarget(item.id, approvalCases);
                        const text = documentReviewStatusText(item, openCase?.approvalSteps);
                        if (text.startsWith("送審中")) return <span className="capa-pill blue">{text}</span>;
                        if (text === "送審完成，待公告") return <span className="capa-pill green">{text}</span>;
                        return <span className="muted-text">{text}</span>;
                      })()}</td>
                      <td className="doc-list-notes-cell">
                        <span className="doc-cell-ellipsis doc-list-notes-text" title={docNoteSummary(item)}>{docNoteSummary(item)}</span>
                        {canEdit && (
                          <button type="button" className="button button-ghost button-sm" aria-label={`編輯備註（${item.code}）`} title="編輯備註" onClick={(event) => { event.stopPropagation(); setNotesEditId(item.id); setNewNoteText(""); }}><Pencil size={14} /></button>
                        )}
                      </td>
                      <td className="doc-col-actions" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                        {canEdit ? (
                          <RowActionMenu
                            items={[
                              {
                                label: "編輯基本資料",
                                disabled: item.status === "正式" || (item.status === "送審中" && openReviewCaseForTarget(item.id, approvalCases)?.kind !== "修訂"),
                                title: item.status === "正式" ? "正式文件請先按「發起修訂」。" : item.status === "送審中" ? "送審中不可編輯；修訂審查表案進行中時可改內容，退回修改後回到草稿再編輯。" : "",
                                onSelect: () => openEditFor(item),
                              },
                              {
                                label: "提出審閱",
                                disabled: reviewGuard(item, "審閱") !== "",
                                title: reviewGuard(item, "審閱"),
                                onSelect: () => openReviewForm(item, "審閱"),
                              },
                              {
                                label: "發起修訂",
                                disabled: reviewGuard(item, "修訂") !== "",
                                title: reviewGuard(item, "修訂"),
                                onSelect: () => openReviewForm(item, "修訂"),
                              },
                              {
                                label: "發起廢止",
                                danger: true,
                                disabled: reviewGuard(item, "廢止") !== "",
                                title: reviewGuard(item, "廢止"),
                                onSelect: () => openReviewForm(item, "廢止"),
                              },
                              {
                                label: "提出制定",
                                disabled: reviewGuard(item, "制定") !== "",
                                title: reviewGuard(item, "制定"),
                                onSelect: () => openReviewForm(item, "制定"),
                              },
                            ]}
                          />
                        ) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="muted-text doc-list-scroll-hint">表格共 12 欄；欄寬不足時可左右捲動，編號、名稱與操作欄固定不動。</p>
              {totalPages > 1 && (
                <div className="doc-list-pagination">
                  <div className="pagination">
                    <button type="button" className="button button-outline button-sm" disabled={safePage <= 1} onClick={() => setPage(safePage - 1)}>上一頁</button>
                    {pageNumbers.map((p, index) => (p === "…" ? (
                      <span key={`gap-${index}`} className="page-ellipsis">…</span>
                    ) : (
                      <button key={p} type="button" className="button button-ghost button-sm" disabled={p === safePage} aria-current={p === safePage ? "page" : undefined} onClick={() => setPage(p)}>{p}</button>
                    )))}
                    <button type="button" className="button button-outline button-sm" disabled={safePage >= totalPages} onClick={() => setPage(safePage + 1)}>下一頁</button>
                  </div>
                  <span className="page-info">第 {safePage}／{totalPages} 頁（每頁 {PAGE_SIZE} 筆）</span>
                </div>
              )}
              </>
            )}
          </ListPanel>
        </>
      )}

      {inDetail && selected && (
        <section className="panel">
          <button type="button" className="button button-ghost button-sm" onClick={() => { setSelectedId(""); }}><ChevronLeft size={15} />返回文件清單</button>
          <h2>{selected.name || "未命名文件"}</h2>
          <p className="settings-note">
            編號 {selected.code || "—"} · {selected.category}{selected.subCategory ? `／${selected.subCategory}` : ""} · 版次 {selected.version} · 狀態 {selected.status}
          </p>
          <div className="capa-detail-meta">
            <span><b>擬定單位</b>{selected.ownerUnit || "—"}</span>
            <span><b>負責審核品管組</b>{reviewGroups.find((g) => g.id === selected.reviewGroupId)?.name || "—"}</span>
            <span><b>負責審核工作小組</b>{reviewGroups.find((g) => g.id === selected.reviewWorkGroupId)?.name || "—"}</span>
            <span><b>文件負責人</b>{selected.ownerName ? maskName(selected.ownerName) : "—"}</span>
            <span><b>制定日期</b>{selected.announceDate || "—"}</span>
            <span><b>修訂日期</b>{selected.lastRevisionDate || "—"}</span>
            <span><b>審閱日期</b>{selected.lastReviewDate || "—"}</span>
            <span><b>工讀生備註</b>{formatWorkNotes(selected.workNotes)}</span>
            <span><b>關聯指標</b>{selected.relatedIndicatorIds.length > 0 ? `${selected.relatedIndicatorIds.length} 支` : "尚未設定對應指標"}</span>
          </div>
          {selected.revisionSummary && <p><b>修訂摘要：</b>{selected.revisionSummary}</p>}
          {selected.attachments.length > 0 && <p><b>附件：</b>{selected.attachments.join("、")}</p>}
          {selected.revisionOfVersion && <p><b>修訂案：</b>修訂自舊版 {selected.revisionOfVersion}（舊版全文已封存於版本快照，核准後版次自動升小版）。</p>}
          {selected.revisionDiff.length > 0 && (
            <section className="panel">
              <h3>修訂對照（新舊 diff）</h3>
              <p className="settings-note">與舊版 {selected.revisionOfVersion || "—"} 快照全文比對；審查人以此確認修訂範圍，核准後才生效。</p>
              {selected.revisionDiff.map((line, index) => (
                <p key={`${index}-${line.slice(0, 12)}`}>• {line}</p>
              ))}
            </section>
          )}
          {selected.status === "正式" && <p><b>正式文件：</b>審核已完成，可用於審查。</p>}
          {selected.status === "草稿" && selected.lastReturnReason && <p><b>最近一次退回原因：</b>{selected.lastReturnReason}（已退回 {selected.returnCount} 次，可修改後重送，不限次數）</p>}

          {selected.history.length > 0 && (
            <section className="panel">
              <h3>審核軌跡</h3>
              {selected.history.map((entry, index) => (
                <p key={`${entry.at}-${index}`}><small>{entry.at.slice(0, 10)} {entry.actorName ? maskName(entry.actorName) : ""}：{entry.action}{entry.note ? `（${entry.note}）` : ""}</small></p>
              ))}
            </section>
          )}
          {selected.status === "廢止" && selected.abolishReason && <p><b>廢止理由：</b>{selected.abolishReason}</p>}
          {canEdit && selected.status !== "廢止" && selected.status !== "送審中" && (
            <div className="capa-action-bar">
              {selected.status === "正式" ? (
                <button className="button button-primary" onClick={() => openReviewForm(selected, "修訂")} disabled={saving}>發起修訂</button>
              ) : (
                <button className="button button-secondary" onClick={openEdit}>編輯</button>
              )}
              <button className="button button-outline" onClick={() => openReviewForm(selected, "廢止")}>廢止</button>
            </div>
          )}
          {canEdit && selected.status === "送審中" && (
            <p className="settings-note">送審中不可廢止；修訂審查表案進行中時內容仍可編輯，退回修改後回到草稿再編輯、重送。</p>
          )}
        </section>
      )}

      {/* v1.89.30：匯入寫入前比對確認（新增／覆蓋＋異動內容；取消則不寫入）。 */}
      {importPlan && (
        <Modal title="批次匯入確認" note="確認後才寫入；取消則不寫入。覆蓋前舊版會保留版本快照並寫入稽核軌跡。" onClose={() => setImportPlan(null)} wide>
          <p>新增 {importPlan.items.filter((item) => item.row.action === "新增").length} 筆、覆蓋 {importPlan.items.filter((item) => item.row.action === "覆蓋").length} 筆。</p>
          <table className="data-table">
            <thead><tr><th>編號</th><th>名稱</th><th>動作</th><th>異動內容</th><th>來源</th></tr></thead>
            <tbody>
              {importPlan.items.map((item) => (
                <tr key={`${item.row.code}-${item.fileName}`}>
                  <td><b>{item.row.code}</b></td>
                  <td>{item.row.name}</td>
                  <td>{item.row.action}</td>
                  <td>{item.oldDoc ? (item.changes.length > 0 ? item.changes.join("；") : "與舊檔內容相同") : item.row.action === "覆蓋" ? "同批重複編號，以本列為準" : "—"}</td>
                  <td>{item.source}（{item.fileName}）</td>
                </tr>
              ))}
            </tbody>
          </table>
          {importPlan.errors.map((line, index) => <p key={`err-${index}`}><small>• {line}</small></p>)}
          {importPlan.warnings.map((line, index) => <p key={`warn-${index}`}><small>提醒：{line}</small></p>)}
          <div className="capa-action-bar">
            <button type="button" className="button button-secondary" onClick={() => setImportPlan(null)}>取消</button>
            <button type="button" className="button button-primary" onClick={() => void confirmImportPlan()} disabled={importConfirming}>{importConfirming ? "寫入中…" : `確認寫入（新增 ${importPlan.items.filter((item) => item.row.action === "新增").length} 筆、覆蓋 ${importPlan.items.filter((item) => item.row.action === "覆蓋").length} 筆）`}</button>
          </div>
        </Modal>
      )}

      {/* v1.89.30：批次審閱（確認後各建一筆每年審閱案，審閱日期寫入文件）。 */}
      {batchReviewOpen && (() => {
        const { creatable, skipped } = planBatchReview(selectedDocs, reviewCases);
        return (
          <Modal title="批次審閱" note="確認後，所選文件各建立一筆定期審閱案；審閱日期寫入各文件的審閱日期欄。" onClose={() => setBatchReviewOpen(false)}>
            <label className="form-field">本次定期審閱日期
              <input type="date" className="text-input" value={batchReviewDate} onChange={(event) => setBatchReviewDate(event.target.value)} />
            </label>
            <p>可建立 {creatable.length} 筆{skipped.length > 0 ? `，略過 ${skipped.length} 筆` : ""}。</p>
            {creatable.length > 0 && <p><small>{creatable.map((item) => item.code).join("、")}</small></p>}
            {skipped.map((entry) => <p key={entry.doc.id}><small>略過：{entry.doc.code}（{entry.reason}）</small></p>)}
            <div className="capa-action-bar">
              <button type="button" className="button button-secondary" onClick={() => setBatchReviewOpen(false)}>取消</button>
              <button type="button" className="button button-primary" onClick={() => void confirmBatchReview()} disabled={batchBusy || creatable.length === 0 || !batchReviewDate}>{batchBusy ? "建立中…" : `確認建立 ${creatable.length} 筆審閱案`}</button>
            </div>
          </Modal>
        );
      })()}

      {/* v1.89.30：批次刪除（輸入「刪除」確認；刪除後無法復原，稽核寫入 auditLogs）。 */}
      {batchDeleteOpen && (() => {
        const { deletable, blocked } = planBatchDelete(selectedDocs);
        return (
          <Modal title="批次刪除" note="刪除後無法復原：所選文件將自清單移除，版本快照連動刪除。若只是日期缺漏，請改用「批次新增」以新檔蓋舊檔補齊，不要刪除後重建。" onClose={() => { setBatchDeleteOpen(false); setBatchDeleteText(""); }}>
            <p>可刪除 {deletable.length} 筆{blocked.length > 0 ? `，略過 ${blocked.length} 筆` : ""}。</p>
            {deletable.length > 0 && <p><small>{deletable.map((item) => `${item.code} ${item.name}`).join("、")}</small></p>}
            {blocked.map((entry) => <p key={entry.doc.id}><small>略過：{entry.doc.code}（{entry.reason}）</small></p>)}
            <label className="form-field">請輸入「刪除」以確認
              <input className="text-input" value={batchDeleteText} onChange={(event) => setBatchDeleteText(event.target.value)} placeholder="刪除" />
            </label>
            <div className="capa-action-bar">
              <button type="button" className="button button-secondary" onClick={() => { setBatchDeleteOpen(false); setBatchDeleteText(""); }}>取消</button>
              <button type="button" className="button button-primary" onClick={() => void confirmBatchDelete()} disabled={batchBusy || deletable.length === 0 || !isBatchDeleteConfirmed(batchDeleteText)}>{batchBusy ? "刪除中…" : `確認刪除 ${deletable.length} 筆`}</button>
            </div>
          </Modal>
        );
      })()}

      {/* v1.89.27：備註改多筆文字（清單只顯示最後一筆；點鉛筆開 Modal 新增＋看歷史）。
          舊 workNotes 四欄（上傳 KM／網頁）保留不刪，內頁仍顯示上傳摘要。 */}
      {notesEditId && (() => {
        const target = docs.find((item) => item.id === notesEditId);
        if (!target) return null;
        const historyNotes = [...(target.notes ?? [])].reverse();
        return (
          <Modal title={`備註（${target.code || "未填編號"}）`} note="清單只顯示最後一筆備註；新增備註會保留歷史，不覆寫舊備註。" onClose={() => { setNotesEditId(""); setNewNoteText(""); }}>
            <label className="form-field">新增備註
              <textarea className="text-input" value={newNoteText} onChange={(event) => setNewNoteText(event.target.value)} placeholder="填寫備註內容" />
            </label>
            <div className="capa-action-bar">
              <button type="button" className="button button-primary" onClick={() => void addNote(target)} disabled={!canEdit || !newNoteText.trim()}>新增備註</button>
              <button type="button" className="button button-secondary" onClick={() => { setNotesEditId(""); setNewNoteText(""); }}>完成</button>
            </div>
            <h3>歷史備註（{target.notes.length} 筆）</h3>
            {historyNotes.length === 0 ? (
              <p className="muted-text">尚無備註。</p>
            ) : (
              historyNotes.map((note) => (
                <p key={note.id}><small>{note.createdAt.slice(0, 10)} {note.authorName ? maskName(note.authorName) : ""}：</small>{note.text}</p>
              ))
            )}
          </Modal>
        );
      })()}

      {/* 送審中重提提示（示意圖）：已有進行中審查表案，先彈提示、導向審核作業。 */}
      {pendingCasePrompt && (
        <Modal
          title={`已有進行中的審查表案（${pendingCasePrompt.doc.code || "未填編號"}）`}
          note="此文件已有進行中的審查表案，請先到「審核作業」追蹤，結案後再提出。"
          onClose={() => setPendingCasePrompt(null)}
        >
          <p>
            {pendingCasePrompt.doc.name || "—"} · {pendingCasePrompt.openCase.kind}審查表案（{pendingCasePrompt.openCase.status}
            ，提出人{pendingCasePrompt.openCase.submittedByName ? maskName(pendingCasePrompt.openCase.submittedByName) : "—"}）。
          </p>
          <div className="capa-action-bar">
            <button type="button" className="button button-secondary" onClick={() => setPendingCasePrompt(null)}>取消</button>
            <button
              type="button"
              className="button button-primary"
              onClick={() => { setPendingCasePrompt(null); onGoToReview?.(pendingCasePrompt.openCase.id); }}
            >
              前往審核作業
            </button>
          </div>
        </Modal>
      )}

      {/* v1.89.27：審查表（提出審閱／修訂／廢止／制定；負責組／小組開表單時解析、送出時直接建案，v1.89.62 起 modal 不顯示）。
          v1.89.45 包 C：專家自選 2 位（廢止案除外）＋提出時夾帶送審檔案。
          v1.89.63，Q1 A：制定／修訂在 Modal 內當場填完整審核表（確認事項區），
          送出後直接開始專家審查，不再跳審核作業 wizard。
          v1.89.67：提案視窗照示意圖重做（01 說明／02 審核表確認事項／03 專家審查／
          04 送審附件）；廢止亦填確認事項（Q6 B，推翻 Q4 B），無專家區；
          v1.89.69，問題 2：02 確認事項區移到 03 專家區之前（01→02→03→04），提案 Modal 寬度 80%。
          制定手動填編號／名稱／負責單位（Q2 B）；審閱維持現況不填確認事項（Q5 B）。 */}
      {reviewFormTarget && (
        <Modal
          width80
          title={
            reviewFormTarget.kind === "審閱"
              ? `提出審閱審查表（${reviewFormTarget.doc.code || "未填編號"}）`
              : `發起${reviewFormTarget.kind}`
          }
          onClose={() => setReviewFormTarget(null)}
        >
          <div className="proposal-flow-note">
            {reviewFormTarget.kind === "審閱"
              ? "送出後建立審查表案（待完成內容）、文件改送審中；請到「審核作業」完成審查表內容後送出，開始專家審查（2 位專家＋督導），專業審查通過後由組長派工、組員審核，再經組長→副召集人→召集人，召集人手動公告才生效。"
              : reviewFormTarget.kind === "廢止"
                ? "送出後將進入行政審核（組長→品管組副召集人→品管組召集人→公告）。審核表項目會依文件類別及「審核表設定」自動帶入。"
                : "送出後將進入專家審核（2 位專家＋系統配對直屬督導）；專家審查通過後依序進入行政審核。審核表項目會依文件類別及「審核表設定」自動帶入。"}
          </div>
          <div className="proposal-doc-card">
            <h3>本次{reviewFormTarget.kind === "制定" ? "制定" : reviewFormTarget.kind}文件</h3>
            <p className="proposal-doc-row">
              <span>類別</span>
              <span>
                {reviewFormTarget.doc.category}
                {reviewFormTarget.doc.subCategory ? `／${reviewFormTarget.doc.subCategory}` : ""}
              </span>
            </p>
            {reviewFormTarget.kind === "制定" ? (
              <>
                <label className="form-field">
                  文件編號（必填）
                  <input
                    id="proposal-01-code"
                    className={reviewFormHighlightId === "proposal-01-code" ? "text-input proposal-input-error" : "text-input"}
                    value={reviewFormCreateCode}
                    onChange={(event) => setReviewFormCreateCode(event.target.value)}
                    placeholder="請填寫文件編號"
                    aria-label="制定文件編號"
                  />
                </label>
                <label className="form-field">
                  文件名稱（必填）
                  <input
                    id="proposal-01-name"
                    className={reviewFormHighlightId === "proposal-01-name" ? "text-input proposal-input-error" : "text-input"}
                    value={reviewFormCreateName}
                    onChange={(event) => setReviewFormCreateName(event.target.value)}
                    placeholder="請填寫文件名稱"
                    aria-label="制定文件名稱"
                  />
                </label>
                <label className="form-field">
                  負責單位
                  <input
                    className="text-input"
                    value={reviewFormCreateOwnerUnit}
                    onChange={(event) => setReviewFormCreateOwnerUnit(event.target.value)}
                    placeholder="請填寫負責單位"
                    aria-label="制定負責單位"
                  />
                </label>
                <p className="proposal-doc-row">
                  <span>目前版次</span>
                  <span>—（新文件尚未核定版次）</span>
                </p>
              </>
            ) : (
              <>
                <p className="proposal-doc-row">
                  <span>文件編號</span>
                  <span>{reviewFormTarget.doc.code || "—"}</span>
                </p>
                <p className="proposal-doc-row">
                  <span>文件名稱</span>
                  <span>{reviewFormTarget.doc.name || "—"}</span>
                </p>
                <p className="proposal-doc-row">
                  <span>目前版次</span>
                  <span>{reviewFormTarget.doc.version || "—"}</span>
                </p>
                <p className="proposal-doc-row">
                  <span>負責單位</span>
                  <span>{reviewFormTarget.doc.ownerUnit || "—"}</span>
                </p>
              </>
            )}
          </div>
          <div className="proposal-section">
            <div className="proposal-section-head">
              <h3>
                01{" "}
                {reviewFormTarget.kind === "修訂"
                  ? "修訂說明（選填）"
                  : reviewFormTarget.kind === "廢止"
                    ? "廢止理由（必填）"
                    : reviewFormTarget.kind === "制定"
                      ? "制定說明（選填）"
                      : "審閱說明（選填）"}
              </h3>
            </div>
            <label className="form-field">
              <textarea id="proposal-01-main" className={reviewFormHighlightId === "proposal-01-main" ? "text-input proposal-input-error" : "text-input"} value={reviewFormMain} onChange={(event) => setReviewFormMain(event.target.value)} placeholder={reviewFormTarget.kind === "修訂" ? "請摘要說明本次修訂內容、原因或影響範圍…" : reviewFormTarget.kind === "廢止" ? "填寫廢止理由" : reviewFormTarget.kind === "制定" ? "填寫制定說明（可空）" : "填寫審閱說明（可空）"} aria-label={reviewFormTarget.kind === "修訂" ? "修訂說明" : reviewFormTarget.kind === "廢止" ? "廢止理由" : reviewFormTarget.kind === "制定" ? "制定說明" : "審閱說明"} />
            </label>
            {reviewFormTarget.kind === "修訂" && (
              <p className="settings-note">建議簡述修改重點，方便審查者快速掌握差異。</p>
            )}
          </div>
          {reviewFormTarget.doc.category === "護理指標" && (
            <label className="form-field">指標類別（申請時另選，不回寫主檔子類）
              <select className="text-input" value={reviewFormIndicatorChoice} onChange={(event) => setReviewFormIndicatorChoice(event.target.value)} aria-label="指標類別">
                <option value="">（請選）</option>
                <option value="結構類">結構類</option>
                <option value="過程類">過程類</option>
                <option value="結果類">結果類</option>
              </select>
            </label>
          )}
          {reviewFormTarget.doc.category === "衛教教材" && (
            <label className="form-field">衛教媒體形式（申請時另選，不回寫主檔子類）
              <select className="text-input" value={reviewFormEduMedia} onChange={(event) => setReviewFormEduMedia(event.target.value)} aria-label="衛教媒體形式">
                <option value="">（請選）</option>
                <option value="書面">書面</option>
                <option value="影音">影音</option>
                <option value="電子書">電子書</option>
              </select>
            </label>
          )}
          {reviewFormTarget.kind === "修訂" && (reviewFormTarget.doc.category === "照護標準" || reviewFormTarget.doc.category === "護理技術" || reviewFormTarget.doc.category === "作業指導書") && (
            <>
              <label className="form-field">
                <input type="checkbox" checked={reviewFormNeedsIndicator} onChange={(event) => setReviewFormNeedsIndicator(event.target.checked)} /> 需要修改對應護理指標（勾選時只提醒對應指標的負責人）
              </label>
              {/* v1.89.69，問題 1：對應指標區只在勾選「需要修改對應護理指標」時才展開；
                  不勾選不渲染、不查詢、不載入；改為可搜尋單選，未輸入關鍵字不列出指標名稱。 */}
              {reviewFormNeedsIndicator && (
                <div className="form-field">對應護理指標（單選一支，送出時一併存入文件；已有 2 支時請到「文件與指標對應設定」調整）
                  {(reviewFormTarget.doc.relatedIndicatorIds ?? []).length >= 2 ? (
                    <>
                      <p className="settings-note">此文件已對應 2 支指標（上限），修訂提案不可再加，兩支皆保留。</p>
                      {linkedIndicatorsForDoc({ relatedIndicatorIds: reviewFormTarget.doc.relatedIndicatorIds ?? [] }, reviewFormIndicators).map((indicator) => (
                        <label key={indicator.id} className="review-wizard-check">
                          <input type="checkbox" checked disabled /> {indicator.code} · {indicator.name}
                          {indicator.ownerIds.length > 0 ? `（負責人：${indicator.ownerIds.map((id) => reviewFormUsers.find((u) => u.staffId === id)?.name ?? id).join("、")}）` : ""}
                        </label>
                      ))}
                    </>
                  ) : (
                    <>
                      <label className="review-wizard-check">
                        <input
                          type="radio"
                          name="review-linked-indicator"
                          checked={reviewFormLinkedIds.length === 0}
                          onChange={() => setReviewFormLinkedIds([])}
                        /> 不對應指標
                      </label>
                      {reviewFormLinkedIds.length > 0 && linkedIndicatorsForDoc({ relatedIndicatorIds: reviewFormLinkedIds }, reviewFormIndicators).map((indicator) => (
                        <label key={indicator.id} className="review-wizard-check">
                          <input
                            type="radio"
                            name="review-linked-indicator"
                            checked={reviewFormLinkedIds[0] === indicator.id}
                            onChange={() => setReviewFormLinkedIds([indicator.id])}
                          /> {indicator.code} · {indicator.name}
                          {indicator.ownerIds.length > 0 ? `（負責人：${indicator.ownerIds.map((id) => reviewFormUsers.find((u) => u.staffId === id)?.name ?? id).join("、")}）` : ""}
                        </label>
                      ))}
                      <label className="form-field">搜尋指標（編號或名稱）
                        <input className="text-input" value={reviewFormIndicatorQuery} onChange={(event) => setReviewFormIndicatorQuery(event.target.value)} placeholder="請輸入編號或名稱關鍵字搜尋" aria-label="搜尋對應護理指標" />
                      </label>
                      {reviewFormIndicatorQuery.trim() === "" ? (
                        <p className="settings-note">請輸入編號或名稱關鍵字搜尋（未輸入關鍵字前不列出指標）。</p>
                      ) : reviewFormIndicatorSearching ? (
                        <p className="settings-note">搜尋中…</p>
                      ) : reviewFormIndicatorResults.length === 0 ? (
                        <p className="settings-note">找不到符合的指標，請更換關鍵字。</p>
                      ) : (
                        <>
                          {reviewFormIndicatorResults.filter((indicator) => indicator.id !== reviewFormLinkedIds[0]).map((indicator) => (
                            <label key={indicator.id} className="review-wizard-check">
                              <input
                                type="radio"
                                name="review-linked-indicator"
                                checked={reviewFormLinkedIds[0] === indicator.id}
                                onChange={() => {
                                  setReviewFormLinkedIds([indicator.id]);
                                  setReviewFormIndicators((current) => current.some((row) => row.id === indicator.id) ? current : [...current, indicator]);
                                }}
                              /> {indicator.code} · {indicator.name}
                              {indicator.owners.length > 0 ? `（負責人：${indicator.owners.map((id) => reviewFormUsers.find((u) => u.staffId === id)?.name ?? id).join("、")}）` : ""}
                            </label>
                          ))}
                          {reviewFormIndicatorTruncated && (
                            <p className="settings-note">符合的指標超過 20 筆，僅顯示前 20 筆，請縮小關鍵字範圍。</p>
                          )}
                        </>
                      )}
                    </>
                  )}
                  {reviewFormLinkedIds.length > 0 && (
                    <p className="settings-note">送出後將提醒對應指標負責人：{linkedIndicatorsForDoc({ relatedIndicatorIds: reviewFormLinkedIds }, reviewFormIndicators.map((item) => ({ ...item, ownerNames: item.owners.map((id) => reviewFormUsers.find((u) => u.staffId === id)?.name ?? id) }))).flatMap((item) => item.ownerNames).filter((name, index, list) => list.indexOf(name) === index).join("、") || "（對應指標尚無負責人）"}</p>
                  )}
                </div>
              )}
            </>
          )}
          {reviewFormTarget.kind === "廢止" && (
            <label className="form-field">替代文件（可空）
              <input className="text-input" value={reviewFormAlternative} onChange={(event) => setReviewFormAlternative(event.target.value)} placeholder="廢止後替代的文件編號／名稱" />
            </label>
          )}
          {(reviewFormTarget.kind === "制定" || reviewFormTarget.kind === "修訂" || reviewFormTarget.kind === "廢止") && (
            <ProposalReviewFormSection
              items={reviewFormProposalItems}
              checklist={reviewFormChecklist}
              onChecklistChange={setReviewFormChecklist}
              signatures={reviewFormSignatures}
              onSignaturesChange={setReviewFormSignatures}
              publicSignatureNeeded={reviewFormPublicNeeded}
              publicSignature={reviewFormPublicSignature}
              onPublicSignatureChange={setReviewFormPublicSignature}
              done={proposalProgress.done}
              total={proposalProgress.total}
              open={reviewFormChecklistOpen}
              onToggleOpen={() => setReviewFormChecklistOpen((open) => !open)}
              highlightId={reviewFormHighlightId}
              contextLabel={`${reviewFormTarget.doc.category}${reviewFormTarget.doc.subCategory ? `／${reviewFormTarget.doc.subCategory}` : ""}`}
            />
          )}
          {reviewFormTarget.kind !== "廢止" && (
            <div className="proposal-section">
              <div className="proposal-section-head">
                <h3>03 專家審查</h3>
                <span className="proposal-section-count">需指定 2 位專家</span>
              </div>
              <p className="settings-note">專家由送審人自選 2 位（先選專家角色，再選系統內候選或手填院外專家並用；資格：主治醫師／具教育部部定教職者／護理層級 N4；候選名單由系統依資格帶出，未選齊無法送出）。院外專家無職編，審查結果由申請人在提案時代填。督導由系統自動配對申請人所屬督導。</p>
              <div id="proposal-expert-1" className={reviewFormHighlightId === "proposal-expert-1" ? "proposal-missing" : undefined}>
                {expertPickField(0, "專家 1")}
              </div>
              <div id="proposal-expert-2" className={reviewFormHighlightId === "proposal-expert-2" ? "proposal-missing" : undefined}>
                {expertPickField(1, "專家 2")}
              </div>
            </div>
          )}
          <div id="proposal-section-04" className={reviewFormHighlightId === "proposal-section-04" ? "proposal-section proposal-missing" : "proposal-section"}>
            <div className="proposal-section-head">
              <h3>04 送審附件</h3>
              {reviewFormTarget.kind === "廢止" ? (
                <span className="proposal-section-count">可空</span>
              ) : (
                <span className="proposal-required">至少 1 個檔案</span>
              )}
            </div>
            <div
              className="proposal-dropzone"
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                const dropped = Array.from(event.dataTransfer.files ?? []);
                if (dropped.length > 0) setReviewFormFiles((current) => [...current, ...dropped]);
              }}
            >
              <label className="proposal-dropzone-label">
                ＋ 選擇檔案或拖曳至此，可多選，單檔上限 10 MB
                <input
                  type="file"
                  multiple
                  onChange={(event) => {
                    const picked = Array.from(event.target.files ?? []);
                    if (picked.length > 0) setReviewFormFiles((current) => [...current, ...picked]);
                    event.target.value = "";
                  }}
                  aria-label="夾帶送審檔案"
                />
              </label>
            </div>
            {reviewFormFiles.length > 0 && (
              <ul className="proposal-file-list">
                {reviewFormFiles.map((file, fileIndex) => (
                  <li key={`${file.name}-${fileIndex}`} className="proposal-file-row">
                    <span>
                      {file.name}（已選取）
                    </span>
                    <button
                      type="button"
                      className="button button-outline button-sm"
                      onClick={() =>
                        setReviewFormFiles((current) =>
                          current.filter((_, index) => index !== fileIndex),
                        )
                      }
                      aria-label={`移除檔案 ${file.name}`}
                    >
                      移除
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {reviewFormSubmitMissing.length > 0 && (
            <div className="proposal-missing-list" role="alert">
              <p><b>尚有 {reviewFormSubmitMissing.length} 項未完成，請依下方清單補齊後再送出：</b></p>
              {(["01", "02", "03", "04"] as const).map((section) => {
                const group = reviewFormSubmitMissing.filter((entry) => entry.section === section);
                if (group.length === 0) return null;
                return (
                  <div key={section}>
                    <h4>{group[0]!.sectionTitle}</h4>
                    <ul>
                      {group.map((entry) => (
                        <li key={entry.id}>
                          <button type="button" onClick={() => focusProposalMissingItem(entry)}>
                            {entry.text}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
          )}
          {reviewFormSubmitError && (
            <div className="capa-error" role="alert"><AlertTriangle size={17} />{reviewFormSubmitError}<button aria-label="關閉錯誤" onClick={() => { setReviewFormSubmitError(""); setReviewFormSubmitMissing([]); }}><X size={16} /></button></div>
          )}
          <div className="proposal-footer">
            <p className="settings-note">
              {reviewFormTarget.kind === "廢止"
                ? "送出前請確認確認事項皆已完成。"
                : reviewFormTarget.kind === "審閱"
                  ? "送出前請確認已附上至少一份送審檔案。"
                  : "送出前請確認確認事項皆已完成，且已附上至少一份送審檔案。"}
            </p>
            <div className="capa-action-bar">
              <button type="button" className="button button-secondary" onClick={() => setReviewFormTarget(null)}>取消</button>
              <button type="button" className="button button-primary" onClick={() => void submitReviewForm()} disabled={reviewFormSaving}>{reviewFormSaving ? "送出中…" : `送出${reviewFormTarget.kind}審查表 →`}</button>
            </div>
          </div>
        </Modal>
      )}

      {formOpen && draft && (
        <Modal title={docs.some((item) => item.id === draft.id) ? "編輯文件" : "新增文件"} note={DOCUMENT_STATUS_MANUAL_TEST_MODE ? "測試期間：狀態欄可手動調整（正式上線前改回依審核流程，見 DOCUMENT_STATUS_MANUAL_TEST_MODE）；草稿由內頁「送審」進入審核，全部核准後才列正式文件；送審中不可編輯。" : "狀態由審核流程決定，不可手填：草稿由內頁「送審」進入審核，全部核准後才列正式文件；送審中不可編輯。"} onClose={() => { setFormOpen(false); setDraft(null); }} wide>
          <div className="capa-form-grid two">
            <label className="form-field">編號（必填，唯一、永不重用）
              <input className="text-input" value={draft.code} onChange={(event) => updateDraft({ code: event.target.value })} placeholder="例如 護理-腫瘤-3-0029" />
            </label>
            <label className="form-field">主題／名稱（必填）
              <input className="text-input" value={draft.name} onChange={(event) => updateDraft({ name: event.target.value })} placeholder="文件主題" />
            </label>
            <label className="form-field">文件類別
              <select className="text-input" value={labelForDocumentCategory(draft.category, draft.subCategory)} onChange={(event) => { const target = documentCategoryTarget(event.target.value); const category = target.category as DocumentCategory; const subCategory = target.subCategory; if (draft.reviewGroupId) { updateDraft({ category, subCategory }); return; } const auto = autoReviewGroupForDoc(category, draft.ownerUnit, reviewGroups, reviewUnits); updateDraft({ category, subCategory, reviewGroupId: auto.reviewGroupId, reviewWorkGroupId: "" }); }}>
                {documentCategories.map((item) => <option key={item} value={item}>{item}</option>)}
                {!documentCategories.includes(labelForDocumentCategory(draft.category, draft.subCategory)) && (
                  <option key="__old-value" value={labelForDocumentCategory(draft.category, draft.subCategory)}>{labelForDocumentCategory(draft.category, draft.subCategory)}（舊值，不在現行清單）</option>
                )}
              </select>
            </label>
            <label className="form-field">子類
              <select className="text-input" value={draft.subCategory} onChange={(event) => updateDraft({ subCategory: event.target.value })} disabled={subCategories.length === 0 && !draft.subCategory}>
                <option value="">（無子類）</option>
                {formSubCategories.map((item) => <option key={item} value={item}>{item}{draft.subCategory === item && !subCategories.includes(item) ? "（舊值，不在現行清單）" : ""}</option>)}
              </select>
            </label>
            <label className="form-field">負責審核的品管組（未設不擋；類別／擬定單位會自動帶入，可手動改）
              <select className="text-input" value={draft.reviewGroupId} onChange={(event) => updateDraft({ reviewGroupId: event.target.value, reviewWorkGroupId: "" })}>
                <option value="">（未設定）</option>
                {topLevelGroups(reviewGroups).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
            <label className="form-field">負責審核的工作小組（未設不擋；先選品管組）
              <select className="text-input" value={draft.reviewWorkGroupId} onChange={(event) => updateDraft({ reviewWorkGroupId: event.target.value })} disabled={!draft.reviewGroupId}>
                <option value="">（未設定）</option>
                {workGroupsOf(reviewGroups, draft.reviewGroupId).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
            <label className="form-field">擬定單位
              <input className="text-input" value={draft.ownerUnit} onChange={(event) => updateDraft({ ownerUnit: event.target.value })} />
            </label>
            <label className="form-field">文件負責人
              <input className="text-input" value={draft.ownerName} onChange={(event) => updateDraft({ ownerName: event.target.value })} placeholder="姓名" />
            </label>
            <label className="form-field">版次
              <input className="text-input" value={draft.version} onChange={(event) => updateDraft({ version: event.target.value })} />
            </label>
            {DOCUMENT_STATUS_MANUAL_TEST_MODE ? (
              <label className="form-field">狀態（測試期間可手動調整；正式上線前改回依審核流程）
                <select className="text-input" value={draft.status} onChange={(event) => updateDraft({ status: event.target.value as GuidelineDoc["status"] })}>
                  {DOCUMENT_STATUSES.map((item) => <option key={item} value={item}>{item}</option>)}
                </select>
              </label>
            ) : (
              <label className="form-field">狀態（由審核流程決定，不可手填）
                <input className="text-input" value={draft.status} disabled />
              </label>
            )}
            <label className="form-field">制定日期
              <input type="date" className="text-input" value={draft.announceDate} onChange={(event) => updateDraft({ announceDate: event.target.value })} />
            </label>
            <label className="form-field">修訂日期
              <input type="date" className="text-input" value={draft.lastRevisionDate} onChange={(event) => updateDraft({ lastRevisionDate: event.target.value })} />
            </label>
            <label className="form-field">審閱日期
              <input type="date" className="text-input" value={draft.lastReviewDate} onChange={(event) => updateDraft({ lastReviewDate: event.target.value })} />
            </label>
          </div>
          <label className="form-field">修訂摘要
            <textarea className="text-input" value={draft.revisionSummary} onChange={(event) => updateDraft({ revisionSummary: event.target.value })} placeholder="修訂內容摘要；修訂時附新舊 diff（第 3 期）" />
          </label>
          <label className="form-field">附件（名稱／連結，每行一筆）
            <textarea className="text-input" value={draft.attachments.join("\n")} onChange={(event) => updateDraft({ attachments: event.target.value.split("\n").map((s) => s.trim()).filter(Boolean) })} />
          </label>
          <div className="capa-action-bar">
            <button className="button button-secondary" onClick={() => { setFormOpen(false); setDraft(null); }}>取消</button>
            <button className="button button-primary" onClick={() => void saveForm()} disabled={saving}>{saving ? "儲存中…" : "儲存"}</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
