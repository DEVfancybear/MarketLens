package pineruntime

import (
	"bytes"
	"compress/gzip"
	"encoding/json"
	"io"
	"math"
	"net/http/httptest"
	"reflect"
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
	if err := json.NewDecoder(catalog.Body).Decode(&available); err != nil || !available.GzipRequests || !available.CandleDeltas {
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
		for i, body := range [][]byte{raw, compressed.Bytes(), compressed.Bytes()} {
			req := httptest.NewRequest("POST", "/indicator-runtime/"+path, bytes.NewReader(body))
			req.Header.Set("Content-Type", "application/json")
			if i > 0 {
				req.Header.Set("Content-Encoding", "gzip")
			}
			if i == 2 {
				req.Header.Set("Accept-Encoding", "gzip")
			}
			res, err := app.Test(req)
			if err != nil {
				t.Fatal(err)
			}
			data, err := io.ReadAll(res.Body)
			res.Body.Close()
			if err != nil {
				t.Fatal(err)
			}
			if i == 2 {
				if res.Header.Get("Content-Encoding") != "gzip" ||
					!strings.Contains(res.Header.Get("Vary"), "Accept-Encoding") || len(data) >= len(expected) {
					t.Fatalf("%s: response not compressed: headers=%v bytes=%d", path, res.Header, len(data))
				}
				reader, openErr := gzip.NewReader(bytes.NewReader(data))
				if openErr != nil {
					t.Fatal(openErr)
				}
				data, err = io.ReadAll(reader)
				reader.Close()
			}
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

func TestBatchCandleDeltas(t *testing.T) {
	req := IndicatorRuntimeBatchRequest{CandleDeltas: []float64{
		60, 110000000, 130000000, 100000000, 120000000, 7,
		240, 0, 20000000, -120000001, 1, 0.5,
		-60, 1.1, 1.300000001, 1, 1.2, 7,
		240, 120000000, 140000000, -1, 135000000, 0.5,
	}}
	expected := []Candle{{60, 1.1, 1.3, 1, 1.2, 7}, {300, 1.2, 1.4, -0.00000001, 1.20000001, 0.5},
		{360, 1.1, 1.300000001, 1, 1.2, 7}, {600, 1.2, 1.4, -0.00000001, 1.35, 0.5}}
	if !req.expandCandles() || req.CandleDeltas != nil || !reflect.DeepEqual(req.Candles, expected) {
		t.Fatalf("expanded bars: %+v", req)
	}
	for _, bad := range []IndicatorRuntimeBatchRequest{
		{CandleDeltas: []float64{}},
		{CandleDeltas: []float64{1, 2, 3}},
		{CandleDeltas: make([]float64, (maxCompileCandles+1)*6)},
		{CandleDeltas: []float64{60, 1, 2, 3, 4, 5}, Candles: expected},
		{CandleDeltas: []float64{0, 1, 2, 3, 4, 5}},
		{CandleDeltas: []float64{60, 1.5, 2, 3, 4, 5}},
		{CandleDeltas: []float64{60, 0, 0, 0, 1<<53 - 1, 0, 60, 1, 1, 1, 1, 0}},
	} {
		if bad.expandCandles() {
			t.Fatal("accepted invalid candle deltas")
		}
	}
}

func TestBatchDeltaHTTPMatchesFullHistory(t *testing.T) {
	app := fiber.New()
	NewHandler().Register(app.Group("/api/v1"))
	bars := make([]Candle, maxCompileCandles)
	deltas := make([]float64, 0, 6*len(bars))
	var previous int64
	for i := range bars {
		units := int64(111970000 + i*1000)
		bar := Candle{
			Time: int64(i+1) * 60, Open: float64(units) / 1e8,
			High: float64(units+4000) / 1e8, Low: float64(units-4000) / 1e8,
			Close: float64(units+1000) / 1e8, Volume: float64(i) + 0.5,
		}
		if i%9 == 3 {
			bar.Close = math.Nextafter(bar.Close, bar.High)
			deltas = append(deltas, -60, bar.Open, bar.High, bar.Low, bar.Close, bar.Volume)
			previous = 0
		} else {
			d := float64(units - previous)
			deltas = append(deltas, 60, d, d+4000, d-4000, d+1000, bar.Volume)
			previous = units + 1000
		}
		bars[i] = bar
	}
	req := warmupBatch(bars, 0)
	req.CompactSeries, req.PackedSeries = true, true
	want := decodeBatch(t, app, req)
	req.Candles, req.CandleDeltas = nil, deltas
	if got := decodeBatch(t, app, req); len(want.Columns) == 0 || !reflect.DeepEqual(got, want) {
		t.Fatal("mixed precision changed a paginated indicator result")
	}
	req.CandleDeltas = deltas[:len(deltas)-1]
	response := postRuntimeJSON(t, app, "/api/v1/indicator-runtime/compute-batch", req)
	defer response.Body.Close()
	if response.StatusCode != fiber.StatusBadRequest {
		t.Fatalf("truncated row status = %d", response.StatusCode)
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
