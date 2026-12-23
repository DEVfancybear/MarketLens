import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";

const transform = require("../../tools/chart-time-scale-loader.cjs") as (source: string) => string;

test("pane bitmap resize preserves stock dimensions and avoids integral layout reads", async ({ browser }) => {
  const dir = path.dirname(require.resolve("fancy-canvas"));
  const stock = readFileSync(path.join(dir, "canvas-element-bitmap-size.mjs"), "utf8");
  const optimized = transform(stock);
  expect(optimized !== stock).toBe(true);
  expect(transform(stock + "\n")).toBe(stock + "\n");
  for (const deviceScaleFactor of [1, 1.25, 2]) {
    const page = await browser.newPage({ deviceScaleFactor });
    try {
      await page.route("http://chart.test/**", route => {
        const name = path.basename(new URL(route.request().url()).pathname);
        if (!name) return route.fulfill({ contentType: "text/html", body: "<body></body>" });
        const body = name === "stock" ? stock : name === "optimized" ? optimized :
          readFileSync(path.join(dir, name), "utf8");
        return route.fulfill({ contentType: "text/javascript", body });
      });
      await page.goto("http://chart.test/");
      const run = (name: string) => page.evaluate(async name => {
        const lib = await import("/" + name);
        const canvas = document.createElement("canvas");
        canvas.style.cssText = "position:absolute;left:0.375px;top:1.25px";
        document.body.appendChild(canvas);
        const binding = lib.bindTo(canvas, { type: "device-pixel-content-box", options: { allowResizeObserver: false } });
        const measure = canvas.getClientRects.bind(canvas);
        let reads = 0;
        canvas.getClientRects = () => { reads++; return measure(); };
        const dims = [[720, 400], [317, 133], [512, 244]].map(([width, height]) => {
          binding.resizeCanvasElement({ width, height });
          binding.applySuggestedBitmapSize();
          return [canvas.width, canvas.height];
        });
        binding.dispose();
        canvas.remove();
        return { dims, reads };
      }, name);
      const baseline = await run("stock");
      const actual = await run("optimized");
      expect(actual.dims).toEqual(baseline.dims);
      expect(actual.reads).toBe(deviceScaleFactor === 1.25 ? 1 : 0);
    } finally {
      await page.close();
    }
  }
});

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

      const multi = lib.createChart("chart", { width: 720, height: 550 });
      const native = multi as typeof multi & { batchIndicatorWrites?: (write: () => void) => void };
      if (name !== "stock" && !native.batchIndicatorWrites) throw new Error("Missing chart batch method");
      const writeAll = (write: () => void) => {
        if (native.batchIndicatorWrites) native.batchIndicatorWrites(write);
        else write();
      };
      const plots = Array.from({ length: 9 }, (_, i) => multi.addSeries(lib.LineSeries, {}, i % 3));
      let updates = 0;
      let paints = 0;
      const refreshes: number[] = [];
      const viewsForPlot = [{ renderer: () => ({ draw: () => { paints++; } }) }];
      plots[0].attachPrimitive({
        updateAllViews: () => { updates++; },
        paneViews: () => viewsForPlot,
      });
      const batches: string[] = [];
      for (const offset of [0, 500, -250]) {
        updates = 0;
        writeAll(() => {
          plots.forEach((plot, i) => {
            const data = points(10, 20, 30, 40, 50).map(p => ({ ...p, value: p.value + offset + i }));
            plot.setData(data);
            if (plot.dataByIndex(4 as import("lightweight-charts").Logical)?.time !== data[4].time) {
              throw new Error("Batch delayed a series data write");
            }
          });
          writeAll(() => plots[2].setData([]));
        });
        refreshes.push(updates);
        multi.timeScale().fitContent();
        batches.push(multi.takeScreenshot().toDataURL());
      }
      const interrupted = new Error("interrupted batch");
      try {
        writeAll(() => {
          plots[0].setData(points(10, 20));
          throw interrupted;
        });
      } catch (error) {
        if (error !== interrupted) throw error;
      }
      plots[1].update(points(60)[0]);
      batches.push(multi.takeScreenshot().toDataURL());
      const frame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      multi.resize(790, 600);
      await frame();
      await frame();
      batches.push(multi.takeScreenshot().toDataURL());
      paints = 0;
      multi.timeScale().resetTimeScale();
      await frame();
      await frame();
      const resetPaints = paints;
      batches.push(multi.takeScreenshot().toDataURL());
      multi.remove();

      const TimeBehavior = lib.defaultHorzScaleBehavior();
      const clock = Object.assign(new TimeBehavior(), { timeZone: "UTC" });
      const fill = clock.fillWeightsForPoints.bind(clock);
      let currentAxis: object | undefined;
      clock.fillWeightsForPoints = (points, start) => {
        currentAxis = points;
        fill(points, start);
      };
      const deep = lib.createChartEx<import("lightweight-charts").Time, typeof clock>(
        "chart", clock, { width: 720, height: 400 },
      );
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
      // Alternate intact windows before testing native splices. Edited
      // points have materialized owner maps that must not cross markets.
      let round = 0;
      const axes = new Map<number, object>();
      for (const base of [shortOhlc, ohlc, shortOhlc, ohlc, shortOhlc]) {
        const data = base.slice();
        const last = base.length - 1;
        data[last] = { ...base[last], close: base[last].open + ++round / 10 };
        if (round === 5) clock.timeZone = "Asia/Ho_Chi_Minh";
        if (name === "stock") {
          for (const series of [line, straight, histogram]) series.setData([]);
        } else {
          Object.defineProperty(data, Symbol.for("marketlens.replaceMarket"), { value: { base } });
        }
        bars.setData(data);
        if (name !== "stock") {
          const previous = axes.get(base.length);
          if (!currentAxis || (previous && (previous === currentAxis) !== (round < 5))) {
            throw new Error("Expected axis reuse only for matching windows and time zones");
          }
          axes.set(base.length, currentAxis);
        }
        const old = bars.dataByIndex(24 as import("lightweight-charts").Logical);
        const tail = bars.dataByIndex(last as import("lightweight-charts").Logical);
        if (!old || !("close" in old) || old.close !== base[24].close ||
            !tail || !("close" in tail) || tail.close !== data[last].close ||
            line.data().length || deep.timeScale().timeToIndex(base[24].time) !== 24) {
          throw new Error("Restored market leaked an old row, series or logical index");
        }
        line.setData([{ time: base[24].time, value: round }, { time: data[last].time, value: round + 1 }]);
        bars.update({ ...base[24], close: base[24].open + 0.1 }, true);
        line.update({ time: data[last].time, value: round + 2 });
        deep.timeScale().setVisibleLogicalRange({ from: last - 145, to: last + 7 });
        views.push(deep.takeScreenshot().toDataURL());
      }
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
        // A short plot returns after its former owners were retired.
        // Keep whitespace in the timeline but out of the native data rows.
        const suffix = base.slice(-540).map((point, i) => i === 3 ? { time: point.time } : point);
        Object.defineProperty(suffix, Symbol.for("marketlens.immutablePlot"), { value: suffix });
        straight.setData(suffix);
        if (straight.dataByIndex((base.length - 537) as import("lightweight-charts").Logical) !== null ||
            straight.dataByIndex((base.length - 541) as import("lightweight-charts").Logical) !== null ||
            !straight.dataByIndex(last as import("lightweight-charts").Logical)) {
          throw new Error("Short plot lost its gap or retained another market's data");
        }
        const plot = base.slice();
        Object.defineProperty(plot, Symbol.for("marketlens.immutablePlot"), { value: base });
        line.setData(plot);
        const first = line.dataByIndex(0 as import("lightweight-charts").Logical);
        if (first?.time !== base[0].time) throw new Error("Warm restore retained shifted indexes");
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
        histogram.setData([base[1], base[old], base[last]]);
        histogram.update({ ...base[old], value: 37 }, true);
        const sparsePoint = histogram.dataByIndex(old as import("lightweight-charts").Logical);
        if (!sparsePoint || !("value" in sparsePoint) || sparsePoint.value !== 37) {
          throw new Error("Historical write missed a sparse owner");
        }
        const extra = (base[last].time + 60) as import("lightweight-charts").UTCTimestamp;
        bars.update({ ...data[last], time: extra });
        line.update({ ...live, time: extra });
        views.push(deep.takeScreenshot().toDataURL());
        line.setData([]);
        if (deep.timeScale().timeToIndex(extra) !== base.length ||
            !histogram.dataByIndex(old as import("lightweight-charts").Logical)) {
          throw new Error("Removing a plot dropped another owner");
        }
        bars.pop(1);
        if (deep.timeScale().timeToIndex(extra, false) !== null) {
          throw new Error("Removed candle retained a time slot");
        }
        bars.update({ ...data[last], time: extra });
        views.push(deep.takeScreenshot().toDataURL());
        // Force an actual reindex of a cached dense prefix. When we come
        // back to this window, the old rows cannot be used at shifted indexes.
        line.setData(plot);
        histogram.setData([{ ...base[0], time: (base[0].time - 60) as import("lightweight-charts").UTCTimestamp }]);
        if (line.dataByIndex(1 as import("lightweight-charts").Logical)?.time !== base[0].time) {
          throw new Error("Prepending a plot did not shift the first line point");
        }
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
      // Paginate a window with both lazily indexed and already edited
      // columns. Check old values before publishing the next indicator batch.
      const paged = lib.createChart("chart", { width: 720, height: 400 });
      const candles = paged.addSeries(lib.CandlestickSeries);
      const dense = paged.addSeries(lib.LineSeries);
      const sparse = paged.addSeries(lib.HistogramSeries);
      const publishPage = (size: number) => {
        const data = ohlc.slice(-size);
        // A replacement with the same timestamp must never inherit an old OHLC tuple.
        if (size === 2900) data[size - 400] = { ...data[size - 400], close: 43 };
        Object.defineProperty(data, Symbol.for("marketlens.prependHistory"), { value: data });
        candles.setData(data);
      };
      // A cached 1m interval can be one minute behind on the first click.
      // Publish its last tick before the incoming plots finish loading.
      const warm = ohlc.slice(-900, -1);
      Object.defineProperty(warm, Symbol.for("marketlens.prependHistory"), { value: warm });
      candles.setData(warm);
      dense.setData(history.slice(-800, -1));
      candles.update({ ...ohlc[4999] });
      dense.update({ ...history[4999] });
      sparse.update({ ...history[4999] });
      dense.setData(history.slice(-800));
      sparse.setData([history[4200], { time: history[4330].time }, history[4500], history[4999]]);
      sparse.update({ ...history[4500], value: 31 }, true);
      dense.update({ ...history[4999], value: 29 });
      paged.timeScale().setVisibleLogicalRange({ from: 820, to: 905 });
      views.push(paged.takeScreenshot().toDataURL());
      for (const size of [1900, 2900, 3900, 4900, 5000]) {
        candles.update({ ...ohlc[4700], close: 41 }, true);
        publishPage(size);
        const at = (distance: number) => (size - distance) as import("lightweight-charts").Logical;
        for (const distance of [300, 400, 501, 1]) {
          const bar = candles.dataByIndex(at(distance));
          const expected = distance === 400 && size === 2900 ? 43 : ohlc[5000 - distance].close;
          if (!bar || !("close" in bar) || bar.close !== expected) throw new Error("Stale OHLC after prepend");
        }
        const corrected = sparse.dataByIndex(at(500));
        const live = dense.dataByIndex(at(1));
        if (dense.dataByIndex(at(800))?.time !== history[4200].time ||
            sparse.dataByIndex(at(670)) !== null ||
            !corrected || !("value" in corrected) || corrected.value !== 31 ||
            !live || !("value" in live) || live.value !== 29) {
          throw new Error("Pagination lost a plot, correction or whitespace gap");
        }
        paged.timeScale().setVisibleLogicalRange({ from: size - 850, to: size + 10 });
        views.push(paged.takeScreenshot().toDataURL());
      }
      sparse.setData([history[4450], history[4700]]);
      dense.setData(history.slice(-550));
      if (sparse.dataByIndex(4500 as import("lightweight-charts").Logical) ||
          dense.dataByIndex(4200 as import("lightweight-charts").Logical)) {
        throw new Error("Replacing a column retained an omitted time");
      }
      // Removing the candle owner exposes orphaned plot times.
      candles.setData([]);
      if (paged.timeScale().timeToIndex(history[4200].time, false) !== null ||
          paged.timeScale().timeToIndex(history[4450].time) !== 0) {
        throw new Error("Old plot owners survived removal of the candle window");
      }
      paged.timeScale().fitContent();
      views.push(paged.takeScreenshot().toDataURL());
      // A drawing locks both gestures then restores them. Only the paired
      // input-only patch can skip scheduling a chart repaint.
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      const raf = window.requestAnimationFrame;
      let lockPaints = 0;
      window.requestAnimationFrame = callback => {
        lockPaints++;
        return raf.call(window, callback);
      };
      try {
        const gesturesMatch = (enabled: boolean) => {
          const { handleScroll, handleScale } = paged.options();
          const drag = typeof handleScroll === "boolean" ? handleScroll : handleScroll.pressedMouseMove;
          const pinch = typeof handleScale === "boolean" ? handleScale : handleScale.pinch;
          return drag === enabled && pinch === enabled;
        };
        paged.applyOptions({ handleScroll: false, handleScale: false });
        if (!gesturesMatch(false)) {
          throw new Error("Locked gestures stayed enabled");
        }
        paged.applyOptions({ handleScroll: true, handleScale: true });
        if (!gesturesMatch(true)) {
          throw new Error("Restored gestures stayed disabled");
        }
      } finally {
        window.requestAnimationFrame = raf;
      }
      paged.applyOptions({ handleScroll: false, handleScale: false, grid: { vertLines: { visible: false } } });
      views.push(paged.takeScreenshot().toDataURL());
      paged.remove();
      return { snapshots, bitmap, views, batches, oldest, refreshes, resetPaints, lockPaints };
    }, name);
    const baseline = await run("stock");
    expect(baseline.snapshots[0].times).toEqual([null, 0, 1, 2, null, null]);
    const result = await run("optimized");
    expect(baseline.lockPaints).toBeGreaterThan(0);
    expect(result.lockPaints).toBe(0);
    expect(result.snapshots).toEqual(baseline.snapshots);
    expect(result.bitmap === baseline.bitmap, "rendered bars, per-point colors and time axis").toBe(true);
    expect(result.oldest).toEqual(baseline.oldest);
    expect(result.refreshes).toHaveLength(3);
    expect(result.resetPaints).toBe(1);
    expect(result.resetPaints).toBeLessThan(baseline.resetPaints);
    result.refreshes.forEach((refreshes, index) => {
      expect(refreshes).toBeGreaterThan(0);
      expect(refreshes).toBeLessThan(baseline.refreshes[index]);
    });
    result.batches.forEach((view, index) => {
      expect(view === baseline.batches[index], `indicator batch ${index}`).toBe(true);
    });
    result.views.forEach((view, index) => {
      expect(view === baseline.views[index], `history viewport ${index}`).toBe(true);
    });
  });
}

// Labels and marks ask for px over and under the prices. TradingView's price scale gives them at most
// 70% of the pane between its margins; the stock library leaves nothing for the bars of a low pane.
for (const mode of ["development", "production"]) {
  test(`room for labels leaves room for the bars (${mode})`, async ({ page }) => {
    const file = path.join(path.dirname(require.resolve("lightweight-charts/package.json")),
      "dist", `lightweight-charts.${mode}.mjs`);
    const stock = readFileSync(file, "utf8");
    const canvasDir = path.dirname(require.resolve("fancy-canvas"));
    await page.route("http://chart.test/**", async route => {
      const name = path.basename(new URL(route.request().url()).pathname);
      if (!name) return route.fulfill({ contentType: "text/html", body:
        '<script type="importmap">{"imports":{"fancy-canvas":"/index.mjs"}}</script><div id="chart"></div>' });
      const body = name === "stock" ? stock : name === "optimized" ? transform(stock) :
        readFileSync(path.join(canvasDir, name), "utf8");
      await route.fulfill({ contentType: "text/javascript", body });
    });
    await page.goto("http://chart.test/");
    const run = (name: string) => page.evaluate(async name => {
      const lib: typeof import("lightweight-charts") = await import("/" + name);
      const chart = lib.createChart("chart", { width: 720, height: 428, timeScale: { minimumHeight: 28 } });
      const series = chart.addSeries(lib.LineSeries);
      series.setData([{ time: "2026-01-01", value: 10 }, { time: "2026-01-02", value: 20 }]);
      series.priceScale().applyOptions({ scaleMargins: { top: 0.1, bottom: 0.2 } });
      let margins = { above: 0, below: 0 };
      series.attachPrimitive({ autoscaleInfo: () => ({ priceRange: { minValue: 10, maxValue: 20 }, margins }) });
      const places = [];
      for (const [above, below, height, invertScale] of [
        [20, 30, 400, false], [90, 60, 400, false], [90, 60, 200, false], [90, 60, 200, true], [90, 60, 400, false], [0, 0, 200, false],
      ] as const) {
        margins = { above, below };
        chart.resize(720, height + 28);
        series.priceScale().applyOptions({ invertScale });
        series.applyOptions({ title: `${places.length}` });
        chart.takeScreenshot();
        places.push([chart.panes()[0].getHeight(), series.priceToCoordinate(20)!, series.priceToCoordinate(10)!]);
      }
      chart.remove();
      return places;
    }, name);
    const expected = (limited: boolean) => [
      [400, 20, 30], [400, 90, 60], [200, 90, 60], [200, 90, 60], [400, 90, 60], [200, 0, 0],
    ].map(([height, above, below], index) => {
      const room = 0.7 * 0.7 * height;
      const share = limited ? Math.min(1, room / (above + below)) : 1;
      const high = 0.1 * height + above * share;
      const low = height - 1 - 0.2 * height - below * share;
      // An inverted scale keeps the room at the same side of the pane.
      return index === 3 ? [height, low, high] : [height, high, low];
    });
    for (const [name, limited] of [["stock", false], ["optimized", true]] as const) {
      const places = await run(name);
      expected(limited).forEach((place, index) =>
        place.forEach((value, part) => expect(places[index][part], `${name} ${index}:${part}`).toBeCloseTo(value, 6)));
    }
  });
}
