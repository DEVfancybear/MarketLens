/**
 * First load of an MT5 series the browser does not hold yet (cold symbol or
 * interval), shared by the active chart (`useMarketData`) and the other panes
 * of a multi-chart layout (`ChartLayoutWorkspace`).
 *
 * The Go API answers a cold read with a small window that already contains the
 * current bar plus `refreshPending` while it fills the full window on the
 * single MT5 history slot. Reads can fail while that slot is busy. The loader:
 *
 *  - publishes every window that contains the current bar (the seed first,
 *    then the full window, a pure prepend of older bars);
 *  - polls a pending fill without `refresh=true`, which would cancel it;
 *  - asks for one explicit refresh only when a finished read still lacks the
 *    current bar;
 *  - retries every failure with backoff until the window is complete or the
 *    caller aborts. It never hands recovery to the periodic latest-bars
 *    refresh, which runs only every five minutes on 1W/1M.
 */
import type { MarketCandle, Timeframe } from "@/types";
import { getHistoricalDataService, type HistoryPageResult } from "./HistoricalDataService";
import { initialHistoryBars } from "./historyPolicy";
import {
  canPublishMt5HistoryPage,
  isCompleteMt5HistoryPage,
  mt5HistoryFreshnessError,
} from "./mt5HistoryFreshness";

/** Poll interval while the backend fills a pending window. */
export const MT5_PENDING_FILL_POLL_MS = 750;
/** Backoff after a failed or unusable read; the last value repeats. */
export const MT5_COLD_RETRY_DELAYS_MS = [1_000, 2_000, 4_000, 8_000, 10_000] as const;

export interface Mt5LatestWindowLoadOptions {
  signal: AbortSignal;
  /**
   * Receives each window that contains the current bar. `complete` is false
   * for a seed whose full window is still being filled. `requestedAt` is when
   * the read started (ticks received after it must be re-applied).
   */
  publish: (candles: MarketCandle[], complete: boolean, requestedAt: number) => void;
  /** Called for every failed or unusable read; `failures` counts from 1. */
  onRetry?: (error: unknown, failures: number) => void;
  /** Runs each read, e.g. through the serialized pane queue. */
  schedule?: <T>(read: () => Promise<T>) => Promise<T>;
  /** Added to each retry delay (spreads several panes apart). */
  retryJitterMs?: number;
}

export function mt5ColdRetryDelayMs(failures: number): number {
  const index = Math.min(Math.max(failures, 1), MT5_COLD_RETRY_DELAYS_MS.length) - 1;
  return MT5_COLD_RETRY_DELAYS_MS[index];
}

export async function loadMt5LatestWindow(
  symbol: string,
  timeframe: Timeframe,
  options: Mt5LatestWindowLoadOptions,
): Promise<void> {
  const { signal, publish, onRetry, retryJitterMs = 0 } = options;
  const schedule = options.schedule ?? ((read) => read());
  const history = getHistoricalDataService();
  const limit = initialHistoryBars(timeframe);
  let failures = 0;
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
          { signal },
        ),
      );
    } catch (error) {
      if (signal.aborted || isAbortError(error)) throw error;
      failures += 1;
      onRetry?.(error, failures);
      await delay(mt5ColdRetryDelayMs(failures) + retryJitterMs, signal);
      continue;
    }
    throwIfAborted(signal);

    if (canPublishMt5HistoryPage(page)) {
      const complete = isCompleteMt5HistoryPage(page);
      publish(page.candles, complete, requestedAt);
      if (complete) return;
      failures = 0;
      await delay(MT5_PENDING_FILL_POLL_MS, signal);
      continue;
    }
    if (page.refreshPending) {
      // Nothing current yet, but the backend is filling the window.
      await delay(MT5_PENDING_FILL_POLL_MS, signal);
      continue;
    }
    // The backend finished without the current bar: one explicit refresh.
    failures += 1;
    onRetry?.(new Error(mt5HistoryFreshnessError(page, symbol, timeframe)), failures);
    explicitRefresh = !refresh;
    await delay(mt5ColdRetryDelayMs(failures) + retryJitterMs, signal);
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
