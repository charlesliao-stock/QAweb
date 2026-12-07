/**
 * 送審設定獨立頁（v1.89.46：側邊欄「審核作業」區第五子項）。
 * 內容與文件／指標管理「設定」Modal 內的送審設定相同（同一份
 * systemParams/documentApprovalSettings，經 loadApprovalSettings 讀取、
 * SubCategoryFlowSettings 儲存），只是改為獨立頁面，不再藏在 Modal 內：
 * 上方六類方塊（文件區）＋文件／指標舊子類流程與審核表設定（舊案相容）。
 * 六類方塊只出現一次（文件區）；指標區以 hideSubmissionTargets 隱藏六類
 * 方塊，只留指標舊子類設定。入口僅管理員（權限鍵 page.admin，見
 * permissions.ts；頁內再以 isAdmin 擋一次，與兩處原「設定」按鈕一致）。
 */
import { useEffect, useState } from "react";
import { PageHeading } from "../components/ui";
import { useAuth } from "../lib/auth";
import { usePermissions } from "../lib/usePermissions";
import { loadRefCollection } from "../lib/refLoad";
import { loadApprovalSettings, type DocumentApprovalSettings } from "../lib/documents";
import type { OrgUserInput } from "../lib/orgStructure";
import { parseMemberships } from "../lib/roleIdentity";
import { toErrorMessage } from "../lib/errors";
import SubCategoryFlowSettings from "./SubCategoryFlowSettings";

export function ReviewSettingsPage({ onAction }: { onAction: (message: string) => void }) {
  const { user } = useAuth();
  const { isAdmin } = usePermissions();
  const actorId = user?.staffId ?? "";
  const actorName = user?.name ?? "";
  const [settings, setSettings] = useState<DocumentApprovalSettings | null>(null);
  const [users, setUsers] = useState<OrgUserInput[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [loadedSettings, userSnapshot] = await Promise.all([
          loadApprovalSettings(),
          loadRefCollection("users"),
        ]);
        if (cancelled) return;
        setSettings(loadedSettings);
        setUsers(
          userSnapshot.docs.map((entry) => {
            const data = entry.data() as Record<string, unknown>;
            return {
              staffId: entry.id,
              name: typeof data.name === "string" ? data.name : entry.id,
              unitCode: typeof data.unitCode === "string" ? data.unitCode : "",
              title: typeof data.title === "string" ? data.title : "",
              memberships: parseMemberships(data.memberships, {
                roles: Array.isArray(data.roles) ? data.roles.map(String) : [],
                groupIds: Array.isArray(data.groupIds) ? data.groupIds.map(String) : [],
              }),
            };
          }),
        );
      } catch (cause) {
        if (!cancelled) setError(toErrorMessage(cause, "送審設定載入失敗，請確認登入狀態與資料庫連線。"));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div>
      <PageHeading page="review-settings" />
      {/* 送審設定原本只對管理員開放（文件／指標管理「設定」按鈕皆為 isAdmin
          條件）；非管理員不應看到入口，此處為防禦性再擋一次。 */}
      {!isAdmin && (
        <section className="panel">
          <p className="settings-note">送審設定僅限系統管理員設定。</p>
        </section>
      )}
      {isAdmin && (
        <>
          {error && (
            <p className="settings-note" role="alert">
              {error}
            </p>
          )}
          {loading && <p className="settings-note">載入中…</p>}
          {!loading && settings && (
            <>
              <section className="panel">
                <h2>文件送審設定</h2>
                <SubCategoryFlowSettings
                  scope="文件"
                  settings={settings}
                  actor={{ id: actorId, name: actorName }}
                  users={users}
                  onSaved={(next) => {
                    setSettings(next);
                    onAction("送審設定已儲存（只影響該類的新案，已送審案件不受影響）");
                  }}
                  onError={setError}
                />
              </section>
              <section className="panel">
                <h2>指標送審設定</h2>
                <SubCategoryFlowSettings
                  scope="指標"
                  settings={settings}
                  actor={{ id: actorId, name: actorName }}
                  users={users}
                  hideSubmissionTargets
                  onSaved={(next) => {
                    setSettings(next);
                    onAction("送審設定已儲存（只影響該類的新案，已送審案件不受影響）");
                  }}
                  onError={setError}
                />
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
