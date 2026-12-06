import { ChevronLeft, RefreshCw } from "lucide-react";
import { EmptyState, PageHeading } from "../components/ui";
import type { PageId } from "../types";
import type { GroupsPageProps } from "./groups/model/pageProps";
import { useGroupsCtx } from "./groups/hooks/useGroupsCtx";
import { OrgStructureTab } from "./groups/tabs/OrgStructureTab";
import { PeopleTab } from "./groups/tabs/PeopleTab";
import { BasicsTab } from "./groups/tabs/BasicsTab";
import { GroupFormTab } from "./groups/tabs/groups/GroupFormTab";
import { UnitFormTab } from "./groups/tabs/units/UnitFormTab";
import { TitleFormTab } from "./groups/tabs/titles/TitleFormTab";
import { UserFormTab } from "./groups/tabs/users/UserFormTab";
import { RoleEditDialog } from "./groups/tabs/roles/RoleEditDialog";
export { type GroupsTab, type OrgMemberTarget } from "./groups/model/types";

// ================= 主頁 =================

/**
 * v1.28 階段 4：users 全量讀取走參考資料共用快取（getCachedRefCollection）。
 * v1.27.2 的 usersInflight（只去重、不留快取）由它取代：進行中去重＋命中後
 * 跨頁共用；自己寫入後由 db.ts 統一出口自動失效，存檔後的 loadUsers 會重查。
 *
 * 示意圖「品管組與人員」頁（2026-12-06）：上方有「品管組／人員／職稱・角色・單位」
 * 三個子頁籤，品管組頁籤即組織架構（左選組右詳情），人員頁籤為全員清單與角色總覽
 * （一人多列），職稱・角色・單位頁籤為三份基礎清單連同人數的維護入口。
 * v1.89.31：找回 v1.89.29 被刪的職稱／角色／單位清單入口與呈報鏈設定入口。
 */

export function GroupsPage(props: GroupsPageProps) {
  const ctx = useGroupsCtx(props);
  const { memberPage, managingRole, managingTitle, units, titles, titleUnitSupervisor, onOpenMemberPage, onBackToGroups, isAdmin, renderRoleMemberPanel, renderTitleMemberPanel, renderTitleUnitPanel, renderUnitMemberPanel, tab, setTab, loadMaster, loadUsers } = ctx;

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
            : "返回人員管理"}
        </button>
        <PageHeading page={memberPageId} />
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
            description="該角色／職稱／品管組／單位可能已被刪除，請返回人員管理重新選擇。"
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

      <div className="admin-tabs" role="tablist" aria-label="品管組與人員分類">
        <button
          role="tab"
          aria-selected={tab === "groups"}
          className={tab === "groups" ? "active" : ""}
          onClick={() => setTab("groups")}
        >
          品管組
        </button>
        <button
          role="tab"
          aria-selected={tab === "users"}
          className={tab === "users" ? "active" : ""}
          onClick={() => setTab("users")}
        >
          人員
        </button>
        <button
          role="tab"
          aria-selected={tab === "basics"}
          className={tab === "basics" ? "active" : ""}
          onClick={() => setTab("basics")}
        >
          職稱・角色・單位
        </button>
      </div>

      {tab === "groups" ? (
        <OrgStructureTab ctx={ctx} />
      ) : tab === "users" ? (
        <PeopleTab ctx={ctx} />
      ) : (
        <BasicsTab ctx={ctx} />
      )}

      <GroupFormTab ctx={ctx} />
      <UnitFormTab ctx={ctx} />
      <TitleFormTab ctx={ctx} />
      <UserFormTab ctx={ctx} />
      <RoleEditDialog ctx={ctx} />
    </>
  );
}
