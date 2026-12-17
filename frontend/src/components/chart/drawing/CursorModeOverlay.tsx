"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import type { DrawingTool } from "@/types";
import { useI18n } from "@/hooks/useI18n";
import { X } from "@/components/ui/icons";
import { pointerCss, resolveCursorPointer } from "./cursorPointer";

interface LocalPoint {
  x: number;
  y: number;
}

interface DemonstrationStroke {
  id: number;
  points: LocalPoint[];
  /** performance.now() when the pointer was released; null while drawing. */
  releasedAt: number | null;
}

/** What one render draws: a copy of the refs the pointer listeners mutate. */
interface DemonstrationView {
  spot: LocalPoint | null;
  strokes: readonly { id: number; points: string; releasedAt: number | null }[];
}

const EMPTY_VIEW: DemonstrationView = { spot: null, strokes: [] };

/**
 * Demonstration cursor (tradingview.com, measured 2026-12-11 by pixel
 * sampling): a translucent #F23645 spot (alpha 0.25, 36px across) follows the
 * pointer; Alt/Option + drag draws a 36px round stroke in the same colour that
 * stays while drawn, then fades linearly to nothing over 4 s after release.
 */
const DEMONSTRATION_COLOR = "#f23645";
const DEMONSTRATION_ALPHA = 0.25;
const DEMONSTRATION_WIDTH = 36;
const DEMONSTRATION_FADE_MS = 4_000;

/** The "Hold Alt for temporary drawing" hint stays closed for the session once closed. */
let demonstrationHintClosed = false;

function isInside(element: HTMLElement, event: PointerEvent): boolean {
  const rect = element.getBoundingClientRect();
  return event.clientX >= rect.left && event.clientX <= rect.right &&
    event.clientY >= rect.top && event.clientY <= rect.bottom;
}

function localPoint(element: HTMLElement, event: PointerEvent): LocalPoint {
  const rect = element.getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}

/** The element holding both this overlay and the lightweight-charts table. */
function chartRootOf(element: HTMLElement | null): HTMLElement | null {
  for (let node = element; node; node = node.parentElement) {
    if (node.querySelector(".tv-lightweight-charts")) return node;
  }
  return null;
}

function isMacPlatform(): boolean {
  return typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
}

/**
 * Non-persistent TradingView cursor modes. The pointer image of every mode is
 * a CSS cursor on the chart panes (`--chart-pane-cursor`, manifest `pointer`);
 * Demonstration also owns Alt/Option + pointer strokes and lets them fade
 * without touching drawing history or persistence.
 */
export function CursorModeOverlay({
  activeTool,
  canvasRef,
  onStrokePointerMove,
}: {
  activeTool: DrawingTool;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  /**
   * A stroke swallows the pointer moves (so the chart does not pan); TradingView
   * keeps the crosshair on the pointer meanwhile, so the owner moves it.
   */
  onStrokePointerMove?: (event: PointerEvent) => void;
}) {
  const { t } = useI18n();
  const strokesRef = useRef<DemonstrationStroke[]>([]);
  const activeStrokeRef = useRef<DemonstrationStroke | null>(null);
  const activePointerRef = useRef<number | null>(null);
  const nextStrokeIdRef = useRef(1);
  const frameRef = useRef<number | null>(null);
  const pointerRef = useRef<LocalPoint | null>(null);
  const overlayRef = useRef<SVGSVGElement | null>(null);
  const [view, setView] = useState<DemonstrationView>(EMPTY_VIEW);
  const [now, setNow] = useState(0);
  const onStrokePointerMoveRef = useRef(onStrokePointerMove);
  useEffect(() => {
    onStrokePointerMoveRef.current = onStrokePointerMove;
  }, [onStrokePointerMove]);
  const [hintClosed, setHintClosed] = useState(demonstrationHintClosed);
  const pointer = resolveCursorPointer(activeTool);
  const demonstrating = activeTool === "demonstrationCursor";

  // The pane cursor lives on the chart root as a CSS variable that the pane
  // cells read (globals.css): lightweight-charts' own canvases stay untouched,
  // so its axis resize cursors keep working.
  const paneCursor = pointerCss(pointer);
  useEffect(() => {
    const root = chartRootOf(overlayRef.current?.parentElement ?? null);
    if (!root) return;
    root.setAttribute("data-chart-cursor", "");
    root.style.setProperty("--chart-pane-cursor", paneCursor);
    return () => {
      root.removeAttribute("data-chart-cursor");
      root.style.removeProperty("--chart-pane-cursor");
    };
  }, [paneCursor]);

  useEffect(() => {
    const root = canvasRef.current?.parentElement;
    if (!root) return;

    const publish = () =>
      setView({
        spot: pointerRef.current,
        strokes: strokesRef.current.map((stroke) => ({
          id: stroke.id,
          points: stroke.points.map((point) => `${point.x},${point.y}`).join(" "),
          releasedAt: stroke.releasedAt,
        })),
      });
    // A tool switch shows the strokes and spot where the pointer already is.
    publish();

    const scheduleFrame = () => {
      if (frameRef.current != null) return;
      frameRef.current = requestAnimationFrame((time) => {
        frameRef.current = null;
        strokesRef.current = strokesRef.current.filter(
          (stroke) => stroke.releasedAt == null || time - stroke.releasedAt < DEMONSTRATION_FADE_MS,
        );
        setNow(time);
        publish();
        if (strokesRef.current.some((stroke) => stroke.releasedAt != null)) scheduleFrame();
      });
    };

    const handleMove = (event: PointerEvent) => {
      if (isInside(root, event)) {
        pointerRef.current = localPoint(root, event);
      } else if (activePointerRef.current == null) {
        pointerRef.current = null;
      }
      if (!demonstrating) return;
      if (activePointerRef.current !== event.pointerId || !activeStrokeRef.current) {
        publish();
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      const point = localPoint(root, event);
      const points = activeStrokeRef.current.points;
      const previous = points.at(-1);
      if (!previous || Math.hypot(point.x - previous.x, point.y - previous.y) >= 1.5) {
        points.push(point);
      }
      onStrokePointerMoveRef.current?.(event);
      publish();
    };

    const handleDown = (event: PointerEvent) => {
      if (
        !demonstrating ||
        !event.altKey ||
        event.button !== 0 ||
        !isInside(root, event)
      ) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const stroke: DemonstrationStroke = {
        id: nextStrokeIdRef.current++,
        points: [localPoint(root, event)],
        releasedAt: null,
      };
      strokesRef.current.push(stroke);
      activeStrokeRef.current = stroke;
      activePointerRef.current = event.pointerId;
      publish();
    };

    const finishStroke = (event: PointerEvent) => {
      if (activePointerRef.current !== event.pointerId) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const stroke = activeStrokeRef.current;
      if (stroke) {
        if (stroke.points.length === 1) {
          const point = stroke.points[0];
          stroke.points.push({ x: point.x + 0.01, y: point.y + 0.01 });
        }
        stroke.releasedAt = performance.now();
      }
      activeStrokeRef.current = null;
      activePointerRef.current = null;
      scheduleFrame();
    };

    const handleLeave = (event: PointerEvent) => {
      if (!isInside(root, event) && activePointerRef.current == null) {
        pointerRef.current = null;
        if (demonstrating) publish();
      }
    };

    window.addEventListener("pointerdown", handleDown, true);
    window.addEventListener("pointermove", handleMove, true);
    window.addEventListener("pointerup", finishStroke, true);
    window.addEventListener("pointercancel", finishStroke, true);
    window.addEventListener("pointerout", handleLeave, true);
    return () => {
      window.removeEventListener("pointerdown", handleDown, true);
      window.removeEventListener("pointermove", handleMove, true);
      window.removeEventListener("pointerup", finishStroke, true);
      window.removeEventListener("pointercancel", finishStroke, true);
      window.removeEventListener("pointerout", handleLeave, true);
      if (frameRef.current != null) cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
      activeStrokeRef.current = null;
      activePointerRef.current = null;
    };
  }, [canvasRef, demonstrating]);

  const spot = pointer.spot ? view.spot : null;
  const strokes = view.strokes;

  return (
    <>
      <svg
        ref={overlayRef}
        data-cursor-mode-overlay
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-6 h-full w-full overflow-visible"
      >
        {strokes.map((stroke) => {
          const fade = stroke.releasedAt == null
            ? 1
            : Math.max(0, 1 - (now - stroke.releasedAt) / DEMONSTRATION_FADE_MS);
          return (
            <polyline
              key={stroke.id}
              data-demonstration-stroke
              points={stroke.points}
              fill="none"
              stroke={DEMONSTRATION_COLOR}
              strokeWidth={DEMONSTRATION_WIDTH}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeOpacity={DEMONSTRATION_ALPHA * fade}
            />
          );
        })}
        {spot && (
          <circle
            data-demonstration-spot
            cx={spot.x}
            cy={spot.y}
            r={DEMONSTRATION_WIDTH / 2}
            fill={DEMONSTRATION_COLOR}
            fillOpacity={DEMONSTRATION_ALPHA}
          />
        )}
      </svg>
      {demonstrating && !hintClosed && (
        <div data-chart-ui className="chart-demonstration-hint" role="status">
          <span className="chart-demonstration-hint-text">
            {t(isMacPlatform() ? "drawing.demonstrationHintMac" : "drawing.demonstrationHint")}
          </span>
          <button
            type="button"
            aria-label={t("drawing.closeHint")}
            className="chart-demonstration-hint-close"
            onClick={() => {
              demonstrationHintClosed = true;
              setHintClosed(true);
            }}
          >
            <X size={12} strokeWidth={2} />
          </button>
        </div>
      )}
    </>
  );
}
