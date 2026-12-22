import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DEFAULT_FIB_LEVELS,
  type Drawing,
} from "../../src/types/drawing";
import { fibPriceLevelBounds, fibPriceLevelGeometry, renderFibPriceLevels } from "../../src/components/chart/drawing/tools/plugins/fibRetracementFamily";
import { getTool, TOL } from "../../src/components/chart/drawing/tools/ToolRegistry";
import {
  enabledFibLevels,
  fibLevelPrice,
  projectFibLevels,
} from "../../src/components/chart/drawing/tools/plugins/fibGeometry";
import "../../src/components/chart/drawing/tools/plugins/FibTool";
import "../../src/components/chart/drawing/tools/plugins/FibRetracementTool";
import "../../src/components/chart/drawing/tools/plugins/FibExtensionTool";
import "../../src/components/chart/drawing/tools/plugins/FibChannelTool";

function drawing(tool: "fib" | "fibRetracement" | "fibExtension"): Drawing {
  return {
    id: `fixture-${tool}`,
    tool,
    color: "#2962ff",
    lineWidth: 2,
    points: [
      { time: 10, price: 100 },
      { time: 20, price: 200 },
      { time: 30, price: 150 },
    ],
  };
}

test("Fib horizontal bands stay clipped and cached prices follow market precision", () => {
  const item: Drawing = {
    ...drawing("fibRetracement"), extend: "both", fibBackground: true,
    fibShowPrices: true, fibShowLevels: false,
  };
  const labels: string[] = [];
  const bands: number[][] = [];
  const g = {
    lineCap: "butt",
    save() {}, restore() {}, beginPath() {}, closePath() {}, rect() {}, clip() {}, getLineDash: () => [],
    stroke() {}, moveTo() {}, lineTo() {}, setLineDash() {},
    fillRect(...rect: number[]) { bands.push(rect); },
    measureText() { return { width: 20 }; },
    fillText(text: string) { labels.push(text); },
  } as unknown as CanvasRenderingContext2D;
  for (const precision of [2, 4, 2]) {
    bands.length = 0;
    labels.length = 0;
    const toX = (t: number) => 300 - t;
    const toY = (p: number) => 400 - p;
    renderFibPriceLevels(g, item, "retracement", {
      width: 450, height: 500, priceScaleWidth: 50, toX, toY,
      market: { symbol: "TEST", candles: [], pricePrecision: precision },
    }, false);
    // Whole pixels from level to level, from the left edge to the price scale (TradingView).
    const rows = fibPriceLevelGeometry(item, "retracement", toX, toY)!.segments
      .map((row) => Math.round(row.a.y)).sort((a, b) => a - b);
    assert.deepEqual(bands, rows.slice(1).map((y, index) => [0, rows[index], 401, y - rows[index]]));
    assert.ok(labels.includes("(" + (200).toFixed(precision) + ")"));
  }
});

test("Fib bounds and paint share rows until the drawing is edited", () => {
  const original = drawing("fibRetracement");
  const levels = enabledFibLevels(original);
  assert.equal(enabledFibLevels(original), levels);
  const edited = { ...original, fibLevels: DEFAULT_FIB_LEVELS.map(level => ({ ...level, enabled: false })) };
  assert.deepEqual(enabledFibLevels(edited), []);
  assert.ok(levels.length > 0);
});

test("horizontal Fib hover bounds track the painted levels across scale and viewport changes", () => {
  for (const kind of ["retracement", "extension"] as const) {
    const source = drawing(kind === "retracement" ? "fibRetracement" : "fibExtension");
    for (const extend of ["none", "left", "right", "both"] as const) {
      for (const fibReverse of [true, false]) {
        const item = { ...source, extend, fibReverse, fibLogScale: true };
        for (const scale of [1, -3]) {
          const x = (time: number) => scale * time + 70;
          const y = (price: number) => 500 + price * scale;
          const geometry = fibPriceLevelGeometry(item, kind, x, y)!;
          const past = (side: "left" | "right") => (extend === side || extend === "both" ? 100_000 : 0);
          const points = [...geometry.anchors, ...geometry.segments.flatMap(({ a, b }) =>
            [{ ...a, x: Math.min(a.x, b.x) - past("left") }, { ...b, x: Math.max(a.x, b.x) + past("right") }])];
          const xs = points.map(p => p!.x), ys = points.map(p => p!.y);
          const left = Math.min(...xs), top = Math.min(...ys);
          // The first time finds the outer levels; every later one only projects them.
          fibPriceLevelBounds(item, kind, x, y);
          let calls = 0;
          const bounds = fibPriceLevelBounds(item, kind, x, price => { calls++; return y(price); });
          // Three to see whether the scale is logarithmic, five for the points and the outer levels.
          assert.ok(calls <= 8);
          assert.deepEqual(bounds, {
            x: left - TOL - 150, y: top - TOL,
            w: Math.max(...xs) - left + TOL * 2 + 300, h: Math.max(...ys) - top + TOL * 2,
          });
        }
      }
    }
  }
});

test("legacy fib and retracement use the same level projection", () => {
  const legacy = projectFibLevels(drawing("fib"), (price) => price, "retracement");
  const modern = projectFibLevels(
    drawing("fibRetracement"),
    (price) => price,
    "retracement",
  );
  assert.deepEqual(
    legacy.map(({ level, price, y }) => [level.value, price, y]),
    modern.map(({ level, price, y }) => [level.value, price, y]),
  );
});

test("retracement puts level 0 on the second point and 1 on the first (TradingView)", () => {
  // Measured on tradingview.com 2026-12-03: price = P2 + (P1 - P2) * level.
  const retracement = drawing("fibRetracement");
  assert.equal(fibLevelPrice(retracement, 0, "retracement"), 200);
  assert.equal(fibLevelPrice(retracement, 1, "retracement"), 100);
  assert.ok(Math.abs(fibLevelPrice(retracement, 0.618, "retracement") - 138.2) < 1e-9);
  // Reverse swaps the two points.
  assert.equal(fibLevelPrice({ ...retracement, fibReverse: true }, 0, "retracement"), 100);
});

test("levels count in log(price) on a logarithmic scale only, as on TradingView", () => {
  const retracement = { ...drawing("fibRetracement"), fibLogScale: true };
  const half = (toY: (price: number) => number) => fibLevelPrice(retracement, 0.5, "retracement", toY);
  assert.ok(Math.abs(half((price) => -1000 * Math.log(price)) - Math.sqrt(20000)) < 1e-10);
  assert.equal(half((price) => -price), 150);
  assert.equal(fibLevelPrice(drawing("fibExtension"), 1, "extension"), 250);
});

function recordingContext() {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const fonts: string[] = [];
  const target: Record<string, unknown> = {
    canvas: { width: 800, height: 600 },
    measureText: (text: string) => ({ width: text.length * 7 }),
  };
  const context = new Proxy(target, {
    get(object, property) {
      if (property in object) return object[property as string];
      return (...args: unknown[]) => calls.push({ method: String(property), args });
    },
    set(object, property, value) {
      object[property as string] = value;
      if (property === "font") fonts.push(String(value));
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { context, calls, fonts };
}

const projector = {
  toX: (value: number) => value,
  toY: (value: number) => value,
  width: 800,
  height: 600,
};

test("fib adapters execute clipping, level rendering, hit, and spatial contracts", () => {
  assert.deepEqual(
    [1.272, 1.414, 1.618, 2.618, 4.236].filter((value) =>
      DEFAULT_FIB_LEVELS.some((level) => level.value === value),
    ),
    [1.272, 1.414, 1.618, 2.618, 4.236],
  );

  for (const tool of ["fib", "fibRetracement"] as const) {
    const adapter = getTool(tool);
    assert.ok(adapter);
    const fixture = drawing(tool);
    const recording = recordingContext();
    adapter.render(recording.context, fixture, projector, true);
    const methods = recording.calls.map((call) => call.method);
    assert.ok(methods.includes("clip"), `${tool}: price-scale guard clip`);
    assert.ok(methods.includes("fill"), `${tool}: background bands`);
    assert.ok(methods.includes("stroke"), `${tool}: guide and level strokes`);
    assert.ok(methods.includes("fillText"), `${tool}: measured labels`);
    assert.ok(
      recording.fonts.every((font) => !font.includes("var(--")),
      `${tool}: canvas fonts must be concrete CSS font strings`,
    );
    assert.ok(
      adapter
        .hitTest(fixture, 15, 138.2, projector.toX, projector.toY)
        .some((hit) => hit.target === "body"),
      `${tool}: visible 0.618 level is selectable`,
    );
    const bounds = adapter.boundingBox(fixture, projector.toX, projector.toY);
    assert.ok(bounds);
    // 4.236 lies beyond the first point: 200 + (100 - 200) * 4.236 = -223.6.
    assert.ok(bounds.y <= -223.6, `${tool}: external levels are bounded`);
  }
});

test("trend-based fib extension owns its third projection anchor", () => {
  const adapter = getTool("fibExtension");
  assert.ok(adapter);
  const fixture = drawing("fibExtension");
  assert.equal(adapter.maxPoints, 3);
  assert.deepEqual(
    adapter
      .getAnchors(fixture, projector.toX, projector.toY)
      .map(({ index, target }) => ({ index, target })),
    [
      { index: 0, target: "p1" },
      { index: 1, target: "p2" },
      { index: 2, target: "p3" },
    ],
  );
  const moved = adapter.moveAnchor(fixture.points, 2, { time: 40, price: 125 });
  assert.deepEqual(moved[2], { time: 40, price: 125 });
  assert.ok(
    adapter
      // TradingView draws extension levels between B.x (20) and C.x (30); level 1 = 250.
      .hitTest(fixture, 25, 250, projector.toX, projector.toY)
      .some((hit) => hit.target === "body"),
    "extension levels projected from point C must be selectable",
  );
});
