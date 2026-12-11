package marketfeed

import (
	"context"
	"strings"
	"testing"
)

type fakeFeed struct {
	name    string
	symbols []Symbol
	ticks   []Tick
	asked   []string
}

func (f *fakeFeed) Snapshot() Snapshot {
	return Snapshot{Connected: true, Source: f.name, Symbols: f.symbols}
}

func (f *fakeFeed) History(_ context.Context, symbol, timeframe string, _ int, _ int64, _ bool) HistorySnapshot {
	f.asked = append(f.asked, symbol)
	return HistorySnapshot{Source: f.name, Symbol: symbol, Timeframe: timeframe, Candles: []Candle{{Time: 60}}}
}

func (f *fakeFeed) CachedHistory(symbol, timeframe string, limit int, before int64) HistorySnapshot {
	return f.History(context.Background(), symbol, timeframe, limit, before, false)
}

func (f *fakeFeed) HistoryAround(ctx context.Context, symbol, timeframe string, limit int, _ int64) HistorySnapshot {
	return f.History(ctx, symbol, timeframe, limit, 0, false)
}

func (f *fakeFeed) TicksSince(symbols []string, _ int64) TickSnapshot {
	f.asked = append(f.asked, symbols...)
	return TickSnapshot{Connected: true, Source: f.name, Ticks: f.ticks}
}

func TestRouterSendsPrefixedSymbolsToTheirFeedAndKeepsAppIds(t *testing.T) {
	mt5 := &fakeFeed{name: "mt5", symbols: []Symbol{{Name: "EURUSDm"}},
		ticks: []Tick{{Symbol: "EURUSDM", Bid: 1.1, ReceivedAt: 300}}}
	binance := &fakeFeed{name: "binance", symbols: []Symbol{{Name: "BTCUSDT"}},
		ticks: []Tick{{Symbol: "BTCUSDT", Bid: 90000, ReceivedAt: 200}}}
	router := NewRouter(mt5, Route{Prefix: "binance:", Source: binance})

	history := router.History(context.Background(), "BINANCE:BTCUSDT", "1m", 10, 0, false)
	if history.Source != "binance" || history.Symbol != "BINANCE:BTCUSDT" || binance.asked[0] != "BTCUSDT" {
		t.Fatalf("routed history = %+v, binance asked %v", history, binance.asked)
	}
	if got := router.History(context.Background(), "EURUSDm", "1m", 10, 0, false); got.Source != "mt5" || got.Symbol != "EURUSDm" {
		t.Fatalf("fallback history = %+v", got)
	}

	ticks := router.TicksSince([]string{"EURUSDm", "BINANCE:BTCUSDT"}, 0)
	if len(ticks.Ticks) != 2 || ticks.Ticks[0].Symbol != "BINANCE:BTCUSDT" || ticks.Ticks[1].Symbol != "EURUSDM" {
		t.Fatalf("merged ticks = %+v", ticks.Ticks)
	}

	catalog := router.Snapshot()
	if catalog.Count != 2 || catalog.Symbols[1].Name != "BINANCE:BTCUSDT" {
		t.Fatalf("merged catalog = %+v", catalog.Symbols)
	}
}

func TestRouterCatalogIsUnknownWhileAFeedWarmsUp(t *testing.T) {
	mt5 := &fakeFeed{name: "mt5"}
	binance := &fakeFeed{name: "binance", symbols: []Symbol{{Name: "BTCUSDT"}}}
	catalog := NewRouter(mt5, Route{Prefix: "BINANCE:", Source: binance}).Snapshot()
	if len(catalog.Symbols) != 0 {
		t.Fatalf("a warming MT5 catalog must not make MT5 symbols invalid: %+v", catalog.Symbols)
	}
}

func TestRouterSendsPerpetualIdsToTheFuturesRoute(t *testing.T) {
	mt5 := &fakeFeed{name: "mt5", symbols: []Symbol{{Name: "EURUSDm"}}}
	spot := &fakeFeed{name: "binance", symbols: []Symbol{{Name: "BTCUSDT"}},
		ticks: []Tick{{Symbol: "BTCUSDT", Bid: 90000, ReceivedAt: 100}}}
	futures := &fakeFeed{name: "binance-futures", symbols: []Symbol{{Name: "BTCUSDT"}},
		ticks: []Tick{{Symbol: "BTCUSDT", Bid: 90010, ReceivedAt: 200}}}
	// Spot is registered first: the more specific perpetual route still wins.
	router := NewRouter(mt5,
		Route{Prefix: "BINANCE:", Source: spot},
		Route{Prefix: "BINANCE:", Suffix: ".P", Source: futures},
	)

	perp := router.History(context.Background(), "BINANCE:BTCUSDT.P", "1m", 10, 0, false)
	if perp.Source != "binance-futures" || perp.Symbol != "BINANCE:BTCUSDT.P" || futures.asked[0] != "BTCUSDT" {
		t.Fatalf("perpetual history = %+v, futures asked %v", perp, futures.asked)
	}
	if got := router.History(context.Background(), "BINANCE:BTCUSDT", "1m", 10, 0, false); got.Source != "binance" || got.Symbol != "BINANCE:BTCUSDT" {
		t.Fatalf("spot history = %+v", got)
	}

	ticks := router.TicksSince([]string{"BINANCE:BTCUSDT", "BINANCE:BTCUSDT.P"}, 0)
	if len(ticks.Ticks) != 2 || ticks.Ticks[0].Symbol != "BINANCE:BTCUSDT" || ticks.Ticks[1].Symbol != "BINANCE:BTCUSDT.P" {
		t.Fatalf("merged ticks = %+v", ticks.Ticks)
	}

	names := []string{}
	for _, symbol := range router.Snapshot().Symbols {
		names = append(names, symbol.Name)
	}
	if got := strings.Join(names, ","); got != "EURUSDm,BINANCE:BTCUSDT.P,BINANCE:BTCUSDT" {
		t.Fatalf("merged catalog = %s", got)
	}
}
