import type { Point } from "../../../../types/drawing";
import type { DrawingToolManifestEntry } from "../../../../types/drawingToolManifest";
import { curveBulgePoint, type XY } from "../tools/plugins/shapeGeometry";

/**
 * Anchors a tool adds when creation commits (manifest `creationDerivedPoint`).
 * They are computed in screen space, like TradingView does, then stored as
 * time/price so they stay put when the chart is zoomed afterwards.
 */
export function applyCreationDerivedPoint(
  kind: DrawingToolManifestEntry["creationDerivedPoint"],
  points: Point[],
  project: (point: Point) => XY | null,
  unproject: (screen: XY) => Point | null,
): Point[] {
  if (kind !== "curve-through" || points.length !== 2) return points;
  const a = project(points[0]);
  const b = project(points[1]);
  if (!a || !b) return points;
  const through = unproject(curveBulgePoint(a, b));
  return through ? [points[0], through, points[1]] : points;
}
