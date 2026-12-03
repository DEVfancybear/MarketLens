/** Phase 8 Wave D projection and safe rich-content tools. */
import type { Drawing } from "@/types";
import type { HitResult, HitTestProjector } from "../../hittest/HitTestEngine";
import { HANDLE_RADIUS, TOL, defaultMovePoints, distToSegment, registerTool, type DrawingToolPlugin } from "../ToolRegistry";
import { resolveDrawingProperty } from "../../../../../types/drawingToolManifest";
import { canvasFont, handle } from "./shared";
import type { Anchor } from "../ToolRegistry";
import {
  BOX_CORNER_HANDLE_IDS,
  boxSelectionAnchorHits,
  boxSelectionAnchors,
  moveBoxSelectionAnchor,
} from "../boxSelectionHandles";

type XY={x:number;y:number};
function projected(d:Drawing,toX:HitTestProjector,toY:HitTestProjector){return d.points.flatMap(p=>{const x=toX(p.time),y=toY(p.price);return x==null||y==null?[]:[{x,y}];});}
function bounds(points:readonly XY[]){if(!points.length)return null;const minX=Math.min(...points.map(p=>p.x)),maxX=Math.max(...points.map(p=>p.x)),minY=Math.min(...points.map(p=>p.y)),maxY=Math.max(...points.map(p=>p.y));return{x:minX-TOL,y:minY-TOL,w:maxX-minX+TOL*2,h:maxY-minY+TOL*2};}
function inside(d:Drawing,px:number,py:number,points:readonly XY[]):HitResult[]{const b=bounds(points);return b&&px>=b.x&&px<=b.x+b.w&&py>=b.y&&py<=b.y+b.h?[{drawing:d,target:"body",distance:1}]:[];}
function selectedHandles(g:CanvasRenderingContext2D,d:Drawing,p:readonly XY[],selected:boolean){if(selected)p.forEach(a=>handle(g,a.x,a.y,d.color));}
const targetFor=(index:number):HitResult["target"]=>index===0?"p1":index===1?"p2":index===2?"p3":index===3?"p4":index===4?"p5":"body";
function richAnchors(d:Drawing,toX:HitTestProjector,toY:HitTestProjector):Anchor[]{return d.points.map((point,index)=>({index,x:toX(point.time),y:toY(point.price),target:targetFor(index)}));}
function richAnchorHits(d:Drawing,px:number,py:number,toX:HitTestProjector,toY:HitTestProjector):HitResult[]{return richAnchors(d,toX,toY).flatMap(anchor=>{if(anchor.x==null||anchor.y==null)return[];const distance=Math.hypot(px-anchor.x,py-anchor.y);return distance<=24?[{drawing:d,target:anchor.target,anchorIndex:anchor.index,distance}]:[];});}

type ProjectedShape<T> = {
  anchors: readonly (XY | null)[];
  body: T | null;
};

type SectorBody = {
  center: XY;
  radius: number;
  startAngle: number;
  endAngle: number;
  counterclockwise: boolean;
  extrema: readonly XY[];
};

const TAU = Math.PI * 2;
const CARDINAL_ANGLES = [0, Math.PI / 2, Math.PI, Math.PI * 1.5] as const;

function projectShapeAnchors(
  d: Drawing,
  toX: HitTestProjector,
  toY: HitTestProjector,
): readonly (XY | null)[] {
  return d.points.map((point) => {
    const x = toX(point.time);
    const y = toY(point.price);
    return x == null || y == null ? null : { x, y };
  });
}

function shapeAnchors(points: readonly (XY | null)[]): Anchor[] {
  return points.map((point, index) => ({
    index,
    x: point?.x ?? null,
    y: point?.y ?? null,
    target: targetFor(index),
  }));
}

function shapeAnchorHits(
  d: Drawing,
  px: number,
  py: number,
  points: readonly (XY | null)[],
): HitResult[] {
  return shapeAnchors(points).flatMap((anchor) => {
    if (anchor.x == null || anchor.y == null) return [];
    const distance = Math.hypot(px - anchor.x, py - anchor.y);
    return distance <= HANDLE_RADIUS
      ? [{ drawing: d, target: anchor.target, anchorIndex: anchor.index, distance }]
      : [];
  });
}

function nonNullPoints(points: readonly (XY | null)[]): XY[] {
  return points.filter((point): point is XY => point != null);
}

function normalizePositive(angle: number): number {
  return ((angle % TAU) + TAU) % TAU;
}

function angleIsOnSweep(angle: number, start: number, sweep: number): boolean {
  if (Math.abs(sweep) >= TAU - 1e-8) return true;
  return sweep >= 0
    ? normalizePositive(angle - start) <= sweep + 1e-8
    : normalizePositive(start - angle) <= -sweep + 1e-8;
}

function circlePoint(center: XY, radius: number, angle: number): XY {
  return {
    x: center.x + Math.cos(angle) * radius,
    y: center.y + Math.sin(angle) * radius,
  };
}

function projectSectorGeometry(
  d: Drawing,
  toX: HitTestProjector,
  toY: HitTestProjector,
): ProjectedShape<SectorBody> {
  const anchors = projectShapeAnchors(d, toX, toY);
  const center = anchors[0];
  const radiusAnchor = anchors[1];
  const angleAnchor = anchors[2];
  if (!center || !radiusAnchor || !angleAnchor) return { anchors, body: null };

  const radius = Math.hypot(radiusAnchor.x - center.x, radiusAnchor.y - center.y);
  const startAngle = Math.atan2(radiusAnchor.y - center.y, radiusAnchor.x - center.x);
  const endAngle = Math.atan2(angleAnchor.y - center.y, angleAnchor.x - center.x);
  const sweep = endAngle - startAngle;
  const extrema = [
    center,
    circlePoint(center, radius, startAngle),
    circlePoint(center, radius, endAngle),
    ...CARDINAL_ANGLES.filter((angle) => angleIsOnSweep(angle, startAngle, sweep))
      .map((angle) => circlePoint(center, radius, angle)),
  ];
  // TradingView keeps the third point on the circle: only its direction counts.
  return {
    anchors: [center, radiusAnchor, circlePoint(center, radius, endAngle)],
    body: {
      center,
      radius,
      startAngle,
      endAngle,
      counterclockwise: sweep < 0,
      extrema,
    },
  };
}

function sectorBodyHits(
  d: Drawing,
  px: number,
  py: number,
  body: SectorBody | null,
): HitResult[] {
  if (!body) return [];
  const dx = px - body.center.x;
  const dy = py - body.center.y;
  const radialDistance = Math.hypot(dx, dy);
  const sweep = body.endAngle - body.startAngle;
  const angleInSector = radialDistance < 1e-8
    || angleIsOnSweep(Math.atan2(dy, dx), body.startAngle, sweep);
  const insideSector =
    d.fillColor !== "transparent" &&
    (d.opacity ?? 0.15) > 0 &&
    radialDistance <= body.radius &&
    angleInSector;
  const start = circlePoint(body.center, body.radius, body.startAngle);
  const end = circlePoint(body.center, body.radius, body.endAngle);
  const edgeDistance = Math.min(
    distToSegment(px, py, body.center.x, body.center.y, start.x, start.y),
    distToSegment(px, py, body.center.x, body.center.y, end.x, end.y),
    angleInSector ? Math.abs(radialDistance - body.radius) : Number.POSITIVE_INFINITY,
  );
  return insideSector || edgeDistance < TOL
    ? [{ drawing: d, target: "body", distance: insideSector ? 0 : edgeDistance }]
    : [];
}

/**
 * Sector (TradingView "projection", measured 2026-12-03): centre A, radius
 * |AB|, swept to the direction of C. The fill is a gradient from the first
 * background colour at the A-B edge to the second at the A-C edge; the border
 * (arc and both radii) uses the line colour.
 */
function sectorFill(g: CanvasRenderingContext2D, d: Drawing, body: SectorBody): string | CanvasGradient {
  const first = resolveDrawingProperty(d, "fillColor") ?? d.color;
  const second = resolveDrawingProperty(d, "fillColor2") ?? first;
  if (first === second) return first;
  const sweep = Math.abs(body.endAngle - body.startAngle);
  if (typeof g.createConicGradient === "function" && sweep > 1e-6) {
    // Conic gradients run clockwise on screen, like arc() with increasing angles.
    const from = body.counterclockwise ? body.endAngle : body.startAngle;
    const gradient = g.createConicGradient(from, body.center.x, body.center.y);
    const end = Math.min(1, sweep / TAU);
    gradient.addColorStop(0, body.counterclockwise ? second : first);
    gradient.addColorStop(end, body.counterclockwise ? first : second);
    if (end < 1) gradient.addColorStop(1, body.counterclockwise ? first : second);
    return gradient;
  }
  const start = circlePoint(body.center, body.radius, body.startAngle);
  const stop = circlePoint(body.center, body.radius, body.endAngle);
  const gradient = g.createLinearGradient(start.x, start.y, stop.x, stop.y);
  gradient.addColorStop(0, first);
  gradient.addColorStop(1, second);
  return gradient;
}

const sector: DrawingToolPlugin = {
  tool: "sector",
  minPoints: 3,
  maxPoints: 3,
  render(g, d, proj, selected) {
    const geometry = projectSectorGeometry(d, proj.toX, proj.toY);
    const body = geometry.body;
    if (!body) return;
    const color = resolveDrawingProperty(d, "color") ?? d.color;
    g.save();
    g.setLineDash([]);
    g.beginPath();
    g.moveTo(body.center.x, body.center.y);
    g.arc(body.center.x, body.center.y, body.radius, body.startAngle, body.endAngle, body.counterclockwise);
    g.closePath();
    if (d.fillColor !== "transparent") {
      g.fillStyle = sectorFill(g, d, body);
      g.globalAlpha = resolveDrawingProperty(d, "opacity") ?? 0.2;
      g.fill();
      g.globalAlpha = 1;
    }
    g.strokeStyle = color;
    g.lineWidth = resolveDrawingProperty(d, "lineWidth") ?? d.lineWidth;
    g.stroke();
    if (selected) nonNullPoints(geometry.anchors).forEach((anchor) => handle(g, anchor.x, anchor.y, color));
    g.restore();
  },
  hitTest(d, px, py, toX, toY) {
    const geometry = projectSectorGeometry(d, toX, toY);
    return [...shapeAnchorHits(d, px, py, geometry.anchors), ...sectorBodyHits(d, px, py, geometry.body)];
  },
  getAnchors(d, toX, toY) {
    return shapeAnchors(projectSectorGeometry(d, toX, toY).anchors);
  },
  movePoints: defaultMovePoints,
  boundingBox(d, toX, toY) {
    const geometry = projectSectorGeometry(d, toX, toY);
    return bounds([...(geometry.body?.extrema ?? []), ...nonNullPoints(geometry.anchors)]);
  },
};

function rectTool(tool: "table" | "image"): DrawingToolPlugin {
  const cornerAnchors = (
    drawing: Drawing,
    toX: HitTestProjector,
    toY: HitTestProjector,
  ) => boxSelectionAnchors(drawing, toX, toY)
    .filter((anchor) => BOX_CORNER_HANDLE_IDS.has(anchor.index));

  return {
    tool,
    minPoints: 2,
    render(g, d, proj, selected) {
      const p = projected(d, proj.toX, proj.toY);
      if (p.length < 2) return;
      const x = Math.min(p[0].x, p[1].x);
      const y = Math.min(p[0].y, p[1].y);
      const w = Math.abs(p[1].x - p[0].x);
      const h = Math.abs(p[1].y - p[0].y);
      g.save();
      g.fillStyle = d.fillColor || "#131722";
      g.globalAlpha = d.opacity ?? .92;
      g.fillRect(x, y, w, h);
      g.globalAlpha = 1;
      g.strokeStyle = d.color;
      g.lineWidth = d.lineWidth;
      g.strokeRect(x, y, w, h);
      g.font = canvasFont(d.fontSize ?? 12);
      g.fillStyle = d.textColor || d.color;
      if (tool === "table") {
        const cells = d.content?.kind === "table" && d.content.cells?.length
          ? d.content.cells
          : [["Header", "Value"], ["Row", "—"]];
        const rows = cells.length;
        const cols = Math.max(1, ...cells.map((row) => row.length));
        for (let row = 1; row < rows; row++) {
          const yy = y + h * row / rows;
          g.beginPath();
          g.moveTo(x, yy);
          g.lineTo(x + w, yy);
          g.stroke();
        }
        for (let col = 1; col < cols; col++) {
          const xx = x + w * col / cols;
          g.beginPath();
          g.moveTo(xx, y);
          g.lineTo(xx, y + h);
          g.stroke();
        }
        g.textAlign = "center";
        g.textBaseline = "middle";
        cells.forEach((row, ri) => row.forEach((cell, ci) =>
          g.fillText(
            cell,
            x + w * (ci + .5) / cols,
            y + h * (ri + .5) / rows,
            Math.max(1, w / cols - 8),
          )
        ));
      } else {
        const alt = d.content?.kind === "image"
          ? (d.content.alt || "Image")
          : "Image";
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText(`▧ ${alt}`, x + w / 2, y + h / 2, Math.max(1, w - 12));
      }
      if (selected) {
        cornerAnchors(d, proj.toX, proj.toY).forEach((anchor) => {
          if (anchor.x != null && anchor.y != null) {
            handle(g, anchor.x, anchor.y, d.color);
          }
        });
      }
      g.restore();
    },
    hitTest(d, px, py, toX, toY) {
      return [
        ...boxSelectionAnchorHits(
          d,
          px,
          py,
          toX,
          toY,
          BOX_CORNER_HANDLE_IDS,
        ),
        ...inside(d, px, py, projected(d, toX, toY)),
      ];
    },
    getAnchors: cornerAnchors,
    moveAnchor: moveBoxSelectionAnchor,
    movePoints: defaultMovePoints,
    boundingBox(d, toX, toY) {
      return bounds(projected(d, toX, toY));
    },
  };
}

function socialCardGeometry(d:Drawing,toX:HitTestProjector,toY:HitTestProjector){const anchor=projected(d,toX,toY)[0];if(!anchor)return null;const text=(d.text||d.content?.alt||"Paste an X post or TradingView idea URL").slice(0,160),w=Math.min(340,Math.max(180,text.length*6+28)),h=62;return{anchor,text,box:{x:anchor.x+8,y:anchor.y-h/2,w,h}};}
const social:DrawingToolPlugin={tool:"socialEmbed",minPoints:1,render(g,d,proj,selected){const geometry=socialCardGeometry(d,proj.toX,proj.toY);if(!geometry)return;const {anchor,text,box}=geometry;g.save();g.fillStyle=d.fillColor||"#131722";g.globalAlpha=d.opacity??.95;g.fillRect(box.x,box.y,box.w,box.h);g.globalAlpha=1;g.strokeStyle=d.color;g.strokeRect(box.x,box.y,box.w,box.h);g.font=canvasFont(d.fontSize??12);g.fillStyle=d.textColor||"#fff";g.textAlign="left";g.textBaseline="middle";g.fillText("X / TradingView",anchor.x+20,anchor.y-14,box.w-24);g.fillText(text,anchor.x+20,anchor.y+12,box.w-24);selectedHandles(g,d,[anchor],selected);g.restore();},hitTest(d,px,py,toX,toY){const geometry=socialCardGeometry(d,toX,toY),body=geometry&&px>=geometry.box.x-TOL&&px<=geometry.box.x+geometry.box.w+TOL&&py>=geometry.box.y-TOL&&py<=geometry.box.y+geometry.box.h+TOL?[{drawing:d,target:"body" as const,distance:1}]:[];return[...richAnchorHits(d,px,py,toX,toY),...body];},movePoints:defaultMovePoints,boundingBox(d,toX,toY){const geometry=socialCardGeometry(d,toX,toY);if(!geometry)return null;const left=Math.min(geometry.anchor.x,geometry.box.x)-TOL,right=Math.max(geometry.anchor.x,geometry.box.x+geometry.box.w)+TOL,top=Math.min(geometry.anchor.y,geometry.box.y)-TOL,bottom=Math.max(geometry.anchor.y,geometry.box.y+geometry.box.h)+TOL;return{x:left,y:top,w:right-left,h:bottom-top};}};

registerTool(sector);registerTool(rectTool("table"));registerTool(rectTool("image"));registerTool(social);
