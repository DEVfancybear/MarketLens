import { expect, test } from "@playwright/test";
import { DateRangeChart, target } from "./dateRangeChart";

// The first click after opening the page comes within a second or two. Until
// 2026-12-22 the ranges waited 4 s for it and each step 250 ms more.
for (const pick of ["All", "6M", "symbol"] as const) {
  test(`two seconds after opening, the first pick (${pick}) needs no server`, async ({ page }) => {
    test.skip(target !== "build" && target !== "live", "Opt-in guest benchmark");
    const chart = new DateRangeChart(page);
    await chart.open();
    await page.waitForTimeout(2_000);
    await page.route(/\/history\?|\/indicator-runtime\/compute|\/time-navigation\/resolve/, () => undefined);
    if (pick !== "symbol") {
      await chart.tab(pick).click();
      await expect(chart.tab(pick)).toHaveAttribute("aria-pressed", "true", { timeout: 1_000 });
      await expect(page.locator(".chart-hud").getByText({ All: "1M", "6M": "2h" }[pick], { exact: true })).toBeVisible({ timeout: 1_000 });
      return;
    }
    const marker = page.getByTestId("current-price-marker");
    const shown = await marker.getAttribute("data-symbol");
    const rows = page.getByRole("list", { name: "Watchlist symbols" }).getByRole("listitem");
    const titles = await rows.evaluateAll((items) => items.map((item) => item.getAttribute("title")!.split(" · ")[0]));
    const at = titles.findIndex((title) => title.toUpperCase() === shown?.toUpperCase());
    await rows.nth(at > 0 ? at - 1 : at + 1).click();
    await expect(marker).not.toHaveAttribute("data-symbol", shown!, { timeout: 1_000 });
  });
}
