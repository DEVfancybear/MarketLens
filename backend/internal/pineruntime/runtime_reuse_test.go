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
