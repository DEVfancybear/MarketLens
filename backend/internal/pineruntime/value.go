package pineruntime

import (
	"fmt"
	"math"
	"strings"
	"time"
)

type pineKind int

const (
	kindNumber pineKind = iota
	kindSeries
	kindColor
	kindColorSeries
	kindString
	kindBool
	// kindStringSeries is a string per bar (texts), e.g. str.tostring(close).
	kindStringSeries
)

type pineValue struct {
	kind    pineKind
	number  float64
	series  []float64
	color   string
	colors  []string
	text    string
	texts   []string
	boolean bool
}

type evalContext struct {
	// Only the private context of a single object rendering pass sets this.
	objectValues   map[string]pineValue
	candles        []Candle
	variables      map[string]pineValue
	functions      map[string]pineFunction
	inputOverrides map[string]InputValue
	assignments    []pineAssignment
	symbol         pineSymbolInfo
	// timeframe names the timeframe of candles, "" when only they tell it.
	timeframe string
	version   int
	// failed holds why a variable of withSecurityValues has no value. That is
	// an error only where the value is used.
	failed map[string]error
	// timeframes keeps the script's state on other timeframes while the
	// assignments run (securityTimeframe). Only a context whose variables all
	// come from its assignments sets it.
	timeframes map[string]*securityTimeframe
}

// onCandles is a context without variables that runs the same script on other
// candles.
func (context *evalContext) onCandles(candles []Candle) *evalContext {
	return &evalContext{
		candles:        candles,
		variables:      map[string]pineValue{},
		functions:      context.functions,
		inputOverrides: context.inputOverrides,
		symbol:         context.symbol,
		timeframe:      context.timeframe,
		version:        context.version,
	}
}

func (context *evalContext) timeframePeriod() string {
	return pineTimeframePeriod(context.timeframe, context.candles, context.version)
}

type pineSymbolInfo struct {
	tickerID string
	kind     string
	mintick  float64
	timezone string
	session  string
	// weekStart is the first weekday of a trading week (see tradingCalendar).
	weekStart string
	// history loads older request.security bars (see SecurityHistory).
	history securityHistorySource
}

func (s pineSymbolInfo) tradingCalendar() tradingCalendar {
	return newTradingCalendar(s.timezone, s.session, s.weekStart)
}

type pineAssignment struct {
	name       string
	expression string
}

type pineFunction struct {
	// usesSecurity: its value comes from a request.security call, its own or
	// that of a function it calls.
	usesSecurity bool
	params     []string
	expression string
}

type callArg struct {
	name  string
	value pineValue
}

func numberValue(value float64) pineValue { return pineValue{kind: kindNumber, number: value} }
func boolValue(value bool) pineValue      { return pineValue{kind: kindBool, boolean: value} }
func stringValue(value string) pineValue  { return pineValue{kind: kindString, text: value} }

// isTextValue reports a string or a per-bar string series.
func isTextValue(value pineValue) bool {
	return value.kind == kindString || value.kind == kindStringSeries
}

// textSeriesValue builds a per-bar string from text(index); in a one-bar
// (scalar) context it stays a plain string.
func textSeriesValue(length int, text func(index int) string) pineValue {
	if length <= 1 {
		return stringValue(text(length - 1))
	}
	out := make([]string, length)
	for index := range out {
		out[index] = text(index)
	}
	return pineValue{kind: kindStringSeries, texts: out}
}
func colorValue(value string) pineValue      { return pineValue{kind: kindColor, color: value} }
func seriesValue(values []float64) pineValue { return pineValue{kind: kindSeries, series: values} }
func colorSeriesValue(values []string) pineValue {
	return pineValue{kind: kindColorSeries, colors: values}
}

func naNumber() pineValue { return numberValue(math.NaN()) }

func usable(value float64) bool {
	return !math.IsNaN(value) && !math.IsInf(value, 0)
}

func getAt(value pineValue, index int, length int) float64 {
	switch value.kind {
	case kindNumber:
		return value.number
	case kindSeries:
		if index >= 0 && index < len(value.series) {
			return value.series[index]
		}
	case kindBool:
		if value.boolean {
			return 1
		}
		return 0
	}
	return math.NaN()
}

func colorAt(value pineValue, index int) string {
	switch value.kind {
	case kindColor:
		return value.color
	case kindColorSeries:
		if index >= 0 && index < len(value.colors) {
			return value.colors[index]
		}
	}
	return ""
}

func toSeries(value pineValue, length int) []float64 {
	switch value.kind {
	case kindSeries:
		return value.series
	case kindNumber:
		out := make([]float64, length)
		for i := range out {
			out[i] = value.number
		}
		return out
	case kindBool:
		out := make([]float64, length)
		fill := float64(0)
		if value.boolean {
			fill = 1
		}
		for i := range out {
			out[i] = fill
		}
		return out
	default:
		out := make([]float64, length)
		for i := range out {
			out[i] = math.NaN()
		}
		return out
	}
}

func toColorSeries(value pineValue, length int) []string {
	switch value.kind {
	case kindColorSeries:
		return value.colors
	case kindColor:
		out := make([]string, length)
		for i := range out {
			out[i] = value.color
		}
		return out
	default:
		return make([]string, length)
	}
}

func truthyAt(value pineValue, index int, length int) bool {
	switch value.kind {
	case kindBool:
		return value.boolean
	case kindNumber:
		return usable(value.number) && value.number != 0
	case kindSeries:
		point := getAt(value, index, length)
		return usable(point) && point != 0
	case kindColor, kindColorSeries:
		return colorAt(value, index) != ""
	}
	return false
}

func valueVaries(value pineValue) bool {
	return value.kind == kindSeries || value.kind == kindColorSeries || value.kind == kindStringSeries
}

func stringAt(value pineValue, index int, length int) string {
	switch value.kind {
	case kindString:
		return value.text
	case kindStringSeries:
		if index >= 0 && index < len(value.texts) {
			return value.texts[index]
		}
		return ""
	case kindColor:
		return value.color
	case kindBool:
		if value.boolean {
			return "true"
		}
		return "false"
	default:
		point := getAt(value, index, length)
		if usable(point) {
			return fmt.Sprintf("%g", point)
		}
		return ""
	}
}

func chooseValue(condition, whenTrue, whenFalse pineValue, length int) pineValue {
	// Object metadata is evaluated in a one-bar scalar context. A built-in such
	// as `close` is still represented as a one-element series there, but its
	// ternary result is scalar and may legitimately be a string.
	if length <= 1 {
		if truthyAt(condition, 0, length) {
			return whenTrue
		}
		return whenFalse
	}
	if !valueVaries(condition) {
		if truthyAt(condition, 0, length) {
			return whenTrue
		}
		return whenFalse
	}
	if isTextValue(whenTrue) || isTextValue(whenFalse) {
		return textSeriesValue(length, func(i int) string {
			if truthyAt(condition, i, length) {
				return stringAt(whenTrue, i, length)
			}
			return stringAt(whenFalse, i, length)
		})
	}
	if whenTrue.kind == kindColor || whenTrue.kind == kindColorSeries || whenFalse.kind == kindColor || whenFalse.kind == kindColorSeries {
		out := make([]string, length)
		for i := range out {
			if truthyAt(condition, i, length) {
				out[i] = colorAt(whenTrue, i)
			} else {
				out[i] = colorAt(whenFalse, i)
			}
		}
		return colorSeriesValue(out)
	}
	out := make([]float64, length)
	for i := range out {
		if truthyAt(condition, i, length) {
			out[i] = getAt(whenTrue, i, length)
		} else {
			out[i] = getAt(whenFalse, i, length)
		}
	}
	return seriesValue(out)
}

func shiftValue(value pineValue, offset int, length int) pineValue {
	if value.kind == kindStringSeries {
		return textSeriesValue(length, func(i int) string { return stringAt(value, i-offset, length) })
	}
	if value.kind == kindColor || value.kind == kindColorSeries {
		colors := toColorSeries(value, length)
		out := make([]string, length)
		for i := range out {
			j := i - offset
			if j >= 0 && j < len(colors) {
				out[i] = colors[j]
			}
		}
		return colorSeriesValue(out)
	}
	values := toSeries(value, length)
	out := make([]float64, length)
	for i := range out {
		j := i - offset
		if j >= 0 && j < len(values) {
			out[i] = values[j]
		} else {
			out[i] = math.NaN()
		}
	}
	return seriesValue(out)
}

func combineValues(left, right pineValue, op string, length int) pineValue {
	if op == "+" && (isTextValue(left) || isTextValue(right)) {
		if !valueVaries(left) && !valueVaries(right) {
			return stringValue(stringAt(left, length-1, length) + stringAt(right, length-1, length))
		}
		return textSeriesValue(length, func(i int) string { return stringAt(left, i, length) + stringAt(right, i, length) })
	}
	if left.kind == kindNumber && right.kind == kindNumber {
		return numberValue(applyOperator(left.number, right.number, op))
	}
	out := make([]float64, length)
	for i := range out {
		a, b := getAt(left, i, length), getAt(right, i, length)
		if usable(a) && usable(b) {
			out[i] = applyOperator(a, b, op)
		} else {
			out[i] = math.NaN()
		}
	}
	return seriesValue(out)
}

func applyOperator(a, b float64, op string) float64 {
	switch op {
	case "+":
		return a + b
	case "-":
		return a - b
	case "*":
		return a * b
	case "/":
		if b == 0 {
			return math.NaN()
		}
		return a / b
	case "%":
		return pineModulo(a, b)
	default:
		return math.NaN()
	}
}

func compareValues(left, right pineValue, op string, length int) pineValue {
	compare := func(a, b float64) bool {
		switch op {
		case ">":
			return a > b
		case ">=":
			return a >= b
		case "<":
			return a < b
		case "<=":
			return a <= b
		case "==":
			return a == b
		case "!=":
			return a != b
		default:
			return false
		}
	}
	if (isTextValue(left) || isTextValue(right)) && (op == "==" || op == "!=") {
		equalAt := func(i int) bool { return (stringAt(left, i, length) == stringAt(right, i, length)) == (op == "==") }
		if !valueVaries(left) && !valueVaries(right) {
			return boolValue(equalAt(length - 1))
		}
		out := make([]float64, length)
		for i := range out {
			if equalAt(i) {
				out[i] = 1
			}
		}
		return seriesValue(out)
	}
	if left.kind == kindNumber && right.kind == kindNumber {
		return boolValue(compare(left.number, right.number))
	}
	out := make([]float64, length)
	for i := range out {
		a, b := getAt(left, i, length), getAt(right, i, length)
		if usable(a) && usable(b) && compare(a, b) {
			out[i] = 1
		} else {
			out[i] = 0
		}
	}
	return seriesValue(out)
}

func logicalValues(left, right pineValue, op string, length int) pineValue {
	if !valueVaries(left) && !valueVaries(right) {
		if op == "and" {
			return boolValue(truthyAt(left, 0, length) && truthyAt(right, 0, length))
		}
		return boolValue(truthyAt(left, 0, length) || truthyAt(right, 0, length))
	}
	out := make([]float64, length)
	for i := range out {
		ok := false
		if op == "and" {
			ok = truthyAt(left, i, length) && truthyAt(right, i, length)
		} else {
			ok = truthyAt(left, i, length) || truthyAt(right, i, length)
		}
		if ok {
			out[i] = 1
		}
	}
	return seriesValue(out)
}

func logicalNotValue(value pineValue, length int) pineValue {
	if !valueVaries(value) {
		return boolValue(!truthyAt(value, 0, length))
	}
	out := make([]float64, length)
	for i := range out {
		if !truthyAt(value, i, length) {
			out[i] = 1
		}
	}
	return seriesValue(out)
}

func negateValue(value pineValue, length int) pineValue {
	if value.kind == kindNumber {
		return numberValue(-value.number)
	}
	values := toSeries(value, length)
	out := make([]float64, length)
	for i, point := range values {
		if usable(point) {
			out[i] = -point
		} else {
			out[i] = math.NaN()
		}
	}
	return seriesValue(out)
}

func sourceSeries(candles []Candle, field string) pineValue {
	values := make([]float64, len(candles))
	for i, candle := range candles {
		switch field {
		case "open":
			values[i] = candle.Open
		case "high":
			values[i] = candle.High
		case "low":
			values[i] = candle.Low
		case "close":
			values[i] = candle.Close
		case "volume":
			values[i] = candle.Volume
		case "time":
			values[i] = float64(candle.Time)
		}
	}
	return seriesValue(values)
}

func pairAverage(candles []Candle, fields ...string) pineValue {
	values := make([]float64, len(candles))
	for i, candle := range candles {
		sum := float64(0)
		for _, field := range fields {
			switch field {
			case "open":
				sum += candle.Open
			case "high":
				sum += candle.High
			case "low":
				sum += candle.Low
			case "close":
				sum += candle.Close
			}
		}
		values[i] = sum / float64(len(fields))
	}
	return seriesValue(values)
}

// pineTimeframePeriod is timeframe.period. Minutes have no unit ("60", Pine
// knows no "1H"); days, weeks and months always have a multiplier in version 6
// ("1D"), and only above one before it ("D"). Without a timeframe name the
// bars tell it.
func pineTimeframePeriod(timeframe string, candles []Candle, version int) string {
	period, ok := parseTimeframePeriod(timeframe)
	if !ok || period.seconds <= 0 {
		if len(candles) < 2 {
			return ""
		}
		// A day is an hour shorter when summer time starts, a month has 28 days or more.
		const day = 86400
		period.seconds = statefulCandleInterval(candles)
		switch {
		case period.seconds >= 28*day:
			period.unit, period.amount = 'M', (period.seconds+2*day)/(30*day)
		case period.seconds >= 7*day-3600:
			period.unit, period.amount = 'W', (period.seconds+3600)/(7*day)
		case period.seconds >= day-3600:
			period.unit, period.amount = 'D', (period.seconds+3600)/day
		}
	}
	switch {
	case period.unit != 0 && period.amount == 1 && version < 6:
		return string(period.unit)
	case period.unit != 0:
		return fmt.Sprintf("%d%c", period.amount, period.unit)
	case period.seconds%60 != 0:
		return fmt.Sprintf("%dS", period.seconds)
	default:
		return fmt.Sprint(period.seconds / 60)
	}
}

func formatPineDate(seconds float64, timezone string) string {
	if !usable(seconds) {
		return ""
	}
	location := time.UTC
	if strings.TrimSpace(timezone) != "" {
		if loaded, err := time.LoadLocation(strings.TrimSpace(timezone)); err == nil {
			location = loaded
		}
	}
	return time.Unix(int64(seconds), 0).In(location).Format("2006-01-02")
}
