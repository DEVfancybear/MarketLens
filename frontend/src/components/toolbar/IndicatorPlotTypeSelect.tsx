"use client";

import { TvSelect, type TvSelectOption } from "@/components/ui/TvSelect";
import type { PinePlotTypeId } from "@/services/pineRuntimeTypes";

/** 28px TradingView plot-type icon (stroke paths on a 28 grid). */
function PlotTypeIcon({ children }: { children: React.ReactNode }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28" width="28" height="28" fill="none">
      {children}
    </svg>
  );
}

/**
 * tradingview.com indicator Style tab plot-type menu (measured 2026-12-11 on
 * an oscillator): order, labels and icons as listed there.
 */
const PLOT_TYPE_OPTIONS: TvSelectOption<PinePlotTypeId>[] = [
  {
    value: "line",
    label: "Line",
    icon: <PlotTypeIcon><path stroke="currentColor" d="M5.5 16.5l4.586-4.586a2 2 0 0 1 2.828 0l3.172 3.172a2 2 0 0 0 2.828 0L23.5 10.5" /></PlotTypeIcon>,
  },
  {
    value: "linebr",
    label: "Line with breaks",
    icon: (
      <PlotTypeIcon>
        <path stroke="currentColor" d="M5.5 16.5l5-5a1.414 1.414 0 0 1 2 0m11-1l-5 5a1.414 1.414 0 0 1-2 0" />
        <path fill="currentColor" d="M14 5h1v2h-1zM14 10h1v2h-1zM14 15h1v2h-1zM14 20h1v2h-1z" />
      </PlotTypeIcon>
    ),
  },
  {
    value: "stepline",
    label: "Step line",
    icon: <PlotTypeIcon><path stroke="currentColor" d="M5.5 17v5.5h4v-18h4v12h4v-9h4V21" /></PlotTypeIcon>,
  },
  {
    value: "steplinebr",
    label: "Step line with breaks",
    icon: <PlotTypeIcon><path fill="currentColor" d="M14 3h1v2h-1V3Zm1 5h-1v2h1V8Zm-1 5h1v2h-1v-2Zm0 5h1v2h-1v-2Zm0 5h1v2h-1v-2ZM10 5h2V4H9v18H6v-5H5v6h5V5Zm11 16h1V7h-5v10h1V8h3v13Z" /></PlotTypeIcon>,
  },
  {
    value: "stepline_diamond",
    label: "Step line with diamonds",
    icon: <PlotTypeIcon><path fill="currentColor" fillRule="evenodd" d="M9.8 2.7l.7-.7.7.7 2.1 2.1.2.2H18v9.5l.2.2 2.1 2.1.2.2H24v1h-3.5l-.2.2-2.1 2.1-.7.7-.7-.7-2.1-2.1-.7-.7.7-.7 2.1-2.1.2-.2V6h-3.5l-.2.2-2.1 2.1-.2.2V24H5.5v-1H10V8.5l-.2-.2-2.1-2.1-.7-.7.7-.7 2.1-2.1zM8.4 5.5l2.09 2.09 2.09-2.09-2.09-2.09L8.41 5.5zm9.09 14.09l-2.09-2.09 2.09-2.09 2.09 2.09-2.09 2.09z" /></PlotTypeIcon>,
  },
  {
    value: "histogram",
    label: "Histogram",
    icon: <PlotTypeIcon><path stroke="currentColor" d="M4.5 20v-7m3 7V10m3 10V8m3 12V10m3 10v-8m3 8V10m3 10V8" /></PlotTypeIcon>,
  },
  {
    value: "cross",
    label: "Cross",
    icon: <PlotTypeIcon><path stroke="currentColor" d="M17 8.5h7M20.5 12V5M10 19.5h7M13.5 23v-7M3 12.5h7M6.5 16V9" /></PlotTypeIcon>,
  },
  {
    value: "area",
    label: "Area",
    icon: <PlotTypeIcon><path stroke="currentColor" d="M5.5 13.52v4.98a1 1 0 0 0 1 1h15a1 1 0 0 0 1-1V8.914c0-.89-1.077-1.337-1.707-.707l-4.66 4.66a1 1 0 0 1-1.332.074l-3.716-2.973a1 1 0 0 0-1.198-.039l-3.96 2.772a1 1 0 0 0-.427.82z" /></PlotTypeIcon>,
  },
  {
    value: "areabr",
    label: "Area with breaks",
    icon: (
      <PlotTypeIcon>
        <path stroke="currentColor" d="M13 11.5l-1.915-1.532a1 1 0 0 0-1.198-.039l-3.96 2.772a1 1 0 0 0-.427.82V18.5a1 1 0 0 0 1 1H13m3.5-7l4.293-4.293c.63-.63 1.707-.184 1.707.707V18.5a1 1 0 0 1-1 1H16" />
        <path fill="currentColor" d="M14 6h1v2h-1zM14 11h1v2h-1zM14 16h1v2h-1zM14 21h1v2h-1z" />
      </PlotTypeIcon>
    ),
  },
  {
    value: "columns",
    label: "Columns",
    icon: <PlotTypeIcon><path stroke="currentColor" d="M6.5 12.5v8h3v-8h-3zM12.5 7.5v13h3v-13h-3zM18.5 15.5v5h3v-5h-3z" /></PlotTypeIcon>,
  },
  {
    value: "circles",
    label: "Circles",
    icon: <PlotTypeIcon><path stroke="currentColor" d="M10.5 13a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM16.5 19a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM22.5 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z" /></PlotTypeIcon>,
  },
];

export function isPinePlotTypeId(value: unknown): value is PinePlotTypeId {
  return PLOT_TYPE_OPTIONS.some((option) => option.value === value);
}

/**
 * The 34x34 plot-type button next to a plot colour. Its menu (203px card) has
 * a "Price line" switch that keeps the menu open, a separator, then the plot
 * types; picking a type closes it.
 */
export function IndicatorPlotTypeSelect({
  value,
  priceLine,
  onChange,
  onPriceLineChange,
}: {
  value: PinePlotTypeId;
  priceLine: boolean;
  onChange: (value: PinePlotTypeId) => void;
  onPriceLineChange: (value: boolean) => void;
}) {
  return (
    <TvSelect<PinePlotTypeId>
      value={value}
      options={PLOT_TYPE_OPTIONS}
      onChange={onChange}
      iconTrigger
      aria-label="Plot type"
      listClassName="tv-plot-type-menu"
      header={
        <div className="tv-plot-type-header">
          <button
            type="button"
            role="switch"
            aria-checked={priceLine}
            className="tv-plot-type-switch-row"
            onClick={() => onPriceLineChange(!priceLine)}
          >
            <span>Price line</span>
            <span className="tv-switch" aria-hidden />
          </button>
        </div>
      }
    />
  );
}
