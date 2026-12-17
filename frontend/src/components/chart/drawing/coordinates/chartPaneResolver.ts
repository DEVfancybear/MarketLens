import type { ISeriesApi, SeriesType } from "lightweight-charts";
import type { ChartBaseCtx } from "../../ChartContext";
import { chartPricePaneIndex } from "../../chartRegistry";
import type { DrawingPaneResolver, DrawingPaneSpace } from "./drawingPanes";

type PaneContext = Pick<ChartBaseCtx, "chart" | "candleSeries" | "drawingPaneOwners" | "indicatorScaleSeries">;

interface PaneRow {
  top: number;
  height: number;
}

function firstValue<T>(series: readonly ISeriesApi<SeriesType>[], read: (item: ISeriesApi<SeriesType>) => T | null): T | null {
  // A series without points has no scale range yet; any other series of the
  // indicator shares its price scale.
  for (const item of series) {
    const value = read(item);
    if (value != null && Number.isFinite(value as number)) return value;
  }
  return null;
}

function paneIndexOf(series: readonly ISeriesApi<SeriesType>[]): number | null {
  for (const item of series) {
    try {
      return item.getPane().paneIndex();
    } catch {
      // A series removed in this frame has no pane.
    }
  }
  return null;
}

/**
 * Panes of a chart in drawing-canvas coordinates. Pane rows are measured once
 * per resolver (build one per paint or pointer event: rows move when panes are
 * resized, reordered, collapsed or maximized). A hidden row (another pane is
 * maximized) has no space, so its drawings are neither painted nor hit.
 */
export function createChartPaneResolver(
  ctx: PaneContext | null | undefined,
  canvas: Element | null | undefined,
): DrawingPaneResolver | undefined {
  if (!ctx || !canvas) return undefined;
  const { chart } = ctx;
  let rows: Array<PaneRow | null> | null = null;
  const paneRows = (): Array<PaneRow | null> => {
    if (rows) return rows;
    const canvasTop = canvas.getBoundingClientRect().top;
    rows = chart.panes().map((pane) => {
      const element = pane.getHTMLElement();
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return rect.height > 0 ? { top: rect.top - canvasTop, height: rect.height } : null;
    });
    return rows;
  };
  const spaces = new Map<string | undefined, DrawingPaneSpace | null>();
  const space = (owner: string | undefined): DrawingPaneSpace | null => {
    if (spaces.has(owner)) return spaces.get(owner) ?? null;
    let result: DrawingPaneSpace | null = null;
    if (owner === undefined) {
      const row = paneRows()[chartPricePaneIndex(chart)];
      const series = ctx.candleSeries;
      if (row) {
        result = {
          top: row.top,
          height: row.height,
          toLocalY: (value) => series.priceToCoordinate(value),
          valueAtLocalY: (y) => series.coordinateToPrice(y),
        };
      }
    } else {
      const series = ctx.indicatorScaleSeries?.(owner) ?? null;
      const index = series ? paneIndexOf(series) : null;
      const row = index == null ? null : paneRows()[index];
      if (series && row) {
        result = {
          top: row.top,
          height: row.height,
          toLocalY: (value) => firstValue(series, (item) => item.priceToCoordinate(value)),
          valueAtLocalY: (y) => firstValue(series, (item) => item.coordinateToPrice(y) as number | null),
        };
      }
    }
    spaces.set(owner, result);
    return result;
  };
  return {
    space,
    ownerAt: (y) => {
      const owners = ctx.drawingPaneOwners?.() ?? [];
      const all = paneRows();
      for (let index = 0; index < all.length; index += 1) {
        const row = all[index];
        if (!row || y < row.top || y > row.top + row.height) continue;
        const owner = index === chartPricePaneIndex(chart) ? undefined : owners[index];
        if (owner === null) return null;
        // Owner unknown (no indicator layout): only the price pane takes drawings.
        if (owner === undefined && index !== chartPricePaneIndex(chart)) return null;
        return { owner };
      }
      return null;
    },
    signature: (owners) => {
      let signature = "";
      for (const owner of owners) {
        const pane = space(owner);
        if (!pane) continue;
        signature += `${owner}:${pane.top}:${pane.height}:${pane.toLocalY(0)}:${pane.toLocalY(1)};`;
      }
      return signature;
    },
  };
}
