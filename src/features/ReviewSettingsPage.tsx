/**
 * 審核設定頁（v1.89.57，設定搬移：審核作業區唯一審核設定入口，僅管理員）。
 * 同一頁兩區（順序即頁面順序；原第 2 區「審核流程公版」與第 3 區
 * 「每類別／每單位審核關卡」已於 v1.89.63 移除——公版改為獨立「審核流程設定」
 * 頁的共通流程模板，關卡設定移到「設定負責小組」內各類審核流程設定；
 * 舊的每類別流程設定不遷移，管理者須重新帶入模板設定；
 * v1.89.66：「指標送審方式」區已移除——指標流程已在六大類的審核流程
 * 設定內各自設定，不再另設共用／分開）：
 * (1) 負責小組（現有，六類全列，SubCategoryFlowSettings，含各類審核流程設定）。
 * (2) 修審提醒單一設定（Q2 A 合併後：文件與指標共用同一套 settings.review）。
 * 五關呈現（wizard steps）現寫死於 reviewFormWizard.ts，不可編，僅決定關鏈可編。
 * 各區儲存一律走 updateApprovalSettings 欄位級合併寫入（先讀最新值再合併），
 * 不得以頁面舊快照覆寫他人欄位（§4.2）。入口僅管理員（權限鍵 page.admin；
 * 頁內再以 isAdmin 擋一次，與現行 ReviewSettingsPage 一致）。
 */
import { useEffect, useState } from "react";
import { PageHeading } from "../components/ui";
import { useAuth } from "../lib/auth";
import { usePermissions } from "../lib/usePermissions";
import {
  formatRemindDaysBefore,
  loadApprovalSettings,
  normalizePerCategoryReviewReminder,
  parseRemindDaysBefore,
  updateApprovalSettings,
  type DocumentApprovalSettings,
} from "../lib/documents";
import { toErrorMessage } from "../lib/errors";
import SubCategoryFlowSettings from "./SubCategoryFlowSettings";

interface ReminderDraft {
  daysText: string;
  annualReviewMonths: number;
  revisionIntervalMonths: number;
}

function reminderDraftFrom(settings: DocumentApprovalSettings): ReminderDraft {
  const review = settings.review;
  return {
    daysText: formatRemindDaysBefore(review.remindDaysBefore),
    annualReviewMonths: review.annualReviewMonths,
    revisionIntervalMonths: review.revisionIntervalMonths,
  };
}

export function ReviewSettingsPage({ onAction }: { onAction: (message: string) => void }) {
  const { user } = useAuth();
  const { isAdmin } = usePermissions();
  const actorId = user?.staffId ?? "";
  const actorName = user?.name ?? "";
  const [settings, setSettings] = useState<DocumentApprovalSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  // (2) 修審提醒草稿
  const [reminder, setReminder] = useState<ReminderDraft>({
    daysText: "30",
    annualReviewMonths: 12,
    revisionIntervalMonths: 36,
  });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const loaded = await loadApprovalSettings();
        if (cancelled) return;
        setSettings(loaded);
        setReminder(reminderDraftFrom(loaded));
      } catch (cause) {
        if (!cancelled) setError(toErrorMessage(cause, "審核設定載入失敗，請確認登入狀態與資料庫連線。"));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const saveReminder = async () => {
    if (!settings) return;
    const single = normalizePerCategoryReviewReminder({
      remindDaysBefore: parseRemindDaysBefore(reminder.daysText),
      annualReviewMonths: reminder.annualReviewMonths,
      revisionIntervalMonths: reminder.revisionIntervalMonths,
    });
    setSaving(true);
    setError("");
    try {
      const next = await updateApprovalSettings(
        {
          review: {
            ...settings.review,
            remindDaysBefore: single.remindDaysBefore,
            remindTimes: single.remindDaysBefore.length,
            annualReviewMonths: single.annualReviewMonths,
            revisionIntervalMonths: single.revisionIntervalMonths,
          },
        },
        { id: actorId, name: actorName },
      );
      setSettings(next);
      onAction("修審提醒已儲存（文件與指標共用同一套設定，只影響到期日計算）");
    } catch (cause) {
      setError(toErrorMessage(cause, "設定儲存失敗，請確認系統管理權限與資料庫連線。"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeading page="review-settings" />
      {/* 送審設定原本只對管理員開放；非管理員不應看到入口，此處為防禦性再擋一次。 */}
      {!isAdmin && (
        <section className="panel">
          <p className="settings-note">送審設定僅限系統管理員設定。</p>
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
                審核相關設定集中在此頁：負責小組（含各類審核流程設定）、修審提醒（文件與指標共用同一套）。改設定只影響新案，已送審案件照建案時快照走完。審核流程模板請見側邊欄「審核流程設定」。五關呈現（申請單位填寫、確認事項、專業審查1、專業審查2、行政審查）為固定流程，不可編輯。
              </p>

              {/* (1) 負責小組 */}
              <section className="panel">
                <h2>負責小組</h2>
                <SubCategoryFlowSettings
                  settings={settings}
                  actor={{ id: actorId, name: actorName }}
                  onSaved={(next) => {
                    setSettings(next);
                    onAction("送審設定已儲存（只影響該類的新案，已送審案件不受影響）");
                  }}
                  onError={setError}
                />
              </section>

              {/* (2) 修審提醒單一設定 */}
              <section className="panel">
                <h2>修審提醒設定</h2>
                <p className="settings-note">
                  文件與指標共用同一套設定（到期提醒以頓號分隔，例如「30、14、7」就是提醒 3 次；提醒次數自動等於個數；修訂間隔預設 36 個月、審閱間隔預設 12 個月）。修訂到期日＝修訂日期（無則制定日期）＋修訂間隔月數；審閱到期日＝審閱日期（無則制定日期）＋審閱間隔月數。
                </p>
                <div className="capa-form-grid two">
                  <label className="form-field">
                    到期提醒（天，到期前幾天，以頓號分隔）
                    <input
                      className="text-input"
                      value={reminder.daysText}
                      onChange={(event) =>
                        setReminder((current) => ({ ...current, daysText: event.target.value }))
                      }
                      placeholder="例如 30、14、7"
                    />
                  </label>
                  <label className="form-field">
                    提醒次數（自動等於到期提醒個數）
                    <input
                      className="text-input"
                      value={parseRemindDaysBefore(reminder.daysText).length}
                      disabled
                      aria-label="提醒次數"
                    />
                  </label>
                  <label className="form-field">
                    修訂間隔（月）
                    <input
                      type="number"
                      min={1}
                      className="text-input"
                      value={reminder.revisionIntervalMonths}
                      onChange={(event) =>
                        setReminder((current) => ({
                          ...current,
                          revisionIntervalMonths: Number(event.target.value),
                        }))
                      }
                    />
                  </label>
                  <label className="form-field">
                    審閱間隔（月）
                    <input
                      type="number"
                      min={1}
                      className="text-input"
                      value={reminder.annualReviewMonths}
                      onChange={(event) =>
                        setReminder((current) => ({
                          ...current,
                          annualReviewMonths: Number(event.target.value),
                        }))
                      }
                    />
                  </label>
                </div>
                <div className="capa-action-bar">
                  <button
                    type="button"
                    className="button button-primary"
                    onClick={() => void saveReminder()}
                    disabled={saving}
                  >
                    {saving ? "儲存中…" : "儲存修審提醒"}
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
