/**
 * 「職稱」獨立頁（v1.89.43，拆自 BasicsTab 職稱段；v1.89.44 16 B 示意圖定案）：
 * 左側層級導覽卡（點選切換層級，含新增／上移／下移／編輯／刪除層級），
 * 右側為選中層級的職稱主檔清單（職稱／成員數／操作：上下移、編輯、成員管理、刪除），
 * 可新增職稱、管理成員或刪除職稱；
 * 職稱權限請到「組織與設定 → 權限管理」設定（按名稱共用）。
 * 層級沿用現行 titleLevels（R1 A）；刪除層級／職稱有項目／成員時擋下（4 A／R3／R4 A）；
 * 下層級由系統自動抓下一層（5 A／R6，現行為單位）。
 */
import { Plus } from "lucide-react";
import {
  EmptyState,
  ErrorState,
  LoadingState,
  SectionTitle,
} from "../../../components/ui";
import type { GroupsCtx } from "../hooks/useGroupsCtx";
import { UNGROUPED_LEVEL_ID } from "../model/pageUiState";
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
    renderLevelNav,
    selectedTitleLevelId,
    titleSections,
    renderTitleTable,
    titleLevels,
    openTitleCreate,
  } = ctx;

  // v1.89.44 16 B：右側只顯示左側導覽選中的層級（未分層級為 level null 的區段）。
  const selectedSection = titleSections.find((section) =>
    selectedTitleLevelId === UNGROUPED_LEVEL_ID
      ? section.level === null
      : section.level?.id === selectedTitleLevelId,
  );
  const selectedLevelName =
    selectedTitleLevelId === UNGROUPED_LEVEL_ID
      ? "未分層級"
      : (titleLevels.find((l) => l.id === selectedTitleLevelId)?.name ?? "");

  return (
    <div className="org-layout">
      <aside className="org-side panel" aria-label="職稱層級">
        {renderLevelNav("title")}
      </aside>
      <div className="org-detail">
        <section className="panel data-panel">
          <SectionTitle
            title={selectedLevelName ? `${selectedLevelName}｜職稱清單` : "職稱清單"}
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
          ) : !selectedSection ? (
            <p className="org-role-empty">此層級尚無職稱。</p>
          ) : (
            renderTitleTable(selectedSection.items)
          )}
        </section>
      </div>
    </div>
  );
}
