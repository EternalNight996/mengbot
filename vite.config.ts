import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Connect, Plugin } from "vite";
import { configDefaults, defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { DurationSequencer } from "./scripts/testing/duration-sequencer.ts";
import { hostE2eOnly, portableE2eFiles } from "./scripts/testing/host-e2e.ts";
import { hostTimeout } from "./server/testing/host-timeout.ts";

// The About dialog's version, inlined at build time: the preload bridge is
// absent in dev.
const { version } = JSON.parse(
  readFileSync(fileURLToPath(new URL("./package.json", import.meta.url)), "utf8"),
) as { version: string };

const root = fileURLToPath(new URL(".", import.meta.url));
const workers = Number(process.env.MB_VITEST_WORKERS) || 1;
const page = (file: string) => fileURLToPath(new URL(file, import.meta.url));

/** The window's rail of places loads /rail: rail.html, its own small page, in development as from the server. */
function railPage(): Plugin {
  const rewrite: Connect.NextHandleFunction = (req, _res, next) => {
    if (req.url === "/rail" || req.url?.startsWith("/rail?")) req.url = `/rail.html${req.url.slice("/rail".length)}`;
    next();
  };
  return {
    name: "rail-page",
    configureServer: (server) => void server.middlewares.use(rewrite),
    configurePreviewServer: (server) => void server.middlewares.use(rewrite),
  };
}

const include = [
  "evals/**/*.test.ts",
  "server/**/*.test.ts",
  "electron/**/*.test.mjs",
  "src/**/*.test.ts",
  "shared/**/*.test.ts",
  "companion/**/*.test.ts",
  "connector/**/*.test.ts",
  "scripts/**/*.test.mjs",
  "scripts/**/*.test.ts",
];

export default defineConfig({
  plugins: [react(), tailwindcss(), railPage()],
  build: {
    // orb.html is the real-time voice assistant floating orb's own tiny window (electron/jarvis-orb.mjs); it loads nothing of the app.
    rollupOptions: { input: { index: page("./index.html"), rail: page("./rail.html"), orb: page("./orb.html") } },
  },
  define: {
    __APP_VERSION__: JSON.stringify(version),
  },
  test: {
    environment: "node",
    include,
    // MB_VITEST_E2E=host (CI's Windows and macOS shards) leaves the e2e files that run on Linux only.
    exclude: [...configDefaults.exclude, ...(hostE2eOnly() ? portableE2eFiles(root, include) : [])],
    setupFiles: ["server/testing/setup.ts", "src/testing/all-locales.ts"],
    // One file at a time by default: the suite spawns fake provider CLIs and real
    // harness servers, which a laptop feels. CI sets its runner's count (scripts/ci-scope.mjs).
    fileParallelism: workers > 1,
    maxWorkers: workers,
    // --shard splits the files by recorded CI seconds, not count
    sequence: { sequencer: DurationSequencer },
    // Known flakes in scripts/testing/ci-retry-list.json get two retries in
    // CI only, each reported.
    runner: "./scripts/testing/ci-retry-runner.ts",
    // Doubled on Windows, whose runners are about 1.45x slower.
    testTimeout: hostTimeout(20_000),
    hookTimeout: hostTimeout(30_000),
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  preview: {
    allowedHosts: [".trycloudflare.com"],
  },
  server: {
    // IPv4 explicitly — a bare ::1 bind makes localhost a coin-flip for
    // clients that resolve IPv4 first
    host: "127.0.0.1",
    port: Number(process.env.MB_UI_PORT) || 5199,
    // packager output lands inside the repo — its HTML files must never
    // trigger dev full-page reloads
    watch: {
      // tmp 里是打包解压出来的二进制（adb.exe 之类），在 Windows 上 watch 它们会 EBUSY 把 dev server 打挂。
      ignored: ["**/release/**", "**/build/**", "**/dist/**", "**/dist-*/**", "**/electron/resources/**", "**/tmp/**", "**/.build-tmp/**"],
    },
    // the harness server owns every provider process; the app only ever
    // talks to /api — clients hold no transports
    proxy: {
      "/api": {
        ws: true,
        // 手机用局域网 IP 访问时 HOST 不是 loopback，会被 harness 的 DNS rebinding 防护拒绝；改写成目标地址。
        changeOrigin: true,
        // 隧道会把 X-Forwarded-* / Via / CF-* 带进来，harness 见到就判定"经代理来访"并拒绝；
        // 开发服务器替它剥掉，等于把请求还原成"本机直连"。
        configure: (proxy) => {
          proxy.on("proxyReq", (request) => {
            for (const header of [
              "x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "x-real-ip",
              "via", "cf-connecting-ip", "cf-ray", "cf-visitor", "cdn-loop", "sec-fetch-site", "sec-fetch-mode", "sec-fetch-dest",
            ]) request.removeHeader(header);
            // 隧道域的 Origin/Referer 也会让 harness 判定跨站，改写成它认的本机地址
            request.setHeader("origin", "http://127.0.0.1:8799");
            request.setHeader("referer", "http://127.0.0.1:8799/");
          });
        },
        target: `http://127.0.0.1:${process.env.MB_PORT || process.env.OGB_PORT || 8799}`,
      },
      "/.well-known/mengbot/environment": {
        changeOrigin: true,
        target: `http://127.0.0.1:${process.env.MB_PORT || process.env.OGB_PORT || 8799}`,
      },
    },
  },
});
