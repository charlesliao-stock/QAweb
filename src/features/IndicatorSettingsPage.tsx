/**
 * 指標管理設定獨立頁（v1.89.50，2026-12-08 定案；只有管理員看得到／可編輯）：
 * 設定存同一份 systemParams/documentApprovalSettings 的 indicator 欄位：
 * (1) 品管組別：取消這邊的設定，改用「組織與人員管理」裡的品管組（兩邊
 *     共用同一份清單；本頁只列出品管組供對照，不另做可編輯清單）。
 * (2) 子類：可編輯增減項目（頓號分隔），初始值為指標 3 子類（結構類／
 *     過程類／結果類），不混到文件子類。
 * (3) 修審提醒設定：每個分開單位各一套（分開維度見送審設定）；共用設定時
 *     只有一套。欄位同文件：到期提醒（天，頓號分隔，預設 30；提醒次數
 *     自動等於個數）、修訂間隔（月，預設 36）、審閱間隔（月，預設 12）。
 * (4) 送審設定：可選「共用設定」或「分開設定」；分開設定時可選「依品管組」
 *     或「依子類」分開設定；一樣可以選品管組／工作小組（負責小組沿用
 *     文件送審設定那套負責組別設定）。預設為共用設定（沿用現行同一套 v3
 *     邏輯），切換成分開設定後才按所選維度分開；本頁明示目前是共用還是
 *     分開、以及分開的維度。
 */
import { useEffect, useMemo, useState } from "react";
import { PageHeading } from "../components/ui";
import { useAuth } from "../lib/auth";
import { usePermissions } from "../lib/usePermissions";
import {
  DEFAULT_INDICATOR_APPROVAL_SETTINGS,
  V3_APPROVAL_TEMPLATE_STEPS,
  cloneTemplateSteps,
  formatRemindDaysBefore,
  loadApprovalSettings,
  normalizeIndicatorApprovalSettings,
  normalizePerCategoryReviewReminder,
  parseRemindDaysBefore,
  resolveIndicatorApprovalTemplateSteps,
  resolveIndicatorReviewSettings,
  resolveIndicatorSubCategories,
  saveApprovalSettings,
  validateTemplateSteps,
  type DocumentApprovalSettings,
  type DocumentApprovalTemplateStep,
  type IndicatorApprovalMode,
  type IndicatorApprovalSplitBy,
  type PerCategoryReviewReminder,
} from "../lib/documents";
import { topLevelGroups, type OrgGroupInput } from "../lib/orgStructure";
import { loadRefCollection } from "../lib/refLoad";
import { toErrorMessage } from "../lib/errors";
import { ApprovalStepsEditor } from "./ApprovalStepsEditor";

function parseListText(text: string): string[] {
  const out: string[] = [];
  for (const part of (text ?? "").split(/[、，,;\n]+/)) {
    const item = part.trim();
    if (item && !out.includes(item)) out.push(item);
  }
  return out;
}

interface ReminderDraft {
  daysText: string;
  annualReviewMonths: number;
  revisionIntervalMonths: number;
}

function reminderDraftFrom(
  settings: DocumentApprovalSettings,
  unitKey: string,
): ReminderDraft {
  const resolved = resolveIndicatorReviewSettings(settings, unitKey);
  return {
    daysText: formatRemindDaysBefore(resolved.remindDaysBefore),
    annualReviewMonths: resolved.annualReviewMonths,
    revisionIntervalMonths: resolved.revisionIntervalMonths,
  };
}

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
  const [mode, setMode] = useState<IndicatorApprovalMode>("共用設定");
  const [splitBy, setSplitBy] = useState<IndicatorApprovalSplitBy>("依品管組");
  const [subCategoryText, setSubCategoryText] = useState("");
  const [reminders, setReminders] = useState<Record<string, ReminderDraft>>({});
  const [stepsByUnit, setStepsByUnit] = useState<Record<string, DocumentApprovalTemplateStep[]>>({});

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const loaded = await loadApprovalSettings();
        if (cancelled) return;
        setSettings(loaded);
        const indicator = loaded.indicator ?? { ...DEFAULT_INDICATOR_APPROVAL_SETTINGS };
        setMode(indicator.mode);
        setSplitBy(indicator.splitBy);
        setSubCategoryText(resolveIndicatorSubCategories(loaded).join("、"));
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

  /** 分開單位清單：共用設定只有「共用設定」一單位；分開時依所選維度列出。 */
  const unitKeys: { key: string; label: string }[] = useMemo(() => {
    if (mode !== "分開設定") return [{ key: "共用設定", label: "共用設定" }];
    if (splitBy === "依品管組") {
      return topGroups.map((group) => ({ key: group.id, label: group.name }));
    }
    return parseListText(subCategoryText).map((item) => ({ key: item, label: item }));
  }, [mode, splitBy, topGroups, subCategoryText]);

  // 分開單位清單變動時，補齊各單位的提醒與關卡草稿（未設定者沿用共用／預設）。
  useEffect(() => {
    if (!settings) return;
    setReminders((current) => {
      const next = { ...current };
      for (const unit of unitKeys) {
        if (!next[unit.key]) next[unit.key] = reminderDraftFrom(settings, unit.key);
      }
      return next;
    });
    setStepsByUnit((current) => {
      const next = { ...current };
      for (const unit of unitKeys) {
        if (!next[unit.key]) {
          next[unit.key] = resolveIndicatorApprovalTemplateSteps(settings, {
            groupId: splitBy === "依品管組" ? unit.key : "",
            subCategory: splitBy === "依子類" ? unit.key : "",
          });
        }
      }
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings, unitKeys.map((unit) => unit.key).join("|")]);

  const saveSettings = async () => {
    if (!settings) return;
    const subCategories = parseListText(subCategoryText);
    if (subCategories.length === 0) {
      setError("指標子類至少須保留一項。");
      return;
    }
    const nextReviewReminders: Record<string, PerCategoryReviewReminder> = {
      ...(settings.indicator?.reviewReminders ?? {}),
    };
    for (const unit of unitKeys) {
      const draft = reminders[unit.key] ?? reminderDraftFrom(settings, unit.key);
      nextReviewReminders[unit.key] = normalizePerCategoryReviewReminder({
        remindDaysBefore: parseRemindDaysBefore(draft.daysText),
        annualReviewMonths: draft.annualReviewMonths,
        revisionIntervalMonths: draft.revisionIntervalMonths,
      });
    }
    const nextTemplatesByGroup: Record<string, DocumentApprovalTemplateStep[]> = {
      ...(settings.indicator?.templatesByGroup ?? {}),
    };
    const nextTemplatesBySubCategory: Record<string, DocumentApprovalTemplateStep[]> = {
      ...(settings.indicator?.templatesBySubCategory ?? {}),
    };
    if (mode === "分開設定") {
      for (const unit of unitKeys) {
        const steps = stepsByUnit[unit.key] ?? cloneTemplateSteps(V3_APPROVAL_TEMPLATE_STEPS);
        const check = validateTemplateSteps(steps);
        if (!check.ok) {
          setError(`「${unit.label}」送審關卡設定有誤：${check.reason}`);
          return;
        }
        if (splitBy === "依品管組") nextTemplatesByGroup[unit.key] = cloneTemplateSteps(steps);
        else nextTemplatesBySubCategory[unit.key] = cloneTemplateSteps(steps);
      }
    }
    setSaving(true);
    setError("");
    try {
      const next: DocumentApprovalSettings = {
        ...settings,
        indicator: normalizeIndicatorApprovalSettings({
          mode,
          splitBy,
          subCategories,
          reviewReminders: nextReviewReminders,
          templatesByGroup: nextTemplatesByGroup,
          templatesBySubCategory: nextTemplatesBySubCategory,
        }),
      };
      await saveApprovalSettings(next, { id: actorId, name: actorName });
      setSettings(next);
      onAction(
        mode === "共用設定"
          ? "指標管理設定已儲存（目前為共用設定，沿用文件同一套送審邏輯）"
          : `指標管理設定已儲存（目前為分開設定，${splitBy}分開）`,
      );
    } catch (cause) {
      setError(toErrorMessage(cause, "設定儲存失敗，請確認系統管理權限與資料庫連線。"));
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
                目前送審設定：{mode === "共用設定" ? "共用設定（沿用文件同一套 v3 送審邏輯）" : `分開設定（${splitBy}分開設定）`}。
              </p>
              <section className="panel">
                <h2>品管組別</h2>
                <p className="settings-note">
                  品管組別改用「組織與人員管理」裡的品管組（兩邊共用同一份清單）；本頁不另設品管組別編輯區，如需增減品管組請到「組織與人員管理」。
                </p>
                {topGroups.length === 0 ? (
                  <p className="muted-text">尚未載入品管組（請確認組織與人員管理資料）。</p>
                ) : (
                  <p>{topGroups.map((group) => group.name).join("、")}</p>
                )}
              </section>

              <section className="panel">
                <h2>子類</h2>
                <p className="settings-note">
                  可編輯增減項目（以頓號分隔；留空＝無子類）。初始值為指標 3 子類（結構類、過程類、結果類），不混到文件子類；刪除子類不影響已匯入的指標。
                </p>
                <label className="form-field">
                  指標子類
                  <input
                    className="text-input"
                    value={subCategoryText}
                    onChange={(event) => setSubCategoryText(event.target.value)}
                    placeholder="例如 結構類、過程類、結果類"
                  />
                </label>
              </section>

              <section className="panel">
                <h2>修審提醒設定</h2>
                <p className="settings-note">
                  每個分開單位各一套（{mode === "共用設定" ? "目前為共用設定，只有一套" : `目前為分開設定，${splitBy}各一套`}）。到期提醒（單位：天，到期前幾天，以頓號分隔，例如「30、14、7」就是提醒 3 次）；提醒次數自動等於個數；修訂間隔（月，預設 36）、審閱間隔（月，預設 12）。
                </p>
                {unitKeys.map((unit) => {
                  const draft = reminders[unit.key] ?? reminderDraftFrom(settings, unit.key);
                  const count = parseRemindDaysBefore(draft.daysText).length;
                  return (
                    <div key={unit.key}>
                      <h4>{unit.label}</h4>
                      <div className="capa-form-grid two">
                        <label className="form-field">
                          到期提醒（天，到期前幾天，以頓號分隔）
                          <input
                            className="text-input"
                            value={draft.daysText}
                            onChange={(event) =>
                              setReminders((current) => ({
                                ...current,
                                [unit.key]: { ...draft, daysText: event.target.value },
                              }))
                            }
                            placeholder="例如 30、14、7"
                          />
                        </label>
                        <label className="form-field">
                          提醒次數（自動等於到期提醒個數）
                          <input className="text-input" value={count} disabled aria-label={`${unit.label}提醒次數`} />
                        </label>
                        <label className="form-field">
                          修訂間隔（月）
                          <input
                            type="number"
                            min={1}
                            className="text-input"
                            value={draft.revisionIntervalMonths}
                            onChange={(event) =>
                              setReminders((current) => ({
                                ...current,
                                [unit.key]: {
                                  ...draft,
                                  revisionIntervalMonths: Number(event.target.value),
                                },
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
                            value={draft.annualReviewMonths}
                            onChange={(event) =>
                              setReminders((current) => ({
                                ...current,
                                [unit.key]: {
                                  ...draft,
                                  annualReviewMonths: Number(event.target.value),
                                },
                              }))
                            }
                          />
                        </label>
                      </div>
                    </div>
                  );
                })}
              </section>

              <section className="panel">
                <h2>送審設定</h2>
                <p className="settings-note">
                  目前為{mode === "共用設定" ? "共用設定（沿用文件同一套 v3 送審邏輯）" : `分開設定（${splitBy}分開設定）`}。切換成分開設定後，才按所選維度分開設定關卡；未設定該單位者沿用共用設定。
                </p>
                <div className="capa-form-grid two">
                  <label className="form-field">
                    送審設定方式
                    <select
                      className="text-input"
                      value={mode}
                      onChange={(event) => setMode(event.target.value as IndicatorApprovalMode)}
                    >
                      <option value="共用設定">共用設定（沿用文件同一套）</option>
                      <option value="分開設定">分開設定</option>
                    </select>
                  </label>
                  <label className="form-field">
                    分開設定的維度（分開設定時才生效）
                    <select
                      className="text-input"
                      value={splitBy}
                      disabled={mode !== "分開設定"}
                      onChange={(event) => setSplitBy(event.target.value as IndicatorApprovalSplitBy)}
                    >
                      <option value="依品管組">依品管組</option>
                      <option value="依子類">依子類</option>
                    </select>
                  </label>
                </div>
                {mode === "分開設定" &&
                  unitKeys.map((unit) => (
                    <ApprovalStepsEditor
                      key={unit.key}
                      label={unit.label}
                      steps={stepsByUnit[unit.key] ?? cloneTemplateSteps(V3_APPROVAL_TEMPLATE_STEPS)}
                      onChange={(next) =>
                        setStepsByUnit((current) => ({ ...current, [unit.key]: next }))
                      }
                    />
                  ))}
              </section>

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
