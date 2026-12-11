package mt5stream

// The candle cache merges every MT5 read of a series: the latest window, older
// pages, Go-to windows and the 5-bar refreshes of open charts. Its size says
// nothing about how deep the newest contiguous window goes. Serving
// `limitCandles(cache, 300)` after only the watchlist's 6-bar daily read
// answered 6 bars marked fresh and complete, so a chart painted a stub and
// filled in only after its older pages loaded (user report: "loads a little,
// the rest ~10 s later").
//
// latestWindowCoverage records the range one or more overlapping latest reads
// proved contiguous up to the newest bar. MT5 returns contiguous bars for a
// latest read (copy_rates_from_pos), so a new read that overlaps the recorded
// range extends it; one that does not (the API missed bars while the bridge
// was down) replaces it.
type latestWindowCoverage struct {
	FirstTime int64
	LastTime  int64
	// AtStart: a latest read returned fewer bars than asked, so the range
	// starts at the first bar MT5 holds for the series.
	AtStart bool
}

// recordLatestCoverage extends the series' latest coverage with a latest read
// that asked for `requested` bars (0 when unknown, e.g. a pushed preload).
// Callers hold no lock.
func (s *Service) recordLatestCoverage(symbol, timeframe string, requested int, candles []Candle) {
	normalized := normalizeCandles(candles)
	if len(normalized) == 0 {
		return
	}
	read := latestWindowCoverage{
		FirstTime: normalized[0].Time,
		LastTime:  normalized[len(normalized)-1].Time,
		AtStart:   requested > 0 && len(normalized) < requested,
	}
	key := historyKey(symbol, timeframe)
	s.mu.Lock()
	defer s.mu.Unlock()
	s.latestCoverage[key] = mergeLatestCoverage(s.latestCoverage[key], read)
}

// recordPushedCoverageLocked records a pushed latest window (no request, so its
// requested depth is unknown). Callers hold s.mu.
func (s *Service) recordPushedCoverageLocked(key string, normalized []Candle) {
	if len(normalized) == 0 {
		return
	}
	s.latestCoverage[key] = mergeLatestCoverage(s.latestCoverage[key], latestWindowCoverage{
		FirstTime: normalized[0].Time,
		LastTime:  normalized[len(normalized)-1].Time,
	})
}

func mergeLatestCoverage(existing *latestWindowCoverage, read latestWindowCoverage) *latestWindowCoverage {
	if existing == nil || read.FirstTime > existing.LastTime || read.LastTime < existing.FirstTime {
		// First read, or no overlap: bars between the two ranges are unknown.
		merged := read
		return &merged
	}
	merged := *existing
	if read.FirstTime < merged.FirstTime {
		merged.FirstTime = read.FirstTime
	}
	if read.LastTime > merged.LastTime {
		merged.LastTime = read.LastTime
	}
	if read.AtStart && read.FirstTime <= merged.FirstTime {
		merged.AtStart = true
	}
	return &merged
}

// cachedLatestWindow returns the newest `limit` cached bars inside the
// series' latest coverage, and whether they are the complete latest window:
// at least `limit` bars, or every bar since the start of the series.
func (s *Service) cachedLatestWindow(symbol, timeframe string, limit int) ([]Candle, bool) {
	key := historyKey(symbol, timeframe)
	s.mu.RLock()
	defer s.mu.RUnlock()
	coverage := s.latestCoverage[key]
	if coverage == nil {
		return limitCandles(s.history[key], limit, 0), false
	}
	window := make([]Candle, 0, limit)
	for _, candle := range normalizeCandles(s.history[key]) {
		if candle.Time >= coverage.FirstTime && candle.Time <= coverage.LastTime {
			window = append(window, candle)
		}
	}
	complete := len(window) >= limit || coverage.AtStart
	if len(window) > limit {
		window = window[len(window)-limit:]
	}
	return window, complete
}
