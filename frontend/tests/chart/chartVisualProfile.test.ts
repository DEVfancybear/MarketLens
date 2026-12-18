import assert from "node:assert/strict";
import { test } from "node:test";
import { withFormingBar } from "../../src/services/formingBar";

import {
  MAIN_PRICE_SCALE_MARGINS,
  PRICE_SCALE_MIN_WIDTH,
  RIGHT_OFFSET_BARS,
  VOLUME_TYPICAL_BAR_FRACTION,
  candlestickOptions,
  currentPriceMarkerIsUp,
  getDefaultBarSpacing,
  gridOptions,
  layoutOptions,
  mainPriceScaleOptions,
  panePriceScaleOptions,
  indicatorSeriesPriceFormatOptions,
  INDICATOR_PANE_STRETCH,
  mainPaneStretch,
  paneHeightFactors,
  paneStretchFactors,
  COLLAPSED_PANE_HEIGHT,
  timeScaleDefaults,
  timeScaleOptions,
  timeScaleRuntimeOptions,
  volumeAutoscaleInfo,
  volumeScaleCeiling,
} from "../../src/components/chart/chartVisualProfile";
import { PRICE_PANE_ID } from "../../src/components/chart/indicators/indicatorPaneLayout";

test("main chart keeps TradingView-like right offset and price scale width", () => {
  const defaults = timeScaleDefaults("15m");

  assert.equal(defaults.rightOffset, RIGHT_OFFSET_BARS);
  assert.equal(defaults.minBarSpacing > 0, true);
  assert.equal(PRICE_SCALE_MIN_WIDTH >= 70, true);
});

test("main chart does not reserve a default volume overlay band", () => {
  assert.equal(MAIN_PRICE_SCALE_MARGINS.bottom <= 0.1, true);
  assert.equal(MAIN_PRICE_SCALE_MARGINS.top <= 0.1, true);
});

test("all timeframes start with TradingView candle density and palette", () => {
  for (const timeframe of ["1m", "5m", "1H", "1D", "1M"] as const) {
    assert.equal(getDefaultBarSpacing(timeframe), 6);
  }

  const candles = candlestickOptions("dark", 5);
  assert.equal(candles.upColor, "#089981");
  assert.equal(candles.downColor, "#f23645");
  assert.equal(candles.wickUpColor, candles.upColor);
  assert.equal(candles.wickDownColor, candles.downColor);
  assert.equal(candles.borderVisible, false);
});

test("pane, grid and axes use TradingView's measured palette", () => {
  // Sampled from TradingView's chart canvas on 2026-12-09.
  const measured = {
    dark: { background: "#000000", grid: "#303030", axisText: "#b8b8b8" },
    light: { background: "#ffffff", grid: "#d3d3d3", axisText: "#000000" },
  } as const;
  for (const theme of ["dark", "light"] as const) {
    const layout = layoutOptions(theme);
    assert.equal(layout.background.color, measured[theme].background);
    assert.equal(layout.textColor, measured[theme].axisText);
    const grid = gridOptions(theme, true);
    assert.equal(grid.vertLines?.color, measured[theme].grid);
    assert.equal(grid.horzLines?.color, measured[theme].grid);
    assert.equal(mainPriceScaleOptions(theme).textColor, measured[theme].axisText);
    // TradingView draws no border between the plot and its scales.
    assert.equal(mainPriceScaleOptions(theme).borderVisible, false);
    assert.equal(panePriceScaleOptions(theme).borderVisible, false);
    assert.equal(timeScaleRuntimeOptions(theme).borderVisible, false);
  }
});

test("current price marker follows the active candle body, not the latest tick", () => {
  // A downtick that remains above the candle open is still bullish.
  assert.equal(currentPriceMarkerIsUp(101, 100), true);
  // An uptick that remains below the candle open is still bearish.
  assert.equal(currentPriceMarkerIsUp(99, 100), false);
  assert.equal(currentPriceMarkerIsUp(100, 100), true);
  assert.equal(currentPriceMarkerIsUp(100, undefined), true);
});

test("whitespace replacement does not auto-shift a user-panned viewport", () => {
  assert.equal(
    timeScaleOptions("dark", "15m").allowShiftVisibleRangeOnWhitespaceReplacement,
    false,
  );
});

test("runtime time-scale updates cannot perform an untracked viewport write", () => {
  const runtime = timeScaleRuntimeOptions("dark", "UTC");

  assert.equal("barSpacing" in runtime, false);
  assert.equal("rightOffset" in runtime, false);
  assert.equal("minBarSpacing" in runtime, false);
  assert.equal(runtime.allowShiftVisibleRangeOnWhitespaceReplacement, false);
});

test("runtime volume format uses the shared volume formatter", () => {
  assert.deepEqual(
    indicatorSeriesPriceFormatOptions({
      key: "volume",
      color: "#fff",
      data: [],
      type: "histogram",
      valueFormat: "volume",
    }),
    { priceFormat: { type: "volume" } },
  );
});

test("price outputs without a script precision inherit the symbol precision", () => {
  const rsi = { key: "RSI", color: "#fff", data: [], type: "line" as const };
  // TradingView Better RSI on XAUUSD (3 decimals) reads 54.573 on the scale.
  assert.deepEqual(indicatorSeriesPriceFormatOptions(rsi, 3), {
    priceFormat: { type: "price", precision: 3, minMove: 0.001 },
  });
  assert.deepEqual(indicatorSeriesPriceFormatOptions({ ...rsi, precision: 1 }, 3), {
    priceFormat: { type: "price", precision: 1, minMove: 0.1 },
  });
});

test("desktop panes split 2:1:1 like TradingView, mobile keeps the price pane larger", () => {
  // tradingview.com 2026-12-10: 503/252 px with one pane, 377/189/188 with two.
  assert.equal(mainPaneStretch(1), 2 * INDICATOR_PANE_STRETCH);
  assert.equal(mainPaneStretch(2), 2 * INDICATOR_PANE_STRETCH);
  assert.equal(mainPaneStretch(1, false), 3);
  assert.equal(mainPaneStretch(3, false), 6);
});

test("volume median matches a full sort as the same forming bar crosses either middle rank", () => {
  for (const count of [4, 5, 6, 900]) {
    const base = Array.from({ length: count + 1 }, (_, time) => ({ time, value: time + 1 }));
    for (const value of [0, -1, NaN, Infinity, 0.2, 2, 3.5, 4, 99999]) {
      const points = withFormingBar(base, { time: count, value });
      const sorted = points.map(p => p.value).filter(v => v > 0 && Number.isFinite(v)).sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
      assert.equal(volumeScaleCeiling(points), sorted.length < 5 ? undefined : median / VOLUME_TYPICAL_BAR_FRACTION);
    }
  }
});

test("volume ticks never read closed bars again, but history corrections rebuild the median", () => {
  let reads = 0;
  const base = Array.from({ length: 5000 }, (_, time) => ({
    time, get value() { reads++; return time % 19 === 0 ? 0 : (time * 73) % 121; },
  }));
  const sorted = base.slice(0, -1).map(p => p.value).filter(v => v > 0).sort((a, b) => a - b);
  reads = 0;
  for (let value = 0; value < 128; value++) {
    const sample = value ? [...sorted, value].sort((a, b) => a - b) : sorted;
    const mid = Math.floor(sample.length / 2);
    const median = (sample[mid] + sample[Math.floor((sample.length - 1) / 2)]) / 2;
    assert.equal(volumeScaleCeiling(withFormingBar(base, { time: 4999, value })), median / VOLUME_TYPICAL_BAR_FRACTION);
    assert.equal(reads, 4999);
  }
  const corrected = base.map(({ time }) => ({ time, value: 15 }));
  assert.equal(volumeScaleCeiling(corrected), 15 / VOLUME_TYPICAL_BAR_FRACTION);
});

test("volume autoscale keeps typical bars at the common visual fraction", () => {
  const points = [40, 45, 50, 50, 55, 60, 120].map((value) => ({ value }));
  const ceiling = volumeScaleCeiling(points);
  assert.equal(ceiling, 50 / VOLUME_TYPICAL_BAR_FRACTION);
  assert.deepEqual(
    volumeAutoscaleInfo(
      { priceRange: { minValue: 6, maxValue: 120 } },
      ceiling,
    ),
    { priceRange: { minValue: 0, maxValue: 200 } },
  );
});

test("volume autoscale preserves real spikes above common headroom", () => {
  const ceiling = volumeScaleCeiling([10, 10, 10, 10, 60].map((value) => ({ value })));
  assert.deepEqual(
    volumeAutoscaleInfo(
      { priceRange: { minValue: 0, maxValue: 60 }, margins: { above: 2, below: 1 } },
      ceiling,
    ),
    { priceRange: { minValue: 0, maxValue: 60 }, margins: { above: 2, below: 1 } },
  );
});

test("reordered panes keep their shares, the price pane included, like TradingView", () => {
  const P = PRICE_PANE_ID;
  // User resized RSI taller than MACD, then moved RSI down: heights swap places.
  const previous = new Map([[P, 2], ["rsi", 1.32], ["macd", 0.68]]);
  assert.deepEqual(
    paneStretchFactors([P, "rsi", "macd"], previous, [P, "macd", "rsi"]),
    [2, 0.68, 1.32],
  );
  // The price pane moved below RSI keeps its share (TradingView 197/395/197).
  assert.deepEqual(
    paneStretchFactors([P, "rsi", "macd"], previous, ["rsi", P, "macd"]),
    [1.32, 2, 0.68],
  );
  // Adding or removing a pane restores the default 2:1:1 split.
  assert.deepEqual(
    paneStretchFactors([P, "rsi", "macd"], previous, [P, "rsi", "macd", "atr"]),
    [2, 1, 1, 1],
  );
  assert.deepEqual(paneStretchFactors([P, "rsi", "macd"], previous, ["macd", P]), [1, 2]);
  // A first build (no previous panes) uses the defaults, mobile included.
  assert.deepEqual(paneStretchFactors([], new Map(), [P, "rsi"], false), [3, 1]);
  // Missing or broken factors fall back to the defaults.
  assert.deepEqual(
    paneStretchFactors([P, "rsi", "macd"], new Map([[P, 2], ["rsi", Number.NaN], ["macd", 1]]), [P, "macd", "rsi"]),
    [2, 1, 1],
  );
});

test("collapsed and maximized panes get TradingView heights", () => {
  const P = PRICE_PANE_ID;
  const order = [P, "rsi", "macd"];
  const shares = new Map([[P, 2], ["rsi", 1], ["macd", 1]]);
  const px = (factors: number[], total: number) => {
    const sum = factors.reduce((a, b) => a + b, 0);
    return factors.map((factor) => Math.round((factor * total) / sum));
  };
  // Measured on tradingview.com 2026-12-10 (789 px of panes): 395/197/197.
  assert.deepEqual(px(paneHeightFactors(order, shares, new Set(), null, 789), 789), [395, 197, 197]);
  // RSI collapsed: 504/33/252; both collapsed: 723/33/33.
  assert.deepEqual(px(paneHeightFactors(order, shares, new Set(["rsi"]), null, 789), 789), [504, 33, 252]);
  assert.deepEqual(
    px(paneHeightFactors(order, shares, new Set(["rsi", "macd"]), null, 789), 789),
    [723, COLLAPSED_PANE_HEIGHT, COLLAPSED_PANE_HEIGHT],
  );
  // The price pane never collapses; a maximized pane takes everything.
  assert.deepEqual(px(paneHeightFactors(order, shares, new Set([P]), null, 789), 789), [395, 197, 197]);
  assert.deepEqual(paneHeightFactors(order, shares, new Set(["rsi"]), "rsi", 789), [0, 1, 0]);
  // No room for the legend rows: fall back to shares instead of negative heights.
  assert.deepEqual(paneHeightFactors(order, shares, new Set(["rsi", "macd"]), null, 40), [2, 0, 0]);
});

