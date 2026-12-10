package pineruntime

import (
	"context"
	"testing"
)

func drawingSeriesOf(t *testing.T, name, source string, candles []Candle) (lines, boxes []IndicatorSeries) {
	t.Helper()
	resp := Compile(context.Background(), CompileRequest{SourceCode: source, Candles: candles})
	if len(resp.Errors) > 0 {
		t.Fatalf("%s: compile errors %+v", name, resp.Errors)
	}
	for _, series := range resp.Result.Series {
		switch series.Drawing {
		case "line":
			lines = append(lines, series)
		case "box":
			boxes = append(boxes, series)
		}
	}
	return lines, boxes
}

// extend.left / extend.both, arrow styles and box text reach the chart from
// both engines: extend.both extends right too (FutureExtension.ToEdge) and
// left (ExtendLeft); arrows mark their end; box text keeps its styling with
// Pine's defaults (size.auto, centred, white as TradingView draws it).
func TestDrawingExtendArrowAndBoxTextOnBothEngines(t *testing.T) {
	candles := sampleCandles(30)
	body := `if barstate.islast
    line.new(bar_index - 10, close, bar_index - 5, close, extend = extend.left, style = line.style_arrow_right)
    line.new(bar_index - 10, close, bar_index - 5, close, extend = extend.both, style = line.style_arrow_both, width = 3)
    line.new(bar_index - 10, close, bar_index - 5, close, style = line.style_arrow_left)
    line.new(bar_index - 5, close, bar_index - 10, close, style = line.style_arrow_left)
    box.new(bar_index - 10, high, bar_index - 5, low, extend = extend.both, text = "Zone", text_size = size.large, text_color = color.yellow, text_halign = text.align_left, text_valign = text.align_top, text_wrap = text.wrap_auto, text_font_family = font.family_monospace, text_formatting = text.format_bold)
    box.new(bar_index - 10, high, bar_index - 5, low, text = "Auto")
    box.new(bar_index - 10, high, bar_index - 5, low)
`
	for _, tc := range []struct{ name, source string }{
		{"vector", "//@version=6\nindicator(\"styles\", overlay = true)\n" + body},
		{"stateful", "//@version=6\nindicator(\"styles\", overlay = true)\nvar a = array.new_float()\narray.push(a, close)\n" + body},
	} {
		lines, boxes := drawingSeriesOf(t, tc.name, tc.source, candles)
		if len(lines) != 4 || len(boxes) != 3 {
			t.Fatalf("%s: lines=%d boxes=%d, want 4 and 3", tc.name, len(lines), len(boxes))
		}
		wantLines := []struct {
			left, right bool
			arrow       string
		}{{true, false, "right"}, {true, true, "both"}, {false, false, "left"},
			// drawn right to left: x1 is the right end, so arrow_left points right.
			{false, false, "right"}}
		for index, want := range wantLines {
			line := lines[index]
			right := line.FutureExtension != nil && line.FutureExtension.ToEdge
			if line.ExtendLeft != want.left || right != want.right || line.Arrow != want.arrow {
				t.Fatalf("%s: line %d extendLeft=%v right=%v arrow=%q, want %+v", tc.name, index, line.ExtendLeft, right, line.Arrow, want)
			}
			if *line.LineStyle != 0 {
				t.Fatalf("%s: line %d arrow style draws solid, got style %d", tc.name, index, *line.LineStyle)
			}
		}
		zone := boxes[0]
		if !zone.ExtendLeft || zone.FutureExtension == nil || !zone.FutureExtension.ToEdge {
			t.Fatalf("%s: extend.both box extendLeft=%v future=%+v", tc.name, zone.ExtendLeft, zone.FutureExtension)
		}
		wantZone := DrawingText{
			Text: "Zone", Color: namedColors["yellow"], Size: "large", HAlign: "left", VAlign: "top",
			Wrap: true, Font: "monospace", Bold: true,
		}
		if zone.BoxText == nil || *zone.BoxText != wantZone {
			t.Fatalf("%s: box text = %+v, want %+v", tc.name, zone.BoxText, wantZone)
		}
		wantAuto := DrawingText{Text: "Auto", Color: "#ffffff", Size: "auto", HAlign: "center", VAlign: "center"}
		if boxes[1].BoxText == nil || *boxes[1].BoxText != wantAuto {
			t.Fatalf("%s: default box text = %+v, want %+v", tc.name, boxes[1].BoxText, wantAuto)
		}
		// box.new without bgcolor fills color.blue (TradingView), not a palette colour.
		for _, line := range lines {
			if line.LastValueVisible == nil || *line.LastValueVisible {
				t.Fatalf("%s: line %s has a price-scale label; TradingView shows none", tc.name, line.Key)
			}
		}
		// line.new without width is 1 px on TradingView and in the VM (vector used 2).
		if lines[2].LineWidth == nil || *lines[2].LineWidth != 1 {
			t.Fatalf("%s: default line width %v, want 1", tc.name, lines[2].LineWidth)
		}
		if boxes[1].Color != namedColors["blue"] || boxes[2].Color != namedColors["blue"] || lines[2].Color != namedColors["blue"] {
			t.Fatalf("%s: default colours box %s/%s line %s, want color.blue", tc.name, boxes[1].Color, boxes[2].Color, lines[2].Color)
		}
		if boxes[2].BoxText != nil || boxes[2].ExtendLeft {
			t.Fatalf("%s: plain box has text %+v / extendLeft %v", tc.name, boxes[2].BoxText, boxes[2].ExtendLeft)
		}
	}
}

// The stateful VM runs box.* / line.* setters, getters, copy and delete in
// both the function form (box.set_right(b, x)) and the method form
// (b.set_right(x)).
func TestStatefulDrawingSettersGettersCopyAndDelete(t *testing.T) {
	candles := sampleCandles(30)
	source := `//@version=6
indicator("setters", overlay = true)
var a = array.new_float()
array.push(a, close)
var box b = box.new(0, 10, 1, 5)
var line l = line.new(0, 1, 1, 1)
if barstate.islast
    box.set_lefttop(b, bar_index - 8, 20)
    b.set_right(bar_index - 2)
    box.set_bottom(b, 12)
    b.set_bgcolor(color.green)
    box.set_border_color(b, color.red)
    b.set_border_width(3)
    box.set_border_style(b, line.style_dotted)
    b.set_extend(extend.left)
    box.set_text(b, "T " + str.tostring(box.get_top(b)) + " " + str.tostring(b.get_bottom()))
    b.set_text_color(color.black)
    box.set_text_size(b, size.small)
    b.set_text_halign(text.align_right)
    box.set_text_valign(b, text.align_bottom)
    line.set_xy1(l, bar_index - 6, 2)
    l.set_xy2(bar_index - 3, 8)
    line.set_color(l, color.orange)
    l.set_width(4)
    line.set_style(l, line.style_arrow_both)
    l.set_extend(extend.right)
    c = l.copy()
    line.set_y2(c, line.get_price(l, bar_index - 4))
    gone = line.new(bar_index - 5, 3, bar_index - 4, 3)
    line.delete(gone)
`
	lines, boxes := drawingSeriesOf(t, "stateful", source, candles)
	if len(boxes) != 1 || len(lines) != 2 {
		t.Fatalf("boxes=%d lines=%d, want 1 box and 2 lines (copy kept, deleted line gone)", len(boxes), len(lines))
	}
	last := len(candles) - 1
	box := boxes[0]
	if box.Data[0].Time != candles[last-8].Time || box.Data[0].Value != 20 || *box.BaseValue != 12 {
		t.Fatalf("box geometry = %+v base %v", box.Data, *box.BaseValue)
	}
	if box.Data[len(box.Data)-1].Time != candles[last-2].Time {
		t.Fatalf("box right = %d, want bar %d", box.Data[len(box.Data)-1].Time, last-2)
	}
	if box.Color != namedColors["green"] || box.Border == nil || *box.Border != (DrawingBorder{Color: namedColors["red"], Width: 3, Style: 1}) || !box.ExtendLeft {
		t.Fatalf("box style = color %s border %+v extendLeft %v", box.Color, box.Border, box.ExtendLeft)
	}
	wantText := DrawingText{Text: "T 20 12", Color: namedColors["black"], Size: "small", HAlign: "right", VAlign: "bottom"}
	if box.BoxText == nil || *box.BoxText != wantText {
		t.Fatalf("box text = %+v, want %+v", box.BoxText, wantText)
	}
	line := lines[0]
	if line.Data[0].Time != candles[last-6].Time || line.Data[0].Value != 2 || line.Color != namedColors["orange"] || *line.LineWidth != 4 || line.Arrow != "both" {
		t.Fatalf("line = %+v width %d arrow %q", line.Data, *line.LineWidth, line.Arrow)
	}
	if line.FutureExtension == nil || !line.FutureExtension.ToEdge {
		t.Fatalf("line extend.right lost: %+v", line.FutureExtension)
	}
	copied := lines[1]
	// get_price at bar_index - 4 on the line from (−6, 2) to (−3, 8): 2 + 6·2/3 = 6
	// (the copy keeps extend.right, so later points continue its slope).
	if got := copied.Data[1].Value; got != 6 || copied.Color != namedColors["orange"] {
		t.Fatalf("copy end value %v color %s, want 6 and the copied colour", got, copied.Color)
	}
}
