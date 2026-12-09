/**
 * 品管組組織架構（Q1–Q13 定案實作；2026-12-05）。
 *
 * 底層沿用現有 memberships＋角色名（Q6 A），不另建 convenerIds 等欄位為主：
 * - 品管組層級（groupId＝品管組 id）：品管組召集人／品管組副召集人／品管組執行幹事
 * - 工作小組層級（groupId＝工作小組 id）：品管組組長／品管組審查員（UI 顯示為「組員／審查員」）
 * 工作小組本身是 groups 文件，以 parentGroupId 指向品管組（Q5 A），不跨組（Q2 A）。
 *
 * 本檔全部是純函式（不讀寫 Firestore），供組織架構頁、文件／指標綁定、
 * 六關送審組別限定共用；呈報鏈通知與逾期提醒本次不做（見 TODO 註解）。
 */

import {
  mergeMembership,
  type Membership,
} from "./roleIdentity";
import type { StepAssigneeDefault } from "./documents";
import { displayRoleName } from "./orgLevels";
import { deriveRoleCategory, deriveRoleScope } from "./roleDerivation";
import type { RoleMetaMap } from "./orgMeta";

/* ================= 角色名（沿用現有角色集合名稱） ================= */

/** 品管組召集人（Q1 A：一位） */
export const ORG_ROLE_CONVENER = "品管組召集人";
/** 品管組副召集人（多位） */
export const ORG_ROLE_VICE_CONVENER = "品管組副召集人";
/** 品管組執行幹事（多位） */
export const ORG_ROLE_OFFICER = "品管組執行幹事";
/** 品管組組長＝工作小組組長（多位平行，Q3 B）。注意與職稱「組長」、六關關卡名「組長」區分。 */
export const ORG_ROLE_LEADER = "品管組組長";
/** 品管組審查員＝工作小組組員（多位）。「組員」不是系統角色，底層沿用此角色名；顯示名見 displayRoleName。 */
export const ORG_ROLE_REVIEWER = "品管組審查員";

/**
 * 組織架構角色短名（2026-12-06：幹部／工作小組表用短名顯示）：
 * 品管組召集人→召集人、品管組副召集人→副召集人、品管組執行幹事→執行幹事、
 * 品管組組長→組長、品管組審查員→組員；未知角色原樣回傳。
 */
export function orgRoleShortLabel(role: string): string {
  switch (role) {
    case ORG_ROLE_CONVENER:
      return "召集人";
    case ORG_ROLE_VICE_CONVENER:
      return "副召集人";
    case ORG_ROLE_OFFICER:
      return "執行幹事";
    case ORG_ROLE_LEADER:
      return "組長";
    case ORG_ROLE_REVIEWER:
      return "組員";
    default:
      return role;
  }
}

/** 品管組層級角色（組織架構頁「品管組」區）。 */
export const GROUP_LEVEL_ROLES = [
  ORG_ROLE_CONVENER,
  ORG_ROLE_VICE_CONVENER,
  ORG_ROLE_OFFICER,
] as const;

/** 工作小組層級角色（組織架構頁「工作小組」區）。 */
export const WORKGROUP_LEVEL_ROLES = [ORG_ROLE_LEADER, ORG_ROLE_REVIEWER] as const;

/** 角色清單排序：召集人 → 副召集人 → 執行幹事 → 組長 → 組員。 */
export const ORG_ROLE_ORDER: Record<string, number> = {
  [ORG_ROLE_CONVENER]: 0,
  [ORG_ROLE_VICE_CONVENER]: 1,
  [ORG_ROLE_OFFICER]: 2,
  [ORG_ROLE_LEADER]: 3,
  [ORG_ROLE_REVIEWER]: 4,
};

/* ================= 呈報鏈（Q13 B） ================= */

/** 呈報鏈預設：組員 → 組長 → 品管組召集人 → 副主任。 */
export const DEFAULT_REPORT_CHAIN = [
  "組員",
  "組長",
  ORG_ROLE_CONVENER,
  "副主任",
] as const;

/** 呈報鏈可設定的層級（順序即預設呈報順序；自訂鏈只開關／排序這些層級）。 */
export const REPORT_CHAIN_LEVELS: string[] = [...DEFAULT_REPORT_CHAIN];

/**
 * 呈報層級 → 找人用的角色／職稱名對照：
 * - 「組員」層對應品管組審查員角色（Q9 B：組員＝六關審查員關）；
 * - 「組長」層對應品管組組長角色（Q9 B：小組組長＝六關組長關）；
 * - 「副主任」是職稱，以人員 title 含「副主任」認定（非角色名）。
 */
export const REPORT_CHAIN_ROLE_MAP: Record<string, string> = {
  組員: ORG_ROLE_REVIEWER,
  組長: ORG_ROLE_LEADER,
  [ORG_ROLE_CONVENER]: ORG_ROLE_CONVENER,
  副主任: "副主任",
};

/* ================= 輸入型別（最小欄位，供純函式與 UI 共用） ================= */

export interface OrgGroupInput {
  id: string;
  name: string;
  /** Q5 A：有值＝工作小組（指向所屬品管組）；空＝品管組。 */
  parentGroupId?: string;
  /** v1.89.43：有值＝單位層級工作小組（指向所屬單位代號）；與品管組
   * 工作小組分屬兩套（Q4 B），loader 分流時明確排除、互不出現。 */
  unitCode?: string;
  /** Q13 B：自訂呈報鏈（層級名陣列）；未填／空＝預設鏈。 */
  reportChain?: string[];
  /** Q7 C：遷移建議確認紀錄（確認後才生效）。 */
  orgMigrationConfirmedAt?: string;
  orgMigrationConfirmedBy?: string;
}

export interface OrgUserInput {
  staffId: string;
  name: string;
  unitCode: string;
  /** 職稱（找「副主任」層用；無則空字串）。 */
  title?: string;
  /** 進階層級（v1.89.72，Q1 B：N／N1／N2／N3／N4；空＝未填。
   * 只有護理職類才填（見 isNursingTitle）；舊資料無此欄視為未填，不自動
   * 由職稱字串遷移。 */
  advancedLevel?: string;
  /** 在職狀態（v1.89.43 Q6：值為「停用」者不列入找人結果；缺值＝未知，視為可選）。 */
  status?: string;
  memberships: Membership[];
}

/** 進階層級（v1.89.72，Q1 B）：護理臨床進階層級，N 為最低階。 */
export const ADVANCED_LEVELS = ["N", "N1", "N2", "N3", "N4"] as const;
export type AdvancedLevel = (typeof ADVANCED_LEVELS)[number];

/** 進階層級正規化（去空白、全形轉半形、轉大寫；不在 N／N1／N2／N3／N4 內回空字串）。 */
export function normalizeAdvancedLevel(value: unknown): string {
  if (typeof value !== "string") return "";
  const v = value.normalize("NFKC").trim().toUpperCase();
  return (ADVANCED_LEVELS as readonly string[]).includes(v) ? v : "";
}

/**
 * 是否為護理職類（v1.89.72，Q2 B）：進階層級欄位只對護理職類顯示。
 * 護理職稱為部級（主任／副主任／督導，含「護理部」變體）與單位
 * （護理長／副護理長／護理師／護士，見 orgLevels.TITLE_LEVEL_ID_BY_NAME）；
 * 醫療科主治醫師、教授等非護理職稱不算護理職類。職稱未填時不算。
 */
const NURSING_TITLES = new Set([
  "主任",
  "副主任",
  "督導",
  "護理長",
  "副護理長",
  "護理長/副護理長",
  "護理師",
  "護士",
]);
export function isNursingTitle(title: unknown): boolean {
  if (typeof title !== "string") return false;
  const name = title.trim().replace(/^護理部/, "");
  return NURSING_TITLES.has(name) || name.includes("護理");
}

export interface OrgUnitInput {
  code: string;
  name: string;
  /** 所屬品管組 id（空＝未分類）。 */
  groupId: string;
}

/* ================= 群組結構 ================= */

/** 是否為品管組工作小組（groups 文件含 parentGroupId；單位層級工作小組
 * 有 unitCode、無 parentGroupId，不算品管組工作小組，見 Q4 B）。 */
export function isWorkGroup(group: OrgGroupInput): boolean {
  if (typeof group.unitCode === "string" && group.unitCode.trim() !== "")
    return false;
  return typeof group.parentGroupId === "string" && group.parentGroupId.trim() !== "";
}

/** 是否為單位層級工作小組（groups 文件含 unitCode）。 */
export function isUnitWorkGroup(group: OrgGroupInput): boolean {
  return typeof group.unitCode === "string" && group.unitCode.trim() !== "";
}

/** 頂層品管組（排除工作小組與單位層級工作小組）。 */
export function topLevelGroups<T extends OrgGroupInput>(groups: T[]): T[] {
  return groups.filter((g) => !isWorkGroup(g) && !isUnitWorkGroup(g));
}

/** 某品管組下的工作小組（Q2 A：只屬於此組；單位層級小組不在此列）。 */
export function workGroupsOf<T extends OrgGroupInput>(groups: T[], parentGroupId: string): T[] {
  return groups
    .filter((g) => g.parentGroupId === parentGroupId && !isUnitWorkGroup(g))
    .sort((a, b) => a.name.localeCompare(b.name, "zh-Hant"));
}

/** 某單位下的工作小組（Q4 B：單位層級小組只屬於此單位）。 */
export function unitWorkGroupsOf<T extends OrgGroupInput>(groups: T[], unitCode: string): T[] {
  return groups
    .filter((g) => g.unitCode === unitCode)
    .sort((a, b) => a.name.localeCompare(b.name, "zh-Hant"));
}

/* ================= 角色層級分類（v1.89.43 Q5：幹部／小組下拉讀 roles 集合） =================
 * 角色、職稱皆由管理者自行設定，不寫死名單；幹部／小組下拉改以 roles 集合
 * 的 scope（群組／單位）＋名稱關鍵字分類篩選：
 * - 工作小組層級角色：已知「品管組組長／品管組審查員」，或名稱含「組長」／「審查員」
 *   （自訂「單位組長」「工作小組審查員」等亦歸入此類）；
 * - 幹部層級角色：身分類別為召集人或執行幹事（含「執行秘書」，見 roleDerivation）。
 * 呈報鏈／權限推導仍以 orgStructure.ts、orgLevels.ts 的已知五角常數為準，不動。 */

/** 工作小組層級角色（組長／組員類）。 */
export function isWorkgroupLevelRole(role: string): boolean {
  return (
    role === ORG_ROLE_LEADER ||
    role === ORG_ROLE_REVIEWER ||
    role.includes("組長") ||
    role.includes("審查員")
  );
}

/** 幹部層級角色（召集人／執行幹事／執行秘書類）。 */
export function isOfficerLevelRole(role: string): boolean {
  const category = deriveRoleCategory(role);
  return category === "convener" || category === "officer";
}

/** 角色適用範圍：有詮釋資料時以其 scope 為準，無則以名稱推導（見 roleDerivation）。 */
export function roleScopeOf(role: string, roleMeta?: RoleMetaMap): "group" | "unit" {
  return roleMeta?.get(role)?.scope ?? deriveRoleScope({ name: role });
}

/** 單位護理長推導（v1.89.43 Q3 A）：該單位中職稱名稱含「護理長」者全列
 * （現行職稱為合併名「護理長/副護理長」）；titleId 有值時以職稱主檔名稱覆核。
 * 回傳人名（依職編排序），零位回傳空陣列（畫面顯示「—」）。 */
export function unitHeadNurseNames(
  users: Array<{ staffId: string; name: string; unitCode: string; title: string; titleId?: string }>,
  titles: Array<{ id: string; name: string }>,
  unitCode: string,
): string[] {
  const titleNameById = new Map(titles.map((t) => [t.id, t.name]));
  return users
    .filter((u) => u.unitCode === unitCode)
    .filter((u) => {
      const name = u.titleId ? (titleNameById.get(u.titleId) ?? u.title) : u.title;
      return (name ?? "").includes("護理長");
    })
    .sort((a, b) => a.staffId.localeCompare(b.staffId, "zh-Hant"))
    .map((u) => u.name);
}

export interface QiSubgroupLabels {
  /** 所屬品管組名。 */
  qiGroup: string;
  /** 所屬工作小組名（membership 直接指向品管組時為空字串，畫面顯示「—」）。 */
  subgroup: string;
}

/**
 * 角色成員管理清單兩欄推導（v1.89.42）：
 * - membership groupId 指向工作小組時：品管組＝父層品管組名、工作小組＝本身名；
 * - 指向頂層品管組時：品管組＝本身名、工作小組＝空字串；
 * - 查無此群組時：品管組＝groupId 本身、工作小組＝空字串（不炸版，畫面可見異常 id）。
 * 特殊值（委員會 "ALL"、未歸屬 "__ungrouped__"）由呼叫端先以 groupNameOf 語義處理，不進本函式。
 */
export function resolveQiSubgroupLabels(
  groups: OrgGroupInput[],
  groupId: string,
): QiSubgroupLabels {
  const group = groups.find((g) => g.id === groupId);
  if (!group) return { qiGroup: groupId, subgroup: "" };
  if (isWorkGroup(group)) {
    const parent = groups.find((g) => g.id === (group.parentGroupId ?? ""));
    return {
      qiGroup: parent?.name ?? (group.parentGroupId ?? ""),
      subgroup: group.name,
    };
  }
  return { qiGroup: group.name, subgroup: "" };
}

/* ================= 找人（memberships＋角色名） ================= */

/** 在指定群組（品管組或工作小組）持有指定角色的人。
 * v1.89.43 Q6：狀態為「停用」者排除（不能再被選取／執行任務）；
 * 未載入狀態者（status 缺值）視為可選，不誤擋。 */
export function membersWithRole(
  users: OrgUserInput[],
  groupId: string,
  role: string,
): OrgUserInput[] {
  return users.filter(
    (u) =>
      u.status !== "停用" &&
      u.memberships.some((m) => m.groupId === groupId && m.roles.includes(role)),
  );
}

/** 某人是否為某品管組的召集人（Q12 B 權限判斷用）。 */
export function isConvenerOf(memberships: Membership[], groupId: string): boolean {
  return memberships.some(
    (m) => m.groupId === groupId && m.roles.includes(ORG_ROLE_CONVENER),
  );
}

/**
 * Q12 B：誰可改此品管組的組織架構——系統管理員可改全部；
 * 召集人只可改自己組；其餘人唯讀。工作小組以其所屬品管組判斷。
 */
export function canEditOrgGroup(
  actor: { isAdmin: boolean; memberships: Membership[] },
  groupId: string,
  groups: OrgGroupInput[],
): boolean {
  if (actor.isAdmin) return true;
  const group = groups.find((g) => g.id === groupId);
  const topGroupId = group && isWorkGroup(group) ? (group.parentGroupId ?? "") : groupId;
  if (!topGroupId) return false;
  return isConvenerOf(actor.memberships, topGroupId);
}

/** 某品管組的召集人（Q1 A：應為一位；多位時全列出，由呼叫端提示取代）。 */
export function findGroupConveners(users: OrgUserInput[], groupId: string): OrgUserInput[] {
  return membersWithRole(users, groupId, ORG_ROLE_CONVENER);
}

/** 某品管組的副召集人（多位）。 */
export function findGroupViceConveners(users: OrgUserInput[], groupId: string): OrgUserInput[] {
  return membersWithRole(users, groupId, ORG_ROLE_VICE_CONVENER);
}

/** 某品管組的執行幹事（多位）。 */
export function findGroupOfficers(users: OrgUserInput[], groupId: string): OrgUserInput[] {
  return membersWithRole(users, groupId, ORG_ROLE_OFFICER);
}

/**
 * 督導（2026-12-06 審查表預設承接人，D6 預設值）：
 * 組織架構沒有「督導」membership 角色，身分只靠角色／職稱字串比對
 * （與 canDecideStep 督導關的通用分支一致）；全院符合者全列，
 * 預設承接人取第一位，留空待手動指定亦可。
 */
export function findSupervisors(users: OrgUserInput[]): OrgUserInput[] {
  return users.filter(
    (u) =>
      (u.title ?? "").includes("督導") ||
      u.memberships.some((m) => m.roles.includes("督導")),
  );
}

/**
 * 申請人所屬督導（v4，Q11 A）：同單位配對，系統自動配對申請人所屬督導。
 * 優先順序：同單位督導（unitCode 相同）→ 同品管組督導（memberships 群組
 * 交集）→ 全院第一位督導 → 無。停用者排除、申請人本人排除（不可自己督導自己）。
 * 回傳 source 供 UI／測試說明配對來源；該單位沒有督導時以同品管組／全院
 * 補上，皆無時回 null（建案不擋，送出閘門擋下，見 reviewCases.submitCaseToLeader）。
 */
export type SupervisorMatchSource = "同單位" | "同品管組" | "全院" | "無";
export function findSupervisorForApplicant(
  applicant: { staffId: string; unitCode?: string; memberships: Membership[] },
  users: OrgUserInput[],
): { supervisor: OrgUserInput | null; source: SupervisorMatchSource } {
  const candidates = findSupervisors(users).filter(
    (u) => u.status !== "停用" && u.staffId !== applicant.staffId,
  );
  if (candidates.length === 0) return { supervisor: null, source: "無" };
  const unit = (applicant.unitCode ?? "").trim();
  if (unit) {
    const sameUnit = candidates.find((u) => (u.unitCode ?? "").trim() === unit);
    if (sameUnit) return { supervisor: sameUnit, source: "同單位" };
  }
  const applicantGroups = new Set(applicant.memberships.map((m) => m.groupId));
  if (applicantGroups.size > 0) {
    const sameGroup = candidates.find((u) =>
      u.memberships.some((m) => applicantGroups.has(m.groupId)),
    );
    if (sameGroup) return { supervisor: sameGroup, source: "同品管組" };
  }
  return { supervisor: candidates[0], source: "全院" };
}

/**
 * 副主任（2026-12-06 審查表預設承接人，D6 預設值）：
 * 同督導，職稱／角色含「副主任」者全列，預設承接人取第一位。
 */
export function findDeputyDirectors(users: OrgUserInput[]): OrgUserInput[] {
  return users.filter(
    (u) =>
      (u.title ?? "").includes("副主任") ||
      u.memberships.some((m) => m.roles.includes("副主任")),
  );
}

/**
 * 專家資格（v3，2026-12-07，Q1 A／Word 表「專業審查」；v1.89.72 改判，
 * 使用者 2026-12-09 定案 Q4 A／Q5 B）：
 * - 醫療科主治醫師、教育部部定教職者：不認職稱、不加欄位，以識別證
 *   搜尋為準——輸職編（或姓名）找得到人員檔裡的人，就讓他當該身分專家。
 * - 護理層級 N4（此領域照護護理師）：只認人員檔新欄位「進階層級」是 N4；
 *   職稱／角色含「N4」不再算，舊資料不自動遷移（欄位空白＝不符合）。
 * 注意：「此領域」無法由人員資料判斷（OrgUserInput 無專長領域欄位），
 * 候選名單只篩資格、不篩領域；領域相符由送審人自選時人工確認。
 * v1.89.72 起第 1／2 位專家池不再以職稱區分（部定教職者不認職稱後，
 * 任何在職人員皆可為部定教職者身分，第 2 位亦同；v1.89.56「第 2 位
 * 不含僅具主治醫師資格者」隨之失效，見測試說明）。
 */
export const EXPERT_QUALIFICATION_KEYWORDS = [
  "主治醫師",
  "教授",
  "副教授",
  "助理教授",
  "講師",
  "N4",
] as const;

/**
 * 第 2 位專家資格（v1.89.56，Word 2024 審查表：只列教育部部定教職或
 * 護理層級 N4，不含醫療科主治醫師；第 1 位含主治醫師，兩位不得擅自改成同一套）。
 * v1.89.72：此常數不再用於過濾（Q5 B：部定教職者不認職稱），僅保留供
 * 舊引用相容；現行過濾見 isExpertRoleQualified。
 */
export const EXPERT_SECOND_QUALIFICATION_KEYWORDS = [
  "教授",
  "副教授",
  "助理教授",
  "講師",
  "N4",
] as const;

export function isExpertQualified(user: OrgUserInput, slot: "first" | "second" = "first"): boolean {
  void slot;
  return (
    isExpertRoleQualified(user, "醫療科主治醫師") ||
    isExpertRoleQualified(user, "教育部部定教職者") ||
    isExpertRoleQualified(user, "此領域照護護理師")
  );
}

/** 專家候選名單（v3，Q1 A；v1.89.72 起為全部在職人員，見 isExpertQualified）：符合資格者全列，停用者排除（v1.89.43 Q6）。 */
export function findExpertCandidates(
  users: OrgUserInput[],
  slot: "first" | "second" = "first",
): OrgUserInput[] {
  return users.filter((u) => u.status !== "停用" && isExpertQualified(u, slot));
}

/**
 * 專家角色（v1.89.67，Q5 A：提案先選角色，再選系統內或系統外人員；
 * v1.89.72 改判 Q4 A／Q5 B）：
 * - 醫療科主治醫師：不認職稱，以識別證搜尋為準；
 * - 教育部部定教職者：不認職稱，以識別證搜尋為準；
 * - 此領域照護護理師：只認進階層級欄位是 N4。
 */
export const EXPERT_ROLES = [
  "醫療科主治醫師",
  "教育部部定教職者",
  "此領域照護護理師",
] as const;
export type ExpertRole = (typeof EXPERT_ROLES)[number];

export const EXPERT_ROLE_KEYWORDS: Record<ExpertRole, readonly string[]> = {
  醫療科主治醫師: ["主治醫師"],
  教育部部定教職者: ["教授", "副教授", "助理教授", "講師"],
  此領域照護護理師: ["N4"],
};

/**
 * 某人是否符合指定專家角色（v1.89.72，Q4 A／Q5 B）：
 * - 醫療科主治醫師、教育部部定教職者：不認職稱，以識別證搜尋為準，
 *   人員檔裡找得到人即符合；
 * - 此領域照護護理師：只認進階層級欄位是 N4，職稱／角色含「N4」不再算。
 */
export function isExpertRoleQualified(user: OrgUserInput, role: string): boolean {
  if (role === "此領域照護護理師") {
    return normalizeAdvancedLevel(user.advancedLevel) === "N4";
  }
  if (role === "醫療科主治醫師" || role === "教育部部定教職者") return true;
  const keywords = (EXPERT_ROLE_KEYWORDS as Record<string, readonly string[]>)[role];
  if (!keywords) return true;
  const title = user.title ?? "";
  const roles = user.memberships.flatMap((m) => m.roles);
  return keywords.some(
    (keyword) => title.includes(keyword) || roles.some((item) => item.includes(keyword)),
  );
}

/** 依專家角色過濾候選名單（角色未選＝不過濾；與第 1／2 位資格池取交集）。 */
export function filterExpertCandidatesByRole(
  users: OrgUserInput[],
  role: string,
): OrgUserInput[] {
  if (!role) return [...users];
  return users.filter((user) => isExpertRoleQualified(user, role));
}

/**
 * 查人用的職編正規化（v1.89.72，Q5：專家搜尋用；與 auth.canonicalStaffId
 * 同規則——全形轉半形、去空白、去開頭的 0；全是 0 時保留一位 0）。
 * 此檔為純函式層，不 import auth（避免把 Firebase／React 帶進 node 測試）。
 */
export function canonicalExpertStaffId(input: string): string {
  const folded = input.normalize("NFKC").replace(/\s+/g, "");
  const at = folded.indexOf("@");
  const id = at >= 0 ? folded.slice(0, at) : folded;
  if (id === "") return "";
  const stripped = id.replace(/^0+/, "");
  return stripped === "" ? "0" : stripped;
}

/**
 * 系統內專家搜尋（v1.89.67，Q5 A；v1.89.72 去前導 0）：輸入職編或姓名搜尋
 * （子字串、不分大小寫），先依角色過濾再依查詢過濾；查詢為空時回傳角色過濾後
 * 的全部候選人。職編比對時查詢與人員職編皆以 canonicalExpertStaffId 正規化，
 * 輸 0930462 找得到存檔的 930462。
 */
export function searchExpertCandidates(
  users: OrgUserInput[],
  query: string,
  role: string,
): OrgUserInput[] {
  const byRole = filterExpertCandidatesByRole(users, role);
  const needle = query.trim().toLowerCase();
  if (!needle) return byRole;
  const needleId = canonicalExpertStaffId(query);
  return byRole.filter(
    (user) =>
      canonicalExpertStaffId(user.staffId).toLowerCase().includes(needleId.toLowerCase()) ||
      user.staffId.toLowerCase().includes(needle) ||
      user.name.toLowerCase().includes(needle),
  );
}

/**
 * 審核流程關卡「負責人員」下拉選項（v1.89.72 補充定案）：
 * 來源必須是「組織與人員設定－角色－品管組角色清單，及職稱清單」，
 * 不寫死、不讀流程模板自己的維護區（v1.89.70 已拿掉）、不讀單位級角色。
 * - 角色：只取品管組層級（levelId "rl-qi"，或無層級資料時依名稱推導：
 *   含「委員會」開頭／含「單位」者排除，其餘歸品管組，與
 *   orgLevels.resolveRoleLevelId 的退回規則一致）；
 * - 職稱：職稱清單全列；
 * - 首位固定「專家」（專家不走此清單，見 ExpertPickField）。
 * 新增角色／職稱後，下拉隨清單一起變（呼叫端每次以 useOrgMeta 新值重算）。
 */
export function isQualityGroupRole(role: { name: string; levelId?: string }): boolean {
  const levelId = typeof role.levelId === "string" ? role.levelId : "";
  if (levelId === "rl-qi") return true;
  if (levelId === "rl-committee" || levelId === "rl-unit") return false;
  const name = (role.name ?? "").trim();
  if (name.startsWith("委員會")) return false;
  if (name.includes("單位")) return false;
  return name.length > 0;
}

export function buildFlowAssigneeOptions(
  roles: Array<{ name: string; levelId?: string }>,
  titles: Array<{ name: string }>,
): string[] {
  const out: string[] = ["專家"];
  for (const role of roles) {
    const name = (role.name ?? "").trim();
    if (name && isQualityGroupRole(role) && !out.includes(name)) out.push(name);
  }
  for (const title of titles) {
    const name = (title.name ?? "").trim();
    if (name && !out.includes(name)) out.push(name);
  }
  return out;
}

/** 某工作小組的組長（多位平行，Q3 B；任一位可接單）。 */
export function findWorkGroupLeaders(users: OrgUserInput[], workGroupId: string): OrgUserInput[] {
  return membersWithRole(users, workGroupId, ORG_ROLE_LEADER);
}

/** 某工作小組的組員（＝品管組審查員，多位）。 */
export function findWorkGroupMembers(users: OrgUserInput[], workGroupId: string): OrgUserInput[] {
  return membersWithRole(users, workGroupId, ORG_ROLE_REVIEWER);
}

/* ================= 角色 membership 異動（純函式，回新陣列） ================= */

/** 從 memberships 移除某人在某群組的某角色；該群組角色清空時整列移除。 */
export function removeRoleFromMembership(
  memberships: Membership[],
  groupId: string,
  role: string,
): Membership[] {
  const out: Membership[] = [];
  for (const m of memberships) {
    if (m.groupId !== groupId) {
      out.push({ groupId: m.groupId, roles: [...m.roles] });
      continue;
    }
    const roles = m.roles.filter((r) => r !== role);
    if (roles.length > 0) out.push({ groupId: m.groupId, roles });
  }
  return out;
}

/** 加入某人在某群組的某角色（沿用 mergeMembership，同群組合併、不產生第二列）。 */
export function addRoleToMembership(
  memberships: Membership[],
  groupId: string,
  role: string,
): Membership[] {
  return mergeMembership(memberships, groupId, [role]);
}

/**
 * Q1 A 召集人一位檢查：同一品管組已有召集人、且要加入的是另一人時，
 * 回傳取代提示（含現任者姓名／職編與原因），由 UI 先提示、確認後才執行取代；
 * 無現任召集人、或加入的就是現任者時直接通過（ok: true、existing 為空）。
 */
export function checkConvenerReplacement(
  users: OrgUserInput[],
  groupId: string,
  newStaffId: string,
): { ok: boolean; reason: string; existing: OrgUserInput[] } {
  const existing = findGroupConveners(users, groupId).filter(
    (u) => u.staffId !== newStaffId,
  );
  if (existing.length === 0) return { ok: true, reason: "", existing: [] };
  const names = existing.map((u) => `${u.name}（${u.staffId}）`).join("、");
  return {
    ok: false,
    reason:
      `此品管組已有召集人 ${names}（召集人只設一位，Q1 A）。` +
      `確認後將由新任召集人取代，現任召集人的「${ORG_ROLE_CONVENER}」角色會被移除（其餘角色不受影響）。`,
    existing,
  };
}

/* ================= 角色清單（Q11 B：一人多列） ================= */

export interface OrgRoleRow {
  /** 所屬品管組 id／名稱。 */
  groupId: string;
  groupName: string;
  /** 工作小組 id／名稱（品管組層級列為空字串）。 */
  workGroupId: string;
  workGroupName: string;
  unitCode: string;
  unitName: string;
  staffId: string;
  name: string;
  /** 職稱（取自人員 title，職稱主檔名稱；無則空字串）。 */
  title: string;
  /** 底層角色名（品管組召集人／副召集人／執行幹事／品管組組長／品管組審查員）。 */
  role: string;
  /** 顯示用角色名（v1.89.42：組長→品管組工作小組組長、審查員→品管組工作小組組員；其餘同角色名）。 */
  roleLabel: string;
}

/**
 * 角色清單列（Q11 B）：
 * - 品管組層級（幹部：召集人／副召集人／執行幹事等，見 isOfficerLevelRole）：
 *   品管組、單位、職編、姓名；
 * - 工作小組層級（組長／組員類，見 isWorkgroupLevelRole）：品管組、工作小組、單位、職編、姓名；
 * - 一人兼多組時一人多列（每小組一列，職編相同）。
 * 單位欄顯示人員所屬單位（unitCode），非小組單位（小組無自己的單位歸屬）。
 * v1.89.43 Q5：角色由管理者自行設定，不再只認已知五角——幹部／小組改以
 * scope＋層級分類篩選（自訂「品管組執行秘書」等亦列出；單位級角色不進品管組表）。
 * roleMeta 有值時以其 scope 為準，無則以名稱推導。停用者仍列出（既有指派的呈現，
 * 非新選取；新選取由 PersonPicker／handleAddRole／membersWithRole 擋）。
 */
export function buildOrgRoleRows(
  users: OrgUserInput[],
  groups: OrgGroupInput[],
  units: OrgUnitInput[],
  roleMeta?: RoleMetaMap,
): OrgRoleRow[] {
  const groupById = new Map(groups.map((g) => [g.id, g]));
  const unitByCode = new Map(units.map((u) => [u.code, u]));
  const rows: OrgRoleRow[] = [];
  for (const user of users) {
    for (const m of user.memberships) {
      const group = groupById.get(m.groupId);
      if (!group) continue;
      const unit = unitByCode.get(user.unitCode);
      for (const role of m.roles) {
        if (isWorkGroup(group)) {
          // 工作小組層級：組長／組員類角色（已知兩角或名稱含「組長」／「審查員」）
          if (!isWorkgroupLevelRole(role)) continue;
          const parent = groupById.get(group.parentGroupId ?? "");
          rows.push({
            groupId: parent?.id ?? "",
            groupName: parent?.name ?? "",
            workGroupId: group.id,
            workGroupName: group.name,
            unitCode: user.unitCode,
            unitName: unit?.name ?? user.unitCode,
            staffId: user.staffId,
            name: user.name,
            title: user.title ?? "",
            role,
            roleLabel: displayRoleName(role),
          });
        } else {
          // 品管組層級：幹部類角色（召集人／執行幹事／執行秘書類），且須為群組範圍；
          // 單位級角色（如單位召集人）不進品管組表。
          if (
            roleScopeOf(role, roleMeta) !== "group" ||
            !isOfficerLevelRole(role)
          )
            continue;
          rows.push({
            groupId: group.id,
            groupName: group.name,
            workGroupId: "",
            workGroupName: "",
            unitCode: user.unitCode,
            unitName: unit?.name ?? user.unitCode,
            staffId: user.staffId,
            name: user.name,
            title: user.title ?? "",
            role,
            roleLabel: role,
          });
        }
      }
    }
  }
  rows.sort(
    (a, b) =>
      a.groupName.localeCompare(b.groupName, "zh-Hant") ||
      a.workGroupName.localeCompare(b.workGroupName, "zh-Hant") ||
      (ORG_ROLE_ORDER[a.role] ?? 99) - (ORG_ROLE_ORDER[b.role] ?? 99) ||
      a.name.localeCompare(b.name, "zh-Hant"),
  );
  return rows;
}

/* ================= 呈報鏈（Q13 B） ================= */

/** 正規化呈報鏈：只留已知層級、去重、去空白；全空／無效時退回預設鏈。 */
export function normalizeReportChain(chain: unknown): string[] {
  if (!Array.isArray(chain)) return [...DEFAULT_REPORT_CHAIN];
  const out: string[] = [];
  for (const item of chain) {
    if (typeof item !== "string") continue;
    const level = item.trim();
    if (level && REPORT_CHAIN_LEVELS.includes(level) && !out.includes(level)) {
      out.push(level);
    }
  }
  return out.length > 0 ? out : [...DEFAULT_REPORT_CHAIN];
}

/**
 * 某組的生效呈報鏈：工作小組自訂鏈優先，其次品管組自訂鏈，未設用預設。
 * 未知層級一律忽略、不炸版。
 */
export function resolveReportChain(
  group: OrgGroupInput | undefined,
  workGroup?: OrgGroupInput | undefined,
): string[] {
  if (workGroup && Array.isArray(workGroup.reportChain) && workGroup.reportChain.length > 0) {
    return normalizeReportChain(workGroup.reportChain);
  }
  if (group && Array.isArray(group.reportChain) && group.reportChain.length > 0) {
    return normalizeReportChain(group.reportChain);
  }
  return [...DEFAULT_REPORT_CHAIN];
}

/** 呈報鏈檢核：至少一層、皆為已知層級、無重複。 */
export function validateReportChain(chain: string[]): { ok: boolean; reason: string } {
  if (chain.length === 0) return { ok: false, reason: "呈報鏈至少須保留一層。" };
  for (const level of chain) {
    if (!REPORT_CHAIN_LEVELS.includes(level)) {
      return { ok: false, reason: `不支援的呈報層級「${level}」。` };
    }
  }
  if (new Set(chain).size !== chain.length) {
    return { ok: false, reason: "呈報鏈不可重複同一層級。" };
  }
  return { ok: true, reason: "" };
}

/** 某呈報層級的負責人（組員／組長看工作小組；召集人看品管組；副主任看職稱）。 */
export function findHoldersForLevel(
  level: string,
  args: { groupId: string; workGroupId: string; users: OrgUserInput[] },
): OrgUserInput[] {
  const { groupId, workGroupId, users } = args;
  if (level === "組員") {
    return workGroupId ? findWorkGroupMembers(users, workGroupId) : [];
  }
  if (level === "組長") {
    return workGroupId ? findWorkGroupLeaders(users, workGroupId) : [];
  }
  if (level === ORG_ROLE_CONVENER) {
    return groupId ? findGroupConveners(users, groupId) : [];
  }
  if (level === "副主任") {
    return users.filter((u) => (u.title ?? "").includes("副主任"));
  }
  return [];
}

/**
 * 呈報上一層：依生效呈報鏈，找 currentLevel 的下一層負責人。
 * Q1 A「呈第一位」：回傳全部名單（all）與第一位（primary，名單順序第一位）；
 * 已在最後一層、或下一層無人時回 null（reason 說明原因）。
 * TODO(呈報鏈通知)：通知上一層（站內通知／Email）與逾期提醒本次不做，
 * 呈報鏈設定與找人邏輯已完整，通知待後續排程再接。
 */
export function nextEscalationTarget(
  chain: string[],
  currentLevel: string,
  args: { groupId: string; workGroupId: string; users: OrgUserInput[] },
): { level: string; primary: OrgUserInput | null; all: OrgUserInput[] } | null {
  const idx = chain.indexOf(currentLevel);
  if (idx === -1) return null;
  if (idx >= chain.length - 1) return null;
  const level = chain[idx + 1];
  const all = findHoldersForLevel(level, args);
  if (all.length === 0) return null;
  return { level, primary: all[0], all };
}

/* ================= 派工（Q10 A） ================= */

export interface ReviewAssignment {
  workGroupId: string;
  leaderId: string;
  memberId: string;
}

/**
 * Q10 A：組長指派一位組員（完成即結案，結案條件由呼叫端任務／文件流程判定）。
 * - 指派者須為該小組組長；被指派者須為該小組組員；一次只指派一位；
 * - Q4 C：同一人不得在同一案兼任組長與組員（指派自己、或被指派者同時是組長時擋下）。
 */
export function assignReviewerToMember(
  leaderId: string,
  memberId: string,
  workGroupId: string,
  users: OrgUserInput[],
): { ok: boolean; reason: string; assignment?: ReviewAssignment } {
  if (!leaderId.trim() || !memberId.trim()) {
    return { ok: false, reason: "請指定組長與組員。" };
  }
  if (!workGroupId.trim()) {
    return { ok: false, reason: "請指定工作小組。" };
  }
  const leaders = findWorkGroupLeaders(users, workGroupId);
  if (!leaders.some((u) => u.staffId === leaderId)) {
    return { ok: false, reason: "指派者不是此工作小組的組長。" };
  }
  const members = findWorkGroupMembers(users, workGroupId);
  if (!members.some((u) => u.staffId === memberId)) {
    return { ok: false, reason: "被指派者不是此工作小組的組員。" };
  }
  if (leaderId === memberId) {
    return { ok: false, reason: "同一人不得在同一案兼任組長與組員（Q4 C）。" };
  }
  if (leaders.some((u) => u.staffId === memberId)) {
    return { ok: false, reason: "被指派者同時是此工作小組的組長，同一案一人只能擔任一個角色（Q4 C）。" };
  }
  return { ok: true, reason: "", assignment: { workGroupId, leaderId, memberId } };
}

/* ================= 同一案一人一角（Q4 C） ================= */

/**
 * Q4 C：同一人在同一案中若同時符合兩個以上角色（例：既是該案組員又是該案組長），
 * 送審／指派時擋下並提示。兼任多組多職本身合法，只擋「同一案多角」。
 * rolesInCase：此人在此案中符合的角色名（例 ["品管組審查員", "品管組組長"]）。
 */
export function checkSingleRolePerCase(
  staffId: string,
  rolesInCase: string[],
): { ok: boolean; reason: string } {
  const distinct = [...new Set(rolesInCase.filter(Boolean))];
  if (distinct.length <= 1) return { ok: true, reason: "" };
  return {
    ok: false,
    reason: `同一人不得在同一案兼任多個角色（${staffId} 同時為${distinct.join("、")}，Q4 C）。`,
  };
}

/** 由 scope 名單算出某人在此案中符合的角色（供 canDecideStep 的 Q4 C 檢查用）。 */
export function caseRolesOf(
  staffId: string,
  scope: { reviewerIds?: string[]; leaderIds?: string[]; convenerIds?: string[]; viceConvenerIds?: string[] },
): string[] {
  const roles: string[] = [];
  if (scope.reviewerIds?.includes(staffId)) roles.push(ORG_ROLE_REVIEWER);
  if (scope.leaderIds?.includes(staffId)) roles.push(ORG_ROLE_LEADER);
  if (scope.convenerIds?.includes(staffId)) roles.push(ORG_ROLE_CONVENER);
  if (scope.viceConvenerIds?.includes(staffId)) roles.push(ORG_ROLE_VICE_CONVENER);
  return roles;
}

/* ================= 六關送審組別限定（Q9 B） ================= */

export interface ApprovalScope {
  /** 該案負責小組的組員職編（memberships 含品管組審查員且 groupId＝reviewWorkGroupId 者）。 */
  reviewerIds: string[];
  /** 該案負責小組的組長職編。 */
  leaderIds: string[];
  /** 該案負責品管組的召集人職編。 */
  convenerIds: string[];
  /** 該案負責品管組的副召集人職編（v4，Q10：行政鏈組員→組長→副召集人→召集人→公告）。 */
  viceConvenerIds: string[];
  /** 該案負責品管組的執行幹事職編（2026-12-06 預設承接人推導用）。 */
  officerIds: string[];
  /** 職稱／角色含「督導」者職編（全院，不限品管組；D6 預設值）。 */
  supervisorIds: string[];
  /** 職稱／角色含「副主任」者職編（全院，不限品管組；D6 預設值）。 */
  deputyDirectorIds: string[];
  /** 專家資格候選者職編（v3，Q1 A；見 findExpertCandidates，全院）。 */
  expertCandidateIds: string[];
}

/**
 * 由文件／指標的綁定欄位建六關送審 scope：
 * - 有綁定（reviewGroupId 或 reviewWorkGroupId 有值）時回 scope；
 * - 無綁定（舊檔兩欄皆空）時回 undefined，canDecideStep 維持現況（認角色名），以免舊案卡死。
 */
export function buildApprovalScope(
  binding: { reviewGroupId?: string; reviewWorkGroupId?: string },
  users: OrgUserInput[],
): ApprovalScope | undefined {
  const reviewGroupId = (binding.reviewGroupId ?? "").trim();
  const reviewWorkGroupId = (binding.reviewWorkGroupId ?? "").trim();
  if (!reviewGroupId && !reviewWorkGroupId) return undefined;
  return {
    reviewerIds: reviewWorkGroupId
      ? findWorkGroupMembers(users, reviewWorkGroupId).map((u) => u.staffId)
      : [],
    leaderIds: reviewWorkGroupId
      ? findWorkGroupLeaders(users, reviewWorkGroupId).map((u) => u.staffId)
      : [],
    convenerIds: reviewGroupId
      ? findGroupConveners(users, reviewGroupId).map((u) => u.staffId)
      : [],
    viceConvenerIds: reviewGroupId
      ? findGroupViceConveners(users, reviewGroupId).map((u) => u.staffId)
      : [],
    officerIds: reviewGroupId
      ? findGroupOfficers(users, reviewGroupId).map((u) => u.staffId)
      : [],
    supervisorIds: findSupervisors(users).map((u) => u.staffId),
    deputyDirectorIds: findDeputyDirectors(users).map((u) => u.staffId),
    expertCandidateIds: findExpertCandidates(users).map((u) => u.staffId),
  };
}

/* ================= 每關預設承接人（2026-12-06，D6／P2） ================= */

/**
 * 依組織即時推導每關的預設承接人（與 templateSteps 同順序對齊，
 * 供 buildApprovalSteps 的 derivedDefaults 用；模板預設值優先於此推導）。
 * 推導規則（D6 預設值，留待使用者覆核）：
 * - 審查員／組員審核：不推導（維持組長指派），留空；
 * - 專家：不推導（由送審人自選），留空；
 * - 督導：職稱／角色含「督導」者第一位，無人時留空待手動指定；
 * - 組長：負責小組組長名單第一位（v2 模板已無組長關，此分支只供 v1 模板
 *   與文件直審路徑使用；v2 的組長收案對象改由 buildApprovalScope 的 leaderIds 快照；
 *   v3 組長審核關亦由此推導）；
 * - 執行幹事：負責品管組執行幹事第一位；
 * - 品管組召集人：負責品管組召集人第一位；
 * - 副主任：職稱／角色含「副主任」者第一位，無人時留空待手動指定；
 * - 公告：負責品管組召集人第一位（公告由召集人執行，Q5 A）；
 * - 其他（舊專家關等）：不推導，留空。
 * users 為空陣列時無法推導，全留空（不擋建案，送關閘門亦不檢查，見 stepHasCandidate）。
 */
export function resolveStepAssigneeDefaults(
  templateSteps: Array<{ phase: string; role: string; enabled: boolean }>,
  args: {
    scope?: ApprovalScope;
    reviewGroupId?: string;
    reviewWorkGroupId?: string;
    users: OrgUserInput[];
    /** v4 Q11 A：申請人（有值時督導關改由同單位配對，見 findSupervisorForApplicant）。 */
    applicant?: { staffId: string; unitCode?: string; memberships: Membership[] };
  },
): Array<StepAssigneeDefault> {
  const { scope, reviewGroupId, users, applicant } = args;
  const byId = new Map(users.map((u) => [u.staffId, u]));
  const firstOf = (ids: string[]): OrgUserInput | null => {
    for (const id of ids) {
      const found = byId.get(id);
      if (found) return found;
    }
    return null;
  };
  const empty = { assigneeId: "", assigneeName: "" };
  const asDefault = (person: OrgUserInput | null): { assigneeId: string; assigneeName: string } =>
    person ? { assigneeId: person.staffId, assigneeName: person.name } : empty;
  return templateSteps.map((step) => {
    if (!step.enabled) return empty;
    switch (step.role) {
      case "審查員":
      case "組員審核":
      case "組員":
        // v1.89.70：組員關不推導（維持組長派工指派，派工關指定後才具名）。
        return empty;
      case "專家":
        return empty;
      case "督導":
        // v4 Q11 A：有申請人時同單位配對；無申請人（舊呼叫端）維持全院第一位。
        return asDefault(
          applicant
            ? findSupervisorForApplicant(applicant, users).supervisor
            : findSupervisors(users)[0] ?? null,
        );
      case "品管組副召集人":
        return asDefault(firstOf(scope?.viceConvenerIds ?? []));
      case "組長":
        return asDefault(firstOf(scope?.leaderIds ?? []));
      case "執行幹事": {
        const officers = reviewGroupId
          ? findGroupOfficers(users, reviewGroupId)
          : [];
        return asDefault(officers[0] ?? firstOf(scope?.officerIds ?? []) ?? null);
      }
      case "品管組召集人":
        return asDefault(firstOf(scope?.convenerIds ?? []));
      case "副主任":
        return asDefault(findDeputyDirectors(users)[0] ?? null);
      case "公告":
        return asDefault(firstOf(scope?.convenerIds ?? []));
      default:
        return empty;
    }
  });
}

/**
 * 某關是否已有確定的承接人（送關閘門用，D10／D11）：
 * - 有具名指派（assigneeId；院外專家為 assigneeExternal＋姓名，無職編）即確定；
 * - 無具名時，依現行 canDecideStep 資格邏輯判斷至少有一位候選人
 *   （scope 名單非空，或 users 中有人符合該關角色／職稱）；
 * - users 未傳或為空陣列時無法判斷，回 true（不擋，沿用舊案 grandfather 語義，
 *   避免人員載入失敗時整案卡死）；管理員可決定的身分不計入候選人
 *   （否則只要有管理員就永遠有候選人，閘門失去意義）。
 */
export function stepHasCandidate(
  step: { role: string; assigneeId?: string; assigneeName?: string; assigneeExternal?: boolean },
  scope?: ApprovalScope,
  users?: OrgUserInput[],
): boolean {
  if (step.assigneeId?.trim()) return true;
  // v1.89.48：院外專家無職編，但具名（assigneeExternal＋姓名）即視為已確定承接人。
  if (step.assigneeExternal && step.assigneeName?.trim()) return true;
  if (!users || users.length === 0) return true;
  const hasTitleOrRole = (needle: string): boolean =>
    users.some(
      (u) =>
        (u.title ?? "").includes(needle) ||
        u.memberships.some((m) => m.roles.includes(needle)),
    );
  switch (step.role) {
    case "審查員":
    case "組員審核":
    case "組員":
      // 組員審核只認具名指派（組長派工）；無 scope（舊案未綁定）時退回角色制。
      return scope ? false : hasTitleOrRole("品管組審查員") || hasTitleOrRole("審查員") || hasTitleOrRole("組員審核");
    case "組長":
      return scope ? scope.leaderIds.length > 0 : hasTitleOrRole("品管組組長") || hasTitleOrRole("組長");
    case "品管組召集人":
      return scope ? scope.convenerIds.length > 0 : hasTitleOrRole("品管組召集人");
    case "品管組副召集人":
      return scope
        ? (scope.viceConvenerIds?.length ?? 0) > 0
        : hasTitleOrRole("品管組副召集人") || hasTitleOrRole("副召集人");
    case "執行幹事":
      return (
        (scope?.officerIds?.length ?? 0) > 0 ||
        hasTitleOrRole("品管組執行幹事") ||
        hasTitleOrRole("執行幹事")
      );
    case "督導":
      return hasTitleOrRole("督導");
    case "副主任":
      return hasTitleOrRole("副主任");
    case "公告":
      // 公告由召集人執行（Q5 A）：scope 有召集人名單即確定，否則認召集人職稱／角色。
      return scope
        ? scope.convenerIds.length > 0
        : hasTitleOrRole("品管組召集人") || hasTitleOrRole("召集人");
    case "專家":
      // 專家只認具名指派（送審人自選；D10 覆蓋兩位專家關：第一位專家核准時，
      // 第二位專家須已具名，否則擋下）。院外專家無職編，具名即算已確定
      //（上方 assigneeExternal＋姓名分支已放行，走到此處即未具名）。
      return false;
    default:
      return hasTitleOrRole(step.role);
  }
}

/* ================= 負責審核組／小組自動帶入（Q8 B） ================= */

/**
 * 負責組別後半鏈（v2，Q4；純函式，與 documents.resolveResponsibleGroup 組合用）：
 * 文件本身綁定 ＞ 自動帶入 ＞ 留空不擋。
 * 完整優先順序：子類設定 ＞ 類別／預設設定（documents.resolveResponsibleGroup）
 * ＞ 文件本身綁定 ＞ autoReviewGroupForDoc 自動帶入 ＞ 留空。
 * UI 路用法：先以 resolveResponsibleGroup(settings, templateKey, docGroup) 解析；
 * 若回傳 source 為「文件綁定」且 docGroup 為空，改以本函式對 auto 結果取值，
 * 或直接把 auto 結果代入 docGroup 再呼叫 resolveResponsibleGroup。
 */
export function fallbackResponsibleGroup(
  docGroup: { reviewGroupId: string; reviewWorkGroupId: string },
  autoGroup: { reviewGroupId: string; reviewWorkGroupId: string },
): {
  reviewGroupId: string;
  reviewWorkGroupId: string;
  source: "文件綁定" | "自動帶入" | "未設定";
} {
  const docReviewGroupId = (docGroup.reviewGroupId ?? "").trim();
  if (docReviewGroupId) {
    return {
      reviewGroupId: docReviewGroupId,
      reviewWorkGroupId: (docGroup.reviewWorkGroupId ?? "").trim(),
      source: "文件綁定",
    };
  }
  const autoReviewGroupId = (autoGroup.reviewGroupId ?? "").trim();
  if (autoReviewGroupId) {
    return {
      reviewGroupId: autoReviewGroupId,
      reviewWorkGroupId: (autoGroup.reviewWorkGroupId ?? "").trim(),
      source: "自動帶入",
    };
  }
  return { reviewGroupId: "", reviewWorkGroupId: "", source: "未設定" };
}

/**
 * 自動帶入對照規則（可讀常數）：
 * - 文件：按類別找同名品管組；無同名組時退回擬定單位所屬品管組；皆無則留空、不擋。
 * - 指標：按所屬組別（groupId）直接帶入；工作小組不自動猜，留空（組長接單後再分）。
 * - 類別→品管組的例外對照（預設空物件＝一律同名；日後管理員有例外需求時在此加一筆即可）。
 * - v2 優先順序：本函式是負責組別解析的最後手段，只在子類／類別／預設設定
 *   與文件本身綁定皆無時才用（見 fallbackResponsibleGroup）。
 */
export const CATEGORY_GROUP_OVERRIDES: Record<string, string> = {};

export function autoReviewGroupForDoc(
  category: string,
  ownerUnit: string,
  groups: OrgGroupInput[],
  units: OrgUnitInput[],
): { reviewGroupId: string; reviewWorkGroupId: string; reason: string } {
  const topGroups = topLevelGroups(groups);
  const wantedName = CATEGORY_GROUP_OVERRIDES[category] ?? category.trim();
  const byName = wantedName
    ? topGroups.find((g) => g.name === wantedName)
    : undefined;
  if (byName) {
    return { reviewGroupId: byName.id, reviewWorkGroupId: "", reason: `類別「${category}」對應品管組「${byName.name}」。` };
  }
  const unitText = ownerUnit.trim();
  if (unitText) {
    const unit = units.find((u) => u.code === unitText || u.name === unitText);
    const groupId = unit?.groupId ?? "";
    const group = topGroups.find((g) => g.id === groupId);
    if (group) {
      return { reviewGroupId: group.id, reviewWorkGroupId: "", reason: `擬定單位「${unitText}」所屬品管組「${group.name}」。` };
    }
  }
  return { reviewGroupId: "", reviewWorkGroupId: "", reason: "無法對應品管組，留空（未設不擋）。" };
}

/** 指標：負責審核組＝所屬組別；工作小組留空（組長接單後再分）。 */
export function autoReviewGroupForIndicator(
  groupId: string,
): { reviewGroupId: string; reviewWorkGroupId: string } {
  return { reviewGroupId: groupId.trim(), reviewWorkGroupId: "" };
}

/* ================= 舊資料遷移建議（Q7 C） ================= */

export interface OrgMigrationSuggestion {
  groupId: string;
  groupName: string;
  conveners: OrgUserInput[];
  viceConveners: OrgUserInput[];
  officers: OrgUserInput[];
  /** 現有「品管組組長」角色、但未歸屬任何工作小組者（不自動指派到任一小組）。 */
  leadersWithoutWorkGroup: OrgUserInput[];
  /** 須管理員留意的提醒（例：召集人候選多位，請確認一位）。 */
  warnings: string[];
  /** 是否已確認生效。 */
  confirmed: boolean;
  confirmedBy: string;
  confirmedAt: string;
}

/**
 * Q7 C：系統依現有 memberships 算建議名單（純函式，不寫庫）。
 * 管理員須在組織架構頁逐組按「確認生效」才算生效；未確認前維持現況。
 */
export function suggestOrgMigration(
  users: OrgUserInput[],
  groups: OrgGroupInput[],
): OrgMigrationSuggestion[] {
  const workGroupIds = new Set(groups.filter(isWorkGroup).map((g) => g.id));
  return topLevelGroups(groups).map((group) => {
    const conveners = findGroupConveners(users, group.id);
    const viceConveners = findGroupViceConveners(users, group.id);
    const officers = findGroupOfficers(users, group.id);
    const leadersWithoutWorkGroup = users.filter((u) =>
      u.memberships.some(
        (m) =>
          m.groupId === group.id &&
          m.roles.includes(ORG_ROLE_LEADER) &&
          !u.memberships.some(
            (m2) => workGroupIds.has(m2.groupId) && m2.roles.includes(ORG_ROLE_LEADER),
          ),
      ),
    );
    const warnings: string[] = [];
    if (conveners.length > 1) {
      warnings.push(
        `召集人候選多位（${conveners.length} 位），召集人只設一位（Q1 A），確認時請選一位。`,
      );
    }
    if (conveners.length === 0) {
      warnings.push("尚無召集人候選人，請管理員補設。");
    }
    if (leadersWithoutWorkGroup.length > 0) {
      warnings.push(
        `${leadersWithoutWorkGroup.length} 位組長尚未歸屬工作小組，確認後請再指派到小組（不自動指派）。`,
      );
    }
    return {
      groupId: group.id,
      groupName: group.name,
      conveners,
      viceConveners,
      officers,
      leadersWithoutWorkGroup,
      warnings,
      confirmed: Boolean(group.orgMigrationConfirmedAt),
      confirmedBy: group.orgMigrationConfirmedBy ?? "",
      confirmedAt: group.orgMigrationConfirmedAt ?? "",
    };
  });
}

/**
 * Q7 C 確認生效（純函式，回傳更新後的群組紀錄；寫庫由呼叫端執行）。
 * 確認本身不改任何 memberships（建議名單本就來自現有 memberships），
 * 只標記該組已確認；未確認前維持現況，不自動全量寫入。
 */
export function confirmMigration(
  group: OrgGroupInput,
  actorId: string,
  nowISO: string = new Date().toISOString(),
): OrgGroupInput {
  return {
    ...group,
    orgMigrationConfirmedAt: nowISO,
    orgMigrationConfirmedBy: actorId,
  };
}

/**
 * 批次完成審閱執行資格（v1.89.70，Q13）：由品管組內「執行幹事級以上」
 * 人員執行——品管組執行幹事、品管組副召集人、品管組召集人（角色或職稱
 * 含該名者皆算），或系統管理員。組長／組員不可執行批次審閱。
 */
export function canBatchCompleteReview(actor: {
  isAdmin?: boolean;
  roles?: string[];
  title?: string;
}): boolean {
  if (actor.isAdmin) return true;
  const names = [...(actor.roles ?? []), actor.title ?? ""];
  return names.some((name) => {
    if (!name) return false;
    // 單位層級（單位召集人／單位執行幹事）非品管組層級，不算在內。
    if (name.includes("單位")) return false;
    return (
      name.includes("執行幹事") ||
      name.includes("副召集人") ||
      name.includes("召集人")
    );
  });
}
