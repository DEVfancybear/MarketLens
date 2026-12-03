import {
  DEFAULT_POSITION_STATS,
  type Drawing,
} from "../../../../types/drawing";
import { getDrawingToolPositionSide } from "../../../../types/drawingToolManifest";
import { levelFromTicks, roundToTick, safeTickSize } from "./positionMetrics";
import { nearestCandleIndex } from "../coordinates/drawingCoordinates";
import { STANDARD_ACCOUNT_DEFAULT_RISK_PERCENT } from "../../../../services/execution/orderRiskDefaults";

export interface PositionDrawingInitialization {
  drawing: Drawing;
  side: "long" | "short";
}

export interface PositionDrawingCreationOptions {
  barCount?: number;
  riskPriceDistance?: number;
  entryTime?: number;
  rightEdgeTime?: number;
}

export const POSITION_DEFAULT_BAR_COUNT = 20;
/** Fallbacks when the pane size is unknown (a 850 x 590 px pane). */
export const POSITION_DEFAULT_WIDTH_PX = 128;
export const POSITION_DEFAULT_RISK_HEIGHT_PX = 96;
/**
 * TradingView sizes a new Long/Short box from the pane, not from fixed pixels
 * (charting library, 2026-12-03, panes 1322x791 and 882x591, bar spacing 6
 * and 12): the box spans 15% of the pane width in whole bars, and the target
 * and stop sit 16.4% of the pane height above/below the entry.
 */
export const POSITION_DEFAULT_WIDTH_RATIO = 0.15;
export const POSITION_DEFAULT_RISK_HEIGHT_RATIO = 0.1637;

/** Default box size in pixels for a pane, falling back to the fixed sizes. */
export function positionDefaultBoxPx(
  paneWidth: number | null | undefined,
  paneHeight: number | null | undefined,
): { widthPx: number; riskHeightPx: number } {
  const width = Number(paneWidth);
  const height = Number(paneHeight);
  return {
    widthPx: Number.isFinite(width) && width > 0 ? width * POSITION_DEFAULT_WIDTH_RATIO : POSITION_DEFAULT_WIDTH_PX,
    riskHeightPx: Number.isFinite(height) && height > 0
      ? height * POSITION_DEFAULT_RISK_HEIGHT_RATIO
      : POSITION_DEFAULT_RISK_HEIGHT_PX,
  };
}

/** Bars that span the default box width, clipped to the room right of entry. */
export function positionBarCountForViewport(
  barSpacing: number | null | undefined,
  widthPx = POSITION_DEFAULT_WIDTH_PX,
  availableRightWidthPx?: number | null,
): number {
  const spacing = Number(barSpacing);
  if (!Number.isFinite(spacing) || spacing <= 0) return POSITION_DEFAULT_BAR_COUNT;
  const room = Number(availableRightWidthPx);
  const width = Number.isFinite(room) && room > 0 ? Math.min(widthPx, room) : widthPx;
  return Math.max(1, Math.round(width / spacing));
}

/**
 * Pick the symmetric price distance that fits on both sides of the entry.
 * The caller samples the chart's active price scale at equal pixel offsets.
 */
export function positionRiskDistanceForViewport(
  entryPrice: number,
  upperPrice: number | null | undefined,
  lowerPrice: number | null | undefined,
): number | undefined {
  const distances = [upperPrice, lowerPrice]
    .filter((price): price is number => Number.isFinite(price))
    .map((price) => Math.abs(price - entryPrice))
    .filter((distance) => distance > 0);
  return distances.length > 0 ? Math.min(...distances) : undefined;
}

export function resolvePositionCreationTimeline(
  entryTime: number,
  barIntervalSeconds: number,
  barCount: number,
  candles: readonly { time: number }[],
): { entryTime: number; rightEdgeTime: number } {
  const interval = Number.isFinite(barIntervalSeconds) && barIntervalSeconds > 0
    ? barIntervalSeconds
    : 3600;
  const count = Number.isFinite(barCount) && barCount > 0
    ? Math.max(1, Math.ceil(barCount))
    : POSITION_DEFAULT_BAR_COUNT;
  const firstTime = candles[0]?.time;
  const lastTime = candles[candles.length - 1]?.time;
  // Whitespace is a real logical chart location. Snapping it to the nearest
  // loaded candle shifts a right-edge click backward and pushes the new box
  // offscreen. Only in-range points participate in candle-index snapping.
  if (
    firstTime == null ||
    lastTime == null ||
    entryTime < firstTime ||
    entryTime > lastTime
  ) {
    return { entryTime, rightEdgeTime: entryTime + interval * count };
  }
  const entryIndex = nearestCandleIndex(candles, entryTime);
  if (entryIndex == null) {
    return { entryTime, rightEdgeTime: entryTime + interval * count };
  }
  const snappedEntryTime = candles[entryIndex].time;
  const targetIndex = entryIndex + count;
  if (targetIndex < candles.length) {
    return {
      entryTime: snappedEntryTime,
      rightEdgeTime: candles[targetIndex].time,
    };
  }
  const lastIndex = candles.length - 1;
  return {
    entryTime: snappedEntryTime,
    rightEdgeTime:
      candles[lastIndex].time + (targetIndex - lastIndex) * interval,
  };
}

/**
 * Expand a one-point Position creation into its editable entry/target/stop
 * projection without reading chart or trade state.
 */
export function initializePositionDrawing(
  drawing: Drawing,
  barIntervalSeconds: number,
  tickSize?: number,
  options: PositionDrawingCreationOptions = {},
): PositionDrawingInitialization | null {
  const side = getDrawingToolPositionSide(drawing.tool);
  const entryPoint = drawing.points[0];
  if (!side || drawing.points.length !== 1 || !entryPoint) return null;

  const interval = Number.isFinite(barIntervalSeconds) && barIntervalSeconds > 0
    ? barIntervalSeconds
    : 3600;
  const tick = safeTickSize(tickSize);
  const entry = roundToTick(entryPoint.price, tick);
  const creationEntryTime = Number.isFinite(options.entryTime)
    ? Number(options.entryTime)
    : entryPoint.time;
  const barCount = Number.isFinite(options.barCount) && Number(options.barCount) > 0
    ? Math.max(1, Math.ceil(Number(options.barCount)))
    : POSITION_DEFAULT_BAR_COUNT;
  const tRight =
    Number.isFinite(options.rightEdgeTime) && Number(options.rightEdgeTime) > creationEntryTime
      ? Number(options.rightEdgeTime)
      : creationEntryTime + interval * barCount;
  const direction = side === "long" ? 1 : -1;
  // Persist valid market prices from the first frame. If creation leaves the
  // three levels off-grid, the first body move has to snap them independently
  // and visibly changes the target/stop offsets even for a zero-distance drag.
  const riskDistance =
    Number.isFinite(options.riskPriceDistance) && Number(options.riskPriceDistance) > 0
      ? Number(options.riskPriceDistance)
      : Math.abs(entry * 0.01);
  const riskTicks = Math.max(1, Math.round(riskDistance / tick));
  const target = levelFromTicks(entry, riskTicks, direction, tick);
  const stop = levelFromTicks(entry, riskTicks, direction === 1 ? -1 : 1, tick);

  return {
    side,
    drawing: {
      ...drawing,
      color: drawing.color || "#089981",
      lineWidth: drawing.lineWidth || 1,
      accountSize: drawing.accountSize ?? 1000,
      accountCurrency: drawing.accountCurrency ?? "Default",
      lotSize: drawing.lotSize ?? 1,
      riskValue:
        drawing.riskValue ?? STANDARD_ACCOUNT_DEFAULT_RISK_PERCENT,
      riskValueDefaulted:
        drawing.riskValue == null
          ? true
          : drawing.riskValueDefaulted ?? false,
      riskUnit: drawing.riskUnit ?? "%",
      leverage: drawing.leverage ?? 10000,
      showLabels: drawing.showLabels ?? true,
      targetColor: drawing.targetColor ?? "#089981",
      stopColor: drawing.stopColor ?? "#f23645",
      textColor: drawing.textColor ?? "#ffffff",
      fontSize: drawing.fontSize ?? 12,
      positionStats: drawing.positionStats ?? [...DEFAULT_POSITION_STATS],
      // TradingView shows stats on hover/selection unless explicitly pinned.
      alwaysShowStats: drawing.alwaysShowStats ?? false,
      points: [
        { time: creationEntryTime, price: entry },
        { time: tRight, price: target },
        { time: tRight, price: stop },
      ],
    },
  };
}
