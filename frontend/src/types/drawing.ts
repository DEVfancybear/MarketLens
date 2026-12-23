/** User drawing primitives rendered on the chart overlay canvas. */
import type { DrawingTool } from "./drawingToolManifest";
import type { Timeframe } from "./market";
import type { GannConfig } from "./gann";
import type { RegressionTrendProperties } from "./regressionTrend";
import type { StudyOverrides } from "./studyTools";
import type { MeasureToolProperties } from "./measureTools";
import type { PatternToolProperties } from "./patternTools";
export type { DrawingTool } from "./drawingToolManifest";
export { ALL_DRAWING_TOOL_IDS } from "./drawingToolManifest";
export * from "./regressionTrend";
export * from "./studyTools";
export * from "./fibLevels";
export * from "./measureTools";
export * from "./patternTools";

export type LineStyle = "solid" | "dashed" | "dotted";
export type LineEnd = "normal" | "arrow";

export type LineStat =
  | "priceRange"
  | "percentChange"
  | "pips"
  | "barsRange"
  | "dateTimeRange"
  | "distance"
  | "angle";
export type LineStatsPosition = "left" | "center" | "right" | "auto";

export const LINE_STATS: readonly { id: LineStat; label: string }[] = [
  { id: "priceRange", label: "Price range" },
  { id: "percentChange", label: "Percent change" },
  { id: "pips", label: "Change in pips" },
  { id: "barsRange", label: "Bars range" },
  { id: "dateTimeRange", label: "Date/time range" },
  { id: "distance", label: "Distance" },
  { id: "angle", label: "Angle" },
] as const;

export interface ChannelLevelConfig {
  value: number;
  enabled: boolean;
  color?: string;
  lineStyle?: LineStyle;
  lineWidth?: number;
}

/** TradingView's Pitchfork "Style" selector; one tool, four median constructions. */
export type PitchforkStyle = "original" | "schiff" | "modified-schiff" | "inside";

export const PITCHFORK_STYLES: readonly { id: PitchforkStyle; label: string }[] = [
  { id: "original", label: "Original" },
  { id: "schiff", label: "Schiff" },
  { id: "modified-schiff", label: "Modified Schiff" },
  { id: "inside", label: "Inside" },
] as const;

/**
 * Legacy grouped Long/Short stats (`positionStats`, before 2026-12-03). Read
 * only to migrate old drawings; see `resolvePositionInfoBlocks`.
 */
export type PositionStat = "percent" | "ticks" | "rr" | "amount";

/**
 * TradingView's Long/Short "Stats" multi-select (Style > Info): eleven
 * independent info blocks, all on by default (charting library property
 * `infoBlocks`, measured 2026-12-03). Ids match TradingView's keys.
 */
export type PositionInfoBlock =
  | "tpPriceOffset"
  | "tpPercentOffset"
  | "tpTickOffset"
  | "tpAmount"
  | "openClosePL"
  | "qty"
  | "riskRewardRatio"
  | "slPriceOffset"
  | "slPercentOffset"
  | "slTickOffset"
  | "slAmount";

/** All info blocks in TradingView's dialog order, with its labels. */
export const POSITION_INFO_BLOCKS: readonly { id: PositionInfoBlock; label: string }[] = [
  { id: "tpPriceOffset", label: "TP price offset" },
  { id: "tpPercentOffset", label: "TP percent offset" },
  { id: "tpTickOffset", label: "TP tick offset" },
  { id: "tpAmount", label: "TP amount" },
  { id: "openClosePL", label: "Open/closed PL" },
  { id: "qty", label: "Qty" },
  { id: "riskRewardRatio", label: "Risk/reward ratio" },
  { id: "slPriceOffset", label: "SL price offset" },
  { id: "slPercentOffset", label: "SL percent offset" },
  { id: "slTickOffset", label: "SL tick offset" },
  { id: "slAmount", label: "SL amount" },
];

const LEGACY_POSITION_STAT_BLOCKS: Record<PositionStat, readonly PositionInfoBlock[]> = {
  percent: ["tpPercentOffset", "slPercentOffset"],
  ticks: ["tpTickOffset", "slTickOffset"],
  amount: ["tpAmount", "slAmount"],
  rr: ["riskRewardRatio"],
};

/**
 * Info blocks a position shows. `positionInfoBlocks` wins; a drawing saved
 * with the legacy `positionStats` keeps what it showed then (price offsets,
 * PnL and Qty were always on); a drawing with neither shows everything.
 */
export function resolvePositionInfoBlocks(
  drawing: { positionInfoBlocks?: readonly PositionInfoBlock[]; positionStats?: readonly PositionStat[] },
): ReadonlySet<PositionInfoBlock> {
  if (Array.isArray(drawing.positionInfoBlocks)) return new Set(drawing.positionInfoBlocks);
  const legacy = drawing.positionStats;
  if (!Array.isArray(legacy) || legacy.length === 0) {
    return new Set(POSITION_INFO_BLOCKS.map((block) => block.id));
  }
  const blocks = new Set<PositionInfoBlock>(["tpPriceOffset", "slPriceOffset", "openClosePL", "qty"]);
  for (const stat of legacy) {
    for (const block of LEGACY_POSITION_STAT_BLOCKS[stat as PositionStat] ?? []) blocks.add(block);
  }
  return blocks;
}

export type FibTextMode = "values" | "percent";
export type FibAlignH = "left" | "center" | "right";
export type FibAlignV = "top" | "middle" | "bottom";

export interface FibLevelConfig {
  value: number;
  enabled: boolean;
  color: string;
  text?: string;
  /** Per-level stroke (TradingView "colour + thickness" level rows). */
  lineWidth?: number;
  lineStyle?: LineStyle;
}

export interface Point {
  /** UTC timestamp (seconds). */
  time: number;
  price: number;
  /** Optional normalized pointer pressure reserved for pressure-aware strokes. */
  pressure?: number;
}

export interface DrawingIntervalVisibility {
  /** Explicit supported intervals. Omitted on a drawing means all intervals. */
  timeframes: Timeframe[];
  /**
   * The Visibility tab's typed rows (unit id -> checkbox + from / to), kept so
   * the dialog shows what was entered (Minutes 2-58) like tradingview.com even
   * though the chart only has some of those intervals. `timeframes` stays the
   * source of truth for drawing; a row that no longer matches it is ignored.
   */
  ranges?: Partial<Record<string, { enabled: boolean; from: number; to: number }>>;
}

/** Persisted group identity shared by every drawing in the same object-tree group. */
export interface DrawingGroup {
  id: string;
  name: string;
}

export type DrawingSyncMode = "chart-only" | "layout-symbol" | "global";

/** Scope binding used to project a flat persisted object into a layout/chart. */
export interface DrawingSyncBinding {
  mode: DrawingSyncMode;
  symbol: string;
  layoutId?: string;
  chartId?: string;
}

export interface DrawingDataBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

/** Chart bars captured when a data tool was placed, for when the chart does not hold them. */
export interface DrawingDataSnapshot {
  version: 1;
  symbol: string;
  capturedAt: number;
  samples: DrawingDataBar[];
}

export interface DrawingRichContent {
  kind: "table" | "image" | "social";
  sourceUrl?: string;
  alt?: string;
  cells?: string[][];
}

export interface PositionDrawingExecution {
  accountId: string;
  clientCommandId: string;
  status: "submitting" | "pending" | "running" | "closed" | "rejected";
  brokerOrderId?: string;
  brokerPositionId?: string;
  updatedAt: number;
}

export interface BaseDrawing
  extends RegressionTrendProperties, MeasureToolProperties,
    PatternToolProperties {
  /** Persisted frontend payload schema. Unversioned historical payloads decode as v1. */
  schemaVersion?: number;
  id: string;
  tool: DrawingTool;
  /** Optional user-facing label shown in settings and the Object Tree. */
  name?: string;
  /** Group metadata is repeated on members so it survives the flat drawing API. */
  group?: DrawingGroup;
  /** Historical drawings without this field decode as globally synchronized. */
  sync?: DrawingSyncBinding;
  color: string;
  lineWidth: number;
  points: Point[];
  /**
   * Indicator the drawing belongs to (TradingView `ownerSource`). Absent: the
   * price series. A drawing made in an indicator pane stores its points on
   * that indicator's scale (RSI 0-100), follows the indicator to another pane
   * and is removed with it.
   */
  ownerIndicatorId?: string;
  /** Bounded copy of the chart bars a data tool was placed on. */
  dataSnapshot?: DrawingDataSnapshot;
  /** Changed inputs and styles of a study tool (`resolveStudy`): Anchored VWAP, volume profiles. */
  study?: StudyOverrides;
  /** Sanitized, script-free rich content model. */
  content?: DrawingRichContent;
  /**
   * Image tool size in CSS px (TradingView cssWidth/cssHeight): the picture
   * keeps this size on zoom and is centred on its single anchor.
   */
  imageSize?: { width: number; height: number };
  /**
   * Emoji, Sticker and Icon: side of the picture in CSS px (TradingView, 72 at
   * first). Absent on those saved before 2026-12-23, which had a font size.
   */
  iconSize?: number;
  /** Emoji, Sticker and Icon: clockwise turn in radians. */
  rotation?: number;
  text?: string;
  /**
   * Where the Text tool's anchor sits on its box. "top-left" is TradingView's
   * (new drawings); absent = the historical baseline-left anchor, so saved
   * text does not shift.
   */
  textOrigin?: "top-left";
  /** Text tool with `textWrap`: the width its lines wrap to, in px; default 200. */
  textWrapWidth?: number;
  /**
   * Where the Rotated rectangle's third point measures its width from. "axis"
   * is TradingView's (new drawings: the first two points are the middle line);
   * absent = the side between the first two points, so saved ones do not move.
   */
  widthOrigin?: "axis";
  /**
   * How a Brush or Highlighter stroke runs through its samples. "average" is
   * TradingView's (new drawings); absent on strokes saved before 2026-12-23,
   * which keep the curve they were drawn with.
   */
  strokeSmoothing?: "average";
  /**
   * Order of the points of a Curve or Double curve. "ends-first" is
   * TradingView's (new drawings): both ends, then the points between them that
   * the curve runs through. Absent = along the curve, as older ones are saved.
   */
  pointOrder?: "ends-first";
  /** Font size (px) of the text. Defaults to 13. */
  fontSize?: number;
  /** Line style: solid (default), dashed, or dotted. */
  lineStyle?: LineStyle;
  /** Optional endpoint decorations for finite two-point line tools. */
  lineStart?: LineEnd;
  lineEnd?: LineEnd;
  /** Trendline parity controls. */
  showMidpoint?: boolean;
  showPriceLabels?: boolean;
  /** Axis-time label for vertical/cross-line tools. Historical payloads default to visible. */
  showTimeLabel?: boolean;
  /** Vertical line "Extend": run through every pane (default) or stay in its own. */
  extendLine?: boolean;
  /** TradingView's independent Trendline/Ray/Extended Line stat controls. */
  lineStats?: LineStat[];
  lineStatsPosition?: LineStatsPosition;
  alwaysShowLineStats?: boolean;
  /** @deprecated Legacy combined price/percent chip; decoded as two lineStats. */
  showStats?: boolean;
  /** Fill color for shapes (rectangle, circle, etc.). */
  fillColor?: string;
  /** Fill opacity (0–1). */
  opacity?: number;
  /** Stacking order; higher renders on top. */
  zIndex?: number;
  locked?: boolean;
  visible?: boolean;
  /** Per-interval visibility. Undefined preserves historical all-interval behavior. */
  intervalVisibility?: DrawingIntervalVisibility;
  /** Monotonic local mutation counter and last acknowledged server revision. */
  clientRevision?: number;
  serverRevision?: number;
  /** Position tools (long/short): stop-loss & take-profit price levels. */
  stop?: number;
  target?: number;
  /** Long/Short position tool settings (TradingView-style). */
  accountSize?: number;
  accountCurrency?: string;
  lotSize?: number;
  /** Risk value — interpreted as % of account or absolute amount per `riskUnit`. */
  riskValue?: number;
  /** True until the user explicitly changes the position tool's risk input. */
  riskValueDefaulted?: boolean;
  riskUnit?: "%" | "amount";
  leverage?: number;
  /** Decimal places for the computed position quantity. */
  qtyPrecision?: number;
  /** Whether the on-chart info labels are shown (default true). */
  showLabels?: boolean;
  /** Position tool — stop/loss zone & line colour (default TradingView red). */
  stopColor?: string;
  /** Position tool — target/profit zone & line colour (default TV green). */
  targetColor?: string;
  /** Position tool — legacy grouped stats; read only through `resolvePositionInfoBlocks`. */
  positionStats?: PositionStat[];
  /** Position tool — TradingView's "Stats" info blocks shown on the labels. */
  positionInfoBlocks?: PositionInfoBlock[];
  /** Position tool — render the stat chips in a tighter, abbreviated form. */
  compactStats?: boolean;
  /** Position tool — keep stats visible even when the tool isn't selected. */
  alwaysShowStats?: boolean;
  /** Fibonacci object settings (TradingView-style). */
  fibTrendLine?: boolean;
  fibTrendLineColor?: string;
  fibTrendLineWidth?: number;
  fibTrendLineStyle?: LineStyle;
  fibLevelsLine?: boolean;
  fibLevelLineColor?: string;
  fibLevelLineWidth?: number;
  fibLevelLineStyle?: LineStyle;
  fibLevels?: FibLevelConfig[];
  fibUseOneColor?: boolean;
  fibBackground?: boolean;
  fibReverse?: boolean;
  fibShowPrices?: boolean;
  fibShowLevels?: boolean;
  fibLevelsFormat?: FibTextMode;
  fibLabelsHAlign?: FibAlignH;
  fibLabelsVAlign?: FibAlignV;
  fibShowText?: boolean;
  fibTextHAlign?: FibAlignH;
  fibTextVAlign?: FibAlignV;
  fibLogScale?: boolean;
  /** Fib Speed Resistance Fan: time levels (vertical grid), price levels use fibLevels. */
  fibTimeLevels?: FibLevelConfig[];
  /** Fib Speed Resistance Fan: per-side label switches. */
  fibLabelsLeft?: boolean;
  fibLabelsRight?: boolean;
  fibLabelsTop?: boolean;
  fibLabelsBottom?: boolean;
  /** Fib Speed Resistance Fan: grid inside the A-B box. */
  fibGrid?: boolean;
  fibGridColor?: string;
  fibGridWidth?: number;
  fibGridStyle?: LineStyle;
  /** Fib circles/arcs: show level values as percents. */
  fibCoeffsAsPercents?: boolean;
  /** Fib Speed Resistance Arcs: draw full circles instead of half arcs. */
  fibFullCircles?: boolean;
  /** Typed TradingView Gann Fan/Square/Box configuration. */
  gann?: GannConfig;
  /** Parallel-channel ratios, where 0 is the baseline and 1 the offset side. */
  channelLevels?: ChannelLevelConfig[];
  channelBackground?: boolean;
  /** Pitchfork median construction and optional backward extension. */
  pitchforkStyle?: PitchforkStyle;
  pitchforkExtendLines?: boolean;
  /** Orientation of text attached to a vertical line. */
  textOrientation?: "horizontal" | "vertical";
  // --- TradingView object-settings parity (shapes & text) ---
  /** Bold / italic for text (text tool + text inside a shape). */
  bold?: boolean;
  italic?: boolean;
  /** Horizontal alignment of a shape's inner text. */
  textHAlign?: "left" | "center" | "right";
  /** Vertical alignment of a shape's inner text. */
  textVAlign?: "top" | "middle" | "bottom";
  /** Color of a shape's inner text (falls back to `color`). */
  textColor?: string;
  /** Standalone Text tool background box controls. */
  textBackground?: boolean;
  /**
   * TradingView "Anchor drawing": the drawing keeps its screen position.
   * `anchorPosition` is in fractions of the drawing canvas and was measured
   * for `anchorRef` (see `coordinates/screenAnchor.ts`).
   */
  anchored?: boolean;
  anchorPosition?: { x: number; y: number };
  anchorRef?: Point;
  textBackgroundColor?: string;
  /** Standalone Text tool border box controls. */
  textBorder?: boolean;
  textBorderColor?: string;
  /** Wrap standalone Text tool content inside the visual text box. */
  textWrap?: boolean;
  /** Shape extension across the chart (rectangle): none/left/right/both. */
  extend?: "none" | "left" | "right" | "both";
  /** Draw a horizontal middle line through a rectangle. */
  showMiddleLine?: boolean;
  middleLineColor?: string;
  middleLineStyle?: LineStyle;
  /** Middle line thickness; TradingView default 1px (historical payloads: 1px). */
  middleLineWidth?: number;
  /** Position tool trade lifecycle status. */
  tradeStatus?: "pending" | "running" | "tp_hit" | "sl_hit";
  /**
   * Durable link to the broker command/resource created from this Long/Short
   * drawing. The normal drawing sync persists it in the backend payload.
   */
  execution?: PositionDrawingExecution;
  /** UNIX time (seconds) of the candle that first hit TP or SL. */
  hitTime?: number;
  /** Price level at which the hit occurred (target or stop price). */
  hitPrice?: number;
  /**
   * Transient render-only flag: true on the cloned drawing the renderer builds
   * from live drag points. Tools use it to suppress mid-drag side effects (e.g.
   * the position tool's TP/SL hit-freeze that would otherwise snap-extend the
   * box width while the user is still dragging). Never persisted to the store.
   */
  _dragging?: boolean;
  /**
   * Transient render-only flag used by the shared DOM text editor. The canvas
   * keeps drawing the object's geometry and selection handles while suppressing
   * its text, so a transparent inline editor never produces doubled glyphs.
   */
  _textEditing?: boolean;
  /** Transient render-only flag: "+ Add text" stands where the text would be. */
  _textPrompt?: boolean;
  /** Transient: the two flags above are about the text of this Fibonacci level (its row). */
  _textLevel?: number;
  /**
   * Transient render-only flag of the creation preview: "live" while the last
   * point follows the pointer, "placed" right after a click. Never stored.
   */
  _creation?: "live" | "placed";
}

export type Drawing = BaseDrawing;

/**
 * Style families used for the floating toolbar settings/templates. A template
 * saved from a shape can only be applied to another shape, etc. (TradingView
 * scopes its style templates the same way).
 */
export type StyleFamily = "line" | "shape" | "text";

/**
 * A reusable style preset ("template") the user can save from one object and
 * apply to another of the same family. Style-only — never points / id — so a
 * bad template can't move or duplicate objects.
 */
export interface DrawingTemplate
  extends RegressionTrendProperties, MeasureToolProperties,
    PatternToolProperties {
  /** Backend id when the template is synced; absent for anonymous/local presets. */
  id?: string;
  name: string;
  family: StyleFamily;
  color: string;
  /** Label of a line or shape (`pickDrawingTemplateStyle`). */
  text?: string;
  study?: StudyOverrides;
  lineWidth?: number;
  lineStyle?: LineStyle;
  lineStart?: LineEnd;
  lineEnd?: LineEnd;
  showMidpoint?: boolean;
  showPriceLabels?: boolean;
  lineStats?: LineStat[];
  lineStatsPosition?: LineStatsPosition;
  alwaysShowLineStats?: boolean;
  showStats?: boolean;
  fillColor?: string;
  opacity?: number;
  fontSize?: number;
  showLabels?: boolean;
  bold?: boolean;
  italic?: boolean;
  textColor?: string;
  textBackground?: boolean;
  textBackgroundColor?: string;
  textBorder?: boolean;
  textBorderColor?: string;
  textWrap?: boolean;
  textHAlign?: "left" | "center" | "right";
  textVAlign?: "top" | "middle" | "bottom";
  extend?: "none" | "left" | "right" | "both";
  showMiddleLine?: boolean;
  middleLineColor?: string;
  middleLineStyle?: LineStyle;
  /** Middle line thickness; TradingView default 1px (historical payloads: 1px). */
  middleLineWidth?: number;
  fibTrendLine?: boolean;
  fibTrendLineColor?: string;
  fibTrendLineWidth?: number;
  fibTrendLineStyle?: LineStyle;
  fibLevelsLine?: boolean;
  fibLevelLineColor?: string;
  fibLevelLineWidth?: number;
  fibLevelLineStyle?: LineStyle;
  fibLevels?: FibLevelConfig[];
  fibUseOneColor?: boolean;
  fibBackground?: boolean;
  fibReverse?: boolean;
  fibShowPrices?: boolean;
  fibShowLevels?: boolean;
  fibLevelsFormat?: FibTextMode;
  fibLabelsHAlign?: FibAlignH;
  fibLabelsVAlign?: FibAlignV;
  fibShowText?: boolean;
  fibTextHAlign?: FibAlignH;
  fibTextVAlign?: FibAlignV;
  fibLogScale?: boolean;
  fibTimeLevels?: FibLevelConfig[];
  fibLabelsLeft?: boolean;
  fibLabelsRight?: boolean;
  fibLabelsTop?: boolean;
  fibLabelsBottom?: boolean;
  fibGrid?: boolean;
  fibGridColor?: string;
  fibGridWidth?: number;
  fibGridStyle?: LineStyle;
  fibCoeffsAsPercents?: boolean;
  fibFullCircles?: boolean;
  gann?: GannConfig;
  channelLevels?: ChannelLevelConfig[];
  channelBackground?: boolean;
  pitchforkStyle?: PitchforkStyle;
  pitchforkExtendLines?: boolean;
  textOrientation?: "horizontal" | "vertical";
}

/** Parallel channel levels as listed in TradingView's Style tab (0 and 1 are the sides). */
export const DEFAULT_CHANNEL_LEVELS: readonly ChannelLevelConfig[] = [
  { value: -0.25, enabled: false, lineWidth: 1 },
  { value: 0, enabled: true },
  { value: 0.25, enabled: false, lineWidth: 1 },
  { value: 0.5, enabled: true, lineStyle: "dashed", lineWidth: 1 },
  { value: 0.75, enabled: false, lineWidth: 1 },
  { value: 1, enabled: true },
  { value: 1.25, enabled: false, lineWidth: 1 },
] as const;

/** Pitchfork levels are distances from the median, mirrored on both sides. */
export const DEFAULT_PITCHFORK_LEVELS: readonly ChannelLevelConfig[] = [
  { value: 0.25, enabled: false, color: "#ffb74d" },
  { value: 0.382, enabled: false, color: "#81c784" },
  { value: 0.5, enabled: true, color: "#089981" },
  { value: 0.618, enabled: false, color: "#089981" },
  { value: 0.75, enabled: false, color: "#00bcd4" },
  { value: 1, enabled: true, color: "#2962ff" },
  { value: 1.5, enabled: false, color: "#9c27b0" },
  { value: 1.75, enabled: false, color: "#e91e63" },
  { value: 2, enabled: false, color: "#f77c80" },
] as const;

// Compatibility exports. The manifest is now the only metadata source.
export {
  DRAWING_TOOLS,
  MODE_TOOLS,
  SHAPE_TOOLS,
  styleFamily,
} from "./drawingToolManifest";
