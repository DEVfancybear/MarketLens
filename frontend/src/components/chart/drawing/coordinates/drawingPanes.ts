import type { Drawing } from "../../../../types/drawing";

/**
 * Drawings live in a chart pane, like TradingView's: a drawing made in an
 * indicator pane belongs to that indicator (`Drawing.ownerIndicatorId`) and
 * its points are values on the indicator's scale (measured on tradingview.com
 * 2026-12-17: a trend line drawn in the RSI pane had `ownerSource` = the RSI
 * study and prices 57.7 / 43.6; dragging a point into the price pane stopped
 * it at the RSI pane edge; removing RSI removed the line; merging RSI into
 * the price pane kept the line on the RSI scale).
 *
 * Drawing coordinates start at the price pane's top (negative above it: the
 * canvas reaches up over the panes above the price pane) and run down to the
 * time scale, so a pane is a horizontal band. Everything here is in CSS px.
 */
export interface DrawingPaneSpace {
  /** Top of the pane below the canvas top (negative for a pane above it). */
  top: number;
  height: number;
  /** Pane-local y of a value on the owner's scale. */
  toLocalY: (value: number) => number | null;
  /** Value on the owner's scale at a pane-local y. */
  valueAtLocalY: (y: number) => number | null;
}

export interface DrawingPaneResolver {
  /** The pane of an owner (undefined: the price series); null when not shown. */
  space(owner: string | undefined): DrawingPaneSpace | null;
  /** Owner of the pane under a canvas y; null outside every drawable pane. */
  ownerAt(y: number): { owner: string | undefined } | null;
  /** Changes when the panes of these owners move, resize or rescale (render memo). */
  signature(owners: Iterable<string>): string;
}

export type DrawingPaneProjector = (value: number) => number | null;

/** Indicators that own one of these drawings. */
export function drawingPaneOwners(drawings: readonly Pick<Drawing, "ownerIndicatorId">[]): Set<string> {
  const owners = new Set<string>();
  for (const drawing of drawings) {
    const owner = drawingPaneOwner(drawing);
    if (owner !== undefined) owners.add(owner);
  }
  return owners;
}

export function drawingPaneOwner(drawing: Pick<Drawing, "ownerIndicatorId">): string | undefined {
  const owner = drawing.ownerIndicatorId;
  return typeof owner === "string" && owner !== "" ? owner : undefined;
}

/** Canvas y of an owner's value: the pane-local y moved by the pane's top. */
export function paneCanvasProjector(space: DrawingPaneSpace): DrawingPaneProjector {
  return (value) => {
    const y = space.toLocalY(value);
    return y == null ? null : space.top + y;
  };
}

/**
 * Canvas toY of one drawing. Price-pane drawings keep the caller's toY (the
 * canvas starts at the price pane); an indicator drawing needs its pane, and
 * is not shown (null) while its indicator is off the chart.
 */
export function drawingCanvasToY(
  drawing: Pick<Drawing, "ownerIndicatorId">,
  toY: DrawingPaneProjector,
  panes: DrawingPaneResolver | null | undefined,
): DrawingPaneProjector | null {
  const owner = drawingPaneOwner(drawing);
  // The price pane is hidden while an indicator pane is maximized.
  if (owner === undefined) return !panes || panes.space(undefined) ? toY : null;
  const space = panes?.space(owner);
  return space ? paneCanvasProjector(space) : null;
}

/** True when the canvas y is inside the drawing's pane (TradingView hits a drawing only there). */
export function isInDrawingPane(
  drawing: Pick<Drawing, "ownerIndicatorId">,
  y: number,
  panes: DrawingPaneResolver | null | undefined,
): boolean {
  if (!panes) return drawingPaneOwner(drawing) === undefined;
  const space = panes.space(drawingPaneOwner(drawing));
  if (!space) return drawingPaneOwner(drawing) === undefined;
  return y >= space.top && y <= space.top + space.height;
}

/** Canvas y kept inside a pane (TradingView stops a dragged point at the pane edge). */
export function clampToPane(y: number, space: Pick<DrawingPaneSpace, "top" | "height">): number {
  return Math.min(space.top + space.height, Math.max(space.top, y));
}
