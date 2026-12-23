/** Technical indicator configuration. */

/** Backend-owned catalog key or a saved/public script key. */
export type IndicatorType = string;

export interface CustomIndicatorScript {
  id: string;
  name: string;
  sourceCode: string;
  favorite: boolean;
  createdAt: number;
  updatedAt: number;
}

export type IndicatorInputValue = string | number | boolean;
export type IndicatorInputValues = Record<string, IndicatorInputValue>;
export type IndicatorStyleValue = string | number | boolean;
export type IndicatorStyleValues = Record<string, IndicatorStyleValue>;

export interface IndicatorChartScope {
  /** Stable saved-layout/drawing context identity. */
  layoutId: string;
  /** Stable multi-chart pane identity inside the layout. */
  chartId: string;
}

export interface IndicatorConfig {
  id: string;
  type: IndicatorType;
  /** Legacy persisted fields are read by the backend migration adapter only. */
  length?: number;
  length2?: number;
  length3?: number;
  color?: string;
  color2?: string;
  visible: boolean;
  /** Backend definition places the output in a separate chart pane. */
  separatePane?: boolean;
  /** Display name for source-code indicators. */
  name?: string;
  /** Saved script id for source-code indicators. */
  scriptId?: string;
  /** Pine-like source code for source-code indicators. */
  sourceCode?: string;
  /** Per-instance values for Pine `input.*()` controls, keyed by the assigned variable name. */
  inputValues?: IndicatorInputValues;
  /** Per-instance visual overrides for plots, hlines, fills, and supported Pine objects. */
  styleValues?: IndicatorStyleValues;
  /**
   * Last built-in style-default migration applied to this instance
   * (see migrateIndicatorStyleDefaults); absent on configs saved before it.
   */
  styleRevision?: number;
  /** Backend-derived execution requirement; never inferred from source in the browser. */
  requiresHistoryContext?: boolean;
  /** Pane ownership. Missing legacy values are rebound to the active chart on load. */
  chartScope?: IndicatorChartScope;
  /** Separate pane placed above the price pane (TradingView "Move pane up"). */
  paneAbovePrice?: boolean;
  /** Separate pane collapsed to its legend row (TradingView "Collapse pane"). */
  paneCollapsed?: boolean;
  /**
   * Pane the user moved the indicator to (TradingView "Move to"): "price" for
   * the price pane, or the key of a pane it shares with other indicators.
   * Absent: its own pane when `separatePane`, else the price pane.
   */
  pane?: string;
}

/** A single computed indicator value keyed by time. */
export interface LinePoint {
  time: number;
  value: number;
  color?: string;
  /**
   * fill(plot1, plot2) band: the second plot at this bar (`value` is the first).
   * A mark: the script's value of an arrow, else the index of its text's colour.
   */
  base?: number;
  /**
   * fill() with a top and a bottom colour: the bar's `color` at the price
   * `value`, turning into this colour at the price `base`.
   */
  gradient?: LinePoint;
}

/**
 * "background" is bgcolor() and "barcolor" the colours of the chart's own bars:
 * a colour per bar, no value. "candles" and "bars" are plotcandle() and plotbar().
 * "gradient" follows a band and holds `LinePoint.gradient` of each of its bars.
 * "marks" is plotshape(), plotchar() or plotarrow() (`IndicatorSeries.mark`).
 */
export type IndicatorSeriesType =
  | 'line' | 'histogram' | 'baselineFill' | 'background' | 'barcolor' | 'candles' | 'bars' | 'gradient' | 'marks';
/** The price of the bar that a series of type "candles" or "bars" holds. */
export type IndicatorBarPart = 'open' | 'high' | 'low' | 'close';
export type IndicatorPlotStyle = 'stepline' | 'stepline_diamond' | 'histogram' | 'cross' | 'area' | 'circles';
export type IndicatorValueFormat = 'price' | 'volume' | 'percent';
/** Pine linewidth in px: the Style tab offers 1-4, scripts may set more (TradingView draws 8 as 8). */
export type IndicatorLineWidth = number;
export type IndicatorLineStyle = 0 | 1 | 2 | 3 | 4;

/** Straight to `value` at `bars` bars after the last bar; `toEdge` continues to the pane edge (extend.right). */
export interface IndicatorFutureExtension {
  bars: number;
  value: number;
  toEdge?: boolean;
}

export interface IndicatorSeries {
  key: string;
  color: string;
  data: LinePoint[];
  type?: IndicatorSeriesType;
  /**
   * As on TradingView every price of a plotcandle() or plotbar() bar is an output
   * of its own; the four follow each other. The open has the border's colour,
   * the high the wick's, the close the body's.
   */
  part?: IndicatorBarPart;
  /** Script-level output format normalized by the common Pine runtime. */
  valueFormat?: IndicatorValueFormat;
  lineWidth?: IndicatorLineWidth;
  lineStyle?: IndicatorLineStyle;
  /**
   * How a plot() line series is painted (PinePlotLinePrimitive): absent a
   * line; "stepline", "stepline_diamond", "histogram", "cross", "area",
   * "circles". Columns are type "histogram".
   */
  plotStyle?: IndicatorPlotStyle;
  /** Style tab "Price line": a dotted line at the plot's last value. */
  priceLineVisible?: boolean;
  baseValue?: number;
  fillBelowBase?: boolean;
  /**
   * A Pine fill(plot1, plot2) area (type "baselineFill"): each point carries
   * both edges (`value`, `base`) and its colour; PineBandFillPrimitive paints it.
   */
  band?: boolean;
  /** Colour of the bar after the band's last one, where a plot is na. */
  bandEndColor?: string;
  /** The gradient of that bar, in a series of type "gradient". */
  bandEnd?: LinePoint;
  /**
   * fill(fillgaps = true): times of the bars on which only plot2 has a value,
   * which is their `value`. Without a `base` the other bars have only plot1's.
   */
  secondEdge?: number[];
  /** Look of the marks of a series of type "marks"; each point is one of them. */
  mark?: IndicatorPlotMark;
  lastValueVisible?: boolean;
  statusLineVisible?: boolean;
  /** force_overlay = true: drawn on the price chart, whatever pane the script is in. */
  forceOverlay?: boolean;
  /**
   * false: a Pine plot whose display drops display.pane. It is not drawn, but
   * keeps its status-line value, price label and fills (TradingView).
   */
  paneVisible?: boolean;
  /** false: the series stays out of the pane autoscale (display without pane and price_scale). */
  autoscale?: boolean;
  /** Series sharing this key are one Pine output (linebr segments): one status-line value. */
  statusLineKey?: string;
  extendToVisibleRange?: boolean;
  /**
   * A Pine drawing continuing right of the last chart bar. Data stops at the
   * last bar; the chart paints the rest (PineDrawingPrimitive for line.new
   * lines and box borders, ReferenceExtensionPrimitive for box fills).
   */
  futureExtension?: IndicatorFutureExtension;
  lineVisible?: boolean;
  /**
   * A Pine plot() output (not an hline, fill or drawing). Line plots are drawn
   * by PinePlotLinePrimitive with TradingView's plot renderer geometry.
   */
  plot?: boolean;
  /**
   * A Pine drawing object (line.new / box.new / polyline.new). PineDrawingPrimitive
   * strokes lines and box borders with TradingView's drawing dashes.
   */
  drawing?: "line" | "box" | "polyline";
  /** The points of a polyline.new; the series' only point is the bar they are counted from. */
  path?: IndicatorDrawingPath;
  /** box.new outline; absent when border_color is na. */
  border?: IndicatorDrawingBorder;
  /** extend.left / extend.both: the drawing continues to the pane's left edge. */
  extendLeft?: boolean;
  /** Arrow line styles: arrowhead at the first point ("left"), the last ("right") or both. */
  arrow?: "left" | "right" | "both";
  /** box.new text, drawn inside the box. */
  boxText?: IndicatorDrawingText;
  /** Optional output precision from the common indicator Style tab. */
  precision?: number;
  /** In Replay: the script's last bar, with which this moves on (`withLastBarDrawings`). */
  movesWith?: number;
}

/**
 * What the marks of one plotshape(), plotchar() or plotarrow() have in common. A
 * mark stands at the price `value` of its point: the high or the low of its bar,
 * or the script's value (location.absolute).
 */
export interface IndicatorPlotMark {
  kind: "shape" | "char" | "arrow";
  /** "xcross", "labelup", ... */
  shape?: string;
  char?: string;
  location?: "abovebar" | "belowbar" | "top" | "bottom" | "absolute";
  /** A Pine size name or a number of pixels. Absent: size.auto, by the width of a bar. */
  size?: string;
  text?: string;
  /** Colours of the texts; empty: those of the marks. */
  textColors?: string[];
  /** Lengths in px of the arrows with the smallest and the largest value in view. */
  minHeight?: number;
  maxHeight?: number;
  /** A positive offset: how many bars a mark stands after its own bar. */
  offset?: number;
  /** Marks that the offset moves to bars after the last one. */
  ahead?: LinePoint[];
}

/** `bars` are counted from the bar of the series' point; they can lie before or after the chart. */
export interface IndicatorDrawingPath {
  bars: number[];
  prices: number[];
  curved?: boolean;
  closed?: boolean;
  /** fill_color; absent when it is na. */
  fill?: string;
}

/** box.new border_color, border_width (px) and border_style (Pine line style). */
export interface IndicatorDrawingBorder {
  color: string;
  width: number;
  style: number;
}

/**
 * box.new text: `size` is a Pine size name ("auto", "tiny", "small", "normal",
 * "large", "huge") or a number of pixels.
 */
export interface IndicatorDrawingText {
  text: string;
  color: string;
  size: string;
  halign: "left" | "center" | "right";
  valign: "top" | "center" | "bottom";
  wrap?: boolean;
  font?: "monospace";
  bold?: boolean;
  italic?: boolean;
}

/** The text of a label or a table cell. Absent: size.normal, centred, the default font. */
export interface IndicatorTextLook {
  /** A Pine size name ("auto", "tiny", "small", "large", "huge") or a number of pixels. */
  size?: string;
  align?: "left" | "right";
  font?: "monospace";
  bold?: boolean;
  italic?: boolean;
}

export interface IndicatorOverlayLabel extends IndicatorTextLook {
  key: string;
  price: number;
  text: string;
  /** Colour of the text; empty when it is na. */
  color: string;
  backgroundColor?: string;
  /** Pine label.style_* identifier, when supplied by the runtime. */
  style?: string;
  /** Dynamic Pine tooltip text. Newlines are intentionally preserved. */
  tooltip?: string;
  /** Absent: the last bar. */
  time?: number;
  /** How many bars `time` is after the last one that the script ran on. */
  ahead?: number;
  /**
   * The label stands above or below its bar; `price` is the bar's high or low.
   * A mark can also stand at the top or the bottom of the pane.
   */
  yloc?: "abovebar" | "belowbar" | "top" | "bottom";
  /** A mark of plotshape(), plotchar() or plotarrow(): a character at its bar or on its value. */
  mark?: boolean;
  /** See IndicatorSeries.forceOverlay. */
  forceOverlay?: boolean;
  /** See IndicatorSeries.movesWith. */
  movesWith?: number;
}

export interface IndicatorTableCell extends IndicatorTextLook {
  column: number;
  row: number;
  /** Columns and rows a merged cell covers. */
  columnSpan?: number;
  rowSpan?: number;
  text?: string;
  /** Percent of the pane. Absent: as large as the text. */
  width?: number;
  height?: number;
  backgroundColor?: string;
  color?: string;
  tooltip?: string;
  valign?: "top" | "bottom";
}

/** A Pine table. It stands at a place of the pane, not at a bar. */
export interface IndicatorTable {
  key: string;
  /** "top_left", "middle_center", "bottom_right", ... */
  position: string;
  /** Size the script asked for; the cells it left undefined are not in `cells`. */
  columns: number;
  rows: number;
  backgroundColor?: string;
  /** The frame goes around the table, the borders between its cells. */
  frameColor?: string;
  frameWidth?: number;
  borderColor?: string;
  borderWidth?: number;
  /** See IndicatorSeries.forceOverlay. */
  forceOverlay?: boolean;
  /** The defined cells, row by row. */
  cells: IndicatorTableCell[];
}

/**
 * Pine `v >= 0 ? (v[1] < v ? growAbove : fallAbove) : (v[1] < v ? growBelow : fallBelow)`
 * (TradingView's MACD histogram); `previous` is v[1], absent when na.
 */
export interface IndicatorFormingColumnColors {
  previous?: number;
  growAbove: string;
  fallAbove: string;
  growBelow: string;
  fallBelow: string;
}

export interface IndicatorResult {
  id: string;
  /** Optional continuation for this live bar, supplied by the Pine runtime. */
  forming?: {
    time: number;
    close: number;
    closeWeights?: number[];
    session?: { volume: number; priceVolume: number };
    /** Per plot: recolour the forming column from its new value (null: keep the colour). */
    columns?: (IndicatorFormingColumnColors | null)[];
  };
  /** Multiple output series produced by the common runtime. */
  series: IndicatorSeries[];
  labels?: IndicatorOverlayLabel[];
  tables?: IndicatorTable[];
}
