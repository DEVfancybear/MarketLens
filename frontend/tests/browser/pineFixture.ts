import { expect, type Page } from "@playwright/test";
import type {} from "../../src/services/chartPerformanceProbe";
import type { IndicatorResult } from "../../src/types/indicators";
import { fulfillIndicatorRuntimeCompute, type IndicatorRuntimeComputePayload } from "./indicatorRuntimeRoute";
import { ownMarket } from "./ownMarket";

export type PineBars = NonNullable<IndicatorRuntimeComputePayload["candles"]>;
export type PineOutput = Omit<IndicatorResult, "id">;
export interface PineFixture { type: string; name: string; overlay: boolean }

/** Open the fixture chart (900 bars, 500 of them loaded) with scripts whose answers are `outputs`. */
export async function openPineChart(
  page: Page,
  fixtures: readonly PineFixture[],
  outputs: (type: string | undefined, bars: PineBars) => PineOutput,
): Promise<string[]> {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(String(error)));
  await page.addInitScript((definitions) => {
    window.localStorage.setItem("ui", JSON.stringify({ theme: "dark" }));
    window.localStorage.setItem("chartPerf", "1");
    if (window.localStorage.getItem("indicators")) return;
    window.localStorage.setItem("indicators", JSON.stringify(definitions.map(({ type, name, overlay }) => ({
      id: `ind_${type}`, type, name, visible: true, separatePane: !overlay,
    }))));
  }, fixtures);
  // A live quote would be one more write of the forming bar.
  await ownMarket(page);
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
        indicators: fixtures.map((definition) => ({
          ...definition, shortTitle: definition.name, inputs: [], styles: [], requiresHistoryContext: false, sourceAvailable: false,
        })),
        errors: [],
      }),
    });
  });
  await page.goto("/?chartFixture=900&chartFixtureTail=500", { waitUntil: "domcontentloaded", timeout: 45_000 });
  await page.waitForFunction(() => Boolean(window.__chartInteractionTest));
  return pageErrors;
}

export type PixelColor = [red: number, green: number, blue: number];
export interface PixelArea { count: number; left: number; right: number; top: number; bottom: number }

/** Where a pane shows each colour: how many pixels, and the box around them as parts of the pane (the chart's canvases only). */
export async function pixelAreas<Name extends string>(
  page: Page, paneIndex: number, colors: Record<Name, PixelColor>,
): Promise<Record<Name, PixelArea>> {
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
        for (const [name, [red, green, blue]] of Object.entries<PixelColor>(colors)) {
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
    return found as Record<string, PixelArea>;
  }, { paneIndex, colors: colors as Record<string, PixelColor> }) as Promise<Record<Name, PixelArea>>;
}

/** Send `count` ticks of the forming bar and return what the chart did for them. */
export async function tickCounters(page: Page, count: number): Promise<Record<string, number>> {
  await page.waitForTimeout(500);
  await page.evaluate(() => window.__chartPerformanceProbe!.reset());
  for (let index = 0; index < count; index += 1) {
    await page.evaluate((close) =>
      window.dispatchEvent(new CustomEvent("chart-benchmark-tick", { detail: { close } })), 110 + index / 10);
    await page.waitForTimeout(150);
  }
  const { counters } = await page.evaluate(() => window.__chartPerformanceProbe!.snapshot());
  expect(counters["series.candle.update.calls"]).toBe(count);
  return counters;
}

/** Hide a script by the button of its legend row. */
export async function hideScript(page: Page, name: string): Promise<void> {
  const legend = page.locator(".chart-popup-draggable", { hasText: name });
  await legend.hover();
  await legend.getByRole("button", { name: /^Hide/ }).first().click();
}
