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
