import { closedBars } from "../../../../services/formingBar";

export interface RenderMemoState {
  drawingsHash: string;
  selectedDrawingId: string | null;
  selectedDrawingIdsHash: string;
  drawingsHidden: boolean;
  machineState: string;
  machineAnchorsSig: string;
  activeTool: string;
  drawColor: string;
  liveHash: string;
  hoveredId: string | null;
  /** Drawing that shows "+ Add text": it is painted anew, unlike a highlight. */
  textPromptId?: string | null;
  canvasW: number;
  canvasH: number;
  /** Price pane height: adding or resizing an indicator pane moves the clip. */
  paneHeight: number;
  /** Place and scale of the indicator panes that hold drawings. */
  panesSignature?: string;
  barIntervalSeconds: number;
  /** Referential revision supplied by the composition root. */
  marketContext: object | undefined;
}

/**
 * Candles handed to drawing renderers (`proj.market.candles`). The render
 * memo compares the market context by identity, so a new candle array on
 * every live tick repainted every drawing. When the bar times are unchanged
 * (a forming-bar tick) and no visible drawing reads candle values
 * (`readsCandleValues` on its adapter), the previous array is equivalent
 * for every renderer and is kept, so nothing repaints.
 */
export function drawingMarketCandles<T extends { time: number }>(
  previous: readonly T[] | null,
  next: readonly T[],
  readsCandleValues: boolean,
): readonly T[] {
  if (readsCandleValues || previous === null || previous === next) return next;
  if (previous.length !== next.length) return next;
  if (closedBars(previous) === closedBars(next)) return previous;
  for (let index = 0; index < next.length; index += 1) {
    const before = previous[index];
    const after = next[index];
    if (before !== after && before.time !== after.time) return next;
  }
  return previous;
}

export function selectedIdsHash(ids: Set<string> | undefined): string {
  if (!ids || ids.size === 0) return "-";
  return [...ids].sort().join(",");
}

export function sameRenderMemoState(
  a: RenderMemoState,
  b: RenderMemoState,
): boolean {
  return (
    a.drawingsHash === b.drawingsHash &&
    a.selectedDrawingId === b.selectedDrawingId &&
    a.selectedDrawingIdsHash === b.selectedDrawingIdsHash &&
    a.drawingsHidden === b.drawingsHidden &&
    a.machineState === b.machineState &&
    a.machineAnchorsSig === b.machineAnchorsSig &&
    a.activeTool === b.activeTool &&
    a.drawColor === b.drawColor &&
    a.liveHash === b.liveHash &&
    a.hoveredId === b.hoveredId &&
    (a.textPromptId ?? null) === (b.textPromptId ?? null) &&
    a.canvasW === b.canvasW &&
    a.canvasH === b.canvasH &&
    a.paneHeight === b.paneHeight &&
    (a.panesSignature ?? "") === (b.panesSignature ?? "") &&
    a.barIntervalSeconds === b.barIntervalSeconds &&
    a.marketContext === b.marketContext
  );
}
