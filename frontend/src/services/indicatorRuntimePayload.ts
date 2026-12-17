import type { Candle } from "@/types";
import { closedBars } from "./formingBar";

const candleJsonCache = new WeakMap<readonly Candle[], string>();
const candleBlobCache = new WeakMap<readonly Candle[], Blob>();
const closedBlobCache = new WeakMap<readonly Candle[], Blob>();
const candleFragmentCache = new WeakMap<Candle, string>();

// Compress large chart windows off the main thread. Keep the original JSON
// for older servers and browsers, small requests, or compression failures.
export async function encodeIndicatorRequest(
  body: Blob,
  gzipRequests: boolean,
): Promise<Blob> {
  if (!gzipRequests || body.size < 32 * 1024 || typeof CompressionStream !== "function") return body;
  try {
    const stream = body.stream().pipeThrough(new CompressionStream("gzip"));
    const compressed = await new Response(stream).blob();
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
