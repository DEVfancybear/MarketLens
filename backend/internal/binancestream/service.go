// Package binancestream is the Binance market feed (spot, and USDⓈ-M futures
// with Market = USDMFutures). Each market serves the same
// contract as MT5 (marketfeed): one upstream WebSocket shared by every user
// (aggregated trades for quotes and alerts, klines for the charts being read),
// a merged candle cache with latest/page coverage, single-flight REST reads,
// retained ticks for alert replay and a REST backfill after reconnects. The
// browser never calls Binance directly.
package binancestream

import (
	"context"
	"math"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"
	"github.com/marketlens/backend/internal/marketfeed"
	"github.com/rs/zerolog/log"
)

// Prefix marks Binance symbols in app ids ("BINANCE:BTCUSDT"), as TradingView
// names them. MT5 brokers list crypto too (Exness BTCUSDTm) and MT5 resolves
// BTCUSDT to BTCUSD, so a bare name would be ambiguous.
const Prefix = "BINANCE:"

const (
	defaultCatalogRefresh = time.Hour
	// streamTTL keeps an upstream stream after its last reader: a kline stream
	// after the last history read of that series, a trade stream after the
	// last REST quote/alert read (browser streams follow their sockets).
	streamTTL = 10 * time.Minute
	// seriesTTL drops a cached series nobody read for this long.
	seriesTTL = 30 * time.Minute
	// maxStreams stays under Binance's 1024 streams per connection.
	maxStreams = 1000
	// tickBackfillLookback mirrors the closed-browser evaluator's replay window.
	tickBackfillLookback = time.Hour
	backfillMaxPages     = 20
	backfillTimeout      = 15 * time.Second
)

// Config controls the Binance feed.
type Config struct {
	Enabled bool
	// Market picks spot (the zero value) or USDⓈ-M futures.
	Market Market
	// RESTURL and WSURL override the public endpoints (tests, mirrors).
	RESTURL string
	WSURL   string
	// QuoteAssets lists the quote currencies whose pairs are offered.
	QuoteAssets []string
	// CatalogRefresh is how often exchangeInfo is re-read.
	CatalogRefresh time.Duration
	DialTimeout    time.Duration
	ReconnectMin   time.Duration
	ReconnectMax   time.Duration
	// RESTConcurrency bounds parallel REST calls (Binance weights per IP).
	RESTConcurrency int
	// OnTickBackfill runs after missed ticks were merged, so the alert
	// evaluator replays the gap now (alertworker.Scheduler.Kick).
	OnTickBackfill func()
}

// Service is the Binance feed. HTTP handlers only call its public methods.
type Service struct {
	cfg    Config
	market Market
	rest   *restClient
	hub    *marketfeed.Hub

	mu          sync.RWMutex
	connected   bool
	lastErr     string
	updatedAt   time.Time
	symbols     []marketfeed.Symbol
	catalog     map[string]marketfeed.Symbol
	quoteAssets map[string]int

	ticks       map[string]marketfeed.Tick
	tickHistory map[string][]marketfeed.Tick
	// pending trades per symbol, flushed into ticks every coalesce window.
	pendingTrades map[string][]trade

	series map[string]*series
	// sticky trade streams: REST quote reads and alert replay (TicksSince).
	stickyTrades map[string]time.Time
	replay       map[string]struct{}
	// backfill state per connection (see the MT5 lesson: never let a live
	// tick hide the gap after a reconnect).
	backfilled      map[string]struct{}
	backfillPending map[string]time.Time
	backfillFrom    map[string]int64

	// lastTradeSlots leaves most of the REST calls to chart history.
	lastTradeSlots chan struct{}

	flightsMu sync.Mutex
	flights   map[string]*flight

	conn    *websocket.Conn
	writeMu sync.Mutex
	active  map[string]struct{}
	wake    chan struct{}
	rpcID   int64

	startOnce sync.Once
}

// series is one cached symbol/timeframe.
type series struct {
	candles []marketfeed.Candle
	latest  *marketfeed.LatestCoverage
	pages   marketfeed.PageCoverages
	// fetchedAt: last REST latest read. live: the kline stream delivered a bar
	// on the current connection, so the cache's newest bar is current.
	fetchedAt time.Time
	live      bool
	// wantedAt: last read; keeps the kline stream subscribed (streamTTL).
	wantedAt time.Time
}

type flight struct {
	done    chan struct{}
	candles []marketfeed.Candle
	err     error
}

func NewService(cfg Config) *Service {
	if cfg.Market.Feed == "" {
		cfg.Market = Spot
	}
	if cfg.RESTURL == "" {
		cfg.RESTURL = cfg.Market.RESTURL
	}
	if cfg.WSURL == "" {
		cfg.WSURL = cfg.Market.WSURL
	}
	if cfg.CatalogRefresh <= 0 {
		cfg.CatalogRefresh = defaultCatalogRefresh
	}
	if cfg.DialTimeout <= 0 {
		cfg.DialTimeout = 10 * time.Second
	}
	if cfg.ReconnectMin <= 0 {
		cfg.ReconnectMin = time.Second
	}
	if cfg.ReconnectMax <= 0 {
		cfg.ReconnectMax = 30 * time.Second
	}
	if len(cfg.QuoteAssets) == 0 {
		cfg.QuoteAssets = ParseQuoteAssets(cfg.Market.defaultQuoteAssets)
	}
	quoteAssets := make(map[string]int, len(cfg.QuoteAssets))
	for rank, asset := range cfg.QuoteAssets {
		quoteAssets[asset] = rank
	}
	s := &Service{
		cfg:             cfg,
		market:          cfg.Market,
		rest:            newRESTClient(cfg.RESTURL, cfg.Market.apiPath, cfg.RESTConcurrency),
		quoteAssets:     quoteAssets,
		catalog:         make(map[string]marketfeed.Symbol),
		ticks:           make(map[string]marketfeed.Tick),
		tickHistory:     make(map[string][]marketfeed.Tick),
		pendingTrades:   make(map[string][]trade),
		series:          make(map[string]*series),
		stickyTrades:    make(map[string]time.Time),
		replay:          make(map[string]struct{}),
		backfilled:      make(map[string]struct{}),
		backfillPending: make(map[string]time.Time),
		backfillFrom:    make(map[string]int64),
		flights:         make(map[string]*flight),
		active:          make(map[string]struct{}),
		wake:            make(chan struct{}, 1),
		lastTradeSlots:  make(chan struct{}, lastTradeReads),
	}
	s.hub = marketfeed.NewHub(cfg.Market.Feed, s)
	return s
}

// ParseQuoteAssets reads a comma-separated list ("USDT,USDC").
func ParseQuoteAssets(raw string) []string {
	out := []string{}
	seen := map[string]struct{}{}
	for _, part := range strings.Split(raw, ",") {
		asset := marketfeed.NormalizeSymbol(part)
		if asset == "" {
			continue
		}
		if _, ok := seen[asset]; ok {
			continue
		}
		seen[asset] = struct{}{}
		out = append(out, asset)
	}
	return out
}

// Start loads the catalog and runs the upstream stream until ctx ends.
func (s *Service) Start(ctx context.Context) {
	if !s.cfg.Enabled {
		s.setStatus(false, s.market.Label+" feed disabled")
		return
	}
	s.startOnce.Do(func() {
		go s.runCatalog(ctx)
		go s.runStream(ctx)
		go s.runCoalescer(ctx)
		go s.runJanitor(ctx)
	})
}

// Market is the Binance market this service serves.
func (s *Service) Market() Market {
	return s.market
}

// FeedSymbol turns an app id or a Binance name into the Binance name.
func (s *Service) FeedSymbol(symbol string) string {
	return s.market.FeedSymbol(symbol)
}

func (s *Service) setStatus(connected bool, message string) {
	s.mu.Lock()
	s.connected = connected
	s.lastErr = message
	s.updatedAt = time.Now().UTC()
	status := s.streamStatusLocked()
	s.mu.Unlock()
	s.hub.Broadcast(status)
}

// ------------------------------------------------------------------ catalog

func (s *Service) runCatalog(ctx context.Context) {
	delay := 5 * time.Second
	for {
		err := s.refreshCatalog(ctx)
		wait := s.cfg.CatalogRefresh
		if err != nil {
			log.Warn().Err(err).Str("market", s.market.Feed).Msg("Binance catalog refresh failed")
			wait = delay
			delay = marketfeed.NextBackoff(delay, 5*time.Minute)
		} else {
			delay = 5 * time.Second
		}
		if !marketfeed.SleepContext(ctx, wait) {
			return
		}
	}
}

func (s *Service) refreshCatalog(ctx context.Context) error {
	readCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	items, err := s.rest.exchangeInfo(readCtx, s.market.exchangeInfoQuery)
	if err != nil {
		s.mu.Lock()
		if len(s.symbols) == 0 {
			s.lastErr = err.Error()
		}
		s.mu.Unlock()
		return err
	}
	symbols := catalogSymbols(items, s.quoteAssets, s.market)
	byName := make(map[string]marketfeed.Symbol, len(symbols))
	for _, symbol := range symbols {
		byName[symbol.Name] = symbol
	}
	s.mu.Lock()
	s.symbols = symbols
	s.catalog = byName
	s.updatedAt = time.Now().UTC()
	s.mu.Unlock()
	log.Info().Int("symbols", len(symbols)).Str("market", s.market.Feed).Msg("loaded Binance symbol catalog")
	s.requestSync()
	return nil
}

// catalogSymbols maps the market's trading pairs quoted in one of
// quoteAssets, ordered by quote asset rank then name.
func catalogSymbols(items []exchangeSymbol, quoteAssets map[string]int, market Market) []marketfeed.Symbol {
	out := make([]marketfeed.Symbol, 0, len(items))
	for _, item := range items {
		if item.Status != "" && item.Status != "TRADING" {
			continue
		}
		if !market.keepsContract(item.ContractType) {
			continue
		}
		quote := marketfeed.NormalizeSymbol(item.QuoteAsset)
		if _, ok := quoteAssets[quote]; !ok {
			continue
		}
		name := marketfeed.NormalizeSymbol(item.Symbol)
		base := marketfeed.NormalizeSymbol(item.BaseAsset)
		if name == "" || base == "" {
			continue
		}
		tickSize := 0.0
		for _, filter := range item.Filters {
			if filter.FilterType == "PRICE_FILTER" {
				tickSize, _ = strconv.ParseFloat(filter.TickSize, 64)
			}
		}
		digits := tickDigits(tickSize)
		if !(tickSize > 0) {
			tickSize = math.Pow10(-digits)
		}
		out = append(out, marketfeed.Symbol{
			Name:           name,
			Path:           market.pathRoot + quote,
			Description:    base + " / " + quote + market.descriptionSuffix,
			Visible:        true,
			Digits:         digits,
			Point:          tickSize,
			TradeMode:      4,
			CurrencyBase:   base,
			CurrencyProfit: quote,
			CurrencyMargin: quote,
		})
	}
	sort.SliceStable(out, func(i, j int) bool {
		left, right := quoteAssets[out[i].CurrencyProfit], quoteAssets[out[j].CurrencyProfit]
		if left != right {
			return left < right
		}
		return out[i].Name < out[j].Name
	})
	return out
}

// tickDigits is the number of decimals of a price step (0.01 -> 2).
func tickDigits(tickSize float64) int {
	if !(tickSize > 0) {
		return 8
	}
	for digits := 0; digits <= 10; digits++ {
		scaled := tickSize * math.Pow10(digits)
		if math.Abs(scaled-math.Round(scaled)) < 1e-9*math.Max(1, scaled) {
			return digits
		}
	}
	return 10
}

func (s *Service) knownSymbolLocked(symbol string) bool {
	if symbol == "" {
		return false
	}
	if len(s.catalog) == 0 {
		// Before the catalog loads a name cannot be rejected; Binance answers
		// an invalid one with an error.
		return true
	}
	_, ok := s.catalog[symbol]
	return ok
}

// Snapshot is the catalog (GET /binance/symbols).
func (s *Service) Snapshot() marketfeed.Snapshot {
	s.mu.RLock()
	defer s.mu.RUnlock()
	symbols := append([]marketfeed.Symbol(nil), s.symbols...)
	// Every listed pair streams on demand.
	streamSymbols := make([]string, 0, len(symbols))
	for _, symbol := range symbols {
		streamSymbols = append(streamSymbols, symbol.Name)
	}
	return marketfeed.Snapshot{
		Connected:     s.connected && len(symbols) > 0,
		BridgeURL:     s.cfg.WSURL,
		Source:        s.market.Feed,
		Count:         len(symbols),
		StreamSymbols: streamSymbols,
		Symbols:       symbols,
		UpdatedAt:     s.updatedAt,
		LastError:     s.lastErr,
	}
}

// ------------------------------------------------------------------ ticks

// Ticks returns the latest quote per symbol and keeps them streaming.
func (s *Service) Ticks(symbols []string) marketfeed.TickSnapshot {
	s.markSticky(symbols, false)
	return s.ticksCached(s.feedSymbols(symbols))
}

func (s *Service) feedSymbols(symbols []string) []string {
	out := make([]string, 0, len(symbols))
	for _, symbol := range symbols {
		if name := s.FeedSymbol(symbol); name != "" {
			out = append(out, name)
		}
	}
	return marketfeed.NormalizeSymbols(out)
}

func (s *Service) ticksCached(symbols []string) marketfeed.TickSnapshot {
	s.mu.RLock()
	defer s.mu.RUnlock()
	ticks := make([]marketfeed.Tick, 0, len(symbols))
	if len(symbols) == 0 {
		for _, tick := range s.ticks {
			ticks = append(ticks, tick)
		}
	} else {
		for _, symbol := range symbols {
			if tick, ok := s.ticks[symbol]; ok {
				ticks = append(ticks, tick)
			}
		}
	}
	sort.SliceStable(ticks, func(i, j int) bool { return ticks[i].Symbol < ticks[j].Symbol })
	return marketfeed.TickSnapshot{
		Connected: s.connected,
		BridgeURL: s.cfg.WSURL,
		Source:    s.market.Feed,
		Ticks:     ticks,
		UpdatedAt: s.updatedAt,
		LastError: s.lastErr,
	}
}

// TicksSince returns retained ticks after sinceMS (alert watcher/evaluator).
// A symbol stays hidden while its post-reconnect backfill is outstanding.
func (s *Service) TicksSince(symbols []string, sinceMS int64) marketfeed.TickSnapshot {
	names := s.feedSymbols(symbols)
	s.markSticky(names, true)

	s.mu.RLock()
	defer s.mu.RUnlock()
	now := time.Now()
	ticks := make([]marketfeed.Tick, 0)
	for symbol, history := range s.tickHistory {
		if len(names) > 0 && !containsString(names, symbol) {
			continue
		}
		if deadline, ok := s.backfillPending[symbol]; ok && now.Before(deadline) {
			continue
		}
		ticks = append(ticks, marketfeed.TicksAfter(history, sinceMS)...)
	}
	marketfeed.SortTicksByCursor(ticks)
	return marketfeed.TickSnapshot{
		Connected: s.connected,
		BridgeURL: s.cfg.WSURL,
		Source:    s.market.Feed,
		Ticks:     ticks,
		UpdatedAt: s.updatedAt,
		LastError: s.lastErr,
	}
}

func containsString(values []string, value string) bool {
	for _, item := range values {
		if item == value {
			return true
		}
	}
	return false
}

// markSticky keeps trade streams for REST/alert readers; replay symbols are
// also backfilled after reconnects.
func (s *Service) markSticky(symbols []string, replay bool) {
	names := s.feedSymbols(symbols)
	if len(names) == 0 {
		return
	}
	now := time.Now()
	changed := false
	s.mu.Lock()
	for _, symbol := range names {
		if !s.knownSymbolLocked(symbol) {
			continue
		}
		if _, ok := s.stickyTrades[symbol]; !ok {
			changed = true
		}
		s.stickyTrades[symbol] = now
		if replay {
			if _, ok := s.replay[symbol]; !ok {
				changed = true
			}
			s.replay[symbol] = struct{}{}
		}
	}
	s.mu.Unlock()
	if changed {
		s.requestSync()
	}
}

// --------------------------------------------------------- hub (HubSource)

func (s *Service) RegisterTickSubscriber() *marketfeed.Subscriber {
	return s.hub.Register()
}

func (s *Service) streamStatusLocked() marketfeed.TickStreamMessage {
	return marketfeed.TickStreamMessage{
		Type:      "status",
		Connected: s.connected,
		Source:    s.market.Feed,
		UpdatedAt: s.updatedAt,
		LastError: s.lastErr,
	}
}

func (s *Service) StreamStatus() marketfeed.TickStreamMessage {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.streamStatusLocked()
}

func (s *Service) StreamSnapshot(symbols []string) marketfeed.TickStreamMessage {
	snapshot := s.ticksCached(symbols)
	return marketfeed.TickStreamMessage{
		Type:      "snapshot",
		Connected: snapshot.Connected,
		Source:    s.market.Feed,
		Symbols:   symbols,
		Ticks:     snapshot.Ticks,
		UpdatedAt: snapshot.UpdatedAt,
		LastError: snapshot.LastError,
	}
}

func (s *Service) StreamSymbolsChanged() {
	s.requestSync()
}

// ------------------------------------------------------------------ janitor

// runJanitor drops cached series and sticky streams nobody read for a while,
// so memory and upstream streams follow what users actually look at.
func (s *Service) runJanitor(ctx context.Context) {
	ticker := time.NewTicker(time.Minute)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			s.prune(time.Now())
		}
	}
}

func (s *Service) prune(now time.Time) {
	changed := false
	browser := make(map[string]struct{})
	for _, symbol := range s.hub.Symbols() {
		browser[s.FeedSymbol(symbol)] = struct{}{}
	}
	s.mu.Lock()
	for key, entry := range s.series {
		if now.Sub(entry.wantedAt) > seriesTTL {
			delete(s.series, key)
			changed = true
		}
	}
	for symbol, at := range s.stickyTrades {
		if now.Sub(at) > streamTTL {
			delete(s.stickyTrades, symbol)
			delete(s.replay, symbol)
			changed = true
		}
	}
	// Retained ticks follow the streams: a symbol nobody streams any more
	// would otherwise keep up to MaxRetainedTicksPerSymbol ticks forever.
	unread := func(symbol string) bool {
		_, sticky := s.stickyTrades[symbol]
		_, open := browser[symbol]
		return !sticky && !open
	}
	for symbol := range s.tickHistory {
		if unread(symbol) {
			delete(s.tickHistory, symbol)
		}
	}
	for symbol := range s.ticks {
		if unread(symbol) {
			delete(s.ticks, symbol)
		}
	}
	s.mu.Unlock()
	if changed {
		s.requestSync()
	}
}
