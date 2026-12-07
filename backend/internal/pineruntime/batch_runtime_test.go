package pineruntime

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"testing"

	"github.com/gofiber/fiber/v3"
)

func postRuntimeJSON(t *testing.T, app *fiber.App, path string, body any) *http.Response {
	t.Helper()
	encoded, err := json.Marshal(body)
	if err != nil {
		t.Fatal(err)
	}
	request := httptest.NewRequest(http.MethodPost, path, bytes.NewReader(encoded))
	request.Header.Set("Content-Type", "application/json")
	response, err := app.Test(request)
	if err != nil {
		t.Fatal(err)
	}
	return response
}

func TestIndicatorRuntimeBatchMatchesSingleComputeInRequestOrder(t *testing.T) {
	app := fiber.New()
	NewHandler().Register(app.Group("/api/v1"))
	candles := sampleCandles(120)
	cutoff := candles[99].Time
	batch := IndicatorRuntimeBatchRequest{
		Timeframe: "1m", Symbol: "XAUUSD", SymbolType: "forex", Mintick: 0.01, Timezone: "UTC",
		ReplayCutoff: &cutoff,
		Candles:      candles,
		Indicators: []IndicatorRuntimeBatchItem{
			{IndicatorType: "EMA", IndicatorID: "ema-a", Config: runtimeConfig("ema-a", "EMA")},
			{IndicatorType: "SMA", IndicatorID: "sma-b", Config: runtimeConfig("sma-b", "SMA")},
			// Same calculation as the first entry under another instance id.
			{IndicatorType: "EMA", IndicatorID: "ema-c", Config: runtimeConfig("ema-c", "EMA")},
			{IndicatorType: "NOT_AN_INDICATOR", IndicatorID: "bad-d"},
			{IndicatorType: "saved:close", IndicatorID: "saved-e", SourceCode: "//@version=5\nindicator(\"Saved close\", overlay=true)\nplot(close, \"close\")"},
		},
	}
	response := postRuntimeJSON(t, app, "/api/v1/indicator-runtime/compute-batch", batch)
	if response.StatusCode != fiber.StatusOK {
		t.Fatalf("batch status = %d", response.StatusCode)
	}
	var decoded IndicatorRuntimeBatchResponse
	if err := json.NewDecoder(response.Body).Decode(&decoded); err != nil {
		t.Fatal(err)
	}
	if len(decoded.Results) != len(batch.Indicators) {
		t.Fatalf("results = %d, want %d", len(decoded.Results), len(batch.Indicators))
	}
	for index, item := range batch.Indicators {
		single := postRuntimeJSON(t, app, "/api/v1/indicator-runtime/compute", batch.indicatorRequest(item))
		var want IndicatorRuntimeResponse
		if err := json.NewDecoder(single.Body).Decode(&want); err != nil {
			t.Fatal(err)
		}
		got := decoded.Results[index]
		if got.Status != single.StatusCode {
			t.Fatalf("%s status = %d, single = %d", item.IndicatorID, got.Status, single.StatusCode)
		}
		if !reflect.DeepEqual(got.IndicatorRuntimeResponse, want) {
			t.Fatalf("%s batch result differs from /compute:\nbatch  %+v\nsingle %+v", item.IndicatorID, got.IndicatorRuntimeResponse, want)
		}
		if got.Result.ID != item.IndicatorID {
			t.Fatalf("result id = %q, want %q", got.Result.ID, item.IndicatorID)
		}
	}
	if len(decoded.Results[0].Errors) != 0 || len(decoded.Results[0].Result.Series) == 0 {
		t.Fatalf("EMA result = %+v", decoded.Results[0])
	}
	if len(decoded.Results[3].Errors) == 0 {
		t.Fatalf("unknown indicator must report its own error: %+v", decoded.Results[3])
	}
	for _, point := range decoded.Results[4].Result.Series[0].Data {
		if point.Time > cutoff {
			t.Fatalf("batch leaked a candle after the replay cutoff: %+v", point)
		}
	}
}

func TestIndicatorRuntimeBatchRejectsInvalidRequests(t *testing.T) {
	app := fiber.New()
	NewHandler().Register(app.Group("/api/v1"))
	invalidCutoff := int64(-1)
	tooMany := make([]IndicatorRuntimeBatchItem, maxIndicatorRuntimeBatchItems+1)
	for index := range tooMany {
		tooMany[index] = IndicatorRuntimeBatchItem{IndicatorType: "SMA"}
	}
	for name, body := range map[string]any{
		"no indicators":  IndicatorRuntimeBatchRequest{Candles: sampleCandles(5)},
		"too many":       IndicatorRuntimeBatchRequest{Candles: sampleCandles(5), Indicators: tooMany},
		"invalid cutoff": IndicatorRuntimeBatchRequest{Candles: sampleCandles(5), ReplayCutoff: &invalidCutoff, Indicators: []IndicatorRuntimeBatchItem{{IndicatorType: "SMA"}}},
		"not an object":  []int{1, 2},
	} {
		response := postRuntimeJSON(t, app, "/api/v1/indicator-runtime/compute-batch", body)
		if response.StatusCode != fiber.StatusBadRequest {
			t.Fatalf("%s: status = %d, want 400", name, response.StatusCode)
		}
	}
}

func TestIndicatorRuntimeCandleWindowKeysTheCandlesCompileSees(t *testing.T) {
	base := IndicatorRuntimeRequest{IndicatorType: "SMA", Config: runtimeConfig("a", "SMA"), Candles: sampleCandles(maxCompileCandles)}
	key := func(request IndicatorRuntimeRequest) string {
		t.Helper()
		value, err := indicatorRuntimeKey(request)
		if err != nil {
			t.Fatal(err)
		}
		return value
	}
	baseKey := key(base)

	changed := base
	changed.Candles = append([]Candle(nil), base.Candles...)
	changed.Candles[len(changed.Candles)-1].Close += 0.01
	if key(changed) == baseKey {
		t.Fatal("a changed forming bar must change the key")
	}

	// One more bar at the front is cut by the compile limit, but Compile then
	// warns that it truncated, so the key must differ.
	longer := base
	longer.Candles = append(sampleCandles(1), base.Candles...)
	longer.Candles[0].Time = base.Candles[0].Time - 60
	if key(longer) == baseKey {
		t.Fatal("a truncated window must not share the key of the same untruncated window")
	}

	window, err := indicatorRuntimeCandleWindow(base.Candles, nil)
	if err != nil {
		t.Fatal(err)
	}
	other := base
	other.IndicatorType = "EMA"
	if fromWindow, _ := indicatorRuntimeKeyForWindow(other, window); fromWindow != key(other) {
		t.Fatal("a batch key must equal the /compute key of the same indicator")
	}
}
