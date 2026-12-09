/**
 * 審核表設定獨立頁（v1.89.57，Q1：從審核設定頁第 6 區移出，與審核設定並列
 * 於審核作業區；僅管理員，權限鍵 page.admin，同審核設定；
 * v1.89.58：六點調整＋Q1–Q6＋關卡名稱可編輯）。
 *
 * 矩陣版表格（2026-12-09 使用者定案）：一列＝一筆設定，五欄——
 * (1) 關卡名稱：確認項目的群組，自由文字可改寫（預設八群：大綱、編排、日期、
 *     字型、參考資料、內容、衛教表面效度、圖／照片／影片／音樂來源）。
 *     v1.89.59：關卡名稱欄不再提供預設選項下拉，只留自由文字輸入。
 *     欄寬固定 150px，長名稱換行顯示、不截斷。
 *     改名後進度／快照／必要項目對應一律以確認項目 id 識別，不以名稱比對；
 *     重名允許，同名列以 id 區分、送審呈現時合併為同一群組標題。
 * (2) 流程類別：制定／修訂／廢止，可多選（Q3）。
 * (3) 適用文件類別或指標：動態文件類別（文件管理設定）＋「指標」
 *     （即護理指標標籤，不另建重複標籤）＋「共通項目」；勾「共通項目」
 *     即該列 kind=common，自動適用全部類別，不用逐類勾（Q2 A）。
 *     已刪除的類別標籤保留在列內並標示，不靜默消失。
 * (4) 確認內容：Word 2024 審查表文字，可編輯、可新增／刪除（Q4）；
 *     可掛子項目（子確認項目，適用類別／流程繼承父項，設定頁與送審
 *     呈現皆往右偏 4 個字元）與簽名欄（v1.89.60，Q3–Q6：民眾手寫簽名欄，
 *     可多個，標題可編輯、必填、計進度、手寫圖存檔，同一父項內可上下移）。
 *     v1.89.60（Q1 A）：必要項目刪除已放寬（內容與衛教表面效度皆可刪），
 *     不適用鎖不動。
 * (5) 是否可不適用：逐項勾選（可勾不適用），必要項目（內容正確、簡潔、流暢；
 *     衛教表面效度）鎖定不可勾。
 * 每列（父項＋子項目一整塊）可上下移動（Q3），跨群組移動允許；
 * 篩選狀態下以可見列的相對順序移動，未篩出的列不受影響。
 * 頂部兩個可多選下拉可篩選（Q6 B）：流程類別＋適用文件類別或指標。
 * 關卡（審核鏈）不在此表，沿用現行公版＋每類別關卡解析（resolveV4TemplateSteps），
 * 建案時依類別＋流程找適用的列快照進案件；找不到適用列時沿用 Word 2024
 * 預設，不擋送審。改設定只影響新案，已送審案件照建案時文字走完。
 * 儲存走 updateApprovalSettings 欄位級合併寫入（只寫 reviewFormMatrix，
 * 不動其他欄位；舊 reviewFormItems 保留作 fallback，不再寫入）。
 * v1.89.67：照示意圖重做 UI（內容、邏輯、資料結構不變）——頁首副標＋右上角
 * 「設定說明」下拉（收合長說明）、影響範圍提示框、四張統計卡（確認項目／
 * 適用類別／指標／流程類別／必要項目，即時計算）、篩選列加搜尋確認項目與
 * ＋新增項目（捲到新增表單）、矩陣標題顯示「顯示 X / Y 列」＋右上角恢復
 * Word 2024 預設、可勾不適用改開關樣式、底部未儲存變更提示列（取消變更／
 * 儲存設定，未變更時停用）。
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { PageHeading } from "../components/ui";
import { useAuth } from "../lib/auth";
import { usePermissions } from "../lib/usePermissions";
import {
  MATRIX_COMMON_CATEGORY_LABEL,
  REQUIRED_REVIEW_CHECK_ITEM_IDS,
  REVIEW_FORM_FLOW_KINDS,
  filterReviewFormMatrixRows,
  loadApprovalSettings,
  moveReviewFormMatrixRow,
  moveReviewFormSignatureField,
  moveReviewFormSubItem,
  resolveReviewFormMatrixCategoryLabels,
  resolveReviewFormMatrixDefaultLabels,
  updateApprovalSettings,
  type DocumentApprovalSettings,
  type ReviewFormCheckSubItem,
  type ReviewFormFlowKind,
  type ReviewFormMatrixFilter,
  type ReviewFormMatrixItem,
  type ReviewFormSignatureField,
} from "../lib/documents";
import { buildDefaultReviewFormMatrix } from "../lib/reviewFormWizard";
import { toErrorMessage } from "../lib/errors";

function cloneMatrix(rows: ReviewFormMatrixItem[]): ReviewFormMatrixItem[] {
  return rows.map((row) => ({
    ...row,
    appliesToCategories: [...row.appliesToCategories],
    appliesToFlows: [...row.appliesToFlows],
    ...(row.subItems?.length ? { subItems: row.subItems.map((sub) => ({ ...sub })) } : {}),
    ...(row.signatureFields?.length
      ? { signatureFields: row.signatureFields.map((sig) => ({ ...sig })) }
      : {}),
  }));
}

function isRequiredRow(row: ReviewFormMatrixItem): boolean {
  return (REQUIRED_REVIEW_CHECK_ITEM_IDS as readonly string[]).includes(row.id);
}

/** 多選下拉（v1.89.58 Q6 B）：details＋checkboxes，篩選流程／適用類別皆可多選。 */
function FilterMultiSelect({
  label,
  options,
  selected,
  onToggle,
  summaryEmpty,
}: {
  label: string;
  options: string[];
  selected: string[];
  onToggle: (value: string) => void;
  summaryEmpty: string;
}) {
  const summary =
    selected.length === 0 ? summaryEmpty : `已選 ${selected.length} 項：${selected.join("、")}`;
  return (
    <details className="matrix-filter">
      <summary aria-label={`${label}篩選（${summary}）`}>
        {label}：{summary}
      </summary>
      <div className="matrix-checks">
        {options.map((option) => (
          <label key={option}>
            <input
              type="checkbox"
              checked={selected.includes(option)}
              onChange={() => onToggle(option)}
              aria-label={`篩選${label} ${option}`}
            />{" "}
            {option}
          </label>
        ))}
      </div>
    </details>
  );
}

export function ReviewFormSettingsPage({ onAction }: { onAction: (message: string) => void }) {
  const { user } = useAuth();
  const { isAdmin } = usePermissions();
  const actorId = user?.staffId ?? "";
  const actorName = user?.name ?? "";
  const [settings, setSettings] = useState<DocumentApprovalSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<ReviewFormMatrixItem[]>([]);
  // v1.89.67：已儲存的矩陣快照（載入／儲存時同步），供底部「尚有未儲存變更」
  // 提示與「取消變更」比對；只改 UI，不動儲存邏輯。
  const [baseline, setBaseline] = useState<ReviewFormMatrixItem[]>([]);
  const [newGroup, setNewGroup] = useState("內容");
  const [newText, setNewText] = useState("");
  const [filterFlows, setFilterFlows] = useState<ReviewFormFlowKind[]>([]);
  const [filterCategories, setFilterCategories] = useState<string[]>([]);
  // v1.89.67：搜尋確認項目（比對關卡名稱與確認內容，與流程／類別篩選同時生效）。
  const [searchText, setSearchText] = useState("");
  const addFormRef = useRef<HTMLDivElement>(null);
  const newTextRef = useRef<HTMLTextAreaElement>(null);
  const customCounter = useRef(0);
  const subCounter = useRef(0);
  const sigCounter = useRef(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const loaded = await loadApprovalSettings();
        if (cancelled) return;
        setSettings(loaded);
        const matrix = loaded.reviewFormMatrix?.length
          ? cloneMatrix(loaded.reviewFormMatrix)
          : buildDefaultReviewFormMatrix(resolveReviewFormMatrixDefaultLabels(loaded));
        setDraft(matrix);
        setBaseline(cloneMatrix(matrix));
      } catch (cause) {
        if (!cancelled) setError(toErrorMessage(cause, "審核表設定載入失敗，請確認登入狀態與資料庫連線。"));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /** 適用選項（v1.89.58）：動態文件類別＋「指標」（護理指標）＋「共通項目」。 */
  const categoryOptions = useMemo(
    () => (settings ? resolveReviewFormMatrixCategoryLabels(settings) : []),
    [settings],
  );
  /** 動態文件類別（不含「共通項目」；用於判斷已刪除標籤與預設矩陣）。 */
  const dynamicLabels = useMemo(
    () => categoryOptions.filter((label) => label !== MATRIX_COMMON_CATEGORY_LABEL),
    [categoryOptions],
  );

  const filter: ReviewFormMatrixFilter = useMemo(
    () => ({ flows: filterFlows, categories: filterCategories }),
    [filterFlows, filterCategories],
  );
  /** 可見列在 draft 中的下標（篩選狀態下上下移動以此相對順序為準；
   * v1.89.67：搜尋同時比對關卡名稱與確認內容）。 */
  const visibleIndices = useMemo(() => {
    const query = searchText.trim().toLowerCase();
    return draft
      .map((row, index) => ({ row, index }))
      .filter(
        ({ row }) =>
          filterReviewFormMatrixRows([row], filter).length === 1 &&
          (query === "" ||
            row.text.toLowerCase().includes(query) ||
            row.group.toLowerCase().includes(query)),
      )
      .map(({ index }) => index);
  }, [draft, filter, searchText]);
  const filtering = filterFlows.length > 0 || filterCategories.length > 0 || searchText.trim() !== "";
  /** 是否有未儲存變更（與載入／儲存時的快照比對；只影響底部提示列，不動儲存邏輯）。 */
  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline);
  /** 統計卡（v1.89.67，示意圖）：確認項目、適用類別／指標、流程類別、必要項目，皆即時計算。 */
  const matrixStats = useMemo(
    () => ({
      items: draft.length,
      categories: categoryOptions.length,
      flows: REVIEW_FORM_FLOW_KINDS.length,
      required: draft.filter((row) => isRequiredRow(row)).length,
    }),
    [draft, categoryOptions],
  );

  const updateRow = (index: number, patch: Partial<ReviewFormMatrixItem>) => {
    setDraft((current) =>
      current.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    );
  };

  const toggleFlow = (index: number, flow: ReviewFormFlowKind) => {
    const row = draft[index];
    if (!row) return;
    const next = row.appliesToFlows.includes(flow)
      ? row.appliesToFlows.filter((item) => item !== flow)
      : [...row.appliesToFlows, flow];
    updateRow(index, { appliesToFlows: next });
  };

  /** 勾「共通項目」即 kind=common（自動適用全部類別）；再勾一次回到類別專屬。 */
  const toggleCategory = (index: number, label: string) => {
    const row = draft[index];
    if (!row) return;
    if (label === MATRIX_COMMON_CATEGORY_LABEL) {
      updateRow(index, { kind: row.kind === "common" ? "specific" : "common" });
      return;
    }
    const next = row.appliesToCategories.includes(label)
      ? row.appliesToCategories.filter((item) => item !== label)
      : [...row.appliesToCategories, label];
    updateRow(index, { appliesToCategories: next });
  };

  /** v1.89.60（Q1 A）：必要項目刪除已放寬——內容與衛教表面效度皆可刪；
   * 不適用鎖不動（isRequiredRow 仍管 N/A 勾選框停用與儲存強制 false）。 */
  const deleteRow = (index: number) => {
    const row = draft[index];
    if (!row) return;
    setDraft((current) => current.filter((_, i) => i !== index));
  };

  /** 上下移動（Q3）：整塊移動；篩選狀態下與相鄰「可見列」交換，未篩出的列不動。 */
  const moveRow = (visiblePosition: number, direction: -1 | 1) => {
    const fromIndex = visibleIndices[visiblePosition];
    const toIndex = visibleIndices[visiblePosition + direction];
    if (fromIndex === undefined || toIndex === undefined) return;
    setDraft((current) => moveReviewFormMatrixRow(current, fromIndex, toIndex));
  };

  const addSubItem = (index: number) => {
    const row = draft[index];
    if (!row) return;
    subCounter.current += 1;
    const sub: ReviewFormCheckSubItem = {
      id: `${row.id}-sub-${Date.now().toString(36)}-${subCounter.current}`,
      text: "",
      canBeNotApplicable: true,
    };
    updateRow(index, { subItems: [...(row.subItems ?? []), sub] });
  };

  const updateSubItem = (
    index: number,
    subId: string,
    patch: Partial<ReviewFormCheckSubItem>,
  ) => {
    const row = draft[index];
    if (!row) return;
    updateRow(index, {
      subItems: (row.subItems ?? []).map((sub) =>
        sub.id === subId ? { ...sub, ...patch } : sub,
      ),
    });
  };

  const deleteSubItem = (index: number, subId: string) => {
    const row = draft[index];
    if (!row) return;
    updateRow(index, {
      subItems: (row.subItems ?? []).filter((sub) => sub.id !== subId),
    });
  };

  /** 子項目上下移動（v1.89.60，Q7 A）：只在同一父項內調換，不可跨父項；
   * 第一／最後一個子項目對應按鈕停用。 */
  const moveSubItem = (index: number, subPosition: number, direction: -1 | 1) => {
    const row = draft[index];
    if (!row) return;
    updateRow(index, {
      subItems: moveReviewFormSubItem(row.subItems ?? [], subPosition, subPosition + direction),
    });
  };

  /** 簽名欄（v1.89.60，Q3–Q6）：民眾手寫簽名欄，可重複新增多個；
   * 標題預設「簽名欄 1、2…」（可編輯）、必填、計進度、手寫圖存檔。 */
  const addSignatureField = (index: number) => {
    const row = draft[index];
    if (!row) return;
    sigCounter.current += 1;
    const sig: ReviewFormSignatureField = {
      id: `${row.id}-sig-${Date.now().toString(36)}-${sigCounter.current}`,
      title: `簽名欄 ${(row.signatureFields ?? []).length + 1}`,
      required: true,
    };
    updateRow(index, { signatureFields: [...(row.signatureFields ?? []), sig] });
  };

  const updateSignatureField = (
    index: number,
    sigId: string,
    patch: Partial<ReviewFormSignatureField>,
  ) => {
    const row = draft[index];
    if (!row) return;
    updateRow(index, {
      signatureFields: (row.signatureFields ?? []).map((sig) =>
        sig.id === sigId ? { ...sig, ...patch } : sig,
      ),
    });
  };

  const deleteSignatureField = (index: number, sigId: string) => {
    const row = draft[index];
    if (!row) return;
    updateRow(index, {
      signatureFields: (row.signatureFields ?? []).filter((sig) => sig.id !== sigId),
    });
  };

  /** 簽名欄上下移動（v1.89.60，Q7 A）：只在同一父項內調換，不可跨父項。 */
  const moveSignatureField = (index: number, sigPosition: number, direction: -1 | 1) => {
    const row = draft[index];
    if (!row) return;
    updateRow(index, {
      signatureFields: moveReviewFormSignatureField(
        row.signatureFields ?? [],
        sigPosition,
        sigPosition + direction,
      ),
    });
  };

  const addRow = () => {
    const text = newText.trim();
    if (!text) {
      setError("請先填寫新增列的確認內容。");
      return;
    }
    if (!newGroup.trim()) {
      setError("請先填寫新增列的關卡名稱。");
      return;
    }
    customCounter.current += 1;
    setDraft((current) => [
      ...current,
      {
        id: `custom-${Date.now().toString(36)}-${customCounter.current}`,
        group: newGroup.trim(),
        kind: "specific",
        text,
        appliesToCategories: [],
        appliesToFlows: [...REVIEW_FORM_FLOW_KINDS],
        canBeNotApplicable: true,
      },
    ]);
    setNewText("");
    setError("");
  };

  const resetToWordDefault = () => {
    if (!settings) return;
    if (
      !window.confirm("確定恢復 Word 2024 預設矩陣嗎？目前未儲存的修改將全部捨棄（按「儲存設定」後才真正寫入）。")
    ) {
      return;
    }
    setDraft(buildDefaultReviewFormMatrix(resolveReviewFormMatrixDefaultLabels(settings)));
    setError("");
  };

  const saveMatrix = async () => {
    if (!settings) return;
    for (let i = 0; i < draft.length; i++) {
      const row = draft[i];
      if (!row.group.trim()) {
        setError(`第 ${i + 1} 列關卡名稱不可為空，請補齊後再儲存。`);
        return;
      }
      if (!row.text.trim()) {
        setError(`第 ${i + 1} 列確認內容不可為空，請補齊後再儲存。`);
        return;
      }
      for (const sub of row.subItems ?? []) {
        if (!sub.text.trim()) {
          setError(`第 ${i + 1} 列的子項目文字不可為空，請補齊或刪除後再儲存。`);
          return;
        }
      }
      for (const sig of row.signatureFields ?? []) {
        if (!sig.title.trim()) {
          setError(`第 ${i + 1} 列的簽名欄標題不可為空，請補齊或刪除後再儲存。`);
          return;
        }
      }
      // 共通項目列自動適用全部類別，不需勾選；類別專屬列至少勾選一類。
      if (row.kind !== "common" && row.appliesToCategories.length === 0) {
        setError(`第 ${i + 1} 列「${row.text.trim().slice(0, 20)}…」未勾選任何適用文件類別或指標，請至少勾選一類（或勾「共通項目」改為自動適用全部類別）。`);
        return;
      }
      if (row.appliesToFlows.length === 0) {
        setError(`第 ${i + 1} 列「${row.text.trim().slice(0, 20)}…」未勾選任何流程類別，請至少勾選一種流程。`);
        return;
      }
    }
    setSaving(true);
    setError("");
    try {
      const next = await updateApprovalSettings(
        {
          reviewFormMatrix: draft.map((row) => ({
            ...row,
            group: row.group.trim(),
            text: row.text.trim(),
            appliesToCategories: [...row.appliesToCategories],
            appliesToFlows: [...row.appliesToFlows],
            canBeNotApplicable: isRequiredRow(row) ? false : row.canBeNotApplicable !== false,
            ...(row.subItems?.length
              ? {
                  subItems: row.subItems.map((sub) => ({
                    ...sub,
                    text: sub.text.trim(),
                  })),
                }
              : {}),
            ...(row.signatureFields?.length
              ? {
                  signatureFields: row.signatureFields.map((sig) => ({
                    ...sig,
                    title: sig.title.trim(),
                    required: sig.required !== false,
                  })),
                }
              : {}),
          })),
        },
        { id: actorId, name: actorName },
      );
      setSettings(next);
      const saved = next.reviewFormMatrix?.length
        ? cloneMatrix(next.reviewFormMatrix)
        : buildDefaultReviewFormMatrix(resolveReviewFormMatrixDefaultLabels(next));
      setDraft(saved);
      setBaseline(cloneMatrix(saved));
      onAction("審核表設定已儲存（只影響新案，已送審案件照建案時文字走完）");
    } catch (cause) {
      setError(toErrorMessage(cause, "設定儲存失敗，請確認系統管理權限與資料庫連線。"));
    } finally {
      setSaving(false);
    }
  };

  const toggleFilterFlow = (flow: ReviewFormFlowKind) => {
    setFilterFlows((current) =>
      current.includes(flow) ? current.filter((item) => item !== flow) : [...current, flow],
    );
  };
  const toggleFilterCategory = (label: string) => {
    setFilterCategories((current) =>
      current.includes(label) ? current.filter((item) => item !== label) : [...current, label],
    );
  };
  const clearFilter = () => {
    setFilterFlows([]);
    setFilterCategories([]);
    setSearchText("");
  };

  /** 取消變更（v1.89.67）：捨棄未儲存的修改，回到載入／儲存時的快照。 */
  const cancelChanges = () => {
    setDraft(cloneMatrix(baseline));
    setError("");
  };

  /** 篩選列「＋新增項目」：捲到下方新增表單並聚焦確認內容輸入框。 */
  const scrollToAddForm = () => {
    addFormRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    newTextRef.current?.focus();
  };

  return (
    <div>
      <PageHeading page="review-form-settings"
        descriptionOverride="編輯各流程與文件類別適用的確認項目"
        action={
          <details className="matrix-filter review-form-help">
            <summary>設定說明</summary>
            <div className="matrix-checks">
              <p>
                一列＝一筆設定，五欄：關卡名稱（自由文字可改寫，欄寬 150px，長名稱換行顯示）、流程類別（制定／修訂／廢止，可多選）、適用文件類別或指標（動態文件類別＋「指標」＋「共通項目」，可多選；勾「共通項目」即自動適用全部類別）、確認內容（Word
                2024 審查表文字，可編輯、可新增／刪除，可掛子項目與簽名欄）、是否可不適用（逐項勾選；必要項目「內容正確、簡潔、流暢」與「衛教表面效度」鎖定不可勾，但刪除已放寬：必要項目也可刪除，刪除後該類別＋流程不再出現；若某類別＋流程被刪到一列不剩，建案時改走 Word 2024 預設）。簽名欄為民眾手寫簽名（可多個，標題可編輯、必填、計進度、手寫圖存檔；本身不可勾不適用，父項勾不適用時整列含簽名欄一起算不適用）。勾選表示該確認項目適用於該類別／流程；建案時依類別＋流程找適用的列快照進案件，找不到適用列時沿用
                Word 2024 預設，不擋送審。改設定只影響新案，已送審案件照建案時文字走完。每列可上下移動（整塊移動，子項目跟著走）；子項目可在同一父項內上下移動，不可跨父項；頂部篩選可同時編輯與調整上下。
              </p>
            </div>
          </details>
        }
      />
      {/* 審核表設定原本只對管理員開放；非管理員不應看到入口，此處為防禦性再擋一次。 */}
      {!isAdmin && (
        <section className="panel">
          <p className="settings-note">審核表設定僅限系統管理員設定。</p>
        </section>
      )}
      {isAdmin && (
        <>
          {error && (
            <p className="settings-note" role="alert">
              {error}
            </p>
          )}
          {loading && <p className="settings-note">載入中…</p>}
          {!loading && settings && (
            <>
              <div className="proposal-flow-note">
                設定影響範圍，變更只套用於新建立的案件；已送審案件依建案時快照的設定完成審查。
              </div>
              <div className="doc-stats" aria-label="審核表設定統計">
                {([
                  { key: "items", label: "確認項目", count: matrixStats.items },
                  { key: "categories", label: "適用類別／指標", count: matrixStats.categories },
                  { key: "flows", label: "流程類別", count: matrixStats.flows },
                  { key: "required", label: "必要項目", count: matrixStats.required },
                ] as const).map((card) => (
                  <div key={card.key} className="doc-stat">
                    <strong>{card.count}</strong>
                    <span>{card.label}</span>
                  </div>
                ))}
              </div>
              <section className="panel">
                <div className="review-form-panel-head">
                  <h2>
                    審核表矩陣（顯示 {visibleIndices.length} / {draft.length} 列）
                  </h2>
                  <button
                    type="button"
                    className="button button-outline button-sm"
                    onClick={resetToWordDefault}
                  >
                    恢復 Word 2024 預設
                  </button>
                </div>
                <div className="matrix-filter-bar">
                  <FilterMultiSelect
                    label="流程類別"
                    options={[...REVIEW_FORM_FLOW_KINDS]}
                    selected={filterFlows}
                    onToggle={(value) => toggleFilterFlow(value as ReviewFormFlowKind)}
                    summaryEmpty="全部"
                  />
                  <FilterMultiSelect
                    label="適用文件類別或指標"
                    options={categoryOptions}
                    selected={filterCategories}
                    onToggle={toggleFilterCategory}
                    summaryEmpty="全部"
                  />
                  <input
                    className="text-input matrix-search-input"
                    value={searchText}
                    onChange={(event) => setSearchText(event.target.value)}
                    placeholder="搜尋確認項目"
                    aria-label="搜尋確認項目"
                  />
                  <button
                    type="button"
                    className="button button-outline button-sm"
                    onClick={clearFilter}
                  >
                    清除篩選
                  </button>
                  <button
                    type="button"
                    className="button button-primary button-sm"
                    onClick={scrollToAddForm}
                  >
                    ＋新增項目
                  </button>
                </div>
                <p className="settings-note">
                  篩選為多選：流程含任一所選流程、適用類別含任一所選類別的列才列出（共通項目列自動適用全部類別；選「共通項目」只列共通項目列）。搜尋會同時比對關卡名稱與確認內容。篩選狀態下也可以編輯，調整上下以可見列的相對順序為準。
                  {filtering ? `篩選顯示 ${visibleIndices.length} 列。` : ""}
                </p>
                <div className="table-scroll">
                  <table className="data-table review-form-matrix">
                    <thead>
                      <tr>
                        <th>關卡名稱</th>
                        <th>流程類別</th>
                        <th>適用文件類別或指標</th>
                        <th>確認內容</th>
                        <th>是否可不適用</th>
                        <th>操作</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleIndices.map((draftIndex, visiblePosition) => {
                        const row = draft[draftIndex];
                        const required = isRequiredRow(row);
                        const autoAll = row.kind === "common";
                        const staleLabels = row.appliesToCategories.filter(
                          (label) => !dynamicLabels.includes(label),
                        );
                        return (
                          <tr key={`${row.id}-${draftIndex}`}>
                            <td>
                              <textarea
                                className="text-input matrix-group-text"
                                value={row.group}
                                rows={2}
                                onChange={(event) =>
                                  updateRow(draftIndex, { group: event.target.value })
                                }
                                aria-label={`關卡名稱（第 ${draftIndex + 1} 列）`}
                                placeholder="請輸入關卡名稱"
                              />
                            </td>
                            <td>
                              <div className="matrix-checks">
                                {REVIEW_FORM_FLOW_KINDS.map((flow) => (
                                  <label key={flow}>
                                    <input
                                      type="checkbox"
                                      checked={row.appliesToFlows.includes(flow)}
                                      onChange={() => toggleFlow(draftIndex, flow)}
                                      aria-label={`流程類別 ${flow}（第 ${draftIndex + 1} 列）`}
                                    />{" "}
                                    {flow}
                                  </label>
                                ))}
                              </div>
                            </td>
                            <td>
                              <div className="matrix-checks">
                                {categoryOptions.map((label) => {
                                  const isCommon = label === MATRIX_COMMON_CATEGORY_LABEL;
                                  const checked = isCommon
                                    ? autoAll
                                    : autoAll || row.appliesToCategories.includes(label);
                                  return (
                                    <label key={label}>
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        disabled={!isCommon && autoAll}
                                        onChange={() => toggleCategory(draftIndex, label)}
                                        aria-label={`適用 ${label}（第 ${draftIndex + 1} 列）`}
                                        title={
                                          !isCommon && autoAll
                                            ? "共通項目列自動適用全部類別"
                                            : undefined
                                        }
                                      />{" "}
                                      {label}
                                      {isCommon ? "（自動適用全部類別）" : ""}
                                    </label>
                                  );
                                })}
                              </div>
                              {staleLabels.length > 0 && (
                                <div className="subcat-flow-meta">
                                  已刪除類別（仍保留，不會靜默消失）：{staleLabels.join("、")}
                                </div>
                              )}
                            </td>
                            <td>
                              <textarea
                                className="text-input matrix-text"
                                value={row.text}
                                rows={2}
                                onChange={(event) => updateRow(draftIndex, { text: event.target.value })}
                                aria-label={`確認內容（第 ${draftIndex + 1} 列）`}
                              />
                              <div className="subcat-flow-meta">
                                {row.kind === "specific" ? "類別專屬" : "共通項目"}
                                {required ? "（必要項目，不可勾不適用；刪除已放寬）" : ""}
                              </div>
                              {(row.subItems ?? []).length > 0 && (
                                <div className="matrix-subitems">
                                  {(row.subItems ?? []).map((sub, subPosition) => (
                                    <div key={sub.id} className="matrix-subitem-row">
                                      <input
                                        className="text-input matrix-sub-text"
                                        value={sub.text}
                                        onChange={(event) =>
                                          updateSubItem(draftIndex, sub.id, {
                                            text: event.target.value,
                                          })
                                        }
                                        aria-label={`子項目文字（第 ${draftIndex + 1} 列）`}
                                        placeholder="子項目文字"
                                      />
                                      <label>
                                        <input
                                          type="checkbox"
                                          checked={sub.canBeNotApplicable !== false}
                                          onChange={(event) =>
                                            updateSubItem(draftIndex, sub.id, {
                                              canBeNotApplicable: event.target.checked,
                                            })
                                          }
                                          aria-label={`子項目是否可不適用（第 ${draftIndex + 1} 列）`}
                                        />{" "}
                                        可不適用
                                      </label>
                                      <button
                                        type="button"
                                        className="button button-outline button-sm"
                                        disabled={subPosition === 0}
                                        onClick={() => moveSubItem(draftIndex, subPosition, -1)}
                                        aria-label={`子項目上移（第 ${draftIndex + 1} 列）`}
                                      >
                                        上移
                                      </button>
                                      <button
                                        type="button"
                                        className="button button-outline button-sm"
                                        disabled={subPosition === (row.subItems ?? []).length - 1}
                                        onClick={() => moveSubItem(draftIndex, subPosition, 1)}
                                        aria-label={`子項目下移（第 ${draftIndex + 1} 列）`}
                                      >
                                        下移
                                      </button>
                                      <button
                                        type="button"
                                        className="button button-outline button-sm"
                                        onClick={() => deleteSubItem(draftIndex, sub.id)}
                                        aria-label={`刪除子項目（第 ${draftIndex + 1} 列）`}
                                      >
                                        刪除
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              )}
                              <button
                                type="button"
                                className="button button-outline button-sm"
                                onClick={() => addSubItem(draftIndex)}
                              >
                                ＋新增子項目
                              </button>
                              {/* 簽名欄（v1.89.60，Q3–Q6）：民眾手寫簽名欄，可重複新增多個；
                                  標題可編輯、必填、計進度、手寫圖存檔；同一父項內可上下移；
                                  本身不可勾不適用，父項勾不適用時整列含簽名欄一起算不適用。 */}
                              {(row.signatureFields ?? []).length > 0 && (
                                <div className="matrix-subitems">
                                  {(row.signatureFields ?? []).map((sig, sigPosition) => (
                                    <div key={sig.id} className="matrix-subitem-row">
                                      <input
                                        className="text-input matrix-sub-text"
                                        value={sig.title}
                                        onChange={(event) =>
                                          updateSignatureField(draftIndex, sig.id, {
                                            title: event.target.value,
                                          })
                                        }
                                        aria-label={`簽名欄標題（第 ${draftIndex + 1} 列）`}
                                        placeholder="簽名欄標題"
                                      />
                                      <span className="subcat-flow-meta">民眾簽名・必填・計進度</span>
                                      <button
                                        type="button"
                                        className="button button-outline button-sm"
                                        disabled={sigPosition === 0}
                                        onClick={() => moveSignatureField(draftIndex, sigPosition, -1)}
                                        aria-label={`簽名欄上移（第 ${draftIndex + 1} 列）`}
                                      >
                                        上移
                                      </button>
                                      <button
                                        type="button"
                                        className="button button-outline button-sm"
                                        disabled={sigPosition === (row.signatureFields ?? []).length - 1}
                                        onClick={() => moveSignatureField(draftIndex, sigPosition, 1)}
                                        aria-label={`簽名欄下移（第 ${draftIndex + 1} 列）`}
                                      >
                                        下移
                                      </button>
                                      <button
                                        type="button"
                                        className="button button-outline button-sm"
                                        onClick={() => deleteSignatureField(draftIndex, sig.id)}
                                        aria-label={`刪除簽名欄（第 ${draftIndex + 1} 列）`}
                                      >
                                        刪除
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              )}
                              <button
                                type="button"
                                className="button button-outline button-sm"
                                onClick={() => addSignatureField(draftIndex)}
                              >
                                ＋新增簽名欄
                              </button>
                            </td>
                            <td>
                              <input
                                type="checkbox"
                                className="matrix-na-toggle"
                                checked={row.canBeNotApplicable !== false}
                                disabled={required}
                                onChange={(event) =>
                                  updateRow(draftIndex, { canBeNotApplicable: event.target.checked })
                                }
                                aria-label={`是否可不適用（第 ${draftIndex + 1} 列）`}
                              />
                            </td>
                            <td>
                              <div className="matrix-row-actions">
                                <button
                                  type="button"
                                  className="button button-outline button-sm"
                                  disabled={visiblePosition === 0}
                                  onClick={() => moveRow(visiblePosition, -1)}
                                  aria-label={`上移（第 ${draftIndex + 1} 列）`}
                                >
                                  上移
                                </button>
                                <button
                                  type="button"
                                  className="button button-outline button-sm"
                                  disabled={visiblePosition === visibleIndices.length - 1}
                                  onClick={() => moveRow(visiblePosition, 1)}
                                  aria-label={`下移（第 ${draftIndex + 1} 列）`}
                                >
                                  下移
                                </button>
                                <button
                                  type="button"
                                  className="button button-outline button-sm"
                                  onClick={() => deleteRow(draftIndex)}
                                >
                                  刪除
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {visibleIndices.length === 0 && (
                  <p className="settings-note">篩選無符合的列，請調整篩選條件或清除篩選。</p>
                )}
                <h3>新增確認項目</h3>
                <div className="capa-form-grid two" ref={addFormRef}>
                  <label className="form-field">
                    關卡名稱（自由文字）
                    <textarea
                      className="text-input matrix-group-text"
                      value={newGroup}
                      rows={2}
                      onChange={(event) => setNewGroup(event.target.value)}
                      placeholder="請輸入關卡名稱，例：大綱"
                      aria-label="新增列的關卡名稱"
                    />
                  </label>
                  <label className="form-field">
                    確認內容
                    <textarea
                      className="text-input"
                      value={newText}
                      rows={2}
                      ref={newTextRef}
                      onChange={(event) => setNewText(event.target.value)}
                      placeholder="請輸入確認項目文字"
                      aria-label="新增列的確認內容"
                    />
                  </label>
                </div>
                <p className="settings-note">
                  新增列預設為類別專屬、流程全選（制定／修訂／廢止）、是否可不適用可勾；請在表格內勾選適用的文件類別或指標後再儲存（類別專屬列未勾選類別無法儲存；勾「共通項目」可改為自動適用全部類別）。
                </p>
                <div className="capa-action-bar">
                  <button type="button" className="button button-outline" onClick={addRow}>
                    新增確認項目
                  </button>
                </div>
                <div className="review-form-dirty-bar">
                  <p className="settings-note">
                    {dirty
                      ? "尚有未儲存變更，儲存後只影響新建立案件。"
                      : "目前沒有未儲存變更。"}
                  </p>
                  <div className="capa-action-bar">
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={cancelChanges}
                      disabled={!dirty}
                    >
                      取消變更
                    </button>
                    <button
                      type="button"
                      className="button button-primary"
                      onClick={() => void saveMatrix()}
                      disabled={saving || !dirty}
                    >
                      {saving ? "儲存中…" : "儲存設定"}
                    </button>
                  </div>
                </div>
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
