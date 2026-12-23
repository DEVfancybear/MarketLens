import assert from "node:assert/strict";
import { test } from "node:test";

import { getTool } from "../../src/components/chart/drawing/tools/ToolRegistry";
import { bindDrawingMarket } from "../../src/components/chart/drawing/data/drawingBars";
import "../../src/components/chart/drawing/tools/adapters";
import { drawingFixture } from "../../src/components/chart/drawing/testing/toolFixtures";
import { drawingMarketCandles } from "../../src/components/chart/drawing/renderer/renderMemo";
import { withFormingBar } from "../../src/services/formingBar";
import type { Projector } from "../../src/components/chart/drawing/drawingRenderer";
import { DRAWING_TOOLS } from "../../src/types/drawing";

const bar = (time: number, close: number, volume = 10) => ({
  time,
  open: close - 1,
  high: close + 2,
  low: close - 2,
  close,
  volume,
});

test("drawing candles stay the same array while only bar values change", () => {
  const first = [bar(60, 100), bar(120, 101)];
  const tick = [first[0], bar(120, 105, 40)];
  assert.equal(drawingMarketCandles(null, first, false), first);
  assert.equal(drawingMarketCandles(first, tick, false), first);
  const forming = withFormingBar(first, tick[1]);
  assert.equal(drawingMarketCandles(first, forming, false), first);
  assert.equal(drawingMarketCandles(first, forming, true), forming);
  // A drawing that reads candle values gets every tick.
  assert.equal(drawingMarketCandles(first, tick, true), tick);
  // A new bar or a changed bar time always passes through.
  const appended = [...tick, bar(180, 106)];
  assert.equal(drawingMarketCandles(first, appended, false), appended);
  const shifted = [bar(0, 99), first[1]];
  assert.equal(drawingMarketCandles(first, shifted, false), shifted);
});

/** Canvas stand-in that logs every call and property write. */
function recordingContext(log: string[]): CanvasRenderingContext2D {
  const target: Record<string, unknown> = {
    canvas: { width: 800, height: 600 },
    measureText: (text: string) => ({
      width: text.length * 7,
      actualBoundingBoxAscent: 9,
      actualBoundingBoxDescent: 3,
    }),
    createLinearGradient: () => ({ addColorStop: () => undefined }),
    createRadialGradient: () => ({ addColorStop: () => undefined }),
    createConicGradient: () => ({ addColorStop: () => undefined }),
  };
  return new Proxy(target, {
    get(object, property) {
      if (property in object) {
        const value = object[property as string];
        if (typeof value !== "function") return value;
        return (...args: unknown[]) => {
          log.push(`${String(property)}(${JSON.stringify(args)})`);
          return (value as (...values: unknown[]) => unknown)(...args);
        };
      }
      return (...args: unknown[]) => {
        log.push(`${String(property)}(${JSON.stringify(args)})`);
        return undefined;
      };
    },
    set(object, property, value) {
      log.push(`${String(property)}=${JSON.stringify(value)}`);
      object[property as string] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

function render(tool: (typeof DRAWING_TOOLS)[number], candles: Projector["market"] extends infer M
  ? M extends { candles: infer C } ? C : never
  : never): string[] {
  const adapter = getTool(tool)!;
  const log: string[] = [];
  const projector: Projector = {
    toX: (value: number) => value,
    toY: (value: number) => value,
    width: 800,
    height: 600,
    barIntervalSeconds: 60,
    market: {
      symbol: "TEST",
      candles,
      timeZone: "UTC",
      tickSize: 0.01,
      pricePrecision: 2,
      pointValue: 1,
    },
  };
  bindDrawingMarket([projector.toX], projector.market);
  adapter.render(recordingContext(log), drawingFixture(tool, adapter), projector, true);
  return log;
}

test("only tools flagged readsCandleValues paint differently when bar values change", () => {
  const times = Array.from({ length: 60 }, (_, index) => index * 10);
  // Same bar times; "before" trades through the fixtures' entry, target, stop
  // and forecast target (55-185), "after" stays above all of them (other volume).
  const before = times.map((time) => ({
    ...bar(time, 120 + 45 * Math.sin(time / 30)),
    high: 120 + 45 * Math.sin(time / 30) + 20,
    low: 120 + 45 * Math.sin(time / 30) - 20,
  }));
  const after = times.map((time) => bar(time, 200, 999));
  const valueReaders: string[] = [];
  for (const tool of DRAWING_TOOLS) {
    const adapter = getTool(tool)!;
    render(tool, before); // An emoji is measured the first time it is painted.
    const same = JSON.stringify(render(tool, before)) === JSON.stringify(render(tool, after));
    if (adapter.readsCandleValues) {
      if (!same) valueReaders.push(tool);
      continue;
    }
    assert.ok(same, `${tool} reads candle values: set readsCandleValues on its adapter`);
  }
  // The fixture exercises every flagged tool family.
  for (const tool of ["long", "short", "forecast", "dateRange", "anchoredVWAP", "fixedVolumeProfile", "regressionTrend"]) {
    assert.ok(valueReaders.includes(tool), `${tool} should paint from candle values`);
  }
});
