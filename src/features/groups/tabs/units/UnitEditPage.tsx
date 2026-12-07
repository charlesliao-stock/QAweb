/**
 * 單位編輯獨立頁（v1.89.43，PageId "unit-edit"，由單位頁／品管組頁「編輯」跳轉進入）：
 * 上方為基本資料（代號／名稱／類別／所屬品管組／合併自舊單位，與新增 Modal
 * 共用 UnitBasicFormFields），下方幹部／工作小組／人員三方塊直向排列，
 * 版式比照品管組頁（org-block 淡色方塊＋orgblock-head 標題列）。
 * 僅系統管理員可編輯（與成員子頁同一 gate；units／groups 寫入 rules 亦限幹事以上）。
 * 返回目的地：2026-12-07 返回規則——回上一層（單位頁）。
 */
import { useEffect } from "react";
import { ChevronLeft } from "lucide-react";
import { EmptyState, PageHeading } from "../../../../components/ui";
import type { GroupsCtx } from "../../hooks/useGroupsCtx";
import { UnitBasicFormFields } from "./UnitFormTab";
import { UnitEditBlocks } from "./UnitEditBlocks";

export function UnitEditPage({
  ctx,
  unitCode,
  onBack,
}: {
  ctx: GroupsCtx;
  unitCode: string;
  onBack: () => void;
}) {
  const {
    units,
    users,
    isAdmin,
    unitError,
    unitSaving,
    handleUnitSave,
    setUnitView,
    loadUsers,
  } = ctx;

  // 人員清單是三方塊挑選的來源；管理員掛載時已預載，非管理員在此補載。
  useEffect(() => {
    if (users.length === 0) void loadUsers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const unit = units.find((u) => u.code === unitCode) ?? null;

  // 離開編輯頁時清掉 edit view 狀態（下次進編輯由 openUnitEdit 重新帶入）。
  function handleBack() {
    setUnitView({ kind: "list" });
    onBack();
  }

  return (
    <>
      <button
        type="button"
        className="button button-ghost button-sm"
        onClick={handleBack}
      >
        <ChevronLeft size={15} />
        返回單位管理
      </button>
      <PageHeading page="unit-edit" />
      {!isAdmin ? (
        <section className="panel">
          <div className="empty-state-block">
            <b>僅系統管理員可管理</b>
            <p>如需新增或異動，請聯絡系統管理員。</p>
          </div>
        </section>
      ) : !unit ? (
        <EmptyState
          title="找不到此單位"
          description="該單位可能已被刪除，請返回重新選擇。"
        />
      ) : (
        <>
          <section className="panel data-panel">
            <div className="panel-inset divided">
              <h3 className="master-group-head">
                基本資料（{unit.code} {unit.name}）
              </h3>
              <p className="settings-note">單位代號不可變更（更名時代號不變）。</p>
              {unitError && <div className="login-error">{unitError}</div>}
              <UnitBasicFormFields ctx={ctx} />
              <div className="form-actions">
                <button
                  className="button button-primary"
                  disabled={unitSaving}
                  onClick={handleUnitSave}
                >
                  {unitSaving ? "儲存中…" : "儲存修改"}
                </button>
                <button
                  className="button button-outline"
                  onClick={handleBack}
                >
                  取消
                </button>
              </div>
            </div>
          </section>

          <UnitEditBlocks ctx={ctx} unitCode={unitCode} />
        </>
      )}
    </>
  );
}
