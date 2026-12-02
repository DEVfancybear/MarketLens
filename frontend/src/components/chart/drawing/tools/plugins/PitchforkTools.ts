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
import { applyStyle, handle, line } from "./shared";
import { extendSegment } from "./LineFamilyTools";
import { fullViewportBounds, projectPoint, type Segment, type XY } from "./lineGeometry";
import { polygonBodyHits } from "./shapeGeometry";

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

export function pitchforkLevels(d: Drawing): readonly ChannelLevelConfig[] {
  return d.channelLevels?.length ? d.channelLevels : DEFAULT_PITCHFORK_LEVELS;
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
  const style: PitchforkStyle = resolveDrawingProperty(d, "pitchforkStyle") ?? "original";
  const mid = lerp(b, c, 0.5);
  const pivot = lerp(a, b, 0.5);
  const frame: Segment[] = [{ a: b, b: c }];
  let origin = a;
  let direction: XY = { x: mid.x - a.x, y: mid.y - a.y };
  if (style !== "original") {
    frame.push({ a, b });
    if (style === "inside") {
      frame.push({ a: pivot, b: mid });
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

function forkExtension(d: Drawing): "right" | "both" {
  return d.pitchforkExtendLines ? "both" : "right";
}

function createPitchfork(tool: DrawingTool): DrawingToolPlugin {
  return {
    tool,
    minPoints: 3,
    maxPoints: 3,
    render(g: CanvasRenderingContext2D, d: Drawing, proj: Projector, selected: boolean) {
      const fork = projectPitchfork(d, proj.toX, proj.toY);
      if (!fork) return;
      const span = Math.max(proj.width, proj.height) * 4 + 2000;
      const extension = forkExtension(d);
      const ray = (segment: Segment) => extendSegment(segment, extension, span);
      const colorOf = (config: ChannelLevelConfig) =>
        config.color || d.color;
      g.save();
      if (d.channelBackground !== false) {
        g.globalAlpha = d.opacity ?? 0.2;
        // Bands start at the B–C handle line, never behind it.
        const median = ray(fork.medianFromHandle);
        let inner: [Segment, Segment] = [median, median];
        for (const level of fork.levels) {
          const outer: [Segment, Segment] = [ray(level.tines[0]), ray(level.tines[1])];
          g.fillStyle = colorOf(level.config);
          for (const side of [0, 1] as const) {
            g.beginPath();
            g.moveTo(inner[side].a.x, inner[side].a.y);
            g.lineTo(inner[side].b.x, inner[side].b.y);
            g.lineTo(outer[side].b.x, outer[side].b.y);
            g.lineTo(outer[side].a.x, outer[side].a.y);
            g.closePath();
            g.fill();
          }
          inner = outer;
        }
        g.globalAlpha = 1;
      }
      for (const level of fork.levels) {
        g.strokeStyle = colorOf(level.config);
        g.lineWidth = level.config.lineWidth ?? d.lineWidth;
        applyStyle(g, level.config.lineStyle ?? d.lineStyle);
        for (const tine of level.tines) {
          const rendered = ray(tine);
          line(g, rendered.a.x, rendered.a.y, rendered.b.x, rendered.b.y);
        }
      }
      g.strokeStyle = d.color;
      g.lineWidth = d.lineWidth;
      applyStyle(g, d.lineStyle);
      for (const segment of [...fork.frame, ray(fork.median)]) {
        line(g, segment.a.x, segment.a.y, segment.b.x, segment.b.y);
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
      if (distance < TOL) return [...anchors, { drawing: d, target: "body", distance }];
      // A visible background between the outermost tines is part of the object.
      const outer = fork.levels.at(-1);
      if (d.channelBackground !== false && outer) {
        const [upper, lower] = outer.tines.map((tine) => extendSegment(tine, extension, 4000));
        return [...anchors, ...polygonBodyHits(d, [upper.a, upper.b, lower.b, lower.a], px, py)];
      }
      return anchors;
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
