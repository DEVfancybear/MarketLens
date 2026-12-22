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
  twoLineChannelDataLines,
  type ChannelDataLine,
} from "../tools/plugins/channelDataGeometry";
import { regressionChannel } from "../data/dataDrivenGeometry";
import { lastDrawingBars } from "../data/drawingBars";

export interface DrawingAlertTarget {
  id: string;
  label: string;
  /** The target price; NaN for a time target, which has none. */
  price: number;
  /** A time target's moment (UTC epoch seconds): it alerts at the market price then. */
  time?: number;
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
    if (target.time !== undefined) return true;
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

/** A line target with the same anchors on the infinite line through them. */
function infiniteLine(target: DynamicLineTarget): DynamicLineTarget {
  return { ...target, domain: "infinite" };
}

function channelOperatorTargets(
  boundaryA: DynamicLineTarget,
  boundaryB: DynamicLineTarget,
  marketTime: number,
): DrawingAlertTarget[] {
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
  return targets;
}

/**
 * Channel operators on two boundaries. TradingView offers "Add alert" on every
 * channel (Parallel, Flat top/bottom, Disjoint, Regression trend), also one
 * drawn in the past (tradingview.com toolbars, 2026-12-16): when the drawn
 * boundaries are not active now, the alert follows their continuation.
 */
function boundaryChannelTargets(
  boundaryA: DynamicLineTarget,
  boundaryB: DynamicLineTarget,
  marketTime: number,
): DrawingAlertTarget[] {
  const drawn = channelOperatorTargets(boundaryA, boundaryB, marketTime);
  return drawn.length > 0
    ? drawn
    : channelOperatorTargets(infiniteLine(boundaryA), infiniteLine(boundaryB), marketTime);
}

function twoLineChannelTargets(drawing: Drawing, marketTime: number): DrawingAlertTarget[] {
  const mode = getDrawingToolManifestEntry(drawing.tool).channelSecondLine ?? "flat";
  const lines = twoLineChannelDataLines(drawing, mode);
  if (!lines || lines.first.a.time === lines.first.b.time) return [];
  const prices = [lines.first.a, lines.first.b, lines.second.a, lines.second.b].map((p) => p.price);
  if (!prices.every(finitePrice)) return [];
  return boundaryChannelTargets(
    drawnLineTarget(drawing, lines.first.a, lines.first.b),
    drawnLineTarget(drawing, lines.second.a, lines.second.b),
    marketTime,
  );
}

/**
 * Regression trend: the channel between its upper and lower deviation lines
 * (the base line when a deviation is turned off), over the bars the renderer
 * computes them from. "Extend lines" extends them to the right.
 */
function regressionTargets(drawing: Drawing, marketTime: number): DrawingAlertTarget[] {
  const [first, second] = drawing.points;
  if (!first || !second || first.time === second.time) return [];
  const bars = lastDrawingBars(drawing);
  if (bars.length < 2) return [];
  const regression = regressionChannel(bars, drawing);
  const start = bars[0].time;
  const end = bars[bars.length - 1].time;
  const lineOf = (values: readonly number[]): DynamicLineTarget | undefined => {
    const a = values[0];
    const b = values[values.length - 1];
    if (!finitePrice(a) || !finitePrice(b)) return undefined;
    return lineTarget(
      { time: start, price: a },
      { time: end, price: b },
      regression.config.regressionExtendLines ? "ray" : "segment",
    );
  };
  const base = lineOf(regression.values);
  const upper = regression.config.regressionUseUpperDeviation ? lineOf(regression.upperValues) : base;
  const lower = regression.config.regressionUseLowerDeviation ? lineOf(regression.lowerValues) : base;
  if (!upper || !lower) return [];
  return boundaryChannelTargets(upper, lower, marketTime);
}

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
  const targets = boundaryChannelTargets(boundaryA, boundaryB, marketTime);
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

/**
 * Vertical line: tradingview.com offers "Add alert" on it. The alert fires when
 * the market reaches the line's time, so a line at or before the current market
 * time has nothing left to alert on.
 */
function timeTargets(drawing: Drawing, marketTime: number): DrawingAlertTarget[] {
  const time = drawing.points[0]?.time;
  const now = marketTime >= 100_000_000_000 ? marketTime / 1000 : marketTime;
  if (typeof time !== "number" || !Number.isFinite(time) || time <= 0 || !(time > now)) return [];
  return [{
    id: "time",
    label: "Time",
    price: Number.NaN,
    time,
    technicalTarget: { version: 1, kind: "time", time },
  }];
}

/**
 * @param marketTime  ms; read it from `marketTimeAtom(symbol)` so time targets
 *                    expire as market time moves (never a render-time Date.now()).
 */
export function drawingAlertTargets(
  drawing: Drawing,
  marketTime: number,
): DrawingAlertTarget[] {
  const targets = priceSeriesAlertTargets(drawing, marketTime);
  // A drawing in an indicator pane holds values on the indicator's scale, not
  // prices: only its time (Vertical line) can be watched by price alerts.
  return drawing.ownerIndicatorId
    ? targets.filter((target) => target.technicalTarget?.kind === "time")
    : targets;
}

function priceSeriesAlertTargets(
  drawing: Drawing,
  marketTime: number,
): DrawingAlertTarget[] {
  const manifest = getDrawingToolManifestEntry(drawing.tool);
  const dynamicTargets = manifest.dynamicAlertProjection === "dynamic-line"
    ? dynamicLineTargets(drawing, marketTime)
    : manifest.dynamicAlertProjection === "dynamic-channel"
      ? dynamicChannelTargets(drawing, marketTime, false)
      : manifest.dynamicAlertProjection === "dynamic-fib-channel"
        ? dynamicChannelTargets(drawing, marketTime, true)
        : manifest.dynamicAlertProjection === "dynamic-two-line-channel"
          ? twoLineChannelTargets(drawing, marketTime)
          : manifest.dynamicAlertProjection === "dynamic-regression"
            ? regressionTargets(drawing, marketTime)
            : manifest.dynamicAlertProjection === "time"
              ? timeTargets(drawing, marketTime)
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
