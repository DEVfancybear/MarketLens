import type { IPriceLine, ISeriesApi } from "lightweight-charts";

const linesOf = new WeakMap<ISeriesApi<"Candlestick">, IPriceLine[]>();

/**
 * Dotted lines in place of the series' own last-price line, which can only
 * follow the last bar. None: the series shows its own again. An option write
 * repaints the whole chart, so nothing is written that is already there.
 */
export function showSessionPriceLines(
  series: ISeriesApi<"Candlestick">,
  wanted: readonly { price: number; color: string }[],
): void {
  const priceLineVisible = wanted.length === 0;
  const own = series.options();
  if (own.priceLineVisible !== priceLineVisible) series.applyOptions({ priceLineVisible });
  const lines = linesOf.get(series) ?? [];
  if (!lines.length && !wanted.length) return;
  linesOf.set(series, lines);
  for (const line of lines.splice(wanted.length)) series.removePriceLine(line);
  wanted.forEach(({ price, color }, index) => {
    const line = lines[index];
    if (!line) {
      lines[index] = series.createPriceLine({
        price,
        color,
        lineWidth: own.priceLineWidth,
        lineStyle: own.priceLineStyle,
        axisLabelVisible: false,
      });
      return;
    }
    const shown = line.options();
    if (shown.price !== price || shown.color !== color) line.applyOptions({ price, color });
  });
}
