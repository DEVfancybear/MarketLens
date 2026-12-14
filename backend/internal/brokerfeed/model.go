package brokerfeed

import "github.com/marketlens/backend/internal/marketfeed"

// The browser/API contract is shared by every market feed (marketfeed); MT5
// keeps only its sidecar wire types here.
type (
	Symbol               = marketfeed.Symbol
	Snapshot             = marketfeed.Snapshot
	Tick                 = marketfeed.Tick
	TickSnapshot         = marketfeed.TickSnapshot
	MarketStatus         = marketfeed.MarketStatus
	MarketStatusSnapshot = marketfeed.MarketStatusSnapshot
	Candle               = marketfeed.Candle
	HistorySnapshot      = marketfeed.HistorySnapshot
	TickStreamMessage    = marketfeed.TickStreamMessage
	TickSubscriber       = marketfeed.Subscriber
)

// SymbolCatalog is sent by the Python sidecar when a Go client connects.
type SymbolCatalog struct {
	Type          string   `json:"type"`
	Source        string   `json:"source,omitempty"`
	Count         int      `json:"count"`
	StreamSymbols []string `json:"stream_symbols"`
	Symbols       []Symbol `json:"symbols"`
}

// bridgeMarketStatusMessage mirrors the Python bridge wire contract. Keep the
// item field names snake_case here and convert them before exposing API data.
type bridgeMarketStatusMessage struct {
	Type     string               `json:"type"`
	Source   string               `json:"source,omitempty"`
	Statuses []bridgeMarketStatus `json:"statuses"`
}

type bridgeMarketStatus struct {
	Symbol           string `json:"symbol"`
	State            string `json:"state"`
	ScheduledOpen    bool   `json:"scheduled_open"`
	Reason           string `json:"reason"`
	SessionOpenAt    int64  `json:"session_open_at"`
	SessionCloseAt   int64  `json:"session_close_at"`
	NextOpenAt       int64  `json:"next_open_at"`
	NextTransitionAt int64  `json:"next_transition_at"`
	ServerTime       int64  `json:"server_time"`
	ObservedAt       int64  `json:"observed_at"`
	ValidUntil       int64  `json:"valid_until"`
}

func (status bridgeMarketStatus) public() MarketStatus {
	return MarketStatus{
		Symbol:           status.Symbol,
		State:            status.State,
		ScheduledOpen:    status.ScheduledOpen,
		Reason:           status.Reason,
		SessionOpenAt:    status.SessionOpenAt,
		SessionCloseAt:   status.SessionCloseAt,
		NextOpenAt:       status.NextOpenAt,
		NextTransitionAt: status.NextTransitionAt,
		ServerTime:       status.ServerTime,
		ObservedAt:       status.ObservedAt,
		ValidUntil:       status.ValidUntil,
	}
}

// HistoryMessage is sent by the Python bridge for either an initial preload or
// a Go-initiated history request.
type HistoryMessage struct {
	Type                string   `json:"type"`
	Source              string   `json:"source,omitempty"`
	RequestID           string   `json:"request_id,omitempty"`
	Symbol              string   `json:"symbol"`
	Timeframe           string   `json:"timeframe"`
	Candles             []Candle `json:"candles"`
	RequestedTime       int64    `json:"requested_time,omitempty"`
	ResolvedTime        int64    `json:"resolved_time,omitempty"`
	Stale               *bool    `json:"stale,omitempty"`
	FreshnessKnown      *bool    `json:"freshness_known,omitempty"`
	LastBarTime         int64    `json:"last_bar_time,omitempty"`
	MinimumFreshBarTime int64    `json:"minimum_fresh_bar_time,omitempty"`
	RefreshExhausted    bool     `json:"refresh_exhausted,omitempty"`
	// HasMore is populated for cursor pages. A pointer distinguishes an
	// explicit end-of-history from older bridge versions that omit the field.
	HasMore *bool  `json:"has_more,omitempty"`
	Error   string `json:"error,omitempty"`
}

type inboundMessage struct {
	Type string `json:"type"`
}
