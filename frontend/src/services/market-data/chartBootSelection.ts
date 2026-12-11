/**
 * The active chart's last symbol and interval, kept so a reload can start that
 * chart's history before the workspace bootstrap says which chart to show.
 *
 * The chart waits for the bootstrap (Firebase's user reload, `/auth/session`,
 * `/sync/bootstrap`: ~1 s after F5 on production) because the account's
 * layout owns the active symbol and interval. Its history read used to start
 * only then. With this hint `chartHistoryPrefetch` reads the window as soon as
 * the symbol catalog answers; the chart still shows exactly what the bootstrap
 * selects, and a wrong hint costs one unused history read. Market data is
 * public, so the hint is not tied to an account.
 */
// Relative so the node unit tests can load this module without path aliases.
import { TIMEFRAMES, type Timeframe } from "../../types/market";

export const CHART_BOOT_SELECTION_KEY = "marketlens.chartBootSelection.v1";

/** An older hint is not worth a request: the bootstrap answer is moments away. */
export const CHART_BOOT_SELECTION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export interface ChartBootSelection {
  symbol: string;
  timeframe: Timeframe;
  savedAt: number;
}

export function serializeChartBootSelection(
  symbol: string,
  timeframe: Timeframe,
  now: number,
): string {
  const selection: ChartBootSelection = { symbol, timeframe, savedAt: now };
  return JSON.stringify(selection);
}

export function parseChartBootSelection(
  raw: string | null | undefined,
  now: number,
): ChartBootSelection | null {
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!value || typeof value !== "object") return null;
  const selection = value as Partial<ChartBootSelection>;
  const symbol = typeof selection.symbol === "string" ? selection.symbol.trim() : "";
  if (!symbol) return null;
  if (!TIMEFRAMES.includes(selection.timeframe as Timeframe)) return null;
  if (typeof selection.savedAt !== "number" || !Number.isFinite(selection.savedAt)) return null;
  if (selection.savedAt > now || now - selection.savedAt > CHART_BOOT_SELECTION_MAX_AGE_MS) {
    return null;
  }
  return { symbol, timeframe: selection.timeframe as Timeframe, savedAt: selection.savedAt };
}

const SAME_SELECTION_REWRITE_MS = 24 * 60 * 60 * 1000;

type SelectionStorage = Pick<Storage, "getItem" | "setItem">;

function browserStorage(): SelectionStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function readChartBootSelection(
  now: number,
  storage: SelectionStorage | null = browserStorage(),
): ChartBootSelection | null {
  try {
    return parseChartBootSelection(storage?.getItem(CHART_BOOT_SELECTION_KEY), now);
  } catch {
    return null;
  }
}

/**
 * Writes a changed selection, or the same one once a day so a chart opened
 * every day never ages out (the chart re-renders on every tick).
 */
export function writeChartBootSelection(
  symbol: string,
  timeframe: Timeframe,
  now: number,
  storage: SelectionStorage | null = browserStorage(),
): void {
  const trimmed = symbol.trim();
  if (!trimmed) return;
  try {
    const current = parseChartBootSelection(storage?.getItem(CHART_BOOT_SELECTION_KEY), now);
    if (
      current?.symbol === trimmed &&
      current.timeframe === timeframe &&
      now - current.savedAt < SAME_SELECTION_REWRITE_MS
    ) {
      return;
    }
    storage?.setItem(CHART_BOOT_SELECTION_KEY, serializeChartBootSelection(trimmed, timeframe, now));
  } catch {
    // Quota or private mode: the chart simply loads after the bootstrap.
  }
}
