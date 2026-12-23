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

interface BackendState {
  symbol: string;
  status: "paused" | "playing";
  cursor: number;
  seq: number;
  version: number;
  refused: number;
  sourceSeconds: number;
}

function snapshot(state: BackendState) {
  return {
    id: "replay-pause", status: state.status, mode: "single_chart", generation: 1,
    version: state.version, lastEventSeq: state.seq, speed: 10, replayIntervalSeconds: 900,
    startTime: openTime(INITIAL_BARS - 1), simulatedTime: openTime(state.cursor),
    tracks: [{
      id: "track-0", slot: 0, symbol: state.symbol, provider: "mt5", marketCalendar: `mt5:${state.symbol}:UTC`,
      chartTimeframe: "15m", cursorSeq: state.cursor, visibleThrough: openTime(state.cursor),
      dataset: {
        id: "dataset-0", dataKind: "bars", sourceTimeframe: `${state.sourceSeconds / 60}m`, baseIntervalSeconds: state.sourceSeconds,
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

/**
 * Like the server on production: the bars of a step and its cursor are two messages that do not arrive together, and a
 * command is answered after its messages. A command for an older version is refused (`state.refused`). `sourceSeconds`: interval of the bars that the server steps through.
 * `seekDelay`: ms until it answers a step back. `barsDelay`: ms for all bars of a track.
 */
async function installBackend(page: Page, { sourceSeconds = 900, seekDelay = 0, barsDelay = 0 } = {}) {
  const symbols = ["EURUSD", "EURCZK"];
  const state: BackendState = { symbol: symbols[0], status: "paused", cursor: INITIAL_BARS - 1, seq: 0, version: 1, refused: 0, sourceSeconds };
  let stream: WebSocketRoute | null = null;
  const send = (type: string, payload: unknown) => {
    state.seq += 1;
    stream?.send(JSON.stringify({
      sessionId: "replay-pause", eventSeq: state.seq, version: state.version,
      simulatedTime: openTime(state.cursor), type, payload,
    }));
  };
  const reveal = async (count: number) => {
    const bars = Array.from({ length: count }, (_, offset) => bar(state.cursor + 1 + offset));
    state.cursor += count;
    send("track.bars.batch", { trackId: "track-0", bars });
    await new Promise((done) => setTimeout(done, 40));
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
      const command = request.postDataJSON() as { type: string; expectedVersion: number; payload?: { count?: number; time?: string } };
      if (command.type !== "pause" && command.expectedVersion !== state.version) {
        state.refused += 1;
        return fulfillJson(route, { error: { code: "version_conflict", message: "stale", details: { currentVersion: state.version } } }, 409);
      }
      state.version += 1;
      if (command.type === "play") state.status = "playing";
      if (command.type === "pause") state.status = "paused";
      if (command.type === "seek") await new Promise((done) => setTimeout(done, seekDelay));
      if (command.type === "step") await reveal(command.payload?.count ?? 1);
      if (command.type === "seek" || command.type === "restart") {
        const target = command.type === "seek" ? command.payload!.time! : openTime(INITIAL_BARS - 1);
        state.cursor = (Date.parse(target) - START) / STEP_MS;
        const cursor = { trackId: "track-0", cursorSeq: state.cursor, visibleThrough: openTime(state.cursor) };
        send("track.reset", cursor);
        send("cursor.advanced", cursor);
        send("state.changed", { status: "paused", speed: 10 });
      }
      await fulfillJson(route, { commandId: `c${state.version}`, status: "applied", duplicate: false, snapshot: snapshot(state) });
      return;
    }
    if (request.method() === "POST" && path.endsWith("/replay/sessions")) {
      const { tracks } = request.postDataJSON() as { tracks: { symbol: string }[] };
      state.symbol = tracks[0].symbol;
      return fulfillJson(route, snapshot(state), 202);
    }
    if (path.endsWith("/bars")) {
      const { cursor } = state;
      await new Promise((done) => setTimeout(done, barsDelay));
      return fulfillJson(route, {
        sessionId: "replay-pause", trackId: "track-0", chartTimeframe: "15m", cursorSeq: cursor,
        visibleThrough: openTime(cursor), bars: Array.from({ length: cursor + 1 }, (_, index) => bar(index)),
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
  await backend.reveal(BATCH);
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

test("the Replay toolbar leaves the time axis free and goes while the panel has the controls", async ({ page }) => {
  await installBackend(page);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect.poll(() => chartPrice(page), { timeout: 45_000 }).not.toBeNull();
  await page.waitForFunction(() => Boolean(window.__replaySelectionTest));
  await page.evaluate(() => window.__replaySelectionTest!.begin());
  await page.getByRole("slider", { name: "Replay start bar" }).press("Enter");

  // A start opens the panel, with all controls.
  const toolbar = page.locator("[data-replay-toolbar]");
  await expect(page.getByRole("button", { name: "Exit Replay", exact: true })).toBeVisible();
  await expect(toolbar).toHaveCount(0);

  const replay = page.getByRole("navigation", { name: "Widget bar" }).getByRole("button", { name: "Replay" });
  await replay.click();
  await expect(toolbar.getByRole("button", { name: "Play / pause" })).toBeVisible();
  const axisTop = async () => (await page.locator(".tv-lightweight-charts tr").last().boundingBox())!.y;
  await expect.poll(async () => { const { y, height } = (await toolbar.boundingBox())!; return y + height - await axisTop(); }).toBe(-8);
  const box = (await toolbar.boundingBox())!;
  // The navigation buttons stand above it, not under it.
  await page.mouse.move(box.x + box.width / 2, box.y - 30);
  const navigation = page.locator("[data-chart-navigation]");
  await expect(navigation).toHaveCSS("opacity", "1");
  const buttons = (await navigation.boundingBox())!;
  expect(buttons.y + buttons.height).toBeLessThanOrEqual(box.y);

  await replay.click();
  await expect(toolbar).toHaveCount(0);
});

test("the Replay toolbar is dragged by its grip, stays in the chart and keeps its place", async ({ page }) => {
  await installBackend(page);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect.poll(() => chartPrice(page), { timeout: 45_000 }).not.toBeNull();
  await page.waitForFunction(() => Boolean(window.__replaySelectionTest));
  await page.evaluate(() => window.__replaySelectionTest!.begin());
  await page.getByRole("slider", { name: "Replay start bar" }).press("Enter");
  await expect(page.getByRole("button", { name: "Exit Replay", exact: true })).toBeVisible();
  const replay = page.getByRole("navigation", { name: "Widget bar" }).getByRole("button", { name: "Replay" });
  await replay.click();

  const toolbar = page.locator("[data-replay-toolbar] > [data-chart-popup]");
  const grip = toolbar.locator("[data-chart-popup-drag-handle]");
  const box = async () => { const { x, y } = (await toolbar.boundingBox())!; return { x: Math.round(x), y: Math.round(y) }; };
  const dragBy = async (dx: number, dy: number) => {
    const { x, y, width, height } = (await grip.boundingBox())!;
    const from = { x: x + width / 2, y: y + height / 2 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + dx, from.y + dy, { steps: 6 });
    await page.mouse.up();
  };
  await expect(toolbar.getByRole("button", { name: "Play / pause" })).toBeVisible();
  // The chart has its new height once the panel is gone.
  let first = await box();
  await expect.poll(async () => { const before = first; first = await box(); return before.y === first.y; }, { intervals: [300] }).toBe(true);
  const range = () => page.evaluate(() => window.__chartInteractionTest!.snapshot().actualLogicalRange);
  const shown = await range();
  expect(shown).toBeTruthy();

  await dragBy(-120, -200);
  const placed = { x: first.x - 120, y: first.y - 200 };
  expect(await box()).toEqual(placed);
  expect(await range(), "the chart does not pan with it").toEqual(shown);
  // Its buttons still work there.
  await toolbar.getByRole("button", { name: "Forward one bar" }).click();
  await expect.poll(() => chartPrice(page)).toBe(closeText(INITIAL_BARS));

  // The panel takes the toolbar away; it comes back where it was put.
  await replay.click();
  await expect(toolbar).toHaveCount(0);
  await replay.click();
  await expect.poll(box).toEqual(placed);

  await dragBy(-3000, -3000);
  const chart = (await page.locator("[data-chart-popup-bounds]").first().boundingBox())!;
  expect(await box()).toEqual({ x: Math.round(chart.x + 6), y: Math.round(chart.y + 6) });

  await grip.dblclick();
  await expect.poll(box).toEqual(first);
  expect(await page.evaluate(() => localStorage.getItem("tv:replayToolbarOffset"))).toBeNull();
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

const COLORS = {
  label: "#00ff00", mark: "#ff00ff", polyline: "#00ffff", plot: "#8000ff",
  lastLabel: "#ffff00", lastMark: "#ff0000", lastLine: "#0000ff", lastBox: "#ff8000",
};
type Drawn = keyof typeof COLORS;

/**
 * What the backend answers, `latency` ms later, for a plot, a label at `bar_index + 3`, a polyline from
 * `bar_index - 4` to `bar_index + 2`, `plotshape(true, offset = 5)`, and, on the last bar alone, a label,
 * a mark, a line from `bar_index - 3` and a box from `bar_index - 2`.
 */
async function installScript(page: Page, latency = 0) {
  const script = { type: "fixture-ahead", name: "Fixture Ahead" };
  await page.addInitScript(({ type, name }) => {
    window.localStorage.setItem("ui", JSON.stringify({ theme: "dark" }));
    window.localStorage.setItem("indicators", JSON.stringify([{ id: "ahead", type, name, visible: true, separatePane: false }]));
  }, script);
  const cutoffs: (number | undefined)[] = [];
  await page.route("**/api/v1/indicator-runtime/**", async (route) => {
    if (route.request().url().endsWith("/catalog")) {
      return fulfillJson(route, {
        indicators: [{ ...script, overlay: true, shortTitle: script.name, inputs: [], styles: [], requiresHistoryContext: false, sourceAvailable: false }],
        errors: [],
      });
    }
    await new Promise((done) => setTimeout(done, latency));
    await fulfillIndicatorRuntimeCompute(route, ({ indicatorId, candles = [], replayCutoff }) => {
      cutoffs.push(replayCutoff);
      const bars = candles.filter(({ time }) => time <= (replayCutoff ?? Infinity));
      const last = bars.at(-1);
      if (!last) return { result: { id: indicatorId, series: [] }, errors: [] };
      const marks = bars.map(({ time, close }) => ({ time: time + (5 * STEP_MS) / 1000, value: close }));
      const drawing = { lineStyle: 0, lastValueVisible: false, statusLineVisible: false };
      const label = { price: last.close * 1.0005, text: "", color: "#000000", style: "label.style_square", size: "normal" };
      const flat = (from: number, value: number) => [{ time: bars.at(from)!.time, value }, { time: last.time, value }];
      return {
        result: {
          id: indicatorId,
          series: [{
            key: "plot", type: "line", plot: true, color: COLORS.plot, ...drawing, lineWidth: 4,
            data: bars.map(({ time, low }) => ({ time, value: low * 0.995 })),
          }, {
            key: "mark", type: "marks", color: COLORS.mark, ...drawing, data: marks.filter(({ time }) => time <= last.time),
            mark: { kind: "shape", shape: "square", location: "absolute", size: "tiny", offset: 5, ahead: marks.filter(({ time }) => time > last.time) },
          }, {
            key: "polyline", type: "line", drawing: "polyline", color: COLORS.polyline, ...drawing, lineWidth: 3,
            data: [{ time: last.time, value: last.close }], path: { bars: [-4, -1, 2], prices: [last.low, last.low * 0.9995, last.low] },
          }, {
            key: "last mark", type: "marks", color: COLORS.lastMark, ...drawing, data: [{ time: last.time, value: last.high }],
            mark: { kind: "shape", shape: "square", location: "abovebar", size: "normal" },
          }, {
            key: "last line", type: "line", drawing: "line", color: COLORS.lastLine, ...drawing, lineWidth: 4, data: flat(-4, last.close * 0.985),
          }, {
            key: "last box", type: "baselineFill", drawing: "box", color: COLORS.lastBox, ...drawing, baseValue: last.close * 0.975, data: flat(-3, last.close * 0.98),
          }],
          labels: [
            { ...label, key: "label", time: last.time + (3 * STEP_MS) / 1000, ahead: 3, backgroundColor: COLORS.label },
            { ...label, key: "last label", time: last.time, price: last.close * 1.02, backgroundColor: COLORS.lastLabel },
          ],
        },
        errors: [],
      };
    });
  });
  return cutoffs;
}

/** Look at every frame for `ms`: how many had nothing in each colour. A mark must be further to the right than the plot. */
const framesWithout = (page: Page, ms: number) => page.evaluate(async ({ duration, colors }) => {
  const wanted = Object.entries(colors).map(([name, color]) => [name, parseInt(color.slice(1), 16)] as const);
  const without = Object.fromEntries(wanted.map(([name]) => [name, 0])) as Record<Drawn, number>;
  let frames = 0;
  const canvases = Array.from(document.querySelectorAll<HTMLCanvasElement>(".tv-lightweight-charts canvas"))
    .filter((canvas) => canvas.clientWidth > 300 && canvas.clientHeight > 200);
  for (const end = performance.now() + duration; performance.now() < end;) {
    await new Promise((done) => requestAnimationFrame(done));
    const right = Object.fromEntries(wanted.map(([name]) => [name, -1])) as Record<Drawn, number>;
    for (const canvas of canvases) {
      const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
      for (let index = 0; index < data.length; index += 16) {
        if (data[index + 3] < 200) continue;
        const color = (data[index] << 16) | (data[index + 1] << 8) | data[index + 2];
        for (const [name, value] of wanted) {
          if (color === value) right[name as Drawn] = Math.max(right[name as Drawn], (index / 4) % canvas.width);
        }
      }
    }
    frames += 1;
    for (const [name] of wanted) {
      if (right[name as Drawn] < 0 || (name === "mark" && right.mark <= right.plot)) without[name as Drawn] += 1;
    }
  }
  return { frames, without };
}, { duration: ms, colors: COLORS });
const NOTHING_MISSING = Object.fromEntries(Object.keys(COLORS).map((name) => [name, 0]));

/** Runs `action`, which ends at the bar `target`: every frame must have the bars and all that belongs to them. */
async function expectWholeFrames(page: Page, target: number, action: () => Promise<unknown>) {
  const watched = framesWithout(page, 1500);
  await action();
  await expect.poll(() => chartPrice(page)).toBe(closeText(target));
  const { frames, without } = await watched;
  expect(frames).toBeGreaterThan(20);
  expect(without).toEqual(NOTHING_MISSING);
}

async function startScriptedReplay(page: Page) {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect.poll(() => chartPrice(page), { timeout: 45_000 }).not.toBeNull();
  await expect.poll(async () => (await framesWithout(page, 100)).without).toEqual(NOTHING_MISSING);
  await page.waitForFunction(() => Boolean(window.__replaySelectionTest));
  await page.evaluate(() => window.__replaySelectionTest!.begin());
  await expectWholeFrames(page, INITIAL_BARS - 1, () => page.getByRole("slider", { name: "Replay start bar" }).press("Enter"));
}

for (const latency of [0, 300]) {
  test(`what a script draws at and after its last bar stays while a fast Replay is drawn (answers after ${latency} ms)`, async ({ page }) => {
    const cutoffs = await installScript(page, latency);
    const backend = await installBackend(page);
    await startScriptedReplay(page);
    const start = INITIAL_BARS - 1;
    cutoffs.length = 0;
    await playSteps(page, backend, start, 3);
    // One request a step: none for the new bars with the old cursor.
    expect(cutoffs).toEqual([1, 2, 3].map((step) => Date.parse(openTime(start + step * BATCH)) / 1000));
  });
}

test("a fast Replay over bars seen before keeps what a script draws at its last bar", async ({ page }) => {
  await installScript(page, 300);
  const backend = await installBackend(page);
  await startScriptedReplay(page);
  const click = (button: string, target: number) =>
    expectWholeFrames(page, target, () => page.getByRole("button", { name: button, exact: true }).first().click());
  const start = INITIAL_BARS - 1;
  await click("Forward 10 bars", start + 10);
  await click("Forward 10 bars", start + 20);
  await click("Next bar", start + 21);
  // The answers for the bars played next are made on the way back.
  for (const target of [start + 11, start + 1, start - 9]) await click("Rewind 10 bars", target);
  await playSteps(page, backend, start - 9, 3);
});

/** Plays `steps` steps of ten bars from the bar `start`, a second each, as at 10x. */
async function playSteps(page: Page, backend: Awaited<ReturnType<typeof installBackend>>, start: number, steps: number) {
  await page.getByRole("button", { name: "Play", exact: true }).first().click();
  await expect.poll(() => backend.state.status).toBe("playing");
  const watched = framesWithout(page, steps * 1000 + 300);
  for (let step = 0; step < steps; step += 1) {
    await backend.reveal(BATCH);
    await page.waitForTimeout(960);
  }
  const { frames, without } = await watched;
  expect(frames).toBeGreaterThan(20);
  expect(without).toEqual(NOTHING_MISSING);
  await expect.poll(() => chartPrice(page)).toBe(closeText(start + steps * BATCH));
}

test("a step back shows the bars and their indicators in one frame", async ({ page }) => {
  const cutoffs = await installScript(page, 300);
  const backend = await installBackend(page, { seekDelay: 60, barsDelay: 450 });
  await startScriptedReplay(page);
  const shown = INITIAL_BARS - 1 + 2 * BATCH;
  for (let step = 0; step < 2; step += 1) await page.getByRole("button", { name: "Forward 10 bars", exact: true }).first().click();
  await expect.poll(() => cutoffs.at(-1)).toBe(Date.parse(openTime(shown)) / 1000);
  await expect.poll(async () => (await framesWithout(page, 300)).without).toEqual(NOTHING_MISSING);

  const button = (name: string) => page.getByRole("button", { name, exact: true }).first();
  const back = async (name: string, target: number) => {
    cutoffs.length = 0;
    await expectWholeFrames(page, target, () => button(name).click());
    // The bars are known at the click: one request, before the server has moved.
    expect(cutoffs).toEqual([Date.parse(openTime(target)) / 1000]);
  };
  await back("Previous bar", shown - 1);
  await back("Previous bar", shown - 2);
  await back("Rewind 10 bars", shown - 12);

  // Quick steps back do not add up their waits, and none is lost or refused.
  await expectWholeFrames(page, shown - 16, () => button("Previous bar").evaluate(async (element: HTMLElement) => {
    for (let step = 0; step < 4; step += 1) {
      element.click();
      await new Promise((done) => setTimeout(done, 150));
    }
  }));
  expect(backend.state.refused).toBe(0);
});

for (const { sourceSeconds, atClick } of [{ sourceSeconds: 900, atClick: 1 }, { sourceSeconds: 60, atClick: 0 }]) {
  // A bar of 15 minutes is only partly formed after a step back by one minute; the chart has it whole.
  test(`a step back asks for indicators at the click only when a step is a whole bar (${sourceSeconds} s)`, async ({ page }) => {
    const cutoffs = await installScript(page);
    await installBackend(page, { sourceSeconds, seekDelay: 600 });
    await startScriptedReplay(page);
    await page.getByRole("button", { name: "Forward 10 bars", exact: true }).first().click();
    await expect.poll(() => chartPrice(page)).toBe(closeText(INITIAL_BARS - 1 + BATCH));
    await expect.poll(async () => (await framesWithout(page, 300)).without).toEqual(NOTHING_MISSING);

    cutoffs.length = 0;
    await page.getByRole("button", { name: "Previous bar", exact: true }).first().click();
    await page.waitForTimeout(300);
    expect(cutoffs).toHaveLength(atClick);
    await expect.poll(() => chartPrice(page)).toBe(closeText(INITIAL_BARS - 2 + BATCH));
    expect(cutoffs).toEqual([Date.parse(openTime(INITIAL_BARS - 2 + BATCH)) / 1000]);
  });
}
