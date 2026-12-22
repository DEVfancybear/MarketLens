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

// periodStarts works a trading day out once for all its candles; the result
// must be periodStart of each candle, also around DST changes and in zones
// where midnight does not exist on some days.
func TestPeriodStartsMatchesPeriodStart(t *testing.T) {
	calendars := map[string]tradingCalendar{
		"utc":        newTradingCalendar("", "", ""),
		"new york":   newTradingCalendar("America/New_York", "", "monday"),
		"forex":      newTradingCalendar("America/New_York", "1700-1700", "monday"),
		"dst gap":    newTradingCalendar("America/New_York", "0230-1600", ""),
		"sao paulo":  newTradingCalendar("America/Sao_Paulo", "", ""),
		"half hours": newTradingCalendar("Australia/Lord_Howe", "0915-0900", "saturday"),
	}
	for name, calendar := range calendars {
		if name != "utc" && calendar.loc() == time.UTC {
			t.Skip("no time zone data")
		}
		for _, frame := range []string{"60", "240", "D", "3D", "W", "2W", "M", "3M"} {
			period, ok := parseTimeframePeriod(frame)
			if !ok {
				t.Fatal(frame)
			}
			candles := []Candle{}
			// 2016 to 2018 covers the last Brazilian midnight changes.
			for at := int64(1451606400); at < 1546300800; at += 1800 + (at/3600%5)*2700 {
				candles = append(candles, Candle{Time: at})
			}
			candles = append(candles, Candle{Time: 1451606400}, Candle{Time: 1509000000})
			for index, start := range calendar.periodStarts(candles, period) {
				if want := calendar.periodStart(candles[index].Time, period); start != want {
					t.Fatalf("%s %s: %d opens at %d, want %d", name, frame, candles[index].Time, start, want)
				}
			}
		}
	}
}
