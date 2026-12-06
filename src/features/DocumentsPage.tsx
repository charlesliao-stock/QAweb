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
 * 第 6 期：閱讀簽收——生效後適用人員簽收，完成度以「人×版本」追蹤；
 *   簽收逾期只列管、不擋事（T5 未定）。
 * 2026-12-05：清單改查詢後顯示（進頁不載入、不渲染，按「查詢」才首次載入，
 *   篩選條件改動不再即時重算）＋每頁 50 筆＋固定欄寬／凍結首末欄；
 *   備註欄改文字摘要，點「編輯備註」才開彈窗編輯（清單每列不再放日期輸入框）。
 * v1.89.27：審閱／修訂／廢止改走審查表案（reviewCases 獨立集合，七階）——
 *   清單操作選單加「審閱」，修訂／廢止先開審查表、送出後建案、文件改送審中，
 *   廢止核准後狀態才改廢止；到期清單每列可直接提出審閱／修訂；備註改多筆文字
 *   （清單只顯示最後一筆，歷史保留在備註 Modal 內；舊 workNotes 四欄保留）。
 * 資料走 guidelineDocs 集合，經 src/lib/db.ts 雙寫；
 * 模板與 T4 設定存 systemParams/documentApprovalSettings（管理員可寫）。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ChevronLeft, Pencil, Plus, RefreshCw, X } from "lucide-react";
import "./capa/capa.css";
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
  topLevelGroups,
  workGroupsOf,
  type OrgGroupInput,
  type OrgUnitInput,
  type OrgUserInput,
} from "../lib/orgStructure";
import {
  DEFAULT_APPROVAL_TEMPLATE_STEPS,
  DOCUMENT_CATEGORIES,
  DOCUMENT_REVIEW_ORDER,
  DOCUMENT_STATUSES,
  DOCUMENT_STATUS_MANUAL_TEST_MODE,
  abolishPrecheck,
  addDocNote,
  approvalChecklistProgress,
  assignApprovalStepAssignee,
  autoAssignReviewCases,
  buildImportedGuidelineDoc,
  buildReceipt,
  canDecideStep,
  canSignReceipt,
  cloneTemplateSteps,
  completeReviewCase,
  countDocStats,
  currentApprovalStepIndex,
  decideApprovalStep,
  describeWriteError,
  diffGuidelineDoc,
  docNoteSummary,
  documentImportTemplateRows,
  documentReviewStatusText,
  dueReviewDocs,
  emptyGuidelineDoc,
  filterGuidelineDocs,
  formatWorkNotes,
  importGuidelineDocs,
  isFormalDocument,
  loadApprovalSettings,
  loadGuidelineDocVersionSnapshot,
  loadGuidelineDocs,
  loadReceiptsForDoc,
  loadReviewCases,
  manualRemindReviewCase,
  newGuidelineDocId,
  normalizeGuidelineDoc,
  parseGuidelineDocFromWordText,
  professionalReviewComplete,
  receiptAudience,
  receiptProgress,
  refreshReviewCaseStatus,
  resolveApprovalTemplateSteps,
  resolveSubCategories,
  reviewDueDates,
  reviewScheduleClass,
  reviewScheduleText,
  saveApprovalSettings,
  saveGuidelineDoc,
  saveGuidelineDocVersionSnapshot,
  saveReceipt,
  saveReviewCase,
  submitForReview,
  templateKeyFor,
  validateTemplateSteps,
  type ApprovalActor,
  type DocumentApprovalSettings,
  type DocumentApprovalTemplateStep,
  type DocumentCategory,
  type DocumentReceipt,
  type DocumentReviewCase,
  type GuidelineDoc,
} from "../lib/documents";
import {
  buildReviewCaseForDoc,
  loadReviewCases as loadApprovalCases,
  openReviewCaseForTarget,
  saveReviewCase as saveApprovalCase,
  type ReviewCase,
  type ReviewCaseKind,
} from "../lib/reviewCases";

type SortKey = "code" | "name" | "subCategory" | "ownerUnit" | "ownerName" | "announceDate" | "lastRevisionDate" | "lastReviewDate" | "status" | "updatedAt";

/** 統計卡鍵：total 總數／draft 新增（嚴格版 status === 草稿）／inReview 送審中／overdue 逾期未完成。 */
type DocStatCardKey = "total" | "draft" | "inReview" | "overdue";

/** 狀態篩選三種審核流程呈現（2026-12-06）：--／送審中／送審完成，待公告。 */
const DOCUMENT_REVIEW_STATUS_OPTIONS = ["--", "送審中", "送審完成，待公告"] as const;

/** 清單分頁筆數（2026-12-05，客戶端分頁；資料已全量在記憶體）。 */
const PAGE_SIZE = 50;

/** 子類設定草稿：設定值（生效對照）轉每類別頓號分隔文字，供設定區輸入框編輯。 */
function subCategoryTextFromSettings(settings: DocumentApprovalSettings | null): Record<string, string> {
  const resolved = resolveSubCategories(settings?.subCategories ?? null);
  const out: Record<string, string> = {};
  for (const category of DOCUMENT_CATEGORIES) out[category] = resolved[category].join("、");
  return out;
}

/** 子類設定草稿轉儲存值：頓號／逗號／換行分隔，去空白、去空字串、去重。 */
function subCategoriesFromText(text: Record<string, string>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const category of DOCUMENT_CATEGORIES) {
    const items: string[] = [];
    for (const item of (text[category] ?? "").split(/[、,，\n]+/)) {
      const value = item.trim();
      if (value && !items.includes(value)) items.push(value);
    }
    out[category] = items;
  }
  return out;
}

export function DocumentsPage({ onAction, onGoToReview }: { onAction: (message: string) => void; onGoToReview?: () => void }) {
  const { user } = useAuth();
  const { isAdmin } = usePermissions();
  const roles = user?.roles ?? [];
  // 寫入規則只放行品管組執行幹事與系統管理員；前端同口徑收斂按鈕，
  // 後端規則仍是最後一道防線（非幹事寫入會被規則擋下並顯示錯誤）。
  const canEdit = isAdmin || roles.includes("品管組執行幹事");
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
  // groups＋units 只讀一次（自動帶入與下拉選項用）；scope 用人員 memberships 供六關組別限定。
  const [reviewGroups, setReviewGroups] = useState<OrgGroupInput[]>([]);
  const [reviewUnits, setReviewUnits] = useState<OrgUnitInput[]>([]);
  const [reviewGroupFilter, setReviewGroupFilter] = useState("");
  const [approvalScopeUsers, setApprovalScopeUsers] = useState<OrgUserInput[]>([]);
  // 年份／年別：照抄指標管理（總覽）定義與選項——年份為今年往前 2 年～往後 1 年，
  // 年別跟隨系統管理「統計週期」設定（不可手動切換）；兩者皆為年度上下文，
  // 不隱藏文件列（文件無年度生命週期欄位可對應）。
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [statsCycle, setStatsCycle] = useState<"year" | "academic">("year");
  const [selectedId, setSelectedId] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [draft, setDraft] = useState<GuidelineDoc | null>(null);
  // v1.89.27：審查表（提出審閱／修訂／廢止一律先開審查表，送出後建案、進七階）
  const [reviewFormTarget, setReviewFormTarget] = useState<{ doc: GuidelineDoc; kind: ReviewCaseKind } | null>(null);
  // 送審中重提提示（示意圖）：已有進行中審查表案時不直接開表單，先彈提示、導向待我審核。
  const [pendingCasePrompt, setPendingCasePrompt] = useState<{ doc: GuidelineDoc; openCase: ReviewCase } | null>(null);
  const [reviewFormMain, setReviewFormMain] = useState("");
  const [reviewFormImpact, setReviewFormImpact] = useState("");
  const [reviewFormAlternative, setReviewFormAlternative] = useState("");
  const [reviewFormUsers, setReviewFormUsers] = useState<OrgUserInput[]>([]);
  const [reviewFormSaving, setReviewFormSaving] = useState(false);
  // 第 2 期：審核流程狀態
  const [settings, setSettings] = useState<DocumentApprovalSettings | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [templateKey, setTemplateKey] = useState("預設");
  const [templateSteps, setTemplateSteps] = useState<DocumentApprovalTemplateStep[]>(() => cloneTemplateSteps());
  const [remindDaysText, setRemindDaysText] = useState("30");
  const [remindTimes, setRemindTimes] = useState(1);
  const [annualReviewMonths, setAnnualReviewMonths] = useState(12);
  const [revisionIntervalMonths, setRevisionIntervalMonths] = useState(36);
  const [escalateRole, setEscalateRole] = useState("");
  const [manualRemindEnabled, setManualRemindEnabled] = useState(true);
  // 子類設定草稿：每類別以頓號分隔的子類文字（管理員設定區「子類設定」小節編輯，
  // 與模板／定期審閱設定同一顆儲存按鈕存入 systemParams/documentApprovalSettings）。
  const [subCategoryText, setSubCategoryText] = useState<Record<string, string>>({});
  const [decisionNote, setDecisionNote] = useState("");
  const [assignId, setAssignId] = useState("");
  const [assignName, setAssignName] = useState("");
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
  const [settingsSaving, setSettingsSaving] = useState(false);
  // 第 4 期：定期修審案（載入時系統自動派案；提醒管道為系統內清單）
  const [reviewCases, setReviewCases] = useState<DocumentReviewCase[]>([]);
  const [reviewOpen, setReviewOpen] = useState(false);
  const autoAssignedRef = useRef(false);
  // v1.89.27：審查表案（reviewCases；提出審閱／修訂／廢止的七階案件）
  const [approvalCases, setApprovalCases] = useState<ReviewCase[]>([]);
  // 第 5 期：批次匯入
  const [importOpen, setImportOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importResults, setImportResults] = useState<{ fileName: string; imported: number; errors: string[]; warnings: string[]; skipped: string[]; code?: string; version?: string }[]>([]);
  const importFileRef = useRef<HTMLInputElement>(null);
  const importWordFileRef = useRef<HTMLInputElement>(null);
  // 第 6 期：閱讀簽收（正式文件內頁才載入適用人員與簽收紀錄）
  const [receiptUsers, setReceiptUsers] = useState<{ staffId: string; name: string; unitCode: string }[]>([]);
  const [receipts, setReceipts] = useState<DocumentReceipt[]>([]);
  const [receiptMethod, setReceiptMethod] = useState<DocumentReceipt["method"]>("");
  const [receiptSigning, setReceiptSigning] = useState(false);

  const actor: ApprovalActor = {
    id: actorId,
    name: actorName,
    roles,
    title: user?.title ?? "",
    isAdmin,
  };
  // 具名指派（審查員）：管理員／幹事可指派；審查員另由組長分配。
  const canAssign = canEdit || roles.includes("組長");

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
          ? autoAssignReviewCases(rows, refreshed, { id: actorId, name: actorName }, today, reviewSettings.review)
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
    if (!dataLoaded) await reload();
  }, [dataLoaded, reload]);

  // 查詢（2026-12-05）：首次按查詢才載入資料（進頁不載入）；之後按查詢只把
  // 草稿條件一次套用為正式篩選條件，不重讀資料庫（資料已全量在記憶體，篩選在
  // 客戶端做；要重讀請按清單右上「重新載入」）。
  const runSearch = useCallback(async () => {
    await applySearchValues({
      keyword: keywordDraft,
      category: categoryFilter,
      subCategory: subCategoryFilter,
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
        setSubCategoryText(subCategoryTextFromSettings(value));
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

  // 生效的子類對照（管理端設定＋預設值逐類別 fallback；設定未載入時全用預設值）。
  const effectiveSubCategories = useMemo(
    () => resolveSubCategories(settings?.subCategories ?? null),
    [settings?.subCategories],
  );

  // 篩選列子類選項依類別連動：選了類別只列該類別子類；未選類別列全部子類。
  const filterSubCategories = useMemo(() => {
    if (categoryFilter) return effectiveSubCategories[categoryFilter as DocumentCategory];
    const all: string[] = [];
    for (const category of DOCUMENT_CATEGORIES) {
      for (const sub of effectiveSubCategories[category]) {
        if (!all.includes(sub)) all.push(sub);
      }
    }
    return all;
  }, [categoryFilter, effectiveSubCategories]);

  // 切換模板對象時，載入該對象的關卡（未設定者用預設六關）。
  const openTemplateFor = (key: string) => {
    setTemplateKey(key);
    const steps = settings ? resolveApprovalTemplateSteps(settings.templates, key.includes("／") ? key.split("／")[0] : key, key.includes("／") ? key.split("／")[1] : "") : cloneTemplateSteps();
    setTemplateSteps(steps);
    if (settings) {
      setRemindDaysText(settings.review.remindDaysBefore.join("、"));
      setRemindTimes(settings.review.remindTimes);
      setAnnualReviewMonths(settings.review.annualReviewMonths);
      setRevisionIntervalMonths(settings.review.revisionIntervalMonths);
      setEscalateRole(settings.review.overdueEscalateRole);
      setManualRemindEnabled(settings.review.manualRemindEnabled);
      setSubCategoryText(subCategoryTextFromSettings(settings));
    }
  };

  const moveTemplateStep = (index: number, delta: number) => {
    setTemplateSteps((current) => {
      const next = [...current];
      const target = index + delta;
      if (target < 0 || target >= next.length) return current;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const saveSettings = async () => {
    if (!settings) return;
    const check = validateTemplateSteps(templateSteps);
    if (!check.ok) { setError(check.reason); return; }
    const days = remindDaysText.split("、").map((item) => Number(item.trim())).filter((item) => Number.isFinite(item) && item > 0);
    if (days.length === 0) { setError("提醒天數請填至少一個正整數（以頓號分隔，例如 60、30、7）。"); return; }
    setSettingsSaving(true);
    setError("");
    try {
      const next: DocumentApprovalSettings = {
        templates: { ...settings.templates, [templateKey]: cloneTemplateSteps(templateSteps) },
        review: {
          remindDaysBefore: days,
          remindTimes: Math.max(1, Math.floor(remindTimes) || 1),
          annualReviewMonths: Math.max(1, Math.floor(annualReviewMonths) || 12),
          revisionIntervalMonths: Math.max(1, Math.floor(revisionIntervalMonths) || 36),
          overdueEscalateRole: escalateRole.trim(),
          manualRemindEnabled,
        },
        subCategories: subCategoriesFromText(subCategoryText),
      };
      await saveApprovalSettings(next, { id: actorId, name: actorName });
      setSettings(next);
      onAction("審核模板、子類設定與定期審閱設定已儲存（第 4 期：提醒天數／次數、年度審閱與修訂間隔月數與逾期升級對象皆可設定）");
    } catch (cause) {
      setError(toErrorMessage(cause, "設定儲存失敗，請確認系統管理權限與資料庫連線。"));
    } finally {
      setSettingsSaving(false);
    }
  };

  const persistReviewedDoc = async (value: GuidelineDoc, action: string, detail: string) => {
    setSaving(true);
    setError("");
    try {
      await saveGuidelineDoc(value, { id: actorId, name: actorName }, action, detail);
      setDocs((current) => [value, ...current.filter((item) => item.id !== value.id)]);
      onAction(detail);
    } catch (cause) {
      setError(toErrorMessage(cause, "儲存失敗，請確認文件管理權限與資料庫連線。"));
    } finally {
      setSaving(false);
    }
  };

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

  // v1.89.27：開審查表（提出審閱／修訂／廢止三分流；負責組／小組由文件自動帶入，
  // 送出後建案、文件改送審中，進入七階，不能直接生效）。
  const openReviewForm = (item: GuidelineDoc, kind: ReviewCaseKind) => {
    if (!canEdit) return;
    const openCase = openReviewCaseForTarget(item.id, approvalCases);
    if (openCase) {
      // 已有進行中審查表案：不開表單，先彈提示、導向待我審核（示意圖）。
      setPendingCasePrompt({ doc: item, openCase });
      return;
    }
    setReviewFormMain("");
    setReviewFormImpact("");
    setReviewFormAlternative("");
    setReviewFormTarget({ doc: item, kind });
    setError("");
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

  // v1.89.27：送出審查表——建審查表案（待指派）、文件改送審中、進七階。
  // 修訂先比對舊版快照產生 diff；廢止只改送審中，核准後才改廢止。
  const submitReviewForm = async () => {
    if (!reviewFormTarget || !canEdit) return;
    const { doc: item, kind } = reviewFormTarget;
    if (kind === "廢止") {
      const check = abolishPrecheck(item);
      if (!check.ok) { setError(check.reason); return; }
    }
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
    const scope = buildApprovalScope(
      { reviewGroupId: item.reviewGroupId, reviewWorkGroupId: item.reviewWorkGroupId },
      reviewFormUsers,
    );
    const leaderNames = (scope?.leaderIds ?? []).map(
      (id) => reviewFormUsers.find((user) => user.staffId === id)?.name ?? id,
    );
    const stepsForDoc = resolveApprovalTemplateSteps(settings?.templates ?? {}, item.category, item.subCategory);
    const result = buildReviewCaseForDoc(
      item,
      kind,
      {
        revisionContent: kind === "修訂" ? reviewFormMain : "",
        abolishReason: kind === "廢止" ? reviewFormMain : "",
        submitNote: kind === "審閱" ? reviewFormMain : "",
        impactScope: reviewFormImpact,
        alternativeDoc: reviewFormAlternative,
        revisionDiff,
      },
      stepsForDoc,
      { leaderIds: scope?.leaderIds ?? [], leaderNames, convenerIds: scope?.convenerIds ?? [] },
      { id: actorId, name: actorName },
      approvalCases,
    );
    if (!result.ok || !result.reviewCase || !result.doc) { setError(result.reason); return; }
    setReviewFormSaving(true);
    setError("");
    try {
      await saveApprovalCase(result.reviewCase, { id: actorId, name: actorName }, `提出${kind}審查表`, `${item.code}｜${item.name}｜待指派（組長收案指派後進七階）`);
      await saveGuidelineDoc(result.doc, { id: actorId, name: actorName }, `提出${kind}審查表`, `${item.code}｜已送審中（審查表案待指派）`);
      setApprovalCases((current) => [result.reviewCase!, ...current]);
      setDocs((current) => [result.doc!, ...current.filter((row) => row.id !== result.doc!.id)]);
      setReviewFormTarget(null);
      onAction(`已提出${kind}審查表（待指派：組長收案指派審查員後才進七階，核准才生效）`);
    } catch (cause) {
      setError(toErrorMessage(cause, "審查表送出失敗，請確認文件管理權限與資料庫連線。"));
    } finally {
      setReviewFormSaving(false);
    }
  };

  const submitDoc = async () => {
    if (!selected || !canEdit) return;
    // v1.89.27：修訂草稿重提改開審查表（填修訂內容與理由），送出後建案、進七階，
    // 不直接送審；初版草稿沿用舊送審路徑。
    if (selected.revisionOfVersion) { openReviewForm(selected, "修訂"); return; }
    // 第 3 期：修訂案送審附舊版快照全文與新舊 diff（審查人看得到 diff 才准生效）。
    // 舊版全文以核准時寫入的版本快照為準；快照不存在時把缺口寫進 diff，不靜默送審。
    let docToSubmit = selected;
    if (selected.revisionOfVersion) {
      const oldSnapshot = await loadGuidelineDocVersionSnapshot(selected.id, selected.revisionOfVersion);
      const diff = oldSnapshot
        ? diffGuidelineDoc(oldSnapshot, selected)
        : [`舊版 ${selected.revisionOfVersion} 的快照不存在，無法比對新舊內容（請確認該版核准時是否已寫入快照）。`];
      docToSubmit = { ...selected, revisionDiff: diff.length > 0 ? diff : ["本次修訂無欄位變動（僅重新送審）。"] };
    }
    const stepsForDoc = resolveApprovalTemplateSteps(settings?.templates ?? {}, docToSubmit.category, docToSubmit.subCategory);
    const result = submitForReview(docToSubmit, stepsForDoc, { id: actorId, name: actorName });
    if (!result.ok || !result.doc) { setError(result.reason); return; }
    setDecisionNote("");
    await persistReviewedDoc(result.doc, "送審文件", `已送審（${result.doc.templateKey}模板，共 ${result.doc.approvalSteps.length} 關）${result.doc.revisionDiff.length > 0 ? `；修訂 diff 共 ${result.doc.revisionDiff.length} 項` : ""}`);
  };

  const decideStep = async (decision: "核准" | "退回") => {
    if (!selected) return;
    const index = currentApprovalStepIndex(selected);
    if (index < 0) { setError("目前無待審關卡。"); return; }
    const result = decideApprovalStep(selected, index, actor, decision, decisionNote, approvalScope);
    if (!result.ok || !result.doc) { setError(result.reason); return; }
    setDecisionNote("");
    // 第 3 期：核准列正式文件時，先寫入版本快照（全文，append-only），
    // 快照寫入失敗就擋下，不讓文件先變正式、快照卻缺版。
    // 注意：decideApprovalStep 核准修訂時已清空 revisionOfVersion，先記下是否為修訂案。
    const wasRevision = !!selected.revisionOfVersion;
    if (decision === "核准" && result.doc.status === "正式") {
      setSaving(true);
      try {
        await saveGuidelineDocVersionSnapshot(
          result.doc,
          wasRevision ? "修訂核准" : "初版核准",
          { id: actorId, name: actorName },
        );
      } catch (cause) {
        setSaving(false);
        setError(toErrorMessage(cause, "版本快照寫入失敗，文件尚未列為正式文件，請稍後重試核准。"));
        return;
      } finally {
        setSaving(false);
      }
    }
    await persistReviewedDoc(
      result.doc,
      decision === "核准" ? "審核核准" : "審核退回",
      decision === "核准"
        ? result.doc.status === "正式" ? `全部核准，已列為正式文件 ${result.doc.version}，可用於審查（版本快照已寫入）` : `第 ${index + 1} 關核准`
        : `第 ${index + 1} 關退回修改（原因：${decisionNote.trim()}），請修改後重送`,
    );
  };

  const assignStep = async () => {
    if (!selected) return;
    const index = currentApprovalStepIndex(selected);
    if (index < 0) { setError("目前無待審關卡。"); return; }
    const result = assignApprovalStepAssignee(selected, index, assignId, assignName, { id: actorId, name: actorName });
    if (!result.ok || !result.doc) { setError(result.reason); return; }
    setAssignId("");
    setAssignName("");
    await persistReviewedDoc(result.doc, "指派審查人", `第 ${index + 1} 關（${selected.approvalSteps[index].role}）已指派 ${assignName.trim()}`);
  };

  const manualRemind = async () => {
    if (!selected) return;
    await persistReviewedDoc(
      selected,
      "手動發出定期審閱催繳",
      "已記錄手動催繳（第 4 期：只記軌跡，未實際發通知；逾期催繳可設定、手動發，不自動升級）",
    );
  };

  // 第 4 期：審閱案手動發催繳（只記軌跡＋記次，升級對象取設定；未實際發通知）。
  const remindCase = async (item: DocumentReviewCase) => {
    if (!canEdit) return;
    setSaving(true);
    setError("");
    try {
      const next = manualRemindReviewCase(item, { id: actorId, name: actorName }, settings?.review.overdueEscalateRole ?? "");
      await saveReviewCase(next, { id: actorId, name: actorName }, "手動發逾期催繳", `${item.code}｜${item.kind}｜已手動催繳 ${next.manualRemindCount} 次`);
      setReviewCases((current) => current.map((row) => (row.id === item.id ? next : row)));
      onAction("已記錄手動催繳（只記軌跡，未實際發通知）");
    } catch (cause) {
      setError(toErrorMessage(cause, "手動催繳記錄失敗，請確認權限與資料庫連線。"));
    } finally {
      setSaving(false);
    }
  };

  // 第 4 期：審閱案完成（完成不改文件本身；文件修訂／審閱另走審核流程）。
  const completeCase = async (item: DocumentReviewCase) => {
    if (!canEdit) return;
    setSaving(true);
    setError("");
    try {
      const next = completeReviewCase(item, { id: actorId, name: actorName });
      await saveReviewCase(next, { id: actorId, name: actorName }, "審閱案完成", `${item.code}｜${item.kind}`);
      setReviewCases((current) => current.map((row) => (row.id === item.id ? next : row)));
      onAction("審閱案已完成");
    } catch (cause) {
      setError(toErrorMessage(cause, "審閱案完成失敗，請確認權限與資料庫連線。"));
    } finally {
      setSaving(false);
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

  // 第 5 期：批次匯入（Excel／CSV；錯誤不阻擋、先匯入：重複編號的列跳過、其餘驗證錯誤
  // 改警告並以預設值／清空子類匯入，只有編號未填擋列；寫入單列失敗續跑其他列；
  // 多檔同批共用去重集合，後面的檔含前面已匯入的編號亦跳過）。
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

  const handleImportFiles = async (files: FileList | File[]) => {
    const list = Array.from(files);
    if (list.length === 0 || !canEdit) return;
    setImporting(true);
    setError("");
    try {
      const knownOwnerNames = await loadKnownOwnerNames();
      const results: { fileName: string; imported: number; errors: string[]; warnings: string[]; skipped: string[] }[] = [];
      // 多檔同批共用去重集合（寫入成功的編號即時加入，見 importGuidelineDocs）。
      // 查詢前匯入時資料尚未載入，先載入再取編號，否則去重集合為空、重複編號會重複匯入。
      const rows = dataLoaded ? docs : await reload();
      if (rows === null) return;
      const seen = new Set(rows.map((item) => item.code.trim()).filter(Boolean));
      for (const file of list) {
        const sheets = await readWorkbookFile(file);
        const rows = sheets.get("文件清單") ?? [...sheets.values()][0] ?? [];
        const result = await importGuidelineDocs(rows, seen, { id: actorId, name: actorName }, { knownOwnerNames, subCategories: effectiveSubCategories });
        results.push({ fileName: file.name, imported: result.imported, errors: result.errors, warnings: result.warnings, skipped: result.skipped });
      }
      setImportResults(results);
      await reload();
      setHasSearched(true);
      setPage(1);
      const total = results.reduce((sum, item) => sum + item.imported, 0);
      const skippedTotal = results.reduce((sum, item) => sum + item.skipped.length, 0);
      onAction(`批次匯入完成：共匯入 ${total} 份文件${skippedTotal > 0 ? `，跳過重複編號 ${skippedTotal} 列` : ""}（版次於匯入時登錄）`);
    } catch (cause) {
      setError(toErrorMessage(cause, "批次匯入失敗，請確認檔案格式（Excel／CSV，工作表「文件清單」）。"));
    } finally {
      setImporting(false);
      if (importFileRef.current) importFileRef.current.value = "";
    }
  };

  // 第 5 期：Word 批次匯入（.docx 一檔一份文件；錯誤不阻擋、先匯入：重複編號跳過、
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
      const results: { fileName: string; imported: number; errors: string[]; warnings: string[]; skipped: string[]; code?: string; version?: string }[] = [];
      // 查詢前匯入時資料尚未載入，先載入再取編號，否則去重集合為空、重複編號會重複匯入。
      const rows = dataLoaded ? docs : await reload();
      if (rows === null) return;
      const seen = new Set(rows.map((item) => item.code.trim()).filter(Boolean));
      for (const file of list) {
        if (!/\.docx$/i.test(file.name)) {
          const ext = file.name.includes(".") ? file.name.slice(file.name.lastIndexOf(".")) : "（無副檔名）";
          results.push({ fileName: file.name, imported: 0, errors: [`不支援的檔案格式「${ext}」：僅支援 .docx（Word 2007 以上）；.doc 舊檔、PDF 與圖片掃描檔無法匯入。`], warnings: [], skipped: [] });
          continue;
        }
        try {
          const text = await extractDocxText(file);
          const { row, error, warnings, skipped } = parseGuidelineDocFromWordText(text, file.name, seen, { knownOwnerNames, subCategories: effectiveSubCategories });
          if (skipped) {
            results.push({ fileName: file.name, imported: 0, errors: [], warnings, skipped: [skipped] });
            continue;
          }
          if (!row) {
            results.push({ fileName: file.name, imported: 0, errors: [error], warnings: [], skipped: [] });
            continue;
          }
          const doc = buildImportedGuidelineDoc(row, { id: actorId, name: actorName });
          try {
            await saveGuidelineDoc(doc, { id: actorId, name: actorName }, "批次匯入文件", `Word 匯入，版次 ${doc.version}（編號沿用院內既有編號）`);
            await saveGuidelineDocVersionSnapshot(doc, "批次匯入", { id: actorId, name: actorName });
          } catch (cause) {
            results.push({ fileName: file.name, imported: 0, errors: [`編號「${row.code}」寫入失敗（${describeWriteError(toErrorMessage(cause, "寫入失敗"))}），其餘檔案已繼續匯入。`], warnings, skipped: [] });
            continue;
          }
          seen.add(row.code);
          results.push({ fileName: file.name, imported: 1, errors: [], warnings, skipped: [], code: row.code, version: row.version });
        } catch (cause) {
          results.push({ fileName: file.name, imported: 0, errors: [toErrorMessage(cause, "Word 檔讀取失敗，請確認檔案未損毀且為 .docx 格式。")], warnings: [], skipped: [] });
        }
      }
      setImportResults(results);
      await reload();
      setHasSearched(true);
      setPage(1);
      const succeeded = results.filter((item) => item.imported > 0).length;
      const skippedCount = results.filter((item) => item.skipped.length > 0).length;
      onAction(`Word 批次匯入完成：成功 ${succeeded} 件、失敗 ${results.length - succeeded - skippedCount} 件、跳過重複編號 ${skippedCount} 件（版次於匯入時登錄）`);
    } catch (cause) {
      setError(toErrorMessage(cause, "Word 批次匯入失敗，請確認檔案格式（.docx，一檔一份文件）。"));
    } finally {
      setImporting(false);
      if (importWordFileRef.current) importWordFileRef.current.value = "";
    }
  };

  const signReceipt = async () => {
    if (!selected) return;
    const me = receiptUsers.find((item) => item.staffId === actorId);
    if (!me) { setError("人員名單內找不到你的職編，無法簽收。"); return; }
    const gate = canSignReceipt(selected, me, receipts, receiptMethod);
    if (!gate.ok) { setError(gate.reason); return; }
    setReceiptSigning(true);
    setError("");
    try {
      const row = buildReceipt(selected, me, receiptMethod);
      await saveReceipt(row, { id: actorId, name: actorName });
      setReceipts((current) => [...current, row]);
      setReceiptMethod("");
      onAction(`已簽收 ${selected.version}（${receiptMethod}）`);
    } catch (cause) {
      setError(toErrorMessage(cause, "簽收失敗，請確認權限與資料庫連線。"));
    } finally {
      setReceiptSigning(false);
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
      reviewSettings: settings?.review,
    });
    return appliedFormalOnly ? rows.filter((item) => isFormalDocument(item)) : rows;
  }, [visibleDocs, keyword, appliedCategory, appliedSubCategory, appliedStatus, appliedReviewGroup, appliedRawStatus, appliedOverdueOnly, todayISO, settings?.review, appliedFormalOnly]);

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
    () => countDocStats(statBaseRows, todayISO, settings?.review),
    [statBaseRows, todayISO, settings?.review],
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
    subCategory: (row) => row.subCategory,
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
      onAction(isNew ? "文件已建立" : "文件已儲存");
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
  // 模板設定對象：預設＋五類＋現有全部「類別／子類」（子類已加回基本資料，2026-12-05；
  // 新子類可在此選「類別／子類」設專屬模板，未設專屬模板者送審時退回類別模板；
  // 既有「類別／子類」模板仍在設定資料內、舊文件送審時自動沿用）。
  // 不新增關卡名稱，只開關／排序。
  const templateKeyOptions = useMemo(() => {
    const keys = ["預設", ...DOCUMENT_CATEGORIES];
    for (const category of DOCUMENT_CATEGORIES) {
      for (const sub of effectiveSubCategories[category]) keys.push(`${category}／${sub}`);
    }
    return keys;
  }, [effectiveSubCategories]);
  // 內頁審核區共用：目前待審關卡、是否可由登入者決定、專業段是否完成。
  const currentStepIndex = selected ? currentApprovalStepIndex(selected) : -1;
  const currentStep = selected && currentStepIndex >= 0 ? selected.approvalSteps[currentStepIndex] : null;
  // 組織架構（2026-12-05，Q9 B）：有綁定負責組／小組時，六關只認該案負責小組名單；
  // 無綁定（舊檔）時 scope 為 undefined，維持現況（認角色名）。
  const approvalScope = selected
    ? buildApprovalScope(
        { reviewGroupId: selected.reviewGroupId, reviewWorkGroupId: selected.reviewWorkGroupId },
        approvalScopeUsers,
      )
    : undefined;
  const currentGate = selected && currentStep ? canDecideStep(selected, currentStepIndex, actor, approvalScope) : null;
  const professionalDone = selected ? professionalReviewComplete(selected) : false;

  // 組織架構（2026-12-05，Q9 B）：選取的文件有綁定負責組／小組時，
  // 載入人員 memberships 供六關組別限定；無綁定時不載入（維持現況）。
  useEffect(() => {
    if (!selected || (!selected.reviewGroupId && !selected.reviewWorkGroupId)) {
      setApprovalScopeUsers([]);
      return;
    }
    let alive = true;
    loadRefCollection("users")
      .then((snap) => {
        if (!alive) return;
        setApprovalScopeUsers(
          snap.docs.map((item) => {
            const data = item.data() as Record<string, unknown>;
            return {
              staffId: item.id,
              name: typeof data.name === "string" ? data.name : item.id,
              unitCode: typeof data.unitCode === "string" ? data.unitCode : "",
              title: typeof data.title === "string" ? data.title : "",
              memberships: parseMemberships(data.memberships, {
                roles: Array.isArray(data.roles) ? data.roles.map(String) : [],
                groupIds: Array.isArray(data.groupIds) ? data.groupIds.map(String) : [],
              }),
            };
          }),
        );
      })
      .catch(() => {
        if (alive) setApprovalScopeUsers([]);
      });
    return () => {
      alive = false;
    };
  }, [selected?.id, selected?.reviewGroupId, selected?.reviewWorkGroupId]);

  // 第 6 期：閱讀簽收（正式文件內頁才載入適用人員與簽收紀錄；人×版本）。
  useEffect(() => {
    if (!selected || selected.status !== "正式") { setReceiptUsers([]); setReceipts([]); return; }
    let alive = true;
    loadRefCollection("users")
      .then((snap) => {
        if (!alive) return;
        setReceiptUsers(snap.docs.map((item) => {
          const data = item.data() as Record<string, unknown>;
          return {
            staffId: item.id,
            name: typeof data.name === "string" ? data.name : item.id,
            unitCode: typeof data.unitCode === "string" ? data.unitCode : "",
          };
        }));
      })
      .catch(() => { if (alive) setReceiptUsers([]); });
    loadReceiptsForDoc(selected.id, selected.version)
      .then((rows) => { if (alive) setReceipts(rows); })
      .catch(() => { if (alive) setReceipts([]); });
    return () => { alive = false; };
  }, [selected?.id, selected?.status, selected?.version]);

  // 第 4 期：到期清單（正式文件，每年審閱／3 年修訂即將到期或逾期者）。
  const dueRows = useMemo(
    () => (settings ? dueReviewDocs(docs, todayISO, settings.review) : []),
    [docs, settings, todayISO],
  );
  const openReviewCases = useMemo(
    () => reviewCases.filter((item) => item.status !== "已完成"),
    [reviewCases],
  );
  // 第 6 期：簽收進度（人×版本；未簽收只列管，不擋事）。
  const receiptAudienceList = selected ? receiptAudience(selected, receiptUsers) : [];
  const receiptStats = receiptProgress(receiptAudienceList, receipts);
  const myReceipt = receipts.find((item) => item.staffId === actorId);

  return (
    <div className="documents-page">
      <PageHeading
        page="documents"
        action={canEdit ? <button className="button button-primary" onClick={openCreate}><Plus size={16} />新增文件</button> : undefined}
      />
      <p className="settings-note">
        第 2 期審核流程：動態簽核模板（示意圖七階：提出申請→審查員審核→督導審查→組長複審→執行幹事檢核→召集人核准→副主任核准生效）、專業全過才進行政、退回必填原因且不限次數重送、送審者不可自審；審核完成才列正式文件、才能用於審查。第 4 期定期修審：每年審閱由系統自動派案、到期與逾期列在下方清單、手動發催繳只記軌跡；提醒管道為系統內清單，不發 LINE、不做即時通知。第 6 期閱讀簽收：正式文件內頁簽收，完成度以「人×版本」追蹤，未簽收只列管、不擋事。
        {!canEdit && " 此帳號僅可查看（建立與編輯限系統管理員／品管組執行幹事）。"}
      </p>
      {error && <div className="capa-error" role="alert"><AlertTriangle size={17} />{error}<button aria-label="關閉錯誤" onClick={() => setError("")}><X size={16} /></button></div>}

      {!inDetail && (
        <>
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
          <FilterPanel
            actions={
              (keywordDraft || keyword || categoryFilter || subCategoryFilter || statusFilter || reviewGroupFilter || formalOnly || appliedSubCategory || appliedStatus || appliedReviewGroup || appliedOverdueOnly || appliedRawStatus) && (
                <button type="button" className="button button-outline" onClick={() => { setKeyword(""); setKeywordDraft(""); setCategoryFilter(""); setSubCategoryFilter(""); setStatusFilter(""); setReviewGroupFilter(""); setFormalOnly(false); setAppliedCategory(""); setAppliedSubCategory(""); setAppliedStatus(""); setAppliedReviewGroup(""); setAppliedFormalOnly(false); setAppliedOverdueOnly(false); setAppliedRawStatus(""); setPage(1); }}>清除篩選</button>
              )
            }
          >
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
              {DOCUMENT_CATEGORIES.map((item) => <option key={item} value={item}>{item}</option>)}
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
            <FilterSearchField label="關鍵字" placeholder="搜尋編號、主題、擬定單位、負責人" value={keywordDraft} onChange={setKeywordDraft} onSearch={() => void runSearch()} />
            <label className="form-field">
              <input type="checkbox" checked={formalOnly} onChange={(event) => setFormalOnly(event.target.checked)} /> 只看正式文件（可用於審查）
            </label>
          </FilterPanel>
          {isAdmin && (
            <section className="panel">
              <button type="button" className="button button-ghost button-sm" onClick={() => { setSettingsOpen((open) => !open); if (!settingsOpen) openTemplateFor(templateKey); }}>
                {settingsOpen ? "收合簽核模板與定期審閱設定" : "展開簽核模板與定期審閱設定（管理員）"}
              </button>
              {settingsOpen && (
                <>
                  <p className="settings-note">
                    T1 B 動態模板：依文件種類開關關卡、調整順序；關卡名稱固定為預設六關，不新增。
                    未設定的種類沿用預設模板；「類別／子類」可另設專屬模板（選模板對象下拉的「類別／子類」），未設專屬模板者送審時退回類別模板。子類設定：每類別的子類以頓號分隔，留空＝該類別無子類；刪除子類不影響已匯入的文件，只影響新增／編輯／匯入時的可選值。T4 定期修審設定：提醒天數／次數、逾期催繳升級對象皆可設定；年度審閱間隔（預設 12 個月）與修訂間隔（預設 36 個月）亦可設定，預設到期前 30 天提醒 1 次。每年審閱由系統自動派案、逾期催繳手動發（不自動升級）。每年審閱到期日＝審閱日期（無則制定日期）＋年度審閱間隔月數（v1.89.27，不再讀下次審閱日）；修訂到期日＝修訂日期（無則制定日期）＋修訂間隔月數。模板、子類與定期審閱設定以同一顆「儲存模板與設定」按鈕儲存。
                  </p>
                  <h3>子類設定（各文件類別的子類，以頓號分隔；留空＝無子類）</h3>
                  <div className="capa-form-grid two">
                    {DOCUMENT_CATEGORIES.map((category) => (
                      <label className="form-field" key={category}>{category}子類
                        <input
                          className="text-input"
                          value={subCategoryText[category] ?? ""}
                          onChange={(event) => setSubCategoryText((current) => ({ ...current, [category]: event.target.value }))}
                          placeholder={category === "護理技術" || category === "作業指導書" ? "無子類（留空）" : "例如 專科、技術、管路"}
                        />
                      </label>
                    ))}
                  </div>
                  <p className="settings-note">
                    子類異動後，新增／編輯表單的子類下拉、批次匯入的子類驗證與模板對象下拉同步更新；
                    舊文件子類值若不在新清單內，編輯時仍顯示為「（舊值，不在現行清單）」保留、不靜默清空。
                  </p>
                  <div className="capa-form-grid two">
                    <label className="form-field">模板對象
                      <select className="text-input" value={templateKey} onChange={(event) => openTemplateFor(event.target.value)}>
                        {templateKeyOptions.map((key) => <option key={key} value={key}>{key === "預設" ? "預設（全部種類未設定時沿用）" : key}</option>)}
                      </select>
                    </label>
                    <label className="form-field">提醒天數（到期前幾天，以頓號分隔；可設定，預設 30）
                      <input className="text-input" value={remindDaysText} onChange={(event) => setRemindDaysText(event.target.value)} placeholder="例如 60、30、7" />
                    </label>
                    <label className="form-field">提醒次數（可設定，預設 1）
                      <input type="number" min={1} className="text-input" value={remindTimes} onChange={(event) => setRemindTimes(Number(event.target.value))} />
                    </label>
                    <label className="form-field">年度審閱間隔（月，可設定，預設 12）
                      <input type="number" min={1} className="text-input" value={annualReviewMonths} onChange={(event) => setAnnualReviewMonths(Number(event.target.value))} />
                    </label>
                    <label className="form-field">修訂間隔（月，可設定，預設 36）
                      <input type="number" min={1} className="text-input" value={revisionIntervalMonths} onChange={(event) => setRevisionIntervalMonths(Number(event.target.value))} />
                    </label>
                    <label className="form-field">逾期催繳升級對象（角色名，未填＝未設定；手動發時顯示）
                      <input className="text-input" value={escalateRole} onChange={(event) => setEscalateRole(event.target.value)} placeholder="例如 組長／督導" />
                    </label>
                  </div>
                  <label className="form-field">
                    <input type="checkbox" checked={manualRemindEnabled} onChange={(event) => setManualRemindEnabled(event.target.checked)} /> 開放手動發催繳（正式文件內頁按鈕；本期只記軌跡，未實際發通知）
                  </label>
                  <h3>關卡（{templateKey}，共 {templateSteps.length} 關；順序即審核順序）</h3>
                  {templateSteps.map((step, index) => (
                    <div key={`${step.phase}-${step.role}-${index}`} className="capa-approval-row">
                      <span className={`approval-dot${step.enabled ? " approved" : ""}`}>{index + 1}</span>
                      <div><b>第 {index + 1} 關 · {step.phase} · {step.role}</b><small>{step.enabled ? "開啟" : "關閉（送審時不列入）"}</small></div>
                      <div className="approval-actions">
                        <label className="form-field"><input type="checkbox" checked={step.enabled} onChange={(event) => setTemplateSteps((current) => current.map((row, idx) => idx === index ? { ...row, enabled: event.target.checked } : row))} /> 開啟</label>
                        <button type="button" className="button button-outline button-sm" disabled={index === 0} onClick={() => moveTemplateStep(index, -1)}>上移</button>
                        <button type="button" className="button button-outline button-sm" disabled={index === templateSteps.length - 1} onClick={() => moveTemplateStep(index, 1)}>下移</button>
                      </div>
                    </div>
                  ))}
                  <div className="capa-action-bar">
                    <button type="button" className="button button-outline" onClick={() => setTemplateSteps(cloneTemplateSteps(DEFAULT_APPROVAL_TEMPLATE_STEPS))}>恢復預設六關</button>
                    <button type="button" className="button button-primary" onClick={() => void saveSettings()} disabled={settingsSaving || !settings}>{settingsSaving ? "儲存中…" : "儲存模板與設定"}</button>
                  </div>
                </>
              )}
            </section>
          )}
          {/* 第 4 期：定期修審（每年審閱／3 年修訂） */}
          <section className="panel">
            <button type="button" className="button button-ghost button-sm" onClick={() => setReviewOpen((open) => !open)}>
              {reviewOpen ? "收合定期修審（每年審閱／3 年修訂）" : `展開定期修審（每年審閱／3 年修訂）：到期 ${dueRows.length} 份、進行中審閱案 ${openReviewCases.length} 件`}
            </button>
            {reviewOpen && (
              <>
                <p className="settings-note">
                  每年審閱由系統自動派案（頁面載入時執行一次，到期正式文件無進行中審閱案即建案，不重複派案）；修訂到期日＝修訂日期（無則制定日期）＋修訂間隔月數（設定，預設 36 個月）。
                  提醒為系統內清單（到期前依設定天數列出），不發 LINE、不做即時通知；逾期催繳手動發、只記軌跡，不自動升級。Email 彙整提醒由每日定時排程寄送（見 doc-review-digest workflow，寄信憑證待補，現行先以 dry-run 列清單）。
                </p>
                {dueRows.length === 0 ? (
                  <p className="muted-text">目前無即將到期或逾期的正式文件。</p>
                ) : (
                  <table className="data-table">
                    <thead><tr><th>編號</th><th>主題</th><th>版次</th><th>每年審閱</th><th>3 年修訂</th><th>負責人</th><th>提出</th></tr></thead>
                    <tbody>
                      {dueRows.map((row) => {
                        const dates = reviewDueDates(row.doc, settings?.review);
                        const openCase = openReviewCaseForTarget(row.doc.id, approvalCases);
                        return (
                          <tr key={row.doc.id} tabIndex={0} onClick={() => setSelectedId(row.doc.id)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setSelectedId(row.doc.id); } }}>
                            <td><b>{row.doc.code || "—"}</b></td>
                            <td>{row.doc.name || "—"}</td>
                            <td>{row.doc.version}</td>
                            <td>{row.annual}{dates.annualDue ? `（${dates.annualDue}${row.annualDays !== null ? `，${row.annualDays < 0 ? `逾期 ${-row.annualDays} 天` : `剩 ${row.annualDays} 天`}` : ""}）` : "（未排定）"}</td>
                            <td>{row.revision}{dates.revisionDue ? `（${dates.revisionDue}${row.revisionDays !== null ? `，${row.revisionDays < 0 ? `逾期 ${-row.revisionDays} 天` : `剩 ${row.revisionDays} 天`}` : ""}）` : "（未排定）"}</td>
                            <td>{row.doc.ownerName ? maskName(row.doc.ownerName) : "未指派"}</td>
                            <td onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
                              {openCase ? (
                                <small className="muted-text">已有{openCase.kind}審查表案（{openCase.status}）</small>
                              ) : canEdit ? (
                                <span className="approval-actions">
                                  <button type="button" className="button button-outline button-sm" onClick={() => openReviewForm(row.doc, "審閱")}>提出審閱</button>
                                  <button type="button" className="button button-outline button-sm" onClick={() => openReviewForm(row.doc, "修訂")}>提出修訂</button>
                                </span>
                              ) : "—"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
                <h3>進行中審閱案（{openReviewCases.length} 件）</h3>
                {openReviewCases.length === 0 ? (
                  <p className="muted-text">目前無進行中的審閱案。</p>
                ) : (
                  <table className="data-table">
                    <thead><tr><th>編號</th><th>種類</th><th>到期日</th><th>狀態</th><th>派給</th><th>手動催繳</th><th></th></tr></thead>
                    <tbody>
                      {openReviewCases.map((item) => (
                        <tr key={item.id}>
                          <td><b>{item.code || "—"}</b><small className="capa-cell-sub">{item.name}</small></td>
                          <td>{item.kind}</td>
                          <td>{item.dueDate || "—"}</td>
                          <td><span className={`capa-pill ${item.status === "逾期" ? "red" : "blue"}`}>{item.status}</span></td>
                          <td>{item.assignedName ? maskName(item.assignedName) : "未指派"}</td>
                          <td>{item.manualRemindCount > 0 ? `已手動催繳 ${item.manualRemindCount} 次${item.escalatedTo ? `（升級至 ${item.escalatedTo}）` : ""}` : "尚未催繳"}</td>
                          <td>
                            {canEdit && (
                              <span className="approval-actions">
                                <button type="button" className="button button-outline button-sm" onClick={() => void remindCase(item)} disabled={saving}>手動發催繳</button>
                                <button type="button" className="button button-secondary button-sm" onClick={() => void completeCase(item)} disabled={saving}>完成</button>
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </>
            )}
          </section>

          {/* 第 5 期：批次匯入（編號沿用院內既有編號；紙本／Word 匯入時登錄資料及版本） */}
          {canEdit && (
            <section className="panel">
              <button type="button" className="button button-ghost button-sm" onClick={() => setImportOpen((open) => !open)}>
                {importOpen ? "收合批次匯入（紙本／Word）" : "展開批次匯入（紙本／Word）"}
              </button>
              {importOpen && (
                <>
                  <p className="settings-note">
                    編號沿用院內既有編號（匯入帶入原編號，系統不自動產生；編號唯一、永不重用，重複編號的列跳過、不覆寫舊檔，不擋其他列）。
                    匯入檔為 Excel／CSV，工作表「文件清單」，一列一份文件，欄位依序為類別、子類、編號、名稱、負責單位、負責人、制定日期、修訂日期、審閱日期、狀態（狀態：草稿／送審中／正式／廢止，未填預設正式）；或 Word 檔（.docx），一檔一份文件（內文標記「編號：／名稱：／類別：／子類：／狀態：／版次：」等，編號找不到則該檔不匯入；不支援 .doc 舊檔、PDF 與圖片掃描檔）。
                    匯入成第 1 版，版次於匯入時登錄（未填預設 v1.0），版本快照全文一併寫入。
                    衛教影音／電子書檔案本體維持現狀存放，匯入只登錄附件名稱／連結。
                    測試期間寬鬆驗證：只有編號未填擋列；編號已存在的列跳過；類別、子類、版次、狀態填錯只提醒、仍匯入（子類填錯／對不上時清空子類匯入，無子類類別填了子類亦清空匯入；版次格式錯預設 v1.0、狀態不在四項預設正式、類別不在五類預設照護標準）；欄位缺值、負責人查無此人只提醒、不擋匯入，請事後補齊；正式上線前改回嚴格驗證。寫入時單列失敗亦只記該列、其餘列繼續匯入。
                  </p>
                  <div className="capa-action-bar">
                    <button type="button" className="button button-outline" onClick={() => void downloadImportTemplate()}>下載匯入範本</button>
                    <button type="button" className="button button-primary" onClick={() => importFileRef.current?.click()} disabled={importing}>{importing ? "匯入中…" : "選擇匯入檔（.xlsx／.csv）"}</button>
                    <input ref={importFileRef} type="file" accept=".xlsx,.xls,.csv" multiple hidden onChange={(event) => void handleImportFiles(event.target.files ?? [])} />
                    <button type="button" className="button button-primary" onClick={() => importWordFileRef.current?.click()} disabled={importing}>{importing ? "匯入中…" : "選擇 Word 檔（.docx，可多選）"}</button>
                    <input ref={importWordFileRef} type="file" accept=".docx" multiple hidden onChange={(event) => void handleImportWordFiles(event.target.files ?? [])} />
                  </div>
                  {importResults.map((result, index) => (
                    <div key={`${result.fileName}-${index}`}>
                      <p><b>{result.fileName}：</b>{result.code ? `匯入成功：編號 ${result.code}（${result.version}）。` : `匯入 ${result.imported} 份${result.skipped.length > 0 ? `，跳過重複編號 ${result.skipped.length} 列` : ""}${result.errors.length > 0 ? `，${result.errors.length} 列未匯入` : "，無錯誤"}${result.warnings.length > 0 ? `，${result.warnings.length} 則提醒` : ""}。`}</p>
                      {result.skipped.map((line, lineIndex) => <p key={`skip-${lineIndex}`}><small>跳過：{line}</small></p>)}
                      {result.errors.map((line, lineIndex) => <p key={lineIndex}><small>• {line}</small></p>)}
                      {result.warnings.map((line, lineIndex) => <p key={`warn-${lineIndex}`}><small>提醒：{line}</small></p>)}
                    </div>
                  ))}
                </>
              )}
            </section>
          )}

          <ListPanel title="文件清單" count={hasSearched ? sortedRows.length : undefined} actions={<button className="icon-button" onClick={() => void reload()} title="重新載入" aria-label="重新載入"><RefreshCw size={16} /></button>}>
            {!hasSearched ? <p className="muted-text" role="status">尚未查詢：請設定上方篩選條件後按「搜尋」，即可載入並查看文件清單（每頁 50 筆）。</p>
              : loading ? <p className="muted-text" role="status">正在載入文件資料…</p>
              : visibleDocs.length === 0 ? <EmptyState title="目前尚無文件" description="點右上「新增文件」建立第一份文件；五類文件（照護標準、護理技術、作業指導書、護理指標、衛教教材）的新增／修訂／廢止，審核流程見第 2 期。" />
              : sortedRows.length === 0 ? <p className="muted-text">沒有符合篩選條件的文件。</p> : (
              <>
              <table className="data-table doc-list-table">
                <colgroup>
                  <col style={{ width: 150 }} />
                  <col />
                  <col style={{ width: 88 }} />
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
                  <SortTh label="編號" k="code" className="doc-col-code" />
                  <SortTh label="名稱" k="name" className="doc-col-name" />
                  <SortTh label="子類" k="subCategory" />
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
                      <td className="doc-col-code"><b>{item.code || "—"}</b></td>
                      <td className="doc-col-name" title={item.name || ""}><span className="doc-cell-ellipsis">{item.name || "—"}</span></td>
                      <td title={item.subCategory || ""}><span className="doc-cell-ellipsis">{item.subCategory || "—"}</span></td>
                      <td title={item.ownerUnit || ""}><span className="doc-cell-ellipsis">{item.ownerUnit || "—"}</span></td>
                      <td>{item.ownerName ? maskName(item.ownerName) : "尚未指派"}</td>
                      <td>{item.announceDate || "—"}</td>
                      <td>{item.lastRevisionDate || "—"}</td>
                      <td>{item.lastReviewDate || "—"}</td>
                      <td>{(() => { const text = reviewScheduleText(item.lastRevisionDate); const cls = reviewScheduleClass(item.lastRevisionDate); return text ? <span className={cls}>{text}</span> : "—"; })()}</td>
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
                                label: "編輯",
                                disabled: item.status === "正式" || (item.status === "送審中" && openReviewCaseForTarget(item.id, approvalCases)?.kind !== "修訂"),
                                title: item.status === "正式" ? "正式文件請先按「發起修訂」。" : item.status === "送審中" ? "送審中不可編輯；修訂審查表案進行中時可改內容，退回修改後回到草稿再編輯。" : "",
                                onSelect: () => openEditFor(item),
                              },
                              {
                                label: "審閱",
                                disabled: item.status !== "正式" && item.status !== "送審中",
                                title: item.status === "送審中" ? "已有進行中的審查表案，點了先提示、導向待我審核。" : item.status !== "正式" ? "只有正式文件可以提出審閱。" : "",
                                onSelect: () => openReviewForm(item, "審閱"),
                              },
                              {
                                label: "修訂",
                                disabled: item.status !== "正式" && item.status !== "送審中",
                                title: item.status === "送審中" ? "已有進行中的審查表案，點了先提示、導向待我審核。" : item.status !== "正式" ? "只有正式文件可以發起修訂。" : "",
                                onSelect: () => openReviewForm(item, "修訂"),
                              },
                              {
                                label: "廢止",
                                danger: true,
                                disabled: item.status === "廢止",
                                title: item.status === "送審中" ? "已有進行中的審查表案，點了先提示、導向待我審核。" : item.status === "廢止" ? "此文件已廢止。" : "",
                                onSelect: () => openReviewForm(item, "廢止"),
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
                  <span className="page-info">共 {sortedRows.length} 筆，第 {safePage}／{totalPages} 頁（每頁 {PAGE_SIZE} 筆）</span>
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
            <span><b>關聯指標</b>{selected.relatedIndicatorIds.length > 0 ? `${selected.relatedIndicatorIds.length} 支` : "無（接指標模組後系統自動產生）"}</span>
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

          <section className="panel">
            <h3>審核流程（{selected.templateKey ? `套用「${selected.templateKey}」模板` : "尚未送審"}）</h3>
            <p className="settings-note">
              審查順序：{DOCUMENT_REVIEW_ORDER.join(" → ")}。
              {selected.approvalSteps.length > 0
                ? (() => { const p = approvalChecklistProgress(selected); return `審查 checklist：${p.approved}／${p.total} 關已核准，制定日期${p.announced ? `已填（${selected.announceDate}）` : "未填"}（共 ${p.done}／${p.totalWithAnnounce} 項）。`; })()
                : "尚未送審，尚無 checklist 進度。"}
              文件管理員立案與 KM 公告尚無獨立關卡（待定案：立案是否為一關、公告是否為核准後獨立待辦），現行進度以簽核關卡＋制定日期計。
            </p>
            {selected.status === "草稿" && (
              <>
                <p className="settings-note">
                  送審前置檢查：模板「{templateKeyFor(selected.category, selected.subCategory)}」共 {resolveApprovalTemplateSteps(settings?.templates ?? {}, selected.category, selected.subCategory).filter((step) => step.enabled).length} 關（專業審查→行政審查）。
                  送審者：{selected.ownerName ? maskName(selected.ownerName) : actorName}。
                </p>
                {canEdit && <div className="capa-action-bar"><button className="button button-primary" onClick={() => void submitDoc()} disabled={saving}>送審</button></div>}
              </>
            )}
            {selected.status === "送審中" && (
              <>
                {(() => {
                  const openCase = openReviewCaseForTarget(selected.id, approvalCases);
                  return openCase ? (
                    <p className="settings-note">
                      本文件有進行中的審查表案（{openCase.kind}，{openCase.status}，提出人{openCase.submittedByName ? maskName(openCase.submittedByName) : "—"}），七階在審查表案上跑，請到「待我審核」追蹤。
                    </p>
                  ) : null;
                })()}
                <p className="settings-note">
                  送審者：{selected.submittedByName ? maskName(selected.submittedByName) : "—"}；
                  專業審查{professionalDone ? "已全部完成，可進行政審查" : "尚未全部完成，行政審查不開放"}。
                </p>
                <div className="capa-approval-list">
                  {selected.approvalSteps.map((step, index) => (
                    <div className="capa-approval-row" key={`${step.phase}-${step.role}-${index}`}>
                      <span className={`approval-dot ${step.decision === "核准" ? "approved" : step.decision === "退回" ? "rejected" : ""}`}>{step.decision === "核准" ? "✓" : index + 1}</span>
                      <div>
                        <b>第 {index + 1} 關 · {step.phase} · {step.role}{step.assigneeName ? `（${maskName(step.assigneeName)}）` : ""}</b>
                        <small>{step.decision}{step.decidedBy ? ` · ${maskName(step.decidedBy)}` : ""}{step.decidedAt ? ` · ${step.decidedAt.slice(0, 10)}` : ""}{step.note ? ` · ${step.note}` : ""}</small>
                      </div>
                      {index === currentStepIndex && canAssign && (step.role === "專家" || step.role === "審查員") && !step.assigneeId && (
                        <div className="approval-actions">
                          <input className="text-input" value={assignId} onChange={(event) => setAssignId(event.target.value)} placeholder="指派對象職編" aria-label="指派對象職編" />
                          <input className="text-input" value={assignName} onChange={(event) => setAssignName(event.target.value)} placeholder="指派對象姓名" aria-label="指派對象姓名" />
                          <button className="button button-secondary" onClick={() => void assignStep()} disabled={saving}>指定{step.role === "審查員" ? "審查員（組長分配）" : "專家"}</button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                {currentStep && (
                  <>
                    {currentGate?.ok ? (
                      <>
                        <label className="form-field">核准意見／退回原因（退回時必填）
                          <textarea className="text-input" value={decisionNote} onChange={(event) => setDecisionNote(event.target.value)} placeholder="退回時請填寫具體原因；核准可留空" />
                        </label>
                        <div className="capa-action-bar">
                          <button className="button button-secondary" onClick={() => void decideStep("退回")} disabled={saving}>退回修改</button>
                          <button className="button button-primary" onClick={() => void decideStep("核准")} disabled={saving}>核准{currentStepIndex === selected.approvalSteps.length - 1 ? "（最後一關：列為正式文件）" : "，進下一關"}</button>
                        </div>
                      </>
                    ) : (
                      <p className="capa-warning-inline">目前第 {currentStepIndex + 1} 關（{currentStep.phase} · {currentStep.role}）待審：{currentGate?.reason ?? ""}</p>
                    )}
                  </>
                )}
              </>
            )}
            {selected.status === "正式" && settings?.review.manualRemindEnabled && canEdit && (
              <div className="capa-action-bar">
                <button className="button button-outline" onClick={() => void manualRemind()} disabled={saving}>手動發定期審閱催繳（只記軌跡，未實際發通知）</button>
              </div>
            )}
          </section>

          {/* 第 6 期：閱讀簽收（人×版本；未簽收只列管，不擋事） */}
          {selected.status === "正式" && (
            <section className="panel">
              <h3>閱讀簽收（{selected.version}）</h3>
              <p className="settings-note">
                生效後適用人員簽收，完成度以「人×版本」追蹤（改版後舊版簽收不算新版已簽收）。
                簽收逾期只列管、不擋審查、不擋使用（T5 未定）。
              </p>
              <p><b>簽收進度：</b>{receiptStats.signed}／{receiptStats.total} 人已簽收{receiptStats.total === 0 ? "（尚無應簽人員）" : ""}。</p>
              {myReceipt ? (
                <p>你已簽收此版（{myReceipt.method}，{myReceipt.signedAt.slice(0, 10)}），不可重複簽收。</p>
              ) : (
                <>
                  <div className="capa-form-grid two">
                    <label className="form-field">簽收方式
                      <select className="text-input" value={receiptMethod} onChange={(event) => setReceiptMethod(event.target.value as DocumentReceipt["method"])}>
                        <option value="">（請選擇）</option>
                        <option value="系統簽核">系統簽核（護理職類）</option>
                        <option value="手機／平板簽名">手機／平板簽名</option>
                        <option value="輸入記名">輸入記名</option>
                      </select>
                    </label>
                  </div>
                  <div className="capa-action-bar">
                    <button className="button button-primary" onClick={() => void signReceipt()} disabled={receiptSigning || !receiptMethod}>簽收此版</button>
                  </div>
                </>
              )}
              {receiptStats.pending.length > 0 && (
                <>
                  <h3>未簽收清單（列管，不擋事；{receiptStats.pending.length} 人）</h3>
                  <p><small>{receiptStats.pending.slice(0, 20).map((item) => maskName(item.name)).join("、")}{receiptStats.pending.length > 20 ? ` 等 ${receiptStats.pending.length} 人` : ""}</small></p>
                </>
              )}
              {receipts.length > 0 && (
                <p><small>已簽收：{receipts.map((item) => `${maskName(item.staffName)}（${item.method}）`).join("、")}</small></p>
              )}
            </section>
          )}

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

      {/* 送審中重提提示（示意圖）：已有進行中審查表案，先彈提示、導向待我審核。 */}
      {pendingCasePrompt && (
        <Modal
          title={`已有進行中的審查表案（${pendingCasePrompt.doc.code || "未填編號"}）`}
          note="此文件已有進行中的審查表案，請先到「待我審核」追蹤，結案後再提出。"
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
              onClick={() => { setPendingCasePrompt(null); onGoToReview?.(); }}
            >
              前往待我審核
            </button>
          </div>
        </Modal>
      )}

      {/* v1.89.27：審查表（提出審閱／修訂／廢止；申請項目與負責組／小組自動帶入）。 */}
      {reviewFormTarget && (
        <Modal
          title={`提出${reviewFormTarget.kind}審查表（${reviewFormTarget.doc.code || "未填編號"}）`}
          note="送出後建立審查表案（待指派）、文件改送審中，組長收案指派審查員後才進七階，核准才生效；廢止核准後狀態才改廢止。"
          onClose={() => setReviewFormTarget(null)}
        >
          <p className="settings-note">
            {reviewFormTarget.doc.name || "—"} · {reviewFormTarget.doc.category}{reviewFormTarget.doc.subCategory ? `／${reviewFormTarget.doc.subCategory}` : ""} · 版次 {reviewFormTarget.doc.version} ·
            負責審核品管組 {reviewGroups.find((g) => g.id === reviewFormTarget.doc.reviewGroupId)?.name || "—"} ·
            工作小組 {reviewGroups.find((g) => g.id === reviewFormTarget.doc.reviewWorkGroupId)?.name || "—"}
          </p>
          <label className="form-field">
            {reviewFormTarget.kind === "修訂" ? "修訂內容與理由（必填）" : reviewFormTarget.kind === "廢止" ? "廢止理由（必填）" : "審閱說明"}
            <textarea className="text-input" value={reviewFormMain} onChange={(event) => setReviewFormMain(event.target.value)} placeholder={reviewFormTarget.kind === "修訂" ? "填寫修訂內容與理由" : reviewFormTarget.kind === "廢止" ? "填寫廢止理由" : "填寫審閱說明（可空）"} />
          </label>
          <label className="form-field">影響範圍
            <input className="text-input" value={reviewFormImpact} onChange={(event) => setReviewFormImpact(event.target.value)} placeholder="例如 影響單位／適用人員" />
          </label>
          {reviewFormTarget.kind === "廢止" && (
            <label className="form-field">替代文件（可空）
              <input className="text-input" value={reviewFormAlternative} onChange={(event) => setReviewFormAlternative(event.target.value)} placeholder="廢止後替代的文件編號／名稱" />
            </label>
          )}
          <div className="capa-action-bar">
            <button type="button" className="button button-secondary" onClick={() => setReviewFormTarget(null)}>取消</button>
            <button type="button" className="button button-primary" onClick={() => void submitReviewForm()} disabled={reviewFormSaving || (reviewFormTarget.kind !== "審閱" && !reviewFormMain.trim())}>{reviewFormSaving ? "送出中…" : `送出${reviewFormTarget.kind}審查表`}</button>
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
              <select className="text-input" value={draft.category} onChange={(event) => { const category = event.target.value as DocumentCategory; if (draft.reviewGroupId) { updateDraft({ category, subCategory: "" }); return; } const auto = autoReviewGroupForDoc(category, draft.ownerUnit, reviewGroups, reviewUnits); updateDraft({ category, subCategory: "", reviewGroupId: auto.reviewGroupId, reviewWorkGroupId: "" }); }}>
                {DOCUMENT_CATEGORIES.map((item) => <option key={item} value={item}>{item}</option>)}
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
