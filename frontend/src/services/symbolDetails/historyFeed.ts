/**
 * Keeps the bars behind the symbol details panel fresh while one symbol is
 * shown. Prices come from the live quote; these bars only give the finished
 * days and today's open, range and volume.
 */
import type { HistoryRequest, MarketCandle, MarketSymbol } from "@/types";
import { dailySessionFor, type DailySession } from "../market-data/dailyChange";
import type { HistoryPageResult } from "../market-data/HistoricalDataService";
import { latestRefreshBars } from "../market-data/historyPolicy";
import {
  DAY_SECONDS,
  joinDays,
  sessionDayBars,
  tradingDayBars,
  type DetailBar,
} from "./dailyBars";

export interface DetailHistory {
  /** The feed's own 1D bars. */
  daily: readonly MarketCandle[];
  /** The server has read the whole daily window (or there is no more). */
  dailyComplete: boolean;
  /** Epoch ms of the last daily read. */
  dailyAt: number;
  /** The last year's trading days, for a feed whose 1D bars are cut elsewhere. */
  year: readonly DetailBar[];
  /** Epoch ms of the last attempt to read `year`; 0 before the first one ended. */
  yearAt: number;
  /** The newest intraday bars, at least five days. */
  recent: readonly MarketCandle[];
}

export const EMPTY_DETAIL_HISTORY: DetailHistory = {
  daily: [],
  dailyComplete: false,
  dailyAt: 0,
  year: [],
  yearAt: 0,
  recent: [],
};

interface BarWindow {
  timeframe: "30m" | "1H" | "4H";
  limit: number;
}

/** Which intraday bars a symbol's days are made of. */
export interface DetailPlan {
  recent: BarWindow;
  /** Pages of the last year; null when the feed's 1D bars are the trading days. */
  year: (BarWindow & { session: DailySession }) | null;
}

/** Same window as the watchlist's daily-change read, so the server cache is shared. */
const HOURS: BarWindow = { timeframe: "1H", limit: 120 };
/** Only half hours start at a stock's 09:30 open. */
const HALF_HOURS: BarWindow = { timeframe: "30m", limit: 240 };
const FEED_DAYS: DetailPlan = { recent: HOURS, year: null };
/** One plan per session, so the reading effect sees a stable value. */
const sessionPlans = new Map<DailySession, DetailPlan>();

export function detailPlan(
  symbol: Pick<MarketSymbol, "provider" | "assetClass" | "quote"> | undefined,
): DetailPlan {
  const session = dailySessionFor(symbol);
  if (!session) return FEED_DAYS;
  let plan = sessionPlans.get(session);
  if (!plan) {
    // Limits are the most the API sums (4H) or returns (30m) in one page.
    plan = session.tradingDay
      ? { recent: HALF_HOURS, year: { timeframe: "30m", limit: 5_000, session } }
      : { recent: HOURS, year: { timeframe: "4H", limit: 1_249, session } };
    sessionPlans.set(session, plan);
  }
  return plan;
}

/** Three calendar years for "Seasonals", weekends and Sunday bars included. */
export const DETAIL_DAILY_BARS = 1_200;

/** The trading days so far; none while the year that corrects the feed's days is being read. */
export function historyDays(
  { daily, year, yearAt, recent }: DetailHistory,
  plan: DetailPlan,
  session: DailySession | null,
): readonly DetailBar[] {
  if (plan.year && !yearAt) return [];
  const feedDays = tradingDayBars(daily, session);
  if (!plan.year) return feedDays;
  // The first day of the window is cut by its limit.
  return joinDays(feedDays, joinDays(year, sessionDayBars(recent, session).slice(1)));
}

/** "1Y" starts at the newest day at least 365 days back; it can be a long weekend earlier. */
const YEAR_REACH_SECONDS = 375 * DAY_SECONDS;
const MAX_YEAR_PAGES = 6;
/** `recent` continues the year for five days; read it again well before. */
const YEAR_REFRESH_MS = DAY_SECONDS * 1_000;

/** Fast watchlist walking reads nothing until the symbol stays this long. */
export const DETAIL_SETTLE_MS = 400;
const DAILY_REFRESH_MS = 600_000;
const RECENT_REFRESH_MS = 60_000;
/** A cold window is still being read from the broker: ask again soon, a few times. */
const FILL_RETRY_MS = 2_500;
const FILL_RETRIES = 8;
const ERROR_RETRY_MS = 20_000;

export interface DetailHistoryFeedOptions {
  plan: DetailPlan;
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

  const read = (
    bars: Pick<HistoryRequest, "timeframe" | "limit">,
    refreshMs: number,
    onPage: (candles: MarketCandle[], complete: boolean) => void,
  ) => {
    let fills = 0;
    return async () => {
      const page = await load({ symbol, ...bars }, signal);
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
    read({ timeframe: "1D", limit: DETAIL_DAILY_BARS }, DAILY_REFRESH_MS, (daily, dailyComplete) =>
      publish({ daily, dailyComplete, dailyAt: now() }),
    ),
    Math.max(DETAIL_SETTLE_MS, dailyWait),
    signal,
  );

  let recent: MarketCandle[] = [];
  const readWindow = read(plan.recent, RECENT_REFRESH_MS, (bars) => {
    recent = bars;
    publish({ recent });
  });
  const readRecent = async () => {
    if (!recent.length) {
      const wait = await readWindow();
      if (signal.aborted || wait === FILL_RETRY_MS) return wait;
    }
    // The server keeps a cached window until the next bar opens, so its running bar
    // still has the volume and range of the first read. Only `refresh` reads them again.
    const { timeframe, limit } = plan.recent;
    const fresh = async (bars: number) =>
      (await load({ symbol, timeframe, limit: bars, refresh: true }, signal)).candles;
    const joined = joinTail(recent, await fresh(latestRefreshBars(timeframe))) ?? (await fresh(limit));
    if (signal.aborted) return RECENT_REFRESH_MS;
    recent = joined;
    publish({ recent });
    return RECENT_REFRESH_MS;
  };
  repeat(readRecent, DETAIL_SETTLE_MS, signal);

  const readYear = async ({ timeframe, limit, session }: NonNullable<DetailPlan["year"]>) => {
    const from = now() / 1000 - YEAR_REACH_SECONDS;
    let bars: MarketCandle[] = [];
    try {
      for (let page = 0; page < MAX_YEAR_PAGES; page += 1) {
        const { candles } = await load({ symbol, timeframe, limit, before: bars[0]?.time }, signal);
        if (signal.aborted) return YEAR_REFRESH_MS;
        bars = [...candles, ...bars];
        if (!candles.length || candles[0].time <= from) break;
      }
    } catch (error) {
      // The panel shows the feed's own days until the next try.
      if (!signal.aborted) publish({ yearAt: known.yearAt || now() });
      throw error;
    }
    // The oldest day may be cut by the page.
    publish({ year: sessionDayBars(bars, session).slice(1), yearAt: now() });
    return YEAR_REFRESH_MS;
  };
  const { year } = plan;
  if (year) {
    const yearWait = known.year.length ? YEAR_REFRESH_MS - (now() - known.yearAt) : 0;
    repeat(() => readYear(year), Math.max(DETAIL_SETTLE_MS, yearWait), signal);
  }
  return () => controller.abort();
}
