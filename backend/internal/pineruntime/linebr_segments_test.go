package pineruntime

import (
	"context"
	"strings"
	"testing"
)

// plot.style_linebr on both engines: one series per run of bars with a value,
// isolated values kept as one-point segments (TradingView draws them as a
// one-bar dash, lightweight-charts draws a one-point line the same way).
func TestLineBreakPlotKeepsIsolatedValuesOnBothEngines(t *testing.T) {
	candles := sampleCandles(9)
	// value on bars 0-1, 3 (isolated), 6-8; na elsewhere
	for index := range candles {
		candles[index].Close = 95
		if index <= 1 || index == 3 || index >= 6 {
			candles[index].Close = 105
		}
	}
	plotLine := `plot(close > 100 ? close : na, "Break", color.red, 3, plot.style_linebr)`
	for _, tc := range []struct {
		name, source, keyPrefix string
	}{
		{"vector", "//@version=6\nindicator(\"linebr\")\n" + plotLine, "Break:"},
		// array state forces the stateful VM.
		{"stateful", "//@version=6\nindicator(\"linebr\")\nvar a = array.new_float()\narray.push(a, close)\n" + plotLine, "stateful:plot:"},
	} {
		resp := Compile(context.Background(), CompileRequest{SourceCode: tc.source, Candles: candles})
		if len(resp.Errors) > 0 {
			t.Fatalf("%s: compile errors %+v", tc.name, resp.Errors)
		}
		lengths := []int{}
		statusKey := ""
		for _, series := range resp.Result.Series {
			if !strings.HasPrefix(series.Key, tc.keyPrefix) || !strings.Contains(series.Key, "Break") {
				continue
			}
			lengths = append(lengths, len(series.Data))
			if statusKey == "" {
				statusKey = series.StatusLineKey
			}
			if series.StatusLineKey == "" || series.StatusLineKey != statusKey {
				t.Fatalf("%s: segments must share one status-line key: %+v", tc.name, series)
			}
		}
		if len(lengths) != 3 || lengths[0] != 2 || lengths[1] != 1 || lengths[2] != 3 {
			t.Fatalf("%s: segment lengths = %v, want [2 1 3]; series %+v", tc.name, lengths, resp.Result.Series)
		}
	}
}
