package brokerfeed

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

func TestTickBackfillHidesSymbolUntilGapTicksAreMerged(t *testing.T) {
	var kicks atomic.Int32
	service := NewService(Config{
		Enabled:        true,
		BridgeURL:      "ws://localhost:8765",
		OnTickBackfill: func() { kicks.Add(1) },
	})
	now := time.Now().UnixMilli()
	// Live tick after the restart, already received.
	service.applyTick(Tick{Symbol: "ETHUSDm", Bid: 1556.60, TimeMSC: now - 1_000, ReceivedAt: now - 900})
	service.mu.Lock()
	service.backfillPending["ETHUSDM"] = time.Now().Add(time.Minute)
	service.mu.Unlock()

	if got := service.TicksSince([]string{"ETHUSDM"}, 0).Ticks; len(got) != 0 {
		t.Fatalf("pending backfill must hide live ticks, got %+v", got)
	}

	// The gap the API never received: a wick to 1555.00 and back.
	service.applyTickBackfill(tickBackfillMessage{
		Type: "ticks_backfill", ID: "ETHUSDM", Symbol: "ETHUSDm", Done: true,
		Ticks: []Tick{
			{Symbol: "ETHUSDm", Bid: 1553.50, TimeMSC: now - 30_000},
			{Symbol: "ETHUSDm", Bid: 1555.00, TimeMSC: now - 20_000},
			{Symbol: "ETHUSDm", Bid: 1553.90, TimeMSC: now - 10_000},
			// Same tick as the live one: merged once.
			{Symbol: "ETHUSDm", Bid: 1556.60, TimeMSC: now - 1_000},
		},
	})

	got := service.TicksSince([]string{"ETHUSDM"}, 0).Ticks
	if len(got) != 4 {
		t.Fatalf("ticks after backfill = %d, want 4: %+v", len(got), got)
	}
	wantBids := []float64{1553.50, 1555.00, 1553.90, 1556.60}
	for i, tick := range got {
		if tick.Bid != wantBids[i] {
			t.Fatalf("tick %d bid = %v, want %v (market order)", i, tick.Bid, wantBids[i])
		}
	}
	if got[1].ReceivedAt != now-20_000 {
		t.Fatalf("backfilled ReceivedAt = %d, want its market time %d", got[1].ReceivedAt, now-20_000)
	}
	if latest := service.Ticks([]string{"ETHUSDM"}).Ticks; len(latest) != 1 || latest[0].Bid != 1556.60 {
		t.Fatalf("backfill must not replace the latest quote: %+v", latest)
	}
	if kicks.Load() != 1 {
		t.Fatalf("evaluator kicks = %d, want 1", kicks.Load())
	}
}

func TestTickBackfillPendingExpiresWhenTheSidecarNeverAnswers(t *testing.T) {
	service := NewService(Config{Enabled: true, BridgeURL: "ws://localhost:8765"})
	service.applyTick(Tick{Symbol: "XAUUSD", Bid: 3700, TimeMSC: 1_000, ReceivedAt: 1_000})
	service.mu.Lock()
	service.backfillPending["XAUUSD"] = time.Now().Add(-time.Millisecond)
	service.mu.Unlock()
	if got := service.TicksSince([]string{"XAUUSD"}, 0).Ticks; len(got) != 1 {
		t.Fatalf("expired backfill must not hide ticks, got %+v", got)
	}
}

// The bridge asks for the evaluator window on a cold connect and for the gap
// since the last retained tick after a reconnect.
func TestServiceRequestsTickBackfillOnConnectAndReconnect(t *testing.T) {
	requests := make(chan map[string]any, 16)
	var connections atomic.Int32
	upgrader := websocket.Upgrader{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		conn, err := upgrader.Upgrade(w, r, nil)
		if err != nil {
			return
		}
		defer conn.Close()
		n := connections.Add(1)
		_ = conn.WriteJSON(SymbolCatalog{Type: "symbols", Count: 1, Symbols: []Symbol{{Name: "ETHUSDm"}}})
		for {
			var payload map[string]any
			if err := conn.ReadJSON(&payload); err != nil {
				return
			}
			requests <- payload
			if payload["type"] != "ticks.backfill" {
				continue
			}
			_ = conn.WriteJSON(tickBackfillMessage{
				Type: "ticks_backfill", ID: payload["id"].(string), Symbol: "ETHUSDm", Done: true,
				Ticks: []Tick{{Symbol: "ETHUSDm", Bid: 1550, TimeMSC: time.Now().UnixMilli() - 5_000}},
			})
			if n == 1 {
				// Drop the first connection right after the backfill.
				time.Sleep(50 * time.Millisecond)
				return
			}
		}
	}))
	t.Cleanup(server.Close)

	var kicks atomic.Int32
	service := NewService(Config{
		Enabled:        true,
		BridgeURL:      "ws" + strings.TrimPrefix(server.URL, "http"),
		ReconnectMin:   10 * time.Millisecond,
		ReconnectMax:   20 * time.Millisecond,
		OnTickBackfill: func() { kicks.Add(1) },
	})
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	service.Start(ctx)
	waitForServiceConnection(t, service)

	nextBackfill := func() map[string]any {
		t.Helper()
		deadline := time.After(3 * time.Second)
		for {
			select {
			case payload := <-requests:
				if payload["type"] == "ticks.backfill" {
					return payload
				}
			case <-deadline:
				t.Fatal("no ticks.backfill request")
			}
		}
	}
	// A chart streamed the symbol live before any alert read it (cold start):
	// that tick must not become the gap's start.
	service.applyTick(Tick{Symbol: "ETHUSDm", Bid: 1551, TimeMSC: time.Now().UnixMilli(), ReceivedAt: time.Now().UnixMilli()})
	// A REST consumer (the evaluator) asks for the symbol: it becomes streamed.
	go func() {
		deadline := time.Now().Add(3 * time.Second)
		for time.Now().Before(deadline) && connections.Load() < 2 {
			service.TicksSince([]string{"ETHUSDM"}, 0)
			time.Sleep(20 * time.Millisecond)
		}
	}()

	cold := nextBackfill()
	coldSince := int64(cold["since"].(float64))
	if age := time.Now().UnixMilli() - coldSince; age < int64(59*time.Minute/time.Millisecond) {
		t.Fatalf("cold backfill since is %d ms ago, want the 60 min replay window", age)
	}

	warm := nextBackfill()
	warmSince := int64(warm["since"].(float64))
	if age := time.Now().UnixMilli() - warmSince; age > 60_000 {
		t.Fatalf("reconnect backfill since is %d ms ago, want the last retained tick", age)
	}
	deadline := time.Now().Add(2 * time.Second)
	for kicks.Load() < 2 && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
	}
	if kicks.Load() < 2 {
		t.Fatalf("evaluator kicks = %d, want one per answered backfill", kicks.Load())
	}
}
