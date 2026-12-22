package marketfeed

import "sort"

// A feed's candle cache merges every read of a series: latest windows, older
// pages, Go-to windows and short refreshes of open charts. Its size says
// nothing about how deep the newest contiguous window goes, and newest >=
// before says nothing about what lies left of a cursor. Serving the cache by
// count alone once answered a 300-bar chart with the 6 bars a watchlist read
// had cached, marked fresh and complete. These helpers record what reads
// proved and serve only that.

// LatestCoverage is the range one or more overlapping latest reads (no cursor)
// proved contiguous up to the newest bar.
type LatestCoverage struct {
	FirstTime int64
	LastTime  int64
	// AtStart: a latest read returned fewer bars than asked, so the range
	// starts at the series' first bar.
	AtStart bool
}

// LatestReadCoverage is the coverage one latest read proves; `requested` is
// the bar count asked for (0 when unknown, e.g. a pushed preload).
func LatestReadCoverage(candles []Candle, requested int) (LatestCoverage, bool) {
	normalized := NormalizeCandles(candles)
	if len(normalized) == 0 {
		return LatestCoverage{}, false
	}
	return LatestCoverage{
		FirstTime: normalized[0].Time,
		LastTime:  normalized[len(normalized)-1].Time,
		AtStart:   requested > 0 && len(normalized) < requested,
	}, true
}

// MergeLatestCoverage extends coverage with an overlapping read; a read that
// does not overlap (bars between are unknown) replaces it.
func MergeLatestCoverage(existing *LatestCoverage, read LatestCoverage) *LatestCoverage {
	if existing == nil || read.FirstTime > existing.LastTime || read.LastTime < existing.FirstTime {
		merged := read
		return &merged
	}
	merged := *existing
	if read.FirstTime < merged.FirstTime {
		merged.FirstTime = read.FirstTime
		merged.AtStart = read.AtStart
	}
	if read.LastTime > merged.LastTime {
		merged.LastTime = read.LastTime
	}
	if read.AtStart && read.FirstTime <= merged.FirstTime {
		merged.AtStart = true
	}
	return &merged
}

// ExtendLatestCoverage adds an older page (the bars strictly before `before`)
// to the range it touches. Unlike a latest read, a page elsewhere in the
// series says nothing about the newest bars and changes nothing.
func ExtendLatestCoverage(existing *LatestCoverage, before int64, page []Candle) *LatestCoverage {
	read, ok := LatestReadCoverage(page, 0)
	if !ok || existing == nil || read.FirstTime > existing.LastTime || before < existing.FirstTime {
		return existing
	}
	read.FirstTime = min(read.FirstTime, existing.FirstTime)
	read.LastTime = max(read.LastTime, existing.LastTime)
	read.AtStart = existing.AtStart && read.FirstTime == existing.FirstTime
	return &read
}

// PageFromLatest answers a strict-before page from the contiguous newest
// range, when the range holds the whole page and at least one bar on each side
// of it: the bar to the left proves that there are more, the one at or after
// `before` that every returned bar had closed when it was read. The cache is a
// merged, sorted series (MergeCandles).
func PageFromLatest(cache []Candle, coverage *LatestCoverage, before int64, limit int) ([]Candle, bool) {
	if coverage == nil || before <= 0 || before > coverage.LastTime {
		return nil, false
	}
	at := func(time int64) int {
		return sort.Search(len(cache), func(i int) bool { return cache[i].Time >= time })
	}
	limit = ClampLimit(limit)
	end := at(before)
	start := end - limit
	if start <= at(coverage.FirstTime) {
		return nil, false
	}
	return append([]Candle(nil), cache[start:end]...), true
}

// LatestWindow returns the newest `limit` cached bars inside the coverage and
// whether they are the complete latest window: at least `limit` bars, or every
// bar since the series start. Without coverage nothing is complete.
func LatestWindow(cache []Candle, coverage *LatestCoverage, limit int) ([]Candle, bool) {
	if coverage == nil {
		return LimitCandles(cache, limit, 0), false
	}
	window := make([]Candle, 0, limit)
	for _, candle := range NormalizeCandles(cache) {
		if candle.Time >= coverage.FirstTime && candle.Time <= coverage.LastTime {
			window = append(window, candle)
		}
	}
	complete := len(window) >= limit || coverage.AtStart
	if len(window) > limit {
		window = window[len(window)-limit:]
	}
	return window, complete
}

// MaxPagesPerSeries bounds the cursor pages remembered per series.
const MaxPagesPerSeries = 256

// PageCoverage records that one strict-before cursor was loaded from the feed.
// The merged cache can hold disjoint islands after Go-to, so only a cursor
// that was itself loaded is served from memory.
type PageCoverage struct {
	Limit     int
	HasMore   *bool
	FirstTime int64
	LastTime  int64
}

// PageCoverages are the loaded cursors of one series.
type PageCoverages map[int64]PageCoverage

// Record remembers a `before` page. A smaller page never replaces a larger one
// for the same cursor; the farthest-left cursor is evicted first.
func (pages PageCoverages) Record(before int64, limit int, candles []Candle, hasMore *bool) {
	if before <= 0 || len(candles) == 0 {
		return
	}
	normalized := NormalizeCandles(candles)
	if normalized[len(normalized)-1].Time >= before {
		return
	}
	coverage := PageCoverage{
		Limit:     ClampLimit(limit),
		HasMore:   CloneBool(hasMore),
		FirstTime: normalized[0].Time,
		LastTime:  normalized[len(normalized)-1].Time,
	}
	if existing, ok := pages[before]; ok && existing.Limit > coverage.Limit {
		return
	}
	if _, exists := pages[before]; !exists && len(pages) >= MaxPagesPerSeries {
		var oldest int64
		first := true
		for cursor := range pages {
			if first || cursor < oldest {
				oldest = cursor
				first = false
			}
		}
		if !first {
			delete(pages, oldest)
		}
	}
	pages[before] = coverage
}

// Lookup returns the coverage of a cursor loaded with at least `limit` bars.
func (pages PageCoverages) Lookup(before int64, limit int) (PageCoverage, bool) {
	if before <= 0 {
		return PageCoverage{}, false
	}
	coverage, ok := pages[before]
	if !ok || coverage.Limit < ClampLimit(limit) || coverage.FirstTime <= 0 || coverage.LastTime >= before {
		return PageCoverage{}, false
	}
	return coverage, true
}

// PageFromCache serves a recorded page. Returning only the newest subset of a
// larger page necessarily leaves cached bars to the left (hasMore = true).
func PageFromCache(cache []Candle, coverage PageCoverage, limit int) ([]Candle, *bool) {
	requested := ClampLimit(limit)
	page := make([]Candle, 0, min(requested, len(cache)))
	// The cache is a merged, sorted series (MergeCandles).
	for _, candle := range cache {
		if candle.Time >= coverage.FirstTime && candle.Time <= coverage.LastTime {
			page = append(page, candle)
		}
	}
	hasMore := CloneBool(coverage.HasMore)
	if len(page) > requested {
		more := true
		hasMore = &more
		page = page[len(page)-requested:]
	}
	return page, hasMore
}

// CloneBool copies an optional flag.
func CloneBool(value *bool) *bool {
	if value == nil {
		return nil
	}
	copied := *value
	return &copied
}
