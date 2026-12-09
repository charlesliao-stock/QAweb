/**
 * 審核表逐關進行 wizard（v1.89.34，示意圖 shen-he-biao-shi-yi-tu）：
 * 純函式層，不碰 DB／rules／設定模型。
 *
 * 六關固定順序（v1–v3）：申請單位填寫 → 確認事項 → 民眾簽名 → 專業審查 → 行政審查 → 公告。
 * 五關固定順序（v4，2026-12-09，Q1 A）：申請單位填寫 → 確認事項 → 專業審查1
 * （2 位專家）→ 專業審查2（督導）→ 行政審查；民眾簽名不再獨立一關，
 * 併入確認事項（只有衛教教材才出現且為必要項目）；公告是召集人手動動作，
 * 不占一關（Q9 B）。
 * 進度一律在前端依案內快照（approvalSteps＋申請欄位＋確認事項狀態＋民眾簽名）計算；
 * 不適用的關卡／欄位排除在分母之外（`pct: null`），已在審查中的舊案件不受影響
 * （舊案無新欄位時以預設空值計，決定流程不變）。
 *
 * 內容跟著類別走：每類別自己的大綱／編排／確認項目；共通項目為字型、參考資料、
 * 內容、圖／照片／影片／音樂來源（衛教教材的內容多民眾效度）；專業／行政分段
 * 取自案內 approvalSteps 快照，不寫死 Word 流程（二位專家＋護理標準組審查人員）。
 * 欄位顯示以子類設定勾選為準：讀案內 reviewFormFields 快照（建案時以
 * documents.ts resolveReviewFormFields 解析並寫入，設定變更不影響已建案件），
 * 由 `resolveWizardCheckItems(template, reviewCase.reviewFormFields)` 轉接；
 * 快照為空／舊案時全部顯示。欄位設定模型唯一來源是 documents.ts，本檔不另訂。
 *
 * v1.89.47（2026-12-07，審查流程新需求 1）：確認事項只呈現與該文件類別
 * 相關的項目供勾選，其他類別的項目不出現，也不再呈現「不適用」選項；
 * 進度改按顯示的適用項目計算（全部勾選完才算完成）。舊「不適用」機制
 * （isCheckItemDefaultNotApplicable／checklist.notApplicable 標記）已移除：
 * 子類對不上的大綱變體直接不列出，不再以「預設不適用」計入分母；
 * 舊案 formChecklist 內的 notApplicable 標記僅作資料相容保留，進度計算
 * 不再採計（該項目未勾選即計為未完成，顯示與否以子類篩選為準）。
 * 類別對照以送審設定六類為準（見 SubCategoryFlowSettings
 * REVIEW_SUBMISSION_TARGETS）：專科照護標準＝照護標準／專科、
 * 照護標準(管路)＝照護標準／管路，其餘四類以類別 key 對照；
 * 大綱變體以 appliesToSubCategories 對照子類（子類為空或無法對應時
 * 全部顯示，不擅自排除）。
 */
import {
  REQUIRED_REVIEW_CHECK_ITEM_IDS,
  REVIEW_CONFIRM_ITEMS,
  REVIEW_FORM_FLOW_KINDS,
  documentCategoryTarget,
  normalizeReviewFormCheckSubItems,
  normalizeReviewFormSignatureFields,
  resolveReviewFormItems,
  resolveReviewFormMatrixItems,
  type DocumentApprovalSettings,
  type DocumentApprovalStep,
  type ReviewCheckItemGroup,
  type ReviewFormCheckSubItem,
  type ReviewFormFieldSettings,
  type ReviewFormMatrixItem,
  type ReviewFormSignatureField,
} from "./documents";
import type { ReviewCase, ReviewFormSignatureState } from "./reviewCases";

/** 六關 id（示意圖順序；v4 以 professional1／professional2 取代 public／professional）。 */
export type WizardStepId =
  | "apply"
  | "confirm"
  | "public"
  | "professional"
  | "professional1"
  | "professional2"
  | "admin"
  | "publish";

export const WIZARD_STEP_LABELS: { id: WizardStepId; label: string }[] = [
  { id: "apply", label: "申請單位填寫" },
  { id: "confirm", label: "確認事項" },
  { id: "public", label: "民眾簽名" },
  { id: "professional", label: "專業審查" },
  { id: "admin", label: "行政審查" },
  { id: "publish", label: "公告" },
];

/** v4 五關（Q1 A）：民眾簽名併入確認事項，不獨立成關。 */
export const V4_WIZARD_STEP_LABELS: { id: WizardStepId; label: string }[] = [
  { id: "apply", label: "申請單位填寫" },
  { id: "confirm", label: "確認事項" },
  { id: "professional1", label: "專業審查1" },
  { id: "professional2", label: "專業審查2" },
  { id: "admin", label: "行政審查" },
];

/** 確認事項必要項目（v4：不可勾不適用；其餘項目可勾不適用，見 confirmStepProgress）。 */
export const REQUIRED_CHECK_ITEM_IDS: readonly string[] = REQUIRED_REVIEW_CHECK_ITEM_IDS;

/** 確認項目群組（與 documents.ts REVIEW_CONFIRM_ITEMS 對應）。 */
export type ReviewFormCheckGroup = ReviewCheckItemGroup;

export interface ReviewFormCheckItem {
  id: string;
  group: ReviewFormCheckGroup;
  /** specific＝類別專屬（大綱／編排／日期），common＝共通項目。 */
  kind: "specific" | "common";
  text: string;
  /**
   * 僅適用於列出的子類（例：專科大綱只適用子類「專科」）。
   * 未列時一律適用；子類為空或無法對應時亦視為適用（不擅自排除，改由人工標不適用）。
   */
  appliesToSubCategories?: string[];
  /**
   * 是否可勾不適用（v1.89.56，Q4 B：逐項開關，存於設定／案件快照）；
   * 未填＝可勾（必要項目除外，見 confirmStepProgress 與正規化）。
   */
  canBeNotApplicable?: boolean;
  /**
   * 子項目（v1.89.58）：確認內容的子確認項目，適用類別／流程繼承父項；
   * 建案快照跟著父項存，舊案無此欄位時視為無子項目（相容）。
   */
  subItems?: ReviewFormCheckSubItem[];
  /**
   * 簽名欄（v1.89.60，Q3–Q6）：掛在確認項目下的民眾手寫簽名欄，可多個；
   * 建案快照跟著父項存，舊案無此欄位時視為無簽名欄（相容）。
   * 每個簽名欄算一個進度單位，必填、沒簽不算完成；本身不可勾不適用，
   * 父項勾不適用時整列含簽名欄一起算不適用。
   */
  signatureFields?: ReviewFormSignatureField[];
}

export interface ReviewFormTemplate {
  category: string;
  items: ReviewFormCheckItem[];
  /** 僅衛教教材有民眾簽名關。 */
  publicSignature: boolean;
  /** 公告方式（依送審項目）。 */
  publishChannel: string;
  publishNote?: string;
}

const FONT_ITEM: ReviewFormCheckItem = {
  id: "font",
  group: "字型",
  kind: "common",
  text: "字型正確：中文字型一律為「標楷體」，英文及數字字型一律為「Times New Roman」。",
};
const REFERENCES_ITEM: ReviewFormCheckItem = {
  id: "references",
  group: "參考資料",
  kind: "common",
  text: "參考資料書寫正確：若為文獻須依 APA 第七版格式書寫（中文不須英譯，不須 doi）。",
};
const CONTENT_ITEM: ReviewFormCheckItem = {
  id: "content",
  group: "內容",
  kind: "common",
  text: "內容正確、簡潔、流暢。",
};
const FORMAT_SIZE_ITEM: ReviewFormCheckItem = {
  id: "format-size",
  group: "編排",
  kind: "specific",
  text: "字型大小：標題 18 號、文件名稱 16 號、內文 14 號。表格內文 12 號，可緊縮文字。",
};
const FORMAT_MARGIN_ITEM: ReviewFormCheckItem = {
  id: "format-margin",
  group: "編排",
  kind: "specific",
  text: "版面邊界：依 ISO 標準文件範本規範。",
};
const DATE_STD_ITEM: ReviewFormCheckItem = {
  id: "date-rule",
  group: "日期",
  kind: "specific",
  text: "修訂時，修訂與審閱日期相同；審閱時，審閱日期更新。",
};
const MEDIA_COPYRIGHT_ITEM: ReviewFormCheckItem = {
  id: "media-copyright",
  group: "圖／照片／影片／音樂來源",
  kind: "common",
  text: "有繪圖／拍照者，須附著作權轉讓同意書。",
};
const MEDIA_PORTRAIT_ITEM: ReviewFormCheckItem = {
  id: "media-portrait",
  group: "圖／照片／影片／音樂來源",
  kind: "common",
  text: "拍照內有拍攝模特，須附肖像授權同意書（照片、影片中可直接或間接識別特定人物時）。",
};

const KM_CHANNEL = "護理標準組公告知識管理系統（KM）";

/**
 * 各類別審核表模板（示意圖 CATS 大綱／編排／確認事項）。
 * 注意：示意圖另有「作業標準」一類，程式 DOCUMENT_CATEGORIES 目前無此類別
 * （repo 內亦無「作業標準」字串），此處仍備妥模板——資料若出現該類別即自動套用，
 * 不另行新增類別（類別增減由推版前確認事項決定）。
 */
export const REVIEW_FORM_TEMPLATES: Record<string, ReviewFormTemplate> = {
  照護標準: {
    category: "照護標準",
    items: [
      {
        id: "outline-specialty",
        group: "大綱",
        kind: "specific",
        text: "專科照護標準：定義、病因、臨床表徵／併發症、診斷／檢查、治療、整體性護理目標、護理評估、護理照護原則（護理健康問題、護理原則）、參考資料。",
        appliesToSubCategories: ["專科"],
      },
      {
        id: "outline-technical-std",
        group: "大綱",
        kind: "specific",
        text: "技術標準：目的、設備與用物、程序、圖片說明、參考資料。",
        appliesToSubCategories: ["技術"],
      },
      {
        id: "outline-tubing",
        group: "大綱",
        kind: "specific",
        text: "管路照護標準：目的、設備與用物、程序、護理照護原則、圖片說明、參考資料。",
        appliesToSubCategories: ["管路"],
      },
      FORMAT_SIZE_ITEM,
      FORMAT_MARGIN_ITEM,
      DATE_STD_ITEM,
      MEDIA_COPYRIGHT_ITEM,
      MEDIA_PORTRAIT_ITEM,
      FONT_ITEM,
      REFERENCES_ITEM,
      CONTENT_ITEM,
    ],
    publicSignature: false,
    publishChannel: KM_CHANNEL,
  },
  護理技術: {
    category: "護理技術",
    items: [
      {
        id: "outline-technical",
        group: "大綱",
        kind: "specific",
        text: "技術標準：目的、設備與用物、程序、圖片說明、參考資料。",
      },
      {
        id: "outline-instrument",
        group: "大綱",
        kind: "specific",
        text: "儀器類：目的、設備與用物、操作程序、操作注意事項、日常清潔維護、參考資料。",
      },
      FORMAT_SIZE_ITEM,
      FORMAT_MARGIN_ITEM,
      DATE_STD_ITEM,
      MEDIA_COPYRIGHT_ITEM,
      MEDIA_PORTRAIT_ITEM,
      FONT_ITEM,
      REFERENCES_ITEM,
      CONTENT_ITEM,
    ],
    publicSignature: false,
    publishChannel: KM_CHANNEL,
  },
  作業指導書: {
    category: "作業指導書",
    items: [
      {
        id: "outline-guide",
        group: "大綱",
        kind: "specific",
        text: "作業指導書：參考文件管制中心作業規範。",
      },
      {
        id: "outline-procedure",
        group: "大綱",
        kind: "specific",
        text: "共同類、程序書降階：目的、適用範圍、名詞定義、流程圖、內容、圖片、參考資料。",
      },
      FORMAT_SIZE_ITEM,
      FORMAT_MARGIN_ITEM,
      DATE_STD_ITEM,
      MEDIA_COPYRIGHT_ITEM,
      MEDIA_PORTRAIT_ITEM,
      FONT_ITEM,
      REFERENCES_ITEM,
      CONTENT_ITEM,
    ],
    publicSignature: false,
    publishChannel: "公告 KM，並登錄文件管制中心",
    publishNote: "與照護標準不同：多一道文件管制中心登錄。",
  },
  作業標準: {
    category: "作業標準",
    items: [
      {
        id: "outline-qc",
        group: "大綱",
        kind: "specific",
        text: "品管類：目的、適用範圍、作業內容、附件、參考資料。",
      },
      FORMAT_SIZE_ITEM,
      FORMAT_MARGIN_ITEM,
      DATE_STD_ITEM,
      MEDIA_COPYRIGHT_ITEM,
      MEDIA_PORTRAIT_ITEM,
      FONT_ITEM,
      REFERENCES_ITEM,
      CONTENT_ITEM,
    ],
    publicSignature: false,
    publishChannel: KM_CHANNEL,
  },
  護理指標: {
    category: "護理指標",
    items: [
      {
        id: "outline-tensteps",
        group: "大綱",
        kind: "specific",
        text: "護理指標：Ten steps（負責單位、照護範圍、照護面、標準依據、閾值、資料收集、評值、採取行動、評估活動之有效性、溝通）及審核表（含指標項目、審核結果及細項指標審核指引）。",
      },
      {
        id: "format-indicator-size",
        group: "編排",
        kind: "specific",
        text: "字型大小：標題 16 號、內文 12 號。Ten steps 內文段落間距採固定行高 20 點；審核指引至少 11 號，可緊縮文字。",
      },
      {
        id: "format-indicator-margin",
        group: "編排",
        kind: "specific",
        text: "版面邊界：Ten steps 為上下 1.5cm、左右 2cm；審核表不拘、可採直式或橫式。",
      },
      {
        id: "date-indicator-row",
        group: "日期",
        kind: "specific",
        text: "制定／審閱／修訂日期標示成同一列，保留最新的日期：西元年（4 位數）／月（2 位數）。",
      },
      {
        id: "date-indicator-revise",
        group: "日期",
        kind: "specific",
        text: "修訂時，修訂與審閱日期相同，標為：制定：2020/08；修訂、審閱：2022/12。",
      },
      {
        id: "date-indicator-review",
        group: "日期",
        kind: "specific",
        text: "審閱時，修訂與審閱分別標為：制定：2020/08；修訂：2021/12；審閱：2022/10。",
      },
      MEDIA_COPYRIGHT_ITEM,
      MEDIA_PORTRAIT_ITEM,
      FONT_ITEM,
      REFERENCES_ITEM,
      CONTENT_ITEM,
    ],
    publicSignature: false,
    publishChannel: "公告 KM，並登錄品管審查排程",
    publishNote: "與照護標準不同：公告後排入定期審查排程。",
  },
  衛教教材: {
    category: "衛教教材",
    items: [
      {
        id: "outline-edu",
        group: "大綱",
        kind: "specific",
        text: "衛教教材：參見「健康識能友善教材審查指引」。",
      },
      {
        id: "format-edu",
        group: "編排",
        kind: "specific",
        text: "衛教教材：健康識能友善教材審核指引－版面編排與設計。",
      },
      {
        id: "font",
        group: "字型",
        kind: "common",
        text: "字型與字級依健康識能友善教材審核指引規定，內容易讀、段落分明。",
      },
      {
        id: "public-validity",
        group: "衛教表面效度",
        kind: "common",
        text: "民眾閱讀後對教材內容、字義能了解，並於下方民眾簽名欄簽名。",
      },
      {
        id: "media-source",
        group: "圖／照片／影片／音樂來源",
        kind: "common",
        text: "圖／照片／影片／音樂來源已註明。",
      },
      MEDIA_COPYRIGHT_ITEM,
      MEDIA_PORTRAIT_ITEM,
      {
        id: "references",
        group: "參考資料",
        kind: "common",
        text: "參考資料書寫正確：若為文獻須依 APA 第七版格式書寫（中文不須英譯，不須 doi）。",
      },
      {
        id: "content",
        group: "內容",
        kind: "common",
        text: "內容正確、簡潔、流暢，用語適合民眾閱讀。",
      },
    ],
    publicSignature: true,
    publishChannel: "公告 KM，並上架民眾衛教專區",
    publishNote: "與照護標準不同：另上架供民眾取閱。",
  },
};

/** 通用模板（未知類別 fallback：共通項目＋通用大綱，不寫死任一類別內容）。 */
export const GENERIC_REVIEW_FORM_TEMPLATE: ReviewFormTemplate = {
  category: "",
  items: [
    {
      id: "outline-generic",
      group: "大綱",
      kind: "specific",
      text: "大綱正確（依該類別規範）。",
    },
    FORMAT_SIZE_ITEM,
    FORMAT_MARGIN_ITEM,
    DATE_STD_ITEM,
    FONT_ITEM,
    REFERENCES_ITEM,
    CONTENT_ITEM,
  ],
  publicSignature: false,
  publishChannel: KM_CHANNEL,
};

/** 依類別取模板；未知類別用通用模板（不擋流程、不寫死）。 */
export function resolveReviewFormTemplate(category: string): ReviewFormTemplate {
  return REVIEW_FORM_TEMPLATES[category.trim()] ?? GENERIC_REVIEW_FORM_TEMPLATE;
}

/**
 * Word 2024 版確認項目預設清單（v1.89.56，§7.3 定稿來源：
 * workspace/user/files/202401_____-.docx「護理標準文件審查表」，
 * 表單版本 2024/01）。程式版 REVIEW_FORM_TEMPLATES 只作對照，不得當成定稿。
 * 與程式版的文字差異（§7.4）：
 * - media-copyright：補上攝影／錄音（Word：有繪圖／拍照／攝影／錄音者）。
 * - media-portrait：採 Word 寫法（含聲音、其他個人資料與註1）。
 * - date-rule：加 Word 前綴「制定／修訂／審閱日期正確：」。
 * - font：去程式前綴「字型正確：」，採 Word 原文（衛教版字型文字不同，不覆蓋）。
 * - outline-specialty：採 Word 原文（「治療整體性護理目標」無頓號，照原文貼上）。
 * 程式多出的兩項（§7.5 第 2 點，待使用者確認是否保留）：衛教
 * media-source「圖／照片／影片／音樂來源已註明」與衛教版 content
 * 「用語適合民眾閱讀」，本版先保留原樣、不得靜默刪除。
 * 範例填寫值（護理-腫瘤-3-0029、非黑色素瘤皮膚癌照護標準、9B、廖O凱、
 * 114/10/31）不得出現在預設清單。
 */
const WORD_TEXT_OVERRIDES: { id: string; from: string; to: string }[] = [
  {
    id: "media-copyright",
    from: "有繪圖／拍照者，須附著作權轉讓同意書。",
    to: "有繪圖／拍照／攝影／錄音者，須附著作權轉讓同意書。",
  },
  {
    id: "media-portrait",
    from: "拍照內有拍攝模特，須附肖像授權同意書（照片、影片中可直接或間接識別特定人物時）。",
    to: "拍照／攝影內有拍攝模特註1，須附肖像授權同意書（註1：照片、影片中有聲音、其他個人資料，可以被直接或間接識別是特定人物時）。",
  },
  {
    id: "date-rule",
    from: "修訂時，修訂與審閱日期相同；審閱時，審閱日期更新。",
    to: "制定／修訂／審閱日期正確：修訂時，修訂與審閱日期相同；審閱時，審閱日期更新。",
  },
  {
    id: "font",
    from: "字型正確：中文字型一律為「標楷體」，英文及數字字型一律為「Times New Roman」。",
    to: "中文字型一律為「標楷體」，英文及數字字型一律為「Times New Roman」。",
  },
  {
    id: "outline-specialty",
    from: "專科照護標準：定義、病因、臨床表徵／併發症、診斷／檢查、治療、整體性護理目標、護理評估、護理照護原則（護理健康問題、護理原則）、參考資料。",
    to: "專科照護標準：定義、病因、臨床表徵／併發症、診斷／檢查、治療整體性護理目標、護理評估、護理照護原則（護理健康問題、護理原則）、參考資料。",
  },
];

function withWordText(template: ReviewFormTemplate): ReviewFormTemplate {
  return {
    ...template,
    items: template.items.map((item) => {
      const override = WORD_TEXT_OVERRIDES.find(
        (entry) => entry.id === item.id && entry.from === item.text,
      );
      return {
        ...item,
        ...(override ? { text: override.to } : {}),
        canBeNotApplicable: !REQUIRED_CHECK_ITEM_IDS.includes(item.id),
      };
    }),
  };
}

/** Word 2024 版各類別審核表模板（預設清單；公告管道維持程式現行區分，見 §7.4 第 8 點）。 */
export const WORD_REVIEW_FORM_TEMPLATES: Record<string, ReviewFormTemplate> = Object.fromEntries(
  Object.entries(REVIEW_FORM_TEMPLATES).map(([key, template]) => [key, withWordText(template)]),
);

/** 依類別取 Word 2024 版模板；未知類別用通用模板（Word 文字版）。 */
export function resolveWordReviewFormTemplate(category: string): ReviewFormTemplate {
  return (
    WORD_REVIEW_FORM_TEMPLATES[category.trim()] ?? withWordText(GENERIC_REVIEW_FORM_TEMPLATE)
  );
}

/**
 * Word 2024 版預設矩陣（v1.89.57）：把各類別 Word 模板攤平成一張矩陣，
 * 列順依八群（大綱→編排→日期→字型→參考資料→內容→衛教表面效度→
 * 圖／照片／影片／音樂來源）。
 * - 同 id＋同文字合併為一列（適用類別聯集，如字型列適用五類）；
 *   同 id 不同文字分列（如「字型」一般版與衛教版、「內容」一般版與衛教版）。
 * - 子類變體只屬於對應子類的標籤（專科大綱只勾專科照護標準，管路大綱只勾
 *   照護標準(管路)）；無子類限制者屬於該類別的全部標籤。
 * - 流程預設全選（Word 表不分流程）；是否不適用預設可勾，必要項目鎖定不可勾。
 * - 適用類別標籤以參數傳入（六類＋「作業標準」）；子類變體的
 *   appliesToSubCategories 不帶入矩陣（標籤已編碼子類）。
 */
export function buildDefaultReviewFormMatrix(
  categoryLabels: readonly string[],
): ReviewFormMatrixItem[] {
  const rows: ReviewFormMatrixItem[] = [];
  const byKey = new Map<string, ReviewFormMatrixItem>();
  for (const label of categoryLabels) {
    const target = documentCategoryTarget(label);
    const template = resolveWordReviewFormTemplate(target.category);
    for (const item of template.items) {
      // 子類變體只屬於對應子類的標籤；無子類的標籤不收子類變體
      //（例：護理指標不收專科大綱）。
      if (item.appliesToSubCategories?.length) {
        if (!target.subCategory) continue;
        if (!item.appliesToSubCategories.includes(target.subCategory)) continue;
      }
      const key = `${item.id}\n${item.text}`;
      const existing = byKey.get(key);
      if (existing) {
        if (!existing.appliesToCategories.includes(label)) {
          existing.appliesToCategories.push(label);
        }
        continue;
      }
      const row: ReviewFormMatrixItem = {
        id: item.id,
        group: item.group,
        kind: item.kind,
        text: item.text,
        appliesToCategories: [label],
        appliesToFlows: [...REVIEW_FORM_FLOW_KINDS],
        canBeNotApplicable: !REQUIRED_CHECK_ITEM_IDS.includes(item.id),
      };
      byKey.set(key, row);
      rows.push(row);
    }
  }
  const groupOrder = new Map(
    (REVIEW_CONFIRM_ITEMS as readonly string[]).map((group, index) => [group, index]),
  );
  return rows.sort(
    (a, b) => (groupOrder.get(a.group) ?? 99) - (groupOrder.get(b.group) ?? 99),
  );
}

/**
 * 生效的確認項目（v1.89.57）：矩陣優先（標籤＋流程比對），矩陣無命中時退回
 * 舊版每類別設定（子類→類別→預設），再無則沿用 Word 2024 預設清單。
 * kind 為案件流程（制定／修訂／廢止／審閱；審閱視同修訂）；未傳不過濾流程。
 * 回傳複本，呼叫端可再調整。
 */
export function resolveEffectiveReviewCheckItems(
  settings: DocumentApprovalSettings | null | undefined,
  category: string,
  subCategory: string,
  kind = "",
): ReviewFormCheckItem[] {
  const matrix = resolveReviewFormMatrixItems(settings, category, subCategory, kind);
  if (matrix) return matrix.map((item) => ({ ...item }));
  const stored = resolveReviewFormItems(settings, category, subCategory);
  if (stored) return stored.map((item) => ({ ...item }));
  return resolveWordReviewFormTemplate(category).items.map((item) => ({ ...item }));
}

/**
 * 依案件快照取審核表模板（v1.89.56，Q4 B）：建案時已快照確認項目文字者
 * 用快照文字（管理員改寫後舊案不跟著變）；無快照的舊案沿用程式常數
 * （建案當時的文字）。公告管道／民眾簽名關沿用程式模板。
 */
export function resolveCaseReviewFormTemplate(
  checkItems: ReviewFormCheckItem[] | null | undefined,
  category: string,
): ReviewFormTemplate {
  const base = resolveReviewFormTemplate(category);
  if (!checkItems || checkItems.length === 0) return base;
  return { ...base, items: checkItems.map((item) => ({ ...item })) };
}

/** 正規化案件快照的確認項目（缺 id／空文字者捨棄，必要項目鎖定不可不適用；
 * v1.89.58：群組名稱自由文字，子項目跟著父項保留；舊案無子項目欄位時視為無子項目）。 */
export function normalizeReviewCheckItems(raw: unknown): ReviewFormCheckItem[] {
  if (!Array.isArray(raw)) return [];
  const out: ReviewFormCheckItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as Record<string, unknown>;
    const id = typeof row.id === "string" ? row.id.trim() : "";
    const text = typeof row.text === "string" ? row.text.trim() : "";
    if (!id || !text) continue;
    const group = typeof row.group === "string" ? row.group.trim() : "";
    if (!group) continue;
    const applies = Array.isArray(row.appliesToSubCategories)
      ? (row.appliesToSubCategories as unknown[])
          .filter((item): item is string => typeof item === "string" && item.trim() !== "")
          .map((item) => item.trim())
      : [];
    const locked = REQUIRED_CHECK_ITEM_IDS.includes(id);
    const subItems = normalizeReviewFormCheckSubItems(row.subItems);
    const signatureFields = normalizeReviewFormSignatureFields(row.signatureFields);
    out.push({
      id,
      group,
      kind: row.kind === "common" ? "common" : "specific",
      text,
      ...(applies.length > 0 ? { appliesToSubCategories: applies } : {}),
      canBeNotApplicable: locked ? false : row.canBeNotApplicable !== false,
      ...(subItems.length > 0 ? { subItems } : {}),
      ...(signatureFields.length > 0 ? { signatureFields } : {}),
    });
  }
  return out;
}

/**
 * 確認事項進度計算單位（v1.89.58）：父項＋其子項目各算一單位，
 * 一律以 id 識別（群組改名不影響進度；子項目繼承父項適用範圍，
 * 計進度、可勾不適用）。
 * v1.89.60：每個簽名欄亦算一單位（kind="signature"，parentId 為所屬父項 id）；
 * 簽名欄本身不可勾不適用（canBeNotApplicable=false、required 預設 true），
 * 父項勾不適用時整列含簽名欄一起算不適用（見 confirmStepProgress）。
 * v1.89.74：父項子項目全部勾不適用時，該列簽名欄免填（不計分母、不進遺漏清單；
 * 見 proposalChecklistProgress 與 isRowSignatureNotApplicable）。
 */
export interface ConfirmProgressUnit {
  id: string;
  canBeNotApplicable: boolean;
  required: boolean;
  /** 簽名欄所屬父項 id（僅 kind="signature" 有值）；v1.89.75 起子項目
   * 亦帶父項 id（僅 kind="check" 的子項目有值），供父項不適用連動判定。 */
  parentId?: string;
  /** "check"＝父項／子項目勾選單位；"signature"＝簽名欄單位。 */
  kind: "check" | "signature";
}

export function flattenConfirmProgressUnits(
  fields: ReviewFormCheckItem[],
): ConfirmProgressUnit[] {
  const units: ConfirmProgressUnit[] = [];
  for (const field of fields) {
    units.push({
      id: field.id,
      canBeNotApplicable: field.canBeNotApplicable !== false,
      required: REQUIRED_CHECK_ITEM_IDS.includes(field.id),
      kind: "check",
    });
    for (const sub of field.subItems ?? []) {
      units.push({
        id: sub.id,
        canBeNotApplicable: sub.canBeNotApplicable !== false,
        required: false,
        parentId: field.id,
        kind: "check",
      });
    }
    for (const sig of field.signatureFields ?? []) {
      units.push({
        id: sig.id,
        canBeNotApplicable: false,
        required: sig.required !== false,
        parentId: field.id,
        kind: "signature",
      });
    }
  }
  return units;
}

/**
 * 列級簽名欄是否因「不適用」而免填（v1.89.74）：
 * - 既有規則：所屬父項勾不適用（且父項非必要、可勾不適用）時，整列含簽名欄
 *   一起算不適用（v1.89.60；必要父項勾不適用時父項與簽名欄皆不算完成）。
 * - 新增：父項有子項目且全部子項目都勾不適用時，該列的簽名欄也不適用。
 *   （回報案例：民眾那格是「內容正確、簡潔、流暢」下的子項目，父項為必要
 *   項目不能勾不適用，舊規則只認父項，子項全勾不適用也擋不住簽名欄。）
 *   子項目未全勾不適用（例如一個已勾、一個不適用）時簽名欄仍必填。
 * 免填的簽名欄不計入進度分母、不算未完成、不進遺漏清單；取消不適用後
 * 自動恢復必填（本函式純以當下狀態判定）。
 */
export function isRowSignatureNotApplicable(
  items: ReviewFormCheckItem[],
  checklist: ReviewFormChecklistState[],
  parentId: string,
): boolean {
  const item = items.find((entry) => entry.id === parentId);
  if (!item) return false;
  const stateById = new Map(checklist.map((row) => [row.id, row]));
  if (
    stateById.get(parentId)?.notApplicable === true &&
    !REQUIRED_CHECK_ITEM_IDS.includes(parentId) &&
    item.canBeNotApplicable !== false
  )
    return true;
  const subs = item.subItems ?? [];
  if (subs.length === 0) return false;
  return subs.every((sub) => stateById.get(sub.id)?.notApplicable === true);
}

/**
 * 案級民眾簽名是否因「不適用」而免填（v1.89.74）：所屬確認項目
 * 「public-validity」（衛教表面效度）勾不適用時，案級民眾簽名也不適用。
 * （民眾那格若是子項目、非 public-validity 父項，本函式認不出來——
 *  子項 id 無法對應回民眾概念，故不以文字比對硬認；該情形仍須填案級簽名。）
 */
export function isPublicSignatureNotApplicable(
  checklist: ReviewFormChecklistState[],
): boolean {
  return checklist.some((row) => row.id === "public-validity" && row.notApplicable === true);
}

/**
 * 確認事項「不適用」切換連動（v1.89.75；提案 Modal 與 wizard 共用同一
 * helper，兩邊行為一致）：
 * - 勾不適用：父項＋全部子項一起變不適用（checked=false、notApplicable=true），
 *   子項灰階、不可勾選、不計進度；父項的簽名欄亦隨之免填（見
 *   isRowSignatureNotApplicable 規則 A／B，計分不另改，兩規則不打架）。
 * - 取消不適用：父項與全部子項恢復為未勾選、未不適用（不自動恢復成已勾選，
 *   也不保留舊的不適用狀態）；簽名欄隨之恢復必填。
 * - 只切單一子項時不動父項與其他子項；必要項目不可勾不適用（UI 本來就不
 *   顯示該按鈕，誤傳時原樣回傳）。
 * 舊狀態（父項已不適用、子項仍未勾選／未不適用）由 proposalChecklistProgress
 * 另行視同不適用（見 isDone），不依賴本函式重寫舊資料。
 */
export function toggleChecklistNotApplicable(
  items: ReviewFormCheckItem[],
  checklist: ReviewFormChecklistState[],
  id: string,
): ReviewFormChecklistState[] {
  const target = items.find((entry) => entry.id === id);
  const current = checklist.find((row) => row.id === id);
  const nextNA = !(current?.notApplicable ?? false);
  // 必要父項不可勾不適用。
  if (target && REQUIRED_CHECK_ITEM_IDS.includes(target.id)) return checklist;
  // 非父項（子項或未知 id）：只切自己。
  if (!target) {
    if (!current) return [...checklist, { id, checked: false, notApplicable: true }];
    return checklist.map((row) =>
      row.id === id ? { ...row, notApplicable: !row.notApplicable, checked: false } : row,
    );
  }
  const touched = new Set([id, ...(target.subItems ?? []).map((entry) => entry.id)]);
  const next = checklist.map((row) =>
    touched.has(row.id) ? { ...row, checked: false, notApplicable: nextNA } : row,
  );
  for (const touchId of touched) {
    if (!next.some((row) => row.id === touchId)) {
      next.push({ id: touchId, checked: false, notApplicable: nextNA });
    }
  }
  return next;
}

/**
 * 簽名欄是否算完成（v1.89.60，Q6 A）：
 * 手寫圖＋簽名人姓名皆有才算簽了；圖或姓名任一為空即未完成。
 * 與案級 publicSignature 分開算（不同 id、不同單位，不重複計算、不互相覆蓋）。
 */
export function isReviewFormSignatureDone(
  state: ReviewFormSignatureState | undefined,
): boolean {
  if (!state) return false;
  return isFilled(state.imageDataUrl ?? "") && isFilled(state.signerName ?? "");
}

/**
 * 案內快照轉接為 wizard 確認項目（唯一欄位設定模型見 documents.ts）：
 * - 設定為 null／undefined（舊案無快照）→ 全部項目顯示。
 * - confirmItems 以群組為 key（與 REVIEW_CONFIRM_ITEMS 同名）；群組值為 false 即濾掉該群組
 *   全部項目，未列／未知 key 不影響顯示（與 documents.visibleConfirmItems 同一規則）。
 * - 快照建案時已套用「衛教表面效度只限衛教教材」強制規則，此處不再重算。
 * - v1.89.47（新需求 1）：只顯示與該子類相關的項目——大綱變體有
 *   appliesToSubCategories 時，只列出包含本案子類者（子類為空或無法對應時
 *   全部顯示，不擅自排除）；不再呈現「不適用」選項，進度按顯示項目計算。
 */
export function resolveWizardCheckItems(
  template: ReviewFormTemplate,
  settings?: ReviewFormFieldSettings | null,
  subCategory = "",
): ReviewFormCheckItem[] {
  const sub = subCategory.trim();
  // 子類為空，或無法對應到任一已知子類時，全部顯示，不擅自排除。
  const knownSubCategories = new Set(
    template.items.flatMap((item) => item.appliesToSubCategories ?? []),
  );
  const subApplies = sub !== "" && knownSubCategories.has(sub);
  return template.items.filter((item) => {
    if (settings?.confirmItems?.[item.group] === false) return false;
    if (!item.appliesToSubCategories) return true;
    if (!subApplies) return true;
    return item.appliesToSubCategories.includes(sub);
  });
}

/**
 * 提案當場填審核表的進度（v1.89.63，Q1 A）：與 wizard 第 2 關 v4 計分完全一致
 * （父項＋子項目各一單位、簽名欄各一單位、必要項目不可勾不適用、父項勾不適用
 * 時整列含簽名欄一起算不適用；衛教教材另計案級民眾簽名 1 單位）。
 * v1.89.74：父項子項目全部勾不適用時該列簽名欄免填（不計分母、不進遺漏清單）；
 * 案級民眾簽名所屬項目 public-validity 勾不適用時案級簽名亦免填。
 * v1.89.75：父項勾不適用時全部子項視同不適用（UI 切換由
 * toggleChecklistNotApplicable 一併寫入；舊狀態父項已不適用、子項尚未跟著改
 * 時，計分亦視同不適用，不進遺漏清單）。
 * 提案 Modal 以此判定送出鈕是否放行；confirmStepProgress 的 v4 分支亦走此
 * 函式，兩邊計分永遠一致。
 */
export interface ProposalChecklistProgress {
  done: number;
  total: number;
  complete: boolean;
  reasons: string[];
  /** 未完成單位清單（v1.89.73）：id＋群組＋文字＋定位用 targetId，供提案 Modal
   * 送出時列出遺漏清單、點按跳轉、紅框標示。只含顯示出來的項目。 */
  missing: ProposalChecklistMissing[];
}

/** 提案確認事項未完成單位（v1.89.73）。 */
export interface ProposalChecklistMissing {
  /** 單位 id（父項／子項目／簽名欄 id；案級民眾簽名為 "public"）。 */
  id: string;
  kind: "check" | "signature" | "public";
  group: string;
  text: string;
  /** Modal 內定位用 DOM id（`proposal-check-<id>`）。 */
  targetId: string;
  /** 簽名欄所屬父項 id（僅 kind="signature" 有值）。 */
  parentId?: string;
}

export function proposalChecklistProgress(args: {
  items: ReviewFormCheckItem[];
  checklist: ReviewFormChecklistState[];
  formSignatures?: ReviewFormSignatureState[];
  publicSignatureNeeded: boolean;
  publicSignature?: PublicSignatureState | null;
}): ProposalChecklistProgress {
  const { items, checklist, formSignatures, publicSignatureNeeded, publicSignature } = args;
  const stateById = new Map(checklist.map((row) => [row.id, row]));
  const sigById = new Map((formSignatures ?? []).map((sig) => [sig.fieldId, sig]));
  const units = flattenConfirmProgressUnits(items);
  const isDone = (unit: ConfirmProgressUnit): boolean => {
    if (unit.kind === "signature") {
      if (isReviewFormSignatureDone(sigById.get(unit.id))) return true;
      if (unit.parentId) {
        const parentRow = stateById.get(unit.parentId);
        const parentUnit = units.find((entry) => entry.id === unit.parentId);
        if (
          parentRow?.notApplicable === true &&
          parentUnit &&
          !parentUnit.required &&
          parentUnit.canBeNotApplicable !== false
        )
          return true;
      }
      return false;
    }
    const row = stateById.get(unit.id);
    if (row?.checked === true) return true;
    if (
      row?.notApplicable === true &&
      !unit.required &&
      unit.canBeNotApplicable !== false
    )
      return true;
    // v1.89.75：父項勾不適用時，子項視同不適用（舊狀態父項已不適用、子項
    // 尚未跟著改時亦然；UI 切換時由 toggleChecklistNotApplicable 一併寫入）。
    if (unit.parentId) {
      const parentRow = stateById.get(unit.parentId);
      const parentUnit = units.find((entry) => entry.id === unit.parentId);
      if (
        parentRow?.notApplicable === true &&
        parentUnit &&
        !parentUnit.required &&
        parentUnit.canBeNotApplicable !== false
      )
        return true;
    }
    return false;
  };
  // v1.89.74：子項目全勾不適用的列級簽名欄不計入進度分母、不算未完成、
  // 不進遺漏清單（isRowSignatureNotApplicable 規則 B；規則 A 父項不適用
  // 仍沿既有做法算完成、留在分母，見 test-v1.89.60 check 9）。
  // 取消不適用後自動恢復必填（純以當下狀態判定）。
  const exemptSignatureIds = new Set<string>();
  for (const unit of units) {
    if (unit.kind !== "signature" || !unit.parentId) continue;
    const parentItem = items.find((entry) => entry.id === unit.parentId);
    const subs = parentItem?.subItems ?? [];
    if (
      subs.length > 0 &&
      subs.every((sub) => stateById.get(sub.id)?.notApplicable === true)
    ) {
      exemptSignatureIds.add(unit.id);
    }
  }
  const countedUnits = units.filter((unit) => !exemptSignatureIds.has(unit.id));
  // v1.89.74：案級民眾簽名所屬項目 public-validity 勾不適用時也不計入。
  const publicExempt = isPublicSignatureNotApplicable(checklist);
  const signatureDone =
    !publicSignatureNeeded ||
    publicExempt ||
    (publicSignature?.contentUnderstood === true &&
      publicSignature?.wordingUnderstood === true &&
      isFilled(publicSignature?.signerName ?? "") &&
      isFilled(publicSignature?.signedAt ?? ""));
  const total =
    countedUnits.length + (publicSignatureNeeded && !publicExempt ? 1 : 0);
  const done =
    countedUnits.filter(isDone).length +
    (publicSignatureNeeded && !publicExempt && signatureDone ? 1 : 0);
  const reasons: string[] = [];
  if (total > done) reasons.push(`確認事項尚有 ${total - done} 項未完成（含不適用）`);
  if (publicSignatureNeeded && !publicExempt && !signatureDone)
    reasons.push("民眾簽名尚未完成");
  // v1.89.73：未完成單位逐項列出（群組＋文字＋定位 targetId），供提案 Modal
  // 送出時顯示遺漏清單、點按跳轉。只算顯示出來的項目（items 已篩選）。
  const itemByUnit = new Map<string, { group: string; text: string; parentId?: string }>();
  for (const item of items) {
    itemByUnit.set(item.id, { group: item.group, text: item.text });
    for (const sub of item.subItems ?? []) {
      itemByUnit.set(sub.id, { group: item.group, text: sub.text, parentId: item.id });
    }
    for (const sig of item.signatureFields ?? []) {
      itemByUnit.set(sig.id, {
        group: item.group,
        text: `${item.text}：${sig.title}（尚未簽名）`,
        parentId: item.id,
      });
    }
  }
  const missing: ProposalChecklistMissing[] = countedUnits
    .filter((unit) => !isDone(unit))
    .map((unit) => {
      const info = itemByUnit.get(unit.id);
      return {
        id: unit.id,
        kind: unit.kind,
        group: info?.group ?? "",
        text: info?.text ?? unit.id,
        targetId: `proposal-check-${unit.id}`,
        ...(unit.parentId ? { parentId: unit.parentId } : {}),
      };
    });
  if (publicSignatureNeeded && !publicExempt && !signatureDone) {
    const missingParts: string[] = [];
    if (publicSignature?.contentUnderstood !== true) missingParts.push("「教材內容能了解」尚未勾選");
    if (publicSignature?.wordingUnderstood !== true) missingParts.push("「教材字義能了解」尚未勾選");
    if (!isFilled(publicSignature?.signerName ?? "")) missingParts.push("民眾簽名姓名尚未填寫");
    if (!isFilled(publicSignature?.signedAt ?? "")) missingParts.push("簽屬日尚未填寫");
    missing.push({
      id: "public",
      kind: "public",
      group: "民眾簽名",
      text: `民眾簽名：${missingParts.join("；") || "尚未完成"}`,
      targetId: "proposal-check-public",
    });
  }
  return { done, total, complete: total === done, reasons, missing };
}

/** 審核表確認事項逐項狀態（存於 ReviewCase.formChecklist）。 */
export interface ReviewFormChecklistState {
  id: string;
  checked: boolean;
  notApplicable: boolean;
}

/** 民眾簽名狀態（存於 ReviewCase.publicSignature；僅衛教教材適用）。 */
export interface PublicSignatureState {
  readerName: string;
  readDate: string;
  contentUnderstood: boolean;
  wordingUnderstood: boolean;
  signerName: string;
  method: "打字" | "手寫";
  signedAt: string;
}

/** 簽核方式：指定人員登入後確認；無法指定者（舊案專家關無指派）以簽名／打字簽核。 */
export function reviewAuthMode(step: DocumentApprovalStep): "login" | "sign" {
  return step.role === "專家" && !step.assigneeId ? "sign" : "login";
}

export interface WizardStepProgress {
  id: WizardStepId;
  label: string;
  /** null＝本案不適用，不列入總進度分母。 */
  pct: number | null;
  done: number;
  total: number;
  detail: string;
}

export interface WizardProgress {
  steps: WizardStepProgress[];
  /** 總進度：適用關（排除 null 與公告關）平均，四捨五入；無適用關為 0。 */
  overall: number;
  /** 全部適用關皆 100%（公告條件達成，待核准生效）。 */
  publishable: boolean;
  /** 案件已核准生效（視為已公告）。 */
  published: boolean;
}

function isFilled(value: string): boolean {
  return value.trim() !== "";
}

function applyStepProgress(reviewCase: ReviewCase): WizardStepProgress {
  // v4（Q2 A／Q3 A）：影響範圍整欄刪除、修訂內容改選填；第 1 關必填只剩
  // 編號、主題（廢止另加廢止理由）。
  if ((reviewCase.flowVersion ?? "v1") === "v4") {
    const required: { label: string; value: string }[] = [
      { label: "編號", value: reviewCase.targetCode },
      { label: "主題", value: reviewCase.targetName },
    ];
    if (reviewCase.kind === "廢止") {
      required.push({ label: "廢止理由", value: reviewCase.abolishReason });
    }
    const done = required.filter((field) => isFilled(field.value)).length;
    const pct = Math.round((done / required.length) * 100);
    return {
      id: "apply",
      label: "申請單位填寫",
      pct,
      done,
      total: required.length,
      detail: `${done} / ${required.length} 項必填已填`,
    };
  }
  // 必填：編號、主題、影響範圍；理由依 kind（修訂→修訂內容、廢止→廢止理由；
  // 審閱說明可空，不計分母）。
  const required: { label: string; value: string }[] = [
    { label: "編號", value: reviewCase.targetCode },
    { label: "主題", value: reviewCase.targetName },
    { label: "影響範圍", value: reviewCase.impactScope },
  ];
  if (reviewCase.kind === "修訂") {
    required.push({ label: "修訂內容與理由", value: reviewCase.revisionContent });
  } else if (reviewCase.kind === "廢止") {
    required.push({ label: "廢止理由", value: reviewCase.abolishReason });
  }
  const done = required.filter((field) => isFilled(field.value)).length;
  const pct = Math.round((done / required.length) * 100);
  return {
    id: "apply",
    label: "申請單位填寫",
    pct,
    done,
    total: required.length,
    detail: `${done} / ${required.length} 項必填已填`,
  };
}

function confirmStepProgress(
  fields: ReviewFormCheckItem[],
  checklist: ReviewFormChecklistState[],
  opts?: {
    flowVersion?: string;
    template?: ReviewFormTemplate;
    publicSignature?: PublicSignatureState | null;
    /** 列級簽名欄狀態（v1.89.60；與案級 publicSignature 分開算）。 */
    formSignatures?: ReviewFormSignatureState[];
  },
): WizardStepProgress {
  const stateById = new Map(checklist.map((row) => [row.id, row]));
  const sigById = new Map((opts?.formSignatures ?? []).map((sig) => [sig.fieldId, sig]));
  // v4（Q1／Q2 規格第 2 關）：非指定項目可勾不適用——勾不適用即算完成，
  // 但必要項目（內容正確、簡潔、流暢；衛教教材表面效度）不可勾不適用，
  // 勾了也不算完成。民眾簽名併入本關：衛教教材另計 1 項（簽名完成才算）。
  // v1.89.58：進度單位＝父項＋子項目（flattenConfirmProgressUnits），
  // 一律以 id 識別，群組改名不影響進度。
  // v1.89.63：計分與提案 Modal 共用 proposalChecklistProgress，兩邊一致。
  if (opts?.flowVersion === "v4") {
    const { done, total } = proposalChecklistProgress({
      items: fields,
      checklist,
      formSignatures: opts?.formSignatures,
      publicSignatureNeeded: opts.template?.publicSignature === true,
      publicSignature: opts.publicSignature,
    });
    const pct = total === 0 ? 100 : Math.round((done / total) * 100);
    return {
      id: "confirm",
      label: "確認事項",
      pct,
      done,
      total,
      detail: `${done} / ${total} 項已完成（含不適用）`,
    };
  }
  // v1.89.47：只計顯示的適用項目（fields 已由 resolveWizardCheckItems 依子類
  // 篩選）；不再有「不適用」分母排除，舊 notApplicable 標記不採計。
  // v1.89.58：子項目同樣計入分母（無子項目的舊案不受影響）。
  // v1.89.60：簽名欄同樣計入分母（簽了才算完成；舊案無簽名欄不受影響）。
  const units = flattenConfirmProgressUnits(fields);
  const total = units.length;
  const done = units.filter((unit) =>
    unit.kind === "signature"
      ? isReviewFormSignatureDone(sigById.get(unit.id))
      : stateById.get(unit.id)?.checked === true,
  ).length;
  const pct = total === 0 ? 100 : Math.round((done / total) * 100);
  return {
    id: "confirm",
    label: "確認事項",
    pct,
    done,
    total,
    detail: `${done} / ${total} 項已勾選`,
  };
}

function publicStepProgress(
  template: ReviewFormTemplate,
  signature: PublicSignatureState | null | undefined,
  flowVersion?: string,
): WizardStepProgress {
  // v4：民眾簽名併入確認事項，不獨立成關（pct null，不計入進度）。
  if (flowVersion === "v4") {
    return {
      id: "public",
      label: "民眾簽名",
      pct: null,
      done: 0,
      total: 0,
      detail: "已併入確認事項・不獨立成關",
    };
  }
  if (!template.publicSignature) {
    return {
      id: "public",
      label: "民眾簽名",
      pct: null,
      done: 0,
      total: 0,
      detail: "不適用・不計入進度",
    };
  }
  // 3 項：內容能了解、字義能了解、簽名（打字或手寫擇一）。
  const parts = [
    signature?.contentUnderstood === true,
    signature?.wordingUnderstood === true,
    isFilled(signature?.signerName ?? "") && isFilled(signature?.signedAt ?? ""),
  ];
  const done = parts.filter(Boolean).length;
  return {
    id: "public",
    label: "民眾簽名",
    pct: Math.round((done / parts.length) * 100),
    done,
    total: parts.length,
    detail: `${done} / ${parts.length} 項完成`,
  };
}

function phaseStepProgress(
  id: WizardStepId,
  label: string,
  steps: DocumentApprovalStep[],
  phase: "專業審查" | "行政審查",
  roles?: string[],
): WizardStepProgress {
  const rows = steps.filter(
    (step) => step.phase === phase && (!roles || roles.includes(step.role)),
  );
  if (rows.length === 0) {
    return { id, label, pct: null, done: 0, total: 0, detail: "不適用・不計入進度" };
  }
  const done = rows.filter((step) => step.decision === "核准").length;
  return {
    id,
    label,
    pct: Math.round((done / rows.length) * 100),
    done,
    total: rows.length,
    detail: `${done} / ${rows.length} 關已通過`,
  };
}

/**
 * 送組長完成判定（v2，Q1；純函式）：
 * 以 computeWizardProgress 的「內容關」（申請單位填寫／確認事項／民眾簽名）為準，
 * 適用關皆 100% 才算完成；專業／行政審查段與公告關不列入（它們發生在送組長之後）。
 * - 非衛教類民眾簽名不適用（pct null）不計入；衛教教材須三項全完成。
 * - 確認事項顯示項目為 0 時該關 pct 為 100，算完成。
 * - 廢止案（Q3）：只要廢止理由有填即算完成，其餘項目不用填。
 * 本函式只判定「內容是否完成」，不檢查狀態／送件人——送件閘門由
 * reviewCases.submitCaseToLeader 執行（狀態須為待完成內容、須為提出人或管理員）。
 */
export interface ReviewFormReadiness {
  ready: boolean;
  reasons: string[];
  progress: WizardProgress;
}

export function isReviewFormReadyForLeader(
  reviewCase: ReviewCase,
  opts: { template: ReviewFormTemplate; fields: ReviewFormCheckItem[]; subCategory: string },
): ReviewFormReadiness {
  const progress = computeWizardProgress({
    reviewCase,
    template: opts.template,
    fields: opts.fields,
    checklist: reviewCase.formChecklist,
    publicSignature: reviewCase.publicSignature,
    formSignatures: reviewCase.formSignatures,
    subCategory: opts.subCategory,
  });
  if (reviewCase.kind === "廢止") {
    const ready = reviewCase.abolishReason.trim() !== "";
    return {
      ready,
      reasons: ready ? [] : ["請填寫廢止理由"],
      progress,
    };
  }
  const reasons: string[] = [];
  // v4：內容關只剩申請單位填寫／確認事項（民眾簽名已併入確認事項，
  // 不再單獨列 public 關）；v3（含）以前維持 apply／confirm／public。
  const contentIds =
    (reviewCase.flowVersion ?? "v1") === "v4" ? ["apply", "confirm"] : ["apply", "confirm", "public"];
  for (const step of progress.steps) {
    if (!contentIds.includes(step.id)) continue;
    if (step.pct === null) continue;
    if (step.pct !== 100) reasons.push(`「${step.label}」尚未完成（${step.detail}）`);
  }
  return { ready: reasons.length === 0, reasons, progress };
}

/**
 * 六關進度（純函式）：`fields` 為 `resolveWizardCheckItems` 轉接後的顯示欄位
 * （v1.89.47：已依子類篩選為適用項目）；`checklist`／`publicSignature`
 * 取自案內快照（舊案無欄位時傳空值即可）。
 * 公告關不計入總進度分母（pct 為 null，狀態另以 publishable／published 呈現）。
 * subCategory 保留於參數型別供呼叫端相容（篩選已在 resolveWizardCheckItems
 * 完成，此處不再使用）。
 */
export function computeWizardProgress(args: {
  reviewCase: ReviewCase;
  template: ReviewFormTemplate;
  fields: ReviewFormCheckItem[];
  checklist: ReviewFormChecklistState[];
  publicSignature?: PublicSignatureState | null;
  /** 列級簽名欄狀態（v1.89.60；未傳視為無簽名）。 */
  formSignatures?: ReviewFormSignatureState[];
  subCategory: string;
}): WizardProgress {
  const { reviewCase, template, fields, checklist, publicSignature, formSignatures } = args;
  const isV4 = (reviewCase.flowVersion ?? "v1") === "v4";
  const apply = applyStepProgress(reviewCase);
  const confirm = confirmStepProgress(fields, checklist, {
    flowVersion: reviewCase.flowVersion ?? "v1",
    template,
    publicSignature,
    formSignatures,
  });
  const pub = publicStepProgress(template, publicSignature, reviewCase.flowVersion ?? "v1");
  if (isV4) {
    // v4 五關：專業審查拆為 1（2 位專家）／2（督導）；公告不占一關，
    // 由召集人在行政審查通過後手動按公告鈕（決定關「公告」在行政段內）。
    const professional1 = phaseStepProgress(
      "professional1",
      "專業審查1",
      reviewCase.approvalSteps,
      "專業審查",
      ["專家"],
    );
    const professional2 = phaseStepProgress(
      "professional2",
      "專業審查2",
      reviewCase.approvalSteps,
      "專業審查",
      ["督導"],
    );
    const admin = phaseStepProgress("admin", "行政審查", reviewCase.approvalSteps, "行政審查");
    const steps = [apply, confirm, professional1, professional2, admin];
    const applicable = steps.filter((step) => step.pct !== null);
    const overall =
      applicable.length === 0
        ? 0
        : Math.round(applicable.reduce((sum, step) => sum + (step.pct ?? 0), 0) / applicable.length);
    const publishable =
      applicable.length > 0 && applicable.every((step) => step.pct === 100);
    return { steps, overall, publishable, published: reviewCase.status === "核准生效" };
  }
  const professional = phaseStepProgress(
    "professional",
    "專業審查",
    reviewCase.approvalSteps,
    "專業審查",
  );
  const admin = phaseStepProgress("admin", "行政審查", reviewCase.approvalSteps, "行政審查");
  const publish: WizardStepProgress = {
    id: "publish",
    label: "公告",
    pct: null,
    done: 0,
    total: 0,
    detail: "全部適用關完成後公告",
  };
  const steps = [apply, confirm, pub, professional, admin, publish];
  const applicable = steps.filter((step) => step.id !== "publish" && step.pct !== null);
  const overall =
    applicable.length === 0
      ? 0
      : Math.round(applicable.reduce((sum, step) => sum + (step.pct ?? 0), 0) / applicable.length);
  const publishable =
    applicable.length > 0 && applicable.every((step) => step.pct === 100);
  return { steps, overall, publishable, published: reviewCase.status === "核准生效" };
}
