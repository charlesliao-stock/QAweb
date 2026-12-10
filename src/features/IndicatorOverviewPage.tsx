/**
 * 指標管理頁（原指標總覽，v1.88.31；v1.89.27 第三批重整）：
 * 一列一支指標的整合入口。清單 11 欄（編號、名稱、負責單位、負責人、
 * 制定日期、修訂日期、審閱日期、修審排程、狀態、備註、操作），狀態以審核流程
 * 三種呈現（--／送審中／送審完成，待公告，見 indicatorReviewStatusText）。
 * 上方四張統計卡（指標／新增／送審中／逾期未完成），點卡篩選＋自動搜尋。
 * 篩選器五項（年份、年別、品管組、狀態、關鍵字＋搜尋按鈕），草稿化、
 * 按搜尋才套用（類別篩選不做：指標皆屬護理指標類別，無意義；子類篩選不做：
 * 2026-12-07 定案 Q2 B，清單與篩選器皆拿掉子類）。篩選列右上角
 * 無搜尋按鈕（v1.89.29：與文件管理同版式去除，唯一搜尋按鈕在關鍵字旁）。
 * 名稱下方小字：閾值＋每年 4 區間。清單分頁每頁 50 筆（與文件管理頁同）。
 * 操作選單五項（編輯／提出制定／提出審閱／發起修訂／發起廢止；審閱／修訂／廢止／制定開審查表，走
 * reviewCases 流程，targetKind=指標；制定限草稿、專家 1 位，v1.89.61 Q4 A）；現況五項功能入口收進選單下方的
 * 「更多功能」分組，「管理」深連現有編輯頁。備註同文件機制（多筆歷史，
 * 清單只顯示最後一筆，點鉛筆開 Modal 新增＋看歷史）。
 * 年份僅為排程／審查／結果的年度上下文，不隱藏指標列（見 lib/indicatorOverview）。
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Pencil, Plus, Settings } from "lucide-react";
import {
  EmptyState,
  FilterPanel,
  FilterSearchField,
  FormSelect,
  LoadingState,
  Modal,
  PageHeading,
  RowActionMenu,
} from "../components/ui";
import { loadRefCollection } from "../lib/refLoad";
import { getFirebaseDb } from "../lib/firebase";
import { collection, doc, getDocs, limit, query, updateDoc, where } from "../lib/db";
import { getCachedRef, SYSTEM_CONFIG_KEY } from "../lib/refCache";
import { getDocCacheFirst } from "../lib/cacheFirst";
import { yearOptionLabel } from "../lib/scheduling";
import { useAuth } from "../lib/auth";
import { logAudit } from "../lib/audit";
import { maskName } from "../lib/mask";
import { toErrorMessage } from "../lib/errors";
import { parseMemberships } from "../lib/roleIdentity";
import {
  buildApprovalScope,
  canBatchCompleteReview,
  findExpertCandidates,
  resolveStepAssigneeDefaults,
  type ApprovalScope,
  type OrgUserInput,
} from "../lib/orgStructure";
import {
  isReviewMonthOpen,
  loadApprovalSettings,
  resolveCategoryFlowSteps,
  resolveReviewFormFields,
  reviewScheduleClass,
  reviewScheduleText,
  todayLocalISODate,
  type DocumentApprovalSettings,
} from "../lib/documents";
import {
  addIndicatorNote,
  countIndicatorStats,
  deleteIndicator,
  formatIndicatorOwners,
  indicatorISODate,
  indicatorNoteSummary,
  INDICATOR_REVIEW_STATUS_OPTIONS,
  indicatorReviewStatusText,
  isIndicatorBatchDeleteConfirmed,
  batchDeletePartialFailureMessage,
  normalizeIndicatorNotes,
  effectiveThreshold,
  indicatorCodeOf,
  parseIndicatorDocId,
  planBatchDeleteIndicators,
} from "../lib/indicators";
import {
  addCaseAttachment,
  buildReviewCaseForIndicator,
  emptyExpertPick,
  loadReviewCases,
  openReviewCaseForTarget,
  resolveExpertAssigneeDefaults,
  saveReviewCase,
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
import {
  canShowOverviewAction,
  filterOverviewRows,
  overviewYearOptions,
  type OverviewAction,
  type OverviewRow,
} from "../lib/indicatorOverview";
import { usePermissions } from "../lib/usePermissions";

const ACTIONS: OverviewAction[] = [
  "manage",
  "schedule",
  "audit",
  "results",
  "capa",
];

const ACTION_LABELS: Record<OverviewAction, string> = {
  manage: "管理",
  schedule: "排程",
  audit: "審查",
  results: "結果",
  capa: "CAPA",
};

/** 統計卡鍵：total 總數／draft 新增（嚴格版 status === 草稿）／inReview 送審中／overdue 逾期未完成。 */
type IndicatorStatCardKey = "total" | "draft" | "inReview" | "overdue";

/** 清單分頁筆數（v1.89.29，與文件管理頁同：每頁 50 筆；資料已全量在記憶體）。 */
const PAGE_SIZE = 50;

export function IndicatorOverviewPage({
  onAction,
  // v1.89.63 起提案送出後不再自動導向審核作業 wizard，本頁不再使用此 prop；
  // 保留於介面（父層仍傳入；文件管理頁的已有案件提示仍用它導向審核作業）。
  onGoToReview: _onGoToReview,
  onOpenAction,
  onCreateIndicator,
  onBatchCreateIndicator,
  onGoToIndicatorSettings,
  initialReviewProposal,
  onReviewProposalConsumed,
}: {
  onAction: (message: string) => void;
  /** 已有進行中案件時，經提示導向審核作業追蹤該案（v1.89.63 起提案送出後
   * 不再自動導向 wizard，見 submitReviewForm）。 */
  onGoToReview?: (caseId?: string) => void;
  onOpenAction: (action: OverviewAction, row: OverviewRow, year: number) => void;
  /** 指標管理頁首新增指標／批次新增（指標編輯頁無側邊欄入口後的新增進入點）。 */
  onCreateIndicator?: () => void;
  onBatchCreateIndicator?: () => void;
  /** v1.89.51：頁首「設定」導向指標管理設定獨立頁（不再開舊的送審設定 Modal）。 */
  onGoToIndicatorSettings?: () => void;
  /**
   * v1.89.61，Q4 A：指標內頁「提出制定審查表」／新建草稿儲存後帶入——
   * 掛載且清單載入完成後，自動為該指標開啟制定審查表提案 Modal；
   * 消耗後由 onReviewProposalConsumed 清除（不論是否找到該列，只開一次）。
   */
  initialReviewProposal?: { id: string; nonce: number } | null;
  onReviewProposalConsumed?: () => void;
}) {
  const { user } = useAuth();
  const { can, isAdmin } = usePermissions();
  const roles = user?.roles ?? [];
  // 寫入規則只放行品管組執行幹事與系統管理員；前端同口徑收斂按鈕（同文件管理頁）。
  const canEdit = isAdmin || roles.includes("品管組執行幹事");
  // v1.89.70（規格 6）：批次完成審閱的執行者為品管組內執行幹事級以上
  // （執行幹事、副召集人、召集人）或管理員。
  const canBatchReview = canBatchCompleteReview({
    roles,
    title: user?.title ?? "",
    isAdmin,
  });
  const actorId = user?.staffId ?? "demo";
  const actorName = user?.name ?? "展示使用者";
  const todayISO = new Date().toISOString().slice(0, 10);

  const [rows, setRows] = useState<OverviewRow[]>([]);
  const [groups, setGroups] = useState<Array<{ id: string; name: string }>>([]);
  const [users, setUsers] = useState<OrgUserInput[]>([]);
  const [approvalCases, setApprovalCases] = useState<ReviewCase[]>([]);
  const [settings, setSettings] = useState<DocumentApprovalSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [year, setYear] = useState(() => new Date().getFullYear());
  /** 年別：與排程頁一致，鎖定系統管理「統計週期」設定（不可手動切換）。 */
  const [statsCycle, setStatsCycle] = useState<"year" | "academic">("year");
  // 篩選草稿（改動只改草稿，按「搜尋」才套用為 applied）。
  const [groupDraft, setGroupDraft] = useState("");
  const [statusDraft, setStatusDraft] = useState("");
  const [keywordDraft, setKeywordDraft] = useState("");
  // 已套用的篩選條件。
  const [groupFilter, setGroupFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [keyword, setKeyword] = useState("");
  const [appliedOverdueOnly, setAppliedOverdueOnly] = useState(false);
  const [appliedRawStatus, setAppliedRawStatus] = useState("");
  // 清單分頁頁碼（v1.89.29；篩選／點卡／清除篩選時回第 1 頁）。
  const [page, setPage] = useState(1);
  // 備註 Modal（點鉛筆開；清單只顯示最後一筆，歷史保留在 Modal 內）。
  const [notesEditId, setNotesEditId] = useState("");
  const [newNoteText, setNewNoteText] = useState("");
  const [notesSaving, setNotesSaving] = useState(false);
  // v1.89.38 補遺：總覽頁批次刪除（仿指標編輯頁 v1.89.38 批次處理列；
  // 批次刪除原只加在編輯頁，總覽頁是使用者實際看到的清單入口，故同規格補上）。
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);
  const [batchDeleteText, setBatchDeleteText] = useState("");
  const [batchBusy, setBatchBusy] = useState(false);
  // 批次刪除中途失敗的持久錯誤（Modal 內顯示，不只靠 2.6 秒 toast；開 Modal／成功時清空）。
  const [batchDeleteError, setBatchDeleteError] = useState<string | null>(null);
  // 批次刪除預查：開 Modal 前逐筆查 reviewRecords，id → 是否有審查資料。
  const [batchReviewData, setBatchReviewData] = useState<Map<string, boolean>>(new Map());
  // 審查表 Modal（提出審閱／修訂／廢止三分流；負責組／小組由指標自動帶入）。
  const [reviewFormTarget, setReviewFormTarget] = useState<{
    row: OverviewRow;
    kind: ReviewCaseKind;
  } | null>(null);
  const [reviewFormMain, setReviewFormMain] = useState("");
  // v4 Q2：影響範圍欄位已刪除（state 一併移除）。
  const [reviewFormAlternative, setReviewFormAlternative] = useState("");
  // v4 Q1 規格第 1 關：護理指標申請時另選結構／過程／結果類（記在案內，不回寫主檔子類）。
  const [reviewFormIndicatorChoice, setReviewFormIndicatorChoice] = useState("");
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
  // v1.89.67，Q2 B：制定時本次指標區手動填寫名稱（編號由文件 ID 衍生，提案視窗
  // 內不可改；負責單位為所屬品管組，唯讀顯示；版次空白，開 Modal 時以草稿現值預填）。
  const [reviewFormCreateCode, setReviewFormCreateCode] = useState("");
  const [reviewFormCreateName, setReviewFormCreateName] = useState("");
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
        candidates={findExpertCandidates(users, index === 0 ? "first" : "second").filter(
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
  // 列級簽名欄、民眾簽名（指標類別無民眾簽名需要，publicSignature 恆為 null）。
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
      codeRequired: false,
      codeLabel: "指標編號",
      nameLabel: "指標名稱",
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
        findExpertCandidates(users, "first"),
        findExpertCandidates(users, "second"),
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

  // v1.89.51：批次審閱——一次把選取的多筆標記為已審閱、更新審閱日期
  //（與內頁 IndicatorsPage 同款；不是一次送出多筆審閱申請）。
  const [batchReviewOpen, setBatchReviewOpen] = useState(false);
  const [batchReviewDate, setBatchReviewDate] = useState(() => new Date().toISOString().slice(0, 10));

  // 年別跟隨系統管理「統計週期」設定（與排程頁、結果分析頁讀同一份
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

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setLoadError("");
      try {
        const [iSnap, gSnap, uSnap] = await Promise.all([
          loadRefCollection("indicators"),
          loadRefCollection("groups"),
          loadRefCollection("users"),
        ]);
        if (cancelled) return;
        const groupName = new Map<string, string>();
        const groupList: Array<{ id: string; name: string }> = [];
        gSnap.docs.forEach((d) => {
          const data = d.data() as Record<string, unknown>;
          const name =
            typeof data.name === "string" && data.name
              ? (data.name as string)
              : d.id;
          // 工作小組（有 parentGroupId）不混進品管組清單。
          if (typeof data.parentGroupId === "string" && data.parentGroupId) {
            return;
          }
          groupName.set(d.id, name);
          groupList.push({ id: d.id, name });
        });
        groupList.sort((a, b) => a.name.localeCompare(b.name, "zh-Hant"));
        setGroups(groupList);
        const userList: OrgUserInput[] = uSnap.docs.map((entry) => {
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
        });
        setUsers(userList);
        const userName = new Map(userList.map((u) => [u.staffId, u.name]));
        const list: OverviewRow[] = iSnap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          const groupId =
            typeof data.groupId === "string" ? data.groupId : "";
          const owners: string[] = Array.isArray(data.owners)
            ? data.owners.map(String)
            : [];
          const notes = normalizeIndicatorNotes(data.notes);
          return {
            id: d.id,
            code:
              parseIndicatorDocId(d.id)?.code ??
              (typeof data.code === "string" ? data.code : d.id),
            name: typeof data.name === "string" ? data.name : d.id,
            groupId,
            groupName: groupName.get(groupId) ?? "未分類",
            threshold: effectiveThreshold(data),
            status: typeof data.status === "string" ? data.status : "",
            subCategory:
              typeof data.subCategory === "string" ? data.subCategory : "",
            owners,
            ownerDisplay: formatIndicatorOwners(
              owners.map((id) => maskName(userName.get(id) ?? id)),
            ),
            createdDate: indicatorISODate(data.createdDate),
            lastRevisionDate: indicatorISODate(data.lastRevisionDate),
            lastReviewDate: indicatorISODate(data.lastReviewDate),
            lastNoteText: indicatorNoteSummary(notes),
            notesCount: notes.length,
            notes,
            reviewWorkGroupId:
              typeof data.reviewWorkGroupId === "string"
                ? data.reviewWorkGroupId
                : "",
            version: typeof data.version === "string" ? data.version : "v1.0",
          };
        });
        list.sort(
          (a, b) =>
            a.groupName.localeCompare(b.groupName, "zh-Hant") ||
            a.code.localeCompare(b.code, "zh-Hant", { numeric: true }),
        );
        setRows(list);
        // 審查表案一併載入（重複提案阻擋、送審中追蹤提示用）；載入失敗不擋清單。
        try {
          setApprovalCases(await loadReviewCases());
        } catch {
          /* 審查表案載入失敗不擋指標清單 */
        }
        // 簽核模板設定（審查表送出時依「護理指標／子類」取模板）；讀不到沿用預設模板。
        try {
          setSettings(await loadApprovalSettings());
        } catch {
          setSettings(null);
        }
      } catch {
        if (!cancelled) setLoadError("指標清單載入失敗，請確認登入狀態與資料庫連線。");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // 篩選只看「已套用的條件」（草稿條件按「搜尋」才生效）。
  const filtered = useMemo(
    () =>
      filterOverviewRows(rows, {
        groupId: groupFilter,
        keyword,
        status: statusFilter,
        rawStatus: appliedRawStatus,
        overdueOnly: appliedOverdueOnly,
        todayISO,
      }),
    [rows, groupFilter, keyword, statusFilter, appliedRawStatus, appliedOverdueOnly, todayISO],
  );

  // 分頁（v1.89.29，與文件管理頁同：每頁 50 筆；頁碼隨篩選結果縮水自動收斂）。
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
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

  // 統計卡計數（跟著篩選變動）：以當前其他篩選條件（品管組／關鍵字）
  // 過濾後的列數計，但不含狀態／逾期／原始狀態條件本身（同文件頁約定）。
  const statBaseRows = useMemo(
    () =>
      filterOverviewRows(rows, {
        groupId: groupFilter,
        keyword,
        status: "",
      }),
    [rows, groupFilter, keyword],
  );
  const indicatorStats = useMemo(
    () => countIndicatorStats(statBaseRows, todayISO),
    [statBaseRows, todayISO],
  );
  // 卡片選中態由已套用的狀態＋逾期旗標＋原始狀態推導。
  const activeCard: IndicatorStatCardKey | "" = appliedOverdueOnly
    ? "overdue"
    : appliedRawStatus === "草稿"
      ? "draft"
      : statusFilter === "送審中"
        ? "inReview"
        : statusFilter === "" && appliedRawStatus === ""
          ? "total"
          : "";

  const applySearchValues = (values: {
    keyword: string;
    group: string;
    status: string;
    overdueOnly: boolean;
    rawStatus: string;
  }) => {
    setKeyword(values.keyword);
    setGroupFilter(values.group);
    setStatusFilter(values.status);
    setAppliedOverdueOnly(values.overdueOnly);
    setAppliedRawStatus(values.rawStatus);
  };

  const runSearch = () => {
    setPage(1);
    applySearchValues({
      keyword: keywordDraft,
      group: groupDraft,
      status: statusDraft,
      overdueOnly: appliedOverdueOnly,
      rawStatus: appliedRawStatus,
    });
  };

  const clearFilters = () => {
    setPage(1);
    setKeyword("");
    setKeywordDraft("");
    setGroupDraft("");
    setGroupFilter("");
    setStatusDraft("");
    setStatusFilter("");
    setAppliedOverdueOnly(false);
    setAppliedRawStatus("");
  };

  // 統計卡點卡：設對應篩選＋自動搜尋；再點同一張取消。其餘篩選條件維持原值；
  // 草稿同步跟著改，以免篩選列顯示與實際套用的條件不一致。
  const onStatCardClick = (key: IndicatorStatCardKey) => {
    const next = key === activeCard ? "total" : key;
    const status = next === "inReview" ? "送審中" : "";
    const overdueOnly = next === "overdue";
    const rawStatus = next === "draft" ? "草稿" : "";
    setPage(1);
    setStatusDraft(status);
    applySearchValues({
      keyword,
      group: groupFilter,
      status,
      overdueOnly,
      rawStatus,
    });
  };

  const hasAnyFilter =
    keywordDraft ||
    keyword ||
    groupDraft ||
    groupFilter ||
    statusDraft ||
    statusFilter ||
    appliedOverdueOnly ||
    appliedRawStatus !== "";

  // 新增指標與「管理」同一權限（page.indicators），無權限不顯示按鈕。
  const canManage = canShowOverviewAction(can, "manage");

  // 狀態顯示：審核流程三種呈現（--／送審中／送審完成，待公告）；空白狀態顯示 —。
  const renderStatus = (status: string) => {
    const text = indicatorReviewStatusText(status);
    if (!status) return "—";
    return (
      <span
        className={`indicator-overview-status${
          text === "送審中"
            ? " is-review"
            : text === "送審完成，待公告"
              ? " is-done"
              : ""
        }`}
      >
        {text}
      </span>
    );
  };

  // 修審排程：沿用文件 reviewScheduleText 同一公式＋同一五段顏色 class。
  // v1.89.34：修訂日期缺失時以制定日期為準，與逾期統計（修訂日期無則制定日期＋36 個月）同一口徑。
  const renderSchedule = (row: OverviewRow) => {
    const text = reviewScheduleText(row.lastRevisionDate, row.createdDate);
    if (!text) return "—";
    const cls = reviewScheduleClass(row.lastRevisionDate, row.createdDate);
    return <span className={cls}>{text}</span>;
  };

  // 審查表提出守衛：審閱／廢止限啟用或草稿；修訂限啟用；制定限草稿
  //（v1.89.61，Q4 A）；已有進行中案件時擋下。
  const reviewGuard = (row: OverviewRow, kind: ReviewCaseKind): string => {
    if (!canEdit) return "無指標管理寫入權限，請聯絡系統管理員";
    if (openReviewCaseForTarget(row.id, approvalCases)) {
      return "此指標已有進行中的審查表案，請先到「審核作業」追蹤。";
    }
    if (kind === "制定") {
      if (row.status !== "草稿") return "只有草稿可以提出制定。";
      return "";
    }
    if (kind === "修訂") {
      if (row.status !== "啟用") return "只有啟用中的指標可以發起修訂。";
    } else if (row.status !== "啟用" && row.status !== "草稿") {
      return "送審中的指標已有進行中的審查流程。";
    }
    // v4 Q5 B：審閱只在審閱期限月才能發起（整月開放）；修訂／廢止不受限。
    if (kind === "審閱") {
      const monthCheck = isReviewMonthOpen(
        { lastReviewDate: row.lastReviewDate, announceDate: row.createdDate },
        settings?.review,
        todayLocalISODate(),
      );
      if (!monthCheck.allowed) return monthCheck.reason;
    }
    return "";
  };

  const openReviewForm = (row: OverviewRow, kind: ReviewCaseKind) => {
    const reason = reviewGuard(row, kind);
    if (reason) {
      setError(reason);
      return;
    }
    setReviewFormMain("");
    setReviewFormAlternative("");
    // v4 Q1：指標類別申請時另選，預設為現行子類。
    setReviewFormIndicatorChoice(row.subCategory);
    setReviewFormExperts([emptyExpertPick(), emptyExpertPick()]);
    setReviewFormExpertResults([
      { result: "通過", note: "" },
      { result: "通過", note: "" },
    ]);
    setReviewFormFiles([]);
    setReviewFormCreateCode(row.code);
    setReviewFormCreateName(row.name);
    setReviewFormExpertQueries(["", ""]);
    // v1.89.63，Q1 A：制定／修訂開 Modal 即帶出該類別／流程的確認事項
    // （與 wizard 第 2 關同一組顯示項目：子類篩選＋欄位設定），提案當場填完；
    // v1.89.67，Q6 B：廢止亦帶出確認事項（推翻 Q4 B）；審閱（Q5 B）不顯示。
    const proposalNeedsForm = kind === "制定" || kind === "修訂" || kind === "廢止";
    const proposalItems = proposalNeedsForm
      ? resolveWizardCheckItems(
          resolveCaseReviewFormTemplate(
            resolveEffectiveReviewCheckItems(settings, "護理指標", row.subCategory, kind),
            "護理指標",
          ),
          resolveReviewFormFields(settings?.reviewFormFields ?? {}, "護理指標", row.subCategory),
          row.subCategory,
        )
      : [];
    setReviewFormProposalItems(proposalItems);
    setReviewFormChecklist(buildInitialProposalChecklist(proposalItems));
    setReviewFormSignatures([]);
    setReviewFormPublicSignature(null);
    setReviewFormPublicNeeded(
      proposalNeedsForm &&
        resolveCaseReviewFormTemplate(
          resolveEffectiveReviewCheckItems(settings, "護理指標", row.subCategory, kind),
          "護理指標",
        ).publicSignature === true,
    );
    setReviewFormChecklistOpen(true);
    setReviewFormTarget({ row, kind });
    setReviewFormSubmitMissing([]);
    setReviewFormSubmitError("");
    setReviewFormHighlightId("");
    setError("");
  };

  // v1.89.61，Q4 A：指標內頁「提出制定審查表」／新建草稿儲存後帶入的
  // 制定提案——清單載入完成後自動開制定 Modal，只開一次。
  const proposalNonceRef = useRef(0);
  useEffect(() => {
    if (!initialReviewProposal || loading) return;
    if (proposalNonceRef.current === initialReviewProposal.nonce) return;
    proposalNonceRef.current = initialReviewProposal.nonce;
    const row = rows.find((item) => item.id === initialReviewProposal.id);
    if (row) openReviewForm(row, "制定");
    onReviewProposalConsumed?.();
    // 只在清單載入完成／提案帶入時跑一次；openReviewForm 守衛內建。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialReviewProposal, loading]);

  // 送出審查表——建審查表案、指標改送審，進五關（v4）。
  // v1.89.63，Q1 A：制定／修訂在提案 Modal 當場填完審核表，送出後直接開始
  // 專家審查；廢止送出後待組長分派；審閱維持現況（待完成內容，之後到審核
  // 作業完成內容再送出）。送出後不自動跳審核作業 wizard，留在管理頁。
  const submitReviewForm = async () => {
    if (!reviewFormTarget || !canEdit) return;
    const { row, kind } = reviewFormTarget;
    const scope: ApprovalScope | undefined = buildApprovalScope(
      { reviewGroupId: row.groupId, reviewWorkGroupId: row.reviewWorkGroupId },
      users,
    );
    const leaderNames = (scope?.leaderIds ?? []).map(
      (id) => users.find((u) => u.staffId === id)?.name ?? id,
    );
    // v1.89.63：各類帶入的流程優先（護理指標以類別 key「護理指標」帶入，
    // 子類先找「護理指標／子類」再找類別 key；未帶入退回獨立流程模板）。
    const stepsForIndicator = resolveCategoryFlowSteps(settings, "護理指標", row.subCategory, kind);
    // v1.89.34：建案時快照審核表欄位設定（子類設定變更不影響已建案件）。
    const fieldsForIndicator = resolveReviewFormFields(
      settings?.reviewFormFields ?? {},
      "護理指標",
      row.subCategory,
    );
    // v1.89.56：建案時快照確認項目文字（設定值或 Word 2024 預設；管理員改寫後舊案不跟著變）。
    // v1.89.57：矩陣解析改按類別＋流程（定／修／廢）找適用的列。
    const checkItemsForIndicator = resolveEffectiveReviewCheckItems(
      settings,
      "護理指標",
      row.subCategory,
      kind,
    );
    // 2026-12-06 每關預設承接人（P1＋P2）：模板預設值已在 stepsForIndicator 內，
    // 未填的關由該案負責組／小組即時推導補（D6 預設值），建案時快照進各關。
    // v4 Q11 A：督導由系統自動配對申請人所屬督導（同單位＞同品管組＞全院）。
    const applicantUser = users.find((user) => user.staffId === actorId);
    const stepAssigneeDefaults = resolveStepAssigneeDefaults(stepsForIndicator, {
      scope,
      reviewGroupId: row.groupId,
      reviewWorkGroupId: row.reviewWorkGroupId,
      users,
      applicant: applicantUser,
    });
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
    // v1.89.45 包 C：專家由送審人自選（Q1 A；廢止案無專家關，不選）。
    // v1.89.48：系統內候選或手填院外專家並用，合計 2 位（v1.89.63，Q2 B：
    // 制定亦為 2 位）。未選齊／重複／不在候選名單時擋下，配合 submitCaseToLeader 的閘門。
    let expertDefaults = stepAssigneeDefaults;
    if (kind !== "廢止") {
      // v1.89.56：專家第 1 位含主治醫師，第 2 位只列部定教職或 N4（Word 2024），兩格逐格核對。
      const expertCandidatesByPick = [
        findExpertCandidates(users, "first"),
        findExpertCandidates(users, "second"),
      ];
      const expertCandidates = expertCandidatesByPick[0];
      const expertIndexes = stepsForIndicator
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
    // v1.89.67，Q2 B：制定時指標名稱以本次手動填寫為準（編號由文件 ID 衍生，
    // 提案視窗內不可改；未填名稱時擋下）。
    const submitName =
      kind === "制定" ? reviewFormCreateName.trim() : row.name;
    // v1.89.73：確認事項＋院外專家意見檢核已由上方的送出遺漏清單同一口徑覆蓋。
    // v1.89.63，Q1 A：制定／修訂在提案 Modal 當場填完確認事項（＋列級簽名欄），
    // 廢止亦當場填完確認事項。
    const result = buildReviewCaseForIndicator(
      {
        id: row.id,
        code: row.code,
        name: submitName,
        version: row.version,
        status: row.status,
        groupId: row.groupId,
        reviewWorkGroupId: row.reviewWorkGroupId,
        subCategory: row.subCategory,
      },
      kind,
      {
        revisionContent: kind === "修訂" ? reviewFormMain : "",
        abolishReason: kind === "廢止" ? reviewFormMain : "",
        submitNote: kind === "審閱" || kind === "制定" ? reviewFormMain : "",
        impactScope: "",
        alternativeDoc: reviewFormAlternative,
        revisionDiff: [],
      },
      stepsForIndicator,
      {
        leaderIds: scope?.leaderIds ?? [],
        leaderNames,
        convenerIds: scope?.convenerIds ?? [],
      },
      { id: actorId, name: actorName },
      approvalCases,
      {
        reviewFormFields: fieldsForIndicator,
        checkItems: checkItemsForIndicator,
        // v1.89.63，Q1 A：制定／修訂把提案時填好的審核表狀態一併寫入案件；
        // v1.89.67，Q6 B：廢止亦同（審閱不傳，維持舊行為）；Q3：院外專家代填結果一併寫入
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
        flowVersion: "v4",
        indicatorSubCategoryChoice: reviewFormIndicatorChoice,
      },
    );
    if (!result.ok || !result.reviewCase) {
      setReviewFormSubmitError(result.reason);
      return;
    }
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
      // 送出失敗時整案不建立（指標狀態亦不改送審），錯誤直接顯示。
      let caseToSubmit = caseToSave;
      if (kind !== "審閱") {
        const submitTemplate = resolveCaseReviewFormTemplate(checkItemsForIndicator, "護理指標");
        const submitFields = resolveWizardCheckItems(submitTemplate, fieldsForIndicator, row.subCategory);
        const readiness = isReviewFormReadyForLeader(caseToSave, {
          template: submitTemplate,
          fields: submitFields,
          subCategory: row.subCategory,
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
      await saveReviewCase(
        caseToSubmit,
        { id: actorId, name: actorName },
        `提出${kind}審查表`,
        `${row.code}｜${submitName}｜${submitStatusNote}`,
      );
      // v1.89.67，Q2 B：制定時手動填寫的指標名稱一併寫回主檔（編號不可改）。
      await updateDoc(doc(getFirebaseDb(), "indicators", row.id), {
        status: "送審",
        ...(kind === "制定" && submitName !== row.name ? { name: submitName } : {}),
      });
      logAudit(getFirebaseDb(), {
        actor: actorId,
        actorName,
        action: `提出${kind}審查表`,
        targetType: "indicator",
        targetId: row.id,
        detail: `${row.code}｜已送審（審查表案${submitStatusNote}）`,
      });
      setApprovalCases((current) => [caseToSubmit!, ...current]);
      setRows((current) =>
        current.map((r) =>
          r.id === row.id
            ? { ...r, status: "送審", ...(kind === "制定" ? { name: submitName } : {}) }
            : r,
        ),
      );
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
      setReviewFormExpertQueries(["", ""]);
      // v1.89.63，Q1 A：送出後不自動跳審核作業 wizard（提案已填完），留在管理頁；
      // 進度查詢見「審核作業」。審閱仍是待完成內容，訊息指引到審核作業補填。
      const bothExternal =
        kind !== "廢止" && reviewFormExperts.every((pick) => pick.source === "external");
      onAction(
        kind === "審閱"
          ? `已提出審閱審查表，案件暫存為「待完成內容」，請到「審核作業」完成審查表內容後送出（開始專家審查，核准才生效）`
          : kind === "廢止"
            ? `已提出廢止審查表：審核表已在提案時完成，案件待組長收案送行政審查（組長→副召集人→召集人→公告），廢止核准後狀態才改停用`
            : `已提出${kind}審查表：審核表已在提案時完成，案件已送${bothExternal ? "督導審查（兩位專家皆為院外，已跳過專家派送）" : "專家審查"}，核准才生效`,
      );
    } catch (cause) {
      setReviewFormSubmitError(toErrorMessage(cause, "審查表送出失敗，請確認指標管理權限與資料庫連線。"));
    } finally {
      setReviewFormSaving(false);
    }
  };

  // 新增一筆文字備註（多筆歷史保留，寫入主檔 notes 陣列；同文件機制）。
  const addNote = async (row: OverviewRow) => {
    if (!canEdit) return;
    const result = addIndicatorNote(row.notes, newNoteText, {
      id: actorId,
      name: actorName,
    });
    if (!result.ok || !result.notes) {
      setError(result.reason);
      return;
    }
    const nextNotes = result.notes;
    setNotesSaving(true);
    setError("");
    try {
      await updateDoc(doc(getFirebaseDb(), "indicators", row.id), {
        notes: nextNotes,
      });
      logAudit(getFirebaseDb(), {
        actor: actorId,
        actorName,
        action: "新增備註",
        targetType: "indicator",
        targetId: row.id,
        detail: `${row.code}｜${newNoteText.trim()}`,
      });
      setRows((current) =>
        current.map((r) =>
          r.id === row.id
            ? {
                ...r,
                notes: nextNotes,
                notesCount: nextNotes.length,
                lastNoteText: indicatorNoteSummary(nextNotes),
              }
            : r,
        ),
      );
      setNewNoteText("");
      onAction("已新增備註");
    } catch (cause) {
      setError(toErrorMessage(cause, "備註儲存失敗，請確認指標管理權限與資料庫連線。"));
    } finally {
      setNotesSaving(false);
    }
  };

  const notesTarget = notesEditId
    ? rows.find((r) => r.id === notesEditId) ?? null
    : null;

  // 操作選單：審核流程五項（編輯基本資料／提出制定／提出審閱／發起修訂／發起廢止）＋「更多功能」分組
  // （現況五項功能入口；「管理」深連現有編輯頁）。
  const renderActions = (row: OverviewRow) => {
    const reviewDisabledReason = (kind: ReviewCaseKind) =>
      reviewGuard(row, kind);
    return (
      <RowActionMenu
        items={[
          {
            label: "編輯基本資料",
            disabled: !canManage,
            title: canManage ? "" : "無此頁面權限，請聯絡系統管理員",
            onSelect: () => onOpenAction("manage", row, year),
          },
          {
            label: "提出制定",
            disabled: reviewDisabledReason("制定") !== "",
            title: reviewDisabledReason("制定"),
            onSelect: () => openReviewForm(row, "制定"),
          },
          {
            label: "提出審閱",
            disabled: reviewDisabledReason("審閱") !== "",
            title: reviewDisabledReason("審閱"),
            onSelect: () => openReviewForm(row, "審閱"),
          },
          {
            label: "發起修訂",
            disabled: reviewDisabledReason("修訂") !== "",
            title: reviewDisabledReason("修訂"),
            onSelect: () => openReviewForm(row, "修訂"),
          },
          {
            label: "發起廢止",
            disabled: reviewDisabledReason("廢止") !== "",
            title: reviewDisabledReason("廢止"),
            onSelect: () => openReviewForm(row, "廢止"),
          },
          ...ACTIONS.map((action) => {
            const allowed = canShowOverviewAction(can, action);
            return {
              label: ACTION_LABELS[action],
              group: "更多功能",
              disabled: !allowed,
              title: allowed ? "" : "無此頁面權限，請聯絡系統管理員",
              onSelect: () => onOpenAction(action, row, year),
            };
          }),
        ]}
      />
    );
  };

  const renderNoteCell = (row: OverviewRow) => (
    <span className="indicator-overview-note">
      <span className="indicator-overview-note-text" title={row.lastNoteText}>
        {row.lastNoteText}
      </span>
      <button
        type="button"
        className="button button-ghost button-sm"
        aria-label={`編輯備註（${row.code}）`}
        title="編輯備註"
        disabled={!canEdit}
        onClick={(event) => {
          event.stopPropagation();
          setNotesEditId(row.id);
          setNewNoteText("");
        }}
      >
        <Pencil size={14} />
      </button>
    </span>
  );

  // v1.89.38 補遺：批次刪除勾選（總覽頁有分頁，每頁 50 筆；全選＝全選當前頁
  // pageRows，不選看不見的其他頁列，避免誤刪。選取以 id 為 key 存於整頁
  // state，換篩選條件不清空、跨頁保留；刪除成功後清空）。
  const selectedIndicators = useMemo(
    () => rows.filter((row) => selectedIds.has(row.id)),
    [rows, selectedIds],
  );
  const allPageSelected =
    pageRows.length > 0 &&
    pageRows.every((row) => selectedIds.has(row.id));
  const somePageSelected = pageRows.some((row) =>
    selectedIds.has(row.id),
  );
  const toggleSelectAllPage = () => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (allPageSelected) {
        for (const row of pageRows) next.delete(row.id);
      } else {
        for (const row of pageRows) next.add(row.id);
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

  // 該指標是否已有審查資料（reviewRecords 有該指標者不可刪除；與編輯頁 checkReviewData 同查詢）。
  async function checkReviewData(id: string): Promise<boolean> {
    try {
      const snap = await getDocs(
        query(
          collection(getFirebaseDb(), "reviewRecords"),
          where("indicatorId", "==", id),
          limit(1),
        ),
      );
      return !snap.empty;
    } catch {
      return false;
    }
  }

  // v1.89.38 補遺：批次刪除（仿編輯頁：開 Modal 前逐筆預查審查資料，Modal 內輸入「刪除」二字確認；
  // 刪除走 src/lib/indicators.ts deleteIndicator，與編輯頁共用，連版本快照一起刪、寫稽核「批次刪除指標」）。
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
      setRows((current) =>
        current.filter((row) => !deletedIds.includes(row.id)),
      );
      setSelectedIds(new Set());
      setBatchDeleteOpen(false);
      setBatchDeleteError(null);
      setBatchDeleteText("");
      onAction(
        `批次刪除完成：刪除 ${deletedIds.length} 筆${blocked.length > 0 ? `，略過 ${blocked.length} 筆（送審中或已有審查資料）` : ""}（刪除後無法復原，稽核已寫入 auditLogs）`,
      );
    } catch (error) {
      const message = batchDeletePartialFailureMessage(
        deletable,
        deletedIds,
        toErrorMessage(error),
      );
      // 中途失敗：已刪者已提交，自清單移除、清空其選取；Modal 保持開啟、
      // 錯誤持久顯示於 Modal 內（不要只靠 2.6 秒 toast）；輸入框保留「刪除」，
      // 使用者可直接重試刪除其餘未刪者。
      setRows((current) =>
        current.filter((row) => !deletedIds.includes(row.id)),
      );
      setSelectedIds((current) => {
        const next = new Set(current);
        for (const id of deletedIds) next.delete(id);
        return next;
      });
      setBatchDeleteError(message);
      onAction(message);
    } finally {
      setBatchBusy(false);
    }
  };

  // v1.89.51：批次審閱——所選指標的審閱日期一次寫入指定日期（標記為已審閱；
  // 與內頁 IndicatorsPage 同款，不是送出多筆審閱申請）。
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
      setRows((current) =>
        current.map((row) =>
          selectedIds.has(row.id) ? { ...row, lastReviewDate: batchReviewDate } : row,
        ),
      );
    } catch (error) {
      onAction(`批次審閱失敗：${toErrorMessage(error)}`);
    } finally {
      setBatchBusy(false);
    }
  };

  // v1.89.63，Q1 A：提案 Modal 送出鈕放行條件（制定／修訂須填完確認事項；
  // 院外專家意見為需修改者擋下）。與 submitReviewForm 內的模型層檢核同一口徑。
  const proposalProgress = proposalChecklistProgress({
    items: reviewFormProposalItems,
    checklist: reviewFormChecklist,
    formSignatures: reviewFormSignatures,
    publicSignatureNeeded: reviewFormPublicNeeded,
    publicSignature: reviewFormPublicSignature,
  });

  return (
    <div>
      <PageHeading
        page="overview"
        action={
          canManage || isAdmin ? (
            <span className="heading-actions">
              {canManage && (
                <>
                  <button
                    type="button"
                    className="button button-primary"
                    onClick={() => onCreateIndicator?.()}
                  >
                    <Plus size={16} />
                    新增指標
                  </button>
                  <button
                    type="button"
                    className="button button-outline"
                    onClick={() => onBatchCreateIndicator?.()}
                  >
                    <Plus size={16} />
                    批次新增
                  </button>
                </>
              )}
              {isAdmin && (
                <button
                  type="button"
                  className="button button-outline"
                  onClick={() => onGoToIndicatorSettings?.()}
                >
                  <Settings size={16} />
                  設定
                </button>
              )}
            </span>
          ) : undefined
        }
      />
      {error && (
        <p className="settings-note" role="alert">
          {error}
        </p>
      )}
      {/* v1.89.51：順序一律「篩選器 → 統計結果 → 清單」（與文件／內頁一致）。 */}
      <FilterPanel
        actions={
          // v1.89.29：篩選列右上角去除「搜尋」按鈕（與文件管理 v1.89.28 同版式；
          // 唯一搜尋按鈕是關鍵字旁 FilterSearchField 的長方形深青色按鈕）。
          hasAnyFilter && (
            <button
              type="button"
              className="button button-outline"
              onClick={clearFilters}
            >
              清除篩選
            </button>
          )
        }
      >
        <FormSelect
          label="年份"
          value={year}
          onChange={(e) => setYear(Number(e.target.value))}
        >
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
        <FormSelect
          label="品管組"
          value={groupDraft}
          onChange={(e) => setGroupDraft(e.target.value)}
        >
          <option value="">全部品管組</option>
          {groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </FormSelect>
        <FormSelect
          label="狀態"
          value={statusDraft}
          onChange={(e) => setStatusDraft(e.target.value)}
        >
          <option value="">全部狀態</option>
          {INDICATOR_REVIEW_STATUS_OPTIONS.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </FormSelect>
        <FilterSearchField
          label="指標名稱"
          placeholder="搜尋指標名稱或編號"
          value={keywordDraft}
          onChange={setKeywordDraft}
          onSearch={runSearch}
        />
      </FilterPanel>
      {/* 統計卡：點卡設對應篩選＋自動搜尋、跳第 1 頁，再點同一張取消；
          數字跟著其他篩選條件變動（見 indicatorStats，不含狀態／逾期條件本身）。 */}
      <div className="doc-stats" aria-label="指標統計">
        {([
          { key: "total", label: "指標", count: indicatorStats.total },
          { key: "draft", label: "新增", count: indicatorStats.draft },
          { key: "inReview", label: "送審中", count: indicatorStats.inReview },
          { key: "overdue", label: "逾期未完成", count: indicatorStats.overdue },
        ] as const).map((card) => (
          <button
            key={card.key}
            type="button"
            className={`doc-stat${activeCard === card.key ? " is-selected" : ""}`}
            aria-pressed={activeCard === card.key}
            onClick={() => onStatCardClick(card.key)}
          >
            <strong>{card.count}</strong>
            <span>{card.label}</span>
          </button>
        ))}
      </div>
      <div className="indicator-overview-stats-note">
        <p className="settings-note">
          年份與年別僅作為排程、審查與結果分析的年度上下文，不會隱藏任何指標；年別跟隨系統管理「統計週期」設定。狀態以審核流程三種呈現（--／送審中／送審完成，待公告）；核准映射語意待確認。
        </p>
      </div>
      {loading ? (
        <LoadingState label="指標清單載入中…" />
      ) : loadError ? (
        <section className="panel">
          <p className="settings-note" role="alert">
            {loadError}
          </p>
          <button
            type="button"
            className="button button-outline"
            onClick={() => onAction("請重新整理頁面再試一次")}
          >
            重新整理頁面
          </button>
        </section>
      ) : filtered.length === 0 ? (
        <EmptyState
          title="沒有符合篩選條件的指標"
          description="請調整品管組、狀態或關鍵字，或清除篩選。"
        />
      ) : (
        <>
          {/* v1.89.38 補遺：批次刪除列（勾選後可批次刪除；仿編輯頁 v1.89.38 批次處理列；只對可寫入者顯示）。 */}
          {canEdit && (
            <div className="doc-batch-bar">
              <span>已選取 {selectedIds.size} 筆</span>
              <button type="button" className="button button-outline button-sm" disabled={selectedIds.size === 0 || batchBusy || !canBatchReview} onClick={() => setBatchReviewOpen(true)} title={canBatchReview ? "" : "批次審閱須由品管組內執行幹事級以上人員執行"}>批次審閱</button>
              <button type="button" className="button button-danger button-sm" disabled={selectedIds.size === 0 || batchBusy} onClick={() => void openBatchDelete()}>批次刪除</button>
              {selectedIds.size === 0 && <small className="muted-text">請先勾選要刪除的指標。</small>}
            </div>
          )}
          {/* 桌機版：11 欄表格（寬度 ≥768px 顯示，見 CSS）。 */}
          <div className="table-scroll indicator-overview-table">
            <table className="data-table has-select">
              <thead>
                <tr>
                  {/* v1.89.38 補遺：批次刪除勾選欄（全選＝全選當前頁）。 */}
                  {canEdit && (
                    <th className="doc-col-select">
                      <input
                        type="checkbox"
                        checked={allPageSelected}
                        ref={(el) => { if (el) el.indeterminate = somePageSelected && !allPageSelected; }}
                        onChange={toggleSelectAllPage}
                        aria-label="全選當前頁"
                        title="全選當前頁"
                      />
                    </th>
                  )}
                  <th>編號</th>
                  <th>名稱</th>
                  <th>負責單位</th>
                  <th>負責人</th>
                  <th>制定日期</th>
                  <th>修訂日期</th>
                  <th>審閱日期</th>
                  <th>修審排程</th>
                  <th>狀態</th>
                  <th>備註</th>
                  <th className="indicator-overview-col-actions">操作</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((row) => (
                  <tr key={row.id}>
                    {/* v1.89.38 補遺：批次刪除勾選。 */}
                    {canEdit && (
                      <td className="doc-col-select" onClick={(event) => event.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={selectedIds.has(row.id)}
                          onChange={() => toggleSelectOne(row.id)}
                          aria-label={`選取 ${row.code || row.name || "指標"}`}
                        />
                      </td>
                    )}
                    <td className="indicator-overview-code">
                      {indicatorCodeOf(row.id)}
                    </td>
                    <td className="indicator-overview-name">
                      {row.name}
                      <span className="indicator-overview-threshold-sub">
                        閾值 {row.threshold}% · 每年 4 區間
                      </span>
                    </td>
                    <td>{row.groupName}</td>
                    <td>{row.ownerDisplay}</td>
                    <td>{row.createdDate || "—"}</td>
                    <td>{row.lastRevisionDate || "—"}</td>
                    <td>{row.lastReviewDate || "—"}</td>
                    <td>{renderSchedule(row)}</td>
                    <td>{renderStatus(row.status)}</td>
                    <td>{renderNoteCell(row)}</td>
                    <td className="indicator-overview-col-actions">{renderActions(row)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {/* 手機版（寬度 <768px）：一支指標一張卡片。 */}
          <div className="indicator-overview-cards">
            {pageRows.map((row) => (
              <article className="indicator-overview-card" key={row.id}>
                {/* v1.89.38 補遺：手機卡片亦可勾選批次刪除。 */}
                {canEdit && (
                  <label className="indicator-overview-card-select">
                    <input
                      type="checkbox"
                      checked={selectedIds.has(row.id)}
                      onChange={() => toggleSelectOne(row.id)}
                      aria-label={`選取 ${row.code || row.name || "指標"}`}
                    />
                    選取
                  </label>
                )}
                <h3 className="indicator-overview-card-name">{row.name}</h3>
                <dl className="indicator-overview-card-meta">
                  <div>
                    <dt>指標編號</dt>
                    <dd title={indicatorCodeOf(row.id)}>
                      {indicatorCodeOf(row.id)}
                    </dd>
                  </div>
                  <div>
                    <dt>負責單位</dt>
                    <dd title={row.groupName}>{row.groupName}</dd>
                  </div>
                  <div>
                    <dt>負責人</dt>
                    <dd>{row.ownerDisplay}</dd>
                  </div>
                  <div>
                    <dt>制定日期</dt>
                    <dd>{row.createdDate || "—"}</dd>
                  </div>
                  <div>
                    <dt>修訂日期</dt>
                    <dd>{row.lastRevisionDate || "—"}</dd>
                  </div>
                  <div>
                    <dt>審閱日期</dt>
                    <dd>{row.lastReviewDate || "—"}</dd>
                  </div>
                  <div>
                    <dt>修審排程</dt>
                    <dd>{renderSchedule(row)}</dd>
                  </div>
                  <div>
                    <dt>閾值</dt>
                    <dd className="indicator-overview-threshold">
                      {row.threshold}% · 每年 4 區間
                    </dd>
                  </div>
                  <div>
                    <dt>狀態</dt>
                    <dd>{renderStatus(row.status)}</dd>
                  </div>
                  <div>
                    <dt>備註</dt>
                    <dd>{renderNoteCell(row)}</dd>
                  </div>
                </dl>
                {renderActions(row)}
              </article>
            ))}
          </div>
          {/* 分頁在清單下方（v1.89.29，與文件管理頁同版式；只有超過 1 頁才顯示）。 */}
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
              <span className="page-info">共 {filtered.length} 筆，第 {safePage}／{totalPages} 頁（每頁 {PAGE_SIZE} 筆）</span>
            </div>
          )}
        </>
      )}

      {/* 備註 Modal：清單只顯示最後一筆；新增備註會保留歷史，不覆寫舊備註。 */}
      {notesTarget && (
        <Modal
          title={`備註（${notesTarget.code || "未填編號"}）`}
          note="清單只顯示最後一筆備註；新增備註會保留歷史，不覆寫舊備註。"
          onClose={() => {
            setNotesEditId("");
            setNewNoteText("");
          }}
        >
          <label className="form-field">
            新增備註
            <textarea
              className="text-input"
              value={newNoteText}
              onChange={(event) => setNewNoteText(event.target.value)}
              placeholder="填寫備註內容"
            />
          </label>
          <div className="capa-action-bar">
            <button
              type="button"
              className="button button-primary"
              onClick={() => void addNote(notesTarget)}
              disabled={!canEdit || !newNoteText.trim() || notesSaving}
            >
              {notesSaving ? "儲存中…" : "新增備註"}
            </button>
          </div>
          <h3>歷史備註（{notesTarget.notes.length} 筆）</h3>
          {notesTarget.notes.length === 0 ? (
            <p className="muted-text">尚無備註。</p>
          ) : (
            <ul className="doc-note-history">
              {[...notesTarget.notes].reverse().map((note) => (
                <li key={note.id}>
                  <p>{note.text}</p>
                  <p className="muted-text">
                    {note.authorName || "—"} · {note.createdAt || "—"}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Modal>
      )}

      {/* 審查表 Modal（提出制定／審閱／修訂／廢止；負責組／小組取指標主檔、送出時原樣寫入案件，v1.89.62 起 modal 不顯示）。
          v1.89.45 包 C：專家自選 2 位（廢止案除外）＋提出時夾帶送審檔案。
          v1.89.63，Q1 A：制定／修訂在 Modal 內當場填完整審核表（確認事項區），
          送出後直接開始專家審查，不再跳審核作業 wizard；制定亦為 2 位專家（Q2 B）。
          v1.89.67：提案視窗照示意圖重做（01 說明／02 審核表確認事項／03 專家審查／
          04 送審附件）；廢止亦填確認事項（Q6 B，推翻 Q4 B），無專家區；
          v1.89.69，問題 2：02 確認事項區移到 03 專家區之前（01→02→03→04），提案 Modal 寬度 80%。
          制定手動填寫名稱（Q2 B，編號由文件 ID 衍生不可改）；審閱維持現況不填確認事項（Q5 B）。 */}
      {reviewFormTarget && (
        <Modal
          width80
          title={
            reviewFormTarget.kind === "審閱"
              ? `提出審閱審查表（${reviewFormTarget.row.code || "未填編號"}）`
              : `發起${reviewFormTarget.kind}`
          }
          onClose={() => setReviewFormTarget(null)}
        >
          <div className="proposal-flow-note">
            {reviewFormTarget.kind === "審閱"
              ? "送出後建立審查表案（待完成內容）、指標改送審中；請到「審核作業」完成審查表內容後送出，開始專家審查（2 位專家＋督導），專業審查通過後由組長派工、組員審核，再經組長→副召集人→召集人，召集人手動公告才生效。"
              : reviewFormTarget.kind === "廢止"
                ? "送出後將進入行政審核（組長→品管組副召集人→品管組召集人→公告）。審核表項目會依文件類別及「審核表設定」自動帶入。"
                : "送出後將進入專家審核（2 位專家＋系統配對直屬督導）；專家審查通過後依序進入行政審核。審核表項目會依文件類別及「審核表設定」自動帶入。"}
          </div>
          <div className="proposal-doc-card">
            <h3>本次{reviewFormTarget.kind === "制定" ? "制定" : reviewFormTarget.kind}指標</h3>
            <p className="proposal-doc-row">
              <span>類別</span>
              <span>
                護理指標
                {reviewFormTarget.row.subCategory ? `／${reviewFormTarget.row.subCategory}` : ""}
              </span>
            </p>
            {reviewFormTarget.kind === "制定" ? (
              <>
                <label className="form-field">
                  指標編號
                  <input
                    className="text-input"
                    value={reviewFormCreateCode}
                    disabled
                    aria-label="制定指標編號（由草稿帶入，不可改）"
                  />
                </label>
                <p className="settings-note">編號由草稿帶入（文件 ID 衍生，提案視窗內不可改）。</p>
                <label className="form-field">
                  指標名稱（必填）
                  <input
                    id="proposal-01-name"
                    className={reviewFormHighlightId === "proposal-01-name" ? "text-input proposal-input-error" : "text-input"}
                    value={reviewFormCreateName}
                    onChange={(event) => setReviewFormCreateName(event.target.value)}
                    placeholder="請填寫指標名稱"
                    aria-label="制定指標名稱"
                  />
                </label>
                <p className="proposal-doc-row">
                  <span>負責單位</span>
                  <span>{reviewFormTarget.row.groupName || "—"}</span>
                </p>
                <p className="proposal-doc-row">
                  <span>目前版次</span>
                  <span>—（新指標尚未核定版次）</span>
                </p>
              </>
            ) : (
              <>
                <p className="proposal-doc-row">
                  <span>指標編號</span>
                  <span>{reviewFormTarget.row.code || "—"}</span>
                </p>
                <p className="proposal-doc-row">
                  <span>指標名稱</span>
                  <span>{reviewFormTarget.row.name || "—"}</span>
                </p>
                <p className="proposal-doc-row">
                  <span>目前版次</span>
                  <span>{reviewFormTarget.row.version || "—"}</span>
                </p>
                <p className="proposal-doc-row">
                  <span>負責單位</span>
                  <span>{reviewFormTarget.row.groupName || "—"}</span>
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
              <textarea
                id="proposal-01-main"
                className={reviewFormHighlightId === "proposal-01-main" ? "text-input proposal-input-error" : "text-input"}
                value={reviewFormMain}
                onChange={(event) => setReviewFormMain(event.target.value)}
                placeholder={
                  reviewFormTarget.kind === "修訂"
                    ? "請摘要說明本次修訂內容、原因或影響範圍…"
                    : reviewFormTarget.kind === "廢止"
                      ? "填寫廢止理由"
                      : reviewFormTarget.kind === "制定"
                        ? "填寫制定說明（可空）"
                        : "填寫審閱說明（可空）"
                }
                aria-label={
                  reviewFormTarget.kind === "修訂"
                    ? "修訂說明"
                    : reviewFormTarget.kind === "廢止"
                      ? "廢止理由"
                      : reviewFormTarget.kind === "制定"
                        ? "制定說明"
                        : "審閱說明"
                }
              />
            </label>
            {reviewFormTarget.kind === "修訂" && (
              <p className="settings-note">建議簡述修改重點，方便審查者快速掌握差異。</p>
            )}
          </div>
          <label className="form-field">
            指標類別（申請時另選，不回寫主檔子類）
            <select
              className="text-input"
              value={reviewFormIndicatorChoice}
              onChange={(event) => setReviewFormIndicatorChoice(event.target.value)}
              aria-label="指標類別"
            >
              <option value="">（請選）</option>
              <option value="結構類">結構類</option>
              <option value="過程類">過程類</option>
              <option value="結果類">結果類</option>
            </select>
          </label>
          {reviewFormTarget.kind === "廢止" && (
            <label className="form-field">
              替代文件（可空）
              <input
                className="text-input"
                value={reviewFormAlternative}
                onChange={(event) => setReviewFormAlternative(event.target.value)}
                placeholder="廢止後替代的指標編號／名稱"
              />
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
              contextLabel={`護理指標${reviewFormTarget.row.subCategory ? `／${reviewFormTarget.row.subCategory}` : ""}`}
            />
          )}
          {reviewFormTarget.kind !== "廢止" && (
            <div className="proposal-section">
              <div className="proposal-section-head">
                <h3>03 專家審查</h3>
                <span className="proposal-section-count">需指定 2 位專家</span>
              </div>
              <p className="settings-note">專家由送審人自選 2 位（先選專家角色，再選系統內候選或手填院外專家並用；資格：主治醫師／具教育部部定教職者／護理層級 N4；候選名單由系統依資格帶出，未選齊 2 位無法送出）。院外專家無職編，審查結果由申請人在提案時代填。督導由系統自動配對申請人所屬督導。</p>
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
            <p className="settings-note" role="alert">{reviewFormSubmitError}</p>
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
              <button
                type="button"
                className="button button-secondary"
                onClick={() => setReviewFormTarget(null)}
              >
                取消
              </button>
              <button
                type="button"
                className="button button-primary"
                onClick={() => void submitReviewForm()}
                disabled={reviewFormSaving}
              >
                {reviewFormSaving ? "送出中…" : `送出${reviewFormTarget.kind}審查表 →`}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* v1.89.51：批次審閱（確認後，所選指標的審閱日期一次寫入指定日期；與內頁同款）。 */}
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

      {/* v1.89.38 補遺：批次刪除（輸入「刪除」確認；刪除後無法復原，稽核寫入 auditLogs；仿編輯頁 v1.89.38）。 */}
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
    </div>
  );
}
