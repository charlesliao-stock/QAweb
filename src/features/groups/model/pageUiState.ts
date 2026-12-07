/**
 * 品管組五頁共用的畫面狀態快取（v1.89.43，Q5 A）：
 *
 * 五頁拆為獨立 PageId 後，切頁會卸載／重新掛載各頁元件，元件內的
 * useState（選中的品管組、人員篩選草稿／已套用篩選、單位類別篩選）
 * 會被重置。本模組以模組級物件保存這些狀態，切頁回來時各頁以此為
 * 初始值、異動時同步寫回，切頁即保留、不靠 App Shell 提升狀態。
 *
 * 只保存「切頁應保留」的瀏覽狀態（選中組、篩選條件）；表單草稿、
 * 勾選、編輯中狀態等操作中狀態不在此列，切頁即丟棄。
 * 資料本身（群組／單位／人員清單）由各頁掛載時經共用快取載入，不在此保存。
 */

/** 人員頁七向篩選（品管組／工作小組／單位／角色／職稱／狀態／關鍵字）。 */
export interface PeopleFilter {
  groupId: string;
  workGroupId: string;
  unitCode: string;
  role: string;
  title: string;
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
  status: "",
  keyword: "",
};

export interface GroupsPageUiState {
  /** 品管組頁左側選中的品管組 id（""＝尚未選取，掛載時自動選第一組）。 */
  selectedGroupId: string;
  /** 人員頁篩選草稿（改動不立即套用）與已套用篩選（按「搜尋」才更新）。 */
  peopleDraft: PeopleFilter;
  peopleApplied: PeopleFilter;
  /** 單位頁類別篩選（""＝全部類別）。 */
  unitCatFilter: string;
}

export const groupsPageUiState: GroupsPageUiState = {
  selectedGroupId: "",
  peopleDraft: { ...EMPTY_PEOPLE_FILTER },
  peopleApplied: { ...EMPTY_PEOPLE_FILTER },
  unitCatFilter: "",
};
