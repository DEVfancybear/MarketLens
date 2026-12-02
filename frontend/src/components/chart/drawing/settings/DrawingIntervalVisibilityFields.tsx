import { Check } from "@/components/ui/icons";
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
  const left = ((range.from - unit.min) / span) * 100;
  const right = ((range.to - unit.min) / span) * 100;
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
    <div className="flex items-center gap-3" data-interval-unit={unit.id}>
      <button
        type="button"
        role="checkbox"
        aria-checked={range.enabled}
        aria-label={`Show on ${unit.label.toLowerCase()}`}
        onClick={() => onChange({ ...range, enabled: !range.enabled })}
        className="flex w-[92px] shrink-0 items-center gap-2 text-[14px] text-ink-muted"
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
      <input
        type="number"
        aria-label={`${unit.label} from`}
        value={range.from}
        min={unit.min}
        max={unit.max}
        disabled={!range.enabled}
        onChange={(event) => setBound("from", Number(event.target.value))}
        className="tv-input w-[52px] px-1.5 text-center"
      />
      <div className={`relative h-[34px] min-w-0 flex-1 ${range.enabled ? "" : "opacity-40"}`}>
        <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-terminal-input" />
        <div
          className="absolute top-1/2 h-1 -translate-y-1/2 rounded-full bg-brand"
          style={{ left: `${left}%`, right: `${100 - right}%` }}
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
      <input
        type="number"
        aria-label={`${unit.label} to`}
        value={range.to}
        min={unit.min}
        max={unit.max}
        disabled={!range.enabled}
        onChange={(event) => setBound("to", Number(event.target.value))}
        className="tv-input w-[52px] px-1.5 text-center"
      />
    </div>
  );
}
