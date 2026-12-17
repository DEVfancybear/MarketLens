import { expect, test, type Page } from "@playwright/test";
import { fulfillIndicatorRuntimeCompute } from "./indicatorRuntimeRoute";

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

test.beforeEach(async ({ page }) => {
  await page.addInitScript((indicator) => {
    window.localStorage.setItem("indicators", JSON.stringify([{
      id: indicator.id,
      type: indicator.type,
      name: indicator.name,
      visible: true,
      separatePane: true,
    }]));
  }, RSI);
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
  await page.goto("/?chartFixture=900&chartFixtureTail=500", { waitUntil: "domcontentloaded", timeout: 45_000 });
  await page.waitForFunction(() => Boolean(window.__drawingInteractionTest && window.__chartInteractionTest));
  await page.evaluate(() => window.__drawingInteractionTest!.clear());
  await expect.poll(async () => (await paneBoxes(page)).length).toBe(2);
});

test("a trend line drawn in an indicator pane belongs to the indicator, like TradingView", async ({ page }) => {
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
