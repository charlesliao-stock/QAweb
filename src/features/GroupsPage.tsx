import { useState } from "react";
import { ChevronLeft, RefreshCw } from "lucide-react";
import { EmptyState, PageHeading } from "../components/ui";
import type { PageId } from "../types";
import { displayRoleName } from "../lib/orgLevels";
import {
  clearAllUnsavedPending,
  hasAnyUnsavedPending,
  unsavedPendingLeaveMessage,
} from "./groups/model/unifiedAdd";
import type { GroupsPageProps, OrgTab } from "./groups/model/pageProps";
import { useGroupsCtx } from "./groups/hooks/useGroupsCtx";
import type { GroupsCtx } from "./groups/hooks/useGroupsCtx";
import { OrgStructureTab } from "./groups/tabs/OrgStructureTab";
import { UnitsTab } from "./groups/tabs/UnitsTab";
import { PeopleTab } from "./groups/tabs/PeopleTab";
import { RolesTab } from "./groups/tabs/RolesTab";
import { TitlesTab } from "./groups/tabs/TitlesTab";
import { UnitEditPage } from "./groups/tabs/units/UnitEditPage";
import { GroupFormTab } from "./groups/tabs/groups/GroupFormTab";
import { UnitFormTab } from "./groups/tabs/units/UnitFormTab";
import { TitleFormTab } from "./groups/tabs/titles/TitleFormTab";
import { UserFormTab } from "./groups/tabs/users/UserFormTab";
import { RoleEditDialog } from "./groups/tabs/roles/RoleEditDialog";
export { type OrgMemberTarget } from "./groups/model/types";
export type { OrgTab } from "./groups/model/pageProps";

// ================= 主頁 =================

/**
 * v1.28 階段 4：users 全量讀取走參考資料共用快取（getCachedRefCollection）。
 * v1.27.2 的 usersInflight（只去重、不留快取）由它取代：進行中去重＋命中後
 * 跨頁共用；自己寫入後由 db.ts 統一出口自動失效，存檔後的 loadUsers 會重查。
 *
 * v1.89.43（2026-12-07）：「品管組與人員」三頁籤制拆除，拆為五個獨立頁
 * （Q1–Q8，2026-12-07 Q1 A／Q2 A：側邊欄順序品管組、單位、人員、角色、職稱，
 * 段落標題「組織與人員管理」）：品管組（本頁，沿用 PageId groups）、人員（PeoplePage）、
 * 職稱（TitlesPage）、角色（RolesPage）、單位（UnitsPage）；側邊欄總入口
 * 「組織與人員管理」留作標題（見 App NAV_GROUPS）。五頁共用 useGroupsCtx
 * （不 fork 共用面板 renderRoleMemberPanel 等），切頁保留狀態見
 * model/pageUiState（Q5 A）。成員子頁（role-members 等）返回一律回上一層
 * （2026-12-07 返回規則，取代 Q4 B）：角色成員←角色頁、職稱成員←職稱頁、
 * 單位成員←單位頁、督導負責單位←職稱成員頁（parent 鏈）。
 *
 * v1.89.49（2026-12-08）：五個獨立頁合併回單一入口（PageId groups），頁內
 * 五個頁籤（比照結果分析頁內頁籤制：單一入口、頁內原生 <button> 頁籤、
 * .results-tabs 膠囊樣式、頂層 section state 存在父層 useState、子元件常駐
 * JSX 以條件渲染、無路由、無 URL 變化、單一 PageHeading）。側邊欄單一入口
 * 「組織與人員管理」（PageId groups）。PeoplePage／UnitsPage／RolesPage／
 * TitlesPage 四檔刪除（內容只剩 PageHeading＋XxxTab＋GroupsFormOverlays，
 * 功能全數移入本殼）。切頁籤保留狀態：瀏覽狀態靠 model/pageUiState 模組級
 * 快取（進出成員子頁／單位編輯頁仍會卸載整個殼，責任改為「進出子頁保留」），
 * 表單草稿／勾選等操作中狀態切頁籤後保留（現行切頁即丟棄，合併後變成切頁籤
 * 仍保留，與結果分析一致）。兩層導覽並存不合併：頂部頁籤切主頁，左側導覽
 * （品管組左組清單、角色／職稱層級導覽卡）維持切組／層級，實作與版式不動。
 * 五個頁籤全部顯示，不做權限條件渲染；寫入 gate 仍留在各 Tab 內部既有的
 * isAdmin 判斷。資料載入：殼掛載時一次載入全量主檔（管理員預載人員清單，
 * 非管理員維持各 Tab 內補載），不再按頁籤分段載入。
 */

/** 各頁共用的表單／對話框覆蓋層：依 ctx 內的 view 狀態顯示，平时不渲染內容。 */
export function GroupsFormOverlays({ ctx }: { ctx: GroupsCtx }) {
  return (
    <>
      <GroupFormTab ctx={ctx} />
      <UnitFormTab ctx={ctx} />
      <TitleFormTab ctx={ctx} />
      <UserFormTab ctx={ctx} />
      <RoleEditDialog ctx={ctx} />
    </>
  );
}

/** 頁籤順序：品管組、單位、人員、角色、職稱（沿用 v1.89.43 五頁順序）。 */
const ORG_TABS: [OrgTab, string][] = [
  ["groups", "品管組"],
  ["units", "單位"],
  ["people", "人員"],
  ["roles", "角色"],
  ["titles", "職稱"],
];

/** 各頁籤的麵包屑第三段與說明文字（沿用 v1.89.43 五頁的 PAGE_COPY 描述）。 */
const ORG_TAB_COPY: Record<OrgTab, { leaf: string; description: string }> = {
  groups: { leaf: "品管組", description: "維護品管組幹部、工作小組與所屬單位" },
  units: { leaf: "單位", description: "管理單位主檔，編輯單位幹部、工作小組及所屬人員" },
  people: { leaf: "人員", description: "維護人員主檔與在職狀態，資料與組織架構連動" },
  roles: { leaf: "角色", description: "依層級維護角色清單與成員" },
  titles: { leaf: "職稱", description: "依層級維護職稱、成員及其負責管理的下層單位" },
};

export function GroupsPage(props: GroupsPageProps) {
  // v1.89.49：頁內頁籤 state（比照 MyReviewPage 的 initialTab／onTabChange
  // 模式：initialTab 只在掛載時生效；頁內切換只改 tab、不換 key、不重掛，
  // 經 onTabChange 回寫 App；由成員子頁／單位編輯頁返回時 App 以 initialTab
  // 指定回到哪個頁籤，殼因 key 變化重新掛載而套用）。
  const [orgTab, setOrgTabState] = useState<OrgTab>(props.initialTab ?? "groups");
  // v1.89.54 整合（Q2 A 遺留）：切頁籤前檢查跨頁未儲存登記（OrgStructureTab
  // 只守得住品管組內切換，切頁籤會卸載整頁、暫存靜默丟失）；有未儲存就
  // confirm，放棄才清掉暫存並切換（儲存／放棄二選一，不靜默儲存）。
  const setOrgTab = (tab: OrgTab) => {
    if (tab !== orgTab && hasAnyUnsavedPending()) {
      const msg = unsavedPendingLeaveMessage();
      if (msg && !window.confirm(msg)) return;
      clearAllUnsavedPending();
    }
    setOrgTabState(tab);
    props.onTabChange?.(tab);
  };
  const ctx = useGroupsCtx({ ...props, orgTab });
  const { memberPage, managingRole, managingTitle, units, titles, titleUnitSupervisor, onOpenMemberPage, onBackToGroups, isAdmin, renderRoleMemberPanel, renderTitleMemberPanel, renderTitleUnitPanel, renderUnitMemberPanel, loadMaster, loadUsers, roleLevels, titleLevels } = ctx;

  // v1.89.43：單位編輯獨立頁（基本資料＋幹部／工作小組／人員三方塊直向排列，
  // 版式比照品管組頁；返回按 2026-12-07 返回規則回單位頁）。
  if (props.unitEditCode) {
    return (
      <UnitEditPage
        ctx={ctx}
        unitCode={props.unitEditCode}
        onBack={() => props.onCloseUnitEditPage?.()}
      />
    );
  }

  // v1.86.0：成員／單位管理獨立頁（App 以 PageId 切頁進入；只顯示該管理面板，不顯示頁籤與清單）
  if (memberPage) {
    const memberPageId: PageId =
      memberPage.kind === "role"
        ? "role-members"
        : memberPage.kind === "title"
          ? "title-members"
          : memberPage.kind === "title-units"
            ? "title-units"
            : "unit-members";
    const targetMissing =
      (memberPage.kind === "role" && !managingRole) ||
      (memberPage.kind === "title" && !managingTitle) ||
      (memberPage.kind === "unit" &&
        !units.some((u) => u.code === memberPage.id)) ||
      (memberPage.kind === "title-units" && !titleUnitSupervisor);
    // v1.87.0：下層頁返回上層頁（主任頁←副主任頁←督導頁←負責單位頁）
    const parentLabel = memberPage.parent
      ? memberPage.parent.kind === "title"
        ? titles.find((t) => t.id === memberPage.parent!.id)?.name ?? ""
        : ""
      : "";
    // v1.89.43：成員子頁標題為「層級」-「角色／職稱」-成員管理（未分層級者不帶層級段）；
    // 單位成員與督導負責單位沿用靜態頁首。
    const roleLevelName =
      memberPage.kind === "role" && managingRole
        ? roleLevels.find((l) => l.id === managingRole.levelId)?.name ?? ""
        : "";
    const titleLevelName =
      memberPage.kind === "title" && managingTitle
        ? titleLevels.find((l) => l.id === managingTitle.levelId)?.name ?? ""
        : "";
    const memberTitleOverride =
      memberPage.kind === "role" && managingRole
        ? `${roleLevelName ? `${roleLevelName} - ` : ""}${displayRoleName(managingRole.name)} - 成員管理`
        : memberPage.kind === "title" && managingTitle
          ? `${titleLevelName ? `${titleLevelName} - ` : ""}${managingTitle.name} - 成員管理`
          : undefined;
    // v1.89.43 返回規則：無 parent 時回上一層主頁（角色／職稱／單位頁）。
    const ownerBackLabel =
      memberPage.kind === "role"
        ? "返回角色管理"
        : memberPage.kind === "title"
          ? "返回職稱管理"
          : memberPage.kind === "unit"
            ? "返回單位管理"
            : "返回職稱管理";
    return (
      <>
        <button
          type="button"
          className="button button-ghost button-sm"
          onClick={() => {
            // v1.89.54 整合（Q2 A 遺留）：成員子頁頂部返回鈕前檢查跨頁未儲存
            // 登記（C 面板只守住面板內返回，此鈕在 GroupsPage 層級、原本直接
            // 返回）；有未儲存就 confirm，放棄才清掉暫存並返回。
            if (hasAnyUnsavedPending()) {
              const msg = unsavedPendingLeaveMessage();
              if (msg && !window.confirm(msg)) return;
              clearAllUnsavedPending();
            }
            if (memberPage.parent) onOpenMemberPage?.(memberPage.parent);
            else onBackToGroups?.();
          }}
        >
          <ChevronLeft size={15} />
          {memberPage.parent && parentLabel
            ? `返回「${parentLabel}」成員管理`
            : ownerBackLabel}
        </button>
        <PageHeading page={memberPageId} titleOverride={memberTitleOverride} />
        {!isAdmin ? (
          <section className="panel">
            <div className="empty-state-block">
              <b>僅系統管理員可管理</b>
              <p>如需新增或異動，請聯絡系統管理員。</p>
            </div>
          </section>
        ) : targetMissing ? (
          <EmptyState
            title="找不到此項目"
            description="該角色／職稱／品管組／單位可能已被刪除，請返回上一頁重新選擇。"
          />
        ) : memberPage.kind === "role" ? (
          renderRoleMemberPanel()
        ) : memberPage.kind === "title" ? (
          renderTitleMemberPanel()
        ) : memberPage.kind === "title-units" ? (
          renderTitleUnitPanel()
        ) : (
          renderUnitMemberPanel()
        )}
        {/* v1.89.43：成員子頁內的逐列「編輯」開人員編輯彈窗（UserFormTab），須掛覆蓋層。 */}
        <GroupsFormOverlays ctx={ctx} />
      </>
    );
  }

  return (
    <>
      <PageHeading
        page="groups"
        titleOverride="組織與人員設定"
        descriptionOverride={ORG_TAB_COPY[orgTab].description}
        breadcrumbLeaf={ORG_TAB_COPY[orgTab].leaf}
        action={
          <button
            type="button"
            className="button button-outline"
            onClick={() => {
              void loadMaster();
              void loadUsers();
            }}
          >
            <RefreshCw size={15} />
            重新整理
          </button>
        }
      />

      <div className="results-tabs" role="tablist" aria-label="組織與人員管理">
        {ORG_TABS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={orgTab === id}
            className={orgTab === id ? "active" : ""}
            onClick={() => setOrgTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {orgTab === "groups" && <OrgStructureTab ctx={ctx} />}
      {orgTab === "units" && <UnitsTab ctx={ctx} />}
      {orgTab === "people" && <PeopleTab ctx={ctx} />}
      {orgTab === "roles" && <RolesTab ctx={ctx} />}
      {orgTab === "titles" && <TitlesTab ctx={ctx} />}

      <GroupsFormOverlays ctx={ctx} />
    </>
  );
}
