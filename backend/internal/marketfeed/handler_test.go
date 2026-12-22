package marketfeed

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"

	"github.com/gofiber/fiber/v3"
)

type windowSource struct{ window HistorySnapshot }

func (windowSource) Snapshot() Snapshot          { return Snapshot{} }
func (windowSource) Ticks([]string) TickSnapshot { return TickSnapshot{} }
func (s windowSource) History(context.Context, string, string, int, int64, bool) HistorySnapshot {
	return s.window
}

// A chart names how many bars its indicators run on; the bars before the
// answered window are read right away, but only for a window the chart keeps.
func TestHistoryPreparesTheBarsBeforeTheWindow(t *testing.T) {
	bars := []Candle{{Time: 600}, {Time: 660}, {Time: 720}}
	no, yes := false, true
	for name, tc := range map[string]struct {
		window HistorySnapshot
		query  string
		want   []string
	}{
		"window":       {HistorySnapshot{Candles: bars}, "&contextBars=5000", []string{"EURUSDM 1m 600 3 5000"}},
		"older page":   {HistorySnapshot{Candles: bars, HasMore: &yes}, "&before=780&contextBars=10", []string{"EURUSDM 1m 600 3 10"}},
		"over the max": {HistorySnapshot{Candles: bars}, "&contextBars=90000", []string{"EURUSDM 1m 600 3 5000"}},
		"not asked":    {HistorySnapshot{Candles: bars}, "", nil},
		"long enough":  {HistorySnapshot{Candles: bars}, "&contextBars=3", nil},
		"first bar":    {HistorySnapshot{Candles: bars, HasMore: &no}, "&contextBars=5000", nil},
		"seed":         {HistorySnapshot{Candles: bars, RefreshPending: true}, "&contextBars=5000", nil},
		"stale":        {HistorySnapshot{Candles: bars, Stale: true}, "&contextBars=5000", nil},
		"failed":       {HistorySnapshot{Candles: bars, LastError: "offline"}, "&contextBars=5000", nil},
		"empty":        {HistorySnapshot{}, "&contextBars=5000", nil},
	} {
		t.Run(name, func(t *testing.T) {
			var got []string
			app := fiber.New()
			NewHandler(HandlerConfig{Feed: "mt5", Label: "MT5"}, windowSource{tc.window}).
				UseContextReader(func(symbol, timeframe string, before int64, chartBars, contextBars int) {
					got = append(got, fmt.Sprint(symbol, " ", timeframe, " ", before, " ", chartBars, " ", contextBars))
				}).Register(app)
			response, err := app.Test(httptest.NewRequest(http.MethodGet, "/mt5/history?symbol=EURUSDm&timeframe=1m"+tc.query, nil))
			if err != nil || response.StatusCode != fiber.StatusOK {
				t.Fatalf("history failed: %v", err)
			}
			if !slices.Equal(got, tc.want) {
				t.Fatalf("prepared %v, want %v", got, tc.want)
			}
		})
	}
}
