package pineruntime

import (
	"context"
	"strings"
	"sync"
	"time"
)

// History context: Pine runs a script from the first bar of the accessible
// dataset, not from the viewport, so an EMA or RSI on a 900-bar 1m chart needs
// older bars to match TradingView. The browser used to download those bars
// (GET history limit=5000) and post them with every computation, about 500 KB
// up and the same plots back for bars it never draws, once a second per chart.
// A request now names how many bars the script should see
// (`historyContextBars`); the server prepends the missing older bars from the
// symbol's own feed and answers only for the chart's bars.

// maxHistoryContextBars bounds the bars one computation runs on.
const maxHistoryContextBars = maxCompileCandles

// historyContextCacheEntries bounds the warm-up reads kept in memory. The bars
// before a chart's first candle are closed and do not change, so a live chart
// reads them once instead of once per tick.
const historyContextCacheEntries = 64

// historyContextTTL bounds how long a warm-up read is reused: a broker can
// still correct closed bars (the browser refreshes its own series then).
const historyContextTTL = 10 * time.Minute

type historyContextKey struct {
	symbol    string
	timeframe string
	before    int64
}

type historyContextEntry struct {
	bars      []Candle
	requested int
	readAt    time.Time
}

type historyContextCache struct {
	mu      sync.Mutex
	entries map[historyContextKey]historyContextEntry
	order   []historyContextKey
	now     func() time.Time
}

func newHistoryContextCache() *historyContextCache {
	return &historyContextCache{entries: make(map[historyContextKey]historyContextEntry), now: time.Now}
}

func (c *historyContextCache) get(key historyContextKey, need int) ([]Candle, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	entry, ok := c.entries[key]
	// A short response at the beginning of the feed still covers the original
	// request. A shorter chart with the same start may need a deeper read.
	if !ok || entry.requested < need || c.now().Sub(entry.readAt) > historyContextTTL {
		return nil, false
	}
	return entry.bars, true
}

func (c *historyContextCache) put(key historyContextKey, requested int, bars []Candle) {
	c.mu.Lock()
	defer c.mu.Unlock()
	now := c.now()
	if prev, ok := c.entries[key]; !ok {
		c.order = append(c.order, key)
	} else if prev.requested > requested && now.Sub(prev.readAt) <= historyContextTTL {
		// A concurrent smaller read finishing last must not shrink coverage.
		return
	}
	c.entries[key] = historyContextEntry{bars: bars, requested: requested, readAt: now}
	for len(c.order) > historyContextCacheEntries {
		delete(c.entries, c.order[0])
		c.order = c.order[1:]
	}
}

// historyContextWindow is the candle list a computation runs on: the chart's
// candles, with older feed bars in front when the request asked for them.
type historyContextWindow struct {
	candles []Candle
	// chartFrom is the time of the chart's first candle when older bars were
	// prepended (series points before it are not sent back), else 0.
	chartFrom int64
}

// withHistoryContext prepends up to bars-len(candles) feed bars that open
// strictly before the chart's first candle. Without a history source, a
// symbol, a known timeframe or any older bars it returns the chart candles.
func (h *Handler) withHistoryContext(
	ctx context.Context, symbol, timeframe string, candles []Candle, bars int,
) historyContextWindow {
	chart := normalizeRuntimeCandles(candles)
	bars = min(bars, maxHistoryContextBars)
	symbol = strings.TrimSpace(symbol)
	if h.history == nil || symbol == "" || len(chart) == 0 || bars <= len(chart) {
		return historyContextWindow{candles: candles}
	}
	period, ok := parseTimeframePeriod(timeframe)
	if !ok || period.seconds <= 0 {
		return historyContextWindow{candles: candles}
	}
	first := chart[0].Time
	need := bars - len(chart)
	// A new chart bar decreases need without changing the strict-before cursor.
	key := historyContextKey{symbol: symbol, timeframe: strings.TrimSpace(timeframe), before: first}
	older, cached := h.historyContext.get(key, need)
	if !cached {
		read, cancel := context.WithTimeout(ctx, securityHistoryTimeout)
		defer cancel()
		frame := SecurityTimeframe{Seconds: period.seconds}
		if period.unit != 0 {
			frame = SecurityTimeframe{Unit: string(period.unit), Amount: period.amount, Seconds: period.seconds}
		}
		older = olderThan(h.history.SecurityBars(read, symbol, frame, first, need), first, need)
		// A failed or timed-out read is not cached: the next tick tries again.
		if read.Err() == nil && len(older) > 0 {
			h.historyContext.put(key, need, older)
		}
	}
	if len(older) > need {
		older = older[len(older)-need:]
	}
	if len(older) == 0 {
		return historyContextWindow{candles: candles}
	}
	merged := make([]Candle, 0, len(older)+len(chart))
	merged = append(merged, older...)
	merged = append(merged, chart...)
	return historyContextWindow{candles: merged, chartFrom: first}
}

// olderThan keeps the last `count` usable bars that open before `before`,
// oldest first.
func olderThan(bars []Candle, before int64, count int) []Candle {
	out := make([]Candle, 0, len(bars))
	for _, bar := range normalizeRuntimeCandles(bars) {
		if bar.Time < before {
			out = append(out, bar)
		}
	}
	if len(out) > count {
		out = out[len(out)-count:]
	}
	return out
}

// indicatorNeedsHistoryContext says whether a script depends on bars before
// the chart window: an explicit config flag, else its Pine source.
func indicatorNeedsHistoryContext(req IndicatorRuntimeRequest) bool {
	if flag, ok := req.Config["requiresHistoryContext"].(bool); ok {
		return flag
	}
	source := indicatorSourceCode(req)
	if source == "" {
		builtIn, _, err := builtInPineSource(req.IndicatorType)
		if err != nil {
			return false
		}
		source = builtIn
	}
	return pineSourceNeedsHistoryContext(source)
}

// chartBarsOnly drops the points of prepended history bars from ordinary
// series: the chart draws values only on its own bars. Reference series
// (hline/fill, extendToVisibleRange) keep every point, the chart projects
// their last value. The cached response is never modified.
func chartBarsOnly(result IndicatorResult, chartFrom int64) IndicatorResult {
	if chartFrom <= 0 {
		return result
	}
	series := make([]IndicatorSeries, len(result.Series))
	for index, item := range result.Series {
		series[index] = item
		if item.ExtendToVisibleRange != nil && *item.ExtendToVisibleRange {
			continue
		}
		dropped := 0
		for _, point := range item.Data {
			if point.Time < chartFrom {
				dropped++
			}
		}
		if dropped == 0 {
			continue
		}
		kept := make([]LinePoint, 0, len(item.Data)-dropped)
		for _, point := range item.Data {
			if point.Time >= chartFrom {
				kept = append(kept, point)
			}
		}
		series[index].Data = kept
	}
	result.Series = series
	return result
}
