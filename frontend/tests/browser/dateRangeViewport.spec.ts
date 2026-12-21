import { expect, test } from "@playwright/test";
import { DateRangeChart, target } from "./dateRangeChart";

test("All keeps the current interval until older monthly bars arrive", async ({ page }) => {
  test.skip(target !== "build" && target !== "live", "Opt-in guest benchmark");
  const chart = new DateRangeChart(page);
  await chart.open();
  const hud = page.locator(".chart-hud");
  const initial = await hud.evaluate(el => el.textContent?.split("·")[1]?.trim());
  const older = /\/history\?.*timeframe=1M&.*before=/;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route(older, async route => {
    await gate;
    await route.continue();
  });
  const request = page.waitForRequest(older);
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
});
