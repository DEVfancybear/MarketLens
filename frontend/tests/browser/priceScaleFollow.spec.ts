import { expect, test, type Page } from "@playwright/test";
import type {} from "../../src/services/chartPerformanceProbe";
import { fulfillIndicatorRuntimeCompute } from "./indicatorRuntimeRoute";
import { ownMarket } from "./ownMarket";

// A price scale also moves without any input: an overlay is hidden, a tick makes a new high.
// Drawings and the current price label belong to their prices and have to move with it.
const OVERLAY = { type: "fixture-low", name: "Fixture Low", overlay: true };
const PANE = { type: "fixture-pane", name: "Fixture Pane", overlay: false };
const LINE_X = 600;

async function openChart(page: Page) {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(String(error)));
  await page.addInitScript((definitions) => {
    window.localStorage.setItem("ui", JSON.stringify({ theme: "dark" }));
    window.localStorage.setItem("chartPerf", "1");
    if (window.localStorage.getItem("indicators")) return;
    window.localStorage.setItem("indicators", JSON.stringify(definitions.map(({ type, name, overlay }) => ({
      id: `ind_${type}`, type, name, visible: true, separatePane: !overlay,
    }))));
  }, [OVERLAY, PANE]);
  // A live quote would hold the price label at the edge of the fixture's scale.
  await ownMarket(page);
  await page.route("**/api/push/**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
  await page.route("**/api/v1/indicator-runtime/**", async (route) => {
    if (!route.request().url().endsWith("/catalog")) {
      await fulfillIndicatorRuntimeCompute(route, ({ indicatorId, indicatorType, candles = [] }) => ({
        result: {
          id: indicatorId,
          series: [{
            key: "line", type: "line", color: "#ffff00",
            data: candles.map(({ time, low, high }) => ({ time, value: indicatorType === PANE.type ? high * 2 : low - 6 })),
          }],
        },
        errors: [],
      }));
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        indicators: [OVERLAY, PANE].map((definition) => ({
          ...definition, shortTitle: definition.name, inputs: [], styles: [], requiresHistoryContext: false, sourceAvailable: false,
        })),
        errors: [],
      }),
    });
  });
  await page.goto("/?chartFixture=900&chartFixtureTail=500", { waitUntil: "domcontentloaded", timeout: 45_000 });
  await page.waitForFunction(() => Boolean(window.__chartInteractionTest));
  await expect.poll(async () => page.evaluate(() =>
    window.__chartInteractionTest!.snapshot().paneSeriesPointCounts.map((counts) => counts.length))).toEqual([2, 1]);
  await settled(page);
  return pageErrors;
}

/** Rows of the blue lines at `LINE_X` on the drawing canvas, and the top of the current price label. */
const places = (page: Page) => page.evaluate((x) => {
  const canvas = document.querySelector<HTMLCanvasElement>("canvas[data-drawing-canvas]")!;
  const box = canvas.getBoundingClientRect();
  const ratio = canvas.width / box.width;
  const { data } = canvas.getContext("2d")!.getImageData(Math.round((x - box.left) * ratio), 0, 1, canvas.height);
  const lines: number[] = [];
  for (let row = 0; row < canvas.height; row += 1) {
    const painted = data[row * 4 + 3] > 200 && data[row * 4 + 2] > 200 && data[row * 4] < 80;
    if (painted && !(data[(row - 1) * 4 + 3] > 200)) lines.push(Math.round(box.top + row / ratio));
  }
  return { lines, label: Math.round(document.querySelector("[data-testid=current-price-marker]")!.getBoundingClientRect().top) };
}, LINE_X);

const scales = (page: Page) => page.evaluate(() => window.__chartInteractionTest!.snapshot().priceScaleRanges);

async function settled(page: Page) {
  let previous = "";
  await expect.poll(async () => {
    const now = JSON.stringify([await scales(page), await places(page)]);
    const same = now === previous;
    previous = now;
    return same;
  }, { intervals: [150] }).toBe(true);
}

/** What a pan would show: every overlay projects again, the chart itself does not move. */
async function projectAgain(page: Page) {
  await page.evaluate(() => {
    document.querySelector(".tv-lightweight-charts")!.dispatchEvent(new Event("touchcancel"));
  });
  await page.waitForTimeout(600);
  return places(page);
}

async function drawLine(page: Page, y: number) {
  await page.getByRole("button", { name: "Trend tools", exact: true }).click();
  await page.getByRole("button", { name: /^Trendline\b/ }).last().click();
  await page.mouse.click(LINE_X - 200, y);
  await page.mouse.move(LINE_X + 100, y, { steps: 4 });
  await page.mouse.click(LINE_X + 100, y);
  await page.mouse.click(LINE_X - 300, y + 60);
}

/** Runs `change`, waits for the scales it moves, and returns the places before and after. */
async function rescale(page: Page, change: () => Promise<unknown>, pane: number) {
  // Drawings follow the scale for 450 ms after any input: without this wait they would be right by luck.
  await page.waitForTimeout(700);
  const before = await places(page);
  const scale = (await scales(page))[pane];
  await page.mouse.move(700, 895);
  await change();
  await expect.poll(async () => (await scales(page))[pane]).not.toEqual(scale);
  await settled(page);
  return { before, after: await places(page) };
}

test("drawings and the price label follow an overlay that is hidden or shown", async ({ page }) => {
  const pageErrors = await openChart(page);
  await drawLine(page, 260);
  await settled(page);
  const legend = page.locator(".chart-popup-draggable", { hasText: OVERLAY.name });
  const toggle = (name: RegExp) => async () => {
    await legend.hover();
    await legend.getByRole("button", { name }).first().click();
  };

  const hidden = await rescale(page, toggle(/^Hide/), 0);
  expect(hidden.before.lines).toHaveLength(1);
  expect(hidden.after.lines[0]).not.toBe(hidden.before.lines[0]);
  expect(hidden.after.label).not.toBe(hidden.before.label);
  expect(hidden.after).toEqual(await projectAgain(page));

  const shown = await rescale(page, toggle(/^Show/), 0);
  expect(shown.after).toEqual(hidden.before);
  expect(shown.after).toEqual(await projectAgain(page));
  expect(pageErrors).toEqual([]);
});

test("drawings of every pane follow a tick that makes a new high", async ({ page }) => {
  const pageErrors = await openChart(page);
  await drawLine(page, 260);
  const pane = await page.evaluate(() => window.__chartInteractionTest!.snapshot().paneBoxes[1]);
  await drawLine(page, Math.round(pane.y + pane.height / 2));
  await settled(page);
  const tick = (close: number) => () => page.evaluate((price) => {
    window.dispatchEvent(new CustomEvent("chart-benchmark-tick", { detail: { close: price } }));
  }, close);

  const { before, after } = await rescale(page, tick(118), 1);
  expect(before.lines).toHaveLength(2);
  expect(after.lines).toHaveLength(2);
  expect(after.lines[0]).not.toBe(before.lines[0]);
  expect(after.lines[1]).not.toBe(before.lines[1]);
  expect(after).toEqual(await projectAgain(page));
  expect(pageErrors).toEqual([]);
});
