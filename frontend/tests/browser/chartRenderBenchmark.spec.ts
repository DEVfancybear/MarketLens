import { expect, test, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
// Type-only imports also bring in the window harness declarations.
import type { ChartProbeSnapshot as ProbeSnapshot } from "../../src/services/chartPerformanceProbe";
import type {} from "../../src/services/chartBenchmarkHarness";
import { fulfillIndicatorRuntimeCompute } from "./indicatorRuntimeRoute";

/**
 * Candle rendering benchmark (opt-in: CHART_RENDER_BENCHMARK=1).
 *
 * Measures the market-data -> pixels path on the dev fixture with five
 * indicators (2 overlay, 3 panes, answered by a local route) and ten trend
 * lines: forming-bar ticks, bar appends, pan/zoom frames and history prepends.
 * Prints one JSON report; CHART_RENDER_BENCHMARK_OUT also writes it to a file.
 * `compute` counts the indicator requests and bytes posted per phase.
 * Numbers come from the dev build (React dev mode): compare runs, not absolutes.
 */
const ENABLED = process.env.CHART_RENDER_BENCHMARK === "1";
const FIXTURE_SIZE = Number(process.env.CHART_RENDER_BENCHMARK_SIZE ?? "5000");
const FIXTURE_TAIL = Number(process.env.CHART_RENDER_BENCHMARK_TAIL ?? "2000");
const TICKS = 240;
// CHART_RENDER_BENCHMARK_NO_BATCH=1 answers the batch route 404 (an older
// backend), so the client falls back to one /compute request per indicator.
const NO_BATCH = process.env.CHART_RENDER_BENCHMARK_NO_BATCH === "1";

function sma(values: number[], period: number) {
  const out: number[] = [];
  let sum = 0;
  for (let index = 0; index < values.length; index += 1) {
    sum += values[index];
    if (index >= period) sum -= values[index - period];
    out.push(sum / Math.min(index + 1, period));
  }
  return out;
}

/** Indicator compute traffic since the last `take()`. */
function computeTraffic() {
  let counts = { requests: 0, batchRequests: 0, bodyBytes: 0 };
  return {
    record(url: string, bodyBytes: number) {
      counts.requests += 1;
      if (new URL(url).pathname.endsWith("/compute-batch")) counts.batchRequests += 1;
      counts.bodyBytes += bodyBytes;
    },
    take() {
      const taken = counts;
      counts = { requests: 0, batchRequests: 0, bodyBytes: 0 };
      return taken;
    },
  };
}

async function routeIndicators(page: Page, traffic: ReturnType<typeof computeTraffic>) {
  const definitions = [
    ["bench-sma-20", "Bench SMA 20", true],
    ["bench-sma-50", "Bench SMA 50", true],
    ["bench-osc-a", "Bench oscillator A", false],
    ["bench-osc-b", "Bench oscillator B", false],
    ["bench-osc-c", "Bench oscillator C", false],
  ] as const;
  await page.route("**/api/v1/indicator-runtime/**", async (route) => {
    const request = route.request();
    if (request.url().endsWith("/catalog")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          indicators: definitions.map(([type, name, overlay]) => ({
            type,
            name,
            overlay,
            inputs: [],
            styles: [],
            requiresHistoryContext: false,
            sourceAvailable: false,
          })),
          errors: [],
        }),
      });
      return;
    }
    if (NO_BATCH && new URL(request.url()).pathname.endsWith("/compute-batch")) {
      await route.fulfill({ status: 404, contentType: "text/plain", body: "Cannot POST" });
      return;
    }
    traffic.record(request.url(), request.postDataBuffer()?.length ?? 0);
    await fulfillIndicatorRuntimeCompute(route, (payload) => {
      const candles = payload.candles ?? [];
      const closes = candles.map((candle) => candle.close);
      const type = payload.indicatorType ?? "";
      const overlay = type.startsWith("bench-sma");
      const period = type === "bench-sma-50" ? 50 : 20;
      const average = sma(closes, period);
      const values = overlay
        ? average
        : closes.map((close, index) => 50 + (close - average[index]) * 20);
      return {
        result: {
          id: payload.indicatorId,
          series: [{
            key: `${payload.indicatorId}:value`,
            color: overlay ? "#818cf8" : "#f59e0b",
            type: "line",
            precision: 2,
            data: candles.map((candle, index) => ({ time: candle.time, value: values[index] })),
          }],
        },
        errors: [],
      };
    });
  });
}

async function probe(page: Page) {
  return page.evaluate(() => window.__chartPerformanceProbe!.snapshot());
}

async function resetProbe(page: Page) {
  await page.evaluate(() => window.__chartPerformanceProbe!.reset());
}

function summary(snapshot: ProbeSnapshot, frames: number[]) {
  const sorted = [...frames].sort((a, b) => a - b);
  const pick = (ratio: number) =>
    sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * ratio) - 1))] ?? 0;
  const counter = (name: string) => snapshot.counters[name] ?? 0;
  const metric = (name: string) => snapshot.metrics[name];
  const total = (name: string) => Number((metric(name)?.totalMs ?? 0).toFixed(2));
  return {
    frames: {
      count: frames.length,
      p50: Number(pick(0.5).toFixed(2)),
      p95: Number(pick(0.95).toFixed(2)),
      max: Number(pick(1).toFixed(2)),
      over16_7: frames.filter((frame) => frame > 16.7).length,
      over33_4: frames.filter((frame) => frame > 33.4).length,
    },
    renders: {
      priceChart: counter("react.PriceChart.renders"),
      drawingLayer: counter("react.DrawingLayer.renders"),
      chartAreaCommits: counter("react.ChartArea.update.commits"),
      reactCommitMs: total("react.commit"),
    },
    writes: {
      candleSetData: counter("series.candle.setData.calls"),
      candleUpdate: counter("series.candle.update.calls"),
      indicatorSetData: counter("series.indicator.setData.calls"),
      indicatorSetDataPoints: counter("series.indicator.setData.points"),
      indicatorUpdate: counter("series.indicator.update.calls"),
      indicatorSkipped: counter("series.indicator.skipped"),
    },
    costMs: {
      candleSetData: total("series.candle.setData"),
      candleUpdate: total("series.candle.update"),
      candleProjection: total("candle.projection"),
      indicatorProjection: total("indicator.projection"),
      indicatorSetData: total("series.indicator.setData"),
      longTasks: total("main.long-task"),
      longTaskCount: metric("main.long-task")?.count ?? 0,
    },
  };
}

/** Runs `step(i)` once per animation frame and returns the frame intervals. */
async function perFrame(page: Page, count: number, step: string) {
  return page.evaluate(async ({ count, step }) => {
    const run = new Function("i", step) as (i: number) => void;
    const frames: number[] = [];
    let previous = await new Promise<number>((resolve) => requestAnimationFrame(resolve));
    for (let index = 0; index < count; index += 1) {
      run(index);
      const now = await new Promise<number>((resolve) => requestAnimationFrame(resolve));
      frames.push(now - previous);
      previous = now;
    }
    // Let trailing effects (indicator responses, deferred writes) land.
    await new Promise((resolve) => setTimeout(resolve, 600));
    return frames;
  }, { count, step });
}

/** CHART_RENDER_BENCHMARK_PROFILE=<dir> also saves a V8 CPU profile per phase. */
async function profiled<T>(page: Page, name: string, run: () => Promise<T>): Promise<T> {
  const dir = process.env.CHART_RENDER_BENCHMARK_PROFILE;
  if (!dir) return run();
  const session = await page.context().newCDPSession(page);
  await session.send("Profiler.enable");
  await session.send("Profiler.setSamplingInterval", { interval: 200 });
  await session.send("Profiler.start");
  const result = await run();
  const { profile } = await session.send("Profiler.stop");
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}/${name}.cpuprofile`, JSON.stringify(profile));
  await session.detach();
  return result;
}

test.skip(!ENABLED, "set CHART_RENDER_BENCHMARK=1 to run the candle rendering benchmark");

test("candle rendering benchmark", async ({ page }) => {
  test.setTimeout(240_000);
  await page.route("**/api/push/**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
  const traffic = computeTraffic();
  await routeIndicators(page, traffic);
  await page.addInitScript(() => window.localStorage.setItem("chartPerf", "1"));
  await page.goto(
    `/?chartFixture=${FIXTURE_SIZE}&chartFixtureTail=${FIXTURE_TAIL}&chartBenchmarkProfile=phase2`,
    { waitUntil: "domcontentloaded", timeout: 90_000 },
  );
  await page.waitForFunction(() =>
    window.__chartInteractionTest?.snapshot().paneMetrics.paneCount === 4 &&
    Boolean(window.__drawingInteractionTest && window.__chartPerformanceProbe),
  undefined, { timeout: 60_000 });
  await page.evaluate(() => window.__drawingInteractionTest?.clear());
  await expect.poll(async () =>
    (await page.evaluate(() => window.__chartInteractionTest!.snapshot().paneSeriesPointCounts))
      .flat().every((count) => count > 0),
  { timeout: 30_000 }).toBe(true);

  // Ten trend lines across the visible pane.
  const pane = (await page.evaluate(() => window.__chartInteractionTest!.snapshot())).paneBoxes[0];
  for (let index = 0; index < 10; index += 1) {
    await page.getByRole("button", { name: "More tools: Trend line", exact: true }).click();
    await page.getByRole("button", { name: /^Trendline\b/ }).click();
    await page.mouse.click(pane.x + pane.width * (0.1 + index * 0.06), pane.y + pane.height * 0.3);
    await page.mouse.click(pane.x + pane.width * (0.2 + index * 0.06), pane.y + pane.height * 0.7);
  }
  await expect.poll(async () =>
    page.evaluate(() => window.__drawingInteractionTest!.snapshot().drawings.length)).toBe(10);
  await page.mouse.move(pane.x + pane.width + 200, pane.y - 60);
  await page.waitForTimeout(1_000);

  const report: Record<string, unknown> = {
    fixture: { size: FIXTURE_SIZE, tail: FIXTURE_TAIL, indicators: 5, drawings: 10 },
  };

  // 1. Forming-bar ticks, one per frame (a fast MT5 tick stream).
  await resetProbe(page);
  traffic.take();
  const tickFrames = await profiled(page, "ticks", () => perFrame(page, TICKS, `
    const base = 110 + Math.sin(i / 7) * 0.4;
    window.dispatchEvent(new CustomEvent("chart-benchmark-tick", { detail: { close: base } }));
  `));
  report.ticks = { count: TICKS, ...summary(await probe(page), tickFrames), compute: traffic.take() };

  // 2. Bar appends (the next bar opens), one per frame.
  await page.evaluate((count) => {
    window.dispatchEvent(new CustomEvent("chart-benchmark-replay", { detail: { count } }));
  }, FIXTURE_SIZE - 60);
  await page.waitForTimeout(1_000);
  await resetProbe(page);
  traffic.take();
  const appendFrames = await perFrame(page, 60, `
    window.dispatchEvent(new CustomEvent("chart-benchmark-replay", { detail: { count: ${FIXTURE_SIZE} - 60 + i + 1 } }));
  `);
  report.appends = { count: 60, ...summary(await probe(page), appendFrames), compute: traffic.take() };

  // 3. Pan and zoom through the viewport controller, one write per frame.
  await resetProbe(page);
  const pan = await profiled(page, "pan", () => page.evaluate(async () => {
    const frames: number[] = [];
    let previous = performance.now();
    let sampling = true;
    const sample = (now: number) => {
      frames.push(now - previous);
      previous = now;
      if (sampling) requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
    await window.__chartBenchmark!.run({ panFrames: 240, zoomFrames: 120, replayBars: 0 });
    sampling = false;
    await new Promise((resolve) => setTimeout(resolve, 600));
    return frames.slice(1);
  }));
  report.panZoom = summary(await probe(page), pan);

  // 4. History prepends of 500 bars (pure prepend: newest bar unchanged).
  await resetProbe(page);
  const prependFrames = await profiled(page, "prepends", () => perFrame(page, 3, `
    window.dispatchEvent(new CustomEvent("chart-benchmark-prepend", { detail: { count: 500 } }));
  `));
  report.prepends = { count: 3, ...summary(await probe(page), prependFrames) };

  const json = JSON.stringify(report, null, 2);
  console.log(`CHART_RENDER_BENCHMARK ${json}`);
  const out = process.env.CHART_RENDER_BENCHMARK_OUT;
  if (out) {
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, json);
  }
});
