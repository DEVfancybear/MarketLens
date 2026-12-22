package brokerfeed

import (
	"context"
	"strings"

	"github.com/marketlens/backend/internal/marketfeed"
)

// TradingView builds 2H and 4H bars of forex, metals, indices and
// commodities from the trading day that opens at 17:00 America/New_York, not
// from UTC midnight like MT5 does. Measured 2026-12-21 on FX:USDJPY 4H: bars
// open 22:00, 02:00, 06:00, 10:00, 14:00 and 18:00 UTC in winter (one hour
// earlier in summer) and the Sunday reopen bar opens at 22:00 UTC. US stocks
// with extended hours count from 20:00 New York (NASDAQ:AAPL, "24 hours",
// 2026-12-22), so no bar crosses the start of pre-market or the night. The feed
// keeps serving its own H1 bars; these timeframes are built from them so every
// reader (chart, Pine request.security, replay) sees the same bars.
//
// FXCM's own weeks open on Saturday evening and hold the prices it quotes while
// the market is closed (weekend.go), which moved a week's open by up to 12 pips
// from TradingView's. They are built from its days, without those.

// sessionBars builds one timeframe of one symbol.
type sessionBars struct {
	timeframe string
	// source is the timeframe they are built from, perBar how many of its bars
	// the feed may send for one.
	source string
	perBar int
	clock  marketfeed.BarClock
}

// openAt is the open time of the bar holding `seconds`.
func (bars sessionBars) openAt(seconds int64) int64 {
	open, _, _ := bars.clock.Bar(bars.timeframe, seconds, seconds+1)
	return open
}

// BarClock is the rule the bars of `symbol` follow. A symbol outside the
// catalog keeps the feed's own bars.
func (s *Service) BarClock(symbol string) marketfeed.BarClock {
	s.mu.RLock()
	item, found := catalogSymbolLocked(symbol, s.symbols)
	s.mu.RUnlock()
	switch {
	case s.cfg.Feed != "mt5" && found && newYorkTradingDay(item):
		return marketfeed.BarClockNewYorkWeekdays
	case s.cfg.Feed != "mt5":
		return marketfeed.BarClockNewYork
	case found && usStock(item):
		return marketfeed.BarClockUSStock
	case found && newYorkTradingDay(item):
		return marketfeed.BarClockBrokerNewYork
	default:
		return marketfeed.BarClockBroker
	}
}

// sessionBarsOf reports how `timeframe` of `symbol` is built when its bars are
// counted from the New York trading day.
func (s *Service) sessionBarsOf(symbol, timeframe string) (sessionBars, bool) {
	weeks := timeframe == "1W" && s.cfg.Feed != "mt5"
	if timeframe != "2H" && timeframe != "4H" && !weeks {
		return sessionBars{}, false
	}
	s.mu.RLock()
	item, found := catalogSymbolLocked(symbol, s.symbols)
	s.mu.RUnlock()
	if !found {
		return sessionBars{}, false
	}
	clock := marketfeed.BarClockBrokerNewYork
	if s.cfg.Feed == "mt5" && usStock(item) {
		clock = marketfeed.BarClockUSStock
	} else if !newYorkTradingDay(item) {
		return sessionBars{}, false
	}
	if weeks {
		// Five days, and the one FXCM may send for Saturday.
		return sessionBars{timeframe: timeframe, source: "1D", perBar: 6, clock: marketfeed.BarClockNewYorkWeekdays}, true
	}
	return sessionBars{
		timeframe: timeframe, source: "1H", perBar: int(marketfeed.TimeframeSeconds(timeframe) / 3600), clock: clock,
	}, true
}

func catalogSymbolLocked(symbol string, catalog []Symbol) (Symbol, bool) {
	resolved := resolveCatalogSymbolLocked(symbol, catalog)
	for _, item := range catalog {
		if marketfeed.NormalizeSymbol(item.Name) == resolved {
			return item, true
		}
	}
	return Symbol{}, false
}

// newYorkTradingDay mirrors the browser's asset class inference
// (services/market-data/symbols.ts): metals, indices, commodities and currency
// pairs trade on the New York day; crypto and stocks do not.
func newYorkTradingDay(item Symbol) bool {
	text := strings.ToLower(item.Path + " " + item.Description + " " + item.Name)
	base := ""
	if name := strings.ToUpper(item.Name); len(name) >= 6 {
		base = name[:3]
	}
	switch {
	case base == "XAU" || base == "XAG" || base == "XPT" || base == "XPD" || strings.Contains(text, "metal"):
		return true
	case strings.Contains(text, "crypto") || base == "BTC" || base == "ETH":
		return false
	case strings.Contains(text, "index") || strings.Contains(text, "indice"):
		return true
	case strings.Contains(text, "stock") || strings.Contains(text, "shares") || strings.Contains(text, "equity"):
		return false
	default:
		return true
	}
}

// aggregate folds sorted source bars into session-aligned bars.
// The first bar is dropped when its source bars do not start at its open and
// older source bars exist, because the source window may have cut it.
func (bars sessionBars) aggregate(source []Candle, olderExists bool) []Candle {
	out := make([]Candle, 0, len(source)/bars.perBar+1)
	firstSource := int64(0)
	for _, bar := range source {
		open := bars.openAt(bar.Time)
		if len(out) > 0 && out[len(out)-1].Time == open {
			last := &out[len(out)-1]
			last.High = max(last.High, bar.High)
			last.Low = min(last.Low, bar.Low)
			last.Close = bar.Close
			last.Volume += bar.Volume
			continue
		}
		if len(out) == 0 {
			firstSource = bar.Time
		}
		out = append(out, Candle{
			Time: open, Open: bar.Open, High: bar.High, Low: bar.Low, Close: bar.Close, Volume: bar.Volume,
		})
	}
	if olderExists && len(out) > 0 && firstSource != out[0].Time {
		out = out[1:]
	}
	return out
}

// sourceLimit is how many source bars cover `limit` session bars plus the one
// that may be cut at the left edge.
func (bars sessionBars) sourceLimit(limit int) int {
	return marketfeed.ClampLimit((limit + 1) * bars.perBar)
}

func (bars sessionBars) snapshot(source HistorySnapshot, limit int, before int64) HistorySnapshot {
	// A window far shorter than requested already reaches the oldest bar; a few
	// bars are missing where the feed quoted over a weekend (openMarketCandles).
	olderExists := len(source.Candles) >= bars.sourceLimit(limit)/2
	if source.HasMore != nil {
		olderExists = *source.HasMore
	} else if source.RefreshPending {
		// A cold first-paint seed is short only because the rest is loading.
		olderExists = true
	}
	snapshot := source
	snapshot.Timeframe = bars.timeframe
	snapshot.Candles = marketfeed.LimitCandles(bars.aggregate(marketfeed.NormalizeCandles(source.Candles), olderExists), limit, before)
	if snapshot.LastBarTime > 0 {
		snapshot.LastBarTime = bars.openAt(snapshot.LastBarTime)
	}
	if snapshot.MinimumFreshBarTime > 0 {
		snapshot.MinimumFreshBarTime = bars.openAt(snapshot.MinimumFreshBarTime)
	}
	if snapshot.ResolvedTime > 0 {
		snapshot.ResolvedTime = bars.openAt(snapshot.ResolvedTime)
	}
	return snapshot
}

func (s *Service) sessionHistory(ctx context.Context, symbol string, bars sessionBars, limit int, before int64, refresh bool) HistorySnapshot {
	source := s.History(ctx, symbol, bars.source, bars.sourceLimit(limit), before, refresh)
	return bars.snapshot(source, limit, before)
}

func (s *Service) sessionCachedHistory(symbol string, bars sessionBars, limit int, before int64) HistorySnapshot {
	source := s.CachedHistory(symbol, bars.source, bars.sourceLimit(limit), before)
	return bars.snapshot(source, limit, before)
}

func (s *Service) sessionHistoryAround(ctx context.Context, symbol string, bars sessionBars, limit int, requestedTime int64) HistorySnapshot {
	// Two spare bars: the centred pick below leaves out both edge bars, which
	// the source window may have cut.
	source := s.HistoryAround(ctx, symbol, bars.source, marketfeed.ClampLimit((limit+2)*bars.perBar), bars.openAt(requestedTime))
	snapshot := source
	snapshot.Timeframe = bars.timeframe
	snapshot.RequestedTime = requestedTime
	candles := bars.aggregate(marketfeed.NormalizeCandles(source.Candles), true)
	snapshot.Candles, snapshot.ResolvedTime = marketfeed.LimitCandlesAround(candles, limit, bars.openAt(requestedTime))
	if len(source.Candles) > 0 && snapshot.ResolvedTime == 0 && snapshot.LastError == "" {
		snapshot.LastError = s.cfg.Label + " returned no candle at or after the requested time"
	}
	return snapshot
}
