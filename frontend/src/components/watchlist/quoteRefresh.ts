import type { MarketQuote } from "@/types";

/**
 * TradingView refreshes a watchlist row about once a second even for symbols
 * that tick every 100 ms (measured 2026-12-03: ~1.05 s steps on BTCUSDT.P),
 * so each tick flash is readable. Only the row display is throttled; the
 * market-data store and the chart keep every tick.
 */
export const ROW_REFRESH_MS = 1000;

function hasChange(quote: MarketQuote): boolean {
  return Number.isFinite(quote.change) && Number.isFinite(quote.changePct);
}

/**
 * Whether a row shows `next` at once instead of waiting for its refresh slot.
 * The throttle paces ticks, not loading: the first price after a reload (the
 * stream snapshot) and the daily change filling in after its reference
 * arrives are new data, not another tick of the same value.
 */
export function showsQuoteAtOnce(
  shown: MarketQuote | undefined,
  next: MarketQuote | undefined,
): boolean {
  if (shown === undefined || next === undefined) return true;
  if (shown.symbol !== next.symbol) return true;
  return !hasChange(shown) && hasChange(next);
}

/**
 * When the row may show `next`, as a delay from `now` (0 = now). Only a shown
 * price opens a refresh window: an empty row must not delay its first price.
 */
export function quoteRefreshDelay(
  shown: MarketQuote | undefined,
  next: MarketQuote | undefined,
  lastPriceShownAt: number | null,
  now: number,
  intervalMs: number = ROW_REFRESH_MS,
): number {
  if (lastPriceShownAt === null || showsQuoteAtOnce(shown, next)) return 0;
  return Math.max(0, lastPriceShownAt + intervalMs - now);
}
