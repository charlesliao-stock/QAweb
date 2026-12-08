/**
 * 「角色」獨立頁（v1.89.43，拆自 BasicsTab 角色段；v1.89.44 16 B 示意圖定案）：
 * 左側層級導覽卡（點選切換層級，含新增／上移／下移／編輯／刪除層級），
 * 右側為選中層級的角色主檔清單（角色名稱／成員數／操作：上下移、編輯、成員管理、刪除），
 * 可新增角色、管理成員或刪除角色；
 * 角色權限請到「組織與設定 → 權限管理」設定（按名稱共用）。
 * 層級沿用現行 roleLevels（R1 A）；刪除層級／角色有項目／成員時擋下（4 A／R3／R4 A）。
 */
import { Plus } from "lucide-react";
import {
  EmptyState,
  ErrorState,
  FormSelect,
  LoadingState,
  SectionTitle,
} from "../../../components/ui";
import type { GroupsCtx } from "../hooks/useGroupsCtx";
import { UNGROUPED_LEVEL_ID } from "../model/pageUiState";
import { RoleImportBar } from "./roles/RoleImportBar";

export function RolesTab({ ctx }: { ctx: GroupsCtx }) {
  const {
    isAdmin,
    levelsLoading,
    levelsLoadError,
    loadLevels,
    renderLevelNav,
    selectedRoleLevelId,
    rolesLoading,
    rolesLoadError,
    loadRoles,
    roleSections,
    renderRoleTable,
    roleRows,
    roleCreateOpen,
    setRoleCreateOpen,
    setRoleCreateError,
    setNewRoleName,
    newRoleName,
    newRoleLevelId,
    setNewRoleLevelId,
    roleLevels,
    roleCreateError,
    roleCreateSaving,
    handleRoleCreate,
  } = ctx;

  // v1.89.44 16 B：右側只顯示左側導覽選中的層級（未分層級為 level null 的區段）。
  const selectedSection = roleSections.find((section) =>
    selectedRoleLevelId === UNGROUPED_LEVEL_ID
      ? section.level === null
      : section.level?.id === selectedRoleLevelId,
  );
  const selectedLevelName =
    selectedRoleLevelId === UNGROUPED_LEVEL_ID
      ? "未分層級"
      : (roleLevels.find((l) => l.id === selectedRoleLevelId)?.name ?? "");

  return (
    <div className="org-layout">
      <aside className="org-side panel" aria-label="角色層級">
        {renderLevelNav("role")}
      </aside>
      <div className="org-detail">
        <section className="panel data-panel">
          <SectionTitle
            title={selectedLevelName ? `${selectedLevelName}｜角色清單` : "角色清單"}
            note="角色以名稱唯一；可在此新增角色、管理成員或刪除角色。成員管理與刪除限系統管理員。角色權限請到「組織與設定 → 權限管理」設定（按名稱共用）。"
            action={
              isAdmin && !roleCreateOpen ? (
                <button
                  type="button"
                  className="button button-primary button-sm"
                  onClick={() => {
                    setNewRoleName("");
                    setRoleCreateError("");
                    setRoleCreateOpen(true);
                  }}
                >
                  <Plus size={15} />
                  新增角色
                </button>
              ) : undefined
            }
          />
          <RoleImportBar ctx={ctx} />
          {!isAdmin ? (
            <div className="empty-state-block">
              <b>僅系統管理員可建立或管理角色</b>
              <p>如需新增或異動角色成員，請聯絡系統管理員。</p>
            </div>
          ) : roleCreateOpen ? (
            <>
              <SectionTitle title="新增角色" note="建立新的角色：新角色預設無權限，建立後請至權限管理設定權限。角色以名稱唯一；跨品管組／跨單位設定請到權限管理。* 為必填欄位。" />
              {roleCreateError && (
                <div className="login-error form-error-summary" role="alert">
                  <b>請修正以下問題</b>
                  <span>{roleCreateError}</span>
                </div>
              )}
              <div className="form-field" style={{ maxWidth: 420 }}>
                <label className="field-label">角色名稱 *</label>
                <input
                  className="text-input"
                  aria-required="true"
                  value={newRoleName}
                  placeholder="輸入角色名稱"
                  onChange={(event) => setNewRoleName(event.target.value)}
                />
                <p className="settings-note">
                  身分（審查員／召集人／執行幹事）由名稱關鍵字推導，範圍由層級決定。
                </p>
              </div>
              <FormSelect
                label="層級"
                maxWidth={420}
                value={newRoleLevelId}
                onChange={(event) => setNewRoleLevelId(event.target.value)}
              >
                <option value="">— 未分層級 —</option>
                {roleLevels.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </FormSelect>
              <div className="form-actions">
                <button
                  className="button button-primary"
                  disabled={roleCreateSaving}
                  onClick={handleRoleCreate}
                >
                  {roleCreateSaving ? "儲存中…" : "儲存"}
                </button>
                <button
                  className="button button-outline"
                  onClick={() => setRoleCreateOpen(false)}
                >
                  取消
                </button>
              </div>
            </>
          ) : rolesLoading || levelsLoading ? (
            <LoadingState label="角色與層級資料載入中…" />
          ) : rolesLoadError || levelsLoadError ? (
            <ErrorState
              title="角色資料載入失敗"
              description={rolesLoadError || levelsLoadError}
              onRetry={() => {
                void Promise.all([loadRoles(), loadLevels()]);
              }}
            />
          ) : roleRows.length === 0 ? (
            <EmptyState
              title="尚無角色"
              description="使用右上角「新增角色」或「批次上傳」建立角色。"
            />
          ) : !selectedSection ? (
            <p className="org-role-empty">此層級尚無角色。</p>
          ) : (
            renderRoleTable(selectedSection.items)
          )}
        </section>
      </div>
    </div>
  );
}
