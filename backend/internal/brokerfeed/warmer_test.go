package brokerfeed

import (
	"context"
	"fmt"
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

// answerWarmReads answers the next len(answers) warm reads with that many
// bars each and returns the requested (symbol, limit) pairs; every read must be
// for `timeframe`.
func answerWarmReads(t *testing.T, bridge *historyBridgeHarness, answers ...int) []string {
	t.Helper()
	return answerWarmReadsFor(t, bridge, "1M", answers...)
}

func answerWarmReadsFor(t *testing.T, bridge *historyBridgeHarness, timeframe string, answers ...int) []string {
	t.Helper()
	reads := []string{}
	for _, count := range answers {
		request := nextWarmRequest(t, bridge, 3*time.Second)
		if request["timeframe"] != timeframe {
			t.Fatalf("warm request %+v, want timeframe %s", request, timeframe)
		}
		if _, refresh := request["refresh"]; refresh {
			t.Fatalf("warm read must not force a refresh: %+v", request)
		}
		reads = append(reads, fmt.Sprintf("%s:%d", request["symbol"], int(request["limit"].(float64))))
		bridge.replies <- HistoryMessage{Candles: monthlyWarmCandles(count)}
	}
	return reads
}

func deepMonthlyStage() warmStage { return warmStages[len(warmStages)-1] }

func intradayStage(t *testing.T) warmStage {
	t.Helper()
	for _, stage := range warmStages {
		if stage.timeframe == "4H" {
			return stage
		}
	}
	t.Fatal("no 4H stage")
	return warmStage{}
}

// Stocks users follow or opened get their whole history of regular sessions.
func TestHistoryWarmerReadsEverySessionOfOpenedStocks(t *testing.T) {
	now := time.Date(2026, 12, 22, 12, 0, 0, 0, time.UTC)
	reads := serveStock(t, stockHalfHours(time.Date(2025, 1, 2, 0, 0, 0, 0, time.UTC), now))
	stage := warmStage{}
	for _, candidate := range warmStages {
		if candidate.sessions {
			stage = candidate
		}
	}
	if got := reads.service.warmCandidates(nil, newHistoryWarmState(), stage); len(got) != 0 {
		t.Fatalf("a stock nobody opened: %v", got)
	}
	reads.service.noteHistoryOpened("AAPLM")
	if got := reads.service.warmCandidates([]string{"EURUSDM"}, newHistoryWarmState(), stage); !reflect.DeepEqual(got, []string{"AAPLM"}) {
		t.Fatalf("sessions candidates = %v", got)
	}
	if result := reads.service.warmSessions(context.Background(), "AAPLM", stage, 0); !result.ok || !result.exhausted {
		t.Fatalf("result = %+v", result)
	}
	days, _, atStart := reads.service.stockSeries("AAPLM").read()
	if want := foldRegularSessions(reads.bars, false); !atStart || !reflect.DeepEqual(days, want) {
		t.Fatalf("%d of %d sessions, at start %v", len(days), len(want), atStart)
	}
}

func TestFXCMWarmsDaysThenHoursOfItsOwnSymbols(t *testing.T) {
	stages := []string{}
	for _, stage := range warmStagesOf("fxcm") {
		stages = append(stages, fmt.Sprintf("%s:%d", stage.timeframe, stage.bars))
	}
	if want := []string{"1D:1200", "1H:600"}; !reflect.DeepEqual(stages, want) {
		t.Fatalf("FXCM stages = %v", stages)
	}
	followed := WarmSymbolsOf("FXCM:", func(context.Context) ([]string, error) {
		return []string{"EURUSDm", "FXCM:GBPUSD", "BINANCE:BTCUSDT", "fxcm:eurusd"}, nil
	})
	if got, err := followed(context.Background()); err != nil || !reflect.DeepEqual(got, []string{"GBPUSD", "EURUSD"}) {
		t.Fatalf("FXCM symbols of the watchlists = %v, %v", got, err)
	}
	if WarmSymbolsOf("FXCM:", nil) != nil {
		t.Fatal("no database, no followed symbols")
	}
}

func TestHistoryWarmerReadsMonthlyDeeperUntilHistoryEnds(t *testing.T) {
	service, bridge := startWarmerTestService(t)

	done := make(chan warmResult, 1)
	go func() { done <- service.warmSeries(context.Background(), "XAGUSDM", deepMonthlyStage(), 0) }()

	// The terminal holds 60 monthly bars: two full steps, then a short read
	// that is confirmed once without growth.
	reads := answerWarmReads(t, bridge, 24, 48, 60, 60)
	select {
	case result := <-done:
		if !result.ok || !result.exhausted || result.depth != 60 {
			t.Fatalf("warm result = %+v, want ok, exhausted at 60", result)
		}
	case <-time.After(3 * time.Second):
		t.Fatalf("warmSymbol did not stop at the start of history")
	}
	if want := []string{"XAGUSDM:24", "XAGUSDM:48", "XAGUSDM:72", "XAGUSDM:72"}; !reflect.DeepEqual(reads, want) {
		t.Fatalf("warm reads = %v, want %v", reads, want)
	}
}

func TestHistoryWarmerDeepensFromTheDepthAlreadyWarmed(t *testing.T) {
	service, bridge := startWarmerTestService(t)

	done := make(chan warmResult, 1)
	go func() {
		done <- service.warmSeries(context.Background(), "EURAUDM", warmStage{timeframe: "1M", bars: 120, step: warmMonthlyStep}, warmShallowBars)
	}()
	reads := answerWarmReads(t, bridge, 96, 120)
	if result := <-done; !result.ok || result.exhausted || result.depth != 120 {
		t.Fatalf("warm result = %+v, want ok at 120", result)
	}
	if want := []string{"EURAUDM:96", "EURAUDM:120"}; !reflect.DeepEqual(reads, want) {
		t.Fatalf("warm reads = %v, want %v", reads, want)
	}
}

func TestHistoryWarmerReportsFailedReads(t *testing.T) {
	service, bridge := startWarmerTestService(t)

	done := make(chan warmResult, 1)
	go func() { done <- service.warmSeries(context.Background(), "XAGUSDM", warmStages[0], 0) }()
	nextWarmRequest(t, bridge, 3*time.Second)
	bridge.replies <- HistoryMessage{Error: "symbol not found"}

	select {
	case result := <-done:
		if result.ok {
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
	done := make(chan warmResult, 1)
	go func() { done <- service.warmSeries(context.Background(), "XAGUSDM", warmStages[0], 0) }()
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
	answerWarmReads(t, bridge, 10)
	if result := <-done; !result.ok {
		t.Fatalf("warmSymbol reported failure")
	}
}

// Production 2026-12-04: warming each symbol to full depth in catalog order
// reached ~17 of 358 symbols in 10 minutes. Every symbol now gets its first
// load's depth before any symbol is deepened.
func TestHistoryWarmerWarmsEverySymbolShallowBeforeDeepening(t *testing.T) {
	service, bridge := startWarmerTestService(t)
	service.mu.Lock()
	service.symbols = []Symbol{
		{Name: "AAPLm", Path: `Standard\Stocks\AAPLm`},
		{Name: "XAGUSDm", Path: `Standard\Forex\XAGUSDm`},
	}
	service.mu.Unlock()

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go service.runHistoryWarmer(ctx, nil, time.Hour)

	reads := answerWarmReads(t, bridge, 24, 48, 72, 24, 48, 72)
	want := []string{
		"XAGUSDM:24", "XAGUSDM:48", "XAGUSDM:72",
		"AAPLM:24", "AAPLM:48", "AAPLM:72",
	}
	if !reflect.DeepEqual(reads, want) {
		t.Fatalf("shallow stage reads = %v, want %v", reads, want)
	}
	// Then one daily read per symbol (indicators ask for daily bars), and one
	// first-load read of 4H and of 1W, in the same order.
	// A stock's days are built from half hours, so it gets those instead.
	if got := answerWarmReadsFor(t, bridge, "1D", 800); !reflect.DeepEqual(got, []string{"XAGUSDM:800"}) {
		t.Fatalf("1D stage reads = %v", got)
	}
	if got := answerWarmReadsFor(t, bridge, "30m", 5000); !reflect.DeepEqual(got, []string{"AAPLM:5000"}) {
		t.Fatalf("stock half hour reads = %v", got)
	}
	if got := answerWarmReadsFor(t, bridge, "4H", 400, 400); !reflect.DeepEqual(got, []string{"XAGUSDM:400", "AAPLM:400"}) {
		t.Fatalf("4H stage reads = %v", got)
	}
	if got := answerWarmReadsFor(t, bridge, "1W", 100); !reflect.DeepEqual(got, []string{"XAGUSDM:100"}) {
		t.Fatalf("1W stage reads = %v", got)
	}
	// Then 1H, 30m, 15m and 2H first loads for priority symbols only: the
	// stock nobody follows or opened is skipped.
	for _, stage := range []struct {
		timeframe string
		bars      int
	}{{"1H", 600}, {"30m", 720}, {"15m", 900}, {"2H", 500}} {
		want := []string{fmt.Sprintf("XAGUSDM:%d", stage.bars)}
		if got := answerWarmReadsFor(t, bridge, stage.timeframe, stage.bars); !reflect.DeepEqual(got, want) {
			t.Fatalf("%s stage reads = %v, want %v", stage.timeframe, got, want)
		}
	}
	if next := answerWarmReads(t, bridge, 96); next[0] != "XAGUSDM:96" {
		t.Fatalf("deep stage started with %v, want XAGUSDM:96", next)
	}
}

// Production 2026-12-04: symbols warmed to 1M still paid 1.2-2.5 s on their
// first 4H read and 0.75-1.4 s on 1W. A young symbol with fewer 4H bars than
// the first load is confirmed once and then left alone.
func TestHistoryWarmerReadsTheIntradayFirstLoadOnce(t *testing.T) {
	service, bridge := startWarmerTestService(t)
	intraday := intradayStage(t)
	if intraday.timeframe != "4H" || intraday.bars != warmIntradayBars || intraday.step != warmIntradayBars {
		t.Fatalf("intraday stage = %+v", intraday)
	}

	done := make(chan warmResult, 1)
	go func() { done <- service.warmSeries(context.Background(), "EURCADM", intraday, 0) }()
	if reads := answerWarmReadsFor(t, bridge, "4H", 400); !reflect.DeepEqual(reads, []string{"EURCADM:400"}) {
		t.Fatalf("4H warm reads = %v", reads)
	}
	if result := <-done; !result.ok || result.exhausted || result.depth != warmIntradayBars {
		t.Fatalf("warm result = %+v, want ok at %d", result, warmIntradayBars)
	}

	go func() { done <- service.warmSeries(context.Background(), "NEWIPOM", intraday, 0) }()
	answerWarmReadsFor(t, bridge, "4H", 150, 150)
	if result := <-done; !result.ok || !result.exhausted || result.depth != 150 {
		t.Fatalf("young symbol result = %+v, want exhausted at 150", result)
	}
}

func TestHistoryWarmCandidatesOrder(t *testing.T) {
	service := NewService(Config{Enabled: true, BridgeURL: "ws://localhost:8765"})
	service.symbols = []Symbol{
		{Name: "1INCHUSDm", Path: `Standard\Crypto\1INCHUSDm`},
		{Name: "AAPLm", Path: `Standard\Stocks\AAPLm`},
		{Name: "AUDJPYm", Path: `Standard\Forex\AUDJPYm`, CurrencyBase: "AUD", CurrencyProfit: "JPY"},
		{Name: "BTCUSDm", Path: `Standard\Crypto\BTCUSDm`, Visible: true},
		{Name: "EURUSDm", Path: `Standard\Forex\EURUSDm`, CurrencyBase: "EUR", CurrencyProfit: "USD"},
		{Name: "GBPUSDm", Path: `Standard\Forex\GBPUSDm`, CurrencyBase: "GBP", CurrencyProfit: "USD"},
		{Name: "UKOILm", Path: `Standard\Energies\UKOILm`},
		{Name: "US30m", Path: `Standard\Indices\US30m`},
		{Name: "USDVNDm", Path: `Standard\Forex_Indicator\USDVNDm`},
		{Name: "USDJPYm", Path: `Standard\Forex\USDJPYm`, CurrencyBase: "USD", CurrencyProfit: "JPY"},
		{Name: "XAGUSDm", Path: `Standard\Forex\XAGUSDm`},
	}
	service.noteHistoryOpened("AAPLM")
	time.Sleep(2 * time.Millisecond)
	service.noteHistoryOpened("USDJPYM")
	// Watchlists store the user's names; another broker's symbol is skipped.
	followed := []string{"EURUSD", "NOT_LISTED"}
	state := newHistoryWarmState()
	state.depth[warmSeriesKey("GBPUSDM", "1M")] = warmShallowBars

	got := service.warmCandidates(followed, state, warmStages[0])
	want := []string{
		"EURUSDM",          // watchlist
		"USDJPYM", "AAPLM", // opened, newest first
		"BTCUSDM",            // Market Watch
		"AUDJPYM", "XAGUSDM", // currencies and metals (GBPUSDM is warm)
		"US30M", "UKOILM", "1INCHUSDM", // indices, commodities, crypto
		"USDVNDM", // indicator-only rate last
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("warm order = %v, want %v", got, want)
	}

	// The deep stage still includes GBPUSDM; failed and exhausted symbols wait.
	state.failed["EURUSDM"] = time.Now()
	state.exhausted[warmSeriesKey("AAPLM", "1M")] = struct{}{}
	got = service.warmCandidates(followed, state, deepMonthlyStage())
	if got[0] != "USDJPYM" || contains(got, "EURUSDM") || contains(got, "AAPLM") || !contains(got, "GBPUSDM") {
		t.Fatalf("deep stage order = %v", got)
	}
	state.failed["EURUSDM"] = time.Now().Add(-warmRetryAfter - time.Minute)
	if got = service.warmCandidates(followed, state, deepMonthlyStage()); got[0] != "EURUSDM" {
		t.Fatalf("expired failure not retried first: %v", got)
	}
	// A series warm on 1M is not warm on 4H: GBPUSDM still needs its 4H read,
	// and AAPLM's exhausted 1M does not skip its 4H.
	got = service.warmCandidates(followed, state, intradayStage(t))
	if !contains(got, "GBPUSDM") || !contains(got, "AAPLM") {
		t.Fatalf("4H stage candidates = %v", got)
	}
}

// Production 2026-12-04: each interval is built separately (on 4H-warmed
// symbols the first 1H/30m/15m/2H reads still took 0.7-1.7 s), too costly for
// all 358 symbols. Those stages warm watchlists, opened symbols and currencies
// and metals only.
func TestHistoryWarmCandidatesForPriorityStages(t *testing.T) {
	service := NewService(Config{Enabled: true, BridgeURL: "ws://localhost:8765"})
	service.symbols = []Symbol{
		{Name: "AAPLm", Path: `Standard\Stocks\AAPLm`},
		{Name: "AUDJPYm", Path: `Standard\Forex\AUDJPYm`},
		{Name: "BTCUSDm", Path: `Standard\Crypto\BTCUSDm`, Visible: true},
		{Name: "EURUSDm", Path: `Standard\Forex\EURUSDm`},
		{Name: "TSLAm", Path: `Standard\Stocks\TSLAm`},
		{Name: "US30m", Path: `Standard\Indices\US30m`},
		{Name: "USDVNDm", Path: `Standard\Forex_Indicator\USDVNDm`},
		{Name: "XAUUSDm", Path: `Standard\Forex\XAUUSDm`},
	}
	service.noteHistoryOpened("AAPLM")
	followed := []string{"US30"}
	state := newHistoryWarmState()
	state.depth[warmSeriesKey("XAUUSDM", "30m")] = warm30MinuteBars

	priority := []string{}
	for _, stage := range warmStages {
		if stage.priorityOnly {
			priority = append(priority, stage.timeframe)
		}
	}
	if want := []string{"1M", warmStockSessions, "1H", "30m", "15m", "2H"}; !reflect.DeepEqual(priority, want) {
		t.Fatalf("priority stages = %v, want %v", priority, want)
	}
	if last := deepMonthlyStage(); last.priorityOnly || last.timeframe != "1M" {
		t.Fatalf("deep 1M stage must stay last and cover every symbol: %+v", last)
	}

	stage := warmStage{timeframe: "30m", bars: warm30MinuteBars, step: warm30MinuteBars, priorityOnly: true}
	got := service.warmCandidates(followed, state, stage)
	want := []string{"US30M", "AAPLM", "AUDJPYM", "EURUSDM"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("priority 30m candidates = %v, want %v", got, want)
	}
}

func TestWarmClassRank(t *testing.T) {
	cases := map[string]int{
		`Standard\Forex\EURUSDm`:          0,
		`Metals\XAUUSD`:                   0,
		`Standard\Indices\US30m`:          1,
		`Standard\Idx_Enlarge\US30_x10m`:  1,
		`Standard\Energies\UKOILm`:        2,
		`Standard\CryptoCross\BTCXAUm`:    3,
		`Standard\Stocks\AAPLm`:           4,
		`Standard\Forex_Indicator\USDVND`: 6,
		`EURUSD`:                          5,
	}
	for path, want := range cases {
		if got := warmClassRank(path); got != want {
			t.Errorf("warmClassRank(%q) = %d, want %d", path, got, want)
		}
	}
}

func contains(values []string, value string) bool {
	for _, item := range values {
		if item == value {
			return true
		}
	}
	return false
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
