package binancestream

import (
	"context"
	"net/url"
	"strings"

	"github.com/marketlens/backend/internal/marketfeed"
)

// Market is what differs between the Binance markets one Service can serve.
// Everything else (stream sharing, caches, coverage, back-off, backfill) is
// the same code for spot and futures.
type Market struct {
	// Feed is the API segment (/api/v1/<Feed>/...) and the tick source name.
	Feed  string
	Label string
	// Suffix ends app ids after the shared Prefix: TradingView names USDⓈ-M
	// perpetuals "BINANCE:BTCUSDT.P" and spot pairs "BINANCE:BTCUSDT".
	Suffix string
	// Default public endpoints (Config.RESTURL / WSURL override them).
	RESTURL string
	WSURL   string
	// apiPath prefixes the REST endpoints (/api/v3/klines, /fapi/v1/klines).
	apiPath string
	// lastTrade reads a symbol's newest trade from the cheapest endpoint that
	// has its time: futures charge 20 of their request limit for aggTrades and
	// 1 for the price ticker, spot has no time in that ticker.
	lastTrade func(ctx context.Context, rest *restClient, symbol string) (trade, bool, error)
	// exchangeInfoQuery narrows exchangeInfo (spot: trading spot pairs only).
	exchangeInfoQuery url.Values
	// contractTypes keeps only these contracts (futures: perpetuals); empty
	// keeps every symbol (spot has no contract type).
	contractTypes map[string]struct{}
	// pathRoot and descriptionSuffix build the catalog entries.
	pathRoot          string
	descriptionSuffix string
	// defaultQuoteAssets is used when Config.QuoteAssets is empty.
	defaultQuoteAssets string
}

// Spot is the Binance spot market ("BINANCE:BTCUSDT").
var Spot = Market{
	Feed:               "binance",
	Label:              "Binance",
	RESTURL:            "https://api.binance.com",
	WSURL:              "wss://stream.binance.com:9443/stream",
	apiPath:            "/api/v3",
	lastTrade:          lastAggTrade,
	exchangeInfoQuery:  url.Values{"permissions": {"SPOT"}, "symbolStatus": {"TRADING"}},
	pathRoot:           "Crypto\\Binance\\",
	defaultQuoteAssets: "USDT,USDC,FDUSD,BTC,ETH",
}

// USDMFutures is the Binance USDⓈ-M perpetual market ("BINANCE:BTCUSDT.P").
// Its market data streams live under /market/stream: the legacy /stream
// endpoint still acknowledges SUBSCRIBE but sends no trades or klines
// (measured 2026-12-11).
var USDMFutures = Market{
	Feed:      "binance-futures",
	Label:     "Binance Futures",
	Suffix:    ".P",
	RESTURL:   "https://fapi.binance.com",
	WSURL:     "wss://fstream.binance.com/market/stream",
	apiPath:   "/fapi/v1",
	lastTrade: tickerPrice,
	// TRADIFI_PERPETUAL are perpetuals on stocks and commodities (gold...).
	contractTypes: map[string]struct{}{
		"PERPETUAL":         {},
		"TRADIFI_PERPETUAL": {},
	},
	pathRoot:           "Crypto\\Binance Futures\\",
	descriptionSuffix:  " Perpetual Contract",
	defaultQuoteAssets: "USDT,USDC",
}

// FeedSymbol turns an app id ("BINANCE:BTCUSDT.P") or a Binance name into the
// Binance name ("BTCUSDT").
func (m Market) FeedSymbol(symbol string) string {
	name := strings.TrimPrefix(marketfeed.NormalizeSymbol(symbol), Prefix)
	if m.Suffix != "" {
		name = strings.TrimSuffix(name, m.Suffix)
	}
	return name
}

// keepsContract reports whether an exchangeInfo item belongs to the market.
func (m Market) keepsContract(contractType string) bool {
	if len(m.contractTypes) == 0 {
		return true
	}
	_, ok := m.contractTypes[contractType]
	return ok
}
