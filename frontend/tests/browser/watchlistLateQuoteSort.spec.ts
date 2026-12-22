import { expect, test, type Page, type Route } from "@playwright/test";

/**
 * A Watchlist sorted by Chg% must re-sort when the change arrives after the
 * rows were built. Chg% needs the previous session close, which comes from H1
 * history; until then it is "—". Before 2026-12-17 the React Compiler cached
 * the sort, which read quotes outside React, so rows added while that history
 * was still loading kept their insertion order for good (seen after F5 and
 * when adding symbols on a slow connection).
 *
 * The test brings its own catalog, quotes and bars, so it needs no API and no
 * open market. It holds the H1/D1 history of the added symbols until every row
 * has its Last, then answers with flat bars at a close chosen so every symbol
 * gets a known Chg% in an order unlike the insertion order.
 */

/** Insertion order, and the Chg% each symbol is given. */
const TARGET_PCT: Record<string, number> = {
  EURUSD: -3,
  GBPUSD: 6,
  USDJPY: -8,
  XAUUSD: 2,
};
const SYMBOLS = Object.keys(TARGET_PCT);
const LAST = 1.2;
const EXPECTED_ORDER = [...SYMBOLS].sort((a, b) => TARGET_PCT[b] - TARGET_PCT[a]);

/** Feeds with a trading session read the close from H1 bars, the others from D1. */
const STEP_SECONDS: Record<string, number> = { "1H": 3600, "1D": 86_400 };

function flatBars(url: URL, close: number) {
  const step = STEP_SECONDS[url.searchParams.get("timeframe") ?? ""] ?? 3600;
  const count = Math.min(Number(url.searchParams.get("limit") ?? "120"), 200);
  const last = Math.floor(Date.now() / 1000 / step) * step;
  const candles = Array.from({ length: count }, (_, index) => ({
    time: last - (count - 1 - index) * step,
    open: close,
    high: close,
    low: close,
    close,
    volume: 1,
  }));
  return JSON.stringify({
    connected: true,
    source: "playwright",
    symbol: url.searchParams.get("symbol"),
    timeframe: url.searchParams.get("timeframe"),
    candles,
    freshnessKnown: true,
    lastBarTime: last,
    minimumFreshBarTime: last,
  });
}

const row = (page: Page, symbol: string) => page.locator(`[role="listitem"][title^="${symbol} ·"]`);

async function rowCells(page: Page, symbol: string) {
  const text = await row(page, symbol).first().innerText();
  const [, last = "", , pct = ""] = text.split("\n").map((part) => part.trim()).filter(Boolean);
  return {
    last: Number(last.replace(/,/g, "")),
    pct: Number(pct.replace("−", "-").replace("%", "")),
  };
}

const rowOrder = (page: Page) =>
  page.evaluate((symbols) =>
    [...document.querySelectorAll<HTMLElement>('[aria-label="Watchlist symbols"] [role="listitem"]')]
      .map((item) => item.title.split(" · ")[0])
      .filter((symbol) => symbols.includes(symbol)), SYMBOLS);

test("rows sorted by Chg% re-sort when the daily change arrives after they were added", async ({ page }) => {
  const held: { route: Route; url: URL }[] = [];
  const closes = new Map<string, number>();
  await page.route(/\/api\/v1\/[^/]+\/symbols/, (route) =>
    route.fulfill({
      json: {
        connected: true,
        source: "playwright",
        streamSymbols: [],
        symbols: !route.request().url().includes("/mt5/") ? [] : SYMBOLS.map((name) => ({
          name,
          path: `Pro\\Forex\\${name}`,
          description: `${name.slice(0, 3)} vs ${name.slice(3)}`,
          currency_base: name.slice(0, 3),
          currency_profit: name.slice(3),
          digits: 5,
          point: 0.00001,
        })),
      },
    }));
  await page.routeWebSocket(/\/api\/v1\/[^/]+\/stream/, (socket) => {
    if (!socket.url().includes("/mt5/")) return;
    socket.onMessage((message) => {
      const { symbols = [] } = JSON.parse(String(message)) as { symbols?: string[] };
      const ticks = symbols.map((symbol) => ({ symbol, bid: LAST, ask: LAST, timestamp: Date.now() / 1000 }));
      socket.send(JSON.stringify({ type: "snapshot", connected: true, ticks }));
    });
  });
  await page.route(/\/api\/v1\/[^/]+\/history\?/, async (route) => {
    const url = new URL(route.request().url());
    const close = closes.get(url.searchParams.get("symbol") ?? "");
    if (close === undefined) {
      held.push({ route, url });
      return;
    }
    await route.fulfill({ status: 200, contentType: "application/json", body: flatBars(url, close) });
  });

  await page.goto("/");
  await expect(page.getByRole("button", { name: "Add symbol" })).toBeVisible({ timeout: 60_000 });

  const chgPct = page.getByRole("button", { name: /^(Sort by Chg%|Chg%, sorted)/ });
  await expect(async () => {
    if ((await chgPct.getAttribute("aria-label")) !== "Chg%, sorted descending") await chgPct.click();
    await expect(chgPct).toHaveAttribute("aria-label", "Chg%, sorted descending", { timeout: 1_000 });
  }).toPass({ timeout: 10_000 });

  for (const symbol of SYMBOLS) {
    await page.getByRole("button", { name: "Add symbol" }).click();
    await page.getByRole("textbox", { name: "Search symbol" }).fill(symbol);
    await page.getByRole("option", { name: new RegExp(symbol) }).first().click();
    await expect(row(page, symbol)).toHaveCount(1);
  }

  // Every row has its Last, but no Chg% yet: its history is held.
  for (const symbol of SYMBOLS) {
    await expect.poll(async () => (await rowCells(page, symbol)).last, { timeout: 30_000 })
      .toBe(LAST);
    expect(Number.isNaN((await rowCells(page, symbol)).pct)).toBe(true);
  }
  await expect.poll(() => held.map((entry) => entry.url.searchParams.get("symbol")))
    .toEqual(expect.arrayContaining(SYMBOLS));
  expect(await rowOrder(page)).toEqual(SYMBOLS);

  for (const symbol of SYMBOLS) closes.set(symbol, LAST / (1 + TARGET_PCT[symbol] / 100));
  for (const { route, url } of held.splice(0)) {
    const close = closes.get(url.searchParams.get("symbol") ?? "")!;
    await route.fulfill({ status: 200, contentType: "application/json", body: flatBars(url, close) });
  }

  for (const symbol of SYMBOLS) {
    await expect.poll(async () => Math.round((await rowCells(page, symbol)).pct), { timeout: 20_000 })
      .toBe(TARGET_PCT[symbol]);
  }
  await expect.poll(() => rowOrder(page), { timeout: 5_000 }).toEqual(EXPECTED_ORDER);
});
