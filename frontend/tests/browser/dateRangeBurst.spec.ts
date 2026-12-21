import { expect, test } from "@playwright/test";
import { DateRangeChart, presets, target } from "./dateRangeChart";

test("date ranges accept rapid picks while cold history loads", async ({ page }) => {
  test.skip(target !== "live" && target !== "build", "Opt-in guest benchmark");
  const chart = new DateRangeChart(page);
  await chart.open();
  const boxes = await Promise.all(presets.map(id => chart.tab(id).boundingBox()));
  const observer = await chart.observe();
  // Real pointer input without locator auto-waits masking disabled buttons.
  const cadence = 240;
  const start = Date.now();
  for (const [i, box] of boxes.entries()) {
    const wait = start + i * cadence - Date.now();
    if (wait > 0) await page.waitForTimeout(wait);
    await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
  }
  const stats = await observer.evaluate(stop => stop());
  console.log(JSON.stringify({ target, cadence, ...stats }));
  expect.soft(stats.clicks).toEqual(presets);
  expect.soft(stats.missing).toBe(0);
  await chart.ready("5Y");
});
