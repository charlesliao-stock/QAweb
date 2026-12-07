import { ChevronLeft, RefreshCw } from "lucide-react";
import { EmptyState, PageHeading } from "../components/ui";
import type { PageId } from "../types";
import { displayRoleName } from "../lib/orgLevels";
import type { GroupsPageProps } from "./groups/model/pageProps";
import { useGroupsCtx } from "./groups/hooks/useGroupsCtx";
import type { GroupsCtx } from "./groups/hooks/useGroupsCtx";
import { OrgStructureTab } from "./groups/tabs/OrgStructureTab";
import { UnitEditPage } from "./groups/tabs/units/UnitEditPage";
import { GroupFormTab } from "./groups/tabs/groups/GroupFormTab";
import { UnitFormTab } from "./groups/tabs/units/UnitFormTab";
import { TitleFormTab } from "./groups/tabs/titles/TitleFormTab";
import { UserFormTab } from "./groups/tabs/users/UserFormTab";
import { RoleEditDialog } from "./groups/tabs/roles/RoleEditDialog";
export { type OrgMemberTarget } from "./groups/model/types";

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

export function GroupsPage(props: GroupsPageProps) {
  const ctx = useGroupsCtx(props);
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
          onClick={() =>
            memberPage.parent
              ? onOpenMemberPage?.(memberPage.parent)
              : onBackToGroups?.()
          }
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

      <OrgStructureTab ctx={ctx} />

      <GroupsFormOverlays ctx={ctx} />
    </>
  );
}
