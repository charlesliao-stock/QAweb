/**
 * 客戶端 IP 取得（v1.89.11，稽核登入歷程用）。
 * 純前端 SPA、Spark 無後端，IP 只能向第三方服務查詢（api.ipify.org）。
 * 原則：取不到絕不擋登入——timeout 約 2.5 秒、任何失敗都回空字串；
 * 與 signIn 並行發出，不 await 它。
 * 注意：ipify 回的是出口／NAT IP，院內多人可能共用同一 IP，識別價值有限；
 * IP 存完整、顯示亦完整（v1.89.12 起不再遮罩末段，maskIp 已刪除）。
 */

const IP_SERVICE_URL = "https://api.ipify.org?format=json";
const IP_TIMEOUT_MS = 2500;

/** 取客戶端出口 IP；逾時或任何失敗回 ""，不拋錯。 */
export async function getClientIp(): Promise<string> {
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), IP_TIMEOUT_MS);
    try {
      const res = await fetch(IP_SERVICE_URL, { signal: controller.signal });
      if (!res.ok) return "";
      const data = (await res.json()) as { ip?: unknown };
      return typeof data.ip === "string" ? data.ip.slice(0, 45) : "";
    } finally {
      window.clearTimeout(timer);
    }
  } catch {
    return "";
  }
}
