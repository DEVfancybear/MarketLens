package pineruntime

import (
	"context"
	"testing"
)

// line.new and box.new outputs are marked as drawings so the chart strokes
// them with TradingView's drawing dashes, and a box carries its outline:
// Pine's default border is color.blue, width 1, solid; border_color = na has
// none. Both engines.
func TestDrawingsCarryKindAndBoxBorderOnBothEngines(t *testing.T) {
	candles := sampleCandles(20)
	body := `if barstate.islast
    line.new(bar_index - 10, close, bar_index, close, color = color.red, width = 2, style = line.style_dotted)
    box.new(bar_index - 10, high, bar_index - 2, low, border_color = color.purple, border_width = 2, border_style = line.style_dashed, bgcolor = na)
    box.new(bar_index - 9, high, bar_index - 3, low)
    box.new(bar_index - 8, high, bar_index - 4, low, na, bgcolor = color.teal)
`
	for _, tc := range []struct{ name, source string }{
		{"vector", "//@version=6\nindicator(\"drawings\", overlay = true)\n" + body},
		// array state forces the stateful VM.
		{"stateful", "//@version=6\nindicator(\"drawings\", overlay = true)\nvar a = array.new_float()\narray.push(a, close)\n" + body},
	} {
		resp := Compile(context.Background(), CompileRequest{SourceCode: tc.source, Candles: candles})
		if len(resp.Errors) > 0 {
			t.Fatalf("%s: compile errors %+v", tc.name, resp.Errors)
		}
		var lines []IndicatorSeries
		var boxes []IndicatorSeries
		for _, series := range resp.Result.Series {
			switch series.Drawing {
			case "line":
				lines = append(lines, series)
			case "box":
				boxes = append(boxes, series)
			}
		}
		if len(lines) != 1 || len(boxes) != 3 {
			t.Fatalf("%s: drawings lines=%d boxes=%d, want 1 and 3: %+v", tc.name, len(lines), len(boxes), resp.Result.Series)
		}
		if lines[0].LineStyle == nil || *lines[0].LineStyle != 1 || lines[0].LineWidth == nil || *lines[0].LineWidth != 2 {
			t.Fatalf("%s: line.new style/width = %v/%v, want dotted/2", tc.name, lines[0].LineStyle, lines[0].LineWidth)
		}
		want := []*DrawingBorder{
			{Color: namedColors["purple"], Width: 2, Style: 2},
			{Color: namedColors["blue"], Width: 1, Style: 0},
			nil,
		}
		for index, box := range boxes {
			got, expected := box.Border, want[index]
			if (got == nil) != (expected == nil) || got != nil && *got != *expected {
				t.Fatalf("%s: box %d border = %+v, want %+v", tc.name, index, got, expected)
			}
		}
	}
}
