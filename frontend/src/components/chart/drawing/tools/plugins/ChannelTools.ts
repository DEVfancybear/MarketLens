/**
 * Channel family: Parallel channel, Flat top/bottom, Disjoint channel.
 *
 * All three are "two lines sharing the first line's time span". The parallel
 * channel adds configurable levels; the two variants differ only by how the
 * second line's left end relates to the third anchor, which the manifest
 * declares (`channelSecondLine`).
 */
import type { Drawing, DrawingTool, Point } from "@/types";
import { getDrawingToolManifestEntry } from "../../../../../types/drawingToolManifest";
import type { HitResult, HitTestProjector } from "../../hittest/HitTestEngine";
import type { Projector } from "../../drawingRenderer";
import {
  type DrawingToolPlugin,
  HANDLE_RADIUS,
  TOL,
  defaultMoveAnchor,
  defaultMovePoints,
  distToSegment,
  registerTool,
} from "../ToolRegistry";
import { applyStyle, canvasFont, handle, line, renderLineText, squareHandle } from "./shared";
import { formatAxisPrice } from "./axisLabels";
import { extendSegment } from "./LineFamilyTools";
import { type Segment, type XY, projectPoint } from "./lineGeometry";
import {
  channelBodyHits,
  channelBounds,
  projectChannel,
  projectChannelLevels,
} from "./channelGeometry";
import { polygonBodyHits } from "./shapeGeometry";

/** Virtual handle id for the second line's left end (no stored point). */
const SECOND_LINE_LEFT = 3;
/** Stored offset anchor of a parallel channel; ids above it are virtual. */
const CHANNEL_OFFSET_ANCHOR = 2;

/** Offset handles on the parallel side: both corners, then the edge centre. */
function offsetHandles(parallel: Segment): XY[] {
  return [parallel.a, parallel.b, midpoint(parallel)];
}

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

function fillQuad(g: CanvasRenderingContext2D, first: Segment, second: Segment) {
  g.beginPath();
  g.moveTo(first.a.x, first.a.y);
  g.lineTo(first.b.x, first.b.y);
  g.lineTo(second.b.x, second.b.y);
  g.lineTo(second.a.x, second.a.y);
  g.closePath();
  g.fill();
}

/** A visible background is part of the object, as in TradingView. */
function channelBackgroundHits(
  d: Drawing,
  geometry: NonNullable<ReturnType<typeof projectChannel>>,
  px: number,
  py: number,
): HitResult[] {
  if (d.channelBackground === false) return [];
  const levels = projectChannelLevels(d, geometry).sort((a, b) => a.value - b.value);
  if (levels.length < 2) return [];
  const first = levels[0].segment;
  const last = levels[levels.length - 1].segment;
  return polygonBodyHits(d, [first.a, first.b, last.b, last.a], px, py);
}

// ---------------------------------------------------------------------------
// Parallel channel
// ---------------------------------------------------------------------------

const parallelChannel: DrawingToolPlugin = {
  tool: "channel",
  minPoints: 2,
  maxPoints: 3,
  render(g: CanvasRenderingContext2D, d: Drawing, proj: Projector, selected: boolean) {
    const geometry = projectChannel(d, proj.toX, proj.toY);
    if (!geometry) return;
    const levels = projectChannelLevels(d, geometry);
    if (d.channelBackground !== false && levels.length > 1) {
      const sorted = [...levels].sort((a, b) => a.value - b.value);
      g.save();
      g.globalAlpha = d.opacity ?? 0.12;
      g.fillStyle = d.fillColor || d.color;
      fillQuad(g, sorted[0].segment, sorted[sorted.length - 1].segment);
      g.restore();
    }
    for (const level of levels) {
      g.save();
      g.strokeStyle = level.color;
      if (level.lineWidth) g.lineWidth = level.lineWidth;
      applyStyle(g, level.lineStyle ?? d.lineStyle);
      line(g, level.segment.a.x, level.segment.a.y, level.segment.b.x, level.segment.b.y);
      g.restore();
    }
    const { baseline, parallel } = geometry;
    renderLineText(g, d, baseline.a.x, baseline.a.y, baseline.b.x, baseline.b.y, selected);
    if (!selected) return;
    for (const corner of [baseline.a, baseline.b, parallel.a, parallel.b]) {
      handle(g, corner.x, corner.y);
    }
    if (!geometry.legacy) {
      // Square handles change the channel's offset only.
      const top = midpoint(parallel);
      const base = midpoint(baseline);
      squareHandle(g, top.x, top.y);
      squareHandle(g, base.x, base.y);
    }
  },
  hitTest(d, px, py, toX, toY): HitResult[] {
    const geometry = projectChannel(d, toX, toY);
    if (!geometry) return [];
    const { baseline, parallel } = geometry;
    return [
      ...anchorHit(d, baseline.a, 0, px, py),
      ...anchorHit(d, baseline.b, 1, px, py),
      // Every handle on the parallel side drives the third (offset) anchor.
      ...(geometry.legacy
        ? []
        : offsetHandles(parallel).flatMap((point, offset) =>
            anchorHit(d, point, CHANNEL_OFFSET_ANCHOR + offset, px, py),
          )),
      ...channelBodyHits(d, geometry, px, py),
      ...channelBackgroundHits(d, geometry, px, py),
    ];
  },
  movePoints: defaultMovePoints,
  moveAnchor: (orig, index, pointer) =>
    defaultMoveAnchor(orig, Math.min(index, CHANNEL_OFFSET_ANCHOR), pointer),
  getAnchors(d: Drawing, toX: HitTestProjector, toY: HitTestProjector) {
    const geometry = projectChannel(d, toX, toY);
    if (!geometry) return [];
    const { baseline, parallel } = geometry;
    return [
      { index: 0, x: baseline.a.x, y: baseline.a.y, target: "p1" as const },
      { index: 1, x: baseline.b.x, y: baseline.b.y, target: "p2" as const },
      ...(geometry.legacy
        ? []
        : offsetHandles(parallel).map((point, offset) => ({
            index: CHANNEL_OFFSET_ANCHOR + offset,
            x: point.x,
            y: point.y,
            target: `p${CHANNEL_OFFSET_ANCHOR + offset + 1}` as HitResult["target"],
          }))),
    ];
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
    const [p1, p2, p3] = d.points;
    if (!p1 || !p2 || !p3) return null;
    const a = projectPoint(p1, toX, toY);
    const b = projectPoint(p2, toX, toY);
    const left = projectPoint(
      { time: p1.time, price: p3.price + secondLineRise(mode, d.points) },
      toX,
      toY,
    );
    const right = projectPoint({ time: p2.time, price: p3.price }, toX, toY);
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
    render(g, d, proj, selected) {
      const geometry = project(d, proj.toX, proj.toY);
      if (!geometry) return;
      const extension = d.extend ?? "none";
      const first = extendSegment(geometry.first, extension);
      const second = extendSegment(geometry.second, extension);
      g.save();
      if (isFilled(d)) {
        g.fillStyle = d.fillColor || d.color;
        g.globalAlpha = d.opacity ?? 0.2;
        fillQuad(g, first, second);
        g.globalAlpha = 1;
      }
      line(g, first.a.x, first.a.y, first.b.x, first.b.y);
      line(g, second.a.x, second.a.y, second.b.x, second.b.y);
      if (d.showPriceLabels) {
        g.setLineDash([]);
        g.font = canvasFont(d.fontSize ?? 12, { bold: d.bold, italic: d.italic });
        g.fillStyle = d.textColor || d.color;
        g.textAlign = "left";
        g.textBaseline = "middle";
        const rise = secondLineRise(mode, d.points);
        const labels: Array<[XY, number]> = [
          [geometry.first.a, d.points[0].price],
          [geometry.first.b, d.points[1].price],
          [geometry.second.a, d.points[2].price + rise],
          [geometry.second.b, d.points[2].price],
        ];
        for (const [point, price] of labels) {
          g.fillText(formatAxisPrice(price, proj), point.x + 8, point.y);
        }
      }
      renderLineText(
        g, d, geometry.first.a.x, geometry.first.a.y, geometry.first.b.x, geometry.first.b.y, selected,
      );
      g.restore();
      if (!selected) return;
      handle(g, geometry.first.a.x, geometry.first.a.y);
      handle(g, geometry.first.b.x, geometry.first.b.y);
      handle(g, geometry.second.a.x, geometry.second.a.y);
      squareHandle(g, geometry.second.b.x, geometry.second.b.y);
    },
    hitTest(d, px, py, toX, toY) {
      const geometry = project(d, toX, toY);
      if (!geometry) return [];
      const { first, second } = geometry;
      const lines = [first, second].map((segment) => extendSegment(segment, d.extend ?? "none"));
      const distance = Math.min(
        ...lines.map((s) => distToSegment(px, py, s.a.x, s.a.y, s.b.x, s.b.y)),
      );
      const body: HitResult[] = isFilled(d)
        ? polygonBodyHits(d, [first.a, first.b, second.b, second.a], px, py)
        : distance < TOL
          ? [{ drawing: d, target: "body", distance }]
          : [];
      return [
        ...anchorHit(d, first.a, 0, px, py),
        ...anchorHit(d, first.b, 1, px, py),
        ...anchorHit(d, second.b, 2, px, py),
        ...anchorHit(d, second.a, SECOND_LINE_LEFT, px, py),
        ...body,
      ];
    },
    movePoints: defaultMovePoints,
    moveAnchor(orig, index, pointer) {
      if (index < 2) return defaultMoveAnchor(orig, index, pointer);
      // Both second-line handles only change the third anchor's price.
      const rise = index === SECOND_LINE_LEFT ? secondLineRise(mode, orig) : 0;
      const next = orig.map((point) => ({ ...point }));
      if (next[2]) next[2] = { time: orig[1].time, price: pointer.price - rise };
      return next;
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
