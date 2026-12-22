import assert from "node:assert/strict";
import test from "node:test";
import {
  averageVolume,
  currentDayBar,
  formatVolume,
  joinDays,
  sessionDayBars,
  tradingDate,
  tradingDayBars,
  withCurrentDay,
  yearRange,
  type DetailBar,
} from "../../src/services/symbolDetails/dailyBars";
import {
  detailPlan,
  EMPTY_DETAIL_HISTORY,
  followDetailHistory,
  historyDays,
  joinTail,
  type DetailHistory,
} from "../../src/services/symbolDetails/historyFeed";
import {
  DEFAULT_SYMBOL_DETAILS,
  normalizeSymbolDetails,
} from "../../src/services/symbolDetails/panelSettings";
import { marketState } from "../../src/services/symbolDetails/marketState";
import { performanceTiles } from "../../src/services/symbolDetails/performance";
import {
  leapDay,
  leapDayLabel,
  seasonalPointAt,
  seasonalYears,
} from "../../src/services/symbolDetails/seasonals";
import {
  joinUnsynced,
  listedNoteIds,
  mergeSymbolNotes,
  normalizeSymbolNotes,
  unsyncedPatch,
  withoutSaved,
  type SymbolNote,
} from "../../src/services/symbolDetails/symbolNotes";
import {
  technicalRating,
  technicalVotes,
  technicalZone,
} from "../../src/services/symbolDetails/technicalRating";
import {
  NEW_YORK_FX_SESSION,
  NEW_YORK_STOCK_SESSION,
  tradingSessionFor,
} from "../../src/services/market-data/dailyChange";
import { postMarketEnd, stockPhase } from "../../src/services/market-data/stockPhase";

const utc = (text: string) => Date.parse(`${text}Z`) / 1000;
const at = (time: string, open: number, high = open, low = open, close = open, volume = 1) => ({
  time: utc(time),
  open,
  high,
  low,
  close,
  volume,
});
/** One flat bar per calendar day, price = f(index). */
function dailySeries(from: string, count: number, price: (i: number) => number): DetailBar[] {
  return Array.from({ length: count }, (_, i) => {
    const value = price(i);
    return { time: utc(from) + i * 86_400, open: value, high: value, low: value, close: value, volume: 1 };
  });
}

// Exness USDJPYm 1D, 2026-12-18 to 12-21.
const FRIDAY = at("2026-12-18T00:00", 161.475, 161.872, 160.772, 161.793, 63_355);
const SUNDAY = at("2026-12-20T00:00", 161.448, 161.783, 161.41, 161.685, 2_464);
const MONDAY = at("2026-12-21T00:00", 161.688, 161.932, 161.412, 161.695, 43_028);

test("the Sunday evening bar is part of Monday's forex day", () => {
  assert.deepEqual(tradingDayBars([FRIDAY, SUNDAY, MONDAY], NEW_YORK_FX_SESSION), [
    FRIDAY,
    { ...MONDAY, open: 161.448, high: 161.932, low: 161.41, volume: 45_492 },
  ]);
  // On Sunday evening Monday exists already.
  const open = tradingDayBars([FRIDAY, SUNDAY], NEW_YORK_FX_SESSION);
  assert.equal(open[1].time, MONDAY.time);
  // Crypto trades on Sunday.
  assert.equal(tradingDayBars([FRIDAY, SUNDAY, MONDAY], null).length, 3);
});

test("a symbol that trades on Saturday keeps its weekend days", () => {
  const saturday = at("2026-12-19T00:00", 161.8);
  assert.equal(
    tradingDayBars([FRIDAY, saturday, SUNDAY, MONDAY], NEW_YORK_FX_SESSION).length,
    4,
  );
});

test("a bar that opens at 17:00 New York is dated the next day", () => {
  // FXCM: winter 22:00 UTC, summer 21:00 UTC; Sunday's open is Monday's bar.
  const bars = [at("2026-07-14T21:00", 1), at("2026-12-20T22:00", 1)];
  assert.deepEqual(
    tradingDayBars(bars, NEW_YORK_FX_SESSION).map((bar) => bar.time),
    [utc("2026-07-15T00:00"), utc("2026-12-21T00:00")],
  );
});

test("FXCM's bar from Saturday to Sunday evening is no trading day", () => {
  // EURUSD: TradingView opens Monday 2025-12-22 at that day's own first price.
  const friday = at("2025-12-18T22:00", 1.17215, 1.17371, 1.17016, 1.17071, 153_365);
  const closed = at("2025-12-20T22:00", 1.17071, 1.17222, 1.17071, 1.17162, 50);
  const monday = at("2025-12-21T22:00", 1.17162, 1.17687, 1.17058, 1.17581, 116_999);
  assert.deepEqual(tradingDayBars([friday, closed, monday], NEW_YORK_FX_SESSION), [
    { ...friday, time: utc("2025-12-19T00:00") },
    { ...monday, time: utc("2025-12-22T00:00") },
  ]);
});

test("the trading date follows the symbol's own day", () => {
  assert.equal(tradingDate(NEW_YORK_FX_SESSION, utc("2026-12-21T21:59")), utc("2026-12-21T00:00"));
  assert.equal(tradingDate(NEW_YORK_FX_SESSION, utc("2026-12-21T22:00")), utc("2026-12-22T00:00"));
  assert.equal(tradingDate(NEW_YORK_STOCK_SESSION, utc("2026-12-22T01:00")), utc("2026-12-21T00:00"));
  assert.equal(tradingDate(null, utc("2026-12-21T23:59")), utc("2026-12-21T00:00"));
});

test("today is summed from the hour bars since 17:00 New York", () => {
  const hours = [
    at("2026-12-21T21:00", 161.701, 161.728, 161.61, 161.641, 720),
    at("2026-12-21T22:00", 161.614, 161.711, 161.538, 161.711, 538),
    at("2026-12-21T23:00", 161.712, 161.757, 161.66, 161.695, 817),
    at("2026-12-22T00:00", 161.695, 161.799, 161.638, 161.675, 2_236),
  ];
  const today = currentDayBar(hours, NEW_YORK_FX_SESSION, utc("2026-12-22T00:30"));
  assert.deepEqual(today, {
    time: utc("2026-12-22T00:00"),
    open: 161.614,
    high: 161.799,
    low: 161.538,
    close: 161.675,
    volume: 3_591,
  });
  assert.equal(currentDayBar(hours, NEW_YORK_FX_SESSION, utc("2026-12-24T00:00")), null);

  // The live price closes the day and can stretch its range.
  const days = withCurrentDay([FRIDAY, MONDAY], today, 161.9);
  assert.deepEqual(days.map((bar) => bar.time), [FRIDAY.time, MONDAY.time, today!.time]);
  assert.equal(days[2].close, 161.9);
  assert.equal(days[2].high, 161.9);
  // The feed's own bar of the same date is replaced, not doubled.
  const replaced = withCurrentDay([FRIDAY, MONDAY], { ...today!, time: MONDAY.time }, undefined);
  assert.deepEqual(replaced.map((bar) => bar.volume), [FRIDAY.volume, 3_591]);
  // Without hour bars the feed's last day takes the price.
  assert.equal(withCurrentDay([FRIDAY, MONDAY], null, 170)[1].high, 170);
  assert.deepEqual(withCurrentDay([], null, 170), []);
});

test("the market state: broker report, then a fresh tick, then the calendar", () => {
  const state = (
    now: string,
    tick: string | undefined,
    options: Partial<Parameters<typeof marketState>[0]> = {},
  ) =>
    marketState({
      reported: "unknown",
      now: utc(now),
      quoteTime: tick === undefined ? undefined : utc(tick),
      session: NEW_YORK_FX_SESSION,
      dailyBreak: false,
      ...options,
    });
  const saturday = "2026-12-19T12:00";
  const friday = "2026-12-18T21:58";
  assert.equal(state(saturday, saturday, { reported: "closed" }), "closed");
  assert.equal(state("2026-12-21T12:00", "2026-12-21T11:59"), "open");
  assert.equal(state(saturday, friday), "closed");
  assert.equal(state("2026-12-20T21:59", friday), "closed");
  // A 24/7 metal still ticks on Saturday.
  assert.equal(state(saturday, saturday), "open");
  // A silent feed on a trading day proves nothing.
  assert.equal(state("2026-12-21T12:00", friday), "unknown");
  assert.equal(state("2026-12-21T12:00", undefined), "unknown");
  // Gold pauses for an hour at 17:00 New York, forex does not.
  assert.equal(state("2026-12-21T22:30", "2026-12-21T21:59", { dailyBreak: true }), "closed");
  assert.equal(state("2026-12-21T22:30", "2026-12-21T21:59"), "unknown");
  // FXCM's forex rests on Christmas, a Friday in 2026.
  const forex = { session: tradingSessionFor({ provider: "fxcm", assetClass: "forex", quote: "USD" }) };
  assert.equal(state("2026-12-25T12:00", "2026-12-24T21:59", forex), "closed");
  assert.equal(state("2026-12-24T12:00", "2026-12-23T21:59", forex), "unknown");
  // A stock is only asked about during its regular session.
  const stock = { session: NEW_YORK_STOCK_SESSION, dailyBreak: true };
  assert.equal(state("2026-12-21T15:00", friday, stock), "unknown");
});

test("the phases of the US stock day", () => {
  const phase = (time: string) => {
    const span = stockPhase(NEW_YORK_STOCK_SESSION, utc(time))!;
    return `${span.phase} ${new Date(span.start * 1000).toISOString().slice(5, 16)}`;
  };
  // Tuesday 2026-12-22, New York is UTC-5.
  assert.equal(phase("2026-12-22T08:59"), "overnight 12-22T01:00");
  assert.equal(phase("2026-12-22T09:00"), "pre 12-22T09:00");
  assert.equal(phase("2026-12-22T14:29"), "pre 12-22T09:00");
  assert.equal(phase("2026-12-22T14:30"), "open 12-22T14:30");
  assert.equal(phase("2026-12-22T21:00"), "post 12-22T21:00");
  assert.equal(phase("2026-12-23T01:00"), "overnight 12-23T01:00");
  // The weekend: Friday 20:00 to Sunday 20:00.
  assert.equal(phase("2026-12-19T00:59"), "post 12-18T21:00");
  assert.equal(phase("2026-12-19T12:00"), "closed 12-19T01:00");
  assert.match(phase("2026-12-21T00:59"), /^closed/);
  assert.equal(phase("2026-12-21T01:00"), "overnight 12-21T01:00");
  // Christmas Eve closes at 13:00 and its post-market at 17:00; Christmas is a holiday.
  assert.equal(phase("2026-12-24T18:00"), "post 12-24T18:00");
  assert.equal(phase("2026-12-24T22:00"), "closed 12-24T22:00");
  assert.equal(phase("2026-12-25T15:00"), "holiday 12-25T05:00");
  // Summer time, UTC-4.
  assert.equal(phase("2026-07-14T13:30"), "open 07-14T13:30");
  assert.equal(stockPhase(NEW_YORK_FX_SESSION, utc("2026-12-22T09:00")), null);
  // The newest post-market that is over: 20:00 New York, 17:00 after an early close.
  const ended = (time: string) => postMarketEnd(NEW_YORK_STOCK_SESSION, utc(time));
  assert.equal(ended("2026-12-22T00:59"), utc("2026-12-19T01:00"));
  assert.equal(ended("2026-12-22T01:00"), utc("2026-12-22T01:00"));
  assert.equal(ended("2026-12-22T13:00"), utc("2026-12-22T01:00"));
  assert.equal(ended("2026-11-29T12:00"), utc("2026-11-27T22:00"));
  assert.equal(postMarketEnd(NEW_YORK_FX_SESSION, utc("2026-12-22T09:00")), null);
});

test("a stock's day is its regular session, half hour by half hour", () => {
  // Exness AAPLm quotes around the clock; 14:30-21:00 UTC is the regular session.
  const bars = [
    at("2026-12-21T14:00", 337.58, 338, 337, 337.9, 5),
    at("2026-12-21T14:30", 338.2, 341, 338.1, 340, 100),
    at("2026-12-21T20:30", 341.2, 341.9, 341.1, 341.7, 200),
    at("2026-12-21T21:00", 341.64, 350, 330, 341.94, 7),
    at("2026-12-22T14:00", 344, 345, 343, 344.5, 9),
    at("2026-12-25T15:00", 1, 1, 1, 1, 1),
  ];
  assert.deepEqual(sessionDayBars(bars, NEW_YORK_STOCK_SESSION), [
    { time: utc("2026-12-21T00:00"), open: 338.2, high: 341.9, low: 338.1, close: 341.7, volume: 300 },
  ]);
  // Before the open there is no bar of today.
  assert.equal(currentDayBar(bars, NEW_YORK_STOCK_SESSION, utc("2026-12-22T14:10")), null);
});

test("forex days are cut at 17:00 New York in winter and summer", () => {
  const bars = [
    at("2026-07-14T17:00", 1),
    at("2026-07-14T21:00", 2),
    at("2026-12-18T18:00", 3),
    at("2026-12-20T22:00", 4),
    at("2026-12-21T18:00", 5),
    at("2026-12-21T22:00", 6),
  ];
  assert.deepEqual(
    sessionDayBars(bars, NEW_YORK_FX_SESSION).map((bar) => [bar.time, bar.open, bar.close]),
    [
      [utc("2026-07-14T00:00"), 1, 1],
      [utc("2026-07-15T00:00"), 2, 2],
      [utc("2026-12-18T00:00"), 3, 3],
      [utc("2026-12-21T00:00"), 4, 5],
      [utc("2026-12-22T00:00"), 6, 6],
    ],
  );
});

test("MT5 days are summed and continued by the newest bars, other feeds have their own", () => {
  const gold = { provider: "mt5", assetClass: "metal", quote: "USD" } as const;
  const plan = detailPlan(gold);
  assert.equal(detailPlan({ ...gold }), plan);
  assert.deepEqual([plan.summed, plan.days.timeframe, plan.recent.timeframe], [true, "4H", "1H"]);
  // Only half hours start at a stock's 09:30 open.
  const stock = detailPlan({ ...gold, assetClass: "stock" });
  assert.deepEqual([stock.summed, stock.days.timeframe, stock.recent.timeframe], [true, "30m", "30m"]);
  const fxcm = detailPlan({ ...gold, provider: "fxcm" });
  assert.deepEqual([fxcm.summed, fxcm.days.timeframe], [false, "1D"]);
  assert.equal(detailPlan({ ...gold, assetClass: "crypto" }).summed, false);

  const day = (date: string, close: number) => ({ ...at(`${date}T00:00`, close), volume: 1 });
  const history: DetailHistory = {
    ...EMPTY_DETAIL_HISTORY,
    days: [day("2026-12-16", 10), day("2026-12-17", 20), day("2026-12-18", 30)],
    recent: [at("2026-12-17T12:00", 99), at("2026-12-18T12:00", 300), at("2026-12-21T12:00", 400)],
  };
  const closes = (h: DetailHistory, p = plan) => historyDays(h, p).map((bar) => bar.close);
  // The first day of the newest bars is cut by their limit.
  assert.deepEqual(closes(history), [10, 20, 300, 400]);
  // Five days alone are no history.
  assert.deepEqual(closes({ ...history, days: [] }), []);
  assert.deepEqual(closes(history, fxcm), [10, 20, 30]);
  assert.equal(joinDays(history.days, []), history.days);
});

test("average volume is the mean of the last 30 bars, today's included", () => {
  const days = dailySeries("2026-01-01T00:00", 40, () => 1).map((bar, i) => ({ ...bar, volume: i }));
  assert.equal(averageVolume(days), 24.5);
  assert.ok(Number.isNaN(averageVolume(days.slice(0, 29))));
});

test("the 52 week range spans 365 calendar days", () => {
  const days = dailySeries("2025-01-01T00:00", 400, (i) => (i === 33 ? 900 : i === 34 ? 500 : 100));
  assert.deepEqual(yearRange(days, true), { low: 100, high: 500 });
  assert.equal(yearRange([], true), null);
  // Days still being read: no range until they reach a year back.
  assert.equal(yearRange(days.slice(100), false), null);
  assert.deepEqual(yearRange(days, false), { low: 100, high: 500 });
});

test("volumes are written like TradingView", () => {
  assert.equal(formatVolume(91_110), "91.11\u202fK");
  assert.equal(formatVolume(999_996), "1.00\u202fM");
  assert.equal(formatVolume(2_970_000_000), "2.97\u202fB");
  assert.equal(formatVolume(975), "975");
  assert.equal(formatVolume(Number.NaN), "—");
});

test("performance starts at the open of the newest bar N days back", () => {
  // 2026-12-22 is day 720 of the series; prices rise by 1 a day from 1000.
  const days = dailySeries("2025-01-01T00:00", 721, (i) => 1_000 + i);
  const tiles = Object.fromEntries(performanceTiles(days, true).map((tile) => [tile.period, tile]));
  const expected = (base: number) => (1_720 / base - 1) * 100;
  assert.equal(tiles["1W"].percent, expected(1_713));
  assert.equal(tiles["1M"].percent, expected(1_690));
  assert.equal(tiles["3M"].percent, expected(1_630));
  assert.equal(tiles["6M"].percent, expected(1_540));
  assert.equal(tiles["1Y"].percent, expected(1_355));
  assert.equal(tiles.YTD.percent, expected(1_365));
  assert.deepEqual([tiles["1W"].strength, tiles["3M"].strength, tiles["6M"].strength], [1, 2, 3]);
  // The open counts, not the close.
  const gap = days.map((bar) => ({ ...bar, open: bar.open / 2 }));
  assert.equal(performanceTiles(gap, true)[0].percent, (1_720 / (1_713 / 2) - 1) * 100);
  // Too short a history has no value rather than a wrong one.
  assert.ok(Number.isNaN(performanceTiles(days.slice(-20), true)[1].percent));
  assert.ok(performanceTiles([], true).every((tile) => Number.isNaN(tile.percent)));
  // Days still being read that begin inside the year do not know its first open.
  assert.ok(Number.isNaN(performanceTiles(days.slice(-20), false)[4].percent));
  assert.ok(Number.isFinite(performanceTiles(days.slice(-20), true)[4].percent));
});

test("seasonals start every year at its first close on a leap calendar", () => {
  const days = dailySeries("2023-06-01T00:00", 1_300, (i) => 100 + i);
  const years = seasonalYears(days, true);
  assert.deepEqual(years.map(({ year }) => year), [2026, 2025, 2024]);
  for (const { points } of years) assert.deepEqual(points[0], { day: 0, percent: 0 });
  const first2025 = 100 + (utc("2025-01-01T00:00") - utc("2023-06-01T00:00")) / 86_400;
  assert.equal(years[1].points[1].percent, ((first2025 + 1) / first2025 - 1) * 100);
  // March 1 has one place in leap and common years.
  assert.equal(leapDay(2, 1), 60);
  assert.ok(years[1].points.some((point) => point.day === 60));
  assert.ok(!years[1].points.some((point) => point.day === 59));
  assert.equal(leapDayLabel(leapDay(5, 23)), "23 Jun");
});

test("a year without its January is left out while the history is still filling", () => {
  const days = dailySeries("2024-03-01T00:00", 700, (i) => 100 + i);
  assert.deepEqual(seasonalYears(days, false).map(({ year }) => year), [2026, 2025]);
  // A finished history that starts in March is a new listing.
  assert.deepEqual(seasonalYears(days, true).map(({ year }) => year), [2026, 2025, 2024]);
});

test("the hovered value is the newest one on or before the day", () => {
  const year = { year: 2026, points: [{ day: 0, percent: 0 }, { day: 3, percent: 2 }] };
  assert.equal(seasonalPointAt(year, 2)?.percent, 0);
  assert.equal(seasonalPointAt(year, 5)?.percent, 2);
  assert.equal(seasonalPointAt(year, 40), undefined);
  assert.equal(seasonalPointAt({ year: 2026, points: [] }, 0), undefined);
});

test("technical zones and votes", () => {
  assert.deepEqual(
    [-0.51, -0.5, -0.1, 0.1, 0.5, 0.51].map(technicalZone),
    ["strongSell", "sell", "neutral", "neutral", "buy", "strongBuy"],
  );
  const trend = (step: number) =>
    dailySeries("2025-01-01T00:00", 320, (i) => 1_000 + step * i).map((bar) => ({
      ...bar,
      high: bar.close + 1,
      low: bar.close - 1,
    }));
  // The 13 lagging averages lie under a steadily rising price and over a falling
  // one; Hull has no lag on a straight line and Ichimoku needs a fresh cross.
  const averages = (step: number) => technicalVotes(trend(step))!.averageVotes.slice(0, 13);
  assert.ok(averages(1).every((vote) => vote === 1));
  assert.ok(averages(-1).every((vote) => vote === -1));
  assert.equal(technicalRating([]), null);
});

test("the ADX vote needs a rising ADX above 20, not a fresh DI cross", () => {
  // Flat, then a long rise: the DI lines crossed many bars ago.
  const bars = dailySeries("2025-01-01T00:00", 120, (i) => 1_000 + Math.max(0, i - 100) * 5).map(
    (bar, i) => ({ ...bar, high: bar.close + 2 + (i % 2), low: bar.close - 2 - (i % 3) }),
  );
  const votes = technicalVotes(bars)!;
  assert.ok(votes.values.oscillators.ADX > 20);
  assert.equal(votes.oscillatorVotes[3], 1);
});

test("stored panel settings are repaired field by field", () => {
  assert.equal(normalizeSymbolDetails(undefined), DEFAULT_SYMBOL_DETAILS);
  assert.deepEqual(normalizeSymbolDetails({ ratio: 7, sections: { volume: false, news: true, notes: "x" } }), {
    ratio: 1,
    sections: { ...DEFAULT_SYMBOL_DETAILS.sections, volume: false },
  });
});

const note = (id: string, createdAt: number, text = id, updatedAt = createdAt): SymbolNote => ({
  id,
  text,
  createdAt,
  updatedAt,
});

test("the account's notes win, except the ones not saved yet", () => {
  const remote = {
    EURUSD: [note("a", 1)],
    XAUUSD: [note("other device", 4), note("b", 2, "old"), note("deleted here", 1)],
  };
  const local = {
    EURUSD: [note("deleted there", 9)],
    XAUUSD: [note("c", 3), note("b", 2, "new", 5)],
  };
  assert.deepEqual(mergeSymbolNotes(local, remote, { XAUUSD: ["c", "b", "deleted here"] }), {
    EURUSD: [note("a", 1)],
    XAUUSD: [note("other device", 4), note("c", 3), note("b", 2, "new", 5)],
  });
  // Edited later on the other device.
  const newer = { XAUUSD: [note("b", 2, "newer", 9)] };
  assert.deepEqual(mergeSymbolNotes(local, newer, { XAUUSD: ["b"] }), newer);
});

test("only changed notes are sent, a deleted one as null", () => {
  const b = note("b", 2);
  const notes = { XAUUSD: [note("a", 3), b] };
  const unsynced = joinUnsynced({ XAUUSD: ["b"] }, { XAUUSD: ["b", "gone"], EURUSD: ["x"] });
  const sent = unsyncedPatch(notes, unsynced);
  assert.deepEqual(sent, { XAUUSD: { b, gone: null }, EURUSD: { x: null } });
  assert.deepEqual(withoutSaved(notes, unsynced, sent), {});
  // Edited again while it was being saved.
  const edited = { XAUUSD: [note("a", 3), note("b", 2, "again", 7)] };
  assert.deepEqual(withoutSaved(edited, unsynced, sent), { XAUUSD: ["b"] });
});

test("notes are read by id and from the lists of the first version", () => {
  const byId = { XAUUSD: { b: note("b", 2), gone: null, a: note("a", 3) } };
  assert.deepEqual(normalizeSymbolNotes(byId), { XAUUSD: [note("a", 3), note("b", 2)] });
  assert.deepEqual(listedNoteIds(byId), {});
  assert.deepEqual(listedNoteIds({ ...byId, EURUSD: [note("x", 1)], GBPUSD: [] }), { EURUSD: ["x"] });
});

test("broken stored notes are dropped", () => {
  assert.deepEqual(
    normalizeSymbolNotes({
      EURUSD: [{ id: "a", text: "ok", createdAt: 1 }, { id: "b", text: "  ", createdAt: 2 }, null],
      XAUUSD: "x",
    }),
    { EURUSD: [note("a", 1, "ok")] },
  );
  assert.deepEqual(normalizeSymbolNotes([1]), {});
});

test("a fresh tail replaces the end of the window and refuses a hole", () => {
  assert.deepEqual(joinTail([FRIDAY, SUNDAY], [{ ...SUNDAY, volume: 9 }, MONDAY]), [
    FRIDAY,
    { ...SUNDAY, volume: 9 },
    MONDAY,
  ]);
  assert.deepEqual(joinTail([FRIDAY], []), [FRIDAY]);
  assert.equal(joinTail([FRIDAY], [MONDAY]), null);
});

test("the history feed waits for a settled symbol, refills, and stops", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
  const reads: string[] = [];
  const history: { current: DetailHistory } = { current: EMPTY_DETAIL_HISTORY };
  let pending = true;
  const plan = detailPlan(undefined);
  const stop = followDetailHistory("USDJPY", {
    plan,
    known: EMPTY_DETAIL_HISTORY,
    now: () => 1_000,
    load: async ({ timeframe, limit, refresh }, { waitMs }) => {
      reads.push(`${timeframe}:${limit}${refresh ? " fresh" : ""}${waitMs ? " held" : ""}`);
      const candles = refresh ? [{ ...MONDAY, volume: 50_000 }] : [FRIDAY, MONDAY];
      return { candles, refreshPending: timeframe === "1D" && pending };
    },
    publish: (patch) => {
      history.current = { ...history.current, ...patch };
    },
  });
  t.mock.timers.tick(399);
  await flush();
  assert.equal(reads.length, 0);
  t.mock.timers.tick(1);
  await flush();
  assert.deepEqual(reads, ["1D:1200", "1H:120", "1H:10 fresh"]);
  // The running hour comes from the refresh, not from the server's cached window.
  assert.deepEqual(history.current.recent.map((bar) => bar.volume), [FRIDAY.volume, 50_000]);
  assert.equal(history.current.days.length, 2);
  assert.equal(history.current.daysComplete, false);
  pending = false;
  // Asked again at once; the server holds that read until the window is full.
  t.mock.timers.tick(1_000);
  await flush();
  assert.deepEqual(reads.slice(3), ["1D:1200 held"]);
  assert.equal(history.current.daysComplete, true);
  t.mock.timers.tick(59_000);
  await flush();
  assert.deepEqual(reads.slice(4), ["1H:10 fresh"]);
  stop();
  t.mock.timers.tick(3_600_000);
  await flush();
  assert.equal(reads.length, 5);

  // Coming back to a symbol read a minute ago does not read its days again.
  const again = followDetailHistory("USDJPY", {
    plan,
    known: history.current,
    now: () => 61_000,
    load: async ({ timeframe }) => {
      reads.push(timeframe);
      return { candles: [] };
    },
    publish: () => undefined,
  });
  t.mock.timers.tick(400);
  await flush();
  assert.deepEqual(reads.slice(5), ["1H", "1H"]);
  again();
});

test("three years of intraday bars are read page by page, once a day", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
  const now = utc("2026-12-22T11:00") * 1_000;
  const plan = detailPlan({ provider: "mt5", assetClass: "forex", quote: "JPY" });
  const reads: (number | undefined)[] = [];
  let history = EMPTY_DETAIL_HISTORY;
  const published: boolean[] = [];
  let failing = true;
  const follow = (known: DetailHistory) =>
    followDetailHistory("USDJPYm", {
      plan,
      known,
      now: () => now,
      load: async ({ timeframe, before }) => {
        if (timeframe !== "4H") return { candles: [] };
        reads.push(before);
        if (failing) throw new Error("offline");
        const end = before ?? utc("2026-12-22T10:00") + 1;
        const last = Math.ceil(end / 14_400) * 14_400 - 14_400 + 7_200;
        const first = last - 199 * 86_400;
        return { candles: [at(new Date(first * 1000).toISOString().slice(0, 16), 1), at(new Date(last * 1000).toISOString().slice(0, 16), 2)] };
      },
      publish: (patch) => {
        if (patch.days) published.push(patch.daysComplete ?? false);
        history = { ...history, ...patch };
      },
    });
  const stop = follow(history);
  t.mock.timers.tick(400);
  await flush();
  assert.equal(history.days.length, 0);
  failing = false;
  t.mock.timers.tick(20_000);
  await flush();
  // Failed once, then pages of 200 days until 1 January 2024.
  assert.equal(reads.length, 1 + 6);
  assert.equal(reads[1], undefined);
  assert.ok(reads[2]! < utc("2026-06-10T00:00"));
  assert.ok(reads[6]! > utc("2024-01-01T00:00"));
  // Each page adds its days; the oldest of all may be cut and is left out.
  assert.equal(history.daysComplete, true);
  assert.equal(history.daysAt, now);
  assert.equal(published[0], false);
  assert.ok(history.days.length >= 6);
  const times = history.days.map((day) => day.time);
  assert.deepEqual(times, [...new Set(times)].sort((a, b) => a - b));
  stop();

  const again = follow(history);
  t.mock.timers.tick(1_000);
  await flush();
  assert.equal(reads.length, 7);
  again();
});

test("a stock's last trade is the newest minute before the post-market ended, read once", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
  let now = utc("2026-12-22T11:00") * 1_000;
  const befores: (number | undefined)[] = [];
  let history = EMPTY_DETAIL_HISTORY;
  const stop = followDetailHistory("AAPLm", {
    plan: detailPlan({ provider: "mt5", assetClass: "stock", quote: "USD" }),
    known: EMPTY_DETAIL_HISTORY,
    now: () => now,
    load: async ({ timeframe, before }) => {
      if (timeframe !== "1m") return { candles: [] };
      befores.push(before);
      return { candles: [at(new Date(before! * 1000 - 360_000).toISOString().slice(0, 16), 1)] };
    },
    publish: (patch) => {
      history = { ...history, ...patch };
    },
  });
  t.mock.timers.tick(400);
  await flush();
  assert.deepEqual(history.lastTrade, { time: utc("2026-12-22T00:54"), end: utc("2026-12-22T01:00") });
  t.mock.timers.tick(60_000);
  await flush();
  assert.equal(befores.length, 1);
  now = utc("2026-12-23T01:00") * 1_000;
  t.mock.timers.tick(60_000);
  await flush();
  assert.deepEqual(befores, [utc("2026-12-22T01:00"), utc("2026-12-23T01:00")]);
  stop();
});
