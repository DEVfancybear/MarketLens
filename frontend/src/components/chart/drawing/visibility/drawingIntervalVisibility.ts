import {
  TF_SECONDS,
  TIMEFRAMES,
  type Drawing,
  type DrawingIntervalVisibility,
  type Timeframe,
} from "../../../../types";

export type DrawingIntervalVisibilityPreset =
  | "all"
  | "current"
  | "current-and-above"
  | "current-and-below";

/** TradingView "Visibility on intervals" sub-menu: labels and order. */
export const DRAWING_INTERVAL_VISIBILITY_PRESETS: readonly {
  id: DrawingIntervalVisibilityPreset;
  label: string;
}[] = [
  { id: "current-and-above", label: "Current interval and above" },
  { id: "current-and-below", label: "Current interval and below" },
  { id: "current", label: "Current interval only" },
  { id: "all", label: "All intervals" },
];

function isTimeframe(value: unknown): value is Timeframe {
  return typeof value === "string" && (TIMEFRAMES as readonly string[]).includes(value);
}

export function normalizeDrawingIntervalVisibility(
  value: unknown,
): DrawingIntervalVisibility | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const raw = (value as { timeframes?: unknown }).timeframes;
  if (!Array.isArray(raw)) return undefined;
  const selected = new Set(raw.filter(isTimeframe));
  const timeframes = TIMEFRAMES.filter((timeframe) => selected.has(timeframe));
  const ranges = normalizeUnitRanges((value as { ranges?: unknown }).ranges);
  return ranges ? { timeframes, ranges } : { timeframes };
}

function normalizeUnitRanges(value: unknown): DrawingIntervalVisibility["ranges"] {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const ranges: NonNullable<DrawingIntervalVisibility["ranges"]> = {};
  for (const unit of DRAWING_INTERVAL_UNITS) {
    const raw = (value as Record<string, unknown>)[unit.id];
    if (typeof raw !== "object" || raw === null) continue;
    const { enabled, from, to } = raw as Record<string, unknown>;
    if (typeof enabled !== "boolean" || !Number.isInteger(from) || !Number.isInteger(to)) continue;
    const low = Math.max(unit.min, Math.min(unit.max, from as number));
    const high = Math.max(unit.min, Math.min(unit.max, to as number));
    ranges[unit.id] = { enabled, from: Math.min(low, high), to: Math.max(low, high) };
  }
  return Object.keys(ranges).length > 0 ? ranges : undefined;
}

export function isDrawingVisibleAtTimeframe(
  drawing: Pick<Drawing, "visible" | "intervalVisibility">,
  timeframe: Timeframe,
): boolean {
  if (drawing.visible === false) return false;
  const visibility = normalizeDrawingIntervalVisibility(drawing.intervalVisibility);
  return visibility === undefined || visibility.timeframes.includes(timeframe);
}

export function intervalVisibilityForPreset(
  preset: DrawingIntervalVisibilityPreset,
  current: Timeframe,
): DrawingIntervalVisibility | undefined {
  if (preset === "all") return undefined;
  const currentSeconds = TF_SECONDS[current];
  const timeframes = TIMEFRAMES.filter((timeframe) => {
    if (preset === "current") return timeframe === current;
    if (preset === "current-and-above") return TF_SECONDS[timeframe] >= currentSeconds;
    return TF_SECONDS[timeframe] <= currentSeconds;
  });
  return { timeframes };
}

export function toggleDrawingInterval(
  visibility: DrawingIntervalVisibility | undefined,
  timeframe: Timeframe,
): DrawingIntervalVisibility | undefined {
  const selected = new Set(visibility?.timeframes ?? TIMEFRAMES);
  if (selected.has(timeframe)) selected.delete(timeframe);
  else selected.add(timeframe);
  if (selected.size === TIMEFRAMES.length) return undefined;
  return { timeframes: TIMEFRAMES.filter((item) => selected.has(item)) };
}

export function matchesDrawingIntervalPreset(
  visibility: DrawingIntervalVisibility | undefined,
  preset: DrawingIntervalVisibilityPreset,
  current: Timeframe,
): boolean {
  const normalized = normalizeDrawingIntervalVisibility(visibility);
  const expected = intervalVisibilityForPreset(preset, current);
  return JSON.stringify(normalized?.timeframes) === JSON.stringify(expected?.timeframes);
}

/** TradingView "Visibility" rows: interval units with their allowed ranges. */
export const DRAWING_INTERVAL_UNITS = [
  { id: "minutes", label: "Minutes", suffix: "m", min: 1, max: 59 },
  { id: "hours", label: "Hours", suffix: "H", min: 1, max: 24 },
  { id: "days", label: "Days", suffix: "D", min: 1, max: 366 },
  { id: "weeks", label: "Weeks", suffix: "W", min: 1, max: 52 },
  { id: "months", label: "Months", suffix: "M", min: 1, max: 12 },
] as const;

export type DrawingIntervalUnit = (typeof DRAWING_INTERVAL_UNITS)[number];

export interface DrawingIntervalUnitRange {
  enabled: boolean;
  from: number;
  to: number;
}

/** Interval count when `timeframe` belongs to `unit` (e.g. "15m" -> 15 minutes). */
function unitCount(timeframe: Timeframe, unit: DrawingIntervalUnit): number | null {
  if (!timeframe.endsWith(unit.suffix)) return null;
  const count = Number(timeframe.slice(0, -unit.suffix.length));
  return Number.isInteger(count) && count > 0 ? count : null;
}

function unitTimeframes(unit: DrawingIntervalUnit): { timeframe: Timeframe; count: number }[] {
  return TIMEFRAMES.flatMap((timeframe) => {
    const count = unitCount(timeframe, unit);
    return count == null ? [] : [{ timeframe, count }];
  });
}

/** Only units the chart can actually display get a row. */
export function supportedDrawingIntervalUnits(): DrawingIntervalUnit[] {
  return DRAWING_INTERVAL_UNITS.filter((unit) => unitTimeframes(unit).length > 0);
}

/** Collapse the selected timeframes of one unit into TradingView's checkbox + range. */
export function drawingIntervalUnitRange(
  visibility: DrawingIntervalVisibility | undefined,
  unit: DrawingIntervalUnit,
): DrawingIntervalUnitRange {
  if (visibility === undefined) return { enabled: true, from: unit.min, to: unit.max };
  const typed = visibility.ranges?.[unit.id];
  if (typed && sameUnitSelection(visibility, unit, typed)) return { ...typed };
  const selected = unitTimeframes(unit)
    .filter((item) => visibility.timeframes.includes(item.timeframe))
    .map((item) => item.count);
  if (selected.length === 0) return { enabled: false, from: unit.min, to: unit.max };
  return { enabled: true, from: Math.min(...selected), to: Math.max(...selected) };
}

function unitSelection(unit: DrawingIntervalUnit, range: DrawingIntervalUnitRange): Timeframe[] {
  return unitTimeframes(unit)
    .filter(({ count }) => range.enabled && count >= range.from && count <= range.to)
    .map(({ timeframe }) => timeframe);
}

/** A typed row is shown only while the timeframe list still says the same. */
function sameUnitSelection(
  visibility: DrawingIntervalVisibility,
  unit: DrawingIntervalUnit,
  range: DrawingIntervalUnitRange,
): boolean {
  const actual = unitTimeframes(unit)
    .map(({ timeframe }) => timeframe)
    .filter((timeframe) => visibility.timeframes.includes(timeframe));
  return JSON.stringify(actual) === JSON.stringify(unitSelection(unit, range));
}

/**
 * Expand one unit's checkbox + range back into the explicit timeframe list,
 * keeping the typed rows (tradingview.com shows Minutes 2-58 as typed).
 */
export function setDrawingIntervalUnitRange(
  visibility: DrawingIntervalVisibility | undefined,
  unit: DrawingIntervalUnit,
  range: DrawingIntervalUnitRange,
): DrawingIntervalVisibility | undefined {
  const from = Math.max(unit.min, Math.min(range.from, range.to));
  const to = Math.min(unit.max, Math.max(range.from, range.to));
  const row = { enabled: range.enabled, from, to };
  const selected = new Set(visibility?.timeframes ?? TIMEFRAMES);
  for (const { timeframe } of unitTimeframes(unit)) selected.delete(timeframe);
  for (const timeframe of unitSelection(unit, row)) selected.add(timeframe);
  const timeframes = TIMEFRAMES.filter((timeframe) => selected.has(timeframe));
  // Keep only rows that still describe the list and differ from "all".
  const ranges: NonNullable<DrawingIntervalVisibility["ranges"]> = {};
  const next: DrawingIntervalVisibility = { timeframes };
  for (const item of DRAWING_INTERVAL_UNITS) {
    const typed = item.id === unit.id ? row : visibility?.ranges?.[item.id];
    if (!typed || (typed.enabled && typed.from === item.min && typed.to === item.max)) continue;
    if (sameUnitSelection(next, item, typed)) ranges[item.id] = typed;
  }
  if (Object.keys(ranges).length > 0) return { timeframes, ranges };
  if (timeframes.length === TIMEFRAMES.length) return undefined;
  return next;
}
