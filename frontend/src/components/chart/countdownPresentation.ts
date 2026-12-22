/**
 * TradingView bar-close countdown: two-digit fields ("00:38", "04:05:06"), and
 * from a day on only days and hours, rounded up. Measured on tradingview.com
 * 2026-12-22: 1 day 3:29 before the close reads "1d 4h", 1 day 23:29 "2d 0h".
 */
export function formatCountdown(remaining: number): string {
  if (!Number.isFinite(remaining) || remaining <= 0) return "00:00";

  const wholeSeconds = Math.floor(remaining);
  if (wholeSeconds >= 86400) {
    const hours = Math.ceil(wholeSeconds / 3600);
    return `${Math.floor(hours / 24)}d ${hours % 24}h`;
  }
  const h = Math.floor(wholeSeconds / 3600);
  const m = Math.floor((wholeSeconds % 3600) / 60);
  const s = wholeSeconds % 60;
  const pad = (value: number) => String(value).padStart(2, "0");

  return h === 0 ? `${pad(m)}:${pad(s)}` : `${pad(h)}:${pad(m)}:${pad(s)}`;
}
