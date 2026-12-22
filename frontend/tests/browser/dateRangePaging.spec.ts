import { expect, test } from "@playwright/test";
import { DateRangeChart, target } from "./dateRangeChart";
import { keepHandsMoving } from "./restingHands";

test("a fitted 5Y range pages again only when the user navigates", async ({ page }) => {
  test.skip(target !== "build" && target !== "live", "Opt-in guest benchmark");
  const chart = new DateRangeChart(page);
  // Nothing is read ahead: neither this range nor the same one of other rows.
  await keepHandsMoving(page);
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

for (const id of ["All", "5Y", "1Y"] as const) {
  test(`a cold ${id} range reads its older bars beside the latest window`, async ({ page }) => {
    test.skip(target !== "build" && target !== "live", "Opt-in guest benchmark");
    const chart = new DateRangeChart(page);
    const resolve = "**/time-navigation/resolve";
    let starts = 0;
    page.on("response", (response) => {
      if (response.url().endsWith("/time-navigation/resolve") && response.request().method() === "POST") starts++;
    });
    await keepHandsMoving(page);
    await chart.open();
    // Known soon after the chart opens, before ranges are read ahead at rest.
    await expect.poll(() => starts, { timeout: 3_000 }).toBe(8);
    // From here the server does not answer: the pick may not wait for it.
    await page.route(resolve, () => undefined);
    const tab = (await chart.tab(id).boundingBox())!;
    const events: string[] = [];
    const timeframe = { All: "1M", "5Y": "1W", "1Y": "1D" }[id];
    // The watchlist asks for a few bars of this interval, the symbol details for 1200 days.
    const kind = (url: URL) => url.searchParams.get("timeframe") === timeframe && url.pathname.endsWith("/history") &&
      Number(url.searchParams.get("limit")) > 20 && url.searchParams.get("limit") !== "1200" ? url.searchParams.has("before") ? "older" : "latest" : null;
    page.on("request", (request) => {
      const read = kind(new URL(request.url()));
      if (read) events.push(`${read} asked`);
    });
    page.on("response", (response) => {
      const read = kind(new URL(response.url()));
      if (read) events.push(`${read} answered`);
    });
    // A click without the pointer resting first: nothing was read ahead.
    await page.mouse.click(tab.x + tab.width / 2, tab.y + tab.height / 2);
    await chart.ready(id);
    expect(events.slice(0, 2).sort()).toEqual(["latest asked", "older asked"]);
    expect(events.filter((event) => event === "older asked")).toHaveLength(1);
  });
}

test("a click on another range keeps the older bars that were under way", async ({ page }) => {
  test.skip(target !== "build" && target !== "live", "Opt-in guest benchmark");
  const chart = new DateRangeChart(page);
  const older = /\/history\?.*timeframe=2H&.*before=/;
  const reads: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  await page.route(older, async (route) => {
    reads.push(route.request().url());
    await gate;
    await route.continue();
  });
  await keepHandsMoving(page);
  await chart.open();
  await chart.tab("6M").hover();
  await expect.poll(() => reads.length).toBe(1);
  await chart.tab("YTD").click();
  await chart.ready("YTD");
  const answered = page.waitForResponse(older);
  release();
  await answered;
  await chart.tab("6M").click();
  await chart.ready("6M");
  expect(reads).toHaveLength(1);
});
