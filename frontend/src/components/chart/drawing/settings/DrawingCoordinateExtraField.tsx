/**
 * Derived Coordinates-tab rows declared by the manifest (`coordinateRows.extra`):
 * Parallel channel "Price offset" and Trend angle "Angle", as in TradingView.
 */
import type { Drawing, Point } from "@/types";
import { mainChartPriceAtY, projectMainChartPoint } from "../../chartRegistry";
import { channelDataLine } from "../tools/plugins/channelDataGeometry";
import { angleDeg } from "../tools/plugins/shared";
import { ExactNumberField } from "./DrawingCoordinatesFields";

/** Offset of the third anchor from the baseline, in price units. */
export function channelPriceOffset(points: readonly Point[]): number | null {
  const [first, second, offset] = points;
  if (!first || !second || !offset) return null;
  const baseline = channelDataLine({ points: [first, second, offset] }, 0);
  const parallel = channelDataLine({ points: [first, second, offset] }, 1);
  return baseline && parallel ? parallel.a.price - baseline.a.price : null;
}

export function withChannelPriceOffset(points: readonly Point[], priceOffset: number): Point[] {
  const current = channelPriceOffset(points);
  if (current == null) return [...points];
  const next = points.map((point) => ({ ...point }));
  next[2] = { ...next[2], price: next[2].price + (priceOffset - current) };
  return next;
}

/**
 * Re-aim the second anchor so the segment shows `angle` degrees on screen,
 * keeping its bar and the on-screen run (TradingView edits the angle, not the
 * length). Returns null when the chart cannot project the anchors.
 */
export function withScreenAngle(points: readonly Point[], angle: number): Point[] | null {
  const [first, second] = points;
  const a = first && projectMainChartPoint(first);
  const b = second && projectMainChartPoint(second);
  if (!a || !b || Math.abs(b.x - a.x) < 1 || Math.abs(angle) >= 90) return null;
  const price = mainChartPriceAtY(a.y - Math.tan((angle * Math.PI) / 180) * (b.x - a.x));
  if (price == null) return null;
  const next = points.map((point) => ({ ...point }));
  next[1] = { ...next[1], price };
  return next;
}

function screenAngle(points: readonly Point[]): number | null {
  const a = points[0] && projectMainChartPoint(points[0]);
  const b = points[1] && projectMainChartPoint(points[1]);
  return a && b ? angleDeg(a.x, a.y, b.x, b.y) : null;
}

export function DrawingCoordinateExtraField({
  kind,
  drawing,
  pricePrecision,
  onChange,
}: {
  kind: "price-offset" | "angle";
  drawing: Drawing;
  pricePrecision?: number;
  onChange: (points: Point[]) => void;
}) {
  const value = kind === "price-offset"
    ? channelPriceOffset(drawing.points)
    : screenAngle(drawing.points);
  if (value == null) return null;
  const label = kind === "price-offset" ? "Price offset" : "Angle";
  return (
    <section aria-label={label} className="flex items-center gap-2">
      <span className="min-w-0 flex-1 truncate text-[14px] text-ink-muted">{label}</span>
      <span data-coordinate-field className="flex">
        <ExactNumberField
          label={label}
          value={value}
          decimals={kind === "angle" ? 1 : pricePrecision ?? 8}
          step={kind === "angle" ? 1 : undefined}
          onCommit={(next) => {
            const points = kind === "price-offset"
              ? withChannelPriceOffset(drawing.points, next)
              : withScreenAngle(drawing.points, next);
            if (points) onChange(points);
          }}
        />
      </span>
    </section>
  );
}
