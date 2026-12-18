package replay

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/marketlens/backend/internal/db/gen"
	"github.com/marketlens/backend/internal/marketfeed"
)

type appendingStore struct {
	fakeStore
	datasetID string
	interval  int
	appended  []Bar
}

func (s *appendingStore) AppendDatasetBars(_ context.Context, datasetID string, interval int, bars []Bar) (int, error) {
	s.datasetID = datasetID
	s.interval = interval
	s.appended = append(s.appended, bars...)
	return len(bars), nil
}

func tailTrack(lastOpen time.Time, cursor int64, rows int) TrackSnapshot {
	return TrackSnapshot{
		ID: "track", Symbol: "USDCADM", ChartTimeframe: "5m", CursorSeq: cursor,
		Dataset: DatasetSnapshot{ID: "dataset", SourceTimeframe: "5m", BaseIntervalSeconds: 300,
			LastAvailableTime: lastOpen, RowCount: rows},
	}
}

func TestReplayTrackNeedsDataOnlyNearTheTailOnceANewBarCanExist(t *testing.T) {
	last := time.Date(2026, 12, 18, 2, 45, 0, 0, time.UTC)
	cases := []struct {
		name   string
		track  TrackSnapshot
		now    time.Time
		expect bool
	}{
		{"tail, an hour later", tailTrack(last, 4999, 5000), last.Add(time.Hour), true},
		{"tail, no newer bar yet", tailTrack(last, 4999, 5000), last.Add(4 * time.Minute), false},
		{"tail, next bar still forming", tailTrack(last, 4999, 5000), last.Add(9 * time.Minute), false},
		{"tail, next bar closed", tailTrack(last, 4999, 5000), last.Add(10 * time.Minute), true},
		{"far from the tail", tailTrack(last, 100, 5000), last.Add(time.Hour), false},
		{"within one clock step", tailTrack(last, 4899, 5000), last.Add(time.Hour), true},
	}
	for _, tc := range cases {
		if got := replayTrackNeedsData(tc.track, tc.now); got != tc.expect {
			t.Fatalf("%s: got %v", tc.name, got)
		}
	}
	end := last
	if replaySessionNeedsData(SessionSnapshot{Status: "completed", SimulatedTime: last, EndTime: &end,
		Tracks: []TrackSnapshot{tailTrack(last, 4999, 5000)}}, last.Add(time.Hour)) {
		t.Fatal("a session that reached its configured end time must not read newer bars")
	}
}

func TestNewerReplayBarsRefusesAWindowThatLeavesAHole(t *testing.T) {
	at := func(minute int) Bar { return Bar{Time: time.Date(2026, 12, 18, 2, minute, 0, 0, time.UTC)} }
	bars := []Bar{at(40), at(45), at(50), at(55)}
	got := newerReplayBars(bars, at(45).Time)
	if len(got) != 2 || !got[0].Time.Equal(at(50).Time) {
		t.Fatalf("got %v", got)
	}
	if newerReplayBars(bars[2:], at(40).Time) != nil {
		t.Fatal("a window starting after the dataset tail would skip bars")
	}
	if newerReplayBars(bars, at(55).Time) != nil {
		t.Fatal("nothing newer to append")
	}
}

func TestServiceExtendsTheDatasetWithBarsFormedSinceItWasRead(t *testing.T) {
	last := time.Now().UTC().Truncate(5 * time.Minute).Add(-time.Hour)
	candles := make([]marketfeed.Candle, 0, 14)
	for i := -1; i <= 12; i++ {
		open := last.Add(time.Duration(i) * 5 * time.Minute).Unix()
		candles = append(candles, marketfeed.Candle{Time: open, Open: 1.44, High: 1.45, Low: 1.43, Close: 1.44, Volume: 1})
	}
	history := &fakeHistory{result: marketfeed.HistorySnapshot{Candles: candles}}
	store := &appendingStore{}
	service := NewService(store, history, 5000)
	extended, err := service.ExtendSessionData(context.Background(), SessionSnapshot{
		Status: "completed", SimulatedTime: last, Tracks: []TrackSnapshot{tailTrack(last, 4999, 5000)},
	})
	if err != nil || !extended {
		t.Fatalf("extended=%v err=%v", extended, err)
	}
	// The window's last candle opened at the current 5m boundary: it is still
	// forming and must not be stored as a complete row.
	if store.datasetID != "dataset" || store.interval != 300 || len(store.appended) != 11 ||
		!store.appended[0].Time.Equal(last.Add(5*time.Minute)) {
		t.Fatalf("appended %d bars to %q (%ds), first %v", len(store.appended), store.datasetID, store.interval, store.appended)
	}
	if history.symbol != "USDCADM" || history.timeframe != "5m" || history.before != 0 || history.limit < 13 {
		t.Fatalf("read %s %s limit=%d before=%d", history.symbol, history.timeframe, history.limit, history.before)
	}
}

func TestClosedReplayBarsDropsOnlyTheFormingTail(t *testing.T) {
	at := func(minute int) Bar { return Bar{Time: time.Date(2026, 12, 18, 4, minute, 0, 0, time.UTC)} }
	bars := []Bar{at(45), at(46), at(47)}
	// USDCADm M1 at 11:47:10 UTC+7: the 11:47 bar is ten seconds old.
	if got := closedReplayBars(bars, 60, at(47).Time.Add(10*time.Second)); len(got) != 2 {
		t.Fatalf("forming bar kept: %d rows", len(got))
	}
	if got := closedReplayBars(bars, 60, at(48).Time.Add(replayBarCloseGrace)); len(got) != 3 {
		t.Fatalf("closed bar dropped: %d rows", len(got))
	}
}

// Production EURAUDm M1 13:54 (2026-12-18): the cached copy of the bar that had
// just closed held close 1.65787 / volume 34, MT5 rates 1.65784 / 38. Appended
// rows are never rewritten, so they come from a read-through.
func TestServiceAppendsBarsFromAReadThroughNotTheCache(t *testing.T) {
	last := time.Now().UTC().Truncate(5 * time.Minute).Add(-10 * time.Minute)
	candle := func(at time.Time, close, volume float64) marketfeed.Candle {
		return marketfeed.Candle{Time: at.Unix(), Open: 1.65801, High: 1.65805, Low: 1.6578, Close: close, Volume: volume}
	}
	history := &refreshingHistory{
		cached: []marketfeed.Candle{candle(last, 1.658, 1), candle(last.Add(5*time.Minute), 1.65787, 34),
			candle(last.Add(10*time.Minute), 1.658, 1)},
		refreshed: []marketfeed.Candle{candle(last, 1.658, 1), candle(last.Add(5*time.Minute), 1.65784, 38),
			candle(last.Add(10*time.Minute), 1.658, 1)},
	}
	store := &appendingStore{}
	service := NewService(store, history, 5000)
	extended, err := service.ExtendSessionData(context.Background(), SessionSnapshot{
		Status: "completed", SimulatedTime: last, Tracks: []TrackSnapshot{tailTrack(last, 4999, 5000)},
	})
	if err != nil || !extended || len(store.appended) != 1 || !store.appended[0].Time.Equal(last.Add(5*time.Minute)) {
		t.Fatalf("extended=%v err=%v appended=%v", extended, err, store.appended)
	}
	if bar := store.appended[0]; bar.Close != 1.65784 || bar.Volume != 38 {
		t.Fatalf("appended close %v volume %v, want MT5's 1.65784 / 38", bar.Close, bar.Volume)
	}
	if history.refreshes != 1 || history.ordinary != 0 {
		t.Fatalf("refresh reads %d, cached reads %d, want 1 and 0", history.refreshes, history.ordinary)
	}
}

type refreshingHistory struct {
	fakeHistory
	cached, refreshed   []marketfeed.Candle
	refreshes, ordinary int
}

func (h *refreshingHistory) History(_ context.Context, _, _ string, _ int, _ int64, refresh bool) marketfeed.HistorySnapshot {
	if refresh {
		h.refreshes++
		return marketfeed.HistorySnapshot{Candles: h.refreshed}
	}
	h.ordinary++
	return marketfeed.HistorySnapshot{Candles: h.cached}
}

func TestCompletedForwardMoveIsANoOp(t *testing.T) {
	session := gen.ReplaySession{Status: gen.ReplaySessionStatusCompleted}
	for _, command := range []string{"play", "step"} {
		if !completedForwardMove(&session, command) {
			t.Fatalf("%s on a completed session must be a silent no-op", command)
		}
	}
	if completedForwardMove(&session, "seek") {
		t.Fatal("seek still moves a completed session")
	}
	session.Status = gen.ReplaySessionStatusPaused
	if completedForwardMove(&session, "step") {
		t.Fatal("a paused session steps")
	}
}

func completedTrack(cursor int64, rows int32, last time.Time) gen.ListReplayTracksForSessionForUpdateRow {
	return gen.ListReplayTracksForSessionForUpdateRow{CursorSeq: cursor, RowCount: rows, LastTime: timestamp(last)}
}

func TestCompletedReplayReopensOnlyForAppendedRows(t *testing.T) {
	end := time.Date(2026, 12, 18, 2, 45, 0, 0, time.UTC)
	session := gen.ReplaySession{Status: gen.ReplaySessionStatusCompleted, SimulatedTime: timestamp(end)}
	tracks := []gen.ListReplayTracksForSessionForUpdateRow{completedTrack(4999, 5000, end)}
	if reopenCompletedReplay(&session, tracks, "play") || session.Status != gen.ReplaySessionStatusCompleted {
		t.Fatal("no row after the cursor: stays completed")
	}
	tracks = []gen.ListReplayTracksForSessionForUpdateRow{completedTrack(4999, 5012, end.Add(time.Hour))}
	if reopenCompletedReplay(&session, tracks, "seek") {
		t.Fatal("only forward moves reopen")
	}
	if !reopenCompletedReplay(&session, tracks, "play") || session.Status != gen.ReplaySessionStatusPaused {
		t.Fatalf("appended rows reopen the session, status %s", session.Status)
	}
}

type countingExtender struct {
	mu    sync.Mutex
	calls int
}

func (c *countingExtender) ExtendSessionData(context.Context, SessionSnapshot) (bool, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.calls++
	return true, nil
}

func TestEngineExtendsBeforeAForwardMoveAtTheTail(t *testing.T) {
	store := newFakeRuntimeStore()
	last := time.Now().UTC().Add(-time.Hour)
	store.snapshot.Status = "completed"
	store.snapshot.Tracks = []TrackSnapshot{tailTrack(last, 4999, 5000)}
	extender := &countingExtender{}
	engine := NewEngine(store, time.Hour)
	engine.SetDatasetExtender(extender)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	if err := engine.Start(ctx); err != nil {
		t.Fatal(err)
	}
	if _, err := engine.Command(ctx, "user", "session", CommandInput{IdempotencyKey: "speed", Type: "set_speed"}); err != nil {
		t.Fatal(err)
	}
	if extender.calls != 0 {
		t.Fatal("only forward moves read newer bars")
	}
	for _, key := range []string{"play-1", "play-2"} {
		if _, err := engine.Command(ctx, "user", "session", CommandInput{IdempotencyKey: key, Type: "play"}); err != nil {
			t.Fatal(err)
		}
	}
	if extender.calls != 1 {
		t.Fatalf("extender calls %d, want 1 (retries are spaced)", extender.calls)
	}
}

// USDCADm/EURAUDm M1 (2026-12-18 13:50 UTC+7): the newest candle opened seconds
// ago. It must not count as the "future row" a selection needs, nor be stored.
func TestReplayHistoryWindowNeverCountsTheFormingBar(t *testing.T) {
	forming := time.Now().UTC().Truncate(time.Minute)
	candles := make([]marketfeed.Candle, 0, 30)
	for i := 29; i >= 0; i-- {
		at := forming.Add(-time.Duration(i) * time.Minute).Unix()
		candles = append(candles, marketfeed.Candle{Time: at, Open: 1.65, High: 1.66, Low: 1.64, Close: 1.65, Volume: 1})
	}
	history := &fakeHistory{result: marketfeed.HistorySnapshot{Candles: candles}}
	service := NewService(&fakeStore{}, history, 5000)
	// The bar before the forming one closed less than replayCacheSettle ago: its
	// cached copy may miss ticks, so it is left for a read-through append too.
	justClosed := forming.Add(-time.Minute)
	settled := forming.Add(-2 * time.Minute)

	_, bars, err := service.replayHistoryWindow(context.Background(), "EURAUDM", "1m", 60, 60, settled.Add(-time.Minute))
	if err != nil {
		t.Fatalf("a start before the settled tail: %v", err)
	}
	if !bars[len(bars)-1].Time.Equal(settled) {
		t.Fatalf("window tail %v, want the settled bar %v", bars[len(bars)-1].Time, settled)
	}
	for _, selection := range []time.Time{settled, justClosed, forming} {
		_, _, err := service.replayHistoryWindow(context.Background(), "EURAUDM", "1m", 60, 60, selection)
		var unavailable *DataUnavailableError
		if !errors.As(err, &unavailable) || !unavailable.LastAvailable.Equal(justClosed) {
			t.Fatalf("selection %v: err %v, want data unavailable up to %v", selection, err, justClosed)
		}
	}
}

func TestSettledReplayBarsLeaveOutJustClosedBars(t *testing.T) {
	at := func(minute int) Bar { return Bar{Time: time.Date(2026, 12, 18, 6, minute, 0, 0, time.UTC)} }
	bars := []Bar{at(52), at(53), at(54)}
	// 13:55:20 UTC+7: 13:54 closed 20 s ago (cached 1.65787 / 34 vs MT5 1.65784 / 38).
	now := at(55).Time.Add(20 * time.Second)
	if got := settledReplayBars(bars, 60, now); len(got) != 2 || !got[1].Time.Equal(at(53).Time) {
		t.Fatalf("settled tail %v", got)
	}
	if got := settledReplayBars(bars, 60, at(55).Time.Add(replayCacheSettle)); len(got) != 3 {
		t.Fatalf("a settled bar was dropped: %v", got)
	}
}

func TestCursorAdvancedCarriesTheDatasetSize(t *testing.T) {
	last := time.Date(2026, 12, 18, 7, 0, 0, 0, time.UTC)
	track := completedTrack(4109, 4110, last)
	payload := cursorAdvancedPayload(&track)
	if payload["rowCount"] != int32(4110) || payload["lastAvailableTime"] != last {
		t.Fatalf("payload %v", payload)
	}
}
