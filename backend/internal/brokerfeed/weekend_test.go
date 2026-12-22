package brokerfeed

import (
	"testing"

	"github.com/marketlens/backend/internal/marketfeed"
)

// Bars of production FXCM (2026-12-22) and the ones TradingView's FX:EURUSD has.
func TestFXCMServesNoWeekendBars(t *testing.T) {
	symbols := []Symbol{{Name: "EURUSD", Path: "FXCM/Forex"}, {Name: "BTCUSD", Path: "FXCM/Crypto"}}
	bars := func(times ...string) []Candle {
		out := []Candle{}
		for _, at := range times {
			out = append(out, Candle{Time: utc(t, at), Open: 1, High: 1, Low: 1, Close: 1})
		}
		return out
	}
	days := bars("2026-12-10 22:00", "2026-12-11 22:00", "2026-12-12 22:00", "2026-12-13 22:00", "2026-12-14 22:00")
	hours := bars("2026-12-18 21:00", "2026-12-18 22:00", "2026-12-20 20:00", "2026-12-20 21:00", "2026-12-20 22:00")
	summer := bars("2026-07-10 20:00", "2026-07-10 21:00", "2026-07-12 20:00", "2026-07-12 21:00")
	weeks := bars("2026-12-12 22:00", "2026-12-19 22:00")
	cases := []struct {
		feed, symbol, timeframe string
		in                      []Candle
		want                    []Candle
	}{
		{"fxcm", "EURUSD", "1D", days, bars("2026-12-10 22:00", "2026-12-13 22:00", "2026-12-14 22:00")},
		{"fxcm", "EURUSD", "1H", hours, bars("2026-12-18 21:00", "2026-12-20 22:00")},
		{"fxcm", "EURUSD", "1H", summer, bars("2026-07-10 20:00", "2026-07-12 21:00")},
		{"fxcm", "EURUSD", "1W", weeks, weeks},
		{"fxcm", "BTCUSD", "1H", hours, hours},
		{"mt5", "EURUSD", "1H", hours, hours},
	}
	for _, tc := range cases {
		s := &Service{cfg: Config{Feed: tc.feed}, symbols: symbols}
		got := s.historySnapshot(tc.symbol, tc.timeframe, tc.in, "").Candles
		if len(got) != len(tc.want) {
			t.Errorf("%s %s %s: %d bars, want %d", tc.feed, tc.symbol, tc.timeframe, len(got), len(tc.want))
			continue
		}
		for i := range got {
			if got[i].Time != tc.want[i].Time {
				t.Errorf("%s %s %s: bar %d opens at %d, want %d", tc.feed, tc.symbol, tc.timeframe, i, got[i].Time, tc.want[i].Time)
			}
		}
	}
}

// FX:EURUSD 1W on TradingView opens on Sunday 22:00 UTC with that evening's
// price; FXCM's own week opens on Saturday with Friday's close.
func TestFXCMWeeksAreBuiltFromItsDays(t *testing.T) {
	s := &Service{cfg: Config{Feed: "fxcm"}, symbols: []Symbol{{Name: "EURUSD", Path: "FXCM/Forex"}, {Name: "BTCUSD", Path: "FXCM/Crypto"}}}
	bars, ok := s.sessionBarsOf("EURUSD", "1W")
	if !ok || bars.source != "1D" || s.BarClock("EURUSD") != marketfeed.BarClockNewYorkWeekdays {
		t.Fatalf("EURUSD weeks: %+v %v", bars, ok)
	}
	if _, ok := s.sessionBarsOf("BTCUSD", "1W"); ok || s.BarClock("BTCUSD") != marketfeed.BarClockNewYork {
		t.Fatal("crypto keeps FXCM's own weeks")
	}
	day := func(at string, open, high, low, close float64) Candle {
		return Candle{Time: utc(t, at), Open: open, High: high, Low: low, Close: close, Volume: 10}
	}
	days := s.openMarketCandles("EURUSD", "1D", []Candle{
		day("2026-12-09 22:00", 10, 11, 9, 10),
		day("2026-12-10 22:00", 10, 12, 9, 11),
		day("2026-12-12 22:00", 11, 99, 1, 13),
		day("2026-12-13 22:00", 13, 14, 12, 13),
		day("2026-12-14 22:00", 13, 15, 13, 14),
	})
	want := Candle{Time: utc(t, "2026-12-13 22:00"), Open: 13, High: 15, Low: 12, Close: 14, Volume: 20}
	weeks := bars.aggregate(days, true)
	if len(weeks) != 1 || weeks[0] != want {
		t.Fatalf("weeks = %+v, want the cut one dropped and %+v", weeks, want)
	}
	if weeks = bars.aggregate(days, false); len(weeks) != 2 || weeks[0].Time != utc(t, "2026-12-06 22:00") {
		t.Fatalf("weeks from the start of history = %+v", weeks)
	}
}
