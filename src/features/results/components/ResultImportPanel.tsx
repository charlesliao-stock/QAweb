import { type ResultImportRowResult, type PendingPersonItem, type StaffEntry, pendingFieldLabel, filterImportIndicators, importIndicatorEmptyHint, resultTemplateRows, parseResultSheet, validateResultSheet, importIdentityDocId, buildNotImportedList } from "../../../lib/import";
import type { IndicatorOpt } from "../model/types";
import { useState, useRef, useEffect, useMemo } from "react";
import { loadRefCollection } from "../../../lib/refLoad";
import { downloadTemplate, readSheetFile } from "../../../lib/sheetFile";
import { getFirebaseDb } from "../../../lib/firebase";
import { getDoc, doc, writeBatch, collection, serverTimestamp } from "../../../lib/db";
import { toErrorMessage } from "../../../lib/errors";
import { computeOptionSetScore } from "../../../lib/reviewRecords";
import { logAudit } from "../../../lib/audit";
import { SectionTitle, FormSelect } from "../../../components/ui";
import { ChevronDown, Download, Upload } from "lucide-react";
import { staffLabel, maskName } from "../../../lib/mask";

/* ================= 品管審查結果匯入（v1.21.0 邏輯原樣搬入頁籤） ================= */

/**
 * 匯入預覽列（v1.47.0）：選檔後先預覽、不直接寫入；硬錯誤列不能匯入，
 * 軟錯誤列由匯入者逐列勾選「仍要匯入」才寫入。
 */
export interface ImportPreviewRow {
  lineNo: number;
  unitCode: string;
  monthRaw: string;
  reviewerId: string;
  personEmpNo: string;
  /** 審查員／受審人員姓名（2026-11-23 寬鬆放行用）：反查成功為人員檔
   * 姓名，姓名輸入查無／重複／不符為匯入姓名原文，職編直填為 "" */
  reviewerName: string;
  personName: string;
  /** 審核項目（v1.48.0）：該列的值，無此欄為 "" */
  auditItem: string;
  /** 受審者類別（分開計分 2026-11-22）：該列的值，無此欄為 "" */
  reviewedPersonType: string;
  /** 是否可進行審查（2026-11-22）：true＝「是，可審」、false＝
   * 「否/無病人使用」；無此欄或開關關時為 null */
  reviewable: boolean | null;
  errors: string[];
  softErrors: string[];
  /** 該列將覆寫既有同一身分紀錄（指標＋單位＋年＋月＋受審人職編＋審核項目＋受審者類別） */
  willOverwrite: boolean;
  /** 軟錯誤列是否仍要匯入（預設不勾） */
  forceImport: boolean;
  values: NonNullable<ResultImportRowResult["values"]> | null;
}

/**
 * 各指標審查結果匯入：選組別→選指標（只列啟用）→選檔匯入。
 * 範本依所選指標審查表題目即時產生（前 6 欄固定＋每題一欄）。
 * 預檢：指標代號與題數不符即整檔中止；逐列未填忽略、非法值該列跳過。
 * 每列寫一筆 reviewRecord（source="import"，不自動建 reviewTasks），
 * 計入審核進度（unitId／year／month 參與進度計算）。
 * v1.47.0：選檔後先顯示預覽／錯誤清單，按「確認匯入」才寫入；去重鍵
 * 改為身分鍵（指標＋單位＋年＋月＋受審人職編），重複即覆寫。
 * v1.48.0：指標有設審核項目時，範本與檔案多一欄「審核項目」（床號之後、
 * 第 7 欄），必填且須為清單內的值；去重身分鍵納入審核項目。
 * 分開計分（2026-11-22）：指標開非護理師時，範本與檔案在床號之後多一
 * 欄「受審者類別」（審核項目欄在其後），必填且須為「護理師」或清單內的
 * 類別；匯入寫入 reviewedPersonType，去重身分鍵納入受審者類別。
 * 是否可進行審查（2026-11-22）：指標開該開關時，範本與檔案在受審者
 * 類別／審核項目欄之後、第一題之前多一欄「是否可進行審查」，必填且須
 * 為「是，可審」或「否/無病人使用」；選「否」時題目可全空、計已審查
 * 件數、不計分；匯入寫入 reviewable。去重身分鍵不納入該欄：同一指標、
 * 同月、一人只能被審一次。
 */
export function ResultImportPanel({
  indicators,
  indicatorsLoaded,
  user,
  onAction,
  onDone,
}: {
  indicators: IndicatorOpt[];
  /** 指標參考資料是否已載入完成（v1.43.1：未完成前不顯示下拉為空的診斷提示）。 */
  indicatorsLoaded: boolean;
  user: { staffId: string; name: string } | null;
  onAction: (m: string) => void;
  onDone: (years: number[]) => void;
}) {
  const [groups, setGroups] = useState<{ id: string; name: string }[]>([]);
  const [unitCodes, setUnitCodes] = useState<Set<string>>(new Set());
  const [staffMap, setStaffMap] = useState<Map<string, string>>(new Map());
  /** 姓名反查用人員清單（v1.88.46）：職編＋全名＋單位＋職稱 */
  const [staffList, setStaffList] = useState<StaffEntry[]>([]);
  const [staffLoaded, setStaffLoaded] = useState(false);
  const [selGroup, setSelGroup] = useState("");
  const [selIndicatorId, setSelIndicatorId] = useState("");
  const [summary, setSummary] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  /** 匯入預覽（v1.47.0）：選檔後先預覽，按「確認匯入」才寫入 */
  const [preview, setPreview] = useState<ImportPreviewRow[] | null>(null);
  /** 待處理清單（v1.88.46）：姓名無法反查的列，管理員補填後重匯；
   * 確認匯入後仍保留（只在重選檔案／切換組別指標／手動清除時清空） */
  const [pendingList, setPendingList] = useState<PendingPersonItem[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  /** 不匯入清單（2026-11-22）：由預覽列即時衍生，軟錯誤列勾選「仍要
   * 匯入」後即自清單移除；確認匯入完成後預覽清空，清單隨之消失。 */
  const notImportedList = useMemo(
    () => (preview ? buildNotImportedList(preview) : []),
    [preview],
  );

  useEffect(() => {
    (async () => {
      try {
        const [gSnap, uSnap, sSnap] = await Promise.all([
          loadRefCollection("groups"),
          loadRefCollection("units"),
          loadRefCollection("users"),
        ]);
        setGroups(
          gSnap.docs
            .map((d) => ({
              id: d.id,
              name:
                typeof d.data().name === "string" ? d.data().name : d.id,
            }))
            .sort((a, b) => a.name.localeCompare(b.name, "zh-Hant")),
        );
        setUnitCodes(new Set(uSnap.docs.map((d) => d.id)));
        const sm = new Map<string, string>();
        const sl: StaffEntry[] = [];
        sSnap.docs.forEach((d) => {
          const data = d.data();
          const name = data.name;
          const nameStr = typeof name === "string" ? name : d.id;
          sm.set(d.id, nameStr);
          const titleRaw = data.title;
          const titleIdRaw = data.titleId;
          sl.push({
            id: d.id,
            name: nameStr,
            unitCode:
              typeof data.unitCode === "string" ? data.unitCode : "",
            title:
              typeof titleRaw === "string"
                ? titleRaw
                : typeof titleIdRaw === "string"
                  ? titleIdRaw
                  : "",
          });
        });
        setStaffMap(sm);
        setStaffList(sl);
        setStaffLoaded(true);
      } catch {
        setStaffLoaded(false);
      }
    })();
  }, []);

  // v1.43.1：指標下拉只列啟用指標、依所選組別過濾（純函式在 lib/import，
  // 單測覆蓋）。為空時顯示診斷提示而非靜默空白——原因只可能是資料面。
  const enabledByGroup = useMemo(
    () => filterImportIndicators(indicators, selGroup),
    [indicators, selGroup],
  );
  const indicatorHint = indicatorsLoaded
    ? importIndicatorEmptyHint(
        indicators,
        selGroup,
        // 分開計分（2026-11-22）：範圍內有未啟用且審核表題目為空的指標
        // 時，下拉為空的提示明確寫「審核表未建立完成」。
        indicators.some(
          (i) =>
            i.status !== "啟用" &&
            (!selGroup || i.groupId === selGroup) &&
            i.questions.length === 0,
        ),
      )
    : null;
  const selInd = indicators.find((i) => i.id === selIndicatorId) ?? null;

  function handleGroupChange(groupId: string) {
    setSelGroup(groupId);
    setSelIndicatorId("");
    setSummary(null);
    setErrors([]);
    setPreview(null);
    setPendingList([]);
  }

  function handleIndicatorChange(id: string) {
    setSelIndicatorId(id);
    setSummary(null);
    setErrors([]);
    setPreview(null);
    setPendingList([]);
  }

  /** 待處理清單下載（v1.88.46）：每位候選人一列，管理員可逐列確認職編後
   * 修正檔案重新匯入；候選姓名以遮罩顯示，職編／單位／職稱供辨認。 */
  function downloadPendingList() {
    if (pendingList.length === 0 || !selInd) return;
    const rows: string[][] = [
      ["列號", "欄位", "匯入內容", "原因", "候選職編", "候選姓名", "單位", "職稱"],
    ];
    for (const p of pendingList) {
      const reason =
        p.reason === "not-found"
          ? "查無此人"
          : p.reason === "ambiguous"
            ? "姓名重複"
            : "姓名與職編不符";
      if (p.candidates.length === 0) {
        rows.push([
          String(p.lineNo),
          pendingFieldLabel(p.field),
          p.rawValue,
          reason,
          "",
          "",
          "",
          "",
        ]);
      } else {
        for (const c of p.candidates) {
          rows.push([
            String(p.lineNo),
            pendingFieldLabel(p.field),
            p.rawValue,
            reason,
            c.id,
            maskName(c.name),
            c.unitCode,
            c.title,
          ]);
        }
      }
    }
    void downloadTemplate(
      rows,
      "待處理清單",
      `${selInd.code}_審查結果待處理清單`,
    ).then((fmt) => {
      if (fmt === "csv") onAction("Excel 元件載入失敗，已改下載 CSV 待處理清單");
    });
  }

  function downloadCurrentTemplate() {
    if (!selInd) return;
    // v1.28 階段 5：downloadTemplate 為 async；xlsx 元件載入失敗時退回 CSV，提示使用者
    void downloadTemplate(
      resultTemplateRows(
        selInd.code,
        selInd.questions.map((q) => q.itemText),
        selInd.auditItems,
        // 分開計分（2026-11-22）：受審者類別欄只在開非護理師時加。
        selInd.includeNonNurseReviewee ? selInd.nonNurseRevieweeOptions : [],
        // 是否可進行審查（2026-11-22）：該欄只在開該開關時加。
        selInd.showReviewable,
      ),
      "審查結果",
      `${selInd.code}_審查結果範本`,
    ).then((fmt) => {
      if (fmt === "csv") onAction("Excel 元件載入失敗，已改下載 CSV 範本");
    });
  }

  /** v1.47.0 預覽階段：選檔後先驗證、顯示預覽／錯誤清單，不直接寫入。 */
  async function handleImport(file: File) {
    if (!selInd || !user) return;
    setSummary(null);
    setErrors([]);
    setPreview(null);
    setPendingList([]);
    setBusy(true);
    try {
      const sheet = await readSheetFile(file);
      const { headerErrors, hasAuditItemColumn, hasRevieweeColumn, hasReviewableColumn, data } = parseResultSheet(
        sheet,
        {
          questionTitles: selInd.questions.map((q) => q.itemText),
          auditItems: selInd.auditItems,
          // 分開計分（2026-11-22）：受審者類別欄只在開非護理師時認列。
          revieweeOptions: selInd.includeNonNurseReviewee
            ? selInd.nonNurseRevieweeOptions
            : [],
          // 是否可進行審查（2026-11-22）：該欄只在開該開關時認列。
          showReviewable: selInd.showReviewable,
        },
      );
      if (headerErrors.length > 0) {
        setErrors(headerErrors);
        onAction("審查結果匯入失敗：標題列不符，請下載範本對照");
        return;
      }
      if (data.length === 0) {
        setErrors(["檔案內無資料列"]);
        return;
      }
      const { fileErrors, rows } = validateResultSheet(data, {
        code: selInd.code,
        questionCount: selInd.questions.length,
        unitHas: (c) => unitCodes.has(c),
        staffHas: (id) => staffMap.has(id),
        staffLoaded,
        auditItems: selInd.auditItems,
        hasAuditItemColumn,
        // 分開計分（2026-11-22）：受審者類別欄只在開非護理師時必填。
        revieweeOptions: selInd.includeNonNurseReviewee
          ? selInd.nonNurseRevieweeOptions
          : [],
        hasRevieweeColumn,
        // 是否可進行審查（2026-11-22）：該欄只在開該開關時必填。
        showReviewable: selInd.showReviewable,
        hasReviewableColumn,
        staffList,
      });
      if (fileErrors.length > 0) {
        setErrors(fileErrors);
        onAction("審查結果匯入中止：預檢不符（指標代號或題數）");
        return;
      }
      // v1.88.46：姓名無法反查的列彙整為待處理清單（其餘列照常預覽／匯入）
      setPendingList(rows.flatMap((r) => r.pending ?? []));
      // 覆寫預查：身分鍵（指標＋單位＋年＋月＋受審人職編＋審核項目，
      // v1.48.0 納入審核項目；分開計分 2026-11-22 納入受審者類別；
      // 空值時與 v1.47.0 相同）已存在即覆寫；
      // 同一檔案內重複身分者，後者亦覆寫前者。
      const db = getFirebaseDb();
      const seenIds = new Set<string>();
      const previewRows: ImportPreviewRow[] = await Promise.all(
        rows.map(async (r) => {
          let willOverwrite = false;
          if (r.values) {
            const docId = importIdentityDocId({
              indicatorId: selInd.id,
              unitCode: r.values.unitCode,
              year: r.values.year,
              month: r.values.month,
              personEmpNo: r.values.personEmpNo,
              auditItem: r.values.auditItem,
              reviewedPersonType: r.values.reviewedPersonType,
            });
            if (seenIds.has(docId)) {
              willOverwrite = true;
            } else {
              seenIds.add(docId);
              try {
                const snap = await getDoc(doc(db, "reviewRecords", docId));
                willOverwrite = snap.exists();
              } catch {
                willOverwrite = false;
              }
            }
          }
          return {
            lineNo: r.lineNo,
            unitCode: r.unitCode,
            monthRaw: r.monthRaw,
            reviewerId: r.reviewerId,
            personEmpNo: r.personEmpNo,
            reviewerName: r.reviewerName ?? "",
            personName: r.personName ?? "",
            auditItem: r.auditItem,
            reviewedPersonType: r.reviewedPersonType,
            reviewable: r.reviewable,
            errors: r.errors,
            softErrors: r.softErrors,
            willOverwrite,
            forceImport: false,
            values: r.values,
          };
        }),
      );
      setPreview(previewRows);
      const writable = previewRows.filter(
        (r) => r.values && r.errors.length === 0,
      ).length;
      const badCount = previewRows.filter(
        (r) => r.errors.length > 0,
      ).length;
      const overwriteCount = previewRows.filter(
        (r) => r.values && r.errors.length === 0 && r.willOverwrite,
      ).length;
      const pendingItems = rows.flatMap((r) => r.pending ?? []);
      const notImportedRowCount = previewRows.filter(
        (r) => r.errors.length > 0 || r.softErrors.length > 0,
      ).length;
      setSummary(
        `預覽：共 ${previewRows.length} 列，可匯入 ${writable} 列、錯誤 ${badCount} 列` +
          (overwriteCount > 0
            ? `、其中 ${overwriteCount} 列將覆蓋既有資料`
            : "") +
          (pendingItems.length > 0
            ? `、待處理 ${pendingItems.length} 項（見下方待處理清單，請管理員確認後修正檔案重新匯入）`
            : "") +
          (notImportedRowCount > 0
            ? `、不匯入 ${notImportedRowCount} 列（見下方不匯入清單）`
            : "") +
          "。請確認後按「確認匯入」寫入。" +
          (previewRows.some((r) => r.softErrors.length > 0)
            ? "軟錯誤列須逐列勾選「仍要匯入」才會寫入。"
            : ""),
      );
    } catch (error) {
      setErrors([
        `讀取檔案失敗：${toErrorMessage(error, "讀寫失敗")}`,
      ]);
    } finally {
      setBusy(false);
    }
  }

  /** v1.47.0 確認匯入：只寫入無硬錯誤的列；軟錯誤列須逐列勾選才寫入。 */
  async function confirmImport() {
    if (!selInd || !user || !preview) return;
    const toWrite = preview.filter(
      (r) =>
        r.values &&
        r.errors.length === 0 &&
        (r.softErrors.length === 0 || r.forceImport),
    );
    if (toWrite.length === 0) return;
    const skipped = preview.length - toWrite.length;
    setBusy(true);
    try {
      const db = getFirebaseDb();
      // v1.47.0 去重：身分鍵（指標＋單位＋年＋月＋受審人職編）決定文件 ID，
      // 同一身分再匯即覆寫，不重複建檔；每 500 筆分段提交（batch 上限）。
      // v1.48.0：身分鍵納入審核項目（空值時與 v1.47.0 相同）。
      // v1.88.46：reviewDate 改用匯入的完整日期（values.reviewDate）；
      // 只有年月時為當月 1 日；防禦性退回匯入當天。
      const today = new Date().toISOString().slice(0, 10);
      let batch = writeBatch(db);
      let pending = 0;
      const flush = async () => {
        if (pending > 0) {
          await batch.commit();
          batch = writeBatch(db);
          pending = 0;
        }
      };
      let overwritten = 0;
      for (const r of toWrite) {
        const v = r.values!;
        if (r.willOverwrite) overwritten += 1;
        const answers = selInd.questions.map((q, i) => {
          const label = v.answers[i] ?? "";
          const excluded = label === "不適用" || label === "";
          const note = (v.notes[i] ?? "").trim();
          return {
            questionId: q.id,
            itemText: q.itemText,
            optionLabel: label,
            score: label === "是" ? 1 : 0,
            excluded,
            ...(note ? { note } : {}),
          };
        });
        const { totalScore, maxScore, rate } = computeOptionSetScore(
          answers.map((a) => ({ score: a.score, excluded: a.excluded })),
        );
        const ref = doc(
          collection(db, "reviewRecords"),
          importIdentityDocId({
            indicatorId: selInd.id,
            unitCode: v.unitCode,
            year: v.year,
            month: v.month,
            personEmpNo: v.personEmpNo,
            auditItem: v.auditItem,
            reviewedPersonType: v.reviewedPersonType,
          }),
        );
        batch.set(ref, {
          taskId: "",
          // 2026-11-23 雙寫死信修復：firestore.rules 要求 uniqueKey 鍵不可省略；
          // 匯入無預約鎖，值為空字串即通過預約檢查（與正常流程無受審人時相同）。
          uniqueKey: "",
          indicatorId: selInd.id,
          unitId: v.unitCode,
          reviewerId: v.reviewerId,
          year: v.year,
          month: v.month,
          caseSeq: null,
          reviewDate: v.reviewDate || today,
          reviewerEmpNo: v.reviewerId,
          reviewerName:
            v.reviewerName ||
            (v.reviewerId ? (staffMap.get(v.reviewerId) ?? v.reviewerId) : ""),
          reviewedPersonEmpNo: v.personEmpNo,
          reviewedPersonName:
            v.personName ||
            (v.personEmpNo ? (staffMap.get(v.personEmpNo) ?? v.personEmpNo) : ""),
          bedNo: v.bedNo,
          // v1.48.0：審核項目有值才寫、無值不寫欄位（維持 auditItem? 選填語義）
          ...(v.auditItem ? { auditItem: v.auditItem } : {}),
          // 分開計分（2026-11-22）：受審者類別有值才寫、無值不寫欄位
          // （維持 reviewedPersonType? 選填語義；舊紀錄缺值＝護理師）。
          ...(v.reviewedPersonType
            ? { reviewedPersonType: v.reviewedPersonType }
            : {}),
          // 是否可進行審查（2026-11-22）：開關開時寫入 true／false；
          // 開關關時不寫欄位（舊紀錄缺值＝可審）。去重身分鍵不納入該欄。
          ...(v.reviewable !== undefined
            ? { reviewable: v.reviewable }
            : {}),
          answers,
          totalScore,
          maxScore,
          rate,
          submittedAt: serverTimestamp(),
          submittedBy: user.staffId,
          source: "import",
        });
        pending++;
        if (pending >= 500) await flush();
      }
      await flush();
      // 覆寫不留痕（v1.47.0 拍板）；稽核只記總數與覆寫筆數。
      logAudit(db, {
        actor: user.staffId,
        actorName: user.name,
        action: "匯入品管審查結果",
        targetType: "indicator",
        targetId: selInd.id,
        detail: `${selInd.code}：匯入 ${toWrite.length} 筆（其中資料重複已覆蓋 ${overwritten} 筆）、跳過 ${skipped} 列`,
      });
      const pendingCount = pendingList.length;
      const msg =
        `審查結果匯入：成功 ${toWrite.length} 筆` +
        (overwritten > 0 ? `（其中資料重複已覆蓋 ${overwritten} 筆）` : "") +
        `、跳過 ${skipped} 列` +
        (pendingCount > 0
          ? `、待處理 ${pendingCount} 項（見下方待處理清單）`
          : "");
      setPreview(null);
      // 不匯入清單（2026-11-22）：這次匯入完成後就消失，不在下方留錯誤
      // 文字；跳過筆數只留在上方摘要與稽核紀錄。
      setErrors([]);
      setSummary(msg);
      onAction(msg);
      onDone([...new Set(toWrite.map((r) => r.values!.year))]);
    } catch (error) {
      setErrors([
        `匯入失敗：${toErrorMessage(error, "讀寫失敗")}`,
      ]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel">
      <SectionTitle
        title="匯入品管審查結果"
        note="先選組別與指標（只列啟用），再選 Excel／CSV 檔匯入。預檢不符（指標代號或題數）即整檔中止；選檔後先顯示預覽／錯誤清單，按「確認匯入」才寫入。預覽表下方另有「不匯入清單」（列號、欄位、錯誤原因），不論軟、硬錯誤，只要無法匯入就列入，軟錯誤列勾選「仍要匯入」後即自清單移除；確認匯入完成後清單即消失。匯入的紀錄計入審核進度，不自動建立審查任務。指標有設審核項目時，範本多一欄「審核項目」（必填，須為指標清單內的值）。指標開非護理師時，範本多一欄「受審者類別」（必填，須為「護理師」或指標清單內的類別）。指標開「顯示是否可進行審查」時，範本多一欄「是否可進行審查」（必填，須為「是，可審」或「否/無病人使用」；選「否」時題目可全空、計已審查件數、不計分）。同一指標、單位、月份、受審人員、審核項目、受審者類別重複匯入以後者覆蓋前者，不會重複建檔。審查員／受審人員可填職編或姓名，姓名會反查職編（唯一才代入）；過去資料人員可能異動，查無此人、姓名重複、姓名與職編不符皆不擋，直接寫原始值（職編直填寫職編原文，姓名填寫姓名原文到姓名欄、職編欄留空），受審人員空白亦放行。審查月份可填完整日期（如 2026/10/11），審查日以匯入日期為準。下拉為空時若提示審核表未建立完成，請先到指標管理完成審核表題目並將指標設為啟用。"
      />
      <div className="form-stack results-import-filters">
        <FormSelect label="組別" value={selGroup}
              onChange={(e) => handleGroupChange(e.target.value)}>
              <option value="">全部組別</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </FormSelect>
        <div className="form-field">
          <label className="field-label">指標（只列啟用）</label>
          <div className="select-wrap">
            <select
              value={selIndicatorId}
              onChange={(e) => handleIndicatorChange(e.target.value)}
            >
              <option value="">請選擇指標</option>
              {enabledByGroup.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.code}・{i.name}（{i.questions.length} 題）
                </option>
              ))}
            </select>
            <ChevronDown size={15} />
          </div>
          {indicatorHint ? (
            <p className="field-hint">{indicatorHint}</p>
          ) : null}
        </div>
      </div>
      <div className="batch-toolbar">
        <button
          className="button button-outline button-sm"
          disabled={!selInd}
          onClick={downloadCurrentTemplate}
        >
          <Download size={14} /> 下載範本（依該指標題目產生）
        </button>
        <button
          className="button button-outline button-sm"
          disabled={!selInd || busy}
          onClick={() => fileRef.current?.click()}
        >
          <Upload size={14} /> 選擇檔案匯入
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          style={{ display: "none" }}
          aria-label="匯入審查結果檔案"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void handleImport(f);
          }}
        />
      </div>
      {preview && (
        <div style={{ marginTop: 12 }}>
          <div className="batch-toolbar" style={{ marginBottom: 8 }}>
            <button
              className="button button-primary button-sm"
              disabled={
                busy ||
                preview.filter(
                  (r) =>
                    r.values &&
                    r.errors.length === 0 &&
                    (r.softErrors.length === 0 || r.forceImport),
                ).length === 0
              }
              onClick={() => void confirmImport()}
            >
              確認匯入（
              {preview.filter(
                (r) =>
                  r.values &&
                  r.errors.length === 0 &&
                  (r.softErrors.length === 0 || r.forceImport),
              ).length}{" "}
              筆）
            </button>
            <button
              className="button button-outline button-sm"
              disabled={busy}
              onClick={() => {
                setPreview(null);
                setSummary(null);
                setErrors([]);
              }}
            >
              取消
            </button>
            {preview.some(
              (r) => r.softErrors.length > 0 && r.errors.length === 0,
            ) && (
              <label
                style={{ display: "flex", alignItems: "center", gap: 4 }}
              >
                <input
                  type="checkbox"
                  checked={preview
                    .filter(
                      (r) =>
                        r.softErrors.length > 0 && r.errors.length === 0,
                    )
                    .every((r) => r.forceImport)}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setPreview((prev) =>
                      prev
                        ? prev.map((r) =>
                            r.softErrors.length > 0 && r.errors.length === 0
                              ? { ...r, forceImport: checked }
                              : r,
                          )
                        : prev,
                    );
                  }}
                />
                軟錯誤列全部仍要匯入
              </label>
            )}
          </div>
          <div style={{ maxHeight: 320, overflow: "auto" }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>列</th>
                  <th>受審單位</th>
                  <th>審查月份</th>
                  <th>審查員</th>
                  <th>受審人員</th>
                  <th>審核項目</th>
                  <th>受審者類別</th>
                  <th>是否可進行審查</th>
                  <th>狀態</th>
                  <th>原因</th>
                  <th>仍要匯入</th>
                </tr>
              </thead>
              <tbody>
                {preview.map((r) => {
                  const status =
                    r.errors.length > 0
                      ? "錯誤，不匯入"
                      : r.willOverwrite
                        ? "可匯入（將覆蓋既有資料）"
                        : "可匯入";
                  const reasons = [...r.errors, ...r.softErrors].join("；");
                  const canForce =
                    r.errors.length === 0 && r.softErrors.length > 0;
                  return (
                    <tr key={r.lineNo}>
                      <td>{r.lineNo}</td>
                      <td>{r.unitCode || "—"}</td>
                      <td>{r.monthRaw || "—"}</td>
                      <td>{staffLabel(r.reviewerId, r.reviewerName || (staffMap.get(r.reviewerId) ?? ""))}</td>
                      <td>{staffLabel(r.personEmpNo, r.personName || (staffMap.get(r.personEmpNo) ?? ""))}</td>
                      <td>{r.auditItem || "—"}</td>
                      <td>{r.reviewedPersonType || "—"}</td>
                      <td>
                        {r.reviewable === null
                          ? "—"
                          : r.reviewable
                            ? "是，可審"
                            : "否／無病人使用"}
                      </td>
                      <td>{status}</td>
                      <td>{reasons || "—"}</td>
                      <td>
                        {canForce ? (
                          <input
                            type="checkbox"
                            aria-label={`第 ${r.lineNo} 列仍要匯入`}
                            checked={r.forceImport}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setPreview((prev) =>
                                prev
                                  ? prev.map((x) =>
                                      x.lineNo === r.lineNo
                                        ? { ...x, forceImport: checked }
                                        : x,
                                    )
                                  : prev,
                              );
                            }}
                          />
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {notImportedList.length > 0 && (
            <div style={{ marginTop: 12 }}>
              <strong>
                不匯入清單（{notImportedList.length} 項）：以下列因錯誤無法匯入，請修正檔案後重新匯入；軟錯誤列勾選「仍要匯入」後即自清單移除。
              </strong>
              <div style={{ maxHeight: 320, overflow: "auto", marginTop: 8 }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>列號</th>
                      <th>欄位</th>
                      <th>錯誤原因</th>
                    </tr>
                  </thead>
                  <tbody>
                    {notImportedList.map((item, i) => (
                      <tr key={`${item.lineNo}-${i}`}>
                        <td>{item.lineNo}</td>
                        <td>{item.field}</td>
                        <td>{item.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
      {pendingList.length > 0 && (
        <div style={{ marginTop: 12 }}>
          <div
            className="batch-toolbar"
            style={{ marginBottom: 8, alignItems: "center" }}
          >
            <strong>
              待處理清單（{pendingList.length} 項）：姓名無法反查，請管理員確認職編後修正檔案重新匯入；其餘列可先行匯入。
            </strong>
            <button
              className="button button-outline button-sm"
              onClick={downloadPendingList}
            >
              <Download size={14} /> 下載待處理清單（Excel）
            </button>
            <button
              className="button button-outline button-sm"
              onClick={() => setPendingList([])}
            >
              清除待處理清單
            </button>
          </div>
          <div style={{ maxHeight: 320, overflow: "auto" }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>列</th>
                  <th>欄位</th>
                  <th>匯入內容</th>
                  <th>原因</th>
                  <th>候選人員</th>
                </tr>
              </thead>
              <tbody>
                {pendingList.map((p, i) => {
                  const reason =
                    p.reason === "not-found"
                      ? "查無此人"
                      : p.reason === "ambiguous"
                        ? "姓名重複"
                        : "姓名與職編不符";
                  const candidates =
                    p.candidates.length === 0
                      ? "—"
                      : p.candidates
                          .map(
                            (c) =>
                              `${staffLabel(c.id, c.name)}（${c.unitCode || "—"}・${c.title || "—"}）`,
                          )
                          .join("；");
                  return (
                    <tr key={`${p.lineNo}-${p.field}-${i}`}>
                      <td>{p.lineNo}</td>
                      <td>{pendingFieldLabel(p.field)}</td>
                      <td>{p.rawValue || "—"}</td>
                      <td>{reason}</td>
                      <td>{candidates}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {summary && (
        <p className="settings-note" role="status">
          {summary}
        </p>
      )}
      {errors.length > 0 && (
        <div style={{ maxHeight: 160, overflow: "auto", marginBottom: 8 }}>
          {errors.map((msg, i) => (
            <div key={i} className="field-error">
              {msg}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
