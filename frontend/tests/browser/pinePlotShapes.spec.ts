import { expect, test, type Page } from "@playwright/test";
import { hideScript, openPineChart, pixelAreas, tickCounters, type PineBars, type PineOutput, type PixelColor } from "./pineFixture";

// plotshape(), plotchar(), plotarrow(), polyline.new() and fill(fillgaps = true) as the Go
// runtime sends them (pine_marks_test.go, pine_drawing_test.go and fill_band_test.go in
// backend/internal/pineruntime have the same shapes).
const OVERLAY = { type: "fixture-shapes", name: "Fixture Shapes", overlay: true };
const PANE = { type: "fixture-gaps", name: "Fixture Gaps", overlay: false };

const quiet = { lastValueVisible: false, statusLineVisible: false };
const BAR = 60;

function outputs(type: string | undefined, bars: PineBars): PineOutput {
  if (bars.length === 0) return { series: [] };
  const at = (back: number) => bars[Math.max(0, bars.length - 1 - back)];
  if (type === PANE.type) {
    // Two edges with bars of their own: 80 on even bars, 20 on every fourth one.
    const recent = bars.slice(-41);
    const gaps = recent.flatMap(({ time }, index) => (index % 2 ? [] : [{ time, value: 80, ...(index % 4 ? {} : { base: 20 }) }]));
    return {
      series: [
        { key: "gaps", type: "baselineFill", band: true, color: "#ff00ff", paneVisible: false, autoscale: false, ...quiet, data: gaps },
        { key: "edge", color: "#808080", data: bars.map(({ time }, index) => ({ time, value: index % 2 ? 100 : 0 })) },
        // location.top does not stretch the scale of its pane.
        { key: "top", type: "marks", color: "#ff0000", autoscale: false, ...quiet, mark: { kind: "shape", shape: "square", location: "top", size: "small" },
          data: [{ time: at(20).time, value: 5000 }] },
      ],
    } as unknown as PineOutput;
  }
  // Nothing here depends on the forming bar: its ticks change no output.
  const last = { time: at(0).time, close: at(1).close };
  return {
    series: [
      { key: "up", type: "marks", color: "#00ff00", ...quiet, mark: { kind: "shape", shape: "triangleup", location: "belowbar", size: "large" },
        data: [{ time: at(30).time, value: at(30).low }] },
      { key: "char", type: "marks", color: "#ffff00", ...quiet, mark: { kind: "char", char: "█", location: "abovebar", size: "normal" },
        data: [{ time: at(20).time, value: at(20).high }] },
      { key: "arrows", type: "marks", color: "#00ffff", ...quiet, mark: { kind: "arrow", minHeight: 5, maxHeight: 60 },
        data: [{ time: at(12).time, value: at(12).low, base: 1 }, { time: at(8).time, value: at(8).low, base: 4 }] },
      { key: "ahead", type: "marks", color: "#ff00ff", ...quiet,
        mark: { kind: "shape", shape: "circle", location: "absolute", size: "small", ahead: [{ time: last.time + 5 * BAR, value: last.close }] }, data: [] },
      { key: "poly", type: "line", drawing: "polyline", color: "#ffffff", lineWidth: 2, lineStyle: 0, ...quiet,
        path: { bars: [-20, -10, 0], prices: [last.close, last.close * 1.1, last.close], curved: true, closed: true, fill: "#0000ff" },
        data: [{ time: at(40).time, value: last.close }] },
    ],
    // What a backend from before 2026-12-23 answers for plotchar().
    labels: [{ key: "old", mark: true, time: at(70).time, price: at(70).high, text: "■", color: "#ff8000", size: "huge", yloc: "abovebar" }],
  } as unknown as PineOutput;
}

const COLORS = {
  up: [0, 255, 0], char: [255, 255, 0], arrows: [0, 255, 255], ahead: [255, 0, 255], fill: [0, 0, 255], line: [255, 255, 255], old: [255, 128, 0],
} satisfies Record<string, PixelColor>;

async function openChart(page: Page) {
  const pageErrors = await openPineChart(page, [OVERLAY, PANE], outputs);
  await expect.poll(async () => (await pixelAreas(page, 0, COLORS)).up.count).toBeGreaterThan(300);
  await expect.poll(async () => (await pixelAreas(page, 1, { gaps: [255, 0, 255] })).gaps.count).toBeGreaterThan(300);
  return pageErrors;
}

const plotSize = (page: Page) => page.evaluate(() => {
  const { y } = window.__chartInteractionTest!.snapshot().paneBoxes[0];
  const canvas = Array.from(document.querySelectorAll<HTMLCanvasElement>(".tv-lightweight-charts canvas"))
    .find((item) => Math.abs(item.getBoundingClientRect().y - y) < 2 && item.getBoundingClientRect().width > 200)!;
  const { width, height } = canvas.getBoundingClientRect();
  return { width, height, spacing: window.__chartInteractionTest!.snapshot().barSpacing };
});

test("marks, polylines and fills over gaps are drawn like TradingView's", async ({ page }) => {
  const pageErrors = await openChart(page);
  const { width, height, spacing } = await plotSize(page);
  const found = await pixelAreas(page, 0, COLORS);
  const box = ({ left, right, top, bottom }: (typeof found)["up"]) => [(right - left) * width, (bottom - top) * height];
  const between = (value: number, low: number, high: number) => {
    expect(value).toBeGreaterThanOrEqual(low);
    expect(value).toBeLessThanOrEqual(high);
  };

  // size.large is 37.5 px of a shape, size.normal 50 px of a character.
  const [upWidth, upHeight] = box(found.up);
  between(upWidth, 33, 39);
  between(upHeight, 28, 39);
  expect(box(found.char)[1]).toBeGreaterThan(25);
  expect(found.char.bottom, "over the bar").toBeLessThan(found.up.top);
  // The largest arrow is as long as maxheight, four bars after the other.
  between(box(found.arrows)[1], 56, 64);
  between(box(found.arrows)[0], 4 * spacing, 5.5 * spacing);
  // A mark of a bar to come adds no bar to the chart.
  between(box(found.ahead)[0], 12, 16);
  expect(found.ahead.left).toBeGreaterThan(found.arrows.right);
  expect(await page.evaluate(() => window.__chartInteractionTest!.snapshot().paneSeriesPointCounts[0][0])).toBe(500);
  // The closed curve goes round below its lowest points, which are at the price of the mark ahead.
  between(box(found.fill)[0], 19 * spacing, 24 * spacing);
  expect(found.fill.bottom).toBeGreaterThan(found.ahead.bottom + 0.05);
  expect(found.fill.count).toBeGreaterThan(10_000);
  expect(found.line.count).toBeGreaterThan(300);
  expect(found.old.count, "the marks of an older backend").toBeGreaterThan(60);

  // The fill goes on over the bars that one plot or both have no value on.
  const own = await pixelAreas(page, 1, { gaps: [255, 0, 255], top: [255, 0, 0] });
  const area = (own.gaps.right - own.gaps.left) * (own.gaps.bottom - own.gaps.top);
  between((own.gaps.right - own.gaps.left) * width, 39 * spacing, 41 * spacing);
  expect(own.gaps.bottom - own.gaps.top, "the scale still ends at 100").toBeGreaterThan(0.3);
  expect(area).toBeGreaterThan(0);
  between((own.top.right - own.top.left) * width, 13, 16);
  expect(own.top.bottom).toBeLessThan(0.5);

  await hideScript(page, OVERLAY.name);
  await expect.poll(async () => Object.values(await pixelAreas(page, 0, {
    up: COLORS.up, arrows: COLORS.arrows, ahead: COLORS.ahead, fill: COLORS.fill, old: COLORS.old,
  })).map(({ count }) => count)).toEqual([0, 0, 0, 0, 0]);
  expect(pageErrors).toEqual([]);
});

test("a tick writes no mark, polyline or fill again, paints once and renders nothing more", async ({ page }) => {
  // Every paint of a pane begins by clearing it.
  await page.addInitScript(() => {
    const paints = new Map<HTMLCanvasElement, number>();
    Object.assign(window, { __panePaints: paints });
    const { clearRect } = CanvasRenderingContext2D.prototype;
    CanvasRenderingContext2D.prototype.clearRect = function (this: CanvasRenderingContext2D, ...rect) {
      paints.set(this.canvas, (paints.get(this.canvas) ?? 0) + 1);
      clearRect.apply(this, rect);
    };
  });
  const pageErrors = await openChart(page);
  const ticks = 8;
  const measure = async () => {
    await page.waitForTimeout(500);
    await page.evaluate(() => (window as unknown as { __panePaints: Map<unknown, number> }).__panePaints.clear());
    const counters = await tickCounters(page, ticks);
    const paints = await page.evaluate(() =>
      Math.max(...(window as unknown as { __panePaints: Map<unknown, number> }).__panePaints.values()));
    return { counters, paints };
  };
  const shown = await measure();
  expect(shown.counters["series.indicator.setData.calls"] ?? 0).toBe(0);
  expect(shown.counters["series.indicator.update.calls"] ?? 0).toBe(0);
  expect(shown.counters["series.indicator.applyOptions.calls"] ?? 0).toBe(0);
  expect(shown.paints, "a second paint for the scripts would make it twice the ticks").toBeLessThanOrEqual(ticks + 3);
  await hideScript(page, OVERLAY.name);
  const hidden = await measure();
  // A slow computer joins a render or two; one more per tick for the scripts would be `ticks` more.
  expect(shown.counters["react.PriceChart.renders"] - hidden.counters["react.PriceChart.renders"]).toBeLessThan(ticks / 2);
  expect(pageErrors).toEqual([]);
});
