/** Shared by the cycle tools: a two-point step repeated over the pane. */

/**
 * Indexes k for which `origin + k * step` lies in [from, to], in ascending
 * order. Null when the step is too small to repeat (both points on one bar).
 */
export function repetitionRange(
  origin: number,
  step: number,
  from: number,
  to: number,
): { first: number; last: number } | null {
  if (Math.abs(step) < 0.5) return null;
  const a = (from - origin) / step;
  const b = (to - origin) / step;
  return { first: Math.ceil(Math.min(a, b)), last: Math.floor(Math.max(a, b)) };
}
