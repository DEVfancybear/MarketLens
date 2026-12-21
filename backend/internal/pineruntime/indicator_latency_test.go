package pineruntime

import (
	"bytes"
	"compress/gzip"
	"encoding/json"
	"io"
	"math"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
)

func TestBatchWindowUpload(t *testing.T) {
	app := fiber.New()
	h := NewHandler()
	h.Register(app.Group("/api/v1"))
	bars := sampleIntradayCandles(53)[:5000]
	r := warmupBatch(bars[100:], 0)
	r.CacheWindow = true
	first := decodeBatch(t, app, r)
	if first.WindowToken == "" {
		t.Fatal("missing token")
	}
	assertFull := func(actual IndicatorRuntimeBatchResponse, candles []Candle) {
		t.Helper()
		full := warmupBatch(candles, 0)
		if !reflect.DeepEqual(actual.Results, decodeBatch(t, app, full).Results) {
			t.Fatal("patch changed computed indicators")
		}
	}
	r.WindowToken = first.WindowToken
	bars[4999].Close += 0.001
	r.Candles = bars[4999:]
	tick := decodeBatch(t, app, r)
	assertFull(tick, bars[100:])
	if tick.WindowToken != first.WindowToken {
		t.Fatal("tick replaced unchanged history")
	}
	r.Candles = append(append([]Candle{}, bars[:100]...), bars[4999])
	next := decodeBatch(t, app, r)
	assertFull(next, bars)
	if next.WindowToken == "" || next.WindowToken == first.WindowToken {
		t.Fatal("prepend must issue a separate token")
	}
	// A concurrent request still refers to the original window.
	r.Candles = bars[4999:]
	assertFull(decodeBatch(t, app, r), bars[100:])
	for _, change := range []func(*IndicatorRuntimeBatchRequest){
		func(q *IndicatorRuntimeBatchRequest) { q.WindowToken = "evicted" },
		func(q *IndicatorRuntimeBatchRequest) { q.Symbol = "another" },
		func(q *IndicatorRuntimeBatchRequest) { q.Timeframe = "5m" },
		func(q *IndicatorRuntimeBatchRequest) { q.ReplayCutoff = &bars[4999].Time },
		func(q *IndicatorRuntimeBatchRequest) { q.Candles = bars[4998:] },
		func(q *IndicatorRuntimeBatchRequest) { q.Candles = bars[:102] },
		func(q *IndicatorRuntimeBatchRequest) { q.Candles = nil },
	} {
		q := r
		change(&q)
		res := postRuntimeJSON(t, app, "/api/v1/indicator-runtime/compute-batch", q)
		var miss struct {
			Retry bool `json:"retryFullWindow"`
		}
		if err := json.NewDecoder(res.Body).Decode(&miss); err != nil || !miss.Retry {
			t.Fatal("missing or mismatched window must request a full body")
		}
	}
	h.windows.slots[0].expires = time.Now().Add(-time.Second)
	if h.windows.restore(&r) {
		t.Fatal("expired token accepted")
	}
}

func TestIndicatorCompressedTransport(t *testing.T) {
	app := fiber.New()
	NewHandler().Register(app)
	catalog, err := app.Test(httptest.NewRequest("GET", "/indicator-runtime/catalog", nil))
	if err != nil {
		t.Fatal(err)
	}
	defer catalog.Body.Close()
	var available IndicatorCatalogResponse
	if err := json.NewDecoder(catalog.Body).Decode(&available); err != nil || !available.GzipRequests || !available.CandleDeltas {
		t.Fatalf("catalog gzip capability: %v", err)
	}
	batch := warmupBatch(sampleCandles(900), 3000)
	for path, payload := range map[string]any{
		"compute":       batch.indicatorRequest(batch.Indicators[1]),
		"compute-batch": batch,
	} {
		raw, err := json.Marshal(payload)
		if err != nil {
			t.Fatal(err)
		}
		var compressed bytes.Buffer
		zip := gzip.NewWriter(&compressed)
		if _, err := zip.Write(raw); err != nil {
			t.Fatal(err)
		}
		if err := zip.Close(); err != nil {
			t.Fatal(err)
		}
		var expected []byte
		for i, body := range [][]byte{raw, compressed.Bytes(), compressed.Bytes()} {
			req := httptest.NewRequest("POST", "/indicator-runtime/"+path, bytes.NewReader(body))
			req.Header.Set("Content-Type", "application/json")
			if i > 0 {
				req.Header.Set("Content-Encoding", "gzip")
			}
			if i == 2 {
				req.Header.Set("Accept-Encoding", "gzip")
			}
			res, err := app.Test(req)
			if err != nil {
				t.Fatal(err)
			}
			data, err := io.ReadAll(res.Body)
			res.Body.Close()
			if err != nil {
				t.Fatal(err)
			}
			if i == 2 {
				if res.Header.Get("Content-Encoding") != "gzip" ||
					!strings.Contains(res.Header.Get("Vary"), "Accept-Encoding") || len(data) >= len(expected) {
					t.Fatalf("%s: response not compressed: headers=%v bytes=%d", path, res.Header, len(data))
				}
				reader, openErr := gzip.NewReader(bytes.NewReader(data))
				if openErr != nil {
					t.Fatal(openErr)
				}
				data, err = io.ReadAll(reader)
				reader.Close()
			}
			if err != nil || res.StatusCode != 200 || !bytes.Contains(data, []byte(`"errors":[]`)) {
				t.Fatalf("%s status=%d err=%v", path, res.StatusCode, err)
			}
			for _, phase := range []string{"decode", "prepare", "runtime", "encode", "total"} {
				if !strings.Contains(res.Header.Get("Server-Timing"), phase+";dur=") {
					t.Fatalf("%s missing %s", path, phase)
				}
			}
			if i == 0 {
				expected = data
			} else if !bytes.Equal(expected, data) {
				t.Fatalf("%s gzip changed output", path)
			}
		}
	}
}

func TestVerifiedPlotTail(t *testing.T) {
	app := fiber.New()
	NewHandler().Register(app.Group("/api/v1"))
	req := warmupBatch(sampleCandles(1500), 0)
	req.CompactSeries, req.PackedSeries = true, true
	for i := range req.Indicators {
		req.Indicators[i].ColumnTags = map[int]string{}
	}
	first := decodeBatch(t, app, req)
	if len(first.Columns) < 2 {
		t.Fatal("missing initial columns")
	}
	for _, col := range first.Columns {
		if col.PrefixTag == "" || len(col.Float64Planes) == 0 || col.Tail != nil {
			t.Fatal("first response must seed the client")
		}
		req.Indicators[col.Result].ColumnTags[col.Series] = col.PrefixTag
	}
	req.Candles[len(req.Candles)-1].Close += 0.01
	next := decodeBatch(t, app, req)
	req.CompactSeries = false
	full := decodeBatch(t, app, req)
	if len(next.Columns) != len(first.Columns) {
		t.Fatal("column count changed")
	}
	for _, col := range next.Columns {
		data := full.Results[col.Result].Result.Series[col.Series].Data
		if len(col.Float64Planes) != 0 || len(col.Values) != 0 || !reflect.DeepEqual(col.Tail, &data[len(data)-1]) {
			t.Fatal("same-bar update must carry only the exact latest point")
		}
	}
	req.CompactSeries = true
	req.Candles[len(req.Candles)-2].Close += 0.01
	if col := decodeBatch(t, app, req).Columns[0]; col.Tail != nil || len(col.Float64Planes) == 0 {
		t.Fatal("historical correction must replace the column")
	}
	price, color := 2.0, "red"
	point := LinePoint{Time: 1, Value: 2}
	tag := plotPrefixTag([]LinePoint{point})
	for _, edit := range []LinePoint{{Time: 2, Value: 2}, {Time: 1, Value: 2, Color: &color}, {Time: 1, Value: 2, Base: &price}} {
		if plotPrefixTag([]LinePoint{edit}) == tag {
			t.Fatal("a changed timestamp, color or base must invalidate the prefix")
		}
	}
}

func TestIndicatorPageOverlap(t *testing.T) {
	bars := sampleCandles(5000)
	points := make([]LinePoint, len(bars))
	for i, bar := range bars {
		points[i] = LinePoint{Time: bar.Time, Value: bar.Close}
	}
	item := IndicatorRuntimeBatchItem{ColumnTags: map[int]string{}, PageTags: map[int]plotPageTag{}}
	compute := func(start int) indicatorColumn {
		result := IndicatorRuntimeBatchResult{}
		result.Result.Series = []IndicatorSeries{{Key: "close", Data: points[start:]}}
		r := IndicatorRuntimeBatchResponse{Results: []IndicatorRuntimeBatchResult{result}}
		r.compactBatchColumns(bars[start:], true, []IndicatorRuntimeBatchItem{item})
		return r.Columns[0]
	}
	first := compute(100)
	if first.Page == nil || first.Page.Count != 4387 || len(first.Float64Planes) != 4900*8 {
		t.Fatal("first page must include full values and a verified overlap tag")
	}
	item.PageTags[0] = *first.Page
	item.ColumnTags[0] = first.PrefixTag
	points[4999].Value++
	if early := compute(0); early.Reuse == nil || early.Reuse.Tag != first.Page.EarlyTag ||
		early.Reuse.Count != 4835 || len(early.Float64Planes) != 164*8 {
		t.Fatal("short warm-up should retain the longer verified overlap")
	}
	points[200].Value++ // recursive warm-up may change in the retained window
	second := compute(0)
	if second.Reuse == nil || second.Reuse.Tag != first.Page.Tag || len(second.Float64Planes) != 612*8 ||
		second.Tail == nil || *second.Tail != points[4999] || second.Page.Count != 4487 {
		t.Fatal("expected new history, recalculated warm-up, verified overlap and current bar")
	}
	points[1000].Value++
	if edited := compute(0); edited.Reuse != nil || len(edited.Float64Planes) != 5000*8 {
		t.Fatal("an edit within the overlap requires a full response")
	}
	for _, count := range []int{-1, 0, 5000, 1 << 30} {
		item.PageTags[0] = plotPageTag{Count: count, Tag: first.Page.Tag}
		if compute(0).Reuse != nil {
			t.Fatal("accepted invalid overlap")
		}
	}
}

func TestIndicatorPageMatchesFullBatch(t *testing.T) {
	app := fiber.New()
	NewHandler().Register(app.Group("/api/v1"))
	bars := sampleIntradayCandles(53)[:5000]
	req := warmupBatch(bars[100:], 0)
	req.Timeframe, req.CompactSeries, req.PackedSeries = "15m", true, true
	req.Indicators = nil
	for _, kind := range builtInPineOrder {
		req.Indicators = append(req.Indicators, IndicatorRuntimeBatchItem{
			IndicatorType: kind, IndicatorID: kind, ColumnTags: map[int]string{}, PageTags: map[int]plotPageTag{},
		})
	}
	prev := decodeBatch(t, app, req)
	for _, c := range prev.Columns {
		if c.Page != nil {
			req.Indicators[c.Result].PageTags[c.Series] = *c.Page
		}
	}
	req.Candles = bars
	page := decodeBatch(t, app, req)
	for i := range req.Indicators {
		req.Indicators[i].PageTags = nil
	}
	full := decodeBatch(t, app, req)
	if len(full.Columns) != len(page.Columns) || !reflect.DeepEqual(full.Results, page.Results) {
		t.Fatal("pagination changed sparse results or column count")
	}
	reused := 0
	for i, col := range page.Columns {
		want := full.Columns[i]
		if col.PrefixTag != want.PrefixTag || col.Result != want.Result || col.Series != want.Series || col.Start != want.Start {
			t.Fatal("changed plot identity")
		}
		if col.Reuse == nil {
			continue
		}
		reused++
		var prior *indicatorColumn
		for j := range prev.Columns {
			c := &prev.Columns[j]
			if c.Result == col.Result && c.Series == col.Series {
				prior = c
				break
			}
		}
		if prior == nil || prior.Page == nil || col.Tail == nil ||
			!((prior.Page.Count == col.Reuse.Count && prior.Page.Tag == col.Reuse.Tag) ||
				(prior.Page.EarlyCount == col.Reuse.Count && prior.Page.EarlyTag == col.Reuse.Tag)) {
			t.Fatal("unverified partial column")
		}
		n, old, head := len(want.Float64Planes)/8, len(prior.Float64Planes)/8, len(col.Float64Planes)/8
		if head+col.Reuse.Count+1 != n || col.Tail.Time != bars[len(bars)-1].Time {
			t.Fatal("wrong overlap boundaries")
		}
		for lane := 0; lane < 8; lane++ {
			actual := append([]byte{}, col.Float64Planes[lane*head:(lane+1)*head]...)
			end := (lane+1)*old - 1
			actual = append(actual, prior.Float64Planes[end-col.Reuse.Count:end]...)
			actual = append(actual, byte(math.Float64bits(col.Tail.Value)>>(8*lane)))
			if !bytes.Equal(actual, want.Float64Planes[lane*n:(lane+1)*n]) {
				t.Fatal("hydrated column differs from full computation")
			}
		}
	}
	if reused == 0 {
		t.Fatal("no overlap reused across 4900 to 5000 bars")
	}
	compressed := func(batch IndicatorRuntimeBatchResponse) int {
		var buf bytes.Buffer
		w := gzip.NewWriter(&buf)
		if err := json.NewEncoder(w).Encode(batch); err != nil {
			t.Fatal(err)
		}
		if err := w.Close(); err != nil {
			t.Fatal(err)
		}
		return buf.Len()
	}
	before, after := compressed(full), compressed(page)
	t.Logf("verified %d/%d columns, gzip bytes %d -> %d", reused, len(page.Columns), before, after)
	if after >= before {
		t.Fatal("pagination did not reduce transfer size")
	}
}

func TestBatchCandleDeltas(t *testing.T) {
	req := IndicatorRuntimeBatchRequest{CandleDeltas: []float64{
		60, 110000000, 130000000, 100000000, 120000000, 7,
		240, 0, 20000000, -120000001, 1, 0.5,
		-60, 1.1, 1.300000001, 1, 1.2, 7,
		240, 120000000, 140000000, -1, 135000000, 0.5,
	}}
	expected := []Candle{{60, 1.1, 1.3, 1, 1.2, 7}, {300, 1.2, 1.4, -0.00000001, 1.20000001, 0.5},
		{360, 1.1, 1.300000001, 1, 1.2, 7}, {600, 1.2, 1.4, -0.00000001, 1.35, 0.5}}
	if !req.expandCandles() || req.CandleDeltas != nil || !reflect.DeepEqual(req.Candles, expected) {
		t.Fatalf("expanded bars: %+v", req)
	}
	for _, bad := range []IndicatorRuntimeBatchRequest{
		{CandleDeltas: []float64{}},
		{CandleDeltas: []float64{1, 2, 3}},
		{CandleDeltas: make([]float64, (maxCompileCandles+1)*6)},
		{CandleDeltas: []float64{60, 1, 2, 3, 4, 5}, Candles: expected},
		{CandleDeltas: []float64{0, 1, 2, 3, 4, 5}},
		{CandleDeltas: []float64{60, 1.5, 2, 3, 4, 5}},
		{CandleDeltas: []float64{60, 0, 0, 0, 1<<53 - 1, 0, 60, 1, 1, 1, 1, 0}},
	} {
		if bad.expandCandles() {
			t.Fatal("accepted invalid candle deltas")
		}
	}
}

func TestBatchDeltaHTTPMatchesFullHistory(t *testing.T) {
	app := fiber.New()
	NewHandler().Register(app.Group("/api/v1"))
	bars := make([]Candle, maxCompileCandles)
	deltas := make([]float64, 0, 6*len(bars))
	var previous int64
	for i := range bars {
		units := int64(111970000 + i*1000)
		bar := Candle{
			Time: int64(i+1) * 60, Open: float64(units) / 1e8,
			High: float64(units+4000) / 1e8, Low: float64(units-4000) / 1e8,
			Close: float64(units+1000) / 1e8, Volume: float64(i) + 0.5,
		}
		if i%9 == 3 {
			bar.Close = math.Nextafter(bar.Close, bar.High)
			deltas = append(deltas, -60, bar.Open, bar.High, bar.Low, bar.Close, bar.Volume)
			previous = 0
		} else {
			d := float64(units - previous)
			deltas = append(deltas, 60, d, d+4000, d-4000, d+1000, bar.Volume)
			previous = units + 1000
		}
		bars[i] = bar
	}
	req := warmupBatch(bars, 0)
	req.CompactSeries, req.PackedSeries = true, true
	want := decodeBatch(t, app, req)
	req.Candles, req.CandleDeltas = nil, deltas
	if got := decodeBatch(t, app, req); len(want.Columns) == 0 || !reflect.DeepEqual(got, want) {
		t.Fatal("mixed precision changed a paginated indicator result")
	}
	req.CandleDeltas = deltas[:len(deltas)-1]
	response := postRuntimeJSON(t, app, "/api/v1/indicator-runtime/compute-batch", req)
	defer response.Body.Close()
	if response.StatusCode != fiber.StatusBadRequest {
		t.Fatalf("truncated row status = %d", response.StatusCode)
	}
}

// Measure the same HTTP handler with and without a result-cache hit.
// The earlier bars are local so the timings exclude provider and network I/O.
func BenchmarkIndicatorRSI(b *testing.B) {
	all := sampleCandles(3000)
	for _, name := range []string{"miss", "hit"} {
		b.Run(name, func(b *testing.B) {
			app := fiber.New()
			NewHandler().UseSecurityHistory(&feedBars{candles: all}).Register(app)
			req := IndicatorRuntimeRequest{
				IndicatorType: "RSI", IndicatorID: "test", Symbol: "EURUSDm",
				Timeframe: "15m", SymbolType: "forex", Mintick: 0.00001,
				Config: runtimeConfig("test", "RSI"), Candles: append([]Candle(nil), all[2100:]...),
				HistoryContextBars: len(all),
			}
			b.ReportAllocs()
			for b.Loop() {
				b.StopTimer()
				if name == "miss" {
					req.Candles[len(req.Candles)-1].Close += 0.00001
				}
				body, err := json.Marshal(req)
				if err != nil {
					b.Fatal(err)
				}
				post := httptest.NewRequest("POST", "/indicator-runtime/compute", bytes.NewReader(body))
				post.Header.Set("Content-Type", "application/json")
				b.StartTimer()
				res, err := app.Test(post, fiber.TestConfig{Timeout: 0})
				if err != nil {
					b.Fatal(err)
				}
				data, err := io.ReadAll(res.Body)
				res.Body.Close()
				if err != nil || res.StatusCode != 200 || !bytes.Contains(data, []byte(`"errors":[]`)) || len(data) < 30000 {
					b.Fatalf("compute status=%d bytes=%d err=%v", res.StatusCode, len(data), err)
				}
			}
		})
	}
}
