"use client";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Drawing } from "@/types";
import { ADD_TEXT, layoutTextBlock, textFont, textMargin, type TextPlacement } from "./tools/plugins/attachedText";
import { layoutTextBox, TEXT_BOX_PADDING } from "./tools/plugins/TextTool";
import { lineBoxTop, textMeasurer } from "./tools/plugins/textMetrics";

/** Where the textarea stands, in chart-overlay px. */
export interface TextFramePosition {
  left: number;
  top: number;
  width: number;
  height: number;
  padding: number;
  fontSize: number;
  lineHeight: number;
  align: "left" | "center" | "right";
  wrap: boolean;
  /** The Text tool's own look: a blue box, the caret in the text's colour. */
  boxed: boolean;
  /** Turned around this point, relative to the frame. */
  turn?: { radians: number; x: number; y: number };
}

/** Room for the caret after the widest line. */
const CARET_PX = 1;

/** A new Text: the top-left corner of its box is the click point. */
export function standaloneTextFrame(drawing: Drawing, at: { x: number; y: number }, text: string): TextFramePosition {
  const box = layoutTextBox({ ...drawing, text: text || ADD_TEXT }, at.x, at.y);
  return {
    left: box.x,
    top: box.y,
    width: Math.ceil(box.w) + CARET_PX,
    height: Math.ceil(box.h),
    padding: TEXT_BOX_PADDING,
    fontSize: box.fontSize,
    lineHeight: box.lineHeight,
    align: "left",
    wrap: drawing.textWrap === true,
    boxed: true,
  };
}

/** The text of a line or shape: over the place the canvas gives it. */
export function attachedTextFrame(drawing: Drawing, placement: TextPlacement, text: string): TextFramePosition {
  const font = textFont(drawing);
  // Whole px, or the browser would round the place of the text once more.
  const padding = Math.round(textMargin(font.size));
  const block = layoutTextBlock(text || ADD_TEXT, font.size, placement, textMeasurer(font));
  const wrap = placement.wrapWidth !== undefined;
  const width = wrap ? placement.wrapWidth! + 2 * padding : Math.ceil(block.width) + CARET_PX;
  // The canvas rounds the place of each line; the textarea starts from the first.
  const [first] = block.lines;
  const start = { left: padding, center: width / 2, right: width - padding }[first.align];
  const left = first.x - start;
  const top = lineBoxTop(font, first.y) - padding;
  return {
    left,
    top,
    width,
    height: block.lines.length * font.size + 2 * padding,
    padding,
    fontSize: font.size,
    lineHeight: font.size,
    align: first.align,
    wrap,
    boxed: false,
    ...(placement.angle
      ? { turn: { radians: placement.angle, x: placement.x - left, y: placement.y - top } }
      : {}),
  };
}

interface TextBoxEditorProps {
  drawing: Drawing;
  initialText: string;
  frameOf: (text: string) => TextFramePosition;
  /** Enter keeps the text (a Fibonacci level); otherwise it starts a new line. */
  singleLine?: boolean;
  onDraftChangeAction: (text: string) => void;
  onCommitAction: (text: string) => void;
}

/**
 * TradingView's text editor on the chart (measured 2026-12-04 and 2026-12-22):
 * a borderless transparent textarea in place of the text, sized to its content,
 * placeholder "Add text", the caret after the text. Enter inserts a new line;
 * Escape and clicking elsewhere both keep the text. The frame is laid out by
 * the same code as the canvas text, so the text does not move when it is kept.
 */
export function TextBoxEditor({
  drawing,
  initialText,
  frameOf,
  singleLine = false,
  onDraftChangeAction,
  onCommitAction,
}: TextBoxEditorProps) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const doneRef = useRef(false);
  const [text, setText] = useState(initialText);
  const textRef = useRef(text);
  useLayoutEffect(() => {
    textRef.current = text;
  }, [text]);

  const frame = useMemo(() => frameOf(text), [frameOf, text]);

  const commit = useCallback(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    onCommitAction(textRef.current);
  }, [onCommitAction]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);

  useEffect(() => {
    // Clicks on the chart canvas are committed by DrawingLayer first; this
    // covers clicks anywhere else on the page.
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && ref.current?.contains(target)) return;
      commit();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [commit]);

  const color = drawing.textColor || drawing.color;
  return (
    <textarea
      ref={ref}
      data-chart-ui
      data-inline-text-editor
      data-text-box-editor
      aria-label="Edit drawing text"
      placeholder={ADD_TEXT}
      spellCheck={false}
      value={text}
      wrap={frame.wrap ? "soft" : "off"}
      onChange={(event) => {
        const typed = event.target.value;
        const next = singleLine ? typed.replace(/\s*\n\s*/g, " ") : typed;
        setText(next);
        onDraftChangeAction(next);
      }}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key === "Escape" || (singleLine && event.key === "Enter")) {
          event.preventDefault();
          commit();
        }
        event.stopPropagation();
      }}
      onBlur={commit}
      className={`absolute z-100 resize-none appearance-none overflow-hidden border-0 bg-transparent outline-hidden placeholder:text-current ${frame.boxed ? "placeholder:opacity-60" : "placeholder:opacity-50"}`}
      style={{
        left: frame.left,
        top: frame.top,
        width: frame.width,
        height: frame.height,
        transform: frame.turn && `rotate(${frame.turn.radians}rad)`,
        transformOrigin: frame.turn && `${frame.turn.x}px ${frame.turn.y}px`,
        boxSizing: "border-box",
        padding: frame.padding,
        margin: 0,
        border: 0,
        borderRadius: 0,
        outline: frame.boxed ? "1px solid #2962ff" : "none",
        outlineOffset: 0,
        background: "transparent",
        boxShadow: "none",
        color,
        caretColor: frame.boxed ? color : "var(--text)",
        fontFamily: "var(--font-sans)",
        fontSize: frame.fontSize,
        lineHeight: `${frame.lineHeight}px`,
        fontWeight: drawing.bold ? 700 : 400,
        fontStyle: drawing.italic ? "italic" : "normal",
        textAlign: frame.align,
        whiteSpace: frame.wrap ? "pre-wrap" : "pre",
        pointerEvents: "auto",
      }}
    />
  );
}
