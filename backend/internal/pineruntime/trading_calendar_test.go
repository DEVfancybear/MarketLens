package pineruntime

import (
	"testing"
	"time"
)

func utc(year int, month time.Month, day, hour, minute int) int64 {
	return time.Date(year, month, day, hour, minute, 0, 0, time.UTC).Unix()
}

func mustPeriod(t *testing.T, timeframe string) timeframePeriod {
	t.Helper()
	period, ok := parseTimeframePeriod(timeframe)
	if !ok {
		t.Fatalf("parseTimeframePeriod(%q) failed", timeframe)
	}
	return period
}

// The zero calendar is the MT5 broker calendar of our candles: days at the
// data's midnight, weeks from Sunday, months on the 1st.
func TestDefaultTradingCalendarIsBrokerCalendar(t *testing.T) {
	calendar := newTradingCalendar("", "", "")
	at := utc(2026, time.December, 8, 13, 37) // Tuesday
	cases := map[string]int64{
		"240": utc(2026, time.December, 8, 12, 0),
		"D":   utc(2026, time.December, 8, 0, 0),
		"W":   utc(2026, time.December, 6, 0, 0),
		"M":   utc(2026, time.December, 1, 0, 0),
		"3M":  utc(2026, time.October, 1, 0, 0),
	}
	for timeframe, want := range cases {
		if got := calendar.periodStart(at, mustPeriod(t, timeframe)); got != want {
			t.Errorf("%s: periodStart = %s, want %s", timeframe, time.Unix(got, 0).UTC(), time.Unix(want, 0).UTC())
		}
	}
}

// OANDA forex on TradingView: session 1700-1700 in America/New_York, trading
// weeks of Monday dates. A day opens at 17:00 New York the evening before its
// date, so the weekly bar opens on Sunday evening.
func TestOvernightSessionCalendar(t *testing.T) {
	calendar := newTradingCalendar("America/New_York", "1700-1700", "monday")
	beforeOpen := utc(2026, time.December, 8, 21, 30) // 16:30 EST Tuesday
	afterOpen := utc(2026, time.December, 8, 22, 30)  // 17:30 EST Tuesday
	if got, want := calendar.dayStart(beforeOpen), utc(2026, time.December, 7, 22, 0); got != want {
		t.Errorf("dayStart before 17:00 = %s, want %s", time.Unix(got, 0).UTC(), time.Unix(want, 0).UTC())
	}
	if got, want := calendar.dayStart(afterOpen), utc(2026, time.December, 8, 22, 0); got != want {
		t.Errorf("dayStart after 17:00 = %s, want %s", time.Unix(got, 0).UTC(), time.Unix(want, 0).UTC())
	}
	if got := calendar.tradingDate(afterOpen); !got.Equal(time.Date(2026, time.December, 9, 0, 0, 0, 0, time.UTC)) {
		t.Errorf("tradingDate after 17:00 = %s, want 2026-12-09", got)
	}
	cases := map[string]int64{
		"D": utc(2026, time.December, 7, 22, 0),
		"W": utc(2026, time.December, 6, 22, 0),
		"M": utc(2026, time.November, 30, 22, 0),
		// Intraday buckets count from the session start (22:00 UTC).
		"240": utc(2026, time.December, 8, 18, 0),
	}
	for timeframe, want := range cases {
		if got := calendar.periodStart(beforeOpen, mustPeriod(t, timeframe)); got != want {
			t.Errorf("%s: periodStart = %s, want %s", timeframe, time.Unix(got, 0).UTC(), time.Unix(want, 0).UTC())
		}
	}
}

// Daylight saving moves the session in UTC, never the trading date.
func TestOvernightSessionFollowsDaylightSaving(t *testing.T) {
	calendar := newTradingCalendar("America/New_York", "1700-1700", "monday")
	summer := utc(2026, time.July, 15, 20, 30) // 16:30 EDT
	if got, want := calendar.dayStart(summer), utc(2026, time.July, 14, 21, 0); got != want {
		t.Errorf("summer dayStart = %s, want %s", time.Unix(got, 0).UTC(), time.Unix(want, 0).UTC())
	}
}

func TestDaySessionKeepsCalendarDate(t *testing.T) {
	calendar := newTradingCalendar("America/New_York", "0930-1600:23456", "")
	at := utc(2026, time.December, 8, 15, 0) // 10:00 EST
	if got, want := calendar.periodStart(at, mustPeriod(t, "D")), utc(2026, time.December, 8, 14, 30); got != want {
		t.Errorf("D periodStart = %s, want %s", time.Unix(got, 0).UTC(), time.Unix(want, 0).UTC())
	}
	for _, session := range []string{"24x7", "", "bad"} {
		if got := newTradingCalendar("", session, ""); got.startMinute != 0 || got.overnight {
			t.Errorf("session %q should mean midnight days, got %+v", session, got)
		}
	}
}
