package pineruntime

import (
	"context"
	"math"
	"strings"
	"testing"
)

// The % operator and the one-argument math.* functions give the same values
// on both engines (the vector engine used to reject "%" and math.floor).
func TestModuloAndUnaryMathMatchOnBothEngines(t *testing.T) {
	candles := sampleCandles(8)
	body := `plot(bar_index % 3, "Mod")
plot(-7 % 3, "NegMod")
plot(bar_index % 0, "ModZero")
plot(math.floor(bar_index / 2), "Floor")
plot(math.ceil(bar_index / 2), "Ceil")
plot(math.sign(bar_index - 3), "Sign")
plot(bar_index - math.floor(bar_index / 4) * 4 == 0 ? 1.0 : na, "Every4", style = plot.style_linebr)
`
	want := map[string][]float64{
		"Mod":     {0, 1, 2, 0, 1, 2, 0, 1},
		"NegMod":  {-1, -1, -1, -1, -1, -1, -1, -1},
		"ModZero": {},
		"Floor":   {0, 0, 1, 1, 2, 2, 3, 3},
		"Ceil":    {0, 1, 1, 2, 2, 3, 3, 4},
		"Sign":    {-1, -1, -1, 0, 1, 1, 1, 1},
	}
	for _, tc := range []struct{ name, source string }{
		{"vector", "//@version=6\nindicator(\"math\")\n" + body},
		// array state forces the stateful VM.
		{"stateful", "//@version=6\nindicator(\"math\")\nvar a = array.new_float()\narray.push(a, close)\n" + body},
	} {
		resp := Compile(context.Background(), CompileRequest{SourceCode: tc.source, Candles: candles})
		if len(resp.Errors) > 0 {
			t.Fatalf("%s: compile errors %+v", tc.name, resp.Errors)
		}
		got := map[string][]float64{}
		every4Segments := 0
		for _, series := range resp.Result.Series {
			for title := range want {
				if strings.HasSuffix(series.Key, ":"+title) || series.Key == title {
					for _, point := range series.Data {
						got[title] = append(got[title], point.Value)
					}
				}
			}
			if strings.Contains(series.Key, "Every4") {
				every4Segments++
			}
		}
		for title, values := range want {
			if len(got[title]) != len(values) {
				t.Fatalf("%s: %s = %v, want %v", tc.name, title, got[title], values)
			}
			for index, value := range values {
				if math.Abs(got[title][index]-value) > 1e-9 {
					t.Fatalf("%s: %s = %v, want %v", tc.name, title, got[title], values)
				}
			}
		}
		if every4Segments != 2 {
			t.Fatalf("%s: Every4 linebr segments = %d, want 2 isolated values (bars 0 and 4)", tc.name, every4Segments)
		}
	}
}
