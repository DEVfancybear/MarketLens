"use client";
import { useRef, useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { setSymbolDetailsAtom, symbolDetailsAtom } from "@/store/uiStore";
import { clamp } from "@/utils/math";

/** TradingView's smallest heights: the header of each part stays visible. */
const MIN_TOP = 48;
const MIN_BOTTOM = 52;
const KEY_STEP = 16;

/**
 * Watchlist above symbol details with a draggable edge, like TradingView's
 * widget bar. The share of the height is kept, not the pixels, so both parts
 * follow the window.
 */
export function SidebarSplit({ top, bottom }: { top: React.ReactNode; bottom: React.ReactNode }) {
  const { ratio } = useAtomValue(symbolDetailsAtom);
  const update = useSetAtom(setSymbolDetailsAtom);
  const rootRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const grip = useRef<{ y: number; height: number } | null>(null);
  // Saved once, when the drag ends.
  const [dragRatio, setDragRatio] = useState<number | null>(null);
  const shown = dragRatio ?? ratio;

  const ratioFor = (height: number) => {
    const total = rootRef.current?.clientHeight ?? 0;
    if (total <= MIN_TOP + MIN_BOTTOM) return ratio;
    return clamp(height, MIN_BOTTOM, total - MIN_TOP) / total;
  };
  const endDrag = () => {
    grip.current = null;
    if (dragRatio !== null) update({ ratio: dragRatio });
    setDragRatio(null);
  };

  return (
    <div ref={rootRef} className="sd-split">
      <div className="sd-split-top">{top}</div>
      <div ref={bottomRef} className="sd-split-bottom" style={{ height: `${shown * 100}%` }}>
        <div
          className="sd-split-handle"
          role="separator"
          tabIndex={0}
          aria-orientation="horizontal"
          aria-label="Resize symbol details"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(shown * 100)}
          data-active={dragRatio !== null || undefined}
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.preventDefault();
            event.currentTarget.setPointerCapture(event.pointerId);
            grip.current = { y: event.clientY, height: bottomRef.current?.offsetHeight ?? 0 };
          }}
          onPointerMove={(event) => {
            if (!grip.current) return;
            setDragRatio(ratioFor(grip.current.height + grip.current.y - event.clientY));
          }}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onKeyDown={(event) => {
            const step = event.key === "ArrowUp" ? KEY_STEP : event.key === "ArrowDown" ? -KEY_STEP : 0;
            if (!step) return;
            event.preventDefault();
            update({ ratio: ratioFor((bottomRef.current?.offsetHeight ?? 0) + step) });
          }}
        />
        {bottom}
      </div>
    </div>
  );
}
