/**
 * 專家自選一格（v1.89.67，Q5 A；文件／指標兩提案頁共用）：
 * 先選專家角色（醫療科主治醫師／教育部部定教職者／此領域照護護理師），
 * 再選系統內或系統外人員。
 * - 系統內：輸入職編或姓名搜尋，候選名單為該位資格池（第 1 位含主治醫師、
 *   第 2 位只列部定教職或 N4，見 findExpertCandidates）與角色的交集；
 *   改角色時若已選者不在新角色池內，清空已選者（避免送出時被解析擋下）。
 * - 系統外：輸入姓名（必填），資格／所屬單位選填；改角色時資格為空者
 *   依角色帶入預設值（主治醫師→主治醫師、照護護理師→N4，部定教職者留空自選）。
 * - 院外專家審查結果由申請人在提案時代填（一格一筆：通過／需修改＋代填意見；
 *   需修改者擋下送出，請先修正內容再提；系統內專家不填此筆）。
 *
 * 送出檢核不變（見 reviewCases.expertPicksValid／resolveExpertAssigneeDefaults）：
 * 系統內須在候選名單內，院外須填姓名，兩格不得重複。
 */
import { EXPERT_ROLES, searchExpertCandidates, type OrgUserInput } from "../lib/orgStructure";
import {
  EXTERNAL_EXPERT_QUALIFICATIONS,
  emptyExternalExpert,
  type ExpertPick,
} from "../lib/reviewCases";

export function ExpertPickField({
  label,
  pick,
  onChange,
  candidates,
  query,
  onQueryChange,
  proxyResult,
  onProxyResultChange,
}: {
  label: string;
  pick: ExpertPick;
  onChange: (pick: ExpertPick) => void;
  /** 該格的系統內候選池（已依第 1／2 位資格篩選、排除另一格已選者）。 */
  candidates: OrgUserInput[];
  /** 系統內搜尋字串（職編或姓名；由提案頁持有，開 Modal 時重置）。 */
  query: string;
  onQueryChange: (query: string) => void;
  /** 院外專家代填審查結果（系統內專家不填此筆，僅顯示用）。 */
  proxyResult: { result: "通過" | "需修改"; note: string };
  onProxyResultChange: (patch: Partial<{ result: "通過" | "需修改"; note: string }>) => void;
}) {
  const role = pick.role ?? "";
  const matches = searchExpertCandidates(candidates, query, role);

  const changeRole = (nextRole: string) => {
    if (pick.source === "internal") {
      const pool = searchExpertCandidates(candidates, "", nextRole);
      const staffId = pool.some((user) => user.staffId === pick.staffId) ? pick.staffId : "";
      onChange({ source: "internal", staffId, role: nextRole });
      return;
    }
    const preset =
      nextRole === "醫療科主治醫師"
        ? "主治醫師"
        : nextRole === "此領域照護護理師"
          ? "N4"
          : "";
    onChange({
      source: "external",
      role: nextRole,
      expert: {
        ...pick.expert,
        qualification: pick.expert.qualification || preset,
      },
    });
  };

  const changeSource = (source: "internal" | "external") => {
    if (source === "internal") {
      onChange({ source: "internal", staffId: "", role });
    } else {
      onChange({ source: "external", expert: emptyExternalExpert(), role });
    }
  };

  return (
    <div className="form-field">
      {label}（必填）
      <label className="form-field">
        專家角色（先選角色，再選系統內或系統外人員）
        <select
          className="text-input"
          value={role}
          onChange={(event) => changeRole(event.target.value)}
          aria-label={`${label}專家角色`}
        >
          <option value="">（請選擇專家角色）</option>
          {EXPERT_ROLES.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
      </label>
      {!role && (
        <p className="settings-note">請先選擇專家角色，再選系統內或系統外人員。</p>
      )}
      <div className="capa-action-bar">
        <button
          type="button"
          className={`button ${pick.source === "internal" ? "button-primary" : "button-secondary"}`}
          disabled={!role}
          title={!role ? "請先選擇專家角色" : undefined}
          onClick={() => changeSource("internal")}
        >
          系統內自選
        </button>
        <button
          type="button"
          className={`button ${pick.source === "external" ? "button-primary" : "button-secondary"}`}
          disabled={!role}
          title={!role ? "請先選擇專家角色" : undefined}
          onClick={() => changeSource("external")}
        >
          手填院外專家
        </button>
      </div>
      {role && pick.source === "internal" && (
        <>
          <input
            className="text-input"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="輸入職編或姓名搜尋"
            aria-label={`${label}搜尋`}
          />
          <select
            className="text-input"
            value={pick.staffId}
            onChange={(event) =>
              onChange({ source: "internal", staffId: event.target.value, role })
            }
            aria-label={label}
          >
            <option value="">（請選專家）</option>
            {matches.map((user) => (
              <option key={user.staffId} value={user.staffId}>
                {user.name}（{user.staffId}
                {user.title ? `・${user.title}` : ""}）
              </option>
            ))}
          </select>
          <p className="settings-note">
            {matches.length > 0
              ? `符合 ${matches.length} 位（${role}）。`
              : "此角色無符合的候選人，請改選其他角色或調整搜尋。"}
          </p>
        </>
      )}
      {role && pick.source === "external" && (
        <>
          <input
            className="text-input"
            value={pick.expert.name}
            onChange={(event) =>
              onChange({
                source: "external",
                role,
                expert: { ...pick.expert, name: event.target.value },
              })
            }
            placeholder="院外專家姓名（必填）"
            aria-label={`${label}姓名`}
          />
          <select
            className="text-input"
            value={pick.expert.qualification}
            onChange={(event) =>
              onChange({
                source: "external",
                role,
                expert: { ...pick.expert, qualification: event.target.value },
              })
            }
            aria-label={`${label}資格`}
          >
            <option value="">資格（選填）</option>
            {EXTERNAL_EXPERT_QUALIFICATIONS.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
          <input
            className="text-input"
            value={pick.expert.affiliation}
            onChange={(event) =>
              onChange({
                source: "external",
                role,
                expert: { ...pick.expert, affiliation: event.target.value },
              })
            }
            placeholder="所屬單位／機構（選填）"
            aria-label={`${label}所屬單位`}
          />
          {/* v1.89.63，Q3：院外專家審查結果由申請人在提案時代填。 */}
          <label className="form-field">
            院外專家審查結果（申請人代填）
            <select
              className="text-input"
              value={proxyResult.result}
              onChange={(event) =>
                onProxyResultChange({
                  result: event.target.value === "需修改" ? "需修改" : "通過",
                })
              }
              aria-label={`${label}審查結果`}
            >
              <option value="通過">通過</option>
              <option value="需修改">需修改（須先修正內容再提出）</option>
            </select>
            <input
              className="text-input"
              value={proxyResult.note}
              onChange={(event) => onProxyResultChange({ note: event.target.value })}
              placeholder="代填審查意見（選填，例：已審閱，通過）"
              aria-label={`${label}審查意見`}
            />
            <span className="settings-note">
              兩位皆為院外專家時，送出後直接送督導審查（跳過專家派送關）；有一位是系統內專家時，先由系統內專家審查再到督導。
            </span>
          </label>
        </>
      )}
    </div>
  );
}
