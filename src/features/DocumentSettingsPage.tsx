/**
 * 文件管理設定獨立頁（v1.89.56，設定搬移，覆蓋 v1.89.51；只有管理員看得到／可編輯）：
 * 本頁只留文件類別／子類。送審設定（負責小組、審核關卡）、修審提醒已搬至
 * 審核作業「審核設定」頁，本頁不留提示、不留連結（Q3 B）。
 * 設定存同一份 systemParams/documentApprovalSettings：
 * 文件類別／子類：左右兩個方塊（組織架構版式 .org-layout：左側清單＋
 * 右側詳情；左：文件類別，點選切換；右：該類別的子類，可編輯增減）。
 * 刪除為每列小巧操作（text-button），不做長條大按鈕；刪除類別或子類
 * 不影響已匯入的文件，只影響新增／編輯／匯入時的可選值；舊資料類別
 * 不在新清單時，表單仍保留顯示舊值。
 * 儲存走 updateApprovalSettings 欄位級合併寫入（只寫 categories／subCategories，
 * 先讀最新值再合併，不覆寫審核設定欄位，見 §4.2）。
 */
import { useEffect, useState } from "react";
import { PageHeading } from "../components/ui";
import { useAuth } from "../lib/auth";
import { usePermissions } from "../lib/usePermissions";
import {
  documentCategoryTarget,
  loadApprovalSettings,
  resolveDocumentCategories,
  resolveDocumentSubCategories,
  updateApprovalSettings,
  type DocumentApprovalSettings,
} from "../lib/documents";
import { toErrorMessage } from "../lib/errors";

export function DocumentSettingsPage({ onAction }: { onAction: (message: string) => void }) {
  const { user } = useAuth();
  const { isAdmin } = usePermissions();
  const actorId = user?.staffId ?? "";
  const actorName = user?.name ?? "";
  const [settings, setSettings] = useState<DocumentApprovalSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [categories, setCategories] = useState<string[]>([]);
  const [selectedCategory, setSelectedCategory] = useState("");
  const [newCategory, setNewCategory] = useState("");
  const [subLists, setSubLists] = useState<Record<string, string[]>>({});
  const [newSubCategory, setNewSubCategory] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const loaded = await loadApprovalSettings();
        if (cancelled) return;
        setSettings(loaded);
        const labels = resolveDocumentCategories(loaded);
        setCategories(labels);
        setSelectedCategory(labels[0] ?? "");
        setSubLists(resolveDocumentSubCategories(loaded.subCategories, labels));
      } catch (cause) {
        if (!cancelled) setError(toErrorMessage(cause, "文件管理設定載入失敗，請確認登入狀態與資料庫連線。"));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const selectedSubs = subLists[selectedCategory] ?? [];

  const addCategory = () => {
    const label = newCategory.trim();
    if (!label) return;
    if (categories.includes(label)) {
      setError(`文件類別「${label}」已在清單內。`);
      return;
    }
    setError("");
    setCategories((current) => [...current, label]);
    setSubLists((current) => ({ ...current, [label]: [] }));
    setSelectedCategory(label);
    setNewCategory("");
  };

  const removeCategory = (label: string) => {
    setCategories((current) => {
      const next = current.filter((item) => item !== label);
      if (selectedCategory === label) setSelectedCategory(next[0] ?? "");
      return next;
    });
    setSubLists((current) => {
      const next = { ...current };
      delete next[label];
      return next;
    });
  };

  const addSubCategory = () => {
    const item = newSubCategory.trim();
    if (!item || !selectedCategory) return;
    if (selectedSubs.includes(item)) {
      setError(`子類「${item}」已在「${selectedCategory}」清單內。`);
      return;
    }
    setError("");
    setSubLists((current) => ({
      ...current,
      [selectedCategory]: [...(current[selectedCategory] ?? []), item],
    }));
    setNewSubCategory("");
  };

  const removeSubCategory = (item: string) => {
    if (!selectedCategory) return;
    setSubLists((current) => ({
      ...current,
      [selectedCategory]: (current[selectedCategory] ?? []).filter((entry) => entry !== item),
    }));
  };

  /** 子類：依底層類別 key 存；兩標籤共用同一底層類別時，兩份清單取聯集。 */
  const mergedSubCategories = (): Record<string, string[]> => {
    const next: Record<string, string[]> = {};
    for (const label of categories) {
      const target = documentCategoryTarget(label);
      const key = target.category;
      const merged = [...(next[key] ?? [])];
      for (const item of subLists[label] ?? []) if (!merged.includes(item)) merged.push(item);
      next[key] = merged;
    }
    return next;
  };

  const saveSettings = async (): Promise<boolean> => {
    if (!settings) return false;
    if (categories.length === 0) {
      setError("文件類別至少須保留一項。");
      return false;
    }
    setSaving(true);
    setError("");
    try {
      const next = await updateApprovalSettings(
        {
          categories: [...categories],
          subCategories: mergedSubCategories(),
        },
        { id: actorId, name: actorName },
      );
      setSettings(next);
      onAction("文件管理設定已儲存（只影響新增／編輯／匯入時的可選值與新案，已匯入的文件與已送審案件不受影響）");
      return true;
    } catch (cause) {
      setError(toErrorMessage(cause, "設定儲存失敗，請確認系統管理權限與資料庫連線。"));
      return false;
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeading page="document-settings" />
      {!isAdmin && (
        <section className="panel">
          <p className="settings-note">文件管理設定僅限系統管理員設定。</p>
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
                左側選文件類別、右側編輯該類別的子類。刪除類別或子類不影響已匯入的文件，只影響新增／編輯／匯入時的可選值；舊資料類別或子類不在新清單時，表單仍保留顯示舊值。
              </p>
              {/* 文件類別／子類：左右兩個方塊（組織架構版式），v1.89.52 各 50%。 */}
              <div className="org-layout settings-half-layout">
                <section className="panel" aria-label="文件類別">
                  <div className="orgblock-head">
                    <h3>文件類別</h3>
                  </div>
                  <p className="settings-note">
                    點選左側類別，右側編輯該類別的子類。
                  </p>
                  <ul className="org-side-list">
                    {categories.map((label) => (
                      <li key={label} className="org-side-item-row">
                        <button
                          type="button"
                          className={`org-side-item${selectedCategory === label ? " is-selected" : ""}`}
                          onClick={() => setSelectedCategory(label)}
                          aria-pressed={selectedCategory === label}
                        >
                          <span className="org-side-name">{label}</span>
                          <span className="org-side-counts">
                            子類 {(subLists[label] ?? []).length} 個
                            {documentCategoryTarget(label).subCategory
                              ? ` · 對應底層：${documentCategoryTarget(label).category}／${documentCategoryTarget(label).subCategory}`
                              : ` · 對應底層：${documentCategoryTarget(label).category}`}
                          </span>
                        </button>
                        <span className="level-nav-tools">
                          <button
                            type="button"
                            className="text-button"
                            onClick={() => removeCategory(label)}
                            disabled={categories.length <= 1}
                            title="刪除此類別"
                            aria-label={`刪除文件類別 ${label}`}
                          >
                            刪除
                          </button>
                        </span>
                      </li>
                    ))}
                  </ul>
                  <div className="org-side-add">
                    <div className="capa-action-bar">
                      <input
                        className="text-input"
                        value={newCategory}
                        onChange={(event) => setNewCategory(event.target.value)}
                        placeholder="新增文件類別名稱"
                        aria-label="新增文件類別名稱"
                      />
                      <button type="button" className="button button-outline button-sm" onClick={addCategory}>
                        新增類別
                      </button>
                    </div>
                  </div>
                </section>

                <div className="org-detail">
                  <section className="panel" aria-label="子類">
                    <div className="orgblock-head">
                      <h3>子類{selectedCategory ? `：${selectedCategory}` : ""}</h3>
                    </div>
                    <p className="settings-note">
                      依左側選中的文件類別顯示／編輯；刪除子類不影響已匯入的文件。
                    </p>
                    {selectedCategory === "" ? (
                      <p className="muted-text">請先在左側選擇文件類別。</p>
                    ) : selectedSubs.length === 0 ? (
                      <p className="muted-text">此類別尚無子類（留空＝該類別無子類）。</p>
                    ) : (
                      <ul className="org-side-list">
                        {selectedSubs.map((item) => (
                          <li key={item} className="org-side-item-row">
                            <span className="org-side-item">
                              <span className="org-side-name">{item}</span>
                            </span>
                            <span className="level-nav-tools">
                              <button
                                type="button"
                                className="text-button"
                                onClick={() => removeSubCategory(item)}
                                title="刪除此子類"
                                aria-label={`刪除子類 ${item}`}
                              >
                                刪除
                              </button>
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {selectedCategory !== "" && (
                      <div className="org-side-add">
                        <div className="capa-action-bar">
                          <input
                            className="text-input"
                            value={newSubCategory}
                            onChange={(event) => setNewSubCategory(event.target.value)}
                            placeholder="新增子類名稱"
                            aria-label="新增子類名稱"
                          />
                          <button type="button" className="button button-outline button-sm" onClick={addSubCategory}>
                            新增子類
                          </button>
                        </div>
                      </div>
                    )}
                  </section>
                </div>
              </div>

              <div className="capa-action-bar">
                <button
                  type="button"
                  className="button button-primary"
                  onClick={() => void saveSettings()}
                  disabled={saving || !settings}
                >
                  {saving ? "儲存中…" : "儲存設定"}
                </button>
              </div>
              <p className="settings-note">
                註：舊文件若類別不在新清單，表單仍顯示舊值。
              </p>
            </>
          )}
        </>
      )}
    </div>
  );
}
