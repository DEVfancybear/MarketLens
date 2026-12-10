package pineruntime

import (
	"context"
	_ "embed"
	"fmt"
	"math"
	"strings"
	"testing"
)

// Keep the real user-provided source in the regression fixture.  It exercises
// wrapped string concatenations, a UDT, history references, pivots, ternaries,
// and label drawing in one small script.
//
//go:embed testdata/swing_high_low_luxalgo.pine
var swingHighLowLuxAlgoSource string

//go:embed testdata/pivot_hilo_r54_v6.pine
var pivotHiloR54V6Source string

func TestShippedStatefulFixturesDeclarePineV6(t *testing.T) {
	for name, source := range map[string]string{
		"swing-high-low": swingHighLowLuxAlgoSource,
		"pivot-hilo":     pivotHiloR54V6Source,
	} {
		if meta := ExtractMeta(source); meta.Version != 6 {
			t.Fatalf("%s fixture version = %d, want Pine v6", name, meta.Version)
		}
	}
}

func TestSubmittedSwingHighLowPineCompilesWithWrappedExpressions(t *testing.T) {
	highs := []float64{1, 2, 5, 3, 2, 4, 6, 3, 2}
	lows := []float64{0, -1, -3, -1, 0, -2, -1, -1, 0}
	candles := make([]Candle, len(highs))
	for index := range candles {
		mid := (highs[index] + lows[index]) / 2
		candles[index] = Candle{
			Time: int64(100 + index*60), Open: mid, High: highs[index],
			Low: lows[index], Close: mid, Volume: 1,
		}
	}
	response := Compile(context.Background(), CompileRequest{
		ScriptID:   "submitted-swing",
		SourceCode: swingHighLowLuxAlgoSource,
		Candles:    candles,
		InputOverrides: map[string]InputValue{
			"length": 2,
		},
	})
	if len(response.Errors) != 0 {
		t.Fatalf("submitted source compile errors: %+v", response.Errors)
	}
	if len(response.UnsupportedFeatures) != 0 {
		t.Fatalf("submitted source unsupported features: %+v", response.UnsupportedFeatures)
	}
	if response.Meta.Name != "Swing Highs/Lows & Candle Patterns [LuxAlgo]" ||
		response.Meta.ShortTitle != "LuxAlgo - Swing Highs/Lows & Candle Patterns" {
		t.Fatalf("submitted source metadata = %+v", response.Meta)
	}
	if response.Meta.Version != 6 || response.Meta.Properties["max_labels_count"] != 500 {
		t.Fatalf("submitted declaration metadata = %+v", response.Meta)
	}
	if len(response.Result.Labels) != 3 {
		t.Fatalf("submitted source labels = %+v", response.Result.Labels)
	}
	wants := []struct {
		price float64
		time  int64
		text  string
		color string
	}{
		{price: 5, time: 220, text: "LH\nNone", color: "#f23645"},
		{price: -2, time: 400, text: "HL\nNone", color: "#089981"},
		{price: 6, time: 460, text: "HH\nNone", color: "#f23645"},
	}
	for index, want := range wants {
		got := response.Result.Labels[index]
		if got.Price != want.price || got.Time == nil || *got.Time != want.time ||
			got.Text != want.text || got.Color != want.color || got.BackgroundColor != "transparent" {
			t.Fatalf("label %d = %+v, want %+v", index, got, want)
		}
	}
}

func TestSubmittedSwingHighLowReplayStopsAtConfirmationBar(t *testing.T) {
	highs := []float64{1, 2, 5, 3, 2, 4, 6, 3, 2}
	lows := []float64{0, -1, -3, -1, 0, -2, -1, -1, 0}
	candles := make([]Candle, len(highs))
	for index := range candles {
		mid := (highs[index] + lows[index]) / 2
		candles[index] = Candle{Time: int64(100 + index*60), Open: mid, High: highs[index], Low: lows[index], Close: mid, Volume: 1}
	}
	cutoff := int64(280) // between the pivot bar (220) and its confirmation (340)
	response := Compile(context.Background(), CompileRequest{
		ScriptID:       "submitted-swing-replay",
		SourceCode:     swingHighLowLuxAlgoSource,
		Candles:        candles,
		InputOverrides: map[string]InputValue{"length": 2},
		ReplayCutoff:   &cutoff,
	})
	if len(response.Errors) != 0 {
		t.Fatalf("replay compile errors: %+v", response.Errors)
	}
	if len(response.Result.Labels) != 0 {
		t.Fatalf("pivot was emitted before its right-hand confirmation window: %+v", response.Result.Labels)
	}
}

func TestSubmittedSwingHighLowPreservesPatternFieldsAndTooltip(t *testing.T) {
	candles := []Candle{
		{Time: 100, Open: 6, High: 8, Low: 5, Close: 6.5, Volume: 1},
		{Time: 160, Open: 6, High: 10, Low: 5.5, Close: 7, Volume: 1},
		{Time: 220, Open: 7, High: 8, Low: 6, Close: 6.5, Volume: 1},
	}
	response := Compile(context.Background(), CompileRequest{
		ScriptID:   "submitted-swing-pattern",
		SourceCode: swingHighLowLuxAlgoSource,
		Candles:    candles,
		InputOverrides: map[string]InputValue{
			"length":    1,
			"swinghCss": "#ff00ff",
		},
	})
	if len(response.Errors) != 0 {
		t.Fatalf("submitted source compile errors: %+v", response.Errors)
	}
	if len(response.Result.Labels) != 1 {
		t.Fatalf("submitted source pattern labels = %+v", response.Result.Labels)
	}
	label := response.Result.Labels[0]
	if label.Time == nil || *label.Time != 160 || label.Price != 10 ||
		label.Text != "LH\nShooting Star" || label.Color != "#ff00ff" ||
		label.BackgroundColor != "transparent" || label.Style != "label.style_label_down" {
		t.Fatalf("submitted source pattern label = %+v", label)
	}
	if !strings.Contains(label.Tooltip, "shooting star") || !strings.Contains(label.Tooltip, "formed in an uptrend") {
		t.Fatalf("submitted source pattern tooltip = %q", label.Tooltip)
	}
}

func TestSubmittedSwingHighLowExposesGenericInputSchema(t *testing.T) {
	inputs := ExtractInputs(swingHighLowLuxAlgoSource)
	if len(inputs) != 3 {
		t.Fatalf("submitted source inputs = %+v", inputs)
	}
	if inputs[0].Key != "length" || inputs[0].Kind != "int" || inputs[0].DefaultValue != 21 {
		t.Fatalf("length input = %+v", inputs[0])
	}
	for index, want := range []struct {
		key   string
		title string
		color string
	}{
		{key: "swinghCss", title: "Swing High", color: "#f23645"},
		{key: "swinglCss", title: "Swing Low", color: "#089981"},
	} {
		got := inputs[index+1]
		if got.Key != want.key || got.Title != want.title || got.Kind != "color" ||
			got.DefaultValue != want.color || got.Group != "Style" {
			t.Fatalf("style input %d = %+v, want %+v", index, got, want)
		}
	}
}

func TestStatefulUDTConstructorSupportsNamedFieldsAndDefaults(t *testing.T) {
	response := Compile(context.Background(), CompileRequest{
		SourceCode: `//@version=5
indicator("Named UDT", overlay=true)
type marker
    string title = "default"
    float price = 1
marker current = marker.new(price = high, title = "named")
if barstate.islast
    label.new(bar_index, current.price, current.title)`,
		Candles: []Candle{{Time: 100, High: 7}},
	})
	if len(response.Errors) != 0 {
		t.Fatalf("named UDT compile errors: %+v", response.Errors)
	}
	if len(response.Result.Labels) != 1 || response.Result.Labels[0].Text != "named" || response.Result.Labels[0].Price != 7 {
		t.Fatalf("named UDT labels = %+v", response.Result.Labels)
	}

	defaultResponse := Compile(context.Background(), CompileRequest{
		SourceCode: `//@version=5
indicator("Default UDT", overlay=true)
type marker
    string title = "default"
    float price = 3
marker current = marker.new(title = "partial")
if barstate.islast
    label.new(bar_index, current.price, current.title)`,
		Candles: []Candle{{Time: 100, High: 7}},
	})
	if len(defaultResponse.Errors) != 0 {
		t.Fatalf("default UDT compile errors: %+v", defaultResponse.Errors)
	}
	if len(defaultResponse.Result.Labels) != 1 ||
		defaultResponse.Result.Labels[0].Text != "partial" ||
		defaultResponse.Result.Labels[0].Price != 3 {
		t.Fatalf("default UDT labels = %+v", defaultResponse.Result.Labels)
	}
}

func TestStatefulUDTConstructorRejectsInvalidFieldArguments(t *testing.T) {
	for name, constructor := range map[string]string{
		"unknown field":          `marker.new(missing = 1)`,
		"duplicate field":        `marker.new("first", title = "second")`,
		"too many arguments":     `marker.new("first", 2, 3)`,
		"positional after named": `marker.new(title = "first", 2)`,
	} {
		t.Run(name, func(t *testing.T) {
			response := Compile(context.Background(), CompileRequest{
				SourceCode: `//@version=5
indicator("Invalid UDT")
type marker
    string title = "default"
    float price = 1
marker current = ` + constructor,
				Candles: []Candle{{Time: 100, High: 7}},
			})
			if len(response.Errors) == 0 {
				t.Fatalf("invalid constructor compiled: %s", constructor)
			}
		})
	}
}

func TestSubmittedPivotHiloMigratesToPineV6CommonRuntime(t *testing.T) {
	candles := make([]Candle, 180)
	for index := range candles {
		center := 100 + math.Sin(float64(index)*0.31)*9 + math.Sin(float64(index)*0.07)*4
		closeValue := center + math.Sin(float64(index)*0.83)*0.6
		candles[index] = Candle{
			Time:   int64(100 + index*3600),
			Open:   center,
			High:   center + 1.4,
			Low:    center - 1.4,
			Close:  closeValue,
			Volume: 100 + float64(index%17)*10,
		}
	}
	response := Compile(context.Background(), CompileRequest{
		ScriptID:   "submitted-pivot-hilo-v6",
		SourceCode: pivotHiloR54V6Source,
		Candles:    candles,
		InputOverrides: map[string]InputValue{
			"leftStrength":    2,
			"rightStrength":   2,
			"fastMALength":    5,
			"slowMALength":    8,
			"showMAs":         true,
			"showSwingLabels": true,
		},
	})
	if len(response.Errors) != 0 {
		t.Fatalf("submitted v6 Pivot Hilo compile errors: %+v", response.Errors)
	}
	if len(response.UnsupportedFeatures) != 1 || response.UnsupportedFeatures[0] != "alert event delivery" {
		t.Fatalf("submitted v6 Pivot Hilo unsupported features: %+v", response.UnsupportedFeatures)
	}
	if response.Meta.Version != 6 ||
		response.Meta.Name != "Pivot Hilo Support n Resistance Levels R5.4" ||
		response.Meta.ShortTitle != "PVTLVLS R5.4" ||
		!response.Meta.Overlay {
		t.Fatalf("submitted v6 Pivot Hilo metadata = %+v", response.Meta)
	}
	if len(ExtractInputs(pivotHiloR54V6Source)) < 20 {
		t.Fatalf("submitted v6 Pivot Hilo input schema is incomplete")
	}
	if len(response.Result.Series) < 4 {
		t.Fatalf("submitted v6 Pivot Hilo series = %d, labels = %+v", len(response.Result.Series), response.Result.Labels)
	}
	foundMutableLevel := false
	for _, series := range response.Result.Series {
		if strings.HasPrefix(series.Key, "stateful:line:") && len(series.Data) == 2 &&
			series.Data[1].Time > series.Data[0].Time {
			foundMutableLevel = true
		}
	}
	if !foundMutableLevel {
		t.Fatalf("submitted v6 Pivot Hilo emitted no mutable S/R line: %+v", response.Result.Series)
	}
	if len(response.Result.Labels) < 4 {
		t.Fatalf("submitted v6 Pivot Hilo labels = %+v", response.Result.Labels)
	}
	foundSwing := false
	for _, label := range response.Result.Labels {
		switch label.Text {
		case "HH", "LH", "HL", "LL":
			foundSwing = true
		}
	}
	if !foundSwing {
		t.Fatalf("submitted v6 Pivot Hilo emitted no swing classification: %+v", response.Result.Labels)
	}

	idealResponse := Compile(context.Background(), CompileRequest{
		ScriptID:   "submitted-pivot-hilo-v6-ideal",
		SourceCode: pivotHiloR54V6Source,
		Candles:    candles,
		InputOverrides: map[string]InputValue{
			"leftStrength":    2,
			"rightStrength":   2,
			"fastMALength":    5,
			"slowMALength":    8,
			"idealOnly":       true,
			"showSwingLabels": true,
		},
	})
	if len(idealResponse.Errors) != 0 || len(idealResponse.Result.Labels) < 4 {
		t.Fatalf("submitted v6 Pivot Hilo ideal-pivot response = %+v", idealResponse)
	}
}

func TestStatefulFunctionCallSitesKeepIndependentTAHistory(t *testing.T) {
	source := `//@version=6
indicator("Function call-site history")
smooth(float value, int length) =>
    ta.ema(value, length)
fast = smooth(close, 2)
slow = smooth(close * 10, 3)
plot(fast, "Fast")
plot(slow, "Slow")`
	response := Compile(context.Background(), CompileRequest{
		SourceCode: source,
		Candles: []Candle{
			{Time: 100, Close: 1},
			{Time: 200, Close: 2},
			{Time: 300, Close: 3},
			{Time: 400, Close: 4},
		},
	})
	if len(response.Errors) != 0 {
		t.Fatalf("function call-site compile errors: %+v", response.Errors)
	}
	lastValues := map[string]float64{}
	for _, series := range response.Result.Series {
		if len(series.Data) != 0 {
			lastValues[series.Key] = series.Data[len(series.Data)-1].Value
		}
	}
	var fast, slow float64
	for key, value := range lastValues {
		switch {
		case key == "Fast" || strings.Contains(key, ":Fast"):
			fast = value
		case key == "Slow" || strings.Contains(key, ":Slow"):
			slow = value
		}
	}
	// ta.ema seeds with the simple average of the first length values, as
	// measured on TradingView: fast (2) = 1.5, 2.5, 3.5; slow (3) = 20, 30.
	if math.Abs(fast-3.5) > 1e-9 {
		t.Fatalf("fast call-site EMA = %.12f, series = %+v", fast, response.Result.Series)
	}
	if math.Abs(slow-30) > 1e-9 {
		t.Fatalf("slow call-site EMA = %.12f, series = %+v", slow, response.Result.Series)
	}
}

func TestStatefulPineV6RequiresExplicitBooleanConditions(t *testing.T) {
	source := func(version int) string {
		return fmt.Sprintf(`//@version=%d
indicator("Boolean version")
type marker
    bool active
if close
    label.new(bar_index, high, "numeric")`, version)
	}
	v6 := Compile(context.Background(), CompileRequest{
		SourceCode: source(6),
		Candles:    []Candle{{Time: 100, High: 2, Close: 1}},
	})
	if len(v6.Errors) == 0 || !strings.Contains(v6.Errors[0].Message, "expects bool") {
		t.Fatalf("Pine v6 numeric condition response = %+v", v6)
	}
	v5 := Compile(context.Background(), CompileRequest{
		SourceCode: source(5),
		Candles:    []Candle{{Time: 100, High: 2, Close: 1}},
	})
	if len(v5.Errors) != 0 || len(v5.Result.Labels) != 1 {
		t.Fatalf("Pine v5 implicit numeric condition response = %+v", v5)
	}
}

func TestStatefulPineV6UsesLazyLogicalEvaluation(t *testing.T) {
	source := func(version int) string {
		return fmt.Sprintf(`//@version=%d
indicator("Lazy logical")
var values = array.new<float>(0)
safe = values.size() != 0 and values.get(0) > 0
if safe
    label.new(bar_index, high, "value")`, version)
	}
	v6 := Compile(context.Background(), CompileRequest{
		SourceCode: source(6),
		Candles:    []Candle{{Time: 100, High: 2}},
	})
	if len(v6.Errors) != 0 {
		t.Fatalf("Pine v6 lazy condition response = %+v", v6)
	}
	v5 := Compile(context.Background(), CompileRequest{
		SourceCode: source(5),
		Candles:    []Candle{{Time: 100, High: 2}},
	})
	if len(v5.Errors) == 0 || !strings.Contains(v5.Errors[0].Message, "out of bounds") {
		t.Fatalf("Pine v5 strict condition response = %+v", v5)
	}
}

func TestStatefulColorCastNAProducesNA(t *testing.T) {
	expression, err := parseStatefulExpression("color(na)")
	if err != nil {
		t.Fatal(err)
	}
	vm := newStatefulVM(context.Background(), &statefulProgram{}, CompileRequest{}, []Candle{{Time: 1}})
	value, err := vm.evaluate(expression, vm.global)
	if err != nil {
		t.Fatal(err)
	}
	if value.kind != statefulValueNA {
		t.Fatalf("color(na) = %#v, want na", value)
	}
}

func TestExtractMetaReadsPositionalShortTitle(t *testing.T) {
	meta := ExtractMeta(`//@version=5
indicator("Main title", "Short title", overlay=true)
plot(close)`)
	if meta.Name != "Main title" || meta.ShortTitle != "Short title" || !meta.Overlay {
		t.Fatalf("metadata = %+v", meta)
	}
}

func TestExtractMetaPreservesPositionalIndicatorProperties(t *testing.T) {
	meta := ExtractMeta(`//@version=6
indicator("Main", "Short", true, format.percent, 3, scale.left, 250, "1D", false, true, 100, 200, 300, 400, 50, false, false)
plot(close)`)
	if meta.Name != "Main" || meta.ShortTitle != "Short" || !meta.Overlay || meta.Timeframe != "1D" || meta.Version != 6 {
		t.Fatalf("resolved metadata = %+v", meta)
	}
	wants := map[string]any{
		"title":                "Main",
		"shorttitle":           "Short",
		"overlay":              true,
		"format":               "format.percent",
		"precision":            3,
		"scale":                "scale.left",
		"max_bars_back":        250,
		"timeframe":            "1D",
		"timeframe_gaps":       false,
		"explicit_plot_zorder": true,
		"max_lines_count":      100,
		"max_labels_count":     200,
		"max_boxes_count":      300,
		"calc_bars_count":      400,
		"max_polylines_count":  50,
		"dynamic_requests":     false,
		"behind_chart":         false,
	}
	for key, want := range wants {
		if got := meta.Properties[key]; got != want {
			t.Fatalf("property %s = %#v, want %#v (all: %+v)", key, got, want, meta.Properties)
		}
	}
}

func TestExtractMetaMapsLegacyStudyResolution(t *testing.T) {
	meta := ExtractMeta(`//@version=4
study("Legacy", "L", false, format.price, 2, scale.right, 100, "60", false)
plot(close)`)
	if meta.Timeframe != "60" || meta.Properties["resolution"] != "60" || meta.Properties["resolution_gaps"] != false {
		t.Fatalf("legacy metadata = %+v", meta)
	}
}

func TestStatefulObjectLimitsSupportPositionalDeclarationArguments(t *testing.T) {
	program, err := parseStatefulProgram(`//@version=6
indicator("Limits", "L", true, format.inherit, 2, scale.right, 0, "", true, false, 12, 13, 14)
type marker
    bool active
`)
	if err != nil {
		t.Fatal(err)
	}
	if program.maxLines != 12 || program.maxLabels != 13 || program.maxBoxes != 14 {
		t.Fatalf("object limits = lines:%d labels:%d boxes:%d", program.maxLines, program.maxLabels, program.maxBoxes)
	}
	defaults, err := parseStatefulProgram(`indicator("Defaults")
type marker
    bool active`)
	if err != nil {
		t.Fatal(err)
	}
	if defaults.maxLines != 50 || defaults.maxLabels != 50 || defaults.maxBoxes != 50 {
		t.Fatalf("default object limits = lines:%d labels:%d boxes:%d", defaults.maxLines, defaults.maxLabels, defaults.maxBoxes)
	}
}

func TestCompileRejectsUnimplementedDeclarationExecutionProperties(t *testing.T) {
	for name, source := range map[string]string{
		"timeframe":        `indicator("HTF", timeframe="D"); plot(close)`,
		"timeframe gaps":   `indicator("Gaps", timeframe_gaps=false); plot(close)`,
		"calc bars count":  `indicator("Window", calc_bars_count=100); plot(close)`,
		"dynamic requests": `indicator("Requests", dynamic_requests=false); plot(close)`,
	} {
		t.Run(name, func(t *testing.T) {
			response := Compile(context.Background(), CompileRequest{
				SourceCode: source,
				Candles:    []Candle{{Time: 60, Open: 1, High: 2, Low: 0, Close: 1}},
			})
			if len(response.Errors) == 0 {
				t.Fatalf("property compiled without a compatibility diagnostic: %+v", response)
			}
		})
	}
}

func TestCompileReportsPineVersionCompatibilityBoundary(t *testing.T) {
	for name, source := range map[string]string{
		"missing annotation": `indicator("Legacy default")
plot(close)`,
		"legacy version": `//@version=4
study("Legacy")
plot(close)`,
		"v6 subset": `//@version=6
indicator("Current")
plot(close)`,
	} {
		t.Run(name, func(t *testing.T) {
			response := Compile(t.Context(), CompileRequest{
				SourceCode: source,
				Candles:    []Candle{{Time: 60, Close: 1}},
			})
			if len(response.Errors) != 0 || len(response.Warnings) == 0 {
				t.Fatalf("version compatibility response = %+v", response)
			}
		})
	}

	response := Compile(t.Context(), CompileRequest{
		SourceCode: `//@version=7
indicator("Future")
plot(close)`,
		Candles: []Candle{{Time: 60, Close: 1}},
	})
	if len(response.Errors) == 0 || len(response.UnsupportedFeatures) == 0 {
		t.Fatalf("future Pine version compiled silently: %+v", response)
	}
}
