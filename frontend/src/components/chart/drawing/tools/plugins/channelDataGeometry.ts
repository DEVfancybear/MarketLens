import type { Drawing, Point } from "../../../../../types";

export interface ChannelDataLine {
  a: Point;
  b: Point;
}

/**
 * Canonical channel line in chart data coordinates.
 *
 * The third anchor defines a second line through itself with the same
 * price/time slope as the baseline. Rendering and technical-alert snapshots
 * both consume this function so a viewport or scale change cannot make the
 * visible boundary diverge from the armed boundary.
 */
export function channelDataLine(
  drawing: Pick<Drawing, "points">,
  ratio: number,
): ChannelDataLine | null {
  const [first, second, offsetAnchor] = drawing.points;
  if (
    !first ||
    !second ||
    !offsetAnchor ||
    first.time === second.time ||
    !Number.isFinite(ratio)
  ) {
    return null;
  }
  const slope = (second.price - first.price) / (second.time - first.time);
  const baselineAtOffsetTime = first.price + slope * (offsetAnchor.time - first.time);
  const offset = (offsetAnchor.price - baselineAtOffsetTime) * ratio;
  const a = { ...first, price: first.price + offset };
  const b = { ...second, price: second.price + offset };
  return [a.price, b.price].every(Number.isFinite) ? { a, b } : null;
}

/** Price from a parallel channel's first line to its second one. */
export function channelPriceOffset(points: readonly Point[]): number | null {
  const [first, second, third] = points;
  if (!first || !second || !third) return null;
  if (third.time === first.time) return third.price - first.price;
  const baseline = channelDataLine({ points: [first, second, third] }, 0);
  const parallel = channelDataLine({ points: [first, second, third] }, 1);
  return baseline && parallel ? parallel.a.price - baseline.a.price : null;
}

/** A parallel channel as it is kept: the third point on the first one's bar, `offset` away from it. */
export function channelPoints(first: Point, second: Point, offset: number): Point[] {
  return [{ ...first }, { ...second }, { time: first.time, price: first.price + offset }];
}

/**
 * Flat top/bottom and Disjoint channel in data coordinates. Line 1 runs A-B;
 * line 2 runs from A.time to B.time and ends at C's price on the right. Flat:
 * line 2 is horizontal. Disjoint: its left end rises by (A - B), mirroring
 * line 1. The renderer, hit testing and alerts all read these two lines.
 */
export function twoLineChannelDataLines(
  drawing: Pick<Drawing, "points">,
  mode: "flat" | "mirrored",
): { first: ChannelDataLine; second: ChannelDataLine } | null {
  const [first, second, third] = drawing.points;
  if (!first || !second || !third) return null;
  const rise = mode === "mirrored" ? second.price - first.price : 0;
  return {
    first: { a: { time: first.time, price: first.price }, b: { time: second.time, price: second.price } },
    second: {
      a: { time: first.time, price: third.price + rise },
      b: { time: second.time, price: third.price },
    },
  };
}

/**
 * TradingView Fib Channel level in data coordinates: the A-B segment shifted
 * by `ratio` times the A->C offset (level 0 is A-B, level 1 starts at C).
 * The renderer applies the same shift in screen space.
 */
export function fibChannelDataLine(
  drawing: Pick<Drawing, "points">,
  ratio: number,
): ChannelDataLine | null {
  const [first, second, third] = drawing.points;
  if (!first || !second || !third || first.time === second.time || !Number.isFinite(ratio)) {
    return null;
  }
  const dt = (third.time - first.time) * ratio;
  const dp = (third.price - first.price) * ratio;
  const a = { time: first.time + dt, price: first.price + dp };
  const b = { time: second.time + dt, price: second.price + dp };
  return [a.time, b.time, a.price, b.price].every(Number.isFinite) ? { a, b } : null;
}
