package pineruntime

import (
	"errors"
	"fmt"
	"math"
	"math/rand/v2"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
)

// Pine's functions that are neither ta.*, a collection nor an output.

func ignoredCall(params string) pineBuiltin {
	return pineBuiltin{params: []string{params}, run: func(pineArguments) statefulValue { return statefulNA() }}
}

// castCall converts its argument to a type; na stays na.
func castCall(convert func(statefulValue) statefulValue) pineBuiltin {
	return pineBuiltin{params: []string{"x"}, run: func(args pineArguments) statefulValue {
		value := args.value(0)
		if statefulIsNA(value) {
			return statefulNA()
		}
		return convert(value)
	}}
}

func sameValue(value statefulValue) statefulValue { return value }

var coreBuiltins = map[string]pineBuiltin{
	"na": {params: []string{"x?"}, boolean: true, run: func(args pineArguments) statefulValue {
		return statefulBool(statefulIsNA(args.value(0)))
	}},
	"nz": {params: []string{"source replacement?"}, run: func(args pineArguments) statefulValue {
		value := args.value(0)
		switch {
		case !statefulIsNA(value):
			return value
		case args.has(1):
			return args.value(1)
		case statefulIsBool(args.exprs[0]):
			return statefulBool(false)
		}
		return statefulNumber(0)
	}},
	"fixnan": {params: []string{"source"}, run: func(args pineArguments) statefulValue {
		value := args.value(0)
		last := callState[barState[statefulValue]](args).at(args.vm.bar)
		if !statefulIsNA(value) {
			*last = value
		}
		if statefulIsNA(*last) {
			return statefulNA()
		}
		return *last
	}},
	"int":   castCall(func(v statefulValue) statefulValue { return statefulNumberOrNA(math.Trunc(statefulNumeric(v))) }),
	"float": castCall(func(v statefulValue) statefulValue { return statefulNumberOrNA(statefulNumeric(v)) }),
	"bool": {params: []string{"x"}, boolean: true, run: func(args pineArguments) statefulValue {
		return statefulBool(statefulTruthy(args.value(0)))
	}},
	"string": castCall(func(v statefulValue) statefulValue { return statefulString(statefulValueText(v, "")) }),
	// Before Pine v4 color(x, transp) was color.new().
	"color": {params: []string{"x transp?"}, run: func(args pineArguments) statefulValue {
		return args.faded(statefulColorCast(args.value(0)), 1)
	}},
	"box":      castCall(sameValue),
	"line":     castCall(sameValue),
	"label":    castCall(sameValue),
	"linefill": castCall(sameValue),
	"polyline": castCall(sameValue),
	"table":    castCall(sameValue),
	"iff": {params: []string{"condition then _else"}, run: func(args pineArguments) statefulValue {
		// Unlike ?: a function evaluates all of its arguments.
		condition, then, other := args.condition(0), args.value(1), args.value(2)
		if condition {
			return then
		}
		return other
	}},

	"runtime.error": {params: []string{"message"}, run: func(args pineArguments) statefulValue {
		args.vm.fail(errors.New(args.text(0, "")))
		return statefulNA()
	}},
	"max_bars_back":  ignoredCall("var num"),
	"log.info":       ignoredCall("message arg..."),
	"log.warning":    ignoredCall("message arg..."),
	"log.error":      ignoredCall("message arg..."),
	"alert":          ignoredCall("message freq?"),
	"alertcondition": ignoredCall("condition title? message?"),
	"library":        ignoredCall("title overlay? dynamic_requests?"),
}

// mathCall is a function of numbers that is na when one of them is.
func mathCall(params string, operation func(values []float64) float64) pineBuiltin {
	return pineBuiltin{params: []string{params}, run: func(args pineArguments) statefulValue {
		var buffer [4]float64
		values := buffer[:0]
		for index := range args.exprs {
			if !args.has(index) {
				continue
			}
			value := args.number(index)
			if !statefulUsable(value) {
				return statefulNA()
			}
			values = append(values, value)
		}
		if len(values) == 0 {
			return statefulNA()
		}
		return statefulNumberOrNA(operation(values))
	}}
}

var mathBuiltins = map[string]pineBuiltin{
	"math.min":       mathCall("number...", minOf),
	"math.max":       mathCall("number...", maxOf),
	"math.avg":       mathCall("number...", meanOf),
	"math.abs":       mathCall("number", func(v []float64) float64 { return math.Abs(v[0]) }),
	"math.todegrees": mathCall("radians", func(v []float64) float64 { return v[0] * 180 / math.Pi }),
	"math.toradians": mathCall("degrees", func(v []float64) float64 { return v[0] * math.Pi / 180 }),
	"math.pow":       mathCall("base exponent", func(v []float64) float64 { return math.Pow(v[0], v[1]) }),
	"math.round": mathCall("number precision?", func(v []float64) float64 {
		if len(v) == 1 {
			return math.Round(v[0])
		}
		return pineRound(v[0], v[1])
	}),
	"math.round_to_mintick": {params: []string{"number"}, run: func(args pineArguments) statefulValue {
		value, tick := args.number(0), args.vm.mintick()
		if !statefulUsable(value) || tick <= 0 {
			return statefulNumberOrNA(value)
		}
		// Halves go up. Rounding the product keeps 0.1+0.2 from 0.30000000000000004.
		digits := float64(mintickPrecision(tick))
		return statefulNumber(pineRound(math.Floor(pineRound(value/tick, 9)+0.5)*tick, digits))
	}},
	"math.random": {params: []string{"min? max? seed?"}, run: func(args pineArguments) statefulValue {
		low, high := args.numberOr(0, 0), args.numberOr(1, 1)
		state := callState[struct{ source *rand.Rand }](args)
		if state.source == nil {
			// Without a seed the numbers still repeat, so that a chart does
			// not change each time it is calculated.
			args.vm.main().randomCalls++
			seed := uint64(args.integer(2, int(args.vm.main().randomCalls)+1<<20))
			state.source = rand.New(rand.NewPCG(seed, 0x9e3779b97f4a7c15))
		}
		if high <= low {
			return statefulNA()
		}
		return statefulNumber(low + state.source.Float64()*(high-low))
	}},
}

func init() {
	parameters := map[string]string{
		"math.sin": "angle", "math.cos": "angle", "math.tan": "angle", "math.asin": "angle", "math.acos": "angle", "math.atan": "angle",
	}
	for name, operation := range pineUnaryMath {
		if _, exists := mathBuiltins[name]; exists || !strings.HasPrefix(name, "math.") {
			continue
		}
		parameter := parameters[name]
		if parameter == "" {
			parameter = "number"
		}
		mathBuiltins[name] = pineBuiltin{params: []string{parameter}, run: func(args pineArguments) statefulValue {
			return statefulNumberOrNA(operation(args.number(0)))
		}}
	}
}

// textOf is str.tostring: collections are written with their elements.
func (vm *statefulVM) textOf(value statefulValue, format string) string {
	if statefulIsNA(value) {
		return "NaN"
	}
	list := func(values []statefulValue) string {
		texts := make([]string, len(values))
		for index, item := range values {
			texts[index] = vm.textOf(item, format)
		}
		return "[" + joinTexts(texts, ", ") + "]"
	}
	switch value.kind {
	case statefulValueArray:
		return list(value.array().values)
	case statefulValueMatrix:
		rows := make([]string, len(value.matrix().rows))
		for index, row := range value.matrix().rows {
			rows[index] = list(row)
		}
		return joinTexts(rows, "\n")
	case statefulValueMap:
		pairs := make([]string, len(value.mapData().entries))
		for index, entry := range value.mapData().entries {
			pairs[index] = vm.textOf(entry.key, "") + ": " + vm.textOf(entry.value, format)
		}
		return "{" + joinTexts(pairs, ", ") + "}"
	}
	return statefulFormattedText(value, format, vm.mintick())
}

// source is a text argument that may be na.
func (args pineArguments) source(index int) (text string, ok bool) {
	value := args.value(index)
	if statefulIsNA(value) {
		return "", false
	}
	return statefulValueText(value, ""), true
}

// textCall is a function from a text to a text, na for na.
func textCall(convert func(string) string) pineBuiltin {
	return pineBuiltin{params: []string{"source"}, run: func(args pineArguments) statefulValue {
		if text, ok := args.source(0); ok {
			return statefulString(convert(text))
		}
		return statefulNA()
	}}
}

func textTest(test func(source, text string) bool) pineBuiltin {
	return pineBuiltin{params: []string{"source str"}, boolean: true, run: func(args pineArguments) statefulValue {
		source, ok := args.source(0)
		text, _ := args.source(1)
		return statefulBool(ok && test(source, text))
	}}
}

var textBuiltins = map[string]pineBuiltin{
	"str.lower":      textCall(strings.ToLower),
	"str.upper":      textCall(strings.ToUpper),
	"str.trim":       textCall(strings.TrimSpace),
	"str.contains":   textTest(strings.Contains),
	"str.startswith": textTest(strings.HasPrefix),
	"str.endswith":   textTest(strings.HasSuffix),
	"str.length": {params: []string{"string"}, run: func(args pineArguments) statefulValue {
		text, _ := args.source(0)
		return statefulNumber(float64(len([]rune(text))))
	}},
	"str.tostring": {params: []string{"value format?"}, run: func(args pineArguments) statefulValue {
		return statefulString(args.vm.textOf(args.value(0), args.text(1, "")))
	}},
	"str.tonumber": {params: []string{"string"}, run: func(args pineArguments) statefulValue {
		text, _ := args.source(0)
		number, err := strconv.ParseFloat(strings.TrimSpace(text), 64)
		if err != nil {
			return statefulNA()
		}
		return statefulNumberOrNA(number)
	}},
	"str.pos": {params: []string{"source str"}, run: func(args pineArguments) statefulValue {
		source, okSource := args.source(0)
		text, okText := args.source(1)
		at := strings.Index(source, text)
		if !okSource || !okText || at < 0 {
			return statefulNA()
		}
		return statefulNumber(float64(len([]rune(source[:at]))))
	}},
	"str.repeat": {params: []string{"source repeat separator?"}, run: func(args pineArguments) statefulValue {
		source, ok := args.source(0)
		count, separator := args.integer(1, 0), args.text(2, "")
		if !ok {
			return statefulNA()
		}
		if count*(len(source)+len(separator)) > maxPineText {
			return args.fail("str.repeat() makes a string longer than %d characters", maxPineText)
		}
		return statefulString(strings.Join(slices.Repeat([]string{source}, max(0, count)), separator))
	}},
	"str.replace": {params: []string{"source target replacement occurrence?"}, run: func(args pineArguments) statefulValue {
		source, ok := args.source(0)
		target, replacement, occurrence := args.text(1, ""), args.text(2, ""), args.integer(3, 0)
		if !ok {
			return statefulNA()
		}
		for at := 0; target != ""; occurrence-- {
			found := strings.Index(source[at:], target)
			if found < 0 {
				break
			}
			if at += found; occurrence == 0 {
				return statefulString(source[:at] + replacement + source[at+len(target):])
			}
			at += len(target)
		}
		return statefulString(source)
	}},
	"str.replace_all": {params: []string{"source target replacement"}, run: func(args pineArguments) statefulValue {
		source, ok := args.source(0)
		target, replacement := args.text(1, ""), args.text(2, "")
		if !ok {
			return statefulNA()
		}
		if len(source)+strings.Count(source, target)*(len(replacement)-len(target)) > maxPineText {
			args.vm.fail(errTextLength)
			return statefulNA()
		}
		return statefulString(strings.ReplaceAll(source, target, replacement))
	}},
	"str.split": {params: []string{"string separator"}, run: func(args pineArguments) statefulValue {
		source, _ := args.source(0)
		separator := args.text(1, "")
		var values []statefulValue
		for _, part := range strings.Split(source, separator) {
			values = append(values, statefulString(part))
		}
		return statefulArrayOf("string", values)
	}},
	"str.substring": {params: []string{"source begin_pos end_pos?"}, run: func(args pineArguments) statefulValue {
		source, ok := args.source(0)
		runes := []rune(source)
		begin, end := args.integer(1, 0), args.integer(2, len(runes))
		if !ok {
			return statefulNA()
		}
		if begin < 0 || begin > end || end > len(runes) {
			return args.fail("substring indexes [%d,%d] out of bounds", begin, end)
		}
		return statefulString(string(runes[begin:end]))
	}},
	"str.match": {params: []string{"source regex"}, run: func(args pineArguments) statefulValue {
		source, _ := args.source(0)
		pattern := callState[pinePattern](args)
		expression, err := pattern.compile(args.text(1, ""))
		if err != nil {
			return args.fail("str.match(): %w", err)
		}
		return statefulString(expression.FindString(source))
	}},
	"str.format": {params: []string{"formatString arg..."}, run: func(args pineArguments) statefulValue {
		template := args.text(0, "")
		values := make([]pineFormatArgument, 0, len(args.exprs)-1)
		for index := 1; index < len(args.exprs); index++ {
			if !args.has(index) {
				continue
			}
			value := args.value(index)
			values = append(values, pineFormatArgument{
				isNumber: value.kind == statefulValueNumber || value.kind == statefulValueNA,
				number:   statefulNumeric(value),
				text:     args.vm.textOf(value, ""),
			})
		}
		return statefulString(formatPineMessage(template, values))
	}},
	"str.format_time": {params: []string{"time format? timezone?"}, run: func(args pineArguments) statefulValue {
		at, pattern := args.number(0), args.text(1, pineTimePattern)
		location, ok := args.location(2)
		if !ok {
			return statefulNA()
		}
		return statefulString(formatPineTime(at, pattern, location))
	}},
}

// pinePattern is a regular expression that is compiled when it changes.
type pinePattern struct {
	source     string
	expression *regexp.Regexp
}

func (p *pinePattern) compile(source string) (*regexp.Regexp, error) {
	if p.expression == nil || p.source != source {
		expression, err := regexp.Compile(source)
		if err != nil {
			return nil, err
		}
		p.source, p.expression = source, expression
	}
	return p.expression, nil
}

const pineTimePattern = "yyyy-MM-dd'T'HH:mm:ssZ"

// location is a time zone argument, the exchange's when absent.
func (args pineArguments) location(index int) (*time.Location, bool) {
	return args.zone(args.value(index))
}

// zone is the time zone a value names, the exchange's for na and "".
func (args pineArguments) zone(value statefulValue) (*time.Location, bool) {
	name := statefulValueText(value, "")
	if statefulIsNA(value) || name == "" {
		return args.vm.tradingCalendar().loc(), true
	}
	location, ok := pineLocation(name)
	if !ok {
		args.fail("%s(): unknown time zone %q", args.call.name, name)
	}
	return location, ok
}

var colorBuiltins = map[string]pineBuiltin{
	"color.new": {params: []string{"color transp"}, run: func(args pineArguments) statefulValue {
		return args.faded(args.value(0), 1)
	}},
	"color.rgb": {params: []string{"red green blue transp?"}, run: func(args pineArguments) statefulValue {
		return colorOrNA(pineRGBColor(args.number(0), args.number(1), args.number(2), args.numberOr(3, 0)))
	}},
	"color.from_gradient": {params: []string{"value bottom_value top_value bottom_color top_color"}, run: func(args pineArguments) statefulValue {
		value, bottom, top := args.number(0), args.number(1), args.number(2)
		from, okFrom := parsePineRGBA(statefulColorText(args.value(3)))
		to, okTo := parsePineRGBA(statefulColorText(args.value(4)))
		if !okFrom || !okTo || !usable(value) || !usable(bottom) || !usable(top) {
			return statefulNA()
		}
		share := 0.0
		if top != bottom {
			share = math.Max(0, math.Min(1, (value-bottom)/(top-bottom)))
		} else if value > top {
			share = 1
		}
		for index := range from {
			from[index] += (to[index] - from[index]) * share
		}
		return colorOrNA(pineRGBColor(from[0], from[1], from[2], from[3]))
	}},
	"color.r": colorPart(0),
	"color.g": colorPart(1),
	"color.b": colorPart(2),
	"color.t": colorPart(3),
}

func colorOrNA(color string) statefulValue {
	if color == "" {
		return statefulNA()
	}
	return statefulColor(color)
}

func colorPart(part int) pineBuiltin {
	return pineBuiltin{params: []string{"color"}, run: func(args pineArguments) statefulValue {
		color, ok := parsePineRGBA(statefulColorText(args.value(0)))
		if !ok {
			return statefulNA()
		}
		return statefulNumber(math.Round(color[part]))
	}}
}

// inputCall is an input.* function: the user's value for the variable it is
// assigned to, else the default. read turns what the user set into a value of
// the input's type.
func inputCall(read func(args pineArguments, raw InputValue) statefulValue) pineBuiltin {
	return pineBuiltin{
		params: []string{"defval title? minval? maxval? step? options? tooltip? inline? group? confirm? display? active?"},
		run: func(args pineArguments) statefulValue {
			if raw, ok := args.vm.request.InputOverrides[args.vm.assigningName]; ok {
				return read(args, raw)
			}
			return args.value(0)
		},
	}
}

func inputText(_ pineArguments, raw InputValue) statefulValue { return statefulString(fmt.Sprint(raw)) }

func inputNumber(_ pineArguments, raw InputValue) statefulValue {
	return statefulNumber(inputValueAsFloat(raw))
}

var inputBuiltins = map[string]pineBuiltin{
	"input": inputCall(func(args pineArguments, raw InputValue) statefulValue {
		// The type of input() is that of its default. A price series is a source.
		if name, ok := raw.(string); ok && !args.literal(0) {
			if source := pineVariables[strings.ToLower(strings.TrimSpace(name))]; source != nil {
				return source(args.vm, args.vm.bar)
			}
		}
		return statefulInputOverride(raw, args.value(0))
	}),
	"input.int":       inputCall(inputNumber),
	"input.float":     inputCall(inputNumber),
	"input.price":     inputCall(inputNumber),
	"input.string":    inputCall(inputText),
	"input.symbol":    inputCall(inputText),
	"input.session":   inputCall(inputText),
	"input.timeframe": inputCall(inputText),
	"input.text_area": inputCall(inputText),
	"input.time": inputCall(func(args pineArguments, raw InputValue) statefulValue {
		if text, ok := raw.(string); ok {
			if at, ok := parsePineDate(text, args.vm.tradingCalendar().loc()); ok {
				return statefulNumber(at)
			}
		}
		return inputNumber(args, raw)
	}),
	"input.color": inputCall(func(_ pineArguments, raw InputValue) statefulValue {
		return statefulColor(fmt.Sprint(raw))
	}),
	"input.bool": inputCall(func(_ pineArguments, raw InputValue) statefulValue {
		return statefulInputOverride(raw, statefulBool(false))
	}),
	"input.source": inputCall(func(args pineArguments, raw InputValue) statefulValue {
		source := pineVariables[strings.ToLower(strings.TrimSpace(fmt.Sprint(raw)))]
		if source == nil {
			return args.fail("unsupported input.source override %q", raw)
		}
		return source(args.vm, args.vm.bar)
	}),
	"input.enum": inputCall(func(args pineArguments, raw InputValue) statefulValue {
		declared, name := args.value(0), fmt.Sprint(raw)
		if declared.kind == statefulValueEnum {
			for _, member := range declared.enum().enum.members {
				if member.title == name || member.name == name {
					return statefulEnumValue(member)
				}
			}
		}
		return declared
	}),
}

func (args pineArguments) literal(index int) bool {
	_, literal := args.exprs[index].(*statefulLiteralExpr)
	return literal
}

// input() is type-inferred in Pine: its return type is the type of defval.
// Preserve that contract for overrides instead of inferring from JSON text
// formatting (where false would otherwise become the truthy string "false").
func statefulInputOverride(raw InputValue, declared statefulValue) statefulValue {
	switch declared.kind {
	case statefulValueBool:
		if value, ok := raw.(bool); ok {
			return statefulBool(value)
		}
		parsed, err := strconv.ParseBool(strings.TrimSpace(fmt.Sprint(raw)))
		return statefulBool(err == nil && parsed)
	case statefulValueNumber:
		return statefulNumber(inputValueAsFloat(raw))
	case statefulValueColor:
		return statefulColor(fmt.Sprint(raw))
	case statefulValueString:
		return statefulString(fmt.Sprint(raw))
	default:
		switch value := raw.(type) {
		case bool:
			return statefulBool(value)
		case string:
			return statefulString(value)
		default:
			if number, ok := runtimeNumericValue(raw); ok {
				return statefulNumber(number)
			}
			return statefulString(fmt.Sprint(raw))
		}
	}
}

// period is a timeframe argument, the chart's when it is absent or empty.
func (args pineArguments) period(index int) (timeframePeriod, bool) {
	name := args.text(index, "")
	if name == "" {
		return args.vm.chartPeriod(), true
	}
	period, ok := parseTimeframePeriod(name)
	if !ok || period.seconds <= 0 {
		args.fail("%s(): invalid timeframe %q", args.call.name, name)
		return period, false
	}
	return period, true
}

// timeCall is time() or time_close(). The time zone can be left out, so that a
// number in its place is already bars_back.
func timeCall(closing bool) pineBuiltin {
	return pineBuiltin{
		params: []string{"timeframe session? timezone? bars_back? timeframe_bars_back?"},
		run: func(args pineArguments) statefulValue {
			vm := args.vm
			period, ok := args.period(0)
			if !ok {
				return statefulNA()
			}
			location, back, periodsBack := vm.tradingCalendar().loc(), args.integer(3, 0), args.integer(4, 0)
			if zone := args.value(2); zone.kind == statefulValueNumber {
				back, periodsBack = int(zone.number), back
			} else if location, ok = args.zone(zone); !ok {
				return statefulNA()
			}
			at, exists := vm.barTime(vm.bar - back)
			if !exists {
				return statefulNA()
			}
			if text := args.text(1, ""); text != "" {
				state := callState[struct {
					text    string
					session pineSession
				}](args)
				if state.text != text {
					if state.session, ok = parsePineSession(text); !ok {
						return args.fail("%s(): invalid session %q", args.call.name, text)
					}
					state.text = text
				}
				if !state.session.contains(pineTime(pineMillis(at), location)) {
					return statefulNA()
				}
			}
			calendar := vm.tradingCalendar()
			start := at
			if back == 0 {
				start = vm.periodStarts(period)[vm.bar]
			} else {
				start = calendar.periodStart(at, period)
			}
			for ; periodsBack > 0; periodsBack-- {
				start = calendar.periodStart(start-1, period)
			}
			for ; periodsBack < 0; periodsBack++ {
				start = calendar.periodEnd(start, period)
			}
			if closing {
				return statefulNumber(pineMillis(calendar.periodEnd(start, period)))
			}
			return statefulNumber(pineMillis(start))
		},
	}
}

// barTime is when a bar opens. Bars after the last one follow at the chart's
// interval.
func (vm *statefulVM) barTime(bar int) (int64, bool) {
	if bar < 0 {
		return 0, false
	}
	last := len(vm.candles) - 1
	if bar <= last {
		return vm.candles[bar].Time, true
	}
	return vm.candles[last].Time + int64(bar-last)*candleStepSeconds(vm.candles), true
}

func calendarCall(read func(time.Time) int) pineBuiltin {
	return pineBuiltin{params: []string{"time timezone?"}, run: func(args pineArguments) statefulValue {
		at := args.number(0)
		location, ok := args.location(1)
		if !ok || !statefulUsable(at) {
			return statefulNA()
		}
		return statefulNumber(float64(read(pineTime(at, location))))
	}}
}

func timestampCall(args pineArguments) statefulValue {
	if args.overload == 0 {
		text := args.text(0, "")
		at, ok := parsePineDate(text, time.UTC)
		if !ok {
			return args.fail("timestamp(): cannot read the date %q", text)
		}
		return statefulNumber(at)
	}
	location, first := args.vm.tradingCalendar().loc(), 0
	if args.overload == 2 {
		var ok bool
		if location, ok = args.location(0); !ok {
			return statefulNA()
		}
		first = 1
	}
	parts := [6]int{}
	for index := range parts {
		value := args.number(first + index)
		if !statefulUsable(value) {
			if args.has(first + index) {
				return statefulNA()
			}
			continue
		}
		parts[index] = int(value)
	}
	at := time.Date(parts[0], time.Month(parts[1]), parts[2], parts[3], parts[4], parts[5], 0, location)
	return statefulNumber(float64(at.UnixMilli()))
}

var timeBuiltins = map[string]pineBuiltin{
	"time":       timeCall(false),
	"time_close": timeCall(true),
	"timestamp": {
		params: []string{
			"dateString",
			"year month day hour? minute? second?",
			"timezone year month day hour? minute? second?",
		},
		choose: func(value statefulValue) int {
			if value.kind == statefulValueString {
				return 2
			}
			return 1
		},
		run: timestampCall,
	},
	"timeframe.change": {params: []string{"timeframe"}, boolean: true, run: func(args pineArguments) statefulValue {
		period, ok := args.period(0)
		return statefulBool(ok && args.vm.periodChanged(period))
	}},
	"timeframe.in_seconds": {params: []string{"timeframe?"}, run: func(args pineArguments) statefulValue {
		period, _ := args.period(0)
		return statefulNumber(float64(period.length()))
	}},
	"timeframe.from_seconds": {params: []string{"seconds"}, run: func(args pineArguments) statefulValue {
		seconds := args.number(0)
		if !statefulUsable(seconds) {
			return statefulNA()
		}
		return statefulString(timeframeFromSeconds(seconds))
	}},
	"syminfo.prefix": {params: []string{"symbol"}, run: func(args pineArguments) statefulValue {
		return statefulString(newPineSymbol(args.text(0, ""), "").prefix)
	}},
	"syminfo.ticker": {params: []string{"symbol"}, run: func(args pineArguments) statefulValue {
		return statefulString(newPineSymbol(args.text(0, ""), "").ticker)
	}},
}

func init() {
	for name, read := range pineCalendarFields {
		timeBuiltins[name] = calendarCall(read)
	}
}

// faded is a colour with the transparency of argument index.
func (args pineArguments) faded(value statefulValue, index int) statefulValue {
	color, transparency := statefulColorText(value), args.number(index)
	if color == "" {
		return statefulNA()
	}
	if !statefulUsable(transparency) {
		return statefulColor(color)
	}
	last := callState[struct {
		color, result string
		transparency  float64
	}](args)
	if last.color != color || last.transparency != transparency {
		last.color, last.transparency, last.result = color, transparency, withTransparency(color, transparency)
	}
	return statefulColor(last.result)
}
