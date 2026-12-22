import type { IndicatorConfig } from "@/types";
import type { BackendLayout, SavedLayoutState } from "@/services/api/resources/layoutsApi";
import { migrateIndicatorListStyleDefaults } from "@/components/chart/indicators/indicatorStyleMigration";
import { scopeLegacyIndicatorsToChart } from "@/components/chart/indicators/indicatorChartScope";
import { canonicalJson } from "@/utils/canonicalJson";

type Fields = Record<string, unknown>;

const same = (left: unknown, right: unknown) => canonicalJson(left) === canonicalJson(right);

const isFields = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** What was changed here wins, everything else is the server's; objects go key by key. */
function mergeValue(base: unknown, local: unknown, server: unknown): unknown {
  if (same(local, base)) return server;
  if (same(server, base) || !isFields(local) || !isFields(server)) return local;
  const before = isFields(base) ? base : {};
  const merged: Fields = {};
  for (const key of new Set([...Object.keys(server), ...Object.keys(local)])) {
    const value = mergeValue(before[key], local[key], server[key]);
    if (value !== undefined) merged[key] = value;
  }
  return merged;
}

/**
 * Merges a list by item. An item changed on both sides keeps this page's
 * version; one removed on either side is gone unless the other side changed it.
 */
function mergeList<T>(
  base: readonly T[],
  local: readonly T[],
  server: readonly T[],
  key: (item: T) => string | number,
): T[] {
  const before = new Map(base.map((item) => [key(item), item]));
  const theirs = new Map(server.map((item) => [key(item), item]));
  const mine = new Set(local.map(key));
  const kept = local.flatMap((item): T[] => {
    const id = key(item);
    const old = before.get(id);
    const other = theirs.get(id);
    if (!old || !same(item, old)) return [item];
    return other ? [other] : [];
  });
  const added = server.filter((item) => {
    const old = before.get(key(item));
    return !mine.has(key(item)) && (!old || !same(item, old));
  });
  return [...kept, ...added];
}

/** Indicators as the chart holds them, so loading a layout is not seen as an edit. */
function loadedIndicators(state: SavedLayoutState, layoutId: string): IndicatorConfig[] {
  const pane = state.chartPanes?.find((item) => item.slot === (state.activeChartSlot ?? 0));
  return migrateIndicatorListStyleDefaults(
    scopeLegacyIndicatorsToChart(state.indicators ?? [], { layoutId, chartId: pane?.id ?? "main" }),
  ).indicators;
}

/** The indicator/drawing scope a saved layout opens (legacy ones: its own id). */
export function layoutScopeId(layout: BackendLayout): string {
  return layout.state?.drawingContextId || layout.id;
}

/** True when both rows hold the same chart. Drawings are left out: they have rows of their own. */
export function sameLayoutChart(left: BackendLayout, right: BackendLayout): boolean {
  const chart = ({ symbol, timeframe, state }: BackendLayout) => ({
    symbol,
    timeframe,
    state: { ...state, drawings: [] },
  });
  return same(chart(left), chart(right));
}

/**
 * Three-way merge of a saved layout: `base` is the version this page's chart
 * was loaded from, `local` the chart now, `server` the stored version, which
 * another browser tab or device may have saved since. Returns `server` itself
 * when this page has nothing to add.
 */
export function mergeLayout(
  base: BackendLayout,
  local: BackendLayout,
  server: BackendLayout,
): BackendLayout {
  const scope = layoutScopeId(server);
  // The layout got its own copy of its scope elsewhere: this chart is still the shared one.
  if (scope !== layoutScopeId(local)) return server;
  const indicators = mergeList(
    loadedIndicators(base.state, scope),
    loadedIndicators(local.state, scope),
    loadedIndicators(server.state, scope),
    (item) => item.id,
  );
  const chartPanes = mergeList(
    base.state.chartPanes ?? [],
    local.state.chartPanes ?? [],
    server.state.chartPanes ?? [],
    (item) => item.slot,
  ).sort((left, right) => left.slot - right.slot);
  const state: SavedLayoutState = {
    ...(mergeValue(base.state, local.state, server.state) as SavedLayoutState),
    indicators,
    chartPanes,
  };
  // The menu shows the market of the active chart, which either side may have set.
  const pane = chartPanes.find((item) => item.slot === (state.activeChartSlot ?? 0));
  const merged: BackendLayout = {
    ...server,
    symbol: pane?.symbol || local.symbol,
    timeframe: pane?.timeframe || local.timeframe,
    state,
  };
  return same(merged, server) ? server : merged;
}
