/**
 * Pitchfork family. TradingView ships one Pitchfork tool with a "Style"
 * property (Original / Schiff / Modified Schiff / Inside); the four toolbar
 * entries only preselect that property through the manifest defaults.
 */
import type { ChannelLevelConfig, Drawing, DrawingTool, PitchforkStyle } from "@/types";
import { DEFAULT_PITCHFORK_LEVELS } from "../../../../../types/drawing";
import { resolveDrawingProperty } from "../../../../../types/drawingToolManifest";
import type { HitResult, HitTestProjector } from "../../hittest/HitTestEngine";
import type { Projector } from "../../drawingRenderer";
import {
  HANDLE_RADIUS,
  TOL,
  defaultMovePoints,
  distToSegment,
  registerTool,
  type DrawingToolPlugin,
} from "../ToolRegistry";
import { applyStyle, fillQuad, handle, strokeRunning, strokeSegment } from "./shared";
import { paneEdges } from "./axisLabels";
import {
  extendInPane,
  extendSegment,
  fullViewportBounds,
  projectPoint,
  projectTwoPoints,
  type Segment,
  type XY,
} from "./lineGeometry";

interface ForkLevel {
  config: ChannelLevelConfig;
  /** Tines on the second-anchor and third-anchor side of the median. */
  tines: [Segment, Segment];
}

export interface ForkGeometry {
  anchors: [XY, XY, XY];
  /** Finite construction segments drawn in the median colour. */
  frame: Segment[];
  median: Segment;
  /** Median from the B–C midpoint on: the inner edge of the tine bands. */
  medianFromHandle: Segment;
  levels: ForkLevel[];
}

const lerp = (a: XY, b: XY, ratio: number): XY => ({
  x: a.x + (b.x - a.x) * ratio,
  y: a.y + (b.y - a.y) * ratio,
});

/** The levels with their own stroke; drawings saved without one have the median's. */
export function pitchforkLevels(d: Drawing): readonly ChannelLevelConfig[] {
  return (d.channelLevels?.length ? d.channelLevels : DEFAULT_PITCHFORK_LEVELS).map((level) => ({
    ...level,
    color: level.color ?? d.color,
    lineWidth: level.lineWidth ?? d.lineWidth ?? 2,
    lineStyle: level.lineStyle ?? d.lineStyle ?? "solid",
  }));
}

function pitchforkStyle(d: Drawing): PitchforkStyle {
  return resolveDrawingProperty(d, "pitchforkStyle") ?? "original";
}

/**
 * Median construction per style (a, b, c are the three anchors, M the
 * midpoint of b–c):
 * - original:        from a through M
 * - schiff:          from (a.x, mid-price of a–b) through M
 * - modified-schiff: from the midpoint of a–b through M
 * - inside:          from M, parallel to (midpoint of a–b) → c
 */
export function projectPitchfork(
  d: Drawing,
  toX: HitTestProjector,
  toY: HitTestProjector,
): ForkGeometry | null {
  const points = d.points.slice(0, 3).map((point) => projectPoint(point, toX, toY));
  if (points.length < 3 || points.some((point) => !point)) return null;
  const [a, b, c] = points as [XY, XY, XY];
  const style = pitchforkStyle(d);
  const mid = lerp(b, c, 0.5);
  const pivot = lerp(a, b, 0.5);
  const frame: Segment[] = [{ a: b, b: c }];
  let origin = a;
  let direction: XY = { x: mid.x - a.x, y: mid.y - a.y };
  if (style !== "original") {
    frame.push({ a, b });
    if (style === "inside") {
      frame.push({ a: pivot, b: c });
      origin = mid;
      direction = { x: c.x - pivot.x, y: c.y - pivot.y };
    } else {
      origin = style === "schiff" ? { x: a.x, y: pivot.y } : pivot;
      direction = { x: mid.x - origin.x, y: mid.y - origin.y };
    }
  }
  const along = (start: XY): Segment => ({
    a: start,
    b: { x: start.x + direction.x, y: start.y + direction.y },
  });
  const levels = pitchforkLevels(d)
    .filter((config) => config.enabled && Number.isFinite(config.value))
    .sort((left, right) => left.value - right.value)
    .map((config): ForkLevel => ({
      config,
      tines: [along(lerp(mid, b, config.value)), along(lerp(mid, c, config.value))],
    }));
  return { anchors: [a, b, c], frame, median: along(origin), medianFromHandle: along(mid), levels };
}

/** The third anchor's side of the median comes first. */
const SIDES = [1, 0] as const;

function forkExtension(d: Drawing): "right" | "both" {
  return d.pitchforkExtendLines ? "both" : "right";
}

function createPitchfork(tool: DrawingTool): DrawingToolPlugin {
  return {
    tool,
    minPoints: 3,
    previewPoints: 2,
    maxPoints: 3,
    render(g: CanvasRenderingContext2D, d: Drawing, proj: Projector, selected: boolean) {
      const fork = projectPitchfork(d, proj.toX, proj.toY);
      const extension = forkExtension(d);
      const pane = paneEdges(proj);
      const strokeRay = (segment: Segment, style: Drawing["lineStyle"]) =>
        strokeRunning(g, extendInPane(segment, extension, pane), segment.a, style);
      if (!fork) {
        // Before the third click: the median of the original style, the first two points of the others.
        const first = projectTwoPoints(d, proj.toX, proj.toY);
        if (first && pitchforkStyle(d) === "original") strokeSegment(g, first.a, extendInPane(first, "right", pane).b, d.lineStyle);
        else if (first) strokeSegment(g, first.a, first.b, d.lineStyle);
        return;
      }
      const ray = (segment: Segment) => extendSegment(segment, extension);
      g.save();
      for (const segment of fork.frame) strokeSegment(g, segment.a, segment.b, d.lineStyle);
      strokeRay(fork.median, d.lineStyle);
      const alpha = d.channelBackground === false ? 0 : resolveDrawingProperty(d, "opacity") ?? 0.2;
      // Bands start at the B–C handle line, never behind it.
      const median = ray(fork.medianFromHandle);
      let inner: readonly Segment[] = [median, median];
      for (const { config, tines } of fork.levels) {
        const outer = tines.map(ray);
        g.fillStyle = g.strokeStyle = config.color || d.color;
        if (alpha > 0) {
          g.globalAlpha = alpha;
          for (const side of SIDES) fillQuad(g, inner[side], outer[side], pane);
          g.globalAlpha = 1;
        }
        g.lineWidth = config.lineWidth ?? 2;
        applyStyle(g, config.lineStyle);
        for (const side of SIDES) strokeRay(tines[side], config.lineStyle);
        inner = outer;
      }
      g.restore();
      if (selected) fork.anchors.forEach((point) => handle(g, point.x, point.y));
    },
    hitTest(d, px, py, toX, toY): HitResult[] {
      const fork = projectPitchfork(d, toX, toY);
      if (!fork) return [];
      const anchors: HitResult[] = fork.anchors.flatMap((point, index) => {
        const distance = Math.hypot(px - point.x, py - point.y);
        return distance <= HANDLE_RADIUS
          ? [{ drawing: d, target: `p${index + 1}` as HitResult["target"], anchorIndex: index, distance }]
          : [];
      });
      const extension = forkExtension(d);
      const segments = [
        ...fork.frame,
        extendSegment(fork.median, extension),
        ...fork.levels.flatMap((level) =>
          level.tines.map((tine) => extendSegment(tine, extension)),
        ),
      ];
      const distance = Math.min(
        ...segments.map((s) => distToSegment(px, py, s.a.x, s.a.y, s.b.x, s.b.y)),
      );
      return distance < TOL ? [...anchors, { drawing: d, target: "body", distance }] : anchors;
    },
    movePoints: defaultMovePoints,
    boundingBox() {
      return fullViewportBounds();
    },
  };
}

for (const tool of [
  "pitchfork",
  "schiffPitchfork",
  "modifiedSchiffPitchfork",
  "insidePitchfork",
] as const) {
  registerTool(createPitchfork(tool));
}
