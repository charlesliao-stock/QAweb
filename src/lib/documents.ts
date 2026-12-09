/**
 * 文件管理（第 1 期骨架，v1.89.15＋第 1 期；不升版）。
 *
 * - 集合名沿用 guidelineDocs：firestore.rules 與 supabase/03-rls.sql 已預先放行
 *  （ganshi 類：登入可讀、幹事可寫），全程式原本零引用，本模組首次使用。
 * - 資料層一律走 src/lib/db.ts 雙寫，勿直接 import "firebase/firestore"。
 * - 第 1 期只做：清單＋查詢、CRUD＋狀態（品管審核表欄位佔位已於 2026-12-05 從頁面移除，資料保留）。
 * - 第 2 期（2026-12-03 定案，T1 B／T4 可設定）：動態簽核模板
 *   （依文件種類增減關卡，預設附件三段）、兩段審查閘門、退回重送、
 *   自審阻擋、審核完成才列正式文件。
 * - 第 4 期（2026-12-04，T4 定案）：定期修審——每年審閱系統自動派案、
 *   到期／逾期清單、手動發催繳（只記軌跡）；提醒天數／次數與逾期升級
 *   對象可設定，預設提醒到期前 30 天 1 次。
 *   NQMIS 三項（2026-12-05）：年度審閱間隔（預設 12 個月）與修訂間隔
 *   （預設 36 個月）亦改為可設定，存同一 review 設定；每年審閱到期日
 *   改以審閱日期（無則制定日期）＋年度審閱間隔月數重算（v1.89.27，
 *   計畫 §5.3 建議 (a)；不再讀恆空的 nextReviewDate），修訂到期日改為
 *   （修訂日期或制定日期）＋修訂間隔月數。
 *   批次匯入（匯入時登錄資料及版本，版本快照全文一併寫入）。
 * - 第 6 期（2026-12-04，T5 未定，先做「只列管、不擋」）：閱讀簽收，
 *   完成度以「人×版本」追蹤；v1.89.62 起整功能移除（helper 已刪，
 *   guidelineDocReceipts 舊資料與規則層保留，不動資料庫）。
 * - 第 3 期（2026-12-03，版本凍結）：正式文件核准時寫入
 *   guidelineDocs/{id}/versions/{版號} 全文快照（append-only）；
 *   正式文件修訂須走「發起修訂→草稿→送審（附舊版快照全文與新舊
 *   diff）→核准後自動升小版」；直接編輯正式文件已擋下（見頁面）。
 *   指標改版的三元組凍結見 src/lib/indicators.ts 的 pickFrozenAuditForm
 *   與 src/features/ReviewExecutePage.tsx 的凍結讀取。
 */
import { collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc } from "./db";
import { getFirebaseDb } from "./firebase";
import { logAudit } from "./audit";
import type { LinkedIndicatorReminder } from "./reviewCases";
import { maskName } from "./mask";
import { parseImportDate } from "./dateParse";
import {
  caseRolesOf,
  checkSingleRolePerCase,
  ORG_ROLE_CONVENER,
  ORG_ROLE_OFFICER,
  ORG_ROLE_REVIEWER,
  type ApprovalScope,
} from "./orgStructure";

export const DOCUMENTS_COLLECTION = "guidelineDocs";

/** 五類文件（規劃書 §3.1；護理指標另分結構／過程／結果，衛教教材另分書面／影音／電子書）。 */
export const DOCUMENT_CATEGORIES = [
  "照護標準",
  "護理技術",
  "作業指導書",
  "護理指標",
  "衛教教材",
] as const;
export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];

/**
 * 文件類別（v1.89.50，2026-12-08 定案）：畫面上的「文件類別」以送審設定
 * 的六類為準（非底層五值）：護理指標、專科照護標準、作業指導書、衛教教材、
 * 照護標準(管路)、護理技術。底層 GuidelineDoc.category 仍存五值之一，
 * 六類標籤經 DOCUMENT_CATEGORY_TARGETS 對應到底層（類別，子類）。
 * 此陣列只是「未設定時的初始值」；管理員在文件管理設定頁編輯增減後，
 * 以設定檔 settings.categories 為準（見 resolveDocumentCategories），
 * 程式碼內不再把此陣列當作唯一來源。
 */
export const DEFAULT_DOCUMENT_CATEGORY_LABELS: readonly string[] = [
  "護理指標",
  "專科照護標準",
  "作業指導書",
  "衛教教材",
  "照護標準(管路)",
  "護理技術",
];

/** 六類標籤 → 底層（類別，子類）。自訂類別無對應時回 null（類別即標籤本身、無子類）。 */
export const DOCUMENT_CATEGORY_TARGETS: Record<string, { category: string; subCategory: string }> = {
  護理指標: { category: "護理指標", subCategory: "" },
  專科照護標準: { category: "照護標準", subCategory: "專科" },
  作業指導書: { category: "作業指導書", subCategory: "" },
  衛教教材: { category: "衛教教材", subCategory: "" },
  // 2026-12-09：3.xlsx 衛教教材的類別欄寫「衛教指導教材」，舊對照表無此鍵，
  // 寬鬆匯入時被改存為「照護標準」（276 筆）；補別名對應回衛教教材。
  衛教指導教材: { category: "衛教教材", subCategory: "" },
  "照護標準(管路)": { category: "照護標準", subCategory: "管路" },
  護理技術: { category: "護理技術", subCategory: "" },
};

/** 六類標籤的（類別，子類）對應；自訂類別回 { category: 標籤, subCategory: "" }。 */
export function documentCategoryTarget(label: string): { category: string; subCategory: string } {
  return DOCUMENT_CATEGORY_TARGETS[label.trim()] ?? { category: label.trim(), subCategory: "" };
}

/** 底層（類別，子類）→ 畫面標籤；無對應時回「類別／子類」或類別本身（舊值保留顯示用）。 */
export function labelForDocumentCategory(category: string, subCategory: string): string {
  const found = Object.entries(DOCUMENT_CATEGORY_TARGETS).find(
    ([, target]) => target.category === category && target.subCategory === (subCategory ?? ""),
  );
  if (found) return found[0];
  return subCategory ? `${category}／${subCategory}` : category;
}

/** 正規化管理端文件類別清單：去空白、去空字串、去重；空值回空陣列（呼叫端退回初始值）。 */
export function normalizeDocumentCategories(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const text = item.trim();
    if (text && !out.includes(text)) out.push(text);
  }
  return out;
}

/** 生效的文件類別清單：設定有值用設定值，未設定用六類初始值。 */
export function resolveDocumentCategories(
  settings: { categories?: string[] } | null | undefined,
): string[] {
  const managed = normalizeDocumentCategories(settings?.categories);
  return managed.length > 0 ? managed : [...DEFAULT_DOCUMENT_CATEGORY_LABELS];
}

/** 匯入／表單接受的類別值：底層五值、六類標籤、或管理員自訂類別皆接受；其餘為未知值。 */
export function isAcceptedDocumentCategory(
  value: string,
  settings: { categories?: string[] } | null | undefined = null,
): boolean {
  const text = (value ?? "").trim();
  if (!text) return false;
  if ((DOCUMENT_CATEGORIES as readonly string[]).includes(text)) return true;
  return resolveDocumentCategories(settings).includes(text);
}

/** 子類：照護標準（專科／技術／管路）、護理指標（結構／過程／結果）、衛教教材（書面／影音／電子書）。
 * 護理技術／作業指導書無子類（表單下拉停用、值留空）。
 * 此為預設值；管理員在文件管理頁「子類設定」改過後，以設定檔為準（見 resolveSubCategories）。 */
export const DOCUMENT_SUBCATEGORIES: Record<DocumentCategory, string[]> = {
  照護標準: ["專科", "技術", "管路"],
  護理技術: [],
  作業指導書: [],
  護理指標: ["結構類", "過程類", "結果類"],
  衛教教材: ["書面", "影音", "電子書"],
};


/**
 * 衛教教材編號規則（2026-12-09）：編號含「護理-衛教」者一律為衛教教材，
 * 不受 Excel 類別欄影響。3.xlsx 的 276 筆衛教教材類別欄寫「衛教指導教材」，
 * 曾被寬鬆匯入改存為「照護標準」；此規則用於匯入解析（見
 * parseGuidelineDocImportRows）、讀取正規化（見 storedDocumentCategory）
 * 與已入庫資料的批次更正（見 batchFixHealthEduCategory）。
 */
export function isHealthEduCode(code: string): boolean {
  return (code ?? "").includes("護理-衛教");
}

/** 匯入／舊資料的類別值轉底層儲存值：六類標籤對應到底層類別，底層五值不變，
 * 其餘未知值退回「照護標準」（與既有寬鬆匯入行為一致）。
 * 編號規則優先：編號含「護理-衛教」時一律為「衛教教材」（見 isHealthEduCode）。 */
export function storedDocumentCategory(category: string, code = ""): DocumentCategory {
  if (isHealthEduCode(code)) return "衛教教材";
  const target = DOCUMENT_CATEGORY_TARGETS[(category ?? "").trim()];
  if (target) return target.category as DocumentCategory;
  return (DOCUMENT_CATEGORIES as readonly string[]).includes(category)
    ? (category as DocumentCategory)
    : "照護標準";
}

/** 匯入／舊資料的類別值轉底層子類：原值有填沿用原值，未填時六類標籤自帶子類。 */
export function storedDocumentSubCategory(category: string, subCategory: string): string {
  if ((subCategory ?? "").trim()) return subCategory;
  const target = DOCUMENT_CATEGORY_TARGETS[(category ?? "").trim()];
  if (target && target.subCategory) return target.subCategory;
  return subCategory ?? "";
}

/**
 * 正規化管理端子類設定（寫入設定與讀取時皆用）：key 為類別標籤或底層類別，
 * 每類去空白、去空字串、去重；非陣列值忽略。
 * 注意：空陣列是有意義值（該類別無子類），不可與「未設定」混淆。
 */
export function normalizeSubCategories(raw: unknown): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!key.trim()) continue;
    if (!Array.isArray(value)) continue;
    const items: string[] = [];
    for (const item of value) {
      if (typeof item !== "string") continue;
      const text = item.trim();
      if (text && !items.includes(text)) items.push(text);
    }
    out[key] = items;
  }
  return out;
}

/**
 * 解析生效的子類對照：逐類別 fallback——設定有該類別 key 時用設定值
 * （含空陣列＝該類別無子類），缺該類別 key 時用 DOCUMENT_SUBCATEGORIES
 * 預設值；無管理資料（null／undefined／空物件）時全用預設值，舊資料不斷。
 */
export function resolveSubCategories(
  managed: Record<string, string[]> | null | undefined,
): Record<DocumentCategory, string[]> {
  const normalized = normalizeSubCategories(managed ?? {});
  const out = {} as Record<DocumentCategory, string[]>;
  for (const category of DOCUMENT_CATEGORIES) {
    out[category] =
      Object.prototype.hasOwnProperty.call(normalized, category)
        ? [...normalized[category]]
        : [...DOCUMENT_SUBCATEGORIES[category]];
  }
  return out;
}

/**
 * 解析生效的子類對照（依文件類別標籤，v1.89.50）：每類標籤取其底層類別的
 * 管理端設定（key 可以是底層類別或標籤本身），缺 key 時用預設子類。
 * 自訂類別無預設子類，缺 key 時為空陣列。
 */
export function resolveDocumentSubCategories(
  managed: Record<string, string[]> | null | undefined,
  categories: readonly string[] = DEFAULT_DOCUMENT_CATEGORY_LABELS,
): Record<string, string[]> {
  const normalized = normalizeSubCategories(managed ?? {});
  const out: Record<string, string[]> = {};
  for (const label of categories) {
    const target = documentCategoryTarget(label);
    const fromTarget =
      Object.prototype.hasOwnProperty.call(normalized, target.category)
        ? normalized[target.category]
        : Object.prototype.hasOwnProperty.call(normalized, label)
          ? normalized[label]
          : null;
    out[label] =
      fromTarget !== null
        ? [...fromTarget]
        : [...(DOCUMENT_SUBCATEGORIES[target.category as DocumentCategory] ?? [])];
  }
  return out;
}
export const DOCUMENT_STATUSES = ["草稿", "送審中", "正式", "廢止"] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];

/** 品管審查表確認項目（附件《護理標準文件審查表》第 4 項確認事項）。
 * v1.89.58：此為八群「預設」關卡名稱（預設矩陣排序），
 * 不再是封閉集合——關卡名稱可自由改寫（見 ReviewCheckItemGroup）。
 * v1.89.59：設定頁關卡名稱欄不再提供快速套用下拉，此常數僅供預設矩陣
 * 排序與 wizard 預設群組使用。 */
export const REVIEW_CONFIRM_ITEMS = [
  "大綱",
  "編排",
  "日期",
  "字型",
  "參考資料",
  "內容",
  "衛教表面效度",
  "圖／照片／影片／音樂來源",
] as const;

/**
 * 確認項目群組（v1.89.58：自由文字，不再限八群）。
 * 關卡名稱改寫後，進度／快照／必要項目對應一律以確認項目 id 識別，
 * 不以群組名稱字串比對（wizard 分組顯示仍以名稱分組，同名合併顯示）。
 * 重名允許：同名不同 id 的列各自獨立，顯示時合併為同一群組標題。
 */
export type ReviewCheckItemGroup = string;

/**
 * 確認項目必要項目（v1.89.55 定案，v1.89.56 由 documents.ts 統一來源，
 * reviewFormWizard.REQUIRED_CHECK_ITEM_IDS 為同一份的別名）：
 * 「內容正確、簡潔、流暢」與「衛教表面效度」不可勾不適用。
 */
export const REQUIRED_REVIEW_CHECK_ITEM_IDS: readonly string[] = ["content", "public-validity"];

/**
 * 可編的確認項目設定（v1.89.56，Q4 B）：審核表設定頁每模板 key 一份，
 * 存 settings.reviewFormItems[key]；建案時快照進案件（見 reviewCases
 * ReviewCase.checkItems），管理員改寫文字後舊案仍照快照走完。
 */
export interface ReviewCheckItemSetting {
  id: string;
  group: ReviewCheckItemGroup;
  /** specific＝類別專屬（大綱／編排／日期），common＝共通項目。 */
  kind: "specific" | "common";
  /** 可編文字（預設見 reviewFormWizard.WORD_REVIEW_FORM_TEMPLATES）。 */
  text: string;
  /** 僅適用於列出的子類（例：專科大綱只適用子類「專科」）；未列即全部適用。 */
  appliesToSubCategories?: string[];
  /** 是否可勾不適用（必要項目一律 false，正規化時強制鎖定）。 */
  canBeNotApplicable: boolean;
  /** 子項目（v1.89.58）：確認內容的子確認項目，適用類別／流程繼承父項。 */
  subItems?: ReviewFormCheckSubItem[];
  /** 簽名欄（v1.89.60，Q3–Q6）：掛在確認項目下的民眾手寫簽名欄，可多個；
   * 適用類別／流程繼承父項；預設必填、計進度、手寫圖存檔。 */
  signatureFields?: ReviewFormSignatureField[];
}

/**
 * 列級簽名欄（v1.89.60，Q3–Q6）：
 * - 一列可掛多個（Q3 B：像子項目一樣可一直新增，不是每列固定一個）；
 * - 簽名人為民眾（Q4 A）；手寫板簽署，手寫圖存檔（Q5 B）；
 * - 必填、計進度（Q6 A）：每個簽名欄算一個進度單位，沒簽不算完成；
 * - 本身不可勾不適用（Q2 A 精神）；父項可勾不適用且被勾時，整列含簽名欄
 *   一起算不適用（見 reviewFormWizard.flattenConfirmProgressUnits）。
 * - id 全域唯一（設定頁產生時以父項 id 為前綴），進度／簽名狀態一律以 id 識別。
 */
export interface ReviewFormSignatureField {
  id: string;
  /** 簽名欄標題（設定頁可編輯，預設「簽名欄 1、2…」；wizard 以此標題顯示，
   * 與案級「民眾簽名」區分）。 */
  title: string;
  /** 是否必填（預設 true；必填者未簽不算完成）。 */
  required: boolean;
}

/** 正規化簽名欄陣列：空標題／重複 id 者捨棄，必填預設 true。 */
export function normalizeReviewFormSignatureFields(raw: unknown): ReviewFormSignatureField[] {
  if (!Array.isArray(raw)) return [];
  const out: ReviewFormSignatureField[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as Record<string, unknown>;
    const id = typeof row.id === "string" ? row.id.trim() : "";
    const title = typeof row.title === "string" ? row.title.trim() : "";
    if (!id || !title || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, title, required: row.required !== false });
  }
  return out;
}

/** 同一父項內簽名欄上下移動（v1.89.60，Q7 A：只在同一父項內調換，不可跨父項）。 */
export function moveReviewFormSignatureField(
  signatureFields: ReviewFormSignatureField[],
  fromIndex: number,
  toIndex: number,
): ReviewFormSignatureField[] {
  return moveReviewFormListItem(signatureFields, fromIndex, toIndex);
}

/**
 * 列級簽名欄手寫圖上限（v1.89.60，Q5 B）：
 * 單張手寫圖 data URL 以 200KB 為上限；wizard 端儲存前先降解析度再存，
 * 模型層（reviewCases.updateReviewFormState）超限擋下，避免 Firestore 單筆過大。
 */
export const REVIEW_SIGNATURE_IMAGE_MAX_BYTES = 200_000;

/** 手寫圖 data URL 的位元組數（base64 長度換算；非 base64 圖片 data URL 回 0）。 */
export function signatureImageByteSize(dataUrl: string): number {
  const match = /^data:image\/[a-zA-Z0-9.+-]+;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl.trim());
  if (!match) return 0;
  const body = match[1].replace(/=+$/, "");
  return Math.floor((body.length * 3) / 4);
}

/** 簽名圖降解析度目標尺寸（等比縮放至 maxWidth；已夠小者回原尺寸）。 */
export function fitSignatureDimensions(
  width: number,
  height: number,
  maxWidth: number,
): { width: number; height: number } {
  if (width <= maxWidth || width <= 0 || height <= 0) return { width, height };
  const scale = maxWidth / width;
  return { width: maxWidth, height: Math.max(1, Math.round(height * scale)) };
}

/**
 * 子確認項目（v1.89.58）：掛在確認項目下的子項。
 * - id 全域唯一（設定頁產生時以父項 id 為前綴），進度／勾選一律以 id 識別。
 * - 適用類別／流程繼承父項，不另存；文字可編輯、可新增／刪除。
 * - canBeNotApplicable 為子項自己的開關（父項為必要項目時，父項本身鎖定，
 *   子項仍可勾不適用；見 Q4 A）。
 */
export interface ReviewFormCheckSubItem {
  id: string;
  text: string;
  canBeNotApplicable: boolean;
}

/** 正規化子項目陣列：空文字／重複 id 者捨棄，開關預設可勾。 */
export function normalizeReviewFormCheckSubItems(raw: unknown): ReviewFormCheckSubItem[] {
  if (!Array.isArray(raw)) return [];
  const out: ReviewFormCheckSubItem[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as Record<string, unknown>;
    const id = typeof row.id === "string" ? row.id.trim() : "";
    const text = typeof row.text === "string" ? row.text.trim() : "";
    if (!id || !text || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, text, canBeNotApplicable: row.canBeNotApplicable !== false });
  }
  return out;
}

/** 正規化單一確認項目設定（缺欄位／空文字者捨棄，必要項目鎖定不可不適用）。
 * v1.89.58：群組名稱為自由文字（空字串才捨棄），不再限八群。 */
export function normalizeReviewCheckItemSetting(raw: unknown): ReviewCheckItemSetting | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Record<string, unknown>;
  const id = typeof data.id === "string" ? data.id.trim() : "";
  const text = typeof data.text === "string" ? data.text.trim() : "";
  if (!id || !text) return null;
  const group = typeof data.group === "string" ? data.group.trim() : "";
  if (!group) return null;
  const kind = data.kind === "common" ? "common" : "specific";
  const applies = Array.isArray(data.appliesToSubCategories)
    ? (data.appliesToSubCategories as unknown[])
        .filter((item): item is string => typeof item === "string" && item.trim() !== "")
        .map((item) => item.trim())
    : [];
  const locked = (REQUIRED_REVIEW_CHECK_ITEM_IDS as readonly string[]).includes(id);
  const subItems = normalizeReviewFormCheckSubItems(data.subItems);
  const signatureFields = normalizeReviewFormSignatureFields(data.signatureFields);
  return {
    id,
    group,
    kind,
    text,
    ...(applies.length > 0 ? { appliesToSubCategories: applies } : {}),
    canBeNotApplicable: locked ? false : data.canBeNotApplicable !== false,
    ...(subItems.length > 0 ? { subItems } : {}),
    ...(signatureFields.length > 0 ? { signatureFields } : {}),
  };
}

/** 正規化確認項目設定對照（key 為模板 key；空清單視為未設定）。 */
export function normalizeReviewFormItems(
  raw: unknown,
): Record<string, ReviewCheckItemSetting[]> {
  const out: Record<string, ReviewCheckItemSetting[]> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!key.trim() || !Array.isArray(value)) continue;
    const items = value
      .map((entry) => normalizeReviewCheckItemSetting(entry))
      .filter((entry): entry is ReviewCheckItemSetting => entry !== null);
    if (items.length > 0) out[key] = items;
  }
  return out;
}

/** 流程類別（審核表矩陣欄：制定／修訂／廢止，可多選；Q3）。 */
export type ReviewFormFlowKind = "制定" | "修訂" | "廢止";
export const REVIEW_FORM_FLOW_KINDS: readonly ReviewFormFlowKind[] = ["制定", "修訂", "廢止"];

/**
 * 審核表矩陣列（v1.89.57，Q1–Q5：獨立頁以五欄表格為主，不再一卡一類別；
 * v1.89.58：關卡名稱自由文字、子項目、共通自動適用、適用來源動態）：
 * 一列＝一筆設定，五欄——關卡名稱（群組，自由文字，可改寫；預設八群見
 * REVIEW_CONFIRM_ITEMS，僅作排序與快速套用）、流程類別（定／修／廢，
 * 可多選）、適用文件類別或指標（動態文件類別＋「指標」即護理指標標籤，
 * 不另建重複標籤；另有「共通項目」選項，見 kind）、確認內容
 * （Word 2024 文字，可編輯、可新增／刪除，可掛子項目）、是否可不適用
 * （可勾不適用，必要項目鎖定 false）。
 * 適用類別存六類標籤（labelForDocumentCategory 的回傳值，如「專科照護標準」
 * 「照護標準(管路)」）；建案時以案件標籤比對（見 resolveReviewFormMatrixItems）。
 * kind=common 的列自動適用全部類別（Q2 A）：建案解析時每類別取
 * 「該類別勾選的列＋共通項目列」聯集，不用逐類勾。
 * appliesToSubCategories 不再用於矩陣（標籤已編碼子類，正規化時捨棄）；
 * 關卡（審核鏈）不在此模型內，沿用現行公版＋每類別關卡解析（resolveV4TemplateSteps）。
 * 已刪除的文件類別標籤不靜默丟棄：正規化時保留，設定頁標示為已刪除類別，
 * 解析時比對不到任何案件標籤（自然不命中）。
 */
export interface ReviewFormMatrixItem {
  id: string;
  /** 關卡名稱（確認項目的群組，自由文字）。 */
  group: ReviewCheckItemGroup;
  /** specific＝類別專屬，common＝共通項目（自動適用全部類別）。 */
  kind: "specific" | "common";
  /** 確認內容（可編文字）。 */
  text: string;
  /** 適用文件類別或指標（動態類別標籤；空＝不適用於任何案件，common 列除外）。 */
  appliesToCategories: string[];
  /** 適用流程（制定／修訂／廢止；空＝不適用於任何流程）。 */
  appliesToFlows: ReviewFormFlowKind[];
  /** 是否可勾不適用（必要項目一律 false，正規化時強制鎖定）。 */
  canBeNotApplicable: boolean;
  /** 子項目（v1.89.58，適用類別／流程繼承父項）。 */
  subItems?: ReviewFormCheckSubItem[];
  /** 簽名欄（v1.89.60，Q3–Q6：民眾手寫簽名欄，可多個，適用類別／流程繼承父項）。 */
  signatureFields?: ReviewFormSignatureField[];
}

/** 審核表矩陣「共通項目」選項（kind=common 的列；非文件類別標籤）。 */
export const MATRIX_COMMON_CATEGORY_LABEL = "共通項目";
/** 審核表矩陣「指標」選項即護理指標類別標籤（Q1 A，不另建重複標籤）。 */
export const MATRIX_INDICATOR_CATEGORY_LABEL = "護理指標";

/**
 * 審核表矩陣適用選項（v1.89.58）：動態文件類別（文件管理設定，
 * resolveDocumentCategories）＋「指標」（護理指標標籤，若管理員已將其
 * 自文件類別移除仍補上，指標建案才有目標可勾）＋「共通項目」。
 * 「作業標準」不再自動附加（v1.89.57 的寫死附加已移除）：管理員如需該類，
 * 請在文件管理設定加入同名類別；已存列勾過的「作業標準」視為已刪除類別保留。
 */
export function resolveReviewFormMatrixCategoryLabels(
  settings: { categories?: string[] } | null | undefined,
): string[] {
  const labels = resolveDocumentCategories(settings);
  if (!labels.includes(MATRIX_INDICATOR_CATEGORY_LABEL)) {
    labels.push(MATRIX_INDICATOR_CATEGORY_LABEL);
  }
  return [...labels, MATRIX_COMMON_CATEGORY_LABEL];
}

/** 預設矩陣的類別標籤（動態文件類別＋護理指標；不含「共通項目」，共通列由 kind 產生）。 */
export function resolveReviewFormMatrixDefaultLabels(
  settings: { categories?: string[] } | null | undefined,
): string[] {
  const labels = resolveDocumentCategories(settings);
  if (!labels.includes(MATRIX_INDICATOR_CATEGORY_LABEL)) {
    labels.push(MATRIX_INDICATOR_CATEGORY_LABEL);
  }
  return labels;
}

/** 正規化單一矩陣列（缺欄位／空文字者捨棄，必要項目鎖定不可不適用；群組自由文字）。 */
export function normalizeReviewFormMatrixItem(raw: unknown): ReviewFormMatrixItem | null {
  const base = normalizeReviewCheckItemSetting(raw);
  if (!base) return null;
  const data = raw as Record<string, unknown>;
  const categories = Array.isArray(data.appliesToCategories)
    ? [
        ...new Set(
          (data.appliesToCategories as unknown[])
            .filter((item): item is string => typeof item === "string" && item.trim() !== "")
            .map((item) => item.trim()),
        ),
      ]
    : [];
  const flows = Array.isArray(data.appliesToFlows)
    ? [
        ...new Set(
          (data.appliesToFlows as unknown[]).filter(
            (item): item is ReviewFormFlowKind =>
              item === "制定" || item === "修訂" || item === "廢止",
          ),
        ),
      ]
    : [...REVIEW_FORM_FLOW_KINDS];
  return {
    id: base.id,
    group: base.group,
    kind: base.kind,
    text: base.text,
    appliesToCategories: categories,
    appliesToFlows: flows,
    canBeNotApplicable: base.canBeNotApplicable,
    ...(base.subItems?.length ? { subItems: base.subItems } : {}),
    ...(base.signatureFields?.length ? { signatureFields: base.signatureFields } : {}),
  };
}

/** 正規化矩陣列陣列（空陣列＝未設定，呼叫端改用 Word 預設矩陣或舊值）。 */
export function normalizeReviewFormMatrix(raw: unknown): ReviewFormMatrixItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry) => normalizeReviewFormMatrixItem(entry))
    .filter((entry): entry is ReviewFormMatrixItem => entry !== null);
}

/**
 * 舊版每類別設定 key → 矩陣適用類別標籤（v1.89.57 遷移對照）：
 * - 「預設」→ 全部標籤（舊預設適用全部類別）；
 * - 類別 key（如「照護標準」）→ 該類別對應的全部標籤（專科照護標準＋照護標準(管路)）；
 * - 類別／子類 key（如「照護標準／專科」）→ 對應單一標籤（專科照護標準）；
 * - 未知 key（非標籤亦非類別）→ 空（該筆遷移後無適用類別，解析時不命中，
 *   舊值仍由 resolveReviewFormItems fallback 覆蓋，不丟失）。
 */
export function labelsForLegacyReviewFormKey(
  key: string,
  categoryLabels: readonly string[],
): string[] {
  const trimmed = key.trim();
  if (!trimmed) return [];
  if (trimmed === "預設") return [...categoryLabels];
  if (trimmed === "作業標準") return ["作業標準"];
  const parts = trimmed.split("／");
  if (parts.length === 2) {
    const label = labelForDocumentCategory(parts[0], parts[1]);
    return categoryLabels.includes(label) ? [label] : [];
  }
  const matched = categoryLabels.filter(
    (label) => documentCategoryTarget(label).category === trimmed,
  );
  if (matched.length > 0) return matched;
  return categoryLabels.includes(trimmed) ? [trimmed] : [];
}

/**
 * 舊版每類別設定遷移為矩陣（v1.89.57，純函式）：
 * - 同 id＋同文字合併為一列（適用類別聯集）；同 id 不同文字分列（建案解析時
 *   同 id 第一列優先，見 resolveReviewFormMatrixItems）。
 * - 流程一律全選（舊設定無流程區分）。
 * - 已在 existing 內的同 id＋同文字列只聯集適用類別，不重複產生。
 * - 呼叫端（normalizeDocumentApprovalSettings）只在設定檔尚未存有
 *   reviewFormMatrix 欄位時遷移一次；已存矩陣者不再遷移，管理員在矩陣頁
 *   取消勾選／刪除列不會被舊值默默還原。
 * - 舊 reviewFormItems 保留在設定檔內（沿用 v1.89.56 舊欄保留慣例），
 *   解析時矩陣無命中才退回舊值（無獨立標籤的子類如「技術」即走此路）。
 */
export function migrateLegacyReviewFormItemsToMatrix(
  legacy: Record<string, ReviewCheckItemSetting[]>,
  existing: ReviewFormMatrixItem[],
  categoryLabels: readonly string[],
): ReviewFormMatrixItem[] {
  const out: ReviewFormMatrixItem[] = existing.map((row) => ({
    ...row,
    appliesToCategories: [...row.appliesToCategories],
    appliesToFlows: [...row.appliesToFlows],
    ...(row.subItems?.length ? { subItems: row.subItems.map((sub) => ({ ...sub })) } : {}),
    ...(row.signatureFields?.length
      ? { signatureFields: row.signatureFields.map((sig) => ({ ...sig })) }
      : {}),
  }));
  const findRow = (id: string, text: string): ReviewFormMatrixItem | undefined =>
    out.find((row) => row.id === id && row.text === text);
  // 遷移順序：類別 key 依標籤順序，未知 key 次之，「預設」最後（列順即顯示順）。
  const labelOrder = new Map(categoryLabels.map((label, index) => [label, index]));
  const keyOrder = (key: string): number => {
    if (key.trim() === "預設") return Number.MAX_SAFE_INTEGER;
    const labels = labelsForLegacyReviewFormKey(key, categoryLabels);
    if (labels.length === 0) return Number.MAX_SAFE_INTEGER - 1;
    return Math.min(...labels.map((label) => labelOrder.get(label) ?? 999));
  };
  const keys = Object.keys(legacy).sort((a, b) => keyOrder(a) - keyOrder(b));
  for (const key of keys) {
    const keyLabels = labelsForLegacyReviewFormKey(key, categoryLabels);
    for (const item of legacy[key] ?? []) {
      // 項目自身的子類限制（例：專科大綱只適用「專科」）須跟著走：只保留
      // 對應子類的標籤，否則專科大綱會被誤勾到管路欄（舊版由 wizard 子類
      // 篩選擋下，矩陣以標籤比對，須在遷移時就收斂）。
      const labels = item.appliesToSubCategories?.length
        ? keyLabels.filter((label) => {
            const target = documentCategoryTarget(label);
            return (
              target.subCategory !== "" &&
              item.appliesToSubCategories!.includes(target.subCategory)
            );
          })
        : keyLabels;
      const locked = (REQUIRED_REVIEW_CHECK_ITEM_IDS as readonly string[]).includes(item.id);
      const row = findRow(item.id, item.text);
      if (row) {
        for (const label of labels) {
          if (!row.appliesToCategories.includes(label)) row.appliesToCategories.push(label);
        }
        continue;
      }
      out.push({
        id: item.id,
        group: item.group,
        kind: item.kind,
        text: item.text,
        appliesToCategories: [...labels],
        appliesToFlows: [...REVIEW_FORM_FLOW_KINDS],
        canBeNotApplicable: locked ? false : item.canBeNotApplicable !== false,
        ...(item.subItems?.length ? { subItems: item.subItems.map((sub) => ({ ...sub })) } : {}),
        ...(item.signatureFields?.length
          ? { signatureFields: item.signatureFields.map((sig) => ({ ...sig })) }
          : {}),
      });
    }
  }
  return out;
}

/**
 * 矩陣解析（v1.89.57；v1.89.58：共通列自動適用全部類別，子項目跟著父項走）。
 * - 標籤＝labelForDocumentCategory（類別，子類），如「專科照護標準」；
 *   無獨立標籤的子類（如「技術」）比對不到 specific 列，但 kind=common
 *   的列仍自動適用（Q2 A），只有兩者皆無才回 null 走舊值／Word 預設。
 * - 共通項目列（kind=common）不論勾選哪類都命中；解析結果為
 *   「該類別勾選的列＋共通項目列」聯集，順序即矩陣列順。
 * - 流程：kind「審閱」視同「修訂」（與 v4 公版鏈一致）；制定／修訂／廢止
 *   照勾選比對；kind 未傳／未知時不過濾流程。
 * - 同 id 多列（同 id 不同文字）時第一列優先，其餘捨棄（wizard 快照以 id 為鍵）。
 * - 子項目跟著父項快照（適用類別／流程繼承父項，不另行比對）。
 * 缺值回 null，呼叫端改走舊值／Word 預設（見 reviewFormWizard）。
 */
export function resolveReviewFormMatrixItems(
  settings: { reviewFormMatrix?: ReviewFormMatrixItem[] } | null | undefined,
  category: string,
  subCategory: string,
  kind: string,
): ReviewCheckItemSetting[] | null {
  const rows = settings?.reviewFormMatrix ?? [];
  if (rows.length === 0) return null;
  const label = labelForDocumentCategory(category, subCategory);
  // v1.89.58：類別層級比對——列勾「護理指標」應命中子類為結構類／過程類／
  // 結果類的指標案（labelForDocumentCategory 對此類子類回「護理指標／結構類」，
  // 無獨立標籤）；同理列勾底層類別（如「照護標準」）應命中其全部子類。
  // v1.89.57 只有精確標籤比對，指標有子類時矩陣列命中不到（退回 Word 預設）。
  const bareCategory = (category ?? "").trim();
  const flow = kind === "審閱" ? "修訂" : kind;
  const flowKnown = flow === "制定" || flow === "修訂" || flow === "廢止";
  const seen = new Set<string>();
  const out: ReviewCheckItemSetting[] = [];
  for (const row of rows) {
    if (
      row.kind !== "common" &&
      !row.appliesToCategories.includes(label) &&
      !(bareCategory !== "" && row.appliesToCategories.includes(bareCategory))
    )
      continue;
    if (flowKnown && !row.appliesToFlows.includes(flow as ReviewFormFlowKind)) continue;
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    out.push({
      id: row.id,
      group: row.group,
      kind: row.kind,
      text: row.text,
      canBeNotApplicable: row.canBeNotApplicable,
      ...(row.subItems?.length
        ? { subItems: row.subItems.map((sub) => ({ ...sub })) }
        : {}),
      ...(row.signatureFields?.length
        ? { signatureFields: row.signatureFields.map((sig) => ({ ...sig })) }
        : {}),
    });
  }
  return out.length > 0 ? out : null;
}

/** 審核表矩陣篩選條件（v1.89.58 Q6 B：流程＋適用類別皆可多選；空陣列＝不過濾該維度）。 */
export interface ReviewFormMatrixFilter {
  flows: ReviewFormFlowKind[];
  categories: string[];
}

/**
 * 矩陣列是否符合篩選（Q6 B）：
 * - 流程維度：列的 appliesToFlows 含任一所選流程（多選為 OR）；
 * - 類別維度：列含任一所選類別（多選為 OR）；kind=common 的列自動適用
 *   全部類別，故任一類別篩選都命中；選「共通項目」時只命中 kind=common 的列；
 * - 兩維度之間為 AND（流程且類別皆符合才列出）。
 */
export function reviewFormMatrixRowMatchesFilter(
  row: ReviewFormMatrixItem,
  filter: ReviewFormMatrixFilter,
): boolean {
  if (
    filter.flows.length > 0 &&
    !filter.flows.some((flow) => row.appliesToFlows.includes(flow))
  ) {
    return false;
  }
  if (filter.categories.length > 0) {
    const matched = filter.categories.some((label) =>
      label === MATRIX_COMMON_CATEGORY_LABEL
        ? row.kind === "common"
        : row.kind === "common" || row.appliesToCategories.includes(label),
    );
    if (!matched) return false;
  }
  return true;
}

/** 篩選矩陣列（保留原順序）。 */
export function filterReviewFormMatrixRows(
  rows: ReviewFormMatrixItem[],
  filter: ReviewFormMatrixFilter,
): ReviewFormMatrixItem[] {
  return rows.filter((row) => reviewFormMatrixRowMatchesFilter(row, filter));
}

/**
 * 矩陣列上下移動（v1.89.58 Q3）：以整個項目（父項＋子項目一整塊）為單位，
 * 子項目嵌在列內故跟著一起移動；跨群組移動允許，群組順序跟著移動結果走。
 * fromIndex／toIndex 為完整陣列下標；呼叫端在篩選狀態下傳「相鄰可見列」
 * 的下標，未篩出的列相對順序不變。越界或原地回傳原陣列。
 */
export function moveReviewFormMatrixRow(
  rows: ReviewFormMatrixItem[],
  fromIndex: number,
  toIndex: number,
): ReviewFormMatrixItem[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= rows.length ||
    toIndex >= rows.length
  ) {
    return rows;
  }
  const out = [...rows];
  const [moved] = out.splice(fromIndex, 1);
  out.splice(toIndex, 0, moved);
  return out;
}

/**
 * 同一父項內的元素上下移動（v1.89.60，Q7 A）：
 * 子項目與簽名欄皆以「同一父項內的陣列」為單位移動，不可跨父項——
 * 呼叫端只傳該父項自己的陣列，跨父項交換在結構上不可能發生。
 * fromIndex／toIndex 為該陣列下標；越界或原地回傳原陣列。
 */
export function moveReviewFormListItem<T>(items: T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length
  ) {
    return items;
  }
  const out = [...items];
  const [moved] = out.splice(fromIndex, 1);
  out.splice(toIndex, 0, moved);
  return out;
}

/** 同一父項內子項目上下移動（v1.89.60，Q7 A）。 */
export function moveReviewFormSubItem(
  subItems: ReviewFormCheckSubItem[],
  fromIndex: number,
  toIndex: number,
): ReviewFormCheckSubItem[] {
  return moveReviewFormListItem(subItems, fromIndex, toIndex);
}

/**
 * 依文件種類取已存的確認項目設定（子類→類別→預設，缺值回 null，
 * 呼叫端改用 Word 預設清單；見 reviewFormWizard.resolveEffectiveReviewCheckItems）。
 * v1.89.57：此為舊版每類別設定（第 6 區寫入），保留作矩陣無命中時的
 * fallback（見 resolveReviewFormMatrixItems）；新設定一律寫矩陣
 * settings.reviewFormMatrix，不再寫入此欄。
 */
export function resolveReviewFormItems(
  settings: { reviewFormItems?: Record<string, ReviewCheckItemSetting[]> } | null | undefined,
  category: string,
  subCategory: string,
): ReviewCheckItemSetting[] | null {
  const stored = settings?.reviewFormItems ?? {};
  const key = templateKeyFor(category, subCategory);
  if (stored[key]?.length) return stored[key];
  if (subCategory.trim() && stored[category.trim()]?.length) return stored[category.trim()];
  if (stored["預設"]?.length) return stored["預設"];
  return null;
}

/**
 * 品管審核表欄位佔位（規劃書 §3.2）：
 * 編號／主題由系統自動抓取（表單帶入，不另填）；
 * 確認項目由送審者勾選；
 * 簽名欄先雙留——系統簽核與手機／平板簽名／輸入記名三種方式都留欄位，
 * 待 T1／T4-4 定案後再收斂為一種，現階段不寫死只能一種。
 */
export interface DocumentReviewForm {
  /** 確認項目勾選（項目 → 是否已確認）。 */
  confirmChecked: Record<string, boolean>;
  /** 簽名方式（未定案前三種並列，擇一填寫）。 */
  signatureMethod: "" | "系統簽核" | "手機／平板簽名" | "輸入記名";
  /** 簽名人姓名（輸入記名時填；系統簽核時為簽核者姓名快照）。 */
  signedName: string;
  /** 簽名時間（ISO 日期字串）。 */
  signedAt: string;
  /** 簽名備註（例如手機／平板簽名圖檔存放位置，待 T1 加註定案）。 */
  signatureNote: string;
}

export function emptyReviewForm(): DocumentReviewForm {
  return {
    confirmChecked: {},
    signatureMethod: "",
    signedName: "",
    signedAt: "",
    signatureNote: "",
  };
}

/* ------------------------------------------------------------------ */
/* 第 2 期：審核流程（T1 B 動態模板＋兩段審查）                        */
/* ------------------------------------------------------------------ */

/** 審查段：專業審查在前，行政審查在後；專業未全部完成不開放行政。 */
export type ApprovalPhase = "專業審查" | "行政審查";
export type ApprovalDecision = "待審核" | "核准" | "退回";

/**
 * 關卡工作（v1.89.70，使用者 2026-12-09 定案）：每關只能選一種——
 * 派工（負責人指派下一關審核人）、審核（負責人審核）、公告（最後一關，
 * 召集人按公告按鈕）。關卡組成＝關卡名稱＋負責人＋工作。
 */
export type StepWork = "派工" | "審核" | "公告";
export const STEP_WORKS: StepWork[] = ["派工", "審核", "公告"];

/** 關卡實際的工作：未填時舊資料以角色推導（公告角色＝公告，其餘＝審核）。 */
export function effectiveStepWork(
  step: Pick<DocumentApprovalTemplateStep, "role" | "work">,
): StepWork {
  return step.work ?? (step.role === "公告" ? "公告" : "審核");
}

/** 是否為派工關（工作＝派工）。 */
export function isDispatchStep(
  step: Pick<DocumentApprovalTemplateStep, "role" | "work">,
): boolean {
  return effectiveStepWork(step) === "派工";
}

/** 是否為公告關（工作＝公告；舊版公告角色亦算）。 */
export function isAnnounceStep(
  step: Pick<DocumentApprovalTemplateStep, "role" | "work">,
): boolean {
  return effectiveStepWork(step) === "公告";
}

/** 是否為組員審核關（新版角色「組員」與舊版「組員審核」皆算）。 */
export function isMemberStepRole(role: string): boolean {
  return role === "組員" || role === "組員審核";
}

/** 專家序號顯示名（專家1／專家2；未填序號時只顯示「專家」）。 */
export function expertDisplayRole(step: { role: string; expertSlot?: 1 | 2 }): string {
  return step.role === "專家" && step.expertSlot ? `專家${step.expertSlot}` : step.role;
}

/** 單一關卡（寫進文件主檔，隨文件走；退回後整鏈重置重跑，見 T2）。 */
export interface DocumentApprovalStep {
  phase: ApprovalPhase;
  /**
   * 流程名詞（v1.89.68）：該關在流程模板維護區選用的名詞（例「初審」）；
   * 未填＝段別名（專業審查／行政審查）。建案快照沿用此欄，只影響顯示，
   * 不影響段別判定（行政閘門、專業完成判定一律以 phase 為準）。
   */
  phaseName?: string;
  /**
   * 關卡負責人（v1.89.68 起由流程模板／各類流程維護區的名單選取，可自訂；
   * 舊版「只可用固定清單」已放寬，v4 只擋已取消的審查員關）。
   */
  role: string;
  /**
   * 關卡工作（v1.89.70）：派工／審核／公告，每關一種；未填＝舊資料，
   * 以 effectiveStepWork 推導（公告角色＝公告，其餘＝審核）。
   */
  work?: StepWork;
  /** 專家序號（v1.89.70）：專家1＝1、專家2＝2；非專家關不填。 */
  expertSlot?: 1 | 2;
  /** 具名指派（審查員須由組長指定；未指定時依角色／職稱判斷）。 */
  assigneeId?: string;
  assigneeName?: string;
  /**
   * 院外專家（v1.89.48）：無職編，手填姓名；assigneeId 留空（不編造職編），
   * 審查走簽名／代寫模式（reviewAuthMode 為 sign；幹事／管理員代寫）。
   * 資格／所屬單位為顯示用，不參與資格判定。
   */
  assigneeExternal?: boolean;
  /** 院外專家資格（例 主治醫師／教授／N4／其他）。 */
  assigneeQualification?: string;
  /** 院外專家所屬單位／機構。 */
  assigneeAffiliation?: string;
  decision: ApprovalDecision;
  note?: string;
  decidedBy?: string;
  decidedAt?: string;
}

/** 模板的一關：開關＋順序可調；段別（phase）仍是引擎判定依據，
 * 名詞（phaseName）與負責人（role）由流程模板維護區選取、可自訂
 * （v1.89.68：舊版「角色與段別固定、不可新增關卡名稱」已放寬）。
 * defaultAssigneeId／defaultAssigneeName（2026-12-06 審查表預設承接人，
 * D1–D12 預設值實作）：該關的預設承接辦理人（一位具名，D7 一人具名制為主）；
 * 建案時快照進 DocumentApprovalStep.assigneeId／assigneeName。
 * 審查員關不設模板預設承接人（維持組長指派，D6），buildApprovalSteps 會忽略
 * 審查員關的模板預設值。留空＝無模板預設，建案時改由組織即時推導補（P1＋P2）。 */
export interface DocumentApprovalTemplateStep {
  phase: ApprovalPhase;
  role: string;
  /** 關卡工作（v1.89.70）：派工／審核／公告，每關一種；未填＝審核（舊資料相容）。 */
  work?: StepWork;
  /** 專家序號（v1.89.70）：專家1＝1、專家2＝2；非專家關不填。 */
  expertSlot?: 1 | 2;
  enabled: boolean;
  defaultAssigneeId?: string;
  defaultAssigneeName?: string;
  /**
   * 流程名詞（v1.89.68）：該關選用的名詞，出自流程模板／各類流程維護區
   * （phaseNames）；未填＝段別名。段別（phase）仍是引擎判定依據，
   * 名詞只影響顯示；建案快照沿用此欄。
   */
  phaseName?: string;
  /**
   * 自訂關卡名稱（v1.89.63，審核流程設定可編）：未填時顯示
   * 「第 N 關 · 段別 · 角色」。建案快照沿用此欄，不影響角色解析。
   */
  name?: string;
  /**
   * 專家關的專家角色（v1.89.63，僅 role 為「專家」時有效）：
   * 醫療科主治醫師／教育部部定教職者／此領域照護護理師。
   */
  expertKind?: ExpertKind;
  /** 專家來源（v1.89.63，僅 role 為「專家」時有效）：系統內／系統外。 */
  expertScope?: ExpertScope;
}

/**
 * 專家關可選的專家角色（v1.89.63，使用者 2026-12-09 定案）：
 * 專家可以是系統內或是系統外的人，角色以下拉選取、不手填姓名。
 */
export const EXPERT_KINDS = ["醫療科主治醫師", "教育部部定教職者", "此領域照護護理師"] as const;
export type ExpertKind = (typeof EXPERT_KINDS)[number];
export const EXPERT_SCOPES = ["系統內", "系統外"] as const;
export type ExpertScope = (typeof EXPERT_SCOPES)[number];

/** 該關實際顯示的名詞：流程名詞（phaseName）優先，未填用段別名。 */
export function effectiveStepNoun(
  step: Pick<DocumentApprovalTemplateStep, "phase" | "phaseName">,
): string {
  const custom = (step.phaseName ?? "").trim();
  return custom || step.phase;
}

/** 關卡顯示名稱：有自訂名稱用自訂名稱，否則「第 N 關 · 名詞 · 負責人」
 * （v1.89.68：名詞為流程名詞，未填時為段別名）。 */
export function formatTemplateStepName(
  step: DocumentApprovalTemplateStep,
  index: number,
): string {
  const custom = (step.name ?? "").trim();
  if (custom) return custom;
  return `第 ${index + 1} 關 · ${effectiveStepNoun(step)} · ${expertDisplayRole(step)} · ${effectiveStepWork(step)}`;
}

/** 建案快照關卡顯示名稱（案件本身的關卡無自訂名稱欄，一律用名詞顯示）。 */
export function formatCaseStepName(
  step: Pick<DocumentApprovalStep, "phase" | "phaseName" | "role" | "work" | "expertSlot">,
  index: number,
): string {
  return `第 ${index + 1} 關 · ${effectiveStepNoun(step)} · ${expertDisplayRole(step)} · ${effectiveStepWork(step)}`;
}

/** 各關預設承接人（建案時快照進 DocumentApprovalStep）。院外專家無職編時
 * assigneeId 留空、assigneeName 填手填姓名、assigneeExternal 為 true
 *（v1.89.48；資格／所屬單位見 assigneeQualification／assigneeAffiliation）。 */
export interface StepAssigneeDefault {
  assigneeId: string;
  assigneeName: string;
  assigneeExternal?: boolean;
  assigneeQualification?: string;
  assigneeAffiliation?: string;
}

/**
 * 預設模板（v2，2026-12-06 審查流程改版；舊流程 v1 為六關，見 LEGACY_APPROVAL_TEMPLATE_STEPS）：
 * 五關＝組員審核（審查員）→督導（專業審查段）→執行幹事→召集人→副主任（行政審查段）。
 * 組長複審關已移除：組長不再是審查決定關，改為流程動作——提出人完成審查表內容後
 * 送組長，組長分派組員（見 reviewCases.ts submitCaseToLeader／assignCaseReviewer）。
 * 審查員須為第一關（專業段），否則行政閘門會擋下第一關、流程卡死。
 * 廢止案 v2 只有行政三關（見 reviewCases.ts buildReviewCase，建案時濾掉專業段）。
 */
export const DEFAULT_APPROVAL_TEMPLATE_STEPS: DocumentApprovalTemplateStep[] = [
  { phase: "專業審查", role: "審查員", enabled: true },
  { phase: "專業審查", role: "督導", enabled: true },
  { phase: "行政審查", role: "執行幹事", enabled: true },
  { phase: "行政審查", role: "品管組召集人", enabled: true },
  { phase: "行政審查", role: "副主任", enabled: true },
];

/**
 * 預設模板（v3，2026-12-07 審查流程改版；取代 v2，新案預設走 v3）：
 * 八關＝專家→專家→督導（專業審查段）→組員審核→組長→品管組召集人→
 * 副主任→公告（行政審查段）。九關流程的第 1 關「提出申請」與第 3 關
 * 「待派工」是流程動作、不是決定關：第 1 關為提出人填寫審查表內容
 * （狀態「待完成內容」）；第 3 關為組長派工給組員（見 reviewCases.ts
 * assignCaseReviewer，須等專業審查全過、目前待審為組員審核關時才可派）；
 * 第 9 關「舊版保留備查」是核准生效後的 effect（舊版快照留存），不是關卡。
 * 專家關有兩關（同角色名、不同序號與具名指派）：2 位專家＋督導都通過
 * 才進行政審查（Q10）；專家由送審人自選、系統依資格帶候選名單
 * （見 orgStructure.findExpertCandidates）。
 * 公告關為最後一關：副主任核准後，召集人手動按按鈕公告（Q5 A），
 * 核准此關才算全部核准、狀態改「核准生效」；實際公告寫入（KM＋站內公告、
 * 文件主檔 announceDate）由呼叫端依案內公告接縫欄位執行（見 reviewCases.ts）。
 * 廢止案 v3 只取行政段的組長→召集人→副主任→公告（跳過組員審核，
 * 見 reviewCases.ts buildReviewCase，建案時依角色過濾）。
 */
export const V3_APPROVAL_TEMPLATE_STEPS: DocumentApprovalTemplateStep[] = [
  { phase: "專業審查", role: "專家", enabled: true },
  { phase: "專業審查", role: "專家", enabled: true },
  { phase: "專業審查", role: "督導", enabled: true },
  { phase: "行政審查", role: "組員審核", enabled: true },
  { phase: "行政審查", role: "組長", enabled: true },
  { phase: "行政審查", role: "品管組召集人", enabled: true },
  { phase: "行政審查", role: "副主任", enabled: true },
  { phase: "行政審查", role: "公告", enabled: true },
];

/**
 * 公版（v4；v1.89.70 起制定／修訂 10 關、廢止／審閱 5 關，見下方常數。
 * 舊版 v4 為 8／4 關，舊流程直接更換為新流程（測試用，見
 * upgradeLegacyV4FlowSteps）；舊案 v1／v2／v3 以案內快照走完舊流程）。
 * 公版是各類別的起點：挑完公版後各類別還可再調整關卡（Q8 B）——類別
 * 自訂模板存於 settings.templates，解析時類別模板優先於公版
 * （見 resolveV4TemplateSteps）。
 */
/**
 * 公版（v1.89.70，使用者 2026-12-09 定案 Q2）：制定／修訂共用 10 關——
 * 專家1審核→專家2審核→督導審核→組長派工→組員審核→組長審核→
 * 執行幹事審核→品管組副召集人審核→品管組召集人審核→品管組召集人公告。
 * 派工關在組員審核關之前（組長先派工指定組員，下一關組員審核鎖定該人）。
 * 廢止／審閱另走 5 關短流程（同廢止：組長審核→執行幹事審核→
 * 品管組副召集人審核→品管組召集人審核→品管組召集人公告，不走專家、不派工）。
 */
export const V4_REVISION_TEMPLATE_STEPS: DocumentApprovalTemplateStep[] = [
  { phase: "專業審查", role: "專家", work: "審核", expertSlot: 1, enabled: true },
  { phase: "專業審查", role: "專家", work: "審核", expertSlot: 2, enabled: true },
  { phase: "專業審查", role: "督導", work: "審核", enabled: true },
  { phase: "行政審查", role: "組長", work: "派工", enabled: true },
  { phase: "行政審查", role: "組員", work: "審核", enabled: true },
  { phase: "行政審查", role: "組長", work: "審核", enabled: true },
  { phase: "行政審查", role: "執行幹事", work: "審核", enabled: true },
  { phase: "行政審查", role: "品管組副召集人", work: "審核", enabled: true },
  { phase: "行政審查", role: "品管組召集人", work: "審核", enabled: true },
  { phase: "行政審查", role: "品管組召集人", work: "公告", enabled: true },
];
export const V4_CREATE_TEMPLATE_STEPS: DocumentApprovalTemplateStep[] = [
  { phase: "專業審查", role: "專家", work: "審核", expertSlot: 1, enabled: true },
  { phase: "專業審查", role: "專家", work: "審核", expertSlot: 2, enabled: true },
  { phase: "專業審查", role: "督導", work: "審核", enabled: true },
  { phase: "行政審查", role: "組長", work: "派工", enabled: true },
  { phase: "行政審查", role: "組員", work: "審核", enabled: true },
  { phase: "行政審查", role: "組長", work: "審核", enabled: true },
  { phase: "行政審查", role: "執行幹事", work: "審核", enabled: true },
  { phase: "行政審查", role: "品管組副召集人", work: "審核", enabled: true },
  { phase: "行政審查", role: "品管組召集人", work: "審核", enabled: true },
  { phase: "行政審查", role: "品管組召集人", work: "公告", enabled: true },
];
export const V4_ABOLISH_TEMPLATE_STEPS: DocumentApprovalTemplateStep[] = [
  { phase: "行政審查", role: "組長", work: "審核", enabled: true },
  { phase: "行政審查", role: "執行幹事", work: "審核", enabled: true },
  { phase: "行政審查", role: "品管組副召集人", work: "審核", enabled: true },
  { phase: "行政審查", role: "品管組召集人", work: "審核", enabled: true },
  { phase: "行政審查", role: "品管組召集人", work: "公告", enabled: true },
];
/** 審閱短流程（v1.89.70，Q10 B／Q13：不走專家，關卡同廢止 5 關）。 */
export const V4_REVIEW_TEMPLATE_STEPS: DocumentApprovalTemplateStep[] = [
  { phase: "行政審查", role: "組長", work: "審核", enabled: true },
  { phase: "行政審查", role: "執行幹事", work: "審核", enabled: true },
  { phase: "行政審查", role: "品管組副召集人", work: "審核", enabled: true },
  { phase: "行政審查", role: "品管組召集人", work: "審核", enabled: true },
  { phase: "行政審查", role: "品管組召集人", work: "公告", enabled: true },
];
/** v4 公版預設（修訂鏈；制定／廢止見上方各別常數）。 */
export const V4_APPROVAL_TEMPLATE_STEPS: DocumentApprovalTemplateStep[] =
  V4_REVISION_TEMPLATE_STEPS;

/**
 * 審核流程公版（v1.89.56，Q1 A）：制定／修訂／廢止三種關鏈改為管理員可編的
 * 存檔資料（settings.publicTemplates），不再只是程式常數；未設定時沿用上方
 * V4_* 常數值（常數值本身不動）。已挑用但未自訂的類別跟著公版變，
 * 已自訂的類別不變，已送審案件不受影響（案內快照）。
 */
export interface PublicApprovalTemplates {
  /** 制定（新增）公版，預設 10 關（v1.89.70）。 */
  create: DocumentApprovalTemplateStep[];
  /** 修訂公版，預設 10 關（v1.89.70）。 */
  revise: DocumentApprovalTemplateStep[];
  /** 廢止公版，預設 5 關（行政鏈 only，v1.89.70）。 */
  abolish: DocumentApprovalTemplateStep[];
  /** 審閱公版，預設 5 關（同廢止，不走專家，v1.89.70 Q10 B／Q13）。 */
  review?: DocumentApprovalTemplateStep[];
}

export const DEFAULT_PUBLIC_APPROVAL_TEMPLATES: PublicApprovalTemplates = {
  create: [...V4_CREATE_TEMPLATE_STEPS],
  revise: [...V4_REVISION_TEMPLATE_STEPS],
  abolish: [...V4_ABOLISH_TEMPLATE_STEPS],
  review: [...V4_REVIEW_TEMPLATE_STEPS],
};

/**
 * 舊版 v4 流程直接更換為新版（v1.89.70，測試用，直接更換，不做舊流程遷移）：
 * 舊制定／修訂 8 關（專家→專家→督導→組員審核→組長→副召集人→召集人→公告）
 * 換成新 10 關；舊廢止 4 關（組長→副召集人→召集人→公告）換成新 5 關。
 * 只有「整份與舊預設完全相同」的流程才換；管理員自訂過的流程原樣保留。
 */
export function upgradeLegacyV4FlowSteps(
  steps: DocumentApprovalTemplateStep[],
): DocumentApprovalTemplateStep[] {
  const roles = steps.map((step) => step.role);
  const oldRevise = ["專家", "專家", "督導", "組員審核", "組長", "品管組副召集人", "品管組召集人", "公告"];
  // 更舊的 7 關制定公版（只有 1 位專家，v1.89.63 Q2 B 之前）亦直接升為新 10 關。
  const oldCreate7 = ["專家", "督導", "組員審核", "組長", "品管組副召集人", "品管組召集人", "公告"];
  const oldAbolish = ["組長", "品管組副召集人", "品管組召集人", "公告"];
  if (roles.length === oldRevise.length && roles.every((role, i) => role === oldRevise[i])) {
    return cloneTemplateSteps(V4_REVISION_TEMPLATE_STEPS);
  }
  if (roles.length === oldCreate7.length && roles.every((role, i) => role === oldCreate7[i])) {
    return cloneTemplateSteps(V4_REVISION_TEMPLATE_STEPS);
  }
  if (roles.length === oldAbolish.length && roles.every((role, i) => role === oldAbolish[i])) {
    return cloneTemplateSteps(V4_ABOLISH_TEMPLATE_STEPS);
  }
  return steps;
}

/** 正規化公版（三種缺一不可，缺值／空值沿用對應常數）。
 * v1.89.70：已存的舊版 v4 公版（制定 7 關／制定／修訂 8 關／廢止 4 關）
 * 讀取時直接更換為新 10／5 關（與新常數一致；管理員下次儲存即寫回新關數，
 * 舊案不受影響——已建案件以案內快照走完）。 */
export function normalizePublicApprovalTemplates(raw: unknown): PublicApprovalTemplates {
  const base: PublicApprovalTemplates = {
    create: cloneTemplateSteps(V4_CREATE_TEMPLATE_STEPS),
    revise: cloneTemplateSteps(V4_REVISION_TEMPLATE_STEPS),
    abolish: cloneTemplateSteps(V4_ABOLISH_TEMPLATE_STEPS),
    review: cloneTemplateSteps(V4_REVIEW_TEMPLATE_STEPS),
  };
  if (!raw || typeof raw !== "object") return base;
  const data = raw as Record<string, unknown>;
  for (const kind of ["create", "revise", "abolish"] as const) {
    const steps = normalizeTemplateSteps(data[kind]);
    // v1.89.70：舊版 v4 8／4 關公版直接更換為新 10／5 關。
    if (steps) base[kind] = upgradeLegacyV4FlowSteps(steps);
  }
  const reviewSteps = normalizeTemplateSteps(data.review);
  base.review = reviewSteps
    ? upgradeLegacyV4FlowSteps(reviewSteps)
    : cloneTemplateSteps(V4_REVIEW_TEMPLATE_STEPS);
  return base;
}

/** 依案由取公版關鏈（未設定沿用常數；回傳複本，呼叫端可再調整）。 */
export function resolvePublicTemplateSteps(
  publicTemplates: PublicApprovalTemplates | null | undefined,
  kind: "審閱" | "修訂" | "廢止" | "制定" = "修訂",
): DocumentApprovalTemplateStep[] {
  const normalized = normalizePublicApprovalTemplates(publicTemplates ?? undefined);
  if (kind === "制定") return cloneTemplateSteps(normalized.create);
  if (kind === "廢止") return cloneTemplateSteps(normalized.abolish);
  if (kind === "審閱") return cloneTemplateSteps(normalized.review ?? V4_REVIEW_TEMPLATE_STEPS);
  return cloneTemplateSteps(normalized.revise);
}

/**
 * 舊流程 v1 預設六關（審查員→督導→組長→執行幹事→召集人→副主任）：
 * 只供已建舊案的相容路徑與測試建 v1 案件使用；新案一律走 v3，
 * normalizeTemplateSteps／resolveApprovalTemplateSteps（預設 v3）會把組長關濾掉，
 * 新案不再建出。
 */
export const LEGACY_APPROVAL_TEMPLATE_STEPS: DocumentApprovalTemplateStep[] = [
  { phase: "專業審查", role: "審查員", enabled: true },
  { phase: "專業審查", role: "督導", enabled: true },
  { phase: "行政審查", role: "組長", enabled: true },
  { phase: "行政審查", role: "執行幹事", enabled: true },
  { phase: "行政審查", role: "品管組召集人", enabled: true },
  { phase: "行政審查", role: "副主任", enabled: true },
];

/** 模板允許的（段別，角色）組合——設定頁只開關／排序這些，不新增。
 * v2 白名單（審查員／督導／執行幹事／召集人／副主任）：只供 v2 相容路徑使用。 */
export const APPROVAL_TEMPLATE_STEP_KEYS = DEFAULT_APPROVAL_TEMPLATE_STEPS.map(
  (step) => `${step.phase}／${step.role}`,
);

/** v3 白名單（專家×2／督導／組員審核／組長／召集人／副主任／公告）：新案預設。 */
export const V3_APPROVAL_TEMPLATE_STEP_KEYS = V3_APPROVAL_TEMPLATE_STEPS.map(
  (step) => `${step.phase}／${step.role}`,
);

/**
 * v4 白名單（Q10）：v3 角色＋品管組副召集人；副主任仍可選（不在預設鏈，
 * 但範本裡可選）。專家最多 2 關（見 ApprovalStepsEditor），其餘最多 1 關。
 * v1.89.68：v4 新案不再以此白名單過濾（名詞與負責人改由維護區管，
 * 見 validateTemplateSteps／buildApprovalSteps）；此常數僅供 v1／v2／v3
 * 相容路徑與舊測試使用。
 */
export const V4_APPROVAL_TEMPLATE_STEP_KEYS: string[] = [
  ...new Set([
    ...V3_APPROVAL_TEMPLATE_STEP_KEYS,
    "行政審查／品管組副召集人",
  ]),
];

/** 依流程版本取白名單（v1 舊六關／v2 五關／v3 八關）。 */
export function approvalTemplateStepKeysFor(
  flowVersion: "v1" | "v2" | "v3" | "v4",
): string[] {
  if (flowVersion === "v1") return LEGACY_APPROVAL_TEMPLATE_STEP_KEYS;
  if (flowVersion === "v2") return APPROVAL_TEMPLATE_STEP_KEYS;
  if (flowVersion === "v4") return V4_APPROVAL_TEMPLATE_STEP_KEYS;
  return V3_APPROVAL_TEMPLATE_STEP_KEYS;
}

/** 舊流程 v1 允許的組合（含組長複審關；只供 v1 相容路徑使用）。 */
export const LEGACY_APPROVAL_TEMPLATE_STEP_KEYS = LEGACY_APPROVAL_TEMPLATE_STEPS.map(
  (step) => `${step.phase}／${step.role}`,
);

export function cloneTemplateSteps(
  steps: DocumentApprovalTemplateStep[] = DEFAULT_APPROVAL_TEMPLATE_STEPS,
): DocumentApprovalTemplateStep[] {
  return steps.map((step) => ({ ...step }));
}

/** 模板 key：子類優先（例如「衛教教材／影音」），無子類用類別；皆無用預設。 */
export function templateKeyFor(category: string, subCategory: string): string {
  if (subCategory.trim()) return `${category}／${subCategory.trim()}`;
  if (category.trim()) return category.trim();
  return "預設";
}

/** 依文件種類取模板（子類→類別→預設，缺值一律退回預設關卡）。
 * 舊設定檔若含已取消的關卡（例 v2 模板內的審查員／執行幹事、v1 的組長複審關）
 * 一律濾掉，避免舊模板把已取消的關卡帶進新案。
 * flowVersion "v1" 時改用舊版六關白名單（含組長關），"v2" 時用五關白名單，
 * 只供舊案相容路徑使用；新案一律 "v3"（預設）。未傳 flowVersion 時的
 * fallback 亦依版本取預設模板（v3 八關／v2 五關／v1 六關）。 */
export function resolveApprovalTemplateSteps(
  templates: Record<string, DocumentApprovalTemplateStep[]>,
  category: string,
  subCategory: string,
  flowVersion: "v1" | "v2" | "v3" | "v4" = "v3",
): DocumentApprovalTemplateStep[] {
  const allowed = new Set(approvalTemplateStepKeysFor(flowVersion));
  const pick = (steps: DocumentApprovalTemplateStep[] | undefined): DocumentApprovalTemplateStep[] | null => {
    if (!Array.isArray(steps) || steps.length === 0) return null;
    // v1.89.68：v4 不再以寫死白名單過濾（名詞與負責人改由維護區管，
    // 儲存時檢核）；只擋已取消的審查員關（v1／v2 審查員關已被組員審核取代）。
    // v1／v2／v3 相容路徑維持白名單過濾。
    const kept = cloneTemplateSteps(steps).filter((step) =>
      flowVersion === "v4"
        ? step.role !== "審查員"
        : allowed.has(`${step.phase}／${step.role}`),
    );
    if (kept.length === 0) return null;
    // 跨版本過濾（例 v2 模板在 v3 解析下被濾掉審查員／執行幹事）後，
    // 若殘留關卡缺該版本核心關，整份模板視為不相容、退回下一層解析
    // （不可把殘缺鏈〔督導、召集人、副主任〕帶進新案）：
    // v3／v4 核心＝專家＋組員審核；v2／v1 核心＝審查員。
    // 同版本自訂模板（無任何關卡被濾掉）不受此限——關卡開關由
    // validateSubCategoryFlowSteps 在儲存時把關，解析不擅自替換。
    if (kept.length < steps.length) {
      const core = flowVersion === "v3" || flowVersion === "v4" ? ["專家", "組員審核"] : ["審查員"];
      if (!core.every((role) => kept.some((step) => step.role === role))) return null;
    }
    return kept;
  };
  const key = templateKeyFor(category, subCategory);
  const exact = pick(templates[key]);
  if (exact) return exact;
  if (subCategory.trim()) {
    const byCategory = pick(templates[category.trim()]);
    if (byCategory) return byCategory;
  }
  const fallback = pick(templates["預設"]);
  if (fallback) return fallback;
  return flowVersion === "v1"
    ? cloneTemplateSteps(LEGACY_APPROVAL_TEMPLATE_STEPS)
    : flowVersion === "v2"
      ? cloneTemplateSteps(DEFAULT_APPROVAL_TEMPLATE_STEPS)
      : flowVersion === "v4"
        ? cloneTemplateSteps(V4_APPROVAL_TEMPLATE_STEPS)
        : cloneTemplateSteps(V3_APPROVAL_TEMPLATE_STEPS);
}

/**
 * v4 公版解析（Q8 B：公版挑完後，各類別還可以再調整關卡）：
 * 類別自訂模板（settings.templates，子類→類別→預設）優先於公版；
 * 未自訂時依案由取公版（修訂／審閱→修訂鏈 8 關；制定→8 關；廢止→4 關），
 * 公版取自 settings.publicTemplates（v1.89.56 可編存檔資料，未設定沿用常數）。
 * 自訂模板以 v4 白名單過濾（副召集人可留、副主任可留）；只有過濾／裁切後
 * 為空時才退回公版。核心關（專家 2 位／組員審核／副召集人）由編輯器儲存時
 * 檢核（validateSubCategoryFlowSteps），解析時不以缺核心關為由丟棄已存設定——
 * 否則 v3 時代已存的自訂模板（無副召集人、或不走專家審查）會在升級後無聲失效。
 */
export function resolveV4TemplateSteps(
  templates: Record<string, DocumentApprovalTemplateStep[]>,
  category: string,
  subCategory: string,
  kind: "審閱" | "修訂" | "廢止" | "制定" = "修訂",
  publicTemplates?: PublicApprovalTemplates | null,
): DocumentApprovalTemplateStep[] {
  // v1.89.70：審閱不走制定／修訂鏈，另走 5 關短流程（同廢止，不走專家）。
  if (kind === "審閱") return resolvePublicTemplateSteps(publicTemplates, "審閱");
  const custom = resolveApprovalTemplateSteps(templates, category, subCategory, "v4");
  const isDefault = (steps: DocumentApprovalTemplateStep[]): boolean =>
    JSON.stringify(steps) === JSON.stringify(V4_APPROVAL_TEMPLATE_STEPS);
  if (!isDefault(custom)) {
    // 類別自訂模板：再依案由裁切（廢止只留行政鏈；v1.89.63 Q2 B 起制定
    // 不再裁切為 1 位專家，維持 2 位）。
    // 只有裁切後為空才退回公版（見上方說明）；缺核心關不丟棄已存設定。
    const cut = v4TemplateStepsForKind(custom, kind);
    if (cut.length > 0) return cut;
  }
  return resolvePublicTemplateSteps(publicTemplates, kind);
}

/** 依案由裁切 v4 關卡：廢止只留行政段（v1.89.68 起以段別判定，
 * 自訂行政負責人亦保留，不再用寫死角色清單）；其餘全留（v1.89.63，Q2 B：
 * 制定不再只留第 1 位專家，維持 2 位專家，與修訂鏈相同）。 */
export function v4TemplateStepsForKind(
  steps: DocumentApprovalTemplateStep[],
  kind: "審閱" | "修訂" | "廢止" | "制定",
): DocumentApprovalTemplateStep[] {
  if (kind === "廢止" || kind === "審閱") {
    // v1.89.70：廢止／審閱只留行政審查關，且不含派工關與組員關
    // （廢止／審閱 5 關：組長審核→執行幹事→副召集人→召集人→公告）。
    return steps.filter(
      (step) =>
        step.phase === "行政審查" &&
        effectiveStepWork(step) !== "派工" &&
        !isMemberStepRole(step.role),
    );
  }
  return [...steps];
}

/** 自訂類別模板的起點：複製一份公版再調整（Q8 B，設定頁「套用公版」用）。 */
export function deriveCategoryTemplateFromPublic(
  kind: "審閱" | "修訂" | "廢止" | "制定" = "修訂",
  publicTemplates?: PublicApprovalTemplates | null,
): DocumentApprovalTemplateStep[] {
  return resolvePublicTemplateSteps(publicTemplates, kind);
}

/**
 * 流程模板維護區（v1.89.68，使用者 2026-12-09 回報：新增關卡只能加
 * 行政審查－副主任、8／4 關看起來像寫死）：
 * - 流程名詞（phaseNames）：流程中的名詞，每個名詞屬於一個段別
 *   （專業審查／行政審查；段別仍是引擎判定依據，名詞只影響顯示）。
 *   預設各一段一名詞（專業審查／行政審查），管理員可自訂增減。
 * - 負責人（assignees）：流程中的負責人名單；預設「專家」＋系統內的
 *   角色／職稱（編輯頁從組織與人員管理的角色／職稱讀入建議，不在 lib
 *   手寫死清單），管理員可自訂增減。關卡的負責人員一律由此名單選取。
 * 存檔位置：每份流程模板自帶一份（ReviewFlowTemplate.vocabulary），
 * 各類帶入的流程也自帶一份（CategoryFlowSetting.vocabulary）；帶入時
 * 深拷貝（複製語義，模板改了不影響已帶入的；帶入時兩份維護區聯集）。
 * 舊模板／舊各類流程無此欄時，正規化自動補預設值（名詞補兩段預設、
 * 負責人補「專家」＋關卡已用到的負責人），不壞掉舊資料。
 */
export interface FlowPhaseNoun {
  name: string;
  segment: ApprovalPhase;
}

export interface FlowTemplateVocabulary {
  phaseNames: FlowPhaseNoun[];
  assignees: string[];
}

/** 流程名詞預設值（各一段一名詞）。 */
export const DEFAULT_FLOW_PHASE_NAMES: FlowPhaseNoun[] = [
  { name: "專業審查", segment: "專業審查" },
  { name: "行政審查", segment: "行政審查" },
];

/** 流程名詞預設值（深拷貝，呼叫端可再調整）。 */
export function defaultFlowPhaseNames(): FlowPhaseNoun[] {
  return DEFAULT_FLOW_PHASE_NAMES.map((item) => ({ ...item }));
}

/** 負責人預設值：專家＋該模板／流程已用到的負責人（去重保序）。 */
export function defaultFlowAssignees(steps: DocumentApprovalTemplateStep[] = []): string[] {
  const out: string[] = ["專家"];
  for (const step of steps) {
    const role = (step.role ?? "").trim();
    if (role && !out.includes(role)) out.push(role);
  }
  return out;
}

/** 維護區預設值（名詞兩段預設、負責人專家＋關卡已用負責人）。 */
export function defaultFlowVocabulary(
  steps: DocumentApprovalTemplateStep[] = [],
): FlowTemplateVocabulary {
  return { phaseNames: defaultFlowPhaseNames(), assignees: defaultFlowAssignees(steps) };
}

/** 深拷貝維護區（帶入各類時用：複製一份，模板改了不影響已帶入的）。 */
export function cloneFlowVocabulary(
  vocabulary: FlowTemplateVocabulary,
): FlowTemplateVocabulary {
  return {
    phaseNames: vocabulary.phaseNames.map((item) => ({ ...item })),
    assignees: [...vocabulary.assignees],
  };
}

/** 合併兩份維護區（帶入時用：聯集，保留先後順序；同名名詞以第一份為準）。 */
export function mergeFlowVocabularies(
  a: FlowTemplateVocabulary,
  b: FlowTemplateVocabulary,
): FlowTemplateVocabulary {
  const phaseNames = a.phaseNames.map((item) => ({ ...item }));
  for (const noun of b.phaseNames) {
    if (!phaseNames.some((item) => item.name === noun.name)) {
      phaseNames.push({ ...noun });
    }
  }
  const assignees = [...a.assignees];
  for (const role of b.assignees) {
    if (!assignees.includes(role)) assignees.push(role);
  }
  return { phaseNames, assignees };
}

/**
 * 正規化維護區：只認合法值、去重；關卡實際用到的名詞／負責人一律補進
 * （舊資料／異常存值不丟失）；每一段至少一名詞（缺段時補段別名）。
 * 名詞的段別非法時，若名稱本身就是段別名則以名稱為段別，否則歸專業審查。
 */
export function normalizeFlowVocabulary(
  raw: unknown,
  steps: DocumentApprovalTemplateStep[] = [],
): FlowTemplateVocabulary {
  const phaseNames: FlowPhaseNoun[] = [];
  if (raw && typeof raw === "object") {
    const data = raw as Record<string, unknown>;
    if (Array.isArray(data.phaseNames)) {
      for (const item of data.phaseNames) {
        if (!item || typeof item !== "object") continue;
        const row = item as Record<string, unknown>;
        const name = typeof row.name === "string" ? row.name.trim() : "";
        if (!name || phaseNames.some((noun) => noun.name === name)) continue;
        const segment: ApprovalPhase =
          row.segment === "行政審查" || row.segment === "專業審查"
            ? row.segment
            : name === "行政審查"
              ? "行政審查"
              : "專業審查";
        phaseNames.push({ name, segment });
      }
    }
  }
  for (const step of steps) {
    const noun = effectiveStepNoun(step);
    if (!phaseNames.some((item) => item.name === noun)) {
      phaseNames.push({ name: noun, segment: step.phase });
    }
  }
  for (const segment of ["專業審查", "行政審查"] as const) {
    if (!phaseNames.some((item) => item.segment === segment)) {
      phaseNames.push({ name: segment, segment });
    }
  }
  const assignees: string[] = [];
  if (raw && typeof raw === "object") {
    const data = raw as Record<string, unknown>;
    if (Array.isArray(data.assignees)) {
      for (const item of data.assignees) {
        const role = typeof item === "string" ? item.trim() : "";
        if (role && !assignees.includes(role)) assignees.push(role);
      }
    }
  }
  for (const role of defaultFlowAssignees(steps)) {
    if (!assignees.includes(role)) assignees.push(role);
  }
  return { phaseNames, assignees };
}

/** 該名詞是否正被關卡使用（phaseName 未填時以段別名計）。 */
export function isFlowNounInUse(
  steps: DocumentApprovalTemplateStep[],
  name: string,
): boolean {
  return steps.some((step) => effectiveStepNoun(step) === name);
}

/** 該負責人是否正被關卡使用。 */
export function isFlowAssigneeInUse(
  steps: DocumentApprovalTemplateStep[],
  role: string,
): boolean {
  return steps.some((step) => step.role === role);
}

/**
 * 獨立審核流程設定（v1.89.63，使用者 2026-12-09 重新整理流程定案）：
 * 審核流程先有一個共通的流程模板，再由各類帶入後個別設定。
 * - 流程模板：管理員在獨立「審核流程設定」頁新增／編輯／刪除，每個模板
 *   可設定關卡順序、關卡名稱、負責人員（品管組內的角色，下拉選取）。
 * - 各類流程：各類在「設定負責小組」內點「審核流程設定」，從模板複製
 *   一份到該類自己改（深拷貝，Q6 A：模板改了不影響已帶入的；管理者
 *   手動同步各類，不做自動連動）。
 * - Q7 B：舊的每類別流程設定（settings.templates）不遷移，管理者要在
 *   新設定裡重新帶入模板再個別設定；進行中的案件照建案時快照走完。
 * 存檔位置：settings.reviewFlowTemplates（模板清單）＋
 * settings.categoryFlows[模板 key]（各類帶入後的流程；v1.89.66 起每類
 * 兩個獨立流程 { createReviseSteps, abolishSteps }）。
 */
export type ReviewFlowKind = "制定" | "修訂" | "廢止";

export interface ReviewFlowTemplate {
  id: string;
  name: string;
  /** 流程類別（只影響儲存檢核：制定至少 2 位專家、修訂至少 2 位專家、廢止走行政鏈）。 */
  kind: ReviewFlowKind;
  steps: DocumentApprovalTemplateStep[];
  /**
   * 流程模板維護區（v1.89.68）：流程名詞＋負責人名單（見 FlowTemplateVocabulary）。
   * 舊模板無此欄時正規化自動補預設值。
   */
  vocabulary: FlowTemplateVocabulary;
}

/** 流程模板預設三個（v1.89.63）：現有的三個公版原樣保留為模板選項
 * （制定／修訂皆 8 關、廢止 4 關；制定自 Q2 B 起為 2 位專家，與修訂鏈相同）。
 * v1.89.68：各附一份預設維護區（名詞兩段預設、負責人專家＋關卡已用負責人）。 */
export const DEFAULT_REVIEW_FLOW_TEMPLATES: ReviewFlowTemplate[] = [
  { id: "create", name: "制定流程", kind: "制定", steps: cloneTemplateSteps(V4_CREATE_TEMPLATE_STEPS), vocabulary: defaultFlowVocabulary(V4_CREATE_TEMPLATE_STEPS) },
  { id: "revise", name: "修訂流程", kind: "修訂", steps: cloneTemplateSteps(V4_REVISION_TEMPLATE_STEPS), vocabulary: defaultFlowVocabulary(V4_REVISION_TEMPLATE_STEPS) },
  { id: "abolish", name: "廢止流程", kind: "廢止", steps: cloneTemplateSteps(V4_ABOLISH_TEMPLATE_STEPS), vocabulary: defaultFlowVocabulary(V4_ABOLISH_TEMPLATE_STEPS) },
];

/** 深拷貝流程模板清單（帶入各類時用：複製一份，模板改了不影響已帶入的）。 */
export function cloneReviewFlowTemplates(
  templates: ReviewFlowTemplate[],
): ReviewFlowTemplate[] {
  return templates.map((template) => ({
    id: template.id,
    name: template.name,
    kind: template.kind,
    steps: cloneTemplateSteps(template.steps),
    vocabulary: template.vocabulary
      ? cloneFlowVocabulary(template.vocabulary)
      : defaultFlowVocabulary(template.steps),
  }));
}

/** 依流程類別取預設模板 id（制定→create、修訂／審閱→revise、廢止→abolish）。 */
export function reviewFlowTemplateIdForKind(
  kind: "審閱" | "修訂" | "廢止" | "制定",
): string {
  if (kind === "制定") return "create";
  if (kind === "廢止") return "abolish";
  return "revise";
}

/**
 * 制定／修訂共用流程（v1.89.67，示意圖 3：兩卡之一「制定／修訂共用流程」）。
 * 制定與修訂公版關卡相同（皆 8 關，專家 2 位＋督導＋行政鏈），共用同一份
 * 關卡設定：取代表步驟（修訂模板優先，缺失時取制定模板，再缺取預設修訂鏈）。
 */
export function resolveSharedFlowSteps(
  templates: ReviewFlowTemplate[],
): DocumentApprovalTemplateStep[] {
  const revise = templates.find((template) => template.id === "revise");
  if (revise) return cloneTemplateSteps(revise.steps);
  const create = templates.find((template) => template.id === "create");
  if (create) return cloneTemplateSteps(create.steps);
  return cloneTemplateSteps(V4_REVISION_TEMPLATE_STEPS);
}

/**
 * 共用流程儲存（v1.89.67）：把同一份關卡寫回制定與修訂兩個模板（步驟同步、
 * 名稱各自保留；缺失的模板以預設名稱補建）。廢止模板與其他自訂模板不受影響；
 * 已帶入各類的流程仍是複製語義，不受影響。
 * v1.89.68：傳入維護區時一併同步寫回兩模板（共用流程的維護區亦共用）。
 */
export function applySharedFlowSteps(
  templates: ReviewFlowTemplate[],
  steps: DocumentApprovalTemplateStep[],
  vocabulary?: FlowTemplateVocabulary | null,
): ReviewFlowTemplate[] {
  const next = cloneReviewFlowTemplates(templates);
  const synced = cloneTemplateSteps(steps);
  for (const [id, name] of [
    ["create", "制定流程"],
    ["revise", "修訂流程"],
  ] as const) {
    const found = next.find((template) => template.id === id);
    if (found) {
      found.steps = cloneTemplateSteps(synced);
      if (vocabulary) found.vocabulary = cloneFlowVocabulary(vocabulary);
    } else {
      next.push({
        id,
        name,
        kind: id === "create" ? "制定" : "修訂",
        steps: cloneTemplateSteps(synced),
        vocabulary: vocabulary
          ? cloneFlowVocabulary(vocabulary)
          : defaultFlowVocabulary(synced),
      });
    }
  }
  return next;
}

/**
 * 正規化流程模板清單：欄位未存過（undefined／非陣列）時補三個預設模板；
 * 已存為空陣列時保持空陣列（管理員已刪光，不默默還原）。
 * 每筆只認 id／name／kind／steps，非法值捨棄（無 id 或無名稱者整筆捨棄）。
 */
export function normalizeReviewFlowTemplates(raw: unknown): ReviewFlowTemplate[] {
  if (raw === undefined || !Array.isArray(raw)) {
    return cloneReviewFlowTemplates(DEFAULT_REVIEW_FLOW_TEMPLATES);
  }
  const out: ReviewFlowTemplate[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const id = typeof row.id === "string" ? row.id.trim() : "";
    const name = typeof row.name === "string" ? row.name.trim() : "";
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    const kind: ReviewFlowKind =
      row.kind === "制定" || row.kind === "廢止" ? row.kind : "修訂";
    const rawSteps = normalizeTemplateSteps(row.steps);
    // v1.89.71：舊版 v4 8／4 關模板載入時直接升為新 10／5 關（與公版／
    // 生效流程同一做法），編輯器打開即是新關卡，修完一次儲存，不再因
    // 缺派工關被儲存檢核擋下。
    const steps = rawSteps ? upgradeLegacyV4FlowSteps(rawSteps) : null;
    out.push({
      id,
      name,
      kind,
      steps: steps ?? [],
      vocabulary: normalizeFlowVocabulary(row.vocabulary, steps ?? []),
    });
  }
  return out;
}

/**
 * 各類帶入的審核流程（v1.89.66）：每類各自設定兩個獨立流程——
 * 制定／修訂流程（制定與修訂共用同一流程，預設 8 關、2 位專家）與
 * 廢止流程（預設 4 關、行政鏈 only、無專家）。改 A 類的制定流程不影響
 * A 類的廢止流程，也不影響 B 類；帶入時仍是複製語義（Q6 A）。
 * 舊單一流程陣列（v1.89.63／64 存值）正規化時拆開：全為行政審查關者
 * 視為廢止流程，其餘視為制定／修訂流程（標準 8 關流程含專業審查關，
 * 廢止裁切後亦等於廢止模板，故預設行為不變；僅自訂的純行政鏈舊流程
 * 會被歸到廢止流程，符合其關卡組成）。
 */
export interface CategoryFlowSetting {
  /** 制定／修訂流程（制定與修訂共用，預設 10 關、2 位專家，v1.89.70）。 */
  createReviseSteps: DocumentApprovalTemplateStep[];
  /** 廢止流程（預設 5 關、行政鏈 only、無專家，v1.89.70）。 */
  abolishSteps: DocumentApprovalTemplateStep[];
  /**
   * 審閱流程（v1.89.70，Q10 B／Q13：另走短流程，不走專家，關卡同廢止 5 關）。
   * 未設定（空陣列）時沿用廢止流程／審閱公版，不另存。
   */
  reviewSteps?: DocumentApprovalTemplateStep[];
  /**
   * 該類流程維護區（v1.89.68）：流程名詞＋負責人名單，兩流程共用同一套；
   * 帶入模板時把模板的維護區聯集複製進來（複製語義）。舊各類流程無此欄時
   * 正規化自動補預設值。
   */
  vocabulary: FlowTemplateVocabulary;
}

function normalizeCategoryFlowSetting(raw: unknown): CategoryFlowSetting | null {
  if (Array.isArray(raw)) {
    const rawSteps = normalizeTemplateSteps(raw);
    if (!rawSteps) return null;
    // v1.89.71：舊 8／4 關流程載入時直接升為新 10／5 關（同 normalizeReviewFlowTemplates）。
    const steps = upgradeLegacyV4FlowSteps(rawSteps);
    const abolishOnly = steps.length > 0 && steps.every((step) => step.phase === "行政審查");
    const setting = abolishOnly
      ? { createReviseSteps: [], abolishSteps: steps, reviewSteps: [] }
      : { createReviseSteps: steps, abolishSteps: [], reviewSteps: [] };
    return { ...setting, vocabulary: normalizeFlowVocabulary(undefined, steps) };
  }
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Record<string, unknown>;
  // v1.89.71：各類舊 8／4 關流程載入時直接升為新 10／5 關。
  const createReviseSteps = upgradeLegacyV4FlowSteps(
    normalizeTemplateSteps(data.createReviseSteps) ?? [],
  );
  const abolishSteps = upgradeLegacyV4FlowSteps(
    normalizeTemplateSteps(data.abolishSteps) ?? [],
  );
  const reviewSteps = upgradeLegacyV4FlowSteps(
    normalizeTemplateSteps(data.reviewSteps) ?? [],
  );
  return {
    createReviseSteps,
    abolishSteps,
    reviewSteps,
    vocabulary: normalizeFlowVocabulary(data.vocabulary, [
      ...createReviseSteps,
      ...abolishSteps,
      ...reviewSteps,
    ]),
  };
}

/**
 * 正規化各類帶入的流程（Q7 B：舊 settings.templates 不遷移進來，
 * 只認 categoryFlows 欄位本身；未存過時為空物件，各類皆未設定）。
 * v1.89.66：每類改為 { createReviseSteps, abolishSteps } 兩個獨立流程。
 */
export function normalizeCategoryFlows(
  raw: unknown,
): Record<string, CategoryFlowSetting> {
  const out: Record<string, CategoryFlowSetting> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!key.trim()) continue;
    const setting = normalizeCategoryFlowSetting(value);
    if (setting) out[key] = setting;
  }
  return out;
}

/**
 * 各類生效的審核流程（v1.89.63，供建案端接線用；v1.89.66 改為雙流程）：
 * 1. 該類有帶入對應流程（categoryFlows[模板 key].createReviseSteps／
 *    abolishSteps，依案由取其一）→ 直接回傳，不再裁切（兩流程已各自
 *    按案由存好）；制定／修訂／審閱走制定／修訂流程，廢止走廢止流程；
 * 2. 未帶入 → 依案由取對應的流程模板（制定→制定流程、修訂／審閱→修訂流程、
 *    廢止→廢止流程），模板被刪光時退回 V4 常數／公版；
 * 3. 進行中的案件一律照建案時快照走完，不讀此函式。
 * 舊 settings.templates 在此不讀取（Q7 B 不遷移）。
 */
export function resolveCategoryFlowSteps(
  settings: Pick<DocumentApprovalSettings, "categoryFlows" | "reviewFlowTemplates" | "publicTemplates"> | null | undefined,
  category: string,
  subCategory: string,
  kind: "審閱" | "修訂" | "廢止" | "制定" = "修訂",
): DocumentApprovalTemplateStep[] {
  const key = templateKeyFor(category, subCategory);
  const pickStored = (lookupKey: string): DocumentApprovalTemplateStep[] | null => {
    const stored = settings?.categoryFlows?.[lookupKey];
    if (!stored) return null;
    // v1.89.70：審閱走短流程——該類有設定審閱流程用它，否則沿用該類廢止流程
    // （同 5 關）；都沒有才退回審閱公版。
    if (kind === "審閱") {
      if (stored.reviewSteps && stored.reviewSteps.length > 0) {
        return cloneTemplateSteps(upgradeLegacyV4FlowSteps(stored.reviewSteps));
      }
      if (stored.abolishSteps && stored.abolishSteps.length > 0) {
        return cloneTemplateSteps(upgradeLegacyV4FlowSteps(stored.abolishSteps));
      }
      return null;
    }
    const steps = kind === "廢止" ? stored.abolishSteps : stored.createReviseSteps;
    // v1.89.70：舊版 v4 8／4 關流程直接更換為新 10／5 關（測試用）。
    return steps && steps.length > 0 ? cloneTemplateSteps(upgradeLegacyV4FlowSteps(steps)) : null;
  };
  const exact = pickStored(key);
  if (exact) return exact;
  // v1.89.63：六類卡片以類別 key 存流程（指標＝「護理指標」，不帶子類）；
  // 指標子類（結構／過程／結果類）帶入時先找「類別／子類」，找不到再找類別 key。
  if (key !== category.trim()) {
    const byCategory = pickStored(category.trim());
    if (byCategory) return byCategory;
  }
  const templates = normalizeReviewFlowTemplates(settings?.reviewFlowTemplates);
  const fallback = templates.find(
    (template) => template.id === reviewFlowTemplateIdForKind(kind),
  );
  if (fallback && fallback.steps.length > 0) {
    const cut = v4TemplateStepsForKind(cloneTemplateSteps(fallback.steps), kind);
    if (cut.length > 0) return cut;
  }
  return resolvePublicTemplateSteps(settings?.publicTemplates, kind);
}

/** 流程模板儲存檢核：依模板流程類別走對應路徑（制定 2 位專家、修訂 2 位專家、廢止行政鏈）。
 * v1.89.68：檢核時一併核對關卡名詞與負責人是否在該模板維護區內。 */
export function validateReviewFlowTemplateSteps(
  template: Pick<ReviewFlowTemplate, "kind" | "steps"> & {
    vocabulary?: FlowTemplateVocabulary | null;
  },
): { ok: boolean; reason: string } {
  return validateSubCategoryFlowSteps(template.steps, {
    flowVersion: "v4",
    kind: template.kind,
    abolishPath: template.kind === "廢止",
    vocabulary: template.vocabulary ?? null,
  });
}

/** 模板檢核：關卡須是固定清單內的組合，且專業、行政各至少保留一關。
 * 注意：審查員關是否開啟不在此檢核（既有缺口，見測試「舊模板檢核不擋審查員關」；
 * 子類流程儲存時由 validateSubCategoryFlowSteps 另行硬擋）。
 * flowVersion 決定白名單（預設 "v3"；舊路徑請傳 "v2"／"v1"）。
 * v1.89.68：v4 不再用寫死白名單——關卡名詞與負責人改由維護區核對
 * （傳入 vocabulary 時才核對；未傳時只核對段別與核心關）。
 * 舊版已取消的審查員關在 v4 仍擋下。 */
export function validateTemplateSteps(
  steps: DocumentApprovalTemplateStep[],
  flowVersion: "v1" | "v2" | "v3" | "v4" = "v3",
  vocabulary?: FlowTemplateVocabulary | null,
): {
  ok: boolean;
  reason: string;
} {
  if (flowVersion === "v4") {
    for (const step of steps) {
      if (step.role === "審查員") {
        return { ok: false, reason: "「審查員」關已取消，請改用「組員」關。" };
      }
      // v1.89.70：負責人維護區已拿掉——負責人（專家除外）直接讀組織人員管理
      // 的角色／職稱清單，不再核對維護區名單；只核對關卡名詞。
      if (vocabulary) {
        const noun = effectiveStepNoun(step);
        if (!vocabulary.phaseNames.some((item) => item.name === noun)) {
          return { ok: false, reason: `關卡名詞「${noun}」不在流程名詞維護區，請先在維護區新增。` };
        }
      }
    }
    // v1.89.70：工作檢核——公告只能是最後一關（開啟的關卡中，公告只能出現在最後一關）。
    const enabledSteps = steps.filter((step) => step.enabled);
    const announceIndexes = enabledSteps
      .map((step, i) => ({ step, i }))
      .filter(({ step }) => effectiveStepWork(step) === "公告")
      .map(({ i }) => i);
    if (announceIndexes.length > 1) {
      return { ok: false, reason: "公告關只能有一關。" };
    }
    if (announceIndexes.length === 1 && announceIndexes[0] !== enabledSteps.length - 1) {
      return { ok: false, reason: "公告只能是最後一關。" };
    }
    if (announceIndexes.length === 0) {
      return { ok: false, reason: "最後一關必須是公告（公告只能是最後一關）。" };
    }
  } else {
    const allowed = new Set(approvalTemplateStepKeysFor(flowVersion));
    for (const step of steps) {
      if (!allowed.has(`${step.phase}／${step.role}`)) {
        return { ok: false, reason: `不支援的關卡「${step.phase}／${step.role}」，請只用預設關卡開關與排序。` };
      }
    }
  }
  const enabled = steps.filter((step) => step.enabled);
  if (!enabled.some((step) => step.phase === "專業審查")) {
    return { ok: false, reason: "模板至少須保留一關專業審查。" };
  }
  if (!enabled.some((step) => step.phase === "行政審查")) {
    return { ok: false, reason: "模板至少須保留一關行政審查。" };
  }
  return { ok: true, reason: "" };
}

/**
 * 子類流程儲存檢核：
 * - v2／v1：審查員關開啟（審查員關是案件進入「審核中」的入口——關掉它，
 *   案件永遠無法分派；v2：走不出「待組長分派」；v1：走不出「待指派」）。
 * - v3（預設）：以「組員審核」關取代審查員關（至少保留一關開啟的組員審核），
 *   且至少保留兩關開啟的專家關（Word 表：至少二位專家審查通過）。
 * - 廢止路徑（opts.abolishPath，建案時濾掉專業段後的檢核）：跳過組員審核
 *   亦須通過——改要求至少一關行政審查＋組長關開啟（廢止鏈：組長→召集人→
 *   副主任→公告）；專業段要求在此路徑不適用（廢止案無專業審查）。
 * 儲存時的完整模板（未過濾）一律走非廢止路徑檢核；廢止過濾發生在建案時。
 */
export function validateSubCategoryFlowSteps(
  steps: DocumentApprovalTemplateStep[],
  opts?: { flowVersion?: "v1" | "v2" | "v3" | "v4"; abolishPath?: boolean; kind?: "審閱" | "修訂" | "廢止" | "制定"; vocabulary?: FlowTemplateVocabulary | null },
): {
  ok: boolean;
  reason: string;
} {
  const flowVersion = opts?.flowVersion ?? "v3";
  if (opts?.abolishPath) {
    // v1.89.68：v4 廢止路徑不再用寫死白名單，改由維護區核對（未傳維護區時
    // 只核對段別與核心關）；v1／v2／v3 廢止路徑維持白名單。
    if (flowVersion === "v4") {
      for (const step of steps) {
        if (step.role === "審查員") {
          return { ok: false, reason: "「審查員」關已取消，請改用「組員」關。" };
        }
        // v1.89.70：負責人維護區已拿掉，只核對關卡名詞。
        if (opts?.vocabulary) {
          const noun = effectiveStepNoun(step);
          if (!opts.vocabulary.phaseNames.some((item) => item.name === noun)) {
            return { ok: false, reason: `關卡名詞「${noun}」不在流程名詞維護區，請先在維護區新增。` };
          }
        }
      }
    } else {
      const allowed = new Set(approvalTemplateStepKeysFor(flowVersion));
      for (const step of steps) {
        if (!allowed.has(`${step.phase}／${step.role}`)) {
          return { ok: false, reason: `不支援的關卡「${step.phase}／${step.role}」，請只用預設關卡開關與排序。` };
        }
      }
    }
    const enabled = steps.filter((step) => step.enabled);
    if (!enabled.some((step) => step.phase === "行政審查")) {
      return { ok: false, reason: "廢止流程至少須保留一關行政審查。" };
    }
    if (!enabled.some((step) => step.role === "組長")) {
      return { ok: false, reason: "廢止流程至少須保留「組長」關（派工後第一關），否則案件無法進入行政審查。" };
    }
    return { ok: true, reason: "" };
  }
  const base = validateTemplateSteps(steps, flowVersion, opts?.vocabulary ?? null);
  if (!base.ok) return base;
  if (flowVersion === "v4") {
    // v4 廢止路徑（opts.abolishPath 已在上方處理）不走此分支。
    const kind = opts?.kind ?? "修訂";
    if (kind === "制定") {
      const expertCount = steps.filter((step) => step.enabled && step.role === "專家").length;
      if (expertCount < 2) {
        return { ok: false, reason: "制定流程至少須保留兩關「專家」（至少二位專家審查通過），否則無法完成專業審查。" };
      }
    } else {
      const expertCount = steps.filter((step) => step.enabled && step.role === "專家").length;
      if (expertCount < 2) {
        return { ok: false, reason: "流程至少須保留兩關「專家」（至少二位專家審查通過），否則無法完成專業審查。" };
      }
    }
    if (!steps.some((step) => step.enabled && isMemberStepRole(step.role))) {
      return { ok: false, reason: "流程至少須保留「組員」關，否則案件無法分派、永遠走不出待派工狀態。" };
    }
    if (!steps.some((step) => step.enabled && effectiveStepWork(step) === "派工")) {
      return { ok: false, reason: "流程至少須保留一關「派工」（組長派工指定組員），否則組員審核關無人可審。" };
    }
    if (!steps.some((step) => step.enabled && step.role === "品管組副召集人")) {
      return { ok: false, reason: "v4 行政鏈至少須保留「品管組副召集人」關（組員→組長→副召集人→召集人→公告）。" };
    }
    return { ok: true, reason: "" };
  }
  if (flowVersion === "v3") {
    const expertCount = steps.filter((step) => step.enabled && step.role === "專家").length;
    if (expertCount < 2) {
      return { ok: false, reason: "流程至少須保留兩關「專家」（至少二位專家審查通過），否則無法完成專業審查。" };
    }
    if (!steps.some((step) => step.enabled && step.role === "組員審核")) {
      return { ok: false, reason: "流程至少須保留「組員審核」關，否則案件無法分派、永遠走不出待派工狀態。" };
    }
    return { ok: true, reason: "" };
  }
  if (!steps.some((step) => step.enabled && step.role === "審查員")) {
    return { ok: false, reason: "流程至少須保留「審查員」關，否則案件無法分派、永遠走不出待分派狀態。" };
  }
  return { ok: true, reason: "" };
}

/** 子類審核流程／審核表欄位設定對象（示意圖子類方塊）：
 * 文件 5 類以類別名為 key；指標 3 類以「護理指標／結果類」等模板 key 為準。
 * 「作業標準」已於 v1.89.47（Q3 A）移除：程式五類無此類，設定卡不再列出。
 */
export interface SubCategoryFlowTarget {
  /** 方塊顯示名（文件：類別名；指標：結果指標／過程指標／結構指標） */
  label: string;
  /** 解析用類別（文件：類別名；指標：一律「護理指標」） */
  category: string;
  /** 解析用子類（文件：空；指標：結構類／過程類／結果類） */
  subCategory: string;
}

export const DOCUMENT_FLOW_TARGETS: SubCategoryFlowTarget[] = [
  { label: "照護標準", category: "照護標準", subCategory: "" },
  { label: "護理技術", category: "護理技術", subCategory: "" },
  { label: "作業指導書", category: "作業指導書", subCategory: "" },
  { label: "護理指標", category: "護理指標", subCategory: "" },
  { label: "衛教教材", category: "衛教教材", subCategory: "" },
];

export const INDICATOR_FLOW_TARGETS: SubCategoryFlowTarget[] = [
  { label: "結構指標", category: "護理指標", subCategory: "結構類" },
  { label: "過程指標", category: "護理指標", subCategory: "過程類" },
  { label: "結果指標", category: "護理指標", subCategory: "結果類" },
];

/** 審核表欄位設定（按子類存，與模板同一套 key 與解析鏈）：
 * 送審者作答內容 1 項、各項確認（REVIEW_CONFIRM_ITEMS）各 1 項、
 * 各關審核後簽章（key＝「段別／角色」，照該子類流程關卡走，每一關 1 項）。
 * 不含附件、修訂對照、閱讀簽收（定案：不需要）。
 */
export interface ReviewFormFieldSettings {
  /** 顯示送審者作答內容（申請單位填寫區）。 */
  showSubmitterAnswers: boolean;
  /** 各項確認：項目 → 是否顯示（缺 key＝顯示）。 */
  confirmItems: Record<string, boolean>;
  /** 各關審核後簽章：關卡 key（「段別／角色」）→ 是否顯示簽章欄（缺 key＝顯示）。 */
  stepSignatures: Record<string, boolean>;
}

export function defaultReviewFormFields(): ReviewFormFieldSettings {
  return { showSubmitterAnswers: true, confirmItems: {}, stepSignatures: {} };
}

export function normalizeReviewFormFields(raw: unknown): ReviewFormFieldSettings {
  const base = defaultReviewFormFields();
  if (!raw || typeof raw !== "object") return base;
  const data = raw as Record<string, unknown>;
  if (typeof data.showSubmitterAnswers === "boolean") base.showSubmitterAnswers = data.showSubmitterAnswers;
  for (const record of ["confirmItems", "stepSignatures"] as const) {
    const value = data[record];
    if (!value || typeof value !== "object") continue;
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (typeof item === "boolean") base[record][key] = item;
    }
  }
  return base;
}

/** 該類別適用的確認項目：衛教表面效度只在衛教教材提供勾選，其餘子類不適用。 */
export function confirmItemsForCategory(category: string): readonly string[] {
  return category === "衛教教材"
    ? REVIEW_CONFIRM_ITEMS
    : REVIEW_CONFIRM_ITEMS.filter((item) => item !== "衛教表面效度");
}

/** 依文件種類取審核表欄位設定（子類→類別→預設，缺值一律全部顯示）。
 * 衛教表面效度只在衛教教材顯示，非衛教類別即使設定寫 true 也強制不顯示。 */
export function resolveReviewFormFields(
  fields: Record<string, ReviewFormFieldSettings>,
  category: string,
  subCategory: string,
): ReviewFormFieldSettings {
  const key = templateKeyFor(category, subCategory);
  const pick = (value: ReviewFormFieldSettings | undefined): ReviewFormFieldSettings | null =>
    value ? normalizeReviewFormFields(value) : null;
  const resolved =
    pick(fields[key]) ??
    (subCategory.trim() ? pick(fields[category.trim()]) : null) ??
    pick(fields["預設"]) ??
    defaultReviewFormFields();
  if (category !== "衛教教材") resolved.confirmItems["衛教表面效度"] = false;
  return resolved;
}

/** 應顯示的確認項目（已套用衛教表面效度只限衛教教材的規則）。 */
export function visibleConfirmItems(fields: ReviewFormFieldSettings): string[] {
  return REVIEW_CONFIRM_ITEMS.filter((item) => fields.confirmItems[item] !== false);
}

/** 應顯示簽章欄的關卡（只列該案流程內的關卡；缺設定＝顯示）。 */
export function visibleStepSignatures(
  fields: ReviewFormFieldSettings,
  approvalSteps: DocumentApprovalStep[],
): DocumentApprovalStep[] {
  return approvalSteps.filter(
    (step) => fields.stepSignatures[`${step.phase}／${step.role}`] !== false,
  );
}

/** 由模板建出文件當次的關卡（只取開啟的關卡，順序即模板順序）。
 * 已取消的關卡（例 v2 模板內的審查員／執行幹事、v1 的組長複審關）一律濾掉，
 * 不帶進新案；flowVersion "v1" 時改用舊版六關白名單（含組長關）、
 * "v2" 時用五關白名單，只供舊案相容路徑使用；新案一律 "v3"（預設）。
 * v1.89.68：v4 不再以寫死白名單過濾（名詞與負責人改由維護區管，
 * 儲存時檢核），只擋已取消的審查員關；流程名詞（phaseName）快照進
 * 案件關卡，只影響顯示。
 * 預設承接人（2026-12-06，D6／D7／P1＋P2）：每關的承接人優先取模板預設值
 * （defaultAssigneeId／defaultAssigneeName，子類設定頁由管理員填）；
 * 模板未填時取 derivedDefaults（與 templateSteps 同順序對齊，由組織即時推導補，
 * 見 orgStructure.resolveStepAssigneeDefaults）；兩者皆無時留空，
 * 承接人改由 canDecideStep 的角色／職稱／scope 名單制判斷。
 * 審查員／組員審核關一律不帶預設承接人（維持組長指派，D6）；專家關可帶
 * 預設承接人（由送審人自選，經 stepAssigneeDefaults 寫入；組織推導不自動
 * 指派專家，見 orgStructure.resolveStepAssigneeDefaults）。 */
export function buildApprovalSteps(
  templateSteps: DocumentApprovalTemplateStep[],
  derivedDefaults?: Array<StepAssigneeDefault>,
  flowVersion: "v1" | "v2" | "v3" | "v4" = "v3",
): DocumentApprovalStep[] {
  // v1.89.68：v4 不再以寫死白名單過濾（只擋已取消的審查員關）；
  // v1／v2／v3 相容路徑維持白名單過濾。
  const allowed =
    flowVersion === "v4" ? null : new Set(approvalTemplateStepKeysFor(flowVersion));
  return templateSteps
    .map((step, index) => {
      if (!step.enabled) return null;
      if (allowed ? !allowed.has(`${step.phase}／${step.role}`) : step.role === "審查員") {
        return null;
      }
      const base: DocumentApprovalStep = {
        phase: step.phase,
        role: step.role,
        // v1.89.70：工作與專家序號快照進案件（派工／審核／公告、專家1／2）。
        ...(step.work ? { work: step.work } : {}),
        ...(step.role === "專家" && step.expertSlot ? { expertSlot: step.expertSlot } : {}),
        decision: "待審核" as const,
        ...(step.phaseName ? { phaseName: step.phaseName } : {}),
      };
      if (step.role === "審查員" || isMemberStepRole(step.role)) return base;
      const templateDefault =
        step.defaultAssigneeId?.trim() && step.defaultAssigneeName?.trim()
          ? { assigneeId: step.defaultAssigneeId.trim(), assigneeName: step.defaultAssigneeName.trim() }
          : null;
      const derived = derivedDefaults?.[index];
      // v1.89.48：具名以 assigneeName 為準——系統內須 id＋姓名齊全；
      // 院外專家無職編（assigneeExternal），姓名具名即寫入、assigneeId 留空，
      // 審查走簽名／代寫模式（不可因無職編而丟掉手填姓名）。
      const fallback =
        derived?.assigneeName.trim() && (derived.assigneeId.trim() || derived.assigneeExternal)
          ? {
              assigneeId: derived.assigneeId.trim(),
              assigneeName: derived.assigneeName.trim(),
              ...(derived.assigneeExternal ? { assigneeExternal: true } : {}),
              ...(derived.assigneeQualification?.trim()
                ? { assigneeQualification: derived.assigneeQualification.trim() }
                : {}),
              ...(derived.assigneeAffiliation?.trim()
                ? { assigneeAffiliation: derived.assigneeAffiliation.trim() }
                : {}),
            }
          : null;
      const assignee = templateDefault ?? fallback;
      return assignee ? { ...base, ...assignee } : base;
    })
    .filter((step): step is DocumentApprovalStep => step !== null);
}

/**
 * T4「可設定」（第 2 期只存設定，不做自動提醒排程，那是第 4 期）：
 * 提醒天數／次數、逾期升級對象可設；手動發催繳按鈕另見頁面。
 * NQMIS 三項（2026-12-05）：年度審閱間隔與修訂間隔亦可設，
 * 預設 12 個月／36 個月、到期前 30 天提醒 1 次（已定案，非佔位）。
 */
export interface DocumentReviewSettings {
  /** 到期前幾天提醒（可多段，例 [60, 30, 7]；預設 [30]）。 */
  remindDaysBefore: number[];
  /** 提醒次數（預設 1）。 */
  remindTimes: number;
  /** 逾期催繳升級對象（角色名，例「組長／督導」；預設空＝未設定）。 */
  overdueEscalateRole: string;
  /** 是否開放手動發催繳（預設開啟）。 */
  manualRemindEnabled: boolean;
  /** 年度審閱間隔月數（可設定，預設 12；到期日＝審閱日期（無則制定日期）＋此月數，見 reviewDueDates）。 */
  annualReviewMonths: number;
  /** 修訂間隔月數（可設定，預設 36；修訂到期＝修訂日期（無則制定日期）＋此月數）。 */
  revisionIntervalMonths: number;
}

export const DEFAULT_DOCUMENT_REVIEW_SETTINGS: DocumentReviewSettings = {
  remindDaysBefore: [30],
  remindTimes: 1,
  overdueEscalateRole: "",
  manualRemindEnabled: true,
  annualReviewMonths: 12,
  revisionIntervalMonths: 36,
};

/**
 * 每類別修審提醒設定（v1.89.50 舊版；v1.89.51 已改回全類別一致的單一設定，
 * 本型別僅供正規化舊存值與設定頁單一設定共用，解析一律走全域 review，
 * 見 resolveReviewSettingsForCategory）。
 */
export interface PerCategoryReviewReminder {
  remindDaysBefore: number[];
  annualReviewMonths: number;
  revisionIntervalMonths: number;
}

export const DEFAULT_PER_CATEGORY_REVIEW_REMINDER: PerCategoryReviewReminder = {
  remindDaysBefore: [30],
  annualReviewMonths: 12,
  revisionIntervalMonths: 36,
};

/** 解析到期提醒天數文字（頓號／逗號／換行／空白分隔，正整數、去重、由大到小）。 */
export function parseRemindDaysBefore(text: string): number[] {
  const days: number[] = [];
  for (const part of (text ?? "").split(/[、，,;\s]+/)) {
    const n = Math.floor(Number(part.trim()));
    if (Number.isFinite(n) && n > 0 && !days.includes(n)) days.push(n);
  }
  return days.sort((a, b) => b - a);
}

/** 到期提醒天數轉頓號文字（設定頁輸入框顯示用）。 */
export function formatRemindDaysBefore(days: readonly number[]): string {
  return [...days].sort((a, b) => b - a).join("、");
}

/** 提醒次數＝到期提醒天數個數（自動計算，不另設輸入欄）。 */
export function reviewReminderCount(reminder: PerCategoryReviewReminder): number {
  return reminder.remindDaysBefore.length;
}

function positiveMonths(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

/** 正規化單一類別修審提醒設定（缺欄位退回預設值；天數為空退回 [30]）。 */
export function normalizePerCategoryReviewReminder(raw: unknown): PerCategoryReviewReminder {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_PER_CATEGORY_REVIEW_REMINDER };
  const data = raw as Record<string, unknown>;
  const days = Array.isArray(data.remindDaysBefore)
    ? (data.remindDaysBefore as unknown[])
        .map((item) => Math.floor(Number(item)))
        .filter((item) => Number.isFinite(item) && item > 0)
    : [];
  const unique = [...new Set(days)].sort((a, b) => b - a);
  return {
    remindDaysBefore: unique.length > 0 ? unique : [30],
    annualReviewMonths: positiveMonths(data.annualReviewMonths, 12),
    revisionIntervalMonths: positiveMonths(data.revisionIntervalMonths, 36),
  };
}

/** 正規化每類別修審提醒對照（key 為類別標籤）。 */
export function normalizeReviewReminders(raw: unknown): Record<string, PerCategoryReviewReminder> {
  const out: Record<string, PerCategoryReviewReminder> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!key.trim()) continue;
    out[key] = normalizePerCategoryReviewReminder(value);
  }
  return out;
}

/**
 * 生效的修審提醒設定（v1.89.51，2026-12-08 定案，覆蓋 v1.89.50「每類別各一套」）：
 * 全類別一致、只有單一設定（全域 review），categoryKey 參數保留僅為相容、
 * 不再用來查每類別設定；舊的 reviewReminders 存值不再讀取，以單一設定為準。
 * 提醒次數＝天數個數。
 */
export function resolveReviewSettingsForCategory(
  settings: {
    review?: DocumentReviewSettings;
    reviewReminders?: Record<string, PerCategoryReviewReminder>;
  } | null | undefined,
  _categoryKey: string,
): DocumentReviewSettings {
  const global = settings?.review ?? DEFAULT_DOCUMENT_REVIEW_SETTINGS;
  return {
    ...global,
    remindTimes: global.remindDaysBefore.length > 0 ? global.remindDaysBefore.length : 1,
  };
}

/** 某份文件生效的修審提醒設定（v1.89.51：全類別一致的單一設定，不分文件類別）。 */
export function reviewSettingsForDoc(
  settings: {
    review?: DocumentReviewSettings;
    reviewReminders?: Record<string, PerCategoryReviewReminder>;
  } | null | undefined,
  doc: { category: string; subCategory?: string },
): DocumentReviewSettings {
  return resolveReviewSettingsForCategory(
    settings,
    labelForDocumentCategory(doc.category, doc.subCategory ?? ""),
  );
}

/**
 * 指標審核設定（v1.89.50，存同一份 systemParams/documentApprovalSettings
 * 的 indicator 欄位，不另開集合）：
 * - 品管組別不另設：共用「組織與人員管理」的品管組（兩邊同一份清單）。
 * - 子類可編輯增減，初始值為指標 3 子類（結構類／過程類／結果類），不混文件子類。
 * - 修審提醒（v1.89.51）：全體一致、只有單一設定（不分共用／分開單位）。
 * - 送審設定：v1.89.66 起「共用／分開設定」已移除——指標流程在六大類的
 *   審核流程設定內各自設定（見 resolveCategoryFlowSteps）；mode／splitBy／
 *   templatesByGroup／templatesBySubCategory 舊存值保留在資料裡、解析器不再讀取。
 */
export type IndicatorApprovalMode = "共用設定" | "分開設定";
export type IndicatorApprovalSplitBy = "依品管組" | "依子類";

export interface IndicatorApprovalSettings {
  mode: IndicatorApprovalMode;
  splitBy: IndicatorApprovalSplitBy;
  subCategories: string[];
  /** v1.89.51：指標修審提醒為全體一致的單一設定（覆蓋 v1.89.50 每分開單位各一套）。 */
  reviewReminder: PerCategoryReviewReminder;
  /** 舊版每分開單位修審提醒殘留（v1.89.50 存值），不再讀取，以 reviewReminder 為準。 */
  reviewReminders: Record<string, PerCategoryReviewReminder>;
  templatesByGroup: Record<string, DocumentApprovalTemplateStep[]>;
  /** v1.89.66：舊存值保留在資料裡、解析器不再讀取（分開設定已移除，
   * 新案一律走各類審核流程設定，見 resolveCategoryFlowSteps）。 */
  templatesBySubCategory: Record<string, DocumentApprovalTemplateStep[]>;
}

export const DEFAULT_INDICATOR_SUBCATEGORIES: readonly string[] = ["結構類", "過程類", "結果類"];

export const DEFAULT_INDICATOR_APPROVAL_SETTINGS: IndicatorApprovalSettings = {
  mode: "共用設定",
  splitBy: "依品管組",
  subCategories: [...DEFAULT_INDICATOR_SUBCATEGORIES],
  reviewReminder: { ...DEFAULT_PER_CATEGORY_REVIEW_REMINDER },
  reviewReminders: {},
  templatesByGroup: {},
  templatesBySubCategory: {},
};

/** 正規化指標子類清單：去空白、去空字串、去重；空值回預設 3 子類。 */
export function normalizeIndicatorSubCategories(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [...DEFAULT_INDICATOR_SUBCATEGORIES];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const text = item.trim();
    if (text && !out.includes(text)) out.push(text);
  }
  return out.length > 0 ? out : [...DEFAULT_INDICATOR_SUBCATEGORIES];
}

/** 生效的指標子類清單（設定有值用設定值，未設定用 3 子類初始值）。 */
export function resolveIndicatorSubCategories(
  settings: { indicator?: IndicatorApprovalSettings } | null | undefined,
): string[] {
  return normalizeIndicatorSubCategories(settings?.indicator?.subCategories);
}

function normalizeIndicatorTemplates(raw: unknown): Record<string, DocumentApprovalTemplateStep[]> {
  const out: Record<string, DocumentApprovalTemplateStep[]> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!key.trim()) continue;
    const steps = normalizeTemplateSteps(value);
    if (steps) out[key] = steps;
  }
  return out;
}

/** 正規化指標審核設定（舊資料缺欄位時補預設值）。 */
export function normalizeIndicatorApprovalSettings(raw: unknown): IndicatorApprovalSettings {
  const base: IndicatorApprovalSettings = {
    mode: "共用設定",
    splitBy: "依品管組",
    subCategories: [...DEFAULT_INDICATOR_SUBCATEGORIES],
    reviewReminder: { ...DEFAULT_PER_CATEGORY_REVIEW_REMINDER },
    reviewReminders: {},
    templatesByGroup: {},
    templatesBySubCategory: {},
  };
  if (!raw || typeof raw !== "object") return base;
  const data = raw as Record<string, unknown>;
  if (data.mode === "分開設定") base.mode = "分開設定";
  if (data.splitBy === "依子類") base.splitBy = "依子類";
  base.subCategories = normalizeIndicatorSubCategories(data.subCategories);
  base.reviewReminders = normalizeReviewReminders(data.reviewReminders);
  // v1.89.51：單一修審提醒；舊版只有每單位存值時，取「共用設定」那一份沿用，其餘丟棄。
  base.reviewReminder = data.reviewReminder
    ? normalizePerCategoryReviewReminder(data.reviewReminder)
    : base.reviewReminders["共用設定"]
      ? { ...base.reviewReminders["共用設定"] }
      : { ...DEFAULT_PER_CATEGORY_REVIEW_REMINDER };
  // v1.89.66：分開設定已移除，templatesByGroup／templatesBySubCategory
  // 舊存值保留在資料裡（不刪除使用者已存的值），解析器不再讀取。
  base.templatesByGroup = normalizeIndicatorTemplates(data.templatesByGroup);
  base.templatesBySubCategory = normalizeIndicatorTemplates(data.templatesBySubCategory);
  return base;
}

/**
 * 指標生效的修審提醒設定（v1.89.56，Q2 A 合併後：文件與指標只有單一設定，
 * 一律讀全域 review；indicator.reviewReminder 舊存值保留、不再讀取。
 * unitKey 參數保留僅為相容）。
 */
export function resolveIndicatorReviewSettings(
  settings: { review?: DocumentReviewSettings; indicator?: IndicatorApprovalSettings } | null | undefined,
  _unitKey?: string,
): DocumentReviewSettings {
  return resolveReviewSettingsForCategory(settings, "");
}

/** 子類負責組別（2026-12-06 審查流程改版 v2，Q4）：
 * 每個模板 key（類別或類別／子類）可指定負責品管組／工作小組；
 * reviewWorkGroupId 可空；有值時其 parentGroupId 須等於 reviewGroupId
 * （建案時由呼叫端／UI 選取時檢查，本檔正規化只檢查格式）。
 * 解析鏈與模板同一套（子類→類別→「預設」），見 resolveResponsibleGroup。 */
export interface SubCategoryResponsibleGroup {
  reviewGroupId: string;
  reviewWorkGroupId: string;
}

/** 審核設定（模板＋T4 佔位＋子類管理），存 systemParams/documentApprovalSettings。 */
export interface DocumentApprovalSettings {
  /** 模板：key（類別或類別／子類）→ 關卡清單；缺 key 者用預設關卡（v3 八關）。 */
  templates: Record<string, DocumentApprovalTemplateStep[]>;
  /** 審核表欄位設定：key（類別或類別／子類）→ 欄位勾選；缺 key 者全部顯示（見 resolveReviewFormFields）。 */
  reviewFormFields: Record<string, ReviewFormFieldSettings>;
  review: DocumentReviewSettings;
  /**
   * 管理端子類設定：類別 → 子類清單（管理員在文件管理頁「子類設定」維護）。
   * 空物件＝未管理，全用 DOCUMENT_SUBCATEGORIES 預設值；
   * 某類別 key 存在（含空陣列）即以該值為準，逐類別 fallback（見 resolveSubCategories）。
   */
  subCategories: Record<string, string[]>;
  /**
   * 子類負責組別（v2）：key（類別或類別／子類）→ 負責品管組／工作小組；
   * 缺 key 者不寫死，建案時退回文件本身綁定／自動帶入（見 resolveResponsibleGroup）。
   * 可選（舊呼叫端建 settings literal 時可不帶；正規化一律補為 {}）。
   */
  responsibleGroups?: Record<string, SubCategoryResponsibleGroup>;
  /**
   * 文件類別（v1.89.50）：管理員在文件管理設定頁編輯增減的畫面類別清單
   * （六類標籤為初始值）；未設定時以 DEFAULT_DOCUMENT_CATEGORY_LABELS 為準。
   * 可選（舊設定檔無此欄時正規化補為初始值）。
   */
  categories?: string[];
  /**
   * 每類別修審提醒設定（v1.89.50 舊版殘留欄位；v1.89.51 起不再讀取、不再寫入，
   * 以全域 review 單一設定為準。舊設定檔有此欄時正規化保留，不影響解析）。
   */
  reviewReminders?: Record<string, PerCategoryReviewReminder>;
  /**
   * 指標審核設定（v1.89.50，v1.89.51 修審提醒改回全體一致單一設定）：共用／
   * 分開設定、指標子類、單一修審提醒、分開關卡；未設定時沿用
   * DEFAULT_INDICATOR_APPROVAL_SETTINGS。
   * 可選，舊設定檔無此欄時正規化補預設值。
   * v1.89.56：reviewReminder 舊存值保留、不再讀取（見 resolveIndicatorReviewSettings，
   * 修審提醒以全域 review 單一設定為準）。
   */
  indicator?: IndicatorApprovalSettings;
  /**
   * 審核流程公版（v1.89.56，Q1 A）：制定／修訂／廢止三種關鏈，管理員可編的
   * 存檔資料；未設定時沿用 V4_* 常數。可選，舊設定檔無此欄時正規化補常數。
   * v1.89.63：設定頁已移除公版區，不再寫入新值；舊值保留，僅供
   * resolveCategoryFlowSteps 在流程模板被刪光時的退路使用。
   */
  publicTemplates?: PublicApprovalTemplates;
  /**
   * 獨立審核流程模板（v1.89.63）：共通流程模板清單，管理員在「審核流程設定」
   * 頁維護；未存過時正規化補三個預設模板（制定／修訂皆 8 關／廢止 4 關），
   * 已存為空陣列時保持空陣列（不默默還原）。
   */
  reviewFlowTemplates?: ReviewFlowTemplate[];
  /**
   * 各類帶入的審核流程（v1.89.63；v1.89.66 起每類兩個獨立流程）：
   * 模板 key → 該類自己的流程 { createReviseSteps, abolishSteps }
   * （從模板深拷貝而來，模板改了不影響已帶入的；Q6 A）。
   * Q7 B：舊 settings.templates 不遷移進來，未帶入的類為空，管理者須重新帶入模板設定。
   * v1.89.63／64 舊單一陣列存值正規化時拆開（全行政關→廢止流程，其餘→制定／修訂流程）。
   */
  categoryFlows?: Record<string, CategoryFlowSetting>;
  /**
   * 審核表確認項目設定（v1.89.56，Q4 B）：模板 key → 可編確認項目清單
   * （文字可改寫、逐項可勾不適用開關）；缺 key 者沿用 Word 2024 預設清單
   * （見 reviewFormWizard.WORD_REVIEW_FORM_TEMPLATES）。可選，舊設定檔無此欄時為 {}。
   * v1.89.57：舊版欄位，保留作矩陣無命中時的 fallback，不再寫入新值。
   */
  reviewFormItems?: Record<string, ReviewCheckItemSetting[]>;
  /**
   * 審核表矩陣（v1.89.57，Q1–Q5）：獨立頁五欄表格的列陣列，一列＝一筆設定
   * （關卡名稱、流程類別、適用文件類別或指標、確認內容、是否不適用）。
   * 可選，舊設定檔無此欄時正規化為 []（未設定時頁面顯示 Word 2024 預設矩陣；
   * 舊 reviewFormItems 有值時正規化遷移一次，見 normalizeDocumentApprovalSettings）。
   */
  reviewFormMatrix?: ReviewFormMatrixItem[];
}

export const DOCUMENT_APPROVAL_SETTINGS_DOC = "documentApprovalSettings";

export const DEFAULT_DOCUMENT_APPROVAL_SETTINGS: DocumentApprovalSettings = {
  templates: {},
  reviewFormFields: {},
  review: { ...DEFAULT_DOCUMENT_REVIEW_SETTINGS },
  subCategories: {},
  responsibleGroups: {},
  categories: [...DEFAULT_DOCUMENT_CATEGORY_LABELS],
  reviewReminders: {},
  indicator: { ...DEFAULT_INDICATOR_APPROVAL_SETTINGS },
  publicTemplates: {
    create: cloneTemplateSteps(V4_CREATE_TEMPLATE_STEPS),
    revise: cloneTemplateSteps(V4_REVISION_TEMPLATE_STEPS),
    abolish: cloneTemplateSteps(V4_ABOLISH_TEMPLATE_STEPS),
  },
  reviewFlowTemplates: cloneReviewFlowTemplates(DEFAULT_REVIEW_FLOW_TEMPLATES),
  categoryFlows: {},
  reviewFormItems: {},
  reviewFormMatrix: [],
};

/**
 * 解析負責組別（v2，Q4；純函式，供設定頁／提出端 UI 路共用）：
 * 優先順序——子類設定 ＞ 類別／預設設定 ＞ 文件本身綁定（docGroup）。
 * docGroup 為空時，呼叫端先以 autoReviewGroupForDoc 的結果代入 docGroup，
 * 再呼叫本函式，即完成「文件本身 ＞ 自動帶入 ＞ 留空不擋」的後半鏈。
 * 設定值只認 reviewGroupId 非空的項目；reviewWorkGroupId 可空。
 * source 供 UI 顯示來源（與 UI 路 ResponsibleGroupSource 同一套詞彙：
 * 設定鏈命中皆記「子類設定」，文件綁定記「文件綁定」，皆無記「未設定」）。
 */
export function resolveResponsibleGroup(
  settings: Pick<DocumentApprovalSettings, "responsibleGroups"> | null | undefined,
  templateKey: string,
  docGroup: { reviewGroupId: string; reviewWorkGroupId: string },
): {
  reviewGroupId: string;
  reviewWorkGroupId: string;
  source: "子類設定" | "文件綁定" | "未設定";
} {
  const groups = settings?.responsibleGroups ?? {};
  const pick = (key: string): SubCategoryResponsibleGroup | null => {
    const value = groups[key];
    if (!value || typeof value !== "object") return null;
    const reviewGroupId = typeof value.reviewGroupId === "string" ? value.reviewGroupId.trim() : "";
    if (!reviewGroupId) return null;
    const reviewWorkGroupId =
      typeof value.reviewWorkGroupId === "string" ? value.reviewWorkGroupId.trim() : "";
    return { reviewGroupId, reviewWorkGroupId };
  };
  const key = templateKey.trim();
  const exact = key ? pick(key) : null;
  if (exact) return { ...exact, source: "子類設定" };
  const category = key.includes("／") ? key.split("／")[0] : "";
  const byCategory = category && category !== key ? pick(category) : null;
  if (byCategory) return { ...byCategory, source: "子類設定" };
  const fallback = key !== "預設" ? pick("預設") : null;
  if (fallback) return { ...fallback, source: "子類設定" };
  const docReviewGroupId = (docGroup.reviewGroupId ?? "").trim();
  if (docReviewGroupId) {
    return {
      reviewGroupId: docReviewGroupId,
      reviewWorkGroupId: (docGroup.reviewWorkGroupId ?? "").trim(),
      source: "文件綁定",
    };
  }
  return { reviewGroupId: "", reviewWorkGroupId: "", source: "未設定" };
}

/** 正規化子類負責組別設定：只認字串 id；reviewGroupId 為空的項目視為未設定、捨棄。 */
export function normalizeResponsibleGroups(raw: unknown): Record<string, SubCategoryResponsibleGroup> {
  const out: Record<string, SubCategoryResponsibleGroup> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!value || typeof value !== "object") continue;
    const row = value as Record<string, unknown>;
    const reviewGroupId = typeof row.reviewGroupId === "string" ? row.reviewGroupId.trim() : "";
    if (!reviewGroupId) continue;
    const reviewWorkGroupId =
      typeof row.reviewWorkGroupId === "string" ? row.reviewWorkGroupId.trim() : "";
    out[key] = { reviewGroupId, reviewWorkGroupId };
  }
  return out;
}

function normalizeTemplateSteps(raw: unknown): DocumentApprovalTemplateStep[] | null {
  if (!Array.isArray(raw)) return null;
  const steps: DocumentApprovalTemplateStep[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const phase = row.phase === "行政審查" ? "行政審查" : "專業審查";
    const role = typeof row.role === "string" ? row.role : "";
    if (!role) continue;
    // 預設承接人須職編＋姓名齊全才收（缺一即視為未設定，不留半筆）。
    const defaultAssigneeId = typeof row.defaultAssigneeId === "string" ? row.defaultAssigneeId.trim() : "";
    const defaultAssigneeName = typeof row.defaultAssigneeName === "string" ? row.defaultAssigneeName.trim() : "";
    // v1.89.63：自訂關卡名稱原樣保留；專家角色／來源只在專家關保留，
    // 且只認白名單值（非法值視為未設定，不留半筆）。
    // v1.89.68：流程名詞（phaseName）原樣保留（未填＝段別名）。
    const name = typeof row.name === "string" ? row.name.trim() : "";
    const phaseName = typeof row.phaseName === "string" ? row.phaseName.trim() : "";
    const expertKind = (EXPERT_KINDS as readonly string[]).includes(
      typeof row.expertKind === "string" ? row.expertKind : "",
    )
      ? (row.expertKind as ExpertKind)
      : undefined;
    const expertScope = (EXPERT_SCOPES as readonly string[]).includes(
      typeof row.expertScope === "string" ? row.expertScope : "",
    )
      ? (row.expertScope as ExpertScope)
      : undefined;
    const work =
      row.work === "派工" || row.work === "審核" || row.work === "公告"
        ? (row.work as StepWork)
        : undefined;
    const expertSlot = row.expertSlot === 1 || row.expertSlot === 2 ? row.expertSlot : undefined;
    steps.push({
      phase,
      role,
      ...(work ? { work } : {}),
      ...(role === "專家" && expertSlot ? { expertSlot } : {}),
      enabled: row.enabled !== false,
      ...(defaultAssigneeId && defaultAssigneeName
        ? { defaultAssigneeId, defaultAssigneeName }
        : {}),
      ...(phaseName ? { phaseName } : {}),
      ...(name ? { name } : {}),
      ...(role === "專家" && expertKind ? { expertKind } : {}),
      ...(role === "專家" && expertScope ? { expertScope } : {}),
    });
  }
  return steps.length > 0 ? steps : null;
}

export function normalizeDocumentApprovalSettings(raw: unknown): DocumentApprovalSettings {
  const base: DocumentApprovalSettings = {
    templates: {},
    reviewFormFields: {},
    review: { ...DEFAULT_DOCUMENT_REVIEW_SETTINGS },
    subCategories: {},
    responsibleGroups: {},
    categories: [...DEFAULT_DOCUMENT_CATEGORY_LABELS],
    reviewReminders: {},
    indicator: { ...DEFAULT_INDICATOR_APPROVAL_SETTINGS },
    publicTemplates: {
      create: cloneTemplateSteps(V4_CREATE_TEMPLATE_STEPS),
      revise: cloneTemplateSteps(V4_REVISION_TEMPLATE_STEPS),
      abolish: cloneTemplateSteps(V4_ABOLISH_TEMPLATE_STEPS),
    },
    reviewFlowTemplates: cloneReviewFlowTemplates(DEFAULT_REVIEW_FLOW_TEMPLATES),
    categoryFlows: {},
    reviewFormItems: {},
    reviewFormMatrix: [],
  };
  if (!raw || typeof raw !== "object") return base;
  const data = raw as Record<string, unknown>;
  if (data.publicTemplates !== undefined) {
    base.publicTemplates = normalizePublicApprovalTemplates(data.publicTemplates);
  }
  // v1.89.63：流程模板與各類流程（Q7 B：舊 templates 不遷移，只認新欄位）。
  if (data.reviewFlowTemplates !== undefined) {
    base.reviewFlowTemplates = normalizeReviewFlowTemplates(data.reviewFlowTemplates);
  }
  if (data.categoryFlows !== undefined) {
    base.categoryFlows = normalizeCategoryFlows(data.categoryFlows);
  }
  if (data.reviewFormItems !== undefined) {
    base.reviewFormItems = normalizeReviewFormItems(data.reviewFormItems);
  }
  if (data.reviewFormMatrix !== undefined) {
    base.reviewFormMatrix = normalizeReviewFormMatrix(data.reviewFormMatrix);
  }
  // v1.89.57：舊每類別設定遷移為矩陣，只在設定檔尚未存有 reviewFormMatrix
  // 欄位時遷移一次（下次任一設定頁儲存即寫入）；已存矩陣者不再遷移，
  // 管理員在矩陣頁取消勾選／刪除列不會被舊值默默還原。舊欄保留作 fallback。
  if (
    data.reviewFormMatrix === undefined &&
    Object.keys(base.reviewFormItems ?? {}).length > 0
  ) {
    const labels = [
      ...(normalizeDocumentCategories(data.categories).length > 0
        ? normalizeDocumentCategories(data.categories)
        : [...DEFAULT_DOCUMENT_CATEGORY_LABELS]),
      "作業標準",
    ];
    base.reviewFormMatrix = migrateLegacyReviewFormItemsToMatrix(
      base.reviewFormItems ?? {},
      base.reviewFormMatrix ?? [],
      labels,
    );
  }
  if (data.categories !== undefined) {
    const categories = normalizeDocumentCategories(data.categories);
    if (categories.length > 0) base.categories = categories;
  }
  if (data.reviewReminders && typeof data.reviewReminders === "object") {
    base.reviewReminders = normalizeReviewReminders(data.reviewReminders);
  }
  if (data.indicator !== undefined) {
    base.indicator = normalizeIndicatorApprovalSettings(data.indicator);
  }
  if (data.subCategories && typeof data.subCategories === "object") {
    base.subCategories = normalizeSubCategories(data.subCategories);
  }
  if (data.responsibleGroups && typeof data.responsibleGroups === "object") {
    base.responsibleGroups = normalizeResponsibleGroups(data.responsibleGroups);
  }
  if (data.templates && typeof data.templates === "object") {
    for (const [key, value] of Object.entries(data.templates as Record<string, unknown>)) {
      const steps = normalizeTemplateSteps(value);
      if (steps) base.templates[key] = steps;
    }
  }
  if (data.reviewFormFields && typeof data.reviewFormFields === "object") {
    for (const [key, value] of Object.entries(data.reviewFormFields as Record<string, unknown>)) {
      base.reviewFormFields[key] = normalizeReviewFormFields(value);
    }
  }
  if (data.review && typeof data.review === "object") {
    const review = data.review as Record<string, unknown>;
    const days = Array.isArray(review.remindDaysBefore)
      ? (review.remindDaysBefore as unknown[])
          .map((item) => Number(item))
          .filter((item) => Number.isFinite(item) && item > 0)
      : [];
    const positiveMonths = (value: unknown, fallback: number): number => {
      const n = Number(value);
      return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
    };
    base.review = {
      remindDaysBefore: days.length > 0 ? days : [30],
      remindTimes:
        Number.isFinite(Number(review.remindTimes)) && Number(review.remindTimes) > 0
          ? Math.floor(Number(review.remindTimes))
          : 1,
      overdueEscalateRole:
        typeof review.overdueEscalateRole === "string" ? review.overdueEscalateRole : "",
      manualRemindEnabled: review.manualRemindEnabled !== false,
      annualReviewMonths: positiveMonths(review.annualReviewMonths, 12),
      revisionIntervalMonths: positiveMonths(review.revisionIntervalMonths, 36),
    };
  }
  return base;
}

export async function loadApprovalSettings(): Promise<DocumentApprovalSettings> {
  const snapshot = await getDoc(doc(db(), "systemParams", DOCUMENT_APPROVAL_SETTINGS_DOC));
  if (!snapshot.exists()) return { templates: {}, reviewFormFields: {}, review: { ...DEFAULT_DOCUMENT_REVIEW_SETTINGS }, subCategories: {}, responsibleGroups: {}, categories: [...DEFAULT_DOCUMENT_CATEGORY_LABELS], reviewReminders: {}, indicator: { ...DEFAULT_INDICATOR_APPROVAL_SETTINGS }, publicTemplates: { create: cloneTemplateSteps(V4_CREATE_TEMPLATE_STEPS), revise: cloneTemplateSteps(V4_REVISION_TEMPLATE_STEPS), abolish: cloneTemplateSteps(V4_ABOLISH_TEMPLATE_STEPS) }, reviewFlowTemplates: cloneReviewFlowTemplates(DEFAULT_REVIEW_FLOW_TEMPLATES), categoryFlows: {}, reviewFormItems: {}, reviewFormMatrix: [] };
  return normalizeDocumentApprovalSettings(snapshot.data());
}

export async function saveApprovalSettings(
  settings: DocumentApprovalSettings,
  actor: { id: string; name: string },
): Promise<void> {
  await setDoc(
    doc(db(), "systemParams", DOCUMENT_APPROVAL_SETTINGS_DOC),
    { templates: settings.templates, reviewFormFields: settings.reviewFormFields ?? {}, review: settings.review, subCategories: settings.subCategories ?? {}, responsibleGroups: settings.responsibleGroups ?? {}, categories: resolveDocumentCategories(settings), reviewReminders: settings.reviewReminders ?? {}, indicator: settings.indicator ?? { ...DEFAULT_INDICATOR_APPROVAL_SETTINGS }, publicTemplates: settings.publicTemplates ?? { create: cloneTemplateSteps(V4_CREATE_TEMPLATE_STEPS), revise: cloneTemplateSteps(V4_REVISION_TEMPLATE_STEPS), abolish: cloneTemplateSteps(V4_ABOLISH_TEMPLATE_STEPS) }, reviewFlowTemplates: settings.reviewFlowTemplates ?? cloneReviewFlowTemplates(DEFAULT_REVIEW_FLOW_TEMPLATES), categoryFlows: settings.categoryFlows ?? {}, reviewFormItems: settings.reviewFormItems ?? {}, reviewFormMatrix: settings.reviewFormMatrix ?? [] },
    { merge: true },
  );
  logAudit(db(), {
    actor: actor.id,
    actorName: actor.name,
    action: "更新文件審核模板與定期審閱設定",
    targetType: "documentApprovalSettings",
    targetId: DOCUMENT_APPROVAL_SETTINGS_DOC,
    detail: "簽核模板（關卡開關／順序）、子類審核流程與審核表欄位設定、子類負責組別設定、子類設定與定期審閱設定（提醒天數／次數、年度審閱與修訂間隔月數）",
  });
}

/**
 * 欄位級合併（純函式，v1.89.56 §4.2）：以 current 為底，只覆寫 patch 有給的
 * 頂層欄位；indicator 為淺層合併（只改 patch.indicator 有給的欄位，
 * 其餘沿用 current.indicator），其餘欄位原值保留。供 updateApprovalSettings
 * 與測試共用。
 */
export function mergeApprovalSettingsPatch(
  current: DocumentApprovalSettings,
  patch: Omit<Partial<DocumentApprovalSettings>, "indicator"> & { indicator?: Partial<IndicatorApprovalSettings> },
): DocumentApprovalSettings {
  const { indicator, ...rest } = patch;
  const next: DocumentApprovalSettings = { ...current, ...rest };
  if (indicator) {
    next.indicator = normalizeIndicatorApprovalSettings({
      ...(current.indicator ?? { ...DEFAULT_INDICATOR_APPROVAL_SETTINGS }),
      ...indicator,
    });
  }
  return next;
}

/**
 * 欄位級合併寫入（v1.89.56 §4.2）：先 load 最新值再合併 patch 寫入，
 * 不得以頁面 state 的舊快照覆寫他人欄位。各設定頁儲存一律走此函式，
 * 不得直接以整份物件覆寫 saveApprovalSettings。
 */
export async function updateApprovalSettings(
  patch: Omit<Partial<DocumentApprovalSettings>, "indicator"> & { indicator?: Partial<IndicatorApprovalSettings> },
  actor: { id: string; name: string },
): Promise<DocumentApprovalSettings> {
  const current = await loadApprovalSettings();
  const next = mergeApprovalSettingsPatch(current, patch);
  await saveApprovalSettings(next, actor);
  return next;
}

/** 審核軌跡（隨文件主檔存；另寫 auditLogs，見 saveGuidelineDoc）。 */
export interface DocumentHistoryEntry {
  at: string;
  actorId: string;
  actorName: string;
  action: string;
  note?: string;
}

function historyEntry(
  actor: { id: string; name: string },
  action: string,
  note = "",
): DocumentHistoryEntry {
  return { at: new Date().toISOString(), actorId: actor.id, actorName: actor.name, action, ...(note ? { note } : {}) };
}

/** 目前待審的關卡序號（-1＝無待審關卡，即全部核准或尚未送審）。 */
export function currentApprovalStepIndex(item: GuidelineDoc): number {
  return item.approvalSteps.findIndex((step) => step.decision === "待審核");
}

/** 專業審查是否全部完成（行政審查的開門條件）。
 * 無專業段關卡時視為已完成（v2 廢止案只有行政三關，不設專業段，不可因此卡死）。 */
export function professionalReviewComplete(item: GuidelineDoc): boolean {
  const professional = item.approvalSteps.filter((step) => step.phase === "專業審查");
  return professional.length === 0 || professional.every((step) => step.decision === "核准");
}

/**
 * NQMIS 三項 (a)：文件申請 checklist 進度（純函式，由現有欄位算出，不新增集合）。
 * 審查順序（v2）：提出申請 → 審查員審核 → 督導審查 →
 * 執行幹事檢核 → 召集人核准 → 副主任核准生效（組長改為送組長／分派動作，不列為關卡）。
 * 進度以「已核准關卡數／總關卡數」計，制定日期另以 announceDate 是否已填
 * 單獨呈現（announced）；制定日期未填時不算完成。submitForReview() 的
 * 8 項審查表阻擋條件不動，原型前四項是否併入亦未定案、不併入。
 */
export const DOCUMENT_REVIEW_ORDER = [
  "提出申請",
  "審查員審核",
  "督導審查",
  "執行幹事檢核",
  "召集人核准",
  "副主任核准生效",
] as const;

export function approvalChecklistProgress(item: GuidelineDoc): {
  /** 已核准關卡數 */
  approved: number;
  /** 總關卡數（送審時依模板建出；草稿未送審為 0） */
  total: number;
  /** 制定日期是否已填（制定日期即生效日候選；全部核准時自動填今天） */
  announced: boolean;
  /** 已完成項（含公告）：已核准關卡數＋公告已填 1 */
  done: number;
  /** 總項數（含公告）：總關卡數＋1 */
  totalWithAnnounce: number;
} {
  const approved = item.approvalSteps.filter((step) => step.decision === "核准").length;
  const total = item.approvalSteps.length;
  const announced = item.announceDate.trim() !== "";
  return {
    approved,
    total,
    announced,
    done: approved + (announced ? 1 : 0),
    totalWithAnnounce: total + 1,
  };
}

/** 審核完成（全部關卡核准）才列正式文件；草稿／審核中不列入。 */
export function isFormalDocument(item: GuidelineDoc): boolean {
  return item.status === "正式";
}

/** 正式文件清單：唯一可用於審查的文件（規劃書 §3.2 生效規則寫死）。 */
export function formalGuidelineDocs(rows: GuidelineDoc[]): GuidelineDoc[] {
  return rows.filter((item) => isFormalDocument(item));
}

export interface ApprovalActor {
  id: string;
  name: string;
  roles: string[];
  title: string;
  isAdmin: boolean;
}

/**
 * 本關可否由某人決定：
 * - 須是目前待審的第一關（依序審核，不可跳關）；
 * - 行政審查關卡須等專業審查全部完成（兩段閘門）；
 * - 送審者／文件負責人不可核准自己（自審阻擋，管理員亦同）；
 * - 資格：管理員，或該關具名指派者，或角色／職稱含該關角色名；
 *   執行幹事關認角色「品管組執行幹事」或職稱含「執行幹事」；
 *   舊案專家關（新案已無）無對應職稱／角色，須先具名指派，否則無人可審（刻意擋下）。
 * - Q9 B（組織架構）：傳入 scope（由文件 reviewGroupId／reviewWorkGroupId
 *   建出）時，審查員關只認該案負責小組的組員、組長關只認該案負責小組的
 *   組長、品管組召集人關只認該案負責品管組的召集人；任一組同名角色皆不可審。
 *   scope 為 undefined（舊檔未綁定組／小組）時維持現況（認角色名），以免舊案卡死。
 * - 審查員關收緊（v1.89.27）：有綁定 scope 時，具名指派後只認被指派者一人
 *   （assigneeId）；未指派時無人可審（請組長先指派審查員）。
 *   無綁定舊檔（scope 為 undefined）維持現況（認角色名），以免舊案卡死。
 * - 具名承接人收緊（2026-12-06，D7 一人具名制）：任一關已有 assigneeId
 *   時，只認被指派者一人（管理員除外，先放行）；未具名時才退回角色／職稱／
 *   scope 名單制。審查員／專家關舊行為與此一致（本來就只認被指派者）。
 * - Q4 C：同一人在同一案中若同時符合兩個以上角色（例：既是組員又是組長），
 *   不可決定任何一關（送審／指派時擋下並提示）。
 */
export function canDecideStep(
  item: GuidelineDoc,
  index: number,
  actor: ApprovalActor,
  scope?: ApprovalScope,
): { ok: boolean; reason: string } {
  if (item.status !== "送審中") return { ok: false, reason: "文件不在送審中，無法審核。" };
  const step = item.approvalSteps[index];
  if (!step) return { ok: false, reason: "無此關卡。" };
  if (step.decision !== "待審核") return { ok: false, reason: "此關卡已決定，不可重複審核。" };
  if (index !== currentApprovalStepIndex(item)) {
    return { ok: false, reason: "請依序審核，不可跳關。" };
  }
  if (step.phase === "行政審查" && !professionalReviewComplete(item)) {
    return { ok: false, reason: "專業審查尚未全部完成，不開放行政審查。" };
  }
  // v4 Q4（專業審查1）：系統外專家無具名指派時，由申請人代為勾選審查結果
  // （簽名人為專家本人，經手人記申請人；見 reviewCases decideCaseStep signer）。
  // 此為代寫例外：不視為申請人核准自己的文件，故在自審阻擋之前先放行。
  // 具名專家關（有 assigneeId）不在此列，仍只認被指派者本人。
  if (step.role === "專家" && !step.assigneeId && actor.id === item.submittedBy) {
    return { ok: true, reason: "" };
  }
  if (actor.id === item.submittedBy || actor.id === item.ownerId) {
    return { ok: false, reason: "送審者／文件負責人不可核准自己送審的文件。" };
  }
  if (actor.isAdmin) return { ok: true, reason: "" };
  if (step.assigneeId && step.assigneeId === actor.id) return { ok: true, reason: "" };
  // D7 一人具名制：此關已有具名承接人且不是你本人時，不可代審
  // （不再退回角色／職稱／scope 名單；管理員已在上方放行）。
  if (step.assigneeId) {
    return {
      ok: false,
      reason: `此關卡已指派 ${step.assigneeName || step.assigneeId}，請由被指派者審核。`,
    };
  }
  // Q4 C：同一案一人一角（只在有綁定 scope 時檢查；管理員與具名指派者已先放行）。
  if (scope) {
    const dual = checkSingleRolePerCase(actor.id, caseRolesOf(actor.id, scope));
    if (!dual.ok) return dual;
  }
  // Q9 B：有綁定時，審查員／組長／召集人三關只認該案負責小組／品管組的名單。
  // v1.89.27 收緊：審查員關有具名指派時只認被指派者一人，未指派時無人可審
  // （請組長先指派）；無綁定舊檔（scope 為 undefined）維持現況認角色名。
  if (scope && step.role === "審查員") {
    if (step.assigneeId) {
      return {
        ok: false,
        reason: `此關卡已指派 ${step.assigneeName || step.assigneeId}，請由被指派者審核。`,
      };
    }
    return { ok: false, reason: "此案審查員尚未指派，請組長先指派審查員。" };
  }
  if (scope && step.role === "組長") {
    if (scope.leaderIds.includes(actor.id)) return { ok: true, reason: "" };
    return {
      ok: false,
      reason:
        scope.leaderIds.length === 0
          ? "此案負責小組尚無組長，請先指派組長。"
          : "此關卡須由此案負責小組的組長審核。",
    };
  }
  if (scope && step.role === ORG_ROLE_CONVENER) {
    if (scope.convenerIds.includes(actor.id)) return { ok: true, reason: "" };
    return {
      ok: false,
      reason:
        scope.convenerIds.length === 0
          ? "此案負責品管組尚無召集人，請先指派召集人。"
          : "此關卡須由此案負責品管組的召集人審核。",
    };
  }
  // v4 Q10：副召集人關只認該案負責品管組的副召集人名單。
  if (scope && step.role === "品管組副召集人") {
    if ((scope.viceConvenerIds ?? []).includes(actor.id)) return { ok: true, reason: "" };
    return {
      ok: false,
      reason:
        (scope.viceConvenerIds ?? []).length === 0
          ? "此案負責品管組尚無副召集人，請先指派副召集人。"
          : "此關卡須由此案負責品管組的副召集人審核。",
    };
  }
  // v3／v1.89.70 組員審核關（Q2 A）：有綁定時只認組長派工指派的組員一人
  // （具名指派已在上方 D7 處理）；未指派時無人可審（請組長先派工）。
  // 新版角色「組員」與舊版「組員審核」皆算（見 isMemberStepRole）。
  if (scope && isMemberStepRole(step.role)) {
    return { ok: false, reason: "此案組員審核尚未指派，請組長先派工指派組員。" };
  }
  // v1.89.70 執行幹事關：該品管組有執行幹事名單時，只認該組的執行幹事
  // （Q9 A：執行幹事／副召集人／召集人找負責工作小組所屬品管組的人）；
  // 該組尚未指派執行幹事時退回舊行為（認角色／職稱，見下方舊分支），
  // 舊案 v1／v2 不卡死。
  if (scope && step.role === "執行幹事" && (scope.officerIds ?? []).length > 0) {
    if ((scope.officerIds ?? []).includes(actor.id)) return { ok: true, reason: "" };
    return { ok: false, reason: "此關卡須由此案負責品管組的執行幹事審核。" };
  }
  // v3 公告關（Q5 A）／v1.89.70 公告工作：由負責品管組的召集人手動公告；
  // 無綁定舊檔時認召集人角色／職稱。舊版公告角色亦算（見 isAnnounceStep）。
  if (isAnnounceStep(step)) {
    if (scope) {
      if (scope.convenerIds.includes(actor.id)) return { ok: true, reason: "" };
      return {
        ok: false,
        reason:
          scope.convenerIds.length === 0
            ? "此案負責品管組尚無召集人，請先指派召集人。"
            : "此關卡須由此案負責品管組的召集人公告。",
      };
    }
    if (actor.roles.includes(ORG_ROLE_CONVENER) || (actor.title && actor.title.includes("召集人"))) {
      return { ok: true, reason: "" };
    }
    return { ok: false, reason: "此關卡須由「品管組召集人」公告。" };
  }
  if (!step.assigneeId && (actor.roles.includes(step.role) || (actor.title && actor.title.includes(step.role)) ||
    // v3 組員審核關無綁定時：品管組審查員角色亦可審（與 v1／v2 審查員關同義）。
    (isMemberStepRole(step.role) && actor.roles.includes(ORG_ROLE_REVIEWER)))) {
    return { ok: true, reason: "" };
  }
  // v4：副召集人關無綁定舊檔時，認角色／職稱含「品管組副召集人」或「副召集人」者。
  if (step.role === "品管組副召集人") {
    if (
      actor.roles.includes("品管組副召集人") ||
      actor.roles.includes("副召集人") ||
      (actor.title && (actor.title.includes("品管組副召集人") || actor.title.includes("副召集人")))
    ) {
      return { ok: true, reason: "" };
    }
    return { ok: false, reason: "此關卡須由「品管組副召集人」審核。" };
  }
  // 執行幹事關：角色名為「品管組執行幹事」（ORG_ROLE_OFFICER），關卡名用短名「執行幹事」；
  // 角色或職稱含執行幹事者可審（與上方通用比對互補，角色全名比對不到短名時仍放行）。
  if (step.role === "執行幹事") {
    if (actor.roles.includes(ORG_ROLE_OFFICER) || (actor.title && actor.title.includes("執行幹事"))) {
      return { ok: true, reason: "" };
    }
    return { ok: false, reason: "此關卡須由「執行幹事」審核。" };
  }
  // 專家關（v1 舊案相容＋v3／v4 新案）：專家無對應職稱／角色，須先具名指派，
  // 否則無人可審（刻意擋下）。v3／v4 專家由送審人自選（具名寫入關卡 assigneeId），
  // 具名者已在上方「assigneeId === actor.id」放行。
  // v4 Q4（專業審查1）：系統外專家未具名時（簽名模式），由申請人代寫
  // （打字或手寫簽名，簽名人為專家本人，經手人記申請人；自審阻擋前的
  // 例外分支已放行申請人）。幹事／管理員代寫已於 v1.89.55 取消。
  if (step.role === "專家") {
    return { ok: false, reason: "專家須先具名指派（請送審人自選專家，或管理員指定專家職編與姓名；系統外專家由申請人代寫）。" };
  }
  return { ok: false, reason: `此關卡須由「${step.role}」審核。` };
}

/** 送審前置檢查：編號／主題、模板兩段各至少一關。
 * 品管審核表已從文件管理頁移除（2026-12-05，使用者要求：只移除 UI，資料不刪），
 * 送審不再要求審查表全勾與簽名；既有 reviewForm 資料仍保留在文件主檔與版本快照內，
 * 不刪除、不改寫。 */
export function submitForReview(
  item: GuidelineDoc,
  templateSteps: DocumentApprovalTemplateStep[],
  actor: { id: string; name: string },
): { ok: boolean; reason: string; doc?: GuidelineDoc } {
  if (item.status !== "草稿") return { ok: false, reason: "只有草稿可以送審（退回修改後會回到草稿再重送）。" };
  if (!item.code.trim()) return { ok: false, reason: "請先填寫編號。" };
  if (!item.name.trim()) return { ok: false, reason: "請先填寫文件名稱／主題。" };
  // 舊直審路徑（v2 模板）：維持 v2 白名單與五關，不隨新案預設 v3 更動。
  const templateCheck = validateTemplateSteps(templateSteps, "v2");
  if (!templateCheck.ok) return templateCheck;
  const steps = buildApprovalSteps(templateSteps, undefined, "v2");
  const next: GuidelineDoc = {
    ...item,
    status: "送審中",
    approvalSteps: steps,
    submittedBy: actor.id,
    submittedByName: actor.name,
    templateKey: templateKeyFor(item.category, item.subCategory),
    history: [
      ...item.history,
      historyEntry(actor, "送審", `依「${templateKeyFor(item.category, item.subCategory)}」模板，共 ${steps.length} 關`),
    ],
  };
  return { ok: true, reason: "", doc: next };
}

/**
 * 核准／退回一關（純函式，不寫庫）：
 * - 核准：記決定；全部關卡核准 → 狀態「正式」，制定日期未填時填今天（制定日期即生效日候選）。
 * - 退回：原因必填；整鏈重置為待審核、狀態回草稿，修改後重送（不限次數，T2 未定前先這樣）。
 */
export function decideApprovalStep(
  item: GuidelineDoc,
  index: number,
  actor: ApprovalActor,
  decision: "核准" | "退回",
  note: string,
  scope?: ApprovalScope,
): { ok: boolean; reason: string; doc?: GuidelineDoc } {
  const gate = canDecideStep(item, index, actor, scope);
  if (!gate.ok) return gate;
  if (decision === "退回" && !note.trim()) {
    return { ok: false, reason: "退回時必須填寫原因。" };
  }
  const now = new Date().toISOString();
  const steps = item.approvalSteps.map((step, idx) =>
    idx === index
      ? { ...step, decision, note: note.trim(), decidedBy: actor.name, decidedAt: now }
      : step,
  );
  if (decision === "退回") {
    const reset = steps.map((step) => {
      const { note: _note, decidedBy: _by, decidedAt: _at, ...rest } = step;
      return { ...rest, decision: "待審核" as const };
    });
    const next: GuidelineDoc = {
      ...item,
      status: "草稿",
      approvalSteps: reset,
      lastReturnReason: note.trim(),
      returnCount: item.returnCount + 1,
      history: [
        ...item.history,
        historyEntry(actor, `第 ${index + 1} 關退回修改`, note.trim()),
      ],
    };
    return { ok: true, reason: "", doc: next };
  }
  const allApproved = steps.every((step) => step.decision === "核准");
  // 第 3 期：修訂案全部核准才生效，版次自動升小版（抄指標 nextVersion
  // 的 vX.Y＋0.1 規則；版次大版／小版定義見 T4，仍未定案，先沿用此規則）。
  const isRevision = allApproved && !!item.revisionOfVersion;
  const approvedVersion = isRevision
    ? nextDocumentVersion(item.revisionOfVersion)
    : item.version;
  const next: GuidelineDoc = {
    ...item,
    approvalSteps: steps,
    ...(allApproved
      ? {
          status: "正式" as const,
          version: approvedVersion,
          revisionOfVersion: "",
          announceDate: item.announceDate || now.slice(0, 10),
        }
      : {}),
    history: [
      ...item.history,
      historyEntry(
        actor,
        allApproved
          ? isRevision
            ? `修訂核准，版次 ${item.revisionOfVersion} → ${approvedVersion}，列為正式文件`
            : "全部核准，列為正式文件"
          : `第 ${index + 1} 關核准`,
        note.trim(),
      ),
    ],
  };
  return { ok: true, reason: "", doc: next };
}

/** 具名指派一關的審查人（審查員等用；只在該關待審時可改）。 */
export function assignApprovalStepAssignee(
  item: GuidelineDoc,
  index: number,
  assigneeId: string,
  assigneeName: string,
  actor: { id: string; name: string },
): { ok: boolean; reason: string; doc?: GuidelineDoc } {
  const step = item.approvalSteps[index];
  if (!step) return { ok: false, reason: "無此關卡。" };
  if (step.decision !== "待審核") return { ok: false, reason: "此關卡已決定，不可再指派。" };
  if (!assigneeId.trim() || !assigneeName.trim()) {
    return { ok: false, reason: "請填寫指派對象的職編與姓名。" };
  }
  const steps = item.approvalSteps.map((row, idx) =>
    idx === index ? { ...row, assigneeId: assigneeId.trim(), assigneeName: assigneeName.trim() } : row,
  );
  const next: GuidelineDoc = {
    ...item,
    approvalSteps: steps,
    history: [
      ...item.history,
      historyEntry(actor, `第 ${index + 1} 關（${step.role}）指派 ${assigneeName.trim()}`, ""),
    ],
  };
  return { ok: true, reason: "", doc: next };
}


/* ------------------------------------------------------------------ */
/* 第 3 期：版本凍結（修訂送審附 diff、版本快照 append-only）          */
/* ------------------------------------------------------------------ */

/** 版次小版＋1（抄指標 nextVersion 的 vX.Y 規則；格式不符回 v1.1）。 */
export function nextDocumentVersion(version: string): string {
  const m = /^v(\d+)\.(\d+)$/.exec(version.trim());
  if (!m) return "v1.1";
  return `v${m[1]}.${Number(m[2]) + 1}`;
}

/**
 * 文件新舊 diff（欄位級，修訂送審時比對舊版快照全文產生）：
 * 編號／名稱／類別（含子類）／擬定單位／負責人／附件／修訂摘要。
 * 適用範圍已從基本資料移除顯示（2026-12-05），diff 不再比對該欄；
 * 子類已加回基本資料（2026-12-05），diff 恢復比對類別／子類；
 * 內容相同回空陣列；審查人看得到 diff 才准生效（頁面在送審時算出、
 * 存進 revisionDiff，內頁顯示）。
 */
export function diffGuidelineDoc(oldDoc: GuidelineDoc, newDoc: GuidelineDoc): string[] {
  const lines: string[] = [];
  const show = (label: string, oldValue: string, newValue: string) => {
    if (oldValue !== newValue) lines.push(`${label}：「${oldValue || "—"}」→「${newValue || "—"}」`);
  };
  show("編號", oldDoc.code, newDoc.code);
  show("名稱／主題", oldDoc.name, newDoc.name);
  show("類別", `${oldDoc.category}${oldDoc.subCategory ? `／${oldDoc.subCategory}` : ""}`, `${newDoc.category}${newDoc.subCategory ? `／${newDoc.subCategory}` : ""}`);
  show("擬定單位", oldDoc.ownerUnit, newDoc.ownerUnit);
  show("文件負責人", oldDoc.ownerName || oldDoc.ownerId, newDoc.ownerName || newDoc.ownerId);
  show("負責審核品管組", oldDoc.reviewGroupId, newDoc.reviewGroupId);
  show("負責審核工作小組", oldDoc.reviewWorkGroupId, newDoc.reviewWorkGroupId);
  const oldAttachments = oldDoc.attachments.join("、");
  const newAttachments = newDoc.attachments.join("、");
  if (oldAttachments !== newAttachments) lines.push(`附件：「${oldAttachments || "—"}」→「${newAttachments || "—"}」`);
  show("修訂摘要", oldDoc.revisionSummary, newDoc.revisionSummary);
  return lines;
}

/**
 * 發起修訂（純函式）：只有正式文件可修訂，修訂即回草稿、記下舊版版號，
 * 舊版全文以核准時寫入的版本快照為準（主檔改寫不影響快照）。
 * 送審中／草稿／廢止不可發起修訂。
 */
export function startRevision(
  item: GuidelineDoc,
  actor: { id: string; name: string },
): { ok: boolean; reason: string; doc?: GuidelineDoc } {
  if (item.status !== "正式") return { ok: false, reason: "只有正式文件可以發起修訂。" };
  if (item.revisionOfVersion) return { ok: false, reason: "此文件已有進行中的修訂案。" };
  const next: GuidelineDoc = {
    ...item,
    status: "草稿",
    revisionOfVersion: item.version,
    revisionDiff: [],
    approvalSteps: [],
    history: [
      ...item.history,
      historyEntry(actor, `發起修訂（舊版 ${item.version} 已封存快照）`, "修訂須重新送審，核准後才生效、版次自動升小版"),
    ],
  };
  return { ok: true, reason: "", doc: next };
}

/** 版本快照內容＝文件全文（主檔欄位全抄）＋快照註記；append-only，只新增不改舊版。 */
export function buildGuidelineDocVersionSnapshot(
  item: GuidelineDoc,
  note: string,
): Record<string, unknown> {
  return {
    version: item.version,
    code: item.code,
    name: item.name,
    category: item.category,
    subCategory: item.subCategory,
    ownerUnit: item.ownerUnit,
    ownerId: item.ownerId,
    ownerName: item.ownerName,
    announceDate: item.announceDate,
    lastRevisionDate: item.lastRevisionDate,
    lastReviewDate: item.lastReviewDate,
    nextReviewDate: item.nextReviewDate,
    status: item.status,
    scope: item.scope,
    scopeUnitCodes: item.scopeUnitCodes,
    attachments: item.attachments,
    revisionSummary: item.revisionSummary,
    relatedIndicatorIds: item.relatedIndicatorIds,
    reviewForm: item.reviewForm,
    approvalSteps: item.approvalSteps,
    templateKey: item.templateKey,
    revisionDiff: item.revisionDiff,
    notes: item.notes,
    note,
    createdBy: item.updatedBy || item.createdBy,
  };
}

/**
 * 寫入版本快照（核准列正式文件時呼叫；舊版保留、不覆寫）。
 * 規則層：firestore.rules 與 supabase/03-rls.sql 的 guidelineDocs
 * versions 子集合皆已放行（ganshi 類，比照 indicators versions）。
 * snapshotVersion（v1.89.30）：覆蓋前舊版快照的獨立鍵（例 v1.0__覆蓋前-20261206-102530），
 * 避免新內容快照覆蓋掉同版舊內容；未傳時用 item.version。
 */
export async function saveGuidelineDocVersionSnapshot(
  item: GuidelineDoc,
  note: string,
  actor: { id: string; name: string },
  snapshotVersion?: string,
): Promise<void> {
  const versionKey = snapshotVersion || item.version;
  await setDoc(
    doc(db(), DOCUMENTS_COLLECTION, item.id, "versions", versionKey),
    {
      ...buildGuidelineDocVersionSnapshot(item, note),
      createdAt: new Date().toISOString(),
    },
  );
  logAudit(db(), {
    actor: actor.id,
    actorName: actor.name,
    action: "寫入文件版本快照",
    targetType: "guidelineDocVersion",
    targetId: `${item.id}/${versionKey}`,
    detail: `${item.code}｜${item.name}｜${item.version}｜${note}`,
  });
}

/** 讀取舊版快照全文（修訂送審比對 diff 用；不存在回 null，不拋錯）。 */
export async function loadGuidelineDocVersionSnapshot(
  id: string,
  version: string,
): Promise<GuidelineDoc | null> {
  const snapshot = await getDoc(doc(db(), DOCUMENTS_COLLECTION, id, "versions", version));
  if (!snapshot.exists()) return null;
  return normalizeGuidelineDoc(id, snapshot.data());
}


/* ------------------------------------------------------------------ */
/* 第 4 期：定期修審（每年審閱／3 年修訂，T4 定案 2026-12-03）        */
/* ------------------------------------------------------------------ */

/**
 * 第 4 期規則（T4 定案原文）：
 * - 提醒提前多久、幾次：可設定（提醒天數／次數皆存 systemParams 的 review 設定）。
 * - 每年審閱由誰發起：系統自動派案（本機無後台排程／Functions，派案在文件管理
 *   頁載入時由系統自動執行一次，到期正式文件無進行中審閱案即建案；重複載入
 *   不重複建案。提醒管道為系統內清單，不發 LINE、不做即時通知）。
 * - 逾期催繳：可設定、手動發（不做自動升級；手動催繳按鈕只寫軌跡＋記次，
 *   未實際發通知；升級對象填在設定裡，催繳時顯示給催繳人看）。
 * - 非護理簽名兩種都留（見審查表，第 2 期已做）。
 * 版次與生效日、效期未定案：修訂到期以「修訂日期（無則制定日期）＋修訂間隔月數」
 * 算（NQMIS 三項 (b)：間隔可設定，預設 36 個月）；效期本身不寫死。
 * 每年審閱到期改以「審閱日期（無則制定日期）＋年度審閱間隔月數」重算
 * （v1.89.27，計畫 §5.3 建議 (a)），不再讀恆空的 nextReviewDate。
 * 提醒預設值已定案：到期前 30 天提醒 1 次，管理者可改。
 */
export const REVIEW_CASES_COLLECTION = "guidelineDocReviews";
export type ReviewCaseKind = "每年審閱" | "3年修訂";
export type ReviewCaseStatus = "待審閱" | "已發起" | "逾期" | "已完成";

/** 定期修審案（每份文件、每種修審各一案進行中；完成後下次到期再建新案）。 */
export interface DocumentReviewCase {
  id: string;
  docId: string;
  code: string;
  name: string;
  version: string;
  kind: ReviewCaseKind;
  dueDate: string;
  status: ReviewCaseStatus;
  assignedTo: string;
  assignedName: string;
  createdAt: string;
  remindCount: number;
  lastRemindedAt: string;
  manualRemindCount: number;
  escalatedTo: string;
  history: DocumentHistoryEntry[];
}

/** YYYY-MM-DD 字串；非法回空字串。 */
export function toISODate(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return "";
  const date = new Date(`${value.trim()}T00:00:00`);
  return Number.isNaN(date.getTime()) ? "" : value.trim();
}

/** 匯入用日期解析：實作已抽至 src/lib/dateParse.ts（v1.89.34，
 * 與指標匯入共用同一解析；此處 re-export 供既有呼叫端沿用）。
 */
export { parseImportDate } from "./dateParse";

/**
 * 寫入失敗原因白話翻譯（v1.89.26）：DataError 的 QA403 是 Supabase 觸發器擋下的
 * 權限拒絕（通常是角色名新舊不一致，見 supabase/03-rls.sql is_ganshi()），
 * 且依 dualStore 規則 DataError 不轉備援、該列確實未寫入；不要只貼原始
 * `supabase apply_ops 400 …`，補一句白話讓匯入者知道找誰、看哪裡。
 * 非 QA403 原樣回傳。
 */
export function describeWriteError(reason: string): string {
  if (/QA403/.test(reason)) {
    return `${reason}（Supabase 權限拒絕：你的角色在 Supabase 端未被認可，請管理員檢查 supabase/03-rls.sql 的角色名稱；該列未寫入）`;
  }
  return reason;
}

/** 日期加年（3 年修訂到期用；2 月 29 日順延至 2 月 28 日）。 */
export function addYearsToISODate(iso: string, years: number): string {
  const base = toISODate(iso);
  if (!base) return "";
  const [y, m, d] = base.split("-").map(Number);
  const date = new Date(y + years, m - 1, d);
  // 2/29 跨年順延：月份跑掉時退回當月最後一天。
  if (date.getMonth() !== m - 1) date.setDate(0);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/**
 * 日期加月（NQMIS 三項 (b)：修訂間隔月數可設定用；月底順延比照 addYearsToISODate，
 * 例 2024-01-31＋1 個月＝2024-02-29、2023-01-31＋1 個月＝2023-02-28）。
 */
export function addMonthsToISODate(iso: string, months: number): string {
  const base = toISODate(iso);
  if (!base) return "";
  const [y, m, d] = base.split("-").map(Number);
  const totalMonths = (y * 12 + (m - 1) + Math.floor(months));
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = totalMonths % 12;
  const lastDay = new Date(targetYear, targetMonth + 1, 0).getDate();
  const day = Math.min(d, lastDay);
  return `${targetYear}-${String(targetMonth + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** 到期日減今天的天數（負數＝已逾期；日期非法回 null）。 */
export function daysToDue(todayISO: string, dueISO: string): number | null {
  const today = toISODate(todayISO);
  const due = toISODate(dueISO);
  if (!today || !due) return null;
  const msPerDay = 24 * 60 * 60 * 1000;
  return Math.round(
    (new Date(`${due}T00:00:00`).getTime() - new Date(`${today}T00:00:00`).getTime()) / msPerDay,
  );
}

/**
 * 某份文件的兩種到期日（v1.89.27，計畫 §5.3 建議 (a)）：
 * - 每年審閱＝審閱日期（無則制定日期）＋年度審閱間隔月數，不再讀恆空的
 *   nextReviewDate（該欄已從表單／範本隱藏，新文件恆空、每年審閱永遠
 *   「未排定」的斷裂已修復；舊 nextReviewDate 值不再作為到期日來源）。
 * - 修訂＝修訂日期（無則制定日期）＋修訂間隔月數（設定 revisionIntervalMonths，預設 36）。
 * 未傳設定時用預設值（12／36 個月）。
 */
export function reviewDueDates(
  doc: GuidelineDoc,
  settings: DocumentReviewSettings = DEFAULT_DOCUMENT_REVIEW_SETTINGS,
): { annualDue: string; revisionDue: string } {
  return {
    annualDue: addMonthsToISODate(
      doc.lastReviewDate || doc.announceDate,
      settings.annualReviewMonths,
    ),
    revisionDue: addMonthsToISODate(
      doc.lastRevisionDate || doc.announceDate,
      settings.revisionIntervalMonths,
    ),
  };
}

export type ReviewDueState = "未排定" | "正常" | "即將到期" | "逾期";

/** 單一到期日的狀態：逾期／到期前提醒天數內為即將到期／其餘正常／無日期為未排定。 */
export function reviewDueState(
  dueISO: string,
  todayISO: string,
  remindDaysBefore: number[],
): ReviewDueState {
  const days = daysToDue(todayISO, dueISO);
  if (days === null) return "未排定";
  if (days < 0) return "逾期";
  const window = remindDaysBefore.length > 0 ? Math.max(...remindDaysBefore) : 30;
  return days <= window ? "即將到期" : "正常";
}

/** 某份文件的兩種修審狀態（查到期清單用）。 */
export function reviewDueStatus(
  doc: GuidelineDoc,
  todayISO: string,
  settings: DocumentReviewSettings,
): { annual: ReviewDueState; revision: ReviewDueState; annualDays: number | null; revisionDays: number | null } {
  const { annualDue, revisionDue } = reviewDueDates(doc, settings);
  return {
    annual: reviewDueState(annualDue, todayISO, settings.remindDaysBefore),
    revision: reviewDueState(revisionDue, todayISO, settings.remindDaysBefore),
    annualDays: daysToDue(todayISO, annualDue),
    revisionDays: daysToDue(todayISO, revisionDue),
  };
}

/**
 * 審閱期限月（v4，Q5 B／Q12）：審閱只在審閱期限月才能發起。
 * - 期限月＝上次審閱日（無則制定／公告日）＋年度審閱間隔月數（預設 12 個月）
 *   所在的年月；整個月開放（該月任何一天皆可審閱，逾期後亦可）。
 * - 從未審閱過的新文件／指標也要等到期限月（基準日為制定／公告日，
 *   不是「未審閱過即可隨時審閱」）。
 * - 發起新增、修訂、廢止隨時可做，不受期限月限制（本函式只擋「審閱」）。
 * - 期限月到期自動派案保留（Q12）：autoAssignReviewCases／shouldAutoAssign
 *   不動，仍在到期（即將到期／逾期）時自動派案；本函式只管手動發起審閱的閘門。
 * 基準日皆無時回 allowed=false（無法推算期限月，不擅自放行）。
 * 例：上次 2026/10，下次 2027/10，2027/10 整月開放。
 */
export function isReviewMonthOpen(
  target: { lastReviewDate: string; announceDate?: string; createdDate?: string },
  settings: DocumentReviewSettings = DEFAULT_DOCUMENT_REVIEW_SETTINGS,
  todayISO: string = todayLocalISODate(),
): { allowed: boolean; reason: string; dueMonth: string; baseDate: string } {
  const base = (target.lastReviewDate || target.announceDate || target.createdDate || "").trim();
  if (!base) {
    return { allowed: false, reason: "尚無審閱基準日（審閱日／制定日皆未填），無法推算審閱期限月。", dueMonth: "", baseDate: "" };
  }
  const due = addMonthsToISODate(base, settings.annualReviewMonths);
  const dueMonth = due.slice(0, 7);
  const todayMonth = (todayISO || "").slice(0, 7);
  if (!dueMonth || !todayMonth) {
    return { allowed: false, reason: "日期格式無法判讀，請確認審閱日／制定日格式為 YYYY-MM-DD。", dueMonth, baseDate: base };
  }
  if (todayMonth >= dueMonth) {
    return { allowed: true, reason: "", dueMonth, baseDate: base };
  }
  return {
    allowed: false,
    reason: `尚未到審閱期限月（下次審閱月 ${dueMonth.replace("-", "/")}，該月整月開放審閱）。`,
    dueMonth,
    baseDate: base,
  };
}

/**
 * 文件↔指標對應（v4，Q6 A）：對應關係存在文件主檔 relatedIndicatorIds
 * （指標 id 陣列；與刪除／廢止擋下的「仍有指標引用」同一欄位）。
 * 勾選「需要修改對應護理指標」時，只提醒對應指標的負責人，基本文件有修訂。
 * 注意：對應建立不回寫指標主檔子類；申請時另選的結構／過程／結果類
 * 亦不回寫主檔子類（見 reviewCases 申請時選擇欄位），只記在案內。
 */
export interface LinkedIndicatorRef {
  id: string;
  code: string;
  name: string;
  /** 負責人職編（指標 owners）。 */
  ownerIds: string[];
  /** 負責人姓名（呼叫端以職編反查後填入；無名單時為空陣列）。 */
  ownerNames: string[];
}

/** 文件對應指標：只取 relatedIndicatorIds 內、且在指標清單找得到的項目。 */
export function linkedIndicatorsForDoc(
  doc: { relatedIndicatorIds?: string[] },
  indicators: { id: string; code: string; name: string; owners?: string[]; ownerNames?: string[] }[],
): LinkedIndicatorRef[] {
  const wanted = new Set((doc.relatedIndicatorIds ?? []).map((id) => id.trim()).filter(Boolean));
  return indicators
    .filter((item) => wanted.has(item.id))
    .map((item) => ({
      id: item.id,
      code: item.code,
      name: item.name,
      ownerIds: [...(item.owners ?? [])],
      ownerNames: [...(item.ownerNames ?? [])],
    }));
}

/** 設定／更換文件對應指標（去重、去空白；不動其他欄位）。 */
export function linkDocToIndicators<T extends { relatedIndicatorIds: string[] }>(
  doc: T,
  indicatorIds: string[],
): T {
  const next = [...new Set(indicatorIds.map((id) => id.trim()).filter(Boolean))];
  return { ...doc, relatedIndicatorIds: next };
}

/**
 * 對應指標關鍵字搜尋（v1.89.69，問題 1）：
 * 修訂提案 Modal 原本開表單即全量載入 indicators（853 筆）逐支渲染成 radio，
 * 幾百隻指標名稱一次展開。改為可搜尋單選：依編號／名稱關鍵字過濾，
 * 未輸入關鍵字不回傳任何指標（呼叫端不渲染名稱）；結果上限
 * LINKED_INDICATOR_SEARCH_LIMIT 筆，超過時 truncated＝true，呼叫端提示縮小關鍵字。
 * 純函式；資料來源由呼叫端延遲載入（只在勾選且有關鍵字時才取）。
 */
export const LINKED_INDICATOR_SEARCH_LIMIT = 20;

export function filterIndicatorsByKeyword(
  indicators: { id: string; code: string; name: string; owners?: string[] }[],
  keyword: string,
  limit: number = LINKED_INDICATOR_SEARCH_LIMIT,
): {
  results: { id: string; code: string; name: string; owners: string[] }[];
  truncated: boolean;
} {
  const needle = keyword.trim().toLowerCase();
  if (!needle) return { results: [], truncated: false };
  const matched = indicators.filter(
    (item) =>
      item.code.toLowerCase().includes(needle) || item.name.toLowerCase().includes(needle),
  );
  return {
    results: matched
      .slice(0, limit)
      .map((item) => ({
        id: item.id,
        code: item.code,
        name: item.name,
        owners: [...(item.owners ?? [])],
      })),
    truncated: matched.length > limit,
  };
}

/**
 * 文件對應指標上限（v1.89.61，Q1 B／Q2 B）：一份文件最多對應 2 支指標。
 * 修訂提案時單選（一次只改一支，見 resolveRevisionLinkedIndicatorIds）；
 * 對應設定頁可建 1–2 支，超過要擋下（見 validateLinkedIndicatorIds）。
 * 底層仍是 relatedIndicatorIds: string[] 陣列，不改模型，預留日後擴充。
 */
export const MAX_DOC_LINKED_INDICATORS = 2;

/** 對應指標清單檢核（去重、去空白後計數；超過上限擋下並說明，不靜默截斷）。 */
export function validateLinkedIndicatorIds(indicatorIds: string[]): {
  ok: boolean;
  reason: string;
} {
  const next = [...new Set(indicatorIds.map((id) => id.trim()).filter(Boolean))];
  if (next.length > MAX_DOC_LINKED_INDICATORS) {
    return {
      ok: false,
      reason: `對應指標最多 ${MAX_DOC_LINKED_INDICATORS} 支（現選 ${next.length} 支），請先取消多餘的再儲存。`,
    };
  }
  return { ok: true, reason: "" };
}

/**
 * 修訂提案的對應指標單選解析（v1.89.61，Q1 B）：
 * - 文件已有 2 支對應（由對應設定頁建的）：整組原樣保留、修訂提案不可再加，
 *   UI 以唯讀顯示兩支（見 DocumentsPage 修訂 Modal）。
 * - 未滿 2 支：單選一支（selectedId 為空＝不對應），回傳 0 或 1 支。
 */
export function resolveRevisionLinkedIndicatorIds(
  existingIds: string[],
  selectedId: string,
): string[] {
  const existing = [...new Set(existingIds.map((id) => id.trim()).filter(Boolean))];
  if (existing.length >= MAX_DOC_LINKED_INDICATORS) {
    return existing.slice(0, MAX_DOC_LINKED_INDICATORS);
  }
  const selected = selectedId.trim();
  return selected ? [selected] : [];
}

/** 反查：對應到某支指標的全部文件（讀各文件的 relatedIndicatorIds，不另建對應表）。 */
export function linkedDocsForIndicator<T extends { relatedIndicatorIds?: string[] }>(
  docs: T[],
  indicatorId: string,
): T[] {
  const wanted = indicatorId.trim();
  if (!wanted) return [];
  return docs.filter((item) => (item.relatedIndicatorIds ?? []).includes(wanted));
}

/**
 * 對應指標負責人提醒對象（Q6 A）：勾選需要修改對應護理指標時，
 * 提醒對象＝對應指標的負責人（去重）；無對應指標時回空陣列
 * （不提醒任何人，但修訂本身仍可送出）。
 */
export function linkedIndicatorReminderTargets(
  doc: { relatedIndicatorIds?: string[] },
  indicators: { id: string; code: string; name: string; owners?: string[]; ownerNames?: string[] }[],
): { indicatorId: string; indicatorCode: string; indicatorName: string; ownerIds: string[]; ownerNames: string[] }[] {
  return linkedIndicatorsForDoc(doc, indicators).map((item) => ({
    indicatorId: item.id,
    indicatorCode: item.code,
    indicatorName: item.name,
    ownerIds: item.ownerIds,
    ownerNames: item.ownerNames,
  }));
}

/** 對應指標提醒通知的集合名（App.tsx 鈴鐺讀端；寫入端見下方）。 */
export const LINKED_INDICATOR_NOTIFICATIONS_COLLECTION = "notifications";
/** 對應指標提醒通知的 type（規則層白名單只放行此 type，見 firestore.rules／supabase/03-rls.sql）。 */
export const LINKED_INDICATOR_REMINDER_NOTIFICATION_TYPE = "linked-indicator-reminder";

/**
 * 對應指標提醒通知內容（v1.89.61，Q6 B；做法 A：送出當下寫入 notifications，純函式）。
 * - 同一負責人對多支指標只發一筆通知（去重）：notification 以負責人為單位，
 *   message 內列出該負責人的全部對應指標編號；提醒紀錄則以（指標 × 負責人）
 *   為單位，同一負責人的多筆紀錄共用同一個 notificationId。
 * - 無對應指標、或對應指標皆無負責人時回空陣列（呼叫端不寫任何通知、不擋送出）。
 */
export function buildLinkedIndicatorNotificationPayloads(args: {
  reviewCaseId: string;
  docId: string;
  docCode: string;
  docName: string;
  targets: { indicatorId: string; indicatorCode: string; indicatorName: string; ownerIds: string[]; ownerNames: string[] }[];
  createdBy: string;
}): {
  notifications: { notificationId: string; userId: string; ownerName: string; indicatorIds: string[]; indicatorCodes: string[]; title: string; message: string }[];
  reminders: LinkedIndicatorReminder[];
} {
  const now = new Date().toISOString();
  const byOwner = new Map<string, { ownerName: string; indicatorIds: string[]; indicatorCodes: string[] }>();
  const reminders: LinkedIndicatorReminder[] = [];
  const seenPairs = new Set<string>();
  for (const target of args.targets) {
    target.ownerIds.forEach((ownerStaffId, index) => {
      const ownerId = ownerStaffId.trim();
      if (!ownerId) return;
      const pairKey = `${target.indicatorId}｜${ownerId}`;
      if (seenPairs.has(pairKey)) return;
      seenPairs.add(pairKey);
      const ownerName = (target.ownerNames[index] ?? "").trim() || ownerId;
      const slot = byOwner.get(ownerId) ?? { ownerName, indicatorIds: [], indicatorCodes: [] };
      if (!slot.indicatorIds.includes(target.indicatorId)) {
        slot.indicatorIds.push(target.indicatorId);
        slot.indicatorCodes.push(target.indicatorCode);
      }
      if (!slot.ownerName || slot.ownerName === ownerId) slot.ownerName = ownerName;
      byOwner.set(ownerId, slot);
      reminders.push({
        reviewCaseId: args.reviewCaseId,
        docId: args.docId,
        docCode: args.docCode,
        indicatorId: target.indicatorId,
        indicatorCode: target.indicatorCode,
        indicatorName: target.indicatorName,
        ownerStaffId: ownerId,
        ownerName,
        notificationId: "",
        createdBy: args.createdBy,
        createdAt: now,
      });
    });
  }
  const notifications = [...byOwner.entries()].map(([userId, slot]) => {
    const notificationId = `notif-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    for (const reminder of reminders) {
      if (reminder.ownerStaffId === userId) reminder.notificationId = notificationId;
    }
    return {
      notificationId,
      userId,
      ownerName: slot.ownerName,
      indicatorIds: slot.indicatorIds,
      indicatorCodes: slot.indicatorCodes,
      title: "對應指標需配合修訂",
      message: `文件 ${args.docCode}「${args.docName}」已提出修訂，需修改對應護理指標 ${slot.indicatorCodes.join("、")}，請留意。`,
    };
  });
  return { notifications, reminders };
}

/**
 * 對應指標負責人提醒寫入（v1.89.61，Q6 B；做法 A＋B 併用）。
 * 送出修訂當下由提出人前端寫入：每位負責人一筆 notifications 文件
 * （type 為 linked-indicator-reminder，欄位白名單見 firestore.rules），
 * 成功者才產生案件內嵌提醒紀錄（做法 B）回傳給呼叫端寫回案件。
 * - 寫入失敗不拋錯、不擋送出：逐筆 try／catch，失敗的負責人不產生提醒紀錄，
 *   並以稽核（fire-and-forget）留下可追蹤的失敗紀錄；回傳 failures 供呼叫端記錄。
 * - 提醒紀錄只認成功寫入者：失敗者的紀錄不在回傳內，案件詳情「已提醒」
 *   不會把失敗者算進去（見 MyReviewPage）。
 */
export async function createLinkedIndicatorReminders(args: {
  reviewCaseId: string;
  docId: string;
  docCode: string;
  docName: string;
  targets: { indicatorId: string; indicatorCode: string; indicatorName: string; ownerIds: string[]; ownerNames: string[] }[];
  createdBy: string;
  createdByName: string;
}): Promise<{
  records: LinkedIndicatorReminder[];
  notifiedStaffIds: string[];
  failures: { ownerStaffId: string; ownerName: string; reason: string }[];
}> {
  const { notifications, reminders } = buildLinkedIndicatorNotificationPayloads(args);
  const records: LinkedIndicatorReminder[] = [];
  const notifiedStaffIds: string[] = [];
  const failures: { ownerStaffId: string; ownerName: string; reason: string }[] = [];
  for (const item of notifications) {
    try {
      await setDoc(doc(getFirebaseDb(), LINKED_INDICATOR_NOTIFICATIONS_COLLECTION, item.notificationId), {
        userId: item.userId,
        title: item.title,
        message: item.message,
        read: false,
        createdAt: serverTimestamp(),
        type: LINKED_INDICATOR_REMINDER_NOTIFICATION_TYPE,
        reviewCaseId: args.reviewCaseId,
        indicatorId: item.indicatorIds[0] ?? "",
        docId: args.docId,
        createdBy: args.createdBy,
      });
      notifiedStaffIds.push(item.userId);
      for (const reminder of reminders) {
        if (reminder.ownerStaffId === item.userId) records.push(reminder);
      }
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : "寫入失敗";
      failures.push({ ownerStaffId: item.userId, ownerName: item.ownerName, reason });
    }
  }
  if (failures.length > 0) {
    // 失敗不擋送出，但必須留下可追蹤的稽核（logAudit 本身 fire-and-forget）。
    logAudit(getFirebaseDb(), {
      actor: args.createdBy,
      actorName: args.createdByName,
      action: "建立對應指標提醒失敗",
      targetType: "reviewCase",
      targetId: args.reviewCaseId,
      detail: `${args.docCode}｜${failures.map((f) => `${f.ownerStaffId}（${f.reason.slice(0, 40)}）`).join("、")}`,
    });
  }
  return { records, notifiedStaffIds, failures };
}

/** 到期清單：只列正式文件，且每年審閱或 3 年修訂任一為即將到期／逾期者。 */
export function dueReviewDocs(
  docs: GuidelineDoc[],
  todayISO: string,
  settings: DocumentReviewSettings,
): { doc: GuidelineDoc; annual: ReviewDueState; revision: ReviewDueState; annualDays: number | null; revisionDays: number | null }[] {
  return docs
    .filter((item) => item.status === "正式")
    .map((item) => ({ doc: item, ...reviewDueStatus(item, todayISO, settings) }))
    .filter((row) => row.annual === "即將到期" || row.annual === "逾期" || row.revision === "即將到期" || row.revision === "逾期")
    .sort((a, b) => {
      const aDays = Math.min(a.annualDays ?? 9999, a.revisionDays ?? 9999);
      const bDays = Math.min(b.annualDays ?? 9999, b.revisionDays ?? 9999);
      return aDays - bDays;
    });
}

export function newReviewCaseId(): string {
  return `grc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/* ------------------------------------------------------------------ */
/* 清單「修審排程」／「狀態」／「備註」顯示（2026-12-05 UI 改動）     */
/* ------------------------------------------------------------------ */

/** 本地當天日期（YYYY-MM-DD；備註勾選時自動帶入）。 */
export function todayLocalISODate(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

/**
 * 修審排程推估（Excel 公式翻譯，純函式；只看修訂日期的年份）：
 * 設 Y＝修訂日期年份；nowTime＝YEAR(TODAY())＋(MONTH(TODAY())－1)/12；
 * D＝nowTime－Y。
 * D>=4 → 今年10月必須完成修訂；D>=3+7/12 → Y+3年必須修訂（示意圖此段不加「預設」）；
 * D>=2+7/12 → 預設Y+2年審閱，Y+3年須修訂；D>=1+7/12 → 預設Y+1–Y+2年審閱；
 * D>=7/12 → 預設Y+1年審閱；其餘或修訂日期缺失／無效 → 空白（不報錯）。
 * 「預設」前綴只在後三段（示意圖寫法；2026-12-06 曾定案中間三段加預設，示意圖為準已修正）。
 * 注意：與第 4 期 reviewDueDates（修訂到期＝修訂日期＋修訂間隔月數）
 * 是兩套並存的推估，本欄只做顯示，不取代現行到期清單與自動派案。
 * 修訂日期缺失時以 fallbackDate（文件：制定日期；指標：制定日期）為準，
 * 與逾期統計（修訂日期無則制定日期＋36 個月）同一口徑（v1.89.34）；
 * 兩者皆無回空白（不報錯）。
 */
type ReviewScheduleBand = "overdue" | "mustRevise" | "reviewRevise" | "review2y" | "review1y" | "none";
function reviewScheduleBand(base: string, now: Date = new Date()): ReviewScheduleBand {
  if (!base) return "none";
  const y = Number(base.slice(0, 4));
  const d = now.getFullYear() + now.getMonth() / 12 - y;
  if (d >= 4) return "overdue";
  if (d >= 3 + 7 / 12) return "mustRevise";
  if (d >= 2 + 7 / 12) return "reviewRevise";
  if (d >= 1 + 7 / 12) return "review2y";
  if (d >= 7 / 12) return "review1y";
  return "none";
}

/** 修訂日期（無則 fallbackDate）正規化；兩者皆無回空字串。 */
function reviewScheduleBaseDate(lastRevisionDate: string, fallbackDate = ""): string {
  return toISODate(lastRevisionDate) || toISODate(fallbackDate);
}

/** 第二參數相容舊呼叫：傳 Date 時視為 now（v1.89.20／v1.89.27 測試沿用舊形式
 * reviewScheduleText(date, now)；新呼叫為 (date, fallbackDate, now)）。 */
function normalizeScheduleArgs(
  fallbackDate: string | Date,
  now: Date,
): { fallback: string; now: Date } {
  if (fallbackDate instanceof Date) return { fallback: "", now: fallbackDate };
  return { fallback: fallbackDate, now };
}

export function reviewScheduleText(
  lastRevisionDate: string,
  fallbackDate: string | Date = "",
  now: Date = new Date(),
): string {
  const args = normalizeScheduleArgs(fallbackDate, now);
  const base = reviewScheduleBaseDate(lastRevisionDate, args.fallback);
  if (!base) return "";
  const y = Number(base.slice(0, 4));
  const currentYear = args.now.getFullYear();
  switch (reviewScheduleBand(base, args.now)) {
    case "overdue": return `${currentYear}年10月必須完成修訂`;
    case "mustRevise": return `${y + 3}年必須修訂`;
    case "reviewRevise": return `預設${y + 2}年審閱，${y + 3}年須修訂`;
    case "review2y": return `預設${y + 1}-${y + 2}年審閱`;
    case "review1y": return `預設${y + 1}年審閱`;
    default: return "";
  }
}

/** 修審排程顏色 class（與 reviewScheduleText 同一段位判斷；無文字時回空字串）：
 * overdue → 粉紅底紅字；mustRevise → 紅字；reviewRevise → 橘色；
 * review2y → 藍色；review1y → 綠色。樣式見 src/styles/shared-components.css。 */
export function reviewScheduleClass(
  lastRevisionDate: string,
  fallbackDate: string | Date = "",
  now: Date = new Date(),
): string {
  const args = normalizeScheduleArgs(fallbackDate, now);
  const base = reviewScheduleBaseDate(lastRevisionDate, args.fallback);
  switch (reviewScheduleBand(base, args.now)) {
    case "overdue": return "doc-schedule-overdue";
    case "mustRevise": return "doc-schedule-must-revise";
    case "reviewRevise": return "doc-schedule-review-revise";
    case "review2y": return "doc-schedule-review-2y";
    case "review1y": return "doc-schedule-review-1y";
    default: return "";
  }
}

/**
 * 清單「狀態」顯示（純函式）：
 * - 送審中 →「送審中：待OOO確認」，OOO＝目前待審關卡的具名指派者，
 *   未具名指派時以關卡角色代之（姓名沿用 maskName 遮罩）；
 *   審查表案進行中時（caseSteps 有傳），以案內關卡為準——文件主檔的
 *   approvalSteps 在審查表流程不寫關卡，須用案內步驟才找得到待審者；
 * - 全部關卡核准、狀態正式、但制定日期未填 →「送審完成，待公告」
 *   （正常流程最終核准時會自動填制定日期為當天，此狀態主要出現在
 *   匯入／舊資料的正式文件）；
 * - 其餘（草稿／廢止／正式且制定日期已填）→「--」。
 */
export function documentReviewStatusText(item: GuidelineDoc, caseSteps?: DocumentApprovalStep[]): string {
  if (item.status === "送審中") {
    const steps = caseSteps ?? item.approvalSteps;
    const index = steps.findIndex((step) => step.decision === "待審核");
    if (index < 0) return "送審中";
    const step = steps[index];
    // 具名指派者顯示遮罩姓名；未具名指派時顯示關卡角色（角色不是人名，不遮罩）。
    const name = step.assigneeName?.trim();
    return name ? `送審中：待${maskName(name)}確認` : `送審中：待${step.role}確認`;
  }
  if (item.status === "正式" && !item.announceDate.trim()) return "送審完成，待公告";
  return "--";
}

/** 統計卡「逾期未完成」定義一（2026-12-06 定案，與到期清單同一來源）：
 * reviewDueDates 修訂到期日（修訂日期＋修訂間隔月數，無則制定日期＋間隔）
 * ＜ 今天，且狀態為正式。 */
export function isDocRevisionOverdue(
  item: GuidelineDoc,
  todayISO: string,
  settings: DocumentReviewSettings | DocumentApprovalSettings = DEFAULT_DOCUMENT_REVIEW_SETTINGS,
): boolean {
  if (item.status !== "正式") return false;
  const effective = isApprovalSettings(settings) ? reviewSettingsForDoc(settings, item) : settings;
  const { revisionDue } = reviewDueDates(item, effective);
  return !!revisionDue && revisionDue < todayISO;
}

/** 文件管理統計卡計數（純函式）：總數／新增（嚴格版 status === 草稿）／
 * 送審中（status === 送審中）／逾期未完成（定義一，見 isDocRevisionOverdue）。
 * 呼叫端傳入的列應已先以「其他篩選條件」（年份／類別／子類／品管組／關鍵字）
 * 過濾，但不含狀態／逾期條件本身（避免點卡後數字歸零的邏輯矛盾）。 */
export function countDocStats(
  rows: GuidelineDoc[],
  todayISO: string,
  settings: DocumentReviewSettings | DocumentApprovalSettings = DEFAULT_DOCUMENT_REVIEW_SETTINGS,
): { total: number; draft: number; inReview: number; overdue: number } {
  return {
    total: rows.length,
    draft: rows.filter((item) => item.status === "草稿").length,
    inReview: rows.filter((item) => item.status === "送審中").length,
    overdue: rows.filter((item) => isDocRevisionOverdue(item, todayISO, settings)).length,
  };
}

/** 工讀生工作內容備註：上傳 KM／上傳網頁各一組勾選＋日期，存入文件主檔。 */
export interface DocumentWorkNotes {
  uploadKm: boolean;
  uploadKmDate: string;
  uploadWeb: boolean;
  uploadWebDate: string;
}

export function emptyWorkNotes(): DocumentWorkNotes {
  return { uploadKm: false, uploadKmDate: "", uploadWeb: false, uploadWebDate: "" };
}

export function normalizeWorkNotes(raw: unknown): DocumentWorkNotes {
  const base = emptyWorkNotes();
  if (!raw || typeof raw !== "object") return base;
  const data = raw as Record<string, unknown>;
  return {
    uploadKm: data.uploadKm === true,
    uploadKmDate: toISODate(typeof data.uploadKmDate === "string" ? data.uploadKmDate : ""),
    uploadWeb: data.uploadWeb === true,
    uploadWebDate: toISODate(typeof data.uploadWebDate === "string" ? data.uploadWebDate : ""),
  };
}

/** 備註唯讀摘要（內頁顯示用）：例「上傳KM：2026-12-05；上傳網頁：未上傳」。 */
export function formatWorkNotes(notes: DocumentWorkNotes): string {
  const km = notes.uploadKm ? `上傳KM：${notes.uploadKmDate || "已勾選（未填日期）"}` : "上傳KM：未上傳";
  const web = notes.uploadWeb ? `上傳網頁：${notes.uploadWebDate || "已勾選（未填日期）"}` : "上傳網頁：未上傳";
  return `${km}；${web}`;
}

/** 多筆文字備註（v1.89.27，計畫 §8.2 方案 A）：可新增多筆、歷史保留；
 * 清單只顯示最後一筆（過長省略＋懸停全文），歷史在備註 Modal 內看。
 * 舊 workNotes 四欄（上傳 KM／網頁）保留不刪，內頁仍顯示上傳摘要。 */
export interface DocumentNote {
  id: string;
  text: string;
  authorId: string;
  authorName: string;
  createdAt: string;
}

export function newDocNoteId(): string {
  return `dn-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function normalizeDocNotes(raw: unknown): DocumentNote[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => !!item && typeof item === "object")
    .map((row) => ({
      id: asString(row.id),
      text: asString(row.text),
      authorId: asString(row.authorId),
      authorName: asString(row.authorName),
      createdAt: asString(row.createdAt),
    }))
    .filter((note) => note.text !== "");
}

/** 最後一筆備註（清單顯示用；無備註回 null）。 */
export function lastDocNote(item: GuidelineDoc): DocumentNote | null {
  const notes = item.notes ?? [];
  return notes.length > 0 ? notes[notes.length - 1] : null;
}

/** 清單備註格摘要：只顯示最後一筆文字，無備註顯示「—」。 */
export function docNoteSummary(item: GuidelineDoc): string {
  const last = lastDocNote(item);
  return last ? last.text : "—";
}

/** 新增一筆備註（純函式）：附加到陣列尾端，歷史不覆寫；空白不新增。 */
export function addDocNote(
  item: GuidelineDoc,
  text: string,
  actor: { id: string; name: string },
): { ok: boolean; reason: string; doc?: GuidelineDoc } {
  if (!text.trim()) return { ok: false, reason: "請填寫備註內容。" };
  const note: DocumentNote = {
    id: newDocNoteId(),
    text: text.trim(),
    authorId: actor.id,
    authorName: actor.name,
    createdAt: new Date().toISOString(),
  };
  return { ok: true, reason: "", doc: { ...item, notes: [...(item.notes ?? []), note] } };
}

/** 建審閱案（純函式）：派給文件負責人；已逾期者狀態直接記「逾期」。 */
export function buildReviewCase(
  doc: GuidelineDoc,
  kind: ReviewCaseKind,
  dueDate: string,
  actor: { id: string; name: string },
  todayISO: string,
): DocumentReviewCase {
  const overdue = (daysToDue(todayISO, dueDate) ?? 0) < 0;
  return {
    id: newReviewCaseId(),
    docId: doc.id,
    code: doc.code,
    name: doc.name,
    version: doc.version,
    kind,
    dueDate: toISODate(dueDate),
    status: overdue ? "逾期" : "待審閱",
    assignedTo: doc.ownerId,
    assignedName: doc.ownerName,
    createdAt: new Date().toISOString(),
    remindCount: 0,
    lastRemindedAt: "",
    manualRemindCount: 0,
    escalatedTo: "",
    history: [historyEntry(actor, `系統自動派案（${kind}，到期日 ${toISODate(dueDate) || "未排定"}）`, `派給文件負責人 ${doc.ownerName || doc.ownerId || "未指派"}`)],
  };
}

/** 是否須自動派案：正式文件、到期（即將到期／逾期）、且同種修審無進行中案件。
 * settings 可傳全域 DocumentReviewSettings（舊呼叫）或整份
 * DocumentApprovalSettings（v1.89.50：每類別修審提醒驅動，到期日依該文件
 * 類別的修訂／審閱間隔算）。 */
export function shouldAutoAssign(
  doc: GuidelineDoc,
  kind: ReviewCaseKind,
  openCases: DocumentReviewCase[],
  todayISO: string,
  settings: DocumentReviewSettings | DocumentApprovalSettings,
): boolean {
  if (doc.status !== "正式") return false;
  const effective = isApprovalSettings(settings) ? reviewSettingsForDoc(settings, doc) : settings;
  const { annualDue, revisionDue } = reviewDueDates(doc, effective);
  const due = kind === "每年審閱" ? annualDue : revisionDue;
  const state = reviewDueState(due, todayISO, effective.remindDaysBefore);
  if (state !== "即將到期" && state !== "逾期") return false;
  return !openCases.some(
    (item) => item.docId === doc.id && item.kind === kind && item.status !== "已完成",
  );
}

/** 傳入值是否為整份 DocumentApprovalSettings（有 reviewReminders／templates 欄位）。 */
function isApprovalSettings(
  value: DocumentReviewSettings | DocumentApprovalSettings,
): value is DocumentApprovalSettings {
  return (
    value !== null &&
    typeof value === "object" &&
    ("reviewReminders" in value || "templates" in value)
  );
}

/** 系統自動派案（純函式）：到期正式文件各建缺少的審閱案；已有進行中案件者不重複建。 */
export function autoAssignReviewCases(
  docs: GuidelineDoc[],
  openCases: DocumentReviewCase[],
  actor: { id: string; name: string },
  todayISO: string,
  settings: DocumentReviewSettings | DocumentApprovalSettings,
): DocumentReviewCase[] {
  const created: DocumentReviewCase[] = [];
  const pool = [...openCases];
  for (const doc of docs) {
    const effective = isApprovalSettings(settings) ? reviewSettingsForDoc(settings, doc) : settings;
    const { annualDue, revisionDue } = reviewDueDates(doc, effective);
    const kinds: { kind: ReviewCaseKind; due: string }[] = [
      { kind: "每年審閱", due: annualDue },
      { kind: "3年修訂", due: revisionDue },
    ];
    for (const { kind, due } of kinds) {
      if (!due) continue;
      if (!shouldAutoAssign(doc, kind, pool, todayISO, settings)) continue;
      const next = buildReviewCase(doc, kind, due, actor, todayISO);
      created.push(next);
      pool.push(next);
    }
  }
  return created;
}

/** 逾期催繳（手動發，T4 定案）：只記軌跡＋記次、寫升級對象，不實際發通知、不自動升級。 */
export function manualRemindReviewCase(
  item: DocumentReviewCase,
  actor: { id: string; name: string },
  escalateRole = "",
): DocumentReviewCase {
  return {
    ...item,
    manualRemindCount: item.manualRemindCount + 1,
    lastRemindedAt: new Date().toISOString().slice(0, 10),
    escalatedTo: escalateRole.trim() || item.escalatedTo,
    history: [
      ...item.history,
      historyEntry(
        actor,
        "手動發逾期催繳",
        escalateRole.trim()
          ? `催繳對象升級至「${escalateRole.trim()}」（手動發，未自動升級）`
          : "催繳文件負責人（手動發，未實際發通知，只記軌跡）",
      ),
    ],
  };
}

/** 審閱案完成（純函式）：狀態改已完成，記軌跡；完成不改文件本身，文件修訂／審閱另走審核流程。 */
export function completeReviewCase(
  item: DocumentReviewCase,
  actor: { id: string; name: string },
  note = "",
): DocumentReviewCase {
  return {
    ...item,
    status: "已完成",
    history: [...item.history, historyEntry(actor, "審閱案完成", note)],
  };
}

/** 依到期日刷新逾期狀態（純函式）：待審閱／已發起且已過期者改記「逾期」。 */
export function refreshReviewCaseStatus(
  item: DocumentReviewCase,
  todayISO: string,
): DocumentReviewCase {
  if ((item.status === "待審閱" || item.status === "已發起") && (daysToDue(todayISO, item.dueDate) ?? 0) < 0) {
    return { ...item, status: "逾期" };
  }
  return item;
}

export function normalizeReviewCase(id: string, raw: unknown): DocumentReviewCase {
  const data = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const kind = asString(data.kind);
  const status = asString(data.status);
  return {
    id,
    docId: asString(data.docId),
    code: asString(data.code),
    name: asString(data.name),
    version: asString(data.version, "v1.0"),
    kind: kind === "3年修訂" ? "3年修訂" : "每年審閱",
    dueDate: asString(data.dueDate),
    status: (["待審閱", "已發起", "逾期", "已完成"] as readonly string[]).includes(status)
      ? (status as ReviewCaseStatus)
      : "待審閱",
    assignedTo: asString(data.assignedTo),
    assignedName: asString(data.assignedName),
    createdAt: asString(data.createdAt),
    remindCount: Number.isFinite(Number(data.remindCount)) ? Math.floor(Number(data.remindCount)) : 0,
    lastRemindedAt: asString(data.lastRemindedAt),
    manualRemindCount: Number.isFinite(Number(data.manualRemindCount)) ? Math.floor(Number(data.manualRemindCount)) : 0,
    escalatedTo: asString(data.escalatedTo),
    history: normalizeHistory(data.history),
  };
}

export async function loadReviewCases(): Promise<DocumentReviewCase[]> {
  const snapshot = await getDocs(collection(db(), REVIEW_CASES_COLLECTION));
  return snapshot.docs
    .map((item) => normalizeReviewCase(item.id, item.data()))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || b.createdAt.localeCompare(a.createdAt));
}

export async function saveReviewCase(
  item: DocumentReviewCase,
  actor: { id: string; name: string },
  action: string,
  detail = "",
): Promise<void> {
  const { id, ...value } = item;
  await setDoc(doc(db(), REVIEW_CASES_COLLECTION, id), value, { merge: true });
  logAudit(db(), {
    actor: actor.id,
    actorName: actor.name,
    action,
    targetType: "guidelineDocReviewCase",
    targetId: id,
    detail: detail || `${item.code}｜${item.name}｜${item.kind}｜到期 ${item.dueDate}｜${item.status}`,
  });
}


/* ------------------------------------------------------------------ */
/* 第 5 期：編號與批次匯入（T12 定案 2026-12-03：A）                  */
/* ------------------------------------------------------------------ */

/**
 * 第 5 期規則（T12 定案原文：編號沿用院內既有編號，紙本和 Word 批次匯入，
 * 各項資料及版本，於匯入時登錄）：
 * - 編號沿用院內既有編號：匯入帶入原編號，系統不自動產生新編號格式；
 *   編號唯一、永不重用（v1.89.30 改為新檔蓋舊檔：重複編號不再擋列／跳過，
 *   以新檔內容覆蓋舊檔，見 parseGuidelineDocImportRows 與 writeImportedGuidelineDoc）。
 * - 紙本／Word 批次匯入：匯入檔為 Excel／CSV（Word 內容請先整理進範本表格），
 *   工作表「文件清單」，一列一份文件；匯入成第 1 版（版次欄位有填用填的，
 *   未填預設 v1.0），各項資料及版本於匯入時登錄，版本快照全文一併寫入。
 *   （2026-12-05 新增 Word 直匯：.docx 一檔一份文件，見 parseGuidelineDocFromWordText，
 *   Word 內容不再需要先整理進範本表格。）
 * - 匯入的文件是院內既有正式文件：狀態依「狀態」欄（草稿、送審中、正式、廢止），
 *   未填預設「正式」（不重跑審核流程），軌跡記「批次匯入」；日後修訂仍須走審核流程。
 * - 衛教影音／電子書檔案本體維持現狀存放：匯入只登錄附件名稱／連結，
 *   不搬移、不改存放方式（存放方式定案原文未提，仍待確認）。
 */
/**
 * 測試期間寬鬆驗證開關（2026-12-05，使用者要求；2026-12-05 擴大為錯誤不阻擋、先匯入）：
 * - true（測試期間）：編號已存在的列改為覆蓋舊檔（v1.89.30 新檔蓋舊檔，不再跳過；
 *   寬鬆／嚴格兩種模式皆覆蓋，見 parseGuidelineDocImportRows）；
 *   類別、子類、版次、狀態等驗證錯誤改列警告、仍匯入（子類填錯／對不上時警告並以子類留空匯入；
 *   無子類類別填了子類時警告並清空匯入；版次格式錯警告並以 v1.0 匯入；
 *   狀態不在四項警告並以「正式」匯入；類別不在五類警告並以「照護標準」匯入）；
 *   名稱未填、負責人查無此人維持警告匯入；正式上線前須改回 false。
 * - false（正式）：名稱未填、負責人查無此人、類別／子類／版次／狀態不合皆擋列，
 *   其餘缺值仍只警告（見 parseGuidelineDocImportRows）；編號重複仍為覆蓋（不擋列）。
 * 唯一硬擋（兩種模式皆擋）：編號未填——無編號無法建檔與去重；
 * 寫入時單列失敗亦只記該列錯誤、續跑其他列（見 importGuidelineDocs）。
 */
export const DOCUMENT_IMPORT_LENIENT_TEST_MODE = true;

/**
 * 狀態手動調整測試開關（2026-12-05，使用者要求）：
 * - true（測試期間）：文件表單的狀態欄位可手動調整（草稿／送審中／正式／廢止四項下拉），
 *   方便測試；正式上線前須改回 false。
 * - false（正式）：狀態欄位不可手填，狀態由審核流程決定（草稿送審→送審中，
 *   全部核准→正式，退回→草稿，廢止按鈕→廢止）；表單只顯示目前狀態。
 * 注意：此開關只影響表單手填，審核流程本身的狀態轉換（送審／核准／退回）不受開關影響。
 */
export const DOCUMENT_STATUS_MANUAL_TEST_MODE = true;

/**
 * 批次匯入範本表頭（2026-12-05 使用者指定順序；子類於同日加回，插在類別之後）：
 * 類別、子類、編號、名稱、負責單位、負責人、制定日期、修訂日期、審閱日期、狀態在前，
 * 其餘欄（版次、附件、修訂摘要）在後；
 * 下次審閱日／適用範圍已從範本移除（基本資料不再顯示、不再必填），
 * 既有資料仍保留在模型內（見 GuidelineDoc），舊檔含這兩欄仍可匯入（legacy 欄位，
 * 見 parseGuidelineDocImportRows），只是新範本不再提供。
 * 欄名用畫面清單上的中文（名稱／負責單位／負責人／制定日期／修訂日期／審閱日期／狀態）。
 * 狀態值沿用 DOCUMENT_STATUSES（草稿、送審中、正式、廢止），未填預設「正式」。
 */
export const DOCUMENT_IMPORT_HEADERS = [
  "類別",
  "子類",
  "編號",
  "名稱",
  "負責單位",
  "負責人",
  "制定日期",
  "修訂日期",
  "審閱日期",
  "狀態",
  "版次",
  "附件",
  "修訂摘要",
] as const;

/** 舊欄名別名（舊範本／舊檔仍可匯入：表頭舊名對照到新欄名）。 */
const DOCUMENT_IMPORT_HEADER_ALIASES: Record<string, string> = {
  "主題": "名稱",
  "擬定單位": "負責單位",
  "文件負責人": "負責人",
  "公告日": "制定日期",
  "最近修訂日": "修訂日期",
  "最近審閱日": "審閱日期",
};

/** 匯入範本表頭＋一列範例（下載範本用；範例列不匯入）。 */
export function documentImportTemplateRows(): string[][] {
  return [
    [...DOCUMENT_IMPORT_HEADERS],
    [
      "照護標準",
      "專科",
      "護理-腫瘤-3-0029",
      "非黑色素瘤皮膚癌照護標準",
      "9B",
      "廖O凱",
      "2024-01-15",
      "2024-01-15",
      "2024-01-15",
      "正式",
      "v1.0",
      "",
      "紙本／Word 既有文件批次匯入",
    ],
  ];
}

/** 匯入列（範本一列解析後的結果；版次未填預設 v1.0、狀態未填預設「正式」）。
 * action（v1.89.30 新檔蓋舊檔）：「新增」＝編號不存在；「覆蓋」＝編號已存在
 * （庫內既有或同批較早列），寫入時以新檔內容覆蓋舊檔。 */
export interface GuidelineDocImportRow {
  code: string;
  /** 新增／覆蓋（見 parseGuidelineDocImportRows） */
  action: "新增" | "覆蓋";
  name: string;
  category: string;
  subCategory: string;
  ownerUnit: string;
  ownerName: string;
  version: string;
  announceDate: string;
  lastRevisionDate: string;
  lastReviewDate: string;
  nextReviewDate: string;
  /** 日期四欄解析前的原始格值（供覆蓋比對註明無法解析的原值；未填為 ""，舊列無此欄位時為 undefined）。 */
  announceRaw?: string;
  lastRevisionRaw?: string;
  lastReviewRaw?: string;
  nextReviewRaw?: string;
  status: DocumentStatus;
  scope: string;
  attachments: string[];
  revisionSummary: string;
}

function normalizeImportVersion(raw: string): { version: string; error: string } {
  const value = raw.trim();
  if (!value) return { version: "v1.0", error: "" };
  if (/^v\d+\.\d+$/.test(value)) return { version: value, error: "" };
  if (/^\d+\.\d+$/.test(value)) return { version: `v${value}`, error: "" };
  return { version: "", error: `版次「${value}」格式錯誤，請填 vX.Y（例如 v1.0）。` };
}

/**
 * 解析匯入表（純函式）：第一列為表頭，依欄名取欄（新欄名為主，舊欄名為別名，
 * 見 DOCUMENT_IMPORT_HEADER_ALIASES；主題／名稱皆認）；
 * 下次審閱日／適用範圍兩欄已不在新範本，但舊檔含這兩欄時仍照常讀入存檔
 * （legacy 欄位，不再顯示、不再必填）；子類已加回範本，子類合規檢查走主路徑驗證；
 * 唯一硬擋是編號未填（無編號無法建檔與去重）；新檔蓋舊檔（v1.89.30）：
 * 編號已存在（庫內既有或同批較早列）的列不再跳過／擋列，改列為「覆蓋」
 * （row.action＝"覆蓋"，並列入 overwrites 供寫入前比對確認；同批同編號多列時
 * 以最後一列為準，取代較早列）；寬鬆／嚴格兩種模式皆覆蓋；
 * 類別／子類／版次／狀態驗證錯誤在寬鬆模式改列警告、仍匯入（子類填錯／對不上時
 * 警告並以子類留空匯入；版次格式錯警告並以 v1.0 匯入；狀態不在四項警告並以「正式」
 * 匯入；類別不在五類警告並以「照護標準」匯入），嚴格模式仍擋列；
 * 回傳可匯入列（含每列 action）、逐列錯誤、逐列警告與覆蓋清單。
 * skipped 欄位保留（相容舊呼叫端）：重複編號不再列入 skipped，現行恆為空陣列。
 * 測試期間寬鬆驗證（開關＝true）：欄位缺值、負責人查無此人不擋該筆，改列警告
 * （註明缺了什麼、負責人找不到），讓使用者事後補；
 * 正式上線前把開關改回 false，即恢復嚴格驗證。
 * knownOwnerNames（人員名單姓名集合）：有傳才比對負責人，未傳不比對、不警告。
 * subCategories（管理端子類對照，見 resolveSubCategories）：有傳用傳入值，
 * 未傳用 DOCUMENT_SUBCATEGORIES 預設值。
 */
export function parseGuidelineDocImportRows(
  rows: string[][],
  existingCodes: Set<string>,
  options: { knownOwnerNames?: Set<string>; subCategories?: Record<string, string[]> } = {},
): { valid: GuidelineDocImportRow[]; errors: string[]; warnings: string[]; skipped: string[]; overwrites: string[] } {
  const valid: GuidelineDocImportRow[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];
  const skipped: string[] = [];
  const overwrites: string[] = [];
  const validIndexByCode = new Map<string, number>();
  if (rows.length === 0) {
    return { valid, errors: ["匯入檔內無資料（請確認工作表「文件清單」有表頭與資料列）。"], warnings, skipped, overwrites };
  }
  const header = rows[0].map((cell) => cell.trim());
  const headerIndex = new Map<string, number>();
  header.forEach((cell, index) => {
    const canonical = DOCUMENT_IMPORT_HEADER_ALIASES[cell] ?? cell;
    if (!headerIndex.has(canonical)) headerIndex.set(canonical, index);
  });
  const col = (name: string): number => headerIndex.get(name) ?? -1;
  const codeIdx = col("編號");
  if (codeIdx < 0) return { valid, errors: ["缺少「編號」欄（請下載範本填寫）。"], warnings, skipped, overwrites };
  const nameIdx = col("名稱");
  if (nameIdx < 0) return { valid, errors: ["缺少「名稱」欄（請下載範本填寫）。"], warnings, skipped, overwrites };
  const cell = (row: string[], index: number): string =>
    index >= 0 && index < row.length ? row[index].trim() : "";
  const lenient = DOCUMENT_IMPORT_LENIENT_TEST_MODE;
  const subCategoryMap = options.subCategories ?? DOCUMENT_SUBCATEGORIES;
  const seen = new Set<string>([...existingCodes].map((code) => code.trim()));
  const seenLine = new Map<string, number>();
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (row.every((item) => !item.trim())) continue;
    const lineNo = i + 1;
    const code = cell(row, codeIdx);
    const name = cell(row, nameIdx);
    const rowErrors: string[] = [];
    const rowWarnings: string[] = [];
    // 新檔蓋舊檔（v1.89.30）：編號已存在（庫內既有或同批較早列）時不再跳過／擋列，
    // 改列為「覆蓋」，寫入時以新檔內容覆蓋舊檔（含制定／修訂／審閱日期）；
    // 寬鬆／嚴格兩種模式皆覆蓋。區分與庫內重複／與檔內第 N 列重複。
    let action: "新增" | "覆蓋" = "新增";
    if (!code) rowErrors.push("編號未填");
    else if (seen.has(code)) {
      action = "覆蓋";
      const firstLine = seenLine.get(code);
      overwrites.push(
        firstLine !== undefined
          ? `第 ${lineNo} 列（編號 ${code}）：編號與檔內第 ${firstLine} 列重複，將覆蓋同批該列內容（以最後一列為準）。`
          : `第 ${lineNo} 列（編號 ${code}）：編號已存在，將覆蓋舊檔（含制定／修訂／審閱日期）。`,
      );
    }
    if (!name) {
      if (lenient) rowWarnings.push("名稱未填");
      else rowErrors.push("名稱未填");
    }
    const categoryRaw = cell(row, col("類別"));
    let category = categoryRaw || "照護標準";
    if (!categoryRaw) rowWarnings.push("類別未填，已預設為「照護標準」");
    // v1.89.50：匯入類別接受畫面六類標籤（對應到底層類別／子類）與底層五值；
    // 自訂類別（設定清單內）亦接受、存為該標籤本身。
    const labelTarget = DOCUMENT_CATEGORY_TARGETS[category];
    if (labelTarget) {
      category = labelTarget.category;
    }
    if (!(DOCUMENT_CATEGORIES as readonly string[]).includes(category) && !isAcceptedDocumentCategory(categoryRaw)) {
      if (lenient) {
        rowWarnings.push(`類別「${categoryRaw}」不在文件類別清單，已預設為「照護標準」`);
        category = "照護標準";
      } else {
        rowErrors.push(`類別「${categoryRaw}」不在文件類別清單`);
      }
    }
    // 編號規則（2026-12-09）：編號含「護理-衛教」者類別一律為「衛教教材」，
    // 不受 Excel 類別欄影響（3.xlsx 衛教教材類別欄寫「衛教指導教材」，
    // 舊邏輯經對照表查無、寬鬆模式改存為「照護標準」；對照表已補別名，
    // 此規則另覆蓋類別欄填其他值的情況，例如誤填「照護標準」）。
    if (isHealthEduCode(code) && category !== "衛教教材") {
      rowWarnings.push(`編號含「護理-衛教」，類別已改為「衛教教材」（Excel 類別欄為「${categoryRaw || "未填"}」）`);
      category = "衛教教材";
    }
    // 六類標籤自帶子類（例如專科照護標準→專科）：子類欄未填時以標籤子類為準。
    let subCategory = cell(row, col("子類")) || (labelTarget?.subCategory ?? "");
    const allowedSubs = (subCategoryMap as Record<string, string[]>)[category] ?? [];
    if (subCategory && allowedSubs.length > 0 && !allowedSubs.includes(subCategory)) {
      if (lenient) {
        rowWarnings.push(`子類「${subCategory}」不屬於「${category}」（可用：${allowedSubs.join("、")}），已清空子類匯入；送審模板改以「${category}」為準`);
        subCategory = "";
      } else {
        rowErrors.push(`子類「${subCategory}」不屬於「${category}」（可用：${allowedSubs.join("、")}）`);
      }
    }
    if (subCategory && allowedSubs.length === 0) {
      if (lenient) {
        rowWarnings.push(`「${category}」無子類，子類「${subCategory}」已清空匯入`);
        subCategory = "";
      } else {
        rowErrors.push(`「${category}」無子類，請留空`);
      }
    }
    const versionRaw = cell(row, col("版次"));
    const { version: parsedVersion, error: versionError } = normalizeImportVersion(versionRaw);
    let version = parsedVersion;
    if (versionError) {
      if (lenient) {
        rowWarnings.push(`版次「${versionRaw}」格式錯誤，已預設為 v1.0 匯入（請填 vX.Y，例如 v1.0）`);
        version = "v1.0";
      } else {
        rowErrors.push(versionError);
      }
    }
    const ownerUnit = cell(row, col("負責單位"));
    if (!ownerUnit) rowWarnings.push("負責單位未填");
    const ownerName = cell(row, col("負責人"));
    if (!ownerName) {
      rowWarnings.push("負責人未填");
    } else if (options.knownOwnerNames && !options.knownOwnerNames.has(ownerName)) {
      if (lenient) rowWarnings.push(`負責人「${ownerName}」在人員名單內查無此人，請事後確認`);
      else rowErrors.push(`負責人「${ownerName}」在人員名單內查無此人`);
    }
    // 日期三欄走 parseImportDate（v1.89.26）：Excel 序號、斜線、民國年皆認；
    // 有值但無法解析時警告附上原值，方便對照原始檔案（缺值時只寫「未填」）。
    const dateWarning = (label: string, rawValue: string): string =>
      rawValue
        ? `${label}未填（「${rawValue}」無法解析，已留空）`
        : `${label}未填`;
    const announceRaw = cell(row, col("制定日期"));
    const announceDate = parseImportDate(announceRaw);
    if (!announceDate) rowWarnings.push(dateWarning("制定日期", announceRaw));
    const lastRevisionRaw = cell(row, col("修訂日期"));
    const lastRevisionDate = parseImportDate(lastRevisionRaw);
    if (!lastRevisionDate)
      rowWarnings.push(dateWarning("修訂日期", lastRevisionRaw));
    const lastReviewRaw = cell(row, col("審閱日期"));
    const lastReviewDate = parseImportDate(lastReviewRaw);
    if (!lastReviewDate) rowWarnings.push(dateWarning("審閱日期", lastReviewRaw));
    const nextReviewRaw = cell(row, col("下次審閱日")); // legacy 欄
    const statusRaw = cell(row, col("狀態"));
    let status: DocumentStatus = "正式";
    if (!statusRaw) {
      rowWarnings.push("狀態未填，已預設為「正式」");
    } else if ((DOCUMENT_STATUSES as readonly string[]).includes(statusRaw)) {
      status = statusRaw as DocumentStatus;
    } else if (lenient) {
      rowWarnings.push(`狀態「${statusRaw}」不在選項（草稿、送審中、正式、廢止），已預設為「正式」`);
    } else {
      rowErrors.push(`狀態「${statusRaw}」不在選項（草稿、送審中、正式、廢止）`);
    }
    if (rowErrors.length > 0) {
      errors.push(`第 ${lineNo} 列（編號 ${code || "未填"}）：${rowErrors.join("；")}。`);
      continue;
    }
    if (rowWarnings.length > 0) {
      warnings.push(`第 ${lineNo} 列（編號 ${code || "未填"}）：${rowWarnings.join("；")}。`);
    }
    seen.add(code);
    seenLine.set(code, lineNo);
    const outRow: GuidelineDocImportRow = {
      code,
      action,
      name,
      category,
      subCategory,
      ownerUnit,
      ownerName,
      version,
      announceDate,
      lastRevisionDate,
      lastReviewDate,
      nextReviewDate: parseImportDate(nextReviewRaw),
      announceRaw,
      lastRevisionRaw,
      lastReviewRaw,
      nextReviewRaw,
      status,
      scope: cell(row, col("適用範圍")) || "全院",
      attachments: cell(row, col("附件"))
        .split(/[、\n;；]+/)
        .map((item) => item.trim())
        .filter(Boolean),
      revisionSummary: cell(row, col("修訂摘要")),
    };
    // 同批同編號多列時以最後一列為準，取代較早列（仍只算一筆）。
    const prevIndex = validIndexByCode.get(code);
    if (prevIndex !== undefined) valid[prevIndex] = outRow;
    else {
      validIndexByCode.set(code, valid.length);
      valid.push(outRow);
    }
  }
  return { valid, errors, warnings, skipped, overwrites };
}

/**
 * Word 內文標記對照（第 5 期 Word 批次匯入，2026-12-05：.docx 一檔一份文件，
 * 與 Excel／CSV 入口並列；純函式）。
 * mammoth 抽出的全文是段落＋表格（表格每格各成一段、保留順序），欄位認兩種寫法：
 * 段落「標記：值」（半形／全形冒號皆認）、表格鍵值對（鍵一行、值在下一行）；
 * 標記值留空時取下一行非標記行當值（表格「鍵：」＋值在下一格的寫法）。
 * 下次審閱日不從內文解析（沿用第 4 期定期修審設定由系統算，匯入時留空）；
 * 附件不從內文解析（衛教檔案本體維持現狀存放）。
 */
type WordDocField =
  | "code"
  | "name"
  | "category"
  | "subCategory"
  | "ownerUnit"
  | "ownerName"
  | "version"
  | "announceDate"
  | "lastRevisionDate"
  | "lastReviewDate"
  | "status"
  | "scope"
  | "revisionSummary";

const WORD_DOC_MARKERS: Record<string, WordDocField> = {
  "編號": "code",
  "文件編號": "code",
  "主題": "name",
  "名稱": "name",
  "類別": "category",
  "子類": "subCategory",
  "擬定單位": "ownerUnit",
  "負責單位": "ownerUnit",
  "文件負責人": "ownerName",
  "負責人": "ownerName",
  "版次": "version",
  "版本": "version",
  "公告日": "announceDate",
  "制定日期": "announceDate",
  "最近修訂日": "lastRevisionDate",
  "修訂日期": "lastRevisionDate",
  "最近審閱日": "lastReviewDate",
  "審閱日期": "lastReviewDate",
  "狀態": "status",
  "適用範圍": "scope",
  "修訂摘要": "revisionSummary",
};

/**
 * Word 全文轉匯入列（純函式）：先依上表抽欄位，再走同一套
 * parseGuidelineDocImportRows 驗證（新檔蓋舊檔 v1.89.30：編號已存在改為覆蓋，
 * row.action＝"覆蓋"；類別／子類／版次／狀態驗證錯誤改警告仍匯入，
 * 唯一硬擋是編號未填；版次未填預設 v1.0、類別未填預設照護標準、
 * 狀態未填預設正式、適用範圍未填預設全院）。
 * 主題備援：第一個非標記行（第一個標題行）→ 檔名（去副檔名）；
 * 編號無備援，找不到＝該檔失敗。回傳列、錯誤、警告與跳過原因
 * （編號未填等硬擋時 error 有值、row 為 null；skipped 保留，現行恆為空）。
 * subCategories 選項直通主解析（管理端子類對照；未傳用預設值）。
 */
export function parseGuidelineDocFromWordText(
  text: string,
  fileName: string,
  existingCodes: Set<string>,
  options: { knownOwnerNames?: Set<string>; subCategories?: Record<string, string[]> } = {},
): { row: GuidelineDocImportRow | null; error: string; warnings: string[]; skipped: string } {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const values: Partial<Record<WordDocField, string>> = {};
  const consumed = new Set<number>();
  const markerKeyOf = (line: string): WordDocField | undefined => {
    const match = line.match(/^([^:：]+?)\s*[:：]/);
    return match ? WORD_DOC_MARKERS[match[1].trim()] : undefined;
  };
  const isBareKeyLine = (line: string): boolean => line in WORD_DOC_MARKERS;
  // 下一個可當值的行（非標記行、非鍵行、未被取用）
  const nextValueIndex = (from: number): number => {
    for (let j = from + 1; j < lines.length; j++) {
      if (consumed.has(j)) continue;
      if (markerKeyOf(lines[j]) !== undefined || isBareKeyLine(lines[j])) continue;
      return j;
    }
    return -1;
  };
  for (let i = 0; i < lines.length; i++) {
    if (consumed.has(i)) continue;
    const line = lines[i];
    if (isBareKeyLine(line)) {
      const field = WORD_DOC_MARKERS[line];
      const valueIndex = nextValueIndex(i);
      if (valueIndex >= 0) {
        if (!(field in values)) values[field] = lines[valueIndex];
        consumed.add(valueIndex);
      }
      consumed.add(i);
      continue;
    }
    const match = line.match(/^([^:：]+?)\s*[:：]\s*(.*)$/);
    if (!match) continue;
    const field = WORD_DOC_MARKERS[match[1].trim()];
    if (!field) continue;
    let value = match[2].trim();
    if (!value) {
      const valueIndex = nextValueIndex(i);
      if (valueIndex >= 0) {
        value = lines[valueIndex];
        consumed.add(valueIndex);
      }
    }
    if (value && !(field in values)) values[field] = value;
    consumed.add(i);
  }
  // 主題備援：第一個未被取用的非標記行（第一個標題行）→ 檔名（去副檔名）
  if (!values.name) {
    const titleIndex = lines.findIndex(
      (line, index) =>
        !consumed.has(index) && markerKeyOf(line) === undefined && !isBareKeyLine(line),
    );
    values.name =
      titleIndex >= 0 ? lines[titleIndex] : fileName.replace(/\.[^.]+$/, "").trim();
  }
  const row: string[] = [...DOCUMENT_IMPORT_HEADERS].map((header) => {
    switch (header) {
      case "類別":
        return values.category ?? "";
      case "子類":
        return values.subCategory ?? "";
      case "編號":
        return values.code ?? "";
      case "名稱":
        return values.name ?? "";
      case "負責單位":
        return values.ownerUnit ?? "";
      case "負責人":
        return values.ownerName ?? "";
      case "制定日期":
        return values.announceDate ?? "";
      case "修訂日期":
        return values.lastRevisionDate ?? "";
      case "審閱日期":
        return values.lastReviewDate ?? "";
      case "狀態":
        return values.status ?? "";
      case "版次":
        return values.version ?? "";
      case "附件":
        return "";
      case "修訂摘要":
        return values.revisionSummary ?? "";
      default:
        return "";
    }
  });
  const { valid, errors, warnings, skipped } = parseGuidelineDocImportRows(
    [[...DOCUMENT_IMPORT_HEADERS], row],
    existingCodes,
    options,
  );
  // 適用範圍已不在新範本表頭（基本資料改動），但 Word 內文舊標記仍認：
  // 解析出的值補回匯入列（存入模型、不顯示），舊 Word 檔仍可匯入。
  // 子類已加回範本表頭，主解析（parseGuidelineDocImportRows）已驗子類合規，不再補驗。
  if (valid.length > 0) {
    if (values.scope !== undefined) valid[0].scope = values.scope;
  }
  if (valid.length > 0) return { row: valid[0], error: "", warnings, skipped: "" };
  if (skipped.length > 0) return { row: null, error: "", warnings, skipped: skipped[0] };
  return { row: null, error: errors[0] ?? "Word 內容解析失敗。", warnings, skipped: "" };
}

/** 匯入列轉文件（純函式）：狀態依匯入列（未填預設「正式」），軌跡記批次匯入；版次即登錄的版本。 */
export function buildImportedGuidelineDoc(
  row: GuidelineDocImportRow,
  actor: { id: string; name: string },
): GuidelineDoc {
  const base = emptyGuidelineDoc();
  return {
    ...base,
    id: newGuidelineDocId(),
    code: row.code,
    name: row.name,
    category: storedDocumentCategory(row.category, row.code),
    subCategory: storedDocumentSubCategory(row.category, row.subCategory),
    ownerUnit: row.ownerUnit,
    ownerId: "",
    ownerName: row.ownerName,
    version: row.version,
    announceDate: row.announceDate,
    lastRevisionDate: row.lastRevisionDate,
    lastReviewDate: row.lastReviewDate,
    nextReviewDate: row.nextReviewDate,
    status: row.status,
    scope: row.scope === "指定單位" ? "指定單位" : "全院",
    scopeUnitCodes: [],
    attachments: row.attachments,
    revisionSummary: row.revisionSummary,
    history: [historyEntry(actor, "批次匯入", `紙本／Word 既有文件匯入，版次 ${row.version} 於匯入時登錄，狀態 ${row.status}；衛教檔案本體維持現狀存放`)],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    createdBy: actor.id,
    updatedBy: actor.id,
  };
}

/* ------------------------------------------------------------------ */
/* v1.89.30 新檔蓋舊檔：覆蓋比對、覆蓋建檔、覆蓋前快照鍵            */
/* ------------------------------------------------------------------ */

/** 覆蓋前舊版快照鍵（純函式）：版次＋「__覆蓋前-YYYYMMDD-HHmmss」，不含斜線、
 * 每次覆蓋皆唯一，不覆蓋既有同版快照。atISO 為 ISO 時間字串。 */
export function overwriteSnapshotKey(version: string, atISO: string): string {
  const digits = atISO.replace(/\D/g, "");
  const stamp = digits.length >= 14 ? `${digits.slice(0, 8)}-${digits.slice(8, 14)}` : digits;
  return `${version || "v1.0"}__覆蓋前-${stamp}`;
}

const IMPORT_DATE_LABELS: [
  "制定日期" | "修訂日期" | "審閱日期",
  (doc: GuidelineDoc) => string,
  (row: GuidelineDocImportRow) => string,
  (row: GuidelineDocImportRow) => string,
][] = [
  ["制定日期", (doc) => doc.announceDate, (row) => row.announceDate, (row) => row.announceRaw ?? ""],
  ["修訂日期", (doc) => doc.lastRevisionDate, (row) => row.lastRevisionDate, (row) => row.lastRevisionRaw ?? ""],
  ["審閱日期", (doc) => doc.lastReviewDate, (row) => row.lastReviewDate, (row) => row.lastReviewRaw ?? ""],
];

/**
 * 匯入列與舊檔的異動比對（純函式）：日期三欄在前，其餘欄位在後；
 * 相同不列、不同列「欄位 舊值 → 新值」（未填顯示「（未填）」）。
 * 日期解析為空時不視為「改為未填」（覆蓋保留舊值，見 buildOverwriteGuidelineDoc），
 * 改列保留原因，否則使用者無從察覺日期沒進去：
 * 匯入值無法解析 →「「原值」無法解析，保留舊值 YYYY-MM-DD」（舊值為空則「已留空」）；
 * 該格未填 →「未填，保留舊值 YYYY-MM-DD」。
 * 有任一保留原因時異動即非空，軌跡不再寫「與舊檔內容相同」。
 * 寫入前比對清單用（哪幾筆日期有變），覆蓋軌跡亦用同一份。
 */
export function diffImportRowChanges(oldDoc: GuidelineDoc, row: GuidelineDocImportRow): string[] {
  const out: string[] = [];
  const show = (value: string): string => (value ? value : "（未填）");
  for (const [label, getOld, getNew, getRaw] of IMPORT_DATE_LABELS) {
    const before = getOld(oldDoc);
    const after = getNew(row);
    if (after) {
      if (before !== after) out.push(`${label} ${show(before)} → ${show(after)}`);
    } else if (getRaw(row)) {
      const raw = getRaw(row);
      out.push(before ? `${label}「${raw}」無法解析，保留舊值 ${before}` : `${label}「${raw}」無法解析，已留空`);
    } else if (before) {
      out.push(`${label}未填，保留舊值 ${before}`);
    }
  }
  const others: [string, string, string][] = [
    ["名稱", oldDoc.name, row.name],
    ["類別", oldDoc.category, row.category],
    ["子類", oldDoc.subCategory, row.subCategory],
    ["負責單位", oldDoc.ownerUnit, row.ownerUnit],
    ["負責人", oldDoc.ownerName, row.ownerName],
    ["版次", oldDoc.version, row.version],
    ["狀態", oldDoc.status, row.status],
  ];
  for (const [label, before, after] of others) {
    if (before !== after) out.push(`${label} ${show(before)} → ${show(after)}`);
  }
  return out;
}

/**
 * 覆蓋建檔（純函式）：以匯入列覆蓋舊檔，同一筆 id 不換新；
 * 匯入列沒有的欄位（負責審核組／小組、審核流程、備註、簽收、修訂案資訊）
 * 沿用舊檔，不靜默清空；建立／建立人沿用舊檔；軌跡追加「批次匯入覆蓋」，
 * 註明異動內容（無異動亦註明「與舊檔內容相同」）。
 * 日期四欄解析為空時不以空字串蓋掉舊值（保留舊值；比對見 diffImportRowChanges）：
 * 匯入檔某格未填或寫法無法解析，不代表舊日期應清空——否則重匯一次就把舊的好
 * 日期洗掉，且新舊皆空時比對還顯示「與舊檔內容相同」。
 * 送審中不可覆蓋（有進行中的審查表案，覆蓋會使案內快照／diff 對不上）。
 */
export function buildOverwriteGuidelineDoc(
  oldDoc: GuidelineDoc,
  row: GuidelineDocImportRow,
  actor: { id: string; name: string },
): { ok: boolean; reason: string; doc?: GuidelineDoc } {
  if (oldDoc.status === "送審中") {
    return { ok: false, reason: `編號「${row.code}」送審中（有進行中的審查表案），不可覆蓋；請待結案後再匯入。` };
  }
  const changes = diffImportRowChanges(oldDoc, row);
  const doc: GuidelineDoc = {
    ...oldDoc,
    code: row.code,
    name: row.name,
    category: storedDocumentCategory(row.category, row.code),
    subCategory: storedDocumentSubCategory(row.category, row.subCategory),
    ownerUnit: row.ownerUnit,
    ownerName: row.ownerName,
    version: row.version,
    // 日期解析為空時保留舊值，不以空字串蓋掉（見上方註解；下次審閱日同理）。
    announceDate: row.announceDate || oldDoc.announceDate,
    lastRevisionDate: row.lastRevisionDate || oldDoc.lastRevisionDate,
    lastReviewDate: row.lastReviewDate || oldDoc.lastReviewDate,
    nextReviewDate: row.nextReviewDate || oldDoc.nextReviewDate,
    status: row.status,
    scope: row.scope === "指定單位" ? "指定單位" : "全院",
    // 匯入列無適用單位清單：改為全院時清空舊的指定單位，維持指定單位時沿用舊清單。
    scopeUnitCodes: row.scope === "指定單位" ? oldDoc.scopeUnitCodes : [],
    attachments: row.attachments,
    revisionSummary: row.revisionSummary,
    history: [
      ...oldDoc.history,
      historyEntry(
        actor,
        "批次匯入覆蓋",
        changes.length > 0
          ? `新檔蓋舊檔：${changes.join("；")}`
          : "新檔蓋舊檔：與舊檔內容相同",
      ),
    ],
    updatedAt: new Date().toISOString(),
    updatedBy: actor.id,
  };
  return { ok: true, reason: "", doc };
}

/**
 * 單列匯入寫入（寫庫）：新增列建新檔；覆蓋列先保留舊版快照（獨立鍵，不覆蓋
 * 既有同版快照），再以新檔內容覆蓋舊檔（同一筆 id），最後寫入新內容快照；
 * 兩段寫入皆經 saveGuidelineDoc／saveGuidelineDocVersionSnapshot 寫 auditLogs，
 * 文件主檔 history 亦追加「批次匯入覆蓋」，不靜默覆蓋。
 * existingByCode 為編號→舊檔對照（頁面以已載入清單傳入；覆蓋列找不到舊檔時
 * 退回新增，避免同編號重複建檔）。
 * 送審中舊檔不可覆蓋（見 buildOverwriteGuidelineDoc），此時拋錯由呼叫端記列。
 */
export async function writeImportedGuidelineDoc(
  row: GuidelineDocImportRow,
  existingByCode: Map<string, GuidelineDoc>,
  actor: { id: string; name: string },
): Promise<{ action: "新增" | "覆蓋"; code: string; version: string; doc: GuidelineDoc }> {
  const oldDoc = row.action === "覆蓋" ? existingByCode.get(row.code) : undefined;
  if (row.action === "覆蓋" && oldDoc) {
    const built = buildOverwriteGuidelineDoc(oldDoc, row, actor);
    if (!built.ok || !built.doc) throw new Error(built.reason);
    const changes = diffImportRowChanges(oldDoc, row);
    await saveGuidelineDocVersionSnapshot(
      oldDoc,
      "批次匯入覆蓋前舊版",
      actor,
      overwriteSnapshotKey(oldDoc.version, new Date().toISOString()),
    );
    await saveGuidelineDoc(
      built.doc,
      actor,
      "批次匯入覆蓋",
      `編號 ${row.code} 以新檔覆蓋舊檔，版次 ${built.doc.version}${changes.length > 0 ? `（${changes.join("；")}）` : "（內容與舊檔相同）"}`,
    );
    await saveGuidelineDocVersionSnapshot(built.doc, "批次匯入覆蓋", actor);
    return { action: "覆蓋", code: row.code, version: built.doc.version, doc: built.doc };
  }
  const doc = buildImportedGuidelineDoc(row, actor);
  await saveGuidelineDoc(doc, actor, "批次匯入文件", `紙本／Word 匯入，版次 ${doc.version}（編號沿用院內既有編號）`);
  await saveGuidelineDocVersionSnapshot(doc, "批次匯入", actor);
  return { action: "新增", code: row.code, version: doc.version, doc };
}

/**
 * 批次匯入（寫庫）：通過的列逐筆寫入主檔＋版本快照全文（匯入時登錄）；
 * 重複編號的列改為覆蓋舊檔（見 writeImportedGuidelineDoc，不再跳過）；
 * 其餘錯誤的列只擋該列、不擋整批；寫入時單列失敗只記該列錯誤、續跑其餘列；
 * 寫入成功的編號即時加入 existingCodes，同批多檔含相同編號時後面的檔亦判定覆蓋；
 * existingByCode 未傳時先讀一次全量清單建立編號→舊檔對照（覆蓋需舊檔）。
 * 回傳匯入筆數、覆蓋筆數、逐列錯誤、逐列警告、逐列覆蓋與逐列跳過
 * （警告：測試期間寬鬆驗證下通過但有缺值／驗證錯誤已預設值或清空子類的列；
 * skipped 保留相容，現行恆為空）。
 */
export async function importGuidelineDocs(
  rows: string[][],
  existingCodes: Set<string>,
  actor: { id: string; name: string },
  options: { knownOwnerNames?: Set<string>; subCategories?: Record<string, string[]> } = {},
  existingByCode?: Map<string, GuidelineDoc>,
): Promise<{ imported: number; overwritten: number; errors: string[]; warnings: string[]; skipped: string[]; overwrites: string[] }> {
  const { valid, errors, warnings, skipped, overwrites } = parseGuidelineDocImportRows(rows, existingCodes, options);
  const byCode = existingByCode ?? new Map((await loadGuidelineDocs()).map((item) => [item.code, item]));
  let imported = 0;
  let overwritten = 0;
  for (const row of valid) {
    try {
      const result = await writeImportedGuidelineDoc(row, byCode, actor);
      if (result.action === "覆蓋") overwritten++;
      else imported++;
      existingCodes.add(row.code);
      // 同批後續列再遇同編號時，以剛寫入的內容為覆蓋對象。
      byCode.set(row.code, result.doc);
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : String(cause);
      errors.push(
        `編號「${row.code}」寫入失敗（${describeWriteError(reason)}），其餘列已繼續匯入。`,
      );
    }
  }
  return { imported, overwritten, errors, warnings, skipped, overwrites };
}

/* ------------------------------------------------------------------ */
/* v1.89.30 批次處理：批次審閱／批次刪除（清單勾選）             */
/* ------------------------------------------------------------------ */

/**
 * 批次審閱規劃（純函式）：只有正式文件可建每年審閱案；
 * 已有進行中的每年審閱案者不重複建；其餘列為不可建原因。
 */
export function planBatchReview(
  docs: GuidelineDoc[],
  openCases: DocumentReviewCase[],
): { creatable: GuidelineDoc[]; skipped: { doc: GuidelineDoc; reason: string }[] } {
  const creatable: GuidelineDoc[] = [];
  const skipped: { doc: GuidelineDoc; reason: string }[] = [];
  for (const doc of docs) {
    if (doc.status !== "正式") {
      skipped.push({ doc, reason: "非正式文件，不建立定期審閱案" });
      continue;
    }
    if (openCases.some((item) => item.docId === doc.id && item.kind === "每年審閱" && item.status !== "已完成")) {
      skipped.push({ doc, reason: "已有進行中的每年審閱案，不重複建立" });
      continue;
    }
    creatable.push(doc);
  }
  return { creatable, skipped };
}

/**
 * 批次審閱建案（純函式）：沿用系統自動派案的每年審閱案
 * （派給文件負責人；審閱案軌跡另記「批次審閱」），
 * 同時把本次定期審閱日期寫入文件的審閱日期欄並追加軌跡。
 * reviewDate 為本次定期審閱日期（YYYY-MM-DD，頁面預設今天）。
 */
export function buildBatchReview(
  doc: GuidelineDoc,
  reviewDate: string,
  actor: { id: string; name: string },
  todayISO: string,
): { reviewCase: DocumentReviewCase; doc: GuidelineDoc } {
  const reviewCase = buildReviewCase(doc, "每年審閱", reviewDate, actor, todayISO);
  reviewCase.history = [
    ...reviewCase.history,
    historyEntry(actor, "批次審閱", `本次定期審閱日期 ${reviewDate}，審閱日期已寫入文件`),
  ];
  const next: GuidelineDoc = {
    ...doc,
    lastReviewDate: reviewDate,
    history: [
      ...doc.history,
      historyEntry(actor, "批次審閱", `審閱日期寫入 ${reviewDate}`),
    ],
    updatedAt: new Date().toISOString(),
    updatedBy: actor.id,
  };
  return { reviewCase, doc: next };
}

/**
 * 批次刪除規劃（純函式）：送審中有進行中的審查表案，不可刪除；
 * 仍有生效中指標引用（relatedIndicatorIds 非空）者，不可刪除（同廢止前檢查）；
 * 已廢止者可刪除（已是無效文件）；其餘可刪除。
 */
export function planBatchDelete(
  docs: GuidelineDoc[],
): { deletable: GuidelineDoc[]; blocked: { doc: GuidelineDoc; reason: string }[] } {
  const deletable: GuidelineDoc[] = [];
  const blocked: { doc: GuidelineDoc; reason: string }[] = [];
  for (const doc of docs) {
    if (doc.status === "送審中") {
      blocked.push({ doc, reason: "送審中有進行中的審查表案，不可刪除" });
      continue;
    }
    if (doc.relatedIndicatorIds.length > 0) {
      blocked.push({ doc, reason: `仍有 ${doc.relatedIndicatorIds.length} 支生效中指標引用，不可刪除` });
      continue;
    }
    deletable.push(doc);
  }
  return { deletable, blocked };
}

/** 批次刪除輸入確認（純函式）：輸入框須完整輸入「刪除」才放行（前後空白忽略）。 */
export function isBatchDeleteConfirmed(input: string): boolean {
  return input.trim() === "刪除";
}

/**
 * 刪除一筆文件（寫庫）：先連動刪除版本快照（versions 子集合，否則成孤兒），
 * 再刪主檔；主檔既已刪除、檔內軌跡隨之消失，故稽核寫入 auditLogs
 * （append-only，管理員可查；含編號／名稱／版次／快照筆數）。
 * 規則層：guidelineDocs 與 versions 子集合寫入皆限幹事／管理員（見 firestore.rules），
 * Supabase RLS 同口徑（ganshi 可刪）。
 */
export async function deleteGuidelineDoc(
  item: GuidelineDoc,
  actor: { id: string; name: string },
): Promise<{ versionsDeleted: number }> {
  const versionSnap = await getDocs(collection(db(), DOCUMENTS_COLLECTION, item.id, "versions"));
  let versionsDeleted = 0;
  for (const versionDoc of versionSnap.docs) {
    await deleteDoc(doc(db(), DOCUMENTS_COLLECTION, item.id, "versions", versionDoc.id));
    versionsDeleted++;
  }
  await deleteDoc(doc(db(), DOCUMENTS_COLLECTION, item.id));
  logAudit(db(), {
    actor: actor.id,
    actorName: actor.name,
    action: "批次刪除文件",
    targetType: "guidelineDoc",
    targetId: item.id,
    detail: `${item.code}｜${item.name}｜${item.version}｜已刪除（連動刪除版本快照 ${versionsDeleted} 筆，刪除後無法復原）`,
  });
  return { versionsDeleted };
}

export interface GuidelineDoc {
  id: string;
  /** 編號：唯一、永不重用；格式與既有編號沿用問題見 T12（第 1 期先手填）。 */
  code: string;
  /** 主題／名稱（審查表主題由系統自動抓取此欄）。 */
  name: string;
  category: DocumentCategory;
  /** 子類（見 DOCUMENT_SUBCATEGORIES；無子類的類別留空）。 */
  subCategory: string;
  /** 擬定單位。 */
  ownerUnit: string;
  /** 文件負責人職編／姓名。 */
  ownerId: string;
  ownerName: string;
  /** 版次（第 1 期先手填，預設 v1.0；版次與生效日規則見 T4）。 */
  version: string;
  /** 制定日期／修訂日期／審閱日期／下次審閱日（YYYY-MM-DD，可空；下次審閱日欄位已隱藏，僅既有資料）。 */
  announceDate: string;
  lastRevisionDate: string;
  lastReviewDate: string;
  nextReviewDate: string;
  status: DocumentStatus;
  /** 適用單位範圍：全院或指定單位（指定單位時 scopeUnitCodes 列出單位代碼）。 */
  scope: "全院" | "指定單位";
  scopeUnitCodes: string[];
  /** 附件（名稱／連結，每行一筆，存為陣列）。 */
  attachments: string[];
  /** 修訂摘要。 */
  revisionSummary: string;
  /** 關聯指標（系統自動產生；第 1 期尚未接指標模組，先留空陣列）。 */
  relatedIndicatorIds: string[];
  /** 品管審核表（2026-12-05 已從文件管理頁移除顯示與入口，資料保留；送審不再以它擋下）。 */
  reviewForm: DocumentReviewForm;
  /** 廢止理由（狀態為廢止時必填；第 2 期廢止審核上線後改由審核流程填寫）。 */
  abolishReason: string;
  /** 第 2 期審核流程：當次送審的關卡（送審時依模板建出，退回後整鏈重置）。 */
  approvalSteps: DocumentApprovalStep[];
  /** 送審者（自審阻擋用；退回重送時更新）。 */
  submittedBy: string;
  submittedByName: string;
  /** 送審時套用的模板 key（類別或類別／子類）。 */
  templateKey: string;
  /**
   * 組織架構（2026-12-05，Q8 B）：負責審核的品管組＋工作小組。
   * 舊檔留空、未設不擋；reviewWorkGroupId 有值時，其 parentGroupId 須等於 reviewGroupId。
   */
  reviewGroupId: string;
  reviewWorkGroupId: string;
  /** 最近一次退回原因；退回次數（不限次數重送，T2 未定前先這樣）。 */
  lastReturnReason: string;
  returnCount: number;
  /**
   * 第 3 期修訂：發起修訂時的舊版版號（正式→草稿時填入，核准後清空；
   * 舊版全文以 guidelineDocs/{id}/versions/{舊版號} 快照為準）。
   */
  revisionOfVersion: string;
  /** 第 3 期修訂：送審時比對舊版快照產生的新舊 diff 摘要行（審查人看得到才准生效）。 */
  revisionDiff: string[];
  /** 工讀生工作內容備註（2026-12-05）：上傳 KM／上傳網頁勾選＋日期，存入文件主檔。 */
  workNotes: DocumentWorkNotes;
  /** 多筆文字備註（v1.89.27，計畫 §8.2 方案 A）：新增不覆寫，清單只顯示最後一筆。 */
  notes: DocumentNote[];
  /** 審核軌跡（申請／審閱／核准／退回／生效，隨主檔存，另寫 auditLogs）。 */
  history: DocumentHistoryEntry[];
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  updatedBy: string;
}

export function newGuidelineDocId(): string {
  return `gd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function emptyGuidelineDoc(): Omit<GuidelineDoc, "id" | "createdAt" | "updatedAt" | "createdBy" | "updatedBy"> {
  return {
    code: "",
    name: "",
    category: "照護標準",
    subCategory: "",
    ownerUnit: "",
    ownerId: "",
    ownerName: "",
    version: "v1.0",
    announceDate: "",
    lastRevisionDate: "",
    lastReviewDate: "",
    nextReviewDate: "",
    status: "草稿",
    scope: "全院",
    scopeUnitCodes: [],
    attachments: [],
    revisionSummary: "",
    relatedIndicatorIds: [],
    reviewForm: emptyReviewForm(),
    abolishReason: "",
    approvalSteps: [],
    submittedBy: "",
    submittedByName: "",
    templateKey: "",
    reviewGroupId: "",
    reviewWorkGroupId: "",
    lastReturnReason: "",
    returnCount: 0,
    revisionOfVersion: "",
    revisionDiff: [],
    workNotes: emptyWorkNotes(),
    notes: [],
    history: [],
  };
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => String(item)).filter(Boolean);
}

function normalizeReviewForm(raw: unknown): DocumentReviewForm {
  const base = emptyReviewForm();
  if (!raw || typeof raw !== "object") return base;
  const data = raw as Record<string, unknown>;
  const checked: Record<string, boolean> = {};
  if (data.confirmChecked && typeof data.confirmChecked === "object") {
    for (const [key, value] of Object.entries(data.confirmChecked as Record<string, unknown>)) {
      checked[key] = value === true;
    }
  }
  const method = asString(data.signatureMethod);
  return {
    confirmChecked: checked,
    signatureMethod:
      method === "系統簽核" || method === "手機／平板簽名" || method === "輸入記名" ? method : "",
    signedName: asString(data.signedName),
    signedAt: asString(data.signedAt),
    signatureNote: asString(data.signatureNote),
  };
}

function normalizeApprovalSteps(raw: unknown): DocumentApprovalStep[] {
  if (!Array.isArray(raw)) return [];
  const steps: DocumentApprovalStep[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const phase = row.phase === "行政審查" ? "行政審查" : "專業審查";
    const decision =
      row.decision === "核准" || row.decision === "退回" ? row.decision : "待審核";
    steps.push({
      phase,
      role: asString(row.role),
      // v1.89.68：流程名詞快照（讀庫時保留，只影響顯示）。
      ...(asString(row.phaseName) ? { phaseName: asString(row.phaseName) } : {}),
      ...(asString(row.assigneeId) ? { assigneeId: asString(row.assigneeId) } : {}),
      ...(asString(row.assigneeName) ? { assigneeName: asString(row.assigneeName) } : {}),
      // v1.89.48：院外專家標記與資格／所屬單位（讀庫時保留）。
      ...(row.assigneeExternal === true ? { assigneeExternal: true } : {}),
      ...(asString(row.assigneeQualification)
        ? { assigneeQualification: asString(row.assigneeQualification) }
        : {}),
      ...(asString(row.assigneeAffiliation)
        ? { assigneeAffiliation: asString(row.assigneeAffiliation) }
        : {}),
      decision,
      ...(asString(row.note) ? { note: asString(row.note) } : {}),
      ...(asString(row.decidedBy) ? { decidedBy: asString(row.decidedBy) } : {}),
      ...(asString(row.decidedAt) ? { decidedAt: asString(row.decidedAt) } : {}),
    });
  }
  return steps;
}

function normalizeHistory(raw: unknown): DocumentHistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => !!item && typeof item === "object")
    .map((row) => ({
      at: asString(row.at),
      actorId: asString(row.actorId),
      actorName: asString(row.actorName),
      action: asString(row.action),
      ...(asString(row.note) ? { note: asString(row.note) } : {}),
    }))
    .filter((entry) => entry.action !== "");
}

/** 防禦性正規化：舊筆／缺欄位的資料讀進來也不炸版，第 1 期欄位缺值補預設。 */
export function normalizeGuidelineDoc(id: string, raw: unknown): GuidelineDoc {
  const data = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const category = asString(data.category);
  const status = asString(data.status);
  const scope = asString(data.scope);
  return {
    id,
    code: asString(data.code),
    name: asString(data.name),
    category: storedDocumentCategory(category, asString(data.code)),
    subCategory: asString(data.subCategory),
    ownerUnit: asString(data.ownerUnit),
    ownerId: asString(data.ownerId),
    ownerName: asString(data.ownerName),
    version: asString(data.version, "v1.0"),
    announceDate: asString(data.announceDate),
    lastRevisionDate: asString(data.lastRevisionDate),
    lastReviewDate: asString(data.lastReviewDate),
    nextReviewDate: asString(data.nextReviewDate),
    status: (DOCUMENT_STATUSES as readonly string[]).includes(status)
      ? (status as DocumentStatus)
      : "草稿",
    scope: scope === "指定單位" ? "指定單位" : "全院",
    scopeUnitCodes: asStringArray(data.scopeUnitCodes),
    attachments: asStringArray(data.attachments),
    revisionSummary: asString(data.revisionSummary),
    relatedIndicatorIds: asStringArray(data.relatedIndicatorIds),
    reviewForm: normalizeReviewForm(data.reviewForm),
    abolishReason: asString(data.abolishReason),
    approvalSteps: normalizeApprovalSteps(data.approvalSteps),
    submittedBy: asString(data.submittedBy),
    submittedByName: asString(data.submittedByName),
    templateKey: asString(data.templateKey),
    reviewGroupId: asString(data.reviewGroupId),
    reviewWorkGroupId: asString(data.reviewWorkGroupId),
    lastReturnReason: asString(data.lastReturnReason),
    returnCount: Number.isFinite(Number(data.returnCount)) ? Math.floor(Number(data.returnCount)) : 0,
    revisionOfVersion: asString(data.revisionOfVersion),
    revisionDiff: asStringArray(data.revisionDiff),
    workNotes: normalizeWorkNotes(data.workNotes),
    notes: normalizeDocNotes(data.notes),
    history: normalizeHistory(data.history),
    createdAt: asString(data.createdAt),
    updatedAt: asString(data.updatedAt),
    createdBy: asString(data.createdBy),
    updatedBy: asString(data.updatedBy),
  };
}

const db = () => getFirebaseDb();

export async function loadGuidelineDocs(): Promise<GuidelineDoc[]> {
  const snapshot = await getDocs(collection(db(), DOCUMENTS_COLLECTION));
  return snapshot.docs
    .map((item) => normalizeGuidelineDoc(item.id, item.data()))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.code.localeCompare(b.code, "zh-Hant", { numeric: true }));
}

export async function saveGuidelineDoc(
  item: GuidelineDoc,
  actor: { id: string; name: string },
  action: string,
  detail = "",
): Promise<void> {
  const { id, ...value } = item;
  const now = new Date().toISOString();
  await setDoc(
    doc(db(), DOCUMENTS_COLLECTION, id),
    { ...value, updatedAt: now, ...(item.createdAt ? {} : { createdAt: now }) },
    { merge: true },
  );
  logAudit(db(), {
    actor: actor.id,
    actorName: actor.name,
    action,
    targetType: "guidelineDoc",
    targetId: id,
    detail: detail || `${item.code}｜${item.name}｜${item.status}`,
  });
}

/**
 * 衛教教材類別批次更正的待辦清單（純函式，可單元測試）：
 * matched＝編號含「護理-衛教」的全部文件；toUpdate＝其中類別尚未為
 * 「衛教教材」者（子類不動）。已是衛教教材者不重寫，保證冪等。
 */
export function planHealthEduCategoryFix(docs: GuidelineDoc[]): {
  matched: GuidelineDoc[];
  toUpdate: GuidelineDoc[];
} {
  const matched = docs.filter((item) => isHealthEduCode(item.code));
  return { matched, toUpdate: matched.filter((item) => item.category !== "衛教教材") };
}

/**
 * 批次更正已入庫文件的衛教教材類別（給文件管理頁按鈕呼叫，v1.89.65 資料層）：
 * Firestore 不支援子字串查詢，故先以既有讀取路徑全量取回
 * （loadGuidelineDocs，與清單同一路徑），再在前端依編號過濾；
 * 只改 category 為「衛教教材」，子類不動；寫入走 setDoc merge
 * （與 saveGuidelineDoc 同一寫入原語、同一 rules，不繞過權限）。
 * 單筆寫入失敗時把該編號列入 failed，不靜默跳過；其餘繼續寫。
 * 冪等：已是衛教教材者不重寫，重跑應為 updated 0、failed []。
 * 注意：本函式簽名不帶操作人，故不寫 auditLogs；按鈕端若需稽核，
 * 請以點擊的管理者身分另記一筆（見 UI 棒）。
 */
export async function batchFixHealthEduCategory(): Promise<{
  matched: number;
  updated: number;
  failed: string[];
}> {
  const docs = await loadGuidelineDocs();
  const { matched, toUpdate } = planHealthEduCategoryFix(docs);
  const failed: string[] = [];
  let updated = 0;
  for (const item of toUpdate) {
    try {
      await setDoc(
        doc(db(), DOCUMENTS_COLLECTION, item.id),
        { category: "衛教教材", updatedAt: new Date().toISOString() },
        { merge: true },
      );
      updated += 1;
    } catch {
      failed.push(item.code);
    }
  }
  return { matched: matched.length, updated, failed };
}

/**
 * 廢止前檢查佔位（第 1 期）：
 * 檢查是否仍有生效中指標引用——第 1 期關聯指標尚未接指標模組，
 * relatedIndicatorIds 為空即通過；第 2 期廢止審核上線後，改由審核流程
 * 列出引用該文件的生效中指標預警清單（規劃書 §3.3），不可直接廢止。
 */
export function abolishPrecheck(item: GuidelineDoc): { ok: boolean; reason: string } {
  if (item.status === "廢止") return { ok: false, reason: "此文件已廢止。" };
  if (item.relatedIndicatorIds.length > 0) {
    return {
      ok: false,
      reason: `仍有 ${item.relatedIndicatorIds.length} 支生效中指標引用此文件，請先處理指標，不可直接廢止。`,
    };
  }
  return { ok: true, reason: "" };
}

/** 清單篩選（抄 filterIndicators 模式：關鍵字＋類別＋狀態，排序另由頁面處理）。
 * status 為「審核流程三種」顯示值（2026-12-06，改以 documentReviewStatusText 比對）：
 * ""＝全部；"--" 相等；"送審中" 前綴比對（送審中：待○○○確認亦命中）；
 * "送審完成，待公告" 相等。rawStatus 為統計卡「新增」專用（嚴格版 status === 草稿，
 * 狀態下拉無此選項）；subCategory 為相等比對，空值＝全部；overdueOnly 為真時
 * 只留 isDocRevisionOverdue 命中的列（定義一，須傳 todayISO，預設為今天）。 */
export function filterGuidelineDocs(
  rows: GuidelineDoc[],
  filters: {
    keyword: string;
    category: string;
    status: string;
    reviewGroupId?: string;
    subCategory?: string;
    rawStatus?: string;
    overdueOnly?: boolean;
    todayISO?: string;
    reviewSettings?: DocumentReviewSettings | DocumentApprovalSettings;
  },
): GuidelineDoc[] {
  const word = filters.keyword.trim().toLowerCase();
  const todayISO = filters.todayISO ?? todayLocalISODate();
  return rows.filter((item) => {
    const text = `${item.code} ${item.name} ${item.ownerUnit} ${item.ownerName} ${item.revisionSummary}`.toLowerCase();
    const reviewStatus = documentReviewStatusText(item);
    const statusOk =
      !filters.status ||
      (filters.status === "送審中" ? reviewStatus.startsWith("送審中") : reviewStatus === filters.status);
    return (
      (!word || text.includes(word)) &&
      (!filters.category || item.category === filters.category) &&
      statusOk &&
      (!filters.reviewGroupId || item.reviewGroupId === filters.reviewGroupId) &&
      (!filters.subCategory || item.subCategory === filters.subCategory) &&
      (!filters.rawStatus || item.status === filters.rawStatus) &&
      (!filters.overdueOnly || isDocRevisionOverdue(item, todayISO, filters.reviewSettings))
    );
  });
}
