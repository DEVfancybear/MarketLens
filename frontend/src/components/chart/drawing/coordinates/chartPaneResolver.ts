import type { ISeriesApi, SeriesType } from "lightweight-charts";
import type { ChartBaseCtx } from "../../ChartContext";
import { chartPricePaneIndex } from "../../chartRegistry";
import type { DrawingPaneResolver, DrawingPaneSpace } from "./drawingPanes";
import { getDrawingOriginRect } from "../interaction/FrameRectCache";

type PaneContext = Pick<
  ChartBaseCtx,
  "chart" | "candleSeries" | "drawingPaneOwners" | "indicatorScaleSeries" | "indicatorPaneIndex"
>;

/** Values at the top and bottom edge of an indicator pane's scale. */
interface PaneScale {
  top: number;
  bottom: number;
}

/**
 * Last scale of each indicator pane. TradingView keeps a hidden indicator's
 * pane on its last scale and its drawings in place (measured 2026-12-17:
 * Better RSI hidden, scale stayed 14.1-87.4 and its trend line stayed);
 * without series we keep the scale here, and in localStorage from the moment
 * the indicator is hidden so a reload finds it.
 */
const PANE_SCALES_KEY = "tv:drawingPaneScales";
let paneScales: Map<string, PaneScale> | null = null;

function storedPaneScales(): Map<string, PaneScale> {
  if (paneScales) return paneScales;
  paneScales = new Map();
  try {
    const raw = typeof window === "undefined" ? null : window.localStorage.getItem(PANE_SCALES_KEY);
    const parsed = raw ? JSON.parse(raw) as Record<string, PaneScale> : {};
    for (const [id, scale] of Object.entries(parsed)) {
      if (Number.isFinite(scale?.top) && Number.isFinite(scale?.bottom) && scale.top !== scale.bottom) {
        paneScales.set(id, { top: scale.top, bottom: scale.bottom });
      }
    }
  } catch {
    // Unreadable storage: start empty.
  }
  return paneScales;
}

function writePaneScales(): void {
  try {
    window.localStorage.setItem(PANE_SCALES_KEY, JSON.stringify(Object.fromEntries(storedPaneScales())));
  } catch {
    // Storage full or blocked: the scale stays for this page.
  }
}

function measuredScale(series: readonly ISeriesApi<SeriesType>[], height: number): PaneScale | null {
  const top = firstValue(series, (item) => item.coordinateToPrice(0) as number | null);
  const bottom = firstValue(series, (item) => item.coordinateToPrice(height) as number | null);
  return top != null && bottom != null && top !== bottom ? { top, bottom } : null;
}

/** Keep an indicator's current scale (call when hiding it) so its drawings stay after a reload. */
export function keepDrawingPaneScale(
  indicatorId: string,
  series: readonly ISeriesApi<SeriesType>[] | null | undefined,
): void {
  if (!series || series.length === 0) return;
  let height = 0;
  for (const item of series) {
    try {
      height = item.getPane().getHTMLElement()?.getBoundingClientRect().height ?? 0;
      break;
    } catch {
      // Removed series: try the next one.
    }
  }
  const scale = height > 0 ? measuredScale(series, height) : null;
  if (scale) storedPaneScales().set(indicatorId, scale);
  else if (!storedPaneScales().has(indicatorId)) return;
  writePaneScales();
}

/** Drop the kept scale of a removed indicator. */
export function forgetDrawingPaneScale(indicatorId: string): void {
  if (storedPaneScales().delete(indicatorId)) writePaneScales();
}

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
    const canvasTop = getDrawingOriginRect(canvas).top;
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
      const index = series ? paneIndexOf(series) : ctx.indicatorPaneIndex?.(owner) ?? null;
      const row = index == null ? null : paneRows()[index];
      if (series && row) {
        result = {
          top: row.top,
          height: row.height,
          toLocalY: (value) => firstValue(series, (item) => item.priceToCoordinate(value)),
          valueAtLocalY: (y) => firstValue(series, (item) => item.coordinateToPrice(y) as number | null),
        };
        const scale = measuredScale(series, row.height);
        if (scale) storedPaneScales().set(owner, scale);
      } else if (row) {
        // Hidden indicator: its pane keeps the last scale.
        const scale = storedPaneScales().get(owner);
        if (scale) {
          const span = scale.top - scale.bottom;
          result = {
            top: row.top,
            height: row.height,
            toLocalY: (value) => ((scale.top - value) / span) * row.height,
            valueAtLocalY: (y) => scale.top - (span * y) / row.height,
          };
        }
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
        // A pane without a scale (hidden before any was kept) takes no drawings.
        if (owner !== undefined && !space(owner)) return null;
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
