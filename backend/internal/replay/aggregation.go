package replay

import (
	"encoding/json"
	"fmt"
	"sort"
	"time"

	"github.com/marketlens/backend/internal/marketfeed"
)

const aggregateStateVersion = 1

// ReplayBar is a chart candle built only from source rows already revealed by
// the session cursor. It is safe to send to the browser.
type ReplayBar struct {
	Time     time.Time `json:"time"`
	Open     float64   `json:"open"`
	High     float64   `json:"high"`
	Low      float64   `json:"low"`
	Close    float64   `json:"close"`
	Volume   float64   `json:"volume"`
	Complete bool      `json:"complete"`
}

type sourceBar struct {
	Seq             int64
	Time            time.Time
	IntervalSeconds int
	Open            float64
	High            float64
	Low             float64
	Close           float64
	Volume          float64
}

type aggregateState struct {
	Version       int        `json:"version"`
	LastSourceSeq int64      `json:"lastSourceSeq"`
	Current       *ReplayBar `json:"current,omitempty"`
	// Clock is the rule the feed's own bars of the track follow. Sessions from
	// before it was stored have none and keep their UTC bars.
	Clock marketfeed.BarClock `json:"clock,omitempty"`
}

func newAggregateState(clock marketfeed.BarClock) aggregateState {
	return aggregateState{Version: aggregateStateVersion, LastSourceSeq: -1, Clock: clock}
}

// aggregateClock reads the clock of a stored aggregate state.
func aggregateClock(raw []byte) marketfeed.BarClock {
	var state struct {
		Clock marketfeed.BarClock `json:"clock"`
	}
	_ = json.Unmarshal(raw, &state)
	return state.Clock
}

func parseAggregateState(raw []byte) (aggregateState, error) {
	if len(raw) == 0 || string(raw) == "{}" {
		return newAggregateState(marketfeed.BarClockUTC), nil
	}
	var state aggregateState
	if err := json.Unmarshal(raw, &state); err != nil {
		return aggregateState{}, fmt.Errorf("replay: decode aggregate state: %w", err)
	}
	if state.Version != aggregateStateVersion {
		return aggregateState{}, fmt.Errorf("replay: unsupported aggregate state version %d", state.Version)
	}
	return state, nil
}

func marshalAggregateState(state aggregateState) []byte {
	payload, _ := json.Marshal(state)
	return payload
}

// aggregateSourceBars advances an existing aggregate and returns every upsert
// in source order. A bucket may be emitted once more with complete=true when a
// later source row proves that the bucket has closed.
func aggregateSourceBars(state aggregateState, chartTimeframe string, rows []sourceBar) (aggregateState, []ReplayBar, error) {
	upserts := make([]ReplayBar, 0, len(rows)+1)
	for _, row := range rows {
		if row.Seq <= state.LastSourceSeq {
			return aggregateState{}, nil, fmt.Errorf("replay: source sequence %d is not after %d", row.Seq, state.LastSourceSeq)
		}
		bucketStart, bucketEnd, charted, err := replayBucket(state.Clock, chartTimeframe, row.Time, row.IntervalSeconds)
		if err != nil {
			return aggregateState{}, nil, err
		}
		if !charted {
			state.LastSourceSeq = row.Seq
			continue
		}
		if state.Current == nil || !state.Current.Time.Equal(bucketStart) {
			if state.Current != nil && !state.Current.Complete {
				completed := *state.Current
				completed.Complete = true
				state.Current = &completed
				upserts = append(upserts, completed)
			}
			state.Current = &ReplayBar{
				Time: bucketStart, Open: row.Open, High: row.High, Low: row.Low,
				Close: row.Close, Volume: row.Volume,
			}
		} else {
			current := *state.Current
			if row.High > current.High {
				current.High = row.High
			}
			if row.Low < current.Low {
				current.Low = row.Low
			}
			current.Close = row.Close
			current.Volume += row.Volume
			state.Current = &current
		}
		if !row.Time.Add(time.Duration(row.IntervalSeconds) * time.Second).Before(bucketEnd) {
			current := *state.Current
			current.Complete = true
			state.Current = &current
		}
		state.LastSourceSeq = row.Seq
		upserts = append(upserts, *state.Current)
	}
	return state, upserts, nil
}

func aggregateRevealedBars(clock marketfeed.BarClock, chartTimeframe string, rows []sourceBar) ([]ReplayBar, aggregateState, error) {
	state, upserts, err := aggregateSourceBars(newAggregateState(clock), chartTimeframe, rows)
	if err != nil {
		return nil, aggregateState{}, err
	}
	latest := make(map[int64]ReplayBar, len(upserts))
	for _, bar := range upserts {
		latest[bar.Time.Unix()] = bar
	}
	bars := make([]ReplayBar, 0, len(latest))
	for _, bar := range latest {
		bars = append(bars, bar)
	}
	sort.Slice(bars, func(i, j int) bool { return bars[i].Time.Before(bars[j].Time) })
	return bars, state, nil
}

// coalesceBarUpserts keeps the final state of each chart bucket touched by one
// atomic command. Every source row is still processed in order; only redundant
// UI repaint events are removed.
func coalesceBarUpserts(upserts []ReplayBar) []ReplayBar {
	latest := make(map[int64]ReplayBar, len(upserts))
	for _, bar := range upserts {
		latest[bar.Time.Unix()] = bar
	}
	out := make([]ReplayBar, 0, len(latest))
	for _, bar := range latest {
		out = append(out, bar)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Time.Before(out[j].Time) })
	return out
}

// replayBucket is the chart bar that a source row opening at `value` belongs to.
// It has the time the feed gives that bar in its own history. charted is false
// when the row is in no bar (a US stock's pre-market on a daily chart).
func replayBucket(clock marketfeed.BarClock, timeframe string, value time.Time, intervalSeconds int) (start, end time.Time, charted bool, err error) {
	normalized, _, ok := normalizeTimeframe(timeframe)
	if !ok {
		return time.Time{}, time.Time{}, false, fmt.Errorf("%w: unsupported chart timeframe %q", ErrBadRequest, timeframe)
	}
	if intervalSeconds >= 86400 {
		clock = clock.OfDays()
	}
	open, closing, charted := clock.Bar(normalized, value.Unix(), value.Unix()+int64(max(intervalSeconds, 1)))
	return time.Unix(open, 0).UTC(), time.Unix(closing, 0).UTC(), charted, nil
}
