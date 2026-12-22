package brokerfeed

import (
	"fmt"
	"testing"
	"time"

	"github.com/marketlens/backend/internal/marketfeed"
)

func utc(t *testing.T, value string) int64 {
	t.Helper()
	parsed, err := time.Parse("2006-01-02 15:04", value)
	if err != nil {
		t.Fatal(err)
	}
	return parsed.Unix()
}

func forexBars(hours int64) sessionBars {
	return sessionBars{timeframe: fmt.Sprintf("%dH", hours), source: "1H", perBar: int(hours), clock: marketfeed.BarClockBrokerNewYork}
}

// TradingView FX:USDJPY 4H (2026-12-21): bars open 22/02/06/10/14/18 UTC in
// winter, one hour earlier in summer; the Sunday reopen bar opens at 22:00.
func TestSessionBarOpenFollowsNewYorkTradingDay(t *testing.T) {
	cases := []struct {
		at, want string
		hours    int64
	}{
		{"2026-12-18 03:17", "2026-12-18 02:00", 4},
		{"2026-12-17 23:59", "2026-12-17 22:00", 4},
		{"2026-12-18 21:55", "2026-12-18 18:00", 4},
		{"2026-12-20 22:05", "2026-12-20 22:00", 4},
		{"2026-12-21 01:59", "2026-12-20 22:00", 4},
		{"2026-07-15 21:30", "2026-07-15 21:00", 4},
		{"2026-07-16 00:59", "2026-07-15 21:00", 4},
		{"2026-07-16 01:00", "2026-07-16 01:00", 4},
		{"2026-12-18 23:30", "2026-12-18 22:00", 2},
		{"2026-07-16 00:30", "2026-07-15 23:00", 2},
	}
	for _, tc := range cases {
		if got := forexBars(tc.hours).openAt(utc(t, tc.at)); got != utc(t, tc.want) {
			t.Errorf("%dH bar of %s opens %s, want %s", tc.hours, tc.at, time.Unix(got, 0).UTC().Format("2006-01-02 15:04"), tc.want)
		}
	}
}

func TestAggregateSessionBarsBuildsOHLCVAndDropsCutFirstBar(t *testing.T) {
	source := []Candle{
		{Time: utc(t, "2026-12-17 21:00"), Open: 1, High: 9, Low: 0.5, Close: 2, Volume: 4},
		{Time: utc(t, "2026-12-17 22:00"), Open: 2, High: 3, Low: 1, Close: 2.5, Volume: 1},
		{Time: utc(t, "2026-12-17 23:00"), Open: 2.5, High: 4, Low: 2, Close: 3, Volume: 2},
		{Time: utc(t, "2026-12-18 01:00"), Open: 3, High: 3.5, Low: 0.8, Close: 1.2, Volume: 3},
		{Time: utc(t, "2026-12-18 02:00"), Open: 1.2, High: 1.5, Low: 1, Close: 1.4, Volume: 5},
	}
	got := forexBars(4).aggregate(source, true)
	want := []Candle{
		{Time: utc(t, "2026-12-17 22:00"), Open: 2, High: 4, Low: 0.8, Close: 1.2, Volume: 6},
		{Time: utc(t, "2026-12-18 02:00"), Open: 1.2, High: 1.5, Low: 1, Close: 1.4, Volume: 5},
	}
	if len(got) != len(want) {
		t.Fatalf("got %d bars, want %d: %+v", len(got), len(want), got)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Errorf("bar %d = %+v, want %+v", i, got[i], want[i])
		}
	}
	// At the oldest bar of the series the first bar is all there is.
	if first := forexBars(4).aggregate(source, false); first[0].Time != utc(t, "2026-12-17 18:00") {
		t.Errorf("first bar kept at the series start, got %+v", first[0])
	}
}

func TestSessionSnapshotMapsFreshnessToSessionBars(t *testing.T) {
	more := true
	source := HistorySnapshot{
		Timeframe:           "1H",
		HasMore:             &more,
		LastBarTime:         utc(t, "2026-12-18 03:00"),
		MinimumFreshBarTime: utc(t, "2026-12-18 03:00"),
		Candles: []Candle{
			{Time: utc(t, "2026-12-18 01:00"), Open: 1, High: 1, Low: 1, Close: 1},
			{Time: utc(t, "2026-12-18 02:00"), Open: 1, High: 2, Low: 1, Close: 2},
			{Time: utc(t, "2026-12-18 03:00"), Open: 2, High: 3, Low: 2, Close: 3},
		},
	}
	got := forexBars(4).snapshot(source, 10, 0)
	if got.Timeframe != "4H" || len(got.Candles) != 1 || got.Candles[0].Time != utc(t, "2026-12-18 02:00") {
		t.Fatalf("unexpected bars %+v", got)
	}
	if got.LastBarTime != utc(t, "2026-12-18 02:00") || got.MinimumFreshBarTime != utc(t, "2026-12-18 02:00") {
		t.Errorf("freshness not mapped: last %d minimum %d", got.LastBarTime, got.MinimumFreshBarTime)
	}
}

func TestNewYorkTradingDayClasses(t *testing.T) {
	cases := []struct {
		item Symbol
		want bool
	}{
		{Symbol{Name: "USDJPYm", Path: "Forex\\Majors\\USDJPYm"}, true},
		{Symbol{Name: "XAUUSDm", Path: "Metals\\XAUUSDm"}, true},
		{Symbol{Name: "US30m", Path: "Indices\\US30m"}, true},
		{Symbol{Name: "USOILm", Path: "Energies\\USOILm"}, true},
		{Symbol{Name: "BTCUSDm", Path: "Crypto\\BTCUSDm"}, false},
		{Symbol{Name: "AAPLm", Path: "Stocks\\AAPLm"}, false},
	}
	for _, tc := range cases {
		if got := newYorkTradingDay(tc.item); got != tc.want {
			t.Errorf("%s: got %v, want %v", tc.item.Name, got, tc.want)
		}
	}
}

func TestSessionBarsNeedAKnownNewYorkSymbol(t *testing.T) {
	s := &Service{cfg: Config{Feed: "mt5"}, symbols: []Symbol{
		{Name: "USDJPYm", Path: "Forex\\Majors\\USDJPYm"},
		{Name: "BTCUSDm", Path: "Crypto\\BTCUSDm"},
		{Name: "AAPLm", Path: "Stocks\\AAPLm", CurrencyProfit: "USD"},
	}}
	cases := []struct {
		symbol, timeframe string
		clock             marketfeed.BarClock
		ok                bool
	}{
		{"USDJPYM", "4H", marketfeed.BarClockBrokerNewYork, true},
		{"USDJPYM", "1H", "", false},
		{"AAPLM", "2H", marketfeed.BarClockUSStock, true},
		{"BTCUSDM", "4H", "", false},
		{"UNKNOWN", "4H", "", false},
	}
	for _, tc := range cases {
		bars, ok := s.sessionBarsOf(tc.symbol, tc.timeframe)
		if ok != tc.ok || bars.clock != tc.clock {
			t.Errorf("%s %s: %+v %v", tc.symbol, tc.timeframe, bars, ok)
		}
	}
	for symbol, want := range map[string]marketfeed.BarClock{
		"USDJPYM": marketfeed.BarClockBrokerNewYork, "BTCUSDM": marketfeed.BarClockBroker,
		"AAPLM": marketfeed.BarClockUSStock, "UNKNOWN": marketfeed.BarClockBroker,
	} {
		if got := s.BarClock(symbol); got != want {
			t.Errorf("clock of %s = %q, want %q", symbol, got, want)
		}
	}
}
