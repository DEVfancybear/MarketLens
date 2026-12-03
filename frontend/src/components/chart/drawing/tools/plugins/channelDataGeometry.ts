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
