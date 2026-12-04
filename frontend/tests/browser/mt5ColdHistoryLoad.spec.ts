import { expect, test, type Page, type Route } from "@playwright/test";

/**
 * Cold MT5 latest-window loads (a symbol/interval the browser has never
 * loaded). The Go API answers a cold read with a small current seed plus
 * `refreshPending` while it fills the full window on the single MT5 history
 * slot; reads can also fail while that slot is busy. On 1W/1M the periodic
 * refresh runs only every five minutes, so the load itself must recover.
 */

const MONTH_BARS = 60;
const SEED_BARS = 24;

function monthStart(year: number, month: number): number {
  return Date.UTC(year, month, 1) / 1000;
}

function monthlyCandles(count: number) {
  const now = new Date();
  const candles = [];
  for (let index = count - 1; index >= 0; index -= 1) {
    const time = monthStart(now.getUTCFullYear(), now.getUTCMonth() - index);
    const open = 1.6 + Math.sin(index / 3) * 0.05;
    candles.push({
      time,
      open,
      high: open + 0.02,
      low: open - 0.02,
      close: open + 0.005,
      volume: 1000 + index,
    });
  }
  return candles;
}

function fifteenMinuteCandles(count: number) {
  const step = 15 * 60;
  const last = Math.floor(Date.now() / 1000 / step) * step;
  return Array.from({ length: count }, (_, index) => {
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
}

type Candle = ReturnType<typeof monthlyCandles>[number];

function historyBody(timeframe: string, candles: Candle[], extra: Record<string, unknown> = {}) {
  const lastBarTime = candles.at(-1)?.time ?? 0;
  const now = new Date();
  const minimumFreshBarTime = timeframe === "1M"
    ? monthStart(now.getUTCFullYear(), now.getUTCMonth()) - 2 * 86400
    : lastBarTime;
  return JSON.stringify({
    connected: true,
    source: "playwright",
    symbol: "EURUSD",
    timeframe,
    candles,
    freshnessKnown: true,
    lastBarTime,
    minimumFreshBarTime,
    ...extra,
  });
}

type MonthlyHandler = (request: URL, attempt: number) => Promise<
  { status: number; body: string } | null
>;

async function mockMarket(page: Page, monthly: MonthlyHandler) {
  const monthlyRequests: string[] = [];
  await page.route("**/api/v1/mt5/symbols", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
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
      }),
    });
  });
  await page.route("**/api/v1/mt5/history?*", async (route: Route) => {
    const url = new URL(route.request().url());
    const timeframe = url.searchParams.get("timeframe") ?? "";
    if (timeframe === "1M" && !url.searchParams.has("before")) {
      monthlyRequests.push(url.search);
      const answer = await monthly(url, monthlyRequests.length);
      if (answer) {
        await route.fulfill({ status: answer.status, contentType: "application/json", body: answer.body });
      } else {
        await route.abort("failed");
      }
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
    const limit = Number(url.searchParams.get("limit") ?? "900");
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: historyBody(timeframe, fifteenMinuteCandles(Math.min(limit, 900)) as Candle[]),
    });
  });
  await page.route("**/api/v1/indicator-runtime/**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(
        route.request().url().endsWith("/catalog")
          ? { indicators: [], errors: [] }
          : { result: { id: "fixture", series: [] }, errors: [] },
      ),
    });
  });
  return monthlyRequests;
}

async function switchToMonthly(page: Page) {
  await page.goto("/");
  await page.waitForFunction(() => Boolean(window.__chartInteractionTest));
  await expect.poll(() =>
    page.evaluate(() => window.__chartInteractionTest?.snapshot().candleCount ?? 0)
  ).toBeGreaterThan(0);
  await page.mouse.click(600, 400);
  await page.keyboard.press("1");
  const dialog = page.getByRole("dialog", { name: "Change interval" });
  const input = dialog.getByRole("textbox", { name: "Chart interval" });
  await input.fill("1M");
  await expect(dialog.getByRole("status")).toHaveText("Switch to 1M");
  await input.press("Enter");
  return Date.now();
}

async function settledView(page: Page) {
  let previous = "";
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const view = await page.evaluate(() => {
      const snapshot = window.__chartInteractionTest!.snapshot();
      return { to: Number(snapshot.visibleTimeRange?.to ?? 0), barSpacing: snapshot.barSpacing };
    });
    const key = JSON.stringify(view);
    if (key === previous) return view;
    previous = key;
    await page.waitForTimeout(150);
  }
  throw new Error("chart view did not settle");
}

function candleCount(page: Page) {
  return page.evaluate(() => window.__chartInteractionTest?.snapshot().candleCount ?? 0);
}

test("a cold 1M window paints its current seed while the full window fills", async ({ page }) => {
  const full = monthlyCandles(MONTH_BARS);
  let fillDone = false;
  let explicitRefreshes = 0;
  await mockMarket(page, async (url) => {
    if (url.searchParams.get("refresh") === "true") {
      // An explicit refresh cancels the backend fill; the cold load must only
      // poll it while it is pending.
      if (!fillDone) explicitRefreshes += 1;
    }
    if (!fillDone) {
      return { status: 200, body: historyBody("1M", full.slice(-SEED_BARS), { refreshPending: true }) };
    }
    return { status: 200, body: historyBody("1M", full) };
  });

  await switchToMonthly(page);
  await expect.poll(() => candleCount(page), { timeout: 5_000 }).toBe(SEED_BARS);
  const seedView = await settledView(page);

  fillDone = true;
  await expect.poll(() => candleCount(page), { timeout: 10_000 }).toBe(MONTH_BARS);
  expect(explicitRefreshes).toBe(0);
  // The full window only prepends older bars: the view stays where it was.
  const fullView = await settledView(page);
  expect(fullView.to).toBe(seedView.to);
  expect(fullView.barSpacing).toBeCloseTo(seedView.barSpacing, 5);
});

test("a cold 1M load keeps retrying failed reads instead of waiting for the 5-minute refresh", async ({ page }) => {
  const full = monthlyCandles(MONTH_BARS);
  let failures = 0;
  await mockMarket(page, async () => {
    // The single MT5 history slot is busy: the first five reads fail in
    // different ways (network error, 503, bridge timeout, unverifiable window).
    failures += 1;
    if (failures === 1) return null;
    if (failures === 2) return { status: 503, body: JSON.stringify({ error: "unavailable" }) };
    if (failures === 3) {
      return {
        status: 200,
        body: JSON.stringify({
          connected: true,
          source: "playwright",
          symbol: "EURUSD",
          timeframe: "1M",
          candles: [],
          lastError: "MT5 history request timed out after 1m0s",
        }),
      };
    }
    if (failures <= 5) {
      return {
        status: 200,
        body: historyBody("1M", full.slice(0, -3), {
          stale: true,
          lastError: "MT5 history refresh did not reach the current 1M bar",
        }),
      };
    }
    return { status: 200, body: historyBody("1M", full) };
  });

  await switchToMonthly(page);
  await expect.poll(() => candleCount(page), { timeout: 30_000 }).toBe(MONTH_BARS);
  expect(failures).toBeGreaterThanOrEqual(6);
});

test("a failed poll of a pending 1M fill does not stop the cold load", async ({ page }) => {
  const full = monthlyCandles(MONTH_BARS);
  let reads = 0;
  await mockMarket(page, async () => {
    reads += 1;
    if (reads === 1) {
      return { status: 200, body: historyBody("1M", full.slice(-SEED_BARS), { refreshPending: true }) };
    }
    if (reads <= 4) return { status: 502, body: JSON.stringify({ error: "bad gateway" }) };
    return { status: 200, body: historyBody("1M", full) };
  });

  await switchToMonthly(page);
  await expect.poll(() => candleCount(page), { timeout: 30_000 }).toBe(MONTH_BARS);
});
