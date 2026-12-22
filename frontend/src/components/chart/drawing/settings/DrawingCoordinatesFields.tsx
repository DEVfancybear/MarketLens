import { useEffect, useRef, useState, type ReactNode } from "react";
import { TvNumberInput } from "@/components/ui/TvNumberInput";
import type { Candle, Point } from "../../../../types";
import { parseNumberDraft } from "../tools/positionInput";
import {
  nearestCandleIndex,
  timeAtCandleIndex,
  updateDrawingPoint,
} from "../coordinates/drawingCoordinates";

/**
 * tradingview.com drawing-dialog number box (Coordinates, Visibility): the
 * 100x34 chevron field. Prices show the symbol precision ("104.900") and step
 * by one tick; bar indexes and interval bounds step by 1. A box left as shown
 * commits nothing, so a rounded display never moves the stored value.
 */
export function ExactNumberField({
  label,
  value,
  onCommit,
  decimals,
  step,
  min,
  max,
  disabled = false,
  className,
}: {
  label: string;
  value: number;
  onCommit: (value: number) => void;
  /** Fixed decimals of the shown text (price precision). */
  decimals?: number;
  /** Chevron / arrow step; defaults to one unit of the last shown decimal. */
  step?: number;
  min?: number;
  max?: number;
  disabled?: boolean;
  className?: string;
}) {
  const shown = decimals == null ? String(value) : value.toFixed(decimals);
  const [draft, setDraft] = useState(shown);
  useEffect(() => setDraft(shown), [shown]);
  // Escape leaves the box before React has put the old text back into it.
  const dropped = useRef(false);
  const commit = (text: string) => {
    if (dropped.current) {
      dropped.current = false;
      return;
    }
    if (text === shown) return;
    const parsed = parseNumberDraft(text);
    if (parsed != null) {
      const bounded = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, parsed));
      onCommit(bounded);
      setDraft(decimals == null ? String(bounded) : bounded.toFixed(decimals));
    } else setDraft(shown);
  };
  return (
    <TvNumberInput
      ariaLabel={label}
      value={draft}
      step={step ?? (decimals ? 10 ** -decimals : 1)}
      min={min}
      max={max}
      disabled={disabled}
      onChange={setDraft}
      onCommit={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        // TradingView: Escape gives up the typed text and keeps the dialog open.
        if (event.key === "Escape") {
          event.stopPropagation();
          dropped.current = true;
          setDraft(shown);
          event.currentTarget.blur();
        }
      }}
      className={className}
    />
  );
}

/**
 * TradingView "Coordinates" tab: one row per anchor, `#1 (price, bar)`, with
 * the price and the bar index. Bar index maps to the loaded candle times.
 */
export function DrawingCoordinatesFields({
  points,
  candles,
  labels,
  showPrice = true,
  showTime = true,
  pointCount,
  extra,
  pricePrecision,
  onChange,
}: {
  points: readonly Point[];
  /** Bars of the chart the drawing lives on (only `time` is read). */
  candles: readonly Pick<Candle, "time">[];
  labels?: readonly string[];
  /** Calculated tools such as Regression Trend own their vertical values. */
  showPrice?: boolean;
  /** Full-width price lines have no bar coordinate. */
  showTime?: boolean;
  /** Number of stored anchors listed (others are derived, e.g. channel offset). */
  pointCount?: number;
  /** Derived row rendered after the anchors (Price offset, Angle). */
  extra?: ReactNode;
  /** Symbol price precision; prices are shown like the price scale. */
  pricePrecision?: number;
  onChange: (points: Point[]) => void;
}) {
  const patchPoint = (index: number, patch: Partial<Point>) =>
    onChange(updateDrawingPoint(points, index, patch));

  return (
    <div className="space-y-3" data-coordinate-editor>
      {points.slice(0, pointCount ?? points.length).map((point, index) => {
        const title = labels?.[index] ?? `Point ${index + 1}`;
        const barIndex = nearestCandleIndex(candles, point.time);
        return (
          <section
            key={index}
            aria-label={`${title} coordinates`}
            className="flex items-center gap-2"
          >
            <span className="min-w-0 flex-1 truncate text-[14px] text-ink-muted" title={title}>
              {`#${index + 1} (${[showPrice && "price", showTime && "bar"].filter(Boolean).join(", ")})`}
            </span>
            {showPrice && (
              <span data-coordinate-field className="flex">
                <ExactNumberField
                  label={`${title} price`}
                  value={point.price}
                  decimals={pricePrecision ?? 8}
                  onCommit={(price) => patchPoint(index, { price })}
                />
              </span>
            )}
            {showTime && <span data-coordinate-field className="flex">
              <ExactNumberField
                label={`${title} bar index`}
                value={barIndex ?? 0}
                disabled={barIndex == null}
                onCommit={(nextIndex) => {
                  const time = timeAtCandleIndex(candles, nextIndex);
                  if (time != null) patchPoint(index, { time });
                }}
              />
            </span>}
          </section>
        );
      })}
      {extra}
    </div>
  );
}
