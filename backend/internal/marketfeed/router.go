package marketfeed

import (
	"context"
	"sort"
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

// Route sends app symbols that start with Prefix ("BINANCE:") and end with
// Suffix (".P" for Binance perpetuals, "" for any) to Source. The source
// receives the symbol without them.
type Route struct {
	Prefix string
	Suffix string
	Source FeedSource
}

func (route Route) matches(symbol string) bool {
	return strings.HasPrefix(symbol, route.Prefix) &&
		strings.HasSuffix(symbol, route.Suffix) &&
		len(symbol) > len(route.Prefix)+len(route.Suffix)
}

func (route Route) feedSymbol(symbol string) string {
	return strings.TrimSuffix(strings.TrimPrefix(symbol, route.Prefix), route.Suffix)
}

// appSymbol puts the route's prefix and suffix back on a feed name.
func (route Route) appSymbol(name string) string {
	name = NormalizeSymbol(name)
	if route.Prefix == "" && route.Suffix == "" {
		return name
	}
	if route.matches(name) {
		return name
	}
	return route.Prefix + name + route.Suffix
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
		route.Suffix = NormalizeSymbol(route.Suffix)
		normalized = append(normalized, route)
	}
	// "BINANCE:X.P" must reach the perpetual route before the spot route
	// ("BINANCE:", any suffix) claims it: the more specific route first.
	sort.SliceStable(normalized, func(i, j int) bool {
		return len(normalized[i].Prefix)+len(normalized[i].Suffix) >
			len(normalized[j].Prefix)+len(normalized[j].Suffix)
	})
	return &Router{fallback: fallback, routes: normalized}
}

// resolve returns the feed of an app symbol, the symbol in that feed's
// spelling, and the route to restore app ids with (zero for the fallback).
func (r *Router) resolve(symbol string) (FeedSource, string, Route) {
	normalized := NormalizeSymbol(symbol)
	for _, route := range r.routes {
		if route.matches(normalized) {
			return route.Source, route.feedSymbol(normalized), route
		}
	}
	return r.fallback, symbol, Route{}
}

// BarClock is the rule the bars of an app symbol follow.
func (r *Router) BarClock(symbol string) BarClock {
	source, feedSymbol, _ := r.resolve(symbol)
	if clocks, ok := source.(interface{ BarClock(string) BarClock }); ok {
		return clocks.BarClock(feedSymbol)
	}
	return BarClockUTC
}

func withAppSymbol(snapshot HistorySnapshot, route Route) HistorySnapshot {
	if route.Source != nil && snapshot.Symbol != "" {
		snapshot.Symbol = route.appSymbol(snapshot.Symbol)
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
	source, feedSymbol, route := r.resolve(symbol)
	if source == nil {
		return r.unavailable(symbol, timeframe)
	}
	return withAppSymbol(source.History(ctx, feedSymbol, timeframe, limit, before, refresh), route)
}

func (r *Router) CachedHistory(symbol, timeframe string, limit int, before int64) HistorySnapshot {
	source, feedSymbol, route := r.resolve(symbol)
	if source == nil {
		return r.unavailable(symbol, timeframe)
	}
	return withAppSymbol(source.CachedHistory(feedSymbol, timeframe, limit, before), route)
}

func (r *Router) HistoryAround(ctx context.Context, symbol, timeframe string, limit int, requestedTime int64) HistorySnapshot {
	source, feedSymbol, route := r.resolve(symbol)
	if source == nil {
		return r.unavailable(symbol, timeframe)
	}
	return withAppSymbol(source.HistoryAround(ctx, feedSymbol, timeframe, limit, requestedTime), route)
}

// TicksSince asks each feed for its own symbols and merges the ticks in
// cursor order, under the app ids.
func (r *Router) TicksSince(symbols []string, sinceMS int64) TickSnapshot {
	type group struct {
		source  FeedSource
		route   Route
		symbols []string
	}
	groups := make([]*group, 0, 2)
	find := func(source FeedSource, route Route) *group {
		for _, existing := range groups {
			if existing.source == source {
				return existing
			}
		}
		created := &group{source: source, route: route}
		groups = append(groups, created)
		return created
	}
	if len(symbols) == 0 && r.fallback != nil {
		// No filter means every symbol of the default feed (legacy contract).
		return r.fallback.TicksSince(nil, sinceMS)
	}
	for _, symbol := range symbols {
		source, feedSymbol, route := r.resolve(symbol)
		if source == nil {
			continue
		}
		entry := find(source, route)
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
			if entry.route.Source != nil {
				tick.Symbol = entry.route.appSymbol(tick.Symbol)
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
			symbol.Name = route.appSymbol(symbol.Name)
			merged.Symbols = append(merged.Symbols, symbol)
		}
		for _, symbol := range snapshot.StreamSymbols {
			merged.StreamSymbols = append(merged.StreamSymbols, route.appSymbol(symbol))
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
