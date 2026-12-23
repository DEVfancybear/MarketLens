package pineruntime

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"math"
	"time"
)

const (
	defaultCompileTimeout = 5 * time.Second
	maxSourceBytes        = 256 * 1024
	// Room above the 5000 bars a chart or a history read holds, so a window can
	// keep its first bar while new ones open (history_context.go).
	maxCompileCandles = 6000
)

type Candle struct {
	Time   int64   `json:"time"`
	Open   float64 `json:"open"`
	High   float64 `json:"high"`
	Low    float64 `json:"low"`
	Close  float64 `json:"close"`
	Volume float64 `json:"volume"`
}

type ScriptMeta struct {
	Name       string `json:"name"`
	ShortTitle string `json:"shortTitle,omitempty"`
	Overlay    bool   `json:"overlay"`
	Timeframe  string `json:"timeframe,omitempty"`
	// Version and declaration properties are kept with the source metadata so
	// callers can make the same version/limit decisions as the backend VM. The
	// map is intentionally extensible: Pine adds declaration parameters between
	// language versions and unknown properties must not require a transport
	// schema change.
	Version    int            `json:"version,omitempty"`
	Properties map[string]any `json:"properties,omitempty"`
}

type InputValue any

type InputDefinition struct {
	Key          string       `json:"key"`
	Title        string       `json:"title"`
	Kind         string       `json:"kind"`
	DefaultValue InputValue   `json:"defaultValue"`
	Group        string       `json:"group,omitempty"`
	Inline       string       `json:"inline,omitempty"`
	Tooltip      string       `json:"tooltip,omitempty"`
	Options      []InputValue `json:"options,omitempty"`
	Min          *float64     `json:"min,omitempty"`
	Max          *float64     `json:"max,omitempty"`
	Step         *float64     `json:"step,omitempty"`
}

type StyleDefinition struct {
	Key               string `json:"key"`
	Title             string `json:"title"`
	Target            string `json:"target"`
	Group             string `json:"group"`
	DefaultVisible    bool   `json:"defaultVisible"`
	DefaultColor      string `json:"defaultColor"`
	DefaultLineWidth  *int   `json:"defaultLineWidth,omitempty"`
	DefaultLineStyle  *int   `json:"defaultLineStyle,omitempty"`
	SupportsColor     bool   `json:"supportsColor"`
	SupportsLineWidth bool   `json:"supportsLineWidth"`
	SupportsLineStyle bool   `json:"supportsLineStyle"`
	// DefaultPlotType is a plot()'s Pine style as a Style tab plot type
	// (line, linebr, stepline, ..., circles); SupportsPlotType offers the
	// plot-type menu with its "Price line" switch.
	DefaultPlotType  string `json:"defaultPlotType,omitempty"`
	SupportsPlotType bool   `json:"supportsPlotType,omitempty"`
	// DefaultPrice is an hline()'s level with the default inputs;
	// SupportsPrice offers the Style tab level box.
	DefaultPrice  *float64 `json:"defaultPrice,omitempty"`
	SupportsPrice bool     `json:"supportsPrice,omitempty"`
}

type LinePoint struct {
	Time  int64   `json:"time"`
	Value float64 `json:"value"`
	Color *string `json:"color,omitempty"`
	// Base is the second plot of a fill(plot1, plot2) band at this bar.
	Base *float64 `json:"base,omitempty"`
}

type IndicatorSeries struct {
	Key   string      `json:"key"`
	Color string      `json:"color"`
	Data  []LinePoint `json:"data"`
	// Type is "line" ("" too), "histogram", "baselineFill", "background"
	// (bgcolor), "barcolor", "candles" (plotcandle), "bars" (plotbar), "marks"
	// (Mark) or "gradient": the vertical gradient of the band before it, per bar
	// from Value in the colour of the band's point to Base in the colour of its own.
	Type string `json:"type,omitempty"`
	// Mark is what a series of type "marks" draws on each of its bars.
	Mark *PlotMark `json:"mark,omitempty"`
	// Part is the price that a series of type candles or bars holds: "open",
	// "high", "low" or "close". The four of one output follow each other.
	Part string `json:"part,omitempty"`
	// ValueFormat is the normalized script-level display format. Keeping this
	// semantic in the common runtime contract lets every symbol and every
	// renderer present volume/percent outputs consistently without inspecting
	// script names or formulas in the browser.
	ValueFormat   string   `json:"valueFormat,omitempty"`
	LineWidth     *int     `json:"lineWidth,omitempty"`
	LineStyle     *int     `json:"lineStyle,omitempty"`
	BaseValue     *float64 `json:"baseValue,omitempty"`
	FillBelowBase *bool    `json:"fillBelowBase,omitempty"`
	// Band marks a fill(plot1, plot2) area: each point carries both edges
	// (Value, Base) and its colour (pineBandFillSeries).
	Band *bool `json:"band,omitempty"`
	// BandEndColor is the fill's colour on the bar after the band, which has an
	// na edge. TradingView starts a new area with it on the band's last bar.
	BandEndColor *string `json:"bandEndColor,omitempty"`
	// SecondEdge holds the bars of a band with fillgaps = true on which only the
	// second plot has a value: it is their Value. A point without a Base that is
	// not one of them has a value of the first plot only.
	SecondEdge []int64 `json:"secondEdge,omitempty"`
	// BandEnd is the gradient on the bar after the band (BandEndColor), in the
	// series of type "gradient".
	BandEnd *LinePoint `json:"bandEnd,omitempty"`
	// ForceOverlay is force_overlay = true: the output belongs on the price
	// chart, whatever pane its script is in.
	ForceOverlay      bool  `json:"forceOverlay,omitempty"`
	LastValueVisible  *bool `json:"lastValueVisible,omitempty"`
	StatusLineVisible *bool `json:"statusLineVisible,omitempty"`
	// PaneVisible false: the plot is not drawn (display without display.pane);
	// its values still feed the status line, price label and fills.
	PaneVisible *bool `json:"paneVisible,omitempty"`
	// Autoscale false: the series does not count in the pane autoscale
	// (display with neither display.pane nor display.price_scale).
	Autoscale *bool `json:"autoscale,omitempty"`
	// StatusLineKey groups series that are one Pine output (plot.style_linebr
	// segments) so the status line shows one value for them; empty means Key.
	StatusLineKey        string `json:"statusLineKey,omitempty"`
	ExtendToVisibleRange *bool  `json:"extendToVisibleRange,omitempty"`
	// FutureExtension continues a drawing right of the last chart bar.
	FutureExtension *FutureExtension `json:"futureExtension,omitempty"`
	LineVisible     *bool            `json:"lineVisible,omitempty"`
	// PlotStyle is how the chart paints a plot() line series: "" a line,
	// "stepline", "stepline_diamond", "histogram", "cross", "area", "circles".
	PlotStyle string `json:"plotStyle,omitempty"`
	// PriceLineVisible is the plot-type menu's "Price line" switch.
	PriceLineVisible *bool `json:"priceLineVisible,omitempty"`
	// Plot marks a plot() output (not an hline, fill or drawing object). The
	// chart draws line plots with TradingView's plot renderer (round caps and
	// joins, an isolated value as a half-bar dash); drawings keep butt caps.
	Plot *bool `json:"plot,omitempty"`
	// Drawing marks a Pine drawing object: "line" (line.new), "box" (box.new) or
	// "polyline" (polyline.new, see Path). The chart strokes drawings with
	// TradingView's drawing dashes.
	Drawing string `json:"drawing,omitempty"`
	// Path is the way of a polyline. Data only holds its place in time.
	Path *DrawingPath `json:"path,omitempty"`
	// Border is a box.new outline (absent when border_color is na).
	Border *DrawingBorder `json:"border,omitempty"`
	// ExtendLeft is extend.left / extend.both on a drawing: the chart continues
	// it to the pane's left edge (the right side is FutureExtension.ToEdge).
	ExtendLeft bool `json:"extendLeft,omitempty"`
	// Arrow is a line.new arrow style: "left" (at x1), "right" (at x2), "both".
	// A polyline has them at its first and its last point.
	Arrow string `json:"arrow,omitempty"`
	// BoxText is box.new text, drawn inside the box.
	BoxText   *DrawingText `json:"boxText,omitempty"`
	Precision *int         `json:"precision,omitempty"`
	// Vector drawing compilation uses these internal fields to apply Pine's
	// global object limits in per-bar/source creation order. They intentionally
	// stay out of the transport contract.
	objectCreationIndex int
	objectSourceLine    int
}

// PlotMark is the look of plotshape(), plotchar() and plotarrow(). The points of
// its series are the bars with a mark: Value is the price at which it stands and
// Color its colour. For an arrow Base is the value of the script, which gives the
// arrow its height; for the others Base is an index of TextColors.
type PlotMark struct {
	// Kind is "shape", "char" or "arrow".
	Kind string `json:"kind"`
	// Shape is the name of a shape.* constant, Char the character of plotchar().
	Shape string `json:"shape,omitempty"`
	Char  string `json:"char,omitempty"`
	// Location is "abovebar", "belowbar", "top", "bottom" or "absolute"; an arrow
	// has none, its value says on which side of the bar it stands.
	Location string `json:"location,omitempty"`
	// Size is the name of a size.* constant, "" for size.auto.
	Size string `json:"size,omitempty"`
	Text string `json:"text,omitempty"`
	// TextColors are the colours of the text. One is that of every bar, none is
	// the colour of the mark.
	TextColors []string `json:"textColors,omitempty"`
	// MinHeight and MaxHeight are the limits of an arrow in pixels.
	MinHeight float64 `json:"minHeight,omitempty"`
	MaxHeight float64 `json:"maxHeight,omitempty"`
	// Offset is a positive offset: how many bars a mark stands after its own bar.
	// Ahead are the marks that it puts on bars after the last one.
	Offset int         `json:"offset,omitempty"`
	Ahead  []LinePoint `json:"ahead,omitempty"`
}

// DrawingPath is a polyline.new: its points in the order of the script. Bars
// counts them from the bar of the series' only point, so a point can lie before
// the first and after the last bar of the chart.
type DrawingPath struct {
	Bars   []int     `json:"bars"`
	Prices []float64 `json:"prices"`
	Curved bool      `json:"curved,omitempty"`
	Closed bool      `json:"closed,omitempty"`
	// Fill is fill_color, "" for na.
	Fill string `json:"fill,omitempty"`
}

// DrawingBorder is a box outline: border_color, border_width, border_style.
type DrawingBorder struct {
	Color string `json:"color"`
	Width int    `json:"width"`
	Style int    `json:"style"`
}

type IndicatorOverlayLabel struct {
	Key             string  `json:"key"`
	Price           float64 `json:"price"`
	Text            string  `json:"text"`
	Color           string  `json:"color"`
	BackgroundColor string  `json:"backgroundColor,omitempty"`
	// Style and Tooltip preserve Pine label presentation metadata. They are
	// optional because older/runtime-generated labels may not specify them.
	Style   string `json:"style,omitempty"`
	Tooltip string `json:"tooltip,omitempty"`
	Time    *int64 `json:"time,omitempty"`
	// Ahead is how many bars Time is after the last bar the script ran on.
	Ahead int `json:"ahead,omitempty"`
	TextLook
	// Yloc is "abovebar" or "belowbar" for a label that stands on its bar.
	// Price is then the bar's high or low.
	Yloc string `json:"yloc,omitempty"`
	// ForceOverlay: see IndicatorSeries.
	ForceOverlay bool `json:"forceOverlay,omitempty"`
	// See IndicatorSeries.objectCreationIndex. Stateful labels are already
	// retained in execution order; vector labels use these fields before JSON
	// serialization and cache publication.
	objectCreationIndex int
	objectSourceLine    int
}

type IndicatorResult struct {
	Forming *FormingBarPlan         `json:"forming,omitempty"`
	ID      string                  `json:"id"`
	Series  []IndicatorSeries       `json:"series"`
	Labels  []IndicatorOverlayLabel `json:"labels,omitempty"`
	Tables  []IndicatorTable        `json:"tables,omitempty"`
}

type RuntimeError struct {
	Message string `json:"message"`
	Line    int    `json:"line,omitempty"`
}

type PineRuntimeCapabilities struct {
	LanguageVersion int      `json:"languageVersion"`
	ExecutionMode   string   `json:"executionMode"`
	Supported       []string `json:"supported"`
	Partial         []string `json:"partial"`
	EngineRequired  []string `json:"engineRequired"`
}

type MetaRequest struct {
	SourceCode string `json:"sourceCode"`
}

type MetaResponse struct {
	Name       string         `json:"name"`
	ShortTitle string         `json:"shortTitle,omitempty"`
	Overlay    bool           `json:"overlay"`
	Timeframe  string         `json:"timeframe,omitempty"`
	Version    int            `json:"version,omitempty"`
	Properties map[string]any `json:"properties,omitempty"`
	Errors     []RuntimeError `json:"errors"`
}

type InputsRequest struct {
	SourceCode     string                `json:"sourceCode"`
	InputOverrides map[string]InputValue `json:"inputOverrides,omitempty"`
}

type InputsResponse struct {
	Inputs []InputDefinition `json:"inputs"`
	Errors []RuntimeError    `json:"errors"`
}

type StylesRequest struct {
	SourceCode     string                `json:"sourceCode"`
	StyleOverrides map[string]InputValue `json:"styleOverrides,omitempty"`
}

type StylesResponse struct {
	Styles []StyleDefinition `json:"styles"`
	Errors []RuntimeError    `json:"errors"`
}

type CompileRequest struct {
	ScriptID   string  `json:"scriptId,omitempty"`
	SourceCode string  `json:"sourceCode"`
	Timeframe  string  `json:"timeframe,omitempty"`
	Symbol     string  `json:"symbol,omitempty"`
	SymbolType string  `json:"symbolType,omitempty"`
	Mintick    float64 `json:"mintick,omitempty"`
	// Timezone is syminfo.timezone, the exchange time zone of the candles
	// (not the chart's display zone). Session and WeekStart complete the
	// trading calendar (see tradingCalendar); empty values keep the MT5
	// broker calendar of the candles.
	Timezone       string                `json:"timezone,omitempty"`
	Session        string                `json:"session,omitempty"`
	WeekStart      string                `json:"weekStart,omitempty"`
	Candles        []Candle              `json:"candles"`
	InputOverrides map[string]InputValue `json:"inputOverrides,omitempty"`
	StyleOverrides map[string]InputValue `json:"styleOverrides,omitempty"`
	// ReplayCutoff is an inclusive Unix-second execution boundary. It is
	// applied before compilation, so a custom script cannot observe candles
	// beyond the selected replay bar even when this endpoint is called directly.
	ReplayCutoff *int64 `json:"replayCutoff,omitempty"`
}

type CompileResponse struct {
	Meta                ScriptMeta      `json:"meta"`
	Result              IndicatorResult `json:"result"`
	Errors              []RuntimeError  `json:"errors"`
	Warnings            []RuntimeError  `json:"warnings"`
	UnsupportedFeatures []string        `json:"unsupportedFeatures"`
}

// IndicatorDefinition is the single UI/runtime contract for both catalog
// indicators and user Pine source. The browser renders these fields without
// knowing any indicator names or formulas.
type IndicatorDefinition struct {
	Type                   string            `json:"type"`
	Name                   string            `json:"name"`
	ShortTitle             string            `json:"shortTitle,omitempty"`
	Description            string            `json:"description,omitempty"`
	Overlay                bool              `json:"overlay"`
	Timeframe              string            `json:"timeframe,omitempty"`
	Version                int               `json:"version,omitempty"`
	Properties             map[string]any    `json:"properties,omitempty"`
	Inputs                 []InputDefinition `json:"inputs"`
	Styles                 []StyleDefinition `json:"styles"`
	LegacyInputBindings    map[string]string `json:"legacyInputBindings,omitempty"`
	LegacyStyleBindings    map[string]string `json:"legacyStyleBindings,omitempty"`
	RequiresHistoryContext bool              `json:"requiresHistoryContext"`
	SourceAvailable        bool              `json:"sourceAvailable"`
	Shortcut               string            `json:"shortcut,omitempty"`
}

type IndicatorCatalogResponse struct {
	GzipRequests bool `json:"gzipRequests,omitempty"`
	CandleDeltas bool `json:"candleDeltas,omitempty"`
	// MaxCandles is how many bars one computation may run on.
	MaxCandles int                   `json:"maxCandles,omitempty"`
	Indicators []IndicatorDefinition `json:"indicators"`
	Errors     []RuntimeError        `json:"errors"`
}

type IndicatorDefinitionRequest struct {
	IndicatorType string `json:"indicatorType,omitempty"`
	SourceCode    string `json:"sourceCode,omitempty"`
}

type IndicatorDefinitionResponse struct {
	Definition IndicatorDefinition `json:"definition"`
	Errors     []RuntimeError      `json:"errors"`
}

// IndicatorRuntimeRequest is the stable contract for every indicator. Config
// stays opaque so definitions can evolve without transport changes. SourceCode
// is present for saved/public user scripts; catalog entries resolve it by type.
type IndicatorRuntimeRequest struct {
	IndicatorType string         `json:"indicatorType"`
	IndicatorID   string         `json:"indicatorId,omitempty"`
	SourceCode    string         `json:"sourceCode,omitempty"`
	Timeframe     string         `json:"timeframe,omitempty"`
	Symbol        string         `json:"symbol,omitempty"`
	SymbolType    string         `json:"symbolType,omitempty"`
	Mintick       float64        `json:"mintick,omitempty"`
	Timezone      string         `json:"timezone,omitempty"`
	Session       string         `json:"session,omitempty"`
	WeekStart     string         `json:"weekStart,omitempty"`
	Config        map[string]any `json:"config,omitempty"`
	Candles       []Candle       `json:"candles"`
	// HistoryContextBars asks for that many bars in total when the script
	// depends on bars before the chart window: the server prepends older
	// bars from the symbol's feed and answers only for the posted candles.
	HistoryContextBars int `json:"historyContextBars,omitempty"`
	// ReplayCutoff limits calculation to the replay evaluation boundary supplied
	// by a replay-aware caller. It is expressed as a Unix timestamp in seconds.
	// A nil value preserves live-chart behavior, including right extensions for
	// drawing objects.
	ReplayCutoff *int64 `json:"replayCutoff,omitempty"`
}

type IndicatorRuntimeResponse struct {
	Result   IndicatorResult `json:"result"`
	Errors   []RuntimeError  `json:"errors"`
	Warnings []RuntimeError  `json:"warnings"`
}

// maxIndicatorRuntimeBatchItems bounds one batch: the indicators of one chart.
const maxIndicatorRuntimeBatchItems = 32

// IndicatorRuntimeBatchRequest computes several indicators over one candle
// list and symbol context. Each entry is the per-indicator part of an
// IndicatorRuntimeRequest.
type IndicatorRuntimeBatchRequest struct {
	CacheWindow   bool                        `json:"cacheWindow,omitempty"`
	WindowToken   string                      `json:"windowToken,omitempty"`
	CompactSeries bool                        `json:"compactSeries,omitempty"`
	PackedSeries  bool                        `json:"packedSeries,omitempty"`
	CandleDeltas  []float64                   `json:"candleDeltas,omitempty"`
	Timeframe     string                      `json:"timeframe,omitempty"`
	Symbol        string                      `json:"symbol,omitempty"`
	SymbolType    string                      `json:"symbolType,omitempty"`
	Mintick       float64                     `json:"mintick,omitempty"`
	Timezone      string                      `json:"timezone,omitempty"`
	Session       string                      `json:"session,omitempty"`
	WeekStart     string                      `json:"weekStart,omitempty"`
	ReplayCutoff  *int64                      `json:"replayCutoff,omitempty"`
	Indicators    []IndicatorRuntimeBatchItem `json:"indicators"`
	Candles       []Candle                    `json:"candles"`
	// HistoryContextBars: see IndicatorRuntimeRequest.
	HistoryContextBars int `json:"historyContextBars,omitempty"`
}

type IndicatorRuntimeBatchItem struct {
	// A non-nil map opts this item into verified same-bar plot updates.
	ColumnTags    map[int]string      `json:"columnTags"`
	PageTags      map[int]plotPageTag `json:"pageTags"`
	IndicatorType string              `json:"indicatorType"`
	IndicatorID   string              `json:"indicatorId,omitempty"`
	SourceCode    string              `json:"sourceCode,omitempty"`
	Config        map[string]any      `json:"config,omitempty"`
}

// Each row is elapsed seconds, OHLC relative to the previous close in
// 1e-8 units, and unscaled volume. Both time and close start at zero.
func (r *IndicatorRuntimeBatchRequest) expandCandles() bool {
	const maxExact = 1<<53 - 1
	d := r.CandleDeltas
	if r.Candles != nil || len(d) == 0 || len(d)%6 != 0 || len(d) > 6*maxCompileCandles {
		return false
	}
	bars := make([]Candle, len(d)/6)
	var t, closeUnits int64
	for i := range bars {
		row := d[i*6 : i*6+6]
		elapsed := math.Abs(row[0])
		if elapsed == 0 || elapsed > maxExact || elapsed != math.Trunc(elapsed) || int64(elapsed) > maxExact-t {
			return false
		}
		t += int64(elapsed)
		bar := &bars[i]
		bar.Time, bar.Volume = t, row[5]
		// Negative elapsed preserves the original OHLC doubles for a row
		// that cannot be expressed exactly in 1e-8 units. Reset the base.
		if row[0] < 0 {
			bar.Open, bar.High, bar.Low, bar.Close = row[1], row[2], row[3], row[4]
			closeUnits = 0
			continue
		}
		for k, target := range [...]*float64{&bar.Open, &bar.High, &bar.Low, &bar.Close} {
			v := row[k+1]
			if math.Abs(v) > maxExact || v != math.Trunc(v) {
				return false
			}
			units := closeUnits + int64(v)
			if units < -maxExact || units > maxExact {
				return false
			}
			*target = float64(units) / 1e8
		}
		closeUnits += int64(row[4])
	}
	r.Candles, r.CandleDeltas = bars, nil
	return true
}

func (r IndicatorRuntimeBatchRequest) indicatorRequest(item IndicatorRuntimeBatchItem) IndicatorRuntimeRequest {
	return IndicatorRuntimeRequest{
		IndicatorType: item.IndicatorType,
		IndicatorID:   item.IndicatorID,
		SourceCode:    item.SourceCode,
		Timeframe:     r.Timeframe,
		Symbol:        r.Symbol,
		SymbolType:    r.SymbolType,
		Mintick:       r.Mintick,
		Timezone:      r.Timezone,
		Session:       r.Session,
		WeekStart:     r.WeekStart,
		Config:        item.Config,
		Candles:       r.Candles,
		ReplayCutoff:  r.ReplayCutoff,
		// The batch reads its warm-up window once for every script.
		HistoryContextBars: r.HistoryContextBars,
	}
}

// IndicatorRuntimeBatchResult is one indicator's response with the HTTP status
// /indicator-runtime/compute would have answered it with.
type IndicatorRuntimeBatchResult struct {
	Status int `json:"status"`
	IndicatorRuntimeResponse
}

// IndicatorRuntimeBatchResponse holds one result per requested indicator, in
// request order.
type IndicatorRuntimeBatchResponse struct {
	WindowToken string                        `json:"windowToken,omitempty"`
	Results     []IndicatorRuntimeBatchResult `json:"results"`
	Columns     []indicatorColumn             `json:"columns,omitempty"`
}

// A candidate suffix of closed points, counted backwards from the live bar.
type plotPageTag struct {
	Count      int    `json:"count"`
	Tag        string `json:"tag"`
	EarlyCount int    `json:"earlyCount,omitempty"`
	EarlyTag   string `json:"earlyTag,omitempty"`
}

// The caller already has the exact timestamps. Encode only contiguous plots
// on the submitted bars. Sparse plots and drawing coordinates stay explicit.
type indicatorColumn struct {
	Page      *plotPageTag `json:"page,omitempty"`
	Reuse     *plotPageTag `json:"reuse,omitempty"`
	PrefixTag string       `json:"prefixTag,omitempty"`
	Tail      *LinePoint   `json:"tail,omitempty"`
	Result    int          `json:"result"`
	Series    int          `json:"series"`
	Start     int          `json:"start"`
	Values    []float64    `json:"values,omitempty"`
	// Eight byte planes, least significant first. Grouping matching bytes
	// of adjacent prices lets compression reuse the exponent and high bits.
	Float64Planes []byte     `json:"float64Planes,omitempty"`
	Colors        []*string  `json:"colors,omitempty"`
	Bases         []*float64 `json:"bases,omitempty"`
}

func (response *IndicatorRuntimeBatchResponse) compact(candles []Candle) {
	response.compactColumns(candles, false)
}

func (response *IndicatorRuntimeBatchResponse) compactColumns(candles []Candle, packed bool) {
	response.compactBatchColumns(candles, packed, nil)
}

// Tag the actual plotted values, not just the candles. Warm-up data,
// request.security and historical edits can all change a closed point.
func plotPrefixTag(points []LinePoint) string {
	h := sha256.New()
	var record [33]byte
	for _, p := range points {
		binary.LittleEndian.PutUint64(record[:8], uint64(p.Time))
		binary.LittleEndian.PutUint64(record[8:16], math.Float64bits(p.Value))
		record[16] = 0
		if p.Base != nil {
			record[16] |= 1
			binary.LittleEndian.PutUint64(record[17:25], math.Float64bits(*p.Base))
		}
		if p.Color != nil {
			record[16] |= 2
			binary.LittleEndian.PutUint64(record[25:], uint64(len(*p.Color)))
		}
		h.Write(record[:17])
		if p.Base != nil {
			h.Write(record[17:25])
		}
		if p.Color != nil {
			h.Write(record[25:])
			h.Write([]byte(*p.Color))
		}
	}
	return base64.RawURLEncoding.EncodeToString(h.Sum(nil))
}

func (response *IndicatorRuntimeBatchResponse) compactBatchColumns(candles []Candle, packed bool, items []IndicatorRuntimeBatchItem) {
	for i, result := range response.Results {
		copied := false
		for j, series := range result.Result.Series {
			data := series.Data
			if len(data) < 512 || len(data) > len(candles) {
				continue
			}
			start := len(candles) - len(data)
			match := true
			for k := range data {
				if data[k].Time != candles[start+k].Time {
					match = false
					break
				}
			}
			if !match {
				continue
			}
			column := indicatorColumn{Result: i, Series: j, Start: start}
			if i < len(items) && items[i].ColumnTags != nil {
				closed := data[:len(data)-1]
				column.PrefixTag = plotPrefixTag(closed)
				if items[i].ColumnTags[j] == column.PrefixTag {
					column.Tail = &data[len(data)-1]
				}
				if column.Tail == nil && items[i].PageTags != nil && len(closed) >= 1024 {
					// Try the longer overlap first. Some recursive plots need
					// more warm-up. Both candidates require an exact match.
					column.Page = &plotPageTag{
						Count: len(closed) - 512, Tag: plotPrefixTag(closed[512:]),
						EarlyCount: len(closed) - 64, EarlyTag: plotPrefixTag(closed[64:]),
					}
					old := items[i].PageTags[j]
					if old.EarlyCount >= 960 && old.EarlyCount < column.Page.EarlyCount &&
						old.EarlyTag == plotPrefixTag(closed[len(closed)-old.EarlyCount:]) {
						column.Reuse = &plotPageTag{Count: old.EarlyCount, Tag: old.EarlyTag}
					} else if old.Count >= 512 && old.Count < column.Page.Count &&
						old.Tag == plotPrefixTag(closed[len(closed)-old.Count:]) {
						column.Reuse = &plotPageTag{Count: old.Count, Tag: old.Tag}
					}
					if column.Reuse != nil {
						column.Tail = &data[len(data)-1]
						data = data[:len(closed)-column.Reuse.Count]
					}
				}
			}
			if column.Tail != nil && column.Reuse == nil {
				// Keep the job's cached series intact. Only the wire copy omits history.
				data = nil
			} else if packed {
				column.Float64Planes = make([]byte, 8*len(data))
			} else {
				column.Values = make([]float64, len(data))
			}
			for k, point := range data {
				if packed {
					bits := math.Float64bits(point.Value)
					for lane := 0; lane < 8; lane++ {
						column.Float64Planes[lane*len(data)+k] = byte(bits)
						bits >>= 8
					}
				} else {
					column.Values[k] = point.Value
				}
				if point.Color != nil {
					if column.Colors == nil {
						column.Colors = make([]*string, len(data))
					}
					column.Colors[k] = point.Color
				}
				if point.Base != nil {
					if column.Bases == nil {
						column.Bases = make([]*float64, len(data))
					}
					column.Bases[k] = point.Base
				}
			}
			// The handler owns Results but the job cache owns each Series slice.
			if !copied {
				response.Results[i].Result.Series = append([]IndicatorSeries(nil), result.Result.Series...)
				copied = true
			}
			response.Results[i].Result.Series[j].Data = []LinePoint{}
			response.Columns = append(response.Columns, column)
		}
	}
}
