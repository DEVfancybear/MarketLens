package pineruntime

import (
	"context"
	"strings"
	"testing"
)

// TradingView labels the price scale with plot values only: hline() levels get
// no label, and a linebr plot keeps one label at its last non-na value
// (measured 2026-12-10, Better RSI on OANDA:XAUUSD 4h). Both engines.
func TestPriceScaleLabelsFollowTradingViewOnBothEngines(t *testing.T) {
	candles := sampleCandles(9)
	// value on bars 0-1 and 3, na on the last bars
	for index := range candles {
		candles[index].Close = 95
		if index <= 1 || index == 3 {
			candles[index].Close = 105
		}
	}
	body := "h70 = hline(70, \"High\")\n" +
		`plot(close > 100 ? close : na, "Break", color.red, 3, plot.style_linebr)`
	for _, tc := range []struct{ name, source string }{
		{"vector", "//@version=6\nindicator(\"labels\")\n" + body},
		// array state forces the stateful VM.
		{"stateful", "//@version=6\nindicator(\"labels\")\nvar a = array.new_float()\narray.push(a, close)\n" + body},
	} {
		resp := Compile(context.Background(), CompileRequest{SourceCode: tc.source, Candles: candles})
		if len(resp.Errors) > 0 {
			t.Fatalf("%s: compile errors %+v", tc.name, resp.Errors)
		}
		hlines, labelled, segments := 0, []int{}, 0
		for _, series := range resp.Result.Series {
			switch {
			case strings.Contains(series.Key, "High"):
				hlines++
				if series.LastValueVisible == nil || *series.LastValueVisible {
					t.Fatalf("%s: hline must have no price-scale label: %+v", tc.name, series)
				}
			case strings.Contains(series.Key, "Break"):
				if series.LastValueVisible == nil || *series.LastValueVisible {
					labelled = append(labelled, segments)
				}
				segments++
			}
		}
		if hlines != 1 {
			t.Fatalf("%s: hlines = %d, want 1", tc.name, hlines)
		}
		if segments != 2 || len(labelled) != 1 || labelled[0] != 1 {
			t.Fatalf("%s: labelled linebr segments = %v of %d, want only the last of 2", tc.name, labelled, segments)
		}
	}
}
