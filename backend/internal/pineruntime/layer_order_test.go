package pineruntime

import (
	"context"
	"strings"
	"testing"
)

// TradingView paints a Pine script's outputs as fills, then plots, then hlines,
// whatever the call order (measured 2026-12-11: an opaque area plot covers an
// hline fill declared after it, a 3 px hline covers an 8 px plot declared after
// it, and a plot declared before fill(p1, p2) stays over that fill). The
// frontend paints series in result order, so the result order is that order.
func TestPineOutputsArePaintedFillsThenPlotsThenHlines(t *testing.T) {
	const body = `
plot(70, "Under", color.orange, 8)
h1 = hline(70, "H1", color.blue, hline.style_solid, 3)
h2 = hline(30, "H2", color.blue, hline.style_solid, 3)
fill(h1, h2, color.new(color.red, 50))
plot(30, "Over", color.fuchsia, 8)
`
	cases := []struct {
		name   string
		source string
	}{
		{name: "vector", source: "//@version=6\nindicator(\"Layers\")" + body},
		{name: "stateful", source: "//@version=6\nindicator(\"Layers\")\nlevels = array.new_float()\narray.push(levels, 1)\n" + body +
			"p1 = plot(45, \"P1\", color.aqua)\np2 = plot(40, \"P2\", color.aqua)\nplot(42, \"Mid\", color.maroon, 6)\nfill(p1, p2, color.yellow)\n"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			resp := Compile(context.Background(), CompileRequest{ScriptID: "layers", SourceCode: tc.source, Candles: sampleCandles(30)})
			if len(resp.Errors) > 0 {
				t.Fatalf("compile errors: %+v", resp.Errors)
			}
			layer := func(series IndicatorSeries) int {
				title := series.Key[strings.LastIndex(series.Key, ":")+1:]
				switch title {
				case "H1", "H2":
					return 2
				case "Under", "Over", "P1", "P2", "Mid":
					return 1
				}
				if series.Type == "baselineFill" {
					return 0
				}
				t.Fatalf("unexpected series %q (%s)", series.Key, series.Type)
				return -1
			}
			keys := []string{}
			last, fills := 0, 0
			for _, series := range resp.Result.Series {
				keys = append(keys, series.Key)
				current := layer(series)
				if current < last {
					t.Fatalf("paint order = %v, want fills, plots, hlines", keys)
				}
				if current == 0 {
					fills++
				}
				last = current
			}
			if fills == 0 || last != 2 {
				t.Fatalf("paint order = %v, want fills, plots and hlines", keys)
			}
		})
	}
}
