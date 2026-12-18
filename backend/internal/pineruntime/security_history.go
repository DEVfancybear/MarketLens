package pineruntime

import (
	"context"
	"fmt"
	"sort"
	"time"
)

// SecurityHistory supplies bars of a request.security timeframe that are older
// than the chart window. TradingView runs request.security on the requested
// timeframe's own history, so `ta.sma(high - low, 10)[1]` on "D" already has
// ten days on the first chart day. Aggregating only the chart's bars leaves
// those first days na or averaged over a partial window.
type SecurityHistory interface {
	// SecurityBars returns up to count bars of timeframe for symbol that open
	// strictly before `before` (Unix seconds), oldest first, or nil.
	SecurityBars(ctx context.Context, symbol string, timeframe SecurityTimeframe, before int64, count int) []Candle
}

// SecurityTimeframe is a request.security timeframe: Unit "D", "W" or "M" with
// Amount, or an empty Unit with Seconds for intraday periods.
type SecurityTimeframe struct {
	Unit    string
	Amount  int64
	Seconds int64
}

// securityHistoryBars is how many older bars of the requested timeframe are
// loaded: enough for long warm-ups (a 200-day average) on every timeframe.
const securityHistoryBars = 500

// securityHistoryTimeout bounds a history read so a slow data source delays
// the indicator instead of failing it; without history the chart bars are
// used alone.
const securityHistoryTimeout = 3 * time.Second

type securityHistoryContextKey struct{}
type securityCacheContextKey struct{}

// User-supplied sources stay uncached unless the API handler owns the
// lifetime of both the source and this bounded closed-bar cache.
func (h *Handler) securityContext(ctx context.Context) context.Context {
	if h.securityCache != nil {
		ctx = context.WithValue(ctx, securityCacheContextKey{}, h.securityCache)
	}
	return WithSecurityHistory(ctx, h.history)
}

// WithSecurityHistory attaches the history source request.security reads in
// Compile and ComputeIndicatorRuntime.
func WithSecurityHistory(ctx context.Context, source SecurityHistory) context.Context {
	if source == nil {
		return ctx
	}
	return context.WithValue(ctx, securityHistoryContextKey{}, source)
}

// securityHistorySource is the per-request history reader shared by the
// vector engine and the stateful VM.
type securityHistorySource struct {
	ctx    context.Context
	source SecurityHistory
	symbol string
}

func newSecurityHistorySource(ctx context.Context, symbol string) securityHistorySource {
	source, _ := ctx.Value(securityHistoryContextKey{}).(SecurityHistory)
	return securityHistorySource{ctx: ctx, source: source, symbol: symbol}
}

// Several request.security expressions can read the same warm-up window.
// Only include the first chart bucket when a later bucket proves it closed.
// The two cases use distinct cursors so a live daily bar cannot leak into replay.
func (h securityHistorySource) warmupBars(ctx context.Context, frame SecurityTimeframe, first int64, closed bool) []Candle {
	before := first
	if closed {
		before++
	}
	const count = securityHistoryBars + 1
	cache, _ := ctx.Value(securityCacheContextKey{}).(*historyContextCache)
	if cache == nil {
		return h.source.SecurityBars(ctx, h.symbol, frame, first+1, securityHistoryBars+1)
	}
	key := historyContextKey{
		symbol: h.symbol, before: before,
		timeframe: fmt.Sprintf("%s/%d/%d", frame.Unit, frame.Amount, frame.Seconds),
	}
	if bars, ok := cache.get(key, count); ok {
		return bars
	}
	// Preserve the original feed window even when the feed is missing the
	// first bucket. In that case all count bars are older and usable.
	bars := h.source.SecurityBars(ctx, h.symbol, frame, first+1, count)
	complete := make([]Candle, 0, len(bars))
	for _, bar := range bars {
		if bar.Time < before {
			complete = append(complete, bar)
		}
	}
	if ctx.Err() == nil && len(complete) > 0 {
		cache.put(key, count, complete)
	}
	return complete
}

// withHistory returns the request.security target bars with complete older
// bars of period prepended, and how many were prepended. A first bucket that
// the chart window starts in the middle of is replaced by the complete bar
// when the chart also has a later bucket (that period closed before the last
// chart bar, so no future data reaches earlier bars). History bars that do not
// open on the calendar's period boundary (another session calendar) are never
// mixed with the chart's buckets.
func (h securityHistorySource) withHistory(buckets []Candle, period timeframePeriod, calendar tradingCalendar) ([]Candle, int) {
	if h.source == nil || h.symbol == "" || len(buckets) == 0 || period.seconds <= 0 {
		return buckets, 0
	}
	ctx, cancel := context.WithTimeout(h.ctx, securityHistoryTimeout)
	defer cancel()
	timeframe := SecurityTimeframe{Seconds: period.seconds}
	if period.unit != 0 {
		timeframe = SecurityTimeframe{Unit: string(period.unit), Amount: period.amount, Seconds: period.seconds}
	}
	first := buckets[0].Time
	bars := h.warmupBars(ctx, timeframe, first, len(buckets) > 1)
	older := make([]Candle, 0, len(bars))
	for _, bar := range bars {
		if bar.Time > first || calendar.periodStart(bar.Time, period) != bar.Time {
			continue
		}
		if bar.Time == first {
			if len(buckets) > 1 {
				buckets = append([]Candle{bar}, buckets[1:]...)
			}
			continue
		}
		older = append(older, bar)
	}
	if len(older) == 0 {
		return buckets, 0
	}
	sort.SliceStable(older, func(i, j int) bool { return older[i].Time < older[j].Time })
	out := make([]Candle, 0, len(older)+len(buckets))
	out = append(out, older...)
	out = append(out, buckets...)
	return out, len(older)
}
