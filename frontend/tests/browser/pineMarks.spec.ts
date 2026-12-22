import { expect, test, type Page } from "@playwright/test";
import type {} from "../../src/services/chartPerformanceProbe";
import type { IndicatorSeries } from "../../src/types/indicators";
import { fulfillIndicatorRuntimeCompute, type IndicatorRuntimeComputePayload } from "./indicatorRuntimeRoute";

// bgcolor(), barcolor(), plotcandle() and plotbar() as the Go runtime sends them
// (backend/internal/pineruntime/pine_marks_test.go has the same shapes).
const OVERLAY = { type: "fixture-marks", name: "Fixture Marks", overlay: true };
const PANE = { type: "fixture-candles", name: "Fixture Candles", overlay: false };

type Bars = NonNullable<IndicatorRuntimeComputePayload["candles"]>;

const colorBars = (type: "background" | "barcolor", bars: Bars, color: string): IndicatorSeries => ({
  key: type, type, color, autoscale: false, lastValueVisible: false, statusLineVisible: false,
  data: bars.map(({ time }) => ({ time, value: 0 })),
});

const plottedBars = (type: "candles" | "bars", bars: Bars, body: string, wick = body, border = body): IndicatorSeries[] =>
  ([["open", border], ["high", wick], ["low", body], ["close", body]] as const).map(([part, color]) => ({
    key: `${type}:${part}`, type, part, color,
    data: bars.map((bar) => ({ time: bar.time, value: bar[part] })),
  }));

/** `half` leaves the older half of the bars, and the newest one, as the chart draws them. */
function outputs(type: string | undefined, bars: Bars): IndicatorSeries[] {
  if (type === PANE.type) {
    const middle = bars.length - 60;
    return [
      ...plottedBars("candles", bars.slice(0, middle), "#00ffff", "#ffff00", "#ff8000"),
      ...plottedBars("bars", bars.slice(middle), "#00ff00"),
    ];
  }
  return [
    colorBars("background", bars.slice(-40, -20), "rgba(0, 0, 255, 0.5)"),
    colorBars("barcolor", bars.slice(-60, -1), "#ff00ff"),
  ];
}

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
  await page.route("**/api/push/**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
  await page.route("**/api/v1/indicator-runtime/**", async (route) => {
    if (!route.request().url().endsWith("/catalog")) {
      await fulfillIndicatorRuntimeCompute(route, ({ indicatorId, indicatorType, candles = [] }) => ({
        result: { id: indicatorId, series: outputs(indicatorType, candles) }, errors: [],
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
    window.__chartInteractionTest!.snapshot().paneSeriesPointCounts)).toEqual([[500, 20], [440, 60]]);
  return pageErrors;
}

/** How many pixels of a pane have each colour (the chart's canvases only, no overlays). */
async function pixels(page: Page, paneIndex: number, colors: Record<string, [number, number, number]>) {
  return page.evaluate(({ paneIndex, colors }) => {
    const pane = window.__chartInteractionTest!.snapshot().paneBoxes[paneIndex];
    const counts = Object.fromEntries(Object.keys(colors).map((name) => [name, 0]));
    for (const canvas of document.querySelectorAll<HTMLCanvasElement>(".tv-lightweight-charts canvas")) {
      const rect = canvas.getBoundingClientRect();
      if (Math.abs(rect.y - pane.y) > 2 || Math.abs(rect.height - pane.height) > 2 || rect.width < 200) continue;
      const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
      for (let index = 0; index < data.length; index += 4) {
        for (const [name, [red, green, blue]] of Object.entries(colors)) {
          if (data[index + 3] > 200 && Math.abs(data[index] - red) < 3 && Math.abs(data[index + 1] - green) < 3 &&
              Math.abs(data[index + 2] - blue) < 3) counts[name] += 1;
        }
      }
    }
    return counts;
  }, { paneIndex, colors });
}

const PRICE_COLORS = { background: [0, 0, 128], barcolor: [255, 0, 255] } satisfies Record<string, [number, number, number]>;

test("scripts paint backgrounds, the chart's bars, candles and bars", async ({ page }) => {
  const pageErrors = await openChart(page);
  await expect.poll(async () => (await pixels(page, 0, PRICE_COLORS)).barcolor).toBeGreaterThan(500);
  const pane = await page.evaluate(() => window.__chartInteractionTest!.snapshot().paneBoxes[0]);
  const spacing = await page.evaluate(() => window.__chartInteractionTest!.snapshot().barSpacing);
  // Twenty bars over the whole height; the rest of the pane has no background.
  const { background } = await pixels(page, 0, PRICE_COLORS);
  expect(background / (20 * spacing * pane.height)).toBeGreaterThan(0.6);
  expect(background / (20 * spacing * pane.height)).toBeLessThanOrEqual(1.02);

  const plotted = await pixels(page, 1, {
    body: [0, 255, 255], wick: [255, 255, 0], border: [255, 128, 0], bars: [0, 255, 0], barcolor: [255, 0, 255],
  });
  expect(plotted.body).toBeGreaterThan(200);
  expect(plotted.wick).toBeGreaterThan(200);
  expect(plotted.border).toBeGreaterThan(200);
  expect(plotted.bars).toBeGreaterThan(200);
  expect(plotted.barcolor, "barcolor() is for the chart's own bars").toBe(0);

  // Hiding the script gives the bars their own colours back.
  const legend = page.locator(".chart-popup-draggable", { hasText: OVERLAY.name });
  await legend.hover();
  await legend.getByRole("button", { name: /^Hide/ }).first().click();
  await expect.poll(async () => pixels(page, 0, PRICE_COLORS)).toEqual({ background: 0, barcolor: 0 });
  expect(pageErrors).toEqual([]);
});

test("a tick writes the forming bar only", async ({ page }) => {
  const pageErrors = await openChart(page);
  await expect.poll(async () => (await pixels(page, 0, PRICE_COLORS)).barcolor).toBeGreaterThan(500);
  await page.waitForTimeout(500);
  await page.evaluate(() => window.__chartPerformanceProbe!.reset());
  const ticks = 8;
  for (let index = 0; index < ticks; index += 1) {
    await page.evaluate((close) =>
      window.dispatchEvent(new CustomEvent("chart-benchmark-tick", { detail: { close } })), 110 + index / 10);
    await page.waitForTimeout(150);
  }
  const { counters } = await page.evaluate(() => window.__chartPerformanceProbe!.snapshot());
  // The colours did not change: no candle is written for them, nothing is replaced or restyled.
  expect(counters["series.candle.update.calls"]).toBe(ticks);
  expect(counters["series.candle.setData.calls"] ?? 0).toBe(0);
  expect(counters["series.indicator.setData.calls"] ?? 0).toBe(0);
  expect(counters["series.indicator.applyOptions.calls"] ?? 0).toBe(0);
  expect(counters["series.indicator.update.points"]).toBeLessThanOrEqual(ticks);
  expect((await pixels(page, 0, PRICE_COLORS)).barcolor).toBeGreaterThan(500);

  // Older bars before them: the candles are written once, in their colours.
  await page.evaluate(() => window.__chartPerformanceProbe!.reset());
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("chart-benchmark-prepend", { detail: { count: 100 } })));
  await expect.poll(async () => page.evaluate(() =>
    window.__chartInteractionTest!.snapshot().paneSeriesPointCounts)).toEqual([[600, 20], [540, 60]]);
  await page.waitForTimeout(300);
  const prepended = await page.evaluate(() => window.__chartPerformanceProbe!.snapshot());
  expect(prepended.counters["series.candle.setData.calls"]).toBe(1);
  expect((await pixels(page, 0, PRICE_COLORS)).barcolor).toBeGreaterThan(500);
  expect(pageErrors).toEqual([]);
});
