import type { Drawing, Point } from "../../../../types/drawing";
import {
  defaultMove,
  defaultMoveAnchor,
  getTool,
  type DrawingAdapterInteractionContext,
} from "../tools/ToolRegistry";

export type TransformMode = "move" | "resize";

function clonePoints(points: readonly Point[]): Point[] {
  return points.map((point) => ({ ...point }));
}

export interface TransformSessionOptions {
  drawing: Drawing;
  dragStart: Point;
  anchorIndex: number;
  mode: TransformMode;
  selectedDrawings?: readonly Drawing[];
  adapterContext?: DrawingAdapterInteractionContext;
}

/** Owns immutable drag snapshots and produces transient geometry per sample. */
export class TransformSession {
  readonly drawingId: string;
  readonly tool: Drawing["tool"];
  readonly dragStart: Point;
  readonly anchorIndex: number;
  readonly mode: TransformMode;
  readonly primaryOriginal: Point[];
  private readonly originals = new Map<string, Point[]>();
  private readonly adapterContext?: DrawingAdapterInteractionContext;

  constructor(options: TransformSessionOptions) {
    this.drawingId = options.drawing.id;
    this.tool = options.drawing.tool;
    this.dragStart = { ...options.dragStart };
    this.anchorIndex = options.anchorIndex;
    this.mode = options.mode;
    this.adapterContext = options.adapterContext;
    this.primaryOriginal = clonePoints(options.drawing.points);
    for (const drawing of options.selectedDrawings ?? []) {
      this.originals.set(drawing.id, clonePoints(drawing.points));
    }
  }

  get isMulti(): boolean {
    return this.originals.size > 1 && this.originals.has(this.drawingId);
  }

  get multiOriginals(): ReadonlyMap<string, Point[]> {
    return this.originals;
  }

  originalPointsFor(id: string): Point[] | undefined {
    const points = this.originals.get(id);
    if (points) return clonePoints(points);
    return id === this.drawingId ? clonePoints(this.primaryOriginal) : undefined;
  }

  hasChanged(id: string, points: readonly Point[]): boolean {
    const original = this.originals.get(id) ??
      (id === this.drawingId ? this.primaryOriginal : undefined);
    return !original || original.length !== points.length || original.some(
      (point, index) =>
        point.time !== points[index]?.time || point.price !== points[index]?.price,
    );
  }

  /** Convert a snapped primary-anchor target back into the drag pointer space. */
  pointerAdjustedForSnap(pointer: Point, snap: (point: Point) => Point): Point {
    if (this.mode === "resize") return snap(pointer);
    const reference = this.primaryOriginal[0];
    if (!reference) return pointer;
    const translatedReference = {
      time: reference.time + pointer.time - this.dragStart.time,
      price: reference.price + pointer.price - this.dragStart.price,
    };
    const snappedReference = snap(translatedReference);
    // Apply only the correction the snap introduced. Recomputing
    // `dragStart + snapped - reference` drifts by one ulp even when nothing
    // snapped, which turned a motionless click into a committed "move".
    return {
      time: pointer.time + (snappedReference.time - translatedReference.time),
      price: pointer.price + (snappedReference.price - translatedReference.price),
    };
  }

  update(pointer: Point): Map<string, Point[]> {
    if (this.isMulti) {
      const result = new Map<string, Point[]>();
      for (const [id, points] of this.originals) {
        result.set(id, defaultMove(
          points,
          pointer,
          this.dragStart,
          this.adapterContext,
        ));
      }
      return result;
    }

    const adapter = getTool(this.tool);
    const points = this.mode === "resize" && this.anchorIndex >= 0
      ? adapter
        ? adapter.moveAnchor(
            this.primaryOriginal,
            this.anchorIndex,
            pointer,
            this.adapterContext,
          )
        : defaultMoveAnchor(this.primaryOriginal, this.anchorIndex, pointer)
      : adapter
        ? adapter.move(
            this.primaryOriginal,
            pointer,
            this.dragStart,
            this.adapterContext,
          )
        : defaultMove(
            this.primaryOriginal,
            pointer,
            this.dragStart,
            this.adapterContext,
          );
    return new Map([[this.drawingId, points]]);
  }
}
