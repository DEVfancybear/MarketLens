/**
 * TradingView's "Technicals" rating: 15 moving averages and 11 oscillators each
 * vote buy (1), sell (-1) or neutral (0). The two group averages are averaged
 * into one number, which falls in one of five zones.
 *
 * Checked on 2026-12-22 against TradingView: with its own daily bars for
 * OANDA:XAUUSD and NASDAQ:AAPL both group averages are equal. The ADX vote is
 * not the published "DI lines just crossed" rule; over the scanner's symbols
 * "ADX above 20 and rising, on the side of the larger DI" is what fits.
 */
import type { MarketCandle } from "@/types";

export type TechnicalZone = "strongSell" | "sell" | "neutral" | "buy" | "strongBuy";
export type TechnicalVote = -1 | 0 | 1;

export interface TechnicalRating {
  zone: TechnicalZone;
  /** Average of `movingAverages` and `oscillators`, -1..1. */
  value: number;
  movingAverages: number;
  oscillators: number;
}

type Bar = Pick<MarketCandle, "high" | "low" | "close" | "volume">;
type Series = readonly number[];

export const TECHNICAL_ZONES: readonly TechnicalZone[] = [
  "strongSell",
  "sell",
  "neutral",
  "buy",
  "strongBuy",
];

/** Zone borders: beyond 0.5 is "strong", within 0.1 is neutral. */
export function technicalZone(value: number): TechnicalZone {
  if (value < -0.5) return "strongSell";
  if (value < -0.1) return "sell";
  if (value <= 0.1) return "neutral";
  if (value <= 0.5) return "buy";
  return "strongBuy";
}

// ---------------------------------------------------------------- series math
// Every helper returns an array as long as its input; NaN = not defined yet.

function sma(source: Series, length: number): number[] {
  const out = new Array<number>(source.length).fill(Number.NaN);
  let sum = 0;
  let valid = 0;
  for (let i = 0; i < source.length; i += 1) {
    if (Number.isFinite(source[i])) {
      sum += source[i];
      valid += 1;
    }
    const dropped = i - length;
    if (dropped >= 0 && Number.isFinite(source[dropped])) {
      sum -= source[dropped];
      valid -= 1;
    }
    if (valid === length) out[i] = sum / length;
  }
  return out;
}

/** Exponential smoothing seeded with the first `length` values' average. */
function smooth(source: Series, length: number, alpha: number): number[] {
  const out = new Array<number>(source.length).fill(Number.NaN);
  const seed = sma(source, length);
  let previous = Number.NaN;
  for (let i = 0; i < source.length; i += 1) {
    previous = Number.isFinite(previous)
      ? alpha * source[i] + (1 - alpha) * previous
      : seed[i];
    out[i] = previous;
  }
  return out;
}

const ema = (source: Series, length: number) => smooth(source, length, 2 / (length + 1));
/** Wilder's average (Pine `ta.rma`). */
const rma = (source: Series, length: number) => smooth(source, length, 1 / length);

function wma(source: Series, length: number): number[] {
  const weights = (length * (length + 1)) / 2;
  return source.map((_, i) => {
    if (i < length - 1) return Number.NaN;
    let sum = 0;
    for (let k = 0; k < length; k += 1) sum += source[i - k] * (length - k);
    return sum / weights;
  });
}

function rolling(source: Series, length: number, pick: (a: number, b: number) => number): number[] {
  return source.map((_, i) => {
    if (i < length - 1) return Number.NaN;
    let best = source[i];
    for (let k = 1; k < length; k += 1) best = pick(best, source[i - k]);
    return best;
  });
}

const highest = (source: Series, length: number) => rolling(source, length, Math.max);
const lowest = (source: Series, length: number) => rolling(source, length, Math.min);

/** Position of `source` between the lowest low and highest high, 0..100. */
function stochastic(source: Series, high: Series, low: Series, length: number): number[] {
  const top = highest(high, length);
  const bottom = lowest(low, length);
  return source.map((value, i) => ((value - bottom[i]) / (top[i] - bottom[i])) * 100);
}

function rsi(close: Series, length: number): number[] {
  const change = close.map((value, i) => (i === 0 ? Number.NaN : value - close[i - 1]));
  const up = rma(change.map((value) => Math.max(value, 0)), length);
  const down = rma(change.map((value) => Math.max(-value, 0)), length);
  return up.map((value, i) => (down[i] === 0 ? 100 : 100 - 100 / (1 + value / down[i])));
}

function commodityChannel(source: Series, length: number): number[] {
  const mean = sma(source, length);
  return source.map((value, i) => {
    if (!Number.isFinite(mean[i])) return Number.NaN;
    let deviation = 0;
    for (let k = 0; k < length; k += 1) deviation += Math.abs(source[i - k] - mean[i]);
    return (value - mean[i]) / ((0.015 * deviation) / length);
  });
}

function trueRange(high: Series, low: Series, close: Series): number[] {
  return high.map((value, i) =>
    i === 0
      ? Number.NaN
      : Math.max(value, close[i - 1]) - Math.min(low[i], close[i - 1]),
  );
}

function directionalMovement(high: Series, low: Series, close: Series, length: number) {
  const up = high.map((value, i) => (i === 0 ? Number.NaN : value - high[i - 1]));
  const down = low.map((value, i) => (i === 0 ? Number.NaN : low[i - 1] - value));
  const range = rma(trueRange(high, low, close), length);
  const directional = (own: Series, other: Series) =>
    rma(
      own.map((value, i) =>
        Number.isFinite(value) ? (value > other[i] && value > 0 ? value : 0) : Number.NaN,
      ),
      length,
    ).map((value, i) => (100 * value) / range[i]);
  const plus = directional(up, down);
  const minus = directional(down, up);
  const adx = rma(
    plus.map((value, i) => {
      const sum = value + minus[i];
      return (100 * Math.abs(value - minus[i])) / (sum === 0 ? 1 : sum);
    }),
    length,
  );
  return { plus, minus, adx };
}

function ultimateOscillator(high: Series, low: Series, close: Series): number[] {
  const range = trueRange(high, low, close);
  const pressure = close.map((value, i) =>
    i === 0 ? Number.NaN : value - Math.min(low[i], close[i - 1]),
  );
  // Both sums share a window, so the ratio of averages equals the ratio of sums.
  const average = (length: number) => {
    const top = sma(pressure, length);
    const bottom = sma(range, length);
    return top.map((value, i) => value / bottom[i]);
  };
  const [short, middle, long] = [average(7), average(14), average(28)];
  return short.map((value, i) => (100 * (4 * value + 2 * middle[i] + long[i])) / 7);
}

// ---------------------------------------------------------------- votes

const vote = (buy: boolean, sell: boolean): TechnicalVote => (buy ? 1 : sell ? -1 : 0);

/** Mean of the votes whose inputs exist; NaN when none does. */
function averageVote(votes: readonly (TechnicalVote | null)[]): number {
  const cast = votes.filter((value): value is TechnicalVote => value !== null);
  if (!cast.length) return Number.NaN;
  return cast.reduce<number>((sum, value) => sum + value, 0) / cast.length;
}

export interface TechnicalValues {
  movingAverages: Record<string, number>;
  oscillators: Record<string, number>;
}

/** The last bar's indicator values and votes, or null without enough bars. */
export function technicalVotes(bars: readonly Bar[]) {
  const last = bars.length - 1;
  if (last < 2) return null;
  const high = bars.map((bar) => bar.high);
  const low = bars.map((bar) => bar.low);
  const close = bars.map((bar) => bar.close);
  const price = close[last];
  const all = (...values: number[]) => values.every(Number.isFinite);
  const when = (values: number[], buy: () => boolean, sell: () => boolean) =>
    all(...values) ? vote(buy(), sell()) : null;

  // ---- moving averages
  const averages: Record<string, number> = {};
  for (const length of [10, 20, 30, 50, 100, 200]) {
    averages[`EMA${length}`] = ema(close, length)[last];
    averages[`SMA${length}`] = sma(close, length)[last];
  }
  const traded = sma(close.map((value, i) => value * bars[i].volume), 20)[last];
  averages.VWMA = traded / sma(bars.map((bar) => bar.volume), 20)[last];
  const half = wma(close, 4);
  const full = wma(close, 9);
  averages.HullMA9 = wma(half.map((value, i) => 2 * value - full[i]), 3)[last];
  const averageVotes = Object.values(averages).map((value) =>
    when([value], () => value < price, () => value > price),
  );
  const middle = (length: number) =>
    (highest(high, length)[last] + lowest(low, length)[last]) / 2;
  const conversion = middle(9);
  const base = middle(26);
  const leadA = (conversion + base) / 2;
  const leadB = middle(52);
  averageVotes.push(
    when(
      [conversion, base, leadB],
      () =>
        leadA > leadB &&
        price > leadA &&
        price < base &&
        close[last - 1] < conversion &&
        price > conversion,
      () =>
        leadB > leadA &&
        price < leadB &&
        price > base &&
        close[last - 1] > conversion &&
        price < conversion,
    ),
  );
  averages.IchimokuBase = base;

  // ---- oscillators
  const tail = (series: Series) => [series[last], series[last - 1], series[last - 2]] as const;
  const typical = close.map((value, i) => (high[i] + low[i] + value) / 3);
  const median = high.map((value, i) => (value + low[i]) / 2);
  const strength = rsi(close, 14);
  const [rsi0, rsi1] = tail(strength);
  const stochK = sma(stochastic(close, high, low, 14), 3);
  const [k0, k1] = tail(stochK);
  const [d0, d1] = tail(sma(stochK, 3));
  const [cci0, cci1] = tail(commodityChannel(typical, 20));
  const movement = directionalMovement(high, low, close, 14);
  const [adx0, adx1] = tail(movement.adx);
  const plus = movement.plus[last];
  const minus = movement.minus[last];
  const slow = sma(median, 34);
  const [ao0, ao1, ao2] = tail(sma(median, 5).map((value, i) => value - slow[i]));
  const [mom0, mom1] = tail(close.map((value, i) => (i < 10 ? Number.NaN : value - close[i - 10])));
  const slowEma = ema(close, 26);
  const macd = ema(close, 12).map((value, i) => value - slowEma[i]);
  const macdSignal = ema(macd, 9)[last];
  const stochRsiK = sma(stochastic(strength, strength, strength, 14), 3);
  const [rk0, rk1] = tail(stochRsiK);
  const [rd0, rd1] = tail(sma(stochRsiK, 3));
  const [wr0, wr1] = tail(stochastic(close, high, low, 14).map((value) => value - 100));
  const average13 = ema(close, 13);
  const [bull0, bull1] = tail(high.map((value, i) => value - average13[i]));
  const [bear0, bear1] = tail(low.map((value, i) => value - average13[i]));
  const uo0 = ultimateOscillator(high, low, close)[last];
  const trend = averages.EMA50;
  const up = price > trend;
  const down = price < trend;

  const oscillatorVotes = [
    when([rsi0, rsi1], () => rsi0 < 30 && rsi1 < rsi0, () => rsi0 > 70 && rsi1 > rsi0),
    when(
      [k0, k1, d0, d1],
      () => k0 < 20 && d0 < 20 && k0 > d0 && k1 < d1,
      () => k0 > 80 && d0 > 80 && k0 < d0 && k1 > d1,
    ),
    when([cci0, cci1], () => cci0 < -100 && cci0 > cci1, () => cci0 > 100 && cci0 < cci1),
    when(
      [adx0, adx1, plus, minus],
      () => adx0 > 20 && adx0 > adx1 && plus > minus,
      () => adx0 > 20 && adx0 > adx1 && plus < minus,
    ),
    when(
      [ao0, ao1, ao2],
      () => (ao0 > 0 && ao1 <= 0) || (ao0 > 0 && ao1 > 0 && ao0 > ao1 && ao2 > ao1),
      () => (ao0 < 0 && ao1 >= 0) || (ao0 < 0 && ao1 < 0 && ao0 < ao1 && ao2 < ao1),
    ),
    when([mom0, mom1], () => mom0 > mom1, () => mom0 < mom1),
    when([macd[last], macdSignal], () => macd[last] > macdSignal, () => macd[last] < macdSignal),
    when(
      [rk0, rk1, rd0, rd1, trend],
      () => down && rk0 < 20 && rd0 < 20 && rk0 > rd0 && rk1 < rd1,
      () => up && rk0 > 80 && rd0 > 80 && rk0 < rd0 && rk1 > rd1,
    ),
    when([wr0, wr1], () => wr0 < -80 && wr0 > wr1, () => wr0 > -20 && wr0 < wr1),
    when(
      [bull0, bull1, bear0, bear1, trend],
      () => up && bear0 < 0 && bear0 > bear1,
      () => down && bull0 > 0 && bull0 < bull1,
    ),
    when([uo0], () => uo0 > 70, () => uo0 < 30),
  ];

  return {
    averageVotes,
    oscillatorVotes,
    values: {
      movingAverages: averages,
      oscillators: {
        RSI: rsi0,
        "Stoch.K": k0,
        "Stoch.D": d0,
        CCI20: cci0,
        ADX: adx0,
        AO: ao0,
        Mom: mom0,
        "MACD.macd": macd[last],
        "MACD.signal": macdSignal,
        "Stoch.RSI.K": rk0,
        "W.R": wr0,
        BBPower: bull0 + bear0,
        UO: uo0,
      },
    } satisfies TechnicalValues,
  };
}

export function technicalRating(bars: readonly Bar[]): TechnicalRating | null {
  const votes = technicalVotes(bars);
  if (!votes) return null;
  const movingAverages = averageVote(votes.averageVotes);
  const oscillators = averageVote(votes.oscillatorVotes);
  const value = (movingAverages + oscillators) / 2;
  if (!Number.isFinite(value)) return null;
  return { zone: technicalZone(value), value, movingAverages, oscillators };
}
