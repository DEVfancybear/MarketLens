import type { Candle, IndicatorResult, LinePoint } from "@/types";
import { closedBars, withFormingBar } from "./formingBar";
import { indicatorCandleLimit } from "./indicatorCandleWindow";
import { registerCompactPlot } from "./indicatorSeriesProjection";

interface UploadedWindow {
  token: string;
  bars: readonly Candle[];
}

// A live snapshot keeps the base array. A prepend instead keeps the closed
// candle objects, so check every shared reference once before sending a patch.
const uploads = new WeakMap<Candle, UploadedWindow>();

export function prepareCandleUpload(candles: readonly Candle[]) {
  const bars = closedBars(candles);
  const anchor = bars.at(-2);
  if (!anchor || bars.length < 900 || bars.length > indicatorCandleLimit()) return;
  const prior = uploads.get(anchor);
  const head = prior ? bars.length - prior.bars.length : -1;
  const matches = prior && (bars === prior.bars || (head > 0 &&
    prior.bars.every((bar, i) => i === prior.bars.length - 1 || bar === bars[head + i])));
  const patch = matches ? [...bars.slice(0, head), candles[candles.length - 1]] : undefined;
  return {
    token: matches ? prior.token : undefined,
    patch,
    remember(token?: string) {
      if (token) uploads.set(anchor, { bars, token });
      else if (prior && uploads.get(anchor) === prior) uploads.delete(anchor);
    },
  };
}

interface PageTag {
  count: number;
  tag: string;
  earlyCount?: number;
  earlyTag?: string;
}

export interface IndicatorColumn {
  result: number;
  series: number;
  start: number;
  prefixTag?: string;
  page?: PageTag;
  reuse?: PageTag;
  tail?: LinePoint;
  values?: number[];
  float64Planes?: string;
  colors?: (string | null)[];
  bases?: (number | null)[];
}

interface PlotPrefix {
  tag: string;
  page?: PageTag;
  data: LinePoint[];
}

// A strict prepend keeps the last closed candle object. Remember the
// previous plots weakly by that object and verify the server's reply
// against the request's own snapshot even if another page has arrived.
type WindowPlots = Map<string, Map<number, PlotPrefix>>;
const pages = new WeakMap<Candle, { length: number; plots: WindowPlots }>();
const verifiedPages = new WeakMap<IndicatorColumn, readonly LinePoint[]>();

// Hold only the last acknowledged columns per instance and immutable
// candle window. Each request captures its own snapshot across awaits.
const prefixes = new WeakMap<readonly Candle[], WindowPlots>();

export function prepareColumnReuse(candles: readonly Candle[], ids: readonly string[]) {
  const window = closedBars(candles);
  const anchor = window.at(-2);
  const cache = prefixes.get(window) ?? new Map<string, Map<number, PlotPrefix>>();
  prefixes.set(window, cache);
  const previous = anchor ? pages.get(anchor) : undefined;
  const previousPage = previous && previous.length < window.length ? previous.plots : undefined;
  const prior = ids.map(id => cache.get(id) ?? previousPage?.get(id));
  return {
    tags: prior.map(plots => {
      const tags: Record<number, string> = {};
      plots?.forEach(({ tag }, index) => { tags[index] = tag; });
      return tags;
    }),
    pageTags: prior.map(plots => {
      const tags: Record<number, PageTag> = {};
      plots?.forEach(({ page }, index) => { if (page) tags[index] = page; });
      return tags;
    }),
    restore(results: { result: IndicatorResult }[], columns: IndicatorColumn[]) {
      const full: IndicatorColumn[] = [];
      for (const column of columns) {
        const { tail, prefixTag, result, series, start, reuse } = column;
        if (tail === undefined) {
          if (reuse) throw new Error("Missing indicator page tail");
          full.push(column);
          continue;
        }
        const saved = prior[result]?.get(series);
        const plot = results[result]?.result.series[series];
        if (!saved || !plot || plot.data.length || !prefixTag || tail?.time !== window.at(-1)?.time ||
            !Number.isFinite(tail.value) || (tail.base != null && !Number.isFinite(tail.base))) {
          throw new Error("Invalid indicator tail");
        }
        if (reuse) {
          const match = saved.page && ((saved.page.tag === reuse.tag && saved.page.count === reuse.count) ||
            (saved.page.earlyTag === reuse.tag && saved.page.earlyCount === reuse.count));
          if (!match || !reuse.tag ||
              !Number.isInteger(reuse.count) || reuse.count <= 0 || reuse.count >= saved.data.length) {
            throw new Error("Invalid indicator page");
          }
          verifiedPages.set(column, closedBars(saved.data));
          full.push(column);
          continue;
        }
        if (saved.tag !== prefixTag || start !== window.length - saved.data.length ||
            column.values || column.float64Planes || column.colors || column.bases) {
          throw new Error("Invalid indicator tail");
        }
        plot.data = withFormingBar(saved.data, tail);
      }
      return full;
    },
    remember(results: { result: IndicatorResult }[], columns: IndicatorColumn[]) {
      const next = ids.map(() => new Map<number, PlotPrefix>());
      for (const { prefixTag, page, result, series, tail, reuse } of columns) {
        if (!prefixTag) continue;
        const pageTag = tail && !reuse ? prior[result]?.get(series)?.page : page;
        next[result].set(series, { tag: prefixTag, page: pageTag, data: results[result].result.series[series].data });
      }
      next.forEach((plots, i) => {
        cache.delete(ids[i]);
        if (plots.size) cache.set(ids[i], plots);
      });
      while (cache.size > 32) cache.delete(cache.keys().next().value!);
      if (anchor) pages.set(anchor, { length: window.length, plots: cache });
    },
  };
}

// Count points, not just candles. Nine plots at 900 bars can cost as much
// as a paginated response. Small batches and live deltas stay synchronous.
export function yieldForIndicatorHistory(
  columns: readonly IndicatorColumn[],
  bars: number,
  scheduler: Pick<Scheduler, "yield"> | undefined = globalThis.scheduler,
): Promise<void> | undefined {
  if (!scheduler?.yield) return;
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
  for (const column of columns) {
    const { result, series, start, values: numeric, float64Planes, colors, bases, reuse, tail } = column;
    const plot = results[result]?.result.series[series];
    if (!plot || plot.data.length || !Number.isInteger(start) || start < 0 ||
        start > window.length || (numeric != null && float64Planes != null)) {
      throw new Error("Invalid compact indicator data");
    }
    const saved = verifiedPages.get(column);
    const count = window.length - start - (reuse ? reuse.count + 1 : 0);
    if ((reuse && (!saved || !tail || count < 1)) || (!reuse && tail)) throw new Error("Invalid indicator page");
    const values = float64Planes == null ? numeric : unpackPrices(float64Planes, count);
    if (!values || values.length !== count || (colors && colors.length !== values.length) ||
        (bases && bases.length !== values.length)) {
      throw new Error("Invalid compact indicator data");
    }
    const data = new Array<LinePoint>(window.length - start);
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
    if (reuse && saved && tail) {
      const from = saved.length - reuse.count - 1;
      for (let j = 0; j < reuse.count; j++) {
        const point = saved[from + j];
        if (point.time !== window[start + count + j].time) throw new Error("Indicator page time mismatch");
        data[count + j] = point;
      }
      data[data.length - 1] = tail;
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
  if (!candles.length || candles.length > indicatorCandleLimit()) return null;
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
