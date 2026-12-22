package pineruntime

import (
	"context"
	"fmt"
	"math"
	"sort"
	"strconv"
	"strings"
)

type statefulValueKind uint8

const (
	statefulValueNA statefulValueKind = iota
	statefulValueNumber
	statefulValueBool
	statefulValueString
	statefulValueColor
	statefulValueTuple
	statefulValueRecord
	statefulValueArray
	statefulValueMap
	statefulValueMatrix
	statefulValueObject
	statefulValuePlot
)

// Tuples and record fields are immutable after construction. Assignment,
// history and function returns copy the value header and share that storage.
// Collections and drawing handles keep Pine reference identity even inside
// a tuple or record. A future field setter must copy the record on write.
//
// The VM returns values from every expression on every bar. One reference
// field keeps the struct small enough for Go to pass it in registers.
type statefulValue struct {
	kind    statefulValueKind
	boolean bool
	number  float64
	text    string
	// ref holds what a tuple, record, collection, drawing or plot refers to.
	ref any
}

func (v statefulValue) tuple() []statefulValue {
	values, _ := v.ref.([]statefulValue)
	return values
}
func (v statefulValue) record() *statefulRecord {
	record, _ := v.ref.(*statefulRecord)
	return record
}
func (v statefulValue) array() *statefulArray {
	array, _ := v.ref.(*statefulArray)
	return array
}
func (v statefulValue) mapData() *statefulMap {
	data, _ := v.ref.(*statefulMap)
	return data
}
func (v statefulValue) matrix() *statefulMatrix {
	matrix, _ := v.ref.(*statefulMatrix)
	return matrix
}
func (v statefulValue) object() *statefulObject {
	object, _ := v.ref.(*statefulObject)
	return object
}
func (v statefulValue) plot() *statefulPlot {
	plot, _ := v.ref.(*statefulPlot)
	return plot
}

// statefulRecord holds one value per field of its type, in declaration order.
type statefulRecord struct {
	typeDef *statefulType
	values  []statefulValue
}

type statefulArray struct {
	elementType string
	values      []statefulValue
}

type statefulMapEntry struct {
	key   statefulValue
	value statefulValue
}

type statefulMap struct {
	keyType   string
	valueType string
	entries   []statefulMapEntry
}

type statefulMatrix struct {
	elementType string
	rows        [][]statefulValue
}

type statefulObjectKind string

const (
	statefulBoxObject   statefulObjectKind = "box"
	statefulLineObject  statefulObjectKind = "line"
	statefulLabelObject statefulObjectKind = "label"
	statefulTableObject statefulObjectKind = "table"
)

type statefulObject struct {
	id         int
	kind       statefulObjectKind
	deleted    bool
	createdBar int
	x1         float64
	y1         float64
	x2         float64
	y2         float64
	xloc       string
	extend     string
	color      string
	background string
	style      string
	width      int
	text       string
	tooltip    string
	position   string
	textSize   string
	table      map[int]map[int]statefulTableCell
	// box.new text styling (text and textSize above hold the text and size).
	textColor      string
	textHalign     string
	textValign     string
	textWrap       string
	textFont       string
	textFormatting string
}

type statefulTableCell struct {
	text      string
	textColor string
	textSize  string
}

type statefulPlot struct {
	id       int
	name     string
	style    string
	width    int
	offset   int
	values   []float64
	colors   []string
	lastBar  int
	declared bool
	// display is the plot's evaluated display argument (NaN: absent).
	display float64
	// hline marks an hline() level: drawn flat across the chart, no status line.
	hline     bool
	lineStyle int
	// styleKey is the Style tab key (plot:N / hline:<id>); editable is Pine's
	// editable argument, which gates the visual overrides.
	styleKey string
	editable bool
}

type statefulNumericCall struct {
	values  []float64
	volumes []float64
	lastBar int
	// A loop can evaluate this site again on the same bar. Only advance
	// the committed accumulator when the next bar starts.
	before, current averageAccumulator
}

type statefulValueWhenCall struct {
	values  []statefulValue
	lastBar int
}

type statefulHistoryCall struct {
	arguments [][]statefulValue
	lastBar   int
}

type statefulCallSite struct {
	call  *statefulCallExpr
	scope *statefulScope
}

// statefulIndexSite is one history reference on an expression, such as
// ta.sma(x, n)[1] or (high - low)[2], in one scope.
type statefulIndexSite struct {
	index *statefulIndexExpr
	scope *statefulScope
}

type statefulFill struct {
	id       int
	first    *statefulPlot
	second   *statefulPlot
	colors   []string
	lastBar  int
	styleKey string
}

func statefulNA() statefulValue { return statefulValue{kind: statefulValueNA, number: math.NaN()} }
func statefulNumber(value float64) statefulValue {
	return statefulValue{kind: statefulValueNumber, number: value}
}
func statefulBool(value bool) statefulValue {
	return statefulValue{kind: statefulValueBool, boolean: value}
}
func statefulString(value string) statefulValue {
	return statefulValue{kind: statefulValueString, text: value}
}
func statefulColor(value string) statefulValue {
	return statefulValue{kind: statefulValueColor, text: value}
}

type statefulCell struct {
	value       statefulValue
	history     []statefulValue
	initialized bool
}

type statefulScope struct {
	parent       *statefulScope
	cells        map[string]*statefulCell
	indexedCells int
	historyCells []*statefulCell
}

func newStatefulScope(parent *statefulScope) *statefulScope {
	return &statefulScope{parent: parent, cells: map[string]*statefulCell{}}
}

func (s *statefulScope) lookup(name string) (*statefulCell, bool) {
	for current := s; current != nil; current = current.parent {
		if cell, ok := current.cells[name]; ok {
			return cell, true
		}
	}
	return nil, false
}

// reachable counts the cells a lookup from this scope can find.
func (s *statefulScope) reachable() int {
	count := 0
	for current := s; current != nil; current = current.parent {
		count += len(current.cells)
	}
	return count
}

func (s *statefulScope) ensure(name string) *statefulCell {
	if cell, ok := s.cells[name]; ok {
		return cell
	}
	cell := &statefulCell{value: statefulNA()}
	s.cells[name] = cell
	return cell
}

// statefulCellRef remembers which cell a name in the source refers to. A script
// reads the same names from the same scopes on every bar, and scopes only ever
// gain cells, so an answer holds until one of the searched scopes has grown.
type statefulCellRef struct {
	scope     *statefulScope
	reachable int
	cell      *statefulCell
}

// lookup is scope.lookup(name), nil when no scope has the name.
func (r *statefulCellRef) lookup(scope *statefulScope, name string) *statefulCell {
	reachable := scope.reachable()
	if r.scope != scope || r.reachable != reachable {
		cell, _ := scope.lookup(name)
		*r = statefulCellRef{scope: scope, reachable: reachable, cell: cell}
	}
	return r.cell
}

// own is the cell of name in scope itself, nil when it has none yet. One ref
// serves either lookup or own/ensure, never both.
func (r *statefulCellRef) own(scope *statefulScope, name string) *statefulCell {
	if r.scope != scope || r.cell == nil {
		*r = statefulCellRef{scope: scope, cell: scope.cells[name]}
	}
	return r.cell
}

func (r *statefulCellRef) ensure(scope *statefulScope, name string) *statefulCell {
	if cell := r.own(scope, name); cell != nil {
		return cell
	}
	r.cell = scope.ensure(name)
	return r.cell
}

type statefulSecurityResult struct {
	values []statefulValue
}

type statefulColorSample struct {
	base         string
	transparency float64
	result       string
}

type statefulVM struct {
	ctx           context.Context
	program       *statefulProgram
	request       CompileRequest
	candles       []Candle
	global        *statefulScope
	bar           int
	assigningName string
	// assigningExpr is the right-hand side being assigned to assigningName.
	assigningExpr statefulExpr
	// styleOrdinals keys plot / hline / fill calls like ExtractStyles.
	styleOrdinals map[*statefulCallExpr]int
	historyNames  map[string]bool
	literalInputs map[*statefulAssignStmt]statefulValue
	colors        map[*statefulCallExpr]statefulColorSample
	objects       []*statefulObject
	plots         []*statefulPlot
	fills         []*statefulFill
	plotCalls     map[statefulCallSite]*statefulPlot
	fillCalls     map[statefulCallSite]*statefulFill
	securityCalls map[statefulCallSite]statefulSecurityResult
	// expressionHistory keeps per-bar values of expressions that carry a
	// history reference, indexed by bar.
	expressionHistory map[statefulIndexSite][]statefulValue
	functionState     map[statefulCallSite]*statefulScope
	functionLastBar   map[statefulCallSite]int
	numericCalls      map[statefulCallSite]*statefulNumericCall
	valueWhenCalls    map[statefulCallSite]*statefulValueWhenCall
	historyCalls      map[statefulCallSite]*statefulHistoryCall
	cumulativeCalls   map[statefulCallSite]float64
	nextObjectID      int
	nextPlotID        int
	nextFillID        int
	version           int
	inferredMintick   float64
	period            string
	outputSuppressed  bool
}

// tradingCalendar is the request's symbol calendar, shared with the vector
// evaluator so request.security() buckets are the same in both engines.
// mintick is syminfo.mintick: the request value, else inferred from the bars.
func (vm *statefulVM) mintick() float64 {
	if vm.request.Mintick > 0 {
		return vm.request.Mintick
	}
	if vm.inferredMintick == 0 {
		vm.inferredMintick = inferMintick(vm.candles)
	}
	return vm.inferredMintick
}

// timeframePeriod is timeframe.period of the bars this VM runs on.
func (vm *statefulVM) timeframePeriod() string {
	if vm.period == "" {
		vm.period = pineTimeframePeriod(vm.request.Timeframe, vm.candles, vm.version)
	}
	return vm.period
}

func (vm *statefulVM) tradingCalendar() tradingCalendar {
	return newTradingCalendar(vm.request.Timezone, vm.request.Session, vm.request.WeekStart)
}

func newStatefulVM(ctx context.Context, program *statefulProgram, request CompileRequest, candles []Candle) *statefulVM {
	// The plan walks the whole program. A request.security context runs the
	// same program, so it shares its parent's plan.
	if program.styleOrdinals == nil {
		program.styleOrdinals, program.historyNames = statefulProgramPlan(program)
	}
	return &statefulVM{
		ctx:               ctx,
		program:           program,
		request:           request,
		candles:           candles,
		global:            newStatefulScope(nil),
		plotCalls:         map[statefulCallSite]*statefulPlot{},
		fillCalls:         map[statefulCallSite]*statefulFill{},
		securityCalls:     map[statefulCallSite]statefulSecurityResult{},
		expressionHistory: map[statefulIndexSite][]statefulValue{},
		functionState:     map[statefulCallSite]*statefulScope{},
		functionLastBar:   map[statefulCallSite]int{},
		numericCalls:      map[statefulCallSite]*statefulNumericCall{},
		valueWhenCalls:    map[statefulCallSite]*statefulValueWhenCall{},
		historyCalls:      map[statefulCallSite]*statefulHistoryCall{},
		cumulativeCalls:   map[statefulCallSite]float64{},
		version:           ExtractMeta(request.SourceCode).Version,
		styleOrdinals:     program.styleOrdinals,
		historyNames:      program.historyNames,
		literalInputs:     make(map[*statefulAssignStmt]statefulValue),
		colors:            make(map[*statefulCallExpr]statefulColorSample),
	}
}

// compileStatefulPine compiles the syntax-selected stateful Pine subset.  The
// dispatch signal is deliberately structural: it requires language features
// such as a UDT, reference array, tuple or request.security() result.  Script
// title, author and indicator formula never participate in selection.
func compileStatefulPine(ctx context.Context, request CompileRequest, id string) (IndicatorResult, bool, []RuntimeError) {
	result := IndicatorResult{ID: id, Series: []IndicatorSeries{}}
	if !statefulSourceCandidate(request.SourceCode) {
		return result, false, nil
	}
	program, err := parseStatefulProgram(request.SourceCode)
	if err != nil {
		return result, true, []RuntimeError{{Message: err.Error()}}
	}
	if !program.usesState {
		return result, false, nil
	}
	vm := newStatefulVM(ctx, program, request, request.Candles)
	if err := vm.run(); err != nil {
		return result, true, []RuntimeError{{Message: err.Error()}}
	}
	result = vm.result(id)
	return result, true, program.parseWarnings
}

func statefulSourceCandidate(source string) bool {
	cleaned := normalizeSource(source)
	if collectionPattern.MatchString(cleaned) {
		return true
	}
	if plotMarkerPattern.MatchString(cleaned) {
		return true
	}
	if typeDeclarationPattern.MatchString(cleaned) {
		return true
	}
	// Tuple assignment and loops require per-bar scopes and cannot be represented
	// by the vector evaluator's single pineValue result.
	return tupleAssignmentPattern.MatchString(cleaned) ||
		loopPattern.MatchString(cleaned)
}

func (vm *statefulVM) run() error {
	for index := range vm.candles {
		select {
		case <-vm.ctx.Done():
			return vm.ctx.Err()
		default:
		}
		vm.bar = index
		if _, err := vm.executeBlock(vm.program.statements, vm.global); err != nil {
			return err
		}
		vm.commitBar()
	}
	return nil
}

func (vm *statefulVM) commitBar() {
	vm.commitScope(vm.global)
	for call, scope := range vm.functionState {
		if vm.functionLastBar[call] != vm.bar {
			continue
		}
		vm.commitScope(scope)
	}
}

func (vm *statefulVM) commitScope(scope *statefulScope) {
	// ensure only adds cells. A late branch may declare a new one, but
	// most bars need only the handful referenced through history.
	if scope.indexedCells != len(scope.cells) {
		scope.historyCells = scope.historyCells[:0]
		for name, cell := range scope.cells {
			if vm.historyNames == nil || vm.historyNames[name] {
				scope.historyCells = append(scope.historyCells, cell)
			}
		}
		scope.indexedCells = len(scope.cells)
	}
	for _, cell := range scope.historyCells {
		cell.history = append(cell.history, cell.value)
	}
}

func (vm *statefulVM) result(id string) IndicatorResult {
	result := IndicatorResult{ID: id, Series: []IndicatorSeries{}}
	for _, object := range vm.objects {
		if object.deleted {
			continue
		}
		switch object.kind {
		case statefulBoxObject:
			if series, ok := vm.boxSeries(object); ok {
				result.Series = append(result.Series, series)
			}
		case statefulLineObject:
			if series, ok := vm.lineSeries(object); ok {
				result.Series = append(result.Series, series)
			}
		case statefulLabelObject:
			if label, ok := vm.labelResult(object); ok {
				result.Labels = append(result.Labels, label)
			}
		case statefulTableObject:
			if result.Dashboard == nil {
				result.Dashboard = statefulTableDashboard(object)
			}
		}
	}
	objectSeries := len(result.Series)
	vm.applyHlineLevelOverrides()
	// Series order is paint order, as on TradingView: fills, plots, hlines.
	for _, fill := range vm.fills {
		result.Series = append(result.Series, vm.fillSeries(fill)...)
	}
	for _, guides := range []bool{false, true} {
		for _, plot := range vm.plots {
			if plot.hline == guides {
				result.Series = append(result.Series, vm.plotSeries(plot)...)
			}
		}
	}
	// Only drawing objects are capped (max_boxes_count / max_lines_count);
	// plot and fill outputs are always kept, however many segments they have.
	plotSeries := len(result.Series) - objectSeries
	result.Series = statefulLimitSeries(result.Series, vm.program.maxBoxes+vm.program.maxLines+plotSeries)
	return result
}

func statefulLimitSeries(series []IndicatorSeries, limit int) []IndicatorSeries {
	if limit <= 0 || len(series) <= limit {
		return series
	}
	return series[len(series)-limit:]
}

func (vm *statefulVM) boxSeries(object *statefulObject) (IndicatorSeries, bool) {
	left, leftOK := vm.objectTime(object.x1, object.xloc)
	right, rightOK := vm.objectTime(object.x2, object.xloc)
	if !leftOK || !rightOK || !statefulUsable(object.y1) || !statefulUsable(object.y2) {
		return IndicatorSeries{}, false
	}
	base := object.y2
	lineVisible, lastVisible, statusVisible := false, false, false
	data, future := clipObjectToChartBars(
		[]LinePoint{{Time: left, Value: object.y1}, {Time: right, Value: object.y1}},
		vm.candles, drawingExtendRight(object.extend),
	)
	text := boxDrawingText(
		object.text, object.textColor, object.textSize, object.textHalign, object.textValign,
		object.textWrap, object.textFont, object.textFormatting,
	)
	return IndicatorSeries{
		Key:               fmt.Sprintf("stateful:box:%d", object.id),
		Type:              "baselineFill",
		Color:             object.background,
		BaseValue:         &base,
		Drawing:           "box",
		Border:            boxBorder(object.color, float64(object.width), lineStyle(object.style)),
		ExtendLeft:        drawingExtendLeft(object.extend),
		BoxText:           text,
		Data:              data,
		FutureExtension:   future,
		LineVisible:       &lineVisible,
		LastValueVisible:  &lastVisible,
		StatusLineVisible: &statusVisible,
	}, true
}

func (vm *statefulVM) lineSeries(object *statefulObject) (IndicatorSeries, bool) {
	x1, x1OK := vm.objectTime(object.x1, object.xloc)
	x2, x2OK := vm.objectTime(object.x2, object.xloc)
	if !x1OK || !x2OK || !statefulUsable(object.y1) || !statefulUsable(object.y2) {
		return IndicatorSeries{}, false
	}
	width := object.width
	if width <= 0 {
		width = 1
	}
	style := lineStyle(object.style)
	data, future := clipObjectToChartBars(
		[]LinePoint{{Time: x1, Value: object.y1}, {Time: x2, Value: object.y2}},
		vm.candles, drawingExtendRight(object.extend),
	)
	// line.new has neither a price-scale label nor a status-line value on
	// TradingView, even when it reaches past the last bar (measured 2026-12-10).
	lastVisible, statusVisible := false, false
	return IndicatorSeries{
		Key:               fmt.Sprintf("stateful:line:%d", object.id),
		Type:              "line",
		Drawing:           "line",
		ExtendLeft:        drawingExtendLeft(object.extend),
		Arrow:             orientedArrow(drawingArrow(object.style), []LinePoint{{Time: x1}, {Time: x2}}),
		Color:             object.color,
		Data:              data,
		FutureExtension:   future,
		LineWidth:         &width,
		LineStyle:         &style,
		LastValueVisible:  &lastVisible,
		StatusLineVisible: &statusVisible,
	}, true
}

func (vm *statefulVM) labelResult(object *statefulObject) (IndicatorOverlayLabel, bool) {
	if !statefulUsable(object.y1) || strings.TrimSpace(object.text) == "" {
		return IndicatorOverlayLabel{}, false
	}
	timeValue, ok := vm.objectTime(object.x1, object.xloc)
	var timePointer *int64
	if ok {
		timePointer = &timeValue
	}
	return IndicatorOverlayLabel{
		Key:             fmt.Sprintf("stateful:label:%d", object.id),
		Price:           object.y1,
		Text:            object.text,
		Color:           object.color,
		BackgroundColor: object.background,
		Style:           object.style,
		Tooltip:         object.tooltip,
		Time:            timePointer,
	}, true
}

func (vm *statefulVM) objectTime(value float64, xloc string) (int64, bool) {
	if !statefulUsable(value) || len(vm.candles) == 0 {
		return 0, false
	}
	if xloc == "xloc.bar_time" {
		if value > 10_000_000_000 {
			value /= 1000
		}
		return int64(math.Round(value)), true
	}
	index := int(math.Round(value))
	step := candleStepSeconds(vm.candles)
	if index < 0 {
		return vm.candles[0].Time + int64(index)*step, true
	}
	if index >= len(vm.candles) {
		return vm.candles[len(vm.candles)-1].Time + int64(index-len(vm.candles)+1)*step, true
	}
	return vm.candles[index].Time, true
}

func (vm *statefulVM) plotSeries(plot *statefulPlot) []IndicatorSeries {
	if plot.styleKey != "" && !styleVisible(vm.styles(), plot.styleKey) {
		return nil
	}
	if plot.hline {
		if series, ok := vm.hlineSeries(plot); ok {
			return []IndicatorSeries{series}
		}
		return nil
	}
	colors := plot.colors
	width := plot.width
	if width <= 0 {
		width = 1
	}
	lineStyleValue := plot.lineStyle
	styleID := pinePlotStyleID(plot.style)
	priceLine := false
	if plot.editable && plot.styleKey != "" {
		styles := vm.styles()
		if single, ok := uniformColor(colors); ok {
			if color := styleColorValue(styles, plot.styleKey, single); color != single {
				colors = overrideColors(colors, color)
			}
		}
		width = styleLineWidthValue(styles, plot.styleKey, width)
		lineStyleValue = styleLineStyleValue(styles, plot.styleKey, lineStyleValue)
		styleID = stylePlotTypeValue(styles, plot.styleKey, styleID)
		priceLine = stylePriceLineValue(styles, plot.styleKey)
	}
	bars := make([]*LinePoint, len(vm.candles))
	data := make([]LinePoint, 0, len(plot.values))
	color := ""
	for index, value := range plot.values {
		if index < len(colors) && colors[index] != "" && colors[index] != "transparent" {
			color = colors[index]
		}
		target := index + plot.offset
		if target >= 0 && target < len(vm.candles) && statefulUsable(value) {
			point := LinePoint{Time: vm.candles[target].Time, Value: value}
			if index < len(colors) && colors[index] != "" {
				pointColor := colors[index]
				point.Color = &pointColor
			}
			data = append(data, point)
			bars[target] = &point
		}
	}
	if len(data) == 0 || color == "" {
		return nil
	}
	seriesType, plotStyle, lineBreak := plotRendering(styleID)
	series := IndicatorSeries{
		Key:       fmt.Sprintf("stateful:plot:%d:%s", plot.id, plot.name),
		Type:      seriesType,
		PlotStyle: plotStyle,
		Color:     color,
		Data:      data,
		LineWidth: &width,
		LineStyle: &lineStyleValue,
		Plot:      boolPtr(true),
	}
	if priceLine {
		series.PriceLineVisible = boolPtr(true)
	}
	applyPlotDisplay(&series, plot.display)
	if lineBreak {
		return lineBreakSegments(series, bars)
	}
	return []IndicatorSeries{series}
}

// hlineSeries is the same level output as the vector engine's hline(): the
// latest price and color, flat from the first to the last bar and extended to
// the visible range by the renderer.
func (vm *statefulVM) hlineSeries(plot *statefulPlot) (IndicatorSeries, bool) {
	price, color := math.NaN(), ""
	for index := len(plot.values) - 1; index >= 0; index-- {
		if statefulUsable(plot.values[index]) {
			price, color = plot.values[index], plot.colors[index]
			break
		}
	}
	data := flatLinePoints(price, vm.candles)
	if len(data) == 0 || color == "" || color == "transparent" {
		return IndicatorSeries{}, false
	}
	width, style := plot.width, plot.lineStyle
	if plot.styleKey != "" {
		styles := vm.styles()
		color = styleColorValue(styles, plot.styleKey, color)
		width = styleLineWidthValue(styles, plot.styleKey, width)
		style = styleLineStyleValue(styles, plot.styleKey, style)
	}
	return IndicatorSeries{
		Key:                  plot.name,
		Type:                 "line",
		Color:                color,
		Data:                 data,
		LineWidth:            &width,
		LineStyle:            &style,
		ExtendToVisibleRange: boolPtr(true),
		StatusLineVisible:    boolPtr(false),
		LastValueVisible:     boolPtr(false),
	}, true
}

func (vm *statefulVM) fillSeries(fill *statefulFill) []IndicatorSeries {
	if fill.first == nil || fill.second == nil {
		return nil
	}
	fillColors := fill.colors
	if fill.styleKey != "" {
		if !styleVisible(vm.styles(), fill.styleKey) {
			return nil
		}
		// The Style colour replaces a one-colour fill only, as for plots.
		_, uniform := uniformColor(fill.colors)
		if override := styleValue(vm.styles(), styleFieldKey(fill.styleKey, "color")); override != nil && uniform {
			fillColors = overrideColors(fill.colors, styleColorValue(vm.styles(), fill.styleKey, ""))
		}
	}
	if !fill.first.hline || !fill.second.hline {
		fallback := ""
		for _, color := range fillColors {
			if color != "" {
				fallback = color
				break
			}
		}
		return pineBandFillSeries(fmt.Sprintf("stateful:fill:%d", fill.id), fallback, fill.first.values, fill.second.values, fillColors, vm.candles)
	}
	length := len(vm.candles)
	if len(fill.first.values) < length {
		length = len(fill.first.values)
	}
	if len(fill.second.values) < length {
		length = len(fill.second.values)
	}
	result := []IndicatorSeries{}
	start := -1
	base := math.NaN()
	color := ""
	flush := func(end int) {
		if start < 0 || end < start || !statefulUsable(base) {
			start = -1
			return
		}
		data := make([]LinePoint, 0, end-start+1)
		fillBelow := false
		for index := start; index <= end; index++ {
			value := fill.first.values[index]
			if !statefulUsable(value) {
				continue
			}
			if value < base {
				fillBelow = true
			}
			data = append(data, LinePoint{Time: vm.candles[index].Time, Value: value})
		}
		if len(data) > 0 && color != "" {
			lineVisible, lastVisible, statusVisible := false, false, false
			baseCopy := base
			result = append(result, IndicatorSeries{
				Key:               fmt.Sprintf("stateful:fill:%d:%d", fill.id, len(result)+1),
				Type:              "baselineFill",
				Color:             color,
				BaseValue:         &baseCopy,
				FillBelowBase:     &fillBelow,
				Data:              data,
				LineVisible:       &lineVisible,
				LastValueVisible:  &lastVisible,
				StatusLineVisible: &statusVisible,
			})
		}
		start = -1
	}
	for index := 0; index < length; index++ {
		first, second := fill.first.values[index], fill.second.values[index]
		pointColor := color
		if index < len(fillColors) && fillColors[index] != "" {
			pointColor = fillColors[index]
		}
		valid := statefulUsable(first) && statefulUsable(second) && pointColor != ""
		if !valid {
			flush(index - 1)
			base = math.NaN()
			color = ""
			continue
		}
		if start < 0 {
			start, base, color = index, second, pointColor
			continue
		}
		if math.Abs(second-base) > 1e-12 || pointColor != color {
			flush(index - 1)
			start, base, color = index, second, pointColor
		}
	}
	flush(length - 1)
	return result
}

func statefulTableDashboard(object *statefulObject) *IndicatorDashboard {
	if object == nil || object.deleted || len(object.table) == 0 {
		return nil
	}
	columns := map[int]string{}
	if header := object.table[0]; header != nil {
		for column, cell := range header {
			if column > 0 {
				columns[column] = cell.text
			}
		}
	}
	rows := []IndicatorDashboardRow{}
	rowNumbers := make([]int, 0, len(object.table))
	for row := range object.table {
		if row > 0 {
			rowNumbers = append(rowNumbers, row)
		}
	}
	sort.Ints(rowNumbers)
	for _, row := range rowNumbers {
		cells := object.table[row]
		label := cells[0].text
		columnNumbers := make([]int, 0, len(cells))
		for column := range cells {
			if column > 0 {
				columnNumbers = append(columnNumbers, column)
			}
		}
		sort.Ints(columnNumbers)
		for _, column := range columnNumbers {
			cell := cells[column]
			rowLabel := strings.TrimSpace(strings.TrimSpace(columns[column]) + " " + strings.TrimSpace(label))
			if rowLabel == "" && cell.text == "" {
				continue
			}
			rows = append(rows, IndicatorDashboardRow{Label: rowLabel, Value: cell.text, ValueColor: cell.textColor})
		}
	}
	if len(rows) == 0 {
		return nil
	}
	return &IndicatorDashboard{
		Key:      fmt.Sprintf("stateful:table:%d", object.id),
		Title:    "Dashboard",
		Position: statefulDisplayEnum(object.position),
		TextSize: statefulDisplayEnum(object.textSize),
		Rows:     rows,
	}
}

func statefulDisplayEnum(value string) string {
	value = strings.TrimSpace(value)
	if dot := strings.LastIndex(value, "."); dot >= 0 {
		value = value[dot+1:]
	}
	parts := strings.Fields(strings.ReplaceAll(value, "_", " "))
	for index := range parts {
		parts[index] = strings.ToUpper(parts[index][:1]) + strings.ToLower(parts[index][1:])
	}
	return strings.Join(parts, " ")
}

func statefulUsable(value float64) bool {
	return !math.IsNaN(value) && !math.IsInf(value, 0)
}

func statefulTruthy(value statefulValue) bool {
	switch value.kind {
	case statefulValueBool:
		return value.boolean
	case statefulValueNumber:
		return statefulUsable(value.number) && value.number != 0
	case statefulValueString, statefulValueColor:
		return value.text != ""
	case statefulValueTuple:
		return len(value.tuple()) > 0
	case statefulValueRecord:
		return value.record() != nil
	case statefulValueArray:
		return value.array() != nil
	case statefulValueObject:
		return value.object() != nil && !value.object().deleted
	case statefulValuePlot:
		return value.plot() != nil
	default:
		return false
	}
}

func statefulNumeric(value statefulValue) float64 {
	switch value.kind {
	case statefulValueNumber:
		return value.number
	case statefulValueBool:
		if value.boolean {
			return 1
		}
		return 0
	default:
		return math.NaN()
	}
}

func statefulValueText(value statefulValue, format string) string {
	return statefulFormattedText(value, format, 0)
}

// statefulFormattedText renders a value as str.tostring does; mintick serves
// format.mintick.
func statefulFormattedText(value statefulValue, format string, mintick float64) string {
	switch value.kind {
	case statefulValueString, statefulValueColor:
		return value.text
	case statefulValueBool:
		return strconv.FormatBool(value.boolean)
	case statefulValueNumber:
		if !statefulUsable(value.number) {
			return "NaN"
		}
		return formatPineNumber(value.number, format, mintick)
	default:
		return ""
	}
}

func statefulColorText(value statefulValue) string {
	if value.kind == statefulValueColor || value.kind == statefulValueString {
		return value.text
	}
	return ""
}
