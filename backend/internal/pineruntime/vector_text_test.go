package pineruntime

import (
	"context"
	"testing"
)

// A string variable built with str.tostring / str.format holds one text per
// bar, as in Pine: labels created on older bars keep that bar's value.
func TestVectorTextVariablesArePerBar(t *testing.T) {
	source := `//@version=6
indicator("Per-bar text", overlay=true)
txt = "C=" + str.tostring(close, "#.##")
msg = str.format("{0} | {1}", txt, close > open ? "up" : "down")
if close > 0
    label.new(bar_index, high, msg)
`
	candles := []Candle{
		{Time: 60, Open: 2, High: 3, Low: 1, Close: 1.234},
		{Time: 120, Open: 1, High: 3, Low: 1, Close: 2.5},
		{Time: 180, Open: 3, High: 4, Low: 2, Close: 3.456},
	}
	result := Compile(context.Background(), CompileRequest{ScriptID: "per-bar-text", SourceCode: source, Candles: candles})
	if len(result.Errors) != 0 {
		t.Fatalf("errors: %+v", result.Errors)
	}
	want := []string{"C=1.23 | down", "C=2.5 | up", "C=3.46 | up"}
	if len(result.Result.Labels) != len(want) {
		t.Fatalf("labels = %+v", result.Result.Labels)
	}
	for index, label := range result.Result.Labels {
		if label.Text != want[index] {
			t.Errorf("label %d = %q, want %q", index, label.Text, want[index])
		}
	}
}
