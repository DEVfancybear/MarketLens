import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";

const transform = require("../../tools/chart-time-scale-loader.cjs") as (source: string) => string;

// Compare public API results for the exact packages the two builds load.
for (const mode of ["development", "production"]) {
  test(`shared time points match stock Lightweight Charts (${mode})`, async ({ page }) => {
    const file = path.join(path.dirname(require.resolve("lightweight-charts/package.json")),
      "dist", `lightweight-charts.${mode}.mjs`);
    const stock = readFileSync(file, "utf8");
    const optimized = transform(stock);
    expect(optimized !== stock, "recheck the loader after a package upgrade").toBe(true);
    expect(transform(stock + "\n")).toBe(stock + "\n");
    const canvasDir = path.dirname(require.resolve("fancy-canvas"));
    await page.route("http://chart.test/**", async route => {
      const name = path.basename(new URL(route.request().url()).pathname);
      if (!name) return route.fulfill({ contentType: "text/html", body:
        '<script type="importmap">{"imports":{"fancy-canvas":"/index.mjs"}}</script><div id="chart"></div>' });
      const body = name === "stock" ? stock : name === "optimized" ? optimized :
        readFileSync(path.join(canvasDir, name), "utf8");
      await route.fulfill({ contentType: "text/javascript", body });
    });
    await page.goto("http://chart.test/");
    const run = (name: string) => page.evaluate(async name => {
      const lib: typeof import("lightweight-charts") = await import("/" + name);
      const chart = lib.createChart("chart", { width: 720, height: 400 });
      const a = chart.addSeries(lib.LineSeries);
      const b = chart.addSeries(lib.LineSeries);
      const points = (...times: number[]) => times.map((time, i) =>
        ({ time: time as import("lightweight-charts").UTCTimestamp, value: i + time }));
      const snapshots: { times: (number | null)[]; rows: unknown[] }[] = [];
      const capture = () => {
        const scale = chart.timeScale();
        snapshots.push({
          times: [10, 20, 30, 40, 50, 60].map(t => scale.timeToIndex(t as import("lightweight-charts").UTCTimestamp)),
          rows: [a, b].map(series => [0, 1, 2, 3, 4, 5].map(i =>
            series.dataByIndex(i as import("lightweight-charts").Logical))),
        });
      };
      a.setData(points(20, 30, 40));
      b.setData(points(20, 40));
      b.setData(points(30, 40)); // Same axis, different subset.
      capture();
      a.setData(points(10, 30, 40)); // Equal count, different keys.
      capture();
      a.setData(points(10, 20, 30, 40, 50));
      b.update(points(50)[0]);
      capture();
      // The removed whitespace row still owns a point on the shared axis.
      b.setData([{ time: points(60)[0].time }, ...points(70)]);
      capture();
      b.setData(points(20, 40, 70));
      capture();
      // Prepending shifts indexes, removing one owner must keep the others.
      a.setData(points(5, 10, 20, 30, 40, 50));
      capture();
      b.setData(points(10, 20, 40));
      capture();
      b.setData([]);
      a.setData(points(10, 20, 30, 40, 50)); // Single-series map reset.
      a.update(points(60)[0]);
      capture();
      for (const next of [points(10, 20, 30, 40, 50, 60), points(20, 40), []]) {
        b.setData(points(10, 20, 30, 40, 50, 60));
        const reset = { applied: false };
        if (name === "stock") b.setData([]);
        else Object.defineProperty(next, Symbol.for("marketlens.replaceMarket"), { value: reset });
        a.setData(next);
        if (name !== "stock" && !reset.applied) throw new Error("Missing bulk market replacement");
        capture();
        b.update(points(10)[0]); // The old series' last time must also be gone.
        capture();
      }
      a.setData(points(10, 20, 30, 40, 50, 60));
      a.applyOptions({ color: "#228866" });
      b.setData(points(10, 20, 30).map(p => ({ ...p, color: "#ee5511" })));
      b.applyOptions({ lineWidth: 3 });
      chart.addSeries(lib.CandlestickSeries).setData(points(20, 30, 40).map(({ time, value }) => ({
        time, open: value, high: value + 4, low: value - 5, close: value + 1, color: "#ff9900",
      })));
      chart.addSeries(lib.HistogramSeries).setData(points(10, 30, 50).map(p => ({ ...p, color: "#3366ff" })));
      chart.timeScale().fitContent();
      const bitmap = chart.takeScreenshot().toDataURL();
      chart.remove();

      const deep = lib.createChart("chart", { width: 720, height: 400 });
      const bars = deep.addSeries(lib.CandlestickSeries);
      const line = deep.addSeries(lib.LineSeries, { lineType: lib.LineType.Curved });
      const straight = deep.addSeries(lib.LineSeries);
      const histogram = deep.addSeries(lib.HistogramSeries);
      const history = Array.from({ length: 5000 }, (_, i) => ({
        time: (1700000000 + i * 60) as import("lightweight-charts").UTCTimestamp,
        value: 20 + Math.sin(i / 7),
        color: i % 2 === 0 ? "#645acc" : "#228866",
      }));
      bars.setData(history.map(({ time, value, color }) => ({
        time, open: value, high: value + 2, low: value - 1, close: value + 1, color,
      })));
      line.setData(history.filter((_, i) => i % 3 === 0));
      const prefix = history.map(p => ({ ...p, value: p.value - 4 }));
      const publish = (last: number) => {
        const data = prefix.slice();
        data[data.length - 1] = { ...data[data.length - 1], value: last };
        Object.defineProperty(data, Symbol.for("marketlens.immutablePlot"), { value: prefix });
        straight.setData(data);
      };
      publish(prefix.at(-1)!.value);
      histogram.setData(history.map(p => ({ ...p, value: p.value / 3 })));
      const views: string[] = [];
      for (const [from, to] of [[4700, 5000], [4640, 4940], [1700, 1890], [0, 200], [0, 4999], [4500, 5010]]) {
        deep.timeScale().setVisibleLogicalRange({ from, to });
        views.push(deep.takeScreenshot().toDataURL());
        const last = history.at(-1)!;
        for (let tick = 1; tick <= 3; tick++) {
          const value = 21 + tick + views.length / 20;
          bars.update({ time: last.time, open: 20, high: value + 1, low: 19, close: value });
          line.update({ ...last, value });
          straight.update({ ...last, value: value - 4 });
          histogram.update({ ...last, value: value / 2 });
        }
        views.push(deep.takeScreenshot().toDataURL());
      }
      // Reopening a warm plot must restore closed values, but take the
      // forming value from this publication, even after a historical edit.
      straight.update({ ...prefix[4800], value: 35 }, true);
      const shorter = prefix.slice(-3000);
      Object.defineProperty(shorter, Symbol.for("marketlens.immutablePlot"), { value: shorter });
      straight.setData(shorter);
      if (straight.dataByIndex(1900 as import("lightweight-charts").Logical) !== null) {
        throw new Error("Truncated history left old values");
      }
      publish(22);
      views.push(deep.takeScreenshot().toDataURL());
      const restored = straight.dataByIndex(4800 as import("lightweight-charts").Logical);
      const latest = straight.dataByIndex(4999 as import("lightweight-charts").Logical);
      if (!restored || !("value" in restored) || restored.value !== prefix[4800].value ||
          !latest || !("value" in latest) || latest.value !== 22) {
        throw new Error("Stale plot after restoring history");
      }
      for (const mode of [lib.PriceScaleMode.Normal, lib.PriceScaleMode.Logarithmic,
        lib.PriceScaleMode.Percentage, lib.PriceScaleMode.IndexedTo100]) {
        straight.priceScale().applyOptions({ mode });
        deep.takeScreenshot();
        if (name === "stock") continue;
        const project = (straight as typeof straight & {
          plotPriceProjector(): (price: number) => number | null;
        }).plotPriceProjector();
        for (const price of [0, 14, 19, 22]) {
          if (project(price) !== straight.priceToCoordinate(price)) throw new Error("Plot scale mismatch");
        }
      }
      straight.priceScale().applyOptions({ mode: lib.PriceScaleMode.Normal });
      line.update({ ...history[4800], value: 25 }, true);
      line.update({ ...history[4999], value: 19 });
      deep.timeScale().applyOptions({ ignoreWhitespaceIndices: true });
      views.push(deep.takeScreenshot().toDataURL());
      const oldest = bars.dataByIndex(0 as import("lightweight-charts").Logical);
      deep.remove();
      return { snapshots, bitmap, views, oldest };
    }, name);
    const baseline = await run("stock");
    expect(baseline.snapshots[0].times).toEqual([null, 0, 1, 2, null, null]);
    const result = await run("optimized");
    expect(result.snapshots).toEqual(baseline.snapshots);
    expect(result.bitmap === baseline.bitmap, "rendered bars, per-point colors and time axis").toBe(true);
    expect(result.oldest).toEqual(baseline.oldest);
    result.views.forEach((view, index) => {
      expect(view === baseline.views[index], `history viewport ${index}`).toBe(true);
    });
  });
}
