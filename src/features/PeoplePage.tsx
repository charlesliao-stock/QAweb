import { RefreshCw } from "lucide-react";
import { PageHeading } from "../components/ui";
import type { GroupsPageProps } from "./groups/model/pageProps";
import { useGroupsCtx } from "./groups/hooks/useGroupsCtx";
import { PeopleTab } from "./groups/tabs/PeopleTab";
import { GroupsFormOverlays } from "./GroupsPage";

/**
 * 「人員」獨立頁（v1.89.43，Q1–Q8）：
 * 拆自三頁籤制「人員」頁籤，掛 PeopleTab（全員清單與角色總覽，一人多列、
 * 六向篩選）；與品管組頁共用 useGroupsCtx，篩選條件切頁保留（Q5 A）。
 */
export function PeoplePage(props: GroupsPageProps) {
  const ctx = useGroupsCtx(props);
  const { loadMaster, loadUsers } = ctx;

  return (
    <>
      <PageHeading
        page="people"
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

      <PeopleTab ctx={ctx} />

      <GroupsFormOverlays ctx={ctx} />
    </>
  );
}
