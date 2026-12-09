import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type SelectHTMLAttributes,
} from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronDown,
  Inbox,
  LoaderCircle,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import type { PageId } from "../types";
import { maskName } from "../lib/mask";

export const PAGE_COPY: Record<PageId, { title: string; description: string }> =
  {
    dashboard: {
      title: "品質總覽",
      description: "本月指標進度與需要關注的單位",
    },
    overview: {
      title: "指標管理",
      description: "一列一支指標：管理、排程、審查、結果分析與 CAPA 的整合入口",
    },
    documents: {
      title: "文件管理",
      description: "管理照護標準、護理技術、作業指導書、護理指標與衛教教材的制定、修訂、審閱與廢止",
    },
    "my-review": {
      title: "審核作業",
      description: "待派工、待審核、待回覆、進度查詢：只顯示與你相關的審查表案，核准生效後才套用到文件",
    },
    // v1.89.46：送審設定獨立頁（側邊欄「審核作業」區第五子項）。
    // v1.89.52：更名為「審核設定」（僅側邊欄標籤與頁首標題，功能／路由不動）。
    "review-settings": {
      title: "審核設定",
      description: "設定六類送審案由哪個工作小組負責；改設定只影響新案，已送審案件照原流程與原欄位走完",
    },
    // v1.89.57：審核表設定獨立頁（側邊欄「審核作業」區第六子項，由審核設定頁
    // 第 6 區移出；五欄矩陣表格）。
    "review-form-settings": {
      title: "審核表設定",
      description: "審核表矩陣：每列一筆設定，關卡名稱、流程類別、適用文件類別或指標、確認內容、是否不適用；改設定只影響新案，已送審案件照建案時文字走完",
    },
    // v1.89.63：獨立審核流程設定頁（側邊欄「審核作業」區第七子項；
    // 共通流程模板，各類再帶入後個別設定）。
    "review-flow-settings": {
      title: "審核流程設定",
      description: "共通審核流程模板：設定關卡順序、關卡名稱、負責人員（品管組內的角色）；各類在審核設定／負責小組內帶入模板後個別設定；模板改了不影響已帶入的流程，已送審案件照建案時流程走完",
    },
    // v1.89.50：文件管理設定／指標管理設定獨立頁（各自由管理頁右上「設定」進入）。
    "document-settings": {
      title: "文件管理設定",
      description: "文件類別、子類、每類別修審提醒設定與每類別送審設定；改設定只影響新增／編輯／匯入時的可選值與新案",
    },
    "indicator-settings": {
      title: "指標管理設定",
      description: "指標子類、每分開單位修審提醒設定與送審設定（共用設定或分開設定）；品管組別共用組織與人員管理的品管組",
    },
    // v1.89.61，Q2 B：文件與指標對應設定獨立頁（側邊欄「系統管理」區，僅管理員）。
    "doc-indicator-link-settings": {
      title: "文件與指標對應設定",
      description: "選一份文件、選對應指標（最多 2 支），儲存寫回文件主檔；也可由指標反查對應到它的文件；改對應不影響審核表內容",
    },
    indicators: {
      title: "指標管理",
      description: "管理指標版本、閾值與審核狀態",
    },
    schedule: {
      // v1.89.52：更名為「審查排程」（僅側邊欄標籤與頁首標題）。
      title: "審查排程",
      description: "設定指標審查排程（年度／學年度／臨時）、分工表並產生審查任務",
    },
    audit: {
      // v1.89.52：更名為「審查作業」（僅側邊欄標籤與頁首標題）。
      title: "審查作業",
      description: "依權限列出進行中的審查排程，追蹤審核進度並執行品管審查",
    },
    results: {
      title: "結果分析",
      description: "追蹤各項品質指標的趨勢與達標狀況",
    },
    groups: {
      title: "品管組設定",
      description: "維護品管組幹部、工作小組與所屬單位",
    },
    // v1.89.43：品管組與人員拆為五個獨立頁（Q1–Q8，2026-12-07）；
    // v1.89.49（2026-12-08）：五頁合併回單一入口 groups，頁內五頁籤
    // （品管組／單位／人員／角色／職稱）；各頁籤標題與說明改由殼
    // GroupsPage 的 ORG_TAB_COPY 帶入 PageHeading（titleOverride／
    // descriptionOverride／breadcrumbLeaf），PAGE_COPY 不再列四頁。
    // v1.89.44（13 B，示意圖定案）：頁首改為「ＸＸ設定」，並加麵包屑
    // （管理設定／組織與人員設定／當前頁，見 PageHeading）。
    // v1.86.0：成員／單位管理獨立頁（由角色頁／職稱頁／單位頁的成員管理按鈕跳轉進入；返回回上一層）
    "role-members": {
      title: "角色成員管理",
      description: "管理此角色的成員（加入／移出）",
    },
    "title-members": {
      title: "職稱成員管理",
      description: "管理此職稱的成員（加入即轉任此職稱）",
    },
    // v1.86.1：單位成員管理獨立頁（由單位頁的成員管理按鈕跳轉進入；返回回單位頁）
    "unit-members": {
      title: "單位成員管理",
      description: "管理此單位的成員（加入／移出）",
    },
    // v1.87.0：督導負責單位管理獨立頁（由職稱成員管理頁的督導成員「單位管理」跳轉進入）
    "title-units": {
      title: "督導負責單位管理",
      description: "管理此督導的負責單位（加入／移出）",
    },
    // v1.89.43：單位編輯獨立頁（由單位頁「編輯」跳轉進入；基本資料＋幹部／
    // 工作小組／人員三方塊直向排列，版式比照品管組頁）
    "unit-edit": {
      title: "編輯單位",
      description: "編輯單位基本資料、幹部、工作小組與人員",
    },
    handoff: {
      title: "任務交接",
      description: "將原審查員尚未完成的品管審查任務交接給新審查員",
    },
    capa: {
      title: "CAPA 改善追蹤",
      description: "追蹤改善措施、成效驗證與結案",
    },
    admin: { title: "系統管理", description: "角色權限與系統參數展示設定" },
    permissions: {
      title: "權限管理",
      description: "依品管組角色與單位職稱設定頁面及功能權限",
    },
    reviewers: {
      title: "審查員管理",
      description: "檢視審查員名單、依組別篩選並授予審查員角色",
    },
  };

export function BrandMark({ small = false }: { small?: boolean }) {
  return (
    <span className={`brand-mark${small ? " small" : ""}`} aria-hidden="true">
      <Check size={small ? 16 : 19} strokeWidth={2.8} />
    </span>
  );
}

/**
 * v1.57.0 A4：共用彈窗（沿用 reviewer-modal backdrop＋panel 樣式；點空白關閉，
 * 右上有關閉鈕）。關閉不儲存，表單的取消／儲存流程維持原樣。
 */
export function Modal({
  title,
  note,
  onClose,
  wide = false,
  medium = false,
  width80 = false,
  layer = 1,
  children,
}: {
  title: string;
  note?: string;
  onClose: () => void;
  wide?: boolean;
  /** v1.60.0：中寬（約 960px），加審對話框用 */
  medium?: boolean;
  /** v1.89.69：80% 寬，提案視窗（發起制定／修訂／廢止）用 */
  width80?: boolean;
  /** v1.60.0：巢狀彈窗層級（2＝第二層，backdrop 用 layer-2 樣式） */
  layer?: 1 | 2 | 3;
  children: ReactNode;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const previousFocus = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    const getFocusable = () => Array.from(
      dialog.querySelectorAll<HTMLElement>(
        'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])',
      ),
    ).filter((element) => element.getClientRects().length > 0);

    const frame = window.requestAnimationFrame(() => {
      (getFocusable()[0] ?? dialog).focus({ preventScroll: true });
    });
    const handleKeyDown = (event: KeyboardEvent) => {
      const backdrops = document.querySelectorAll<HTMLElement>(
        ".reviewer-modal-backdrop",
      );
      const ownBackdrop = dialog.closest<HTMLElement>(
        ".reviewer-modal-backdrop",
      );
      if (!ownBackdrop || backdrops.item(backdrops.length - 1) !== ownBackdrop) {
        return;
      }

      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;

      const focusable = getFocusable();
      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !dialog.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !dialog.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", handleKeyDown);
      if (previousFocus?.isConnected) {
        previousFocus.focus({ preventScroll: true });
      }
    };
  }, []);

  return (
    <div
      className={`reviewer-modal-backdrop${layer > 1 ? ` reviewer-modal-layer-${layer}` : ""}`}
      onClick={onClose}
    >
      <div
        className={`reviewer-modal panel${wide ? " wide" : ""}${medium ? " medium" : ""}${width80 ? " width-80" : ""}`}
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="reviewer-modal-head">
          <div>
            <h2>{title}</h2>
            {note && <p>{note}</p>}
          </div>
          <button
            type="button"
            className="button button-ghost"
            onClick={onClose}
            aria-label="關閉"
          >
            <X size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  description,
}: {
  title: string;
  description?: string;
}) {
  return (
    <section className="panel">
      <div className="empty-state-block">
        <span className="empty-state-icon">
          <Inbox size={28} strokeWidth={1.6} />
        </span>
        <b>{title}</b>
        {description && <p>{description}</p>}
      </div>
    </section>
  );
}

export function LoadingState({ label = "資料載入中…" }: { label?: string }) {
  return (
    <section className="async-state panel" role="status" aria-live="polite">
      <LoaderCircle className="async-state-spinner" size={22} aria-hidden="true" />
      <span>{label}</span>
    </section>
  );
}

export function ErrorState({
  title = "資料載入失敗",
  description,
  onRetry,
}: {
  title?: string;
  description?: string;
  onRetry?: () => void;
}) {
  return (
    <section className="async-state async-state-error panel" role="alert">
      <AlertCircle size={22} aria-hidden="true" />
      <div className="async-state-copy">
        <b>{title}</b>
        {description && <p>{description}</p>}
      </div>
      {onRetry && (
        <button type="button" className="button button-outline" onClick={onRetry}>
          <RefreshCw size={15} aria-hidden="true" /> 重試
        </button>
      )}
    </section>
  );
}

export function PageHeading({
  page,
  action,
  hideDescription = false,
  /** v1.89.43：成員子頁標題覆寫（「層級」-「角色／職稱」-成員管理，動態帶入層級與名稱）。 */
  titleOverride,
  descriptionOverride,
  /** v1.89.49：麵包屑第三段覆寫（組織殼標題固定「組織與人員設定」時，
   * 第三段須隨頁籤變動：品管組／單位／人員／角色／職稱）。 */
  breadcrumbLeaf,
}: {
  page: PageId;
  action?: ReactNode;
  /** v1.89.30：文件管理依示意圖移除標題下方說明（其餘頁不動）。 */
  hideDescription?: boolean;
  titleOverride?: string;
  descriptionOverride?: string;
  breadcrumbLeaf?: string;
}) {
  const copy = PAGE_COPY[page];
  // v1.89.44（13 B，示意圖定案）：組織與人員管理五頁加麵包屑
  // 「管理設定／組織與人員設定／當前頁」（當前頁為頁首去「設定」，如品管組）；
  // 其餘頁（成員子頁、單位編輯頁等）不加。側邊欄段落標題仍為「組織與人員管理」不動。
  // v1.89.49：五頁合併為單一入口 groups 頁內五頁籤，麵包屑第三段改由
  // breadcrumbLeaf prop 傳入（標題已固定為「組織與人員設定」，不再取 copy.title）。
  const breadcrumb =
    page === "groups"
      ? ["管理設定", "組織與人員設定", breadcrumbLeaf ?? (titleOverride ?? copy.title).replace(/設定$/, "")]
      : null;
  return (
    <div className="page-heading">
      <div>
        {breadcrumb && (
          <nav className="breadcrumb" aria-label="麵包屑">
            {breadcrumb.map((crumb, i) => (
              <span key={crumb}>
                {i > 0 && " / "}
                {crumb}
              </span>
            ))}
          </nav>
        )}
        <h1>{titleOverride ?? copy.title}</h1>
        {!hideDescription && (descriptionOverride ?? copy.description) && <p>{descriptionOverride ?? copy.description}</p>}
      </div>
      {action && <div className="heading-action">{action}</div>}
    </div>
  );
}

export function SectionTitle({
  title,
  note,
  action,
}: {
  title: string;
  note?: string;
  action?: ReactNode;
}) {
  return (
    <div className="section-title">
      <div>
        <h2>{title}</h2>
        {note && <span>{note}</span>}
      </div>
      {action}
    </div>
  );
}

export function SummaryCell({
  label,
  value,
  note,
  onClick,
}: {
  label: string;
  value: string;
  note: string;
  /** v1.50.0：提供時可點選下探到個人審查結果 */
  onClick?: () => void;
}) {
  return (
    <div
      className={`summary-cell${onClick ? " clickable" : ""}`}
      onClick={onClick}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      title={onClick ? "點選下探到個人審查結果" : undefined}
    >
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{note}</small>
    </div>
  );
}

/* ===== 統一頁面模板：篩選區塊 + 列表區塊（可排序） =====
 * 全站列表頁一律「篩選區塊 → 列表區塊」兩段式；樣式在 shared-components.css
 * 的 .filter-panel / .list-panel，隨主題 token 變化。 */

/** 篩選區塊：放篩選欄位與搜尋，actions 放「清除」等按鈕。
 * 2026-12-05：標題列移除（全站篩選器不再顯示該標題字樣），
 * actions 有傳時以不佔標題高度的 slim 列靠右呈現，無 actions 時不渲染。 */
export function FilterPanel({
  children,
  actions,
  className,
}: {
  children: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`panel filter-panel${className ? ` ${className}` : ""}`}
      aria-label="篩選"
    >
      {actions && <div className="filter-panel-actions-row">{actions}</div>}
      <div className="filter-panel-body">{children}</div>
    </section>
  );
}

/** 列表每列的「操作」下拉選單（2026-12-05：指標管理五項操作、文件管理
 * 編輯／修訂／廢止皆收進下拉，不再平鋪）。選單以 fixed 定位跟著按鈕走，
 * 不受表格捲動容器裁切；點選項目／點外部／按 Esc／捲動／改尺寸即關閉。
 * v1.89.62：選單＋遮罩經 createPortal 掛到 document.body，脫離操作欄
 * sticky td（z-index 2）的 stacking context，不再被下列表格列或表頭蓋住；
 * 遮罩真正蓋住全視窗，點別列按鈕先關舊選單；另以全域事件單例化（開一個
 * 關其他）當雙保險。 */
export interface RowActionMenuItem {
  label: string;
  disabled?: boolean;
  title?: string;
  /** 危險操作（例 廢止）：紅字顯示。 */
  danger?: boolean;
  /** 分組標題（v1.89.27：指標清單「更多功能」分組用；同組連續項目只在第一項前顯示一次標題）。 */
  group?: string;
  onSelect: () => void;
}

/** RowActionMenu 單例事件（v1.89.62）：任一選單開啟時廣播，其他已開的
 * 選單收到即關閉。遮罩已由 portal 蓋住全視窗、點別列按鈕先關舊選單，
 * 此事件為雙保險（防遮罩未攔截到的開啟路徑同時開兩個）。 */
export const ROW_ACTION_MENU_OPEN_EVENT = "row-action-menu:open";

/** 選單實際高度（v1.89.62）：每項 36px＋每組分組標題 28px＋上下 padding 8px。
 * 分組標題只在同組第一項前顯示一次，連續同組不重複計（總覽選單 10 項＋1 組
 * ＝396px，舊算法 368px 會晚約 28px 才翻轉）。 */
export function rowActionMenuHeight(items: RowActionMenuItem[]): number {
  let groupTitles = 0;
  for (let index = 0; index < items.length; index++) {
    if (
      items[index].group &&
      (index === 0 || items[index - 1].group !== items[index].group)
    ) {
      groupTitles++;
    }
  }
  return items.length * 36 + groupTitles * 28 + 8;
}

export function RowActionMenu({
  label = "操作",
  items,
}: {
  label?: string;
  items: RowActionMenuItem[];
}) {
  const [anchor, setAnchor] = useState<{ top: number; left: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!anchor) return;
    const close = () => setAnchor(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    const onOtherOpen = (e: Event) => {
      if ((e as CustomEvent<{ id: string }>).detail?.id !== menuId) close();
    };
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    window.addEventListener("keydown", onKey);
    window.addEventListener(ROW_ACTION_MENU_OPEN_EVENT, onOtherOpen);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(ROW_ACTION_MENU_OPEN_EVENT, onOtherOpen);
    };
  }, [anchor, menuId]);

  const toggle = () => {
    if (anchor) {
      setAnchor(null);
      return;
    }
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    const menuWidth = 160;
    const menuHeight = rowActionMenuHeight(items);
    let top = rect.bottom + 4;
    if (top + menuHeight > window.innerHeight - 8) {
      top = Math.max(8, rect.top - menuHeight - 4);
    }
    window.dispatchEvent(
      new CustomEvent(ROW_ACTION_MENU_OPEN_EVENT, { detail: { id: menuId } }),
    );
    setAnchor({
      top,
      left: Math.max(8, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8)),
    });
  };

  return (
    <span className="row-action-menu-wrap">
      <button
        ref={buttonRef}
        type="button"
        className="button button-outline button-sm"
        aria-haspopup="true"
        aria-expanded={anchor !== null}
        onClick={toggle}
      >
        {label}
        <ChevronDown size={14} />
      </button>
      {anchor &&
        createPortal(
          <>
            <button
              type="button"
              className="row-action-menu-backdrop"
              aria-label="關閉操作選單"
              onClick={() => setAnchor(null)}
            />
            <div
              className="row-action-menu"
              role="menu"
              style={{ top: anchor.top, left: anchor.left }}
            >
              {items.map((item, index) => {
                const showGroup =
                  item.group && (index === 0 || items[index - 1].group !== item.group);
                return (
                  <span key={item.label} className="row-action-menu-group-wrap">
                    {showGroup && (
                      <span className="row-action-menu-group" role="presentation">
                        {item.group}
                      </span>
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      className={`row-action-menu-item${item.danger ? " danger" : ""}`}
                      disabled={item.disabled}
                      title={item.title ?? (item.disabled ? "" : undefined)}
                      onClick={() => {
                        setAnchor(null);
                        item.onSelect();
                      }}
                    >
                      {item.label}
                    </button>
                  </span>
                );
              })}
            </div>
          </>,
          document.body,
        )}
    </span>
  );
}
export function FilterSearchField({
  label,
  placeholder,
  value,
  onChange,
  onSearch,
  disabled,
  afterSearch,
}: {
  label: string;
  placeholder?: string;
  value: string;
  onChange: (v: string) => void;
  onSearch: () => void;
  disabled?: boolean;
  /** v1.89.30：搜尋按鈕右側的附加按鈕（文件管理放「清除篩選」）。 */
  afterSearch?: ReactNode;
}) {
  return (
    <div className="form-field filter-search-field">
      <label className="field-label">{label}</label>
      <div className="filter-search-group">
        <input
          className="text-input filter-search-input"
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") onSearch();
          }}
        />
        <button
          type="button"
          className="button button-primary"
          onClick={onSearch}
          disabled={disabled}
        >
          <Search size={16} />
          搜尋
        </button>
        {afterSearch}
      </div>
    </div>
  );
}

/** 共用下拉欄位：標籤＋select-wrap＋箭頭。篩選區塊內的尺寸（150×50px）由
 *  .filter-panel 的樣式統一控制，各頁不需再手寫 select-wrap 結構。
 *  其餘屬性（value／onChange／disabled／aria-label…）原樣傳給 <select>。 */
export function FormSelect({
  label,
  children,
  className,
  maxWidth,
  ...selectProps
}: SelectHTMLAttributes<HTMLSelectElement> & {
  label?: ReactNode;
  children: ReactNode;
  className?: string;
  /** 表單／對話框內限制欄位寬度用；篩選區塊不要傳（下拉固定 150px） */
  maxWidth?: number;
}) {
  return (
    <div
      className={`form-field${className ? ` ${className}` : ""}`}
      style={maxWidth ? { maxWidth } : undefined}
    >
      {label ? <label className="field-label">{label}</label> : null}
      <div className="select-wrap">
        <select {...selectProps}>{children}</select>
        <ChevronDown size={15} />
      </div>
    </div>
  );
}

/**
 * 遮罩姓名輸入框（v1.88.0）：顯示遮罩、儲存全名。
 * - value 傳入／onChange 傳出皆為全名（state 與資料庫寫入不受影響）。
 * - 平時顯示 maskName(value)（王小明 → 王O明）；點入編輯時（focus）顯示全名
 *   才能修改，離開（blur）後立即恢復遮罩顯示。編輯中看到全名是為了能改，
 *   靜置狀態一律遮罩。
 */
export function MaskedNameInput({
  value,
  onChange,
  ...inputProps
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & {
  value: string;
  onChange: (value: string) => void;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <input
      {...inputProps}
      value={focused ? value : maskName(value)}
      onFocus={(event) => {
        setFocused(true);
        inputProps.onFocus?.(event);
      }}
      onBlur={(event) => {
        setFocused(false);
        inputProps.onBlur?.(event);
      }}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

/** 列表區塊標題列（標題＋筆數＋右側操作）。需要自訂內容結構時可單獨使用。 */
export function ListPanelHead({
  title,
  count,
  actions,
}: {
  title: string;
  count?: number;
  actions?: ReactNode;
}) {
  return (
    <div className="list-panel-head">
      <div>
        <h2>{title}</h2>
        {count !== undefined && (
          <span className="list-panel-count">共 {count} 筆</span>
        )}
      </div>
      {actions && <div className="list-panel-actions">{actions}</div>}
    </div>
  );
}

/** 列表區塊：標題＋筆數＋工具列（新增／匯出等）＋可橫向捲動的表格。 */
export function ListPanel({
  title,
  count,
  actions,
  children,
  className,
}: {
  title: string;
  count?: number;
  actions?: ReactNode;
  children: ReactNode;
  /** 額外 class（v1.89.34：文件清單傳 doc-list-panel 收右邊界）。 */
  className?: string;
}) {
  return (
    <section
      className={`panel data-panel list-panel${className ? ` ${className}` : ""}`}
      aria-label={title}
    >
      <ListPanelHead title={title} count={count} actions={actions} />
      <div className="table-scroll">{children}</div>
    </section>
  );
}

export type SortDirection = "asc" | "desc";
export type SortState<K extends string> = { key: K; direction: SortDirection };
export type SortValue = string | number | boolean | null | undefined;

function compareSortValues(a: SortValue, b: SortValue): number {
  const aEmpty = a === null || a === undefined || a === "";
  const bEmpty = b === null || b === undefined || b === "";
  if (aEmpty || bEmpty) return aEmpty === bEmpty ? 0 : aEmpty ? 1 : -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), "zh-Hant", { numeric: true });
}

/**
 * 列表排序 hook。accessors 以欄位 key 對應取值函式；空值永遠排在最後，
 * 中文用 zh-Hant、數字字串用 numeric 比較。點同一欄位切換升／降冪。
 */
export function useTableSort<T, K extends string>(
  rows: readonly T[],
  accessors: Record<K, (row: T) => SortValue>,
  initial?: SortState<K>,
) {
  const [sort, setSort] = useState<SortState<K> | null>(initial ?? null);
  const toggleSort = useCallback((key: K) => {
    setSort((cur) =>
      cur && cur.key === key
        ? { key, direction: cur.direction === "asc" ? "desc" : "asc" }
        : { key, direction: "asc" },
    );
  }, []);
  // 資料量為單頁列表，每次 render 直接排序，accessor 依賴的外部資料（如姓名對照）
  // 載入後才會即時反映。
  const sortedRows = (() => {
    if (!sort) return [...rows];
    const get = accessors[sort.key];
    if (!get) return [...rows];
    const sign = sort.direction === "asc" ? 1 : -1;
    const isEmpty = (v: SortValue) => v === null || v === undefined || v === "";
    // 穩定排序：同值維持原順序；空值永遠排在最後，不受升降冪影響
    return rows
      .map((row, index) => ({ row, index, value: get(row) }))
      .sort((x, y) => {
        const xe = isEmpty(x.value);
        const ye = isEmpty(y.value);
        if (xe || ye) return xe === ye ? x.index - y.index : xe ? 1 : -1;
        const c = compareSortValues(x.value, y.value);
        return c !== 0 ? c * sign : x.index - y.index;
      })
      .map((x) => x.row);
  })();
  return { sortedRows, sort, toggleSort };
}

/**
 * 只管「排序欄位＋方向」的狀態（排序比較邏輯由呼叫端自己決定時用，例如
 * 沿用 lib 內的專用比較函式；通用列表請優先用 useTableSort）。
 * 點同一欄位切換升／降冪，換欄位則回到升冪。tableSort 可直接傳給 SortableTh。
 */
export function useSortState<K extends string>(initialKey: K) {
  const [state, setState] = useState<{ key: K; dir: 1 | -1 }>({
    key: initialKey,
    dir: 1,
  });
  const toggleSort = useCallback((key: K) => {
    setState((prev) => ({
      key,
      dir: prev.key === key ? (prev.dir === 1 ? -1 : 1) : 1,
    }));
  }, []);
  const tableSort: SortState<K> = {
    key: state.key,
    direction: state.dir === 1 ? "asc" : "desc",
  };
  return { sortKey: state.key, sortDir: state.dir, toggleSort, tableSort };
}

/** 手機／平板（寬度 ≤ 1024px）：列表改用精簡欄位時使用，會隨視窗大小即時切換。 */
export const COMPACT_LAYOUT_QUERY = "(max-width: 1024px)";
export function useCompactLayout(): boolean {
  const [compact, setCompact] = useState(
    () => typeof window !== "undefined" && window.matchMedia(COMPACT_LAYOUT_QUERY).matches,
  );
  useEffect(() => {
    const media = window.matchMedia(COMPACT_LAYOUT_QUERY);
    const onChange = () => setCompact(media.matches);
    onChange();
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);
  return compact;
}

/** 可排序表頭；sort 為 useTableSort／useSortState 回傳的狀態。 */
export function SortableTh<K extends string>({
  label,
  sortKey,
  sort,
  onSort,
  className,
}: {
  label: string;
  sortKey: K;
  sort: SortState<K> | null;
  onSort: (key: K) => void;
  className?: string;
}) {
  const direction = sort && sort.key === sortKey ? sort.direction : null;
  const Icon = direction ? (direction === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
  return (
    <th
      className={className}
      aria-sort={direction ? (direction === "asc" ? "ascending" : "descending") : "none"}
    >
      <button type="button" className="th-sort" onClick={() => onSort(sortKey)}>
        {label}
        <Icon size={14} aria-hidden="true" />
      </button>
    </th>
  );
}
