"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  LAST_DAY,
  leapDay,
  leapDayLabel,
  seasonalPointAt,
  type SeasonalYear,
} from "@/services/symbolDetails/seasonals";
import { fmtChgPct } from "@/components/watchlist/livePrice";

const PLOT_HEIGHT = 142;
const AXIS_HEIGHT = 28;
/** Room right of Dec 31, for the end dot. */
const RIGHT_SPACE = 15;
/** Empty share above the highest and below the lowest value. */
const MARGIN = 0.05;
/** TradingView draws a line at the start of each quarter shown: Mar, Jun, Sep, Dec. */
const GRID_DAYS = [2, 5, 8, 11].map((month) => leapDay(month, 1));
const AXIS_LABELS = [
  { label: "Jan", day: 0, anchor: "start" },
  { label: "May", day: leapDay(4, 1), anchor: "middle" },
  { label: "Sep", day: leapDay(8, 1), anchor: "middle" },
] as const;

/** Three calendar years over each other, in percent from their first daily close. */
export function SeasonalsChart({ years }: { years: readonly SeasonalYear[] }) {
  const plotRef = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(268);
  const [hover, setHover] = useState<{ day: number; rect: DOMRect } | null>(null);

  useEffect(() => {
    const plot = plotRef.current;
    if (!plot) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) setWidth(entry.contentRect.width);
    });
    observer.observe(plot);
    return () => observer.disconnect();
  }, []);

  // The hover box sits outside the scrolling panel: it must not stay behind.
  useEffect(() => {
    if (!hover) return;
    const close = () => setHover(null);
    window.addEventListener("scroll", close, true);
    return () => window.removeEventListener("scroll", close, true);
  }, [hover]);

  const drawn = useMemo(() => {
    let low = 0;
    let high = 0;
    for (const { points } of years) {
      for (const { percent } of points) {
        low = Math.min(low, percent);
        high = Math.max(high, percent);
      }
    }
    const span = high - low || 1;
    const x = (day: number) => (day / LAST_DAY) * (width - RIGHT_SPACE);
    const y = (percent: number) =>
      PLOT_HEIGHT * (MARGIN + (1 - 2 * MARGIN) * ((high - percent) / span));
    const lines = years.map(({ year, points }) => ({
      year,
      path: points
        .map(({ day, percent }, i) => `${i ? "L" : "M"}${x(day).toFixed(1)} ${y(percent).toFixed(1)}`)
        .join(""),
      end: points[points.length - 1],
    }));
    return { x, y, lines };
  }, [width, years]);

  const { x, y, lines } = drawn;
  const current = lines[0]?.end;
  const marks = hover
    ? years.flatMap((year, index) => {
        const point = seasonalPointAt(year, hover.day);
        return point ? [{ year: year.year, index, point }] : [];
      })
    : [];

  return (
    <div className="sd-seasonals">
      <svg
        ref={plotRef}
        width="100%"
        height={PLOT_HEIGHT + AXIS_HEIGHT}
        role="img"
        aria-label="Seasonals"
        onPointerMove={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          const day = Math.round(((event.clientX - rect.left) / (rect.width - RIGHT_SPACE)) * LAST_DAY);
          setHover({ day: Math.min(LAST_DAY, Math.max(0, day)), rect });
        }}
        onPointerLeave={() => setHover(null)}
      >
        {GRID_DAYS.map((day) => (
          <line key={day} className="sd-seasonals-grid" x1={x(day)} x2={x(day)} y1={0} y2={PLOT_HEIGHT} />
        ))}
        <line className="sd-seasonals-zero" x1={0} x2={width} y1={y(0)} y2={y(0)} />
        {/* The current year is drawn last, over the older ones. */}
        {lines.map((line, index) => (
          <path key={line.year} className="sd-seasonals-line" data-index={index} d={line.path} />
        )).reverse()}
        {current && (
          <circle className="sd-seasonals-end" cx={x(current.day)} cy={y(current.percent)} r={4} />
        )}
        {AXIS_LABELS.map(({ label, day, anchor }) => (
          <text key={label} x={x(day)} y={PLOT_HEIGHT + 14} dy="0.35em" textAnchor={anchor}>
            {label}
          </text>
        ))}
        {hover && (
          <>
            <line className="sd-seasonals-cursor" x1={x(hover.day)} x2={x(hover.day)} y1={0} y2={PLOT_HEIGHT} />
            {marks.map(({ year, index, point }) => (
              <circle
                key={year}
                className="sd-seasonals-mark"
                data-index={index}
                cx={x(hover.day)}
                cy={y(point.percent)}
                r={4}
              />
            ))}
          </>
        )}
      </svg>
      <div className="sd-seasonals-legend">
        {years.map(({ year }, index) => (
          <span key={year} className="sd-seasonals-key" data-index={index}>
            {year}
          </span>
        ))}
      </div>
      {hover &&
        createPortal(
          <SeasonalsHover
            rect={hover.rect}
            x={x(hover.day)}
            date={leapDayLabel(hover.day)}
            rows={marks.map(({ year, index, point }) => ({ year, index, percent: point.percent })).reverse()}
          />,
          document.body,
        )}
    </div>
  );
}

/** Values above the plot and the date on its axis, outside the panel's clipping. */
function SeasonalsHover({
  rect,
  x,
  date,
  rows,
}: {
  rect: DOMRect;
  x: number;
  date: string;
  rows: { year: number; index: number; percent: number }[];
}) {
  const left = rect.left + x;
  return (
    <div data-no-translate aria-hidden="true">
      {rows.length > 0 && (
        <div className="sd-seasonals-tip" style={{ left, top: rect.top - 4 }}>
          {rows.map((row) => (
            <div key={row.year} className="sd-seasonals-tip-row">
              <span className="sd-seasonals-key" data-index={row.index}>
                {row.year}
              </span>
              <span>{fmtChgPct(row.percent)}</span>
            </div>
          ))}
        </div>
      )}
      <div className="sd-seasonals-date" style={{ left, top: rect.top + PLOT_HEIGHT + 4 }}>
        {date}
      </div>
    </div>
  );
}
