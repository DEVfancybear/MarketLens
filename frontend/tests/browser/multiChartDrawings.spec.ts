import { expect, test, type Page } from "@playwright/test";
import { fulfillIndicatorRuntimeCompute } from "./indicatorRuntimeRoute";

/**
 * Drawings in multi-chart layouts, used like a person does: draw, select, move,
 * delete, copy and undo while jumping between charts, symbols and chart tabs.
 * A drawing must stay with the chart and symbol it was made on.
 */

const LAST_BAR = 1_704_067_200 + 899 * 60;
const TIMEFRAME_SECONDS: Record<string, number> = { "1m": 60, "5m": 300, "15m": 900, "1H": 3600, "4H": 14_400, "1D": 86_400 };
const BASE_PRICE: Record<string, number> = { EURUSD: 1.08, GBPUSD: 1.27 };

interface StoredDrawing {
  symbol: string;
  id: string;
  tool: string;
  chartId?: string;
  layoutId?: string;
  points: { time: number; price: number }[];
}

async function mockMarket(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route("**/api/v1/mt5/symbols", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      connected: true,
      source: "playwright",
      count: 2,
      streamSymbols: ["EURUSD", "GBPUSD"],
      symbols: ["EURUSD", "GBPUSD"].map((name) => ({
        name, description: name, visible: true, digits: 5, point: 0.00001, spread: 0,
        trade_mode: 4, currency_base: name.slice(0, 3), currency_profit: "USD",
      })),
    }),
  }));
  await page.route("**/api/v1/mt5/history?*", (route) => {
    const params = new URL(route.request().url()).searchParams;
    const symbol = params.get("symbol") ?? "EURUSD";
    const timeframe = params.get("timeframe") ?? "15m";
    const step = TIMEFRAME_SECONDS[timeframe] ?? 900;
    const candles = Array.from({ length: 200 }, (_, index) => {
      const open = (BASE_PRICE[symbol] ?? 1.08) + index * 0.00005;
      const close = open + (index % 2 === 0 ? 0.00003 : -0.00002);
      return {
        time: LAST_BAR - (199 - index) * step, open, close,
        high: Math.max(open, close) + 0.00004, low: Math.min(open, close) - 0.00004, volume: 100 + index,
      };
    });
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ connected: true, bridgeUrl: "playwright", source: "playwright", symbol, timeframe, candles, hasMore: false }),
    });
  });
  await page.route("**/api/v1/indicator-runtime/**", (route) =>
    route.request().url().endsWith("/catalog")
      ? route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ indicators: [], errors: [] }) })
      : fulfillIndicatorRuntimeCompute(route, (payload) => ({ result: { id: payload.indicatorId ?? "x", series: [] }, errors: [] })));
}

async function chooseArrangement(page: Page, arrangement: string) {
  await page.getByRole("button", { name: "Layout", exact: true }).click();
  await page.getByRole("menuitemradio", { name: arrangement, exact: true }).click();
}

async function openLayout(page: Page, arrangement: string) {
  await mockMarket(page);
  await page.goto("/");
  await expect(page.locator('[data-platform="desktop"]')).toBeVisible({ timeout: 45_000 });
  await chooseArrangement(page, arrangement);
  await page.waitForFunction(() => Boolean(window.__drawingInteractionTest));
  await page.evaluate(() => window.__drawingInteractionTest!.clear());
}

const snapshot = (page: Page) => page.evaluate(() => window.__drawingInteractionTest!.snapshot());

/** Everything the browser has stored, whichever chart or tab is shown. */
const stored = (page: Page): Promise<StoredDrawing[]> => page.evaluate(() =>
  Object.keys(localStorage).filter((key) => key.includes("drawings:")).flatMap((key) =>
    (JSON.parse(localStorage.getItem(key) ?? "[]") as { id: string; tool: string; points: { time: number; price: number }[]; sync?: { chartId?: string; layoutId?: string } }[])
      .map((drawing) => ({
        symbol: key.slice(key.indexOf("drawings:") + 9), id: drawing.id, tool: drawing.tool,
        chartId: drawing.sync?.chartId, layoutId: drawing.sync?.layoutId, points: drawing.points,
      }))));

const pane = (page: Page, slot: number) => page.locator(`[data-chart-slot="${slot}"]`);

/** Drawings on each chart, in slot order: the active chart's own, the previews' painted ones. */
async function shown(page: Page): Promise<number[]> {
  return page.locator("[data-chart-slot]").evaluateAll((slots) => slots
    .sort((a, b) => Number(a.getAttribute("data-chart-slot")) - Number(b.getAttribute("data-chart-slot")))
    .map((slot) => slot.hasAttribute("data-active-chart")
      ? window.__drawingInteractionTest!.snapshot().visibleDrawingIds.length
      : Number(slot.querySelector("[data-drawing-preview-canvas]")?.getAttribute("data-drawing-count") ?? -1)));
}

async function at(page: Page, slot: number, x: number, y: number) {
  const box = (await pane(page, slot).boundingBox())!;
  return { x: box.x + box.width * x, y: box.y + box.height * y };
}

/** Select a chart the keyboard way, so nothing on it is pressed. */
async function activate(page: Page, slot: number) {
  if (await pane(page, slot).getAttribute("data-active-chart")) return;
  await page.getByRole("button", { name: new RegExp(`^Activate chart ${slot + 1}:`) }).press("Enter");
  await expect(pane(page, slot)).toHaveAttribute("data-active-chart", "true");
  await page.waitForTimeout(250);
}

async function pickTrendline(page: Page) {
  await page.getByRole("button", { name: "Trend tools", exact: true }).click();
  await page.getByRole("button", { name: /^Trendline\b/ }).last().click();
  await expect.poll(async () => (await snapshot(page)).activeTool).toBe("trendline");
}

/** Draw a trend line on the active chart and return its id. */
async function drawLine(page: Page, slot: number, from = [0.25, 0.65], to = [0.6, 0.4]) {
  const before = new Set((await snapshot(page)).drawings.map((drawing) => drawing.id));
  await pickTrendline(page);
  const a = await at(page, slot, from[0]!, from[1]!);
  const b = await at(page, slot, to[0]!, to[1]!);
  await page.mouse.click(a.x, a.y);
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2);
  await page.mouse.click(b.x, b.y);
  await expect.poll(async () => (await snapshot(page)).drawings.length).toBe(before.size + 1);
  return (await snapshot(page)).drawings.find((drawing) => !before.has(drawing.id))!.id;
}

async function pickSymbol(page: Page, symbol: string) {
  const row = page.locator(`[data-watchlist-symbol="${symbol}"]`);
  if (!(await row.count())) {
    await page.getByRole("button", { name: "Add symbol" }).click();
    await page.getByRole("textbox", { name: "Search symbol" }).fill(symbol);
    await page.getByRole("option", { name: new RegExp(symbol) }).first().click();
    await page.keyboard.press("Escape");
    await expect(row).toBeVisible();
  }
  await row.click();
  await expect.poll(() => page.title()).toContain(symbol);
  await page.waitForTimeout(400);
}

const undo = (page: Page) => page.keyboard.press("Control+z");
const redo = (page: Page) => page.keyboard.press("Control+y");
/** Room for a wrong write to appear before asserting that nothing changed. */
const settle = (page: Page) => page.waitForTimeout(300);

test("undo and redo on another chart act on the chart that owns the drawing", async ({ page }) => {
  await openLayout(page, "2 Horizontal");
  const id = await drawLine(page, 0);
  const owner = (await stored(page))[0]!.chartId;
  await activate(page, 1);
  await undo(page);
  await expect.poll(async () => (await stored(page)).length).toBe(0);
  await expect.poll(() => shown(page)).toEqual([0, 0]);
  await redo(page);
  await settle(page);
  expect((await stored(page)).map((d) => [d.id, d.chartId])).toEqual([[id, owner]]);
  expect(await shown(page)).toEqual([1, 0]);
});

test("undoing a delete from another chart restores it where it was", async ({ page }) => {
  await openLayout(page, "2 Horizontal");
  const id = await drawLine(page, 0);
  const owner = (await stored(page))[0]!.chartId;
  await page.keyboard.press("Delete");
  await expect.poll(async () => (await stored(page)).length).toBe(0);
  await activate(page, 1);
  await undo(page);
  await settle(page);
  expect((await stored(page)).map((d) => [d.id, d.chartId])).toEqual([[id, owner]]);
  expect(await shown(page)).toEqual([1, 0]);
});

test("undoing a delete from a chart of another symbol keeps the symbol", async ({ page }) => {
  await openLayout(page, "2 Horizontal");
  await activate(page, 1);
  await pickSymbol(page, "GBPUSD");
  await activate(page, 0);
  await pickSymbol(page, "EURUSD");
  const id = await drawLine(page, 0);
  await page.keyboard.press("Delete");
  await expect.poll(async () => (await stored(page)).length).toBe(0);
  await activate(page, 1);
  await undo(page);
  await settle(page);
  expect((await stored(page)).map((d) => [d.symbol, d.id])).toEqual([["EURUSD", id]]);
  expect(await shown(page)).toEqual([1, 0]);
});

test("undoing a move from another chart moves the line back", async ({ page }) => {
  await openLayout(page, "2 Horizontal");
  await drawLine(page, 0);
  const original = (await stored(page))[0]!.points;
  const middle = await at(page, 0, 0.425, 0.525);
  await page.mouse.move(middle.x, middle.y);
  await page.mouse.down();
  await page.mouse.move(middle.x + 50, middle.y + 40, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await stored(page))[0]!.points).not.toEqual(original);
  await activate(page, 1);
  await undo(page);
  await expect.poll(async () => (await stored(page))[0]!.points).toEqual(original);
  expect(await shown(page)).toEqual([1, 0]);
});

test("a drawing pasted on another chart belongs to that chart", async ({ page }) => {
  await openLayout(page, "2 Horizontal");
  const source = await drawLine(page, 0);
  const owner = (await stored(page))[0]!.chartId;
  await page.keyboard.press("Control+c");
  await activate(page, 1);
  await page.evaluate(() => document.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: new DataTransfer() })));
  await expect.poll(async () => (await stored(page)).length).toBe(2);
  const copy = (await stored(page)).find((d) => d.id !== source)!;
  expect(copy.chartId).not.toBe(owner);
  await activate(page, 0);
  await expect.poll(() => shown(page)).toEqual([1, 1]);
});

test("a drawing pasted on a chart of another symbol gets that symbol", async ({ page }) => {
  await openLayout(page, "2 Horizontal");
  await activate(page, 1);
  await pickSymbol(page, "GBPUSD");
  await activate(page, 0);
  await pickSymbol(page, "EURUSD");
  const source = await drawLine(page, 0);
  await page.keyboard.press("Control+c");
  await activate(page, 1);
  await page.evaluate(() => document.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: new DataTransfer() })));
  await expect.poll(async () => (await stored(page)).length).toBe(2);
  expect((await stored(page)).find((d) => d.id !== source)!.symbol).toBe("GBPUSD");
  await activate(page, 0);
  await activate(page, 1);
  expect((await snapshot(page)).drawings).toHaveLength(1);
});

test("Delete after selecting another chart leaves the first chart's drawing", async ({ page }) => {
  await openLayout(page, "2 Horizontal");
  await drawLine(page, 0);
  expect((await snapshot(page)).selectedDrawingId).not.toBeNull();
  const empty = await at(page, 1, 0.3, 0.8);
  await page.mouse.click(empty.x, empty.y);
  await expect(pane(page, 1)).toHaveAttribute("data-active-chart", "true");
  await page.keyboard.press("Delete");
  await settle(page);
  expect(await stored(page)).toHaveLength(1);
  expect(await shown(page)).toEqual([1, 0]);
});

test("a line started on one chart is never finished on another", async ({ page }) => {
  await openLayout(page, "2 Horizontal");
  await pickTrendline(page);
  const a = await at(page, 0, 0.3, 0.6);
  await page.mouse.click(a.x, a.y);
  const b = await at(page, 1, 0.3, 0.6);
  await page.mouse.click(b.x, b.y);
  await expect(pane(page, 1)).toHaveAttribute("data-active-chart", "true");
  await settle(page);
  const c = await at(page, 1, 0.6, 0.4);
  await page.mouse.move(c.x - 20, c.y + 10);
  await page.mouse.click(c.x, c.y);
  await settle(page);
  // Whatever was committed lies on chart 2; the half line on chart 1 is gone.
  const drawings = await stored(page);
  expect(drawings).toHaveLength(1);
  expect(await shown(page)).toEqual([0, 1]);
});

test("pressing a drawing on an inactive chart selects and drags that drawing", async ({ page }) => {
  await openLayout(page, "2 Horizontal");
  const first = await drawLine(page, 0);
  await activate(page, 1);
  const second = await drawLine(page, 1);
  await activate(page, 0);
  const before = await stored(page);
  const middle = await at(page, 1, 0.425, 0.525);
  await page.mouse.click(middle.x, middle.y);
  await expect(pane(page, 1)).toHaveAttribute("data-active-chart", "true");
  await expect.poll(async () => (await snapshot(page)).selectedDrawingId).toBe(second);
  await activate(page, 0);
  await page.mouse.move(middle.x, middle.y);
  await page.mouse.down();
  await page.mouse.move(middle.x + 60, middle.y + 40, { steps: 12 });
  await page.waitForTimeout(500);
  await page.mouse.move(middle.x + 70, middle.y + 45, { steps: 3 });
  await page.mouse.up();
  await settle(page);
  const after = await stored(page);
  const points = (list: StoredDrawing[], id: string) => list.find((d) => d.id === id)!.points;
  expect(points(after, first)).toEqual(points(before, first));
  expect(points(after, second)).not.toEqual(points(before, second));
});

test("undo in one chart tab never changes another tab's drawings", async ({ page }) => {
  await openLayout(page, "2 Horizontal");
  await drawLine(page, 0);
  await page.getByRole("button", { name: "Layout", exact: true }).click();
  await page.getByRole("menuitem", { name: "New chart tab", exact: true }).click();
  const tabs = page.getByRole("tablist", { name: "Chart tasks" }).getByRole("tab");
  await expect(tabs).toHaveCount(2);
  await expect(page.locator('[data-chart-layout="single"]')).toBeVisible();
  await page.waitForTimeout(400);
  await undo(page);
  await settle(page);
  expect(await stored(page)).toHaveLength(1);
  await drawLine(page, 0);
  await tabs.nth(0).click();
  await expect.poll(() => shown(page)).toEqual([1, 0]);
  await undo(page);
  // Tab 1's own last action was drawing its line.
  await expect.poll(() => shown(page)).toEqual([0, 0]);
  expect(await stored(page)).toHaveLength(1);
  await tabs.nth(1).click();
  await expect.poll(() => shown(page)).toEqual([1]);
});

test("random use over a 2×2 grid keeps every drawing on its chart", async ({ page }) => {
  test.setTimeout(400_000);
  await openLayout(page, "Grid 2×2");
  await activate(page, 3);
  await pickSymbol(page, "GBPUSD");
  let seed = Number(process.env.STRESS_SEED ?? 7);
  const random = (n: number) => { seed = (seed * 1_103_515_245 + 12_345) & 0x7fffffff; return (seed >> 8) % n; };
  // What a person expects: drawing id -> chart, with one undo list for the layout.
  let model = new Map<string, number>();
  let past: Map<string, number>[] = [];
  let future: Map<string, number>[] = [];
  const record = (next: Map<string, number>) => { past.push(model); future = []; model = next; };
  let copied = false;
  const log: string[] = [];
  let slot = 3;
  for (let step = 0; step < Number(process.env.STRESS_STEPS ?? 40); step += 1) {
    const action = random(10);
    if (action <= 1) {
      slot = random(4);
      log.push(`activate ${slot + 1}`);
      await activate(page, slot);
    } else if (action <= 4) {
      // Above the zoom buttons that appear at the bottom of a chart.
      const y = 0.25 + random(5) * 0.08;
      const id = await drawLine(page, slot, [0.2 + random(3) * 0.05, y], [0.55, y + 0.08]);
      log.push(`draw ${id} on ${slot + 1}`);
      record(new Map(model).set(id, slot));
    } else if (action === 5) {
      const selected = (await snapshot(page)).selectedDrawingId;
      log.push(`delete ${selected} on ${slot + 1}`);
      await page.keyboard.press("Delete");
      if (selected) {
        expect(model.get(selected), log.join("\n")).toBe(slot);
        const next = new Map(model);
        next.delete(selected);
        record(next);
      }
    } else if (action === 6) {
      log.push("undo");
      await undo(page);
      const previous = past.pop();
      if (previous) { future.push(model); model = previous; }
    } else if (action === 7) {
      log.push("redo");
      await redo(page);
      const next = future.pop();
      if (next) { past.push(model); model = next; }
    } else if (action === 8) {
      if ((await snapshot(page)).selectedDrawingId) {
        await page.keyboard.press("Control+c");
        copied = true;
      }
      if (!copied) continue;
      const target = random(4);
      await activate(page, target);
      slot = target;
      const before = new Set((await stored(page)).map((d) => d.id));
      await page.evaluate(() => document.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: new DataTransfer() })));
      await expect.poll(async () => (await stored(page)).length).toBe(before.size + 1);
      const id = (await stored(page)).find((d) => !before.has(d.id))!.id;
      log.push(`paste ${id} on ${slot + 1}`);
      record(new Map(model).set(id, slot));
    } else {
      // Leave at once, twice, before anything settles.
      const [a, b] = [random(4), random(4)];
      for (const target of [a, b]) {
        const button = page.getByRole("button", { name: new RegExp(`^Activate chart ${target + 1}:`) });
        if (await button.count()) await button.press("Enter");
      }
      slot = b;
      log.push(`jump ${a + 1} ${b + 1}`);
      await expect(pane(page, slot)).toHaveAttribute("data-active-chart", "true");
      await page.waitForTimeout(250);
    }
    await expect.poll(async () => ({
      ids: (await stored(page)).map((d) => d.id).sort(),
      shown: await shown(page),
    }), { message: log.join("\n") }).toEqual({
      ids: [...model.keys()].sort(),
      shown: [0, 1, 2, 3].map((s) => [...model.values()].filter((owner) => owner === s).length),
    });
  }
  const ownership = async () => (await stored(page)).map((d) => `${d.id} ${d.symbol} ${d.chartId}`).sort();
  const before = await ownership();
  await page.reload();
  await expect(page.locator('[data-platform="desktop"]')).toBeVisible({ timeout: 45_000 });
  // Only an account keeps the grid itself; a guest opens it again.
  await pickSymbol(page, "EURUSD");
  await chooseArrangement(page, "Grid 2×2");
  await page.waitForFunction(() => Boolean(window.__drawingInteractionTest));
  await activate(page, 3);
  await pickSymbol(page, "GBPUSD");
  await expect.poll(() => shown(page)).toEqual([0, 1, 2, 3].map((s) => [...model.values()].filter((owner) => owner === s).length));
  expect(await ownership()).toEqual(before);
});

test("the same symbol on two intervals keeps two sets of drawings while switching fast", async ({ page }) => {
  await openLayout(page, "2 Horizontal");
  await activate(page, 1);
  await page.getByRole("button", { name: "5m", exact: true }).click();
  await expect(page.getByRole("button", { name: "Activate chart 1: EURUSD 15m", exact: true })).toBeAttached();
  await page.waitForTimeout(500);
  const right = await drawLine(page, 1);
  await activate(page, 0);
  const left = await drawLine(page, 0, [0.25, 0.3], [0.6, 0.5]);
  const before = await stored(page);
  for (let round = 0; round < 12; round += 1) {
    const slot = round % 2 === 0 ? 1 : 0;
    await page.getByRole("button", { name: new RegExp(`^Activate chart ${slot + 1}:`) }).press("Enter");
    await expect(pane(page, slot)).toHaveAttribute("data-active-chart", "true");
    expect((await snapshot(page)).drawings.map((d) => d.id)).toEqual([slot === 1 ? right : left]);
  }
  await expect.poll(() => shown(page)).toEqual([1, 1]);
  expect(await stored(page)).toEqual(before);
  // Changing the interval while a line is half drawn must not leave or lose anything.
  await pickTrendline(page);
  const a = await at(page, 0, 0.3, 0.7);
  await page.mouse.click(a.x, a.y);
  await page.getByRole("button", { name: "1m", exact: true }).click();
  await page.getByRole("button", { name: "15m", exact: true }).click();
  await page.keyboard.press("Escape");
  await settle(page);
  expect(await stored(page)).toEqual(before);
});

test("every undo takes back one action: draw, move, delete, duplicate", async ({ page }) => {
  await openLayout(page, "2 Horizontal");
  const id = await drawLine(page, 0);
  const original = (await stored(page))[0]!.points;
  const middle = await at(page, 0, 0.425, 0.525);
  await page.mouse.move(middle.x, middle.y);
  await page.mouse.down();
  await page.mouse.move(middle.x + 50, middle.y + 40, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await stored(page))[0]!.points).not.toEqual(original);
  const moved = (await stored(page))[0]!.points;
  await page.keyboard.press("Control+d");
  await expect.poll(async () => (await stored(page)).length).toBe(2);
  await undo(page);
  await expect.poll(async () => (await stored(page)).length).toBe(1);
  await page.mouse.click(middle.x + 50, middle.y + 40);
  await expect.poll(async () => (await snapshot(page)).selectedDrawingId).toBe(id);
  await page.keyboard.press("Delete");
  await expect.poll(async () => (await stored(page)).length).toBe(0);
  await undo(page);
  await expect.poll(async () => (await stored(page))[0]?.points).toEqual(moved);
  await undo(page);
  await expect.poll(async () => (await stored(page))[0]?.points).toEqual(original);
  await redo(page);
  await expect.poll(async () => (await stored(page))[0]?.points).toEqual(moved);
  await redo(page);
  await expect.poll(async () => (await stored(page)).length).toBe(0);
});

test("undo of a layout-synced drawing changes every chart that shows it", async ({ page }) => {
  await openLayout(page, "2 Horizontal");
  const id = await drawLine(page, 0);
  await page.evaluate((drawingId) => {
    const key = Object.keys(localStorage).find((name) => name.includes("drawings:EURUSD"))!;
    const rows = JSON.parse(localStorage.getItem(key)!) as { id: string; sync: Record<string, string> }[];
    const row = rows.find((item) => item.id === drawingId)!;
    row.sync = { mode: "layout-symbol", symbol: "EURUSD", layoutId: row.sync.layoutId! };
    localStorage.setItem(key, JSON.stringify(rows));
  }, id);
  // Reopen the page so the edited record is what both charts read.
  await page.reload();
  await expect(page.locator('[data-platform="desktop"]')).toBeVisible({ timeout: 45_000 });
  await chooseArrangement(page, "2 Horizontal");
  await page.waitForFunction(() => Boolean(window.__drawingInteractionTest));
  await expect.poll(() => shown(page)).toEqual([1, 1]);
  await page.waitForTimeout(800);
  const box = await page.evaluate((drawingId) => window.__drawingInteractionTest!.projectDrawing(drawingId), id);
  await page.mouse.click((box![0]!.x + box![1]!.x) / 2, (box![0]!.y + box![1]!.y) / 2);
  await expect.poll(async () => (await snapshot(page)).selectedDrawingId).toBe(id);
  await page.keyboard.press("Delete");
  await expect.poll(() => shown(page)).toEqual([0, 0]);
  await activate(page, 1);
  await undo(page);
  await expect.poll(() => shown(page)).toEqual([1, 1]);
  await redo(page);
  await expect.poll(() => shown(page)).toEqual([0, 0]);
});
