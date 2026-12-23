import type { Drawing, Point } from "../../../../types/drawing";
import { fibFontSize, fibLevelColor, resolvedFibLevels } from "../tools/plugins/fibGeometry";
import { levelTextPatch } from "../tools/plugins/fibLevelTexts";
import type { ClickedText } from "./SelectionSession";

export type TextEditOutcome =
  | { kind: "create"; placeholderId: string; drawing: Drawing }
  | { kind: "update"; drawingId: string; before: Partial<Drawing>; after: Partial<Drawing> }
  | { kind: "cancel-create"; placeholderId: string }
  | { kind: "close" };

export class TextEditSession {
  private constructor(
    readonly drawing: Drawing,
    /** Attached: over the text where the canvas paints it. Standalone: a box of its own at the click. */
    readonly editorKind: "standalone" | "attached",
    readonly draftText: string,
    readonly screenPoint?: { x: number; y: number },
    /** Row of the Fibonacci level whose text it is. */
    readonly level?: number,
    /** Just placed: it gets into the history with its text. */
    readonly isNew = editorKind === "standalone",
  ) {}

  static standalone(
    drawing: Drawing,
    screenPoint: { x: number; y: number },
  ): TextEditSession {
    return new TextEditSession(drawing, "standalone", drawing.text ?? "", screenPoint);
  }

  static attached(drawing: Drawing, level?: number): TextEditSession {
    return new TextEditSession(drawing, "attached", textOf(drawing, level), undefined, level);
  }

  /** A Text just placed; without a text it stays until it is deselected. */
  static placed(drawing: Drawing): TextEditSession {
    return new TextEditSession(drawing, "attached", "", undefined, undefined, true);
  }

  get drawingId(): string {
    return this.drawing.id;
  }

  get initialText(): string {
    return textOf(this.drawing, this.level);
  }

  /** The drawing with the font and colour of the text: a level's has that of its label. */
  get styled(): Drawing {
    if (this.level === undefined) return this.drawing;
    const row = resolvedFibLevels(this.drawing)[this.level];
    return {
      ...this.drawing,
      fontSize: fibFontSize(this.drawing),
      bold: false,
      italic: false,
      textColor: row && fibLevelColor(this.drawing, row),
    };
  }

  /** The change that gives the drawing this text. */
  patch(text: string): Partial<Drawing> {
    return this.level === undefined ? { text } : levelTextPatch(this.drawing, this.level, text);
  }

  withDraft(draftText: string): TextEditSession {
    return new TextEditSession(this.drawing, this.editorKind, draftText, this.screenPoint, this.level, this.isNew);
  }

  /** Keeps the text; a line or shape can lose it. */
  finish(text = this.draftText): TextEditOutcome {
    const nextText = text.trim();
    if (this.isNew && nextText) {
      return {
        kind: "create",
        placeholderId: this.drawing.id,
        drawing: { ...this.drawing, text: nextText, points: clonePoints(this.drawing.points) },
      };
    }
    if (this.editorKind === "standalone") return { kind: "cancel-create", placeholderId: this.drawing.id };
    if (nextText === this.initialText) return { kind: "close" };
    return {
      kind: "update",
      drawingId: this.drawing.id,
      before: this.level === undefined ? { text: this.initialText } : { fibLevels: this.drawing.fibLevels },
      after: this.patch(nextText),
    };
  }

  cancel(): TextEditOutcome {
    return this.isNew
      ? { kind: "cancel-create", placeholderId: this.drawing.id }
      : { kind: "close" };
  }
}

const textOf = (drawing: Drawing, level?: number) =>
  (level === undefined ? drawing.text : resolvedFibLevels(drawing)[level]?.text) ?? "";

function clonePoints(points: readonly Point[]): Point[] {
  return points.map((point) => ({ ...point }));
}
