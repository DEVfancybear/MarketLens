package pineruntime

import (
	"context"
	"fmt"
	"reflect"
	"slices"
	"strings"
	"testing"
)

func bandFillSummary(series []IndicatorSeries) []string {
	out := []string{}
	for _, item := range series {
		if item.Band == nil {
			continue
		}
		points := []string{}
		for _, point := range item.Data {
			base := "-"
			if point.Base != nil {
				base = fmt.Sprint(*point.Base)
			}
			text := fmt.Sprintf("%g/%s/%s", point.Value, base, *point.Color)
			if slices.Contains(item.SecondEdge, point.Time) {
				text = fmt.Sprintf("-/%g/%s", point.Value, *point.Color)
			}
			points = append(points, text)
		}
		end := ""
		if item.BandEndColor != nil {
			end = " end " + *item.BandEndColor
		}
		out = append(out, strings.Join(points, " ")+end)
	}
	return out
}

// fill(plot1, plot2) is an area between both plots on both engines: runs split
// at na bars, each vertex carries both edges and its bar's colour, and a run
// stopped by an na bar ends with that bar's colour (TradingView's quarter-bar
// stub, measured 2026-12-11).
func TestFillBetweenPlotsIsABandOnBothEngines(t *testing.T) {
	const body = `a = plot(bar_index % 2 == 0 ? 70 : 50, "A")
b = plot(bar_index == 3 ? na : 30, "B")
fill(a, b, bar_index % 2 == 0 ? color.rgb(255, 0, 0) : color.rgb(0, 0, 255, 50))
`
	want := []string{
		"70/30/#ff0000 50/30/rgba(0, 0, 255, 0.500) 70/30/#ff0000 end rgba(0, 0, 255, 0.500)",
		"70/30/#ff0000 50/30/rgba(0, 0, 255, 0.500) 70/30/#ff0000",
	}
	for name, prefix := range map[string]string{"vector": "", "stateful": "levels = array.new_float()\n"} {
		t.Run(name, func(t *testing.T) {
			source := "//@version=6\nindicator(\"Band\")\n" + prefix + body
			resp := Compile(context.Background(), CompileRequest{ScriptID: "band", SourceCode: source, Candles: sampleCandles(7)})
			if len(resp.Errors) > 0 {
				t.Fatalf("compile errors: %+v", resp.Errors)
			}
			if got := bandFillSummary(resp.Result.Series); !reflect.DeepEqual(got, want) {
				t.Fatalf("bands = %q, want %q", got, want)
			}
		})
	}
}

func TestVectorColorRGB(t *testing.T) {
	source := `//@version=6
indicator("RGB")
plot(close, "Fixed", color.rgb(255, 165, 0))
plot(close, "Faded", color.rgb(0, 0, 255, 50))
plot(close, "Bars", color.rgb(bar_index * 10, 0, 0))
`
	resp := Compile(context.Background(), CompileRequest{ScriptID: "rgb", SourceCode: source, Candles: sampleCandles(3)})
	if len(resp.Errors) > 0 {
		t.Fatalf("compile errors: %+v", resp.Errors)
	}
	colors := map[string][]string{}
	for _, series := range resp.Result.Series {
		for _, point := range series.Data {
			color := series.Color
			if point.Color != nil {
				color = *point.Color
			}
			colors[series.Key] = append(colors[series.Key], color)
		}
	}
	if got := colors["Fixed"][0]; got != "#ffa500" {
		t.Fatalf("color.rgb(255, 165, 0) = %q", got)
	}
	if got := colors["Faded"][0]; got != "rgba(0, 0, 255, 0.500)" {
		t.Fatalf("color.rgb(0, 0, 255, 50) = %q", got)
	}
	if got := colors["Bars"]; !reflect.DeepEqual(got, []string{"#000000", "#0a0000", "#140000"}) {
		t.Fatalf("per-bar color.rgb = %q", got)
	}
	if got := resolveColor("color.rgb(0, 128, 255)", "#2962ff"); got != "#0080ff" {
		t.Fatalf("input default color.rgb = %q", got)
	}
}

// A saved script stores bar 0's fill colour as its Style default; a fill
// coloured per bar must keep its colours, while a one-colour fill still takes
// the Style colour (seen on production 2026-12-11: the whole band was red).
func TestFillStyleColourKeepsPerBarColours(t *testing.T) {
	const body = `a = plot(bar_index % 2 == 0 ? 70 : 50, "A")
b = plot(30, "B")
fill(a, b, bar_index % 2 == 0 ? color.rgb(255, 0, 0) : color.rgb(0, 0, 255))
fill(a, b, color.green)
`
	styles := map[string]InputValue{"fill:1.color": "#ff0000", "fill:2.color": "#ffff00"}
	want := []string{
		"70/30/#ff0000 50/30/#0000ff 70/30/#ff0000",
		"70/30/#ffff00 50/30/#ffff00 70/30/#ffff00",
	}
	for name, prefix := range map[string]string{"vector": "", "stateful": "levels = array.new_float()\n"} {
		t.Run(name, func(t *testing.T) {
			source := "//@version=6\nindicator(\"Band style\")\n" + prefix + body
			resp := Compile(context.Background(), CompileRequest{ScriptID: "band-style", SourceCode: source, Candles: sampleCandles(3), StyleOverrides: styles})
			if len(resp.Errors) > 0 {
				t.Fatalf("compile errors: %+v", resp.Errors)
			}
			if got := bandFillSummary(resp.Result.Series); !reflect.DeepEqual(got, want) {
				t.Fatalf("bands = %q, want %q", got, want)
			}
		})
	}
}

// fillgaps = true (measured on TradingView's own painter 2026-12-22): one area
// over the bars without a value, whose edges join the values of their own plot;
// after a value comes the colour of the next bar, even if that one has no value.
func TestFillAcrossGaps(t *testing.T) {
	const plots = `first = array.from(1.0, 2, na, na, 5, na, 7, na)
second = array.from(na, 20.0, na, 40, na, na, 70, na)
colors = array.from(#000000, #111111, #222222, #333333, #444444, #555555, #666666, #777777)
a = plot(first.get(bar_index))
b = plot(second.get(bar_index))
`
	for call, want := range map[string][]string{
		"fill(a, b, colors.get(bar_index), fillgaps = true)": {
			"1/-/#000000 2/20/#111111 -/40/#222222 5/-/#444444 7/70/#555555 end #777777",
		},
		"fill(a, b, #ff0000, \"Sky\", true, 1000, true)": {
			"1/-/#ff0000 2/20/#ff0000 -/40/#ff0000 5/-/#ff0000 7/70/#ff0000 end #ff0000",
		},
		"fill(a, b, colors.get(bar_index), fillgaps = false)": {"2/20/#111111 end #222222", "7/70/#666666 end #777777"},
		"fill(a, b, bar_index == 2 ? na : #ff0000, fillgaps = true, show_last = 7)": {
			"1/-/rgba(0, 0, 0, 0) 2/20/#ff0000 -/40/rgba(0, 0, 0, 0) 5/-/#ff0000 7/70/#ff0000 end #ff0000",
		},
	} {
		if got := bandFillSummary(compilePine(t, plots+call, sampleCandles(8)).Series); !reflect.DeepEqual(got, want) {
			t.Errorf("%s:\n got %q\nwant %q", call, got, want)
		}
	}

	// A gradient follows the same rule: the bar after a value has its colours.
	series := compilePine(t, plots+"fill(a, b, bar_index + 100, bar_index, #ff0000, colors.get(bar_index), fillgaps = true)", sampleCandles(8)).Series
	if len(series) < 2 || series[1].Type != "gradient" || series[1].BandEnd == nil {
		t.Fatalf("series = %+v", series)
	}
	got := []string{}
	for _, point := range append(slices.Clone(series[1].Data), *series[1].BandEnd) {
		got = append(got, fmt.Sprintf("%g/%g/%s", point.Value, *point.Base, *point.Color))
	}
	if want := []string{"100/0/#000000", "101/1/#111111", "102/2/#222222", "104/4/#444444", "105/5/#555555", "107/7/#777777"}; !reflect.DeepEqual(got, want) {
		t.Errorf("gradient = %q, want %q", got, want)
	}

	// Levels have no gaps: fillgaps, the sixth argument there, changes nothing.
	levels := "a = hline(1)\nb = hline(2)\nif barstate.isfirst\n    array.new_float()\n"
	plain, gaps := compilePine(t, levels+"fill(a, b, #ff0000)", sampleCandles(8)), compilePine(t, levels+"fill(a, b, #ff0000, \"Zone\", true, true)", sampleCandles(8))
	if len(plain.Series) != 3 || !reflect.DeepEqual(plain.Series[0], gaps.Series[0]) {
		t.Errorf("fill between levels: %+v, with fillgaps %+v", plain.Series[0], gaps.Series[0])
	}
}

// An area on the last bar alone is painted if the fill has one colour.
func TestFillOfTheLastBarOnly(t *testing.T) {
	for name, prefix := range map[string]string{"vector": "", "stateful": "levels = array.new_float()\n"} {
		body := prefix + "a = plot(bar_index == 4 ? 7 : na)\nb = plot(3)\n"
		for color, want := range map[string][]string{
			"#ff0000":                                {"7/3/#ff0000 end #ff0000"},
			"bar_index % 2 == 0 ? #ff0000 : #00ff00": {},
		} {
			if got := bandFillSummary(compilePine(t, body+"fill(a, b, "+color+")", sampleCandles(5)).Series); !reflect.DeepEqual(got, want) {
				t.Errorf("%s %s: %q, want %q", name, color, got, want)
			}
		}
	}
}

func TestGradientFillOnAnotherTimeframe(t *testing.T) {
	candles := sampleIntradayCandles(2)
	response := Compile(t.Context(), CompileRequest{Candles: candles, Timeframe: "15m", SourceCode: `//@version=6
indicator("HTF", timeframe = "60", timeframe_gaps = false)
fill(plot(high), plot(low), high, low, color.red, color.blue)`})
	if len(response.Errors) > 0 || len(response.Result.Series) != 4 {
		t.Fatalf("%v, %d series", response.Errors, len(response.Result.Series))
	}
	band, gradient := response.Result.Series[0], response.Result.Series[1]
	for index, point := range band.Data {
		if other := gradient.Data[index]; other.Value != point.Value || *other.Base != *point.Base {
			t.Fatalf("bar %d: %g to %g, want %g to %g", index, other.Value, *other.Base, point.Value, *point.Base)
		}
	}
}

// One of the two colours is enough to paint the bar after a run.
func TestGradientFillEndsInOneColor(t *testing.T) {
	const source = "a = plot(bar_index == 2 ? na : high)\nb = plot(low)\nfill(a, b, high, low, %s, %s)"
	for colors, want := range map[[2]string]string{
		{"bar_index == 2 ? na : color.red", "color.blue"}:                       transparentFillColor,
		{"color.red", "bar_index == 2 ? na : color.blue"}:                       namedColors["red"],
		{"bar_index == 2 ? na : color.red", "bar_index == 2 ? na : color.blue"}: "",
	} {
		band := compilePine(t, fmt.Sprintf(source, colors[0], colors[1]), sampleCandles(4)).Series[0]
		if got := band.BandEndColor; (got == nil) != (want == "") || got != nil && *got != want {
			t.Errorf("%v: ends in %v, want %q", colors, got, want)
		}
	}
}
