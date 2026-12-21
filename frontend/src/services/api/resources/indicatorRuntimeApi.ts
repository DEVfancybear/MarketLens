import { getJson, postJson, postJsonBody } from "@/services/api/client";
import {
  encodeIndicatorRequest,
  indicatorRuntimeRequestBlob,
  restoreIndicatorColumns,
  restoreHistoryColumns,
  yieldForIndicatorHistory,
  type IndicatorColumn,
} from "@/services/indicatorRuntimePayload";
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
  const response = await postComputation<IndicatorRuntimeBatchResponse>(
    "indicator-runtime/compute-batch",
    indicatorRuntimeRequestBlob({
      timeframe: ctx?.timeframe,
      symbol: ctx?.symbol,
      symbolType: ctx?.symbolType,
      mintick: ctx?.mintick,
      timezone: ctx?.timezone,
      replayCutoff: ctx?.replayCutoff,
      historyContextBars: ctx?.historyContextBars,
      compactSeries: true,
      packedSeries: candles.length > 900,
      indicators: configs.map((config) => ({
        indicatorType: config.type,
        indicatorId: config.id,
        sourceCode: config.sourceCode,
        config,
      })),
    }, candles, candleDeltas && candles.length > 900),
    signal,
  );
  if (!Array.isArray(response?.results) || response.results.length !== configs.length) {
    throw new Error("Indicator runtime batch returned a malformed response");
  }
  if (response.columns) {
    const pending = yieldForIndicatorHistory(response.columns, candles.length);
    if (pending) {
      await pending;
      await restoreHistoryColumns(response.results, response.columns, candles, signal);
    } else {
      restoreIndicatorColumns(response.results, response.columns, candles);
    }
    signal?.throwIfAborted();
  }
  return response.results;
}
