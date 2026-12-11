package marketfeed

import (
	"context"
	"strings"
)

// FeedSource is what server-side consumers (alert watcher, Replay, Pine
// request.security) read from a feed.
type FeedSource interface {
	Snapshot() Snapshot
	History(ctx context.Context, symbol, timeframe string, limit int, before int64, refresh bool) HistorySnapshot
	CachedHistory(symbol, timeframe string, limit int, before int64) HistorySnapshot
	HistoryAround(ctx context.Context, symbol, timeframe string, limit int, requestedTime int64) HistorySnapshot
	TicksSince(symbols []string, sinceMS int64) TickSnapshot
}

// Route sends app symbols that start with Prefix ("BINANCE:") to Source. The
// source receives the symbol without the prefix.
type Route struct {
	Prefix string
	Source FeedSource
}

// Router is one FeedSource over several feeds. App symbol ids carry the feed:
// a prefixed id ("BINANCE:BTCUSDT") belongs to that route, any other id to the
// fallback feed (MT5, whose ids are the broker's names). Results keep the app
// id, so callers never see a feed's own spelling.
type Router struct {
	fallback FeedSource
	routes   []Route
}

func NewRouter(fallback FeedSource, routes ...Route) *Router {
	normalized := make([]Route, 0, len(routes))
	for _, route := range routes {
		if route.Source == nil || route.Prefix == "" {
			continue
		}
		route.Prefix = NormalizeSymbol(route.Prefix)
		normalized = append(normalized, route)
	}
	return &Router{fallback: fallback, routes: normalized}
}

// resolve returns the feed of an app symbol, the symbol in that feed's
// spelling, and the prefix to put back ("" for the fallback).
func (r *Router) resolve(symbol string) (FeedSource, string, string) {
	normalized := NormalizeSymbol(symbol)
	for _, route := range r.routes {
		if strings.HasPrefix(normalized, route.Prefix) {
			return route.Source, strings.TrimPrefix(normalized, route.Prefix), route.Prefix
		}
	}
	return r.fallback, symbol, ""
}

func withAppSymbol(snapshot HistorySnapshot, prefix string) HistorySnapshot {
	if prefix != "" && snapshot.Symbol != "" && !strings.HasPrefix(snapshot.Symbol, prefix) {
		snapshot.Symbol = prefix + snapshot.Symbol
	}
	return snapshot
}

func (r *Router) unavailable(symbol, timeframe string) HistorySnapshot {
	return HistorySnapshot{
		Symbol:    symbol,
		Timeframe: timeframe,
		Candles:   []Candle{},
		LastError: "no market feed serves " + symbol,
	}
}

func (r *Router) History(ctx context.Context, symbol, timeframe string, limit int, before int64, refresh bool) HistorySnapshot {
	source, feedSymbol, prefix := r.resolve(symbol)
	if source == nil {
		return r.unavailable(symbol, timeframe)
	}
	return withAppSymbol(source.History(ctx, feedSymbol, timeframe, limit, before, refresh), prefix)
}

func (r *Router) CachedHistory(symbol, timeframe string, limit int, before int64) HistorySnapshot {
	source, feedSymbol, prefix := r.resolve(symbol)
	if source == nil {
		return r.unavailable(symbol, timeframe)
	}
	return withAppSymbol(source.CachedHistory(feedSymbol, timeframe, limit, before), prefix)
}

func (r *Router) HistoryAround(ctx context.Context, symbol, timeframe string, limit int, requestedTime int64) HistorySnapshot {
	source, feedSymbol, prefix := r.resolve(symbol)
	if source == nil {
		return r.unavailable(symbol, timeframe)
	}
	return withAppSymbol(source.HistoryAround(ctx, feedSymbol, timeframe, limit, requestedTime), prefix)
}

// TicksSince asks each feed for its own symbols and merges the ticks in
// cursor order, under the app ids.
func (r *Router) TicksSince(symbols []string, sinceMS int64) TickSnapshot {
	type group struct {
		source  FeedSource
		prefix  string
		symbols []string
	}
	groups := make([]*group, 0, 2)
	find := func(source FeedSource, prefix string) *group {
		for _, existing := range groups {
			if existing.prefix == prefix {
				return existing
			}
		}
		created := &group{source: source, prefix: prefix}
		groups = append(groups, created)
		return created
	}
	if len(symbols) == 0 && r.fallback != nil {
		// No filter means every symbol of the default feed (legacy contract).
		return r.fallback.TicksSince(nil, sinceMS)
	}
	for _, symbol := range symbols {
		source, feedSymbol, prefix := r.resolve(symbol)
		if source == nil {
			continue
		}
		entry := find(source, prefix)
		entry.symbols = append(entry.symbols, feedSymbol)
	}

	merged := TickSnapshot{Ticks: []Tick{}}
	connected := len(groups) > 0
	var errors []string
	for _, entry := range groups {
		snapshot := entry.source.TicksSince(entry.symbols, sinceMS)
		connected = connected && snapshot.Connected
		if snapshot.LastError != "" {
			errors = append(errors, snapshot.LastError)
		}
		if merged.Source == "" {
			merged.Source = snapshot.Source
			merged.BridgeURL = snapshot.BridgeURL
		}
		if snapshot.UpdatedAt.After(merged.UpdatedAt) {
			merged.UpdatedAt = snapshot.UpdatedAt
		}
		for _, tick := range snapshot.Ticks {
			if entry.prefix != "" && !strings.HasPrefix(tick.Symbol, entry.prefix) {
				tick.Symbol = entry.prefix + tick.Symbol
			}
			merged.Ticks = append(merged.Ticks, tick)
		}
	}
	merged.Connected = connected
	merged.LastError = strings.Join(errors, "; ")
	SortTicksByCursor(merged.Ticks)
	return merged
}

// Snapshot merges the catalogs; routed symbols carry their app ids. While any
// feed's catalog is still empty (warming up) the merged catalog is empty too:
// consumers treat an empty catalog as "unknown", never as "invalid symbol".
func (r *Router) Snapshot() Snapshot {
	var merged Snapshot
	if r.fallback != nil {
		merged = r.fallback.Snapshot()
	}
	merged.Symbols = append([]Symbol(nil), merged.Symbols...)
	merged.StreamSymbols = append([]string(nil), merged.StreamSymbols...)
	latest := merged.UpdatedAt
	warming := r.fallback != nil && len(merged.Symbols) == 0
	for _, route := range r.routes {
		snapshot := route.Source.Snapshot()
		warming = warming || len(snapshot.Symbols) == 0
		merged.Connected = merged.Connected || snapshot.Connected
		for _, symbol := range snapshot.Symbols {
			symbol.Name = route.Prefix + NormalizeSymbol(symbol.Name)
			merged.Symbols = append(merged.Symbols, symbol)
		}
		for _, symbol := range snapshot.StreamSymbols {
			merged.StreamSymbols = append(merged.StreamSymbols, route.Prefix+NormalizeSymbol(symbol))
		}
		if snapshot.UpdatedAt.After(latest) {
			latest = snapshot.UpdatedAt
		}
	}
	if warming {
		merged.Symbols = []Symbol{}
		merged.StreamSymbols = []string{}
	}
	merged.Count = len(merged.Symbols)
	merged.UpdatedAt = latest
	return merged
}
