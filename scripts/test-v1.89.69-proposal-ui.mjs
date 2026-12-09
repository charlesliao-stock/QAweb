/**
 * QI v1.89.69 問題 2：提案 Modal 02 審核表確認事項 UI 修正
 * （v1.89.67 改動不完整，三個已驗證缺陷）：
 *
 * 1. 02 區展開後本體照示意圖重做：分組標頭「{分組} · 類別專屬／共通確認項目」
 *    行內寫法、勾選列沿用 .review-wizard-check-btn／.review-wizard-box、
 *    不適用列加 na 淡化、不適用按鈕小尺寸、子項目往右偏 4 字元、
 *    簽名欄維持姓名輸入框＋手寫板。
 * 2. capa.css 內 .review-wizard-* 規則解除 .my-review-page 作用域
 *    （改不帶祖先前綴），提案 Modal（祖先 .proposal-section）內勾選框／
 *    方框／子項目／簽名板樣式生效；審核作業 wizard 共用同一組規則，
 *    MyReviewPage 側不受影響（launch-notice 等非 wizard 規則仍保留作用域）。
 *    ProposalReviewFormSection 自帶 capa.css import，指標頁亦生效。
 * 3. 兩頁提案 Modal 內 02 區移到 03 專家區之前，恢復 01→02→03→04 順序。
 * 4. 兩頁提案 Modal 寬度 80%（使用者追加，不用 wide／medium 固定寬），
 *    放得下長審核表＋簽名板＋專家選擇器。
 * 5. 審核流程設定頁制定／修訂卡改直向、兩卡字體大 2 級（使用者追加）。
 * 6. 版號升為 1.89.69；不動問題 1 範圍。
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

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
function has(src, frag, msg) {
  assert(src.includes(frag), msg);
}
function lacks(src, frag, msg) {
  assert(!src.includes(frag), msg);
}

const docsPage = readFileSync(resolve(ROOT, "src/features/DocumentsPage.tsx"), "utf8");
const indicatorsPage = readFileSync(
  resolve(ROOT, "src/features/IndicatorOverviewPage.tsx"),
  "utf8",
);
const sectionSrc = readFileSync(
  resolve(ROOT, "src/features/ProposalReviewFormSection.tsx"),
  "utf8",
);
const capaCss = readFileSync(resolve(ROOT, "src/features/capa/capa.css"), "utf8");
const dialogsCss = readFileSync(resolve(ROOT, "src/styles/dialogs.css"), "utf8");
const uiTsx = readFileSync(resolve(ROOT, "src/components/ui.tsx"), "utf8");
const flowSettingsPage = readFileSync(
  resolve(ROOT, "src/features/ReviewFlowSettingsPage.tsx"),
  "utf8",
);
const reviewCss = readFileSync(resolve(ROOT, "src/styles/review.css"), "utf8");
const myReviewSrc = readFileSync(resolve(ROOT, "src/features/MyReviewPage.tsx"), "utf8");
const versionTs = readFileSync(resolve(ROOT, "src/version.ts"), "utf8");
const packageJson = readFileSync(resolve(ROOT, "package.json"), "utf8");

/** 取提案 Modal 本體（{reviewFormTarget && ( … 下一個 </Modal>），避開頁首註解內的 01–04 字串。 */
function proposalModalBody(src, name) {
  const start = src.indexOf("{reviewFormTarget && (");
  assert(start >= 0, `${name}頁應有提案 Modal（reviewFormTarget）`);
  const modalOpen = src.indexOf("<Modal", start);
  assert(modalOpen >= 0, `${name}頁提案 Modal 應有 <Modal`);
  const end = src.indexOf("</Modal>", modalOpen);
  assert(end > modalOpen, `${name}頁提案 Modal 應有結尾 </Modal>`);
  return { head: src.slice(modalOpen, modalOpen + 400), body: src.slice(modalOpen, end) };
}

/* ---------------- 1. 區段順序 01→02→03→04（兩頁） ---------------- */

check("兩提案頁：Modal 內順序為 01 說明 → 02 確認事項 → 03 專家 → 04 附件", () => {
  for (const [name, src] of [
    ["文件", docsPage],
    ["指標", indicatorsPage],
  ]) {
    const { body } = proposalModalBody(src, name);
    const i01 = body.indexOf('01{" "}');
    const i02 = body.indexOf("<ProposalReviewFormSection");
    const i03 = body.indexOf("03 專家審查");
    const i04 = body.indexOf("04 送審附件");
    assert(i01 >= 0, `${name}頁 Modal 應有 01 說明區`);
    assert(i02 >= 0, `${name}頁 Modal 應有 02 確認事項區（共用元件）`);
    assert(i03 >= 0, `${name}頁 Modal 應有 03 專家審查區`);
    assert(i04 >= 0, `${name}頁 Modal 應有 04 送審附件區`);
    assert(
      i01 < i02 && i02 < i03 && i03 < i04,
      `${name}頁 Modal 順序應為 01→02→03→04，實為 01@${i01}、02@${i02}、03@${i03}、04@${i04}`,
    );
  }
  has(sectionSrc, "02 審核表確認事項", "確認事項區標題應為 02 審核表確認事項");
});

/* ---------------- 2. Modal 寬度 80%（使用者追加，不用 wide／medium） ---------------- */

check("兩提案頁：提案 Modal 寬度 80%，長審核表＋簽名板＋專家選擇器放得下", () => {
  for (const [name, src] of [
    ["文件", docsPage],
    ["指標", indicatorsPage],
  ]) {
    const { head } = proposalModalBody(src, name);
    assert(
      head.includes("width80"),
      `${name}頁提案 Modal 應傳 width80（80% 寬）`,
    );
    assert(
      !/^\s*wide\s*$/m.test(head),
      `${name}頁提案 Modal 不應再用 wide 固定寬`,
    );
  }
  has(dialogsCss, ".reviewer-modal.width-80", "width80 應有對應樣式");
  has(dialogsCss, "width: 80vw", "提案 Modal 寬度應為 80vw");
  has(uiTsx, "width80", "Modal 元件應支援 width80 屬性");
});

/* ---------------- 2b. 流程卡直向＋字體大 2 級（使用者追加） ---------------- */

check("審核流程設定頁：制定／修訂卡改直向、兩卡字體大 2 級", () => {
  has(
    flowSettingsPage,
    'className="flow-diagram flow-diagram-vertical" aria-label={`制定／修訂共用流程',
    "制定／修訂流程圖應與廢止流程一樣用 flow-diagram-vertical 直向",
  );
  const verticalCount = (flowSettingsPage.match(/flow-diagram-vertical/g) || []).length;
  assert(verticalCount >= 2, `兩張流程卡都應為直向（目前 ${verticalCount} 處）`);
  has(reviewCss, "font-size: 20px", "流程卡標題應大 2 級（16px → 20px）");
  has(reviewCss, "font-size: 17px", "關卡名稱應大 2 級（13px → 17px）");
  has(reviewCss, "font-size: 15px", "段別徽章應大 2 級（11px → 15px）");
  has(reviewCss, "font-size: 18px", "編號圓圈字體應大 2 級（→ 18px）");
});

/* ---------------- 3. 展開審核表不載入全部指標名稱 ---------------- */

check("展開審核表不載入全部指標名稱：確認事項區只渲染 props 帶入的適用項目", () => {
  has(sectionSrc, "items: ReviewFormCheckItem[]", "確認事項區應以 props items 帶入顯示項目");
  has(sectionSrc, "for (const field of items)", "確認事項區應只走訪 props 帶入的項目");
  lacks(sectionSrc, "loadRefCollection", "確認事項區不應自行載入任何集合（含 indicators 全量）");
  lacks(sectionSrc, "loadAllIndicators", "確認事項區不應載入全部指標");
  lacks(sectionSrc, "reviewFormIndicators", "確認事項區不應持有全量指標清單");
  lacks(sectionSrc, "getDocs(", "確認事項區不應直接查 Firestore");
});

/* ---------------- 4. 勾選框 class 在提案 Modal 作用域內有效 ---------------- */

check("勾選框樣式在提案 Modal 內生效：.review-wizard-* 規則不再限 .my-review-page", () => {
  lacks(capaCss, ".my-review-page .review-wizard", "capa.css 不應再有 .my-review-page 限定的 wizard 規則");
  has(
    capaCss,
    ".review-wizard-check-btn .review-wizard-box{width:21px;height:21px",
    "勾選方框應有無祖先前綴規則（21px 方框＋邊框）",
  );
  has(
    capaCss,
    '.review-wizard-check-btn[aria-pressed="true"] .review-wizard-box{background:#0f766e',
    "勾選後方框應有無祖先前綴的填色規則",
  );
  has(capaCss, ".review-wizard-check{display:flex", "勾選列應有無祖先前綴規則");
  has(capaCss, ".review-wizard-subcheck{margin-left:4em}", "子項目往右偏 4 字元應有無祖先前綴規則");
  has(capaCss, ".review-wizard-group-title{", "分組標頭應有無祖先前綴規則");
  has(capaCss, ".review-wizard-sig-canvas{", "簽名板應有無祖先前綴規則");
  has(capaCss, ".review-wizard-sig-field{margin-left:4em", "簽名欄往右偏應有無祖先前綴規則");
  has(capaCss, ".review-wizard-check.na{opacity:.58}", "不適用淡化應有無祖先前綴規則");
  has(sectionSrc, 'import "./capa/capa.css"', "確認事項區元件應自帶 capa.css（指標頁本身不 import 也生效）");
  has(sectionSrc, 'className="form-field proposal-section"', "確認事項區根節點應為 .proposal-section 作用域");
});

/* ---------------- 5. 02 區本體版式照示意圖 ---------------- */

check("02 區本體：分組標頭行內寫法、勾選列、子項目、簽名欄齊全", () => {
  has(sectionSrc, "{group.group} · {kindLabel}", "分組標頭應為「{分組} · 類別專屬／共通確認項目」行內寫法");
  has(sectionSrc, '"共通確認項目"', "共通分組標頭應為「共通確認項目」");
  has(sectionSrc, '"類別專屬"', "類別專屬分組標頭應為「類別專屬」");
  lacks(sectionSrc, "review-wizard-kind-badge", "提案 02 區不應再用徽章 pill 標頭（改行內寫法）");
  has(sectionSrc, "review-wizard-check-btn", "每項應有勾選按鈕（非原生 checkbox）");
  has(sectionSrc, "review-wizard-box", "每項應有自繪方框");
  has(sectionSrc, "review-wizard-subcheck", "子項目應往右偏");
  has(sectionSrc, '" na"', "不適用列應加 na 淡化");
  has(sectionSrc, "button button-outline button-sm", "不適用按鈕應為小尺寸");
  has(sectionSrc, "review-wizard-sig-canvas", "簽名欄應有手寫板");
  has(sectionSrc, "簽名人姓名（民眾）", "簽名欄應有姓名輸入框");
  has(sectionSrc, "民眾簽名（衛教教材", "衛教教材應有案級民眾簽名區");
  has(sectionSrc, "proposal-required", "必要項目應維持紅字標示");
});

/* ---------------- 6. 審核作業 wizard 側不受影響 ---------------- */

check("審核作業側不受影響：MyReviewPage 仍用同一組 class，非 wizard 規則仍保留作用域", () => {
  has(myReviewSrc, 'className="my-review-page"', "審核作業頁根節點仍為 .my-review-page");
  has(myReviewSrc, "review-wizard-check-btn", "審核作業 wizard 仍用勾選按鈕 class");
  has(myReviewSrc, "review-wizard-box", "審核作業 wizard 仍用方框 class");
  has(myReviewSrc, "review-wizard-group-title", "審核作業 wizard 仍用分組標頭 class");
  has(myReviewSrc, "review-wizard-kind-badge", "審核作業 wizard 仍用徽章 pill（只提案側改行內寫法）");
  has(myReviewSrc, "review-wizard-sig-canvas", "審核作業 wizard 仍用簽名板 class");
  has(capaCss, ".my-review-page .review-launch-notice", "待我審核頁專屬提示仍保留 .my-review-page 作用域");
  has(capaCss, ".my-review-page .review-case-highlight", "待我審核頁專屬醒目框仍保留 .my-review-page 作用域");
});

/* ---------------- 7. 版號升為 1.89.69 ---------------- */

check("版號升為 1.89.69：src/version.ts 與 package.json 一致", () => {
  has(versionTs, 'VERSION = "1.89.69"', "src/version.ts 應為 1.89.69");
  has(packageJson, '"version": "1.89.69"', "package.json 應為 1.89.69");
});

console.log(`\n${pass} checks passed`);
