// Package marketfeed holds what every backend market-data feed (MT5 through
// the Python sidecar, Binance through its public API) shares: the HTTP/WebSocket
// contract the browser and the alert evaluator speak, candle and tick helpers,
// the browser tick fan-out hub, the HTTP handler and a router that sends a
// symbol to the feed that owns it.
//
// A feed only implements its own transport (bridge protocol, exchange REST and
// streams) and caching rules; it must not copy anything that lives here.
package marketfeed

import "time"

// Symbol is one catalog item. Field names follow the MT5 sidecar payload
// (snake_case), which every feed reuses so the browser maps all catalogs with
// the same code.
type Symbol struct {
	Name           string  `json:"name"`
	Path           string  `json:"path,omitempty"`
	Description    string  `json:"description,omitempty"`
	Visible        bool    `json:"visible"`
	Digits         int     `json:"digits"`
	Point          float64 `json:"point"`
	Spread         int     `json:"spread"`
	TradeMode      int     `json:"trade_mode"`
	CurrencyBase   string  `json:"currency_base,omitempty"`
	CurrencyProfit string  `json:"currency_profit,omitempty"`
	CurrencyMargin string  `json:"currency_margin,omitempty"`
}

// Snapshot is returned by GET /api/v1/<feed>/symbols. It is status-rich so the
// browser can show "feed disconnected" without treating an empty catalog as a
// failed request.
type Snapshot struct {
	Connected     bool      `json:"connected"`
	BridgeURL     string    `json:"bridgeUrl"`
	Source        string    `json:"source"`
	Count         int       `json:"count"`
	StreamSymbols []string  `json:"streamSymbols"`
	Symbols       []Symbol  `json:"symbols"`
	UpdatedAt     time.Time `json:"updatedAt,omitempty"`
	LastError     string    `json:"lastError,omitempty"`
	// Disabled: this backend does not offer the feed.
	Disabled bool `json:"disabled,omitempty"`
}

// Tick is one price update. MT5 sends bid/ask quotes; Binance sends trades
// with bid = ask = trade price and the traded base quantity in Volume. Chart
// candles never come from ticks alone: they only move the forming bar between
// two history reads.
type Tick struct {
	Type       string  `json:"type,omitempty"`
	Source     string  `json:"source,omitempty"`
	Symbol     string  `json:"symbol"`
	Bid        float64 `json:"bid"`
	Ask        float64 `json:"ask"`
	Volume     float64 `json:"volume,omitempty"`
	Timestamp  int64   `json:"timestamp"`
	TimeMSC    int64   `json:"time_msc,omitempty"`
	ReceivedAt int64   `json:"received_at,omitempty"`
}

// TickSnapshot is returned by GET /api/v1/<feed>/ticks. Without `since` it
// holds the latest quote per symbol; with `since=<unix-ms>` the retained
// ordered ticks after that point (closed-browser alert replay).
type TickSnapshot struct {
	Connected bool      `json:"connected"`
	BridgeURL string    `json:"bridgeUrl"`
	Source    string    `json:"source"`
	Ticks     []Tick    `json:"ticks"`
	UpdatedAt time.Time `json:"updatedAt,omitempty"`
	LastError string    `json:"lastError,omitempty"`
}

// MarketStatus is the browser-facing, per-symbol trading-session state. All
// timestamps are UTC Unix seconds.
type MarketStatus struct {
	Symbol           string `json:"symbol"`
	Source           string `json:"source,omitempty"`
	State            string `json:"state"`
	ScheduledOpen    bool   `json:"scheduledOpen"`
	Reason           string `json:"reason"`
	SessionOpenAt    int64  `json:"sessionOpenAt"`
	SessionCloseAt   int64  `json:"sessionCloseAt"`
	NextOpenAt       int64  `json:"nextOpenAt"`
	NextTransitionAt int64  `json:"nextTransitionAt"`
	ServerTime       int64  `json:"serverTime"`
	ObservedAt       int64  `json:"observedAt"`
	ValidUntil       int64  `json:"validUntil"`
}

// MarketStatusSnapshot is returned by GET /api/v1/<feed>/market-status. A
// missing or expired observation is state=unknown; the API never infers a
// closed market from absent data.
type MarketStatusSnapshot struct {
	Connected bool           `json:"connected"`
	BridgeURL string         `json:"bridgeUrl"`
	Source    string         `json:"source"`
	Sessions  []MarketStatus `json:"sessions"`
	UpdatedAt time.Time      `json:"updatedAt,omitempty"`
	LastError string         `json:"lastError,omitempty"`
}

// Candle is the OHLCV contract of every feed. Time is UNIX seconds at bar
// open, aligned with lightweight-charts and the frontend MarketCandle type.
type Candle struct {
	Time   int64   `json:"time"`
	Open   float64 `json:"open"`
	High   float64 `json:"high"`
	Low    float64 `json:"low"`
	Close  float64 `json:"close"`
	Volume float64 `json:"volume"`
}

// HistorySnapshot is returned by GET /api/v1/<feed>/history and
// /history/around. The freshness fields let the browser publish a latest
// window only once it is proven to hold the current bar.
type HistorySnapshot struct {
	Connected bool     `json:"connected"`
	BridgeURL string   `json:"bridgeUrl"`
	Source    string   `json:"source"`
	Symbol    string   `json:"symbol"`
	Timeframe string   `json:"timeframe"`
	Candles   []Candle `json:"candles"`
	// HasMore is populated for `before` pages when the feed can tell whether
	// another page exists to the left.
	HasMore             *bool     `json:"hasMore,omitempty"`
	Stale               bool      `json:"stale,omitempty"`
	RefreshPending      bool      `json:"refreshPending,omitempty"`
	FreshnessKnown      *bool     `json:"freshnessKnown,omitempty"`
	LastBarTime         int64     `json:"lastBarTime,omitempty"`
	MinimumFreshBarTime int64     `json:"minimumFreshBarTime,omitempty"`
	RefreshExhausted    bool      `json:"refreshExhausted,omitempty"`
	RequestedTime       int64     `json:"requestedTime,omitempty"`
	ResolvedTime        int64     `json:"resolvedTime,omitempty"`
	UpdatedAt           time.Time `json:"updatedAt,omitempty"`
	LastError           string    `json:"lastError,omitempty"`
}

// UnknownMarketStatus is the state of a symbol whose session is not observed.
func UnknownMarketStatus(symbol, reason string) MarketStatus {
	return MarketStatus{Symbol: NormalizeSymbol(symbol), State: "unknown", Reason: reason}
}
