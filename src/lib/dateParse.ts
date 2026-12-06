/**
 * 共用匯入日期解析（零依賴純函式；v1.89.34 自 documents.ts 抽出，
 * 供文件匯入與指標匯入兩路共用，避免 documents.ts ↔ import.ts 循環依賴）。
 *
 * 匯入用日期解析（v1.89.26，文件匯入 Excel／Word 兩路共用；v1.89.34 起指標匯入亦共用）：
 * toISODate 只認 YYYY-MM-DD，Excel 日期格（未開 cellDates 時為序號，如 46331）
 * 與斜線／民國年等寫法全被丟成空字串（見 doc_list_import_fix_plan.md §2）。
 * 本函式接受：YYYY-MM-DD、YYYY/M/D、YYYY.M.D、YYYY-M-D（月日 1–2 位）、
 * YYYYMMDD、日期＋時間尾巴（2024-01-15 00:00／2024-01-15T00:00:00）、
 * 民國年（113/01/15、113-1-15、113.01.15、113年1月15日、民國113年1月15日）、
 * 中文年月日（2024年1月15日）、Excel 日期序號（29580–73415，＝1981-01-01～2100-12-31，
 * 與 import.ts parseReviewDate 同範圍同換算，UTC 計避免時區推日前一天）、全形數字／標點。
 * 只有年月（YYYY/MM、YYYY-MM，月 1–2 位）視為當月 1 日（與 parseReviewDate 一致；
 * 3.xlsx 實檔 1,082 格是此寫法，見 doc_reimport_dates_issue.md §8）。
 * 其餘（空值、無效日期如 2024-02-30、超出範圍的序號）回空字串，呼叫端列警告。
 * 注意：toISODate 本身不改——其他用途（到期日運算、工作備註等）仍走嚴格路徑，
 * 只有匯入解析改用本函式。
 */
export function parseImportDate(value: string): string {
  const raw = value.trim();
  if (!raw) return "";
  const t = raw
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[／－．]/g, (c) =>
      c === "／" ? "/" : c === "－" ? "-" : ".",
    )
    .replace(/\s+/g, " ")
    .trim();
  const strict = (y: number, m: number, d: number): string => {
    if (m < 1 || m > 12 || d < 1 || d > 31) return "";
    const date = new Date(Date.UTC(y, m - 1, d));
    if (
      date.getUTCFullYear() !== y ||
      date.getUTCMonth() !== m - 1 ||
      date.getUTCDate() !== d
    )
      return "";
    return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  };
  // 民國年中文：民國113年1月15日／113年1月15日
  let m = /^(?:民國)?(\d{1,3})年(\d{1,2})月(\d{1,2})日?$/.exec(t);
  if (m) return strict(Number(m[1]) + 1911, Number(m[2]), Number(m[3]));
  // 西元中文：2024年1月15日
  m = /^(\d{4})年(\d{1,2})月(\d{1,2})日?$/.exec(t);
  if (m) return strict(Number(m[1]), Number(m[2]), Number(m[3]));
  // 去掉時間尾巴（2024-01-15 00:00／2024-01-15T00:00:00／2024/01/15 00:00）
  const datePart = t.split(/[ T]/)[0];
  // 西元年月日：YYYY-MM-DD／YYYY/M/D／YYYY.M.D（月日 1–2 位）
  m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(datePart);
  if (m) return strict(Number(m[1]), Number(m[2]), Number(m[3]));
  // 民國年斜線／橫線／點：113/01/15、113-1-15、113.01.15（2–3 位年＋1911）
  m = /^(\d{2,3})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(datePart);
  if (m) return strict(Number(m[1]) + 1911, Number(m[2]), Number(m[3]));
  // YYYYMMDD：20240115
  m = /^(\d{4})(\d{2})(\d{2})$/.exec(datePart);
  if (m) return strict(Number(m[1]), Number(m[2]), Number(m[3]));
  // 只有年月：YYYY/MM、YYYY-MM、YYYY.M（月 1–2 位），視為當月 1 日
  // （與 parseReviewDate 一致；月超出 1–12 時 strict 回空字串）。
  m = /^(\d{4})[-/.](\d{1,2})$/.exec(datePart);
  if (m) return strict(Number(m[1]), Number(m[2]), 1);
  // Excel 日期序號：4–5 位數字，範圍同 parseReviewDate（29580–73415）
  m = /^\d{4,5}$/.exec(datePart);
  if (m) {
    const n = Number(m[0]);
    if (n < 29580 || n > 73415) return "";
    const d = new Date(Date.UTC(1970, 0, 1) + (n - 25569) * 86400 * 1000);
    return strict(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }
  return "";
}
