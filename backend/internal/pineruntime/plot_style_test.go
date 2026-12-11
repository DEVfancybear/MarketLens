package pineruntime

import (
	"context"
	"testing"
)

const plotStyleSource = `//@version=5
indicator("Plot style probe")
level = input.float(70, "Level")
plot(close, "Value", color.purple, 1, plot.style_area)
plot(close, "Bars", color.blue, 1, plot.style_columns)
upper = hline(level, "Upper", color.gray)
lower = hline(30, "Lower", color.gray)
fill(upper, lower, color.new(color.purple, 90))
`

func TestStyleDefinitionsCarryPlotTypeAndHlinePrice(t *testing.T) {
	defs := map[string]StyleDefinition{}
	for _, def := range ExtractStyles(plotStyleSource) {
		defs[def.Key] = def
	}
	if got := defs["plot:1"]; got.DefaultPlotType != "area" || !got.SupportsPlotType {
		t.Fatalf("plot 1 type = %q supports=%v", got.DefaultPlotType, got.SupportsPlotType)
	}
	if got := defs["plot:2"]; got.DefaultPlotType != "columns" || !got.SupportsLineWidth {
		t.Fatalf("plot 2 = %+v", got)
	}
	upper := defs["hline:upper"]
	if upper.DefaultPrice == nil || *upper.DefaultPrice != 70 || !upper.SupportsPrice {
		t.Fatalf("upper hline price = %+v", upper.DefaultPrice)
	}
	if lower := defs["hline:lower"]; lower.DefaultPrice == nil || *lower.DefaultPrice != 30 {
		t.Fatalf("lower hline price = %+v", lower.DefaultPrice)
	}
}

func TestPlotTypePriceLineAndHlineLevelOverrides(t *testing.T) {
	compile := func(overrides map[string]InputValue) []IndicatorSeries {
		resp := Compile(context.Background(), CompileRequest{
			ScriptID:       "plot-style-probe",
			SourceCode:     plotStyleSource,
			Candles:        sampleCandles(40),
			StyleOverrides: overrides,
		})
		if len(resp.Errors) > 0 {
			t.Fatalf("compile errors: %+v", resp.Errors)
		}
		return resp.Result.Series
	}
	byKey := func(series []IndicatorSeries) map[string]IndicatorSeries {
		out := map[string]IndicatorSeries{}
		for _, item := range series {
			out[item.Key] = item
		}
		return out
	}

	defaults := byKey(compile(nil))
	if got := defaults["Value"]; got.Type != "line" || got.PlotStyle != "area" || got.PriceLineVisible != nil {
		t.Fatalf("default area plot = %+v", got)
	}
	if got := defaults["Bars"]; got.Type != "histogram" || got.PlotStyle != "" {
		t.Fatalf("default columns plot = %+v", got)
	}

	changed := byKey(compile(map[string]InputValue{
		"plot:1.plotType":   "circles",
		"plot:1.priceLine":  true,
		"plot:2.plotType":   "stepline",
		"hline:upper.price": "75",
	}))
	if got := changed["Value"]; got.PlotStyle != "circles" || got.PriceLineVisible == nil || !*got.PriceLineVisible {
		t.Fatalf("circles plot = %+v", got)
	}
	if got := changed["Bars"]; got.Type != "line" || got.PlotStyle != "stepline" {
		t.Fatalf("stepline plot = %+v", got)
	}
	upper, ok := changed["Upper"]
	if !ok || len(upper.Data) == 0 || upper.Data[0].Value != 75 {
		t.Fatalf("upper hline = %+v", upper)
	}
	// The fill between the hlines follows the edited level.
	fill := changed["fill_1"]
	if fill.BaseValue == nil || *fill.BaseValue != 30 || len(fill.Data) == 0 || fill.Data[0].Value != 75 {
		t.Fatalf("fill = %+v", fill)
	}

	if got := byKey(compile(map[string]InputValue{"plot:1.plotType": "bogus"}))["Value"]; got.PlotStyle != "area" {
		t.Fatalf("unknown plot type should keep the script style, got %+v", got)
	}
}

func TestPinePlotStyleIDReadsEveryPlotStyle(t *testing.T) {
	cases := map[string]string{
		"plot.style_linebr":           "linebr",
		"plot.style_stepline_diamond": "stepline_diamond",
		"plot.style_columns":          "columns",
		"style_circles":               "circles",
		"area":                        "area",
		"":                            "line",
		"plot.style_unknown":          "line",
	}
	for expression, want := range cases {
		if got := pinePlotStyleID(expression); got != want {
			t.Fatalf("%q -> %q, want %q", expression, got, want)
		}
	}
}

// A script the stateful VM runs (it keeps an array) takes the same Style tab
// values as the vector engine, keyed like ExtractStyles.
const statefulPlotStyleSource = `//@version=5
indicator("Stateful plot style probe")
var closes = array.new<float>(0)
closes.push(close)
plot(close, "Value", color.purple, 1)
plot(open, "Open", close > open ? color.green : color.red)
upper = hline(70, "Upper", color.gray)
lower = hline(30, "Lower", color.gray)
fill(upper, lower, color.new(color.purple, 90))
`

func TestStatefulRuntimeAppliesStyleOverrides(t *testing.T) {
	keys := map[string]bool{}
	for _, def := range ExtractStyles(statefulPlotStyleSource) {
		keys[def.Key] = true
	}
	for _, key := range []string{"plot:1", "plot:2", "hline:upper", "hline:lower", "fill:1"} {
		if !keys[key] {
			t.Fatalf("style key %s missing from %v", key, keys)
		}
	}
	compile := func(overrides map[string]InputValue) []IndicatorSeries {
		result, handled, errors := compileStatefulPine(context.Background(), CompileRequest{
			SourceCode:     statefulPlotStyleSource,
			Candles:        sampleCandles(40),
			StyleOverrides: overrides,
		}, "stateful-style")
		if !handled || len(errors) != 0 {
			t.Fatalf("handled=%v errors=%+v", handled, errors)
		}
		return result.Series
	}
	find := func(series []IndicatorSeries, match func(IndicatorSeries) bool) *IndicatorSeries {
		for index := range series {
			if match(series[index]) {
				return &series[index]
			}
		}
		return nil
	}
	isValue := func(item IndicatorSeries) bool { return item.Key == "stateful:plot:1:Value" }
	isOpen := func(item IndicatorSeries) bool { return item.Key == "stateful:plot:2:Open" }
	isUpper := func(item IndicatorSeries) bool { return item.Key == "Upper" }
	isLower := func(item IndicatorSeries) bool { return item.Key == "Lower" }
	isFill := func(item IndicatorSeries) bool { return item.Type == "baselineFill" }

	defaults := compile(nil)
	value := find(defaults, isValue)
	if value == nil || value.PlotStyle != "" || value.PriceLineVisible != nil || *value.LineWidth != 1 {
		t.Fatalf("default value plot = %+v", value)
	}

	series := compile(map[string]InputValue{
		"plot:1.plotType":     "circles",
		"plot:1.priceLine":    true,
		"plot:1.lineWidth":    3,
		"plot:1.color":        "#ff0000",
		"plot:2.color":        "#0000ff",
		"plot:2.plotType":     "columns",
		"hline:upper.price":   "75",
		"hline:upper.color":   "#00ffff",
		"hline:lower.visible": false,
		"fill:1.color":        "#00ff00",
	})
	value = find(series, isValue)
	if value == nil || value.PlotStyle != "circles" || value.PriceLineVisible == nil || !*value.PriceLineVisible ||
		*value.LineWidth != 3 || value.Color != "#ff0000" || value.Data[0].Color == nil || *value.Data[0].Color != "#ff0000" {
		t.Fatalf("value plot = %+v", value)
	}
	open := find(series, isOpen)
	// Coloured per bar by the script: the colour stays, the plot type applies.
	if open == nil || open.Type != "histogram" || open.Color == "#0000ff" {
		t.Fatalf("open plot = %+v", open)
	}
	upper := find(series, isUpper)
	if upper == nil || upper.Data[0].Value != 75 || upper.Color != "#00ffff" {
		t.Fatalf("upper hline = %+v", upper)
	}
	if lower := find(series, isLower); lower != nil {
		t.Fatalf("hidden lower hline still drawn: %+v", lower)
	}
	fill := find(series, isFill)
	if fill == nil || fill.Color != "#00ff00" || fill.Data[0].Value != 75 || fill.BaseValue == nil || *fill.BaseValue != 30 {
		t.Fatalf("fill = %+v", fill)
	}
}
