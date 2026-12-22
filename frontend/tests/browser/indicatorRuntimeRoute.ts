import { gunzipSync } from "node:zlib";
import type { Request, Route } from "@playwright/test";

/** The per-indicator request body of `/indicator-runtime/compute`. */
export interface IndicatorRuntimeComputePayload {
  indicatorType?: string;
  indicatorId?: string;
  sourceCode?: string;
  timeframe?: string;
  symbol?: string;
  replayCutoff?: number;
  config?: Record<string, unknown>;
  candles?: Array<{ time: number; open: number; high: number; low: number; close: number; volume: number }>;
}

type ComputeBody = IndicatorRuntimeComputePayload & { indicators?: IndicatorRuntimeComputePayload[] };

/** The decoded body of a compute request, gzip or not. */
export function readIndicatorRuntimeCompute(request: Request): ComputeBody {
  return request.headers()["content-encoding"] === "gzip"
    ? JSON.parse(gunzipSync(request.postDataBuffer()!).toString("utf8"))
    : request.postDataJSON();
}

/**
 * Answer a routed indicator runtime compute request from one per-indicator
 * handler, for `/compute` and for `/compute-batch` (shared candles and
 * context plus `indicators[]`, one `{status, ...response}` per entry in
 * order), as the backend does.
 */
export async function fulfillIndicatorRuntimeCompute(
  route: Route,
  compute: (payload: IndicatorRuntimeComputePayload) => unknown,
): Promise<void> {
  const request = route.request();
  const body = readIndicatorRuntimeCompute(request);
  let response: unknown;
  if (new URL(request.url()).pathname.endsWith("/compute-batch")) {
    const { indicators = [], ...shared } = body;
    response = {
      results: indicators.map((indicator) => ({
        status: 200,
        warnings: [],
        ...(compute({ ...shared, ...indicator }) as object),
      })),
    };
  } else {
    response = compute(body);
  }
  await route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify(response),
  });
}
