/**
 * What the floating toolbar's colour, width and style buttons read and write
 * for one drawing (tradingview.com, measured 2026-12-14 and 2026-12-22). Most
 * tools use their own stroke (`color`, `lineWidth`, `lineStyle`) and text tools
 * recolour their text. In a tool of several lines (Fibonacci, channel and
 * pitchfork levels, regression) a button acts on all of them and shows nothing
 * while they differ.
 */
import { resolveRegressionTrendConfig, type Drawing, type LineStyle } from "@/types";
import {
  getDrawingToolManifestEntry,
  type DrawingSettingsFeature,
} from "@/types/drawingToolManifest";
import {
  fibAllLinesColor,
  fibAllLinesColorPatch,
  fibAllLinesStyle,
  fibAllLinesStylePatch,
  fibAllLinesWidth,
  fibAllLinesWidthPatch,
} from "../tools/plugins/fibGeometry";
import { channelLevelsOf } from "../tools/plugins/channelGeometry";
import { pitchforkLevels } from "../tools/plugins/PitchforkTools";

type Stroke = Partial<Record<"color", string> & Record<"lineWidth", number> & Record<"lineStyle", LineStyle>>;

interface LineSet {
  lines: readonly Stroke[];
  patch: (change: Stroke) => Partial<Drawing>;
}

/** The lines of a tool that has several, by the settings feature that edits them. */
const LINE_SETS: Partial<Record<DrawingSettingsFeature, (item: Drawing) => LineSet>> = {
  "channel-levels": (item) => {
    const lines = channelLevelsOf(item);
    return { lines, patch: (change) => ({ channelLevels: lines.map((level) => ({ ...level, ...change })) }) };
  },
  pitchfork: (item) => {
    const levels = pitchforkLevels(item);
    return {
      lines: [item, ...levels],
      patch: (change) => ({ ...change, channelLevels: levels.map((level) => ({ ...level, ...change })) }),
    };
  },
  "regression-style": (item) => {
    const { regressionUpWidth, regressionDownWidth } = resolveRegressionTrendConfig(item);
    return {
      lines: [item, { lineWidth: regressionUpWidth }, { lineWidth: regressionDownWidth }],
      // Its toolbar has a width button only.
      patch: ({ lineWidth }) => ({ lineWidth, regressionUpWidth: lineWidth, regressionDownWidth: lineWidth }),
    };
  },
};

const isFib = (item: Drawing) => getDrawingToolManifestEntry(item.tool).fibSettings != null;
const isText = (item: Drawing) => getDrawingToolManifestEntry(item.tool).settingsProfile === "text";

function lineSet(item: Drawing): LineSet {
  for (const feature of getDrawingToolManifestEntry(item.tool).settingsFeatures) {
    const lines = LINE_SETS[feature];
    if (lines) return lines(item);
  }
  return { lines: [item], patch: (change) => change };
}

/** What all lines of a drawing have in common, or undefined. */
function shared<K extends keyof Stroke>(item: Drawing, key: K, fallback?: Stroke[K]): Stroke[K] | undefined {
  const [first, ...others] = lineSet(item).lines.map((line) => line[key] ?? fallback);
  return others.every((value) => value === first) ? first : undefined;
}

/** Colour shown on the colour button. */
export function toolbarStrokeColor(item: Drawing): string | undefined {
  if (isFib(item)) return fibAllLinesColor(item);
  return isText(item) ? item.textColor ?? item.color : shared(item, "color");
}

export function toolbarStrokeColorPatch(item: Drawing, color: string): Partial<Drawing> {
  if (isFib(item)) return fibAllLinesColorPatch(item, color);
  return isText(item) ? { color, textColor: color } : lineSet(item).patch({ color });
}

export function toolbarStrokeWidth(item: Drawing): number | undefined {
  return isFib(item) ? fibAllLinesWidth(item) : shared(item, "lineWidth", 2);
}

export function toolbarStrokeWidthPatch(item: Drawing, lineWidth: number): Partial<Drawing> {
  return isFib(item) ? fibAllLinesWidthPatch(item, lineWidth) : lineSet(item).patch({ lineWidth });
}

export function toolbarStrokeStyle(item: Drawing): LineStyle | undefined {
  return isFib(item) ? fibAllLinesStyle(item) : shared(item, "lineStyle", "solid");
}

export function toolbarStrokeStylePatch(item: Drawing, lineStyle: LineStyle): Partial<Drawing> {
  return isFib(item) ? fibAllLinesStylePatch(item, lineStyle) : lineSet(item).patch({ lineStyle });
}
