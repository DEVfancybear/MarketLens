import type { Candle, IndicatorResult, LinePoint } from "@/types";
import { closedBars } from "./formingBar";
import { registerCompactPlot } from "./indicatorSeriesProjection";

export interface IndicatorColumn {
  result: number;
  series: number;
  start: number;
  values: number[];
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
    points += column.values.length;
    if (points >= 8_000) return scheduler.yield();
  }
}

// Rehydrate the exact submitted suffix before publishing any result to the
// runtime cache. Older servers send ordinary point arrays and no columns.
export function restoreIndicatorColumns(
  results: { result: IndicatorResult }[], columns: IndicatorColumn[], candles: readonly Candle[],
) {
  const window = closedBars(candles);
  for (const { result, series, start, values, colors, bases } of columns) {
    const plot = results[result]?.result.series[series];
    if (!plot || plot.data.length || !Number.isInteger(start) || start < 0 ||
        start + values.length !== window.length || (colors && colors.length !== values.length) ||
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

/**
 * The same body as a Blob. A string body is copied into every `Request`
 * (one ~450 KB copy per indicator per tick); the Blob references one shared
 * candles Blob, so only the small per-indicator head is new.
 */
export function indicatorRuntimeRequestBlob(
  fields: Record<string, unknown>,
  candles: readonly Candle[],
): Blob {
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
  const head = JSON.stringify(fields);
  return new Blob(
    [head === "{}" ? "{" : `${head.slice(0, -1)},`, '"candles":', candlesBlob, "}"],
    { type: "application/json" },
  );
}
