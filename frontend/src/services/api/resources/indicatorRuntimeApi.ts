import { getJson, postJson, postJsonBody } from "@/services/api/client";
import {
  encodeIndicatorRequest,
  indicatorRuntimeRequestBlob,
  prepareCandleUpload,
  prepareColumnReuse,
  restoreIndicatorColumns,
  restoreHistoryColumns,
  yieldForIndicatorHistory,
  type IndicatorColumn,
} from "@/services/indicatorRuntimePayload";
import { setIndicatorCandleLimit } from "@/services/indicatorCandleWindow";
import type { Candle, IndicatorConfig, IndicatorResult } from "@/types";
import type { IndicatorRuntimeContext } from "@/services/indicatorRuntimePolicy";
import type {
  PineInputDefinition,
  PineStyleDefinition,
} from "@/services/pineRuntimeTypes";

export interface IndicatorRuntimeError {
  message: string;
  line?: number;
}

export interface IndicatorRuntimeResponse {
  result: IndicatorResult;
  errors: IndicatorRuntimeError[];
  warnings?: IndicatorRuntimeError[];
}

/** One indicator's response in a batch, with the status /compute would answer. */
export interface IndicatorRuntimeBatchResult extends IndicatorRuntimeResponse {
  status: number;
}

interface IndicatorRuntimeBatchResponse {
  windowToken?: string;
  retryFullWindow?: boolean;
  results: IndicatorRuntimeBatchResult[];
  columns?: IndicatorColumn[];
}

export interface IndicatorRuntimeDefinition {
  type: string;
  name: string;
  shortTitle?: string;
  description?: string;
  overlay: boolean;
  timeframe?: string;
  version?: number;
  properties?: Record<string, unknown>;
  inputs: PineInputDefinition[];
  styles: PineStyleDefinition[];
  legacyInputBindings?: Record<string, string>;
  legacyStyleBindings?: Record<string, string>;
  requiresHistoryContext: boolean;
  sourceAvailable: boolean;
  shortcut?: string;
}

interface IndicatorCatalogResponse {
  gzipRequests?: boolean;
  candleDeltas?: boolean;
  /** Bars one computation may run on; absent on a backend that stops at 5000. */
  maxCandles?: number;
  indicators: IndicatorRuntimeDefinition[];
  errors: IndicatorRuntimeError[];
}

interface IndicatorDefinitionResponse {
  definition: IndicatorRuntimeDefinition;
  errors: IndicatorRuntimeError[];
}

let gzipRequests = false;
let candleDeltas = false;

export async function listIndicatorRuntimeCatalog(): Promise<IndicatorRuntimeDefinition[]> {
  const response = await getJson<IndicatorCatalogResponse>("indicator-runtime/catalog");
  if (response.errors.length > 0) throw new Error(response.errors[0].message);
  gzipRequests = response.gzipRequests === true;
  candleDeltas = response.candleDeltas === true;
  setIndicatorCandleLimit(response.maxCandles);
  return response.indicators;
}

async function postComputation<T>(path: string, body: Blob, signal?: AbortSignal): Promise<T> {
  const encoded = await encodeIndicatorRequest(body, gzipRequests);
  signal?.throwIfAborted();
  return postJsonBody<T>(path, encoded, {
    timeout: 8_000,
    signal,
    headers: encoded === body ? undefined : { "Content-Encoding": "gzip" },
  });
}

export async function getIndicatorRuntimeDefinition(request: {
  indicatorType?: string;
  sourceCode?: string;
}): Promise<IndicatorRuntimeDefinition> {
  const response = await postJson<IndicatorDefinitionResponse>(
    "indicator-runtime/definition",
    request,
  );
  if (response.errors.length > 0) throw new Error(response.errors[0].message);
  return response.definition;
}

/**
 * Calculate any catalog or user-source indicator through one backend path.
 * The browser sends instance state unchanged and only consumes chart primitives.
 */
export async function computeIndicatorRuntime(
  config: IndicatorConfig,
  candles: readonly Candle[],
  ctx?: IndicatorRuntimeContext,
  signal?: AbortSignal,
): Promise<IndicatorRuntimeResponse> {
  return postComputation<IndicatorRuntimeResponse>(
    "indicator-runtime/compute",
    indicatorRuntimeRequestBlob({
      indicatorType: config.type,
      indicatorId: config.id,
      sourceCode: config.sourceCode,
      timeframe: ctx?.timeframe,
      symbol: ctx?.symbol,
      symbolType: ctx?.symbolType,
      mintick: ctx?.mintick,
      timezone: ctx?.timezone,
      replayCutoff: ctx?.replayCutoff,
      historyContextBars: ctx?.historyContextBars,
      config,
    }, candles),
    signal,
  );
}

/**
 * Calculate several indicators over one candle list and symbol context in one
 * request (`/indicator-runtime/compute-batch`): the candles are posted once
 * instead of once per indicator. Results come back in `configs` order, each
 * with its own status, through the same backend jobs and cache as /compute.
 */
export async function computeIndicatorRuntimeBatch(
  configs: readonly IndicatorConfig[],
  candles: readonly Candle[],
  ctx?: IndicatorRuntimeContext,
  signal?: AbortSignal,
): Promise<IndicatorRuntimeBatchResult[]> {
  const reuse = candles.length > 900 && ctx?.replayCutoff == null && !ctx?.replaySessionId
    ? prepareColumnReuse(candles, configs.map(config => config.id)) : undefined;
  const upload = ctx?.replayCutoff == null && !ctx?.replaySessionId
    ? prepareCandleUpload(candles) : undefined;
  const send = (bars: readonly Candle[], token?: string) => postComputation<IndicatorRuntimeBatchResponse>(
    "indicator-runtime/compute-batch",
    indicatorRuntimeRequestBlob({
      cacheWindow: upload ? true : undefined,
      windowToken: token,
      timeframe: ctx?.timeframe,
      symbol: ctx?.symbol,
      symbolType: ctx?.symbolType,
      mintick: ctx?.mintick,
      timezone: ctx?.timezone,
      replayCutoff: ctx?.replayCutoff,
      historyContextBars: ctx?.historyContextBars,
      compactSeries: true,
      packedSeries: candles.length > 900,
      indicators: configs.map((config, index) => ({
        columnTags: reuse?.tags[index],
        pageTags: reuse?.pageTags[index],
        indicatorType: config.type,
        indicatorId: config.id,
        sourceCode: config.sourceCode,
        config,
      })),
    }, bars, candleDeltas && (bars.length > 900 || (!!token && bars.length > 1))),
    signal,
  );
  let response = await send(upload?.patch ?? candles, upload?.token);
  // The process may have restarted, evicted this window, or rolled back to
  // a version that ignores tokens. Never publish an unacknowledged patch.
  if (upload?.patch && (response?.retryFullWindow || !response?.windowToken)) {
    signal?.throwIfAborted();
    upload.remember();
    response = await send(candles);
  }
  if (!Array.isArray(response?.results) || response.results.length !== configs.length) {
    throw new Error("Indicator runtime batch returned a malformed response");
  }
  if (response.columns) {
    const full = reuse?.restore(response.results, response.columns) ?? response.columns;
    const pending = yieldForIndicatorHistory(full, candles.length);
    if (pending) {
      await pending;
      await restoreHistoryColumns(response.results, full, candles, signal);
    } else {
      restoreIndicatorColumns(response.results, full, candles);
    }
    signal?.throwIfAborted();
    reuse?.remember(response.results, response.columns);
  }
  upload?.remember(response.windowToken);
  return response.results;
}
