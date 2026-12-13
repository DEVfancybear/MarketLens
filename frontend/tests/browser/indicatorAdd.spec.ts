import { expect, test } from "@playwright/test";
import { fulfillIndicatorRuntimeCompute } from "./indicatorRuntimeRoute";

test("catalog intent computes before click and re-add paints without another request", async ({ page }) => {
  const candles = Array.from({ length: 900 }, (_, i) => {
    const open = 1.08 + i * 0.00005;
    return {
      time: 1_704_067_200 + i * 900, open, high: open + 0.00008,
      low: open - 0.00004, close: open + 0.00003, volume: 100 + i,
    };
  });
  await page.route("**/api/v1/mt5/symbols", (route) => route.fulfill({ json: {
    connected: true, source: "playwright", count: 1, streamSymbols: ["EURUSD"],
    symbols: [{
      name: "EURUSD", description: "Euro / US Dollar", digits: 5, visible: true,
      point: 0.00001, spread: 0, trade_mode: 4, currency_base: "EUR", currency_profit: "USD",
    }],
  } }));
  await page.route("**/api/v1/mt5/history?*", (route) => route.fulfill({ json: {
    connected: true, source: "playwright", symbol: "EURUSD", timeframe: "15m", candles,
  } }));
  await page.route("**/api/v1/indicator-runtime/catalog", (route) => route.fulfill({ json: {
    gzipRequests: true,
    indicators: [{
      type: "fixture-pane", name: "Fixture Oscillator", shortTitle: "Fixture Oscillator",
      overlay: false, inputs: [], styles: [], requiresHistoryContext: false, sourceAvailable: false,
    }],
    errors: [],
  } }));
  const requests: Array<string | undefined> = [];
  let release!: () => void;
  const answer = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/v1/indicator-runtime/compute*", async (route) => {
    await answer;
    await fulfillIndicatorRuntimeCompute(route, (payload) => {
      requests.push(payload.indicatorId);
      return {
        result: {
          id: payload.indicatorId,
          series: [{
            key: "value", color: "#ffffff",
            // The legend follows the cursor when the menu closes.
            data: payload.candles?.map(({ time }) => ({ time, value: 59 })),
          }],
        },
        errors: [],
      };
    });
  });

  let catalogRequests = 0;
  let computeRequests = 0;
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path.endsWith("/indicator-runtime/catalog")) catalogRequests++;
    if (path.includes("/indicator-runtime/compute")) computeRequests++;
  });
  await page.goto("/");
  await expect(page.getByTestId("current-price-marker")).toBeVisible({ timeout: 30_000 });
  // Only the shared definitions can load without a selected catalog row.
  await expect.poll(() => catalogRequests).toBe(1);
  expect(computeRequests).toBe(0);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const pane = page.locator("[data-indicator-pane-legend]");
  const value = pane.locator("[data-indicator-status-value]").first();
  const add = button("Fixture Oscillator");
  await button("Indicators").click();
  await expect(add).toBeVisible();
  expect(computeRequests).toBe(0);
  const started = page.waitForRequest("**/api/v1/indicator-runtime/compute*");
  await add.hover();
  expect((await started).headers()["content-encoding"]).toBe("gzip");
  await expect(pane).toHaveCount(0);
  await add.click();
  await expect(pane).toHaveCount(1);
  release();
  await expect(value).toHaveText(/^59(?:\.0+)?$/);
  const first = await pane.getAttribute("data-indicator-pane-legend");
  expect(requests).toEqual([first]);
  await button("Remove indicator").click();
  await expect(pane).toHaveCount(0);

  await button("Indicators").click();
  await add.click();
  await expect(value).toHaveText(/^59(?:\.0+)?$/);
  expect(await pane.getAttribute("data-indicator-pane-legend")).not.toBe(first);
  expect(requests).toEqual([first]);
  expect(catalogRequests).toBe(1);
  expect(computeRequests).toBe(1);
});
