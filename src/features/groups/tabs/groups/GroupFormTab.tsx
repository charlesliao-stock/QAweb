import { Modal } from "../../../../components/ui";
import type { GroupsCtx } from "../../hooks/useGroupsCtx";

/**
 * 品管組建立／編輯表單（QI v1.89.54 D 件：建立流程統一）。
 * 統一規則：主按鈕一律「儲存」（儲存中「儲存中…」），副標題說明建立／編輯哪一項，
 * 「*」為必填欄位，未填時錯誤區明確指出哪一欄未填；按「儲存」才寫入，
 * 成功才關閉、失敗留原地顯示錯誤（寫入邏輯在 handleGroupSave）。
 */
export function GroupFormTab({ ctx }: { ctx: GroupsCtx }) {
  const { tab, groupView, isGroupEditing, setGroupView, groupError, groupForm, setGroupForm, groupSaving, handleGroupSave } = ctx;

  return <>{tab === "groups" && groupView.kind !== "list" && (
        <Modal
          title={isGroupEditing ? "編輯品管組" : "新增品管組"}
          note={isGroupEditing ? "編輯品管組：品管組名稱不可重複。" : "建立新的品管組：品管組名稱不可重複。"}
          onClose={() => setGroupView({ kind: "list" })}
        >
          {groupError && (
            <div className="login-error form-error-summary" role="alert">
              <b>請修正以下問題</b>
              <span>{groupError}</span>
            </div>
          )}
          <div className="form-grid">
            <div className="form-field">
              <label className="field-label">品管組名稱 *</label>
              <input
                className="text-input"
                aria-required="true"
                value={groupForm.name}
                placeholder="例如 病房組"
                onChange={(e) =>
                  setGroupForm({ name: e.target.value })
                }
              />
            </div>
          </div>
          <p className="settings-note">* 為必填欄位。</p>
          <div className="form-actions">
            <button
              className="button button-primary"
              disabled={groupSaving}
              onClick={handleGroupSave}
            >
              {groupSaving ? "儲存中…" : "儲存"}
            </button>
            <button
              className="button button-outline"
              onClick={() => setGroupView({ kind: "list" })}
            >
              取消
            </button>
          </div>
        </Modal>
      )}</>;
}
