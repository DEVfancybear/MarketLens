package brokerfeed

import (
	"context"
	"reflect"
	"testing"
	"time"

	"github.com/marketlens/backend/internal/marketfeed"
)

func day(t *testing.T, value string) int64 {
	t.Helper()
	return utc(t, value+" 00:00")
}

// NYSE holiday and early-closing calendar 2026-2028 (nyse.com/markets/hours-calendars).
func TestRegularSessionsFollowTheExchangeCalendar(t *testing.T) {
	closed := []string{
		"2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25", "2026-06-19", "2026-07-03", "2026-09-07", "2026-11-26", "2026-12-25",
		"2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31", "2027-06-18", "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24",
		"2028-01-17", "2028-02-21", "2028-04-14", "2028-05-29", "2028-06-19", "2028-07-04", "2028-09-04", "2028-11-23", "2028-12-25",
	}
	early := map[string]bool{"2026-11-27": true, "2026-12-24": true, "2027-11-26": true, "2028-07-03": true, "2028-11-24": true}
	holidays := map[string]bool{}
	for _, date := range closed {
		holidays[date] = true
	}
	for date := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC); date.Year() < 2029; date = date.AddDate(0, 0, 1) {
		key := date.Format("2006-01-02")
		weekend := date.Weekday() == time.Saturday || date.Weekday() == time.Sunday
		session, ok := marketfeed.RegularSessionOn(date.Year(), date.Month(), date.Day())
		if ok == (weekend || holidays[key]) {
			t.Errorf("%s: trading day = %v", key, ok)
			continue
		}
		if !ok {
			continue
		}
		wantClose := "16:00"
		if early[key] {
			wantClose = "13:00"
		}
		open, closing := time.Unix(session.Open, 0).In(marketfeed.NewYorkLocation), time.Unix(session.Close, 0).In(marketfeed.NewYorkLocation)
		if session.Day != date.Unix() || open.Format("2006-01-02 15:04") != key+" 09:30" || closing.Format("2006-01-02 15:04") != key+" "+wantClose {
			t.Errorf("%s: session %s to %s", key, open, closing)
		}
	}
}

func halfHour(t *testing.T, at string, open, high, low, close float64) Candle {
	t.Helper()
	return Candle{Time: utc(t, at), Open: open, High: high, Low: low, Close: close, Volume: 1}
}

func TestStockDaysHoldTheRegularSessionOnly(t *testing.T) {
	source := []Candle{
		halfHour(t, "2026-12-18 20:30", 5, 6, 4, 5), // 15:30 New York, cut session
		halfHour(t, "2026-12-21 14:00", 9, 99, 1, 9),
		halfHour(t, "2026-12-21 14:30", 10, 12, 9, 11),
		halfHour(t, "2026-12-21 20:30", 11, 13, 10, 12),
		halfHour(t, "2026-12-21 21:00", 12, 99, 1, 14), // post-market
		halfHour(t, "2026-12-22 01:00", 14, 99, 1, 15), // overnight
		halfHour(t, "2026-12-22 12:00", 15, 99, 1, 16), // pre-market
	}
	want := []Candle{{Time: day(t, "2026-12-21"), Open: 10, High: 13, Low: 9, Close: 12, Volume: 2}}
	if got := foldRegularSessions(source, true); !reflect.DeepEqual(got, want) {
		t.Fatalf("days = %+v, want %+v", got, want)
	}
	// The first half hours of history are all there is of that session.
	if got := foldRegularSessions(source, false); len(got) != 2 || got[0].Time != day(t, "2026-12-18") {
		t.Fatalf("days from the start of history = %+v", got)
	}
	// Summer time and an early close: 13:30 UTC opens, 13:00 New York closes.
	summer := []Candle{
		halfHour(t, "2026-07-15 13:00", 1, 1, 1, 1),
		halfHour(t, "2026-07-15 13:30", 2, 2, 2, 2),
		halfHour(t, "2026-11-27 17:30", 3, 3, 3, 3),
		halfHour(t, "2026-11-27 18:00", 4, 4, 4, 4),
	}
	got := foldRegularSessions(summer, false)
	if len(got) != 2 || got[0].Open != 2 || got[1].Close != 3 {
		t.Fatalf("summer and early close = %+v", got)
	}
}

func TestStockWeeksAndMonthsKeepTheBrokersBarTimes(t *testing.T) {
	days := []Candle{
		{Time: day(t, "2026-11-30"), Open: 1, High: 4, Low: 1, Close: 2, Volume: 1},
		{Time: day(t, "2026-12-01"), Open: 2, High: 3, Low: 1.5, Close: 3, Volume: 2},
		{Time: day(t, "2026-12-07"), Open: 3, High: 5, Low: 2, Close: 4, Volume: 4},
	}
	weeks := stockBars(days, "1W", false)
	want := []Candle{
		{Time: day(t, "2026-11-29"), Open: 1, High: 4, Low: 1, Close: 3, Volume: 3},
		{Time: day(t, "2026-12-06"), Open: 3, High: 5, Low: 2, Close: 4, Volume: 4},
	}
	if !reflect.DeepEqual(weeks, want) {
		t.Fatalf("weeks = %+v, want %+v", weeks, want)
	}
	// November lacks its first sessions; it shows only when history starts there.
	if months := stockBars(days, "1M", false); len(months) != 1 || months[0].Time != day(t, "2026-12-01") {
		t.Fatalf("months = %+v", months)
	}
	if months := stockBars(days, "1M", true); len(months) != 2 || months[0].Time != day(t, "2026-11-01") {
		t.Fatalf("months from the start of history = %+v", months)
	}
	// Presidents' Day 2026: the week starts on Tuesday.
	if weeks := stockBars([]Candle{{Time: day(t, "2026-02-17"), Open: 1}}, "1W", false); len(weeks) != 1 {
		t.Fatalf("holiday week dropped: %+v", weeks)
	}
}

// stockHalfHours are 04:00-20:00 New York half hours of every trading day.
func stockHalfHours(from, until time.Time) []Candle {
	bars := []Candle{}
	for date := from; date.Before(until); date = date.AddDate(0, 0, 1) {
		if _, ok := marketfeed.RegularSessionOn(date.Year(), date.Month(), date.Day()); !ok {
			continue
		}
		for minutes := 4 * 60; minutes < 20*60; minutes += 30 {
			at := time.Date(date.Year(), date.Month(), date.Day(), 0, minutes, 0, 0, marketfeed.NewYorkLocation)
			if !at.Before(until) {
				break
			}
			base := 100 + float64(at.Unix()/1800%997)/10
			bars = append(bars, Candle{Time: at.Unix(), Open: base, High: base + 2, Low: base - 2, Close: base + 1, Volume: 1})
		}
	}
	return bars
}

type stockReads struct {
	service *Service
	bridge  *historyBridgeHarness
	bars    []Candle
	asked   chan map[string]any
}

// serveStock answers half-hour reads from `bars` like the MT5 sidecar.
func serveStock(t *testing.T, bars []Candle) *stockReads {
	t.Helper()
	service, bridge := startWarmerTestService(t)
	service.mu.Lock()
	service.symbols = []Symbol{{Name: "AAPLm", Path: `Standard\Stocks\AAPLm`, CurrencyProfit: "USD"}}
	service.mu.Unlock()
	reads := &stockReads{service: service, bridge: bridge, bars: bars, asked: make(chan map[string]any, 64)}
	stop := make(chan struct{})
	t.Cleanup(func() { close(stop) })
	go func() {
		for {
			select {
			case <-stop:
				return
			case request := <-bridge.requests:
				reads.asked <- request
				bridge.replies <- reads.answer(request)
			}
		}
	}()
	return reads
}

func (reads *stockReads) answer(request map[string]any) HistoryMessage {
	limit := int(request["limit"].(float64))
	before, _ := request["before"].(float64)
	page := marketfeed.LimitCandles(reads.bars, limit, int64(before))
	if before > 0 {
		more := len(page) > 0 && page[0].Time > reads.bars[0].Time
		return HistoryMessage{Candles: page, HasMore: &more}
	}
	known, newest := true, reads.bars[len(reads.bars)-1].Time
	return HistoryMessage{Candles: page, FreshnessKnown: &known, LastBarTime: newest, MinimumFreshBarTime: newest}
}

// requests drains what was asked since the last call, as timeframe:limit.
func (reads *stockReads) requests(t *testing.T) []int {
	t.Helper()
	limits := []int{}
	for {
		select {
		case request := <-reads.asked:
			if request["timeframe"] != "30m" {
				t.Fatalf("stock days read %v", request)
			}
			limits = append(limits, int(request["limit"].(float64)))
		default:
			return limits
		}
	}
}

func TestStockHistoryIsBuiltFromEveryPageOfHalfHours(t *testing.T) {
	// Tuesday 2026-12-22 07:00 New York, before the open.
	now := time.Date(2026, 12, 22, 12, 0, 0, 0, time.UTC)
	reads := serveStock(t, stockHalfHours(time.Date(2024, 3, 13, 0, 0, 0, 0, time.UTC), now))
	service, ctx := reads.service, context.Background()
	all := foldRegularSessions(reads.bars, false)

	// The newest 5,000 half hours hold 156 days: enough for 100.
	latest := service.History(ctx, "AAPLm", "1D", 100, 0, false)
	if latest.Timeframe != "1D" || latest.RefreshPending || !reflect.DeepEqual(latest.Candles, all[len(all)-100:]) {
		t.Fatalf("1D: %d bars pending=%v", len(latest.Candles), latest.RefreshPending)
	}
	if last := latest.Candles[99]; last.Time != day(t, "2026-12-21") || latest.LastBarTime != last.Time || latest.MinimumFreshBarTime != last.Time {
		t.Fatalf("before the open the newest day is yesterday: %+v, last %d", last, latest.LastBarTime)
	}
	if got := reads.requests(t); !reflect.DeepEqual(got, []int{5000}) {
		t.Fatalf("first read asked %v", got)
	}

	// Monthly: the first answer is short, the rest fills in the background.
	months := stockBars(all, "1M", true)
	first := service.History(ctx, "AAPLm", "1M", 60, 0, false)
	if !first.RefreshPending || len(first.Candles) == 0 || len(first.Candles) >= len(months) {
		t.Fatalf("1M first answer: %d bars pending=%v", len(first.Candles), first.RefreshPending)
	}
	if !service.AwaitHistoryFill(ctx, "AAPLm", "1M", 5*time.Second) {
		t.Fatal("the fill of older sessions did not end")
	}
	whole := service.History(ctx, "AAPLm", "1M", 60, 0, false)
	if whole.RefreshPending || !reflect.DeepEqual(whole.Candles, months) {
		t.Fatalf("1M: %d of %d bars pending=%v", len(whole.Candles), len(months), whole.RefreshPending)
	}
	reads.requests(t)

	// Everything older is in memory now; a refresh reads the newest sessions.
	week := service.History(ctx, "AAPLm", "1W", 5, 0, true)
	if weeks := stockBars(all, "1W", true); !reflect.DeepEqual(week.Candles, weeks[len(weeks)-5:]) {
		t.Fatalf("1W refresh = %+v", week.Candles)
	}
	if got := reads.requests(t); !reflect.DeepEqual(got, []int{recentStockHalfHours}) {
		t.Fatalf("refresh asked %v", got)
	}

	page := service.History(ctx, "AAPLm", "1D", 200, all[250].Time, false)
	if page.HasMore == nil || !*page.HasMore || !reflect.DeepEqual(page.Candles, all[50:250]) {
		t.Fatalf("older page: %d bars more=%v", len(page.Candles), page.HasMore)
	}
	oldest := service.History(ctx, "AAPLm", "1D", 200, all[50].Time, false)
	if oldest.HasMore == nil || *oldest.HasMore || !reflect.DeepEqual(oldest.Candles, all[:50]) {
		t.Fatalf("oldest page: %d bars more=%v", len(oldest.Candles), oldest.HasMore)
	}

	around := service.HistoryAround(ctx, "AAPLm", "1D", 20, utc(t, "2025-07-04 15:00"))
	if around.ResolvedTime != day(t, "2025-07-07") || len(around.Candles) != 20 {
		t.Fatalf("Go to a holiday resolves to %d with %d bars", around.ResolvedTime, len(around.Candles))
	}
	if cached := service.CachedHistory("AAPLm", "1D", 5000, 0); !reflect.DeepEqual(cached.Candles, all) {
		t.Fatalf("cached: %d of %d days", len(cached.Candles), len(all))
	}
}

func TestStockHistoryPageBeforeAnyLatestRead(t *testing.T) {
	now := time.Date(2026, 12, 22, 12, 0, 0, 0, time.UTC)
	reads := serveStock(t, stockHalfHours(time.Date(2024, 3, 13, 0, 0, 0, 0, time.UTC), now))
	all := foldRegularSessions(reads.bars, false)
	page := reads.service.History(context.Background(), "AAPLm", "1D", 300, all[320].Time, false)
	if page.HasMore == nil || !*page.HasMore || !reflect.DeepEqual(page.Candles, all[20:320]) {
		t.Fatalf("page: %d bars more=%v", len(page.Candles), page.HasMore)
	}
}

// The day in progress changes with every read, a finished one does not, and a
// series nobody read for weeks starts over instead of keeping a hole.
func TestStockDayGrowsAndSurvivesAGap(t *testing.T) {
	from := time.Date(2025, 6, 2, 0, 0, 0, 0, time.UTC)
	reads := serveStock(t, stockHalfHours(from, time.Date(2026, 12, 21, 15, 40, 0, 0, time.UTC)))
	service, ctx := reads.service, context.Background()
	for _, now := range []time.Time{
		time.Date(2026, 12, 21, 15, 40, 0, 0, time.UTC), // in session
		time.Date(2026, 12, 21, 20, 50, 0, 0, time.UTC), // last half hour
		time.Date(2026, 12, 21, 23, 10, 0, 0, time.UTC), // post-market
		time.Date(2026, 12, 22, 14, 35, 0, 0, time.UTC), // just opened
		time.Date(2027, 3, 1, 16, 0, 0, 0, time.UTC),    // weeks later
	} {
		reads.bars = stockHalfHours(from, now)
		all := foldRegularSessions(reads.bars, false)
		got := service.History(ctx, "AAPLm", "1D", 120, 0, true)
		if !reflect.DeepEqual(got.Candles, all[len(all)-120:]) {
			t.Fatalf("%s: newest day %+v, want %+v (%d bars)", now, got.Candles[len(got.Candles)-1], all[len(all)-1], len(got.Candles))
		}
	}
}

func TestOnlyUSStocksOnMT5AreBuiltFromSessions(t *testing.T) {
	service := NewService(Config{BridgeURL: "ws://localhost:1"})
	service.symbols = []Symbol{
		{Name: "AAPLm", Path: `Standard\Stocks\AAPLm`, CurrencyProfit: "USD"},
		{Name: "SAPm", Path: `Standard\Stocks\SAPm`, CurrencyProfit: "EUR"},
		{Name: "EURUSDm", Path: `Standard\Forex\EURUSDm`, CurrencyProfit: "USD"},
		{Name: "US500m", Path: `Standard\Indices\US500m`, CurrencyProfit: "USD"},
		{Name: "BTCUSDm", Path: `Standard\Crypto\BTCUSDm`, CurrencyProfit: "USD"},
	}
	for symbol, want := range map[string]bool{"AAPLM": true, "SAPM": false, "EURUSDM": false, "US500M": false, "BTCUSDM": false} {
		if got := service.buildsStockBars(symbol, "1D"); got != want {
			t.Errorf("%s 1D: %v", symbol, got)
		}
	}
	if service.buildsStockBars("AAPLM", "4H") {
		t.Error("intraday bars stay the broker's")
	}
	service.cfg.Feed = "fxcm"
	if service.buildsStockBars("AAPLM", "1D") {
		t.Error("only MT5 stocks trade on the New York day")
	}
}

// A 4H window of forex is built from 1H bars: waiting for it waits for them.
func TestAwaitHistoryFillWaitsForTheSourceBars(t *testing.T) {
	service := NewService(Config{BridgeURL: "ws://localhost:1"})
	service.symbols = []Symbol{{Name: "EURUSDm", Path: `Standard\Forex\EURUSDm`}}
	fill := &backgroundHistoryRefresh{done: make(chan struct{})}
	service.backgroundRefresh[historyKey("EURUSDM", "1H")] = fill
	if service.AwaitHistoryFill(context.Background(), "EURUSDm", "4H", 20*time.Millisecond) {
		t.Fatal("4H did not wait for its 1H bars")
	}
	close(fill.done)
	if !service.AwaitHistoryFill(context.Background(), "EURUSDm", "4H", time.Second) {
		t.Fatal("a finished fill must end the wait")
	}
}
