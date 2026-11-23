import { useMemo } from "react";
import { recordsForIndex } from "../../../lib/resultsMatrix";
import { firstMonthLabel, type RowSpan } from "../../../lib/analysisSpans";
import { unitPeriodPassRateFromCells, passRateFromCells, cellsInMonths, unitPassRateFromCells, columnThresholdFromCells, unitScoringRowsFromCells, personScoringRowsFromCells, questionSummariesFromCells, passRateFromCellsForBreakdown, unitPassRateFromCellsForBreakdown, unitPeriodPassRateFromCellsForBreakdown } from "../../../lib/reviewSummary";
import { columnTempNote } from "../../../lib/tempChartNote";
import { formatPassRate, optionDetailRows, unitPeriodPassRate, passRateOf, unitPassRate, recordsInMonths, type PassRate, columnThresholdOf, unitScoringBreakdownRows, personScoringBreakdownRows, questionErrorRowsFromSummaries, questionErrorRows, collectConsolidatedRecordNotes, separateOptsFromIndicator, isSeparateScoringRowKey, AUDIT_ITEM_FILTER_ALL } from "../../../lib/analysisRates";
import type { ResultsCtx } from "./useResultsCtx";

export function useResultsAnalysis(prev: ResultsCtx) {
  const { selIndicator, selUnitI, recordIndex, allMonths, indOf, hybridByInd, spansForIndicator, visibleColumns, archiveCtx, appliedColumns, tempTaskIds, tempTaskKeys, drill, capaSpansForIndicator, indUnit, errorUnit, errorUnitCode, auditItemFilters, auditItemOptsFor, auditItemOptionsFor, auditItemFilterFor, auditItemFilterLabelFor, filterRecordsByAuditItem } = prev;

  /** v1.88.33 Q3：指標模式選了單位時，摘要／曲線／細項皆只看該單位（"all"＝全部）。 */
  const indUnitCode = selUnitI === "all" ? undefined : selUnitI === "NA" ? "" : selUnitI;
  // 指標分析：所選期間內有使用該指標審查的人員、單位皆列入
  const indRecs = useMemo(() => {
    if (!selIndicator) return [];
    // A3：查表取該指標全部期間的紀錄。
    const recs = recordsForIndex(recordIndex, selIndicator, allMonths);
    return indUnitCode === undefined
      ? recs
      : recs.filter((r) => r.unitId === indUnitCode);
  }, [recordIndex, selIndicator, allMonths, indUnitCode]);
  const indSel = indOf.get(selIndicator);
  const hybridCellsRaw = (selIndicator ? hybridByInd.get(selIndicator) : undefined) ?? null;
  const hybridCells =
    hybridCellsRaw && indUnitCode !== undefined
      ? hybridCellsRaw.filter((c) => c.unitId === indUnitCode)
      : hybridCellsRaw;
  /** 指標分析頁籤該指標的合併格（曲線圖一點一格、unit-period 計分用；與矩陣列同 spans）。 */
  const indSpans = useMemo<RowSpan[]>(
    () =>
      selIndicator
        ? spansForIndicator(
            selIndicator,
            visibleColumns.flatMap((c) => c.months),
            undefined,
          )
        : [],
    // spansForIndicator 為當次 render 的閉包；deps 列其全部反應式輸入。
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      selIndicator,
      visibleColumns,
      archiveCtx,
      appliedColumns,
      recordIndex,
      tempTaskIds,
      tempTaskKeys,
      hybridByInd,
    ],
  );
  /** 下探 CAPA 偵測用 spans（v1.88.18）：一個區間算一次審查，加審歸併原區間。 */
  const drillCapaSpans = useMemo<RowSpan[]>(
    () =>
      drill
        ? capaSpansForIndicator(
            drill.indicatorId,
            visibleColumns.flatMap((c) => c.months),
          )
        : [],
    // capaSpansForIndicator 為當次 render 的閉包；deps 列其全部反應式輸入。
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      drill,
      visibleColumns,
      archiveCtx,
      appliedColumns,
      recordIndex,
      tempTaskIds,
      tempTaskKeys,
      hybridByInd,
    ],
  );
  const indSummary = useMemo(() => {
    if (!indSel) return null;
    const th = indSel.threshold;
    // 審查項目分開統計（2026-11-23）：該指標的切換狀態（"all"＝全部）。
    const itemFilter = auditItemFilterFor(selIndicator);
    const itemFiltered = itemFilter !== AUDIT_ITEM_FILTER_ALL;
    const itemLabel = auditItemFilterLabelFor(selIndicator);
    if (hybridCells) {
      const cells = hybridCells;
      const unitPr = itemFiltered
        ? unitPeriodPassRateFromCellsForBreakdown(cells, indSpans, th, "auditItem", itemFilter)
        : unitPeriodPassRateFromCells(cells, indSpans, th);
      const merged = itemFiltered
        ? passRateFromCellsForBreakdown(cells, "auditItem", itemFilter)
        : passRateFromCells(cells);
      const perColumn = indSpans.map((column) => {
        const cs = cellsInMonths(cells, column.months);
        return {
          column,
          cs,
          pr: itemFiltered
            ? indUnit === "unit"
              ? unitPassRateFromCellsForBreakdown(cs, th, "auditItem", itemFilter)
              : passRateFromCellsForBreakdown(cs, "auditItem", itemFilter)
            : indUnit === "unit" ? unitPassRateFromCells(cs, th) : passRateFromCells(cs),
        };
      });
      const pts = perColumn.filter((point) => point.pr.rate != null);
      const chartNotes = pts.map((point) =>
        columnTempNote(
          point.cs.map((c) => ({ indicatorId: indSel.id, year: c.year, month: c.month, unitId: c.unitId })),
          tempTaskKeys,
          point.column.months.length,
        ),
      );
      // 新模板 2026-11-22：「否／無病人使用」算已審查件數（total），不計入計分（merged）
      const reviewedTotal = itemFiltered
        ? cells.reduce(
            (n, c) => n + (c.separate?.auditItem?.[itemFilter]?.reviewed ?? 0),
            0,
          )
        : cells.reduce(
            (n, c) => n + (c.reviewedTotal ?? c.total),
            0,
          );
      // 封存 v2：格子自帶受審者分開計分拆分；舊版（v1）摘要無拆分，
      // 分開計分列需重新封存或載入原始紀錄。
      const hasSeparateInCells = cells.some(
        (c) =>
          (c.separate && Object.keys(c.separate.reviewee).length > 0) ||
          (c.separate && Object.keys(c.separate.auditItem).length > 0),
      );
      const separate = separateOptsFromIndicator(indSel);
      return {
        unitCount: new Set(cells.map((c) => c.unitId)).size,
        total: reviewedTotal,
        unitPr,
        personPr: merged,
        ownPersonPr: merged,
        ownTotal: reviewedTotal,
        chartValues: pts.map((point) => point.pr.rate as number),
        // v1.88.45：曲線一個區間一個點，X 軸標籤為區間第一個月。
        chartLabels: pts.map((point) => firstMonthLabel(point.column)),
        chartTips: pts.map((point, i) => `${point.column.label}${chartNotes[i] ?? ""}：${formatPassRate(point.pr, true)}`),
        chartNotes,
        chartThresholds: pts.map((point) =>
          indUnit === "person" ? columnThresholdFromCells(point.cs, th) : th > 0 ? th : null,
        ),
        chartCols: pts.map((point) => point.column),
        optionRows: [] as ReturnType<typeof optionDetailRows>,
        // 審查項目已篩選時，封存格無法把分組／分開計分列與項目交叉，
        // 計分明細只留總列（該項目的統計），其餘列需載入原始紀錄。
        scoringRowsItemFiltered: itemFiltered,
        separateRowsUnavailable: itemFiltered
          ? true
          : Boolean(separate) && !hasSeparateInCells,
        scoringRows: itemFiltered
          ? [{ key: "indicator-total", label: "", yes: merged.pass, valid: merged.total, rate: merged.rate, isTotal: true, ...(merged.notCounted ? { notCounted: true as const } : {}) }]
          : !indSel.groupScoring
            ? []
            : indUnit === "unit"
              ? unitScoringRowsFromCells(cells, indSel.questions, indSpans, th, separate)
              : personScoringRowsFromCells(cells, indSel.questions, separate),
        auditItemOpts: auditItemOptsFor(selIndicator),
        auditItemOptions: auditItemOptionsFor(selIndicator),
        auditItemFilter: itemFilter,
        auditItemFilterLabel: itemLabel,
      };
    }
    // 逐筆路徑：先以所選審查項目過濾紀錄，摘要／曲線／計分明細／選項明細皆為該項目統計。
    const filteredRecs = filterRecordsByAuditItem(indRecs, selIndicator);
    const unitIds = new Set(filteredRecs.map((record) => record.unitId));
    const unitPr = unitPeriodPassRate(filteredRecs, indSpans, th);
    const merged = passRateOf(filteredRecs, th);
    const perColumn =
      indUnit === "unit"
        ? indSpans.map((column) => ({ column, pr: unitPassRate(recordsInMonths(filteredRecs, column.months), th) }))
        : indSpans.map((column) => ({ column, pr: passRateOf(recordsInMonths(filteredRecs, column.months), th) }));
    const pts = perColumn.filter(
      (point): point is { column: RowSpan; pr: PassRate } & { pr: { rate: number } } => point.pr.rate != null,
    );
    const optionRows = optionDetailRows(filteredRecs, indSel.questions);
    // 分開計分（2026-11-22）：分組計分關時也顯示（總列＋各組列）；分組計分
    // 開時總列＋分組列＋分開計分列並存。
    const separate = separateOptsFromIndicator(indSel);
    const allScoringRows =
      indUnit === "unit"
        ? unitScoringBreakdownRows(filteredRecs, indSel.questions, indSpans, th, separate)
        : personScoringBreakdownRows(filteredRecs, indSel.questions, th, separate);
    const scoringRows = indSel.groupScoring
      ? allScoringRows
      : allScoringRows.filter(
          (row) => row.isTotal || isSeparateScoringRowKey(row.key),
        );
    // v1.59.0：曲線圖加審標註（與 chartSeries 同一判別：該欄紀錄對上加審任務月鍵）
    const chartNotes = pts.map((point) =>
      columnTempNote(
        recordsInMonths(filteredRecs, point.column.months),
        tempTaskKeys,
        point.column.months.length,
      ),
    );
    return {
      unitCount: unitIds.size, total: filteredRecs.length, unitPr, personPr: merged,
      // v1.44.0：結果分析不再讀預存摘要；明細只含本人單位範圍，不提供全院彙總。
      ownPersonPr: merged, ownTotal: filteredRecs.length,
      chartValues: pts.map((point) => point.pr.rate as number),
      // v1.88.45：曲線一個區間一個點，X 軸標籤為區間第一個月。
      chartLabels: pts.map((point) => firstMonthLabel(point.column)),
      chartTips: pts.map((point, i) => `${point.column.label}${chartNotes[i] ?? ""}：${formatPassRate(point.pr, true)}`),
      chartNotes,
      chartThresholds: pts.map((point) =>
        indUnit === "person"
          ? columnThresholdOf(recordsInMonths(filteredRecs, point.column.months), th)
          : th > 0 ? th : null,
      ),
      chartCols: pts.map((point) => point.column),
      optionRows,
      // 分組計分只在指標開啟 groupScoring 時顯示（v1.44.0）；分開計分列
      // 不受 groupScoring 影響（見上方 scoringRows 計算）。
      scoringRows,
      // 逐筆路徑一定有原始紀錄，分開計分列可直接算出。
      separateRowsUnavailable: false,
      scoringRowsItemFiltered: false,
      auditItemOpts: auditItemOptsFor(selIndicator),
      auditItemOptions: auditItemOptionsFor(selIndicator),
      auditItemFilter: itemFilter,
      auditItemFilterLabel: itemLabel,
    };
  }, [indRecs, indSel, indUnit, indSpans, tempTaskKeys, hybridCells, auditItemFilters]);

  // 審查項目分開統計：錯誤題目分析也依所選項目過濾（封存路徑無原始紀錄時
  // 仍為全部；逐筆路徑以過濾後紀錄計算）。
  const errorAnalysisRows = hybridCells
    ? questionErrorRowsFromSummaries(
        questionSummariesFromCells(
          errorUnit === "all" ? hybridCells : hybridCells.filter((c) => c.unitId === errorUnitCode),
        ),
      )
    : questionErrorRows(
        filterRecordsByAuditItem(
          errorUnit === "all"
            ? indRecs
            : indRecs.filter((record) => record.unitId === errorUnitCode),
          selIndicator ?? "",
        ),
      );

  /**
   * 指標分析補充說明（v1.43.0）：取即時明細（indRecs）中有備註的紀錄，
   * 每筆彙整為一則（單則為備註原文、多則每則附題號）。只收有備註者。
   */
  const indNotes = useMemo(() => {
    if (!indSel || hybridCells) return [];
    const source = filterRecordsByAuditItem(
      errorUnit === "all"
        ? indRecs
        : indRecs.filter((record) => record.unitId === errorUnitCode),
      selIndicator ?? "",
    );
    return collectConsolidatedRecordNotes(source, indSel.questions);
  }, [indRecs, indSel, errorUnit, errorUnitCode, hybridCells, auditItemFilters]);

  return {
    indSel,
    indSummary,
    errorAnalysisRows,
    indNotes,
    drillCapaSpans,
    indUnitCode,
  };
}

export type ResultsView = ResultsCtx & ReturnType<typeof useResultsAnalysis>;
