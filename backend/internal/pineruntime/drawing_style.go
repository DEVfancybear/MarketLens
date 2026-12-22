package pineruntime

import (
	"cmp"
	"strconv"
	"strings"
)

// DrawingText is box.new text as the chart draws it inside the box.
// Size is a Pine size name ("auto", "tiny", "small", "normal", "large",
// "huge") or a number; HAlign is "left"/"center"/"right", VAlign
// "top"/"center"/"bottom"; Font is "monospace" for font.family_monospace.
type DrawingText struct {
	Text   string `json:"text"`
	Color  string `json:"color"`
	Size   string `json:"size"`
	HAlign string `json:"halign"`
	VAlign string `json:"valign"`
	Wrap   bool   `json:"wrap,omitempty"`
	Font   string `json:"font,omitempty"`
	Bold   bool   `json:"bold,omitempty"`
	Italic bool   `json:"italic,omitempty"`
}

// boxTextDefaultColor is box.new's default text_color as TradingView draws it
// (measured 2026-12-10, dark theme: an omitted text_color renders #ffffff,
// the same palette entry as an explicit color.white; color.black stays black).
const boxTextDefaultColor = "#ffffff"

// pineEnumName strips quotes and the namespace from an enum argument:
// `text.align_left` and "text.align_left" both give "align_left".
func pineEnumName(expression string) string {
	value := strings.TrimSpace(expression)
	if unquoted, ok := unquote(value); ok {
		value = unquoted
	}
	if _, err := strconv.ParseFloat(value, 64); err == nil {
		return value
	}
	if dot := strings.LastIndex(value, "."); dot >= 0 {
		value = value[dot+1:]
	}
	return strings.ToLower(strings.TrimSpace(value))
}

// drawingArrow is the arrowhead end of a line.new style: "left" (at x1),
// "right" (at x2), "both" or "" for a plain style.
func drawingArrow(style string) string {
	switch pineEnumName(style) {
	case "style_arrow_left":
		return "left"
	case "style_arrow_right":
		return "right"
	case "style_arrow_both":
		return "both"
	default:
		return ""
	}
}

// drawingExtendLeft reports extend.left or extend.both.
func drawingExtendLeft(extend string) bool {
	name := pineEnumName(extend)
	return name == "left" || name == "both"
}

// drawingExtendRight reports extend.right or extend.both.
func drawingExtendRight(extend string) bool {
	name := pineEnumName(extend)
	return name == "right" || name == "both"
}

// boxDrawingText builds box.new text from its arguments; empty text gives nil.
// size, halign, valign, wrap, font and formatting are Pine enum expressions or
// their string values; empty ones take Pine's defaults (size.auto, centred, no
// wrap, default font, no formatting).
func boxDrawingText(text, color, size, halign, valign, wrap, font, formatting string) *DrawingText {
	if text == "" {
		return nil
	}
	if color == "" {
		color = boxTextDefaultColor
	}
	out := &DrawingText{
		Text: text, Color: color, Size: pineTextSize(size, "auto"), Wrap: pineEnumName(wrap) == "wrap_auto",
		HAlign: cmp.Or(pineAlign(halign, "left", "right"), "center"), VAlign: cmp.Or(pineAlign(valign, "top", "bottom"), "center"),
	}
	out.Font, out.Bold, out.Italic = pineTextFormat(font, formatting)
	return out
}

// orientedArrow keeps an arrowhead on its Pine end once a line's points are
// sorted by time: arrow_left belongs to (x1, y1), the right end when x1 > x2.
func orientedArrow(arrow string, points []LinePoint) string {
	if len(points) == 2 && points[0].Time > points[1].Time {
		switch arrow {
		case "left":
			return "right"
		case "right":
			return "left"
		}
	}
	return arrow
}
