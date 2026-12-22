/**
 * Channel family: Parallel channel, Flat top/bottom, Disjoint channel.
 *
 * All three are "two lines sharing the first line's time span". The parallel
 * channel adds configurable levels; the two variants differ only by how the
 * second line's left end relates to the third anchor, which the manifest
 * declares (`channelSecondLine`).
 */
import type { Drawing, DrawingTool, Point } from "@/types";
import { getDrawingToolManifestEntry, resolveDrawingProperty } from "../../../../../types/drawingToolManifest";
import type { HitResult, HitTestProjector } from "../../hittest/HitTestEngine";
import type { Projector } from "../../drawingRenderer";
import {
  type DrawingToolPlugin,
  type DrawingTransformProjection,
  HANDLE_RADIUS,
  TOL,
  defaultMoveAnchor,
  defaultMovePoints,
  distToSegment,
  registerTool,
} from "../ToolRegistry";
import { applyStyle, canvasFont, fillQuad, handle, squareHandle, strokeRunning } from "./shared";
import { attachText, channelTextPlacement, drawLabel, levelAt } from "./attachedText";
import { formatAxisPrice, paneEdges } from "./axisLabels";
import { type Segment, type XY, extendInPane, extendSegment, projectPoint } from "./lineGeometry";
import {
  type ChannelGeometry,
  channelBodyHits,
  channelBounds,
  projectChannel,
  projectChannelLevels,
} from "./channelGeometry";
import { channelPoints, channelPriceOffset, twoLineChannelDataLines } from "./channelDataGeometry";

/** Virtual handle id for the second line's left end (no stored point). */
const SECOND_LINE_LEFT = 3;

/** A parallel channel's handles: the ends of both lines, then the middle of the second and the first one. */
function channelHandles({ baseline, parallel, legacy }: ChannelGeometry): XY[] {
  return legacy
    ? [baseline.a, baseline.b]
    : [baseline.a, baseline.b, parallel.a, parallel.b, midpoint(parallel), midpoint(baseline)];
}
/** From this handle on they are the squares that move one line up or down. */
const FIRST_MIDDLE_HANDLE = 4;

/** How far a price is from the line through two points, on the pointer's bar and as the line looks on screen. */
function priceFromLine(a: Point, b: Point, pointer: Point, projection?: DrawingTransformProjection): number {
  const [from, to, at] = projection
    ? [a, b, pointer].map((point) => projectPoint(point, projection.toX, projection.toY))
    : [];
  if (from && to && at && from.x !== to.x) {
    const y = from.y + ((to.y - from.y) * (at.x - from.x)) / (to.x - from.x);
    const on = projection!.fromXY(at.x, y);
    if (on) return pointer.price - on.price;
  }
  const slope = a.time === b.time ? 0 : (b.price - a.price) / (b.time - a.time);
  return pointer.price - a.price - slope * (pointer.time - a.time);
}

const raised = (point: Point, by: number): Point => ({ time: point.time, price: point.price + by });

/** Room between a line's end and its price. */
const PRICE_GAP = 2;

const midpoint = (segment: Segment): XY => ({
  x: (segment.a.x + segment.b.x) / 2,
  y: (segment.a.y + segment.b.y) / 2,
});

function anchorHit(
  drawing: Drawing,
  point: XY,
  anchorIndex: number,
  px: number,
  py: number,
): HitResult[] {
  const distance = Math.hypot(px - point.x, py - point.y);
  return distance <= HANDLE_RADIUS
    ? [{ drawing, target: `p${anchorIndex + 1}` as HitResult["target"], anchorIndex, distance }]
    : [];
}

// ---------------------------------------------------------------------------
// Parallel channel
// ---------------------------------------------------------------------------

const parallelChannel: DrawingToolPlugin = {
  tool: "channel",
  previewHandles: ["none", "own"],
  minPoints: 2,
  // Two points are only its first line: TradingView shows no channel yet.
  previewPoints: 3,
  maxPoints: 3,
  render(g: CanvasRenderingContext2D, d: Drawing, proj: Projector, selected: boolean) {
    const geometry = projectChannel(d, proj.toX, proj.toY);
    if (!geometry) return;
    const pane = paneEdges(proj);
    const levels = projectChannelLevels(d, geometry).sort((a, b) => a.value - b.value);
    g.save();
    if (d.channelBackground !== false) {
      g.globalAlpha = resolveDrawingProperty(d, "opacity") ?? 0.2;
      g.fillStyle = d.fillColor || d.color;
      levels.slice(1).forEach((level, index) => fillQuad(g, levels[index].segment, level.segment, pane));
      g.globalAlpha = 1;
    }
    for (const level of levels) {
      const style = level.lineStyle ?? d.lineStyle;
      g.strokeStyle = level.color;
      g.lineWidth = level.lineWidth ?? d.lineWidth;
      applyStyle(g, style);
      strokeRunning(g, extendInPane(level.own, d.extend ?? "none", pane), level.own.a, style);
    }
    g.restore();
    const { baseline, parallel } = geometry;
    attachText(g, d, () => channelTextPlacement(d, baseline, parallel)).paint();
    if (!selected) return;
    channelHandles(geometry).forEach((at, index) => {
      if (index < FIRST_MIDDLE_HANDLE) handle(g, at.x, at.y);
      else if (!d._creation) squareHandle(g, at.x, at.y);
    });
  },
  hitTest(d, px, py, toX, toY): HitResult[] {
    const geometry = projectChannel(d, toX, toY);
    if (!geometry) return [];
    return [
      ...channelHandles(geometry).flatMap((at, index) => anchorHit(d, at, index, px, py)),
      ...channelBodyHits(d, geometry, px, py),
    ];
  },
  movePoints: defaultMovePoints,
  placePoints(points, projection) {
    const [a, b, third] = points;
    return third ? channelPoints(a, b, priceFromLine(a, b, third, projection)) : points;
  },
  /** An end takes its line along and the width stays; a middle moves its own line only. */
  moveAnchor(points, index, pointer, context) {
    const width = channelPriceOffset(points);
    if (width == null) return defaultMoveAnchor(points, Math.min(index, points.length - 1), pointer);
    const [a, b] = points;
    if (index < FIRST_MIDDLE_HANDLE) {
      const end = index < 2 ? pointer : raised(pointer, -width);
      return index % 2 === 0 ? channelPoints(end, b, width) : channelPoints(a, end, width);
    }
    const offset = priceFromLine(a, b, pointer, context?.projection);
    return index === FIRST_MIDDLE_HANDLE
      ? channelPoints(a, b, offset)
      : channelPoints(raised(a, offset), raised(b, offset), width - offset);
  },
  getAnchors(d: Drawing, toX: HitTestProjector, toY: HitTestProjector) {
    const geometry = projectChannel(d, toX, toY);
    if (!geometry) return [];
    return channelHandles(geometry).map((at, index) => ({ index, x: at.x, y: at.y, target: `p${index + 1}` as const }));
  },
  boundingBox(d: Drawing, toX: HitTestProjector, toY: HitTestProjector) {
    return channelBounds(projectChannel(d, toX, toY), undefined, d);
  },
};

// ---------------------------------------------------------------------------
// Flat top/bottom and Disjoint channel
// ---------------------------------------------------------------------------

/** Price by which the second line's left end sits above the third anchor. */
function secondLineRise(mode: "flat" | "mirrored", points: readonly Point[]): number {
  return mode === "mirrored" && points[0] && points[1]
    ? points[1].price - points[0].price
    : 0;
}

function createTwoLineChannel(tool: DrawingTool): DrawingToolPlugin {
  const mode = getDrawingToolManifestEntry(tool).channelSecondLine ?? "flat";

  const project = (
    d: Drawing,
    toX: HitTestProjector,
    toY: HitTestProjector,
  ): { first: Segment; second: Segment } | null => {
    const lines = twoLineChannelDataLines(d, mode);
    if (!lines) return null;
    const a = projectPoint(lines.first.a, toX, toY);
    const b = projectPoint(lines.first.b, toX, toY);
    const left = projectPoint(lines.second.a, toX, toY);
    const right = projectPoint(lines.second.b, toX, toY);
    return a && b && left && right
      ? { first: { a, b }, second: { a: left, b: right } }
      : null;
  };
  const isFilled = (d: Drawing) =>
    d.channelBackground !== false &&
    d.fillColor !== "transparent" &&
    (d.opacity ?? 0.2) > 0;

  return {
    tool,
    minPoints: 3,
    maxPoints: 3,
    previewHandles: ["placed", "own"],
    render(g, d, proj, selected) {
      const geometry = project(d, proj.toX, proj.toY);
      if (!geometry) return;
      const lines = [geometry.first, geometry.second] as const;
      const extension = d.extend ?? "none";
      const pane = paneEdges(proj);
      g.save();
      if (isFilled(d)) {
        g.fillStyle = d.fillColor || d.color;
        g.globalAlpha = d.opacity ?? 0.2;
        fillQuad(g, extendSegment(lines[0], extension), extendSegment(lines[1], extension), pane);
        g.globalAlpha = 1;
      }
      for (const line of lines) strokeRunning(g, extendInPane(line, extension, pane), line.a, d.lineStyle);
      if (d.showPriceLabels) {
        const font = { size: d.fontSize ?? 12, bold: d.bold, italic: d.italic };
        g.font = canvasFont(font.size, font);
        g.fillStyle = d.textColor || d.color;
        const rise = secondLineRise(mode, d.points);
        const middle = (geometry.first.a.x + geometry.first.b.x) / 2;
        const labels: Array<[XY, number]> = [
          [geometry.first.a, d.points[0].price],
          [geometry.first.b, d.points[1].price],
          [geometry.second.a, d.points[2].price + rise],
          [geometry.second.b, d.points[2].price],
        ];
        for (const [point, price] of labels) {
          // Outside the channel, beside the end that the price belongs to.
          const before = point.x < middle;
          const x = point.x + (before ? -PRICE_GAP : PRICE_GAP);
          drawLabel(g, formatAxisPrice(price, proj), font, levelAt(x, point.y, before ? 1 : 0, 0.5));
        }
      }
      attachText(g, d, () => channelTextPlacement(d, geometry.first, geometry.second)).paint();
      g.restore();
      if (!selected) return;
      handle(g, geometry.first.a.x, geometry.first.a.y);
      handle(g, geometry.first.b.x, geometry.first.b.y);
      const flat = mode === "flat";
      if (!flat || d._creation !== "live") handle(g, geometry.second.a.x, geometry.second.a.y);
      (flat ? handle : squareHandle)(g, geometry.second.b.x, geometry.second.b.y);
    },
    hitTest(d, px, py, toX, toY) {
      const geometry = project(d, toX, toY);
      if (!geometry) return [];
      const { first, second } = geometry;
      const lines = [first, second].map((segment) => extendSegment(segment, d.extend ?? "none"));
      const distance = Math.min(
        ...lines.map((s) => distToSegment(px, py, s.a.x, s.a.y, s.b.x, s.b.y)),
      );
      const body: HitResult[] = distance < TOL ? [{ drawing: d, target: "body", distance }] : [];
      return [
        ...anchorHit(d, first.a, 0, px, py),
        ...anchorHit(d, first.b, 1, px, py),
        ...anchorHit(d, second.b, 2, px, py),
        ...anchorHit(d, second.a, SECOND_LINE_LEFT, px, py),
        ...body,
      ];
    },
    movePoints: defaultMovePoints,
    /** The lines share their left and right bars. Mirrored, the right end of the second one moves in price only. */
    moveAnchor(points, index, pointer) {
      const [a, b, third] = points;
      const mirrored = mode === "mirrored";
      if (!third || index === 0) return defaultMoveAnchor(points, index, pointer);
      if (index === 1) {
        // The mirrored line turns around its left end, which stays.
        return [a, pointer, mirrored ? raised(third, b.price - pointer.price) : third];
      }
      if (index === SECOND_LINE_LEFT) {
        const left = { time: pointer.time, price: mirrored ? third.price + b.price - pointer.price : a.price };
        return [left, b, mirrored ? third : { time: third.time, price: pointer.price }];
      }
      const right = mirrored ? b.time : pointer.time;
      return [a, { time: right, price: b.price }, { time: right, price: pointer.price }];
    },
    getAnchors(d, toX, toY) {
      const geometry = project(d, toX, toY);
      if (!geometry) return [];
      const { first, second } = geometry;
      return [
        { index: 0, x: first.a.x, y: first.a.y, target: "p1" as const },
        { index: 1, x: first.b.x, y: first.b.y, target: "p2" as const },
        { index: 2, x: second.b.x, y: second.b.y, target: "p3" as const },
        { index: SECOND_LINE_LEFT, x: second.a.x, y: second.a.y, target: "p4" as const },
      ];
    },
    boundingBox(d, toX, toY) {
      const geometry = project(d, toX, toY);
      if (!geometry) return null;
      const corners = [geometry.first.a, geometry.first.b, geometry.second.a, geometry.second.b];
      const xs = corners.map((point) => point.x);
      const ys = corners.map((point) => point.y);
      if ((d.extend ?? "none") !== "none") {
        return { x: -50_000, y: -50_000, w: 100_000, h: 100_000 };
      }
      return {
        x: Math.min(...xs) - TOL,
        y: Math.min(...ys) - TOL,
        w: Math.max(...xs) - Math.min(...xs) + TOL * 2,
        h: Math.max(...ys) - Math.min(...ys) + TOL * 2,
      };
    },
  };
}

registerTool(parallelChannel);
registerTool(createTwoLineChannel("flatTopBottom"));
registerTool(createTwoLineChannel("disjointChannel"));
