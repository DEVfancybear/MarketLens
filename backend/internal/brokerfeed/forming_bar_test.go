package brokerfeed

import (
	"context"
	"testing"
	"time"
)

// Production 2026-12-11: a cold BTCUSDm chart got its cached window with the
// forming bar's close at 46,222 while the stream was at 46,437; the chart
// jumped to the streamed price on its first refresh.
func TestHistoryFoldsTheStreamedTickIntoACachedFormingBar(t *testing.T) {
	service, bridge := startWarmerTestService(t)

	first := make(chan HistorySnapshot, 1)
	go func() { first <- service.History(context.Background(), "XAGUSDM", "1D", 6, 0, false) }()
	request := nextBridgeRequest(t, bridge)
	bridge.replies <- freshReply(request, dailyCandles(1000, 6))
	<-first

	formingOpen := int64(1005) * 86_400
	service.applyTick(Tick{Symbol: "XAGUSDM", Bid: 33, Ask: 33.1, Timestamp: formingOpen + 3_600})

	got := service.History(context.Background(), "XAGUSDM", "1D", 6, 0, false)
	if got.RefreshPending || len(got.Candles) != 6 {
		t.Fatalf("cached window = %d candles, pending=%v, want 6 served from memory", len(got.Candles), got.RefreshPending)
	}
	last := got.Candles[5]
	if last.Close != 33 || last.High != 33 || last.Low != 29 || last.Open != 30 {
		t.Fatalf("forming bar = %+v, want close/high 33 from the tick, open 30, low 29", last)
	}
	if cached := service.cachedHistory("XAGUSDM", "1D", 6, 0); cached[5].Close != 30.5 {
		t.Fatalf("the cache itself changed: close %v", cached[5].Close)
	}
	select {
	case extra := <-bridge.requests:
		t.Fatalf("a current cached window asked MT5 again: %+v", extra)
	case <-time.After(50 * time.Millisecond):
	}
}

func TestWithLatestTickKeepsBarsTheTickIsNotIn(t *testing.T) {
	bars := dailyCandles(1000, 3)
	open := bars[2].Time
	cases := map[string]Tick{
		"before the forming bar": {Bid: 40, Timestamp: open - 1},
		"in the next bar":        {Bid: 40, Timestamp: open + 86_400},
		"no price":               {Bid: 0, Timestamp: open + 10},
	}
	for name, tick := range cases {
		if got := withLatestTick(bars, tick, "1D"); got[2].Close != 30.5 {
			t.Fatalf("%s: close = %v, want the cached 30.5", name, got[2].Close)
		}
	}
	if got := withLatestTick(bars, Tick{Bid: 28, Timestamp: open + 10}, "1D"); got[2].Close != 28 || got[2].Low != 28 {
		t.Fatalf("a lower tick in the bar = %+v, want close and low 28", got[2])
	}
}

func TestTickInBarFollowsTheCalendarMonth(t *testing.T) {
	feb := time.Date(2026, 2, 1, 0, 0, 0, 0, time.UTC).Unix()
	if !tickInBar("1M", feb, time.Date(2026, 2, 28, 23, 0, 0, 0, time.UTC).Unix()) {
		t.Fatal("28 Feb is in the February bar")
	}
	if tickInBar("1M", feb, time.Date(2026, 3, 1, 0, 0, 1, 0, time.UTC).Unix()) {
		t.Fatal("1 Mar is not in the February bar")
	}
}
