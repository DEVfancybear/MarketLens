import { expect, test, type Page } from "@playwright/test";
import { DateRangeChart, target } from "./dateRangeChart";
import { keepHandsMoving } from "./restingHands";

const symbols = ["EURUSDm", "USDJPYm", "AUDJPYm"];
const row = (page: Page, symbol: string) =>
  page.getByRole("listitem", { name: new RegExp("^" + symbol + " ·") });

async function openMonthly(page: Page) {
  const chart = new DateRangeChart(page);
  await chart.open();
  for (const symbol of symbols) {
    if (await row(page, symbol).count()) continue;
    await page.getByRole("button", { name: "Add symbol", exact: true }).click();
    await page.getByRole("textbox", { name: "Search symbol" }).fill(symbol);
    await page.getByRole("option").filter({ hasText: symbol }).first().click();
    await expect(row(page, symbol)).toBeVisible();
  }
  await chart.tab("All").click();
  await chart.ready("All");
  return chart;
}

test("a rapid symbol sweep keeps the last requested range, including a pending 1M after All", async ({ page }) => {
  test.skip(target !== "build" && target !== "live", "Opt-in guest benchmark");
  // Only the clicks may read: at rest the next rows are read ahead on All too.
  await keepHandsMoving(page);
  const chart = await openMonthly(page);
  const marker = page.getByTestId("current-price-marker");
  const wrongReads: string[] = [];
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.pathname.endsWith("/history") && url.searchParams.get("timeframe") === "1M" &&
        /^(EURUSD|USDJPY)/i.test(url.searchParams.get("symbol") ?? "")) wrongReads.push(request.url());
  });
  const picks = [chart.tab("1D"), chart.tab("5D"), chart.tab("1M"),
    ...[0, 1, 2, 0].map(index => row(page, symbols[index]))];
  const boxes = await Promise.all(picks.map(pick => pick.boundingBox()));
  for (const pass of ["cold", "warm"]) {
    if (pass === "warm") {
      await row(page, symbols[2]).click();
      await expect(marker).toHaveAttribute("data-symbol", /AUDJPYM$/i);
      await chart.tab("All").click();
      await chart.ready("All");
    }
    const samples = await page.evaluateHandle(() => {
      const seen: string[] = [];
      function sample() {
        const price = document.querySelector("[data-testid=current-price-marker]");
        const interval = document.querySelector(".chart-hud")?.textContent?.split("·")[1]?.trim();
        const state = (price?.getAttribute("data-symbol") ?? "missing") + "/" + interval;
        if (seen.at(-1) !== state) seen.push(state);
        frame = requestAnimationFrame(sample);
      }
      let frame = requestAnimationFrame(sample);
      return () => { cancelAnimationFrame(frame); return seen; };
    });
    for (const box of boxes) {
      await page.mouse.click(box!.x + box!.width * 0.4, box!.y + box!.height / 2);
      await page.waitForTimeout(65);
    }
    await expect(marker).toHaveAttribute("data-symbol", /EURUSDM$/i, { timeout: 15_000 });
    await chart.ready("1M");
    await page.evaluate(async () => {
      for (let i = 0; i < 24; i++) await new Promise(requestAnimationFrame);
    });
    const states = await samples.evaluate(stop => stop());
    console.log(JSON.stringify({ target, pass, states }));
    expect(states.at(-1)).toMatch(/EURUSDM\/30$/i);
    expect(states.some(value => /missing|(?:EURUSD|USDJPY)M\/(?!30$)/i.test(value))).toBe(false);
    await chart.ready("1M");
    await expect(marker).toHaveAttribute("data-symbol", /EURUSDM$/i);
  }
  expect(wrongReads).toEqual([]);
});

/** Leaves the All range with more months in view than a first window holds. */
async function zoomTimeAxis(page: Page, chart: Awaited<ReturnType<typeof openMonthly>>) {
  const box = (await page.getByTestId("price-chart-root").boundingBox())!;
  const x = box.x + box.width * 0.6;
  const y = box.y + box.height - 10;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 135, y, { steps: 6 });
  await page.mouse.move(x - 70, y, { steps: 5 });
  await page.mouse.up();
  await expect(chart.tab("All")).toHaveAttribute("aria-pressed", "false");
}

test("after a manual time-axis zoom the next symbol waits for visible monthly history", async ({ page }) => {
  test.skip(target !== "build" && target !== "live", "Opt-in guest benchmark");
  const chart = await openMonthly(page);
  await zoomTimeAxis(page, chart);
  const older = /\/history\?.*timeframe=1M&.*before=/;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route(older, async route => {
    await gate;
    await route.continue();
  });
  const marker = page.getByTestId("current-price-marker");
  const shown = await marker.getAttribute("data-symbol");
  expect(shown).not.toMatch(/EURUSDM$/i);
  const requested = page.waitForRequest(older);
  await row(page, symbols[0]).click();
  await requested;
  try {
    await page.evaluate(async () => {
      for (let i = 0; i < 10; i++) await new Promise(requestAnimationFrame);
    });
    expect(await marker.getAttribute("data-symbol")).toBe(shown);
  } finally {
    release();
  }
  await expect(marker).toHaveAttribute("data-symbol", /EURUSDM$/i);
  await expect(chart.tab("All")).toHaveAttribute("aria-pressed", "false");
});

test("pointing at a symbol reads as many bars as the wide view needs", async ({ page }) => {
  test.skip(target !== "build" && target !== "live", "Opt-in guest benchmark");
  const chart = await openMonthly(page);
  await zoomTimeAxis(page, chart);
  await row(page, symbols[0]).hover();
  await page.waitForTimeout(2_000);
  // The click must find everything in memory: older bars are not answered any more.
  await page.route(/\/history\?.*timeframe=1M&.*before=/, () => {});
  await row(page, symbols[0]).click();
  await expect(page.getByTestId("current-price-marker")).toHaveAttribute("data-symbol", /EURUSDM$/i, { timeout: 1_000 });
});
