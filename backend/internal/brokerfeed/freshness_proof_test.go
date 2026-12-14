package brokerfeed

import (
	"context"
	"testing"
	"time"
)

func TestBarCurrentUntilNextOpen(t *testing.T) {
	december := time.Date(2026, time.December, 1, 0, 0, 0, 0, time.UTC).Unix()
	sunday := time.Date(2026, time.November, 29, 0, 0, 0, 0, time.UTC).Unix()
	cases := []struct {
		name      string
		timeframe string
		lastBar   int64
		now       time.Time
		want      bool
	}{
		{"monthly bar mid-month", "1M", december, time.Date(2026, 12, 4, 10, 0, 0, 0, time.UTC), true},
		{"monthly bar before the broker margin", "1M", december, time.Date(2026, 12, 31, 9, 59, 0, 0, time.UTC), true},
		{"monthly bar inside the broker margin", "1M", december, time.Date(2026, 12, 31, 10, 0, 0, 0, time.UTC), false},
		{"monthly bar of last month", "1M", december, time.Date(2027, 1, 2, 0, 0, 0, 0, time.UTC), false},
		{"december rolls into january", "1M", december, time.Date(2026, 12, 20, 0, 0, 0, 0, time.UTC), true},
		{"weekly bar mid-week", "1W", sunday, time.Date(2026, 12, 2, 0, 0, 0, 0, time.UTC), true},
		{"weekly bar inside the broker margin", "1W", sunday, time.Date(2026, 12, 5, 12, 0, 0, 0, time.UTC), false},
		{"daily bars keep the short TTL", "1D", december, time.Date(2026, 12, 1, 1, 0, 0, 0, time.UTC), false},
		{"no bar", "1M", 0, time.Date(2026, 12, 4, 0, 0, 0, 0, time.UTC), false},
	}
	for _, tc := range cases {
		if got := barCurrentUntilNextOpen(tc.timeframe, tc.lastBar, tc.now); got != tc.want {
			t.Errorf("%s: barCurrentUntilNextOpen = %v, want %v", tc.name, got, tc.want)
		}
	}
}

// Production 2026-12-04: a warmed EURGBPm 1M answered from memory in 0.2 s but
// stayed pending for ~1.6 s because the warm read's proof was older than 60 s.
func TestHistoryTrustsAMonthlyProofUntilTheNextBarCanOpen(t *testing.T) {
	service := NewService(Config{Enabled: true, BridgeURL: "ws://localhost:8765"})
	now := time.Now().UTC()
	currentMonth := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, time.UTC)
	if !barCurrentUntilNextOpen("1M", currentMonth.Unix(), now) {
		t.Skip("inside the last 14 h of the month: the proof is deliberately not trusted")
	}
	candles := make([]Candle, 72)
	for i := range candles {
		candles[i] = Candle{Time: currentMonth.AddDate(0, i-71, 0).Unix(), Close: 1}
	}
	service.mu.Lock()
	service.connected = true
	key := historyKey("EURGBPM", "1M")
	service.history[key] = candles
	service.historyVerified[key] = historyVerification{
		at:      now.Add(-10 * time.Minute),
		minimum: currentMonth.Add(-48 * time.Hour).Unix(),
	}
	service.mu.Unlock()
	service.recordLatestCoverage("EURGBPM", "1M", 72, candles)

	snapshot := service.History(context.Background(), "EURGBPM", "1M", 60, 0, false)
	if len(snapshot.Candles) != 60 || snapshot.RefreshPending || snapshot.Stale {
		t.Fatalf("warmed monthly window = %d candles, pending=%v, stale=%v; want 60 fresh from memory",
			len(snapshot.Candles), snapshot.RefreshPending, snapshot.Stale)
	}

	// An hourly window keeps the 60 s TTL: the same old proof is not trusted.
	hourly := []Candle{{Time: now.Truncate(time.Hour).Unix(), Close: 1}}
	service.mu.Lock()
	hourlyKey := historyKey("EURGBPM", "1H")
	service.history[hourlyKey] = hourly
	service.historyVerified[hourlyKey] = historyVerification{at: now.Add(-10 * time.Minute), minimum: hourly[0].Time}
	service.mu.Unlock()
	service.recordLatestCoverage("EURGBPM", "1H", 1, hourly)
	if known, _, _, _ := service.historyFreshness("EURGBPM", "1H", hourly); known {
		t.Fatalf("an hourly proof older than its TTL was trusted")
	}
}
