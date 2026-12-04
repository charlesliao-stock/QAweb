/**
 * Word 檔（.docx）全文抽取（文件管理第 5 期 Word 批次匯入用）：
 * mammoth 走瀏覽器版（mammoth.browser.js，支援 { arrayBuffer }；主入口
 * lib/index.js 只認 { path }／{ buffer }，瀏覽器下無法用）。
 * 動態 import，比照 src/lib/sheetFile.ts 的 loadXlsx 快取模式，首屏不載；
 * 載入以模組級 Promise 快取（失敗時清除快取、可重試）。
 */
let mammothPromise: Promise<typeof import("mammoth/mammoth.browser.js")> | null = null;
function loadMammoth(): Promise<typeof import("mammoth/mammoth.browser.js")> {
  if (!mammothPromise) {
    mammothPromise = import("mammoth/mammoth.browser.js").catch((err) => {
      // 載入失敗清除快取，下次操作可重試（不要把失敗的 Promise 留著）
      mammothPromise = null;
      throw err;
    });
  }
  return mammothPromise;
}

/**
 * 抽 .docx 全文（段落＋表格文字，保留段落順序；表格每格各成一段）。
 * 只支援 .docx；.doc（舊版二進位格式）、PDF、圖片不在此處理。
 */
export async function extractDocxText(file: File): Promise<string> {
  let mammoth: Awaited<ReturnType<typeof loadMammoth>>;
  try {
    mammoth = await loadMammoth();
  } catch {
    throw new Error("Word 解析元件載入失敗，請檢查網路連線後再試一次");
  }
  const arrayBuffer = await file.arrayBuffer();
  const result = await mammoth.extractRawText({ arrayBuffer });
  return result.value;
}
