package pineruntime

import (
	"bytes"
	"compress/gzip"
	"encoding/json"
	"io"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gofiber/fiber/v3"
)

func TestIndicatorCompressedTransport(t *testing.T) {
	app := fiber.New()
	NewHandler().Register(app)
	catalog, err := app.Test(httptest.NewRequest("GET", "/indicator-runtime/catalog", nil))
	if err != nil {
		t.Fatal(err)
	}
	defer catalog.Body.Close()
	var available IndicatorCatalogResponse
	if err := json.NewDecoder(catalog.Body).Decode(&available); err != nil || !available.GzipRequests {
		t.Fatalf("catalog gzip capability: %v", err)
	}
	batch := warmupBatch(sampleCandles(900), 3000)
	for path, payload := range map[string]any{
		"compute":       batch.indicatorRequest(batch.Indicators[1]),
		"compute-batch": batch,
	} {
		raw, err := json.Marshal(payload)
		if err != nil {
			t.Fatal(err)
		}
		var compressed bytes.Buffer
		zip := gzip.NewWriter(&compressed)
		if _, err := zip.Write(raw); err != nil {
			t.Fatal(err)
		}
		if err := zip.Close(); err != nil {
			t.Fatal(err)
		}
		var expected []byte
		for i, body := range [][]byte{raw, compressed.Bytes()} {
			req := httptest.NewRequest("POST", "/indicator-runtime/"+path, bytes.NewReader(body))
			req.Header.Set("Content-Type", "application/json")
			if i == 1 {
				req.Header.Set("Content-Encoding", "gzip")
			}
			res, err := app.Test(req)
			if err != nil {
				t.Fatal(err)
			}
			data, err := io.ReadAll(res.Body)
			res.Body.Close()
			if err != nil || res.StatusCode != 200 || !bytes.Contains(data, []byte(`"errors":[]`)) {
				t.Fatalf("%s status=%d err=%v", path, res.StatusCode, err)
			}
			for _, phase := range []string{"decode", "prepare", "runtime", "encode", "total"} {
				if !strings.Contains(res.Header.Get("Server-Timing"), phase+";dur=") {
					t.Fatalf("%s missing %s", path, phase)
				}
			}
			if i == 0 {
				expected = data
			} else if !bytes.Equal(expected, data) {
				t.Fatalf("%s gzip changed output", path)
			}
		}
	}
}

// Measure the same HTTP handler with and without a result-cache hit.
// The earlier bars are local so the timings exclude provider and network I/O.
func BenchmarkIndicatorRSI(b *testing.B) {
	all := sampleCandles(3000)
	for _, name := range []string{"miss", "hit"} {
		b.Run(name, func(b *testing.B) {
			app := fiber.New()
			NewHandler().UseSecurityHistory(&feedBars{candles: all}).Register(app)
			req := IndicatorRuntimeRequest{
				IndicatorType: "RSI", IndicatorID: "test", Symbol: "EURUSDm",
				Timeframe: "15m", SymbolType: "forex", Mintick: 0.00001,
				Config: runtimeConfig("test", "RSI"), Candles: append([]Candle(nil), all[2100:]...),
				HistoryContextBars: len(all),
			}
			b.ReportAllocs()
			for b.Loop() {
				b.StopTimer()
				if name == "miss" {
					req.Candles[len(req.Candles)-1].Close += 0.00001
				}
				body, err := json.Marshal(req)
				if err != nil {
					b.Fatal(err)
				}
				post := httptest.NewRequest("POST", "/indicator-runtime/compute", bytes.NewReader(body))
				post.Header.Set("Content-Type", "application/json")
				b.StartTimer()
				res, err := app.Test(post, fiber.TestConfig{Timeout: 0})
				if err != nil {
					b.Fatal(err)
				}
				data, err := io.ReadAll(res.Body)
				res.Body.Close()
				if err != nil || res.StatusCode != 200 || !bytes.Contains(data, []byte(`"errors":[]`)) || len(data) < 30000 {
					b.Fatalf("compute status=%d bytes=%d err=%v", res.StatusCode, len(data), err)
				}
			}
		})
	}
}
