/**
 * Reads the active chart's latest window before the workspace bootstrap
 * selects it (`chartBootSelection.ts`), into the one market data store.
 *
 * `useMarketData` joins a read that is still running instead of starting a
 * second one. A finished read leaves this registry: the chart paints it from
 * the store as any cached series and revalidates it with the latest-bars
 * refresh. A read nobody joins is aborted after PREFETCH_UNCLAIMED_MS.
 *
 * The watchlist also starts it for the symbol the user is about to pick
 * (`prefetchChartSelection`), so switching symbols quickly paints from the
 * store instead of blanking the chart while the window loads.
 */
import type { Timeframe } from "@/types";
import { getMarketDataState } from "@/store/marketDataStore";
import { getMarketDataService } from "./MarketDataService";
import { isBackendFeed } from "./backendFeeds";
import { getMarketSymbol } from "./symbols";
import { loadLatestWindow } from "./latestWindowLoader";

/** The bootstrap answers in about a second; a slow one still finds the store filled. */
const PREFETCH_UNCLAIMED_MS = 20_000;

interface ChartHistoryPrefetch {
  /** True once the window is in the store, false when the read failed or was dropped. */
  done: Promise<boolean>;
  controller: AbortController;
}

const prefetches = new Map<string, ChartHistoryPrefetch>();

function prefetchKey(symbol: string, timeframe: Timeframe): string {
  return `${symbol}:${timeframe}`;
}

export function prefetchChartHistory(symbol: string, timeframe: Timeframe): void {
  const key = prefetchKey(symbol, timeframe);
  if (prefetches.has(key)) return;
  if (getMarketDataState().getCandles(symbol, timeframe).length > 0) return;
  performance.mark?.("marketlens:chart:prefetch-start", { detail: { symbol, timeframe } });
  const controller = new AbortController();
  const done = loadLatestWindow(symbol, timeframe, {
    signal: controller.signal,
    publish: (candles, requestedAt) => {
      getMarketDataState().setCandles(symbol, timeframe, candles);
      getMarketDataService().reapplyLatestTick(symbol, timeframe, requestedAt);
      getMarketDataService().noteSeriesDetached(symbol, timeframe);
      performance.mark?.("marketlens:chart:prefetch-done", { detail: { bars: candles.length } });
    },
  }).then(
    () => true,
    () => false,
  );
  const unclaimed = setTimeout(() => {
    if (prefetches.get(key)?.controller !== controller) return;
    prefetches.delete(key);
    controller.abort();
  }, PREFETCH_UNCLAIMED_MS);
  prefetches.set(key, { done, controller });
  void done.finally(() => {
    clearTimeout(unclaimed);
    if (prefetches.get(key)?.controller === controller) prefetches.delete(key);
  });
}

/**
 * The running prefetch of this series, handed to the chart once. `done`
 * resolves true when the window is in the store, false when the chart must
 * read it; `abort` stops it when the chart leaves the series first.
 */
export function claimChartHistoryPrefetch(
  symbol: string,
  timeframe: Timeframe,
): { done: Promise<boolean>; abort: () => void } | null {
  const key = prefetchKey(symbol, timeframe);
  const prefetch = prefetches.get(key);
  if (!prefetch) return null;
  prefetches.delete(key);
  return { done: prefetch.done, abort: () => prefetch.controller.abort() };
}

/**
 * Warm the chart window of a symbol the user is about to select (watchlist
 * hover, press or the next row of an arrow-key walk) on the chart's interval.
 * Backend feeds only: their windows are what `useMarketData` joins.
 */
export function prefetchChartSelection(symbol: string, timeframe: Timeframe): void {
  const meta = getMarketSymbol(symbol);
  if (!meta || !isBackendFeed(meta.provider)) return;
  prefetchChartHistory(meta.id, timeframe);
}
