/**
 * 文件管理設定獨立頁（v1.89.50，2026-12-08 定案；只有管理員看得到／可編輯）：
 * 四個方塊在同一頁，設定存同一份 systemParams/documentApprovalSettings：
 * (1) 文件類別：可編輯增減（六類為初始值，不內建寫死為唯一來源）；
 *     刪除類別不影響已匯入的文件，只影響新增／編輯／匯入時的可選值；
 *     舊資料類別不在新清單時，表單仍保留顯示舊值。
 * (2) 子類：依文件類別分，各類別各自一份清單（頓號分隔）；刪除子類不影響已匯入文件。
 * (3) 修審提醒設定：每個文件類別各一套（到期提醒天數以頓號分隔，
 *     提醒次數自動等於個數、畫面顯示次數，不另設次數輸入欄；修訂間隔月
 *     預設 36、審閱間隔月預設 12；未設定的類別沿用預設值）。
 * (4) 送審設定：每個文件類別各自對應負責的工作小組、送審關卡（可自訂
 *     關卡增減／順序，例如某類別不走專家審查）；未設定者沿用 v3 預設八關。
 * 負責工作小組由 SubCategoryFlowSettings 各自儲存；其餘三個方塊與關卡
 * 以同一顆「儲存設定」按鈕儲存。
 */
import { useEffect, useMemo, useState } from "react";
import { PageHeading } from "../components/ui";
import { useAuth } from "../lib/auth";
import { usePermissions } from "../lib/usePermissions";
import {
  DEFAULT_PER_CATEGORY_REVIEW_REMINDER,
  V3_APPROVAL_TEMPLATE_STEPS,
  cloneTemplateSteps,
  documentCategoryTarget,
  formatRemindDaysBefore,
  loadApprovalSettings,
  normalizePerCategoryReviewReminder,
  parseRemindDaysBefore,
  resolveApprovalTemplateSteps,
  resolveDocumentCategories,
  resolveDocumentSubCategories,
  resolveReviewSettingsForCategory,
  saveApprovalSettings,
  type SubCategoryFlowTarget,
  templateKeyFor,
  validateTemplateSteps,
  type DocumentApprovalSettings,
  type DocumentApprovalTemplateStep,
  type PerCategoryReviewReminder,
} from "../lib/documents";
import { toErrorMessage } from "../lib/errors";
import SubCategoryFlowSettings from "./SubCategoryFlowSettings";
import { ApprovalStepsEditor } from "./ApprovalStepsEditor";

/** 頓號文字轉清單（去空白、去空字串、去重）。 */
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
  label: string,
): ReminderDraft {
  const resolved = resolveReviewSettingsForCategory(settings, label);
  return {
    daysText: formatRemindDaysBefore(resolved.remindDaysBefore),
    annualReviewMonths: resolved.annualReviewMonths,
    revisionIntervalMonths: resolved.revisionIntervalMonths,
  };
}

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
  const [newCategory, setNewCategory] = useState("");
  const [subCategoryText, setSubCategoryText] = useState<Record<string, string>>({});
  const [reminders, setReminders] = useState<Record<string, ReminderDraft>>({});
  const [stepsByKey, setStepsByKey] = useState<Record<string, DocumentApprovalTemplateStep[]>>({});

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const loaded = await loadApprovalSettings();
        if (cancelled) return;
        setSettings(loaded);
        const labels = resolveDocumentCategories(loaded);
        setCategories(labels);
        const subs = resolveDocumentSubCategories(loaded.subCategories, labels);
        const subText: Record<string, string> = {};
        const reminderDrafts: Record<string, ReminderDraft> = {};
        const steps: Record<string, DocumentApprovalTemplateStep[]> = {};
        for (const label of labels) {
          subText[label] = subs[label].join("、");
          reminderDrafts[label] = reminderDraftFrom(loaded, label);
          const target = documentCategoryTarget(label);
          const key = templateKeyFor(target.category, target.subCategory);
          steps[key] = resolveApprovalTemplateSteps(
            loaded.templates,
            target.category,
            target.subCategory,
          );
        }
        setSubCategoryText(subText);
        setReminders(reminderDrafts);
        setStepsByKey(steps);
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

  const targets: SubCategoryFlowTarget[] = useMemo(
    () =>
      categories.map((label) => {
        const target = documentCategoryTarget(label);
        return { label, category: target.category, subCategory: target.subCategory };
      }),
    [categories],
  );

  const addCategory = () => {
    const label = newCategory.trim();
    if (!label) return;
    if (categories.includes(label)) {
      setError(`文件類別「${label}」已在清單內。`);
      return;
    }
    setError("");
    setCategories((current) => [...current, label]);
    setSubCategoryText((current) => ({ ...current, [label]: "" }));
    setReminders((current) => ({
      ...current,
      [label]: {
        daysText: formatRemindDaysBefore(DEFAULT_PER_CATEGORY_REVIEW_REMINDER.remindDaysBefore),
        annualReviewMonths: DEFAULT_PER_CATEGORY_REVIEW_REMINDER.annualReviewMonths,
        revisionIntervalMonths: DEFAULT_PER_CATEGORY_REVIEW_REMINDER.revisionIntervalMonths,
      },
    }));
    const target = documentCategoryTarget(label);
    setStepsByKey((current) => ({
      ...current,
      [templateKeyFor(target.category, target.subCategory)]: cloneTemplateSteps(V3_APPROVAL_TEMPLATE_STEPS),
    }));
    setNewCategory("");
  };

  const removeCategory = (label: string) => {
    setCategories((current) => current.filter((item) => item !== label));
  };

  const saveSettings = async () => {
    if (!settings) return;
    if (categories.length === 0) {
      setError("文件類別至少須保留一項。");
      return;
    }
    // 子類：依底層類別 key 存；兩標籤共用同一底層類別（例如專科照護標準與
    // 照護標準(管路)皆為「照護標準」）時，兩格輸入取聯集為該類別的子類清單。
    const nextSubCategories: Record<string, string[]> = {};
    for (const label of categories) {
      const target = documentCategoryTarget(label);
      const key = target.category;
      const items = parseListText(subCategoryText[label] ?? "");
      const merged = [...(nextSubCategories[key] ?? [])];
      for (const item of items) if (!merged.includes(item)) merged.push(item);
      nextSubCategories[key] = merged;
    }
    // 每類別修審提醒：提醒次數＝天數個數（自動計算）。
    const nextReviewReminders: Record<string, PerCategoryReviewReminder> = {
      ...(settings.reviewReminders ?? {}),
    };
    for (const label of categories) {
      const draft = reminders[label] ?? reminderDraftFrom(settings, label);
      nextReviewReminders[label] = normalizePerCategoryReviewReminder({
        remindDaysBefore: parseRemindDaysBefore(draft.daysText),
        annualReviewMonths: draft.annualReviewMonths,
        revisionIntervalMonths: draft.revisionIntervalMonths,
      });
    }
    // 每類別送審關卡：至少須保留一關專業審查與一關行政審查（不走專家審查
    // 的類別亦須留專業審查關，例如督導）。
    const nextTemplates: Record<string, DocumentApprovalTemplateStep[]> = {
      ...(settings.templates ?? {}),
    };
    for (const label of categories) {
      const target = documentCategoryTarget(label);
      const key = templateKeyFor(target.category, target.subCategory);
      const steps = stepsByKey[key] ?? cloneTemplateSteps(V3_APPROVAL_TEMPLATE_STEPS);
      const check = validateTemplateSteps(steps);
      if (!check.ok) {
        setError(`「${label}」送審關卡設定有誤：${check.reason}`);
        return;
      }
      nextTemplates[key] = cloneTemplateSteps(steps);
    }
    setSaving(true);
    setError("");
    try {
      const next: DocumentApprovalSettings = {
        ...settings,
        categories: [...categories],
        subCategories: nextSubCategories,
        reviewReminders: nextReviewReminders,
        templates: nextTemplates,
      };
      await saveApprovalSettings(next, { id: actorId, name: actorName });
      setSettings(next);
      onAction("文件管理設定已儲存（只影響新增／編輯／匯入時的可選值與新案，已匯入的文件與已送審案件不受影響）");
    } catch (cause) {
      setError(toErrorMessage(cause, "設定儲存失敗，請確認系統管理權限與資料庫連線。"));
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
                四個方塊在同一頁：文件類別、子類、修審提醒設定、送審設定。刪除類別或子類不影響已匯入的文件，只影響新增／編輯／匯入時的可選值；舊資料類別或子類不在新清單時，表單仍保留顯示舊值。
              </p>
              <section className="panel">
                <h2>文件類別</h2>
                <p className="settings-note">
                  可編輯增減項目；刪除類別不影響已匯入的文件，只影響新增／編輯／匯入時的可選值。
                </p>
                {categories.map((label) => (
                  <div key={label} className="capa-approval-row">
                    <div>
                      <b>{label}</b>
                      <small>
                        對應底層：{documentCategoryTarget(label).category}
                        {documentCategoryTarget(label).subCategory
                          ? `／${documentCategoryTarget(label).subCategory}`
                          : ""}
                      </small>
                    </div>
                    <div className="approval-actions">
                      <button
                        type="button"
                        className="button button-outline button-sm"
                        onClick={() => removeCategory(label)}
                        disabled={categories.length <= 1}
                      >
                        刪除
                      </button>
                    </div>
                  </div>
                ))}
                <div className="capa-action-bar">
                  <input
                    className="text-input"
                    value={newCategory}
                    onChange={(event) => setNewCategory(event.target.value)}
                    placeholder="新增文件類別名稱"
                    aria-label="新增文件類別名稱"
                  />
                  <button type="button" className="button button-outline" onClick={addCategory}>
                    新增類別
                  </button>
                </div>
              </section>

              <section className="panel">
                <h2>子類</h2>
                <p className="settings-note">
                  依文件類別分，各類別各自一份清單（以頓號分隔；留空＝該類別無子類）。刪除子類不影響已匯入的文件。
                </p>
                <div className="capa-form-grid two">
                  {categories.map((label) => (
                    <label className="form-field" key={label}>
                      {label}子類
                      <input
                        className="text-input"
                        value={subCategoryText[label] ?? ""}
                        onChange={(event) =>
                          setSubCategoryText((current) => ({ ...current, [label]: event.target.value }))
                        }
                        placeholder="例如 專科、技術、管路"
                      />
                    </label>
                  ))}
                </div>
              </section>

              <section className="panel">
                <h2>修審提醒設定</h2>
                <p className="settings-note">
                  每個文件類別各一套，不是全域一套。到期提醒（單位：天，到期前幾天，以頓號分隔，例如「30、14、7」就是提醒 3 次）；提醒次數自動等於個數；修訂間隔（月，預設 36）、審閱間隔（月，預設 12）。未設定的類別沿用上述預設值。修訂到期日＝修訂日期（無則制定日期）＋修訂間隔月數；審閱到期日＝審閱日期（無則制定日期）＋審閱間隔月數。
                </p>
                {categories.map((label) => {
                  const draft = reminders[label] ?? reminderDraftFrom(settings, label);
                  const count = parseRemindDaysBefore(draft.daysText).length;
                  return (
                    <div key={label}>
                      <h4>{label}</h4>
                      <div className="capa-form-grid two">
                        <label className="form-field">
                          到期提醒（天，到期前幾天，以頓號分隔）
                          <input
                            className="text-input"
                            value={draft.daysText}
                            onChange={(event) =>
                              setReminders((current) => ({
                                ...current,
                                [label]: { ...draft, daysText: event.target.value },
                              }))
                            }
                            placeholder="例如 30、14、7"
                          />
                        </label>
                        <label className="form-field">
                          提醒次數（自動等於到期提醒個數）
                          <input className="text-input" value={count} disabled aria-label={`${label}提醒次數`} />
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
                                [label]: {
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
                                [label]: {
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
                  每個文件類別各自對應負責的工作小組、送審關卡；可自訂關卡增減／順序（例如某類別不走專家審查）。未設定者沿用預設八關（2 位專家＋督導、組員→組長→召集人→副主任→召集人公告）。
                </p>
                <SubCategoryFlowSettings
                  settings={settings}
                  actor={{ id: actorId, name: actorName }}
                  targets={targets}
                  onSaved={(next) => {
                    setSettings(next);
                    onAction("送審設定已儲存（只影響該類的新案，已送審案件不受影響）");
                  }}
                  onError={setError}
                />
                {categories.map((label) => {
                  const target = documentCategoryTarget(label);
                  const key = templateKeyFor(target.category, target.subCategory);
                  return (
                    <ApprovalStepsEditor
                      key={key}
                      label={`${label}（${key}）`}
                      steps={stepsByKey[key] ?? cloneTemplateSteps(V3_APPROVAL_TEMPLATE_STEPS)}
                      onChange={(next) =>
                        setStepsByKey((current) => ({ ...current, [key]: next }))
                      }
                    />
                  );
                })}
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
              <p className="settings-note">
                註：舊文件若類別不在新清單，表單仍顯示舊值；負責工作小組由上方送審設定方塊各自儲存。
              </p>
            </>
          )}
        </>
      )}
    </div>
  );
}
