import type { Drawing } from "@/types";
import { getDrawingToolManifestEntry } from "../../../../../types/drawingToolManifest";
import type { AxisPaint, Projector } from "../../drawingRenderer";
import { queuePriceBadge } from "../../renderer/priceAxisBadges";
import { displayedPoints } from "../ToolRegistry";
import { SELECTION_COLOR, canvasFont } from "./shared";

const LABEL_HEIGHT = 20;
const EDGE_GAP = 3;
const HORIZONTAL_PADDING = 8;
/** Translucent accent used for the selected drawing's axis extent. */
const SELECTION_BAND = "rgba(41, 98, 255, 0.25)";

type AxisViewport = Pick<
  Projector,
  "width" | "height" | "market" | "priceScaleWidth" | "timeScaleHeight" | "paneHeight"
>;

export interface AxisLabelRect {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

// Building an Intl.DateTimeFormat costs far more than formatting with one, and
// selection badges are formatted on every repaint (each tick, each pan frame).
const axisTimeFormats = new Map<string, Intl.DateTimeFormat>();

function axisTimeFormat(timeZone: string): Intl.DateTimeFormat {
  let format = axisTimeFormats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone,
      weekday: "short",
      day: "2-digit",
      month: "short",
      year: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    axisTimeFormats.set(timeZone, format);
  }
  return format;
}

const MAX_CACHED_TIME_TEXTS = 512;

/**
 * Label texts by zone and time. `formatToParts` allocates a dozen objects, and
 * the same few labels are painted again on every pan frame.
 */
export function timeTextCache(format: (timeSec: number, timeZone: string) => string) {
  const texts = new Map<string, string>();
  return (timeSec: number, timeZone = "UTC"): string => {
    const key = `${timeZone}|${timeSec}`;
    let text = texts.get(key);
    if (text === undefined) {
      text = format(timeSec, timeZone);
      if (texts.size >= MAX_CACHED_TIME_TEXTS) texts.clear();
      texts.set(key, text);
    }
    return text;
  };
}

export const formatAxisTime = timeTextCache((timeSec, timeZone) => {
  const date = new Date(timeSec * 1000);
  const parts = axisTimeFormat(timeZone).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  // tradingview.com axis badge (2026-12-14): "Mon 14 Dec '26 02:51".
  return `${get("weekday")} ${get("day")} ${get("month")} '${get("year")} ${get("hour")}:${get("minute")}`;
});

const axisPriceFormats = new Map<number, Intl.NumberFormat>();

/** en-US number with exactly `decimals` digits, grouped. */
export function axisPriceFormat(decimals: number): Intl.NumberFormat {
  let format = axisPriceFormats.get(decimals);
  if (!format) {
    format = new Intl.NumberFormat("en-US", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    axisPriceFormats.set(decimals, format);
  }
  return format;
}

const trimmedFormats = new Map<string, Intl.NumberFormat>();

/**
 * `value.toLocaleString(locale, { maximumFractionDigits })`, which builds a
 * formatter on every call; labels are formatted on each paint.
 */
export function formatTrimmed(value: number, maximumFractionDigits: number, locale?: string): string {
  const key = `${locale ?? ""}:${maximumFractionDigits}`;
  let format = trimmedFormats.get(key);
  if (!format) {
    format = new Intl.NumberFormat(locale, { maximumFractionDigits });
    trimmedFormats.set(key, format);
  }
  return format.format(value);
}

/**
 * Price on drawing labels and axis badges, grouped like TradingView
 * ("47,819.5": Fib labels and anchor badges on BINANCE:BTCUSDT.P, measured
 * 2026-12-14) at the symbol's precision.
 */
export function formatAxisPrice(price: number, proj: Pick<Projector, "market">): string {
  const precision = proj.market?.pricePrecision;
  if (precision != null && Number.isInteger(precision) && precision >= 0 && precision <= 12) {
    return axisPriceFormat(precision).format(price);
  }
  const tick = proj.market?.tickSize;
  if (tick && Number.isFinite(tick) && tick > 0) {
    const decimals = Math.max(0, Math.min(12, Math.ceil(-Math.log10(tick))));
    return axisPriceFormat(decimals).format(price);
  }
  return formatTrimmed(price, 8, "en-US");
}

/** Right edge of the plotting pane (the canvas also covers the price scale). */
export function paneRight(proj: Pick<Projector, "width" | "priceScaleWidth">): number {
  return proj.width - (proj.priceScaleWidth ?? 0);
}

/** Top edge of the time scale (the canvas covers it at its bottom). */
export function timeScaleTop(proj: Pick<Projector, "height" | "timeScaleHeight">): number {
  return proj.height - (proj.timeScaleHeight ?? 0);
}

/**
 * Bottom edge of the drawing's pane: the price pane's height when it is known,
 * else the time scale's top (the canvas also covers the indicator panes below
 * the price pane and the time scale).
 */
export function paneBottom(
  proj: Pick<Projector, "height" | "timeScaleHeight" | "paneHeight">,
): number {
  const scaleTop = timeScaleTop(proj);
  const pane = proj.paneHeight;
  return pane != null && Number.isFinite(pane) && pane > 0 ? Math.min(pane, scaleTop) : scaleTop;
}

/**
 * Paint something that belongs on the price or time scale. Inside
 * `renderDrawing` the drawing body is clipped to the pane, so the paint is
 * queued on the projector and runs once the clip is lifted; without a queue
 * (unit tests, previews without measured scales) it runs at once.
 */
export function paintOnAxis(
  g: CanvasRenderingContext2D,
  proj: Pick<Projector, "axisPaints">,
  paint: AxisPaint,
) {
  if (proj.axisPaints) proj.axisPaints.push(paint);
  else paint(g);
}

function roundedRect(g: CanvasRenderingContext2D, x: number, y: number, width: number, height: number) {
  const radius = 2;
  g.beginPath();
  g.moveTo(x + radius, y);
  g.arcTo(x + width, y, x + width, y + height, radius);
  g.arcTo(x + width, y + height, x, y + height, radius);
  g.arcTo(x, y + height, x, y, radius);
  g.arcTo(x, y, x + width, y, radius);
  g.closePath();
}

function drawLabel(g: CanvasRenderingContext2D, rect: AxisLabelRect, color: string, textHidden = false) {
  g.save();
  g.setLineDash([]);
  g.globalAlpha = 1;
  g.font = canvasFont(11, { weight: 600 });
  roundedRect(g, rect.x, rect.y, rect.width, rect.height);
  g.fillStyle = color;
  g.fill();
  if (!textHidden) {
    g.fillStyle = "#fff";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(rect.text, rect.x + rect.width / 2, rect.y + rect.height / 2 + 0.5);
  }
  g.restore();
}

/** Queue a price badge for the frame, or paint it now when nothing collects them. */
export function drawPriceBadge(
  g: CanvasRenderingContext2D,
  proj: Projector,
  badge: {
    drawingId: string;
    text: string;
    y: number;
    height: number;
    selected?: boolean;
    paint: (g: CanvasRenderingContext2D, top: number, textHidden: boolean) => void;
  },
) {
  const paneHeight = paneBottom(proj);
  if (proj.priceBadges) {
    queuePriceBadge(proj.priceBadges, {
      ...badge,
      selected: badge.selected === true,
      canvasTop: proj.top ?? 0,
      paneHeight,
    });
    return;
  }
  const top = Math.max(0, Math.min(paneHeight - badge.height, badge.y - badge.height / 2));
  paintOnAxis(g, proj, (ctx) => badge.paint(ctx, top, false));
}

/**
 * Resolve the exact CSS-pixel rectangle used by the price badge. Keeping the
 * calculation outside the renderer lets the DOM overlay expose the same hit
 * target for direct on-chart text editing (and keeps hit/render geometry in
 * lockstep when precision or viewport size changes).
 */
export function priceAxisLabelRect(d: Drawing, proj: AxisViewport, y: number): AxisLabelRect {
  return priceAxisValueLabelRect(d.points[0]?.price ?? 0, proj, y);
}

/** Resolve a price-axis badge for any capability-owned price value. */
export function priceAxisValueLabelRect(price: number, proj: AxisViewport, y: number): AxisLabelRect {
  const text = formatAxisPrice(price, proj);
  const top = Math.max(0, Math.min(y - LABEL_HEIGHT / 2, paneBottom(proj) - LABEL_HEIGHT));
  // With a measured price scale the badge covers it edge to edge, exactly
  // like the series' own last-price label.
  if (proj.priceScaleWidth) {
    return { text, x: paneRight(proj), y: top, width: proj.priceScaleWidth, height: LABEL_HEIGHT };
  }
  const width = Math.max(24, Math.ceil(text.length * 7 + HORIZONTAL_PADDING * 2));
  return { text, x: Math.max(0, proj.width - width - EDGE_GAP), y: top, width, height: LABEL_HEIGHT };
}

function timeAxisValueLabelRect(time: number, proj: AxisViewport, x: number): AxisLabelRect {
  const text = formatAxisTime(time, proj.market?.timeZone ?? "UTC");
  const right = paneRight(proj);
  const width = Math.min(
    Math.max(36, Math.ceil(text.length * 7 + HORIZONTAL_PADDING * 2)),
    Math.max(36, right - 8),
  );
  const scaleHeight = proj.timeScaleHeight ?? 0;
  return {
    text,
    x: Math.max(4, Math.min(x - width / 2, right - width - 4)),
    y: scaleHeight > LABEL_HEIGHT
      ? timeScaleTop(proj) + (scaleHeight - LABEL_HEIGHT) / 2
      : Math.max(0, proj.height - LABEL_HEIGHT - EDGE_GAP),
    width,
    height: LABEL_HEIGHT,
  };
}

export function timeAxisLabelRect(d: Drawing, proj: AxisViewport, x: number): AxisLabelRect {
  return timeAxisValueLabelRect(d.points[0]?.time ?? 0, proj, x);
}

export function drawPriceAxisLabel(g: CanvasRenderingContext2D, d: Drawing, proj: Projector, y: number) {
  drawPriceAxisValueLabel(g, d, d.points[0]?.price ?? 0, d.color, proj, y);
}

/** Draw line-family endpoint values on the real price scale, not anchor chips. */
export function drawPriceAxisValueLabel(
  g: CanvasRenderingContext2D,
  d: Pick<Drawing, "id">,
  price: number,
  color: string,
  proj: Projector,
  y: number,
  selected = false,
) {
  const rect = priceAxisValueLabelRect(price, proj, y);
  drawPriceBadge(g, proj, {
    drawingId: d.id,
    text: rect.text,
    y,
    height: rect.height,
    selected,
    paint: (ctx, top, textHidden) => drawLabel(ctx, { ...rect, y: top }, color, textHidden),
  });
}

export function drawTimeAxisLabel(g: CanvasRenderingContext2D, d: Drawing, proj: Projector, x: number) {
  const rect = timeAxisLabelRect(d, proj, x);
  const color = d.color;
  paintOnAxis(g, proj, (ctx) => drawLabel(ctx, rect, color));
}

/**
 * TradingView marks the selected drawing on both scales: one accent badge per
 * anchor plus a translucent band spanning the anchors' extent. Which axes an
 * anchor owns comes from the tool manifest, so every tool shares this path.
 */
export function drawSelectionAxisMarkers(
  g: CanvasRenderingContext2D,
  drawing: Drawing,
  proj: Projector,
) {
  if (!proj.priceScaleWidth || !proj.timeScaleHeight) return;
  const definition = getDrawingToolManifestEntry(drawing.tool);
  if (definition.handleProfile === "position-6") return; // owns its own scale bands
  const points = displayedPoints(drawing, proj.toX).slice(0, definition.maxPoints ?? drawing.points.length);
  const right = paneRight(proj);
  const bottom = paneBottom(proj);
  // Freehand strokes (Brush/Highlighter) store every sample: TradingView shows
  // only the bands over their extent, no per-anchor badges.
  const badges = definition.selectionAxisMarkers !== "band";

  g.save();
  g.setLineDash([]);
  if (definition.selectionPriceMarkers ?? definition.coordinatePriceEditable) {
    const ys = points.flatMap((point) => {
      const y = proj.toY(point.price);
      return y == null ? [] : [{ y, price: point.price }];
    });
    if (ys.length > 1) {
      const top = Math.max(0, Math.min(...ys.map((item) => item.y)));
      const low = Math.min(bottom, Math.max(...ys.map((item) => item.y)));
      if (low > top) {
        g.fillStyle = SELECTION_BAND;
        g.fillRect(right, top, proj.priceScaleWidth, low - top);
      }
    }
    for (const item of badges ? ys : []) {
      if (item.y < 0 || item.y > bottom) continue;
      drawPriceAxisValueLabel(g, drawing, item.price, SELECTION_COLOR, proj, item.y, true);
    }
  }
  if (definition.coordinateTimeEditable) {
    const xs = points.flatMap((point) => {
      const x = proj.toX(point.time);
      return x == null ? [] : [{ x, time: point.time }];
    });
    if (xs.length > 1) {
      const left = Math.max(0, Math.min(...xs.map((item) => item.x)));
      const far = Math.min(right, Math.max(...xs.map((item) => item.x)));
      if (far > left) {
        g.fillStyle = SELECTION_BAND;
        g.fillRect(left, timeScaleTop(proj), far - left, proj.timeScaleHeight);
      }
    }
    for (const item of badges ? xs : []) {
      if (item.x < 0 || item.x > right) continue;
      drawLabel(g, timeAxisValueLabelRect(item.time, proj, item.x), SELECTION_COLOR);
    }
  }
  g.restore();
}
