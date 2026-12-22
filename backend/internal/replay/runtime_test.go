package replay

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/marketlens/backend/internal/db/gen"
)

type fakeRuntimeBars struct{ bars []gen.ReplayDatasetBar }

func (f fakeRuntimeBars) GetReplayDatasetBarBySeq(_ context.Context, arg gen.GetReplayDatasetBarBySeqParams) (gen.ReplayDatasetBar, error) {
	for _, bar := range f.bars {
		if bar.Seq == arg.Seq {
			return bar, nil
		}
	}
	return gen.ReplayDatasetBar{}, errors.New("bar not found")
}
func (f fakeRuntimeBars) FindReplayDatasetBarAtOrBefore(_ context.Context, arg gen.FindReplayDatasetBarAtOrBeforeParams) (gen.ReplayDatasetBar, error) {
	var selected gen.ReplayDatasetBar
	found := false
	for _, bar := range f.bars {
		if !bar.OpenTime.Time.After(arg.OpenTime.Time) && (!found || bar.OpenTime.Time.After(selected.OpenTime.Time)) {
			selected, found = bar, true
		}
	}
	if !found {
		return gen.ReplayDatasetBar{}, errors.New("bar not found")
	}
	return selected, nil
}
func (f fakeRuntimeBars) ListReplayDatasetBarsThroughSeq(_ context.Context, arg gen.ListReplayDatasetBarsThroughSeqParams) ([]gen.ReplayDatasetBar, error) {
	var out []gen.ReplayDatasetBar
	for _, bar := range f.bars {
		if bar.Seq <= arg.Seq {
			out = append(out, bar)
		}
	}
	return out, nil
}
func (f fakeRuntimeBars) ListReplayDatasetBarsBySeqRange(_ context.Context, arg gen.ListReplayDatasetBarsBySeqRangeParams) ([]gen.ReplayDatasetBar, error) {
	var out []gen.ReplayDatasetBar
	for _, bar := range f.bars {
		if bar.Seq > arg.Seq && bar.Seq <= arg.Seq_2 {
			out = append(out, bar)
		}
	}
	return out, nil
}

func runtimeFixture() (fakeRuntimeBars, gen.ReplaySession, gen.ListReplayTracksForSessionForUpdateRow) {
	start := time.Unix(1_700_000_000, 0).UTC()
	bars := make([]gen.ReplayDatasetBar, 6)
	for i := range bars {
		bars[i] = gen.ReplayDatasetBar{Seq: int64(i), OpenTime: timestamp(start.Add(time.Duration(i) * time.Minute)), IntervalSeconds: 60,
			Open: numeric(float64(i + 1)), High: numeric(float64(i + 2)), Low: numeric(float64(i)),
			Close: numeric(float64(i) + 1.5), Volume: numeric(10)}
	}
	session := gen.ReplaySession{Status: gen.ReplaySessionStatusPaused, Speed: numeric(1), ReplayIntervalSeconds: 60,
		StartTime: bars[1].OpenTime, SimulatedTime: bars[1].OpenTime}
	track := gen.ListReplayTracksForSessionForUpdateRow{
		CursorSeq: 1, VisibleThrough: bars[1].OpenTime, RowCount: int32(len(bars)), BaseIntervalSeconds: 60,
		FirstTime: bars[0].OpenTime, LastTime: bars[len(bars)-1].OpenTime, DatasetID: pgtype.UUID{Bytes: [16]byte{1}, Valid: true}, ChartTimeframe: "1m",
	}
	return fakeRuntimeBars{bars: bars}, session, track
}

func runtime2330WeekendFixture() (fakeRuntimeBars, gen.ReplaySession, gen.ListReplayTracksForSessionForUpdateRow) {
	bars, session, track := runtimeFixture()
	selected := time.Date(2026, time.July, 10, 23, 30, 0, 0, time.UTC)
	nextSession := time.Date(2026, time.July, 13, 0, 0, 0, 0, time.UTC)
	times := []time.Time{selected.Add(-time.Minute), selected}
	for i := 1; i <= 24; i++ {
		times = append(times, selected.Add(time.Duration(i)*time.Minute))
	}
	for i := 0; i <= 30; i++ {
		times = append(times, nextSession.Add(time.Duration(i)*time.Minute))
	}
	bars.bars = make([]gen.ReplayDatasetBar, len(times))
	for i, at := range times {
		bars.bars[i] = gen.ReplayDatasetBar{
			Seq: int64(i), OpenTime: timestamp(at), IntervalSeconds: 60,
			Open: numeric(float64(i + 1)), High: numeric(float64(i + 2)), Low: numeric(float64(i)),
			Close: numeric(float64(i) + 1.5), Volume: numeric(10),
		}
	}
	session.Status = gen.ReplaySessionStatusPaused
	session.StartTime = bars.bars[1].OpenTime
	session.SimulatedTime = bars.bars[1].OpenTime
	session.ReplayIntervalSeconds = 900
	track.CursorSeq = 1
	track.VisibleThrough = bars.bars[1].OpenTime
	track.RowCount = int32(len(bars.bars))
	track.BaseIntervalSeconds = 60
	track.FirstTime = bars.bars[0].OpenTime
	track.LastTime = bars.bars[len(bars.bars)-1].OpenTime
	track.ChartTimeframe = "15m"
	return bars, session, track
}

func TestRuntimeOneReplayIntervalProcessesEveryBaseRow(t *testing.T) {
	bars, session, track := runtimeFixture()
	session.ReplayIntervalSeconds = 180
	track.ChartTimeframe = "15m"
	drafts, changed, err := applyRuntimeTransition(context.Background(), bars, &session, &track, CommandInput{Type: "step", Payload: []byte(`{"count":1}`)})
	if err != nil {
		t.Fatal(err)
	}
	if !changed || track.CursorSeq != 4 || session.SimulatedTime.Time != bars.bars[4].OpenTime.Time {
		t.Fatalf("session=%#v track=%#v", session, track)
	}
	upserts := 0
	for _, draft := range drafts {
		if draft.typ == "track.bar.upsert" {
			upserts++
		}
	}
	state, err := parseAggregateState(track.AggregateState)
	if err != nil || state.LastSourceSeq != 4 || upserts != 1 {
		t.Fatalf("state=%#v upserts=%d drafts=%#v err=%v", state, upserts, drafts, err)
	}
}

func TestRuntimePlayAdvancesAcrossSparseMarketGapWithoutLocking(t *testing.T) {
	bars, session, track := runtimeFixture()
	selected := time.Date(2026, time.July, 10, 23, 45, 0, 0, time.UTC)
	nextSession := time.Date(2026, time.July, 13, 0, 0, 0, 0, time.UTC)
	bars.bars[0].OpenTime = timestamp(selected.Add(-time.Minute))
	bars.bars[1].OpenTime = timestamp(selected)
	for i := 2; i < len(bars.bars); i++ {
		bars.bars[i].OpenTime = timestamp(nextSession.Add(time.Duration(i-2) * time.Minute))
	}
	session.StartTime = bars.bars[1].OpenTime
	session.SimulatedTime = bars.bars[1].OpenTime
	session.ReplayIntervalSeconds = 900
	track.ChartTimeframe = "15m"
	track.FirstTime = bars.bars[0].OpenTime
	track.LastTime = bars.bars[len(bars.bars)-1].OpenTime
	track.VisibleThrough = bars.bars[1].OpenTime

	_, changed, err := applyRuntimeTransition(context.Background(), bars, &session, &track, CommandInput{Type: "play"})
	if err != nil || !changed || session.Status != gen.ReplaySessionStatusPlaying {
		t.Fatalf("play did not start: changed=%t status=%s err=%v", changed, session.Status, err)
	}
	drafts, changed, err := applyRuntimeTransition(context.Background(), bars, &session, &track, CommandInput{
		Type: "__clock_step", Payload: []byte(`{"count":1}`),
	})
	if err != nil {
		t.Fatal(err)
	}
	if !changed || track.CursorSeq != 2 || !session.SimulatedTime.Time.Equal(nextSession) || session.Status != gen.ReplaySessionStatusPlaying {
		t.Fatalf("weekend playback did not reach the next real bar unlocked: session=%#v track=%#v", session, track)
	}
	cursorEvents := 0
	for _, draft := range drafts {
		if draft.typ == "cursor.advanced" {
			cursorEvents++
		}
	}
	if cursorEvents != 1 {
		t.Fatalf("expected one real cursor advance, drafts=%#v", drafts)
	}
}

func TestRuntimePlaybackFrom2330StaysPlayingBeforeAndAfterWeekend(t *testing.T) {
	bars, session, track := runtime2330WeekendFixture()
	selected := time.Date(2026, time.July, 10, 23, 30, 0, 0, time.UTC)
	nextSession := time.Date(2026, time.July, 13, 0, 0, 0, 0, time.UTC)

	_, changed, err := applyRuntimeTransition(context.Background(), bars, &session, &track, CommandInput{Type: "play"})
	if err != nil || !changed || session.Status != gen.ReplaySessionStatusPlaying {
		t.Fatalf("play did not start: changed=%t status=%s err=%v", changed, session.Status, err)
	}

	wantTimes := []time.Time{
		selected.Add(15 * time.Minute),
		time.Date(2026, time.July, 11, 0, 0, 0, 0, time.UTC),
		nextSession,
		nextSession.Add(15 * time.Minute),
	}
	wantCursors := []int64{16, 25, 26, 41}
	for step, wantTime := range wantTimes {
		drafts, stepChanged, stepErr := applyRuntimeTransition(context.Background(), bars, &session, &track, CommandInput{
			Type: "__clock_step", Payload: []byte(`{"count":1}`),
		})
		if stepErr != nil {
			t.Fatalf("clock step %d: %v", step+1, stepErr)
		}
		if !stepChanged || track.CursorSeq != wantCursors[step] || !session.SimulatedTime.Time.Equal(wantTime) || session.Status != gen.ReplaySessionStatusPlaying {
			t.Fatalf("clock step %d locked or advanced incorrectly: session=%#v track=%#v", step+1, session, track)
		}
		cursorEvents := 0
		for _, draft := range drafts {
			if draft.typ == "cursor.advanced" {
				cursorEvents++
			}
		}
		if cursorEvents != 1 {
			t.Fatalf("clock step %d cursor events=%d drafts=%#v", step+1, cursorEvents, drafts)
		}
	}
}

func TestRuntimeFastPlaybackFrom2330DoesNotCompleteAtFridayTail(t *testing.T) {
	bars, session, track := runtime2330WeekendFixture()
	monday := time.Date(2026, time.July, 13, 0, 0, 0, 0, time.UTC)
	for minute := 31; minute <= 360; minute++ {
		row := bars.bars[len(bars.bars)-1]
		row.Seq++
		row.OpenTime = timestamp(monday.Add(time.Duration(minute) * time.Minute))
		bars.bars = append(bars.bars, row)
	}
	track.RowCount = int32(len(bars.bars))
	track.LastTime = bars.bars[len(bars.bars)-1].OpenTime
	_, changed, err := applyRuntimeTransition(context.Background(), bars, &session, &track, CommandInput{Type: "play"})
	if err != nil || !changed || session.Status != gen.ReplaySessionStatusPlaying {
		t.Fatalf("play did not start: changed=%t status=%s err=%v", changed, session.Status, err)
	}
	// Each tick of 10x is ten bars: two are left on Friday, so the first tick ends
	// eight bars into Monday. The weekend itself costs no step.
	for tick, want := range []time.Time{monday.Add(105 * time.Minute), monday.Add(255 * time.Minute)} {
		_, tickChanged, tickErr := applyRuntimeTransition(context.Background(), bars, &session, &track, CommandInput{
			Type: "__clock_step", Payload: []byte(`{"count":10}`),
		})
		if tickErr != nil || !tickChanged || session.Status != gen.ReplaySessionStatusPlaying {
			t.Fatalf("10x tick %d locked playback: changed=%t status=%s err=%v", tick+1, tickChanged, session.Status, tickErr)
		}
		if !session.SimulatedTime.Time.Equal(want) || !bars.bars[track.CursorSeq].OpenTime.Time.Equal(want) {
			t.Fatalf("10x tick %d: clock=%s cursor=%d want=%s", tick+1, session.SimulatedTime.Time, track.CursorSeq, want)
		}
	}
}

// replayRowsAt builds a one-row-per-time dataset and a session paused on its
// first row, stepping at the row interval.
func replayRowsAt(interval time.Duration, chartTimeframe string, times []time.Time) (fakeRuntimeBars, gen.ReplaySession, gen.ListReplayTracksForSessionForUpdateRow) {
	bars, session, track := runtimeFixture()
	bars.bars = make([]gen.ReplayDatasetBar, len(times))
	for i, at := range times {
		bars.bars[i] = gen.ReplayDatasetBar{Seq: int64(i), OpenTime: timestamp(at), IntervalSeconds: int32(interval / time.Second),
			Open: numeric(10), High: numeric(11), Low: numeric(9), Close: numeric(10), Volume: numeric(1)}
	}
	session.ReplayIntervalSeconds = int32(interval / time.Second)
	session.StartTime, session.SimulatedTime = bars.bars[0].OpenTime, bars.bars[0].OpenTime
	track.CursorSeq, track.VisibleThrough = 0, bars.bars[0].OpenTime
	track.RowCount, track.BaseIntervalSeconds = int32(len(times)), int32(interval/time.Second)
	track.FirstTime, track.LastTime = bars.bars[0].OpenTime, bars.bars[len(times)-1].OpenTime
	track.ChartTimeframe = chartTimeframe
	return bars, session, track
}

func TestRuntimeStepCountsBarsNotClockTime(t *testing.T) {
	day := func(month time.Month, d, hour int) time.Time { return time.Date(2026, month, d, hour, 0, 0, 0, time.UTC) }
	for name, test := range map[string]struct {
		interval time.Duration
		chart    string
		times    []time.Time
	}{
		// AAPLm from 19 November: two weekends and Thanksgiving. Ten days of clock
		// time revealed five bars on production.
		"daily stock bars over a holiday": {24 * time.Hour, "1D", []time.Time{
			day(11, 19, 0), day(11, 20, 0), day(11, 23, 0), day(11, 24, 0), day(11, 25, 0), day(11, 27, 0),
			day(11, 30, 0), day(12, 1, 0), day(12, 2, 0), day(12, 3, 0), day(12, 4, 0), day(12, 7, 0),
		}},
		// EURUSDm from Friday 10:00 UTC: two bars before the weekend.
		"4H forex bars over a weekend": {4 * time.Hour, "4H", []time.Time{
			day(11, 20, 10), day(11, 20, 14), day(11, 20, 18), day(11, 22, 22), day(11, 23, 2), day(11, 23, 6),
			day(11, 23, 10), day(11, 23, 14), day(11, 23, 18), day(11, 23, 22), day(11, 24, 2), day(11, 24, 6),
		}},
	} {
		for _, commandType := range []string{"step", "__clock_step"} {
			t.Run(name+" "+commandType, func(t *testing.T) {
				bars, session, track := replayRowsAt(test.interval, test.chart, test.times)
				if commandType == "__clock_step" {
					session.Status = gen.ReplaySessionStatusPlaying
				}
				_, changed, err := applyRuntimeTransition(context.Background(), bars, &session, &track, CommandInput{
					Type: commandType, Payload: []byte(`{"count":10}`),
				})
				if err != nil || !changed || track.CursorSeq != 10 || !session.SimulatedTime.Time.Equal(test.times[10]) {
					t.Fatalf("cursor=%d clock=%s changed=%t err=%v", track.CursorSeq, session.SimulatedTime.Time, changed, err)
				}
			})
		}
	}
}

// Two charts with different calendars share one clock: a step ends at the same
// moment for both, and the one whose market is closed keeps its bar.
func TestRuntimeSynchronizedStepsCountTheSharedCalendar(t *testing.T) {
	friday := time.Date(2026, time.November, 20, 0, 0, 0, 0, time.UTC)
	at := func(days ...int) []time.Time {
		times := make([]time.Time, len(days))
		for i, d := range days {
			times[i] = friday.AddDate(0, 0, d)
		}
		return times
	}
	stockBars, session, stock := replayRowsAt(24*time.Hour, "1D", at(0, 3, 4, 5, 7, 10))
	cryptoBars, _, crypto := replayRowsAt(24*time.Hour, "1D", at(0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10))
	stock.DatasetID = pgtype.UUID{Bytes: [16]byte{31}, Valid: true}
	crypto.DatasetID = pgtype.UUID{Bytes: [16]byte{32}, Valid: true}
	stock.ID, crypto.ID = stock.DatasetID, crypto.DatasetID
	source := datasetsRuntimeBars{stock.DatasetID: stockBars, crypto.DatasetID: cryptoBars}
	tracks := []gen.ListReplayTracksForSessionForUpdateRow{stock, crypto}
	_, changed, err := applyRuntimeTransitionTracks(context.Background(), source, &session, tracks, CommandInput{
		Type: "step", Payload: []byte(`{"count":5}`),
	}, nil)
	if err != nil || !changed {
		t.Fatalf("changed=%t err=%v", changed, err)
	}
	if tracks[0].CursorSeq != 3 || tracks[1].CursorSeq != 5 || !session.SimulatedTime.Time.Equal(friday.AddDate(0, 0, 5)) {
		t.Fatalf("stock=%d crypto=%d clock=%s", tracks[0].CursorSeq, tracks[1].CursorSeq, session.SimulatedTime.Time)
	}
}

type datasetsRuntimeBars map[pgtype.UUID]fakeRuntimeBars

func (d datasetsRuntimeBars) GetReplayDatasetBarBySeq(ctx context.Context, arg gen.GetReplayDatasetBarBySeqParams) (gen.ReplayDatasetBar, error) {
	return d[arg.DatasetID].GetReplayDatasetBarBySeq(ctx, arg)
}
func (d datasetsRuntimeBars) FindReplayDatasetBarAtOrBefore(ctx context.Context, arg gen.FindReplayDatasetBarAtOrBeforeParams) (gen.ReplayDatasetBar, error) {
	return d[arg.DatasetID].FindReplayDatasetBarAtOrBefore(ctx, arg)
}
func (d datasetsRuntimeBars) ListReplayDatasetBarsThroughSeq(ctx context.Context, arg gen.ListReplayDatasetBarsThroughSeqParams) ([]gen.ReplayDatasetBar, error) {
	return d[arg.DatasetID].ListReplayDatasetBarsThroughSeq(ctx, arg)
}
func (d datasetsRuntimeBars) ListReplayDatasetBarsBySeqRange(ctx context.Context, arg gen.ListReplayDatasetBarsBySeqRangeParams) ([]gen.ReplayDatasetBar, error) {
	return d[arg.DatasetID].ListReplayDatasetBarsBySeqRange(ctx, arg)
}

func TestRuntimeStepEndsAtAnEndTimeInsideAGap(t *testing.T) {
	friday := time.Date(2026, time.November, 20, 0, 0, 0, 0, time.UTC)
	bars, session, track := replayRowsAt(24*time.Hour, "1D", []time.Time{friday, friday.AddDate(0, 0, 3), friday.AddDate(0, 0, 4)})
	session.EndTime = timestamp(friday.AddDate(0, 0, 2))
	_, changed, err := applyRuntimeTransition(context.Background(), bars, &session, &track, CommandInput{Type: "step", Payload: []byte(`{"count":1}`)})
	if err != nil || !changed || track.CursorSeq != 0 || session.Status != gen.ReplaySessionStatusCompleted || !session.SimulatedTime.Time.Equal(session.EndTime.Time) {
		t.Fatalf("cursor=%d status=%s clock=%s changed=%t err=%v", track.CursorSeq, session.Status, session.SimulatedTime.Time, changed, err)
	}
}

func TestRuntimeFastClockEmitsOneOrderedBarBatch(t *testing.T) {
	bars, session, track := runtimeFixture()
	session.Status = gen.ReplaySessionStatusPlaying
	drafts, changed, err := applyRuntimeTransition(context.Background(), bars, &session, &track, CommandInput{
		Type: "__clock_step", Payload: []byte(`{"count":3}`),
	})
	if err != nil || !changed {
		t.Fatalf("changed=%t err=%v", changed, err)
	}
	batches, upserts := 0, 0
	for _, draft := range drafts {
		switch draft.typ {
		case "track.bars.batch":
			batches++
			payload := draft.payload.(map[string]any)
			if got := len(payload["bars"].([]ReplayBar)); got != 3 {
				t.Fatalf("batch bars=%d", got)
			}
		case "track.bar.upsert":
			upserts++
		}
	}
	if batches != 1 || upserts != 0 || track.CursorSeq != 4 {
		t.Fatalf("batches=%d upserts=%d cursor=%d drafts=%#v", batches, upserts, track.CursorSeq, drafts)
	}
}

func TestRuntimeSynchronizedStepAdvancesEveryTrackAtOneBarrier(t *testing.T) {
	bars, session, first := runtimeFixture()
	second := first
	first.ID = pgtype.UUID{Bytes: [16]byte{11}, Valid: true}
	second.ID = pgtype.UUID{Bytes: [16]byte{12}, Valid: true}
	second.ChartTimeframe = "5m"
	tracks := []gen.ListReplayTracksForSessionForUpdateRow{first, second}
	drafts, changed, err := applyRuntimeTransitionTracks(context.Background(), bars, &session, tracks, CommandInput{
		Type: "step", Payload: []byte(`{"count":2}`),
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	if !changed || tracks[0].CursorSeq != 3 || tracks[1].CursorSeq != 3 || !session.SimulatedTime.Time.Equal(bars.bars[3].OpenTime.Time) {
		t.Fatalf("session=%#v tracks=%#v", session, tracks)
	}
	cursorEvents := 0
	for _, draft := range drafts {
		if draft.typ == "cursor.advanced" {
			cursorEvents++
		}
	}
	if cursorEvents != 2 {
		t.Fatalf("expected a cursor event per track, got %#v", drafts)
	}
}

func TestRuntimeSynchronizedAutoIntervalUsesEveryTrack(t *testing.T) {
	_, session, first := runtimeFixture()
	first.ChartTimeframe = "15m"
	second := first
	second.ChartTimeframe = "1H"
	tracks := []gen.ListReplayTracksForSessionForUpdateRow{first, second}
	_, changed, err := applySynchronizedReplayInterval(&session, tracks, CommandInput{
		Type: "set_replay_interval", Payload: []byte(`{"replayInterval":"auto"}`),
	})
	if err != nil || !changed || session.ReplayIntervalSeconds != 900 {
		t.Fatalf("interval=%d changed=%t err=%v", session.ReplayIntervalSeconds, changed, err)
	}
}

func TestRuntimeSynchronizedBarrierSkipsToNextRealBarAcrossMarketGap(t *testing.T) {
	bars, session, first := runtimeFixture()
	for i := 2; i < len(bars.bars); i++ {
		bars.bars[i].OpenTime = timestamp(session.SimulatedTime.Time.Add(time.Duration(i+3) * time.Minute))
	}
	first.LastTime = bars.bars[len(bars.bars)-1].OpenTime
	second := first
	first.ID = pgtype.UUID{Bytes: [16]byte{21}, Valid: true}
	second.ID = pgtype.UUID{Bytes: [16]byte{22}, Valid: true}
	tracks := []gen.ListReplayTracksForSessionForUpdateRow{first, second}
	drafts, changed, err := applyRuntimeTransitionTracks(context.Background(), bars, &session, tracks, CommandInput{
		Type: "step", Payload: []byte(`{"count":1}`),
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	if !changed || tracks[0].CursorSeq != 2 || tracks[1].CursorSeq != 2 {
		t.Fatalf("market gap did not advance to the next real row: %#v", tracks)
	}
	if !session.SimulatedTime.Time.Equal(bars.bars[2].OpenTime.Time) {
		t.Fatalf("shared clock did not skip the empty gap: %s", session.SimulatedTime.Time)
	}
	cursorEvents := 0
	for _, draft := range drafts {
		if draft.typ == "cursor.advanced" {
			cursorEvents++
		}
	}
	if cursorEvents != 2 {
		t.Fatalf("expected one real cursor event per track, drafts=%#v", drafts)
	}
}

func TestRuntimeSetReplayIntervalValidatesChartDivisibility(t *testing.T) {
	bars, session, track := runtimeFixture()
	track.ChartTimeframe = "15m"
	_, changed, err := applyRuntimeTransition(context.Background(), bars, &session, &track, CommandInput{
		Type: "set_replay_interval", Payload: []byte(`{"replayInterval":"5m"}`),
	})
	if err != nil || !changed || session.ReplayIntervalSeconds != 300 {
		t.Fatalf("interval=%d changed=%t err=%v", session.ReplayIntervalSeconds, changed, err)
	}
	_, _, err = applyRuntimeTransition(context.Background(), bars, &session, &track, CommandInput{
		Type: "set_replay_interval", Payload: []byte(`{"replayInterval":"4H"}`),
	})
	if !errors.Is(err, ErrUnsupportedReplayInterval) {
		t.Fatalf("expected unsupported interval, got %v", err)
	}
}

func TestRuntimeStepProcessesRequestedRowsInOneCommand(t *testing.T) {
	bars, session, track := runtimeFixture()
	drafts, changed, err := applyRuntimeTransition(context.Background(), bars, &session, &track, CommandInput{Type: "step", Payload: []byte(`{"count":3}`)})
	if err != nil {
		t.Fatal(err)
	}
	if !changed || track.CursorSeq != 4 || session.SimulatedTime.Time != bars.bars[4].OpenTime.Time {
		t.Fatalf("session=%#v track=%#v", session, track)
	}
	if len(drafts) != 4 || drafts[len(drafts)-1].typ != "cursor.advanced" {
		t.Fatalf("events=%#v", drafts)
	}
}

func TestRuntimeClockCompletesAtDatasetEnd(t *testing.T) {
	bars, session, track := runtimeFixture()
	session.Status = gen.ReplaySessionStatusPlaying
	track.CursorSeq = int64(len(bars.bars) - 2)
	track.VisibleThrough = bars.bars[len(bars.bars)-2].OpenTime
	session.SimulatedTime = track.VisibleThrough
	_, changed, err := applyRuntimeTransition(context.Background(), bars, &session, &track, CommandInput{Type: "__clock_step"})
	if err != nil {
		t.Fatal(err)
	}
	if !changed || session.Status != gen.ReplaySessionStatusCompleted || track.CursorSeq != int64(len(bars.bars)-1) {
		t.Fatalf("session=%#v cursor=%d", session, track.CursorSeq)
	}
}

func TestRuntimeSeekUsesBarAtOrBefore(t *testing.T) {
	bars, session, track := runtimeFixture()
	target := bars.bars[3].OpenTime.Time.Add(59 * time.Second)
	_, changed, err := applyRuntimeTransition(context.Background(), bars, &session, &track, CommandInput{Type: "seek", Payload: []byte(`{"time":"` + target.Format(time.RFC3339) + `"}`)})
	if err != nil {
		t.Fatal(err)
	}
	if !changed || track.CursorSeq != 3 {
		t.Fatalf("cursor=%d changed=%t", track.CursorSeq, changed)
	}
}

func TestRuntimeRejectsInvalidSpeed(t *testing.T) {
	bars, session, track := runtimeFixture()
	_, _, err := applyRuntimeTransition(context.Background(), bars, &session, &track, CommandInput{Type: "set_speed", Payload: []byte(`{"speed":0}`)})
	if !errors.Is(err, ErrBadRequest) {
		t.Fatalf("expected bad request, got %v", err)
	}
}

func TestCursorStepReusesOnlyAnIdleActorTradingProjection(t *testing.T) {
	idle := &TradingSnapshot{
		Orders:    []ReplayOrder{},
		Positions: []ReplayPosition{},
	}
	if !canReuseIdleTradingProjection(CommandInput{
		Type: "step", RuntimeTrading: idle,
	}) {
		t.Fatal("idle Step should reuse the actor trading projection")
	}
	if !canReuseIdleTradingProjection(CommandInput{
		Type: "__clock_step", RuntimeTrading: idle,
	}) {
		t.Fatal("idle clock Step should reuse the actor trading projection")
	}
	if canReuseIdleTradingProjection(CommandInput{
		Type: "step",
		RuntimeTrading: &TradingSnapshot{Orders: []ReplayOrder{{
			Status: "pending",
		}}},
	}) {
		t.Fatal("pending orders require deterministic ledger processing")
	}
	if canReuseIdleTradingProjection(CommandInput{
		Type: "step",
		RuntimeTrading: &TradingSnapshot{Positions: []ReplayPosition{{
			NetQuantity: 1,
		}}},
	}) {
		t.Fatal("open positions require deterministic ledger processing")
	}
	if canReuseIdleTradingProjection(CommandInput{Type: "seek", RuntimeTrading: idle}) {
		t.Fatal("non-Step commands must keep their existing ledger path")
	}
}

func TestRuntimeStepStopsAtConfiguredEndTime(t *testing.T) {
	bars, session, track := runtimeFixture()
	session.EndTime = bars.bars[3].OpenTime
	drafts, changed, err := applyRuntimeTransition(context.Background(), bars, &session, &track, CommandInput{Type: "step", Payload: []byte(`{"count":100}`)})
	if err != nil {
		t.Fatal(err)
	}
	if !changed || track.CursorSeq != 3 || session.Status != gen.ReplaySessionStatusCompleted {
		t.Fatalf("cursor=%d status=%s events=%#v", track.CursorSeq, session.Status, drafts)
	}
}

func TestClaimRuntimeActorRejectsAnotherActiveOwner(t *testing.T) {
	owner := "api-a"
	session := gen.ReplaySession{
		Status:          gen.ReplaySessionStatusPlaying,
		ActorOwner:      &owner,
		ActorLeaseUntil: timestamp(time.Now().UTC().Add(time.Minute)),
	}
	_, err := claimRuntimeActor(&session, CommandInput{
		Type: "pause", ActorOwner: "api-b", ActorLeaseUntil: time.Now().UTC().Add(time.Minute),
	})
	if !errors.Is(err, ErrSessionBusy) {
		t.Fatalf("expected session busy, got %v", err)
	}
	if session.ActorOwner == nil || *session.ActorOwner != "api-a" {
		t.Fatalf("active owner changed: %#v", session.ActorOwner)
	}
}

func TestClaimRuntimeActorTakesOverExpiredLease(t *testing.T) {
	owner := "api-a"
	leaseUntil := time.Now().UTC().Add(time.Minute)
	session := gen.ReplaySession{
		Status:          gen.ReplaySessionStatusPlaying,
		ActorOwner:      &owner,
		ActorLeaseUntil: timestamp(time.Now().UTC().Add(-time.Minute)),
	}
	changed, err := claimRuntimeActor(&session, CommandInput{
		Type: "pause", ActorOwner: "api-b", ActorLeaseUntil: leaseUntil,
	})
	if err != nil {
		t.Fatal(err)
	}
	if !changed || session.ActorOwner == nil || *session.ActorOwner != "api-b" || !session.ActorLeaseUntil.Time.Equal(leaseUntil) {
		t.Fatalf("lease was not transferred: %#v", session)
	}
}
