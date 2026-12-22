import { expect, test } from "@playwright/test";
import { DateRangeChart, target } from "./dateRangeChart";

test("of clicks made within one frame only the first and the newest redraw the chart", async ({ page }) => {
  test.skip(target !== "build" && target !== "live", "Opt-in guest benchmark");
  const chart = new DateRangeChart(page);
  await chart.open();
  const rows = page.locator(".wl-row[data-watchlist-symbol]");
  const marker = page.getByTestId("current-price-marker");
  await expect.poll(() => rows.count()).toBeGreaterThanOrEqual(4);
  const names = (await rows.evaluateAll((items) => items.map((item) => item.getAttribute("data-watchlist-symbol")!)))
    .slice(0, 4).map((name) => name.toUpperCase());
  // Read them all, end on the last: every pick below is in memory.
  for (const index of [0, 1, 2, 3]) {
    await rows.nth(index).click();
    await expect(marker).toHaveAttribute("data-symbol", new RegExp(names[index] + "$", "i"));
    await page.waitForTimeout(300);
  }

  const shown = await page.evaluate(async () => {
    const list = document.querySelectorAll<HTMLElement>(".wl-row[data-watchlist-symbol]");
    const symbols: string[] = [];
    const sample = () => {
      const symbol = document.querySelector("[data-testid=current-price-marker]")?.getAttribute("data-symbol")?.toUpperCase();
      if (symbol && symbols.at(-1) !== symbol) symbols.push(symbol);
    };
    const observer = new MutationObserver(sample);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-symbol"] });
    for (const index of [0, 1, 2]) {
      list[index].click();
      // React commits a click in a microtask: what the click itself drew.
      await Promise.resolve();
      sample();
    }
    const selected = [...list].filter((row) => row.dataset.active === "true").map((row) => row.dataset.watchlistSymbol);
    await new Promise((resolve) => setTimeout(resolve, 600));
    observer.disconnect();
    return { symbols, selected };
  });
  expect(shown.selected.map((name) => name?.toUpperCase())).toEqual([names[2]]);
  expect(shown.symbols).toEqual([names[0], names[2]]);
  await expect(marker).toHaveAttribute("data-symbol", new RegExp(names[2] + "$", "i"));
});
