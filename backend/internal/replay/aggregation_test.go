package replay

import (
	"testing"
	"time"

	"github.com/marketlens/backend/internal/marketfeed"
)

func TestProgressiveAggregationNeverUsesFutureOHLC(t *testing.T) {
	start := time.Date(2026, 5, 1, 10, 0, 0, 0, time.UTC)
	rows := []sourceBar{
		{Seq: 0, Time: start, IntervalSeconds: 60, Open: 10, High: 12, Low: 9, Close: 11, Volume: 1},
		{Seq: 1, Time: start.Add(time.Minute), IntervalSeconds: 60, Open: 11, High: 20, Low: 8, Close: 15, Volume: 2},
	}
	state, first, err := aggregateSourceBars(newAggregateState(marketfeed.BarClockUTC), "15m", rows[:1])
	if err != nil {
		t.Fatal(err)
	}
	if got := first[len(first)-1]; got.High != 12 || got.Low != 9 || got.Close != 11 || got.Complete {
		t.Fatalf("first partial leaked future data: %#v", got)
	}
	_, second, err := aggregateSourceBars(state, "15m", rows[1:])
	if err != nil {
		t.Fatal(err)
	}
	if got := second[len(second)-1]; got.High != 20 || got.Low != 8 || got.Close != 15 || got.Volume != 3 || got.Complete {
		t.Fatalf("second partial is wrong: %#v", got)
	}
}

func TestIntradayAggregateCompletesAtBucketBoundary(t *testing.T) {
	start := time.Date(2026, 5, 1, 10, 0, 0, 0, time.UTC)
	rows := make([]sourceBar, 15)
	for i := range rows {
		rows[i] = sourceBar{Seq: int64(i), Time: start.Add(time.Duration(i) * time.Minute), IntervalSeconds: 60,
			Open: 1, High: float64(i + 2), Low: 0, Close: float64(i + 1), Volume: 1}
	}
	bars, state, err := aggregateRevealedBars(marketfeed.BarClockUTC, "15m", rows)
	if err != nil {
		t.Fatal(err)
	}
	if len(bars) != 1 || !bars[0].Complete || bars[0].Close != 15 || bars[0].Volume != 15 || state.LastSourceSeq != 14 {
		t.Fatalf("aggregate=%#v state=%#v", bars, state)
	}
}

// Sessions created before a clock was stored keep their Monday weeks.
func TestCalendarBucketsWithoutAClockUseMondayAndMonthBoundaries(t *testing.T) {
	friday := time.Date(2026, 5, 1, 12, 0, 0, 0, time.UTC)
	weekStart, weekEnd, _, err := replayBucket(marketfeed.BarClockUTC, "1W", friday, 60)
	if err != nil {
		t.Fatal(err)
	}
	if weekStart.Weekday() != time.Monday || weekEnd.Sub(weekStart) != 7*24*time.Hour {
		t.Fatalf("week bucket=%s..%s", weekStart, weekEnd)
	}
	monthStart, monthEnd, _, err := replayBucket(marketfeed.BarClockUTC, "1M", friday, 60)
	if err != nil {
		t.Fatal(err)
	}
	if monthStart.Day() != 1 || monthEnd.Month() != time.June || monthEnd.Day() != 1 {
		t.Fatalf("month bucket=%s..%s", monthStart, monthEnd)
	}
}

func newYorkRow(seq int64, at string, open, high, low, closing float64) sourceBar {
	value, err := time.ParseInLocation("2006-01-02 15:04", at, marketfeed.NewYorkLocation)
	if err != nil {
		panic(err)
	}
	return sourceBar{Seq: seq, Time: value.UTC(), IntervalSeconds: 1800, Open: open, High: high, Low: low, Close: closing, Volume: 1}
}

func TestStockDaysAreBuiltFromTheRegularSession(t *testing.T) {
	rows := []sourceBar{
		newYorkRow(0, "2026-12-18 15:30", 10, 12, 9, 11),
		newYorkRow(1, "2026-12-18 16:00", 11, 99, 1, 50),
		newYorkRow(2, "2026-12-21 09:00", 50, 98, 2, 60),
		newYorkRow(3, "2026-12-21 09:30", 20, 22, 19, 21),
	}
	days, state, err := aggregateRevealedBars(marketfeed.BarClockUSStock, "1D", rows)
	if err != nil {
		t.Fatal(err)
	}
	if len(days) != 2 || state.LastSourceSeq != 3 ||
		!days[0].Time.Equal(time.Date(2026, 12, 18, 0, 0, 0, 0, time.UTC)) || days[0].High != 12 || days[0].Close != 11 || !days[0].Complete ||
		!days[1].Time.Equal(time.Date(2026, 12, 21, 0, 0, 0, 0, time.UTC)) || days[1].Open != 20 || days[1].Low != 19 || days[1].Complete {
		t.Fatalf("days=%+v state=%+v", days, state)
	}
	weeks, _, err := aggregateRevealedBars(marketfeed.BarClockUSStock, "1W", rows)
	if err != nil || len(weeks) != 2 || !weeks[1].Time.Equal(time.Date(2026, 12, 20, 0, 0, 0, 0, time.UTC)) {
		t.Fatalf("weeks=%+v err=%v", weeks, err)
	}
	if restored := aggregateClock(marshalAggregateState(state)); restored != marketfeed.BarClockUSStock {
		t.Fatalf("stored clock = %q", restored)
	}
	// The feed's own daily bars open at 00:00 UTC, which is the evening before in New York.
	daily := []sourceBar{{Seq: 0, Time: time.Date(2026, 12, 21, 0, 0, 0, 0, time.UTC), IntervalSeconds: 86400, Open: 1, High: 1, Low: 1, Close: 1}}
	if bars, _, err := aggregateRevealedBars(marketfeed.BarClockUSStock, "1D", daily); err != nil || len(bars) != 1 || !bars[0].Time.Equal(daily[0].Time) || !bars[0].Complete {
		t.Fatalf("daily source = %+v err=%v", bars, err)
	}
}
