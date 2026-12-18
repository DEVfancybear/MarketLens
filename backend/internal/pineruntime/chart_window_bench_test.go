package pineruntime

import (
	"context"
	"fmt"
	"testing"
)

// Bypass the handler result cache to measure a changed candle on a deep window.
func BenchmarkChartWindow(b *testing.B) {
	for _, size := range []int{900, 5000} {
		bars := sampleIntradayCandles((size + 95) / 96)[:size]
		for i := range bars {
			bars[i].Time = 1704067200 + int64(i)*900
		}
		for _, kind := range builtInPineOrder {
			b.Run(fmt.Sprintf("%d/%s", size, kind), func(b *testing.B) {
				req := IndicatorRuntimeRequest{IndicatorType: kind, Timeframe: "15m", Symbol: "EURUSDm", Candles: bars}
				for i := 0; i < b.N; i++ {
					res := ComputeIndicatorRuntime(context.Background(), req)
					if len(res.Errors) > 0 {
						b.Fatal(res.Errors)
					}
				}
			})
		}
	}
}
