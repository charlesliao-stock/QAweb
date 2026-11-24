/**
 * 客戶端 IP 取得（v1.89.11，稽核登入歷程用）。
 * 純前端 SPA、Spark 無後端，IP 只能向第三方服務查詢（api.ipify.org）。
 * 原則：取不到絕不擋登入——timeout 約 2.5 秒、任何失敗都回空字串；
 * 與 signIn 並行發出，不 await 它。
 * 注意：ipify 回的是出口／NAT IP，院內多人可能共用同一 IP，識別價值有限；
 * IP 存完整、顯示時遮罩末段（見 maskIp，比照 src/lib/mask.ts 姓名遮罩前例）。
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

/**
 * IP 顯示遮罩（資料庫存完整，畫面只顯示遮罩）：
 * IPv4 遮末段（203.0.113.42 → 203.0.113.xxx）；
 * IPv6 遮末組（2001:db8::1 → 2001:db8::xxxx）；空值顯示 —。
 */
export function maskIp(ip: string): string {
  if (!ip) return "—";
  if (ip.includes(":")) {
    const idx = ip.lastIndexOf(":");
    return `${ip.slice(0, idx + 1)}xxxx`;
  }
  const parts = ip.split(".");
  if (parts.length === 4) return `${parts.slice(0, 3).join(".")}.xxx`;
  return ip;
}
