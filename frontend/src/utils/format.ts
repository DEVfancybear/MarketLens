import { TF_SECONDS, type Timeframe } from '@/types';

/** Format a price with a fixed precision and thousands separators. */
// `toLocaleString` with options builds a new Intl.NumberFormat per call; the
// HUD, legends and price labels format on every live tick, so keep one per
// precision (same output, same RangeError for an invalid precision).
const priceFormats = new Map<number, Intl.NumberFormat>();

export function fmtPrice(value: number, precision = 2): string {
  if (!Number.isFinite(value)) return '—';
  let format = priceFormats.get(precision);
  if (!format) {
    format = new Intl.NumberFormat('en-US', {
      minimumFractionDigits: precision,
      maximumFractionDigits: precision,
    });
    priceFormats.set(precision, format);
  }
  return format.format(value);
}

/** Signed percentage with 2 decimals. */
export function fmtPct(value: number): string {
  if (!Number.isFinite(value)) return '—';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(2)}%`;
}

/** Signed currency, e.g. -$1,234.56. */
export function fmtMoney(value: number, precision = 2): string {
  if (!Number.isFinite(value)) return '—';
  const sign = value < 0 ? '-' : '';
  return `${sign}$${Math.abs(value).toLocaleString('en-US', {
    minimumFractionDigits: precision,
    maximumFractionDigits: precision,
  })}`;
}

/** R-multiple, e.g. 2.4R. */
export function fmtR(value: number): string {
  if (!Number.isFinite(value)) return '—';
  return `${value >= 0 ? '' : ''}${value.toFixed(2)}R`;
}

export function tfSeconds(tf: Timeframe): number {
  return TF_SECONDS[tf];
}
