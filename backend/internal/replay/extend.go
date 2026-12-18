package replay

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
)

// A Replay dataset is read once, when the session is created. A session that
// is played later (restored after a reload, or played slower than the market)
// would stop at that moment while the live chart has moved on. Before a step
// that would run out of rows, the engine asks the service to append the bars
// that formed since. Rows are only appended: the prefix every session already
// revealed (and the dataset checksum that identifies it) never changes.

// replayExtendLookahead is how close to the dataset tail a cursor must be
// before newer bars are read (one clock step reveals at most 100 rows).
const replayExtendLookahead = 100

// DatasetExtender appends bars formed after a session's datasets were read.
type DatasetExtender interface {
	ExtendSessionData(ctx context.Context, snapshot SessionSnapshot) (bool, error)
}

// datasetAppender is implemented by the Postgres store.
type datasetAppender interface {
	AppendDatasetBars(ctx context.Context, datasetID string, intervalSeconds int, bars []Bar) (int, error)
}

// replayBarCloseGrace is how long after its close time a bar with no successor
// in the feed window is still treated as forming: the last ticks of the bar can
// reach the feed a moment after the clock rolls over.
const replayBarCloseGrace = 10 * time.Second

// closedReplayBars drops the forming bar from the tail of a feed window. Every
// dataset row is stored as complete and is never rewritten, so a bar that is
// still forming would freeze with its partial OHLC. Only the last bar can be
// forming: every other bar has a successor, which proves that it closed.
func closedReplayBars(bars []Bar, intervalSeconds int, now time.Time) []Bar {
	if len(bars) == 0 || intervalSeconds <= 0 {
		return bars
	}
	last := bars[len(bars)-1]
	closesAt := last.Time.Add(time.Duration(intervalSeconds)*time.Second + replayBarCloseGrace)
	if now.Before(closesAt) {
		return bars[:len(bars)-1]
	}
	return bars
}

// replayCacheSettle is how long after its close a bar read from the feed cache
// is still left out of a new dataset. The cache builds the latest bars from
// streamed ticks and can miss the last ones for a while (production EURAUDm M1:
// 1.65787 / volume 34 cached vs 1.65784 / 38 from MT5, about 20 s after the
// close). A bar left out is appended later from a read-through
// (ExtendSessionData), so it is stored with MT5's values.
const replayCacheSettle = time.Minute

// settledReplayBars drops the forming bar and the bars that closed less than
// replayCacheSettle ago from a window read for a new dataset.
func settledReplayBars(bars []Bar, intervalSeconds int, now time.Time) []Bar {
	bars = closedReplayBars(bars, intervalSeconds, now)
	interval := time.Duration(intervalSeconds) * time.Second
	for len(bars) > 0 && now.Before(bars[len(bars)-1].Time.Add(interval+replayCacheSettle)) {
		bars = bars[:len(bars)-1]
	}
	return bars
}

// replayTrackNeedsData reports whether a track is near its dataset tail and a
// newer source bar can have closed by now (the bar after the tail opens one
// interval after it and closes one interval later).
func replayTrackNeedsData(track TrackSnapshot, now time.Time) bool {
	dataset := track.Dataset
	if dataset.RowCount <= 0 || dataset.BaseIntervalSeconds <= 0 || dataset.LastAvailableTime.IsZero() {
		return false
	}
	if int64(dataset.RowCount)-1-track.CursorSeq > replayExtendLookahead {
		return false
	}
	nextClose := dataset.LastAvailableTime.Add(2 * time.Duration(dataset.BaseIntervalSeconds) * time.Second)
	return !now.Before(nextClose)
}

// replaySessionNeedsData reports whether any track of a session that can still
// move forward would benefit from newer bars.
func replaySessionNeedsData(snapshot SessionSnapshot, now time.Time) bool {
	if snapshot.Status == "closed" || snapshot.Status == "" {
		return false
	}
	if snapshot.EndTime != nil && !snapshot.SimulatedTime.Before(*snapshot.EndTime) {
		return false
	}
	for _, track := range snapshot.Tracks {
		if replayTrackNeedsData(track, now) {
			return true
		}
	}
	return false
}

// newerReplayBars returns the bars strictly after `after`, or nil when the
// window does not reach back to `after` (appending it would leave a hole).
func newerReplayBars(bars []Bar, after time.Time) []Bar {
	if len(bars) == 0 || bars[0].Time.After(after) {
		return nil
	}
	for i, bar := range bars {
		if bar.Time.After(after) {
			return bars[i:]
		}
	}
	return nil
}

// ExtendSessionData appends the bars formed since each near-tail track's
// dataset was read. It returns true when at least one row was added.
func (s *Service) ExtendSessionData(ctx context.Context, snapshot SessionSnapshot) (bool, error) {
	appender, ok := s.store.(datasetAppender)
	if !ok {
		return false, nil
	}
	now := time.Now().UTC()
	extended := false
	seen := make(map[string]struct{}, len(snapshot.Tracks))
	for _, track := range snapshot.Tracks {
		if !replayTrackNeedsData(track, now) {
			continue
		}
		dataset := track.Dataset
		if _, done := seen[dataset.ID]; done {
			continue
		}
		seen[dataset.ID] = struct{}{}
		interval := time.Duration(dataset.BaseIntervalSeconds) * time.Second
		missing := int(now.Sub(dataset.LastAvailableTime)/interval) + 2
		limit := min(max(missing, 2), s.maxBars)
		// A read-through refresh (MT5 rates), never the cached window: the bars
		// appended here have just closed, the cache builds them from streamed
		// ticks (production EURAUDm M1: close 1.65787 / volume 34 cached vs
		// 1.65784 / 38 from MT5), and a stored row is never rewritten. It also
		// holds the closed bar when the cache has not caught up, so the forward
		// move that asked for it gets it on the first click.
		history := s.history.History(ctx, track.Symbol, dataset.SourceTimeframe, limit, 0, true)
		bars, err := normalizeCandles(history.Candles)
		if err != nil {
			return extended, err
		}
		newer := newerReplayBars(closedReplayBars(bars, dataset.BaseIntervalSeconds, time.Now().UTC()), dataset.LastAvailableTime)
		if len(newer) == 0 {
			continue
		}
		added, err := appender.AppendDatasetBars(ctx, dataset.ID, dataset.BaseIntervalSeconds, newer)
		if err != nil {
			return extended, fmt.Errorf("replay: extend dataset %s: %w", dataset.ID, err)
		}
		extended = extended || added > 0
	}
	return extended, nil
}

// AppendDatasetBars appends bars after a ready dataset's last row. Bars at or
// before the stored tail are skipped, so concurrent extensions of a dataset
// shared by several sessions never duplicate or rewrite a row.
func (r *Repo) AppendDatasetBars(ctx context.Context, datasetID string, intervalSeconds int, bars []Bar) (int, error) {
	id, err := parseUUID(datasetID)
	if err != nil {
		return 0, ErrNotFound
	}
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback(ctx)
	var rowCount int32
	var lastTime time.Time
	err = tx.QueryRow(ctx, `SELECT row_count, last_time FROM replay_datasets
WHERE id = $1 AND status = 'ready' FOR UPDATE`, id).Scan(&rowCount, &lastTime)
	if err == pgx.ErrNoRows {
		return 0, ErrNotFound
	}
	if err != nil {
		return 0, err
	}
	newer := make([]Bar, 0, len(bars))
	for _, bar := range bars {
		if bar.Time.After(lastTime) && (len(newer) == 0 || bar.Time.After(newer[len(newer)-1].Time)) {
			newer = append(newer, bar)
		}
	}
	if len(newer) == 0 {
		return 0, nil
	}
	copied, err := tx.CopyFrom(
		ctx,
		pgx.Identifier{"replay_dataset_bars"},
		[]string{"dataset_id", "seq", "open_time", "interval_seconds", "open", "high", "low", "close", "volume", "complete"},
		pgx.CopyFromSlice(len(newer), func(i int) ([]any, error) {
			bar := newer[i]
			return []any{
				id, int64(rowCount) + int64(i), timestamp(bar.Time), int32(intervalSeconds),
				numeric(bar.Open), numeric(bar.High), numeric(bar.Low), numeric(bar.Close), numeric(bar.Volume), true,
			}, nil
		}),
	)
	if err != nil {
		return 0, err
	}
	if copied != int64(len(newer)) {
		return 0, fmt.Errorf("replay: appended %d of %d dataset bars", copied, len(newer))
	}
	if _, err := tx.Exec(ctx, `UPDATE replay_datasets
SET last_time = $2, row_count = row_count + $3, snapshot_at = now()
WHERE id = $1`, id, newer[len(newer)-1].Time, len(newer)); err != nil {
		return 0, err
	}
	if err := tx.Commit(ctx); err != nil {
		return 0, err
	}
	return len(newer), nil
}
