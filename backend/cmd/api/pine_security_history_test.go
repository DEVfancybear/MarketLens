package main

import (
	"context"
	"encoding/json"
	"io"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gofiber/fiber/v3"

	"github.com/marketlens/backend/internal/marketfeed"
	"github.com/marketlens/backend/internal/pineruntime"
)

// 900 bars after a step of the 1m time grid (1000 minutes): the step that leaves
// 5000 bars or more is 5900 bars back.
const testMinute = int64(1_797_900_000 + 900*60)

// pagedFeed has a 1m bar for every minute from `first` on and answers at most
// `page` of them, as the feeds do. Read number `fails` (from 1) fails.
type pagedFeed struct {
	first int64
	page  int
	fails int
	reads *[]int
}

func (f pagedFeed) History(_ context.Context, _, _ string, limit int, before int64, _ bool) marketfeed.HistorySnapshot {
	*f.reads = append(*f.reads, limit)
	if len(*f.reads) == f.fails {
		return marketfeed.HistorySnapshot{LastError: "not connected"}
	}
	limit = min(limit, f.page, marketfeed.MaxHistoryLimit)
	from := max(f.first, before-int64(limit)*60)
	snapshot := marketfeed.HistorySnapshot{}
	for time := from; time < before; time += 60 {
		snapshot.Candles = append(snapshot.Candles, marketfeed.Candle{Time: time, Open: 1, High: 2, Low: 0.5, Close: 1.5})
	}
	more := from > f.first
	snapshot.HasMore = &more
	return snapshot
}

func TestSecurityBarsReadsPagesUntilTheCount(t *testing.T) {
	for name, test := range map[string]struct {
		first       int64
		page, count int
		fails       int
		bars        int
		reads       []int
	}{
		"one page":            {0, 5000, 501, 0, 501, []int{501}},
		"above the page size": {0, 5000, 5700, 0, 5700, []int{5700, 700}},
		"short pages":         {0, 2500, 5100, 0, 5100, []int{5100, 2600, 100}},
		"start of the feed":   {testMinute - 5200*60, 5000, 5700, 0, 5200, []int{5700, 700}},
		"tiny pages":          {0, 10, 5700, 0, 60, []int{5700, 5690, 5680, 5670, 5660, 5650}},
		"no connection":       {0, 5000, 5700, 1, 0, []int{5700}},
		"connection lost":     {0, 5000, 5700, 2, 5000, []int{5700, 700}},
	} {
		var reads []int
		source := feedSecurityHistory{service: pagedFeed{first: test.first, page: test.page, fails: test.fails, reads: &reads}}
		bars, complete := source.SecurityBars(context.Background(), "EURUSDm", pineruntime.SecurityTimeframe{Seconds: 60}, testMinute, test.count)
		if len(bars) != test.bars || complete != (test.fails == 0) {
			t.Errorf("%s: %d bars, complete %v, want %d", name, len(bars), complete, test.bars)
		}
		for i := 1; i < len(bars); i++ {
			if bars[i].Time != bars[i-1].Time+60 {
				t.Fatalf("%s: bar %d opens at %d after %d", name, i, bars[i].Time, bars[i-1].Time)
			}
		}
		if len(bars) > 0 && bars[len(bars)-1].Time != testMinute-60 {
			t.Errorf("%s: last bar %d", name, bars[len(bars)-1].Time)
		}
		if len(reads) != len(test.reads) {
			t.Errorf("%s: reads %v, want %v", name, reads, test.reads)
			continue
		}
		for i := range reads {
			if reads[i] != test.reads[i] {
				t.Errorf("%s: reads %v, want %v", name, reads, test.reads)
				break
			}
		}
	}
}

// A bar keeps its `bar_index` whatever part of the history the chart holds: 300
// bars on first sight, 900 a moment later, other ones after a reload.
func TestBarIndexDoesNotDependOnTheChartsFirstBar(t *testing.T) {
	for _, page := range []int{5000, 2500} {
		var reads []int
		handler := pineruntime.NewHandler().UseSecurityHistory(feedSecurityHistory{service: pagedFeed{page: page, reads: &reads}})
		app := fiber.New()
		handler.Register(app)
		index := map[string]bool{}
		for _, chartBars := range []int{300, 870, 900, 903, 1200, 4990} {
			var candles []pineruntime.Candle
			for i := chartBars; i > 0; i-- {
				candles = append(candles, pineruntime.Candle{Time: testMinute - int64(i)*60, Open: 1, High: 2, Low: 0.5, Close: 1.5})
			}
			body, err := json.Marshal(map[string]any{
				"indicatorId": "probe", "symbol": "EURUSDm", "timeframe": "1m", "candles": candles, "historyContextBars": 5000,
				"sourceCode": "//@version=6\nindicator(\"Probe\", overlay = true)\nplot(close)\nif barstate.islast\n    label.new(bar_index, high, str.tostring(bar_index))",
			})
			if err != nil {
				t.Fatal(err)
			}
			request := httptest.NewRequest("POST", "/indicator-runtime/compute", strings.NewReader(string(body)))
			request.Header.Set("Content-Type", "application/json")
			response, err := app.Test(request)
			if err != nil {
				t.Fatal(err)
			}
			raw, _ := io.ReadAll(response.Body)
			response.Body.Close()
			var answer struct {
				Result struct {
					Labels []struct {
						Text string `json:"text"`
					} `json:"labels"`
				} `json:"result"`
			}
			if err := json.Unmarshal(raw, &answer); err != nil || len(answer.Result.Labels) != 1 {
				t.Fatalf("%d bars: %d %.300s", chartBars, response.StatusCode, raw)
			}
			index[answer.Result.Labels[0].Text] = true
		}
		if len(index) != 1 {
			t.Errorf("pages of %d: the last bar has the indexes %v", page, index)
		}
	}
}
