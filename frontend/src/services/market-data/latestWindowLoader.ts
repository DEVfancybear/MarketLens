/**
 * First load of a backend feed series (MT5, Binance) the browser does not hold
 * yet (cold symbol or interval), shared by the active chart (`useMarketData`)
 * and the other panes of a multi-chart layout (`ChartLayoutWorkspace`).
 *
 * The Go API answers a cold read with a small seed (e.g. 24 of 60 monthly bars)
 * plus `refreshPending` while it fills the full window on the single MT5
 * history slot (Binance answers from its kline cache or one REST read). Reads
 * can fail while that slot is busy. The loader:
 *
 *  - publishes once, the complete window that contains the current bar. The
 *    seed is never painted: indicators computed on it (an EMA over 24 bars)
 *    looked wrong, and the chart visibly loaded in two steps;
 *  - polls a pending fill without `refresh=true`, which would cancel it:
 *    quickly at first (the fill usually lands 100-180 ms after the seed),
 *    then backing off for a cold M1 download that takes seconds;
 *  - asks for one explicit refresh only when a finished read still lacks the
 *    current bar;
 *  - retries every failure with backoff until the window is complete or the
 *    caller aborts. It never hands recovery to the periodic latest-bars
 *    refresh, which runs only every five minutes on 1W/1M.
 */
import type { MarketCandle, Timeframe } from "@/types";
import { getHistoricalDataService, type HistoryPageResult } from "./HistoricalDataService";
import { initialHistoryBars, pendingFillPollDelayMs } from "./historyPolicy";
import { canPublishHistoryPage, historyFreshnessError } from "./historyFreshness";

/**
 * The server holds a pending answer this long for the full window, which saves
 * a poll and its round trip. A server without `waitMs` answers the seed at
 * once and the polls below take over.
 */
const FILL_WAIT_MS = 400;

/** Backoff after a failed or unusable read; the last value repeats. */
export const COLD_RETRY_DELAYS_MS = [1_000, 2_000, 4_000, 8_000, 10_000] as const;

export interface LatestWindowLoadOptions {
  signal: AbortSignal;
  /**
   * Receives the complete window, once. `requestedAt` is when its read
   * started (ticks received after it must be re-applied).
   */
  publish: (candles: MarketCandle[], requestedAt: number) => void;
  /** Called for every failed or unusable read; `failures` counts from 1. */
  onRetry?: (error: unknown, failures: number) => void;
  /** Runs each read, e.g. through the serialized pane queue. */
  schedule?: <T>(read: () => Promise<T>) => Promise<T>;
  /** Bars the chart's indicators run on (`indicatorContextBars`). */
  contextBars?: number;
  /** Added to each retry delay (spreads several panes apart). */
  retryJitterMs?: number;
}

export function coldRetryDelayMs(failures: number): number {
  const index = Math.min(Math.max(failures, 1), COLD_RETRY_DELAYS_MS.length) - 1;
  return COLD_RETRY_DELAYS_MS[index];
}

export async function loadLatestWindow(
  symbol: string,
  timeframe: Timeframe,
  options: LatestWindowLoadOptions,
): Promise<void> {
  const { signal, publish, onRetry, retryJitterMs = 0 } = options;
  const schedule = options.schedule ?? ((read) => read());
  const history = getHistoricalDataService();
  const limit = initialHistoryBars(timeframe);
  let failures = 0;
  let pendingPolls = 0;
  let explicitRefresh = false;

  for (;;) {
    throwIfAborted(signal);
    const refresh: boolean = explicitRefresh;
    explicitRefresh = false;
    const requestedAt = Date.now();
    let page: HistoryPageResult;
    try {
      page = await schedule(() =>
        history.loadHistoryPage(
          { symbol, timeframe, limit, refresh: refresh || undefined },
          { signal, waitMs: FILL_WAIT_MS, contextBars: options.contextBars },
        ),
      );
    } catch (error) {
      if (signal.aborted || isAbortError(error)) throw error;
      failures += 1;
      pendingPolls = 0;
      onRetry?.(error, failures);
      await delay(coldRetryDelayMs(failures) + retryJitterMs, signal);
      continue;
    }
    throwIfAborted(signal);

    if (canPublishHistoryPage(page)) {
      publish(page.candles, requestedAt);
      return;
    }
    if (page.refreshPending) {
      // A seed or an outdated cache while the backend fills the window.
      failures = 0;
      pendingPolls += 1;
      await delay(pendingFillPollDelayMs(pendingPolls), signal);
      continue;
    }
    // The backend finished without the current bar: one explicit refresh.
    failures += 1;
    pendingPolls = 0;
    onRetry?.(new Error(historyFreshnessError(page, symbol, timeframe)), failures);
    explicitRefresh = !refresh;
    await delay(coldRetryDelayMs(failures) + retryJitterMs, signal);
  }
}

function isAbortError(error: unknown): boolean {
  if (!error) return false;
  if (error instanceof DOMException) return error.name === "AbortError";
  return (error as { name?: string }).name === "AbortError";
}

function abortError(signal: AbortSignal): unknown {
  return signal.reason ?? Object.assign(new Error("Aborted"), { name: "AbortError" });
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) throw abortError(signal);
}

function delay(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(abortError(signal));
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError(signal));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}
