/**
 * Command pattern for undo/redo support.
 *
 * Every mutating drawing operation is encapsulated as a Command
 * with execute() and undo(). The CommandManager maintains two stacks:
 * undoStack (past) and redoStack (future).
 *
 * Snapshots are NOT used — each command stores only the delta.
 */
import type { Drawing, Point } from "@/types";
import { uid } from "../../../../utils/id";

export interface Command {
  /** Human-readable label (for UI display). */
  readonly label: string;
  /** Apply the command. */
  execute(): void;
  /** Reverse the command. */
  undo(): void;
}

/** Immutable view of the history, safe to return from useSyncExternalStore. */
export interface CommandHistorySnapshot {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly undoLabel: string | null;
}

/** The chart (and symbol) an edit was made on. */
export interface CommandContext {
  readonly symbol: string;
  readonly layoutId: string;
  readonly chartId: string;
}

/** Tells the history which chart is active and applies a step on another one. */
export interface CommandContextHost {
  read(): CommandContext;
  /** Run `action` with every drawing write going to `context`. */
  runIn(context: CommandContext, action: () => void): void;
}

interface HistoryEntry {
  readonly command: Command;
  readonly context: CommandContext | null;
}

interface History {
  undo: HistoryEntry[];
  redo: HistoryEntry[];
}

/**
 * One history per layout scope (a chart tab), shared by the charts of that
 * layout. A step always applies to the chart and symbol it was made on, even
 * when another chart is active by then.
 */
export class CommandManager {
  private readonly histories = new Map<string, History>();
  private host: CommandContextHost | null = null;
  private maxSize: number;
  private readonly listeners = new Set<() => void>();
  private snapshot: CommandHistorySnapshot = {
    canUndo: false,
    canRedo: false,
    undoLabel: null,
  };

  constructor(maxSize = 200) {
    this.maxSize = maxSize;
  }

  bindHost(host: CommandContextHost): void {
    this.host = host;
  }

  /** Publish the history of the layout that is open now. */
  refresh(): void {
    this.notify();
  }

  private get history(): History {
    const key = this.host?.read().layoutId ?? "";
    let history = this.histories.get(key);
    if (!history) {
      history = { undo: [], redo: [] };
      this.histories.set(key, history);
    }
    return history;
  }

  private apply({ context }: HistoryEntry, action: () => void): void {
    if (context && this.host) this.host.runIn(context, action);
    else action();
  }

  /**
   * Observe history changes (execute / undo / redo / clear). Returns the
   * unsubscribe function, matching the useSyncExternalStore contract.
   */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Stable snapshot; a new object is created only when the state changes. */
  getSnapshot(): CommandHistorySnapshot {
    return this.snapshot;
  }

  private notify(): void {
    const next: CommandHistorySnapshot = {
      canUndo: this.canUndo,
      canRedo: this.canRedo,
      undoLabel: this.lastUndoLabel,
    };
    const prev = this.snapshot;
    if (
      prev.canUndo === next.canUndo &&
      prev.canRedo === next.canRedo &&
      prev.undoLabel === next.undoLabel
    ) {
      return;
    }
    this.snapshot = next;
    for (const listener of this.listeners) listener();
  }

  /** Execute a command and push it onto the undo stack. */
  execute(cmd: Command): void {
    const { history } = this;
    const context = this.host?.read() ?? null;
    cmd.execute();
    history.undo.push({ command: cmd, context });
    if (history.undo.length > this.maxSize) {
      history.undo.shift(); // drop oldest
    }
    history.redo = []; // new action invalidates redo
    this.notify();
  }

  /** Undo the last command. */
  undo(): boolean {
    const { history } = this;
    const entry = history.undo.pop();
    if (!entry) return false;
    this.apply(entry, () => entry.command.undo());
    history.redo.push(entry);
    this.notify();
    return true;
  }

  /** Redo the last undone command. */
  redo(): boolean {
    const { history } = this;
    const entry = history.redo.pop();
    if (!entry) return false;
    this.apply(entry, () => entry.command.execute());
    history.undo.push(entry);
    this.notify();
    return true;
  }

  get canUndo(): boolean {
    return this.history.undo.length > 0;
  }
  get canRedo(): boolean {
    return this.history.redo.length > 0;
  }

  /** Clear all history. */
  clear(): void {
    this.histories.clear();
    this.notify();
  }

  /** Get the last command label (for UI). */
  get lastUndoLabel(): string | null {
    return this.history.undo.at(-1)?.command.label ?? null;
  }
}

// ---- Built-in command types ----

/** Creates a new drawing. Undo removes it; redo brings back the same object. */
export class CreateDrawingCommand implements Command {
  readonly label = "Create Drawing";
  constructor(
    /** Returns the stored drawing (completed points, owner), when it has one. */
    private addFn: (d: Drawing) => unknown,
    private removeFn: (id: string) => void,
    private drawing: Drawing,
  ) {}
  execute() {
    const stored = this.addFn(this.drawing) as Drawing | undefined;
    if (stored?.id === this.drawing.id) this.drawing = stored;
  }
  undo() {
    this.removeFn(this.drawing.id);
  }
}

/** Removes a drawing. Undo recreates it. */
export class DeleteDrawingCommand implements Command {
  readonly label = "Delete Drawing";
  constructor(
    private addFn: (d: Drawing) => void,
    private removeFn: (id: string) => void,
    private drawing: Drawing,
  ) {}
  execute() {
    this.removeFn(this.drawing.id);
  }
  undo() {
    this.addFn(this.drawing);
  }
}

/** Deletes several drawings as one undo/redo transaction. */
export class DeleteDrawingsCommand implements Command {
  readonly label = "Delete Drawings";
  constructor(
    private addFn: (drawing: Drawing) => void,
    private removeFn: (id: string) => void,
    private drawings: readonly Drawing[],
    private onExecute?: () => void,
    private onUndo?: () => void,
  ) {}
  execute() {
    for (const drawing of this.drawings) this.removeFn(drawing.id);
    this.onExecute?.();
  }
  undo() {
    for (const drawing of [...this.drawings].sort(
      (a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0),
    )) {
      this.addFn(drawing);
    }
    this.onUndo?.();
  }
}

/** Moves/resizes a drawing (point change). Undo restores original points. */
export class MoveDrawingCommand implements Command {
  readonly label = "Move Drawing";
  constructor(
    private updateFn: (arg: { id: string; patch: Partial<Drawing> }) => void,
    private drawingId: string,
    private newPoints: Point[],
    private oldPoints: Point[],
  ) {}
  execute() {
    this.updateFn({ id: this.drawingId, patch: { points: this.newPoints } });
  }
  undo() {
    this.updateFn({ id: this.drawingId, patch: { points: this.oldPoints } });
  }
}

/** One patch in an atomic drawing collection write. */
export interface DrawingPatchUpdate {
  id: string;
  patch: Partial<Drawing>;
}

/** The committed and previous state for one member of a transform gesture. */
export interface DrawingMoveChange {
  id: string;
  newPatch: Partial<Drawing>;
  oldPatch: Partial<Drawing>;
}

export type BatchDrawingUpdate = (
  updates: readonly DrawingPatchUpdate[],
) => void;

/**
 * Moves/resizes one or more drawings with one store write and one history step.
 * Full patches are retained so tool-specific geometry (for example Gann ratio)
 * round-trips together with points.
 */
export class BatchMoveDrawingsCommand implements Command {
  readonly label: string;

  constructor(
    private updateBatchFn: BatchDrawingUpdate,
    private changes: readonly DrawingMoveChange[],
    label?: string,
  ) {
    this.label = label ?? (changes.length === 1 ? "Move Drawing" : "Move Drawings");
  }

  execute() {
    this.updateBatchFn(this.changes.map(({ id, newPatch }) => ({
      id,
      patch: newPatch,
    })));
  }

  undo() {
    this.updateBatchFn(this.changes.map(({ id, oldPatch }) => ({
      id,
      patch: oldPatch,
    })));
  }
}

/** Duplicates a drawing. Undo removes the copy. */
export class DuplicateDrawingCommand implements Command {
  readonly label = "Duplicate Drawing";
  private copyId: string | null = null;
  constructor(
    /** Adds a copy to the active chart (see `AddDrawingRequest.copy`). */
    private addFn: (d: Drawing) => void,
    private removeFn: (id: string) => void,
    private sourceDrawing: Drawing,
    /** Invoked with the created copy right after it's added — e.g. to select it. */
    private onCreated?: (copy: Drawing) => void,
  ) {}
  execute() {
    // One id for the copy's whole life: later steps (a move) refer to it on redo.
    this.copyId ??= uid("dw");
    const copy: Drawing = {
      ...this.sourceDrawing,
      id: this.copyId,
      points: this.sourceDrawing.points.map((p) => ({ ...p })),
    };
    this.addFn(copy);
    this.onCreated?.(copy);
  }
  undo() {
    if (this.copyId) this.removeFn(this.copyId);
  }
}

/** Changes drawing properties (color, style, locked, hidden, etc.). */
export class PropertyChangeCommand implements Command {
  readonly label = "Change Properties";
  constructor(
    private updateFn: (arg: { id: string; patch: Partial<Drawing> }) => void,
    private drawingId: string,
    private newProps: Partial<Drawing>,
    private oldProps: Partial<Drawing>,
  ) {}
  execute() {
    this.updateFn({ id: this.drawingId, patch: this.newProps });
  }
  undo() {
    this.updateFn({ id: this.drawingId, patch: this.oldProps });
  }
}

export interface DrawingPropertyChange {
  id: string;
  newProps: Partial<Drawing>;
  oldProps: Partial<Drawing>;
}

/** Applies a multi-object mutation as one undo/redo history entry. */
export class BatchPropertyChangeCommand implements Command {
  constructor(
    private updateFn: (arg: { id: string; patch: Partial<Drawing> }) => void,
    private changes: readonly DrawingPropertyChange[],
    readonly label = "Change Objects",
    private batchUpdateFn?: BatchDrawingUpdate,
  ) {}
  execute() {
    if (this.batchUpdateFn) {
      this.batchUpdateFn(this.changes.map((change) => ({
        id: change.id,
        patch: change.newProps,
      })));
      return;
    }
    for (const change of this.changes) {
      this.updateFn({ id: change.id, patch: change.newProps });
    }
  }
  undo() {
    if (this.batchUpdateFn) {
      this.batchUpdateFn([...this.changes].reverse().map((change) => ({
        id: change.id,
        patch: change.oldProps,
      })));
      return;
    }
    for (const change of [...this.changes].reverse()) {
      this.updateFn({ id: change.id, patch: change.oldProps });
    }
  }
}

/**
 * Records a property edit that has already been previewed in the store.
 * The first execute is intentionally a no-op; redo applies the committed state.
 */
export class PreviewedPropertyChangeCommand implements Command {
  readonly label = "Change Properties";
  private recorded = false;
  constructor(
    private updateFn: (arg: { id: string; patch: Partial<Drawing> }) => void,
    private drawingId: string,
    private newProps: Partial<Drawing>,
    private oldProps: Partial<Drawing>,
  ) {}
  execute() {
    if (!this.recorded) {
      this.recorded = true;
      return;
    }
    this.updateFn({ id: this.drawingId, patch: this.newProps });
  }
  undo() {
    this.updateFn({ id: this.drawingId, patch: this.oldProps });
  }
}

/** One history shared by chart interactions and settings transactions. */
export const drawingCommandManager = new CommandManager();
