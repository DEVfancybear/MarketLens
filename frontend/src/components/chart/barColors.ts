import type { IndicatorResult, LinePoint } from "@/types";
import { closedBars } from "../../services/formingBar";
import { MAX_INDICATOR_TAIL_WRITES } from "../../services/indicatorSeriesWritePlan";

/** One barcolor() output: a point per coloured bar, in `color` when it has none of its own. */
interface BarColorLayer {
  data: readonly LinePoint[];
  color: string;
}

/** The colours scripts give the chart's own bars. The last layer with a colour wins. */
export type BarColors = readonly BarColorLayer[];

export const NO_BAR_COLORS: BarColors = [];

/** The barcolor() outputs of the shown indicators; `previous` when they are the same. */
export function barColorsOf(
  results: readonly { result: Pick<IndicatorResult, "series"> }[],
  previous: BarColors = NO_BAR_COLORS,
): BarColors {
  const layers: BarColorLayer[] = [];
  for (const { result } of results) {
    for (const { type, data, color } of result.series) {
      if (type === "barcolor" && data.length > 0) layers.push({ data, color });
    }
  }
  const same = layers.length === previous.length &&
    layers.every((layer, index) => layer.data === previous[index].data && layer.color === previous[index].color);
  return same ? previous : layers;
}

function colorAt(colors: BarColors, time: number): string | undefined {
  for (let index = colors.length - 1; index >= 0; index -= 1) {
    const { data, color } = colors[index];
    let low = 0;
    let high = data.length - 1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      if (data[middle].time === time) return data[middle].color ?? color;
      if (data[middle].time < time) low = middle + 1;
      else high = middle - 1;
    }
  }
  return undefined;
}

/** `candle` with its body, border and wick in the colour of its bar; the same object without one. */
export function paintedCandle<Bar extends { time: number }>(candle: Bar, colors: BarColors): Bar {
  if (colors.length === 0) return candle;
  const color = colorAt(colors, candle.time);
  return color ? { ...candle, color, borderColor: color, wickColor: color } : candle;
}

/** `candles` in their colours: the very same array when no script colours bars. */
export function paintedCandles<Bar extends { time: number }>(candles: readonly Bar[], colors: BarColors): readonly Bar[] {
  return colors.length === 0 ? candles : candles.map((candle) => paintedCandle(candle, colors));
}

/**
 * The times of the bars whose colour differs between two sets of layers, or null
 * when they are too many to write one by one.
 */
export function changedBarColors(previous: BarColors, next: BarColors): ReadonlySet<number> | null {
  const changed = new Set<number>();
  for (let index = 0; index < Math.max(previous.length, next.length); index += 1) {
    const before = previous[index]?.data ?? [];
    const after = next[index]?.data ?? [];
    const oldColor = previous[index]?.color;
    const newColor = next[index]?.color;
    // Between two ticks only the forming bar differs.
    const shared = before.length > 0 && oldColor === newColor && closedBars(before) === closedBars(after);
    let a = shared ? before.length - 1 : 0;
    let b = shared ? after.length - 1 : 0;
    while (a < before.length || b < after.length) {
      const left = before[a];
      const right = after[b];
      if (left && right && left.time === right.time) {
        if ((left.color ?? oldColor) !== (right.color ?? newColor)) changed.add(left.time);
        a += 1;
        b += 1;
      } else if (!right || (left && left.time < right.time)) {
        changed.add(left.time);
        a += 1;
      } else {
        changed.add(right.time);
        b += 1;
      }
      if (changed.size > MAX_INDICATOR_TAIL_WRITES) return null;
    }
  }
  return changed;
}
