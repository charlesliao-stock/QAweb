/**
 * 資料清理（v1.73.0，僅系統管理員）：建構／測試期用，一次清掉選定集合的資料。
 * 安全設計：
 * - 預設全不勾；先「預覽數量」（伺服器計數，低讀取量）再執行；
 * - 執行需輸入「清除」確認；永久刪除、無法復原；
 * - 保護：admin 帳號（職編固定為 admin，不論角色）、目前登入者、具「系統管理員」角色的人員、
 *   「系統管理員」角色本身不會被刪；
 * - 可限定單一指標（只清該指標的審查／排程資料）；
 * - 只刪 Firestore 文件；Firebase 驗證帳號（登入帳密）無法從瀏覽器刪除，會保留；
 * - 每次執行寫一筆稽核軌跡（只記集合與筆數）。
 * 注意：刪除計入每日寫入額度（Spark 為 2 萬次），大量清理請分日。
 *
 * v1.89.26 新增「文件管理／指標管理」精細清理（見 src/lib/adminCleanupScan.ts）：
 * - 流程改為「先掃描列明細清單、再勾選執行」：掃描後列出每項筆數＋明細（編號、名稱、原因），
 *   預設全不勾，勾選後輸入「清除」＋confirm 才執行，不自動刪；
 * - 正式文件預設排除（須另勾「包含正式文件」才列入）；
 * - 刪除主檔時 versions 子集合隨主文件連動刪除；孤兒版本快照以集合群組列舉找出；
 * - 執行前建議先按「下載待刪清單 CSV（備份）」留存待刪清單；
 * - D7／I5 不是刪除文件，而是清除錯誤引用（updateDoc 寫回修正後欄位）。
 */
import { useMemo, useState } from "react";
import { Trash2 } from "lucide-react";
import { SectionTitle } from "../components/ui";
import { useAuth } from "../lib/auth";
import { getFirebaseDb } from "../lib/firebase";
import { writeAuditLog } from "../lib/audit";
import {
  collection,
  collectionGroup,
  doc,
  getCount,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  where,
  writeBatch,
} from "../lib/db";
import {
  DOC_RECEIPTS_COLLECTION,
  DOC_REVIEWS_COLLECTION,
  DOCS_COLLECTION,
  FINDINGS_PER_ITEM_LIMIT,
  FINE_ITEMS,
  INDICATOR_ASSIGNMENTS_COLLECTION,
  INDICATOR_SCHEDULES_COLLECTION,
  INDICATOR_YEAR_SCHEDULES_COLLECTION,
  INDICATORS_COLLECTION,
  REVIEW_RECORDS_COLLECTION,
  REVIEW_TASKS_COLLECTION,
  VERSIONS_SUBCOLLECTION,
  dedupeFindingsForExecution,
  findingsToCsv,
  scanDocCleanup,
  scanIndicatorCleanup,
  type CleanupFinding,
  type RawRow,
  type VersionRow,
} from "../lib/adminCleanupScan";
import { toErrorMessage } from "../lib/errors";

type Group = "review" | "schedule" | "org" | "capa" | "doc" | "indicator";

/** 內建管理員帳號的職編：資料清理永遠保留，即使它的角色被改動。 */
const ADMIN_STAFF_ID = "admin";

interface Target {
  id: string;
  label: string;
  group: Group;
  /** 可用 indicatorId 限縮 */
  scoped?: boolean;
  /** 保護規則：回傳 true＝不刪 */
  protect?: (docId: string, data: Record<string, unknown>, me: { staffId: string }) => boolean;
  note?: string;
}

const GROUP_LABEL: Record<Group, string> = {
  review: "審查資料",
  schedule: "排程與指派",
  org: "組織與人員",
  capa: "CAPA",
  doc: "文件管理（精細清理）",
  indicator: "指標管理（精細清理）",
};

const TARGETS: Target[] = [
  { id: "reviewRecords", label: "審查紀錄", group: "review", scoped: true },
  { id: "reviewDrafts", label: "審查暫存", group: "review", scoped: true },
  { id: "reviewReservations", label: "受審人員名額占用", group: "review", scoped: true },
  { id: "reviewArchives", label: "封存摘要", group: "review", scoped: true },
  { id: "reviewTasks", label: "審查任務", group: "review", scoped: true },
  { id: "reviewQuotaGroups", label: "週期配額名額", group: "review", scoped: true },
  { id: "unlockRequests", label: "解鎖申請", group: "review", scoped: true },
  { id: "reviewEditRequests", label: "紀錄修正申請", group: "review", scoped: true },
  { id: "indicatorSchedules", label: "審查排程", group: "schedule", scoped: true },
  { id: "indicatorAssignments", label: "分工指派", group: "schedule", scoped: true },
  {
    id: "users",
    label: "人員（僅人員資料文件）",
    group: "org",
    protect: (id, data, me) =>
      id === ADMIN_STAFF_ID ||
      id === me.staffId ||
      (Array.isArray(data.roles) && (data.roles as unknown[]).includes("系統管理員")),
    note: "一律保留 admin 帳號、你自己與所有系統管理員；登入帳號（Firebase 驗證）不會被刪",
  },
  {
    id: "roles",
    label: "角色",
    group: "org",
    protect: (id, data) => data.name === "系統管理員" || id === "系統管理員",
    note: "保留「系統管理員」角色",
  },
  { id: "titles", label: "職稱", group: "org" },
  { id: "units", label: "單位", group: "org" },
  { id: "groups", label: "群組／次群組", group: "org" },
  { id: "capa", label: "CAPA 案件", group: "capa" },
];

const PAGE = 400;

export function AdminCleanupSection({ onAction }: { onAction: (message: string) => void }) {
  const { user } = useAuth();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [indicatorId, setIndicatorId] = useState("");
  const [counts, setCounts] = useState<Record<string, number | "err">>({});
  const [confirmText, setConfirmText] = useState("");
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<string[]>([]);

  // ---- 文件／指標精細清理（v1.89.26）：先掃描列明細、再勾選執行 ----
  const [finePicked, setFinePicked] = useState<Set<string>>(new Set());
  const [includeFormal, setIncludeFormal] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState("");
  const [scanAt, setScanAt] = useState("");
  const [findings, setFindings] = useState<CleanupFinding[]>([]);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [fineLog, setFineLog] = useState<string[]>([]);

  const findingKey = (f: CleanupFinding) => `${f.itemId}|${f.refPath}`;
  /** 正式文件未勾「包含正式文件」時不列入可執行清單。 */
  const visibleFindings = findings.filter((f) => includeFormal || !f.isFormal);
  const checkedFindings = visibleFindings.filter((f) => checked.has(findingKey(f)));
  const checkedOps = dedupeFindingsForExecution(checkedFindings);
  const checkedWrites = checkedOps.toDelete.length + checkedOps.toFix.length;

  const toggleFine = (id: string) =>
    setFinePicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleFinding = (f: CleanupFinding) =>
    setChecked((prev) => {
      const next = new Set(prev);
      const k = findingKey(f);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });

  /** 文件 snapshot 轉完整路徑：雙寫／Firestore 的 ref.path；展示模式以 collPath＋id 組合。 */
  const docPathOf = (d: { id: string; ref?: { path?: string; collPath?: string } }): string => {
    if (typeof d.ref?.path === "string" && d.ref.path !== "") return d.ref.path;
    if (typeof d.ref?.collPath === "string" && d.ref.collPath !== "") return `${d.ref.collPath}/${d.id}`;
    return d.id;
  };
  const rowsOf = (snap: { docs: { id: string; data: () => unknown }[] }): RawRow[] =>
    snap.docs.map((d) => ({ id: d.id, data: (d.data() ?? {}) as Record<string, unknown> }));
  const versionsOf = (
    snap: { docs: { id: string; data: () => unknown; ref?: { path?: string; collPath?: string } }[] },
    parentCollection: string,
  ): VersionRow[] =>
    snap.docs
      .map((d) => ({ d, path: docPathOf(d) }))
      .filter(({ path }) => path.startsWith(`${parentCollection}/`))
      .map(({ d, path }) => ({
        id: d.id,
        parentId: path.split("/")[1] ?? "",
        parentCollection,
        path,
        data: (d.data() ?? {}) as Record<string, unknown>,
      }));

  async function scanFine() {
    if (busy || scanning || finePicked.size === 0) return;
    setScanning(true);
    setScanError("");
    setFindings([]);
    setChecked(new Set());
    setFineLog([]);
    try {
      const db = getFirebaseDb();
      const [
        docsSnap,
        indsSnap,
        reviewsSnap,
        receiptsSnap,
        schedSnap,
        assignSnap,
        yearSnap,
        tasksSnap,
        recordsSnap,
        docVersSnap,
        indVersSnap,
      ] = await Promise.all([
        getDocs(collection(db, DOCS_COLLECTION)),
        getDocs(collection(db, INDICATORS_COLLECTION)),
        getDocs(collection(db, DOC_REVIEWS_COLLECTION)),
        getDocs(collection(db, DOC_RECEIPTS_COLLECTION)),
        getDocs(collection(db, INDICATOR_SCHEDULES_COLLECTION)),
        getDocs(collection(db, INDICATOR_ASSIGNMENTS_COLLECTION)),
        getDocs(collection(db, INDICATOR_YEAR_SCHEDULES_COLLECTION)),
        getDocs(collection(db, REVIEW_TASKS_COLLECTION)),
        getDocs(collection(db, REVIEW_RECORDS_COLLECTION)),
        getDocs(collectionGroup(db, DOCS_COLLECTION, VERSIONS_SUBCOLLECTION)),
        getDocs(collectionGroup(db, INDICATORS_COLLECTION, VERSIONS_SUBCOLLECTION)),
      ]);
      const docs = rowsOf(docsSnap);
      const indicators = rowsOf(indsSnap);
      const all: CleanupFinding[] = [
        ...scanDocCleanup({
          docs,
          versions: versionsOf(docVersSnap, DOCS_COLLECTION),
          reviews: rowsOf(reviewsSnap),
          receipts: rowsOf(receiptsSnap),
          indicatorIds: indicators.map((r) => r.id),
        }),
        ...scanIndicatorCleanup({
          indicators,
          versions: versionsOf(indVersSnap, INDICATORS_COLLECTION),
          schedules: rowsOf(schedSnap),
          assignments: rowsOf(assignSnap),
          yearSchedules: rowsOf(yearSnap),
          tasks: rowsOf(tasksSnap),
          records: rowsOf(recordsSnap),
        }),
      ];
      setFindings(all.filter((f) => finePicked.has(f.itemId)));
      setScanAt(new Date().toLocaleString("zh-TW", { hour12: false }));
    } catch (error) {
      setScanError(toErrorMessage(error));
    } finally {
      setScanning(false);
    }
  }

  function downloadFineCsv() {
    if (checkedFindings.length === 0) return;
    const blob = new Blob([findingsToCsv(checkedFindings)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `資料清理待刪清單-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function runFine() {
    if (busy || scanning || !user || !isAdmin) return;
    if (confirmText.trim() !== "清除") return;
    if (checkedFindings.length === 0 || findings.length === 0) return;
    const plan = dedupeFindingsForExecution(checkedFindings);
    const totalOps = plan.toDelete.length + plan.toFix.length;
    if (totalOps === 0) return;
    if (
      !window.confirm(
        `即將執行文件／指標精細清理：刪除 ${plan.toDelete.length} 筆（含連動版本快照）、清除引用 ${plan.toFix.length} 筆，共 ${totalOps} 次寫入，無法復原。執行前請先下載待刪清單 CSV 備份。確定執行？`,
      )
    )
      return;
    setBusy(true);
    setFineLog([]);
    const db = getFirebaseDb();
    const ops: { kind: "del" | "fix"; path: string; patch?: Record<string, unknown> }[] = [
      ...plan.toDelete.map((path) => ({ kind: "del" as const, path })),
      ...plan.toFix.map((f) => ({ kind: "fix" as const, path: f.refPath, patch: f.patch })),
    ];
    try {
      let done = 0;
      for (let i = 0; i < ops.length; i += PAGE) {
        const batch = writeBatch(db);
        for (const op of ops.slice(i, i + PAGE)) {
          const ref = doc(db, ...op.path.split("/"));
          if (op.kind === "del") batch.delete(ref);
          else batch.update(ref, op.patch ?? {});
        }
        await batch.commit();
        done += Math.min(PAGE, ops.length - i);
        setFineLog([`精細清理：已執行 ${done}／${ops.length} 次寫入…`]);
      }
      const summary = FINE_ITEMS.filter((t) => finePicked.has(t.id))
        .map((t) => {
          const list = checkedFindings.filter((f) => f.itemId === t.id);
          if (list.length === 0) return "";
          const dels = list.filter((f) => f.action === "delete").length;
          const fixes = list.length - dels;
          const cascades = list.reduce((s, f) => s + f.cascadePaths.length, 0);
          return `${t.id} ${t.label}：${dels ? `刪除 ${dels} 筆${cascades ? `（含快照 ${cascades} 筆）` : ""}` : ""}${dels && fixes ? "、" : ""}${fixes ? `清除引用 ${fixes} 筆` : ""}`;
        })
        .filter(Boolean)
        .join("；");
      await writeAuditLog(db, {
        actor: user.staffId,
        actorName: user.name,
        action: "資料清理（文件／指標精細）",
        targetType: "cleanup",
        targetId: "文件／指標",
        detail: summary,
      }).catch(() => undefined);
      onAction(`文件／指標精細清理完成：${summary}`);
      setFindings([]);
      setChecked(new Set());
      setConfirmText("");
      setFineLog([`精細清理完成：刪除 ${plan.toDelete.length} 筆、清除引用 ${plan.toFix.length} 筆`]);
    } catch (error) {
      onAction(`精細清理中斷：${toErrorMessage(error)}（已完成的部分不會復原，可重新掃描後再執行）`);
    } finally {
      setBusy(false);
    }
  }

  const scopeId = indicatorId.trim();
  const isAdmin = (user?.roles ?? []).includes("系統管理員");
  const me = useMemo(() => ({ staffId: user?.staffId ?? "" }), [user?.staffId]);

  const available = (t: Target) => !scopeId || t.scoped;
  const selected = TARGETS.filter((t) => picked.has(t.id) && available(t));
  const total = selected.reduce((s, t) => {
    const c = counts[t.id];
    return s + (typeof c === "number" ? c : 0);
  }, 0);

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const baseQuery = (t: Target) => {
    const db = getFirebaseDb();
    return scopeId && t.scoped
      ? query(collection(db, t.id), where("indicatorId", "==", scopeId))
      : collection(db, t.id);
  };

  async function preview() {
    if (busy) return;
    setBusy(true);
    const next: Record<string, number | "err"> = {};
    for (const t of selected) {
      try {
        next[t.id] = await getCount(baseQuery(t));
      } catch {
        next[t.id] = "err";
      }
    }
    setCounts(next);
    setBusy(false);
  }

  async function run() {
    if (busy || !user || !isAdmin) return;
    if (confirmText.trim() !== "清除") return;
    if (selected.length === 0) return;
    if (!window.confirm(`即將永久刪除所選資料（預估 ${total} 筆），無法復原。確定執行？`)) return;
    setBusy(true);
    setLog([]);
    const db = getFirebaseDb();
    const summary: string[] = [];
    try {
      for (const t of selected) {
        let deleted = 0;
        let kept = 0;
        let cursor: unknown = null;
        for (;;) {
          const base = baseQuery(t);
          const q = cursor
            ? query(base, orderBy("__name__"), startAfter(cursor), limit(PAGE))
            : query(base, orderBy("__name__"), limit(PAGE));
          const snap = await getDocs(q);
          if (snap.docs.length === 0) break;
          const batch = writeBatch(db);
          let ops = 0;
          snap.docs.forEach((d: { id: string; data: () => unknown; ref: unknown }) => {
            const data = (d.data() ?? {}) as Record<string, unknown>;
            if (t.protect?.(d.id, data, me)) {
              kept += 1;
              return;
            }
            batch.delete(doc(db, t.id, d.id));
            ops += 1;
          });
          if (ops > 0) await batch.commit();
          deleted += ops;
          cursor = snap.docs[snap.docs.length - 1];
          setLog((prev) => [...prev.filter((l) => !l.startsWith(`${t.label}：`)), `${t.label}：已刪 ${deleted} 筆${kept ? `（保留 ${kept}）` : ""}…`]);
          if (snap.docs.length < PAGE) break;
        }
        summary.push(`${t.id} ${deleted}${kept ? `（保留 ${kept}）` : ""}`);
        setLog((prev) => [...prev.filter((l) => !l.startsWith(`${t.label}：`)), `${t.label}：完成，刪除 ${deleted} 筆${kept ? `，保留 ${kept} 筆` : ""}`]);
      }
      await writeAuditLog(db, {
        actor: user.staffId,
        actorName: user.name,
        action: "資料清理",
        targetType: "cleanup",
        targetId: scopeId ? `指標 ${scopeId}` : "全部",
        detail: summary.join("；"),
      }).catch(() => undefined);
      onAction(`資料清理完成：${summary.join("；")}`);
      setCounts({});
      setConfirmText("");
    } catch (error) {
      onAction(`資料清理中斷：${toErrorMessage(error)}（已完成的部分不會復原，可重新預覽後再執行）`);
    } finally {
      setBusy(false);
    }
  }

  if (!isAdmin) return <p className="settings-note">此功能僅供系統管理員使用。</p>;

  return (
    <section className="panel" id="admin-cleanup">
      <SectionTitle title="資料清理" note="建構／測試期使用：永久刪除所選集合的資料，無法復原" />
      <p className="settings-note" style={{ color: "#b3372f", fontWeight: 600 }}>
        請先確認都是測試資料。刪除計入每日寫入額度（免費 2 萬次），大量清理請分日進行。
      </p>
      <div className="form-field" style={{ maxWidth: 360 }}>
        <label className="field-label">限定指標（選填，例如 3-0001；填了只能清審查與排程類）</label>
        <input
          className="text-input"
          value={indicatorId}
          onChange={(e) => {
            setIndicatorId(e.target.value);
            setCounts({});
          }}
          placeholder="留空＝整個集合"
        />
      </div>
      {(Object.keys(GROUP_LABEL) as Group[]).map((g) => (
        <fieldset key={g} style={{ margin: "12px 0", border: "1px solid #e5e7eb", borderRadius: 8, padding: "8px 12px" }}>
          <legend><b>{GROUP_LABEL[g]}</b></legend>
          {g === "doc" || g === "indicator"
            ? FINE_ITEMS.filter((t) => t.group === g).map((t) => {
                const found = findings.filter((f) => f.itemId === t.id).length;
                return (
                  <label key={t.id} style={{ display: "flex", gap: 8, alignItems: "center", padding: "4px 0" }}>
                    <input
                      type="checkbox"
                      disabled={busy || scanning}
                      checked={finePicked.has(t.id)}
                      onChange={() => {
                        toggleFine(t.id);
                        setFindings([]);
                        setChecked(new Set());
                        setScanAt("");
                      }}
                    />
                    <span>{t.id}　{t.label}</span>
                    <small className="settings-note">　{t.note}</small>
                    {scanAt !== "" && finePicked.has(t.id) && (
                      <b style={{ marginLeft: "auto" }}>{found.toLocaleString()} 筆</b>
                    )}
                  </label>
                );
              })
            : TARGETS.filter((t) => t.group === g).map((t) => {
                const c = counts[t.id];
                const ok = available(t);
                return (
                  <label key={t.id} style={{ display: "flex", gap: 8, alignItems: "center", padding: "4px 0", opacity: ok ? 1 : 0.4 }}>
                    <input type="checkbox" disabled={!ok || busy} checked={picked.has(t.id) && ok} onChange={() => toggle(t.id)} />
                    <span>{t.label}</span>
                    {t.note && <small className="settings-note">　{t.note}</small>}
                    {picked.has(t.id) && ok && c !== undefined && (
                      <b style={{ marginLeft: "auto" }}>{c === "err" ? "計數失敗" : `${c.toLocaleString()} 筆`}</b>
                    )}
                  </label>
                );
              })}
        </fieldset>
      ))}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <button className="button button-outline" type="button" disabled={busy || selected.length === 0} onClick={() => void preview()}>
          預覽數量
        </button>
        <button
          className="button button-outline"
          type="button"
          disabled={busy || scanning || finePicked.size === 0}
          onClick={() => void scanFine()}
        >
          掃描待清理清單
        </button>
        <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <input
            type="checkbox"
            disabled={busy || scanning}
            checked={includeFormal}
            onChange={(e) => setIncludeFormal(e.target.checked)}
          />
          <span>包含正式文件（預設排除）</span>
        </label>
      </div>
      <p className="settings-note">
        精細清理：先勾選上方文件／指標項目、按「掃描待清理清單」列出明細，再勾選要處理的列執行。正式文件預設不列入；
        刪除主檔時版本快照一併刪除；執行前建議先下載待刪清單 CSV 備份。
      </p>
      {scanError !== "" && (
        <p className="settings-note" style={{ color: "#b3372f", fontWeight: 600 }}>掃描失敗：{scanError}</p>
      )}
      {scanAt !== "" && findings.length === 0 && scanError === "" && (
        <p className="settings-note">掃描完成（{scanAt}）：所選項目皆無待清理資料。</p>
      )}
      {findings.length > 0 && (
        <div style={{ margin: "8px 0" }}>
          <p className="settings-note">
            掃描完成（{scanAt}）：共 {visibleFindings.length.toLocaleString()} 筆待清理
            {!includeFormal && findings.length > visibleFindings.length
              ? `（另有 ${(findings.length - visibleFindings.length).toLocaleString()} 筆正式文件已排除，勾選「包含正式文件」才列入）`
              : ""}
            ；已勾選 {checkedFindings.length.toLocaleString()} 筆，預估寫入 {checkedWrites.toLocaleString()} 次
            {checkedWrites > 15000 ? "（超過當日寫入額度建議值，請分日）" : ""}。
          </p>
          {FINE_ITEMS.filter((t) => findings.some((f) => f.itemId === t.id)).map((t) => {
            const rows = visibleFindings.filter((f) => f.itemId === t.id);
            const hiddenFormal = findings.filter((f) => f.itemId === t.id && f.isFormal && !includeFormal).length;
            const shown = rows.slice(0, FINDINGS_PER_ITEM_LIMIT);
            return (
              <div key={t.id} style={{ margin: "8px 0" }}>
                <b>{t.id}　{t.label}（{rows.length.toLocaleString()} 筆{hiddenFormal > 0 ? `，另 ${hiddenFormal} 筆正式文件已排除` : ""}）</b>
                <div className="table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th style={{ width: 36 }}>勾選</th>
                        <th>編號</th>
                        <th>名稱</th>
                        <th>原因</th>
                        <th>明細</th>
                        <th>狀態</th>
                        <th>動作</th>
                        <th>附帶快照</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shown.map((f) => (
                        <tr key={findingKey(f)}>
                          <td>
                            <input type="checkbox" disabled={busy || scanning} checked={checked.has(findingKey(f))} onChange={() => toggleFinding(f)} />
                          </td>
                          <td>{f.code || "—"}</td>
                          <td>{f.name || "—"}</td>
                          <td>{f.reason}</td>
                          <td><small>{f.detail}</small></td>
                          <td>{f.isFormal ? "正式" : "—"}</td>
                          <td>{f.action === "delete" ? "刪除" : "清除引用"}</td>
                          <td>{f.cascadePaths.length > 0 ? `${f.cascadePaths.length} 筆` : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {rows.length > FINDINGS_PER_ITEM_LIMIT && (
                  <p className="settings-note">本項另有 {(rows.length - FINDINGS_PER_ITEM_LIMIT).toLocaleString()} 筆未列出，請縮小範圍再掃描。</p>
                )}
              </div>
            );
          })}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 8 }}>
            <button className="button button-outline" type="button" disabled={busy || scanning || checkedFindings.length === 0} onClick={downloadFineCsv}>
              下載待刪清單 CSV（備份）
            </button>
          </div>
        </div>
      )}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <input
          className="text-input"
          style={{ maxWidth: 200 }}
          value={confirmText}
          onChange={(e) => setConfirmText(e.target.value)}
          placeholder="輸入「清除」確認"
          disabled={busy}
        />
        <button
          className="button"
          type="button"
          style={{ background: "#b3372f", color: "#fff" }}
          disabled={busy || selected.length === 0 || confirmText.trim() !== "清除" || Object.keys(counts).length === 0}
          onClick={() => void run()}
        >
          <Trash2 size={15} /> 執行清理
        </button>
        <button
          className="button"
          type="button"
          style={{ background: "#b3372f", color: "#fff" }}
          disabled={busy || scanning || findings.length === 0 || checkedFindings.length === 0 || confirmText.trim() !== "清除"}
          onClick={() => void runFine()}
        >
          <Trash2 size={15} /> 執行已勾選的精細清理（{checkedWrites.toLocaleString()} 次寫入）
        </button>
      </div>
      <p className="settings-note">需先「預覽數量」才能執行整集合清理；精細清理需先「掃描待清理清單」並勾選明細。{total > 15000 ? "預估筆數很多，可能超過當日寫入額度，建議分日。" : ""}</p>
      {log.length > 0 && (
        <ul className="settings-note">
          {log.map((l) => <li key={l}>{l}</li>)}
        </ul>
      )}
      {fineLog.length > 0 && (
        <ul className="settings-note">
          {fineLog.map((l) => <li key={l}>{l}</li>)}
        </ul>
      )}
    </section>
  );
}
