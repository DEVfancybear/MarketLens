package mt5stream

import "github.com/marketlens/backend/internal/marketfeed"

// The HTTP/WebSocket contract lives in marketfeed and is shared with every
// other feed (Binance); MT5 only names its routes and request budget.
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
	return marketfeed.NewHandler(marketfeed.HandlerConfig{
		Feed:           "mt5",
		Label:          "MT5",
		HistoryTimeout: defaultHistoryHTTPTimeout,
	}, source)
}
