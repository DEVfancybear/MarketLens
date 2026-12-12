package pineruntime

import (
	"context"
	"fmt"
	"math"
	"testing"
)

func BenchmarkStatefulMovingAverages(b *testing.B) {
	for _, size := range []int{500, 2000} {
		b.Run(fmt.Sprint(size), func(b *testing.B) {
			request := CompileRequest{Candles: sampleCandles(size), SourceCode: `//@version=6
indicator("Averages")
var a = array.new_float(0)
plot(ta.sma(close, 50))
plot(ta.ema(close, 50))
plot(ta.rma(close, 50))
plot(ta.wma(close, 50))
plot(ta.vwma(close, 50))`}
			b.ReportAllocs()
			for b.Loop() {
				result, handled, errs := compileStatefulPine(context.Background(), request, "averages")
				if !handled || len(errs) != 0 || len(result.Series) != 5 {
					b.Fatalf("handled=%t, series=%d, errors=%v", handled, len(result.Series), errs)
				}
			}
		})
	}
}

func BenchmarkRollingAverage(b *testing.B) {
	values := make([]float64, 20000)
	for i := range values {
		values[i] = math.Sin(float64(i)) + 102
	}
	for _, length := range []int{50, 1000} {
		b.Run(fmt.Sprint(length), func(b *testing.B) {
			for b.Loop() {
				rollingAverage(values, length)
			}
		})
	}
}

// Direct window sums and the original recursive seed are the reference,
// independent of the incremental implementation used by both engines.
func referenceAverage(name string, values, volumes []float64, length int) float64 {
	n := float64(length)
	if len(values) < length {
		return math.NaN()
	}
	if name == "ema" || name == "rma" {
		seen, result := 0, 0.0
		for _, x := range values {
			if !usable(x) {
				continue
			}
			seen++
			switch {
			case seen < length:
				result += x
			case seen == length:
				result = (result + x) / n
			case name == "ema":
				k := 2 / (n + 1)
				result = x*k + result*(1-k)
			default:
				result = (result*(n-1) + x) / n
			}
		}
		if seen < length || !usable(values[len(values)-1]) {
			return math.NaN()
		}
		return result
	}
	sum, denominator := 0.0, 0.0
	for offset := range length {
		i := len(values) - length + offset
		weight := 1.0
		if name == "wma" {
			weight = float64(offset + 1)
		} else if name == "vwma" {
			weight = volumes[i]
		}
		if !usable(values[i]) || !usable(weight) {
			return math.NaN()
		}
		sum += values[i] * weight
		denominator += weight
	}
	if denominator == 0 {
		return math.NaN()
	}
	return sum / denominator
}

func checkAverage(t *testing.T, name string, bar int, got, want float64) {
	t.Helper()
	if math.IsNaN(want) && math.IsNaN(got) {
		return
	}
	if !usable(got) || !usable(want) || math.Abs(got-want) > 1e-10*math.Max(1, math.Abs(want)) {
		t.Fatalf("%s bar %d: got %.16g want %.16g", name, bar, got, want)
	}
}

func TestMovingAverageWindows(t *testing.T) {
	values, volumes := make([]float64, 4096), make([]float64, 4096)
	for i := range values {
		values[i] = math.Sin(float64(i))*1.7 + 11
		volumes[i] = float64(i%13) / 7
	}
	values[123], values[1120], volumes[2100] = math.NaN(), math.Inf(1), math.NaN()
	clear(volumes[2310:2430])
	for _, length := range []int{1, 3, 50, 200, 5000} {
		for name, result := range map[string][]float64{
			"sma":  rollingAverage(values, length),
			"wma":  weightedMovingAverage(values, length),
			"vwma": volumeWeightedMovingAverage(values, volumes, length),
		} {
			for i, got := range result {
				checkAverage(t, name, i, got, referenceAverage(name, values[:i+1], volumes, length))
			}
		}
	}
	short := volumeWeightedMovingAverage(values, volumes[:2], 2)
	checkAverage(t, "short volume", 2, short[2], math.NaN())
}

func TestVolumeWindowClearsAfterFractionalVolumes(t *testing.T) {
	values := []float64{42, 43, 44, 45, 46, 47, 48, 49}
	volumes := []float64{1e12, 0.1, 1e-18, 0, 0, 0, 1e-19, 0}
	for bar, got := range volumeWeightedMovingAverage(values, volumes, 3) {
		checkAverage(t, "vwma", bar, got, referenceAverage("vwma", values[:bar+1], volumes, 3))
	}
}

func TestStatefulAverageUpdates(t *testing.T) {
	for _, name := range []string{"sma", "ema", "rma", "wma", "vwma"} {
		state := statefulNumericCall{lastBar: -1}
		for bar := 0; bar < 120; bar++ {
			if bar%11 == 0 {
				continue
			}
			length := 3 + (bar/27)%3
			for _, l := range []int{length, 7, length} {
				value := float64(bar + l)
				if bar%17 == 0 {
					value = math.NaN()
				}
				got := state.averageAt("ta."+name, bar, value, float64(bar%9), l)
				checkAverage(t, name, bar, got, referenceAverage(name, state.values, state.volumes, l))
			}
		}
	}
}
