import { expect, test, type Page, type Route } from "@playwright/test";

/**
 * The Go API / MT5 bridge is down (or answers 502). Before 2026-12-10 the
 * chart showed "Loading market data" forever in an overlay that covered the
 * whole chart area, so the time axis toolbar (time zone, Go to) could not be
 * clicked, and a failed symbol catalog was never fetched again once symbols
 * were cached. The chart must say why it is empty, keep every control usable
 * and load on its own once the server answers again.
 */

const SYMBOLS = {
  connected: true,
  source: "playwright",
  count: 1,
  streamSymbols: ["EURUSD"],
  symbols: [{
    name: "EURUSD",
    description: "Euro / US Dollar",
    visible: true,
    digits: 5,
    point: 0.00001,
    spread: 0,
    trade_mode: 4,
    currency_base: "EUR",
    currency_profit: "USD",
  }],
};

const UNAVAILABLE = JSON.stringify({ error: "upstream unavailable" });

function historyBody(url: URL) {
  const timeframe = url.searchParams.get("timeframe") ?? "15m";
  const step = 15 * 60;
  const last = Math.floor(Date.now() / 1000 / step) * step;
  const count = Math.min(Number(url.searchParams.get("limit") ?? "300"), 300);
  const candles = Array.from({ length: count }, (_, index) => {
    const open = 1.08 + index * 0.0001;
    return {
      time: last - (count - 1 - index) * step,
      open,
      high: open + 0.0008,
      low: open - 0.0004,
      close: open + 0.0003,
      volume: 100 + index,
    };
  });
  return JSON.stringify({
    connected: true,
    source: "playwright",
    symbol: "EURUSD",
    timeframe,
    candles,
    freshnessKnown: true,
    lastBarTime: last,
    minimumFreshBarTime: last,
  });
}

/** A backend that can be switched off and on. */
async function mockBackend(page: Page, state: { symbolsUp: boolean; historyUp: boolean }) {
  await page.route("**/api/v1/mt5/symbols", async (route) => {
    await route.fulfill(state.symbolsUp
      ? { status: 200, contentType: "application/json", body: JSON.stringify(SYMBOLS) }
      : { status: 502, contentType: "application/json", body: UNAVAILABLE });
  });
  await page.route("**/api/v1/mt5/history?*", async (route: Route) => {
    const url = new URL(route.request().url());
    if (!state.historyUp) {
      await route.fulfill({ status: 502, contentType: "application/json", body: UNAVAILABLE });
      return;
    }
    if (url.searchParams.has("before")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ connected: true, source: "playwright", candles: [], hasMore: false }),
      });
      return;
    }
    await route.fulfill({ status: 200, contentType: "application/json", body: historyBody(url) });
  });
}

const candleCount = (page: Page) =>
  page.evaluate(() => window.__chartInteractionTest?.snapshot().candleCount ?? 0);

async function expectTimeZoneMenuOpens(page: Page) {
  // The time axis toolbar sits under where the loading overlay used to be.
  await page.getByRole("button", { name: "Select time zone" }).first().click({ timeout: 5_000 });
  await expect(page.getByRole("menu", { name: "Chart time zone" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu", { name: "Chart time zone" })).toHaveCount(0);
}

test("history server down: the chart says so, stays usable and loads when it is back", async ({ page }) => {
  const backend = { symbolsUp: true, historyUp: false };
  await mockBackend(page, backend);
  await page.goto("/");

  const notice = page.locator("[data-chart-data-error]");
  await expect(notice).toBeVisible({ timeout: 20_000 });
  await expect(notice).toContainText("Market data unavailable");
  await expect(notice).toContainText("Retrying automatically");
  await expect(page.getByText("Loading market data")).toHaveCount(0);
  await expectTimeZoneMenuOpens(page);

  backend.historyUp = true;
  await expect.poll(() => candleCount(page), { timeout: 20_000 }).toBeGreaterThan(0);
  await expect(notice).toHaveCount(0);
});

test("mobile: symbol catalog down, then back", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const backend = { symbolsUp: false, historyUp: true };
  await mockBackend(page, backend);
  await page.goto("/");
  await expect(page.locator('[data-platform="mobile"]')).toBeVisible();

  const notice = page.locator("[data-chart-data-error]");
  await expect(notice).toBeVisible({ timeout: 20_000 });
  await expect(notice).toContainText("Retrying automatically");
  // The notice stays up across catalog retries (polled every 4 s), no flicker.
  const samples: boolean[] = [];
  for (let index = 0; index < 10; index += 1) {
    await page.waitForTimeout(500);
    samples.push(await notice.isVisible());
  }
  expect(samples.every(Boolean)).toBe(true);
  // One error toast for the outage, not one per retry.
  await expect(page.getByText("MT5 symbol catalog failed")).toHaveCount(1);
  await expectTimeZoneMenuOpens(page);

  backend.symbolsUp = true;
  await expect.poll(() => candleCount(page), { timeout: 20_000 }).toBeGreaterThan(0);
  await expect(notice).toHaveCount(0);
});
