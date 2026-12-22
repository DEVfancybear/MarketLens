import type {
  Candle,
  IndicatorResult,
  IndicatorSeries,
  LinePoint,
  IndicatorStyleValues,
} from "@/types";

export const STYLE_OUTPUT_PRECISION_KEY = "__output.precision";
export const STYLE_LABELS_ON_PRICE_SCALE_KEY = "__output.labelsOnPriceScale";
export const STYLE_VALUES_IN_STATUS_LINE_KEY = "__output.valuesInStatusLine";
export const STYLE_INPUTS_IN_STATUS_LINE_KEY = "__input.inputsInStatusLine";

export function commonStyleDefaults(): IndicatorStyleValues {
  return {
    [STYLE_OUTPUT_PRECISION_KEY]: "default",
    [STYLE_LABELS_ON_PRICE_SCALE_KEY]: true,
    [STYLE_VALUES_IN_STATUS_LINE_KEY]: true,
    [STYLE_INPUTS_IN_STATUS_LINE_KEY]: true,
  };
}

export function styleBool(
  values: IndicatorStyleValues | undefined,
  key: string,
  fallback: boolean,
): boolean {
  const value = values?.[key];
  if (value === undefined) return fallback;
  return value === true || value === "true";
}

export function valuesInStatusLine(values: IndicatorStyleValues | undefined): boolean {
  return styleBool(values, STYLE_VALUES_IN_STATUS_LINE_KEY, true);
}

export function inputsInStatusLine(values: IndicatorStyleValues | undefined): boolean {
  return styleBool(values, STYLE_INPUTS_IN_STATUS_LINE_KEY, true);
}

/** TradingView prints a missing (na) status-line value as an empty-set sign. */
export const STATUS_LINE_NA_TEXT = "∅";
const STATUS_LINE_PERCENT_PRECISION = 2;
const STATUS_LINE_VOLUME_FRACTION_DIGITS = 2;
const STATUS_LINE_VOLUME_UNITS: ReadonlyArray<readonly [number, string]> = [
  [1e12, "T"],
  [1e9, "B"],
  [1e6, "M"],
  [1e3, "K"],
];

export interface IndicatorStatusLineValue {
  key: string;
  text: string;
  color: string;
}

const numberFormats = new Map<string, Intl.NumberFormat>();

function groupedNumber(value: number, minDigits: number, maxDigits: number): string {
  const cacheKey = `${minDigits}:${maxDigits}`;
  let format = numberFormats.get(cacheKey);
  if (!format) {
    format = new Intl.NumberFormat("en-US", {
      minimumFractionDigits: minDigits,
      maximumFractionDigits: maxDigits,
    });
    numberFormats.set(cacheKey, format);
  }
  return format.format(value);
}

/**
 * Formats one status-line value the way TradingView does (measured
 * 2026-12-10): price outputs use the script precision, else the symbol
 * precision, with thousands separators ("123,456.789"); format.volume prints
 * integers below 1000 and "12.35 K" / "1.1 M" above; format.percent keeps two
 * decimals and a "%" suffix.
 */
export function formatStatusLineValue(
  value: number,
  series: Pick<IndicatorSeries, "valueFormat" | "precision">,
  pricePrecision: number,
): string {
  if (!Number.isFinite(value)) return STATUS_LINE_NA_TEXT;
  if (series.valueFormat === "volume" && series.precision == null) {
    const magnitude = Math.abs(value);
    const unit = STATUS_LINE_VOLUME_UNITS.find(([scale]) => magnitude >= scale);
    if (!unit) return groupedNumber(value, 0, 0);
    return `${groupedNumber(value / unit[0], 0, STATUS_LINE_VOLUME_FRACTION_DIGITS)} ${unit[1]}`;
  }
  if (series.valueFormat === "percent") {
    const digits = series.precision ?? STATUS_LINE_PERCENT_PRECISION;
    return `${groupedNumber(value, digits, digits)}%`;
  }
  const digits = series.precision ?? pricePrecision;
  return groupedNumber(value, digits, digits);
}

function pointAt(data: readonly LinePoint[], time: number): LinePoint | undefined {
  let low = 0;
  let high = data.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const candidate = data[middle];
    if (candidate.time === time) return candidate;
    if (candidate.time < time) low = middle + 1;
    else high = middle - 1;
  }
  return undefined;
}

/**
 * Status-line values of one indicator at a bar time, one per Pine output in
 * output order. Series marked out of the status line (hline levels, display
 * without status_line, drawing objects) are skipped; segments sharing a
 * statusLineKey are one output; a bar without a value shows the na sign.
 */
export function indicatorStatusLineValues(
  result: IndicatorResult,
  time: number | null,
  pricePrecision: number,
): IndicatorStatusLineValue[] {
  const groups = new Map<string, IndicatorSeries[]>();
  // The prices of a plotcandle() or plotbar() bar are shown in the colour of its body.
  const bodies = new Map<IndicatorSeries, IndicatorSeries>();
  for (const [index, series] of result.series.entries()) {
    if (series.type === "baselineFill" || series.statusLineVisible === false) continue;
    if (series.part) {
      const body = result.series.slice(index, index + 4).find(({ part }) => part === "close");
      if (body) bodies.set(series, body);
    }
    const key = series.statusLineKey || series.key;
    const members = groups.get(key);
    if (members) members.push(series);
    else groups.set(key, [series]);
  }
  return [...groups].map(([key, members]) => {
    const first = members[0];
    for (const series of members) {
      const point = time == null ? undefined : pointAt(series.data, time);
      if (point && Number.isFinite(point.value)) {
        const body = bodies.get(series);
        const colored = body && time != null ? pointAt(body.data, time) : point;
        return {
          key,
          text: formatStatusLineValue(point.value, series, pricePrecision),
          color: colored?.color || (body ?? series).color,
        };
      }
    }
    return { key, text: STATUS_LINE_NA_TEXT, color: (bodies.get(first) ?? first).color };
  });
}

function hasBarAt(candles: readonly Candle[], time: number): boolean {
  let low = 0;
  let high = candles.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const candidate = candles[middle].time;
    if (candidate === time) return true;
    if (candidate < time) low = middle + 1;
    else high = middle - 1;
  }
  return false;
}

/**
 * The bar the status line describes: the crosshair bar when it is a bar of
 * this chart, else the latest bar (TradingView behaviour).
 */
export function statusLineBarTime(
  candles: readonly Candle[],
  crosshairTime: number | null | undefined,
): number | null {
  if (crosshairTime != null && hasBarAt(candles, crosshairTime)) return crosshairTime;
  return candles.length > 0 ? candles[candles.length - 1].time : null;
}
