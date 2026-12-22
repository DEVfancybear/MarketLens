/**
 * Keeps the 1D and 1H bars behind the symbol details panel fresh while one
 * symbol is shown. Prices come from the live quote; these bars only give the
 * finished days and today's open, range and volume.
 */
import type { HistoryRequest, MarketCandle } from "@/types";
import type { HistoryPageResult } from "../market-data/HistoricalDataService";

export interface DetailHistory {
  daily: readonly MarketCandle[];
  /** The server has read the whole daily window (or there is no more). */
  dailyComplete: boolean;
  /** Epoch ms of the last daily read. */
  dailyAt: number;
  hourly: readonly MarketCandle[];
}

export const EMPTY_DETAIL_HISTORY: DetailHistory = {
  daily: [],
  dailyComplete: false,
  dailyAt: 0,
  hourly: [],
};

/** Three calendar years for "Seasonals", weekends and Sunday bars included. */
export const DETAIL_DAILY_BARS = 1_200;
/** Same window as the watchlist's daily-change read, so the server cache is shared. */
export const DETAIL_HOURLY_BARS = 120;

/** Fast watchlist walking reads nothing until the symbol stays this long. */
export const DETAIL_SETTLE_MS = 400;
const DAILY_REFRESH_MS = 600_000;
const HOURLY_REFRESH_MS = 60_000;
/** A cold window is still being read from the broker: ask again soon, a few times. */
const FILL_RETRY_MS = 2_500;
const FILL_RETRIES = 8;
const ERROR_RETRY_MS = 20_000;

export interface DetailHistoryFeedOptions {
  load: (request: HistoryRequest, signal: AbortSignal) => Promise<HistoryPageResult>;
  publish: (patch: Partial<DetailHistory>) => void;
  /** What the store already holds for the symbol. */
  known: DetailHistory;
  now?: () => number;
}

/** Run `task` again after the delay it resolves to; paused while the page is hidden. */
function repeat(task: () => Promise<number>, firstDelay: number, signal: AbortSignal): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const run = async () => {
    if (typeof document !== "undefined" && document.hidden) {
      document.addEventListener("visibilitychange", () => void run(), { once: true, signal });
      return;
    }
    // The chart reports a feed outage; the panel keeps its last bars and retries.
    const delay = await task().catch(() => ERROR_RETRY_MS);
    if (!signal.aborted) timer = setTimeout(() => void run(), delay);
  };
  signal.addEventListener("abort", () => clearTimeout(timer));
  timer = setTimeout(() => void run(), firstDelay);
}

/** Start reading `symbol`; returns the stop function. */
export function followDetailHistory(
  symbol: string,
  { load, publish, known, now = Date.now }: DetailHistoryFeedOptions,
): () => void {
  const controller = new AbortController();
  const { signal } = controller;

  const read = (
    timeframe: "1D" | "1H",
    limit: number,
    refreshMs: number,
    onPage: (candles: MarketCandle[], complete: boolean) => void,
  ) => {
    let fills = 0;
    return async () => {
      const page = await load({ symbol, timeframe, limit }, signal);
      if (signal.aborted) return refreshMs;
      const filling = page.refreshPending === true && fills < FILL_RETRIES;
      onPage(page.candles, !filling);
      fills = filling ? fills + 1 : 0;
      return filling ? FILL_RETRY_MS : refreshMs;
    };
  };

  const dailyAge = now() - known.dailyAt;
  const dailyWait = known.dailyComplete ? DAILY_REFRESH_MS - dailyAge : 0;
  repeat(
    read("1D", DETAIL_DAILY_BARS, DAILY_REFRESH_MS, (daily, dailyComplete) =>
      publish({ daily, dailyComplete, dailyAt: now() }),
    ),
    Math.max(DETAIL_SETTLE_MS, dailyWait),
    signal,
  );
  repeat(
    read("1H", DETAIL_HOURLY_BARS, HOURLY_REFRESH_MS, (hourly) => publish({ hourly })),
    DETAIL_SETTLE_MS,
    signal,
  );
  return () => controller.abort();
}
