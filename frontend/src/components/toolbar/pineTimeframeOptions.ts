import type { Timeframe } from "../../types/market";
import { TIMEFRAME_MENU_GROUPS } from "./timeframeSelectorModel";

export interface PineTimeframeOption {
  value: string;
  label: string;
}

const CHART: PineTimeframeOption = { value: "", label: "Chart" };

/** Minutes of a unit in Pine; the longer ones keep their letter. */
const MINUTES: Record<string, number> = { m: 1, H: 60 };

/** "4H" of the chart is "240" in Pine, "1D" is "1D". */
export function pineTimeframe(timeframe: Timeframe): string {
  const minutes = MINUTES[timeframe.slice(-1)];
  return minutes ? String(Number.parseInt(timeframe, 10) * minutes) : timeframe;
}

const MENU: readonly PineTimeframeOption[] = [
  CHART,
  ...TIMEFRAME_MENU_GROUPS.flatMap(({ items }) => items.flatMap(({ label, timeframe }) =>
    timeframe ? [{ value: pineTimeframe(timeframe), label }] : [])),
];

/** Pine takes "D" for "1D", "W" for "1W" and so on. */
function samePeriod(a: string, b: string): boolean {
  const full = (value: string) => (/^[A-Z]$/.test(value) ? `1${value}` : value);
  return full(a) === full(b);
}

/**
 * The timeframes of a Pine input: those of the chart's own menu, or the `options`
 * of the script. `value` stands for its period, so that the list shows it as
 * chosen; when it is none of them it is one more.
 */
export function pineTimeframeOptions(value: string, options?: readonly unknown[]): PineTimeframeOption[] {
  const known = options?.length
    ? options.map((option) => ({ value: String(option), label: String(option) }))
    : MENU;
  const found = known.some((option) => samePeriod(option.value, value));
  return [
    ...known.map((option) => (samePeriod(option.value, value) ? { ...option, value } : option)),
    ...(found ? [] : [{ value, label: value }]),
  ];
}
