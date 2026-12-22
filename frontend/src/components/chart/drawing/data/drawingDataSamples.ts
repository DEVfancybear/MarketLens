import type { DrawingDataBar } from "../../../../types/drawing";

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * Plain bars of a drawing's snapshot, the newest `maxSamples`. Capture and
 * decoding share it. Older snapshots also held lower-timeframe bars and ticks;
 * those are loaded with the chart now and dropped here.
 */
export function sanitizeDrawingDataSamples(values: readonly unknown[], maxSamples: number): DrawingDataBar[] {
  return values.slice(-Math.max(0, Math.floor(maxSamples))).flatMap((value): DrawingDataBar[] => {
    if (!isRecord(value)) return [];
    const { time, open, high, low, close, volume } = value;
    if (!finite(time) || !finite(open) || !finite(high) || !finite(low) || !finite(close) || !finite(volume)) return [];
    return [{ time, open, high, low, close, volume: Math.max(0, volume) }];
  });
}
