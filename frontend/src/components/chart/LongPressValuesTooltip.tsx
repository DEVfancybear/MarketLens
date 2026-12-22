"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Time } from "lightweight-charts";
import type { DrawingTool } from "@/types";
import { getDrawingToolManifestEntry } from "@/types/drawingToolManifest";
import { useI18n } from "@/hooks/useI18n";
import { useChartCtx } from "./ChartContext";
import { CANDLE_DOWN_COLOR, CANDLE_UP_COLOR } from "./chartTheme";
import { moveCrosshair } from "./crosshairSynchronization";
import { crosshairVisibility, resolveCursorPointer } from "./drawing/cursorPointer";
import {
  VALUES_TOOLTIP_HOLD_MS,
  VALUES_TOOLTIP_MOVE_TOLERANCE_PX,
  VALUES_TOOLTIP_OFFSET_X,
  candleIndexAtTime,
  valuesTooltipModel,
  type ValuesTooltipModel,
} from "./valuesTooltip";

interface HoldState {
  /** Pointer position relative to the overlay root. */
  x: number;
  y: number;
  model: ValuesTooltipModel;
}

/**
 * Cursors menu "Values tooltip on long press" (tradingview.com, 2026-12-11).
 * A mouse press held still for 500 ms on the plot shows the bar's values next
 * to the pointer; while held the card follows the pointer instead of panning,
 * the horizontal crosshair line and its price label hide. Releasing ends it.
 * Only cursor modes that select (Cross, Dot, Arrow, ...) take part: drawing
 * tools, Demonstration and Eraser keep their own press handling.
 */
export function LongPressValuesTooltip({
  activeTool,
  enabled,
}: {
  activeTool: DrawingTool;
  enabled: boolean;
}) {
  const { t } = useI18n();
  const ctx = useChartCtx({ viewport: false });
  const [hold, setHold] = useState<HoldState | null>(null);
  // A zero-size anchor: its parent is the chart overlay root the card sits in.
  const anchorRef = useRef<HTMLSpanElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const candlesStore = ctx?.candlesStore;
  const chart = ctx?.chart;
  const candleSeries = ctx?.candleSeries;
  const selects = getDrawingToolManifestEntry(activeTool).modeInteraction === "selection";

  useEffect(() => {
    const root = anchorRef.current?.parentElement;
    if (!enabled || !selects || !chart || !candleSeries || !root) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let start: { x: number; y: number; pointerId: number } | null = null;
    let active = false;

    const precision = () => {
      const format = candleSeries.options().priceFormat;
      return format.type === "price" && typeof format.precision === "number" ? format.precision : 2;
    };
    /** Plot-area hit test against the chart element (left axis, panes, time axis). */
    const plotPoint = (clientX: number, clientY: number) => {
      const element = chart.chartElement();
      const rect = element.getBoundingClientRect();
      const left = chart.priceScale("left").width();
      const x = clientX - rect.left - left;
      const y = clientY - rect.top;
      const inside =
        x >= 0 && x <= chart.timeScale().width() &&
        y >= 0 && y <= rect.height - chart.timeScale().height();
      return inside ? { x, y } : null;
    };
    const modelAt = (clientX: number, clientY: number): HoldState | null => {
      const plot = plotPoint(clientX, clientY);
      if (!plot) return null;
      const time = chart.timeScale().coordinateToTime(plot.x);
      if (time == null) return null;
      // Read live at hold time: a tick does not re-render this tooltip.
      const candles = candlesStore?.get() ?? [];
      const index = candleIndexAtTime(candles, Number(time));
      const model = valuesTooltipModel(candles, index, precision());
      if (!model) return null;
      const rootRect = root.getBoundingClientRect();
      return { x: clientX - rootRect.left, y: clientY - rootRect.top, model };
    };
    const setHorizontalLine = (hidden: boolean) => {
      const horzLine = hidden
        ? { visible: false, labelVisible: false }
        : crosshairVisibility(resolveCursorPointer(activeTool)).horzLine;
      chart.applyOptions({ crosshair: { horzLine } });
    };
    const place = (clientX: number, clientY: number) => {
      const next = modelAt(clientX, clientY);
      if (!next) return;
      setHold(next);
      const plot = plotPoint(clientX, clientY);
      const price = plot ? candleSeries.coordinateToPrice(plot.y) : null;
      if (price != null) moveCrosshair(chart, price, next.model.time as Time, candleSeries);
    };
    const clearTimer = () => {
      if (timer != null) clearTimeout(timer);
      timer = null;
    };
    const end = () => {
      clearTimer();
      start = null;
      if (!active) return;
      active = false;
      setHold(null);
      setHorizontalLine(false);
    };

    const onPointerDown = (event: PointerEvent) => {
      end();
      if (event.button !== 0 || event.pointerType === "touch" || event.altKey) return;
      if (!plotPoint(event.clientX, event.clientY)) return;
      const target = event.target as Element | null;
      if (target?.closest?.("[data-chart-ui], button, input, textarea, [role=dialog], [role=menu]")) return;
      start = { x: event.clientX, y: event.clientY, pointerId: event.pointerId };
      const { clientX, clientY } = event;
      timer = setTimeout(() => {
        timer = null;
        if (!start || !modelAt(clientX, clientY)) return;
        active = true;
        setHorizontalLine(true);
        place(clientX, clientY);
      }, VALUES_TOOLTIP_HOLD_MS);
    };
    const onMove = (event: PointerEvent | MouseEvent) => {
      if (!start) return;
      if (!active) {
        if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > VALUES_TOOLTIP_MOVE_TOLERANCE_PX) {
          clearTimer();
          start = null;
        }
        return;
      }
      // While the card is up the press scrubs values: the chart must not pan.
      event.preventDefault();
      event.stopImmediatePropagation();
      place(event.clientX, event.clientY);
    };
    const onUp = (event: PointerEvent) => {
      if (start && event.pointerId !== start.pointerId) return;
      end();
    };

    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("mousemove", onMove, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("pointercancel", onUp, true);
    window.addEventListener("blur", end);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("mousemove", onMove, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointercancel", onUp, true);
      window.removeEventListener("blur", end);
      end();
    };
  }, [activeTool, candleSeries, candlesStore, chart, enabled, selects]);

  // Place the card once its size is known: 12px right of the pointer and
  // vertically centred, flipped left / clamped at the chart edges.
  useLayoutEffect(() => {
    const card = cardRef.current;
    const root = anchorRef.current?.parentElement;
    if (!hold || !card || !root) return;
    const width = card.offsetWidth;
    const height = card.offsetHeight;
    const rightSide = hold.x + VALUES_TOOLTIP_OFFSET_X;
    const left = rightSide + width <= root.clientWidth
      ? rightSide
      : Math.max(0, hold.x - VALUES_TOOLTIP_OFFSET_X - width);
    const top = Math.min(Math.max(0, hold.y - height / 2), Math.max(0, root.clientHeight - height));
    card.style.left = `${left}px`;
    card.style.top = `${top}px`;
  }, [hold]);

  const color = hold?.model.up ? CANDLE_UP_COLOR : CANDLE_DOWN_COLOR;
  return (
    <>
      <span ref={anchorRef} hidden />
      {hold && (
        <div ref={cardRef} data-values-tooltip role="tooltip" className="chart-values-tooltip">
          {hold.model.rows.map((row) => (
            <div key={row.label} className="chart-values-tooltip-row">
              <span className="chart-values-tooltip-title">{t(`chart.valuesTooltip.${row.label}`)}</span>
              <span className="chart-values-tooltip-value tabular" style={{ color }}>{row.value}</span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
