import { DEFAULT_CHANNEL_LEVELS, type ChannelLevelConfig, type Drawing } from "../../../../../types/drawing";
import type { HitResult, HitTestProjector } from "../../hittest/HitTestEngine";
import {
  TOL,
  distToSegment,
} from "../ToolRegistry";
import {
  projectPoint,
  projectTwoPoints,
  type Segment,
  type XY,
  extendSegment,
} from "./lineGeometry";
import { channelDataLine } from "./channelDataGeometry";

export interface ChannelGeometry {
  baseline: Segment;
  parallel: Segment;
  /** Real third anchor for current payloads; absent for legacy two-point data. */
  offsetAnchor: XY | null;
  legacy: boolean;
}

export interface ProjectedChannelLevel {
  value: number;
  color: string;
  lineStyle?: Drawing["lineStyle"];
  lineWidth?: number;
  /** Between the channel's points. */
  own: Segment;
  /** With its extension, far out of the pane. */
  segment: Segment;
}

/** The levels with their own colour and width; those saved without one have the drawing's. */
export function channelLevelsOf(drawing: Drawing): readonly ChannelLevelConfig[] {
  return (drawing.channelLevels?.length ? drawing.channelLevels : DEFAULT_CHANNEL_LEVELS).map((level) => ({
    ...level,
    color: level.color ?? drawing.color,
    lineWidth: level.lineWidth ?? drawing.lineWidth ?? 2,
  }));
}

export function projectChannelLevels(
  drawing: Drawing,
  geometry: ChannelGeometry | null,
): ProjectedChannelLevel[] {
  if (!geometry) return [];
  return channelLevelsOf(drawing).flatMap((level) => {
    if (!level.enabled || !Number.isFinite(level.value)) return [];
    const ratio = level.value;
    const own = {
      a: {
        x: geometry.baseline.a.x + (geometry.parallel.a.x - geometry.baseline.a.x) * ratio,
        y: geometry.baseline.a.y + (geometry.parallel.a.y - geometry.baseline.a.y) * ratio,
      },
      b: {
        x: geometry.baseline.b.x + (geometry.parallel.b.x - geometry.baseline.b.x) * ratio,
        y: geometry.baseline.b.y + (geometry.parallel.b.y - geometry.baseline.b.y) * ratio,
      },
    };
    return [{
      value: ratio,
      color: level.color || drawing.color,
      lineStyle: level.lineStyle,
      lineWidth: level.lineWidth,
      own,
      segment: extendSegment(own, drawing.extend ?? "none"),
    }];
  });
}

/**
 * Project a channel without rewriting stored coordinates.
 *
 * Current channels use three anchors. The third anchor is projected onto the
 * normal of the baseline, making the rendered sides exactly parallel while
 * preserving its signed offset. Historical two-point payloads retain the old
 * secondary-line formula so loading them does not introduce visual drift.
 */
export function projectChannel(
  drawing: Drawing,
  toX: HitTestProjector,
  toY: HitTestProjector,
): ChannelGeometry | null {
  const baseline = projectTwoPoints(drawing, toX, toY);
  if (!baseline) return null;

  const third = drawing.points[2]
    ? projectPoint(drawing.points[2], toX, toY)
    : null;
  if (!third) {
    const legacyOffset = 50;
    return {
      baseline,
      parallel: {
        a: { x: baseline.a.x, y: baseline.b.y + legacyOffset },
        b: { x: baseline.b.x, y: baseline.a.y + legacyOffset },
      },
      offsetAnchor: null,
      legacy: true,
    };
  }


  const dataBaseline = channelDataLine(drawing, 0);
  const dataParallel = channelDataLine(drawing, 1);
  if (dataBaseline && dataParallel) {
    const baselineA = projectPoint(dataBaseline.a, toX, toY);
    const baselineB = projectPoint(dataBaseline.b, toX, toY);
    const parallelA = projectPoint(dataParallel.a, toX, toY);
    const parallelB = projectPoint(dataParallel.b, toX, toY);
    if (baselineA && baselineB && parallelA && parallelB) {
      return {
        baseline: { a: baselineA, b: baselineB },
        parallel: { a: parallelA, b: parallelB },
        offsetAnchor: third,
        legacy: false,
      };
    }
  }

  // Equal-time/degenerate baselines cannot define a price-at-time alert, but
  // they remain drawable. Preserve the visual normal fallback for that case.
  const dx = baseline.b.x - baseline.a.x;
  const dy = baseline.b.y - baseline.a.y;
  const length = Math.hypot(dx, dy);
  if (length < 0.0001) {
    const offset = { x: third.x - baseline.a.x, y: third.y - baseline.a.y };
    return {
      baseline,
      parallel: {
        a: { x: baseline.a.x + offset.x, y: baseline.a.y + offset.y },
        b: { x: baseline.b.x + offset.x, y: baseline.b.y + offset.y },
      },
      offsetAnchor: third,
      legacy: false,
    };
  }

  const normal = { x: -dy / length, y: dx / length };
  const signedOffset =
    (third.x - baseline.a.x) * normal.x +
    (third.y - baseline.a.y) * normal.y;
  const offset = { x: normal.x * signedOffset, y: normal.y * signedOffset };
  return {
    baseline,
    parallel: {
      a: { x: baseline.a.x + offset.x, y: baseline.a.y + offset.y },
      b: { x: baseline.b.x + offset.x, y: baseline.b.y + offset.y },
    },
    offsetAnchor: third,
    legacy: false,
  };
}

export function channelBodyHits(
  drawing: Drawing,
  geometry: ChannelGeometry | null,
  px: number,
  py: number,
): HitResult[] {
  if (!geometry) return [];
  const distances = projectChannelLevels(drawing, geometry).map(({ segment }) =>
    distToSegment(
      px,
      py,
      segment.a.x,
      segment.a.y,
      segment.b.x,
      segment.b.y,
    ),
  );
  const distance = Math.min(...distances);
  return distance < TOL ? [{ drawing, target: "body", distance }] : [];
}

export function channelBounds(geometry: ChannelGeometry | null, pad = TOL, drawing?: Drawing) {
  if (!geometry) return null;
  const levelSegments = drawing ? projectChannelLevels(drawing, geometry) : [];
  const points = [
    ...levelSegments.flatMap(({ segment }) => [segment.a, segment.b]),
    ...(!drawing ? [geometry.baseline.a, geometry.baseline.b, geometry.parallel.a, geometry.parallel.b] : []),
    ...(geometry.offsetAnchor ? [geometry.offsetAnchor] : []),
  ];
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const left = Math.min(...xs);
  const right = Math.max(...xs);
  const top = Math.min(...ys);
  const bottom = Math.max(...ys);
  return {
    x: left - pad,
    y: top - pad,
    w: right - left + pad * 2,
    h: bottom - top + pad * 2,
  };
}
