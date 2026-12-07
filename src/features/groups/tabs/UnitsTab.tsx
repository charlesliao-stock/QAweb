/**
 * 「單位」獨立頁（v1.89.43，拆自 BasicsTab 單位段）：
 * 單位主檔清單（名稱／代碼／類別／所屬品管組／單位護理長／人數），可新增、編輯、刪除單位，
 * 人數可點進單位成員頁。同一單位可加入多個品管組（所屬單位在「品管組」頁的
 * 組織架構中勾選）；所屬品管組欄全部列出（Q8 A）。單位護理長由人員職稱
 * 含「護理長」者自動帶出（Q3 A：多位全列、零位顯示「—」）。
 * 類別篩選切頁保留（Q5 A，見 model/pageUiState）。
 */
import { useMemo, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { EmptyState, FormSelect, SectionTitle } from "../../../components/ui";
import { BatchImporter } from "../components/BatchImporter";
import { UNIT_HEADER, UNIT_SAMPLE } from "../importers/samples";
import { unitHeadNurseNames } from "../../../lib/orgStructure";
import type { GroupsCtx } from "../hooks/useGroupsCtx";
import { groupsPageUiState } from "../model/pageUiState";

const UNCATEGORIZED = "未分類";

export function UnitsTab({ ctx }: { ctx: GroupsCtx }) {
  const {
    isAdmin,
    onOpenMemberPage,
    units,
    users,
    titles,
    openUnitCreate,
    openUnitEdit,
    handleUnitDelete,
    validateUnitRows,
    importUnitRows,
    loadMaster,
    onAction,
  } = ctx;

  // v1.89.43 Q5 A：類別篩選以快取為初始值、異動寫回，切頁回來還在。
  const [unitCatFilter, setUnitCatFilterState] = useState(
    groupsPageUiState.unitCatFilter,
  );
  const setUnitCatFilter = (value: string) => {
    groupsPageUiState.unitCatFilter = value;
    setUnitCatFilterState(value);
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

  // 單位類別：現有類別（有值者，中文排序）＋未分類；篩選後再按類別分組（未分類一組在最後）。
  const unitCategories = useMemo(
    () =>
      Array.from(
        new Set(sortedUnits.map((u) => u.category).filter(Boolean)),
      ).sort((a, b) => a.localeCompare(b, "zh-Hant")),
    [sortedUnits],
  );
  const filteredUnits = useMemo(
    () =>
      unitCatFilter === ""
        ? sortedUnits
        : unitCatFilter === UNCATEGORIZED
          ? sortedUnits.filter((u) => !u.category)
          : sortedUnits.filter((u) => u.category === unitCatFilter),
    [sortedUnits, unitCatFilter],
  );
  const unitGroups = useMemo(() => {
    const map = new Map<string, typeof sortedUnits>();
    for (const u of filteredUnits) {
      const key = u.category || UNCATEGORIZED;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(u);
    }
    return [...map.entries()].sort(([a], [b]) =>
      a === UNCATEGORIZED
        ? 1
        : b === UNCATEGORIZED
          ? -1
          : a.localeCompare(b, "zh-Hant"),
    );
  }, [filteredUnits]);

  return (
    <section className="panel data-panel list-panel">
      <SectionTitle
        title="單位"
        note="單位主檔：同一單位可加入多個品管組（所屬單位在「品管組」頁的組織架構中勾選，所屬品管組欄全部列出）。單位護理長由該單位職稱為護理長的人員自動帶出（多位全列、零位顯示「—」）。單位人數為持有該單位代碼的人員數；點人數可查看該單位的人員（職編／人名／職稱）。刪除單位不擋刪，確認後該單位人員的單位變空白。"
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
            <FormSelect
              label="類別篩選"
              maxWidth={280}
              value={unitCatFilter}
              onChange={(event) => setUnitCatFilter(event.target.value)}
            >
              <option value="">全部類別（{sortedUnits.length} 筆）</option>
              {unitCategories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
              <option value={UNCATEGORIZED}>未分類</option>
            </FormSelect>
          </div>
          {filteredUnits.length === 0 ? (
            <p className="settings-note">沒有符合此類別的單位。</p>
          ) : (
            unitGroups.map(([cat, rows]) => (
              <div className="master-group" key={cat}>
                <h3 className="master-group-head">
                  {cat}（{rows.length}）
                </h3>
                <div className="table-scroll">
                  <table className="permission-table">
                    <thead>
                      <tr>
                        <th>單位名稱</th>
                        <th>單位代碼</th>
                        <th>類別</th>
                        <th>所屬品管組</th>
                        <th>單位護理長</th>
                        <th>人數</th>
                        {isAdmin && <th>操作</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => (
                        <tr key={row.code}>
                          <td>
                            <b>{row.name}</b>
                          </td>
                          <td>{row.code}</td>
                          <td>{row.category || "—"}</td>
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
              </div>
            ))
          )}
        </>
      )}
    </section>
  );
}
