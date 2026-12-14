import type { IChartApi } from "lightweight-charts";

/** Lightweight Charts 5.3 draws every pane at least 2 px tall, with 1 px separators. */
const MIN_PANE_HEIGHT = 2;
const SEPARATOR_HEIGHT = 1;

/**
 * Extra chart height that gives a maximized pane the whole plot once the
 * other panes and the separators are hidden (`showMaximizedPaneRows`).
 * TradingView hides the other panes entirely; Lightweight Charts keeps them
 * 2 px tall even at stretch factor 0 (a strip of squashed candles at the
 * edge). With factors 1 / 0 the maximized pane gets all the pane height and
 * the others 2 px on top of it, except when it is the last pane: then the
 * others take their 2 px out of its height. `chart.resize` rounds the height
 * down to an even number, so the shown rows fill the chart or leave 1 px
 * below the time axis; they never overflow it.
 */
export function maximizedPaneExtraHeight(paneCount: number, maximizedIndex: number | null): number {
  if (maximizedIndex == null || maximizedIndex < 0 || maximizedIndex >= paneCount || paneCount < 2) {
    return 0;
  }
  const hidden = paneCount - 1;
  return maximizedIndex === paneCount - 1
    ? hidden * (MIN_PANE_HEIGHT + SEPARATOR_HEIGHT)
    : hidden * SEPARATOR_HEIGHT;
}

/**
 * Hide every pane row and separator but the maximized pane's (null shows
 * them all again). The chart table holds pane rows, separator rows and the
 * time axis row last. Pane rows exist only after Lightweight Charts' next
 * render following `addPane`, and every size change rewrites the table
 * height, so call this again after measurements and resizes.
 *
 * The table carries the chart height (with the extra height) as an inline
 * style; with rows hidden the browser would spread the difference over the
 * shown rows (a gap under the pane, the time axis pushed out of the chart),
 * so the table is sized by its rows while a pane is maximized.
 */
export function showMaximizedPaneRows(chart: IChartApi, maximizedIndex: number | null): void {
  const paneRows = chart.panes().map((pane) => pane.getHTMLElement());
  const table = paneRows.find((row) => row != null)?.parentElement;
  if (!table) return;
  const shown = maximizedIndex == null ? null : paneRows[maximizedIndex] ?? null;
  const rows = Array.from(table.children) as HTMLElement[];
  const timeAxisRow = rows[rows.length - 1];
  for (const row of rows) {
    if (row === timeAxisRow) continue;
    const display = shown != null && row !== shown ? "none" : "";
    if (row.style.display !== display) row.style.display = display;
  }
  const height = shown != null ? "auto" : chart.chartElement().style.height;
  if (height && table.style.height !== height) table.style.height = height;
}
