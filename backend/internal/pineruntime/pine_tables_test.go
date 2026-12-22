package pineruntime

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"testing"
)

func tableText(table IndicatorTable, column, row int) string {
	for _, cell := range table.Cells {
		if cell.Column == column && cell.Row == row {
			return cell.Text
		}
	}
	return ""
}

func TestTableCellsAreChangedAndCleared(t *testing.T) {
	result := compilePine(t, `
var info = table.new(position.top_right, 2, 3)
if barstate.islast
    info.cell(0, 0, "Title")
    info.cell(0, 1, "Close", text_color = color.gray)
    info.cell(1, 1, str.tostring(close))
    table.cell_set_text(info, 1, 1, "changed")
    table.cell_set_text_color(info, 1, 1, color.red)
    info.cell(0, 2, "gone")
    info.clear(0, 2, 1, 2)`, sampleIntradayCandles(1))
	if len(result.Tables) != 1 || len(result.Tables[0].Cells) != 3 {
		t.Fatalf("tables = %+v", result.Tables)
	}
	if cell := result.Tables[0].Cells[2]; cell.Column != 1 || cell.Row != 1 || cell.Text != "changed" || cell.Color != namedColors["color.red"] {
		t.Errorf("cell = %+v", cell)
	}
}

func TestTablesKeepTheirLook(t *testing.T) {
	result := compilePine(t, `
if barstate.islast
    first = table.new(position.top_left, 3, 3, bgcolor = color.new(color.black, 20), frame_color = color.gray, frame_width = 2, border_color = color.red, border_width = 1)
    first.cell(0, 0, "wide", text_halign = text.align_left, text_valign = text.align_bottom, text_size = size.large, bgcolor = color.navy, tooltip = "tip")
    first.cell(1, 0, "covered")
    first.cell(2, 0, "far", width = 12, height = 7.5, text_font_family = font.family_monospace, text_formatting = text.format_italic)
    first.cell(0, 2, "", text_size = 18)
    first.merge_cells(0, 0, 1, 1)
    first.merge_cells(0, 0, 1, 1)
    second = table.new(position.bottom_center, 1, 1, frame_color = na, frame_width = 4, force_overlay = true)
    second.cell(0, 0, "second")
    third = table.new(position.top_left, 1, 1)`, sampleIntradayCandles(1))
	if len(result.Tables) != 2 {
		t.Fatalf("tables = %+v", result.Tables)
	}
	raw, err := json.Marshal(result.Tables)
	if err != nil {
		t.Fatal(err)
	}
	want := `[{"key":"table:top_left","position":"top_left","columns":3,"rows":3,"backgroundColor":"` + result.Tables[0].BackgroundColor + `","frameColor":"` + namedColors["color.gray"] + `","frameWidth":2,"borderColor":"` + namedColors["color.red"] + `","borderWidth":1,"cells":[` +
		`{"column":0,"row":0,"columnSpan":2,"rowSpan":2,"text":"wide","backgroundColor":"` + namedColors["color.navy"] + `","color":"` + namedColors["color.black"] + `","tooltip":"tip","size":"large","align":"left","valign":"bottom"},` +
		`{"column":2,"row":0,"text":"far","width":12,"height":7.5,"color":"` + namedColors["color.black"] + `","font":"monospace","italic":true},` +
		`{"column":0,"row":2,"color":"` + namedColors["color.black"] + `","size":"18"}]},` +
		`{"key":"table:bottom_center:overlay","position":"bottom_center","columns":1,"rows":1,"forceOverlay":true,"cells":[{"column":0,"row":0,"text":"second","color":"` + namedColors["color.black"] + `"}]}]`
	if string(raw) != want {
		t.Errorf("tables =\n%s\nwant\n%s", raw, want)
	}
}

// A place shows the last table a script made for it, whichever engine runs it.
func TestTheLastTableOfAPlaceIsShown(t *testing.T) {
	candles := sampleIntradayCandles(1)
	for name, body := range map[string]string{
		"on every bar": "info = table.new(position.middle_right, 1, 1)\ntable.cell(info, 0, 0, str.tostring(bar_index))",
		"two":          "if barstate.islast\n    one = table.new(position.middle_right, 1, 1)\n    one.cell(0, 0, \"one\")\n    two = table.new(position.middle_right, 1, 1)\n    two.cell(0, 0, str.tostring(bar_index))",
		"moved":        "var info = table.new(position.top_left, 1, 1)\ninfo.set_position(position.middle_right)\ninfo.cell(0, 0, str.tostring(bar_index))",
	} {
		result := compilePine(t, body, candles)
		if len(result.Tables) != 1 || result.Tables[0].Key != "table:middle_right" || tableText(result.Tables[0], 0, 0) != "95" {
			t.Errorf("%s: tables = %+v", name, result.Tables)
		}
	}
}

func TestLabelsKeepTheirLook(t *testing.T) {
	candles := sampleIntradayCandles(1)
	last := candles[len(candles)-1]
	result := compilePine(t, `
if barstate.islast
    label.new(bar_index, 1, "plain")
    label.new(bar_index, 1, "above", yloc = yloc.abovebar, size = size.tiny, textalign = text.align_right)
    below = label.new(bar_index, 1, "below", yloc = yloc.belowbar, size = 24)
    below.set_size(size.auto)
    below.set_text_formatting(text.format_bold)
    label.new(bar_index, 1, style = label.style_triangleup, force_overlay = true)
    label.new(bar_index, 1, "no colours", color = na, textcolor = na)
    label.new(bar_index, 1, style = label.style_none)`, candles)
	raw, err := json.Marshal(result.Labels)
	if err != nil {
		t.Fatal(err)
	}
	if len(result.Labels) != 4 {
		t.Fatalf("labels = %s", raw)
	}
	plain, above, below, shape := result.Labels[0], result.Labels[1], result.Labels[2], result.Labels[3]
	if (plain.TextLook != TextLook{}) || plain.Yloc != "" || plain.ForceOverlay {
		t.Errorf("plain = %+v", plain)
	}
	if (above.TextLook != TextLook{Size: "tiny", Align: "right"}) || above.Yloc != "abovebar" || above.Price != last.High {
		t.Errorf("above = %+v", above)
	}
	if (below.TextLook != TextLook{Size: "auto", Bold: true}) || below.Yloc != "belowbar" || below.Price != last.Low {
		t.Errorf("below = %+v", below)
	}
	if shape.Text != "" || shape.Style != "label.style_triangleup" || !shape.ForceOverlay {
		t.Errorf("shape = %+v", shape)
	}
	if strings.Count(string(raw), `"size"`) != 2 {
		t.Errorf("defaults are sent: %s", raw)
	}
}

// The shapes of plotshape(), plotchar() and plotarrow() are labels without a box.
func TestMarksStandWhereLocationSays(t *testing.T) {
	candles := sampleIntradayCandles(1)
	last := candles[len(candles)-1]
	result := compilePine(t, `
plotshape(barstate.islast, location = location.abovebar, style = shape.triangledown)
plotshape(barstate.islast, location = location.belowbar, style = shape.triangleup, text = "Buy", textcolor = color.red)
plotshape(barstate.islast, location = location.top, style = shape.circle)
plotchar(barstate.islast, char = "x", location = location.bottom)
plotshape(barstate.islast ? close : na, location = location.absolute, style = shape.cross, force_overlay = true)`, candles)
	type place struct {
		yloc  string
		price float64
	}
	want := []place{{"abovebar", last.High}, {"belowbar", last.Low}, {"top", last.High}, {"bottom", last.Low}, {"", last.Close}}
	var got []place
	for _, label := range result.Labels {
		if !label.Mark {
			t.Errorf("not a mark: %+v", label)
		}
		got = append(got, place{label.Yloc, label.Price})
	}
	if !slices.Equal(got, want) {
		t.Errorf("marks = %+v, want %+v", got, want)
	}
	if len(result.Labels) == 5 && !result.Labels[4].ForceOverlay {
		t.Error("force_overlay of a mark is lost")
	}
}

func TestGradientFillKeepsBothColours(t *testing.T) {
	candles := sampleIntradayCandles(1)
	last := len(candles) - 1
	result := compilePine(t, `
top = plot(high, force_overlay = true)
bottom = plot(bar_index == 40 ? na : low)
fill(top, bottom, high + 1, bar_index == 60 ? na : low - 1, color.new(color.red, 10), bar_index == 50 ? na : bar_index % 2 == 0 ? color.lime : color.aqua, "Sky")`, candles)
	series := result.Series
	if len(series) != 6 || series[0].Band == nil || series[1].Type != "gradient" || series[2].Band == nil || series[3].Type != "gradient" {
		t.Fatalf("series = %+v", series)
	}
	band, gradient := series[2], series[3]
	if len(band.Data) != last-40 || len(gradient.Data) != len(band.Data) {
		t.Fatalf("%d and %d points", len(band.Data), len(gradient.Data))
	}
	red := withTransparency(namedColors["color.red"], 10)
	for index, point := range band.Data {
		bar, other := 41+index, gradient.Data[index]
		wantTop, wantBottom, wantColor, wantOther := candles[bar].High+1, candles[bar].Low-1, red, namedColors["color.lime"]
		if bar%2 == 1 {
			wantOther = namedColors["color.aqua"]
		}
		if bar == 50 {
			wantOther = transparentFillColor
		}
		if bar == 60 {
			wantTop, wantBottom, wantColor, wantOther = point.Value, *point.Base, transparentFillColor, transparentFillColor
		}
		if point.Time != candles[bar].Time || other.Time != point.Time || other.Value != wantTop || *other.Base != wantBottom || *point.Color != wantColor || *other.Color != wantOther {
			t.Fatalf("bar %d: %+v %s, %+v %g %s", bar, point, *point.Color, other, *other.Base, *other.Color)
		}
	}
	for _, item := range series[:5] {
		if !item.ForceOverlay {
			t.Errorf("%s is not on the price chart like its first plot", item.Key)
		}
	}
	if gradient.Color != *gradient.Data[0].Color || *gradient.PaneVisible || *gradient.Autoscale || *gradient.StatusLineVisible {
		t.Errorf("gradient = %+v", gradient)
	}
}

func TestForceOverlay(t *testing.T) {
	candles := sampleIntradayCandles(1)
	body := `
upper = plot(close, "on", force_overlay = true)
plot(close, "off", force_overlay = false)
plot(close, "none")
bgcolor(color.red, force_overlay = true)
plotcandle(open, high, low, close, force_overlay = true)
plotbar(open, high, low, close, force_overlay = true)
plotshape(barstate.islast, force_overlay = true)
plotchar(barstate.islast, force_overlay = true)
plotarrow(barstate.islast ? 1 : 0, force_overlay = true)
if barstate.islast
    a = line.new(1, 1, 2, 2, force_overlay = true)
    b = line.new(1, 2, 2, 3, force_overlay = true)
    c = line.new(1, 2, 2, 3)
    linefill.new(a, b, color.red)
    linefill.new(a, c, color.red)
    box.new(1, 2, 2, 1, force_overlay = true)
    polyline.new(array.from(chart.point.from_index(1, 1), chart.point.from_index(2, 2)), force_overlay = true)`
	result := compilePine(t, body, candles)
	forced, other := []string{}, []string{}
	for _, series := range result.Series {
		name := strings.Trim(series.Drawing+" "+series.Type+" "+series.Part, " ")
		if series.ForceOverlay {
			forced = append(forced, name)
		} else {
			other = append(other, name)
		}
	}
	slices.Sort(forced)
	if got := strings.Join(forced, ", "); got != "background, bars close, bars high, bars low, bars open, baselineFill, box baselineFill, candles close, candles high, candles low, candles open, line, line line, line line, line line" {
		t.Errorf("on the price chart: %s", got)
	}
	if got := strings.Join(other, ", "); got != "line line, line, line" {
		t.Errorf("in the pane: %s", got)
	}
	if len(result.Labels) != 3 {
		t.Fatalf("labels = %+v", result.Labels)
	}
	for _, label := range result.Labels {
		if !label.ForceOverlay || (label.TextLook != TextLook{}) {
			t.Errorf("mark = %+v", label)
		}
	}
	// The vector evaluator draws plots of its own.
	vector := compilePine(t, "plot(close, \"on\", force_overlay = true)\nplot(close, \"off\")", candles)
	if !vector.Series[0].ForceOverlay || vector.Series[1].ForceOverlay {
		t.Errorf("vector plots = %v %v", vector.Series[0].ForceOverlay, vector.Series[1].ForceOverlay)
	}
}

func TestGradientFillHasNoSingleColourToChange(t *testing.T) {
	styles := ExtractStyles("//@version=6\nindicator(\"Fills\")\na = plot(close)\nb = plot(open)\n" +
		"fill(a, b, high, low, color.red, color.blue, \"Sky\")\nfill(a, b, top_value = high, bottom_value = low, top_color = color.red, bottom_color = color.blue)\n" +
		"fill(a, b, color.lime, \"Plain\", true, 100, true)\n")
	got := []string{}
	for _, style := range styles {
		if style.Target == "fill" {
			got = append(got, fmt.Sprintf("%s %v %s", style.Title, style.SupportsColor, style.DefaultColor))
		}
	}
	red, lime := namedColors["color.red"], namedColors["color.lime"]
	if want := []string{"Sky false " + red, "Fill 2 false " + red, "Plain true " + lime}; !slices.Equal(got, want) {
		t.Errorf("styles = %q, want %q", got, want)
	}
}
