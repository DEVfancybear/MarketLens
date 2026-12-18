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
      // A pure prepend keeps the sparse line, histogram and corrected
      // close aligned. A missing interior bar must take the general path.
      const older = history.slice(0, 1000).map(p => ({
        ...p, time: (p.time - 60000) as import("lightweight-charts").UTCTimestamp,
      }));
      const expanded = [...older, ...history];
      const withGap = [
        ...[120, 60].map(offset => ({
          ...older[0], time: (older[0].time - offset) as import("lightweight-charts").UTCTimestamp,
        })),
        ...expanded.slice(0, 1024), ...expanded.slice(1025),
      ];
      for (const window of [expanded, withGap]) {
        const data = window.map(({ time, value }) => ({
          time, open: value, high: value + 2, low: value - 1, close: value + 1,
        }));
        Object.defineProperty(data, Symbol.for("marketlens.prependHistory"), { value: window });
        bars.setData(data);
        const ix = deep.timeScale().timeToIndex(history[4800].time);
        if (ix == null || (line.dataByIndex(ix) as { value: number } | null)?.value !== 25) {
          throw new Error("Prepend moved a corrected line point");
        }
        deep.timeScale().setVisibleLogicalRange({ from: 960, to: 1100 });
        views.push(deep.takeScreenshot().toDataURL());
      }
      const shorterMarket = history.slice(-900);
      const ohlc = history.map(({ time, value }) => ({
        time, open: value, close: value + 1, low: value - 1, high: value + 2,
      }));
      const shortOhlc = ohlc.slice(-900);
      let visit = 0;
      for (const base of [shorterMarket, history, shorterMarket, history]) {
        const immutable = base === shorterMarket ? shortOhlc : ohlc;
        const data = immutable.slice();
        const last = data.length - 1;
        data[last] = { ...data[last], close: data[last].open + (++visit * 0.2) };
        if (name === "stock") {
          for (const series of [line, straight, histogram]) series.setData([]);
        } else {
          Object.defineProperty(data, Symbol.for("marketlens.replaceMarket"), { value: { base: immutable } });
        }
        bars.setData(data);
        const tail = bars.dataByIndex(last as import("lightweight-charts").Logical);
        if (!tail || !("close" in tail) || tail.close !== data[last].close) {
          throw new Error("Market restore reused an old forming candle");
        }
        const plot = base.slice();
        Object.defineProperty(plot, Symbol.for("marketlens.immutablePlot"), { value: base });
        line.setData(plot);
        deep.timeScale().setVisibleLogicalRange({ from: base.length - 140, to: base.length + 4 });
        line.applyOptions({ lineVisible: false, pointMarkersVisible: false });
        views.push(deep.takeScreenshot().toDataURL());
        line.applyOptions({ pointMarkersVisible: true });
        views.push(deep.takeScreenshot().toDataURL());
        line.applyOptions({ lineVisible: true, pointMarkersVisible: false });
        views.push(deep.takeScreenshot().toDataURL());
        if (base === shorterMarket) {
          // Cross both edges of the initial 900-bar paint window, then
          // come back to the forming candle without another setData.
          for (const from of [20, 380, base.length - 140]) {
            deep.timeScale().setVisibleLogicalRange({ from, to: from + 144 });
            views.push(deep.takeScreenshot().toDataURL());
          }
        }
        // Exercise both unopened and already accessed point ownership.
        // Correct an older row, then restore the dense plot with a fresh
        // tail. Sparse owners and appended candles must survive its removal.
        const old = base.length - 35;
        line.update({ ...base[old], value: 27 }, true);
        const live = { ...base[last], value: 25 };
        line.update({ ...live });
        const republished = [...base.slice(0, -1), live];
        Object.defineProperty(republished, Symbol.for("marketlens.immutablePlot"), { value: base });
        line.setData(republished);
        const restoredPoint = line.dataByIndex(old as import("lightweight-charts").Logical);
        if (!restoredPoint || !("value" in restoredPoint) || restoredPoint.value !== base[old].value) {
          throw new Error("Dense replacement lost a historical correction");
        }
        histogram.setData([base[old], base[last]]);
        const extra = (base[last].time + 60) as import("lightweight-charts").UTCTimestamp;
        bars.update({ ...data[last], time: extra });
        line.update({ ...live, time: extra });
        views.push(deep.takeScreenshot().toDataURL());
        line.setData([]);
        if (deep.timeScale().timeToIndex(extra) !== base.length ||
            !histogram.dataByIndex(old as import("lightweight-charts").Logical)) {
          throw new Error("Removing a plot dropped another owner");
        }
        views.push(deep.takeScreenshot().toDataURL());
        if (name === "stock") continue;
        const axis = deep.timeScale();
        const x = (axis as typeof axis & {
          plotTimeProjector(): (time: import("lightweight-charts").Time) => number | null;
        }).plotTimeProjector();
        for (const at of [1, 2, 10, 11, base.length - 1, 0, 1]) {
          const time = base[at].time;
          if (x(time) !== axis.timeToCoordinate(time)) throw new Error("Plot time mismatch");
        }
        if (x((base[1].time + 1) as import("lightweight-charts").UTCTimestamp) !== null) {
          throw new Error("Projected a missing bar");
        }
      }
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
