package alertworker

import (
	"context"
	"testing"
	"time"

	"github.com/marketlens/backend/internal/alerts"
	"github.com/marketlens/backend/internal/marketfeed"
)

type fakeTicks struct {
	ticks []marketfeed.Tick
}

func (f *fakeTicks) TicksSince(_ []string, sinceMS int64) marketfeed.TickSnapshot {
	out := make([]marketfeed.Tick, 0)
	for _, tick := range f.ticks {
		if tick.ReceivedAt > sinceMS {
			out = append(out, tick)
		}
	}
	return marketfeed.TickSnapshot{Connected: true, Ticks: out}
}

type fakeArmed struct{ items []alerts.ArmedAlert }

func (f *fakeArmed) ListArmed(context.Context) ([]alerts.ArmedAlert, error) {
	return f.items, nil
}

type countKicker struct{ kicks int }

func (k *countKicker) Kick() { k.kicks++ }

func fixedTarget(price float64) *alerts.TechnicalAlertTarget {
	return &alerts.TechnicalAlertTarget{
		Version: 1,
		Kind:    "fixed-price",
		Price:   &price,
	}
}

func newTestWatcher(t *testing.T, items []alerts.ArmedAlert) (*Watcher, *fakeTicks, *countKicker, *time.Time) {
	t.Helper()
	ticks := &fakeTicks{}
	kicker := &countKicker{}
	now := time.UnixMilli(1_750_000_000_000)
	watcher := NewWatcher(WatcherConfig{PollInterval: time.Second}, ticks, &fakeArmed{items: items}, kicker)
	watcher.now = func() time.Time { return now }
	return watcher, ticks, kicker, &now
}

func tickAt(now time.Time, offset time.Duration, bid float64) marketfeed.Tick {
	at := now.Add(offset)
	return marketfeed.Tick{
		Symbol:     "XAUUSDm",
		Bid:        bid,
		Ask:        bid + 0.2,
		TimeMSC:    at.UnixMilli(),
		ReceivedAt: at.UnixMilli(),
	}
}

func TestWatcherKicksOnceWhenTicksCrossAnArmedAlert(t *testing.T) {
	watcher, ticks, kicker, now := newTestWatcher(t, []alerts.ArmedAlert{{
		ID: "a1", Symbol: "XAUUSDm", Condition: "crossUp", Target: fixedTarget(3710),
	}})
	ctx := context.Background()
	if err := watcher.Poll(ctx); err != nil {
		t.Fatal(err)
	}
	ticks.ticks = append(ticks.ticks,
		tickAt(*now, 100*time.Millisecond, 3709.5),
		tickAt(*now, 200*time.Millisecond, 3710.4),
	)
	*now = now.Add(500 * time.Millisecond)
	if err := watcher.Poll(ctx); err != nil {
		t.Fatal(err)
	}
	if kicker.kicks != 1 {
		t.Fatalf("kicks = %d, want 1 for one crossing", kicker.kicks)
	}
	// The price stays above: a crossUp is not met again, and a re-cross inside
	// the cooldown must not kick a second evaluator run.
	ticks.ticks = append(ticks.ticks,
		tickAt(*now, 100*time.Millisecond, 3709.8),
		tickAt(*now, 200*time.Millisecond, 3710.6),
	)
	*now = now.Add(500 * time.Millisecond)
	if err := watcher.Poll(ctx); err != nil {
		t.Fatal(err)
	}
	if kicker.kicks != 1 {
		t.Fatalf("kicks = %d, want 1 inside the cooldown", kicker.kicks)
	}
}

func TestWatcherDoesNotKickWithoutACrossing(t *testing.T) {
	watcher, ticks, kicker, now := newTestWatcher(t, []alerts.ArmedAlert{{
		ID: "a1", Symbol: "XAUUSDm", Condition: "crossUp", Target: fixedTarget(3710),
	}})
	ctx := context.Background()
	_ = watcher.Poll(ctx)
	ticks.ticks = append(ticks.ticks,
		tickAt(*now, 100*time.Millisecond, 3708),
		tickAt(*now, 200*time.Millisecond, 3709.9),
	)
	*now = now.Add(500 * time.Millisecond)
	if err := watcher.Poll(ctx); err != nil {
		t.Fatal(err)
	}
	if kicker.kicks != 0 {
		t.Fatalf("kicks = %d, want 0", kicker.kicks)
	}
}

func TestWatcherSkipsRecurringAlertInsideRearmWindow(t *testing.T) {
	ctx := context.Background()
	start := time.UnixMilli(1_750_000_000_000)
	triggered := start.Add(-10 * time.Second)
	watcher, ticks, kicker, now := newTestWatcher(t, []alerts.ArmedAlert{{
		ID: "r1", Symbol: "XAUUSDm", Condition: "above", Target: fixedTarget(3700),
		Recurring: true, TriggeredAt: &triggered,
	}})
	_ = watcher.Poll(ctx)
	ticks.ticks = append(ticks.ticks, tickAt(*now, 100*time.Millisecond, 3705))
	*now = now.Add(500 * time.Millisecond)
	_ = watcher.Poll(ctx)
	if kicker.kicks != 0 {
		t.Fatalf("kicks = %d, want 0 inside the recurring rearm window", kicker.kicks)
	}
}

func TestWatcherWaitsForMarketTimeToLeaveRearmWindow(t *testing.T) {
	ctx := context.Background()
	start := time.UnixMilli(1_750_000_000_000)
	triggered := start.Add(-61 * time.Second)
	watcher, ticks, kicker, now := newTestWatcher(t, []alerts.ArmedAlert{{
		ID: "r1", Symbol: "XAUUSDm", Condition: "above", Target: fixedTarget(3700),
		Recurring: true, TriggeredAt: &triggered,
	}})
	_ = watcher.Poll(ctx)
	// Wall clock is past the window, but this tick's market time is not:
	// Repo.Trigger would answer alreadyTriggered and the kick would be wasted.
	lagging := tickAt(*now, 100*time.Millisecond, 3705)
	lagging.TimeMSC = triggered.Add(30 * time.Second).UnixMilli()
	ticks.ticks = append(ticks.ticks, lagging)
	*now = now.Add(500 * time.Millisecond)
	_ = watcher.Poll(ctx)
	if kicker.kicks != 0 {
		t.Fatalf("kicks = %d, want 0 for a tick inside the market-time rearm window", kicker.kicks)
	}
	ticks.ticks = append(ticks.ticks, tickAt(*now, 100*time.Millisecond, 3706))
	*now = now.Add(500 * time.Millisecond)
	_ = watcher.Poll(ctx)
	if kicker.kicks != 1 {
		t.Fatalf("kicks = %d, want 1 once the market time leaves the window", kicker.kicks)
	}
}

func TestWatcherIgnoresTicksFromBeforeItStarted(t *testing.T) {
	watcher, ticks, kicker, now := newTestWatcher(t, []alerts.ArmedAlert{{
		ID: "a1", Symbol: "XAUUSDm", Condition: "above", Target: fixedTarget(3700),
	}})
	ticks.ticks = append(ticks.ticks, tickAt(*now, -time.Minute, 3705))
	if err := watcher.Poll(context.Background()); err != nil {
		t.Fatal(err)
	}
	if kicker.kicks != 0 {
		t.Fatalf("kicks = %d, want 0 for history older than the watcher", kicker.kicks)
	}
}

func TestSchedulerKicksCoalesce(t *testing.T) {
	scheduler := New(Config{Enabled: true, URL: "http://127.0.0.1:1/evaluate"})
	scheduler.Kick()
	scheduler.Kick()
	scheduler.Kick()
	if got := len(scheduler.kick); got != 1 {
		t.Fatalf("pending kicks = %d, want 1", got)
	}
}
