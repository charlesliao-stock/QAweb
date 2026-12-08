/**
 * 單位編輯獨立頁（v1.89.43，PageId "unit-edit"，由單位頁／品管組頁「編輯」跳轉進入）：
 * 上方為基本資料摘要＋「編輯單位資料」按鈕（v1.89.44 11 A：點開才顯示表單，
 * 表單與新增 Modal 共用 UnitBasicFormFields；單位護理長為唯讀自動帶出，
 * 非手動下拉），下方幹部／工作小組／人員三方塊直向排列，
 * 版式比照品管組頁（org-block 淡色方塊＋orgblock-head 標題列）。
 * 僅系統管理員可編輯（與成員子頁同一 gate；units／groups 寫入 rules 亦限幹事以上）。
 * 返回目的地：2026-12-07 返回規則——回上一層（單位頁）。
 */
import { useEffect, useState } from "react";
import { ChevronLeft } from "lucide-react";
import { EmptyState, PageHeading } from "../../../../components/ui";
import { unitHeadNurseNames } from "../../../../lib/orgStructure";
import {
  clearAllUnsavedPending,
  hasAnyUnsavedPending,
  unsavedPendingLeaveMessage,
} from "../../model/unifiedAdd";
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
    titles,
    isAdmin,
    unitError,
    unitSaving,
    handleUnitSave,
    setUnitView,
    openUnitEdit,
    loadUsers,
  } = ctx;

  // 人員清單是三方塊挑選的來源；管理員掛載時已預載，非管理員在此補載。
  useEffect(() => {
    if (users.length === 0) void loadUsers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const unit = units.find((u) => u.code === unitCode) ?? null;

  // v1.89.44 11 A：基本資料預設收合為摘要，點「編輯單位資料」才展開表單。
  const [basicFormOpen, setBasicFormOpen] = useState(false);
  // Q3 A：單位護理長由職稱含「護理長」者自動帶出（多位全列、零位「—」）。
  const headNurses = unit ? unitHeadNurseNames(users, titles, unit.code) : [];
  const groupNames = unit
    ? unit.groupNames.length > 0
      ? unit.groupNames.join("、")
      : "—"
    : "—";

  /** 展開表單：重新帶入最新單位資料並恢復 edit view（存檔後 unitView 回到
   * list，代號欄須維持不可變更；openUnitEdit 同時叫用 onOpenUnitEditPage，
   * 與目前頁面相同代號，不會重新掛載）。 */
  function openBasicForm() {
    openUnitEdit(unitCode);
    setBasicFormOpen(true);
  }

  /** 存檔成功才收合表單（失敗時 unitError 顯示、表單維持展開供修正）。 */
  async function saveBasicForm() {
    const ok = await handleUnitSave();
    if (ok) setBasicFormOpen(false);
  }

  // 離開編輯頁時清掉 edit view 狀態（下次進編輯由 openUnitEdit 重新帶入）。
  // v1.89.54 整合（Q2 A 遺留）：返回前檢查跨頁未儲存登記（B2 三方塊只在
  // 方塊頂顯示提醒，返回會讓暫存靜默丟失）；有未儲存就 confirm，放棄才
  // 清掉暫存並返回（基本資料表單草稿不在此登記範圍，維持原行為）。
  function handleBack() {
    if (hasAnyUnsavedPending()) {
      const msg = unsavedPendingLeaveMessage();
      if (msg && !window.confirm(msg)) return;
      clearAllUnsavedPending();
    }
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
              <p className="settings-note">
                單位代號：{unit.code}｜單位名稱：{unit.name}｜所屬品管組：
                {groupNames}｜單位護理長（自動帶出）：
                {headNurses.length > 0 ? headNurses.join("、") : "—"}
              </p>
              {!basicFormOpen ? (
                <div className="form-actions">
                  <button
                    type="button"
                    className="button button-outline"
                    onClick={openBasicForm}
                  >
                    編輯單位資料
                  </button>
                </div>
              ) : (
                <>
                  <p className="settings-note">單位代號不可變更（更名時代號不變）。</p>
                  {unitError && <div className="login-error">{unitError}</div>}
                  <UnitBasicFormFields ctx={ctx} />
                  <div className="form-actions">
                    <button
                      className="button button-primary"
                      disabled={unitSaving}
                      onClick={() => void saveBasicForm()}
                    >
                      {unitSaving ? "儲存中…" : "儲存修改"}
                    </button>
                    <button
                      className="button button-outline"
                      onClick={() => setBasicFormOpen(false)}
                    >
                      取消
                    </button>
                  </div>
                </>
              )}
            </div>
          </section>

          <UnitEditBlocks ctx={ctx} unitCode={unitCode} />
        </>
      )}
    </>
  );
}
