import { closedBars } from "./formingBar";

export interface IndicatorWritePoint {
  time: number;
  value: number;
  color?: string;
  base?: number;
  gradient?: IndicatorWritePoint;
  /** plotcandle() and plotbar(): the other prices of the bar whose close is `value`. */
  open?: number;
  high?: number;
  low?: number;
  borderColor?: string;
  wickColor?: string;
}

export type IndicatorSeriesWritePlan = "none" | "update-latest" | "append" | "replace";

function pointsEqual(a: IndicatorWritePoint, b: IndicatorWritePoint): boolean {
  return a.time === b.time && a.value === b.value && a.color === b.color && a.base === b.base &&
    (a.gradient === b.gradient || (!!a.gradient && !!b.gradient && pointsEqual(a.gradient, b.gradient))) &&
    a.open === b.open && (a.open === undefined ||
      (a.high === b.high && a.low === b.low && a.borderColor === b.borderColor && a.wickColor === b.wickColor));
}

function prefixEqual(
  previous: readonly IndicatorWritePoint[],
  next: readonly IndicatorWritePoint[],
  count: number,
) {
  for (let index = 0; index < count; index += 1) {
    if (!pointsEqual(previous[index], next[index])) return false;
  }
  return true;
}

export interface IndicatorSeriesWrite {
  plan: IndicatorSeriesWritePlan;
  /** For "update-latest" / "append": write `next[from..]` with `series.update`. */
  from: number;
}

/**
 * Longest changed tail written point by point. A runtime result can land a few
 * bars behind the chart (requests are serialized per indicator), so the tail
 * may hold more than one new bar; anything longer is cheaper as one setData.
 */
export const MAX_INDICATOR_TAIL_WRITES = 64;

const NO_WRITE: IndicatorSeriesWrite = { plan: "none", from: 0 };

/**
 * Selects the cheapest correct Lightweight Charts write for derived data.
 * Point-by-point updates are safe only when every point before the previous
 * latest one is value-equal; custom/Pine outputs therefore fall back to
 * replacement whenever historical output changes.
 */
export function resolveIndicatorSeriesWrite(
  previous: readonly IndicatorWritePoint[],
  next: readonly IndicatorWritePoint[],
): IndicatorSeriesWrite {
  if (previous === next) return NO_WRITE;
  const added = next.length - previous.length;
  if (previous.length === 0) {
    return next.length === 0 ? NO_WRITE : { plan: "replace", from: 0 };
  }
  if (added < 0 || added > MAX_INDICATOR_TAIL_WRITES) return { plan: "replace", from: 0 };
  const lastIndex = previous.length - 1;
  const before = closedBars(previous);
  const after = closedBars(next);
  if (before !== after && !prefixEqual(before, after, lastIndex)) {
    return { plan: "replace", from: 0 };
  }
  if (pointsEqual(previous[lastIndex], next[lastIndex])) {
    return added === 0 ? NO_WRITE : { plan: "append", from: previous.length };
  }
  if (previous[lastIndex].time !== next[lastIndex].time) return { plan: "replace", from: 0 };
  return { plan: added === 0 ? "update-latest" : "append", from: lastIndex };
}

/**
 * An empty native pane has no price range. Its first real write must restore
 * autoscale explicitly so the series is visible immediately even when the
 * pane inherited a transient/manual scale state during creation.
 */
export function shouldInitializeIndicatorPaneAutoScale(
  previous: readonly IndicatorWritePoint[],
  next: readonly IndicatorWritePoint[],
): boolean {
  return previous.length === 0 && next.length > 0;
}

/**
 * True when two candle arrays hold the same bar times. A live tick replaces
 * only the forming bar, so the store shares every other candle object and this
 * check is a pointer walk. Indicator projections depend on bar times only, so
 * an unchanged runtime result can keep its projected points across ticks.
 */
export function candleTimesUnchanged(
  previous: readonly { time: number }[],
  next: readonly { time: number }[],
): boolean {
  const left = closedBars(previous);
  const right = closedBars(next);
  if (left === right) return true;
  if (left.length !== right.length) return false;
  for (let index = 0; index < right.length; index += 1) {
    const before = left[index];
    const after = right[index];
    if (before !== after && before.time !== after.time) return false;
  }
  return true;
}

export interface IndicatorResultEntry<Config = unknown, Result = unknown> {
  cfg: Config;
  result: Result;
}

/**
 * Return `previous` when `next` holds the same config and result objects in
 * the same order. Runtime results are immutable cache snapshots, so identity
 * equality means nothing to redraw; consumers keyed on the array then skip work.
 */
export function reuseIndicatorResultEntries<Entry extends IndicatorResultEntry>(
  previous: readonly Entry[],
  next: Entry[],
): Entry[] {
  if (previous.length !== next.length) return next;
  for (let index = 0; index < next.length; index += 1) {
    if (
      previous[index].cfg !== next[index].cfg ||
      previous[index].result !== next[index].result
    ) {
      return next;
    }
  }
  return previous as Entry[];
}
