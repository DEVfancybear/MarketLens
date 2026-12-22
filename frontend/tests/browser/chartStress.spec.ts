import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test, type CDPSession, type Page } from "@playwright/test";
import { drawingFixture } from "../../src/components/chart/drawing/testing/toolFixtures";
import { encodeDrawingList } from "../../src/components/chart/drawing/persistence/drawingCodec";
import type { Drawing } from "../../src/types/drawing";
import { DRAWING_TOOL_MANIFEST } from "../../src/types/drawingToolManifest";

/**
 * Stress run: every persistent drawing tool on every symbol, all eight built-in
 * indicators, then input faster than the chart can settle. Real market data, guest session.
 *
 * CHART_SWITCH_BENCHMARK=build|live  which app to measure (build: PLAYWRIGHT_PORT, default 3000)
 * CHART_STRESS_CPU=4                 CPU throttling, to stand in for a slower computer
 * CHART_STRESS_PHASES=ranges,mixed   run only these phases
 * CHART_STRESS_PROFILE=<dir>         save a V8 profile per phase (its frame times are not comparable)
 */
const target = process.env.CHART_SWITCH_BENCHMARK;
const cpu = Number(process.env.CHART_STRESS_CPU ?? "1");
const only = process.env.CHART_STRESS_PHASES?.split(",");
const profileDir = process.env.CHART_STRESS_PROFILE;
const api = target === "live" ? "https://api.tradingterminal.io.vn" : "";
const symbols = ["EURUSDm", "USDJPYm", "AUDJPYm"];
const COPIES = Number(process.env.CHART_STRESS_COPIES ?? "1");

interface Bar { time: number; open: number; high: number; low: number; close: number; volume: number }

/** One drawing per persistent tool (times COPIES), spread over the bars on screen. */
function everyTool(symbol: string, bars: Bar[]): Drawing[] {
  const recent = bars.slice(-150);
  const high = Math.max(...recent.map((bar) => bar.high));
  const low = Math.min(...recent.map((bar) => bar.low));
  const tools = DRAWING_TOOL_MANIFEST.filter((entry) => entry.persistent);
  const drawings: Drawing[] = [];
  for (let copy = 0; copy < COPIES; copy++) {
    tools.forEach((entry, index) => {
      const fixture = drawingFixture(entry.id, {
        minPoints: entry.minPoints,
        maxPoints: entry.maxPoints,
        continuous: entry.creationMode === "pointer-continuous",
        freeform: entry.creationMode === "click-freeform",
      });
      const shift = (index * 7 + copy * 3) % 90;
      const lift = ((index * 13 + copy * 5) % 40) / 100;
      // Fixture times run from 120 to 680 and prices from 80 to 180.
      const place = (time: number) => recent[Math.min(recent.length - 1, Math.round((time - 120) / 560 * 55) + shift)].time;
      const price = (value: number) => low + (high - low) * ((value - 80) / 100 * 0.55 + lift);
      drawings.push({
        ...fixture,
        id: `stress-${symbol}-${entry.id}-${copy}`,
        points: fixture.points.map((point) => ({ ...point, time: place(point.time), price: price(point.price) })),
        ...(fixture.dataSnapshot ? { dataSnapshot: {
          ...fixture.dataSnapshot, symbol, capturedAt: Date.now(), samples: recent.slice(-60),
        } } : {}),
      } as Drawing);
    });
  }
  return encodeDrawingList(drawings);
}

function quantile(values: number[], q: number) {
  const sorted = [...values].sort((a, b) => a - b);
  return Number((sorted[Math.max(0, Math.ceil(sorted.length * q) - 1)] ?? 0).toFixed(1));
}

class StressChart {
  private cdp!: CDPSession;
  constructor(readonly page: Page) {}

  button(name: string) { return this.page.getByRole("button", { name, exact: true }); }
  row(symbol: string) { return this.page.getByRole("listitem", { name: new RegExp("^" + symbol + " ·") }); }
  range(id: string) { return this.page.locator(`[data-name="date-range-tab-${id}"]`); }

  async open() {
    const { page } = this;
    this.cdp = await page.context().newCDPSession(page);
    await page.goto(target === "live" ? "https://tradingterminal.io.vn/" : "/");
    await expect(page.getByTestId("current-price-marker")).toBeVisible({ timeout: 30_000 });
    const seeds: Record<string, Drawing[]> = {};
    for (const symbol of symbols) {
      const response = await page.request.get(`${api}/api/v1/mt5/history?symbol=${symbol}&timeframe=15m&limit=300`);
      const { candles } = await response.json() as { candles: Bar[] };
      seeds[symbol.toUpperCase()] = everyTool(symbol.toUpperCase(), candles);
    }
    await page.evaluate((entries) => {
      for (const [symbol, drawings] of Object.entries(entries)) {
        localStorage.setItem(`drawings:${symbol}`, JSON.stringify(drawings));
      }
    }, seeds);
    await page.reload();
    await expect(page.getByTestId("current-price-marker")).toBeVisible({ timeout: 30_000 });
    for (const symbol of symbols) {
      if (await this.row(symbol).count()) continue;
      await this.button("Add symbol").click();
      await page.getByRole("textbox", { name: "Search symbol" }).fill(symbol);
      await page.getByRole("option").filter({ hasText: symbol }).first().click();
      await expect(this.row(symbol)).toBeVisible();
    }
    for (let index = 0; index < 8; index++) {
      await this.button("Indicators").click();
      await expect(this.button("Built-in")).toHaveCount(8);
      await this.button("Built-in").nth(index).click();
      await expect(this.button("Hide indicator")).toHaveCount(index + 1);
    }
    // Visit each symbol once, then go to the phase start.
    for (const symbol of [symbols[1], symbols[2], symbols[0]]) await this.settle(symbol, "15");
    await this.button("Object tree").click();
    const tools = DRAWING_TOOL_MANIFEST.filter((entry) => entry.persistent).length * COPIES;
    await expect(page.locator("[data-object-tree] [data-object-id]")).toHaveCount(tools);
    await this.button("Watchlist, details and news").click();
    await page.screenshot({ path: test.info().outputPath("stress.png") });
    if (cpu > 1) await this.cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu });
    return tools;
  }

  async settle(symbol: string, interval: string) {
    const { page } = this;
    await this.row(symbol).click();
    if (interval === "15") await this.button("15m").click();
    await expect(page.getByTestId("current-price-marker"))
      .toHaveAttribute("data-symbol", new RegExp(symbol + "$", "i"), { timeout: 20_000 });
    await expect(page.locator(".chart-hud").getByText(interval, { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => page.locator("[data-indicator-status-value]").count(), { timeout: 20_000 })
      .toBeGreaterThanOrEqual(8);
    await page.waitForTimeout(500);
  }

  /** Records frame gaps, long animation frames and input delay while `run` drives the page. */
  async measure(phase: string, run: () => Promise<void>) {
    if (only && !only.includes(phase)) return;
    const { page } = this;
    const observer = await page.evaluateHandle(() => {
      const gaps: { at: number; ms: number }[] = [];
      const loafs: { at: number; ms: number; script: number; render: number; layout: number; invokers: string[] }[] = [];
      const inputs: number[] = [];
      const origin = performance.now();
      type Frame = PerformanceEntry & {
        renderStart: number;
        styleAndLayoutStart: number;
        scripts: (PerformanceEntry & { invoker: string; sourceFunctionName: string; forcedStyleAndLayoutDuration: number })[];
      };
      const collect = (entries: PerformanceEntry[]) => {
        for (const entry of entries as Frame[]) {
          loafs.push({
            at: Math.round(entry.startTime - origin),
            ms: Math.round(entry.duration),
            script: Math.round(entry.scripts.reduce((sum, script) => sum + script.duration, 0)),
            render: Math.round(entry.renderStart ? entry.startTime + entry.duration - entry.renderStart : 0),
            layout: Math.round(entry.scripts.reduce((sum, script) => sum + script.forcedStyleAndLayoutDuration, 0)),
            invokers: entry.scripts.filter((script) => script.duration >= 8)
              .map((script) => `${script.invoker}:${Math.round(script.duration)}`),
          });
        }
      };
      const loaf = new PerformanceObserver((list) => collect(list.getEntries()));
      loaf.observe({ type: "long-animation-frame" });
      const events = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.startTime >= origin && ["click", "pointerdown", "wheel", "keydown"].includes(entry.name)) inputs.push(entry.duration);
        }
      });
      events.observe({ type: "event", durationThreshold: 16 } as PerformanceObserverInit);
      let last = 0;
      let frame = requestAnimationFrame(function sample(now) {
        if (last) gaps.push({ at: Math.round(now - origin), ms: now - last });
        last = now;
        frame = requestAnimationFrame(sample);
      });
      return () => {
        cancelAnimationFrame(frame);
        collect(loaf.takeRecords());
        loaf.disconnect();
        events.disconnect();
        return { gaps, loafs: loafs.filter((item) => item.at >= 0), inputs };
      };
    });
    if (profileDir) {
      await this.cdp.send("Profiler.enable");
      await this.cdp.send("Profiler.setSamplingInterval", { interval: 250 });
      await this.cdp.send("Profiler.start");
    }
    await run();
    if (profileDir) {
      const { profile } = await this.cdp.send("Profiler.stop");
      mkdirSync(profileDir, { recursive: true });
      writeFileSync(`${profileDir}/${phase}.cpuprofile`, JSON.stringify(profile));
    }
    const { gaps, loafs, inputs } = await observer.evaluate((stop) => stop());
    await observer.dispose();
    const frames = gaps.map((gap) => gap.ms);
    console.log(JSON.stringify({
      phase, target, cpu, profiled: Boolean(profileDir),
      frames: frames.length, p50: quantile(frames, 0.5), p95: quantile(frames, 0.95), p99: quantile(frames, 0.99), max: quantile(frames, 1),
      over33: frames.filter((ms) => ms > 34).length,
      over50: frames.filter((ms) => ms > 51).length,
      over100: frames.filter((ms) => ms > 101).length,
      // Time the page could not follow the 60 Hz display.
      lostMs: Math.round(frames.reduce((sum, ms) => sum + Math.max(0, ms - 17), 0)),
      // Headless Edge reports up to 1 s for clicks that only repaint a range
      // button; a screencast shows them painted at once (2026-12-22). Trust the
      // frame gaps, and compare these two only within one phase.
      inputP95: quantile(inputs, 0.95), inputMax: quantile(inputs, 1),
      worst: [...loafs].sort((a, b) => b.ms - a.ms).slice(0, 6),
    }));
  }

  /** Clicks fixed screen positions at a fixed cadence, without waiting for the page. */
  async clicks(boxes: ({ x: number; y: number; width: number; height: number } | null)[], cadence: number) {
    const start = Date.now();
    for (const [index, box] of boxes.entries()) {
      const wait = start + index * cadence - Date.now();
      if (wait > 0) await this.page.waitForTimeout(wait);
      await this.page.mouse.click(box!.x + Math.min(box!.width / 2, 60), box!.y + box!.height / 2);
    }
  }

  /** Click to the first frame that shows the pick whole (interval, symbol, candles, indicator values). */
  async latency(phase: string, picks: { name: string; symbol: string; interval: string; click: () => Promise<void> }[]) {
    if (only && !only.includes(phase)) return;
    const results: Record<string, number> = {};
    for (const pick of picks) {
      const shown = await this.page.evaluateHandle(({ symbol, interval }) => {
        let pressed = 0;
        const press = () => { pressed = performance.now(); };
        document.addEventListener("pointerdown", press, { capture: true, once: true });
        return { done: new Promise<number>((resolve) => {
          const sample = () => {
            const marker = document.querySelector("[data-testid=current-price-marker]");
            if (pressed && marker?.getAttribute("data-symbol")?.toLowerCase().endsWith(symbol.toLowerCase()) &&
              document.querySelector(".chart-hud")?.textContent?.split("·")[1]?.trim() === interval &&
              document.querySelectorAll("[data-indicator-status-value]").length >= 8 &&
              !document.querySelector(".chart-range-button[aria-busy=true]")) {
              resolve(performance.now() - pressed);
            } else if (pressed && performance.now() - pressed > 15_000) resolve(-1);
            else requestAnimationFrame(sample);
          };
          requestAnimationFrame(sample);
        }) };
      }, { symbol: pick.symbol, interval: pick.interval });
      await pick.click();
      results[pick.name] = Math.round(await shown.evaluate((state) => state.done));
      await shown.dispose();
      await this.page.waitForTimeout(250);
    }
    const values = Object.values(results);
    console.log(JSON.stringify({ phase, target, cpu, p50: quantile(values, 0.5), max: quantile(values, 1), results }));
  }

  async idle(ms = 1_200) { await this.page.waitForTimeout(ms); }
}

test.skip(target !== "build" && target !== "live", "Opt-in stress run on the public market data");

test("fast input with every drawing tool and all built-in indicators", async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("response", (response) => {
    if (!response.ok() && response.url().includes("/api/")) {
      console.warn("API", response.status(), new URL(response.url()).pathname);
    }
  });
  page.on("requestfailed", (request) => {
    if (request.failure()?.errorText !== "net::ERR_ABORTED") {
      console.warn("Failed", request.failure()?.errorText, new URL(request.url()).pathname);
    }
  });
  const chart = new StressChart(page);
  const tools = await chart.open();
  console.log(JSON.stringify({ tools, symbols: symbols.length, indicators: 8, cpu }));
  const repeat = <T,>(items: T[], times: number) => Array.from({ length: times }, () => items).flat();

  const intervals = await Promise.all(["1m", "5m", "15m"].map((name) => chart.button(name).boundingBox()));
  const rows = await Promise.all([1, 2, 0].map((index) => chart.row(symbols[index]).boundingBox()));
  const rangeIds = ["1D", "5D", "1M", "3M", "6M", "YTD", "1Y", "5Y", "All"];
  const ranges = await Promise.all(rangeIds.map((id) => chart.range(id).boundingBox()));

  const shown: Record<string, string> = {
    "1D": "1", "5D": "5", "1M": "30", "3M": "1h", "6M": "2h", YTD: "1D", "1Y": "1D", "5Y": "1W", All: "1M",
  };
  const rangePicks = (symbol: string) => ["All", "5Y", "1Y", "YTD", "6M", "3M", "1M", "5D", "1D"]
    .map((id) => ({ name: id, symbol, interval: shown[id], click: () => chart.range(id).click() }));
  // First visit reads history from the server; the second has it in memory.
  await chart.latency("latency-ranges-cold", rangePicks(symbols[0]));
  await chart.latency("latency-ranges-warm", rangePicks(symbols[0]));
  await chart.latency("latency-symbols", [1, 2, 0, 1, 2, 0].map((index, pick) => ({
    name: symbols[index] + (pick < 3 ? " cold" : " warm"), symbol: symbols[index], interval: "1",
    click: () => chart.row(symbols[index]).click(),
  })));
  // First pick of a symbol after looking at the chart for a moment.
  await chart.button("5m").click();
  await chart.idle(5_000);
  await chart.latency("latency-symbols-rested", [1, 2].map((index) => ({
    name: symbols[index], symbol: symbols[index], interval: "5", click: () => chart.row(symbols[index]).click(),
  })));
  await chart.settle(symbols[0], "15");

  // Steady pace (each change is shown), then faster than the chart can follow.
  await chart.measure("intervals", async () => {
    await chart.clicks(repeat(intervals, 4), 350);
    await chart.clicks(repeat(intervals, 4), 90);
    await chart.idle();
  });
  await chart.measure("symbols", async () => {
    await chart.clicks(repeat(rows, 4), 350);
    await chart.clicks(repeat(rows, 4), 90);
    await chart.idle();
  });
  await chart.measure("ranges-cold", async () => {
    await chart.clicks(ranges, 700);
    await chart.idle(2_500);
  });
  await chart.measure("ranges", async () => {
    await chart.clicks([...ranges].reverse(), 350);
    await chart.clicks([...ranges, ...[...ranges].reverse()], 90);
    await chart.idle();
  });
  await chart.measure("mixed", async () => {
    const [m1, m5, m15] = intervals;
    const all = ranges[8], y5 = ranges[7], y1 = ranges[6], d1 = ranges[0];
    await chart.clicks([all, rows[0], y1, m5, rows[1], y5, m15, all, rows[2], d1, m1, y1, rows[0], m15, rows[2]], 220);
    await chart.idle(2_000);
  });
  await chart.settle(symbols[0], "15");
  await chart.measure("pan-zoom", async () => {
    const box = (await page.locator("[data-testid=price-chart-root] tr").first().boundingBox())!;
    const y = box.y + box.height * 0.93;
    for (let i = 0; i < 2; i++) {
      await page.mouse.move(box.x + box.width * 0.3, y);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.7, y, { steps: 40 });
      await page.mouse.move(box.x + box.width * 0.3, y, { steps: 40 });
      await page.mouse.up();
      for (let step = 0; step < 24; step++) await page.mouse.wheel(0, step < 12 ? 120 : -120);
    }
    await chart.idle(500);
  });
  await chart.measure("hover", async () => {
    const box = (await page.locator("[data-testid=price-chart-root] tr").first().boundingBox())!;
    for (const height of [0.3, 0.5, 0.7]) {
      await page.mouse.move(box.x + box.width * 0.15, box.y + box.height * height);
      await page.mouse.move(box.x + box.width * 0.9, box.y + box.height * (height + 0.1), { steps: 60 });
    }
  });
  expect(errors).toEqual([]);
});
