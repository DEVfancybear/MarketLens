import { Check } from "@/components/ui/icons";
import { ExactNumberField } from "./DrawingCoordinatesFields";
import type { DrawingIntervalVisibility, Timeframe } from "../../../../types";
import {
  drawingIntervalUnitRange,
  setDrawingIntervalUnitRange,
  supportedDrawingIntervalUnits,
  type DrawingIntervalUnit,
  type DrawingIntervalUnitRange,
} from "../visibility/drawingIntervalVisibility";

/**
 * TradingView "Visibility" tab: one row per interval unit with a checkbox,
 * from/to inputs and a two-thumb range slider. Persisted as the explicit
 * timeframe list the chart supports.
 */
export function DrawingIntervalVisibilityFields({
  value,
  onChange,
}: {
  value: DrawingIntervalVisibility | undefined;
  /** Kept for API compatibility; TradingView's tab has no "current" presets. */
  currentTimeframe?: Timeframe;
  onChange: (value: DrawingIntervalVisibility | undefined) => void;
}) {
  return (
    <div className="space-y-3" data-interval-visibility>
      {supportedDrawingIntervalUnits().map((unit) => (
        <IntervalUnitRow
          key={unit.id}
          unit={unit}
          range={drawingIntervalUnitRange(value, unit)}
          onChange={(range) => onChange(setDrawingIntervalUnitRange(value, unit, range))}
        />
      ))}
    </div>
  );
}

function IntervalUnitRow({
  unit,
  range,
  onChange,
}: {
  unit: DrawingIntervalUnit;
  range: DrawingIntervalUnitRange;
  onChange: (range: DrawingIntervalUnitRange) => void;
}) {
  const span = unit.max - unit.min || 1;
  const fromFraction = (range.from - unit.min) / span;
  const toFraction = (range.to - unit.min) / span;
  const setBound = (key: "from" | "to", raw: number) => {
    if (!Number.isFinite(raw)) return;
    const bounded = Math.max(unit.min, Math.min(unit.max, Math.round(raw)));
    onChange({
      ...range,
      from: key === "from" ? Math.min(bounded, range.to) : range.from,
      to: key === "to" ? Math.max(bounded, range.from) : range.to,
    });
  };
  return (
    // TradingView row: checkbox + label in a 96 px column, 100x34 from box,
    // range slider, 100x34 to box, 8 px apart.
    <div className="flex items-center gap-2" data-interval-unit={unit.id}>
      <button
        type="button"
        role="checkbox"
        aria-checked={range.enabled}
        aria-label={`Show on ${unit.label.toLowerCase()}`}
        onClick={() => onChange({ ...range, enabled: !range.enabled })}
        className="flex w-[88px] shrink-0 items-center gap-2 text-[14px] text-ink-muted"
      >
        <span
          className={`flex h-[18px] w-[18px] items-center justify-center rounded-[4px] border ${
            range.enabled ? "border-brand bg-brand text-white" : "border-terminal-border-strong"
          }`}
        >
          {range.enabled && <Check size={13} strokeWidth={2.5} />}
        </span>
        {unit.label}
      </button>
      <ExactNumberField
        label={`${unit.label} from`}
        value={range.from}
        step={1}
        min={unit.min}
        max={unit.max}
        disabled={!range.enabled}
        onCommit={(next) => setBound("from", next)}
      />
      {/* tradingview.com: 10px #303030 track (r5) 9px after the from box, the
          selected span #dbdbdb between the 12px pointers' centres. */}
      <div className={`relative ml-px h-[34px] min-w-0 flex-1 ${range.enabled ? "" : "opacity-40"}`}>
        <div className="absolute inset-x-0 top-1/2 h-[10px] -translate-y-1/2 rounded-[5px] bg-[var(--range-track)]" />
        <div
          className="absolute top-1/2 h-[10px] -translate-y-1/2 bg-[var(--range-fill)]"
          style={{
            left: `calc(6px + (100% - 12px) * ${fromFraction})`,
            right: `calc(6px + (100% - 12px) * ${1 - toFraction})`,
          }}
        />
        {(["from", "to"] as const).map((key) => (
          <input
            key={key}
            type="range"
            aria-label={`${unit.label} ${key} slider`}
            min={unit.min}
            max={unit.max}
            value={range[key]}
            disabled={!range.enabled}
            onChange={(event) => setBound(key, Number(event.target.value))}
            className="tv-range-thumb pointer-events-none absolute inset-0 h-full w-full appearance-none bg-transparent"
          />
        ))}
      </div>
      <ExactNumberField
        label={`${unit.label} to`}
        value={range.to}
        step={1}
        min={unit.min}
        max={unit.max}
        disabled={!range.enabled}
        onCommit={(next) => setBound("to", next)}
      />
    </div>
  );
}
