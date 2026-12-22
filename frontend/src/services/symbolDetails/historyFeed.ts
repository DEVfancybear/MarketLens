/**
 * Keeps the bars behind the symbol details panel fresh while one symbol is
 * shown. Prices come from the live quote; these bars only give the finished
 * days and today's open, range and volume.
 */
import type { HistoryRequest, MarketCandle, MarketSymbol } from "@/types";
import {
  dailySessionFor,
  sessionReferenceWindow,
  tradingDayBounds,
  type DailySession,
} from "../market-data/dailyChange";
import type { HistoryPageResult, LoadHistoryOptions } from "../market-data/HistoricalDataService";
import { latestRefreshBars, pendingFillPollDelayMs } from "../market-data/historyPolicy";
import { sessionBreakSessionFor } from "../market-data/sessionBreaks";
import { postMarketEnd } from "../market-data/stockPhase";
import {
  DAY_SECONDS,
  joinDays,
  sessionDayBars,
  tradingDayBars,
  type DetailBar,
} from "./dailyBars";
import { SEASONAL_YEARS } from "./seasonals";

export interface DetailHistory {
  /** Trading days, oldest first; the newest one is unfinished. */
  days: readonly DetailBar[];
  /** `days` holds every year of "Seasonals", or all there is. */
  daysComplete: boolean;
  /** Epoch ms of the last complete read. */
  daysAt: number;
  /** The newest intraday bars, at least five days. */
  recent: readonly MarketCandle[];
  /** US stocks: the minute of the last trade before the newest post-market ended (`end`), seconds. */
  lastTrade?: { time: number; end: number };
}

export const EMPTY_DETAIL_HISTORY: DetailHistory = {
  days: [],
  daysComplete: false,
  daysAt: 0,
  recent: [],
};

type BarWindow = Required<Pick<HistoryRequest, "timeframe" | "limit">>;

/** Which bars a symbol's days are made of. */
export interface DetailPlan {
  session: DailySession | null;
  recent: BarWindow;
  days: BarWindow;
  /** `days` are intraday bars to sum, read page by page; else the feed's own 1D bars. */
  summed: boolean;
}

/** Three calendar years for "Seasonals", weekends and Sunday bars included. */
const FEED_DAYS: BarWindow = { timeframe: "1D", limit: 1_200 };
/** The most the API sums (4H) or returns (30m) in one page. Only half hours start at a stock's 09:30 open. */
const FOUR_HOURS: BarWindow = { timeframe: "4H", limit: 1_249 };
const HALF_HOURS: BarWindow = { timeframe: "30m", limit: 5_000 };
/** One plan per kind of day, so the reading effect sees a stable value. */
const plans = new Map<string, DetailPlan>();

export function detailPlan(
  symbol: Pick<MarketSymbol, "provider" | "assetClass" | "quote"> | undefined,
): DetailPlan {
  const session = sessionBreakSessionFor(symbol);
  // Null: the feed's 1D bars are the trading days already.
  const summed = dailySessionFor(symbol) !== null;
  const key = `${summed}:${session?.closeHour}`;
  let plan = plans.get(key);
  if (!plan) {
    // The window of the daily change, so the server's cache is shared.
    const { timeframe, limit } = sessionReferenceWindow(summed && session ? session : {});
    const pages = session?.tradingDay ? HALF_HOURS : FOUR_HOURS;
    plan = { session, recent: { timeframe, limit }, days: summed ? pages : FEED_DAYS, summed };
    plans.set(key, plan);
  }
  return plan;
}

/** The days read so far, continued by the newest intraday bars. */
export function historyDays(
  { days, recent }: DetailHistory,
  { session, summed }: DetailPlan,
): readonly DetailBar[] {
  // The first day of the window is cut by its limit.
  return summed && days.length ? joinDays(days, sessionDayBars(recent, session).slice(1)) : days;
}

/** Fast watchlist walking reads nothing until the symbol stays this long. */
export const DETAIL_SETTLE_MS = 400;
const FEED_DAYS_REFRESH_MS = 600_000;
/** `recent` continues summed days for five days; read them again well before. */
const SUMMED_DAYS_REFRESH_MS = DAY_SECONDS * 1_000;
const MAX_DAY_PAGES = 12;
const RECENT_REFRESH_MS = 60_000;
/** Longest the server holds a cold window that is still being read from the broker. */
const FILL_WAIT_MS = 500;
/** About 20 seconds. */
const MAX_FILL_POLLS = 20;
const ERROR_RETRY_MS = 20_000;

export interface DetailHistoryFeedOptions {
  plan: DetailPlan;
  load: (request: HistoryRequest, options: LoadHistoryOptions) => Promise<HistoryPageResult>;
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

/** `bars` with its end replaced by the newer `tail`; null when bars are missing in between. */
export function joinTail(
  bars: readonly MarketCandle[],
  tail: readonly MarketCandle[],
): MarketCandle[] | null {
  if (!tail.length) return [...bars];
  const last = bars[bars.length - 1];
  if (last && tail[0].time > last.time) return null;
  return [...bars.filter((bar) => bar.time < tail[0].time), ...tail];
}

/** Start reading `symbol`; returns the stop function. */
export function followDetailHistory(
  symbol: string,
  { plan, load, publish, known, now = Date.now }: DetailHistoryFeedOptions,
): () => void {
  const controller = new AbortController();
  const { signal } = controller;
  const { session } = plan;

  /** A cold window comes in short; `onPage` gets it at once and again when it is full. */
  const readWindow = async (
    bars: BarWindow,
    onPage: (candles: MarketCandle[], complete: boolean) => void,
  ) => {
    let seen = 0;
    for (let polls = 0; !signal.aborted; polls += 1) {
      const waitMs = polls ? FILL_WAIT_MS : undefined;
      const page = await load({ symbol, ...bars }, { signal, waitMs });
      if (signal.aborted) return;
      const complete = page.refreshPending !== true || page.candles.length >= bars.limit;
      if (complete || page.candles.length !== seen) onPage(page.candles, complete);
      if (complete) return;
      // Short bars are never taken for the whole history: `repeat` starts over.
      if (polls === MAX_FILL_POLLS) throw new Error(`${symbol} ${bars.timeframe} is still being filled`);
      seen = page.candles.length;
      await new Promise((resolve) => setTimeout(resolve, pendingFillPollDelayMs(polls + 1)));
    }
  };

  let shown = known.days.length;
  const publishDays = (days: readonly DetailBar[], daysComplete: boolean) => {
    // Reading again must not take back days that are on screen.
    if (!daysComplete && days.length <= shown) return;
    shown = days.length;
    publish(daysComplete ? { days, daysComplete, daysAt: now() } : { days });
  };

  const readFeedDays = async () => {
    await readWindow(plan.days, (candles, complete) =>
      publishDays(tradingDayBars(candles, session), complete),
    );
    return FEED_DAYS_REFRESH_MS;
  };

  const readSummedDays = async () => {
    const firstYear = new Date(now()).getUTCFullYear() - SEASONAL_YEARS + 1;
    const from = Date.UTC(firstYear, 0, 1) / 1000;
    let days: DetailBar[] = [];
    let before: number | undefined;
    // The oldest day of a page goes on in the page before it.
    let cut: MarketCandle[] = [];
    for (let page = 1; ; page += 1) {
      const { candles, hasMore } = await load({ symbol, ...plan.days, before }, { signal });
      if (signal.aborted) return SUMMED_DAYS_REFRESH_MS;
      if (candles.length) {
        const bars = [...candles, ...cut];
        before = bars[0].time;
        const { next } = tradingDayBounds(session, before);
        cut = bars.filter((bar) => bar.time < next);
        days = [...sessionDayBars(bars.slice(cut.length), session), ...days];
      }
      const complete =
        !candles.length || hasMore === false || before! <= from || page === MAX_DAY_PAGES;
      publishDays(days, complete);
      if (complete) return SUMMED_DAYS_REFRESH_MS;
    }
  };

  const refreshMs = plan.summed ? SUMMED_DAYS_REFRESH_MS : FEED_DAYS_REFRESH_MS;
  const daysWait = known.daysComplete ? refreshMs - (now() - known.daysAt) : 0;
  repeat(
    plan.summed ? readSummedDays : readFeedDays,
    Math.max(DETAIL_SETTLE_MS, daysWait),
    signal,
  );

  let recent: MarketCandle[] = [];
  const readRecent = async () => {
    if (!recent.length) {
      await readWindow(plan.recent, (bars) => {
        recent = bars;
        publish({ recent });
      });
      if (signal.aborted) return RECENT_REFRESH_MS;
    }
    // The server keeps a cached window until the next bar opens, so its running bar
    // still has the volume and range of the first read. Only `refresh` reads them again.
    const { timeframe, limit } = plan.recent;
    const fresh = async (bars: number) =>
      (await load({ symbol, timeframe, limit: bars, refresh: true }, { signal })).candles;
    const joined = joinTail(recent, await fresh(latestRefreshBars(timeframe))) ?? (await fresh(limit));
    if (signal.aborted) return RECENT_REFRESH_MS;
    recent = joined;
    publish({ recent });
    return RECENT_REFRESH_MS;
  };
  repeat(readRecent, DETAIL_SETTLE_MS, signal);

  if (session?.tradingDay) {
    let readEnd = known.lastTrade?.end;
    const readLastTrade = async () => {
      const end = postMarketEnd(session, now() / 1000);
      if (end === null || end === readEnd) return RECENT_REFRESH_MS;
      const { candles } = await load({ symbol, timeframe: "1m", limit: 1, before: end }, { signal });
      const last = candles[candles.length - 1];
      if (signal.aborted || !last) return RECENT_REFRESH_MS;
      readEnd = end;
      publish({ lastTrade: { time: last.time, end } });
      return RECENT_REFRESH_MS;
    };
    repeat(readLastTrade, DETAIL_SETTLE_MS, signal);
  }
  return () => controller.abort();
}
