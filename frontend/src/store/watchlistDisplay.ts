"use client";
/**
 * Watchlist display preferences from TradingView's watchlist "..." menu:
 * Group by, Customize columns and Symbol display. They change only how the
 * active list is shown (not its symbols), so they are kept per browser like
 * the interval-menu collapse state; lists themselves stay backend-owned.
 */
import { atom } from "jotai";

export type WatchlistGroupBy = "none" | "sections" | "type";
export type WatchlistColumn = "last" | "change" | "changePct";
export type WatchlistSymbolText = "symbol" | "name";

export interface WatchlistDisplaySettings {
  groupBy: WatchlistGroupBy;
  columns: Record<WatchlistColumn, boolean>;
  logo: boolean;
  symbolText: WatchlistSymbolText;
}

export const WATCHLIST_DISPLAY_STORAGE_KEY = "marketlens.watchlist.display.v1";

/** TradingView defaults: custom sections, Last/Chg/Chg% on, logo + ticker. */
export const DEFAULT_WATCHLIST_DISPLAY: WatchlistDisplaySettings = {
  groupBy: "sections",
  columns: { last: true, change: true, changePct: true },
  logo: true,
  symbolText: "symbol",
};

export function normalizeWatchlistDisplay(input: unknown): WatchlistDisplaySettings {
  if (!input || typeof input !== "object") return DEFAULT_WATCHLIST_DISPLAY;
  const raw = input as Partial<WatchlistDisplaySettings>;
  const columns = (raw.columns ?? {}) as Partial<Record<WatchlistColumn, unknown>>;
  const column = (key: WatchlistColumn) =>
    typeof columns[key] === "boolean"
      ? (columns[key] as boolean)
      : DEFAULT_WATCHLIST_DISPLAY.columns[key];
  return {
    groupBy:
      raw.groupBy === "none" || raw.groupBy === "sections" || raw.groupBy === "type"
        ? raw.groupBy
        : DEFAULT_WATCHLIST_DISPLAY.groupBy,
    columns: {
      last: column("last"),
      change: column("change"),
      changePct: column("changePct"),
    },
    logo: typeof raw.logo === "boolean" ? raw.logo : DEFAULT_WATCHLIST_DISPLAY.logo,
    symbolText:
      raw.symbolText === "name" || raw.symbolText === "symbol"
        ? raw.symbolText
        : DEFAULT_WATCHLIST_DISPLAY.symbolText,
  };
}

function readStored(): WatchlistDisplaySettings {
  if (typeof window === "undefined") return DEFAULT_WATCHLIST_DISPLAY;
  try {
    const raw = window.localStorage.getItem(WATCHLIST_DISPLAY_STORAGE_KEY);
    return raw ? normalizeWatchlistDisplay(JSON.parse(raw)) : DEFAULT_WATCHLIST_DISPLAY;
  } catch {
    return DEFAULT_WATCHLIST_DISPLAY;
  }
}

const storedDisplayAtom = atom<WatchlistDisplaySettings | null>(null);

/** Load the stored preferences after mount (keeps SSR and first paint identical). */
export const hydrateWatchlistDisplayAtom = atom(null, (get, set) => {
  if (get(storedDisplayAtom)) return;
  set(storedDisplayAtom, readStored());
});

export const watchlistDisplayAtom = atom(
  (get) => get(storedDisplayAtom) ?? DEFAULT_WATCHLIST_DISPLAY,
  (
    get,
    set,
    update:
      | Partial<WatchlistDisplaySettings>
      | ((prev: WatchlistDisplaySettings) => WatchlistDisplaySettings),
  ) => {
    const prev = get(storedDisplayAtom) ?? readStored();
    const next = normalizeWatchlistDisplay(
      typeof update === "function" ? update(prev) : { ...prev, ...update },
    );
    set(storedDisplayAtom, next);
    try {
      window.localStorage.setItem(WATCHLIST_DISPLAY_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Private mode / quota: the preference still applies for this session.
    }
  },
);
