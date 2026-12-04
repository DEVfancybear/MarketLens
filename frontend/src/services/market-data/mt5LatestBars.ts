/**
 * Authoritative refresh of the newest MT5 bars for one chart series.
 *
 * Shared by the active chart (`useMarketData`) and the other panes of a
 * multi-chart layout (`ChartLayoutWorkspace`): both read a small latest window
 * through to the current MT5 bar, merge it over the tick-moved tail, and fall
 * back to a full window replacement when the cached tail is not contiguous
 * with the fresh bars (stale warm-up window, tab asleep for a long time).
 */
import { MAX_CANDLES_PER_SERIES, getMarketDataState } from "@/store/marketDataStore";
import { invalidateIndicatorHistoryContext } from "@/services/indicatorRuntimeCache";
import type { Timeframe } from "@/types";
import { hasDiscontinuousHistoryTail } from "./candleSeries";
import { getHistoricalDataService } from "./HistoricalDataService";
import { getMarketDataService } from "./MarketDataService";
import {
  initialHistoryBars,
  mt5RefreshBars,
  mt5TailContinuitySeconds,
} from "./historyPolicy";
import { canPublishMt5HistoryPage, mt5HistoryFreshnessError } from "./mt5HistoryFreshness";

/** The latest window could not be verified as current; retry with a full window. */
export class Mt5HistoryNotPublishableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "Mt5HistoryNotPublishableError";
  }
}

export async function refreshMt5LatestBars(
  symbol: string,
  timeframe: Timeframe,
  options: { signal?: AbortSignal; fullWindow?: boolean } = {},
): Promise<"merged" | "replaced"> {
  const { signal } = options;
  const history = getHistoricalDataService();
  const marketData = getMarketDataState();
  // An empty series needs a full window, not only the newest few bars.
  const fullWindow =
    options.fullWindow === true || marketData.getCandles(symbol, timeframe).length === 0;
  const requestedAt = Date.now();
  const page = await history.loadHistoryPage(
    { symbol, timeframe, limit: mt5RefreshBars(timeframe, fullWindow), refresh: true },
    { signal },
  );
  if (!canPublishMt5HistoryPage(page)) {
    throw new Mt5HistoryNotPublishableError(mt5HistoryFreshnessError(page, symbol, timeframe));
  }

  const current = marketData.getCandles(symbol, timeframe);
  let result: "merged" | "replaced";
  if (hasDiscontinuousHistoryTail(current, page.candles, mt5TailContinuitySeconds(timeframe))) {
    // A small latest page cannot remove a stale or outdated window; merging it
    // would leave a hole (or stale prices) before the fresh bars.
    const replacement = await history.loadHistory(
      {
        symbol,
        timeframe,
        limit: Math.min(
          MAX_CANDLES_PER_SERIES,
          Math.max(initialHistoryBars(timeframe), current.length),
        ),
        refresh: true,
      },
      { signal },
    );
    marketData.replaceCandles(symbol, timeframe, replacement);
    // A replacement can change the whole warm-up window; ordinary tail updates
    // already change the candle-signature cache key.
    invalidateIndicatorHistoryContext(symbol, timeframe);
    result = "replaced";
  } else {
    marketData.setCandles(symbol, timeframe, page.candles);
    if (current.length === 0) invalidateIndicatorHistoryContext(symbol, timeframe);
    result = "merged";
  }
  getMarketDataService().reapplyLatestMt5Tick(symbol, timeframe, requestedAt);
  return result;
}
