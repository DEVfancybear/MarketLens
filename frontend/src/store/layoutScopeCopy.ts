"use client";

import type { Getter } from "jotai";
import type { Drawing, IndicatorConfig } from "@/types";
import { decodeDrawingList } from "@/components/chart/drawing/persistence/drawingCodec";
import { selectDrawingsForSyncContext } from "@/components/chart/drawing/persistence/drawingSyncScope";
import {
  listDrawings,
  listLayoutDrawings,
  syncDrawingsBatch,
  type BackendDrawing,
} from "@/services/api/resources/drawingsApi";
import type { SavedLayoutState } from "@/services/api/resources/layoutsApi";
import { ApiError } from "@/services/api/errors";
import { uid } from "@/utils/id";
import {
  backendDrawingToLocal,
  drawingLayoutIdAtom,
  drawingsAtom,
  flushDrawingSync,
  listCachedDrawingSymbols,
  localDrawingToBackend,
} from "./chartStore";
import { watchlistListsAtom } from "./watchlistStore";

const COPY_BATCH_SIZE = 50;
const SYMBOL_READS_AT_ONCE = 6;

export interface LayoutScopeSource {
  /** The scope the layout reads today, shared with another layout. */
  layoutId: string;
  /** The market and pane the layout opens on. */
  symbol: string;
  chartId: string;
}

/** An API without `?layoutId=` (deployed before it) lists one symbol at a time. */
async function listDrawingsBySymbol(symbols: readonly string[]): Promise<BackendDrawing[]> {
  const rows: BackendDrawing[] = [];
  for (let at = 0; at < symbols.length; at += SYMBOL_READS_AT_ONCE) {
    const lists = await Promise.all(
      symbols.slice(at, at + SYMBOL_READS_AT_ONCE).map((symbol) => listDrawings(symbol)),
    );
    rows.push(...lists.flat());
  }
  return rows;
}

function knownSymbols(get: Getter, state: SavedLayoutState, symbol: string): string[] {
  // The API stores symbols in upper case, so one spelling per symbol is enough.
  const symbols = new Map<string, string>();
  for (const candidate of [
    symbol,
    ...(state.chartPanes ?? []).map((pane) => pane.symbol),
    ...listCachedDrawingSymbols(),
    ...get(watchlistListsAtom).flatMap((list) => list.symbols),
  ]) {
    if (candidate) symbols.set(candidate.toUpperCase(), candidate);
  }
  return [...symbols.values()];
}

async function readScopeDrawings(
  get: Getter,
  state: SavedLayoutState,
  source: LayoutScopeSource,
): Promise<Drawing[]> {
  await flushDrawingSync();
  let rows: BackendDrawing[];
  try {
    rows = await listLayoutDrawings(source.layoutId);
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 400) throw error;
    rows = await listDrawingsBySymbol(knownSymbols(get, state, source.symbol));
  }
  const drawings = new Map(
    decodeDrawingList(rows.map(backendDrawingToLocal)).drawings.map((item) => [item.id, item]),
  );
  // A drawing the server has not confirmed yet is on screen, so it is copied too.
  if (get(drawingLayoutIdAtom) === source.layoutId) {
    for (const drawing of get(drawingsAtom)) drawings.set(drawing.id, drawing);
  }
  return [...drawings.values()].filter(
    (drawing) => drawing.sync?.mode !== "global" && drawing.sync?.layoutId === source.layoutId,
  );
}

function copyIndicators(
  indicators: readonly IndicatorConfig[],
  layoutId: string,
  chartId: string,
): { copies: IndicatorConfig[]; ids: Map<string, string> } {
  const ids = new Map(indicators.map((indicator) => [indicator.id, uid("ind")]));
  const copies = indicators.map((indicator) => {
    const copy: IndicatorConfig = {
      ...structuredClone(indicator),
      id: ids.get(indicator.id)!,
      chartScope: { layoutId, chartId: indicator.chartScope?.chartId ?? chartId },
    };
    if (indicator.pane) {
      // A pane is named after an indicator in it ("<id>" or "<id>#2").
      const [owner, ...suffix] = indicator.pane.split("#");
      copy.pane = [ids.get(owner!) ?? owner, ...suffix].join("#");
    }
    return copy;
  });
  return { copies, ids };
}

/**
 * Copies a layout into a scope of its own: its indicators and the drawings of
 * every symbol get new ids, so later edits stay in the layout they were made
 * in. Drawings synced globally belong to every layout and are not copied.
 */
export async function copyLayoutScope(
  get: Getter,
  state: SavedLayoutState,
  source: LayoutScopeSource,
): Promise<SavedLayoutState> {
  const layoutId = uid("layout-scope");
  const { copies: indicators, ids } = copyIndicators(state.indicators, layoutId, source.chartId);
  const groups = new Map<string, string>();
  const copies: Drawing[] = [];
  for (const drawing of await readScopeDrawings(get, state, source)) {
    const owner = drawing.ownerIndicatorId;
    // It was drawn on an indicator this layout does not have.
    if (owner && !ids.has(owner)) continue;
    const copy: Drawing = {
      ...structuredClone(drawing),
      id: uid("dw"),
      sync: { ...drawing.sync!, layoutId },
      clientRevision: 0,
      serverRevision: undefined,
    };
    if (owner) copy.ownerIndicatorId = ids.get(owner);
    if (drawing.group) {
      const group = groups.get(drawing.group.id) ?? uid("group");
      groups.set(drawing.group.id, group);
      copy.group = { ...drawing.group, id: group };
    }
    copies.push(copy);
  }

  const revisions = new Map<string, number>();
  for (let at = 0; at < copies.length; at += COPY_BATCH_SIZE) {
    const { upserted } = await syncDrawingsBatch({
      upserts: copies
        .slice(at, at + COPY_BATCH_SIZE)
        .map((drawing) => localDrawingToBackend(drawing.sync!.symbol, drawing)),
      deletes: [],
    });
    for (const row of upserted) revisions.set(row.clientId || row.payload.id, row.revision);
  }
  const saved = copies.map((drawing) => ({
    ...drawing,
    serverRevision: revisions.get(drawing.id),
  }));
  return {
    ...state,
    drawingContextId: layoutId,
    indicators,
    drawings: [
      ...state.drawings.filter((drawing) => drawing.sync?.mode === "global"),
      ...selectDrawingsForSyncContext(saved, {
        symbol: source.symbol,
        layoutId,
        chartId: source.chartId,
      }),
    ],
  };
}
