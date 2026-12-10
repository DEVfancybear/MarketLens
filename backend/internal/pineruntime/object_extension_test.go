package pineruntime

import "testing"

func TestClipObjectToChartBars(t *testing.T) {
	candles := []Candle{{Time: 60}, {Time: 120}, {Time: 180}}
	cases := []struct {
		name   string
		points []LinePoint
		toEdge bool
		want   []LinePoint
		future *FutureExtension
	}{
		{"inside", []LinePoint{{Time: 60, Value: 1}, {Time: 120, Value: 2}}, false,
			[]LinePoint{{Time: 60, Value: 1}, {Time: 120, Value: 2}}, nil},
		{"crosses last bar", []LinePoint{{Time: 60, Value: 0}, {Time: 300, Value: 4}}, false,
			[]LinePoint{{Time: 60, Value: 0}, {Time: 180, Value: 2}}, &FutureExtension{Bars: 2, Value: 4}},
		{"starts after last bar", []LinePoint{{Time: 240, Value: 5}, {Time: 360, Value: 5}}, false,
			[]LinePoint{{Time: 180, Value: 5}}, &FutureExtension{Bars: 3, Value: 5}},
		{"extend.right before last bar", []LinePoint{{Time: 60, Value: 1}, {Time: 120, Value: 2}}, true,
			[]LinePoint{{Time: 60, Value: 1}, {Time: 120, Value: 2}, {Time: 180, Value: 3}},
			&FutureExtension{Bars: 1, Value: 4, ToEdge: true}},
		{"extend.right into future", []LinePoint{{Time: 120, Value: 1}, {Time: 240, Value: 3}}, true,
			[]LinePoint{{Time: 120, Value: 1}, {Time: 180, Value: 2}}, &FutureExtension{Bars: 1, Value: 3, ToEdge: true}},
	}
	for _, tc := range cases {
		got, future := clipObjectToChartBars(tc.points, candles, tc.toEdge)
		if len(got) != len(tc.want) {
			t.Fatalf("%s: points %+v, want %+v", tc.name, got, tc.want)
		}
		for index := range got {
			if got[index].Time != tc.want[index].Time || got[index].Value != tc.want[index].Value {
				t.Fatalf("%s: points %+v, want %+v", tc.name, got, tc.want)
			}
		}
		if (future == nil) != (tc.future == nil) || (future != nil && *future != *tc.future) {
			t.Fatalf("%s: future %+v, want %+v", tc.name, future, tc.future)
		}
	}
}
