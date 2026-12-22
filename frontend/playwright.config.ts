import { defineConfig } from "@playwright/test";

const onWindows = process.platform === "win32";
const builtChart = process.env.CHART_SWITCH_BENCHMARK === "build";
const port = Number(process.env.PLAYWRIGHT_PORT ?? "3000");
const live = process.env.CHART_SWITCH_BENCHMARK === "live";
// A relative `goto("/")` must reach production too, not whatever dev server is on the port.
const baseURL = live ? "https://tradingterminal.io.vn" : `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "./tests/browser",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  reporter: "line",
  use: {
    baseURL,
    ...(onWindows ? { channel: "msedge" as const } : {}),
    headless: true,
    viewport: { width: 1440, height: 900 },
    trace: "retain-on-failure",
  },
  webServer: live ? undefined : {
    command: builtChart ? "node tools/chart-switch-benchmark-server.mjs" : onWindows
      ? `npm.cmd run dev -- --hostname 127.0.0.1 --port ${port}`
      : `npm run dev -- --hostname 127.0.0.1 --port ${port}`,
    url: baseURL,
    reuseExistingServer: !builtChart || Boolean(process.env.PLAYWRIGHT_PORT),
    timeout: 120_000,
  },
});
