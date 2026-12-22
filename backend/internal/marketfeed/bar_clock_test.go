package marketfeed

import (
	"testing"
	"time"
)

func at(t *testing.T, value string) int64 {
	t.Helper()
	parsed, err := time.Parse("2006-01-02 15:04", value)
	if err != nil {
		t.Fatal(err)
	}
	return parsed.Unix()
}

// Bar times of production history (mt5 EURUSDm, BTCUSDm, FXCM EURUSD) and of
// TradingView (NASDAQ:AAPL "24 hours" 2H/4H), 2026-12-22.
func TestBarClocksGiveTheFeedsOwnBarTimes(t *testing.T) {
	cases := []struct {
		clock               BarClock
		timeframe, price    string
		wantOpen, wantClose string
	}{
		{BarClockUTC, "4H", "2026-12-22 14:10", "2026-12-22 12:00", "2026-12-22 16:00"},
		{BarClockUTC, "1W", "2026-12-20 10:00", "2026-12-14 00:00", "2026-12-21 00:00"},
		{BarClockBroker, "1W", "2026-12-20 10:00", "2026-12-20 00:00", "2026-12-27 00:00"},
		{BarClockBroker, "4H", "2026-12-22 14:10", "2026-12-22 12:00", "2026-12-22 16:00"},
		{BarClockBrokerNewYork, "4H", "2026-12-22 14:10", "2026-12-22 14:00", "2026-12-22 18:00"},
		{BarClockBrokerNewYork, "1D", "2026-12-22 23:10", "2026-12-22 00:00", "2026-12-23 00:00"},
		{BarClockNewYork, "1D", "2026-12-21 23:10", "2026-12-21 22:00", "2026-12-22 22:00"},
		{BarClockNewYork, "1W", "2026-12-20 23:00", "2026-12-19 22:00", "2026-12-26 22:00"},
		{BarClockNewYorkWeekdays, "1W", "2026-12-20 22:00", "2026-12-20 22:00", "2026-12-27 22:00"},
		{BarClockNewYorkWeekdays, "1W", "2026-12-20 21:00", "2026-12-13 22:00", "2026-12-20 22:00"},
		{BarClockNewYorkWeekdays, "1W", "2026-11-03 12:00", "2026-11-01 22:00", "2026-11-08 22:00"},
		{BarClockNewYorkWeekdays, "4H", "2026-12-22 14:10", "2026-12-22 14:00", "2026-12-22 18:00"},
		{BarClockNewYork, "1M", "2026-12-22 12:00", "2026-11-30 22:00", "2026-12-31 22:00"},
		{BarClockNewYork, "1M", "2026-06-10 12:00", "2026-05-31 21:00", "2026-06-30 21:00"},
		{BarClockUSStock, "4H", "2026-12-22 14:30", "2026-12-22 13:00", "2026-12-22 17:00"},
		{BarClockUSStock, "4H", "2026-12-22 02:00", "2026-12-22 01:00", "2026-12-22 05:00"},
		{BarClockUSStock, "2H", "2026-07-01 13:30", "2026-07-01 12:00", "2026-07-01 14:00"},
		{BarClockUSStock, "1H", "2026-12-22 14:30", "2026-12-22 14:00", "2026-12-22 15:00"},
		{BarClockUSStock, "1D", "2026-12-22 14:30", "2026-12-22 00:00", "2026-12-22 21:00"},
		{BarClockUSStock, "1D", "2026-12-24 14:30", "2026-12-24 00:00", "2026-12-24 18:00"},
		{BarClockUSStock, "1W", "2026-12-22 14:30", "2026-12-20 00:00", "2026-12-27 00:00"},
	}
	for _, tc := range cases {
		price := at(t, tc.price)
		open, end, ok := tc.clock.Bar(tc.timeframe, price, price+60)
		if !ok || open != at(t, tc.wantOpen) || end != at(t, tc.wantClose) {
			t.Errorf("%q %s at %s: %s to %s, %v", tc.clock, tc.timeframe, tc.price,
				time.Unix(open, 0).UTC().Format("01-02 15:04"), time.Unix(end, 0).UTC().Format("01-02 15:04"), ok)
		}
	}
	for _, price := range []string{"2026-12-22 14:29", "2026-12-22 21:00", "2026-12-24 18:00", "2026-12-25 15:00", "2026-12-19 15:00"} {
		if open, _, ok := BarClockUSStock.Bar("1D", at(t, price), at(t, price)+60); ok {
			t.Errorf("%s is in the daily bar of %d", price, open)
		}
	}
}
