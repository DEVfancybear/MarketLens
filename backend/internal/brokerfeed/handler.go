package brokerfeed

import "github.com/marketlens/backend/internal/marketfeed"

// The HTTP/WebSocket contract lives in marketfeed and is shared with every
// other feed (Binance); a broker feed only names its routes and request budget.
type (
	SymbolSource        = marketfeed.SymbolSource
	HistoryAroundSource = marketfeed.HistoryAroundSource
	TickStreamSource    = marketfeed.TickStreamSource
	TickHistorySource   = marketfeed.TickHistorySource
	MarketStatusSource  = marketfeed.MarketStatusSource
	Handler             = marketfeed.Handler
)

// NewHandler serves the MT5 feed under /mt5.
func NewHandler(source SymbolSource) *Handler {
	return newBridgeHandler("mt5", "MT5", source)
}

// NewFeedHandler serves a broker feed under /<Config.Feed> (/mt5, /fxcm). A
// feed that is off has its routes too: the browser asks every feed for its
// catalog, and a missing route is an error in its console on each page load.
func NewFeedHandler(service *Service) *Handler {
	if service == nil {
		return NewHandler(nil)
	}
	if !service.cfg.Enabled {
		return newBridgeHandler(service.cfg.Feed, service.cfg.Label, nil)
	}
	return newBridgeHandler(service.cfg.Feed, service.cfg.Label, service)
}

func newBridgeHandler(feed, label string, source SymbolSource) *Handler {
	return marketfeed.NewHandler(marketfeed.HandlerConfig{
		Feed:           feed,
		Label:          label,
		HistoryTimeout: defaultHistoryHTTPTimeout,
	}, source)
}
