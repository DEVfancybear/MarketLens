package brokerfeed

import "github.com/marketlens/backend/internal/marketfeed"

// The candle cache merges every MT5 read of a series: the latest window, older
// pages, Go-to windows and the 5-bar refreshes of open charts. Its size says
// nothing about how deep the newest contiguous window goes. Serving
// `limitCandles(cache, 300)` after only the watchlist's 6-bar daily read
// answered 6 bars marked fresh and complete, so a chart painted a stub and
// filled in only after its older pages loaded (user report: "loads a little,
// the rest ~10 s later").
//
// The coverage rules are shared by every feed (marketfeed.LatestCoverage).

// recordLatestCoverage extends the series' latest coverage with a latest read
// that asked for `requested` bars (0 when unknown, e.g. a pushed preload).
// Callers hold no lock.
func (s *Service) recordLatestCoverage(symbol, timeframe string, requested int, candles []Candle) {
	read, ok := marketfeed.LatestReadCoverage(candles, requested)
	if !ok {
		return
	}
	key := historyKey(symbol, timeframe)
	s.mu.Lock()
	defer s.mu.Unlock()
	s.latestCoverage[key] = marketfeed.MergeLatestCoverage(s.latestCoverage[key], read)
}

// recordPushedCoverageLocked records a pushed latest window (no request, so its
// requested depth is unknown). Callers hold s.mu.
func (s *Service) recordPushedCoverageLocked(key string, normalized []Candle) {
	if read, ok := marketfeed.LatestReadCoverage(normalized, 0); ok {
		s.latestCoverage[key] = marketfeed.MergeLatestCoverage(s.latestCoverage[key], read)
	}
}

// cachedLatestWindow returns the newest `limit` cached bars inside the
// series' latest coverage, and whether they are the complete latest window.
func (s *Service) cachedLatestWindow(symbol, timeframe string, limit int) ([]Candle, bool) {
	key := historyKey(symbol, timeframe)
	s.mu.RLock()
	defer s.mu.RUnlock()
	return marketfeed.LatestWindow(s.history[key], s.latestCoverage[key], limit)
}
