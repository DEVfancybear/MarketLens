package pineruntime

import (
	"context"
	"strings"
	"testing"
)

// The chart draws plot() lines with TradingView's plot renderer and every
// other line (hline, line.new) with butt caps, so the runtime marks plot
// outputs. Width and linestyle follow the script (TradingView draws
// linewidth=8 as 8 px and reads Pine v6 plot.linestyle_*), on both engines;
// line.new(width = 8) is 8 px too (the vector engine used to clamp it to 4).
func TestPlotSeriesCarryPlotFlagWidthAndLineStyleOnBothEngines(t *testing.T) {
	candles := sampleCandles(12)
	body := `plot(close, "Wide", color.red, 8, linestyle = plot.linestyle_dashed)
plot(close, "Dots", color.blue, linewidth = 2, linestyle = plot.linestyle_dotted)
hline(100, "Level")
if barstate.islast
    line.new(bar_index - 3, close, bar_index, close, width = 8)
`
	for _, tc := range []struct{ name, source string }{
		{"vector", "//@version=6\nindicator(\"contract\")\n" + body},
		// array state forces the stateful VM.
		{"stateful", "//@version=6\nindicator(\"contract\")\nvar a = array.new_float()\narray.push(a, close)\n" + body},
	} {
		resp := Compile(context.Background(), CompileRequest{SourceCode: tc.source, Candles: candles})
		if len(resp.Errors) > 0 {
			t.Fatalf("%s: compile errors %+v", tc.name, resp.Errors)
		}
		found := map[string]IndicatorSeries{}
		for _, series := range resp.Result.Series {
			switch {
			case strings.Contains(series.Key, "Wide"):
				found["wide"] = series
			case strings.Contains(series.Key, "Dots"):
				found["dots"] = series
			case series.ExtendToVisibleRange != nil && *series.ExtendToVisibleRange:
				found["hline"] = series
			case series.Type == "line":
				found["drawing"] = series
			}
		}
		wide, dots := found["wide"], found["dots"]
		if wide.Plot == nil || !*wide.Plot || dots.Plot == nil || !*dots.Plot {
			t.Fatalf("%s: plot outputs must carry plot=true: %+v", tc.name, resp.Result.Series)
		}
		if wide.LineWidth == nil || *wide.LineWidth != 8 || wide.LineStyle == nil || *wide.LineStyle != 2 {
			t.Fatalf("%s: wide plot width/style = %v/%v, want 8/2 (dashed)", tc.name, wide.LineWidth, wide.LineStyle)
		}
		if dots.LineStyle == nil || *dots.LineStyle != 1 {
			t.Fatalf("%s: dotted plot style = %v, want 1", tc.name, dots.LineStyle)
		}
		if drawing := found["drawing"]; drawing.LineWidth == nil || *drawing.LineWidth != 8 {
			t.Fatalf("%s: line.new width = %v, want 8", tc.name, drawing.LineWidth)
		}
		for _, name := range []string{"hline", "drawing"} {
			series, ok := found[name]
			if !ok {
				t.Fatalf("%s: no %s series in %+v", tc.name, name, resp.Result.Series)
			}
			if series.Plot != nil {
				t.Fatalf("%s: %s must not be marked as a plot: %+v", tc.name, name, series)
			}
		}
	}
}
