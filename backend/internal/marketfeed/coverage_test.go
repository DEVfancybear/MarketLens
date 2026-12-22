package marketfeed

import "testing"

func bars(from, count int) []Candle {
	out := make([]Candle, count)
	for i := range out {
		out[i] = Candle{Time: int64(from+i) * 10}
	}
	return out
}

func TestPageFromLatestServesOnlyWhatTheNewestRangeProves(t *testing.T) {
	// The cache also holds a Go-to window left of the newest range.
	cache := append(bars(1, 20), bars(100, 50)...)
	coverage := &LatestCoverage{FirstTime: 1000, LastTime: 1490}
	for name, tc := range map[string]struct {
		before int64
		limit  int
		first  int64
	}{
		"inside the range":           {1400, 10, 1300},
		"between two bars":           {1405, 10, 1310},
		"up to the newest bar":       {1490, 48, 1010},
		"the range's first bar":      {1490, 49, 0},
		"reaches the Go-to window":   {1100, 12, 0},
		"the newest bar may be open": {1491, 10, 0},
		"left of the range":          {200, 5, 0},
		"no cursor":                  {0, 5, 0},
	} {
		page, ok := PageFromLatest(cache, coverage, tc.before, tc.limit)
		if ok != (tc.first > 0) {
			t.Fatalf("%s: served = %v", name, ok)
		}
		if ok && (len(page) != tc.limit || page[0].Time != tc.first || page[tc.limit-1].Time >= tc.before) {
			t.Fatalf("%s: %d bars from %d", name, len(page), page[0].Time)
		}
	}
	if _, ok := PageFromLatest(cache, nil, 1400, 10); ok {
		t.Fatal("served without coverage")
	}
}

func TestExtendLatestCoverageAddsOnlyTouchingPages(t *testing.T) {
	start := LatestCoverage{FirstTime: 1000, LastTime: 1490, AtStart: true}
	for name, tc := range map[string]struct {
		before int64
		page   []Candle
		want   LatestCoverage
	}{
		"ends at the range":   {1000, bars(50, 50), LatestCoverage{FirstTime: 500, LastTime: 1490}},
		"newer closed bars":   {1600, bars(140, 20), LatestCoverage{FirstTime: 1000, LastTime: 1590, AtStart: true}},
		"inside the range":    {1300, bars(120, 10), start},
		"a gap on the left":   {900, bars(50, 40), start},
		"a gap on the right":  {2000, bars(150, 50), start},
		"nothing in the page": {1000, nil, start},
	} {
		if got := ExtendLatestCoverage(&start, tc.before, tc.page); *got != tc.want {
			t.Fatalf("%s: %+v, want %+v", name, *got, tc.want)
		}
	}
	if ExtendLatestCoverage(nil, 1000, bars(50, 50)) != nil {
		t.Fatal("a page alone says nothing about the newest bars")
	}
}
