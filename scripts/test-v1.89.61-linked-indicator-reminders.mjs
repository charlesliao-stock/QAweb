/**
 * 對應指標負責人提醒真的發（v1.89.61，Q6 B；2026-12-09 使用者定案）：
 *
 * 做法 A＋B 併用：A. 送出修訂當下由前端寫入 notifications（每位負責人一筆）；
 * B. 案件內嵌 linkedIndicatorReminders[]，作為案件詳情「已提醒」的真實依據。
 * 提醒時機是送出當下；無對應或無負責人仍可送出、不擋。
 *
 * 1. 有對應有負責人：每位負責人一筆通知（同一負責人對多指標去重為一筆）、
 *    提醒紀錄以（指標 × 負責人）為單位、共用該負責人的 notificationId；
 *    建案可帶提醒紀錄、normalize 往返保留；詳情顯示已提醒、未讀數自動載入。
 * 2. 無對應：零筆通知、提醒紀錄為空、詳情不顯示已提醒、送出不擋。
 * 3. 有對應但無負責人：零筆通知、提醒紀錄為空、詳情不可顯示已提醒、送出不擋。
 * 4. 假陽性已修：舊寫法只看 linkedIndicatorIds 就顯示已提醒（勾「否」、
 *    審閱／制定／廢止案、無負責人時也會顯示）；新寫法只認
 *    needsLinkedIndicatorRevision === true 且 linkedIndicatorReminders 非空。
 * 5. 規則層：Firestore 與 Supabase 03-rls 同步放寬 notifications 建立
 *    （僅限提出人本人、type 固定 linked-indicator-reminder、欄位白名單）。
 * 6. 寫入失敗不擋送出：DocumentsPage 在 saveApprovalCase 成功後才發提醒，
 *    整段包 try／catch，失敗留稽核；提醒紀錄寫回失敗亦不擋。
 * 7. 點按通知可導向對應案件（App.tsx 側邊欄「查看審查表案」）。
 * 8. 版號不動：版號已隨 v1.89.63 升版為 1.89.63。
 */
import { createRequire } from "node:module";
import { writeFileSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { ROOT } from "./lib/paths.mjs";

let pass = 0;
function check(name, fn) {
  fn();
  pass++;
  console.log(`ok - ${name}`);
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const has = (text, sub, msg) => assert(text.includes(sub), msg ?? `缺少：${sub}`);
const lacks = (text, sub, msg) => assert(!text.includes(sub), msg ?? `不應出現：${sub}`);

const esbuildPackage = readdirSync(resolve(ROOT, "node_modules/.pnpm")).find((entry) =>
  entry.startsWith("esbuild@"),
);
if (!esbuildPackage) throw new Error("pnpm esbuild package not found");
const { build } = await import(
  pathToFileURL(
    resolve(ROOT, "node_modules/.pnpm", esbuildPackage, "node_modules/esbuild/lib/main.js"),
  ).href,
);
writeFileSync(
  "/tmp/linked-indicator-reminders-v18961-test.ts",
  `export { buildLinkedIndicatorNotificationPayloads, linkedIndicatorReminderTargets, linkedIndicatorsForDoc, emptyGuidelineDoc, cloneTemplateSteps, V4_REVISION_TEMPLATE_STEPS, LINKED_INDICATOR_REMINDER_NOTIFICATION_TYPE } from "${ROOT}/src/lib/documents";\n` +
    `export { buildReviewCaseForDoc, normalizeReviewCase, normalizeLinkedIndicatorReminders } from "${ROOT}/src/lib/reviewCases";\n`,
);
await build({
  entryPoints: ["/tmp/linked-indicator-reminders-v18961-test.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile: "/tmp/linked-indicator-reminders-v18961-test.cjs",
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const lib = createRequire("/tmp/linked-indicator-reminders-v18961-test.cjs")(
  "/tmp/linked-indicator-reminders-v18961-test.cjs",
);

const read = (rel) => readFileSync(resolve(ROOT, rel), "utf8");
const documentsTs = read("src/lib/documents.ts");
const reviewCasesTs = read("src/lib/reviewCases.ts");
const documentsPage = read("src/features/DocumentsPage.tsx");
const myReviewPage = read("src/features/MyReviewPage.tsx");
const appTsx = read("src/app/App.tsx");
const rules = read("firestore.rules");
const rls = read("supabase/03-rls.sql");
const versionTs = read("src/version.ts");
const pkg = JSON.parse(read("package.json"));

const actor = { id: "900001", name: "測試提出人" };
function scopeOf() {
  return { leaderIds: ["1002"], leaderNames: ["張組長"], convenerIds: ["1003"] };
}
function makeDoc() {
  return {
    ...lib.emptyGuidelineDoc(),
    id: "d1",
    code: "S-001",
    name: "測試文件",
    status: "正式",
    version: "v1.0",
    category: "照護標準",
    subCategory: "",
    relatedIndicatorIds: ["i1", "i2"],
  };
}
function makeIndicators() {
  return [
    { id: "i1", code: "3-0001", name: "指標一", owners: ["2001"], ownerNames: ["王負責"] },
    { id: "i2", code: "3-0002", name: "指標二", owners: ["2001", "2002"], ownerNames: ["王負責", "李負責"] },
  ];
}
function buildRevisionCase(reminders) {
  return lib.buildReviewCaseForDoc(
    makeDoc(),
    "修訂",
    { revisionContent: "修訂說明", abolishReason: "", submitNote: "", impactScope: "", alternativeDoc: "", revisionDiff: [] },
    lib.cloneTemplateSteps(lib.V4_REVISION_TEMPLATE_STEPS),
    scopeOf(),
    actor,
    [],
    {
      flowVersion: "v4",
      checkItems: [],
      needsLinkedIndicatorRevision: true,
      linkedIndicatorIds: ["i1", "i2"],
      linkedIndicatorReminders: reminders,
    },
  );
}

/* ---------- 1. 有對應有負責人 ---------- */
check("1. 有對應有負責人：每位負責人一筆通知（去重）、提醒紀錄（指標 × 負責人）、共用 notificationId", () => {
  const targets = lib.linkedIndicatorReminderTargets({ relatedIndicatorIds: ["i1", "i2"] }, makeIndicators());
  assert(targets.length === 2, "對應 2 支指標應算出 2 組提醒對象");
  const built = lib.buildLinkedIndicatorNotificationPayloads({
    reviewCaseId: "rc-test",
    docId: "d1",
    docCode: "S-001",
    docName: "測試文件",
    targets,
    createdBy: "900001",
  });
  assert(built.notifications.length === 2, `負責人 A、B 應各一筆通知，實際 ${built.notifications.length} 筆`);
  assert(eq(built.notifications.map((n) => n.userId).sort(), ["2001", "2002"]), "通知收件人應為 2001、2002");
  assert(built.reminders.length === 3, `提醒紀錄應為 3 筆（i1-A、i2-A、i2-B），實際 ${built.reminders.length} 筆`);
  const aNotes = built.notifications.find((n) => n.userId === "2001");
  assert(aNotes.indicatorCodes.length === 2, "負責人 A 對 2 支指標只收一筆，通知內應列 2 支指標編號");
  assert(aNotes.message.includes("S-001") && aNotes.message.includes("3-0001") && aNotes.message.includes("3-0002"), "通知訊息應含文件編號與兩支指標編號");
  const aReminders = built.reminders.filter((r) => r.ownerStaffId === "2001");
  assert(aReminders.length === 2 && aReminders.every((r) => r.notificationId === aNotes.notificationId), "負責人 A 的 2 筆提醒紀錄應共用同一 notificationId");
  assert(built.reminders.every((r) => r.reviewCaseId === "rc-test" && r.docId === "d1" && r.docCode === "S-001" && r.createdBy === "900001" && r.createdAt), "提醒紀錄應含案件、文件、提出人、建立時間");
  assert(lib.LINKED_INDICATOR_REMINDER_NOTIFICATION_TYPE === "linked-indicator-reminder", "通知 type 常數應為 linked-indicator-reminder");

  const builtCase = buildRevisionCase(built.reminders);
  assert(builtCase.ok && builtCase.reviewCase, `修訂案應可建：${builtCase.reason}`);
  assert(builtCase.reviewCase.linkedIndicatorReminders.length === 3, "建案帶入的提醒紀錄應保留 3 筆");
  assert(builtCase.reviewCase.needsLinkedIndicatorRevision === true, "修訂案應記 needsLinkedIndicatorRevision 為 true");
  const roundTripped = lib.normalizeReviewCase(builtCase.reviewCase.id, JSON.parse(JSON.stringify(builtCase.reviewCase)));
  assert(roundTripped.linkedIndicatorReminders.length === 3, "normalize 往返應保留 3 筆提醒紀錄");
  assert(roundTripped.linkedIndicatorReminders.every((r) => r.notificationId), "往返後每筆提醒紀錄都應有 notificationId");

  has(myReviewPage, "linkedIndicatorReminders", "案件詳情應改認 linkedIndicatorReminders");
  has(myReviewPage, "needsLinkedIndicatorRevision === true", "已提醒顯示應要求勾選需要修改對應指標");
  has(myReviewPage, "已提醒負責人", "詳情應顯示已提醒負責人姓名");
  has(appTsx, "void loadNotifications();", "登入後應自動載入未讀通知");
  has(appTsx, "loadNotifications", "載入通知應抽成共用函式（登入自動載入＋點開鈴鐺重新整理）");
});

/* ---------- 2. 無對應 ---------- */
check("2. 無對應：零筆通知、提醒紀錄為空、詳情不顯示已提醒、送出不擋", () => {
  const targets = lib.linkedIndicatorReminderTargets({ relatedIndicatorIds: [] }, makeIndicators());
  assert(eq(targets, []), "無對應指標應算出空提醒對象");
  const built = lib.buildLinkedIndicatorNotificationPayloads({
    reviewCaseId: "rc-test",
    docId: "d1",
    docCode: "S-001",
    docName: "測試文件",
    targets,
    createdBy: "900001",
  });
  assert(built.notifications.length === 0, "無對應應零筆通知");
  assert(built.reminders.length === 0, "無對應應零筆提醒紀錄");
  const builtCase = buildRevisionCase([]);
  assert(builtCase.ok && builtCase.reviewCase, "無對應仍可建修訂案、不擋送出");
  assert(eq(builtCase.reviewCase.linkedIndicatorReminders, []), "無對應時案件提醒紀錄應為空陣列");
});

/* ---------- 3. 有對應但無負責人 ---------- */
check("3. 有對應但無負責人：零筆通知、提醒紀錄為空、詳情不可顯示已提醒、送出不擋", () => {
  const noOwnerIndicators = [
    { id: "i1", code: "3-0001", name: "指標一", owners: [], ownerNames: [] },
    { id: "i2", code: "3-0002", name: "指標二", owners: [], ownerNames: [] },
  ];
  const targets = lib.linkedIndicatorReminderTargets({ relatedIndicatorIds: ["i1", "i2"] }, noOwnerIndicators);
  assert(targets.length === 2, "有對應應算出 2 組提醒對象（即使無負責人）");
  const built = lib.buildLinkedIndicatorNotificationPayloads({
    reviewCaseId: "rc-test",
    docId: "d1",
    docCode: "S-001",
    docName: "測試文件",
    targets,
    createdBy: "900001",
  });
  assert(built.notifications.length === 0, "對應指標皆無負責人應零筆通知");
  assert(built.reminders.length === 0, "對應指標皆無負責人應零筆提醒紀錄");
  const builtCase = buildRevisionCase([]);
  assert(builtCase.ok && builtCase.reviewCase, "無負責人仍可建修訂案、不擋送出");
  const normalized = lib.normalizeReviewCase("rc-old", { kind: "修訂", needsLinkedIndicatorRevision: true, linkedIndicatorIds: ["i1"] });
  assert(eq(normalized.linkedIndicatorReminders, []), "舊案無提醒紀錄欄位時 normalize 應補空陣列（詳情不顯示已提醒）");
});

/* ---------- 4. 假陽性已修＋正規化防禦 ---------- */
check("4. 假陽性已修：只認成功寫入的提醒紀錄；缺 notificationId／重複配對者捨棄", () => {
  lacks(myReviewPage, 'linkedIndicatorIds.join("、")}，已提醒負責人', "舊假陽性寫法（只看 linkedIndicatorIds 就顯示已提醒）應已移除");
  const normalized = lib.normalizeLinkedIndicatorReminders([
    { reviewCaseId: "rc1", docId: "d1", indicatorId: "i1", ownerStaffId: "2001", ownerName: "王負責", notificationId: "n1", createdBy: "900001", createdAt: "2026-12-09T00:00:00.000Z" },
    { reviewCaseId: "rc1", docId: "d1", indicatorId: "i1", ownerStaffId: "2001", ownerName: "王負責", notificationId: "n1", createdBy: "900001", createdAt: "2026-12-09T00:00:00.000Z" },
    { reviewCaseId: "rc1", docId: "d1", indicatorId: "i2", ownerStaffId: "2002", ownerName: "李負責", notificationId: "", createdBy: "900001", createdAt: "2026-12-09T00:00:00.000Z" },
    { reviewCaseId: "rc1", docId: "d1", indicatorId: "", ownerStaffId: "2003", notificationId: "n3" },
  ]);
  assert(normalized.length === 1, `重複配對去重、缺 notificationId 者捨棄後應剩 1 筆，實際 ${normalized.length} 筆`);
  assert(normalized[0].indicatorId === "i1" && normalized[0].ownerStaffId === "2001", "留下的應為 i1－2001 那筆");
  assert(eq(lib.normalizeLinkedIndicatorReminders(undefined), []), "非陣列應回空陣列");
  has(reviewCasesTs, "linkedIndicatorReminders: LinkedIndicatorReminder[]", "ReviewCase 型別應新增 linkedIndicatorReminders");
});

/* ---------- 5. 送出接線：失敗不擋 ---------- */
check("5. 送出接線：修訂送出成功後才發提醒；提醒失敗不擋送出、留稽核", () => {
  has(documentsPage, "createLinkedIndicatorReminders", "DocumentsPage 送出修訂應呼叫提醒寫入");
  has(documentsPage, 'kind === "修訂" && reviewFormNeedsIndicator', "提醒只在修訂且勾選需要修改對應指標時發");
  has(documentsPage, "linkedIndicatorReminderTargets", "提醒對象應由 linkedIndicatorReminderTargets 算出");
  has(documentsTs, "createLinkedIndicatorReminders", "documents.ts 應提供提醒寫入函式（寫入邏輯放此檔）");
  has(documentsTs, "LINKED_INDICATOR_NOTIFICATIONS_COLLECTION", "寫入目標集合應為 notifications 常數");
  has(documentsTs, "建立對應指標提醒失敗", "提醒寫入失敗應留稽核紀錄");
  has(documentsTs, "logAudit(getFirebaseDb()", "失敗稽核應走 logAudit（fire-and-forget，不擋主流程）");
  has(documentsPage, "已提醒對應指標負責人", "提醒成功應在送出提示中告知人數");
  has(documentsPage, "caseWithReminders", "提醒成功後應把紀錄寫回案件");
});

/* ---------- 6. 規則層 ---------- */
check("6. 規則層：Firestore 與 Supabase 同步放寬 notifications 建立（僅本人／白名單）", () => {
  has(rules, "request.resource.data.type == 'linked-indicator-reminder'", "Firestore 應只放行 linked-indicator-reminder type 的建立");
  has(rules, "request.resource.data.createdBy == staffId()", "Firestore 建立應限提出人本人");
  has(rules, "request.resource.data.read == false", "Firestore 建立的通知應為未讀");
  has(rules, "request.resource.data.createdAt is timestamp", "Firestore 建立應要求 createdAt 為 timestamp");
  has(rules, "allow delete: if false;", "notifications 刪除仍一律不得");
  lacks(rules, "allow create, delete: if false;\n    }\n\n    // 系統公告", "notifications 的 create: false 舊規則應已改掉");
  has(rls, "when 'notifications' then coalesce(d->>'createdBy', '') = app.staff_id()", "Supabase 應放寬 notifications 建立為提出人本人");
  has(rls, "coalesce(d->>'type', '') = 'linked-indicator-reminder'", "Supabase 建立應限 linked-indicator-reminder type");
});

/* ---------- 7. 點按通知導向案件＋未讀數 ---------- */
check("7. 點按通知導向案件：提醒通知有「查看審查表案」，登入後未讀數自動載入", () => {
  has(appTsx, "查看審查表案", "提醒通知應有導向案件的按鈕");
  has(appTsx, "onGoToReview?.(item.reviewCaseId)", "點按應導向該通知的 reviewCaseId 案件");
  has(appTsx, "reviewCaseId", "鈴鐺載入應保留通知的 reviewCaseId");
  has(appTsx, "useEffect(() => {\n    void loadNotifications();", "登入後應以 useEffect 自動載入未讀數");
  has(appTsx, "}, [staffId]);", "自動載入應依 staffId 觸發（登入／切換身分時重載）");
});

/* ---------- 8. 版號不動 ---------- */
check("8. 版號不動：版號已隨 v1.89.63 升版為 1.89.63", () => {
  assert(versionTs.includes('VERSION = "1.89.70"'), "src/version.ts 應為 1.89.70");
  assert(pkg.version === "1.89.70", "package.json 應為 1.89.70");
});

console.log(`\nPASS ${pass} checks`);
