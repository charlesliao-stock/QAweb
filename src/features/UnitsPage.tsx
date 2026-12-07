import { RefreshCw } from "lucide-react";
import { PageHeading } from "../components/ui";
import type { GroupsPageProps } from "./groups/model/pageProps";
import { useGroupsCtx } from "./groups/hooks/useGroupsCtx";
import { UnitsTab } from "./groups/tabs/UnitsTab";
import { GroupsFormOverlays } from "./GroupsPage";

/**
 * 「單位」獨立頁（v1.89.43，Q1–Q8）：
 * 拆自 BasicsTab 單位段，掛 UnitsTab（單位主檔清單）；與品管組頁共用
 * 同一份單位主檔（Q2 B），類別篩選切頁保留（Q5 A）。
 */
export function UnitsPage(props: GroupsPageProps) {
  const ctx = useGroupsCtx(props);
  const { loadMaster, loadUsers } = ctx;

  return (
    <>
      <PageHeading
        page="units"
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

      <UnitsTab ctx={ctx} />

      <GroupsFormOverlays ctx={ctx} />
    </>
  );
}
