import { expect, test, type Page, type Route, type WebSocketRoute } from "@playwright/test";
import { fulfillIndicatorRuntimeCompute } from "./indicatorRuntimeRoute";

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

/** What the backend answers for a label at `bar_index + 3` and a polyline from `bar_index - 4` to `bar_index + 2` on the last bar, and `plotshape(true, offset = 5)`. */
async function installScript(page: Page) {
  const script = { type: "fixture-ahead", name: "Fixture Ahead" };
  await page.addInitScript(({ type, name }) => {
    window.localStorage.setItem("ui", JSON.stringify({ theme: "dark" }));
    window.localStorage.setItem("indicators", JSON.stringify([{ id: "ahead", type, name, visible: true, separatePane: false }]));
  }, script);
  await page.route("**/api/v1/indicator-runtime/**", async (route) => {
    if (route.request().url().endsWith("/catalog")) {
      return fulfillJson(route, {
        indicators: [{ ...script, overlay: true, shortTitle: script.name, inputs: [], styles: [], requiresHistoryContext: false, sourceAvailable: false }],
        errors: [],
      });
    }
    await fulfillIndicatorRuntimeCompute(route, ({ indicatorId, candles = [], replayCutoff = Infinity }) => {
      const bars = candles.filter(({ time }) => time <= replayCutoff);
      const last = bars.at(-1);
      if (!last) return { result: { id: indicatorId, series: [] }, errors: [] };
      const marks = bars.map(({ time, close }) => ({ time: time + (5 * STEP_MS) / 1000, value: close }));
      return {
        result: {
          id: indicatorId,
          series: [{
            key: "mark", type: "marks", color: "#ff00ff", lastValueVisible: false, statusLineVisible: false,
            data: marks.filter(({ time }) => time <= last.time),
            mark: { kind: "shape", shape: "square", location: "absolute", size: "tiny", offset: 5, ahead: marks.filter(({ time }) => time > last.time) },
          }, {
            key: "polyline", type: "line", drawing: "polyline", color: "#00ffff", lineWidth: 3, lineStyle: 0, lastValueVisible: false, statusLineVisible: false,
            data: [{ time: last.time, value: last.close }], path: { bars: [-4, -1, 2], prices: [last.low, last.low * 0.9995, last.low] },
          }],
          labels: [{ key: "label", time: last.time + (3 * STEP_MS) / 1000, ahead: 3, price: last.close * 1.0005, text: "", color: "#000000", backgroundColor: "#00ff00", style: "label.style_square", size: "normal" }],
        },
        errors: [],
      };
    });
  });
}

/** Look at every frame for `ms`: how many had no label, no polyline, and no mark further to the right than the label. */
const framesWithout = (page: Page, ms: number) => page.evaluate(async (duration) => {
  const seen = { frames: 0, label: 0, mark: 0, polyline: 0 };
  const canvases = Array.from(document.querySelectorAll<HTMLCanvasElement>(".tv-lightweight-charts canvas"))
    .filter((canvas) => canvas.clientWidth > 300 && canvas.clientHeight > 200);
  for (const end = performance.now() + duration; performance.now() < end;) {
    await new Promise((done) => requestAnimationFrame(done));
    let label = -1;
    let mark = -1;
    let polyline = false;
    for (const canvas of canvases) {
      const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
      for (let index = 0; index < data.length; index += 16) {
        if (data[index + 3] < 200) continue;
        if (data[index] < 3 && data[index + 1] > 252 && data[index + 2] < 3) label = Math.max(label, (index / 4) % canvas.width);
        if (data[index] < 3 && data[index + 1] > 252 && data[index + 2] > 252) polyline = true;
        if (data[index] > 252 && data[index + 1] < 3 && data[index + 2] > 252) mark = Math.max(mark, (index / 4) % canvas.width);
      }
    }
    seen.frames += 1;
    if (label < 0) seen.label += 1;
    if (mark <= label) seen.mark += 1;
    if (!polyline) seen.polyline += 1;
  }
  return seen;
}, ms);

test("a label, a mark and a polyline that go past the last bar stay while the bars of a fast Replay are drawn", async ({ page }) => {
  await installScript(page);
  const backend = await installBackend(page);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect.poll(() => chartPrice(page), { timeout: 45_000 }).not.toBeNull();
  await page.waitForFunction(() => Boolean(window.__replaySelectionTest));
  await page.evaluate(() => window.__replaySelectionTest!.begin());
  await page.getByRole("slider", { name: "Replay start bar" }).press("Enter");
  await expect.poll(() => chartPrice(page)).toBe(closeText(INITIAL_BARS - 1));
  await expect.poll(() => framesWithout(page, 100)).toMatchObject({ label: 0, mark: 0, polyline: 0 });

  await page.getByRole("button", { name: "Play", exact: true }).first().click();
  await expect.poll(() => backend.state.status).toBe("playing");
  const watched = framesWithout(page, 3300);
  for (let step = 0; step < 3; step += 1) {
    backend.reveal(BATCH);
    await page.waitForTimeout(1000);
  }
  const { frames, ...without } = await watched;
  expect(frames).toBeGreaterThan(20);
  expect(without).toEqual({ label: 0, mark: 0, polyline: 0 });
  await expect.poll(() => chartPrice(page)).toBe(closeText(INITIAL_BARS - 1 + 3 * BATCH));
});
