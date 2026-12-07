import type { OrgMemberTarget } from "./types";

/**
 * v1.89.49（2026-12-08）：組織與人員管理合併回單一入口（PageId groups），
 * 頁內五個頁籤（比照結果分析頁內頁籤制）：品管組／單位／人員／角色／職稱。
 * 字面量沿用舊獨立頁 id，僅作頁籤值，不再是 PageId。
 */
export type OrgTab = "groups" | "units" | "people" | "roles" | "titles";

export interface GroupsPageProps {
  onAction: (message: string) => void;
  /** v1.89.49：殼掛載時的初始頁籤（僅供 App 返回成員子頁／單位編輯頁時
   * 指定回到哪個頁籤；頁內切換不經 props，見 onTabChange；比照
   * MyReviewPage 的 initialTab／onTabChange 模式）。 */
  initialTab?: OrgTab;
  /** v1.89.49（內部）：殼當前頁籤，由 GroupsPage 自身 state 帶入
   * useGroupsCtx（決定內部 tab 衍生值）；App 不傳此值。 */
  orgTab?: OrgTab;
  /** v1.89.49：頁內切換頁籤時回寫 App（只同步側邊欄／返回目的地，
   * 不重新掛載；比照 MyReviewPage 的 onTabChange）。 */
  onTabChange?: (tab: OrgTab) => void;
  /** v1.86.0：指定時只渲染該成員／單位管理獨立頁（不顯示頁籤與清單） */
  memberPage?: OrgMemberTarget | null;
  /** v1.86.0：成員／單位管理改跳獨立頁（App 切換 PageId） */
  onOpenMemberPage?: (target: OrgMemberTarget) => void;
  /** v1.86.0：成員／單位管理獨立頁返回上一層（v1.89.43 返回規則：回呼叫它的那一頁） */
  onBackToGroups?: () => void;
  /** v1.89.43：單位編輯獨立頁的單位代號（指定時只渲染單位編輯頁，不顯示清單） */
  unitEditCode?: string | null;
  /** v1.89.43：由單位頁／品管組頁「編輯」跳轉進單位編輯獨立頁（App 切換 PageId） */
  onOpenUnitEditPage?: (code: string) => void;
  /** v1.89.43：單位編輯獨立頁返回上一層（單位頁） */
  onCloseUnitEditPage?: () => void;
}
