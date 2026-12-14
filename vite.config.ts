import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
// @ts-expect-error type error without @types/node package
import process from "node:process";

const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // Read in dev only. These names have no VITE_ prefix, so they never reach the bundle.
  const env = loadEnv(mode, process.cwd(), "");
  const target = env.RANKYFY_API_TARGET || "https://api.rankyfy.com";
  const keys: Record<string, string> = {};
  if (env.RANKYFY_ACCESS_API_KEY && env.RANKYFY_PUBLIC_API_KEY) {
    keys["x-access-api-key"] = env.RANKYFY_ACCESS_API_KEY;
    keys["x-public-api-key"] = env.RANKYFY_PUBLIC_API_KEY;
  }

  return {
    plugins: [react(), tailwindcss()],

    // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
    //
    // 1. prevent Vite from obscuring rust errors
    clearScreen: false,
    // 2. tauri expects a fixed port, fail if that port is not available
    server: {
      port: 1420,
      strictPort: true,
      host: host || false,
      hmr: host
        ? {
            protocol: "ws",
            host,
            port: 1421,
          }
        : undefined,
      watch: {
        // 3. tell Vite to ignore watching `src-tauri`
        ignored: ["**/src-tauri/**"],
      },
      // In dev the app calls /api on this server, which forwards to the
      // backend with the key pair, so the dev origin need not be trusted.
      proxy: {
        "/api": {
          target,
          changeOrigin: true,
          headers: keys,
          configure: (proxy) => {
            proxy.on("proxyReq", (req) => req.removeHeader("origin"));
          },
        },
      },
    },
  };
});
