package pineruntime

import (
	"fmt"
	"maps"
	"math"
	"slices"
	"strings"
)

// evaluateRequestSecurityExpression handles request.security() before the normal
// expression parser evaluates call arguments. Pine's third argument is not an
// already-computed value; it is source code that must run in the requested
// timeframe context, then be mapped back onto the chart's candle timeline.
func evaluateRequestSecurityExpression(expression string, context *evalContext) (pineValue, bool, error) {
	trimmed := strings.TrimSpace(expression)
	bodies := findCallBodies(trimmed, "request.security")
	if len(bodies) == 0 || trimmed != "request.security("+bodies[0]+")" {
		return pineValue{}, false, nil
	}
	args := parseCallArguments(bodies[0])
	timeframeExpression := rawArg(args, "timeframe", 1)
	requestedExpression := rawArg(args, "expression", 2)
	if rawArg(args, "symbol", 0) == "" || timeframeExpression == "" || requestedExpression == "" {
		return pineValue{}, true, fmt.Errorf("request.security() expects symbol, timeframe, and expression")
	}
	requestedTimeframe, err := securityTimeframeName(strings.TrimSpace(timeframeExpression), context)
	if err != nil {
		return pineValue{}, true, err
	}
	timeframe, err := context.securityTimeframe(requestedTimeframe)
	if err != nil {
		return pineValue{}, true, err
	}
	if timeframe.context == nil {
		return seriesValue(fillNaN(len(context.candles))), true, nil
	}
	securityContext, err := timeframe.contextFor(requestedExpression, context.assignments)
	if err != nil {
		return pineValue{}, true, err
	}
	higherTimeframeCandles := securityContext.candles
	requestedValue, err := evaluateExpression(requestedExpression, securityContext)
	if err != nil {
		return pineValue{}, true, err
	}
	if fallback, ok, err := evaluateSecurityWarmupExpression(requestedExpression, securityContext); err != nil {
		return pineValue{}, true, err
	} else if ok {
		requestedValue = fillMissingSecurityValue(requestedValue, fallback, len(higherTimeframeCandles))
	}
	return expandSecurityValue(requestedValue, timeframe.originalToBucket, len(context.candles), len(higherTimeframeCandles)), true, nil
}

// withSecurityValues prepares an expression that contains request.security calls
// among other things, such as `request.security(...) * 2`: it replaces each call
// by a variable of the returned context that holds the call's value. functions
// are further calls to replace: an expression that is evaluated one bar at a
// time also needs those that use request.security inside (securityFunctions).
func withSecurityValues(expression string, context *evalContext, functions ...string) (string, *evalContext) {
	names := make([]string, 0, 4)
	for _, name := range append(functions, "request.security") {
		if strings.Contains(expression, name) {
			names = append(names, name)
		}
	}
	if len(names) == 0 {
		return expression, context
	}
	target := *context
	target.variables = maps.Clone(context.variables)
	target.objectValues, target.failed = nil, map[string]error{}
	var rewritten strings.Builder
	calls, copied := 0, 0
	for index := 0; index < len(expression); {
		if expression[index] == '"' || expression[index] == '\'' {
			index = stringEnd(expression, index)
			continue
		}
		call, end := securityCallAt(expression, names, index)
		if call == "" {
			index++
			continue
		}
		variable := fmt.Sprintf("__security_%d", calls)
		value, err := objectExpression(call, context)
		if err != nil {
			value, target.failed[variable] = naNumber(), err
		}
		target.variables[variable] = value
		rewritten.WriteString(expression[copied:index])
		rewritten.WriteString(variable)
		calls++
		index, copied = end, end
	}
	rewritten.WriteString(expression[copied:])
	return rewritten.String(), &target
}

// securityCallAt is the call of one of names at expression[at:], and its end.
func securityCallAt(expression string, names []string, at int) (string, int) {
	for _, name := range names {
		if open, end := callAt(expression, name, at); end >= 0 {
			return name + expression[open:end], end
		}
	}
	return "", -1
}

// securityFunctions names the script's functions that use request.security.
func securityFunctions(functions map[string]pineFunction) []string {
	var names []string
	for name, function := range functions {
		if function.usesSecurity {
			names = append(names, name)
		}
	}
	return names
}

// securityTimeframeName is the value of a request.security call's timeframe
// argument, which Pine lets a script take from an input or a variable.
func securityTimeframeName(expression string, context *evalContext) (string, error) {
	name, ok := unquote(expression)
	if !ok {
		value, err := evaluateExpression(expression, context)
		if err != nil {
			return "", err
		}
		if value.kind != kindString {
			return "", fmt.Errorf("request.security() expects a constant timeframe, got %s", expression)
		}
		name = value.text
	}
	if name == context.timeframePeriod() {
		return "", nil // the bars at hand
	}
	return name, nil
}

// securityTimeframe is the script on another timeframe: that timeframe's bars,
// which of them each chart bar belongs to, and what the script's assignments
// gave on them, by their position in the script. context is nil when there are
// no bars.
type securityTimeframe struct {
	context          *evalContext
	originalToBucket []int
	computed         map[int]pineValue
}

// securityTimeframe returns the timeframe for a request.security call. A script
// usually asks for one timeframe several times; while its assignments run they
// share one, so each assignment is computed once (each such call is itself an
// assignment for the next one, so starting over doubled the work every time).
func (context *evalContext) securityTimeframe(name string) (*securityTimeframe, error) {
	if timeframe := context.timeframes[name]; timeframe != nil {
		return timeframe, nil
	}
	candles, originalToBucket, err := aggregateCandlesForTimeframe(context.candles, name, context.symbol.tradingCalendar(), context.symbol.history)
	if err != nil {
		return nil, err
	}
	timeframe := &securityTimeframe{originalToBucket: originalToBucket, computed: map[int]pineValue{}}
	if len(candles) == 0 {
		return timeframe, nil
	}
	timeframe.context = context.onCandles(candles)
	if name != "" {
		timeframe.context.timeframe = name
	}
	if context.timeframes != nil {
		timeframe.context.timeframes = map[string]*securityTimeframe{}
		context.timeframes[name] = timeframe
		return timeframe, nil
	}
	assignedNames := make(map[string]struct{}, len(context.assignments))
	for _, assignment := range context.assignments {
		assignedNames[assignment.name] = struct{}{}
	}
	for key, value := range context.variables {
		if _, assigned := assignedNames[key]; !assigned && value.kind != kindSeries && value.kind != kindColorSeries {
			timeframe.context.variables[key] = value
		}
	}
	return timeframe, nil
}

// contextFor is the context a requested expression runs in: the script up to
// the call, of which only the assignments the expression depends on are
// computed. Another one may not even be possible on this timeframe, such as a
// request for a lower timeframe.
func (timeframe *securityTimeframe) contextFor(expression string, assignments []pineAssignment) (*evalContext, error) {
	target := *timeframe.context
	target.variables = maps.Clone(timeframe.context.variables)
	for _, index := range assignmentsNeededBy(expression, assignments, target.functions) {
		assignment := assignments[index]
		value, computed := timeframe.computed[index]
		if !computed {
			var err error
			target.assignments = assignments[:index]
			value, err = evaluateAssignmentValue(assignment.name, assignment.expression, &target)
			if err != nil {
				return nil, fmt.Errorf("request.security dependency %s: %w", assignment.name, err)
			}
			timeframe.computed[index] = value
		}
		target.variables[assignment.name] = value
	}
	target.assignments = assignments
	return &target, nil
}

// assignmentsNeededBy returns the positions of the assignments that decide the
// value of an expression placed after them, in script order. An assignment
// replaces its variable, so only the last one before a use counts.
func assignmentsNeededBy(expression string, assignments []pineAssignment, functions map[string]pineFunction) []int {
	names := map[string]bool{}
	mentionNames(names, expression, functions, nil, map[string]bool{})
	needed := []int{}
	for index := len(assignments) - 1; index >= 0 && len(names) > 0; index-- {
		assignment := assignments[index]
		if !names[assignment.name] {
			continue
		}
		delete(names, assignment.name)
		mentionNames(names, assignment.expression, functions, nil, map[string]bool{})
		needed = append(needed, index)
	}
	slices.Reverse(needed)
	return needed
}

// mentionNames adds the names an expression reads, following calls into the
// script's own functions, whose parameters are not the script's variables. An
// expression that does not tokenize reads none: it cannot be evaluated either.
func mentionNames(names map[string]bool, expression string, functions map[string]pineFunction, params []string, followed map[string]bool) {
	tokens, err := tokenize(expression)
	if err != nil {
		return
	}
	for index, token := range tokens {
		if token.kind != tokenIdentifier || tokens[index+1].kind == tokenEquals || slices.Contains(params, token.text) {
			continue
		}
		names[token.text] = true
		if function, ok := functions[token.text]; ok && !followed[token.text] {
			followed[token.text] = true
			mentionNames(names, function.expression, functions, function.params, followed)
		}
	}
}

// evaluateSecurityWarmupExpression covers the common Pine pattern used by ADR
// scripts:
//
//	request.security(..., "D", ta.sma(high - low, length)[1])
//
// TradingView usually has enough daily history loaded before the visible chart
// starts, so the shifted SMA is already warmed up. Our runtime compiles against
// the candles sent by the frontend. On small chart windows, that daily context
// can be shorter than the SMA length and the strict SMA would stay `na`, which
// hides every downstream object. For this specific higher-timeframe bootstrap we
// compute the same lagged average with the completed daily buckets available in
// the request, then use it only to fill missing strict-SMA values.
func evaluateSecurityWarmupExpression(expression string, context *evalContext) (pineValue, bool, error) {
	baseExpression, offset, ok := trailingHistoryReference(expression)
	if !ok || offset != 1 {
		return pineValue{}, false, nil
	}
	body, ok := exactCallBody(baseExpression, "ta.sma")
	if !ok {
		body, ok = exactCallBody(baseExpression, "sma")
	}
	if !ok {
		return pineValue{}, false, nil
	}

	args := parseCallArguments(body)
	sourceExpression := rawArg(args, "source", 0)
	lengthExpression := rawArg(args, "length", 1)
	if sourceExpression == "" || lengthExpression == "" {
		return pineValue{}, false, nil
	}

	sourceValue, err := evaluateExpression(sourceExpression, context)
	if err != nil {
		return pineValue{}, true, err
	}
	lengthValue, err := evaluateExpression(lengthExpression, context)
	if err != nil {
		return pineValue{}, true, err
	}

	values := toSeries(sourceValue, len(context.candles))
	length := period(lengthValue)
	out := make([]float64, len(values))
	for i := range out {
		out[i] = math.NaN()
		start := i - length
		if start < 0 {
			start = 0
		}
		if start >= i {
			continue
		}
		sum := float64(0)
		count := 0
		for j := start; j < i; j++ {
			if usable(values[j]) {
				sum += values[j]
				count++
			}
		}
		if count > 0 {
			out[i] = sum / float64(count)
		}
	}
	return seriesValue(out), true, nil
}

func trailingHistoryReference(expression string) (string, int, bool) {
	trimmed := strings.TrimSpace(expression)
	if !strings.HasSuffix(trimmed, "]") {
		return "", 0, false
	}
	open := strings.LastIndex(trimmed, "[")
	if open < 0 {
		return "", 0, false
	}
	rawOffset := strings.TrimSpace(trimmed[open+1 : len(trimmed)-1])
	offsetValue, ok := parseNumberLiteral(rawOffset)
	if !ok {
		return "", 0, false
	}
	return strings.TrimSpace(trimmed[:open]), int(math.Max(0, math.Round(offsetValue))), true
}

func exactCallBody(expression string, name string) (string, bool) {
	trimmed := strings.TrimSpace(expression)
	bodies := findCallBodies(trimmed, name)
	if len(bodies) == 0 || trimmed != name+"("+bodies[0]+")" {
		return "", false
	}
	return bodies[0], true
}

func fillMissingSecurityValue(primary pineValue, fallback pineValue, length int) pineValue {
	if primary.kind != kindNumber && primary.kind != kindSeries {
		return primary
	}
	values := toSeries(primary, length)
	fallbackValues := toSeries(fallback, length)
	out := make([]float64, length)
	for i := range out {
		point := getAt(seriesValue(values), i, length)
		if !usable(point) && i < len(fallbackValues) {
			point = fallbackValues[i]
		}
		out[i] = point
	}
	return seriesValue(out)
}

func aggregateCandlesForTimeframe(candles []Candle, timeframeName string, calendar tradingCalendar, history securityHistorySource) ([]Candle, []int, error) {
	if len(candles) == 0 {
		return nil, nil, nil
	}
	seconds, valid := timeframeSeconds(timeframeName)
	if !valid {
		return nil, nil, fmt.Errorf("unsupported request.security() timeframe %q", timeframeName)
	}
	chartSeconds := statefulCandleInterval(candles)
	if seconds == 0 || seconds == chartSeconds {
		return candles, sequenceBuckets(len(candles)), nil
	}
	if seconds < chartSeconds {
		return nil, nil, fmt.Errorf("lower-timeframe request.security() is unsupported")
	}
	period, _ := parseTimeframePeriod(timeframeName)
	starts := calendar.periodStarts(candles, period)
	buckets, err := aggregateRuntimeCandles(candles, period, starts)
	if err != nil {
		return nil, nil, err
	}
	buckets, _ = history.withHistory(buckets, period, calendar)
	bucketIndex := make(map[int64]int, len(buckets))
	for index, candle := range buckets {
		bucketIndex[candle.Time] = index
	}
	originalToBucket := make([]int, len(candles))
	for index, start := range starts {
		mapped, exists := bucketIndex[start]
		if !exists {
			return nil, nil, fmt.Errorf("request.security() timeframe mapping failed")
		}
		originalToBucket[index] = mapped
	}
	return buckets, originalToBucket, nil
}

func expandSecurityValue(value pineValue, originalToBucket []int, originalLength int, bucketLength int) pineValue {
	if value.kind == kindColor || value.kind == kindColorSeries {
		colors := toColorSeries(value, bucketLength)
		out := make([]string, originalLength)
		for i, bucket := range originalToBucket {
			visibleBucket := securityVisibleBucket(originalToBucket, i, bucket)
			if visibleBucket >= 0 && visibleBucket < len(colors) {
				out[i] = colors[visibleBucket]
			}
		}
		return colorSeriesValue(out)
	}
	values := toSeries(value, bucketLength)
	out := make([]float64, originalLength)
	for i, bucket := range originalToBucket {
		visibleBucket := securityVisibleBucket(originalToBucket, i, bucket)
		if visibleBucket >= 0 && visibleBucket < len(values) {
			out[i] = values[visibleBucket]
		} else {
			out[i] = math.NaN()
		}
	}
	return seriesValue(out)
}

// securityVisibleBucket implements higher-timeframe lookahead_off mapping with
// gaps_off. Until the final chart bar in a bucket, only the previous completed
// bucket is visible. The last supplied candle is treated as the current chart
// snapshot, so its partially aggregated bucket may be exposed there; it still
// contains no data later than that candle. This prevents an early intraday bar
// from observing the end-of-day high/close assembled from future chart bars.
func securityVisibleBucket(originalToBucket []int, index int, bucket int) int {
	if bucket < 0 {
		return -1
	}
	isFinalSubbar := index == len(originalToBucket)-1 || originalToBucket[index+1] != bucket
	if !isFinalSubbar {
		return bucket - 1
	}
	return bucket
}

// timeframeOpenTimeSeries is Pine's time(timeframe): the open time of the
// `timeframe` bar each chart bar belongs to, on the symbol's trading calendar.
func timeframeOpenTimeSeries(candles []Candle, timeframeName string, calendar tradingCalendar) []float64 {
	out := make([]float64, len(candles))
	period, valid := parseTimeframePeriod(timeframeName)
	if !valid || (period.seconds <= 0 && period.unit == 0) {
		for i, candle := range candles {
			out[i] = pineMillis(candle.Time)
		}
		return out
	}
	for i, start := range calendar.periodStarts(candles, period) {
		out[i] = pineMillis(start)
	}
	return out
}

func sequenceBuckets(length int) []int {
	out := make([]int, length)
	for i := range out {
		out[i] = i
	}
	return out
}

func fillNaN(length int) []float64 {
	out := make([]float64, length)
	for i := range out {
		out[i] = math.NaN()
	}
	return out
}
