import { expect, test } from "@playwright/test";
import path from "node:path";

/**
 * Regression for the 15m -> 30m -> 15m crash with an indicator on the chart
 * (production AUDJPYm + SMA 50, 2026-12-04).
 *
 * lightweight-charts 5.2.0: a second `setData` with the same times on the only
 * series that holds data rebuilt the time-point map but kept the old sorted
 * time-point objects. The next interval switch then removed the shared time
 * points from the map, the candle rows kept stale indexes, and every paint
 * threw "Value is null" until the renderer died ("This page couldn't load").
 * Fixed upstream in 5.3.0 (`_replaceTimeScalePoints`). This spec replays the
 * exact series writes PriceChart made, against the production bundle we ship.
 */
const LWC_BUNDLE = path.join(
  process.cwd(),
  "node_modules/lightweight-charts/dist/lightweight-charts.standalone.production.js",
);

test("candles + indicator survive 15m -> 30m -> 15m series writes", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setContent(
    '<div id="chart" style="width:900px;height:500px"></div>',
  );
  await page.addScriptTag({ path: LWC_BUNDLE });

  const result = await page.evaluate(async () => {
    const lwc = (window as unknown as {
      LightweightCharts: typeof import("lightweight-charts");
    }).LightweightCharts;
    const chart = lwc.createChart(document.getElementById("chart")!, {
      width: 900,
      height: 500,
    });
    const candles = chart.addSeries(lwc.CandlestickSeries);
    const sma = chart.addSeries(lwc.LineSeries);
    const end = 1_796_397_300;
    const bars = (count: number, step: number) =>
      Array.from({ length: count }, (_, index) => {
        const time = end - (end % step) - (count - 1 - index) * step;
        const open = 105 + Math.sin(index / 7);
        return { time, open, high: open + 0.2, low: open - 0.2, close: open + 0.05 };
      });
    const line = (data: ReturnType<typeof bars>) =>
      data.map((bar) => ({ time: bar.time, value: bar.close }));
    const frames = () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
    type Data = Parameters<typeof candles.setData>[0];
    type LineData = Parameters<typeof sma.setData>[0];

    const m15 = bars(900, 900);
    const m30 = bars(720, 1800);
    candles.setData(m15 as Data);
    sma.setData(line(m15) as LineData);
    await frames();

    // Switch to an uncached 30m: clear, paint the window, repaint it
    // unchanged (layout effect), then the indicator.
    candles.setData([]);
    sma.setData([]);
    candles.setData(m30 as Data);
    candles.setData(m30 as Data);
    sma.setData(line(m30) as LineData);
    await frames();

    // Back to the cached 15m window.
    candles.setData(m15 as Data);
    sma.setData(line(m15) as LineData);
    await frames();

    return {
      candleBars: candles.data().length,
      lastCandleTime: candles.dataByIndex(899)?.time ?? null,
    };
  });

  expect(errors).toEqual([]);
  expect(result.candleBars).toBe(900);
  expect(result.lastCandleTime).toBe(1_796_397_300 - (1_796_397_300 % 900));
});
