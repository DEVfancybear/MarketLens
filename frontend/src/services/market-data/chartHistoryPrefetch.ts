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
import type { Candle, IndicatorConfig, MarketCandle, Timeframe } from "@/types";
import { prepareIndicatorRuntimeResults } from "@/services/indicatorRuntimeCache";
import { indicatorContextBars, liveIndicatorRuntimeContext } from "@/services/indicatorRuntimePolicy";
import { getMarketDataState, MAX_CANDLES_PER_SERIES } from "@/store/marketDataStore";
import { getHistoricalDataService } from "./HistoricalDataService";
import { pageBesideLatestWindow, rangePageBars } from "./historyPolicy";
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

// A replace or eviction drops this evidence along with the old first bar.
const historyStarts = new WeakSet<MarketCandle>();

export function isHistoryStart(first: MarketCandle) {
  return historyStarts.has(first);
}

const rangeReads = new Map<string, Promise<void>>();

export interface RangeHistoryOptions {
  /** Read at least this many bars, however far `target` is. */
  minimumBars?: number;
  /** Bars the chart's indicators run on (`indicatorContextBars`). */
  contextBars?: number;
  /** Store pages that are under way when `signal` aborts: the next pick needs them. */
  keepPages?: boolean;
}

/** Resolves when `work` settles or `signal` aborts, whichever comes first. */
function settledOrAborted(work: Promise<unknown>, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const finish = () => {
      signal.removeEventListener("abort", finish);
      resolve();
    };
    signal.addEventListener("abort", finish, { once: true });
    void work.then(finish, finish);
  });
}

/** Fill the range before publishing the interval. The normal pager remains
 * available for a retryable provider error and for non-backend feeds.
 * Call it without waiting for a latest window that is loading: the older bars
 * are requested at the same time.
 * One backwards read runs per series: a click waits for the one its hover
 * started, then reads only what is still missing. */
export async function prepareRangeHistory(
  symbol: string, timeframe: Timeframe, target: number | null, signal: AbortSignal,
  options: RangeHistoryOptions = {},
) {
  const key = prefetchKey(symbol, timeframe);
  for (let running = rangeReads.get(key); running; running = rangeReads.get(key)) {
    await settledOrAborted(running, signal);
    signal.throwIfAborted();
  }
  const read = readRangeHistory(symbol, timeframe, target, signal, options);
  rangeReads.set(key, read);
  const release = () => {
    if (rangeReads.get(key) === read) rangeReads.delete(key);
  };
  void read.then(release, release);
  await settledOrAborted(read, signal);
  signal.throwIfAborted();
  await read;
}

async function readRangeHistory(
  symbol: string, timeframe: Timeframe, target: number | null, signal: AbortSignal,
  { minimumBars, contextBars, keepPages }: RangeHistoryOptions,
) {
  const market = getMarketDataState();
  const readPage = (before: number, limit: number) => getHistoricalDataService().loadHistoryPage(
    { symbol, timeframe, before, limit }, { signal: keepPages ? undefined : signal, contextBars },
  ).catch(() => null);
  const window = prefetches.get(prefetchKey(symbol, timeframe));
  let beside: { before: number; page: ReturnType<typeof readPage> } | null = null;
  if (window && !market.getCandles(symbol, timeframe).length) {
    const alwaysOpen = getMarketSymbol(symbol)?.assetClass === "crypto";
    const wanted = pageBesideLatestWindow(
      timeframe, target, Date.now() / 1000, MAX_CANDLES_PER_SERIES, { alwaysOpen, minimumBars },
    );
    if (wanted) beside = { before: wanted.before, page: readPage(wanted.before, wanted.limit) };
    if (keepPages) await window.done;
    else await settledOrAborted(window.done, signal);
    if (!keepPages) signal.throwIfAborted();
  }
  const current = market.getCandles(symbol, timeframe);
  if (!current.length || isHistoryStart(current[0])) return;
  let first = current[0].time;
  let room = Math.max(0, MAX_CANDLES_PER_SERIES - current.length);
  const pages: MarketCandle[][] = [];
  let exhausted = false;
  for (let page = 0; page < 20; page++) {
    const remaining = minimumBars == null ? null : minimumBars - (MAX_CANDLES_PER_SERIES - room);
    if (remaining != null && remaining <= 0) break;
    const limit = Math.min(room, Math.max(remaining ?? 0, rangePageBars(timeframe, first, target, room)));
    if (!limit) break;
    // The page read beside the window ends inside it: keep what is older.
    const overlaps = beside && beside.before >= first;
    if (signal.aborted && !overlaps) break;
    const older = await (overlaps && beside ? beside.page : readPage(first, limit));
    beside = null;
    if (signal.aborted && !keepPages) break;
    if (!older && overlaps) continue;
    if (!older) break;
    exhausted = older.hasMore === false;
    const start = first;
    const candles = older.candles.filter((candle) => candle.time < start).slice(-room);
    if (!candles.length && overlaps && !exhausted) continue;
    if (!candles.length) break;
    pages.push(candles);
    first = candles[0].time;
    room -= candles.length;
    if (exhausted) break;
  }
  if (signal.aborted) {
    // Nobody waits any more. Bars added under the chart that is on screen would move it.
    const { selectedSymbol, selectedTimeframe } = getMarketDataState();
    if (!keepPages || (selectedSymbol === symbol && selectedTimeframe === timeframe)) signal.throwIfAborted();
  }
  if (pages.length) market.setCandles(symbol, timeframe, pages.reverse().flat());
  const start = market.getCandles(symbol, timeframe)[0];
  if (exhausted && start?.time === first) historyStarts.add(start);
}

function prefetchKey(symbol: string, timeframe: Timeframe): string {
  return `${symbol}:${timeframe}`;
}

export function prefetchChartHistory(symbol: string, timeframe: Timeframe, contextBars?: number): void {
  const key = prefetchKey(symbol, timeframe);
  if (prefetches.has(key)) return;
  if (getMarketDataState().getCandles(symbol, timeframe).length > 0) return;
  performance.mark?.("marketlens:chart:prefetch-start", { detail: { symbol, timeframe } });
  const controller = new AbortController();
  const done = loadLatestWindow(symbol, timeframe, {
    signal: controller.signal,
    contextBars,
    publish: (candles) => {
      getMarketDataState().setCandles(symbol, timeframe, candles);
      getMarketDataService().applyStreamedPrice(symbol, timeframe);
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
 * Resolves once the chart can show `symbol` on `timeframe` whole: its window
 * is in the store (or its read failed) and every indicator in `indicators` has
 * a result for it (`prepareIndicatorRuntimeResults`), or `maxWaitMs` passed
 * (for range picks the deadline limits indicators only).
 * Starts what is missing. Null when the chart can show it now. The watchlist
 * keeps the current chart on screen until then, instead of blanking the chart
 * while the window loads and the indicator panes while the server computes.
 */
export function whenChartWindowReady(
  symbol: string,
  timeframe: Timeframe,
  maxWaitMs: number,
  indicators: readonly IndicatorConfig[] = [],
  signal?: AbortSignal,
  purpose: "prefetch" | "display" | "range" = "prefetch",
): Promise<void> | null {
  const meta = getMarketSymbol(symbol);
  if (!meta || !isBackendFeed(meta.provider)) return null;
  const deadline = Date.now() + maxWaitMs;
  const context = liveIndicatorRuntimeContext(meta.id, timeframe, meta);
  // A speculative caller may have left this symbol while history loaded.
  // Leave the shared window intact for an actual pick, skip obsolete plots.
  const prepareIndicators = () =>
    signal?.aborted ? null : prepareIndicatorRuntimeResults(
      indicators,
      getMarketDataState().getCandles(meta.id, timeframe) as Candle[],
      context,
      deadline - Date.now(),
      purpose === "range" ? "display" : purpose,
      signal,
    );
  if (getMarketDataState().getCandles(meta.id, timeframe).length > 0) return prepareIndicators();
  prefetchChartHistory(meta.id, timeframe, indicatorContextBars(indicators, timeframe));
  const running = prefetches.get(prefetchKey(meta.id, timeframe));
  if (!running) return null;
  // Range buttons require an anchor candle to remain usable. Keep the
  // previous chart interactive through a slow fill, bounded by the shared
  // prefetch lifetime. Indicators still use only the original hold budget.
  if (purpose === "range") {
    return running.done.then(stored => {
      if (!stored) throw new Error("Chart range history unavailable");
      return prepareIndicators() ?? undefined;
    });
  }
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, maxWaitMs);
    void running.done
      .then((stored) => (stored ? prepareIndicators() : null))
      .then(() => {
        clearTimeout(timer);
        resolve();
      });
  });
}

/**
 * Warm the chart window of a symbol the user is about to select (watchlist
 * hover, press or the next row of an arrow-key walk) on the chart's interval.
 * Backend feeds only: their windows are what `useMarketData` joins.
 */
export function prefetchChartSelection(
  symbol: string, timeframe: Timeframe, indicators: readonly IndicatorConfig[],
): void {
  const meta = getMarketSymbol(symbol);
  if (!meta || !isBackendFeed(meta.provider)) return;
  prefetchChartHistory(meta.id, timeframe, indicatorContextBars(indicators, timeframe));
}
