import assert from "node:assert/strict";
import { test } from "node:test";
import type { IChartApi, ISeriesApi, UTCTimestamp } from "lightweight-charts";
import {
  crosshairTimeToTimestamp,
  moveCrosshair,
  subscribeCrosshair,
  type CrosshairBar,
} from "../../src/components/chart/crosshairSynchronization";

test("crosshair synchronization preserves intraday UTC timestamps", () => {
  assert.equal(
    crosshairTimeToTimestamp(1_704_067_200 as UTCTimestamp),
    1_704_067_200,
  );
});

test("crosshair synchronization normalizes business days and date strings", () => {
  assert.equal(
    crosshairTimeToTimestamp({ year: 2024, month: 1, day: 2 }),
    Date.UTC(2024, 0, 2) / 1000,
  );
  assert.equal(
    crosshairTimeToTimestamp("2024-01-02"),
    Date.UTC(2024, 0, 2) / 1000,
  );
});

test("crosshair synchronization rejects missing and invalid values", () => {
  assert.equal(crosshairTimeToTimestamp(null), null);
  assert.equal(crosshairTimeToTimestamp(undefined), null);
  assert.equal(crosshairTimeToTimestamp("not-a-date"), null);
});

/** Ten one-minute bars, bars 2-7 visible. Like the library, setCrosshairPosition fires no event. */
function crosshairChart() {
  const bars = Array.from({ length: 10 }, (_, index) => ({ time: index * 60, open: 1, high: 1, low: 1, close: index }));
  const subscribers = new Set<(param: unknown) => void>();
  const positions: unknown[][] = [];
  const candleSeries = {
    dataByIndex: (index: number) => bars[index] ?? null,
  } as unknown as ISeriesApi<"Candlestick">;
  const chart = {
    subscribeCrosshairMove: (listener: (param: unknown) => void) => subscribers.add(listener),
    unsubscribeCrosshairMove: (listener: (param: unknown) => void) => subscribers.delete(listener),
    setCrosshairPosition: (...position: unknown[]) => positions.push(position),
    timeScale: () => ({
      timeToIndex: (time: number) => Math.min(bars.length - 1, Math.max(0, Math.round(time / 60))),
      getVisibleLogicalRange: () => ({ from: 2.4, to: 6.6 }),
    }),
  } as unknown as IChartApi;
  return { bars, candleSeries, chart, positions, subscribers };
}

test("a crosshair moved by a gesture is reported like a mouse move", () => {
  const { bars, candleSeries, chart, positions, subscribers } = crosshairChart();
  const seen: CrosshairBar[] = [];
  const unsubscribe = subscribeCrosshair(chart, candleSeries, (at) => seen.push(at));

  for (const listener of subscribers) {
    listener({ time: bars[3].time, logical: 3, seriesData: new Map([[candleSeries, bars[3]]]) });
  }
  moveCrosshair(chart, 1.5, bars[5].time as UTCTimestamp, candleSeries);
  assert.deepEqual(positions, [[1.5, bars[5].time, candleSeries]]);
  assert.deepEqual(seen, [
    { time: bars[3].time, logical: 3, bar: bars[3] },
    { time: bars[5].time, logical: 5, bar: bars[5] },
  ]);

  // Dragged past the pane edge: the lines stop at the last visible bar, so do the values.
  moveCrosshair(chart, 1.5, bars[9].time as UTCTimestamp, candleSeries);
  assert.equal(seen.at(-1)?.logical, 7);

  unsubscribe();
  moveCrosshair(chart, 1.5, bars[4].time as UTCTimestamp, candleSeries);
  assert.equal(seen.length, 3);
  assert.equal(subscribers.size, 0);
  assert.equal(positions.length, 3);
});

test("past the data the pane places the crosshair at the pointer itself", () => {
  const { bars, candleSeries, chart, positions } = crosshairChart();
  const events: { type: string; clientX: number; clientY: number; sourceCapabilities?: unknown }[] = [];
  const upperCanvas = { dispatchEvent: (event: (typeof events)[number]) => events.push(event) };
  const paneRow = { children: [{}, { querySelectorAll: () => [{}, upperCanvas] }, {}] };
  let row: typeof paneRow | null = paneRow;
  Object.assign(candleSeries, { getPane: () => ({ getHTMLElement: () => row }) });
  const scope = globalThis as { MouseEvent?: unknown; window?: unknown };
  const before = { MouseEvent: scope.MouseEvent, window: scope.window };
  scope.window = {};
  scope.MouseEvent = class {
    constructor(readonly type: string, init: object) { Object.assign(this, init); }
  };
  try {
    const seen: CrosshairBar[] = [];
    subscribeCrosshair(chart, candleSeries, (at) => seen.push(at));
    const pointer = { clientX: 700, clientY: 90 };
    const move = (time: number) => moveCrosshair(chart, 1.5, time as UTCTimestamp, candleSeries, pointer);

    move(bars[5].time);
    assert.equal(positions.length, 1, "over the bars the library is told the bar, without a hit test");
    assert.equal(events.length, 0);

    move(bars[9].time + 180);
    move(bars[0].time - 180);
    assert.equal(positions.length, 1);
    assert.deepEqual(events.map(({ type, clientX, clientY }) => [type, clientX, clientY]), [
      ["mouseenter", 700, 90],
      ["mouseenter", 700, 90],
    ]);
    assert.deepEqual(events[0].sourceCapabilities, { firesTouchEvents: false });
    assert.equal(seen.length, 1, "the pane reports these moves with its own event");

    row = null;
    move(bars[9].time + 180);
    assert.equal(positions.length, 2, "without a pane on screen it stays on the nearest bar");
  } finally {
    Object.assign(scope, before);
  }
});
