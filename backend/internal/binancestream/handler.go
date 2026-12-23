package binancestream

import (
	"time"

	"github.com/marketlens/backend/internal/marketfeed"
)

// NewHandler serves a Binance market under /<Market.Feed> (/binance,
// /binance-futures) with the same contract as /mt5 (marketfeed.Handler).
// Symbols are Binance names ("BTCUSDT"); app ids ("BINANCE:BTCUSDT.P") are
// accepted too.
func NewHandler(service *Service) *marketfeed.Handler {
	var source marketfeed.SymbolSource
	market := Spot
	if service != nil {
		market = service.market
		// A feed that is off still answers, see brokerfeed.NewFeedHandler.
		if service.cfg.Enabled {
			source = service
		}
	}
	return marketfeed.NewHandler(marketfeed.HandlerConfig{
		Feed:           market.Feed,
		Label:          market.Label,
		HistoryTimeout: 30 * time.Second,
	}, source)
}
