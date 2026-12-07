/**
 * Position forecast (TradingView "Forecasting", measured on tradingview.com
 * 2026-12-03): two points, source and target.
 * - A curve leaves the source horizontally and bends into the target
 *   (quadratic with its control point at (target.x, source.y)).
 * - Source label: price, then date/time; target label: change, percent and
 *   duration ("57.430 (1.60%) in 1d 17h"), then "price @ date/time". Each box
 *   starts 10 px left of its point; the source box sits on the far side of the
 *   curve, the target box beyond the target.
 * - Status badge above (or below) the target box: SUCCESS when price reached
 *   the target between the two times, FAILURE when the target time has passed
 *   without it, none while the target time is still ahead. TradingView keeps
 *   its own server-side status; ours is evaluated from the chart's candles.
 * Payloads saved before 2026-12-03 have a third (spread) point; it is kept
 * but ignored.
 */
import type { Drawing } from "@/types";
import { resolveDrawingProperty } from "../../../../../types/drawingToolManifest";
import type { DrawingMarketContext, Projector } from "../../drawingRenderer";
import type { HitResult, HitTestProjector } from "../../hittest/HitTestEngine";
import {
  HANDLE_RADIUS,
  TOL,
  defaultMovePoints,
  distToSegment,
  registerTool,
  type Anchor,
  type DrawingToolPlugin,
} from "../ToolRegistry";
import {
  drawLabelBox,
  formatGroupedPrice,
  formatLabelDateTime,
  formatPercent,
  formatPriceDelta,
  formatRangeDuration,
  measureLabelBox,
  type LabelBoxMetrics,
} from "./measureLabels";
import { canvasFont, handle } from "./shared";

type XY = { x: number; y: number };
export type ForecastStatus = "pending" | "success" | "failure";

const LABEL_OFFSET_X = 10;
const LABEL_GAP = 8;
const BADGE_GAP = 4;
const FONT_SIZE = 12;
const CURVE_SAMPLES = 24;

function project(d: Drawing, toX: HitTestProjector, toY: HitTestProjector): [XY, XY] | null {
  const [source, target] = d.points;
  if (!source || !target) return null;
  const sx = toX(source.time);
  const sy = toY(source.price);
  const tx = toX(target.time);
  const ty = toY(target.price);
  if (sx == null || sy == null || tx == null || ty == null) return null;
  return [{ x: sx, y: sy }, { x: tx, y: ty }];
}

function curvePoints(source: XY, target: XY): XY[] {
  const control = { x: target.x, y: source.y };
  return Array.from({ length: CURVE_SAMPLES + 1 }, (_, index) => {
    const t = index / CURVE_SAMPLES;
    const u = 1 - t;
    return {
      x: u * u * source.x + 2 * u * t * control.x + t * t * target.x,
      y: u * u * source.y + 2 * u * t * control.y + t * t * target.y,
    };
  });
}

/** Forecast outcome from the chart's candles (see the file comment). */
export function forecastStatus(d: Drawing, candles: DrawingMarketContext["candles"]): ForecastStatus {
  const [source, target] = d.points;
  if (!source || !target || candles.length === 0) return "pending";
  const last = candles[candles.length - 1];
  if (target.time > last.time) return "pending";
  // History must cover the source to judge the whole window.
  if (candles[0].time > source.time) return "pending";
  const up = target.price >= source.price;
  const from = Math.min(source.time, target.time);
  const to = Math.max(source.time, target.time);
  for (const candle of candles) {
    if (candle.time <= from) continue;
    if (candle.time > to) break;
    if (up ? candle.high >= target.price : candle.low <= target.price) return "success";
  }
  return "failure";
}

interface ForecastLabels {
  source: string[];
  target: string[];
}

function labelTexts(d: Drawing, proj: Projector): ForecastLabels | null {
  const [source, target] = d.points;
  if (!source || !target) return null;
  const zone = proj.market?.timeZone;
  const delta = target.price - source.price;
  const percent = source.price === 0 ? 0 : (delta / Math.abs(source.price)) * 100;
  return {
    source: [formatGroupedPrice(source.price, proj), formatLabelDateTime(source.time, zone)],
    target: [
      `${formatPriceDelta(delta, proj, source.price)} (${formatPercent(percent)}) in ${formatRangeDuration(target.time - source.time)}`,
      `${formatGroupedPrice(target.price, proj)} @ ${formatLabelDateTime(target.time, zone)}`,
    ],
  };
}

interface LabelRect {
  x: number;
  y: number;
  metrics: LabelBoxMetrics;
}

/** Box positions: the target label goes beyond the target, the source label opposite. */
function labelRects(source: XY, target: XY, sourceMetrics: LabelBoxMetrics, targetMetrics: LabelBoxMetrics) {
  const up = target.y <= source.y;
  const sourceRect: LabelRect = {
    x: source.x - LABEL_OFFSET_X,
    y: up ? source.y + LABEL_GAP : source.y - LABEL_GAP - sourceMetrics.height,
    metrics: sourceMetrics,
  };
  const targetRect: LabelRect = {
    x: target.x - LABEL_OFFSET_X,
    y: up ? target.y - LABEL_GAP - targetMetrics.height : target.y + LABEL_GAP,
    metrics: targetMetrics,
  };
  return { up, sourceRect, targetRect };
}

/** Text widths are not measurable in hit testing; 7 px per glyph at 12 px. */
function estimatedMetrics(lines: readonly string[]): LabelBoxMetrics {
  const lineHeight = Math.round(FONT_SIZE * 1.5);
  return {
    width: Math.max(0, ...lines.map((line) => line.length * 7)) + 16,
    height: lines.length * lineHeight + 10,
    lineHeight,
  };
}

function drawBadge(g: CanvasRenderingContext2D, d: Drawing, status: ForecastStatus, rect: LabelRect, up: boolean) {
  if (status === "pending") return;
  const success = status === "success";
  const text = success ? "✓ SUCCESS" : "✕ FAILURE";
  const background = success
    ? resolveDrawingProperty(d, "forecastSuccessBackColor") ?? "#4caf50"
    : resolveDrawingProperty(d, "forecastFailureBackColor") ?? "#f23645";
  const color = success
    ? resolveDrawingProperty(d, "forecastSuccessTextColor") ?? "#ffffff"
    : resolveDrawingProperty(d, "forecastFailureTextColor") ?? "#ffffff";
  g.save();
  g.font = canvasFont(FONT_SIZE, { bold: true });
  const width = Math.ceil(g.measureText(text).width) + 16;
  const height = 20;
  const y = up ? rect.y - BADGE_GAP - height : rect.y + rect.metrics.height + BADGE_GAP;
  g.fillStyle = background;
  g.beginPath();
  g.roundRect(rect.x, y, width, height, height / 2);
  g.fill();
  g.fillStyle = color;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, rect.x + width / 2, y + height / 2);
  g.restore();
}

function anchors(d: Drawing, toX: HitTestProjector, toY: HitTestProjector): Anchor[] {
  return d.points.slice(0, 2).map((point, index) => ({
    index,
    x: toX(point.time),
    y: toY(point.price),
    target: index === 0 ? "p1" : "p2",
  }));
}

const forecast: DrawingToolPlugin = {
  tool: "forecast",
  readsCandleValues: true, // forecast status from live prices
  minPoints: 2,
  maxPoints: 2,
  render(g, d, proj, selected) {
    const ends = project(d, proj.toX, proj.toY);
    if (!ends) return;
    const [source, target] = ends;
    const color = resolveDrawingProperty(d, "color") ?? d.color;
    g.save();
    g.setLineDash([]);
    g.strokeStyle = color;
    g.lineWidth = resolveDrawingProperty(d, "lineWidth") ?? d.lineWidth;
    g.lineCap = "round";
    g.beginPath();
    g.moveTo(source.x, source.y);
    g.quadraticCurveTo(target.x, source.y, target.x, target.y);
    g.stroke();

    const texts = labelTexts(d, proj);
    if (texts) {
      const sourceMetrics = measureLabelBox(g, texts.source, FONT_SIZE);
      const targetMetrics = measureLabelBox(g, texts.target, FONT_SIZE);
      const { up, sourceRect, targetRect } = labelRects(source, target, sourceMetrics, targetMetrics);
      drawLabelBox(g, texts.source, sourceRect.x, sourceRect.y, {
        fontSize: FONT_SIZE,
        align: "left",
        textColor: resolveDrawingProperty(d, "forecastSourceTextColor") ?? "#ffffff",
        background: resolveDrawingProperty(d, "forecastSourceBackColor") ?? color,
        border: resolveDrawingProperty(d, "forecastSourceBorderColor") ?? color,
      }, sourceMetrics);
      drawLabelBox(g, texts.target, targetRect.x, targetRect.y, {
        fontSize: FONT_SIZE,
        align: "left",
        textColor: resolveDrawingProperty(d, "forecastTargetTextColor") ?? "#ffffff",
        background: resolveDrawingProperty(d, "forecastTargetBackColor") ?? color,
        border: resolveDrawingProperty(d, "forecastTargetBorderColor") ?? color,
      }, targetMetrics);
      drawBadge(g, d, forecastStatus(d, proj.market?.candles ?? []), targetRect, up);
    }
    if (selected) {
      handle(g, source.x, source.y, color);
      handle(g, target.x, target.y, color);
    }
    g.restore();
  },
  hitTest(d, px, py, toX, toY): HitResult[] {
    const hits: HitResult[] = anchors(d, toX, toY).flatMap((anchor) => {
      if (anchor.x == null || anchor.y == null) return [];
      const distance = Math.hypot(px - anchor.x, py - anchor.y);
      return distance <= HANDLE_RADIUS
        ? [{ drawing: d, target: anchor.target, anchorIndex: anchor.index, distance }]
        : [];
    });
    const ends = project(d, toX, toY);
    if (!ends) return hits;
    const [source, target] = ends;
    const curve = curvePoints(source, target);
    let distance = Number.POSITIVE_INFINITY;
    for (let index = 1; index < curve.length; index += 1) {
      distance = Math.min(distance, distToSegment(px, py, curve[index - 1].x, curve[index - 1].y, curve[index].x, curve[index].y));
    }
    // Label boxes are part of the drawing (TradingView selects on them too).
    const { sourceRect, targetRect } = labelRects(
      source,
      target,
      estimatedMetrics(["0,000.000", "0000-00-00 00:00"]),
      estimatedMetrics(["000.000 (0.00%) in 0d 00h", "0,000.000 @ 0000-00-00 00:00"]),
    );
    const onLabel = [sourceRect, targetRect].some((rect) =>
      px >= rect.x && px <= rect.x + rect.metrics.width && py >= rect.y && py <= rect.y + rect.metrics.height);
    if (onLabel) return [...hits, { drawing: d, target: "body", distance: 1 }];
    return distance <= TOL ? [...hits, { drawing: d, target: "body", distance }] : hits;
  },
  getAnchors: anchors,
  movePoints: defaultMovePoints,
  boundingBox(d, toX, toY) {
    const ends = project(d, toX, toY);
    if (!ends) return null;
    const [source, target] = ends;
    // Labels (≈230 px wide, 2 lines) and the badge extend beyond the points.
    const left = Math.min(source.x, target.x) - LABEL_OFFSET_X - TOL;
    const right = Math.max(source.x, target.x) + 240;
    const top = Math.min(source.y, target.y) - 90;
    const bottom = Math.max(source.y, target.y) + 90;
    return { x: left, y: top, w: right - left, h: bottom - top };
  },
};

registerTool(forecast);
