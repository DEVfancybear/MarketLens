import assert from "node:assert/strict";
import { test } from "node:test";

import type { Drawing } from "../../src/types/drawing";
import {
  createRenderLoop,
  type RenderLoop,
} from "../../src/components/chart/drawing/renderer/CanvasRenderer";
import { stackPriceBadges } from "../../src/components/chart/drawing/renderer/priceAxisBadges";
import { priceMarkerSlot } from "../../src/components/chart/priceMarkerSlot";

const at = (...ys: number[]) => ys.map((y) => ({ y, height: 17 }));

test("price badges stack away from the last-price label like TradingView", () => {
  // Charting library 2026-12-22, COINBASE:BTCUSD: horizontal lines a few pixels around the
  // last price, whose label is 31 px high with the countdown.
  assert.deepEqual(stackPriceBadges(at(388.5, 400.5), 691, { y: 394.5, top: 386, bottom: 417 }), [369, 417]);
  assert.deepEqual(
    stackPriceBadges(at(381.5, 393.5, 367.5, 367.5, 417.5), 691, { y: 387.5, top: 379, bottom: 410 }),
    [362, 410, 345, 328, 427],
  );
});

test("price badges that fit stay on their price", () => {
  assert.deepEqual(stackPriceBadges(at(100, 300, 500), 600, { y: 200, top: 191.5, bottom: 225.5 }), [92, 292, 492]);
  assert.deepEqual(stackPriceBadges(at(2, 598), 600, null), [0, 583], "whole at the ends of the scale");
});

test("price badges past the end of the scale use the room towards the last price", () => {
  assert.deepEqual(stackPriceBadges(at(3, 5, 8), 600, { y: 300, top: 291, bottom: 325 }), [0, 17, 34]);
  assert.deepEqual(stackPriceBadges(at(592, 595, 597), 600, { y: 300, top: 291, bottom: 325 }), [549, 566, 583]);
  // No room left: the last price keeps its place and the outermost badge leaves the scale.
  assert.deepEqual(stackPriceBadges(at(3, 5, 8), 600, { y: 45, top: 36, bottom: 70 }), [-15, 2, 19]);
});

test("without a last-price label the two halves of the scale do not overlap", () => {
  assert.deepEqual(stackPriceBadges(at(298, 302, 304), 600, null), [290, 307, 324]);
});

/** A canvas that records the badge texts it is asked to paint, with their place. */
function recordingCanvas() {
  let texts: { text: string; y: number }[] = [];
  let offset = 0;
  const offsets: number[] = [];
  const target: Record<string, unknown> = { measureText: (text: string) => ({ width: text.length * 7 }) };
  const context = new Proxy(target, {
    get(object, property) {
      if (property in object) return object[property as string];
      return (...args: number[]) => {
        if (property === "save") offsets.push(offset);
        if (property === "restore") offset = offsets.pop() ?? 0;
        if (property === "translate") offset += args[1];
        if (property === "clearRect") texts = [];
        if (property === "fillText" && args[1] > 726) texts.push({ text: String(args[0]), y: args[2] + offset });
      };
    },
    set(object, property, value) {
      object[property as string] = value;
      return true;
    },
  });
  const create = () => ({
    width: 0,
    height: 0,
    getContext: () => context,
    getBoundingClientRect: () => ({ width: 800, height: 600 }),
    ownerDocument: { createElement: () => recordingCanvas().canvas },
  });
  return { canvas: create(), badges: () => [...texts].sort((a, b) => a.y - b.y) };
}

const position = (id: string, entry: number, target: number, stop: number): Drawing => ({
  id,
  tool: "long",
  color: "#808080",
  lineWidth: 1,
  points: [{ time: 100, price: entry }, { time: 101, price: target }, { time: 101, price: stop }],
});

function withLoop(
  drawings: Drawing[],
  run: (scene: {
    loop: RenderLoop;
    state: { hoveredId: string | null; selectedDrawingId: string | null; marker: { y: number; countdown: boolean } };
    /** Runs the scheduled paint; false when none was scheduled. */
    frame: () => boolean;
    badges: () => { text: string; y: number }[];
  }) => void,
) {
  const names = ["window", "requestAnimationFrame", "cancelAnimationFrame", "getComputedStyle", "document"] as const;
  const previous = names.map((name) => Object.getOwnPropertyDescriptor(globalThis, name));
  let pending: FrameRequestCallback | null = null;
  const values = [
    { devicePixelRatio: 1 },
    (callback: FrameRequestCallback) => { pending = callback; return 1; },
    () => { pending = null; },
    () => ({ getPropertyValue: () => "", fontFamily: "sans-serif" }),
    { documentElement: { className: "", getAttribute: () => null } },
  ];
  names.forEach((name, index) => Object.defineProperty(globalThis, name, {
    configurable: true, writable: true, value: values[index],
  }));
  const { canvas, badges } = recordingCanvas();
  const market = { symbol: "TEST", candles: [], pricePrecision: 0 };
  const state = {
    hoveredId: null as string | null,
    selectedDrawingId: null as string | null,
    marker: { y: 330, countdown: true },
  };
  const selection = new Set<string>();
  let loop: RenderLoop | null = null;
  try {
    loop = createRenderLoop({
      canvasRef: { current: canvas as unknown as HTMLCanvasElement },
      toX: (time) => time,
      toY: (price) => price,
      viewportSignature: () => "still",
      getData: () => ({
        drawings,
        drawingsHidden: false,
        selectedDrawingId: state.selectedDrawingId,
        selectedDrawingIds: selection,
        drawColor: "#2962ff",
        activeTool: "crosshair",
        machine: null,
        chartReady: true,
        livePoints: null,
        draggingId: null,
        hoveredId: state.hoveredId,
        barIntervalSeconds: 60,
        priceScaleWidth: 74,
        timeScaleHeight: 30,
        marketContext: market,
        priceMarker: priceMarkerSlot(state.marker),
      }),
    });
    run({
      loop,
      state,
      badges,
      frame: () => {
        const callback = pending;
        pending = null;
        callback?.(performance.now());
        return callback !== null;
      },
    });
  } finally {
    loop?.destroy();
    names.forEach((name, index) => {
      const descriptor = previous[index];
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
}

function assertApart(badges: { text: string; y: number }[]) {
  for (let index = 1; index < badges.length; index++) {
    assert.ok(badges[index].y - badges[index - 1].y >= 17, `overlap in ${JSON.stringify(badges)}`);
  }
}

test("badges keep off a stock's off-hours label where it touches the last price", () => {
  const slot = (y: number) => priceMarkerSlot({ y: 200, countdown: false, extended: { y } });
  assert.deepEqual(slot(183), { y: 200, top: 174.5, bottom: 208.5 });
  assert.deepEqual(slot(217), { y: 200, top: 191.5, bottom: 225.5 });
  assert.deepEqual(slot(120), { y: 200, top: 191.5, bottom: 208.5 });
});

test("badges of small positions close together are all readable", () => {
  // User report 2026-12-22 (USDCADm 1W): two small Longs hid each other's levels on the scale.
  withLoop([position("a", 300, 292, 304), position("b", 316, 310, 320)], ({ frame, badges }) => {
    frame();
    assert.deepEqual(badges().map(({ text }) => text), ["292", "300", "304", "310", "316", "320"]);
    assertApart(badges());
    // The marker spans 321.5 - 355.5; the badges end right above it.
    assert.equal(badges().at(-1)!.y, 321 - 17 / 2 + 0.5);
  });
});

test("the last price repaints the badges only when it moves one of them", () => {
  withLoop([position("a", 300, 292, 304)], ({ loop, state, frame, badges }) => {
    frame();
    while (frame()) { /* settle */ }
    state.marker = { ...state.marker, y: 400 };
    loop.priceMarkerMoved();
    assert.equal(frame(), false, "nothing near the badges");
    state.marker = { ...state.marker, y: 312 };
    loop.priceMarkerMoved();
    assert.equal(frame(), true);
    assertApart(badges());
    assert.equal(badges().at(-1)!.y, 303 - 17 / 2 + 0.5);
    assert.equal(loop.priceBadgeTop("a"), 303 - 17 * 3, "top of its first badge (target)");
  });
});

test("cached drawings keep their badges, once each", () => {
  const drawings = Array.from({ length: 8 }, (_, index) => position(`p${index}`, 100 + index * 6, 96 + index * 6, 102 + index * 6));
  withLoop(drawings, ({ loop, state, frame, badges }) => {
    frame();
    const first = badges();
    assert.equal(first.length, 24);
    assertApart(first);
    for (const id of ["p1", "p2", null]) {
      state.hoveredId = id;
      loop.markDirty();
      frame();
      assert.deepEqual(badges(), first);
    }
  });
});

test("a selected line shows one badge, in its place in the stack", () => {
  const line = (id: string, price: number): Drawing => ({
    id, tool: "horizontal", color: "#ff9800", lineWidth: 2, showPriceLabels: true, points: [{ time: 100, price }],
  });
  withLoop([line("a", 300), line("b", 305)], ({ loop, state, frame, badges }) => {
    frame();
    const before = badges();
    assert.deepEqual(before.map(({ text }) => text), ["300", "305"]);
    state.selectedDrawingId = "b";
    loop.markDirty();
    frame();
    assert.deepEqual(badges(), before);
  });
});
