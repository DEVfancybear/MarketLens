/**
 * One chevron / arrow-key step of tradingview.com's number field (measured on
 * the indicator dialog, 2026-12-11): +-step from the current value (70 -> 71),
 * kept inside min / max, without float noise. Shift does not change the step.
 * Text that is not a number steps from min, else 0.
 */
export function stepTvNumber(
  text: string,
  direction: 1 | -1,
  step = 1,
  min?: number,
  max?: number,
): number {
  const parsed = Number(text);
  const current = text.trim() !== "" && Number.isFinite(parsed) ? parsed : min ?? 0;
  const decimals = Math.max(decimalPlaces(current), decimalPlaces(step));
  let next = Number((current + direction * step).toFixed(decimals));
  if (min != null && next < min) next = min;
  if (max != null && next > max) next = max;
  return next;
}

function decimalPlaces(value: number): number {
  const text = String(value);
  const exponent = text.match(/e-(\d+)$/);
  if (exponent) return Number(exponent[1]);
  const dot = text.indexOf(".");
  return dot < 0 ? 0 : text.length - dot - 1;
}
