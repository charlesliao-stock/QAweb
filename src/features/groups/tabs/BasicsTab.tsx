/**
 * 「職稱・角色・單位」頁籤（v1.89.31，找回 v1.89.29 被刪的基礎清單入口）：
 * 三份基礎清單（職稱、角色含審查員、單位）連同各自人數一併保留維護。
 * 職稱／角色表沿用既有的層級分組渲染（renderTitleTable／renderRoleTable），
 * 單位表沿用單位主檔（loadMaster）與既有增刪改入口；異動限系統管理員。
 */
import { Pencil, Plus, Trash2 } from "lucide-react";
import {
  EmptyState,
  ErrorState,
  FormSelect,
  LoadingState,
  SectionTitle,
} from "../../../components/ui";
import { BatchImporter } from "../components/BatchImporter";
import { UNIT_HEADER, UNIT_SAMPLE } from "../importers/samples";
import type { GroupsCtx } from "../hooks/useGroupsCtx";
import { TitleImportBar } from "./titles/TitleImportBar";
import { RoleImportBar } from "./roles/RoleImportBar";

export function BasicsTab({ ctx }: { ctx: GroupsCtx }) {
  const {
    isAdmin,
    onOpenMemberPage,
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
    units,
    openUnitCreate,
    openUnitEdit,
    handleUnitDelete,
    validateUnitRows,
    importUnitRows,
    loadMaster,
    onAction,
  } = ctx;

  const sortedUnits = [...units].sort((a, b) =>
    a.name.localeCompare(b.name, "zh-Hant"),
  );

  return (
    <>
      {/* ============ 職稱清單 ============ */}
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

      {/* ============ 角色清單（含審查員） ============ */}
      <section className="panel data-panel">
        <SectionTitle
          title="角色"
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
            <SectionTitle title="新增角色" note="新角色預設無權限，建立後請至權限管理設定權限。角色以名稱唯一；跨品管組／跨單位設定請到權限管理。" />
            {roleCreateError && (
              <div className="login-error">{roleCreateError}</div>
            )}
            <div className="form-field" style={{ maxWidth: 420 }}>
              <label className="field-label">角色名稱 *</label>
              <input
                className="text-input"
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
                {roleCreateSaving ? "建立中…" : "建立角色"}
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
        ) : (
          <>
            {renderLevelCreate("role")}
            {roleSections.map((section) => (
              <div
                className="level-section"
                key={section.level?.id ?? "ungrouped"}
              >
                {renderLevelHead(
                  "role",
                  section.level,
                  section.items.reduce(
                    (n, r) => n + (r.memberCount ?? 0),
                    0,
                  ),
                )}
                {renderRoleTable(section.items)}
              </div>
            ))}
          </>
        )}
      </section>

      {/* ============ 單位清單 ============ */}
      <section className="panel data-panel list-panel">
        <SectionTitle
          title="單位"
          note="單位主檔：同一單位可加入多個品管組（所屬單位在「品管組」頁籤的組織架構中勾選）。單位人數為持有該單位代碼的人員數。"
          action={
            isAdmin ? (
              <button
                type="button"
                className="button button-primary button-sm"
                onClick={openUnitCreate}
              >
                <Plus size={15} />
                新增單位
              </button>
            ) : undefined
          }
        />
        {isAdmin && (
          <div className="batch-toolbar">
            <BatchImporter
              sampleBaseName="單位範例"
              sampleRows={UNIT_SAMPLE}
              header={UNIT_HEADER}
              validateRows={validateUnitRows}
              importRows={importUnitRows}
              uploadLabel="匯入單位"
              onDone={() => loadMaster()}
              onAction={onAction}
            />
          </div>
        )}
        {sortedUnits.length === 0 ? (
          <EmptyState
            title="尚無單位"
            description="使用右上角「新增單位」或「匯入單位」建立單位。"
          />
        ) : (
          <div className="table-scroll">
            <table className="permission-table">
              <thead>
                <tr>
                  <th>單位名稱</th>
                  <th>單位代碼</th>
                  <th>所屬品管組</th>
                  <th>人數</th>
                  {isAdmin && <th>操作</th>}
                </tr>
              </thead>
              <tbody>
                {sortedUnits.map((row) => (
                  <tr key={row.code}>
                    <td>
                      <b>{row.name}</b>
                    </td>
                    <td>{row.code}</td>
                    <td>{row.groupName || "—"}</td>
                    <td>
                      {row.memberCount === null ? "—" : `${row.memberCount} 人`}
                    </td>
                    {isAdmin && (
                      <td>
                        <button
                          className="text-button"
                          onClick={() => openUnitEdit(row.code)}
                        >
                          <Pencil size={13} /> 編輯
                        </button>{" "}
                        <button
                          className="text-button"
                          onClick={() =>
                            onOpenMemberPage?.({ kind: "unit", id: row.code })
                          }
                        >
                          成員管理
                        </button>{" "}
                        <button
                          className="text-button"
                          onClick={() => handleUnitDelete(row.code)}
                        >
                          <Trash2 size={13} /> 刪除
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
