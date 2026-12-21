package brokerfeed

import (
	"testing"
	"time"
)

func utc(t *testing.T, value string) int64 {
	t.Helper()
	parsed, err := time.Parse("2006-01-02 15:04", value)
	if err != nil {
		t.Fatal(err)
	}
	return parsed.Unix()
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
		if got := sessionBarOpen(utc(t, tc.at), tc.hours); got != utc(t, tc.want) {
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
	got := aggregateSessionBars(source, 4, true)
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
	if first := aggregateSessionBars(source, 4, false); first[0].Time != utc(t, "2026-12-17 18:00") {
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
	got := sessionSnapshot(source, "4H", 4, 10, 0)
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

func TestSessionBarStepNeedsKnownNewYorkSymbol(t *testing.T) {
	s := &Service{symbols: []Symbol{
		{Name: "USDJPYm", Path: "Forex\\Majors\\USDJPYm"},
		{Name: "BTCUSDm", Path: "Crypto\\BTCUSDm"},
	}}
	if hours, ok := s.sessionBarStep("USDJPYM", "4H"); !ok || hours != 4 {
		t.Errorf("USDJPYm 4H: %d %v", hours, ok)
	}
	if _, ok := s.sessionBarStep("USDJPYM", "1H"); ok {
		t.Error("1H stays the feed's own bars")
	}
	if _, ok := s.sessionBarStep("BTCUSDM", "4H"); ok {
		t.Error("crypto 4H stays UTC")
	}
	if _, ok := s.sessionBarStep("UNKNOWN", "4H"); ok {
		t.Error("unknown symbol stays the feed's own bars")
	}
}
