package pineruntime

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"net/http/httptest"
	"testing"

	"github.com/gofiber/fiber/v3"
	"github.com/klauspost/compress/zstd"
)

func BenchmarkChartBatchAPI(b *testing.B)        { benchmarkBatch(b, false, false) }
func BenchmarkCompactChartBatchAPI(b *testing.B) { benchmarkBatch(b, true, false) }
func BenchmarkPackedChartBatchAPI(b *testing.B)  { benchmarkBatch(b, true, true) }

func benchmarkBatch(b *testing.B, compact, packed bool) {
	for _, count := range []int{900, 5000} {
		b.Run(fmt.Sprint(count), func(b *testing.B) {
			bars := sampleIntradayCandles((count + 95) / 96)[:count]
			req := warmupBatch(bars, 0)
			req.Timeframe = "15m"
			req.CompactSeries = compact
			req.PackedSeries = packed
			req.Indicators = nil
			for _, kind := range builtInPineOrder {
				req.Indicators = append(req.Indicators, IndicatorRuntimeBatchItem{IndicatorType: kind, IndicatorID: kind})
			}
			app := fiber.New()
			NewHandler().Register(app)
			b.ResetTimer()
			for i := 0; i < b.N; i++ {
				b.StopTimer()
				bars[count-1].Close += 0.00001
				body, err := json.Marshal(req)
				if err != nil {
					b.Fatal(err)
				}
				r := httptest.NewRequest("POST", "/indicator-runtime/compute-batch", bytes.NewReader(body))
				r.Header.Set("Content-Type", "application/json")
				b.StartTimer()
				res, err := app.Test(r, fiber.TestConfig{Timeout: 0})
				if err != nil {
					b.Fatal(err)
				}
				raw, err := io.ReadAll(res.Body)
				res.Body.Close()
				b.StopTimer()
				if err != nil || res.StatusCode != 200 {
					b.Fatalf("status %d err %v", res.StatusCode, err)
				}
				var resp IndicatorRuntimeBatchResponse
				if err = json.Unmarshal(raw, &resp); err != nil || len(resp.Results) != len(req.Indicators) {
					b.Fatalf("invalid results %v", err)
				}
				for _, item := range resp.Results {
					if item.Status != 200 || len(item.Errors) > 0 {
						b.Fatal(item.Errors)
					}
				}
				if i == 0 {
					encoder, err := zstd.NewWriter(nil, zstd.WithEncoderConcurrency(1))
					if err != nil {
						b.Fatal(err)
					}
					size := len(encoder.EncodeAll(raw, nil))
					encoder.Close()
					b.Logf("bars=%d sha256=%x bytes=%d zstd=%d", count, sha256.Sum256(raw), len(raw), size)
				}
				b.StartTimer()
			}
		})
	}
}
