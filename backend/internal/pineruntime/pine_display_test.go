package pineruntime

import (
	"context"
	"strings"
	"testing"
)

// The status line shows plot values only, as on TradingView: hline() levels
// and drawings never, and a plot whose display flags drop
// display.status_line neither. Both engines must follow the same rule.
const statusLinePlots = `
plot(close, "Shown")
plot(open, "Hidden", display=display.all - display.status_line)
plot(high, "PaneOnly", display=display.pane)
plot(low, "Both", display=display.pane + display.status_line)`

var statusLineWant = map[string]bool{"Shown": true, "Hidden": false, "PaneOnly": false, "Both": true}

func seriesShowsStatusLine(series IndicatorSeries) bool {
	return series.StatusLineVisible == nil || *series.StatusLineVisible
}

func assertStatusLinePlots(t *testing.T, engine string, series []IndicatorSeries) {
	t.Helper()
	seen := map[string]bool{}
	for _, item := range series {
		for title, visible := range statusLineWant {
			if item.Key != title && !strings.HasSuffix(item.Key, ":"+title) {
				continue
			}
			seen[title] = true
			if got := seriesShowsStatusLine(item); got != visible {
				t.Errorf("%s %s: status line visible = %v, want %v", engine, title, got, visible)
			}
		}
	}
	for title := range statusLineWant {
		if !seen[title] {
			t.Errorf("%s: plot %q missing from %+v", engine, title, series)
		}
	}
}

func TestVectorStatusLineFollowsPineDisplay(t *testing.T) {
	source := "//@version=6\nindicator(\"Display\")" + statusLinePlots + "\nhline(50, \"Level\")"
	resp := Compile(context.Background(), CompileRequest{ScriptID: "display-vector", SourceCode: source, Candles: sampleCandles(20)})
	if len(resp.Errors) > 0 {
		t.Fatalf("compile errors: %+v", resp.Errors)
	}
	assertStatusLinePlots(t, "vector", resp.Result.Series)
	for _, series := range resp.Result.Series {
		if series.Key == "Level" && seriesShowsStatusLine(series) {
			t.Errorf("hline must stay out of the status line: %+v", series)
		}
	}
}

func TestStatefulStatusLineFollowsPineDisplay(t *testing.T) {
	source := "//@version=6\nindicator(\"Display\", overlay=true)" + statusLinePlots +
		// A reference array routes the script through the stateful VM.
		"\nvar closes = array.new_float(0)\narray.push(closes, close)" +
		"\nvar line drawing = na\nif barstate.islast\n    drawing := line.new(bar_index - 1, close, bar_index, close, extend=extend.right)" +
		"\nlow1 = hline(30, \"Low\", color.gray, hline.style_dashed)\nhigh1 = hline(70, \"High\")\nfill(low1, high1, color.new(color.blue, 90))"
	resp := Compile(context.Background(), CompileRequest{ScriptID: "display-stateful", SourceCode: source, Candles: sampleCandles(20)})
	if len(resp.Errors) > 0 {
		t.Fatalf("compile errors: %+v", resp.Errors)
	}
	assertStatusLinePlots(t, "stateful", resp.Result.Series)
	drawings := 0
	for _, series := range resp.Result.Series {
		if strings.HasPrefix(series.Key, "stateful:line:") {
			drawings++
			if seriesShowsStatusLine(series) {
				t.Errorf("drawing must stay out of the status line: %+v", series)
			}
		}
	}
	if drawings == 0 {
		t.Fatalf("stateful engine produced no drawing: %+v", resp.Result.Series)
	}
	levels, fills := 0, 0
	for _, series := range resp.Result.Series {
		switch {
		case series.Key == "Low" || series.Key == "High":
			levels++
			if seriesShowsStatusLine(series) || len(series.Data) != 2 || series.Data[0].Value != series.Data[1].Value {
				t.Errorf("hline level must be flat and out of the status line: %+v", series)
			}
			if series.Key == "Low" && (series.LineStyle == nil || *series.LineStyle != lineStyle("hline.style_dashed")) {
				t.Errorf("hline linestyle lost: %+v", series)
			}
		case strings.HasPrefix(series.Key, "stateful:fill:"):
			fills++
		}
	}
	if levels != 2 || fills == 0 {
		t.Fatalf("stateful hlines: %d levels, %d fills in %+v", levels, fills, resp.Result.Series)
	}
}

// ADR draws only line/box objects (vector object runtime): none of them may
// reach the status line.
func TestVectorDrawingsStayOutOfStatusLine(t *testing.T) {
	source, err := builtInPineFS.ReadFile("sources/adr.pine")
	if err != nil {
		t.Fatal(err)
	}
	resp := Compile(context.Background(), CompileRequest{ScriptID: "adr", SourceCode: string(source), Candles: sampleCandles(400)})
	if len(resp.Errors) > 0 {
		t.Fatalf("compile errors: %+v", resp.Errors)
	}
	if len(resp.Result.Series) == 0 {
		t.Fatal("ADR produced no drawings")
	}
	for _, series := range resp.Result.Series {
		if seriesShowsStatusLine(series) {
			t.Errorf("ADR drawing %s must stay out of the status line", series.Key)
		}
	}
}

// A plot's display flags decide what the chart does with it, as on
// tradingview.com (measured 2026-12-11): display.pane draws it,
// display.price_scale labels it, and a plot with neither stays out of the
// pane autoscale. fill() still paints between hidden plots.
func TestPlotDisplayFlagsOnBothEngines(t *testing.T) {
	const body = `a = plot(close, "All")
b = plot(open, "None", display = display.none)
plot(high, "PaneOnly", display = display.pane)
plot(low, "ScaleOnly", display = display.all - display.pane)
plot(low, "StatusOnly", display = display.status_line + display.data_window, style = plot.style_columns)
fill(a, b, color.blue)
`
	type flags struct{ pane, label, autoscale bool }
	want := map[string]flags{
		"All":        {true, true, true},
		"None":       {false, false, false},
		"PaneOnly":   {true, false, true},
		"ScaleOnly":  {false, true, true},
		"StatusOnly": {false, false, false},
	}
	shown := func(value *bool) bool { return value == nil || *value }
	for name, prefix := range map[string]string{"vector": "", "stateful": "levels = array.new_float()\n"} {
		t.Run(name, func(t *testing.T) {
			source := "//@version=6\nindicator(\"Display\")\n" + prefix + body
			resp := Compile(context.Background(), CompileRequest{ScriptID: "display-flags", SourceCode: source, Candles: sampleCandles(6)})
			if len(resp.Errors) > 0 {
				t.Fatalf("compile errors: %+v", resp.Errors)
			}
			got := map[string]flags{}
			bands := 0
			for _, series := range resp.Result.Series {
				if series.Band != nil {
					bands++
					continue
				}
				title := series.Key[strings.LastIndex(series.Key, ":")+1:]
				if title == "StatusOnly" && series.Type != "line" {
					t.Errorf("a hidden columns plot is sent as a line, got %q", series.Type)
				}
				if _, ok := want[title]; ok {
					got[title] = flags{shown(series.PaneVisible), shown(series.LastValueVisible), shown(series.Autoscale)}
				}
			}
			for title, flag := range want {
				if got[title] != flag {
					t.Errorf("%s: pane/label/autoscale = %+v, want %+v", title, got[title], flag)
				}
			}
			if bands == 0 {
				t.Errorf("fill(a, b) with a display.none plot must still paint: %+v", resp.Result.Series)
			}
		})
	}
}
