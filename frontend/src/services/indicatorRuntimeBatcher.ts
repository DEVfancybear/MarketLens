import type { Candle, IndicatorConfig } from "@/types";
import type {
  IndicatorRuntimeBatchResult,
  IndicatorRuntimeResponse,
} from "@/services/api/resources/indicatorRuntimeApi";
// Relative so the node unit tests can load this module without path aliases.
import { ApiError } from "./api/errors";
import type { IndicatorRuntimeContext } from "@/services/indicatorRuntimePolicy";

export interface IndicatorRuntimeBatcherOptions {
  /** HTTP requests in flight at once (batch or single), as the backend pool. */
  maxConcurrentRequests: number;
  /** Indicators in one batch request (the backend's limit). */
  maxItemsPerBatch: number;
  postBatch: (
    configs: readonly IndicatorConfig[],
    candles: readonly Candle[],
    context: IndicatorRuntimeContext | undefined,
    signal: AbortSignal,
  ) => Promise<IndicatorRuntimeBatchResult[]>;
  postSingle: (
    config: IndicatorConfig,
    candles: readonly Candle[],
    context: IndicatorRuntimeContext | undefined,
    signal: AbortSignal | undefined,
  ) => Promise<IndicatorRuntimeResponse>;
  /** True when the error says the backend has no batch endpoint. */
  isBatchUnsupported: (error: unknown) => boolean;
  /** Defers the flush that groups the calls of one update. */
  schedule?: (flush: () => void) => void;
}

interface BatchItem {
  config: IndicatorConfig;
  signal?: AbortSignal;
  settled: boolean;
  resolve: (response: IndicatorRuntimeResponse) => void;
  reject: (error: unknown) => void;
  onAbort?: () => void;
}

interface BatchGroup {
  candles: readonly Candle[];
  context?: IndicatorRuntimeContext;
  items: BatchItem[];
}

function abortError(): DOMException {
  return new DOMException("Indicator runtime request aborted", "AbortError");
}

/** The request fields the indicators of one batch must share. */
function sharedContextKey(context?: IndicatorRuntimeContext): string {
  return JSON.stringify([
    context?.timeframe,
    context?.symbol,
    context?.symbolType,
    context?.mintick,
    context?.timezone,
    context?.replayCutoff,
    context?.historyContextBars,
  ]);
}

/**
 * Groups the indicator runtime calls of one chart update into one request per
 * candle list. On a live tick every indicator of a chart computes over the same
 * candle array; posting it once (`/compute-batch`) replaces one ~450 KB body
 * per indicator. Calls made before the deferred flush with the same candle
 * array and symbol context share a batch; a lone call, or every call once the
 * backend answers 404/405 for the batch route (an older backend), goes to
 * `/compute` as before. Each caller keeps its own abort signal and outcome.
 */
export class IndicatorRuntimeBatcher {
  private readonly options: IndicatorRuntimeBatcherOptions;
  private readonly pending = new Map<readonly Candle[], Map<string, BatchGroup>>();
  private readonly requestQueue: Array<() => Promise<void>> = [];
  private activeRequests = 0;
  private flushScheduled = false;
  private batchSupported = true;

  constructor(options: IndicatorRuntimeBatcherOptions) {
    this.options = options;
  }

  /** False once the backend answered that it has no batch endpoint. */
  get batchesSupported(): boolean {
    return this.batchSupported;
  }

  compute(
    config: IndicatorConfig,
    candles: readonly Candle[],
    context?: IndicatorRuntimeContext,
    signal?: AbortSignal,
  ): Promise<IndicatorRuntimeResponse> {
    if (signal?.aborted) return Promise.reject(abortError());
    return new Promise<IndicatorRuntimeResponse>((resolve, reject) => {
      const item: BatchItem = { config, signal, settled: false, resolve, reject };
      if (signal) {
        item.onAbort = () => this.settle(item, undefined, abortError());
        signal.addEventListener("abort", item.onAbort, { once: true });
      }
      let groups = this.pending.get(candles);
      if (!groups) {
        groups = new Map();
        this.pending.set(candles, groups);
      }
      const key = sharedContextKey(context);
      let group = groups.get(key);
      if (!group) {
        group = { candles, context, items: [] };
        groups.set(key, group);
      }
      group.items.push(item);
      this.scheduleFlush();
    });
  }

  private scheduleFlush(): void {
    if (this.flushScheduled) return;
    this.flushScheduled = true;
    // The scheduler enqueues the jobs of one chart update together. Flush
    // after those jobs, before a click can trigger a costly pane layout.
    const schedule = this.options.schedule ?? ((flush) => globalThis.queueMicrotask(flush));
    schedule(() => this.flush());
  }

  private flush(): void {
    this.flushScheduled = false;
    const groups = [...this.pending.values()].flatMap((byContext) => [...byContext.values()]);
    this.pending.clear();
    const maxItems = Math.max(1, Math.floor(this.options.maxItemsPerBatch));
    for (const group of groups) {
      const items = group.items.filter((item) => !item.settled);
      if (items.length === 1 || (items.length > 0 && !this.batchSupported)) {
        for (const item of items) this.enqueueRequest(() => this.sendSingle(group, item));
        continue;
      }
      for (let start = 0; start < items.length; start += maxItems) {
        const chunk = items.slice(start, start + maxItems);
        this.enqueueRequest(() => this.sendBatch(group, chunk));
      }
    }
  }

  private enqueueRequest(run: () => Promise<void>): void {
    this.requestQueue.push(run);
    this.drain();
  }

  private drain(): void {
    const limit = Math.max(1, Math.floor(this.options.maxConcurrentRequests));
    while (this.activeRequests < limit && this.requestQueue.length > 0) {
      const run = this.requestQueue.shift()!;
      this.activeRequests += 1;
      void run()
        .catch(() => undefined)
        .finally(() => {
          this.activeRequests -= 1;
          this.drain();
        });
    }
  }

  private settle(item: BatchItem, response?: IndicatorRuntimeResponse, error?: unknown): void {
    if (item.settled) return;
    item.settled = true;
    if (item.onAbort) item.signal?.removeEventListener("abort", item.onAbort);
    if (error !== undefined) item.reject(error);
    else item.resolve(response!);
  }

  private async sendSingle(group: BatchGroup, item: BatchItem): Promise<void> {
    if (item.settled) return;
    try {
      const response = await this.options.postSingle(
        item.config,
        group.candles,
        group.context,
        item.signal,
      );
      this.settle(item, response);
    } catch (error) {
      this.settle(item, undefined, error);
    }
  }

  private async sendBatch(group: BatchGroup, chunk: BatchItem[]): Promise<void> {
    const items = chunk.filter((item) => !item.settled);
    if (items.length === 0) return;
    if (!this.batchSupported || items.length === 1) {
      // Learned while this batch waited for a request slot.
      for (const item of items) this.enqueueRequest(() => this.sendSingle(group, item));
      return;
    }
    // The shared request is aborted only when every caller has given up.
    const controller = new AbortController();
    const onItemAbort = () => {
      if (items.every((item) => item.settled)) controller.abort();
    };
    for (const item of items) item.signal?.addEventListener("abort", onItemAbort, { once: true });
    try {
      const results = await this.options.postBatch(
        items.map((item) => item.config),
        group.candles,
        group.context,
        controller.signal,
      );
      items.forEach((item, index) => {
        const { status, result, errors, warnings } = results[index];
        if (status >= 200 && status < 300) {
          this.settle(item, { result, errors, warnings });
        } else {
          this.settle(item, undefined, new ApiError(
            status,
            "http_error",
            errors?.[0]?.message ?? `Indicator runtime failed with status ${status}.`,
          ));
        }
      });
    } catch (error) {
      if (this.options.isBatchUnsupported(error)) {
        this.batchSupported = false;
        for (const item of items) this.enqueueRequest(() => this.sendSingle(group, item));
        return;
      }
      for (const item of items) this.settle(item, undefined, error);
    } finally {
      for (const item of items) item.signal?.removeEventListener("abort", onItemAbort);
    }
  }
}
