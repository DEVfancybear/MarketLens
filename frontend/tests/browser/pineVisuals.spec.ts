import { expect, test, type Page } from "@playwright/test";
import type {} from "../../src/services/chartPerformanceProbe";
import type { IndicatorResult } from "../../src/types/indicators";
import { fulfillIndicatorRuntimeCompute, type IndicatorRuntimeComputePayload } from "./indicatorRuntimeRoute";

// Tables, labels, gradient fills and force_overlay as the Go runtime sends them
// (backend/internal/pineruntime/pine_tables_test.go has the same shapes).
const OVERLAY = { type: "fixture-texts", name: "Fixture Texts", overlay: true };
const PANE = { type: "fixture-gradient", name: "Fixture Gradient", overlay: false };

type Bars = NonNullable<IndicatorRuntimeComputePayload["candles"]>;
type Output = Omit<IndicatorResult, "id">;

const line = (bars: Bars, value: (bar: Bars[number]) => number) => bars.map((bar) => ({ time: bar.time, value: value(bar) }));

function outputs(type: string | undefined, bars: Bars): Output {
  if (bars.length === 0) return { series: [] };
  const at = (back: number) => bars[Math.max(0, bars.length - 1 - back)];
  if (type === PANE.type) {
    const recent = bars.slice(-30);
    const hidden = { paneVisible: false, autoscale: false, lastValueVisible: false, statusLineVisible: false };
    return {
      series: [
        // fill(plot, plot, 90, 10, red, blue) between the plots at 90 and 10.
        {
          key: "fill", type: "baselineFill", band: true, color: "#ff0000", ...hidden,
          data: recent.map(({ time }) => ({ time, value: 90, base: 10, color: "#ff0000" })),
        },
        {
          key: "fill:gradient", type: "gradient", color: "#0000ff", ...hidden,
          data: recent.map(({ time }) => ({ time, value: 90, base: 10, color: "#0000ff" })),
        },
        { key: "edge", color: "#808080", data: bars.map(({ time }, index) => ({ time, value: index % 2 ? 100 : 0 })) },
        { key: "on price", color: "#00ffff", linewidth: 4, forceOverlay: true, data: line(bars, (bar) => bar.close) },
      ],
      // The first one is out of view to the left: the others must not go with it.
      labels: [
        { key: "old", time: at(400).time, price: 50, text: "old", color: "#ffffff", backgroundColor: "#008000" },
        { key: "own", time: at(60).time, price: 50, text: "own", color: "#ffffff", backgroundColor: "#008000" },
      ],
      tables: [{
        key: "forced", position: "bottom_left", columns: 1, rows: 1, forceOverlay: true, backgroundColor: "#ffff00",
        cells: [{ column: 0, row: 0, width: 10, height: 10 }],
      }],
    } as unknown as Output;
  }
  return {
    series: [{ key: "value", color: "#7e57c2", data: line(bars, (bar) => bar.close) }],
    labels: [
      { key: "small", time: at(20).time, price: at(20).high, text: "S", size: "small", style: "label_down", backgroundColor: "#ff00ff", color: "#ffffff" },
      {
        key: "huge", time: at(10).time, price: at(10).low, text: "Huge\nlabel", size: "huge", align: "left", style: "label_up",
        backgroundColor: "#ff8000", color: "#ffffff", tooltip: "About this label",
      },
    ],
    tables: [
      {
        key: "stats", position: "top_right", columns: 2, rows: 2, backgroundColor: "#00ff00", frameColor: "#ffffff", frameWidth: 2,
        cells: [
          { column: 0, row: 0, columnSpan: 2, text: "Merged", color: "#000000", width: 20, height: 10 },
          { column: 0, row: 1, text: "Left", color: "#000000", align: "left", tooltip: "A cell" },
          { column: 1, row: 1, text: "1.5", color: "#000000", backgroundColor: "#0000ff" },
        ],
      },
      {
        key: "note", position: "middle_center", columns: 1, rows: 1, backgroundColor: "#ff0000",
        cells: [{ column: 0, row: 0, width: 25, height: 20 }],
      },
    ],
  } as unknown as Output;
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
        result: { id: indicatorId, ...outputs(indicatorType, candles) }, errors: [],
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
    window.__chartInteractionTest!.snapshot().paneTexts.map(({ labels, tables }) => [
      labels.map(({ label }) => label.key), tables.map(({ key }) => key),
    ]))).toEqual([[["small", "huge"], ["stats", "note", "forced"]], [["old", "own"], []]]);
  return pageErrors;
}

type Color = [red: number, green: number, blue: number];
type Area = { count: number; left: number; right: number; top: number; bottom: number };

/** Where a pane shows each colour: how many pixels, and the box around them as parts of the pane. */
async function areas<Name extends string>(page: Page, paneIndex: number, colors: Record<Name, Color>): Promise<Record<Name, Area>> {
  return page.evaluate(({ paneIndex, colors }) => {
    const pane = window.__chartInteractionTest!.snapshot().paneBoxes[paneIndex];
    const found = Object.fromEntries(Object.keys(colors).map((name) =>
      [name, { count: 0, left: 1, right: 0, top: 1, bottom: 0 }]));
    for (const canvas of document.querySelectorAll<HTMLCanvasElement>(".tv-lightweight-charts canvas")) {
      const rect = canvas.getBoundingClientRect();
      if (Math.abs(rect.y - pane.y) > 2 || Math.abs(rect.height - pane.height) > 2 || rect.width < 200) continue;
      const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
      for (let index = 0; index < data.length; index += 4) {
        if (data[index + 3] < 200) continue;
        for (const [name, [red, green, blue]] of Object.entries<Color>(colors)) {
          if (Math.abs(data[index] - red) > 2 || Math.abs(data[index + 1] - green) > 2 || Math.abs(data[index + 2] - blue) > 2) continue;
          const x = (index / 4) % canvas.width / canvas.width;
          const y = Math.floor(index / 4 / canvas.width) / canvas.height;
          const area = found[name];
          area.count += 1;
          area.left = Math.min(area.left, x);
          area.right = Math.max(area.right, x);
          area.top = Math.min(area.top, y);
          area.bottom = Math.max(area.bottom, y);
        }
      }
    }
    return found as Record<string, Area>;
  }, { paneIndex, colors: colors as Record<string, Color> }) as Promise<Record<Name, Area>>;
}

const PRICE = {
  table: [0, 255, 0], cell: [0, 0, 255], note: [255, 0, 0], forced: [255, 255, 0], line: [0, 255, 255], small: [255, 0, 255], huge: [255, 128, 0],
} satisfies Record<string, Color>;

test("tables, labels, gradients and force_overlay are drawn like TradingView's", async ({ page }) => {
  const pageErrors = await openChart(page);
  await expect.poll(async () => (await areas(page, 0, PRICE)).table.count).toBeGreaterThan(500);
  const price = await areas(page, 0, PRICE);

  // Every table stands at its position, in per cent of the pane.
  expect(price.note.right - price.note.left).toBeCloseTo(0.25, 1);
  expect(price.note.bottom - price.note.top).toBeCloseTo(0.2, 1);
  expect((price.note.left + price.note.right) / 2).toBeCloseTo(0.5, 1);
  expect(price.table.right).toBeGreaterThan(0.98);
  expect(price.table.top).toBeLessThan(0.02);
  // The merged cell gives the table a fifth of the pane; the second cell of the row below has its own background.
  expect(price.table.right - price.table.left).toBeCloseTo(0.2, 1);
  expect(price.cell.count).toBeGreaterThan(100);
  expect(price.cell.left).toBeGreaterThan(price.table.left);
  expect(price.cell.top).toBeGreaterThan(0.08);

  // Labels: one size table, and a label under its point below one over it.
  expect(price.small.count).toBeGreaterThan(100);
  expect(price.huge.count).toBeGreaterThan(price.small.count * 8);

  // force_overlay: on the price chart, not in the script's own pane.
  expect(price.line.count).toBeGreaterThan(500);
  expect(price.forced.left).toBeLessThan(0.02);
  expect(price.forced.bottom).toBeGreaterThan(0.96);
  const own = await areas(page, 1, { ...PRICE, ...{ label: [0, 128, 0], top: [230, 0, 25], middle: [128, 0, 128], bottom: [25, 0, 230] } satisfies Record<string, Color> });
  expect(own.line.count + own.forced.count).toBe(0);
  expect(own.label.count).toBeGreaterThan(200);
  // The fill goes from red at 90 to blue at 10.
  for (const color of [own.top, own.middle, own.bottom]) expect(color.count).toBeGreaterThan(50);
  expect(own.top.bottom).toBeLessThan(own.middle.top);
  expect(own.middle.bottom).toBeLessThan(own.bottom.top);

  // The tooltip of a label and of a cell.
  const pane = await page.evaluate(() => window.__chartInteractionTest!.snapshot().paneBoxes[0]);
  const plot = await page.evaluate(() => {
    const top = window.__chartInteractionTest!.snapshot().paneBoxes[0].y;
    const canvas = Array.from(document.querySelectorAll<HTMLCanvasElement>(".tv-lightweight-charts canvas"))
      .find((item) => Math.abs(item.getBoundingClientRect().y - top) < 2 && item.getBoundingClientRect().width > 200)!;
    const { left, width } = canvas.getBoundingClientRect();
    return { left, width };
  });
  const hover = (area: Area, part: number) => page.mouse.move(
    plot.left + (area.left + (area.right - area.left) * part) * plot.width, pane.y + ((area.top + area.bottom) / 2) * pane.height,
  );
  const card = page.locator(".chart-pine-tooltip");
  await hover(price.huge, 0.5);
  await expect(card).toHaveText("About this label");
  await expect(card).toBeVisible();
  await page.mouse.move(plot.left + plot.width / 2, pane.y + pane.height * 0.2);
  await expect(card).toBeHidden();

  // Hiding the script removes them all.
  const legend = page.locator(".chart-popup-draggable", { hasText: OVERLAY.name });
  await legend.hover();
  await legend.getByRole("button", { name: /^Hide/ }).first().click();
  await expect.poll(async () => {
    const { table, note, small, huge, forced } = await areas(page, 0, PRICE);
    return [table.count, note.count, small.count, huge.count, forced.count > 0];
  }).toEqual([0, 0, 0, 0, true]);
  expect(pageErrors).toEqual([]);
});

test("a tick paints no unchanged table again", async ({ page }) => {
  const pageErrors = await openChart(page);
  await expect.poll(async () => (await areas(page, 0, PRICE)).table.count).toBeGreaterThan(500);
  await page.waitForTimeout(500);
  await page.evaluate(() => window.__chartPerformanceProbe!.reset());
  for (let index = 0; index < 8; index += 1) {
    await page.evaluate((close) =>
      window.dispatchEvent(new CustomEvent("chart-benchmark-tick", { detail: { close } })), 110 + index / 10);
    await page.waitForTimeout(150);
  }
  const { counters } = await page.evaluate(() => window.__chartPerformanceProbe!.snapshot());
  expect(counters["series.candle.update.calls"]).toBe(8);
  expect(counters["pine.table.painted"] ?? 0).toBe(0);
  expect(counters["series.indicator.setData.calls"] ?? 0).toBe(0);
  expect(counters["series.indicator.applyOptions.calls"] ?? 0).toBe(0);

  // Scrolling moves the chart under the tables, their pictures stay.
  await page.evaluate(() => window.__chartInteractionTest!.setBarSpacing(9));
  await page.waitForTimeout(200);
  const after = await page.evaluate(() => window.__chartPerformanceProbe!.snapshot().counters);
  expect(after["pine.table.painted"] ?? 0).toBe(0);
  expect((await areas(page, 0, PRICE)).table.count).toBeGreaterThan(500);
  expect(pageErrors).toEqual([]);
});
