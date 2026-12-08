/**
 * 切換身分、模擬系統操作（v1.89.53，DEV-ONLY 開發階段測試功能）。
 *
 * 入口：側邊欄底部管理者名字下方（App.tsx Sidebar 內的
 * ImpersonationSidebarEntry）；點「切換身分」開彈窗選人。
 * 正式全院上線前整塊移除，見 src/lib/impersonation.ts 開頭的移除方式。
 */
import { useCallback, useEffect, useState } from "react";
import { Repeat, RotateCcw } from "lucide-react";
import { FilterSearchField, ListPanel, Modal } from "../components/ui";
import { useAuth } from "../lib/auth";
import { loadRefCollection } from "../lib/refLoad";
import {
  IMPERSONATION_ENABLED_TEST_MODE,
  impersonationBannerText,
  matchImpersonationCandidate,
  type ImpersonationCandidate,
} from "../lib/impersonation";

/** 選人器：依職編／姓名／單位搜尋選人，停用帳號不可切、不可切自己。 */
export function ImpersonationPicker({
  onAction,
  onSwitched,
}: {
  onAction: (message: string) => void;
  onSwitched?: () => void;
}) {
  const { realUser, impersonation, startImpersonation, stopImpersonation } = useAuth();
  const [keyword, setKeyword] = useState("");
  const [candidates, setCandidates] = useState<ImpersonationCandidate[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const snap = await loadRefCollection("users");
      const rows: ImpersonationCandidate[] = snap.docs
        .map((d) => {
          const v = d.data() as Record<string, unknown>;
          return {
            staffId: d.id,
            name: typeof v.name === "string" ? v.name : d.id,
            unitName: typeof v.unitName === "string" ? v.unitName : "",
            title: typeof v.title === "string" ? v.title : "",
            status: typeof v.status === "string" ? v.status : "",
          };
        })
        .sort((a, b) => a.staffId.localeCompare(b.staffId));
      setCandidates(rows);
      setLoaded(true);
    } catch {
      onAction("人員清單載入失敗，請稍後再試。");
    } finally {
      setLoading(false);
    }
  }, [onAction]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = candidates.filter((c) => matchImpersonationCandidate(c, keyword));

  const handleStart = async (staffId: string) => {
    setBusyId(staffId);
    try {
      const target = await startImpersonation(staffId);
      onAction(`已切換為 ${target.name}（${target.staffId}）的身分模擬操作。`);
      onSwitched?.();
    } catch (error) {
      onAction(error instanceof Error ? error.message : "切換身分失敗。");
    } finally {
      setBusyId("");
    }
  };

  return (
    <div>
      <p className="settings-note">
        開發階段用：管理者切換成他人帳號，模擬以該人身分登入時的情境（例如把審核送出）。
        切換不需對方密碼。模擬期間全站（側邊欄、權限、待辦、審核流程）都以被模擬者為準；
        所有寫入與稽核都帶雙身分標記。限制：後端規則認的仍是管理者本人的登入身分，
        前端會按被模擬者權限擋下不該做的事，但繞過前端直接呼叫時後端擋不住。
      </p>
      {impersonation ? (
        <div className="impersonation-active">
          <p>
            <b>{impersonationBannerText(impersonation)}</b>
          </p>
          <p className="settings-note">
            閒置 30 分鐘會自動回到管理者身分；也可隨時按下面按鈕立即回到。
          </p>
          <button
            type="button"
            className="button button-primary"
            onClick={() => {
              stopImpersonation("manual");
              onAction("已回到管理者身分。");
              onSwitched?.();
            }}
          >
            <RotateCcw size={15} /> 回到管理者身分
          </button>
        </div>
      ) : (
        <>
          <div className="filter-row">
            <FilterSearchField
              label="依職編／姓名搜尋"
              value={keyword}
              onChange={setKeyword}
              onSearch={() => {}}
              placeholder="輸入職編、姓名或單位"
            />
            <button type="button" className="button button-outline" onClick={() => void load()}>
              重新載入
            </button>
          </div>
          {loading && !loaded ? (
            <p className="settings-note">載入中…</p>
          ) : filtered.length === 0 ? (
            <p className="settings-note">找不到符合的人員。</p>
          ) : (
            <ListPanel title="人員清單" count={filtered.length}>
              <table className="permission-table">
                <thead>
                  <tr>
                    <th>職編</th>
                    <th>姓名</th>
                    <th>單位</th>
                    <th>職稱</th>
                    <th>狀態</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((c) => {
                    const isSelf = realUser?.staffId === c.staffId;
                    const disabled = c.status === "停用";
                    return (
                      <tr key={c.staffId}>
                        <td>{c.staffId}</td>
                        <td>{c.name}</td>
                        <td>{c.unitName || "—"}</td>
                        <td>{c.title || "—"}</td>
                        <td>{disabled ? "已停用" : "在職"}</td>
                        <td>
                          <button
                            type="button"
                            className="button button-outline"
                            disabled={disabled || isSelf || busyId !== ""}
                            onClick={() => void handleStart(c.staffId)}
                          >
                            {busyId === c.staffId ? "切換中…" : isSelf ? "自己" : "切換成此身分"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </ListPanel>
          )}
          <p className="settings-note">已停用帳號不可切換；不可切換成自己。</p>
        </>
      )}
    </div>
  );
}

/**
 * 側邊欄底部入口（管理者名字下方）。
 * 只有實際登入的系統管理員看得到——判斷用 realUser（模擬期間 useAuth().user
 * 是被模擬者，拿 effective user 判斷會在模擬中把入口藏起來，連「回到管理者」
 * 都按不到）。開關關閉時不顯示。
 */
export function ImpersonationSidebarEntry({
  onAction,
}: {
  onAction: (message: string) => void;
}) {
  const { realUser, impersonation, stopImpersonation } = useAuth();
  const [pickerOpen, setPickerOpen] = useState(false);
  if (!IMPERSONATION_ENABLED_TEST_MODE) return null;
  if (!realUser || !realUser.roles.includes("系統管理員")) return null;
  if (impersonation) {
    return (
      <div className="impersonation-sidebar-active">
        <span>
          正在模擬：{impersonation.targetName}（{impersonation.targetStaffId}）
        </span>
        <button
          type="button"
          onClick={() => {
            stopImpersonation("manual");
            onAction("已回到管理者身分。");
          }}
        >
          <RotateCcw size={14} /> 回到管理者身分
        </button>
      </div>
    );
  }
  return (
    <>
      <button
        type="button"
        className="impersonation-sidebar-button"
        onClick={() => setPickerOpen(true)}
      >
        <Repeat size={15} /> 切換身分
      </button>
      {pickerOpen && (
        <Modal
          title="切換身分（開發測試）"
          note="DEV-ONLY，正式全院上線前移除"
          medium
          onClose={() => setPickerOpen(false)}
        >
          <ImpersonationPicker
            onAction={onAction}
            onSwitched={() => setPickerOpen(false)}
          />
        </Modal>
      )}
    </>
  );
}
