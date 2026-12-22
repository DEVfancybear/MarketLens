/** Regression trend, and the tools that copy chart bars: Bars pattern and Ghost feed. */
import type { Drawing, DrawingDataBar, Point } from "@/types";
import { resolveRegressionTrendConfig } from "../../../../../types/regressionTrend";
import { regressionChannel } from "../../data/dataDrivenGeometry";
import { drawingBars } from "../../data/drawingBars";
import type { HitResult, HitTestProjector } from "../../hittest/HitTestEngine";
import { oncePerFrame } from "../../renderer/frameGeometry";
import {
  TOL,
  defaultMovePoints,
  distToRect,
  distToSegment,
  isChoosingRange,
  registerTool,
  type DrawingToolPlugin,
} from "../ToolRegistry";
import { bodyHits, boxOf, drawPath, paintPointHandles, paintRangeGuide, pointHits } from "./dataTools";
import { projectTwoPoints, raySegment, type Segment, type XY } from "./lineGeometry";
import { applyStyle, canvasFont, selectionMark } from "./shared";

const channels = new WeakMap<Drawing, {
  bars: readonly DrawingDataBar[];
  channel: ReturnType<typeof regressionChannel>;
}>();
/** The bars under the points and the regression through them, computed again when one changes. */
function regressionOf(d: Drawing, toX: HitTestProjector) {
  const bars = drawingBars(d, toX);
  let result = channels.get(d);
  if (result?.bars !== bars) {
    result = { bars, channel: regressionChannel(bars, d) };
    channels.set(d, result);
  }
  return result;
}

/** Line through a regression's first and last value that can be placed on the chart. */
function regressionSegment(
  bars: readonly DrawingDataBar[],
  values: readonly number[],
  toX: HitTestProjector,
  toY: HitTestProjector,
): Segment | null {
  const project = (index: number): XY | null => {
    const x = toX(bars[index].time);
    const y = toY(values[index]);
    return x == null || y == null ? null : { x, y };
  };
  let first = 0;
  let last = values.length - 1;
  let a: XY | null = null;
  let b: XY | null = null;
  while (first < last && !(a = project(first))) first += 1;
  while (last > first && !(b = project(last))) last -= 1;
  return a && b ? { a, b } : null;
}

export interface RegressionTrendProjectedGeometry {
  base: Segment | null;
  upper: Segment | null;
  lower: Segment | null;
  pearson: {
    text: string;
    x: number;
    y: number;
    left: number;
    top: number;
    right: number;
    bottom: number;
  } | null;
}

/** One projection is consumed by Regression Trend render, hit-test, and bounds. */
export const projectRegressionTrendGeometry = oncePerFrame((
  d: Drawing,
  toX: HitTestProjector,
  toY: HitTestProjector,
): RegressionTrendProjectedGeometry => {
  const { bars, channel: regression } = regressionOf(d, toX);
  const rawBase = regressionSegment(bars, regression.values, toX, toY);
  const rawUpper = regressionSegment(bars, regression.upperValues, toX, toY);
  const rawLower = regressionSegment(bars, regression.lowerValues, toX, toY);
  const extend = (segment: Segment | null) =>
    segment && regression.config.regressionExtendLines
      // TradingView's Regression Trend "Extend lines" extends from the last
      // chronological sample to the right, not in both directions.
      ? raySegment(segment)
      : segment;
  const labelText = String(regression.correlation);
  const labelWidth = labelText.length * 6.5;
  const labelAnchor = rawLower?.a ?? rawBase?.a ?? { x: 0, y: 0 };
  const labelX = labelAnchor.x - labelWidth / 2;
  const labelY = labelAnchor.y + 16;
  return {
    base: regression.config.regressionShowBaseLine ? extend(rawBase) : null,
    upper:
      regression.config.regressionUseUpperDeviation &&
      regression.config.regressionShowUpperLine
        ? extend(rawUpper)
        : null,
    lower:
      regression.config.regressionUseLowerDeviation &&
      regression.config.regressionShowLowerLine
        ? extend(rawLower)
        : null,
    pearson:
      regression.config.regressionShowPearsonR && rawBase
        ? {
            text: labelText,
            x: labelX,
            y: labelY,
            left: labelX,
            top: labelY - 12,
            right: labelX + labelWidth,
            bottom: labelY + 2,
          }
        : null,
  };
});

/** The points sit on the base line, whatever price they were clicked at. */
function regressionPoints(d: Drawing, toX: HitTestProjector): readonly Point[] {
  const { bars, channel: { values } } = regressionOf(d, toX);
  if (bars.length < 2) return d.points;
  const ends = [
    { time: bars[0].time, price: values[0] },
    { time: bars[bars.length - 1].time, price: values[values.length - 1] },
  ];
  return d.points[1]?.time < d.points[0].time ? ends.reverse() : ends;
}

const regressionTrendTool: DrawingToolPlugin = {
  tool: "regressionTrend",
  minPoints: 2,
  previewPoints: 1,
  previewHandles: ["live"],
  readsCandleValues: true,
  displayPoints: regressionPoints,
  render(g, d, proj, selected) {
    if (isChoosingRange(d)) {
      paintRangeGuide(g, d, proj, true);
      if (selected) paintPointHandles(g, d.points, proj);
      return;
    }
    const geometry = projectRegressionTrendGeometry(d, proj.toX, proj.toY);
    const config = resolveRegressionTrendConfig(d);
    const band = (edge: { a: { x: number; y: number }; b: { x: number; y: number } } | null, color: string) => {
      if (!edge || !geometry.base) return;
      g.fillStyle = color;
      g.beginPath();
      g.moveTo(geometry.base.a.x, geometry.base.a.y);
      g.lineTo(geometry.base.b.x, geometry.base.b.y);
      g.lineTo(edge.b.x, edge.b.y);
      g.lineTo(edge.a.x, edge.a.y);
      g.closePath();
      g.fill();
    };
    g.save();
    g.lineWidth = d.lineWidth;
    g.globalAlpha = d.opacity ?? 0.2;
    band(geometry.upper, config.regressionUpColor);
    band(geometry.lower, d.color);
    g.globalAlpha = 1;
    g.strokeStyle = config.regressionUpColor;
    g.setLineDash([]);
    if (geometry.upper) drawPath(g, [geometry.upper.a, geometry.upper.b]);
    g.strokeStyle = config.regressionDownColor;
    if (geometry.lower) drawPath(g, [geometry.lower.a, geometry.lower.b]);
    g.strokeStyle = d.color;
    applyStyle(g, d.lineStyle ?? "dashed");
    if (geometry.base) drawPath(g, [geometry.base.a, geometry.base.b]);
    g.setLineDash([]);
    if (geometry.pearson) {
      g.font = canvasFont(12);
      g.fillStyle = d.textColor || config.regressionUpColor;
      g.fillText(
        geometry.pearson.text,
        geometry.pearson.x,
        geometry.pearson.y,
      );
    }
    if (selected) {
      if (geometry.upper) for (const { x, y } of [geometry.upper.a, geometry.upper.b]) selectionMark(g, x, y);
      paintPointHandles(g, regressionPoints(d, proj.toX), proj);
    }
    g.restore();
  },
  hitTest(d, px, py, toX, toY) {
    const geometry = projectRegressionTrendGeometry(d, toX, toY);
    const pearsonDistance = geometry.pearson
      ? distToRect(
          px,
          py,
          geometry.pearson.left,
          geometry.pearson.top,
          geometry.pearson.right,
          geometry.pearson.bottom,
        )
      : Infinity;
    return [
      ...pointHits(d, regressionPoints(d, toX), px, py, toX, toY),
      ...(geometry.base
        ? bodyHits(d, [geometry.base.a, geometry.base.b], px, py)
        : []),
      ...(geometry.upper
        ? bodyHits(d, [geometry.upper.a, geometry.upper.b], px, py)
        : []),
      ...(geometry.lower
        ? bodyHits(d, [geometry.lower.a, geometry.lower.b], px, py)
        : []),
      ...(pearsonDistance <= TOL
        ? [{ drawing: d, target: "body" as const, distance: pearsonDistance }]
        : []),
    ];
  },
  movePoints: defaultMovePoints,
  boundingBox(d, toX, toY) {
    if (isChoosingRange(d)) return null;
    const geometry = projectRegressionTrendGeometry(d, toX, toY);
    const linePoints = [geometry.base, geometry.upper, geometry.lower].flatMap(
      (segment) => (segment ? [segment.a, segment.b] : []),
    );
    const labelPoints = geometry.pearson
      ? [
          { x: geometry.pearson.left, y: geometry.pearson.top },
          { x: geometry.pearson.right, y: geometry.pearson.bottom },
        ]
      : [];
    return boxOf(linePoints, labelPoints);
  },
};

/**
 * Bars pattern (TradingView, 2026-12-03): the bars between the two anchors are
 * copied as HL bars in one colour, at their own price scale (no stretching),
 * shifted so the pattern's top sits at the first anchor's price. Time is laid
 * out across the anchors.
 * Ghost feed: ghost candles (up #ACE5DC / down #FAA1A4 bodies, #089981 /
 * #F23645 borders, #808080 wicks) along the anchors, normalised to their
 * price span, with a grey guide path.
 */
type PatternPoint = { x: number; y: number; open: number; high: number; low: number; sample: { open: number; close: number } };

const patternProjection = (ghost: boolean) => oncePerFrame((d: Drawing, toX: HitTestProjector, toY: HitTestProjector): PatternPoint[] => {
  const data = d.dataSnapshot?.samples ?? [];
  const segment = projectTwoPoints(d, toX, toY);
  if (!data.length || !segment || !d.points[0]) return [];
  const low = Math.min(...data.map((sample) => sample.low));
  const high = Math.max(...data.map((sample) => sample.high));
  const span = Math.max(high - low, Number.EPSILON);
  const offset = d.points[0].price - high;
  const mapPrice = ghost
    ? (value: number) => segment.a.y + (segment.b.y - segment.a.y) * (1 - (value - low) / span)
    : (value: number) => toY(value + offset);
  return data.flatMap((sample, index) => {
    const ratio = data.length === 1 ? 0 : index / (data.length - 1);
    const x = segment.a.x + (segment.b.x - segment.a.x) * ratio;
    const y = mapPrice(sample.close);
    const open = mapPrice(sample.open);
    const top = mapPrice(sample.high);
    const bottom = mapPrice(sample.low);
    if (y == null || open == null || top == null || bottom == null) return [];
    return [{ x, y, open, high: top, low: bottom, sample }];
  });
});
const patternProjections = { ghost: patternProjection(true), bars: patternProjection(false) };
const patternPoints = (d: Drawing, toX: HitTestProjector, toY: HitTestProjector, ghost: boolean) =>
  patternProjections[ghost ? "ghost" : "bars"](d, toX, toY);
function barBodyWidth(points: readonly XY[]) { return points.length ? Math.max(1,Math.abs((points.at(-1)!.x-points[0].x)/points.length)*.65) : 1; }
function barsPatternHits(d: Drawing, points: readonly PatternPoint[], px: number, py: number, ghost: boolean): HitResult[] {
  const width = barBodyWidth(points);
  let distance = Infinity;
  for (const point of points) {
    distance = Math.min(distance, distToSegment(px, py, point.x, point.high, point.x, point.low));
    if (ghost) distance = Math.min(distance, distToRect(px, py, point.x - width / 2, Math.min(point.open, point.y), point.x + width / 2, Math.max(point.open, point.y)));
  }
  return distance <= TOL ? [{ drawing: d, target: "body", distance }] : [];
}
function patternTool(tool: "barsPattern" | "ghostFeed"): DrawingToolPlugin {
  const ghost = tool === "ghostFeed";
  return {
    tool,
    minPoints: 2,
    previewHandles: [ghost ? "placed" : "none"],
    render(g, d, proj, selected) {
      if (d._creation && !ghost) return paintRangeGuide(g, d, proj, false);
      const points = patternPoints(d, proj.toX, proj.toY, ghost);
      if (!points.length) return;
      g.save();
      g.setLineDash([]);
      if (ghost) {
        g.strokeStyle = d.color;
        g.lineWidth = d.lineWidth;
        drawPath(g, points.map((point) => ({ x: point.x, y: point.y })));
        const body = barBodyWidth(points);
        g.globalAlpha = 1 - (d.opacity ?? 0.5) * 0.5;
        for (const point of points) {
          const up = point.sample.close >= point.sample.open;
          g.strokeStyle = "#808080";
          g.lineWidth = 1;
          g.beginPath();
          g.moveTo(point.x, point.high);
          g.lineTo(point.x, point.low);
          g.stroke();
          const top = Math.min(point.open, point.y);
          const height = Math.max(1, Math.abs(point.y - point.open));
          g.fillStyle = up ? "#ace5dc" : "#faa1a4";
          g.fillRect(point.x - body / 2, top, body, height);
          g.strokeStyle = up ? "#089981" : "#f23645";
          g.strokeRect(point.x - body / 2, top, body, height);
        }
      } else {
        // HL bars: one vertical stroke from high to low per copied bar.
        g.strokeStyle = d.color;
        g.lineWidth = Math.max(1, d.lineWidth);
        g.beginPath();
        for (const point of points) {
          g.moveTo(point.x, point.high);
          g.lineTo(point.x, point.low);
        }
        g.stroke();
      }
      g.globalAlpha = 1;
      if (selected) paintPointHandles(g, d.points, proj);
      g.restore();
    },
    hitTest(d, px, py, toX, toY) {
      const points = patternPoints(d, toX, toY, ghost);
      return [...pointHits(d, d.points, px, py, toX, toY), ...barsPatternHits(d, points, px, py, ghost)];
    },
    movePoints: defaultMovePoints,
    boundingBox(d, toX, toY) {
      const points = patternPoints(d, toX, toY, ghost);
      const width = barBodyWidth(points);
      return boxOf(points.flatMap((point) => [{ x: point.x - width / 2, y: point.high }, { x: point.x + width / 2, y: point.low }]));
    },
  };
}

registerTool(regressionTrendTool);
registerTool(patternTool("barsPattern"));
registerTool(patternTool("ghostFeed"));
