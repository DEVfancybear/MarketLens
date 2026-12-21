import type { Candle, IndicatorResult, LinePoint } from "@/types";
import { closedBars } from "./formingBar";
import { registerCompactPlot } from "./indicatorSeriesProjection";

export interface IndicatorColumn {
  result: number;
  series: number;
  start: number;
  values?: number[];
  float64Planes?: string;
  colors?: (string | null)[];
  bases?: (number | null)[];
}

// A paginated response can contain tens of thousands of points. Leave a
// task boundary between parsing that JSON and hydrating + publishing it.
// The normal 900-bar window and small live deltas stay synchronous.
export function yieldForIndicatorHistory(
  columns: readonly IndicatorColumn[],
  bars: number,
  scheduler: Pick<Scheduler, "yield"> | undefined = globalThis.scheduler,
): Promise<void> | undefined {
  if (bars <= 900 || !scheduler?.yield) return;
  let points = 0;
  for (const column of columns) {
    points += column.values?.length ?? bars - column.start;
    if (points >= 8_000) return scheduler.yield();
  }
}

// The wire layout groups the low bytes of every price, then the next
// bytes, up to the sign and exponent. Restore the exact IEEE-754 bits.
function unpackPrices(encoded: string, count: number): Float64Array {
  if (count <= 0 || encoded.length !== 4 * Math.ceil(8 * count / 3)) {
    throw new Error("Invalid packed indicator length");
  }
  const decoder = Uint8Array as { fromBase64?(input: string): Uint8Array };
  const raw = decoder.fromBase64?.(encoded) ?? atob(encoded);
  if (raw.length !== 8 * count) throw new Error("Invalid packed indicator length");
  const values = new Float64Array(count);
  const bytes = new Uint8Array(values.buffer);
  const littleEndian = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
  for (let plane = 0; plane < 8; plane++) {
    let offset = littleEndian ? plane : 7 - plane;
    const start = plane * count;
    if (typeof raw === "string") {
      for (let i = start; i < start + count; i++, offset += 8) bytes[offset] = raw.charCodeAt(i);
    } else {
      for (let i = start; i < start + count; i++, offset += 8) bytes[offset] = raw[i];
    }
  }
  return values;
}

// Yield between columns only if hydration used a material part of the frame.
// The response stays private until every plot is ready. A market switch
// while suspended must not publish the old batch into the runtime cache.
export async function restoreHistoryColumns(
  results: { result: IndicatorResult }[], columns: IndicatorColumn[], candles: readonly Candle[],
  signal?: AbortSignal, scheduler: Pick<Scheduler, "yield"> = globalThis.scheduler,
  now: () => number = () => performance.now(),
) {
  let start = now();
  for (const column of columns) {
    signal?.throwIfAborted();
    restoreIndicatorColumns(results, [column], candles);
    if (now() - start >= 3) {
      await scheduler.yield();
      signal?.throwIfAborted();
      start = now();
    }
  }
}

// Rehydrate the exact submitted suffix before publishing any result to the
// runtime cache. Older servers send ordinary point arrays and no columns.
export function restoreIndicatorColumns(
  results: { result: IndicatorResult }[], columns: IndicatorColumn[], candles: readonly Candle[],
) {
  const window = closedBars(candles);
  for (const { result, series, start, values: numeric, float64Planes, colors, bases } of columns) {
    const plot = results[result]?.result.series[series];
    if (!plot || plot.data.length || !Number.isInteger(start) || start < 0 ||
        start > window.length || (numeric != null && float64Planes != null)) {
      throw new Error("Invalid compact indicator data");
    }
    const values = float64Planes == null ? numeric : unpackPrices(float64Planes, window.length - start);
    if (!values || start + values.length !== window.length || (colors && colors.length !== values.length) ||
        (bases && bases.length !== values.length)) {
      throw new Error("Invalid compact indicator data");
    }
    const data = new Array<LinePoint>(values.length);
    for (let i = 0; i < values.length; i++) {
      const point: LinePoint = { time: window[start + i].time, value: values[i] };
      if (!Number.isFinite(point.value) || !Number.isFinite(point.time)) {
        throw new Error("Invalid compact indicator point");
      }
      const color = colors?.[i], base = bases?.[i];
      if (color != null) point.color = color;
      if (base != null) point.base = base;
      data[i] = point;
    }
    registerCompactPlot(data, window);
    plot.data = data;
  }
}

const candleJsonCache = new WeakMap<readonly Candle[], string>();
const candleBlobCache = new WeakMap<readonly Candle[], Blob>();
const closedBlobCache = new WeakMap<readonly Candle[], Blob>();
const deltaPrefixes = new WeakMap<readonly Candle[], { body: Blob; previous: number } | null>();
const candleFragmentCache = new WeakMap<Candle, string>();

// CompressionStream can run deflate on its caller's thread. Share one
// worker and post immutable Blobs, never the full candle object graph.
let encoder: Worker | null | undefined;
let nextId = 0;
const pending = new Map<number, (value: Blob | null) => void>();

function disableEncoder() {
  encoder?.terminate();
  encoder = null;
  for (const finish of pending.values()) finish(null);
  pending.clear();
}

function workerGzip(body: Blob): Promise<Blob | null> | null {
  if (typeof Worker !== "function" || encoder === null) return null;
  if (!encoder) {
    try {
      encoder = new Worker("/indicator-gzip-v1.js");
      encoder.onmessage = ({ data }: MessageEvent<{ id: number; compressed: Blob | null }>) => {
        pending.get(data.id)?.(data.compressed);
      };
      encoder.onerror = (event) => {
        event.preventDefault();
        disableEncoder();
      };
      encoder.onmessageerror = disableEncoder;
    } catch {
      disableEncoder();
      return null;
    }
  }
  const worker = encoder;
  const id = ++nextId;
  return new Promise((resolve) => {
    // A missing worker asset or a stalled worker must not strand requests.
    const timeout = setTimeout(disableEncoder, 500);
    pending.set(id, (value) => {
      clearTimeout(timeout);
      pending.delete(id);
      resolve(value);
    });
    try {
      worker.postMessage({ id, body });
    } catch {
      disableEncoder();
    }
  });
}

async function localGzip(body: Blob): Promise<Blob> {
  const stream = body.stream().pipeThrough(new CompressionStream("gzip"));
  return new Response(stream).blob();
}

// Keep the original JSON for older servers and browsers, small requests,
// or compression failures.
export async function encodeIndicatorRequest(
  body: Blob,
  gzipRequests: boolean,
): Promise<Blob> {
  if (!gzipRequests || body.size < 32 * 1024 || typeof CompressionStream !== "function") return body;
  try {
    const compressed = (await workerGzip(body)) ?? await localGzip(body);
    return compressed.size < body.size ? compressed : body;
  } catch {
    return body;
  }
}

/**
 * JSON of one candle with the fields the backend reads (`pineruntime.Candle`:
 * time and OHLCV; the forming-bar `closed` flag is left out). Candle objects
 * are immutable and shared between snapshots (repository chunks keep every
 * unchanged bar), so a live tick serializes only the bar that changed.
 */
function candleFragment(candle: Candle): string {
  let fragment = candleFragmentCache.get(candle);
  if (fragment === undefined) {
    fragment = JSON.stringify({
      time: candle.time,
      open: candle.open,
      high: candle.high,
      low: candle.low,
      close: candle.close,
      volume: candle.volume,
    });
    candleFragmentCache.set(candle, fragment);
  }
  return fragment;
}

/**
 * JSON for the candle list of an indicator runtime request. Every indicator
 * on a chart posts the same candle array on a live tick, so the array is
 * serialized once and shared instead of once per indicator.
 */
export function indicatorRuntimeCandlesJSON(candles: readonly Candle[]): string {
  let json = candleJsonCache.get(candles);
  if (json === undefined) {
    const fragments = new Array<string>(candles.length);
    for (let index = 0; index < candles.length; index += 1) {
      fragments[index] = candleFragment(candles[index]);
    }
    json = `[${fragments.join(",")}]`;
    candleJsonCache.set(candles, json);
  }
  return json;
}

/** Request body: the other fields as JSON with the shared candle JSON appended. */
export function indicatorRuntimeRequestBody(
  fields: Record<string, unknown>,
  candles: readonly Candle[],
): string {
  const head = JSON.stringify(fields);
  const candlesJSON = indicatorRuntimeCandlesJSON(candles);
  return head === "{}"
    ? `{"candles":${candlesJSON}}`
    : `${head.slice(0, -1)},"candles":${candlesJSON}}`;
}

// Use integer differences only when converting back gives the exact source
// price. Synthetic candles and high precision feeds can always use JSON.
function priceDelta(price: number, previous: number): number {
  const units = Math.round(price * 1e8);
  const delta = units - previous;
  return Number.isSafeInteger(units) && units / 1e8 === price && Number.isSafeInteger(delta)
    ? delta : NaN;
}

function writeDelta(out: number[], index: number, bar: Candle, priorTime: number, previous: number): number {
  const elapsed = bar.time - priorTime;
  if (!Number.isSafeInteger(bar.time) || elapsed <= 0 || !Number.isFinite(bar.volume ?? 0)) return NaN;
  out[index] = elapsed;
  out[index + 1] = priceDelta(bar.open, previous);
  out[index + 2] = priceDelta(bar.high, previous);
  out[index + 3] = priceDelta(bar.low, previous);
  out[index + 4] = priceDelta(bar.close, previous);
  out[index + 5] = bar.volume ?? 0;
  for (let k = index + 1; k <= index + 4; k++) {
    if (Number.isFinite(out[k])) continue;
    // Negative elapsed marks an absolute row. Preserve even single-ULP
    // differences in vendor prices without expanding the entire batch.
    out[index] = -elapsed;
    out[index + 1] = bar.open;
    out[index + 2] = bar.high;
    out[index + 3] = bar.low;
    out[index + 4] = bar.close;
    return [bar.open, bar.high, bar.low, bar.close].every(Number.isFinite) ? 0 : NaN;
  }
  return previous + out[index + 4];
}

function deltaBlob(candles: readonly Candle[]): Blob | null {
  if (!candles.length || candles.length > 5000) return null;
  const base = closedBars(candles);
  const last = base.length - 1;
  let prefix = deltaPrefixes.get(base);
  if (prefix === undefined) {
    const rows = new Array<number>(last * 6);
    let previous = 0;
    for (let i = 0; i < last; i++) {
      previous = writeDelta(rows, i * 6, base[i], base[i - 1]?.time ?? 0, previous);
      if (!Number.isFinite(previous)) {
        deltaPrefixes.set(base, null);
        return null;
      }
    }
    prefix = { body: new Blob(["[", rows.join(","), last ? "," : ""]), previous };
    deltaPrefixes.set(base, prefix);
  }
  const tail: number[] = [];
  if (!prefix || !Number.isFinite(writeDelta(tail, 0, candles[last], base[last - 1]?.time ?? 0, prefix.previous))) return null;
  return new Blob([prefix.body, tail.join(","), "]"]);
}

/**
 * The same body as a Blob. A string body is copied into every `Request`
 * (one ~450 KB copy per indicator per tick); the Blob references one shared
 * candles Blob, so only the small per-indicator head is new.
 */
export function indicatorRuntimeRequestBlob(
  fields: Record<string, unknown>,
  candles: readonly Candle[],
  allowDeltas = false,
): Blob {
  const head = JSON.stringify(fields);
  const start = head === "{}" ? "{" : `${head.slice(0, -1)},`;
  const deltas = allowDeltas && deltaBlob(candles);
  if (deltas) {
    return new Blob([start, '"candleDeltas":', deltas, "}"], { type: "application/json" });
  }
  let candlesBlob = candleBlobCache.get(candles);
  if (!candlesBlob) {
    const base = closedBars(candles);
    let prefix = closedBlobCache.get(base);
    if (!prefix) {
      const parts = base.slice(0, -1).map(candleFragment);
      prefix = new Blob(["[", parts.join(","), parts.length ? "," : ""]);
      closedBlobCache.set(base, prefix);
    }
    const last = candles.at(-1);
    candlesBlob = new Blob([prefix, last ? candleFragment(last) : "", "]"]);
    candleBlobCache.set(candles, candlesBlob);
  }
  return new Blob(
    [start, '"candles":', candlesBlob, "}"],
    { type: "application/json" },
  );
}
