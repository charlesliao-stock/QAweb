/**
 * 「單位」獨立頁（v1.89.43，拆自 BasicsTab 單位段；v1.89.44 14 B 示意圖定案）：
 * 單位主檔清單（名稱／代碼／所屬品管組／單位護理長／人數），可新增、編輯、刪除單位，
 * 人數可點進單位成員頁。同一單位可加入多個品管組（所屬單位在「品管組」頁的
 * 組織架構中勾選）；所屬品管組欄全部列出（Q8 A）。單位護理長由人員職稱
 * 含「護理長」者自動帶出（Q3 A：多位全列、零位顯示「—」）。
 * v1.89.44 14 B：單位列表拿掉「類別」欄與類別分組／篩選（類別資料欄位與表單／
 * 匯入保留，僅清單不再呈現），改為關鍵字（名稱／代碼／護理長姓名）＋品管組篩選，
 * 即改即篩；切頁保留篩選條件（見 model/pageUiState）。
 * v1.89.44 10 B：單位刪除改為有人時擋下（須先改派／移出人員），見 handleUnitDelete。
 */
import { useMemo, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { EmptyState, FormSelect, SectionTitle } from "../../../components/ui";
import { BatchImporter } from "../components/BatchImporter";
import { UNIT_HEADER, UNIT_SAMPLE } from "../importers/samples";
import { unitHeadNurseNames } from "../../../lib/orgStructure";
import type { GroupsCtx } from "../hooks/useGroupsCtx";
import { groupsPageUiState } from "../model/pageUiState";

export function UnitsTab({ ctx }: { ctx: GroupsCtx }) {
  const {
    isAdmin,
    onOpenMemberPage,
    units,
    users,
    titles,
    groups,
    openUnitCreate,
    openUnitEdit,
    handleUnitDelete,
    validateUnitRows,
    importUnitRows,
    loadMaster,
    onAction,
  } = ctx;

  // v1.89.44 14 B：關鍵字＋品管組篩選（即改即篩），以快取為初始值、異動寫回，切頁回來還在。
  const [unitKeyword, setUnitKeywordState] = useState(
    groupsPageUiState.unitKeyword,
  );
  const setUnitKeyword = (value: string) => {
    groupsPageUiState.unitKeyword = value;
    setUnitKeywordState(value);
  };
  const [unitGroupFilter, setUnitGroupFilterState] = useState(
    groupsPageUiState.unitGroupFilter,
  );
  const setUnitGroupFilter = (value: string) => {
    groupsPageUiState.unitGroupFilter = value;
    setUnitGroupFilterState(value);
  };

  const sortedUnits = [...units].sort((a, b) =>
    a.name.localeCompare(b.name, "zh-Hant"),
  );

  // v1.89.43 Q3 A：單位護理長（職稱含「護理長」者，多位全列、零位「—」）。
  const headNursesByUnit = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const u of sortedUnits) {
      map.set(u.code, unitHeadNurseNames(users, titles, u.code));
    }
    return map;
  }, [users, titles, sortedUnits]);

  // v1.89.44 14 B：關鍵字比對名稱／代碼／護理長姓名；品管組篩選比對所屬品管組（含多組）。
  const filteredUnits = useMemo(() => {
    const kw = unitKeyword.trim().toLowerCase();
    return sortedUnits.filter((u) => {
      if (unitGroupFilter && !u.groupIds.includes(unitGroupFilter))
        return false;
      if (!kw) return true;
      const headNurses = (headNursesByUnit.get(u.code) ?? []).join(" ");
      return (
        u.name.toLowerCase().includes(kw) ||
        u.code.toLowerCase().includes(kw) ||
        headNurses.toLowerCase().includes(kw)
      );
    });
  }, [sortedUnits, unitKeyword, unitGroupFilter, headNursesByUnit]);

  return (
    <section className="panel data-panel list-panel">
      <SectionTitle
        title="單位"
        note="單位主檔：同一單位可加入多個品管組（所屬單位在「品管組」頁的組織架構中勾選，所屬品管組欄全部列出）。單位護理長由該單位職稱為護理長的人員自動帶出（多位全列、零位顯示「—」）。單位人數為持有該單位代碼的人員數；點人數可查看該單位的人員（職編／人名／職稱）。單位尚有人員時無法刪除，請先將人員改派至其他單位。"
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
        <>
          <div className="master-unit-filter">
            <div className="form-field" style={{ maxWidth: 280 }}>
              <label className="field-label" htmlFor="unit-keyword">
                關鍵字
              </label>
              <input
                id="unit-keyword"
                className="text-input"
                type="search"
                value={unitKeyword}
                placeholder="搜尋單位名稱、代碼或護理長姓名"
                onChange={(event) => setUnitKeyword(event.target.value)}
                aria-label="依關鍵字篩選單位"
              />
            </div>
            <FormSelect
              label="品管組"
              maxWidth={280}
              value={unitGroupFilter}
              onChange={(event) => setUnitGroupFilter(event.target.value)}
              aria-label="依品管組篩選單位"
            >
              <option value="">全部品管組（{sortedUnits.length} 筆）</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </FormSelect>
          </div>
          {filteredUnits.length === 0 ? (
            <p className="settings-note">沒有符合篩選條件的單位。</p>
          ) : (
            <div className="table-scroll">
              <table className="permission-table">
                <thead>
                  <tr>
                    <th>單位名稱</th>
                    <th>單位代碼</th>
                    <th>所屬品管組</th>
                    <th>單位護理長</th>
                    <th>人數</th>
                    {isAdmin && <th>操作</th>}
                  </tr>
                </thead>
                <tbody>
                  {filteredUnits.map((row) => (
                    <tr key={row.code}>
                      <td>
                        <b>{row.name}</b>
                      </td>
                      <td>{row.code}</td>
                      <td>{row.groupNames.length > 0 ? row.groupNames.join("、") : "—"}</td>
                      <td>
                        {(headNursesByUnit.get(row.code) ?? []).length > 0
                          ? (headNursesByUnit.get(row.code) ?? []).join("、")
                          : "—"}
                      </td>
                      <td>
                        {isAdmin ? (
                          <button
                            type="button"
                            className="text-button"
                            title={`查看 ${row.name} 的人員`}
                            onClick={() =>
                              onOpenMemberPage?.({
                                kind: "unit",
                                id: row.code,
                              })
                            }
                          >
                            {row.memberCount === null
                              ? "—"
                              : `${row.memberCount} 人`}
                          </button>
                        ) : row.memberCount === null ? (
                          "—"
                        ) : (
                          `${row.memberCount} 人`
                        )}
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
        </>
      )}
    </section>
  );
}
