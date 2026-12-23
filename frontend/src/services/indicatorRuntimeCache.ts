import type { Candle, IndicatorConfig, IndicatorFormingColumnColors, IndicatorResult, Timeframe } from "@/types";
import { closedBars, withFormingBar } from "./formingBar";
import { shareIndicatorPrefix } from "./indicatorSeriesProjection";
import {
  computeIndicatorRuntime,
  computeIndicatorRuntimeBatch,
} from "@/services/api/resources/indicatorRuntimeApi";
import { isApiError } from "@/services/api/errors";
import type { IndicatorRuntimeError } from "@/services/api/resources/indicatorRuntimeApi";
import { indicatorCandleWindow } from "@/services/indicatorCandleWindow";
import { hasSameLastBar, lastBarAnswer, withLastBarDrawings, type LastBarAnswer } from "@/services/lastBarDrawings";
import { IndicatorRuntimeBatcher } from "@/services/indicatorRuntimeBatcher";
import { withoutLegacyDashboard } from "@/services/legacyIndicatorDashboard";
import { indicatorHistoryBars } from "@/services/market-data/historyPolicy";
import {
  LatestPerScopeScheduler,
  ScopedLruCache,
} from "@/services/indicatorRuntimeScheduler";
import {
  indicatorRuntimeCacheKey,
  indicatorRuntimeScopeKey,
  canUseLatestIndicatorRuntimeResult,
  normalizeReplayCutoff,
  normalizeReplaySessionId,
  bumpLiveHistoryVersion,
  type IndicatorRuntimeContext,
} from "@/services/indicatorRuntimePolicy";

type Listener = (scope?: string) => void;

// Eight indicators for each chart read ahead: the date-range intervals, two
// favourite intervals and the nearest watchlist rows.
const MAX_ENTRIES = 192;
const MAX_CONCURRENT_RUNTIME_REQUESTS = 4;
// The backend's batch limit. While batches are available every indicator of
// an update may start at once so they share one request; the HTTP limit above
// still applies to the requests.
const MAX_RUNTIME_BATCH_ITEMS = 32;
const MAX_LIVE_RESULTS_PER_SCOPE = 1;
const MAX_REPLAY_RESULTS_PER_SCOPE = 4;
const FAILURE_RETRY_MS = 15_000;
const MAX_OBJECT_SEGMENTS_PER_HANDLE = 3;

const cache = new ScopedLruCache<IndicatorResult>(MAX_ENTRIES);
const inflight = new Map<string, Promise<void>>();
const failedAt = new Map<string, number>();
/** Why the last run of a scope's script failed; kept through the retries, until a run succeeds. */
const scriptErrors = new Map<string, string>();
interface ReplayAnswer extends LastBarAnswer {
  runtimeKey: string;
}
interface LatestRuntimeResult {
  result: IndicatorResult;
  closed?: readonly Candle[];
  replaySessionId?: string;
  replayCutoff?: number;
  /** In Replay: this answer, and the newest one for another last bar. */
  answer?: ReplayAnswer;
  otherAnswer?: ReplayAnswer;
}

const latestByScope = new Map<string, LatestRuntimeResult>();
interface PendingRuntimeRequest {
  config: IndicatorConfig;
  candles: readonly Candle[];
  context?: IndicatorRuntimeContext;
  runtimeKey: string;
  scope: string;
  requestGeneration: number;
}

const scheduledKeys = new Set<string>();
const abortControllers = new Map<string, AbortController>();
const runtimeScopeByKey = new Map<string, string>();
const retainedScopeRefs = new Map<string, number>();
const listeners = new Set<Listener>();
let generation = 0;
const runtimeBatcher = new IndicatorRuntimeBatcher({
  maxConcurrentRequests: MAX_CONCURRENT_RUNTIME_REQUESTS,
  maxItemsPerBatch: MAX_RUNTIME_BATCH_ITEMS,
  postBatch: computeIndicatorRuntimeBatch,
  postSingle: computeIndicatorRuntime,
  // An older backend has no batch route: keep using /compute.
  isBatchUnsupported: (error) =>
    isApiError(error) && (error.status === 404 || error.status === 405),
});
const runtimeScheduler = new LatestPerScopeScheduler<PendingRuntimeRequest>({
  // Without batches, a task is a request: keep the newest candles of a waiting
  // scope in the scheduler instead of queuing older ones behind the HTTP limit.
  maxConcurrent: () =>
    runtimeBatcher.batchesSupported
      ? MAX_RUNTIME_BATCH_ITEMS
      : MAX_CONCURRENT_RUNTIME_REQUESTS,
  run: executeRuntimeRequest,
  onSettled: (task) => notify(task.scope),
});

export type { IndicatorRuntimeContext } from "@/services/indicatorRuntimePolicy";

function notify(scope?: string) {
  for (const listener of listeners) listener(scope);
}

function rememberFailure(scope: string, requestGeneration: number) {
  const timestamp = Date.now();
  failedAt.delete(scope);
  failedAt.set(scope, timestamp);
  while (failedAt.size > MAX_ENTRIES) {
    const oldest = failedAt.keys().next().value as string | undefined;
    if (!oldest) break;
    failedAt.delete(oldest);
  }
  globalThis.setTimeout(() => {
    if (requestGeneration !== generation || failedAt.get(scope) !== timestamp) return;
    failedAt.delete(scope);
    notify(scope);
  }, FAILURE_RETRY_MS);
}

function touchResult<T>(target: Map<string, T>, key: string, result: T) {
  target.delete(key);
  target.set(key, result);
  while (target.size > MAX_ENTRIES) {
    const oldest = target.keys().next().value as string | undefined;
    if (!oldest) break;
    target.delete(oldest);
  }
}

function readResult<T>(target: Map<string, T>, key: string): T | null {
  const result = target.get(key);
  if (!result) return null;
  target.delete(key);
  target.set(key, result);
  return result;
}

function resultEntriesForScope(context?: IndicatorRuntimeContext): number {
  const isReplay =
    normalizeReplaySessionId(context?.replaySessionId) != null ||
    normalizeReplayCutoff(context?.replayCutoff) != null;
  return isReplay
    ? MAX_REPLAY_RESULTS_PER_SCOPE
    : MAX_LIVE_RESULTS_PER_SCOPE;
}

function objectSegmentParts(key: string): { handle: string; segment: number } | null {
  const match = key.match(/^(.+)_(\d+)$/);
  return match ? { handle: match[1], segment: Number(match[2]) } : null;
}

function recentObjectSegmentFloor(items: Array<{ key: string }>): Record<string, number> {
  const byHandle = new Map<string, Set<number>>();
  for (const item of items) {
    const parsed = objectSegmentParts(item.key);
    if (!parsed || !Number.isFinite(parsed.segment)) continue;
    const segments = byHandle.get(parsed.handle) ?? new Set<number>();
    segments.add(parsed.segment);
    byHandle.set(parsed.handle, segments);
  }
  const floors: Record<string, number> = {};
  for (const [handle, segments] of byHandle) {
    const sorted = [...segments].sort((a, b) => a - b);
    if (sorted.length > MAX_OBJECT_SEGMENTS_PER_HANDLE) {
      floors[handle] = sorted[sorted.length - MAX_OBJECT_SEGMENTS_PER_HANDLE];
    }
  }
  return floors;
}

function limitObjectSegments(result: IndicatorResult): IndicatorResult {
  const floors = recentObjectSegmentFloor([...result.series, ...(result.labels ?? [])]);
  if (Object.keys(floors).length === 0) return result;
  const keep = (key: string) => {
    const parsed = objectSegmentParts(key);
    return !parsed || floors[parsed.handle] == null || parsed.segment >= floors[parsed.handle];
  };
  return {
    ...result,
    series: result.series.filter((series) => keep(series.key)),
    labels: result.labels?.filter((label) => keep(label.key)),
  };
}

/**
 * Pine runs a script from the first bar of the accessible dataset, so a moving
 * average or an oscillator on a short chart (production 1m: ~900 bars) needs older bars to
 * match TradingView. The request asks the server for that many bars in total
 * (`historyContextBars`): it prepends them from the symbol's feed, only for
 * scripts that depend on them, and answers for the posted bars alone. The
 * browser used to download them (GET history limit=5000) and post them with
 * every computation, ~500 KB up and ~730 KB back once a second per chart.
 */
function withHistoryContext(
  config: IndicatorConfig,
  candles: readonly Candle[],
  context?: IndicatorRuntimeContext,
): IndicatorRuntimeContext | undefined {
  if (config.requiresHistoryContext === false || !context?.symbol || !context.timeframe) {
    return context;
  }
  // A Replay session without a valid cutoff computes only on its own bars.
  if (
    normalizeReplaySessionId(context.replaySessionId) != null &&
    normalizeReplayCutoff(context.replayCutoff) == null
  ) {
    return context;
  }
  const targetBars = indicatorHistoryBars(context.timeframe);
  if (candles.length >= targetBars) return context;
  return { ...context, historyContextBars: targetBars };
}

export function subscribeIndicatorRuntimeCache(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function isAbortError(error: unknown): boolean {
  if (!error) return false;
  if (error instanceof DOMException) return error.name === "AbortError";
  return (error as { name?: string }).name === "AbortError";
}

function cancelRuntimeScope(scope: string): void {
  const pending = runtimeScheduler.cancel(scope);
  if (pending) scheduledKeys.delete(pending.runtimeKey);
  for (const [runtimeKey, runtimeScope] of runtimeScopeByKey) {
    if (runtimeScope !== scope) continue;
    abortControllers.get(runtimeKey)?.abort();
  }
  failedAt.delete(scope);
  scriptErrors.delete(scope);
}

/**
 * Keep runtime work alive only while at least one mounted chart is using a
 * scope. The reference count matters for multi-pane layouts where the same
 * symbol/indicator can be visible in more than one pane.
 */
export function retainIndicatorRuntimeScopes(
  scopes: Iterable<string>,
): () => void {
  const retained = [...new Set(scopes)];
  for (const scope of retained) {
    retainedScopeRefs.set(scope, (retainedScopeRefs.get(scope) ?? 0) + 1);
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    for (const scope of retained) {
      const next = (retainedScopeRefs.get(scope) ?? 1) - 1;
      if (next > 0) {
        retainedScopeRefs.set(scope, next);
      } else {
        retainedScopeRefs.delete(scope);
        // React releases the previous list before retaining the next one.
        // Let the same commit reclaim unchanged indicators and their requests.
        queueMicrotask(() => {
          if (!retainedScopeRefs.has(scope)) cancelRuntimeScope(scope);
        });
      }
    }
  };
}

/**
 * An authoritative MT5 refresh rewrote bars of this series: recompute its live
 * indicators (the runtime cache key carries the history version).
 */
export function invalidateIndicatorHistoryContext(symbol: string, timeframe: Timeframe): void {
  bumpLiveHistoryVersion(symbol, timeframe);
  notify();
}

/** The forming column's colour for `value` (same rule as the Go runtime's ColumnColors). */
export function formingColumnColor(rule: IndicatorFormingColumnColors, value: number): string {
  const grows = rule.previous != null && rule.previous < value;
  if (value >= 0) return grows ? rule.growAbove : rule.fallAbove;
  return grows ? rule.growBelow : rule.fallBelow;
}

// Always evaluate against the original server response, never a previous
// tick. This prevents both drift and accidentally advancing a recurrence
// multiple times within one bar. No plan means ordinary Pine execution.
function continueLiveResult(scope: string, key: string, candles: readonly Candle[]): IndicatorResult | null {
  const seed = latestByScope.get(scope);
  const plan = seed?.result.forming;
  if (!seed || !plan || seed.closed !== closedBars(candles) || seed.replaySessionId || seed.replayCutoff != null) return null;
  const bar = candles.at(-1);
  if (!bar || bar.time !== plan.time) return null;
  const series = [];
  for (const plot of seed.result.series) {
    const last = plot.data.at(-1);
    if (!last || last.time !== bar.time || !Number.isFinite(last.value)) return null;
    let value: number;
    if (plan.session) {
      const volume = bar.volume ?? 0;
      const total = plan.session.volume + volume;
      const price = (bar.high + bar.low + bar.close) / 3;
      value = total > 0 ? (plan.session.priceVolume + price * volume) / total : price;
    } else {
      const weight = plan.closeWeights?.[series.length];
      if (weight == null) return null;
      value = last.value + (bar.close - plan.close) * weight;
    }
    if (!Number.isFinite(value)) return null;
    const column: IndicatorFormingColumnColors | null | undefined = plan.columns?.[series.length];
    const color: string | undefined = column ? formingColumnColor(column, value) : last.color;
    series.push(value === last.value && color === last.color ? plot : {
      ...plot, data: withFormingBar(plot.data, { ...last, value, ...(color !== undefined ? { color } : {}) }),
    });
  }
  const result = { ...seed.result, series };
  cache.set(key, scope, result, MAX_LIVE_RESULTS_PER_SCOPE);
  return result;
}

function scriptErrorText(errors: readonly IndicatorRuntimeError[]): string {
  const { line, message } = errors[0];
  // As the runtime itself writes the errors it finds while running.
  return line ? `line ${line}: ${message}` : message;
}

/** Why an indicator shows nothing (or its last good result): the error its script ended with. */
export function getIndicatorRuntimeError(
  config: IndicatorConfig,
  context?: IndicatorRuntimeContext,
): string | undefined {
  return scriptErrors.get(indicatorRuntimeScopeKey(config, context));
}

export function getCachedIndicatorRuntimeResult(
  config: IndicatorConfig,
  candles: readonly Candle[],
  context?: IndicatorRuntimeContext,
): IndicatorResult | null {
  const key = indicatorRuntimeCacheKey(config, candles, context);
  const exact = cache.getEntry(key);
  if (exact) {
    // The next tick changes the exact key. Keep the live fallback just as
    // recent as this hit, even when other intervals finish in the meantime.
    // Never promote a Replay result or reconstruct a forming-bar seed.
    if (context?.replaySessionId == null && context?.replayCutoff == null &&
        !readResult(latestByScope, exact.scope)) {
      touchResult(latestByScope, exact.scope, { result: exact.value });
    }
    return exact.value;
  }
  const scope = indicatorRuntimeScopeKey(config, context);
  const latest = readResult(latestByScope, scope);
  if (!latest || !canUseLatestIndicatorRuntimeResult(context, latest)) return null;
  return continueLiveResult(scope, key, candles) ?? latest.result;
}

export function computeIndicator(
  config: IndicatorConfig,
  candles: readonly Candle[],
  context?: IndicatorRuntimeContext,
): IndicatorResult {
  return getCachedIndicatorRuntimeResult(config, candles, context) ?? emptyResultFor(config);
}

// One empty result per config object, so a pending indicator does not look
// like a new result to identity-based memos on every tick.
const emptyResults = new WeakMap<IndicatorConfig, IndicatorResult>();

function emptyResultFor(config: IndicatorConfig): IndicatorResult {
  let empty = emptyResults.get(config);
  if (!empty) {
    empty = { id: config.id, series: [] };
    emptyResults.set(config, empty);
  }
  return empty;
}

// Keep only IDs and keys here. The normal bounded runtime cache owns the data.
// A preview ID may be consumed once. Two added instances must stay independent.
const catalogInstances = new Map<string, { id: string; previewKey?: string }>();

export function prepareCatalogIndicator(
  config: IndicatorConfig,
  candles: readonly Candle[],
  context: IndicatorRuntimeContext,
  intent: "preview" | "add",
): IndicatorConfig {
  if (
    !candles.length || !context.symbol || !context.timeframe ||
    context.replaySessionId != null || context.replayCutoff != null ||
    config.scriptId || config.sourceCode
  ) return config;

  const previous = catalogInstances.get(config.type);
  let next = config;
  if (previous) {
    // Substitute only the instance ID. A different chart, input, history
    // generation or candle snapshot must miss, even if the type is identical.
    const candidate = { ...config, id: previous.id };
    const key = indicatorRuntimeCacheKey(candidate, candles, context);
    if (previous.previewKey === key) {
      next = candidate;
    } else {
      const result = cache.get(key);
      if (result) {
        const scope = indicatorRuntimeScopeKey(config, context);
        const copy = { ...result, id: config.id };
        cache.set(indicatorRuntimeCacheKey(config, candles, context), scope, copy, MAX_LIVE_RESULTS_PER_SCOPE);
        touchResult(latestByScope, scope, { result: copy });
      }
    }
  }
  touchResult(catalogInstances, config.type, {
    id: next.id,
    previewKey: intent === "preview" ? indicatorRuntimeCacheKey(next, candles, context) : undefined,
  });
  // A failed speculative request must not impose a retry delay on a click.
  if (intent === "add") failedAt.delete(indicatorRuntimeScopeKey(next, context));
  ensureIndicatorRuntimeResult(next, candles, context);
  return next;
}

/**
 * Makes a Replay answer the scope's latest one. It and an answer for another last bar show each other what the
 * script draws for its last bar alone; both keep the note, for a step back may show either again.
 */
function rememberReplayAnswer(
  scope: string, runtimeKey: string, result: IndicatorResult, candles: readonly Candle[], context: IndicatorRuntimeContext, cutoff: number,
): IndicatorResult {
  const latest = latestByScope.get(scope);
  const answer: ReplayAnswer = { ...lastBarAnswer(result, candles, cutoff), runtimeKey };
  const other = latest?.answer && !hasSameLastBar(latest.answer, answer) ? latest.answer : latest?.otherAnswer;
  if (other && !hasSameLastBar(other, answer)) {
    answer.result = withLastBarDrawings(answer, other);
    const noted = withLastBarDrawings(other, answer);
    if (noted !== other.result && cache.has(other.runtimeKey)) cache.set(other.runtimeKey, scope, noted, resultEntriesForScope(context));
    other.result = noted;
  }
  if (answer.result !== result || !cache.has(runtimeKey)) cache.set(runtimeKey, scope, answer.result, resultEntriesForScope(context));
  touchResult(latestByScope, scope, {
    result: answer.result,
    replaySessionId: normalizeReplaySessionId(context.replaySessionId),
    replayCutoff: cutoff,
    answer,
    otherAnswer: other,
  });
  return answer.result;
}

export function ensureIndicatorRuntimeResult(
  config: IndicatorConfig,
  candles: readonly Candle[],
  context?: IndicatorRuntimeContext,
): void {
  if (candles.length === 0) return;
  // Never let a malformed/missing Replay snapshot degrade into an unbounded
  // runtime request. The chart will render an empty result until a valid
  // backend-owned `visibleThrough` arrives.
  if (
    normalizeReplaySessionId(context?.replaySessionId) &&
    normalizeReplayCutoff(context?.replayCutoff) == null
  ) {
    return;
  }
  const scope = indicatorRuntimeScopeKey(config, context);
  const lastFailure = failedAt.get(scope);
  if (lastFailure != null && Date.now() - lastFailure < FAILURE_RETRY_MS) return;
  failedAt.delete(scope);

  const runtimeKey = indicatorRuntimeCacheKey(config, candles, context);
  const cutoff = normalizeReplayCutoff(context?.replayCutoff);
  const known = cutoff == null ? undefined : cache.get(runtimeKey);
  if (known) {
    // Back at a bar shown before: the next steps go on from its answer, not from a later one that may not be shown.
    if (latestByScope.get(scope)?.result !== known) rememberReplayAnswer(scope, runtimeKey, known, candles, context!, cutoff!);
    return;
  }
  if (cache.has(runtimeKey) || scheduledKeys.has(runtimeKey) || inflight.has(runtimeKey)) return;
  if (continueLiveResult(scope, runtimeKey, candles)) return;
  const requestGeneration = generation;
  const request: PendingRuntimeRequest = {
    config,
    candles,
    context,
    runtimeKey,
    scope,
    requestGeneration,
  };
  scheduledKeys.add(runtimeKey);
  const replaced = runtimeScheduler.enqueue(scope, request);
  if (replaced) scheduledKeys.delete(replaced.runtimeKey);
}

/**
 * Start the results of `configs` (every kind of indicator: built-in, Pine,
 * overlay or pane) for a chart that is about to show `candles`, and resolve
 * once each has something to draw (its result or the scope's latest one), its
 * request settled without one, or `maxWaitMs` passed. Null when all can draw
 * now. A symbol switch waits for this so the indicator panes change in the
 * same frame as the candles instead of staying empty until the server answers.
 */
export function prepareIndicatorRuntimeResults(
  configs: readonly IndicatorConfig[],
  candles: readonly Candle[],
  context: IndicatorRuntimeContext | undefined,
  maxWaitMs: number,
  purpose: "prefetch" | "display" = "prefetch",
  signal?: AbortSignal,
): Promise<void> | null {
  if (signal?.aborted || candles.length === 0 || maxWaitMs <= 0) return null;
  const pending = new Set<string>();
  for (const config of configs) {
    if (config.visible === false) continue;
    // A pick catches up the quote just before publishing the market. A plot
    // we can already display must not start a batch on the pre-catch-up
    // snapshot. The mounted chart checks the published snapshot instead.
    if (purpose === "display" && getCachedIndicatorRuntimeResult(config, candles, context)) continue;
    ensureIndicatorRuntimeResult(config, candles, context);
    if (getCachedIndicatorRuntimeResult(config, candles, context)) continue;
    const runtimeKey = indicatorRuntimeCacheKey(config, candles, context);
    // Nothing queued (a recent failure): there is nothing to wait for.
    if (scheduledKeys.has(runtimeKey) || inflight.has(runtimeKey)) {
      pending.add(indicatorRuntimeScopeKey(config, context));
    }
  }
  if (pending.size === 0) return null;
  return new Promise((resolve) => {
    const finish = () => {
      globalThis.clearTimeout(timer);
      signal?.removeEventListener("abort", finish);
      unsubscribe();
      resolve();
    };
    const timer = globalThis.setTimeout(finish, maxWaitMs);
    const unsubscribe = subscribeIndicatorRuntimeCache((scope) => {
      if (scope == null) return;
      pending.delete(scope);
      if (pending.size === 0) finish();
    });
    // A superseded range releases only its wait. Other panes can still
    // share the same request and use its eventual result.
    signal?.addEventListener("abort", finish, { once: true });
  });
}

/**
 * What `configs` have for `candles`: "drawn" when each has a result to draw, "pending" while one is on
 * its way, "missing" when there is nothing to wait for (a script that fails).
 */
export function indicatorRuntimeState(
  configs: readonly IndicatorConfig[],
  candles: readonly Candle[],
  context?: IndicatorRuntimeContext,
): "drawn" | "pending" | "missing" {
  const without = configs.filter((config) =>
    config.visible !== false && !getCachedIndicatorRuntimeResult(config, candles, context));
  if (without.length === 0) return "drawn";
  return without.some((config) => {
    const key = indicatorRuntimeCacheKey(config, candles, context);
    return scheduledKeys.has(key) || inflight.has(key);
  }) ? "pending" : "missing";
}

function executeRuntimeRequest(request: PendingRuntimeRequest): Promise<void> {
  const {
    config,
    candles,
    context,
    runtimeKey,
    scope,
    requestGeneration,
  } = request;
  if (requestGeneration !== generation || continueLiveResult(scope, runtimeKey, candles)) {
    scheduledKeys.delete(runtimeKey);
    return Promise.resolve();
  }

  const controller = new AbortController();
  abortControllers.set(runtimeKey, controller);
  runtimeScopeByKey.set(runtimeKey, scope);
  let promise: Promise<void>;
  promise = runtimeBatcher
    .compute(
      config,
      indicatorCandleWindow(candles, context?.timeframe),
      withHistoryContext(config, candles, context),
      controller.signal,
    )
    .then((response) => {
      if (requestGeneration !== generation) return;
      if (response.errors.length === 0) {
        let result = limitObjectSegments(withoutLegacyDashboard(response.result));
        failedAt.delete(scope);
        scriptErrors.delete(scope);
        const cutoff = normalizeReplayCutoff(context?.replayCutoff);
        if (cutoff != null) {
          rememberReplayAnswer(scope, runtimeKey, result, candles, context!, cutoff);
          return;
        }
        const previous = latestByScope.get(scope)?.result;
        if (previous && !context?.replaySessionId) {
          const series = result.series.map((plot, index) => {
            const prior = previous.series[index];
            if (!prior || prior.key !== plot.key) return plot;
            const data = shareIndicatorPrefix(prior.data, plot.data);
            return data === plot.data ? plot : { ...plot, data };
          });
          result = { ...result, series };
        }
        cache.set(
          runtimeKey,
          scope,
          result,
          resultEntriesForScope(context),
        );
        // Requests for a scope are serialized. An older live result is a safe
        // temporary fallback while the newest pending candle snapshot runs;
        // Replay reads still pass through the causal cutoff guard below.
        touchResult(latestByScope, scope, {
          result,
          closed: result.forming ? closedBars(candles) : undefined,
          replaySessionId: normalizeReplaySessionId(context?.replaySessionId),
        });
      } else if (!controller.signal.aborted) {
        touchResult(scriptErrors, scope, scriptErrorText(response.errors));
        rememberFailure(scope, requestGeneration);
      }
    })
    .catch((error) => {
      if (
        requestGeneration === generation &&
        !controller.signal.aborted &&
        !isAbortError(error)
      ) {
        // The run's own time limit. A lost connection says nothing about the script.
        if (isApiError(error) && error.status === 408) {
          touchResult(scriptErrors, scope, "The script took too long to run");
        }
        rememberFailure(scope, requestGeneration);
      }
    })
    .finally(() => {
      scheduledKeys.delete(runtimeKey);
      if (inflight.get(runtimeKey) === promise) inflight.delete(runtimeKey);
      if (abortControllers.get(runtimeKey) === controller) {
        abortControllers.delete(runtimeKey);
      }
      if (runtimeScopeByKey.get(runtimeKey) === scope) {
        runtimeScopeByKey.delete(runtimeKey);
      }
    });
  inflight.set(runtimeKey, promise);
  return promise;
}
