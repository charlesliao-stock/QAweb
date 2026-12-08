import { Modal, FormSelect } from "../../../../components/ui";
import { unitHeadNurseNames } from "../../../../lib/orgStructure";
import type { GroupsCtx } from "../../hooks/useGroupsCtx";

/**
 * 單位基本資料欄位（新增 Modal 與單位編輯獨立頁共用，不另 fork 一份）：
 * 代號、名稱、類別、所屬品管組（單選，主要所屬）、合併自舊單位。
 * 編輯時單位代號不可變更（unitView.kind === "edit" 時欄位 disabled）。
 */
export function UnitBasicFormFields({ ctx }: { ctx: GroupsCtx }) {
  const { isUnitEditing, unitForm, setUnitForm, groups, units, users, titles } = ctx;
  // v1.89.44 11 A（Q3 A）：單位護理長由職稱含「護理長」者自動帶出，不做手動下拉；
  // 編輯時以唯讀欄位顯示（多位全列、零位「—」），請到「人員」頁調整職稱。
  const headNurses = isUnitEditing
    ? unitHeadNurseNames(users, titles, unitForm.code)
    : [];

  return (
    <div className="form-grid">
      <div className="form-field">
        <label className="field-label">單位代號 *</label>
        <input
          className="text-input"
          aria-required="true"
          value={unitForm.code}
          disabled={isUnitEditing}
          placeholder="例如 9A"
          onChange={(e) =>
            setUnitForm((prev) => ({ ...prev, code: e.target.value }))
          }
        />
      </div>
      <div className="form-field">
        <label className="field-label">單位名稱 *</label>
        <input
          className="text-input"
          aria-required="true"
          value={unitForm.name}
          placeholder="例如 9A病房"
          onChange={(e) =>
            setUnitForm((prev) => ({ ...prev, name: e.target.value }))
          }
        />
      </div>
      <div className="form-field">
        <label className="field-label" htmlFor="unit-category">類別</label>
        <input
          id="unit-category"
          className="text-input"
          value={unitForm.category}
          placeholder="例如 病房（空白＝未分類）"
          list="unit-category-list"
          onChange={(e) =>
            setUnitForm((prev) => ({ ...prev, category: e.target.value }))
          }
        />
        <datalist id="unit-category-list">
          {Array.from(new Set(units.map((u) => u.category).filter(Boolean)))
            .sort((a, b) => a.localeCompare(b, "zh-Hant"))
            .map((c) => (
              <option key={c} value={c} />
            ))}
        </datalist>
        <p className="settings-note">單位可收攏進類別，僅供分類參考（v1.89.44 起單位清單不再按類別分組／篩選）。</p>
      </div>
      <FormSelect label="所屬品管組" value={unitForm.groupId}
            onChange={(e) =>
              setUnitForm((prev) => ({ ...prev, groupId: e.target.value }))
            }>
            <option value="">— 未分類 —</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </FormSelect>
      {isUnitEditing && (
        <div className="form-field">
          <label className="field-label">單位護理長（自動帶出）</label>
          <input
            className="text-input"
            value={headNurses.length > 0 ? headNurses.join("、") : "—"}
            disabled
            aria-label="單位護理長（自動帶出，不可手動更改）"
            readOnly
          />
          <p className="settings-note">由該單位職稱為護理長的人員自動帶出；請到「人員」頁調整職稱。</p>
        </div>
      )}
      <div className="form-field">
        <label className="field-label" htmlFor="merged-from-units">合併自舊單位（可複選）</label>
        <select
          id="merged-from-units"
          className="text-input"
          multiple
          size={Math.min(5, Math.max(3, units.length))}
          value={unitForm.mergedFromUnitCodes}
          onChange={(event) => setUnitForm((prev) => ({
            ...prev,
            mergedFromUnitCodes: Array.from(event.target.selectedOptions, (option) => option.value),
          }))}
        >
          {units.filter((candidate) => candidate.code !== unitForm.code && (
            unitForm.mergedFromUnitCodes.includes(candidate.code) ||
            !units.some((other) => other.code !== unitForm.code && other.mergedFromUnitCodes.includes(candidate.code))
          )).map((candidate) => (
            <option key={candidate.code} value={candidate.code}>{candidate.name}（{candidate.code}）</option>
          ))}
        </select>
        <p className="settings-note">選取後，新單位護理長可在分析中查看合併前歷史資料；不會授予個人明細下鑽權限。</p>
      </div>
    </div>
  );
}

// 2026-12-06：單位管理併入組織架構「所屬單位」，表單不再只限「單位」頁籤，
// 在組織架構頁按「新增單位」／單位矩陣「編輯」時同樣彈出。
// v1.89.43：單位「編輯」改跳獨立頁（unit-edit PageId），此 Modal 只剩「新增單位」用。
// v1.89.54 D 件：建立流程統一——主按鈕一律「儲存」，副標題說明建立哪一項，
// 「*」為必填欄位，未填時錯誤區明確指出哪一欄未填；按「儲存」才寫入，
// 成功才關閉、失敗留原地顯示錯誤（寫入邏輯在 handleUnitSave）。
export function UnitFormTab({ ctx }: { ctx: GroupsCtx }) {
  const { unitView, unitError, setUnitView, unitSaving, handleUnitSave } = ctx;

  return <>{unitView.kind === "create" && (
        <Modal
          title="新增單位"
          note="建立新的單位：單位代號與單位名稱為必填；代號建立後不可變更。"
          onClose={() => setUnitView({ kind: "list" })}
        >
          {unitError && (
            <div className="login-error form-error-summary" role="alert">
              <b>請修正以下問題</b>
              <span>{unitError}</span>
            </div>
          )}
          <UnitBasicFormFields ctx={ctx} />
          <p className="settings-note">* 為必填欄位。</p>
          <div className="form-actions">
            <button
              className="button button-primary"
              disabled={unitSaving}
              onClick={handleUnitSave}
            >
              {unitSaving ? "儲存中…" : "儲存"}
            </button>
            <button
              className="button button-outline"
              onClick={() => setUnitView({ kind: "list" })}
            >
              取消
            </button>
          </div>
        </Modal>
      )}</>;
}
