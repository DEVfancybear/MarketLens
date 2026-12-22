package pineruntime

import (
	"context"
	"strings"
	"testing"
	"time"
)

// No script may take the server down or hold it for long.
func TestHostileScripts(t *testing.T) {
	for name, test := range map[string]struct{ body, problem string }{
		"recursion":            {"f(x) => f(x) + 1\nplot(f(1))", "cannot call itself"},
		"endless loop":         {"x = 0\nwhile true\n    x += 1\nplot(x)", "loop iteration limit"},
		"tiny step":            {"x = 0\nfor i = 0 to 10 by 0.0000000001\n    x += 1\nplot(x)", "loop iteration limit"},
		"huge array":           {"a = array.new_float(1000000000, 1)\nplot(a.size())", "at most 100000 elements"},
		"growing array":        {"var a = array.new_float(99999)\na.push(1)\na.push(2)\nplot(a.size())", "at most 100000 elements"},
		"huge matrix":          {"m = matrix.new<float>(100000, 100000, 1)\nplot(m.rows())", "at most 100000 elements"},
		"many arrays":          {"var a = array.new<box>(0)\nfor i = 0 to 1000\n    b = array.new_float(100000)\nplot(1)", "too much memory"},
		"doubling text":        {"var s = \"x\"\ns := s + s\nplot(str.length(s))", "longer than 40960"},
		"repeated text":        {"plot(str.length(str.repeat(\"abc\", 1000000000)))", "longer than 40960"},
		"replaced text":        {"s = str.repeat(\"a\", 40000)\nplot(str.length(str.replace_all(s, \"a\", s)))", "longer than 40960"},
		"joined text":          {"a = array.new_string(100000, str.repeat(\"a\", 40000))\nplot(str.length(a.join(\",\")))", "longer than 40960"},
		"written array":        {"a = array.new_string(100000, str.repeat(\"a\", 40000))\nplot(str.length(str.tostring(a)))", "longer than 40960"},
		"formatted text":       {"s = str.repeat(\"a\", 40000)\nplot(str.length(str.format(str.repeat(\"{0}\", 10000), s)))", "longer than 40960"},
		"parentheses":          {"plot(" + strings.Repeat("(", 20000) + "1" + strings.Repeat(")", 20000) + ")", "nested too deeply"},
		"signs":                {"plot(" + strings.Repeat("-", 100000) + "1)", "nested too deeply"},
		"many terms":           {"var a = array.new_float(0)\nplot(1" + strings.Repeat("+1", 60000) + ")", "nested too deeply"},
		"deadline":             {"x = 0\nfor i = 0 to 90000\n    for j = 0 to 90000\n        for k = 0 to 90000\n            x += 1\nplot(x)", "deadline"},
		"deadline matrix":      {"var m = matrix.new<float>(300, 300, 1.5)\nfor i = 0 to 10000\n    m := m.mult(m)\nplot(m.get(0, 0))", "deadline"},
		"deadline eigenvalues": {"m = matrix.new<float>(300, 300)\nfor i = 0 to 299\n    for j = 0 to 299\n        m.set(i, j, math.sin(i * 7.0 + j * j * 3.0))\nplot(m.eigenvalues().size())", "deadline"},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			limit := defaultCompileTimeout
			if test.problem == "deadline" {
				limit = 300 * time.Millisecond
			}
			ctx, cancel := context.WithTimeout(t.Context(), limit)
			defer cancel()
			start := time.Now()
			response := Compile(ctx, CompileRequest{SourceCode: "//@version=6\nindicator(\"Hostile\")\n" + test.body, Candles: sampleCandles(300), Timeframe: "1D"})
			if len(response.Errors) == 0 || !strings.Contains(response.Errors[0].Message, test.problem) {
				t.Errorf("errors = %.200v, want %q", response.Errors, test.problem)
			}
			if took := time.Since(start); took > limit+3*time.Second {
				t.Errorf("took %v", took)
			}
		})
	}
}

// The vector evaluator has the same guards, for the scripts only it can read.
func TestVectorEvaluatorLimits(t *testing.T) {
	context := &evalContext{candles: sampleCandles(10), variables: map[string]pineValue{}, functions: map[string]pineFunction{
		"f": {params: []string{"x"}, expression: "f(x) + 1"},
	}}
	for expression, problem := range map[string]error{
		"f(1)": errCallDepth,
		strings.Repeat("(", 20000) + "1" + strings.Repeat(")", 20000): errExpressionDepth,
	} {
		if _, err := evaluateExpression(expression, context); err != problem {
			t.Errorf("%.20s: %v, want %v", expression, err, problem)
		}
	}
	long := stringValue(strings.Repeat("x", maxPineText))
	for range 40 {
		long = combineValues(long, long, "+", 10)
	}
	if len(long.text) > 2*maxPineText {
		t.Errorf("a text of %d characters", len(long.text))
	}
}

func TestLongLoopsAndNestedCallsStillRun(t *testing.T) {
	var source strings.Builder
	source.WriteString("//@version=6\nindicator(\"Long\")\nf0(x) => x + 1\n")
	for index := 1; index < 60; index++ {
		source.WriteString("f" + string(rune('a'+index%26)) + strings.Repeat("_", index) + "(x) => ")
		if index == 1 {
			source.WriteString("f0(x)\n")
		} else {
			source.WriteString("f" + string(rune('a'+(index-1)%26)) + strings.Repeat("_", index-1) + "(x)\n")
		}
	}
	source.WriteString("var a = array.new_float(50000, 1)\ntotal = 0.0\nif barstate.islast\n    for value in a\n        total += value\nplot(total + fh" + strings.Repeat("_", 59) + "(1), \"total\")\n")
	candles := sampleCandles(3)
	if got := valuesByTime(t, "long", source.String(), candles)["total"][candles[2].Time]; got != 50002 {
		t.Errorf("total = %v", got)
	}
}
