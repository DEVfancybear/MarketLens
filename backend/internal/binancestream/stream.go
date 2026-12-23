package binancestream

import (
	"context"
	"encoding/json"
	"errors"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"
	"github.com/marketlens/backend/internal/marketfeed"
	"github.com/rs/zerolog/log"
)

const (
	// controlInterval spaces SUBSCRIBE/UNSUBSCRIBE messages: Binance closes a
	// connection that sends more than 5 messages a second.
	controlInterval = 300 * time.Millisecond
	// streamsPerMessage keeps each control message small.
	streamsPerMessage = 200
	// readTimeout recycles a silent socket (Binance pings every 20 s).
	readTimeout = 70 * time.Second
	// lastTradeReads is how many symbols' last trades are read at once.
	lastTradeReads    = 4
	lastTradesTimeout = time.Minute
)

func (s *Service) requestSync() {
	select {
	case s.wake <- struct{}{}:
	default:
	}
}

// runStream keeps one upstream connection and resubscribes after reconnects.
func (s *Service) runStream(ctx context.Context) {
	backoff := s.cfg.ReconnectMin
	for {
		if ctx.Err() != nil {
			return
		}
		conn, err := s.dial(ctx)
		if err != nil {
			s.setStatus(false, s.market.Label+" stream: "+err.Error())
			if !marketfeed.SleepContext(ctx, backoff) {
				return
			}
			backoff = marketfeed.NextBackoff(backoff, s.cfg.ReconnectMax)
			continue
		}
		backoff = s.cfg.ReconnectMin
		s.onConnect(conn)
		err = s.serve(ctx, conn)
		s.onDisconnect(conn)
		if ctx.Err() != nil {
			return
		}
		message := s.market.Label + " stream disconnected"
		if err != nil {
			message += ": " + err.Error()
		}
		s.setStatus(false, message)
		log.Warn().Err(err).Str("market", s.market.Feed).Msg("Binance stream disconnected")
		if !marketfeed.SleepContext(ctx, backoff) {
			return
		}
	}
}

func (s *Service) dial(ctx context.Context) (*websocket.Conn, error) {
	dialCtx, cancel := context.WithTimeout(ctx, s.cfg.DialTimeout)
	defer cancel()
	conn, _, err := websocket.DefaultDialer.DialContext(dialCtx, s.cfg.WSURL, nil)
	if err != nil {
		return nil, err
	}
	conn.SetReadLimit(4 * 1024 * 1024)
	return conn, nil
}

func (s *Service) onConnect(conn *websocket.Conn) {
	s.mu.Lock()
	s.conn = conn
	s.connected = true
	s.lastErr = ""
	s.updatedAt = time.Now().UTC()
	s.active = make(map[string]struct{})
	// A new connection starts a new gap for every alert symbol.
	s.backfilled = make(map[string]struct{})
	s.backfillFrom = make(map[string]int64)
	for symbol, history := range s.tickHistory {
		if last := marketfeed.LastTickTimeMSC(history); last > 0 {
			s.backfillFrom[symbol] = last
		}
	}
	status := s.streamStatusLocked()
	s.mu.Unlock()
	s.hub.Broadcast(status)
	s.requestSync()
	log.Info().Str("url", s.cfg.WSURL).Str("market", s.market.Feed).Msg("Binance stream connected")
}

func (s *Service) onDisconnect(conn *websocket.Conn) {
	_ = conn.Close()
	s.mu.Lock()
	if s.conn == conn {
		s.conn = nil
	}
	s.active = make(map[string]struct{})
	for _, entry := range s.series {
		// Without the kline stream the newest cached bar may fall behind.
		entry.live = false
	}
	s.mu.Unlock()
}

// serve reads frames and runs the subscription sync until the socket fails.
func (s *Service) serve(ctx context.Context, conn *websocket.Conn) error {
	connCtx, cancel := context.WithCancel(ctx)
	defer cancel()
	readErr := make(chan error, 1)
	go func() {
		readErr <- s.readLoop(conn)
	}()

	ticker := time.NewTicker(controlInterval)
	defer ticker.Stop()
	pending := true
	for {
		select {
		case <-connCtx.Done():
			return connCtx.Err()
		case err := <-readErr:
			return err
		case <-s.wake:
			pending = true
		case <-ticker.C:
			if !pending {
				continue
			}
			more, err := s.syncOnce(conn)
			if err != nil {
				return err
			}
			pending = more
		}
	}
}

func (s *Service) readLoop(conn *websocket.Conn) error {
	_ = conn.SetReadDeadline(time.Now().Add(readTimeout))
	conn.SetPingHandler(func(data string) error {
		_ = conn.SetReadDeadline(time.Now().Add(readTimeout))
		s.writeMu.Lock()
		defer s.writeMu.Unlock()
		return conn.WriteControl(websocket.PongMessage, []byte(data), time.Now().Add(5*time.Second))
	})
	for {
		_, payload, err := conn.ReadMessage()
		if err != nil {
			return err
		}
		_ = conn.SetReadDeadline(time.Now().Add(readTimeout))
		s.handleFrame(payload)
	}
}

// desiredStreams is what should be subscribed now: trade streams for browser
// and sticky symbols, kline streams for series read within streamTTL.
func (s *Service) desiredStreams(now time.Time) []string {
	browser := s.hub.Symbols()
	s.mu.RLock()
	defer s.mu.RUnlock()
	trades := make(map[string]struct{})
	for _, symbol := range browser {
		name := s.FeedSymbol(symbol)
		if s.knownSymbolLocked(name) {
			trades[name] = struct{}{}
		}
	}
	for symbol, at := range s.stickyTrades {
		if now.Sub(at) <= streamTTL {
			trades[symbol] = struct{}{}
		}
	}
	streams := make([]string, 0, len(trades)+len(s.series))
	for symbol := range trades {
		streams = append(streams, strings.ToLower(symbol)+"@aggTrade")
	}
	sort.Strings(streams)

	type wanted struct {
		stream string
		at     time.Time
	}
	klines := make([]wanted, 0, len(s.series))
	for key, entry := range s.series {
		if now.Sub(entry.wantedAt) > streamTTL {
			continue
		}
		symbol, timeframe := splitSeriesKey(key)
		interval, ok := binanceInterval(timeframe)
		if !ok {
			continue
		}
		klines = append(klines, wanted{stream: strings.ToLower(symbol) + "@kline_" + interval, at: entry.wantedAt})
	}
	// Most recently read series first when the connection limit is reached.
	sort.Slice(klines, func(i, j int) bool { return klines[i].at.After(klines[j].at) })
	for _, item := range klines {
		if len(streams) >= maxStreams {
			break
		}
		streams = append(streams, item.stream)
	}
	if len(streams) > maxStreams {
		streams = streams[:maxStreams]
	}
	return streams
}

// syncOnce sends at most one control message; more = another pass is due.
func (s *Service) syncOnce(conn *websocket.Conn) (bool, error) {
	desired := s.desiredStreams(time.Now())
	desiredSet := make(map[string]struct{}, len(desired))
	for _, stream := range desired {
		desiredSet[stream] = struct{}{}
	}
	s.mu.RLock()
	add := make([]string, 0)
	for _, stream := range desired {
		if _, ok := s.active[stream]; !ok {
			add = append(add, stream)
		}
	}
	remove := make([]string, 0)
	for stream := range s.active {
		if _, ok := desiredSet[stream]; !ok {
			remove = append(remove, stream)
		}
	}
	s.mu.RUnlock()
	sort.Strings(remove)

	method, params := "", []string(nil)
	switch {
	case len(add) > 0:
		method, params = "SUBSCRIBE", add[:min(len(add), streamsPerMessage)]
	case len(remove) > 0:
		method, params = "UNSUBSCRIBE", remove[:min(len(remove), streamsPerMessage)]
	default:
		s.requestBackfills(conn)
		return false, nil
	}
	if err := s.sendControl(conn, method, params); err != nil {
		return false, err
	}
	opened := make([]string, 0, len(params))
	s.mu.Lock()
	for _, stream := range params {
		if method == "SUBSCRIBE" {
			s.active[stream] = struct{}{}
			if symbol, ok := strings.CutSuffix(stream, "@aggTrade"); ok {
				opened = append(opened, marketfeed.NormalizeSymbol(symbol))
			}
		} else {
			delete(s.active, stream)
		}
	}
	s.mu.Unlock()
	if len(opened) > 0 {
		go s.showLastTrades(opened, time.Now().UnixMilli())
	}
	// One more pass: the rest of the diff, then the backfills of this set.
	return true, nil
}

func (s *Service) sendControl(conn *websocket.Conn, method string, params []string) error {
	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	s.rpcID++
	_ = conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
	return conn.WriteJSON(map[string]any{"method": method, "params": params, "id": s.rpcID})
}

// ------------------------------------------------------------------ frames

type streamFrame struct {
	Stream string          `json:"stream"`
	Data   json.RawMessage `json:"data"`
	// JSON-RPC replies to SUBSCRIBE/UNSUBSCRIBE.
	ID    *int64          `json:"id"`
	Error json.RawMessage `json:"error"`
}

// Go's encoding/json matches keys case-insensitively when no field has the
// exact name. Binance payloads use case twins (e/E, t/T, l/L, v/V, q/Q): every
// twin needs its own field, or "E" (a number) lands in "e" and fails the
// decode, "T" (close time) overwrites the open time and "L" (a trade id)
// the low.
type aggTradeEvent struct {
	Event     string `json:"e"`
	EventTime int64  `json:"E"`
	Symbol    string `json:"s"`
	Price     string `json:"p"`
	Quantity  string `json:"q"`
	Time      int64  `json:"T"`
	Maker     bool   `json:"m"`
	Ignore    bool   `json:"M"`
}

type klineEvent struct {
	Event     string `json:"e"`
	EventTime int64  `json:"E"`
	Symbol    string `json:"s"`
	Kline     struct {
		OpenTime         int64  `json:"t"`
		CloseTime        int64  `json:"T"`
		Symbol           string `json:"s"`
		Interval         string `json:"i"`
		Open             string `json:"o"`
		Close            string `json:"c"`
		High             string `json:"h"`
		Low              string `json:"l"`
		LastTradeID      int64  `json:"L"`
		Volume           string `json:"v"`
		TakerBaseVolume  string `json:"V"`
		QuoteVolume      string `json:"q"`
		TakerQuoteVolume string `json:"Q"`
	} `json:"k"`
}

func (s *Service) handleFrame(payload []byte) {
	var frame streamFrame
	if err := json.Unmarshal(payload, &frame); err != nil {
		return
	}
	if frame.ID != nil {
		if len(frame.Error) > 0 && string(frame.Error) != "null" {
			log.Warn().RawJSON("error", frame.Error).Msg("Binance stream control message failed")
		}
		return
	}
	switch {
	case strings.HasSuffix(frame.Stream, "@aggTrade"):
		var event aggTradeEvent
		if json.Unmarshal(frame.Data, &event) == nil {
			if parsed, ok := parseTrade(event.Price, event.Quantity, event.Time); ok {
				s.addTrade(marketfeed.NormalizeSymbol(event.Symbol), parsed)
			}
		}
	case strings.Contains(frame.Stream, "@kline_"):
		var event klineEvent
		if json.Unmarshal(frame.Data, &event) == nil {
			s.applyKline(event)
		}
	}
}

func (s *Service) addTrade(symbol string, item trade) {
	if symbol == "" {
		return
	}
	s.mu.Lock()
	s.pendingTrades[symbol] = append(s.pendingTrades[symbol], item)
	s.mu.Unlock()
}

// runCoalescer flushes pending trades into ticks every coalesce window.
func (s *Service) runCoalescer(ctx context.Context) {
	ticker := time.NewTicker(coalesceWindowMS * time.Millisecond)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			s.flushTrades()
		}
	}
}

func (s *Service) flushTrades() {
	s.mu.Lock()
	if len(s.pendingTrades) == 0 {
		s.mu.Unlock()
		return
	}
	pending := s.pendingTrades
	s.pendingTrades = make(map[string][]trade, len(pending))
	s.mu.Unlock()

	for symbol, trades := range pending {
		for _, tick := range coalesceTrades(s.market.Feed, symbol, trades) {
			s.applyTick(tick)
		}
	}
}

func (s *Service) applyTick(tick marketfeed.Tick) {
	tick.ReceivedAt = time.Now().UTC().UnixMilli()
	s.mu.Lock()
	s.ticks[tick.Symbol] = tick
	s.tickHistory[tick.Symbol] = marketfeed.RetainTick(s.tickHistory[tick.Symbol], tick)
	s.updatedAt = time.Now().UTC()
	updatedAt := s.updatedAt
	s.mu.Unlock()

	s.hub.Publish(tick.Symbol, marketfeed.TickStreamMessage{
		Type:      "tick",
		Connected: true,
		Source:    s.market.Feed,
		Tick:      &tick,
		UpdatedAt: updatedAt,
	})
}

// showLastTrades gives browsers the newest trade of symbols whose trade stream
// opened at openedMS. The stream brings only trades from then on, and a quiet
// pair may not trade for minutes: its price stayed empty, or as old as the last
// time somebody looked at it.
func (s *Service) showLastTrades(symbols []string, openedMS int64) {
	ctx, cancel := context.WithTimeout(context.Background(), lastTradesTimeout)
	defer cancel()
	var wait sync.WaitGroup
	defer wait.Wait()
	for _, symbol := range symbols {
		select {
		case s.lastTradeSlots <- struct{}{}:
		case <-ctx.Done():
			return
		}
		wait.Go(func() {
			defer func() { <-s.lastTradeSlots }()
			s.mu.RLock()
			traded := s.ticks[symbol].ReceivedAt >= openedMS
			s.mu.RUnlock()
			if traded {
				return
			}
			last, ok, err := s.market.lastTrade(ctx, s.rest, symbol)
			if err != nil {
				log.Warn().Err(err).Str("market", s.market.Feed).Str("symbol", symbol).Msg("Binance last trade read failed")
			} else if ok {
				s.applyLastTrade(symbol, last)
			}
		})
	}
}

// applyLastTrade shows a trade read from REST unless a newer one is known. It
// goes out as a snapshot, not as a live tick, and not into the alert history:
// its volume is in the bars already, and it may be older than an alert.
func (s *Service) applyLastTrade(symbol string, last trade) {
	last.quantity = 0
	tick := coalesceTrades(s.market.Feed, symbol, []trade{last})[0]
	tick.ReceivedAt = time.Now().UTC().UnixMilli()
	s.mu.Lock()
	known := s.ticks[symbol].TimeMSC >= tick.TimeMSC
	if !known {
		s.ticks[symbol] = tick
	}
	s.mu.Unlock()
	if !known {
		s.hub.Publish(symbol, s.StreamSnapshot([]string{symbol}))
	}
}

// applyKline upserts the streamed bar into the series cache. Only a bar that
// continues the latest coverage extends it, so a gap (missed bars while the
// socket was down) sends the next read to REST.
func (s *Service) applyKline(event klineEvent) {
	timeframe, ok := appTimeframe(event.Kline.Interval)
	if !ok {
		return
	}
	k := event.Kline
	candle, ok := parseCandle(k.OpenTime, k.Open, k.High, k.Low, k.Close, k.Volume)
	if !ok {
		return
	}
	symbol := marketfeed.NormalizeSymbol(firstNonEmpty(event.Kline.Symbol, event.Symbol))
	key := seriesKey(symbol, timeframe)

	s.mu.Lock()
	defer s.mu.Unlock()
	entry := s.series[key]
	if entry == nil {
		return
	}
	entry.candles = upsertCandle(entry.candles, candle)
	if entry.latest != nil && candle.Time >= entry.latest.LastTime &&
		candle.Time <= nextBarTime(entry.latest.LastTime, timeframe) {
		entry.latest.LastTime = candle.Time
		entry.live = true
	}
}

func firstNonEmpty(values ...string) string {
	return marketfeed.FirstNonEmpty(values...)
}

// upsertCandle writes the newest bar without re-sorting the whole series.
func upsertCandle(candles []marketfeed.Candle, candle marketfeed.Candle) []marketfeed.Candle {
	n := len(candles)
	switch {
	case n == 0:
		return []marketfeed.Candle{candle}
	case candles[n-1].Time == candle.Time:
		candles[n-1] = candle
		return candles
	case candles[n-1].Time < candle.Time:
		candles = append(candles, candle)
		if len(candles) > 2*marketfeed.MaxHistoryLimit {
			candles = append([]marketfeed.Candle(nil), candles[len(candles)-marketfeed.MaxHistoryLimit:]...)
		}
		return candles
	default:
		return marketfeed.MergeCandles(candles, []marketfeed.Candle{candle})
	}
}

// ------------------------------------------------------------------ backfill

// requestBackfills refills the ticks alert symbols missed while this API was
// not connected (restart, reconnect), from Binance's aggTrades REST. Until a
// symbol's backfill lands, TicksSince hides it: serving live ticks first would
// move the evaluator's cursor past the gap.
func (s *Service) requestBackfills(conn *websocket.Conn) {
	now := time.Now()
	type job struct {
		symbol string
		since  int64
	}
	jobs := []job{}
	s.mu.Lock()
	if s.conn != conn {
		s.mu.Unlock()
		return
	}
	for symbol := range s.replay {
		if _, done := s.backfilled[symbol]; done {
			continue
		}
		s.backfilled[symbol] = struct{}{}
		since := now.Add(-tickBackfillLookback).UnixMilli()
		if last := s.backfillFrom[symbol]; last > since {
			since = last
		}
		s.backfillPending[symbol] = now.Add(backfillTimeout)
		jobs = append(jobs, job{symbol: symbol, since: since})
	}
	s.mu.Unlock()

	for _, item := range jobs {
		go s.backfill(item.symbol, item.since, now.UnixMilli())
	}
}

func (s *Service) backfill(symbol string, sinceMS, untilMS int64) {
	ctx, cancel := context.WithTimeout(context.Background(), backfillTimeout)
	defer cancel()
	trades, err := s.rest.aggTrades(ctx, symbol, sinceMS+1, untilMS, backfillMaxPages)
	if err != nil && !errors.Is(err, context.Canceled) {
		log.Warn().Err(err).Str("symbol", symbol).Msg("Binance tick backfill failed")
	}
	nowMS := time.Now().UTC().UnixMilli()
	s.mu.Lock()
	history, merged := marketfeed.MergeBackfill(s.tickHistory[symbol], coalesceTrades(s.market.Feed, symbol, trades), symbol, s.market.Feed, nowMS)
	if merged > 0 {
		s.tickHistory[symbol] = history
	}
	delete(s.backfillPending, symbol)
	onBackfill := s.cfg.OnTickBackfill
	s.mu.Unlock()
	if merged > 0 {
		log.Info().Str("symbol", symbol).Int("ticks", merged).Msg("merged Binance tick backfill")
	}
	if onBackfill != nil {
		onBackfill()
	}
}
