package brokerfeed

import (
	"context"
	"strings"
	"time"

	"github.com/marketlens/backend/internal/marketfeed"
)

// TradingView builds 2H and 4H bars of forex, metals, indices and
// commodities from the trading day that opens at 17:00 America/New_York, not
// from UTC midnight like MT5 does. Measured 2026-12-21 on FX:USDJPY 4H: bars
// open 22:00, 02:00, 06:00, 10:00, 14:00 and 18:00 UTC in winter (one hour
// earlier in summer) and the Sunday reopen bar opens at 22:00 UTC. The feed
// keeps serving its own H1 bars; these timeframes are built from them so every
// reader (chart, Pine request.security, replay) sees the same bars.

var sessionBarHours = map[string]int64{"2H": 2, "4H": 4}

var newYorkLocation = func() *time.Location {
	location, err := time.LoadLocation("America/New_York")
	if err != nil {
		return time.FixedZone("EST", -5*3600)
	}
	return location
}()

const sessionBarSourceTimeframe = "1H"

// sessionBarStep returns the bar length in hours when `timeframe` of
// `symbol` is built from the New York trading day.
func (s *Service) sessionBarStep(symbol, timeframe string) (int64, bool) {
	hours, ok := sessionBarHours[timeframe]
	if !ok {
		return 0, false
	}
	s.mu.RLock()
	item, found := catalogSymbolLocked(symbol, s.symbols)
	s.mu.RUnlock()
	if !found || !newYorkTradingDay(item) {
		return 0, false
	}
	return hours, true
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

// sessionBarOpen is the open time of the `hours` bar holding `seconds`,
// counted from the latest 17:00 New York at or before it.
func sessionBarOpen(seconds, hours int64) int64 {
	local := time.Unix(seconds, 0).In(newYorkLocation)
	start := time.Date(local.Year(), local.Month(), local.Day(), 17, 0, 0, 0, newYorkLocation)
	if start.Unix() > seconds {
		start = time.Date(local.Year(), local.Month(), local.Day()-1, 17, 0, 0, 0, newYorkLocation)
	}
	step := hours * 3600
	return start.Unix() + (seconds-start.Unix())/step*step
}

// aggregateSessionBars folds sorted source bars into session-aligned bars.
// The first bar is dropped when its source bars do not start at its open and
// older source bars exist, because the source window may have cut it.
func aggregateSessionBars(source []Candle, hours int64, olderExists bool) []Candle {
	out := make([]Candle, 0, len(source)/int(hours)+1)
	firstSource := int64(0)
	for _, bar := range source {
		open := sessionBarOpen(bar.Time, hours)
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

// sourceLimit is how many H1 bars cover `limit` session bars plus the one
// that may be cut at the left edge.
func sourceLimit(limit int, hours int64) int {
	return marketfeed.ClampLimit((limit + 1) * int(hours))
}

func sessionSnapshot(source HistorySnapshot, timeframe string, hours int64, limit int, before int64) HistorySnapshot {
	// A window shorter than requested already reaches the oldest bar.
	olderExists := len(source.Candles) >= sourceLimit(limit, hours)
	if source.HasMore != nil {
		olderExists = *source.HasMore
	} else if source.RefreshPending {
		// A cold first-paint seed is short only because the rest is loading.
		olderExists = true
	}
	snapshot := source
	snapshot.Timeframe = timeframe
	snapshot.Candles = marketfeed.LimitCandles(aggregateSessionBars(marketfeed.NormalizeCandles(source.Candles), hours, olderExists), limit, before)
	if snapshot.LastBarTime > 0 {
		snapshot.LastBarTime = sessionBarOpen(snapshot.LastBarTime, hours)
	}
	if snapshot.MinimumFreshBarTime > 0 {
		snapshot.MinimumFreshBarTime = sessionBarOpen(snapshot.MinimumFreshBarTime, hours)
	}
	if snapshot.ResolvedTime > 0 {
		snapshot.ResolvedTime = sessionBarOpen(snapshot.ResolvedTime, hours)
	}
	return snapshot
}

func (s *Service) sessionHistory(ctx context.Context, symbol, timeframe string, hours int64, limit int, before int64, refresh bool) HistorySnapshot {
	source := s.History(ctx, symbol, sessionBarSourceTimeframe, sourceLimit(limit, hours), before, refresh)
	return sessionSnapshot(source, timeframe, hours, limit, before)
}

func (s *Service) sessionCachedHistory(symbol, timeframe string, hours int64, limit int, before int64) HistorySnapshot {
	source := s.CachedHistory(symbol, sessionBarSourceTimeframe, sourceLimit(limit, hours), before)
	return sessionSnapshot(source, timeframe, hours, limit, before)
}

func (s *Service) sessionHistoryAround(ctx context.Context, symbol, timeframe string, hours int64, limit int, requestedTime int64) HistorySnapshot {
	// Two spare bars: the centred pick below leaves out both edge bars, which
	// the source window may have cut.
	source := s.HistoryAround(ctx, symbol, sessionBarSourceTimeframe, marketfeed.ClampLimit((limit+2)*int(hours)), sessionBarOpen(requestedTime, hours))
	snapshot := source
	snapshot.Timeframe = timeframe
	snapshot.RequestedTime = requestedTime
	candles := aggregateSessionBars(marketfeed.NormalizeCandles(source.Candles), hours, true)
	snapshot.Candles, snapshot.ResolvedTime = marketfeed.LimitCandlesAround(candles, limit, sessionBarOpen(requestedTime, hours))
	if len(source.Candles) > 0 && snapshot.ResolvedTime == 0 && snapshot.LastError == "" {
		snapshot.LastError = s.cfg.Label + " returned no candle at or after the requested time"
	}
	return snapshot
}
