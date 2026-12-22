package brokerfeed

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/gorilla/websocket"
	"github.com/marketlens/backend/internal/marketfeed"
	"github.com/rs/zerolog/log"
)

const (
	defaultReconnectMin = time.Second
	defaultReconnectMax = 30 * time.Second

	// Cold MT5 symbols can spend several seconds downloading recent history
	// after the first copy_rates_from request. Keep the WebSocket request budget
	// above the Python retry window so the first chart load does not return an
	// empty history while the terminal is still warming the cache.
	defaultHistoryRequestTimeout = 60 * time.Second
	defaultHistoryHTTPTimeout    = 70 * time.Second
	defaultHistoryConcurrency    = 1
	maxHistoryConcurrency        = 8
)

var firstPaintHistoryLimits = map[string]int{
	"1m":  300,
	"3m":  300,
	"5m":  300,
	"15m": 240,
	"30m": 200,
	"1H":  180,
	"2H":  160,
	"4H":  120,
	"1D":  90,
	"1W":  52,
	"1M":  24,
}

// Config controls the API's connection to one broker sidecar (MT5, FXCM...).
// Every sidecar speaks the same bridge protocol (symbols, tick, history,
// ticks_backfill, market_status in; stream.set, history.request,
// history.cancel, ticks.backfill out), so every broker gets the same caches,
// coverage, freshness proofs, single-flight reads and tick backfill.
type Config struct {
	// Feed is the API segment and source name (/api/v1/<Feed>/...); "mt5"
	// when empty.
	Feed string
	// Label names the broker in errors and logs ("MT5", "FXCM").
	Label string
	// MarketStatusSource names session observations that carry no source;
	// "mt5-mql5-session" for MT5, "<feed>-session" otherwise.
	MarketStatusSource string
	Enabled            bool
	BridgeURL          string
	DialTimeout        time.Duration
	ReadLimitBytes     int64
	ReconnectMin       time.Duration
	ReconnectMax       time.Duration
	// HistoryConcurrency is how many history reads the sidecar runs at once
	// (its feed_workers pool): 1 for MT5 (MetaTrader5 is single-threaded), the
	// FXCM sidecar's FXCM_HISTORY_WORKERS. 0 means 1.
	HistoryConcurrency int
	// OnTickBackfill runs after the sidecar answered a tick backfill, so the
	// alert evaluator replays the gap now (alertworker.Scheduler.Kick).
	OnTickBackfill func()
}

// Service owns one reconnecting WebSocket client and an in-memory copy of the
// latest symbol catalog. It is read-mostly: HTTP handlers should only call
// Snapshot(), never touch the socket directly.
type Service struct {
	cfg Config

	mu                 sync.RWMutex
	connected          bool
	source             string
	marketStatusSource string
	count              int
	streamSymbols      []string
	symbols            []Symbol
	ticks              map[string]Tick
	tickHistory        map[string][]Tick
	marketStatuses     map[string]MarketStatus
	history            map[string][]Candle
	historyPages       map[string]marketfeed.PageCoverages
	backgroundRefresh  map[string]*backgroundHistoryRefresh
	historyVerified    map[string]historyVerification
	latestCoverage     map[string]*marketfeed.LatestCoverage
	conn               *websocket.Conn
	writeMu            sync.Mutex
	pendingHistory     map[string]chan HistoryMessage
	historyFlights     map[string]*historyFlight
	historySlots       chan struct{}
	// historySeq numbers bridge history requests. A clock id collided once
	// reads ran in parallel (Windows time.Now ticks are coarse): the second
	// request replaced the first in pendingHistory, which then waited the
	// full 60 s request timeout.
	historySeq    atomic.Uint64
	stickyStream  map[string]struct{}
	streamSetSent bool
	lastStreamSet string
	// streamedSince: when (unix ms) each symbol joined the stream set sent on
	// this connection. A held tick proves MT5's newest tick only while its
	// symbol streams and it arrived after that moment (the bridge sends the
	// current tick of every added symbol). The last tick of a symbol nobody
	// streams any more says nothing about the bars that opened since.
	streamedSince  map[string]int64
	hub            *marketfeed.Hub
	updatedAt      time.Time
	lastErr        string
	startOnce      sync.Once
	reconnectMin   time.Duration
	reconnectMax   time.Duration
	readLimitBytes int64
	// backfilled: symbols whose missed ticks were requested on this
	// connection. backfillPending: symbol -> deadline while that answer is
	// outstanding (TicksSince hides the symbol until then).
	backfilled      map[string]struct{}
	backfillPending map[string]time.Time
	backfillTimeout time.Duration
	// backfillFrom: each symbol's last tick time when this connection opened,
	// where its gap starts. Live ticks streamed since (a chart or watchlist
	// can stream a symbol before an alert reads it) must not move that start.
	backfillFrom map[string]int64
	// replayStream: symbols read through TicksSince (alert watcher and
	// evaluator). Only those are backfilled; chart and watchlist quotes are not.
	replayStream map[string]struct{}
	// openedSymbols: symbols users read and when (the warmer reaches them first).
	// lastUserHistoryAt: when a user read last reached MT5 (warmer yields).
	openedSymbols     map[string]time.Time
	lastUserHistoryAt time.Time
	// stockDays: regular sessions of US stocks (stock_days.go).
	stockDays map[string]*stockDaySeries
}

type historyFlight struct {
	done    chan struct{}
	msg     HistoryMessage
	err     error
	cancel  context.CancelFunc
	waiters int
}

// backgroundHistoryRefresh tracks the non-blocking revalidation started after
// serving a stale first paint. An explicit browser refresh has stronger
// freshness semantics and cancels this best-effort request before starting its
// own read-through, even when the two requests use different limits.
type backgroundHistoryRefresh struct {
	cancel context.CancelFunc
	// done closes when the read ended, after its window is in the cache.
	done chan struct{}
}

// historyVerification is the bridge's proof (checked against MT5's own newest
// tick) that the latest window held the current bar at `at`. Service keeps one
// per series key and uses it while the API holds no streamed tick.
type historyVerification struct {
	at      time.Time
	minimum int64
}

func NewService(cfg Config) *Service {
	if cfg.Feed == "" {
		cfg.Feed = "mt5"
	}
	if cfg.Label == "" {
		cfg.Label = strings.ToUpper(cfg.Feed)
	}
	if cfg.MarketStatusSource == "" {
		cfg.MarketStatusSource = cfg.Feed + "-session"
		if cfg.Feed == "mt5" {
			cfg.MarketStatusSource = "mt5-mql5-session"
		}
	}
	reconnectMin := cfg.ReconnectMin
	if reconnectMin <= 0 {
		reconnectMin = defaultReconnectMin
	}
	reconnectMax := cfg.ReconnectMax
	if reconnectMax <= 0 {
		reconnectMax = defaultReconnectMax
	}
	readLimit := cfg.ReadLimitBytes
	if readLimit <= 0 {
		readLimit = 8 * 1024 * 1024
	}
	s := &Service{
		cfg:                cfg,
		reconnectMin:       reconnectMin,
		reconnectMax:       reconnectMax,
		readLimitBytes:     readLimit,
		source:             cfg.Feed,
		marketStatusSource: cfg.MarketStatusSource,
		ticks:              make(map[string]Tick),
		tickHistory:        make(map[string][]Tick),
		marketStatuses:     make(map[string]MarketStatus),
		history:            make(map[string][]Candle),
		historyPages:       make(map[string]marketfeed.PageCoverages),
		backgroundRefresh:  make(map[string]*backgroundHistoryRefresh),
		historyVerified:    make(map[string]historyVerification),
		latestCoverage:     make(map[string]*marketfeed.LatestCoverage),
		pendingHistory:     make(map[string]chan HistoryMessage),
		historyFlights:     make(map[string]*historyFlight),
		historySlots:       make(chan struct{}, historyConcurrency(cfg.HistoryConcurrency)),
		stickyStream:       make(map[string]struct{}),
		streamedSince:      make(map[string]int64),
		backfilled:         make(map[string]struct{}),
		backfillPending:    make(map[string]time.Time),
		backfillFrom:       make(map[string]int64),
		backfillTimeout:    defaultTickBackfillTimeout,
		replayStream:       make(map[string]struct{}),
		openedSymbols:      make(map[string]time.Time),
		stockDays:          make(map[string]*stockDaySeries),
	}
	s.hub = marketfeed.NewHub(cfg.Feed, s)
	return s
}

func (s *Service) Start(ctx context.Context) {
	if !s.cfg.Enabled {
		s.setError(s.cfg.Label + " stream API disabled")
		return
	}
	if s.cfg.BridgeURL == "" {
		s.setError(s.cfg.Label + " bridge URL is empty")
		return
	}
	s.startOnce.Do(func() {
		go s.run(ctx)
	})
}

func (s *Service) Snapshot() Snapshot {
	s.mu.RLock()
	defer s.mu.RUnlock()

	symbols := append([]Symbol(nil), s.symbols...)
	streamSymbols := append([]string(nil), s.streamSymbols...)
	return Snapshot{
		Connected:     s.connected,
		BridgeURL:     s.cfg.BridgeURL,
		Source:        s.source,
		Count:         s.count,
		StreamSymbols: streamSymbols,
		Symbols:       symbols,
		UpdatedAt:     s.updatedAt,
		LastError:     s.lastErr,
	}
}

func (s *Service) Ticks(symbols []string) TickSnapshot {
	s.ensureStreamSymbols(symbols)
	return s.ticksCached(symbols)
}

func (s *Service) ticksCached(symbols []string) TickSnapshot {
	s.mu.RLock()
	defer s.mu.RUnlock()

	ticks := make([]Tick, 0, len(s.ticks))
	if len(symbols) == 0 {
		for _, tick := range s.ticks {
			ticks = append(ticks, tick)
		}
	} else {
		seen := make(map[string]struct{}, len(symbols))
		for _, symbol := range symbols {
			resolved := resolveCachedSymbolLocked(marketfeed.NormalizeSymbol(symbol), s.symbols, s.ticks)
			if resolved == "" {
				continue
			}
			if _, ok := seen[resolved]; ok {
				continue
			}
			seen[resolved] = struct{}{}
			if tick, ok := s.ticks[resolved]; ok {
				ticks = append(ticks, tick)
			}
		}
	}

	sort.SliceStable(ticks, func(i, j int) bool {
		return ticks[i].Symbol < ticks[j].Symbol
	})

	return TickSnapshot{
		Connected: s.connected,
		BridgeURL: s.cfg.BridgeURL,
		Source:    s.source,
		Ticks:     ticks,
		UpdatedAt: s.updatedAt,
		LastError: s.lastErr,
	}
}

func (s *Service) TicksSince(symbols []string, sinceMS int64) TickSnapshot {
	s.markReplaySymbols(symbols)
	s.ensureStreamSymbols(symbols)

	s.mu.RLock()
	defer s.mu.RUnlock()

	requested := make(map[string]struct{}, len(symbols))
	hasRequestedSymbol := false
	for _, symbol := range symbols {
		normalized := marketfeed.NormalizeSymbol(symbol)
		if normalized == "" {
			continue
		}
		hasRequestedSymbol = true
		resolved := resolveCachedHistorySymbolLocked(
			normalized,
			s.symbols,
			s.tickHistory,
		)
		if resolved != "" {
			requested[resolved] = struct{}{}
		}
	}
	ticks := make([]Tick, 0)
	now := time.Now()
	for symbol, history := range s.tickHistory {
		if hasRequestedSymbol {
			if _, ok := requested[symbol]; !ok {
				continue
			}
		}
		if s.backfillPendingLocked(symbol, now) {
			continue
		}
		for _, tick := range history {
			if marketfeed.TickCursorMS(tick) > sinceMS {
				ticks = append(ticks, tick)
			}
		}
	}
	marketfeed.SortTicksByCursor(ticks)
	return TickSnapshot{
		Connected: s.connected,
		BridgeURL: s.cfg.BridgeURL,
		Source:    s.source,
		Ticks:     ticks,
		UpdatedAt: s.updatedAt,
		LastError: s.lastErr,
	}
}

// MarketStatuses returns the latest broker-provided session observations. The
// method is cache-only: requesting a symbol may ask the bridge to start
// streaming it, but the HTTP response never blocks waiting for MT5. Until an
// observation arrives, and whenever the bridge is disconnected or an
// observation expires, the state is explicitly unknown.
func (s *Service) MarketStatuses(symbols []string) MarketStatusSnapshot {
	return s.marketStatusSnapshot(symbols, true)
}

func (s *Service) marketStatusesCached(symbols []string) MarketStatusSnapshot {
	return s.marketStatusSnapshot(symbols, false)
}

func (s *Service) marketStatusSnapshot(symbols []string, ensureStream bool) MarketStatusSnapshot {
	requestedAll := len(symbols) == 0
	requested := marketfeed.NormalizeSymbols(symbols)
	if ensureStream && len(requested) > 0 {
		s.ensureStreamSymbols(requested)
	}

	s.mu.RLock()
	connected := s.connected
	source := marketfeed.FirstNonEmpty(s.marketStatusSource, s.cfg.MarketStatusSource)
	updatedAt := s.updatedAt
	lastErr := s.lastErr
	now := time.Now().UTC().Unix()

	if requestedAll {
		requested = make([]string, 0, len(s.marketStatuses))
		for symbol := range s.marketStatuses {
			requested = append(requested, symbol)
		}
		sort.Strings(requested)
	}

	sessions := make([]MarketStatus, 0, len(requested))
	for _, symbol := range requested {
		status, ok := s.marketStatuses[symbol]
		if !ok {
			reason := "status_missing"
			if !connected {
				reason = "bridge_disconnected"
			}
			status = unknownMarketStatus(symbol, reason)
		} else {
			status = marketStatusForSnapshot(status, connected, now)
		}
		if status.Source == "" {
			status.Source = source
		}
		sessions = append(sessions, status)
	}
	s.mu.RUnlock()

	return MarketStatusSnapshot{
		Connected: connected,
		BridgeURL: s.cfg.BridgeURL,
		Source:    source,
		Sessions:  sessions,
		UpdatedAt: updatedAt,
		LastError: lastErr,
	}
}

func (s *Service) ensureStreamSymbols(symbols []string) {
	s.mu.Lock()
	for _, symbol := range marketfeed.NormalizeSymbols(symbols) {
		s.stickyStream[symbol] = struct{}{}
	}
	s.mu.Unlock()
	s.syncStreamSymbols()
}

// syncBrowserStreamSymbols updates the bridge's replaceable on-demand set.
// Sticky consumers such as REST tick snapshots remain included, while browser
// symbols disappear as soon as the last subscriber releases them.
func (s *Service) syncBrowserStreamSymbols() {
	s.syncStreamSymbols()
}

func (s *Service) syncStreamSymbols() {
	// Serialize snapshot construction with the write itself. A stale caller
	// must not overtake a newer subscription update and restore an older set.
	s.writeMu.Lock()
	defer s.writeMu.Unlock()

	s.mu.RLock()
	conn := s.conn
	connected := s.connected
	catalog := append([]Symbol(nil), s.symbols...)
	desired := make(map[string]struct{}, len(s.stickyStream))
	for symbol := range s.stickyStream {
		desired[symbol] = struct{}{}
	}
	replay := make([]string, 0, len(s.replayStream))
	for symbol := range s.replayStream {
		replay = append(replay, symbol)
	}
	for _, symbol := range s.hub.Symbols() {
		desired[symbol] = struct{}{}
	}
	s.mu.RUnlock()

	if !connected || conn == nil || len(catalog) == 0 {
		return
	}

	resolved := make([]string, 0, len(desired))
	seen := make(map[string]struct{}, len(desired))
	available := make(map[string]struct{}, len(catalog))
	for _, item := range catalog {
		available[marketfeed.NormalizeSymbol(item.Name)] = struct{}{}
	}
	for symbol := range desired {
		catalogSymbol := resolveCatalogSymbolLocked(symbol, catalog)
		if _, ok := available[catalogSymbol]; !ok {
			continue
		}
		if _, ok := seen[catalogSymbol]; ok {
			continue
		}
		seen[catalogSymbol] = struct{}{}
		resolved = append(resolved, catalogSymbol)
	}
	sort.Strings(resolved)
	streamSetKey := strings.Join(resolved, "\x00")
	replayResolved := make([]string, 0, len(replay))
	for _, symbol := range replay {
		catalogSymbol := resolveCatalogSymbolLocked(symbol, catalog)
		if _, ok := seen[catalogSymbol]; ok {
			replayResolved = append(replayResolved, catalogSymbol)
		}
	}
	sort.Strings(replayResolved)

	s.mu.Lock()
	if s.conn != conn || !s.connected {
		s.mu.Unlock()
		return
	}
	if s.streamSetSent && s.lastStreamSet == streamSetKey {
		s.mu.Unlock()
		// Already streamed (for example a watchlist quote) before an alert
		// consumer started replaying it: backfill it once now.
		s.requestTickBackfillLocked(conn, replayResolved)
		return
	}
	s.streamSetSent = true
	s.lastStreamSet = streamSetKey
	s.noteStreamedSymbolsLocked(resolved, time.Now().UTC().UnixMilli())
	s.mu.Unlock()

	payload := map[string]any{
		"type":    "stream.set",
		"symbols": resolved,
	}
	err := conn.WriteJSON(payload)
	if err != nil {
		s.mu.Lock()
		if s.conn == conn && s.lastStreamSet == streamSetKey {
			s.streamSetSent = false
		}
		s.mu.Unlock()
		log.Warn().Err(err).Strs("symbols", resolved).Str("feed", s.cfg.Feed).Msg("set bridge stream symbols")
		return
	}
	s.requestTickBackfillLocked(conn, replayResolved)
}

func (s *Service) History(ctx context.Context, symbol, timeframe string, limit int, before int64, refresh bool) HistorySnapshot {
	symbol = marketfeed.NormalizeSymbol(symbol)
	timeframe = marketfeed.NormalizeTimeframe(timeframe)
	limit = marketfeed.ClampLimit(limit)

	if symbol == "" || timeframe == "" {
		return HistorySnapshot{
			Connected: false,
			BridgeURL: s.cfg.BridgeURL,
			Source:    s.cfg.Feed,
			Symbol:    symbol,
			Timeframe: timeframe,
			Candles:   []Candle{},
			LastError: "symbol and timeframe are required",
		}
	}
	if bars, ok := s.sessionBarsOf(symbol, timeframe); ok {
		return s.sessionHistory(ctx, symbol, bars, limit, before, refresh)
	}
	if s.buildsStockBars(symbol, timeframe) {
		return s.stockHistory(ctx, symbol, timeframe, limit, before, refresh)
	}
	s.noteHistoryOpened(symbol)
	if refresh && before == 0 {
		// A stale ordinary read may have started a larger background
		// revalidation just before the browser's authoritative refresh. Do not
		// leave the single MT5 history slot occupied by that lower-priority
		// request; its response could otherwise arrive after this call and make
		// the forming bar regress.
		s.cancelBackgroundHistoryRefresh(symbol, timeframe)
	}

	// Serve known data immediately for ordinary (non-refresh) reads. An explicit
	// refresh request is a synchronous read-through: callers using
	// `refresh=true` must not receive a stale window while MT5 is being refreshed.
	// Older pagination also waits for MT5 because returning a stale page would
	// duplicate the current viewport instead of extending the left edge.
	// A strict-before page uses only recorded coverage below. Avoid sorting
	// and copying the entire merged cache for a window we cannot trust.
	var candles []Candle
	if before <= 0 {
		candles = s.cachedHistory(symbol, timeframe, limit, before)
	}
	if before > 0 {
		if coverage, ok := s.cachedHistoryPage(symbol, timeframe, before, limit); ok {
			pageCandles, hasMore := s.cachedHistoryPageCandles(symbol, timeframe, coverage, limit)
			snapshot := s.historySnapshot(symbol, timeframe, pageCandles, "")
			snapshot.HasMore = hasMore
			return snapshot
		}
		if page, ok := s.pageFromLatest(symbol, timeframe, before, limit); ok {
			more := true
			snapshot := s.historySnapshot(symbol, timeframe, page, "")
			snapshot.HasMore = &more
			return snapshot
		}
	} else if len(candles) > 0 && !refresh {
		// Serve memory only when it holds the complete latest window: the
		// cache also keeps short reads (a 6-bar daily-change quote, the 5-bar
		// refresh of an open chart), older pages and Go-to windows.
		window, complete := s.cachedLatestWindow(symbol, timeframe, limit)
		if len(window) > 0 {
			candles = window
		}
		freshnessKnown, stale, _, _ := s.historyFreshness(symbol, timeframe, candles)
		if complete && freshnessKnown && !stale {
			candles = s.withStreamedTick(symbol, timeframe, candles)
			snapshot := s.historySnapshot(symbol, timeframe, candles, "")
			s.annotateSnapshotFreshness(&snapshot, symbol, timeframe, candles)
			snapshot.RefreshPending = s.backgroundHistoryRefreshPending(symbol, timeframe)
			return snapshot
		}
		// Keep the chart responsive while MT5 warms or refreshes rates. The
		// background request updates the Go cache; the next frontend refresh
		// receives fresh bars without making this HTTP call wait behind the
		// single-threaded MT5 history bridge.
		s.refreshHistoryAsync(symbol, timeframe, limit, before)
		snapshot := s.historySnapshot(symbol, timeframe, candles, "")
		snapshot.Stale = freshnessKnown && stale
		snapshot.RefreshPending = true
		s.annotateSnapshotFreshness(&snapshot, symbol, timeframe, candles)
		return snapshot
	}

	requestLimit := limit
	if before == 0 && !refresh && len(candles) == 0 {
		requestLimit = firstPaintHistoryLimit(timeframe, limit)
	}
	s.noteUserHistoryRequest()
	msg, err := s.requestHistory(ctx, symbol, timeframe, requestLimit, before, 0, refresh)
	if err != nil {
		if candles := s.cachedHistory(symbol, timeframe, limit, before); before == 0 && len(candles) > 0 {
			snapshot := s.historySnapshot(symbol, timeframe, candles, err.Error())
			snapshot.Stale = true
			s.annotateSnapshotFreshness(&snapshot, symbol, timeframe, candles)
			return snapshot
		}
		snapshot := s.historySnapshot(symbol, timeframe, []Candle{}, err.Error())
		snapshot.Stale = refresh
		snapshot.HasMore = nil
		return snapshot
	}
	if msg.Error != "" {
		if candles := s.cachedHistory(symbol, timeframe, limit, before); before == 0 && len(candles) > 0 {
			snapshot := s.historySnapshot(symbol, timeframe, candles, msg.Error)
			snapshot.Stale = true
			s.annotateSnapshotFreshness(&snapshot, symbol, timeframe, candles)
			return snapshot
		}
		snapshot := s.historySnapshot(symbol, timeframe, []Candle{}, msg.Error)
		snapshot.Stale = refresh
		snapshot.HasMore = msg.HasMore
		return snapshot
	}

	normalized := marketfeed.NormalizeCandles(msg.Candles)
	if before > 0 && len(normalized) > 0 {
		s.recordHistoryPage(symbol, timeframe, before, limit, normalized, msg.HasMore)
	}
	if len(normalized) == 0 && before == 0 {
		fallback := s.cachedHistory(symbol, timeframe, limit, 0)
		message := s.cfg.Label + " returned no latest history candles"
		snapshot := s.historySnapshot(symbol, timeframe, fallback, message)
		snapshot.Stale = true
		snapshot.RefreshExhausted = refresh || msg.RefreshExhausted
		s.applyMessageFreshness(&snapshot, msg, symbol, timeframe, fallback)
		return snapshot
	}

	resultCandles := marketfeed.LimitCandles(normalized, limit, before)
	snapshot := s.historySnapshot(
		symbol,
		timeframe,
		resultCandles,
		"",
	)
	snapshot.HasMore = marketfeed.CloneBool(msg.HasMore)
	s.applyMessageFreshness(&snapshot, msg, symbol, timeframe, resultCandles)
	if before == 0 && !refresh && requestLimit < limit {
		// A cold native timeframe can make MT5 download/build its entire series
		// before returning. Request only enough bars to paint a useful viewport,
		// then fill the caller's complete countBack window on the existing
		// single-flight background path. Repeated HTTP polls keep serving the
		// seed from memory and never enqueue duplicate MT5 work.
		snapshot.RefreshPending = true
		s.refreshHistoryAsync(symbol, timeframe, limit, 0)
	}
	if before == 0 && !s.historyMessageIsAuthoritative(msg, symbol, timeframe, resultCandles) {
		stale := s.historyMessageIsStale(msg, symbol, timeframe, resultCandles)
		snapshot.Stale = stale
		snapshot.RefreshExhausted = msg.RefreshExhausted
		if refresh {
			fallback := s.cachedHistory(symbol, timeframe, limit, 0)
			if len(fallback) > 0 {
				snapshot.Candles = s.openMarketCandles(symbol, timeframe, fallback)
			}
			if stale {
				snapshot.LastError = s.cfg.Label + " history refresh did not reach the current " + timeframe + " bar"
			} else {
				snapshot.LastError = s.cfg.Label + " history refresh could not verify the current " + timeframe + " bar"
			}
		} else {
			snapshot.RefreshPending = true
			s.refreshHistoryAsync(symbol, timeframe, limit, 0)
		}
	}
	return snapshot
}

// CachedHistory returns only the in-memory backend window and never starts,
// joins, cancels, or waits for a native MT5 history request. Replay uses this
// read to make visible-chart activation an O(memory) operation before deciding
// whether a strict-before deep-history request is actually necessary.
func (s *Service) CachedHistory(symbol, timeframe string, limit int, before int64) HistorySnapshot {
	symbol = marketfeed.NormalizeSymbol(symbol)
	timeframe = marketfeed.NormalizeTimeframe(timeframe)
	limit = marketfeed.ClampLimit(limit)
	if symbol == "" || timeframe == "" {
		return HistorySnapshot{
			Connected: false,
			BridgeURL: s.cfg.BridgeURL,
			Source:    s.cfg.Feed,
			Symbol:    symbol,
			Timeframe: timeframe,
			Candles:   []Candle{},
			LastError: "symbol and timeframe are required",
		}
	}
	if bars, ok := s.sessionBarsOf(symbol, timeframe); ok {
		return s.sessionCachedHistory(symbol, bars, limit, before)
	}
	if s.buildsStockBars(symbol, timeframe) {
		return s.stockCachedHistory(symbol, timeframe, limit, before)
	}
	candles := s.cachedHistory(symbol, timeframe, limit, before)
	snapshot := s.historySnapshot(symbol, timeframe, candles, "")
	snapshot.RefreshPending = s.backgroundHistoryRefreshPending(symbol, timeframe)
	s.annotateSnapshotFreshness(&snapshot, symbol, timeframe, candles)
	return snapshot
}

func (s *Service) HistoryAround(
	ctx context.Context,
	symbol, timeframe string,
	limit int,
	requestedTime int64,
) HistorySnapshot {
	symbol = marketfeed.NormalizeSymbol(symbol)
	timeframe = marketfeed.NormalizeTimeframe(timeframe)
	limit = marketfeed.ClampLimit(limit)

	if symbol == "" || timeframe == "" || requestedTime <= 0 {
		return HistorySnapshot{
			Connected:     false,
			BridgeURL:     s.cfg.BridgeURL,
			Source:        s.cfg.Feed,
			Symbol:        symbol,
			Timeframe:     timeframe,
			Candles:       []Candle{},
			RequestedTime: requestedTime,
			LastError:     "symbol, timeframe, and a positive time are required",
		}
	}
	if bars, ok := s.sessionBarsOf(symbol, timeframe); ok {
		return s.sessionHistoryAround(ctx, symbol, bars, limit, requestedTime)
	}
	if s.buildsStockBars(symbol, timeframe) {
		return s.stockHistoryAround(ctx, symbol, timeframe, limit, requestedTime)
	}

	s.noteHistoryOpened(symbol)
	s.noteUserHistoryRequest()
	msg, err := s.requestHistory(ctx, symbol, timeframe, limit, 0, requestedTime, false)
	if err != nil {
		snapshot := s.historySnapshot(symbol, timeframe, []Candle{}, err.Error())
		snapshot.RequestedTime = requestedTime
		return snapshot
	}
	if msg.Error != "" {
		snapshot := s.historySnapshot(symbol, timeframe, []Candle{}, msg.Error)
		snapshot.RequestedTime = requestedTime
		return snapshot
	}

	candles, resolvedTime := marketfeed.LimitCandlesAround(msg.Candles, limit, requestedTime)
	if resolvedTime == 0 {
		snapshot := s.historySnapshot(
			symbol,
			timeframe,
			candles,
			s.cfg.Label+" returned no candle at or after the requested time",
		)
		snapshot.RequestedTime = requestedTime
		return snapshot
	}
	snapshot := s.historySnapshot(symbol, timeframe, candles, "")
	snapshot.RequestedTime = requestedTime
	snapshot.ResolvedTime = resolvedTime
	return snapshot
}

func (s *Service) run(ctx context.Context) {
	backoff := s.reconnectMin
	for ctx.Err() == nil {
		conn, err := s.dial(ctx)
		if err != nil {
			s.setDisconnected(fmt.Sprintf("dial %s bridge: %v", s.cfg.Label, err))
			if !marketfeed.SleepContext(ctx, backoff) {
				return
			}
			backoff = s.nextBackoff(backoff)
			continue
		}

		backoff = s.reconnectMin
		s.setConnected()
		s.setConn(conn)
		if err := s.readLoop(ctx, conn); err != nil && ctx.Err() == nil {
			s.setDisconnected(fmt.Sprintf("read %s bridge: %v", s.cfg.Label, err))
		}
		s.clearConn(conn)
		_ = conn.Close()

		if ctx.Err() != nil {
			return
		}
		if !marketfeed.SleepContext(ctx, backoff) {
			return
		}
		backoff = s.nextBackoff(backoff)
	}
}

func (s *Service) dial(ctx context.Context) (*websocket.Conn, error) {
	dialer := websocket.Dialer{
		HandshakeTimeout: s.cfg.DialTimeout,
		Proxy:            http.ProxyFromEnvironment,
	}
	conn, _, err := dialer.DialContext(ctx, s.cfg.BridgeURL, nil)
	if err != nil {
		return nil, err
	}
	conn.SetReadLimit(s.readLimitBytes)
	return conn, nil
}

func (s *Service) readLoop(ctx context.Context, conn *websocket.Conn) error {
	closeDone := make(chan struct{})
	go func() {
		select {
		case <-ctx.Done():
			deadline := time.Now().Add(time.Second)
			_ = conn.WriteControl(
				websocket.CloseMessage,
				websocket.FormatCloseMessage(websocket.CloseNormalClosure, "shutdown"),
				deadline,
			)
			_ = conn.Close()
		case <-closeDone:
		}
	}()
	defer close(closeDone)

	for {
		_, payload, err := conn.ReadMessage()
		if err != nil {
			return err
		}

		var header inboundMessage
		if err := json.Unmarshal(payload, &header); err != nil {
			return fmt.Errorf("decode %s message header: %w", s.cfg.Label, err)
		}
		switch header.Type {
		case "symbols":
			var catalog SymbolCatalog
			if err := json.Unmarshal(payload, &catalog); err != nil {
				return fmt.Errorf("decode %s symbols: %w", s.cfg.Label, err)
			}
			s.applyCatalog(catalog)
		case "tick", "":
			var tick Tick
			if err := json.Unmarshal(payload, &tick); err != nil {
				return fmt.Errorf("decode %s tick: %w", s.cfg.Label, err)
			}
			s.applyTick(tick)
		case "ticks_backfill":
			var backfill tickBackfillMessage
			if err := json.Unmarshal(payload, &backfill); err != nil {
				return fmt.Errorf("decode %s tick backfill: %w", s.cfg.Label, err)
			}
			s.applyTickBackfill(backfill)
		case "history":
			var history HistoryMessage
			if err := json.Unmarshal(payload, &history); err != nil {
				return fmt.Errorf("decode %s history: %w", s.cfg.Label, err)
			}
			s.applyHistory(history)
		case "market_status":
			var status bridgeMarketStatusMessage
			if err := json.Unmarshal(payload, &status); err != nil {
				return fmt.Errorf("decode %s market status: %w", s.cfg.Label, err)
			}
			s.applyMarketStatuses(status)
		default:
			log.Debug().Str("feed", s.cfg.Feed).Str("type", header.Type).Msg("ignored bridge message")
		}
	}
}

func (s *Service) applyCatalog(catalog SymbolCatalog) {
	s.mu.Lock()
	s.connected = true
	s.lastErr = ""
	s.source = catalog.Source
	if s.source == "" {
		s.source = s.cfg.Feed
	}
	s.count = catalog.Count
	if s.count == 0 {
		s.count = len(catalog.Symbols)
	}
	s.streamSymbols = append([]string(nil), catalog.StreamSymbols...)
	s.symbols = append([]Symbol(nil), catalog.Symbols...)
	s.updatedAt = time.Now().UTC()
	count := s.count
	streamCount := len(s.streamSymbols)
	s.mu.Unlock()
	log.Info().
		Int("count", count).
		Int("stream_symbols", streamCount).
		Str("feed", s.cfg.Feed).Msg("loaded bridge symbol catalog")
	s.syncStreamSymbols()
}

func (s *Service) applyTick(tick Tick) {
	key := marketfeed.NormalizeSymbol(tick.Symbol)
	if key == "" {
		return
	}
	if tick.Source == "" {
		tick.Source = s.cfg.Feed
	}
	tick.Symbol = key
	if tick.ReceivedAt <= 0 {
		tick.ReceivedAt = time.Now().UTC().UnixMilli()
	}

	s.mu.Lock()
	s.connected = true
	s.lastErr = ""
	s.source = tick.Source
	s.ticks[key] = tick
	s.tickHistory[key] = marketfeed.RetainTick(s.tickHistory[key], tick)
	s.updatedAt = time.Now().UTC()
	updatedAt := s.updatedAt
	s.mu.Unlock()

	s.hub.Publish(key, TickStreamMessage{
		Type:      "tick",
		Connected: true,
		Source:    tick.Source,
		Tick:      &tick,
		UpdatedAt: updatedAt,
	})
}

func (s *Service) applyMarketStatuses(message bridgeMarketStatusMessage) {
	source := marketfeed.FirstNonEmpty(message.Source, s.cfg.MarketStatusSource)
	sessions := make([]MarketStatus, 0, len(message.Statuses))
	for _, item := range message.Statuses {
		status := normalizeMarketStatus(item.public())
		if status.Symbol == "" {
			continue
		}
		status.Source = source
		sessions = append(sessions, status)
	}

	updatedAt := time.Now().UTC()
	s.mu.Lock()
	s.connected = true
	s.lastErr = ""
	accepted := sessions[:0]
	for _, status := range sessions {
		current, exists := s.marketStatuses[status.Symbol]
		if exists && marketStatusIsOlder(status, current) {
			continue
		}
		s.marketStatuses[status.Symbol] = status
		accepted = append(accepted, status)
	}
	sessions = accepted
	if len(sessions) > 0 {
		s.marketStatusSource = source
	}
	s.updatedAt = updatedAt
	s.mu.Unlock()

	if len(sessions) == 0 {
		return
	}
	s.hub.Each(func(subscriber *TickSubscriber) {
		filtered := make([]MarketStatus, 0, len(sessions))
		for _, status := range sessions {
			if subscriber.Matches(status.Symbol) {
				filtered = append(filtered, status)
			}
		}
		if len(filtered) == 0 {
			return
		}
		subscriber.Enqueue(TickStreamMessage{
			Type:      "market_status",
			Connected: true,
			Source:    source,
			Sessions:  filtered,
			UpdatedAt: updatedAt,
		})
	})
}

func (s *Service) applyHistory(history HistoryMessage) {
	symbol := marketfeed.NormalizeSymbol(history.Symbol)
	timeframe := marketfeed.NormalizeTimeframe(history.Timeframe)
	if history.Source == "" {
		history.Source = s.cfg.Feed
	}
	history.Symbol = symbol
	history.Timeframe = timeframe
	history.Candles = marketfeed.NormalizeCandles(history.Candles)

	s.mu.Lock()
	// A request-scoped response is allowed to mutate the cache only while its
	// waiter is still registered. If the waiter timed out/cancelled, MT5 may
	// still deliver a late response after `history.cancel`; accepting it could
	// overwrite a newer authoritative candle with an older background value.
	// Push/preload history has no request id and remains accepted.
	pending := s.pendingHistory[history.RequestID]
	accepted := history.RequestID == "" || pending != nil
	if accepted && symbol != "" && timeframe != "" && history.Error == "" {
		key := historyKey(symbol, timeframe)
		if historyResponseNeedsConservativeMerge(history) {
			s.history[key] = mergeHistoryPreservingExisting(s.history[key], history.Candles)
		} else {
			s.history[key] = marketfeed.MergeCandles(s.history[key], history.Candles)
		}
		if history.RequestID == "" {
			// Pushed latest window (preload). Request responses record their
			// coverage in performHistoryRequest, which knows the request.
			s.recordPushedCoverageLocked(key, history.Candles)
		}
		if historyMessageVerifiesFreshness(history) {
			s.historyVerified[key] = historyVerification{
				at:      time.Now(),
				minimum: history.MinimumFreshBarTime,
			}
		}
		s.connected = true
		s.lastErr = ""
		s.source = history.Source
		s.updatedAt = time.Now().UTC()
	}
	if history.RequestID != "" {
		delete(s.pendingHistory, history.RequestID)
	}
	s.mu.Unlock()

	if pending != nil {
		select {
		case pending <- history:
		default:
		}
	}
}

// A stale/unknown MT5 response can contain older OHLC values for timestamps
// that are already cached from a newer read. Keep those existing values while
// still retaining genuinely new timestamps for first paint/recovery.
func historyResponseNeedsConservativeMerge(history HistoryMessage) bool {
	if history.RefreshExhausted || (history.Stale != nil && *history.Stale) {
		return true
	}
	if history.FreshnessKnown != nil && !*history.FreshnessKnown {
		return true
	}
	if history.FreshnessKnown != nil && *history.FreshnessKnown {
		if history.MinimumFreshBarTime <= 0 {
			return true
		}
		lastBar := history.LastBarTime
		if lastBar == 0 {
			for _, candle := range history.Candles {
				if candle.Time > lastBar {
					lastBar = candle.Time
				}
			}
		}
		return lastBar < history.MinimumFreshBarTime
	}
	return false
}

func mergeHistoryPreservingExisting(existing, incoming []Candle) []Candle {
	if len(existing) == 0 {
		return marketfeed.NormalizeCandles(incoming)
	}
	if len(incoming) == 0 {
		return marketfeed.NormalizeCandles(existing)
	}
	existingTimes := make(map[int64]struct{}, len(existing))
	for _, candle := range existing {
		existingTimes[candle.Time] = struct{}{}
	}
	newCandles := make([]Candle, 0, len(incoming))
	for _, candle := range incoming {
		if _, exists := existingTimes[candle.Time]; exists {
			continue
		}
		newCandles = append(newCandles, candle)
	}
	return marketfeed.MergeCandles(existing, newCandles)
}

func (s *Service) setConnected() {
	s.mu.Lock()
	s.connected = true
	s.lastErr = ""
	log.Info().Str("bridge", s.cfg.BridgeURL).Str("feed", s.cfg.Feed).Msg("connected to bridge")
	s.mu.Unlock()
	s.broadcastStreamStatus("")
}

func (s *Service) setConn(conn *websocket.Conn) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.conn = conn
	s.streamSetSent = false
	s.lastStreamSet = ""
	clear(s.streamedSince)
	clear(s.backfilled)
	clear(s.backfillPending)
	clear(s.backfillFrom)
	for symbol, history := range s.tickHistory {
		if last := marketfeed.LastTickTimeMSC(history); last > 0 {
			s.backfillFrom[symbol] = last
		}
	}
}

func (s *Service) clearConn(conn *websocket.Conn) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.conn == conn {
		s.conn = nil
		s.streamSetSent = false
		s.lastStreamSet = ""
		clear(s.streamedSince)
		clear(s.backfilled)
		clear(s.backfillPending)
	}
	for id, pending := range s.pendingHistory {
		delete(s.pendingHistory, id)
		close(pending)
	}
}

func (s *Service) cachedHistory(symbol, timeframe string, limit int, before int64) []Candle {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return marketfeed.LimitCandles(s.history[historyKey(symbol, timeframe)], limit, before)
}

func (s *Service) recordHistoryPage(
	symbol, timeframe string,
	before int64,
	limit int,
	candles []Candle,
	hasMore *bool,
) {
	key := historyKey(symbol, timeframe)
	s.mu.Lock()
	defer s.mu.Unlock()
	s.latestCoverage[key] = marketfeed.ExtendLatestCoverage(s.latestCoverage[key], before, candles)
	pages := s.historyPages[key]
	if pages == nil {
		pages = make(marketfeed.PageCoverages)
		s.historyPages[key] = pages
	}
	pages.Record(before, limit, candles, hasMore)
}

// cachedHistoryPage only trusts a cursor that was itself loaded from MT5. A
// merged cache may contain disjoint latest/Go-to islands, so newest>=before is
// not evidence that all candles immediately left of before were fetched.
func (s *Service) cachedHistoryPage(
	symbol, timeframe string,
	before int64,
	limit int,
) (marketfeed.PageCoverage, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.historyPages[historyKey(symbol, timeframe)].Lookup(before, limit)
}

// pageFromLatest answers a cursor nobody asked for before from the newest
// contiguous bars, e.g. the daily bars an indicator reads before a chart.
func (s *Service) pageFromLatest(symbol, timeframe string, before int64, limit int) ([]Candle, bool) {
	key := historyKey(symbol, timeframe)
	s.mu.RLock()
	defer s.mu.RUnlock()
	return marketfeed.PageFromLatest(s.history[key], s.latestCoverage[key], before, limit)
}

func (s *Service) cachedHistoryPageCandles(
	symbol, timeframe string,
	coverage marketfeed.PageCoverage,
	limit int,
) ([]Candle, *bool) {
	s.mu.RLock()
	cached := append([]Candle(nil), s.history[historyKey(symbol, timeframe)]...)
	s.mu.RUnlock()
	return marketfeed.PageFromCache(cached, coverage, limit)
}

// noteStreamedSymbolsLocked records when each symbol of a newly sent stream
// set started streaming; symbols that left the set lose their mark.
func (s *Service) noteStreamedSymbolsLocked(symbols []string, nowMS int64) {
	keep := make(map[string]struct{}, len(symbols))
	for _, symbol := range symbols {
		key := marketfeed.NormalizeSymbol(symbol)
		keep[key] = struct{}{}
		if _, ok := s.streamedSince[key]; !ok {
			s.streamedSince[key] = nowMS
		}
	}
	for key := range s.streamedSince {
		if _, ok := keep[key]; !ok {
			delete(s.streamedSince, key)
		}
	}
}

// liveTickLocked returns the held tick of a symbol only when it is MT5's
// newest tick: the symbol streams on this connection and the tick arrived
// after it joined the stream. A tick kept from an earlier stream (for example
// Friday's last tick of a symbol nobody opened since) would make a cached
// window that ends on Friday look current on Monday.
func (s *Service) liveTickLocked(symbol string) (Tick, bool) {
	tick, ok := s.ticks[symbol]
	if !ok {
		return Tick{}, false
	}
	since, streaming := s.streamedSince[symbol]
	if !streaming || tick.ReceivedAt < since {
		return Tick{}, false
	}
	return tick, true
}

func minimumFreshBarTime(tickTime int64, timeframe string) int64 {
	tfSec := marketfeed.TimeframeSeconds(timeframe)
	if tickTime <= 0 || tfSec <= 0 {
		return 0
	}
	if timeframe == "1M" {
		tick := time.Unix(tickTime, 0).UTC()
		monthStart := time.Date(tick.Year(), tick.Month(), 1, 0, 0, 0, 0, time.UTC)
		return monthStart.Add(-48 * time.Hour).Unix()
	}
	return tickTime - tfSec + 1
}

func (s *Service) historyFreshness(
	symbol, timeframe string,
	candles []Candle,
) (known bool, stale bool, lastBar, minimum int64) {
	for _, candle := range candles {
		if candle.Time > lastBar {
			lastBar = candle.Time
		}
	}
	s.mu.RLock()
	tick, ok := s.liveTickLocked(symbol)
	connected := s.connected
	verified, hasVerification := s.historyVerified[historyKey(symbol, timeframe)]
	s.mu.RUnlock()
	if !connected || marketfeed.TimeframeSeconds(timeframe) <= 0 {
		return false, false, lastBar, 0
	}
	if !ok || tick.Timestamp <= 0 {
		// No live tick (nobody streams the symbol, or its current tick has
		// not arrived yet). Trust the bridge's recent proof instead of
		// answering every read with another native refresh on the single MT5
		// history slot.
		if hasVerification && (time.Since(verified.at) < historyVerificationTTL(timeframe) ||
			(lastBar >= verified.minimum && barCurrentUntilNextOpen(timeframe, lastBar, time.Now()))) {
			return true, lastBar < verified.minimum, lastBar, verified.minimum
		}
		return false, false, lastBar, 0
	}
	minimum = minimumFreshBarTime(tick.Timestamp, timeframe)
	return true, lastBar < minimum, lastBar, minimum
}

// brokerClockMargin covers MT5 bar times, which are the broker's server clock
// written as UTC (UTC-12 to UTC+14): a bar that opens at T on that clock opens
// no earlier than T-14h in real time.
const brokerClockMargin = 14 * time.Hour

// barCurrentUntilNextOpen reports whether a weekly or monthly window whose
// newest bar the bridge proved current is still current at `now`: until the
// next bar can open. A warmed 1M/1W window otherwise lost its proof after 60 s
// and every first load of the symbol waited for a native refresh (~1.6 s on
// production) only to learn the same bar was still the newest.
func barCurrentUntilNextOpen(timeframe string, lastBar int64, now time.Time) bool {
	if lastBar <= 0 {
		return false
	}
	var next time.Time
	switch timeframe {
	case "1W":
		next = time.Unix(lastBar, 0).UTC().AddDate(0, 0, 7)
	case "1M":
		open := time.Unix(lastBar, 0).UTC()
		next = time.Date(open.Year(), open.Month()+1, 1, 0, 0, 0, 0, time.UTC)
	default:
		return false
	}
	return now.Before(next.Add(-brokerClockMargin))
}

// historyVerificationTTL bounds how long a bridge freshness proof stands in
// for a streamed tick: half a bar, between 15 s and 60 s. Each expiry costs at
// most one background refresh per series.
func historyVerificationTTL(timeframe string) time.Duration {
	ttl := time.Duration(marketfeed.TimeframeSeconds(timeframe)) * time.Second / 2
	if ttl < 15*time.Second {
		return 15 * time.Second
	}
	if ttl > 60*time.Second {
		return 60 * time.Second
	}
	return ttl
}

// historyMessageVerifiesFreshness reports whether a latest-window response
// carries the bridge's positive freshness proof (cursor pages never do).
func historyMessageVerifiesFreshness(history HistoryMessage) bool {
	if history.FreshnessKnown == nil || !*history.FreshnessKnown || history.MinimumFreshBarTime <= 0 {
		return false
	}
	if history.Stale != nil && *history.Stale {
		return false
	}
	if history.RequestedTime > 0 || history.RefreshExhausted || len(history.Candles) == 0 {
		return false
	}
	lastBar := history.LastBarTime
	if lastBar == 0 {
		for _, candle := range history.Candles {
			if candle.Time > lastBar {
				lastBar = candle.Time
			}
		}
	}
	return lastBar >= history.MinimumFreshBarTime
}

// historyIsFresh reports whether the cached candles include the bar containing
// the newest MT5 tick. Unknown freshness remains usable, but is never exposed as
// positive freshness evidence.
func (s *Service) historyIsFresh(symbol, timeframe string, candles []Candle) bool {
	known, stale, _, _ := s.historyFreshness(symbol, timeframe, candles)
	return !known || !stale
}

func (s *Service) annotateSnapshotFreshness(
	snapshot *HistorySnapshot,
	symbol, timeframe string,
	candles []Candle,
) {
	known, stale, lastBar, minimum := s.historyFreshness(symbol, timeframe, candles)
	snapshot.FreshnessKnown = marketfeed.CloneBool(&known)
	snapshot.LastBarTime = lastBar
	snapshot.MinimumFreshBarTime = minimum
	if known && stale {
		snapshot.Stale = true
	}
}

func (s *Service) applyMessageFreshness(
	snapshot *HistorySnapshot,
	msg HistoryMessage,
	symbol, timeframe string,
	candles []Candle,
) {
	if msg.FreshnessKnown == nil && msg.Stale == nil && msg.LastBarTime == 0 && msg.MinimumFreshBarTime == 0 {
		// During a rolling deploy an older bridge omits the freshness contract.
		// Add local evidence when a streamed tick exists; otherwise leave the
		// fields absent so legacy clients keep their prior behavior.
		known, stale, lastBar, minimum := s.historyFreshness(symbol, timeframe, candles)
		if known {
			snapshot.FreshnessKnown = marketfeed.CloneBool(&known)
			snapshot.LastBarTime = lastBar
			snapshot.MinimumFreshBarTime = minimum
			if stale {
				snapshot.Stale = true
			}
		}
	} else {
		snapshot.FreshnessKnown = marketfeed.CloneBool(msg.FreshnessKnown)
		snapshot.LastBarTime = msg.LastBarTime
		snapshot.MinimumFreshBarTime = msg.MinimumFreshBarTime
		if msg.Stale != nil && *msg.Stale {
			snapshot.Stale = true
		}
	}
	snapshot.RefreshExhausted = snapshot.RefreshExhausted || msg.RefreshExhausted
}

func (s *Service) historyMessageIsStale(
	msg HistoryMessage,
	symbol, timeframe string,
	candles []Candle,
) bool {
	if msg.FreshnessKnown != nil && *msg.FreshnessKnown && msg.MinimumFreshBarTime > 0 {
		lastBar := msg.LastBarTime
		if lastBar == 0 {
			for _, candle := range candles {
				if candle.Time > lastBar {
					lastBar = candle.Time
				}
			}
		}
		return lastBar < msg.MinimumFreshBarTime
	}
	if msg.Stale != nil {
		return *msg.Stale
	}
	return !s.historyIsFresh(symbol, timeframe, candles)
}

func (s *Service) historyMessageIsAuthoritative(
	msg HistoryMessage,
	symbol, timeframe string,
	candles []Candle,
) bool {
	if msg.FreshnessKnown != nil {
		if !*msg.FreshnessKnown {
			return false
		}
		lastBar := msg.LastBarTime
		if lastBar == 0 {
			for _, candle := range candles {
				if candle.Time > lastBar {
					lastBar = candle.Time
				}
			}
		}
		if msg.MinimumFreshBarTime <= 0 || lastBar < msg.MinimumFreshBarTime {
			return false
		}
		return msg.Stale == nil || !*msg.Stale
	}
	if msg.Stale != nil {
		return !*msg.Stale
	}
	known, stale, _, _ := s.historyFreshness(symbol, timeframe, candles)
	if known {
		return !stale
	}
	// A bridge predating the freshness fields has no explicit evidence. Keep
	// rolling-upgrade compatibility; the current bridge always sends known=false
	// when it cannot verify the latest window.
	return true
}

func (s *Service) historySnapshot(symbol, timeframe string, candles []Candle, err string) HistorySnapshot {
	candles = s.openMarketCandles(symbol, timeframe, candles)
	s.mu.RLock()
	defer s.mu.RUnlock()
	if candles == nil {
		candles = []Candle{}
	}
	return HistorySnapshot{
		Connected: s.connected,
		BridgeURL: s.cfg.BridgeURL,
		Source:    s.source,
		Symbol:    symbol,
		Timeframe: timeframe,
		Candles:   candles,
		UpdatedAt: s.updatedAt,
		LastError: marketfeed.FirstNonEmpty(err, s.lastErr),
	}
}

func (s *Service) requestHistory(
	ctx context.Context,
	symbol, timeframe string,
	limit int,
	before, around int64,
	refresh bool,
) (HistoryMessage, error) {
	key := historyRequestKey(symbol, timeframe, limit, before, around, refresh)
	flight, leader := s.joinHistoryFlight(key)
	if leader {
		requestCtx, cancel := context.WithTimeout(context.Background(), defaultHistoryRequestTimeout)
		s.mu.Lock()
		if s.historyFlights[key] == flight {
			flight.cancel = cancel
		}
		s.mu.Unlock()

		go func() {
			defer cancel()
			msg, err := s.performHistoryRequest(
				requestCtx,
				symbol,
				timeframe,
				limit,
				before,
				around,
				refresh,
			)
			s.finishHistoryFlight(key, flight, msg, err)
		}()
	}
	return s.waitForHistoryFlight(ctx, key, flight)
}

func (s *Service) waitForHistoryFlight(ctx context.Context, key string, flight *historyFlight) (HistoryMessage, error) {
	select {
	case <-flight.done:
		return flight.msg, flight.err
	case <-ctx.Done():
		s.leaveHistoryFlight(key, flight)
		return HistoryMessage{}, ctx.Err()
	}
}

func (s *Service) joinHistoryFlight(key string) (*historyFlight, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if flight := s.historyFlights[key]; flight != nil {
		flight.waiters++
		return flight, false
	}
	flight := &historyFlight{done: make(chan struct{}), waiters: 1}
	s.historyFlights[key] = flight
	return flight, true
}

func (s *Service) leaveHistoryFlight(key string, flight *historyFlight) {
	var cancel context.CancelFunc
	s.mu.Lock()
	if s.historyFlights[key] == flight {
		flight.waiters--
		if flight.waiters <= 0 {
			// Remove the abandoned flight immediately so a new active chart request
			// cannot join a canceled StrictMode/timeframe-switch request.
			delete(s.historyFlights, key)
			cancel = flight.cancel
		}
	}
	s.mu.Unlock()
	if cancel != nil {
		cancel()
	}
}

func (s *Service) finishHistoryFlight(key string, flight *historyFlight, msg HistoryMessage, err error) {
	flight.msg = msg
	flight.err = err
	close(flight.done)

	s.mu.Lock()
	if s.historyFlights[key] == flight {
		delete(s.historyFlights, key)
	}
	s.mu.Unlock()
}

func (s *Service) refreshHistoryAsync(symbol, timeframe string, limit int, before int64) {
	seriesKey := historyKey(symbol, timeframe)
	ctx, cancel := context.WithTimeout(context.Background(), defaultHistoryRequestTimeout)
	refresh := &backgroundHistoryRefresh{cancel: cancel, done: make(chan struct{})}
	s.mu.Lock()
	if existing := s.backgroundRefresh[seriesKey]; existing != nil {
		s.mu.Unlock()
		cancel()
		return
	}
	s.backgroundRefresh[seriesKey] = refresh
	s.mu.Unlock()

	go func() {
		defer cancel()
		defer func() {
			s.mu.Lock()
			if s.backgroundRefresh[seriesKey] == refresh {
				delete(s.backgroundRefresh, seriesKey)
			}
			s.mu.Unlock()
			close(refresh.done)
		}()
		if _, err := s.requestHistory(ctx, symbol, timeframe, limit, before, 0, true); err != nil {
			log.Debug().
				Err(err).
				Str("symbol", symbol).
				Str("timeframe", timeframe).
				Int("limit", limit).
				Int64("before", before).
				Str("feed", s.cfg.Feed).Msg("refresh bridge history")
		}
	}()
}

// AwaitHistoryFill waits for the background fill of a window, for at most
// maxWait, and reports whether the window can be read again now. A first read
// answers a short seed while the full window is on its way; waiting here saves
// the browser a second round trip. It holds no history slot.
func (s *Service) AwaitHistoryFill(ctx context.Context, symbol, timeframe string, maxWait time.Duration) bool {
	timer := time.NewTimer(maxWait)
	defer timer.Stop()
	for _, fill := range s.pendingFills(marketfeed.NormalizeSymbol(symbol), marketfeed.NormalizeTimeframe(timeframe)) {
		select {
		case <-fill.done:
		case <-timer.C:
			return false
		case <-ctx.Done():
			return false
		}
	}
	return true
}

// pendingFills are the background reads a window waits for: of the bars it is
// built from (4H of forex from 1H, days of stocks from half hours), and the
// older sessions of a stock.
func (s *Service) pendingFills(symbol, timeframe string) []*backgroundHistoryRefresh {
	fills := make([]*backgroundHistoryRefresh, 0, 2)
	if bars, ok := s.sessionBarsOf(symbol, timeframe); ok {
		timeframe = bars.source
	} else if s.buildsStockBars(symbol, timeframe) {
		timeframe = stockSourceTimeframe
		if fill := s.stockFill(symbol); fill != nil {
			fills = append(fills, fill)
		}
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	if refresh := s.backgroundRefresh[historyKey(symbol, timeframe)]; refresh != nil {
		fills = append(fills, refresh)
	}
	return fills
}

func (s *Service) cancelBackgroundHistoryRefresh(symbol, timeframe string) {
	seriesKey := historyKey(symbol, timeframe)
	s.mu.Lock()
	refresh := s.backgroundRefresh[seriesKey]
	if refresh != nil {
		delete(s.backgroundRefresh, seriesKey)
	}
	s.mu.Unlock()
	if refresh != nil && refresh.cancel != nil {
		refresh.cancel()
	}
}

func (s *Service) backgroundHistoryRefreshPending(symbol, timeframe string) bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.backgroundRefresh[historyKey(symbol, timeframe)] != nil
}

func (s *Service) performHistoryRequest(
	ctx context.Context,
	symbol, timeframe string,
	limit int,
	before, around int64,
	refresh bool,
) (HistoryMessage, error) {
	release, err := s.acquireHistorySlot(ctx)
	if err != nil {
		return HistoryMessage{}, err
	}
	defer release()

	id := s.nextHistoryID()
	pending := make(chan HistoryMessage, 1)

	s.mu.Lock()
	conn := s.conn
	if conn == nil || !s.connected {
		lastErr := s.lastErr
		s.mu.Unlock()
		if lastErr == "" {
			lastErr = s.cfg.Label + " bridge is not connected"
		}
		return HistoryMessage{}, fmt.Errorf("%s", lastErr)
	}
	s.pendingHistory[id] = pending
	s.mu.Unlock()

	payload := map[string]any{
		"type":      "history.request",
		"id":        id,
		"symbol":    symbol,
		"timeframe": timeframe,
		"limit":     limit,
	}
	if before > 0 {
		payload["before"] = before
	}
	if around > 0 {
		payload["around"] = around
	}
	if refresh && before == 0 && around == 0 {
		payload["refresh"] = true
	}

	s.writeMu.Lock()
	err = conn.WriteJSON(payload)
	s.writeMu.Unlock()
	if err != nil {
		s.mu.Lock()
		delete(s.pendingHistory, id)
		s.mu.Unlock()
		return HistoryMessage{}, fmt.Errorf("request %s history: %w", s.cfg.Label, err)
	}

	timer := time.NewTimer(defaultHistoryRequestTimeout)
	defer timer.Stop()

	select {
	case msg, ok := <-pending:
		if !ok {
			return HistoryMessage{}, fmt.Errorf("%s bridge disconnected while loading history", s.cfg.Label)
		}
		if before == 0 && around == 0 && msg.Error == "" {
			coverageSymbol, coverageTimeframe := msg.Symbol, msg.Timeframe
			if coverageSymbol == "" {
				coverageSymbol = symbol
			}
			if coverageTimeframe == "" {
				coverageTimeframe = timeframe
			}
			s.recordLatestCoverage(coverageSymbol, coverageTimeframe, limit, msg.Candles)
		}
		return msg, nil
	case <-ctx.Done():
		s.mu.Lock()
		delete(s.pendingHistory, id)
		s.mu.Unlock()
		s.cancelBridgeHistory(conn, id)
		return HistoryMessage{}, ctx.Err()
	case <-timer.C:
		s.mu.Lock()
		delete(s.pendingHistory, id)
		s.mu.Unlock()
		s.cancelBridgeHistory(conn, id)
		return HistoryMessage{}, fmt.Errorf("%s history request timed out after %s", s.cfg.Label, defaultHistoryRequestTimeout)
	}
}

func (s *Service) cancelBridgeHistory(conn *websocket.Conn, id string) {
	if conn == nil || id == "" {
		return
	}
	payload := map[string]any{
		"type": "history.cancel",
		"id":   id,
	}
	s.writeMu.Lock()
	err := conn.WriteJSON(payload)
	s.writeMu.Unlock()
	if err != nil {
		log.Debug().Err(err).Str("request_id", id).Str("feed", s.cfg.Feed).Msg("cancel bridge history")
	}
}

// historyConcurrency bounds the in-flight bridge history reads; more than the
// sidecar's workers would only queue there and run into the request timeout.
func historyConcurrency(configured int) int {
	if configured <= 0 {
		return defaultHistoryConcurrency
	}
	return min(configured, maxHistoryConcurrency)
}

func (s *Service) nextHistoryID() string {
	return "hist-" + strconv.FormatUint(s.historySeq.Add(1), 36)
}

func (s *Service) acquireHistorySlot(ctx context.Context) (func(), error) {
	select {
	case s.historySlots <- struct{}{}:
		return func() { <-s.historySlots }, nil
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

func historyKey(symbol, timeframe string) string {
	return marketfeed.NormalizeSymbol(symbol) + ":" + marketfeed.NormalizeTimeframe(timeframe)
}

func firstPaintHistoryLimit(timeframe string, requested int) int {
	requested = marketfeed.ClampLimit(requested)
	limit := firstPaintHistoryLimits[marketfeed.NormalizeTimeframe(timeframe)]
	if limit <= 0 || requested <= limit {
		return requested
	}
	return limit
}

func historyRequestKey(symbol, timeframe string, limit int, before, around int64, refresh bool) string {
	return historyKey(symbol, timeframe) + ":" + strconv.Itoa(limit) + ":" +
		strconv.FormatInt(before, 10) + ":" + strconv.FormatInt(around, 10) + ":" +
		strconv.FormatBool(refresh)
}

var legacySymbolAliases = map[string]string{
	"BTCUSDT": "BTCUSD",
	"ETHUSDT": "ETHUSD",
	"ETCUSD":  "ETHUSD",
	"XAUUSD":  "GOLD",
}

var legacySymbolAliasPairs = []struct {
	alias     string
	canonical string
}{
	{alias: "BTCUSDT", canonical: "BTCUSD"},
	{alias: "ETHUSDT", canonical: "ETHUSD"},
	{alias: "ETCUSD", canonical: "ETHUSD"},
	{alias: "XAUUSD", canonical: "GOLD"},
}

func resolveCatalogSymbol(symbol string, available map[string]struct{}) string {
	normalized := marketfeed.NormalizeSymbol(symbol)
	if _, ok := available[normalized]; ok {
		return normalized
	}
	if alias, ok := legacySymbolAliases[normalized]; ok {
		if _, exists := available[alias]; exists {
			return alias
		}
	}
	for _, pair := range legacySymbolAliasPairs {
		if pair.canonical == normalized {
			if _, exists := available[pair.alias]; exists {
				return pair.alias
			}
		}
	}
	return normalized
}

func resolveCatalogSymbolLocked(symbol string, catalog []Symbol) string {
	available := make(map[string]struct{}, len(catalog))
	for _, item := range catalog {
		available[marketfeed.NormalizeSymbol(item.Name)] = struct{}{}
	}
	resolved := resolveCatalogSymbol(symbol, available)
	if _, ok := available[resolved]; ok {
		return resolved
	}

	matches := make(map[string]struct{})
	requested := symbolAliasCandidates(symbol)
	for _, item := range catalog {
		candidate := marketfeed.NormalizeSymbol(item.Name)
		base := marketfeed.NormalizeSymbol(item.CurrencyBase)
		profit := marketfeed.NormalizeSymbol(item.CurrencyProfit)
		if base == "" || profit == "" {
			base, profit, _ = inferCatalogCurrencyParts(candidate)
		}
		if candidate == "" || base == "" || profit == "" {
			continue
		}
		identity := base + profit
		if !matchesBrokerCurrencyIdentity(candidate, identity) {
			continue
		}
		for _, requestedSymbol := range requested {
			if matchesBrokerCurrencyIdentity(requestedSymbol, identity) {
				matches[candidate] = struct{}{}
				break
			}
		}
	}
	// Indices, equities, and broker CFD symbols often omit currency metadata.
	// Resolve their recognized broker prefix/suffix only when the catalog has a
	// single match; choosing one of several variants would route ticks to the
	// wrong instrument.
	for _, item := range catalog {
		candidate := marketfeed.NormalizeSymbol(item.Name)
		if candidate == "" {
			continue
		}
		for _, requestedSymbol := range requested {
			if matchesBrokerSymbolVariant(candidate, requestedSymbol) ||
				matchesBrokerSymbolVariant(requestedSymbol, candidate) {
				matches[candidate] = struct{}{}
				break
			}
		}
	}
	if len(matches) == 1 {
		for candidate := range matches {
			return candidate
		}
	}
	return resolved
}

func symbolAliasCandidates(symbol string) []string {
	normalized := marketfeed.NormalizeSymbol(symbol)
	if normalized == "" {
		return nil
	}
	candidates := []string{normalized}
	if direct, ok := legacySymbolAliases[normalized]; ok && direct != normalized {
		candidates = append(candidates, direct)
	}
	for _, pair := range legacySymbolAliasPairs {
		if pair.canonical == normalized && pair.alias != normalized {
			candidates = append(candidates, pair.alias)
		}
	}
	return candidates
}

func matchesBrokerCurrencyIdentity(symbol, identity string) bool {
	return matchesBrokerSymbolVariant(symbol, identity)
}

func matchesBrokerSymbolVariant(symbol, base string) bool {
	if symbol == base {
		return true
	}
	if len(base) < 3 {
		return false
	}
	if strings.HasPrefix(symbol, base) {
		return isBrokerSymbolAffix(symbol[len(base):])
	}
	if strings.HasSuffix(symbol, base) {
		return isBrokerSymbolAffix(symbol[:len(symbol)-len(base)])
	}
	return false
}

func isBrokerSymbolAffix(value string) bool {
	if value == "" || len(value) > 12 {
		return false
	}
	switch value {
	case "M", "R", "A", "I", "PRO", "RAW", "ECN", "CASH", "STD", "MICRO", "MINI":
		return true
	}
	switch value[0] {
	case '.', '_', '#', '-':
	default:
		return false
	}
	for i := 1; i < len(value); i++ {
		c := value[i]
		if (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') ||
			c == '.' || c == '_' || c == '-' {
			continue
		}
		return false
	}
	return true
}

func inferCatalogCurrencyParts(symbol string) (string, string, bool) {
	if len(symbol) < 6 {
		return "", "", false
	}
	for i := 0; i < 6; i++ {
		if symbol[i] < 'A' || symbol[i] > 'Z' {
			return "", "", false
		}
	}
	if len(symbol) > 6 && !isBrokerSymbolAffix(symbol[6:]) {
		return "", "", false
	}
	return symbol[:3], symbol[3:6], true
}

func resolveCachedSymbolLocked(
	symbol string,
	catalog []Symbol,
	ticks map[string]Tick,
) string {
	resolved := resolveCatalogSymbolLocked(symbol, catalog)
	if _, ok := ticks[resolved]; ok {
		return resolved
	}
	for _, candidate := range symbolAliasCandidates(symbol) {
		if _, ok := ticks[candidate]; ok {
			return candidate
		}
	}
	matches := make(map[string]struct{})
	for candidate := range ticks {
		for _, requested := range symbolAliasCandidates(symbol) {
			if matchesBrokerSymbolVariant(candidate, requested) ||
				matchesBrokerSymbolVariant(requested, candidate) {
				matches[candidate] = struct{}{}
				break
			}
		}
	}
	if len(matches) == 1 {
		for candidate := range matches {
			return candidate
		}
	}
	return resolved
}

func resolveCachedHistorySymbolLocked(
	symbol string,
	catalog []Symbol,
	history map[string][]Tick,
) string {
	resolved := resolveCatalogSymbolLocked(symbol, catalog)
	if _, ok := history[resolved]; ok {
		return resolved
	}
	for _, candidate := range symbolAliasCandidates(symbol) {
		if _, ok := history[candidate]; ok {
			return candidate
		}
	}
	matches := make(map[string]struct{})
	for candidate := range history {
		for _, requested := range symbolAliasCandidates(symbol) {
			if matchesBrokerSymbolVariant(candidate, requested) ||
				matchesBrokerSymbolVariant(requested, candidate) {
				matches[candidate] = struct{}{}
				break
			}
		}
	}
	if len(matches) == 1 {
		for candidate := range matches {
			return candidate
		}
	}
	return resolved
}

func normalizeMarketStatus(status MarketStatus) MarketStatus {
	status.Symbol = marketfeed.NormalizeSymbol(status.Symbol)
	switch strings.ToLower(strings.TrimSpace(status.State)) {
	case "open":
		status.State = "open"
	case "closed":
		status.State = "closed"
	case "unknown":
		status.State = "unknown"
	default:
		status.State = "unknown"
		if strings.TrimSpace(status.Reason) == "" {
			status.Reason = "invalid_status"
		}
	}
	status.Reason = strings.TrimSpace(status.Reason)
	if status.State == "unknown" && status.Reason == "" {
		status.Reason = "status_unknown"
	}
	if status.State == "unknown" {
		status.ScheduledOpen = false
	}
	status.SessionOpenAt = nonNegativeTimestamp(status.SessionOpenAt)
	status.SessionCloseAt = nonNegativeTimestamp(status.SessionCloseAt)
	status.NextOpenAt = nonNegativeTimestamp(status.NextOpenAt)
	status.NextTransitionAt = nonNegativeTimestamp(status.NextTransitionAt)
	status.ServerTime = nonNegativeTimestamp(status.ServerTime)
	status.ObservedAt = nonNegativeTimestamp(status.ObservedAt)
	status.ValidUntil = nonNegativeTimestamp(status.ValidUntil)
	return status
}

func marketStatusIsOlder(incoming, current MarketStatus) bool {
	// A zero-clock unknown is an explicit invalidation emitted when the
	// authoritative helper/bridge disappears. It must replace a cached open even
	// if the browser or another process has a skewed wall clock.
	if incoming.State == "unknown" && incoming.ObservedAt == 0 && incoming.ServerTime == 0 {
		return false
	}
	if incoming.ObservedAt != current.ObservedAt {
		return incoming.ObservedAt < current.ObservedAt
	}
	return incoming.ServerTime < current.ServerTime
}

func marketStatusForSnapshot(status MarketStatus, connected bool, now int64) MarketStatus {
	if !connected {
		status.State = "unknown"
		status.ScheduledOpen = false
		status.Reason = "bridge_disconnected"
		return status
	}
	if status.ValidUntil > 0 && now >= status.ValidUntil {
		status.State = "unknown"
		status.ScheduledOpen = false
		status.Reason = "status_expired"
	} else if status.NextTransitionAt > 0 && now >= status.NextTransitionAt {
		status.State = "unknown"
		status.ScheduledOpen = false
		status.Reason = "status_transition_elapsed"
	} else if status.State == "unknown" {
		status.ScheduledOpen = false
	}
	return status
}

func unknownMarketStatus(symbol, reason string) MarketStatus {
	return MarketStatus{
		Symbol: marketfeed.NormalizeSymbol(symbol),
		State:  "unknown",
		Reason: reason,
	}
}

func nonNegativeTimestamp(value int64) int64 {
	if value < 0 {
		return 0
	}
	return value
}

func (s *Service) setDisconnected(message string) {
	s.mu.Lock()
	s.connected = false
	s.lastErr = message
	s.marketStatuses = make(map[string]MarketStatus)
	s.updatedAt = time.Now().UTC()
	log.Warn().Str("bridge", s.cfg.BridgeURL).Msg(message)
	s.mu.Unlock()
	s.broadcastStreamStatus(message)
	s.broadcastUnknownMarketStatuses()
}

func (s *Service) setError(message string) {
	s.mu.Lock()
	s.connected = false
	s.lastErr = message
	s.marketStatuses = make(map[string]MarketStatus)
	s.updatedAt = time.Now().UTC()
	s.mu.Unlock()
	s.broadcastStreamStatus(message)
	s.broadcastUnknownMarketStatuses()
}

func (s *Service) nextBackoff(current time.Duration) time.Duration {
	return marketfeed.NextBackoff(current, s.reconnectMax)
}
