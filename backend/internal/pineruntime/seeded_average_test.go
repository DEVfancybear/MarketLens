package pineruntime

import (
	"math"
	"testing"
)

// Measured on TradingView (OANDA:AUDJPY 15m): ta.ema(close, 21) is na on bar
// 19 and equals ta.sma(close, 21) on bar 20; ta.rma(close, 14) is na on bar 12
// and equals ta.sma(close, 14) on bar 13. Both then recurse from that seed.
func TestPineRecursiveAveragesSeedWithSimpleAverage(t *testing.T) {
	values := []float64{3, 1, 4, 1, 5, 9, 2, 6, 5, 3}
	for _, tc := range []struct {
		name string
		out  []float64
		step func(previous, value float64) float64
	}{
		{"ema", exponentialAverage(values, 4), func(p, v float64) float64 { return v*0.4 + p*0.6 }},
		{"rma", runningMovingAverage(values, 4), func(p, v float64) float64 { return (p*3 + v) / 4 }},
	} {
		for i := 0; i < 3; i++ {
			if !math.IsNaN(tc.out[i]) {
				t.Fatalf("%s[%d] = %v, want na before length values", tc.name, i, tc.out[i])
			}
		}
		want := (3.0 + 1 + 4 + 1) / 4
		for i := 3; i < len(values); i++ {
			if i > 3 {
				want = tc.step(want, values[i])
			}
			if math.Abs(tc.out[i]-want) > 1e-12 {
				t.Fatalf("%s[%d] = %v, want %v", tc.name, i, tc.out[i], want)
			}
		}
	}
}
