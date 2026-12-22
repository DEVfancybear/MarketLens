/** Regression trend, and the tools that copy chart bars: Bars pattern and Ghost feed. */
import type { Drawing, DrawingDataBar, LineStyle, Point } from "@/types";
import { resolveDrawingProperty } from "../../../../../types/drawingToolManifest";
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
import { drawLabel, levelAt } from "./attachedText";
import { paneEdges } from "./axisLabels";
import { bodyHits, boxOf, drawPath, paintPointHandles, paintRangeGuide, pointHits } from "./dataTools";
import { projectTwoPoints, raySegment, type Segment, type XY } from "./lineGeometry";
import { applyStyle, canvasFont, fillQuad, selectionMark, strokeSegment } from "./shared";
import { labelWidth } from "./textMetrics";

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

interface RegressionLine extends Segment {
  color: string;
  width: number;
  style: LineStyle;
  /** Of the band that takes this line's colour. */
  opacity: number;
}

export interface RegressionTrendProjectedGeometry {
  base: RegressionLine | null;
  upper: RegressionLine | null;
  lower: RegressionLine | null;
  /** The correlation, centred under the start of the lower line whether that is shown or not. */
  pearson: { text: string; color: string; at: XY } | null;
}

/** One projection is consumed by Regression Trend render, hit-test, and bounds. */
export const projectRegressionTrendGeometry = oncePerFrame((
  d: Drawing,
  toX: HitTestProjector,
  toY: HitTestProjector,
): RegressionTrendProjectedGeometry => {
  const { bars, channel } = regressionOf(d, toX);
  const { config } = channel;
  const lower = regressionSegment(bars, channel.lowerValues, toX, toY);
  const lineOf = (
    show: boolean,
    segment: Segment | null,
    pen: Omit<RegressionLine, keyof Segment>,
  ): RegressionLine | null =>
    show && segment
      // "Extend lines" runs on from the last bar to the right only.
      ? { ...(config.regressionExtendLines ? raySegment(segment) : segment), ...pen }
      : null;
  return {
    base: lineOf(config.regressionShowBaseLine, regressionSegment(bars, channel.values, toX, toY), {
      color: d.color,
      width: d.lineWidth,
      style: d.lineStyle ?? "dashed",
      opacity: resolveDrawingProperty(d, "opacity") ?? config.regressionUpOpacity,
    }),
    upper: lineOf(config.regressionShowUpperLine, regressionSegment(bars, channel.upperValues, toX, toY), {
      color: config.regressionUpColor,
      width: config.regressionUpWidth,
      style: config.regressionUpStyle,
      opacity: config.regressionUpOpacity,
    }),
    lower: lineOf(config.regressionShowLowerLine, lower, {
      color: config.regressionDownColor,
      width: config.regressionDownWidth,
      style: config.regressionDownStyle,
      opacity: config.regressionDownOpacity,
    }),
    pearson: config.regressionShowPearsonR && lower
      ? { text: String(Math.abs(channel.correlation)), color: config.regressionDownColor, at: lower.a }
      : null,
  };
});

const PEARSON_FONT_SIZE = 12;
/** Room between the lower line and the correlation. */
const PEARSON_GAP = 4;

function pearsonBox({ pearson }: RegressionTrendProjectedGeometry) {
  if (!pearson) return null;
  const { text, at } = pearson;
  const half = labelWidth(text, { size: PEARSON_FONT_SIZE }) / 2;
  const top = at.y + PEARSON_GAP;
  return { left: at.x - half, right: at.x + half, top, bottom: top + 2 * PEARSON_FONT_SIZE };
}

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
    // Bands from the first visible line to each other one: the first band in that line's colour,
    // a second one in the upper line's.
    const lines = [geometry.base, geometry.lower, geometry.upper].filter((line) => line != null);
    const pane = paneEdges(proj);
    g.save();
    g.beginPath();
    g.rect(0, 0, pane.right, pane.bottom);
    g.clip();
    lines.slice(1).forEach((line, index) => {
      const { color, opacity } = lines[index * 2];
      g.globalAlpha = opacity;
      g.fillStyle = color;
      fillQuad(g, lines[0], line, pane);
    });
    g.globalAlpha = 1;
    for (const { a, b, color, width, style } of lines) {
      g.strokeStyle = color;
      g.lineWidth = width;
      applyStyle(g, style);
      strokeSegment(g, a, b, style);
    }
    g.setLineDash([]);
    if (geometry.pearson) {
      const { text, color, at } = geometry.pearson;
      g.font = canvasFont(PEARSON_FONT_SIZE);
      g.fillStyle = color;
      drawLabel(g, text, { size: PEARSON_FONT_SIZE }, levelAt(at.x, at.y + PEARSON_GAP, 0.5, 0));
    }
    g.restore();
    if (selected) {
      if (geometry.upper) for (const { x, y } of [geometry.upper.a, geometry.upper.b]) selectionMark(g, x, y);
      paintPointHandles(g, regressionPoints(d, proj.toX), proj);
    }
  },
  hitTest(d, px, py, toX, toY) {
    const geometry = projectRegressionTrendGeometry(d, toX, toY);
    const label = pearsonBox(geometry);
    const pearsonDistance = label ? distToRect(px, py, label.left, label.top, label.right, label.bottom) : Infinity;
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
    const label = pearsonBox(geometry);
    const labelPoints = label ? [{ x: label.left, y: label.top }, { x: label.right, y: label.bottom }] : [];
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
