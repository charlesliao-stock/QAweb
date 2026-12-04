import type { DrillState, IndicatorOpt, CellValue } from "../model/types";
import { type SummaryCell as ArchiveCell, passRateFromCells, unitPassRateFromCells } from "../../../lib/reviewSummary";
import { type RecordIndex, recordsForIndex } from "../../../lib/resultsMatrix";
import type { RowSpan } from "../../../lib/analysisSpans";
import { useCallback, useEffect, useRef, useState, useMemo } from "react";
import { visibleDrillMonths, drillPersonRows } from "../../../lib/drillMonths";
import { useAuth } from "../../../lib/auth";
import { getClientIp } from "../../../lib/clientIp";
import { logPersonalDataQuery } from "../../../lib/audit";
import { isDemoMode } from "../../../lib/demoMode";
import { staffLabel } from "../../../lib/mask";
import type { CapaCase, CapaSettings } from "../../capa/model";
import { loadCapaCasesByIndicator, loadCapaSettings } from "../../capa/store";
import { fmtYm, fmtYmd } from "../../../lib/ym";
import { resolveDrillSection, unitsForDrill, sectionUnitPassRateOf, sectionPassRateOf, passRateOf, unitPassRate, type PassRate, personOptionRows, transposePersonOptionRows, auditItemMatches, AUDIT_ITEM_FILTER_ALL } from "../../../lib/analysisRates";
import type { AuditQuestion } from "../../../lib/indicators";
import { type CapaTrigger, detectCapaTrigger } from "../../../lib/capaTrigger";
import { mergeNoteParts } from "../../../lib/import";
import { X, ChevronLeft } from "lucide-react";
import { RateCellBody } from "./small";
import { capaInColumn, fmtRate } from "../model/format";
import { EmptyState, SectionTitle } from "../../../components/ui";

export function DrillModal({
  drill,
  onClose,
  onBackToL1,
  onSelectUnit,
  onSelectPerson,
  hideEmptyMonths,
  onToggleHideEmptyMonths,
  onNeedHistory,
  onNeedMonths,
  summaryCellsFor,
  auditItemFilter,
  auditItemFilterLabel,
  historyBusy,
  historyNote,
  recordIndex,
  indOf,
  unitNameOf,
  capaSpans,
  tempReviewOf,
}: {
  drill: DrillState;
  onClose: () => void;
  onBackToL1: () => void;
  onSelectUnit: (unitId: string, month?: { year: number; month: number }) => void;
  /** 人次模式逐月格：點人員格進 L2 只看該人員該月 */
  onSelectPerson: (unitId: string, empNo: string, month: { year: number; month: number }) => void;
  /** 與結果分析頁同一「未審月份不顯示」選項（預設不勾，span 層級隱藏） */
  hideEmptyMonths: boolean;
  onToggleHideEmptyMonths: (value: boolean) => void;
  onNeedHistory: (indicatorId: string, beforeKey: number, n: number) => Promise<void>;
  onNeedMonths: (indicatorId: string, months: { year: number; month: number }[]) => Promise<void>;
  summaryCellsFor: (indicatorId: string, months: { year: number; month: number }[], unitId?: string) => ArchiveCell[] | null;
  /** 審查項目分開統計：下探詳細資料依所選項目過濾（"all"／未傳＝全部） */
  auditItemFilter?: string;
  auditItemFilterLabel?: string;
  historyBusy: boolean;
  historyNote: string;
  recordIndex: RecordIndex;
  indOf: Map<string, IndicatorOpt>;
  unitNameOf: Map<string, string>;
  /** v1.88.19：該（月份、單位）有加審紀錄時回 true，成績旁標「加審」 */
  tempReviewOf?: (months: { year: number; month: number }[], unitId?: string) => boolean;
  /** CAPA 偵測用 spans（v1.88.18：一個排程區間算一次審查，加審月份已歸併原區間不切出；由舊到新）：連續未達標偵測只用已載入的 spans，不另外讀取 */
  capaSpans: RowSpan[];
}) {
  const ind = indOf.get(drill.indicatorId);
  const th = ind?.threshold ?? 0;
  // 審查項目分開統計：下探的原始紀錄依所選項目過濾；篩選時不走封存摘要
  // （格子無法與審查項目交叉），改讀原始紀錄。
  const itemFilter = auditItemFilter ?? AUDIT_ITEM_FILTER_ALL;
  const frec = (recs: import("../../../lib/analysisRates").AnalysisRecord[]) =>
    itemFilter === AUDIT_ITEM_FILTER_ALL
      ? recs
      : recs.filter((r) => auditItemMatches(itemFilter, r));
  const col = drill.column;
  // v1.73.0：L2 的期間月份——點歷史月份格子時只看該月，否則為選定的期間欄
  const l2Months = drill.l2Months ?? col.months;
  const l2Needs = drill.l2UnitId != null || drill.l2All === true;
  // 只有「再下探」（L2）或 L1 無摘要可用時，才補讀原始紀錄
  useEffect(() => {
    if (l2Needs) void onNeedMonths(drill.indicatorId, l2Months);
  }, [l2Needs, drill.indicatorId, l2Months, onNeedMonths]);
  const [showRecentResults, setShowRecentResults] = useState(false);
  const [recentResultCount, setRecentResultCount] = useState(3);
  // CAPA：該指標的案件（一次）與觸發規則設定（一次），僅 L1 單位列表使用
  const [capaCases, setCapaCases] = useState<CapaCase[] | null>(null);
  const [capaSettings, setCapaSettings] = useState<CapaSettings | null>(null);
  useEffect(() => {
    if (drill.l2UnitId != null || drill.l2All === true) return;
    let alive = true;
    loadCapaCasesByIndicator(drill.indicatorId)
      .then((rows) => { if (alive) setCapaCases(rows); })
      .catch(() => { if (alive) setCapaCases([]); });
    loadCapaSettings()
      .then((v) => { if (alive) setCapaSettings(v); })
      .catch(() => { if (alive) setCapaSettings(null); });
    return () => { alive = false; };
  }, [drill.indicatorId, drill.l2UnitId, drill.l2All]);
  const currentStartKey = useMemo(
    () => Math.min(...col.months.map(({ year, month }) => year * 100 + month)),
    [col.months],
  );
  // 勾選「顯示近 N 次」時，自動補讀尚未載入的歷史月份（見 ensureHistory）
  useEffect(() => {
    if (!showRecentResults) return;
    void onNeedHistory(drill.indicatorId, currentStartKey, recentResultCount);
  }, [showRecentResults, drill.indicatorId, currentStartKey, recentResultCount, onNeedHistory]);
  // 歷史月份：選定期間之前、有資料的前 N 個月，由舊到新排列（選定月在最右）
  const historyMonths = useMemo(() => {
    const byMonth = recordIndex.get(drill.indicatorId);
    if (!byMonth) return [] as { year: number; month: number; key: number; label: string }[];
    const currentStart = currentStartKey;
    return [...byMonth.keys()]
      .filter((key) => key < currentStart && (byMonth.get(key)?.length ?? 0) > 0)
      .sort((a, b) => b - a)
      .slice(0, recentResultCount)
      .reverse()
      .map((key) => {
        const year = Math.floor(key / 100);
        const month = key % 100;
        return { year, month, key, label: fmtYm(year, month) };
      });
  }, [recordIndex, drill.indicatorId, currentStartKey, recentResultCount]);
  // v1.50.0：分組／逐題／選項篩選——只顯示該分組／該題的個人結果
  const section = useMemo(() => {
    if (!drill.sectionKey || !ind) return null;
    const scopeRecs = frec(recordsForIndex(
      recordIndex,
      drill.indicatorId,
      [...col.months, ...(drill.l2Months ?? [])],
      drill.scopeUnitId,
    ));
    return resolveDrillSection(ind.questions, drill.sectionKey, scopeRecs);
  }, [recordIndex, drill.indicatorId, drill.sectionKey, drill.scopeUnitId, drill.l2Months, col, ind]);
  const filterIds = useMemo(() => {
    if (section) return section.ids;
    if (drill.questionId) return [drill.questionId];
    return null;
  }, [section, drill.questionId]);
  const filterKind = section?.kind ?? (drill.questionId ? "question" : null);
  const filterLabel = useMemo(() => {
    if (!ind) return "";
    if (drill.optionLabel && drill.questionId) {
      const q = ind.questions.find((x) => x.id === drill.questionId);
      return `${q ? q.itemText : "題目"}・答「${drill.optionLabel}」的人員`;
    }
    if (section) {
      if (section.kind === "group") {
        const gq = ind.questions.find((q) => section.ids.includes(q.id));
        return gq?.groupId ? gq.groupName || "未命名分組" : "未分組項目";
      }
      const q = ind.questions.find((x) => x.id === section.ids[0]);
      return q?.itemText ?? "歷史題目";
    }
    if (drill.questionId) {
      const q = ind.questions.find((x) => x.id === drill.questionId);
      return q?.itemText ?? "題目";
    }
    return "";
  }, [ind, section, drill.optionLabel, drill.questionId]);
  // L2 顯示的題目：篩選時只列該分組／該題；歷史題目以作答中的題目文字補齊
  const l2Questions = useMemo(() => {
    if (!ind) return [] as AuditQuestion[];
    if (!filterIds) return ind.questions;
    const known = new Map(ind.questions.map((q) => [q.id, q]));
    const scopeRecs = frec(recordsForIndex(
      recordIndex,
      drill.indicatorId,
      l2Months,
      drill.scopeUnitId,
    ));
    const list: AuditQuestion[] = [];
    for (const id of filterIds) {
      const q = known.get(id);
      if (q) {
        list.push(q);
        continue;
      }
      const ans = scopeRecs
        .flatMap((r) => r.answers)
        .find((a) => a.questionId === id);
      list.push({
        id,
        itemText: ans?.itemText ?? "歷史題目",
        optionSet: "yes-no-na",
        guidance: "",
        commonErrors: [],
        groupId: null,
        groupName: "",
        order: list.length,
      });
    }
    return list;
  }, [ind, filterIds, recordIndex, drill.indicatorId, drill.scopeUnitId, l2Months]);
  // L1：指標有封存摘要且未做分組／逐題篩選時，直接用摘要格（單位×月份）——不讀原始紀錄。
  // 有篩選（分組／逐題）或指標無摘要時，才用原始紀錄。
  const l1Summary = useMemo(
    () =>
      filterIds || itemFilter !== AUDIT_ITEM_FILTER_ALL
        ? null
        : summaryCellsFor(drill.indicatorId, col.months, drill.scopeUnitId),
    [filterIds, itemFilter, summaryCellsFor, drill.indicatorId, col.months, drill.scopeUnitId],
  );
  // 分組／逐題篩選下探 L1 摘要不足，才補讀原始紀錄（指標無摘要時原始紀錄本就已載入，no-op）
  useEffect(() => {
    if (filterIds) void onNeedMonths(drill.indicatorId, col.months);
  }, [filterIds, drill.indicatorId, col.months, onNeedMonths]);
  const l1Units = useMemo(() => {
    if (l1Summary) {
      const ids = new Set(l1Summary.filter((c) => c.total > 0).map((c) => c.unitId));
      return [...ids].sort((a, b) => a.localeCompare(b, "zh-Hant"));
    }
    const recs = frec(recordsForIndex(recordIndex, drill.indicatorId, col.months, drill.scopeUnitId));
    return unitsForDrill(recs, col.months);
  }, [l1Summary, recordIndex, drill.indicatorId, drill.scopeUnitId, col]);
  const l1Cells = useMemo(() => {
    const map = new Map<string, CellValue>();
    for (const unitId of l1Units) {
      const pr = l1Summary
        ? passRateFromCells(l1Summary.filter((c) => c.unitId === unitId))
        : (() => {
            const recs = frec(recordsForIndex(recordIndex, drill.indicatorId, col.months, unitId));
            return filterIds && filterKind
              ? drill.mode === "unit"
                ? sectionUnitPassRateOf(recs, filterIds, th)
                : sectionPassRateOf(recs, filterIds, filterKind, th)
              : passRateOf(recs, th);
          })();
      map.set(unitId, {
        ...pr,
        title: pr.total === 0 ? "無資料" : `達閾值 ${pr.pass}／${pr.total} 人次`,
      });
    }
    return map;
  }, [recordIndex, drill.indicatorId, drill.mode, l1Units, l1Summary, col, th, filterIds, filterKind]);
  // 指標分析卡片下探：全期間欄（key "__all__"，多月）展開為逐月欄——
  // 列＝單位（人次模式為受審人員）、欄＝月份，格＝該指標該月審查結果，
  // 與組別分析矩陣同一呈現、只含該支指標。非全期間欄（矩陣格／曲線點）
  // 維持現行單欄 L1。
  const monthly = col.key === "__all__" && col.months.length > 1;
  // 人次模式列人員須有原始紀錄明細（封存月份無人員明細，缺了就補讀）
  useEffect(() => {
    if (monthly && drill.mode === "person") void onNeedMonths(drill.indicatorId, col.months);
  }, [monthly, drill.mode, drill.indicatorId, col.months, onNeedMonths]);
  // span 層級未審月份判定（與組別／單位矩陣 visibleColumns 同規則）
  const monthHasData = useCallback(
    (months: { year: number; month: number }[]) => {
      if (frec(recordsForIndex(recordIndex, drill.indicatorId, months, drill.scopeUnitId)).length > 0) return true;
      const cells = summaryCellsFor(drill.indicatorId, months, drill.scopeUnitId);
      return (cells ?? []).some((c) => c.total > 0);
    },
    [recordIndex, drill.indicatorId, drill.scopeUnitId, summaryCellsFor],
  );
  const visibleMonths = useMemo(
    () => (monthly && hideEmptyMonths ? visibleDrillMonths(col.months, capaSpans, monthHasData) : col.months),
    [monthly, hideEmptyMonths, col.months, capaSpans, monthHasData],
  );
  // 人次模式列：期間內受審人員（去重、按職編排序）
  const personRows = useMemo(() => {
    if (!monthly || drill.mode !== "person") return [];
    const recs = frec(recordsForIndex(recordIndex, drill.indicatorId, col.months, drill.scopeUnitId));
    return drillPersonRows(recs);
  }, [monthly, drill.mode, recordIndex, drill.indicatorId, drill.scopeUnitId, col.months]);

  /**
   * NQMIS 三項 (c)：個人資料查詢留痕——結果下鑽到「個人」時寫入一筆
   * personalDataQueryLogs（查詢人／對象／用途／IP／授權編號／狀態）。
   * 只記「看到特定人員審查結果」這一步，不記單位層級下鑽、不記全站讀取；
   * 寫入失敗不擋畫面；同一人同一月在同一視窗內只記一次。
   * 授權編號流程未定案，現行 authCode 為空、狀態記「未授權查閱」。
   */
  const { user } = useAuth();
  const loggedPersonKeysRef = useRef(new Set<string>());
  useEffect(() => {
    const empNo = drill.l2PersonEmpNo;
    if (!empNo || drill.mode !== "person") return;
    const month = drill.l2Months?.[0];
    const key = `${drill.indicatorId}|${empNo}|${month ? `${month.year}-${month.month}` : ""}`;
    if (loggedPersonKeysRef.current.has(key)) return;
    loggedPersonKeysRef.current.add(key);
    if (isDemoMode()) return;
    const actorId = user?.staffId ?? "";
    if (!actorId) return;
    const target = personRows.find((row) => row.empNo === empNo);
    void getClientIp().then((ip) => {
      logPersonalDataQuery({
        actor: actorId,
        actorName: user?.name ?? "",
        targetStaffId: empNo,
        targetName: target?.name ?? "",
        purpose: "結果下鑽（個人審查結果）",
        ip,
        authCode: "",
        source: "結果下鑽",
      });
    });
  }, [drill.l2PersonEmpNo, drill.mode, drill.indicatorId, drill.l2Months, personRows, user]);
  /**
   * 逐月格：口徑與組別分析矩陣 cellValue 一致——單位模式為該單位該月
   * 是否達閾值（unitPassRate，單一單位＝100%／0%）；人次模式為該單位／
   * 該人員該月合併人次率（passRateOf）。達標＝紀錄 rate ≥ 指標閾值
   * （逐筆優先用排程快照 thresholdAtSchedule），閾值 ≤0 不達標。
   * 分組／逐題篩選時沿用現行 L1 的 section 計分。
   */
  const monthCell = (
    unitId: string,
    month: { year: number; month: number },
    personEmpNo?: string,
  ): CellValue => {
    const months = [month];
    const recsAll = frec(recordsForIndex(recordIndex, drill.indicatorId, months, unitId));
    const recs = personEmpNo ? recsAll.filter((r) => r.personEmpNo === personEmpNo) : recsAll;
    const titleOf = (pr: PassRate, unitLabel: string) =>
      pr.total === 0 ? "無資料" : `達閾值 ${pr.pass}／${pr.total} ${unitLabel}`;
    if (filterIds && filterKind) {
      const pr =
        drill.mode === "unit"
          ? sectionUnitPassRateOf(recs, filterIds, th)
          : sectionPassRateOf(recs, filterIds, filterKind, th);
      return { ...pr, title: titleOf(pr, "人次") };
    }
    if (!personEmpNo) {
      const cells = summaryCellsFor(drill.indicatorId, months, unitId);
      if (cells) {
        const pr = drill.mode === "unit" ? unitPassRateFromCells(cells, th) : passRateFromCells(cells);
        return { ...pr, title: titleOf(pr, drill.mode === "unit" ? "單位" : "人次") };
      }
    }
    const pr = drill.mode === "unit" ? unitPassRate(recs, th) : passRateOf(recs, th);
    return { ...pr, title: titleOf(pr, drill.mode === "unit" ? "單位" : "人次") };
  };
  // 逐月表 CAPA 操作欄（單位模式才有；偵測仍以全期間 spans 計）
  const capaAction = (unitId: string) => {
    const trig = capaTriggers.get(unitId);
    if (!trig || capaCases == null) return null;
    const triggerKeys = new Set(trig.series.map((s) => s.ym));
    const open = capaCases.some((c) => c.unitCode === unitId && c.stage !== "正式結案" && c.stage !== "已撤案" && (c.periodKeys ?? []).some((k) => triggerKeys.has(k)));
    return open ? (
      <span className="muted-text">CAPA啟動中</span>
    ) : (
      <button type="button" className="text-button capa-start-link" onClick={() => startCapa(unitId)}>
        啟動CAPA
      </button>
    );
  };
  // v1.88.19：L1「審查月份」欄已移除（B：單月多月都不要；多月單月下探改走
  // 矩陣成績格 → 選月彈窗，v1.88.17 Q5=C 路徑）。
  // 連續未達標偵測（v1.88.18）：一個排程區間（span）算一次審查，不按月算；
  // 不論區間或單月，連續 need 次未達標就觸發；沒有審查資料的期不列入；
  // 期數取 CAPA 設定（指標覆寫優先，否則全院預設，預設 2）。選定期本身須有資料且為最新一期。
  // 分組／逐題／選項篩選下探時，觸發率與顯示格用同一篩選計分（section 計分），
  // 不再整欄停用——否則篩選下探的操作欄永遠空白。
  const capaTriggers = useMemo(() => {
    const map = new Map<string, CapaTrigger>();
    if (!capaSettings?.triggerEnabled || th <= 0) return map;
    const need = Math.max(1, capaSettings.indicatorOverrides[drill.indicatorId] ?? capaSettings.defaultTriggerPeriods);
    const rateOf = (months: { year: number; month: number }[], unitId: string): PassRate => {
      if (filterIds && filterKind) {
        const recs = frec(recordsForIndex(recordIndex, drill.indicatorId, months, unitId));
        return drill.mode === "unit"
          ? sectionUnitPassRateOf(recs, filterIds, th)
          : sectionPassRateOf(recs, filterIds, filterKind, th);
      }
      const cells = summaryCellsFor(drill.indicatorId, months, unitId);
      if (cells) return passRateFromCells(cells.filter((c) => c.unitId === unitId));
      return passRateOf(frec(recordsForIndex(recordIndex, drill.indicatorId, months, unitId)), th);
    };
    for (const unitId of l1Units) {
      const trig = detectCapaTrigger(
        capaSpans,
        (months) => rateOf(months, unitId),
        (m) => rateOf([m], unitId).total > 0,
        col.months,
        need,
        th,
      );
      if (trig) map.set(unitId, trig);
    }
    return map;
  }, [capaSettings, th, filterIds, filterKind, drill.indicatorId, drill.mode, capaSpans, col, l1Units, summaryCellsFor, recordIndex]);
  const startCapa = (unitId: string) => {
    const trig = capaTriggers.get(unitId);
    if (!trig) return;
    const fmt = (r: number) => (Number.isInteger(r) ? String(r) : r.toFixed(1));
    const lastItem = trig.series[trig.series.length - 1];
    window.dispatchEvent(new CustomEvent("capa:open", { detail: {
      indicatorId: drill.indicatorId,
      indicatorCode: ind?.code ?? "",
      indicatorName: ind?.name ?? "",
      threshold: th,
      period: lastItem.ym,
      periodKeys: trig.series.map((x) => x.ym),
      unitCode: unitId,
      unitName: unitNameOf.get(unitId) ?? "",
      rate: lastItem.rate,
      summary: `${trig.series.map((x) => `${x.label} ${fmt(x.rate)}%`).join("、")}，連續${trig.need}次審查皆未達閾值`,
      snapshots: trig.series.map((x) => ({ period: x.ym.replace("-", "/").replace(/\/(\d)$/, "/0$1"), rate: x.rate })),
    } }));
  };
  // L2 列：該單位該期間被審人員在各選項的審查結果（l2All 時為全部單位）
  const l2Active = drill.l2UnitId != null || drill.l2All === true;
  const l2Rows = useMemo(() => {
    if (!l2Active) return [];
    const recs = frec(recordsForIndex(
      recordIndex,
      drill.indicatorId,
      l2Months,
      drill.l2UnitId ?? drill.scopeUnitId,
    ));
    const rows = personOptionRows(recs, th);
    // 人次模式逐月格下探：L2 只看該人員該月
    const scoped = drill.l2PersonEmpNo
      ? rows.filter((row) => row.personEmpNo === drill.l2PersonEmpNo)
      : rows;
    // 選項篩選：只顯示答此選項的人員
    if (drill.optionLabel && drill.questionId) {
      return scoped.filter(
        (row) => row.answers.get(drill.questionId as string) === drill.optionLabel,
      );
    }
    return scoped;
  }, [recordIndex, drill.indicatorId, drill.l2UnitId, drill.scopeUnitId, l2Months, th, l2Active, drill.optionLabel, drill.questionId, drill.l2PersonEmpNo]);
  // L2 轉置（v1.27.1）：直向＝題目、橫向＝人員（職編/遮罩姓名，v1.40.2），中間＝審查結果
  const l2Matrix = useMemo(
    () =>
      ind
        ? transposePersonOptionRows(l2Rows, l2Questions)
        : { headers: [] as string[], bedNos: [] as string[], months: [] as string[], reviewDates: [] as string[], rows: [], rates: [] },
    [l2Rows, ind, l2Questions],
  );

  // L2 補充說明（v1.43.0）：每欄＝一筆紀錄，每筆彙整為一則（單則為備註
  // 原文、多則每則附題號），顯示於矩陣下方。
  const l2NoteGroups = useMemo(() => {
    if ((!drill.l2UnitId && !drill.l2All) || !ind) return [];
    return l2Rows
      .map((row, i) => {
        const text = mergeNoteParts(
          l2Questions.map((q, qi) => ({
            questionNo: qi + 1,
            note: row.notes.get(q.id) ?? "",
          })),
        );
        if (!text) return null;
        return {
          key: `${row.personEmpNo}-${row.year}-${row.month}-${i}`,
          label: l2Matrix.headers[i] ?? row.personEmpNo,
          monthLabel: fmtYm(row.year, row.month),
          reviewDate: fmtYmd(row.reviewDate ?? ""),
          bedNo: row.bedNo,
          text,
        };
      })
      .filter((g): g is NonNullable<typeof g> => g != null);
  }, [l2Rows, ind, drill.l2UnitId, drill.l2All, l2Matrix, l2Questions]);

  if (!ind) return null;
  const title = `${ind.code}・${ind.name}`;
  const l2UnitLabel = drill.l2UnitId
    ? `${drill.l2UnitId}・${unitNameOf.get(drill.l2UnitId) ?? ""}`
    : drill.scopeUnitId
      ? `${drill.scopeUnitId}・${unitNameOf.get(drill.scopeUnitId) ?? ""}`
      : "全部單位";
  return (
    <div
      className="reviewer-modal-backdrop"
      onClick={onClose}
    >
      <div
        className="reviewer-modal wide panel"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="reviewer-modal-head">
          <div>
            <h2>{title}</h2>
            <p>
              {l2Active
                ? `${drill.l2Months?.length === 1 ? fmtYm(drill.l2Months[0].year, drill.l2Months[0].month) : col.label}・${l2UnitLabel}・被審人員各選項結果${filterLabel ? `・${filterLabel}` : ""}`
                : monthly
                  ? `${col.label}・${drill.mode === "person" ? "各人員每月審查結果（點選格子看該人員審查結果）" : "各單位每月審查結果（點選格子看被審人員）"}${filterLabel ? `・${filterLabel}` : ""}`
                  : `${col.label}・各單位審查結果（點選格子看被審人員）${filterLabel ? `・${filterLabel}` : ""}`}
              {itemFilter !== AUDIT_ITEM_FILTER_ALL && `・審查項目：${auditItemFilterLabel ?? itemFilter}`}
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
        {!l2Active ? (
          monthly ? (
            <>
              <div className="drill-history-controls">
                <label className="check-row">
                  <input type="checkbox" checked={hideEmptyMonths} onChange={(event) => onToggleHideEmptyMonths(event.target.checked)} />
                  未審月份不顯示
                </label>
              </div>
              <div className="analysis-table-wrap">
                <table className="data-table analysis-matrix">
                  <thead>
                    <tr>
                      <th className="ind-col">{drill.mode === "person" ? "人員" : "單位"}</th>
                      {visibleMonths.map((m) => (
                        <th key={`${m.year}-${m.month}`} className="rate-col">{fmtYm(m.year, m.month)}</th>
                      ))}
                      {drill.mode === "unit" && <th className="rate-col">操作</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {drill.mode === "person" ? (
                      personRows.length === 0 ? (
                        <tr>
                          <td colSpan={1 + visibleMonths.length}>{historyBusy ? "讀取中…" : historyNote || "無資料"}</td>
                        </tr>
                      ) : (
                        personRows.map((person) => (
                          <tr key={person.empNo}>
                            <td className="ind-col">{staffLabel(person.empNo, person.name)}</td>
                            {visibleMonths.map((m) => {
                              const cell = monthCell(person.unitId, m, person.empNo);
                              const clickable = cell.rate != null;
                              const pick = () => onSelectPerson(person.unitId, person.empNo, m);
                              return (
                                <td
                                  key={`${m.year}-${m.month}`}
                                  className={`rate-cell${clickable ? " clickable" : ""}${cell.rate != null && th > 0 && cell.rate < th ? " below" : ""}`}
                                  title={clickable ? `${cell.title}（點選看該人員審查結果）` : cell.title}
                                  onClick={clickable ? pick : undefined}
                                  role={clickable ? "button" : undefined}
                                  tabIndex={clickable ? 0 : undefined}
                                  onKeyDown={clickable ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } } : undefined}
                                >
                                  {cell.total === 0 ? (cell.notCounted ? "不列計" : "—") : <RateCellBody cell={cell} extra={tempReviewOf?.([m], person.unitId) ?? false} />}
                                </td>
                              );
                            })}
                          </tr>
                        ))
                      )
                    ) : l1Units.length === 0 ? (
                      <tr>
                        <td colSpan={2 + visibleMonths.length}>{historyBusy ? "讀取中…" : historyNote || "無資料"}</td>
                      </tr>
                    ) : (
                      l1Units.map((unitId) => (
                        <tr key={unitId}>
                          <td className="ind-col">
                            {unitId === "" ? "NA" : `${unitId}・${unitNameOf.get(unitId) ?? ""}`}
                          </td>
                          {visibleMonths.map((m) => {
                            const cell = monthCell(unitId, m);
                            const clickable = cell.rate != null;
                            const pick = () => onSelectUnit(unitId, m);
                            return (
                              <td
                                key={`${m.year}-${m.month}`}
                                className={`rate-cell${clickable ? " clickable" : ""}${cell.rate != null && th > 0 && cell.rate < th ? " below" : ""}`}
                                title={clickable ? `${cell.title}（點選看被審人員）` : cell.title}
                                onClick={clickable ? pick : undefined}
                                role={clickable ? "button" : undefined}
                                tabIndex={clickable ? 0 : undefined}
                                onKeyDown={clickable ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } } : undefined}
                              >
                                {cell.total === 0 ? "—" : (
                                  <RateCellBody
                                    cell={cell}
                                    extra={tempReviewOf?.([m], unitId) ?? false}
                                    capa={(capaCases ?? []).find((c) => c.unitCode === unitId && c.stage !== "已撤案" && capaInColumn(c, [m]))}
                                  />
                                )}
                              </td>
                            );
                          })}
                          <td className="rate-cell">{capaAction(unitId)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
          <>
          <div className="drill-history-controls">
            <label className="check-row">
              <input type="checkbox" checked={showRecentResults} onChange={(event) => setShowRecentResults(event.target.checked)} />
              顯示近
              <select aria-label="顯示近幾次審查結果" value={recentResultCount} onChange={(event) => setRecentResultCount(Number(event.target.value))}>
                {Array.from({ length: 12 }, (_, index) => index + 1).map((count) => <option key={count} value={count}>{count}</option>)}
              </select>
              次的審查結果
            </label>
            {showRecentResults && (
              <span className="muted-text">
                {historyBusy ? "補讀歷史月份中…" : historyNote || "由舊到新排列，選定月份在最右；點格子可看該月被審人員。"}
              </span>
            )}
          </div>
          <div className="analysis-table-wrap">
            <table className="data-table analysis-matrix">
              <thead>
                <tr>
                  <th className="ind-col">單位</th>
                  {showRecentResults && historyMonths.map((month) => <th key={month.key} className="rate-col">{month.label}</th>)}
                  <th className="rate-col" style={showRecentResults ? { background: "#eef4ff" } : undefined}>{col.label}</th>
                  <th className="rate-col">操作</th>
                </tr>
              </thead>
              <tbody>
                {l1Units.length === 0 ? (
                  <tr>
                    <td colSpan={3 + (showRecentResults ? historyMonths.length : 0)}>{historyBusy ? "讀取中…" : historyNote || "無資料"}</td>
                  </tr>
                ) : (
                  l1Units.map((unitId) => {
                    const cell = l1Cells.get(unitId);
                    const clickable = cell != null && cell.rate != null;
                    return (
                      <tr key={unitId}>
                        <td className="ind-col">
                          {unitId === "" ? "NA" : `${unitId}・${unitNameOf.get(unitId) ?? ""}`}
                        </td>
                        {showRecentResults && historyMonths.map((month) => {
                          const recs = frec(recordsForIndex(recordIndex, drill.indicatorId, [{ year: month.year, month: month.month }], unitId));
                          // 與選定月相同的內容：套用同一分組／題目篩選與閾值
                          const hp = filterIds && filterKind
                            ? drill.mode === "unit"
                              ? sectionUnitPassRateOf(recs, filterIds, th)
                              : sectionPassRateOf(recs, filterIds, filterKind, th)
                            : passRateOf(recs, th);
                          const hCell: CellValue = { ...hp, title: hp.total === 0 ? "無資料" : `達閾值 ${hp.pass}／${hp.total} 人次` };
                          const hClickable = hp.rate != null;
                          const pick = () => onSelectUnit(unitId, { year: month.year, month: month.month });
                          return (
                            <td
                              key={month.key}
                              className={`rate-cell${hClickable ? " clickable" : ""}${hp.rate != null && th > 0 && hp.rate < th ? " below" : ""}`}
                              title={hClickable ? `${hCell.title}（點選看被審人員）` : hCell.title}
                              onClick={hClickable ? pick : undefined}
                              role={hClickable ? "button" : undefined}
                              tabIndex={hClickable ? 0 : undefined}
                              onKeyDown={hClickable ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } } : undefined}
                            >
                              {hp.total === 0 ? (hp.notCounted ? "不列計" : "—") : <RateCellBody cell={hCell} extra={tempReviewOf?.([{ year: month.year, month: month.month }], unitId) ?? false} />}
                            </td>
                          );
                        })}
                        <td
                          className={`rate-cell${clickable ? " clickable" : ""}${cell?.rate != null && th > 0 && cell.rate < th ? " below" : ""}`}
                          title={
                            clickable
                              ? `${cell.title}（點選看被審人員）`
                              : (cell?.title ?? "無資料")
                          }
                          onClick={
                            clickable ? () => onSelectUnit(unitId) : undefined
                          }
                          role={clickable ? "button" : undefined}
                          tabIndex={clickable ? 0 : undefined}
                          onKeyDown={
                            clickable
                              ? (e) => {
                                  if (e.key === "Enter" || e.key === " ") {
                                    e.preventDefault();
                                    onSelectUnit(unitId);
                                  }
                                }
                              : undefined
                          }
                        >
                          {cell ? (
                            <RateCellBody
                              cell={cell}
                              extra={tempReviewOf?.(col.months, unitId) ?? false}
                              capa={(capaCases ?? []).find((c) => c.unitCode === unitId && c.stage !== "已撤案" && capaInColumn(c, col.months))}
                            />
                          ) : "—"}
                        </td>
                        <td className="rate-cell">
                          {(() => {
                            const trig = capaTriggers.get(unitId);
                            if (!trig || capaCases == null) return null;
                            // 已啟動：同一指標、同一單位已有未結案／未撤案案件，
                            // 且案件期別與本次連續未達標的期別重疊（其他期別的舊案不擋新案）。
                            const triggerKeys = new Set(trig.series.map((s) => s.ym));
                            const open = capaCases.some((c) => c.unitCode === unitId && c.stage !== "正式結案" && c.stage !== "已撤案" && (c.periodKeys ?? []).some((k) => triggerKeys.has(k)));
                            return open ? (
                              <span className="muted-text">CAPA啟動中</span>
                            ) : (
                              <button type="button" className="text-button capa-start-link" onClick={() => startCapa(unitId)}>
                                啟動CAPA
                              </button>
                            );
                          })()}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          </>
          )
        ) : (
          <>
            <div className="drill-back">
              <button
                type="button"
                className="button button-ghost button-sm"
                onClick={onBackToL1}
              >
                <ChevronLeft size={15} /> {drill.l2PersonEmpNo ? "返回人員列表" : "返回單位列表"}
              </button>
            </div>
            {l2Rows.length === 0 ? (
              <EmptyState title={historyBusy ? "讀取原始紀錄中…" : "無資料"} description={historyBusy ? "正在讀取該單位被審人員的原始紀錄。" : historyNote || "該單位該期間尚無審查紀錄。"} />
            ) : (
              <>
                <div className="analysis-table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>題目</th>
                      {l2Matrix.headers.map((h, i) => (
                        <th
                          key={`${l2Rows[i].personEmpNo}-${l2Rows[i].year}-${l2Rows[i].month}-${i}`}
                        >
                          <div>{h}</div>
                          <div>{l2Matrix.bedNos[i] ?? ""}</div>
                          <div>{l2Matrix.months[i] ?? ""}</div>
                          <div>審查日 {l2Matrix.reviewDates[i] ?? "—"}</div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {l2Matrix.rows.map((qr, qi) => (
                      <tr key={qr.questionId}>
                        <td>
                          {qi + 1}. {qr.itemText}
                        </td>
                        {qr.values.map((v, i) => (
                          <td
                            key={i}
                            className={v.trim() === "否" ? "drill-option-no" : undefined}
                          >
                            {v}
                          </td>
                        ))}
                      </tr>
                    ))}
                    <tr>
                      <td>正確率</td>
                      {l2Matrix.rates.map((r, i) => (
                        <td
                          key={i}
                          className={`drill-person-rate${r.rate != null && th > 0 && r.rate < th ? " below" : r.passing ? " pass" : ""}`}
                          title={r.passing ? "達閾值" : "未達閾值"}
                        >
                          {fmtRate(r.rate)}
                          {r.passing ? " ✓" : ""}
                        </td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
              {l2NoteGroups.length > 0 && (
                <section className="supp-notes">
                  <SectionTitle
                    title="補充說明"
                    note="審查員備註未通過原因；每筆紀錄彙整為一則，只列有填寫備註的紀錄。"
                  />
                  {l2NoteGroups.map((g) => (
                    <div key={g.key} className="supp-notes-group">
                      <p className="supp-notes-person">
                        {g.label}・{g.monthLabel}・審查日 {g.reviewDate}
                        {g.bedNo ? `・床號 ${g.bedNo}` : ""}
                      </p>
                      <p className="supp-note-text">{g.text}</p>
                    </div>
                  ))}
                </section>
              )}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
