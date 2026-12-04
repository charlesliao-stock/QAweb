// esbuild 載入 helper（bundle 測試用）。
// 本機 pnpm 隔離佈局下，bare import "esbuild" 解析不到（無 node_modules/esbuild
// 連結），舊 bundle 測試因此直接拋 ERR_MODULE_NOT_FOUND；改為先試 bare import，
// 再從 node_modules/.pnpm/esbuild@* 解析。兩者皆無時印 SKIP 並以 0 退出
//（與 run-tests.mjs「缺少 esbuild 套件 → skip」一致，不偽裝通過）。
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";

const ROOT = process.cwd();
let esbuild = null;
try {
  esbuild = await import("esbuild");
} catch {
  /* bare import 解析不到，改走 .pnpm */
}
if (!esbuild) {
  try {
    const pnpmDir = join(ROOT, "node_modules", ".pnpm");
    for (const d of readdirSync(pnpmDir)) {
      if (!/^esbuild@/.test(d)) continue;
      try {
        const req = createRequire(join(pnpmDir, d, "node_modules", "esbuild", "package.json"));
        esbuild = req("esbuild");
        break;
      } catch {
        /* 繼續找下一個版本 */
      }
    }
  } catch {
    /* 無 .pnpm 目錄 */
  }
}
if (!esbuild || typeof esbuild.build !== "function") {
  console.log("SKIP：找不到 esbuild（bundle 測試需 esbuild，請先 pnpm install）");
  process.exit(0);
}

export const build = esbuild.build;
