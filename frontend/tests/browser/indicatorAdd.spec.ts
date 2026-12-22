import { expect, test } from "@playwright/test";
import { fulfillIndicatorRuntimeCompute, readIndicatorRuntimeCompute } from "./indicatorRuntimeRoute";
import { keepHandsMoving } from "./restingHands";

test("catalog intent computes before click and re-add paints without another request", async ({ page }) => {
  // The request must still arrive as gzip when main-thread compression
  // is unavailable. Page init scripts do not run inside dedicated workers.
  await page.addInitScript(() => {
    Object.defineProperty(window, "CompressionStream", {
      configurable: true,
      value: class { constructor() { throw new Error("Unexpected main-thread gzip"); } },
    });
  });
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
    connected: true, source: "playwright", symbol: "EURUSD",
    timeframe: new URL(route.request().url()).searchParams.get("timeframe"), candles,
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
  const intervals: Array<string | undefined> = [];
  let release!: () => void;
  const answer = new Promise<void>((resolve) => { release = resolve; });
  let releaseFavorite!: () => void;
  const favoriteAnswer = new Promise<void>((resolve) => { releaseFavorite = resolve; });
  let computeRequests = 0;
  await page.route("**/api/v1/indicator-runtime/compute*", async (route) => {
    // Watchlist rows next to the chart's symbol (useNeighbourWarmup) and the
    // date ranges (rangeWarmup, "All" is 1M) are read ahead at rest; this test
    // counts the open interval and the favorites.
    const { symbol, timeframe } = readIndicatorRuntimeCompute(route.request());
    if (symbol !== "EURUSD" || !["1m", "5m", "15m"].includes(timeframe ?? "")) {
      return fulfillIndicatorRuntimeCompute(route, (payload) => (
        { result: { id: payload.indicatorId, series: [] }, errors: [] }
      ));
    }
    computeRequests++;
    await answer;
    // The warm-up is sequential, nearest interval first (15m chart: 5m, then
    // 1m). Hold the second favorite in flight so the click must join it and
    // leave the current legend intact until it lands.
    if (intervals.includes("5m")) await favoriteAnswer;
    await fulfillIndicatorRuntimeCompute(route, (payload) => {
      requests.push(payload.indicatorId);
      intervals.push(payload.timeframe);
      return {
        result: {
          id: payload.indicatorId,
          series: [{
            key: "value", color: "#ffffff",
            // The legend follows the cursor when the menu closes.
            data: payload.candles?.map(({ time }) => ({ time, value: payload.timeframe === "1m" ? 25 : 59 })),
          }],
        },
        errors: [],
      };
    });
  });

  let catalogRequests = 0;
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.endsWith("/indicator-runtime/catalog")) catalogRequests++;
  });
  const hands = await keepHandsMoving(page);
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

  await test.step("favorite intervals are prepared once without replacing the active result", async () => {
    await hands.rest();
    await expect.poll(() => computeRequests, { timeout: 10_000 }).toBe(3);
    expect(intervals.filter(tf => tf === "5m")).toHaveLength(1);
    await expect(value).toHaveText(/^59(?:\.0+)?$/);
    // The chart keeps the old plots for at most SWITCH_HOLD_MS (700 ms). Look at
    // 200 ms of the page's clock: from here a busy machine can be too late.
    const held = await page.evaluateHandle(() => ({ text: new Promise<string | null | undefined>((resolve) => {
      window.addEventListener("click", () => window.setTimeout(() => resolve(
        document.querySelector("[data-indicator-pane-legend] [data-indicator-status-value]")?.textContent), 200),
      { capture: true, once: true });
    }) }));
    await button("1m").click();
    expect(await held.evaluate((look) => look.text)).toMatch(/^59(?:\.0+)?$/);
    releaseFavorite();
    await expect(page.locator(".chart-hud").getByText("1", { exact: true })).toBeVisible();
    await expect(value).toHaveText(/^25(?:\.0+)?$/);
    expect(intervals.filter(tf => tf === "1m")).toHaveLength(1);
    expect(computeRequests).toBe(3);
  });
});
