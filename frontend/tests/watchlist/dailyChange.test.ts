import assert from "node:assert/strict";
import test from "node:test";
import {
  dailyChangeReference,
  dailySessionFor,
  NEW_YORK_FX_SESSION,
  NEW_YORK_STOCK_SESSION,
  sessionChangeReference,
  sessionCloseBounds,
  listedQuote,
  referenceCoversQuote,
  referenceMissesClose,
  withDailyChange,
} from "../../src/services/market-data/dailyChange";
import type { MarketQuote } from "../../src/types";

const DAY = 86_400;
// A daily bar open (00:00 UTC); the test names its weekdays Mon..Fri.
const THU = 1_764_720_000;
const bars = [
  { time: THU - 3 * DAY, close: 100 }, // Mon
  { time: THU - 2 * DAY, close: 101 }, // Tue
  { time: THU - DAY, close: 102 }, // Wed
  { time: THU, close: 104 }, // Thu (current, unfinished)
];

const quote = (last: number, timestamp: number): MarketQuote => ({
  symbol: "XAUUSDM",
  last,
  change: Number.NaN,
  changePct: Number.NaN,
  volume: 0,
  timestamp,
});

test("Chg is measured from the previous finished daily bar, not the last tick", () => {
  const reference = dailyChangeReference(bars, THU + 15 * 3600);
  assert.equal(reference?.prevClose, 102);
  const filled = withDailyChange(quote(105.06, (THU + 15 * 3600) * 1000), reference);
  assert.ok(Math.abs(filled.change - 3.06) < 1e-9);
  assert.ok(Math.abs(filled.changePct - 3) < 1e-9);
  assert.equal(filled.prevClose, 102);
});

test("a stale D1 window without today's bar still resolves yesterday's close", () => {
  const reference = dailyChangeReference(bars.slice(0, 3), THU + 3600);
  assert.equal(reference?.prevClose, 102);
});

test("a weekend quote (Friday's last tick) compares with Thursday's close", () => {
  const friday = THU + DAY;
  const withFriday = [...bars, { time: friday, close: 106 }];
  const reference = dailyChangeReference(withFriday, friday + DAY - 60);
  assert.equal(reference?.prevClose, 104);
});

test("the reference expires once a newer daily bar has finished", () => {
  const reference = dailyChangeReference(bars, THU + 3600);
  assert.ok(reference);
  assert.equal(referenceCoversQuote(reference, THU + DAY - 1), true);
  assert.equal(referenceCoversQuote(reference, THU + DAY), false);
});

test("unknown reference leaves change unknown instead of zero", () => {
  const filled = withDailyChange(quote(1, 1), null);
  assert.ok(Number.isNaN(filled.change));
  assert.ok(Number.isNaN(filled.changePct));
});

// --- Forex/metals: TradingView's trading day closes at 17:00 New York. ---

const HOUR = 3_600;
const utc = (iso: string) => Date.parse(iso) / 1000;
const barsEvery = (step: number) => (fromIso: string, closes: number[]) =>
  closes.map((close, i) => ({ time: utc(fromIso) + i * step, open: closes[i - 1] ?? close, close }));
const hourBars = barsEvery(HOUR);
const halfHourBars = barsEvery(HOUR / 2);

test("MT5 forex, metals, indices and commodities use the 17:00 New York session", () => {
  for (const assetClass of ["forex", "metal", "index", "commodity"] as const) {
    assert.equal(dailySessionFor({ provider: "mt5", assetClass }), NEW_YORK_FX_SESSION, assetClass);
  }
  // Crypto: TradingView's day is the UTC day, like the D1 bar.
  assert.equal(dailySessionFor({ provider: "mt5", assetClass: "crypto" }), null);
  assert.equal(
    dailySessionFor({ provider: "mt5", assetClass: "stock", quote: "USD" }),
    NEW_YORK_STOCK_SESSION,
  );
  // A non-US listing has other hours: keep the broker D1 rather than guess.
  assert.equal(dailySessionFor({ provider: "mt5", assetClass: "stock", quote: "EUR" }), null);
  assert.equal(dailySessionFor({ provider: "binance", assetClass: "crypto" }), null);
  assert.equal(dailySessionFor(undefined), null);
});

test("the New York close follows DST: 22:00 UTC in winter, 21:00 UTC in summer", () => {
  const winter = sessionCloseBounds(NEW_YORK_FX_SESSION, utc("2026-12-11T08:00:00Z"));
  assert.equal(winter.close, utc("2026-12-10T22:00:00Z"));
  assert.equal(winter.next, utc("2026-12-11T22:00:00Z"));
  const summer = sessionCloseBounds(NEW_YORK_FX_SESSION, utc("2026-07-15T21:30:00Z"));
  assert.equal(summer.close, utc("2026-07-15T21:00:00Z"));
  // The day DST ends (2026-11-01): Friday's close was 21:00 UTC, Monday's is 22:00 UTC.
  const afterSwitch = sessionCloseBounds(NEW_YORK_FX_SESSION, utc("2026-11-02T12:00:00Z"));
  assert.equal(afterSwitch.close, utc("2026-11-01T22:00:00Z"));
});

test("EURAUD measures from the 17:00 New York close, not the broker's midnight D1 close", () => {
  // Exness EURAUDm H1 closes, 2026-12-10 20:00..2026-12-11 07:00 UTC (production feed).
  const bars = hourBars("2026-12-10T20:00:00Z", [
    1.65432, 1.65467, 1.65392, 1.65744, 1.65643, 1.65994, 1.66108, 1.65916, 1.65908, 1.66026,
    1.65899, 1.65926,
  ]);
  const quoteTime = utc("2026-12-11T08:10:00Z");
  const reference = sessionChangeReference(bars, quoteTime, NEW_YORK_FX_SESSION);
  // The 21:00 UTC bar ends at 17:00 New York; D1 would have used 1.65744 (+0.11%).
  assert.equal(reference?.prevClose, 1.65467);
  assert.equal(reference?.validUntil, utc("2026-12-11T22:00:00Z"));
  const filled = withDailyChange(quote(1.65926, quoteTime * 1000), reference);
  assert.equal(filled.changePct.toFixed(2), "0.28");
});

test("a weekend forex quote compares Friday's close with Thursday's 17:00 close", () => {
  // Thursday 2026-12-10 21:00 UTC bar (ends 17:00 NY) through Friday 21:00 UTC (last bar).
  const bars = hourBars("2026-12-10T21:00:00Z", Array.from({ length: 25 }, (_, i) => 100 + i));
  const fridayLastTick = utc("2026-12-11T21:59:00Z");
  const reference = sessionChangeReference(bars, fridayLastTick, NEW_YORK_FX_SESSION);
  assert.equal(reference?.prevClose, 100);
  assert.equal(referenceCoversQuote(reference!, fridayLastTick), true);
});

test("the first Sunday tick compares with Friday's close", () => {
  const friday = hourBars("2026-12-11T20:00:00Z", [110, 111]);
  const sundayOpen = { time: utc("2026-12-13T22:00:00Z"), open: 112, close: 112 };
  const reference = sessionChangeReference(
    [...friday, sundayOpen],
    utc("2026-12-13T22:05:00Z"),
    NEW_YORK_FX_SESSION,
  );
  assert.equal(reference?.prevClose, 111);
});

test("an H1 window that stops before the session close is not trusted", () => {
  // Quote just after 17:00 NY but the bar ending at the close is not in the window yet.
  const bars = hourBars("2026-12-11T18:00:00Z", [1, 2, 3]);
  assert.equal(
    sessionChangeReference(bars, utc("2026-12-11T22:00:30Z"), NEW_YORK_FX_SESSION),
    null,
  );
});

test("an index CFD measures from the last price before the 17:00-18:00 New York pause", () => {
  // Exness US30m pauses 22:00-23:00 UTC in winter: no 22:00 bar.
  const bars = [
    ...hourBars("2026-12-10T19:00:00Z", [48_900, 49_000, 49_080]),
    ...hourBars("2026-12-10T23:00:00Z", [48_950, 48_900, 48_870]),
  ];
  const reference = sessionChangeReference(bars, utc("2026-12-11T01:30:00Z"), NEW_YORK_FX_SESSION);
  assert.equal(reference?.prevClose, 49_080);
});

// --- US stocks: regular 09:30-16:00 New York session. ---

// Regular-session half hours (UTC, winter: 14:30..20:30) for the given dates.
const regularBars = (days: [string, number][]) =>
  days.flatMap(([date, close]) =>
    halfHourBars(`${date}T14:30:00Z`, Array.from({ length: 13 }, (_, i) => close - 12 + i)),
  );

test("a US stock keeps the previous day's change until the 09:30 New York open", () => {
  const bars = [
    ...regularBars([["2026-12-09", 352], ["2026-12-10", 341]]),
    // Exness extended hours after the close and before the open.
    ...halfHourBars("2026-12-10T21:00:00Z", [341.2, 340.8, 340.5, 341.1]),
  ];
  // Friday 05:00 New York (pre-market): Wednesday's close is still the reference.
  const preMarket = sessionChangeReference(bars, utc("2026-12-11T10:00:00Z"), NEW_YORK_STOCK_SESSION);
  assert.equal(preMarket?.prevClose, 352);
  assert.equal(preMarket?.validUntil, utc("2026-12-11T14:30:00Z"));
  // Thursday 10:00 New York (regular session): Wednesday's close.
  const regular = sessionChangeReference(bars, utc("2026-12-10T15:00:00Z"), NEW_YORK_STOCK_SESSION);
  assert.equal(regular?.prevClose, 352);
  // Friday after the open: Thursday's 16:00 close (the 20:30 UTC bar), not after-hours prices.
  const fridayBars = [...bars, ...halfHourBars("2026-12-11T14:30:00Z", [339])];
  const friday = sessionChangeReference(fridayBars, utc("2026-12-11T14:45:00Z"), NEW_YORK_STOCK_SESSION);
  assert.equal(friday?.prevClose, 341);
});

test("a stock without extended hours shows its last session's change after the close", () => {
  // Last tick Thursday 15:59 New York; the market is closed when the quote is read.
  const bars = regularBars([["2026-12-09", 312], ["2026-12-10", 303]]);
  const reference = sessionChangeReference(bars, utc("2026-12-10T20:59:59Z"), NEW_YORK_STOCK_SESSION);
  assert.equal(reference?.prevClose, 312);
});

test("a stock on Monday before the open still compares Friday with Thursday", () => {
  const bars = regularBars([["2026-12-10", 100], ["2026-12-11", 104]]);
  const mondayPreMarket = utc("2026-12-14T12:00:00Z");
  const reference = sessionChangeReference(bars, mondayPreMarket, NEW_YORK_STOCK_SESSION);
  assert.equal(reference?.prevClose, 100);
  assert.equal(reference?.validUntil, utc("2026-12-14T14:30:00Z"));
});

test("the stock close follows DST: 20:00 UTC in summer", () => {
  const summer = sessionCloseBounds(NEW_YORK_STOCK_SESSION, utc("2026-07-15T15:00:00Z"));
  assert.equal(summer.close, utc("2026-07-14T20:00:00Z"));
  assert.equal(summer.next, utc("2026-07-16T13:30:00Z"));
});

test("on a US holiday a stock keeps the last session's change all day", () => {
  // Thanksgiving 2026-11-26 is closed; Wednesday 11-25 is the last session.
  const bars = regularBars([["2026-11-24", 200], ["2026-11-25", 210]]);
  const holidayNoon = utc("2026-11-26T17:00:00Z");
  const reference = sessionChangeReference(bars, holidayNoon, NEW_YORK_STOCK_SESSION);
  assert.equal(reference?.prevClose, 200);
  // Valid until Friday's 09:30 open.
  assert.equal(reference?.validUntil, utc("2026-11-27T14:30:00Z"));
});

test("after an early-close day the reference is the 13:00 New York close", () => {
  // Friday 2026-11-27 closes 13:00 New York (18:00 UTC); Exness keeps quoting after it.
  const bars = [
    ...halfHourBars("2026-11-27T14:30:00Z", [297, 298, 299, 300, 301, 302, 303]),
    ...halfHourBars("2026-11-27T18:00:00Z", [310, 311, 312]),
  ];
  const mondayOpen = utc("2026-11-30T15:00:00Z");
  const reference = sessionChangeReference(
    [...bars, ...halfHourBars("2026-11-30T14:30:00Z", [305])],
    mondayOpen,
    NEW_YORK_STOCK_SESSION,
  );
  assert.equal(reference?.prevClose, 303);
});

test("Good Friday is skipped: the next Monday compares with Thursday's close", () => {
  // 2026-04-03 is Good Friday.
  // Summer time: the regular session is 13:30-20:00 UTC, so the 19:30 bar ends at the close.
  const day = (close: number) => Array.from({ length: 13 }, (_, i) => close - 12 + i);
  const bars = [
    ...halfHourBars("2026-04-01T13:30:00Z", day(50)),
    ...halfHourBars("2026-04-02T13:30:00Z", day(52)),
    ...halfHourBars("2026-04-06T13:30:00Z", [53, 54]),
  ];
  const reference = sessionChangeReference(bars, utc("2026-04-06T15:00:00Z"), NEW_YORK_STOCK_SESSION);
  assert.equal(reference?.prevClose, 52);
});

test("outside its regular session a stock is listed at that session's close, the live price stays", () => {
  const regular = regularBars([["2026-12-09", 352], ["2026-12-10", 341]]);
  const bars = [...regular, ...halfHourBars("2026-12-10T21:00:00Z", [341.2, 344.18])];
  const preMarket = utc("2026-12-11T10:00:00Z");
  const reference = sessionChangeReference(bars, preMarket, NEW_YORK_STOCK_SESSION);
  const filled = withDailyChange(quote(344.18, preMarket * 1000), reference);
  assert.equal(filled.last, 344.18);
  assert.deepEqual(filled.regular, { open: 329, last: 341, change: -11, changePct: (-11 / 352) * 100 });
  const listed = listedQuote(filled);
  assert.deepEqual([listed.last, listed.change], [341, -11]);
  assert.equal(listed.timestamp, filled.timestamp);

  // The next session starts: the live price again.
  const open = sessionChangeReference(
    [...bars, ...halfHourBars("2026-12-11T14:30:00Z", [345])],
    utc("2026-12-11T14:45:00Z"),
    NEW_YORK_STOCK_SESSION,
  );
  const live = withDailyChange(filled, open);
  // The filled quote is still Friday's pre-market one, only a tick after the open is not.
  assert.equal(withDailyChange({ ...live, timestamp: utc("2026-12-11T14:45:00Z") * 1000 }, open).regular, undefined);
  const forex = quote(1.1, preMarket * 1000);
  assert.equal(listedQuote(forex), forex);
  assert.equal(listedQuote(undefined), undefined);
});

test("a reference read during the session is read again after the close, once a bar proves it", () => {
  const bars = regularBars([["2026-12-09", 352], ["2026-12-10", 341]]);
  const during = sessionChangeReference(bars, utc("2026-12-10T18:00:00Z"), NEW_YORK_STOCK_SESSION)!;
  const closed = utc("2026-12-10T21:00:05Z");
  assert.equal(referenceMissesClose(during, utc("2026-12-10T20:59:59Z")), false);
  assert.equal(referenceMissesClose(during, closed), true);
  // Meanwhile the change keeps its base instead of turning into "—".
  assert.equal(withDailyChange(quote(342, closed * 1000), during).change, -10);
  // The last bar may still be running until a later one exists.
  const early = sessionChangeReference(bars, closed, NEW_YORK_STOCK_SESSION)!;
  assert.equal(early.regular, undefined);
  const after = [...bars, ...halfHourBars("2026-12-10T21:00:00Z", [341.5])];
  const settled = sessionChangeReference(after, closed, NEW_YORK_STOCK_SESSION)!;
  assert.equal(settled.regular?.last, 341);
  assert.equal(referenceMissesClose(settled, closed), false);
});
