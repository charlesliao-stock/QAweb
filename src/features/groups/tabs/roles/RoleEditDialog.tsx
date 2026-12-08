import { Modal, FormSelect } from "../../../../components/ui";
import type { GroupsCtx } from "../../hooks/useGroupsCtx";

// v1.89.54 D 件：建立流程統一——角色建立表單在 RolesTab.tsx 內嵌區塊，
// 本對話框只負責既有角色編輯；主按鈕一律「儲存」，未填時錯誤區明確指出
// 哪一欄未填；按「儲存」才寫入，成功才關閉、失敗留原地（寫入邏輯在 handleRoleRename）。
export function RoleEditDialog({ ctx }: { ctx: GroupsCtx }) {
  const { editingRole, setEditingRoleId, roleEditError, roleEditName, setRoleEditName, roleEditLevelId, setRoleEditLevelId, roleLevels, roleEditSaving, handleRoleRename } = ctx;

  return <>{editingRole && (
        <Modal
          title={`編輯角色「${editingRole.name}」`}
          note="角色以名稱唯一；改名會同步更新所有持有此角色的人員與權限範本。改層級影響範圍時權限範本一併遷移。身分由名稱關鍵字推導。跨設定請到權限管理。"
          onClose={() => setEditingRoleId("")}
        >
          {roleEditError && (
            <div className="login-error form-error-summary" role="alert">
              <b>請修正以下問題</b>
              <span>{roleEditError}</span>
            </div>
          )}
          <div className="form-field" style={{ maxWidth: 320 }}>
            <label className="field-label">角色名稱 *</label>
            <input
              className="text-input"
              aria-required="true"
              value={roleEditName}
              placeholder="輸入角色名稱"
              onChange={(event) => setRoleEditName(event.target.value)}
            />
          </div>
          <FormSelect label="層級" maxWidth={320} value={roleEditLevelId}
                onChange={(event) => setRoleEditLevelId(event.target.value)}>
                <option value="">— 未分層級 —</option>
                {roleLevels.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </FormSelect>
          <p className="settings-note">* 為必填欄位。</p>
          <div className="form-actions">
            <button
              className="button button-primary"
              disabled={roleEditSaving}
              onClick={handleRoleRename}
            >
              {roleEditSaving ? "儲存中…" : "儲存"}
            </button>
            <button
              className="button button-outline"
              onClick={() => setEditingRoleId("")}
            >
              取消
            </button>
          </div>
        </Modal>
      )}</>;
}
