import type { Drawing } from "../../../../types/drawing";
import { resolveGannConfig } from "../../../../types/gann";
import { decodeStudy, studyRows, type StudyKind } from "../../../../types/studyTools";
import type { PatternSettingsRow } from "../../../../types/patternTools";
import { getDrawingToolManifestEntry, type DrawingSettingsFeature, type DrawingTool, type DrawingToolManifestEntry } from "../../../../types/drawingToolManifest";

export type DrawingSettingsTab = "inputs" | "style" | "text" | "coordinates" | "visibility";
export type DrawingSettingsSectionId =
  | "line" | "fill" | "text" | "middle-line" | "fib-levels" | "stats"
  | "trendline-parity" | "line-ends" | "extend" | "price-text" | "price-label" | "time-label" | "pane-extend" | "channel-levels"
  | "pitchfork" | "gann" | "regression-inputs" | "regression-style"
  | "study-inputs" | "study-style" | "measure" | "pattern" | "image"
  | "coordinates" | "visibility";

export interface DrawingSettingsFieldDescriptor {
  key: keyof Drawing;
  section: DrawingSettingsSectionId;
  template: boolean;
}

export interface DrawingSettingsSectionDescriptor {
  id: DrawingSettingsSectionId;
  tab: DrawingSettingsTab;
  fields: readonly DrawingSettingsFieldDescriptor[];
}

export interface DrawingSettingsSchema {
  tool: DrawingTool;
  title: string;
  profile: ReturnType<typeof getDrawingToolManifestEntry>["settingsProfile"];
  templateFamily: ReturnType<typeof getDrawingToolManifestEntry>["styleFamily"];
  gannFamily?: ReturnType<typeof getDrawingToolManifestEntry>["gannFamily"];
  positionSide?: "long" | "short";
  coordinateLabels?: readonly string[];
  coordinatePriceEditable: boolean;
  coordinateTimeEditable: boolean;
  coordinateRows?: ReturnType<typeof getDrawingToolManifestEntry>["coordinateRows"];
  /** Text along the line or upright beside it (Vertical line). */
  textOrientation: boolean;
  /** Shape text layout; `alignment` shows the Top/Inside/Bottom row. */
  shapeText?: ReturnType<typeof getDrawingToolManifestEntry>["shapeText"];
  /** Fibonacci Style tab rows (manifest `fibSettings`). */
  fibSettings?: DrawingToolManifestEntry["fibSettings"];
  /** Forecasting / Measurers Style tab rows (manifest `measureSettings`). */
  measureSettings?: DrawingToolManifestEntry["measureSettings"];
  /** Patterns group Style tab rows (manifest `patternSettings`). */
  patternSettings?: DrawingToolManifestEntry["patternSettings"];
  study?: StudyKind;
  features: readonly DrawingSettingsFeature[];
  tabs: readonly DrawingSettingsTab[];
  sections: readonly DrawingSettingsSectionDescriptor[];
  templateKeys: readonly (keyof Drawing)[];
  hasField: (key: keyof Drawing) => boolean;
  hasFeature: (feature: DrawingSettingsFeature) => boolean;
  /** Stroke width/style are editable (floating toolbar width + style buttons). */
  strokeEditable: boolean;
  /** Line style (solid/dashed/dotted) is offered next to the width. */
  lineStyleEditable: boolean;
  /** The stroke has a width (false: colour-only glyphs such as arrow marks). */
  strokeWidthEditable: boolean;
  /** Style-tab label of the stroke row ("Line", "Arrow color", "Color"). */
  strokeLabel: string;
  /** Text tab offers "Text alignment" (manifest `textAlignment` / `shapeText`). */
  textAlignment: boolean;
  /** Width choices in px; tools with their own presets show a Thickness row. */
  lineWidths: readonly number[];
  /** Width presets are tool-specific (Highlighter's Thickness select). */
  presetLineWidths: boolean;
  /** The stroke colour carries an opacity (`drawing.opacity`). */
  strokeOpacity: boolean;
  /** The floating toolbar shows the background colour button. */
  toolbarFill: boolean;
  /** Toolbar colour buttons replacing the stroke/fill/text buttons (positions). */
  toolbarColors?: DrawingToolManifestEntry["toolbarColors"];
  /** Line-width button stays next to `toolbarColors` (manifest `toolbarLineWidth`). */
  toolbarLineWidth: boolean;
  /** Floating toolbar shows the width button. */
  toolbarWidth: boolean;
  /** Floating toolbar shows the line style button. */
  toolbarStyle: boolean;
}

const DEFAULT_LINE_WIDTHS: readonly number[] = [1, 2, 3, 4];

/** TradingView's font-size list (Text tabs and the toolbar font-size menu). */
export const DRAWING_FONT_SIZES: readonly number[] = [8, 10, 11, 12, 14, 16, 18, 20, 22, 24, 28, 32, 40];

const SECTION_FIELDS: Record<DrawingSettingsSectionId, readonly (keyof Drawing)[]> = {
  line: ["color", "lineWidth", "lineStyle", "extend"],
  fill: ["fillColor", "opacity", "channelBackground"],
  text: ["text", "fontSize", "bold", "italic", "textColor", "textBackground", "textBackgroundColor", "textBorder", "textBorderColor", "textWrap", "textHAlign", "textVAlign", "textOrientation"],
  "middle-line": ["showMiddleLine", "middleLineColor", "middleLineStyle", "middleLineWidth"],
  "fib-levels": ["fibTrendLine", "fibTrendLineColor", "fibTrendLineWidth", "fibTrendLineStyle", "fibLevelsLine", "fibLevelLineColor", "fibLevelLineWidth", "fibLevelLineStyle", "fibLevels", "fibUseOneColor", "fibBackground", "fibReverse", "fibShowPrices", "fibShowLevels", "fibLevelsFormat", "fibLabelsHAlign", "fibLabelsVAlign", "fibShowText", "fibTextHAlign", "fibTextVAlign", "fibLogScale", "fibTimeLevels", "fibLabelsLeft", "fibLabelsRight", "fibLabelsTop", "fibLabelsBottom", "fibGrid", "fibGridColor", "fibGridWidth", "fibGridStyle", "fibCoeffsAsPercents", "fibFullCircles", "extend", "fontSize"],
  stats: ["accountSize", "accountCurrency", "lotSize", "riskValue", "riskUnit", "leverage", "qtyPrecision", "positionStats", "positionInfoBlocks", "compactStats", "alwaysShowStats", "stop", "target"],
  "trendline-parity": [
    "lineStart",
    "lineEnd",
    "showMidpoint",
    "showPriceLabels",
    "lineStats",
    "lineStatsPosition",
    "alwaysShowLineStats",
  ],
  "line-ends": ["lineStart", "lineEnd"],
  extend: ["extend"],
  "price-text": ["showPriceLabels", "textColor", "fontSize", "bold", "italic"],
  pitchfork: [
    "color", "lineWidth", "lineStyle", "opacity", "channelLevels", "channelBackground",
    "pitchforkStyle", "pitchforkExtendLines",
  ],
  "price-label": ["showPriceLabels"],
  "time-label": ["showTimeLabel"],
  "pane-extend": ["extendLine"],
  "channel-levels": ["color", "lineWidth", "lineStyle", "extend", "channelLevels"],
  gann: ["gann"],
  "regression-inputs": [
    "regressionUpperDeviation",
    "regressionLowerDeviation",
    "regressionUseUpperDeviation",
    "regressionUseLowerDeviation",
    "regressionSource",
  ],
  "regression-style": [
    "regressionShowBaseLine",
    "regressionShowUpperLine",
    "regressionShowLowerLine",
    "regressionExtendLines",
    "regressionShowPearsonR",
    "regressionUpColor",
    "regressionUpWidth",
    "regressionUpStyle",
    "regressionUpOpacity",
    "regressionDownColor",
    "regressionDownWidth",
    "regressionDownStyle",
    "regressionDownOpacity",
    "color",
    "lineWidth",
    "lineStyle",
  ],
  /** Study tools: `settings/StudyFields.tsx`, rows from `studyRows`. */
  "study-inputs": ["study"],
  "study-style": ["study"],
  /** Forecasting / Measurers Style tab (`settings/MeasureStyleFields.tsx`). */
  measure: [
    "color", "lineWidth", "fillColor", "fillColor2", "opacity", "extend",
    "rangeStats", "rangeBackground", "rangeExtendVertical",
    "rangeBorder", "rangeBorderColor", "rangeBorderWidth",
    "rangeLabelColor", "rangeLabelFontSize", "rangeLabelBackground", "rangeLabelBackgroundColor",
    "forecastSourceTextColor", "forecastSourceBackColor", "forecastSourceBorderColor",
    "forecastTargetTextColor", "forecastTargetBackColor", "forecastTargetBorderColor",
    "forecastSuccessTextColor", "forecastSuccessBackColor",
    "forecastFailureTextColor", "forecastFailureBackColor",
  ],
  /** Patterns group: the fields follow the tool's rows (`PATTERN_ROW_FIELDS`). */
  pattern: [],
  /** TradingView Image Style tab: the picture (replaceable) and Transparency. */
  image: ["content", "imageSize", "opacity"],
  coordinates: ["points"],
  visibility: ["visible", "intervalVisibility"],
};

/** Fields behind each Style-tab row of the Patterns group. */
const PATTERN_ROW_FIELDS: Record<PatternSettingsRow, readonly (keyof Drawing)[]> = {
  label: ["textColor", "fontSize", "bold", "italic"],
  border: ["color", "lineWidth"],
  line: ["color", "lineWidth", "lineStyle"],
  background: ["channelBackground", "fillColor", "opacity"],
  color: ["color"],
  wave: ["elliottShowWave", "lineWidth"],
  degree: ["elliottDegree"],
};

const SECTION_TABS: Record<DrawingSettingsSectionId, DrawingSettingsTab> = {
  line: "style", fill: "style", text: "text", "middle-line": "style",
  "fib-levels": "style", stats: "inputs", "trendline-parity": "style",
  "price-label": "style", "time-label": "style", "pane-extend": "style", "channel-levels": "style",
  "line-ends": "style", extend: "style", "price-text": "style", pitchfork: "style",
  gann: "style",
  "regression-inputs": "inputs", "regression-style": "style",
  "study-inputs": "inputs", "study-style": "style", measure: "style", pattern: "style", image: "style",
  coordinates: "coordinates", visibility: "visibility",
};

/** Studies with a row for the drawing's own stroke (Anchored VWAP's line). */
const studyHasStroke = (kind: StudyKind) => studyRows(kind).some((row) => row.id === undefined);

/** Features whose primary stroke is the drawing's own color/lineWidth/lineStyle. */
const STROKE_FEATURES: readonly DrawingSettingsFeature[] = [
  "line", "pitchfork", "channel-levels", "regression-style", "measure", "pattern",
];

const NON_TEMPLATE_KEYS = new Set<keyof Drawing>([
  "text", "content", "imageSize", "points", "visible", "intervalVisibility", "accountSize", "accountCurrency", "lotSize",
  "riskValue", "riskUnit", "leverage", "qtyPrecision", "positionStats", "positionInfoBlocks",
  "compactStats", "alwaysShowStats", "stop", "target",
]);

export function getDrawingSettingsSchema(tool: DrawingTool): DrawingSettingsSchema {
  const definition = getDrawingToolManifestEntry(tool);
  const sectionIds = definition.settingsFeatures.filter(
    (feature): feature is DrawingSettingsSectionId => feature !== "templates",
  );
  const stroke = definition.strokeControls ?? {};
  const strokeOpacity = stroke.opacity === true;
  const sectionFields = (id: DrawingSettingsSectionId): readonly (keyof Drawing)[] => {
    if (id === "pattern") return (definition.patternSettings?.rows ?? []).flatMap((row) => PATTERN_ROW_FIELDS[row]);
    if (id === "study-style" && definition.study && studyHasStroke(definition.study)) {
      return [...SECTION_FIELDS["study-style"], "color", "lineWidth", "lineStyle"];
    }
    return id === "line" && strokeOpacity ? [...SECTION_FIELDS.line, "opacity"] : SECTION_FIELDS[id];
  };
  const sections = sectionIds.map((id) => ({
    id,
    tab: SECTION_TABS[id],
    fields: sectionFields(id).map((key) => ({
      key,
      section: id,
      template: !NON_TEMPLATE_KEYS.has(key),
    })),
  }));
  const tabs = (["inputs", "style", "text", "coordinates", "visibility"] as const).filter(
    (tab) => sections.some((section) => section.tab === tab),
  );
  const templateKeys = sections.flatMap((section) =>
    section.fields.filter((field) => field.template).map((field) => field.key),
  );
  const keySet = new Set(sections.flatMap((section) => section.fields.map((field) => field.key)));
  const featureSet = new Set(definition.settingsFeatures);
  const strokeEditable = STROKE_FEATURES.some((feature) => featureSet.has(feature)) ||
    (definition.study !== undefined && studyHasStroke(definition.study));
  const strokeWidthEditable = stroke.width !== false;
  const lineStyleEditable = stroke.lineStyle !== false && strokeWidthEditable;
  // Fibonacci toolbars (tradingview.com 2026-12-14) act on every level line
  // and carry no background button; width/style per manifest fibSettings.
  const fib = definition.fibSettings;
  return {
    tool,
    title: definition.displayName,
    profile: definition.settingsProfile,
    templateFamily: definition.styleFamily,
    gannFamily: definition.gannFamily,
    positionSide: definition.positionSide,
    coordinateLabels: definition.coordinateLabels,
    coordinatePriceEditable: definition.coordinatePriceEditable,
    coordinateTimeEditable: definition.coordinateTimeEditable,
    coordinateRows: definition.coordinateRows,
    textOrientation: definition.axisLine?.vertical === true && !definition.axisLine.horizontal,
    shapeText: definition.shapeText,
    fibSettings: definition.fibSettings,
    measureSettings: definition.measureSettings,
    patternSettings: definition.patternSettings,
    study: definition.study,
    features: definition.settingsFeatures,
    tabs,
    sections,
    templateKeys: [...new Set(templateKeys)],
    hasField: (key) => keySet.has(key),
    hasFeature: (feature) => featureSet.has(feature),
    strokeEditable,
    lineStyleEditable,
    strokeWidthEditable,
    strokeLabel: stroke.label ?? "Line",
    textAlignment: definition.textAlignment ?? (
      definition.shapeText
        ? definition.shapeText.alignment
        : !["shape", "text", "measure", "pattern", "study"].includes(definition.settingsProfile)
    ),
    lineWidths: stroke.widths ?? DEFAULT_LINE_WIDTHS,
    presetLineWidths: stroke.widths !== undefined,
    strokeOpacity,
    toolbarFill: definition.toolbarFill ?? (!fib && featureSet.has("fill")),
    toolbarColors: definition.toolbarColors,
    toolbarLineWidth: definition.toolbarLineWidth === true,
    toolbarWidth: fib ? fib.toolbarWidth !== false : strokeEditable && strokeWidthEditable,
    toolbarStyle: fib ? fib.toolbarStyle === true : lineStyleEditable,
  };
}

/**
 * A template of a line or shape carries its label text. Annotations (Text, Note,
 * Callout...) keep their own words: there the text is the object, not a label.
 * Not one of `templateKeys`, so "Apply defaults" never clears a label.
 */
function templateCarriesText(tool: DrawingTool): boolean {
  return (
    getDrawingToolManifestEntry(tool).group !== "annotations" &&
    getDrawingSettingsSchema(tool).hasField("text")
  );
}

export function pickDrawingTemplateStyle(drawing: Drawing): Partial<Drawing> {
  const style: Partial<Drawing> = {};
  for (const key of getDrawingSettingsSchema(drawing.tool).templateKeys) {
    const value = drawing[key];
    if (value !== undefined) (style as Record<string, unknown>)[key] = structuredClone(value);
  }
  // A study stores changes only: without any, the template still means "the defaults".
  if (getDrawingToolManifestEntry(drawing.tool).study) style.study ??= {};
  if (drawing.text?.trim() && templateCarriesText(drawing.tool)) style.text = drawing.text;
  return style;
}

/**
 * TradingView's Template > "Apply Defaults": every template (style) field goes
 * back to the tool's defaults - the manifest defaults under the user's saved
 * "Save as default" values, as at creation. Fields without a default are
 * cleared so `resolveDrawingProperty` and the renderers fall back.
 */
export function drawingDefaultStylePatch(
  tool: DrawingTool,
  defaults: Partial<Drawing>,
): Partial<Drawing> {
  const patch: Partial<Drawing> = {};
  for (const key of getDrawingSettingsSchema(tool).templateKeys) {
    const value = defaults[key];
    (patch as Record<string, unknown>)[key] = value === undefined ? undefined : structuredClone(value);
  }
  return patch;
}

export function applyDrawingTemplateStyle(
  tool: DrawingTool,
  template: Partial<Drawing>,
): Partial<Drawing> {
  const patch: Partial<Drawing> = {};
  const schema = getDrawingSettingsSchema(tool);
  for (const key of schema.templateKeys) {
    const value = template[key];
    if (value !== undefined) (patch as Record<string, unknown>)[key] = structuredClone(value);
  }
  // Without a saved text (no label, or a template from before) the label stays.
  if (template.text && templateCarriesText(tool)) patch.text = template.text;
  if (schema.gannFamily && patch.gann !== undefined) {
    patch.gann = resolveGannConfig(patch.gann, schema.gannFamily);
  }
  if (schema.study) {
    const study = decodeStudy(schema.study, template);
    if (study || template.study) patch.study = study;
  }
  return patch;
}
