/**
 * 審核表設定獨立頁（v1.89.57，Q1：從審核設定頁第 6 區移出，與審核設定並列
 * 於審核作業區；僅管理員，權限鍵 page.admin，同審核設定）。
 *
 * 矩陣版表格（2026-12-09 使用者定案）：一列＝一筆設定，五欄——
 * (1) 關卡名稱：確認項目的群組（八群：大綱、編排、日期、字型、參考資料、
 *     內容、衛教表面效度、圖／照片／影片／音樂來源），每列可改選；
 *     初步版不開放自訂群組名稱（自訂名稱會破壞 wizard 群組進度計算）。
 * (2) 流程類別：制定／修訂／廢止，可多選（Q3）。
 * (3) 適用文件類別或指標：六類標籤＋「作業標準」，可多選（Q2）。
 * (4) 確認內容：Word 2024 審查表確認項目文字，可編輯、可新增／刪除（Q4）。
 * (5) 是否不適用：逐項勾選（可勾不適用），必要項目（內容正確、簡潔、流暢；
 *     衛教表面效度）鎖定不可勾。
 * 關卡（審核鏈）不在此表，沿用現行公版＋每類別關卡解析（resolveV4TemplateSteps），
 * 建案時依類別＋流程找適用的列快照進案件；找不到適用列時沿用 Word 2024
 * 預設，不擋送審。改設定只影響新案，已送審案件照建案時文字走完。
 * 儲存走 updateApprovalSettings 欄位級合併寫入（只寫 reviewFormMatrix，
 * 不動其他欄位；舊 reviewFormItems 保留作 fallback，不再寫入）。
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { PageHeading } from "../components/ui";
import { useAuth } from "../lib/auth";
import { usePermissions } from "../lib/usePermissions";
import {
  REQUIRED_REVIEW_CHECK_ITEM_IDS,
  REVIEW_CONFIRM_ITEMS,
  REVIEW_FORM_FLOW_KINDS,
  loadApprovalSettings,
  resolveDocumentCategories,
  updateApprovalSettings,
  type DocumentApprovalSettings,
  type ReviewCheckItemGroup,
  type ReviewFormFlowKind,
  type ReviewFormMatrixItem,
} from "../lib/documents";
import { buildDefaultReviewFormMatrix } from "../lib/reviewFormWizard";
import { toErrorMessage } from "../lib/errors";

/** 審核表矩陣適用類別欄（六類標籤＋「作業標準」；系統無此類別，僅收錄 Word 文字）。 */
const EXTRA_MATRIX_CATEGORY = "作業標準";

function cloneMatrix(rows: ReviewFormMatrixItem[]): ReviewFormMatrixItem[] {
  return rows.map((row) => ({
    ...row,
    appliesToCategories: [...row.appliesToCategories],
    appliesToFlows: [...row.appliesToFlows],
  }));
}

function isRequiredRow(row: ReviewFormMatrixItem): boolean {
  return (REQUIRED_REVIEW_CHECK_ITEM_IDS as readonly string[]).includes(row.id);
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
  const [newGroup, setNewGroup] = useState<ReviewCheckItemGroup>("內容");
  const [newText, setNewText] = useState("");
  const customCounter = useRef(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const loaded = await loadApprovalSettings();
        if (cancelled) return;
        setSettings(loaded);
        setDraft(
          loaded.reviewFormMatrix?.length
            ? cloneMatrix(loaded.reviewFormMatrix)
            : buildDefaultReviewFormMatrix(matrixCategoryLabels(loaded)),
        );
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

  const categoryLabels = useMemo(
    () => (settings ? matrixCategoryLabels(settings) : []),
    [settings],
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

  const toggleCategory = (index: number, label: string) => {
    const row = draft[index];
    if (!row) return;
    const next = row.appliesToCategories.includes(label)
      ? row.appliesToCategories.filter((item) => item !== label)
      : [...row.appliesToCategories, label];
    updateRow(index, { appliesToCategories: next });
  };

  const deleteRow = (index: number) => {
    const row = draft[index];
    if (!row || isRequiredRow(row)) return;
    setDraft((current) => current.filter((_, i) => i !== index));
  };

  const addRow = () => {
    const text = newText.trim();
    if (!text) {
      setError("請先填寫新增列的確認內容。");
      return;
    }
    customCounter.current += 1;
    setDraft((current) => [
      ...current,
      {
        id: `custom-${Date.now().toString(36)}-${customCounter.current}`,
        group: newGroup,
        kind: "common",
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
    setDraft(buildDefaultReviewFormMatrix(matrixCategoryLabels(settings)));
    setError("");
  };

  const saveMatrix = async () => {
    if (!settings) return;
    for (let i = 0; i < draft.length; i++) {
      const row = draft[i];
      if (!row.text.trim()) {
        setError(`第 ${i + 1} 列確認內容不可為空，請補齊後再儲存。`);
        return;
      }
      if (!(REVIEW_CONFIRM_ITEMS as readonly string[]).includes(row.group)) {
        setError(`第 ${i + 1} 列關卡名稱不正確，請重選。`);
        return;
      }
      if (row.appliesToCategories.length === 0) {
        setError(`第 ${i + 1} 列「${row.text.trim().slice(0, 20)}…」未勾選任何適用文件類別或指標，請至少勾選一類。`);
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
            text: row.text.trim(),
            appliesToCategories: [...row.appliesToCategories],
            appliesToFlows: [...row.appliesToFlows],
            canBeNotApplicable: isRequiredRow(row) ? false : row.canBeNotApplicable !== false,
          })),
        },
        { id: actorId, name: actorName },
      );
      setSettings(next);
      setDraft(
        next.reviewFormMatrix?.length
          ? cloneMatrix(next.reviewFormMatrix)
          : buildDefaultReviewFormMatrix(matrixCategoryLabels(next)),
      );
      onAction("審核表設定已儲存（只影響新案，已送審案件照建案時文字走完）");
    } catch (cause) {
      setError(toErrorMessage(cause, "設定儲存失敗，請確認系統管理權限與資料庫連線。"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeading page="review-form-settings" />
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
              <p className="settings-note">
                一列＝一筆設定，五欄：關卡名稱（八群，可改選）、流程類別（制定／修訂／廢止，可多選）、適用文件類別或指標（可多選）、確認內容（Word
                2024 審查表文字，可編輯、可新增／刪除）、是否不適用（逐項勾選；必要項目「內容正確、簡潔、流暢」與「衛教表面效度」鎖定不可勾）。勾選表示該確認項目適用於該類別／流程；建案時依類別＋流程找適用的列快照進案件，找不到適用列時沿用
                Word 2024 預設，不擋送審。改設定只影響新案，已送審案件照建案時文字走完。
              </p>
              <section className="panel">
                <h2>審核表矩陣（共 {draft.length} 列）</h2>
                <div className="table-scroll">
                  <table className="data-table review-form-matrix">
                    <thead>
                      <tr>
                        <th>關卡名稱</th>
                        <th>流程類別</th>
                        <th>適用文件類別或指標</th>
                        <th>確認內容</th>
                        <th>是否不適用</th>
                        <th>操作</th>
                      </tr>
                    </thead>
                    <tbody>
                      {draft.map((row, index) => {
                        const required = isRequiredRow(row);
                        return (
                          <tr key={`${row.id}-${index}`}>
                            <td>
                              <select
                                className="text-input"
                                value={row.group}
                                onChange={(event) =>
                                  updateRow(index, {
                                    group: event.target.value as ReviewCheckItemGroup,
                                  })
                                }
                                aria-label={`關卡名稱（第 ${index + 1} 列）`}
                              >
                                {(REVIEW_CONFIRM_ITEMS as readonly string[]).map((group) => (
                                  <option key={group} value={group}>
                                    {group}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td>
                              <div className="matrix-checks">
                                {REVIEW_FORM_FLOW_KINDS.map((flow) => (
                                  <label key={flow}>
                                    <input
                                      type="checkbox"
                                      checked={row.appliesToFlows.includes(flow)}
                                      onChange={() => toggleFlow(index, flow)}
                                      aria-label={`流程類別 ${flow}（第 ${index + 1} 列）`}
                                    />{" "}
                                    {flow}
                                  </label>
                                ))}
                              </div>
                            </td>
                            <td>
                              <div className="matrix-checks">
                                {categoryLabels.map((label) => (
                                  <label key={label}>
                                    <input
                                      type="checkbox"
                                      checked={row.appliesToCategories.includes(label)}
                                      onChange={() => toggleCategory(index, label)}
                                      aria-label={`適用 ${label}（第 ${index + 1} 列）`}
                                    />{" "}
                                    {label}
                                  </label>
                                ))}
                              </div>
                            </td>
                            <td>
                              <textarea
                                className="text-input matrix-text"
                                value={row.text}
                                rows={2}
                                onChange={(event) => updateRow(index, { text: event.target.value })}
                                aria-label={`確認內容（第 ${index + 1} 列）`}
                              />
                              <div className="subcat-flow-meta">
                                {row.kind === "specific" ? "類別專屬" : "共通項目"}
                                {required ? "（必要項目，不可勾不適用、不可刪除）" : ""}
                              </div>
                            </td>
                            <td>
                              <input
                                type="checkbox"
                                checked={row.canBeNotApplicable !== false}
                                disabled={required}
                                onChange={(event) =>
                                  updateRow(index, { canBeNotApplicable: event.target.checked })
                                }
                                aria-label={`是否不適用（第 ${index + 1} 列）`}
                              />
                            </td>
                            <td>
                              <button
                                type="button"
                                className="button button-outline button-sm"
                                disabled={required}
                                onClick={() => deleteRow(index)}
                              >
                                刪除
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <h3>新增確認項目</h3>
                <div className="capa-form-grid two">
                  <label className="form-field">
                    關卡名稱
                    <select
                      className="text-input"
                      value={newGroup}
                      onChange={(event) => setNewGroup(event.target.value as ReviewCheckItemGroup)}
                      aria-label="新增列的關卡名稱"
                    >
                      {(REVIEW_CONFIRM_ITEMS as readonly string[]).map((group) => (
                        <option key={group} value={group}>
                          {group}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="form-field">
                    確認內容
                    <textarea
                      className="text-input"
                      value={newText}
                      rows={2}
                      onChange={(event) => setNewText(event.target.value)}
                      placeholder="請輸入確認項目文字"
                      aria-label="新增列的確認內容"
                    />
                  </label>
                </div>
                <p className="settings-note">
                  新增列預設流程全選（制定／修訂／廢止）、是否不適用可勾；請在表格內勾選適用的文件類別或指標後再儲存（未勾選類別的列無法儲存）。
                </p>
                <div className="capa-action-bar">
                  <button type="button" className="button button-outline" onClick={addRow}>
                    新增確認項目
                  </button>
                  <button
                    type="button"
                    className="button button-outline"
                    onClick={resetToWordDefault}
                  >
                    恢復 Word 2024 預設
                  </button>
                  <button
                    type="button"
                    className="button button-primary"
                    onClick={() => void saveMatrix()}
                    disabled={saving}
                  >
                    {saving ? "儲存中…" : "儲存設定"}
                  </button>
                </div>
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}

/** 矩陣適用類別欄：管理端六類標籤順序＋「作業標準」（系統無此類別，僅收錄 Word 文字）。 */
function matrixCategoryLabels(settings: DocumentApprovalSettings): string[] {
  const labels = resolveDocumentCategories(settings);
  return labels.includes(EXTRA_MATRIX_CATEGORY)
    ? labels
    : [...labels, EXTRA_MATRIX_CATEGORY];
}
