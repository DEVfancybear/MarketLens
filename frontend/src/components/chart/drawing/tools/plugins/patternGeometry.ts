/**
 * Geometry shared by every chart pattern and Elliott wave. A tool is one row
 * of `PATTERN_SPECS` (labels, dotted connectors with their ratio, fills); the
 * renderer, hit test and culling box all read the scene built from that row,
 * so none of them knows a tool id.
 *
 * Every rule was read from TradingView's canvas calls (charting library with
 * its factory defaults, 2026-12-22).
 */
import type { Drawing, DrawingTool, Point } from "@/types";
import { DEFAULT_ELLIOTT_DEGREE, isElliottDegree } from "../../../../../types/patternTools";
import { resolveDrawingProperty } from "../../../../../types/drawingToolManifest";
import type { HitTestProjector } from "../../hittest/HitTestEngine";
import { oncePerFrame } from "../../renderer/frameGeometry";
import { projectPoints, type XY } from "./shapeGeometry";

/** A leg of the pattern, as two point indexes. */
type Leg = readonly [number, number];

/** Dotted line between two points, optionally labelled with leg / base. */
interface ConnectorSpec {
  readonly from: number;
  readonly to: number;
  readonly ratio?: { readonly leg: Leg; readonly base: Leg };
}

interface BoxPatternSpec {
  readonly kind: "box";
  /** Boxed name per point; "" draws none. */
  readonly labels: readonly string[];
  readonly connectors?: readonly ConnectorSpec[];
  /** Harmonic patterns keep 1 px connectors; the others follow the border width. */
  readonly hairConnectors?: boolean;
  readonly ratioDecimals?: number;
  /** Filled polygons, as point indexes. */
  readonly fills?: readonly (readonly number[])[];
  /** Lines and fills that need more than the points themselves. */
  readonly construct?: (points: readonly XY[]) => PatternConstruction;
}

interface WavePatternSpec {
  readonly kind: "wave";
  /** Wave names after the starting point. */
  readonly names: readonly string[];
  readonly numerals: "digits" | "letters";
}

export type PatternSpec = BoxPatternSpec | WavePatternSpec;

/** A dotted line; an open end runs on to the pane edge. */
export interface PatternConnector {
  readonly a: XY;
  readonly b: XY;
  readonly openA?: boolean;
  readonly openB?: boolean;
  readonly text?: string;
}

interface PatternConstruction {
  readonly connectors: readonly PatternConnector[];
  readonly fills: readonly (readonly XY[])[];
}

export interface PatternPointLabel {
  readonly index: number;
  readonly text: string;
  readonly at: XY;
  readonly above: boolean;
}

export interface PatternScene {
  /** One entry per stored point; null while it cannot be projected. */
  readonly projected: readonly (XY | null)[];
  /** The points on screen, or empty when one of them cannot be projected. */
  readonly points: readonly XY[];
  readonly connectors: readonly PatternConnector[];
  readonly fills: readonly (readonly XY[])[];
  readonly labels: readonly PatternPointLabel[];
}

const ratio = (from: number, to: number, leg: Leg, base: Leg): ConnectorSpec =>
  ({ from, to, ratio: { leg, base } });

export const PATTERN_SPECS = {
  xabcdPattern: {
    kind: "box",
    labels: ["X", "A", "B", "C", "D"],
    connectors: [
      ratio(0, 2, [1, 2], [0, 1]),
      ratio(1, 3, [2, 3], [1, 2]),
      ratio(2, 4, [3, 4], [2, 3]),
      ratio(0, 4, [1, 4], [0, 1]),
    ],
    hairConnectors: true,
    fills: [[0, 1, 2], [2, 3, 4]],
  },
  // XABCD's picture; A-C and X-D are measured from X instead of from B and A.
  cypherPattern: {
    kind: "box",
    labels: ["X", "A", "B", "C", "D"],
    connectors: [
      ratio(0, 2, [1, 2], [0, 1]),
      ratio(1, 3, [0, 3], [0, 1]),
      ratio(2, 4, [3, 4], [2, 3]),
      ratio(0, 4, [3, 4], [0, 3]),
    ],
    hairConnectors: true,
    fills: [[0, 1, 2], [2, 3, 4]],
  },
  abcdPattern: {
    kind: "box",
    labels: ["A", "B", "C", "D"],
    connectors: [ratio(0, 2, [1, 2], [0, 1]), ratio(1, 3, [2, 3], [1, 2])],
  },
  threeDrivesPattern: {
    kind: "box",
    labels: [],
    connectors: [ratio(1, 3, [2, 3], [1, 2]), ratio(3, 5, [4, 5], [3, 4])],
    ratioDecimals: 2,
  },
  headShouldersPattern: {
    kind: "box",
    labels: ["", "Left Shoulder", "", "Head", "", "Right Shoulder", ""],
    construct: headAndShoulders,
  },
  trianglePattern: {
    kind: "box",
    labels: ["A", "B", "C", "D"],
    construct: convergingTriangle,
  },
  elliottImpulse: { kind: "wave", names: ["1", "2", "3", "4", "5"], numerals: "digits" },
  elliottCorrection: { kind: "wave", names: ["A", "B", "C"], numerals: "letters" },
  elliottTriangle: { kind: "wave", names: ["A", "B", "C", "D", "E"], numerals: "letters" },
  elliottDoubleCombo: { kind: "wave", names: ["W", "X", "Y"], numerals: "letters" },
  elliottTripleCombo: { kind: "wave", names: ["W", "X", "Y", "X", "Z"], numerals: "letters" },
} as const satisfies Partial<Record<DrawingTool, PatternSpec>>;

export type PatternTool = keyof typeof PATTERN_SPECS;

export function patternSpec(tool: DrawingTool): PatternSpec {
  return PATTERN_SPECS[tool as PatternTool];
}

/** Where the infinite lines a-b and c-d meet; null when they are parallel. */
export function lineCrossing(a: XY, b: XY, c: XY, d: XY): XY | null {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const cdx = d.x - c.x;
  const cdy = d.y - c.y;
  const cross = abx * cdy - aby * cdx;
  if (Math.abs(cross) < 1e-9) return null;
  const t = ((c.x - a.x) * cdy - (c.y - a.y) * cdx) / cross;
  return { x: a.x + abx * t, y: a.y + aby * t };
}

/** Where the leg from-to is cut by the line a-b; null when the cut is off the leg. */
function legCrossing(from: XY | undefined, to: XY | undefined, a: XY, b: XY): XY | null {
  if (!from || !to) return null;
  const cut = lineCrossing(from, to, a, b);
  if (!cut) return null;
  const along = (cut.x - from.x) * (to.x - from.x) + (cut.y - from.y) * (to.y - from.y);
  const length = (to.x - from.x) ** 2 + (to.y - from.y) ** 2;
  return along >= 0 && along <= length ? cut : null;
}

/**
 * Neckline through the two troughs, cut by the outer legs. A side whose leg
 * the neckline misses (or that is not placed yet) runs to the pane edge and
 * its shoulder has no fill.
 */
function headAndShoulders(points: readonly XY[]): PatternConstruction {
  const [start, left, trough1, head, trough2, right, end] = points;
  if (!trough2) return { connectors: [], fills: [] };
  const leftCut = legCrossing(start, left, trough1, trough2);
  const rightCut = legCrossing(right, end, trough1, trough2);
  return {
    connectors: [{
      a: leftCut ?? trough1,
      b: rightCut ?? trough2,
      openA: !leftCut,
      openB: !rightCut,
    }],
    fills: [
      [trough1, head, trough2],
      ...(leftCut ? [[leftCut, left, trough1]] : []),
      ...(rightCut ? [[trough2, right, rightCut]] : []),
    ],
  };
}

/**
 * The lines A-C and B-D up to where they meet, closed by a vertical edge at
 * the point farthest from that apex. TradingView draws nothing at all for
 * exactly parallel lines; here the legs and labels stay (deliberate).
 */
function convergingTriangle(points: readonly XY[]): PatternConstruction {
  const [a, b, c, d] = points;
  const apex = d ? lineCrossing(a, c, b, d) : null;
  if (!apex || a.x === c.x || b.x === d.x) return { connectors: [], fills: [] };
  const xs = points.map((point) => point.x);
  const left = Math.min(...xs);
  const right = Math.max(...xs);
  const edge = apex.x >= (left + right) / 2 ? left : right;
  const onEdge = (from: XY, to: XY): XY =>
    ({ x: edge, y: from.y + ((edge - from.x) / (to.x - from.x)) * (to.y - from.y) });
  const first = onEdge(a, c);
  const second = onEdge(b, d);
  return {
    connectors: [{ a: first, b: second }, { a: second, b: apex }, { a: apex, b: first }],
    fills: [[first, second, apex]],
  };
}

/** Ratio text with TradingView's trailing zeros removed ("1", "0.5", "1.38"). */
export function formatPatternRatio(value: number, decimals: number): string {
  return String(Number(value.toFixed(decimals)));
}

function ratioText(points: readonly Point[], spec: ConnectorSpec, decimals: number): string | undefined {
  if (!spec.ratio) return undefined;
  const length = ([from, to]: Leg) => Math.abs(points[to].price - points[from].price);
  const value = length(spec.ratio.leg) / length(spec.ratio.base);
  // A flat base leg: TradingView prints "NaN"; no label here (deliberate).
  return Number.isFinite(value) ? formatPatternRatio(value, decimals) : undefined;
}

/** Boxed names sit outside the turn: above a rising leg's end, below a falling one's. */
function boxLabelAbove(points: readonly XY[], index: number): boolean {
  return points[index].y < points[index === 0 ? 1 : index - 1].y;
}

/**
 * Wave labels alternate: the first leg decides for the whole wave, whatever
 * the later points do.
 */
function waveLabelAbove(points: readonly XY[], index: number): boolean {
  const [start, first, second] = points;
  if (index % 2 === 1) return second ? first.y <= second.y : first.y <= start.y;
  return second ? second.y <= first.y : start.y <= first.y;
}

const ROMAN = ["", "I", "II", "III", "IV", "V"];

export interface ElliottLabelStyle {
  readonly decoration: "circle" | "brackets" | "plain";
  readonly fontSize: number;
  readonly bold: boolean;
  /** Radius of the circle; the label keeps this distance without one too. */
  readonly radius: number;
  readonly tier: number;
}

const ELLIOTT_TIERS = [
  { fontSize: 24, bold: true, radius: 18 },
  { fontSize: 20, bold: false, radius: 14 },
  { fontSize: 18, bold: false, radius: 11 },
  { fontSize: 16, bold: false, radius: 11 },
  { fontSize: 11, bold: true, radius: 7 },
] as const;
const ELLIOTT_DECORATIONS = ["circle", "brackets", "plain"] as const;

export function elliottLabelStyle(drawing: Drawing): ElliottLabelStyle {
  const stored = resolveDrawingProperty(drawing, "elliottDegree");
  const degree = isElliottDegree(stored) ? stored : DEFAULT_ELLIOTT_DEGREE;
  const tier = Math.floor(degree / 3);
  return { ...ELLIOTT_TIERS[tier], tier, decoration: ELLIOTT_DECORATIONS[degree % 3] };
}

/** Numbers are roman in the odd tiers; upper and lower case alternate per tier. */
export function elliottLabelText(
  name: string,
  numerals: WavePatternSpec["numerals"],
  { tier, decoration }: Pick<ElliottLabelStyle, "tier" | "decoration">,
): string {
  let text = name;
  if (numerals === "letters") text = tier % 2 === 0 ? name.toUpperCase() : name.toLowerCase();
  else if (tier % 2 === 1) {
    const roman = ROMAN[Number(name)] || name;
    text = tier === 1 ? roman : roman.toLowerCase();
  }
  return decoration === "brackets" ? `(${text})` : text;
}

function pointLabels(drawing: Drawing, spec: PatternSpec, points: readonly XY[]): PatternPointLabel[] {
  if (points.length < 2) return [];
  if (spec.kind === "box") {
    return points.flatMap((at, index) => {
      const text = spec.labels[index];
      return text ? [{ index, text, at, above: boxLabelAbove(points, index) }] : [];
    });
  }
  const style = elliottLabelStyle(drawing);
  return points.map((at, index) => ({
    index,
    text: elliottLabelText(index === 0 ? "0" : spec.names[index - 1], spec.numerals, style),
    at,
    above: waveLabelAbove(points, index),
  }));
}

const EMPTY = Object.freeze([]);

/**
 * Everything a pattern draws, from the points placed so far: a creation
 * preview gains each connector and fill as soon as its points exist.
 */
export function buildPatternScene(
  drawing: Drawing,
  toX: HitTestProjector,
  toY: HitTestProjector,
): PatternScene {
  const spec = patternSpec(drawing.tool);
  const projected = projectPoints(drawing.points, toX, toY);
  const points = projected.filter((point): point is XY => point !== null);
  if (points.length < projected.length) {
    return { projected, points: EMPTY, connectors: EMPTY, fills: EMPTY, labels: EMPTY };
  }
  const labels = pointLabels(drawing, spec, points);
  if (spec.kind === "wave") return { projected, points, connectors: EMPTY, fills: EMPTY, labels };

  const placed = (...indexes: number[]) => indexes.every((index) => index < points.length);
  const construction = spec.construct?.(points);
  return {
    projected,
    points,
    labels,
    connectors: [
      ...(spec.connectors ?? []).filter(({ from, to }) => placed(from, to)).map((item) => ({
        a: points[item.from],
        b: points[item.to],
        text: ratioText(drawing.points, item, spec.ratioDecimals ?? 3),
      })),
      ...(construction?.connectors ?? []),
    ],
    fills: [
      ...(spec.fills ?? []).filter((indexes) => placed(...indexes))
        .map((indexes) => indexes.map((index) => points[index])),
      ...(construction?.fills ?? []),
    ],
  };
}

/** One scene per drawing and paint (culling box, body and hover share it). */
export const patternScene = oncePerFrame(buildPatternScene);
