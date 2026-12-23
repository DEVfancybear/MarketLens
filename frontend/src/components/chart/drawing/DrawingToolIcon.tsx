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

/** Hollow anchor ring (2.5px outer radius, 1px stroke) of the trend-tool icons. */
const ring = (cx: number, cy: number) => <circle cx={cx} cy={cy} r="2" />;

type Node = readonly [x: number, y: number];

/** Anchor rings joined by 1px links that stop at the rings, plus free lines. */
function rings(nodes: readonly Node[], links: readonly (readonly [number, number])[], lines = "") {
  const trimmed = links.map(([from, to]) => {
    const [ax, ay] = nodes[from];
    const [bx, by] = nodes[to];
    const length = Math.hypot(bx - ax, by - ay);
    const dx = ((bx - ax) / length) * 2;
    const dy = ((by - ay) / length) * 2;
    const at = (x: number, y: number) => `${x.toFixed(2)} ${y.toFixed(2)}`;
    return `M${at(ax + dx, ay + dy)}L${at(bx - dx, by - dy)}`;
  });
  return (
    <>
      <path d={trimmed.join("") + lines} strokeLinecap="butt" />
      {nodes.map(([x, y]) => <circle key={`${x},${y}`} cx={x} cy={y} r="2" />)}
    </>
  );
}

/** Anchor rings joined all the way round. */
const ringLoop = (nodes: readonly Node[]) =>
  rings(nodes, nodes.map((_, index) => [index, (index + 1) % nodes.length] as const));

/** Wave names drawn as strokes around x 0: no font to load, no text in the menu row. */
const WAVE_GLYPHS = {
  1: "M-1.4 2.5L.5 1.3V7",
  5: "M2 1.6H-1.3L-1.7 4.1C-.8 3.2 2.1 3.1 2.1 5C2.1 7.2-1 7.3-2 6",
  A: "M-2.4 7L0 1.3L2.4 7M-1.6 5.2H1.6",
  C: "M2.2 2.6A2.6 2.8 0 1 0 2.2 5.7",
  E: "M2 1.6H-1.6V6.5H2M-1.6 4H1.6",
  W: "M-3.2 1.3L-1.6 6.7L0 1.7L1.6 6.7L3.2 1.3",
  Y: "M-2.2 1.3L0 4.2L2.2 1.3M0 4.2V7",
  Z: "M-2 1.7H1.9L-2 6.4H2.1",
} as const;

/** Elliott waves share one zigzag; the names of the first and last wave tell them apart. */
const wave = (first: keyof typeof WAVE_GLYPHS, last: keyof typeof WAVE_GLYPHS) => (
  <>
    {rings([[3.5, 19.5], [10.5, 12.5], [17.5, 19.5], [24.5, 12.5]], [[0, 1], [1, 2], [2, 3]])}
    <g strokeWidth="1.3" strokeLinecap="butt" strokeMiterlimit="1.6" strokeLinejoin="miter">
      <path d={WAVE_GLYPHS[first]} transform="translate(10.5 .2) scale(.92)" />
      <path d={WAVE_GLYPHS[last]} transform="translate(24.4 .2) scale(.92)" />
    </g>
  </>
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

/** The two triangles of a harmonic pattern. */
const HARMONIC = rings(
  [[5.5, 22.5], [8.5, 5.5], [12.5, 12.5], [20.5, 6.5], [23.5, 19.5]],
  [[0, 1], [1, 2], [2, 3], [3, 4], [0, 2], [2, 4]],
);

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
  // Trend tools (tradingview.com menu, 2026-12-16): 1px lines that stop at
  // hollow 5px anchor rings; the rings sit on the line, the line has a gap.
  trend: (
    <>
      <path d="M7.4 20.6L20.6 7.4" />
      {ring(5.5, 22.5)}
      {ring(22.5, 5.5)}
    </>
  ),
  ray: (
    <>
      <path d="M8.4 19.6l4.2-4.2M16.4 11.6l7.6-7.6" />
      {ring(6.5, 21.5)}
      {ring(14.5, 13.5)}
    </>
  ),
  // Patterns group (TradingView menu, 2026-12-22): each tool's own shape.
  xabcdPattern: HARMONIC,
  cypherPattern: (
    <>
      {HARMONIC}
      <path d={WAVE_GLYPHS.C} transform="translate(14.1 17.5) scale(.87)" strokeWidth="1.6" strokeLinecap="butt" />
    </>
  ),
  headShouldersPattern: rings(
    [[3.5, 23.5], [6.5, 10.5], [10.5, 18.5], [14.5, 4.5], [18.5, 18.5], [22.5, 10.5], [25.5, 23.5]],
    [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [2, 4]],
    "M1 18.5h7.5M20.5 18.5H27",
  ),
  abcdPattern: rings(
    [[4.5, 22.5], [7.5, 7.5], [20.5, 20.5], [23.5, 5.5]],
    [[0, 1], [1, 2], [2, 3], [1, 3], [0, 2]],
  ),
  trianglePattern: rings(
    [[2.5, 22.5], [9.5, 4.5], [11.5, 18.5], [18.5, 8.5]],
    [[0, 1], [1, 2], [2, 3], [1, 3], [0, 2]],
    "M2.5 20.5V1.4L7.6 3.7M20.3 9.3L26.6 12.1L13.3 17.7",
  ),
  threeDrivesPattern: rings(
    [[3.5, 18.5], [3.5, 5.5], [10.5, 21.5], [10.5, 8.5], [17.5, 24.5], [17.5, 11.5], [25.5, 3.5]],
    [[0, 1], [0, 3], [2, 3], [2, 5], [4, 5], [4, 6], [1, 3], [3, 5], [0, 2], [2, 4]],
    "M19.4 12.3L25.3 14.8M0.7 17.3L1.7 17.7M19.4 25.3L21 26",
  ),
  elliottImpulse: wave(1, 5),
  elliottCorrection: wave("A", "C"),
  elliottTriangle: wave("A", "E"),
  elliottDoubleCombo: wave("W", "Y"),
  elliottTripleCombo: wave("W", "Z"),
  cyclicLines: rings(
    [[5.5, 14.5], [11.5, 14.5]],
    [],
    "M5.5 4v8.5M5.5 16.5V25M11.5 4v8.5M11.5 16.5V25M17.5 4v21M23.5 4v21",
  ),
  timeCycles: rings(
    [[8.5, 17.5], [19.5, 17.5]],
    [],
    "M1 9.9A5.5 5.5 0 0 1 8.5 15.5A5.5 5.5 0 0 1 19.5 15.5A5.5 5.5 0 0 1 27 9.9",
  ),
  sineLine: rings(
    [[9.5, 7.5], [19.5, 21.5]],
    [],
    "M4.7 14.1C4.6 11.4 5.6 8.8 7.5 7.9M11.4 8.2C14.5 10.7 14.5 18.4 17.6 20.9M21.5 21.1C23.9 20 24.9 17.1 25 14",
  ),
  extendedLine: (
    <>
      <path d="M4 25l4.6-4.6M12.4 16.6l4.2-4.2M20.4 8.6L25 4" />
      {ring(10.5, 18.5)}
      {ring(18.5, 10.5)}
    </>
  ),
  trendAngle: (
    <>
      <path d="M7.4 20.6L20.6 7.4M8 22.5h16" />
      <path d="M12.2 15.8a9.5 9.5 0 0 1 2.8 6.7" />
      {ring(5.5, 22.5)}
      {ring(22.5, 5.5)}
    </>
  ),
  horizontal: (
    <>
      <path d="M4 14.5h8M17 14.5h8" />
      {ring(14.5, 14.5)}
    </>
  ),
  vertical: (
    <>
      <path d="M14.5 4v8M14.5 17v8" />
      {ring(14.5, 14.5)}
    </>
  ),
  crossLine: (
    <>
      <path d="M4 14.5h8M17 14.5h8M14.5 4v8M14.5 17v8" />
      {ring(14.5, 14.5)}
    </>
  ),
  branch: (
    <>
      <path d="M6 21l8-8M14 13l9-4M14 13l9 4M14 13V4.5" />
      {anchor(6, 21)}
      {anchor(14, 13)}
    </>
  ),
  square: <rect x="6.5" y="7.5" width="15" height="13" rx="0.5" />,
  image: (
    <>
      <rect x="3.5" y="4.5" width="21" height="19" rx="3" />
      <circle cx="10" cy="10" r="1.5" />
      <path d="M4.3 22.6 10 15l6.5 8.5M13 18.9 18 12l6.2 7.7" strokeLinejoin="round" />
    </>
  ),
  // Shapes and brushes: their points and outline (redrawn beside TradingView's menu, 2026-12-23).
  brush: (
    <>
      <path d="M2.9 22.5H11.2A5 5 0 1 0 12.5 12C9.7 11.9 8.3 13.7 7.9 15.2C7 17.6 5 20.5 2.9 22.5Z" strokeLinejoin="miter" />
      <path d="M18.5 6.4L16.7 8Q16 9.6 17.2 10.6L19 12.4Q20.3 13.4 21.5 12.4L27.4 6.4" strokeLinecap="butt" />
    </>
  ),
  highlighter: (
    <path
      d="M15.6 2L9.2 8.5L7.6 13Q7.3 14.2 8.2 14.8L13.4 20.2Q14.1 21.1 15.5 20.7L19.4 19.4L26.3 12.5M8.8 8.5L19.6 19.4M8.5 14.9L3 20.5L9.9 23.4L13.3 20"
      strokeLinecap="butt"
      strokeLinejoin="round"
    />
  ),
  rectangle: ringLoop([[5.5, 5.5], [22.5, 5.5], [22.5, 22.5], [5.5, 22.5]]),
  rotatedRect: ringLoop([[16.5, 2.5], [25.5, 11.5], [18.5, 18.5], [11.5, 25.5], [2.5, 16.5], [9.5, 9.5]]),
  path: rings([[9.5, 10.5], [16.5, 17.5]], [[0, 1]], "M1.35 18.65L8.09 11.91M17.91 16.09L26.5 7.5M21 7.5H26.5V13"),
  circle: rings([[14, 14], [24, 14]], [], "M23.8 16A10 10 0 1 1 23.8 12"),
  ellipse: rings(
    [[3.5, 14.5], [14.5, 6.5], [25.5, 14.5], [14.5, 22.5]],
    [],
    "M3.84 12.5A10.7 8 0 0 1 12.4 6.63M16.7 6.63A11.2 8.1 0 0 1 25.16 12.5M25.16 16.5A11 8 0 0 1 16.5 22.37M12.3 22.37A11.2 8 0 0 1 3.84 16.5",
  ),
  polyline: ringLoop([[6.5, 12.5], [14.5, 5.5], [22.5, 5.5], [22.5, 14.5], [14.5, 14.5], [14.5, 22.5], [6.5, 22.5]]),
  triangle: ringLoop([[6.5, 6.5], [21.5, 22.5], [6.5, 22.5]]),
  arc: rings([[6.5, 22.5], [22.5, 5.5], [22.5, 21.5]], [[0, 1]], "M23.4 7.1C25.4 11.6 25.8 15.8 23.4 20.3M7.9 23.2C13.1 25.8 17.6 25.8 21.2 23"),
  curve: rings([[5.5, 22.5], [10.5, 10.5], [22.5, 5.5]], [], "M5.75 20.5C6.6 16.7 7.4 14.4 9.2 12.05M11.85 9.2C14.6 7.4 17 6.4 20.5 5.75"),
  doubleCurve: rings(
    [[4.5, 23.5], [16.5, 21.5], [11.5, 6.5], [23.5, 4.5]],
    [],
    "M5.8 24.3C10.6 26.2 13.6 25.8 15.6 23M17.2 19.5C17.8 14.5 10 13.5 10.9 8.3M12.4 4.8C14.6 2.4 17.9 1.6 21.8 3.7",
  ),
  // Fibonacci tools: their anchors and a few levels (redrawn beside TradingView's menu, 2026-12-23).
  fib: rings([[24.5, 10.5], [3.5, 22.5]], [], "M3 4.5h22M3 10.5h19.5M3 16.5h22M5.5 22.5H25"),
  fibExtension: rings([[18.5, 4.5], [4.5, 9.5], [4.5, 16.5]], [[0, 1], [1, 2]], "M6.5 16.5H26M4 20.5h22M4 24.5h22"),
  fibChannel: rings([[22.5, 3.5], [5.5, 12.5], [5.5, 19.5]], [[0, 1]], "M7.27 18.57L22.9 10.3M5 26.7l17.9-9.4"),
  fibTimeZone: rings(
    [[5.5, 10.5], [14.5, 19.5]],
    [],
    "M5.5 4v4.5M5.5 12.5V25M14.5 4v13.5M14.5 21.5V25M19.5 4v21M24.5 4v21M7 12l1.4 1.4M9.3 14.3l1.6 1.6M11.8 16.8L13 18",
  ),
  fibSpeedFan: rings(
    [[4.5, 23.5], [17.5, 10.5]],
    [[0, 1]],
    "M4.5 21.5V2M6.5 23.5H26M5 10.5h10.5M17.5 12.5v11M18.9 9.1l6.5-6.6M5.1 21.6l5.8-19.2M6.4 22.9l19-5.9",
  ),
  trendFibTime: rings(
    [[4.5, 9.5], [9.5, 23.5], [16.5, 23.5]],
    [[0, 1], [1, 2]],
    "M16.5 21.5V2M20.5 2v22M24.5 2v22",
  ),
  fibCircles: (
    <>
      {rings([[22.5, 6.5], [6.5, 22.5]], [], "M23.53 8.22A11 11 0 0 1 8.22 23.53M5.47 20.78A11 11 0 0 1 20.78 5.47")}
      <circle cx="14.5" cy="14.5" r="8" />
      <circle cx="14.5" cy="14.5" r="5" />
    </>
  ),
  fibSpeedArcs: rings(
    [[13.5, 9.5], [13.5, 18.5]],
    [],
    "M8.5 9v.5a5 5 0 0 0 10 0V9M4.5 9v.5A9 9 0 0 0 11.51 18.28M15.49 18.28A9 9 0 0 0 22.5 9.5V9M.5 9v.5a13 13 0 0 0 26 0V9",
  ),
  fibWedge: rings(
    [[5.5, 5.5], [5.5, 23.5], [23.5, 23.5]],
    [[0, 1], [1, 2]],
    "M5.5 17.5a6 6 0 0 1 6 6M5.5 13.5a10 10 0 0 1 10 10M5.5 9.5a14 14 0 0 1 14 14",
  ),
  pitchfan: rings(
    [[5.5, 22.5], [7.5, 9.5], [18.5, 20.5]],
    [[0, 1], [0, 2], [1, 2]],
    "M7.8 7.5l.7-4.2M20.5 20.2l4.2-.7M6.4 20.7l8.2-15.4M6.9 21.1L23.9 4M7.3 21.5l15.4-8.1",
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
  // Arrows section (TradingView menu, 2026-12-22): the drawn shapes, outlined.
  arrowMarker: (
    <path d="M4.9 21.7L15.2 9.4L13.9 8.8Q12.8 7.7 14.2 7.1L22.2 4.6Q23.8 4.2 23.4 5.8L20.8 13.9Q20.1 15 19.1 14.1L18.5 12.7L6.5 23Q5.3 23.9 4.6 22.9Q4.3 22.4 4.9 21.7z" strokeLinejoin="round" />
  ),
  arrowLine: (
    <>
      {rings([[5.5, 22.5], [22.5, 5.5]], [[0, 1]])}
      <path d="M20.6 7.4L18.2 14.4L13.6 9.8z" fill="currentColor" stroke="none" />
    </>
  ),
  arrowUp: <path d="M14 6L22.93 16.5H17.5V22.5H10.5V16.5H5.07z" strokeLinejoin="miter" />,
  arrowDown: <path d="M14 22L22.93 11.5H17.5V5.5H10.5V11.5H5.07z" strokeLinejoin="miter" />,
  arrowLeft: <path d="M6 14L16.5 5.07V10.5H22.5V17.5H16.5V22.93z" strokeLinejoin="miter" />,
  arrowRight: <path d="M22 14L11.5 5.07V10.5H5.5V17.5H11.5V22.93z" strokeLinejoin="miter" />,
  text: <path d="M7.5 9V6.5a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1V9M14.5 5.5v17M12 22.5h5" strokeLinecap="butt" />,
  emoji: (
    <>
      <circle cx="14" cy="14" r="10.5" />
      <path d="M11.2 16.5a3 3 0 0 0 5.6 0" />
      <circle cx="11.5" cy="12.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="16.5" cy="12.5" r="1" fill="currentColor" stroke="none" />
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
  spiral: rings(
    [[13.5, 16.5], [19.5, 10.5]],
    [[0, 1]],
    "M20.9 9.1l3-2.9M14.9 18C15.6 17.3 15.8 16.4 15.75 15.5C15.6 13.2 13.7 11.6 11.6 11.6C8.9 11.6 6.8 13.9 6.8 16.8C6.8 20 9.6 22.6 13.06 22.6C17.4 22.6 20.8 19.2 20.8 14.9C20.8 14 20.7 13.2 20.45 12.2M18.1 8.9C16.5 7.1 14.3 6 11.8 6C8.7 6 5.9 7.4 4.06 9.7",
  ),
  infoLine: (
    <>
      <path d="M7.4 20.6L20.6 7.4" />
      {ring(5.5, 22.5)}
      {ring(22.5, 5.5)}
      <rect x="16.5" y="17.5" width="9" height="7" rx="2" />
    </>
  ),
  horizRay: (
    <>
      <path d="M9 14.5h16" />
      {ring(6.5, 14.5)}
    </>
  ),
  channel: (
    <>
      <path d="M8.4 17.6l9.2-9.2M12 25l4.6-4.6M20.4 16.6L25 12" />
      {ring(6.5, 19.5)}
      {ring(19.5, 6.5)}
      {ring(18.5, 18.5)}
    </>
  ),
  regression: (
    <>
      <path d="M7.7 17.3l12.6-6.6" />
      <path d="M5.5 15.5v-4L22.5 2.5v5M5.5 21v4.5l17-9v-4.5" strokeLinejoin="round" />
      {ring(5.5, 18.5)}
      {ring(22.5, 9.5)}
    </>
  ),
  flatChannel: (
    <>
      <path d="M7.8 12.4l12.4-5.8M8 22.5h12" />
      {ring(5.5, 13.5)}
      {ring(22.5, 5.5)}
      {ring(5.5, 22.5)}
      {ring(22.5, 22.5)}
    </>
  ),
  disjointChannel: (
    <>
      <path d="M7.9 9.7l12.2-4.4M7.9 18.3l12.2 4.4" />
      {ring(5.5, 10.5)}
      {ring(22.5, 4.5)}
      {ring(5.5, 17.5)}
      {ring(22.5, 23.5)}
    </>
  ),
  // Pitchforks: A (handle), B and C rings; median from A, the B-C line and
  // the two prongs parallel to the median.
  pitchfork: (
    <>
      <path d="M7.3 20.7l12.2-12.2M7.3 13.3l7.8 7.8M7.3 9.7l6.5-6.5M18.3 20.7l6.5-6.5" />
      {ring(5.5, 22.5)}
      {ring(5.5, 11.5)}
      {ring(16.5, 22.5)}
    </>
  ),
  schiffPitchfork: (
    <>
      <path d="M10.3 19.7l11.2-11.2M9.3 13.3l7.8 7.8M9.3 9.7l6.5-6.5M20.3 20.7l6.5-6.5M7 22.5h9" />
      {ring(4.5, 22.5)}
      {ring(7.5, 11.5)}
      {ring(18.5, 22.5)}
    </>
  ),
  modifiedSchiffPitchfork: (
    <>
      <path d="M8 22l13.5-13.5M9.3 13.3l7.8 7.8M9.3 9.7l6.5-6.5M20.3 20.7l6.5-6.5M6 22.5h10" />
      {ring(3.5, 22.5)}
      {ring(7.5, 11.5)}
      {ring(18.5, 22.5)}
    </>
  ),
  insidePitchfork: (
    <>
      <path d="M7 22.5h11M8.4 20.2l1.4-4.4M12.2 16.1l6.3 5M16.2 18.2l3.4-10.7M11.3 12.1l2.8-8.6M21.4 20.3l2.9-9.1" />
      {ring(4.5, 22.5)}
      {ring(10.5, 14)}
      {ring(20.5, 22.5)}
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
