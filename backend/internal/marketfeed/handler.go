package marketfeed

import (
	"context"
	"strconv"
	"strings"
	"time"

	"github.com/gofiber/contrib/v3/websocket"
	"github.com/gofiber/fiber/v3"
)

// SymbolSource is the minimum a feed serves: catalog, quotes and history.
type SymbolSource interface {
	Snapshot() Snapshot
	Ticks(symbols []string) TickSnapshot
	History(ctx context.Context, symbol, timeframe string, limit int, before int64, refresh bool) HistorySnapshot
}

// HistoryAroundSource serves Go-to-date windows.
type HistoryAroundSource interface {
	HistoryAround(ctx context.Context, symbol, timeframe string, limit int, requestedTime int64) HistorySnapshot
}

// HistoryFillSource can wait for the full window behind a pending first read.
type HistoryFillSource interface {
	AwaitHistoryFill(ctx context.Context, symbol, timeframe string, maxWait time.Duration) bool
}

// maxHistoryFillWait bounds the `waitMs` of a history read. A fill whose M1
// history is on disk takes 100-180 ms; a longer one is polled by the browser.
const maxHistoryFillWait = 500 * time.Millisecond

// TickStreamSource serves the browser WebSocket.
type TickStreamSource interface {
	RegisterTickSubscriber() *Subscriber
}

// TickHistorySource serves retained ticks for alert replay.
type TickHistorySource interface {
	TicksSince(symbols []string, sinceMS int64) TickSnapshot
}

// MarketStatusSource serves trading-session states.
type MarketStatusSource interface {
	MarketStatuses(symbols []string) MarketStatusSnapshot
}

// HandlerConfig names a feed's routes.
type HandlerConfig struct {
	// Feed is the route group and source name ("mt5" -> /api/v1/mt5/...).
	Feed string
	// Label names the feed in error messages ("MT5", "Binance").
	Label string
	// HistoryTimeout bounds one history request.
	HistoryTimeout time.Duration
}

// Handler exposes one feed under /<feed>: symbols, ticks, market-status,
// history, history/around and the browser stream. Every feed speaks this same
// contract, so the browser uses one provider and one history loader for all.
type Handler struct {
	cfg     HandlerConfig
	source  SymbolSource
	context ContextReader
}

// ContextReader starts reading the bars of a series that open before `before`,
// where a served window of `chartBars` candles starts, and returns at once.
// `contextBars` is how many bars the chart's indicators run on in total.
type ContextReader func(symbol, timeframe string, before int64, chartBars, contextBars int)

// UseContextReader sets who prepares the bars before a served window
// (`contextBars` of a history read).
func (h *Handler) UseContextReader(read ContextReader) *Handler {
	h.context = read
	return h
}

func NewHandler(cfg HandlerConfig, source SymbolSource) *Handler {
	if cfg.HistoryTimeout <= 0 {
		cfg.HistoryTimeout = 70 * time.Second
	}
	return &Handler{cfg: cfg, source: source}
}

func (h *Handler) Register(router fiber.Router) {
	g := router.Group("/" + h.cfg.Feed)
	g.Get("/symbols", h.symbols)
	g.Get("/ticks", h.ticks)
	g.Get("/market-status", h.marketStatus)
	g.Get("/history/around", h.historyAround)
	g.Get("/history", h.history)
	g.Use("/stream", func(c fiber.Ctx) error {
		if websocket.IsWebSocketUpgrade(c) {
			return c.Next()
		}
		return fiber.ErrUpgradeRequired
	})
	g.Get("/stream", websocket.New(h.stream))
}

func (h *Handler) notConfigured(what string) string {
	return h.cfg.Label + " " + what + " service is not configured"
}

func (h *Handler) historyAround(c fiber.Ctx) error {
	symbol := NormalizeSymbol(c.Query("symbol"))
	timeframe := c.Query("timeframe", "15m")
	limit := ParseIntQuery(c.Query("limit"), 600)
	requestedTime := ParseInt64Query(c.Query("time"), 0)

	var source HistoryAroundSource
	if h.source != nil {
		source, _ = h.source.(HistoryAroundSource)
	}
	if source == nil {
		return c.JSON(HistorySnapshot{
			Source:        h.cfg.Feed,
			Symbol:        symbol,
			Timeframe:     timeframe,
			Candles:       []Candle{},
			RequestedTime: requestedTime,
			LastError:     h.notConfigured("history-around"),
		})
	}

	ctx, cancel := context.WithTimeout(c.Context(), h.cfg.HistoryTimeout)
	defer cancel()
	snapshot := source.HistoryAround(ctx, symbol, timeframe, limit, requestedTime)
	if snapshot.Candles == nil {
		snapshot.Candles = []Candle{}
	}
	return c.JSON(snapshot)
}

func (h *Handler) symbols(c fiber.Ctx) error {
	if h.source == nil {
		return c.JSON(Snapshot{
			Source:    h.cfg.Feed,
			Symbols:   []Symbol{},
			LastError: h.notConfigured("stream"),
			Disabled:  true,
		})
	}
	snapshot := h.source.Snapshot()
	if snapshot.Symbols == nil {
		snapshot.Symbols = []Symbol{}
	}
	if snapshot.StreamSymbols == nil {
		snapshot.StreamSymbols = []string{}
	}
	return c.JSON(snapshot)
}

func (h *Handler) ticks(c fiber.Ctx) error {
	if h.source == nil {
		return c.JSON(TickSnapshot{
			Source:    h.cfg.Feed,
			Ticks:     []Tick{},
			LastError: h.notConfigured("stream"),
		})
	}
	symbols := ParseSymbolsQuery(c.Query("symbols"))
	since := ParseInt64Query(c.Query("since"), 0)
	var snapshot TickSnapshot
	if historySource, ok := h.source.(TickHistorySource); ok && since > 0 {
		snapshot = historySource.TicksSince(symbols, since)
	} else {
		snapshot = h.source.Ticks(symbols)
	}
	if snapshot.Ticks == nil {
		snapshot.Ticks = []Tick{}
	}
	return c.JSON(snapshot)
}

func (h *Handler) marketStatus(c fiber.Ctx) error {
	symbols := ParseSymbolsQuery(c.Query("symbols"))
	var source MarketStatusSource
	if h.source != nil {
		source, _ = h.source.(MarketStatusSource)
	}
	if source == nil {
		normalized := NormalizeSymbols(symbols)
		sessions := make([]MarketStatus, 0, len(normalized))
		for _, symbol := range normalized {
			status := UnknownMarketStatus(symbol, "service_unavailable")
			status.Source = h.cfg.Feed
			sessions = append(sessions, status)
		}
		return c.JSON(MarketStatusSnapshot{
			Source:    h.cfg.Feed,
			Sessions:  sessions,
			LastError: h.notConfigured("market-status"),
		})
	}
	snapshot := source.MarketStatuses(symbols)
	if snapshot.Sessions == nil {
		snapshot.Sessions = []MarketStatus{}
	}
	return c.JSON(snapshot)
}

func (h *Handler) history(c fiber.Ctx) error {
	if h.source == nil {
		return c.JSON(HistorySnapshot{
			Source:    h.cfg.Feed,
			Candles:   []Candle{},
			LastError: h.notConfigured("stream"),
		})
	}
	symbol := NormalizeSymbol(c.Query("symbol"))
	timeframe := c.Query("timeframe", "15m")
	limit := ParseIntQuery(c.Query("limit"), DefaultHistoryLimit)
	before := ParseInt64Query(c.Query("before"), 0)
	refresh := ParseBoolQuery(c.Query("refresh"))

	ctx, cancel := context.WithTimeout(c.Context(), h.cfg.HistoryTimeout)
	defer cancel()

	snapshot := h.source.History(ctx, symbol, timeframe, limit, before, refresh)
	wait := min(time.Duration(ParseIntQuery(c.Query("waitMs"), 0))*time.Millisecond, maxHistoryFillWait)
	if snapshot.RefreshPending && before <= 0 && !refresh && wait > 0 {
		if source, ok := h.source.(HistoryFillSource); ok && source.AwaitHistoryFill(ctx, symbol, timeframe, wait) {
			snapshot = h.source.History(ctx, symbol, timeframe, limit, before, refresh)
		}
	}
	if snapshot.Candles == nil {
		snapshot.Candles = []Candle{}
	}
	h.prepareContext(symbol, timeframe, snapshot, ParseIntQuery(c.Query("contextBars"), 0))
	return c.JSON(snapshot)
}

// prepareContext starts reading the bars before an answered window. A chart
// asks for them (`contextBars`: how many bars its indicators run on, this
// answer included) so that they load while it receives and draws the window.
// A seed, a stale window or a failed read is not the window the chart keeps.
func (h *Handler) prepareContext(symbol, timeframe string, window HistorySnapshot, contextBars int) {
	contextBars = min(contextBars, MaxHistoryLimit)
	atStart := window.HasMore != nil && !*window.HasMore
	if h.context == nil || contextBars <= len(window.Candles) || len(window.Candles) == 0 || atStart ||
		window.RefreshPending || window.Stale || window.LastError != "" {
		return
	}
	// The read outlives the request, whose buffer the query strings point into.
	h.context(strings.Clone(symbol), strings.Clone(timeframe), window.Candles[0].Time, len(window.Candles), contextBars)
}

type tickStreamClientMessage struct {
	Type    string   `json:"type"`
	Symbols []string `json:"symbols"`
}

func (h *Handler) stream(c *websocket.Conn) {
	var source TickStreamSource
	if h.source != nil {
		source, _ = h.source.(TickStreamSource)
	}
	if source == nil {
		_ = c.WriteJSON(TickStreamMessage{
			Type:      "error",
			Source:    h.cfg.Feed,
			LastError: h.cfg.Label + " stream service does not support browser streaming",
		})
		return
	}

	subscriber := source.RegisterTickSubscriber()
	defer subscriber.Close()

	writerDone := make(chan struct{})
	go func() {
		defer close(writerDone)
		for {
			select {
			case message := <-subscriber.Messages():
				if err := c.WriteJSON(message); err != nil {
					return
				}
			case <-subscriber.Done():
				return
			}
		}
	}()

	for {
		var message tickStreamClientMessage
		if err := c.ReadJSON(&message); err != nil {
			break
		}
		switch strings.ToLower(strings.TrimSpace(message.Type)) {
		case "unsubscribe":
			subscriber.Unsubscribe(message.Symbols)
		case "set", "set_symbols", "replace":
			subscriber.SetSymbols(message.Symbols)
		case "ping":
			// The writer goroutine owns all writes; status messages and ticks
			// prove liveness, so pings are accepted as no-ops.
		default:
			subscriber.Subscribe(message.Symbols)
		}
	}

	subscriber.Close()
	<-writerDone
}

// ParseSymbolsQuery splits a comma-separated symbols query.
func ParseSymbolsQuery(raw string) []string {
	if strings.TrimSpace(raw) == "" {
		return nil
	}
	parts := strings.Split(raw, ",")
	symbols := make([]string, 0, len(parts))
	for _, part := range parts {
		if symbol := NormalizeSymbol(part); symbol != "" {
			symbols = append(symbols, symbol)
		}
	}
	return symbols
}

func ParseIntQuery(raw string, fallback int) int {
	if strings.TrimSpace(raw) == "" {
		return fallback
	}
	value, err := strconv.Atoi(raw)
	if err != nil {
		return fallback
	}
	return value
}

func ParseInt64Query(raw string, fallback int64) int64 {
	if strings.TrimSpace(raw) == "" {
		return fallback
	}
	value, err := strconv.ParseInt(raw, 10, 64)
	if err != nil {
		return fallback
	}
	return value
}

func ParseBoolQuery(raw string) bool {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "1", "true", "yes", "y", "on":
		return true
	default:
		return false
	}
}
