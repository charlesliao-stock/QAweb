import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Database,
  Eye,
  Gauge,
  Mail,
  Megaphone,
  Pencil,
  Plus,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  writeBatch,
} from "../lib/db";
import {
  collection as rawCollection,
  getDocs as rawGetDocs,
  limit as rawLimit,
  orderBy as rawOrderBy,
  query as rawQuery,
  startAfter as rawStartAfter,
} from "firebase/firestore";
import {
  EmptyState,
  FilterPanel,
  FilterSearchField,
  ListPanel,
  PageHeading,
  SectionTitle,
  SortableTh,
  useTableSort,
  FormSelect,
} from "../components/ui";
import { getFirebaseDb } from "../lib/firebase";
import {
  getCachedRef,
  SYSTEM_CONFIG_KEY,
} from "../lib/refCache";
import { getDocCacheFirst } from "../lib/cacheFirst";
import { isDemoMode } from "../lib/demoMode";
import { useAuth } from "../lib/auth";
import { applyTheme } from "../lib/uiPrefs";
import { staffLabel } from "../lib/mask";
import { filterAuditRows, filterPersonalDataQueryRows, type AuditActionFilter } from "../lib/audit";
import {
  DEFAULT_SYSTEM_PARAMS,
  SYSTEM_PARAM_LABELS,
  SYSTEM_PARAM_SELECT_OPTIONS,
  runSystemSeed,
  themeName,
  type SystemParams,
  type UiThemeDef,
} from "../lib/seed";
import {
  clearThemeRegistry,
  ensureBuiltIns,
  loadThemes,
  themeToCssVars,
} from "../lib/themeRegistry";
import { isHexColor, validateThemeContrast } from "../lib/colorContrast";
import { usePermissions } from "../lib/usePermissions";
import { CapaPage } from "./CapaPage";
import { AnnouncementAdminSection } from "./AnnouncementAdminSection";
import {
  clearMaintenanceCache,
  DEFAULT_QUOTA_SETTINGS,
  normalizeQuotaSettings,
  type QuotaSettings,
  QUOTAS,
  type SystemStatus,
} from "../lib/maintenance";
import { AdminCleanupSection } from "./AdminCleanupSection";
import { DbStatusSection } from "./DbStatusSection";
import { FeatureGroupsSection } from "./FeatureGroupsSection";
import type { FeatureGroupSettings } from "../lib/featureGroups";
import { MailLogSection } from "./MailLogSection";
import { getReadMeter, resetReadMeter, subscribeReadMeter } from "../lib/readMeter";
import { fmtDateTime, fmtIsoDateTime, pad2 } from "../lib/ym";
function formatParamValue(key: keyof SystemParams, value: unknown): string {
  const opts = SYSTEM_PARAM_SELECT_OPTIONS[key];
  if (opts) {
    const s = String(value ?? "");
    return opts.find((o) => o.value === s)?.label ?? s;
  }
  if (typeof value === "boolean") return value ? "是" : "否";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") return value;
  return "—";
}

type ParamKind = "number" | "boolean" | "string" | "select";
function paramKindOf(key: keyof SystemParams): ParamKind {
  if (SYSTEM_PARAM_SELECT_OPTIONS[key]) return "select";
  const v = DEFAULT_SYSTEM_PARAMS[key];
  if (typeof v === "boolean") return "boolean";
  if (typeof v === "number") return "number";
  return "string";
}

function SystemInitSection({
  onAction,
  canManageRoles,
  themeTick,
}: {
  onAction: (message: string) => void;
  canManageRoles: boolean;
  /** 主題在模板管理區變更後遞增，觸發參數重讀（顯示目前主題名稱）。 */
  themeTick: number;
}) {
  const { user } = useAuth();
  const [params, setParams] = useState<SystemParams | null | undefined>(undefined);
  const [seeding, setSeeding] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<string, string | boolean>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getCachedRef(SYSTEM_CONFIG_KEY, () =>
        getDocCacheFirst(doc(getFirebaseDb(), "systemParams", "config")),
      )
      .then((snap) => {
        if (!cancelled) setParams(snap.exists() ? (snap.data() as SystemParams) : null);
      })
      .catch(() => {
        if (!cancelled) setParams(null);
      });
    return () => {
      cancelled = true;
    };
  }, [themeTick]);

  async function handleSeed() {
    if (!user || seeding) return;
    setSeeding(true);
    try {
      await runSystemSeed(getFirebaseDb(), user.staffId);
      const snap = await getCachedRef(SYSTEM_CONFIG_KEY, () =>
        getDocCacheFirst(doc(getFirebaseDb(), "systemParams", "config")),
      );
      setParams(snap.exists() ? (snap.data() as SystemParams) : null);
      onAction("系統初始化完成：已寫入預設參數與內建主題（職稱／角色請自行建立）");
    } catch {
      onAction("初始化失敗：權限不足或網路異常，請稍後再試");
    } finally {
      setSeeding(false);
    }
  }

  function startEdit() {
    if (!params) return;
    const d: Record<string, string | boolean> = {};
    (Object.keys(SYSTEM_PARAM_LABELS) as (keyof SystemParams)[]).forEach(
      (key) => {
        if (key === "uiTheme") return;
        const v = params[key];
        // 下拉欄位：舊資料缺值時退回預設值（如 statsCycle 預設 "year"）
        const fallback = SYSTEM_PARAM_SELECT_OPTIONS[key]
          ? DEFAULT_SYSTEM_PARAMS[key]
          : "";
        d[key] = typeof v === "boolean" ? v : String(v ?? fallback);
      },
    );
    setDraft(d);
    setEditing(true);
  }

  async function handleSaveParams() {
    if (!user || !params || saving) return;
    setSaving(true);
    try {
      const updates: Record<string, unknown> = {};
      (Object.keys(draft) as (keyof SystemParams)[]).forEach((key) => {
        const cur = params[key];
        const d = draft[key as string];
        if (typeof cur === "number") {
          const n = Number(d);
          updates[key] = Number.isFinite(n) ? n : cur;
        } else if (typeof cur === "boolean") {
          updates[key] = d === true;
        } else if (SYSTEM_PARAM_SELECT_OPTIONS[key]) {
          // 下拉欄位：只接受選項內的值，否則保留原值
          const opts = SYSTEM_PARAM_SELECT_OPTIONS[key]!;
          const s = String(d ?? "");
          updates[key] = opts.some((o) => o.value === s) ? s : cur;
        } else {
          updates[key] = String(d ?? "");
        }
      });
      updates.updatedAt = serverTimestamp();
      updates.updatedBy = user.staffId;
      await updateDoc(doc(getFirebaseDb(), "systemParams", "config"), updates);
      const snap = await getCachedRef(SYSTEM_CONFIG_KEY, () =>
        getDocCacheFirst(doc(getFirebaseDb(), "systemParams", "config")),
      );
      setParams(snap.exists() ? (snap.data() as SystemParams) : params);
      setEditing(false);
      onAction("系統參數已更新");
    } catch {
      onAction("參數儲存失敗：權限不足或網路異常");
    } finally {
      setSaving(false);
    }
  }

  const editableKeys = (Object.keys(SYSTEM_PARAM_LABELS) as (keyof SystemParams)[]).filter(
    (k) => k !== "uiTheme",
  );

  return (
    <section className="panel" id="system-init">
      <SectionTitle
        title="系統初始化"
        note={
          isDemoMode()
            ? "展示模式：系統參數、角色、職稱與展示資料已預載"
            : "首次啟用時寫入預設參數與內建主題"
        }
        action={
          params && canManageRoles && !editing ? (
            <button className="text-button" onClick={startEdit}>
              <Pencil size={13} /> 編輯參數
            </button>
          ) : undefined
        }
      />
      {params === undefined ? (
        <p className="settings-note">讀取中…</p>
      ) : params === null ? (
        canManageRoles ? (
          <div>
            <p className="settings-note">
              尚未初始化。將寫入 systemParams/config 預設參數（RAG
              黃燈區間、補審期限、草稿保留天數等）與內建主題。職稱／角色不再預設，請至「群組與人員」自行建立。
            </p>
            <button
              className="button button-primary"
              disabled={seeding}
              onClick={handleSeed}
            >
              <Database size={15} />
              {seeding ? "寫入中…" : "一鍵初始化系統參數"}
            </button>
          </div>
        ) : (
          <p className="settings-note">
            系統尚未初始化，請聯絡系統管理員執行初始化。
          </p>
        )
      ) : editing ? (
        <>
          <div className="form-grid">
            {editableKeys.map((key) => {
              const kind = paramKindOf(key);
              const val = draft[key as string];
              return (
                <div className="form-field" key={key}>
                  <label className="field-label">
                    {SYSTEM_PARAM_LABELS[key]}
                  </label>
                  {kind === "select" ? (
                    <div className="select-wrap">
                      <select
                        value={typeof val === "string" ? val : ""}
                        onChange={(e) =>
                          setDraft((p) => ({ ...p, [key]: e.target.value }))
                        }
                        aria-label={SYSTEM_PARAM_LABELS[key]}
                      >
                        {SYSTEM_PARAM_SELECT_OPTIONS[key]!.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                      <ChevronDown size={15} />
                    </div>
                  ) : kind === "boolean" ? (
                    <label className="check-row">
                      <input
                        type="checkbox"
                        checked={val === true}
                        onChange={(e) =>
                          setDraft((p) => ({ ...p, [key]: e.target.checked }))
                        }
                      />
                      <span>開啟</span>
                    </label>
                  ) : (
                    <input
                      className="text-input"
                      type={kind === "number" ? "number" : "text"}
                      value={typeof val === "string" ? val : ""}
                      onChange={(e) =>
                        setDraft((p) => ({ ...p, [key]: e.target.value }))
                      }
                    />
                  )}
                </div>
              );
            })}
          </div>
          <div className="form-actions">
            <button
              className="button button-primary"
              disabled={saving}
              onClick={handleSaveParams}
            >
              {saving ? "儲存中…" : "儲存參數"}
            </button>
            <button
              className="button button-outline"
              onClick={() => setEditing(false)}
            >
              取消
            </button>
          </div>
        </>
      ) : (
        <dl className="param-list">
          {(Object.keys(SYSTEM_PARAM_LABELS) as (keyof SystemParams)[]).map(
            (key) =>
              key === "uiTheme" ? (
                <div key={key} className="param-row">
                  <dt>{SYSTEM_PARAM_LABELS[key]}</dt>
                  <dd>
                    {themeName(params.uiTheme || "green-2")}
                    <span className="muted-text">
                      （請至下方「模板管理」切換）
                    </span>
                  </dd>
                </div>
              ) : (
                <div key={key} className="param-row">
                  <dt>{SYSTEM_PARAM_LABELS[key]}</dt>
                  <dd>{formatParamValue(key, params[key])}</dd>
                </div>
              ),
          )}
        </dl>
      )}
    </section>
  );
}

/* ================= 模板管理（v1.32.0，資料驅動） =================
   主題定義在 Firestore uiThemes 集合（見 src/lib/themeRegistry.ts），
   新增一套模板不需發版。刪除自訂模板＝真刪；內建模板只能隱藏／還原。
   防呆：green-2 不可隱藏／刪／改；內建線上不改色；自訂 id 不可撞內建；
   至少留 1 套可見；刪使用中主題自動切回 green-2。 */

const THEME_ID_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

type ThemeDraft = UiThemeDef;

const THEME_HEX_KEYS = [
  "teal",
  "tealDeep",
  "tealSoft",
  "accent",
  "accentDeep",
  "accentSoft",
  "accent2",
  "accent2Deep",
  "accent2Soft",
  "bg",
  "btnHoverBg",
  "btnHoverColor",
  "rowHover",
  "navHover",
] as const;
type ThemeHexKey = (typeof THEME_HEX_KEYS)[number];

const THEME_HEX_LABELS: Record<ThemeHexKey, string> = {
  teal: "主色",
  tealDeep: "主色深版",
  tealSoft: "主色淡底",
  accent: "輔色",
  accentDeep: "輔色深版",
  accentSoft: "輔色淡底",
  accent2: "點綴色",
  accent2Deep: "點綴色深版",
  accent2Soft: "點綴色淡底",
  bg: "頁面底色",
  btnHoverBg: "主按鈕 hover 底",
  btnHoverColor: "主按鈕 hover 文字",
  rowHover: "表格列 hover 底",
  navHover: "導覽 hover 底",
};

function TemplateManagementSection({
  onAction,
  onThemeChanged,
}: {
  onAction: (message: string) => void;
  onThemeChanged: () => void;
}) {
  const { user } = useAuth();
  const [themes, setThemes] = useState<UiThemeDef[] | null>(null);
  const [currentId, setCurrentId] = useState("green-2");
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ThemeDraft | null>(null);
  const [copyFromId, setCopyFromId] = useState("printmax-green");
  const [formError, setFormError] = useState("");
  const [formWarnings, setFormWarnings] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const visible = useMemo(
    () => (themes ?? []).filter((t) => !t.hidden),
    [themes],
  );
  const hidden = useMemo(
    () => (themes ?? []).filter((t) => t.hidden),
    [themes],
  );

  async function loadAll() {
    try {
      const db = getFirebaseDb();
      if (user) await ensureBuiltIns(user.staffId);
      clearThemeRegistry();
      const defs = await loadThemes();
      setThemes(defs);
      const snap = await getCachedRef(SYSTEM_CONFIG_KEY, () =>
        getDocCacheFirst(doc(db, "systemParams", "config")),
      );
      if (snap.exists()) {
        const t = (snap.data() as { uiTheme?: unknown }).uiTheme;
        if (typeof t === "string" && t) setCurrentId(t);
      }
    } catch {
      onAction("讀取模板清單失敗");
      setThemes([]);
    }
  }

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function reloadThemes() {
    clearThemeRegistry();
    setThemes(await loadThemes());
  }

  async function handleSetActive(def: UiThemeDef) {
    if (!user || busyId) return;
    setBusyId(def.id);
    try {
      await updateDoc(doc(getFirebaseDb(), "systemParams", "config"), {
        uiTheme: def.id,
        updatedAt: serverTimestamp(),
        updatedBy: user.staffId,
      });
      setCurrentId(def.id);
      applyTheme(def.id);
      setPreviewId(null);
      onThemeChanged();
      onAction(`主題配色已切換為「${def.name}」（全院統一）`);
    } catch {
      onAction("主題切換失敗：權限不足或網路異常");
    } finally {
      setBusyId(null);
    }
  }

  function handlePreview(def: UiThemeDef) {
    applyTheme(def.id);
    setPreviewId(def.id);
  }

  function cancelPreview() {
    applyTheme(currentId);
    setPreviewId(null);
  }

  async function handleHide(def: UiThemeDef) {
    if (!user || busyId) return;
    if (def.id === "green-2") {
      onAction("「雅致綠」為預設主題，不可隱藏");
      return;
    }
    if (visible.length <= 1) {
      onAction("至少保留一套可見主題");
      return;
    }
    const active = def.id === currentId;
    if (
      active &&
      !window.confirm(
        `「${def.name}」目前使用中，隱藏後全院主題將切回「雅致綠」。確定隱藏？`,
      )
    )
      return;
    if (!active && !window.confirm(`確定隱藏模板「${def.name}」？`)) return;
    setBusyId(def.id);
    try {
      const db = getFirebaseDb();
      if (active) {
        const batch = writeBatch(db);
        batch.update(doc(db, "uiThemes", def.id), {
          hidden: true,
          updatedAt: serverTimestamp(),
          updatedBy: user.staffId,
        });
        batch.update(doc(db, "systemParams", "config"), {
          uiTheme: "green-2",
          updatedAt: serverTimestamp(),
          updatedBy: user.staffId,
        });
        await batch.commit();
        setCurrentId("green-2");
        applyTheme("green-2");
        onThemeChanged();
        onAction(`已隱藏「${def.name}」，全院主題已切回「雅致綠」`);
      } else {
        await updateDoc(doc(db, "uiThemes", def.id), {
          hidden: true,
          updatedAt: serverTimestamp(),
          updatedBy: user.staffId,
        });
        onAction(`已隱藏模板「${def.name}」`);
      }
      await reloadThemes();
    } catch {
      onAction("隱藏失敗：權限不足或網路異常");
    } finally {
      setBusyId(null);
    }
  }

  async function handleRestore(def: UiThemeDef) {
    if (!user || busyId) return;
    setBusyId(def.id);
    try {
      await updateDoc(doc(getFirebaseDb(), "uiThemes", def.id), {
        hidden: false,
        updatedAt: serverTimestamp(),
        updatedBy: user.staffId,
      });
      await reloadThemes();
      onAction(`已還原模板「${def.name}」`);
    } catch {
      onAction("還原失敗：權限不足或網路異常");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(def: UiThemeDef) {
    if (!user || busyId) return;
    if (def.builtIn) {
      onAction("內建模板不可刪除，只能隱藏");
      return;
    }
    const active = def.id === currentId;
    if (
      !window.confirm(
        active
          ? `「${def.name}」目前使用中，刪除後全院主題將切回「雅致綠」。確定刪除？此動作無法復原。`
          : `確定刪除自訂模板「${def.name}」？此動作無法復原。`,
      )
    )
      return;
    setBusyId(def.id);
    try {
      const db = getFirebaseDb();
      if (active) {
        const batch = writeBatch(db);
        batch.delete(doc(db, "uiThemes", def.id));
        batch.update(doc(db, "systemParams", "config"), {
          uiTheme: "green-2",
          updatedAt: serverTimestamp(),
          updatedBy: user.staffId,
        });
        await batch.commit();
        setCurrentId("green-2");
        applyTheme("green-2");
        onThemeChanged();
        onAction(`已刪除「${def.name}」，全院主題已切回「雅致綠」`);
      } else {
        await deleteDoc(doc(db, "uiThemes", def.id));
        onAction(`已刪除自訂模板「${def.name}」`);
      }
      await reloadThemes();
    } catch {
      onAction("刪除失敗：權限不足或網路異常");
    } finally {
      setBusyId(null);
    }
  }

  async function handleEnsure() {
    if (!user || busyId) return;
    setBusyId("__ensure");
    try {
      await ensureBuiltIns(user.staffId);
      await reloadThemes();
      onAction("已補齊內建模板");
    } catch {
      onAction("補齊失敗：權限不足或網路異常");
    } finally {
      setBusyId(null);
    }
  }

  function openCreate() {
    const src =
      (themes ?? []).find((t) => t.id === copyFromId) ??
      (themes ?? [])[0];
    if (!src) return;
    const order = Math.max(0, ...(themes ?? []).map((t) => t.order)) + 1;
    setDraft({
      ...src,
      id: "",
      name: "",
      source: "管理員自訂",
      builtIn: false,
      hidden: false,
      order,
    });
    setEditingId(null);
    setFormError("");
    setFormWarnings([]);
    setFormOpen(true);
  }

  function openEdit(def: UiThemeDef) {
    setDraft({ ...def });
    setEditingId(def.id);
    setFormError("");
    setFormWarnings([]);
    setFormOpen(true);
  }

  function handleCopyFromChange(nextId: string) {
    setCopyFromId(nextId);
    if (editingId != null) return;
    setDraft((prev) => {
      if (!prev) return prev;
      const src = (themes ?? []).find((t) => t.id === nextId);
      if (!src) return prev;
      return {
        ...src,
        id: prev.id,
        name: prev.name,
        source: "管理員自訂",
        builtIn: false,
        hidden: false,
        order: prev.order,
      };
    });
  }

  async function handleSaveTheme() {
    if (!draft || !user) return;
    const name = draft.name.trim();
    if (!name) {
      setFormError("請填寫模板名稱");
      return;
    }
    if (editingId == null) {
      if (!THEME_ID_PATTERN.test(draft.id)) {
        setFormError(
          "模板 id 須為小寫英文／數字／連字號（kebab-case），例如 edu-blue",
        );
        return;
      }
      if ((themes ?? []).some((t) => t.id === draft.id)) {
        setFormError(`模板 id「${draft.id}」已存在`);
        return;
      }
    }
    for (const key of THEME_HEX_KEYS) {
      if (!isHexColor(draft[key])) {
        setFormError(`欄位「${THEME_HEX_LABELS[key]}」須為 #rrggbb 格式`);
        return;
      }
    }
    if (
      !Number.isInteger(draft.radiusBtn) ||
      draft.radiusBtn < 0 ||
      draft.radiusBtn > 999 ||
      !Number.isInteger(draft.radiusCard) ||
      draft.radiusCard < 0 ||
      draft.radiusCard > 999 ||
      !Number.isInteger(draft.lift) ||
      draft.lift < 0 ||
      draft.lift > 10
    ) {
      setFormError("圓角須為 0–999 整數，上浮須為 0–10 整數");
      return;
    }
    if (draft.grad !== "none" && draft.grad.trim() === "") {
      setFormError("卡片頂條漸層請填 CSS 字串或 none");
      return;
    }
    const { errors, warnings } = validateThemeContrast(draft);
    if (errors.length > 0) {
      setFormError(errors.join("；"));
      return;
    }
    setFormWarnings(warnings);
    setSaving(true);
    try {
      const db = getFirebaseDb();
      const payload = {
        ...draft,
        name,
        updatedAt: serverTimestamp(),
        updatedBy: user.staffId,
      };
      if (editingId == null) {
        await setDoc(doc(db, "uiThemes", draft.id), payload);
        onAction(`已新增模板「${name}」，不需發版，各裝置下次載入即出現`);
      } else {
        await updateDoc(doc(db, "uiThemes", editingId), payload);
        onAction(`模板「${name}」已更新`);
      }
      setFormOpen(false);
      setDraft(null);
      await reloadThemes();
    } catch {
      setFormError("儲存失敗：權限不足或網路異常");
    } finally {
      setSaving(false);
    }
  }

  const setDraftField = <K extends keyof ThemeDraft>(
    key: K,
    value: ThemeDraft[K],
  ) => setDraft((prev) => (prev ? { ...prev, [key]: value } : prev));

  function colorField(key: ThemeHexKey) {
    if (!draft) return null;
    return (
      <div className="form-field" key={key}>
        <label className="field-label">{THEME_HEX_LABELS[key]}</label>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <input
            type="color"
            value={draft[key]}
            onChange={(e) => setDraftField(key, e.target.value)}
            aria-label={THEME_HEX_LABELS[key]}
          />
          <input
            className="text-input"
            value={draft[key]}
            onChange={(e) => setDraftField(key, e.target.value)}
          />
        </div>
      </div>
    );
  }

  function numField(
    label: string,
    key: "radiusBtn" | "radiusCard" | "lift" | "order",
  ) {
    if (!draft) return null;
    return (
      <div className="form-field" key={key}>
        <label className="field-label">{label}</label>
        <input
          className="text-input"
          type="number"
          value={draft[key]}
          onChange={(e) =>
            setDraftField(key, Number(e.target.value) || 0)
          }
        />
      </div>
    );
  }

  function themeCard(def: UiThemeDef) {
    const previewVars = themeToCssVars(def) as CSSProperties;
    const isActive = def.id === currentId;
    const isDefault = def.id === "green-2";
    return (
      <div
        key={def.id}
        className="panel"
        style={{ ...previewVars, padding: 16 }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: 8,
          }}
        >
          <b>{def.name}</b>
          <span style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
            {isActive && (
              <span className="status-pill success">使用中</span>
            )}
            {def.hidden && (
              <span className="status-pill warning">已隱藏</span>
            )}
            {def.builtIn ? (
              <span className="muted-text">內建</span>
            ) : (
              <span className="muted-text">自訂</span>
            )}
          </span>
        </div>
        <div className="muted-text" style={{ fontSize: 12, marginTop: 2 }}>
          <code>{def.id}</code> · {def.source}
        </div>
        <div style={{ display: "flex", gap: 6, margin: "10px 0" }}>
          {[def.teal, def.accent, def.accent2].map((c) => (
            <span
              key={c}
              title={c}
              style={{
                width: 18,
                height: 18,
                borderRadius: "50%",
                background: c,
                border: "1px solid #e8edef",
              }}
            />
          ))}
        </div>
        <div
          style={{
            background: "var(--teal-soft)",
            borderRadius: "var(--radius-card)",
            padding: 10,
            marginBottom: 10,
          }}
        >
          <span
            className="button button-primary"
            style={{ pointerEvents: "none" }}
          >
            主按鈕
          </span>{" "}
          <span style={{ color: "var(--teal-deep)", fontWeight: 700 }}>
            預覽文字
          </span>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <button
            className="text-button"
            disabled={busyId === def.id}
            onClick={() => handlePreview(def)}
          >
            <Eye size={13} /> 預覽
          </button>
          {!def.hidden && !isActive && (
            <button
              className="text-button"
              disabled={busyId === def.id}
              onClick={() => void handleSetActive(def)}
            >
              <Check size={13} /> 設為使用中
            </button>
          )}
          {def.builtIn ? (
            def.hidden ? (
              <button
                className="text-button"
                disabled={busyId === def.id}
                onClick={() => void handleRestore(def)}
              >
                <RotateCcw size={13} /> 還原
              </button>
            ) : (
              !isDefault && (
                <button
                  className="text-button"
                  disabled={busyId === def.id || visible.length <= 1}
                  onClick={() => void handleHide(def)}
                >
                  <X size={13} /> 隱藏
                </button>
              )
            )
          ) : (
            <>
              <button
                className="text-button"
                onClick={() => openEdit(def)}
              >
                <Pencil size={13} /> 編輯
              </button>
              <button
                className="text-button"
                disabled={busyId === def.id}
                onClick={() => void handleDelete(def)}
              >
                <Trash2 size={13} /> 刪除
              </button>
            </>
          )}
          {isDefault && <span className="muted-text">預設主題</span>}
        </div>
      </div>
    );
  }

  const gridStyle: CSSProperties = {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(min(240px, 100%), 1fr))",
    gap: 12,
  };

  return (
    <section className="panel" id="template-management">
      <SectionTitle
        title="模板管理"
        note="新增模板不需發版；內建模板只能隱藏，改色請複製成自訂模板再改"
        action={
          <button
            className="button button-outline"
            disabled={busyId === "__ensure"}
            onClick={() => void handleEnsure()}
          >
            補齊內建模板
          </button>
        }
      />
      {previewId && (
        <div
          className="admin-alert"
          style={{ marginBottom: 12 }}
          role="status"
        >
          <Eye size={17} />
          <span>
            預覽中：
            <b>{(themes ?? []).find((t) => t.id === previewId)?.name ?? previewId}</b>
            （尚未套用全院）
          </span>
          <button
            className="button button-primary"
            style={{ marginLeft: "auto" }}
            onClick={() => {
              const def = (themes ?? []).find((t) => t.id === previewId);
              if (def) void handleSetActive(def);
            }}
          >
            套用為全院主題
          </button>
          <button className="button button-outline" onClick={cancelPreview}>
            取消預覽
          </button>
        </div>
      )}
      {themes === null ? (
        <p className="settings-note">讀取中…</p>
      ) : (
        <>
          <div style={gridStyle}>{visible.map((t) => themeCard(t))}</div>
          {hidden.length > 0 && (
            <>
              <div style={{ marginTop: 16 }}>
                <SectionTitle
                  title="已隱藏"
                  note="還原後可再設為使用中"
                />
              </div>
              <div style={gridStyle}>{hidden.map((t) => themeCard(t))}</div>
            </>
          )}
          <div className="form-actions" style={{ marginTop: 12 }}>
            <button
              className="button button-outline"
              onClick={openCreate}
            >
              <Plus size={14} /> 新增模板
            </button>
          </div>
          {formOpen && draft && (
            <div className="panel" style={{ marginTop: 12 }}>
              <SectionTitle
                title={editingId ? `編輯模板「${draft.name || editingId}」` : "新增模板"}
                note={
                  editingId
                    ? "僅自訂模板可編輯；id 建立後不可改"
                    : "先選複製來源，再改名稱與顏色；儲存後不需發版"
                }
              />
              <div className="form-grid">
                {editingId == null && (
                  <>
                    <FormSelect label="複製來源" value={copyFromId}
                          onChange={(e) =>
                            handleCopyFromChange(e.target.value)
                          }
                          aria-label="複製來源">
                          {(themes ?? []).map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name}（{t.id}）
                            </option>
                          ))}
                        </FormSelect>
                    <div className="form-field">
                      <label className="field-label">模板 id *</label>
                      <input
                        className="text-input"
                        value={draft.id}
                        onChange={(e) =>
                          setDraftField("id", e.target.value.trim())
                        }
                        placeholder="例如 edu-blue"
                      />
                    </div>
                  </>
                )}
                <div className="form-field">
                  <label className="field-label">模板名稱 *</label>
                  <input
                    className="text-input"
                    value={draft.name}
                    onChange={(e) => setDraftField("name", e.target.value)}
                    placeholder="例如 教育寶藍"
                  />
                </div>
                {colorField("teal")}
                {colorField("accent")}
                {colorField("accent2")}
                {colorField("bg")}
              </div>
              <details style={{ marginTop: 4 }}>
                <summary style={{ cursor: "pointer", fontWeight: 700 }}>
                  進階：淡底、hover 與殼層
                </summary>
                <div className="form-grid" style={{ marginTop: 12 }}>
                  {colorField("tealDeep")}
                  {colorField("tealSoft")}
                  {colorField("accentDeep")}
                  {colorField("accentSoft")}
                  {colorField("accent2Deep")}
                  {colorField("accent2Soft")}
                  {colorField("btnHoverBg")}
                  {colorField("btnHoverColor")}
                  {colorField("rowHover")}
                  {colorField("navHover")}
                  <div className="form-field">
                    <label className="field-label">卡片頂條漸層（或 none）</label>
                    <input
                      className="text-input"
                      value={draft.grad}
                      onChange={(e) => setDraftField("grad", e.target.value)}
                    />
                  </div>
                  <div className="form-field">
                    <label className="field-label">主按鈕 hover 陰影（或 none）</label>
                    <input
                      className="text-input"
                      value={draft.shadowHover}
                      onChange={(e) =>
                        setDraftField("shadowHover", e.target.value)
                      }
                    />
                  </div>
                  <div className="form-field">
                    <label className="field-label">卡片 hover 陰影（或 none）</label>
                    <input
                      className="text-input"
                      value={draft.shadowCardHover}
                      onChange={(e) =>
                        setDraftField("shadowCardHover", e.target.value)
                      }
                    />
                  </div>
                  {numField("按鈕圓角 px（999＝膠囊）", "radiusBtn")}
                  {numField("卡片圓角 px", "radiusCard")}
                  {numField("卡片 hover 上浮 px", "lift")}
                  {numField("排序", "order")}
                </div>
              </details>
              {formError && <div className="login-error">{formError}</div>}
              {formWarnings.length > 0 && (
                <p className="settings-note">
                  提醒：{formWarnings.join("；")}
                </p>
              )}
              <div className="form-actions">
                <button
                  className="button button-primary"
                  disabled={saving}
                  onClick={() => void handleSaveTheme()}
                >
                  {saving ? "儲存中…" : editingId ? "儲存修改" : "新增模板"}
                </button>
                <button
                  className="button button-outline"
                  onClick={() => {
                    setFormOpen(false);
                    setDraft(null);
                  }}
                >
                  取消
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}


/* ================= 稽核軌跡 ================= */

interface AuditRow {
  id: string;
  timeText: string;
  dateKey: string;
  /** 排序用毫秒時間戳（合併兩集合後依時間倒序） */
  ts: number;
  actorLabel: string;
  action: string;
  actionCode: string;
  target: string;
  detail: string;
  /** 完整 IP（v1.89.12 起顯示完整）；取不到為 "" */
  ip: string;
  /** 來源：audit＝auditLogs（已驗證操作／登入），attempt＝authLoginAttempts（登入失敗，未驗證職編） */
  source: "audit" | "attempt";
}

/** 每頁筆數（auditLogs 與 authLoginAttempts 各取一頁再合併排序） */
const AUDIT_PAGE_SIZE = 50;

/** v1.89.11：稽核軌跡紀錄（唯讀列表；查詢限系統管理員，見 firestore.rules）。
 * 併入登入失敗紀錄（authLoginAttempts，只寫 Firebase，雙寫層讀不到，
 * 故以 raw Firestore 讀取；未驗證職編標示「（未驗證）」）。
 * 登入類事件保留 12 個月（清理另立）。 */
function AuditLogSection({ canManageRoles }: { canManageRoles: boolean }) {
  const [rows, setRows] = useState<AuditRow[] | null>(null);
  const [open, setOpen] = useState(false);
  const [keyword, setKeyword] = useState("");
  const [keywordDraft, setKeywordDraft] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [actionFilter, setActionFilter] = useState<AuditActionFilter>("all");
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const auditCursorRef = useRef<any>(null);
  const attemptCursorRef = useRef<any>(null);

  const toAuditRow = (d: { id: string; data: () => Record<string, unknown> }): AuditRow => {
    const data = d.data();
    const createdAt = (
      data.createdAt as { toDate?: () => Date } | undefined
    )?.toDate?.();
    const actor = typeof data.actor === "string" ? data.actor : "";
    const actorName = typeof data.actorName === "string" ? data.actorName : "";
    const targetId = typeof data.targetId === "string" ? data.targetId : "";
    const y = createdAt ? createdAt.getFullYear() : 0;
    const m = createdAt ? pad2(createdAt.getMonth() + 1) : "00";
    const day = createdAt ? pad2(createdAt.getDate()) : "00";
    return {
      id: `audit:${d.id}`,
      timeText: createdAt ? fmtDateTime(createdAt) : "—",
      dateKey: `${y}-${m}-${day}`,
      ts: createdAt ? createdAt.getTime() : 0,
      actorLabel: staffLabel(actor, actorName),
      action: typeof data.action === "string" ? data.action : "",
      actionCode: typeof data.actionCode === "string" ? data.actionCode : "",
      target: targetId,
      detail: typeof data.detail === "string" ? data.detail : "",
      ip: typeof data.ip === "string" ? data.ip : "",
      source: "audit",
    };
  };

  const toAttemptRow = (d: { id: string; data: () => Record<string, unknown> }): AuditRow => {
    const data = d.data();
    const createdAt = (
      data.createdAt as { toDate?: () => Date } | undefined
    )?.toDate?.();
    const attempted =
      typeof data.attemptedStaffId === "string" ? data.attemptedStaffId : "";
    const failureCode =
      typeof data.failureCode === "string" ? data.failureCode : "";
    const reason = typeof data.reason === "string" ? data.reason : "";
    const y = createdAt ? createdAt.getFullYear() : 0;
    const m = createdAt ? pad2(createdAt.getMonth() + 1) : "00";
    const day = createdAt ? pad2(createdAt.getDate()) : "00";
    return {
      id: `attempt:${d.id}`,
      timeText: createdAt ? fmtDateTime(createdAt) : "—",
      dateKey: `${y}-${m}-${day}`,
      ts: createdAt ? createdAt.getTime() : 0,
      // 未驗證職編：輸入原文，明確標示，不可與已驗證 actor 混用
      actorLabel: attempted ? `${attempted}（未驗證）` : "—（未驗證）",
      action: "登入失敗",
      actionCode: "auth.login_failed",
      target: "—",
      detail: `登入失敗紀錄｜${failureCode || "—"}${reason ? `｜${reason}` : ""}`,
      ip: typeof data.ip === "string" ? data.ip : "",
      source: "attempt",
    };
  };

  /** 讀一頁（兩集合各取一頁、合併後依時間倒序）；cursor 為 null 時讀首頁 */
  const loadPage = useCallback(async () => {
    const auditQ = auditCursorRef.current
      ? query(
          collection(getFirebaseDb(), "auditLogs"),
          orderBy("createdAt", "desc"),
          startAfter(auditCursorRef.current),
          limit(AUDIT_PAGE_SIZE),
        )
      : query(
          collection(getFirebaseDb(), "auditLogs"),
          orderBy("createdAt", "desc"),
          limit(AUDIT_PAGE_SIZE),
        );
    const auditSnap = await getDocs(auditQ);
    // authLoginAttempts 只寫 Firebase（雙寫層讀不到），以 raw Firestore 讀取；
    // 展示模式或無權限時讀不到，視為空頁，不擋主表顯示。
    let attemptDocs: { id: string; data: () => Record<string, unknown> }[] = [];
    let attemptLast: any = null;
    try {
      const attemptQ = attemptCursorRef.current
        ? rawQuery(
            rawCollection(getFirebaseDb(), "authLoginAttempts"),
            rawOrderBy("createdAt", "desc"),
            rawStartAfter(attemptCursorRef.current),
            rawLimit(AUDIT_PAGE_SIZE),
          )
        : rawQuery(
            rawCollection(getFirebaseDb(), "authLoginAttempts"),
            rawOrderBy("createdAt", "desc"),
            rawLimit(AUDIT_PAGE_SIZE),
          );
      const attemptSnap = await rawGetDocs(attemptQ);
      attemptDocs = attemptSnap.docs as unknown as typeof attemptDocs;
      attemptLast = attemptSnap.docs[attemptSnap.docs.length - 1] ?? null;
    } catch {
      attemptDocs = [];
    }
    const auditLast = auditSnap.docs[auditSnap.docs.length - 1] ?? null;
    auditCursorRef.current = auditLast;
    attemptCursorRef.current = attemptLast;
    setHasMore(
      auditSnap.docs.length === AUDIT_PAGE_SIZE ||
        attemptDocs.length === AUDIT_PAGE_SIZE,
    );
    const pageRows = [
      ...auditSnap.docs.map(toAuditRow),
      ...attemptDocs.map(toAttemptRow),
    ].sort((a, b) => b.ts - a.ts);
    return pageRows;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!canManageRoles || !open || rows !== null) return;
    let cancelled = false;
    loadPage()
      .then((pageRows) => {
        if (!cancelled) setRows(pageRows);
      })
      .catch(() => {
        if (!cancelled) setRows([]);
      });
    return () => {
      cancelled = true;
    };
  }, [canManageRoles, open, rows, loadPage]);

  const loadMore = () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    loadPage()
      .then((pageRows) => {
        setRows((prev) =>
          prev
            ? [...prev, ...pageRows].sort((a, b) => b.ts - a.ts)
            : pageRows,
        );
      })
      .catch(() => {
        /* 載入更多失敗不清空已顯示的紀錄 */
      })
      .finally(() => setLoadingMore(false));
  };

  const refresh = () => {
    auditCursorRef.current = null;
    attemptCursorRef.current = null;
    setHasMore(false);
    setRows(null);
  };

  const filtered = useMemo(
    () => (rows ? filterAuditRows(rows, keyword, dateFilter, actionFilter) : []),
    [rows, keyword, dateFilter, actionFilter],
  );

  const {
    sortedRows: sortedAudit,
    sort: auditSort,
    toggleSort: toggleAuditSort,
  } = useTableSort<AuditRow, "time" | "actor" | "action" | "target" | "detail" | "ip">(
    filtered,
    {
      time: (r) => r.dateKey,
      actor: (r) => r.actorLabel,
      action: (r) => r.action,
      target: (r) => r.target,
      detail: (r) => r.detail,
      ip: (r) => r.ip,
    },
  );

  const toggleButton = (
    <button
      className="text-button"
      onClick={() => setOpen((o) => !o)}
      aria-expanded={open}
    >
      {open ? "收合" : "展開"}{" "}
      <ChevronRight
        size={14}
        style={{
          transform: open ? "rotate(90deg)" : undefined,
          verticalAlign: "-2px",
        }}
      />
    </button>
  );

  // 未展開／無權限／讀取中：維持單一摺疊面板
  if (!canManageRoles || !open || rows === null) {
    return (
      <section className="panel data-panel">
        <div className="panel-inset">
          <SectionTitle
            title="稽核軌跡紀錄"
            note="每頁 50 筆，可載入更多；含登入／登出與登入失敗紀錄，僅系統管理員可查閱"
            action={canManageRoles ? toggleButton : undefined}
          />
        </div>
        <div className="panel-inset">
          <p className="settings-note">
            {!canManageRoles
              ? "稽核軌跡僅開放系統管理員查閱。"
              : !open
                ? "平時隱藏，需要時點右上「展開」查看，可關鍵字搜尋、日期與動作篩選。登入失敗紀錄來自 authLoginAttempts，職編為輸入原文、未驗證；登入類事件保留 12 個月。"
                : "讀取中…"}
          </p>
        </div>
      </section>
    );
  }

  return (
    <>
      <FilterPanel
        actions={
          (keyword.trim() || dateFilter || actionFilter !== "all") && (
            <button
              type="button"
              className="button button-outline"
              onClick={() => {
                setKeyword("");
                setKeywordDraft("");
                setDateFilter("");
                setActionFilter("all");
              }}
            >
              清除篩選
            </button>
          )
        }
      >
        <FilterSearchField
          label="關鍵字搜尋"
          placeholder="人員／動作／對象／說明"
          value={keywordDraft}
          onChange={setKeywordDraft}
          onSearch={() => setKeyword(keywordDraft)}
        />
        <div className="form-field">
          <label className="field-label">日期篩選</label>
          <input
            className="text-input"
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
          />
        </div>
        <div className="form-field">
          <label className="field-label">動作篩選</label>
          <select
            className="text-input"
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value as AuditActionFilter)}
          >
            <option value="all">全部</option>
            <option value="auth">登入類（登入／登出／登入失敗）</option>
            <option value="ops">操作類</option>
          </select>
        </div>
      </FilterPanel>
      <ListPanel
        title="稽核軌跡紀錄"
        count={filtered.length}
        actions={
          <>
            <button type="button" className="text-button" onClick={refresh}>
              重新整理
            </button>{" "}
            {toggleButton}
          </>
        }
      >
        {filtered.length === 0 ? (
          <EmptyState
            title={rows.length === 0 ? "尚無稽核紀錄" : "沒有符合的紀錄"}
            description={
              rows.length === 0
                ? "建立、編輯或停用指標後，系統會自動寫入操作紀錄。"
                : "請調整關鍵字或日期條件。"
            }
          />
        ) : (
          <table className="permission-table">
            <thead>
              <tr>
                <SortableTh label="時間" sortKey="time" sort={auditSort} onSort={toggleAuditSort} />
                <SortableTh label="人員" sortKey="actor" sort={auditSort} onSort={toggleAuditSort} />
                <SortableTh label="動作" sortKey="action" sort={auditSort} onSort={toggleAuditSort} />
                <SortableTh label="對象" sortKey="target" sort={auditSort} onSort={toggleAuditSort} />
                <SortableTh label="IP" sortKey="ip" sort={auditSort} onSort={toggleAuditSort} />
                <SortableTh label="說明" sortKey="detail" sort={auditSort} onSort={toggleAuditSort} />
              </tr>
            </thead>
            <tbody>
              {sortedAudit.map((r) => (
                <tr key={r.id}>
                  <td>{r.timeText}</td>
                  <td>{r.actorLabel}</td>
                  <td>
                    <b>{r.action}</b>
                  </td>
                  <td>{r.target || "—"}</td>
                  <td>{r.ip || "—"}</td>
                  <td>{r.detail || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {hasMore && (
          <div style={{ marginTop: 12, textAlign: "center" }}>
            <button
              type="button"
              className="button button-outline"
              onClick={loadMore}
              disabled={loadingMore}
            >
              {loadingMore ? "載入中…" : "載入更多（再 50 筆）"}
            </button>
          </div>
        )}
      </ListPanel>
    </>
  );
}

/**
 * NQMIS 三項 (c)：個人資料查詢紀錄（唯讀列表；查詢限系統管理員，見 firestore.rules）。
 * 來源集合 personalDataQueryLogs（與 auditLogs 分開，讀取不混入寫入軌跡）。
 * 欄位即原型治理頁七欄：時間、查詢人、對象、用途、來源 IP、授權編號、狀態。
 * 授權編號流程未定案，現行授權編號為空、狀態記「未授權查閱」。
 */
interface PersonalDataQueryRow {
  id: string;
  timeText: string;
  dateKey: string;
  ts: number;
  actorLabel: string;
  targetLabel: string;
  purpose: string;
  ip: string;
  authCode: string;
  status: string;
  source: string;
}

function PersonalDataQueryLogSection() {
  const [rows, setRows] = useState<PersonalDataQueryRow[] | null>(null);
  const [open, setOpen] = useState(false);
  const [keyword, setKeyword] = useState("");
  const [keywordDraft, setKeywordDraft] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const cursorRef = useRef<any>(null);

  const toRow = (d: { id: string; data: () => Record<string, unknown> }): PersonalDataQueryRow => {
    const data = d.data();
    const queriedAt = (data.queriedAt as { toDate?: () => Date } | undefined)?.toDate?.();
    const y = queriedAt ? queriedAt.getFullYear() : 0;
    const m = queriedAt ? pad2(queriedAt.getMonth() + 1) : "00";
    const day = queriedAt ? pad2(queriedAt.getDate()) : "00";
    const actor = typeof data.actor === "string" ? data.actor : "";
    const actorName = typeof data.actorName === "string" ? data.actorName : "";
    const target = typeof data.targetStaffId === "string" ? data.targetStaffId : "";
    const targetName = typeof data.targetName === "string" ? data.targetName : "";
    return {
      id: `pdq:${d.id}`,
      timeText: queriedAt ? fmtDateTime(queriedAt) : "—",
      dateKey: `${y}-${m}-${day}`,
      ts: queriedAt ? queriedAt.getTime() : 0,
      actorLabel: staffLabel(actor, actorName),
      targetLabel: staffLabel(target, targetName),
      purpose: typeof data.purpose === "string" ? data.purpose : "",
      ip: typeof data.ip === "string" ? data.ip : "",
      authCode: typeof data.authCode === "string" ? data.authCode : "",
      status: typeof data.status === "string" ? data.status : "",
      source: typeof data.source === "string" ? data.source : "",
    };
  };

  const loadPage = useCallback(async () => {
    const q = cursorRef.current
      ? rawQuery(
          rawCollection(getFirebaseDb(), "personalDataQueryLogs"),
          rawOrderBy("queriedAt", "desc"),
          rawStartAfter(cursorRef.current),
          rawLimit(AUDIT_PAGE_SIZE),
        )
      : rawQuery(
          rawCollection(getFirebaseDb(), "personalDataQueryLogs"),
          rawOrderBy("queriedAt", "desc"),
          rawLimit(AUDIT_PAGE_SIZE),
        );
    const snap = await rawGetDocs(q);
    cursorRef.current = snap.docs[snap.docs.length - 1] ?? null;
    setHasMore(snap.docs.length === AUDIT_PAGE_SIZE);
    return snap.docs.map(toRow).sort((a, b) => b.ts - a.ts);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!open || rows !== null) return;
    let cancelled = false;
    loadPage()
      .then((pageRows) => {
        if (!cancelled) setRows(pageRows);
      })
      .catch(() => {
        if (!cancelled) setRows([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open, rows, loadPage]);

  const loadMore = () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    loadPage()
      .then((pageRows) => {
        setRows((prev) => (prev ? [...prev, ...pageRows].sort((a, b) => b.ts - a.ts) : pageRows));
      })
      .catch(() => {
        /* 載入更多失敗不清空已顯示的紀錄 */
      })
      .finally(() => setLoadingMore(false));
  };

  const refresh = () => {
    cursorRef.current = null;
    setHasMore(false);
    setRows(null);
  };

  const filtered = useMemo(
    () => (rows ? filterPersonalDataQueryRows(rows, keyword, dateFilter) : []),
    [rows, keyword, dateFilter],
  );

  const {
    sortedRows: sortedLogs,
    sort: logSort,
    toggleSort: toggleLogSort,
  } = useTableSort<PersonalDataQueryRow, "time" | "actor" | "target" | "purpose" | "ip" | "authCode" | "status">(
    filtered,
    {
      time: (r) => r.dateKey,
      actor: (r) => r.actorLabel,
      target: (r) => r.targetLabel,
      purpose: (r) => r.purpose,
      ip: (r) => r.ip,
      authCode: (r) => r.authCode,
      status: (r) => r.status,
    },
  );

  const toggleButton = (
    <button
      className="text-button"
      onClick={() => setOpen((o) => !o)}
      aria-expanded={open}
    >
      {open ? "收合" : "展開"}{" "}
      <ChevronRight
        size={14}
        style={{
          transform: open ? "rotate(90deg)" : undefined,
          verticalAlign: "-2px",
        }}
      />
    </button>
  );

  if (!open || rows === null) {
    return (
      <section className="panel data-panel">
        <div className="panel-inset">
          <SectionTitle
            title="個人資料查詢紀錄"
            note="每頁 50 筆，可載入更多；只記個人資料查詢（結果下鑽到個人），僅系統管理員可查閱"
            action={toggleButton}
          />
        </div>
        <div className="panel-inset">
          <p className="settings-note">
            {!open
              ? "平時隱藏，需要時點右上「展開」查看，可關鍵字搜尋與日期篩選。授權編號流程未定案，現行授權編號為空、狀態記「未授權查閱」；讀取紀錄與寫入稽核軌跡（auditLogs）分開存放。"
              : "讀取中…"}
          </p>
        </div>
      </section>
    );
  }

  return (
    <>
      <FilterPanel
        actions={
          (keyword.trim() || dateFilter) && (
            <button
              type="button"
              className="button button-outline"
              onClick={() => {
                setKeyword("");
                setKeywordDraft("");
                setDateFilter("");
              }}
            >
              清除篩選
            </button>
          )
        }
      >
        <FilterSearchField
          label="關鍵字搜尋"
          placeholder="查詢人／對象／用途／授權編號／狀態"
          value={keywordDraft}
          onChange={setKeywordDraft}
          onSearch={() => setKeyword(keywordDraft)}
        />
        <div className="form-field">
          <label className="field-label">日期篩選</label>
          <input
            className="text-input"
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
          />
        </div>
      </FilterPanel>
      <ListPanel
        title="個人資料查詢紀錄"
        count={filtered.length}
        actions={
          <>
            <button type="button" className="text-button" onClick={refresh}>
              重新整理
            </button>{" "}
            {toggleButton}
          </>
        }
      >
        {filtered.length === 0 ? (
          <EmptyState
            title={rows.length === 0 ? "尚無查詢紀錄" : "沒有符合的紀錄"}
            description={
              rows.length === 0
                ? "結果下鑽到個人時，系統會自動寫入一筆查詢紀錄。"
                : "請調整關鍵字或日期條件。"
            }
          />
        ) : (
          <table className="permission-table">
            <thead>
              <tr>
                <SortableTh label="時間" sortKey="time" sort={logSort} onSort={toggleLogSort} />
                <SortableTh label="查詢人" sortKey="actor" sort={logSort} onSort={toggleLogSort} />
                <SortableTh label="對象" sortKey="target" sort={logSort} onSort={toggleLogSort} />
                <SortableTh label="用途" sortKey="purpose" sort={logSort} onSort={toggleLogSort} />
                <SortableTh label="來源 IP" sortKey="ip" sort={logSort} onSort={toggleLogSort} />
                <SortableTh label="授權編號" sortKey="authCode" sort={logSort} onSort={toggleLogSort} />
                <SortableTh label="狀態" sortKey="status" sort={logSort} onSort={toggleLogSort} />
              </tr>
            </thead>
            <tbody>
              {sortedLogs.map((r) => (
                <tr key={r.id}>
                  <td>{r.timeText}</td>
                  <td>{r.actorLabel}</td>
                  <td>{r.targetLabel}</td>
                  <td>{r.purpose || "—"}{r.source ? <small className="capa-cell-sub">{r.source}</small> : null}</td>
                  <td>{r.ip || "—"}</td>
                  <td>{r.authCode || "—"}</td>
                  <td>{r.status || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {hasMore && (
          <div style={{ marginTop: 12, textAlign: "center" }}>
            <button
              type="button"
              className="button button-outline"
              onClick={loadMore}
              disabled={loadingMore}
            >
              {loadingMore ? "載入中…" : "載入更多（再 50 筆）"}
            </button>
          </div>
        )}
      </ListPanel>
    </>
  );
}

/**
 * 流量控管設定區（v1.41.0，僅系統管理員可見、可改）：
 * 提醒門檻 %、關站門檻 %、監測開關、LINE 提醒開關，存於
 * configs/quotaSettings；目前維護狀態讀自 configs/system_status，
 * 管理員可手動開站／關站（監測 workflow 用 Admin SDK 寫入同一文件）。
 */
function QuotaControlSection({
  onAction,
}: {
  onAction: (message: string) => void;
}) {
  const { user } = useAuth();
  const [settings, setSettings] = useState<QuotaSettings | null | undefined>(undefined);
  const [status, setStatus] = useState<SystemStatus | null | undefined>(undefined);
  const [warnInput, setWarnInput] = useState(String(DEFAULT_QUOTA_SETTINGS.warnPercent));
  const [stopInput, setStopInput] = useState(String(DEFAULT_QUOTA_SETTINGS.shutdownPercent));
  const [monitoringOn, setMonitoringOn] = useState(true);
  const [lineOn, setLineOn] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toggling, setToggling] = useState(false);

  async function loadAll() {
    try {
      const snap = await getDoc(doc(getFirebaseDb(), "configs", "quotaSettings"));
      const s = snap.exists()
        ? normalizeQuotaSettings(snap.data() as Record<string, unknown>)
        : { ...DEFAULT_QUOTA_SETTINGS };
      setSettings(s);
      setWarnInput(String(s.warnPercent));
      setStopInput(String(s.shutdownPercent));
      setMonitoringOn(s.monitoringEnabled);
      setLineOn(s.lineEnabled);
    } catch {
      setSettings(null);
    }
    try {
      const snap = await getDoc(doc(getFirebaseDb(), "configs", "system_status"));
      if (!snap.exists()) {
        setStatus(null);
        return;
      }
      const v = snap.data() as Record<string, unknown>;
      setStatus({
        maintenance: v.maintenance === true,
        reason: typeof v.reason === "string" ? v.reason : "",
        updatedAt: "",
        alert80SentFor: typeof v.alert80SentFor === "string" ? v.alert80SentFor : "",
        shutdownSentFor: typeof v.shutdownSentFor === "string" ? v.shutdownSentFor : "",
        usageDate: typeof v.usageDate === "string" ? v.usageDate : "",
        usageReads: typeof v.usageReads === "number" ? v.usageReads : undefined,
        usageWrites: typeof v.usageWrites === "number" ? v.usageWrites : undefined,
        usageDeletes: typeof v.usageDeletes === "number" ? v.usageDeletes : undefined,
        usageUpdatedAt:
          v.usageUpdatedAt && typeof (v.usageUpdatedAt as { toDate?: unknown }).toDate === "function"
            ? (v.usageUpdatedAt as { toDate: () => Date }).toDate().toISOString()
            : "",
      });
    } catch {
      setStatus(null);
    }
  }

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!cancelled) await loadAll();
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const warnNum = Number(warnInput);
  const stopNum = Number(stopInput);
  const validation =
    settings === undefined
      ? ""
      : !Number.isFinite(warnNum) || warnNum < 50 || warnNum > 95
        ? "提醒門檻須為 50–95 的整數"
        : !Number.isFinite(stopNum) || stopNum < 51 || stopNum > 99
          ? "關站門檻須為 51–99 的整數"
          : warnNum >= stopNum
            ? "提醒門檻必須小於關站門檻"
            : "";

  async function handleSave() {
    if (!user || saving || validation !== "") return;
    setSaving(true);
    try {
      const next: QuotaSettings = {
        warnPercent: Math.floor(warnNum),
        shutdownPercent: Math.floor(stopNum),
        monitoringEnabled: monitoringOn,
        lineEnabled: lineOn,
        updatedAt: serverTimestamp(),
        updatedBy: user.staffId,
      };
      await setDoc(doc(getFirebaseDb(), "configs", "quotaSettings"), next, { merge: true });
      setSettings(next);
      onAction("流量控管設定已儲存（下次監測執行起生效）");
    } catch {
      onAction("儲存失敗：權限不足或網路異常");
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleMaintenance(next: boolean) {
    if (!user || toggling) return;
    setToggling(true);
    try {
      await setDoc(
        doc(getFirebaseDb(), "configs", "system_status"),
        {
          maintenance: next,
          reason: next ? "管理員手動關站" : "",
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
      // 手動切換後立即失效本機狀態快取，下次檢查重新讀取
      clearMaintenanceCache();
      await loadAll();
      onAction(next ? "已手動關站（非管理員將無法存取）" : "已手動開站");
    } catch {
      onAction("切換失敗：權限不足或網路異常");
    } finally {
      setToggling(false);
    }
  }

  return (
    <>
    <DbStatusSection />
    <section className="panel" id="quota-control">
      <SectionTitle
        title="流量控管"
        note="免費額度 80% 提醒、95% 關站（太平洋時間每日重置）"
      />
      {settings === undefined || status === undefined ? (
        <p className="settings-note">讀取中…</p>
      ) : (
        <>
          <p className="settings-note">
            目前狀態：
            {status?.maintenance ? (
              <b>維護中（已關站{status.reason ? `：${status.reason}` : ""}）</b>
            ) : (
              "正常運作"
            )}
            {status?.shutdownSentFor
              ? ` · 本日已關站通知 ${status.shutdownSentFor}`
              : ""}
            {status?.alert80SentFor
              ? ` · 本日已提醒 ${status.alert80SentFor}`
              : ""}
          </p>
          <QuotaUsageBars status={status} warn={Number(warnInput)} stop={Number(stopInput)} />
          <ReadMeterPanel />
          <div className="form-grid">
            <div className="form-field">
              <label className="field-label">提醒門檻（%）</label>
              <input
                className="text-input"
                type="number"
                min={50}
                max={95}
                value={warnInput}
                onChange={(e) => setWarnInput(e.target.value)}
                aria-label="提醒門檻百分比"
              />
            </div>
            <div className="form-field">
              <label className="field-label">關站門檻（%）</label>
              <input
                className="text-input"
                type="number"
                min={51}
                max={99}
                value={stopInput}
                onChange={(e) => setStopInput(e.target.value)}
                aria-label="關站門檻百分比"
              />
            </div>
            <div className="form-field">
              <label className="field-label">監測開關</label>
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={monitoringOn}
                  onChange={(e) => setMonitoringOn(e.target.checked)}
                />
                <span>啟用定時監測</span>
              </label>
            </div>
            <div className="form-field">
              <label className="field-label">LINE 提醒</label>
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={lineOn}
                  onChange={(e) => setLineOn(e.target.checked)}
                />
                <span>達門檻時發 LINE 提醒</span>
              </label>
            </div>
          </div>
          {validation !== "" && <p className="settings-note">{validation}</p>}
          <p className="settings-note">
            門檻以免費額度（讀 50,000／寫 20,000／刪 20,000 次／天）計算，讀、寫、刪任一先到即觸發；
            監測每 30 分鐘檢查一次，停用監測後不會自動提醒、關站或恢復。
          </p>
          <div className="form-actions">
            <button
              className="button button-primary"
              disabled={saving || validation !== ""}
              onClick={handleSave}
            >
              {saving ? "儲存中…" : "儲存設定"}
            </button>
            <button
              className="button button-outline"
              disabled={toggling}
              onClick={() => void handleToggleMaintenance(!(status?.maintenance ?? false))}
            >
              {toggling ? "切換中…" : status?.maintenance ? "手動開站" : "手動關站"}
            </button>
          </div>
        </>
      )}
    </section>
    </>
  );
}

/** 本分頁讀取量實測：重置後操作頁面，即可比對各集合實際讀了多少份文件 */
function ReadMeterPanel() {
  const [, force] = useState(0);
  useEffect(() => subscribeReadMeter(() => force((n) => n + 1)), []);
  const meter = getReadMeter();
  return (
    <div style={{ marginBottom: 12 }}>
      <p className="settings-note">
        本分頁讀取實測（自 {new Date(meter.since).toLocaleTimeString("zh-TW", { hour12: false })} 起，共 <b>{meter.total.toLocaleString()}</b> 次伺服器讀取）。
        比對封存前後：按「重置」→ 開結果分析／審查頁 → 記下數字；封存後重複一次。
      </p>
      {meter.rows.length > 0 && (
        <div className="table-scroll">
        <table className="data-table">
          <thead>
            <tr><th>集合</th><th>伺服器讀取（計費）</th><th>快取命中（免費）</th><th>查詢次數</th></tr>
          </thead>
          <tbody>
            {meter.rows.map((r) => (
              <tr key={r.name}>
                <td>{r.name}</td>
                <td>{r.billed.toLocaleString()}</td>
                <td>{r.cached.toLocaleString()}</td>
                <td>{r.calls}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}
      <button className="button button-outline" type="button" onClick={resetReadMeter}>重置計數</button>
    </div>
  );
}

/** 當日 Firestore 讀／寫／刪用量條（資料由監測 workflow 寫入 configs/system_status） */
function QuotaUsageBars({
  status,
  warn,
  stop,
}: {
  status: SystemStatus | null;
  warn: number;
  stop: number;
}) {
  const hasData =
    status?.usageReads !== undefined &&
    status?.usageWrites !== undefined &&
    status?.usageDeletes !== undefined;
  if (!status || !hasData) {
    return (
      <p className="settings-note">
        尚無當日用量資料：需由流量監測 workflow 定時執行並寫入後才會顯示。
      </p>
    );
  }
  const rows = [
    { label: "讀取", used: status.usageReads ?? 0, quota: QUOTAS.reads },
    { label: "寫入", used: status.usageWrites ?? 0, quota: QUOTAS.writes },
    { label: "刪除", used: status.usageDeletes ?? 0, quota: QUOTAS.deletes },
  ];
  const updated = status.usageUpdatedAt
    ? fmtIsoDateTime(status.usageUpdatedAt)
    : "—";
  return (
    <div style={{ marginBottom: 12 }}>
      <p className="settings-note">
        今日用量（太平洋日 {status.usageDate || "—"}，更新於 {updated}；指標最多延遲約 4 分鐘）
      </p>
      {rows.map((r) => {
        const pct = (r.used / r.quota) * 100;
        const color =
          pct >= stop ? "#dc2626" : pct >= warn ? "#d97706" : "#16a34a";
        return (
          <div key={r.label} style={{ marginBottom: 8 }}>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <b>{r.label}</b>
              <span>
                {r.used.toLocaleString()} / {r.quota.toLocaleString()}（{pct.toFixed(1)}%）
              </span>
            </div>
            <div
              role="progressbar"
              aria-label={`${r.label}用量`}
              aria-valuenow={Math.round(Math.min(pct, 100))}
              aria-valuemin={0}
              aria-valuemax={100}
              style={{ height: 8, background: "#e5e7eb", borderRadius: 4, overflow: "hidden" }}
            >
              <div
                style={{
                  width: `${Math.min(pct, 100)}%`,
                  height: "100%",
                  background: color,
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

type AdminTab = "parameters" | "feature-groups" | "cleanup" | "quota" | "themes" | "audit" | "personal-query-log" | "capa" | "audit-policy" | "announcements" | "mail-log";

export function AdminPage({
  onAction,
  onFeatureGroupsChange,
}: {
  onAction: (message: string) => void;
  onFeatureGroupsChange?: (settings: FeatureGroupSettings) => void;
}) {
  const { can, isAdmin } = usePermissions();
  const canManageRoles = can("manageRoles");
  // 主題在模板管理區變更後遞增，觸發 SystemInitSection 重讀參數（顯示目前主題）
  const [themeTick, setThemeTick] = useState(0);
  const [activeTab, setActiveTab] = useState<AdminTab>("parameters");
  const tabs: { id: AdminTab; label: string; icon: LucideIcon }[] = [
    { id: "parameters", label: "系統參數", icon: SlidersHorizontal },
    ...(isAdmin ? [{ id: "feature-groups" as const, label: "功能大項", icon: SlidersHorizontal }] : []),
    ...(isAdmin ? [{ id: "announcements" as const, label: "公告管理", icon: Megaphone }] : []),
    ...(canManageRoles ? [{ id: "quota" as const, label: "流量控管", icon: Gauge }, { id: "themes" as const, label: "主題模板", icon: Eye }] : []),
    { id: "audit", label: "稽核軌跡", icon: ShieldCheck },
    ...(isAdmin ? [{ id: "personal-query-log" as const, label: "個人資料查詢紀錄", icon: ShieldCheck }] : []),
    ...(isAdmin ? [{ id: "capa" as const, label: "CAPA 管理", icon: ClipboardCheck }, { id: "cleanup" as const, label: "資料清理", icon: Trash2 }, { id: "mail-log" as const, label: "寄信記錄", icon: Mail }] : []),
    { id: "audit-policy", label: "稽核政策", icon: Check },
  ];
  useEffect(() => {
    if (!tabs.some((tab) => tab.id === activeTab)) setActiveTab("parameters");
  }, [activeTab, canManageRoles, isAdmin]);
  return (
    <>
      <PageHeading
        page="admin"
        action={
          <button
            className="button button-outline"
            onClick={() => setActiveTab("parameters")}
          >
            <SlidersHorizontal size={15} />
            系統參數
          </button>
        }
      />
      <div className="admin-alert">
        <ShieldCheck size={17} />
        <span>
          <b>權限矩陣</b> ·
          角色可由系統管理員動態建立，不需修改程式；正式授權以系統管理員設定為準。
        </span>
      </div>
      <div className="admin-tabs" role="tablist" aria-label="系統管理項目">
        {tabs.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={activeTab === id}
            aria-controls={`admin-panel-${id}`}
            className={activeTab === id ? "active" : ""}
            onClick={() => setActiveTab(id)}
          >
            <Icon size={15} /> {label}
          </button>
        ))}
      </div>
      <div className="admin-tab-content" id={`admin-panel-${activeTab}`} role="tabpanel">
        {activeTab === "parameters" && <SystemInitSection onAction={onAction} canManageRoles={canManageRoles} themeTick={themeTick} />}
        {activeTab === "feature-groups" && (isAdmin ? <FeatureGroupsSection onAction={onAction} onChanged={onFeatureGroupsChange} /> : <p className="settings-note">此設定僅供系統管理員使用。</p>)}
        {activeTab === "announcements" && (isAdmin ? <AnnouncementAdminSection onAction={onAction} /> : <p className="settings-note">此設定僅供系統管理員使用。</p>)}
        {activeTab === "quota" && canManageRoles && <QuotaControlSection onAction={onAction} />}
        {activeTab === "themes" && canManageRoles && <TemplateManagementSection onAction={onAction} onThemeChanged={() => setThemeTick((t) => t + 1)} />}
        {activeTab === "audit" && <AuditLogSection canManageRoles={canManageRoles} />}
        {activeTab === "personal-query-log" && isAdmin && <PersonalDataQueryLogSection />}
        {activeTab === "cleanup" && isAdmin && <AdminCleanupSection onAction={onAction} />}
        {activeTab === "mail-log" && isAdmin && <MailLogSection onAction={onAction} />}
        {activeTab === "capa" && isAdmin && <CapaPage onAction={onAction} managementOnly />}
        {activeTab === "audit-policy" && (
          <div className="admin-settings-grid">
            <section className="panel settings-panel">
              <SectionTitle title="稽核軌跡" note="不可關閉的必要紀錄" />
              <div className="audit-logs">
                {["登入、登出與失敗", "角色與權限變更", "資料修改前後內容", "結果、照片與匯出查閱"].map((line) => (
                  <div key={line}>
                    <span className="log-check"><Check size={13} /></span>
                    <span>{line}</span>
                    <span className="log-required">必開</span>
                  </div>
                ))}
              </div>
              <p className="settings-note">審查資料與稽核紀錄保存 3 年（可於系統參數調整）。</p>
            </section>
          </div>
        )}
      </div>
    </>
  );
}
