import { TF_SECONDS, type Timeframe } from '@/types';

/** Format a price with a fixed precision and thousands separators. */
export function fmtPrice(value: number, precision = 2): string {
  if (!Number.isFinite(value)) return '—';
  return value.toLocaleString('en-US', {
    minimumFractionDigits: precision,
    maximumFractionDigits: precision,
  });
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
