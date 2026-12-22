"use client";
/**
 * PositionSettingsDialog — TradingView-style settings for the Long/Short
 * position tool. Tabs: Inputs (account / risk / entry / profit / stop),
 * Style (line width, zone opacity), Visibility (labels). Changes apply live.
 */
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, X } from "@/components/ui/icons";
import { useAtomValue, useSetAtom } from "jotai";
import { useMarketSymbol } from "@/store/marketSymbolStore";
import { STANDARD_ACCOUNT_DEFAULT_RISK_PERCENT } from "@/services/execution/orderRiskDefaults";
import {
  editingDrawingIdAtom,
  candlesAtom,
  drawingsAtom,
  setEditingDrawingAtom,
  symbolAtom,
  timeframeAtom,
  updateDrawingAtom,
  saveDrawingToolDefaultsAtom,
} from "@/store/chartStore";
import { useDraggableDialog } from "@/hooks/useDraggableDialog";
import { useSettingsTab } from "@/hooks/useSettingsTab";
import {
  POSITION_INFO_BLOCKS,
  resolvePositionInfoBlocks,
  type Drawing,
} from "@/types";
import { cn } from "@/utils/cn";
import {
  formatPriceByTick,
  levelFromTicks,
  roundToTick,
  safeTickSize,
  ticksBetween,
} from "./drawing/tools/positionMetrics";
import { getDrawingSettingsSchema } from "./drawing/settings/drawingSettingsSchema";
import { CheckRow, MultiSelect, NumberField, Row, SectionTitle, Select, SettingsRows, SettingsTitle } from "./drawing/settings/DrawingSettingsFields";

const POSITION_INFO_BLOCK_OPTIONS = POSITION_INFO_BLOCKS.map((block) => ({ value: block.id, label: block.label }));
import {
  drawingCommandManager,
  PreviewedPropertyChangeCommand,
} from "./drawing/history/CommandManager";
import {
  buildDrawingSettingsCommit,
  buildDrawingSettingsRevert,
} from "./drawing/settings/drawingSettingsTransaction";
import { DrawingIntervalVisibilityFields } from "./drawing/settings/DrawingIntervalVisibilityFields";
import { DrawingCoordinatesFields } from "./drawing/settings/DrawingCoordinatesFields";
import {
  ColorPickerPopover,
  ColorSwatchButton,
} from "@/components/ui/ColorPicker";

const FONT_SIZES = [10, 11, 12, 14, 16, 18, 20, 24, 28, 32];

type Tab = "inputs" | "style" | "coordinates" | "visibility";

/** TradingView colour button; with `line` it also shows and edits the thickness. */
function ColorButton({
  color,
  open,
  onToggle,
  onPick,
  line,
}: {
  color: string;
  open: boolean;
  onToggle: () => void;
  onPick: (color: string) => void;
  line?: { width: number; onWidth: (width: number) => void };
}) {
  return (
    <>
      <ColorSwatchButton color={color} onClick={onToggle} expanded={open} line={line} />
      {open && (
        <ColorPickerPopover
          value={color}
          onChange={onPick}
          onClose={onToggle}
          line={line}
        />
      )}
    </>
  );
}

/** Puts back the style captured when the dialog opened (Cancel / Escape). */
function revertDrawingSettings(
  drawing: Drawing,
  snap: Drawing | null,
  updateDrawing: (arg: { id: string; patch: Partial<Drawing> }) => void,
): void {
  if (snap?.id !== drawing.id) return;
  // Full revert: cover every key in either the current or the snapshot
  // object so fields ADDED during editing (e.g. bold) are cleared too.
  updateDrawing({ id: drawing.id, patch: buildDrawingSettingsRevert(drawing, snap) });
}

export function PositionSettingsDialog() {
  const editingId = useAtomValue(editingDrawingIdAtom);
  const drawings = useAtomValue(drawingsAtom);
  const candles = useAtomValue(candlesAtom);
  const symbol = useAtomValue(symbolAtom);
  const timeframe = useAtomValue(timeframeAtom);
  const marketSymbol = useMarketSymbol(symbol);
  const setEditing = useSetAtom(setEditingDrawingAtom);
  const updateDrawing = useSetAtom(updateDrawingAtom);
  const saveToolDefaults = useSetAtom(saveDrawingToolDefaultsAtom);
  const [pop, setPop] = useState<string | null>(null);
  const snapshot = useRef<Drawing | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const { dialogRef, dialogElementRef, dialogStyle, dragHandleProps, dragHandleClassName } =
    useDraggableDialog();

  const drawing = drawings.find((d) => d.id === editingId) ?? null;
  const settings = drawing ? getDrawingSettingsSchema(drawing.tool) : null;
  const isPosition = settings?.profile === "position";
  const [tab, setTab] = useSettingsTab<Tab>("drawing", (settings?.tabs ?? []) as readonly Tab[]);

  // The immutable snapshot is captured only when the id opens.
  const openPosition = useEffectEvent(() => {
    if (editingId && drawing && snapshot.current?.id !== editingId) {
      snapshot.current = structuredClone(drawing);
      returnFocus.current = document.activeElement as HTMLElement | null;
    }
    if (!editingId) {
      snapshot.current = null;
      returnFocus.current?.focus();
    }
  });
  useEffect(() => {
    openPosition();
  }, [editingId]);

  useEffect(() => {
    if (editingId && isPosition) dialogElementRef.current?.focus();
  }, [dialogElementRef, editingId, isPosition]);

  // The drawing as last rendered, like the Cancel button.
  const cancelOnEscape = useEffectEvent(() => {
    if (!drawing || !settings || !isPosition) return;
    revertDrawingSettings(drawing, snapshot.current, updateDrawing);
    setEditing(null);
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && editingId) cancelOnEscape();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editingId, setEditing]);

  if (typeof document === "undefined" || !drawing || !settings || !isPosition) return null;

  const cancel = () => {
    revertDrawingSettings(drawing, snapshot.current, updateDrawing);
    setEditing(null);
  };
  const ok = () => {
    const snap = snapshot.current;
    if (snap?.id === drawing.id) {
      const change = buildDrawingSettingsCommit(drawing, snap);
      if (change) {
        drawingCommandManager.execute(new PreviewedPropertyChangeCommand(
          updateDrawing, drawing.id,
          change.after, change.before,
        ));
      }
    }
    saveToolDefaults(drawing);
    setEditing(null);
  };
  const patch = (p: Partial<Drawing>) =>
    updateDrawing({ id: drawing.id, patch: p });

  const isLong = settings.positionSide === "long";
  const tick = safeTickSize(marketSymbol?.tickSize);
  const entry = roundToTick(drawing.points[0]?.price ?? 0, tick);
  const target = roundToTick(drawing.points[1]?.price ?? entry, tick);
  const stop = roundToTick(drawing.points[2]?.price ?? entry, tick);
  const priceFieldValue = (price: number) =>
    Number(formatPriceByTick(price, tick, marketSymbol?.pricePrecision ?? 2));

  // Patch a single point's price, keeping the others intact.
  const setPointPrice = (idx: number, price: number) => {
    const pts = drawing.points.map((p) => ({ ...p }));
    if (pts[idx]) {
      pts[idx] = { ...pts[idx], price: roundToTick(price, tick) };
      patch({ points: pts });
    }
  };
  // Profit/stop sit on the correct side of entry for the position direction.
  const profitDir = isLong ? 1 : -1;
  const stopDir = isLong ? -1 : 1;
  const profitTicks = ticksBetween(entry, target, tick);
  const stopTicks = ticksBetween(entry, stop, tick);
  const priceOnSide = (price: number, dir: 1 | -1) =>
    entry + dir * Math.abs(roundToTick(price, tick) - entry);
  const setEntryPrice = (price: number) => {
    const pts = drawing.points.map((p) => ({ ...p }));
    if (!pts[0]) return;
    const nextEntry = roundToTick(price, tick);
    pts[0] = { ...pts[0], price: nextEntry };
    if (pts[1])
      pts[1] = {
        ...pts[1],
        price: levelFromTicks(nextEntry, profitTicks, profitDir, tick),
      };
    if (pts[2])
      pts[2] = {
        ...pts[2],
        price: levelFromTicks(nextEntry, stopTicks, stopDir, tick),
      };
    patch({ points: pts });
  };
  const setProfitPrice = (price: number) =>
    setPointPrice(
      1,
      levelFromTicks(
        entry,
        ticksBetween(entry, priceOnSide(price, profitDir), tick),
        profitDir,
        tick,
      ),
    );
  const setStopPrice = (price: number) =>
    setPointPrice(
      2,
      levelFromTicks(
        entry,
        ticksBetween(entry, priceOnSide(price, stopDir), tick),
        stopDir,
        tick,
      ),
    );

  const accountSize = drawing.accountSize ?? 1000;
  const riskValue =
    drawing.riskValue ?? STANDARD_ACCOUNT_DEFAULT_RISK_PERCENT;
  const riskUnit = drawing.riskUnit ?? "%";
  const lotSize = drawing.lotSize ?? 1;
  const leverage = drawing.leverage ?? 1;
  const tabBtn = (id: Tab, label: string) => (
    <button
      key={id}
      role="tab"
      aria-selected={tab === id}
      onClick={() => setTab(id)}
      className="tv-dialog-tab"
    >
      {label}
    </button>
  );
  return createPortal(
    <div
      data-chart-ui
      className="platform-dialog-overlay fixed inset-0 z-110 flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) cancel();
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={`${settings.title} settings`}
        tabIndex={-1}
        style={dialogStyle}
        // tradingview.com widens drawing dialogs to fit the Visibility rows (453 px).
        className={cn("tv-dialog platform-dialog max-h-[calc(100dvh-40px)] max-w-[calc(100vw-24px)]", tab === "visibility" ? "w-[453px]" : "w-[380px]")}
      >
        {/* Header */}
        <div
          data-dialog-header
          {...dragHandleProps}
          className={cn(
            "tv-dialog-header",
            dragHandleClassName,
          )}
        >
          <SettingsTitle title={settings.title}>
            {drawing.tradeStatus === "tp_hit" && (
              <span className="rounded-full bg-bull/20 px-2 py-0.5 text-xs font-medium text-bull">
                TP Hit
              </span>
            )}
            {drawing.tradeStatus === "sl_hit" && (
              <span className="rounded-full bg-bear/20 px-2 py-0.5 text-xs font-medium text-bear">
                SL Hit
              </span>
            )}
          </SettingsTitle>
          <button
            onClick={cancel}
            aria-label="Close settings"
            className="rounded-[4px] p-1 text-ink-muted hover:bg-(--menu-hover) hover:text-ink"
          >
            <X size={24} strokeWidth={1.5} />
          </button>
        </div>

        {/* Tabs */}
        <div data-dialog-tabs role="tablist" aria-label="Drawing settings sections" className="tv-dialog-tabs">
          {(settings.tabs as readonly Tab[]).map((id) => tabBtn(id, id[0].toUpperCase() + id.slice(1)))}
        </div>

        <div data-dialog-body className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {tab === "inputs" && (
            <SettingsRows>
              <Row label="Account size">
                <NumberField
                  value={accountSize}
                  onCommit={(v) => patch({ accountSize: v })}
                />
                <Select
                  value={drawing.accountCurrency ?? "Default"}
                  onChange={(v) => patch({ accountCurrency: v })}
                  options={["Default", "USD", "EUR", "GBP", "JPY", "AUD"].map(
                    (c) => ({ value: c, label: c }),
                  )}
                />
              </Row>
              <Row label="Lot size">
                <NumberField
                  value={lotSize}
                  onCommit={(v) => patch({ lotSize: v })}
                />
              </Row>
              <Row label="Risk">
                <NumberField
                  value={riskValue}
                  onCommit={(v) =>
                    patch({ riskValue: v, riskValueDefaulted: false })
                  }
                />
                <Select
                  value={riskUnit}
                  onChange={(v) =>
                    patch({ riskUnit: v, riskValueDefaulted: false })
                  }
                  options={[
                    { value: "%", label: "%" },
                    { value: "amount", label: "Amount" },
                  ]}
                />
              </Row>
              <Row label="Entry price">
                <NumberField
                  value={priceFieldValue(entry)}
                  step={tick}
                  onCommit={setEntryPrice}
                />
              </Row>
              <Row label="Leverage">
                <NumberField
                  value={leverage}
                  onCommit={(v) => patch({ leverage: v })}
                />
              </Row>

              <SectionTitle gap>Profit level</SectionTitle>
              <Row label="Ticks">
                <NumberField
                  value={profitTicks}
                  onCommit={(t) =>
                    setPointPrice(1, levelFromTicks(entry, t, profitDir, tick))
                  }
                />
              </Row>
              <Row label="Price">
                <NumberField
                  value={priceFieldValue(target)}
                  step={tick}
                  onCommit={setProfitPrice}
                />
              </Row>

              <SectionTitle gap>Stop level</SectionTitle>
              <Row label="Ticks">
                <NumberField
                  value={stopTicks}
                  onCommit={(t) =>
                    setPointPrice(2, levelFromTicks(entry, t, stopDir, tick))
                  }
                />
              </Row>
              <Row label="Price">
                <NumberField
                  value={priceFieldValue(stop)}
                  step={tick}
                  onCommit={setStopPrice}
                />
              </Row>

              <Row label="QTY precision" gap>
                <Select
                  value={drawing.qtyPrecision ?? -1}
                  onChange={(v) =>
                    patch({ qtyPrecision: v === -1 ? undefined : Number(v) })
                  }
                  options={[
                    { value: -1, label: "Default" },
                    ...[0, 1, 2, 3, 4].map((p) => ({
                      value: p,
                      label: String(p),
                    })),
                  ]}
                />
              </Row>

            </SettingsRows>
          )}

          {tab === "style" && (
            <SettingsRows>
              <Row label="Lines">
                {/* TradingView: colour + thickness, no line style (2026-12-03). */}
                <ColorButton
                  color={drawing.color || "#808080"}
                  open={pop === "line-color"}
                  onToggle={() => setPop(pop === "line-color" ? null : "line-color")}
                  onPick={(c) => {
                    patch({ color: c });
                    setPop(null);
                  }}
                  line={{
                    width: drawing.lineWidth ?? 1,
                    onWidth: (lineWidth) => patch({ lineWidth }),
                  }}
                />
              </Row>
              <Row label="Stop color">
                <ColorButton
                  color={drawing.stopColor ?? "#f23645"}
                  open={pop === "stop"}
                  onToggle={() => setPop(pop === "stop" ? null : "stop")}
                  onPick={(c) => {
                    patch({ stopColor: c });
                    setPop(null);
                  }}
                />
              </Row>
              <Row label="Target color">
                <ColorButton
                  color={drawing.targetColor ?? "#089981"}
                  open={pop === "target"}
                  onToggle={() => setPop(pop === "target" ? null : "target")}
                  onPick={(c) => {
                    patch({ targetColor: c });
                    setPop(null);
                  }}
                />
              </Row>
              <Row label="Text">
                <ColorButton
                  color={drawing.textColor ?? "#ffffff"}
                  open={pop === "text"}
                  onToggle={() => setPop(pop === "text" ? null : "text")}
                  onPick={(c) => {
                    patch({ textColor: c });
                    setPop(null);
                  }}
                />
                <Select
                  value={drawing.fontSize ?? 12}
                  onChange={(v) => patch({ fontSize: Number(v) })}
                  options={FONT_SIZES.map((s) => ({
                    value: s,
                    label: String(s),
                  }))}
                />
              </Row>
              <CheckRow
                label="Price labels"
                checked={drawing.showLabels !== false}
                onChange={(v) => patch({ showLabels: v })}
              />

              <SectionTitle>Info</SectionTitle>
              <Row label="Stats">
                <MultiSelect
                  label="Stats"
                  options={POSITION_INFO_BLOCK_OPTIONS}
                  values={[...resolvePositionInfoBlocks(drawing)]}
                  emptyLabel="None"
                  summaryCase="as-is"
                  open={pop === "stats"}
                  onToggle={() => setPop(pop === "stats" ? null : "stats")}
                  onChange={(v) => patch({ positionInfoBlocks: v })}
                />
              </Row>
              <CheckRow
                label="Compact stats mode"
                checked={!!drawing.compactStats}
                onChange={(v) => patch({ compactStats: v })}
              />
              <CheckRow
                label="Always show stats"
                checked={drawing.alwaysShowStats === true}
                onChange={(v) => patch({ alwaysShowStats: v })}
              />
            </SettingsRows>
          )}

          {tab === "coordinates" && (
            <DrawingCoordinatesFields
              points={drawing.points}
              candles={candles}
              labels={settings.coordinateLabels}
              onChange={(points) => patch({ points })}
            />
          )}

          {tab === "visibility" && (
            <>
              <Row label="Labels">
                <button
                  onClick={() => patch({ showLabels: drawing.showLabels === false })}
                  className={cn(
                    "rounded-sm border px-2.5 py-1 text-xs transition-colors",
                    drawing.showLabels !== false
                      ? "border-terminal-border-strong bg-brand text-(--accent-contrast)"
                      : "border-terminal-border-strong text-ink-muted hover:bg-terminal-hover hover:text-ink",
                  )}
                >
                  {drawing.showLabels !== false ? "Shown" : "Hidden"}
                </button>
              </Row>
              <DrawingIntervalVisibilityFields
                value={drawing.intervalVisibility}
                currentTimeframe={timeframe}
                onChange={(intervalVisibility) => patch({ intervalVisibility })}
              />
            </>
          )}
        </div>
        <div data-dialog-footer className="tv-dialog-footer">
          <button
            type="button"
            className="tv-button min-w-[100px] justify-between"
          >
            <span>Template</span>
            <ChevronDown size={15} className="text-ink-faint" />
          </button>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={cancel}
              className="tv-button tv-button-secondary"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={ok}
              className="tv-button tv-button-primary"
            >
              Ok
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
