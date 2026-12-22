/**
 * Chart patterns and Elliott waves (TradingView's CHART PATTERNS and ELLIOTT
 * WAVES). One adapter for every tool: `patternGeometry` turns the tool's spec
 * into a scene, and painting, hit test and culling box all read that scene.
 */
import type { Drawing } from "@/types";
import type { Projector } from "../../drawingRenderer";
import { tradingViewDashPattern } from "../../../dashPattern";
import {
  getDrawingToolManifestEntry,
  resolveDrawingProperty,
} from "../../../../../types/drawingToolManifest";
import { TOL, defaultMovePoints, registerTool, type DrawingToolPlugin } from "../ToolRegistry";
import {
  finiteSegmentBodyHits,
  fullViewportBounds,
  raySegment,
  rayRenderSegment,
  type Segment,
} from "./lineGeometry";
import {
  PATTERN_SPECS,
  elliottLabelStyle,
  patternScene,
  patternSpec,
  type PatternConnector,
  type PatternPointLabel,
  type PatternScene,
  type PatternTool,
} from "./patternGeometry";
import {
  labelBoxAt,
  labelBoxReach,
  labelWidth,
  paintLabelBox,
  paintWaveLabel,
  setLabelFont,
  waveLabelCenter,
  waveLabelReach,
  type LabelFont,
} from "./patternLabels";
import { fillPolygons, handles, shapeBackground, strokePath } from "./shared";
import {
  anchorHits,
  anchorsFromProjected,
  boundsFromPoints,
  projectPoints,
  segmentBodyHits,
  type XY,
} from "./shapeGeometry";

function labelFont(d: Drawing): LabelFont {
  return {
    size: resolveDrawingProperty(d, "fontSize") ?? 12,
    bold: resolveDrawingProperty(d, "bold"),
    italic: resolveDrawingProperty(d, "italic"),
  };
}

const midpoint = ({ a, b }: Segment): XY => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const labelSide = (label: PatternPointLabel) => (label.above ? "above" : "below");

/** A connector with its open ends run out by `extend`. */
function connectorSegment(
  { a, b, openA, openB }: PatternConnector,
  extend: (segment: Segment) => Segment,
): Segment {
  return {
    a: openA ? extend({ a: b, b: a }).b : a,
    b: openB ? extend({ a, b }).b : b,
  };
}

/** Wave line hidden by the "Wave" checkbox. */
const wavePathHidden = (d: Drawing) =>
  patternSpec(d.tool).kind === "wave" && resolveDrawingProperty(d, "elliottShowWave") === false;

function paintLabels(g: CanvasRenderingContext2D, d: Drawing, scene: PatternScene, active: boolean): void {
  if (patternSpec(d.tool).kind === "wave") {
    const style = elliottLabelStyle(d);
    setLabelFont(g, { size: style.fontSize, bold: style.bold });
    const last = scene.labels.length - 1;
    for (const label of scene.labels) {
      // The start is named only while the wave is worked on, and the point
      // under the pointer gets its name with the click.
      if (label.index === 0 && !active) continue;
      if (label.index === last && d._creation === "live") continue;
      paintWaveLabel(g, label.text, label.at, label.above, style, d.color);
    }
    return;
  }
  const font = labelFont(d);
  const colors = { box: d.color, text: resolveDrawingProperty(d, "textColor") ?? "#ffffff" };
  setLabelFont(g, font);
  for (const connector of scene.connectors) {
    if (connector.text) paintLabelBox(g, connector.text, midpoint(connector), "center", font, colors);
  }
  for (const label of scene.labels) paintLabelBox(g, label.text, label.at, labelSide(label), font, colors);
}

function paintPattern(g: CanvasRenderingContext2D, d: Drawing, proj: Projector, selected: boolean): void {
  const scene = patternScene(d, proj.toX, proj.toY);
  if (scene.points.length === 0) return;
  const spec = patternSpec(d.tool);
  g.save();
  g.lineJoin = "round";
  g.lineCap = "round";
  if (!wavePathHidden(d)) strokePath(g, scene.points);
  if (scene.fills.length > 0) {
    fillPolygons(g, scene.fills, shapeBackground(d), resolveDrawingProperty(d, "opacity"));
  }
  if (scene.connectors.length > 0) {
    const width = spec.kind === "box" && spec.hairConnectors ? 1 : g.lineWidth;
    g.lineWidth = width;
    g.lineCap = "butt";
    g.setLineDash(tradingViewDashPattern(width, 1));
    for (const connector of scene.connectors) {
      const { a, b } = connectorSegment(connector, (segment) => rayRenderSegment(segment, proj));
      strokePath(g, [a, b]);
    }
  }
  paintLabels(g, d, scene, selected || d._creation !== undefined);
  if (selected) handles(g, scene.points);
  g.restore();
}

/** Labels are part of the body: distance 0 inside one, none outside. */
function labelHit(d: Drawing, scene: PatternScene, px: number, py: number): boolean {
  if (patternSpec(d.tool).kind === "wave") {
    const { radius, fontSize } = elliottLabelStyle(d);
    return scene.labels.some((label) => {
      if (label.index === 0) return false;
      const center = waveLabelCenter(label.at, label.above, radius);
      return Math.hypot(px - center.x, py - center.y) <= Math.max(radius, fontSize / 2);
    });
  }
  const font = labelFont(d);
  const inside = (text: string, at: XY, side: "above" | "below" | "center") => {
    const box = labelBoxAt(at, side, labelWidth(text, font), font);
    return px >= box.x && px <= box.x + box.w && py >= box.y && py <= box.y + box.h;
  };
  return scene.connectors.some((item) => item.text !== undefined && inside(item.text, midpoint(item), "center")) ||
    scene.labels.some((label) => inside(label.text, label.at, labelSide(label)));
}

function createPattern(tool: PatternTool): DrawingToolPlugin {
  const { minPoints, maxPoints } = getDrawingToolManifestEntry(tool);
  return {
    tool,
    minPoints,
    maxPoints,
    // Every leg, connector and fill shows as soon as its points exist.
    previewPoints: 2,
    previewHidesLiveHandle: true,
    hoverHandles: true,
    render: paintPattern,
    renderHoverOverlay(g, d, proj) {
      const scene = patternScene(d, proj.toX, proj.toY);
      const start = scene.labels[0];
      if (start && patternSpec(tool).kind === "wave") {
        const style = elliottLabelStyle(d);
        setLabelFont(g, { size: style.fontSize, bold: style.bold });
        paintWaveLabel(g, start.text, start.at, start.above, style, d.color);
      }
      handles(g, scene.points);
    },
    hitTest(d, px, py, toX, toY) {
      const scene = patternScene(d, toX, toY);
      // Fills are not clickable (TradingView): the chart pans under them.
      return [
        ...anchorHits(d, [...scene.projected], px, py),
        ...(labelHit(d, scene, px, py) ? [{ drawing: d, target: "body" as const, distance: 0 }] : []),
        ...(wavePathHidden(d) ? [] : segmentBodyHits(d, [...scene.points], px, py, false, TOL)),
        ...scene.connectors.flatMap((connector) =>
          finiteSegmentBodyHits(d, connectorSegment(connector, (segment) => raySegment(segment)), px, py)),
      ];
    },
    getAnchors: (d, toX, toY) => anchorsFromProjected(projectPoints(d.points, toX, toY)),
    movePoints: defaultMovePoints,
    boundingBox(d, toX, toY) {
      const scene = patternScene(d, toX, toY);
      if (scene.connectors.some(({ openA, openB }) => openA || openB)) return fullViewportBounds();
      if (patternSpec(tool).kind === "wave") {
        return boundsFromPoints([...scene.points], waveLabelReach(elliottLabelStyle(d)) + d.lineWidth);
      }
      const font = labelFont(d);
      const texts = [...scene.labels, ...scene.connectors].map(({ text }) => labelWidth(text ?? "", font));
      return boundsFromPoints(
        [...scene.points, ...scene.connectors.flatMap(({ a, b }) => [a, b])],
        Math.max(labelBoxReach(font), Math.max(0, ...texts) / 2 + font.size) + d.lineWidth,
      );
    },
  };
}

for (const tool of Object.keys(PATTERN_SPECS) as PatternTool[]) registerTool(createPattern(tool));
