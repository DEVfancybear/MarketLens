import assert from "node:assert/strict";
import test from "node:test";
import { barsFrom, timeAtBar } from "../../src/services/barTimes";
import { lastBarAnswer, withLastBarDrawings } from "../../src/services/lastBarDrawings";
import { seriesThroughCutoff } from "../../src/components/chart/indicatorDrawingBatch";
import { placeLabels } from "../../src/components/chart/pineLabelPrimitive";
import type { Candle, IndicatorOverlayLabel, IndicatorResult, IndicatorSeries } from "../../src/types";

// Ten bars of 10 s; the weekend before the last three is longer.
const bars: Candle[] = [10, 20, 30, 40, 50, 60, 70, 180, 190, 200].map((time) => ({
  time, open: time, high: time + 5, low: time - 5, close: time, volume: 1,
}));
const label = (time: number, look: Partial<IndicatorOverlayLabel> = {}): IndicatorOverlayLabel =>
  ({ key: `l${time}`, price: 1, text: "", color: "#000000", time, ...look });
const marks = (times: number[], mark: Partial<IndicatorSeries["mark"]> = {}): IndicatorSeries => ({
  key: "marks", type: "marks", color: "#ff0000", data: times.map((time) => ({ time, value: 1 })), mark: { kind: "shape", ...mark },
});
const line = (from: number, to: number, more: Partial<IndicatorSeries> = {}): IndicatorSeries => ({
  key: `line:${from}`, type: "line", drawing: "line", color: "#ff0000", data: [{ time: from, value: 1 }, { time: to, value: 2 }], ...more,
});
/** The answer up to 70, compared with one up to 40. Each knows only the bars up to its own last one. */
const answer = (next: Partial<IndicatorResult>, before: Partial<IndicatorResult>, [to, from] = [70, 40]): IndicatorResult =>
  withLastBarDrawings(upTo(to, next), upTo(from, before));
const upTo = (cutoff: number, result: Partial<IndicatorResult>) =>
  lastBarAnswer({ id: "x", series: [], ...result }, bars.filter(({ time }) => time <= cutoff), cutoff);
const moving = (items: readonly { movesWith?: number }[]) => items.map(({ movesWith }) => movesWith ?? 0);

test("bars are counted over a weekend, and in steps after the last one", () => {
  assert.equal(barsFrom(bars, 9, 70), -3);
  assert.equal(barsFrom(bars, 6, 90), 2, "the script knew no weekend after its last bar");
  assert.equal(timeAtBar(bars, 7), 180);
  assert.equal(timeAtBar(bars, 11), 220);
});

test("a label for the last bar moves on, a signal stays", () => {
  const labels = (last: number, ...signals: number[]) => [...signals.map((time) => label(time, { text: "signal" })), label(last, { text: `${last}` })];
  assert.deepEqual(moving(answer({ labels: labels(70, 20) }, { labels: labels(40, 20) }).labels!), [0, 70]);
  // A signal on the last bar of either step, beside the label.
  assert.deepEqual(moving(answer({ labels: labels(70, 20, 40) }, { labels: labels(40, 20, 40) }).labels!), [0, 0, 70]);
  assert.deepEqual(moving(answer({ labels: labels(70, 20, 70) }, { labels: labels(40, 20) }).labels!), [0, 0, 70]);
  // Signals alone: the first is still there.
  assert.deepEqual(moving(answer({ labels: [label(40), label(70)] }, { labels: [label(40)] }).labels!), [0, 0]);
  // Beside the last bar, before it or after it, and without a time, which is the last bar.
  // The one after the last bar before stands where the last bar is now: its price tells them apart.
  const around = (last: number) => [label(last - 20), label(last + 30, { ahead: 3 }), { ...label(0), time: undefined }].map((item) => ({ ...item, price: last }));
  assert.deepEqual(moving(answer({ labels: around(70) }, { labels: around(40) }).labels!), [70, 70, 70]);
});

test("lines, boxes and outputs on the last bars alone move on", () => {
  const future = { futureExtension: { bars: 4, value: 1 } };
  const series = (last: number): IndicatorSeries[] => [
    line(last - 20, last),
    line(last, last, future),
    line(10, last), // extended to the last bar: only its end moves
    marks([last]),
    { ...marks([10, 20, 30, last]), key: "signals" },
    { ...marks([last], { offset: 2, ahead: [{ time: last + 20, value: 1 }] }), key: "ahead" },
    { key: "plot", type: "line", plot: true, color: "#0000ff", data: bars.filter(({ time }) => time <= last).map(({ time }) => ({ time, value: 1 })) },
    { key: "guide", color: "#0000ff", extendToVisibleRange: true, data: [{ time: last, value: 1 }] },
  ];
  assert.deepEqual(moving(answer({ series: series(70) }, { series: series(40) }).series), [70, 70, 0, 70, 0, 70, 0, 0]);
  // Two lines that go on to the last bar and start as many bars apart as the step has.
  const levels = (last: number) => [line(10, last), line(40, last, { data: [{ time: 40, value: 3 }, { time: last, value: 3 }] })];
  assert.deepEqual(moving(answer({ series: levels(70) }, { series: levels(40) }).series), [0, 0]);
  // show_last = 3 over a step of one bar: two marks stayed.
  const one = answer({ series: [marks([30, 40, 50])] }, { series: [marks([20, 30, 40])] }, [50, 40]);
  assert.deepEqual(moving(one.series), [0]);
});

test("a step back is compared with the later answer", () => {
  const labels = (last: number, ...signals: number[]) => [...signals.map((time) => label(time, { text: "signal" })), label(last, { text: `${last}` })];
  const back = answer({ labels: labels(40, 20, 40), series: [marks([40]), line(20, 40), line(10, 40)] },
    { labels: labels(70, 20, 40, 60), series: [marks([70]), line(50, 70), line(10, 70)] }, [40, 70]);
  assert.deepEqual([moving(back.labels!), moving(back.series)], [[0, 0, 40], [40, 40, 0]]);
});

test("an answer for the same bar tells nothing, and a note once made stays", () => {
  const result: IndicatorResult = { id: "x", series: [], labels: [label(40)] };
  for (const cutoff of [40, 45]) {
    assert.equal(withLastBarDrawings(lastBarAnswer(result, bars, 40), lastBarAnswer({ ...result, labels: [label(70)] }, bars, cutoff)), result);
  }
  const noted = answer({ labels: [label(40)] }, { labels: [label(70)] }, [40, 70]);
  assert.equal(answer(noted, { labels: [label(60)] }, [40, 60]).labels![0], noted.labels![0]);
  const whole = lastBarAnswer(noted, bars, 40);
  assert.equal(withLastBarDrawings(whole, upTo(60, { labels: [label(60)] })), noted, "the same result");
});

test("what moves with the last bar stands at the last one drawn", () => {
  const at = (item: IndicatorOverlayLabel, cutoff: number) =>
    placeLabels([{ ...item, movesWith: 70 }], bars, cutoff).map(({ time, ahead, label: { price } }) => [time, ahead, price]);
  assert.deepEqual(at(label(70), 50), [[50, 0, 1]]);
  assert.deepEqual(at(label(70), 70), [[70, 0, 1]]);
  assert.deepEqual(at(label(50), 40), [[20, 0, 1]], "two bars before");
  assert.deepEqual(at(label(100, { ahead: 3 }), 60), [[60, 3, 1]]);
  assert.deepEqual(at(label(50), 20), [], "before the first bar");
  // The answer for the next step is on its way: the bars drawn are later than its last one.
  assert.deepEqual(at(label(70), 180), [[180, 0, 1]]);
  assert.deepEqual(at(label(100, { ahead: 3 }), 200), [[200, 3, 1]]);
  assert.deepEqual(at(label(70, { yloc: "abovebar" }), 50), [[50, 0, 55]], "on the high of its bar");
  // One that does not move waits for its bar.
  assert.deepEqual(placeLabels([label(70)], bars, 50), []);

  const shown = (series: IndicatorSeries, cutoff: number) => seriesThroughCutoff([{ ...series, movesWith: 70 }], bars, cutoff)[0];
  assert.deepEqual(shown(line(50, 70), 60).data, [{ time: 40, value: 1 }, { time: 60, value: 2 }]);
  const mark = shown(marks([60, 70], { location: "belowbar", ahead: [{ time: 80, value: 1 }] }), 50);
  assert.deepEqual([mark.data, mark.mark!.ahead], [[{ time: 40, value: 35 }, { time: 50, value: 45 }], [{ time: 60, value: 45 }]]);
  const polyline = { ...line(70, 70), drawing: "polyline" as const, data: [{ time: 70, value: 1 }], path: { bars: [-2, 0], prices: [1, 2] } };
  assert.deepEqual([shown(polyline, 40).data[0].time, shown(polyline, 40).path], [40, polyline.path], "keeps its shape");
  const whole = [{ ...line(50, 70), movesWith: 70 }];
  assert.equal(seriesThroughCutoff(whole, bars, 70), whole);
});
