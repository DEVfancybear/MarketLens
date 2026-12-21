import { expect, test, type Page } from "@playwright/test";
import type {} from "../../src/services/chartPerformanceProbe";

// Opt in with CHART_SWITCH_BENCHMARK=local (dev server with live upstream),
// =build (after next build) or =live (deployed app). Fresh guest, real data.
const target = process.env.CHART_SWITCH_BENCHMARK;
const symbols = ["EURUSDm", "USDJPYm", "AUDJPYm"];
const count = 40;
const burst = process.env.CHART_SWITCH_BURST === "1";

function stats(data: number[]) {
  const sorted = data.slice().sort((a, b) => a - b);
  const p = (q: number) => Number(sorted[Math.ceil(sorted.length * q) - 1]?.toFixed(1));
  return { count: data.length, p50: p(0.5), p95: p(0.95), max: p(1) };
}

function frameStats(frames: number[]) {
  return {
    frameMs: stats(frames),
    fps: Math.round(1000 * frames.length / frames.reduce((a, b) => a + b, 0)),
    over33ms: frames.filter(n => n > 33.4).length,
    over100ms: frames.filter(n => n >= 99.9).length,
  };
}

class SwitchChart {
  constructor(readonly page: Page) {}

  button(name: string) {
    return this.page.getByRole("button", { name, exact: true });
  }

  row(symbol: string) {
    return this.page.getByRole("listitem", { name: new RegExp("^" + symbol + " ·") });
  }

  async setup() {
    await this.page.goto(target === "live" ? "https://tradingterminal.io.vn/" : target === "build" ? "/" : "/?chartPerf=1");
    await expect(this.page.getByTestId("current-price-marker")).toBeVisible({ timeout: 30000 });
    await this.button("15m").click();
    for (const symbol of symbols) {
      await this.button("Add symbol").click();
      await this.page.getByRole("textbox", { name: "Search symbol" }).fill(symbol);
      await this.page.getByRole("option").filter({ hasText: symbol }).first().click();
      await expect(this.row(symbol)).toBeVisible();
    }
    await this.row(symbols[0]).click();
    const adding = await this.page.evaluateHandle(() => {
      const frames: number[] = [];
      let last = 0;
      function sample(now: number) {
        if (last) frames.push(now - last);
        last = now;
        frame = requestAnimationFrame(sample);
      }
      let frame = requestAnimationFrame(sample);
      return () => {
        cancelAnimationFrame(frame);
        return frames;
      };
    });
    for (let index = 0; index < 8; index++) {
      await this.button("Indicators").click();
      const builtins = this.button("Built-in");
      await expect(builtins).toHaveCount(8);
      await builtins.nth(index).click();
      await expect(this.button("Hide indicator")).toHaveCount(index + 1);
    }
    await this.ready(symbols[0], "15");
    // The dashboard can first paint after the last legend appears. Include
    // the following frames so a GPU stall on closing the dialog is counted.
    const frames = await adding.evaluate(async stop => {
      for (let i = 0; i < 16; i++) await new Promise(requestAnimationFrame);
      return stop();
    });
    await adding.dispose();
    console.log(JSON.stringify({ phase: "add8", target, ...frameStats(frames) }));
    expect(frames.length).toBeGreaterThan(0);
  }

  async ready(symbol: string, minutes: string) {
    await expect(this.page.getByTestId("current-price-marker")).toHaveAttribute(
      "data-symbol", new RegExp(symbol + "$", "i"), { timeout: 15000 },
    );
    await expect(this.page.locator(".chart-hud").getByText(minutes, { exact: true })).toBeVisible();
    await expect(this.button("Hide indicator")).toHaveCount(8);
    await expect(this.page.locator("[data-indicator-pane-legend]")).toHaveCount(3);
    await expect.poll(() => this.page.locator("[data-indicator-status-value]").count(),
      { timeout: 15000 }).toBeGreaterThanOrEqual(8);
  }

  async checkDrawings(expected = count) {
    await this.button("Object tree").click();
    const rows = this.page.locator("[data-object-tree] [data-object-id]");
    await expect(rows).toHaveCount(expected);
    await expect(rows.first().locator("button")).toHaveCount(7);
    await rows.last().scrollIntoViewIfNeeded();
    await expect(rows.last().locator("button")).toHaveCount(7);
    await this.button("Watchlist, details and news").click();
  }

  async draw(tool = "Trendline", expected = count) {
    const keep = this.button("Keep drawing");
    if (await keep.getAttribute("aria-pressed") !== "true") await keep.click();
    await this.button(tool).click();
    const box = (await this.page.locator("[data-testid=price-chart-root] tr").first().boundingBox())!;
    for (let i = 0; i < count; i++) {
      const x = box.x + box.width * (0.39 + (i % 10) * 0.035);
      const y = box.y + box.height * (0.29 + Math.floor(i / 10) * 0.16);
      await this.page.mouse.click(x, y);
      await this.page.mouse.click(x + 66, y + 32);
    }
    await this.page.keyboard.press("Escape");
    await this.checkDrawings(expected);
  }

  observeFrames(pagination = false) {
    return this.page.evaluateHandle(trackBatches => {
      window.__chartPerformanceProbe?.reset();
      const begin = performance.now();
      const batches: {
        start: number; total: number; firstByte: number | null; download: number | null;
        bytes: number | null; server: number | null;
      }[] = [];
      const collectBatches = (entries: PerformanceEntry[]) => {
        for (const e of entries as PerformanceResourceTiming[]) {
          if (e.startTime < begin || !e.name.includes("/indicator-runtime/compute-batch")) continue;
          // Resource Timing can hide cross-origin phases. Never report a hidden duration as zero.
          batches.push({
            start: Math.round(e.startTime - begin), total: Math.round(e.duration),
            firstByte: e.responseStart ? Math.round(e.responseStart - e.startTime) : null,
            download: e.responseStart ? Math.round(e.responseEnd - e.responseStart) : null,
            bytes: e.encodedBodySize || null,
            server: e.serverTiming?.find(t => t.name === "total")?.duration ?? null,
          });
        }
      };
      const resources = trackBatches ? new PerformanceObserver(list => collectBatches(list.getEntries())) : null;
      resources?.observe({ type: "resource" });
      const frames: number[] = [];
      const switchPeaks: number[] = [];
      const delays: number[] = [];
      const gaps: number[] = [];
      const picks: number[] = [];
      const slowFrames: {
        duration: number; beforeRender: number; render: number; scripts: number; blocking: number;
        pick: number; startFromPressMs: number | null;
        tasks: { invoker: string; start: number; duration: number; layout: number }[];
      }[] = [];
      const collect = (entries: PerformanceEntry[]) => {
        for (const entry of entries) {
          const frame = entry as PerformanceEntry & {
            renderStart: number; blockingDuration: number;
            scripts: (PerformanceEntry & { invoker: string; forcedStyleAndLayoutDuration: number })[];
          };
          const beforeRender = frame.renderStart ? frame.renderStart - frame.startTime : frame.duration;
          // Observer delivery can lag behind the next input. Attribute by
          // the frame's actual time window, not the most recent click.
          let pick = picks.length;
          while (pick && picks[pick - 1] >= frame.startTime + frame.duration) pick--;
          slowFrames.push({
            pick,
            startFromPressMs: pick ? Math.round(frame.startTime - picks[pick - 1]) : null,
            tasks: frame.scripts.map(script => ({
              invoker: script.invoker,
              start: Math.round(script.startTime - frame.startTime),
              duration: Math.round(script.duration),
              layout: Math.round(script.forcedStyleAndLayoutDuration),
            })),
            duration: Math.round(frame.duration),
            beforeRender: Math.round(beforeRender),
            render: Math.round(frame.duration - beforeRender),
            scripts: Math.round(frame.scripts.reduce((sum, script) => sum + script.duration, 0)),
            blocking: Math.round(frame.blockingDuration),
          });
        }
      };
      const longFrames = new PerformanceObserver(list => collect(list.getEntries()));
      if (PerformanceObserver.supportedEntryTypes.includes("long-animation-frame")) {
        longFrames.observe({ type: "long-animation-frame" });
      }
      let last = 0, pressed = 0, frame = 0;
      const hud = () => document.querySelector(".chart-hud > div")?.textContent;
      let previous = hud();
      const start = () => {
        const now = performance.now();
        picks.push(now);
        if (pressed) gaps.push(now - pressed);
        pressed = now;
        switchPeaks.push(0);
      };
      const sample = (now: number) => {
        if (last) frames.push(now - last);
        if (last && pressed) {
          const i = switchPeaks.length - 1;
          switchPeaks[i] = Math.max(switchPeaks[i], Math.round(now - last));
        }
        last = now;
        const current = hud();
        if (current && current !== previous && pressed) {
          delays.push(performance.now() - pressed);
          previous = current;
        }
        frame = requestAnimationFrame(sample);
      };
      frame = requestAnimationFrame(sample);
      document.addEventListener("pointerdown", start, true);
      return () => {
        cancelAnimationFrame(frame);
        if (resources) {
          collectBatches(resources.takeRecords());
          resources.disconnect();
        }
        collect(longFrames.takeRecords());
        longFrames.disconnect();
        document.removeEventListener("pointerdown", start, true);
        const probe = window.__chartPerformanceProbe?.snapshot();
        return { frames, delays, gaps, slowFrames, switchPeaks, batches: trackBatches ? batches : undefined,
          renders: probe && Object.fromEntries(
          Object.entries(probe.counters).filter(([key]) => key.startsWith("react.") ||
            key.startsWith("series.indicator.") || key.endsWith(".calls")),
        ), reactMs: probe?.metrics["react.commit"]?.totalMs };
      };
    }, pagination);
  }

  async measure(choices: string[], symbol: string, minutes: string, expected = count) {
    const { page } = this;
    const observer = await this.observeFrames();
    for (const choice of choices) {
      await (/^\d/.test(choice) ? this.button(choice) : this.row(choice)).click();
      // Deep history starts cold. A later pick supersedes a pending window,
      // so sample each actual transition before selecting the next one.
      if (expected > count) {
        await page.locator(".chart-hud").getByText(choice.slice(0, -1), { exact: true }).waitFor({ timeout: 5000 });
      } else if (!burst) await page.waitForTimeout(150); // Input cadence, never used to infer readiness.
    }
    await this.ready(symbol, minutes);
    await page.evaluate(() => new Promise<void>(resolve =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    const { frames, delays, gaps, ...probe } = await observer.evaluate(stop => stop());
    await observer.dispose();
    console.log(JSON.stringify({ target, burst, choices, ...frameStats(frames),
      gapMs: stats(gaps),
      hudChangeMs: stats(delays), perPickMs: delays.map(delay => Math.round(delay)), ...probe }));
    expect(frames.length).toBeGreaterThan(0);
    expect(gaps).toHaveLength(choices.length - 1);
    expect(delays).toHaveLength(choices.length);
    await this.checkDrawings(expected);
  }
}

test.skip(target !== "live" && target !== "local" && target !== "build", "Opt in to the public market data benchmark");
test("TC-CHART-02 switch back to paginated history with 120 drawings", async ({ page }) => {
  test.skip(process.env.CHART_SWITCH_DEEP !== "1", "Set CHART_SWITCH_DEEP=1 for the deep history workload");
  test.setTimeout(180000);
  const chart = new SwitchChart(page);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await chart.setup();
  await chart.draw();
  await chart.draw("Rectangle", count * 2);
  await chart.draw("Fib retracement", count * 3);
  const historyPages = new Set<string>();
  page.on("response", res => {
    const url = new URL(res.url());
    const cursor = url.searchParams.get("before");
    if (cursor && res.ok() && url.pathname.endsWith("/history")) historyPages.add(cursor);
  });
  const box = (await page.locator("[data-testid=price-chart-root] tr").first().boundingBox())!;
  const { x, y, width, height } = box;
  await page.mouse.move(x + width * 0.67, y + height * 0.82);
  for (let i = 0; i < 14; i++) await page.mouse.wheel(0, 120);
  const pan = await chart.observeFrames(true);
  for (let i = 0; i < 19; i++) {
    await page.mouse.move(x + width * 0.31, y + height * 0.87);
    await page.mouse.down();
    await page.mouse.move(x + width * 0.85, y + height * 0.87, { steps: 14 });
    await page.mouse.up();
  }
  await page.evaluate(() => new Promise<void>(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  const { frames, delays: hudChanges, gaps: dragGaps, switchPeaks: dragPeaks, ...probe } =
    await pan.evaluate(stop => stop());
  await pan.dispose();
  console.log(JSON.stringify({ phase: "pan", target, ...frameStats(frames), dragPeaks,
    dragGapMs: stats(dragGaps), hudChanges: hudChanges.length, ...probe }));
  await expect.poll(() => historyPages.size).toBeGreaterThanOrEqual(5);
  await chart.ready(symbols[0], "15");
  await chart.measure(Array.from({ length: 3 }, () => ["5m", "1m", "15m"]).flat(), symbols[0], "15", count * 3);
  expect(errors).toEqual([]);
});

test("TC-CHART-01 rapid interval and symbol switches with all built-ins and drawings", async ({ page }) => {
  test.setTimeout(180000);
  const chart = new SwitchChart(page);
  const errors: string[] = [];
  page.on("response", response => {
    if (!response.ok() && response.url().includes("/indicator-runtime/")) {
      console.warn("Indicator runtime", response.status(), new URL(response.url()).pathname);
    }
  });
  page.on("pageerror", error => errors.push(error.message));
  await test.step("Load the catalog and guest watchlist", () => chart.setup());
  await test.step("Draw in each market and warm interval history", async () => {
    for (const symbol of [symbols[1], symbols[2], symbols[0]]) {
      await chart.row(symbol).click();
      await chart.ready(symbol, "15");
      await chart.draw();
    }
    for (const minutes of ["1", "5", "15"]) {
      await chart.button(minutes + "m").click();
      await chart.ready(symbols[0], minutes);
    }
  });
  const repeat = (items: string[]) => Array.from({ length: 5 }, () => items).flat();
  await test.step("Switch intervals", () => chart.measure(repeat(["1m", "5m", "15m"]), symbols[0], "15"));
  await test.step("Switch symbols", () => chart.measure(repeat([symbols[1], symbols[2], symbols[0]]), symbols[0], "15"));
  await page.getByTestId("price-chart-root").screenshot({ path: test.info().outputPath("chart.png") });
  await test.step("Indicator values follow the crosshair after switching", async () => {
    const box = (await page.locator("[data-testid=price-chart-root] tr").first().boundingBox())!;
    const values = () => page.locator("[data-indicator-status-value]").allTextContents();
    const hover = async (fraction: number) => {
      await page.mouse.move(box.x + box.width * fraction, box.y + box.height * 0.58);
      await page.evaluate(() => new Promise<void>(resolve =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    };
    await hover(0.5);
    const first = await values();
    expect(first.length).toBeGreaterThanOrEqual(8);
    await hover(0.7);
    await expect.poll(values).not.toEqual(first);
    await hover(0.5);
    await expect.poll(values).toEqual(first);
  });
  expect(errors).toEqual([]);
});
