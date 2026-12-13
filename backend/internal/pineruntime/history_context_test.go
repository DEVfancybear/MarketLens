package pineruntime

import (
	"context"
	"encoding/json"
	"reflect"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
)

// feedBars serves the older part of one candle list, like the feed history.
type feedBars struct {
	candles   []Candle
	reads     atomic.Int32
	lastCount atomic.Int32
}

func (f *feedBars) SecurityBars(_ context.Context, _ string, _ SecurityTimeframe, before int64, count int) []Candle {
	f.reads.Add(1)
	f.lastCount.Store(int32(count))
	out := make([]Candle, 0, count)
	for _, candle := range f.candles {
		if candle.Time < before {
			out = append(out, candle)
		}
	}
	if len(out) > count {
		out = out[len(out)-count:]
	}
	return out
}

func decodeBatch(t *testing.T, app *fiber.App, body IndicatorRuntimeBatchRequest) IndicatorRuntimeBatchResponse {
	t.Helper()
	response := postRuntimeJSON(t, app, "/api/v1/indicator-runtime/compute-batch", body)
	if response.StatusCode != fiber.StatusOK {
		t.Fatalf("batch status = %d", response.StatusCode)
	}
	var decoded IndicatorRuntimeBatchResponse
	if err := json.NewDecoder(response.Body).Decode(&decoded); err != nil {
		t.Fatal(err)
	}
	return decoded
}

func warmupBatch(candles []Candle, bars int) IndicatorRuntimeBatchRequest {
	return IndicatorRuntimeBatchRequest{
		Timeframe: "1m", Symbol: "XAUUSD", SymbolType: "forex", Mintick: 0.01, Timezone: "UTC",
		Candles:            candles,
		HistoryContextBars: bars,
		Indicators: []IndicatorRuntimeBatchItem{
			{IndicatorType: "EMA", IndicatorID: "ema", Config: runtimeConfig("ema", "EMA")},
			{IndicatorType: "RSI", IndicatorID: "rsi", Config: runtimeConfig("rsi", "RSI")},
		},
	}
}

func TestHistoryContextComputesOnFeedWarmupAndAnswersForChartBars(t *testing.T) {
	all := sampleCandles(600)
	chart := all[400:]
	feed := &feedBars{candles: all}
	app := fiber.New()
	NewHandler().UseSecurityHistory(feed).Register(app.Group("/api/v1"))

	got := decodeBatch(t, app, warmupBatch(chart, len(all)))

	// The same scripts over the whole list, as when the browser posted it.
	plain := fiber.New()
	NewHandler().Register(plain.Group("/api/v1"))
	full := decodeBatch(t, plain, warmupBatch(all, 0))

	for index, result := range got.Results {
		if result.Status != fiber.StatusOK || len(result.Errors) != 0 {
			t.Fatalf("%s failed: %+v", result.Result.ID, result)
		}
		want := chartBarsOnly(full.Results[index].Result, chart[0].Time)
		if !reflect.DeepEqual(result.Result, want) {
			t.Fatalf("%s differs from the computation over every bar", result.Result.ID)
		}
		for _, series := range result.Result.Series {
			if series.ExtendToVisibleRange != nil && *series.ExtendToVisibleRange {
				continue
			}
			for _, point := range series.Data {
				if point.Time < chart[0].Time {
					t.Fatalf("%s/%s sent a warm-up point %d", result.Result.ID, series.Key, point.Time)
				}
			}
		}
	}

	// Without warm-up the EMA starts over at the chart's first bar.
	cold := decodeBatch(t, plain, warmupBatch(chart, 0))
	if reflect.DeepEqual(cold.Results[0].Result, got.Results[0].Result) {
		t.Fatal("warm-up made no difference: the history was not used")
	}
}

func TestHistoryContextReadsTheFeedOncePerChartStart(t *testing.T) {
	all := sampleCandles(600)
	feed := &feedBars{candles: all}
	app := fiber.New()
	NewHandler().UseSecurityHistory(feed).Register(app.Group("/api/v1"))

	decodeBatch(t, app, warmupBatch(all[400:599], len(all)))
	// A live tick, then a new bar: same first chart bar, so no new read.
	tick := append([]Candle(nil), all[400:599]...)
	tick[len(tick)-1].Close += 0.5
	decodeBatch(t, app, warmupBatch(tick, len(all)))
	decodeBatch(t, app, warmupBatch(all[400:], len(all)))
	if reads := feed.reads.Load(); reads != 1 {
		t.Fatalf("feed reads = %d, want 1", reads)
	}
}

func TestHistoryContextRequestsOnlyMissingBars(t *testing.T) {
	all := sampleCandles(4000)
	feed := &feedBars{candles: all}
	h := NewHandler().UseSecurityHistory(feed)
	for _, tc := range []struct {
		frame                              string
		chartSize, total, reads, lastCount int
	}{
		{"15m", 900, 3000, 1, 2100},
		{"15m", 901, 3000, 1, 2100},
		{"15m", 600, 3000, 2, 2400},
		{"15m", 600, 2000, 2, 2400},
		{"5m", 600, 2000, 3, 1400},
	} {
		chart := all[3000 : 3000+tc.chartSize]
		window := h.withHistoryContext(context.Background(), "EURUSDm", tc.frame, chart, tc.total)
		if feed.reads.Load() != int32(tc.reads) || feed.lastCount.Load() != int32(tc.lastCount) {
			t.Fatalf("%+v: got %d reads, last count %d", tc, feed.reads.Load(), feed.lastCount.Load())
		}
		end := 3000 + tc.chartSize
		if window.chartFrom != chart[0].Time || !reflect.DeepEqual(window.candles, all[end-tc.total:end]) {
			t.Fatalf("%+v: incorrect warm-up window", tc)
		}
	}
}

func TestHistoryContextWithoutSourceComputesOnPostedCandles(t *testing.T) {
	chart := sampleCandles(300)
	app := fiber.New()
	NewHandler().Register(app.Group("/api/v1"))
	got := decodeBatch(t, app, warmupBatch(chart, 5000))
	want := decodeBatch(t, app, warmupBatch(chart, 0))
	if !reflect.DeepEqual(got, want) {
		t.Fatal("without a history source the request must compute on its own candles")
	}
}

func TestChartBarsOnlyKeepsReferenceSeriesAndCachedResult(t *testing.T) {
	extend := true
	original := IndicatorResult{Series: []IndicatorSeries{
		{Key: "plot", Data: []LinePoint{{Time: 10, Value: 1}, {Time: 20, Value: 2}, {Time: 30, Value: 3}}},
		{Key: "hline", ExtendToVisibleRange: &extend, Data: []LinePoint{{Time: 10, Value: 70}}},
	}}
	trimmed := chartBarsOnly(original, 20)
	if got := trimmed.Series[0].Data; len(got) != 2 || got[0].Time != 20 {
		t.Fatalf("plot = %+v, want the points from 20 on", got)
	}
	if got := trimmed.Series[1].Data; len(got) != 1 || got[0].Time != 10 {
		t.Fatalf("hline = %+v, reference series keep their points", got)
	}
	if len(original.Series[0].Data) != 3 {
		t.Fatal("the cached result was modified")
	}
}

func TestHistoryContextReadIsReusedForTenMinutes(t *testing.T) {
	cache := newHistoryContextCache()
	now := time.Unix(1_700_000_000, 0)
	cache.now = func() time.Time { return now }
	key := historyContextKey{symbol: "XAUUSD", timeframe: "1m", before: 100}
	cache.put(key, 5000, []Candle{{Time: 40}})
	cache.put(key, 100, []Candle{{Time: 40}})
	now = now.Add(historyContextTTL)
	if _, ok := cache.get(key, 5000); !ok {
		t.Fatal("a read is reused within the TTL")
	}
	now = now.Add(time.Second)
	if _, ok := cache.get(key, 5000); ok {
		t.Fatal("a read older than the TTL must be read again")
	}
}
