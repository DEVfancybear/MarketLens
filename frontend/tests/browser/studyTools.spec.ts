import { expect, test, type Page } from "@playwright/test";
import type { DrawingInteractionTestHarness } from "../../src/components/chart/drawing/testing/testHarnessTypes";
import { ownMarket } from "./ownMarket";

declare global {
  interface Window {
    __drawingInteractionTest?: DrawingInteractionTestHarness;
  }
}

/**
 * The tools computed from the bars under them, as TradingView handles them (2026-12-22).
 * No indicators: the rows of a profile stand at the prices of its bars, and the places below are for the full height.
 */
const FIXTURE_URL = "/?chartFixture=900&chartFixtureTail=500";

const drawing = (page: Page) =>
  page.evaluate(() => window.__drawingInteractionTest!.snapshot().drawings[0]);
const chart = (page: Page) => page.evaluate(() => window.__chartInteractionTest!.snapshot());
const pointer = (page: Page) => page.evaluate(() =>
  [...document.querySelectorAll("canvas")].map((canvas) => getComputedStyle(canvas).cursor));

async function draw(page: Page, group: string, tool: string, points: readonly (readonly [number, number])[]) {
  const pane = (await chart(page)).paneBoxes[0];
  const at = ([x, y]: readonly [number, number]) => ({ x: pane.x + x, y: pane.y + y });
  await page.locator("[data-drawing-toolbar]").getByRole("button", { name: group, exact: true }).click();
  await page.locator(`[data-drawing-tool-id="${tool}"]`).click();
  for (const point of points) await page.mouse.click(at(point).x, at(point).y);
  await expect.poll(() => page.evaluate(() => window.__drawingInteractionTest!.snapshot().drawings.length)).toBe(1);
  return at;
}

async function drag(page: Page, from: { x: number; y: number }, dx: number, dy: number) {
  // Two presses close together would be a double click.
  await page.waitForTimeout(450);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 6 });
  await page.mouse.up();
}

test.beforeEach(async ({ page }) => {
  await ownMarket(page);
  await page.route("**/api/push/**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
  await page.goto(FIXTURE_URL, { waitUntil: "domcontentloaded", timeout: 45_000 });
  await page.waitForFunction(() => Boolean(window.__drawingInteractionTest && window.__chartInteractionTest));
  await page.evaluate(() => window.__drawingInteractionTest?.clear());
});

test("a Fixed range profile slides along the chart and reads the bars it lands on", async ({ page }) => {
  const at = await draw(page, "Forecasting and measurement tools", "fixedVolumeProfile", [[400, 200], [700, 380]]);
  const placed = await drawing(page);
  const step = placed.points[1].time - placed.points[0].time;
  // The rows stand at the left edge of the box.
  const row = at([412, 300]);
  await page.mouse.move(row.x, row.y);
  await expect.poll(() => pointer(page)).toContain("ew-resize");
  await drag(page, row, 60, -120);
  const moved = await drawing(page);
  expect(moved.points[0].time).toBeGreaterThan(placed.points[0].time);
  expect(moved.points[1].time - moved.points[0].time).toBe(step);
  expect(moved.dataSnapshot?.samples[0].time).toBe(moved.points[0].time);
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await drawing(page)).points.map(({ time }) => time)).toEqual(placed.points.map(({ time }) => time));
  expect((await drawing(page)).dataSnapshot?.samples[0].time).toBe(placed.points[0].time);
});

test("profile inputs are stored only when changed, and Cancel drops them", async ({ page }) => {
  await draw(page, "Forecasting and measurement tools", "anchoredVolumeProfile", [[600, 300]]);
  expect((await drawing(page)).study).toBeUndefined();
  const open = async () => {
    await page.getByRole("button", { name: "Settings", exact: true }).last().click();
    return page.getByRole("dialog");
  };
  let dialog = await open();
  const rows = dialog.locator("[data-study-row=rowSize] input");
  await rows.fill("40");
  await rows.press("Tab");
  await expect.poll(async () => (await drawing(page)).study).toEqual({ rowSize: 40 });
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect.poll(async () => (await drawing(page)).study).toBeUndefined();

  dialog = await open();
  await dialog.getByRole("tab", { name: "Style" }).click();
  await dialog.getByRole("checkbox", { name: "VAH" }).click();
  await dialog.getByRole("button", { name: "Ok" }).click();
  expect((await drawing(page)).study).toEqual({ valueAreaHigh: { visible: true, color: "theme", width: 2, style: "solid" } });
});

test("dragging a VWAP line scrolls the chart, dragging its anchor moves it", async ({ page }) => {
  await draw(page, "Forecasting and measurement tools", "anchoredVWAP", [[500, 300]]);
  const placed = await drawing(page);
  const handle = () => page.evaluate((id) => window.__drawingInteractionTest!.projectDrawing(id)![0], placed.id);
  const pane = (await chart(page)).paneBoxes[0];
  /** Where a line of the VWAP crosses this column. */
  const find = async (x: number) => {
    for (let y = pane.y + 40; y < pane.y + pane.height - 40; y += 3) {
      await page.mouse.move(x, y);
      if ((await pointer(page)).includes("pointer")) return y + 4;
    }
    throw new Error("nothing to click");
  };
  const lineX = (await handle()).x + 210;
  const before = (await chart(page)).visibleTimeRange;
  await drag(page, { x: lineX, y: await find(lineX) }, 90, 0);
  await expect.poll(async () => (await chart(page)).visibleTimeRange).not.toEqual(before);
  expect((await drawing(page)).points).toEqual(placed.points);

  // The chart may still be gliding.
  let at = await handle();
  await expect.poll(async () => {
    const before = at;
    at = await handle();
    return at.x - before.x;
  }, { intervals: [200] }).toBe(0);
  await drag(page, at, 60, 0);
  const moved = await drawing(page);
  expect(moved.points[0].time).toBeGreaterThan(placed.points[0].time);
  expect(moved.dataSnapshot?.samples[0].time).toBe(moved.points[0].time);
});

test("a Regression trend is calculated again where it is dropped", async ({ page }) => {
  await draw(page, "Trend tools", "regressionTrend", [[400, 200], [700, 380]]);
  const placed = await drawing(page);
  const [first, second] = await page.evaluate((id) => window.__drawingInteractionTest!.projectDrawing(id)!, placed.id);
  // Grab the base line half way between its handles.
  await drag(page, { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 }, 60, 0);
  const moved = await drawing(page);
  expect(moved.points[0].time).toBeGreaterThan(placed.points[0].time);
  expect(moved.dataSnapshot?.samples[0].time).toBe(moved.points[0].time);
  expect(moved.dataSnapshot?.samples.at(-1)?.time).toBe(moved.points[1].time);
});
