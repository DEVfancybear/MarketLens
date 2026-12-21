import { expect, test } from "@playwright/test";
import { DateRangeChart, target } from "./dateRangeChart";

test("a slow monthly window can be superseded without blanking the chart", async ({ page }) => {
  test.skip(target !== "build", "Local bundle with a delayed real response");
  const chart = new DateRangeChart(page);
  await chart.open();
  const monthly = /\/history\?.*timeframe=1M(?:&|$)/;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route(monthly, async route => {
    await gate;
    await route.continue();
  });
  const requested = page.waitForRequest(monthly);
  await chart.tab("All").click();
  await requested;
  try {
    // Simulate a cold MT5 fill longer than the normal 700ms interval hold.
    await page.waitForTimeout(950);
    expect(await chart.tab("3M").isEnabled()).toBe(true);
    expect(await page.getByTestId("current-price-marker").isVisible()).toBe(true);
    await chart.tab("3M").click();
  } finally {
    const completed = page.waitForResponse(monthly);
    release();
    await completed;
  }
  await chart.ready("3M");
  await expect(chart.tab("All")).toHaveAttribute("aria-pressed", "false");
});
