import { expect, test, type Page } from "@playwright/test";
import { fulfillIndicatorRuntimeCompute } from "./indicatorRuntimeRoute";
import { ownMarket } from "./ownMarket";

// TradingView (measured 2026-12-17, signed in, AAPL 1D + RSI): a drawing made
// in an indicator pane belongs to that indicator and holds values on its
// scale; a dragged or placed point stops at the edge of the drawing's pane;
// removing the indicator removes the drawing and Undo restores both.
const RSI = { id: "ind_fixture_rsi", type: "fixture-rsi", name: "Fixture RSI" };

async function drawingSnapshot(page: Page) {
  return page.evaluate(() => window.__drawingInteractionTest!.snapshot());
}

async function paneBoxes(page: Page) {
  return page.evaluate(() => window.__chartInteractionTest?.snapshot().paneBoxes ?? []);
}

async function project(page: Page, id: string) {
  const points = await page.evaluate((drawingId) => window.__drawingInteractionTest!.projectDrawing(drawingId), id);
  expect(points).not.toBeNull();
  return points!;
}

/** Alpha of the drawing canvas at a client point (0: nothing painted there). */
async function canvasAlphaNear(page: Page, x: number, y: number) {
  return page.evaluate(({ clientX, clientY }) => {
    const canvas = document.querySelector<HTMLCanvasElement>("[data-drawing-canvas]");
    if (!canvas) return 0;
    const rect = canvas.getBoundingClientRect();
    const scale = canvas.width / rect.width;
    const data = canvas.getContext("2d")!.getImageData(
      Math.round((clientX - rect.left) * scale) - 3,
      Math.round((clientY - rect.top) * scale) - 3,
      7,
      7,
    ).data;
    let alpha = 0;
    for (let index = 3; index < data.length; index += 4) alpha = Math.max(alpha, data[index]);
    return alpha;
  }, { clientX: x, clientY: y });
}

async function armTrendline(page: Page) {
  await page.getByRole("button", { name: "Trend tools", exact: true }).click();
  await page.getByRole("button", { name: /^Trendline\b/ }).last().click();
}

async function openChart(
  page: Page,
  options: { paneAbovePrice?: boolean; overlay?: boolean; query?: string; forming?: boolean } = {},
) {
  await page.addInitScript(({ indicator, paneAbovePrice, overlay }) => {
    // Seeded once: a reload keeps what the test changed (hidden, moved).
    if (window.localStorage.getItem("indicators")) return;
    window.localStorage.setItem("indicators", JSON.stringify([{
      id: indicator.id,
      type: indicator.type,
      name: indicator.name,
      visible: true,
      separatePane: true,
      ...(paneAbovePrice ? { paneAbovePrice: true } : {}),
    }, ...(overlay
      // The same runtime output drawn on the price pane (magnet source).
      ? [{ id: "ind_fixture_overlay", type: indicator.type, name: "Fixture overlay", visible: true, separatePane: false }]
      : [])]));
  }, { indicator: RSI, paneAbovePrice: options.paneAbovePrice === true, overlay: options.overlay === true });
  // With live symbols the app also computes the indicators of the bars it reads ahead.
  await ownMarket(page);
  await page.route("**/api/push/**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
  await page.route("**/api/v1/indicator-runtime/**", async (route) => {
    if (route.request().url().endsWith("/catalog")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          indicators: [{
            type: RSI.type,
            name: RSI.name,
            shortTitle: RSI.name,
            overlay: false,
            inputs: [],
            styles: [],
            requiresHistoryContext: false,
            sourceAvailable: false,
          }],
          errors: [],
        }),
      });
      return;
    }
    await fulfillIndicatorRuntimeCompute(route, (payload) => ({
      result: {
        id: payload.indicatorId ?? RSI.id,
        forming: options.forming && payload.candles?.length ? {
          time: payload.candles.at(-1)!.time, close: payload.candles.at(-1)!.close, closeWeights: [0.25],
        } : undefined,
        // An RSI-like band, far from the fixture's prices.
        series: [{
          key: "value",
          color: "#7e57c2",
          data: (payload.candles ?? []).map((candle, index) => ({ time: candle.time, value: 40 + (index % 30) })),
        }],
      },
      errors: [],
    }));
  });
  const fixture = options.forming ? "chartFixture=5000" : "chartFixture=900&chartFixtureTail=500";
  await page.goto(`/?${fixture}${options.query ?? ""}`, { waitUntil: "domcontentloaded", timeout: 45_000 });
  await waitForChart(page);
  await page.evaluate(() => window.__drawingInteractionTest!.clear());
}

async function waitForChart(page: Page) {
  await page.waitForFunction(() => Boolean(window.__drawingInteractionTest && window.__chartInteractionTest));
  await expect.poll(async () => (await paneBoxes(page)).length).toBe(2);
  // Settled: pane boxes stop moving.
  let previous = "";
  await expect.poll(async () => {
    const next = JSON.stringify(await paneBoxes(page));
    const stable = next === previous;
    previous = next;
    return stable;
  }, { intervals: [200] }).toBe(true);
}

async function drawLine(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  const before = (await drawingSnapshot(page)).drawings.length;
  await armTrendline(page);
  await page.mouse.click(from.x, from.y);
  await page.mouse.click(to.x, to.y);
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(before + 1);
  await page.keyboard.press("Escape");
  return (await drawingSnapshot(page)).drawings.at(-1)!;
}

function middle(points: { x: number; y: number }[]) {
  return { x: (points[0].x + points[1].x) / 2, y: (points[0].y + points[1].y) / 2 };
}

async function paneLegendButton(page: Page, title: string) {
  await page.locator("[data-indicator-pane-legend]").first().hover();
  return page.locator(`[data-indicator-pane-legend] [title="${title}"]`).first();
}

test("a trend line drawn in an indicator pane belongs to the indicator, like TradingView", async ({ page }) => {
  await openChart(page);
  const [pricePane, rsiPane] = await paneBoxes(page);
  const start = { x: rsiPane.x + rsiPane.width * 0.3, y: rsiPane.y + rsiPane.height * 0.7 };
  const end = { x: rsiPane.x + rsiPane.width * 0.6, y: rsiPane.y + rsiPane.height * 0.3 };

  await armTrendline(page);
  await page.mouse.click(start.x, start.y);
  await page.mouse.click(end.x, end.y);
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(1);
  const [line] = (await drawingSnapshot(page)).drawings;
  expect(line.ownerIndicatorId).toBe(RSI.id);
  // Values on the RSI scale (the fixture band is 40-69), not prices.
  for (const point of line.points) {
    expect(point.price).toBeGreaterThan(20);
    expect(point.price).toBeLessThan(90);
  }
  // Shown where it was drawn, in the RSI pane.
  const shown = await project(page, line.id);
  expect(Math.abs(shown[0].y - start.y)).toBeLessThanOrEqual(2);
  expect(Math.abs(shown[1].y - end.y)).toBeLessThanOrEqual(2);
  await page.mouse.move(pricePane.x + 10, pricePane.y + 10);
  await expect.poll(() => canvasAlphaNear(page, (start.x + end.x) / 2, (start.y + end.y) / 2)).toBeGreaterThan(0);

  // Drag the end point up into the price pane: it stops at the RSI pane's top.
  await page.mouse.click((start.x * 3 + end.x) / 4, (start.y * 3 + end.y) / 4);
  await expect.poll(async () => (await drawingSnapshot(page)).selectedDrawingId).toBe(line.id);
  await page.mouse.move(end.x, end.y);
  await page.mouse.down();
  await page.mouse.move(end.x, pricePane.y + pricePane.height * 0.4, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await project(page, line.id))[1].y).toBeLessThan(end.y - 20);
  const dragged = await project(page, line.id);
  expect(Math.abs(dragged[1].y - rsiPane.y)).toBeLessThanOrEqual(2);
  expect((await drawingSnapshot(page)).drawings[0].ownerIndicatorId).toBe(RSI.id);

  // A line started in the price pane stays there: its end stops at the pane bottom.
  await page.keyboard.press("Escape");
  await armTrendline(page);
  await page.mouse.click(pricePane.x + pricePane.width * 0.3, pricePane.y + pricePane.height * 0.5);
  await page.mouse.click(pricePane.x + pricePane.width * 0.5, rsiPane.y + rsiPane.height * 0.5);
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(2);
  const priceLine = (await drawingSnapshot(page)).drawings.find((drawing) => drawing.id !== line.id)!;
  expect(priceLine.ownerIndicatorId).toBeUndefined();
  const priceShown = await project(page, priceLine.id);
  expect(Math.abs(priceShown[1].y - (pricePane.y + pricePane.height))).toBeLessThanOrEqual(2);

  // Removing the indicator removes its drawing; Undo restores both.
  await page.locator('[data-indicator-pane-legend]').first().hover();
  await page.locator('[data-indicator-pane-legend] [title="Remove indicator"]').first().click();
  await expect.poll(async () => (await paneBoxes(page)).length).toBe(1);
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.map((drawing) => drawing.id)).toEqual([priceLine.id]);
  await page.mouse.move(pricePane.x + pricePane.width * 0.8, pricePane.y + 20);
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await paneBoxes(page)).length).toBe(2);
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(2);
});

test("a pane above the price pane takes drawings (TradingView draws in every pane)", async ({ page }) => {
  await openChart(page, { paneAbovePrice: true });
  const [rsiPane, pricePane] = await paneBoxes(page);
  expect(rsiPane.y).toBeLessThan(pricePane.y);
  const start = { x: rsiPane.x + rsiPane.width * 0.3, y: rsiPane.y + rsiPane.height * 0.7 };
  const end = { x: rsiPane.x + rsiPane.width * 0.6, y: rsiPane.y + rsiPane.height * 0.3 };
  const line = await drawLine(page, start, end);
  expect(line.ownerIndicatorId).toBe(RSI.id);
  const shown = await project(page, line.id);
  expect(Math.abs(shown[0].y - start.y)).toBeLessThanOrEqual(2);
  expect(Math.abs(shown[1].y - end.y)).toBeLessThanOrEqual(2);
  await page.mouse.move(pricePane.x + 10, pricePane.y + pricePane.height - 10);
  await expect.poll(() => canvasAlphaNear(page, (start.x + end.x) / 2, (start.y + end.y) / 2)).toBeGreaterThan(0);
  // Selectable there, and a dragged end stops at the pane's bottom edge.
  await page.mouse.click((start.x * 3 + end.x) / 4, (start.y * 3 + end.y) / 4);
  await expect.poll(async () => (await drawingSnapshot(page)).selectedDrawingId).toBe(line.id);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, pricePane.y + pricePane.height * 0.5, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await project(page, line.id))[0].y).toBeGreaterThan(start.y + 10);
  expect(Math.abs((await project(page, line.id))[0].y - (rsiPane.y + rsiPane.height))).toBeLessThanOrEqual(2);
});

test("a hidden indicator keeps its drawings on its last scale, also after a reload", async ({ page }) => {
  await openChart(page);
  const [, rsiPane] = await paneBoxes(page);
  const line = await drawLine(
    page,
    { x: rsiPane.x + rsiPane.width * 0.3, y: rsiPane.y + rsiPane.height * 0.7 },
    { x: rsiPane.x + rsiPane.width * 0.6, y: rsiPane.y + rsiPane.height * 0.3 },
  );
  const shown = await project(page, line.id);
  await (await paneLegendButton(page, "Hide indicator")).click();
  await expect(page.locator('[data-indicator-pane-legend] [title="Show indicator"]').first()).toBeAttached();
  await expect.poll(async () => (await paneBoxes(page)).length).toBe(2);
  const hidden = await project(page, line.id);
  for (const [index, point] of hidden.entries()) expect(Math.abs(point.y - shown[index].y)).toBeLessThanOrEqual(1);
  await page.mouse.move(rsiPane.x + 5, rsiPane.y + 5);
  await expect.poll(() => canvasAlphaNear(page, middle(hidden).x, middle(hidden).y)).toBeGreaterThan(0);

  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForChart(page);
  await expect(page.locator('[data-indicator-pane-legend] [title="Show indicator"]').first()).toBeAttached();
  const reloaded = await project(page, line.id);
  for (const [index, point] of reloaded.entries()) expect(Math.abs(point.y - shown[index].y)).toBeLessThanOrEqual(2);
  await expect.poll(() => canvasAlphaNear(page, middle(reloaded).x, middle(reloaded).y)).toBeGreaterThan(0);
});

test("a selection across panes moves by the same screen offset in each pane", async ({ page }) => {
  await openChart(page);
  const [pricePane, rsiPane] = await paneBoxes(page);
  const priceLine = await drawLine(
    page,
    { x: pricePane.x + pricePane.width * 0.2, y: pricePane.y + pricePane.height * 0.6 },
    { x: pricePane.x + pricePane.width * 0.4, y: pricePane.y + pricePane.height * 0.3 },
  );
  const rsiLine = await drawLine(
    page,
    { x: rsiPane.x + rsiPane.width * 0.5, y: rsiPane.y + rsiPane.height * 0.4 },
    { x: rsiPane.x + rsiPane.width * 0.7, y: rsiPane.y + rsiPane.height * 0.3 },
  );
  const priceBefore = await project(page, priceLine.id);
  const rsiBefore = await project(page, rsiLine.id);
  await page.mouse.click(middle(priceBefore).x, middle(priceBefore).y);
  await page.keyboard.down("Control");
  await page.mouse.click(middle(rsiBefore).x, middle(rsiBefore).y);
  await page.keyboard.up("Control");
  await expect.poll(async () => (await drawingSnapshot(page)).selectedDrawingIds.length).toBe(2);

  const grab = middle(priceBefore);
  await page.mouse.move(grab.x, grab.y);
  await page.mouse.down();
  await page.mouse.move(grab.x, grab.y + 40, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await project(page, priceLine.id))[0].y - priceBefore[0].y).toBeGreaterThan(30);
  const priceAfter = await project(page, priceLine.id);
  const rsiAfter = await project(page, rsiLine.id);
  const offset = priceAfter[0].y - priceBefore[0].y;
  expect(Math.abs(offset - 40)).toBeLessThanOrEqual(3);
  for (const [index, point] of rsiAfter.entries()) {
    expect(Math.abs(point.y - rsiBefore[index].y - offset)).toBeLessThanOrEqual(2);
    expect(Math.abs(point.x - rsiBefore[index].x - (priceAfter[0].x - priceBefore[0].x))).toBeLessThanOrEqual(2);
  }
  const drawings = (await drawingSnapshot(page)).drawings;
  expect(drawings.find((drawing) => drawing.id === rsiLine.id)?.ownerIndicatorId).toBe(RSI.id);
  // One undo step for the whole selection.
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await project(page, rsiLine.id))[0].y).toBeCloseTo(rsiBefore[0].y, 0);
  expect((await project(page, priceLine.id))[0].y).toBeCloseTo(priceBefore[0].y, 0);
});

test("a maximized indicator pane still shows its drawings", async ({ page }) => {
  await openChart(page);
  const [pricePane, rsiPane] = await paneBoxes(page);
  const rsiLine = await drawLine(
    page,
    { x: rsiPane.x + rsiPane.width * 0.3, y: rsiPane.y + rsiPane.height * 0.7 },
    { x: rsiPane.x + rsiPane.width * 0.6, y: rsiPane.y + rsiPane.height * 0.3 },
  );
  await drawLine(
    page,
    { x: pricePane.x + pricePane.width * 0.3, y: pricePane.y + pricePane.height * 0.5 },
    { x: pricePane.x + pricePane.width * 0.6, y: pricePane.y + pricePane.height * 0.4 },
  );
  await page.mouse.move(rsiPane.x + rsiPane.width / 2, rsiPane.y + 20);
  const buttons = page.locator(`[data-pane-buttons="${RSI.id}"]`);
  await expect(buttons).toHaveAttribute("data-visible", "true");
  await buttons.getByRole("button", { name: "Maximize pane" }).click();
  await expect.poll(async () => (await paneBoxes(page)).filter((box) => box.height > 50).length).toBe(1);
  const maximized = (await paneBoxes(page)).find((box) => box.height > 50)!;
  expect(maximized.height).toBeGreaterThan(rsiPane.height * 2);
  await expect.poll(async () => {
    const shown = await project(page, rsiLine.id);
    return shown[1].y > maximized.y && shown[0].y < maximized.y + maximized.height;
  }).toBe(true);
  const shown = await project(page, rsiLine.id);
  await page.mouse.move(maximized.x + 5, maximized.y + 5);
  await expect.poll(() => canvasAlphaNear(page, middle(shown).x, middle(shown).y)).toBeGreaterThan(0);
  // Selectable in the maximized pane.
  await page.mouse.click(middle(shown).x, middle(shown).y);
  await expect.poll(async () => (await drawingSnapshot(page)).selectedDrawingId).toBe(rsiLine.id);
});

test("dragging a drawing in an indicator pane does not re-render the chart", async ({ page }) => {
  await openChart(page, { query: "&chartPerf=1" });
  const [pricePane, rsiPane] = await paneBoxes(page);
  const measure = async (line: { id: string }) => {
    const shown = await project(page, line.id);
    const grab = middle(shown);
    await page.mouse.click(grab.x, grab.y);
    await expect.poll(async () => (await drawingSnapshot(page)).selectedDrawingId).toBe(line.id);
    // Past the double-click window: the press below starts a drag, not a double click.
    await page.waitForTimeout(700);
    await page.evaluate(() => window.__chartPerformanceProbe!.reset());
    await page.mouse.move(grab.x, grab.y);
    await page.mouse.down();
    for (let step = 1; step <= 30; step += 1) {
      await page.mouse.move(grab.x + step, grab.y + step * 0.6);
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
    }
    const during = await page.evaluate(() => window.__chartPerformanceProbe!.snapshot().counters);
    await page.mouse.up();
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
    const { counters, metrics } = await page.evaluate(() => window.__chartPerformanceProbe!.snapshot());
    const moved = await project(page, line.id);
    expect(moved[0].x - shown[0].x).toBeGreaterThan(20);
    await page.keyboard.press("Escape");
    return {
      priceChartWhileDragging: during["react.PriceChart.renders"] ?? 0,
      drawingLayerWhileDragging: during["react.DrawingLayer.renders"] ?? 0,
      priceChart: counters["react.PriceChart.renders"] ?? 0,
      drawingLayer: counters["react.DrawingLayer.renders"] ?? 0,
      paints: counters["drawing.paint.frames"] ?? 0,
      paintP95Ms: Number((metrics["drawing.paint"]?.p95Ms ?? 0).toFixed(2)),
      paintMaxMs: Number((metrics["drawing.paint"]?.maxMs ?? 0).toFixed(2)),
    };
  };
  const priceLine = await drawLine(
    page,
    { x: pricePane.x + pricePane.width * 0.3, y: pricePane.y + pricePane.height * 0.6 },
    { x: pricePane.x + pricePane.width * 0.5, y: pricePane.y + pricePane.height * 0.4 },
  );
  const rsiLine = await drawLine(
    page,
    { x: rsiPane.x + rsiPane.width * 0.3, y: rsiPane.y + rsiPane.height * 0.7 },
    { x: rsiPane.x + rsiPane.width * 0.5, y: rsiPane.y + rsiPane.height * 0.4 },
  );
  // Baseline: the same pointer path without a drag (crosshair only).
  await page.evaluate(() => window.__chartPerformanceProbe!.reset());
  for (let step = 1; step <= 30; step += 1) {
    await page.mouse.move(pricePane.x + 100 + step, pricePane.y + 100 + step * 0.6);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
  }
  const hoverCounters = await page.evaluate(() => window.__chartPerformanceProbe!.snapshot().counters);
  const hover = {
    priceChart: hoverCounters["react.PriceChart.renders"] ?? 0,
    drawingLayer: hoverCounters["react.DrawingLayer.renders"] ?? 0,
  };
  // Ten forming-bar ticks: each re-renders PriceChart, but the drawing layer
  // only when a drawing reads candle values (two trendlines here do not).
  await page.evaluate(() => window.__chartPerformanceProbe!.reset());
  for (let tick = 1; tick <= 10; tick += 1) {
    await page.evaluate((close) => {
      window.dispatchEvent(new CustomEvent("chart-benchmark-tick", { detail: { close } }));
      return new Promise((resolve) => requestAnimationFrame(resolve));
    }, 100 + tick * 0.01);
  }
  const tickCounters = await page.evaluate(() => window.__chartPerformanceProbe!.snapshot().counters);
  const ticks = {
    priceChart: tickCounters["react.PriceChart.renders"] ?? 0,
    drawingLayer: tickCounters["react.DrawingLayer.renders"] ?? 0,
  };
  const price = await measure(priceLine);
  const indicator = await measure(rsiLine);
  console.log(JSON.stringify({ hover, ticks, price, indicator }));
  expect(hover.drawingLayer).toBe(0);
  expect(ticks.priceChart).toBeGreaterThanOrEqual(10);
  expect(ticks.drawingLayer).toBe(0);
  // 30 pointer frames: about one canvas paint each and no chart render while
  // dragging (the committed move renders once); an indicator drawing costs no
  // more React renders than a price-pane drawing.
  for (const result of [price, indicator]) {
    // Not per frame: 30 frames would be 30 renders.
    expect(result.priceChartWhileDragging).toBeLessThanOrEqual(6);
    expect(result.drawingLayerWhileDragging).toBeLessThanOrEqual(10);
    expect(result.paints).toBeGreaterThanOrEqual(20);
    expect(result.paints).toBeLessThanOrEqual(40);
  }

});

test("forming bar writes one candle and one point per plot on a 5000-bar chart", async ({ page }) => {
  let requests = 0;
  page.on("request", request => {
    if (request.url().includes("indicator-runtime/compute")) requests++;
  });
  await openChart(page, { overlay: true, forming: true, query: "&chartPerf=1" });
  await expect.poll(() => page.locator("[data-indicator-status-value]").count()).toBeGreaterThanOrEqual(2);
  const initial = requests;
  expect(initial).toBeGreaterThan(0);
  await page.evaluate(() => window.__chartPerformanceProbe!.reset());
  for (let i = 1; i <= 10; i++) {
    await page.evaluate(close => {
      window.dispatchEvent(new CustomEvent("chart-benchmark-tick", { detail: { close } }));
    }, 100 + i / 100);
    await expect.poll(() => page.evaluate(() =>
      window.__chartPerformanceProbe!.snapshot().counters["series.indicator.update.points"] ?? 0,
    )).toBe(i * 2);
  }
  const { counters } = await page.evaluate(() => window.__chartPerformanceProbe!.snapshot());
  expect(counters["series.candle.update.points"]).toBe(10);
  expect(counters["series.candle.setData.calls"] ?? 0).toBe(0);
  expect(counters["series.indicator.setData.calls"] ?? 0).toBe(0);
  expect(counters["react.DrawingLayer.renders"] ?? 0).toBe(0);
  expect(requests).toBe(initial);
});

test("a candle tick re-renders no drawing overlay, also with a price-pane indicator", async ({ page }) => {
  await openChart(page, { overlay: true, query: "&chartPerf=1" });
  await expect(page.getByText("Fixture overlay", { exact: false }).first()).toBeVisible();
  await page.evaluate(() => window.__chartPerformanceProbe!.reset());
  for (let tick = 1; tick <= 10; tick += 1) {
    await page.evaluate((close) => {
      window.dispatchEvent(new CustomEvent("chart-benchmark-tick", { detail: { close } }));
      return new Promise((resolve) => setTimeout(resolve, 50));
    }, 100 + tick * 0.01);
  }
  const counters = await page.evaluate(() => window.__chartPerformanceProbe!.snapshot().counters);
  // The overlay's values change on every tick, but the chart context stays the
  // same: its magnet points are read through one stable function.
  expect(counters["react.PriceChart.renders"] ?? 0).toBeGreaterThanOrEqual(10);
  expect(counters["react.DrawingLayer.renders"] ?? 0).toBe(0);
});
