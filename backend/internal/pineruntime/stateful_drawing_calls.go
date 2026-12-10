package pineruntime

import (
	"math"
	"strings"
)

// drawingObjectFunction splits a box.* / line.* function name (other than
// box.new / line.new, which construct) into its object kind and member.
func drawingObjectFunction(name string) (statefulObjectKind, string, bool) {
	switch {
	case strings.HasPrefix(name, "box."):
		return statefulBoxObject, strings.TrimPrefix(name, "box."), true
	case strings.HasPrefix(name, "line."):
		return statefulLineObject, strings.TrimPrefix(name, "line."), true
	default:
		return "", "", false
	}
}

// isPineTextEnum reports a text.* / font.* enum constant (text.align_left,
// text.wrap_auto, text.format_bold, font.family_monospace).
func isPineTextEnum(namespace, member string) bool {
	switch namespace {
	case "text":
		return strings.HasPrefix(member, "align_") || strings.HasPrefix(member, "wrap_") || strings.HasPrefix(member, "format_")
	case "font":
		return strings.HasPrefix(member, "family_")
	default:
		return false
	}
}

// drawingObjectCall runs a box/line getter, setter, copy or delete on object.
// offset is 1 for the function form (box.set_right(id, x): id is the first
// argument) and 0 for the method form (id.set_right(x)). object is nil when
// the id is na or of another kind: getters then return na and setters do
// nothing, as in Pine. handled is false for members this VM does not know.
func (vm *statefulVM) drawingObjectCall(
	object *statefulObject,
	kind statefulObjectKind,
	member string,
	call *statefulCallExpr,
	scope *statefulScope,
	offset int,
) (statefulValue, bool, error) {
	if object != nil && object.deleted && member != "delete" {
		object = nil
	}
	number := func(name string, index int) (float64, error) {
		return vm.numberArgument(call, scope, name, index+offset)
	}
	setNumber := func(target *float64, name string, index int) (statefulValue, bool, error) {
		value, err := number(name, index)
		if err != nil {
			return statefulNA(), true, err
		}
		if object != nil {
			*target = value
		}
		return statefulNA(), true, nil
	}
	setText := func(target *string, name string, index int) (statefulValue, bool, error) {
		if object != nil {
			*target = vm.textArgument(call, scope, name, index+offset, "")
		}
		return statefulNA(), true, nil
	}
	setColor := func(target *string, name string, index int) (statefulValue, bool, error) {
		if object != nil {
			*target = vm.colorArgument(call, scope, name, index+offset, *target)
		}
		return statefulNA(), true, nil
	}
	setPair := func(x, y *float64, xName, yName string) (statefulValue, bool, error) {
		xValue, err := number(xName, 0)
		if err != nil {
			return statefulNA(), true, err
		}
		yValue, err := number(yName, 1)
		if err != nil {
			return statefulNA(), true, err
		}
		if object != nil {
			*x, *y = xValue, yValue
		}
		return statefulNA(), true, nil
	}
	get := func(value func(*statefulObject) float64) (statefulValue, bool, error) {
		if object == nil {
			return statefulNA(), true, nil
		}
		return statefulNumber(value(object)), true, nil
	}

	switch member {
	case "delete":
		if object != nil {
			object.deleted = true
		}
		return statefulNA(), true, nil
	case "copy":
		if object == nil {
			return statefulNA(), true, nil
		}
		clone := *object
		vm.nextObjectID++
		clone.id = vm.nextObjectID
		clone.createdBar = vm.bar
		limit := vm.program.maxLines
		if kind == statefulBoxObject {
			limit = vm.program.maxBoxes
		}
		vm.retainObject(&clone, limit)
		return statefulValue{kind: statefulValueObject, object: &clone}, true, nil
	}
	if object == nil && strings.HasPrefix(member, "set_") {
		return statefulNA(), true, nil
	}

	if kind == statefulBoxObject {
		var target *statefulObject = object
		if target == nil {
			target = &statefulObject{}
		}
		switch member {
		case "get_left":
			return get(func(o *statefulObject) float64 { return o.x1 })
		case "get_top":
			return get(func(o *statefulObject) float64 { return o.y1 })
		case "get_right":
			return get(func(o *statefulObject) float64 { return o.x2 })
		case "get_bottom":
			return get(func(o *statefulObject) float64 { return o.y2 })
		case "set_left":
			return setNumber(&target.x1, "left", 0)
		case "set_top":
			return setNumber(&target.y1, "top", 0)
		case "set_right":
			return setNumber(&target.x2, "right", 0)
		case "set_bottom":
			return setNumber(&target.y2, "bottom", 0)
		case "set_lefttop":
			return setPair(&target.x1, &target.y1, "left", "top")
		case "set_rightbottom":
			return setPair(&target.x2, &target.y2, "right", "bottom")
		case "set_xloc":
			value, handled, err := setPair(&target.x1, &target.x2, "left", "right")
			target.xloc = vm.textArgument(call, scope, "xloc", 2+offset, target.xloc)
			return value, handled, err
		case "set_bgcolor":
			return setColor(&target.background, "color", 0)
		case "set_border_color":
			return setColor(&target.color, "color", 0)
		case "set_border_width":
			width, err := number("width", 0)
			if err == nil && statefulUsable(width) {
				target.width = int(math.Max(1, math.Round(width)))
			}
			return statefulNA(), true, err
		case "set_border_style":
			return setText(&target.style, "style", 0)
		case "set_extend":
			return setText(&target.extend, "extend", 0)
		case "set_text":
			return setText(&target.text, "text", 0)
		case "set_text_color":
			return setColor(&target.textColor, "text_color", 0)
		case "set_text_size":
			return setText(&target.textSize, "text_size", 0)
		case "set_text_halign":
			return setText(&target.textHalign, "text_halign", 0)
		case "set_text_valign":
			return setText(&target.textValign, "text_valign", 0)
		case "set_text_wrap":
			return setText(&target.textWrap, "text_wrap", 0)
		case "set_text_font_family":
			return setText(&target.textFont, "text_font_family", 0)
		case "set_text_formatting":
			return setText(&target.textFormatting, "text_formatting", 0)
		}
		return statefulNA(), false, nil
	}

	var target *statefulObject = object
	if target == nil {
		target = &statefulObject{}
	}
	switch member {
	case "get_x1":
		return get(func(o *statefulObject) float64 { return o.x1 })
	case "get_y1":
		return get(func(o *statefulObject) float64 { return o.y1 })
	case "get_x2":
		return get(func(o *statefulObject) float64 { return o.x2 })
	case "get_y2":
		return get(func(o *statefulObject) float64 { return o.y2 })
	case "get_price":
		x, err := number("x", 0)
		if err != nil || object == nil {
			return statefulNA(), true, err
		}
		return statefulNumber(linePriceAt(object, x)), true, nil
	case "set_x1":
		return setNumber(&target.x1, "x", 0)
	case "set_y1":
		return setNumber(&target.y1, "y", 0)
	case "set_x2":
		return setNumber(&target.x2, "x", 0)
	case "set_y2":
		return setNumber(&target.y2, "y", 0)
	case "set_xy1":
		return setPair(&target.x1, &target.y1, "x", "y")
	case "set_xy2":
		return setPair(&target.x2, &target.y2, "x", "y")
	case "set_xloc":
		value, handled, err := setPair(&target.x1, &target.x2, "x1", "x2")
		target.xloc = vm.textArgument(call, scope, "xloc", 2+offset, target.xloc)
		return value, handled, err
	case "set_color":
		return setColor(&target.color, "color", 0)
	case "set_width":
		width, err := number("width", 0)
		if err == nil && statefulUsable(width) {
			target.width = int(math.Max(1, math.Round(width)))
		}
		return statefulNA(), true, err
	case "set_style":
		return setText(&target.style, "style", 0)
	case "set_extend":
		return setText(&target.extend, "extend", 0)
	}
	return statefulNA(), false, nil
}

// linePriceAt is line.get_price: the line's price at bar x, on the straight
// line through its two points (Pine documents it for xloc.bar_index lines).
func linePriceAt(line *statefulObject, x float64) float64 {
	if !statefulUsable(x) || !statefulUsable(line.y1) || !statefulUsable(line.y2) {
		return math.NaN()
	}
	if line.x2 == line.x1 {
		return line.y1
	}
	return line.y1 + (line.y2-line.y1)*(x-line.x1)/(line.x2-line.x1)
}
