package pineruntime

import (
	"context"
	"fmt"
	"reflect"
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
			points = append(points, fmt.Sprintf("%g/%g/%s", point.Value, *point.Base, *point.Color))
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
