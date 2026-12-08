/**
 * 審核設定頁（v1.89.56，設定搬移：審核作業區唯一審核設定入口，僅管理員）。
 * 同一頁六區（順序即頁面順序）：
 * (1) 負責小組（現有，六類全列，SubCategoryFlowSettings）— 不動。
 * (2) 審核流程公版（制定／修訂／廢止三種關鏈，管理員可編的存檔資料，
 *     settings.publicTemplates；未設定沿用 V4_* 常數）。
 * (3) 每類別／每單位審核關卡（ApprovalStepsEditor，v4 白名單＋套用公版；
 *     未自訂者沿用公版，已自訂者不跟公版變；指標分開設定時另列每單位卡）。
 * (4) 指標送審方式（共用／分開、依品管組／依子類）。
 * (5) 修審提醒單一設定（Q2 A 合併後：文件與指標共用同一套 settings.review）。
 * (6) 審核表設定（＝公版頁，Q1 A：確認項目文字可編、逐項不適用開關；
 *     未設定者沿用 Word 2024 預設清單）。
 * 五關呈現（wizard steps）現寫死於 reviewFormWizard.ts，不可編，僅決定關鏈可編。
 * 各區儲存一律走 updateApprovalSettings 欄位級合併寫入（先讀最新值再合併），
 * 不得以頁面舊快照覆寫他人欄位（§4.2）。入口僅管理員（權限鍵 page.admin；
 * 頁內再以 isAdmin 擋一次，與現行 ReviewSettingsPage 一致）。
 */
import { useEffect, useMemo, useState } from "react";
import { Modal, PageHeading } from "../components/ui";
import { useAuth } from "../lib/auth";
import { usePermissions } from "../lib/usePermissions";
import {
  DEFAULT_INDICATOR_APPROVAL_SETTINGS,
  V4_ABOLISH_TEMPLATE_STEPS,
  V4_CREATE_TEMPLATE_STEPS,
  V4_REVISION_TEMPLATE_STEPS,
  cloneTemplateSteps,
  deriveCategoryTemplateFromPublic,
  documentCategoryTarget,
  formatRemindDaysBefore,
  loadApprovalSettings,
  normalizePerCategoryReviewReminder,
  parseRemindDaysBefore,
  resolveDocumentCategories,
  resolveIndicatorApprovalTemplateSteps,
  resolveV4TemplateSteps,
  templateKeyFor,
  updateApprovalSettings,
  validateSubCategoryFlowSteps,
  validateTemplateSteps,
  type DocumentApprovalSettings,
  type DocumentApprovalTemplateStep,
  type IndicatorApprovalMode,
  type IndicatorApprovalSplitBy,
  type PublicApprovalTemplates,
  type ReviewCheckItemSetting,
  type SubCategoryFlowTarget,
} from "../lib/documents";
import {
  REQUIRED_CHECK_ITEM_IDS,
  resolveEffectiveReviewCheckItems,
  resolveWordReviewFormTemplate,
  type ReviewFormCheckItem,
} from "../lib/reviewFormWizard";
import { topLevelGroups, type OrgGroupInput } from "../lib/orgStructure";
import { loadRefCollection } from "../lib/refLoad";
import { toErrorMessage } from "../lib/errors";
import SubCategoryFlowSettings from "./SubCategoryFlowSettings";
import { ApprovalStepsEditor } from "./ApprovalStepsEditor";

/** 審核表設定可編的類別（程式模板 key；作業標準系統無此類別、暫無入口，僅收錄文字）。 */
const CHECK_ITEM_CATEGORIES: { category: string; note?: string }[] = [
  { category: "照護標準" },
  { category: "護理技術" },
  { category: "作業指導書" },
  { category: "護理指標" },
  { category: "衛教教材" },
  { category: "作業標準", note: "系統無此類別，暫無入口（僅收錄 Word 文字，不新增類別）" },
];

const REVIEW_CHECK_GROUPS = [
  "大綱",
  "編排",
  "日期",
  "字型",
  "參考資料",
  "內容",
  "衛教表面效度",
  "圖／照片／影片／音樂來源",
] as const;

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

function toStoredCheckItems(items: ReviewFormCheckItem[]): ReviewCheckItemSetting[] {
  return items.map((item) => ({
    id: item.id,
    group: item.group,
    kind: item.kind,
    text: item.text.trim(),
    ...(item.appliesToSubCategories?.length
      ? { appliesToSubCategories: [...item.appliesToSubCategories] }
      : {}),
    canBeNotApplicable: REQUIRED_CHECK_ITEM_IDS.includes(item.id)
      ? false
      : item.canBeNotApplicable !== false,
  }));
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
  const [groups, setGroups] = useState<OrgGroupInput[]>([]);

  // (2) 公版草稿
  const [publicDraft, setPublicDraft] = useState<PublicApprovalTemplates>({
    create: cloneTemplateSteps(V4_CREATE_TEMPLATE_STEPS),
    revise: cloneTemplateSteps(V4_REVISION_TEMPLATE_STEPS),
    abolish: cloneTemplateSteps(V4_ABOLISH_TEMPLATE_STEPS),
  });
  // (3) 類別關卡彈窗
  const [stepsTarget, setStepsTarget] = useState<SubCategoryFlowTarget | null>(null);
  const [stepsDraft, setStepsDraft] = useState<DocumentApprovalTemplateStep[]>([]);
  const [stepsCustomized, setStepsCustomized] = useState(false);
  const [applyPublicKind, setApplyPublicKind] = useState<"審閱" | "修訂" | "廢止" | "制定">("修訂");
  // (3b) 指標分開單位關卡彈窗
  const [unitTarget, setUnitTarget] = useState<{ key: string; label: string } | null>(null);
  const [unitStepsDraft, setUnitStepsDraft] = useState<DocumentApprovalTemplateStep[]>([]);
  const [unitCustomized, setUnitCustomized] = useState(false);
  // (4) 指標送審方式草稿
  const [mode, setMode] = useState<IndicatorApprovalMode>("共用設定");
  const [splitBy, setSplitBy] = useState<IndicatorApprovalSplitBy>("依品管組");
  // (5) 修審提醒草稿
  const [reminder, setReminder] = useState<ReminderDraft>({
    daysText: "30",
    annualReviewMonths: 12,
    revisionIntervalMonths: 36,
  });
  // (6) 審核表設定彈窗
  const [checkTarget, setCheckTarget] = useState<string | null>(null);
  const [checkDraft, setCheckDraft] = useState<ReviewFormCheckItem[]>([]);
  const [checkCustomized, setCheckCustomized] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const loaded = await loadApprovalSettings();
        if (cancelled) return;
        setSettings(loaded);
        setPublicDraft({
          create: cloneTemplateSteps(loaded.publicTemplates?.create ?? V4_CREATE_TEMPLATE_STEPS),
          revise: cloneTemplateSteps(loaded.publicTemplates?.revise ?? V4_REVISION_TEMPLATE_STEPS),
          abolish: cloneTemplateSteps(loaded.publicTemplates?.abolish ?? V4_ABOLISH_TEMPLATE_STEPS),
        });
        const indicator = loaded.indicator ?? { ...DEFAULT_INDICATOR_APPROVAL_SETTINGS };
        setMode(indicator.mode);
        setSplitBy(indicator.splitBy);
        setReminder(reminderDraftFrom(loaded));
      } catch (cause) {
        if (!cancelled) setError(toErrorMessage(cause, "審核設定載入失敗，請確認登入狀態與資料庫連線。"));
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

  const categoryTargets: SubCategoryFlowTarget[] = useMemo(() => {
    if (!settings) return [];
    return resolveDocumentCategories(settings).map((label) => {
      const target = documentCategoryTarget(label);
      return { label, category: target.category, subCategory: target.subCategory };
    });
  }, [settings]);

  const indicatorSubCategories = useMemo(
    () => settings?.indicator?.subCategories ?? [...DEFAULT_INDICATOR_APPROVAL_SETTINGS.subCategories],
    [settings],
  );

  /** 指標分開單位清單（分開設定時才列出）。 */
  const unitKeys: { key: string; label: string }[] = useMemo(() => {
    if (mode !== "分開設定") return [];
    if (splitBy === "依品管組") {
      return topGroups.map((group) => ({ key: group.id, label: group.name }));
    }
    return indicatorSubCategories.map((item) => ({ key: item, label: item }));
  }, [mode, splitBy, topGroups, indicatorSubCategories]);

  const savePublicTemplates = async () => {
    if (!settings) return;
    const checks: { kind: "制定" | "修訂" | "廢止"; steps: DocumentApprovalTemplateStep[] }[] = [
      { kind: "制定", steps: publicDraft.create },
      { kind: "修訂", steps: publicDraft.revise },
      { kind: "廢止", steps: publicDraft.abolish },
    ];
    for (const { kind, steps } of checks) {
      const check =
        kind === "廢止"
          ? validateSubCategoryFlowSteps(steps, { flowVersion: "v4", abolishPath: true })
          : validateSubCategoryFlowSteps(steps, { flowVersion: "v4", kind });
      if (!check.ok) {
        setError(`公版「${kind}」設定有誤：${check.reason}`);
        return;
      }
    }
    setSaving(true);
    setError("");
    try {
      const next = await updateApprovalSettings(
        {
          publicTemplates: {
            create: cloneTemplateSteps(publicDraft.create),
            revise: cloneTemplateSteps(publicDraft.revise),
            abolish: cloneTemplateSteps(publicDraft.abolish),
          },
        },
        { id: actorId, name: actorName },
      );
      setSettings(next);
      onAction("審核流程公版已儲存（未自訂的類別跟著公版變，已自訂的類別不變，已送審案件不受影響）");
    } catch (cause) {
      setError(toErrorMessage(cause, "設定儲存失敗，請確認系統管理權限與資料庫連線。"));
    } finally {
      setSaving(false);
    }
  };

  const openStepsModal = (target: SubCategoryFlowTarget) => {
    if (!settings) return;
    const key = templateKeyFor(target.category, target.subCategory);
    const stored = settings.templates?.[key];
    setStepsTarget(target);
    setStepsCustomized(!!stored && stored.length > 0);
    setStepsDraft(
      stored && stored.length > 0
        ? cloneTemplateSteps(stored)
        : deriveCategoryTemplateFromPublic("修訂", settings.publicTemplates),
    );
    setApplyPublicKind("修訂");
  };

  const saveStepsModal = async () => {
    if (!settings || !stepsTarget) return;
    const check = validateTemplateSteps(stepsDraft, "v4");
    if (!check.ok) {
      setError(`「${stepsTarget.label}」審核關卡設定有誤：${check.reason}`);
      return;
    }
    const key = templateKeyFor(stepsTarget.category, stepsTarget.subCategory);
    setSaving(true);
    setError("");
    try {
      const next = await updateApprovalSettings(
        { templates: { ...(settings.templates ?? {}), [key]: cloneTemplateSteps(stepsDraft) } },
        { id: actorId, name: actorName },
      );
      setSettings(next);
      setStepsTarget(null);
      onAction(`「${stepsTarget.label}」審核關卡已儲存（只影響該類的新案，已送審案件不受影響）`);
    } catch (cause) {
      setError(toErrorMessage(cause, "設定儲存失敗，請確認系統管理權限與資料庫連線。"));
    } finally {
      setSaving(false);
    }
  };

  const clearStepsCustom = async () => {
    if (!settings || !stepsTarget) return;
    const key = templateKeyFor(stepsTarget.category, stepsTarget.subCategory);
    const nextTemplates = { ...(settings.templates ?? {}) };
    delete nextTemplates[key];
    setSaving(true);
    setError("");
    try {
      const next = await updateApprovalSettings({ templates: nextTemplates }, { id: actorId, name: actorName });
      setSettings(next);
      setStepsTarget(null);
      onAction(`「${stepsTarget.label}」已取消自訂，改回沿用公版（只影響該類的新案）`);
    } catch (cause) {
      setError(toErrorMessage(cause, "設定儲存失敗，請確認系統管理權限與資料庫連線。"));
    } finally {
      setSaving(false);
    }
  };

  const openUnitModal = (unit: { key: string; label: string }) => {
    if (!settings) return;
    const stored =
      splitBy === "依品管組"
        ? settings.indicator?.templatesByGroup?.[unit.key]
        : settings.indicator?.templatesBySubCategory?.[unit.key];
    setUnitTarget(unit);
    setUnitCustomized(!!stored && stored.length > 0);
    setUnitStepsDraft(
      stored && stored.length > 0
        ? cloneTemplateSteps(stored)
        : resolveIndicatorApprovalTemplateSteps(settings, {
            groupId: splitBy === "依品管組" ? unit.key : "",
            subCategory: splitBy === "依子類" ? unit.key : "",
          }),
    );
  };

  const saveUnitModal = async () => {
    if (!settings || !unitTarget) return;
    const check = validateTemplateSteps(unitStepsDraft, "v4");
    if (!check.ok) {
      setError(`「${unitTarget.label}」審核關卡設定有誤：${check.reason}`);
      return;
    }
    setSaving(true);
    setError("");
    try {
      const indicator = settings.indicator ?? { ...DEFAULT_INDICATOR_APPROVAL_SETTINGS };
      const patch =
        splitBy === "依品管組"
          ? { templatesByGroup: { ...indicator.templatesByGroup, [unitTarget.key]: cloneTemplateSteps(unitStepsDraft) } }
          : { templatesBySubCategory: { ...indicator.templatesBySubCategory, [unitTarget.key]: cloneTemplateSteps(unitStepsDraft) } };
      const next = await updateApprovalSettings({ indicator: patch }, { id: actorId, name: actorName });
      setSettings(next);
      setUnitTarget(null);
      onAction(`指標「${unitTarget.label}」審核關卡已儲存（只影響該單位的新案，已送審案件不受影響）`);
    } catch (cause) {
      setError(toErrorMessage(cause, "設定儲存失敗，請確認系統管理權限與資料庫連線。"));
    } finally {
      setSaving(false);
    }
  };

  const clearUnitCustom = async () => {
    if (!settings || !unitTarget) return;
    setSaving(true);
    setError("");
    try {
      const indicator = settings.indicator ?? { ...DEFAULT_INDICATOR_APPROVAL_SETTINGS };
      const next =
        splitBy === "依品管組"
          ? await updateApprovalSettings(
              {
                indicator: {
                  templatesByGroup: Object.fromEntries(
                    Object.entries(indicator.templatesByGroup).filter(([key]) => key !== unitTarget.key),
                  ),
                },
              },
              { id: actorId, name: actorName },
            )
          : await updateApprovalSettings(
              {
                indicator: {
                  templatesBySubCategory: Object.fromEntries(
                    Object.entries(indicator.templatesBySubCategory).filter(
                      ([key]) => key !== unitTarget.key,
                    ),
                  ),
                },
              },
              { id: actorId, name: actorName },
            );
      setSettings(next);
      setUnitTarget(null);
      onAction(`指標「${unitTarget.label}」已取消自訂，改回沿用共用設定（只影響該單位的新案）`);
    } catch (cause) {
      setError(toErrorMessage(cause, "設定儲存失敗，請確認系統管理權限與資料庫連線。"));
    } finally {
      setSaving(false);
    }
  };

  const saveIndicatorMode = async () => {
    if (!settings) return;
    setSaving(true);
    setError("");
    try {
      const next = await updateApprovalSettings(
        { indicator: { mode, splitBy } },
        { id: actorId, name: actorName },
      );
      setSettings(next);
      onAction(
        mode === "共用設定"
          ? "指標送審方式已儲存（目前為共用設定，沿用文件同一套送審邏輯）"
          : `指標送審方式已儲存（目前為分開設定，${splitBy}分開）`,
      );
    } catch (cause) {
      setError(toErrorMessage(cause, "設定儲存失敗，請確認系統管理權限與資料庫連線。"));
    } finally {
      setSaving(false);
    }
  };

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

  const openCheckModal = (category: string) => {
    if (!settings) return;
    setCheckTarget(category);
    setCheckCustomized(!!settings.reviewFormItems?.[category]?.length);
    setCheckDraft(resolveEffectiveReviewCheckItems(settings, category, ""));
  };

  const saveCheckModal = async () => {
    if (!settings || !checkTarget) return;
    if (checkDraft.some((item) => !item.text.trim())) {
      setError("確認項目文字不可為空，請補齊後再儲存。");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const next = await updateApprovalSettings(
        {
          reviewFormItems: {
            ...(settings.reviewFormItems ?? {}),
            [checkTarget]: toStoredCheckItems(checkDraft),
          },
        },
        { id: actorId, name: actorName },
      );
      setSettings(next);
      setCheckTarget(null);
      onAction(`「${checkTarget}」審核表設定已儲存（只影響該類的新案，已送審案件照建案時文字走完）`);
    } catch (cause) {
      setError(toErrorMessage(cause, "設定儲存失敗，請確認系統管理權限與資料庫連線。"));
    } finally {
      setSaving(false);
    }
  };

  const clearCheckCustom = async () => {
    if (!settings || !checkTarget) return;
    const nextItems = { ...(settings.reviewFormItems ?? {}) };
    delete nextItems[checkTarget];
    setSaving(true);
    setError("");
    try {
      const next = await updateApprovalSettings({ reviewFormItems: nextItems }, { id: actorId, name: actorName });
      setSettings(next);
      setCheckTarget(null);
      onAction(`「${checkTarget}」審核表設定已取消自訂，改回 Word 2024 預設（只影響該類的新案）`);
    } catch (cause) {
      setError(toErrorMessage(cause, "設定儲存失敗，請確認系統管理權限與資料庫連線。"));
    } finally {
      setSaving(false);
    }
  };

  const stepsModalKey = stepsTarget ? templateKeyFor(stepsTarget.category, stepsTarget.subCategory) : "";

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
                審核相關設定集中在此頁：負責小組、審核流程公版、每類別／每單位審核關卡、指標送審方式、修審提醒（文件與指標共用同一套）、審核表設定。改設定只影響新案，已送審案件照建案時快照走完。五關呈現（申請單位填寫、確認事項、專業審查1、專業審查2、行政審查）為固定流程，不可編輯。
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

              {/* (2) 審核流程公版 */}
              <section className="panel">
                <h2>審核流程公版</h2>
                <p className="settings-note">
                  制定／修訂／廢止三種公版關鏈（管理員可編）。未自訂的類別跟著公版變；已自訂的類別不變；已送審案件不受影響。行政鏈預設為組員→組長→副召集人→召集人→公告；副主任不在預設鏈內，但範本裡仍可選。
                </p>
                <ApprovalStepsEditor
                  label="制定公版"
                  flowVersion="v4"
                  defaultSteps={V4_CREATE_TEMPLATE_STEPS}
                  steps={publicDraft.create}
                  onChange={(next) => setPublicDraft((current) => ({ ...current, create: next }))}
                />
                <ApprovalStepsEditor
                  label="修訂公版"
                  flowVersion="v4"
                  defaultSteps={V4_REVISION_TEMPLATE_STEPS}
                  steps={publicDraft.revise}
                  onChange={(next) => setPublicDraft((current) => ({ ...current, revise: next }))}
                />
                <ApprovalStepsEditor
                  label="廢止公版"
                  flowVersion="v4"
                  defaultSteps={V4_ABOLISH_TEMPLATE_STEPS}
                  steps={publicDraft.abolish}
                  onChange={(next) => setPublicDraft((current) => ({ ...current, abolish: next }))}
                />
                <div className="capa-action-bar">
                  <button
                    type="button"
                    className="button button-primary"
                    onClick={() => void savePublicTemplates()}
                    disabled={saving}
                  >
                    {saving ? "儲存中…" : "儲存公版"}
                  </button>
                </div>
              </section>

              {/* (3) 每類別／每單位審核關卡 */}
              <section className="panel">
                <h2>每類別審核關卡</h2>
                <p className="settings-note">
                  每個文件類別各自的審核關卡（預設全部關卡都有，可自訂增減／順序）。未設定者沿用公版；已自訂者不跟公版變。
                </p>
                <div className="subcat-flow-grid">
                  {categoryTargets.map((target) => {
                    const key = templateKeyFor(target.category, target.subCategory);
                    const customized = !!(settings.templates?.[key]?.length);
                    const steps = resolveV4TemplateSteps(
                      settings.templates ?? {},
                      target.category,
                      target.subCategory,
                      "修訂",
                      settings.publicTemplates,
                    );
                    return (
                      <article key={key} className="subcat-flow-card">
                        <div className="subcat-flow-head">
                          <b>{target.label}</b>
                          <span className="subcat-flow-kind">審核關卡</span>
                        </div>
                        <div className="subcat-flow-meta">
                          {customized ? "已自訂" : "未設定，沿用公版"}・審核關卡共 {steps.length} 關
                        </div>
                        <div className="capa-action-bar">
                          <button
                            type="button"
                            className="button button-outline button-sm"
                            onClick={() => openStepsModal(target)}
                          >
                            設定審核關卡
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
                {mode === "分開設定" && (
                  <>
                    <h3>指標分開單位審核關卡（{splitBy}分開）</h3>
                    <p className="settings-note">
                      指標目前為分開設定；未設定該單位者沿用共用設定（文件「護理指標」同一套）。
                    </p>
                    <div className="subcat-flow-grid">
                      {unitKeys.map((unit) => {
                        const stored =
                          splitBy === "依品管組"
                            ? settings.indicator?.templatesByGroup?.[unit.key]
                            : settings.indicator?.templatesBySubCategory?.[unit.key];
                        const customized = !!(stored && stored.length > 0);
                        const steps = resolveIndicatorApprovalTemplateSteps(settings, {
                          groupId: splitBy === "依品管組" ? unit.key : "",
                          subCategory: splitBy === "依子類" ? unit.key : "",
                        });
                        return (
                          <article key={unit.key} className="subcat-flow-card">
                            <div className="subcat-flow-head">
                              <b>{unit.label}</b>
                              <span className="subcat-flow-kind">審核關卡</span>
                            </div>
                            <div className="subcat-flow-meta">
                              {customized ? "已自訂" : "未設定，沿用共用設定"}・審核關卡共 {steps.length} 關
                            </div>
                            <div className="capa-action-bar">
                              <button
                                type="button"
                                className="button button-outline button-sm"
                                onClick={() => openUnitModal(unit)}
                              >
                                設定審核關卡
                              </button>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </>
                )}
                {mode === "共用設定" && (
                  <p className="settings-note">
                    指標目前為共用設定，沿用文件「護理指標」類別的同一套關卡；如需為各單位自訂關卡，請先在下方切換為分開設定。
                  </p>
                )}
              </section>

              {/* (4) 指標送審方式 */}
              <section className="panel">
                <h2>指標送審方式</h2>
                <p className="settings-note">
                  指標關卡：共用設定沿用文件同一套；分開設定時依品管組或依子類各設一套關卡，未設定該單位者沿用共用設定。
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
                <div className="capa-action-bar">
                  <button
                    type="button"
                    className="button button-primary"
                    onClick={() => void saveIndicatorMode()}
                    disabled={saving}
                  >
                    {saving ? "儲存中…" : "儲存送審方式"}
                  </button>
                </div>
              </section>

              {/* (5) 修審提醒單一設定 */}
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

              {/* (6) 審核表設定 */}
              <section className="panel">
                <h2>審核表設定</h2>
                <p className="settings-note">
                  每類別的確認項目內容（文字可改寫、逐項可設定是否可勾不適用）。未設定者沿用 Word 2024 審查表預設文字；必要項目（內容正確、簡潔、流暢；衛教教材民眾表面效度）鎖定不可勾不適用。改寫只影響新案，已送審案件照建案時文字走完。
                </p>
                <div className="subcat-flow-grid">
                  {CHECK_ITEM_CATEGORIES.map(({ category, note }) => {
                    const customized = !!(settings.reviewFormItems?.[category]?.length);
                    const items = resolveEffectiveReviewCheckItems(settings, category, "");
                    return (
                      <article key={category} className="subcat-flow-card">
                        <div className="subcat-flow-head">
                          <b>{category}</b>
                          <span className="subcat-flow-kind">審核表設定</span>
                        </div>
                        <div className="subcat-flow-meta">
                          {customized ? "已自訂" : "未設定，沿用 Word 2024 預設"}・確認項目共 {items.length} 項
                        </div>
                        {note && <div className="subcat-flow-meta">{note}</div>}
                        <div className="capa-action-bar">
                          <button
                            type="button"
                            className="button button-outline button-sm"
                            onClick={() => openCheckModal(category)}
                          >
                            設定確認項目
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            </>
          )}
        </>
      )}

      {/* 類別關卡彈窗 */}
      {stepsTarget && settings && (
        <Modal
          title={`審核關卡：${stepsTarget.label}`}
          note="設定此類別的審核關卡（預設全部關卡都有，可自行增減／調整順序）；改設定只影響新案，已送審案件照原流程走完。未自訂者沿用公版。"
          onClose={() => setStepsTarget(null)}
          wide
        >
          <ApprovalStepsEditor
            label={`${stepsTarget.label}（${stepsModalKey}）`}
            flowVersion="v4"
            defaultSteps={V4_REVISION_TEMPLATE_STEPS}
            steps={stepsDraft}
            onChange={setStepsDraft}
          />
          <div className="capa-action-bar">
            <label className="form-field">
              套用公版
              <select
                className="text-input"
                value={applyPublicKind}
                onChange={(event) =>
                  setApplyPublicKind(event.target.value as "審閱" | "修訂" | "廢止" | "制定")
                }
                aria-label="套用公版種類"
              >
                <option value="修訂">修訂公版（8 關）</option>
                <option value="制定">制定公版（7 關）</option>
                <option value="廢止">廢止公版（4 關）</option>
                <option value="審閱">審閱公版（同修訂，8 關）</option>
              </select>
            </label>
            <button
              type="button"
              className="button button-outline"
              onClick={() =>
                setStepsDraft(deriveCategoryTemplateFromPublic(applyPublicKind, settings.publicTemplates))
              }
            >
              套用公版
            </button>
            {stepsCustomized && (
              <button
                type="button"
                className="button button-outline"
                onClick={() => void clearStepsCustom()}
                disabled={saving}
              >
                取消自訂，改回沿用公版
              </button>
            )}
            <button
              type="button"
              className="button button-secondary"
              onClick={() => setStepsTarget(null)}
            >
              取消
            </button>
            <button
              type="button"
              className="button button-primary"
              onClick={() => void saveStepsModal()}
              disabled={saving}
            >
              {saving ? "儲存中…" : "儲存設定"}
            </button>
          </div>
        </Modal>
      )}

      {/* 指標分開單位關卡彈窗 */}
      {unitTarget && settings && (
        <Modal
          title={`審核關卡：指標／${unitTarget.label}`}
          note="設定此單位的審核關卡（預設全部關卡都有，可自行增減／調整順序）；改設定只影響該單位的新案，已送審案件照原流程走完。未自訂者沿用共用設定。"
          onClose={() => setUnitTarget(null)}
          wide
        >
          <ApprovalStepsEditor
            label={`${unitTarget.label}（${splitBy === "依品管組" ? "依品管組" : "依子類"}）`}
            flowVersion="v4"
            defaultSteps={V4_REVISION_TEMPLATE_STEPS}
            steps={unitStepsDraft}
            onChange={setUnitStepsDraft}
          />
          <div className="capa-action-bar">
            {unitCustomized && (
              <button
                type="button"
                className="button button-outline"
                onClick={() => void clearUnitCustom()}
                disabled={saving}
              >
                取消自訂，改回沿用共用設定
              </button>
            )}
            <button
              type="button"
              className="button button-secondary"
              onClick={() => setUnitTarget(null)}
            >
              取消
            </button>
            <button
              type="button"
              className="button button-primary"
              onClick={() => void saveUnitModal()}
              disabled={saving}
            >
              {saving ? "儲存中…" : "儲存設定"}
            </button>
          </div>
        </Modal>
      )}

      {/* 審核表確認項目彈窗 */}
      {checkTarget && settings && (
        <Modal
          title={`審核表設定：${checkTarget}`}
          note="每條確認項目文字皆可改寫；非必要項目可設定是否可勾不適用（必要項目鎖定不可勾不適用）。改寫只影響新案，已送審案件照建案時文字走完。"
          onClose={() => setCheckTarget(null)}
          wide
        >
          {REVIEW_CHECK_GROUPS.map((group) => {
            const items = checkDraft.filter((item) => item.group === group);
            if (items.length === 0) return null;
            return (
              <div key={group}>
                <h4>{group}</h4>
                {items.map((item) => {
                  const required = REQUIRED_CHECK_ITEM_IDS.includes(item.id);
                  return (
                    <div key={item.id} className="form-field">
                      <label>
                        {item.appliesToSubCategories?.length
                          ? `僅適用子類：${item.appliesToSubCategories.join("、")}`
                          : item.kind === "specific"
                            ? "類別專屬"
                            : "共通項目"}
                        {required ? "（必要項目，不可勾不適用）" : ""}
                        <textarea
                          className="text-input"
                          value={item.text}
                          rows={2}
                          onChange={(event) =>
                            setCheckDraft((current) =>
                              current.map((row) =>
                                row.id === item.id ? { ...row, text: event.target.value } : row,
                              ),
                            )
                          }
                          aria-label={`確認項目文字（${item.id}）`}
                        />
                      </label>
                      <label className="form-field">
                        <input
                          type="checkbox"
                          checked={item.canBeNotApplicable !== false}
                          disabled={required}
                          onChange={(event) =>
                            setCheckDraft((current) =>
                              current.map((row) =>
                                row.id === item.id
                                  ? { ...row, canBeNotApplicable: event.target.checked }
                                  : row,
                              ),
                            )
                          }
                        />{" "}
                        可勾不適用
                      </label>
                    </div>
                  );
                })}
              </div>
            );
          })}
          <div className="capa-action-bar">
            <button
              type="button"
              className="button button-outline"
              onClick={() => setCheckDraft(resolveWordReviewFormTemplate(checkTarget).items.map((item) => ({ ...item })))}
            >
              恢復 Word 2024 預設
            </button>
            {checkCustomized && (
              <button
                type="button"
                className="button button-outline"
                onClick={() => void clearCheckCustom()}
                disabled={saving}
              >
                取消自訂，改回預設
              </button>
            )}
            <button
              type="button"
              className="button button-secondary"
              onClick={() => setCheckTarget(null)}
            >
              取消
            </button>
            <button
              type="button"
              className="button button-primary"
              onClick={() => void saveCheckModal()}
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
