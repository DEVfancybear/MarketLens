package replay

import (
	"context"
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
		{"tail, forming bar still open", tailTrack(last, 4999, 5000), last.Add(4 * time.Minute), false},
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
	if store.datasetID != "dataset" || store.interval != 300 || len(store.appended) != 12 ||
		!store.appended[0].Time.Equal(last.Add(5*time.Minute)) {
		t.Fatalf("appended %d bars to %q (%ds), first %v", len(store.appended), store.datasetID, store.interval, store.appended)
	}
	if history.symbol != "USDCADM" || history.timeframe != "5m" || history.before != 0 || history.limit < 13 {
		t.Fatalf("read %s %s limit=%d before=%d", history.symbol, history.timeframe, history.limit, history.before)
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
