import assert from "node:assert/strict";
import { test } from "node:test";

import type { Drawing, DrawingDataBar } from "../../src/types/drawing";
import { SelectionSession } from "../../src/components/chart/drawing/interaction/SelectionSession";
import { bindDrawingMarket } from "../../src/components/chart/drawing/data/drawingBars";
import { resolveDrawingCreationDefaults } from "../../src/components/chart/drawing/settings/drawingToolPreferences";
import { displayedPoints, getTool } from "../../src/components/chart/drawing/tools/ToolRegistry";
import { projectRegressionTrendGeometry } from "../../src/components/chart/drawing/tools/plugins/DataDrivenTools";
import { record } from "./canvasRecorder";
import "../../src/components/chart/drawing/tools/adapters";

/** Bars 10 px apart; a price is its own y. */
const bar = (time: number, low: number, high: number, volume = 100, up = true): DrawingDataBar =>
  ({ time, open: up ? low : high, high, low, close: up ? high : low, volume });
const chart = (candles: DrawingDataBar[]) => {
  const toX = (time: number) => time;
  const toY = (price: number) => price;
  bindDrawingMarket([toX], { candles, barIntervalSeconds: 10, tickSize: 1 });
  return { toX, toY, width: 800, height: 600 };
};
const drawing = (tool: Drawing["tool"], points: [number, number][], extra: Partial<Drawing> = {}): Drawing => ({
  ...resolveDrawingCreationDefaults(tool, undefined, "#2962ff"),
  id: tool, tool, points: points.map(([time, price]) => ({ time, price })), ...extra,
} as Drawing);
const paint = (d: Drawing, proj: ReturnType<typeof chart>, selected = false) =>
  record((g) => getTool(d.tool)!.render(g, d, proj, selected));
const targets = (d: Drawing, proj: ReturnType<typeof chart>, x: number, y: number) =>
  getTool(d.tool)!.hitTest(d, x, y, proj.toX, proj.toY).map(({ target, cursor }) => cursor ? `${target} ${cursor}` : target);

const rising = Array.from({ length: 21 }, (_, index) => bar(100 + index * 10, 100 + index * 10, 110 + index * 10));

test("Fixed range profile: handles at the high of its start and the low of its end", () => {
  const proj = chart(rising);
  const range = drawing("fixedVolumeProfile", [[150, 7], [250, 9]]);
  assert.deepEqual(displayedPoints(range, proj.toX), [{ time: 150, price: 260 }, { time: 250, price: 150 }]);
  const backwards = drawing("fixedVolumeProfile", [[250, 7], [150, 9]]);
  assert.deepEqual(displayedPoints(backwards, proj.toX), [{ time: 250, price: 150 }, { time: 150, price: 260 }]);
  assert.deepEqual(paint(range, proj, true).handles, [[150.5, 260.5, 5.5], [250.5, 150.5, 5.5]]);
  // While an end is dragged the points are the pointer's again.
  assert.deepEqual(displayedPoints({ ...range, _dragging: true } as Drawing, proj.toX), range.points);
});

test("a profile is clicked on its rows and its point of control, and only slides sideways", () => {
  const proj = chart([bar(100, 100, 200), bar(200, 100, 110, 900), bar(300, 100, 200)]);
  const range = drawing("fixedVolumeProfile", [[100, 0], [300, 0]]);
  assert.deepEqual(targets(range, proj, 120, 104), ["body ew-resize", "body"], "the fullest row, on the POC");
  assert.deepEqual(targets(range, proj, 240, 160), [], "the empty part of the box");
  assert.deepEqual(targets(range, proj, 240, 103), ["body"], "the POC line runs through the box");
  const moved = getTool("fixedVolumeProfile")!.move(range.points, { time: 150, price: 500 }, { time: 100, price: 0 });
  assert.deepEqual(moved, [{ time: 150, price: 0 }, { time: 350, price: 0 }]);
});

test("Anchored profile runs to the last bar and stands on the right", () => {
  const proj = chart(rising);
  const profile = drawing("anchoredVolumeProfile", [[200, 0]]);
  const box = getTool(profile.tool)!.boundingBox(profile, proj.toX, proj.toY)!;
  assert.ok(box.x < 200 && box.x + box.w > 300);
  assert.ok(targets(profile, proj, 298, 250).includes("body ew-resize"));
  assert.deepEqual(targets(profile, proj, 205, 275), []);
  assert.deepEqual(displayedPoints(profile, proj.toX), [{ time: 200, price: 310 }]);
});

test("Anchored VWAP: bands, handle on its first value, the anchor alone moves it", () => {
  const proj = chart(rising);
  const vwap = drawing("anchoredVWAP", [[150, 7]]);
  // hlc3 of the first bar: (160 + 150 + 160) / 3.
  assert.deepEqual(displayedPoints(vwap, proj.toX), [{ time: 150, price: 470 / 3 }]);
  assert.equal(paint(vwap, proj).strokes.length, 3, "one band and the line");
  assert.equal(paint({ ...vwap, study: { band1: false } }, proj).strokes.length, 1);
  assert.equal(paint({ ...vwap, study: { band2: true, band3: true } }, proj).strokes.length, 7);
  assert.equal(paint(vwap, proj).fills.length >= 1, true, "the band is filled");
  assert.deepEqual(targets(vwap, proj, 150, 470 / 3), ["p1", "body", "body", "body"]);

  const press = (target: "body" | "p1") => new SelectionSession().pointerDown({
    hit: { drawing: vwap, target, anchorIndex: target === "p1" ? 0 : -1, distance: 0 },
    clientX: 0, clientY: 0, timeStamp: 0, button: 0, toggleSelection: false, drawingsLocked: false,
    selectedDrawingIds: new Set<string>(), drawings: [vwap],
  }).map(({ kind }) => kind);
  assert.deepEqual(press("body"), ["select"]);
  assert.deepEqual(press("p1"), ["select", "transform"]);
});

test("Regression trend is computed again from the bars it was dragged to", () => {
  const candles = [...rising.slice(0, 11), ...rising.slice(11).map((item) => ({ ...item, close: 205, open: 205 }))];
  const proj = chart(candles);
  const baseOf = (d: Drawing) => {
    const { a, b } = projectRegressionTrendGeometry(d, proj.toX, proj.toY).base!;
    return { a, b };
  };
  const trend = drawing("regressionTrend", [[100, 999], [200, -999]]);
  assert.deepEqual(baseOf(trend), { a: { x: 100, y: 110 }, b: { x: 200, y: 210 } });
  const moved = { ...trend, points: [{ time: 210, price: 0 }, { time: 300, price: 0 }] };
  assert.deepEqual(baseOf(moved), { a: { x: 210, y: 205 }, b: { x: 300, y: 205 } });
  assert.deepEqual(displayedPoints(moved, proj.toX), [{ time: 210, price: 205 }, { time: 300, price: 205 }]);
});
