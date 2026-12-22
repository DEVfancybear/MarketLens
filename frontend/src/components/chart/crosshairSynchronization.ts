import type {
  BusinessDay,
  CandlestickData,
  IChartApi,
  ISeriesApi,
  MouseEventParams,
  SeriesType,
  Time,
} from "lightweight-charts";

/** Where the crosshair stands: its bar, and the candle drawn there (none in empty space). */
export interface CrosshairBar {
  time: Time | undefined;
  logical: number | undefined;
  bar: CandlestickData<Time> | undefined;
}

interface CrosshairOwner {
  candleSeries: ISeriesApi<"Candlestick">;
  listener: (at: CrosshairBar) => void;
}

const ownerByChart = new WeakMap<IChartApi, CrosshairOwner>();

/**
 * Reports every crosshair move of a chart: the chart's own mouse moves and the
 * ones made with `moveCrosshair`. Returns the cleanup.
 */
export function subscribeCrosshair(
  chart: IChartApi,
  candleSeries: ISeriesApi<"Candlestick">,
  listener: (at: CrosshairBar) => void,
): () => void {
  const onMove = (param: MouseEventParams<Time>) => listener({
    time: param.time,
    logical: param.logical,
    bar: param.seriesData.get(candleSeries) as CandlestickData<Time> | undefined,
  });
  chart.subscribeCrosshairMove(onMove);
  ownerByChart.set(chart, { candleSeries, listener });
  return () => {
    chart.unsubscribeCrosshairMove(onMove);
    ownerByChart.delete(chart);
  };
}

/** Client coordinates of the pointer that moves the crosshair. */
export type CrosshairPointer = Pick<MouseEvent, "clientX" | "clientY">;

/**
 * Lets the pane place the crosshair at the pointer itself, as when the mouse
 * enters it: empty space included, event fired by the library. Costs a hit
 * test of the whole pane. False when the pane is not on screen.
 */
function hoverPane(series: ISeriesApi<SeriesType>, pointer: CrosshairPointer): boolean {
  // The row holds the left axis, the pane and the right axis; the pane's upper canvas listens.
  const cell = series.getPane().getHTMLElement()?.children[1];
  const canvas = Array.from(cell?.querySelectorAll("canvas") ?? []).at(-1);
  if (!canvas) return false;
  // `mouseenter` does not bubble, so nothing but the pane sees it.
  const event = new MouseEvent("mouseenter", { clientX: pointer.clientX, clientY: pointer.clientY, view: window });
  // Otherwise the pane takes it for the echo of a touch drag and ignores it.
  Object.defineProperty(event, "sourceCapabilities", { value: { firesTouchEvents: false } });
  canvas.dispatchEvent(event);
  return true;
}

/**
 * Moves the crosshair while a gesture keeps the pointer from the chart (a
 * drawing drag, a Demonstration stroke, the held values card).
 * `setCrosshairPosition` alone only moves the lines: Lightweight Charts fires no
 * `crosshairMove` for it, so the OHLC line and the indicator legends would keep
 * the values of the bar where the gesture began. It also puts every time outside
 * the data on the first or last bar; with `pointer` the crosshair follows there.
 */
export function moveCrosshair(
  chart: IChartApi,
  price: number,
  time: Time,
  series: ISeriesApi<SeriesType>,
  pointer?: CrosshairPointer,
): void {
  const owner = ownerByChart.get(chart);
  const timeScale = chart.timeScale();
  const index = timeScale.timeToIndex(time, true);
  if (owner && pointer && index != null) {
    // Inside the data the index is the first bar at or after `time`.
    const nearest = Number(owner.candleSeries.dataByIndex(index)?.time);
    const outsideData = nearest < Number(time) || (index === 0 && nearest > Number(time));
    if (outsideData && hoverPane(series, pointer)) return;
  }
  chart.setCrosshairPosition(price, time, series);
  if (!owner || index == null) return;
  // The chart keeps the crosshair on a visible bar when the pointer leaves the pane.
  const visible = timeScale.getVisibleLogicalRange();
  const logical = visible
    ? Math.min(Math.max(Math.floor(visible.from), index), Math.ceil(visible.to))
    : index;
  const bar = owner.candleSeries.dataByIndex(logical) as CandlestickData<Time> | null;
  owner.listener({ time: bar?.time, logical, bar: bar ?? undefined });
}

function isBusinessDay(value: Time): value is BusinessDay {
  return typeof value === "object" && value !== null &&
    "year" in value && "month" in value && "day" in value;
}

/** Convert every LWC time representation to the UTC timestamp used by stores. */
export function crosshairTimeToTimestamp(time: Time | null | undefined): number | null {
  if (time == null) return null;
  if (typeof time === "number") return Number.isFinite(time) ? time : null;
  if (isBusinessDay(time)) {
    return Math.floor(Date.UTC(time.year, time.month - 1, time.day) / 1000);
  }
  const parsed = Date.parse(time);
  return Number.isFinite(parsed) ? Math.floor(parsed / 1000) : null;
}
