/**
 * Long / Short Position tool — renders TradingView's risk/reward projection.
 *
 * Persisted geometry (see positionGeometry.ts):
 *   points[0] = { time: left edge,  price: entry  }
 *   points[1] = { time: right edge, price: target }
 *   points[2] = { time: right edge, price: stop   }
 *
 * What TradingView shows, and therefore what this file draws:
 *   - always: the profit and stop zones (20% fills, no borders) and the three
 *     level labels on the price axis;
 *   - once price has traded through entry: a stronger "progress" fill from
 *     the fill bar to the exit/mark bar plus a dashed entry→exit guide;
 *   - on hover or selection (or with "Always show stats"): the Target / Stop
 *     labels against the outside of the box and, under them, the two-line
 *     P&L / risk-reward label on the entry line, all centred on the box;
 *   - on hover or selection: four round handles (target, entry left, entry
 *     right, stop) and, when selected, the blue price-axis selection band.
 */
// Runtime values use relative imports so the adapter stays executable in the
// Node test suite without the bundler-only "@/" alias.
import {
  resolvePositionInfoBlocks,
  type Drawing,
  type DrawingTool,
  type Point,
} from "../../../../types";
import type { HitTestProjector } from "../hittest/HitTestEngine";
import type { Projector } from "../drawingRenderer";
import {
  type DrawingAdapter,
  type DrawingAdapterInteractionContext,
  registerTool,
} from "./ToolRegistry";
import {
  calculatePositionProjection,
  formatPriceFixedByTick,
  positionMarkPrice,
  roundPositionQty,
  safeTickSize,
  ticksBetween,
} from "./positionMetrics";
import { movePosition, movePositionAnchor } from "./positionGeometry";
import { PRICE_SCALE_MIN_WIDTH } from "../../chartVisualProfile";
import { STANDARD_ACCOUNT_DEFAULT_RISK_PERCENT } from "../../../../services/execution/orderRiskDefaults";
// Handles are filled with the chart background (cached per theme), like TradingView's.
import { canvasFont, paneBackground } from "./plugins/shared";
import { drawPriceBadge, paintOnAxis, paneBottom, paneRight } from "./plugins/axisLabels";
import {
  hitTestPositionGeometry,
  positionAnchorsFromGeometry,
  positionGeometryBounds,
  projectPositionGeometry,
  type PositionProjectedGeometry,
} from "./positionProjectedGeometry";
import { findPositionFillTime, resolvePositionHit } from "./positionHitResolution";
import { positionLevelText, positionMiddleLines } from "./positionStatsText";

// ── TradingView defaults ────────────────────────────────────────────────────
const PROFIT_COLOR = "#089981";
const STOP_COLOR = "#f23645";
const NEUTRAL_COLOR = "#787b86";
const LINES_COLOR = "#808080";
const SELECTION_BLUE = "#2962ff";
const ZONE_ALPHA = 0.2;
const PROGRESS_ALPHA = 0.25;
const AXIS_BAND_ALPHA = 0.25;
/**
 * Stats labels, measured on the charting library 2026-12-22 at font size 12 and
 * 20: a line is as high as the font size, with a third of it above and below
 * the text; Target / Stop touch the box edge.
 */
const LABEL_PAD_X = 4;
const LABEL_RADIUS = 4;
const labelHeight = (lines: number, fontSize: number) => Math.round((lines + 2 / 3) * fontSize);
const AXIS_LABEL_HEIGHT = 17;
const AXIS_LABEL_PAD_LEFT = 9;
const HANDLE_RADIUS_PX = 5;
/**
 * TradingView's label layout counts its anchor radius (6 px with a mouse): when
 * the widest label leaves no more than 8 px of the box free, the target/stop
 * labels stand 14 px off the box and the middle label leaves the entry line.
 */
const NARROW_ANCHOR_RADIUS = 6;
const NARROW_LABEL_SPACE = 8;
const DEFAULT_ACCOUNT_SIZE = 1000;

interface PositionScene {
  geo: PositionProjectedGeometry;
  left: number;
  right: number;
  top: number;
  bottom: number;
  profitColor: string;
  stopColor: string;
  textColor: string;
  fontSize: number;
  status: "pending" | "open" | "tp_hit" | "sl_hit";
  /** Pixel where the trade was filled and where it exited / is marked now. */
  fillX: number | null;
  exit: { x: number; y: number; price: number } | null;
}

// ── Scene ───────────────────────────────────────────────────────────────────

function buildScene(d: Drawing, proj: Projector): PositionScene | null {
  const geo = projectPositionGeometry(d, proj);
  if (!geo) return null;
  const left = Math.round(Math.min(geo.xL, geo.xR));
  const right = Math.round(Math.max(geo.xL, geo.xR));
  const top = Math.round(Math.min(geo.yT, geo.yS));
  const bottom = Math.round(Math.max(geo.yT, geo.yS));

  const candles = proj.market?.candles ?? [];
  // While dragging, freeze the outcome so labels cannot flicker mid-gesture.
  const hit = d._dragging || d.execution ? null : resolvePositionHit(d, candles);
  const fillTime = d._dragging ? null : findPositionFillTime(d, candles);
  const fillX = fillTime == null ? null : proj.toX(fillTime);

  let status: PositionScene["status"] = "pending";
  let exit: PositionScene["exit"] = null;
  if (hit) {
    status = hit.status;
    const x = proj.toX(hit.time);
    const y = proj.toY(hit.price);
    if (x != null && y != null) exit = { x: Math.min(x, right), y, price: hit.price };
  } else if (fillX != null) {
    status = "open";
    const mark = positionMarkPrice(candles, d.points[1]?.time ?? d.points[0].time);
    const lastTime = candles[candles.length - 1]?.time;
    const lastX = lastTime == null ? null : proj.toX(lastTime);
    const y = mark == null ? null : proj.toY(mark);
    if (mark != null && y != null) {
      exit = { x: Math.min(lastX ?? right, right), y, price: mark };
    }
  }

  return {
    geo,
    left,
    right,
    top,
    bottom,
    profitColor: d.targetColor || PROFIT_COLOR,
    stopColor: d.stopColor || STOP_COLOR,
    textColor: d.textColor || "#ffffff",
    fontSize: d.fontSize ?? 12,
    status,
    fillX: fillX == null ? null : Math.max(left, Math.min(fillX, right)),
    exit,
  };
}

// ── Painting ────────────────────────────────────────────────────────────────

function fillBand(
  g: CanvasRenderingContext2D,
  x: number,
  w: number,
  y1: number,
  y2: number,
  color: string,
  alpha: number,
) {
  const top = Math.round(Math.min(y1, y2));
  const h = Math.round(Math.abs(y2 - y1));
  if (w <= 0 || h <= 0) return;
  g.globalAlpha = alpha;
  g.fillStyle = color;
  g.fillRect(x, top, w, h);
}

function drawZones(g: CanvasRenderingContext2D, d: Drawing, s: PositionScene) {
  const alpha = d.opacity ?? ZONE_ALPHA;
  const w = s.right - s.left;
  g.save();
  fillBand(g, s.left, w, s.geo.yE, s.geo.yT, s.profitColor, alpha);
  fillBand(g, s.left, w, s.geo.yE, s.geo.yS, s.stopColor, alpha);

  // Trade progress since the fill: stronger fill between entry and the
  // exit/mark price, plus a dashed guide from the fill to the exit point.
  if (s.fillX != null && s.exit) {
    const inProfit = s.geo.target >= s.geo.entry
      ? s.exit.price >= s.geo.entry
      : s.exit.price <= s.geo.entry;
    const color = inProfit ? s.profitColor : s.stopColor;
    fillBand(g, s.fillX, s.exit.x - s.fillX, s.geo.yE, s.exit.y, color, PROGRESS_ALPHA);
    g.globalAlpha = 1;
    g.strokeStyle = NEUTRAL_COLOR;
    g.lineWidth = 1;
    g.setLineDash([4, 4]);
    g.beginPath();
    g.moveTo(s.fillX, Math.round(s.geo.yE) + 0.5);
    g.lineTo(s.exit.x, Math.round(s.exit.y) + 0.5);
    g.stroke();
  }

  // TradingView's "Lines" (colour + width) is the entry line across the box
  // (measured 2026-12-03: linecolor #808080, linewidth 1 by default).
  const lineWidth = Math.max(1, d.lineWidth || 1);
  const entryY = Math.round(s.geo.yE) + (lineWidth % 2 === 1 ? 0.5 : 0);
  g.globalAlpha = 1;
  g.strokeStyle = d.color || LINES_COLOR;
  g.lineWidth = lineWidth;
  g.setLineDash([]);
  g.beginPath();
  g.moveTo(s.left, entryY);
  g.lineTo(s.right, entryY);
  g.stroke();
  g.restore();
}

/** Rectangular price-axis label, same metrics as the last-price marker. */
function axisLabel(
  g: CanvasRenderingContext2D,
  d: Drawing,
  text: string,
  y: number,
  color: string,
  proj: Projector,
) {
  // A level outside the visible price range has no place on the scale: pinning
  // it to the edge showed e.g. a far-away stop as the top price (production
  // ETHUSDm 1m, 2026-12-07). Near the edge the badge is kept whole.
  if (!(y >= 0 && y <= paneBottom(proj))) return;
  drawPriceBadge(g, proj, {
    drawingId: d.id,
    text,
    y,
    height: AXIS_LABEL_HEIGHT,
    paint: (ctx, top) => paintAxisLabel(ctx, text, Math.round(top), color, proj),
  });
}

function paintAxisLabel(
  g: CanvasRenderingContext2D,
  text: string,
  top: number,
  color: string,
  proj: Projector,
) {
  const x = proj.width - PRICE_SCALE_MIN_WIDTH;
  g.save();
  g.setLineDash([]);
  g.fillStyle = color;
  g.fillRect(x, top, PRICE_SCALE_MIN_WIDTH, AXIS_LABEL_HEIGHT);
  g.font = canvasFont(12);
  g.fillStyle = "#ffffff";
  g.textAlign = "left";
  g.textBaseline = "middle";
  g.fillText(text, x + AXIS_LABEL_PAD_LEFT, top + AXIS_LABEL_HEIGHT / 2 + 0.5);
  g.restore();
}

function drawAxis(
  g: CanvasRenderingContext2D,
  d: Drawing,
  s: PositionScene,
  proj: Projector,
  selected: boolean,
) {
  if (selected) {
    g.save();
    // The band stays on the price scale, never over the time scale below it.
    const bottom = paneBottom(proj);
    fillBand(
      g,
      proj.width - PRICE_SCALE_MIN_WIDTH,
      PRICE_SCALE_MIN_WIDTH,
      Math.max(0, Math.min(bottom, s.top)),
      Math.max(0, Math.min(bottom, s.bottom)),
      SELECTION_BLUE,
      AXIS_BAND_ALPHA,
    );
    g.restore();
  }
  if (d.showLabels === false) return;
  const price = (value: number) => formatPrice(value, proj);
  axisLabel(g, d, price(s.geo.target), s.geo.yT, s.profitColor, proj);
  axisLabel(g, d, price(s.geo.entry), s.geo.yE, NEUTRAL_COLOR, proj);
  axisLabel(g, d, price(s.geo.stop), s.geo.yS, s.stopColor, proj);
}

// ── Stats labels ────────────────────────────────────────────────────────────

function formatPrice(value: number, proj: Projector): string {
  return formatPriceFixedByTick(
    value,
    // No measured tick: the symbol precision, not the 4 decimals of the safe fallback tick.
    proj.market?.tickSize ?? Number.NaN,
    proj.market?.pricePrecision ?? 2,
  );
}

// toLocaleString with options builds a new Intl.NumberFormat per call, the
// hottest call while a position is dragged; keep one per digit range.
// TradingView groups no digits in amounts and qty ("Qty: 25641, Amount:
// 1020512.82") but does in tick offsets ("7,000"; charting library, 2026-12-11).
const numberFormats = new Map<string, Intl.NumberFormat>();
function formatNumber(value: number, maxDigits = 2, minDigits = 0, grouping = false): string {
  const key = `${minDigits}:${maxDigits}:${grouping}`;
  let format = numberFormats.get(key);
  if (!format) {
    format = new Intl.NumberFormat("en-US", {
      minimumFractionDigits: Math.min(minDigits, maxDigits),
      maximumFractionDigits: maxDigits,
      useGrouping: grouping,
    });
    numberFormats.set(key, format);
  }
  return format.format(value);
}

function currencySuffix(currency: string | undefined): string {
  return !currency || currency === "Default" ? "" : ` ${currency}`;
}

function formatMoney(value: number, currency: string | undefined): string {
  return `${formatNumber(value)}${currencySuffix(currency)}`;
}

interface StatsText {
  target: string | null;
  stop: string | null;
  middle: string[];
  middleColor: string;
}

function buildStatsText(d: Drawing, s: PositionScene, proj: Projector): StatsText {
  const projection = calculatePositionProjection({
    side: d.tool === "short" ? "short" : "long",
    entryPrice: s.geo.entry,
    targetPrice: s.geo.target,
    stopPrice: s.geo.stop,
    accountSize: d.accountSize ?? DEFAULT_ACCOUNT_SIZE,
    riskValue: d.riskValue ?? STANDARD_ACCOUNT_DEFAULT_RISK_PERCENT,
    riskUnit: d.riskUnit ?? "%",
    lotSize: d.lotSize ?? 1,
    leverage: d.leverage ?? 1,
    pointValue: proj.market?.pointValue,
    markPrice: s.exit?.price ?? null,
  });
  const blocks = resolvePositionInfoBlocks(d);
  const compact = !!d.compactStats;
  const tick = safeTickSize(proj.market?.tickSize);
  const currency = d.accountCurrency;

  const levelText = (
    side: "tp" | "sl",
    offset: number,
    percent: number,
    level: number,
    balance: number,
  ) => positionLevelText(side, {
    offset: formatPrice(offset, proj),
    percent: formatNumber(percent, 3, 3),
    ticks: formatNumber(ticksBetween(s.geo.entry, level, tick), 0, 0, true),
    amount: formatMoney(balance, currency),
  }, blocks, compact);

  const closed = s.status === "tp_hit" || s.status === "sl_hit";
  const pnl = s.status === "tp_hit"
    ? projection.profitPnl
    : s.status === "sl_hit"
      ? projection.lossPnl
      : s.status === "open"
        ? projection.openPnl
        : 0;
  const qty = String(
    roundPositionQty(projection.quantity, d.qtyPrecision, proj.market?.assetClass),
  );
  const middle = positionMiddleLines({
    closed,
    // TradingView prints PnL with the symbol's price formatter ("-4.00" on
    // AAPL, "0.00297" on EURUSD); amounts drop trailing zeros.
    pnl: `${formatPrice(pnl, proj)}${currencySuffix(currency)}`,
    qty,
    riskReward: formatNumber(projection.riskReward, 2),
  }, blocks, compact);
  if (d.execution) {
    const ticket = d.execution.brokerPositionId ?? d.execution.brokerOrderId;
    middle.push(`${d.execution.status.toUpperCase()}${ticket ? ` #${ticket}` : ""}`);
  }

  return {
    target: levelText(
      "tp",
      projection.targetOffset,
      projection.targetPercent,
      s.geo.target,
      projection.targetBalance,
    ),
    stop: levelText(
      "sl",
      projection.stopOffset,
      projection.stopPercent,
      s.geo.stop,
      projection.stopBalance,
    ),
    middle,
    middleColor: pnl > 0 ? s.profitColor : pnl < 0 ? s.stopColor : NEUTRAL_COLOR,
  };
}

interface StatsLabelBox {
  lines: readonly string[];
  color: string;
  fontSize: number;
  /** TradingView outlines the middle label only. */
  outlined: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Moved to stay inside the pane. */
  pinned: boolean;
}

/**
 * Rounded label centred on `cx`, drawn from `top` downwards, kept inside the
 * pane so an edge that runs past it still shows its numbers.
 */
function measureStatsLabel(
  g: CanvasRenderingContext2D,
  lines: readonly string[],
  cx: number,
  top: number,
  color: string,
  fontSize: number,
  outlined: boolean,
  proj: Projector,
): StatsLabelBox {
  const textWidth = Math.max(...lines.map((text) => g.measureText(text).width));
  const w = Math.ceil(textWidth) + LABEL_PAD_X * 2;
  const h = labelHeight(lines.length, fontSize);
  const right = Math.min(paneRight(proj), proj.width - PRICE_SCALE_MIN_WIDTH);
  const x = Math.round(Math.max(2, Math.min(right - w - 2, cx - w / 2)));
  const y = Math.round(Math.max(2, Math.min(paneBottom(proj) - h - 2, top)));
  return { lines, color, fontSize, outlined, x, y, w, h, pinned: y !== Math.round(top) };
}

/**
 * Labels pinned to the same pane edge would cover each other: stack them in
 * their natural top-to-bottom order, then pull the stack back inside the pane.
 */
export function stackStatsLabels<T extends { x: number; y: number; w: number; h: number }>(
  boxes: T[],
  paneBottomY: number,
): T[] {
  const overlapsX = (a: T, b: T) => a.x < b.x + b.w && b.x < a.x + a.w;
  const placed: T[] = [];
  for (const box of boxes) {
    let y = box.y;
    for (const other of placed) {
      if (overlapsX(box, other) && y < other.y + other.h + 2 && other.y < y + box.h + 2) {
        y = other.y + other.h + 2;
      }
    }
    placed.push({ ...box, y });
  }
  const overflow = Math.max(...placed.map((box) => box.y + box.h)) - (paneBottomY - 2);
  if (overflow > 0) {
    const shift = Math.min(overflow, Math.min(...placed.map((box) => box.y)) - 2);
    if (shift > 0) for (const box of placed) box.y -= shift;
  }
  return placed;
}

function paintStatsLabel(g: CanvasRenderingContext2D, box: StatsLabelBox, s: PositionScene) {
  g.globalAlpha = 1;
  g.fillStyle = box.color;
  g.beginPath();
  g.roundRect(box.x, box.y, box.w, box.h, LABEL_RADIUS);
  g.fill();
  if (box.outlined) {
    g.strokeStyle = "#ffffff";
    g.lineWidth = Math.max(1, Math.round(box.fontSize / 12));
    g.stroke();
  }
  g.fillStyle = s.textColor;
  g.textAlign = "center";
  g.textBaseline = "middle";
  // Capitals sit a little high on the "middle" baseline.
  const firstLine = box.y + (1 / 3 + 1 / 2 + 1 / 12) * box.fontSize;
  box.lines.forEach((text, i) => {
    g.fillText(text, box.x + box.w / 2, firstLine + i * box.fontSize);
  });
}

/** The box touches the visible pane. */
function sceneInPane(s: PositionScene, proj: Projector): boolean {
  return (
    s.right >= 0 &&
    s.left <= paneRight(proj) &&
    s.bottom >= 0 &&
    s.top <= paneBottom(proj)
  );
}

function drawStats(g: CanvasRenderingContext2D, d: Drawing, s: PositionScene, proj: Projector) {
  if (d.showLabels === false) return;
  // A position scrolled out of view keeps its labels with it (TradingView);
  // pinning them to the pane edge stacked them over the legend.
  if (!sceneInPane(s, proj)) return;
  const text = buildStatsText(d, s, proj);
  const cx = (s.left + s.right) / 2;
  const singleH = labelHeight(1, s.fontSize);
  const targetAbove = s.geo.yT <= s.geo.yE;
  g.save();
  g.setLineDash([]);
  g.font = canvasFont(s.fontSize);
  const widest = Math.max(
    0,
    ...[text.target, text.stop, ...text.middle]
      .filter((line): line is string => !!line)
      .map((line) => Math.ceil(g.measureText(line).width) + LABEL_PAD_X * 2),
  );
  // Labels wider than the box (TradingView `_createLabelsRenderers`): the
  // target/stop labels step further out and the middle label moves into the
  // larger zone, so a stop a few ticks away stays visible.
  const narrow = s.right - s.left - widest - NARROW_ANCHOR_RADIUS <= NARROW_LABEL_SPACE;
  const narrowShift = narrow ? NARROW_ANCHOR_RADIUS + NARROW_LABEL_SPACE : 0;
  const aboveTop = s.top - narrowShift - singleH;
  const belowTop = s.bottom + narrowShift;
  const measure = (lines: readonly string[], top: number, color: string, outlined = false) =>
    measureStatsLabel(g, lines, cx, top, color, s.fontSize, outlined, proj);
  const target = text.target
    ? measure([text.target], targetAbove ? aboveTop : belowTop, s.profitColor)
    : null;
  const stop = text.stop
    ? measure([text.stop], targetAbove ? belowTop : aboveTop, s.stopColor)
    : null;
  // TradingView centres the PnL / Qty / ratio label on the entry line.
  const middleH = labelHeight(text.middle.length, s.fontSize);
  let middleCenter = s.geo.yE;
  if (narrow) {
    const profitLarger =
      Math.abs(s.geo.target - s.geo.entry) > Math.abs(s.geo.entry - s.geo.stop);
    const zoneY = profitLarger ? s.geo.yT : s.geo.yS;
    middleCenter += Math.sign(zoneY - s.geo.yE) * (middleH / 2 + narrowShift);
  }
  const middle = text.middle.length
    ? measure(text.middle, middleCenter - middleH / 2, text.middleColor, true)
    : null;
  const ordered = (targetAbove ? [target, middle, stop] : [stop, middle, target])
    .filter((box): box is StatsLabelBox => box != null);
  const boxes = ordered.some((box) => box.pinned)
    ? stackStatsLabels(ordered, paneBottom(proj))
    : ordered;
  // On a small box the labels cover each other: TradingView paints the middle
  // one first, so Target and Stop stay readable.
  for (const box of boxes) if (box.outlined) paintStatsLabel(g, box, s);
  for (const box of boxes) if (!box.outlined) paintStatsLabel(g, box, s);
  g.restore();
}

function drawHandles(g: CanvasRenderingContext2D, s: PositionScene) {
  g.save();
  g.setLineDash([]);
  g.lineWidth = 1.5;
  g.strokeStyle = SELECTION_BLUE;
  g.fillStyle = paneBackground();
  for (const anchor of positionAnchorsFromGeometry(s.geo)) {
    if (anchor.x == null || anchor.y == null) continue;
    g.beginPath();
    g.arc(Math.round(anchor.x), Math.round(anchor.y), HANDLE_RADIUS_PX, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  }
  g.restore();
}

// ── Adapter ─────────────────────────────────────────────────────────────────

function render(g: CanvasRenderingContext2D, d: Drawing, proj: Projector, selected: boolean) {
  const scene = buildScene(d, proj);
  if (!scene) return;
  drawZones(g, d, scene);
  // The price-axis band and labels sit on the scale, outside the pane clip.
  paintOnAxis(g, proj, (ctx) => drawAxis(ctx, d, scene, proj, selected));
  if (selected || d.alwaysShowStats === true) drawStats(g, d, scene, proj);
  if (selected) drawHandles(g, scene);
}

/** Hover shows the same stats and handles as selection (TradingView). */
function renderHoverOverlay(g: CanvasRenderingContext2D, d: Drawing, proj: Projector) {
  const scene = buildScene(d, proj);
  if (!scene) return;
  if (d.alwaysShowStats !== true) drawStats(g, d, scene, proj);
  drawHandles(g, scene);
}

function makeAdapter(tool: DrawingTool): DrawingAdapter {
  const move = (
    origPoints: Point[],
    pointer: Point,
    dragStart: Point,
    context?: DrawingAdapterInteractionContext,
  ) => movePosition(origPoints, pointer, dragStart, context ?? {});
  return {
    tool,
    readsCandleValues: true, // target/stop hit and fill from live prices
    minPoints: 1,
    render,
    renderHoverOverlay,
    hoverHandles: true,
    hitTest: (d, px, py, toX: HitTestProjector, toY: HitTestProjector) =>
      hitTestPositionGeometry(d, px, py, toX, toY),
    // movePoints kept for SimpleTool compat; the engine uses move/moveAnchor.
    movePoints: (orig, pointer, _t, dragStart) => move(orig, pointer, dragStart),
    move,
    moveAnchor: (origPoints, index, pointer, context) =>
      movePositionAnchor(origPoints, index, pointer, context ?? {}),
    getAnchors: (d, toX, toY) => {
      const geo = projectPositionGeometry(d, { toX, toY });
      return geo ? positionAnchorsFromGeometry(geo) : [];
    },
    boundingBox: (d, toX, toY) => positionGeometryBounds(d, toX, toY),
  };
}

registerTool(makeAdapter("long"));
registerTool(makeAdapter("short"));
