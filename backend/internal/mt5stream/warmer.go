package mt5stream

import (
	"context"
	"sort"
	"time"

	"github.com/rs/zerolog/log"
)

// MT5 builds every timeframe from M1 history, which a terminal downloads on
// the first read of a symbol and then keeps on disk. That first read is slow
// and grows with depth: a cold 1M window of 60 bars took ~8 s on the single
// MT5 history slot, while the same read once warm took 0 ms, and so did 1W,
// 1D and 4H of that symbol. The warmer reads 1M in small steps, only while the
// history slot is idle, so users rarely meet a cold symbol.
const (
	// warmMonthlyStep bounds one warm read (each step blocked the slot for at
	// most ~4 s in local measurements, a user request waits at most that long).
	warmMonthlyStep = 24
	// warmMonthlyMaxBars is how deep a symbol is warmed (20 years of M1).
	warmMonthlyMaxBars = 240
	// warmIdleGrace is how long after a user read reached MT5 a warm read may
	// start. It keeps the warmer out of bursts (older pages while scrolling)
	// and stays below the 3 s latest-bars refresh of 1m charts, which would
	// otherwise starve it.
	warmIdleGrace = 2 * time.Second
	warmIdlePoll  = 250 * time.Millisecond
	// warmShortReadConfirmations bounds how often a short read is repeated
	// while MT5 may still be downloading older bars.
	warmShortReadConfirmations = 2
	// warmRetryAfter is when a symbol whose warm read failed is tried again.
	warmRetryAfter = time.Hour
	// warmPassInterval re-reads the symbol sources after a full pass.
	warmPassInterval = 15 * time.Minute
	// maxOpenedSymbols bounds the symbols remembered from user reads.
	maxOpenedSymbols = 512
)

// WarmSymbolSource lists symbols users follow (for example every saved
// watchlist). They are warmed first.
type WarmSymbolSource func(ctx context.Context) ([]string, error)

type historyWarmState struct {
	warmed map[string]struct{}
	failed map[string]time.Time
}

type openedSymbol struct {
	symbol string
	at     time.Time
}

// StartHistoryWarmer warms MT5 history in the background until ctx ends:
// followed symbols first, then symbols users opened, then the rest of the
// catalog. Each symbol is warmed once per process; a restart re-reads them,
// which costs almost nothing once the terminal holds their history.
func (s *Service) StartHistoryWarmer(ctx context.Context, source WarmSymbolSource) {
	if !s.cfg.Enabled {
		return
	}
	go s.runHistoryWarmer(ctx, source, warmPassInterval)
}

func (s *Service) runHistoryWarmer(ctx context.Context, source WarmSymbolSource, passInterval time.Duration) {
	state := historyWarmState{warmed: map[string]struct{}{}, failed: map[string]time.Time{}}
	for {
		warmedThisPass := 0
		for _, symbol := range s.warmCandidates(ctx, source, state) {
			if ctx.Err() != nil {
				return
			}
			ok := s.warmSymbol(ctx, symbol)
			if ctx.Err() != nil {
				return
			}
			if ok {
				state.warmed[symbol] = struct{}{}
				delete(state.failed, symbol)
				warmedThisPass++
			} else {
				state.failed[symbol] = time.Now()
			}
		}
		if warmedThisPass > 0 {
			log.Info().Int("symbols", warmedThisPass).Int("total", len(state.warmed)).
				Msg("warmed MT5 history")
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(passInterval):
		}
	}
}

// warmCandidates orders catalog symbols that still need warming: followed
// symbols, then opened symbols (newest first), then the rest of the catalog.
// Symbols outside the catalog (another broker's names) are skipped.
func (s *Service) warmCandidates(
	ctx context.Context,
	source WarmSymbolSource,
	state historyWarmState,
) []string {
	var followed []string
	if source != nil {
		listed, err := source(ctx)
		if err != nil {
			log.Warn().Err(err).Msg("list symbols to warm MT5 history")
		}
		followed = listed
	}

	s.mu.RLock()
	catalog := append([]Symbol(nil), s.symbols...)
	opened := make([]openedSymbol, 0, len(s.openedSymbols))
	for symbol, at := range s.openedSymbols {
		opened = append(opened, openedSymbol{symbol: symbol, at: at})
	}
	s.mu.RUnlock()
	if len(catalog) == 0 {
		return nil
	}
	sort.Slice(opened, func(i, j int) bool { return opened[i].at.After(opened[j].at) })

	inCatalog := make(map[string]struct{}, len(catalog))
	for _, item := range catalog {
		inCatalog[normalizeSymbol(item.Name)] = struct{}{}
	}
	seen := map[string]struct{}{}
	out := []string{}
	add := func(raw string) {
		symbol := resolveCatalogSymbolLocked(raw, catalog)
		if _, ok := inCatalog[symbol]; !ok {
			return
		}
		if _, ok := seen[symbol]; ok {
			return
		}
		seen[symbol] = struct{}{}
		if _, ok := state.warmed[symbol]; ok {
			return
		}
		if at, ok := state.failed[symbol]; ok && time.Since(at) < warmRetryAfter {
			return
		}
		out = append(out, symbol)
	}
	for _, symbol := range followed {
		add(symbol)
	}
	for _, item := range opened {
		add(item.symbol)
	}
	for _, item := range catalog {
		add(item.Name)
	}
	return out
}

// warmSymbol reads the symbol's monthly history deeper and deeper until MT5
// has no older bars or the depth limit is reached. It reports false when a
// read failed (bridge down, unknown symbol, timeout).
func (s *Service) warmSymbol(ctx context.Context, symbol string) bool {
	previous := -1
	confirmations := 0
	for limit := warmMonthlyStep; limit <= warmMonthlyMaxBars; {
		if !s.waitHistoryIdle(ctx) {
			return false
		}
		msg, err := s.requestHistory(ctx, symbol, "1M", limit, 0, 0, false)
		if err != nil || msg.Error != "" {
			if ctx.Err() == nil {
				reason := msg.Error
				if err != nil {
					reason = err.Error()
				}
				log.Debug().Str("symbol", symbol).Int("limit", limit).Str("error", reason).
					Msg("warm MT5 history")
			}
			return false
		}
		got := len(msg.Candles)
		if got >= limit {
			previous, confirmations = got, 0
			limit += warmMonthlyStep
			continue
		}
		// Fewer bars than asked: the start of history, or MT5 still downloading.
		// The same depth read again without growth means the start.
		if got == previous || confirmations >= warmShortReadConfirmations {
			return true
		}
		previous = got
		confirmations++
	}
	return true
}

// waitHistoryIdle blocks until no history read runs or waits, no background
// fill is pending and no user read reached MT5 for warmIdleGrace. It returns
// false when ctx ends.
func (s *Service) waitHistoryIdle(ctx context.Context) bool {
	for {
		s.mu.RLock()
		idle := s.connected &&
			len(s.historySlots) == 0 &&
			len(s.historyFlights) == 0 &&
			len(s.backgroundRefresh) == 0 &&
			time.Since(s.lastUserHistoryAt) >= warmIdleGrace
		s.mu.RUnlock()
		if idle {
			return true
		}
		select {
		case <-ctx.Done():
			return false
		case <-time.After(warmIdlePoll):
		}
	}
}

// noteHistoryOpened remembers a symbol a user read, so the warmer reaches it
// before the rest of the catalog.
func (s *Service) noteHistoryOpened(symbol string) {
	if symbol == "" {
		return
	}
	now := time.Now()
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, ok := s.openedSymbols[symbol]; !ok && len(s.openedSymbols) >= maxOpenedSymbols {
		oldest, oldestAt := "", now
		for name, at := range s.openedSymbols {
			if at.Before(oldestAt) {
				oldest, oldestAt = name, at
			}
		}
		delete(s.openedSymbols, oldest)
	}
	s.openedSymbols[symbol] = now
}

// noteUserHistoryRequest records that a user read is about to reach MT5; warm
// reads wait warmIdleGrace after it.
func (s *Service) noteUserHistoryRequest() {
	s.mu.Lock()
	s.lastUserHistoryAt = time.Now()
	s.mu.Unlock()
}
