package binancestream

import (
	"context"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/marketlens/backend/internal/marketfeed"
)

const (
	// restFreshFor: a REST latest read is current for this long; after that a
	// series is served from memory only while its kline stream is live.
	restFreshFor = 3 * time.Second
	// barOpenGrace: right after a bar boundary the kline stream needs a moment
	// to deliver the new bar; the previous one still counts as current.
	barOpenGrace = 3 * time.Second
	// restReadTimeout bounds one shared (single-flight) REST read.
	restReadTimeout = 20 * time.Second
)

var appToInterval = map[string]string{
	"1m": "1m", "3m": "3m", "5m": "5m", "15m": "15m", "30m": "30m",
	"1H": "1h", "2H": "2h", "4H": "4h", "1D": "1d", "1W": "1w", "1M": "1M",
}

var intervalToApp = func() map[string]string {
	out := make(map[string]string, len(appToInterval))
	for app, interval := range appToInterval {
		out[interval] = app
	}
	return out
}()

func binanceInterval(timeframe string) (string, bool) {
	interval, ok := appToInterval[timeframe]
	return interval, ok
}

func appTimeframe(interval string) (string, bool) {
	timeframe, ok := intervalToApp[interval]
	return timeframe, ok
}

func seriesKey(symbol, timeframe string) string { return symbol + "|" + timeframe }

func splitSeriesKey(key string) (string, string) {
	symbol, timeframe, _ := strings.Cut(key, "|")
	return symbol, timeframe
}

// mondayEpoch is 1970-01-05 00:00 UTC: Binance weekly bars open on Monday.
const mondayEpoch = 4 * 86400

// barOpen is the open time (sec) of the bar containing t on Binance's UTC
// calendar.
func barOpen(timeframe string, t int64) int64 {
	switch timeframe {
	case "1W":
		return (t-mondayEpoch)/604800*604800 + mondayEpoch
	case "1M":
		at := time.Unix(t, 0).UTC()
		return time.Date(at.Year(), at.Month(), 1, 0, 0, 0, 0, time.UTC).Unix()
	}
	step := marketfeed.TimeframeSeconds(timeframe)
	if step <= 0 {
		return t
	}
	return t / step * step
}

// nextBarTime is the open of the bar after the one opened at barTime.
func nextBarTime(barTime int64, timeframe string) int64 {
	if timeframe == "1M" {
		at := time.Unix(barTime, 0).UTC()
		return time.Date(at.Year(), at.Month()+1, 1, 0, 0, 0, 0, time.UTC).Unix()
	}
	return barTime + marketfeed.TimeframeSeconds(timeframe)
}

// minimumCurrentBar is the oldest bar open that still counts as current.
func minimumCurrentBar(timeframe string, now time.Time) int64 {
	return barOpen(timeframe, now.Add(-barOpenGrace).Unix())
}

func (s *Service) errorSnapshot(symbol, timeframe, message string) marketfeed.HistorySnapshot {
	return marketfeed.HistorySnapshot{
		BridgeURL: s.cfg.RESTURL,
		Source:    s.market.Feed,
		Symbol:    symbol,
		Timeframe: timeframe,
		Candles:   []marketfeed.Candle{},
		UpdatedAt: time.Now().UTC(),
		LastError: message,
	}
}

func (s *Service) historySnapshot(symbol, timeframe string, candles []marketfeed.Candle) marketfeed.HistorySnapshot {
	if candles == nil {
		candles = []marketfeed.Candle{}
	}
	return marketfeed.HistorySnapshot{
		Connected: true,
		BridgeURL: s.cfg.RESTURL,
		Source:    s.market.Feed,
		Symbol:    symbol,
		Timeframe: timeframe,
		Candles:   candles,
		UpdatedAt: time.Now().UTC(),
	}
}

// withFreshness marks a latest window as proven current: its newest bar is
// at least `minimum` (the browser publishes only such windows).
func withFreshness(snapshot marketfeed.HistorySnapshot, minimum int64) marketfeed.HistorySnapshot {
	if len(snapshot.Candles) == 0 {
		return snapshot
	}
	known := true
	snapshot.FreshnessKnown = &known
	snapshot.LastBarTime = snapshot.Candles[len(snapshot.Candles)-1].Time
	snapshot.MinimumFreshBarTime = minimum
	return snapshot
}

// resolveSeries validates a request and marks the series as read (which keeps
// its kline stream subscribed).
func (s *Service) resolveSeries(symbol, timeframe string, touch bool) (string, string, string, error) {
	name := s.FeedSymbol(symbol)
	tf := marketfeed.NormalizeTimeframe(timeframe)
	interval, ok := binanceInterval(tf)
	if name == "" || !ok {
		return name, tf, "", fmt.Errorf("unsupported Binance symbol or timeframe: %q %q", symbol, timeframe)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.knownSymbolLocked(name) {
		return name, tf, "", fmt.Errorf("unknown Binance symbol %s", name)
	}
	if touch {
		key := seriesKey(name, tf)
		entry := s.series[key]
		if entry == nil {
			entry = &series{pages: make(marketfeed.PageCoverages)}
			s.series[key] = entry
		}
		entry.wantedAt = time.Now()
	}
	return name, tf, interval, nil
}

// History serves GET /binance/history: the latest window (before = 0) or an
// older page strictly before `before` (unix seconds).
func (s *Service) History(ctx context.Context, symbol, timeframe string, limit int, before int64, refresh bool) marketfeed.HistorySnapshot {
	limit = marketfeed.ClampLimit(limit)
	name, tf, interval, err := s.resolveSeries(symbol, timeframe, true)
	if err != nil {
		return s.errorSnapshot(name, tf, err.Error())
	}
	if before > 0 {
		return s.olderPage(ctx, name, tf, interval, limit, before)
	}
	return s.latest(ctx, name, tf, interval, limit, refresh)
}

func (s *Service) latest(ctx context.Context, name, tf, interval string, limit int, refresh bool) marketfeed.HistorySnapshot {
	key := seriesKey(name, tf)
	now := time.Now()
	minimum := minimumCurrentBar(tf, now)

	s.mu.RLock()
	var window []marketfeed.Candle
	complete, current := false, false
	if entry := s.series[key]; entry != nil {
		window, complete = marketfeed.LatestWindow(entry.candles, entry.latest, limit)
		current = entry.live || (!refresh && now.Sub(entry.fetchedAt) < restFreshFor)
	}
	s.mu.RUnlock()
	// The kline stream keeps the cache's newest bar current: serve memory.
	if complete && current && len(window) > 0 && window[len(window)-1].Time >= minimum {
		return withFreshness(s.historySnapshot(name, tf, window), minimum)
	}

	candles, err := s.shared(ctx, "latest|"+key+"|"+strconv.Itoa(limit), func(readCtx context.Context) ([]marketfeed.Candle, error) {
		return s.rest.klines(readCtx, name, interval, limit, 0, 0)
	})
	if err != nil {
		if len(window) > 0 {
			snapshot := s.historySnapshot(name, tf, window)
			snapshot.Stale = true
			snapshot.LastError = err.Error()
			return snapshot
		}
		return s.errorSnapshot(name, tf, err.Error())
	}

	s.mu.Lock()
	if entry := s.series[key]; entry != nil {
		entry.candles = marketfeed.MergeCandles(entry.candles, candles)
		if read, ok := marketfeed.LatestReadCoverage(candles, limit); ok {
			entry.latest = marketfeed.MergeLatestCoverage(entry.latest, read)
		}
		entry.fetchedAt = time.Now()
	}
	s.mu.Unlock()
	// Subscribe the kline stream so the next reads are memory reads.
	s.requestSync()

	window = marketfeed.LimitCandles(candles, limit, 0)
	if len(window) == 0 {
		return s.errorSnapshot(name, tf, s.market.Label+" returned no candles for "+name+" "+tf)
	}
	// A REST read is Binance's own latest state: it is current by definition,
	// even when a halted pair has no bar for the current period.
	return withFreshness(s.historySnapshot(name, tf, window), window[len(window)-1].Time)
}

func (s *Service) olderPage(ctx context.Context, name, tf, interval string, limit int, before int64) marketfeed.HistorySnapshot {
	key := seriesKey(name, tf)
	s.mu.RLock()
	if entry := s.series[key]; entry != nil {
		if coverage, ok := entry.pages.Lookup(before, limit); ok {
			page, hasMore := marketfeed.PageFromCache(entry.candles, coverage, limit)
			s.mu.RUnlock()
			snapshot := s.historySnapshot(name, tf, page)
			snapshot.HasMore = hasMore
			return snapshot
		}
		if page, ok := marketfeed.PageFromLatest(entry.candles, entry.latest, before, limit); ok {
			s.mu.RUnlock()
			more := true
			snapshot := s.historySnapshot(name, tf, page)
			snapshot.HasMore = &more
			return snapshot
		}
	}
	s.mu.RUnlock()

	candles, err := s.shared(ctx, "page|"+key+"|"+strconv.FormatInt(before, 10)+"|"+strconv.Itoa(limit), func(readCtx context.Context) ([]marketfeed.Candle, error) {
		return s.rest.klines(readCtx, name, interval, limit, 0, before*1000-1)
	})
	if err != nil {
		return s.errorSnapshot(name, tf, err.Error())
	}
	page := marketfeed.LimitCandles(candles, limit, before)
	// Fewer bars than asked: the page reached the pair's first bar.
	hasMore := len(page) >= limit
	s.mu.Lock()
	if entry := s.series[key]; entry != nil {
		entry.candles = marketfeed.MergeCandles(entry.candles, page)
		entry.pages.Record(before, limit, page, &hasMore)
		entry.latest = marketfeed.ExtendLatestCoverage(entry.latest, before, page)
	}
	s.mu.Unlock()
	snapshot := s.historySnapshot(name, tf, page)
	snapshot.HasMore = &hasMore
	return snapshot
}

// CachedHistory is the cache-only read Replay uses first.
func (s *Service) CachedHistory(symbol, timeframe string, limit int, before int64) marketfeed.HistorySnapshot {
	name, tf, _, err := s.resolveSeries(symbol, timeframe, false)
	if err != nil {
		return s.errorSnapshot(name, tf, err.Error())
	}
	key := seriesKey(name, tf)
	s.mu.RLock()
	var candles []marketfeed.Candle
	live := false
	if entry := s.series[key]; entry != nil {
		candles = marketfeed.LimitCandles(entry.candles, marketfeed.ClampLimit(limit), before)
		live = entry.live
	}
	s.mu.RUnlock()
	snapshot := s.historySnapshot(name, tf, candles)
	if before <= 0 && live {
		snapshot = withFreshness(snapshot, minimumCurrentBar(tf, time.Now()))
	}
	return snapshot
}

// HistoryAround serves Go-to: a window centred on the first bar at or after
// requestedTime (unix seconds).
func (s *Service) HistoryAround(ctx context.Context, symbol, timeframe string, limit int, requestedTime int64) marketfeed.HistorySnapshot {
	limit = marketfeed.ClampLimit(limit)
	name, tf, interval, err := s.resolveSeries(symbol, timeframe, true)
	if err != nil {
		snapshot := s.errorSnapshot(name, tf, err.Error())
		snapshot.RequestedTime = requestedTime
		return snapshot
	}
	if requestedTime <= 0 {
		snapshot := s.errorSnapshot(name, tf, "a time is required")
		snapshot.RequestedTime = requestedTime
		return snapshot
	}
	key := seriesKey(name, tf)
	candles, err := s.shared(ctx, "around|"+key+"|"+strconv.FormatInt(requestedTime, 10)+"|"+strconv.Itoa(limit), func(readCtx context.Context) ([]marketfeed.Candle, error) {
		left, err := s.rest.klines(readCtx, name, interval, limit/2, 0, requestedTime*1000-1)
		if err != nil {
			return nil, err
		}
		right, err := s.rest.klines(readCtx, name, interval, limit-len(left), requestedTime*1000, 0)
		if err != nil {
			return nil, err
		}
		return marketfeed.MergeCandles(left, right), nil
	})
	if err != nil {
		snapshot := s.errorSnapshot(name, tf, err.Error())
		snapshot.RequestedTime = requestedTime
		return snapshot
	}
	window, resolved := marketfeed.LimitCandlesAround(candles, limit, requestedTime)
	s.mu.Lock()
	if entry := s.series[key]; entry != nil {
		entry.candles = marketfeed.MergeCandles(entry.candles, window)
	}
	s.mu.Unlock()
	snapshot := s.historySnapshot(name, tf, window)
	snapshot.RequestedTime = requestedTime
	snapshot.ResolvedTime = resolved
	if resolved == 0 {
		snapshot.LastError = s.market.Label + " has no " + name + " " + tf + " candle at or after the selected time"
	}
	return snapshot
}

// shared runs one REST read per key at a time; concurrent callers (several
// users opening the same chart) wait for the same result. The read gets its
// own deadline so one caller giving up does not fail the others.
func (s *Service) shared(ctx context.Context, key string, read func(context.Context) ([]marketfeed.Candle, error)) ([]marketfeed.Candle, error) {
	s.flightsMu.Lock()
	current := s.flights[key]
	if current == nil {
		current = &flight{done: make(chan struct{})}
		s.flights[key] = current
		go func() {
			readCtx, cancel := context.WithTimeout(context.Background(), restReadTimeout)
			defer cancel()
			current.candles, current.err = read(readCtx)
			s.flightsMu.Lock()
			delete(s.flights, key)
			s.flightsMu.Unlock()
			close(current.done)
		}()
	}
	s.flightsMu.Unlock()

	select {
	case <-current.done:
		return current.candles, current.err
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}
