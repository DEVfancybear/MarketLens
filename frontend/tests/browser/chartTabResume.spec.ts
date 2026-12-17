import { expect, test, type Page, type Route } from "@playwright/test";

// Playwright keeps focus emulation on. Drive the visibility event explicitly
// and hold the in-flight rates response so this regression needs no wall clock wait.
class ChartTab {
  constructor(readonly page: Page) {}

  snapshot() {
    return this.page.evaluate(() => window.__chartInteractionTest?.snapshot());
  }

  async setHidden(hidden: boolean) {
    await this.page.evaluate(value => {
      Object.defineProperties(document, {
        hidden: { configurable: true, value },
        visibilityState: { configurable: true, value: value ? "hidden" : "visible" },
      });
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
  }
}

test("hidden chart catches up one missed poll", ({ page }) => checkResume(page, "hidden"));
test("frozen chart skips the intermediate window", ({ page }) => checkResume(page, "frozen"));
test("frozen chart releases its snapshot if history stalls", ({ page }) => checkResume(page, "stalled"));

async function checkResume(page: Page, state: "hidden" | "frozen" | "stalled") {
  const tab = new ChartTab(page);
  const now = Date.now();
  await page.clock.setFixedTime(now);
  const last = Math.floor(now / 900000) * 900;
  const candles = Array.from({ length: 906 }, (_, index) => {
    const price = 1 + index / 10000;
    return { time: last + (index - 899) * 900, open: price, high: price + 0.001,
      low: price - 0.001, close: price, volume: 100 };
  });
  await page.route("**/api/v1/mt5/symbols", route => route.fulfill({ json: {
    connected: true, source: "playwright", count: 1, streamSymbols: ["EURUSD"],
    symbols: [{ name: "EURUSD", description: "Euro / US Dollar", digits: 5, visible: true,
      point: 0.00001, spread: 0, trade_mode: 4, currency_base: "EUR", currency_profit: "USD" }],
  } }));
  const refreshes: Route[] = [];
  const publish = (route: Route, end: number) => route.fulfill({ json: {
    connected: true, source: "playwright", symbol: "EURUSD", timeframe: "15m",
    candles: candles.slice(end === 900 ? 0 : end - 20, end),
  } });
  await page.route("**/api/v1/mt5/history?*", route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get("timeframe") === "15m" && params.has("refresh")) {
      refreshes.push(route);
      return;
    }
    return publish(route, 900);
  });
  await page.goto("/?chartPerf=1&chartOptimization=optimized");
  await expect.poll(async () => (await tab.snapshot())?.candleCount, { timeout: 30000 }).toBe(900);
  await expect.poll(() => refreshes.length).toBe(1);
  const initial = await tab.snapshot();
  await tab.setHidden(true);
  await page.evaluate(() => window.__chartPerformanceProbe!.reset());
  await publish(refreshes[0], 905);
  // Confirm the actual store write, independently of the displayed candles.
  await expect.poll(() => page.evaluate(() =>
    window.__chartPerformanceProbe!.snapshot().counters["rollout.repository.optimizedWrites"] ?? 0,
  )).toBeGreaterThan(0);
  if (state !== "hidden") {
    await page.evaluate(() => document.dispatchEvent(new Event("freeze")));
  }
  await page.clock.setFixedTime(now + 300000);
  expect((await tab.snapshot())?.candleCount).toBe(900);
  await page.evaluate(() => window.__chartPerformanceProbe!.reset());
  await tab.setHidden(false);
  await expect.poll(() => refreshes.length, { timeout: 2000 }).toBe(2);
  if (state === "frozen") {
    expect((await tab.snapshot())?.candleCount).toBe(900);
  } else {
    await expect.poll(async () => (await tab.snapshot())?.candleCount).toBe(905);
  }
  await publish(refreshes[1], 906);
  await expect.poll(async () => (await tab.snapshot())?.actualLogicalRange?.to)
    .toBeCloseTo(Number(initial?.actualLogicalRange?.to) + 6, 2);
  const counters = () => page.evaluate(() => window.__chartPerformanceProbe!.snapshot().counters);
  if (state === "frozen") expect((await counters())["series.candle.setData.calls"]).toBe(1);
  expect(await page.evaluate(() => window.__chartInteractionTest!.candleTimeAt(905))).toBe(candles[905].time);
  expect((await tab.snapshot())?.barSpacing).toBe(initial?.barSpacing);
  expect(refreshes).toHaveLength(2);

  // A late correction to a closed bar should not replace all 906 rows.
  await tab.setHidden(true);
  await page.clock.setFixedTime(now + 600000);
  await tab.setHidden(false);
  await expect.poll(() => refreshes.length, { timeout: 2000 }).toBe(3);
  candles[903].close += 0.0005;
  await page.evaluate(() => window.__chartPerformanceProbe!.reset());
  await publish(refreshes[2], 906);
  await expect.poll(async () => (await counters())["series.candle.update.calls"]).toBe(1);
  expect((await counters())["series.candle.setData.calls"] ?? 0).toBe(0);
  expect((await tab.snapshot())?.actualLogicalRange?.to).toBeCloseTo(Number(initial?.actualLogicalRange?.to) + 6, 2);
}
