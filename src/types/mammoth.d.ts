/**
 * mammoth 瀏覽器版型別（mammoth 無內建型別、@types/mammoth 只覆蓋主入口）：
 * 文件管理 Word 批次匯入用動態 import("mammoth/mammoth.browser.js")，
 * 僅用到 extractRawText。
 */
declare module "mammoth/mammoth.browser.js" {
  export function extractRawText(input: { arrayBuffer: ArrayBuffer }): Promise<{
    value: string;
    messages: { type: string; message: string }[];
  }>;
}
