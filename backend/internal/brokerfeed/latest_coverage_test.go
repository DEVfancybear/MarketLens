package brokerfeed

import (
	"context"
	"fmt"
	"testing"
	"time"

	"github.com/marketlens/backend/internal/marketfeed"
)

func dailyCandles(first, count int) []Candle {
	candles := make([]Candle, count)
	for i := range candles {
		day := int64(first+i) * 86_400
		candles[i] = Candle{Time: day, Open: 30, High: 31, Low: 29, Close: 30.5}
	}
	return candles
}

func freshReply(request map[string]any, candles []Candle) HistoryMessage {
	fresh := false
	known := true
	last := candles[len(candles)-1].Time
	return HistoryMessage{
		Type: "history", Source: "mt5", RequestID: fmt.Sprint(request["id"]),
		Symbol: fmt.Sprint(request["symbol"]), Timeframe: fmt.Sprint(request["timeframe"]),
		Candles: candles, Stale: &fresh, FreshnessKnown: &known,
		LastBarTime: last, MinimumFreshBarTime: last,
	}
}

func nextBridgeRequest(t *testing.T, bridge *historyBridgeHarness) map[string]any {
	t.Helper()
	select {
	case request := <-bridge.requests:
		return request
	case <-time.After(2 * time.Second):
		t.Fatal("no bridge request")
		return nil
	}
}

// Production 2026-12-04: the watchlist's daily-change quote read 6 daily bars
// of XAGUSDm; the chart's 300-bar 1D request then got those 6 bars marked
// fresh and complete, and filled in only after its older pages loaded.
func TestHistoryDoesNotServeAShortCachedReadAsTheLatestWindow(t *testing.T) {
	service, bridge := startWarmerTestService(t)

	quote := make(chan HistorySnapshot, 1)
	go func() { quote <- service.History(context.Background(), "XAGUSDM", "1D", 6, 0, false) }()
	request := nextBridgeRequest(t, bridge)
	bridge.replies <- freshReply(request, dailyCandles(1000, 6))
	if got := <-quote; len(got.Candles) != 6 {
		t.Fatalf("quote read = %d candles, want 6", len(got.Candles))
	}

	chart := service.History(context.Background(), "XAGUSDM", "1D", 300, 0, false)
	if !chart.RefreshPending {
		t.Fatalf("6 cached bars served as the complete 300-bar window: %d candles, pending=false",
			len(chart.Candles))
	}
	fill := nextBridgeRequest(t, bridge)
	if got := int(fill["limit"].(float64)); got != 300 {
		t.Fatalf("fill limit = %d, want 300", got)
	}
	bridge.replies <- freshReply(fill, dailyCandles(706, 300))

	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		chart = service.History(context.Background(), "XAGUSDM", "1D", 300, 0, false)
		if len(chart.Candles) == 300 && !chart.RefreshPending {
			// A later quote read stays a cache hit of the deep window.
			if quoteAgain := service.History(context.Background(), "XAGUSDM", "1D", 6, 0, false); len(quoteAgain.Candles) != 6 || quoteAgain.RefreshPending {
				t.Fatalf("quote after fill = %d candles, pending=%v", len(quoteAgain.Candles), quoteAgain.RefreshPending)
			}
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("chart window = %d candles, pending=%v, want 300 complete", len(chart.Candles), chart.RefreshPending)
}

func TestHistoryServesAShortSeriesOnceMT5ReachedItsFirstBar(t *testing.T) {
	service, bridge := startWarmerTestService(t)

	first := make(chan HistorySnapshot, 1)
	go func() { first <- service.History(context.Background(), "NEWLISTM", "1M", 60, 0, false) }()
	seed := nextBridgeRequest(t, bridge)
	// The symbol has only 10 monthly bars.
	bridge.replies <- freshReply(seed, dailyCandles(1, 10))
	<-first
	fill := nextBridgeRequest(t, bridge)
	bridge.replies <- freshReply(fill, dailyCandles(1, 10))

	deadline := time.Now().Add(2 * time.Second)
	var got HistorySnapshot
	for time.Now().Before(deadline) {
		got = service.History(context.Background(), "NEWLISTM", "1M", 60, 0, false)
		if !got.RefreshPending {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	if len(got.Candles) != 10 || got.RefreshPending {
		t.Fatalf("short series = %d candles, pending=%v, want 10 complete", len(got.Candles), got.RefreshPending)
	}
	select {
	case extra := <-bridge.requests:
		t.Fatalf("a complete short series asked MT5 again: %+v", extra)
	case <-time.After(100 * time.Millisecond):
	}
}

func TestLatestCoverageExtendsOnOverlapAndResetsAcrossAGap(t *testing.T) {
	service := NewService(Config{Enabled: true, BridgeURL: "ws://localhost:8765"})
	store := func(candles []Candle, requested int) {
		service.mu.Lock()
		key := historyKey("EURUSD", "1D")
		service.history[key] = marketfeed.MergeCandles(service.history[key], candles)
		service.mu.Unlock()
		service.recordLatestCoverage("EURUSD", "1D", requested, candles)
	}

	store(dailyCandles(100, 300), 300)
	// An open chart's 5-bar refresh overlaps the window: depth is kept.
	store(dailyCandles(397, 5), 5)
	if window, complete := service.cachedLatestWindow("EURUSD", "1D", 300); !complete || len(window) != 300 ||
		window[len(window)-1].Time != int64(401)*86_400 {
		t.Fatalf("overlapping refresh lost depth: %d bars, complete=%v", len(window), complete)
	}

	// A Go-to window far in the past is not part of the latest window.
	service.mu.Lock()
	key := historyKey("EURUSD", "1D")
	service.history[key] = marketfeed.MergeCandles(service.history[key], dailyCandles(10, 50))
	service.mu.Unlock()
	if window, _ := service.cachedLatestWindow("EURUSD", "1D", 400); window[0].Time != int64(100)*86_400 {
		t.Fatalf("latest window included a disjoint Go-to window: first=%d", window[0].Time/86_400)
	}

	// The bridge was down for days: a refresh that does not overlap resets depth.
	store(dailyCandles(500, 5), 5)
	if window, complete := service.cachedLatestWindow("EURUSD", "1D", 300); complete || len(window) != 5 {
		t.Fatalf("refresh across a gap kept old depth: %d bars, complete=%v", len(window), complete)
	}
}

// An indicator asks for the 501 daily bars before the chart's first day, a
// different cursor for every chart. Once the daily series was read deeply, MT5
// is not asked again.
func TestHistoryAnswersOlderDailyBarsFromTheDeepDailyRead(t *testing.T) {
	service, bridge := startWarmerTestService(t)
	done := make(chan warmResult, 1)
	go func() {
		done <- service.warmSeries(context.Background(), "EURCADM", warmStage{timeframe: "1D", bars: 800, step: 800}, 0)
	}()
	bridge.replies <- freshReply(nextBridgeRequest(t, bridge), dailyCandles(1000, 800))
	<-done

	day := int64(86_400)
	page := service.History(context.Background(), "EURCADm", "1D", 501, 1790*day, false)
	if len(page.Candles) != 501 || page.Candles[0].Time != 1289*day || page.Candles[500].Time != 1789*day ||
		page.HasMore == nil || !*page.HasMore {
		t.Fatalf("page = %d bars from %+v", len(page.Candles), page.Candles[:min(1, len(page.Candles))])
	}
	select {
	case extra := <-bridge.requests:
		t.Fatalf("asked MT5 again: %+v", extra)
	case <-time.After(50 * time.Millisecond):
	}

	// The newest bar may have been read while it formed: ask MT5.
	reply := make(chan HistorySnapshot, 1)
	go func() { reply <- service.History(context.Background(), "EURCADm", "1D", 501, 1800*day, false) }()
	bridge.replies <- freshReply(nextBridgeRequest(t, bridge), dailyCandles(1299, 501))
	if got := <-reply; len(got.Candles) != 501 || got.Candles[500].Time != 1799*day {
		t.Fatalf("page after the newest bar = %d bars", len(got.Candles))
	}
}
