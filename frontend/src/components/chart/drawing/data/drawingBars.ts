import type { Candle } from "../../../../types/market";
import type { Drawing, DrawingDataBar } from "../../../../types/drawing";
import { getDrawingToolManifestEntry } from "../../../../types/drawingToolManifest";
import { resolveCandleBarIntervalSeconds } from "../coordinates/drawingCoordinates";
import type { HitTestProjector } from "../hittest/HitTestEngine";
import { getTool } from "../tools/ToolRegistry";

/** A chart candle as drawings see it; feeds without volume leave it out. */
export type MarketBar = Omit<Candle, "open" | "volume"> & Partial<Pick<Candle, "open" | "volume">>;

export interface DrawingMarketBars {
  candles: readonly MarketBar[];
  barIntervalSeconds?: number;
  tickSize?: number;
  /** Lower-timeframe bars of the volume profiles, by drawing id. */
  profileDetail?: ReadonlyMap<string, readonly Candle[]>;
}

interface Binding {
  market: DrawingMarketBars | undefined;
  bars: WeakMap<Drawing, { candles: readonly MarketBar[] | undefined; bars: readonly DrawingDataBar[] }>;
}

/**
 * A drawing can be on several charts at once (a synced layout), each with its
 * own bars. The one thing that names the chart everywhere a drawing is painted,
 * measured or hit is its time projector, so the bars hang on that.
 */
const bindings = new WeakMap<HitTestProjector, Binding>();
/** Projectors no chart owns (alerts, tests): drawings use their snapshot. */
const UNBOUND: Binding = { market: undefined, bars: new WeakMap() };
const lastBars = new WeakMap<Drawing, readonly DrawingDataBar[]>();

/** The bars drawings placed with these projectors are computed from. */
export function bindDrawingMarket(projectors: readonly HitTestProjector[], market: DrawingMarketBars | undefined): void {
  const binding = bindings.get(projectors[0]) ?? { market, bars: new WeakMap() };
  binding.market = market;
  for (const projector of projectors) bindings.set(projector, binding);
}

export const drawingMarket = (toX: HitTestProjector): DrawingMarketBars | undefined => bindings.get(toX)?.market;

/** Index of the first bar at or after `time`. */
export function lowerBoundBar(bars: readonly { time: number }[], time: number): number {
  let low = 0;
  let high = bars.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (bars[mid].time < time) low = mid + 1;
    else high = mid;
  }
  return low;
}

type BarTimes = Pick<DrawingMarketBars, "barIntervalSeconds"> & { candles: readonly { time: number }[] };

/** Number of the bar at `time`, counted on past the loaded ones at the chart's interval. */
function barNumberAt({ candles, barIntervalSeconds }: BarTimes, time: number): number {
  const last = candles.length - 1;
  const beyond = (edge: number) =>
    Math.round((time - candles[edge].time) / resolveCandleBarIntervalSeconds(candles, barIntervalSeconds));
  if (time <= candles[0].time) return beyond(0);
  if (time >= candles[last].time) return last + beyond(last);
  const after = lowerBoundBar(candles, time);
  return time - candles[after - 1].time <= candles[after].time - time ? after - 1 : after;
}

/**
 * Bars from one time to another; negative when the second is earlier. They are the chart's bars,
 * not elapsed time: Friday to Monday is one bar on a daily chart. Null when nothing says how long
 * a bar is.
 */
export function barsBetween(market: BarTimes | undefined, from: number, to: number): number | null {
  if (market?.candles.length) return barNumberAt(market, to) - barNumberAt(market, from);
  return market?.barIntervalSeconds ? Math.round((to - from) / market.barIntervalSeconds) : null;
}

/** Times a data tool covers; an anchored one, or one extended right, has no end. */
export function drawingBarSpan(d: Pick<Drawing, "tool" | "points" | "study">): { start: number; end: number } | null {
  const [first, second] = d.points;
  if (!first) return null;
  const mode = getDrawingToolManifestEntry(d.tool).dataSnapshot;
  if (mode !== "between-anchors" || !second) return { start: first.time, end: Infinity };
  return {
    start: Math.min(first.time, second.time),
    end: d.study?.extendRight ? Infinity : Math.max(first.time, second.time),
  };
}

/** Whether a live price in the bar at `time` changes how the drawing looks. */
export function readsBarValuesAt(d: Drawing, time: number): boolean {
  if (!getTool(d.tool)?.readsCandleValues) return false;
  const span = getDrawingToolManifestEntry(d.tool).dataSnapshot ? drawingBarSpan(d) : null;
  return !span || span.end >= time;
}

/** Range of `candles` the drawing covers. The first is the bar its anchor lies in, on any timeframe. */
export function drawingBarRange(
  d: Pick<Drawing, "tool" | "points" | "study">,
  candles: readonly { time: number }[],
  barIntervalSeconds = 0,
): { from: number; to: number } {
  const span = drawingBarSpan(d);
  if (!span || !candles.length) return { from: 0, to: 0 };
  let from = lowerBoundBar(candles, span.start);
  const before = candles[from - 1];
  if (before && candles[from]?.time !== span.start && span.start < before.time + barIntervalSeconds) from -= 1;
  let to = lowerBoundBar(candles, span.end);
  if (candles[to]?.time === span.end) to += 1;
  return { from, to: Math.max(from, to) };
}

const completeBar = (bar: MarketBar): DrawingDataBar =>
  bar.open !== undefined && bar.volume !== undefined
    ? bar as DrawingDataBar
    : { ...bar, open: bar.open ?? bar.close, volume: bar.volume ?? 0 };

const sameBar = (a: DrawingDataBar, b: DrawingDataBar) =>
  a === b || (
    a.time === b.time && a.open === b.open && a.high === b.high &&
    a.low === b.low && a.close === b.close && a.volume === b.volume
  );

function resolveBars(d: Drawing, market: DrawingMarketBars | undefined): readonly DrawingDataBar[] {
  const samples = d.dataSnapshot?.samples ?? [];
  const candles = market?.candles ?? [];
  const span = drawingBarSpan(d);
  if (!span) return [];
  const { from, to } = drawingBarRange(d, candles, market?.barIntervalSeconds);
  const loaded = candles.slice(from, to).map(completeBar);
  if (!samples.length || (candles.length && candles[0].time <= span.start)) return loaded;
  // The chart has not loaded back to the anchor: the bars captured when it was
  // placed fill in for the missing ones.
  const captured = samples.slice(lowerBoundBar(samples, span.start)).filter((bar) => bar.time <= span.end);
  if (span.end !== Infinity) return captured.length ? captured : loaded;
  return loaded.length ? [...captured.filter((bar) => bar.time < loaded[0].time), ...loaded] : captured;
}

/**
 * Chart bars a data tool is computed from: the live ones between its anchors,
 * so it follows new bars, moved anchors and the chart's timeframe. The same
 * array is returned until one of these bars changes.
 */
export function drawingBars(d: Drawing, toX: HitTestProjector): readonly DrawingDataBar[] {
  const binding = bindings.get(toX) ?? UNBOUND;
  const candles = binding.market?.candles;
  const held = binding.bars.get(d);
  if (held && held.candles === candles) return held.bars;
  let bars = resolveBars(d, binding.market);
  if (held?.bars.length === bars.length && held.bars.every((bar, index) => sameBar(bar, bars[index]))) bars = held.bars;
  binding.bars.set(d, { candles, bars });
  lastBars.set(d, bars);
  return bars;
}

/** The bars a chart last computed the drawing from, else those captured with it (alerts have no chart). */
export const lastDrawingBars = (d: Drawing): readonly DrawingDataBar[] =>
  lastBars.get(d) ?? resolveBars(d, undefined);
