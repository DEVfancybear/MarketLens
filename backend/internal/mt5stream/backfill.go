package mt5stream

import (
	"sort"
	"time"

	"github.com/gorilla/websocket"
	"github.com/rs/zerolog/log"
)

const (
	// tickBackfillLookback mirrors the closed-browser evaluator's replay window
	// (MT5_TICK_REPLAY_LOOKBACK_MS): a cold API refills what it can replay.
	tickBackfillLookback = time.Hour
	// defaultTickBackfillTimeout bounds how long a symbol's ticks stay hidden
	// while its backfill is outstanding (an older sidecar never answers).
	defaultTickBackfillTimeout = 10 * time.Second
)

// tickBackfillMessage is one chunk of the sidecar's answer to ticks.backfill.
type tickBackfillMessage struct {
	Type   string `json:"type"`
	ID     string `json:"id"`
	Symbol string `json:"symbol"`
	Ticks  []Tick `json:"ticks"`
	Done   bool   `json:"done"`
	Error  string `json:"error,omitempty"`
}

// requestTickBackfillLocked asks the sidecar for the MT5 ticks this API missed
// for alert symbols on this connection: since the last tick retained when the
// connection opened (reconnect), or the evaluator's replay window (cold start).
// Ticks the API never received (restart, reconnect) were lost before this, so
// a level touched and left inside the gap never fired.
//
// The caller holds writeMu.
func (s *Service) requestTickBackfillLocked(conn *websocket.Conn, symbols []string) {
	now := time.Now()
	type request struct {
		symbol string
		since  int64
	}
	requests := make([]request, 0, len(symbols))
	s.mu.Lock()
	if s.conn != conn {
		s.mu.Unlock()
		return
	}
	for _, symbol := range symbols {
		if _, done := s.backfilled[symbol]; done {
			continue
		}
		s.backfilled[symbol] = struct{}{}
		since := now.Add(-tickBackfillLookback).UnixMilli()
		// Not the current history's last tick: after a cold start a chart
		// may already stream live ticks, which would hide the whole gap.
		if last := s.backfillFrom[symbol]; last > since {
			since = last
		}
		s.backfillPending[symbol] = now.Add(s.backfillTimeout)
		requests = append(requests, request{symbol: symbol, since: since})
	}
	s.mu.Unlock()

	for _, req := range requests {
		err := conn.WriteJSON(map[string]any{
			"type":   "ticks.backfill",
			"id":     req.symbol,
			"symbol": req.symbol,
			"since":  req.since,
			"limit":  maxRetainedTicksPerSymbol,
		})
		if err != nil {
			s.mu.Lock()
			delete(s.backfillPending, req.symbol)
			delete(s.backfilled, req.symbol)
			s.mu.Unlock()
			log.Warn().Err(err).Str("symbol", req.symbol).Msg("request MT5 tick backfill")
		}
	}
}

// applyTickBackfill merges backfilled ticks into the retained history without
// touching the latest quote. A backfilled tick's ReceivedAt is its market time
// (capped at now): the evaluator replays ticks received after its cursor, so
// gap ticks newer than its last run are replayed in market order, while ticks
// older than an alert's creation stay out of that alert's window.
func (s *Service) applyTickBackfill(message tickBackfillMessage) {
	key := normalizeSymbol(message.ID)
	if key == "" {
		key = normalizeSymbol(message.Symbol)
	}
	if key == "" {
		return
	}
	now := time.Now().UTC().UnixMilli()

	s.mu.Lock()
	history := s.tickHistory[key]
	seen := make(map[[2]int64]struct{}, len(history))
	for _, tick := range history {
		seen[tickIdentity(tick)] = struct{}{}
	}
	merged := 0
	for _, tick := range message.Ticks {
		if tick.TimeMSC <= 0 || tick.Bid <= 0 {
			continue
		}
		tick.Symbol = key
		if tick.Source == "" {
			tick.Source = "mt5"
		}
		tick.Type = ""
		tick.ReceivedAt = min(tick.TimeMSC, now)
		identity := tickIdentity(tick)
		if _, dup := seen[identity]; dup {
			continue
		}
		seen[identity] = struct{}{}
		history = append(history, tick)
		merged++
	}
	if merged > 0 {
		sort.SliceStable(history, func(i, j int) bool {
			return tickCursorMS(history[i]) < tickCursorMS(history[j])
		})
		if len(history) > maxRetainedTicksPerSymbol {
			history = append([]Tick(nil), history[len(history)-maxRetainedTicksPerSymbol:]...)
		}
		s.tickHistory[key] = history
	}
	finished := message.Done || message.Error != ""
	if finished {
		delete(s.backfillPending, key)
	}
	onBackfill := s.cfg.OnTickBackfill
	s.mu.Unlock()

	if message.Error != "" {
		log.Warn().Str("symbol", key).Str("error", message.Error).Msg("MT5 tick backfill failed")
	}
	if merged > 0 {
		log.Info().Str("symbol", key).Int("ticks", merged).Msg("merged MT5 tick backfill")
	}
	if finished && onBackfill != nil {
		// Backfilled ticks are older than the watcher's cursor: ask the
		// evaluator to replay them now instead of at its next interval.
		onBackfill()
	}
}

// backfillPendingLocked reports whether a symbol's ticks are hidden while its
// backfill is outstanding. Serving live ticks first would advance the
// evaluator's cursor past the gap, and the gap ticks would never be replayed.
func (s *Service) backfillPendingLocked(symbol string, now time.Time) bool {
	deadline, ok := s.backfillPending[symbol]
	return ok && now.Before(deadline)
}

func lastTickTimeMSC(history []Tick) int64 {
	var last int64
	for _, tick := range history {
		if tick.TimeMSC > last {
			last = tick.TimeMSC
		}
	}
	return last
}

func tickIdentity(tick Tick) [2]int64 {
	// Bid to 1e-8: MT5 prices carry at most 8 digits.
	return [2]int64{tick.TimeMSC, int64(tick.Bid*1e8 + 0.5)}
}

func (s *Service) markReplaySymbols(symbols []string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, symbol := range normalizeSymbols(symbols) {
		s.replayStream[symbol] = struct{}{}
	}
}
