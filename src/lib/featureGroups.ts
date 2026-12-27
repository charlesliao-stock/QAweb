/**
 * 功能大項啟用／停用（v1.89.79）。
 *
 * 左側功能表六大項各一個開關，設定存 systemParams/config 的
 * featureGroups 欄位（既有系統設定儲存機制，雙寫一致、全體共用）。
 * 無設定紀錄時用預設：文件指標管理、審核作業停用（院內文件不能上
 * 院外系統，先停），其餘啟用。系統管理不可停用（防鎖死：停了就
 * 沒地方把開關打開），normalize 一律強制啟用。
 *
 * 停用只擋介面入口與頁面進入，不刪資料：指標資料仍供品管審查
 * （審查排程／審查作業／結果分析）讀取使用。
 */
import type { PageId } from "../types";

export type FeatureGroupKey =
  | "dashboard"
  | "documentsIndicators"
  | "review"
  | "qualityAudit"
  | "improvement"
  | "systemAdmin";

export interface FeatureGroupDef {
  key: FeatureGroupKey;
  /** 畫面上的大項名稱（與左側功能表一致） */
  label: string;
  /** 屬於此大項的頁面（含不在側邊欄、由深連進入的子頁） */
  pages: readonly PageId[];
  /** 是否可停用；系統管理不可停用 */
  toggleable: boolean;
  /** 無設定紀錄時的預設啟用狀態 */
  defaultEnabled: boolean;
  /** 設定頁說明 */
  note: string;
}

export const FEATURE_GROUPS: readonly FeatureGroupDef[] = [
  {
    key: "dashboard",
    label: "工作臺",
    pages: ["dashboard"],
    toggleable: true,
    defaultEnabled: true,
    note: "總覽儀表板",
  },
  {
    key: "documentsIndicators",
    label: "文件指標管理",
    // 文件／指標管理設定與文件與指標對應設定一併歸此大項：
    // 停用時連設定入口一起隱藏，避免院內文件經設定頁進出。
    pages: [
      "documents",
      "overview",
      "indicators",
      "document-settings",
      "indicator-settings",
      "doc-indicator-link-settings",
    ],
    toggleable: true,
    defaultEnabled: false,
    note: "文件管理、指標管理。院內文件不能上院外系統，預設停用",
  },
  {
    key: "review",
    label: "審核作業",
    pages: [
      "my-review",
      "review-settings",
      "review-form-settings",
      "review-flow-settings",
    ],
    toggleable: true,
    defaultEnabled: false,
    note: "待派工、待審核、待回覆、進度查詢與審核相關設定。院內文件不能上院外系統，預設停用",
  },
  {
    key: "qualityAudit",
    label: "品管審查",
    pages: ["schedule", "audit", "results", "handoff"],
    toggleable: true,
    defaultEnabled: true,
    note: "審查排程、審查作業、結果分析、任務交接",
  },
  {
    key: "improvement",
    label: "改善分析",
    pages: ["capa"],
    toggleable: true,
    defaultEnabled: true,
    note: "CAPA 改善追蹤",
  },
  {
    key: "systemAdmin",
    label: "系統管理",
    pages: [
      "groups",
      "role-members",
      "title-members",
      "unit-members",
      "title-units",
      "unit-edit",
      "admin",
      "permissions",
    ],
    toggleable: false,
    defaultEnabled: true,
    note: "組織人員管理、系統設定、權限管理。不可停用，避免無法再開啟其他大項",
  },
] as const;

export type FeatureGroupSettings = Record<FeatureGroupKey, boolean>;

export const DEFAULT_FEATURE_GROUP_SETTINGS: FeatureGroupSettings =
  Object.fromEntries(
    FEATURE_GROUPS.map((g) => [g.key, g.defaultEnabled]),
  ) as FeatureGroupSettings;

/**
 * 把 systemParams/config 的 featureGroups 欄位正規化為完整設定：
 * 缺欄位／非 boolean 一律退回該大項預設；系統管理強制啟用。
 */
export function normalizeFeatureGroupSettings(
  raw: unknown,
): FeatureGroupSettings {
  const source =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const result = { ...DEFAULT_FEATURE_GROUP_SETTINGS };
  for (const group of FEATURE_GROUPS) {
    if (!group.toggleable) {
      result[group.key] = true;
      continue;
    }
    const value = source[group.key];
    if (typeof value === "boolean") result[group.key] = value;
  }
  return result;
}

/** 頁面屬於哪個大項；未歸類頁面回 null（視為不受大項開關限制） */
export function featureGroupOfPage(page: PageId): FeatureGroupDef | null {
  return FEATURE_GROUPS.find((g) => g.pages.includes(page)) ?? null;
}

/** 該頁面所屬大項是否啟用 */
export function isPageGroupEnabled(
  page: PageId,
  settings: FeatureGroupSettings,
): boolean {
  const group = featureGroupOfPage(page);
  if (!group) return true;
  return settings[group.key] === true;
}
