import type { Candle, IndicatorConfig, Timeframe } from "@/types";
import { closedBars } from "./formingBar";
import { indicatorHistoryBars } from "./market-data/historyPolicy";

export interface IndicatorRuntimeContext {
  symbol?: string;
  timeframe?: Timeframe;
  /** Pine `syminfo.type`, sourced from the backend-owned market catalog. */
  symbolType?: string;
  /** Pine `syminfo.mintick`, sourced from the active provider symbol. */
  mintick?: number;
  /** Exchange timezone (Pine syminfo.timezone); never the chart display zone. */
  timezone?: string;
  /** Backend Replay session identity. Omitted for the live chart. */
  replaySessionId?: string;
  /** Latest candle timestamp that an indicator is allowed to observe. */
  replayCutoff?: number;
  /**
   * Bars the script should see in total: the server prepends older feed bars
   * when the posted candles are fewer (`indicatorRuntimeCache.withHistoryContext`).
   */
  historyContextBars?: number;
}

/**
 * Runtime context of a live (not Replay) chart on `symbol`. Every reader that
 * prepares results for the chart (PriceChart, the watchlist's switch) builds
 * it here, so their scope and cache keys match.
 */
export function liveIndicatorRuntimeContext(
  symbol: string,
  timeframe: Timeframe,
  market?: { assetClass?: string; tickSize?: number },
): IndicatorRuntimeContext {
  return {
    symbol,
    timeframe,
    symbolType: market?.assetClass,
    mintick: market?.tickSize,
    // syminfo.timezone is the exchange zone, never the chart display zone:
    // it sets Pine day/week boundaries (session anchors, daily-timeframe requests).
    // The catalog has no exchange zone, so the backend keeps the broker
    // calendar of the bar timestamps.
  };
}

/** The Replay of a chart, and the last bar that indicators may know. */
export interface ChartReplayCursor {
  sessionId: string;
  cutoff: number | undefined;
}

/** Runtime context of a chart, which may show a Replay. */
export function chartIndicatorRuntimeContext(
  symbol: string,
  timeframe: Timeframe,
  market: { assetClass?: string; tickSize?: number } | undefined,
  replay: ChartReplayCursor | null,
): IndicatorRuntimeContext {
  const context = liveIndicatorRuntimeContext(symbol, timeframe, market);
  if (!replay) return context;
  const { sessionId: replaySessionId, cutoff } = replay;
  return cutoff == null ? { ...context, replaySessionId } : { ...context, replaySessionId, replayCutoff: cutoff };
}

/**
 * Bars the server may read ahead for `indicators` while it answers a history
 * read (`contextBars`), undefined when none of them looks past the chart.
 */
export function indicatorContextBars(
  indicators: readonly IndicatorConfig[], timeframe: Timeframe,
): number | undefined {
  return indicators.some((config) => config.visible !== false && config.requiresHistoryContext !== false)
    ? indicatorHistoryBars(timeframe)
    : undefined;
}

export interface IndicatorRuntimeScopeSnapshot {
  signature: string;
  scopes: ReadonlySet<string>;
}

const liveHistoryVersions = new Map<string, number>();
const candleSignatureCache = new WeakMap<readonly Candle[], string>();
const closedCandleHashes = new WeakMap<readonly Candle[], { hash: number; firstTime: number }>();
const signatureFloat = new Float64Array(1);
const signatureWords = new Uint32Array(signatureFloat.buffer);
/** Hash word for an absent value (e.g. no volume), distinct from any number's bits. */
const MISSING_VALUE_WORD = 0x9e3779b9;

function liveHistoryKey(symbol: string, timeframe: Timeframe): string {
  return `${symbol.trim().toUpperCase()}:${timeframe}`;
}

/** Bump the live history generation so indicators cannot reuse warm-up data. */
export function bumpLiveHistoryVersion(symbol: string, timeframe: Timeframe): number {
  const key = liveHistoryKey(symbol, timeframe);
  const next = (liveHistoryVersions.get(key) ?? 0) + 1;
  liveHistoryVersions.set(key, next);
  return next;
}

export function liveHistoryVersion(symbol: string, timeframe: Timeframe): number {
  return liveHistoryVersions.get(liveHistoryKey(symbol, timeframe)) ?? 0;
}

/**
 * Replay timestamps are part of the data contract, rather than a UI hint.
 * Keep malformed values out of cache keys and request payloads so a failed
 * replay snapshot cannot accidentally turn into an unbounded live request.
 */
export function normalizeReplayCutoff(value: unknown): number | undefined {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value <= 0 ||
    value > 253_402_300_799
  ) {
    return undefined;
  }
  return value;
}

export function normalizeReplaySessionId(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim();
  return normalized || undefined;
}

/** Convert the Replay API's RFC3339 `visibleThrough` value to UNIX seconds. */
export function replayCutoffFromVisibleThrough(value: unknown): number | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  const milliseconds = Date.parse(value);
  if (!Number.isFinite(milliseconds)) return undefined;
  return normalizeReplayCutoff(Math.floor(milliseconds / 1000));
}

export function stableIndicatorRuntimeJSON(value: unknown): string {
  if (value == null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map(stableIndicatorRuntimeJSON).join(",")}]`;
  }
  return `{${Object.entries(value as Record<string, unknown>)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, item]) => `${JSON.stringify(key)}:${stableIndicatorRuntimeJSON(item)}`)
    .join(",")}}`;
}

export function indicatorRuntimeHash(input: string): string {
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function mixSignatureValue(hash: number, value: number | undefined): number {
  if (typeof value !== "number") {
    return Math.imul(hash ^ MISSING_VALUE_WORD, 16777619);
  }
  signatureFloat[0] = value;
  const mixed = Math.imul(hash ^ signatureWords[0], 16777619);
  return Math.imul(mixed ^ signatureWords[1], 16777619);
}

export function indicatorCandleSignature(candles: readonly Candle[]): string {
  const cached = candleSignatureCache.get(candles);
  if (cached) return cached;
  const last = candles[candles.length - 1];
  if (!last) {
    candleSignatureCache.set(candles, "empty");
    return "empty";
  }
  // Preserve the exact FNV hash. Resume immediately before the forming
  // candle on ticks that share an immutable closed prefix.
  const base = closedBars(candles);
  const prefix = closedCandleHashes.get(base);
  const firstTime = prefix?.firstTime ?? base[0].time;
  let contentHash = prefix?.hash ?? 2166136261;
  for (let index = prefix == null ? 0 : candles.length - 1; index < candles.length; index++) {
    const forming = index === candles.length - 1;
    if (forming && prefix == null) closedCandleHashes.set(base, { hash: contentHash, firstTime });
    const candle = forming ? last : base[index];
    contentHash = mixSignatureValue(contentHash, candle.time);
    contentHash = mixSignatureValue(contentHash, candle.open);
    contentHash = mixSignatureValue(contentHash, candle.high);
    contentHash = mixSignatureValue(contentHash, candle.low);
    contentHash = mixSignatureValue(contentHash, candle.close);
    contentHash = mixSignatureValue(contentHash, candle.volume);
  }
  const signature = [
    candles.length,
    firstTime,
    last.time,
    (contentHash >>> 0).toString(36),
  ].join(":");
  candleSignatureCache.set(candles, signature);
  return signature;
}

/**
 * Indicator configs are replaced, never mutated (`updateIndicatorAtom`
 * spreads a new object), so the config hash is cached per object: the scope
 * key is resolved for every indicator on every render and tick.
 */
const configHashCache = new WeakMap<IndicatorConfig, string>();

function indicatorConfigHash(config: IndicatorConfig): string {
  let hash = configHashCache.get(config);
  if (hash === undefined) {
    hash = indicatorRuntimeHash(stableIndicatorRuntimeJSON(config));
    configHashCache.set(config, hash);
  }
  return hash;
}

export function indicatorRuntimeScopeKey(
  config: IndicatorConfig,
  context?: IndicatorRuntimeContext,
): string {
  const replaySessionId = normalizeReplaySessionId(context?.replaySessionId);
  const replayCutoff = normalizeReplayCutoff(context?.replayCutoff);
  const runtimeMode = replaySessionId
    ? `replay:${replaySessionId}`
    : replayCutoff != null
      ? "replay:unsessioned"
      : "live";
  const historyVersion = runtimeMode === "live" && context?.symbol && context.timeframe
    ? liveHistoryVersion(context.symbol, context.timeframe)
    : undefined;
  return [
    config.id,
    config.type,
    indicatorConfigHash(config),
    context?.symbol ?? "",
    context?.timeframe ?? "",
    context?.symbolType ?? "",
    context?.mintick ?? "",
    context?.timezone ?? "",
    // Keep the cutoff out of the scope key so a forward Replay can safely use
    // the previous result as a temporary fallback. The exact candle cache key
    // below still includes the cutoff. Session identity keeps live and Replay
    // results (and separate Replay sessions) isolated from one another.
    runtimeMode,
    ...(historyVersion != null ? [`history:${historyVersion}`] : []),
  ].join("|");
}

/**
 * Resolve the currently active runtime scopes while preserving Set identity
 * until a scope key actually changes. Live history generations are global
 * policy state, so callers must evaluate this on every render rather than
 * memoizing only from config/context object identity.
 */
export function resolveIndicatorRuntimeScopeSnapshot(
  configs: readonly IndicatorConfig[],
  context?: IndicatorRuntimeContext,
  previous?: IndicatorRuntimeScopeSnapshot,
): IndicatorRuntimeScopeSnapshot {
  const keys = [...new Set(
    configs.map((config) => indicatorRuntimeScopeKey(config, context)),
  )].sort();
  const signature = JSON.stringify(keys);
  if (previous?.signature === signature) return previous;
  return { signature, scopes: new Set(keys) };
}

export function indicatorRuntimeCacheKey(
  config: IndicatorConfig,
  candles: readonly Candle[],
  context?: IndicatorRuntimeContext,
): string {
  return [
    indicatorRuntimeScopeKey(config, context),
    `cutoff:${normalizeReplayCutoff(context?.replayCutoff) ?? ""}`,
    indicatorCandleSignature(candles),
  ].join("|");
}

/**
 * Decide whether a cached result is safe as a temporary render fallback.
 *
 * A result computed at an earlier Replay cutoff is causal for a later cutoff,
 * but the reverse is a look-ahead leak. Live and Replay sessions are always
 * isolated, as are two different Replay session ids.
 */
export function canUseLatestIndicatorRuntimeResult(
  requested?: Pick<IndicatorRuntimeContext, "replaySessionId" | "replayCutoff">,
  cached?: Pick<IndicatorRuntimeContext, "replaySessionId" | "replayCutoff">,
): boolean {
  const requestedSession = normalizeReplaySessionId(requested?.replaySessionId);
  const cachedSession = normalizeReplaySessionId(cached?.replaySessionId);
  if (requestedSession !== cachedSession) return false;

  const requestedCutoff = normalizeReplayCutoff(requested?.replayCutoff);
  const cachedCutoff = normalizeReplayCutoff(cached?.replayCutoff);
  // A Replay session without two valid cutoffs is not a causal fallback.
  // The request path fails closed in this state as well.
  if (requestedSession && (requestedCutoff == null || cachedCutoff == null)) return false;
  // A live result must never be replaced by an unsessioned Replay result, and
  // vice versa. Two ordinary live contexts remain compatible.
  if (requestedCutoff == null || cachedCutoff == null) return requestedCutoff == null && cachedCutoff == null;
  return cachedCutoff <= requestedCutoff;
}
