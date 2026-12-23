"use client";

import { memo, useEffect, useState, type RefObject } from "react";
import type { IChartApi } from "lightweight-charts";
import {
  ChevronLeft,
  ChevronRight,
  ChevronsRight,
  Minus,
  Plus,
  RotateCcw,
} from "@/components/ui/icons";
import { getChartViewportController } from "./chartViewportController";
import { CHART_ZOOM_STEP } from "./chartRegistry";
import { timeScaleDefaults } from "./chartVisualProfile";
import type { Timeframe } from "@/types";

/** How close to the bottom (px above the time axis) the pointer reveals the bar. */
const REVEAL_ZONE_PX = 140;
/** Bars scrolled per click on the < / > buttons. */
const SCROLL_STEP_BARS = 10;
// These buttons can appear during the first drag. A panel-sized blurred
// shadow on their rounded corners stalls GPU rasterization on that frame.
const navigationButton = "flex h-[30px] w-[30px] items-center justify-center rounded-[6px] border border-terminal-border bg-terminal-raised/90 text-ink-muted transition-colors hover:bg-terminal-hover hover:text-ink";

interface Geometry {
  plotWidth: number;
  timeAxisHeight: number;
}

/**
 * TradingView navigation buttons: a zoom/scroll/reset bar that fades in when
 * the pointer is near the bottom of the chart, plus a "Scroll to the most
 * recent bar" button whenever the latest bar is off-screen.
 */
function sameGeometry(a: Geometry | null, b: Geometry): boolean {
  return a != null && a.plotWidth === b.plotWidth && a.timeAxisHeight === b.timeAxisHeight;
}

function ChartNavigationControlsView({
  chart,
  rootRef,
  timeframe,
}: {
  chart: IChartApi;
  rootRef: RefObject<HTMLDivElement | null>;
  timeframe: Timeframe;
}) {
  const [revealed, setRevealed] = useState(false);
  const [behindRealtime, setBehindRealtime] = useState(false);
  const [geometry, setGeometry] = useState<Geometry | null>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const measure = (): Geometry => ({
      plotWidth: root.clientWidth - chart.priceScale("right").width(),
      timeAxisHeight: chart.timeScale().height(),
    });
    const onMove = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      const rect = root.getBoundingClientRect();
      const next = measure();
      const fromBottom = rect.bottom - event.clientY;
      const inPlot = event.clientX - rect.left <= next.plotWidth;
      const show = inPlot && fromBottom >= next.timeAxisHeight && fromBottom <= next.timeAxisHeight + REVEAL_ZONE_PX;
      setRevealed((current) => (current === show ? current : show));
      if (show) setGeometry((current) => (sameGeometry(current, next) ? current : next));
    };
    const onLeave = () => setRevealed(false);
    root.addEventListener("pointermove", onMove);
    root.addEventListener("pointerleave", onLeave);
    return () => {
      root.removeEventListener("pointermove", onMove);
      root.removeEventListener("pointerleave", onLeave);
    };
  }, [chart, rootRef]);

  useEffect(() => {
    const timeScale = chart.timeScale();
    const update = () => {
      const behind = timeScale.scrollPosition() < -0.5;
      setBehindRealtime((current) => (current === behind ? current : behind));
      if (behind) {
        const root = rootRef.current;
        if (root) {
          const next = {
            plotWidth: root.clientWidth - chart.priceScale("right").width(),
            timeAxisHeight: timeScale.height(),
          };
          // A pan fires this every frame: keep the same object so the
          // controls do not re-render (and re-commit) 60 times a second.
          setGeometry((current) => (sameGeometry(current, next) ? current : next));
        }
      }
    };
    update();
    timeScale.subscribeVisibleLogicalRangeChange(update);
    return () => timeScale.unsubscribeVisibleLogicalRangeChange(update);
  }, [chart, rootRef]);

  const controller = () => getChartViewportController(chart);
  const actions = [
    { label: "Zoom out", icon: <Minus size={18} />, run: () => controller()?.zoomBy(1 / CHART_ZOOM_STEP) },
    { label: "Zoom in", icon: <Plus size={18} />, run: () => controller()?.zoomBy(CHART_ZOOM_STEP) },
    { label: "Scroll to the left", icon: <ChevronLeft size={18} />, run: () => controller()?.scrollByBars(-SCROLL_STEP_BARS) },
    { label: "Scroll to the right", icon: <ChevronRight size={18} />, run: () => controller()?.scrollByBars(SCROLL_STEP_BARS) },
    { label: "Reset chart view", icon: <RotateCcw size={18} />, run: () => controller()?.reset(timeScaleDefaults(timeframe)) },
  ];

  if (!geometry) return null;
  const bottom = geometry.timeAxisHeight + 16;

  return (
    <>
      <div
        data-chart-ui
        data-chart-navigation
        role="toolbar"
        aria-label="Chart navigation"
        className={`absolute z-30 flex -translate-x-1/2 gap-1 transition-opacity duration-150 ${
          revealed ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
        style={{ left: geometry.plotWidth / 2, bottom }}
        onPointerEnter={() => setRevealed(true)}
      >
        {actions.map((action) => (
          <button
            key={action.label}
            type="button"
            title={action.label}
            aria-label={action.label}
            tabIndex={revealed ? 0 : -1}
            onClick={action.run}
            className={navigationButton}
          >
            {action.icon}
          </button>
        ))}
      </div>
      {behindRealtime && (
        <button
          type="button"
          data-chart-ui
          data-chart-latest
          title="Scroll to the most recent bar"
          aria-label="Scroll to the most recent bar"
          onClick={() => controller()?.scrollToRealTime()}
          className={`absolute z-30 ${navigationButton}`}
          style={{ left: geometry.plotWidth - 42, bottom }}
        >
          <ChevronsRight size={18} />
        </button>
      )}
    </>
  );
}

/** Props are stable for a chart, so it skips the chart's per-frame renders. */
export const ChartNavigationControls = memo(ChartNavigationControlsView);
