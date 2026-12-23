package pineruntime

import (
	"context"
	"encoding/json"
	"testing"
)

func TestClampIndicatorResultToReplayClipsContinuousSeries(t *testing.T) {
	extendToVisibleRange := true
	result := clampIndicatorResultToReplay(IndicatorResult{
		ID: "common-replay",
		Series: []IndicatorSeries{
			{
				Key:                  "line",
				Type:                 "line",
				ExtendToVisibleRange: &extendToVisibleRange,
				Data: []LinePoint{
					{Time: 100, Value: 10},
					{Time: 200, Value: 20},
				},
			},
		},
	}, 150)

	if len(result.Series) != 1 || len(result.Series[0].Data) != 2 {
		t.Fatalf("clipped series = %+v", result.Series)
	}
	boundary := result.Series[0].Data[1]
	if boundary.Time != 150 || boundary.Value != 15 {
		t.Fatalf("interpolated boundary = %+v", boundary)
	}
	if result.Series[0].ExtendToVisibleRange == nil || !*result.Series[0].ExtendToVisibleRange {
		t.Fatalf("replay dropped the reference guide flag: %+v", result.Series[0])
	}
}

// What a script puts after the last bar is in the answer of a Replay as in that
// of a live chart with the same bars, and nothing of a bar after the cutoff is.
func TestReplayAnswersLikeALiveChartOfTheSameBars(t *testing.T) {
	all := sampleCandles(120)
	bars := all[:100]
	last := bars[99].Time
	for name, body := range map[string]string{
		"labels": "if barstate.islast\n    label.new(bar_index + 5, high, str.tostring(close))\n    label.new(bar_index, low, \"now\")",
		// The only mark stands after the last bar.
		"mark":  "plotshape(barstate.islast, offset = 3)",
		"marks": "plotshape(bar_index % 4 == 0, offset = 7)\nplotchar(bar_index % 3 == 0, char = \"x\", offset = 5)\nplotarrow(close - open, offset = 2)",
		"line":  "if barstate.islast\n    line.new(bar_index - 9, high, bar_index + 8, low)\n    box.new(bar_index + 2, high, bar_index + 8, low)",
	} {
		request := CompileRequest{Symbol: "EURUSDm", Timeframe: "1m", SourceCode: "//@version=6\nindicator(\"" + name + "\", overlay = true)\n" + body}
		live, replay := request, request
		live.Candles, replay.Candles, replay.ReplayCutoff = bars, all, &last
		want, got := Compile(context.Background(), live), Compile(context.Background(), replay)
		if len(want.Errors)+len(got.Errors) > 0 {
			t.Fatalf("%s: %v %v", name, want.Errors, got.Errors)
		}
		wantJSON, _ := json.Marshal(want.Result)
		gotJSON, _ := json.Marshal(got.Result)
		if string(gotJSON) != string(wantJSON) {
			t.Errorf("%s in Replay:\n%s\nlive:\n%s", name, gotJSON, wantJSON)
		}
		if name == "labels" && (len(got.Result.Labels) != 2 || got.Result.Labels[0].Ahead != 5 || got.Result.Labels[1].Ahead != 0) {
			t.Errorf("labels = %+v, want the first five bars after the last one", got.Result.Labels)
		}
		if name == "mark" && (len(got.Result.Series) != 1 || len(got.Result.Series[0].Mark.Ahead) != 1 || got.Result.Series[0].Mark.Offset != 3) {
			t.Errorf("series = %+v, want one mark after the last bar", got.Result.Series)
		}
	}
}

// Replay with history context: the hline/fill guides of Better RSI must keep
// their warm-up point and flag, or the chart gets one point and no band
// (user report 2026-12-16: the RSI background vanished in Replay).
func TestReplayKeepsReferenceGuidesThroughChartBarsOnly(t *testing.T) {
	extendToVisibleRange := true
	baseValue := 30.0
	plain := false
	result := clampIndicatorResultToReplay(IndicatorResult{
		ID: "rsi",
		Series: []IndicatorSeries{
			{
				Key: "fill_1", Type: "baselineFill", BaseValue: &baseValue,
				ExtendToVisibleRange: &extendToVisibleRange,
				Data:                 []LinePoint{{Time: 100, Value: 70}, {Time: 400, Value: 70}},
			},
			{
				Key: "High", Type: "line", ExtendToVisibleRange: &extendToVisibleRange,
				Data: []LinePoint{{Time: 100, Value: 70}, {Time: 400, Value: 70}},
			},
			{
				Key: "rsi", Type: "line", ExtendToVisibleRange: &plain,
				Data: []LinePoint{{Time: 100, Value: 40}, {Time: 300, Value: 55}, {Time: 400, Value: 60}},
			},
		},
	}, 400)
	result = chartBarsOnly(result, 300)

	for _, item := range result.Series[:2] {
		if item.ExtendToVisibleRange == nil || !*item.ExtendToVisibleRange {
			t.Fatalf("%s lost its guide flag in Replay: %+v", item.Key, item)
		}
		if len(item.Data) != 2 || item.Data[0].Time != 100 || item.Data[1].Time != 400 {
			t.Fatalf("%s points = %+v, want the warm-up and last bar", item.Key, item.Data)
		}
	}
	if got := result.Series[2].Data; len(got) != 2 || got[0].Time != 300 {
		t.Fatalf("plot keeps only chart bars, got %+v", got)
	}
}
