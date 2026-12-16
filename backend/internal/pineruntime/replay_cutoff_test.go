package pineruntime

import "testing"

func TestClampIndicatorResultToReplayClipsContinuousSeriesAndLabels(t *testing.T) {
	extendToVisibleRange := true
	pastLabelTime := int64(120)
	futureLabelTime := int64(180)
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
		Labels: []IndicatorOverlayLabel{
			{Key: "past", Time: &pastLabelTime},
			{Key: "future", Time: &futureLabelTime},
			{Key: "price-only"},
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
	if len(result.Labels) != 2 || result.Labels[0].Key != "past" || result.Labels[1].Key != "price-only" {
		t.Fatalf("clipped labels = %+v", result.Labels)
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
