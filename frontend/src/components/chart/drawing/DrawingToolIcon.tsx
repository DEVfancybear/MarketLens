import type { ReactNode } from "react";
import type { DrawingIconKey } from "@/types/drawingToolManifest";

/**
 * Drawing-tool icon set in TradingView's visual language: a 28x28 grid, 1px
 * strokes, and small hollow circles marking anchor points. The glyphs are
 * original drawings of each tool's geometry (no third-party artwork).
 * The desktop rail and the touch palette share this map so a new tool cannot
 * render in one platform only.
 */
const anchor = (cx: number, cy: number) => (
  <circle cx={cx} cy={cy} r="1.5" fill="currentColor" stroke="none" />
);

/** An upright candle at x: wick from top to bottom, 3px body from bodyTop to bodyBottom. */
const candle = (x: number, top: number, bodyTop: number, bodyBottom: number, bottom: number) => (
  <path d={`M${x} ${top}V${bodyTop}M${x - 1.5} ${bodyTop}h3V${bodyBottom}h-3zM${x} ${bodyBottom}V${bottom}`} strokeLinejoin="round" />
);

/** Five-point star path centred on (cx, cy). */
function starPath(cx: number, cy: number, outer: number, inner: number): string {
  const points: string[] = [];
  for (let i = 0; i < 10; i += 1) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    points.push(`${(cx + radius * Math.cos(angle)).toFixed(2)} ${(cy + radius * Math.sin(angle)).toFixed(2)}`);
  }
  return `M${points.join("L")}z`;
}

const DRAWING_ICONS: Record<DrawingIconKey, ReactNode> = {
  cursor: <path d="M9.5 6.5v14l3.6-3.4 2.6 5.6 2-.9-2.6-5.6 4.9-.2z" strokeLinejoin="round" />,
  crosshair: (
    <>
      <path d="M14 4.5v7M14 16.5v7M4.5 14h7M16.5 14h7" />
      <circle cx="14" cy="14" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  target: (
    <>
      <circle cx="14" cy="14" r="6.5" />
      <path d="M14 4.5v5M14 18.5v5M4.5 14h5M18.5 14h5" />
    </>
  ),
  dot: <circle cx="14" cy="14" r="3" fill="currentColor" stroke="none" />,
  // Cross cursor: four arms around an empty centre (Crossline keeps the dot).
  cross: <path d="M14 4.5v7M14 16.5v7M4.5 14h7M16.5 14h7" />,
  horizontalCursor: <path d="M6 14h6.5M15.5 14H22" />,
  verticalCursor: <path d="M14 6v6.5M14 15.5V22" />,
  demonstration: (
    <>
      <circle cx="14" cy="14" r="8.5" />
      <path d="M10.5 10.5l8 3.3-3.4 1.3-1.3 3.4z" strokeLinejoin="round" />
    </>
  ),
  eraser: (
    <>
      <path d="M7.5 18.5l9.5-9.5 5 5-8 8h-4z" strokeLinejoin="round" />
      <path d="M12.5 13.5l5 5M14 22h9" />
    </>
  ),
  ruler: (
    <>
      <path d="M5 19.5L19.5 5l3.5 3.5L8.5 23z" strokeLinejoin="round" />
      <path d="M9.5 15l2 2M12 12.5l1.5 1.5M14.5 10l2 2M17 7.5l1.5 1.5" />
    </>
  ),
  trend: (
    <>
      <path d="M7.1 20.9L20.9 7.1" />
      {anchor(6, 22)}
      {anchor(22, 6)}
    </>
  ),
  ray: (
    <>
      <path d="M7.1 20.9L23.5 4.5" />
      {anchor(6, 22)}
    </>
  ),
  horizontal: (
    <>
      <path d="M4 14h20" />
      {anchor(14, 14)}
    </>
  ),
  vertical: (
    <>
      <path d="M14 4v20" />
      {anchor(14, 14)}
    </>
  ),
  branch: (
    <>
      <path d="M6 21l8-8M14 13l9-4M14 13l9 4M14 13V4.5" />
      {anchor(6, 21)}
      {anchor(14, 13)}
    </>
  ),
  triangle: (
    <>
      <path d="M14 6.5l8 14H6z" strokeLinejoin="round" />
      {anchor(14, 6.5)}
      {anchor(22, 20.5)}
      {anchor(6, 20.5)}
    </>
  ),
  square: <rect x="6.5" y="7.5" width="15" height="13" rx="0.5" />,
  image: (
    <>
      <rect x="5.5" y="6.5" width="17" height="15" rx="1.5" />
      <circle cx="10.5" cy="11" r="1.5" />
      <path d="M5.5 19l5-5 3.5 3.5 3-3 5.5 5.5" strokeLinejoin="round" />
    </>
  ),
  circle: <circle cx="14" cy="14" r="8" />,
  pen: (
    <>
      <path d="M5 21l5.5-9.5 5 6.5 7.5-12" strokeLinejoin="round" />
      {anchor(5, 21)}
      {anchor(10.5, 11.5)}
      {anchor(15.5, 18)}
      {anchor(23, 6)}
    </>
  ),
  spline: (
    <>
      <path d="M5 21C9 6 19 22 23 7" />
      {anchor(5, 21)}
      {anchor(23, 7)}
    </>
  ),
  path: (
    <>
      <path d="M5 21l5.5-8 5 4.5 6.5-9.5" strokeLinejoin="round" />
      <path d="M18.5 8.5l3.5-.5.2 3.6" strokeLinejoin="round" />
    </>
  ),
  doubleCurve: <path d="M5 18c4-9 8-9 9 0s5 9 9 0" />,
  fib: (
    <>
      <path d="M4.5 6.5h19M4.5 11.5h19M4.5 16.5h19M4.5 21.5h19" />
      <path d="M6 21.5L22 6.5" strokeDasharray="1.5 1.5" />
    </>
  ),
  fibExtension: (
    <>
      <path d="M12 7.5h11.5M12 12.5h11.5M12 17.5h11.5" />
      <path d="M4.5 21.5l4-9 3.5 5" strokeLinejoin="round" />
      {anchor(4.5, 21.5)}
      {anchor(8.5, 12.5)}
    </>
  ),
  // Fibonacci tools (original glyphs of each tool's geometry, 2026-12-14).
  fibChannel: (
    <>
      <path d="M4.5 13.5l10-7M7.5 18l10-7M10.5 22.5l10-7" />
      {anchor(4.5, 13.5)}
      {anchor(14.5, 6.5)}
      {anchor(20.5, 15.5)}
    </>
  ),
  fibTimeZone: <path d="M5.5 4.5v19M8.5 4.5v19M11.5 4.5v19M15.5 4.5v19M22.5 4.5v19" />,
  fibSpeedFan: (
    <>
      <path d="M5.5 22.5L22.5 5.5M5.5 22.5l17-8M5.5 22.5l8-17" />
      <path d="M5.5 5.5h17v17" strokeDasharray="1.5 1.5" />
      {anchor(5.5, 22.5)}
    </>
  ),
  trendFibTime: (
    <>
      <path d="M13.5 4.5v19M17.5 4.5v19M23.5 4.5v19" />
      <path d="M4.5 20.5l4-9 3 5" strokeLinejoin="round" />
      {anchor(4.5, 20.5)}
      {anchor(8.5, 11.5)}
    </>
  ),
  fibCircles: (
    <>
      <circle cx="14" cy="14" r="9" />
      <circle cx="14" cy="14" r="5.5" />
      <circle cx="14" cy="14" r="2.5" />
    </>
  ),
  fibSpeedArcs: (
    <>
      <path d="M23.5 20.5a10 10 0 00-19 0M19.5 20.5a6 6 0 00-11 0M16.5 20.5a3 3 0 00-5 0" />
      {anchor(14, 20.5)}
    </>
  ),
  fibWedge: (
    <>
      <path d="M5.5 21.5L23 8M5.5 21.5H23" />
      <path d="M19 21.5a13.5 13.5 0 00-2.8-8.3M13.5 21.5a8 8 0 00-1.7-4.9" />
      {anchor(5.5, 21.5)}
    </>
  ),
  pitchfan: (
    <>
      <path d="M5.5 14.5l17-9M5.5 14.5h17M5.5 14.5l17 9" />
      <path d="M18.5 7.6v13.8" />
      {anchor(5.5, 14.5)}
    </>
  ),
  // Long / Short position: entry line with a marker letter between the
  // target and stop lines (TradingView's Forecasting rows, 2026-12-11).
  long: (
    <>
      <path d="M8 7.5h15M9.5 14.5h13.5M8 21h15M13 9.5v3.5h3.5" />
      {anchor(6, 7.5)}
      {anchor(6, 21)}
    </>
  ),
  short: (
    <>
      <path d="M8 7.5h15M9.5 13h13.5M8 21h15" />
      <path d="M16.5 15h-2.7a1.2 1.2 0 0 0 0 2.4h1.4a1.2 1.2 0 0 1 0 2.4h-2.7" />
      {anchor(6, 7.5)}
      {anchor(6, 21)}
    </>
  ),
  positionForecast: (
    <>
      {candle(7.5, 6, 10, 18, 22)}
      {candle(13.5, 5, 8, 15, 21)}
      <path d="M20.5 5v8M18.5 11l2 2 2-2" />
      <circle cx="20.5" cy="17" r="1.5" fill="currentColor" stroke="none" />
    </>
  ),
  barsPattern: (
    <>
      {candle(6.5, 9, 12, 19, 22)}
      {candle(11.5, 7, 10, 15, 18)}
      {candle(16.5, 5, 8, 14, 17)}
      {candle(21.5, 8, 10.5, 16, 19)}
    </>
  ),
  ghostFeed: (
    <>
      <path d="M7 19.5l1.5-1" />
      {candle(10.5, 13, 15.5, 20, 23)}
      {candle(15, 9, 11.5, 17, 20)}
      {candle(19.5, 5, 8, 13.5, 16)}
      {anchor(5.5, 21)}
      {anchor(23, 6.5)}
    </>
  ),
  sector: (
    <>
      <path d="M6.5 8v13.5H20M6.5 6.5A15 15 0 0 1 21.5 21.5" />
      {anchor(6.5, 6.5)}
      {anchor(6.5, 21.5)}
      {anchor(21.5, 21.5)}
    </>
  ),
  anchoredVwap: (
    <>
      {candle(11, 7, 10, 18, 22)}
      {candle(17, 5, 8, 15, 19)}
      <path d="M6.5 18.5L23 9" />
      {anchor(5, 19.5)}
    </>
  ),
  fixedVolumeProfile: (
    <>
      <path d="M6 5v15.5M6 7.5h6v3H6M6 10.5h4v3H6M6 13.5h7.5v3H6M21.5 8.5V23" strokeLinejoin="round" />
      {anchor(6, 22)}
      {anchor(21.5, 7)}
    </>
  ),
  anchoredVolumeProfile: (
    <>
      <path d="M6.5 14H11M21.5 5v18M21.5 8h-5v3h5M21.5 11h-8v3h8M21.5 14h-6v3h6" strokeLinejoin="round" />
      {anchor(5, 14)}
    </>
  ),
  priceRange: (
    <>
      <path d="M5 6.5h16M7 21.5h16M14 21V8M11.5 10.5L14 8l2.5 2.5" />
      {anchor(22.5, 6.5)}
      {anchor(5.5, 21.5)}
    </>
  ),
  dateRange: (
    <>
      <path d="M6.5 5.5v17M21.5 8.5v14M7 14h13.5M18 11.5l2.5 2.5-2.5 2.5" />
      {anchor(21.5, 7)}
    </>
  ),
  datePriceRange: (
    <>
      <path d="M6.5 7.5h13.5M8 21.5h13.5M6.5 7.5v14h1.5M21.5 21.5V9M14 19V9.5M11.5 12L14 9.5l2.5 2.5M9 14.5h10M16.5 12l2.5 2.5-2.5 2.5" strokeLinejoin="round" />
      {anchor(21.5, 7.5)}
      {anchor(6.5, 21.5)}
    </>
  ),
  brush: (
    <>
      <path d="M5 21.5c2.5.5 4.5-1 5-3s2-3 3.5-2.5" />
      <path d="M13 16l9.5-10.5 1 1L13 17z" strokeLinejoin="round" />
    </>
  ),
  highlighter: (
    <>
      <path d="M9 17l10-10 3 3-10 10h-3z" strokeLinejoin="round" />
      <path d="M5 23h9" />
    </>
  ),
  arrowUpRight: <path d="M7 21L21 7M12 7h9v9" />,
  arrowUp: <path d="M14 23V5.5M8 11.5l6-6 6 6" />,
  arrowDown: <path d="M14 5v17.5M8 16.5l6 6 6-6" />,
  arrowLeft: <path d="M23 14H5.5M11.5 8l-6 6 6 6" />,
  arrowRight: <path d="M5 14h17.5M16.5 8l6 6-6 6" />,
  text: <path d="M8 7.5h12M14 7.5v14M11.5 21.5h5" />,
  emoji: (
    <>
      <circle cx="14" cy="14" r="8.5" />
      <path d="M10.5 16.5c1.8 2 5.2 2 7 0" />
      <circle cx="11" cy="11.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="17" cy="11.5" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  presentation: (
    <>
      <path d="M5.5 6.5h17v11h-9l-4 4v-4h-4z" strokeLinejoin="round" />
      <path d="M9 10.5h10M9 13.5h7" />
    </>
  ),
  // Magic is TradingView's one coloured cursor glyph: a pale-blue wand
  // with an orange star (2026-12-11).
  magic: (
    <>
      <path d="M5.4 20.8l10.4-10.4 1.8 1.8L7.2 22.6a1.27 1.27 0 0 1-1.8-1.8z" fill="#bbd9fb" strokeLinejoin="round" />
      <path d={starPath(19.5, 8.5, 4.6, 2.1)} fill="#ffa726" strokeLinejoin="round" />
    </>
  ),
  pin: (
    <>
      <path d="M14 23.5s-6.5-6.5-6.5-11.5a6.5 6.5 0 0113 0c0 5-6.5 11.5-6.5 11.5z" strokeLinejoin="round" />
      <circle cx="14" cy="12" r="2.5" />
    </>
  ),
  spiral: (
    <path d="M14 14c0-1 1-1.5 1.7-1 .9.6.8 2-.2 2.8-1.3 1-3.4.6-4.2-.9-1-2 .2-4.6 2.5-5.3 2.9-.9 6 1 6.6 4 .7 3.5-1.7 6.9-5.2 7.4-4 .6-7.6-2.2-8-6.2" />
  ),
  infoLine: (
    <>
      <path d="M7.1 19.9L19.9 7.1" />
      {anchor(6, 21)}
      {anchor(21, 6)}
      <path d="M16.5 16.5h7v7h-7z" strokeLinejoin="round" />
    </>
  ),
  horizRay: (
    <>
      <path d="M9.5 14H24" />
      {anchor(8, 14)}
    </>
  ),
  channel: (
    <>
      <path d="M6.1 16.9L16.9 6.1M11.1 22.9L22.9 11.1" />
      {anchor(5, 18)}
      {anchor(18, 5)}
      {anchor(10, 24)}
      {anchor(24, 10)}
    </>
  ),
  regression: (
    <>
      <path d="M5 13.5L20 6.5l3 4L8 17.5zM5 20.5l18-8.5" strokeLinejoin="round" />
      <path d="M8 21.5l15-7" strokeDasharray="2 2" />
    </>
  ),
  flatChannel: (
    <>
      <path d="M7.4 13.4L20.6 7.6M7.5 21h13" />
      {anchor(6, 14)}
      {anchor(22, 7)}
      {anchor(6, 21)}
      {anchor(22, 21)}
    </>
  ),
  disjointChannel: (
    <>
      <path d="M7.4 9.5l13.2 4M7.4 20.5l13.2-4" />
      {anchor(6, 9)}
      {anchor(22, 14)}
      {anchor(6, 21)}
      {anchor(22, 16)}
    </>
  ),
  pitchfork: (
    <>
      <path d="M6.1 21.9L14 14M10.5 10.5l7 7M10.5 10.5l7-7M14 14l9-9M17.5 17.5l7-7" />
      {anchor(5, 23)}
    </>
  ),
  schiffPitchfork: (
    <>
      <path d="M6.5 16.5l7.5-2.5M10.5 10.5l7 7M10.5 10.5l8.5-3M14 14l10.5-3.5M17.5 17.5l7.5-2.5" />
      {anchor(5, 22)}
      <path d="M5 20.5V17" strokeDasharray="1.5 1.5" />
    </>
  ),
  insidePitchfork: (
    <>
      <path d="M6 20.5l4.5-10 7 7M8.3 15.5l5.7-1.5M12.2 12.2l9 9M14 14l9 9M15.8 15.8l9 9" />
      {anchor(5, 22)}
    </>
  ),
};

export function DrawingToolIcon({
  iconKey,
  size = 28,
}: {
  iconKey: DrawingIconKey;
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      stroke="currentColor"
      // Keep ~1 CSS pixel strokes at any rendered size.
      strokeWidth={28 / size}
      strokeLinecap="round"
      aria-hidden="true"
      data-drawing-icon={iconKey}
    >
      {DRAWING_ICONS[iconKey]}
    </svg>
  );
}
