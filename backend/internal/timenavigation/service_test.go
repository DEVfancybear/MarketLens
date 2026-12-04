package timenavigation

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
)

// Expected values measured on tradingview.com (2026-12-04): ranges start at a
// trading-day boundary (1D = today so far, 5D = today and the 4 days before),
// and 1Y uses daily bars.
func TestResolveOwnsShortcutPolicy(t *testing.T) {
	anchor := time.Date(2026, time.July, 11, 8, 0, 0, 0, time.UTC).Unix()
	day := func(year int, month time.Month, d int) int64 {
		return time.Date(year, month, d, 0, 0, 0, 0, time.UTC).Unix()
	}
	tests := []struct {
		id        string
		timeframe string
		wantFrom  int64
	}{
		{"1D", "1m", day(2026, time.July, 11)},
		{"5D", "5m", day(2026, time.July, 7)},
		{"1M", "30m", day(2026, time.June, 11)},
		{"3M", "1H", day(2026, time.April, 11)},
		{"6M", "2H", day(2026, time.January, 11)},
		{"YTD", "1D", day(2026, time.January, 1)},
		{"1Y", "1D", day(2025, time.July, 11)},
		{"5Y", "1W", day(2021, time.July, 11)},
	}
	for _, test := range tests {
		t.Run(test.id, func(t *testing.T) {
			got, err := Resolve(test.id, anchor)
			if err != nil {
				t.Fatal(err)
			}
			if got.Timeframe != test.timeframe || got.From == nil || *got.From != test.wantFrom || got.To == nil || *got.To != anchor {
				t.Fatalf("unexpected resolution: %+v", got)
			}
		})
	}

	all, err := Resolve("All", 0)
	if err != nil || all.Mode != "all" || all.Timeframe != "1M" || all.From != nil || all.To != nil {
		t.Fatalf("unexpected All resolution: %+v, %v", all, err)
	}
}

func TestResolveUsesExchangeDayBoundaries(t *testing.T) {
	location, err := time.LoadLocation("Asia/Ho_Chi_Minh")
	if err != nil {
		t.Skip("tzdata unavailable")
	}
	// 2026-07-10 20:00 UTC is already 2026-07-11 03:00 in Ho Chi Minh City.
	anchor := time.Date(2026, time.July, 10, 20, 0, 0, 0, time.UTC).Unix()
	got, err := ResolveIn("1D", anchor, location)
	if err != nil {
		t.Fatal(err)
	}
	want := time.Date(2026, time.July, 11, 0, 0, 0, 0, location).Unix()
	if got.From == nil || *got.From != want {
		t.Fatalf("1D from = %v, want %d", got.From, want)
	}
}

func TestResolveRejectsInvalidInput(t *testing.T) {
	if _, err := Resolve("2D", 100); err == nil {
		t.Fatal("expected unsupported shortcut error")
	}
	if _, err := Resolve("1D", 0); err == nil {
		t.Fatal("expected invalid anchor error")
	}
}

func TestHTTPContract(t *testing.T) {
	app := fiber.New()
	RegisterRoutes(app.Group("/api/v1"), "Asia/Ho_Chi_Minh")

	response, err := app.Test(httptest.NewRequest(http.MethodGet, "/api/v1/chart/time-navigation/shortcuts", nil))
	if err != nil {
		t.Fatal(err)
	}
	if response.StatusCode != http.StatusOK {
		t.Fatalf("status = %d", response.StatusCode)
	}
	var catalog CatalogResponse
	if err := json.NewDecoder(response.Body).Decode(&catalog); err != nil {
		t.Fatal(err)
	}
	if len(catalog.Shortcuts) != 9 || catalog.Shortcuts[0].ID != "1D" || catalog.Shortcuts[8].ID != "All" {
		t.Fatalf("unexpected catalog: %+v", catalog.Shortcuts)
	}
	if catalog.GoTo.Hotkey.Label != "Alt+G" || !catalog.GoTo.Hotkey.AltKey {
		t.Fatalf("unexpected Go-to hotkey: %+v", catalog.GoTo.Hotkey)
	}
	if len(catalog.GoTo.SpecificTimeTimeframes) != 8 || catalog.GoTo.SpecificTimeTimeframes[7] != "4H" {
		t.Fatalf("unexpected specific-time policy: %+v", catalog.GoTo.SpecificTimeTimeframes)
	}
	if catalog.TimeZone.Exchange != "Asia/Ho_Chi_Minh" || catalog.TimeZone.Data != "UTC" {
		t.Fatalf("unexpected time-zone contract: %+v", catalog.TimeZone)
	}

	request := httptest.NewRequest(http.MethodPost, "/api/v1/chart/time-navigation/resolve", strings.NewReader(`{"shortcut":"YTD","anchorTime":1783756800}`))
	request.Header.Set("Content-Type", "application/json")
	response, err = app.Test(request)
	if err != nil {
		t.Fatal(err)
	}
	if response.StatusCode != http.StatusOK {
		t.Fatalf("status = %d", response.StatusCode)
	}
	var resolution Resolution
	if err := json.NewDecoder(response.Body).Decode(&resolution); err != nil {
		t.Fatal(err)
	}
	if resolution.Shortcut != "YTD" || resolution.From == nil {
		t.Fatalf("unexpected resolution: %+v", resolution)
	}
}
