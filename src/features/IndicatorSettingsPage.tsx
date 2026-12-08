/**
 * 指標管理設定獨立頁（v1.89.51，2026-12-08 定案，覆蓋 v1.89.50；只有管理員看得到／可編輯）：
 * 設定存同一份 systemParams/documentApprovalSettings 的 indicator 欄位：
 * (1) 品管組別／子類：左右兩個方塊（組織架構版式 .org-layout：左側清單＋
 *     右側詳情；左：品管組別，改用「組織與人員管理」裡的品管組，只列出供
 *     對照、不可編輯；右：子類，可編輯增減項目）。刪除為每列小巧操作
 *     （text-button），不做長條大按鈕；初始值為指標 3 子類（結構類／過程類／
 *     結果類），不混到文件子類；刪除子類不影響已匯入的指標。
 * (2) 修審提醒設定：全體一致、只有單一設定（覆蓋 v1.89.50 每分開單位各一套；
 *     舊的每單位存值不再讀取、不再寫入，以單一設定為準）。欄位同文件：
 *     到期提醒（天，頓號分隔，預設 30；提醒次數自動等於個數）、修訂間隔
 *     （月，預設 36）、審閱間隔（月，預設 12）。
 * (3) 送審設定：可選「共用設定」或「分開設定」；分開設定時可選「依品管組」
 *     或「依子類」分開設定；每單位一個方塊，方塊內有 [設定負責小組及審核關卡]
 *     按鈕，點開彈窗設定負責小組（指標負責小組全體共用，沿用
 *     SubCategoryFlowSettings）與審核關卡（預設全部關卡都有，可增減／調整
 *     順序，沿用 ApprovalStepsEditor；共用設定時沿用文件「護理指標」同一套
 *     v3 關卡，彈窗內只顯示、不編輯）。預設為共用設定。
 */
import { useEffect, useMemo, useState } from "react";
import { Modal, PageHeading } from "../components/ui";
import { useAuth } from "../lib/auth";
import { usePermissions } from "../lib/usePermissions";
import {
  DEFAULT_INDICATOR_APPROVAL_SETTINGS,
  V4_APPROVAL_TEMPLATE_STEPS,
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
} from "../lib/documents";
import { topLevelGroups, type OrgGroupInput } from "../lib/orgStructure";
import { loadRefCollection } from "../lib/refLoad";
import { toErrorMessage } from "../lib/errors";
import SubCategoryFlowSettings from "./SubCategoryFlowSettings";
import { ApprovalStepsEditor } from "./ApprovalStepsEditor";

interface ReminderDraft {
  daysText: string;
  annualReviewMonths: number;
  revisionIntervalMonths: number;
}

function reminderDraftFrom(settings: DocumentApprovalSettings): ReminderDraft {
  const resolved = resolveIndicatorReviewSettings(settings);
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
  const [subCategories, setSubCategories] = useState<string[]>([]);
  const [newSubCategory, setNewSubCategory] = useState("");
  const [reminder, setReminder] = useState<ReminderDraft>({
    daysText: "30",
    annualReviewMonths: 12,
    revisionIntervalMonths: 36,
  });
  const [stepsByUnit, setStepsByUnit] = useState<Record<string, DocumentApprovalTemplateStep[]>>({});
  const [modalUnit, setModalUnit] = useState<{ key: string; label: string } | null>(null);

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
        setSubCategories(resolveIndicatorSubCategories(loaded));
        setReminder(reminderDraftFrom(loaded));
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
    return subCategories.map((item) => ({ key: item, label: item }));
  }, [mode, splitBy, topGroups, subCategories]);

  // 分開單位清單變動時，補齊各單位的關卡草稿（未設定者沿用共用／預設）。
  useEffect(() => {
    if (!settings) return;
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

  /** 共用設定時生效的關卡（沿用文件「護理指標」同一套 v4；彈窗內只顯示、不編輯）。 */
  const sharedSteps = useMemo(
    () =>
      settings
        ? resolveIndicatorApprovalTemplateSteps(settings, { groupId: "", subCategory: "" })
        : cloneTemplateSteps(V4_APPROVAL_TEMPLATE_STEPS),
    [settings],
  );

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
    const nextTemplatesByGroup: Record<string, DocumentApprovalTemplateStep[]> = {
      ...(settings.indicator?.templatesByGroup ?? {}),
    };
    const nextTemplatesBySubCategory: Record<string, DocumentApprovalTemplateStep[]> = {
      ...(settings.indicator?.templatesBySubCategory ?? {}),
    };
    if (mode === "分開設定") {
      for (const unit of unitKeys) {
        const steps = stepsByUnit[unit.key] ?? cloneTemplateSteps(V4_APPROVAL_TEMPLATE_STEPS);
        const check = validateTemplateSteps(steps, "v4");
        if (!check.ok) {
          setError(`「${unit.label}」送審關卡設定有誤：${check.reason}`);
          return false;
        }
        if (splitBy === "依品管組") nextTemplatesByGroup[unit.key] = cloneTemplateSteps(steps);
        else nextTemplatesBySubCategory[unit.key] = cloneTemplateSteps(steps);
      }
    }
    // 修審提醒：全體一致的單一設定（v1.89.51）；舊的每單位存值清空，不再寫入。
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
        indicator: normalizeIndicatorApprovalSettings({
          mode,
          splitBy,
          subCategories,
          reviewReminder: single,
          reviewReminders: {},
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
      return true;
    } catch (cause) {
      setError(toErrorMessage(cause, "設定儲存失敗，請確認系統管理權限與資料庫連線。"));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const modalSteps = modalUnit
    ? (stepsByUnit[modalUnit.key] ?? cloneTemplateSteps(V4_APPROVAL_TEMPLATE_STEPS))
    : [];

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
                目前送審設定：{mode === "共用設定" ? "共用設定（沿用文件同一套 v3 送審邏輯）" : `分開設定（${splitBy}分開設定）`}。左側品管組供對照、不可編輯，右側編輯指標子類；修審提醒全體一致只有一項；每單位的送審設定點方塊內的按鈕開彈窗設定。
              </p>
              {/* (1) 品管組別／子類：左右兩個方塊（組織架構版式），v1.89.52 各 50%。 */}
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

              {/* (2) 修審提醒設定：全體一致，單一設定。 */}
              <section className="panel">
                <h2>修審提醒設定</h2>
                <p className="settings-note">
                  全體一致、只有這一項設定（到期提醒以頓號分隔，例如「30、14、7」就是提醒 3 次；提醒次數自動等於個數；修訂間隔預設 36 個月、審閱間隔預設 12 個月）。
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

              {/* (3) 送審設定：每單位一個方塊，彈窗設定負責小組及審核關卡。 */}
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
                <div className="subcat-flow-grid">
                  {unitKeys.map((unit) => {
                    const steps =
                      mode === "分開設定"
                        ? (stepsByUnit[unit.key] ?? cloneTemplateSteps(V4_APPROVAL_TEMPLATE_STEPS))
                        : sharedSteps;
                    return (
                      <article key={unit.key} className="subcat-flow-card">
                        <div className="subcat-flow-head">
                          <b>{unit.label}</b>
                          <span className="subcat-flow-kind">送審設定</span>
                        </div>
                        <div className="subcat-flow-meta">
                          {mode === "共用設定"
                            ? "共用設定：沿用文件同一套 v4 關卡"
                            : `審核關卡共 ${steps.length} 關`}
                        </div>
                        <div className="capa-action-bar">
                          <button
                            type="button"
                            className="button button-outline button-sm"
                            onClick={() => setModalUnit(unit)}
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
            </>
          )}
        </>
      )}

      {/* 送審設定彈窗：負責小組＋審核關卡。 */}
      {modalUnit && settings && (
        <Modal
          title={`送審設定：${modalUnit.label}`}
          note="彈窗內設定負責小組（品管組／工作小組，指標負責小組全體共用）與審核關卡（預設全部關卡都有，可自行增減／調整順序）；改設定只影響新案，已送審案件照原流程與原欄位走完。"
          onClose={() => setModalUnit(null)}
          wide
        >
          <SubCategoryFlowSettings
            settings={settings}
            actor={{ id: actorId, name: actorName }}
            targets={[{ label: "護理指標", category: "護理指標", subCategory: "" }]}
            onSaved={(next) => {
              setSettings(next);
              onAction("送審設定已儲存（只影響新案，已送審案件不受影響）");
            }}
            onError={setError}
          />
          {mode === "分開設定" ? (
            <ApprovalStepsEditor
              label={`${modalUnit.label}（${splitBy === "依品管組" ? "依品管組" : "依子類"}）`}
              flowVersion="v4"
              defaultSteps={V4_APPROVAL_TEMPLATE_STEPS}
              steps={modalSteps}
              onChange={(next) =>
                setStepsByUnit((current) => ({ ...current, [modalUnit.key]: next }))
              }
            />
          ) : (
            <div>
              <h4>送審關卡（共用設定，共 {sharedSteps.length} 關；順序即審核順序）</h4>
              <p className="settings-note">
                共用設定時沿用文件「護理指標」類別的同一套 v4 關卡，於此只顯示、不編輯；如需為此單位自訂關卡，請先切換為分開設定。
              </p>
              <ol>
                {sharedSteps.map((step, index) => (
                  <li key={`${step.phase}-${step.role}-${index}`}>
                    第 {index + 1} 關 · {step.phase} · {step.role}
                    {step.enabled ? "" : "（關閉）"}
                  </li>
                ))}
              </ol>
            </div>
          )}
          <div className="capa-action-bar">
            <button
              type="button"
              className="button button-secondary"
              onClick={() => setModalUnit(null)}
            >
              取消
            </button>
            <button
              type="button"
              className="button button-primary"
              onClick={async () => {
                if (await saveSettings()) setModalUnit(null);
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
