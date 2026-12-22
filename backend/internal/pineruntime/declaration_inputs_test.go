package pineruntime

import (
	"encoding/json"
	"maps"
	"testing"
)

func TestDeclarationInputs(t *testing.T) {
	const timeframe, gaps = `{"key":"indicator.timeframe","title":"Timeframe","kind":"timeframe","defaultValue":`, `{"key":"indicator.timeframe_gaps","title":"Wait for timeframe closes","kind":"bool","defaultValue":`
	const end = `,"group":"Calculation"}`
	for declaration, want := range map[string]string{
		`indicator("x")`:                 `[]`,
		`indicator("x", timeframe = "")`: `[` + timeframe + `""` + end + `]`,
		`indicator("x", timeframe = "D", timeframe_gaps = false)`:       `[` + timeframe + `"D"` + end + `,` + gaps + `false` + end + `]`,
		`indicator("x", timeframe_gaps = true)`:                         `[]`,
		`study("x", resolution = "60", resolution_gaps = true)`:         `[` + timeframe + `"60"` + end + `,` + gaps + `true` + end + `]`,
		"indicator(\"x\", timeframe = \"60\")\nn = input.int(9, \"N\")": `[{"key":"n","title":"N","kind":"int","defaultValue":9},` + timeframe + `"60"` + end + `]`,
	} {
		raw, err := json.Marshal(ExtractInputs("//@version=6\n" + declaration + "\nplot(close)"))
		if err != nil {
			t.Fatal(err)
		}
		if string(raw) != want {
			t.Errorf("%s:\n%s\nwant\n%s", declaration, raw, want)
		}
	}
}

// A value of the Inputs tab does the same as the argument in the declaration.
func TestDeclarationInputsAreUsed(t *testing.T) {
	candles := sampleIntradayCandles(6)
	run := func(declared string, inputs map[string]InputValue) map[int64]float64 {
		t.Helper()
		response := Compile(t.Context(), CompileRequest{
			SourceCode: "//@version=6\nindicator(\"HTF\", " + declared + ")\nplot(ta.sma(close, 4), \"average\")",
			Candles:    candles, Timeframe: "15m", InputOverrides: inputs,
		})
		if len(response.Errors) != 0 || len(response.Result.Series) != 1 {
			t.Fatalf("%s %v: %+v", declared, inputs, response.Errors)
		}
		values := map[int64]float64{}
		for _, point := range response.Result.Series[0].Data {
			values[point.Time] = point.Value
		}
		return values
	}
	hourly, waiting, chart := run(`timeframe = "60", timeframe_gaps = false`, nil), run(`timeframe = "60", timeframe_gaps = true`, nil), run(`timeframe = ""`, nil)
	if len(waiting) == 0 || len(hourly) <= len(waiting) || maps.Equal(hourly, chart) {
		t.Fatalf("hourly %d, waiting %d, chart %d values", len(hourly), len(waiting), len(chart))
	}
	for name, test := range map[string]struct {
		declared string
		inputs   map[string]InputValue
		want     map[int64]float64
	}{
		"another timeframe":     {`timeframe = "", timeframe_gaps = false`, map[string]InputValue{"indicator.timeframe": "60"}, hourly},
		"the chart's timeframe": {`timeframe = "60", timeframe_gaps = false`, map[string]InputValue{"indicator.timeframe": ""}, chart},
		"waits":                 {`timeframe = "60", timeframe_gaps = false`, map[string]InputValue{"indicator.timeframe_gaps": true}, waiting},
		"does not wait":         {`timeframe = "60", timeframe_gaps = true`, map[string]InputValue{"indicator.timeframe_gaps": false}, hourly},
		"the defaults":          {`timeframe = "60", timeframe_gaps = true`, map[string]InputValue{"indicator.timeframe": "60", "indicator.timeframe_gaps": true}, waiting},
		"nothing declared":      {`overlay = true`, map[string]InputValue{"indicator.timeframe": "60"}, chart},
		"a value of no use":     {`timeframe = "60", timeframe_gaps = false`, map[string]InputValue{"indicator.timeframe": 5.0, "indicator.timeframe_gaps": "x"}, hourly},
	} {
		if got := run(test.declared, test.inputs); !maps.Equal(got, test.want) {
			t.Errorf("%s: %d values, want %d", name, len(got), len(test.want))
		}
	}
}
