package pineruntime

import (
	"fmt"
	"math"
	"slices"
	"strings"
)

const securityOptions = " gaps? lookahead? ignore_invalid_symbol? currency? calc_bars_count?"

var requestBuiltins = map[string]pineBuiltin{
	// currency and calc_bars_count change nothing here: a symbol has one currency
	// and its whole history is at hand.
	"request.security": {params: []string{"symbol timeframe expression" + securityOptions}, run: runSecurity},
	"security":         {params: []string{"symbol resolution expression" + securityOptions}, run: runSecurity},
}

// runSecurity is request.security(): the values an expression has on the bars
// of another timeframe. They are worked out for all bars when the call first
// asks for a timeframe.
func runSecurity(args pineArguments) statefulValue {
	timeframe := args.text(1, "")
	series := callState[map[string][]statefulValue](args)
	values, ok := (*series)[timeframe]
	if !ok {
		var err error
		if name := args.vm.assigningName; name != "" && statefulReads(args.exprs[2], name) {
			return args.fail("request.security() cannot read the history of %s in the assignment of %s", statefulSourceName(name), statefulSourceName(name))
		}
		if values, err = args.vm.securityValues(args.call, args.scope, timeframe, args.exprs[2], barMerge{
			gaps: args.text(3, "") == "barmerge.gaps_on", lookahead: args.text(4, "") == "barmerge.lookahead_on",
		}); err != nil {
			args.vm.fail(err)
			return statefulNA()
		}
		if *series == nil {
			*series = map[string][]statefulValue{}
		}
		(*series)[timeframe] = values
	}
	if args.vm.bar < len(values) {
		return values[args.vm.bar]
	}
	return statefulNA()
}

// barMerge is how the bars of another timeframe meet the bars of the chart.
type barMerge struct {
	// gaps leaves the chart bars without a new value na.
	gaps bool
	// lookahead shows a value from the first chart bar of its period instead of
	// from the last one.
	lookahead bool
}

// requestedBars are the bars of a timeframe, and the one of them that each chart
// bar shows: its index, or -1 for none.
type requestedBars struct {
	timeframe string
	candles   []Candle
	shown     []int
}

// requestBars builds the bars of a timeframe from those of the chart. shown is
// nil for the chart's own timeframe.
func (vm *statefulVM) requestBars(timeframe string, merge barMerge) (requestedBars, error) {
	own := requestedBars{timeframe: vm.request.Timeframe, candles: vm.candles}
	if timeframe == vm.timeframePeriod() {
		return own, nil
	}
	seconds, valid := timeframeSeconds(timeframe)
	if !valid {
		return own, fmt.Errorf("unsupported request.security() timeframe %q", timeframe)
	}
	if chartSeconds := statefulCandleInterval(vm.candles); seconds == 0 || seconds == chartSeconds {
		if timeframe != "" {
			own.timeframe = timeframe
		}
		return own, nil
	} else if seconds < chartSeconds {
		return own, fmt.Errorf("lower-timeframe request.security() is unsupported")
	}
	period, _ := parseTimeframePeriod(timeframe)
	calendar, starts := vm.tradingCalendar(), vm.periodStarts(period)
	candles, err := aggregateRuntimeCandles(vm.candles, period, starts)
	if err != nil {
		return own, err
	}
	// Older bars of the requested timeframe warm the expression up as on
	// TradingView; values map back to chart bars by period start time.
	candles, _ = newSecurityHistorySource(vm.ctx, strings.TrimSpace(vm.request.Symbol)).withHistory(candles, period, calendar)
	shown := merge.shownBars(starts, candles)
	if last := len(shown) - 1; merge.gaps && !merge.lookahead && last >= 0 {
		// The period of the latest bar may still be open.
		if at := vm.candles[last].Time; calendar.periodEnd(at, vm.chartPeriod()) < calendar.periodEnd(at, period) {
			shown[last] = -1
		}
	}
	return requestedBars{timeframe: timeframe, candles: candles, shown: shown}, nil
}

// shownBars gives each chart bar the requested bar it shows, by the open time of
// the period it belongs to.
func (merge barMerge) shownBars(starts []int64, candles []Candle) []int {
	byStart := make(map[int64]int, len(candles))
	for index, candle := range candles {
		byStart[candle.Time] = index
	}
	shown := make([]int, len(starts))
	for bar, start := range starts {
		shown[bar] = -1
		index, ok := byStart[start]
		if !ok {
			continue
		}
		first := bar == 0 || starts[bar-1] != start
		last := bar == len(starts)-1 || starts[bar+1] != start
		switch {
		case merge.gaps && merge.lookahead && !first, merge.gaps && !merge.lookahead && !last:
			continue
		case !merge.lookahead && !last:
			// The period is still open: the one before it is the latest known.
			index--
		}
		shown[bar] = index
	}
	return shown
}

func (vm *statefulVM) securityValues(call *statefulCallExpr, scope *statefulScope, timeframe string, expression statefulExpr, merge barMerge) ([]statefulValue, error) {
	bars, err := vm.requestBars(timeframe, merge)
	if err != nil {
		return nil, err
	}
	childRequest := vm.request
	childRequest.Candles, childRequest.Timeframe = bars.candles, bars.timeframe
	child := newStatefulVM(vm.ctx, vm.program, childRequest, bars.candles)
	child.parent, child.outputSuppressed = vm, true
	context := vm.securityContext(call, scope, expression)
	values := make([]statefulValue, len(bars.candles))
	for index := range bars.candles {
		select {
		case <-vm.ctx.Done():
			return nil, vm.ctx.Err()
		default:
		}
		child.bar = index
		scope, err := context.enter(child)
		if err != nil {
			return nil, fmt.Errorf("request.security dependency: %w", err)
		}
		if values[index], err = child.evaluate(expression, scope); err != nil {
			return nil, fmt.Errorf("request.security expression: %w", err)
		}
		child.commitBar()
	}
	if bars.shown != nil {
		values = pickBars(values, bars.shown, vm.missingSecurityValue(values))
	}
	return values, nil
}

// securityContext is what has to run before the expression of a
// request.security call can be evaluated on other bars: the statements above
// the call that its value depends on and, for a call inside functions, the
// calls of those functions, outermost first.
//
// The requested context is independent. Copying the variables of the chart
// would freeze them at the chart's bar and leak its var state.
type securityContext struct {
	global []statefulStmt
	frames []securityFrame
}

type securityFrame struct {
	call *statefulCallExpr
	fit  *statefulFunctionFit
	body []statefulStmt
}

func (vm *statefulVM) securityContext(call *statefulCallExpr, scope *statefulScope, expression statefulExpr) securityContext {
	var context securityContext
	needed := []statefulExpr{expression}
	inner := call
	for ; scope.call != nil; scope = scope.caller {
		body := statefulStatementsFor(vm.program, statefulStatementsBefore(scope.fit.function.body, inner), needed...)
		context.frames = append(context.frames, securityFrame{call: scope.call, fit: scope.fit, body: body})
		for _, statement := range body {
			needed = append(needed, &statefulBlockExpr{statement: statement})
		}
		for _, source := range scope.fit.sources {
			if source != nil {
				needed = append(needed, source)
			}
		}
		inner = scope.call
	}
	slices.Reverse(context.frames)
	context.global = statefulStatementsFor(vm.program, statefulStatementsBefore(vm.program.statements, inner), needed...)
	return context
}

// enter runs the context on the VM's current bar and returns the scope the
// expression is evaluated in.
func (context *securityContext) enter(vm *statefulVM) (*statefulScope, error) {
	scope := vm.global
	if _, err := vm.executeBlock(context.global, scope); err != nil {
		return nil, err
	}
	for _, frame := range context.frames {
		local := vm.functionScope(frame.fit, frame.call, scope)
		if err := vm.bindParameters(frame.fit, frame.fit.sources, local, scope); err != nil {
			return nil, err
		}
		if _, err := vm.executeBlock(frame.body, local); err != nil {
			return nil, err
		}
		scope = local
	}
	return scope, nil
}

// missingSecurityValue is what request.security returns while the requested
// timeframe has no bar yet: na, or false for a bool, which Pine v6 never leaves
// na. A tuple has one such value per item. The type is read from the values the
// expression gave.
func (vm *statefulVM) missingSecurityValue(values []statefulValue) statefulValue {
	if len(values) > 0 && values[0].kind == statefulValueTuple {
		items := make([]statefulValue, len(values[0].tuple()))
		column := make([]statefulValue, len(values))
		for item := range items {
			for index, value := range values {
				column[index] = statefulNA()
				if tuple := value.tuple(); item < len(tuple) {
					column[index] = tuple[item]
				}
			}
			items[item] = vm.missingSecurityValue(column)
		}
		return statefulValue{kind: statefulValueTuple, ref: items}
	}
	if vm.version >= 6 {
		for _, value := range values {
			if value.kind == statefulValueNA {
				continue
			}
			if value.kind == statefulValueBool {
				return statefulBool(false)
			}
			break
		}
	}
	return statefulNA()
}

// pickBars gives each chart bar the value of the requested bar it shows.
func pickBars[T any](values []T, shown []int, missing T) []T {
	out := make([]T, len(shown))
	for bar, index := range shown {
		out[bar] = missing
		if index >= 0 && index < len(values) {
			out[bar] = values[index]
		}
	}
	return out
}

func statefulCandleInterval(candles []Candle) int64 {
	if len(candles) < 2 {
		return 60
	}
	best := int64(math.MaxInt64)
	for index := 1; index < len(candles); index++ {
		step := candles[index].Time - candles[index-1].Time
		if step > 0 && step < best {
			best = step
		}
	}
	if best == int64(math.MaxInt64) {
		return 60
	}
	return best
}
