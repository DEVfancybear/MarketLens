"use client";
import { useMemo, useSyncExternalStore } from "react";
import {
  drawingCommandManager,
  type CommandManager,
  type CommandHistorySnapshot,
  BatchMoveDrawingsCommand,
  MoveDrawingCommand,
  DeleteDrawingCommand,
  type BatchDrawingUpdate,
  type Command,
  type DrawingMoveChange,
} from "../history/CommandManager";
import type { Drawing, Point } from "@/types";

export interface UseCommandHistory {
  manager: CommandManager;
  /** Schedule a move commit (called on pointerup after drag). */
  commitMove: (id: string, newPoints: Point[], oldPoints: Point[]) => void;
  /** Commit a group move/resize with one atomic write and one history entry. */
  commitMoves: (changes: readonly DrawingMoveChange[]) => void;
  /** Schedule a delete commit. */
  commitDelete: (drawing: Drawing, addFn: (d: Drawing) => void) => void;
  /** Execute a generic command. */
  execute: (cmd: Command) => void;
  undo: () => void;
  redo: () => void;
}

export function useCommandHistory(
  addDrawing: (d: Drawing) => void,
  removeDrawing: (id: string) => void,
  updateDrawing: (arg: { id: string; patch: Partial<Drawing> }) => void,
  updateDrawings?: BatchDrawingUpdate,
): UseCommandHistory {
  // The setters are `useSetAtom` functions (stable), so this object is too.
  return useMemo(() => {
    const commitMove = (id: string, newPoints: Point[], oldPoints: Point[]) => {
      drawingCommandManager.execute(
        new MoveDrawingCommand(updateDrawing, id, newPoints, oldPoints),
      );
    };

    const commitMoves = (changes: readonly DrawingMoveChange[]) => {
      if (changes.length === 0) return;
      const updateBatch: BatchDrawingUpdate = updateDrawings ?? ((updates) => {
        for (const update of updates) updateDrawing(update);
      });
      drawingCommandManager.execute(
        new BatchMoveDrawingsCommand(updateBatch, changes),
      );
    };

    const commitDelete = (drawing: Drawing, addFn: (d: Drawing) => void) => {
      drawingCommandManager.execute(
        new DeleteDrawingCommand(addFn, removeDrawing, drawing),
      );
    };

    const execute = (cmd: Command) => {
      drawingCommandManager.execute(cmd);
    };

    return {
      manager: drawingCommandManager,
      commitMove,
      commitMoves,
      commitDelete,
      execute,
      undo: () => drawingCommandManager.undo(),
      redo: () => drawingCommandManager.redo(),
    };
  }, [removeDrawing, updateDrawing, updateDrawings]);
}

const subscribeToDrawingHistory = (listener: () => void) =>
  drawingCommandManager.subscribe(listener);
const readDrawingHistory = () => drawingCommandManager.getSnapshot();

/**
 * Reactive undo/redo availability for toolbar buttons. Re-renders only when
 * the shared drawing history actually changes (execute / undo / redo / clear),
 * independent of drawing data or pointer activity.
 */
export function useCommandHistoryState(): CommandHistorySnapshot {
  return useSyncExternalStore(
    subscribeToDrawingHistory,
    readDrawingHistory,
    readDrawingHistory,
  );
}
