export type PageId =
  | "dashboard"
  | "overview"
  | "documents"
  | "my-review"
  // v1.89.46：送審設定獨立頁（側邊欄「審核作業」區第五子項；沿用文件／
  // 指標管理「設定」Modal 內的 SubCategoryFlowSettings，入口僅管理員）。
  | "review-settings"
  // v1.89.57：審核表設定獨立頁（側邊欄「審核作業」區第六子項，由審核設定頁
  // 第 6 區移出；五欄矩陣表格，入口僅管理員）。
  | "review-form-settings"
  // v1.89.63：獨立審核流程設定頁（側邊欄「審核作業」區第七子項；
  // 共通流程模板，入口僅管理員）。
  | "review-flow-settings"
  // v1.89.50：文件管理設定／指標管理設定獨立頁（各自由管理頁右上「設定」
  // 進入，入口僅管理員）。
  | "document-settings"
  | "indicator-settings"
  // v1.89.61，Q2 B：文件與指標對應設定獨立頁（側邊欄「系統管理」區，
  // 入口僅管理員）。
  | "doc-indicator-link-settings"
  | "indicators"
  | "schedule"
  | "audit"
  | "results"
  | "groups"
  | "role-members"
  | "title-members"
  | "unit-members"
  | "title-units"
  | "unit-edit"
  | "handoff"
  | "capa"
  | "admin"
  | "permissions"
  | "reviewers";

export interface Indicator {
  id: string;
  code: string;
  name: string;
  group: string;
  threshold: number;
  attainment: number;
  audited: number;
  planned: number;
  version: string;
  status: "啟用" | "審核中" | "草稿";
  owner: string;
  resultLabel: string;
}

export interface ScheduleTask {
  id: string;
  indicator: string;
  unit: string;
  month: string;
  reviewer: string;
  done: number;
  total: number;
  due: string;
  status: "進行中" | "待開始" | "逾期補審";
}
