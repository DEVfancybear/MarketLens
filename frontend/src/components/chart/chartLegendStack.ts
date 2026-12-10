"use client";

import { useLayoutEffect, type RefObject } from "react";

/**
 * TradingView stacks the indicator legends directly under the series legend,
 * however many lines the series legend wraps to in a narrow chart. Our series
 * legend (symbol + OHLC, or the preview card of a multi-chart cell) and the
 * overlay indicator legend live in different components, so the series legend
 * publishes where it ends as a CSS variable on the chart cell and the
 * indicator legend reads it (`top-[var(--chart-legend-offset,32px)]`).
 */
export const CHART_LEGEND_OFFSET_VAR = "--chart-legend-offset";
/** Gap between the series legend and the first indicator legend row. */
export const LEGEND_STACK_GAP = 6;

/** Offset of the indicator legend from the top of the chart frame, in CSS px. */
export function legendStackOffset(anchorBottom: number, frameTop: number): number {
  return Math.max(0, Math.round(anchorBottom - frameTop + LEGEND_STACK_GAP));
}

/**
 * Keep `--chart-legend-offset` on `hostRef` equal to the bottom of
 * `anchorRef` (plus the gap), measured from the chart frame the indicator
 * legend is positioned in (`[data-chart-canvas-scope]` inside the host).
 */
export function useLegendStackOffset(
  anchorRef: RefObject<HTMLElement | null>,
  hostRef: RefObject<HTMLElement | null>,
  /** Re-measure when the anchor mounts/unmounts (e.g. preview card shown). */
  anchorKey?: unknown,
) {
  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    const host = hostRef.current;
    if (!anchor || !host) return;
    const update = () => {
      // The price pane frame moves with the price pane (and the series
      // legend with it), so the stack offset does not change when it moves.
      const frame =
        host.querySelector<HTMLElement>("[data-price-pane-frame]") ??
        host.querySelector<HTMLElement>("[data-chart-canvas-scope]") ??
        host;
      const offset = legendStackOffset(
        anchor.getBoundingClientRect().bottom,
        frame.getBoundingClientRect().top,
      );
      const value = `${offset}px`;
      if (host.style.getPropertyValue(CHART_LEGEND_OFFSET_VAR) !== value) {
        host.style.setProperty(CHART_LEGEND_OFFSET_VAR, value);
      }
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(anchor);
    observer.observe(host);
    return () => {
      observer.disconnect();
      host.style.removeProperty(CHART_LEGEND_OFFSET_VAR);
    };
  }, [anchorKey, anchorRef, hostRef]);
}
