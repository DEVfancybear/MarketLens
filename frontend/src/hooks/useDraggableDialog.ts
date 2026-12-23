"use client";

import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { flushSync } from "react-dom";

type Point = { x: number; y: number };
type Size = { width: number; height: number };
type Bounds = Size;

export type DialogPosition = { left: number; top: number };

export type DraggableDialogOptions = {
  boundsMargin?: number;
  initialPosition?: () => DialogPosition | null;
  /** Lowest top edge shown for now. The chosen position is kept and comes back with the room. */
  maxTop?: number;
  /** Called once when the user releases a drag that moved, with the final position. */
  onDragEnd?: (position: DialogPosition) => void;
};

const DEFAULT_BOUNDS_MARGIN = 0;
/** A dialog that leaves no more of the window's height than this is as tall as it can be
 *  (max-height: 100dvh - 40px) and stands in the middle. */
const FULL_HEIGHT_REST = 40;
const INTERACTIVE_SELECTOR =
  "button,input,textarea,select,a,[role='button'],[data-dialog-no-drag]";

function viewportBounds(): Bounds {
  if (typeof window === "undefined") return { width: 0, height: 0 };
  return { width: window.innerWidth, height: window.innerHeight };
}

function dragIsEnabled(): boolean {
  if (typeof window === "undefined") return false;
  return window.innerWidth >= 1100 && !window.matchMedia("(pointer: coarse)").matches;
}

export function clampDialogPosition(
  position: DialogPosition,
  dialogSize: Size,
  bounds: Bounds,
  margin = DEFAULT_BOUNDS_MARGIN,
): DialogPosition {
  const maxLeft = Math.max(margin, bounds.width - dialogSize.width - margin);
  const maxTop = Math.max(margin, bounds.height - dialogSize.height - margin);
  return {
    left: Math.min(Math.max(position.left, margin), maxLeft),
    top: Math.min(Math.max(position.top, margin), maxTop),
  };
}

/**
 * Where a dialog goes when it or the window changes size (TradingView, 2026-12-22): its corner
 * stays, and it moves only as far as needed to be in the window again.
 */
export function fitDialogPosition(
  position: DialogPosition,
  dialogSize: Size,
  bounds: Bounds,
  margin = DEFAULT_BOUNDS_MARGIN,
): DialogPosition {
  const next = clampDialogPosition(position, dialogSize, bounds, margin);
  const rest = bounds.height - dialogSize.height;
  if (rest <= FULL_HEIGHT_REST) next.top = Math.max(margin, Math.round(rest / 2));
  return next.left === position.left && next.top === position.top ? position : next;
}

/** `position`, moved up to `maxTop` where it is lower; never above the window's margin. */
export function keepAbove(position: DialogPosition, maxTop: number, margin = DEFAULT_BOUNDS_MARGIN): DialogPosition {
  return position.top <= maxTop ? position : { ...position, top: Math.max(margin, maxTop) };
}

function elementSize(element: HTMLElement): Size {
  const rect = element.getBoundingClientRect();
  return { width: rect.width, height: rect.height };
}

export function isDialogInteractiveTarget(target: EventTarget | null): boolean {
  const maybeElement = target as { closest?: (selector: string) => unknown } | null;
  return (
    typeof maybeElement?.closest === "function" &&
    !!maybeElement.closest(INTERACTIVE_SELECTOR)
  );
}

export function useDraggableDialog(options: DraggableDialogOptions = {}) {
  const { boundsMargin = DEFAULT_BOUNDS_MARGIN, initialPosition, maxTop = Infinity, onDragEnd } = options;
  const onDragEndRef = useRef(onDragEnd);
  useLayoutEffect(() => {
    onDragEndRef.current = onDragEnd;
  }, [onDragEnd]);
  const dialogElementRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    pointerId: number;
    pointerStart: Point;
    dialogStart: DialogPosition;
    dialogSize: Size;
    last: DialogPosition;
  } | null>(null);
  const [chosen, setPosition] = useState<DialogPosition | null>(null);
  const position = useMemo(() => chosen && keepAbove(chosen, maxTop, boundsMargin), [chosen, maxTop, boundsMargin]);
  const [dragging, setDragging] = useState(false);

  // Runs when the dialog appears and, through its cleanup, when it goes: a component that stays
  // mounted while its dialog is closed opens it in its first place again, not where it was dragged.
  const dialogRef = useCallback(
    (element: HTMLDivElement | null) => {
      dialogElementRef.current = element;
      if (!element) return;
      if (dragIsEnabled()) {
        const { left, top } = element.getBoundingClientRect();
        // Whole pixels: a centred dialog of odd size would be painted blurred.
        const opened = initialPosition?.() ?? { left: Math.round(left), top: Math.round(top) };
        setPosition(clampDialogPosition(opened, elementSize(element), viewportBounds(), boundsMargin));
      }
      const keepInView = () =>
        setPosition(
          (current) =>
            current && fitDialogPosition(current, elementSize(element), viewportBounds(), boundsMargin),
        );
      // In the frame of the new size, so a taller tab is never painted outside the window first.
      const observer = new ResizeObserver(() => flushSync(keepInView));
      observer.observe(element);
      window.addEventListener("resize", keepInView);
      return () => {
        observer.disconnect();
        window.removeEventListener("resize", keepInView);
        dialogElementRef.current = null;
        setPosition(null);
      };
    },
    [boundsMargin, initialPosition],
  );

  const onPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      if (
        !dragIsEnabled() ||
        event.button !== 0 ||
        isDialogInteractiveTarget(event.target)
      ) return;
      const element = dialogElementRef.current;
      if (!element) return;

      const rect = element.getBoundingClientRect();
      const start = position ?? { left: rect.left, top: rect.top };
      dragRef.current = {
        pointerId: event.pointerId,
        pointerStart: { x: event.clientX, y: event.clientY },
        dialogStart: start,
        dialogSize: { width: rect.width, height: rect.height },
        last: start,
      };
      setPosition(start);
      setDragging(true);
      event.currentTarget.setPointerCapture(event.pointerId);
      event.preventDefault();
    },
    [position],
  );

  const onPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const drag = dragRef.current;
      if (!drag || event.pointerId !== drag.pointerId) return;
      const next = {
        left: drag.dialogStart.left + event.clientX - drag.pointerStart.x,
        top: drag.dialogStart.top + event.clientY - drag.pointerStart.y,
      };
      drag.last = keepAbove(
        clampDialogPosition(next, drag.dialogSize, viewportBounds(), boundsMargin),
        maxTop,
        boundsMargin,
      );
      setPosition(drag.last);
    },
    [boundsMargin, maxTop],
  );

  const finishDrag = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag || event.pointerId !== drag.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (
      drag.last.left !== drag.dialogStart.left ||
      drag.last.top !== drag.dialogStart.top
    ) {
      onDragEndRef.current?.(drag.last);
    }
  }, []);

  const dialogStyle = useMemo<CSSProperties>(
    () =>
      position
        ? {
            position: "fixed",
            left: position.left,
            top: position.top,
            margin: 0,
          }
        : {},
    [position],
  );

  return {
    dialogRef,
    /** The open dialog's element, for focus. */
    dialogElementRef,
    dialogStyle,
    dragHandleProps: {
      onPointerDown,
      onPointerMove,
      onPointerUp: finishDrag,
      onPointerCancel: finishDrag,
    },
    dragHandleClassName: dragging ? "cursor-grabbing select-none" : "cursor-move",
    dragging,
  };
}
