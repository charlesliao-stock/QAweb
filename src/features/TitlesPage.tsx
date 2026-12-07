import { RefreshCw } from "lucide-react";
import { PageHeading } from "../components/ui";
import type { GroupsPageProps } from "./groups/model/pageProps";
import { useGroupsCtx } from "./groups/hooks/useGroupsCtx";
import { TitlesTab } from "./groups/tabs/TitlesTab";
import { GroupsFormOverlays } from "./GroupsPage";

/**
 * 「職稱」獨立頁（v1.89.43，Q1–Q8）：
 * 拆自 BasicsTab 職稱段，掛 TitlesTab（職稱主檔清單，層級分組表＋人數）；
 * 與品管組頁共用 useGroupsCtx。
 */
export function TitlesPage(props: GroupsPageProps) {
  const ctx = useGroupsCtx(props);
  const { loadMaster, loadUsers } = ctx;

  return (
    <>
      <PageHeading
        page="titles"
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

      <TitlesTab ctx={ctx} />

      <GroupsFormOverlays ctx={ctx} />
    </>
  );
}
