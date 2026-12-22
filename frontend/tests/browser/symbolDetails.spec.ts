import { expect, test, type Page } from "@playwright/test";

/**
 * Symbol details under the watchlist, with its own catalog and bars: no API and
 * no live price is needed.
 */
const PAIRS = [
  "EURUSD", "GBPUSD", "AUDUSD", "NZDUSD", "USDCAD", "USDCHF", "EURGBP", "EURCAD",
  "EURAUD", "GBPCAD", "GBPAUD", "AUDCAD", "AUDNZD", "NZDCAD", "CADCHF", "AUDCHF",
];
const DAY = 86_400;

const STEPS: Record<string, number> = { "1D": DAY, "4H": 14_400, "1H": 3_600, "30m": 1_800, "1m": 60 };

const HISTORY_START = Date.UTC(2023, 11, 1) / 1000;

/** Rises by the same amount every bar up to 1.2 now, so every number is known. */
function risingBars(timeframe: string, limit: number, now: number, before = Number.POSITIVE_INFINITY) {
  const step = STEPS[timeframe] ?? 900;
  const running = Math.floor(now / step) * step;
  const last = Math.min(running, Math.ceil(before / step) * step - step);
  return Array.from({ length: limit }, (_, i) => {
    const time = last - (limit - 1 - i) * step;
    const close = 1.2 - ((running - time) / DAY) * 0.0002;
    return { time, open: close, high: close + 0.001, low: close - 0.001, close, volume: 100 };
  }).filter(({ time }) => time >= HISTORY_START);
}

const pair = (name: string) => ({
  name,
  path: `Pro\\Forex\\${name}`,
  description: `${name.slice(0, 3)} vs ${name.slice(3)}`,
  currency_base: name.slice(0, 3),
  currency_profit: name.slice(3),
  digits: 5,
  point: 0.00001,
});
const STOCK = {
  name: "AAPL",
  path: "Pro\\Stocks\\AAPL",
  description: "Apple Inc.",
  currency_base: "USD",
  currency_profit: "USD",
  digits: 5,
  point: 0.00001,
};

/** `now` stops the page's clock at that time. */
async function open(page: Page, symbol = "GBPUSD", now?: number) {
  if (now !== undefined) await page.clock.setFixedTime(now);
  await page.route(/\/api\/v1\/[^/]+\/symbols/, (route) =>
    route.fulfill({
      json: {
        connected: true,
        source: "fixture",
        streamSymbols: [],
        symbols: route.request().url().includes("/mt5/")
          ? [...PAIRS.map(pair), STOCK]
          : [],
      },
    }),
  );
  await page.route(/\/api\/v1\/[^/]+\/history\?/, (route) => {
    const query = new URL(route.request().url()).searchParams;
    const timeframe = query.get("timeframe") ?? "1D";
    const candles = risingBars(
      timeframe,
      Number(query.get("limit") ?? 300),
      (now ?? Date.now()) / 1000,
      Number(query.get("before") ?? Number.POSITIVE_INFINITY),
    );
    const lastBarTime = candles.at(-1)?.time;
    return route.fulfill({
      json: {
        connected: true, source: "fixture", symbol: query.get("symbol"), timeframe, candles,
        freshnessKnown: true, lastBarTime, minimumFreshBarTime: lastBarTime,
      },
    });
  });
  await page.goto("/");
  await expect(page.locator(".sd-symbol")).not.toBeEmpty({ timeout: 45_000 });
  await pick(page, symbol);
}

/** The off-hours sessions whose colour shows along the bottom of the price pane, where no bar is drawn. */
const tintedSessions = (page: Page) =>
  page.getByTestId("price-chart-root").evaluate((root) => {
    const [canvas] = [...root.querySelectorAll<HTMLCanvasElement>(".tv-lightweight-charts canvas")]
      .sort((a, b) => b.width * b.height - a.width * a.height);
    const { data } = canvas!.getContext("2d")!.getImageData(0, canvas!.height - 3, canvas!.width, 1);
    // Nothing is painted right of the last bar.
    const background = [...data.slice(-4)];
    const fills = { pre: [255, 152, 0], post: [41, 98, 255], overnight: [213, 0, 249] };
    return Object.entries(fills)
      .filter(([, fill]) => {
        let pixels = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (fill.every((value, c) => Math.abs(data[i + c]! - background[c]! * 0.92 - value * 0.08) <= 2)) pixels += 1;
        }
        return pixels > 20;
      })
      .map(([phase]) => phase);
  });

const splitHeights = (page: Page) =>
  page.evaluate(() => ({
    list: document.querySelector<HTMLElement>(".sd-split-top")!.offsetHeight,
    details: document.querySelector<HTMLElement>(".sd-split-bottom")!.offsetHeight,
  }));

async function addSymbol(page: Page, symbol: string) {
  await page.getByRole("button", { name: "Add symbol" }).click();
  await page.getByRole("textbox", { name: "Search symbol" }).fill(symbol);
  await page.getByRole("option", { name: new RegExp(symbol) }).first().click();
}

/** Opens a symbol from the watchlist, added first when it is not there. */
async function pick(page: Page, symbol: string) {
  const row = page.locator(`[data-watchlist-symbol="${symbol}"]`);
  if (!(await row.count())) await addSymbol(page, symbol);
  await row.click();
  await expect(page.locator(".sd-symbol")).toHaveText(symbol);
}

/** Whether the row lies fully inside the scrolled list. */
const rowInView = (page: Page, symbol: string) =>
  page.locator(`[data-watchlist-symbol="${symbol}"]`).evaluate((row) => {
    const view = row.closest(".wl-body")!.getBoundingClientRect();
    const box = row.getBoundingClientRect();
    return box.top >= view.top - 1 && box.bottom <= view.bottom + 1;
  });

test("the sections come from the daily bars and the menu shows and hides them", async ({ page }) => {
  await open(page);
  const details = page.getByRole("region", { name: "Symbol details" });
  await expect(details.locator(".sd-kind")).toHaveText("Forex");
  await expect(details.getByRole("heading", { name: "Performance" })).toBeVisible();
  await expect(details.locator(".sd-gauge-needle")).toHaveCount(1);
  await expect(details.locator(".sd-seasonals-line")).toHaveCount(3);

  const settings = details.getByRole("button", { name: "Symbol details settings" });
  await settings.click();
  await expect(page.getByRole("menuitemcheckbox")).toHaveText([
    "Bid & Ask", "Volume", "Price ranges", "Notes", "Performance", "Seasonals", "Technicals",
  ]);
  await page.getByRole("menuitemcheckbox", { name: "Price ranges" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Performance" }).click();
  await page.keyboard.press("Escape");
  await expect(details.getByText("52wk range")).toBeVisible();
  await expect(details.getByRole("heading", { name: "Performance" })).toHaveCount(0);

  await page.reload();
  await expect(details.getByText("52wk range")).toBeVisible({ timeout: 45_000 });
  await expect(details.getByRole("heading", { name: "Performance" })).toHaveCount(0);
});

test("a stock keeps its regular session's price before the open", async ({ page }) => {
  // Tuesday 06:00 New York. The fixture has no live price, like a stock nobody trades yet.
  await open(page, "AAPL", Date.parse("2026-12-22T11:00:00Z"));
  const details = page.locator(".sd-root");
  await expect(details.locator('[data-status="pre"]')).toHaveText("Pre-market");
  await expect(details.getByText("No trades")).toBeVisible();
  // Monday's last half hour opened at 20:30 UTC, 29 bars before 1.2.
  await expect(details.locator(".sd-last")).toHaveText("1.19988USD");
  // The day before closed 72 hours of bars earlier.
  await expect(details.locator(".sd-change")).toHaveText("+0.00060+0.05%");
  // The last post-market minute, not the 16:00 close.
  await expect(details.locator(".sd-updated")).toContainText(/Last update at .*:59 /);
  // 13 half hours of 100.
  await expect(details.locator(".sd-volume-values span").first()).toHaveText("1.30\u202fK");
});

test("before the open the watchlist, the title and the longer charts keep the regular close", async ({ page }) => {
  await page.routeWebSocket(/\/api\/v1\/[^/]+\/stream/, (socket) => {
    if (!socket.url().includes("/mt5/")) return;
    const tick = { symbol: "AAPL", bid: 1.21, ask: 1.21, timestamp: Date.parse("2026-12-22T10:59:00Z") / 1000 };
    socket.onMessage((message) => {
      if (String(message).includes("AAPL")) {
        socket.send(JSON.stringify({ type: "snapshot", connected: true, ticks: [tick] }));
      }
    });
  });
  await open(page, "AAPL", Date.parse("2026-12-22T11:00:00Z"));
  const row = page.locator('[data-watchlist-symbol="AAPL"]');
  await expect(row.locator(".wl-col-last")).toHaveText("1.19988");
  await expect(row.locator(".wl-col-changePct")).toHaveText("0.05%");
  await expect(row.getByRole("img", { name: "Pre-market" })).toBeVisible();
  await expect(page).toHaveTitle(/^AAPL 1\.19988 /);
  await expect(page.locator(".sd-last")).toHaveText(["1.19988USD", "1.21000USD"]);

  // Intraday bars run through the night: one label at the live price.
  const price = page.getByTestId("current-price-value");
  const extended = page.getByTestId("extended-price-marker");
  await expect(price).toHaveText("1.21000");
  await expect(extended).toHaveCount(0);
  await expect.poll(() => tintedSessions(page)).toEqual(["pre", "post", "overnight"]);

  // The week runs on while the market is closed; the day has not begun.
  const countdown = page.getByTestId("current-price-countdown");
  await page.getByRole("button", { name: "Select interval", exact: true }).click();
  await page.getByText("1 week", { exact: true }).click();
  await expect(price).toHaveText("1.19988");
  await expect(countdown).toHaveText(/^\d+d \d+h$/);
  await expect.poll(() => tintedSessions(page)).toEqual([]);
  await page.getByRole("button", { name: "Select interval", exact: true }).click();
  await page.getByText("1 day", { exact: true }).click();
  await expect(price).toHaveText("1.19988");
  await expect(countdown).toHaveCount(0);
  await expect(extended).toHaveText("Pre1.21000");
  const [live, close] = [(await extended.boundingBox())!, (await price.boundingBox())!];
  expect(live.y + live.height).toBeLessThanOrEqual(close.y + 0.5);

  await page.getByRole("button", { name: "5m", exact: true }).first().click();
  await expect(price).toHaveText("1.21000");
  await expect(extended).toHaveCount(0);
});

test("the edge above the details is dragged, stops at both ends and is remembered", async ({ page }) => {
  await open(page);
  const even = await splitHeights(page);
  expect(Math.abs(even.list - even.details)).toBeLessThanOrEqual(1);

  const drag = async (dy: number) => {
    const box = (await page.locator(".sd-split-handle").boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + dy, { steps: 6 });
    await page.mouse.up();
  };
  await drag(2_000);
  expect((await splitHeights(page)).details).toBe(52);
  await drag(-2_000);
  expect((await splitHeights(page)).list).toBe(48);
  await drag(250);
  const moved = await splitHeights(page);
  expect(moved.list).toBeGreaterThan(280);

  await page.reload();
  await expect(page.locator(".sd-symbol")).toBeVisible({ timeout: 45_000 });
  await expect.poll(async () => Math.abs((await splitHeights(page)).list - moved.list)).toBeLessThanOrEqual(1);
});

test("notes are added, edited, deleted and kept per symbol", async ({ page }) => {
  await open(page);
  const details = page.locator(".sd-root");
  await details.getByRole("button", { name: "Add note" }).click();
  await expect(details.getByText("Write your first note")).toBeVisible();
  const text = details.getByRole("textbox", { name: "Note" });
  await text.fill("Long above 1.19");
  await details.getByRole("button", { name: "Add", exact: true }).click();
  await text.fill("Second");
  await text.press("Control+Enter");
  await expect(details.locator(".sd-note-text")).toHaveText(["Second", "Long above 1.19"]);

  await details.locator(".sd-note").first().getByRole("button", { name: "Edit" }).click();
  await text.fill("Edited");
  await details.getByRole("button", { name: "Save", exact: true }).click();
  await details.locator(".sd-note").nth(1).getByRole("button", { name: "Delete" }).click();
  await page.locator("[data-platform-dialog]").getByRole("button", { name: "Delete" }).click();
  await expect(details.locator(".sd-note-text")).toHaveText(["Edited"]);

  // Signed out, a reload opens the default symbol.
  await page.reload();
  await expect(page.locator(".sd-symbol")).not.toBeEmpty({ timeout: 45_000 });
  await pick(page, "GBPUSD");
  await expect(page.locator(".sd-latest-note")).toHaveText("Edited");
  await pick(page, "EURUSD");
  await expect(page.locator(".sd-latest-note")).toHaveCount(0);
});

test("a new row and the chart's row are scrolled into the shorter watchlist", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 600 });
  await open(page);
  for (const symbol of PAIRS) {
    if (await page.locator(`[data-watchlist-symbol="${symbol}"]`).count()) continue;
    await addSymbol(page, symbol);
    await expect.poll(() => rowInView(page, symbol)).toBe(true);
  }
  const symbols = await page.locator("[data-watchlist-symbol]").evaluateAll((rows) =>
    rows.map((row) => (row as HTMLElement).dataset.watchlistSymbol!));
  const list = page.locator(".wl-body");
  expect(await list.evaluate((body) => body.scrollHeight - body.clientHeight)).toBeGreaterThan(100);

  await page.locator(`[data-watchlist-symbol="${symbols.at(-1)}"]`).click();
  for (let i = 0; i < symbols.length - 1; i += 1) await page.keyboard.press("ArrowUp");
  await expect(page.locator(".sd-symbol")).toHaveText(symbols[0]);
  expect(await rowInView(page, symbols[0])).toBe(true);
  for (let i = 0; i < symbols.length - 1; i += 1) await page.keyboard.press("ArrowDown");
  await expect(page.locator(".sd-symbol")).toHaveText(symbols.at(-1)!);
  expect(await rowInView(page, symbols.at(-1)!)).toBe(true);
});
