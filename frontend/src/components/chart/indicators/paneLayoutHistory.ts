import { getDefaultStore } from "jotai";
import type { Drawing, IndicatorConfig } from "@/types";
import {
  activeIndicatorsAtom,
  addDrawingAtom,
  editedDrawings,
  removeDrawingAtom,
  restoreIndicatorPanesAtom,
} from "@/store/chartStore";
import { drawingCommandManager } from "../drawing/history/CommandManager";
import { drawingPaneOwner } from "../drawing/coordinates/drawingPanes";

/**
 * Run a pane action (move, collapse/restore, delete) as one entry of the
 * chart's undo history, so Ctrl+Z / Ctrl+Y and the toolbar Undo / Redo
 * buttons reverse it as on TradingView. Maximize is a view state and is not
 * recorded (TradingView does not undo it either).
 *
 * `removedIndicatorIds`: indicators the action removes. Their drawings go
 * with them and come back on undo (tradingview.com 2026-12-17: removing RSI
 * removed the trend line drawn in its pane; Undo restored both).
 */
export function runUndoablePaneAction(
  label: string,
  action: () => void,
  removedIndicatorIds: readonly string[] = [],
): void {
  const store = getDefaultStore();
  const before: readonly IndicatorConfig[] = store.get(activeIndicatorsAtom);
  let after: readonly IndicatorConfig[] | null = null;
  const owners = new Set(removedIndicatorIds);
  let removedDrawings: Drawing[] = [];
  const removeOwnedDrawings = () => {
    if (owners.size === 0) return;
    removedDrawings = editedDrawings(store.get).filter((drawing) => {
      const owner = drawingPaneOwner(drawing);
      return owner !== undefined && owners.has(owner);
    });
    for (const drawing of removedDrawings) store.set(removeDrawingAtom, drawing.id);
  };
  drawingCommandManager.execute({
    label,
    execute() {
      removeOwnedDrawings();
      if (after == null) {
        action();
        after = store.get(activeIndicatorsAtom);
        return;
      }
      store.set(restoreIndicatorPanesAtom, { target: after, other: before });
    },
    undo() {
      store.set(restoreIndicatorPanesAtom, { target: before, other: after ?? [] });
      for (const drawing of removedDrawings) store.set(addDrawingAtom, drawing);
    },
  });
}
