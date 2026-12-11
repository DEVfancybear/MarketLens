/**
 * TradingView series legend text (measured 2026-12-09 on its dark chart):
 * "U.S. Dollar / Swiss Franc · 15 · OANDA  O… H… L… C… +0.00017 (+0.02%)".
 * Minute intervals are bare numbers, hours "1h", days/weeks/months "1D/1W/1M".
 */
export function legendIntervalLabel(timeframe: string): string {
  const match = /^(\d+)([mHDWM])$/.exec(timeframe);
  if (!match) return timeframe;
  const [, count, unit] = match;
  if (unit === "m") return count;
  if (unit === "H") return `${count}h`;
  return `${count}${unit}`;
}

const fixedFormats = new Map<number, Intl.NumberFormat>();

/** Cached per digit count: this runs on every crosshair move. */
function fixed(value: number, digits: number): string {
  let format = fixedFormats.get(digits);
  if (!format) {
    format = new Intl.NumberFormat("en-US", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
    fixedFormats.set(digits, format);
  }
  return format.format(value);
}

/** Change of a bar against the previous bar's close, e.g. "+0.00017 (+0.02%)"; U+2212 for a fall. */
export function legendChangeText(
  close: number,
  previousClose: number | undefined,
  precision: number,
): string | null {
  if (
    previousClose === undefined ||
    !Number.isFinite(close) ||
    !Number.isFinite(previousClose) ||
    previousClose === 0
  ) {
    return null;
  }
  const factor = 10 ** precision;
  const change = Math.round((close - previousClose) * factor) / factor;
  const pct = Math.round((change / previousClose) * 10000) / 100;
  const signed = (value: number, digits: number) => {
    const text = fixed(Math.abs(value), digits);
    if (value > 0) return `+${text}`;
    if (value < 0) return `−${text}`;
    return text;
  };
  return `${signed(change, precision)} (${signed(pct, 2)}%)`;
}
