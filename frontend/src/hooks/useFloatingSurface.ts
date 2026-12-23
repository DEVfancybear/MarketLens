"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import {
  clampFloatingPoint,
  getViewportRect,
  type FloatingPoint,
} from "@/utils/viewport";

export interface FloatingSurfaceLayout extends FloatingPoint {
  maxHeight: number;
  maxWidth: number;
}

export type AnchorSide = "bottom" | "right" | "centre";

function anchorAt(element: HTMLElement | null, side: AnchorSide, gap: number): FloatingPoint {
  const bounds = element?.getBoundingClientRect();
  if (!bounds) return { x: 8, y: 8 };
  if (side === "right") return { x: bounds.right + 6, y: bounds.top };
  if (side === "centre") return { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 };
  return { x: bounds.left, y: bounds.bottom + gap };
}

/** Where a surface opens beside its button; follows the button when the page scrolls or changes size. */
export function useElementAnchor(element: HTMLElement | null, side: AnchorSide, gap = 0): FloatingPoint {
  const [anchor, setAnchor] = useState(() => anchorAt(element, side, gap));
  useLayoutEffect(() => {
    if (!element) return;
    const update = () =>
      setAnchor((current) => {
        const next = anchorAt(element, side, gap);
        return current.x === next.x && current.y === next.y ? current : next;
      });
    update();
    const visualViewport = window.visualViewport;
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    visualViewport?.addEventListener("scroll", update);
    return () => {
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
      visualViewport?.removeEventListener("scroll", update);
    };
  }, [element, side, gap]);
  return anchor;
}

/** Shared viewport clamping for context menus and cursor-anchored popups. */
export function useFloatingSurface(
  anchor: FloatingPoint,
  padding = 8,
) {
  const { x, y } = anchor;
  const surfaceRef = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<FloatingSurfaceLayout>(() => ({
    x,
    y,
    maxHeight: 0,
    maxWidth: 0,
  }));

  const update = useCallback(() => {
    const element = surfaceRef.current;
    if (!element) return;

    const viewport = getViewportRect();
    const availableWidth = Math.max(0, viewport.width - padding * 2);
    const availableHeight = Math.max(0, viewport.height - padding * 2);
    const bounds = element.getBoundingClientRect();
    const point = clampFloatingPoint(
      { x, y },
      {
        width: Math.min(bounds.width, availableWidth),
        height: Math.min(bounds.height, availableHeight),
      },
      viewport,
      padding,
    );

    setLayout({
      ...point,
      maxHeight: availableHeight,
      maxWidth: availableWidth,
    });
  }, [padding, x, y]);

  useLayoutEffect(() => {
    update();
    const visualViewport = window.visualViewport;
    const observer = new ResizeObserver(update);
    if (surfaceRef.current) observer.observe(surfaceRef.current);
    window.addEventListener("resize", update);
    visualViewport?.addEventListener("resize", update);
    visualViewport?.addEventListener("scroll", update);

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", update);
      visualViewport?.removeEventListener("resize", update);
      visualViewport?.removeEventListener("scroll", update);
    };
  }, [update]);

  return { surfaceRef, layout };
}
