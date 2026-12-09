/**
 * 文件與指標對應設定獨立頁（v1.89.61，Q2 B；只有管理員看得到／可編輯）：
 * - 依文件設定對應：選一份文件 → 勾選對應指標（最多 2 支，超過擋下並提示）
 *   → 儲存寫回文件主檔 GuidelineDoc.relatedIndicatorIds（string[] 陣列，
 *   不另建獨立對應表、不改模型，預留日後對應 2 支以上的擴充點）。
 * - 反查：選一支指標 → 列出對應到它的文件清單（讀各文件 relatedIndicatorIds）。
 * - 修訂提案時對應指標為單選（一次只改一支，見 DocumentsPage 修訂 Modal）；
 *   如需對應 2 支，請在本頁設定；已有 2 支時修訂提案整組保留、不可再加。
 * - 審核表矩陣解析只看類別／子類／流程，不看 linkedIndicatorIds，本頁改對應
 *   不影響任何審核表內容。儲存後直接更新本頁清單，不用手動重新整理。
 */
import { useEffect, useMemo, useState } from "react";
import { PageHeading } from "../components/ui";
import { useAuth } from "../lib/auth";
import { usePermissions } from "../lib/usePermissions";
import { loadRefCollection } from "../lib/refLoad";
import {
  MAX_DOC_LINKED_INDICATORS,
  linkDocToIndicators,
  linkedDocsForIndicator,
  linkedIndicatorsForDoc,
  loadGuidelineDocs,
  saveGuidelineDoc,
  validateLinkedIndicatorIds,
  type GuidelineDoc,
} from "../lib/documents";
import { toErrorMessage } from "../lib/errors";

interface IndicatorOption {
  id: string;
  code: string;
  name: string;
  owners: string[];
}

export function DocIndicatorLinkSettingsPage({
  onAction,
}: {
  onAction: (message: string) => void;
}) {
  const { user } = useAuth();
  const { isAdmin } = usePermissions();
  const actorId = user?.staffId ?? "";
  const actorName = user?.name ?? "";
  const [docs, setDocs] = useState<GuidelineDoc[]>([]);
  const [indicators, setIndicators] = useState<IndicatorOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [selectedDocId, setSelectedDocId] = useState("");
  const [draftLinkedIds, setDraftLinkedIds] = useState<string[]>([]);
  const [reverseIndicatorId, setReverseIndicatorId] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [docRows, iSnap] = await Promise.all([
          loadGuidelineDocs(),
          loadRefCollection("indicators"),
        ]);
        if (cancelled) return;
        setDocs(docRows);
        setIndicators(
          iSnap.docs.map((entry) => {
            const data = entry.data() as Record<string, unknown>;
            return {
              id: entry.id,
              code: typeof data.code === "string" ? data.code : entry.id,
              name: typeof data.name === "string" ? data.name : entry.id,
              owners: Array.isArray(data.owners) ? data.owners.map(String) : [],
            };
          }),
        );
      } catch (cause) {
        if (!cancelled)
          setError(
            toErrorMessage(cause, "文件與指標對應設定載入失敗，請確認登入狀態與資料庫連線。"),
          );
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const selectedDoc = docs.find((item) => item.id === selectedDocId) ?? null;
  const sortedDocs = useMemo(
    () =>
      [...docs].sort((a, b) =>
        a.code.localeCompare(b.code, "zh-Hant", { numeric: true }),
      ),
    [docs],
  );
  const sortedIndicators = useMemo(
    () =>
      [...indicators].sort((a, b) =>
        a.code.localeCompare(b.code, "zh-Hant", { numeric: true }),
      ),
    [indicators],
  );
  const reverseLinkedDocs = useMemo(
    () => linkedDocsForIndicator(docs, reverseIndicatorId),
    [docs, reverseIndicatorId],
  );

  const selectDoc = (docId: string) => {
    setSelectedDocId(docId);
    const target = docs.find((item) => item.id === docId);
    setDraftLinkedIds([...(target?.relatedIndicatorIds ?? [])]);
    setError("");
  };

  const toggleIndicator = (indicatorId: string) => {
    setError("");
    setDraftLinkedIds((current) => {
      if (current.includes(indicatorId)) {
        return current.filter((id) => id !== indicatorId);
      }
      if (current.length >= MAX_DOC_LINKED_INDICATORS) {
        setError(
          `對應指標最多 ${MAX_DOC_LINKED_INDICATORS} 支（此文件已選 ${current.length} 支），請先取消一支再勾選。`,
        );
        return current;
      }
      return [...current, indicatorId];
    });
  };

  const saveLink = async () => {
    if (!selectedDoc) return;
    const check = validateLinkedIndicatorIds(draftLinkedIds);
    if (!check.ok) {
      setError(check.reason);
      return;
    }
    setSaving(true);
    setError("");
    try {
      const next = linkDocToIndicators(selectedDoc, draftLinkedIds);
      await saveGuidelineDoc(
        next,
        { id: actorId, name: actorName },
        "設定文件對應指標",
        `${selectedDoc.code}｜${selectedDoc.name}｜對應指標 ${draftLinkedIds.length} 支${draftLinkedIds.length > 0 ? `（${linkedIndicatorsForDoc(next, indicators).map((item) => item.code).join("、")}）` : "（無）"}`,
      );
      setDocs((current) =>
        current.map((item) => (item.id === next.id ? next : item)),
      );
      setDraftLinkedIds([...next.relatedIndicatorIds]);
      onAction(
        `已儲存「${selectedDoc.code}」的對應指標（${next.relatedIndicatorIds.length} 支）`,
      );
    } catch (cause) {
      setError(
        toErrorMessage(cause, "對應設定儲存失敗，請確認系統管理權限與資料庫連線。"),
      );
    } finally {
      setSaving(false);
    }
  };

  const isDirty =
    selectedDoc !== null &&
    JSON.stringify([...draftLinkedIds].sort()) !==
      JSON.stringify([...(selectedDoc.relatedIndicatorIds ?? [])].sort());

  return (
    <div>
      <PageHeading page="doc-indicator-link-settings" />
      {!isAdmin && (
        <section className="panel">
          <p className="settings-note">文件與指標對應設定僅限系統管理員設定。</p>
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
          {!loading && (
            <>
              <p className="settings-note">
                對應關係存在文件主檔（不另建對應表）。修訂提案時一次只能選一支對應指標；如需對應
                2 支，請在本頁設定；已有 2 支時修訂提案整組保留、不可再加。審核表矩陣解析只看類別／子類／流程，不看對應。
              </p>
              <section className="panel" aria-label="依文件設定對應">
                <div className="orgblock-head">
                  <h3>依文件設定對應</h3>
                </div>
                <label className="form-field">
                  選擇文件
                  <select
                    className="text-input"
                    value={selectedDocId}
                    onChange={(event) => selectDoc(event.target.value)}
                    aria-label="選擇文件"
                  >
                    <option value="">（請選一份文件）</option>
                    {sortedDocs.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.code} · {item.name}（已對應 {(item.relatedIndicatorIds ?? []).length} 支）
                      </option>
                    ))}
                  </select>
                </label>
                {selectedDoc && (
                  <>
                    <p className="settings-note">
                      {selectedDoc.code} · {selectedDoc.name} ·{" "}
                      {selectedDoc.category}
                      {selectedDoc.subCategory ? `／${selectedDoc.subCategory}` : ""} · 版次{" "}
                      {selectedDoc.version} · 狀態 {selectedDoc.status}
                    </p>
                    <div className="form-field">
                      對應指標（最多 {MAX_DOC_LINKED_INDICATORS} 支）
                      {sortedIndicators.length === 0 ? (
                        <p className="settings-note">尚無指標資料可對應。</p>
                      ) : (
                        sortedIndicators.map((indicator) => (
                          <label key={indicator.id} className="review-wizard-check">
                            <input
                              type="checkbox"
                              checked={draftLinkedIds.includes(indicator.id)}
                              onChange={() => toggleIndicator(indicator.id)}
                            />{" "}
                            {indicator.code} · {indicator.name}
                          </label>
                        ))
                      )}
                    </div>
                    <div className="capa-action-bar">
                      <button
                        type="button"
                        className="button button-primary"
                        onClick={() => void saveLink()}
                        disabled={saving || !isDirty}
                      >
                        {saving ? "儲存中…" : "儲存對應"}
                      </button>
                      {isDirty ? null : (
                        <span className="settings-note">目前對應與已儲存一致。</span>
                      )}
                    </div>
                  </>
                )}
              </section>

              <section className="panel" aria-label="由指標反查文件">
                <div className="orgblock-head">
                  <h3>由指標反查文件</h3>
                </div>
                <p className="settings-note">
                  選一支指標，列出對應到它的文件（讀各文件的對應設定）。
                </p>
                <label className="form-field">
                  選擇指標
                  <select
                    className="text-input"
                    value={reverseIndicatorId}
                    onChange={(event) => setReverseIndicatorId(event.target.value)}
                    aria-label="選擇指標（反查）"
                  >
                    <option value="">（請選一支指標）</option>
                    {sortedIndicators.map((indicator) => (
                      <option key={indicator.id} value={indicator.id}>
                        {indicator.code} · {indicator.name}
                      </option>
                    ))}
                  </select>
                </label>
                {reverseIndicatorId !== "" &&
                  (reverseLinkedDocs.length === 0 ? (
                    <p className="muted-text">沒有文件對應到這支指標。</p>
                  ) : (
                    <ul className="org-side-list">
                      {reverseLinkedDocs.map((item) => (
                        <li key={item.id} className="org-side-item-row">
                          <span className="org-side-item">
                            <span className="org-side-name">
                              {item.code} · {item.name}
                            </span>
                            <span className="org-side-counts">
                              {item.category}
                              {item.subCategory ? `／${item.subCategory}` : ""} · {item.status}
                            </span>
                          </span>
                          <span className="level-nav-tools">
                            <button
                              type="button"
                              className="text-button"
                              onClick={() => selectDoc(item.id)}
                            >
                              前往設定此文件
                            </button>
                          </span>
                        </li>
                      ))}
                    </ul>
                  ))}
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
