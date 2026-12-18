package pineruntime

import (
	"context"
	"math"
	"testing"
)

func TestFormingBarMatchesFullPine(t *testing.T) {
	for _, kind := range []string{"SMA", "EMA", "MACD", "VWAP"} {
		t.Run(kind, func(t *testing.T) {
			for _, config := range []map[string]any{nil, {"length": 7, "length2": 5, "length3": 12}} {
				req := IndicatorRuntimeRequest{IndicatorType: kind, Timeframe: "1m", Candles: sampleCandles(200), Config: config}
				run := func() IndicatorResult {
					response := ComputeIndicatorRuntime(context.Background(), req)
					if len(response.Errors) > 0 {
						t.Fatal(response.Errors)
					}
					return response.Result
				}
				seed := run()
				plan := seed.Forming
				if plan == nil {
					for _, s := range seed.Series {
						t.Log(s.Key, len(s.Data))
					}
					t.Fatal("no live plan")
				}
				if kind == "MACD" && (len(plan.Columns) != len(seed.Series) || plan.Columns[0] == nil) {
					t.Fatalf("MACD histogram colour rule = %+v", plan.Columns)
				}
				last := &req.Candles[len(req.Candles)-1]
				for _, delta := range []float64{.35, -.04, .12} {
					last.Close += delta
					last.High += 1
					last.Volume += 15
					updated := run()
					for i, s := range updated.Series {
						original := seed.Series[i].Data
						want := s.Data[len(s.Data)-1].Value
						var got float64
						if totals := plan.Session; totals != nil {
							got = (totals.PriceVolume + (last.High+last.Low+last.Close)/3*last.Volume) / (totals.Volume + last.Volume)
						} else {
							got = original[len(original)-1].Value + (last.Close-plan.Close)*plan.CloseWeights[i]
						}
						if !usable(got) || math.Abs(got-want) > 1e-10 {
							t.Fatalf("%s live=%v full=%v", s.Key, got, want)
						}
						if i < len(plan.Columns) && plan.Columns[i] != nil {
							full := s.Data[len(s.Data)-1].Color
							if live := plan.Columns[i].colorFor(got); full == nil || live != *full {
								t.Fatalf("%s live colour %s, full %v", s.Key, live, full)
							}
						}
					}
				}
				req.ReplayCutoff = &last.Time
				if run().Forming != nil {
					t.Fatal("Replay must not use the live plan")
				}
				req.ReplayCutoff = nil
				req.SourceCode = "//@version=6\nindicator(\"Own\")\nplot(high)"
				if run().Forming != nil {
					t.Fatal("custom script must not inherit a built-in plan")
				}
			}
		})
	}
}
