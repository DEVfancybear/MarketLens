package pineruntime

import (
	"cmp"
	"slices"
	"strconv"
	"strings"
)

// Tables and labels as the chart draws them. Both engines describe a drawing
// with a statefulObject; what is written here turns it into the chart's
// contract, where a default is left out.

// IndicatorTable is a table.new() with its cells. It stands at a place of the
// pane, not at a bar.
type IndicatorTable struct {
	Key string `json:"key"`
	// Position is "top_left", "middle_center", "bottom_right", ...
	Position string `json:"position"`
	// Columns and Rows are the size the script asked for. A column or row that
	// has cells keeps a little room for those it leaves undefined.
	Columns         int    `json:"columns"`
	Rows            int    `json:"rows"`
	BackgroundColor string `json:"backgroundColor,omitempty"`
	// The frame goes around the table, borders between its cells.
	FrameColor   string `json:"frameColor,omitempty"`
	FrameWidth   int    `json:"frameWidth,omitempty"`
	BorderColor  string `json:"borderColor,omitempty"`
	BorderWidth  int    `json:"borderWidth,omitempty"`
	ForceOverlay bool   `json:"forceOverlay,omitempty"`
	// Cells are the defined ones, row by row. A cell inside a merged area other
	// than its first is left out.
	Cells []IndicatorTableCell `json:"cells"`
}

type IndicatorTableCell struct {
	Column int `json:"column"`
	Row    int `json:"row"`
	// ColumnSpan and RowSpan are set on a merged cell.
	ColumnSpan int    `json:"columnSpan,omitempty"`
	RowSpan    int    `json:"rowSpan,omitempty"`
	Text       string `json:"text,omitempty"`
	// Width and Height are percent of the pane. Without them the text decides.
	Width           float64 `json:"width,omitempty"`
	Height          float64 `json:"height,omitempty"`
	BackgroundColor string  `json:"backgroundColor,omitempty"`
	Color           string  `json:"color,omitempty"`
	Tooltip         string  `json:"tooltip,omitempty"`
	TextLook
	VAlign string `json:"valign,omitempty"`
}

// TextLook is how the text of a label or a table cell looks. The zero value is
// Pine's default: size.normal, centred, the default font, not formatted.
type TextLook struct {
	// Size is "auto", "tiny", "small", "large", "huge" or a number of pixels.
	Size string `json:"size,omitempty"`
	// Align is "left" or "right".
	Align string `json:"align,omitempty"`
	// Font is "monospace" for font.family_monospace.
	Font   string `json:"font,omitempty"`
	Bold   bool   `json:"bold,omitempty"`
	Italic bool   `json:"italic,omitempty"`
}

func newTextLook(size, align, font, formatting string) TextLook {
	look := TextLook{Size: pineTextSize(size, "normal"), Align: pineAlign(align, "left", "right")}
	if look.Size == "normal" {
		look.Size = ""
	}
	look.Font, look.Bold, look.Italic = pineTextFormat(font, formatting)
	return look
}

// pineTextSize is a size argument: the name of a size.* constant, or the number
// of pixels as text (0 is size.auto).
func pineTextSize(size, fallback string) string {
	name := pineEnumName(size)
	if number, err := strconv.ParseFloat(name, 64); err == nil {
		if number > 0 {
			return strconv.FormatFloat(number, 'f', -1, 64)
		}
		return "auto"
	}
	switch name {
	case "auto", "tiny", "small", "normal", "large", "huge":
		return name
	}
	return fallback
}

// pineAlign is a text.align_* argument as one of the two ends, "" for centre.
func pineAlign(align, first, last string) string {
	switch strings.TrimPrefix(pineEnumName(align), "align_") {
	case first:
		return first
	case last:
		return last
	}
	return ""
}

func pineTextFormat(font, formatting string) (family string, bold, italic bool) {
	if pineEnumName(font) == "family_monospace" {
		family = "monospace"
	}
	formatting = strings.ToLower(formatting)
	return family, strings.Contains(formatting, "format_bold"), strings.Contains(formatting, "format_italic")
}

// shownColor is a colour that can be seen, or "".
func shownColor(color string) string {
	if rgba, ok := parsePineRGBA(color); ok && rgba[3] >= 100 {
		return ""
	}
	return color
}

// isShown reports a label with something to see: a text, or a shape.
func (label IndicatorOverlayLabel) isShown() bool {
	if label.Text != "" && shownColor(label.Color) != "" {
		return true
	}
	name := pineEnumName(label.Style)
	return shownColor(label.BackgroundColor) != "" && (label.Text != "" || name != "style_none" && name != "style_text_outline")
}

// addTable puts a table on the chart. A place shows the last table a script
// made for it.
func (result *IndicatorResult) addTable(object *statefulObject) {
	table, ok := tableOutput(object)
	if !ok {
		return
	}
	for index := range result.Tables {
		if result.Tables[index].Key == table.Key {
			result.Tables = slices.Delete(result.Tables, index, index+1)
			break
		}
	}
	result.Tables = append(result.Tables, table)
}

func tableOutput(object *statefulObject) (IndicatorTable, bool) {
	if len(object.cells) == 0 {
		return IndicatorTable{}, false
	}
	position := pineEnumName(object.position)
	table := IndicatorTable{
		// One per place, so that the key stays when a script makes its table anew.
		Key:             "table:" + position,
		Position:        position,
		Columns:         max(0, int(object.x1)),
		Rows:            max(0, int(object.y1)),
		BackgroundColor: shownColor(object.background),
		ForceOverlay:    object.forceOverlay,
		Cells:           make([]IndicatorTableCell, 0, len(object.cells)),
	}
	if object.forceOverlay {
		table.Key += ":overlay"
	}
	if table.FrameColor = shownColor(object.frameColor); table.FrameColor != "" {
		table.FrameWidth = object.frameWidth
	}
	// A border takes its room also when it cannot be seen.
	table.BorderColor, table.BorderWidth = shownColor(object.color), object.width
	for at, cell := range object.cells {
		output := IndicatorTableCell{
			Column: at.column, Row: at.row, Text: cell.text, Color: cell.textColor, Tooltip: cell.tooltip,
			BackgroundColor: shownColor(cell.background),
			TextLook:        newTextLook(cell.textSize, cell.textHalign, cell.textFont, cell.textFormatting),
			VAlign:          pineAlign(cell.textValign, "top", "bottom"),
		}
		if cell.x1 > 0 {
			output.Width = cell.x1
		}
		if cell.y1 > 0 {
			output.Height = cell.y1
		}
		covered := false
		for _, merge := range object.merges {
			if !at.within(merge[0], merge[1]) {
				continue
			}
			if covered = at != merge[0]; covered {
				break
			}
			output.ColumnSpan, output.RowSpan = merge[1].column-at.column+1, merge[1].row-at.row+1
		}
		if !covered {
			table.Cells = append(table.Cells, output)
		}
	}
	slices.SortFunc(table.Cells, func(a, b IndicatorTableCell) int {
		return cmp.Or(cmp.Compare(a.Row, b.Row), cmp.Compare(a.Column, b.Column))
	})
	return table, true
}
