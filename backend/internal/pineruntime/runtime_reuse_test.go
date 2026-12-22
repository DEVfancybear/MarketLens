package pineruntime

import (
	"context"
	"math"
	"reflect"
	"strings"
	"testing"
)

// The runtime keeps what cannot change between bars or calls: the cell a name
// refers to, the statements request.security needs, a timeframe's bars. These
// tests hold the cases where keeping too much would show.

func seriesValues(t *testing.T, source string, candles []Candle) map[string][]float64 {
	t.Helper()
	response := Compile(context.Background(), CompileRequest{SourceCode: source, Candles: candles, Timeframe: "5m", Symbol: "EURUSDM"})
	if len(response.Errors) != 0 {
		t.Fatalf("compile errors: %+v", response.Errors)
	}
	values := map[string][]float64{}
	for _, series := range response.Result.Series {
		key := series.Key[strings.LastIndex(series.Key, ":")+1:]
		for _, point := range series.Data {
			values[key] = append(values[key], point.Value)
		}
	}
	return values
}

func risingCloses(count int) []Candle {
	candles := make([]Candle, count)
	for index := range candles {
		price := float64(index + 1)
		candles[index] = Candle{Time: 1_766_361_600 + int64(index)*300, Open: price, High: price + 1, Low: price - 1, Close: price}
	}
	return candles
}

func TestStatefulNamesFollowTheirScopeOnEveryBar(t *testing.T) {
	values := seriesValues(t, `//@version=6
indicator("Names")
type marker
    float level
total = 0.0
shade(float value) =>
    total = value * 2
    total + 1
if close > 2
    total := close
    extra = close * 10
    total := total + extra
var seen = 0
for i = 0 to 2
    step = i + bar_index
    seen := seen + step
plot(total, "Total")
plot(shade(close), "Shade")
plot(seen, "Seen")`, risingCloses(4))
	want := map[string][]float64{
		// extra exists from the third bar on; the function's total is its own.
		"Total": {0, 0, 33, 44},
		"Shade": {3, 5, 7, 9},
		"Seen":  {3, 9, 18, 30},
	}
	if !reflect.DeepEqual(values, want) {
		t.Fatalf("values = %v, want %v", values, want)
	}
}

func TestSecurityKeepsOnlyTheStatementsItsExpressionDependsOn(t *testing.T) {
	program, err := parseStatefulProgram(`//@version=6
indicator("Slice")
length = input.int(5)
counter = 0
counter := counter + 1
base = close * 2
levels = array.new_float()
array.push(levels, base)
other = counter + length`)
	if err != nil {
		t.Fatal(err)
	}
	kept := func(source string) []int {
		expression, err := parseStatefulExpression(source)
		if err != nil {
			t.Fatal(err)
		}
		indexes := []int{}
		for _, statement := range statefulStatementsFor(program, program.statements, expression) {
			for index, original := range program.statements {
				if original == statement {
					indexes = append(indexes, index)
				}
			}
		}
		return indexes
	}
	first := len(program.statements) - 7
	at := func(offsets ...int) []int {
		for index := range offsets {
			offsets[index] += first
		}
		return offsets
	}
	for expression, want := range map[string][]int{
		"close":              {},
		"base + 1":           at(3, 4, 5),
		"array.size(levels)": at(3, 4, 5),
		"other":              at(0, 1, 2, 6),
	} {
		if got := kept(expression); !reflect.DeepEqual(got, want) {
			t.Errorf("%s keeps %v, want %v", expression, got, want)
		}
	}
}

func TestCallsForOneTimeframeDoNotChangeEachOther(t *testing.T) {
	candles := risingCloses(60)
	alone := seriesValues(t, `//@version=6
indicator("Alone")
average = request.security(syminfo.tickerid, "15", ta.sma(close, 2))
plot(average, "Average")`, candles)
	together := seriesValues(t, `//@version=6
indicator("Together")
price = request.security(syminfo.tickerid, "15", close)
half = close / 2
halved = request.security(syminfo.tickerid, "15", half)
average = request.security(syminfo.tickerid, "15", ta.sma(close, 2))
plot(price, "Price")
plot(halved, "Halved")
plot(average, "Average")`, candles)
	if len(alone["Average"]) == 0 || !reflect.DeepEqual(alone["Average"], together["Average"]) {
		t.Fatalf("average alone = %v\ntogether = %v", alone["Average"], together["Average"])
	}
	if len(together["Price"]) == 0 || len(together["Price"]) != len(together["Halved"]) {
		t.Fatalf("price = %v, halved = %v", together["Price"], together["Halved"])
	}
	for index, price := range together["Price"] {
		// half is an assignment made between the two calls: it runs on the 15m bars.
		if math.Abs(together["Halved"][index]-price/2) > 1e-9 {
			t.Fatalf("bar %d: half of %v = %v", index, price, together["Halved"][index])
		}
	}
}

// Both engines: the vector one answers a script with plain assignments, the
// array makes the second script run in the stateful VM.
var securityEngines = map[string]string{"vector": "", "stateful": "\nvar keep = array.new_float(0)"}

func TestALowerTimeframeBeforeAHigherOneIsNotRunOnIt(t *testing.T) {
	const fifteen = "\nquarter = request.security(syminfo.tickerid, \"15\", close)"
	const sixty = "\nhour = request.security(syminfo.tickerid, \"60\", ta.sma(close, 2))"
	const plots = "\nplot(quarter, \"Quarter\")\nplot(hour, \"Hour\")"
	candles := risingCloses(60)
	for engine, extra := range securityEngines {
		header := "//@version=6\nindicator(\"Two timeframes\")" + extra
		rising := seriesValues(t, header+fifteen+sixty+plots, candles)
		falling := seriesValues(t, header+sixty+fifteen+plots, candles)
		if len(rising["Quarter"]) == 0 || len(rising["Hour"]) == 0 || !reflect.DeepEqual(rising, falling) {
			t.Errorf("%s: 15 then 60 = %v\n60 then 15 = %v", engine, rising, falling)
		}
	}
}

// A call sees the script as it stands at the call, whatever other calls on the
// same timeframe made the runtime compute before.
func TestSecurityReadsEachVariableAsItWasAssigned(t *testing.T) {
	candles := risingCloses(60)
	for engine, extra := range securityEngines {
		values := seriesValues(t, `//@version=6
indicator("Reassigned")`+extra+`
offset = 5
shifted(x) => x + offset
level = close
double = level * 2
first = request.security(syminfo.tickerid, "15", level)
level := high
second = request.security(syminfo.tickerid, "15", level)
doubled = request.security(syminfo.tickerid, "15", double)
moved = request.security(syminfo.tickerid, "15", shifted(level))
nested = request.security(syminfo.tickerid, "15", moved)
plot(first, "First")
plot(second, "Second")
plot(doubled, "Doubled")
plot(moved, "Moved")
plot(nested, "Nested")
plot(request.security(syminfo.tickerid, "15", level), "In plot")`, candles)
		if len(values["First"]) == 0 {
			t.Fatalf("%s: no values", engine)
		}
		for index, first := range values["First"] {
			// high is close + 1 on every bar, also on the 15m bars.
			want := map[string]float64{"Second": first + 1, "Doubled": first * 2, "Moved": first + 6, "Nested": first + 6, "In plot": first + 1}
			for key, value := range want {
				if index >= len(values[key]) || math.Abs(values[key][index]-value) > 1e-9 {
					t.Fatalf("%s: %s = %v, want %v at bar %d", engine, key, values[key], value, index)
				}
			}
		}
	}
}

// valuesByTime is every plot of a script: title, then bar time. Bars without a
// value are left out.
func valuesByTime(t *testing.T, name, source string, candles []Candle) map[string]map[int64]float64 {
	t.Helper()
	response := Compile(context.Background(), CompileRequest{SourceCode: source, Candles: candles, Timeframe: "5m", Symbol: "EURUSDM"})
	if len(response.Errors) != 0 {
		t.Fatalf("%s: compile errors: %+v", name, response.Errors)
	}
	values := map[string]map[int64]float64{}
	for _, series := range response.Result.Series {
		key := series.Key[strings.LastIndex(series.Key, ":")+1:]
		if values[key] == nil {
			values[key] = map[int64]float64{}
		}
		for _, point := range series.Data {
			if !math.IsNaN(point.Value) {
				values[key][point.Time] = point.Value
			}
		}
	}
	return values
}

func TestSecurityInsideALargerExpressionReadsItsTimeframe(t *testing.T) {
	const hour = `request.security(syminfo.tickerid, "60", close)`
	candles := risingCloses(60)
	for engine, extra := range securityEngines {
		values := valuesByTime(t, engine, `//@version=6
indicator("Inside")`+extra+`
tf = input.timeframe("60")
own(x) => `+hour+` + x
double = `+hour+` * 2
spread = close - `+hour+`
both = math.max(`+hour+`, request.security(syminfo.tickerid, "15", low))
before = `+hour+`[1]
shown = `+hour+` > 0 ? `+hour+` : na
total = 0.0
total := nz(total[1]) + `+hour+`
running = 0.0
running := nz(running[1]) + own(1)
again = request.security(syminfo.tickerid, "15", double + 1)
plot(`+hour+`, "Hour")
plot(request.security(syminfo.tickerid, "15", low), "Low")
plot(double, "Double")
plot(spread, "Spread")
plot(both, "Both")
plot(before, "Before")
plot(shown, "Shown")
plot(total, "Total")
plot(running, "Running")
plot(own(3), "Own")
plot(again, "Again")
plot(`+hour+` * 2, "In plot")
plot(request.security(syminfo.tickerid, tf, close) * 2, "By input")
plot(request.security(syminfo.tickerid, "", close) * 2, "Chart")`, candles)
		total, running := 0.0, 0.0
		for index, candle := range candles {
			at := func(key string) (float64, bool) { value, ok := values[key][candle.Time]; return value, ok }
			hourly, known := at("Hour")
			if known != (index >= 11) {
				t.Fatalf("%s bar %d: hour = %v, %v", engine, index, hourly, known)
			}
			if got, ok := at("Chart"); !ok || got != candle.Close*2 {
				t.Fatalf("%s bar %d: chart timeframe = %v, %v, want %v", engine, index, got, ok, candle.Close*2)
			}
			if !known {
				if got, ok := at("Double"); ok {
					t.Fatalf("%s bar %d: double = %v before the first hour", engine, index, got)
				}
				continue
			}
			total, running = total+hourly, running+hourly+1
			quarterLow, _ := at("Low")
			want := map[string]float64{
				"Double": hourly * 2, "Spread": candle.Close - hourly, "Both": math.Max(hourly, quarterLow),
				"Shown": hourly, "Total": total, "Running": running, "Own": hourly + 3, "In plot": hourly * 2, "By input": hourly * 2,
			}
			if index > 11 {
				want["Before"] = values["Hour"][candles[index-1].Time]
			}
			for key, value := range want {
				if got, ok := at(key); !ok || math.Abs(got-value) > 1e-9 {
					t.Fatalf("%s bar %d: %s = %v, %v, want %v", engine, index, key, got, ok, value)
				}
			}
		}
		if len(values["Again"]) == 0 {
			t.Fatalf("%s: the 60m value was not carried onto the 15m bars", engine)
		}
	}
}

// Pine v6 accepts a timeframe that changes between bars ("dynamic requests").
func TestAVaryingSecurityTimeframe(t *testing.T) {
	candles := sampleIntradayCandles(2)
	script := func(expression string) map[int64]float64 {
		return valuesByTime(t, "varying", "//@version=6\nindicator(\"Varying\")\nplot("+expression+", \"value\")", candles)["value"]
	}
	hours := script(`request.security(syminfo.tickerid, "60", close)`)
	quarters := script(`request.security(syminfo.tickerid, "15", close)`)
	varying := script(`request.security(syminfo.tickerid, close > open ? "60" : "15", close) * 2`)
	for index, candle := range candles {
		want := quarters[candle.Time]
		if candle.Close > candle.Open {
			want = hours[candle.Time]
		}
		if got := varying[candle.Time]; math.Abs(got-want*2) > 1e-9 {
			t.Fatalf("bar %d = %v, want %v", index, got, want*2)
		}
	}
}

func TestSecurityOfAVariablesOwnHistoryIsAnError(t *testing.T) {
	response := Compile(context.Background(), CompileRequest{Candles: risingCloses(30), SourceCode: `//@version=6
indicator("Own history")
level = close
level := request.security(syminfo.tickerid, "15", level[1])
plot(level)`})
	if len(response.Errors) == 0 || !strings.Contains(response.Errors[0].Message, "history of level") {
		t.Fatalf("errors = %+v", response.Errors)
	}
}

func TestSecurityInsideALabelText(t *testing.T) {
	candles := risingCloses(36)
	response := Compile(context.Background(), CompileRequest{Candles: candles, SourceCode: `//@version=6
indicator("Label", overlay = true)
opened(x) => request.security(syminfo.tickerid, "60", open) + x
if barstate.islast
    label.new(bar_index, high, "request.security(syminfo.tickerid) " + str.tostring(request.security(syminfo.tickerid, "60", open)) + " " + str.tostring(opened(1)))`})
	// The last hour opened at 25; the label's own bar at 36.
	if len(response.Errors) != 0 || len(response.Result.Labels) != 1 || response.Result.Labels[0].Text != "request.security(syminfo.tickerid) 25 26" {
		t.Fatalf("labels = %+v, errors = %+v", response.Result.Labels, response.Errors)
	}
}

func TestBoolHistoryBeforeTheFirstBar(t *testing.T) {
	const script = `
indicator("Bool history")
var keep = array.new_float(0)
up = close > open
held() =>
    inner = close > open
    inner[1]
hits = 0
if up[1]
    hits := 1
hourly = request.security(syminfo.tickerid, "60", up[1])
plot(hits, "Variable")
plot((close > open)[2] ? 1 : 0, "Expression")
plot(held() ? 1 : 0, "Local")
plot(not up[1] ? 1 : 0, "Not")
plot(hourly ? 1 : 0, "Hourly")
plot(na(close[1]) ? 1 : 0, "Number")`
	candles := make([]Candle, 36)
	for index := range candles {
		candles[index] = Candle{Time: 1_766_361_600 + int64(index)*300, Open: 1, High: 3, Low: 0, Close: 2}
	}
	from := func(first int) []float64 {
		out := make([]float64, len(candles))
		for index := first; index < len(out); index++ {
			out[index] = 1
		}
		return out
	}
	want := map[string][]float64{
		// The second hour, the first with an hour before it, closes on bar 23.
		"Variable": from(1), "Expression": from(2), "Local": from(1), "Hourly": from(23),
	}
	for _, version := range []string{"//@version=5", "//@version=6"} {
		values := seriesValues(t, version+script, candles)
		for key, expected := range want {
			if !reflect.DeepEqual(values[key], expected) {
				t.Errorf("%s: %s = %v, want %v", version, key, values[key], expected)
			}
		}
		if values["Not"][0] != 1 || values["Not"][1] != 0 || values["Number"][0] != 1 || values["Number"][1] != 0 {
			t.Errorf("%s: not = %v, number = %v", version, values["Not"][:2], values["Number"][:2])
		}
	}
}

func TestTimeframePeriodIsTheSameInBothEngines(t *testing.T) {
	period := func(engine, version, timeframe, script string, candles []Candle) string {
		t.Helper()
		response := Compile(context.Background(), CompileRequest{Timeframe: timeframe, Candles: candles, SourceCode: "//@version=" + version +
			"\nindicator(\"Period\", overlay = true)" + securityEngines[engine] + "\n" + script})
		if len(response.Errors) != 0 || len(response.Result.Labels) != 1 {
			t.Fatalf("%s v%s %q: labels %+v, errors %+v", engine, version, timeframe, response.Result.Labels, response.Errors)
		}
		return response.Result.Labels[0].Text
	}
	barsEvery := func(seconds int64) []Candle {
		candles := risingCloses(6)
		for index := range candles {
			candles[index].Time = 1_766_361_600 + int64(index)*seconds
		}
		// A weekend does not change the timeframe.
		candles[5].Time += 2 * 86400
		return candles
	}
	const label = "if barstate.islast\n    label.new(bar_index, high, timeframe.period)"
	for engine := range securityEngines {
		for _, test := range []struct {
			name    string
			seconds int64
			v5, v6  string
		}{
			{"30S", 30, "30S", "30S"}, {"1m", 60, "1", "1"}, {"15m", 900, "15", "15"}, {"1H", 3600, "60", "60"}, {"4H", 14400, "240", "240"},
			{"1D", 86400, "D", "1D"}, {"1W", 7 * 86400, "W", "1W"}, {"1M", 30 * 86400, "M", "1M"},
		} {
			for _, name := range []string{test.name, ""} { // "" is read from the bars
				if v5, v6 := period(engine, "5", name, label, barsEvery(test.seconds)), period(engine, "6", name, label, barsEvery(test.seconds)); v5 != test.v5 || v6 != test.v6 {
					t.Errorf("%s %q: v5 %q, v6 %q, want %q, %q", engine, test.name, v5, v6, test.v5, test.v6)
				}
			}
		}
		values := valuesByTime(t, engine, `//@version=6
indicator("Period")`+securityEngines[engine]+`
named = timeframe.period
plot(request.security(syminfo.tickerid, timeframe.period, close), "Alone")
plot(request.security(syminfo.tickerid, named, close) * 2, "Inside")
plot(request.security(syminfo.tickerid, "60", timeframe.period == "60" ? 1 : 0), "Requested")`, risingCloses(30))
		for index, candle := range risingCloses(30) {
			if values["Alone"][candle.Time] != candle.Close || values["Inside"][candle.Time] != candle.Close*2 {
				t.Fatalf("%s bar %d: %v", engine, index, values)
			}
			if got, ok := values["Requested"][candle.Time]; ok != (index >= 11) || ok && got != 1 {
				t.Fatalf("%s bar %d: requested timeframe = %v, %v", engine, index, got, ok)
			}
		}
	}
}

// Scripts keep switched off averages on timeframes the chart cannot serve.
func TestAFailedSecurityCallOnlyMattersWhereItsValueIsUsed(t *testing.T) {
	for engine, extra := range securityEngines {
		compile := func(show bool, condition string) CompileResponse {
			return Compile(context.Background(), CompileRequest{Timeframe: "5m", Candles: risingCloses(30), InputOverrides: map[string]InputValue{"show": show}, SourceCode: `//@version=6
indicator("Unused")` + extra + `
show = input.bool(false)
average = ` + condition + ` ? request.security(syminfo.tickerid, "1", close) + 1 : close
plot(average, "Average")`})
		}
		if hidden := compile(false, "show"); len(hidden.Errors) != 0 || len(hidden.Result.Series) != 1 || hidden.Result.Series[0].Data[3].Value != 4 {
			t.Errorf("%s: hidden average = %+v, errors %+v", engine, hidden.Result.Series, hidden.Errors)
		}
		for name, used := range map[string]CompileResponse{"shown": compile(true, "show"), "varying": compile(false, "close > 5")} {
			if len(used.Errors) == 0 || !strings.Contains(used.Errors[0].Message, "lower-timeframe") {
				t.Errorf("%s: %s average, errors %+v", engine, name, used.Errors)
			}
		}
	}
}
