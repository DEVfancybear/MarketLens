/**
 * Daily change for backend feed quotes (MT5, Binance), the way TradingView's
 * watchlist computes "Chg" and "Chg%": last price minus the close of the
 * previous daily session (Binance: the previous UTC day).
 *
 * Feed ticks carry only bid/ask (or a trade price), so the reference close
 * comes from the feed's D1 history (the same source the chart uses). The reference is the close of the
 * newest D1 bar that had already finished when the quote was printed:
 *  - weekday: yesterday's bar,
 *  - weekend (last tick is Friday): Thursday's bar, like TradingView,
 *  - a stale D1 window that misses today's bar still resolves to yesterday.
 * Bar and tick times share the sidecar's time base, so no server-offset math.
 */
import type { MarketCandle, MarketQuote } from "@/types";

const DAY_SECONDS = 86_400;

export interface DailyChangeReference {
  /** Close of the previous finished daily bar. */
  prevClose: number;
  /** Open time (sec) of the bar `prevClose` belongs to. */
  barTime: number;
  /** Quote time (sec) from which a newer finished bar exists and the reference must be reloaded. */
  validUntil: number;
}

export function quoteTimeSeconds(quote: Pick<MarketQuote, "timestamp">): number {
  return quote.timestamp >= 100_000_000_000 ? quote.timestamp / 1000 : quote.timestamp;
}

/** Resolve the previous-session close for a quote printed at `quoteTime` (sec). */
export function dailyChangeReference(
  dailyBars: readonly Pick<MarketCandle, "time" | "close">[],
  quoteTime: number,
): DailyChangeReference | null {
  let best: Pick<MarketCandle, "time" | "close"> | null = null;
  for (const bar of dailyBars) {
    if (!Number.isFinite(bar.close) || bar.close <= 0) continue;
    if (bar.time + DAY_SECONDS > quoteTime) continue;
    if (!best || bar.time > best.time) best = bar;
  }
  if (!best) return null;
  return {
    prevClose: best.close,
    barTime: best.time,
    validUntil: best.time + 2 * DAY_SECONDS,
  };
}

export function referenceCoversQuote(
  reference: DailyChangeReference,
  quoteTime: number,
): boolean {
  return quoteTime < reference.validUntil;
}

/** Fill `change` / `changePct` from the reference; unknown change stays NaN ("—" in the UI). */
export function withDailyChange(
  quote: MarketQuote,
  reference: DailyChangeReference | null | undefined,
): MarketQuote {
  if (!reference || !Number.isFinite(quote.last)) {
    return { ...quote, change: Number.NaN, changePct: Number.NaN, prevClose: undefined };
  }
  const change = quote.last - reference.prevClose;
  return {
    ...quote,
    change,
    changePct: (change / reference.prevClose) * 100,
    prevClose: reference.prevClose,
  };
}
