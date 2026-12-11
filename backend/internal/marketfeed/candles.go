package marketfeed

import (
	"context"
	"sort"
	"time"
)

// MaxHistoryLimit is the largest window any history endpoint returns. It is
// the same 5000-bar cap as the browser store and the Pine runtime.
const MaxHistoryLimit = 5000

// DefaultHistoryLimit is used when a request names no limit.
const DefaultHistoryLimit = 1500

// NormalizeSymbol upper-cases a symbol and drops whitespace.
func NormalizeSymbol(symbol string) string {
	b := make([]byte, 0, len(symbol))
	for i := 0; i < len(symbol); i++ {
		c := symbol[i]
		if c >= 'a' && c <= 'z' {
			c -= 'a' - 'A'
		}
		if c != ' ' && c != '\t' && c != '\r' && c != '\n' {
			b = append(b, c)
		}
	}
	return string(b)
}

// NormalizeSymbols normalizes, drops empty and duplicate symbols, keeping order.
func NormalizeSymbols(symbols []string) []string {
	out := make([]string, 0, len(symbols))
	seen := make(map[string]struct{}, len(symbols))
	for _, raw := range symbols {
		symbol := NormalizeSymbol(raw)
		if symbol == "" {
			continue
		}
		if _, ok := seen[symbol]; ok {
			continue
		}
		seen[symbol] = struct{}{}
		out = append(out, symbol)
	}
	return out
}

// NormalizeTimeframe maps a timeframe to the app's names ("1m" ... "1M"), or
// "" when unsupported.
func NormalizeTimeframe(timeframe string) string {
	switch timeframe {
	case "1m", "3m", "5m", "15m", "30m", "1H", "2H", "4H", "1D", "1W", "1M":
		return timeframe
	case "1h":
		return "1H"
	case "2h":
		return "2H"
	case "4h":
		return "4H"
	case "1d":
		return "1D"
	case "1w":
		return "1W"
	case "1mo":
		return "1M"
	default:
		return ""
	}
}

// TimeframeSeconds is the nominal bar length. Monthly bars ("1M", not "1m")
// follow the calendar; the nominal 31 days only sizes look-ahead windows.
func TimeframeSeconds(timeframe string) int64 {
	switch timeframe {
	case "1m":
		return 60
	case "3m":
		return 180
	case "5m":
		return 300
	case "15m":
		return 900
	case "30m":
		return 1800
	case "1H":
		return 3600
	case "2H":
		return 7200
	case "4H":
		return 14400
	case "1D":
		return 86400
	case "1W":
		return 604800
	case "1M":
		return 2678400
	default:
		return 0
	}
}

// ClampLimit bounds a requested bar count to (0, MaxHistoryLimit].
func ClampLimit(limit int) int {
	if limit <= 0 {
		return DefaultHistoryLimit
	}
	if limit > MaxHistoryLimit {
		return MaxHistoryLimit
	}
	return limit
}

// LimitCandles returns the newest `limit` bars strictly before `before`
// (0 = no bound), sorted and deduplicated.
func LimitCandles(candles []Candle, limit int, before int64) []Candle {
	if len(candles) == 0 {
		return []Candle{}
	}
	normalized := NormalizeCandles(candles)
	filtered := make([]Candle, 0, len(normalized))
	for _, candle := range normalized {
		if before > 0 && candle.Time >= before {
			continue
		}
		filtered = append(filtered, candle)
	}
	if len(filtered) > limit {
		filtered = filtered[len(filtered)-limit:]
	}
	return append([]Candle(nil), filtered...)
}

// LimitCandlesAround returns up to `limit` bars centred on the first bar at
// or after `requestedTime`, plus that bar's time (0 when none exists).
func LimitCandlesAround(candles []Candle, limit int, requestedTime int64) ([]Candle, int64) {
	if len(candles) == 0 || requestedTime <= 0 {
		return []Candle{}, 0
	}
	sorted := NormalizeCandles(candles)
	resolvedIndex := sort.Search(len(sorted), func(index int) bool {
		return sorted[index].Time >= requestedTime
	})
	if resolvedIndex >= len(sorted) {
		return []Candle{}, 0
	}
	limit = ClampLimit(limit)
	start := resolvedIndex - limit/2
	if start < 0 {
		start = 0
	}
	end := start + limit
	if end > len(sorted) {
		end = len(sorted)
		start = end - limit
		if start < 0 {
			start = 0
		}
	}
	return append([]Candle(nil), sorted[start:end]...), sorted[resolvedIndex].Time
}

// MergeCandles merges two windows of one series; incoming bars win.
func MergeCandles(existing []Candle, incoming []Candle) []Candle {
	if len(existing) == 0 {
		return NormalizeCandles(incoming)
	}
	if len(incoming) == 0 {
		return NormalizeCandles(existing)
	}
	byTime := make(map[int64]Candle, len(existing)+len(incoming))
	for _, candle := range existing {
		byTime[candle.Time] = candle
	}
	for _, candle := range incoming {
		byTime[candle.Time] = candle
	}
	return sortedCandles(byTime)
}

// NormalizeCandles returns a sorted copy with one bar per time (last wins).
func NormalizeCandles(candles []Candle) []Candle {
	if len(candles) == 0 {
		return []Candle{}
	}
	byTime := make(map[int64]Candle, len(candles))
	for _, candle := range candles {
		byTime[candle.Time] = candle
	}
	return sortedCandles(byTime)
}

func sortedCandles(byTime map[int64]Candle) []Candle {
	out := make([]Candle, 0, len(byTime))
	for _, candle := range byTime {
		out = append(out, candle)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Time < out[j].Time })
	return out
}

// FirstNonEmpty returns the first non-empty value.
func FirstNonEmpty(values ...string) string {
	for _, value := range values {
		if value != "" {
			return value
		}
	}
	return ""
}

// SleepContext waits for d, returning false when ctx ends first.
func SleepContext(ctx context.Context, d time.Duration) bool {
	timer := time.NewTimer(d)
	defer timer.Stop()
	select {
	case <-timer.C:
		return true
	case <-ctx.Done():
		return false
	}
}

// NextBackoff doubles a reconnect delay up to max.
func NextBackoff(current, max time.Duration) time.Duration {
	next := current * 2
	if next > max {
		return max
	}
	return next
}
