package pineruntime

import (
	"context"
	"math"
	"reflect"
	"testing"
	"time"

	"github.com/gofiber/fiber/v3"
)

func TestCompactBatchRoundTripPreservesCachedPlots(t *testing.T) {
	app := fiber.New()
	NewHandler().Register(app.Group("/api/v1"))
	req := warmupBatch(sampleIntradayCandles(10), 0)
	req.Timeframe = "15m"
	req.Indicators = nil
	for _, kind := range builtInPineOrder {
		req.Indicators = append(req.Indicators, IndicatorRuntimeBatchItem{IndicatorType: kind, IndicatorID: kind})
	}
	original := decodeBatch(t, app, req)
	req.CompactSeries = true
	compact := decodeBatch(t, app, req)
	if len(compact.Columns) == 0 {
		t.Fatal("no dense plots encoded")
	}
	req.PackedSeries = true
	packed := decodeBatch(t, app, req)
	if len(packed.Columns) != len(compact.Columns) {
		t.Fatal("packed response lost dense plots")
	}
	for j, column := range packed.Columns {
		expected := compact.Columns[j].Values
		if len(column.Values) != 0 || len(column.Float64Planes) != len(expected)*8 {
			t.Fatal("wrong packed payload length")
		}
		for i, value := range expected {
			var bits uint64
			for lane := 0; lane < 8; lane++ {
				bits |= uint64(column.Float64Planes[lane*len(expected)+i]) << (8 * lane)
			}
			if bits != math.Float64bits(value) {
				t.Fatalf("column %d point %d lost precision", j, i)
			}
		}
		packed.Columns[j].Float64Planes = nil
		packed.Columns[j].Values = expected
	}
	if !reflect.DeepEqual(packed, compact) {
		t.Fatal("packing changed plot metadata, colors or bases")
	}
	for _, column := range compact.Columns {
		plot := &compact.Results[column.Result].Result.Series[column.Series]
		if len(plot.Data) != 0 {
			t.Fatal("duplicate plot payload")
		}
		for i, value := range column.Values {
			p := LinePoint{Time: req.Candles[column.Start+i].Time, Value: value}
			if column.Colors != nil {
				p.Color = column.Colors[i]
			}
			if column.Bases != nil {
				p.Base = column.Bases[i]
			}
			plot.Data = append(plot.Data, p)
		}
	}
	req.CompactSeries = false
	if !reflect.DeepEqual(original.Results, compact.Results) || !reflect.DeepEqual(original, decodeBatch(t, app, req)) {
		t.Fatal("compact response changed output or polluted cached result")
	}
}

func TestCompactBatchRejectsInteriorGaps(t *testing.T) {
	bars := sampleCandles(600)
	data := make([]LinePoint, len(bars))
	for i, bar := range bars {
		data[i] = LinePoint{Time: bar.Time, Value: bar.Close}
	}
	data[150].Time++
	response := IndicatorRuntimeBatchResponse{Results: make([]IndicatorRuntimeBatchResult, 1)}
	response.Results[0].Result.Series = []IndicatorSeries{{Data: data}}
	response.compact(bars)
	if len(response.Columns) != 0 || len(response.Results[0].Result.Series[0].Data) != len(data) {
		t.Fatal("sparse timestamps lost")
	}
}

func TestStatefulCachedInputsStillResetAndTrackSeries(t *testing.T) {
	source := `//@version=6
indicator("Inputs")
amount = input.int(2)
amount += 1
src = input.source(close)
shade = color.new(color.red, bar_index < 2 ? 10 : 50)
if bar_index >= 2
    delayed = src
    previous = delayed[1]`
	program, err := parseStatefulProgram(source)
	if err != nil {
		t.Fatal(err)
	}
	bars := fvgFixtureCandles()
	vm := newStatefulVM(context.Background(), program, CompileRequest{
		SourceCode: source, Candles: bars, InputOverrides: map[string]InputValue{"amount": 8, "src": "open"},
	}, bars)
	if err := vm.run(); err != nil {
		t.Fatal(err)
	}
	// Variables of an inner block have a mark behind their name.
	cells := map[string]*statefulCell{}
	for name, cell := range vm.global.cells {
		cells[statefulSourceName(name)] = cell
	}
	if cells["amount"].value.number != 9 ||
		cells["src"].value.number != bars[len(bars)-1].Open ||
		cells["previous"].value.number != bars[len(bars)-2].Open {
		t.Fatal("input reassignment, source, or late-declared cell history changed")
	}
	if shade := cells["shade"].value.text; shade != "rgba(242, 54, 69, 0.500)" {
		t.Fatalf("stale transparency: %s", shade)
	}
}

func TestStatefulHistoryPlanKeepsConditionalRecordAndPivot(t *testing.T) {
	source := `//@version=6
indicator("History")
type Snapshot
    float price
record = Snapshot.new(close)
unused = close + 5
var float seen = na
if bar_index == 3
    previous = record[2]
    seen := previous.price
plot(seen)`
	program, err := parseStatefulProgram(source)
	if err != nil {
		t.Fatal(err)
	}
	bars := fvgFixtureCandles()
	vm := newStatefulVM(context.Background(), program, CompileRequest{SourceCode: source, Candles: bars}, bars)
	if err = vm.run(); err != nil {
		t.Fatal(err)
	}
	if val := vm.global.cells["seen"].value; val.kind != statefulValueNumber || val.number != bars[1].Close {
		t.Fatalf("historical record = %+v", val)
	}
	if got := len(vm.global.cells["unused"].history); got != 0 {
		t.Fatalf("unused history has %d rows", got)
	}
	program, err = parseStatefulProgram(source + "\npeak = ta.pivothigh(unused, 1, 1)")
	if err != nil {
		t.Fatal(err)
	}
	// ta.* functions keep the history of their arguments themselves.
	if _, names := statefulProgramPlan(program); names["unused"] || !names["record"] {
		t.Fatalf("names read through history = %v", names)
	}
}

func TestSecurityWarmupCacheUsesClosedPeriodsOnly(t *testing.T) {
	const day = int64(86400)
	feed := &feedBars{candles: []Candle{{Time: day, Close: 1}, {Time: 2 * day, Close: 2}}}
	handler := NewHandler().UseSecurityHistory(feed)
	now := time.Unix(10*day, 0)
	handler.securityCache.bars.now = func() time.Time { return now }
	ctx := handler.securityContext(context.Background())
	src := newSecurityHistorySource(ctx, "EURUSD")
	daily, _ := parseTimeframePeriod("D")
	frame := securityUse{period: daily, calendar: defaultTradingCalendar()}
	read := func(closed bool) []Candle { return src.warmupBars(ctx, frame, 2*day, closed) }
	for i := 0; i < 4; i++ {
		if bars := read(false); len(bars) != 1 || bars[0].Time != day {
			t.Fatalf("open period leaked: %+v", bars)
		}
	}
	feed.candles[1].Close = 3
	if bars := read(true); len(bars) != 2 || bars[1].Close != 3 {
		t.Fatalf("completed bucket stale: %+v", bars)
	}
	read(true)
	if got := feed.reads.Load(); got != 2 {
		t.Fatalf("expected two cursors, got %d reads", got)
	}
	now = now.Add(historyContextTTL + time.Second)
	read(true)
	other := newSecurityHistorySource(ctx, "AUDJPY")
	other.warmupBars(ctx, frame, 2*day, true)
	if got := feed.reads.Load(); got != 4 {
		t.Fatalf("expired or wrong symbol cache reused: %d", got)
	}
}
