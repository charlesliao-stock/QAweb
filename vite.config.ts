import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "VITE_");
  const get = (key: string): string => process.env[key] ?? env[key] ?? "";

  // 防呆（v1.89.78）：正式建置若帶了 Firebase 設定（代表要部署正式站），
  // 卻沒帶雙寫設定，產出的站台會默默變成只剩 Firebase、Supabase 無法啟用
  // （2026-12-11 本機手動重建部署即因此覆蓋掉 CI 的雙寫版）。
  // 這種情況直接擋下建置；真的要只用 Firebase，請明確設定 VITE_DB_MODE=firebase。
  // 完全沒帶任何設定（測試建置）或 VM 練習模式不受影響。
  if (mode === "production" && get("VITE_FIREBASE_API_KEY") !== "") {
    const dbMode = get("VITE_DB_MODE");
    if (dbMode === "") {
      throw new Error(
        "建置已擋下：有 Firebase 設定但未設定 VITE_DB_MODE，部署後會變成只剩 Firebase、Supabase 無法啟用。" +
          "請設定 VITE_DB_MODE=dual 與 VITE_SUPABASE_URL／VITE_SUPABASE_PUBLISHABLE_KEY（CI 部署已內建，直接推 main 即可）；" +
          "若確定要只用 Firebase，請明確設定 VITE_DB_MODE=firebase。",
      );
    }
    if (dbMode === "dual" && (get("VITE_SUPABASE_URL") === "" || get("VITE_SUPABASE_PUBLISHABLE_KEY") === "")) {
      throw new Error(
        "建置已擋下：VITE_DB_MODE=dual 但缺少 VITE_SUPABASE_URL 或 VITE_SUPABASE_PUBLISHABLE_KEY，雙寫無法啟用。",
      );
    }
  }

  return {
    base: mode === "production" ? (env.VITE_BASE_PATH ?? "/QAweb/") : "/",
    plugins: [react()],
    build: {
      outDir: "dist",
      sourcemap: false,
    },
  };
});
