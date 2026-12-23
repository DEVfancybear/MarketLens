"use client";
import type { ChartHistoryLoadError } from "@/components/chart/chartLoadingPolicy";
import { atom, getDefaultStore, type Getter, type Setter } from "jotai";
import { useAtomValue } from "jotai";
import type {
  Candle,
  CustomIndicatorScript,
  Drawing,
  DrawingTemplate,
  DrawingTool,
  DrawingSyncMode,
  IndicatorConfig,
  Timeframe,
} from "@/types";
import { TF_SECONDS, styleFamily } from "@/types";
import {
  getDrawingToolManifestEntry,
  getDrawingToolPositionSide,
} from "@/types/drawingToolManifest";
import {
  applyDrawingTemplateStyle,
  drawingDefaultStylePatch,
  pickDrawingTemplateStyle,
} from "@/components/chart/drawing/settings/drawingSettingsSchema";
import type { Mt5SymbolInfo } from "@/types/mt5";
import { localStore } from "@/services/storage";
import { createSettingsMutationQueue } from "@/services/api/settingsMutationQueue";
import { patchSettings } from "@/services/api/resources/settingsApi";
import {
  normalizeChartSymbol,
  resolveCurrentChartSymbol,
} from "@/services/chartSettingsPersistence";
import {
  deleteDrawingTemplate,
  listDrawings,
  saveDrawingTemplate,
  syncDrawingsBatch,
  type BackendDrawing,
  type BackendDrawingTemplate,
  type BackendDrawingWrite,
} from "@/services/api/resources/drawingsApi";
import {
  deleteIndicatorPreset,
  saveIndicatorPreset,
  type BackendIndicatorPreset,
} from "@/services/api/resources/indicatorsApi";
import {
  backendPineScriptToLocal,
  deletePineScriptRemote,
  getPineScript,
  savePineScriptRemote,
  updatePineScriptRemote,
  type BackendPineScript,
} from "@/services/api/resources/pineScriptsApi";
import { userFacingErrorMessage } from "@/services/feedback/errorReporter";
import { getDefaultMt5SymbolInfo } from "@/services/mt5/symbolMapping";
import { getMarketSymbol, resolveMarketSymbolId } from "@/services/market-data/symbols";
import { prepareCatalogIndicator } from "@/services/indicatorRuntimeCache";
import { liveIndicatorRuntimeContext } from "@/services/indicatorRuntimePolicy";
import { marketCandleSeriesAtom } from "./marketDataStore";
import { replayClientStore } from "./replayClientStore";
import { uid } from "@/utils/id";
import { DEFAULT_PINE_SOURCE } from "@/services/pineRuntimeTypes";
import {
  indicatorConfigFromDefinition,
  loadIndicatorDefinition,
} from "@/services/indicatorDefinitions";
import type { IndicatorRuntimeDefinition } from "@/services/api/resources/indicatorRuntimeApi";
import { buildOrderPrefillFromPositionDrawing } from "@/components/chart/drawing/tools/positionTradePrefill";
import {
  initializePositionDrawing,
  resolvePositionCreationTimeline,
  type PositionDrawingCreationOptions,
} from "@/components/chart/drawing/tools/positionCreation";
import { resolveCandleBarIntervalSeconds } from "@/components/chart/drawing/coordinates/drawingCoordinates";
import { orderPrefillAtom, setOrderPrefillAtom } from "./tradeStore";
import { mt5SymbolInfoAtom } from "./mt5Store";
import { logAtom } from "./uiStore";
import { backendSessionAtom } from "./authStore";
import {
  decodeDrawingList,
  decodeDrawingTemplateList,
  encodeDrawing,
  encodeDrawingList,
  type DrawingDecodeIssue,
} from "@/components/chart/drawing/persistence/drawingCodec";
import {
  DrawingSyncQueue,
  type DrawingSyncQueueSnapshot,
} from "@/components/chart/drawing/persistence/DrawingSyncQueue";
import { DrawingLoadGuard } from "@/components/chart/drawing/persistence/DrawingLoadGuard";
import { drawingCommandManager } from "@/components/chart/drawing/history/CommandManager";
import { createDrawingRegistryWriter } from "@/components/chart/drawing/persistence/drawingRegistryWriter";
import {
  DEFAULT_ALERT_LINE_DISPLAY,
  decodeAlertLineDisplay,
  type AlertLineDisplay,
} from "@/components/chart/alertLineDisplay";
import {
  rebaseDrawingBatchForLastWriteWins,
  reconcileCachedDrawings,
} from "@/components/chart/drawing/persistence/drawingConflictPolicy";
import { ApiError } from "@/services/api/errors";
import { drawingPersistenceMetrics } from "@/components/chart/drawing/persistence/drawingPersistenceMetrics";
import {
  decodeDrawingToolPreferences,
  EMPTY_DRAWING_TOOL_PREFERENCES,
  pickDrawingToolDefaults,
  resolveDrawingCreationDefaults,
  type DrawingToolPreferences,
  type DrawingMagnetMode,
  type DrawingHideScope,
  hiddenChartLayers,
} from "@/components/chart/drawing/settings/drawingToolPreferences";
import {
  normalizeEmojiRecents,
  pushEmojiRecent,
  type EmojiPickerSelection,
} from "@/types/emojiCatalog";
import {
  CHART_TIME_ZONE_STORAGE_KEY,
  EXCHANGE_TIME_ZONE_ID,
  isSupportedChartTimeZone,
  type ChartTimeZoneId,
} from "@/components/chart/chartTimeNavigation";
import {
  DEFAULT_DRAWING_CHART_ID,
  DEFAULT_DRAWING_LAYOUT_ID,
  DEFAULT_DRAWING_SYNC_MODE,
  DRAWING_SYNC_MODE_VERSION,
  drawingSyncBinding,
  drawingSyncMode,
  mergeDrawingSyncRegistry,
  resolveDrawingSyncModeSetting,
  selectDrawingsForSyncContext,
  type DrawingSyncContext,
} from "@/components/chart/drawing/persistence/drawingSyncScope";
import {
  bindIndicatorToChart,
  mergeIndicatorLayoutRegistry,
  scopeLegacyIndicatorsToChart,
  selectIndicatorsForChart,
  type IndicatorChartContext,
} from "@/components/chart/indicators/indicatorChartScope";
import { migrateIndicatorListStyleDefaults } from "@/components/chart/indicators/indicatorStyleMigration";
import {
  moveChartPane,
  moveIndicatorToPane,
  restoreChartPanes,
  setChartPaneCollapsed,
  type PaneMoveDirection,
  type PaneMoveTarget,
} from "@/components/chart/indicators/indicatorPaneLayout";
import {
  applyDrawingBatchUpdates,
  type DrawingPatchUpdate,
} from "./drawingBatchUpdate";

export type { DrawingPatchUpdate } from "./drawingBatchUpdate";

// The backend MT5 catalog selects the first symbol after /api/v1/mt5/symbols loads.
const DEFAULT_SYMBOL = "";
const DEFAULT_TF: Timeframe = "15m";
const chartSettingsSync = createSettingsMutationQueue("chart");

function drawingsKey(symbol: string) {
  return `drawings:${symbol}`;
}

function isPositionDrawing(drawing: Drawing | null | undefined): drawing is Drawing {
  return !!drawing && getDrawingToolPositionSide(drawing.tool) !== undefined;
}

function touchesPositionTradePlan(patch: Partial<Drawing>) {
  return (
    patch.points !== undefined ||
    patch.riskValue !== undefined ||
    patch.riskUnit !== undefined
  );
}

function syncPositionDrawingPrefill(
  get: AtomGet,
  set: AtomSet,
  id: string,
  patch: Partial<Drawing>,
  drawing: Drawing | null | undefined,
) {
  if (!isPositionDrawing(drawing) || !touchesPositionTradePlan(patch)) return;
  // The ticket is priced from the active chart's market, not this step's chart.
  if (get(editedChartAtom)) return;

  const activePrefill = get(orderPrefillAtom);
  const isSelected = get(selectedDrawingIdAtom) === id;
  const isActiveTicketSource =
    activePrefill?.source === "position-drawing" &&
    activePrefill.drawingId === id;
  if (!isSelected && !isActiveTicketSource) return;

  const symbol = get(symbolAtom);
  const prefill = buildOrderPrefillFromPositionDrawing(
    drawing,
    latestMarketPrice(get(candlesAtom)),
    {
      symbolInfo: positionLotSymbolInfo(
        symbol,
        get(mt5SymbolInfoAtom)[symbol],
      ),
    },
  );
  if (prefill) set(setOrderPrefillAtom, prefill);
}

function latestMarketPrice(candles: Candle[]) {
  return candles[candles.length - 1]?.close ?? null;
}

function positionLotSymbolInfo(
  symbol: string,
  bridgeInfo: Mt5SymbolInfo | undefined,
): Mt5SymbolInfo {
  if (bridgeInfo) return bridgeInfo;
  const fallback = getDefaultMt5SymbolInfo(symbol);
  const marketTickSize = getMarketSymbol(symbol)?.tickSize;
  return marketTickSize ? { ...fallback, tickSize: marketTickSize } : fallback;
}

// Style templates are GLOBAL (not per-symbol) — a trendline preset applies on
// any chart, mirroring TradingView's template list.
const TEMPLATES_KEY = "drawingTemplates";
const PINE_SCRIPTS_KEY = "pineScripts";
const DRAWING_TOOL_PREFERENCES_KEY = "drawingToolPreferences";
const ALERT_LINE_DISPLAY_KEY = "alertLineDisplay";
const DRAWING_SYNC_MODE_KEY = "drawingSyncMode";
const DRAWING_SYNC_MODE_VERSION_KEY = "drawingSyncModeVersion";
const CURRENT_SYMBOL_KEY = "currentChartSymbol";
const CURRENT_SYMBOL_PENDING_KEY = "currentChartSymbolPending";

type AtomGet = Getter;
type AtomSet = Setter;

function apiMessage(error: unknown): string {
  return userFacingErrorMessage(error, "unknown error");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeChartTimeZone(value: unknown): ChartTimeZoneId {
  return typeof value === "string" && isSupportedChartTimeZone(value)
    ? value
    : EXCHANGE_TIME_ZONE_ID;
}

function readStoredChartTimeZone(): ChartTimeZoneId {
  if (typeof window === "undefined") return EXCHANGE_TIME_ZONE_ID;
  const raw = window.localStorage.getItem(CHART_TIME_ZONE_STORAGE_KEY);
  if (!raw) return EXCHANGE_TIME_ZONE_ID;
  try {
    return normalizeChartTimeZone(JSON.parse(raw));
  } catch {
    // Migrate the legacy value, which was stored as an unquoted raw string.
    return normalizeChartTimeZone(raw);
  }
}

function queueChartSettings(
  get: AtomGet,
  set: AtomSet,
  patch: Record<string, unknown>,
): void {
  if (!get(backendSessionAtom)) return;
  chartSettingsSync.enqueue(patch, (error) => {
    set(logAtom, "error", `Chart settings sync failed: ${apiMessage(error)}`);
  });
}

/** Saved layout id -> the watchlist last open in it (account chart settings). */
export const layoutWatchlistsAtom = atom<Readonly<Record<string, string>>>({});

function decodeLayoutWatchlists(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, string] =>
      typeof entry[1] === "string" && entry[1] !== ""),
  );
}

export const saveLayoutWatchlistsAtom = atom(
  null,
  (get, set, layoutWatchlists: Record<string, string>) => {
    set(layoutWatchlistsAtom, layoutWatchlists);
    queueChartSettings(get, set, { layoutWatchlists });
  },
);

export const persistChartWorkspaceLayoutAtom = atom(
  null,
  (get, set, workspaceLayout: unknown) => {
    queueChartSettings(get, set, { workspaceLayout });
  },
);

function commitDrawingToolPreferences(
  get: AtomGet,
  set: AtomSet,
  preferences: DrawingToolPreferences,
): void {
  set(drawingToolPreferencesAtom, preferences);
  localStore.set(DRAWING_TOOL_PREFERENCES_KEY, preferences);
  queueChartSettings(get, set, { drawingToolPreferences: preferences });
}

function syncContext(get: AtomGet, symbol = get(symbolAtom)): DrawingSyncContext {
  return {
    symbol,
    layoutId: get(drawingLayoutIdAtom),
    chartId: get(drawingChartIdAtom),
  };
}

/**
 * The chart an undo/redo step writes to while another chart is active; null
 * for the active chart. Set only for the duration of that step.
 */
const editedChartAtom = atom<DrawingSyncContext | null>(null);

/** Drawings of the chart being edited: the active one, or an undo step's own. */
export function editedDrawings(get: AtomGet): Drawing[] {
  const chart = get(editedChartAtom);
  return chart ? getCachedDrawingsForContext(chart) : get(drawingsAtom);
}

const editedSymbol = (get: AtomGet) => get(editedChartAtom)?.symbol ?? get(symbolAtom);

function commitDrawings(get: AtomGet, set: AtomSet, drawings: Drawing[]): void {
  const chart = get(editedChartAtom);
  if (!chart) {
    set(drawingsAtom, drawings);
    persistLocalDrawings(get, get(symbolAtom), drawings);
    return;
  }
  drawingWriter.write(drawingsKey(chart.symbol), drawings, chart);
  const active = syncContext(get);
  // A synced drawing may be on the active chart too. The new list also tells
  // the read-only panes to repaint.
  set(drawingsAtom, chart.symbol === active.symbol
    ? getCachedDrawingsForContext(active)
    : [...get(drawingsAtom)]);
}

drawingCommandManager.bindHost({
  read: () => syncContext(getDefaultStore().get),
  runIn: (context, action) => {
    const store = getDefaultStore();
    const active = syncContext(store.get);
    if (
      context.symbol === active.symbol &&
      context.layoutId === active.layoutId &&
      context.chartId === active.chartId
    ) {
      action();
      return;
    }
    store.set(editedChartAtom, context);
    try {
      action();
    } finally {
      store.set(editedChartAtom, null);
    }
  },
});

function indicatorContext(get: AtomGet): IndicatorChartContext {
  return {
    layoutId: get(drawingLayoutIdAtom),
    chartId: get(drawingChartIdAtom),
  };
}

/** Symbols whose drawings this browser has cached. */
export function listCachedDrawingSymbols(): string[] {
  if (typeof window === "undefined") return [];
  return Object.keys(window.localStorage)
    .filter((key) => key.startsWith("drawings:"))
    .map((key) => key.slice("drawings:".length));
}

function readDrawingRegistry(symbol: string): Drawing[] {
  return decodeDrawingList(localStore.get<unknown>(drawingsKey(symbol), [])).drawings;
}

export function getCachedDrawingsForContext(
  context: DrawingSyncContext,
): Drawing[] {
  return selectDrawingsForSyncContext(readDrawingRegistry(context.symbol), context);
}

function persistDrawingRegistry(symbol: string, registry: Drawing[]) {
  localStore.set(drawingsKey(symbol), encodeDrawingList(registry));
}

const drawingWriter = createDrawingRegistryWriter();

function persistLocalDrawings(get: AtomGet, symbol: string, drawings: Drawing[]) {
  drawingWriter.write(drawingsKey(symbol), drawings, syncContext(get, symbol));
}

function quarantineKey(symbol: string) {
  return `drawingQuarantine:${symbol}`;
}

function decodeDrawingsAtBoundary(
  symbol: string,
  value: unknown,
  source: "local" | "backend" | "layout",
): Drawing[] {
  const decoded = decodeDrawingList(value);
  if (decoded.quarantined.length > 0) {
    drawingPersistenceMetrics.add("decodeFailures", decoded.quarantined.length);
    drawingPersistenceMetrics.add("quarantined", decoded.quarantined.length);
    localStore.set(quarantineKey(symbol), decoded.quarantined);
    for (const { issue } of decoded.quarantined) {
      // Metadata only: never log user coordinates, text, or styles.
      console.warn("[drawing-decode]", {
        source,
        symbol,
        code: issue.code,
        tool: issue.tool,
        schemaVersion: issue.schemaVersion,
      } satisfies { source: string; symbol: string } & Partial<DrawingDecodeIssue>);
    }
  }
  drawingPersistenceMetrics.add("migrated", decoded.migrated);
  if (decoded.migrated > 0) persistDrawingRegistry(symbol, decoded.drawings);
  return decoded.drawings;
}

function clearLocalChartWorkspace() {
  drawingWriter.clear();
  localStore.remove("indicators");
  localStore.remove(PINE_SCRIPTS_KEY);
  localStore.remove(TEMPLATES_KEY);
  localStore.remove(DRAWING_SYNC_MODE_KEY);
  localStore.remove(DRAWING_SYNC_MODE_VERSION_KEY);
  localStore.remove(DRAWING_TOOL_PREFERENCES_KEY);
  localStore.remove(ALERT_LINE_DISPLAY_KEY);
  localStore.remove(CHART_TIME_ZONE_STORAGE_KEY);
  localStore.remove(CURRENT_SYMBOL_KEY);
  localStore.remove(CURRENT_SYMBOL_PENDING_KEY);
  if (typeof window === "undefined") return;
  for (const key of Object.keys(window.localStorage)) {
    if (key.startsWith("drawings:")) {
      window.localStorage.removeItem(key);
    }
  }
}

export function backendDrawingToLocal(row: BackendDrawing): unknown {
  return {
    ...row.payload,
    id: row.clientId || row.payload.id || row.id,
    tool: row.payload.tool || (row.toolType as DrawingTool),
    locked: row.locked,
    visible: !row.hidden,
    serverRevision: row.revision,
    clientRevision: row.clientRevision ?? row.payload.clientRevision ?? 0,
  };
}

export function localDrawingToBackend(symbol: string, drawing: Drawing): BackendDrawingWrite {
  return {
    symbol,
    toolType: drawing.tool,
    payload: encodeDrawing(drawing),
    locked: drawing.locked === true,
    hidden: drawing.visible === false,
    clientId: drawing.id,
    clientRevision: drawing.clientRevision ?? 0,
    expectedRevision: drawing.serverRevision,
  };
}

function backendTemplateToLocal(row: BackendDrawingTemplate): DrawingTemplate {
  return {
    ...row.style,
    id: row.id,
    name: row.name,
    family: row.family,
    color: row.style.color || "#2962ff",
  };
}

function localTemplateToBackend(
  template: DrawingTemplate,
): { name: string; family: DrawingTemplate["family"]; style: Partial<DrawingTemplate> } {
  const { id: _id, name, family, ...style } = template;
  return { name, family, style };
}

export function backendIndicatorToLocal(row: BackendIndicatorPreset): IndicatorConfig {
  return {
    ...row.config,
    id: row.clientId || row.config.id || row.id,
    type: (row.config.type || row.indicatorType) as IndicatorConfig["type"],
    visible: row.visible,
  };
}

function commitPineScripts(set: AtomSet, scripts: CustomIndicatorScript[]) {
  set(pineScriptsAtom, scripts);
  localStore.set(PINE_SCRIPTS_KEY, scripts);
}

function upsertPineScriptLocal(
  get: AtomGet,
  set: AtomSet,
  script: CustomIndicatorScript,
) {
  const current = get(pineScriptsAtom);
  const next = current.some((item) => item.id === script.id)
    ? current.map((item) => (item.id === script.id ? script : item))
    : [script, ...current];
  commitPineScripts(set, next);
}

async function fetchFullPineScript(
  get: AtomGet,
  set: AtomSet,
  id: string,
): Promise<CustomIndicatorScript | null> {
  const current = get(pineScriptsAtom).find((item) => item.id === id);
  if (current?.sourceCode) return current;
  if (!get(backendSessionAtom)) return current ?? null;
  try {
    const row = await getPineScript(id);
    const script = backendPineScriptToLocal(row);
    upsertPineScriptLocal(get, set, script);
    return script;
  } catch (error) {
    set(logAtom, "error", `Pine script load failed: ${apiMessage(error)}`);
    return current ?? null;
  }
}

async function syncPineScriptSave(
  get: AtomGet,
  set: AtomSet,
  script: CustomIndicatorScript,
) {
  if (!get(backendSessionAtom)) return;
  try {
    const saved = backendPineScriptToLocal(await savePineScriptRemote(script));
    upsertPineScriptLocal(get, set, saved);
  } catch (error) {
    set(logAtom, "error", `Pine script sync failed: ${apiMessage(error)}`);
  }
}

const DRAWING_OUTBOX_KEY = "drawingSyncOutbox:v2";
/** Before v2 a sign-out/anonymous reset queued deletes of every open drawing here. */
const LEGACY_DRAWING_OUTBOX_KEY = "drawingSyncOutbox:v1";
const drawingLoadGuard = new DrawingLoadGuard();
let drawingQueueContext: { get: AtomGet; set: AtomSet } | null = null;
let drawingOutboxHydrated = false;

/**
 * Records the saved revisions on the active chart and in the cache of every
 * symbol sent: the user may have moved to another chart while the save ran.
 */
function acknowledgeDrawingBatch(rows: BackendDrawing[], symbols: ReadonlySet<string>) {
  const context = drawingQueueContext;
  if (!context || rows.length === 0) return;
  const revisions = new Map(
    rows.map((row) => [row.clientId || row.payload.id, row.revision]),
  );
  const acknowledge = (drawings: Drawing[]): Drawing[] | null => {
    let changed = false;
    const next = drawings.map((drawing) => {
      const revision = revisions.get(drawing.id);
      if (revision === undefined || drawing.serverRevision === revision) return drawing;
      changed = true;
      return { ...drawing, serverRevision: revision };
    });
    return changed ? next : null;
  };
  const active = acknowledge(context.get(drawingsAtom));
  if (active) context.set(drawingsAtom, active);
  for (const symbol of symbols) {
    const registry = acknowledge(readDrawingRegistry(symbol));
    if (registry) persistDrawingRegistry(symbol, registry);
  }
}

async function syncDrawingBatchWithConflictResolution(
  request: Parameters<typeof syncDrawingsBatch>[0],
) {
  try {
    return await syncDrawingsBatch(request);
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 409) throw error;
    const symbols = new Set<string>();
    request.upserts.forEach((item) => symbols.add(item.symbol));
    request.deletes.forEach((item) => item.symbol && symbols.add(item.symbol));
    const remote = (
      await Promise.all([...symbols].map((symbol) => listDrawings(symbol)))
    ).flat();
    console.warn("[drawing-conflict]", {
      policy: "last-write-wins",
      objects: request.upserts.length + request.deletes.length,
    });
    drawingPersistenceMetrics.add("conflicts");
    return syncDrawingsBatch(rebaseDrawingBatchForLastWriteWins(request, remote));
  }
}

const drawingSyncQueue = new DrawingSyncQueue({
  send: syncDrawingBatchWithConflictResolution,
  canSend: () => !!drawingQueueContext?.get(backendSessionAtom),
  persist: (snapshot) => localStore.set(DRAWING_OUTBOX_KEY, snapshot),
  onSuccess: (response, request) => acknowledgeDrawingBatch(
    response.upserted,
    new Set(request.upserts.map((item) => item.symbol)),
  ),
  onError: (error, retryAttempt) => {
    drawingPersistenceMetrics.add("retries");
    drawingQueueContext?.set(
      logAtom,
      "error",
      `Drawing sync failed (retry ${retryAttempt}): ${apiMessage(error)}`,
    );
  },
});

function ensureDrawingOutboxHydrated() {
  if (drawingOutboxHydrated) return;
  drawingOutboxHydrated = true;
  const legacy = localStore.get<DrawingSyncQueueSnapshot | null>(
    LEGACY_DRAWING_OUTBOX_KEY,
    null,
  );
  if (legacy) {
    // Its deletes cannot be told apart from the ones a reset queued: keep
    // only the edits.
    localStore.remove(LEGACY_DRAWING_OUTBOX_KEY);
    drawingSyncQueue.hydrate({ ...legacy, deletes: [] });
  }
  drawingSyncQueue.hydrate(
    localStore.get<DrawingSyncQueueSnapshot | null>(DRAWING_OUTBOX_KEY, null),
  );
}

if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => {
    void chartSettingsSync.flush();
    ensureDrawingOutboxHydrated();
    drawingSyncQueue.preserveAndCancel();
  });
}

const pendingIndicatorUpserts = new Map<string, IndicatorConfig>();
const pendingIndicatorDeletes = new Set<string>();
let indicatorSyncTimer: ReturnType<typeof setTimeout> | null = null;
/** The debounced send, so a sign-out can run it before the session ends. */
let sendIndicatorSync: (() => void) | null = null;
/** Batches run one after another, so the last edit is the one kept. */
let indicatorWrites: Promise<void> = Promise.resolve();
/** Bumped when the queue is dropped: a failed older batch must not refill it. */
let indicatorSyncGeneration = 0;
let indicatorSyncFailures = 0;
const INDICATOR_SYNC_DELAY_MS = 600;
const INDICATOR_SYNC_MAX_RETRY_MS = 60_000;

function dropPendingIndicatorSync() {
  indicatorSyncGeneration += 1;
  indicatorSyncFailures = 0;
  pendingIndicatorUpserts.clear();
  pendingIndicatorDeletes.clear();
  sendIndicatorSync = null;
  if (indicatorSyncTimer) clearTimeout(indicatorSyncTimer);
  indicatorSyncTimer = null;
}

type UnlistedDrawingEdits = Map<string, "upsert" | "delete">;
/**
 * Per list request in flight: edits its answer may not include yet, by drawing
 * id. Charts of several symbols load at once, so each request keeps its own.
 */
const unlistedDrawingEdits = new Set<UnlistedDrawingEdits>();

function trackUnlistedDrawingEdits(): UnlistedDrawingEdits {
  const { upserts, deletes } = drawingSyncQueue.snapshot();
  const edits: UnlistedDrawingEdits = new Map([
    ...upserts.map((item) => [item.clientId || item.payload.id, "upsert"] as const),
    ...deletes.map((item) => [item.clientId || item.id || "", "delete"] as const),
  ]);
  unlistedDrawingEdits.add(edits);
  return edits;
}

function noteUnlistedDrawingEdit(id: string, kind: "upsert" | "delete"): void {
  for (const edits of unlistedDrawingEdits) edits.set(id, kind);
}

function queueDrawingUpsert(get: AtomGet, set: AtomSet, symbol: string, drawing: Drawing) {
  drawingQueueContext = { get, set };
  ensureDrawingOutboxHydrated();
  const write = localDrawingToBackend(symbol, drawing);
  drawingSyncQueue.enqueueUpsert(write);
  noteUnlistedDrawingEdit(drawing.id, "upsert");
}

function queueDrawingDelete(get: AtomGet, set: AtomSet, symbol: string, drawing: Drawing) {
  drawingQueueContext = { get, set };
  ensureDrawingOutboxHydrated();
  drawingSyncQueue.enqueueDelete({
    clientId: drawing.id,
    symbol,
    expectedRevision: drawing.serverRevision,
  });
  noteUnlistedDrawingEdit(drawing.id, "delete");
}

function scheduleIndicatorSync(get: AtomGet, set: AtomSet, delayMs = INDICATOR_SYNC_DELAY_MS) {
  if (!get(backendSessionAtom)) return;
  if (indicatorSyncTimer) clearTimeout(indicatorSyncTimer);
  const send = () => {
    indicatorSyncTimer = null;
    sendIndicatorSync = null;
    const upserts = [...pendingIndicatorUpserts.values()];
    const deletes = [...pendingIndicatorDeletes.values()];
    if (!upserts.length && !deletes.length) return;
    pendingIndicatorUpserts.clear();
    pendingIndicatorDeletes.clear();
    const generation = indicatorSyncGeneration;
    const positions = new Map(
      get(indicatorsAtom).map((indicator, index) => [indicator.id, index]),
    );
    indicatorWrites = indicatorWrites.then(async () => {
      // One refused write must not hold back the others.
      let failure: unknown;
      const isCurrent = () => generation === indicatorSyncGeneration;
      const queuedAgain = (id: string) =>
        pendingIndicatorUpserts.has(id) || pendingIndicatorDeletes.has(id);
      for (const id of deletes) {
        if (!isCurrent()) return;
        try {
          await deleteIndicatorPreset(id);
        } catch (error) {
          // 404: already gone (deleted on another device, or before its first save).
          if (error instanceof ApiError && error.status === 404) continue;
          failure = error;
          if (isCurrent() && !queuedAgain(id)) pendingIndicatorDeletes.add(id);
        }
      }
      for (const indicator of upserts) {
        if (!isCurrent()) return;
        try {
          await saveIndicatorPreset(indicator, positions.get(indicator.id) ?? 0);
        } catch (error) {
          failure = error;
          if (isCurrent() && !queuedAgain(indicator.id)) {
            pendingIndicatorUpserts.set(indicator.id, indicator);
          }
        }
      }
      if (!isCurrent()) return;
      if (failure === undefined) {
        indicatorSyncFailures = 0;
        return;
      }
      indicatorSyncFailures += 1;
      set(logAtom, "error", `Indicator sync failed: ${apiMessage(failure)}`);
      if (indicatorSyncTimer) return;
      scheduleIndicatorSync(get, set, Math.min(
        INDICATOR_SYNC_MAX_RETRY_MS,
        INDICATOR_SYNC_DELAY_MS * 2 ** Math.min(indicatorSyncFailures + 1, 10),
      ));
    });
  };
  sendIndicatorSync = send;
  indicatorSyncTimer = setTimeout(send, delayMs);
}

function queueIndicatorUpsert(get: AtomGet, set: AtomSet, indicator: IndicatorConfig) {
  if (!get(backendSessionAtom)) return;
  pendingIndicatorDeletes.delete(indicator.id);
  pendingIndicatorUpserts.set(indicator.id, indicator);
  scheduleIndicatorSync(get, set);
}

function queueIndicatorDelete(get: AtomGet, set: AtomSet, id: string) {
  if (!get(backendSessionAtom)) return;
  pendingIndicatorUpserts.delete(id);
  pendingIndicatorDeletes.add(id);
  scheduleIndicatorSync(get, set);
}

/**
 * Loaded indicators get the built-in style-default migration; migrated ones are
 * saved again so other devices and layouts read the new values.
 */
function migrateLoadedIndicators(
  get: AtomGet,
  set: AtomSet,
  loaded: readonly IndicatorConfig[],
): IndicatorConfig[] {
  const { indicators, changed } = migrateIndicatorListStyleDefaults(loaded);
  for (const indicator of changed) queueIndicatorUpsert(get, set, indicator);
  return indicators;
}

function commitIndicators(get: AtomGet, set: AtomSet, indicators: IndicatorConfig[]) {
  set(indicatorsAtom, indicators);
  localStore.set("indicators", indicators);
  if (!get(backendSessionAtom)) return;
  indicators.forEach((indicator) => queueIndicatorUpsert(get, set, indicator));
}

// ---------------------------------------------------------------------------
// Primitive atoms (one per state field)
// ---------------------------------------------------------------------------

export const symbolAtom = atom<string>(DEFAULT_SYMBOL);
export const timeframeAtom = atom<Timeframe>(DEFAULT_TF);
export const chartTimeZoneAtom = atom<ChartTimeZoneId>(EXCHANGE_TIME_ZONE_ID);
/** "Exchange" zone published by the backend time-navigation catalog. */
export const exchangeTimeZoneAtom = atom<string | undefined>(undefined);

function browserTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

function validIntlTimeZone(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format(0);
    return value;
  } catch {
    return undefined;
  }
}

/**
 * Resolved IANA zone used by chart labels and every notification channel.
 * Derived, so no writer can leave it behind the chart: it used to be reset to
 * "UTC" for "Exchange" while the chart itself fell back to the browser zone,
 * and alert popups/logs then showed UTC next to a UTC+7 chart.
 */
export const resolvedChartTimeZoneAtom = atom<string>((get) => {
  const id = get(chartTimeZoneAtom);
  if (id !== EXCHANGE_TIME_ZONE_ID) return validIntlTimeZone(id) ?? "UTC";
  return (
    validIntlTimeZone(get(exchangeTimeZoneAtom)) ??
    validIntlTimeZone(browserTimeZone()) ??
    "UTC"
  );
});
export const candlesAtom = atom<Candle[]>([]);
export const loadingAtom = atom<boolean>(false);
/** The active chart's failed history load (`useMarketData`); null once candles load. */
export const historyLoadErrorAtom = atom<ChartHistoryLoadError | null>(null);
export const drawingsAtom = atom<Drawing[]>([]);
export const drawingLayoutIdAtom = atom<string>(DEFAULT_DRAWING_LAYOUT_ID);
export const drawingChartIdAtom = atom<string>(DEFAULT_DRAWING_CHART_ID);
export const newDrawingSyncModeAtom = atom<DrawingSyncMode>(DEFAULT_DRAWING_SYNC_MODE);
export const drawingTemplatesAtom = atom<DrawingTemplate[]>([]);
export const indicatorsAtom = atom<IndicatorConfig[]>([]);
export const pineScriptsAtom = atom<CustomIndicatorScript[]>([]);
export const pineEditorScriptIdAtom = atom<string | null>(null);
export const pineEditorTitleAtom = atom<string>("Untitled script");
export const pineEditorSourceAtom = atom<string>(DEFAULT_PINE_SOURCE);
export const activeToolAtom = atom<DrawingTool>("crosshair");
export const drawColorAtom = atom<string>("#2962ff");
export const drawingToolPreferencesAtom = atom<DrawingToolPreferences>(
  EMPTY_DRAWING_TOOL_PREFERENCES,
);
/** Alert line "Alert lines" / "Change alerts color…" choices (see alertLineDisplay.ts). */
export const alertLineDisplayAtom = atom<AlertLineDisplay>(DEFAULT_ALERT_LINE_DISPLAY);
export const keepDrawingModeAtom = atom((get) =>
  get(drawingToolPreferencesAtom).keepDrawing,
);
/** Toolbar Hide button: chart layers currently hidden (drawings / indicators / positions). */
export const hiddenChartLayersAtom = atom((get) =>
  hiddenChartLayers(get(drawingToolPreferencesAtom)),
);
export const selectedDrawingIdAtom = atom<string | null>(null);
export const selectedDrawingIdsAtom = atom<Set<string>>(new Set<string>());
export const editingIndicatorIdAtom = atom<string | null>(null);
function crosshairValuesEqual(
  a: { time: number; candle: Candle | null } | null,
  b: { time: number; candle: Candle | null } | null,
): boolean {
  if (a === b) return true;
  if (!a || !b || a.time !== b.time) return false;
  if (a.candle === b.candle) return true;
  if (!a.candle || !b.candle) return false;
  return a.candle.time === b.candle.time &&
    a.candle.open === b.candle.open &&
    a.candle.high === b.candle.high &&
    a.candle.low === b.candle.low &&
    a.candle.close === b.candle.close &&
    a.candle.volume === b.candle.volume;
}

export const crosshairAtom = atom<{
  time: number;
  candle: Candle | null;
} | null>(null);
/** Active-pane projection of the account-wide indicator preset registry. */
export const activeIndicatorsAtom = atom((get) =>
  selectIndicatorsForChart(get(indicatorsAtom), indicatorContext(get)),
);

export const setDrawingLayoutContextAtom = atom(
  null,
  (_get, set, context: { layoutId: string; chartId?: string }) => {
    const layoutId = context.layoutId || DEFAULT_DRAWING_LAYOUT_ID;
    const chartId = context.chartId || DEFAULT_DRAWING_CHART_ID;
    const symbol = _get(symbolAtom);
    const registry = mergeDrawingSyncRegistry(
      readDrawingRegistry(symbol),
      _get(drawingsAtom),
      syncContext(_get, symbol),
    );
    set(drawingLayoutIdAtom, layoutId);
    set(drawingChartIdAtom, chartId);
    set(
      drawingsAtom,
      selectDrawingsForSyncContext(registry, { symbol, layoutId, chartId }),
    );
    set(selectedDrawingIdAtom, null);
    set(selectedDrawingIdsAtom, new Set());
    drawingCommandManager.refresh();
    if (symbol && _get(backendSessionAtom)) {
      void set(loadDrawingsForSymbolAtom, symbol);
    }
  },
);

export const setNewDrawingSyncModeAtom = atom(
  null,
  (_get, set, mode: DrawingSyncMode) => {
    set(newDrawingSyncModeAtom, mode);
    localStore.set(DRAWING_SYNC_MODE_KEY, mode);
    localStore.set(DRAWING_SYNC_MODE_VERSION_KEY, DRAWING_SYNC_MODE_VERSION);
    queueChartSettings(_get, set, {
      drawingSyncMode: mode,
      drawingSyncModeVersion: DRAWING_SYNC_MODE_VERSION,
    });
  },
);

/**
 * Reads a symbol's drawings from the server into the cache, and onto the active
 * chart when it shows that symbol. The other charts paint from the cache.
 */
export const loadDrawingsForSymbolAtom = atom(
  null,
  async (_get, set, symbol: string) => {
    if (!symbol || !_get(backendSessionAtom)) return;
    const loadToken = drawingLoadGuard.begin(symbol);
    drawingQueueContext = { get: _get, set };
    ensureDrawingOutboxHydrated();
    const unlisted = trackUnlistedDrawingEdits();
    try {
      const rows = await listDrawings(symbol);
      if (!drawingLoadGuard.isCurrent(loadToken)) return;
      // Read after the wait: the user may have drawn or deleted meanwhile.
      const local = decodeDrawingsAtBoundary(
        symbol,
        localStore.get<unknown>(drawingsKey(symbol), []),
        "local",
      );
      const remote = decodeDrawingsAtBoundary(
        symbol,
        rows.map(backendDrawingToLocal),
        "backend",
      );
      // The cache may be older than the server (other tabs/devices): never
      // re-create a drawing deleted elsewhere or overwrite a newer server copy.
      const { registry, uploads } = reconcileCachedDrawings(local, remote, unlisted);
      for (const drawing of uploads) queueDrawingUpsert(_get, set, symbol, drawing);
      persistDrawingRegistry(symbol, registry);
      // A new list also tells the read-only charts to repaint from the cache.
      set(drawingsAtom, symbol === _get(symbolAtom)
        ? selectDrawingsForSyncContext(registry, syncContext(_get, symbol))
        : [..._get(drawingsAtom)]);
    } catch (error) {
      set(logAtom, "warn", `Drawings loaded from local cache: ${apiMessage(error)}`);
    } finally {
      unlistedDrawingEdits.delete(unlisted);
      drawingSyncQueue.resume();
    }
  },
);

export const loadActiveSymbolDrawingsAtom = atom(null, (_get, set) => {
  const symbol = _get(symbolAtom);
  if (symbol) void set(loadDrawingsForSymbolAtom, symbol);
});

export const applyRemoteDrawingTemplatesAtom = atom(
  null,
  (_get, set, rows: BackendDrawingTemplate[]) => {
    const templates = decodeDrawingTemplateList(rows.map(backendTemplateToLocal));
    set(drawingTemplatesAtom, templates);
    localStore.set(TEMPLATES_KEY, templates);
  },
);

export const applyRemoteIndicatorsAtom = atom(
  null,
  (_get, set, rows: BackendIndicatorPreset[]) => {
    dropPendingIndicatorSync();
    const indicators = migrateLoadedIndicators(_get, set, scopeLegacyIndicatorsToChart(
      rows.map(backendIndicatorToLocal),
      indicatorContext(_get),
    ));
    set(indicatorsAtom, indicators);
    localStore.set("indicators", indicators);
  },
);

export const applyRemoteChartSettingsAtom = atom(
  null,
  (_get, set, payload: unknown) => {
    chartSettingsSync.cancelPending();
    const settings = isRecord(payload) ? payload : {};
    const remoteSymbol = normalizeChartSymbol(settings.symbol) || "EURUSD";
    const localSymbol = normalizeChartSymbol(
      localStore.get<unknown>(CURRENT_SYMBOL_KEY, ""),
    );
    const symbolWritePending = localStore.get<boolean>(
      CURRENT_SYMBOL_PENDING_KEY,
      false,
    );
    const symbol = resolveCurrentChartSymbol({
      remote: remoteSymbol,
      local: localSymbol,
      localWritePending: symbolWritePending,
    });
    const timeZone = normalizeChartTimeZone(settings.timeZone);
    const drawingToolPreferences = decodeDrawingToolPreferences(
      settings.drawingToolPreferences,
    );
    const alertLineDisplay = decodeAlertLineDisplay(settings.alertLineDisplay);
    const {
      mode: drawingSyncMode,
      needsMigration: drawingSyncModeNeedsMigration,
    } = resolveDrawingSyncModeSetting(
      settings.drawingSyncMode,
      settings.drawingSyncModeVersion,
    );

    if (symbol !== _get(symbolAtom)) {
      set(symbolAtom, symbol);
      set(candlesAtom, []);
      set(loadingAtom, true);
      const registry = decodeDrawingsAtBoundary(
        symbol,
        localStore.get<unknown>(drawingsKey(symbol), []),
        "local",
      );
      set(
        drawingsAtom,
        selectDrawingsForSyncContext(registry, syncContext(_get, symbol)),
      );
      void set(loadDrawingsForSymbolAtom, symbol);
      set(selectedDrawingIdAtom, null);
      set(selectedDrawingIdsAtom, new Set());
    }
    set(chartTimeZoneAtom, timeZone);
    set(drawingToolPreferencesAtom, drawingToolPreferences);
    set(alertLineDisplayAtom, alertLineDisplay);
    set(layoutWatchlistsAtom, decodeLayoutWatchlists(settings.layoutWatchlists));
    set(newDrawingSyncModeAtom, drawingSyncMode);
    localStore.set(CURRENT_SYMBOL_KEY, symbol);
    localStore.set(CHART_TIME_ZONE_STORAGE_KEY, timeZone);
    localStore.set(DRAWING_TOOL_PREFERENCES_KEY, drawingToolPreferences);
    localStore.set(ALERT_LINE_DISPLAY_KEY, alertLineDisplay);
    localStore.set(DRAWING_SYNC_MODE_KEY, drawingSyncMode);
    localStore.set(DRAWING_SYNC_MODE_VERSION_KEY, DRAWING_SYNC_MODE_VERSION);
    if (drawingSyncModeNeedsMigration) {
      queueChartSettings(_get, set, {
        drawingSyncMode,
        drawingSyncModeVersion: DRAWING_SYNC_MODE_VERSION,
      });
    }
    if (symbolWritePending && symbol === remoteSymbol) {
      localStore.remove(CURRENT_SYMBOL_PENDING_KEY);
    } else if (symbolWritePending) {
      queueChartSettings(_get, set, { symbol });
    }
  },
);

// Applies the opaque chart slice stored inside a Phase 12 layout. Drawings are
// a view restore: the backend copy of the layout's scope owns them. Indicators
// are written to the backend, because the next page load reads them from there
// and not from the layout.
export const applySavedChartLayoutAtom = atom(
  null,
  (
    get,
    set,
    snapshot: {
      symbol?: string;
      timeframe?: Timeframe;
      drawings: Drawing[];
      indicators: IndicatorConfig[];
      persistSymbol?: boolean;
    },
  ) => {
    const symbol = normalizeChartSymbol(snapshot.symbol) || get(symbolAtom);
    const timeframe = snapshot.timeframe ?? get(timeframeAtom);
    const symbolChanged = symbol !== get(symbolAtom);
    const marketChanged = symbolChanged || timeframe !== get(timeframeAtom);
    set(symbolAtom, symbol);
    if (snapshot.persistSymbol !== false) {
      localStore.set(CURRENT_SYMBOL_KEY, symbol);
      if (get(backendSessionAtom)) {
        localStore.set(CURRENT_SYMBOL_PENDING_KEY, true);
      }
      queueChartSettings(get, set, { symbol });
    }
    set(timeframeAtom, timeframe);
    const context = syncContext(get, symbol);
    // Drawings are saved as they are made, so the layout's copy may be older
    // than the stored ones: it only fills in until the server list arrives. A
    // copy without a server revision would be uploaded as new and bring back
    // a drawing deleted since.
    const snapshotDrawings = decodeDrawingsAtBoundary(
      symbol,
      snapshot.drawings ?? [],
      "layout",
    ).filter((drawing) => !get(backendSessionAtom) || (drawing.serverRevision ?? 0) > 0);
    const byId = new Map(snapshotDrawings.map((drawing) => [drawing.id, drawing]));
    for (const drawing of readDrawingRegistry(symbol)) byId.set(drawing.id, drawing);
    const drawings = selectDrawingsForSyncContext([...byId.values()], context);
    const layoutIndicators = migrateLoadedIndicators(get, set, scopeLegacyIndicatorsToChart(
      snapshot.indicators ?? [],
      indicatorContext(get),
    ));
    const indicatorRegistry = mergeIndicatorLayoutRegistry(
      get(indicatorsAtom),
      layoutIndicators,
      context.layoutId,
    );
    set(drawingsAtom, structuredClone(drawings));
    if (snapshot.persistSymbol !== false) {
      const kept = new Set(indicatorRegistry.map((indicator) => indicator.id));
      for (const indicator of get(indicatorsAtom)) {
        if (!kept.has(indicator.id)) queueIndicatorDelete(get, set, indicator.id);
      }
    }
    set(indicatorsAtom, structuredClone(indicatorRegistry));
    for (const indicator of layoutIndicators) queueIndicatorUpsert(get, set, indicator);
    persistLocalDrawings(get, symbol, drawings);
    localStore.set("indicators", indicatorRegistry);
    set(selectedDrawingIdAtom, null);
    set(selectedDrawingIdsAtom, new Set());
    set(editingIndicatorIdAtom, null);
    if (marketChanged) {
      set(candlesAtom, []);
      set(loadingAtom, true);
    }
    // The scope change before this only read the previous symbol's drawings.
    if (symbolChanged) void set(loadDrawingsForSymbolAtom, symbol);
  },
);

export const applyRemotePineScriptsAtom = atom(
  null,
  (_get, set, rows: BackendPineScript[]) => {
    commitPineScripts(set, rows.map(backendPineScriptToLocal));
  },
);

// ---------------------------------------------------------------------------
// Write atoms (actions) that read / modify multiple atoms
// ---------------------------------------------------------------------------

export const setSymbolAtom = atom(null, (_get, set, symbol: string) => {
  // A saved layout or chart tab may name `EURUSD` where the broker lists
  // `EURUSDm`; open the broker's symbol instead of a blank chart.
  symbol = normalizeChartSymbol(resolveMarketSymbolId(normalizeChartSymbol(symbol)));
  if (!symbol || symbol === _get(symbolAtom)) return;
  set(symbolAtom, symbol);
  localStore.set(CURRENT_SYMBOL_KEY, symbol);
  if (_get(backendSessionAtom)) {
    localStore.set(CURRENT_SYMBOL_PENDING_KEY, true);
  }
  queueChartSettings(_get, set, { symbol });
  set(crosshairAtom, null);
  set(candlesAtom, []);
  set(loadingAtom, true);
  const registry = decodeDrawingsAtBoundary(
    symbol,
    localStore.get<unknown>(drawingsKey(symbol), []),
    "local",
  );
  set(drawingsAtom, selectDrawingsForSyncContext(registry, syncContext(_get, symbol)));
  void set(loadDrawingsForSymbolAtom, symbol);
  set(selectedDrawingIdAtom, null);
  set(selectedDrawingIdsAtom, new Set());
});

export const setTimeframeAtom = atom(
  null,
  (_get, set, timeframe: Timeframe) => {
    if (timeframe === _get(timeframeAtom)) return;
    set(timeframeAtom, timeframe);
    set(crosshairAtom, null);
    set(candlesAtom, []);
    set(loadingAtom, true);
  },
);

export const setChartTimeZoneAtom = atom(
  null,
  (_get, set, value: ChartTimeZoneId) => {
    const timeZone = normalizeChartTimeZone(value);
    set(chartTimeZoneAtom, timeZone);
    localStore.set(CHART_TIME_ZONE_STORAGE_KEY, timeZone);
    queueChartSettings(_get, set, { timeZone });
  },
);

export const setCandlesAtom = atom(null, (_get, set, candles: Candle[]) => {
  if (_get(candlesAtom) === candles) {
    if (_get(loadingAtom)) set(loadingAtom, false);
    return;
  }
  set(candlesAtom, candles);
  set(loadingAtom, false);
});

export const setLoadingAtom = atom(null, (_get, set, loading: boolean) => {
  set(loadingAtom, loading);
});

export const setActiveToolAtom = atom(null, (_get, set, t: DrawingTool) => {
  set(activeToolAtom, t);
});

export const setDrawColorAtom = atom(null, (_get, set, c: string) => {
  set(drawColorAtom, c);
});

export const setKeepDrawingModeAtom = atom(null, (_get, set, enabled: boolean) => {
  const next = { ..._get(drawingToolPreferencesAtom), keepDrawing: enabled };
  commitDrawingToolPreferences(_get, set, next);
});

export const setDrawingMagnetEnabledAtom = atom(null, (_get, set, enabled: boolean) => {
  const next = { ..._get(drawingToolPreferencesAtom), magnetEnabled: enabled };
  commitDrawingToolPreferences(_get, set, next);
});

export const setDrawingMagnetModeAtom = atom(null, (_get, set, mode: DrawingMagnetMode) => {
  const next = {
    ..._get(drawingToolPreferencesAtom),
    magnetEnabled: true,
    magnetMode: mode,
  };
  commitDrawingToolPreferences(_get, set, next);
});

export const setValuesTooltipOnLongPressAtom = atom(null, (_get, set, enabled: boolean) => {
  const next = { ..._get(drawingToolPreferencesAtom), valuesTooltipOnLongPress: enabled };
  commitDrawingToolPreferences(_get, set, next);
});

export const setLockDrawingsAtom = atom(null, (_get, set, locked: boolean) => {
  const next = { ..._get(drawingToolPreferencesAtom), lockDrawings: locked };
  commitDrawingToolPreferences(_get, set, next);
});

/** Alert line menu: "Alert lines" toggle and "Change alerts color…". */
export const setAlertLineDisplayAtom = atom(
  null,
  (get, set, patch: Partial<AlertLineDisplay>) => {
    const next = decodeAlertLineDisplay({ ...get(alertLineDisplayAtom), ...patch });
    set(alertLineDisplayAtom, next);
    localStore.set(ALERT_LINE_DISPLAY_KEY, next);
    queueChartSettings(get, set, { alertLineDisplay: next });
  },
);

/** Toolbar Hide: a scope picked in the flyout starts hiding it; no scope toggles. */
export const setChartHideAtom = atom(
  null,
  (_get, set, input: { scope?: DrawingHideScope; active: boolean }) => {
    const current = _get(drawingToolPreferencesAtom);
    const next = {
      ...current,
      hideScope: input.scope ?? current.hideScope,
      hideActive: input.active,
    };
    commitDrawingToolPreferences(_get, set, next);
  },
);

export const setDrawingSnapToIndicatorsAtom = atom(null, (_get, set, enabled: boolean) => {
  const next = {
    ..._get(drawingToolPreferencesAtom),
    snapToIndicators: enabled,
  };
  commitDrawingToolPreferences(_get, set, next);
});

export const selectEmojiPickerItemAtom = atom(
  null,
  (_get, set, requested: EmojiPickerSelection) => {
    const selection = normalizeEmojiRecents([requested])[0];
    if (!selection) return;
    const current = _get(drawingToolPreferencesAtom);
    const next: DrawingToolPreferences = {
      ...current,
      toolDefaults: {
        ...current.toolDefaults,
        [selection.kind]: {
          ...current.toolDefaults[selection.kind],
          text: selection.value,
        },
      },
      emojiSelection: selection,
      emojiRecents: pushEmojiRecent(current.emojiRecents, selection),
    };
    commitDrawingToolPreferences(_get, set, next);
  },
);

export const saveDrawingToolDefaultsAtom = atom(null, (_get, set, drawing: Drawing) => {
  const definition = getDrawingToolManifestEntry(drawing.tool);
  if (!definition.persistent) return;
  const current = _get(drawingToolPreferencesAtom);
  const next: DrawingToolPreferences = {
    ...current,
    toolDefaults: {
      ...current.toolDefaults,
      [drawing.tool]: pickDrawingToolDefaults(drawing),
    },
  };
  commitDrawingToolPreferences(_get, set, next);
});

export interface AddDrawingRequest {
  drawing: Drawing;
  positionCreation?: PositionDrawingCreationOptions;
  /** A duplicate or paste: it belongs to the chart it is added to, not the source's. */
  copy?: boolean;
}

function isAddDrawingRequest(
  input: Drawing | AddDrawingRequest,
): input is AddDrawingRequest {
  return Object.prototype.hasOwnProperty.call(input, "drawing");
}

export const addDrawingAtom = atom(
  null,
  (_get, set, input: Drawing | AddDrawingRequest): Drawing | undefined => {
  let request: AddDrawingRequest | null = null;
  let d: Drawing;
  if (isAddDrawingRequest(input)) {
    request = input;
    d = input.drawing;
  } else {
    d = input;
  }
  const chart = _get(editedChartAtom);
  const existing = editedDrawings(_get);
  const context = chart ?? syncContext(_get);
  const top = existing.reduce(
    (m, x) => Math.max(m, x.zIndex ?? 0),
    0,
  );
  let drawing: Drawing = {
    visible: true,
    locked: false,
    zIndex: top + 1,
    ...d,
    id: d.id || uid("dw"),
    points: d.points ? d.points.map((p) => ({ ...p })) : [],
    clientRevision: (d.clientRevision ?? 0) + 1,
    sync: d.sync ?? drawingSyncBinding(_get(newDrawingSyncModeAtom), context),
  };
  if (request?.copy) {
    drawing.sync = drawingSyncBinding(drawingSyncMode(drawing), context);
    drawing.serverRevision = undefined;
  }
  // Long/Short position tools: a single click only gives the entry point.
  // Auto-expand to a TradingView-style 3-point box — points[0]=entry,
  // points[1]={rightEdgeTime, targetPrice}, points[2]={rightEdgeTime, stopPrice}
  // — so the profit/risk zones are immediately visible and draggable.
  const positionSide = getDrawingToolPositionSide(drawing.tool);
  if (positionSide && drawing.points.length === 1) {
    const candles = _get(candlesAtom);
    // Width means 20 bars on the active chart. The last two samples may straddle
    // a market/session gap (or belong to a replay fixture), so their wall-clock
    // delta is not a reliable bar interval.
    const timeframeInterval = TF_SECONDS[_get(timeframeAtom)];
    const observedInterval = candles.length >= 2
      ? candles[candles.length - 1].time - candles[candles.length - 2].time
      : 3600;
    const interval = resolveCandleBarIntervalSeconds(
      candles,
      timeframeInterval,
      observedInterval,
    );
    const symbol = _get(symbolAtom);
    const symbolInfo = positionLotSymbolInfo(
      symbol,
      _get(mt5SymbolInfoAtom)[symbol],
    );
    const requestedCreation = request?.positionCreation;
    const barCount = requestedCreation?.barCount ?? 20;
    const hasChartTimeline =
      Number.isFinite(requestedCreation?.entryTime) &&
      Number.isFinite(requestedCreation?.rightEdgeTime) &&
      Number(requestedCreation?.rightEdgeTime) > Number(requestedCreation?.entryTime);
    const timeline = hasChartTimeline
      ? {
          entryTime: Number(requestedCreation?.entryTime),
          rightEdgeTime: Number(requestedCreation?.rightEdgeTime),
        }
      : resolvePositionCreationTimeline(
          drawing.points[0].time,
          interval,
          barCount,
          candles,
        );
    drawing = {
      ...drawing,
      points: [{ ...drawing.points[0], time: timeline.entryTime }],
    };
    const initialization = initializePositionDrawing(
      drawing,
      interval,
      symbolInfo.tickSize ?? symbolInfo.point,
      {
        ...requestedCreation,
        entryTime: timeline.entryTime,
        rightEdgeTime: timeline.rightEdgeTime,
      },
    );
    if (!initialization) return undefined;
    drawing = initialization.drawing;
    const marketPrice = latestMarketPrice(candles);
    const prefill = buildOrderPrefillFromPositionDrawing(drawing, marketPrice, {
      symbolInfo,
    });
    if (prefill) {
      // Prefill silently: TradingView's position tool never interrupts drawing
      // with a toast; the ticket is simply ready when the Trade view opens.
      set(setOrderPrefillAtom, prefill);
      set(
        logAtom,
        "info",
        `Trade ticket filled from ${positionSide === "long" ? "Long" : "Short"} Position`,
      );
    }
  }
  commitDrawings(_get, set, [...existing, drawing]);
  queueDrawingUpsert(_get, set, context.symbol, drawing);
  // The tool and the selection belong to the active chart.
  if (chart) return drawing;
  // Keep Drawing is a global creation preference. When disabled, retain the
  // established one-shot behavior and return to Cursor after placement.
  if (!_get(drawingToolPreferencesAtom).keepDrawing && !getDrawingToolManifestEntry(drawing.tool).staysActive) {
    set(activeToolAtom, "crosshair");
  }
  set(selectedDrawingIdAtom, drawing.id);
  set(selectedDrawingIdsAtom, new Set([drawing.id]));
  return drawing;
});

export const updateDrawingAtom = atom(
  null,
  (_get, set, arg: { id: string; patch: Partial<Drawing> }) => {
    const { id, patch } = arg;
    let updatedDrawing: Drawing | null = null;
    const drawings = editedDrawings(_get).map((d) => {
      if (d.id !== id) return d;
      updatedDrawing = {
        ...d,
        ...patch,
        clientRevision: (d.clientRevision ?? 0) + 1,
      };
      return updatedDrawing;
    });
    commitDrawings(_get, set, drawings);
    if (updatedDrawing) queueDrawingUpsert(_get, set, editedSymbol(_get), updatedDrawing);
    syncPositionDrawingPrefill(_get, set, id, patch, updatedDrawing);
  },
);

/**
 * Publish and persist several drawing changes as one atomic collection write.
 * Each updated drawing still advances its client revision and enters the sync
 * queue, matching updateDrawingAtom without exposing intermediate states.
 */
export const batchUpdateDrawingsAtom = atom(
  null,
  (_get, set, updates: readonly DrawingPatchUpdate[]) => {
    const result = applyDrawingBatchUpdates(editedDrawings(_get), updates);
    if (result.updatedById.size === 0) return;

    commitDrawings(_get, set, result.drawings);
    const symbol = editedSymbol(_get);

    // The sync queue coalesces by drawing id, so enqueue only each final value.
    const queued = new Set<string>();
    for (const { id } of updates) {
      if (queued.has(id)) continue;
      const drawing = result.updatedById.get(id);
      if (!drawing) continue;
      queued.add(id);
      queueDrawingUpsert(_get, set, symbol, drawing);
    }

    // Process in request order so selected/active ticket ownership follows the
    // same observable semantics as sequential singular updates.
    for (const { id, patch } of updates) {
      syncPositionDrawingPrefill(
        _get,
        set,
        id,
        patch,
        result.updatedById.get(id),
      );
    }
  },
);

export const removeDrawingAtom = atom(null, (_get, set, id: string) => {
  const symbol = editedSymbol(_get);
  const existing = editedDrawings(_get);
  const removed = existing.find((d) => d.id === id);
  commitDrawings(_get, set, existing.filter((d) => d.id !== id));
  const selectedIds = new Set(_get(selectedDrawingIdsAtom));
  selectedIds.delete(id);
  set(selectedDrawingIdsAtom, selectedIds);
  set(selectedDrawingIdAtom, selectedIds.size === 1 ? [...selectedIds][0] : null);
  if (removed) queueDrawingDelete(_get, set, symbol, removed);
});

export const duplicateDrawingAtom = atom(null, (_get, set, id: string) => {
  const src = _get(drawingsAtom).find((d) => d.id === id);
  if (!src) return;
  const top = _get(drawingsAtom).reduce(
    (m, x) => Math.max(m, x.zIndex ?? 0),
    0,
  );
  const copy: Drawing = {
    ...src,
    id: uid("dw"),
    serverRevision: undefined,
    clientRevision: 1,
    zIndex: top + 1,
    points: src.points.map((p) => ({ ...p })),
  };
  const drawings = [..._get(drawingsAtom), copy];
  set(drawingsAtom, drawings);
  set(selectedDrawingIdAtom, copy.id);
  set(selectedDrawingIdsAtom, new Set([copy.id]));
  const symbol = _get(symbolAtom);
  persistLocalDrawings(_get, symbol, drawings);
  queueDrawingUpsert(_get, set, symbol, copy);
});

export const bringToFrontAtom = atom(null, (_get, set, id: string) => {
  const top = _get(drawingsAtom).reduce(
    (m, x) => Math.max(m, x.zIndex ?? 0),
    0,
  );
  set(updateDrawingAtom, { id, patch: { zIndex: top + 1 } });
});

export const sendToBackAtom = atom(null, (_get, set, id: string) => {
  const bottom = _get(drawingsAtom).reduce(
    (m, x) => Math.min(m, x.zIndex ?? 0),
    0,
  );
  set(updateDrawingAtom, { id, patch: { zIndex: bottom - 1 } });
});

/**
 * TradingView "Visual order › Bring forward / Send backward": move one step
 * past the nearest drawing above / below (or off a tie with an equal one).
 */
function steppedZIndex(drawings: readonly Drawing[], id: string, direction: 1 | -1): number | null {
  const drawing = drawings.find((x) => x.id === id);
  if (!drawing) return null;
  const z = drawing.zIndex ?? 0;
  const others = drawings.filter((x) => x.id !== id).map((x) => x.zIndex ?? 0);
  const beyond = others.filter((v) => (direction > 0 ? v > z : v < z));
  if (beyond.length > 0) {
    const nearest = direction > 0 ? Math.min(...beyond) : Math.max(...beyond);
    return nearest + direction;
  }
  return others.includes(z) ? z + direction : null;
}

export const bringForwardAtom = atom(null, (_get, set, id: string) => {
  const zIndex = steppedZIndex(_get(drawingsAtom), id, 1);
  if (zIndex != null) set(updateDrawingAtom, { id, patch: { zIndex } });
});

export const sendBackwardAtom = atom(null, (_get, set, id: string) => {
  const zIndex = steppedZIndex(_get(drawingsAtom), id, -1);
  if (zIndex != null) set(updateDrawingAtom, { id, patch: { zIndex } });
});

export const selectDrawingAtom = atom(
  null,
  (_get, set, selectedDrawingId: string | null) => {
    // An undo step on another chart leaves the active chart's selection alone.
    if (_get(editedChartAtom)) return;
    set(selectedDrawingIdAtom, selectedDrawingId);
    set(
      selectedDrawingIdsAtom,
      selectedDrawingId ? new Set([selectedDrawingId]) : new Set(),
    );
    const drawing = selectedDrawingId
      ? _get(drawingsAtom).find((item) => item.id === selectedDrawingId)
      : null;
    if (isPositionDrawing(drawing)) {
      const prefill = buildOrderPrefillFromPositionDrawing(
        drawing,
        latestMarketPrice(_get(candlesAtom)),
        {
          symbolInfo: positionLotSymbolInfo(
            _get(symbolAtom),
            _get(mt5SymbolInfoAtom)[_get(symbolAtom)],
          ),
        },
      );
      if (prefill) set(setOrderPrefillAtom, prefill);
    }
  },
);

/**
 * Position toolbar "Create limit order" (TradingView): fill the order ticket
 * from the position's entry, target and stop. Never places an order; the user
 * reviews and submits the ticket. Returns whether a ticket was filled.
 */
export const prefillOrderFromPositionAtom = atom(null, (get, set, id: string): boolean => {
  const drawing = get(drawingsAtom).find((item) => item.id === id);
  if (!isPositionDrawing(drawing)) return false;
  const symbol = get(symbolAtom);
  const prefill = buildOrderPrefillFromPositionDrawing(
    drawing,
    latestMarketPrice(get(candlesAtom)),
    { symbolInfo: positionLotSymbolInfo(symbol, get(mt5SymbolInfoAtom)[symbol]) },
  );
  if (!prefill) return false;
  set(setOrderPrefillAtom, prefill);
  return true;
});

export const toggleSelectDrawingAtom = atom(null, (_get, set, id: string) => {
  const prev = _get(selectedDrawingIdsAtom);
  const next = new Set(prev);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  set(selectedDrawingIdsAtom, next);
  const onlySelectedId = next.size === 1 ? [...next][0] : null;
  set(selectedDrawingIdAtom, onlySelectedId);
  const drawing = onlySelectedId
    ? _get(drawingsAtom).find((item) => item.id === onlySelectedId)
    : null;
  if (isPositionDrawing(drawing)) {
    const prefill = buildOrderPrefillFromPositionDrawing(
      drawing,
      latestMarketPrice(_get(candlesAtom)),
      {
        symbolInfo: positionLotSymbolInfo(
          _get(symbolAtom),
          _get(mt5SymbolInfoAtom)[_get(symbolAtom)],
        ),
      },
    );
    if (prefill) set(setOrderPrefillAtom, prefill);
  }
});

export const setSelectedDrawingIdsAtom = atom(
  null,
  (_get, set, ids: Iterable<string>) => {
    const selected = new Set(ids);
    set(selectedDrawingIdsAtom, selected);
    set(selectedDrawingIdAtom, selected.size === 1 ? [...selected][0] : null);
  },
);

export const selectAllAtom = atom(null, (_get, set) => {
  const ids = new Set(
    _get(drawingsAtom)
      .filter((d) => d.visible !== false)
      .map((d) => d.id),
  );
  set(selectedDrawingIdsAtom, ids);
  set(selectedDrawingIdAtom, null);
});

function catalogIndicatorForChart(
  get: AtomGet,
  definition: IndicatorRuntimeDefinition,
  intent: "preview" | "add",
) {
  const cfg = bindIndicatorToChart(
    indicatorConfigFromDefinition(definition, uid("ind")),
    indicatorContext(get),
  );
  // Replay owns its candle projection and causal cutoff in PriceChart.
  if (replayClientStore.getState().snapshot || get(hiddenChartLayersAtom).indicators) return cfg;
  const symbol = get(symbolAtom);
  const timeframe = get(timeframeAtom);
  return prepareCatalogIndicator(
    cfg,
    get(marketCandleSeriesAtom(symbol, timeframe)),
    liveIndicatorRuntimeContext(symbol, timeframe, getMarketSymbol(symbol)),
    intent,
  );
}

export const previewIndicatorAtom = atom(null, (get, _set, definition: IndicatorRuntimeDefinition) => {
  catalogIndicatorForChart(get, definition, "preview");
});

export const addIndicatorAtom = atom(null, (_get, set, definition: IndicatorRuntimeDefinition) => {
  const cfg = catalogIndicatorForChart(_get, definition, "add");
  const indicators = [..._get(indicatorsAtom), cfg];
  commitIndicators(_get, set, indicators);
});

export const toggleIndicatorAtom = atom(
  null,
  (_get, set, definition: IndicatorRuntimeDefinition) => {
    const registry = _get(indicatorsAtom);
    const current = _get(activeIndicatorsAtom);
    const matches = current.filter(
      (indicator) => indicator.type === definition.type,
    );
    const has = matches.length > 0;
    const indicators = has
      ? registry.filter(
          (indicator) => !matches.some((match) => match.id === indicator.id),
        )
      : [
          ...registry,
          bindIndicatorToChart(
            indicatorConfigFromDefinition(definition, uid("ind")),
            indicatorContext(_get),
          ),
        ];
    if (has) {
      matches.forEach((indicator) =>
        queueIndicatorDelete(_get, set, indicator.id),
      );
    }
    commitIndicators(_get, set, indicators);
  },
);

export const updateIndicatorAtom = atom(
  null,
  (_get, set, arg: { id: string; patch: Partial<IndicatorConfig> }) => {
    const { id, patch } = arg;
    const indicators = _get(indicatorsAtom).map((i) =>
      i.id === id ? { ...i, ...patch } : i,
    );
    commitIndicators(_get, set, indicators);
  },
);

export const removeIndicatorAtom = atom(null, (_get, set, id: string) => {
  const indicators = _get(indicatorsAtom).filter((i) => i.id !== id);
  queueIndicatorDelete(_get, set, id);
  commitIndicators(_get, set, indicators);
});

/**
 * Pane "Move pane up / down" (TradingView pane buttons) on the active chart;
 * `id` is an indicator id or PRICE_PANE_ID. The order lives on the indicators
 * (registry order + `paneAbovePrice`), so it is saved like any other
 * indicator change (local storage and the presets on the server).
 */
export const moveIndicatorPaneAtom = atom(
  null,
  (_get, set, arg: { id: string; direction: PaneMoveDirection }) => {
    const registry = _get(indicatorsAtom);
    const indicators = moveChartPane(
      registry,
      indicatorContext(_get),
      arg.id,
      arg.direction,
    );
    if (indicators === registry) return;
    commitIndicators(_get, set, [...indicators]);
  },
);

/**
 * TradingView legend "Move to": an indicator into the pane above / below, or
 * into a new pane (saved with the indicators, like the pane order).
 */
export const moveIndicatorToPaneAtom = atom(
  null,
  (_get, set, arg: { id: string; target: PaneMoveTarget }) => {
    const registry = _get(indicatorsAtom);
    const indicators = moveIndicatorToPane(registry, indicatorContext(_get), arg.id, arg.target);
    if (indicators === registry) return;
    commitIndicators(_get, set, [...indicators]);
  },
);

/** Pane "Collapse pane" / "Restore pane" of an indicator pane (saved with the indicator). */
export const setIndicatorPaneCollapsedAtom = atom(
  null,
  (_get, set, arg: { id: string; collapsed: boolean }) => {
    const registry = _get(indicatorsAtom);
    const indicators = setChartPaneCollapsed(
      registry,
      indicatorContext(_get),
      arg.id,
      arg.collapsed,
    );
    if (indicators === registry) return;
    commitIndicators(_get, set, [...indicators]);
  },
);

/**
 * Undo / redo of a pane action: restore the active chart's indicators to
 * `target` (see `restoreChartPanes`); indicators only `other` had are deleted.
 */
export const restoreIndicatorPanesAtom = atom(
  null,
  (
    _get,
    set,
    arg: { target: readonly IndicatorConfig[]; other: readonly IndicatorConfig[] },
  ) => {
    const { registry, deletedIds } = restoreChartPanes(
      _get(indicatorsAtom),
      _get(editedChartAtom) ?? indicatorContext(_get),
      arg.target,
      arg.other,
    );
    deletedIds.forEach((id) => queueIndicatorDelete(_get, set, id));
    commitIndicators(_get, set, registry);
  },
);

export const clearIndicatorsAtom = atom(null, (_get, set) => {
  const active = _get(activeIndicatorsAtom);
  const activeIds = new Set(active.map((indicator) => indicator.id));
  active.forEach((indicator) =>
    queueIndicatorDelete(_get, set, indicator.id),
  );
  const indicators = _get(indicatorsAtom).filter(
    (indicator) => !activeIds.has(indicator.id),
  );
  commitIndicators(_get, set, indicators);
});

async function sourceIndicatorDefinition(
  sourceCode: string,
  indicatorType?: string,
): Promise<IndicatorRuntimeDefinition> {
  try {
    return await loadIndicatorDefinition({ indicatorType, sourceCode });
  } catch {
    return {
      type: indicatorType || "source",
      name: "Untitled script",
      overlay: true,
      inputs: [],
      styles: [],
      requiresHistoryContext: false,
      sourceAvailable: true,
    };
  }
}

async function customIndicatorConfig(
  script: Pick<CustomIndicatorScript, "id" | "name" | "sourceCode">,
  id = uid("ind"),
): Promise<IndicatorConfig> {
  const definition = await sourceIndicatorDefinition(
    script.sourceCode,
    `script:${script.id}`,
  );
  return indicatorConfigFromDefinition(definition, id, {
    name: script.name.trim() || definition.name,
    scriptId: script.id,
    sourceCode: script.sourceCode,
  });
}

function persistIndicators(get: AtomGet, set: AtomSet, indicators: IndicatorConfig[]) {
  commitIndicators(get, set, indicators);
}

export const newPineScriptAtom = atom(null, (_get, set) => {
  set(pineEditorScriptIdAtom, null);
  set(pineEditorTitleAtom, "Untitled script");
  set(pineEditorSourceAtom, DEFAULT_PINE_SOURCE);
});

export const loadPineScriptAtom = atom(null, async (_get, set, id: string) => {
  const script = await fetchFullPineScript(_get, set, id);
  if (!script?.sourceCode) return;
  set(pineEditorScriptIdAtom, script.id);
  set(pineEditorTitleAtom, script.name);
  set(pineEditorSourceAtom, script.sourceCode);
});

export const savePineScriptAtom = atom(
  null,
  async (
    _get,
    set,
    arg: { id?: string | null; name: string; sourceCode: string },
  ) => {
    const definition = await sourceIndicatorDefinition(arg.sourceCode);
    const now = Date.now();
    const existing = arg.id
      ? _get(pineScriptsAtom).find((item) => item.id === arg.id)
      : undefined;
    const script: CustomIndicatorScript = {
      id: existing?.id ?? uid("pine"),
      name: arg.name.trim() || definition.name || "Untitled script",
      sourceCode: arg.sourceCode,
      favorite: existing?.favorite ?? false,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    const scripts = existing
      ? _get(pineScriptsAtom).map((item) =>
          item.id === script.id ? script : item,
        )
      : [script, ..._get(pineScriptsAtom)];
    commitPineScripts(set, scripts);
    await syncPineScriptSave(_get, set, script);

    set(pineEditorScriptIdAtom, script.id);
    set(pineEditorTitleAtom, script.name);
    set(pineEditorSourceAtom, script.sourceCode);

    const indicators = _get(indicatorsAtom).map((indicator) =>
      indicator.scriptId === script.id
        ? {
            ...indicator,
            name: script.name,
            sourceCode: script.sourceCode,
            separatePane: !definition.overlay,
            requiresHistoryContext: definition.requiresHistoryContext,
          }
        : indicator,
    );
    persistIndicators(_get, set, indicators);

    return script;
  },
);

export const addCustomIndicatorFromScriptAtom = atom(
  null,
  async (_get, set, script: CustomIndicatorScript) => {
    const fullScript =
      script.sourceCode || !script.id
        ? script
        : await fetchFullPineScript(_get, set, script.id);
    if (!fullScript?.sourceCode) {
      set(logAtom, "error", `Pine source is not loaded for ${script.name}`);
      return;
    }
    const cfg = await customIndicatorConfig(fullScript);
    const registry = _get(indicatorsAtom);
    const current = _get(activeIndicatorsAtom);
    const existing = current.find(
      (item) => item.scriptId === fullScript.id,
    );
    const indicators = existing
      ? registry.map((item) =>
          item.id === existing.id
            ? {
                ...cfg,
                id: existing.id,
                visible: true,
                inputValues: existing.inputValues,
                styleValues: existing.styleValues,
                chartScope: existing.chartScope,
              }
            : item,
        )
      : [...registry, bindIndicatorToChart(cfg, indicatorContext(_get))];
    persistIndicators(_get, set, indicators);
  },
);

export const addCustomIndicatorFromSourceAtom = atom(
  null,
  async (
    _get,
    set,
    arg: { name: string; sourceCode: string; scriptId?: string | null },
  ) => {
    const definition = await sourceIndicatorDefinition(arg.sourceCode);
    const cfg = await customIndicatorConfig({
      id: arg.scriptId ?? uid("pine-draft"),
      name: arg.name.trim() || definition.name,
      sourceCode: arg.sourceCode,
    });
    const registry = _get(indicatorsAtom);
    const current = _get(activeIndicatorsAtom);
    const existing = arg.scriptId
      ? current.find(
          (item) => item.scriptId === arg.scriptId,
        )
      : undefined;
    const indicators = existing
      ? registry.map((item) =>
          item.id === existing.id
            ? {
                ...cfg,
                id: existing.id,
                inputValues: existing.inputValues,
                styleValues: existing.styleValues,
                chartScope: existing.chartScope,
              }
            : item,
        )
      : [...registry, bindIndicatorToChart(cfg, indicatorContext(_get))];
    persistIndicators(_get, set, indicators);
  },
);

export const deletePineScriptAtom = atom(null, async (_get, set, id: string) => {
  const scripts = _get(pineScriptsAtom).filter((item) => item.id !== id);
  commitPineScripts(set, scripts);
  if (_get(pineEditorScriptIdAtom) === id) {
    set(newPineScriptAtom);
  }
  if (_get(backendSessionAtom)) {
    try {
      await deletePineScriptRemote(id);
    } catch (error) {
      set(logAtom, "error", `Pine script delete failed: ${apiMessage(error)}`);
    }
  }
});

export const togglePineFavoriteAtom = atom(null, async (_get, set, id: string) => {
  const nextFavorite =
    !_get(pineScriptsAtom).find((item) => item.id === id)?.favorite;
  const scripts = _get(pineScriptsAtom).map((item) =>
    item.id === id ? { ...item, favorite: !item.favorite } : item,
  );
  commitPineScripts(set, scripts);
  if (_get(backendSessionAtom)) {
    try {
      const saved = backendPineScriptToLocal(
        await updatePineScriptRemote(id, { favorite: nextFavorite }),
      );
      upsertPineScriptLocal(_get, set, saved);
    } catch (error) {
      set(logAtom, "error", `Pine favorite sync failed: ${apiMessage(error)}`);
    }
  }
});

export const setCrosshairAtom = atom(
  null,
  (
    _get,
    set,
    c: {
      time: number;
      candle: Candle | null;
    } | null,
  ) => {
    if (crosshairValuesEqual(_get(crosshairAtom), c)) return;
    set(crosshairAtom, c);
  },
);

export const setEditingIndicatorAtom = atom(
  null,
  (_get, set, id: string | null) => {
    set(editingIndicatorIdAtom, id);
  },
);

/** Drawing currently open in a settings dialog (e.g. position tool). */
export const editingDrawingIdAtom = atom<string | null>(null);
export const setEditingDrawingAtom = atom(
  null,
  (_get, set, id: string | null) => {
    set(editingDrawingIdAtom, id);
  },
);

// ---------------------------------------------------------------------------
// Drawing style templates (global, style-only presets)
// ---------------------------------------------------------------------------

/** Save the selected drawing's style as a named, family-scoped template. */
export const saveTemplateAtom = atom(
  null,
  (_get, set, arg: { id: string; name: string }) => {
    const d = _get(drawingsAtom).find((x) => x.id === arg.id);
    if (!d) return;
    const name = arg.name.trim();
    if (!name) return;
    const template: DrawingTemplate = {
      name,
      family: styleFamily(d.tool),
      color: d.color,
      ...pickDrawingTemplateStyle(d),
    };
    // Replace any existing template with the same name + family.
    const next = [
      ..._get(drawingTemplatesAtom).filter(
        (t) => !(t.name === name && t.family === template.family),
      ),
      template,
    ];
    set(drawingTemplatesAtom, next);
    localStore.set(TEMPLATES_KEY, next);
    if (_get(backendSessionAtom)) {
      void saveDrawingTemplate(localTemplateToBackend(template))
        .then((row) => {
          const saved = backendTemplateToLocal(row);
          const latest = _get(drawingTemplatesAtom);
          const updated = [
            ...latest.filter(
              (t) => !(t.name === saved.name && t.family === saved.family),
            ),
            saved,
          ];
          set(drawingTemplatesAtom, updated);
          localStore.set(TEMPLATES_KEY, updated);
        })
        .catch((error) => {
          set(logAtom, "error", `Template save failed: ${apiMessage(error)}`);
        });
    }
  },
);

/** Apply a saved template's style subset to a drawing (never points/id). */
export const applyTemplateAtom = atom(
  null,
  (_get, set, arg: { id: string; template: DrawingTemplate }) => {
    const { id, template } = arg;
    const drawing = _get(drawingsAtom).find((candidate) => candidate.id === id);
    if (!drawing || template.family !== styleFamily(drawing.tool)) return;
    const patch = applyDrawingTemplateStyle(drawing.tool, template);
    set(updateDrawingAtom, { id, patch });
  },
);

/** Template > "Apply Defaults": reset a drawing's style to its tool defaults. */
export const applyDrawingDefaultsAtom = atom(null, (get, set, id: string) => {
  const drawing = get(drawingsAtom).find((candidate) => candidate.id === id);
  if (!drawing) return;
  const defaults = resolveDrawingCreationDefaults(
    drawing.tool,
    get(drawingToolPreferencesAtom).toolDefaults[drawing.tool],
    get(drawColorAtom),
  );
  set(updateDrawingAtom, { id, patch: drawingDefaultStylePatch(drawing.tool, defaults) });
});

export const deleteTemplateAtom = atom(
  null,
  (_get, set, arg: { name: string; family: DrawingTemplate["family"] }) => {
    const removed = _get(drawingTemplatesAtom).find(
      (t) => t.name === arg.name && t.family === arg.family,
    );
    const next = _get(drawingTemplatesAtom).filter(
      (t) => !(t.name === arg.name && t.family === arg.family),
    );
    set(drawingTemplatesAtom, next);
    localStore.set(TEMPLATES_KEY, next);
    if (_get(backendSessionAtom) && removed?.id) {
      void deleteDrawingTemplate(removed.id).catch((error) => {
        set(logAtom, "error", `Template delete failed: ${apiMessage(error)}`);
      });
    }
  },
);

export const hydrateAtom = atom(null, (_get, set) => {
  const storedSymbol = normalizeChartSymbol(
    localStore.get<unknown>(CURRENT_SYMBOL_KEY, ""),
  );
  if (storedSymbol && storedSymbol !== _get(symbolAtom)) {
    set(symbolAtom, storedSymbol);
    set(candlesAtom, []);
    set(loadingAtom, true);
  }
  const symbol = _get(symbolAtom);
  const registry = decodeDrawingsAtBoundary(
    symbol,
    localStore.get<unknown>(drawingsKey(symbol), []),
    "local",
  );
  set(
    drawingsAtom,
    selectDrawingsForSyncContext(registry, syncContext(_get, symbol)),
  );
  const indicators = migrateLoadedIndicators(_get, set, scopeLegacyIndicatorsToChart(
    localStore.get<IndicatorConfig[]>("indicators", []),
    indicatorContext(_get),
  ));
  set(indicatorsAtom, indicators);
  localStore.set("indicators", indicators);
  set(
    pineScriptsAtom,
    localStore.get<CustomIndicatorScript[]>(PINE_SCRIPTS_KEY, []),
  );
  set(
    drawingTemplatesAtom,
    decodeDrawingTemplateList(localStore.get<unknown>(TEMPLATES_KEY, [])),
  );
  set(
    drawingToolPreferencesAtom,
    decodeDrawingToolPreferences(
      localStore.get<unknown>(DRAWING_TOOL_PREFERENCES_KEY, null),
    ),
  );
  set(
    alertLineDisplayAtom,
    decodeAlertLineDisplay(localStore.get<unknown>(ALERT_LINE_DISPLAY_KEY, null)),
  );
  const storedTimeZone = readStoredChartTimeZone();
  set(chartTimeZoneAtom, storedTimeZone);
  const { mode: syncMode } = resolveDrawingSyncModeSetting(
    localStore.get<unknown>(DRAWING_SYNC_MODE_KEY, DEFAULT_DRAWING_SYNC_MODE),
    localStore.get<unknown>(DRAWING_SYNC_MODE_VERSION_KEY, 0),
  );
  set(
    newDrawingSyncModeAtom,
    syncMode,
  );
  localStore.set(DRAWING_SYNC_MODE_KEY, syncMode);
  localStore.set(DRAWING_SYNC_MODE_VERSION_KEY, DRAWING_SYNC_MODE_VERSION);
});

export const resetChartWorkspaceToDefaultsAtom = atom(
  null,
  (_get, set, options?: { clearLocal?: boolean }) => {
    chartSettingsSync.cancelPending();
    // A reset only clears this browser. Never queue server deletes here: the
    // outbox would send them at the next sign-in and erase the account's
    // drawings. Sign-out flushes the outbox first (flushDrawingSync); after
    // it, queued writes belong to the signed-out account and are dropped.
    ensureDrawingOutboxHydrated();
    if (options?.clearLocal !== false) drawingSyncQueue.discard();
    else drawingSyncQueue.preserveAndCancel();
    dropPendingIndicatorSync();

    // Nor may a list still on its way write into the cleared cache.
    drawingLoadGuard.cancel();
    // Undo must not bring the previous account's drawings back.
    drawingCommandManager.clear();
    set(drawingsAtom, []);
    set(drawingTemplatesAtom, []);
    set(indicatorsAtom, []);
    set(pineScriptsAtom, []);
    set(pineEditorScriptIdAtom, null);
    set(pineEditorTitleAtom, "Untitled script");
    set(pineEditorSourceAtom, DEFAULT_PINE_SOURCE);
    set(activeToolAtom, "crosshair");
    set(drawColorAtom, "#2962ff");
    set(chartTimeZoneAtom, EXCHANGE_TIME_ZONE_ID);
    set(drawingToolPreferencesAtom, structuredClone(EMPTY_DRAWING_TOOL_PREFERENCES));
    set(alertLineDisplayAtom, DEFAULT_ALERT_LINE_DISPLAY);
    set(layoutWatchlistsAtom, {});
    set(newDrawingSyncModeAtom, DEFAULT_DRAWING_SYNC_MODE);
    set(selectedDrawingIdAtom, null);
    set(selectedDrawingIdsAtom, new Set());
    set(editingIndicatorIdAtom, null);
    set(editingDrawingIdAtom, null);
    set(crosshairAtom, null);
    set(orderPrefillAtom, null);
    if (options?.clearLocal !== false) clearLocalChartWorkspace();
  },
);

// ---------------------------------------------------------------------------
// Derived read-only atom (for compatibility / getChartState)
// ---------------------------------------------------------------------------

export const chartStateAtom = atom((get) => ({
  symbol: get(symbolAtom),
  timeframe: get(timeframeAtom),
  timeZone: get(chartTimeZoneAtom),
  candles: get(candlesAtom),
  loading: get(loadingAtom),
  drawings: get(drawingsAtom),
  indicators: get(activeIndicatorsAtom),
  pineScripts: get(pineScriptsAtom),
  pineEditorScriptId: get(pineEditorScriptIdAtom),
  pineEditorTitle: get(pineEditorTitleAtom),
  pineEditorSource: get(pineEditorSourceAtom),
  activeTool: get(activeToolAtom),
  drawColor: get(drawColorAtom),
  drawingToolPreferences: get(drawingToolPreferencesAtom),
  drawingSyncMode: get(newDrawingSyncModeAtom),
  selectedDrawingId: get(selectedDrawingIdAtom),
  selectedDrawingIds: get(selectedDrawingIdsAtom),
  editingIndicatorId: get(editingIndicatorIdAtom),
  crosshair: get(crosshairAtom),
}));

// ---------------------------------------------------------------------------
// Non-React helper
// ---------------------------------------------------------------------------

export function getChartState() {
  return getDefaultStore().get(chartStateAtom);
}

/** Send queued drawing changes while the authenticated session still exists. */
export async function flushDrawingSync(): Promise<void> {
  ensureDrawingOutboxHydrated();
  await drawingSyncQueue.flushNow();
}

/** Send queued indicator changes while the authenticated session still exists. */
export async function flushIndicatorSync(): Promise<void> {
  if (indicatorSyncTimer) clearTimeout(indicatorSyncTimer);
  indicatorSyncTimer = null;
  sendIndicatorSync?.();
  await indicatorWrites;
}

/** Flush the latest chart preference while the authenticated session still exists. */
export async function flushChartSettings(): Promise<void> {
  await chartSettingsSync.flush();
  const symbolPending = localStore.get<boolean>(
    CURRENT_SYMBOL_PENDING_KEY,
    false,
  );
  const symbol = normalizeChartSymbol(
    localStore.get<unknown>(CURRENT_SYMBOL_KEY, ""),
  );
  if (!symbolPending || !symbol) return;

  // The generic queue reports errors through its callback so normal controls
  // remain non-blocking. Sign-out is a durability boundary: issue one final
  // idempotent write that can reject before the backend session is destroyed.
  await patchSettings({ chart: { symbol } });
  localStore.remove(CURRENT_SYMBOL_PENDING_KEY);
}

// ---------------------------------------------------------------------------
// Compatibility hook (state reading only)
// ---------------------------------------------------------------------------

type ChartStateSnapshot = ReturnType<typeof getChartState>;

export function useChartStore(): ChartStateSnapshot;
export function useChartStore<T>(selector: (state: ChartStateSnapshot) => T): T;
export function useChartStore<T = ChartStateSnapshot>(
  selector?: (state: ChartStateSnapshot) => T,
): T {
  const state = useAtomValue(chartStateAtom);
  return (selector ? selector(state) : state) as T;
}
