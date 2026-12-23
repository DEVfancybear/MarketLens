package binancestream

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
	"github.com/gorilla/websocket"

	"github.com/marketlens/backend/internal/marketfeed"
)

// fakeBinance serves exchangeInfo, klines and aggTrades like api.binance.com,
// and a combined-stream WebSocket like stream.binance.com.
type fakeBinance struct {
	t          *testing.T
	klineCalls atomic.Int64
	tradeCalls atomic.Int64
	// firstBar: open time (sec) of the pair's first 1m bar.
	firstBar int64

	mu         sync.Mutex
	subscribed map[string]bool
	conn       *websocket.Conn
	connected  chan struct{}
	trades     []aggTrade
	// holdTrades delays the answers with trades until it is closed.
	holdTrades chan struct{}
	// paths: every REST path called, in order.
	paths []string
}

func newFakeBinance(t *testing.T) (*fakeBinance, *httptest.Server, *httptest.Server) {
	fake := &fakeBinance{t: t, subscribed: map[string]bool{}, connected: make(chan struct{}, 4)}
	fake.firstBar = (time.Now().Unix()/60 - 2500) * 60
	rest := httptest.NewServer(http.HandlerFunc(fake.serveREST))
	upgrader := websocket.Upgrader{}
	stream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		conn, err := upgrader.Upgrade(w, r, nil)
		if err != nil {
			return
		}
		fake.mu.Lock()
		fake.conn = conn
		fake.mu.Unlock()
		fake.connected <- struct{}{}
		for {
			var message struct {
				Method string   `json:"method"`
				Params []string `json:"params"`
				ID     int64    `json:"id"`
			}
			if err := conn.ReadJSON(&message); err != nil {
				return
			}
			fake.mu.Lock()
			for _, stream := range message.Params {
				fake.subscribed[stream] = message.Method == "SUBSCRIBE"
			}
			_ = conn.WriteJSON(map[string]any{"result": nil, "id": message.ID})
			fake.mu.Unlock()
		}
	}))
	t.Cleanup(func() {
		rest.Close()
		stream.Close()
	})
	return fake, rest, stream
}

func (f *fakeBinance) serveREST(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query()
	path := r.URL.Path
	f.mu.Lock()
	f.paths = append(f.paths, path)
	f.mu.Unlock()
	if path == "/fapi/v2/ticker/price" {
		f.mu.Lock()
		defer f.mu.Unlock()
		if len(f.trades) == 0 {
			http.Error(w, `{"code":-1121}`, http.StatusBadRequest)
			return
		}
		last := f.trades[len(f.trades)-1]
		_ = json.NewEncoder(w).Encode(map[string]any{"symbol": query.Get("symbol"), "price": last.Price, "time": last.Time})
		return
	}
	if strings.HasPrefix(path, "/fapi/v1/") {
		// USDⓈ-M futures: same endpoints under /fapi/v1, contracts typed.
		if path == "/fapi/v1/exchangeInfo" {
			_, _ = fmt.Fprint(w, `{"symbols":[
				{"symbol":"BTCUSDT","status":"TRADING","baseAsset":"BTC","quoteAsset":"USDT","contractType":"PERPETUAL",
				 "filters":[{"filterType":"PRICE_FILTER","tickSize":"0.10"}]},
				{"symbol":"BTCUSDT_261225","status":"TRADING","baseAsset":"BTC","quoteAsset":"USDT","contractType":"CURRENT_QUARTER",
				 "filters":[{"filterType":"PRICE_FILTER","tickSize":"0.10"}]},
				{"symbol":"XAUUSDT","status":"TRADING","baseAsset":"XAU","quoteAsset":"USDT","contractType":"TRADIFI_PERPETUAL",
				 "filters":[{"filterType":"PRICE_FILTER","tickSize":"0.01"}]},
				{"symbol":"LUNAUSDT","status":"SETTLING","baseAsset":"LUNA","quoteAsset":"USDT","contractType":"PERPETUAL",
				 "filters":[{"filterType":"PRICE_FILTER","tickSize":"0.01"}]}
			]}`)
			return
		}
		path = "/api/v3/" + strings.TrimPrefix(path, "/fapi/v1/")
	}
	switch path {
	case "/api/v3/exchangeInfo":
		_, _ = fmt.Fprint(w, `{"symbols":[
			{"symbol":"BTCUSDT","status":"TRADING","baseAsset":"BTC","quoteAsset":"USDT","isSpotTradingAllowed":true,
			 "filters":[{"filterType":"PRICE_FILTER","tickSize":"0.01000000"}]},
			{"symbol":"SHIBUSDT","status":"TRADING","baseAsset":"SHIB","quoteAsset":"USDT","isSpotTradingAllowed":true,
			 "filters":[{"filterType":"PRICE_FILTER","tickSize":"0.00000001"}]},
			{"symbol":"BTCTRY","status":"TRADING","baseAsset":"BTC","quoteAsset":"TRY","isSpotTradingAllowed":true,
			 "filters":[{"filterType":"PRICE_FILTER","tickSize":"1.00000000"}]},
			{"symbol":"ETHBTC","status":"TRADING","baseAsset":"ETH","quoteAsset":"BTC","isSpotTradingAllowed":true,
			 "filters":[{"filterType":"PRICE_FILTER","tickSize":"0.00001000"}]}
		]}`)
	case "/api/v3/klines":
		f.klineCalls.Add(1)
		limit, _ := strconv.Atoi(query.Get("limit"))
		end := time.Now().Unix() / 60 * 60
		if raw := query.Get("endTime"); raw != "" {
			ms, _ := strconv.ParseInt(raw, 10, 64)
			end = ms / 1000 / 60 * 60
		}
		start := end - int64(limit-1)*60
		if raw := query.Get("startTime"); raw != "" {
			ms, _ := strconv.ParseInt(raw, 10, 64)
			start = (ms/1000 + 59) / 60 * 60
			end = start + int64(limit-1)*60
		}
		if start < f.firstBar {
			start = f.firstBar
		}
		rows := make([][]any, 0, limit)
		for bar := start; bar <= end; bar += 60 {
			price := strconv.FormatInt(100+bar%7, 10)
			rows = append(rows, []any{bar * 1000, price, price, price, price, "1.5", bar*1000 + 59999})
		}
		_ = json.NewEncoder(w).Encode(rows)
	case "/api/v3/aggTrades":
		f.tradeCalls.Add(1)
		f.mu.Lock()
		trades, hold := append([]aggTrade(nil), f.trades...), f.holdTrades
		f.mu.Unlock()
		if limit, _ := strconv.Atoi(query.Get("limit")); query.Get("startTime") == "" && limit < len(trades) {
			trades = trades[len(trades)-limit:]
		}
		if hold != nil {
			<-hold
		}
		_ = json.NewEncoder(w).Encode(trades)
	default:
		http.NotFound(w, r)
	}
}

func (f *fakeBinance) send(t *testing.T, stream string, data any) {
	t.Helper()
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.conn == nil {
		t.Fatal("no stream connection")
	}
	if err := f.conn.WriteJSON(map[string]any{"stream": stream, "data": data}); err != nil {
		t.Fatalf("send %s: %v", stream, err)
	}
}

func (f *fakeBinance) isSubscribed(stream string) bool {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.subscribed[stream]
}

func startService(t *testing.T, rest, stream *httptest.Server) *Service {
	t.Helper()
	return startMarketService(t, rest, stream, Spot)
}

func startMarketService(t *testing.T, rest, stream *httptest.Server, market Market) *Service {
	t.Helper()
	service := NewService(Config{
		Market:  market,
		Enabled: true,
		RESTURL: rest.URL,
		WSURL:   "ws" + strings.TrimPrefix(stream.URL, "http"),
	})
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	service.Start(ctx)
	waitFor(t, "catalog", func() bool { return service.Snapshot().Count > 0 })
	return service
}

func waitFor(t *testing.T, what string, ok func() bool) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		if ok() {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("timed out waiting for %s", what)
}

func TestCatalogListsConfiguredQuotesWithTickDigits(t *testing.T) {
	_, rest, stream := newFakeBinance(t)
	service := startService(t, rest, stream)

	snapshot := service.Snapshot()
	names := []string{}
	for _, symbol := range snapshot.Symbols {
		names = append(names, symbol.Name)
	}
	// USDT pairs first (quote rank), then BTC; TRY is not configured.
	if got := strings.Join(names, ","); got != "BTCUSDT,SHIBUSDT,ETHBTC" {
		t.Fatalf("catalog = %s", got)
	}
	btc := snapshot.Symbols[0]
	if btc.Digits != 2 || btc.Point != 0.01 || btc.CurrencyBase != "BTC" || btc.CurrencyProfit != "USDT" {
		t.Fatalf("BTCUSDT = %+v", btc)
	}
	if shib := snapshot.Symbols[1]; shib.Digits != 8 {
		t.Fatalf("SHIBUSDT digits = %d", shib.Digits)
	}
}

func TestLatestWindowComesFromRESTThenFromTheKlineStream(t *testing.T) {
	fake, rest, stream := newFakeBinance(t)
	service := startService(t, rest, stream)
	ctx := context.Background()

	first := service.History(ctx, "BINANCE:BTCUSDT", "1m", 300, 0, false)
	if first.LastError != "" || len(first.Candles) != 300 {
		t.Fatalf("first read: %d candles, error %q", len(first.Candles), first.LastError)
	}
	if first.FreshnessKnown == nil || !*first.FreshnessKnown || first.LastBarTime < first.MinimumFreshBarTime {
		t.Fatalf("REST window is not marked current: %+v", first)
	}
	if calls := fake.klineCalls.Load(); calls != 1 {
		t.Fatalf("kline REST calls = %d, want 1", calls)
	}

	// The read subscribes the kline stream; its bars keep the cache current.
	waitFor(t, "kline subscription", func() bool { return fake.isSubscribed("btcusdt@kline_1m") })
	last := first.Candles[len(first.Candles)-1]
	fake.send(t, "btcusdt@kline_1m", map[string]any{
		// Real payload shape, with Binance's case twins (E, T, L, V, Q).
		"e": "kline", "E": time.Now().UnixMilli(), "s": "BTCUSDT",
		"k": map[string]any{
			"t": last.Time * 1000, "T": last.Time*1000 + 59999, "s": "BTCUSDT", "i": "1m",
			"f": 100, "L": 200, "o": "100", "h": "250", "l": "90", "c": "240",
			"v": "9", "V": "4", "n": 101, "x": false, "q": "2160", "Q": "960", "B": "0",
		},
	})
	waitFor(t, "live series", func() bool {
		service.mu.RLock()
		defer service.mu.RUnlock()
		entry := service.series[seriesKey("BTCUSDT", "1m")]
		return entry != nil && entry.live
	})

	for i := 0; i < 5; i++ {
		read := service.History(ctx, "BTCUSDT", "1m", 300, 0, true)
		if got := read.Candles[len(read.Candles)-1]; got.Close != 240 || got.High != 250 {
			t.Fatalf("read %d newest bar = %+v, want the streamed bar", i, got)
		}
	}
	if calls := fake.klineCalls.Load(); calls != 1 {
		t.Fatalf("kline REST calls = %d after streamed reads, want 1", calls)
	}

	// A deeper read than the coverage goes back to REST.
	if deep := service.History(ctx, "BTCUSDT", "1m", 600, 0, false); len(deep.Candles) != 600 {
		t.Fatalf("deep read = %d candles", len(deep.Candles))
	}
	if calls := fake.klineCalls.Load(); calls != 2 {
		t.Fatalf("kline REST calls = %d after a deeper read, want 2", calls)
	}
}

func TestConcurrentLatestReadsShareOneRESTCall(t *testing.T) {
	fake, rest, stream := newFakeBinance(t)
	service := startService(t, rest, stream)

	var wg sync.WaitGroup
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			service.History(context.Background(), "BTCUSDT", "5m", 200, 0, false)
		}()
	}
	wg.Wait()
	if calls := fake.klineCalls.Load(); calls > 2 {
		t.Fatalf("kline REST calls = %d for 8 concurrent first reads", calls)
	}
}

func TestOlderPagesAreServedFromTheirCursorAndReportTheFirstBar(t *testing.T) {
	fake, rest, stream := newFakeBinance(t)
	service := startService(t, rest, stream)
	ctx := context.Background()

	latest := service.History(ctx, "BTCUSDT", "1m", 1000, 0, false)
	before := latest.Candles[0].Time
	page := service.History(ctx, "BTCUSDT", "1m", 1000, before, false)
	if len(page.Candles) != 1000 || page.HasMore == nil || !*page.HasMore {
		t.Fatalf("older page: %d candles, hasMore %v", len(page.Candles), page.HasMore)
	}
	if newest := page.Candles[len(page.Candles)-1].Time; newest >= before {
		t.Fatalf("page newest bar %d is not before the cursor %d", newest, before)
	}
	calls := fake.klineCalls.Load()
	again := service.History(ctx, "BTCUSDT", "1m", 1000, before, false)
	if fake.klineCalls.Load() != calls || len(again.Candles) != 1000 {
		t.Fatal("a loaded cursor was read from Binance again")
	}

	// The pair starts 2500 bars ago: the third page is short and final.
	third := service.History(ctx, "BTCUSDT", "1m", 1000, page.Candles[0].Time, false)
	if len(third.Candles) >= 1000 || third.HasMore == nil || *third.HasMore {
		t.Fatalf("first page of the pair: %d candles, hasMore %v", len(third.Candles), third.HasMore)
	}
}

func TestUnknownSymbolIsRejectedWithoutCallingBinance(t *testing.T) {
	fake, rest, stream := newFakeBinance(t)
	service := startService(t, rest, stream)

	snapshot := service.History(context.Background(), "BINANCE:NOPEUSDT", "1m", 100, 0, false)
	if snapshot.LastError == "" || len(snapshot.Candles) != 0 {
		t.Fatalf("unknown symbol answered %+v", snapshot)
	}
	if fake.klineCalls.Load() != 0 {
		t.Fatal("an unknown symbol reached Binance")
	}
}

func TestCoalesceTradesKeepsLowHighLastAndVolumeOfEachWindow(t *testing.T) {
	const windowStart = int64(1_797_953_600_000)
	cases := map[int64]string{
		0:  "99:0 101:0 100:2",
		96: "99:0 101:0 100:2",
		// The window ends between the trades: each side has its own ticks.
		97: "99:0 101:1.5 100:0.5",
		98: "100.5:0 99:1 101:0 100:1",
		99: "100.5:0.5 99:0 101:0 100:1.5",
	}
	for offset, want := range cases {
		at := windowStart + offset
		ticks := coalesceTrades("binance", "BTCUSDT", []trade{
			{price: 100.5, quantity: 0.5, timeMS: at}, {price: 99, quantity: 0.5, timeMS: at + 1},
			{price: 101, quantity: 0.5, timeMS: at + 2}, {price: 100, quantity: 0.5, timeMS: at + 3},
		})
		parts := make([]string, len(ticks))
		for i, tick := range ticks {
			parts[i] = fmt.Sprintf("%v:%v", tick.Bid, tick.Volume)
		}
		if got := strings.Join(parts, " "); got != want {
			t.Errorf("trades from ms %d of a window = %s, want %s", offset, got, want)
		}
	}
}

func TestTradesStreamToBrowsersAndAlertHistory(t *testing.T) {
	fake, rest, stream := newFakeBinance(t)
	service := startService(t, rest, stream)
	<-fake.connected

	subscriber := service.RegisterTickSubscriber()
	defer subscriber.Close()
	subscriber.Subscribe([]string{"BTCUSDT"})
	waitFor(t, "trade subscription", func() bool { return fake.isSubscribed("btcusdt@aggTrade") })

	now := time.Now().UnixMilli()
	for i, price := range []string{"100.5", "99.0", "101.0", "100.0"} {
		fake.send(t, "btcusdt@aggTrade", map[string]any{
			"e": "aggTrade", "E": now + int64(i) + 1, "s": "BTCUSDT", "a": 10 + i,
			"p": price, "q": "0.5", "f": 20 + i, "l": 20 + i, "T": now + int64(i), "m": true, "M": true,
		})
	}
	// How many ticks the trades make depends on where the coalesce windows and
	// flushes fall. Their volume, low, high, last price and order do not.
	var ticks []marketfeed.Tick
	volume, low, high := 0.0, math.Inf(1), math.Inf(-1)
	deadline := time.After(3 * time.Second)
	for volume < 2 {
		select {
		case message := <-subscriber.Messages():
			if message.Type != "tick" || message.Tick == nil {
				continue
			}
			tick := *message.Tick
			if len(ticks) > 0 && tick.TimeMSC <= ticks[len(ticks)-1].TimeMSC {
				t.Fatalf("tick %+v is not later than %+v", tick, ticks[len(ticks)-1])
			}
			ticks = append(ticks, tick)
			volume += tick.Volume
			low, high = min(low, tick.Bid), max(high, tick.Bid)
		case <-deadline:
			t.Fatalf("browser got %d ticks with volume %v", len(ticks), volume)
		}
	}
	if last := ticks[len(ticks)-1].Bid; volume != 2 || low != 99 || high != 101 || last != 100 {
		t.Fatalf("volume %v, low %v, high %v, last %v of %+v", volume, low, high, last, ticks)
	}

	replay := service.TicksSince([]string{"BINANCE:BTCUSDT"}, now-1000)
	if len(replay.Ticks) != len(ticks) {
		t.Fatalf("alert replay = %d ticks, browser got %d", len(replay.Ticks), len(ticks))
	}
}

func TestReconnectBackfillsAlertSymbolsBeforeServingThem(t *testing.T) {
	fake, rest, stream := newFakeBinance(t)
	var kicks atomic.Int64
	service := NewService(Config{
		Enabled:        true,
		RESTURL:        rest.URL,
		WSURL:          "ws" + strings.TrimPrefix(stream.URL, "http"),
		OnTickBackfill: func() { kicks.Add(1) },
	})
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	gap := time.Now().Add(-10 * time.Second).UnixMilli()
	fake.trades = []aggTrade{
		{ID: 1, Price: "95.5", Quantity: "1", Time: gap},
		{ID: 2, Price: "96", Quantity: "1", Time: gap + 500},
	}
	service.Start(ctx)
	waitFor(t, "catalog", func() bool { return service.Snapshot().Count > 0 })

	// The alert watcher reads the symbol: it is backfilled from aggTrades.
	service.TicksSince([]string{"BINANCE:BTCUSDT"}, gap-60_000)
	waitFor(t, "backfill", func() bool { return kicks.Load() > 0 })
	replay := service.TicksSince([]string{"BTCUSDT"}, gap-60_000)
	if len(replay.Ticks) != 2 || replay.Ticks[0].Bid != 95.5 || replay.Ticks[0].ReceivedAt != gap {
		t.Fatalf("backfilled ticks = %+v", replay.Ticks)
	}
	if fake.tradeCalls.Load() == 0 {
		t.Fatal("aggTrades was not read")
	}
}

func TestBarOpenFollowsBinanceCalendar(t *testing.T) {
	// 2026-12-10 (Thursday) 13:47:12 UTC.
	at := time.Date(2026, 12, 10, 13, 47, 12, 0, time.UTC).Unix()
	cases := map[string]time.Time{
		"1m": time.Date(2026, 12, 10, 13, 47, 0, 0, time.UTC),
		"4H": time.Date(2026, 12, 10, 12, 0, 0, 0, time.UTC),
		"1D": time.Date(2026, 12, 10, 0, 0, 0, 0, time.UTC),
		"1W": time.Date(2026, 12, 7, 0, 0, 0, 0, time.UTC), // Monday
		"1M": time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC),
	}
	for timeframe, want := range cases {
		if got := barOpen(timeframe, at); got != want.Unix() {
			t.Errorf("%s bar open = %s, want %s", timeframe, time.Unix(got, 0).UTC(), want)
		}
	}
	if next := nextBarTime(time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC).Unix(), "1M"); next != time.Date(2027, 1, 1, 0, 0, 0, 0, time.UTC).Unix() {
		t.Errorf("next monthly bar = %s", time.Unix(next, 0).UTC())
	}
}

func TestFuturesServesPerpetualsFromTheFuturesAPI(t *testing.T) {
	fake, rest, stream := newFakeBinance(t)
	service := startMarketService(t, rest, stream, USDMFutures)
	<-fake.connected

	// Perpetuals (crypto and TradFi) that trade; quarterlies and settling
	// contracts are left out.
	snapshot := service.Snapshot()
	if snapshot.Source != "binance-futures" || snapshot.Count != 2 {
		t.Fatalf("futures catalog = %+v", snapshot)
	}
	btc := snapshot.Symbols[0]
	if btc.Name != "BTCUSDT" || btc.Description != "BTC / USDT Perpetual Contract" ||
		btc.Path != "Crypto\\Binance Futures\\USDT" || btc.Digits != 1 || snapshot.Symbols[1].Name != "XAUUSDT" {
		t.Fatalf("futures symbols = %+v", snapshot.Symbols)
	}

	// The app id "BINANCE:BTCUSDT.P" reads the futures klines.
	history := service.History(context.Background(), "BINANCE:BTCUSDT.P", "1m", 50, 0, false)
	if history.LastError != "" || len(history.Candles) != 50 || history.Source != "binance-futures" {
		t.Fatalf("futures history = %d candles, source %q, error %q", len(history.Candles), history.Source, history.LastError)
	}
	fake.mu.Lock()
	paths := strings.Join(fake.paths, ",")
	fake.mu.Unlock()
	if strings.Contains(paths, "/api/v3/") || !strings.Contains(paths, "/fapi/v1/klines") {
		t.Fatalf("futures REST paths = %s", paths)
	}

	// Trades stream under the futures source.
	subscriber := service.RegisterTickSubscriber()
	defer subscriber.Close()
	subscriber.Subscribe([]string{"BTCUSDT"})
	waitFor(t, "futures trade subscription", func() bool { return fake.isSubscribed("btcusdt@aggTrade") })
	now := time.Now().UnixMilli()
	fake.send(t, "btcusdt@aggTrade", map[string]any{
		"e": "aggTrade", "E": now + 1, "s": "BTCUSDT", "a": 1, "p": "46883.30", "q": "0.004",
		"nq": "0.004", "f": 2, "l": 2, "T": now, "m": true, "st": 1,
	})
	deadline := time.After(3 * time.Second)
	for {
		select {
		case message := <-subscriber.Messages():
			if message.Type != "tick" || message.Tick == nil {
				continue
			}
			if tick := message.Tick; tick.Source != "binance-futures" || tick.Bid != 46883.30 || tick.Volume != 0.004 {
				t.Fatalf("futures tick = %+v", tick)
			}
			return
		case <-deadline:
			t.Fatal("no futures tick")
		}
	}
}

func TestMarketFeedSymbolStripsPrefixAndPerpetualSuffix(t *testing.T) {
	cases := map[string]string{
		"BINANCE:BTCUSDT.P": "BTCUSDT",
		"btcusdt.p":         "BTCUSDT",
		"BTCUSDT":           "BTCUSDT",
	}
	for input, want := range cases {
		if got := USDMFutures.FeedSymbol(input); got != want {
			t.Fatalf("futures FeedSymbol(%q) = %q, want %q", input, got, want)
		}
	}
	if got := Spot.FeedSymbol("BINANCE:BTCUSDT"); got != "BTCUSDT" {
		t.Fatalf("spot FeedSymbol = %q", got)
	}
}

// nextQuote waits for the next price a browser gets, whatever message has it.
func nextQuote(t *testing.T, subscriber *marketfeed.Subscriber) (marketfeed.Tick, string) {
	t.Helper()
	deadline := time.After(3 * time.Second)
	for {
		select {
		case message := <-subscriber.Messages():
			if message.Tick != nil {
				return *message.Tick, message.Type
			}
			if len(message.Ticks) > 0 {
				return message.Ticks[0], message.Type
			}
		case <-deadline:
			t.Fatal("the browser got no price")
		}
	}
}

func TestAQuietPairShowsItsLastTradeAtOnce(t *testing.T) {
	for _, market := range []Market{Spot, USDMFutures} {
		t.Run(market.Feed, func(t *testing.T) {
			fake, rest, stream := newFakeBinance(t)
			at := time.Now().Add(-7 * time.Minute).UnixMilli()
			fake.trades = []aggTrade{
				{ID: 1, Price: "95.5", Quantity: "1", Time: at - 5000},
				{ID: 2, Price: "96", Quantity: "3", Time: at},
			}
			service := startMarketService(t, rest, stream, market)
			<-fake.connected
			subscriber := service.RegisterTickSubscriber()
			defer subscriber.Close()
			subscriber.Subscribe([]string{"BTCUSDT"})

			// Nobody trades. The price is the last trade's, with its own time. It is
			// no live tick: it moves no bar, adds no volume and fires no alert.
			tick, kind := nextQuote(t, subscriber)
			if kind != "snapshot" || tick.Bid != 96 || tick.TimeMSC != at || tick.Volume != 0 || tick.Source != market.Feed {
				t.Fatalf("%s with %+v", kind, tick)
			}
			service.mu.RLock()
			kept := len(service.tickHistory["BTCUSDT"])
			service.mu.RUnlock()
			if kept != 0 {
				t.Fatalf("the alert history holds %d ticks", kept)
			}
			if quotes := service.Ticks([]string{"BTCUSDT"}).Ticks; len(quotes) != 1 || quotes[0].Bid != 96 {
				t.Fatalf("REST quotes = %+v", quotes)
			}
		})
	}
}

func TestALiveTradeIsNotReplacedByAnOlderOne(t *testing.T) {
	fake, rest, stream := newFakeBinance(t)
	now := time.Now().UnixMilli()
	fake.trades = []aggTrade{{ID: 1, Price: "95", Quantity: "1", Time: now - 60_000}}
	hold := make(chan struct{})
	fake.holdTrades = hold
	service := startService(t, rest, stream)
	<-fake.connected
	subscriber := service.RegisterTickSubscriber()
	defer subscriber.Close()
	subscriber.Subscribe([]string{"BTCUSDT"})
	waitFor(t, "the read of the last trade", func() bool { return fake.tradeCalls.Load() > 0 })
	fake.send(t, "btcusdt@aggTrade", map[string]any{
		"e": "aggTrade", "E": now, "s": "BTCUSDT", "a": 2, "p": "97", "q": "1", "f": 2, "l": 2, "T": now, "m": true, "M": true,
	})
	if tick, kind := nextQuote(t, subscriber); kind != "tick" || tick.Bid != 97 {
		t.Fatalf("%s with %+v", kind, tick)
	}
	close(hold)
	time.Sleep(200 * time.Millisecond)
	if quotes := service.StreamSnapshot([]string{"BTCUSDT"}).Ticks; len(quotes) != 1 || quotes[0].Bid != 97 {
		t.Fatalf("the price went back: %+v", quotes)
	}
}

func TestAPairPickedAgainShowsTheTradesItMissed(t *testing.T) {
	fake, rest, stream := newFakeBinance(t)
	at := time.Now().Add(-10 * time.Minute).UnixMilli()
	fake.trades = []aggTrade{{ID: 1, Price: "95", Quantity: "1", Time: at}}
	service := startService(t, rest, stream)
	<-fake.connected
	subscriber := service.RegisterTickSubscriber()
	defer subscriber.Close()
	subscriber.Subscribe([]string{"SHIBUSDT"})
	if tick, _ := nextQuote(t, subscriber); tick.Bid != 95 {
		t.Fatalf("first price %+v", tick)
	}
	subscriber.Unsubscribe([]string{"SHIBUSDT"})
	waitFor(t, "unsubscribe", func() bool { return !fake.isSubscribed("shibusdt@aggTrade") })

	fake.mu.Lock()
	fake.trades = append(fake.trades, aggTrade{ID: 2, Price: "98", Quantity: "1", Time: at + 60_000})
	fake.mu.Unlock()
	subscriber.Subscribe([]string{"SHIBUSDT"})
	waitFor(t, "the newer trade", func() bool { tick, _ := nextQuote(t, subscriber); return tick.Bid == 98 })

	// A price nobody looks at any more is forgotten.
	subscriber.Unsubscribe([]string{"SHIBUSDT"})
	service.prune(time.Now())
	if quotes := service.StreamSnapshot([]string{"SHIBUSDT"}).Ticks; len(quotes) != 0 {
		t.Fatalf("still holds %+v", quotes)
	}
}

func TestAMarketThatIsOffStillAnswers(t *testing.T) {
	for _, market := range []Market{Spot, USDMFutures} {
		app := fiber.New()
		NewHandler(NewService(Config{Market: market})).Register(app)
		resp, err := app.Test(httptest.NewRequest(http.MethodGet, "/"+market.Feed+"/symbols", nil))
		if err != nil || resp.StatusCode != http.StatusOK {
			t.Fatalf("%s: %v %v", market.Feed, err, resp)
		}
		var body marketfeed.Snapshot
		if err := json.NewDecoder(resp.Body).Decode(&body); err != nil || !body.Disabled || body.Source != market.Feed {
			t.Fatalf("%s: %+v, error %v", market.Feed, body, err)
		}
	}
}
