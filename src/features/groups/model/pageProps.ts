import type { OrgMemberTarget } from "./types";

/** v1.89.43：五個獨立頁（品管組沿用 groups，其餘為新 PageId；Q7 A）。 */
export type GroupsPageId = "groups" | "people" | "units" | "roles" | "titles";

export interface GroupsPageProps {
  onAction: (message: string) => void;
  /** v1.89.43：此頁實例對應的獨立頁（預設 groups；決定內部 tab 衍生值）。
   * v1.89.42 前的 initialTab／onTabChange（頁籤制）已隨拆頁移除。 */
  page?: GroupsPageId;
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
