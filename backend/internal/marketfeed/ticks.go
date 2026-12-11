package marketfeed

import "sort"

// MaxRetainedTicksPerSymbol bounds the in-memory tick history each feed keeps
// for the alert watcher and the closed-browser evaluator (TicksSince). Every
// in-between price is kept, never one tick per poll interval: a wick that
// crossed an alert line must be replayed.
const MaxRetainedTicksPerSymbol = 16384

// TickCursorMS is the cursor TicksSince compares with `since`: when the API
// received the tick, else its market time.
func TickCursorMS(tick Tick) int64 {
	if tick.ReceivedAt > 0 {
		return tick.ReceivedAt
	}
	if tick.TimeMSC > 0 {
		return tick.TimeMSC
	}
	return tick.Timestamp * 1000
}

// TickMarketMS is the tick's market time in milliseconds.
func TickMarketMS(tick Tick) int64 {
	if tick.TimeMSC > 0 {
		return tick.TimeMSC
	}
	return tick.Timestamp * 1000
}

// RetainTick appends a tick to a symbol's history and keeps the newest
// MaxRetainedTicksPerSymbol.
func RetainTick(history []Tick, tick Tick) []Tick {
	history = append(history, tick)
	if len(history) > MaxRetainedTicksPerSymbol {
		history = append([]Tick(nil), history[len(history)-MaxRetainedTicksPerSymbol:]...)
	}
	return history
}

// TicksAfter returns the ticks of `history` whose cursor is after sinceMS.
func TicksAfter(history []Tick, sinceMS int64) []Tick {
	out := make([]Tick, 0)
	for _, tick := range history {
		if TickCursorMS(tick) > sinceMS {
			out = append(out, tick)
		}
	}
	return out
}

// SortTicksByCursor orders ticks for replay (cursor, then symbol).
func SortTicksByCursor(ticks []Tick) {
	sort.Slice(ticks, func(i, j int) bool {
		left, right := TickCursorMS(ticks[i]), TickCursorMS(ticks[j])
		if left == right {
			return ticks[i].Symbol < ticks[j].Symbol
		}
		return left < right
	})
}

// MergeBackfill merges ticks a feed missed (API restart, reconnect) into a
// symbol's retained history without touching its latest quote. A backfilled
// tick's ReceivedAt is its market time (capped at now): the evaluator replays
// ticks received after its cursor, so gap ticks newer than its last run are
// replayed in market order, while ticks older than an alert stay out of it.
// Returns the new history and how many ticks were added.
func MergeBackfill(history []Tick, incoming []Tick, symbol, source string, nowMS int64) ([]Tick, int) {
	seen := make(map[[2]int64]struct{}, len(history))
	for _, tick := range history {
		seen[tickIdentity(tick)] = struct{}{}
	}
	merged := 0
	for _, tick := range incoming {
		if tick.TimeMSC <= 0 || tick.Bid <= 0 {
			continue
		}
		tick.Symbol = symbol
		if tick.Source == "" {
			tick.Source = source
		}
		tick.Type = ""
		tick.ReceivedAt = min(tick.TimeMSC, nowMS)
		identity := tickIdentity(tick)
		if _, dup := seen[identity]; dup {
			continue
		}
		seen[identity] = struct{}{}
		history = append(history, tick)
		merged++
	}
	if merged == 0 {
		return history, 0
	}
	sort.SliceStable(history, func(i, j int) bool {
		return TickCursorMS(history[i]) < TickCursorMS(history[j])
	})
	if len(history) > MaxRetainedTicksPerSymbol {
		history = append([]Tick(nil), history[len(history)-MaxRetainedTicksPerSymbol:]...)
	}
	return history, merged
}

// LastTickTimeMSC is the newest market time in a history (where a gap starts).
func LastTickTimeMSC(history []Tick) int64 {
	var last int64
	for _, tick := range history {
		if tick.TimeMSC > last {
			last = tick.TimeMSC
		}
	}
	return last
}

func tickIdentity(tick Tick) [2]int64 {
	// Price to 1e-8: feed prices carry at most 8 digits.
	return [2]int64{tick.TimeMSC, int64(tick.Bid*1e8 + 0.5)}
}
