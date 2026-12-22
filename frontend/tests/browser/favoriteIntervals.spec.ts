import { expect, test, type Page } from "@playwright/test";
import { DateRangeChart, target } from "./dateRangeChart";
import { keepHandsMoving } from "./restingHands";

/** Intervals of the chart's symbol whose whole window was requested (limit 20 and less only refreshes the last bars). */
function watchWindows(page: Page) {
  const asked: string[] = [];
  let own: string | null = null;
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.endsWith("/history") && Number(url.searchParams.get("limit")) >= 300) own ??= url.searchParams.get("symbol");
    // Rows next to the chart's symbol are read ahead too.
    if (url.searchParams.get("symbol") !== own) return;
    if (url.pathname.endsWith("/history") && !url.searchParams.has("before") &&
        Number(url.searchParams.get("limit")) > 20) asked.push(url.searchParams.get("timeframe")!);
  });
  return asked;
}

const interval = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).first();

test("the other favorite intervals are read once, nearest first, while the hands rest", async ({ page }) => {
  test.skip(target !== "build" && target !== "live", "Opt-in guest benchmark");
  const chart = new DateRangeChart(page);
  const asked = watchWindows(page);
  const hands = await keepHandsMoving(page);
  await chart.open();
  const favorites = () => asked.filter((timeframe) => timeframe === "1m" || timeframe === "5m");
  const pane = (await page.getByTestId("price-chart-root").boundingBox())!;
  for (let step = 0; step < 35; step++) {
    await page.mouse.move(pane.x + pane.width * (0.2 + 0.01 * step), pane.y + pane.height * 0.4);
    await page.waitForTimeout(90);
  }
  expect(favorites()).toEqual([]);
  await hands.rest();
  // The interval on screen is 15m.
  await expect.poll(favorites, { timeout: 10_000 }).toEqual(["5m", "1m"]);
  // The date ranges read at rest use the same windows.
  await page.waitForTimeout(6_000);
  expect(favorites()).toEqual(["5m", "1m"]);
});

test("a click on a favorite interval joins the read that is running", async ({ page }) => {
  test.skip(target !== "build" && target !== "live", "Opt-in guest benchmark");
  const chart = new DateRangeChart(page);
  const asked = watchWindows(page);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  await page.route(/\/history\?.*timeframe=5m&/, async (route) => {
    await gate;
    await route.continue();
  });
  await chart.open();
  const windows = () => asked.filter((timeframe) => timeframe === "5m").length;
  await expect.poll(windows, { timeout: 10_000 }).toBe(1);
  const button = (await interval(page, "5m").boundingBox())!;
  await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
  await page.waitForTimeout(400);
  release();
  await expect(page.locator(".chart-hud").getByText("5", { exact: true })).toBeVisible();
  expect(windows()).toBe(1);
});
