import type { Candle, Drawing, DrawingDataSnapshot, Point } from "@/types";
import { getDrawingToolManifestEntry } from "../../../../types/drawingToolManifest";
import { getTool } from "../tools/ToolRegistry";
import { drawingBarSpan } from "./drawingBars";
import { sanitizeDrawingDataSamples } from "./drawingDataSamples";

export const MAX_DRAWING_DATA_SAMPLES = 1000;

/** Copy of the chart bars a data tool with these points covers; undefined for other tools. */
export function buildDrawingDataSnapshot(
  drawing: Pick<Drawing, "tool" | "points" | "study">,
  candles: readonly Candle[],
  symbol: string,
  capturedAt = Math.floor(Date.now() / 1000),
): DrawingDataSnapshot | undefined {
  if (!getDrawingToolManifestEntry(drawing.tool).dataSnapshot) return undefined;
  const span = drawingBarSpan(drawing);
  if (!span) return undefined;
  const samples = sanitizeDrawingDataSamples(
    candles.filter((candle) => candle.time >= span.start && candle.time <= span.end),
    MAX_DRAWING_DATA_SAMPLES,
  );
  return samples.length > 0
    ? { version: 1, symbol: symbol.trim().slice(0, 120), capturedAt, samples }
    : undefined;
}

/**
 * Snapshot of a tool that follows the bars under its points, after those moved.
 * Copied bars (Bars pattern, Ghost feed) stay the ones first chosen.
 */
export function movedDataSnapshot(
  drawing: Drawing,
  points: Point[],
  candles: readonly Candle[],
  symbol: string,
): Pick<Drawing, "dataSnapshot"> | undefined {
  if (!getTool(drawing.tool)?.readsCandleValues) return undefined;
  const moved = { ...drawing, points };
  // Bars before the first loaded one are only in the snapshot the drawing has.
  if ((drawingBarSpan(moved)?.start ?? 0) < (candles[0]?.time ?? Infinity)) return undefined;
  const dataSnapshot = buildDrawingDataSnapshot(moved, candles, symbol);
  return dataSnapshot && { dataSnapshot };
}
