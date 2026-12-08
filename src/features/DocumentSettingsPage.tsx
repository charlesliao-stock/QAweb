/**
 * 文件管理設定獨立頁（v1.89.51，2026-12-08 定案，覆蓋 v1.89.50；只有管理員看得到／可編輯）：
 * 設定存同一份 systemParams/documentApprovalSettings：
 * (1) 文件類別／子類：左右兩個方塊（組織架構版式 .org-layout：左側清單＋
 *     右側詳情；左：文件類別，點選切換；右：該類別的子類，可編輯增減）。
 *     刪除為每列小巧操作（text-button），不做長條大按鈕；刪除類別或子類
 *     不影響已匯入的文件，只影響新增／編輯／匯入時的可選值；舊資料類別
 *     不在新清單時，表單仍保留顯示舊值。
 * (2) 修審提醒設定：全類別一致、只有單一設定（覆蓋 v1.89.50「每類別各一套」；
 *     舊的每類別存值不再讀取、不再寫入，以單一設定為準）。欄位：到期提醒
 *     （頓號分隔，預設 30；提醒次數自動等於個數）、修訂間隔預設 36 個月、
 *     審閱間隔預設 12 個月；讀取邏輯見 documents.resolveReviewSettingsForCategory。
 * (3) 送審設定：每個文件類別各一個方塊，方塊內有 [設定負責小組及審核關卡]
 *     按鈕，點開彈窗設定負責小組（品管組／工作小組，沿用
 *     SubCategoryFlowSettings）與審核關卡（預設全部關卡都有，可增減／調整
 *     順序，沿用 ApprovalStepsEditor）；未設定者沿用 v4 預設關卡。
 * 負責工作小組由彈窗內的 SubCategoryFlowSettings 各自儲存；其餘設定以
 * 同一顆「儲存設定」按鈕儲存。
 */
import { useEffect, useMemo, useState } from "react";
import { Modal, PageHeading } from "../components/ui";
import { useAuth } from "../lib/auth";
import { usePermissions } from "../lib/usePermissions";
import {
  V4_APPROVAL_TEMPLATE_STEPS,
  cloneTemplateSteps,
  documentCategoryTarget,
  formatRemindDaysBefore,
  loadApprovalSettings,
  normalizePerCategoryReviewReminder,
  parseRemindDaysBefore,
  resolveApprovalTemplateSteps,
  resolveDocumentCategories,
  resolveDocumentSubCategories,
  saveApprovalSettings,
  type SubCategoryFlowTarget,
  templateKeyFor,
  validateTemplateSteps,
  type DocumentApprovalSettings,
  type DocumentApprovalTemplateStep,
} from "../lib/documents";
import { loadRefCollection } from "../lib/refLoad";
import { toErrorMessage } from "../lib/errors";
import SubCategoryFlowSettings, {
  resolveSubCategoryResponsibleGroup,
  responsibleGroupSummary,
} from "./SubCategoryFlowSettings";
import { ApprovalStepsEditor } from "./ApprovalStepsEditor";
import type { OrgGroupInput } from "../lib/orgStructure";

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
  const [reminder, setReminder] = useState<ReminderDraft>({
    daysText: "30",
    annualReviewMonths: 12,
    revisionIntervalMonths: 36,
  });
  const [stepsByKey, setStepsByKey] = useState<Record<string, DocumentApprovalTemplateStep[]>>({});
  const [groups, setGroups] = useState<OrgGroupInput[]>([]);
  const [modalTarget, setModalTarget] = useState<SubCategoryFlowTarget | null>(null);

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
        setReminder(reminderDraftFrom(loaded));
        const steps: Record<string, DocumentApprovalTemplateStep[]> = {};
        for (const label of labels) {
          const target = documentCategoryTarget(label);
          const key = templateKeyFor(target.category, target.subCategory);
          steps[key] = resolveApprovalTemplateSteps(
            loaded.templates,
            target.category,
            target.subCategory,
            "v4",
          );
        }
        setStepsByKey(steps);
      } catch (cause) {
        if (!cancelled) setError(toErrorMessage(cause, "文件管理設定載入失敗，請確認登入狀態與資料庫連線。"));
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

  const targets: SubCategoryFlowTarget[] = useMemo(
    () =>
      categories.map((label) => {
        const target = documentCategoryTarget(label);
        return { label, category: target.category, subCategory: target.subCategory };
      }),
    [categories],
  );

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
    const target = documentCategoryTarget(label);
    setStepsByKey((current) => ({
      ...current,
      [templateKeyFor(target.category, target.subCategory)]: cloneTemplateSteps(V4_APPROVAL_TEMPLATE_STEPS),
    }));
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
    // 每類別送審關卡：至少須保留一關專業審查與一關行政審查（不走專家審查
    // 的類別亦須留專業審查關，例如督導）。
    const nextTemplates: Record<string, DocumentApprovalTemplateStep[]> = {
      ...(settings.templates ?? {}),
    };
    for (const label of categories) {
      const target = documentCategoryTarget(label);
      const key = templateKeyFor(target.category, target.subCategory);
      const steps = stepsByKey[key] ?? cloneTemplateSteps(V4_APPROVAL_TEMPLATE_STEPS);
      const check = validateTemplateSteps(steps, "v4");
      if (!check.ok) {
        setError(`「${label}」送審關卡設定有誤：${check.reason}`);
        return false;
      }
      nextTemplates[key] = cloneTemplateSteps(steps);
    }
    // 修審提醒：全類別一致的單一設定（v1.89.51）；舊的每類別存值清空，不再寫入。
    const single = normalizePerCategoryReviewReminder({
      remindDaysBefore: parseRemindDaysBefore(reminder.daysText),
      annualReviewMonths: reminder.annualReviewMonths,
      revisionIntervalMonths: reminder.revisionIntervalMonths,
    });
    setSaving(true);
    setError("");
    try {
      const next: DocumentApprovalSettings = {
        ...settings,
        categories: [...categories],
        subCategories: mergedSubCategories(),
        review: {
          ...settings.review,
          remindDaysBefore: single.remindDaysBefore,
          remindTimes: single.remindDaysBefore.length,
          annualReviewMonths: single.annualReviewMonths,
          revisionIntervalMonths: single.revisionIntervalMonths,
        },
        reviewReminders: {},
        templates: nextTemplates,
      };
      await saveApprovalSettings(next, { id: actorId, name: actorName });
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

  const modalKey = modalTarget
    ? templateKeyFor(modalTarget.category, modalTarget.subCategory)
    : "";
  const modalSteps = modalTarget
    ? (stepsByKey[modalKey] ?? cloneTemplateSteps(V4_APPROVAL_TEMPLATE_STEPS))
    : [];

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
                左側選文件類別、右側編輯該類別的子類；修審提醒全類別一致只有一項；每類別的送審設定（負責小組及審核關卡）點方塊內的按鈕開彈窗設定。刪除類別或子類不影響已匯入的文件，只影響新增／編輯／匯入時的可選值；舊資料類別或子類不在新清單時，表單仍保留顯示舊值。
              </p>
              {/* (1) 文件類別／子類：左右兩個方塊（組織架構版式），v1.89.52 各 50%。 */}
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

              {/* (2) 修審提醒設定：全類別一致，單一設定。 */}
              <section className="panel">
                <h2>修審提醒設定</h2>
                <p className="settings-note">
                  全類別一致、只有這一項設定（到期提醒以頓號分隔，例如「30、14、7」就是提醒 3 次；提醒次數自動等於個數；修訂間隔預設 36 個月、審閱間隔預設 12 個月）。修訂到期日＝修訂日期（無則制定日期）＋修訂間隔月數；審閱到期日＝審閱日期（無則制定日期）＋審閱間隔月數。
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
              </section>

              {/* (3) 送審設定：每類別一個方塊，彈窗設定負責小組及審核關卡。 */}
              <section className="panel">
                <h2>送審設定</h2>
                <p className="settings-note">
                  每個文件類別各自對應負責的工作小組、送審關卡；點方塊內的按鈕開彈窗設定負責小組及審核關卡（預設全部關卡都有，可自訂增減／順序，例如某類別不走專家審查）。未設定者沿用預設八關（2 位專家＋督導、組員→組長→召集人→副主任→召集人公告）。
                </p>
                <div className="subcat-flow-grid">
                  {targets.map((target) => {
                    const key = templateKeyFor(target.category, target.subCategory);
                    const steps = stepsByKey[key] ?? cloneTemplateSteps(V4_APPROVAL_TEMPLATE_STEPS);
                    const groupSetting = resolveSubCategoryResponsibleGroup(
                      settings,
                      target.category,
                      target.subCategory,
                    );
                    return (
                      <article key={key} className="subcat-flow-card">
                        <div className="subcat-flow-head">
                          <b>{target.label}</b>
                          <span className="subcat-flow-kind">送審設定</span>
                        </div>
                        <div className="subcat-flow-meta">
                          {responsibleGroupSummary(groupSetting, groups)}
                        </div>
                        <div className="subcat-flow-meta">
                          審核關卡共 {steps.length} 關
                        </div>
                        <div className="capa-action-bar">
                          <button
                            type="button"
                            className="button button-outline button-sm"
                            onClick={() => setModalTarget(target)}
                          >
                            設定負責小組及審核關卡
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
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
                註：舊文件若類別不在新清單，表單仍顯示舊值；負責工作小組由送審設定彈窗內的設定各自儲存。
              </p>
            </>
          )}
        </>
      )}

      {/* 送審設定彈窗：負責小組＋審核關卡。 */}
      {modalTarget && settings && (
        <Modal
          title={`送審設定：${modalTarget.label}`}
          note="彈窗內設定負責小組（品管組／工作小組）與審核關卡（預設全部關卡都有，可自行增減／調整順序）；改設定只影響新案，已送審案件照原流程與原欄位走完。"
          onClose={() => setModalTarget(null)}
          wide
        >
          <SubCategoryFlowSettings
            settings={settings}
            actor={{ id: actorId, name: actorName }}
            targets={[modalTarget]}
            onSaved={(next) => {
              setSettings(next);
              onAction("送審設定已儲存（只影響該類的新案，已送審案件不受影響）");
            }}
            onError={setError}
          />
          <ApprovalStepsEditor
            label={`${modalTarget.label}（${modalKey}）`}
            flowVersion="v4"
            defaultSteps={V4_APPROVAL_TEMPLATE_STEPS}
            steps={modalSteps}
            onChange={(next) =>
              setStepsByKey((current) => ({ ...current, [modalKey]: next }))
            }
          />
          <div className="capa-action-bar">
            <button
              type="button"
              className="button button-secondary"
              onClick={() => setModalTarget(null)}
            >
              取消
            </button>
            <button
              type="button"
              className="button button-primary"
              onClick={async () => {
                if (await saveSettings()) setModalTarget(null);
              }}
              disabled={saving}
            >
              {saving ? "儲存中…" : "儲存設定"}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
