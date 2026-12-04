package mt5stream

import (
	"context"
	"errors"
	"reflect"
	"testing"
	"time"
)

func monthlyWarmCandles(count int) []Candle {
	candles := make([]Candle, count)
	start := time.Date(2006, time.January, 1, 0, 0, 0, 0, time.UTC)
	for i := range candles {
		candles[i] = Candle{
			Time:  start.AddDate(0, i, 0).Unix(),
			Open:  20,
			High:  21,
			Low:   19,
			Close: 20.5,
		}
	}
	return candles
}

func startWarmerTestService(t *testing.T) (*Service, *historyBridgeHarness) {
	t.Helper()
	bridge := newHistoryBridgeHarness(t)
	service := NewService(Config{Enabled: true, BridgeURL: bridge.url, DialTimeout: time.Second})
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	service.Start(ctx)
	waitForServiceConnection(t, service)
	return service, bridge
}

func nextWarmRequest(t *testing.T, bridge *historyBridgeHarness, within time.Duration) map[string]any {
	t.Helper()
	select {
	case request := <-bridge.requests:
		return request
	case <-time.After(within):
		t.Fatalf("no warm request within %s", within)
		return nil
	}
}

func TestHistoryWarmerReadsMonthlyDeeperUntilHistoryEnds(t *testing.T) {
	service, bridge := startWarmerTestService(t)

	done := make(chan bool, 1)
	go func() { done <- service.warmSymbol(context.Background(), "XAGUSDM") }()

	// The terminal holds 60 monthly bars: two full steps, then a short read
	// that is confirmed once without growth.
	answers := []int{24, 48, 60, 60}
	limits := []float64{}
	for _, count := range answers {
		request := nextWarmRequest(t, bridge, 3*time.Second)
		if request["timeframe"] != "1M" || request["symbol"] != "XAGUSDM" {
			t.Fatalf("unexpected warm request: %+v", request)
		}
		if _, refresh := request["refresh"]; refresh {
			t.Fatalf("warm read must not force a refresh: %+v", request)
		}
		limits = append(limits, request["limit"].(float64))
		bridge.replies <- HistoryMessage{Candles: monthlyWarmCandles(count)}
	}

	select {
	case ok := <-done:
		if !ok {
			t.Fatalf("warmSymbol reported failure")
		}
	case <-time.After(3 * time.Second):
		t.Fatalf("warmSymbol did not stop at the start of history")
	}
	if want := []float64{24, 48, 72, 72}; !reflect.DeepEqual(limits, want) {
		t.Fatalf("warm limits = %v, want %v", limits, want)
	}
}

func TestHistoryWarmerReportsFailedReads(t *testing.T) {
	service, bridge := startWarmerTestService(t)

	done := make(chan bool, 1)
	go func() { done <- service.warmSymbol(context.Background(), "XAGUSDM") }()
	nextWarmRequest(t, bridge, 3*time.Second)
	bridge.replies <- HistoryMessage{Error: "symbol not found"}

	select {
	case ok := <-done:
		if ok {
			t.Fatalf("a failed warm read must be retried later, not marked warm")
		}
	case <-time.After(3 * time.Second):
		t.Fatalf("warmSymbol did not return after a failed read")
	}
}

func TestHistoryWarmerYieldsToUserHistoryReads(t *testing.T) {
	service, bridge := startWarmerTestService(t)

	// A user read holds the single MT5 history slot.
	service.historySlots <- struct{}{}
	done := make(chan bool, 1)
	go func() { done <- service.warmSymbol(context.Background(), "XAGUSDM") }()
	select {
	case request := <-bridge.requests:
		t.Fatalf("warm read started while the history slot was busy: %+v", request)
	case <-time.After(600 * time.Millisecond):
	}

	// The user read finished just now: the warmer still waits its grace.
	service.noteUserHistoryRequest()
	<-service.historySlots
	select {
	case request := <-bridge.requests:
		t.Fatalf("warm read started right after a user read: %+v", request)
	case <-time.After(warmIdleGrace / 2):
	}

	request := nextWarmRequest(t, bridge, warmIdleGrace+2*time.Second)
	if request["timeframe"] != "1M" {
		t.Fatalf("unexpected warm request: %+v", request)
	}
	bridge.replies <- HistoryMessage{Candles: monthlyWarmCandles(10)}
	nextWarmRequest(t, bridge, 3*time.Second)
	bridge.replies <- HistoryMessage{Candles: monthlyWarmCandles(10)}
	if ok := <-done; !ok {
		t.Fatalf("warmSymbol reported failure")
	}
}

func TestHistoryWarmCandidatesPutFollowedThenOpenedSymbolsFirst(t *testing.T) {
	service := NewService(Config{Enabled: true, BridgeURL: "ws://localhost:8765"})
	service.symbols = []Symbol{
		{Name: "AUDJPYm", CurrencyBase: "AUD", CurrencyProfit: "JPY"},
		{Name: "EURUSDm", CurrencyBase: "EUR", CurrencyProfit: "USD"},
		{Name: "USDJPYm", CurrencyBase: "USD", CurrencyProfit: "JPY"},
		{Name: "XAGUSDm"},
		{Name: "GBPUSDm", CurrencyBase: "GBP", CurrencyProfit: "USD"},
	}
	service.noteHistoryOpened("XAGUSDM")
	time.Sleep(2 * time.Millisecond)
	service.noteHistoryOpened("USDJPYM")
	followed := func(context.Context) ([]string, error) {
		// Watchlists store the user's names; another broker's symbol is skipped.
		return []string{"EURUSD", "NOT_LISTED", "USDJPY"}, nil
	}
	state := historyWarmState{
		warmed: map[string]struct{}{"GBPUSDM": {}},
		failed: map[string]time.Time{},
	}

	got := service.warmCandidates(context.Background(), followed, state)
	want := []string{"EURUSDM", "USDJPYM", "XAGUSDM", "AUDJPYM"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("warm order = %v, want %v", got, want)
	}

	// A symbol whose warm read just failed waits before it is tried again; a
	// failing source still leaves the catalog to warm.
	state.failed["EURUSDM"] = time.Now()
	failing := func(context.Context) ([]string, error) { return nil, errors.New("db down") }
	got = service.warmCandidates(context.Background(), failing, state)
	want = []string{"USDJPYM", "XAGUSDM", "AUDJPYM"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("warm order after failure = %v, want %v", got, want)
	}
	state.failed["EURUSDM"] = time.Now().Add(-warmRetryAfter - time.Minute)
	if got = service.warmCandidates(context.Background(), nil, state); got[0] != "USDJPYM" || len(got) != 4 {
		t.Fatalf("expired failure not retried: %v", got)
	}
}

func TestHistoryRecordsUserReadsForTheWarmer(t *testing.T) {
	service, bridge := startWarmerTestService(t)

	result := make(chan HistorySnapshot, 1)
	go func() {
		result <- service.History(context.Background(), "xagusdm", "1D", 90, 0, false)
	}()
	nextWarmRequest(t, bridge, 3*time.Second)
	service.mu.RLock()
	_, opened := service.openedSymbols["XAGUSDM"]
	recent := time.Since(service.lastUserHistoryAt) < time.Second
	service.mu.RUnlock()
	if !opened || !recent {
		t.Fatalf("user read not recorded: opened=%v recent=%v", opened, recent)
	}
	bridge.replies <- HistoryMessage{Candles: monthlyWarmCandles(5)}
	<-result
}
