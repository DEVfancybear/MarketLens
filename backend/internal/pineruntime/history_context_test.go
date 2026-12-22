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

func (f *feedBars) SecurityBars(_ context.Context, _ string, _ SecurityTimeframe, before int64, count int) ([]Candle, bool) {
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
	return out, true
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
		// 3000 bars and a fifth to spare, less the chart's own.
		{"15m", 900, 3000, 1, 2700},
		{"15m", 901, 3000, 1, 2700},
		{"15m", 600, 3000, 2, 3000},
		{"15m", 600, 2000, 2, 3000},
		{"5m", 600, 2000, 3, 1800},
	} {
		chart := all[3000 : 3000+tc.chartSize]
		window := h.withHistoryContext(context.Background(), "EURUSDm", tc.frame, chart, tc.total)
		if feed.reads.Load() != int32(tc.reads) || feed.lastCount.Load() != int32(tc.lastCount) {
			t.Fatalf("%+v: got %d reads, last count %d", tc, feed.reads.Load(), feed.lastCount.Load())
		}
		end := 3000 + tc.chartSize
		size := len(window.candles)
		if window.chartFrom != chart[0].Time || size < tc.total || size > tc.total+tc.total/5 ||
			!reflect.DeepEqual(window.candles, all[end-size:end]) {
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
	if _, ok := cache.getLocked(key, 5000); !ok {
		t.Fatal("a read is reused within the TTL")
	}
	now = now.Add(time.Second)
	if _, ok := cache.getLocked(key, 5000); ok {
		t.Fatal("a read older than the TTL must be read again")
	}
}

// failingFeed loses its connection after the newest 100 of the bars asked for,
// on the first read.
type failingFeed struct{ feedBars }

func (f *failingFeed) SecurityBars(ctx context.Context, symbol string, frame SecurityTimeframe, before int64, count int) ([]Candle, bool) {
	bars, _ := f.feedBars.SecurityBars(ctx, symbol, frame, before, count)
	if f.reads.Load() == 1 {
		return bars[len(bars)-100:], false
	}
	return bars, true
}

func TestHistoryContextUsesAPartialReadOnce(t *testing.T) {
	all := sampleCandles(600)
	chart := all[400:]
	feed := &failingFeed{feedBars{candles: all}}
	h := NewHandler().UseSecurityHistory(feed)
	for read, want := range []int{300, 600, 600} {
		if window := h.withHistoryContext(context.Background(), "EURUSDm", "1m", chart, 600); len(window.candles) != want {
			t.Fatalf("computation %d ran on %d bars, want %d", read, len(window.candles), want)
		}
	}
	if reads := feed.reads.Load(); reads != 2 {
		t.Fatalf("feed reads = %d, want 2: the failed one again, the complete one kept", reads)
	}
}

// slowFeed holds every read until release closes.
type slowFeed struct {
	feedBars
	started chan struct{}
	release chan struct{}
}

func (f *slowFeed) SecurityBars(ctx context.Context, symbol string, frame SecurityTimeframe, before int64, count int) ([]Candle, bool) {
	f.started <- struct{}{}
	<-f.release
	return f.feedBars.SecurityBars(ctx, symbol, frame, before, count)
}

// The chart's history endpoint starts the read (PrepareHistoryContext); the
// indicator request joins it, whatever the letter case of its symbol.
func TestHistoryContextJoinsThePreparedRead(t *testing.T) {
	all := sampleCandles(600)
	chart := all[400:]
	feed := &slowFeed{feedBars: feedBars{candles: all}, started: make(chan struct{}, 4), release: make(chan struct{})}
	h := NewHandler().UseSecurityHistory(feed)

	h.PrepareHistoryContext("EURUSDM", "1m", chart[0].Time, len(chart), 600)
	<-feed.started
	windows := make(chan historyContextWindow, 2)
	for range 2 {
		go func() { windows <- h.withHistoryContext(context.Background(), "EURUSDm", "1m", chart, 600) }()
	}
	// A request that gives up does not end the read for the others.
	gone, cancel := context.WithCancel(context.Background())
	cancel()
	if window := h.withHistoryContext(gone, "EURUSDm", "1m", chart, 600); window.chartFrom != 0 {
		t.Fatal("a cancelled request waited for the read")
	}
	close(feed.release)
	for range 2 {
		if window := <-windows; !reflect.DeepEqual(window.candles, all) {
			t.Fatalf("got %d bars, want %d", len(window.candles), len(all))
		}
	}
	if reads := feed.reads.Load(); reads != 1 {
		t.Fatalf("feed reads = %d, want 1", reads)
	}

	// A deeper request cannot use a shorter read that is under way.
	h.PrepareHistoryContext("EURUSDm", "5m", chart[0].Time, len(chart), 300)
	<-feed.started
	if window := h.withHistoryContext(context.Background(), "EURUSDm", "5m", chart, 600); len(window.candles) != 600 {
		t.Fatalf("got %d bars, want 600", len(window.candles))
	}
}

func TestPrepareHistoryContextIgnoresUnusableRequests(t *testing.T) {
	feed := &feedBars{candles: sampleCandles(10)}
	h := NewHandler().UseSecurityHistory(feed)
	h.PrepareHistoryContext("", "1m", 100, 5, 10)
	h.PrepareHistoryContext("EURUSDm", "nope", 100, 5, 10)
	h.PrepareHistoryContext("EURUSDm", "1m", 0, 5, 10)
	h.PrepareHistoryContext("EURUSDm", "1m", 100, 0, 10)
	h.PrepareHistoryContext("EURUSDm", "1m", 100, 10, 10)
	NewHandler().PrepareHistoryContext("EURUSDm", "1m", 100, 5, 10)
	if len(h.historyContext.flights) != 0 || feed.reads.Load() != 0 {
		t.Fatal("started a read nobody can use")
	}
}

// The daily bars a script reads (request.security) follow the prepared
// warm-up bars, on the cursor the script will use.
func TestPrepareHistoryContextReadsTheTimeframesScriptsUse(t *testing.T) {
	all := sampleCandles(3000)
	chart := all[2000:]
	feed := &feedBars{candles: all}
	h := NewHandler().UseSecurityHistory(feed)
	app := fiber.New()
	h.Register(app.Group("/api/v1"))
	batch := func(symbol string) IndicatorRuntimeBatchRequest {
		request := warmupBatch(chart, 1500)
		request.Symbol = symbol
		request.Indicators = []IndicatorRuntimeBatchItem{{IndicatorType: "ADR", IndicatorID: "adr", Config: runtimeConfig("adr", "ADR")}}
		return request
	}
	decodeBatch(t, app, batch("EURUSDm"))
	if reads := feed.reads.Load(); reads != 2 {
		t.Fatalf("a first computation read %d times, want the warm-up and the daily bars", reads)
	}

	h.PrepareHistoryContext("GBPUSDM", "1m", chart[0].Time, len(chart), 1500)
	for deadline := time.Now().Add(2 * time.Second); feed.reads.Load() < 4 && time.Now().Before(deadline); {
		time.Sleep(time.Millisecond)
	}
	decodeBatch(t, app, batch("GBPUSDm"))
	if reads := feed.reads.Load(); reads != 4 {
		t.Fatalf("feed reads = %d, want 4: nothing left to read for the script", reads)
	}
}

// A script that marks every 20th bar must leave its marks where they are when
// a new bar opens: bar_index counts from the first bar of the window, so the
// window may not slide with the newest bar.
func TestBarIndexStaysWithItsBarWhenNewBarsOpen(t *testing.T) {
	const source = `//@version=6
indicator("marks", overlay = true, max_labels_count = 500)
if bar_index % 20 == 0
    label.new(bar_index, high, str.tostring(bar_index))`
	all := sampleCandles(3000)
	for index := range all {
		all[index].Time = 1_700_000_040 + int64(index)*60
	}
	app := fiber.New()
	NewHandler().UseSecurityHistory(&feedBars{candles: all}).Register(app.Group("/api/v1"))
	marks := func(chart []Candle) map[int64]string {
		body := warmupBatch(chart, 1000)
		body.Indicators = []IndicatorRuntimeBatchItem{{IndicatorType: "custom", IndicatorID: "marks", SourceCode: source}}
		result := decodeBatch(t, app, body).Results[0]
		if len(result.Errors) > 0 || len(result.Result.Labels) == 0 {
			t.Fatalf("no labels: %v", result.Errors)
		}
		out := make(map[int64]string)
		for _, label := range result.Result.Labels {
			if label.Time != nil {
				out[*label.Time] = label.Text
			}
		}
		return out
	}
	moved := 0
	previous := marks(all[1500:1800])
	for end := 1801; end <= 1840; end++ {
		current := marks(all[1500:end])
		for at, text := range previous {
			if now, ok := current[at]; at >= all[1500].Time && (!ok || now != text) {
				moved++
				break
			}
		}
		previous = current
	}
	// 40 bars reach at most one step of the 200-bar grid.
	if moved > 1 {
		t.Fatalf("the marks moved on %d of 40 new bars", moved)
	}
}

// The window keeps its first bar while bars open, whatever the market's hours
// and however far the chart was scrolled back, and never holds fewer bars than
// asked for.
func TestHistoryContextWindowKeepsItsFirstBar(t *testing.T) {
	const minute = 60
	always := func(int64) bool { return true }
	for name, tc := range map[string]struct {
		open  func(int64) bool
		bars  int
		moves int // a grid step holds up to bars/5 bars; fewer in a market with breaks
	}{
		"always open":  {always, 1000, 6},
		"weekends off": {func(at int64) bool { day := at / 86400 % 7; return day != 2 && day != 3 }, 1000, 6},
		"stock hours":  {func(at int64) bool { return at%86400 >= 14*3600 && at%86400 < 20*3600 }, 1000, 12},
	} {
		t.Run(name, func(t *testing.T) {
			var all []Candle
			for at := int64(1_700_000_040); len(all) < 4000; at += minute {
				if tc.open(at) {
					all = append(all, Candle{Time: at, Open: 1, High: 1, Low: 1, Close: 1, Volume: 1})
				}
			}
			h := NewHandler().UseSecurityHistory(&feedBars{candles: all})
			first := func(from, to int) int64 {
				window := h.withHistoryContext(context.Background(), "EURUSDm", "1m", all[from:to], tc.bars)
				if size := len(window.candles); size < tc.bars || size > tc.bars+tc.bars/5 {
					t.Fatalf("window of %d bars, want %d to %d", size, tc.bars, tc.bars+tc.bars/5)
				}
				return window.candles[0].Time
			}
			moves, previous := 0, first(2000, 2300)
			for to := 2301; to <= 2999; to++ {
				current := first(2000, to)
				if current != previous {
					moves++
				}
				// The same bars after the chart loaded an older page.
				if scrolled := first(1950, to-1); scrolled != previous && to-1-1950 < tc.bars {
					t.Fatalf("an older page moved the first bar from %d to %d", previous, scrolled)
				}
				previous = current
			}
			if moves > tc.moves {
				t.Fatalf("the first bar moved %d times in 699 new bars", moves)
			}
		})
	}
}

// A feed that starts inside the window has nothing to drop: the script runs
// from its first bar.
func TestHistoryContextWindowOfAShortFeedStartsAtItsFirstBar(t *testing.T) {
	all := sampleCandles(700)
	h := NewHandler().UseSecurityHistory(&feedBars{candles: all})
	for to := 500; to <= 700; to += 50 {
		if window := h.withHistoryContext(context.Background(), "EURUSDm", "1m", all[400:to], 1000); len(window.candles) != to {
			t.Fatalf("window of %d bars, want all %d", len(window.candles), to)
		}
	}
}
