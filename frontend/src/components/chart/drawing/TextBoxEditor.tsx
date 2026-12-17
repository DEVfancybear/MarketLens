"use client";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Drawing } from "@/types";
import { layoutTextBox } from "./tools/plugins/TextTool";

const PLACEHOLDER = "Add text";

interface TextBoxEditorProps {
  drawing: Drawing;
  /** Top-left corner of the text box in chart-overlay px (the drawing anchor). */
  x: number;
  y: number;
  onDraftChangeAction: (text: string) => void;
  onCommitAction: (text: string) => void;
}

/**
 * TradingView's Text tool editor (measured 2026-12-04): a borderless textarea
 * whose top-left is the click point, sized to its content (widest line + 2 px
 * padding per side, line height = font size), placeholder "Add text", inside a
 * 1 px blue box. Enter inserts a new line; Escape and clicking elsewhere both
 * keep the text. The box is laid out by the same code as the canvas text, so
 * the committed drawing appears exactly where the editor was.
 */
export function TextBoxEditor({
  drawing,
  x,
  y,
  onDraftChangeAction,
  onCommitAction,
}: TextBoxEditorProps) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const doneRef = useRef(false);
  const [text, setText] = useState(drawing.text ?? "");
  const textRef = useRef(text);
  useLayoutEffect(() => {
    textRef.current = text;
  }, [text]);

  const box = useMemo(
    () => layoutTextBox({ ...drawing, text: text || PLACEHOLDER }, x, y),
    [drawing, text, x, y],
  );

  const commit = useCallback(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    onCommitAction(textRef.current);
  }, [onCommitAction]);

  useEffect(() => {
    ref.current?.focus();
  }, []);

  useEffect(() => {
    // Clicks on the chart canvas are committed by DrawingLayer first (it also
    // swallows the click); this covers clicks anywhere else on the page.
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && ref.current?.contains(target)) return;
      commit();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [commit]);

  const wrap = drawing.textWrap === true;
  return (
    <textarea
      ref={ref}
      data-chart-ui
      data-inline-text-editor
      data-text-box-editor
      aria-label="Edit drawing text"
      placeholder={PLACEHOLDER}
      spellCheck={false}
      value={text}
      wrap={wrap ? "soft" : "off"}
      onChange={(event) => {
        const next = event.target.value;
        setText(next);
        onDraftChangeAction(next);
      }}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          commit();
        }
        event.stopPropagation();
      }}
      onBlur={commit}
      className="absolute z-100 resize-none appearance-none overflow-hidden border-0 bg-transparent outline-hidden placeholder:text-current placeholder:opacity-60"
      style={{
        left: box.x,
        top: box.y,
        // +1 px keeps the caret visible after the widest line.
        width: Math.ceil(box.w) + 1,
        height: Math.ceil(box.h),
        boxSizing: "border-box",
        padding: 2,
        margin: 0,
        border: 0,
        borderRadius: 0,
        outline: "1px solid #2962ff",
        outlineOffset: 0,
        background: "transparent",
        boxShadow: "none",
        color: drawing.textColor || drawing.color,
        caretColor: drawing.textColor || drawing.color,
        fontFamily: "var(--font-sans)",
        fontSize: box.fontSize,
        lineHeight: `${box.lineHeight}px`,
        fontWeight: drawing.bold ? 700 : 400,
        fontStyle: drawing.italic ? "italic" : "normal",
        whiteSpace: wrap ? "pre-wrap" : "pre",
        pointerEvents: "auto",
      }}
    />
  );
}
