package pineruntime

import (
	"math"
	"testing"
)

func TestVectorSecurityLookaheadOffDoesNotBroadcastFutureBucketValues(t *testing.T) {
	day := int64(1767225600) // 2026-01-01 00:00:00 UTC
	candles := []Candle{
		{Time: day + 3600, Open: 5, High: 10, Low: 1, Close: 6},
		{Time: day + 7200, Open: 6, High: 20, Low: 2, Close: 7},
		{Time: day + 10800, Open: 7, High: 15, Low: 3, Close: 8},
		{Time: day + 86400 + 3600, Open: 8, High: 25, Low: 4, Close: 9},
		{Time: day + 86400 + 7200, Open: 9, High: 30, Low: 5, Close: 10},
	}
	context := &evalContext{
		candles:   candles,
		variables: map[string]pineValue{},
		functions: map[string]pineFunction{},
	}
	value, handled, err := evaluateRequestSecurityExpression(
		`request.security(symbol=syminfo.tickerid, timeframe="D", expression=high, lookahead=barmerge.lookahead_off)`,
		context,
	)
	if err != nil || !handled {
		t.Fatalf("security evaluation: handled=%v err=%v", handled, err)
	}
	got := toSeries(value, len(candles))
	if !math.IsNaN(got[0]) || !math.IsNaN(got[1]) {
		t.Fatalf("early first-day bars observed a future daily high: %+v", got)
	}
	if got[2] != 20 || got[3] != 20 || got[4] != 30 {
		t.Fatalf("causal daily mapping = %+v, want [na na 20 20 30]", got)
	}
}

func TestVectorSecuritySupportsFixedHigherTimeframes(t *testing.T) {
	candles := []Candle{
		{Time: 3600, High: 10},
		{Time: 7200, High: 15},
		{Time: 10800, High: 20},
		{Time: 14400, High: 25},
		{Time: 18000, High: 30},
	}
	context := &evalContext{candles: candles, variables: map[string]pineValue{}, functions: map[string]pineFunction{}}
	value, handled, err := evaluateRequestSecurityExpression(
		`request.security(syminfo.tickerid, "120", high)`,
		context,
	)
	if err != nil || !handled {
		t.Fatalf("two-hour security evaluation: handled=%v err=%v", handled, err)
	}
	got := toSeries(value, len(candles))
	want := []float64{10, 10, 20, 20, 30}
	for index := range want {
		if got[index] != want[index] {
			t.Fatalf("two-hour mapping = %+v, want %+v", got, want)
		}
	}
}

func TestRequestSecurityInvalidAndLowerTimeframesFailClosed(t *testing.T) {
	context := &evalContext{
		candles:   []Candle{{Time: 3600, Close: 1}, {Time: 7200, Close: 2}},
		variables: map[string]pineValue{},
		functions: map[string]pineFunction{},
	}
	for _, expression := range []string{
		`request.security(syminfo.tickerid, "30", close)`,
		`request.security(syminfo.tickerid, "nonsense", close)`,
	} {
		if _, handled, err := evaluateRequestSecurityExpression(expression, context); !handled || err == nil {
			t.Fatalf("unsafe timeframe did not fail closed: expression=%s handled=%v err=%v", expression, handled, err)
		}
	}
}

func TestStatefulSecurityMappingMatchesCausalBucketBoundary(t *testing.T) {
	day := int64(1767225600)
	original := []Candle{
		{Time: day + 3600},
		{Time: day + 7200},
		{Time: day + 10800},
		{Time: day + 86400 + 3600},
		{Time: day + 86400 + 7200},
	}
	target := []Candle{{Time: day}, {Time: day + 86400}}
	values := []statefulValue{statefulNumber(20), statefulNumber(30)}
	daily, _ := parseTimeframePeriod("D")
	mapped := pickBars(values, barMerge{}.shownBars(defaultTradingCalendar().periodStarts(original, daily), target), statefulNA())
	wants := []float64{math.NaN(), math.NaN(), 20, 20, 30}
	for index, want := range wants {
		if math.IsNaN(want) {
			if mapped[index].kind != statefulValueNA {
				t.Fatalf("mapped[%d] = %#v, want na", index, mapped[index])
			}
			continue
		}
		if mapped[index].kind != statefulValueNumber || mapped[index].number != want {
			t.Fatalf("mapped[%d] = %#v, want %v", index, mapped[index], want)
		}
	}
}

// Six bars of four hours a day: which daily high each of them shows.
func TestRequestSecurityMerge(t *testing.T) {
	day := int64(1767225600)
	candles := []Candle{}
	for index := range 15 { // the third day is still open
		high := float64(10*(index/6+1) + index%6)
		candles = append(candles, Candle{Time: day + int64(index)*4*3600, Open: high, High: high, Low: high, Close: high})
	}
	for name, test := range map[string]struct {
		arguments string
		want      map[int]float64 // by bar, until the next one; NaN: no value
		gaps      bool
	}{
		"defaults":             {"", map[int]float64{5: 15, 11: 25, 14: 32}, false},
		"named lookahead":      {", lookahead=barmerge.lookahead_on", map[int]float64{0: 15, 6: 25, 12: 32}, false},
		"positional lookahead": {", barmerge.gaps_off, barmerge.lookahead_on", map[int]float64{0: 15, 6: 25, 12: 32}, false},
		"gaps":                 {", gaps=barmerge.gaps_on", map[int]float64{5: 15, 11: 25}, true},
		"both":                 {", barmerge.gaps_on, barmerge.lookahead_on", map[int]float64{0: 15, 6: 25, 12: 32}, true},
	} {
		values := valuesByTime(t, name, `//@version=6
indicator("Merge")
plot(request.security(syminfo.tickerid, "D", high`+test.arguments+`), "high")`, candles)["high"]
		shown, visible := 0.0, false
		for index, candle := range candles {
			want, changes := test.want[index]
			if changes {
				shown, visible = want, true
			}
			got, has := values[candle.Time]
			if wanted := visible && (changes || !test.gaps); has != wanted || has && got != shown {
				t.Errorf("%s: bar %d = %v (%t), want %v (%t)", name, index, got, has, shown, wanted)
			}
		}
	}
}

// high[1] with lookahead_on is the usual way to a level that does not repaint:
// the last finished day, from the first bar of the next.
func TestRequestSecurityLookaheadOfTheBarBefore(t *testing.T) {
	candles := sampleIntradayCandles(4)
	values := valuesByTime(t, "previous day", `//@version=6
indicator("Previous day")
plot(request.security(syminfo.tickerid, "D", high[1], lookahead = barmerge.lookahead_on), "high")
var float previous = na
var float today = na
if timeframe.change("D")
    previous := today
    today := high
today := math.max(today, high)
plot(previous, "want")`, candles)
	if len(values["want"]) < 100 {
		t.Fatalf("only %d values", len(values["want"]))
	}
	for _, candle := range candles {
		if values["high"][candle.Time] != values["want"][candle.Time] {
			t.Fatalf("%d = %v, want %v", candle.Time, values["high"][candle.Time], values["want"][candle.Time])
		}
	}
}

// indicator(timeframe = …) runs the whole script on other bars, as the same
// expressions in request.security() would.
func TestIndicatorTimeframe(t *testing.T) {
	candles := sampleIntradayCandles(6)
	const body = `
average = ta.sma(close, 4)
top = plot(average, "average", color = close > open ? color.green : color.red)
base = plot(ta.lowest(low, 3), "low")
fill(top, base, color.new(color.blue, 80))
plotshape(ta.crossover(close, average), "up", shape.triangleup, location.belowbar)`
	for gaps, merge := range map[string]string{"false": "gaps_off", "true": "gaps_on"} {
		script := valuesByTime(t, "script", "//@version=6\nindicator(\"HTF\", timeframe = \"60\", timeframe_gaps = "+gaps+")"+body, candles)
		want := valuesByTime(t, "requests", `//@version=6
indicator("Requests")
plot(request.security(syminfo.tickerid, "60", ta.sma(close, 4), barmerge.`+merge+`), "average")
plot(request.security(syminfo.tickerid, "60", ta.lowest(low, 3), barmerge.`+merge+`), "low")`, candles)
		for _, name := range []string{"average", "low"} {
			if len(want[name]) < 100 || len(script[name]) != len(want[name]) {
				t.Fatalf("gaps %s: %d values of %s, want %d", gaps, len(script[name]), name, len(want[name]))
			}
			for at, value := range want[name] {
				if script[name][at] != value {
					t.Fatalf("gaps %s: %s at %d = %v, want %v", gaps, name, at, script[name][at], value)
				}
			}
		}
	}
	response := Compile(t.Context(), CompileRequest{SourceCode: "//@version=6\nindicator(\"HTF\", timeframe = \"60\")\nlabel.new(bar_index, high, \"x\")", Candles: candles, Timeframe: "15m"})
	if len(response.Errors) == 0 {
		t.Error("a label in a script with a timeframe is an error on TradingView")
	}
}

func TestRequestSecurityDynamicOrOtherSymbolFailsClosed(t *testing.T) {
	for name, source := range map[string]string{
		"literal symbol": `//@version=5
indicator("Other symbol")
plot(request.security("NASDAQ:AAPL", "D", close))`,
		"dynamic symbol": `//@version=5
indicator("Dynamic symbol")
symbol = input.symbol("NASDAQ:AAPL")
plot(request.security(symbol, "D", close))`,
		"fully named literal symbol": `//@version=5
indicator("Named other symbol")
plot(request.security(symbol="NASDAQ:AAPL", timeframe="D", expression=close))`,
	} {
		t.Run(name, func(t *testing.T) {
			response := Compile(t.Context(), CompileRequest{SourceCode: source, Candles: []Candle{{Time: 60, Close: 1}}})
			if len(response.Errors) == 0 {
				t.Fatalf("unsupported symbol context compiled: %+v", response)
			}
		})
	}
}

func TestStatefulSecurityAcceptsNamedRequiredArguments(t *testing.T) {
	source := `//@version=5
indicator("Named security")
type Holder
    float value
src = close * 2
secured = request.security(symbol=syminfo.tickerid, timeframe="120", expression=src)
plot(secured)
`
	response := Compile(t.Context(), CompileRequest{
		SourceCode: source,
		Candles: []Candle{
			{Time: 3600, Open: 1, High: 2, Low: 0, Close: 1},
			{Time: 7200, Open: 2, High: 3, Low: 1, Close: 2},
			{Time: 10800, Open: 3, High: 4, Low: 2, Close: 3},
		},
	})
	if len(response.Errors) != 0 || len(response.Result.Series) != 1 {
		t.Fatalf("named stateful request.security() = %+v", response)
	}
	points := response.Result.Series[0].Data
	want := []float64{2, 2, 6}
	if len(points) != len(want) {
		t.Fatalf("named stateful security points = %+v", points)
	}
	for index := range want {
		if points[index].Value != want[index] {
			t.Fatalf("stateful HTF dependency values = %+v, want %+v", points, want)
		}
	}
}

func TestVectorSecurityReevaluatesIntermediateSeriesInChildContext(t *testing.T) {
	source := `//@version=5
indicator("Vector dependency")
src = close * 2
secured = request.security(syminfo.tickerid, "120", src)
plot(secured)
`
	response := Compile(t.Context(), CompileRequest{
		SourceCode: source,
		Candles: []Candle{
			{Time: 3600, Close: 1},
			{Time: 7200, Close: 2},
			{Time: 10800, Close: 3},
		},
	})
	if len(response.Errors) != 0 || len(response.Result.Series) != 1 {
		t.Fatalf("vector request.security dependency = %+v", response)
	}
	points := response.Result.Series[0].Data
	want := []float64{2, 2, 6}
	if len(points) != len(want) {
		t.Fatalf("vector security points = %+v", points)
	}
	for index := range want {
		if points[index].Value != want[index] {
			t.Fatalf("vector HTF dependency values = %+v, want %+v", points, want)
		}
	}
}

// Pine v6 has no na bool: on the chart bars before the requested timeframe's
// first bar a bool is false, everything else stays na.
func TestSecurityBoolIsFalseBeforeTheFirstBarOfItsTimeframe(t *testing.T) {
	const script = `
indicator("No bars yet")
var keep = array.new_float(0)
scan() =>
    [close > open, close]
[rising, price] = request.security(syminfo.tickerid, "60", scan())
alone = request.security(syminfo.tickerid, "60", close > open)
plot(rising ? 1 : 0, "Rising")
plot(alone ? 1 : 0, "Alone")
plot(na(price) ? 1 : 0, "No price")`
	candles := make([]Candle, 24)
	for index := range candles {
		candles[index] = Candle{Time: 1_766_361_600 + int64(index)*300, Open: 1, High: 3, Low: 0, Close: 2}
	}
	for _, version := range []string{"//@version=5", "//@version=6"} {
		values := seriesValues(t, version+script, candles)
		for index := range candles {
			// The first hour is complete on the twelfth 5m bar.
			known := 0.0
			if index >= 11 {
				known = 1
			}
			if values["Rising"][index] != known || values["Alone"][index] != known || values["No price"][index] != 1-known {
				t.Fatalf("%s bar %d: %v, want known = %v", version, index, values, known)
			}
		}
	}
}
