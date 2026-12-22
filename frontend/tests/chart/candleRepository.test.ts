import assert from "node:assert/strict";
import test from "node:test";
import type { MarketCandle } from "../../src/types";
import {
  mergeHistoryWithLiveCandles,
  normalizeMarketCandleSeries,
  resolveRealtimeSeriesUpdatePlan,
  upsertMarketCandleIntoSeries,
} from "../../src/services/market-data/candleSeries";
import {
  candleAtRepositoryIndex,
  createCandleRepository,
  evictCandleRepositories,
  findCandleIndexByTime,
  pruneFlatCandleSeries,
  materializeCandleRepository,
  mergeHistoryIntoCandleRepository,
  upsertCandleRepository,
} from "../../src/services/market-data/candleRepository";

function candles(count: number, startTime = 1_700_000_000): MarketCandle[] {
  return Array.from({ length: count }, (_, index) => {
    const close = 100 + index / 10;
    return {
      time: startTime + index * 60,
      open: close - 0.1,
      high: close + 0.4,
      low: close - 0.5,
      close,
      volume: 100 + index,
      closed: true,
    };
  });
}

test("chunk repository materializes a sorted flat compatibility view", () => {
  const input = candles(600);
  const repository = createCandleRepository(input);
  assert.equal(repository.length, 600);
  assert.deepEqual(repository.chunks.map((chunk) => chunk.length), [256, 256, 88]);
  assert.deepEqual(materializeCandleRepository(repository), input);
  assert.equal(materializeCandleRepository(repository), materializeCandleRepository(repository));
  assert.ok(repository.chunks.every(Object.isFrozen));
});

test("binary timestamp and global-index lookups cross chunk boundaries", () => {
  const input = candles(600);
  const repository = createCandleRepository(input);
  for (const index of [0, 255, 256, 511, 512, 599]) {
    assert.equal(findCandleIndexByTime(repository, input[index].time), index);
    assert.equal(candleAtRepositoryIndex(repository, index)?.time, input[index].time);
  }
  assert.equal(findCandleIndexByTime(repository, input[10].time + 1), -1);
  assert.equal(candleAtRepositoryIndex(repository, 600), undefined);
});

test("latest and delayed corrections clone only their affected chunk", () => {
  const input = candles(600);
  const repository = createCandleRepository(input);
  const latest = upsertCandleRepository(repository, {
    ...input[599],
    close: input[599].close + 2,
  });
  assert.equal(latest.chunks[0], repository.chunks[0]);
  assert.equal(latest.chunks[1], repository.chunks[1]);
  assert.notEqual(latest.chunks[2], repository.chunks[2]);

  const corrected = upsertCandleRepository(latest, {
    ...input[300],
    high: input[300].high + 3,
  });
  assert.equal(corrected.chunks[0], latest.chunks[0]);
  assert.notEqual(corrected.chunks[1], latest.chunks[1]);
  assert.equal(corrected.chunks[2], latest.chunks[2]);
  assert.equal(materializeCandleRepository(corrected)[300].high, input[300].high + 3);
});

test("bounded prepend keeps the current tick and only the nearest older candles", () => {
  const input = candles(5100);
  const current = createCandleRepository(input.slice(1000));
  const last = { ...input[5099], close: input[5099].high, closed: false };
  const live = upsertCandleRepository(current, last);
  const expanded = mergeHistoryIntoCandleRepository(live, input.slice(0, 1000).reverse(), 5000);
  assert.equal(expanded.firstTime, input[100].time);
  assert.equal(expanded.length, 5000);
  assert.equal(expanded.chunks.at(-1), live.chunks.at(-1));
  assert.deepEqual(materializeCandleRepository(expanded).at(-1), last);
  assert.equal(mergeHistoryIntoCandleRepository(expanded, input.slice(0, 100), 5000), expanded);
});

test("history prepend preserves existing chunk identities and flat parity", () => {
  const live = candles(600, 1_700_100_000);
  const older = candles(300, live[0].time - 300 * 60);
  const repository = createCandleRepository(live);
  const merged = mergeHistoryIntoCandleRepository(repository, older, 5_000);
  const flat = materializeCandleRepository(merged);
  assert.deepEqual(flat, mergeHistoryWithLiveCandles(older, live, 5_000));
  for (const chunk of repository.chunks) {
    assert.ok(merged.chunks.includes(chunk));
  }
});

test("overlapping history keeps live forming tail and matches legacy semantics", () => {
  const live = candles(600);
  live[599] = { ...live[599], close: 999, closed: false };
  const refresh = candles(20, live[580].time).map((candle) => ({
    ...candle,
    close: candle.close + 10,
  }));
  const repository = createCandleRepository(live);
  const merged = mergeHistoryIntoCandleRepository(repository, refresh, 5_000);
  assert.deepEqual(
    materializeCandleRepository(merged),
    mergeHistoryWithLiveCandles(refresh, live, 5_000),
  );
  assert.equal(materializeCandleRepository(merged).at(-1)?.close, 999);
  assert.equal(merged.chunks[0], repository.chunks[0]);
});

test("value-equal history tail preserves the existing repository and candle references", () => {
  const repository = createCandleRepository(candles(600));
  const current = materializeCandleRepository(repository);
  const refresh = current.slice(-20).map((candle) => ({ ...candle }));

  const merged = mergeHistoryIntoCandleRepository(repository, refresh, 5_000);
  const next = materializeCandleRepository(merged);

  assert.equal(merged, repository);
  assert.equal(next, current);
  for (let index = current.length - refresh.length; index < current.length; index += 1) {
    assert.equal(next[index], current[index]);
  }
});

test("single forming-bar change after a history refresh keeps the realtime update path", () => {
  const repository = createCandleRepository(candles(600));
  const current = materializeCandleRepository(repository);
  const refresh = current.slice(-20).map((candle) => ({ ...candle }));
  refresh[refresh.length - 1] = {
    ...refresh[refresh.length - 1],
    close: refresh[refresh.length - 1].close + 0.05,
  };

  const next = materializeCandleRepository(
    mergeHistoryIntoCandleRepository(repository, refresh, 5_000),
  );

  for (let index = 0; index < current.length - 1; index += 1) {
    assert.equal(next[index], current[index]);
  }
  assert.notEqual(next.at(-1), current.at(-1));
  assert.equal(resolveRealtimeSeriesUpdatePlan(current, next, true), "update-latest");
});

test("max-candle trim drops old chunks while retaining the newest range", () => {
  const input = candles(620);
  const repository = createCandleRepository(input, 500);
  assert.equal(repository.length, 500);
  assert.equal(materializeCandleRepository(repository)[0].time, input[120].time);
  // A new bar over the bound drops none yet; see "a full series keeps its first bar".
  const appended = upsertCandleRepository(repository, candles(1, input[619].time + 60)[0], 500);
  assert.equal(appended.length, 501);
  assert.equal(materializeCandleRepository(appended)[0].time, input[120].time);
});

test("a tick within the repository budget skips LRU comparisons", () => {
  const cached = {
    ...createCandleRepository(candles(100)),
    get lastAccess(): number { throw new Error("unexpected LRU comparison"); },
  };
  const next = evictCandleRepositories({ a: cached, b: cached }, new Set(), {
    maxRepositories: 2, maxCandles: 200,
  });
  assert.equal(next.a, cached);
  assert.equal(next.b, cached);
});

test("inactive repository budget evicts least-recently-used entries", () => {
  const repositories = {
    old: createCandleRepository(candles(100), undefined, 1),
    middle: createCandleRepository(candles(100, 1_800_000_000), undefined, 2),
    active: createCandleRepository(candles(100, 1_900_000_000), undefined, 3),
  };
  const next = evictCandleRepositories(repositories, new Set(["active"]), {
    maxRepositories: 2,
    maxCandles: 250,
  });
  assert.deepEqual(Object.keys(next).sort(), ["active", "middle"]);
});

// A 1D series under the repository threshold lives only as a flat array. A
// background 1m prefetch (900 bars, repository) used to drop it while it was
// on screen, emptying the chart after a date-range shortcut.
test("ticks retain a pending monthly window without reviving an evicted series", () => {
  const flat = { "MT5:X:1M": candles(60), "MT5:X:1m": candles(900), "MT5:Y:1m": candles(900) };
  const previous = {
    "MT5:X:1m": createCandleRepository(flat["MT5:X:1m"]),
    "MT5:Y:1m": createCandleRepository(flat["MT5:Y:1m"]),
  };
  const pruned = pruneFlatCandleSeries(flat, {}, new Set(), "MT5:X", previous);
  assert.deepEqual(Object.keys(pruned.flatSeries), ["MT5:X:1M"]);
  assert.equal(pruned.flatSeries["MT5:X:1M"], flat["MT5:X:1M"]);
});

test("a repository commit keeps the protected flat-only active series", () => {
  const flat = { "XAU:1D": candles(606), "XAU:1m": candles(900) };
  const repositories = { "XAU:1m": createCandleRepository(candles(900)) };
  const pruned = pruneFlatCandleSeries(
    flat, repositories, new Set(["XAU:1m", "XAU:1D"]), undefined, {}, { maxSeries: 0, maxCandles: 0 },
  );
  assert.deepEqual(Object.keys(pruned.flatSeries).sort(), ["XAU:1D", "XAU:1m"]);
  assert.equal(pruned.flatSeries["XAU:1D"], flat["XAU:1D"]);
  assert.equal(pruned.evictions, 0);
});

// The months of a hovered symbol were read ahead, then thrown away by the next
// 900-bar window of the chart's favourite intervals. The click read them again.
test("a repository commit keeps short series read ahead for other symbols", () => {
  const flat = { "AAPL:15m": candles(900), "EUR:1M": candles(420), "AAPL:5m": candles(900) };
  const repositories = {
    "AAPL:15m": createCandleRepository(flat["AAPL:15m"]),
    "AAPL:5m": createCandleRepository(flat["AAPL:5m"]),
  };
  const pruned = pruneFlatCandleSeries(flat, repositories, new Set(["AAPL:5m"]), "AAPL");
  assert.equal(pruned.flatSeries["EUR:1M"], flat["EUR:1M"]);
  assert.equal(pruned.evictions, 0);
});

test("short series of other symbols stay within their budget, oldest out first", () => {
  const flat = { "A:1M": candles(60), "B:1M": candles(60), "C:1M": candles(60), "X:1M": candles(60) };
  const kept = (budget: { maxSeries: number; maxCandles: number }) =>
    Object.keys(pruneFlatCandleSeries(flat, {}, new Set(), "X", {}, budget).flatSeries);
  assert.deepEqual(kept({ maxSeries: 2, maxCandles: 1_000 }), ["B:1M", "C:1M", "X:1M"]);
  assert.deepEqual(kept({ maxSeries: 9, maxCandles: 100 }), ["C:1M", "X:1M"]);
});

test("a full series keeps its first bar while live bars open", () => {
  const bar = (index: number) => ({
    time: 60 + index * 60, open: 1, high: 1, low: 1, close: 1, volume: 1, closed: true,
  });
  const history = Array.from({ length: 100 }, (_, index) => bar(index));
  let repository = createCandleRepository(history, 100);
  let series = normalizeMarketCandleSeries(history, 100);
  // A fifth more than the bound, then the oldest go in one step.
  for (let index = 100; index < 120; index += 1) {
    repository = upsertCandleRepository(repository, bar(index), 100);
    series = upsertMarketCandleIntoSeries(series, bar(index), 100);
    assert.equal(repository.firstTime, 60);
    assert.equal(series[0].time, 60);
    assert.equal(repository.length, index + 1);
  }
  // A quote of the newest bar and a refresh of the last bars drop nothing.
  const quote = { ...bar(119), close: 2, high: 2 };
  assert.equal(upsertCandleRepository(repository, quote, 100).length, 120);
  assert.equal(upsertMarketCandleIntoSeries(series, quote, 100).length, 120);
  assert.equal(mergeHistoryIntoCandleRepository(repository, [bar(118), quote], 100).firstTime, 60);
  // Nor does an older page that arrives once the series is full.
  assert.equal(mergeHistoryIntoCandleRepository(repository, [{ ...bar(0), time: 1 }], 100), repository);
  assert.deepEqual(mergeHistoryWithLiveCandles([{ ...bar(0), time: 1 }], series, 100), series);
  repository = upsertCandleRepository(repository, bar(120), 100);
  assert.equal(repository.length, 100);
  assert.equal(repository.lastTime, bar(120).time);
  assert.deepEqual(
    upsertMarketCandleIntoSeries(series, bar(120), 100).map((item) => item.time),
    materializeCandleRepository(repository).map((item) => item.time),
  );
});
