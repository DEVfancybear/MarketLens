"use client";

import { atom, type Getter } from "jotai";
import { TIMEFRAMES, type Timeframe } from "@/types";
import {
  applySavedChartLayoutAtom,
  drawingChartIdAtom,
  drawingLayoutIdAtom,
  drawingsAtom,
  indicatorsAtom,
  symbolAtom,
  timeframeAtom,
  setDrawingLayoutContextAtom,
  flushDrawingSync,
  layoutWatchlistsAtom,
  saveLayoutWatchlistsAtom,
} from "./chartStore";
import {
  activeWatchlistIdAtom,
  copyWatchlistForLayoutAtom,
  isServerWatchlistId,
  setActiveWatchlistAtom,
  watchlistListsAtom,
} from "./watchlistStore";
import { copyLayoutScope } from "./layoutScopeCopy";
import {
  logAtom,
  applySavedPanelLayoutAtom,
  bottomOpenAtom,
  bottomTabAtom,
  panelsAtom,
  rightOpenAtom,
} from "./uiStore";
import {
  activeChartSlotAtom,
  alertChartOwnersAtom,
  chartLayoutPresetAtom,
  chartPanesAtom,
  normalizeChartPanes,
  normalizePersistedChartWorkspaceLayout,
  replayLayoutModeAtom,
  restoreChartLayoutStateAtom,
  updatePaneSelection,
  visibleChartSlots,
  type ChartLayoutPreset,
  type ReplayLayoutMode,
} from "./replayLayoutStore";
import {
  createLayout,
  deleteLayout,
  updateLayout,
  type BackendLayout,
  type LayoutWrite,
  type SavedLayoutState,
} from "@/services/api/resources/layoutsApi";
import { ApiError } from "@/services/api/errors";
import { rebindDrawingsToSyncContext } from "@/components/chart/drawing/persistence/drawingSyncScope";
import {
  rebindIndicatorsToLayout,
  selectIndicatorsForLayout,
} from "@/components/chart/indicators/indicatorChartScope";

export const layoutsAtom = atom<BackendLayout[]>([]);
export const activeLayoutIdAtom = atom<string | null>(null);

function sortLayouts(items: BackendLayout[]): BackendLayout[] {
  return [...items].sort((a, b) => {
    if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
    return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
  });
}

function validTimeframe(value: string | undefined): value is Timeframe {
  return TIMEFRAMES.includes(value as Timeframe);
}

function capture(get: Getter, drawingContextId = get(drawingLayoutIdAtom)): SavedLayoutState {
  const chartId = get(drawingChartIdAtom);
  const symbol = get(symbolAtom);
  const timeframe = get(timeframeAtom);
  const activeChartSlot = get(activeChartSlotAtom);
  return {
    version: 1,
    drawingContextId,
    chartLayoutPreset: get(chartLayoutPresetAtom),
    replayLayoutMode: get(replayLayoutModeAtom),
    chartPanes: structuredClone(
      updatePaneSelection(
        get(chartPanesAtom),
        activeChartSlot,
        { symbol, timeframe },
      ),
    ),
    activeChartSlot,
    alertChartOwners: { ...get(alertChartOwnersAtom) },
    indicators: structuredClone(
      rebindIndicatorsToLayout(
        selectIndicatorsForLayout(
          get(indicatorsAtom),
          get(drawingLayoutIdAtom),
        ),
        { layoutId: drawingContextId, chartId },
      ),
    ),
    drawings: structuredClone(
      rebindDrawingsToSyncContext(get(drawingsAtom), {
        symbol,
        layoutId: drawingContextId,
        chartId,
      }),
    ),
    panels: {
      sizes: { ...get(panelsAtom) },
      rightOpen: get(rightOpenAtom),
      bottomOpen: get(bottomOpenAtom),
      bottomTab: get(bottomTabAtom),
    },
  };
}

function writeFor(
  get: Getter,
  name: string,
  isDefault: boolean,
  drawingContextId = get(drawingLayoutIdAtom),
): LayoutWrite {
  return {
    name,
    symbol: get(symbolAtom),
    timeframe: get(timeframeAtom),
    state: capture(get, drawingContextId),
    isDefault,
  };
}

function replaceLocal(items: BackendLayout[], updated: BackendLayout): BackendLayout[] {
  return sortLayouts(
    items.map((item) => ({
      ...(item.id === updated.id ? updated : item),
      isDefault: updated.isDefault ? item.id === updated.id : item.isDefault,
    })),
  );
}

/** The indicator/drawing scope a saved layout opens (legacy ones: its own id). */
export function layoutScopeId(layout: BackendLayout): string {
  return layout.state?.drawingContextId || layout.id;
}

/** True when another saved layout reads and writes the same scope. */
export function sharesLayoutScope(
  layouts: readonly BackendLayout[],
  layout: BackendLayout,
): boolean {
  const scope = layoutScopeId(layout);
  return layouts.some((item) => item.id !== layout.id && layoutScopeId(item) === scope);
}

export const applyRemoteLayoutsAtom = atom(
  null,
  (_get, set, rows: BackendLayout[]) => {
    set(layoutsAtom, sortLayouts(rows));
    set(activeLayoutIdAtom, null);
  },
);

const sameName = (left: string, right: string) =>
  left.replace(/\s+/g, "").toLowerCase() === right.replace(/\s+/g, "").toLowerCase();

/** One copy is made at a time; nothing is remembered until it has its server id. */
let copyingWatchlist = false;
/** Layouts whose copy the server refused: not tried again on this page. */
const watchlistCopyFailed = new Set<string>();

/**
 * The open layout remembers the watchlist on screen, whoever changed it. A
 * layout that has none yet gets its own copy when that list already belongs to
 * another layout, so renaming or editing it in one does not change the other.
 * A list the user picks from the menu later is used as it is.
 */
export const rememberLayoutWatchlistAtom = atom(null, async (get, set) => {
  const listId = get(activeWatchlistIdAtom);
  const layouts = get(layoutsAtom);
  const layout = layouts.find((item) => item.id === get(activeLayoutIdAtom));
  // A list just created here has no server id yet; it is remembered once it has.
  if (!layout || copyingWatchlist || !isServerWatchlistId(listId)) return;
  const list = get(watchlistListsAtom).find((item) => item.id === listId);
  if (!list) return;
  const known = new Set(layouts.map((item) => item.id));
  const saved = Object.fromEntries(
    Object.entries(get(layoutWatchlistsAtom)).filter(([id]) => known.has(id)),
  );
  if (saved[layout.id] === listId) return;
  if (!saved[layout.id]) {
    const others = layouts.filter((item) => item.id !== layout.id);
    const owner =
      others.find((item) => saved[item.id] === listId) ??
      // Nobody has it yet: it stays with the layout it is named after.
      (sameName(layout.name, list.name)
        ? undefined
        : others.find((item) => !saved[item.id] && sameName(item.name, list.name)));
    if (owner) {
      if (watchlistCopyFailed.has(layout.id)) return;
      if (!saved[owner.id]) set(saveLayoutWatchlistsAtom, { ...saved, [owner.id]: listId });
      copyingWatchlist = true;
      const copyId = await set(copyWatchlistForLayoutAtom, layout.name).finally(() => {
        copyingWatchlist = false;
      });
      if (copyId === null) {
        watchlistCopyFailed.add(layout.id);
        return;
      }
      set(saveLayoutWatchlistsAtom, { ...get(layoutWatchlistsAtom), [layout.id]: copyId });
      // Another layout or list may have been opened meanwhile.
      await set(rememberLayoutWatchlistAtom);
      return;
    }
  }
  set(saveLayoutWatchlistsAtom, { ...saved, [layout.id]: listId });
});

/** Shows the open layout's watchlist; without one (or once deleted) the list on screen stays. */
export const restoreLayoutWatchlistAtom = atom(null, (get, set) => {
  const layoutId = get(activeLayoutIdAtom);
  const listId = layoutId ? get(layoutWatchlistsAtom)[layoutId] : undefined;
  if (!listId || listId === get(activeWatchlistIdAtom)) return;
  if (!get(watchlistListsAtom).some((list) => list.id === listId)) return;
  set(setActiveWatchlistAtom, listId);
});

export const loadLayoutAtom = atom(
  null,
  (
    _get,
    set,
    request: BackendLayout | { layout: BackendLayout; persistSymbol?: boolean },
  ) => {
    const wrapped = "layout" in request;
    const layout = wrapped ? request.layout : request;
    const persistSymbol = wrapped ? request.persistSymbol : true;
    const state = layout.state;
    if (!state || state.version !== 1) {
      throw new Error("Unsupported layout snapshot");
    }
    const timeframe = validTimeframe(layout.timeframe)
      ? layout.timeframe
      : _get(timeframeAtom);
    const fallback = {
      symbol: layout.symbol?.trim() || _get(symbolAtom),
      timeframe,
    };
    const validPresets: ChartLayoutPreset[] = [
      "single",
      "two_horizontal",
      "two_vertical",
      "grid_2x2",
    ];
    const preset = validPresets.includes(state.chartLayoutPreset)
      ? state.chartLayoutPreset
      : "single";
    const replayMode: ReplayLayoutMode =
      state.replayLayoutMode === "all_charts" ? "all_charts" : "single_chart";
    const panes = normalizeChartPanes(state.chartPanes, fallback);
    const visibleSlots = visibleChartSlots(preset);
    const activeChartSlot = visibleSlots.includes(state.activeChartSlot ?? 0)
      ? state.activeChartSlot ?? 0
      : visibleSlots[0] ?? 0;
    const activePane =
      panes.find((pane) => pane.slot === activeChartSlot) ?? panes[0]!;
    set(restoreChartLayoutStateAtom, {
      preset,
      replayMode,
      panes,
      activeSlot: activeChartSlot,
      fallback,
      alertChartOwners: state.alertChartOwners,
    });
    set(applySavedPanelLayoutAtom, state.panels);
    set(setDrawingLayoutContextAtom, {
      layoutId: layoutScopeId(layout),
      chartId: activePane.id,
    });
    set(applySavedChartLayoutAtom, {
      symbol: activePane.symbol || fallback.symbol,
      timeframe: activePane.timeframe,
      indicators: state.indicators,
      drawings: state.drawings,
      persistSymbol,
    });
    set(activeLayoutIdAtom, layout.id);
    set(restoreLayoutWatchlistAtom);
  },
);

export const loadPersistedWorkspaceLayoutAtom = atom(
  null,
  (
    get,
    set,
    input:
      | unknown
      | {
          workspaceLayout: unknown;
          symbol?: unknown;
        },
  ) => {
    const wrapped =
      Boolean(input) &&
      typeof input === "object" &&
      !Array.isArray(input) &&
      Object.prototype.hasOwnProperty.call(input, "workspaceLayout");
    const request = wrapped
      ? (input as { workspaceLayout: unknown; symbol?: unknown })
      : { workspaceLayout: input, symbol: undefined };
    const remoteSymbol =
      typeof request.symbol === "string" ? request.symbol.trim() : "";
    const fallback = {
      symbol: remoteSymbol || get(symbolAtom),
      timeframe: get(timeframeAtom),
    };
    const workspace = normalizePersistedChartWorkspaceLayout(
      request.workspaceLayout,
      fallback,
    );
    if (!workspace) return null;
    set(restoreChartLayoutStateAtom, {
      preset: workspace.chartLayoutPreset,
      replayMode: workspace.replayLayoutMode,
      panes: workspace.chartPanes,
      activeSlot: workspace.activeChartSlot,
      fallback,
      alertChartOwners: workspace.alertChartOwners,
    });
    const activePane =
      workspace.chartPanes.find(
        (pane) => pane.slot === workspace.activeChartSlot,
      ) ?? workspace.chartPanes[0];
    if (!activePane) return null;
    set(setDrawingLayoutContextAtom, {
      layoutId: get(drawingLayoutIdAtom),
      chartId: activePane.id,
    });
    return activePane;
  },
);

export const loadDefaultLayoutAtom = atom(null, (get, set) => {
  const layout = get(layoutsAtom).find((item) => item.isDefault);
  if (layout) set(loadLayoutAtom, { layout, persistSymbol: false });
  return Boolean(layout);
});

export const createCurrentLayoutAtom = atom(
  null,
  async (get, set, input: { name: string; isDefault?: boolean }) => {
    // The first layout of a chart names it and keeps its scope. A scope that
    // already belongs to a saved layout is copied: two layouts on one scope
    // show each other's drawings.
    const scope = get(drawingLayoutIdAtom);
    const copied = get(layoutsAtom).some((layout) => layoutScopeId(layout) === scope);
    const write = writeFor(get, input.name, input.isDefault === true);
    if (copied) {
      write.state = await copyLayoutScope(get, write.state, {
        layoutId: scope,
        symbol: write.symbol,
        chartId: get(drawingChartIdAtom),
      });
    }
    const item = await createLayout(write);
    const current = input.isDefault
      ? get(layoutsAtom).map((row) => ({ ...row, isDefault: false }))
      : get(layoutsAtom);
    set(layoutsAtom, sortLayouts([...current, item]));
    // Another layout or tab opened meanwhile stays on screen.
    if (get(drawingLayoutIdAtom) !== scope) return item;
    if (copied) set(loadLayoutAtom, item);
    else set(activeLayoutIdAtom, item.id);
    return item;
  },
);

/**
 * Gives a layout its own copy of a scope it shares with other layouts (every
 * "Save as" before 2026-12-22 kept the scope of the layout it was made from).
 */
export const separateLayoutAtom = atom(
  null,
  async (get, set, layout: BackendLayout): Promise<BackendLayout> => {
    const { state } = layout;
    const pane =
      state.chartPanes?.find((item) => item.slot === (state.activeChartSlot ?? 0)) ??
      state.chartPanes?.[0];
    const symbol = pane?.symbol || layout.symbol || get(symbolAtom);
    const updated = await updateLayout(layout.id, {
      name: layout.name,
      symbol: layout.symbol || symbol,
      timeframe: layout.timeframe || get(timeframeAtom),
      state: await copyLayoutScope(get, state, {
        layoutId: layoutScopeId(layout),
        symbol,
        chartId: pane?.id ?? get(drawingChartIdAtom),
      }),
      isDefault: layout.isDefault,
    });
    set(layoutsAtom, replaceLocal(get(layoutsAtom), updated));
    return updated;
  },
);

/**
 * Saves the open layout before another one replaces it (TradingView autosaves
 * layouts). Opening a layout puts its saved indicators on the chart, so
 * anything not saved here would be gone.
 */
export const keepActiveLayoutAtom = atom(null, (get, set) => {
  const active = get(layoutsAtom).find((item) => item.id === get(activeLayoutIdAtom));
  // A tab may still carry the name of a layout that lives in another scope.
  if (!active || layoutScopeId(active) !== get(drawingLayoutIdAtom)) return;
  const write = writeFor(get, active.name, active.isDefault);
  set(
    layoutsAtom,
    get(layoutsAtom).map((item) => (item.id === active.id ? { ...item, ...write } : item)),
  );
  void updateLayout(active.id, write).catch((error: unknown) => {
    set(
      logAtom,
      "error",
      `Layout save failed: ${active.name}: ${error instanceof Error ? error.message : "request failed"}`,
    );
  });
});

export const overwriteActiveLayoutAtom = atom(null, async (get, set) => {
  const active = get(layoutsAtom).find((item) => item.id === get(activeLayoutIdAtom));
  if (!active) throw new Error("Select a saved layout first");
  await flushDrawingSync();
  const updated = await updateLayout(active.id, writeFor(get, active.name, active.isDefault));
  set(layoutsAtom, replaceLocal(get(layoutsAtom), updated));
  return updated;
});

export const makeActiveLayoutDefaultAtom = atom(null, async (get, set) => {
  const active = get(layoutsAtom).find((item) => item.id === get(activeLayoutIdAtom));
  if (!active) throw new Error("Select a saved layout first");
  const payload: LayoutWrite = {
    name: active.name,
    symbol: active.symbol ?? get(symbolAtom),
    timeframe: active.timeframe ?? get(timeframeAtom),
    state: active.state,
    isDefault: true,
  };
  const updated = await updateLayout(active.id, payload);
  set(layoutsAtom, replaceLocal(get(layoutsAtom), updated));
  return updated;
});

/** Removes a layout from the account and the list; the chart is not touched. */
export const removeLayoutAtom = atom(null, async (get, set, id: string) => {
  try {
    await deleteLayout(id);
  } catch (error) {
    // 404: already deleted on another device.
    if (!(error instanceof ApiError) || error.status !== 404) throw error;
  }
  set(layoutsAtom, sortLayouts(get(layoutsAtom).filter((item) => item.id !== id)));
});
