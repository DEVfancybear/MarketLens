import assert from "node:assert/strict";
import { test } from "node:test";

import {
  crosshairVisibility,
  pointerCss,
  resolveCursorPointer,
} from "../../src/components/chart/drawing/cursorPointer";
import {
  candleIndexAtTime,
  candleForCrosshair,
  valuesTooltipModel,
} from "../../src/components/chart/valuesTooltip";

// tradingview.com Cursors menu, measured 2026-12-11 on the anonymous chart:
// which crosshair lines and axis labels each cursor mode keeps.
test("cursor modes keep TradingView's crosshair lines and labels", () => {
  const seen = (tool: Parameters<typeof resolveCursorPointer>[0]) => {
    const { vertLine, horzLine } = crosshairVisibility(resolveCursorPointer(tool));
    return [vertLine.visible, vertLine.labelVisible, horzLine.visible, horzLine.labelVisible];
  };
  assert.deepEqual(seen("crosshair"), [true, true, true, true]);
  assert.deepEqual(seen("horizontalCursor"), [false, false, true, true]);
  assert.deepEqual(seen("verticalCursor"), [true, true, false, false]);
  assert.deepEqual(seen("dotCursor"), [true, true, true, true]);
  assert.deepEqual(seen("cursor"), [false, true, false, true]);
  assert.deepEqual(seen("demonstrationCursor"), [true, true, true, true]);
  assert.deepEqual(seen("magicCursor"), [true, true, true, true]);
  assert.deepEqual(seen("eraser"), [false, true, false, true]);
  // Drawing tools draw with the full crosshair.
  assert.deepEqual(seen("trendline"), [true, true, true, true]);
});

test("cursor modes use TradingView's pointer images", () => {
  assert.equal(pointerCss(resolveCursorPointer("crosshair")), "crosshair");
  assert.equal(pointerCss(resolveCursorPointer("cursor")), "default");
  assert.equal(pointerCss(resolveCursorPointer("demonstrationCursor")), "default");
  assert.match(pointerCss(resolveCursorPointer("horizontalCursor")), /^url\("data:image\/svg\+xml,.+"\) 14 14, crosshair$/);
  assert.match(pointerCss(resolveCursorPointer("verticalCursor")), /^url\(.+\) 14 14, crosshair$/);
  assert.match(pointerCss(resolveCursorPointer("dotCursor")), /^url\(.+\) 11 11, default$/);
  assert.match(pointerCss(resolveCursorPointer("eraser")), /^url\(.+\) 5 5, default$/);
  // TradingView gives the Magic wand no hotspot (top-left corner).
  assert.match(pointerCss(resolveCursorPointer("magicCursor")), /^url\("[^"]+"\), default$/);
  assert.equal(resolveCursorPointer("demonstrationCursor").spot, true);
});

// Long-press values tooltip, OANDA:XAUUSD 15m bar measured 2026-12-11:
// Open 3,662.825 … Close 3,674.595, Change +11.825 (+0.32%), Vol 11.16 K.
test("crosshair uses the current bar even with an old logical index or an indicator gap", () => {
  const bars = Array.from({ length: 5000 }, (_, i) => ({
    time: 60 * (i + 1), open: 1, high: 2, low: 0, close: 2, volume: i,
  }));
  assert.equal(candleForCrosshair(bars, 300000, 4999), bars[4999]);
  assert.equal(candleForCrosshair(bars, 300000, 899), bars[4999]);
  assert.equal(candleForCrosshair(bars, 60, null), bars[0]);
  assert.equal(candleForCrosshair(bars, 61, 0), undefined);
  assert.equal(candleForCrosshair([], 60, 1), undefined);
});

test("values tooltip lists the bar like TradingView", () => {
  const candles = [
    { time: 900, open: 3660, high: 3665, low: 3655, close: 3662.77, volume: 5000 },
    { time: 1800, open: 3662.825, high: 3683.28, low: 3661.575, close: 3674.595, volume: 11160 },
  ];
  const model = valuesTooltipModel(candles, 1, 3);
  assert.deepEqual(model, {
    time: 1800,
    up: true,
    rows: [
      { label: "open", value: "3,662.825" },
      { label: "high", value: "3,683.280" },
      { label: "low", value: "3,661.575" },
      { label: "close", value: "3,674.595" },
      { label: "change", value: "+11.825 (+0.32%)" },
      { label: "volume", value: "11.16 K" },
    ],
  });
  // The first bar has no previous close: no Change row.
  assert.deepEqual(valuesTooltipModel(candles, 0, 3)?.rows.map((row) => row.label), [
    "open", "high", "low", "close", "volume",
  ]);
  assert.equal(valuesTooltipModel(candles, 5, 3), null);
});

test("a time inside a bar resolves to that bar", () => {
  const candles = [{ time: 100 }, { time: 200 }, { time: 300 }].map((bar) => ({
    ...bar, open: 1, high: 1, low: 1, close: 1, volume: 0,
  }));
  assert.equal(candleIndexAtTime(candles, 50), -1);
  assert.equal(candleIndexAtTime(candles, 100), 0);
  assert.equal(candleIndexAtTime(candles, 250), 1);
  assert.equal(candleIndexAtTime(candles, 999), 2);
});
