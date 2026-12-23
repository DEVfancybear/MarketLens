import type { Candle, IndicatorOverlayLabel, IndicatorResult, IndicatorSeries, LinePoint } from "@/types";
import { barIndexAt, barsFrom } from "./barTimes";

/**
 * What a script draws for its last bar alone (`if barstate.islast` with `label.new(bar_index, ...)`,
 * `plotshape(barstate.islast)`, `show_last = 1`) moves on with that bar. In Replay the server answers
 * for a step of several bars at once and the chart draws them one by one, so it has to know what
 * moves: until the step's last bar is drawn, that stands at the last bar drawn (`movesWith`).
 *
 * One answer does not tell a label for the last bar from a signal that happens to be there. Two do:
 * the label is gone from its bar and stands as far from the new last bar, the signal stays.
 */

/** A drawing: its bars counted from the script's last one, the bar and price it starts at, and its look. */
interface Placed {
  bars: readonly number[];
  start: readonly [bar: number, price: number | undefined];
  look: string;
}

/** A label, or a series whose points are the ends of one object rather than the values of bars. */
function isObject(series: IndicatorSeries): boolean {
  return series.drawing !== undefined || series.key.startsWith("stateful:linefill:");
}

function placedLabel(label: IndicatorOverlayLabel, candles: readonly Candle[], last: number): Placed {
  const bar = label.time === undefined ? 0 : barsFrom(candles, last, label.time);
  return {
    bars: [bar],
    start: [bar, label.price],
    look: JSON.stringify([label.style, label.yloc, label.size, label.text, label.backgroundColor]),
  };
}

function placedObject(series: IndicatorSeries, candles: readonly Candle[], last: number): Placed {
  const { data, path, futureExtension: future } = series;
  const from = data.length > 0 ? barsFrom(candles, last, data[0].time) : 0;
  const to = data.length > 0 ? barsFrom(candles, last, data[data.length - 1].time) : 0;
  return {
    bars: [from, to, ...(path ? path.bars.map((bar) => from + bar) : []), ...(future ? [future.bars] : [])],
    start: path ? [from + path.bars[0], path.prices[0]] : [from, data[0]?.value],
    look: JSON.stringify([series.type, series.drawing, series.color, series.lineWidth, series.lineStyle]),
  };
}

/** Takes a partner of the same key for each of `items` out of `others`. Returns those without one. */
function pair(
  items: readonly Placed[], others: Set<Placed>, key: (item: Placed, moved: number) => string, moved = 0,
): Placed[] {
  const partners = new Map<string, Placed[]>();
  for (const other of others) {
    const same = partners.get(key(other, 0));
    if (same) same.push(other);
    else partners.set(key(other, 0), [other]);
  }
  return items.filter((item) => {
    const partner = partners.get(key(item, moved))?.pop();
    if (partner) others.delete(partner);
    return !partner;
  });
}

/**
 * Those of `next` that moved with the last bar: something that stood as far from it before is gone.
 * `step`: bars between the two last ones.
 */
function movedPlaces(next: readonly Placed[], before: readonly Placed[], step: number): ReadonlySet<Placed> {
  const at = ({ bars }: Placed, moved: number) => bars.map((bar) => bar + moved).join();
  const gone = new Set(before);
  // A signal stays where it is, and so does the start of a line that goes on to the last bar.
  const stays = ({ start: [bar, price], look }: Placed, moved: number) => [bar + moved, price, look].join("|");
  // Scripts draw what is for the last bar after their signals.
  const fresh = pair(next, gone, stays, step).reverse();
  const sameLook = pair(fresh, gone, (item) => [at(item, 0), item.look].join("|"));
  const left = new Set(pair(sameLook, gone, (item) => at(item, 0)));
  return new Set(fresh.filter((item) => !left.has(item)));
}

/** All points of an output with values of bars moved with the last bar, and none stayed. */
function pointsMoved(
  next: IndicatorSeries, before: IndicatorSeries | undefined, candles: readonly Candle[], last: number, lastBefore: number,
): boolean {
  if (!before || next.extendToVisibleRange) return false;
  const [now, then] = [next, before].map(({ data, mark }): readonly LinePoint[] => (mark?.ahead ? [...data, ...mark.ahead] : data));
  if (now.length === 0 || now.length !== then.length) return false;
  if (now.some(({ time }, index) => barsFrom(candles, last, time) !== barsFrom(candles, lastBefore, then[index].time))) return false;
  const times = new Set(then.map(({ time }) => time));
  return !now.some(({ time }) => times.has(time));
}

/**
 * `result`, computed on the bars up to `cutoff`, with a note on everything that moves with the last bar.
 * `before` is the answer for an earlier `cutoff` of the same script and Replay.
 */
export function withLastBarDrawings(
  result: IndicatorResult,
  cutoff: number,
  before: { result: IndicatorResult; cutoff: number },
  candles: readonly Candle[],
): IndicatorResult {
  if (candles.length === 0 || before.cutoff < candles[0].time) return result;
  const [last, lastBefore] = [cutoff, before.cutoff].map((time) => barIndexAt(candles, time));
  if (last <= lastBefore) return result;

  const labels = new Map(result.labels?.map((label) => [label, placedLabel(label, candles, last)]));
  const objects = new Map(result.series.filter(isObject).map((series) => [series, placedObject(series, candles, last)]));
  const movedLabels = movedPlaces(
    [...labels.values()], (before.result.labels ?? []).map((label) => placedLabel(label, candles, lastBefore)), last - lastBefore,
  );
  const movedObjects = movedPlaces(
    [...objects.values()], before.result.series.filter(isObject).map((series) => placedObject(series, candles, lastBefore)), last - lastBefore,
  );
  const outputsBefore = new Map(before.result.series.map((series) => [series.key, series]));
  const moves = (series: IndicatorSeries) => {
    const object = objects.get(series);
    return object ? movedObjects.has(object) : pointsMoved(series, outputsBefore.get(series.key), candles, last, lastBefore);
  };
  const movesWith = candles[last].time;
  return {
    ...result,
    series: result.series.map((series) => (moves(series) ? { ...series, movesWith } : series)),
    ...(result.labels ? {
      labels: result.labels.map((label) => (movedLabels.has(labels.get(label)!) ? { ...label, movesWith } : label)),
    } : {}),
  };
}
