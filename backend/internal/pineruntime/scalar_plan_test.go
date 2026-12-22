package pineruntime

import (
	"math"
	"slices"
	"testing"
)

func TestScalarPlanMatchesParser(t *testing.T) {
	for _, expr := range []string{
		"x > 69 or x < 31 ? (x > 69 ? 1 : 2) : ((nz(prev) == 1 and x < 39) or (nz(prev) == 2 and x > 61) ? 0 : nz(prev))",
		"nz(prev) * (x + 1) - x / 2 + 4",
		"prev != x and x >= 0",
	} {
		ctx := &evalContext{candles: sampleCandles(1), variables: map[string]pineValue{"x": naNumber(), "prev": naNumber()}}
		tokens, err := tokenize(expr)
		if err != nil {
			t.Fatal(err)
		}
		_, plan, err := planScalarExpression(tokens, ctx)
		if err != nil || plan == nil {
			t.Fatalf("plan for %q: %v", expr, err)
		}
		for _, prev := range []float64{math.NaN(), 0, 1, 2} {
			ctx.variables["prev"] = numberValue(prev)
			for _, x := range []float64{math.NaN(), -2, 30, 31, 38, 39, 61, 62, 69, 70} {
				ctx.variables["x"] = numberValue(x)
				want, err := evaluateTokens(tokens, ctx)
				if err != nil {
					t.Fatal(err)
				}
				got := plan.run()
				a, b := getAt(got, 0, 1), getAt(want, 0, 1)
				if got.kind != want.kind || (a != b && !(math.IsNaN(a) && math.IsNaN(b))) {
					t.Fatalf("%q prev=%v x=%v got %v want %v", expr, prev, x, got, want)
				}
			}
		}
	}
}

func TestScalarPlanFallsBack(t *testing.T) {
	ctx := &evalContext{candles: sampleCandles(1), variables: map[string]pineValue{"prev": naNumber()}}
	for _, expr := range []string{"-nz(prev)", "nz(prev, 3)", "close + prev", "prev[1]"} {
		tokens, err := tokenize(expr)
		if err != nil {
			t.Fatal(err)
		}
		if _, plan, err := planScalarExpression(tokens, ctx); err != nil || plan != nil {
			t.Fatalf("expected parser fallback for %q, err=%v", expr, err)
		}
	}
}

func TestScalarRecurrenceOffsets(t *testing.T) {
	ctx := &evalContext{candles: sampleCandles(5), variables: map[string]pineValue{
		"step": seriesValue([]float64{1, 2, 3, 4, 5}),
	}}
	for expr, want := range map[string][]float64{
		"nz(state[1]) + nz(state [ 2 ]) + step": {1, 3, 7, 14, 26},
		"nz(state[0]) + step":                   {1, 2, 3, 4, 5},
		"nz(state[1], 10) + step":               {11, 13, 16, 20, 25},
	} {
		got, ok, _ := evaluateSelfReferentialAssignment("state", expr, ctx)
		if !ok || !slices.Equal(got.series, want) {
			t.Fatalf("%q got %v want %v", expr, got.series, want)
		}
	}
}
