import { getDefaultStore } from "jotai";
import type { IndicatorConfig } from "@/types";
import { activeIndicatorsAtom, restoreIndicatorPanesAtom } from "@/store/chartStore";
import { drawingCommandManager } from "../drawing/history/CommandManager";

/**
 * Run a pane action (move, collapse/restore, delete) as one entry of the
 * chart's undo history, so Ctrl+Z / Ctrl+Y and the toolbar Undo / Redo
 * buttons reverse it as on TradingView. Maximize is a view state and is not
 * recorded (TradingView does not undo it either).
 */
export function runUndoablePaneAction(label: string, action: () => void): void {
  const store = getDefaultStore();
  const before: readonly IndicatorConfig[] = store.get(activeIndicatorsAtom);
  let after: readonly IndicatorConfig[] | null = null;
  drawingCommandManager.execute({
    label,
    execute() {
      if (after == null) {
        action();
        after = store.get(activeIndicatorsAtom);
        return;
      }
      store.set(restoreIndicatorPanesAtom, { target: after, other: before });
    },
    undo() {
      store.set(restoreIndicatorPanesAtom, { target: before, other: after ?? [] });
    },
  });
}
