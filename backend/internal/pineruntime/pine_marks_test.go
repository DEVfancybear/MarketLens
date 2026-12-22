package pineruntime

import (
	"fmt"
	"strings"
	"testing"
)

// marks writes the series of a type as "part|key colour|time=value/colour ...",
// with bars counted from 0.
func marks(result IndicatorResult, kind string, candles []Candle) []string {
	bars := map[int64]int{}
	for index, candle := range candles {
		bars[candle.Time] = index
	}
	var out []string
	for _, series := range result.Series {
		if series.Type != kind {
			continue
		}
		text := series.Part + "|" + series.Color + "|"
		for _, point := range series.Data {
			text += fmt.Sprintf("%d=%v", bars[point.Time], point.Value)
			if point.Color != nil {
				text += "/" + *point.Color
			}
			text += " "
		}
		out = append(out, strings.TrimSpace(text))
	}
	return out
}

func markCandles() []Candle {
	candles := sampleCandles(4)
	for index, price := range [][4]float64{{1, 5, 0, 3}, {3, 4, 1, 2}, {2, 9, 2, 8}, {8, 8, 6, 7}} {
		candles[index].Open, candles[index].High, candles[index].Low, candles[index].Close = price[0], price[1], price[2], price[3]
	}
	return candles
}

func TestBackgroundsAndBarColors(t *testing.T) {
	candles := markCandles()
	for name, test := range map[string]struct {
		body, kind string
		want       []string
	}{
		"one colour":        {"bgcolor(color.new(#ff0000, 90))", "background", []string{"|rgba(255, 0, 0, 0.100)|0=0 1=0 2=0 3=0"}},
		"some bars":         {"bgcolor(close > open ? #ff0000 : na)", "background", []string{"|#ff0000|0=0 2=0"}},
		"two colours":       {"barcolor(close > open ? #ff0000 : #00ff00)", "barcolor", []string{"|#ff0000|0=0/#ff0000 1=0/#00ff00 2=0/#ff0000 3=0/#00ff00"}},
		"offset":            {"bgcolor(close > open ? #ff0000 : na, offset = 1)", "background", []string{"|#ff0000|1=0 3=0"}},
		"last bars":         {"barcolor(#ff0000, show_last = 1)", "barcolor", []string{"|#ff0000|3=0"}},
		"not shown":         {"bgcolor(#ff0000, display = display.none)", "background", nil},
		"never":             {"bgcolor(na)", "background", nil},
		"inside a function": {"paint(c) =>\n    bgcolor(c)\nplot(close)", "background", nil},
		"plots keep their palette": {"bgcolor(#ff0000)\nplot(close)", "line",
			[]string{"|" + defaultColors[0] + "|0=3 1=2 2=8 3=7"}},
	} {
		t.Run(name, func(t *testing.T) {
			response := compilePine(t, test.body, candles)
			if got := marks(response, test.kind, candles); strings.Join(got, "\n") != strings.Join(test.want, "\n") {
				t.Errorf("got %q, want %q", got, test.want)
			}
		})
	}
}

func TestLegacyBackgroundTransparency(t *testing.T) {
	for source, want := range map[string]string{
		"bgcolor(#ff0000, 80)":          "rgba(255, 0, 0, 0.200)",
		"bgcolor(#ff0000, transp = 80)": "rgba(255, 0, 0, 0.200)",
		"bgcolor(#ff0000, offset = 1)":  "#ff0000",
	} {
		response := Compile(t.Context(), CompileRequest{SourceCode: "//@version=4\nstudy(\"b\")\n" + source, Candles: markCandles()})
		if len(response.Errors) > 0 || len(response.Result.Series) != 1 || response.Result.Series[0].Color != want {
			t.Errorf("%s: %v %+v, want %s", source, response.Errors, response.Result.Series, want)
		}
	}
}

func TestPlottedCandles(t *testing.T) {
	candles := markCandles()
	response := compilePine(t, "plotcandle(open, high, low, close > 2 ? close : na, \"HA\", #ff0000, wickcolor = close > open ? #111111 : #222222, bordercolor = na)", candles)
	want := []string{
		"open|transparent|0=1 2=2 3=8",
		"high|#111111|0=5/#111111 2=9/#111111 3=8/#222222",
		"low|#ff0000|0=0 2=2 3=6",
		"close|#ff0000|0=3 2=8 3=7",
	}
	if got := marks(response, "candles", candles); strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Errorf("candles = %q, want %q", got, want)
	}

	// The extremes are the high and the low, whatever order they are given in.
	response = compilePine(t, "plotbar(low, open, close, high)", candles[:1])
	want = []string{"open|" + namedColors["blue"] + "|0=0", "high|" + namedColors["blue"] + "|0=5", "low|" + namedColors["blue"] + "|0=0", "close|" + namedColors["blue"] + "|0=5"}
	if got := marks(response, "bars", candles); strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Errorf("bars = %q, want %q", got, want)
	}
}

func TestMarksInTheStyleTab(t *testing.T) {
	source := "//@version=6\nindicator(\"s\")\nbgcolor(#ff0000, title = \"Zone\")\nbarcolor(close > open ? #ff0000 : na)\nplotcandle(open, high, low, close, color = #00ff00, wickcolor = #111111)\nplotbar(open, high, low, close, \"B\")"
	var got []string
	for _, style := range ExtractStyles(source) {
		got = append(got, fmt.Sprint(style.Key, " ", style.Title, " ", style.DefaultColor, " ", style.SupportsColor))
	}
	want := []string{"bgcolor:1 Zone #ff0000 true", "barcolor:1 Bar color 1 " + namedColors["blue"] + " false", "plotcandle:1 Candles 1 #00ff00 true", "plotbar:1 B " + namedColors["blue"] + " true"}
	if strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Errorf("styles = %q, want %q", got, want)
	}
	candles := markCandles()[:1]
	response := Compile(t.Context(), CompileRequest{SourceCode: source, Candles: candles, StyleOverrides: map[string]InputValue{
		"bgcolor:1.color": "#0000ff", "plotcandle:1.color": "#0000ff", "plotbar:1.visible": false,
	}})
	if got := marks(response.Result, "background", candles); len(got) != 1 || got[0] != "|#0000ff|0=0" {
		t.Errorf("background = %q", got)
	}
	want = []string{"open|#0000ff|0=1", "high|#111111|0=5", "low|#0000ff|0=0", "close|#0000ff|0=3"}
	if got := marks(response.Result, "candles", candles); strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Errorf("candles = %q, want %q", got, want)
	}
	if got := marks(response.Result, "bars", candles); got != nil {
		t.Errorf("bars = %q", got)
	}
}

func TestMarksOnAnotherTimeframeAndInReplay(t *testing.T) {
	candles := sampleIntradayCandles(2)
	source := "//@version=6\nindicator(\"r\", timeframe = \"60\", timeframe_gaps = false)\nbgcolor(close > 0 ? #ff0000 : na)\nplotcandle(open, high, low, close)"
	cutoff := candles[20].Time + 1
	response := Compile(t.Context(), CompileRequest{SourceCode: source, Candles: candles, Timeframe: "15m", ReplayCutoff: &cutoff})
	if len(response.Errors) > 0 || len(response.Result.Series) != 5 {
		t.Fatalf("%v, %d series", response.Errors, len(response.Result.Series))
	}
	for _, series := range response.Result.Series {
		if last := series.Data[len(series.Data)-1].Time; last != candles[20].Time {
			t.Errorf("%s %s ends at %d, want the bar %d", series.Type, series.Part, last, candles[20].Time)
		}
	}
}

// Every argument of a call is calculated once per bar: a function that keeps
// state would run ahead otherwise.
func TestMarksCalculateTheirArgumentsOnce(t *testing.T) {
	candles := markCandles()
	response := compilePine(t, `f() =>
    var int calls = 0
    calls += 1
    calls
plotcandle(f(), f(), f(), f())
plotbar(f(), f(), f(), f())
bgcolor(f() == bar_index + 1 ? #ff0000 : #0000ff, f() - bar_index - 1)
barcolor(time("", "", f() - bar_index - 1) == time("") ? #ff0000 : #0000ff)`, candles)
	for kind, count := range map[string]int{"candles": 4, "bars": 4} {
		got := marks(response, kind, candles)
		if len(got) != count {
			t.Fatalf("%s: %v", kind, got)
		}
		for _, part := range got {
			if !strings.HasSuffix(part, "|0=1 1=2 2=3 3=4") {
				t.Errorf("%s: %s", kind, part)
			}
		}
	}
	for _, kind := range []string{"background", "barcolor"} {
		if got := marks(response, kind, candles); len(got) != 1 || got[0] != "|#ff0000|0=0 1=0 2=0 3=0" {
			t.Errorf("%s: %v", kind, got)
		}
	}
}
