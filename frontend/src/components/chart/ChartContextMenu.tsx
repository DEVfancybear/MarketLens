"use client";
import { useEffect } from "react";
import { createPortal } from "react-dom";
import {
  AlarmClockPlus,
  ArrowDownRight,
  ArrowUpRight,
  Plus,
  Minus,
  Star,
  StarOff,
  RotateCcw,
  Settings,
  Trash2,
} from "@/components/ui/icons";
import { resetChartView } from "./chartRegistry";
import { useAtomValue, useSetAtom } from "jotai";
import { getDefaultStore } from "jotai";
import {
  symbolAtom,
  drawColorAtom,
  candlesAtom,
  drawingsAtom,
  activeIndicatorsAtom,
  addDrawingAtom,
  clearIndicatorsAtom,
} from "@/store/chartStore";
import { placeOrderAtom, setOrderPrefillAtom } from "@/store/tradeStore";
import { executionModeAtom } from "@/store/mt5Store";
import { chartSettingsOpenAtom, logAtom, setDesktopWorkspaceAtom } from "@/store/uiStore";
import { useAlertStore, CONDITION_SYMBOL } from "@/store/alertStore";
import {
  watchlistSymbolsAtom,
  addWatchlistSymbolAtom,
  removeWatchlistSymbolAtom,
} from "@/store/watchlistStore";
import { inferCondition } from "@/services/alertEngine";
import { useDisplaySymbol, useMarketSymbol } from "@/store/marketSymbolStore";
import { fmtPrice } from "@/utils/format";
import { uid } from "@/utils/id";
import { cn } from "@/utils/cn";
import { useReplayClientProjection } from "@/store/replayClientStore";
import { useDrawingBulkActions } from "./drawing/bulk/useDrawingBulkActions";
import { useFloatingSurface } from "@/hooks/useFloatingSurface";
import { useTerminalPlatform } from "@/hooks/useTerminalPlatform";
import { ChartPopupSurface } from "./ChartPopupSurface";
import { reportFrontendError } from "@/services/feedback/errorReporter";

/** Right-click chart context-menu state (per the spec). */
export interface ContextMenuState {
  visible: boolean;
  /** Viewport (clientX/clientY) anchor for the menu. */
  x: number;
  y: number;
  /** Exact chart price under the cursor (from series.coordinateToPrice). */
  price: number;
  /** Candle time under the cursor, used to anchor drawings. */
  time: number;
}

type MenuItem =
  | { divider: true }
  | {
      divider?: false;
      icon?: React.ReactNode;
      label: string;
      danger?: boolean;
      disabled?: boolean;
      onClick: () => void;
    };

/**
 * TradingView-style chart context menu. Rendered in a portal so it can never be
 * clipped by the chart container, anchored at the cursor and clamped to the
 * viewport. Closes on outside-click and Esc; supports arrow-key navigation.
 */
export function ChartContextMenu({
  state,
  onClose,
}: {
  state: ContextMenuState;
  onClose: () => void;
}) {
  const symbol = useAtomValue(symbolAtom);
  const executionMode = useAtomValue(executionModeAtom);
  const addDrawing = useSetAtom(addDrawingAtom);
  const drawColor = useAtomValue(drawColorAtom);
  const drawings = useAtomValue(drawingsAtom);
  const drawingsCount = drawings.length;
  const indicators = useAtomValue(activeIndicatorsAtom);
  const indicatorsCount = indicators.length;
  const bulk = useDrawingBulkActions();
  const clearIndicators = useSetAtom(clearIndicatorsAtom);
  const place = useSetAtom(placeOrderAtom);
  const setOrderPrefill = useSetAtom(setOrderPrefillAtom);
  const setDesktopWorkspace = useSetAtom(setDesktopWorkspaceAtom);
  const log = useSetAtom(logAtom);
  const openChartSettings = useSetAtom(chartSettingsOpenAtom);
  const createAlert = useAlertStore((s) => s.createAlert);
  const replayActive = Boolean(useReplayClientProjection().snapshot);
  const watchlistSymbols = useAtomValue(watchlistSymbolsAtom);
  const addToWatchlist = useSetAtom(addWatchlistSymbolAtom);
  const removeFromWatchlist = useSetAtom(removeWatchlistSymbolAtom);
  const mobile = useTerminalPlatform() === "mobile";
  const { surfaceRef, layout } = useFloatingSurface({
    x: state.x,
    y: state.y,
  });

  const prec = useMarketSymbol(symbol)?.pricePrecision ?? 2;
  const shown = useDisplaySymbol(symbol);
  const priceStr = fmtPrice(state.price, prec);

  // ---- Initial focus ----
  useEffect(() => {
    const raf = requestAnimationFrame(() =>
      surfaceRef.current
        ?.querySelector<HTMLButtonElement>(
          'button[role="menuitem"]:not([data-chart-popup-drag-handle])',
        )
        ?.focus(),
    );
    return () => cancelAnimationFrame(raf);
  }, [state.x, state.y, surfaceRef]);

  // ---- Arrow-key navigation ----
  const onMenuKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const btns = Array.from(
      surfaceRef.current?.querySelectorAll<HTMLButtonElement>(
        'button[role="menuitem"]:not([data-chart-popup-drag-handle])',
      ) ?? [],
    );
    const i = btns.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      e.key === "ArrowDown"
        ? (i + 1) % btns.length
        : (i - 1 + btns.length) % btns.length;
    btns[next]?.focus();
  };

  // Run an action then close.
  const act = (fn: () => void) => () => {
    fn();
    onClose();
  };

  const prefillOrSimOrder = (side: "long" | "short", type: "limit" | "stop") => {
    if (executionMode === "mt5") {
      setOrderPrefill({ source: "context-menu", side, type, price: state.price });
      if (!mobile) setDesktopWorkspace("trade");
      return;
    }
    place({
      symbol,
      side,
      type,
      price: state.price,
      quantity: 1,
    });
    if (!mobile) setDesktopWorkspace("trade");
  };

  // TradingView chart context menu order and wording.
  const items: MenuItem[] = [
    {
      icon: <RotateCcw size={18} strokeWidth={1.5} />,
      label: "Reset chart view",
      onClick: act(() => {
        if (resetChartView()) log("info", "Chart view reset");
      }),
    },
    { divider: true },
    {
      label: `Copy price ${priceStr}`,
      onClick: act(() => {
        navigator.clipboard?.writeText(priceStr);
        log("info", `Copied ${priceStr}`);
      }),
    },
    { divider: true },
    {
      icon: <AlarmClockPlus size={18} strokeWidth={1.5} />,
      label: `Add alert on ${shown} at ${priceStr}`,
      disabled: replayActive,
      onClick: act(() => {
        if (replayActive) return;
        if (!Number.isFinite(state.price) || state.price <= 0) {
          reportFrontendError(
            new Error("The chart did not provide a valid target price."),
            {
              title: "Alert not created",
              logPrefix: "Chart context alert has invalid price",
            },
          );
          return;
        }
        const candles = getDefaultStore().get(candlesAtom);
        const current = candles[candles.length - 1]?.close;
        const condition = inferCondition(state.price, current);
        try {
          createAlert({ symbol, condition, price: state.price });
        } catch (error) {
          reportFrontendError(error, {
            title: "Alert not created",
            logPrefix: "Chart context alert validation failed",
          });
          return;
        }
        log(
          "info",
          `Alert created: ${symbol} ${CONDITION_SYMBOL[condition]} ${priceStr}`,
        );
      }),
    },
    {
      icon: <ArrowDownRight size={18} strokeWidth={1.5} />,
      label: `Sell 1 ${shown} @ ${priceStr} limit`,
      onClick: act(() => prefillOrSimOrder("short", "limit")),
    },
    {
      icon: <ArrowUpRight size={18} strokeWidth={1.5} />,
      label: `Buy 1 ${shown} @ ${priceStr} stop`,
      onClick: act(() => prefillOrSimOrder("long", "stop")),
    },
    {
      icon: <Plus size={18} strokeWidth={1.5} />,
      label: `Add order on ${shown} at ${priceStr}`,
      onClick: act(() => {
        setOrderPrefill({
          source: "context-menu",
          type: "limit",
          price: state.price,
        });
        if (!mobile) setDesktopWorkspace("trade");
      }),
    },
    { divider: true },
    {
      icon: <Minus size={18} strokeWidth={1.5} />,
      label: `Draw horizontal line at ${priceStr}`,
      onClick: act(() => {
        addDrawing({
          id: uid("dw"),
          tool: "horizontal",
          color: drawColor,
          lineWidth: 1.5,
          points: [{ time: state.time, price: state.price }],
        });
      }),
    },
    { divider: true },
    watchlistSymbols.includes(symbol)
      ? {
          icon: <StarOff size={18} strokeWidth={1.5} />,
          label: `Remove ${shown} from watchlist`,
          onClick: act(() => removeFromWatchlist(symbol)),
        }
      : {
          icon: <Star size={18} strokeWidth={1.5} />,
          label: `Add ${shown} to watchlist`,
          onClick: act(() => addToWatchlist(symbol)),
        },
    { divider: true },
    {
      icon: <Trash2 size={18} strokeWidth={1.5} />,
      label: drawingsCount === 1 ? "Remove 1 drawing" : `Remove ${drawingsCount} drawings`,
      disabled: drawingsCount === 0,
      onClick: act(() => {
        bulk.remove({ kind: "all" });
        log("info", `Removed ${drawingsCount} drawing(s)`);
      }),
    },
    {
      label: "Remove indicators",
      disabled: indicatorsCount === 0,
      onClick: act(() => {
        clearIndicators();
        log("info", `Removed ${indicatorsCount} indicator(s)`);
      }),
    },
    { divider: true },
    {
      icon: <Settings size={18} strokeWidth={1.5} />,
      label: "Settings…",
      onClick: act(() => openChartSettings(true)),
    },
  ];

  if (typeof document === "undefined") return null;

  return createPortal(
    <ChartPopupSurface
      ref={surfaceRef}
      dragLabel="Move chart actions menu"
      showDragHandle={mobile}
      dragHandleRole={mobile ? "menuitem" : undefined}
      resetKey={`${state.x}:${state.y}`}
      onDismiss={onClose}
      consumeOutsidePointerDown={mobile}
      role="menu"
      aria-label="Chart actions"
      onKeyDown={onMenuKeyDown}
      style={{
        left: layout.x,
        top: layout.y,
        maxWidth: layout.maxWidth || undefined,
        maxHeight: layout.maxHeight || undefined,
        transformOrigin: "top left",
      }}
      className={cn(
        "tv-menu tv-action-menu context-menu-pop fixed z-1000 min-w-[260px] overflow-x-hidden overflow-y-auto",
        mobile && "mobile-chart-popup-portal",
      )}
    >
      {items.map((it, i) =>
        "divider" in it && it.divider ? (
          <div key={`d${i}`} className="tv-menu-separator" role="separator" />
        ) : (
          <button
            key={(it as Exclude<MenuItem, { divider: true }>).label}
            role="menuitem"
            tabIndex={-1}
            disabled={(it as Exclude<MenuItem, { divider: true }>).disabled}
            onClick={(it as Exclude<MenuItem, { divider: true }>).onClick}
            className="tv-menu-item focus:bg-(--menu-hover)"
          >
            <span className="tv-menu-icon">
              {(it as Exclude<MenuItem, { divider: true }>).icon}
            </span>
            <span className="flex-1">
              {(it as Exclude<MenuItem, { divider: true }>).label}
            </span>
          </button>
        ),
      )}
    </ChartPopupSurface>,
    document.body,
  );
}
