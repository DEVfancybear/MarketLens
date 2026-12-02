import { useEffect, useState, type ReactNode } from "react";
import type { Candle, Point } from "../../../../types";
import {
  nearestCandleIndex,
  timeAtCandleIndex,
  updateDrawingPoint,
} from "../coordinates/drawingCoordinates";

export function ExactNumberField({
  label,
  value,
  onCommit,
  disabled = false,
  className,
}: {
  label: string;
  value: number;
  onCommit: (value: number) => void;
  disabled?: boolean;
  className?: string;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const parsed = Number(draft);
    if (Number.isFinite(parsed)) onCommit(parsed);
    else setDraft(String(value));
  };
  return (
    <input
      type="number"
      step="any"
      aria-label={label}
      value={draft}
      disabled={disabled}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") {
          setDraft(String(value));
          event.currentTarget.blur();
        }
      }}
      className={`tv-input ${className ?? ""}`}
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
              <span data-coordinate-field className="w-[130px]">
                <ExactNumberField
                  label={`${title} price`}
                  value={Number(point.price.toFixed(pricePrecision ?? 8))}
                  onCommit={(price) => patchPoint(index, { price })}
                  className="w-full"
                />
              </span>
            )}
            {showTime && <span data-coordinate-field className="w-[80px]">
              <ExactNumberField
                label={`${title} bar index`}
                value={barIndex ?? 0}
                disabled={barIndex == null}
                onCommit={(nextIndex) => {
                  const time = timeAtCandleIndex(candles, nextIndex);
                  if (time != null) patchPoint(index, { time });
                }}
                className="w-full"
              />
            </span>}
          </section>
        );
      })}
      {extra}
    </div>
  );
}
