package binancestream

import (
	"time"

	"github.com/marketlens/backend/internal/marketfeed"
)

// NewHandler serves the Binance feed under /binance with the same contract as
// /mt5 (marketfeed.Handler). Symbols are Binance names ("BTCUSDT"); the app id
// prefix ("BINANCE:") is accepted too.
func NewHandler(service *Service) *marketfeed.Handler {
	var source marketfeed.SymbolSource
	if service != nil {
		source = service
	}
	return marketfeed.NewHandler(marketfeed.HandlerConfig{
		Feed:           sourceName,
		Label:          "Binance",
		HistoryTimeout: 30 * time.Second,
	}, source)
}
