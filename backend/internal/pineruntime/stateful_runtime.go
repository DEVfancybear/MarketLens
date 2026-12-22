package pineruntime

import (
	"context"
	"fmt"
	"math"
	"strconv"
)

type statefulValueKind uint8

const (
	statefulValueNA statefulValueKind = iota
	statefulValueNumber
	statefulValueBool
	statefulValueString
	statefulValueColor
	statefulValueTuple
	// The kinds from here on are references: two values are equal when they
	// refer to the same thing.
	statefulValueRecord
	statefulValueArray
	statefulValueMap
	statefulValueMatrix
	statefulValueObject
	statefulValuePlot
	statefulValueEnum
)

// Tuples are immutable after construction: assignment, history and function
// returns copy the value header and share that storage. Objects, collections
// and drawings are references, as in Pine: every variable that holds one sees
// a change made through another.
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

func (v statefulValue) enum() *statefulEnumMember {
	member, _ := v.ref.(*statefulEnumMember)
	return member
}

// statefulRecord holds one value per field of its type, in declaration order.
type statefulRecord struct {
	typeDef *statefulType
	values  []statefulValue
}

type statefulArray struct {
	elementType string
	values      []statefulValue
	// A slice is a view of size elements of its parent from offset on.
	parent       *statefulArray
	offset, size int
	views        []*statefulArray
}

type statefulMapEntry struct {
	key   statefulValue
	value statefulValue
}

type statefulMap struct {
	keyType   string
	valueType string
	entries   []statefulMapEntry
	index     map[statefulMapKey]int
}

type statefulMatrix struct {
	elementType string
	rows        [][]statefulValue
}

type statefulObjectKind string

const (
	statefulBoxObject      statefulObjectKind = "box"
	statefulLineObject     statefulObjectKind = "line"
	statefulLabelObject    statefulObjectKind = "label"
	statefulTableObject    statefulObjectKind = "table"
	statefulLineFillObject statefulObjectKind = "linefill"
	statefulPolylineObject statefulObjectKind = "polyline"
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
	yloc       string
	extend     string
	color      string
	background string
	style      string
	width      int
	text       string
	tooltip    string
	position   string
	textSize   string
	// box.new text styling (text and textSize above hold the text and size).
	textColor      string
	textHalign     string
	textValign     string
	textWrap       string
	textFont       string
	textFormatting string
	// A linefill colours the space between two lines, a polyline joins points.
	line1, line2   *statefulObject
	points         []*statefulRecord
	curved, closed bool
	// A table has x1 columns and y1 rows of cells.
	cells      map[tableCell]*statefulObject
	merges     [][2]tableCell
	frameColor string
	frameWidth int
	// forceOverlay is the force_overlay argument.
	forceOverlay bool
}

type statefulPlot struct {
	fallback string
	id       int
	name     string
	style    string
	width    int
	offset   int
	values   []float64
	colors   []string
	// showLast is how many of the last bars the plot is drawn on.
	showLast int
	// display is the plot's evaluated display argument (NaN: absent).
	display float64
	// target is the function that made it: "plot", "hline", "bgcolor", ...
	target string
	// hline marks an hline() level: drawn flat across the chart, no status line.
	hline bool
	// mark is what the chart draws instead of a plot (IndicatorSeries.Type), and
	// part the price of the bar that it holds, for candles and bars.
	mark, part string
	lineStyle  int
	// look makes the output one of plotshape(), plotchar() or plotarrow(), and
	// textColors is the textcolor of its bars.
	look       *PlotMark
	textColors []string
	// styleKey is the Style tab key (plot:N / hline:<id>); editable is Pine's
	// editable argument, which gates the visual overrides.
	styleKey     string
	editable     bool
	forceOverlay bool
}

type statefulFill struct {
	id       int
	first    *statefulPlot
	second   *statefulPlot
	colors   []string
	gradient *statefulGradient
	// gaps is the fillgaps argument.
	gaps     bool
	showLast int
	styleKey string
}

// statefulGradient makes a fill go from one colour to another on every bar: from
// statefulFill.colors at the price top to colors at the price bottom.
type statefulGradient struct {
	top, bottom []float64
	colors      []string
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
	// states is what calls and expressions keep between bars (scopeState).
	states map[any]any
	// The scope of a function call: the call, where it was made, what its
	// parameters get and the bar it ran on last.
	call    *statefulCallExpr
	caller  *statefulScope
	fit     *statefulFunctionFit
	lastBar int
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

type statefulVM struct {
	ctx     context.Context
	program *statefulProgram
	request CompileRequest
	candles []Candle
	// parent is the chart's VM when this one runs a request.security() context.
	parent        *statefulVM
	global        *statefulScope
	bar           int
	assigningName string
	// assigningExpr is the right-hand side being assigned to assigningName.
	assigningExpr statefulExpr
	// callError is what stopped the running built-in (pineArguments).
	callError   error
	inputs      map[*statefulAssignStmt]statefulValue
	objects     []*statefulObject
	queues      map[statefulObjectKind]*drawingQueue
	keptObjects int
	plots       []*statefulPlot
	fills       []*statefulFill
	// functionScopes are the scopes of all function calls made so far.
	functionScopes []*statefulScope
	nextObjectID   int
	nextPlotID     int
	nextFillID     int
	randomCalls    uint64
	// steps, depth and elements are counted against the limits (limits.go).
	steps, depth, elements int
	outputSuppressed       bool
	version                int
	chart                  statefulChart
}

func newStatefulVM(ctx context.Context, program *statefulProgram, request CompileRequest, candles []Candle) *statefulVM {
	// The plan walks the whole program. A request.security context runs the
	// same program, so it shares its parent's plan.
	if program.styleOrdinals == nil {
		program.styleOrdinals, program.historyNames = statefulProgramPlan(program)
	}
	return &statefulVM{
		ctx:     ctx,
		program: program,
		request: request,
		candles: candles,
		global:  newStatefulScope(nil),
		version: ExtractMeta(request.SourceCode).Version,
		inputs:  make(map[*statefulAssignStmt]statefulValue),
	}
}

// runVirtualMachine runs the script bar by bar.
func runVirtualMachine(ctx context.Context, request CompileRequest, id string) (IndicatorResult, []RuntimeError) {
	program, err := parseStatefulProgram(request.SourceCode)
	if err != nil {
		return IndicatorResult{ID: id, Series: []IndicatorSeries{}}, []RuntimeError{{Message: err.Error()}}
	}
	vm := newStatefulVM(ctx, program, request, request.Candles)
	if vm, err = vm.runOnTimeframe(runtimeMeta(request.SourceCode, request.InputOverrides)); err != nil {
		return IndicatorResult{ID: id, Series: []IndicatorSeries{}}, []RuntimeError{{Message: err.Error()}}
	}
	return vm.result(id), nil
}

// runOnTimeframe runs the script, on the bars of indicator(timeframe = …) when
// it has one, and returns the VM with its outputs on the bars of the chart.
func (vm *statefulVM) runOnTimeframe(meta ScriptMeta) (*statefulVM, error) {
	if meta.Timeframe == "" {
		return vm, vm.run()
	}
	gaps := true
	for _, key := range []string{"timeframe_gaps", "resolution_gaps"} {
		if value, ok := meta.Properties[key].(bool); ok {
			gaps = value
		}
	}
	bars, err := vm.requestBars(meta.Timeframe, barMerge{gaps: gaps})
	if err != nil {
		return nil, err
	}
	if bars.shown == nil {
		return vm, vm.run()
	}
	request := vm.request
	request.Candles, request.Timeframe = bars.candles, bars.timeframe
	script := newStatefulVM(vm.ctx, vm.program, request, bars.candles)
	script.parent = vm
	if err := script.run(); err != nil {
		return nil, err
	}
	for _, plot := range script.plots {
		plot.values = pickBars(plot.values, bars.shown, math.NaN())
		plot.colors = pickBars(plot.colors, bars.shown, "")
		plot.textColors = pickBars(plot.textColors, bars.shown, "")
	}
	for _, fill := range script.fills {
		fill.colors = pickBars(fill.colors, bars.shown, "")
		if gradient := fill.gradient; gradient != nil {
			gradient.top = pickBars(gradient.top, bars.shown, math.NaN())
			gradient.bottom = pickBars(gradient.bottom, bars.shown, math.NaN())
			gradient.colors = pickBars(gradient.colors, bars.shown, "")
		}
	}
	for _, object := range script.objects {
		if !object.deleted {
			return nil, fmt.Errorf("a script with a timeframe in its declaration cannot use %s objects", object.kind)
		}
	}
	script.candles, script.request = vm.candles, vm.request
	return script, nil
}

// statefulSourceCandidate reports the parts of Pine that only the virtual
// machine has, in a script it may not be able to parse.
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
	for _, scope := range vm.functionScopes {
		if scope.lastBar == vm.bar {
			vm.commitScope(scope)
		}
	}
}

func (vm *statefulVM) commitScope(scope *statefulScope) {
	// ensure only adds cells. A late branch may declare a new one, but
	// most bars need only the handful referenced through history.
	if scope.indexedCells != len(scope.cells) {
		scope.historyCells = scope.historyCells[:0]
		for name, cell := range scope.cells {
			if vm.program.historyNames[name] {
				scope.historyCells = append(scope.historyCells, cell)
			}
		}
		scope.indexedCells = len(scope.cells)
	}
	for _, cell := range scope.historyCells {
		cell.history = append(cell.history, cell.value)
	}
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
	case statefulValueEnum, statefulValueMap, statefulValueMatrix:
		return true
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
	case statefulValueString, statefulValueColor, statefulValueEnum:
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
