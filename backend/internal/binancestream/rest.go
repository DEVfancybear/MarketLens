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
	http    *http.Client
	slots   chan struct{}

	mu           sync.Mutex
	blockedUntil time.Time
}

func newRESTClient(baseURL, apiPath string, client *http.Client, concurrency int) *restClient {
	if client == nil {
		client = &http.Client{Timeout: 20 * time.Second}
	}
	if concurrency <= 0 {
		concurrency = 4
	}
	return &restClient{
		baseURL: strings.TrimRight(baseURL, "/"),
		apiPath: apiPath,
		http:    client,
		slots:   make(chan struct{}, concurrency),
	}
}

var errRateLimited = errors.New("Binance asked to back off (rate limit)")

func (c *restClient) get(ctx context.Context, path string, query url.Values, out any) error {
	c.mu.Lock()
	blocked := time.Until(c.blockedUntil)
	c.mu.Unlock()
	if blocked > 0 {
		return fmt.Errorf("%w for %s", errRateLimited, blocked.Round(time.Second))
	}

	select {
	case c.slots <- struct{}{}:
	case <-ctx.Done():
		return ctx.Err()
	}
	defer func() { <-c.slots }()

	endpoint := c.baseURL + c.apiPath + path
	if len(query) > 0 {
		endpoint += "?" + query.Encode()
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return err
	}
	resp, err := c.http.Do(req)
	if err != nil {
		return fmt.Errorf("Binance %s: %w", path, err)
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode == http.StatusTeapot {
		wait := retryAfter(resp.Header.Get("Retry-After"))
		c.mu.Lock()
		if until := time.Now().Add(wait); until.After(c.blockedUntil) {
			c.blockedUntil = until
		}
		c.mu.Unlock()
		return fmt.Errorf("%w (HTTP %d, retry after %s)", errRateLimited, resp.StatusCode, wait)
	}
	if resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return fmt.Errorf("Binance %s: HTTP %d %s", path, resp.StatusCode, strings.TrimSpace(string(body)))
	}
	return json.NewDecoder(resp.Body).Decode(out)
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
// time (inclusive), startTimeMS > 0 the oldest. Paginates past 1000 bars.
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
	// Backward pages from endTime (or now).
	end := endTimeMS
	for len(collected) < limit {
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
	return marketfeed.NormalizeCandles(collected), nil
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
