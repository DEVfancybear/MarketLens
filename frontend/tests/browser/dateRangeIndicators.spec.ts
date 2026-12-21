import { expect, test } from "@playwright/test";
import { DateRangeChart, presets, target } from "./dateRangeChart";

test("eight indicators stay visible through rapid range reversals", async ({ page }) => {
  test.skip(target !== "build" && target !== "live", "Opt-in guest benchmark");
  const chart = new DateRangeChart(page);
  await chart.open();
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  for (let i = 0; i < 8; i++) {
    await button("Indicators").click();
    await expect(button("Built-in")).toHaveCount(8);
    await button("Built-in").nth(i).click();
    await expect(button("Hide indicator")).toHaveCount(i + 1);
  }
  const legends = page.locator("[data-indicator-pane-legend]");
  const indicatorCount = () => page.locator("[data-indicator-status-value]").count();
  await expect(legends).toHaveCount(3);
  await expect.poll(indicatorCount, { timeout: 15_000 }).toBeGreaterThanOrEqual(8);
  const sweep = [...presets.slice(1), presets[0], ...presets.slice(1).reverse()];
  for (const cadence of [240, 90]) {
    // End the second sweep on a different preset from the first. A lost
    // last click must not pass just because the old chart is still there.
    const order = cadence === 240 ? sweep : [...sweep.slice(1), presets[0]];
    const last = order.at(-1)!;
    const boxes = await Promise.all(order.map(id => chart.tab(id).boundingBox()));
    const observer = await chart.observe(8);
    const start = Date.now();
    for (const [i, box] of boxes.entries()) {
      const wait = start + i * cadence - Date.now();
      if (wait > 0) await page.waitForTimeout(wait);
      await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
    }
    await chart.ready(last);
    await expect(chart.tab(last)).toHaveAttribute("aria-busy", "false");
    await page.evaluate(async () => {
      for (let i = 0; i < 48; i++) await new Promise(requestAnimationFrame);
    });
    const stats = await observer.evaluate(stop => stop());
    console.log(JSON.stringify({ target, indicators: 8, cadence, ...stats }));
    expect(stats.clicks).toEqual(order);
    // Fully cached intermediate selections used to repaint all panes on
    // every click. A gap after a stalled input can start a new burst.
    if (cadence === 90) {
      const bursts = 1 + stats.gaps.filter(gap => gap >= 125).length;
      expect(stats.selections.at(-1)).toBe(last);
      expect(stats.selections.length).toBeLessThanOrEqual(2 * bursts);
    }
    expect(stats.missing).toBe(0);
    expect(stats.missingIndicators).toBe(0);
    await expect(legends).toHaveCount(3);
    await expect.poll(indicatorCount).toBeGreaterThanOrEqual(8);
    await chart.ready(last);
  }
});
