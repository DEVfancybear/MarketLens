import { expect, test } from "@playwright/test";
import { DateRangeChart, target } from "./dateRangeChart";

test("a fitted 5Y range pages again only when the user navigates", async ({ page }) => {
  test.skip(target !== "build" && target !== "live", "Opt-in guest benchmark");
  const chart = new DateRangeChart(page);
  await chart.open();
  const reads: string[] = [];
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.pathname.endsWith("/history") && url.searchParams.get("timeframe") === "1W" &&
        url.searchParams.has("before")) reads.push(url.searchParams.get("before")!);
  });
  await chart.tab("5Y").click();
  await chart.ready("5Y");
  // A five-year fit leaves under half a screen to the left. It used to
  // immediately request another 260 weeks and recompute every indicator.
  await page.evaluate(async () => {
    for (let i = 0; i < 24; i++) await new Promise(requestAnimationFrame);
  });
  expect(reads).toHaveLength(1);
  const box = (await page.getByTestId("price-chart-root").boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.5);
  await page.mouse.wheel(0, 120);
  await expect(chart.tab("5Y")).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => reads.length).toBeGreaterThan(1);
});
