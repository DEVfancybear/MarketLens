/**
 * TradingView's dash pattern for a line style (0 solid, 1 dotted, 2 dashed,
 * 3 large dashed, 4 sparse dotted), in multiples of the line width. Read from
 * TradingView's chart bundle (computeDashPattern) and measured on the canvas:
 * plot.linestyle_dashed at width 2 repeats every 22 px, dotted every 8 px;
 * drawing connectors and guides use the same function (2026-12-22).
 * lightweight-charts uses other ratios ([2w, 2w] for dashed).
 */
export function tradingViewDashPattern(lineWidth: number, lineStyle: number): number[] {
  const w = lineWidth;
  switch (lineStyle) {
    case 1:
      return [w, 3 * w];
    case 2:
      return [5 * w, 6 * w];
    case 3:
      return [6 * w, 6 * w];
    case 4:
      return [w, 4 * w];
    default:
      return [];
  }
}
