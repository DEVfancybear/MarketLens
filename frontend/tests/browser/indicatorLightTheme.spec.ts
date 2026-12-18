import { expect, test, type Page } from "@playwright/test";
import { fulfillIndicatorRuntimeCompute } from "./indicatorRuntimeRoute";

// Production, 2026-12-18: Better RSI paints its line, bands and cycler white,
// which vanished on the light theme's white pane (legend value too).
const RSI = { id: "ind_fixture_white", type: "fixture-white", name: "Fixture White" };

async function openLightChartWithWhiteOscillator(page: Page) {
  await page.addInitScript((indicator) => {
    window.localStorage.setItem("ui", JSON.stringify({ theme: "light" }));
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
        series: [{ key: "value", color: "#ffffff", lineWidth: 2, plot: true,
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

test("a white indicator is drawn in the light theme's text colour", async ({ page }) => {
  await openLightChartWithWhiteOscillator(page);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

  // The legend value takes the plot colour.
  const legend = page.locator(".chart-popup-draggable", { hasText: RSI.name });
  await expect.poll(async () => legend.evaluate((element) =>
    [...element.querySelectorAll<HTMLElement>("[style*='color']")]
      .map((item) => getComputedStyle(item).color)
      .filter((color) => color !== "rgb(255, 255, 255)" && color.startsWith("rgb(15, 15, 15")).length,
  )).toBeGreaterThan(0);
  expect(await legend.evaluate((element) =>
    [...element.querySelectorAll<HTMLElement>("[style*='color']")]
      .some((item) => getComputedStyle(item).color === "rgb(255, 255, 255)"))).toBe(false);

  // The pane canvas has dark line pixels (a white line on white has none).
  const darkPixels = await page.evaluate(() => {
    const pane = window.__chartInteractionTest!.snapshot().paneBoxes[1];
    const canvases = [...document.querySelectorAll<HTMLCanvasElement>(".tv-lightweight-charts canvas")];
    let count = 0;
    for (const canvas of canvases) {
      const rect = canvas.getBoundingClientRect();
      if (Math.abs(rect.y - pane.y) > 2 || Math.abs(rect.height - pane.height) > 2 || rect.width < 200) continue;
      const context = canvas.getContext("2d");
      if (!context) continue;
      const { data } = context.getImageData(0, 0, Math.round(canvas.width * 0.8), canvas.height);
      for (let index = 0; index < data.length; index += 4) {
        if (data[index + 3] > 200 && data[index] < 60 && data[index + 1] < 60 && data[index + 2] < 60) count += 1;
      }
    }
    return count;
  });
  expect(darkPixels).toBeGreaterThan(200);
});
