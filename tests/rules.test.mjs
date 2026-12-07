// P0 rules 回歸測試（v1.85.5）；v1.86.2 補 P0.1 capa update 自認 owner 回歸測試（6 項）。
//
// 執行方式（本機需有 Java 11+ 與 firebase-tools；一次性安裝測試依賴）：
//   1. pnpm add -D @firebase/rules-unit-testing@4.0.1
//   2. npx firebase emulators:start --only firestore
//   3. 另開終端：pnpm test:rules
// 測試用 @firebase/rules-unit-testing（firebase@11），不寫入真實專案、不灌寫入。
// 注意：本測試在 2026-11-17 的雲端沙箱跑不起來——該環境的 emulator
// data plane（gRPC／REST）一律回 500 http2 exception，與規則本身無關；
// 在開發者本機（可正常跑 emulator 的環境）可直接執行。
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
} from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc, deleteDoc, serverTimestamp } from "firebase/firestore";
import { ref, uploadBytes, getBytes } from "firebase/storage";
import { readFileSync } from "node:fs";

const PROJECT_ID = "demo-p0-rules-test";
const RULES = readFileSync(new URL("../firestore.rules", import.meta.url), "utf8");
const STORAGE_RULES = readFileSync(new URL("../storage.rules", import.meta.url), "utf8");
const BUCKET = "gs://demo-p0-rules-test.appspot.com";

let pass = 0;
let fail = 0;
async function check(name, p) {
  try {
    await p;
    pass++;
    console.log(`  PASS ${name}`);
  } catch (e) {
    fail++;
    console.log(`  FAIL ${name} :: ${e.code ?? e.message}`);
  }
}

const baseTask = (over = {}) => ({
  indicatorId: "IND1",
  year: 2026,
  month: 11,
  unitId: "U1",
  reviewerId: "2222222",
  caseCount: 2,
  deadline: "2026-11-30",
  status: "pending",
  scheduleCategory: "periodic",
  schedulePeriod: "2026-11",
  indicatorVersionAtSchedule: "v1",
  thresholdAtSchedule: 0.8,
  thresholdRuleAtSchedule: ">=",
  scheduleStartYear: 2026,
  scheduleStartMonth: 11,
  scheduleEndYear: 2026,
  scheduleEndMonth: 11,
  createdAt: serverTimestamp(),
  ...over,
});

const baseRecord = (over = {}) => ({
  taskId: "taskC",
  indicatorId: "IND1",
  unitId: "U1",
  reviewerId: "2222222",
  year: 2026,
  month: 11,
  reviewDate: "2026-11-15",
  reviewerEmpNo: "2222222",
  reviewerName: "審查員A",
  reviewedPersonEmpNo: "9999999",
  reviewedPersonName: "受審者",
  uniqueKey: "",
  bedNo: "1",
  auditItem: "項目",
  answers: [],
  totalScore: 1,
  maxScore: 1,
  rate: 1,
  submittedAt: serverTimestamp(),
  submittedBy: "2222222",
  ...over,
});

async function main() {
  const testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: RULES, host: "127.0.0.1", port: 8080 },
    storage: { rules: STORAGE_RULES, host: "127.0.0.1", port: 9199 },
  });

  // ---- seed（繞過規則）----
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "users", "1111111"), { staffId: "1111111", roles: ["召集人"], name: "召集人A" });
    await setDoc(doc(db, "users", "2222222"), { staffId: "2222222", roles: [], name: "審查員A", title: "護理師", titleId: "T1", unitCode: "U1", memberships: [] });
    await setDoc(doc(db, "users", "3333333"), { staffId: "3333333", roles: [], name: "審查員B", unitCode: "U2" });
    await setDoc(doc(db, "users", "4444444"), { staffId: "4444444", roles: ["督導"], name: "督導A", titleUnitCodes: ["U1"] });
    await setDoc(doc(db, "users", "admin"), { staffId: "admin", roles: ["系統管理員"], name: "管理員" });
    await setDoc(doc(db, "users", "5555555"), { staffId: "5555555", roles: ["品管執行幹事"], name: "舊名幹事" });
    await setDoc(doc(db, "users", "6666666"), { staffId: "6666666", roles: ["品管組執行幹事"], name: "新名幹事" });
    await setDoc(doc(db, "users", "7777777"), { staffId: "7777777", roles: ["品管組召集人"], name: "召集人B" });
    await setDoc(doc(db, "units", "U1"), { name: "9A 病房", category: "" });
    await setDoc(doc(db, "reviewQuotaGroups", "g1"), {
      quotaGroupId: "g1",
      slotIds: ["g1__slot__1", "g1__slot__2"],
    });
    await setDoc(doc(db, "reviewTasks", "taskA"), baseTask({ quotaGroupId: "g1", quotaCategory: "period" }));
    await setDoc(doc(db, "reviewTasks", "taskB"), baseTask({ reviewerId: "3333333" }));
    await setDoc(doc(db, "reviewTasks", "taskC"), baseTask({}));
    await setDoc(doc(db, "reviewTasks", "taskDel"), baseTask({ reviewerId: "3333333" }));
    await setDoc(doc(db, "reviewRecords", "recA"), baseRecord({}));
    await setDoc(doc(db, "reviewRecords", "recOther"), baseRecord({ reviewerId: "3333333", reviewerEmpNo: "3333333", reviewedPersonEmpNo: "8888888", unitId: "U2" }));
    await setDoc(doc(db, "reviewEditRequests", "reqA"), { requestedBy: "2222222", status: "pending" });
    await setDoc(doc(db, "reviewDrafts", "draftA"), { createdBy: "2222222", taskId: "taskC", uniqueKey: "" });
    await setDoc(doc(db, "reviewReservations", "lockA"), {
      uniqueKey: "lockA",
      ownerId: "2222222",
      targetCollection: "reviewRecords",
      targetId: "recX",
      taskId: "taskC",
      indicatorId: "IND1",
      intervalId: "i1",
      personEmpNo: "9999999",
      status: "submitted",
      createdAt: serverTimestamp(),
    });
    await setDoc(doc(db, "schedules", "schedDel"), { indicatorId: "IND1", category: "temp", period: "x" });
    await setDoc(doc(db, "capa", "capaOwner"), { ownerId: "2222222", writerId: "3333333", title: "案A" });
    await setDoc(doc(db, "capa", "capaOther"), { ownerId: "2222222", writerId: "2222222", title: "案B" });
    await setDoc(doc(db, "authLoginAttempts", "att1"), { attemptedStaffId: "930462", failureCode: "invalid-credential", reason: "", ip: "", userAgent: "", createdAt: serverTimestamp() });
  });

  const unauth = testEnv.unauthenticatedContext();
  const ctxA = testEnv.authenticatedContext("2222222", { email: "2222222@kmuh.org.tw", staffId: "2222222" });
  const ctxB = testEnv.authenticatedContext("3333333", { email: "3333333@kmuh.org.tw", staffId: "3333333" });
  const ctxMgr = testEnv.authenticatedContext("1111111", { email: "1111111@kmuh.org.tw", staffId: "1111111" });
  const ctxSup = testEnv.authenticatedContext("4444444", { email: "4444444@kmuh.org.tw", staffId: "4444444" });
  const ctxAdmin = testEnv.authenticatedContext("admin", { email: "admin@kmuh.org.tw", staffId: "admin" });
  const ctxGanOld = testEnv.authenticatedContext("5555555", { email: "5555555@kmuh.org.tw", staffId: "5555555" });
  const ctxGanNew = testEnv.authenticatedContext("6666666", { email: "6666666@kmuh.org.tw", staffId: "6666666" });
  const ctxConvener = testEnv.authenticatedContext("7777777", { email: "7777777@kmuh.org.tw", staffId: "7777777" });
  const dbU = unauth.firestore();
  const dbA = ctxA.firestore();
  const dbB = ctxB.firestore();
  const dbM = ctxMgr.firestore();
  const dbSup = ctxSup.firestore();
  const dbAdmin = ctxAdmin.firestore();
  const dbGanOld = ctxGanOld.firestore();
  const dbGanNew = ctxGanNew.firestore();
  const dbConvener = ctxConvener.firestore();

  console.log("== 未登入 ==");
  await check("未登入建 reviewTasks 應擋", assertFails(setDoc(doc(dbU, "reviewTasks", "x1"), baseTask())));
  await check("未登入建 reviewRecords 應擋", assertFails(setDoc(doc(dbU, "reviewRecords", "x1"), baseRecord())));
  await check("未登入建 mailLogs 應放行（設計如此）", assertSucceeds(setDoc(doc(dbU, "mailLogs", "m1"), { staffId: "930462", result: "sent", source: "client", at: serverTimestamp() })));

  console.log("== reviewRecords create ==");
  await check("非本人建他人 reviewRecord 應擋", assertFails(setDoc(doc(dbA, "reviewRecords", "taskC_c002"), baseRecord({ reviewerId: "3333333" }))));
  await check("本人建自己 reviewRecord 應放行", assertSucceeds(setDoc(doc(dbA, "reviewRecords", "taskC_c001"), baseRecord())));
  await check("缺 uniqueKey 鍵應擋", assertFails(setDoc(doc(dbA, "reviewRecords", "taskC_c003"), (() => { const r = baseRecord(); delete r.uniqueKey; return r; })())));
  await check("佔用配額 slot ID 卻無 quotaGroupId 應擋", assertFails(setDoc(doc(dbA, "reviewRecords", "g1__slot__1"), baseRecord({ taskId: "taskA" }))));
  await check("配額紀錄帶有效 quotaGroupId 應放行", assertSucceeds(setDoc(doc(dbA, "reviewRecords", "g1__slot__2"), baseRecord({ taskId: "taskA", quotaGroupId: "g1", quotaSlotDocId: "g1__slot__2", quotaCaseNo: 1, version: 1 }))));
  await check("多寫白名單外欄位應擋", assertFails(setDoc(doc(dbA, "reviewRecords", "taskC_c004"), baseRecord({ forged: true }))));

  console.log("== reviewRecords create：匯入形狀（2026-11-23 雙寫死信修復）==");
  // 匯入實際寫入形狀：source import、taskId ""、caseSeq null、全題不適用 rate null、
  // reviewedPersonType／reviewable、管理者 submittedBy ≠ 檔案審查員。
  await check("管理員代匯 import 形狀應放行", assertSucceeds(setDoc(doc(dbAdmin, "reviewRecords", "import_t1"), baseRecord({
    taskId: "", caseSeq: null, rate: null, source: "import",
    reviewedPersonType: "家屬", reviewable: false,
    reviewerId: "2222222", reviewerEmpNo: "2222222", submittedBy: "admin",
  }))));
  // 舊死信重試形狀：佇列裡儲存的舊文件無 uniqueKey 鍵，重試原樣重送；
  // 匯入形狀豁免 uniqueKey 不可省略，否則重試仍被擋。
  await check("管理員代匯 import 形狀（舊死信、缺 uniqueKey）應放行", assertSucceeds(setDoc(doc(dbAdmin, "reviewRecords", "import_t2"), (() => {
    const r = baseRecord({
      taskId: "", caseSeq: null, rate: null, source: "import",
      reviewedPersonType: "其他", reviewedPersonTypeOther: "看護", reviewable: true,
      reviewerId: "3333333", reviewerEmpNo: "3333333", submittedBy: "admin",
    });
    delete r.uniqueKey;
    return r;
  })())));
  // 一般審查員不可藉 import 形狀代寫他人紀錄。
  await check("一般審查員代匯他人 import 形狀應擋", assertFails(setDoc(doc(dbA, "reviewRecords", "import_t3"), baseRecord({
    taskId: "", caseSeq: null, rate: null, source: "import",
    reviewerId: "3333333", reviewerEmpNo: "3333333", submittedBy: "2222222",
  }))));
  // submittedBy 仍須為操作者本人，管理員代匯也不例外。
  await check("管理員代匯但 submittedBy 非本人應擋", assertFails(setDoc(doc(dbAdmin, "reviewRecords", "import_t4"), baseRecord({
    taskId: "", caseSeq: null, rate: null, source: "import",
    reviewerId: "2222222", reviewerEmpNo: "2222222", submittedBy: "2222222",
  }))));
  // source 只允許 'import'，其他值不在白名單。
  await check("source 寫非 import 值應擋", assertFails(setDoc(doc(dbA, "reviewRecords", "import_t5"), baseRecord({ source: "manual" }))));
  // reviewable 須為布林，字串應擋。
  await check("reviewable 寫字串應擋", assertFails(setDoc(doc(dbA, "reviewRecords", "import_t6"), baseRecord({ reviewable: "yes" }))));
  // caseSeq／rate 寫 null 應放行（其餘數字欄位仍須為數字）。
  await check("caseSeq／rate 為 null 應放行", assertSucceeds(setDoc(doc(dbA, "reviewRecords", "taskC_c005"), baseRecord({ caseSeq: null, rate: null }))));
  await check("year 寫字串仍應擋", assertFails(setDoc(doc(dbA, "reviewRecords", "taskC_c006"), baseRecord({ year: "2026" }))));

  console.log("== 讀取範圍 ==");
  await check("本人審查員可讀自己的紀錄", assertSucceeds(getDoc(doc(dbA, "reviewRecords", "recA"))));
  await check("無關單位審查員不可讀他人紀錄", assertFails(getDoc(doc(dbB, "reviewRecords", "recA"))));
  await check("督導可讀轄區紀錄", assertSucceeds(getDoc(doc(dbSup, "reviewRecords", "recA"))));
  await check("審查員可讀自己被指派任務", assertSucceeds(getDoc(doc(dbA, "reviewTasks", "taskC"))));
  await check("無關單位審查員不可讀他人任務", assertFails(getDoc(doc(dbB, "reviewTasks", "taskC"))));
  await check("申請人可讀自己的修正申請", assertSucceeds(getDoc(doc(dbA, "reviewEditRequests", "reqA"))));
  await check("其他人不可讀他人修正申請", assertFails(getDoc(doc(dbB, "reviewEditRequests", "reqA"))));
  await check("草稿建立者可讀草稿", assertSucceeds(getDoc(doc(dbA, "reviewDrafts", "draftA"))));
  await check("其他人不可讀他人草稿", assertFails(getDoc(doc(dbB, "reviewDrafts", "draftA"))));
  await check("CAPA 負責人可讀案件", assertSucceeds(getDoc(doc(dbA, "capa", "capaOther"))));
  await check("無關人員不可讀 CAPA", assertFails(getDoc(doc(dbB, "capa", "capaOther"))));
  await check("非鎖擁有者不可讀名額鎖", assertFails(getDoc(doc(dbB, "reviewReservations", "lockA"))));

  console.log("== Storage 附件 scope ==");
  const attachment = "reviews/recA/attachments/a.png";
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await uploadBytes(ref(ctx.storage(BUCKET), attachment), new Uint8Array([1, 2, 3]), { contentType: "image/png" });
  });
  await check("審查員可讀自己審查附件", assertSucceeds(getBytes(ref(ctxA.storage(BUCKET), attachment), 10)));
  await check("督導可讀轄區審查附件", assertSucceeds(getBytes(ref(ctxSup.storage(BUCKET), attachment), 10)));
  await check("跨單位人員不可讀附件", assertFails(getBytes(ref(ctxB.storage(BUCKET), attachment), 10)));
  await check("跨單位人員不可覆寫附件", assertFails(uploadBytes(ref(ctxB.storage(BUCKET), attachment), new Uint8Array([4]), { contentType: "image/png" })));

  console.log("== reviewRecords update ==");
  await check("本人改自己紀錄應放行", assertSucceeds(updateDoc(doc(dbA, "reviewRecords", "recA"), { totalScore: 2, lastModifiedAt: serverTimestamp(), lastModifiedBy: "2222222" })));
  await check("非本人改他人紀錄應擋", assertFails(updateDoc(doc(dbB, "reviewRecords", "recA"), { totalScore: 3 })));
  await check("排程管理者改他人紀錄應放行（封存核准）", assertSucceeds(updateDoc(doc(dbM, "reviewRecords", "recA"), { totalScore: 4, lastModifiedAt: serverTimestamp(), lastModifiedBy: "1111111" })));
  await check("改快照欄位（indicatorId）應擋", assertFails(updateDoc(doc(dbA, "reviewRecords", "recA"), { indicatorId: "IND2" })));

  console.log("== reviewTasks ==");
  await check("排程管理者幫他人建任務應放行", assertSucceeds(setDoc(doc(dbM, "reviewTasks", "t-mgr"), baseTask({ reviewerId: "3333333" }))));
  await check("一般審查員幫他人建任務應擋", assertFails(setDoc(doc(dbA, "reviewTasks", "t-a"), baseTask({ reviewerId: "3333333" }))));
  await check("一般審查員建自己任務應放行", assertSucceeds(setDoc(doc(dbA, "reviewTasks", "t-self"), baseTask({}))));
  await check("非本人改他人任務狀態應擋", assertFails(updateDoc(doc(dbB, "reviewTasks", "taskC"), { status: "done", completedAt: serverTimestamp() })));
  await check("本人改自己任務狀態應放行", assertSucceeds(updateDoc(doc(dbA, "reviewTasks", "taskC"), { status: "done", completedAt: serverTimestamp() })));
  await check("非本人同步配額組任務狀態應放行（carve-out）", assertSucceeds(updateDoc(doc(dbB, "reviewTasks", "taskA"), { status: "done", completedAt: serverTimestamp() })));
  await check("配額同步改狀態以外欄位應擋", assertFails(updateDoc(doc(dbB, "reviewTasks", "taskA"), { status: "done", caseCount: 99 })));
  await check("一般審查員刪任務應擋", assertFails(deleteDoc(doc(dbA, "reviewTasks", "taskDel"))));
  await check("排程管理者刪任務應放行", assertSucceeds(deleteDoc(doc(dbM, "reviewTasks", "taskDel"))));

  console.log("== auditLogs ==");
  const validAudit = () => ({ actor: "2222222", actorName: "審查員A", action: "測試", targetType: "reviewRecord", targetId: "recA", detail: "ok", createdAt: serverTimestamp() });
  await check("有效稽核應放行", assertSucceeds(setDoc(doc(dbA, "auditLogs", "a1"), validAudit())));
  await check("多寫白名單外欄位應擋", assertFails(setDoc(doc(dbA, "auditLogs", "a2"), { ...validAudit(), forged: "x" })));
  await check("detail 超長（20000 字）應擋", assertFails(setDoc(doc(dbA, "auditLogs", "a3"), { ...validAudit(), detail: "x".repeat(20000) })));
  await check("缺 createdAt 應擋", assertFails(setDoc(doc(dbA, "auditLogs", "a4"), (() => { const a = validAudit(); delete a.createdAt; return a; })())));
  // v1.89.11：登入歷程新欄位
  await check("登入事件（新欄位 ip／userAgent／actionCode）應放行", assertSucceeds(setDoc(doc(dbA, "auditLogs", "a-login"), { ...validAudit(), action: "登入", actionCode: "auth.login", targetType: "auth", targetId: "2222222", ip: "203.0.113.1", userAgent: "Mozilla/5.0" })));
  await check("登出事件（actionCode auth.logout）應放行", assertSucceeds(setDoc(doc(dbA, "auditLogs", "a-logout"), { ...validAudit(), action: "登出", actionCode: "auth.logout", targetType: "auth", targetId: "2222222", ip: "" })));
  await check("ip 超長（46 字）應擋", assertFails(setDoc(doc(dbA, "auditLogs", "a-ip-long"), { ...validAudit(), ip: "1".repeat(46) })));
  await check("userAgent 超長（501 字）應擋", assertFails(setDoc(doc(dbA, "auditLogs", "a-ua-long"), { ...validAudit(), userAgent: "x".repeat(501) })));
  await check("未登入寫操作類稽核事件應擋", assertFails(setDoc(doc(dbU, "auditLogs", "a-unauth"), validAudit())));

  console.log("== authLoginAttempts（v1.89.11 登入失敗紀錄）==");
  const validAttempt = () => ({ attemptedStaffId: "930462", failureCode: "invalid-credential", reason: "", ip: "203.0.113.1", userAgent: "Mozilla/5.0", createdAt: serverTimestamp() });
  await check("未登入寫登入失敗應放行", assertSucceeds(setDoc(doc(dbU, "authLoginAttempts", "att-new"), validAttempt())));
  await check("未登入寫登入失敗多寫欄位應擋", assertFails(setDoc(doc(dbU, "authLoginAttempts", "att-forged"), { ...validAttempt(), forged: "x" })));
  await check("登入失敗 attemptedStaffId 超長應擋", assertFails(setDoc(doc(dbU, "authLoginAttempts", "att-long"), { ...validAttempt(), attemptedStaffId: "1".repeat(33) })));
  await check("登入失敗缺 createdAt 應擋", assertFails(setDoc(doc(dbU, "authLoginAttempts", "att-no-ts"), (() => { const a = validAttempt(); delete a.createdAt; return a; })())));
  await check("一般登入者讀登入失敗紀錄應擋", assertFails(getDoc(doc(dbA, "authLoginAttempts", "att1"))));
  await check("管理員讀登入失敗紀錄應放行", assertSucceeds(getDoc(doc(dbAdmin, "authLoginAttempts", "att1"))));
  await check("登入失敗紀錄不可更新", assertFails(updateDoc(doc(dbAdmin, "authLoginAttempts", "att1"), { reason: "竄改" })));

  console.log("== personalDataQueryLogs（NQMIS 三項 (c) 個人資料查詢紀錄）==");
  const validPdq = () => ({ actor: "2222222", actorName: "審查員A", targetStaffId: "9999999", targetName: "受審者", purpose: "結果下鑽（個人審查結果）", ip: "203.0.113.1", authCode: "", status: "未授權查閱", source: "結果下鑽", queriedAt: serverTimestamp() });
  await check("有效查詢紀錄應放行", assertSucceeds(setDoc(doc(dbA, "personalDataQueryLogs", "pdq1"), validPdq())));
  await check("查詢紀錄多寫白名單外欄位應擋", assertFails(setDoc(doc(dbA, "personalDataQueryLogs", "pdq2"), { ...validPdq(), forged: "x" })));
  await check("查詢紀錄缺用途應擋", assertFails(setDoc(doc(dbA, "personalDataQueryLogs", "pdq3"), (() => { const r = validPdq(); delete r.purpose; return r; })())));
  await check("查詢紀錄缺 queriedAt 應擋", assertFails(setDoc(doc(dbA, "personalDataQueryLogs", "pdq4"), (() => { const r = validPdq(); delete r.queriedAt; return r; })())));
  await check("未登入寫查詢紀錄應擋", assertFails(setDoc(doc(dbU, "personalDataQueryLogs", "pdq5"), validPdq())));
  await check("一般登入者讀查詢紀錄應擋", assertFails(getDoc(doc(dbA, "personalDataQueryLogs", "pdq1"))));
  await check("管理員讀查詢紀錄應放行", assertSucceeds(getDoc(doc(dbAdmin, "personalDataQueryLogs", "pdq1"))));
  await check("查詢紀錄不可更新", assertFails(updateDoc(doc(dbAdmin, "personalDataQueryLogs", "pdq1"), { status: "已授權" })));
  await check("查詢紀錄不可刪除", assertFails(deleteDoc(doc(dbAdmin, "personalDataQueryLogs", "pdq1"))));

  console.log("== docReviewMailLogs（NQMIS 三項 (b) 彙整寄信紀錄）==");
  await check("用戶端建寄信紀錄應擋（僅服務帳號寫入）", assertFails(setDoc(doc(dbAdmin, "docReviewMailLogs", "drm1"), { sentAt: serverTimestamp(), toStaffId: "2222222", toEmail: "2222222@kmuh.org.tw", docIds: ["gd1"], count: 1, result: "sent" })));
  await check("一般登入者讀寄信紀錄應擋", assertFails(getDoc(doc(dbA, "docReviewMailLogs", "drm1"))));

  console.log("== users ==");
  await check("本人改自己職稱應擋", assertFails(updateDoc(doc(dbA, "users", "2222222"), { title: "護理長" })));
  await check("本人改自己姓名應放行", assertSucceeds(updateDoc(doc(dbA, "users", "2222222"), { name: "審查員A2" })));
  await check("管理員改他人職稱應放行", assertSucceeds(updateDoc(doc(dbAdmin, "users", "2222222"), { title: "護理長" })));

  console.log("== reviewReservations / schedules / capa ==");
  await check("非擁有者刪他人預約鎖應擋", assertFails(deleteDoc(doc(dbB, "reviewReservations", "lockA"))));
  await check("擁有者刪自己預約鎖應放行", assertSucceeds(deleteDoc(doc(dbA, "reviewReservations", "lockA"))));
  await check("一般審查員建 schedules 應擋", assertFails(setDoc(doc(dbA, "schedules", "s1"), { indicatorId: "IND1" })));
  await check("排程管理者建 schedules 應放行", assertSucceeds(setDoc(doc(dbM, "schedules", "s1"), { indicatorId: "IND1" })));
  await check("一般審查員刪 schedules 應擋", assertFails(deleteDoc(doc(dbA, "schedules", "schedDel"))));
  await check("管理員刪 schedules 應放行", assertSucceeds(deleteDoc(doc(dbAdmin, "schedules", "schedDel"))));
  await check("案件負責人建 capa 應放行", assertSucceeds(setDoc(doc(dbA, "capa", "c1"), { ownerId: "2222222", writerId: "3333333", title: "案" })));
  await check("無關人員建 capa 應擋", assertFails(setDoc(doc(dbB, "capa", "c2"), { ownerId: "2222222", writerId: "2222222", title: "案" })));
  // P0.1（v1.86.2）：capa update 只認原文件 owner／writer，自認 owner 應擋
  await check("非 owner 更新含自認 owner 的 capa 應擋（N1）", assertFails(updateDoc(doc(dbB, "capa", "capaOther"), { ownerId: "3333333", title: "竄改" })));
  await check("無關人員改他人 capa 應擋", assertFails(updateDoc(doc(dbB, "capa", "capaOther"), { title: "竄改" })));
  await check("原 owner 改自己 capa 應放行", assertSucceeds(updateDoc(doc(dbA, "capa", "capaOther"), { title: "修正" })));
  await check("原 writer 改 capa 應放行", assertSucceeds(updateDoc(doc(dbB, "capa", "capaOwner"), { title: "修正" })));
  await check("督導改他人 capa 應放行", assertSucceeds(updateDoc(doc(dbSup, "capa", "capaOther"), { title: "督導修正" })));
  await check("排程管理者改他人 capa 應放行", assertSucceeds(updateDoc(doc(dbM, "capa", "capaOther"), { title: "管理者修正" })));

  console.log("== guidelineDocs／versions：幹事新舊名並認（2026-12-06，I1）==");
  await check("舊名幹事寫文件主檔應放行", assertSucceeds(setDoc(doc(dbGanOld, "guidelineDocs", "g-old"), { name: "舊名檔" })));
  await check("舊名幹事寫文件版本子集合應放行", assertSucceeds(setDoc(doc(dbGanOld, "guidelineDocs", "g-old", "versions", "v1.0__覆蓋前-20261206-031448"), { v: 1 })));
  await check("新名幹事寫文件版本子集合應放行", assertSucceeds(setDoc(doc(dbGanNew, "guidelineDocs", "g-new", "versions", "v1"), { v: 1 })));
  await check("管理員寫文件版本子集合應放行", assertSucceeds(setDoc(doc(dbAdmin, "guidelineDocs", "g-adm", "versions", "v1"), { v: 1 })));
  await check("一般審查員寫文件版本子集合應擋", assertFails(setDoc(doc(dbA, "guidelineDocs", "g-no", "versions", "v1"), { v: 1 })));

  console.log("== units 類別欄位（v1.89.34）：幹事以上可寫 category，一般人員不可寫 ==");
  await check("幹事建含 category 的單位應放行", assertSucceeds(setDoc(doc(dbGanNew, "units", "U9"), { name: "9B 病房", category: "病房" })));
  await check("幹事改單位 category 應放行", assertSucceeds(updateDoc(doc(dbGanOld, "units", "U1"), { category: "病房" })));
  await check("一般審查員寫單位應擋", assertFails(setDoc(doc(dbA, "units", "U8"), { name: "8A 病房", category: "病房" })));
  await check("未登入讀單位應擋", assertFails(getDoc(doc(dbU, "units", "U1"))));

  console.log("== announcements（v1.89.47，Q1 A）：召集人可建站內公告，刪除仍限管理員 ==");
  const validAnnouncement = () => ({ title: "核准公告", content: "文件核准生效", createdBy: "7777777", createdAt: serverTimestamp(), updatedAt: serverTimestamp(), readBy: [] });
  await check("召集人建站內公告應放行", assertSucceeds(setDoc(doc(dbConvener, "announcements", "an-conv"), validAnnouncement())));
  await check("管理員建站內公告應放行", assertSucceeds(setDoc(doc(dbAdmin, "announcements", "an-adm"), validAnnouncement())));
  await check("一般審查員建站內公告應擋", assertFails(setDoc(doc(dbA, "announcements", "an-a"), validAnnouncement())));
  await check("召集人刪站內公告應擋（刪除仍限管理員）", assertFails(deleteDoc(doc(dbConvener, "announcements", "an-conv"))));
  await check("管理員刪站內公告應放行", assertSucceeds(deleteDoc(doc(dbAdmin, "announcements", "an-adm"))));

  console.log("== 管理員全權 ==");
  await check("管理員建他人 reviewTasks 應放行", assertSucceeds(setDoc(doc(dbAdmin, "reviewTasks", "t-admin"), baseTask({ reviewerId: "3333333" }))));
  await check("管理員刪 reviewRecords 應放行", assertSucceeds(deleteDoc(doc(dbAdmin, "reviewRecords", "recA"))));

  console.log(`\n結果：${pass} 通過，${fail} 失敗`);
  await testEnv.cleanup();
  process.exit(fail ? 1 : 0);
}

main().catch((e) => {
  console.error("測試執行錯誤：", e);
  process.exit(2);
});
