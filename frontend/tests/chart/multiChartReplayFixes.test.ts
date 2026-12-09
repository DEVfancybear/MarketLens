import assert from "node:assert/strict";
import test from "node:test";
import type { Candle } from "../../src/types";
import { presentedReplayCandles } from "../../src/components/chart/replayCandlePresentation";
import { replaySessionOwnsSlot } from "../../src/store/replayLayoutStore";
import { formatDateInput, parseDateInput } from "../../src/utils/time";
import {
  buttonsMask,
  capturePaneGesture,
  panReplayPoints,
  paneGestureSteps,
  type PaneGesture,
} from "../../src/components/chart/paneGestureHandoff";

function candle(time: number, close = 100): Candle {
  return { time, open: 100, high: 101, low: 99, close, volume: 1 } as Candle;
}

test("presentedReplayCandles keeps the bars a running burst has not drawn yet", () => {
  const candles = [candle(1), candle(2), candle(3), candle(4)];
  assert.deepEqual(
    presentedReplayCandles(candles, 2, candles[1]!).map((bar) => bar.time),
    [1, 2],
  );
});

test("presentedReplayCandles keeps the half-drawn latest bar", () => {
  const candles = [candle(1), candle(2, 110)];
  const halfDrawn = candle(2, 104);
  const shown = presentedReplayCandles(candles, 2, halfDrawn);
  assert.equal(shown.length, 2);
  assert.equal(shown[1], halfDrawn);
  assert.equal(candles[1]!.close, 110, "the input is not mutated");
});

test("presentedReplayCandles returns the input when nothing is pending", () => {
  const candles = [candle(1), candle(2)];
  assert.equal(presentedReplayCandles(candles, 2, candles[1]!), candles);
  assert.equal(presentedReplayCandles(candles, 0, null), candles);
  assert.equal(presentedReplayCandles(candles, 9, null), candles);
});

test("replaySessionOwnsSlot is true only for a slot with a Replay track", () => {
  const tracks = [{ slot: 1 }];
  assert.equal(replaySessionOwnsSlot(tracks, 1), true);
  assert.equal(replaySessionOwnsSlot(tracks, 0), false);
  assert.equal(replaySessionOwnsSlot(null, 0), false);
  assert.equal(replaySessionOwnsSlot(undefined, 0), false);
});

test("date inputs read and write the chart time zone's wall clock", () => {
  const time = Date.UTC(2026, 6, 1, 12, 30) / 1000;
  assert.equal(formatDateInput(time), "2026-07-01 12:30");
  assert.equal(formatDateInput(time, "Asia/Ho_Chi_Minh"), "2026-07-01 19:30");
  assert.equal(formatDateInput(time, "America/New_York"), "2026-07-01 08:30");
  assert.equal(parseDateInput("2026-07-01 19:30", "Asia/Ho_Chi_Minh"), time);
  assert.equal(parseDateInput("2026-07-01 08:30", "America/New_York"), time);
  assert.equal(parseDateInput("2026-07-01 12:30"), time);
  assert.equal(parseDateInput("2026-07-01T12:30:00Z", "Asia/Ho_Chi_Minh"), time);
  assert.equal(parseDateInput("   "), null);
});

test("date inputs round-trip across a daylight-saving change", () => {
  const winter = Date.UTC(2026, 0, 15, 15, 0) / 1000;
  assert.equal(formatDateInput(winter, "America/New_York"), "2026-01-15 10:00");
  assert.equal(parseDateInput("2026-01-15 10:00", "America/New_York"), winter);
});

function gesture(overrides: Partial<PaneGesture> = {}): PaneGesture {
  return {
    ...capturePaneGesture({
      clientX: 100,
      clientY: 200,
      screenX: 100,
      screenY: 200,
      button: 0,
      pointerId: 1,
      pointerType: "mouse",
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
    }),
    ...overrides,
  };
}

const at = (clientX: number, clientY: number) => ({
  clientX,
  clientY,
  screenX: clientX,
  screenY: clientY,
});

test("buttonsMask maps a pressed button to its buttons bit", () => {
  assert.deepEqual([0, 1, 2, 3, 4].map(buttonsMask), [1, 4, 2, 8, 16]);
});

test("panReplayPoints gives lightweight-charts its three drag moves", () => {
  const points = panReplayPoints(at(100, 200), at(40, 210));
  assert.deepEqual(
    points.map((point) => [point.clientX, point.clientY]),
    [[95, 200], [94, 200], [34, 210]],
  );
  const vertical = panReplayPoints(at(100, 200), at(102, 260));
  assert.deepEqual(
    vertical.map((point) => [point.clientX, point.clientY]),
    [[100, 205], [100, 206], [102, 266]],
  );
});

test("a click on an inactive pane replays press, release and click", () => {
  const steps = paneGestureSteps(gesture({ released: true }));
  assert.deepEqual(
    steps.map((group) => group.map((event) => event.type)),
    [["pointerdown", "mousedown"], ["pointerup", "mouseup", "click"]],
  );
});

test("a held press replays only the press", () => {
  const steps = paneGestureSteps(gesture());
  assert.deepEqual(steps.map((group) => group.map((event) => event.type)), [
    ["pointerdown", "mousedown"],
  ]);
  assert.equal(steps[0]![0]!.buttons, 1);
});

test("a drag replays three frame-spaced moves and no click", () => {
  const steps = paneGestureSteps(gesture({ released: true, moveTo: at(160, 200) }));
  assert.deepEqual(
    steps.map((group) => group.map((event) => event.type)),
    [
      ["pointerdown", "mousedown"],
      ["pointermove", "mousemove"],
      ["pointermove", "mousemove"],
      ["pointermove", "mousemove"],
      ["pointerup", "mouseup"],
    ],
  );
  assert.equal(steps[4]![0]!.at.clientX, 166);
  assert.equal(steps[4]![0]!.buttons, 0);
});

test("a right press opens the context menu", () => {
  const held = paneGestureSteps(gesture({ button: 2 }));
  assert.deepEqual(held[0]!.map((event) => event.type), [
    "pointerdown",
    "mousedown",
    "contextmenu",
  ]);
  assert.equal(held[0]![0]!.buttons, 2);
  const released = paneGestureSteps(gesture({ button: 2, released: true }));
  assert.deepEqual(released.at(-1)!.map((event) => event.type), [
    "pointerup",
    "mouseup",
    "contextmenu",
  ]);
});
