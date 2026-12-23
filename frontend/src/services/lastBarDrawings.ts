import type { Candle, IndicatorOverlayLabel, IndicatorResult, IndicatorSeries, LinePoint } from "@/types";
import { barIndexAt, barsFrom, timeAtBar } from "./barTimes";

/**
 * What a script draws for its last bar alone (`if barstate.islast` with `label.new(bar_index, ...)`,
 * `plotshape(barstate.islast)`, `show_last = 1`) moves on with that bar. In Replay the server answers
 * for a step of several bars at once and the chart draws them one by one, so it has to know what
 * moves: until the step's last bar is drawn, that stands at the last bar drawn (`movesWith`).
 *
 * One answer does not tell a label for the last bar from a signal that happens to be there. Two do:
 * the label is gone from its bar and stands as far from the other last bar, the signal stays.
 */

/** What a script answered for the bars up to its last one, whose index is `last`. */
export interface LastBarAnswer {
  result: IndicatorResult;
  candles: readonly Candle[];
  last: number;
}

/** The answer for the bars up to `cutoff`. */
export function lastBarAnswer(result: IndicatorResult, candles: readonly Candle[], cutoff: number): LastBarAnswer {
  return { result, candles, last: barIndexAt(candles, cutoff) };
}

export function hasSameLastBar(one: LastBarAnswer, other: LastBarAnswer): boolean {
  return one.candles[one.last].time === other.candles[other.last].time;
}

/** A drawing: its bars counted from the script's last one, the time and price it starts at, and its look. */
interface Placed {
  bars: readonly number[];
  start: readonly [time: number, price: number | undefined];
  look: string;
}

/** A label, or a series whose points are the ends of one object rather than the values of bars. */
function isObject(series: IndicatorSeries): boolean {
  return series.drawing !== undefined || series.key.startsWith("stateful:linefill:");
}

function placedLabel(label: IndicatorOverlayLabel, { candles, last }: LastBarAnswer): Placed {
  const time = label.time ?? candles[last].time;
  return {
    bars: [barsFrom(candles, last, time)],
    start: [time, label.price],
    look: JSON.stringify([label.style, label.yloc, label.size, label.text, label.backgroundColor]),
  };
}

function placedObject(series: IndicatorSeries, { candles, last }: LastBarAnswer): Placed {
  const { data, path, futureExtension: future } = series;
  const from = data.length > 0 ? barsFrom(candles, last, data[0].time) : 0;
  const to = data.length > 0 ? barsFrom(candles, last, data[data.length - 1].time) : 0;
  return {
    bars: [from, to, ...(path ? path.bars.map((bar) => from + bar) : []), ...(future ? [future.bars] : [])],
    start: path
      ? [timeAtBar(candles, Math.max(0, last + from + path.bars[0])), path.prices[0]]
      : [data[0]?.time ?? 0, data[0]?.value],
    look: JSON.stringify([series.type, series.drawing, series.color, series.lineWidth, series.lineStyle]),
  };
}

/** Takes a partner of the same key for each of `items` out of `others`. Returns those without one. */
function pair(items: readonly Placed[], others: Set<Placed>, key: (item: Placed) => string): Placed[] {
  const partners = new Map<string, Placed[]>();
  for (const other of others) {
    const same = partners.get(key(other));
    if (same) same.push(other);
    else partners.set(key(other), [other]);
  }
  return items.filter((item) => {
    const partner = partners.get(key(item))?.pop();
    if (partner) others.delete(partner);
    return !partner;
  });
}

/** Those of `items` that move with the last bar: `others` has them as far from its own last bar, not where they are here. */
function movedPlaces(items: readonly Placed[], others: readonly Placed[]): ReadonlySet<Placed> {
  const left = new Set(others);
  // A signal stays where it is, and so does the start of a line that goes on to the last bar.
  // Scripts draw what is for the last bar after their signals.
  const fresh = pair(items, left, ({ start, look }) => [...start, look].join("|")).reverse();
  const sameLook = pair(fresh, left, ({ bars, look }) => [...bars, look].join("|"));
  const without = new Set(pair(sameLook, left, ({ bars }) => bars.join()));
  return new Set(fresh.filter((item) => !without.has(item)));
}

/** All points of an output with values of bars move with the last bar, and none is at the same bar in both answers. */
function pointsMove(series: IndicatorSeries, other: IndicatorSeries | undefined, answer: LastBarAnswer, otherAnswer: LastBarAnswer): boolean {
  if (!other || series.extendToVisibleRange) return false;
  const [here, there] = [series, other].map(({ data, mark }): readonly LinePoint[] => (mark?.ahead ? [...data, ...mark.ahead] : data));
  if (here.length === 0 || here.length !== there.length) return false;
  const bars = ({ candles, last }: LastBarAnswer, { time }: LinePoint) => barsFrom(candles, last, time);
  if (here.some((point, index) => bars(answer, point) !== bars(otherAnswer, there[index]))) return false;
  const times = new Set(there.map(({ time }) => time));
  return !here.some(({ time }) => times.has(time));
}

/**
 * The result of `answer` with a note on everything that moves with the last bar. `other` is an answer of the
 * same script and Replay for another last bar, earlier or later. Returns the same result when it has all notes.
 */
export function withLastBarDrawings(answer: LastBarAnswer, other: LastBarAnswer): IndicatorResult {
  const { result, candles, last } = answer;
  if (hasSameLastBar(answer, other)) return result;
  const labels = new Map(result.labels?.map((label) => [label, placedLabel(label, answer)]));
  const objects = new Map(result.series.filter(isObject).map((series) => [series, placedObject(series, answer)]));
  const movedLabels = movedPlaces([...labels.values()], (other.result.labels ?? []).map((label) => placedLabel(label, other)));
  const movedObjects = movedPlaces([...objects.values()], other.result.series.filter(isObject).map((series) => placedObject(series, other)));
  const otherOutputs = new Map(other.result.series.map((series) => [series.key, series]));
  const moves = (series: IndicatorSeries) => {
    const object = objects.get(series);
    return object ? movedObjects.has(object) : pointsMove(series, otherOutputs.get(series.key), answer, other);
  };
  const movesWith = candles[last].time;
  const series = result.series.map((item) => (item.movesWith == null && moves(item) ? { ...item, movesWith } : item));
  const noted = result.labels?.map((item) => (item.movesWith == null && movedLabels.has(labels.get(item)!) ? { ...item, movesWith } : item));
  const changed = series.some((item, index) => item !== result.series[index]) || noted?.some((item, index) => item !== result.labels![index]);
  return changed ? { ...result, series, ...(noted ? { labels: noted } : {}) } : result;
}
