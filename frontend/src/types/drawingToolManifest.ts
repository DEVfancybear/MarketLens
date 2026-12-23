import type { StyleFamily } from "./drawing";
import {
  DEFAULT_FIB_CIRCLE_LEVELS,
  DEFAULT_FIB_LEVELS,
  DEFAULT_FIB_SPEED_FAN_LEVELS,
  DEFAULT_FIB_TIME_ZONE_LEVELS,
  DEFAULT_FIB_WEDGE_LEVELS,
  DEFAULT_PITCHFAN_LEVELS,
  DEFAULT_TREND_FIB_TIME_LEVELS,
} from "./fibLevels";
import {
  cloneGannConfig,
  DEFAULT_GANN_BOX_CONFIG,
  DEFAULT_GANN_FAN_CONFIG,
  DEFAULT_GANN_SQUARE_CONFIG,
  type GannFamily,
} from "./gann";
import { DEFAULT_REGRESSION_TREND_CONFIG } from "./regressionTrend";
import type { StudyKind } from "./studyTools";
import type { RangeStat } from "./measureTools";
import { DEFAULT_ELLIOTT_DEGREE, type PatternSettingsLayout } from "./patternTools";

/** Stable ids and their metadata intentionally live in the same module. */
export const ALL_DRAWING_TOOL_IDS = [
  "cursor", "crosshair", "horizontalCursor", "verticalCursor", "dotCursor", "demonstrationCursor", "magicCursor",
  "eraser", "measure",
  "trendline", "ray", "extendedLine", "trendAngle", "horizontal",
  "horizRay", "vertical", "crossLine", "infoLine", "channel",
  "rectangle", "rotatedRect", "circle", "ellipse", "triangle",
  "polyline", "curve", "doubleCurve", "arc", "path", "fib",
  "fibRetracement", "fibExtension", "text", "emoji", "sticker", "icon", "long", "short",
  "brush", "highlighter", "arrowMarker", "arrow", "arrowMarkUp",
  "arrowMarkDown", "arrowMarkLeft", "arrowMarkRight",
  "priceRange", "dateRange", "datePriceRange",
  "flatTopBottom", "disjointChannel",
  "note", "priceNote", "pin", "callout", "comment", "priceLabel", "signpost", "flag",
  "cyclicLines", "fibTimeZone",
  "fibChannel", "fibSpeedFan", "fibSpeedArcs", "fibCircles", "fibSpiral", "fibWedge",
  "trendFibTime", "pitchfan", "gannFan", "gannSquare", "gannBox",
  "pitchfork", "insidePitchfork", "schiffPitchfork", "modifiedSchiffPitchfork",
  "abcdPattern", "xabcdPattern", "cypherPattern", "trianglePattern", "threeDrivesPattern",
  "headShouldersPattern", "elliottImpulse", "elliottTriangle",
  "elliottTripleCombo", "elliottCorrection", "elliottDoubleCombo", "timeCycles", "sineLine",
  "anchoredVWAP", "fixedVolumeProfile", "anchoredVolumeProfile", "regressionTrend",
  "barsPattern", "ghostFeed", "forecast", "sector", "table", "image", "socialEmbed",
] as const;

export type DrawingTool = (typeof ALL_DRAWING_TOOL_IDS)[number];

export type DrawingCreationMode =
  | "mode"
  | "one-point"
  | "two-point"
  | "fixed-multi-point"
  | "click-freeform"
  | "pointer-continuous";

/** Declarative editing-handle topology shared by rendering, hit testing, and transforms. */
export type DrawingHandleProfile =
  | "none"
  | "raw-points"
  | "position-6"
  | "rect-8"
  | "table-grid"
  | "corner-box-4";

/** One floating-toolbar colour button (see `toolbarColors`). */
export interface DrawingToolbarColor {
  readonly field: "color" | "textColor" | "targetColor" | "stopColor" | "fillColor" | "fillColor2";
  readonly label: string;
  readonly icon: "line" | "text" | "fill";
  /** The picker also edits the drawing's shared fill `opacity` (Sector backgrounds). */
  readonly opacity?: boolean;
}

/**
 * Arrow marks and Arrow marker (tradingview.com getProperties and floating
 * toolbars, 2026-12-14): a colour-only glyph plus a label. Marks: arrow
 * #089981 up / #CC2F3C down, text 14 px in the same colour; toolbar = colors,
 * text colors. Marker: #1E53E5 filled wedge, text 16 px bold; toolbar =
 * backgrounds, text colors. No width or style anywhere.
 */
const ARROW_MARK_TOOLBAR_COLORS: readonly DrawingToolbarColor[] = [
  { field: "color", label: "Line tool colors", icon: "line" },
  { field: "textColor", label: "Line tool text colors", icon: "text" },
];
const ARROW_MARKER_TOOLBAR_COLORS: readonly DrawingToolbarColor[] = [
  { field: "color", label: "Line tool backgrounds", icon: "fill" },
  { field: "textColor", label: "Line tool text colors", icon: "text" },
];
const ARROW_GLYPH_FEATURES = ["line", "text", "coordinates", "visibility", "templates"] as const satisfies readonly DrawingSettingsFeature[];
const arrowMarkDefaults = (color: string) => ({ lineWidth: 2, color, textColor: color, fontSize: 14, bold: false, italic: false });
const ARROW_MARK_OPTIONS = {
  strokeControls: { lineStyle: false, width: false, label: "Arrow" },
  toolbarColors: ARROW_MARK_TOOLBAR_COLORS,
  textAlignment: false,
  settingsFeatures: ARROW_GLYPH_FEATURES,
} as const;

/** Measured on tradingview.com and the charting library, 2026-12-03. */
const POSITION_TOOLBAR_COLORS: readonly DrawingToolbarColor[] = [
  { field: "textColor", label: "Text color", icon: "text" },
  { field: "targetColor", label: "Profit background color", icon: "fill" },
  { field: "stopColor", label: "Stop background color", icon: "fill" },
];
/** Sector toolbar (tradingview.com 2026-12-03): both gradient colours, then the line width. */
const SECTOR_TOOLBAR_COLORS: readonly DrawingToolbarColor[] = [
  { field: "fillColor", label: "Background color 1", icon: "fill", opacity: true },
  { field: "fillColor2", label: "Background color 2", icon: "fill", opacity: true },
];

/** Image, Emoji and Sticker toolbar (tradingview.com 2026-12-04): Templates, Settings, Lock, Remove - no colour. */
const NO_TOOLBAR_COLORS: readonly DrawingToolbarColor[] = [];
/** Icon: the same with one colour, which its Style tab has too (tradingview.com, 2026-12-23). */
const ICON_TOOLBAR_COLORS: readonly DrawingToolbarColor[] = [
  { field: "color", label: "Line tool backgrounds", icon: "fill" },
];

/** TradingView's position "Lines": #808080, 1 px (2026-12-03). */
const POSITION_DEFAULTS = { lineWidth: 1, color: "#808080" } as const;

/** Shift on a segment (`angleAnchors`): either end turns around the other. */
const SEGMENT_ANGLES = [[0, 1], [1, 0]] as const;
/** A tool whose Shift works on the end of its first line only (TradingView, 2026-12-23). */
const LINE_END_ANGLE = [[1, 0]] as const;

/** Hover cursor of one anchor (see `anchorCursors`). */
export type DrawingAnchorCursor = "default" | "ns-resize" | "ew-resize" | "chord-normal";

export type DrawingIconKey =
  | "cursor" | "target" | "eraser" | "ruler" | "trend" | "ray"
  | "branch" | "triangle" | "horizontal" | "vertical" | "crosshair"
  | "square" | "rectangle" | "rotatedRect" | "circle" | "ellipse" | "polyline" | "arc" | "curve" | "path" | "doubleCurve"
  | "fib" | "fibExtension" | "fibChannel" | "fibTimeZone" | "fibSpeedFan" | "trendFibTime"
  | "fibCircles" | "fibSpeedArcs" | "fibWedge" | "pitchfan"
  | "long" | "short" | "brush"
  | "highlighter" | "arrowMarker" | "arrowLine" | "arrowUp" | "arrowDown"
  | "arrowLeft" | "arrowRight" | "text" | "emoji" | "dot"
  | "presentation" | "magic" | "pin" | "spiral"
  | "cross" | "horizontalCursor" | "verticalCursor" | "demonstration"
  | "positionForecast" | "barsPattern" | "ghostFeed" | "sector" | "anchoredVwap"
  | "fixedVolumeProfile" | "anchoredVolumeProfile" | "priceRange" | "dateRange" | "datePriceRange"
  | "infoLine" | "horizRay" | "channel" | "regression" | "flatChannel"
  | "disjointChannel" | "pitchfork" | "schiffPitchfork" | "insidePitchfork" | "image"
  | "extendedLine" | "trendAngle" | "crossLine" | "modifiedSchiffPitchfork"
  | ChartPatternTool | ElliottWaveTool | "cyclicLines" | "timeCycles" | "sineLine";

export type ChartPatternTool =
  | "xabcdPattern" | "cypherPattern" | "headShouldersPattern" | "abcdPattern" | "trianglePattern" | "threeDrivesPattern";
export type ElliottWaveTool =
  | "elliottImpulse" | "elliottCorrection" | "elliottTriangle" | "elliottDoubleCombo" | "elliottTripleCombo";

export type DrawingToolGroupId =
  | "cursor" | "lines" | "shapes" | "fibonacci" | "patterns"
  | "measurements" | "annotations" | "icons";

/**
 * What a cursor mode shows over the chart (tradingview.com, measured
 * 2026-12-11): which crosshair lines and axis labels the chart draws and which
 * pointer image the pane uses. Cross draws both lines; Horizontal / Vertical
 * cursor keep one line with its label; Arrow and Eraser keep both labels but no
 * lines; Dot, Demonstration and Magic keep the full crosshair under their own
 * pointer. Demonstration adds a translucent spot under the pointer.
 */
export interface DrawingCursorPointer {
  readonly lines: "both" | "horizontal" | "vertical" | "none";
  readonly labels: "both" | "horizontal" | "vertical";
  readonly image: "crosshair" | "default" | "horizontal" | "vertical" | "dot" | "magic" | "eraser";
  readonly spot?: boolean;
}

export type DrawingSettingsProfile = "mode" | "line" | "shape" | "text" | "fib" | "position" | "measure" | "pattern" | "image" | "study";
export type DrawingSettingsFeature =
  | "line" | "fill" | "text" | "middle-line" | "fib-levels" | "stats"
  | "trendline-parity" | "line-ends" | "extend" | "price-text" | "price-label" | "time-label" | "pane-extend" | "channel-levels"
  | "pitchfork" | "gann"
  | "regression-inputs" | "regression-style"
  | "study-inputs" | "study-style" | "measure" | "pattern" | "image"
  | "coordinates" | "visibility" | "templates";
export type DrawingAlertProjection =
  | "point-price"
  | "range-boundaries"
  | "fib-retracement-levels"
  | "fib-extension-levels"
  | "position-levels";
export type DrawingDynamicAlertProjection =
  | "dynamic-line"
  | "dynamic-channel"
  | "dynamic-fib-channel"
  /** Flat top/bottom and Disjoint channel: line 2 follows `channelSecondLine`. */
  | "dynamic-two-line-channel"
  /** Regression trend: the upper / lower deviation lines of its snapshot. */
  | "dynamic-regression"
  /** Vertical line: the moment the market reaches its time (no price). */
  | "time";

/** A normalized keyboard chord owned by the tool catalog. */
export interface DrawingToolShortcut {
  readonly key: string;
  readonly altKey?: boolean;
  readonly shiftKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
}

/**
 * The hint a left-toolbar menu row shows on the right ("Alt + T",
 * "Alt + Shift + R"; tradingview.com 2026-12-16). Only chords with Alt / Ctrl /
 * Cmd are listed there; the Shift + digit favourite keys are not.
 */
export function drawingToolMenuHotkey(
  shortcuts: readonly DrawingToolShortcut[],
): string | undefined {
  const chord = shortcuts.find((item) => item.altKey || item.ctrlKey || item.metaKey);
  if (!chord) return undefined;
  return [
    chord.ctrlKey && "Ctrl",
    chord.metaKey && "Cmd",
    chord.altKey && "Alt",
    chord.shiftKey && "Shift",
    chord.key.toUpperCase(),
  ].filter(Boolean).join(" + ");
}

export interface DrawingToolManifestEntry<TProps = Record<string, unknown>> {
  readonly id: DrawingTool;
  readonly schemaVersion: number;
  readonly displayName: string;
  /** Official TradingView behavior references that must be reviewed before changing the tool. */
  readonly officialDocs: readonly string[];
  readonly group: DrawingToolGroupId | null;
  readonly iconKey: DrawingIconKey;
  readonly shortcuts: readonly DrawingToolShortcut[];
  readonly section?: string;
  readonly persistent: boolean;
  readonly favoriteEligible: boolean;
  readonly preferredForCreation: boolean;
  readonly rollout?: "phase8-wave-a" | "phase8-wave-b" | "phase8-wave-c" | "phase8-wave-d";
  readonly creationMode: DrawingCreationMode;
  readonly handleProfile: DrawingHandleProfile;
  readonly minPoints: number;
  readonly maxPoints?: number;
  readonly styleFamily: StyleFamily;
  readonly defaultProperties: Readonly<{ lineWidth: number } & Partial<TProps>>;
  /**
   * Creation handled outside the pointer state machine: "text-editor" places
   * the inline Text editor at the click; "image-upload" opens the Image
   * dialog as soon as the tool is selected (no chart click, TradingView).
   */
  readonly overlayExtension?: "text-editor" | "image-upload";
  /**
   * A click on the text of the selected drawing edits it on the chart. "line"
   * and "shape" offer "+ Add text" there while it is empty and the pointer is on
   * the drawing: a line not on its handles, a shape anywhere (TradingView).
   */
  readonly chartText?: "line" | "shape" | "edit";
  readonly settingsOverlay?: "position-dialog";
  readonly lifecycleExtension?: "position-resolution";
  readonly dataSnapshot?: "anchor-to-latest" | "between-anchors";
  /** The tool is an indicator tied to its points: `studyTools` holds its inputs and styles. */
  readonly study?: StudyKind;
  readonly contentKind?: "table" | "image" | "social";
  readonly magnetEligible: boolean;
  /** With Shift, steps of 45 degrees: every anchor it holds and the one that anchor turns around. */
  readonly angleAnchors?: readonly (readonly [anchor: number, around: number])[];
  /** Shift/scale constraint shared by the Gann family. */
  readonly gannScaleConstraint?: "price-bar-ratio";
  readonly gannFamily?: GannFamily;
  /** Every point takes the first one's price (Time cycles' baseline). */
  readonly sharedPointPrice?: boolean;
  /**
   * Hover cursor per anchor index (handle profiles other than rect-8, which
   * maps its 8 box handles itself). Unlisted anchors show "default", as
   * tradingview.com does over point anchors. "chord-normal" is a resize arrow
   * across the line of anchors 0 and 1 (Arc's peak, the width of an Ellipse).
   */
  readonly anchorCursors?: readonly DrawingAnchorCursor[];
  /** The tool stays in hand after a drawing: the next press starts another stroke (Brush, Highlighter). */
  readonly staysActive?: boolean;
  /** A freeform shape can finish by clicking back on its first visual anchor. */
  readonly freeformCloseOnFirstPoint?: boolean;
  readonly coordinateLabels?: readonly string[];
  /** Whether the Coordinates tab exposes price alongside time/bar values. */
  readonly coordinatePriceEditable: boolean;
  /** Whether an anchor owns a time/bar coordinate (false for full-width price lines). */
  readonly coordinateTimeEditable: boolean;
  /** Extra canvas decoration shared by the two-point line family. */
  readonly lineDecoration?: "angle";
  /**
   * Two-line channel variants: how the second line's left end relates to the
   * third anchor. "flat" keeps it level, "mirrored" reverses the first line's
   * price change (TradingView's Disjoint channel).
   */
  readonly channelSecondLine?: "flat" | "mirrored";
  /**
   * Coordinates-tab rows: how many stored anchors are listed and an optional
   * derived field (TradingView: Parallel channel "Price offset", Trend angle
   * "Angle").
   */
  readonly coordinateRows?: Readonly<{ points: number; extra?: "price-offset" | "angle" }>;
  /** Axes a one-point line spans; drives rendering, hit testing and handles. */
  readonly axisLine?: Readonly<{ horizontal?: "full" | "ray"; vertical?: boolean }>;
  /**
   * Drawn across every pane down to the time scale, not clipped to the price
   * pane. Measured on tradingview.com (2026-12-12): Vertical line crosses the
   * indicator panes below; Crossline and every other tool stay in their pane.
   */
  readonly spansPanes?: boolean;
  /**
   * Stroke controls exposed by the dialog and the floating toolbar. Defaults:
   * line style editable, widths 1-4 px, colour without opacity. TradingView's
   * brushes have no line style; Highlighter picks a preset thickness and its
   * colour carries the stroke opacity. Arrow marks / Arrow marker have a
   * colour only (`width: false`) under their own Style-tab label.
   */
  readonly strokeControls?: Readonly<{
    lineStyle?: boolean;
    widths?: readonly number[];
    opacity?: boolean;
    width?: false;
    label?: string;
  }>;
  /** Floating-toolbar background button; defaults to "the tool has a fill". */
  readonly toolbarFill?: boolean;
  /**
   * Floating-toolbar colour buttons that replace the line colour, width, style,
   * text colour and background buttons (TradingView's Long/Short position:
   * Text color, Profit background color, Stop background color).
   */
  readonly toolbarColors?: readonly DrawingToolbarColor[];
  /** Keep the line-width button next to `toolbarColors` (Sector; Long/Short have none). */
  readonly toolbarLineWidth?: boolean;
  /**
   * The drawing's size is stored in CSS px (Image): drags keep the pointer's
   * position between bars so moving and resizing are smooth. "handles": it
   * moves from bar to bar all the same (Emoji, Sticker, Icon).
   */
  readonly pixelSized?: boolean | "handles";
  /** Floating toolbar "Anchor drawing" toggle (TradingView Text tool). */
  readonly screenAnchorable?: boolean;
  /**
   * How a shape lays out its text (TradingView): "box" = Rectangle, with the
   * dialog's Top/Inside/Bottom + Left/Center/Right "Text alignment" row;
   * "inscribed" = Circle/Ellipse, centred and wrapped to the inscribed square,
   * no alignment row. Absent: the shape has no Text tab in TradingView.
   */
  readonly shapeText?: Readonly<{ layout: "box" | "inscribed"; alignment: boolean }>;
  /**
   * Text tab offers "Text alignment". Defaults: shapes per `shapeText`, line
   * tools yes. TradingView's arrow marks and Arrow marker have none.
   */
  readonly textAlignment?: boolean;
  /**
   * Axis chrome of the selected drawing: a badge per anchor plus a band
   * ("badges", default) or only the band over the drawing's extent ("band",
   * freehand strokes whose every sample is a stored point).
   */
  readonly selectionAxisMarkers?: "badges" | "band";
  /**
   * The selected drawing marks its prices on the price scale; default
   * `coordinatePriceEditable`. On for tools whose prices come from their bars.
   */
  readonly selectionPriceMarkers?: boolean;
  /** Dragging the body scrolls the chart; only the points move the tool (Anchored VWAP). */
  readonly bodyDrag?: false;
  readonly modeInteraction?: "selection" | "pass-through" | "erase" | "demonstration";
  /** Crosshair and pointer of a cursor mode (absent: no lines, default pointer). */
  readonly pointer?: DrawingCursorPointer;
  /** A full-width divider above this item in its toolbar flyout (TradingView's Eraser). */
  readonly menuDividerBefore?: boolean;
  readonly settingsProfile: DrawingSettingsProfile;
  readonly settingsFeatures: readonly DrawingSettingsFeature[];
  /**
   * Fibonacci Style tab rows, in TradingView's order (measured per tool on
   * tradingview.com, 2026-12-03). The renderer reads the same tool defaults.
   */
  readonly fibSettings?: FibSettingsLayout;
  /** Forecasting / Measurers Style tab rows, in TradingView's order (2026-12-03). */
  readonly measureSettings?: MeasureSettingsLayout;
  /** Patterns group Style tab rows, in TradingView's order (2026-12-22). */
  readonly patternSettings?: PatternSettingsLayout;
  readonly positionSide?: "long" | "short";
  /** Some projected tools cannot be bounded reliably by the current time scale. */
  readonly viewportCulling: "spatial" | "always-render";
  /** Fixed-price targets that can be snapshotted into the current alert runtime. */
  readonly alertProjection?: DrawingAlertProjection;
  /** Frozen geometry evaluated at every market timestamp. */
  readonly dynamicAlertProjection?: DrawingDynamicAlertProjection;
}

/**
 * One row of a Fibonacci Style tab. "levels" is the level grid (price levels
 * for the Speed Resistance Fan), "time-levels" the fan's second grid.
 */
export type FibSettingsRow =
  | "trend-line" | "spiral-line" | "median" | "levels-line" | "extend"
  | "levels" | "time-levels" | "use-one-color" | "background" | "grid"
  | "reverse" | "prices" | "levels-format" | "show-levels" | "coeffs-percent"
  | "labels" | "labels-toggle" | "price-labels-sides" | "time-labels-sides" | "text-align"
  | "font-size" | "log-scale" | "full-circles" | "counterclockwise";

export interface FibSettingsLayout {
  readonly rows: readonly FibSettingsRow[];
  /** "color": checkbox, value, colour; "line": colour with thickness per level. */
  readonly levelStroke: "color" | "line";
  /**
   * Floating toolbar beside "Line tool colors" (tradingview.com 2026-12-14):
   * the width button is shown unless `false` (Fib channel has none), the
   * line style button only when `true` (Fib time zone, speed resistance fan).
   */
  readonly toolbarWidth?: false;
  readonly toolbarStyle?: true;
}

/** One row of a Forecasting / Measurers Style tab (see `measureSettings`). */
export type MeasureSettingsRow =
  | "line" | "border" | "background" | "extend-horizontal" | "extend-vertical"
  | "stats" | "label" | "label-background"
  | "forecast-colors" | "sector-background" | "sector-border";

export interface MeasureSettingsLayout {
  readonly rows: readonly MeasureSettingsRow[];
  /** Entries of the Stats checklist, in TradingView's order. */
  readonly stats?: readonly RangeStat[];
}

export interface DrawingToolGroupDefinition {
  readonly id: DrawingToolGroupId;
  readonly label: string;
  readonly iconKey: DrawingIconKey;
  readonly defaultTool: DrawingTool;
}

const COMMON_DEFAULTS = Object.freeze({ lineWidth: 2 });

/**
 * TradingView Text factory defaults (tradingview.com getProperties, 2026-12-04):
 * color #2962FF, 14 px, background rgba(41, 98, 255, 0.25) and border #707070,
 * both off. The text colour is the tool colour.
 */
/** Ellipse and Rotated rectangle: the axis ends, then the handles across it. */
const AXIS_SHAPE_CURSORS: readonly DrawingAnchorCursor[] = [
  "default", "default", "chord-normal", "chord-normal", "chord-normal", "chord-normal",
];

const TEXT_DEFAULTS = Object.freeze({
  lineWidth: 2,
  color: "#2962FF",
  fontSize: 14,
  textBackgroundColor: "rgba(41, 98, 255, 0.25)",
  textBorderColor: "#707070",
  // New Text drawings anchor at the box's top-left (TradingView); saved
  // drawings without the field keep their baseline anchor.
  textOrigin: "top-left" as const,
});

/** Fib Retracement / Trend-Based Fib Extension factory defaults (TradingView, 2026-12-03). */
const FIB_PRICE_DEFAULTS = Object.freeze({
  lineWidth: 2,
  color: "#808080",
  fibLevels: DEFAULT_FIB_LEVELS,
  fibTrendLine: true,
  fibTrendLineColor: "#808080",
  fibTrendLineWidth: 2,
  fibTrendLineStyle: "dashed",
  fibLevelsLine: true,
  fibLevelLineColor: "#808080",
  fibLevelLineWidth: 2,
  fibLevelLineStyle: "solid",
  extend: "none",
  fibBackground: true,
  opacity: 0.2,
  fibReverse: false,
  fibShowPrices: true,
  fibShowLevels: true,
  fibLevelsFormat: "values",
  fibLabelsHAlign: "left",
  fibLabelsVAlign: "middle",
  fibShowText: true,
  fibTextHAlign: "center",
  fibTextVAlign: "middle",
  fontSize: 12,
  fibLogScale: false,
} as const);
const FIB_RETRACEMENT_SETTINGS: FibSettingsLayout = Object.freeze({
  rows: <FibSettingsRow[]>[
    "trend-line", "levels-line", "extend", "levels", "use-one-color", "background",
    "reverse", "prices", "levels-format", "labels", "text-align", "font-size", "log-scale",
  ],
  levelStroke: "color",
});
/** Fib Channel: no trend line; Extend is two checkboxes (left / right). */
const FIB_CHANNEL_DEFAULTS = Object.freeze({
  ...FIB_PRICE_DEFAULTS,
  fibTrendLine: false,
});
/** Fib Time Zone: grey dashed 1px A-B guide, no background, labels Right/Bottom. */
const FIB_TIME_ZONE_DEFAULTS = Object.freeze({
  lineWidth: 2,
  color: "#808080",
  fibLevels: DEFAULT_FIB_TIME_ZONE_LEVELS,
  fibTrendLine: true,
  fibTrendLineColor: "#808080",
  fibTrendLineWidth: 1,
  fibTrendLineStyle: "dashed",
  fibLevelLineColor: "#808080",
  fibBackground: false,
  opacity: 0.2,
  fibShowLevels: true,
  fibLabelsHAlign: "right",
  fibLabelsVAlign: "bottom",
  fontSize: 12,
} as const);
/** Trend-Based Fib Time: bands on, dashed 2px A-B-C guide, labels Right/Bottom. */
const FIB_TREND_TIME_DEFAULTS = Object.freeze({
  ...FIB_TIME_ZONE_DEFAULTS,
  fibLevels: DEFAULT_TREND_FIB_TIME_LEVELS,
  fibTrendLineWidth: 2,
  fibBackground: true,
});
/** Fib Circles / Speed Resistance Arcs: dashed 2px A-B guide, fills between rings. */
const FIB_CIRCLE_DEFAULTS = Object.freeze({
  lineWidth: 2,
  color: "#808080",
  fibLevels: DEFAULT_FIB_CIRCLE_LEVELS,
  fibTrendLine: true,
  fibTrendLineColor: "#808080",
  fibTrendLineWidth: 2,
  fibTrendLineStyle: "dashed",
  fibLevelLineColor: "#808080",
  fibBackground: true,
  opacity: 0.2,
  fibShowLevels: true,
  fibCoeffsAsPercents: false,
  fibFullCircles: false,
  fontSize: 12,
} as const);
/** Fib Wedge: the two edges are a solid grey 2px trend line. */
const FIB_WEDGE_DEFAULTS = Object.freeze({
  ...FIB_CIRCLE_DEFAULTS,
  fibLevels: DEFAULT_FIB_WEDGE_LEVELS,
  fibTrendLineStyle: "solid",
});
/** Fib Spiral: one cyan 2px line; "Counterclockwise" is stored as fibReverse. */
const FIB_SPIRAL_DEFAULTS = Object.freeze({
  lineWidth: 2,
  color: "#00bcd4",
  lineStyle: "solid",
  fibReverse: false,
} as const);
/** Fib Speed Resistance Fan: price rays, time rays, box grid and four label sides. */
const FIB_SPEED_FAN_DEFAULTS = Object.freeze({
  lineWidth: 2,
  color: "#808080",
  fibLevels: DEFAULT_FIB_SPEED_FAN_LEVELS,
  fibTimeLevels: DEFAULT_FIB_SPEED_FAN_LEVELS,
  fibLevelLineColor: "#808080",
  fibLevelLineWidth: 2,
  fibBackground: true,
  opacity: 0.2,
  fibLabelsLeft: true,
  fibLabelsRight: true,
  fibLabelsTop: true,
  fibLabelsBottom: true,
  fibGrid: true,
  fibGridColor: "rgba(21, 56, 153, 0.8)",
  fibGridWidth: 1,
  fibGridStyle: "solid",
  fibReverse: false,
  fontSize: 12,
} as const);

/** Pitchfan (tradingview.com 2026-12-14): red 2px median, 0.5 and 1 visible, 20% bands. */
const PITCHFAN_DEFAULTS = Object.freeze({
  lineWidth: 2,
  color: "#F23645",
  lineStyle: "solid",
  fibLevels: DEFAULT_PITCHFAN_LEVELS,
  fibBackground: true,
  opacity: 0.2,
} as const);

/**
 * Price range / Date range / Date and price range (TradingView line-tool
 * properties, read with the chart API on tradingview.com 2026-12-03): blue
 * 2px edges and arrows, 15% blue fill, white 12px info on a #222222 label.
 */
const RANGE_DEFAULTS = Object.freeze({
  lineWidth: 2,
  color: "#2962ff",
  fillColor: "#2962ff",
  opacity: 0.15,
  rangeBackground: true,
  extend: "none",
  rangeExtendVertical: "none",
  rangeBorder: false,
  rangeBorderColor: "#2962ff",
  rangeBorderWidth: 1,
  rangeLabelColor: "#ffffff",
  rangeLabelFontSize: 12,
  rangeLabelBackground: true,
  rangeLabelBackgroundColor: "#222222",
  textColor: "#2962ff",
  fontSize: 12,
} as const);
const PRICE_RANGE_STATS = Object.freeze(<RangeStat[]>["priceRange", "percentChange", "pips"]);
const DATE_RANGE_STATS = Object.freeze(<RangeStat[]>["barsRange", "dateTimeRange", "volume"]);
const DATE_PRICE_RANGE_STATS = Object.freeze(<RangeStat[]>[...PRICE_RANGE_STATS, ...DATE_RANGE_STATS]);
const RANGE_FEATURES = [
  "measure", "text", "coordinates", "visibility", "templates",
] as const satisfies readonly DrawingSettingsFeature[];
/** Position forecast: blue curve and labels, green Success / red Failure badge. */
const FORECAST_DEFAULTS = Object.freeze({
  lineWidth: 2,
  color: "#2962ff",
  forecastSourceTextColor: "#ffffff",
  forecastSourceBackColor: "#2962ff",
  forecastSourceBorderColor: "#2962ff",
  forecastTargetTextColor: "#ffffff",
  forecastTargetBackColor: "#2962ff",
  forecastTargetBorderColor: "#2962ff",
  forecastSuccessTextColor: "#ffffff",
  forecastSuccessBackColor: "#4caf50",
  forecastFailureTextColor: "#ffffff",
  forecastFailureBackColor: "#f23645",
} as const);
/** Sector: grey 2px border, blue-to-purple 20% gradient fill. */
const SECTOR_DEFAULTS = Object.freeze({
  lineWidth: 2,
  color: "#808080",
  fillColor: "#2962ff",
  fillColor2: "#9c27b0",
  opacity: 0.2,
} as const);

/** Fixed range / Anchored volume profile: everything visible is in `studyTools`. */
const PROFILE_OPTIONS = {
  section: "VOLUME-BASED",
  rollout: "phase8-wave-d",
  styleFamily: "shape",
  coordinatePriceEditable: false,
  selectionPriceMarkers: true,
  // TradingView toolbar: settings, lock, remove, more.
  toolbarColors: [],
  defaultProperties: { lineWidth: 2, color: "#dbdbdb" },
  settingsFeatures: ["study-inputs", "study-style", "coordinates", "visibility", "templates"],
} as const satisfies Partial<DrawingToolManifestEntry>;

/** Emoji, Sticker, Icon: the picker sets the picture; 72 px and upright (TradingView, 2026-12-23). */
const ICON_OPTIONS = {
  officialDocs: ["https://www.tradingview.com/support/solutions/43000662396-how-to-chart-with-emojis/"],
  styleFamily: "text",
  settingsProfile: "pattern",
  pixelSized: "handles",
  defaultProperties: { lineWidth: 2, color: "#2962ff", iconSize: 72 },
  toolbarColors: NO_TOOLBAR_COLORS,
  settingsFeatures: ["visibility", "templates"],
} as const satisfies Partial<DrawingToolManifestEntry>;

/** TradingView's seven Info-line statistics, in panel order. */
const ALL_LINE_STATS = Object.freeze([
  "priceRange", "percentChange", "pips", "barsRange", "dateTimeRange", "distance", "angle",
] as const);
const LINE_FAMILY_FEATURES = [
  "line", "line-ends", "extend", "text", "trendline-parity", "coordinates", "visibility", "templates",
] as const satisfies readonly DrawingSettingsFeature[];
const PITCHFORK_FEATURES = [
  "pitchfork", "coordinates", "visibility", "templates",
] as const satisfies readonly DrawingSettingsFeature[];
const CHANNEL_VARIANT_FEATURES = [
  "line", "line-ends", "extend", "price-text", "fill", "text", "visibility", "templates",
] as const satisfies readonly DrawingSettingsFeature[];
const DRAWING_CATALOG_DOC = "https://www.tradingview.com/support/solutions/43000703396-drawing-tools-available-on-tradingview/";

function tool(
  id: DrawingTool,
  displayName: string,
  group: DrawingToolGroupId | null,
  iconKey: DrawingIconKey,
  creationMode: DrawingCreationMode,
  minPoints: number,
  options: Partial<Omit<DrawingToolManifestEntry, "id" | "displayName" | "group" | "iconKey" | "creationMode" | "minPoints">> = {},
): DrawingToolManifestEntry {
  const persistent = creationMode !== "mode";
  const styleFamily = options.styleFamily ?? "line";
  const settingsProfile = options.settingsProfile ?? (
    !persistent ? "mode" : options.study ? "study" : styleFamily === "shape" ? "shape" : styleFamily === "text" ? "text" : "line"
  );
  const settingsFeatures = options.settingsFeatures ?? (
    // TradingView's Long/Short dialog: Inputs, Style, Visibility (no Coordinates).
    settingsProfile === "mode" ? [] : settingsProfile === "position"
      ? ["stats", "line", "visibility", "templates"]
      : settingsProfile === "fib"
        ? ["line", "fill", "fib-levels", "coordinates", "visibility", "templates"]
        : settingsProfile === "text"
          ? ["text", "coordinates", "visibility", "templates"]
          : settingsProfile === "shape"
            ? ["line", "fill", "text", "coordinates", "visibility", "templates"]
            : ["line", ...(options.chartText ? ["text" as const] : []), "coordinates", "visibility", "templates"]
  );
  return Object.freeze({
    id,
    schemaVersion: 1,
    displayName,
    officialDocs: [DRAWING_CATALOG_DOC],
    group,
    iconKey,
    creationMode,
    minPoints,
    persistent,
    favoriteEligible: persistent,
    preferredForCreation: persistent,
    handleProfile: persistent ? "raw-points" : "none",
    magnetEligible: persistent,
    shortcuts: [],
    viewportCulling: "spatial",
    coordinatePriceEditable: true,
    coordinateTimeEditable: true,
    styleFamily,
    settingsProfile,
    settingsFeatures,
    defaultProperties: COMMON_DEFAULTS,
    ...options,
  });
}

/**
 * Patterns group. Factory defaults, dialog rows and floating toolbar measured
 * on TradingView (charting library, 2026-12-22): every line is 2 px and solid,
 * backgrounds are the line colour at 15 %.
 */
const PATTERN_OPTIONS = {
  settingsProfile: "pattern",
  strokeControls: { lineStyle: false },
  settingsFeatures: ["pattern", "coordinates", "visibility", "templates"],
} as const satisfies Partial<DrawingToolManifestEntry>;

const PATTERN_TOOLBAR_COLORS = {
  line: { field: "color", label: "Line tool colors", icon: "line" },
  fill: { field: "fillColor", label: "Line tool backgrounds", icon: "fill", opacity: true },
  text: { field: "textColor", label: "Line tool text colors", icon: "text" },
} as const satisfies Record<string, DrawingToolbarColor>;

function chartPattern(
  id: ChartPatternTool,
  displayName: string,
  coordinateLabels: readonly string[],
  { color, background = false, section }: { color: string; background?: boolean; section?: string },
): DrawingToolManifestEntry {
  const label = { textColor: "#ffffff", fontSize: 12, bold: false, italic: false };
  const fill = { fillColor: color, opacity: 0.15, channelBackground: true };
  const { line, fill: fillButton, text } = PATTERN_TOOLBAR_COLORS;
  return tool(id, displayName, "patterns", id, "fixed-multi-point", coordinateLabels.length, {
    ...PATTERN_OPTIONS,
    maxPoints: coordinateLabels.length,
    rollout: "phase8-wave-c",
    styleFamily: "shape",
    section,
    coordinateLabels,
    defaultProperties: { lineWidth: 2, color, ...label, ...(background ? fill : {}) },
    patternSettings: { rows: background ? ["label", "border", "background"] : ["label", "border"] },
    toolbarColors: background ? [line, fillButton, text] : [line, text],
    toolbarLineWidth: true,
    toolbarFill: background,
  });
}

function elliottWave(
  id: ElliottWaveTool,
  name: string,
  waves: readonly string[],
  color: string,
  options: { section?: string } = {},
): DrawingToolManifestEntry {
  return tool(id, `${name} (${waves.join("·")})`, "patterns", id, "fixed-multi-point", waves.length + 1, {
    ...PATTERN_OPTIONS,
    ...options,
    maxPoints: waves.length + 1,
    rollout: "phase8-wave-c",
    coordinateLabels: ["Start", ...waves],
    defaultProperties: { lineWidth: 2, color, elliottShowWave: true, elliottDegree: DEFAULT_ELLIOTT_DEGREE },
    patternSettings: { rows: ["color", "wave", "degree"] },
  });
}

/** Single metadata catalog. Ordering is toolbar ordering within each group. */
export const DRAWING_TOOL_MANIFEST = Object.freeze([
  tool("crosshair", "Cross", "cursor", "cross", "mode", 0, { favoriteEligible: true, modeInteraction: "selection", pointer: { lines: "both", labels: "both", image: "crosshair" }, shortcuts: [{ key: "1", shiftKey: true }] }),
  tool("horizontalCursor", "Horizontal cursor", "cursor", "horizontalCursor", "mode", 0, { favoriteEligible: true, modeInteraction: "selection", pointer: { lines: "horizontal", labels: "horizontal", image: "horizontal" } }),
  tool("verticalCursor", "Vertical cursor", "cursor", "verticalCursor", "mode", 0, { favoriteEligible: true, modeInteraction: "selection", pointer: { lines: "vertical", labels: "vertical", image: "vertical" } }),
  tool("dotCursor", "Dot", "cursor", "dot", "mode", 0, { favoriteEligible: true, modeInteraction: "selection", pointer: { lines: "both", labels: "both", image: "dot" } }),
  tool("cursor", "Arrow", "cursor", "cursor", "mode", 0, { favoriteEligible: true, modeInteraction: "selection", pointer: { lines: "none", labels: "both", image: "default" } }),
  tool("demonstrationCursor", "Demonstration", "cursor", "demonstration", "mode", 0, {
    officialDocs: ["https://www.tradingview.com/support/solutions/43000747626-how-to-draw-temporarily-on-the-chart-demonstration-cursor/"],
    favoriteEligible: true,
    modeInteraction: "demonstration",
    pointer: { lines: "both", labels: "both", image: "default", spot: true },
  }),
  tool("magicCursor", "Magic", "cursor", "magic", "mode", 0, { favoriteEligible: true, modeInteraction: "selection", pointer: { lines: "both", labels: "both", image: "magic" } }),
  tool("eraser", "Eraser", "cursor", "eraser", "mode", 0, { favoriteEligible: true, modeInteraction: "erase", menuDividerBefore: true, pointer: { lines: "none", labels: "both", image: "eraser" } }),
  tool("measure", "Measure", null, "ruler", "mode", 0, { favoriteEligible: false, modeInteraction: "pass-through" }),

  tool("trendline", "Trendline", "lines", "trend", "two-point", 2, { officialDocs: ["https://www.tradingview.com/support/solutions/43000518095-trendline-drawing-tool/"], shortcuts: [{ key: "2", shiftKey: true }, { key: "t", altKey: true }], section: "LINES", chartText: "line", angleAnchors: SEGMENT_ANGLES, dynamicAlertProjection: "dynamic-line", settingsFeatures: LINE_FAMILY_FEATURES }),
  tool("ray", "Ray", "lines", "ray", "two-point", 2, { officialDocs: ["https://www.tradingview.com/support/solutions/43000518113-ray-drawing-tool/"], chartText: "line", angleAnchors: SEGMENT_ANGLES, dynamicAlertProjection: "dynamic-line", defaultProperties: { lineWidth: 2, extend: "right" }, settingsFeatures: LINE_FAMILY_FEATURES }),
  tool("infoLine", "Info line", "lines", "infoLine", "two-point", 2, { officialDocs: ["https://www.tradingview.com/support/solutions/43000791601-info-line-drawing-tool/"], chartText: "line", angleAnchors: SEGMENT_ANGLES, dynamicAlertProjection: "dynamic-line", defaultProperties: { lineWidth: 2, lineStats: [...ALL_LINE_STATS], lineStatsPosition: "center", alwaysShowLineStats: true }, settingsFeatures: LINE_FAMILY_FEATURES }),
  tool("extendedLine", "Extended line", "lines", "extendedLine", "two-point", 2, { officialDocs: ["https://www.tradingview.com/support/solutions/43000518131-extended-line-drawing-tool/"], chartText: "line", angleAnchors: SEGMENT_ANGLES, dynamicAlertProjection: "dynamic-line", defaultProperties: { lineWidth: 2, extend: "both" }, settingsFeatures: LINE_FAMILY_FEATURES }),
  tool("trendAngle", "Trend angle", "lines", "trendAngle", "two-point", 2, { officialDocs: ["https://www.tradingview.com/support/solutions/43000791602-trend-angle-drawing-tool/"], dynamicAlertProjection: "dynamic-line", lineDecoration: "angle", angleAnchors: SEGMENT_ANGLES, coordinateRows: { points: 1, extra: "angle" }, settingsFeatures: ["line", "trendline-parity", "coordinates", "visibility", "templates"] }),
  tool("horizontal", "Horizontal line", "lines", "horizontal", "one-point", 1, { officialDocs: ["https://www.tradingview.com/support/solutions/43000518124-horizontal-line-drawing-tool/"], shortcuts: [{ key: "3", shiftKey: true }, { key: "h", altKey: true }], defaultProperties: { lineWidth: 2, showPriceLabels: true, fontSize: 12, textHAlign: "center", textVAlign: "middle" }, axisLine: { horizontal: "full" }, coordinateTimeEditable: false, chartText: "line", settingsFeatures: ["line", "text", "price-label", "coordinates", "visibility", "templates"], alertProjection: "point-price" }),
  tool("horizRay", "Horizontal ray", "lines", "horizRay", "one-point", 1, { officialDocs: ["https://www.tradingview.com/support/solutions/43000518121-horizontal-ray-drawing-tool/"], shortcuts: [{ key: "j", altKey: true }], defaultProperties: { lineWidth: 2, showPriceLabels: true, fontSize: 12, textHAlign: "center", textVAlign: "bottom" }, axisLine: { horizontal: "ray" }, settingsFeatures: ["line", "text", "price-label", "coordinates", "visibility", "templates"], alertProjection: "point-price" }),
  tool("vertical", "Vertical line", "lines", "vertical", "one-point", 1, { officialDocs: ["https://www.tradingview.com/support/solutions/43000518093-vertical-line-drawing-tool/"], shortcuts: [{ key: "v", altKey: true }], defaultProperties: { lineWidth: 2, showTimeLabel: true, extendLine: true, textHAlign: "center", textVAlign: "middle" }, axisLine: { vertical: true }, spansPanes: true, handleProfile: "none", coordinatePriceEditable: false, chartText: "line", dynamicAlertProjection: "time", settingsFeatures: ["line", "text", "pane-extend", "time-label", "coordinates", "visibility", "templates"] }),
  tool("crossLine", "Crossline", "lines", "crossLine", "one-point", 1, { officialDocs: ["https://www.tradingview.com/support/solutions/43000477747-crossline-drawing-tool/"], shortcuts: [{ key: "c", altKey: true }], defaultProperties: { lineWidth: 2, showPriceLabels: true, showTimeLabel: true }, axisLine: { horizontal: "full", vertical: true }, settingsFeatures: ["line", "price-label", "time-label", "coordinates", "visibility", "templates"] }),
  tool("channel", "Parallel channel", "lines", "channel", "fixed-multi-point", 2, { officialDocs: ["https://www.tradingview.com/support/solutions/43000518117-parallel-channel-drawing-tool/"], section: "CHANNELS", maxPoints: 3, angleAnchors: [...SEGMENT_ANGLES, [2, 3], [3, 2]], anchorCursors: ["default", "default", "default", "default", "ns-resize", "ns-resize"], dynamicAlertProjection: "dynamic-channel", strokeControls: { lineStyle: false }, coordinateRows: { points: 2, extra: "price-offset" }, defaultProperties: { lineWidth: 2, opacity: 0.2, textHAlign: "left", textVAlign: "top" }, settingsFeatures: ["channel-levels", "fill", "text", "coordinates", "visibility", "templates"] }),
  tool("regressionTrend", "Regression trend", "lines", "regression", "two-point", 2, {
    officialDocs: ["https://www.tradingview.com/support/solutions/43000518108-regression-trend-drawing-tool/"],
    rollout: "phase8-wave-d",
    dataSnapshot: "between-anchors",
    coordinatePriceEditable: false,
    selectionPriceMarkers: true,
    // tradingview.com toolbar (2026-12-16): Templates, Line tool width, Settings,
    // Add Alert - no colour or style buttons.
    toolbarColors: [],
    toolbarLineWidth: true,
    strokeControls: { lineStyle: false },
    dynamicAlertProjection: "dynamic-regression",
    coordinateLabels: ["#1", "#2"],
    defaultProperties: {
      lineWidth: 1,
      color: "#f23645",
      lineStyle: "dashed",
      opacity: 0.3,
      ...DEFAULT_REGRESSION_TREND_CONFIG,
    },
    settingsFeatures: [
      "regression-inputs",
      "regression-style",
      "coordinates",
      "visibility",
      "templates",
    ],
  }),
  tool("flatTopBottom", "Flat top/bottom", "lines", "flatChannel", "fixed-multi-point", 3, { officialDocs: ["https://www.tradingview.com/support/solutions/43000791603-flat-top-bottom-drawing-tool/"], maxPoints: 3, rollout: "phase8-wave-a", channelSecondLine: "flat", angleAnchors: LINE_END_ANGLE, dynamicAlertProjection: "dynamic-two-line-channel", defaultProperties: { lineWidth: 2, color: "#ff9800", fillColor: "#ff9800", opacity: 0.2, textHAlign: "left", textVAlign: "top" }, settingsFeatures: CHANNEL_VARIANT_FEATURES }),
  tool("disjointChannel", "Disjoint channel", "lines", "disjointChannel", "fixed-multi-point", 3, { officialDocs: ["https://www.tradingview.com/support/solutions/43000791604-disjoint-channel-drawing-tool/"], maxPoints: 3, rollout: "phase8-wave-a", channelSecondLine: "mirrored", angleAnchors: LINE_END_ANGLE, anchorCursors: ["default", "default", "ns-resize"], dynamicAlertProjection: "dynamic-two-line-channel", defaultProperties: { lineWidth: 2, color: "#089981", fillColor: "#089981", opacity: 0.2, textHAlign: "left", textVAlign: "top" }, settingsFeatures: CHANNEL_VARIANT_FEATURES }),
  tool("pitchfork", "Pitchfork", "lines", "pitchfork", "fixed-multi-point", 3, { officialDocs: ["https://www.tradingview.com/support/solutions/43000518141-pitchfork-drawing-tool/"], section: "PITCHFORKS", maxPoints: 3, rollout: "phase8-wave-b", strokeControls: { lineStyle: false }, defaultProperties: { lineWidth: 2, color: "#f23645", pitchforkStyle: "original" }, settingsFeatures: PITCHFORK_FEATURES }),
  tool("schiffPitchfork", "Schiff pitchfork", "lines", "schiffPitchfork", "fixed-multi-point", 3, { officialDocs: ["https://www.tradingview.com/support/solutions/43000518140-schiff-pitchfork-drawing-tool/"], maxPoints: 3, rollout: "phase8-wave-b", strokeControls: { lineStyle: false }, defaultProperties: { lineWidth: 2, color: "#f23645", pitchforkStyle: "schiff" }, settingsFeatures: PITCHFORK_FEATURES }),
  tool("modifiedSchiffPitchfork", "Modified Schiff pitchfork", "lines", "modifiedSchiffPitchfork", "fixed-multi-point", 3, { officialDocs: ["https://www.tradingview.com/support/solutions/43000791609-modified-schiff-pitchfork-drawing-tool/"], maxPoints: 3, rollout: "phase8-wave-b", strokeControls: { lineStyle: false }, defaultProperties: { lineWidth: 2, color: "#f23645", pitchforkStyle: "modified-schiff" }, settingsFeatures: PITCHFORK_FEATURES }),
  tool("insidePitchfork", "Inside pitchfork", "lines", "insidePitchfork", "fixed-multi-point", 3, { officialDocs: ["https://www.tradingview.com/support/solutions/43000518146-inside-pitchfork-drawing-tool/"], maxPoints: 3, rollout: "phase8-wave-b", strokeControls: { lineStyle: false }, defaultProperties: { lineWidth: 2, color: "#f23645", pitchforkStyle: "inside" }, settingsFeatures: PITCHFORK_FEATURES }),

  // Brushes (measured on tradingview.com 2026-12-03): Style tab = Line
  // (colour + thickness, left/right end Normal|Arrow) + Background (off,
  // stroke colour at 20%); Visibility; no Coordinates; selection shows a mark
  // on either end and axis bands only.
  tool("brush", "Brush", "shapes", "brush", "pointer-continuous", 1, { staysActive: true, officialDocs: ["https://www.tradingview.com/support/solutions/43000516987-brush-drawing-tool/"], section: "BRUSHES", handleProfile: "none", defaultProperties: { lineWidth: 2, color: "#00bcd4", channelBackground: false, opacity: 0.2, strokeSmoothing: "average" as const }, strokeControls: { lineStyle: false }, toolbarFill: false, selectionAxisMarkers: "band", settingsFeatures: ["line", "line-ends", "fill", "visibility", "templates"] }),
  // Highlighter: #f23645 at 20% opacity, 20 px, Thickness 8-96 px presets.
  tool("highlighter", "Highlighter", "shapes", "highlighter", "pointer-continuous", 1, { staysActive: true, handleProfile: "none", defaultProperties: { lineWidth: 20, color: "#f23645", opacity: 0.2, strokeSmoothing: "average" as const }, strokeControls: { lineStyle: false, widths: [8, 12, 20, 32, 48, 64, 80, 96], opacity: true }, selectionAxisMarkers: "band", settingsFeatures: ["line", "visibility", "templates"] }),
  // Arrow = TradingView's Trendline with an arrow right end (same dialog: Line
  // + ends, Extend, Middle point, Price labels, Stats; Text tab; Add Alert).
  tool("arrowMarker", "Arrow marker", "shapes", "arrowMarker", "two-point", 2, { section: "ARROWS", angleAnchors: SEGMENT_ANGLES, defaultProperties: { lineWidth: 2, color: "#1e53e5", textColor: "#1e53e5", fontSize: 16, bold: true, italic: false }, strokeControls: { lineStyle: false, width: false, label: "Color" }, toolbarColors: ARROW_MARKER_TOOLBAR_COLORS, textAlignment: false, settingsFeatures: ARROW_GLYPH_FEATURES }),
  tool("arrow", "Arrow", "shapes", "arrowLine", "two-point", 2, { officialDocs: ["https://www.tradingview.com/support/solutions/43000518134-arrow-drawing-tool/"], chartText: "line", angleAnchors: SEGMENT_ANGLES, dynamicAlertProjection: "dynamic-line", defaultProperties: { lineWidth: 2, color: "#2962ff", lineStart: "normal", lineEnd: "arrow", extend: "none" }, settingsFeatures: LINE_FAMILY_FEATURES }),
  tool("arrowMarkUp", "Arrow mark up", "shapes", "arrowUp", "one-point", 1, { officialDocs: ["https://www.tradingview.com/support/solutions/43000518087-arrow-marks-drawing-tools/"], defaultProperties: arrowMarkDefaults("#089981"), ...ARROW_MARK_OPTIONS }),
  tool("arrowMarkDown", "Arrow mark down", "shapes", "arrowDown", "one-point", 1, { officialDocs: ["https://www.tradingview.com/support/solutions/43000518087-arrow-marks-drawing-tools/"], defaultProperties: arrowMarkDefaults("#cc2f3c"), ...ARROW_MARK_OPTIONS }),
  tool("arrowMarkLeft", "Arrow mark left", "shapes", "arrowLeft", "one-point", 1, { preferredForCreation: false, defaultProperties: arrowMarkDefaults("#2962ff"), ...ARROW_MARK_OPTIONS }),
  tool("arrowMarkRight", "Arrow mark right", "shapes", "arrowRight", "one-point", 1, { preferredForCreation: false, defaultProperties: arrowMarkDefaults("#2962ff"), ...ARROW_MARK_OPTIONS }),
  // TradingView factory defaults (charting library, 2026-12-03): purple border 2px, 20% fill, text 14px same colour, Inside/Center, dashed 1px middle line off.
  tool("rectangle", "Rectangle", "shapes", "rectangle", "two-point", 2, { officialDocs: ["https://www.tradingview.com/support/solutions/43000516984-rectangle-drawing-tool/"], shortcuts: [{ key: "4", shiftKey: true }, { key: "r", altKey: true, shiftKey: true }], section: "SHAPES", styleFamily: "shape", handleProfile: "rect-8", chartText: "shape", defaultProperties: { lineWidth: 2, color: "#9c27b0", fillColor: "#9c27b0", opacity: 0.2, textColor: "#9c27b0", fontSize: 14, textVAlign: "middle", textHAlign: "center", middleLineStyle: "dashed", middleLineWidth: 1 }, shapeText: { layout: "box", alignment: true }, settingsFeatures: ["extend", "line", "fill", "text", "middle-line", "coordinates", "visibility", "templates"], alertProjection: "range-boundaries" }),
  tool("rotatedRect", "Rotated rectangle", "shapes", "rotatedRect", "fixed-multi-point", 2, { maxPoints: 3, anchorCursors: AXIS_SHAPE_CURSORS, styleFamily: "shape", strokeControls: { lineStyle: false }, angleAnchors: [...SEGMENT_ANGLES, [2, 1], [3, 1], [4, 1], [5, 1]], defaultProperties: { lineWidth: 2, color: "#4caf50", fillColor: "#4caf50", opacity: 0.2, widthOrigin: "axis" as const }, settingsFeatures: ["line", "fill", "visibility", "templates"] }),
  // Path: Line + Left end (Normal) / Right end (Arrow); Style + Visibility only.
  tool("path", "Path", "shapes", "path", "click-freeform", 2, { defaultProperties: { lineWidth: 2, color: "#2962ff", lineStart: "normal", lineEnd: "arrow" }, settingsFeatures: ["line", "line-ends", "visibility", "templates"] }),
  tool("circle", "Circle", "shapes", "circle", "two-point", 2, { officialDocs: ["https://www.tradingview.com/support/solutions/43000662172-circle-drawing-tool/"], styleFamily: "shape", strokeControls: { lineStyle: false }, chartText: "shape", angleAnchors: SEGMENT_ANGLES, defaultProperties: { lineWidth: 2, color: "#ff9800", fillColor: "#ff9800", opacity: 0.2, textColor: "#ff9800", fontSize: 14 }, shapeText: { layout: "inscribed", alignment: false }, settingsFeatures: ["line", "fill", "text", "coordinates", "visibility", "templates"] }),
  tool("ellipse", "Ellipse", "shapes", "ellipse", "fixed-multi-point", 3, { maxPoints: 3, officialDocs: ["https://www.tradingview.com/support/solutions/43000516988-ellipse-drawing-tool/"], styleFamily: "shape", strokeControls: { lineStyle: false }, anchorCursors: AXIS_SHAPE_CURSORS, chartText: "shape", angleAnchors: SEGMENT_ANGLES, defaultProperties: { lineWidth: 2, color: "#f23645", fillColor: "#f23645", opacity: 0.2, textColor: "#f23645", fontSize: 14 }, shapeText: { layout: "inscribed", alignment: false }, settingsFeatures: ["line", "fill", "text", "visibility", "templates"] }),
  tool("polyline", "Polyline", "shapes", "polyline", "click-freeform", 2, { officialDocs: ["https://www.tradingview.com/support/solutions/43000516986-polyline-drawing-tool/"], shortcuts: [{ key: "5", shiftKey: true }], styleFamily: "shape", freeformCloseOnFirstPoint: true, defaultProperties: { lineWidth: 2, color: "#00bcd4", fillColor: "#00bcd4", opacity: 0.2 }, settingsFeatures: ["line", "fill", "visibility", "templates"] }),
  tool("triangle", "Triangle", "shapes", "triangle", "fixed-multi-point", 3, { officialDocs: ["https://www.tradingview.com/support/solutions/43000516814-triangle-drawing-tool/"], maxPoints: 3, styleFamily: "shape", strokeControls: { lineStyle: false }, defaultProperties: { lineWidth: 2, color: "#089981", fillColor: "#089981", opacity: 0.2 }, settingsFeatures: ["line", "fill", "coordinates", "visibility", "templates"] }),
  tool("arc", "Arc", "shapes", "arc", "fixed-multi-point", 2, { officialDocs: ["https://www.tradingview.com/support/solutions/43000516989-arc-drawing-tool/"], maxPoints: 3, anchorCursors: ["default", "default", "chord-normal"], styleFamily: "shape", strokeControls: { lineStyle: false }, defaultProperties: { lineWidth: 2, color: "#e91e63", fillColor: "#e91e63", opacity: 0.2 }, settingsFeatures: ["line", "fill", "visibility", "templates"] }),
  // Curve / Double curve: Line, Left/Right end, Extend, Background (off, line colour at 20%).
  // Two clicks; the tools add the points between them (TradingView, 2026-12-03 and 23).
  tool("curve", "Curve", "shapes", "curve", "two-point", 2, { defaultProperties: { lineWidth: 2, color: "#2962ff", fillColor: "#2962ff", opacity: 0.2, channelBackground: false, lineStart: "normal", lineEnd: "normal", extend: "none", pointOrder: "ends-first" as const }, toolbarFill: false, settingsFeatures: ["line", "line-ends", "extend", "fill", "coordinates", "visibility", "templates"] }),
  tool("doubleCurve", "Double curve", "shapes", "doubleCurve", "two-point", 2, { defaultProperties: { lineWidth: 2, color: "#673ab7", fillColor: "#673ab7", opacity: 0.2, channelBackground: false, lineStart: "normal", lineEnd: "normal", extend: "none", pointOrder: "ends-first" as const }, toolbarFill: false, settingsFeatures: ["line", "line-ends", "extend", "fill", "coordinates", "visibility", "templates"] }),

  // Fibonacci tools: geometry, defaults and Style rows measured on tradingview.com and the
  // charting-library demo (2026-12-03). Renderers and the dialog read these entries.
  tool("fibRetracement", "Fib retracement", "fibonacci", "fib", "two-point", 2, { officialDocs: ["https://www.tradingview.com/support/solutions/43000518158-fibonacci-retracement-drawing-tool/"], shortcuts: [{ key: "7", shiftKey: true }, { key: "f", altKey: true }], section: "FIBONACCI", settingsProfile: "fib", alertProjection: "fib-retracement-levels", defaultProperties: FIB_PRICE_DEFAULTS, fibSettings: FIB_RETRACEMENT_SETTINGS }),
  tool("fibExtension", "Trend-based fib extension", "fibonacci", "fibExtension", "fixed-multi-point", 2, { officialDocs: ["https://www.tradingview.com/support/solutions/43000518137-trend-based-fib-extension-drawing-tool/"], maxPoints: 3, settingsProfile: "fib", alertProjection: "fib-extension-levels", defaultProperties: FIB_PRICE_DEFAULTS, fibSettings: FIB_RETRACEMENT_SETTINGS }),
  tool("fibChannel", "Fib channel", "fibonacci", "fibChannel", "fixed-multi-point", 3, { maxPoints: 3, rollout: "phase8-wave-b", settingsProfile: "fib", dynamicAlertProjection: "dynamic-fib-channel", defaultProperties: FIB_CHANNEL_DEFAULTS, fibSettings: { rows: ["levels-line", "extend", "levels", "use-one-color", "background", "prices", "levels-format", "labels", "font-size"], levelStroke: "color", toolbarWidth: false } }),
  tool("fibTimeZone", "Fib time zone", "fibonacci", "fibTimeZone", "two-point", 2, { officialDocs: ["https://www.tradingview.com/support/solutions/43000518155-fib-time-zone-drawing-tool/"], rollout: "phase8-wave-a", settingsProfile: "fib", defaultProperties: FIB_TIME_ZONE_DEFAULTS, fibSettings: { rows: ["levels", "use-one-color", "background", "labels-toggle"], levelStroke: "line", toolbarStyle: true } }),
  tool("fibSpeedFan", "Fib speed resistance fan", "fibonacci", "fibSpeedFan", "two-point", 2, { officialDocs: ["https://www.tradingview.com/support/solutions/43000518156-fib-speed-resistance-fan-drawing-tool/"], rollout: "phase8-wave-b", settingsProfile: "fib", angleAnchors: SEGMENT_ANGLES, defaultProperties: FIB_SPEED_FAN_DEFAULTS, fibSettings: { rows: ["levels", "price-labels-sides", "time-levels", "time-labels-sides", "use-one-color", "background", "grid", "reverse"], levelStroke: "color", toolbarStyle: true } }),
  tool("trendFibTime", "Trend-based fib time", "fibonacci", "trendFibTime", "fixed-multi-point", 3, { officialDocs: ["https://www.tradingview.com/support/solutions/43000518136-trend-based-fib-time-drawing-tool/"], maxPoints: 3, rollout: "phase8-wave-b", settingsProfile: "fib", defaultProperties: FIB_TREND_TIME_DEFAULTS, fibSettings: { rows: ["trend-line", "levels", "use-one-color", "background", "labels-toggle"], levelStroke: "line" } }),
  tool("fibCircles", "Fib circles", "fibonacci", "fibCircles", "two-point", 2, { officialDocs: ["https://www.tradingview.com/support/solutions/43000518159-fib-circles/"], rollout: "phase8-wave-b", settingsProfile: "fib", angleAnchors: SEGMENT_ANGLES, defaultProperties: FIB_CIRCLE_DEFAULTS, fibSettings: { rows: ["trend-line", "levels", "use-one-color", "background", "show-levels", "coeffs-percent"], levelStroke: "line" } }),
  tool("fibSpiral", "Fib spiral", "fibonacci", "spiral", "two-point", 2, { rollout: "phase8-wave-b", settingsProfile: "fib", defaultProperties: FIB_SPIRAL_DEFAULTS, fibSettings: { rows: ["spiral-line", "counterclockwise"], levelStroke: "line" } }),
  tool("fibSpeedArcs", "Fib speed resistance arcs", "fibonacci", "fibSpeedArcs", "two-point", 2, { officialDocs: ["https://www.tradingview.com/support/solutions/43000518157-fib-speed-resistance-arcs/"], rollout: "phase8-wave-b", settingsProfile: "fib", defaultProperties: FIB_CIRCLE_DEFAULTS, fibSettings: { rows: ["trend-line", "levels", "use-one-color", "background", "show-levels", "full-circles"], levelStroke: "line" } }),
  // Fib Wedge: three clicks (centre, first edge with radius, second edge); no Coordinates tab.
  tool("fibWedge", "Fib wedge", "fibonacci", "fibWedge", "fixed-multi-point", 2, { officialDocs: ["https://www.tradingview.com/support/solutions/43000518153-fib-wedge-drawing-tool/"], maxPoints: 3, rollout: "phase8-wave-b", settingsProfile: "fib", defaultProperties: FIB_WEDGE_DEFAULTS, fibSettings: { rows: ["trend-line", "levels", "use-one-color", "background", "show-levels"], levelStroke: "line" }, settingsFeatures: ["line", "fill", "fib-levels", "visibility", "templates"] }),
  // Pitchfan closes TradingView's Fibonacci list (2026-12-14); the Gann tools stay
  // hidden from the palette until users ask for them (2026-12-03).
  tool("pitchfan", "Pitchfan", "fibonacci", "pitchfan", "fixed-multi-point", 3, { officialDocs: ["https://www.tradingview.com/support/solutions/43000518143-pitchfan-drawing-tool/"], maxPoints: 3, rollout: "phase8-wave-b", settingsProfile: "fib", defaultProperties: PITCHFAN_DEFAULTS, fibSettings: { rows: ["median", "levels", "use-one-color", "background"], levelStroke: "line" } }),
  tool("gannFan", "Gann Fan", "fibonacci", "fib", "two-point", 2, {
    officialDocs: ["https://www.tradingview.com/support/solutions/43000518151-gann-fan-drawing-tool/"],
    rollout: "phase8-wave-b",
    preferredForCreation: false,
    gannFamily: "fan",
    gannScaleConstraint: "price-bar-ratio",
    defaultProperties: {
      lineWidth: 2,
      gann: cloneGannConfig(DEFAULT_GANN_FAN_CONFIG),
    },
    settingsFeatures: ["line", "gann", "coordinates", "visibility", "templates"],
  }),
  tool("gannSquare", "Gann Square", "fibonacci", "square", "two-point", 2, {
    officialDocs: ["https://www.tradingview.com/support/solutions/43000518149-gann-square-drawing-tool/"],
    rollout: "phase8-wave-b",
    preferredForCreation: false,
    styleFamily: "shape",
    gannFamily: "square",
    gannScaleConstraint: "price-bar-ratio",
    defaultProperties: {
      lineWidth: 2,
      gann: cloneGannConfig(DEFAULT_GANN_SQUARE_CONFIG),
    },
    settingsFeatures: ["line", "gann", "coordinates", "visibility", "templates"],
  }),
  tool("gannBox", "Gann Box", "fibonacci", "square", "two-point", 2, {
    officialDocs: ["https://www.tradingview.com/support/solutions/43000518152-gann-box-drawing-tool/"],
    rollout: "phase8-wave-b",
    preferredForCreation: false,
    styleFamily: "shape",
    gannFamily: "box",
    gannScaleConstraint: "price-bar-ratio",
    defaultProperties: {
      lineWidth: 2,
      gann: cloneGannConfig(DEFAULT_GANN_BOX_CONFIG),
    },
    settingsFeatures: ["line", "gann", "coordinates", "visibility", "templates"],
  }),
  tool("fib", "Fib (legacy)", "fibonacci", "fib", "two-point", 2, { preferredForCreation: false, settingsProfile: "fib", alertProjection: "fib-retracement-levels", defaultProperties: FIB_PRICE_DEFAULTS, fibSettings: FIB_RETRACEMENT_SETTINGS }),
  // Patterns menu of TradingView (2026-12-22), complete.
  chartPattern("xabcdPattern", "XABCD pattern", ["X", "A", "B", "C", "D"], { color: "#2962ff", background: true, section: "CHART PATTERNS" }),
  chartPattern("cypherPattern", "Cypher pattern", ["X", "A", "B", "C", "D"], { color: "#2962ff", background: true }),
  chartPattern("headShouldersPattern", "Head and shoulders", ["Start", "Left shoulder", "Neck 1", "Head", "Neck 2", "Right shoulder", "End"], { color: "#089981", background: true }),
  chartPattern("abcdPattern", "ABCD pattern", ["A", "B", "C", "D"], { color: "#089981" }),
  chartPattern("trianglePattern", "Triangle pattern", ["A", "B", "C", "D"], { color: "#673ab7", background: true }),
  chartPattern("threeDrivesPattern", "Three drives pattern", ["Start", "Drive 1", "A", "Drive 2", "B", "Drive 3", "End"], { color: "#673ab7" }),
  elliottWave("elliottImpulse", "Elliott impulse wave", ["1", "2", "3", "4", "5"], "#3d85c6", { section: "ELLIOTT WAVES" }),
  elliottWave("elliottCorrection", "Elliott correction wave", ["A", "B", "C"], "#3d85c6"),
  elliottWave("elliottTriangle", "Elliott triangle wave", ["A", "B", "C", "D", "E"], "#ff9800"),
  elliottWave("elliottDoubleCombo", "Elliott double combo wave", ["W", "X", "Y"], "#6aa84f"),
  elliottWave("elliottTripleCombo", "Elliott triple combo wave", ["W", "X", "Y", "X", "Z"], "#6aa84f"),
  tool("cyclicLines", "Cyclic lines", "patterns", "cyclicLines", "two-point", 2, {
    ...PATTERN_OPTIONS,
    section: "CYCLES",
    rollout: "phase8-wave-a",
    defaultProperties: { lineWidth: 2, color: "#80ccdb" },
    patternSettings: { rows: ["line"], lineLabel: "Lines" },
  }),
  tool("timeCycles", "Time cycles", "patterns", "timeCycles", "two-point", 2, {
    ...PATTERN_OPTIONS,
    sharedPointPrice: true,
    strokeControls: {},
    defaultProperties: { lineWidth: 2, color: "#159980", fillColor: "#6aa84f", opacity: 0.5, channelBackground: true },
    patternSettings: { rows: ["line", "background"] },
    toolbarColors: [PATTERN_TOOLBAR_COLORS.line, PATTERN_TOOLBAR_COLORS.fill],
    toolbarLineWidth: true,
    toolbarFill: true,
  }),
  tool("sineLine", "Sine line", "patterns", "sineLine", "two-point", 2, {
    ...PATTERN_OPTIONS,
    rollout: "phase8-wave-c",
    strokeControls: {},
    defaultProperties: { lineWidth: 2, color: "#159980" },
    patternSettings: { rows: ["line"], lineLabel: "Lines" },
  }),
  tool("long", "Long position", "measurements", "long", "one-point", 1, { section: "FORECASTING", shortcuts: [{ key: "8", shiftKey: true }], handleProfile: "position-6", settingsOverlay: "position-dialog", lifecycleExtension: "position-resolution", settingsProfile: "position", positionSide: "long", toolbarColors: POSITION_TOOLBAR_COLORS, defaultProperties: POSITION_DEFAULTS, viewportCulling: "always-render", coordinateLabels: ["Entry", "Target", "Stop"], alertProjection: "position-levels" }),
  tool("short", "Short position", "measurements", "short", "one-point", 1, { section: "FORECASTING", shortcuts: [{ key: "9", shiftKey: true }], handleProfile: "position-6", settingsOverlay: "position-dialog", lifecycleExtension: "position-resolution", settingsProfile: "position", positionSide: "short", toolbarColors: POSITION_TOOLBAR_COLORS, defaultProperties: POSITION_DEFAULTS, viewportCulling: "always-render", coordinateLabels: ["Entry", "Target", "Stop"], alertProjection: "position-levels" }),
  tool("forecast", "Position forecast", "measurements", "positionForecast", "two-point", 2, { section: "FORECASTING", maxPoints: 2, rollout: "phase8-wave-d", settingsProfile: "measure", styleFamily: "shape", strokeControls: { lineStyle: false }, defaultProperties: FORECAST_DEFAULTS, measureSettings: { rows: ["line", "forecast-colors"] }, settingsFeatures: ["measure", "coordinates", "visibility", "templates"], viewportCulling: "always-render" }),
  tool("barsPattern", "Bars pattern", "measurements", "barsPattern", "two-point", 2, { section: "FORECASTING", rollout: "phase8-wave-d", dataSnapshot: "between-anchors", defaultProperties: { color: "#2962ff", lineWidth: 1 } }),
  tool("ghostFeed", "Ghost feed", "measurements", "ghostFeed", "two-point", 2, { section: "FORECASTING", rollout: "phase8-wave-d", dataSnapshot: "between-anchors", defaultProperties: { color: "#808080", lineWidth: 1, opacity: 0.5 } }),
  tool("sector", "Sector", "measurements", "sector", "fixed-multi-point", 3, { section: "FORECASTING", maxPoints: 3, rollout: "phase8-wave-d", settingsProfile: "measure", styleFamily: "shape", strokeControls: { lineStyle: false }, defaultProperties: SECTOR_DEFAULTS, measureSettings: { rows: ["sector-background", "sector-border"] }, toolbarColors: SECTOR_TOOLBAR_COLORS, toolbarLineWidth: true, settingsFeatures: ["measure", "visibility", "templates"] }),
  tool("anchoredVWAP", "Anchored VWAP", "measurements", "anchoredVwap", "one-point", 1, {
    section: "VOLUME-BASED",
    officialDocs: ["https://www.tradingview.com/support/solutions/43000669764-anchored-vwap-drawing-tool/"],
    rollout: "phase8-wave-d",
    study: "anchored-vwap",
    dataSnapshot: "anchor-to-latest",
    viewportCulling: "always-render",
    coordinatePriceEditable: false,
    bodyDrag: false,
    strokeControls: { lineStyle: false },
    defaultProperties: { color: "#1e88e5", lineWidth: 1 },
    settingsFeatures: ["study-inputs", "study-style", "visibility", "templates"],
  }),
  tool("fixedVolumeProfile", "Fixed range volume profile", "measurements", "fixedVolumeProfile", "two-point", 2, {
    ...PROFILE_OPTIONS,
    officialDocs: ["https://www.tradingview.com/support/solutions/43000707985-fixed-range-volume-profile-drawing-tool/", "https://www.tradingview.com/support/solutions/43000502040-volume-profile-indicators-basic-concepts/"],
    study: "fixed-profile",
    dataSnapshot: "between-anchors",
    coordinateLabels: ["#1", "#2"],
  }),
  tool("anchoredVolumeProfile", "Anchored volume profile", "measurements", "anchoredVolumeProfile", "one-point", 1, {
    ...PROFILE_OPTIONS,
    officialDocs: ["https://www.tradingview.com/support/solutions/43000707989-anchored-volume-profile-drawing-tool/", "https://www.tradingview.com/support/solutions/43000502040-volume-profile-indicators-basic-concepts/"],
    study: "anchored-profile",
    dataSnapshot: "anchor-to-latest",
    coordinateLabels: ["#1"],
  }),
  tool("priceRange", "Price range", "measurements", "priceRange", "two-point", 2, { section: "MEASURERS", rollout: "phase8-wave-a", settingsProfile: "measure", styleFamily: "shape", strokeControls: { lineStyle: false }, toolbarFill: true, defaultProperties: { ...RANGE_DEFAULTS, rangeStats: PRICE_RANGE_STATS }, measureSettings: { rows: ["line", "background", "extend-horizontal", "stats", "label", "label-background"], stats: PRICE_RANGE_STATS }, settingsFeatures: RANGE_FEATURES }),
  tool("dateRange", "Date range", "measurements", "dateRange", "two-point", 2, { section: "MEASURERS", rollout: "phase8-wave-a", settingsProfile: "measure", styleFamily: "shape", strokeControls: { lineStyle: false }, toolbarFill: true, defaultProperties: { ...RANGE_DEFAULTS, rangeStats: DATE_RANGE_STATS }, measureSettings: { rows: ["line", "background", "extend-vertical", "stats", "label", "label-background"], stats: DATE_RANGE_STATS }, settingsFeatures: RANGE_FEATURES }),
  tool("datePriceRange", "Date and price range", "measurements", "datePriceRange", "two-point", 2, { section: "MEASURERS", rollout: "phase8-wave-a", settingsProfile: "measure", styleFamily: "shape", strokeControls: { lineStyle: false }, toolbarFill: true, defaultProperties: { ...RANGE_DEFAULTS, rangeStats: DATE_PRICE_RANGE_STATS }, measureSettings: { rows: ["line", "border", "background", "stats", "label", "label-background"], stats: DATE_PRICE_RANGE_STATS }, settingsFeatures: RANGE_FEATURES }),
  tool("text", "Text", "annotations", "text", "one-point", 1, { officialDocs: ["https://www.tradingview.com/support/solutions/43000516983-text-drawing-tool/"], shortcuts: [{ key: "6", shiftKey: true }], section: "TEXT AND NOTES", styleFamily: "text", overlayExtension: "text-editor", chartText: "edit", anchorCursors: ["ew-resize"], screenAnchorable: true, defaultProperties: TEXT_DEFAULTS, settingsFeatures: ["text", "visibility", "templates"] }),
  tool("emoji", "Emoji", "icons", "emoji", "one-point", 1, ICON_OPTIONS),
  tool("sticker", "Sticker", "icons", "emoji", "one-point", 1, ICON_OPTIONS),
  tool("icon", "Icon", "icons", "emoji", "one-point", 1, {
    ...ICON_OPTIONS,
    patternSettings: { rows: ["color"] },
    toolbarColors: ICON_TOOLBAR_COLORS,
    settingsFeatures: ["pattern", "visibility", "templates"],
  }),
  tool("note", "Note", "annotations", "text", "one-point", 1, { preferredForCreation: false, officialDocs: ["https://www.tradingview.com/support/solutions/43000737571-note-drawing-tool/"], rollout: "phase8-wave-a", styleFamily: "text", overlayExtension: "text-editor" }),
  tool("priceNote", "Price note", "annotations", "text", "two-point", 2, { preferredForCreation: false, rollout: "phase8-wave-a", styleFamily: "text", chartText: "edit", angleAnchors: SEGMENT_ANGLES, settingsFeatures: ["line", "text", "coordinates", "visibility", "templates"], alertProjection: "point-price" }),
  tool("pin", "Pin", "annotations", "pin", "one-point", 1, { preferredForCreation: false, rollout: "phase8-wave-a", styleFamily: "text", overlayExtension: "text-editor" }),
  tool("table", "Table", "annotations", "square", "two-point", 2, { preferredForCreation: false, officialDocs: ["https://www.tradingview.com/support/solutions/43000744162-table-drawing-tool/"], rollout: "phase8-wave-d", contentKind: "table", styleFamily: "shape", handleProfile: "table-grid", defaultProperties: { lineWidth: 2, content: { kind: "table", cells: [["Header", "Value"], ["Row", "—"]] } }, settingsFeatures: ["line", "fill", "text", "coordinates", "visibility", "templates"] }),
  tool("callout", "Callout", "annotations", "text", "two-point", 2, { preferredForCreation: false, officialDocs: ["https://www.tradingview.com/support/solutions/43000516978-callout-drawing-tool/"], rollout: "phase8-wave-a", styleFamily: "shape", chartText: "edit" }),
  tool("comment", "Comment", "annotations", "text", "one-point", 1, { preferredForCreation: false, officialDocs: ["https://www.tradingview.com/support/solutions/43000516981-comment-drawing-tool/"], rollout: "phase8-wave-a", styleFamily: "text", overlayExtension: "text-editor" }),
  tool("priceLabel", "Price label", "annotations", "text", "one-point", 1, { preferredForCreation: false, officialDocs: ["https://www.tradingview.com/support/solutions/43000518083-price-label/"], rollout: "phase8-wave-a", styleFamily: "text", overlayExtension: "text-editor", alertProjection: "point-price" }),
  tool("signpost", "Signpost", "annotations", "text", "one-point", 1, { preferredForCreation: false, rollout: "phase8-wave-a", styleFamily: "text", overlayExtension: "text-editor" }),
  tool("flag", "Flag mark", "annotations", "text", "one-point", 1, { preferredForCreation: false, officialDocs: ["https://www.tradingview.com/support/solutions/43000518085-flag-mark-drawing-tool/"], rollout: "phase8-wave-a", styleFamily: "text", overlayExtension: "text-editor" }),
  tool("image", "Image", "annotations", "image", "one-point", 1, { section: "CONTENT", rollout: "phase8-wave-d", contentKind: "image", styleFamily: "shape", settingsProfile: "image", handleProfile: "corner-box-4", overlayExtension: "image-upload", pixelSized: true, magnetEligible: false, defaultProperties: { lineWidth: 1, opacity: 1, content: { kind: "image" } }, toolbarFill: false, toolbarColors: NO_TOOLBAR_COLORS, settingsFeatures: ["image", "visibility", "templates"] }),
  tool("socialEmbed", "X post / idea", "annotations", "text", "one-point", 1, { preferredForCreation: false, rollout: "phase8-wave-d", contentKind: "social", styleFamily: "text", overlayExtension: "text-editor" }),
] satisfies readonly DrawingToolManifestEntry[]);

/** Left toolbar groups; labels are TradingView's flyout titles (tradingview.com, 2026-12-11). */
export const DRAWING_TOOL_GROUPS = Object.freeze([
  { id: "cursor", label: "Cursors", iconKey: "cross", defaultTool: "crosshair" },
  { id: "lines", label: "Trend tools", iconKey: "trend", defaultTool: "trendline" },
  { id: "shapes", label: "Geometric shapes", iconKey: "brush", defaultTool: "brush" },
  { id: "fibonacci", label: "Gann and Fibonacci tools", iconKey: "fib", defaultTool: "fibRetracement" },
  { id: "patterns", label: "Patterns", iconKey: "xabcdPattern", defaultTool: "xabcdPattern" },
  { id: "measurements", label: "Forecasting and measurement tools", iconKey: "long", defaultTool: "long" },
  { id: "annotations", label: "Annotation tools", iconKey: "text", defaultTool: "text" },
  { id: "icons", label: "Icons", iconKey: "emoji", defaultTool: "emoji" },
] satisfies readonly DrawingToolGroupDefinition[]);

const manifestById = new Map<DrawingTool, DrawingToolManifestEntry>();
const toolByShortcut = new Map<string, DrawingTool>();

function shortcutSignature(shortcut: DrawingToolShortcut): string {
  const key = shortcut.key.length === 1
    ? shortcut.key.toLowerCase()
    : shortcut.key;
  return [
    shortcut.ctrlKey === true ? "ctrl" : "",
    shortcut.metaKey === true ? "meta" : "",
    shortcut.altKey === true ? "alt" : "",
    shortcut.shiftKey === true ? "shift" : "",
    key,
  ].join("+");
}

for (const definition of DRAWING_TOOL_MANIFEST) {
  if (manifestById.has(definition.id)) throw new Error(`Duplicate drawing tool id: ${definition.id}`);
  manifestById.set(definition.id, definition);
  for (const shortcut of definition.shortcuts) {
    const signature = shortcutSignature(shortcut);
    const existing = toolByShortcut.get(signature);
    if (existing) {
      throw new Error(
        `Duplicate drawing tool shortcut ${formatDrawingToolShortcut(shortcut)}: ${existing}, ${definition.id}`,
      );
    }
    toolByShortcut.set(signature, definition.id);
  }
}
if (manifestById.size !== ALL_DRAWING_TOOL_IDS.length || ALL_DRAWING_TOOL_IDS.some((id) => !manifestById.has(id))) {
  throw new Error("Drawing tool manifest is incomplete");
}

export function getDrawingToolManifestEntry(toolId: DrawingTool): DrawingToolManifestEntry {
  const definition = manifestById.get(toolId);
  if (!definition) throw new Error(`Unknown drawing tool: ${toolId}`);
  return definition;
}

/** Resolve a key event shape without duplicating tool knowledge in UI hooks. */
/** True for a tool drawn across every pane (`spansPanes`); false for unknown ids. */
export function drawingToolSpansPanes(toolId: DrawingTool): boolean {
  return manifestById.get(toolId)?.spansPanes === true;
}

/**
 * True when this drawing runs through every pane: a `spansPanes` tool whose
 * "Extend" box is on (tradingview.com Vertical line, 2026-12-16: unchecked, the
 * line stays in its own pane). Payloads without the field keep spanning.
 */
export function drawingSpansPanes(drawing: { tool: DrawingTool; extendLine?: boolean }): boolean {
  return drawingToolSpansPanes(drawing.tool) && drawing.extendLine !== false;
}

export function getDrawingToolForShortcut(
  shortcut: DrawingToolShortcut,
): DrawingTool | undefined {
  return toolByShortcut.get(shortcutSignature(shortcut));
}

export function formatDrawingToolShortcut(
  shortcut: DrawingToolShortcut,
): string {
  const parts: string[] = [];
  if (shortcut.ctrlKey) parts.push("Ctrl");
  if (shortcut.metaKey) parts.push("Meta");
  if (shortcut.altKey) parts.push("Alt");
  if (shortcut.shiftKey) parts.push("Shift");
  parts.push(shortcut.key.length === 1 ? shortcut.key.toUpperCase() : shortcut.key);
  return parts.join(" + ");
}

export function getDrawingToolPositionSide(
  toolId: DrawingTool,
): "long" | "short" | undefined {
  return getDrawingToolManifestEntry(toolId).positionSide;
}

/** Creation-only kill switch. Adapters/codecs remain active for saved drawings. */
export function isDrawingToolCreationEnabled(
  toolId: DrawingTool,
  phase8WaveAEnabled = process.env.NEXT_PUBLIC_DRAWING_PHASE8_WAVE_A !== "false",
  phase8WaveBEnabled = process.env.NEXT_PUBLIC_DRAWING_PHASE8_WAVE_B !== "false",
  phase8WaveCEnabled = process.env.NEXT_PUBLIC_DRAWING_PHASE8_WAVE_C !== "false",
  phase8WaveDEnabled = process.env.NEXT_PUBLIC_DRAWING_PHASE8_WAVE_D !== "false",
): boolean {
  const definition = getDrawingToolManifestEntry(toolId);
  if (definition.rollout === "phase8-wave-a") return phase8WaveAEnabled;
  if (definition.rollout === "phase8-wave-b") return phase8WaveBEnabled;
  if (definition.rollout === "phase8-wave-c") return phase8WaveCEnabled;
  if (definition.rollout === "phase8-wave-d") return phase8WaveDEnabled;
  return true;
}

/**
 * Whether a tool appears in the drawing palettes (desktop toolbar flyouts and
 * the mobile Draw sheet). Legacy/duplicate entries are hidden; cursor variants
 * and Eraser are non-persistent but still listed so users can leave a drawing
 * mode. Both platforms use this so they expose the same catalog.
 */
export function isDrawingToolListedInPalette(entry: DrawingToolManifestEntry): boolean {
  return (
    entry.group != null &&
    (entry.preferredForCreation || entry.group === "cursor") &&
    isDrawingToolCreationEnabled(entry.id)
  );
}

export const DRAWING_TOOLS: DrawingTool[] = DRAWING_TOOL_MANIFEST.filter((entry) => entry.persistent).map((entry) => entry.id);
export const MODE_TOOLS: DrawingTool[] = DRAWING_TOOL_MANIFEST.filter((entry) => !entry.persistent).map((entry) => entry.id);
export const SHAPE_TOOLS: DrawingTool[] = DRAWING_TOOL_MANIFEST.filter((entry) => entry.styleFamily === "shape").map((entry) => entry.id);

export function styleFamily(toolId: DrawingTool): StyleFamily {
  return getDrawingToolManifestEntry(toolId).styleFamily;
}

export function normalizeFavoriteDrawingTools(tools: readonly string[]): DrawingTool[] {
  const seen = new Set<string>();
  const result: DrawingTool[] = [];
  for (const id of tools) {
    const definition = manifestById.get(id as DrawingTool);
    if (!definition?.favoriteEligible || seen.has(id)) continue;
    seen.add(id);
    result.push(definition.id);
  }
  return result;
}

/**
 * Effective value of a drawing property: the drawing's own value, else the
 * tool's manifest default. Tool variants that share one adapter (Trendline /
 * Ray / Extended line / Info line, the four Pitchforks) differ only by these
 * defaults, and historical payloads saved before a property existed resolve
 * to the tool's default instead of a hard-coded per-tool branch.
 */
export function resolveDrawingProperty<
  TDrawing extends { tool: DrawingTool },
  TKey extends keyof TDrawing & string,
>(drawing: TDrawing, key: TKey): TDrawing[TKey] {
  const own = drawing[key];
  if (own !== undefined) return own;
  const defaults = getDrawingToolManifestEntry(drawing.tool).defaultProperties as
    Readonly<Record<string, unknown>>;
  return defaults[key] as TDrawing[TKey];
}
