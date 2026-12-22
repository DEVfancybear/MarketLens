package brokerfeed

import (
	"context"
	"errors"
	"strings"
	"sync"
	"time"

	"github.com/marketlens/backend/internal/marketfeed"
	"github.com/rs/zerolog/log"
)

// TradingView's daily, weekly and monthly bars of a US stock hold the regular
// session only (09:30-16:00 New York, 13:00 on early-close days), also on a
// chart with extended hours. The broker's D1 bars are UTC days that run through
// pre-market, post-market and the overnight session: AAPLm's bar of 2026-12-22
// opened at 342.23 the evening before, hours before the 09:30 open.
//
// These timeframes are therefore built from half hours, the longest bars that
// start at 09:30, so every reader (chart, Pine request.security, replay,
// Go to) sees the same bars. A finished session never changes: its bar is kept,
// and a later read needs only the newest half hours.

const (
	stockSourceTimeframe = "30m"
	// recentStockHalfHours covers the newest sessions, also over a long
	// weekend. The browser reads the same window for a stock's daily change
	// (sessionReferenceWindow), so the two share the cache.
	recentStockHalfHours = 240
)

// stockDaySeries is one stock's contiguous regular sessions up to the newest.
type stockDaySeries struct {
	// filling is held while older pages are read, one reader at a time.
	filling chan struct{}

	mu   sync.Mutex
	bars []Candle
	// settled: a latest window that starts at or before it continues the
	// series. Half hours up to here never change a kept bar again.
	settled int64
	// cursor: older sessions are in the half hours strictly before it.
	cursor int64
	// atStart: the series reaches the broker's first half hour.
	atStart bool
	// background is the running fill of older pages, nil when none runs.
	background *backgroundHistoryRefresh
}

// usStock mirrors the browser (dailySessionFor): stocks quoted in USD on MT5.
func usStock(item Symbol) bool {
	text := strings.ToLower(item.Path + " " + item.Description + " " + item.Name)
	isStock := strings.Contains(text, "stock") || strings.Contains(text, "shares") || strings.Contains(text, "equity")
	if !isStock || newYorkTradingDay(item) || strings.Contains(text, "crypto") {
		return false
	}
	return item.CurrencyProfit == "" || strings.EqualFold(item.CurrencyProfit, "USD")
}

// buildsStockBars reports whether `timeframe` of `symbol` is built from regular
// sessions.
func (s *Service) buildsStockBars(symbol, timeframe string) bool {
	if s.cfg.Feed != "mt5" || (timeframe != "1D" && timeframe != "1W" && timeframe != "1M") {
		return false
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	item, ok := catalogSymbolLocked(symbol, s.symbols)
	return ok && usStock(item)
}

// foldRegularSessions folds sorted half hours into one bar per session. The
// first session is dropped when older half hours exist and the window starts
// after its open: the window may have cut it.
func foldRegularSessions(source []Candle, olderExists bool) []Candle {
	out := make([]Candle, 0, len(source)/13+1)
	var session regularSession
	trading := false
	next := int64(0)
	for _, bar := range source {
		if bar.Time >= next {
			local := time.Unix(bar.Time, 0).In(newYorkLocation)
			session, trading = regularSessionOn(local.Year(), local.Month(), local.Day())
			next = time.Date(local.Year(), local.Month(), local.Day()+1, 0, 0, 0, 0, newYorkLocation).Unix()
		}
		if !trading || bar.Time < session.open || bar.Time >= session.close {
			continue
		}
		if len(out) == 0 && olderExists && source[0].Time > session.open {
			continue
		}
		if len(out) == 0 || out[len(out)-1].Time != session.day {
			out = append(out, Candle{
				Time: session.day, Open: bar.Open, High: bar.High, Low: bar.Low, Close: bar.Close, Volume: bar.Volume,
			})
			continue
		}
		last := &out[len(out)-1]
		last.High = max(last.High, bar.High)
		last.Low = min(last.Low, bar.Low)
		last.Close = bar.Close
		last.Volume += bar.Volume
	}
	return out
}

// stockPeriod is the time of the `timeframe` bar holding the session dated
// `day`: the broker's own bar times (weeks open on Sunday).
func stockPeriod(timeframe string, day int64) int64 {
	date := time.Unix(day, 0).UTC()
	switch timeframe {
	case "1W":
		return date.AddDate(0, 0, -int(date.Weekday())).Unix()
	case "1M":
		return time.Date(date.Year(), date.Month(), 1, 0, 0, 0, 0, time.UTC).Unix()
	default:
		return day
	}
}

// stockBars folds sessions into `timeframe` bars. Unless the sessions reach the
// start of history, a first week or month that may lack sessions is dropped.
func stockBars(days []Candle, timeframe string, atStart bool) []Candle {
	if timeframe == "1D" {
		return days
	}
	out := make([]Candle, 0, len(days)/5+1)
	for _, day := range days {
		period := stockPeriod(timeframe, day.Time)
		if len(out) == 0 || out[len(out)-1].Time != period {
			bar := day
			bar.Time = period
			out = append(out, bar)
			continue
		}
		last := &out[len(out)-1]
		last.High = max(last.High, day.High)
		last.Low = min(last.Low, day.Low)
		last.Close = day.Close
		last.Volume += day.Volume
	}
	if !atStart && len(out) > 0 && !startsPeriod(timeframe, days[0].Time) {
		out = out[1:]
	}
	return out
}

// startsPeriod reports whether no session precedes the one dated `day` in its
// week or month.
func startsPeriod(timeframe string, day int64) bool {
	open := time.Unix(stockPeriod(timeframe, day), 0).UTC()
	for date := open; date.Unix() < day; date = date.AddDate(0, 0, 1) {
		if _, ok := regularSessionOn(date.Year(), date.Month(), date.Day()); ok {
			return false
		}
	}
	return true
}

func (s *Service) stockSeries(symbol string) *stockDaySeries {
	s.mu.Lock()
	defer s.mu.Unlock()
	series := s.stockDays[symbol]
	if series == nil {
		series = &stockDaySeries{filling: make(chan struct{}, 1)}
		s.stockDays[symbol] = series
	}
	return series
}

// addLatest merges a contiguous window that ends at the newest half hour. It
// returns false, and changes nothing, when sessions between the kept ones and
// the window are unknown.
func (series *stockDaySeries) addLatest(window []Candle, atStart bool) bool {
	if len(window) == 0 {
		return false
	}
	series.mu.Lock()
	defer series.mu.Unlock()
	if window[0].Time > series.settled {
		return false
	}
	days := foldRegularSessions(window, !atStart)
	if len(days) > 0 {
		kept := series.bars
		for len(kept) > 0 && kept[len(kept)-1].Time >= days[0].Time {
			kept = kept[:len(kept)-1]
		}
		// A new slice: readers hold the old one.
		series.bars = append(append(make([]Candle, 0, len(kept)+len(days)), kept...), days...)
	}
	series.settle(window[len(window)-1].Time)
	return true
}

// restart replaces the series with a window that ends at the newest half hour.
func (series *stockDaySeries) restart(window []Candle, atStart bool) {
	if len(window) == 0 {
		return
	}
	series.mu.Lock()
	defer series.mu.Unlock()
	series.bars = foldRegularSessions(window, !atStart)
	series.atStart = atStart
	series.settled = 0
	series.cursor = window[len(window)-1].Time + 1
	if len(series.bars) > 0 {
		series.cursor = sessionOpen(series.bars[0].Time)
	}
	series.settle(window[len(window)-1].Time)
}

// settle records how far the kept bars are final. A session that has not
// closed yet changes until a half hour after its close was read.
func (series *stockDaySeries) settle(newest int64) {
	if session, ok := lastRegularSession(newest); ok && newest < session.close {
		newest = session.open
	}
	series.settled = max(series.settled, newest)
}

// addOlder puts the sessions of the page strictly before `cursor` in front.
func (series *stockDaySeries) addOlder(cursor int64, page []Candle, atStart bool) {
	series.mu.Lock()
	defer series.mu.Unlock()
	if series.cursor != cursor {
		return
	}
	days := foldRegularSessions(page, !atStart)
	if len(days) > 0 {
		series.bars = append(days, series.bars...)
		series.cursor = sessionOpen(days[0].Time)
	} else if len(page) > 0 {
		series.cursor = page[0].Time
	}
	series.atStart = atStart
}

func (series *stockDaySeries) read() (bars []Candle, cursor int64, atStart bool) {
	series.mu.Lock()
	defer series.mu.Unlock()
	return series.bars, series.cursor, series.atStart
}

// known reports whether any half hour was read.
func (series *stockDaySeries) known() bool {
	series.mu.Lock()
	defer series.mu.Unlock()
	return series.settled > 0
}

func sessionOpen(day int64) int64 {
	date := time.Unix(day, 0).UTC()
	session, _ := regularSessionOn(date.Year(), date.Month(), date.Day())
	return session.open
}

// refreshStockDays brings the series up to the newest half hour and returns the
// read that did. A series that is new, or was left for longer than the recent
// window, starts over from the largest window.
func (s *Service) refreshStockDays(ctx context.Context, symbol string, refresh bool) (*stockDaySeries, HistorySnapshot) {
	series := s.stockSeries(symbol)
	if bars, _, _ := series.read(); len(bars) == 0 {
		// Half hours read before (the warmer, a 30m chart) save the long read.
		if window, atStart, ok := s.coveredLatestWindow(symbol, stockSourceTimeframe); ok {
			series.restart(window, atStart)
		}
	}
	if bars, _, _ := series.read(); len(bars) > 0 {
		recent := s.History(ctx, symbol, stockSourceTimeframe, recentStockHalfHours, 0, refresh)
		if len(recent.Candles) == 0 || series.addLatest(marketfeed.NormalizeCandles(recent.Candles), false) {
			return series, recent
		}
	}
	whole := s.History(ctx, symbol, stockSourceTimeframe, marketfeed.MaxHistoryLimit, 0, true)
	window, atStart, ok := s.coveredLatestWindow(symbol, stockSourceTimeframe)
	if !ok {
		window, atStart = marketfeed.NormalizeCandles(whole.Candles), false
	}
	if !series.addLatest(window, atStart) {
		series.restart(window, atStart)
	}
	return series, whole
}

// coveredLatestWindow is every cached bar proved contiguous up to the newest
// read, and whether it reaches the start of the series.
func (s *Service) coveredLatestWindow(symbol, timeframe string) ([]Candle, bool, bool) {
	key := historyKey(symbol, timeframe)
	s.mu.RLock()
	defer s.mu.RUnlock()
	coverage := s.latestCoverage[key]
	if coverage == nil {
		return nil, false, false
	}
	window, _ := marketfeed.LatestWindow(s.history[key], coverage, len(s.history[key]))
	return window, coverage.AtStart, len(window) > 0
}

// fillStockDays reads older pages until `enough` or the start of history.
func (s *Service) fillStockDays(ctx context.Context, symbol string, enough func(days []Candle) bool) error {
	series := s.stockSeries(symbol)
	select {
	case series.filling <- struct{}{}:
		defer func() { <-series.filling }()
	case <-ctx.Done():
		return ctx.Err()
	}
	for {
		days, cursor, atStart := series.read()
		if atStart || cursor <= 0 || enough(days) {
			return nil
		}
		page := s.History(ctx, symbol, stockSourceTimeframe, marketfeed.MaxHistoryLimit, cursor, false)
		if err := ctx.Err(); err != nil {
			return err
		}
		if len(page.Candles) == 0 && page.LastError != "" {
			return errors.New(page.LastError)
		}
		first := len(page.Candles) == 0 || (page.HasMore != nil && !*page.HasMore)
		series.addOlder(cursor, marketfeed.NormalizeCandles(page.Candles), first)
	}
}

// fillStockDaysAsync runs fillStockDays in the background, once per stock.
func (s *Service) fillStockDaysAsync(symbol string, enough func(days []Candle) bool) {
	series := s.stockSeries(symbol)
	ctx, cancel := context.WithTimeout(context.Background(), defaultHistoryRequestTimeout)
	fill := &backgroundHistoryRefresh{cancel: cancel, done: make(chan struct{})}
	series.mu.Lock()
	if series.background != nil {
		series.mu.Unlock()
		cancel()
		return
	}
	series.background = fill
	series.mu.Unlock()
	go func() {
		defer cancel()
		defer func() {
			series.mu.Lock()
			series.background = nil
			series.mu.Unlock()
			close(fill.done)
		}()
		if err := s.fillStockDays(ctx, symbol, enough); err != nil {
			log.Debug().Err(err).Str("symbol", symbol).Str("feed", s.cfg.Feed).Msg("read older stock sessions")
		}
	}()
}

// stockFill is the running background fill of a stock's older sessions.
func (s *Service) stockFill(symbol string) *backgroundHistoryRefresh {
	series := s.stockSeries(symbol)
	series.mu.Lock()
	defer series.mu.Unlock()
	return series.background
}

func (s *Service) stockHistory(ctx context.Context, symbol, timeframe string, limit int, before int64, refresh bool) HistorySnapshot {
	enough := func(days []Candle) bool {
		return len(marketfeed.LimitCandles(stockBars(days, timeframe, false), limit, before)) >= limit
	}
	series, source := s.refreshStockDays(ctx, symbol, refresh)
	days, _, atStart := series.read()
	if before > 0 {
		var failed error
		if !atStart && !enough(days) {
			failed = s.fillStockDays(ctx, symbol, enough)
			days, _, atStart = series.read()
		}
		bars := stockBars(days, timeframe, atStart)
		page := marketfeed.LimitCandles(bars, limit, before)
		more := !atStart || (len(page) > 0 && page[0].Time > bars[0].Time)
		snapshot := s.historySnapshot(symbol, timeframe, page, "")
		if failed != nil {
			snapshot.LastError = failed.Error()
			return snapshot
		}
		snapshot.HasMore = &more
		return snapshot
	}
	snapshot := stockSnapshot(source, timeframe, days, atStart, limit)
	if !atStart && len(days) > 0 && !enough(days) {
		s.fillStockDaysAsync(symbol, enough)
		snapshot.RefreshPending = true
	}
	return snapshot
}

// stockSnapshot answers a latest window with the freshness of the half hours it
// was built from.
func stockSnapshot(source HistorySnapshot, timeframe string, days []Candle, atStart bool, limit int) HistorySnapshot {
	snapshot := source
	snapshot.Timeframe = timeframe
	snapshot.HasMore = nil
	snapshot.Candles = marketfeed.LimitCandles(stockBars(days, timeframe, atStart), limit, 0)
	barAt := func(seconds int64) int64 {
		session, ok := lastRegularSession(seconds)
		if seconds <= 0 || !ok {
			return 0
		}
		return stockPeriod(timeframe, session.day)
	}
	snapshot.LastBarTime = barAt(snapshot.LastBarTime)
	snapshot.MinimumFreshBarTime = barAt(snapshot.MinimumFreshBarTime)
	return snapshot
}

// stockCachedHistory answers from memory only.
func (s *Service) stockCachedHistory(symbol, timeframe string, limit int, before int64) HistorySnapshot {
	series := s.stockSeries(symbol)
	if window, atStart, ok := s.coveredLatestWindow(symbol, stockSourceTimeframe); ok && !series.addLatest(window, atStart) {
		series.restart(window, atStart)
	}
	days, _, atStart := series.read()
	source := s.CachedHistory(symbol, stockSourceTimeframe, recentStockHalfHours, 0)
	snapshot := stockSnapshot(source, timeframe, days, atStart, limit)
	if before > 0 {
		snapshot.Candles = marketfeed.LimitCandles(stockBars(days, timeframe, atStart), limit, before)
	}
	return snapshot
}

func (s *Service) stockHistoryAround(ctx context.Context, symbol, timeframe string, limit int, requestedTime int64) HistorySnapshot {
	target := stockPeriod(timeframe, requestedTime-requestedTime%marketfeed.TimeframeSeconds("1D"))
	series, source := s.refreshStockDays(ctx, symbol, false)
	failed := s.fillStockDays(ctx, symbol, func(days []Candle) bool {
		return len(marketfeed.LimitCandles(stockBars(days, timeframe, false), limit, target)) >= limit/2+1
	})
	days, _, atStart := series.read()
	candles, resolved := marketfeed.LimitCandlesAround(stockBars(days, timeframe, atStart), limit, target)
	snapshot := s.historySnapshot(symbol, timeframe, candles, "")
	snapshot.RequestedTime = requestedTime
	snapshot.ResolvedTime = resolved
	switch {
	case failed != nil:
		snapshot.LastError = failed.Error()
	case len(days) == 0:
		snapshot.LastError = source.LastError
	case resolved == 0:
		snapshot.LastError = s.cfg.Label + " returned no candle at or after the requested time"
	}
	return snapshot
}
