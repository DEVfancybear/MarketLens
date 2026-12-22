import { expect, test, type Page } from "@playwright/test";
import { DateRangeChart, target } from "./dateRangeChart";
import { keepHandsMoving } from "./restingHands";

/** Answers a range pick can wait for, as "history 1W before" or "resolve 5Y". */
function watchReads(page: Page) {
  const reads: string[] = [];
  // The first window asked for is the chart's. Rows next to it are read ahead on its interval.
  let own: string | null = null;
  page.on("request", (request) => {
    const { pathname, searchParams } = new URL(request.url());
    if (pathname.endsWith("/history") && Number(searchParams.get("limit")) >= 300) own ??= searchParams.get("symbol");
  });
  page.on("response", async (response) => {
    const url = new URL(response.url());
    if (url.pathname.endsWith("/history") && url.searchParams.get("symbol") !== own) return;
    // Each forex row of the watchlist reads 120 hourly bars once for its daily change.
    if (url.searchParams.get("timeframe") === "1H" && url.searchParams.get("limit") === "120") return;
    // The symbol details under the watchlist read three years for themselves, as days or as 4H bars.
    if (url.searchParams.get("timeframe") === "1D" && url.searchParams.get("limit") === "1200") return;
    if (url.searchParams.get("timeframe") === "4H" && url.searchParams.get("limit") === "1249") return;
    // A guest may land on a US stock: its daily change and its details are made of half hours.
    if (url.searchParams.get("timeframe") === "30m" && /^(240|5000)$/.test(url.searchParams.get("limit") ?? "")) return;
    // The watchlist reads its rows on the chart's interval; limit 20 refreshes the last bars.
    if (url.pathname.endsWith("/history") && url.searchParams.get("timeframe") !== "15m" &&
        Number(url.searchParams.get("limit")) > 20) {
      reads.push(`history ${url.searchParams.get("timeframe")}${url.searchParams.has("before") ? " before" : ""}`);
    } else if (url.pathname.endsWith("/time-navigation/resolve") && response.request().method() === "POST") {
      // The request body is a stream here, so read the range from the answer.
      reads.push(`resolve ${(await response.json()).shortcut}`);
    }
  });
  return reads;
}

async function readsSettle(page: Page, reads: string[]) {
  let seen = -1;
  while (seen !== reads.length) {
    seen = reads.length;
    await page.waitForTimeout(700);
  }
}

test("resting on the range bar reads the ranges ahead and leaves the chart alone", async ({ page }) => {
  test.skip(target !== "build" && target !== "live", "Opt-in guest benchmark");
  const chart = new DateRangeChart(page);
  const reads = watchReads(page);
  await chart.open();
  const interval = () => page.locator(".chart-hud").evaluate((el) => el.textContent?.split("·")[1]?.trim());
  const initial = await interval();

  await chart.tab("5Y").hover();
  await expect.poll(() => reads).toContain("history 1W before");
  await readsSettle(page, reads);

  expect(await interval()).toBe(initial);
  await expect(chart.tab("5Y")).toHaveAttribute("aria-pressed", "false");
  // Each range is read once, whatever the number of neighbours.
  expect(reads.filter((read) => read === "history 1W")).toHaveLength(1);
  expect(reads.filter((read) => read === "resolve 5Y")).toHaveLength(1);

  // A pick of a range already read waits for nothing.
  await page.route(/\/history\?|\/time-navigation\/resolve/, () => undefined);
  for (const id of ["5Y", "1Y", "All"] as const) {
    await chart.tab(id).click();
    await chart.ready(id);
  }
});

test("a pointer that only crosses the bar reads nothing", async ({ page }) => {
  test.skip(target !== "build" && target !== "live", "Opt-in guest benchmark");
  const chart = new DateRangeChart(page);
  await keepHandsMoving(page);
  const reads = watchReads(page);
  await chart.open();
  await readsSettle(page, reads);
  const before = reads.length;
  const first = (await chart.tab("1D").boundingBox())!;
  const last = (await chart.tab("All").boundingBox())!;
  const y = first.y + first.height / 2;
  await page.mouse.move(first.x + 5, y);
  await page.mouse.move(last.x + 5, y, { steps: 10 });
  await page.mouse.move(last.x + 5, y - 200);
  await page.waitForTimeout(500);
  expect(reads.slice(before).filter((read) => read.startsWith("history"))).toEqual([]);
});

test("a resting chart reads the ranges ahead, a moving pointer holds that back", async ({ page }) => {
  test.skip(target !== "build" && target !== "live", "Opt-in guest benchmark");
  const chart = new DateRangeChart(page);
  const reads = watchReads(page);
  // A stall of this machine between two moves must not pass for resting hands.
  const hands = await keepHandsMoving(page);
  await chart.open();
  const resolved = () => reads.filter((read) => read.startsWith("resolve"));
  const windows = () => reads.filter((read) => /^history \w+$/.test(read));
  const pane = (await page.getByTestId("price-chart-root").boundingBox())!;
  for (let step = 0; step < 70; step++) {
    await page.mouse.move(pane.x + pane.width * (0.2 + 0.005 * step), pane.y + pane.height * 0.4);
    await page.waitForTimeout(90);
  }
  // Where the ranges start is known at once, their bars wait for the hands to rest.
  expect(windows()).toEqual([]);
  expect(new Set(resolved()).size).toBe(8);
  await hands.rest();

  await expect.poll(() => new Set(windows()).size, { timeout: 15_000 }).toBe(8);
  await readsSettle(page, reads);
  expect(resolved(), "each once").toHaveLength(8);
  expect(windows(), "each once").toHaveLength(8);
  const before = reads.length;
  await chart.tab("5Y").click();
  await chart.ready("5Y");
  expect(reads.slice(before).filter((read) => /^(history 1W\b|resolve 5Y$)/.test(read))).toEqual([]);
});
