/**
 * 功能大項啟用／停用（v1.89.79，系統設定 → 功能大項，僅系統管理員）。
 *
 * 開關存 systemParams/config 的 featureGroups 欄位（全體共用、雙寫一致）。
 * 停用後：左側功能表隱藏該大項、直接進入該大項頁面顯示「此功能暫時停用」；
 * 資料不刪，其他大項照常（指標資料仍供品管審查使用）。
 * 預設停用：文件指標管理、審核作業（院內文件不能上院外系統）。
 * 系統管理不可停用，避免鎖死無法再開啟。
 */
import { useEffect, useState } from "react";
import { doc, serverTimestamp, setDoc } from "../lib/db";
import { getFirebaseDb } from "../lib/firebase";
import { getCachedRef, SYSTEM_CONFIG_KEY } from "../lib/refCache";
import { getDocCacheFirst } from "../lib/cacheFirst";
import { useAuth } from "../lib/auth";
import { SectionTitle } from "../components/ui";
import {
  FEATURE_GROUPS,
  normalizeFeatureGroupSettings,
  type FeatureGroupKey,
  type FeatureGroupSettings,
} from "../lib/featureGroups";

export function FeatureGroupsSection({
  onAction,
  onChanged,
}: {
  onAction: (message: string) => void;
  /** 儲存成功後通知外層即時更新功能表，不必重新整理 */
  onChanged?: (settings: FeatureGroupSettings) => void;
}) {
  const { user } = useAuth();
  const [settings, setSettings] = useState<FeatureGroupSettings | null>(null);
  const [savingKey, setSavingKey] = useState<FeatureGroupKey | null>(null);

  useEffect(() => {
    let cancelled = false;
    getCachedRef(SYSTEM_CONFIG_KEY, () =>
      getDocCacheFirst(doc(getFirebaseDb(), "systemParams", "config")),
    )
      .then((snap) => {
        if (cancelled) return;
        const data = snap.exists()
          ? (snap.data() as { featureGroups?: unknown })
          : null;
        setSettings(normalizeFeatureGroupSettings(data?.featureGroups));
      })
      .catch(() => {
        if (!cancelled) setSettings(normalizeFeatureGroupSettings(null));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function toggle(key: FeatureGroupKey, label: string, enabled: boolean) {
    if (!settings || !user || savingKey) return;
    const next = normalizeFeatureGroupSettings({ ...settings, [key]: enabled });
    setSavingKey(key);
    try {
      await setDoc(
        doc(getFirebaseDb(), "systemParams", "config"),
        {
          featureGroups: next,
          updatedAt: serverTimestamp(),
          updatedBy: user.staffId,
        },
        { merge: true },
      );
      setSettings(next);
      onChanged?.(next);
      onAction(`「${label}」已${enabled ? "啟用" : "停用"}`);
    } catch {
      onAction("儲存失敗：權限不足或網路異常，請稍後再試");
    } finally {
      setSavingKey(null);
    }
  }

  return (
    <section className="panel" id="feature-groups">
      <SectionTitle
        title="功能大項啟用／停用"
        note="停用後左側功能表隱藏該大項，直接進入也會擋下；資料不刪除，其他大項照常使用"
      />
      <p className="settings-note">
        因院內文件不能上院外系統，「文件指標管理」與「審核作業」預設停用；
        指標資料仍保留並供「品管審查」使用，只是管理與審核介面暫時關閉。
        「系統管理」不可停用，避免無法再開啟其他大項。此設定全體使用者共用，
        變更後其他人重新整理頁面即生效。
      </p>
      {settings === null ? (
        <p className="settings-note">讀取中…</p>
      ) : (
        <dl className="param-list">
          {FEATURE_GROUPS.map((group) => (
            <div className="param-row" key={group.key}>
              <dt>
                {group.label}
                <span className="muted-text">（{group.note}）</span>
              </dt>
              <dd>
                {group.toggleable ? (
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={settings[group.key]}
                      disabled={savingKey !== null}
                      onChange={(e) =>
                        void toggle(group.key, group.label, e.target.checked)
                      }
                      aria-label={`${group.label}啟用`}
                    />
                    <span>
                      {savingKey === group.key
                        ? "儲存中…"
                        : settings[group.key]
                          ? "啟用"
                          : "停用"}
                    </span>
                  </label>
                ) : (
                  <span>啟用（不可停用）</span>
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
