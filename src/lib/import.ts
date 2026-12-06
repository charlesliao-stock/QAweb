/**
 * 指標批次新增匯入：CSV 解析、基本資料／審核表匯入驗證、範本資料（v1.20）。
 *
 * 本檔零依賴、不碰 DOM、不碰 Firestore，可在 node 直接單元測試。
 * xlsx 檔案讀取由呼叫端（XLSX 套件）完成後傳入 string[][]。
 */
import {
  emptyTenSteps,
  INDICATOR_SUBCATEGORIES,
  validateBasicThreshold,
  type AuditFormValue,
  type OptionSet,
  type TenSteps,
} from "./indicators";
import { parseImportDate } from "./dateParse";
import { pad2 } from "./ym";

/* ================= CSV 解析（RFC4180：引號、逗號、換行） ================= */

/** 解析 CSV 文字為列陣列（跳過檔尾空列）。 */
export function parseCSV(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let i = 0;
  const pushField = () => {
    row.push(field);
    field = "";
  };
  const pushRow = () => {
    pushField();
    rows.push(row);
    row = [];
  };
  while (i < src.length) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 2;
        } else {
          inQuotes = false;
          i++;
        }
      } else {
        field += ch;
        i++;
      }
    } else if (ch === '"') {
      inQuotes = true;
      i++;
    } else if (ch === ",") {
      pushField();
      i++;
    } else if (ch === "\r") {
      if (src[i + 1] === "\n") i++;
      pushRow();
      i++;
    } else if (ch === "\n") {
      pushRow();
      i++;
    } else {
      field += ch;
      i++;
    }
  }
  // 檔尾殘值（無換行結尾的最後一列）
  if (field !== "" || row.length > 0) pushRow();
  // 移除全空列（例如檔尾多餘換行）
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

/** xlsx sheet_to_json({header:1}) 產出正規化為字串陣列。
 * Date 物件（cellDates 讀取的日期格）轉為 YYYY-MM-DD 字串（取本地日期，
 * 避免 UTC 換日），其餘照原樣轉字串。 */
export function normalizeSheetRows(rows: unknown[][]): string[][] {
  const fmtDate = (d: Date) =>
    `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(
      d.getDate(),
    )}`;
  return rows
    .map((r) =>
      (Array.isArray(r) ? r : []).map((c) =>
        c == null
          ? ""
          : c instanceof Date
            ? fmtDate(c)
            : String(c).trim(),
      ),
    )
    .filter((r) => r.some((c) => c !== ""));
}

/** 陣列 → CSV 文字（需要引號的欄位自動加引號；呼叫端另加 BOM 下載）。 */
export function toCSV(rows: string[][]): string {
  const esc = (c: string) =>
    /[",\n\r]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c;
  return rows.map((r) => r.map(esc).join(",")).join("\r\n");
}

/* ================= 共用小工具 ================= */

/** 負責人職編：多位以 、 、 , ; 任一分隔。 */
export function splitOwners(raw: string): string[] {
  return raw
    .split(/[、，,;；\s]+/)
    .map((s) => s.trim())
    .filter((s) => s !== "");
}

/** 選項文字正規化：全形斜線→半形；「是/否」「正確/不正確」兩種寫法都認。 */
export function parseOptionSetLabel(raw: string): OptionSet | null {
  const t = raw.trim().replace(/／/g, "/").replace(/\s+/g, "");
  if (t === "是/否" || t === "正確/不正確") return "yes-no";
  if (t === "是/否/不適用" || t === "正確/不正確/不適用") return "yes-no-na";
  return null;
}

/** 選項集→匯入／匯出用的「正確/不正確」文字。 */
export function optionSetToCorrectLabel(set: OptionSet): string {
  return set === "yes-no" ? "正確/不正確" : "正確/不正確/不適用";
}

/** 多值欄位：以全形／半形分號、頓號、逗號分隔。 */
export function splitSemicolonValues(raw: string): string[] {
  return raw
    .split(/[；;、,，\n]+/)
    .map((item) => item.trim())
    .filter((item) => item !== "");
}

/** 開關欄：是→true、否→false，其餘→null（呼叫端報錯）。 */
export function parseYesNo(raw: string): boolean | null {
  const t = raw.trim();
  if (t === "是" || t.toLowerCase() === "true" || t === "1") return true;
  if (t === "否" || t.toLowerCase() === "false" || t === "0") return false;
  return null;
}

/** 標題列正規化：去空白與括號、％，供欄位比對。 */
function headerKey(h: string): string {
  return h
    .trim()
    .replace(/[\s（）()%％；、，;,]/g, "")
    .toLowerCase();
}

const BASIC_HEADER_MAP: Record<string, string> = {
  組別: "groupName",
  編號: "code",
  指標編號: "code",
  指標名稱: "name",
  名稱: "name",
  閾值: "thresholdRaw",
  負責人: "ownersRaw",
  職編: "ownersRaw",
  子類: "subCategoryRaw",
  子類別: "subCategoryRaw",
  制定日期: "createdDateRaw",
  制定日: "createdDateRaw",
  修訂日期: "lastRevisionDateRaw",
  修訂日: "lastRevisionDateRaw",
  審閱日期: "lastReviewDateRaw",
  審閱日: "lastReviewDateRaw",
};

const AUDIT_HEADER_MAP: Record<string, string> = {
  組別: "indicatorGroup",
  指標編號: "code",
  編號: "code",
  題目: "itemText",
  指標項目: "itemText",
  選項: "optionSetRaw",
  分組: "groupName",
  審核指引: "guidance",
  指引: "guidance",
  常見錯誤: "commonErrors",
};

function mapHeaders(
  headerRow: string[],
  dict: Record<string, string>,
): { col: Record<string, number> } {
  const col: Record<string, number> = {};
  headerRow.forEach((h, i) => {
    const k = dict[headerKey(h)];
    if (k && col[k] === undefined) {
      col[k] = i;
      return;
    }
    // 欄頭帶括號說明時（如「常見錯誤（以；分隔，可留白）」），以前綴對應
    const prefix = Object.keys(dict).find((dk) => headerKey(h).startsWith(dk));
    if (prefix && col[dict[prefix]] === undefined) col[dict[prefix]] = i;
  });
  return { col };
}

/* ================= 基本資料匯入 ================= */

export interface BasicImportRowInput {
  lineNo: number;
  groupName: string;
  code: string;
  name: string;
  thresholdRaw: string;
  ownersRaw: string;
  /** 子類（選填；須為結構類／過程類／結果類，否則清空＋警告）。 */
  subCategoryRaw: string;
  /** 制定／修訂／審閱日期原文（選填；與文件匯入同一解析：YYYY-MM-DD、YYYY/M/D、
   * YYYY/MM（當月 1 日）、Excel 序號、民國年、YYYYMMDD、中文年月日等，無法解析則清空＋警告）。 */
  createdDateRaw: string;
  lastRevisionDateRaw: string;
  lastReviewDateRaw: string;
}

export interface BasicImportRowResult {
  lineNo: number;
  ok: boolean;
  errors: string[];
  /** 不擋列的提醒（子類／日期填錯時清空並警告，見 validateBasicRows）。 */
  warnings: string[];
  values: {
    groupId: string;
    code: string;
    name: string;
    threshold: number;
    owners: string[];
    subCategory: string;
    createdDate: string;
    lastRevisionDate: string;
    lastReviewDate: string;
  } | null;
}

/**
 * 匯入日期正規化（v1.89.34：改用與文件匯入共用的 parseImportDate，
 * 接受 YYYY-MM-DD／YYYY/M/D、YYYY/MM（視為當月 1 日）、Excel 序號、民國年、
 * YYYYMMDD、中文年月日、時間尾巴、全形字元；無效日期回空字串）。
 * 舊版只認 YYYY-MM-DD／YYYY/M/D，其餘格式全被丟成空字串。
 */
export function parseBasicImportDate(value: string): string {
  return parseImportDate(value);
}

/** 基本資料匯入檔：第一列標題列 → 資料列（lineNo 為檔案實際列號）。 */
export function parseBasicSheet(rows: string[][]): {
  headerErrors: string[];
  data: BasicImportRowInput[];
} {
  if (rows.length === 0)
    return { headerErrors: ["檔案為空，請使用範本格式"], data: [] };
  const { col } = mapHeaders(rows[0], BASIC_HEADER_MAP);
  const required = ["groupName", "code", "name", "thresholdRaw", "ownersRaw"];
  const missingRequired = required.filter((k) => col[k] === undefined);
  if (missingRequired.length > 0) {
    const labels = ["組別", "編號", "指標名稱", "閾值(%)", "負責人"];
    return {
      headerErrors: [
        `缺少欄位：${missingRequired
          .map((k) => labels[required.indexOf(k)])
          .join("、")}（請下載範本對照標題列）`,
      ],
      data: [],
    };
  }
  const data: BasicImportRowInput[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const get = (k: string) => r[col[k]] ?? "";
    if (
      get("groupName") === "" &&
      get("code") === "" &&
      get("name") === "" &&
      get("thresholdRaw") === "" &&
      get("ownersRaw") === "" &&
      get("subCategoryRaw") === "" &&
      get("createdDateRaw") === "" &&
      get("lastRevisionDateRaw") === "" &&
      get("lastReviewDateRaw") === ""
    )
      continue;
    data.push({
      lineNo: i + 1,
      groupName: get("groupName"),
      code: get("code"),
      name: get("name"),
      thresholdRaw: get("thresholdRaw"),
      ownersRaw: get("ownersRaw"),
      subCategoryRaw: get("subCategoryRaw"),
      createdDateRaw: get("createdDateRaw"),
      lastRevisionDateRaw: get("lastRevisionDateRaw"),
      lastReviewDateRaw: get("lastReviewDateRaw"),
    });
  }
  return { headerErrors: [], data };
}

/**
 * 負責人 token 解析（v1.89.37：職編優先、姓名次之），沿用審查結果匯入的
 * resolvePersonCell（v1.88.46）：
 * - resolved → 職編；
 * - ambiguous（姓名重名）→ 警告並取第一筆（候選職編列於警告供辨認）；
 * - mismatch（姓名與職編不符）→ 警告並依職編匯入；
 * - not-found → 警告並保留原文 token 匯入，不擋列（沿用文件匯入寬鬆行為；
 *   清單顯示層查無人員時顯示原文，不會破版）。
 * 回傳去重後的 owners（同一人以職編＋姓名各寫一次時只留一筆）。
 */
function resolveOwnerTokens(
  tokens: string[],
  staffList: StaffEntry[],
): { owners: string[]; warnings: string[] } {
  const staffById = new Map<string, StaffEntry>();
  const staffByIdLower = new Map<string, StaffEntry>();
  for (const s of staffList) {
    if (!staffById.has(s.id)) staffById.set(s.id, s);
    const lower = s.id.toLowerCase();
    if (!staffByIdLower.has(lower)) staffByIdLower.set(lower, s);
  }
  const staffByName = buildStaffNameIndex(staffList);
  const owners: string[] = [];
  const warnings: string[] = [];
  for (const token of tokens) {
    const res = resolvePersonCell(token, staffById, staffByIdLower, staffByName);
    if (res.status === "resolved") {
      owners.push(res.empNo);
    } else if (res.status === "ambiguous") {
      const first = res.candidates[0];
      owners.push(first.id);
      warnings.push(
        `負責人「${res.inputName}」姓名重複（對應 ${res.candidates.length} 位人員：${res.candidates.map((c) => c.id).join("、")}），已取第一位 ${first.id}`,
      );
    } else if (res.status === "mismatch") {
      owners.push(res.inputEmpNo);
      warnings.push(
        `負責人「${res.inputName}（${res.inputEmpNo}）」姓名與職編不符，已依職編 ${res.inputEmpNo} 匯入`,
      );
    } else {
      // not-found：警告並保留原文匯入，不擋列。
      owners.push(token);
      warnings.push(`負責人「${token}」在人員名單內查無此人，已保留原文匯入`);
    }
  }
  return { owners: [...new Set(owners)], warnings };
}

/**
 * 逐列驗證基本資料（組別名稱須存在、編號不重複、閾值規則、負責人須存在）。
 * v1.21：編號唯一改為 (groupId, code)（複合文件 ID），existingCodes 為
 * 複合 ID 集合；不同組別同編號不再報錯。
 * v1.89.27：子類／三日期為選填——子類不在結構類／過程類／結果類時清空＋警告
 * （不擋列，比照文件子類匯入）；日期無法解析時清空＋警告（不擋列）。
 * v1.89.37：負責人職編優先、姓名次之（staffList 有傳才啟用姓名反查；
 * 未傳維持舊 staffHas 行為）。詳見 resolveOwnerTokens。
 */
export function validateBasicRows(
  data: BasicImportRowInput[],
  ctx: {
    groupByName: Map<string, string>;
    existingCodes: Set<string>;
    staffHas: (id: string) => boolean;
    staffLoaded: boolean;
    /** 人員清單（有傳才啟用負責人姓名反查；未傳維持舊行為）。 */
    staffList?: StaffEntry[];
  },
): BasicImportRowResult[] {
  const seen = new Set<string>();
  return data.map((r) => {
    const errors: string[] = [];
    const warnings: string[] = [];
    const groupName = r.groupName.trim();
    let groupId = ctx.groupByName.get(groupName) ?? "";
    if (!groupId) errors.push(`組別「${groupName || "（空白）"}」不存在`);
    const code = r.code.trim();
    const compositeKey = `${groupId}__${code}`;
    if (!code) errors.push("編號未填");
    else if (seen.has(compositeKey))
      errors.push(`編號 ${code} 在組別「${groupName}」內重複`);
    else if (ctx.existingCodes.has(compositeKey))
      errors.push(`編號 ${code} 在組別「${groupName}」內已存在`);
    seen.add(compositeKey);
    if (!r.name.trim()) errors.push("指標名稱未填");
    let threshold = 0;
    const thRaw = r.thresholdRaw.trim();
    if (!/^\d+$/.test(thRaw)) {
      errors.push("閾值須為正整數");
    } else {
      threshold = Number(thRaw);
      const thErr = validateBasicThreshold(threshold);
      if (thErr) errors.push(thErr);
    }
    let owners = splitOwners(r.ownersRaw);
    if (owners.length === 0) {
      errors.push("負責人未填");
    } else if (ctx.staffLoaded) {
      if (ctx.staffList) {
        // v1.89.37：職編優先、姓名次之；重名／查無皆警告、不擋列。
        const resolved = resolveOwnerTokens(owners, ctx.staffList);
        owners = resolved.owners;
        warnings.push(...resolved.warnings);
      } else {
        const unknown = owners.filter((id) => !ctx.staffHas(id));
        if (unknown.length > 0)
          errors.push(`負責人職編不存在：${unknown.join("、")}`);
      }
    }
    // 子類／三日期（選填）：錯值清空＋警告，不擋列。
    const subCategoryRaw = (r.subCategoryRaw ?? "").trim();
    let subCategory = "";
    if (subCategoryRaw) {
      if ((INDICATOR_SUBCATEGORIES as readonly string[]).includes(subCategoryRaw)) {
        subCategory = subCategoryRaw;
      } else {
        warnings.push(`子類「${subCategoryRaw}」不在結構類／過程類／結果類，已清空`);
      }
    }
    const dateOf = (raw: string, label: string): string => {
      const value = (raw ?? "").trim();
      if (!value) return "";
      const parsed = parseBasicImportDate(value);
      if (!parsed) warnings.push(`${label}「${value}」無法解析，已清空`);
      return parsed;
    };
    const createdDate = dateOf(r.createdDateRaw, "制定日期");
    const lastRevisionDate = dateOf(r.lastRevisionDateRaw, "修訂日期");
    const lastReviewDate = dateOf(r.lastReviewDateRaw, "審閱日期");
    if (errors.length > 0) return { lineNo: r.lineNo, ok: false, errors, warnings, values: null };
    return {
      lineNo: r.lineNo,
      ok: true,
      errors: [],
      warnings,
      values: { groupId, code, name: r.name.trim(), threshold, owners, subCategory, createdDate, lastRevisionDate, lastReviewDate },
    };
  });
}

/* ================= 審核表匯入 ================= */

export interface AuditImportRowInput {
  lineNo: number;
  /** 指標所屬組別名稱（v1.22：與編號一併對應批次表格中的列） */
  indicatorGroup: string;
  code: string;
  itemText: string;
  optionSetRaw: string;
  groupName: string;
  guidance: string;
  commonErrors: string[];
}

export interface AuditImportRowResult {
  lineNo: number;
  ok: boolean;
  errors: string[];
  values: {
    indicatorGroup: string;
    code: string;
    itemText: string;
    optionSet: OptionSet;
    groupName: string;
    guidance: string;
    commonErrors: string[];
  } | null;
}

/** 審核表匯入檔：第一列標題列 → 資料列（v1.22 欄位順序：組別、指標編號、分組、題目、選項、審核指引）。 */
export function parseAuditSheet(rows: string[][]): {
  headerErrors: string[];
  data: AuditImportRowInput[];
} {
  if (rows.length === 0)
    return { headerErrors: ["檔案為空，請使用範本格式"], data: [] };
  const { col } = mapHeaders(rows[0], AUDIT_HEADER_MAP);
  const required = ["indicatorGroup", "code", "itemText", "optionSetRaw"];
  const missingRequired = required.filter((k) => col[k] === undefined);
  if (missingRequired.length > 0) {
    const labels = ["組別", "指標編號", "題目", "選項"];
    return {
      headerErrors: [
        `缺少欄位：${missingRequired
          .map((k) => labels[required.indexOf(k)])
          .join("、")}（請下載範本對照標題列）`,
      ],
      data: [],
    };
  }
  const data: AuditImportRowInput[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const get = (k: string) => r[col[k]] ?? "";
    if (
      get("indicatorGroup") === "" &&
      get("code") === "" &&
      get("itemText") === "" &&
      get("optionSetRaw") === "" &&
      get("groupName") === "" &&
      get("guidance") === "" &&
      get("commonErrors") === ""
    )
      continue;
    data.push({
      lineNo: i + 1,
      indicatorGroup: get("indicatorGroup"),
      code: get("code"),
      itemText: get("itemText"),
      optionSetRaw: get("optionSetRaw"),
      groupName: get("groupName"),
      guidance: get("guidance"),
      commonErrors: splitSemicolonValues(get("commonErrors")),
    });
  }
  return { headerErrors: [], data };
}

/**
 * 逐列驗證審核表（v1.22：以「組別＋編號」對應批次表格中的列、題目必填、
 * 選項二選一）。batchByCode：編號 → 批次表格中該編號的組別名稱清單。
 */
export function validateAuditRows(
  data: AuditImportRowInput[],
  ctx: { batchByCode: Map<string, string[]> },
): AuditImportRowResult[] {
  return data.map((r) => {
    const errors: string[] = [];
    const code = r.code.trim();
    const indicatorGroup = r.indicatorGroup.trim();
    if (!code) errors.push("指標編號未填");
    else if (!ctx.batchByCode.has(code)) {
      errors.push(`編號 ${code} 不在批次表格中`);
    } else if (!indicatorGroup) {
      errors.push("組別未填");
    } else if (!ctx.batchByCode.get(code)!.includes(indicatorGroup)) {
      errors.push(
        `編號 ${code} 在批次表格中的組別為「${ctx.batchByCode
          .get(code)!
          .join("、")}」，與檔案組別「${indicatorGroup}」不符`,
      );
    }
    if (!r.itemText.trim()) errors.push("題目未填");
    const optionSet = parseOptionSetLabel(r.optionSetRaw);
    if (!optionSet)
      errors.push("選項須填「正確/不正確」或「正確/不正確/不適用」");
    if (errors.length > 0 || !optionSet)
      return { lineNo: r.lineNo, ok: false, errors, values: null };
    return {
      lineNo: r.lineNo,
      ok: true,
      errors: [],
      values: {
        indicatorGroup,
        code,
        itemText: r.itemText.trim(),
        optionSet,
        groupName: r.groupName.trim(),
        guidance: r.guidance.trim(),
        commonErrors: r.commonErrors,
      },
    };
  });
}

/* ================= 範本 ================= */

export const BASIC_TEMPLATE_HEADERS = [
  "組別",
  "編號",
  "指標名稱",
  "閾值(%)",
  "負責人",
  "子類",
  "制定日期",
  "修訂日期",
  "審閱日期",
];

export function basicTemplateRows(): string[][] {
  return [
    BASIC_TEMPLATE_HEADERS,
    ["病房組", "QI-001", "手部衛生遵從率", "90", "A12345", "結果類", "2026-01-05", "", ""],
  ];
}

/** 審查題目「常見錯誤」欄標題：讓使用者知道以全形分號「；」分隔、可留白。 */
export const COMMON_ERRORS_HEADER = "常見錯誤（以；分隔，可留白）";

export const AUDIT_TEMPLATE_HEADERS = [
  "組別",
  "指標編號",
  "分組",
  "題目",
  "選項",
  "審查指引",
  COMMON_ERRORS_HEADER,
];

export function auditTemplateRows(): string[][] {
  return [
    AUDIT_TEMPLATE_HEADERS,
    [
      "病房組",
      "QI-001",
      "執行前",
      "接觸病人前執行手部衛生",
      "正確/不正確/不適用",
      "查核接觸病人前是否執行手部衛生",
      "未依七步驟執行；手部未完全乾燥",
    ],
  ];
}

/* ================= 單一／批次審查題目匯入（分組｜題目｜選項｜審查指引｜常見錯誤） ================= */

export interface SingleAuditQuestionInput {
  lineNo: number;
  groupName: string;
  itemText: string;
  optionSetRaw: string;
  guidance: string;
  commonErrors: string[];
}

/**
 * 審查題目工作表（單一匯入與批次 4 表共用）：無組別／編號欄，分組留白＝未分組。
 * 選項認「正確/不正確」「正確/不正確/不適用」與舊的「是／否」兩組寫法。
 */
export function parseSingleAuditQuestionsSheet(rows: string[][]): {
  headerErrors: string[];
  errors: string[];
  data: SingleAuditQuestionInput[];
} {
  if (rows.length === 0)
    return { headerErrors: ["審查題目工作表為空"], errors: [], data: [] };
  const header = rows[0].map((c) => c.trim());
  const need = ["分組", "題目", "選項", "審查指引", "常見錯誤"];
  // 欄頭可能帶括號說明（例如「常見錯誤（以；分隔，可留白）」），以包含比對
  const col = (name: string) => header.findIndex((h) => h.includes(name));
  const missing = need.filter((h) => col(h) < 0);
  if (missing.length > 0)
    return {
      headerErrors: [`審查題目工作表缺少欄位：${missing.join("、")}（請下載範本對照）`],
      errors: [],
      data: [],
    };
  const errors: string[] = [];
  const data: SingleAuditQuestionInput[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const get = (name: string) => r[col(name)] ?? "";
    if (
      get("分組") === "" &&
      get("題目") === "" &&
      get("選項") === "" &&
      get("審查指引") === "" &&
      get("常見錯誤") === ""
    )
      continue;
    const itemText = get("題目").trim();
    const optionSet = parseOptionSetLabel(get("選項"));
    if (!itemText) errors.push(`第 ${i + 1} 列：題目未填`);
    if (!optionSet)
      errors.push(`第 ${i + 1} 列：選項須填「正確/不正確」或「正確/不正確/不適用」`);
    if (!itemText || !optionSet) continue;
    data.push({
      lineNo: i + 1,
      groupName: get("分組").trim(),
      itemText,
      optionSetRaw: get("選項"),
      guidance: get("審查指引").trim(),
      commonErrors: splitSemicolonValues(get("常見錯誤")),
    });
  }
  return { headerErrors: [], errors, data };
}

/* ================= 審核表設定匯入（新模板；項目｜值） ================= */

export interface AuditSettingsValue {
  useQuestionGroups: boolean;
  groupScoring: boolean;
  requireBedNo: boolean;
  useAuditItem: boolean;
  auditItemTitle: string;
  auditItems: string[];
  includeNonNurseReviewee: boolean;
  nonNurseRevieweeOptions: string[];
  revieweeSeparateScoring: boolean;
  showReviewable: boolean;
}

export function emptyAuditSettingsValue(): AuditSettingsValue {
  return {
    useQuestionGroups: false,
    groupScoring: false,
    requireBedNo: false,
    useAuditItem: false,
    auditItemTitle: "",
    auditItems: [],
    includeNonNurseReviewee: false,
    nonNurseRevieweeOptions: [],
    // 分開計分（2026-11-22）：受審者預設開；審查項目不分開計分、只分開統計。
    revieweeSeparateScoring: true,
    showReviewable: false,
  };
}

/**
 * 審核表設定工作表：項目｜值｜說明。開關欄填「是／否」。
 * 注意：受審人員一律必填，「需要受審人員資料」設定已移除，不在樣板內。
 */
export function parseAuditSettingsSheet(rows: string[][]): {
  headerErrors: string[];
  errors: string[];
  value: AuditSettingsValue;
} {
  const value = emptyAuditSettingsValue();
  const errors: string[] = [];
  if (rows.length === 0)
    return { headerErrors: ["審核表設定工作表為空"], errors, value };
  const first = (rows[0][0] ?? "").trim();
  if (first !== "項目")
    return {
      headerErrors: ["審核表設定工作表標題列不符，請下載範本對照"],
      errors,
      value,
    };
  const boolOf = (item: string, raw: string, key: keyof AuditSettingsValue) => {
    const v = parseYesNo(raw);
    if (v === null) {
      errors.push(`「${item}」須填「是」或「否」`);
      return;
    }
    (value as unknown as Record<string, unknown>)[key] = v;
  };
  for (let i = 1; i < rows.length; i++) {
    const item = (rows[i][0] ?? "").trim();
    const raw = (rows[i][1] ?? "").trim();
    if (!item && !raw) continue;
    if (item.startsWith("題目分組")) boolOf(item, raw, "useQuestionGroups");
    else if (item.startsWith("分組計分")) boolOf(item, raw, "groupScoring");
    else if (item.startsWith("需要病人床號")) boolOf(item, raw, "requireBedNo");
    else if (item.startsWith("受審者包含護理師以外"))
      boolOf(item, raw, "includeNonNurseReviewee");
    else if (item.startsWith("受審者分開計分"))
      boolOf(item, raw, "revieweeSeparateScoring");
    else if (item.startsWith("審查項目分開計分")) {
      // 舊版設定已移除（審查項目不分開計分、只分開統計）：舊檔此列忽略，不報錯。
    }
    else if (item.startsWith("顯示是否可進行審查"))
      boolOf(item, raw, "showReviewable");
    else if (item === "審查項目" || item.startsWith("審查項目（開關）"))
      boolOf(item, raw, "useAuditItem");
    else if (item.startsWith("審查項目題目名稱")) value.auditItemTitle = raw;
    else if (item.startsWith("審查項目選項"))
      value.auditItems = splitSemicolonValues(raw);
    else if (item.startsWith("非護理師受審者類別"))
      value.nonNurseRevieweeOptions = splitSemicolonValues(raw);
    else errors.push(`審核表設定項目「${item}」無法辨識`);
  }
  if (value.useAuditItem && !value.auditItemTitle)
    errors.push("審查項目已開啟，請填寫審查項目題目名稱");
  if (value.useAuditItem && value.auditItems.length === 0)
    errors.push("審查項目已開啟，請至少設定一個審查項目選項");
  if (value.includeNonNurseReviewee && value.nonNurseRevieweeOptions.length === 0)
    errors.push("受審者包含護理師以外的人員已開啟，請至少設定一個受審者類別");
  if (
    value.nonNurseRevieweeOptions.some((item) => item === "其他")
  )
    errors.push("非護理師受審者類別不可填「其他」");
  if (value.groupScoring && !value.useQuestionGroups)
    errors.push("分組計分開啟時須同時開啟題目分組");
  return { headerErrors: [], errors, value };
}

export function auditSettingsTemplateRows(): string[][] {
  return [
    ["項目", "值（範例）", "說明"],
    ["題目分組（開關）", "是", "「是」：啟用題目分組"],
    ["分組計分（開關）", "是", "「是」：分組與總分同時各自計分"],
    ["需要病人床號（開關）", "是", "「是」：審查時須填病人床號"],
    ["受審者包含護理師以外的人員（開關）", "是", "「是」：受審者可選非護理師類別"],
    ["受審者分開計分（開關）", "是", "「是」：護理師一組、每個非護理師類別各一組，各組各自判達閾值，總分也同時呈現；預設開"],
    ["顯示是否可進行審查（開關）", "是", "「是」：審核表第 1 題出現「是否可進行審查」"],
    ["審查項目（開關）", "是", "「是」：審核表第 2 題出現審查項目"],
    ["審查項目題目名稱", "引流管種類", "審查項目開關開時必填"],
    ["審查項目選項（以；分隔）", "JP；Pigtail；Hemovac", "手動輸入，每一項為獨立選項"],
    ["非護理師受審者類別（以；分隔）", "家屬；清潔人員", "手動輸入，不含「其他」"],
  ];
}

/** 單一審核表匯入的題目工作表（無組別／編號欄；指標已確定）。 */
export function singleAuditQuestionsTemplateRows(): string[][] {
  return [
    ["分組", "題目", "選項", "審查指引", COMMON_ERRORS_HEADER],
    [
      "置放前評估",
      "確認引流管固定位置正確，無扭曲、受壓",
      "正確/不正確/不適用",
      "查核引流管固定方式是否正確",
      "固定膠帶鬆脫；引流管扭曲",
    ],
    [
      "日常照護",
      "引流管保持通暢，定時擠壓引流管",
      "正確/不正確",
      "查核引流管是否保持通暢，依規定定時擠壓引流管。",
      "",
    ],
  ];
}

/* ================= 10 steps 匯入（步驟｜項目｜內容） ================= */

const TEN_STEP_ITEM: Record<string, keyof TenSteps> = {
  負責單位: "step1",
  照護範圍: "step2",
  照護面: "step3",
  評值: "step7",
  採取行動: "step8",
  評估活動之有效性: "step9",
  溝通: "step10",
};

const STEP6_ITEM: Record<string, string> = {
  個案數: "caseCount",
  審核人員: "auditors",
  審核日期: "auditDate",
  審核方式: "auditMethod",
};

/**
 * 10 steps 工作表：步驟｜項目｜內容。
 * 子指標以 4-1、4-2……標示，每個子指標各 3 列（名稱、分子、分母）；
 * 閾值以步驟 5 獨立列（「閾值 N」對應子指標 N，N=1 為主閾值）；
 * 名稱、分子、分母、閾值缺一不可；整表留白＝略過（回傳 emptyTenSteps、
 * hasContent=false，不報錯）。閾值只認步驟 5 獨立列，4-N 列出現閾值即報錯。
 * 規則（2026-11-22 定案）：不是全有、就是全空——整表全空可略過；
 * 有任何內容時，除子指標 2（4-2＋閾值 2）可以全空略過外，其餘
 * 10 steps 項目（步驟 1、2、3、4 標準依據、4-1、閾值 1、步驟 6 四欄、
 * 步驟 7、8、9、10）都要有，缺了要擋下。
 */
export function parseTenStepsSheet(rows: string[][]): {
  headerErrors: string[];
  errors: string[];
  tenSteps: TenSteps;
  hasContent: boolean;
} {
  // 資料層只存有效的子指標：先從空陣列累積，整表留白時回傳
  // emptyTenSteps（固定格式的 2 列空子指標＋2 列空閾值）。
  const tenSteps = emptyTenSteps();
  tenSteps.step4.subIndicators = [];
  tenSteps.step5.thresholds = [];
  const errors: string[] = [];
  if (rows.length === 0)
    return { headerErrors: [], errors, tenSteps: emptyTenSteps(), hasContent: false };
  const header = rows[0].map((c) => c.trim());
  if (header[0] !== "步驟" || header[1] !== "項目" || header[2] !== "內容")
    return {
      headerErrors: ["10 steps 工作表標題列不符，請下載範本對照"],
      errors,
      tenSteps,
      hasContent: false,
    };
  let hasContent = false;
  const subMap = new Map<
    number,
    { name: string; numerator: string; denominator: string }
  >();
  /** 步驟 5 獨立列的閾值（n → 內容字串），為唯一合法來源。 */
  const thresholds5 = new Map<number, string>();
  const subOf = (n: number) => {
    let entry = subMap.get(n);
    if (!entry) {
      entry = { name: "", numerator: "", denominator: "" };
      subMap.set(n, entry);
    }
    return entry;
  };
  for (let i = 1; i < rows.length; i++) {
    const step = (rows[i][0] ?? "").trim();
    const item = (rows[i][1] ?? "").trim();
    const content = (rows[i][2] ?? "").trim();
    // 內容留白的列視為未填：固定格式的空列（4-1／4-2／閾值 1、2 等）
    // 不算內容、不建子指標，整組全空就略過；匯出空指標再匯回也不報錯。
    if (!content) continue;
    hasContent = true;
    const subMatch = /^4-(\d+)$/.exec(step);
    if (subMatch) {
      const n = Number(subMatch[1]);
      if (n < 1) {
        errors.push(`第 ${i + 1} 列：步驟「${step}」編號須從 1 開始`);
        continue;
      }
      const entry = subOf(n);
      if (item.includes("名稱")) entry.name = content;
      else if (item.includes("分子")) entry.numerator = content;
      else if (item.includes("分母")) entry.denominator = content;
      else if (item.includes("閾值"))
        errors.push(`第 ${i + 1} 列：4-${n} 不可填閾值，請改填步驟 5「閾值 ${n}」`);
      else errors.push(`第 ${i + 1} 列：子指標項目「${item}」無法辨識`);
      continue;
    }
    if (step === "5") {
      const thMatch = /閾值\s*(\d+)/.exec(item);
      if (!thMatch) {
        errors.push(`第 ${i + 1} 列：步驟 5 項目「${item}」無法辨識（應為「閾值 N」）`);
        continue;
      }
      const n = Number(thMatch[1]);
      if (n < 1) {
        errors.push(`第 ${i + 1} 列：步驟 5 閾值編號須從 1 開始`);
        continue;
      }
      thresholds5.set(n, content);
      continue;
    }
    if (step === "4") {
      if (item.includes("標準依據")) tenSteps.step4.basis = content;
      else errors.push(`第 ${i + 1} 列：步驟 4 項目「${item}」無法辨識`);
      continue;
    }
    if (step === "6") {
      const key = STEP6_ITEM[item];
      if (key) (tenSteps.step6 as Record<string, string>)[key] = content;
      else errors.push(`第 ${i + 1} 列：步驟 6 項目「${item}」無法辨識`);
      continue;
    }
    const key = TEN_STEP_ITEM[item];
    if (key && ["1", "2", "3", "7", "8", "9", "10"].includes(step)) {
      (tenSteps as unknown as Record<string, string>)[key] = content;
      continue;
    }
    errors.push(`第 ${i + 1} 列：步驟「${step}」／項目「${item}」無法辨識`);
  }
  const ordered = [...subMap.entries()].sort((a, b) => a[0] - b[0]);
  let effectiveCount = 0;
  const effectiveNs = new Set<number>();
  for (const [n, entry] of ordered) {
    // 閾值只取步驟 5 獨立列；該組 4 欄（名稱／分子／分母／閾值）
    // 全空就整組略過，不報錯；部分填寫缺欄才報錯（缺一不可）。
    const thresholdRaw = thresholds5.get(n);
    const filled =
      (entry.name ? 1 : 0) +
      (entry.numerator ? 1 : 0) +
      (entry.denominator ? 1 : 0) +
      (thresholdRaw ? 1 : 0);
    if (filled === 0) continue;
    const missing: string[] = [];
    if (!entry.name) missing.push("名稱");
    if (!entry.numerator) missing.push("分子");
    if (!entry.denominator) missing.push("分母");
    if (!thresholdRaw) missing.push("閾值");
    if (missing.length > 0) {
      errors.push(`子指標 ${n} 缺少：${missing.join("、")}（名稱、分子、分母、閾值缺一不可）`);
      continue;
    }
    effectiveCount++;
    effectiveNs.add(n);
    if (!thresholdRaw || !/^\d+$/.test(thresholdRaw)) {
      errors.push(`子指標 ${n} 閾值須為正整數`);
      continue;
    }
    const value = Number(thresholdRaw);
    if (value < 1 || value > 100) {
      errors.push(`子指標 ${n} 閾值須在 1–100 之間`);
      continue;
    }
    tenSteps.step4.subIndicators.push({
      name: entry.name,
      numerator: entry.numerator,
      denominator: entry.denominator,
    });
    tenSteps.step5.thresholds.push({ name: entry.name, value });
  }
  for (const n of [...thresholds5.keys()].sort((a, b) => a - b)) {
    if (!subMap.has(n))
      errors.push(`步驟 5 閾值 ${n} 沒有對應的子指標 ${n}（請先填 4-${n} 名稱／分子／分母）`);
  }
  // 全有或全空：有任何內容時，除子指標 2 可以全空略過外，其餘
  // 10 steps 項目都要有（步驟 1、2、3、4 標準依據、4-1、閾值 1、
  // 步驟 6 四欄、步驟 7、8、9、10），缺了要擋下。
  if (hasContent) {
    const missingSteps: string[] = [];
    if (!tenSteps.step1.trim()) missingSteps.push("步驟 1 負責單位");
    if (!tenSteps.step2.trim()) missingSteps.push("步驟 2 照護範圍");
    if (!tenSteps.step3.trim()) missingSteps.push("步驟 3 照護面");
    if (!tenSteps.step4.basis.trim()) missingSteps.push("步驟 4 標準依據");
    if (!tenSteps.step6.caseCount.trim()) missingSteps.push("步驟 6 個案數");
    if (!tenSteps.step6.auditors.trim()) missingSteps.push("步驟 6 審核人員");
    if (!tenSteps.step6.auditDate.trim()) missingSteps.push("步驟 6 審核日期");
    if (!tenSteps.step6.auditMethod.trim()) missingSteps.push("步驟 6 審核方式");
    if (!tenSteps.step7.trim()) missingSteps.push("步驟 7 評值");
    if (!tenSteps.step8.trim()) missingSteps.push("步驟 8 採取行動");
    if (!tenSteps.step9.trim()) missingSteps.push("步驟 9 評估活動之有效性");
    if (!tenSteps.step10.trim()) missingSteps.push("步驟 10 溝通");
    if (missingSteps.length > 0)
      errors.push(`10 steps 缺少：${missingSteps.join("、")}`);
  }
  if (hasContent && effectiveCount === 0 && !errors.some((e) => e.includes("子指標 1")))
    errors.push("10 steps 至少要有子指標 1（4-1 名稱／分子／分母）與閾值 1（步驟 5）");
  if (hasContent && effectiveCount > 0 && !effectiveNs.has(1))
    errors.push("10 steps 至少要有子指標 1（4-1 名稱／分子／分母）與閾值 1（步驟 5）");
  if (!hasContent) return { headerErrors: [], errors: [], tenSteps: emptyTenSteps(), hasContent: false };
  return { headerErrors: [], errors, tenSteps, hasContent };
}

export function tenStepsTemplateRows(): string[][] {
  return [
    ["步驟", "項目", "內容"],
    ["1", "負責單位", "病房組"],
    ["2", "照護範圍", "全院使用引流管之住院病人"],
    ["3", "照護面", "引流管照護正確性"],
    ["4", "標準依據", "引流管照護標準作業流程及臨床照護指引"],
    ["4-1", "子指標 1 名稱", ""],
    ["4-1", "子指標 1 分子", ""],
    ["4-1", "子指標 1 分母", ""],
    ["4-2", "子指標 2 名稱", ""],
    ["4-2", "子指標 2 分子", ""],
    ["4-2", "子指標 2 分母", ""],
    ["5", "閾值 1（主閾值，對應子指標 1）", ""],
    ["5", "閾值 2（各細項閾值，對應子指標 2）", ""],
    ["6", "個案數", "每月抽查 30 件"],
    ["6", "審核人員", "品管組審查員"],
    ["6", "審核日期", "每月 10 日前完成"],
    ["6", "審核方式", "現場查核及病歷查閱"],
    ["7", "評值", "每月彙整審查結果，計算達標率並與閾值比較"],
    ["8", "採取行動", "未達標單位由單位護理長提出改善措施並追蹤"],
    ["9", "評估活動之有效性", "次月複查，確認改善措施是否提升達標率"],
    ["10", "溝通", "結果於品管會議報告，並公告各單位"],
  ];
}

/* ================= 匯入／匯出檔名與 4 表建表 ================= */

/** 檔名主體（去副檔名）從前面切：第一段組別、第二段編號、其餘全是指標名稱（指標名稱可含底線）。 */
export function parseImportFileName(fileName: string): {
  group: string;
  code: string;
  name: string;
} | null {
  const base = fileName.replace(/\.[^.]+$/, "").trim();
  const parts = base.split("_");
  if (parts.length < 3) return null;
  return {
    group: parts[0].trim(),
    code: parts[1].trim(),
    name: parts.slice(2).join("_").trim(),
  };
}

/**
 * 匯入檔名核對：只核對組別與編號（指標名稱不擋，依用戶指示）。
 * 回傳錯誤訊息；空陣列＝通過。
 */
export function validateImportFileName(
  fileName: string,
  group: string,
  code: string,
): string[] {
  const parsed = parseImportFileName(fileName);
  if (!parsed)
    return ["檔名須為「組別_編號_指標名稱.xlsx」格式"];
  const errors: string[] = [];
  if (parsed.group !== group.trim())
    errors.push(
      `檔名組別「${parsed.group}」與基本資料組別「${group.trim()}」不符`,
    );
  if (parsed.code !== code.trim())
    errors.push(
      `檔名編號「${parsed.code}」與基本資料編號「${code.trim()}」不符`,
    );
  return errors;
}

/** 匯出／匯入檔名統一格式：組別_編號_指標名稱（不含副檔名）。 */
export function indicatorExportFileName(
  groupName: string,
  code: string,
  name: string,
): string {
  const clean = (v: string) =>
    v
      .trim()
      .replace(/[\\/:*?"<>|]/g, "_")
      .replace(/[\u0000-\u001f]/g, "");
  return `${clean(groupName)}_${clean(code)}_${clean(name)}`;
}

export interface IndicatorExportInput {
  groupName: string;
  code: string;
  name: string;
  threshold: number | "";
  owners: string[];
  tenSteps: TenSteps;
  audit: AuditFormValue;
  /** 子類／三日期（選填；舊指標留空）。 */
  subCategory?: string;
  createdDate?: string;
  lastRevisionDate?: string;
  lastReviewDate?: string;
}

/** 由指標資料建 4 表匯出內容（基本資料／10 steps／審核表設定／審查題目）。 */
export function buildIndicatorExportSheets(input: IndicatorExportInput): {
  name: string;
  rows: string[][];
}[] {
  const { groupName, code, name, threshold, owners, tenSteps, audit } = input;
  const yesNo = (v: boolean) => (v ? "是" : "否");
  // 匯出設定表的說明欄：從範本的 auditSettingsTemplateRows() 帶回完整說明
  const settingsDesc = new Map<string, string>(
    auditSettingsTemplateRows()
      .slice(1)
      .map((r) => [r[0], r[2] ?? ""]),
  );
  const descOf = (item: string) => settingsDesc.get(item) ?? "";
  const settingsRows: string[][] = [
    ["項目", "值", "說明"],
    ["題目分組（開關）", yesNo(audit.useQuestionGroups), descOf("題目分組（開關）")],
    ["分組計分（開關）", yesNo(audit.groupScoring), descOf("分組計分（開關）")],
    ["需要病人床號（開關）", yesNo(audit.requireBedNo), descOf("需要病人床號（開關）")],
    [
      "受審者包含護理師以外的人員（開關）",
      yesNo(audit.includeNonNurseReviewee),
      descOf("受審者包含護理師以外的人員（開關）"),
    ],
    ["受審者分開計分（開關）", yesNo(audit.revieweeSeparateScoring), descOf("受審者分開計分（開關）")],
    ["顯示是否可進行審查（開關）", yesNo(audit.showReviewable), descOf("顯示是否可進行審查（開關）")],
    ["審查項目（開關）", yesNo(audit.useAuditItem), descOf("審查項目（開關）")],
    ["審查項目題目名稱", audit.useAuditItem ? audit.auditItemTitle : "", descOf("審查項目題目名稱")],
    [
      "審查項目選項（以；分隔）",
      audit.useAuditItem ? audit.auditItems.join("；") : "",
      descOf("審查項目選項（以；分隔）"),
    ],
    [
      "非護理師受審者類別（以；分隔）",
      audit.nonNurseRevieweeOptions.join("；"),
      descOf("非護理師受審者類別（以；分隔）"),
    ],
  ];
  const stepRows: string[][] = [["步驟", "項目", "內容"]];
  stepRows.push(["1", "負責單位", tenSteps.step1]);
  stepRows.push(["2", "照護範圍", tenSteps.step2]);
  stepRows.push(["3", "照護面", tenSteps.step3]);
  stepRows.push(["4", "標準依據", tenSteps.step4.basis]);
  // 固定格式：匯出時至少保留 4-1、4-2 與對應閾值列（不足 2 組時補空列）
  const displaySubs = [...tenSteps.step4.subIndicators];
  while (displaySubs.length < 2)
    displaySubs.push({ name: "", numerator: "", denominator: "" });
  displaySubs.forEach((sub, i) => {
    const n = i + 1;
    stepRows.push([`4-${n}`, `子指標 ${n} 名稱`, sub.name]);
    stepRows.push([`4-${n}`, `子指標 ${n} 分子`, sub.numerator]);
    stepRows.push([`4-${n}`, `子指標 ${n} 分母`, sub.denominator]);
  });
  // 閾值以步驟 5 獨立列：閾值 1 為主閾值，其餘為各細項閾值
  displaySubs.forEach((_, i) => {
    const n = i + 1;
    const th = tenSteps.step5.thresholds[i]?.value;
    stepRows.push([
      "5",
      n === 1
        ? `閾值 ${n}（主閾值，對應子指標 ${n}）`
        : `閾值 ${n}（各細項閾值，對應子指標 ${n}）`,
      typeof th === "number" && Number.isFinite(th) ? String(th) : "",
    ]);
  });
  stepRows.push(["6", "個案數", tenSteps.step6.caseCount]);
  stepRows.push(["6", "審核人員", tenSteps.step6.auditors]);
  stepRows.push(["6", "審核日期", tenSteps.step6.auditDate]);
  stepRows.push(["6", "審核方式", tenSteps.step6.auditMethod]);
  stepRows.push(["7", "評值", tenSteps.step7]);
  stepRows.push(["8", "採取行動", tenSteps.step8]);
  stepRows.push(["9", "評估活動之有效性", tenSteps.step9]);
  stepRows.push(["10", "溝通", tenSteps.step10]);
  const questionRows: string[][] = [
    ["分組", "題目", "選項", "審查指引", COMMON_ERRORS_HEADER],
    ...[...audit.questions]
      .sort((a, b) => a.order - b.order)
      .map((q) => [
        q.groupName || "",
        q.itemText,
        optionSetToCorrectLabel(q.optionSet),
        q.guidance,
        (q.commonErrors ?? []).join("；"),
      ]),
  ];
  return [
    {
      name: "基本資料",
      rows: [
        BASIC_TEMPLATE_HEADERS,
        [
          groupName,
          code,
          name,
          typeof threshold === "number" ? String(threshold) : "",
          owners.join("、"),
          input.subCategory ?? "",
          input.createdDate ?? "",
          input.lastRevisionDate ?? "",
          input.lastReviewDate ?? "",
        ],
      ],
    },
    { name: "10 steps", rows: stepRows },
    { name: "審核表設定", rows: settingsRows },
    { name: "審查題目", rows: questionRows },
  ];
}

/** 批次新增範本：4 個工作表（基本資料／10 steps／審核表設定／審查題目）。 */
export function batchIndicatorTemplateSheets(): {
  name: string;
  rows: string[][];
}[] {
  return [
    { name: "基本資料", rows: basicTemplateRows() },
    { name: "10 steps", rows: tenStepsTemplateRows() },
    { name: "審核表設定", rows: auditSettingsTemplateRows() },
    {
      name: "審查題目",
      rows: [
        ["分組", "題目", "選項", "審查指引", COMMON_ERRORS_HEADER],
        [
          "置放前評估",
          "確認引流管固定位置正確，無扭曲、受壓",
          "正確/不正確/不適用",
          "查核引流管固定方式是否正確",
          "固定膠帶鬆脫；引流管扭曲",
        ],
        [
          "日常照護",
          "引流管保持通暢，定時擠壓引流管",
          "正確/不正確",
          "查核引流管是否保持通暢，依規定定時擠壓引流管。",
          "",
        ],
      ],
    },
  ];
}

/** 單一審核表匯入範本：說明／審核表設定／審查題目。 */
export function singleAuditTemplateSheets(): {
  name: string;
  rows: string[][];
}[] {
  return [
    {
      name: "說明",
      rows: [
        ["審核表匯入範本（單一指標審核表頁籤匯入用，匯入方式為「取代」）"],
        ["填寫規則：開關欄一律填「是」或「否」。"],
        ["審查題目工作表一列就是一道題目；分組欄留白＝未分組。"],
        ["選項欄只填「正確/不正確」或「正確/不正確/不適用」。"],
        ["多個值放在同一格時，一律以全形分號「；」分隔。"],
        ["常見錯誤欄以全形分號「；」分隔多項，可複選、不計分、可留白。"],
      ],
    },
    { name: "審核表設定", rows: auditSettingsTemplateRows() },
    { name: "審查題目", rows: singleAuditQuestionsTemplateRows() },
  ];
}

/* ================= 品管審查結果匯入（v1.21.0） ================= */

/** 結果匯入前 6 欄固定標題（第 7 欄起為該指標審查表題目文字）
 * v1.40.4：「審查員」改為「審查員職編」（範本表頭；舊表頭仍可匯入，見 RESULT_HEADER_MAP）
 * v1.88.46：審查員／受審人員欄改為「（職編或姓名）」，姓名可反查職編
 * （舊表頭「審查員」「審查員職編」「受審人員」「受審人員職編」仍可匯入；
 * headerKey 會去掉括號與空白，故對照鍵寫正規化後的形式） */
export const RESULT_FIXED_HEADERS = [
  "指標代號",
  "受審單位",
  "審查月份",
  "審查員（職編或姓名）",
  "受審人員（職編或姓名）",
  "床號",
];

const RESULT_HEADER_MAP: Record<string, string> = {
  指標代號: "code",
  編號: "code",
  受審單位: "unitCode",
  單位: "unitCode",
  審查月份: "monthRaw",
  月份: "monthRaw",
  審查員職編或姓名: "reviewerId",
  審查員職編: "reviewerId",
  審查員: "reviewerId",
  受審人員職編或姓名: "personEmpNo",
  受審人員職編: "personEmpNo",
  受審人員: "personEmpNo",
  床號: "bedNo",
  /** v1.48.0：審核項目欄（第 7 欄，僅指標有設 auditItems 時出現） */
  審核項目: "auditItem",
  /** 分開計分（2026-11-22）：受審者類別欄（床號之後第 1 欄，僅指標開
   * 非護理師時出現；值為「護理師」或非護理師類別） */
  受審者類別: "revieweeType",
  /** 是否可進行審查欄（2026-11-22）：受審者類別／審核項目欄之後、
   * 第一題之前，僅指標開「顯示是否可進行審查」時出現；值為
   * 「是，可審」或「否/無病人使用」 */
  是否可進行審查: "reviewable",
};

export interface ResultImportRowInput {
  lineNo: number;
  code: string;
  unitCode: string;
  monthRaw: string;
  reviewerId: string;
  personEmpNo: string;
  bedNo: string;
  /** 審核項目（v1.48.0）：第 7 欄；無此欄的檔案為 "" */
  auditItem: string;
  /** 受審者類別（分開計分 2026-11-22）：床號之後第 1 欄；無此欄為 "" */
  reviewedPersonType: string;
  /** 是否可進行審查（2026-11-22）：受審者類別／審核項目欄之後、
   * 第一題之前；無此欄為 ""（原始文字，未正規化） */
  reviewableRaw: string;
  /** 每題一欄（與題目順序對應；未填＝未答） */
  answers: string[];
  /** 備註（與 answers 對應；v1.43.0 已彙整至最後一題：僅最後一題可能有
   * 值，舊格式各題備註＋新格式單一備註欄合併進此處，其餘為 ""） */
  notes: string[];
}

export interface ResultImportRowResult {
  lineNo: number;
  ok: boolean;
  /** 硬錯誤：該列不能匯入 */
  errors: string[];
  /** 軟錯誤（v1.47.0）：受審人職編不在人員檔、或人員檔未載入無法驗證；
   * 由匯入者逐列決定是否仍要匯入。2026-11-23 起結果匯入寬鬆放行：
   * 人員查無／重複／不符皆不再產生軟錯誤，此欄位保留相容，驗證不再寫入 */
  softErrors: string[];
  /** 待處理（v1.88.46）：姓名無法反查的項目（查無／重複／姓名與職編
   * 不符）；該列不匯入，改列入待處理清單由管理員補填後重匯。
   * 2026-11-23 起結果匯入寬鬆放行：人員查無／重複／不符皆直接匯入
   * 原始值，不再進待處理清單，此欄位保留相容，驗證不再寫入 */
  pending: PendingPersonItem[];
  /** 原始欄位（預覽表顯示用；values 為 null 的錯誤列亦有；姓名反查
   * 成功時代入反查出的職編） */
  unitCode: string;
  monthRaw: string;
  reviewerId: string;
  personEmpNo: string;
  /** 審查員／受審人員姓名（2026-11-23 寬鬆放行用）：反查成功時為人員
   * 檔姓名；姓名輸入查無／重複／不符時為匯入姓名原文；職編直填時為 "" */
  reviewerName: string;
  personName: string;
  /** 審核項目（v1.48.0，trim 後；無此欄為 ""） */
  auditItem: string;
  /** 受審者類別（分開計分 2026-11-22，trim 後；無此欄為 ""） */
  reviewedPersonType: string;
  /** 是否可進行審查（2026-11-22）：解析後 true＝「是，可審」、
   * false＝「否/無病人使用」；無此欄或開關關時為 null */
  reviewable: boolean | null;
  values: {
    code: string;
    unitCode: string;
    year: number;
    month: number;
    /** 審查日（v1.88.46）：匯入的完整日期 YYYY-MM-DD；只有年月時為當月 1 日 */
    reviewDate: string;
    reviewerId: string;
    personEmpNo: string;
    /** 審查員／受審人員姓名（2026-11-23 寬鬆放行用）：反查成功時為人員
     * 檔姓名；姓名輸入查無／重複／不符時為匯入姓名原文；職編直填時為 "" */
    reviewerName: string;
    personName: string;
    bedNo: string;
    /** 審核項目（v1.48.0）：指標無 auditItems 時為 ""（不寫入） */
    auditItem: string;
    /** 受審者類別（分開計分 2026-11-22）：指標未開非護理師時為 ""（不寫入） */
    reviewedPersonType: string;
    /** 是否可進行審查（2026-11-22）：開關關時不寫入（舊紀錄缺值＝可審） */
    reviewable?: boolean;
    answers: string[];
    notes: string[];
  } | null;
}

/**
 * 審查日期解析（v1.40.4 月份版、v1.88.46 補回日期）：
 * - 2026-11 / 2026/11 / 2026.11（既有；無日期時日＝1）
 * - 2026/9/5 / 2026-9-5（年月日；月、日不用補 0）
 * - Excel 日期序列（5 位數字，如 46331＝2026-11-05；xlsx 未開 cellDates 時
 *   日期格即以序列傳入）；範圍 1981-01-01～2100-12-31，其餘回傳 null
 * - Date 物件先經 normalizeSheetRows 轉為 YYYY-MM-DD 再進此函式
 * 其餘回傳 null（呼叫端逐列報錯，不靜默跳過）。
 * 序列換算用 UTC，避免本地時區把午夜推到前一天（舊版用本地時間，
 * 在 UTC- 時區會差一天；台北時區結果相同）。
 */
export function parseReviewDate(
  raw: string,
): { year: number; month: number; day: number } | null {
  const t = raw
    .trim()
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[／－．]/g, (c) =>
      c === "／" ? "/" : c === "－" ? "-" : ".",
    );
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(t);
  if (m) {
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    if (month < 1 || month > 12) return null;
    const d = new Date(Date.UTC(year, month - 1, day));
    if (
      d.getUTCFullYear() !== year ||
      d.getUTCMonth() !== month - 1 ||
      d.getUTCDate() !== day
    )
      return null;
    return { year, month, day };
  }
  m = /^(\d{4})[-/.](\d{1,2})$/.exec(t);
  if (m) {
    const year = Number(m[1]);
    const month = Number(m[2]);
    if (month < 1 || month > 12) return null;
    return { year, month, day: 1 };
  }
  const serial = /^\d{4,5}$/.exec(t);
  if (serial) {
    const n = Number(serial[0]);
    if (n < 29580 || n > 73415) return null;
    const d = new Date(Date.UTC(1970, 0, 1) + (n - 25569) * 86400 * 1000);
    return {
      year: d.getUTCFullYear(),
      month: d.getUTCMonth() + 1,
      day: d.getUTCDate(),
    };
  }
  return null;
}

/** 審查月份解析（v1.40.4）：parseReviewDate 的年月版，日忽略。 */
export function parseReviewMonth(
  raw: string,
): { year: number; month: number } | null {
  const d = parseReviewDate(raw);
  return d ? { year: d.year, month: d.month } : null;
}

/** 年月日 → YYYY-MM-DD（reviewDate 寫入格式）。 */
export function reviewDateString(d: {
  year: number;
  month: number;
  day: number;
}): string {
  return `${d.year}-${pad2(d.month)}-${pad2(d.day)}`;
}

/* ================= 人員姓名反查（v1.88.46） ================= */

/** 反查用人員最小形狀（id＝職編；unitCode／title 由 users 文件讀取）。 */
export interface StaffEntry {
  id: string;
  name: string;
  unitCode: string;
  title: string;
}

/** 姓名正規化（Q4b）：去前後空白＋全形／中間空白（半形與全形空白皆除）。 */
export function normalizeStaffName(raw: string): string {
  return raw.replace(/[\s　]+/g, "");
}

function isEmpNoToken(s: string): boolean {
  return /^[A-Za-z0-9]+$/.test(s);
}

/**
 * 人員格解析：拆出姓名與職編（Q10b）。
 * - 「王小明(A12345)」／「王小明（A12345）」→ 姓名＋職編；
 *   「A12345(王小明)」亦同（括號內外對調）。
 * - 括號內外皆非職編格式時（如「王小明(備註)」）視為整格姓名。
 * - 無括號時回傳單一 token（職編或姓名由 resolvePersonCell 再判）。
 */
export function parsePersonCell(raw: string): {
  name: string;
  empNo: string;
  token: string;
} {
  const t = raw.trim();
  if (!t) return { name: "", empNo: "", token: "" };
  const m = /^(.*?)[（(]([^()（）]+)[)）]\s*$/.exec(t);
  if (m) {
    const outer = m[1].trim();
    const inner = m[2].trim();
    if (outer && inner) {
      if (isEmpNoToken(inner) && !isEmpNoToken(outer))
        return { name: normalizeStaffName(outer), empNo: inner.toUpperCase(), token: "" };
      if (isEmpNoToken(outer) && !isEmpNoToken(inner))
        return { name: normalizeStaffName(inner), empNo: outer.toUpperCase(), token: "" };
    }
  }
  return { name: "", empNo: "", token: normalizeStaffName(t) };
}

/** 姓名 → 人員清單（同名重複時一鍵多筆）。 */
export function buildStaffNameIndex(
  staff: StaffEntry[],
): Map<string, StaffEntry[]> {
  const idx = new Map<string, StaffEntry[]>();
  for (const s of staff) {
    const key = normalizeStaffName(s.name);
    if (!key) continue;
    const arr = idx.get(key) ?? [];
    arr.push(s);
    idx.set(key, arr);
  }
  return idx;
}

export type PersonResolveStatus =
  | "resolved"
  | "blank"
  | "not-found"
  | "ambiguous"
  | "mismatch";

export interface PersonResolution {
  status: PersonResolveStatus;
  /** 反查成功的職編；未成功為 "" */
  empNo: string;
  /** 輸入的姓名（正規化後）；未提供為 "" */
  inputName: string;
  /** 輸入的職編；未提供為 "" */
  inputEmpNo: string;
  /** 輸入是職編格式（無姓名）時為 true；姓名輸入時為 false */
  inputIsEmpNo: boolean;
  /** 候選人員：ambiguous＝全部同名者；mismatch＝相關人員；其餘為 [] */
  candidates: StaffEntry[];
}

/**
 * 人員格反查（Q2/Q8/Q9/Q10；範圍為傳入的全院 users，不排除停用／離職者）：
 * - 職編直用（存在即成功；大小寫忽略）。
 * - 只有姓名：唯一→代入職編；0 個→查無此人；≥2 個→姓名重複。
 * - 姓名＋職編並存：須為同一人，否則為姓名與職編不符（mismatch）。
 * - 空白→blank（由呼叫端決定：審查員留空、受審人員為硬錯誤）。
 */
export function resolvePersonCell(
  raw: string,
  staffById: Map<string, StaffEntry>,
  staffByIdLower: Map<string, StaffEntry>,
  staffByName: Map<string, StaffEntry[]>,
): PersonResolution {
  const none: PersonResolution = {
    status: "blank",
    empNo: "",
    inputName: "",
    inputEmpNo: "",
    inputIsEmpNo: false,
    candidates: [],
  };
  if (!raw.trim()) return none;
  const parsed = parsePersonCell(raw);
  if (parsed.empNo) {
    const entry =
      staffById.get(parsed.empNo) ??
      staffByIdLower.get(parsed.empNo.toLowerCase());
    if (entry) {
      if (
        parsed.name &&
        normalizeStaffName(entry.name) !== parsed.name
      ) {
        const nameMatches = staffByName.get(parsed.name) ?? [];
        const candidates = [entry, ...nameMatches].filter(
          (s, i, arr) => arr.findIndex((x) => x.id === s.id) === i,
        );
        return {
          status: "mismatch",
          empNo: "",
          inputName: parsed.name,
          inputEmpNo: entry.id,
          inputIsEmpNo: false,
          candidates,
        };
      }
      return {
        status: "resolved",
        empNo: entry.id,
        inputName: parsed.name,
        inputEmpNo: entry.id,
        inputIsEmpNo: false,
        candidates: [],
      };
    }
    const nameMatches = parsed.name
      ? (staffByName.get(parsed.name) ?? [])
      : [];
    return {
      status: nameMatches.length > 0 ? "mismatch" : "not-found",
      empNo: "",
      inputName: parsed.name,
      inputEmpNo: parsed.empNo,
      inputIsEmpNo: false,
      candidates: nameMatches,
    };
  }
  if (parsed.name) {
    const matches = staffByName.get(parsed.name) ?? [];
    if (matches.length === 1)
      return {
        status: "resolved",
        empNo: matches[0].id,
        inputName: parsed.name,
        inputEmpNo: matches[0].id,
        inputIsEmpNo: false,
        candidates: [],
      };
    if (matches.length === 0)
      return {
        status: "not-found",
        empNo: "",
        inputName: parsed.name,
        inputEmpNo: "",
        inputIsEmpNo: false,
        candidates: [],
      };
    return {
      status: "ambiguous",
      empNo: "",
      inputName: parsed.name,
      inputEmpNo: "",
      inputIsEmpNo: false,
      candidates: matches,
    };
  }
  const token = parsed.token;
  const entry =
    staffById.get(token) ?? staffByIdLower.get(token.toLowerCase());
  if (entry)
    return {
      status: "resolved",
      empNo: entry.id,
      inputName: "",
      inputEmpNo: entry.id,
      inputIsEmpNo: true,
      candidates: [],
    };
  const matches = staffByName.get(token) ?? [];
  if (matches.length === 1)
    return {
      status: "resolved",
      empNo: matches[0].id,
      inputName: token,
      inputEmpNo: matches[0].id,
      inputIsEmpNo: false,
      candidates: [],
    };
  if (matches.length === 0)
    return {
      status: "not-found",
      empNo: "",
      inputName: isEmpNoToken(token) ? "" : token,
      inputEmpNo: isEmpNoToken(token) ? token.toUpperCase() : "",
      inputIsEmpNo: isEmpNoToken(token),
      candidates: [],
    };
  return {
    status: "ambiguous",
    empNo: "",
    inputName: token,
    inputEmpNo: "",
    inputIsEmpNo: false,
    candidates: matches,
  };
}

/** 待處理清單一筆（Q5c/Q6d/Q7）：姓名無法反查的列，管理員補填後重匯。 */
export interface PendingPersonItem {
  lineNo: number;
  /** 審查員／受審人員 */
  field: "reviewer" | "person";
  /** 匯入格原始值 */
  rawValue: string;
  reason: "not-found" | "ambiguous" | "mismatch";
  inputName: string;
  inputEmpNo: string;
  candidates: StaffEntry[];
}

export function pendingFieldLabel(field: "reviewer" | "person"): string {
  return field === "reviewer" ? "審查員" : "受審人員";
}

/** 待處理原因文字（姓名以遮罩顯示；候選職編列出供管理員辨認）。 */
export function pendingReasonText(item: PendingPersonItem): string {
  const who = pendingFieldLabel(item.field);
  const namePart = item.inputName
    ? `姓名「${maskNameForPending(item.inputName)}」`
    : "";
  if (item.reason === "not-found")
    return item.inputEmpNo
      ? `${who}查無此人：${namePart ? `${namePart}、職編「${item.inputEmpNo}」` : `職編「${item.inputEmpNo}」`}在人員檔中找不到`
      : `${who}查無此人：${namePart}在人員檔中找不到`;
  if (item.reason === "ambiguous")
    return (
      `${who}姓名重複：${namePart}對應 ${item.candidates.length} 位人員` +
      `（${item.candidates.map((c) => c.id).join("、")}），請管理員確認職編`
    );
  return (
    `${who}姓名與職編不符：職編「${item.inputEmpNo}」為` +
    `「${maskNameForPending(item.candidates[0]?.name ?? "")}」` +
    (item.inputName
      ? `，與匯入姓名「${maskNameForPending(item.inputName)}」不符`
      : "")
  );
}

/** 姓名遮罩（與 lib/mask 的 maskName 同規則；import.ts 零依賴，不跨檔引用）。 */
export function maskNameForPending(name: string): string {
  if (!name) return name;
  const chars = [...name];
  if (chars.length <= 1) return name;
  if (chars.length === 2) return `${chars[0]}O`;
  return `${chars[0]}${"O".repeat(chars.length - 2)}${chars[chars.length - 1]}`;
}

/**
 * 結果匯入每題答案正規化（v1.40.4，配合 Google 表單選項）：
 * 「正確」＝「是」、「不正確」＝「否」；「是／否／不適用」不變；
 * 未填（空字串）回傳 null（呼叫端視為未答）；其餘回傳 null（報錯用）。
 * 前後空白（全形空白亦同）先去除再比對。
 */
/**
 * 是否可進行審查選項解析（2026-11-22）：只認「是，可審」「否/無病人使用」
 * 兩種完整文字，不認簡寫「是」「否」。全形／半形斜線（／／）與全形／
 * 半形逗號（，／,）皆認、空白忽略；其餘回傳 null（呼叫端逐列報錯）。
 */
export function parseReviewableValue(
  raw: string,
): boolean | null {
  const t = raw
    .replace(/　/g, " ")
    .trim()
    .replace(/／/g, "/")
    .replace(/，/g, ",")
    .replace(/\s+/g, "");
  if (t === "是,可審") return true;
  if (t === "否/無病人使用") return false;
  return null;
}

export function normalizeResultAnswer(
  raw: string,
): "是" | "否" | "不適用" | null {
  const t = raw.replace(/　/g, " ").trim();
  if (t === "正確" || t === "是") return "是";
  if (t === "不正確" || t === "否") return "否";
  if (t === "不適用") return "不適用";
  return null;
}

/* ================= 備註彙整（v1.43.0） ================= */

/** 備註彙整的一則：questionNo 為題號（依題目順序 1 起算）；
 * 0＝不屬於任何一題（新格式最後一題後的單一備註欄）。 */
export interface NotePart {
  questionNo: number;
  note: string;
}

/**
 * 備註彙整（v1.43.0）：多則備註合併為一則。
 * 單則時保持原文、不加題號；多則時有題號者前面加「第N題：」、無題號者
 * 直接接在後面，各則以「；」連接；空字串不計入。
 * 用途：(1)匯入時舊格式各題備註＋新格式單一備註欄合併進最後一題；
 * (2)查詢顯示時一筆紀錄的多題備註彙整為一則；(3)雜湊輸入正規化——
 * 同一內容用新格式或舊格式匯入，合併結果相同、文件 ID 相同。
 */
export function mergeNoteParts(parts: NotePart[]): string {
  const items = parts
    .map((p) => ({ questionNo: p.questionNo, note: (p.note ?? "").trim() }))
    .filter((p) => p.note !== "");
  if (items.length === 0) return "";
  if (items.length === 1) return items[0].note;
  return items
    .map((p) =>
      p.questionNo > 0 ? `第${p.questionNo}題：${p.note}` : p.note,
    )
    .join("；");
}

/* ================= 結果匯入指標下拉（v1.43.1） ================= */

/** 結果匯入指標下拉用的最小指標形狀（欄位與 ResultsPage 的 IndicatorOpt 一致）。 */
export interface ImportIndicatorOpt {
  id: string;
  status: string;
  groupId: string;
}

/**
 * 結果匯入指標下拉選項（v1.43.1）：只列「啟用」指標；選了組別時只列
 * 該組別（groupId 須與組別文件 ID 一致）；不選組別列出全部啟用指標。
 * 泛型保留呼叫端元素的完整型別（IndicatorOpt 的 code／name／questions）。
 */
export function filterImportIndicators<T extends ImportIndicatorOpt>(
  indicators: T[],
  groupId: string,
): T[] {
  return indicators.filter(
    (i) => i.status === "啟用" && (!groupId || i.groupId === groupId),
  );
}

/**
 * 指標下拉為空時的診斷提示（v1.43.1）：下拉本身沒有 disabled、選項
 * 就是過濾結果，所以為空只可能是資料面——尚未載入任何指標、沒有
 * 啟用指標、或所選組別沒有啟用指標。回傳 null 表示有選項、不用提示。
 * 呼叫端只在指標資料已載入後才顯示（載入中不顯示，避免閃爍）。
 * 分開計分（2026-11-22）：啟用須審核表題目已建立（至少一題）；呼叫端
 * 傳入 anyAuditIncomplete（範圍內有未啟用且題目為空的指標）時，提示
 * 明確寫「審核表未建立完成」而非泛用的「尚無啟用狀態的指標」。
 */
export function importIndicatorEmptyHint(
  indicators: ImportIndicatorOpt[],
  groupId: string,
  anyAuditIncomplete = false,
): string | null {
  if (indicators.length === 0)
    return "尚未載入任何指標資料，請重新整理頁面；若持續為空，請到指標管理確認指標資料。";
  if (!indicators.some((i) => i.status === "啟用"))
    return anyAuditIncomplete
      ? "審核表未建立完成：尚無可匯入的指標。請先到指標管理完成審核表題目（至少一題）並將指標設為啟用。"
      : "尚無「啟用」狀態的指標，請先到指標管理將指標設為啟用。";
  if (
    groupId &&
    !indicators.some((i) => i.status === "啟用" && i.groupId === groupId)
  )
    return anyAuditIncomplete
      ? "該組別審核表未建立完成：尚無可匯入的指標，請先到指標管理完成該組別指標的審核表題目並設為啟用，或改選「全部組別」查看。"
      : "該組別尚無啟用指標，請到指標管理確認指標的組別與狀態，或改選「全部組別」查看。";
  return null;
}

/* ================= SHA-1（純函式，零依賴） ================= */

/**
 * SHA-1（同步、零依賴；瀏覽器與 Node 共用）。
 * 以 UTF-8 編碼輸入，回傳 40 字元小寫十六進位。
 * 供匯入去重雜湊使用（importRecordHash）；標準測試向量：
 * sha1("")＝da39a3ee5e6b4b0d3255bfef95601890afd80709、
 * sha1("abc")＝a9993e364706816aba3e25717850c26c9cd0d89d。
 */
export function sha1Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const ml = bytes.length;
  const paddedLen = (((ml + 9 + 63) >> 6) << 6);
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[ml] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(paddedLen - 4, (ml * 8) >>> 0);
  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;
  const w = new Uint32Array(80);
  const rotl = (x: number, n: number) => ((x << n) | (x >>> (32 - n))) >>> 0;
  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4);
    for (let i = 16; i < 80; i++)
      w[i] = rotl(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    for (let i = 0; i < 80; i++) {
      let f: number;
      let k: number;
      if (i < 20) {
        f = (b & c) | (~b & d);
        k = 0x5a827999;
      } else if (i < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (i < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6;
      }
      const tmp = (rotl(a, 5) + f + e + k + w[i]) >>> 0;
      e = d;
      d = c;
      c = rotl(b, 30);
      b = a;
      a = tmp;
    }
    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
  }
  const hex = (x: number) => x.toString(16).padStart(8, "0");
  return hex(h0) + hex(h1) + hex(h2) + hex(h3) + hex(h4);
}

/* ================= 匯入去重：內容雜湊 → 決定性文件 ID ================= */

export interface ImportIdentityInput {
  indicatorId: string;
  unitCode: string;
  year: number;
  month: number;
  reviewerId: string;
  personEmpNo: string;
  bedNo: string;
  /** 已正規化的答案（是／否／不適用／""） */
  answers: string[];
  /** 備註（與 answers 對應；v1.43.0 備註已彙整至最後一題，其餘為 ""） */
  notes: string[];
}

/**
 * 匯入紀錄內容雜湊（v1.42.0 去重核心，v1.43.0 改雜湊正規化 v2）。
 * 固定順序 JSON，欄位皆去空白。reviewDate 不在內——手動匯入的 reviewDate
 * 是匯入當天，納入會讓隔天重匯同一檔案算成不同筆；指標與床號在內——
 * 同人同月不同指標／不同床是不同筆。
 * v1.43.0：備註先經 mergeNoteParts 彙整（各題備註合併進最後一題）再雜湊，
 * 因此同一內容用新格式（單一備註欄）或舊格式（各題備註欄）匯入，雜湊
 * 相同、文件 ID 相同。邊界：v1.42.0–v1.42.4 期間以每題備註匯入的紀錄，
 * 當時雜湊用的是未彙整的各題備註陣列，重匯同一檔案會因雜湊不同產生
 * 新文件、舊的留著（與 v1.42.0 舊隨機 ID 邊界同類，不自動刪舊紀錄）。
 */
export function importRecordHash(input: ImportIdentityInput): string {
  const mergedNote = mergeNoteParts(
    input.notes.map((x, i) => ({ questionNo: i + 1, note: x ?? "" })),
  );
  const canon = {
    v: 2,
    ind: input.indicatorId.trim(),
    unit: input.unitCode.trim(),
    y: input.year,
    m: input.month,
    r: (input.reviewerId ?? "").trim(),
    p: (input.personEmpNo ?? "").trim(),
    b: (input.bedNo ?? "").trim(),
    a: input.answers.map((x) => (x ?? "").trim()),
    n: mergedNote,
  };
  return sha1Hex(JSON.stringify(canon));
}

/**
 * 匯入紀錄文件 ID：import_＋雜湊前 24 字元（96 位元）。
 * 同一內容重複匯入／重複同步即 upsert（batch.set 覆寫），不會重複建檔。
 * 邊界（誠實處理）：舊的隨機 ID 紀錄無法與新雜湊 ID 自動對上，重匯舊檔
 * 案時舊紀錄仍留著、只保證不再新增重複；不自動刪舊紀錄。
 * v1.47.0：新匯入改用 importIdentityDocId（身分鍵）去重，本函式僅保留
 * 供舊版內容雜湊 ID 對照，不再用於寫入。
 */
export function importRecordDocId(input: ImportIdentityInput): string {
  return `import_${importRecordHash(input).slice(0, 24)}`;
}

/**
 * 匯入紀錄身分鍵文件 ID（v1.47.0）：指標＋單位＋年＋月＋受審人職編
 * （不含審查員、床號、答案、備註）。同一身分再匯＝同一文件 ID＝覆寫，
 * 改答案重匯不再新增重複筆。舊內容雜湊 ID 的文件不自動清理、不合併。
 * v1.48.0：納入審核項目（指標＋單位＋年＋月＋受審人職編＋審核項目），
 * 同一人同月不同審核項目為不同筆、並存不覆寫。相容要求：審核項目為空
 * （指標無此欄或該筆無值）時 canon 與 v1.47.0 完全相同（v:1、無 a 欄），
 * 文件 ID 與 v1.47.0 一致，既有紀錄重匯仍覆寫同一筆、不新增重複。
 * 分開計分（2026-11-22）：納入受審者類別（同一人同月以不同受審者類別
 * 受審為不同筆）；類別為空時 canon 與先前版本完全相同，既有紀錄重匯
 * 仍覆寫同一筆。
 */
export function importIdentityDocId(input: {
  indicatorId: string;
  unitCode: string;
  year: number;
  month: number;
  personEmpNo: string;
  /** 審核項目（v1.48.0，選填）：空值時不納入鍵（與 v1.47.0 相同） */
  auditItem?: string;
  /** 受審者類別（分開計分 2026-11-22，選填）：空值時不納入鍵 */
  reviewedPersonType?: string;
}): string {
  const item = (input.auditItem ?? "").trim();
  const type = (input.reviewedPersonType ?? "").trim();
  if (!item && !type) {
    const canon = {
      v: 1,
      ind: input.indicatorId.trim(),
      unit: input.unitCode.trim(),
      y: input.year,
      m: input.month,
      p: input.personEmpNo.trim(),
    };
    return `import_${sha1Hex(JSON.stringify(canon)).slice(0, 24)}`;
  }
  if (!type) {
    const canon = {
      v: 2,
      ind: input.indicatorId.trim(),
      unit: input.unitCode.trim(),
      y: input.year,
      m: input.month,
      p: input.personEmpNo.trim(),
      a: item,
    };
    return `import_${sha1Hex(JSON.stringify(canon)).slice(0, 24)}`;
  }
  const canon = {
    v: 3,
    ind: input.indicatorId.trim(),
    unit: input.unitCode.trim(),
    y: input.year,
    m: input.month,
    p: input.personEmpNo.trim(),
    ...(item ? { a: item } : {}),
    t: type,
  };
  return `import_${sha1Hex(JSON.stringify(canon)).slice(0, 24)}`;
}

/**
 * 結果匯入檔解析：第一列標題列（前 6 欄固定、其後為題目欄）。
 * v1.43.0：範本改為最後一題後一個「備註」欄（所有指標一律如此）；
 * 備註欄不計入題數（題數仍以結果欄計）。舊格式檔案（每題各有
 * 「{題目}備註」欄）仍可匯入：各題備註＋單一備註欄經 mergeNoteParts
 * 合併進最後一題答案的 note（單則不加題號、多則每則附題號）。
 * opts.questionTitles 傳入時以題目文字精確配對；未傳時以標題後綴
 * 「備註」判斷。無備註欄的檔案照常解析，notes 全為 ""。
 * v1.48.0：指標有設 auditItems 時（opts.auditItems 非空），第 7 欄為
 * 「審核項目」欄（範本位置，床號之後、題目欄之前），答案欄自第 8 欄
 * 起；無此欄的舊檔案仍可解析，auditItem 視為 ""（驗證時逐列報錯）。
 * 回傳 hasAuditItemColumn 供驗證訊息（總欄數-6／-7）使用。
 * 分開計分（2026-11-22）：指標開非護理師時（opts.revieweeOptions 非空），
 * 床號之後第 1 欄為「受審者類別」欄，審核項目欄在其後（第 8 欄），答案欄
 * 再後移；無此欄的舊檔案仍可解析，reviewedPersonType 視為 ""（驗證時
 * 逐列報錯）。回傳 hasRevieweeColumn 供驗證訊息（總欄數）使用。
 * 是否可進行審查（2026-11-22）：指標開「顯示是否可進行審查」時
 * （opts.showReviewable），受審者類別／審核項目欄之後、第一題之前多一欄
 * 「是否可進行審查」，答案欄再後移；無此欄的舊檔案仍可解析，
 * reviewableRaw 視為 ""（驗證時逐列報錯）。回傳 hasReviewableColumn
 * 供驗證訊息（總欄數）使用。
 */
export function parseResultSheet(
  rows: string[][],
  opts?: { questionTitles?: string[]; auditItems?: string[]; revieweeOptions?: string[]; showReviewable?: boolean },
): {
  headerErrors: string[];
  hasAuditItemColumn: boolean;
  hasRevieweeColumn: boolean;
  hasReviewableColumn: boolean;
  data: ResultImportRowInput[];
} {
  if (rows.length === 0)
    return {
      headerErrors: ["檔案為空，請使用範本格式"],
      hasAuditItemColumn: false,
      hasRevieweeColumn: false,
      hasReviewableColumn: false,
      data: [],
    };
  const headerRow = rows[0];
  const { col } = mapHeaders(headerRow, RESULT_HEADER_MAP);
  const required = ["code", "unitCode", "monthRaw"];
  const missingRequired = required.filter((k) => col[k] === undefined);
  if (missingRequired.length > 0) {
    const labels = ["指標代號", "受審單位", "審查月份"];
    return {
      headerErrors: [
        `缺少欄位：${missingRequired
          .map((k) => labels[required.indexOf(k)])
          .join("、")}（請下載範本對照標題列）`,
      ],
      hasAuditItemColumn: false,
      hasRevieweeColumn: false,
      hasReviewableColumn: false,
      data: [],
    };
  }
  // 分開計分（2026-11-22）：受審者類別欄只在指標開非護理師且標題正在
  // 範本位置（床號之後第 1 欄，index 6）時認列；審核項目欄在它之後
  // （index 7，有類別欄時才後移）；答案欄起始位置隨之條件式。
  const hasRevieweeOptions = (opts?.revieweeOptions ?? []).length > 0;
  const hasRevieweeCol = hasRevieweeOptions && col.revieweeType === 6;
  // v1.48.0：審核項目欄只在指標有設 auditItems 且標題正在範本位置
  // （第 7 欄，index 6；有受審者類別欄時為 index 7）時認列；答案欄起始位置隨之條件式。
  const hasAuditItems = (opts?.auditItems ?? []).length > 0;
  const hasAuditCol = hasAuditItems && col.auditItem === (hasRevieweeCol ? 7 : 6);
  // 是否可進行審查（2026-11-22）：只在指標開該開關且標題正在範本位置
  // （受審者類別／審核項目欄之後）時認列；答案欄起始位置再後移一位。
  const hasReviewableCol =
    opts?.showReviewable === true &&
    col.reviewable === 6 + (hasRevieweeCol ? 1 : 0) + (hasAuditCol ? 1 : 0);
  const answerStart =
    6 +
    (hasRevieweeCol ? 1 : 0) +
    (hasAuditCol ? 1 : 0) +
    (hasReviewableCol ? 1 : 0);
  // 題目欄／備註欄配對（答案欄自 answerStart 起）。
  const titles = opts?.questionTitles;
  // 單一備註欄（v1.43.0 新格式）：標題恰為「備註」，位於最後一題之後。
  // 題目本身就叫「備註」時不誤判（此時不視為單一備註欄）。
  const isTitleNamedNote =
    !!titles && titles.some((t) => headerKey(t) === "備註");
  let singleNoteCol = -1;
  if (!isTitleNamedNote) {
    for (let j = answerStart; j < headerRow.length; j++) {
      if (headerKey(headerRow[j] ?? "") === "備註") {
        singleNoteCol = j;
        break;
      }
    }
  }
  const isNoteHeader = (idx: number): boolean => {
    const key = headerKey(headerRow[idx] ?? "");
    if (titles) {
      if (titles.some((t) => headerKey(t) === key)) return false;
      return titles.some((t) => headerKey(`${t}備註`) === key);
    }
    return key.endsWith("備註");
  };
  const answerCols: number[] = [];
  const noteCols: number[] = []; // -1＝該題無備註欄
  const paired =
    !!titles &&
    titles.length > 0 &&
    headerRow.length > answerStart + 1 &&
    headerKey(headerRow[answerStart + 1] ?? "") ===
      headerKey(`${titles[0]}備註`);
  if (paired && titles) {
    // 成對版面（舊格式）：每題結果欄＋備註欄交錯
    for (let i = 0; i < titles.length; i++) {
      const aCol = answerStart + 2 * i;
      if (aCol >= headerRow.length) break;
      answerCols.push(aCol);
      const nCol = aCol + 1;
      noteCols.push(
        nCol < headerRow.length &&
          headerKey(headerRow[nCol] ?? "") === headerKey(`${titles[i]}備註`)
          ? nCol
          : -1,
      );
    }
    // 成對版面之後的額外欄位：非備註標題者視為多餘題目欄（題數檢核會擋）
    for (let j = answerStart + 2 * titles.length; j < headerRow.length; j++) {
      if (j === singleNoteCol) continue;
      if (!isNoteHeader(j)) {
        answerCols.push(j);
        noteCols.push(-1);
      }
    }
  } else {
    // 單欄版面（新格式或舊範本）或未傳題目：逐欄判斷
    for (let j = answerStart; j < headerRow.length; j++) {
      if (j === singleNoteCol) continue;
      if (
        isNoteHeader(j) &&
        answerCols.length > 0 &&
        noteCols[noteCols.length - 1] === -1
      ) {
        noteCols[noteCols.length - 1] = j;
      } else if (!isNoteHeader(j)) {
        answerCols.push(j);
        noteCols.push(-1);
      }
      // 備註欄出現在無前導題目欄時忽略（不計入題數）
    }
  }
  const data: ResultImportRowInput[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const get = (k: string) => r[col[k]] ?? "";
    if (r.every((c) => c.trim() === "")) continue;
    const answers = answerCols.map((c) => (r[c] ?? "").trim());
    // 備註彙整（v1.43.0）：舊格式各題備註＋新格式單一備註欄合併進最後一題
    const mergedNote = mergeNoteParts([
      ...noteCols.map((c, qi) => ({
        questionNo: qi + 1,
        note: c >= 0 ? (r[c] ?? "").trim() : "",
      })),
      {
        questionNo: 0,
        note: singleNoteCol >= 0 ? (r[singleNoteCol] ?? "").trim() : "",
      },
    ]);
    const notes = answers.map((_, qi) =>
      qi === answers.length - 1 ? mergedNote : "",
    );
    data.push({
      lineNo: i + 1,
      code: get("code"),
      unitCode: get("unitCode"),
      monthRaw: get("monthRaw"),
      reviewerId: get("reviewerId"),
      personEmpNo: get("personEmpNo"),
      bedNo: get("bedNo"),
      auditItem: hasAuditCol ? (r[col.auditItem] ?? "").trim() : "",
      reviewedPersonType: hasRevieweeCol ? (r[col.revieweeType] ?? "").trim() : "",
      reviewableRaw: hasReviewableCol ? (r[col.reviewable] ?? "").trim() : "",
      answers,
      notes,
    });
  }
  return { headerErrors: [], hasAuditItemColumn: hasAuditCol, hasRevieweeColumn: hasRevieweeCol, hasReviewableColumn: hasReviewableCol, data };
}

/**
 * 結果匯入驗證（v1.21.0，v1.40.4 補 Google 表單對應，v1.43.0 備註改彙整）：
 * - 檔案級預檢：全部列指標代號須等於所選指標 code；題數（結果欄數）須等於
 *   該指標題目數（備註欄不計入）；任一不符即整檔中止（fileErrors 非空）。
 * - 逐列：受審單位須存在、審查月份須合法、審查員／受審人員欄可填職編
 *   或姓名（v1.88.46：姓名反查職編，唯一成功代入；查無／重複／姓名與
 *   職編不符進待處理清單，該列不匯入）、各題答案須為 是／否／不適用
 *   （「正確」＝是、「不正確」＝否；未填＝未答）；任一不符該列跳過。
 *   驗證通過的列，values.answers 已正規化為 是／否／不適用，
 *   values.notes 為已彙整的備註（僅最後一題有值，其餘為 ""），
 *   values.reviewDate 為匯入的完整日期（只有年月時為當月 1 日）。
 *   v1.48.0：指標有審核項目時，該欄未填或不在清單內皆為硬錯誤。
 *   分開計分（2026-11-22）：指標開非護理師時，受審者類別欄必填、且須
 *   為「護理師」或清單內的類別；指標未開非護理師時忽略此欄
 *   （values.reviewedPersonType 為 ""）。
 *   是否可進行審查（2026-11-22）：指標開該開關時，該欄必填、且須為
 *   「是，可審」或「否/無病人使用」（全形／半形斜線與逗號皆認，簡寫
 *   「是」「否」不認）；選「否」時跳過「已填＝題數」檢查，題目全空
 *   合法、計已審查件數、不計分；選「是」時維持現行必答規則。指標未開
 *   該開關時忽略此欄（values.reviewable 不寫入，舊紀錄缺值＝可審）。
 * - 職編直填的舊行為已改（2026-11-23 結果匯入寬鬆放行）：審查員／
 *   受審人員查無／重複／不符皆不再是錯誤，直接匯入原始值；受審人員
 *   空白亦放行；人員檔未載入亦不再報軟錯誤。待處理清單不再收這類列。
 */
/**
 * 不匯入清單（2026-11-22）：結果匯入時無法匯入的列，於下方另列一表，
 * 欄位只有列號、欄位、錯誤原因。錯誤文字對應回欄位名；對應不到的填「—」。
 */
export function resultErrorFieldLabel(error: string): string {
  const e = error ?? "";
  if (e.startsWith("受審單位")) return "受審單位";
  if (e.startsWith("審查月份")) return "審查月份";
  if (e.startsWith("審查員")) return "審查員";
  if (e.startsWith("受審人員")) return "受審人員";
  if (e.startsWith("審核項目")) return "審核項目";
  if (e.startsWith("受審者類別")) return "受審者類別";
  if (e.startsWith("是否可進行審查")) return "是否可進行審查";
  if (e.startsWith("答案須為") || e.startsWith("已填答案")) return "審查題目";
  if (e.includes("無法驗證審查員職編")) return "審查員";
  if (e.includes("無法驗證受審人員職編")) return "受審人員";
  return "—";
}

export interface NotImportedListItem {
  lineNo: number;
  field: string;
  reason: string;
}

/**
 * 由預覽列產出不匯入清單：不論軟、硬錯誤，只要該列無法匯入就列入，
 * 每則錯誤一列；軟錯誤列勾選「仍要匯入」後能匯入，即自清單移除。
 * 2026-11-23 起人員查無／重複／不符皆寬鬆放行，不再進待處理清單。
 */
export function buildNotImportedList(
  rows: Array<{
    lineNo: number;
    errors: string[];
    softErrors: string[];
    forceImport: boolean;
  }>,
): NotImportedListItem[] {
  const items: NotImportedListItem[] = [];
  for (const r of rows) {
    const willWrite =
      r.errors.length === 0 &&
      (r.softErrors.length === 0 || r.forceImport);
    if (willWrite) continue;
    for (const reason of [...r.errors, ...r.softErrors]) {
      items.push({
        lineNo: r.lineNo,
        field: resultErrorFieldLabel(reason),
        reason,
      });
    }
  }
  return items;
}

export function validateResultSheet(
  data: ResultImportRowInput[],
  ctx: {
    code: string;
    questionCount: number;
    unitHas: (code: string) => boolean;
    staffHas: (id: string) => boolean;
    staffLoaded: boolean;
    /** 該指標的審核項目清單（v1.48.0）：非空時逐列驗證審核項目欄 */
    auditItems: string[];
    /** 檔案是否有審核項目欄（v1.48.0，parseResultSheet 回傳；題數訊息用） */
    hasAuditItemColumn: boolean;
    /** 該指標的非護理師受審者類別清單（分開計分 2026-11-22）：
     * 非空時逐列驗證受審者類別欄（「護理師」＋清單） */
    revieweeOptions: string[];
    /** 檔案是否有受審者類別欄（分開計分 2026-11-22，parseResultSheet
     * 回傳；題數訊息用） */
    hasRevieweeColumn: boolean;
    /** 該指標是否開「顯示是否可進行審查」（2026-11-22）：開時逐列
     * 驗證是否可進行審查欄 */
    showReviewable: boolean;
    /** 檔案是否有是否可進行審查欄（2026-11-22，parseResultSheet
     * 回傳；題數訊息用） */
    hasReviewableColumn: boolean;
    /** 人員清單（v1.88.46，選填）：提供且 staffLoaded 時啟用姓名反查；
     * 未提供時沿用舊版 staffHas 職編檢查 */
    staffList?: StaffEntry[];
  },
): { fileErrors: string[]; rows: ResultImportRowResult[] } {
  // v1.88.46：姓名反查索引（每檔建一次）；未提供 staffList 時不啟用。
  const canResolve = ctx.staffLoaded && Array.isArray(ctx.staffList);
  const staffById = new Map<string, StaffEntry>();
  const staffByIdLower = new Map<string, StaffEntry>();
  let staffByName = new Map<string, StaffEntry[]>();
  if (canResolve) {
    for (const s of ctx.staffList!) {
      staffById.set(s.id, s);
      staffByIdLower.set(s.id.toLowerCase(), s);
    }
    staffByName = buildStaffNameIndex(ctx.staffList!);
  }
  /**
   * 人員格寬鬆取值（2026-11-23 結果匯入寬鬆放行：過去資料人員可能異動，
   * 查無／重複／不符皆不擋、不進待處理，直接寫原始值）：
   * - 反查成功：職編＝反查出的職編，姓名＝人員檔姓名。
   * - 查無／重複／不符：職編＝輸入的職編原文（姓名輸入時為 ""），
   *   姓名＝輸入的姓名原文（職編直填時為 ""）。
   * - 空白：職編、姓名皆 ""。未提供 staffList 或人員檔未載入時，
   *   原始值整格視為職編原文寫入。
   * 注意：姓名原文寫姓名欄、不寫職編欄；職編欄留空時，同月多個空白
   * 受審人員會撞身分鍵互蓋；同一人用姓名、職編兩種寫法會是兩筆。
   */
  const lenientPerson = (raw: string): { empNo: string; name: string } => {
    const t = raw.trim();
    if (!t) return { empNo: "", name: "" };
    if (canResolve) {
      const res = resolvePersonCell(t, staffById, staffByIdLower, staffByName);
      if (res.status === "resolved")
        return {
          empNo: res.empNo,
          name: staffById.get(res.empNo)?.name ?? res.inputName,
        };
      return { empNo: res.inputEmpNo, name: res.inputName };
    }
    return { empNo: t, name: "" };
  };
  const fileErrors: string[] = [];
  const badCode = data.filter((r) => r.code.trim() !== ctx.code);
  if (badCode.length > 0) {
    fileErrors.push(
      `指標代號須全部等於 ${ctx.code}（第 ${badCode
        .map((r) => r.lineNo)
        .join("、")} 列不符），已中止全部匯入`,
    );
  }
  const badCount = data.filter((r) => r.answers.length !== ctx.questionCount);
  if (badCount.length > 0) {
    // 分開計分（2026-11-22）：固定欄數＝6＋受審者類別欄＋審核項目欄
    // ＋是否可進行審查欄。
    const fixedCols =
      6 +
      (ctx.hasRevieweeColumn ? 1 : 0) +
      (ctx.hasAuditItemColumn ? 1 : 0) +
      (ctx.hasReviewableColumn ? 1 : 0);
    fileErrors.push(
      `題數須為 ${ctx.questionCount} 題（總欄數-${fixedCols}；第 ${badCount
        .map((r) => r.lineNo)
        .join("、")} 列欄數不符），已中止全部匯入`,
    );
  }
  if (fileErrors.length > 0)
    return {
      fileErrors,
      rows: data.map((r) => ({
        lineNo: r.lineNo,
        ok: false,
        errors: fileErrors,
        softErrors: [],
        pending: [],
        unitCode: r.unitCode.trim(),
        monthRaw: r.monthRaw,
        reviewerId: r.reviewerId.trim(),
        personEmpNo: r.personEmpNo.trim(),
        reviewerName: "",
        personName: "",
        auditItem: r.auditItem.trim(),
        reviewedPersonType: r.reviewedPersonType.trim(),
        reviewable: null,
        values: null,
      })),
    };
  const rows = data.map((r) => {
    const errors: string[] = [];
    const softErrors: string[] = [];
    const pending: PendingPersonItem[] = [];
    const unitCode = r.unitCode.trim();
    if (!unitCode) errors.push("受審單位未填");
    else if (!ctx.unitHas(unitCode)) errors.push(`受審單位 ${unitCode} 不存在`);
    const ymd = parseReviewDate(r.monthRaw);
    const ym = ymd ? { year: ymd.year, month: ymd.month } : null;
    if (!ym)
      errors.push(
        `審查月份「${r.monthRaw || "（空白）"}」格式須為 YYYY-MM 或 YYYY/MM/DD（如 2026/10/11，月、日不用補 0；亦支援 YYYY.MM.DD、Excel 日期序號）`,
      );
    // 2026-11-23 寬鬆放行：審查員查無／重複／不符／人員檔未載入皆不擋，
    // 不進待處理、不報軟錯誤，直接寫原始值；空白亦留空通過。
    const reviewer = lenientPerson(r.reviewerId);
    const reviewerId = reviewer.empNo;
    const reviewerName = reviewer.name;
    // 2026-11-23 寬鬆放行：受審人員同審查員規則；空白亦放行（職編、
    // 姓名皆 ""，身分鍵會以空職編計，見 lenientPerson 註解）。
    const person = lenientPerson(r.personEmpNo);
    const personEmpNo = person.empNo;
    const personName = person.name;
    const normalizedAnswers = r.answers.map((a) =>
      a === "" ? "" : normalizeResultAnswer(a),
    );
    const badAnswers = r.answers.filter(
      (a, i) => a !== "" && normalizedAnswers[i] === null,
    );
    if (badAnswers.length > 0)
      errors.push(
        `答案須為 是／否／不適用（正確＝是、不正確＝否）：${badAnswers.join("、")}`,
      );
    // v1.48.0：指標有審核項目時，該欄必填、且須為清單內的值（比照執行頁
    // 下拉單選）；指標無審核項目時忽略此欄（values.auditItem 為 ""）。
    const auditItem = r.auditItem.trim();
    const auditList = ctx.auditItems.map((x) => x.trim()).filter(Boolean);
    if (auditList.length > 0) {
      if (!auditItem) errors.push("審核項目未填");
      else if (!auditList.includes(auditItem))
        errors.push(`審核項目「${auditItem}」不在指標審核項目清單內`);
    }
    // 分開計分（2026-11-22）：指標開非護理師時，受審者類別欄必填、且須
    // 為「護理師」或清單內的類別（比照執行頁下拉單選）；指標未開非護理
    // 師時忽略此欄（values.reviewedPersonType 為 ""）。
    const reviewedPersonType = r.reviewedPersonType.trim();
    const revieweeList = (ctx.revieweeOptions ?? [])
      .map((x) => x.trim())
      .filter(Boolean);
    if (revieweeList.length > 0) {
      if (!reviewedPersonType) errors.push("受審者類別未填");
      else if (
        reviewedPersonType !== "護理師" &&
        !revieweeList.includes(reviewedPersonType)
      )
        errors.push(
          `受審者類別「${reviewedPersonType}」不在指標受審者類別清單內`,
        );
    }
    // 是否可進行審查（2026-11-22）：指標開該開關時，該欄必填、且須為
    // 「是，可審」或「否/無病人使用」（全形／半形斜線與逗號皆認，簡寫
    // 「是」「否」不認）；指標未開該開關時忽略此欄（reviewable 為 null，
    // values 不寫入）。
    const reviewableRaw = r.reviewableRaw.trim();
    let reviewable: boolean | null = null;
    if (ctx.showReviewable) {
      if (!reviewableRaw) errors.push("是否可進行審查未填");
      else {
        reviewable = parseReviewableValue(reviewableRaw);
        if (reviewable === null)
          errors.push(
            `是否可進行審查「${reviewableRaw}」須為「是，可審」或「否/無病人使用」`,
          );
      }
    }
    // v1.47.0：已填答案數（不含備註欄）須等於題數；空白答案算未填，
    // 不適用須填「不適用」才算有填。非法答案已另報錯時不重複報數。
    // 是否可進行審查（2026-11-22）：選「否」時跳過此檢查，題目全空合法。
    const filledCount = normalizedAnswers.filter(
      (a) => a !== "" && a !== null,
    ).length;
    if (
      badAnswers.length === 0 &&
      reviewable !== false &&
      filledCount !== ctx.questionCount
    )
      errors.push(
        `已填答案 ${filledCount} 題，與題數 ${ctx.questionCount} 題不符（空白答案不計入，未作答請填「不適用」）`,
      );
    if (errors.length > 0 || !ym || !ymd)
      return {
        lineNo: r.lineNo,
        ok: false,
        errors,
        softErrors,
        pending,
        unitCode,
        monthRaw: r.monthRaw,
        reviewerId,
        personEmpNo,
        reviewerName,
        personName,
        auditItem,
        reviewedPersonType,
        reviewable,
        values: null,
      };
    return {
      lineNo: r.lineNo,
      ok: true,
      errors: [],
      softErrors,
      pending,
      unitCode,
      monthRaw: r.monthRaw,
      reviewerId,
      personEmpNo,
      reviewerName,
      personName,
      auditItem,
      reviewedPersonType,
      reviewable,
      values: {
        code: ctx.code,
        unitCode,
        year: ym.year,
        month: ym.month,
        reviewDate: reviewDateString(ymd),
        reviewerId,
        personEmpNo,
        reviewerName,
        personName,
        bedNo: r.bedNo.trim(),
        auditItem: auditList.length > 0 ? auditItem : "",
        reviewedPersonType: revieweeList.length > 0 ? reviewedPersonType : "",
        ...(reviewable !== null ? { reviewable } : {}),
        answers: normalizedAnswers.map((a) => a ?? ""),
        notes: r.notes.map((n) => n.trim()),
      },
    };
  });
  return { fileErrors: [], rows };
}

/**
 * 結果匯入範本（v1.43.0）：前 6 欄固定＋每題結果欄，最後一題後再加一個
 * 「備註」欄（所有指標一律如此）；備註欄未填可留空。舊格式檔案（每題
 * 各有「{題目}備註」欄、或無備註欄）仍可匯入，見 parseResultSheet。
 * v1.48.0：指標有設 auditItems 時，床號之後（第 7 欄）多一欄「審核項目」，
 * 範例值取清單第一項；無審核項目的指標範本完全不變。
 * 分開計分（2026-11-22）：指標開非護理師時（revieweeOptions 非空），
 * 床號之後第 1 欄多一欄「受審者類別」，範例值「護理師」；審核項目欄
 * 在其後（第 8 欄）。未開非護理師的指標範本不加此欄。
 * 是否可進行審查（2026-11-22）：指標開該開關時（showReviewable），
 * 受審者類別／審核項目欄之後、第一題之前多一欄「是否可進行審查」，
 * 範例值「是，可審」。未開該開關的指標範本不加此欄。
 * v1.88.46：範例月份改完整日期 2026/10/11（審查日以此寫入）；
 * 審查員／受審人員欄名改「（職編或姓名）」。
 */
export function resultTemplateRows(
  code: string,
  questions: string[],
  auditItems?: string[],
  revieweeOptions?: string[],
  showReviewable?: boolean,
): string[][] {
  const items = (auditItems ?? []).map((x) => x.trim()).filter(Boolean);
  const hasAudit = items.length > 0;
  const hasReviewee =
    (revieweeOptions ?? []).map((x) => x.trim()).filter(Boolean).length > 0;
  const hasReviewable = showReviewable === true;
  return [
    [
      ...RESULT_FIXED_HEADERS,
      ...(hasReviewee ? ["受審者類別"] : []),
      ...(hasAudit ? ["審核項目"] : []),
      ...(hasReviewable ? ["是否可進行審查"] : []),
      ...questions,
      "備註",
    ],
    [
      code,
      "9A",
      "2026/10/11",
      "A12345",
      "B67890",
      "9A-01",
      ...(hasReviewee ? ["護理師"] : []),
      ...(hasAudit ? [items[0]] : []),
      ...(hasReviewable ? ["是，可審"] : []),
      ...questions.map(() => "是"),
      "",
    ],
  ];
}
