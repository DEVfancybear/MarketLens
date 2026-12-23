package brokerfeed

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"

	"github.com/gofiber/fiber/v3"
)

// A second broker (FXCM) runs the same service on its own sidecar: every
// source name, route and error it produces must carry its own feed, never MT5.
func TestNamedBrokerFeedKeepsItsOwnName(t *testing.T) {
	service := NewService(Config{Feed: "fxcm", Label: "FXCM", Enabled: true, BridgeURL: "ws://127.0.0.1:1"})
	if service.cfg.MarketStatusSource != "fxcm-session" {
		t.Fatalf("market status source = %q", service.cfg.MarketStatusSource)
	}

	service.applyCatalog(SymbolCatalog{Type: "symbols", Symbols: []Symbol{{Name: "EURUSD", Digits: 5}}})
	service.applyTick(Tick{Symbol: "EURUSD", Bid: 1.0784, Ask: 1.07854, TimeMSC: 1797215615000})

	if snapshot := service.Snapshot(); snapshot.Source != "fxcm" {
		t.Fatalf("snapshot source = %q", snapshot.Source)
	}
	ticks := service.Ticks([]string{"EURUSD"})
	if len(ticks.Ticks) != 1 || ticks.Ticks[0].Source != "fxcm" {
		t.Fatalf("ticks = %+v", ticks)
	}
	if status := service.MarketStatuses([]string{"EURUSD"}); len(status.Sessions) != 1 ||
		status.Sessions[0].Source != "fxcm-session" || status.Sessions[0].State != "unknown" {
		t.Fatalf("market status = %+v", status)
	}

	app := fiber.New()
	NewFeedHandler(service).Register(app.Group("/api/v1"))
	resp, err := app.Test(httptest.NewRequest(http.MethodGet, "/api/v1/fxcm/symbols", nil))
	if err != nil || resp.StatusCode != http.StatusOK {
		t.Fatalf("GET /fxcm/symbols: %v %v", err, resp)
	}
	var body Snapshot
	if err := json.NewDecoder(resp.Body).Decode(&body); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if body.Source != "fxcm" || len(body.Symbols) != 1 {
		t.Fatalf("body = %+v", body)
	}
}

func TestDefaultBrokerFeedIsMT5(t *testing.T) {
	service := NewService(Config{})
	if service.cfg.Feed != "mt5" || service.cfg.Label != "MT5" ||
		service.cfg.MarketStatusSource != "mt5-mql5-session" {
		t.Fatalf("defaults = %+v", service.cfg)
	}
}

func TestHistoryConcurrencyFollowsTheSidecarWorkers(t *testing.T) {
	for _, tc := range []struct {
		configured, want int
	}{
		{0, 1},  // MT5: MetaTrader5 is single-threaded
		{4, 4},  // FXCM_HISTORY_WORKERS default
		{20, 8}, // never more than the sidecar can usefully run
	} {
		service := NewService(Config{Feed: "fxcm", HistoryConcurrency: tc.configured})
		if got := cap(service.historySlots); got != tc.want {
			t.Fatalf("HistoryConcurrency %d: %d history slots, want %d", tc.configured, got, tc.want)
		}
	}
}

func TestParallelHistoryRequestsGetDistinctIDs(t *testing.T) {
	service := NewService(Config{Feed: "fxcm", HistoryConcurrency: 4})
	const n = 2000
	ids := make(chan string, n)
	var wg sync.WaitGroup
	for range n {
		wg.Add(1)
		go func() {
			defer wg.Done()
			ids <- service.nextHistoryID()
		}()
	}
	wg.Wait()
	close(ids)
	seen := map[string]bool{}
	for id := range ids {
		if seen[id] {
			t.Fatalf("history request id %q issued twice", id)
		}
		seen[id] = true
	}
}

func TestAFeedThatIsOffStillAnswers(t *testing.T) {
	app := fiber.New()
	NewFeedHandler(NewService(Config{Feed: "oanda", Label: "OANDA", BridgeURL: "ws://127.0.0.1:1"})).Register(app.Group("/api/v1"))
	for _, path := range []string{"symbols", "history?symbol=EURUSD&timeframe=5m"} {
		resp, err := app.Test(httptest.NewRequest(http.MethodGet, "/api/v1/oanda/"+path, nil))
		if err != nil || resp.StatusCode != http.StatusOK {
			t.Fatalf("GET /oanda/%s: %v %v", path, err, resp)
		}
		var body Snapshot
		if err := json.NewDecoder(resp.Body).Decode(&body); err != nil {
			t.Fatalf("decode: %v", err)
		}
		if body.Source != "oanda" || body.Connected || len(body.Symbols) != 0 || body.Disabled != (path == "symbols") {
			t.Fatalf("GET /oanda/%s = %+v", path, body)
		}
	}
}
