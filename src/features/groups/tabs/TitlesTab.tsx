/**
 * 「職稱」獨立頁（v1.89.43，拆自 BasicsTab 職稱段）：
 * 職稱主檔清單（層級分組表＋人數），可新增職稱、管理成員或刪除職稱；
 * 職稱權限請到「組織與設定 → 權限管理」設定（按名稱共用）。
 * 拆頁前左邊三方塊切換已移除，本頁只顯示職稱清單。
 */
import { Plus } from "lucide-react";
import {
  EmptyState,
  ErrorState,
  LoadingState,
  SectionTitle,
} from "../../../components/ui";
import type { GroupsCtx } from "../hooks/useGroupsCtx";
import { TitleImportBar } from "./titles/TitleImportBar";

export function TitlesTab({ ctx }: { ctx: GroupsCtx }) {
  const {
    isAdmin,
    titles,
    titlesLoading,
    levelsLoading,
    titlesLoadError,
    levelsLoadError,
    loadTitles,
    loadLevels,
    renderLevelCreate,
    titleSections,
    renderLevelHead,
    renderTitleTable,
    openTitleCreate,
  } = ctx;

  return (
    <section className="panel data-panel">
      <SectionTitle
        title="職稱"
        note="職稱以名稱唯一；可在此新增職稱、管理成員或刪除職稱。職稱權限請到「組織與設定 → 權限管理」設定（按名稱共用）。"
        action={
          isAdmin ? (
            <button
              type="button"
              className="button button-primary button-sm"
              onClick={openTitleCreate}
            >
              <Plus size={15} />
              新增職稱
            </button>
          ) : undefined
        }
      />
      <TitleImportBar ctx={ctx} />
      {titlesLoading || levelsLoading ? (
        <LoadingState label="職稱與層級資料載入中…" />
      ) : titlesLoadError || levelsLoadError ? (
        <ErrorState
          title="職稱資料載入失敗"
          description={titlesLoadError || levelsLoadError}
          onRetry={() => {
            void Promise.all([loadTitles(), loadLevels()]);
          }}
        />
      ) : titles.length === 0 ? (
        <EmptyState
          title="尚無職稱"
          description="使用右上角「新增職稱」或「批次上傳」建立職稱。"
        />
      ) : (
        <>
          {renderLevelCreate("title")}
          {titleSections.map((section) => (
            <div
              className="level-section"
              key={section.level?.id ?? "ungrouped"}
            >
              {renderLevelHead(
                "title",
                section.level,
                section.items.reduce(
                  (n, r) => n + (r.userCount ?? 0),
                  0,
                ),
              )}
              {renderTitleTable(section.items)}
            </div>
          ))}
        </>
      )}
    </section>
  );
}
