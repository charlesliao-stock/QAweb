/**
 * 指標管理設定獨立頁（v1.89.56，設定搬移，覆蓋 v1.89.51；只有管理員看得到／可編輯）：
 * 本頁只留品管組別對照（唯讀）與指標子類。送審設定（負責小組、審核關卡）、
 * 修審提醒已搬至審核作業「審核設定」頁，本頁不留提示、不留連結（Q3 B）。
 * 指標送審方式（共用／分開）已於 v1.89.66 移除：指標流程在六大類的
 * 審核流程設定內各自設定，不再另設共用／分開（舊存值保留在資料裡、
 * 解析器不再讀取，見 documents.ts）。
 * 設定存同一份 systemParams/documentApprovalSettings 的 indicator 欄位：
 * 品管組別／子類：左右兩個方塊（組織架構版式 .org-layout：左側清單＋
 * 右側詳情；左：品管組別，改用「組織與人員管理」裡的品管組，只列出供
 * 對照、不可編輯；右：子類，可編輯增減項目）。刪除為每列小巧操作
 * （text-button），不做長條大按鈕；初始值為指標 3 子類（結構類／過程類／
 * 結果類），不混到文件子類；刪除子類不影響已匯入的指標。
 * 儲存走 updateApprovalSettings 欄位級合併寫入（只寫 indicator.subCategories，
 * 先讀最新值再合併，不覆寫審核設定欄位，見 §4.2）。
 */
import { useEffect, useMemo, useState } from "react";
import { PageHeading } from "../components/ui";
import { useAuth } from "../lib/auth";
import { usePermissions } from "../lib/usePermissions";
import {
  loadApprovalSettings,
  resolveIndicatorSubCategories,
  updateApprovalSettings,
  type DocumentApprovalSettings,
} from "../lib/documents";
import { topLevelGroups, type OrgGroupInput } from "../lib/orgStructure";
import { loadRefCollection } from "../lib/refLoad";
import { toErrorMessage } from "../lib/errors";

export function IndicatorSettingsPage({ onAction }: { onAction: (message: string) => void }) {
  const { user } = useAuth();
  const { isAdmin } = usePermissions();
  const actorId = user?.staffId ?? "";
  const actorName = user?.name ?? "";
  const [settings, setSettings] = useState<DocumentApprovalSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [groups, setGroups] = useState<OrgGroupInput[]>([]);
  const [subCategories, setSubCategories] = useState<string[]>([]);
  const [newSubCategory, setNewSubCategory] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const loaded = await loadApprovalSettings();
        if (cancelled) return;
        setSettings(loaded);
        setSubCategories(resolveIndicatorSubCategories(loaded));
      } catch (cause) {
        if (!cancelled) setError(toErrorMessage(cause, "指標管理設定載入失敗，請確認登入狀態與資料庫連線。"));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    (async () => {
      try {
        const snap = await loadRefCollection("groups");
        if (cancelled) return;
        setGroups(
          snap.docs.map((d) => {
            const data = d.data() as Record<string, unknown>;
            return {
              id: d.id,
              name: typeof data.name === "string" ? data.name : d.id,
              parentGroupId: typeof data.parentGroupId === "string" ? data.parentGroupId : "",
              reportChain: Array.isArray(data.reportChain) ? data.reportChain.map(String) : [],
            };
          }),
        );
      } catch {
        if (!cancelled) setGroups([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const topGroups = useMemo(() => topLevelGroups(groups), [groups]);

  const addSubCategory = () => {
    const item = newSubCategory.trim();
    if (!item) return;
    if (subCategories.includes(item)) {
      setError(`指標子類「${item}」已在清單內。`);
      return;
    }
    setError("");
    setSubCategories((current) => [...current, item]);
    setNewSubCategory("");
  };

  const removeSubCategory = (item: string) => {
    setSubCategories((current) => current.filter((entry) => entry !== item));
  };

  const saveSettings = async (): Promise<boolean> => {
    if (!settings) return false;
    if (subCategories.length === 0) {
      setError("指標子類至少須保留一項。");
      return false;
    }
    setSaving(true);
    setError("");
    try {
      const next = await updateApprovalSettings(
        { indicator: { subCategories: [...subCategories] } },
        { id: actorId, name: actorName },
      );
      setSettings(next);
      onAction("指標管理設定已儲存（只影響新增／編輯／匯入時的可選值，已匯入的指標與已送審案件不受影響）");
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
      <PageHeading page="indicator-settings" />
      {!isAdmin && (
        <section className="panel">
          <p className="settings-note">指標管理設定僅限系統管理員設定。</p>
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
                左側品管組供對照、不可編輯，右側編輯指標子類；刪除子類不影響已匯入的指標。
              </p>
              {/* 品管組別／子類：左右兩個方塊（組織架構版式），v1.89.52 各 50%。 */}
              <div className="org-layout settings-half-layout">
                <section className="panel" aria-label="品管組別">
                  <div className="orgblock-head">
                    <h3>品管組別</h3>
                  </div>
                  <p className="settings-note">
                    品管組別改用「組織與人員管理」裡的品管組（兩邊共用同一份清單）；本頁不另設品管組別編輯區，如需增減品管組請到「組織與人員管理」。
                  </p>
                  {topGroups.length === 0 ? (
                    <p className="muted-text">尚未載入品管組（請確認組織與人員管理資料）。</p>
                  ) : (
                    <ul className="org-side-list">
                      {topGroups.map((group) => (
                        <li key={group.id} className="org-side-item-row">
                          <span className="org-side-item">
                            <span className="org-side-name">{group.name}</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <div className="org-detail">
                  <section className="panel" aria-label="子類">
                    <div className="orgblock-head">
                      <h3>子類</h3>
                    </div>
                    <p className="settings-note">
                      可編輯增減項目。初始值為指標 3 子類（結構類、過程類、結果類），不混到文件子類；刪除子類不影響已匯入的指標。
                    </p>
                    {subCategories.length === 0 ? (
                      <p className="muted-text">尚無子類（至少須保留一項）。</p>
                    ) : (
                      <ul className="org-side-list">
                        {subCategories.map((item) => (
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
            </>
          )}
        </>
      )}
    </div>
  );
}
