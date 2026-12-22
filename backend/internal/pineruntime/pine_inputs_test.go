package pineruntime

import (
	"context"
	"fmt"
	"testing"
)

func TestInputDefinitions(t *testing.T) {
	for _, test := range []struct{ version, call, want string }{
		{"6", `input.int(5, "Len", 1, 20, 2, "tip", "row", "Group")`, "int Len 5 1..20/2 [] tip row Group"},
		{"6", `input.int(5, "Len", [5, 10], "tip")`, "int Len 5 -..-/- [5 10] tip  "},
		{"6", `input.float(0.5, "Factor", step = 0.1)`, "float Factor 0.5 -..-/0.1 []   "},
		{"6", `input.string("b", "Pick", ["a", "b"], group = "G")`, "string Pick b -..-/- [a b]   G"},
		{"6", `input.enum(Mode.slow, "Mode")`, "string Mode Slow mode -..-/- [Fast mode Slow mode off]   "},
		{"6", `input.enum(Mode.off, "Mode", [Mode.off, Mode.fast])`, "string Mode off -..-/- [off Fast mode]   "},
		{"6", `input.time(timestamp("2024-01-02"), "From")`, "string From 2024-01-02 00:00 +0000 -..-/- []   "},
		{"6", `input.time(timestamp(2024, 1, 2, 9, 30), "From")`, "string From 2024-01-02 09:30 -..-/- []   "},
		{"6", `input.price(100, "Level")`, "float Level 100 -..-/- []   "},
		{"6", `input(14, "Length", "tip")`, "int Length 14 -..-/- [] tip  "},
		{"4", `input(14, "Length", input.integer, 1, 50)`, "int Length 14 1..50/- []   "},
		{"4", `input(1, "Factor", input.float)`, "float Factor 1 -..-/- []   "},
	} {
		source := "//@version=" + test.version + "\nindicator(\"Inputs\")\nenum Mode\n    fast = \"Fast mode\"\n    slow = \"Slow mode\"\n    off\nvalue = " + test.call + "\nplot(close)"
		inputs := ExtractInputs(source)
		if len(inputs) != 1 {
			t.Errorf("%s: %d inputs", test.call, len(inputs))
			continue
		}
		in := inputs[0]
		limit := func(value *float64) string {
			if value == nil {
				return "-"
			}
			return fmt.Sprint(*value)
		}
		got := fmt.Sprintf("%s %s %v %s..%s/%s %v %s %s %s", in.Kind, in.Title, in.DefaultValue, limit(in.Min), limit(in.Max), limit(in.Step), in.Options, in.Tooltip, in.Inline, in.Group)
		if got != test.want {
			t.Errorf("%s:\n got %q\nwant %q", test.call, got, test.want)
		}
	}
}

// The settings send every value back, also the ones nobody changed.
func TestInputValuesFromTheSettings(t *testing.T) {
	source := `//@version=6
indicator("Settings")
enum Mode
    fast = "Fast mode"
    slow
mode = input.enum(Mode.slow, "Mode")
from = input.time(timestamp("2024-01-02"), "From")
session = input.time(timestamp(2024, 1, 2, 9, 30), "Session")
level = input.price(1.5, "Level")
pick = input.int(5, "Pick", [5, 10])
plot(mode == Mode.fast ? 1 : 2, "mode")
plot(from - timestamp("2024-01-02"), "from")
plot(session - timestamp(2024, 1, 2, 9, 30), "session")
plot(level, "level")
plot(pick, "pick")`
	values := func(changes map[string]InputValue) string {
		overrides := map[string]InputValue{}
		for _, input := range ExtractInputs(source) {
			overrides[input.Key] = input.DefaultValue
		}
		for name, value := range changes {
			overrides[name] = value
		}
		response := Compile(context.Background(), CompileRequest{
			SourceCode: source, Candles: sampleCandles(3), InputOverrides: overrides, Timezone: "America/New_York",
		})
		if len(response.Errors) > 0 {
			t.Fatal(response.Errors)
		}
		text := ""
		for _, series := range response.Result.Series {
			text += fmt.Sprint(series.Data[2].Value, " ")
		}
		return text
	}
	if got := values(nil); got != "2 0 0 1.5 5 " {
		t.Errorf("defaults = %s", got)
	}
	got := values(map[string]InputValue{"mode": "Fast mode", "from": "2024-01-03 00:00 +0000", "session": "2024-01-02 10:30", "level": 2.5, "pick": "10"})
	if got != "1 8.64e+07 3.6e+06 2.5 10 " {
		t.Errorf("changed = %s", got)
	}
}
