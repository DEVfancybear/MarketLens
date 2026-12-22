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

// maxHistoryContextBars bounds the bars a request can ask for. The window holds
// up to a fifth more (historyContextSpare).
const maxHistoryContextBars = 5000

// historyContextSpare is how many bars more than `bars` a window may hold, so
// that its first bar stays while new ones open. `bar_index` counts from that
// bar: a window that always held the newest `bars` moved every mark of a script
// like `bar_index % 20 == 0` with each new bar.
func historyContextSpare(bars int) int { return bars / 5 }

// historyContextRead is how many bars before a chart of `chartBars` candles to
// read for a window of `bars`.
func historyContextRead(chartBars, bars int) int {
	bars = min(bars, maxHistoryContextBars)
	if chartBars <= 0 || bars <= chartBars {
		return 0
	}
	return bars + historyContextSpare(bars) - chartBars
}

// historyContextFromGrid drops the oldest bars in front of a chart so that the
// window opens at a step of a fixed time grid and still holds at least `bars`.
// A step spans the spare bars of a market that never closes, so the first
// `spare` bars of a full window always hold one. The start depends on nothing
// but the bars, so every chart, tick and server instance finds the same one.
func historyContextFromGrid(older []Candle, chartBars, bars int, seconds int64) []Candle {
	step := int64(historyContextSpare(bars)) * seconds
	if step <= 0 {
		return older
	}
	for i := min(len(older)+chartBars-bars, len(older)-1); i > 0; i-- {
		if floorDiv(older[i].Time, step) != floorDiv(older[i-1].Time, step) {
			return older[i:]
		}
	}
	return older
}

func floorDiv(value, by int64) int64 {
	quotient := value / by
	if value%by < 0 {
		quotient--
	}
	return quotient
}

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

// historyContextFlight is a read under way; bars is set when done closes.
type historyContextFlight struct {
	requested int
	done      chan struct{}
	bars      []Candle
}

type historyContextCache struct {
	mu      sync.Mutex
	entries map[historyContextKey]historyContextEntry
	flights map[historyContextKey]*historyContextFlight
	order   []historyContextKey
	now     func() time.Time
}

func newHistoryContextCache() *historyContextCache {
	return &historyContextCache{
		entries: make(map[historyContextKey]historyContextEntry),
		flights: make(map[historyContextKey]*historyContextFlight),
		now:     time.Now,
	}
}

// read returns the bars before key.before: from the cache, from a read of them
// that is under way, or by starting one. A started read does not end with the
// request that started it: another one may wait for it, or need it next.
func (c *historyContextCache) read(
	ctx context.Context, key historyContextKey, need int, load func(context.Context) (bars []Candle, complete bool),
) []Candle {
	c.mu.Lock()
	if bars, ok := c.getLocked(key, need); ok {
		c.mu.Unlock()
		return bars
	}
	flight := c.flights[key]
	if flight == nil || flight.requested < need {
		flight = &historyContextFlight{requested: need, done: make(chan struct{})}
		c.flights[key] = flight
		go func() {
			read, cancel := context.WithTimeout(context.WithoutCancel(ctx), securityHistoryTimeout)
			defer cancel()
			bars, complete := load(read)
			flight.bars = bars
			// A failed or timed-out read is not kept: the next request tries again.
			if complete && read.Err() == nil && len(bars) > 0 {
				c.put(key, need, flight.bars)
			}
			c.mu.Lock()
			if c.flights[key] == flight {
				delete(c.flights, key)
			}
			c.mu.Unlock()
			close(flight.done)
		}()
	}
	c.mu.Unlock()
	select {
	case <-flight.done:
		return flight.bars
	case <-ctx.Done():
		return nil
	}
}

func (c *historyContextCache) getLocked(key historyContextKey, need int) ([]Candle, bool) {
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

// withHistoryContext prepends feed bars that open strictly before the chart's
// first candle, for at least `bars` in total. Without a history source, a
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
	need := historyContextRead(len(chart), bars)
	// A new chart bar decreases need without changing the strict-before cursor.
	older := h.barsBefore(ctx, symbol, timeframe, period, first, need)
	if len(older) > need {
		older = older[len(older)-need:]
	}
	older = historyContextFromGrid(older, len(chart), bars, period.seconds)
	if len(older) == 0 {
		return historyContextWindow{candles: candles}
	}
	merged := make([]Candle, 0, len(older)+len(chart))
	merged = append(merged, older...)
	merged = append(merged, chart...)
	return historyContextWindow{candles: merged, chartFrom: first}
}

// barsBefore reads `need` feed bars that open before `first`.
func (h *Handler) barsBefore(
	ctx context.Context, symbol, timeframe string, period timeframePeriod, first int64, need int,
) []Candle {
	// The feeds take symbols in any case; the history endpoint upper-cases them.
	key := historyContextKey{symbol: strings.ToUpper(symbol), timeframe: strings.TrimSpace(timeframe), before: first}
	return h.historyContext.read(ctx, key, need, func(read context.Context) ([]Candle, bool) {
		bars, complete := h.history.SecurityBars(read, symbol, securityUse{period: period}.frame(), first, need)
		return olderThan(bars, first, need), complete
	})
}

// PrepareHistoryContext reads the bars a chart of `chartBars` candles from
// `before` on needs in front of it for a window of `contextBars`, in the
// background. The chart's history endpoint calls it while it answers with the
// bars from `before` on: the indicator request that follows, one round trip
// later, finds its warm-up bars read or on their way instead of waiting for
// the whole read. The bars its scripts are likely to request on other
// timeframes follow: they start where these bars do.
func (h *Handler) PrepareHistoryContext(symbol, timeframe string, before int64, chartBars, contextBars int) {
	symbol = strings.TrimSpace(symbol)
	period, ok := parseTimeframePeriod(timeframe)
	contextBars = min(contextBars, maxHistoryContextBars)
	count := historyContextRead(chartBars, contextBars)
	if h.history == nil || symbol == "" || !ok || period.seconds <= 0 || before <= 0 || count <= 0 {
		return
	}
	go func() {
		ctx := h.securityContext(context.Background())
		first := before
		if older := h.barsBefore(ctx, symbol, timeframe, period, before, count); len(older) > 0 {
			older = older[max(0, len(older)-count):]
			first = historyContextFromGrid(older, chartBars, contextBars, period.seconds)[0].Time
		}
		for _, use := range h.securityCache.uses.recent() {
			if use.period.seconds > period.seconds {
				newSecurityHistorySource(ctx, symbol).warmupBars(ctx, use, use.calendar.periodStart(first, use.period), true)
			}
		}
	}()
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
