import type { TitleFlags, RoleScope } from "../../../lib/orgMeta";
import type { Membership } from "../../../lib/roleIdentity";

/** v1.21：組織與設定重整為五區（人員／角色／職稱／群組）；組織架構為第五區（2026-12-05）；
 * 2026-12-06：單位管理併入組織架構的「所屬單位」，不再有獨立「單位」頁籤。
 * v1.89.43（2026-12-07）：三頁籤制拆除，品管組／人員／職稱／角色／單位
 * 改為五個獨立 PageId；Tab／GroupsTab 型別同步刪除。
 * v1.89.49（2026-12-08）：五頁合併回單一入口 groups，頁內五頁籤
 * （OrgTab，見 model/pageProps）；各頁內部 tab 衍生值改由
 * GroupsPageProps.orgTab 決定（見 useGroupsState）。 */

/** v1.86.0：成員管理獨立頁的目標（角色／職稱各一頁）；v1.86.1：單位也改跳獨立頁；v1.87.0：職稱下層（parent 為上層頁）與督導負責單位（title-units）；
 * 2026-12-06：品管組單位管理（kind "group"）併入組織架構，不再有獨立入口。 */
export interface OrgMemberTarget {
  kind: "role" | "title" | "unit" | "title-units";
  id: string;
  /** 下層頁返回的上層頁（無＝回上一層主頁：角色／職稱／單位頁，見 App memberOwnerPage） */
  parent?: OrgMemberTarget;
}

export interface GroupRow {
  id: string;
  name: string;
  unitCount: number;
  /** 組織架構（2026-12-05，Q5 A）：有值＝工作小組（指向所屬品管組）；空＝品管組。 */
  parentGroupId?: string;
  /** v1.89.43：有值＝單位層級工作小組（指向所屬單位代號）；與品管組
   * 工作小組分屬兩套（Q4 B），loader 分流時明確排除。 */
  unitCode?: string;
  /** 組織架構（Q13 B）：自訂呈報鏈（層級名陣列）；未填＝預設鏈。 */
  reportChain?: string[];
  /** 組織架構（Q7 C）：遷移建議確認紀錄。 */
  orgMigrationConfirmedAt?: string;
  orgMigrationConfirmedBy?: string;
}

export interface UnitRow {
  code: string;
  name: string;
  /** 單位類別（自由文字；空＝未分類。2026-12-06：單位可收攏進類別，管理者於單位表單設定／編輯）。 */
  category: string;
  /** 主要所屬品管組（示意圖：同一單位可加入多個品管組；groupId 為 groupIds[0]，
   * 其餘需跨組歸屬者仍以此欄位回推，見 useGroupsLoaders）。 */
  groupId: string;
  /** 所屬品管組 id 清單（多組歸屬；舊資料只有 groupId 時由其衍生）。 */
  groupIds: string[];
  mergedFromUnitCodes: string[];
  groupName: string;
  /** v1.89.43 Q8 A：所屬品管組名稱全列（依 groupIds 順序；無所屬時為空陣列）。 */
  groupNames: string[];
  memberCount: number | null;
}

export interface TitleRow extends TitleFlags {
  id: string;
  name: string;
  /** v1.55.0：所屬層級 id（空＝未分層級） */
  levelId: string;
  /** v1.88.8 補項：層級內順序（小在上；上下順序即階層，下屬鏈讀此欄位） */
  order: number;
  userCount: number | null;
}

export interface UserRow {
  staffId: string;
  name: string;
  unitCode: string;
  title: string;
  titleId: string;
  /** 進階層級（v1.89.72：N／N1／N2／N3／N4；空＝未填；只限護理職類）。 */
  advancedLevel: string;
  roles: string[];
  /** 群組＋角色配對（v1.21；無則由舊 groupIds＋roles 推導） */
  memberships: Membership[];
  status: string;
  reviewerAccessExpiresAt: string;
  /** v1.58.0：督導負責的單位代碼（v1.87.0 起由職稱成員管理頁的督導頁設定） */
  titleUnitCodes: string[];
}

export interface RoleRow {
  id: string;
  name: string;
  /** v1.55.0：所屬層級 id（空＝未分層級） */
  levelId: string;
  /** v1.88.8 補項：層級內順序（小在上；上下順序即階層，下屬鏈讀此欄位） */
  order: number;
  /** 適用範圍（由層級推導：group＝群組角色；unit＝單位角色，v1.57.0 A3） */
  scope: RoleScope;
  memberCount: number | null;
}

export interface OptionItem {
  id: string;
  name: string;
  scope?: RoleScope;
  /** v1.55.0：所屬層級 id（空＝未分層級） */
  levelId?: string;
  /** v1.88.8 補項：層級內順序（小在上） */
  order?: number;
}

export interface GroupForm {
  name: string;
}

export interface UnitForm {
  code: string;
  name: string;
  /** 單位類別（自由文字；空＝未分類）。 */
  category: string;
  groupId: string;
  mergedFromUnitCodes: string[];
}

/** 職稱：名稱之外，勾選主管層級旗標供身分判斷（儀表板／結果範圍）使用。 */
export interface TitleForm extends TitleFlags {
  name: string;
  /** v1.55.0：所屬層級 id（空＝未分層級） */
  levelId: string;
}

export interface UserForm {
  staffId: string;
  name: string;
  unitCode: string;
  title: string;
  titleId: string;
  /** 進階層級（v1.89.72：N／N1／N2／N3／N4；空＝未填；只限護理職類）。 */
  advancedLevel: string;
  hireDate: string;
  email: string;
  phone: string;
  /** 群組＋角色配對列（v1.21：可多個、各群組角色可不同） */
  memberships: Membership[];
  mustChangePassword: boolean;
  /** v1.58.0：督導負責的單位代碼（僅督導職稱時設定；承接舊督導轄區群組）；v1.87.0：改由職稱成員管理頁的督導頁設定 */
  titleUnitCodes: string[];
  reviewerAccessExpiresAt: string;
}

export interface PreviewRow {
  index: number;
  values: string[];
  ok: boolean;
  error: string;
}
