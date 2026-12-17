"use client";
/**
 * AlertOverlay (Phase 2.1) — TradingView-style interactive alert lines.
 *
 * - `AlertLinePrimitive` (a series primitive) paints every alert line and its
 *   "▶" price-axis marker inside the chart's own render pass, like
 *   tradingview.com (dashed 1px line, no axis price label).
 * - A canvas (pointer-events: none) paints the hover pill
 *   ("USDCHF Crossing 0.84816 | trash") centred in the pane.
 * - One absolutely-positioned hit strip per line (pointer-events: auto) handles
 *   hover, click-to-select, drag-to-move, right-click + long-press context
 *   menu. Everywhere else the chart stays fully interactive (pan/zoom).
 *
 * Selection lives in `alertStore.selectedAlertId` (one at a time). Dragging
 * updates the line locally for lag-free movement and commits the new price (with
 * a recalculated above/below condition) on release. The engine is untouched.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { Trash2 } from "@/components/ui/icons";
import { useChartCtx, useChartViewportVersionStore } from "./ChartContext";
import { createChartValueStore } from "./chartValueStore";
import { useAtomValue, useSetAtom } from "jotai";
import { getDefaultStore } from "jotai";
import { alertLineDisplayAtom, setAlertLineDisplayAtom } from "@/store/chartStore";
import { ColorPickerPopover } from "@/components/ui/ColorPicker";
import {
  useAlertStore,
  getAlertState,
  alertTickAtom,
  type Alert,
} from "@/store/alertStore";
import { themeAtom } from "@/store/uiStore";
import {
  ALERT_LINE_COLORS,
  ALERT_PILL,
  ALERT_PILL_CONDITION,
  AlertLinePrimitive,
  alertLineColor,
  alertPillLayout,
  type AlertLineSpec,
} from "./alertLinePrimitive";
import {
  alertChartOwnersAtom,
  chartLayoutPresetAtom,
  chartPanesAtom,
} from "@/store/replayLayoutStore";
import { useMarketSymbol } from "@/store/marketSymbolStore";
import { selectAlertsForChart } from "@/services/alertChartScope";
import { fmtPrice } from "@/utils/format";
import { AlertContextMenu, type AlertMenuState } from "./AlertContextMenu";
import { fontFamily } from "./drawing/tools/plugins/shared";
import { conditionForTargetSide } from "@/services/alertConditions";
import { setChartInteractionLocked } from "./chartInteractionLock";
import { getMarketDataState } from "@/store/marketDataStore";
import { targetAt } from "@/services/dynamicAlertTargets";
import { usePlatformDialog } from "@/components/ui/PlatformDialog";
import { useI18n } from "@/hooks/useI18n";
import { chartPricePaneIndex } from "./chartRegistry";

const lastClose = (candles: readonly { close: number }[]) => candles[candles.length - 1]?.close;

interface AlertLineGeometry {
  id: string;
  price: number;
  /** Pane y of the line, from the candle series' price scale. */
  y: number;
}

/** Where the hit strips and the pill's delete cell go, measured by `draw`. */
interface AlertOverlayGeometry {
  timeScaleWidth: number;
  canvasWidth: number;
  lines: readonly AlertLineGeometry[];
}

const NO_GEOMETRY: AlertOverlayGeometry = { timeScaleWidth: 0, canvasWidth: 0, lines: [] };

function sameAlertOverlayGeometry(a: AlertOverlayGeometry, b: AlertOverlayGeometry): boolean {
  return a.timeScaleWidth === b.timeScaleWidth &&
    a.canvasWidth === b.canvasWidth &&
    a.lines.length === b.lines.length &&
    a.lines.every((line, index) => {
      const other = b.lines[index];
      return line.id === other.id && line.price === other.price && line.y === other.y;
    });
}

const HIT_PX = 12; // half-height of the interactive hit strip / proximity
/** With "Alert lines" off only the axis mark is painted, so only the pane's
 *  right edge next to it stays grabbable. */
const MARK_HIT_WIDTH = 40;
const LONG_PRESS_MS = 500;
const DRAG_THRESHOLD = 3;

/** Flip to true to log the alert-render diagnostics (the 8 checks) to the console. */
const ALERT_DEBUG = false;

function projectedAlertPrice(alert: Alert, marketTime: number): number | null {
  const target = alert.technicalTarget;
  if (!target) return alert.price;
  const projected = targetAt(target, marketTime);
  if (!projected.active) return null;
  if (target.kind !== "dynamic-channel") return projected.lower;
  if (target.operator.includes("upper")) return projected.upper;
  if (target.operator.includes("lower")) return projected.lower;
  return (projected.lower + projected.upper) / 2;
}

/** Recompute the condition while dragging, keeping the alert's family (level vs cross). */
export function AlertOverlay({
  chartId,
  symbol,
  interactive = true,
}: {
  chartId: string;
  symbol: string;
  interactive?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const alerts = useAlertStore((s) => s.alerts);
  const panes = useAtomValue(chartPanesAtom);
  const preset = useAtomValue(chartLayoutPresetAtom);
  const owners = useAtomValue(alertChartOwnersAtom);
  const selectedId = useAlertStore((s) => s.selectedAlertId);
  const selectAlert = useAlertStore((s) => s.selectAlert);
  const updateAlert = useAlertStore((s) => s.updateAlert);
  const duplicateAlert = useAlertStore((s) => s.duplicateAlert);
  const editAlert = useAlertStore((s) => s.editAlert);

  const symbolAlerts = selectAlertsForChart(alerts, {
    chartId,
    symbol,
    panes,
    preset,
    owners,
  });
  // Alert lines are series primitives (Lightweight Charts moves them). The
  // hit strips and the pill's delete cell are placed from `geometryStore`,
  // which `draw` fills from the chart after each viewport frame or candle
  // update: render never reads the chart, so this component re-renders only
  // when a strip actually moves.
  const ctx = useChartCtx({ viewport: false });
  const viewportVersion = useChartViewportVersionStore();
  const [geometryStore] = useState(() =>
    createChartValueStore<AlertOverlayGeometry>(NO_GEOMETRY, sameAlertOverlayGeometry));
  const geometry = useSyncExternalStore(geometryStore.subscribe, geometryStore.get, geometryStore.get);
  const scopedAlertsKey = symbolAlerts
    .map((alert) => `${alert.id}:${alert.updatedAt}:${alert.enabled ? 1 : 0}`)
    .join("|");

  // Stash render data in refs so the draw callback always reads the latest values
  // without depending on symbolAlerts (which changes reference on every render).
  const alertsRef = useRef(symbolAlerts);
  const symbolRef = useRef(symbol);
  const selectedIdRef = useRef(selectedId);
  useLayoutEffect(() => {
    alertsRef.current = symbolAlerts;
    symbolRef.current = symbol;
    selectedIdRef.current = selectedId;
  });

  const [hoverId, setHoverId] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ id: string; price: number } | null>(null);
  // Live drag price, read by `draw` synchronously on every pointer move so the
  // line follows the pointer without waiting for a React render.
  const dragRef = useRef<{ id: string; price: number } | null>(null);
  const [menu, setMenu] = useState<AlertMenuState | null>(null);
  const [colorPickerAt, setColorPickerAt] = useState<{ x: number; y: number } | null>(null);
  const lineDisplay = useAtomValue(alertLineDisplayAtom);
  const setLineDisplay = useSetAtom(setAlertLineDisplayAtom);
  const longPress = useRef<ReturnType<typeof setTimeout> | null>(null);
  const theme = useAtomValue(themeAtom) === "light" ? "light" : "dark";
  const primitiveRef = useRef<AlertLinePrimitive | null>(null);
  // CSS size of the canvas, kept by a ResizeObserver. `draw` runs after every
  // chart context change (each tick, each pan frame); reading
  // getBoundingClientRect there forced a synchronous layout each time.
  const canvasSizeRef = useRef<{ width: number; height: number } | null>(null);
  // Whether the last draw painted the pill: with no pill now and none before,
  // the canvas is already blank and needs no clear.
  const pillPaintedRef = useRef(false);
  const candleSeries = ctx?.candleSeries;

  // One line primitive per chart, attached to the candle series it projects on.
  useEffect(() => {
    if (!candleSeries) return;
    const primitive = new AlertLinePrimitive();
    candleSeries.attachPrimitive(primitive);
    primitiveRef.current = primitive;
    return () => {
      primitiveRef.current = null;
      try {
        candleSeries.detachPrimitive(primitive);
      } catch {
        /* chart already disposed */
      }
    };
  }, [candleSeries]);

  const prec = useMarketSymbol(symbol)?.pricePrecision ?? 2;

  const toY = useCallback(
    (price: number): number | null =>
      ctx?.candleSeries.priceToCoordinate(price) ?? null,
    [ctx],
  );
  const priceAt = useCallback(
    (clientY: number): number | null => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect || !ctx) return null;
      return ctx.candleSeries.coordinateToPrice(clientY - rect.top) as
        number | null;
    },
    [ctx],
  );

  // TradingView asks before removing an alert from the chart (pill trash,
  // context menu Remove, Delete key): "Delete this alert?" naming the alert
  // the way its pill does.
  const { requestConfirm, dialog } = usePlatformDialog();
  const { t } = useI18n();
  const confirmDeleteAlert = useCallback((id: string) => {
    const alert = getAlertState().alerts.find((a) => a.id === id);
    if (!alert || alert.locked) return;
    const marketTime = getMarketDataState().quotes[alert.symbol]?.timestamp ?? Date.now();
    const price = projectedAlertPrice(alert, marketTime);
    const name = [alert.symbol, ALERT_PILL_CONDITION[alert.condition], price == null ? null : fmtPrice(price, prec)]
      .filter(Boolean)
      .join(" ");
    void requestConfirm({
      title: t("alerts.deleteOneConfirm"),
      description: t("alerts.deleteOneWarning", { name }),
      confirmLabel: t("alerts.delete"),
      cancelLabel: t("alerts.cancel"),
      tone: "danger",
    }).then((ok) => {
      if (ok) getAlertState().deleteAlert(id);
    });
  }, [prec, requestConfirm, t]);

  // ---------------------------------------------------------------- rendering
  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !ctx) {
      if (ALERT_DEBUG)
        console.debug("[AlertOverlay] draw bail", {
          canvas: !!canvas,
          ctx: !!ctx,
        }); // checks 2/7
      return;
    }
    const dpr = window.devicePixelRatio || 1;
    let rect = canvasSizeRef.current;
    if (!rect) {
      const measured = canvas.getBoundingClientRect();
      rect = { width: measured.width, height: measured.height };
      canvasSizeRef.current = rect;
    }
    let resized = false;
    if (
      canvas.width !== rect.width * dpr ||
      canvas.height !== rect.height * dpr
    ) {
      canvas.width = rect.width * dpr;
      canvas.height = rect.height * dpr;
      resized = true;
    }
    const g = canvas.getContext("2d")!;

    // Read latest data from refs to avoid stale-closure on symbolAlerts.
    const latestAlerts = alertsRef.current;
    const latestSymbol = symbolRef.current;
    const latestSelectedId = selectedIdRef.current;
    const filtered = latestAlerts;
    const marketTime = getMarketDataState().quotes[latestSymbol]?.timestamp ?? Date.now();

    if (ALERT_DEBUG) {
      const cs = getComputedStyle(canvas);
      console.debug("[AlertOverlay] draw", {
        storeAlerts: latestAlerts.length,
        symbolAlerts: filtered.length,
        symbol: latestSymbol,
        canvasSize: { w: rect.width, h: rect.height },
        css: {
          zIndex: cs.zIndex,
          visibility: cs.visibility,
          opacity: cs.opacity,
          display: cs.display,
        },
      });
    }

    const specs: AlertLineSpec[] = [];
    const prices = new Map<string, number>();
    const lines: AlertLineGeometry[] = [];
    const liveDrag = dragRef.current;
    for (const a of filtered) {
      const price = liveDrag && liveDrag.id === a.id
        ? liveDrag.price
        : projectedAlertPrice(a, marketTime);
      if (price == null) continue;
      prices.set(a.id, price);
      specs.push({ id: a.id, price, enabled: a.enabled });
      const y = toY(price);
      if (y != null) lines.push({ id: a.id, price, y });
    }
    primitiveRef.current?.setLines(specs, theme, lineDisplay);
    // Where the hit strips and the pill's delete cell go (read by render).
    geometryStore.set({
      timeScaleWidth: ctx.chart.timeScale().width(),
      canvasWidth: rect.width,
      lines,
    });

    // Hover pill, centred in the pane like tradingview.com. It stays up while
    // the line is hovered, selected or dragged.
    const pillId = liveDrag?.id ?? hoverId ?? latestSelectedId;
    const pillAlert = pillId ? filtered.find((a) => a.id === pillId) : undefined;
    const pillPrice = pillAlert ? prices.get(pillAlert.id) : undefined;
    const pillY = pillPrice == null ? null : toY(pillPrice);
    const paintPill = pillAlert != null && pillPrice != null && pillY != null;
    if (paintPill || pillPaintedRef.current || resized) {
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, rect.width, rect.height);
    }
    pillPaintedRef.current = paintPill;
    if (pillAlert && pillPrice != null && pillY != null) {
      const colors = ALERT_LINE_COLORS[theme];
      const label = `${pillAlert.symbol} ${ALERT_PILL_CONDITION[pillAlert.condition]} ${fmtPrice(pillPrice, prec)}`;
      g.save();
      g.font = pillFont();
      const paneWidth = ctx.chart.timeScale().width() || rect.width;
      const pill = alertPillLayout(g.measureText(label).width, paneWidth, pillY);
      g.globalAlpha = pillAlert.enabled ? 1 : 0.6;
      roundRect(g, pill.x + 0.5, pill.y + 0.5, pill.width - 1, pill.height - 1, ALERT_PILL.radius);
      g.fillStyle = colors.pillBackground;
      g.fill();
      g.strokeStyle = alertLineColor(theme, lineDisplay);
      g.lineWidth = 1;
      g.stroke();
      g.fillStyle = colors.pillDivider;
      g.fillRect(pill.dividerX, pill.y + 1, 1, pill.height - 2);
      g.fillStyle = colors.pillText;
      g.textAlign = "start";
      g.textBaseline = "alphabetic";
      g.fillText(label, pill.textX, Math.round(pillY) + 5);
      g.restore();
    }
    if (ALERT_DEBUG) console.debug("[AlertOverlay] drew", specs.length, "line(s)"); // checks 4/5
  }, [ctx, toY, prec, hoverId, theme, lineDisplay, geometryStore]);

  // Repaint on data/selection/hover/drag changes, before the browser paints,
  // so a new alert's hit strip lands in the same frame as its line.
  useLayoutEffect(() => {
    draw();
  }, [draw, scopedAlertsKey, selectedId]);

  // Subscriptions below call the latest `draw` without resubscribing.
  const drawRef = useRef(draw);
  useLayoutEffect(() => {
    drawRef.current = draw;
  }, [draw]);

  // Pan/zoom/resize frames: the bump runs inside PriceChart's `flushSync`, so
  // the strips move in the same frame as the canvas.
  // A chart without alerts has nothing to move.
  const hasAlerts = symbolAlerts.length > 0;
  useEffect(() => {
    if (!viewportVersion || !hasAlerts) return;
    return viewportVersion.subscribe(() => drawRef.current());
  }, [hasAlerts, viewportVersion]);

  // A candle update can rescale the price axis; Lightweight Charts applies it
  // in its own frame, registered before this one, so measure after it.
  const candlesStore = ctx?.candlesStore;
  useEffect(() => {
    if (!candlesStore || !hasAlerts) return;
    let rafId: number | null = null;
    const unsubscribe = candlesStore.subscribe(() => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        drawRef.current();
      });
    });
    return () => {
      unsubscribe();
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [candlesStore, hasAlerts]);

  // Backup: direct Zustand subscription ensures draw fires even if React
  // batches the re-render in a way that misses the effect trigger.
  useEffect(() => {
    let rafId: number | null = null;
    const unsub = getDefaultStore().sub(alertTickAtom, () => {
      // Coalesce multiple store updates into a single rAF.
      if (rafId === null) {
        rafId = requestAnimationFrame(() => {
          rafId = null;
          drawRef.current();
        });
      }
    });
    return () => {
      unsub();
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, []);

  // …and on any canvas resize (covers the case where the overlay canvas is
  // first laid out at zero size and would otherwise never get a redraw). The
  // observer also keeps `canvasSizeRef`, so `draw` never measures layout.
  // The canvas mounts once a chart context exists.
  const hasContext = ctx != null;
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const box = entries[entries.length - 1]?.contentRect;
      if (box) canvasSizeRef.current = { width: box.width, height: box.height };
      drawRef.current();
    });
    ro.observe(canvas);
    return () => {
      ro.disconnect();
      canvasSizeRef.current = null;
    };
  }, [hasContext]);

  // Mount diagnostics (checks 2 + 7).
  useEffect(() => {
    if (ALERT_DEBUG) console.debug("[AlertOverlay] MOUNTED");
    return () => {
      if (ALERT_DEBUG) console.debug("[AlertOverlay] UNMOUNTED");
    };
  }, []);

  // ---------------------------------------------------------------- keyboard
  useEffect(() => {
    if (!interactive) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (!selectedId) return;
      if (e.key === "Delete" || e.key === "Backspace") {
        const a = getAlertState().alerts.find((x) => x.id === selectedId);
        if (a && !a.locked) confirmDeleteAlert(selectedId);
      } else if (e.key === "Escape") {
        selectAlert(null);
        setMenu(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirmDeleteAlert, interactive, selectAlert, selectedId]);

  // ------------------------------------------------------- click-outside deselect
  useEffect(() => {
    if (!interactive) return;
    const onDown = (e: PointerEvent) => {
      if (menu) return; // menu has its own outside handling
      const root = containerRef.current;
      if (!root) return;
      // Only deselect if the click is truly outside the chart overlay area.
      // (Hit strips + delete button are now rendered outside `containerRef`.)
      const target = e.target as HTMLElement | null;
      if (!target) return;
      // Check if click is inside the chart overlay container.
      if (root.contains(target)) return;
      // Check if click is on a hit strip or delete button (outside container).
      if (
        target.closest("[data-alert-strip]") ||
        target.closest("[data-alert-delete]")
      )
        return;
      selectAlert(null);
    };
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, [interactive, menu, selectAlert]);

  if (!ctx) return null;

  const lineById = new Map(geometry.lines.map((line) => [line.id, line]));

  // ------------------------------------------------------------- interaction
  const clearLongPress = () => {
    if (longPress.current) {
      clearTimeout(longPress.current);
      longPress.current = null;
    }
  };

  const openMenu = (a: Alert, x: number, y: number) => {
    selectAlert(a.id);
    setMenu({ id: a.id, x, y });
  };

  const onStripPointerDown = (a: Alert) => (e: React.PointerEvent) => {
    if (e.button === 2) return; // right-click handled by onContextMenu
    e.preventDefault();
    e.stopPropagation(); // prevent window click-outside from clearing selection
    selectAlert(a.id);
    setMenu(null);

    // Long-press → context menu (touch).
    if (e.pointerType === "touch") {
      clearLongPress();
      longPress.current = setTimeout(() => {
        openMenu(a, e.clientX, e.clientY);
      }, LONG_PRESS_MS);
    }

    if (a.locked || (a.technicalTarget && a.technicalTarget.kind !== "fixed-price")) return;

    // Freeze chart pan/zoom for the duration of the drag so a fast vertical
    // move can't leak through and scroll the view. Also freeze the right price
    // scale's auto-scaling: otherwise every forming-bar tick re-fits the price
    // range and the whole view visibly jumps under the cursor — most noticeable
    // when the alert is dragged near the current price (where the live bar
    // moves). The prior autoScale mode is restored on pointer-up.
    const priceScale = ctx.chart.priceScale("right", chartPricePaneIndex(ctx.chart));
    const prevAutoScale = priceScale.options().autoScale ?? true;
    setChartInteractionLocked(ctx.chart, "alert-drag", true);
    priceScale.applyOptions({ autoScale: false });

    // `chart.applyOptions` alone isn't enough: the hit strip's canvas sibling
    // is `pointerEvents:"none"`, so the *native* mousedown/mousemove events the
    // browser also dispatches alongside pointer events fall straight through
    // to lightweight-charts' own canvas underneath and still drive its
    // internal pan/rescale — this is the same root cause as the position-tool
    // "view jump" fix (see DrawingInteractionManager). Swallow those events in
    // the capture phase for the duration of the drag so they never reach LWC.
    const blockChartEvent = (ev: Event) => {
      ev.stopImmediatePropagation();
      ev.stopPropagation();
    };
    document.addEventListener("mousedown", blockChartEvent, true);
    document.addEventListener("mousemove", blockChartEvent, true);
    document.addEventListener("wheel", blockChartEvent, true);
    document.addEventListener("touchstart", blockChartEvent, true);
    document.addEventListener("touchmove", blockChartEvent, true);

    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    const startY = e.clientY;
    const origPrice = a.price;
    let moved = false;
    let lastPrice = origPrice;
    let rafId: number | null = null;

    const onMove = (ev: PointerEvent) => {
      clearLongPress();
      const newPrice = priceAt(ev.clientY);
      if (newPrice == null || newPrice <= 0) return;
      // Track whether this is a real drag (3px threshold for commit).
      if (!moved && Math.abs(ev.clientY - startY) >= DRAG_THRESHOLD) {
        moved = true;
      }
      lastPrice = newPrice;
      // Update hit strip (instant direct DOM).
      const newY = toY(newPrice);
      if (newY != null) target.style.top = `${newY - HIT_PX}px`;
      // Move the line and pill now so they follow the pointer this frame.
      dragRef.current = { id: a.id, price: newPrice };
      drawRef.current();
      // Batch React state updates (hit strip, pill hover) once per frame.
      if (rafId === null) {
        rafId = requestAnimationFrame(() => {
          rafId = null;
          setDrag({ id: a.id, price: lastPrice });
        });
      }
    };

    const onUp = (ev: PointerEvent) => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      target.removeEventListener("pointermove", onMove as EventListener);
      target.removeEventListener("pointerup", onUp as EventListener);
      try {
        target.releasePointerCapture(ev.pointerId);
      } catch {
        /* ignore */
      }
      clearLongPress();
      document.removeEventListener("mousedown", blockChartEvent, true);
      document.removeEventListener("mousemove", blockChartEvent, true);
      document.removeEventListener("wheel", blockChartEvent, true);
      document.removeEventListener("touchstart", blockChartEvent, true);
      document.removeEventListener("touchmove", blockChartEvent, true);
      // Re-enable chart pan/zoom and restore the prior auto-scale mode now the
      // drag is over. Restoring to the same range doesn't move the view.
      setChartInteractionLocked(ctx.chart, "alert-drag", false);
      priceScale.applyOptions({ autoScale: prevAutoScale });
      if (moved && lastPrice !== origPrice) {
        const condition = conditionForTargetSide(
          a.condition,
          lastPrice,
          lastClose(ctx.candles),
        );
        updateAlert(a.id, {
          price: lastPrice,
          condition,
          ...(a.technicalTarget?.kind === "fixed-price"
            ? { technicalTarget: { version: 1, kind: "fixed-price", price: lastPrice } }
            : {}),
        });
      }
      // Drop the live price after the store commit above so the next draw
      // reads the committed price (or snaps back when nothing changed).
      dragRef.current = null;
      setDrag(null);
      drawRef.current();
    };

    target.addEventListener("pointermove", onMove as EventListener);
    target.addEventListener("pointerup", onUp as EventListener);
  };

  const onStripContextMenu = (a: Alert) => (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    openMenu(a, e.clientX, e.clientY);
  };

  return (
    <>
      {/* zIndex 4: above lightweight-charts' pane canvases (z 1/2), below the
          drawing layer (z 5), so the hover pill is visible over candles. */}
      <div
        ref={containerRef}
        className="absolute inset-0 h-full w-full"
        style={{ pointerEvents: "none", zIndex: 4 }}
      >
        <canvas
          ref={canvasRef}
          className="absolute inset-0 h-full w-full"
          style={{ pointerEvents: "none" }}
        />

        {interactive && menu && (
          <AlertContextMenu
            state={menu}
            lineDisplay={lineDisplay}
            onClose={() => setMenu(null)}
            onToggleLines={(lines) => setLineDisplay({ lines })}
            onChangeColor={setColorPickerAt}
            onEdit={(id) => editAlert(id)}
            onClone={(id) => duplicateAlert(id)}
            onToggleEnabled={(id, enabled) => updateAlert(id, { enabled })}
            onDelete={confirmDeleteAlert}
          />
        )}
        {interactive && colorPickerAt && (
          <ColorPickerPopover
            anchorPoint={colorPickerAt}
            value={alertLineColor(theme, lineDisplay)}
            onChange={(color) => setLineDisplay({ color })}
            onClose={() => setColorPickerAt(null)}
          />
        )}
      </div>

      {/* Delete cell of the hover pill — a real button over the canvas pill,
          rendered outside the pointer-events:none container so it receives
          clicks (same root cause as the hit strips). */}
      {interactive && (() => {
        const pillId = drag?.id ?? hoverId ?? selectedId;
        const pillAlert = pillId ? symbolAlerts.find((a) => a.id === pillId) : undefined;
        if (!pillAlert || pillAlert.locked) return null;
        const line = lineById.get(pillAlert.id);
        if (!line) return null;
        const label = `${pillAlert.symbol} ${ALERT_PILL_CONDITION[pillAlert.condition]} ${fmtPrice(line.price, prec)}`;
        const paneWidth = geometry.timeScaleWidth || geometry.canvasWidth;
        const pill = alertPillLayout(measurePillText(label), paneWidth, line.y);
        return (
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onPointerEnter={() => setHoverId(pillAlert.id)}
            onPointerLeave={() => setHoverId((h) => (h === pillAlert.id ? null : h))}
            onClick={(e) => {
              e.stopPropagation();
              confirmDeleteAlert(pillAlert.id);
              setHoverId(null);
            }}
            className="absolute z-50 flex items-center justify-center"
            data-alert-delete=""
            style={{
              left: pill.deleteX,
              top: pill.y + 1,
              width: ALERT_PILL.deleteWidth - 1,
              height: pill.height - 2,
              color: ALERT_LINE_COLORS[theme].pillText,
              pointerEvents: "auto",
            }}
            title="Remove alert"
            aria-label="Remove alert"
          >
            <Trash2 size={16} />
          </button>
        );
      })()}

      {/* Hit strips rendered OUTSIDE the pointer-events:none container
          so they reliably receive pointer events in all browsers. */}
      {interactive && symbolAlerts.map((a) => {
        const line = lineById.get(a.id);
        if (!line) return null;
        const y = line.y;
        const dragging = drag?.id === a.id;
        const markOnly = !lineDisplay.lines && !dragging;
        const paneWidth = geometry.timeScaleWidth;
        return (
          <div
            key={a.id}
            onPointerDown={onStripPointerDown(a)}
            onPointerEnter={() => setHoverId(a.id)}
            onPointerLeave={() => setHoverId((h) => (h === a.id ? null : h))}
            onContextMenu={onStripContextMenu(a)}
            className="absolute left-0 right-0 z-10"
            data-alert-strip=""
            style={{
              left: markOnly && paneWidth > MARK_HIT_WIDTH ? paneWidth - MARK_HIT_WIDTH : 0,
              top: y - HIT_PX,
              height: HIT_PX * 2,
              pointerEvents: "auto",
              cursor: a.locked || (a.technicalTarget && a.technicalTarget.kind !== "fixed-price") ? "default" : dragging ? "grabbing" : "grab",
              touchAction: "none",
            }}
          />
        );
      })}
      {dialog}
    </>
  );
}

function pillFont(): string {
  return `${ALERT_PILL.fontSize}px ${fontFamily()}`;
}

let pillMeasureContext: CanvasRenderingContext2D | null = null;

/** Text width in the pill font, for placing the DOM delete cell over the canvas pill. */
function measurePillText(text: string): number {
  if (typeof document === "undefined") return 0;
  pillMeasureContext ??= document.createElement("canvas").getContext("2d");
  if (!pillMeasureContext) return 0;
  pillMeasureContext.font = pillFont();
  return pillMeasureContext.measureText(text).width;
}

function roundRect(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
