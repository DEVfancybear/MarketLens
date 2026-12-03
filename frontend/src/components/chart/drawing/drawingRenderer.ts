/**
 * DrawingRenderer — pure canvas rendering for drawing objects.
 *
 * Delegates to per-tool adapters via getAdapter(). No giant switch.
 * To add a tool, register an adapter in adapters.ts — this file never changes.
 *
 * All geometry is stored in (time, price) space; the projector converts to
 * pixels so drawings stay pinned through zoom / pan / resize / timeframe change.
 */
import type { Drawing, LineStyle } from "@/types";
import { getTool } from "./tools/ToolRegistry";
import { anchoredProjector } from "./coordinates/screenAnchor";

// Import adapters to trigger registration.
import "./tools/adapters";

export interface DrawingMarketContext {
  symbol: string;
  /** `open`/`volume` are present on chart candles (ranges sum volume, patterns copy bars). */
  candles: readonly { time: number; close: number; high: number; low: number; open?: number; volume?: number }[];
  /** Resolved IANA display zone. Drawing coordinates themselves remain UTC. */
  timeZone?: string;
  tickSize?: number;
  pricePrecision?: number;
  pointValue?: number;
}

export interface Projector {
  toX: (time: number) => number | null;
  toY: (price: number) => number | null;
  width: number;
  height: number;
  /**
   * The drawing canvas covers the whole chart container. These are the widths
   * of the right price scale and bottom time scale inside it; omitted (0) in
   * unit tests and before the chart has measured its scales.
   */
  priceScaleWidth?: number;
  timeScaleHeight?: number;
  /** Active chart bar duration supplied by the composition root. */
  barIntervalSeconds?: number;
  /** Read-only market inputs for adapters whose pixels include live metrics. */
  market?: DrawingMarketContext;
}

/** Apply lineStyle to the canvas context before stroking. */
export function applyStyle(
  g: CanvasRenderingContext2D,
  style: LineStyle | undefined,
) {
  if (style === "dashed") g.setLineDash([6, 3]);
  else if (style === "dotted") g.setLineDash([2, 3]);
  else g.setLineDash([]);
}

/** Render a single drawing. Caller sets strokeStyle/lineWidth defaults. */
export function renderDrawing(
  g: CanvasRenderingContext2D,
  d: Drawing,
  proj: Projector,
  selected: boolean,
) {
  const adapter = getTool(d.tool);
  if (!adapter) return;

  g.strokeStyle = d.color;
  g.fillStyle = d.color;
  // TradingView keeps the stroke width unchanged on selection; only the
  // anchors and axis markers indicate the selected state.
  g.lineWidth = d.lineWidth || 2;
  applyStyle(g, d.lineStyle);

  // "Anchor drawing": an anchored drawing keeps its screen position.
  adapter.render(g, d, anchoredProjector(d, proj), selected);
}
