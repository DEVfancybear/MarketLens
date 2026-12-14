/**
 * What the floating toolbar's colour, width and style buttons read and write
 * for one drawing. Most tools use their own stroke (`color`, `lineWidth`,
 * `lineStyle`); text tools recolour their text; Fibonacci tools act on every
 * level and guide line like tradingview.com (measured 2026-12-14).
 */
import type { Drawing, LineStyle } from "@/types";
import { getDrawingToolManifestEntry } from "@/types/drawingToolManifest";
import {
  fibAllLinesColor,
  fibAllLinesColorPatch,
  fibAllLinesStyle,
  fibAllLinesStylePatch,
  fibAllLinesWidth,
  fibAllLinesWidthPatch,
} from "../tools/plugins/fibGeometry";

const isFib = (item: Drawing) => getDrawingToolManifestEntry(item.tool).fibSettings != null;
const isText = (item: Drawing) => getDrawingToolManifestEntry(item.tool).settingsProfile === "text";

/** Colour shown on the colour button; undefined when the lines differ. */
export function toolbarStrokeColor(item: Drawing): string | undefined {
  if (isFib(item)) return fibAllLinesColor(item);
  return isText(item) ? item.textColor ?? item.color : item.color;
}

export function toolbarStrokeColorPatch(item: Drawing, color: string): Partial<Drawing> {
  if (isFib(item)) return fibAllLinesColorPatch(item, color);
  return isText(item) ? { color, textColor: color } : { color };
}

export function toolbarStrokeWidth(item: Drawing): number {
  return isFib(item) ? fibAllLinesWidth(item) : item.lineWidth ?? 2;
}

export function toolbarStrokeWidthPatch(item: Drawing, lineWidth: number): Partial<Drawing> {
  return isFib(item) ? fibAllLinesWidthPatch(item, lineWidth) : { lineWidth };
}

export function toolbarStrokeStyle(item: Drawing): LineStyle {
  return isFib(item) ? fibAllLinesStyle(item) : item.lineStyle ?? "solid";
}

export function toolbarStrokeStylePatch(item: Drawing, lineStyle: LineStyle): Partial<Drawing> {
  return isFib(item) ? fibAllLinesStylePatch(item, lineStyle) : { lineStyle };
}
