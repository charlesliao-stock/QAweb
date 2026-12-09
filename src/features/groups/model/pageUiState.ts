/**
 * 品管組五頁共用的畫面狀態快取（v1.89.43，Q5 A）：
 *
 * v1.89.43：五頁拆為獨立 PageId，切頁會卸載／重新掛載各頁元件，元件內的
 * useState（選中的品管組、人員篩選草稿／已套用篩選、單位關鍵字／品管組篩選、
 * 角色／職稱層級選取）會被重置。本模組以模組級物件保存這些狀態，切頁回來時各頁以此為
 * 初始值、異動時同步寫回，切頁即保留、不靠 App Shell 提升狀態。
 * v1.89.49：五頁合併回單一入口頁內五頁籤，殼常駐、切頁籤不再卸載；
 * 本模組責任改為「進出子頁保留」（進成員子頁／單位編輯頁會卸載整個殼，
 * 回來時以此為初始值），欄位不變。
 *
 * 只保存「切頁應保留」的瀏覽狀態（選中組、篩選條件）；表單草稿、
 * 勾選、編輯中狀態等操作中狀態不在此列，v1.89.49 起切頁籤後保留
 * （殼常駐、state 不重置），與結果分析一致。
 * 資料本身（群組／單位／人員清單）由各頁掛載時經共用快取載入，不在此保存。
 */

/** 人員頁七向篩選（品管組／工作小組／單位／角色／職稱／狀態／關鍵字）。 */
export interface PeopleFilter {
  groupId: string;
  workGroupId: string;
  unitCode: string;
  role: string;
  title: string;
  /** v1.89.72：進階層級篩選（""＝全部、"未填"＝未填者、"N"／"N1"／"N2"／"N3"／"N4"）。 */
  advancedLevel: string;
  /** v1.89.43：狀態篩選（""＝全部狀態、"在職"、"停用"）。 */
  status: string;
  keyword: string;
}

export const EMPTY_PEOPLE_FILTER: PeopleFilter = {
  groupId: "",
  workGroupId: "",
  unitCode: "",
  role: "",
  title: "",
  advancedLevel: "",
  status: "",
  keyword: "",
};

export interface GroupsPageUiState {
  /** 品管組頁左側選中的品管組 id（""＝尚未選取，掛載時自動選第一組）。 */
  selectedGroupId: string;
  /** 人員頁篩選草稿（改動不立即套用）與已套用篩選（按「搜尋」才更新）。 */
  peopleDraft: PeopleFilter;
  peopleApplied: PeopleFilter;
  /** 單位頁關鍵字篩選（名稱／代碼／護理長姓名，v1.89.44 14 B 取代類別篩選）。 */
  unitKeyword: string;
  /** 單位頁品管組篩選（""＝全部品管組，v1.89.44 14 B 取代類別篩選）。 */
  unitGroupFilter: string;
  /** 角色／職稱頁左側層級導覽選中的層級 id（v1.89.44 16 B）：
   * ""＝尚未選取（掛載時自動選第一個層級）；"__ungrouped__"＝未分層級。 */
  selectedRoleLevelId: string;
  selectedTitleLevelId: string;
}

/** 層級導覽「未分層級」列的選取值（與任何層級 id 不重疊）。 */
export const UNGROUPED_LEVEL_ID = "__ungrouped__";

export const groupsPageUiState: GroupsPageUiState = {
  selectedGroupId: "",
  peopleDraft: { ...EMPTY_PEOPLE_FILTER },
  peopleApplied: { ...EMPTY_PEOPLE_FILTER },
  unitKeyword: "",
  unitGroupFilter: "",
  selectedRoleLevelId: "",
  selectedTitleLevelId: "",
};
