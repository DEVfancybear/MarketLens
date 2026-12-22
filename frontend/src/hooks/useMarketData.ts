"use client";
/**
 * useMarketData (Phase 1, Step 11) — realtime chart feed.
 *
 * Replaces the previous mock loader. It bridges the chart's selection
 * (`chartStore.symbol/timeframe`) to the realtime pipeline:
 *
 *  1. On symbol/timeframe change → `marketDataStore.selectMarket()` (subscribe
 *     the kline stream, drop the old one) and load history via
 *     `HistoricalDataService` into `marketDataStore`.
 *  2. Continuously mirror the store's candle series for the active key into
 *     `chartStore.candles`, so the rest of the live app (chart, indicators,
 *     indicators and simulator trading) keeps reading `chartStore.candles`
 *     unchanged — now fed by realtime data instead of the mock generator.
 *
 * No sockets are created here; the MarketDataService/providers own connections.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useAtomValue, useSetAtom, useStore } from "jotai";
import {
  activeIndicatorsAtom,
  hiddenChartLayersAtom,
  historyLoadErrorAtom,
  symbolAtom,
  timeframeAtom,
  setCandlesAtom,
  setLoadingAtom,
} from "@/store/chartStore";
import { getDefaultStore } from "jotai";
import { logAtom } from "@/store/uiStore";
import { getMarketDataState, marketCandleSeriesAtom, MAX_CANDLES_PER_SERIES } from "@/store/marketDataStore";
import { getMarketDataService } from "@/services/market-data/MarketDataService";
import { getHistoricalDataService } from "@/services/market-data/HistoricalDataService";
import { TF_SECONDS, type Candle, type IndicatorConfig, type LoadMoreHistoryResult, type MarketSymbol, type Timeframe } from "@/types";
import { findRecentCandleGap } from "@/services/market-data/candleSeries";
import {
  HistoryNotPublishableError,
  refreshFeedLatestBars,
} from "@/services/market-data/latestBars";
import { canPublishHistoryPage } from "@/services/market-data/historyFreshness";
import { loadLatestWindow } from "@/services/market-data/latestWindowLoader";
import { claimChartHistoryPrefetch, isHistoryStart, whenChartWindowReady } from "@/services/market-data/chartHistoryPrefetch";
import { indicatorContextBars } from "@/services/indicatorRuntimePolicy";
import { getMarketSymbol } from "@/services/market-data/symbols";
import { backendFeedLabel, isBackendFeed } from "@/services/market-data/backendFeeds";
import {
  marketSymbolCatalogFailedFeedsAtom,
  marketSymbolCatalogStatusAtom,
  marketSymbolsAtom,
  symbolCatalogDown,
} from "@/store/marketSymbolStore";
import { localStore } from "@/services/storage";
import {
  DEFAULT_FAVORITE_TIMEFRAMES,
  normalizeFavoriteTimeframes,
  TIMEFRAME_FAVORITES_KEY,
} from "@/components/toolbar/timeframeSelectorModel";
import {
  HISTORY_SELECTION_DEBOUNCE_MS,
  type HistorySelection,
  latestBarsInitialDelayMs,
  historyPageBars,
  initialHistoryBars,
  latestBarsRefreshMs,
  olderHistoryPageBars,
  scheduleVisibleHistoryRefresh,
} from "@/services/market-data/historyPolicy";

const MAX_BACKFILL_MISSING_BARS = 50;
/** Wait for the active chart to settle before warming other intervals. */
const FAVORITE_PREFETCH_DELAY_MS = 1_500;
const FAVORITE_INDICATOR_DELAY_MS = 2_500;

/** Toolbar favorite intervals (local copy; signed-out users get the defaults). */
function favoriteTimeframesForPrefetch(): Timeframe[] {
  const saved = normalizeFavoriteTimeframes(
    localStore.get<string[]>(TIMEFRAME_FAVORITES_KEY, DEFAULT_FAVORITE_TIMEFRAMES),
  );
  return saved.length > 0 ? saved : DEFAULT_FAVORITE_TIMEFRAMES;
}
/** Retries of a failed periodic refresh while the series is already on screen. */
const ACTIVE_REFRESH_RETRY_DELAYS_MS = [1_000, 3_000] as const;
/** Older-history pages a date-range shortcut may request (All, 5Y, ...). */
const HISTORY_FROM_MAX_PAGES = 20;
const HISTORY_FROM_MAX_RETRIES = 3;
const HISTORY_FROM_RETRY_MS = 400;
/**
 * Empty older pages (each already retried by HistoricalDataService) after which
 * a cursor counts as the start of the broker's history. MT5 cannot tell a cold
 * page from the first bar, and without a bound every pan at the left edge sent
 * the same empty request to the single MT5 history worker again.
 */
const MAX_EMPTY_OLDER_PAGES = 2;

export interface LoadedGoToHistory {
  candles: Candle[];
  requestedTime: number;
  resolvedTime: number;
}

function historyErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return message.trim() || "The market data server is not reachable.";
}

function isAbortError(error: unknown): boolean {
  if (!error) return false;
  if (error instanceof DOMException) return error.name === "AbortError";
  return (error as { name?: string }).name === "AbortError";
}

/**
 * The active chart's latest-bars poller, kept outside the hook because the
 * React Compiler cannot lower its try/finally. `refresh` merges the latest
 * bars and retries a failure on ACTIVE_REFRESH_RETRY_DELAYS_MS; `dispose`
 * stops it.
 */
function createLatestBarsRefresher(symbol: string, timeframe: Timeframe, feedLabel: string) {
  let cancelled = false;
  let inFlight = false;
  let needsFullWindow = false;
  let activeController: AbortController | null = null;
  let retryAttempt = 0;
  let retryTimer: number | null = null;

  const refreshLatestBars = async () => {
    if (cancelled || inFlight) return;
    inFlight = true;
    activeController = new AbortController();
    try {
      try {
        // Merges the latest bars, or replaces a stale/discontinuous window.
        await refreshFeedLatestBars(symbol, timeframe, {
          signal: activeController.signal,
          fullWindow: needsFullWindow,
        });
      } catch (error) {
        // A latest window that cannot be verified escalates the next
        // attempt to a full window instead of committing stale bars.
        if (error instanceof HistoryNotPublishableError) needsFullWindow = true;
        throw error;
      }
      if (cancelled) return;
      needsFullWindow = false;
      retryAttempt = 0;
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
        retryTimer = null;
      }
    } catch (err) {
      if (isAbortError(err)) return;
      if (cancelled) return;
      const message = err instanceof Error ? err.message : String(err);
      getDefaultStore().set(logAtom, "warn", `${feedLabel} latest bars refresh failed for ${symbol} ${timeframe}: ${message}`);
      if (retryAttempt < ACTIVE_REFRESH_RETRY_DELAYS_MS.length && retryTimer === null) {
        const retryDelay = ACTIVE_REFRESH_RETRY_DELAYS_MS[retryAttempt];
        retryAttempt += 1;
        retryTimer = window.setTimeout(() => {
          retryTimer = null;
          void refreshLatestBars();
        }, retryDelay);
      }
    } finally {
      activeController = null;
      inFlight = false;
    }
  };

  return {
    refresh: refreshLatestBars,
    resetRetries: () => {
      retryAttempt = 0;
    },
    dispose: () => {
      cancelled = true;
      (activeController as AbortController | null)?.abort();
      if (retryTimer !== null) window.clearTimeout(retryTimer);
    },
  };
}

/**
 * Loads one page of bars before `first` into the store (outside the hook: the
 * React Compiler cannot lower its try/finally). The refs are the hook's
 * per-chart cursor state.
 */
async function loadOlderHistoryPage({
  symbol,
  timeframe,
  first,
  cursorKey,
  pageBars,
  store,
  exhaustedOlderHistoryRef,
  emptyOlderPagesRef,
  olderHistoryGenerationRef,
  olderHistoryControllerRef,
  olderHistoryInFlightRef,
}: {
  symbol: string;
  timeframe: Timeframe;
  first: Candle;
  cursorKey: string;
  pageBars: number;
  store: ReturnType<typeof getDefaultStore>;
  exhaustedOlderHistoryRef: RefObject<Set<string>>;
  emptyOlderPagesRef: RefObject<Map<string, number>>;
  olderHistoryGenerationRef: RefObject<number>;
  olderHistoryControllerRef: RefObject<AbortController | null>;
  olderHistoryInFlightRef: RefObject<boolean>;
}): Promise<LoadMoreHistoryResult> {
  const retry = (): LoadMoreHistoryResult => ({ status: "retry" });
  const generation = olderHistoryGenerationRef.current;
  const controller = new AbortController();
  olderHistoryInFlightRef.current = true;
  olderHistoryControllerRef.current = controller;
  try {
    const page = await getHistoricalDataService().loadHistoryPage(
      {
        symbol,
        timeframe,
        limit: pageBars,
        before: first.time,
      },
      { signal: controller.signal },
    );
    if (controller.signal.aborted || generation !== olderHistoryGenerationRef.current) {
      return retry();
    }

    const older = page.candles;
    if (older.length === 0) {
      // MT5 marks a genuine end-of-history explicitly. An unannotated empty
      // page is retryable because a cold terminal can return it temporarily,
      // but only MAX_EMPTY_OLDER_PAGES times per cursor.
      const emptyPages = (emptyOlderPagesRef.current.get(cursorKey) ?? 0) + 1;
      emptyOlderPagesRef.current.set(cursorKey, emptyPages);
      if (page.hasMore === false || emptyPages >= MAX_EMPTY_OLDER_PAGES) {
        exhaustedOlderHistoryRef.current.add(cursorKey);
        return { status: "exhausted" };
      }
      return retry();
    }
    if (older[0]!.time >= first.time) {
      if (page.hasMore === false) {
        exhaustedOlderHistoryRef.current.add(cursorKey);
        return { status: "exhausted" };
      }
      return retry();
    }
    // Do not run the synchronous chart subscribers and series writes in the
    // same microtask checkpoint as response parsing. A pick may cancel this
    // page while queued, so check ownership again before publishing.
    if (older.length >= 256) {
      if (globalThis.scheduler?.yield) await globalThis.scheduler.yield();
      else await new Promise<void>(resolve => setTimeout(resolve, 0));
      if (controller.signal.aborted || generation !== olderHistoryGenerationRef.current) return retry();
    }
    getMarketDataState().setCandles(symbol, timeframe, older);
    const merged = getMarketDataState().getCandles(symbol, timeframe);
    if (!merged[0] || merged[0].time >= first.time) {
      // A bounded in-memory window can discard an older page. Once the
      // configured cap is reached, stop this cursor instead of repeatedly
      // downloading pages that the store must discard.
      if (page.hasMore === false || merged.length >= MAX_CANDLES_PER_SERIES) {
        exhaustedOlderHistoryRef.current.add(cursorKey);
        return { status: "exhausted" };
      }
      return retry();
    }
    if (page.hasMore === false) {
      exhaustedOlderHistoryRef.current.add(`${symbol}:${timeframe}:${merged[0].time}`);
    }
    return { status: "loaded" };
  } catch (err) {
    if (isAbortError(err) || generation !== olderHistoryGenerationRef.current) {
      return retry();
    }
    const message = err instanceof Error ? err.message : String(err);
    store.set(logAtom, "warn", `Older history load failed for ${symbol} ${timeframe}: ${message}`);
    return retry();
  } finally {
    if (olderHistoryControllerRef.current === controller) {
      olderHistoryControllerRef.current = null;
      olderHistoryInFlightRef.current = false;
    }
  }
}

/**
 * Warms the favorite intervals' history after the active one is complete
 * (outside the hook: the React Compiler cannot lower conditionals in `try`).
 */
async function prefetchFavoriteTimeframes(
  symbol: string,
  timeframe: Timeframe,
  provider: MarketSymbol["provider"],
  signal: AbortSignal,
): Promise<void> {
  for (const favorite of favoriteTimeframesForPrefetch()) {
    if (signal.aborted) return;
    if (favorite === timeframe) continue;
    if (getMarketDataState().getCandles(symbol, favorite).length > 0) continue;
    try {
      const page = await getHistoricalDataService().loadHistoryPage(
        { symbol, timeframe: favorite, limit: initialHistoryBars(favorite) },
        { signal },
      );
      if (signal.aborted) return;
      // A cold feed window is only a seed (or not current yet); the request
      // still warms the backend, and the selection path loads it properly.
      if (isBackendFeed(provider) && !canPublishHistoryPage(page)) continue;
      if (getMarketDataState().getCandles(symbol, favorite).length === 0) {
        getMarketDataState().setCandles(symbol, favorite, page.candles);
      }
    } catch {
      if (signal.aborted) return;
    }
  }
}

// The first click used to start an entire indicator batch even with warm
// candles. Stage only two neighbouring favorites, sequentially, after the
// selection settles. A click joins the same window and runtime requests.
async function warmFavoriteCharts(
  symbol: string,
  timeframe: Timeframe,
  indicators: readonly IndicatorConfig[],
  signal: AbortSignal,
) {
  const favorites = favoriteTimeframesForPrefetch().filter(tf => tf !== timeframe).slice(0, 2);
  for (const favorite of favorites) {
    if (signal.aborted || document.hidden || !navigator.onLine) return;
    await whenChartWindowReady(symbol, favorite, 5_000, indicators, signal);
  }
}

export function useMarketData({ enabled = true }: { enabled?: boolean } = {}) {
  const symbol = useAtomValue(symbolAtom);
  const timeframe = useAtomValue(timeframeAtom);
  const indicators = useAtomValue(activeIndicatorsAtom);
  const indicatorsHidden = useAtomValue(hiddenChartLayersAtom).indicators;
  const setCandles = useSetAtom(setCandlesAtom);
  const setLoading = useSetAtom(setLoadingAtom);
  const setHistoryError = useSetAtom(historyLoadErrorAtom);
  const catalogStatus = useAtomValue(marketSymbolCatalogStatusAtom);
  const catalogSize = useAtomValue(marketSymbolsAtom).length;
  const failedCatalogFeeds = useAtomValue(marketSymbolCatalogFailedFeedsAtom);
  // MT5 can be down while Binance answers: the status stays "ready" then.
  const catalogDown = symbolCatalogDown(symbol, catalogStatus, failedCatalogFeeds);
  const backfilledGapsRef = useRef<Set<string>>(new Set());
  const olderHistoryInFlightRef = useRef(false);
  const olderHistoryControllerRef = useRef<AbortController | null>(null);
  const olderHistoryGenerationRef = useRef(0);
  const exhaustedOlderHistoryRef = useRef<Set<string>>(new Set());
  const emptyOlderPagesRef = useRef<Map<string, number>>(new Map());
  const activeKey = `${symbol}:${timeframe}`;
  const activeSelectionRef = useRef(activeKey);
  useLayoutEffect(() => {
    activeSelectionRef.current = activeKey;
  });
  const [historyReadyKey, setHistoryReadyKey] = useState<string | null>(null);
  // The selection whose first load is finished: for MT5, the full latest
  // window (not only its seed) is in the store. Periodic refresh and favorite
  // prefetch wait for it, so they never compete with (or cancel) a cold fill
  // on the single MT5 history slot.
  const [historyCompleteKey, setHistoryCompleteKey] = useState<string | null>(null);
  const previousRefreshSelection = useRef<HistorySelection | null>(null);
  const cachedSelection = useRef<string | null>(null);

  const store = useStore();
  const liveSeries = marketCandleSeriesAtom(symbol, timeframe);

  useEffect(() => {
    if (!enabled) setLoading(false);
  }, [enabled, setLoading, symbol, timeframe]);

  useEffect(() => {
    olderHistoryGenerationRef.current += 1;
    backfilledGapsRef.current.clear();
    olderHistoryControllerRef.current?.abort();
    olderHistoryControllerRef.current = null;
    olderHistoryInFlightRef.current = false;
    exhaustedOlderHistoryRef.current.clear();
    emptyOlderPagesRef.current.clear();
    return () => {
      olderHistoryGenerationRef.current += 1;
      olderHistoryControllerRef.current?.abort();
      olderHistoryControllerRef.current = null;
      olderHistoryInFlightRef.current = false;
    };
  }, [activeKey, enabled]);

  // ---- Select market + load history on symbol/timeframe change ----
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const key = `${symbol}:${timeframe}`;
    setHistoryReadyKey(null);
    setHistoryCompleteKey(null);
    // Kept while the symbol catalog is being fetched again: the retry of a
    // failed catalog must not blank the "server unavailable" notice each poll.
    if (catalogStatus !== "loading") setHistoryError(null);

    const meta = symbol ? getMarketSymbol(symbol) : undefined;
    if (!symbol || !meta) {
      // The symbol registry is hydrated asynchronously from the backend. On a
      // cold page load the chart can mount before /api/v1/<feed>/symbols completes; do
      // not clear the chart as "unknown symbol" while the catalog is still
      // loading. The catalog atoms are dependencies below, so this effect runs
      // again and loads history once the backend catalog is ready.
      if (symbol && (catalogStatus === "idle" || catalogStatus === "loading")) {
        setLoading(true);
        return () => {
          cancelled = true;
        };
      }
      getMarketDataState().setCandles(symbol, timeframe, []);
      setCandles([]);
      setLoading(false);
      if (catalogDown) {
        // The backend (or this symbol's feed) is down: say so instead of an empty chart.
        // useMarketSymbolCatalog keeps retrying and this effect runs again.
        setHistoryError({
          key,
          message: "The market data server is not reachable.",
          retrying: true,
        });
      }
      setHistoryReadyKey(key);
      setHistoryCompleteKey(key);
      return () => {
        cancelled = true;
      };
    }

    getMarketDataService(); // ensure the service exists + is bound to the store

    const marketData = getMarketDataState();
    const cached = marketData.getCandles(symbol, timeframe) as Candle[];
    const hasCachedHistory = cached.length > 0;
    cachedSelection.current = hasCachedHistory ? key : null;
    if (hasCachedHistory) {
      // Timeframe caches remain in marketDataStore. Paint them synchronously and
      // revalidate in the background instead of covering the chart with a
      // spinner every time the user switches back to an already visited frame.
      marketData.selectMarket(symbol, timeframe);
      getMarketDataService().catchUpCachedSeries(symbol, timeframe);
      setCandles(marketData.getCandles(symbol, timeframe) as Candle[]);
      setHistoryReadyKey(key);
      setLoading(false);
    } else {
      setLoading(true);
    }

    if (isBackendFeed(meta.provider)) {
      if (hasCachedHistory) {
        // The latest-bars refresh effect below revalidates the painted cache.
        setHistoryCompleteKey(key);
        return () => {
          cancelled = true;
        };
      }
      marketData.selectMarket(symbol, timeframe);
      const controller = new AbortController();
      let requestTimer: number | undefined;
      const readWindow = () => {
        const shown = getDefaultStore();
        loadLatestWindow(symbol, timeframe, {
          signal: controller.signal,
          contextBars: shown.get(hiddenChartLayersAtom).indicators
            ? undefined
            : indicatorContextBars(shown.get(activeIndicatorsAtom), timeframe),
          publish: (candles) => {
            if (cancelled || activeSelectionRef.current !== key) return;
            const store = getMarketDataState();
            store.selectMarket(symbol, timeframe);
            store.setCandles(symbol, timeframe, candles);
            getMarketDataService().applyStreamedPrice(symbol, timeframe);
            setCandles(store.getCandles(symbol, timeframe) as Candle[]);
            setHistoryReadyKey(key);
            setLoading(false);
            setHistoryError(null);
          },
          onRetry: (error, failures) => {
            if (cancelled) return;
            // The loader retries until it gets the window; the chart says why
            // it is still empty instead of an endless "Loading market data".
            setHistoryError({ key, message: historyErrorMessage(error), retrying: true });
            if (failures !== 1) return;
            getDefaultStore().set(
              logAtom,
              "warn",
              `History load for ${symbol} ${timeframe} is retrying: ${error instanceof Error ? error.message : String(error)}`,
            );
          },
        })
          .then(() => {
            if (cancelled || activeSelectionRef.current !== key) return;
            setHistoryCompleteKey(key);
          })
          .catch((err) => {
            if (isAbortError(err) || cancelled) return;
            getDefaultStore().set(
              logAtom,
              "error",
              `History load failed for ${symbol} ${timeframe}: ${String(err?.message ?? err)}`,
            );
          });
      };
      // The page started this window before the workspace chose it
      // (chartHistoryPrefetch.ts): wait for that read instead of a second one.
      const prefetched = claimChartHistoryPrefetch(symbol, timeframe);
      if (prefetched) {
        void prefetched.done.then((stored) => {
          if (cancelled || activeSelectionRef.current !== key) return;
          const store = getMarketDataState();
          const candles = store.getCandles(symbol, timeframe) as Candle[];
          if (!stored || candles.length === 0) {
            readWindow();
            return;
          }
          store.selectMarket(symbol, timeframe);
          setCandles(candles);
          setHistoryReadyKey(key);
          setLoading(false);
          setHistoryError(null);
          setHistoryCompleteKey(key);
        });
      } else {
        // Deferring one tick avoids React Strict Mode's mount/cleanup probe from
        // issuing a real HTTP request and collapses rapid timeframe clicks.
        requestTimer = window.setTimeout(readWindow, HISTORY_SELECTION_DEBOUNCE_MS);
      }
      return () => {
        cancelled = true;
        window.clearTimeout(requestTimer);
        controller.abort();
        prefetched?.abort();
      };
    }

    const historyLimit = initialHistoryBars(timeframe);
    const controller = new AbortController();

    // Deferring one tick avoids React Strict Mode's mount/cleanup probe from
    // issuing a real HTTP request. It also collapses rapid timeframe clicks so
    // the provider only receives work for the selection the user stopped on.
    const requestTimer = window.setTimeout(() => {
      getHistoricalDataService()
        .loadHistoryPage(
          {
            symbol,
            timeframe,
            limit: historyLimit,
            refresh: hasCachedHistory || undefined,
          },
          {
            signal: controller.signal,
          },
        )
        .then((page) => {
          if (cancelled || activeSelectionRef.current !== key) return;
          getMarketDataState().selectMarket(symbol, timeframe);
          // Seed history before subscribing.
          getMarketDataState().setCandles(symbol, timeframe, page.candles);
          const nextCandles = getMarketDataState().getCandles(symbol, timeframe) as Candle[];
          setCandles(nextCandles);
          setHistoryReadyKey(key);
          setHistoryCompleteKey(key);
          setLoading(false);
        })
        .catch((err) => {
          if (isAbortError(err)) return;
          if (cancelled || activeSelectionRef.current !== key) return;
          if (!hasCachedHistory) {
            getMarketDataState().setCandles(symbol, timeframe, []);
            setCandles([]);
          }
          setLoading(false);
          if (!hasCachedHistory) {
            setHistoryError({ key, message: historyErrorMessage(err), retrying: false });
          }
          getDefaultStore().set(
            logAtom,
            hasCachedHistory ? "warn" : "error",
            `History load failed for ${symbol} ${timeframe}: ${String(err?.message ?? err)}`,
          );
        });
    }, HISTORY_SELECTION_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(requestTimer);
      controller.abort();
    };
  }, [
    symbol,
    timeframe,
    catalogStatus,
    catalogDown,
    catalogSize,
    enabled,
    setCandles,
    setHistoryError,
    setLoading,
  ]);

  // ---- Warm favorite intervals so switching to them paints from cache ----
  // TradingView switches intervals without a loading flash. Once the active
  // series is ready, fetch the toolbar favorites for this symbol in the
  // background (sequentially, skipping cached ones). The cached path above
  // paints them instantly and revalidates the latest bars on selection.
  useEffect(() => {
    if (!enabled || !symbol || historyCompleteKey !== activeKey) return;
    const meta = getMarketSymbol(symbol);
    if (!meta) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void prefetchFavoriteTimeframes(symbol, timeframe, meta.provider, controller.signal);
    }, FAVORITE_PREFETCH_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [activeKey, enabled, historyCompleteKey, symbol, timeframe]);

  // Do not depend on live candles. A tick must never restart speculative work.
  useEffect(() => {
    if (!enabled || !symbol || historyCompleteKey !== activeKey || indicatorsHidden ||
        !indicators.some(item => item.visible !== false)) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void warmFavoriteCharts(symbol, timeframe, indicators, controller.signal);
    }, FAVORITE_INDICATOR_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [activeKey, enabled, historyCompleteKey, indicators, indicatorsHidden, symbol, timeframe]);

  // ---- Mirror store candles → chartStore (drives chart/replay/trade) ----
  useEffect(() => {
    if (!enabled) return;
    if (historyReadyKey !== activeKey) return;
    // ChartArea already subscribes to the presentation snapshot. Mirror raw
    // ticks for non-visual consumers without rendering ChartArea a second
    // time or waking it while hidden. Read again after attaching.
    const mirror = () => {
      if (activeSelectionRef.current === activeKey) setCandles(store.get(liveSeries) as Candle[]);
    };
    const unsubscribe = store.sub(liveSeries, mirror);
    mirror();
    return unsubscribe;
  }, [activeKey, enabled, historyReadyKey, liveSeries, setCandles, store]);

  // ---- Backend feed active-chart refresh: OHLC from feed history (MT5 rates,
  // Binance klines), not from ticks ----
  // Runs once the first load is complete (a cold load recovers on its own in
  // loadLatestWindow). Revalidate immediately on a normal pick. During rapid
  // interval changes let the final pick own the next REST request. Live ticks
  // and the initial window are independent of this background check.
  useEffect(() => {
    if (!enabled) return;
    const meta = symbol ? getMarketSymbol(symbol) : undefined;
    if (!symbol || !isBackendFeed(meta?.provider) || historyCompleteKey !== activeKey) {
      return;
    }
    const feedLabel = backendFeedLabel(meta.provider);

    const refresher = createLatestBarsRefresher(symbol, timeframe, feedLabel);
    const selection = { symbol, timeframe, at: performance.now() };
    const delay = latestBarsInitialDelayMs(previousRefreshSelection.current, selection, cachedSelection.current === activeKey);
    previousRefreshSelection.current = selection;
    let initialTimer: number | undefined;
    if (delay) initialTimer = window.setTimeout(refresher.refresh, delay);
    else void refresher.refresh();
    const stopPolling = scheduleVisibleHistoryRefresh(() => {
      window.clearTimeout(initialTimer);
      refresher.resetRetries();
      void refresher.refresh();
    }, latestBarsRefreshMs(timeframe));
    return () => {
      window.clearTimeout(initialTimer);
      refresher.dispose();
      stopPolling();
    };
  }, [activeKey, enabled, historyCompleteKey, symbol, timeframe]);

  // ---- Repair short realtime gaps without a full page refresh ----
  useEffect(() => {
    if (!enabled) return;
    const meta = symbol ? getMarketSymbol(symbol) : undefined;
    if (!symbol || !meta || isBackendFeed(meta.provider)) return;

    const step = TF_SECONDS[timeframe];
    let pending: AbortController | undefined;
    const repair = () => {
      if (activeSelectionRef.current !== activeKey) return;
      const gap = findRecentCandleGap(store.get(liveSeries), step, MAX_BACKFILL_MISSING_BARS);
      if (!gap) return;

      const gapKey = `${symbol}:${timeframe}:${gap.afterTime}:${gap.beforeTime}`;
      if (backfilledGapsRef.current.has(gapKey)) return;
      backfilledGapsRef.current.add(gapKey);

      const limit = Math.min(Math.max(gap.missingBars + 4, 20), 200);
      const controller = new AbortController();
      pending?.abort();
      pending = controller;
      getHistoricalDataService()
        .loadHistory({
          symbol,
          timeframe,
          limit,
          before: gap.beforeTime,
        }, { signal: controller.signal })
        .then((hist) => {
          if (
            controller.signal.aborted ||
            activeSelectionRef.current !== activeKey
          ) return;
          getMarketDataState().setCandles(symbol, timeframe, hist);
        })
        .catch((err) => {
          if (
            controller.signal.aborted ||
            activeSelectionRef.current !== activeKey ||
            isAbortError(err)
          ) return;
          getDefaultStore().set(
            logAtom,
            "error",
            `Gap backfill failed for ${symbol} ${timeframe}: ${String(err?.message ?? err)}`,
          );
        });
    };
    const unsubscribe = store.sub(liveSeries, repair);
    repair();
    return () => {
      unsubscribe();
      pending?.abort();
    };
  }, [activeKey, enabled, liveSeries, store, symbol, timeframe]);

  const loadOlderCandles = useCallback(async (): Promise<LoadMoreHistoryResult> => {
    const retry = (): LoadMoreHistoryResult => ({ status: "retry" });
    if (!enabled) return retry();
    if (historyReadyKey !== activeKey) return retry();
    const store = getDefaultStore();

    const current = getMarketDataState().getCandles(symbol, timeframe);
    const first = current[0];
    if (!symbol || !first || olderHistoryInFlightRef.current) return retry();

    const cursorKey = `${symbol}:${timeframe}:${first.time}`;
    if (isHistoryStart(first) || exhaustedOlderHistoryRef.current.has(cursorKey)) {
      return { status: "exhausted" };
    }
    // Ask only for the bars the bounded series can still keep: at the cap a
    // full page was downloaded, mostly dropped by the store, then asked again.
    const pageBars = olderHistoryPageBars(timeframe, current.length, MAX_CANDLES_PER_SERIES);
    if (pageBars === 0) {
      exhaustedOlderHistoryRef.current.add(cursorKey);
      return { status: "exhausted" };
    }

    return loadOlderHistoryPage({
      symbol,
      timeframe,
      first,
      cursorKey,
      pageBars,
      store,
      exhaustedOlderHistoryRef,
      emptyOlderPagesRef,
      olderHistoryGenerationRef,
      olderHistoryControllerRef,
      olderHistoryInFlightRef,
    });
  }, [activeKey, enabled, historyReadyKey, symbol, timeframe]);

  const loadCandlesAroundTime = useCallback(
    async (time: number): Promise<LoadedGoToHistory> => {
      if (!enabled || historyReadyKey !== activeKey) {
        throw new Error("Chart history is not ready yet");
      }
      if (!symbol || !Number.isFinite(time) || time <= 0) {
        throw new Error("A valid symbol and date are required");
      }

      const result = await getHistoricalDataService().loadHistoryAround({
        symbol,
        timeframe,
        time,
        limit: historyPageBars(timeframe),
      });
      const marketData = getMarketDataState();
      marketData.setCandles(symbol, timeframe, result.candles);
      const merged = marketData.getCandles(symbol, timeframe) as Candle[];
      if (!merged.some((candle) => candle.time === result.resolvedTime)) {
        throw new Error("The selected candle could not be retained in the chart history window");
      }
      return {
        candles: merged,
        requestedTime: result.requestedTime,
        resolvedTime: result.resolvedTime,
      };
    },
    [activeKey, enabled, historyReadyKey, symbol, timeframe],
  );

  /**
   * Page older history until the active series starts at or before `time`
   * (`null` = as far back as the history goes, for the "All" range). Bounded by
   * HISTORY_FROM_MAX_PAGES and the store's series cap. Stop walking the
   * cursor when a newer range, market change or gesture takes ownership.
   */
  const loadHistoryFrom = useCallback(
    async (time: number | null, signal?: AbortSignal): Promise<number | null> => {
      const firstTime = () => getMarketDataState().getCandles(symbol, timeframe)[0]?.time ?? null;
      const generation = olderHistoryGenerationRef.current;
      let retries = 0;
      for (let page = 0; page < HISTORY_FROM_MAX_PAGES; page++) {
        if (signal?.aborted || generation !== olderHistoryGenerationRef.current) return null;
        const first = firstTime();
        if (first == null) return null;
        if (time != null && first <= time) return first;
        if (getMarketDataState().getCandles(symbol, timeframe).length >= MAX_CANDLES_PER_SERIES) {
          return first;
        }
        const result = await loadOlderCandles();
        if (result.status === "exhausted") break;
        if (result.status === "retry") {
          if (++retries > HISTORY_FROM_MAX_RETRIES) break;
          await new Promise((resolve) => window.setTimeout(resolve, HISTORY_FROM_RETRY_MS));
          page--;
        }
      }
      return firstTime();
    },
    [loadOlderCandles, symbol, timeframe],
  );

  return { loadOlderCandles, loadCandlesAroundTime, loadHistoryFrom, historyReady: historyReadyKey === activeKey };
}
