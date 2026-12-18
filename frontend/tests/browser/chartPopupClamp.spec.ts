import { expect, test, type Page } from "@playwright/test";
import { fulfillIndicatorRuntimeCompute } from "./indicatorRuntimeRoute";

// Production, 2026-12-18 (USDCADm 5m, Better RSI): opening Replay shrank the
// chart before the RSI pane was re-measured, so the legend was clamped 83 px
// up into the price pane and stayed there after its pane top was updated.
const RSI = { id: "ind_fixture_rsi", type: "fixture-rsi", name: "Fixture RSI" };

async function openChartWithOscillator(page: Page) {
  await page.addInitScript((indicator) => {
    if (window.localStorage.getItem("indicators")) return;
    window.localStorage.setItem("indicators", JSON.stringify([{
      id: indicator.id, type: indicator.type, name: indicator.name, visible: true, separatePane: true,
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
          indicators: [{ type: RSI.type, name: RSI.name, shortTitle: RSI.name, overlay: false, inputs: [],
            styles: [], requiresHistoryContext: false, sourceAvailable: false }],
          errors: [],
        }),
      });
      return;
    }
    await fulfillIndicatorRuntimeCompute(route, (payload) => ({
      result: {
        id: payload.indicatorId ?? RSI.id,
        series: [{ key: "value", color: "#7e57c2",
          data: (payload.candles ?? []).map((candle, index) => ({ time: candle.time, value: 40 + (index % 30) })) }],
      },
      errors: [],
    }));
  });
  await page.goto("/?chartFixture=900&chartFixtureTail=500", { waitUntil: "domcontentloaded", timeout: 45_000 });
  await page.waitForFunction(() => Boolean(window.__chartInteractionTest));
  await expect.poll(async () =>
    page.evaluate(() => window.__chartInteractionTest!.snapshot().paneBoxes.length)).toBe(2);
}

/** The oscillator legend's surface: its drag offset and its anchor element. */
async function legendState(page: Page) {
  return page.evaluate(() => {
    const surface = [...document.querySelectorAll<HTMLElement>(".chart-popup-draggable")]
      .find((element) => element.textContent?.includes("Fixture RSI"));
    if (!surface) return null;
    const bounds = surface.closest<HTMLElement>("[data-chart-popup-bounds]")!.getBoundingClientRect();
    return {
      offsetY: Number.parseFloat(surface.style.getPropertyValue("--chart-popup-drag-y") || "0"),
      top: Math.round(surface.getBoundingClientRect().top),
      boundsBottom: Math.round(bounds.bottom),
    };
  });
}

test("a legend squeezed by a moment of small bounds returns to its pane", async ({ page }) => {
  await openChartWithOscillator(page);
  await expect.poll(async () => (await legendState(page))?.offsetY).toBe(0);
  const placed = (await legendState(page))!;

  // Move the legend's anchor below the chart (bounds smaller than the anchor),
  // as a stale pane top does while the chart shrinks: it is clamped inside.
  await page.evaluate(() => {
    const surface = [...document.querySelectorAll<HTMLElement>(".chart-popup-draggable")]
      .find((element) => element.textContent?.includes("Fixture RSI"))!;
    const anchor = surface.parentElement!;
    anchor.dataset.testTop = anchor.style.top;
    anchor.style.top = `${anchor.offsetTop + 400}px`;
    // The chart resize is what clamps the legend on Replay.
    window.dispatchEvent(new Event("resize"));
  });
  await expect.poll(async () => (await legendState(page))!.offsetY).toBeLessThan(-100);
  const squeezed = (await legendState(page))!;
  expect(squeezed.top).toBeLessThan(squeezed.boundsBottom);

  // The pane top is measured again: the legend goes back to the pane.
  await page.evaluate(() => {
    const surface = [...document.querySelectorAll<HTMLElement>(".chart-popup-draggable")]
      .find((element) => element.textContent?.includes("Fixture RSI"))!;
    const anchor = surface.parentElement!;
    anchor.style.top = anchor.dataset.testTop ?? "";
  });
  await expect.poll(async () => (await legendState(page))!.offsetY).toBe(0);
  expect((await legendState(page))!.top).toBe(placed.top);
});
