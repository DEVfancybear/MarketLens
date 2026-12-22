package pineruntime

import (
	"context"
	"fmt"
	"reflect"
	"strings"
	"testing"
)

func compilePine(t *testing.T, body string, candles []Candle) IndicatorResult {
	t.Helper()
	response := Compile(context.Background(), CompileRequest{
		SourceCode: "//@version=6\nindicator(\"Drawings\", overlay = true)\n" + body + "\n",
		Candles:    candles, Timeframe: "15m", Symbol: "XAUUSDM", Mintick: 0.01, Timezone: "UTC",
	})
	if len(response.Errors) > 0 {
		t.Fatalf("errors: %v", response.Errors)
	}
	return response.Result
}

func drawings(result IndicatorResult, kind string) []IndicatorSeries {
	found := []IndicatorSeries{}
	for _, series := range result.Series {
		if series.Drawing == kind {
			found = append(found, series)
		}
	}
	return found
}

// Both engines draw the scripts the vector evaluator is trusted with the same.
func TestEnginesDrawTheSame(t *testing.T) {
	candles := sampleIntradayCandles(5)
	for name, body := range map[string]string{
		"extended line": "var line ln = na\nday = ta.change(time(\"D\")) > 0\nif day\n    ln := line.new(bar_index, high, bar_index, high, color = color.red, width = 2)\nif not na(ln)\n    line.set_x2(ln, bar_index)\n    line.set_y2(ln, close)",
		"label":         "average = ta.sma(close, 5)\nup = ta.crossover(close, average)\nif up\n    label.new(bar_index, low, \"up \" + str.tostring(close), style = label.style_label_up, color = color.green, textcolor = color.white)",
		"else":          "if close > open\n    label.new(bar_index, high, \"a\")\nelse\n    label.new(bar_index, low, \"b\")",
		"last bar":      "if barstate.islast\n    label.new(bar_index, high, \"last\", tooltip = \"tip\")",
		"box":           "if high > high[1] and close < open\n    box.new(bar_index - 3, high, bar_index, low, bgcolor = color.new(color.red, 80), border_color = na, text = \"box\")",
		"time":          "if barstate.islast\n    line.new(time[5], low[5], time, high, xloc = xloc.bar_time, extend = extend.right, style = line.style_dashed)",
		"every bar":     "line.new(bar_index[1], close[1], bar_index, close)",
		"label look":    "if barstate.islast\n    label.new(bar_index, high, \"a\\nbb\", size = size.huge, textalign = text.align_left, text_font_family = font.family_monospace, text_formatting = text.format_bold, force_overlay = true)\n    label.new(bar_index, low, style = label.style_diamond, size = 20)\n    label.new(bar_index, low, style = label.style_none)",
		"line on price": "line.new(bar_index[1], close[1], bar_index, close, force_overlay = true)",
		"box on price":  "if barstate.islast\n    box.new(bar_index - 3, high, bar_index, low, force_overlay = true)",
		"table": "var info = table.new(position.bottom_left, 2, 4, bgcolor = color.new(color.black, 20), frame_color = color.gray, frame_width = 2, border_color = color.red, border_width = 1)\n" +
			"if barstate.islast\n    table.cell(info, 0, 0, \"Close\", text_color = color.aqua, text_halign = text.align_left, text_valign = text.align_top, text_size = size.small)\n" +
			"    table.cell(info, 1, 0, str.tostring(close), width = 10, height = 5, bgcolor = close > open ? color.green : color.red, tooltip = \"tip\")\n" +
			"    table.cell(info, 1, 3, text_size = 18, text_formatting = text.format_bold)",
	} {
		if reason := engineChoice("//@version=6\nindicator(\"Drawings\", overlay = true)\n" + body + "\n"); reason != "" {
			t.Errorf("%s: virtual machine: %s", name, reason)
		}
		vector, machine := compilePine(t, body, candles), compilePine(t, onVirtualMachine(body), candles)
		describe := func(result IndicatorResult) string {
			var text strings.Builder
			for _, series := range result.Series {
				fmt.Fprintf(&text, "%s %s", series.Drawing, series.Color)
				for _, point := range series.Data {
					fmt.Fprintf(&text, " %d:%g", point.Time, point.Value)
				}
				if series.BaseValue != nil {
					fmt.Fprintf(&text, " base %g", *series.BaseValue)
				}
				fmt.Fprintf(&text, " %+v %v %v %v\n", series.Border, series.FutureExtension, series.ExtendLeft, series.ForceOverlay)
			}
			for _, label := range result.Labels {
				fmt.Fprintf(&text, "%s %g %d %s %s %s %s %+v %v\n", label.Text, label.Price, *label.Time, label.Color, label.BackgroundColor, label.Style, label.Tooltip, label.TextLook, label.ForceOverlay)
			}
			for _, table := range result.Tables {
				fmt.Fprintf(&text, "%+v\n", table)
			}
			return text.String()
		}
		if a, b := describe(vector), describe(machine); a != b || a == "" {
			t.Errorf("%s:\nvector  %.400s\nmachine %.400s", name, a, b)
		}
	}
}

func TestDrawingsFromPoints(t *testing.T) {
	candles := sampleIntradayCandles(1)
	result := compilePine(t, `
if barstate.islast
    first = chart.point.from_index(bar_index - 10, 100)
    second = chart.point.from_time(time, 105)
    line.new(first, chart.point.from_index(bar_index, 110), color = color.red)
    line.new(first.copy(), second, xloc = xloc.bar_time, color = color.lime)
    box.new(first, chart.point.now(90), bgcolor = color.new(color.blue, 50))
    label.new(chart.point.now(high), "here")`, candles)
	last := len(candles) - 1
	lines := drawings(result, "line")
	if len(lines) != 1 {
		// The second line has no time in its first point, which leaves it out.
		t.Fatalf("lines = %+v", lines)
	}
	points := lines[0].Data
	if points[0].Time != candles[last-10].Time || points[0].Value != 100 || points[1].Time != candles[last].Time || points[1].Value != 110 {
		t.Errorf("line = %+v", points)
	}
	if boxes := drawings(result, "box"); len(boxes) != 1 || *boxes[0].BaseValue != 90 {
		t.Errorf("boxes = %+v", boxes)
	}
	if len(result.Labels) != 1 || result.Labels[0].Price != candles[last].High {
		t.Errorf("labels = %+v", result.Labels)
	}
}

func TestDrawingsKeepTheLatest(t *testing.T) {
	candles := sampleIntradayCandles(2)
	result := compilePine(t, "label.new(bar_index, high, str.tostring(bar_index), yloc = yloc.belowbar)\nline.new(bar_index, low, bar_index + 1, low)\nplot(label.all.size())", candles)
	if len(result.Labels) != 50 || len(drawings(result, "line")) != 50 {
		t.Fatalf("%d labels, %d lines, want 50 of each", len(result.Labels), len(drawings(result, "line")))
	}
	if first := result.Labels[0]; first.Text != fmt.Sprint(len(candles)-50) {
		t.Errorf("first label = %s", first.Text)
	}
}

func TestDrawingsAreDeletedAndCopied(t *testing.T) {
	candles := sampleIntradayCandles(1)
	result := compilePine(t, `
var label last = na
label.delete(last)
last := label.new(bar_index, close, "last")
shadow = line.new(bar_index, low, bar_index, high)
line.delete(shadow[1])
if barstate.islast
    twin = last.copy()
    twin.set_text("twin " + last.get_text())
    twin.set_xy(bar_index - 1, 7)`, candles)
	texts := []string{}
	for _, label := range result.Labels {
		texts = append(texts, label.Text)
	}
	if got := strings.Join(texts, ","); got != "last,twin last" || result.Labels[1].Price != 7 {
		t.Errorf("labels = %s", got)
	}
	if lines := drawings(result, "line"); len(lines) != 1 {
		t.Errorf("%d lines, want the last one", len(lines))
	}
}

func TestLineFill(t *testing.T) {
	candles := sampleIntradayCandles(1)
	result := compilePine(t, `
if barstate.islast
    top = line.new(bar_index - 10, 110, bar_index, 120)
    bottom = line.new(bar_index - 10, 90, bar_index, 100)
    linefill.new(top, bottom, color.new(color.red, 80))`, candles)
	band := false
	for _, series := range result.Series {
		if strings.Contains(series.Key, "linefill") {
			band = true
		}
	}
	if !band {
		t.Errorf("no fill between the lines: %+v", result.Series)
	}
}

// The points of a polyline stay in the order of the script and are counted from
// the bar furthest to the right.
func TestPolylines(t *testing.T) {
	candles := sampleIntradayCandles(1)
	last := len(candles) - 1
	at := func(bar int) string { return fmt.Sprint(candles[bar].Time * 1000) }
	step := candles[1].Time - candles[0].Time
	for name, test := range map[string]struct {
		points, arguments string
		anchor            int
		value             float64
		want              DrawingPath
		arrow             string
	}{
		"there and back": {"10:1, 14:4, 12:6, 12:2", "curved = true, closed = true, fill_color = color.new(#ff0000, 50)", 14, 4,
			DrawingPath{Bars: []int{-4, 0, -2, -2}, Prices: []float64{1, 4, 6, 2}, Curved: true, Closed: true, Fill: "rgba(255, 0, 0, 0.500)"}, ""},
		"fill only":        {"1:1, 3:2, 5:1", "line_color = na, fill_color = #00ff00", 5, 1, DrawingPath{Bars: []int{-4, -2, 0}, Prices: []float64{1, 2, 1}, Fill: "#00ff00"}, ""},
		"around the chart": {fmt.Sprintf("-3:1, %d:2", last+5), "line_style = line.style_arrow_right", last, 2, DrawingPath{Bars: []int{-3 - last, 5}, Prices: []float64{1, 2}}, "right"},
		"a point is na":    {"1:1, 2:na, 4:5", "", 4, 5, DrawingPath{Bars: []int{-3, 0}, Prices: []float64{1, 5}}, ""},
		"in time":          {at(3) + ":1, " + fmt.Sprint((candles[6].Time+1)*1000) + ":2", "xloc = xloc.bar_time", 6, 2, DrawingPath{Bars: []int{-3, 0}, Prices: []float64{1, 2}}, ""},
		"in time to come":  {fmt.Sprint((candles[0].Time-2*step)*1000) + ":1, " + fmt.Sprint((candles[last].Time+3*step)*1000) + ":2", "xloc = xloc.bar_time", last, 2, DrawingPath{Bars: []int{-2 - last, 3}, Prices: []float64{1, 2}}, ""},
		"one point":        {"1:1", "", -1, 0, DrawingPath{}, ""},
		"nothing to see":   {"1:1, 2:2", "line_color = na", -1, 0, DrawingPath{}, ""},
		"before the chart": {"-5:1, -2:2", "", -1, 0, DrawingPath{}, ""},
	} {
		t.Run(name, func(t *testing.T) {
			body := "if barstate.islast\n    points = array.new<chart.point>()\n"
			for _, point := range strings.Split(test.points, ", ") {
				x, price, _ := strings.Cut(point, ":")
				body += fmt.Sprintf("    points.push(chart.point.new(%s, %s, %s))\n", x, x, price)
			}
			arguments := "points"
			if test.arguments != "" {
				arguments += ", " + test.arguments
			}
			found := drawings(compilePine(t, body+"    polyline.new("+arguments+")", candles), "polyline")
			if test.anchor < 0 {
				if len(found) != 0 {
					t.Fatalf("drawn: %+v", found)
				}
				return
			}
			if len(found) != 1 {
				t.Fatalf("%d polylines", len(found))
			}
			line := found[0]
			if !reflect.DeepEqual(*line.Path, test.want) || line.Arrow != test.arrow {
				t.Errorf("path = %+v %q, want %+v %q", *line.Path, line.Arrow, test.want, test.arrow)
			}
			if len(line.Data) != 1 || line.Data[0].Time != candles[test.anchor].Time || line.Data[0].Value != test.value {
				t.Errorf("anchor = %+v", line.Data)
			}
		})
	}
}

func TestSecurityInsideAFunctionWithParameters(t *testing.T) {
	candles := sampleIntradayCandles(3)
	values := valuesByTime(t, "security", `//@version=6
indicator("Security")
from(src, tf) => request.security(syminfo.tickerid, tf, src)
average(src, length) =>
    smooth = ta.sma(src, length)
    from(smooth, "60")
plot(from(close, "60"), "close")
plot(request.security(syminfo.tickerid, "60", close), "want close")
plot(average(high, 3), "average")
plot(request.security(syminfo.tickerid, "60", ta.sma(high, 3)), "want average")
[o, c] = request.security(syminfo.tickerid, "60", [open, close])
plot(c - o, "body")
plot(request.security(syminfo.tickerid, "60", close - open), "want body")
`, candles)
	for _, name := range []string{"close", "average", "body"} {
		got, want := values[name], values["want "+name]
		if len(want) < 200 {
			t.Fatalf("%s: only %d values", name, len(want))
		}
		for _, candle := range candles {
			if got[candle.Time] != want[candle.Time] {
				t.Fatalf("%s at %d = %v, want %v", name, candle.Time, got[candle.Time], want[candle.Time])
			}
		}
	}
}

func TestPlotOffsetAndShowLast(t *testing.T) {
	candles := sampleIntradayCandles(1)
	result := compilePine(t, "plot(close, \"shifted\", offset = 2)\nplot(close, \"last\", show_last = 5)", candles)
	if len(result.Series) != 2 {
		t.Fatalf("series = %+v", result.Series)
	}
	shifted, last := result.Series[0].Data, result.Series[1].Data
	if shifted[0].Time != candles[2].Time || shifted[0].Value != candles[0].Close || len(shifted) != len(candles)-2 {
		t.Errorf("offset plot starts with %+v", shifted[0])
	}
	if len(last) != 5 || last[0].Time != candles[len(candles)-5].Time {
		t.Errorf("show_last plot = %+v", last)
	}
}

// Scripts from before Pine v5: no namespaces, transp and input types.
func TestLegacyScripts(t *testing.T) {
	candles := sampleIntradayCandles(2)
	values := valuesByTime(t, "legacy", `//@version=4
study("Legacy", overlay=true)
len = input(title="Length", type=input.integer, defval=5)
src = input(close, type=input.source)
average = sma(src, len)
band = iff(close > average, highest(high, len), lowest(low, len))
plot(average, title="average", color=color.red, transp=40)
plot(band, title="band")
plot(security(syminfo.tickerid, "60", close), title="hour")
plot(tostring(1.5) == "1.5" ? abs(-2) : 0, title="text")
`, candles)
	modern := valuesByTime(t, "modern", `//@version=6
indicator("Modern", overlay=true)
average = ta.sma(close, 5)
top = ta.highest(high, 5)
bottom = ta.lowest(low, 5)
plot(average, title="average")
plot(close > average ? top : bottom, title="band")
plot(request.security(syminfo.tickerid, "60", close), title="hour")
plot(2, title="text")
`, candles)
	for name, want := range modern {
		for _, candle := range candles {
			if values[name][candle.Time] != want[candle.Time] {
				t.Fatalf("%s at %d = %v, want %v", name, candle.Time, values[name][candle.Time], want[candle.Time])
			}
		}
	}
}
