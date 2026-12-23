package binancestream

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/marketlens/backend/internal/marketfeed"
)

// klinePageLimit is the most bars read per klines call (spot's maximum;
// futures allow 1500 but weigh more above 1000).
const klinePageLimit = 1000

// aggTradePageLimit is the most trades per aggTrades call.
const aggTradePageLimit = 1000

// restClient talks to one Binance public REST API (spot /api/v3, USDⓈ-M
// futures /fapi/v1). It bounds concurrency
// and stops calling while Binance asks to back off (429/418 + Retry-After),
// because ignoring a 429 gets the server's IP banned for every user.
type restClient struct {
	baseURL string
	apiPath string
	// clients keep connections of their own: the second one sends a request
	// again when the first one's connection gives no answer.
	clients [2]*http.Client
	// patience is how long a request may stay without an answer before it is
	// sent again. Of 450 answers with 1000 bars, 99% took under 0.5 s and the
	// slowest 0.7 s.
	patience time.Duration
	slots    chan struct{}
	now      func() time.Time

	mu           sync.Mutex
	blockedUntil time.Time
}

func newRESTClient(baseURL, apiPath string, concurrency int) *restClient {
	if concurrency <= 0 {
		// The five pages of the longest window, and room for other charts.
		concurrency = 8
	}
	client := &restClient{
		baseURL:  strings.TrimRight(baseURL, "/"),
		apiPath:  apiPath,
		patience: 800 * time.Millisecond,
		slots:    make(chan struct{}, concurrency),
		now:      time.Now,
	}
	for i := range client.clients {
		transport := http.DefaultTransport.(*http.Transport).Clone()
		// A connection that died without a word is found by a ping, not by the
		// next chart.
		transport.HTTP2 = &http.HTTP2Config{SendPingTimeout: 15 * time.Second, PingTimeout: 5 * time.Second}
		client.clients[i] = &http.Client{Timeout: restReadTimeout, Transport: transport}
	}
	return client
}

func (c *restClient) closeIdle() {
	for _, client := range c.clients {
		client.CloseIdleConnections()
	}
}

var errRateLimited = errors.New("Binance asked to back off (rate limit)")

// blocked is how much longer Binance wants no calls.
func (c *restClient) blocked() time.Duration {
	c.mu.Lock()
	defer c.mu.Unlock()
	return time.Until(c.blockedUntil)
}

func (c *restClient) backOff(wait time.Duration) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if until := time.Now().Add(wait); until.After(c.blockedUntil) {
		c.blockedUntil = until
	}
}

func (c *restClient) get(ctx context.Context, path string, query url.Values, out any) error {
	return c.getPath(ctx, c.apiPath+path, query, out)
}

// getPath is get for an endpoint of another API version.
func (c *restClient) getPath(ctx context.Context, path string, query url.Values, out any) error {
	if blocked := c.blocked(); blocked > 0 {
		return fmt.Errorf("%w for %s", errRateLimited, blocked.Round(time.Second))
	}

	select {
	case c.slots <- struct{}{}:
	case <-ctx.Done():
		return ctx.Err()
	}
	defer func() { <-c.slots }()

	endpoint := c.baseURL + path
	if len(query) > 0 {
		endpoint += "?" + query.Encode()
	}
	resp, done, err := c.fetch(ctx, endpoint)
	if err != nil {
		return fmt.Errorf("Binance %s: %w", path, err)
	}
	defer done()

	if resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode == http.StatusTeapot {
		wait := retryAfter(resp.Header.Get("Retry-After"))
		c.backOff(wait)
		return fmt.Errorf("%w (HTTP %d, retry after %s)", errRateLimited, resp.StatusCode, wait)
	}
	if resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return fmt.Errorf("Binance %s: HTTP %d %s", path, resp.StatusCode, strings.TrimSpace(string(body)))
	}
	return json.NewDecoder(resp.Body).Decode(out)
}

// fetch sends a GET, and once more on a connection of its own when the first
// one fails or gives no answer for `patience`. A connection can die without a
// word (a router forgot it), and a chart then waited for the whole time limit.
// The first answer counts, whatever its status: only silence is asked again.
// The caller calls done when it has read the body.
func (c *restClient) fetch(ctx context.Context, endpoint string) (resp *http.Response, done func(), err error) {
	type answer struct {
		attempt int
		resp    *http.Response
		err     error
	}
	answers := make(chan answer, len(c.clients))
	var cancels [len(c.clients)]context.CancelFunc
	sent, open := 0, 0
	send := func() {
		attempt := sent
		attemptCtx, cancel := context.WithCancel(ctx)
		cancels[attempt] = cancel
		sent, open = sent+1, open+1
		go func() {
			req, err := http.NewRequestWithContext(attemptCtx, http.MethodGet, endpoint, nil)
			if err != nil {
				answers <- answer{attempt: attempt, err: err}
				return
			}
			resp, err := c.clients[attempt].Do(req)
			answers <- answer{attempt: attempt, resp: resp, err: err}
		}()
	}
	// closeOthers ends the attempts still under way.
	closeOthers := func(kept int) {
		for attempt, cancel := range cancels {
			if cancel != nil && attempt != kept {
				cancel()
			}
		}
		if open > 0 {
			go func(late int) {
				for range late {
					if other := <-answers; other.resp != nil {
						_ = other.resp.Body.Close()
					}
				}
			}(open)
		}
	}

	send()
	silence := time.NewTimer(c.patience)
	defer silence.Stop()
	for {
		select {
		case got := <-answers:
			open--
			if got.err == nil {
				closeOthers(got.attempt)
				return got.resp, func() {
					_ = got.resp.Body.Close()
					cancels[got.attempt]()
				}, nil
			}
			err = got.err
		case <-silence.C:
		}
		if sent < len(c.clients) && ctx.Err() == nil && c.blocked() <= 0 {
			send()
		}
		if open == 0 {
			closeOthers(-1)
			return nil, nil, err
		}
	}
}

func retryAfter(raw string) time.Duration {
	seconds, err := strconv.Atoi(strings.TrimSpace(raw))
	if err != nil || seconds <= 0 {
		return 30 * time.Second
	}
	return time.Duration(seconds) * time.Second
}

// exchangeSymbol is one exchangeInfo item (fields we use). ContractType is
// futures only ("PERPETUAL").
type exchangeSymbol struct {
	Symbol       string `json:"symbol"`
	Status       string `json:"status"`
	BaseAsset    string `json:"baseAsset"`
	QuoteAsset   string `json:"quoteAsset"`
	ContractType string `json:"contractType"`
	Filters      []struct {
		FilterType string `json:"filterType"`
		TickSize   string `json:"tickSize"`
	} `json:"filters"`
}

func (c *restClient) exchangeInfo(ctx context.Context, query url.Values) ([]exchangeSymbol, error) {
	var body struct {
		Symbols []exchangeSymbol `json:"symbols"`
	}
	if err := c.get(ctx, "/exchangeInfo", query, &body); err != nil {
		return nil, err
	}
	return body.Symbols, nil
}

// klines reads up to `limit` bars. endTimeMS > 0 bounds the newest bar's open
// time (inclusive), startTimeMS > 0 the oldest. Past 1000 bars it reads pages.
func (c *restClient) klines(ctx context.Context, symbol, interval string, limit int, startTimeMS, endTimeMS int64) ([]marketfeed.Candle, error) {
	if limit <= 0 {
		return []marketfeed.Candle{}, nil
	}
	collected := make([]marketfeed.Candle, 0, limit)
	if startTimeMS > 0 {
		// Forward pages from startTime.
		start := startTimeMS
		for len(collected) < limit {
			page := min(limit-len(collected), klinePageLimit)
			candles, err := c.klinePage(ctx, symbol, interval, page, start, endTimeMS)
			if err != nil {
				return nil, err
			}
			collected = append(collected, candles...)
			if len(candles) < page {
				break
			}
			start = candles[len(candles)-1].Time*1000 + 1
		}
		return marketfeed.NormalizeCandles(collected), nil
	}
	// Backward from endTime (or now): the pages of a long window together, then
	// one by one what a halt left out.
	end, more := endTimeMS, true
	if step := intervalStepMS(interval); limit > klinePageLimit && step > 0 {
		var err error
		if collected, more, err = c.klineSpans(ctx, symbol, interval, step, limit, endTimeMS); err != nil {
			return nil, err
		}
		if len(collected) > 0 {
			end = collected[0].Time*1000 - 1
		}
	}
	for more && len(collected) < limit {
		page := min(limit-len(collected), klinePageLimit)
		candles, err := c.klinePage(ctx, symbol, interval, page, 0, end)
		if err != nil {
			return nil, err
		}
		collected = append(candles, collected...)
		if len(candles) < page {
			break
		}
		end = candles[0].Time*1000 - 1
	}
	collected = marketfeed.NormalizeCandles(collected)
	return collected[max(0, len(collected)-limit):], nil
}

// klineClockSkewBars is how many bars this computer's clock may be behind
// Binance's without a long window missing its newest bars.
const klineClockSkewBars = 10

// intervalStepMS is the time between two bars, 0 for months.
func intervalStepMS(interval string) int64 {
	timeframe, ok := appTimeframe(interval)
	if !ok || timeframe == "1M" {
		return 0
	}
	return marketfeed.TimeframeSeconds(timeframe) * 1000
}

// klineSpans reads the time that `limit` bars before endTimeMS (or now) take
// when none is missing, all its pages at once. A page is a span of time, so
// it needs no answer of another page, and no bar can fall between two. The
// oldest page has no start: when it is short, the pair has no older bars.
// A market that halted has fewer bars in a span, and `more` before them.
func (c *restClient) klineSpans(
	ctx context.Context, symbol, interval string, step int64, limit int, endTimeMS int64,
) (candles []marketfeed.Candle, more bool, err error) {
	newest, bars := endTimeMS, limit
	if newest <= 0 {
		newest, bars = c.now().UnixMilli()+klineClockSkewBars*step, limit+klineClockSkewBars
	}
	// No bar opens before 1970, and Binance takes no time before it.
	bars = int(min(int64(bars), newest/step))
	ctx, cancel := context.WithCancelCause(ctx)
	defer cancel(nil)
	pages := make([][]marketfeed.Candle, (bars+klinePageLimit-1)/klinePageLimit)
	var wait sync.WaitGroup
	for i := range pages {
		wait.Go(func() {
			to, from, count := newest-int64(i*klinePageLimit)*step, int64(0), klinePageLimit
			if i < len(pages)-1 {
				from = to - int64(count)*step + 1
			} else {
				count = bars - i*klinePageLimit
			}
			page, err := c.klinePage(ctx, symbol, interval, count, from, to)
			if err != nil {
				cancel(err)
			} else if i == len(pages)-1 {
				more = len(page) >= count
			}
			pages[i] = page
		})
	}
	wait.Wait()
	if err := context.Cause(ctx); err != nil {
		return nil, false, err
	}
	for i := len(pages) - 1; i >= 0; i-- {
		candles = append(candles, pages[i]...)
	}
	return candles, more, nil
}

func (c *restClient) klinePage(ctx context.Context, symbol, interval string, limit int, startTimeMS, endTimeMS int64) ([]marketfeed.Candle, error) {
	query := url.Values{
		"symbol":   {symbol},
		"interval": {interval},
		"limit":    {strconv.Itoa(limit)},
	}
	if startTimeMS > 0 {
		query.Set("startTime", strconv.FormatInt(startTimeMS, 10))
	}
	if endTimeMS > 0 {
		query.Set("endTime", strconv.FormatInt(endTimeMS, 10))
	}
	var rows [][]json.RawMessage
	if err := c.get(ctx, "/klines", query, &rows); err != nil {
		return nil, err
	}
	candles := make([]marketfeed.Candle, 0, len(rows))
	for _, row := range rows {
		if candle, ok := parseKlineRow(row); ok {
			candles = append(candles, candle)
		}
	}
	return candles, nil
}

// parseKlineRow reads [openTime, open, high, low, close, volume, ...].
func parseKlineRow(row []json.RawMessage) (marketfeed.Candle, bool) {
	if len(row) < 6 {
		return marketfeed.Candle{}, false
	}
	var openTime int64
	if err := json.Unmarshal(row[0], &openTime); err != nil {
		return marketfeed.Candle{}, false
	}
	var values [5]string
	for i := range values {
		if err := json.Unmarshal(row[i+1], &values[i]); err != nil {
			return marketfeed.Candle{}, false
		}
	}
	return parseCandle(openTime, values[0], values[1], values[2], values[3], values[4])
}

// parseCandle builds a bar from Binance's decimal strings (open time in ms).
func parseCandle(openTimeMS int64, open, high, low, closePrice, volume string) (marketfeed.Candle, bool) {
	var values [5]float64
	for i, text := range [5]string{open, high, low, closePrice, volume} {
		value, err := strconv.ParseFloat(text, 64)
		if err != nil || math.IsNaN(value) || math.IsInf(value, 0) {
			return marketfeed.Candle{}, false
		}
		values[i] = value
	}
	if openTimeMS <= 0 || !(values[0] > 0) {
		return marketfeed.Candle{}, false
	}
	return marketfeed.Candle{
		Time:   openTimeMS / 1000,
		Open:   values[0],
		High:   values[1],
		Low:    values[2],
		Close:  values[3],
		Volume: values[4],
	}, true
}

// aggTrade is one aggTrades item (same fields as the @aggTrade stream).
type aggTrade struct {
	ID       int64  `json:"a"`
	Price    string `json:"p"`
	Quantity string `json:"q"`
	Time     int64  `json:"T"`
}

// lastAggTrade is Market.lastTrade of the spot market. False: never traded.
func lastAggTrade(ctx context.Context, c *restClient, symbol string) (trade, bool, error) {
	var rows []aggTrade
	err := c.get(ctx, "/aggTrades", url.Values{"symbol": {symbol}, "limit": {"1"}}, &rows)
	if err != nil || len(rows) == 0 {
		return trade{}, false, err
	}
	last := rows[len(rows)-1]
	parsed, ok := parseTrade(last.Price, last.Quantity, last.Time)
	return parsed, ok, nil
}

// tickerPrice is Market.lastTrade of the futures market.
func tickerPrice(ctx context.Context, c *restClient, symbol string) (trade, bool, error) {
	var last struct {
		Price string `json:"price"`
		Time  int64  `json:"time"`
	}
	if err := c.getPath(ctx, "/fapi/v2/ticker/price", url.Values{"symbol": {symbol}}, &last); err != nil {
		return trade{}, false, err
	}
	parsed, ok := parseTrade(last.Price, "0", last.Time)
	return parsed, ok, nil
}

// aggTrades reads trades from startTimeMS on, up to maxPages pages.
func (c *restClient) aggTrades(ctx context.Context, symbol string, startTimeMS, endTimeMS int64, maxPages int) ([]trade, error) {
	out := make([]trade, 0)
	var fromID int64 = -1
	for page := 0; page < maxPages; page++ {
		query := url.Values{"symbol": {symbol}, "limit": {strconv.Itoa(aggTradePageLimit)}}
		if fromID >= 0 {
			query.Set("fromId", strconv.FormatInt(fromID, 10))
		} else {
			query.Set("startTime", strconv.FormatInt(startTimeMS, 10))
			// startTime+endTime must span less than one hour.
			query.Set("endTime", strconv.FormatInt(min(endTimeMS, startTimeMS+time.Hour.Milliseconds()-1), 10))
		}
		var rows []aggTrade
		if err := c.get(ctx, "/aggTrades", query, &rows); err != nil {
			return out, err
		}
		for _, row := range rows {
			if row.Time > endTimeMS {
				return out, nil
			}
			if parsed, ok := parseTrade(row.Price, row.Quantity, row.Time); ok {
				out = append(out, parsed)
			}
		}
		if len(rows) < aggTradePageLimit {
			return out, nil
		}
		fromID = rows[len(rows)-1].ID + 1
	}
	return out, nil
}
