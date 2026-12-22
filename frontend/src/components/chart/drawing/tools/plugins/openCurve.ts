/**
 * Open curve chrome shared by Curve and Double curve, as TradingView draws
 * them: optional Background between the curve and its chord, the stroke
 * (extended past its ends when "Extend" is on) and Arrow line ends along the
 * tangents. Its dashes are round too.
 */
import type { Drawing } from "@/types";
import { resolveDrawingProperty } from "../../../../../types/drawingToolManifest";
import { applyStyle, pathEnds, shapeFill, strokeLineEnds, type LineEnds } from "./shared";
import type { XY } from "./shapeGeometry";

export function renderOpenCurve(
  g: CanvasRenderingContext2D,
  d: Drawing,
  curve: { samples: readonly XY[]; body: readonly XY[]; ends?: LineEnds },
): void {
  const { samples, body } = curve;
  if (samples.length < 2) return;
  const fill = shapeFill(d);
  if (fill && body.length > 2) {
    g.save();
    g.fillStyle = fill;
    g.globalAlpha = resolveDrawingProperty(d, "opacity") ?? 0.2;
    g.beginPath();
    g.moveTo(body[0].x, body[0].y);
    for (let i = 1; i < body.length; i++) g.lineTo(body[i].x, body[i].y);
    g.closePath();
    g.fill();
    g.restore();
  }
  g.save();
  applyStyle(g, d.lineStyle);
  g.beginPath();
  g.moveTo(samples[0].x, samples[0].y);
  for (let i = 1; i < samples.length; i++) g.lineTo(samples[i].x, samples[i].y);
  g.lineCap = "round";
  g.stroke();
  g.restore();
  strokeLineEnds(g, d, curve.ends ?? pathEnds(body), d.lineWidth || 2, { cap: "round" });
}
