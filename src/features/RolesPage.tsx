import { RefreshCw } from "lucide-react";
import { PageHeading } from "../components/ui";
import type { GroupsPageProps } from "./groups/model/pageProps";
import { useGroupsCtx } from "./groups/hooks/useGroupsCtx";
import { RolesTab } from "./groups/tabs/RolesTab";
import { GroupsFormOverlays } from "./GroupsPage";

/**
 * 「角色」獨立頁（v1.89.43，Q1–Q8）：
 * 拆自 BasicsTab 角色段，掛 RolesTab（角色主檔清單，層級分組表＋成員數）；
 * 與品管組頁共用 useGroupsCtx。
 */
export function RolesPage(props: GroupsPageProps) {
  const ctx = useGroupsCtx(props);
  const { loadMaster, loadUsers } = ctx;

  return (
    <>
      <PageHeading
        page="roles"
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

      <RolesTab ctx={ctx} />

      <GroupsFormOverlays ctx={ctx} />
    </>
  );
}
