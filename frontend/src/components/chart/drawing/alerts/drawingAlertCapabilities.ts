import type {
  ChannelAlertOperator,
  Drawing,
  DynamicLineDomain,
  DynamicLineTarget,
  Point,
  TechnicalAlertTarget,
} from "../../../../types";
import {
  getDrawingToolManifestEntry,
  resolveDrawingProperty,
} from "../../../../types/drawingToolManifest";
import { targetAt } from "../../../../services/dynamicAlertTargets";
import {
  fibLevelPrice,
  resolvedFibLevels,
} from "../tools/plugins/fibGeometry";
import {
  channelDataLine,
  fibChannelDataLine,
  type ChannelDataLine,
} from "../tools/plugins/channelDataGeometry";

export interface DrawingAlertTarget {
  id: string;
  label: string;
  price: number;
  technicalTarget?: TechnicalAlertTarget;
}

export interface DrawingAlertSnapshot {
  kind: "drawing";
  drawingId: string;
  drawingTool: Drawing["tool"];
  targetId: string;
  targetLabel: string;
  snapshotAt: number;
}

function finitePrice(price: number | undefined): price is number {
  return typeof price === "number" && Number.isFinite(price) && price > 0;
}

function uniqueTargets(targets: DrawingAlertTarget[]): DrawingAlertTarget[] {
  const seen = new Set<string>();
  return targets.filter((target) => {
    if (!finitePrice(target.price)) return false;
    const key = `${target.id}:${target.price}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function fixedTarget(id: string, label: string, price: number): DrawingAlertTarget {
  return {
    id,
    label,
    price,
    technicalTarget: { version: 1, kind: "fixed-price", price },
  };
}

function lineTarget(
  a: Point,
  b: Point,
  domain: DynamicLineDomain,
  interpolation: DynamicLineTarget["interpolation"] = "linear",
): DynamicLineTarget {
  return {
    version: 1,
    kind: "dynamic-line",
    a: { time: a.time, price: a.price },
    b: { time: b.time, price: b.price },
    domain,
    interpolation,
  };
}

/** The extension the renderer draws: the drawing's own value or its tool default. */
function lineExtension(drawing: Drawing): NonNullable<Drawing["extend"]> {
  return resolveDrawingProperty(drawing, "extend") ?? "none";
}

function extendedDomain(drawing: Drawing): DynamicLineDomain {
  const extend = lineExtension(drawing);
  return extend === "both"
    ? "infinite"
    : extend === "left" || extend === "right"
      ? "ray"
      : "segment";
}

/**
 * The alert follows the line as drawn: "right" extends past B and "left" past
 * A (`extendSegment`), so a left extension is the ray B -> A.
 */
function drawnLineTarget(drawing: Drawing, a: Point, b: Point): DynamicLineTarget {
  const domain = extendedDomain(drawing);
  return lineExtension(drawing) === "left"
    ? lineTarget(b, a, domain)
    : lineTarget(a, b, domain);
}

function orientedChannelLine(
  drawing: Drawing,
  ratio: number,
  lineOf: (drawing: Drawing, ratio: number) => ChannelDataLine | null = channelDataLine,
): DynamicLineTarget | undefined {
  const projected = lineOf(drawing, ratio);
  if (!projected) return undefined;
  const { a, b } = projected;
  if (![a.price, b.price].every(finitePrice)) return undefined;
  return drawnLineTarget(drawing, a, b);
}

function previewTarget(
  id: string,
  label: string,
  target: TechnicalAlertTarget,
  marketTime: number,
): DrawingAlertTarget | undefined {
  const projected = targetAt(target, marketTime);
  if (!projected.active) return undefined;
  let price = projected.lower;
  if (target.kind === "dynamic-channel") {
    price = target.operator.includes("upper")
      ? projected.upper
      : target.operator.includes("lower")
        ? projected.lower
        : (projected.lower + projected.upper) / 2;
  }
  return finitePrice(price)
    ? { id, label, price, technicalTarget: target }
    : undefined;
}

/**
 * TradingView offers "Add alert" on every trend line / arrow, also when the
 * drawn segment ended before (or starts after) the current bar
 * (tradingview.com toolbars, 2026-12-14). Such a line can only be crossed
 * along its continuation, so the alert follows the infinite line through A, B.
 */
function continuationTarget(a: Point, b: Point, marketTime: number): DrawingAlertTarget | undefined {
  return previewTarget("dynamic:line", "Dynamic infinite line", lineTarget(a, b, "infinite"), marketTime);
}

function dynamicLineTargets(drawing: Drawing, marketTime: number): DrawingAlertTarget[] {
  const [a, b] = drawing.points;
  if (!a || !b || a.time === b.time) return [];
  // A trend line extended in its settings must alert along the extension it
  // draws; a segment-only target expired at point B while the line still
  // crossed the price on the chart.
  const target = drawnLineTarget(drawing, a, b);
  const domain = target.domain;
  const candidate = previewTarget(
    "dynamic:line",
    domain === "infinite" ? "Dynamic infinite line" : domain === "ray" ? "Dynamic ray" : "Dynamic segment",
    target,
    marketTime,
  ) ?? continuationTarget(a, b, marketTime);
  return candidate ? [candidate] : [];
}

const CHANNEL_OPERATOR_LABELS: ReadonlyArray<[ChannelAlertOperator, string]> = [
  ["cross-upper-up", "Cross upper boundary up"],
  ["cross-upper-down", "Cross upper boundary down"],
  ["cross-lower-up", "Cross lower boundary up"],
  ["cross-lower-down", "Cross lower boundary down"],
  ["enter", "Enter channel"],
  ["exit", "Exit channel"],
  ["inside", "Price inside channel"],
  ["outside", "Price outside channel"],
];

function dynamicChannelTargets(
  drawing: Drawing,
  marketTime: number,
  includeFibLevels: boolean,
): DrawingAlertTarget[] {
  // Fib Channel levels are A-B shifted toward C (not a parallel channel).
  const lineOf = includeFibLevels ? fibChannelDataLine : channelDataLine;
  const boundaryA = orientedChannelLine(drawing, 0, lineOf);
  const boundaryB = orientedChannelLine(drawing, 1, lineOf);
  if (!boundaryA || !boundaryB) return [];
  const targets: DrawingAlertTarget[] = [];
  for (const [operator, label] of CHANNEL_OPERATOR_LABELS) {
    const target: TechnicalAlertTarget = {
      version: 1,
      kind: "dynamic-channel",
      boundaryA,
      boundaryB,
      operator,
    };
    const candidate = previewTarget(`dynamic:channel:${operator}`, label, target, marketTime);
    if (candidate) targets.push(candidate);
  }
  if (includeFibLevels) {
    resolvedFibLevels(drawing)
      .filter((level) => level.enabled)
      .forEach((level, index) => {
        const target = orientedChannelLine(drawing, level.value, lineOf);
        if (!target) return;
        const candidate = previewTarget(
          `dynamic:fib-channel:${index}:${level.value}`,
          level.text?.trim() || `Fib channel ${level.value}`,
          target,
          marketTime,
        );
        if (candidate) targets.push(candidate);
      });
  }
  return targets;
}

export function drawingAlertTargets(
  drawing: Drawing,
  marketTime = Date.now(),
): DrawingAlertTarget[] {
  const manifest = getDrawingToolManifestEntry(drawing.tool);
  const dynamicTargets = manifest.dynamicAlertProjection === "dynamic-line"
    ? dynamicLineTargets(drawing, marketTime)
    : manifest.dynamicAlertProjection === "dynamic-channel"
      ? dynamicChannelTargets(drawing, marketTime, false)
      : manifest.dynamicAlertProjection === "dynamic-fib-channel"
        ? dynamicChannelTargets(drawing, marketTime, true)
        : [];
  const projection = manifest.alertProjection;
  if (!projection) return uniqueTargets(dynamicTargets);
  if (projection === "point-price") {
    return finitePrice(drawing.points[0]?.price)
      ? [...dynamicTargets, fixedTarget("point:0", "Price level", drawing.points[0].price)]
      : [];
  }
  if (projection === "range-boundaries") {
    const prices = drawing.points.slice(0, 2).map((point) => point.price).filter(finitePrice);
    if (prices.length < 2) return [];
    return uniqueTargets([...dynamicTargets,
      fixedTarget("range:upper", "Upper boundary", Math.max(...prices)),
      fixedTarget("range:lower", "Lower boundary", Math.min(...prices)),
    ]);
  }
  if (projection === "position-levels") {
    const raw = [
      ["position:entry", "Entry", drawing.points[0]?.price],
      ["position:target", "Target", drawing.target ?? drawing.points[1]?.price],
      ["position:stop", "Stop", drawing.stop ?? drawing.points[2]?.price],
    ] as const;
    return uniqueTargets([
      ...dynamicTargets,
      ...raw.flatMap(([id, label, price]) => finitePrice(price) ? [fixedTarget(id, label, price)] : []),
    ]);
  }
  const family = projection === "fib-extension-levels" ? "extension" : "retracement";
  if (drawing.points.length < 2) return [];
  return uniqueTargets([
    ...dynamicTargets,
    ...resolvedFibLevels(drawing)
      .filter((level) => level.enabled)
      .map((level, index) => ({
        id: `fib:${index}:${level.value}`,
        label: level.text?.trim() || `Fib ${level.value}`,
        price: fibLevelPrice(drawing, level.value, family),
        technicalTarget: {
          version: 1,
          kind: "fixed-price",
          price: fibLevelPrice(drawing, level.value, family),
        } as const,
      })),
  ]);
}

export function drawingAlertSnapshot(
  drawing: Drawing,
  target: DrawingAlertTarget,
  snapshotAt = Date.now(),
): DrawingAlertSnapshot {
  return {
    kind: "drawing",
    drawingId: drawing.id,
    drawingTool: drawing.tool,
    targetId: target.id,
    targetLabel: target.label,
    snapshotAt,
  };
}
