import type { DrawingDataBar } from "../../../../types/drawing";
import type { ProfileStudy } from "../../../../types/studyTools";

/** Prices of row `i` run from `base + i * step` to `base + (i + 1) * step`. */
export interface VolumeProfile {
  base: number;
  step: number;
  up: Float64Array;
  down: Float64Array;
  /** Row numbers: most volume, and the ends of the value area. */
  poc: number;
  valueAreaLow: number;
  valueAreaHigh: number;
  /** Volume of the fullest row. */
  peak: number;
  /** Per chart bar, with `developing`: the levels as they stood at that bar. */
  developing?: readonly ProfileLevels[];
}

interface ProfileLevels {
  poc: number;
  valueAreaLow: number;
  valueAreaHigh: number;
}

export type ProfileOptions = Pick<ProfileStudy, "rowsLayout" | "rowSize" | "valueArea"> & {
  tickSize?: number;
  developing?: boolean;
};

/** TradingView widens the rows rather than build more than this. */
const MAX_ROWS = 6_000;
/** Absorbs the rounding of prices like 0.1 + 0.2 when dividing by a tick. */
const EPSILON = 1e-7;

/**
 * Price rows (measured on TradingView, 2026-12-22). "Number of rows" starts at
 * the lowest price and rounds the row height up to whole ticks; "Ticks per row"
 * lies on multiples of the row height.
 */
function profileRows(low: number, high: number, options: ProfileOptions) {
  const tick = options.tickSize && options.tickSize > 0 ? options.tickSize : 0;
  const range = high - low;
  const smallest = tick || Math.max(Math.abs(low) * 1e-12, Number.MIN_VALUE);
  if (options.rowsLayout === "ticks" && tick) {
    let step = options.rowSize * tick;
    step *= Math.max(1, Math.ceil(range / step / MAX_ROWS));
    const base = Math.floor(low / step + EPSILON) * step;
    return { base, step, count: Math.max(1, Math.ceil((high - base) / step - EPSILON)) };
  }
  let step = range / Math.min(MAX_ROWS, options.rowSize);
  if (tick) step = Math.ceil(step / tick - EPSILON) * tick;
  step = Math.max(step, smallest);
  return { base: low, step, count: Math.max(1, Math.ceil(range / step - EPSILON)) };
}

/** Volume of one bar, spread evenly over the prices it covers. */
function addBar(profile: VolumeProfile, bar: DrawingDataBar, isUp: boolean) {
  if (!(bar.volume > 0)) return;
  const { base, step } = profile;
  const side = isUp ? profile.up : profile.down;
  const last = side.length - 1;
  const rowAt = (price: number) => Math.max(0, Math.min(last, Math.floor((price - base) / step + EPSILON)));
  const low = Math.min(bar.low, bar.high);
  const high = Math.max(bar.low, bar.high);
  const first = rowAt(low);
  const end = Math.max(first, Math.min(last, Math.ceil((high - base) / step - EPSILON) - 1));
  if (first === end) {
    side[first] += bar.volume;
    return;
  }
  const density = bar.volume / (high - low);
  for (let row = first; row <= end; row += 1) {
    const from = Math.max(low, base + row * step);
    const to = Math.min(high, base + (row + 1) * step);
    side[row] += Math.max(0, to - from) * density;
  }
}

/** The fullest row, and the rows around it that hold `valueArea` % of the volume. */
function profileLevels({ up, down }: Pick<VolumeProfile, "up" | "down">, valueArea: number): ProfileLevels & { peak: number } {
  const volume = (row: number) => up[row] + down[row];
  let total = 0;
  let poc = 0;
  for (let row = 0; row < up.length; row += 1) {
    total += volume(row);
    if (volume(row) > volume(poc)) poc = row;
  }
  let low = poc;
  let high = poc;
  let left = total * valueArea / 100 - volume(poc);
  while (left > 0 && (low > 0 || high < up.length - 1)) {
    const below = low > 0 ? volume(low - 1) : -1;
    const above = high < up.length - 1 ? volume(high + 1) : -1;
    // Equal neighbours: the one closer to the point of control, then the upper.
    const takeAbove = above === below ? high + 1 - poc <= poc - (low - 1) : above > below;
    const next = takeAbove ? above : below;
    // A row that would exceed the share is not part of the area any more.
    if (next > left + total * 1e-9) break;
    left -= next;
    if (takeAbove) high += 1;
    else low -= 1;
  }
  return { poc, valueAreaLow: low, valueAreaHigh: high, peak: volume(poc) };
}

/**
 * Volume at price of the chart bars `parts`; each part is that bar, or the
 * lower-timeframe bars inside it.
 */
export function buildVolumeProfile(
  parts: readonly (readonly DrawingDataBar[])[],
  options: ProfileOptions,
): VolumeProfile | null {
  let low = Infinity;
  let high = -Infinity;
  let bars = 0;
  let volume = 0;
  for (const part of parts) {
    for (const bar of part) {
      bars += 1;
      volume += bar.volume;
      low = Math.min(low, bar.low, bar.high);
      high = Math.max(high, bar.low, bar.high);
    }
  }
  if (!(volume > 0) || !Number.isFinite(low) || !Number.isFinite(high)) return null;
  const { base, step, count } = profileRows(low, high, options);
  const profile: VolumeProfile = {
    base, step, up: new Float64Array(count), down: new Float64Array(count),
    poc: 0, valueAreaLow: 0, valueAreaHigh: 0, peak: 0,
  };
  const developing: ProfileLevels[] | undefined = options.developing ? [] : undefined;
  // TradingView's rule for a profile made of a single bar: unchanged is down.
  const isUp = bars === 1
    ? (bar: DrawingDataBar) => bar.close > bar.open
    : (bar: DrawingDataBar) => bar.close >= bar.open;
  for (const part of parts) {
    for (const bar of part) addBar(profile, bar, isUp(bar));
    developing?.push(profileLevels(profile, options.valueArea));
  }
  return { ...profile, ...profileLevels(profile, options.valueArea), developing };
}

/** Lower-timeframe volume this close to the chart bar's own stands in for it. */
const DETAIL_TOLERANCE = 0.01;

/**
 * Splits chart bars into the lower-timeframe bars inside them. A bar whose
 * detail does not add up to its own volume (not loaded, still forming, another
 * session) stays whole, so no volume is lost or counted twice.
 */
export function profileParts(
  bars: readonly DrawingDataBar[],
  detail: readonly DrawingDataBar[] | undefined,
  barIntervalSeconds = Infinity,
): readonly (readonly DrawingDataBar[])[] {
  if (!detail?.length) return bars.map((bar) => [bar]);
  let next = 0;
  return bars.map((bar, index) => {
    const end = bars[index + 1]?.time ?? bar.time + barIntervalSeconds;
    while (next < detail.length && detail[next].time < bar.time) next += 1;
    const from = next;
    let volume = 0;
    while (next < detail.length && detail[next].time < end) {
      volume += detail[next].volume;
      next += 1;
    }
    return next > from && Math.abs(volume - bar.volume) <= bar.volume * DETAIL_TOLERANCE
      ? detail.slice(from, next)
      : [bar];
  });
}
