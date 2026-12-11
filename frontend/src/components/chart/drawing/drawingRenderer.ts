/**
 * DrawingRenderer — pure canvas rendering for drawing objects.
 *
 * Delegates to per-tool adapters via getAdapter(). No giant switch.
 * To add a tool, register an adapter in adapters.ts — this file never changes.
 *
 * All geometry is stored in (time, price) space; the projector converts to
 * pixels so drawings stay pinned through zoom / pan / resize / timeframe change.
 */
import type { AssetClass, Drawing, LineStyle } from "@/types";
import { getTool } from "./tools/ToolRegistry";
import { anchoredProjector } from "./coordinates/screenAnchor";
import { paneBottom, paneRight, timeScaleTop } from "./tools/plugins/axisLabels";
import { drawingToolSpansPanes } from "../../../types/drawingToolManifest";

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
  /** Long/Short "Default" Qty rounding: crypto keeps 3 decimals, the rest whole units. */
  assetClass?: AssetClass;
}

/** A paint that belongs on the price or time scale, outside the pane clip. */
export type AxisPaint = (g: CanvasRenderingContext2D) => void;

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
  /**
   * Height of the price pane, which starts at the canvas top. The canvas
   * reaches down over the indicator panes below it to the time scale; the
   * drawing body is clipped to this height (TradingView keeps drawings in
   * their pane). Omitted: the pane ends at the time scale.
   */
  paneHeight?: number;
  /** Active chart bar duration supplied by the composition root. */
  barIntervalSeconds?: number;
  /** Read-only market inputs for adapters whose pixels include live metrics. */
  market?: DrawingMarketContext;
  /**
   * Set by `renderDrawing` while the pane is clipped: axis badges queue here
   * (via `paintOnAxis`) and are painted on the scales after the clip is lifted.
   */
  axisPaints?: AxisPaint[];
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

/**
 * Render a single drawing. Caller sets strokeStyle/lineWidth defaults.
 *
 * TradingView clips drawing bodies at the pane edge: an extended line or ray
 * stops where the price and time scales begin. Once the scale sizes are known
 * the body is clipped to the pane, and the axis badges the tool queued with
 * `paintOnAxis` are painted on the scales after the clip is lifted.
 */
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
  const projected = anchoredProjector(d, proj);
  if (!proj.priceScaleWidth && !proj.timeScaleHeight) {
    adapter.render(g, d, projected, selected);
    return;
  }

  const axisPaints: AxisPaint[] = [];
  g.save();
  g.beginPath();
  // A tool that spans the panes (Vertical line) stops at the time scale only.
  const spansPanes = drawingToolSpansPanes(d.tool);
  g.rect(0, 0, paneRight(proj), spansPanes ? timeScaleTop(proj) : paneBottom(proj));
  g.clip();
  try {
    adapter.render(g, d, { ...projected, axisPaints }, selected);
  } finally {
    g.restore();
  }
  for (const paint of axisPaints) paint(g);
}
