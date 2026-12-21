import { expect, test } from "@playwright/test";
import { DateRangeChart, presets, target } from "./dateRangeChart";

test("date ranges retain a priced chart across interval changes", async ({ page }, info) => {
  test.skip(target !== "live" && target !== "build", "Opt-in guest benchmark");
  const chart = new DateRangeChart(page);
  await chart.open();
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.name));
  const anchors: string[] = [];
  let history = 0;
  let minutePages = 0;
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.pathname.endsWith("/history")) {
      history++;
      if (url.searchParams.get("timeframe") === "1m" && url.searchParams.has("before")) minutePages++;
    }
  });
  page.on("response", async response => {
    if (response.url().endsWith("/time-navigation/resolve") && response.ok() &&
        response.request().method() === "POST") {
      const data = await response.json().catch(() => null);
      if (data?.to) anchors.push(data.shortcut + "=" + new Date(data.to * 1000).toISOString().slice(0, 10));
    }
  });
  for (const pass of ["first", "repeat"]) {
    const observer = await chart.observe();
    for (const id of presets) {
      await chart.tab(id).click();
      await chart.ready(id);
      // Include subsequent paints and background pagination in the sample.
      await page.evaluate(async () => {
        for (let n = 0; n < 24; n++) await new Promise(requestAnimationFrame);
      });
    }
    const stats = await observer.evaluate(stop => stop());
    console.log(JSON.stringify({ target, pass, history, minutePages, anchors, ...stats }));
    expect.soft(stats.missing).toBe(0);
    expect(stats.delays).toHaveLength(presets.length);
    // One day fits in 1,440 minute bars. Even with the pan prefetch
    // margin it must not page back to the start of the monthly candle.
    expect.soft(minutePages).toBeLessThanOrEqual(2);
    expect(stats.clicks).toEqual(presets);
    history = minutePages = anchors.length = 0;
  }
  await page.screenshot({ path: info.outputPath("date-range.png") });
  expect(errors).toEqual([]);
});
