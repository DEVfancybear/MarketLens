package binancestream

import (
	"context"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"slices"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/marketlens/backend/internal/marketfeed"
)

// klineBook answers klines like Binance over a fixed list of bars: with a
// startTime the first `limit` bars from it, else the last `limit` until endTime.
type klineBook struct {
	opens []int64 // seconds, ascending
	calls atomic.Int64
}

func (b *klineBook) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	b.calls.Add(1)
	query := r.URL.Query()
	number := func(name string, missing int64) int64 {
		if value, err := strconv.ParseInt(query.Get(name), 10, 64); err == nil {
			return value
		}
		return missing
	}
	limit := int(number("limit", 500))
	if limit > klinePageLimit {
		http.Error(w, `{"code":-1130}`, http.StatusBadRequest)
		return
	}
	from, to := number("startTime", -1), number("endTime", 1<<62)
	var bars []int64
	for _, open := range b.opens {
		if open*1000 >= from && open*1000 <= to {
			bars = append(bars, open)
		}
	}
	if len(bars) > limit {
		if from >= 0 {
			bars = bars[:limit]
		} else {
			bars = bars[len(bars)-limit:]
		}
	}
	rows := make([][]any, 0, len(bars))
	for _, open := range bars {
		rows = append(rows, []any{open * 1000, "1", "1", "1", "1", "1"})
	}
	_ = json.NewEncoder(w).Encode(rows)
}

func testRESTClient(t *testing.T, handler http.Handler) *restClient {
	t.Helper()
	server := httptest.NewServer(handler)
	client := newRESTClient(server.URL, Spot.apiPath, 0)
	t.Cleanup(func() {
		client.closeIdle()
		server.CloseClientConnections()
		server.Close()
	})
	return client
}

func opensOf(candles []marketfeed.Candle) []int64 {
	out := make([]int64, len(candles))
	for i, candle := range candles {
		out[i] = candle.Time
	}
	return out
}

func TestKlinesReturnsTheNewestBarsWhateverThePairMissed(t *testing.T) {
	// The client reads the clock of the book: a bar that opened between the two
	// was a bar missing from the book, and one request more.
	now := time.Now()
	bars := func(interval string, count int, keep func(age int) bool) []int64 {
		timeframe, _ := appTimeframe(interval)
		open := barOpen(timeframe, now.Unix())
		var out []int64
		for age := 0; age < count; age++ {
			if keep == nil || keep(age) {
				out = append(out, open)
			}
			open = barOpen(timeframe, open-1)
		}
		slices.Reverse(out)
		return out
	}
	books := map[string]struct {
		interval string
		opens    []int64
		more     int64
	}{
		"every bar":        {"5m", bars("5m", 8000, nil), 0},
		"a long halt":      {"5m", bars("5m", 9000, func(age int) bool { return age < 700 || age > 2400 }), 2},
		"many short halts": {"1m", bars("1m", 9000, func(age int) bool { return age%50 > 2 }), 1},
		"listed lately":    {"15m", bars("15m", 2200, nil), 0},
		"listed today":     {"1m", bars("1m", 90, nil), 0},
		"weeks":            {"1w", bars("1w", 1400, nil), 0},
		"months":           {"1M", bars("1M", 600, nil), 0},
	}
	for name, book := range books {
		t.Run(name, func(t *testing.T) {
			server := &klineBook{opens: book.opens}
			client := testRESTClient(t, server)
			client.now = func() time.Time { return now }
			middle := book.opens[len(book.opens)*3/4]
			for _, limit := range []int{1, 900, 1000, 1001, 2500, 5000} {
				for _, before := range []int64{0, middle, middle + 7} {
					want := book.opens
					end := int64(0)
					if before > 0 {
						end = before*1000 - 1
						want = want[:sortedBefore(want, before)]
					}
					want = want[max(0, len(want)-limit):]
					server.calls.Store(0)
					got, err := client.klines(context.Background(), "BTCUSDT", book.interval, limit, 0, end)
					if err != nil {
						t.Fatal(err)
					}
					// Only a halt is worth a request more than the window has pages.
					if pages := int64(limit+klineClockSkewBars+999) / 1000; server.calls.Load() > pages+book.more {
						t.Fatalf("limit %d before %d: %d requests", limit, before, server.calls.Load())
					}
					if !slices.Equal(opensOf(got), want) {
						t.Fatalf("limit %d before %d: %d bars, want %d", limit, before, len(got), len(want))
					}
				}
			}
		})
	}
}

func sortedBefore(opens []int64, before int64) int {
	index, _ := slices.BinarySearch(opens, before)
	return index
}

func TestKlinesReadsThePagesOfALongWindowTogether(t *testing.T) {
	now := time.Now().Unix() / 300 * 300
	book := &klineBook{}
	for age := int64(6000); age >= 0; age-- {
		book.opens = append(book.opens, now-age*300)
	}
	for name, end := range map[string]int64{"latest": 0, "older page": (now-600)*1000 - 1} {
		t.Run(name, func(t *testing.T) {
			// No page is answered before all five are asked for.
			var asked sync.WaitGroup
			asked.Add(5)
			all := make(chan struct{})
			go func() { asked.Wait(); close(all) }()
			var count atomic.Int64
			client := testRESTClient(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if count.Add(1) <= 5 {
					asked.Done()
				}
				select {
				case <-all:
					book.ServeHTTP(w, r)
				case <-r.Context().Done():
				}
			}))
			client.patience = time.Minute
			client.now = func() time.Time { return time.Unix(now, 0) }
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			candles, err := client.klines(ctx, "BTCUSDT", "5m", 4990, 0, end)
			if err != nil || len(candles) != 4990 {
				t.Fatalf("%d bars, error %v: a page waited for another one", len(candles), err)
			}
			if calls := count.Load(); calls != 5 {
				t.Fatalf("%d requests for five pages", calls)
			}
		})
	}
}

func TestAFailedPageFailsTheWholeRead(t *testing.T) {
	book := &klineBook{}
	for age := int64(5000); age >= 0; age-- {
		book.opens = append(book.opens, 1_790_000_100-age*300)
	}
	var calls atomic.Int64
	client := testRESTClient(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if calls.Add(1) == 2 {
			http.Error(w, "broken", http.StatusInternalServerError)
			return
		}
		book.ServeHTTP(w, r)
	}))
	candles, err := client.klines(context.Background(), "BTCUSDT", "5m", 3000, 0, 1_790_000_100_000)
	if err == nil || !strings.Contains(err.Error(), "HTTP 500") || len(candles) != 0 {
		t.Fatalf("%d bars, error %v", len(candles), err)
	}
}

func TestAStuckConnectionDoesNotHoldARead(t *testing.T) {
	book := &klineBook{opens: []int64{1_790_000_100}}
	var calls atomic.Int64
	client := testRESTClient(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if calls.Add(1) == 1 {
			<-r.Context().Done() // never answers
			return
		}
		book.ServeHTTP(w, r)
	}))
	client.patience = 50 * time.Millisecond
	started := time.Now()
	candles, err := client.klines(context.Background(), "BTCUSDT", "5m", 1, 0, 0)
	if err != nil || len(candles) != 1 {
		t.Fatalf("%d bars, error %v", len(candles), err)
	}
	if took := time.Since(started); took > 5*time.Second {
		t.Fatalf("the read took %s", took)
	}
}

func TestALostConnectionIsTriedOnceMore(t *testing.T) {
	book := &klineBook{opens: []int64{1_790_000_100}}
	var calls atomic.Int64
	broken := int64(1)
	client := testRESTClient(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if calls.Add(1) <= broken {
			conn, _, err := http.NewResponseController(w).Hijack()
			if err == nil {
				_ = conn.(*net.TCPConn).SetLinger(0)
				_ = conn.Close()
			}
			return
		}
		book.ServeHTTP(w, r)
	}))
	client.patience = time.Minute
	if candles, err := client.klines(context.Background(), "BTCUSDT", "5m", 1, 0, 0); err != nil || len(candles) != 1 {
		t.Fatalf("%d bars, error %v", len(candles), err)
	}
	// A new client: Go itself repeats a request on a connection it had kept.
	client.closeIdle()
	calls.Store(0)
	broken = 100
	if _, err := client.klines(context.Background(), "BTCUSDT", "5m", 1, 0, 0); err == nil {
		t.Fatal("a read without any answer succeeded")
	}
	if asked := calls.Load(); asked != 2 {
		t.Fatalf("%d requests for a read that fails twice", asked)
	}
}

func TestAnAnswerIsNeverAskedForAgain(t *testing.T) {
	for _, status := range []int{http.StatusBadRequest, http.StatusTooManyRequests, http.StatusInternalServerError} {
		t.Run(fmt.Sprint(status), func(t *testing.T) {
			var calls atomic.Int64
			client := testRESTClient(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				calls.Add(1)
				http.Error(w, "no", status)
			}))
			if _, err := client.klines(context.Background(), "BTCUSDT", "5m", 1, 0, 0); err == nil {
				t.Fatal("no error")
			}
			if calls.Load() != 1 {
				t.Fatalf("%d requests", calls.Load())
			}
		})
	}
}

func TestNoSecondRequestWhileBinanceAsksToBackOff(t *testing.T) {
	var calls atomic.Int64
	client := testRESTClient(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		<-r.Context().Done()
	}))
	client.patience = 50 * time.Millisecond
	ctx, cancel := context.WithTimeout(context.Background(), 400*time.Millisecond)
	defer cancel()
	time.AfterFunc(10*time.Millisecond, func() { client.backOff(time.Minute) })
	if _, err := client.klines(ctx, "BTCUSDT", "5m", 1, 0, 0); err == nil {
		t.Fatal("no error")
	}
	if calls.Load() != 1 {
		t.Fatalf("%d requests while Binance asked to back off", calls.Load())
	}
}
