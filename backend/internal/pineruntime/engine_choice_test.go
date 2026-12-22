package pineruntime

import (
	"context"
	"fmt"
	"strings"
	"testing"
)

// onVirtualMachine adds a line that only the virtual machine runs.
func onVirtualMachine(source string) string { return source + "\nvar keep__ = array.new_float(0)\n" }

func engineChoice(source string) string {
	return needsVirtualMachine(source, ExtractMeta(source).Version)
}

func TestBuiltInIndicatorsKeepTheFastEngine(t *testing.T) {
	for _, name := range builtInPineOrder {
		source, _, err := builtInPineSource(name)
		if err != nil {
			t.Fatal(err)
		}
		reason := engineChoice(source)
		if vector := !typeDeclarationPattern.MatchString(source); vector != (reason == "") {
			t.Errorf("%s: virtual machine = %q", name, reason)
		}
	}
}

// The names the engine choice leaves to the vector evaluator have to exist there.
func TestVectorNamesExist(t *testing.T) {
	context := &evalContext{candles: sampleCandles(3), variables: map[string]pineValue{}, functions: map[string]pineFunction{}}
	for _, names := range []map[string]bool{vectorNames, vectorBarNames, vectorFixedNames} {
		for name := range names {
			if _, err := resolveIdentifier(name, context); err != nil {
				t.Errorf("%s: %v", name, err)
			}
			if pineVariables[name] == nil {
				t.Errorf("%s is not a variable of the virtual machine", name)
			}
		}
	}
	for name := range vectorFunctions {
		if findPineBuiltin(name) == nil {
			t.Errorf("%s() is not a function of the virtual machine", name)
		}
		if _, err := evaluateCall(name, []callArg{{value: numberValue(2)}, {value: numberValue(2)}, {value: numberValue(2)}}, context); err != nil {
			t.Errorf("%s(): %v", name, err)
		}
	}
	for name := range vectorOutputs {
		if pineBuiltins[name] == nil {
			t.Errorf("%s() is not a function of the virtual machine", name)
		}
	}
}

// plotsByBar are the values and colours of each plot, by title and bar time.
func plotsByBar(result IndicatorResult) map[string]map[int64]string {
	plots := map[string]map[int64]string{}
	for index, series := range result.Series {
		if series.Drawing != "" {
			continue
		}
		title := series.StatusLineKey
		if title == "" {
			title = series.Key
		}
		if parts := strings.SplitN(title, ":", 4); parts[0] == "stateful" {
			title = parts[len(parts)-1]
		}
		if series.Type == "baselineFill" || title == "" {
			title = fmt.Sprintf("%s %d", series.Type, index)
		}
		if plots[title] == nil {
			plots[title] = map[int64]string{}
		}
		for _, point := range series.Data {
			color := series.Color
			if point.Color != nil && *point.Color != "" {
				color = *point.Color
			}
			plots[title][point.Time] = fmt.Sprintf("%.8g %s", point.Value, color)
		}
	}
	return plots
}

// A script the vector evaluator is trusted with has the same plots there and in
// the virtual machine.
func TestEnginesAgree(t *testing.T) {
	expressions := strings.Split(strings.TrimSpace(`
close
close[1]
close + open * 2 - high / low % 3
-close
close > open ? 1 : 0
close > open and high > high[1] ? 1 : 0
close > open or high > high[1] ? close : na
not (close > open) ? 1 : 0
na(close[3]) ? 1 : 0
nz(close[3])
nz(close[3], open)
close != open ? 1 : 0
close[1] == open[1] ? 1 : 0
math.abs(close - open)
math.max(close, open, 100)
math.min(close, open[2])
math.round(close, 2)
math.round(close)
math.floor(close)
math.ceil(close)
math.sqrt(close)
math.log(close)
math.exp(close / 100)
math.sign(close - open)
math.pow(close, 2)
ta.sma(close, 5)
ta.ema(close, len)
ta.rma(close, len)
ta.wma(close, len)
ta.hma(close, 9)
ta.hma(close, 16)
ta.vwma(close, len)
ta.vwap(hlc3)
ta.vwap(close)
ta.rsi(close, len)
ta.change(close)
ta.change(close, 3)
ta.crossover(close, ta.sma(close, 5)) ? 1 : 0
ta.crossunder(close, ta.sma(close, 5)) ? 1 : 0
ta.pivothigh(3, 2)
ta.pivotlow(low, 3, 2)
ta.sma(close, 5)[1]
ta.ema(ta.rsi(close, 14), 5)
ta.sma(ta.change(close), 4)
ta.sma(close > open ? close : na, 4)
ta.ema(close > 100 ? close : na, 4)
ta.rsi(close > 100 ? close : na, 4)
ta.crossover(close, 100) ? 1 : 0
ta.crossover(close, open) or ta.crossunder(close, open) ? 1 : 0
bar_index
last_bar_index - bar_index
barstate.islast ? 1 : 0
barstate.isfirst ? 1 : 0
time
time("D")
ta.change(time("D")) != 0 ? 1 : 0
hl2 + hlc3 + ohlc4 + hlcc4
fast - slow
up ? 1 : 0
up[1] ? 1 : 0
not up[1] ? 1 : 0
up and up[1] ? 1 : 0
average[2]
double(close)
double(average) + len
spread(high, low)
smooth(close, 4)
picked(kind)
request.security(syminfo.tickerid, "60", close)
request.security(syminfo.tickerid, "60", ta.sma(close, 3))
request.security(syminfo.tickerid, "D", high - low)
request.security(syminfo.tickerid, "60", close)[1]
request.security(syminfo.tickerid, "60", average)
request.security(syminfo.tickerid, "60", double(close))
wilder
held
state
syminfo.mintick * close
timeframe.period == "15" ? 1 : 0
kind == "EMA" ? close : open
flag ? close : open
flag ? ta.sma(close, 3) : ta.ema(close, 3)
gapped
nz(gapped, 1)
gapped > 0 ? 1 : 0
gapped == gapped ? 1 : 0
math.max(gapped, 1)
ta.change(gapped)
close / 0
0 / 0
`), "\n")
	const declarations = `
len = input.int(6, "Length", minval = 1)
kind = input.string("EMA", "Kind")
flag = input.bool(true, "Flag")
source = input.source(close, "Source")
double(x) => x * 2
spread(a, b) => a - b
smooth(x, n) => ta.sma(x, n)
picked(name) =>
    switch name
        "EMA" => ta.ema(close, 4)
        "SMA" => ta.sma(close, 4)
        => close
up = close > open
average = ta.sma(source, len)
fast = ta.ema(close, 3)
slow = ta.ema(close, 8)
gapped = close > 100 ? close - 100 : na
wilder = 0.0
wilder := nz(wilder[1]) + (close - nz(wilder[1])) / len
held = 0.0
held := close > open ? close : nz(held[1], low)
int state = na
rising = close > high[1]
sinking = close < low[1]
state := if rising
    1
else
    sinking ? 2 : nz(state[1])
`
	candles := sampleIntradayCandles(3)
	for _, version := range []int{4, 5, 6} {
		trusted := 0
		for _, expression := range expressions {
			source := fmt.Sprintf("//@version=%d\nindicator(\"Agree\")%splot(%s, \"value\", color = close > open ? color.red : color.new(color.blue, 20))\n", version, declarations, expression)
			if reason := engineChoice(source); reason != "" {
				t.Logf("v%d %s: %s", version, expression, reason)
				continue
			}
			trusted++
			compare(t, fmt.Sprintf("v%d %s", version, expression), source, candles)
		}
		if trusted < len(expressions)*9/10 {
			t.Errorf("v%d: only %d of %d expressions use the fast engine", version, trusted, len(expressions))
		}
	}
}

func compare(t *testing.T, name, source string, candles []Candle) {
	t.Helper()
	outputs := [2]map[string]map[int64]string{}
	for index, script := range []string{source, onVirtualMachine(source)} {
		response := Compile(context.Background(), CompileRequest{SourceCode: script, Candles: candles, Timeframe: "15m", Symbol: "XAUUSDM", Mintick: 0.01})
		if len(response.Errors) != 0 {
			t.Errorf("%s: engine %d: %v", name, index, response.Errors)
			return
		}
		outputs[index] = plotsByBar(response.Result)
	}
	vector, machine := outputs[0], outputs[1]
	if len(vector) != len(machine) {
		t.Errorf("%s: %d and %d outputs", name, len(vector), len(machine))
		return
	}
	for title, points := range vector {
		differences := 0
		first := ""
		for index, candle := range candles {
			if points[candle.Time] != machine[title][candle.Time] {
				if differences++; first == "" {
					first = fmt.Sprintf("bar %d: %q and %q", index, points[candle.Time], machine[title][candle.Time])
				}
			}
		}
		if differences > 0 {
			t.Errorf("%s: %s differs on %d bars, %s", name, title, differences, first)
		}
	}
}
