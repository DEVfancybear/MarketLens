/** Pitchfan and Gann Fan (hidden from the palette; kept for saved drawings). */
import { resolveGannConfig, type Drawing, type DrawingTool } from "../../../../../types";
import { DEFAULT_FIB_LEVELS } from "../../../../../types/drawing";
import type { Projector } from "../../drawingRenderer";
import type { HitResult, HitTestProjector } from "../../hittest/HitTestEngine";
import {
  TOL,
  defaultMovePoints,
  distToSegment,
  registerTool,
  type DrawingToolPlugin,
} from "../ToolRegistry";
import { applyStyle, canvasFont, handle, line } from "./shared";
import {
  fullViewportBounds,
  projectPoint,
  rayRenderSegment,
  raySegment,
  type Segment,
} from "./lineGeometry";
import { projectGannFan } from "./gannGeometry";
import { paneBottom, paneRight } from "./axisLabels";

const CORE_FIB = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1] as const;

function bodyHits(d: Drawing, segments: Segment[], px: number, py: number): HitResult[] {
  const distance = Math.min(...segments.map((segment) => distToSegment(px, py, segment.a.x, segment.a.y, segment.b.x, segment.b.y)));
  return distance < TOL ? [{ drawing: d, target: "body", distance }] : [];
}

function renderSegments(g: CanvasRenderingContext2D, d: Drawing, segments: Array<{ segment: Segment; color: string; label?: string }>) {
  g.font = canvasFont(d.fontSize ?? 10, { weight: 500 });
  for (const item of segments) {
    g.strokeStyle = d.fibUseOneColor ? d.fibLevelLineColor || d.color : item.color;
    g.lineWidth = d.fibLevelLineWidth ?? d.lineWidth;
    applyStyle(g, d.fibLevelLineStyle ?? d.lineStyle ?? "solid");
    line(g, item.segment.a.x, item.segment.a.y, item.segment.b.x, item.segment.b.y);
    if (item.label && d.fibShowLevels !== false) {
      g.fillStyle = g.strokeStyle;
      g.fillText(item.label, item.segment.a.x + 5, item.segment.a.y - 4);
    }
  }
}

function fanSegments(d: Drawing, toX: HitTestProjector, toY: HitTestProjector, kind: "gann" | "pitch"): Array<{ segment: Segment; color: string; label: string }> {
  if (kind === "gann") {
    const geometry = projectGannFan(d, toX, toY);
    return geometry?.strokes.map((item) => ({
      segment: item.segment,
      color: item.color ?? d.color,
      label: item.label ?? "",
    })) ?? [];
  }
  if (kind === "pitch") {
    const [a,b,c]=d.points.map((point)=>projectPoint(point,toX,toY)); if(!a||!b||!c)return[];
    return CORE_FIB.map((ratio,index)=>{const target={x:b.x+(c.x-b.x)*ratio,y:b.y+(c.y-b.y)*ratio};return{segment:{a,b:target},color:DEFAULT_FIB_LEVELS[index]?.color||d.color,label:String(ratio)};});
  }
  return [];
}

function renderGannFan(
  g: CanvasRenderingContext2D,
  d: Drawing,
  proj: Projector,
): void {
  const geometry = projectGannFan(d, proj.toX, proj.toY);
  if (!geometry) return;
  const config = resolveGannConfig(d.gann, "fan");
  const rendered = geometry.strokes.map((item) => ({
    ...item,
    rendered: rayRenderSegment(item.segment, proj),
  }));
  if (config.background && rendered.length > 1) {
    g.globalAlpha = d.opacity ?? 0.08;
    for (let index = 0; index < rendered.length - 1; index++) {
      const current = rendered[index];
      const next = rendered[index + 1];
      g.fillStyle = config.useOneColor
        ? d.color
        : current.color ?? d.color;
      g.beginPath();
      g.moveTo(geometry.origin.x, geometry.origin.y);
      g.lineTo(current.rendered.b.x, current.rendered.b.y);
      g.lineTo(next.rendered.b.x, next.rendered.b.y);
      g.closePath();
      g.fill();
    }
  }
  g.font = canvasFont(d.fontSize ?? 10, { weight: 500 });
  for (const item of rendered) {
    g.globalAlpha = item.opacity ?? 1;
    g.strokeStyle = config.useOneColor ? d.color : item.color ?? d.color;
    g.fillStyle = g.strokeStyle;
    g.lineWidth = item.lineWidth ?? d.lineWidth;
    applyStyle(g, item.lineStyle ?? d.lineStyle ?? "solid");
    line(g, item.rendered.a.x, item.rendered.a.y, item.rendered.b.x, item.rendered.b.y);
    if (config.labels && item.label) {
      const x = Math.max(4, Math.min(paneRight(proj) - 36, item.segment.b.x + 4));
      const y = Math.max(12, Math.min(paneBottom(proj) - 4, item.segment.b.y - 4));
      g.fillText(item.label, x, y);
    }
  }
  g.globalAlpha = 1;
}

function createFan(tool: DrawingTool, kind: "gann" | "pitch"): DrawingToolPlugin {
  const points=kind==="pitch"?3:2;
  return {tool,minPoints:points,maxPoints:points===3?3:undefined,
    render(g,d,proj,selected){g.save();if(kind==="gann")renderGannFan(g,d,proj);else{const source=fanSegments(d,proj.toX,proj.toY,kind);const rendered=source.map((item)=>({...item,segment:rayRenderSegment(item.segment,proj)}));renderSegments(g,d,rendered);}if(selected)d.points.slice(0,points).forEach((point)=>{const p=projectPoint(point,proj.toX,proj.toY);if(p)handle(g,p.x,p.y,d.color);});g.restore();},
    hitTest(d,px,py,toX,toY){const anchors=d.points.slice(0,points).flatMap((point,index)=>{const p=projectPoint(point,toX,toY);if(!p)return[];const distance=Math.hypot(px-p.x,py-p.y);return distance<=24?[{drawing:d,target:(index===0?"p1":index===1?"p2":"p3") as HitResult["target"],anchorIndex:index,distance}]:[];});return[...anchors,...bodyHits(d,fanSegments(d,toX,toY,kind).map((item)=>raySegment(item.segment)),px,py)];},
    movePoints:defaultMovePoints,boundingBox(){return fullViewportBounds();},
  };
}

registerTool(createFan("gannFan","gann"));
registerTool(createFan("pitchfan","pitch"));
