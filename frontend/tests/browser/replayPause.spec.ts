import { expect, test, type Page, type Route, type WebSocketRoute } from "@playwright/test";

/**
 * Pause while a 10x batch is still being drawn. The backend revealed the whole
 * batch before the pause, and the Replay panel, Next bar and simulated fills use
 * it, so the chart must show it too: never a half-drawn candle whose price did
 * not trade, never bars that only appear with the next step.
 */

const STEP_MS = 15 * 60_000;
const INITIAL_BARS = 60;
const BATCH = 10;
const START = Date.parse("2026-07-13T00:00:00.000Z");

function bar(index: number) {
  // Neighbouring closes are far apart, so any price between them is a bar that
  // is still being drawn.
  const open = 1.1 + index * 0.001;
  return {
    time: new Date(START + index * STEP_MS).toISOString(),
    open, high: open + 0.0012, low: open - 0.0004, close: open + 0.001, volume: 100 + index, complete: true,
  };
}
const openTime = (index: number) => bar(index).time;
const closeText = (index: number) => bar(index).close.toFixed(5);

function snapshot(state: { symbol: string; status: "paused" | "playing"; cursor: number; seq: number; version: number }) {
  return {
    id: "replay-pause", status: state.status, mode: "single_chart", generation: 1,
    version: state.version, lastEventSeq: state.seq, speed: 10, replayIntervalSeconds: 900,
    startTime: openTime(INITIAL_BARS - 1), simulatedTime: openTime(state.cursor),
    tracks: [{
      id: "track-0", slot: 0, symbol: state.symbol, provider: "mt5", marketCalendar: `mt5:${state.symbol}:UTC`,
      chartTimeframe: "15m", cursorSeq: state.cursor, visibleThrough: openTime(state.cursor),
      dataset: {
        id: "dataset-0", dataKind: "bars", sourceTimeframe: "15m", baseIntervalSeconds: 900,
        firstAvailableTime: openTime(0), lastAvailableTime: openTime(499), snapshotAt: openTime(499),
        rowCount: 500, checksumSha256: "0".repeat(64), status: "ready",
      },
    }],
    createdAt: openTime(0), updatedAt: openTime(0),
  };
}

async function fulfillJson(route: Route, body: unknown, status = 200) {
  await route.fulfill({
    status,
    contentType: "application/json",
    headers: {
      "access-control-allow-origin": route.request().headers().origin ?? "http://127.0.0.1:3000",
      "access-control-allow-credentials": "true",
      "access-control-allow-headers": "content-type",
      "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
    },
    body: JSON.stringify(body),
  });
}

async function installBackend(page: Page) {
  const symbols = ["EURUSD", "EURCZK"];
  const state = { symbol: symbols[0], status: "paused" as "paused" | "playing", cursor: INITIAL_BARS - 1, seq: 0, version: 1 };
  let stream: WebSocketRoute | null = null;
  const reveal = (count: number) => {
    const bars = Array.from({ length: count }, (_, offset) => bar(state.cursor + 1 + offset));
    state.cursor += count;
    const send = (type: string, payload: unknown) => {
      state.seq += 1;
      stream?.send(JSON.stringify({
        sessionId: "replay-pause", eventSeq: state.seq, version: state.version,
        simulatedTime: openTime(state.cursor), type, payload,
      }));
    };
    send("track.bars.batch", { trackId: "track-0", bars });
    send("cursor.advanced", {
      trackId: "track-0", cursorSeq: state.cursor, visibleThrough: openTime(state.cursor),
      rowCount: 500, lastAvailableTime: openTime(499),
    });
  };

  await page.route("**/api/v1/mt5/symbols", (route) => fulfillJson(route, {
    connected: true, source: "playwright", count: symbols.length, streamSymbols: symbols,
    symbols: symbols.map((name) => ({
      name, description: "Euro / US Dollar", visible: true, digits: 5, point: 0.00001,
      spread: 0, trade_mode: 4, currency_base: "EUR", currency_profit: "USD",
    })),
  }));
  await page.route("**/api/v1/mt5/history?*", (route) => fulfillJson(route, {
    connected: true, source: "playwright", symbol: new URL(route.request().url()).searchParams.get("symbol"), timeframe: "15m", hasMore: false,
    candles: Array.from({ length: 200 }, (_, index) => ({ ...bar(index), time: Date.parse(openTime(index)) / 1000 })),
  }));
  await page.routeWebSocket(/\/api\/v1\/replay\/sessions\/[^/]+\/stream/, (socket) => { stream = socket; });
  await page.route("**/api/v1/replay/sessions**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === "OPTIONS") return fulfillJson(route, null, 204);
    if (request.method() === "DELETE") return fulfillJson(route, { ...snapshot(state), status: "closed" });
    if (request.method() === "POST" && path.endsWith("/commands")) {
      const command = request.postDataJSON() as { type: string; payload?: { count?: number } };
      state.version += 1;
      if (command.type === "play") state.status = "playing";
      if (command.type === "pause") state.status = "paused";
      await fulfillJson(route, { commandId: `c${state.version}`, status: "applied", duplicate: false, snapshot: snapshot(state) });
      if (command.type === "step") reveal(command.payload?.count ?? 1);
      return;
    }
    if (request.method() === "POST" && path.endsWith("/replay/sessions")) {
      const { tracks } = request.postDataJSON() as { tracks: { symbol: string }[] };
      state.symbol = tracks[0].symbol;
      return fulfillJson(route, snapshot(state), 202);
    }
    if (path.endsWith("/bars")) {
      return fulfillJson(route, {
        sessionId: "replay-pause", trackId: "track-0", chartTimeframe: "15m", cursorSeq: state.cursor,
        visibleThrough: openTime(state.cursor), bars: Array.from({ length: state.cursor + 1 }, (_, index) => bar(index)),
      });
    }
    return fulfillJson(route, snapshot(state), request.method() === "POST" ? 202 : 200);
  });
  return { reveal, state };
}

const chartPrice = (page: Page) => page.evaluate(() =>
  document.querySelector('[aria-label*="current price"]')?.getAttribute("aria-label")?.match(/price ([\d.]+?)\.(?:\s|$)/)?.[1] ?? null);

test.use({ actionTimeout: 10_000 });

test("Pause inside a 10x batch shows the bars the backend revealed, and Next adds one", async ({ page }) => {
  const backend = await installBackend(page);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect.poll(() => chartPrice(page), { timeout: 45_000 }).not.toBeNull();

  await page.waitForFunction(() => Boolean(window.__replaySelectionTest));
  await page.evaluate(() => window.__replaySelectionTest!.begin());
  await page.getByRole("slider", { name: "Replay start bar" }).press("Enter");
  await expect.poll(() => chartPrice(page)).toBe(closeText(INITIAL_BARS - 1));

  await page.getByRole("button", { name: "Play", exact: true }).first().click();
  await expect.poll(() => backend.state.status).toBe("playing");
  backend.reveal(BATCH);
  // Two or three of the ten bars are drawn by now.
  await page.waitForTimeout(280);
  const moving = await chartPrice(page);
  expect(moving).not.toBe(closeText(INITIAL_BARS - 1 + BATCH));

  await page.getByRole("button", { name: "Pause", exact: true }).first().click();
  await expect.poll(() => chartPrice(page), { timeout: 1500 }).toBe(closeText(INITIAL_BARS - 1 + BATCH));
  await page.waitForTimeout(400);
  expect(await chartPrice(page)).toBe(closeText(INITIAL_BARS - 1 + BATCH));

  await page.getByRole("button", { name: "Next bar", exact: true }).first().click();
  await expect.poll(() => chartPrice(page)).toBe(closeText(INITIAL_BARS + BATCH));
});

test("a random bar or a typed date ends the bar picker", async ({ page }) => {
  await installBackend(page);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect.poll(() => chartPrice(page), { timeout: 45_000 }).not.toBeNull();
  await page.waitForFunction(() => Boolean(window.__replaySelectionTest));
  const selection = () => page.evaluate(() => window.__replaySelectionTest!.snapshot().selection);
  const pickBar = () => page.evaluate(() => window.__replaySelectionTest!.begin());

  await pickBar();
  await page.getByRole("button", { name: "Select bar", exact: true }).first().click();
  await page.getByRole("button", { name: "Random bar", exact: true }).click();
  await expect.poll(() => chartPrice(page)).toBe(closeText(INITIAL_BARS - 1));
  expect(await selection()).toBe("idle");

  await pickBar();
  await expect.poll(selection).not.toBe("idle");
  const date = page.getByRole("textbox", { name: "Go to date" });
  await date.fill("2026-05-01 12:00");
  await page.locator("form, div").filter({ has: date }).last()
    .getByRole("button", { name: "Go to", exact: true }).click();
  await expect.poll(selection).toBe("idle");
});

test("a symbol picked during Replay has its current price in the title", async ({ page }) => {
  await installBackend(page);
  const send = new Set<(price: number) => void>();
  let streamed = false;
  await page.routeWebSocket(/\/api\/v1\/mt5\/stream/, (socket) => {
    send.add((price) => socket.send(JSON.stringify({
      type: "snapshot", connected: true,
      ticks: [{ symbol: "EURCZK", bid: price, ask: price, timestamp: Date.now() / 1000 }],
    })));
    socket.onMessage((message) => {
      const { type, symbols } = JSON.parse(String(message)) as { type: string; symbols?: string[] };
      if (type === "set_symbols") streamed = Boolean(symbols?.includes("EURCZK"));
      else if (symbols?.includes("EURCZK")) streamed = type === "subscribe";
    });
  });

  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect.poll(() => chartPrice(page), { timeout: 45_000 }).not.toBeNull();
  await page.waitForFunction(() => Boolean(window.__replaySelectionTest));
  await page.evaluate(() => window.__replaySelectionTest!.begin());
  await page.getByRole("slider", { name: "Replay start bar" }).press("Enter");
  await expect.poll(() => chartPrice(page)).toBe(closeText(INITIAL_BARS - 1));

  await page.getByRole("button", { name: "EURUSD", exact: true }).first().click();
  const search = page.getByRole("dialog", { name: "Symbol Search" });
  await search.getByRole("textbox").fill("EURCZK");
  await search.getByRole("option", { name: /EURCZK/ }).click();

  // Like the server, send a price only while the page asks for the symbol.
  await expect.poll(async () => {
    if (streamed) for (const tick of send) tick(1.21);
    return page.title();
  }).toMatch(/^EURCZK 1\.21000/);
  await expect.poll(() => chartPrice(page)).toBe(closeText(INITIAL_BARS - 1));
});
