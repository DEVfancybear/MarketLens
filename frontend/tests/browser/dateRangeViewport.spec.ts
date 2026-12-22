import { expect, test } from "@playwright/test";
import { DateRangeChart, target } from "./dateRangeChart";

test("All keeps the current interval until older monthly bars arrive", async ({ page }) => {
  test.skip(target !== "build" && target !== "live", "Opt-in guest benchmark");
  const chart = new DateRangeChart(page);
  await chart.open();
  const hud = page.locator(".chart-hud");
  const initial = await hud.evaluate(el => el.textContent?.split("·")[1]?.trim());
  const older = /\/history\?.*timeframe=1M&.*before=/;
  let resolutions = 0;
  let windows = 0;
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.pathname.endsWith("/history") && url.searchParams.get("timeframe") === "1M" &&
        !url.searchParams.has("before") && Number(url.searchParams.get("limit")) > 5) windows++;
  });
  // The request body is a stream, which Playwright does not expose.
  page.on("response", async response => {
    if (response.url().endsWith("/time-navigation/resolve") && response.request().method() === "POST" &&
        (await response.json()).shortcut === "All") resolutions++;
  });
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route(older, async route => {
    await gate;
    await route.continue();
  });
  const request = page.waitForRequest(older);
  await chart.tab("All").hover();
  await expect.poll(() => windows).toBeGreaterThan(0);
  await expect(chart.tab("All")).toHaveAttribute("aria-pressed", "false");
  await chart.tab("All").click();
  await request;
  try {
    // Hold the real page through multiple paints. A partial fit changes the
    // axis twice even on a machine that never drops an animation frame.
    const intervals = await hud.evaluate(async el => {
      const seen = new Set<string>();
      for (let i = 0; i < 8; i++) {
        await new Promise(requestAnimationFrame);
        seen.add(el.textContent!.split("·")[1].trim());
      }
      return [...seen];
    });
    expect.soft(intervals).toEqual([initial]);
    await expect(chart.tab("1D")).toBeEnabled();
  } finally {
    release();
  }
  await chart.ready("All");
  await expect(chart.tab("All")).toHaveAttribute("aria-busy", "false");
  expect(resolutions).toBe(0);
});
