import type { Candle } from "../../types";
import { formatGroupedPrice } from "./chartVisualProfile";
import { legendChangeText } from "./chartLegendFormat";
import { formatVolume } from "./drawing/tools/plugins/measureLabels";

/**
 * TradingView's long-press values tooltip (tradingview.com, 2026-12-11): hold
 * the mouse still on the chart for 500 ms and a card lists the bar under the
 * pointer. Rows Open / High / Low / Close / Change / Vol; values in the bar's
 * candle colour, Change = close minus the previous close as in the legend.
 */
export const VALUES_TOOLTIP_HOLD_MS = 500;
/** A press that moves farther than this before the hold completes is a pan. */
export const VALUES_TOOLTIP_MOVE_TOLERANCE_PX = 3;
/** Card offset: 12px right of the pointer, vertically centred on it. */
export const VALUES_TOOLTIP_OFFSET_X = 12;

export type ValuesTooltipLabel = "open" | "high" | "low" | "close" | "change" | "volume";

export interface ValuesTooltipModel {
  time: number;
  up: boolean;
  rows: { label: ValuesTooltipLabel; value: string }[];
}

// Avoid building a second timestamp map on every interval change just
// to read volume on the next mouse move. A sparse plot can shift native
// indexes, so verify the timestamp and fall back to an exact search.
export function candleForCrosshair(
  candles: readonly Candle[], time: number, logical?: number | null,
): Candle | undefined {
  const direct = logical == null ? undefined : candles[logical];
  if (direct?.time === time) return direct;
  const found = candles[candleIndexAtTime(candles, time)];
  return found?.time === time ? found : undefined;
}

/** Bar index of `time` (exact bar or the one containing it), or -1. */
export function candleIndexAtTime(candles: readonly Candle[], time: number): number {
  let lo = 0;
  let hi = candles.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].time <= time) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

export function valuesTooltipModel(
  candles: readonly Candle[],
  index: number,
  precision: number,
): ValuesTooltipModel | null {
  const candle = candles[index];
  if (!candle) return null;
  const rows: ValuesTooltipModel["rows"] = [
    { label: "open", value: formatGroupedPrice(candle.open, precision) },
    { label: "high", value: formatGroupedPrice(candle.high, precision) },
    { label: "low", value: formatGroupedPrice(candle.low, precision) },
    { label: "close", value: formatGroupedPrice(candle.close, precision) },
  ];
  const change = legendChangeText(candle.close, candles[index - 1]?.close, precision);
  if (change) rows.push({ label: "change", value: change });
  if (Number.isFinite(candle.volume) && candle.volume > 0) {
    rows.push({ label: "volume", value: formatVolume(candle.volume) });
  }
  return { time: candle.time, up: candle.close >= candle.open, rows };
}
