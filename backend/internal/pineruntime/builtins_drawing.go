package pineruntime

import (
	"fmt"
	"math"
	"slices"
	"strings"
)

// box.*, line.*, label.*, linefill.*, polyline.*, table.* and chart.point.*.
// What an argument sets on a drawing is declared once per kind; constructors
// and setters are lists of those names.

// chartPointType is Pine's chart.point, a type like any the script declares.
var chartPointType = &statefulType{name: "chart.point", fields: []statefulField{
	{name: "time", typeName: "int"}, {name: "index", typeName: "int"}, {name: "price", typeName: "float"},
}}

func chartPoint(at, index, price float64) statefulValue {
	return statefulValue{kind: statefulValueRecord, ref: &statefulRecord{typeDef: chartPointType, values: []statefulValue{
		statefulNumberOrNA(at), statefulNumberOrNA(index), statefulNumberOrNA(price),
	}}}
}

// pointX is a point's place on the axis its drawing uses.
func pointX(point *statefulRecord, xloc string) float64 {
	if xloc == "xloc.bar_time" {
		return statefulNumeric(point.values[0])
	}
	return statefulNumeric(point.values[1])
}

// drawingField puts an argument of a call into a property of the drawing.
type drawingField func(args pineArguments, index int, object *statefulObject)

func numberField(property func(*statefulObject) *float64) drawingField {
	return func(args pineArguments, index int, object *statefulObject) { *property(object) = args.number(index) }
}

// nameField is one of Pine's constants, such as a style. na changes nothing.
func nameField(property func(*statefulObject) *string) drawingField {
	return func(args pineArguments, index int, object *statefulObject) {
		*property(object) = args.text(index, *property(object))
	}
}

// contentField is a text to show, where na and "" show nothing.
func contentField(property func(*statefulObject) *string) drawingField {
	return func(args pineArguments, index int, object *statefulObject) { *property(object) = args.text(index, "") }
}

func colorField(property func(*statefulObject) *string) drawingField {
	return func(args pineArguments, index int, object *statefulObject) {
		*property(object) = args.color(index, *property(object))
	}
}

func flagField(property func(*statefulObject) *bool) drawingField {
	return func(args pineArguments, index int, object *statefulObject) {
		*property(object) = args.flag(index, *property(object))
	}
}

func pointField(x, y func(*statefulObject) *float64) drawingField {
	return func(args pineArguments, index int, object *statefulObject) {
		*x(object), *y(object) = math.NaN(), math.NaN()
		if point := args.record(index, chartPointType); point != nil {
			*x(object), *y(object) = pointX(point, object.xloc), statefulNumeric(point.values[2])
		}
	}
}

func lineField(property func(*statefulObject) **statefulObject) drawingField {
	return func(args pineArguments, index int, object *statefulObject) {
		*property(object) = args.drawing(index, statefulLineObject)
	}
}

func objectX1(o *statefulObject) *float64            { return &o.x1 }
func objectY1(o *statefulObject) *float64            { return &o.y1 }
func objectX2(o *statefulObject) *float64            { return &o.x2 }
func objectY2(o *statefulObject) *float64            { return &o.y2 }
func objectXloc(o *statefulObject) *string           { return &o.xloc }
func objectYloc(o *statefulObject) *string           { return &o.yloc }
func objectExtend(o *statefulObject) *string         { return &o.extend }
func objectColor(o *statefulObject) *string          { return &o.color }
func objectBackground(o *statefulObject) *string     { return &o.background }
func objectStyleOf(o *statefulObject) *string        { return &o.style }
func objectText(o *statefulObject) *string           { return &o.text }
func objectTooltip(o *statefulObject) *string        { return &o.tooltip }
func objectPosition(o *statefulObject) *string       { return &o.position }
func objectTextSize(o *statefulObject) *string       { return &o.textSize }
func objectTextColor(o *statefulObject) *string      { return &o.textColor }
func objectTextHalign(o *statefulObject) *string     { return &o.textHalign }
func objectTextValign(o *statefulObject) *string     { return &o.textValign }
func objectTextWrap(o *statefulObject) *string       { return &o.textWrap }
func objectTextFont(o *statefulObject) *string       { return &o.textFont }
func objectFormatting(o *statefulObject) *string     { return &o.textFormatting }
func objectLine1(o *statefulObject) **statefulObject { return &o.line1 }
func objectLine2(o *statefulObject) **statefulObject { return &o.line2 }
func objectForceOverlay(o *statefulObject) *bool     { return &o.forceOverlay }

func widthField(args pineArguments, index int, object *statefulObject) {
	object.width = max(1, args.integer(index, object.width))
}

// frameWidthField is a border that may be absent.
func frameWidthField(property func(*statefulObject) *int) drawingField {
	return func(args pineArguments, index int, object *statefulObject) {
		*property(object) = max(0, args.integer(index, *property(object)))
	}
}

func pointsField(args pineArguments, index int, object *statefulObject) {
	object.points = nil
	for _, value := range args.array(index).values {
		if record := value.record(); record != nil && record.typeDef == chartPointType {
			object.points = append(object.points, record)
		}
	}
}


// drawingKind is a type of drawing: what a new one looks like, the properties
// its arguments set and how many of them a script may keep.
type drawingKind struct {
	name     statefulObjectKind
	defaults statefulObject
	fields   map[string]drawingField
	limit    func(program *statefulProgram) int
}

// id is what Pine calls the drawing in the kind's functions.
func (kind *drawingKind) id() string {
	if kind.name == statefulTableObject {
		return "table_id"
	}
	return "id"
}

var (
	boxKind = &drawingKind{
		name: statefulBoxObject,
		defaults: statefulObject{
			xloc: "xloc.bar_index", extend: "extend.none", background: defaultColors[0],
			// Outline: Pine defaults color.blue, width 1, solid; na draws none.
			color: namedColors["blue"], width: 1, style: "line.style_solid",
			textSize: "size.auto", textColor: boxTextDefaultColor, textHalign: "text.align_center",
			textValign: "text.align_center", textWrap: "text.wrap_none", textFont: "font.family_default",
		},
		fields: map[string]drawingField{
			"left": numberField(objectX1), "top": numberField(objectY1), "right": numberField(objectX2), "bottom": numberField(objectY2),
			"top_left": pointField(objectX1, objectY1), "bottom_right": pointField(objectX2, objectY2),
			"border_color": colorField(objectColor), "border_width": widthField, "border_style": nameField(objectStyleOf),
			"extend": nameField(objectExtend), "xloc": nameField(objectXloc), "bgcolor": colorField(objectBackground),
			"text": contentField(objectText), "text_size": nameField(objectTextSize), "text_color": colorField(objectTextColor),
			"text_halign": nameField(objectTextHalign), "text_valign": nameField(objectTextValign), "text_wrap": nameField(objectTextWrap),
			"text_font_family": nameField(objectTextFont), "text_formatting": nameField(objectFormatting), "force_overlay": flagField(objectForceOverlay),
		},
		limit: func(program *statefulProgram) int { return program.maxBoxes },
	}
	lineKind = &drawingKind{
		name: statefulLineObject,
		defaults: statefulObject{
			xloc: "xloc.bar_index", extend: "extend.none", color: defaultColors[0], width: 1, style: "line.style_solid",
		},
		fields: map[string]drawingField{
			"x1": numberField(objectX1), "y1": numberField(objectY1), "x2": numberField(objectX2), "y2": numberField(objectY2),
			"first_point": pointField(objectX1, objectY1), "second_point": pointField(objectX2, objectY2),
			"xloc": nameField(objectXloc), "extend": nameField(objectExtend), "color": colorField(objectColor),
			"style": nameField(objectStyleOf), "width": widthField, "force_overlay": flagField(objectForceOverlay),
		},
		limit: func(program *statefulProgram) int { return program.maxLines },
	}
	labelKind = &drawingKind{
		name: statefulLabelObject,
		defaults: statefulObject{
			xloc: "xloc.bar_index", yloc: "yloc.price", background: namedColors["blue"], width: 1,
			style: "label.style_label_down", color: "#ffffff", textSize: "size.normal", textHalign: "text.align_center",
		},
		fields: map[string]drawingField{
			"x": numberField(objectX1), "y": numberField(objectY1), "point": pointField(objectX1, objectY1),
			"text": contentField(objectText), "xloc": nameField(objectXloc), "yloc": nameField(objectYloc),
			"color": colorField(objectBackground), "style": nameField(objectStyleOf), "textcolor": colorField(objectColor),
			"size": nameField(objectTextSize), "textalign": nameField(objectTextHalign), "tooltip": contentField(objectTooltip),
			"text_font_family": nameField(objectTextFont), "text_formatting": nameField(objectFormatting), "force_overlay": flagField(objectForceOverlay),
		},
		limit: func(program *statefulProgram) int { return program.maxLabels },
	}
	lineFillKind = &drawingKind{
		name:     statefulLineFillObject,
		defaults: statefulObject{color: "transparent"},
		fields: map[string]drawingField{
			"line1": lineField(objectLine1), "line2": lineField(objectLine2), "color": colorField(objectColor),
		},
		// A fill lives as long as its lines, which have a limit of their own.
		limit: func(program *statefulProgram) int { return program.maxLines },
	}
	polylineKind = &drawingKind{
		name: statefulPolylineObject,
		defaults: statefulObject{
			xloc: "xloc.bar_index", color: namedColors["blue"], background: "transparent", width: 1, style: "line.style_solid",
		},
		fields: map[string]drawingField{
			"points": pointsField, "curved": flagField(func(o *statefulObject) *bool { return &o.curved }),
			"closed": flagField(func(o *statefulObject) *bool { return &o.closed }), "xloc": nameField(objectXloc),
			"line_color": colorField(objectColor), "fill_color": colorField(objectBackground), "line_style": nameField(objectStyleOf),
			"line_width": widthField, "force_overlay": flagField(objectForceOverlay),
		},
		limit: func(program *statefulProgram) int { return program.maxPolylines },
	}
	tableKind = &drawingKind{
		name:     statefulTableObject,
		defaults: statefulObject{position: "position.top_right", background: "transparent", color: "transparent", frameColor: "transparent"},
		fields: map[string]drawingField{
			"position": nameField(objectPosition), "columns": numberField(objectX1), "rows": numberField(objectY1),
			"bgcolor": colorField(objectBackground), "frame_color": colorField(func(o *statefulObject) *string { return &o.frameColor }),
			"frame_width":  frameWidthField(func(o *statefulObject) *int { return &o.frameWidth }),
			"border_color": colorField(objectColor), "border_width": frameWidthField(func(o *statefulObject) *int { return &o.width }),
			"force_overlay": flagField(objectForceOverlay),
		},
	}
	// cellKind is a cell of a table, not a drawing a script can hold.
	cellKind = &drawingKind{
		defaults: statefulObject{
			textColor: namedColors["black"], background: "transparent", textHalign: "text.align_center", textValign: "text.align_center",
			textSize: "size.normal", textFont: "font.family_default",
		},
		fields: map[string]drawingField{
			"text": contentField(objectText), "width": numberField(objectX1), "height": numberField(objectY1),
			"text_color": colorField(objectTextColor), "text_halign": nameField(objectTextHalign), "text_valign": nameField(objectTextValign),
			"text_size": nameField(objectTextSize), "bgcolor": colorField(objectBackground), "tooltip": contentField(objectTooltip),
			"text_font_family": nameField(objectTextFont), "text_formatting": nameField(objectFormatting),
		},
	}
)

// drawing is an argument that holds a drawing, nil when it is na, deleted or of
// another kind. Pine's drawing functions then do nothing.
func (args pineArguments) drawing(index int, kind statefulObjectKind) *statefulObject {
	object := args.value(index).object()
	if object == nil || object.deleted || object.kind != kind {
		return nil
	}
	return object
}

type placedField struct {
	index int
	set   drawingField
}

// placed resolves a signature's parameters from index first on. Points depend
// on xloc, which therefore comes first.
func (kind *drawingKind) placed(params string, first int) []placedField {
	var fields []placedField
	for index, word := range strings.Fields(params) {
		if index < first {
			continue
		}
		name := strings.TrimSuffix(word, "?")
		set := kind.fields[name]
		if set == nil {
			panic(fmt.Sprintf("%s has no property %s", kind.name, name))
		}
		if name == "xloc" {
			fields = append([]placedField{{index, set}}, fields...)
		} else {
			fields = append(fields, placedField{index, set})
		}
	}
	return fields
}

func (kind *drawingKind) constructor(overloads ...string) pineBuiltin {
	fields := make([][]placedField, len(overloads))
	for index, params := range overloads {
		fields[index] = kind.placed(params, 0)
	}
	return pineBuiltin{
		params: overloads,
		choose: func(value statefulValue) int {
			if value.kind == statefulValueRecord {
				return 1
			}
			return 0
		},
		run: func(args pineArguments) statefulValue {
			object := kind.defaults
			for _, field := range fields[args.overload] {
				if args.has(field.index) {
					field.set(args, field.index, &object)
				}
			}
			return args.vm.addDrawing(kind, &object)
		},
	}
}

// setter is a function that changes a drawing. Its parameters after the id are
// properties of the kind.
func (kind *drawingKind) setter(params string) pineBuiltin {
	params = kind.id() + " " + params
	fields := kind.placed(params, 1)
	return pineBuiltin{params: []string{params}, run: func(args pineArguments) statefulValue {
		object := args.drawing(0, kind.name)
		if object == nil {
			object = &statefulObject{}
		}
		for _, field := range fields {
			field.set(args, field.index, object)
		}
		return statefulNA()
	}}
}

func (kind *drawingKind) getter(read func(*statefulObject) statefulValue) pineBuiltin {
	return pineBuiltin{params: []string{"id"}, run: func(args pineArguments) statefulValue {
		if object := args.drawing(0, kind.name); object != nil {
			return read(object)
		}
		return statefulNA()
	}}
}

func numberOf(property func(*statefulObject) *float64) func(*statefulObject) statefulValue {
	return func(object *statefulObject) statefulValue { return statefulNumberOrNA(*property(object)) }
}

// addDrawing puts a new drawing on the chart. The oldest of its kind goes when
// there are more than the script may keep.
func (vm *statefulVM) addDrawing(kind *drawingKind, object *statefulObject) statefulValue {
	vm.nextObjectID++
	object.id, object.kind, object.createdBar = vm.nextObjectID, kind.name, vm.bar
	if !vm.outputSuppressed {
		vm.objects = append(vm.objects, object)
		if kind.limit != nil {
			vm.keepNewest(kind.name, object, kind.limit(vm.program))
		}
	}
	return statefulValue{kind: statefulValueObject, ref: object}
}

// drawingQueue is the drawings of one kind, oldest first.
type drawingQueue struct {
	objects []*statefulObject
	deleted int
}

// keepNewest deletes the oldest drawing of a kind when there are more than
// limit. Lists that are mostly deleted drawings are rewritten without them, so
// a script that draws on every bar stays linear.
func (vm *statefulVM) keepNewest(kind statefulObjectKind, object *statefulObject, limit int) {
	if vm.queues == nil {
		vm.queues = map[statefulObjectKind]*drawingQueue{}
	}
	queue := vm.queues[kind]
	if queue == nil {
		queue = &drawingQueue{}
		vm.queues[kind] = queue
	}
	queue.objects = append(queue.objects, object)
	for len(queue.objects)-queue.deleted > limit {
		oldest := queue.objects[0]
		queue.objects = queue.objects[1:]
		if oldest.deleted {
			queue.deleted--
		} else {
			oldest.deleted = true
		}
	}
	if queue.deleted > 256 && queue.deleted > len(queue.objects)/2 {
		queue.objects, queue.deleted = withoutDeleted(queue.objects), 0
	}
	if len(vm.objects) > 256 && len(vm.objects) > 4*vm.keptObjects {
		vm.objects = withoutDeleted(vm.objects)
		vm.keptObjects = len(vm.objects)
	}
}

func withoutDeleted(objects []*statefulObject) []*statefulObject {
	kept := make([]*statefulObject, 0, len(objects))
	for _, object := range objects {
		if !object.deleted {
			kept = append(kept, object)
		}
	}
	return kept
}

func (vm *statefulVM) deleteDrawing(object *statefulObject) {
	if object == nil || object.deleted {
		return
	}
	object.deleted = true
	if queue := vm.queues[object.kind]; queue != nil {
		queue.deleted++
	}
}

func (kind *drawingKind) deleter() pineBuiltin {
	return pineBuiltin{params: []string{kind.id()}, run: func(args pineArguments) statefulValue {
		args.vm.deleteDrawing(args.drawing(0, kind.name))
		return statefulNA()
	}}
}

func (kind *drawingKind) copier() pineBuiltin {
	return kind.withVM("id", func(args pineArguments, object *statefulObject) statefulValue {
		clone := *object
		return args.vm.addDrawing(kind, &clone)
	})
}

func (kind *drawingKind) withVM(params string, run func(args pineArguments, object *statefulObject) statefulValue) pineBuiltin {
	return pineBuiltin{params: []string{params}, run: func(args pineArguments) statefulValue {
		if object := args.drawing(0, kind.name); object != nil {
			return run(args, object)
		}
		return statefulNA()
	}}
}

// tableCell is where a cell is in its table.
type tableCell struct{ row, column int }

// cell finds the cell the arguments at index and index+1 name.
func (args pineArguments) tableCell(object *statefulObject, index int) (tableCell, bool) {
	at := tableCell{column: args.integer(index, -1), row: args.integer(index+1, -1)}
	if at.column < 0 || at.row < 0 || statefulUsable(object.x1) && at.column >= int(object.x1) || statefulUsable(object.y1) && at.row >= int(object.y1) {
		args.fail("%s(): cell (%d, %d) is outside the table of %.0f columns and %.0f rows", args.call.name, at.column, at.row, object.x1, object.y1)
		return at, false
	}
	return at, true
}

// cellSetter fills cells: table.cell() defines one anew, the table.cell_set_*
// functions change one that exists.
func cellSetter(params string, anew bool) pineBuiltin {
	params = "table_id column row " + params
	fields := cellKind.placed(params, 3)
	return tableKind.withVM(params, func(args pineArguments, object *statefulObject) statefulValue {
		at, ok := args.tableCell(object, 1)
		if !ok {
			return statefulNA()
		}
		cell := object.cells[at]
		if cell == nil {
			if !anew {
				return args.fail("%s(): cell (%d, %d) is not defined", args.call.name, at.column, at.row)
			}
			if object.cells == nil {
				object.cells = map[tableCell]*statefulObject{}
			}
			cell = &statefulObject{}
			object.cells[at] = cell
		}
		if anew {
			*cell = cellKind.defaults
		}
		for _, field := range fields {
			if args.has(field.index) {
				field.set(args, field.index, cell)
			}
		}
		return statefulNA()
	})
}

const (
	cellParameters  = "text? width? height? text_color? text_halign? text_valign? text_size? bgcolor? tooltip? text_font_family? text_formatting?"
	boxParameters   = "border_color? border_width? border_style? extend? xloc? bgcolor? text? text_size? text_color? text_halign? text_valign? text_wrap? text_font_family? force_overlay? text_formatting?"
	lineParameters  = "xloc? extend? color? style? width? force_overlay?"
	labelParameters = "text? xloc? yloc? color? style? textcolor? size? textalign? tooltip? text_font_family? force_overlay? text_formatting?"
)

var drawingBuiltins = map[string]pineBuiltin{
	"box.new":        boxKind.constructor("left top right bottom "+boxParameters, "top_left bottom_right "+boxParameters),
	"box.copy":       boxKind.copier(),
	"box.delete":     boxKind.deleter(),
	"box.get_left":   boxKind.getter(numberOf(objectX1)),
	"box.get_top":    boxKind.getter(numberOf(objectY1)),
	"box.get_right":  boxKind.getter(numberOf(objectX2)),
	"box.get_bottom": boxKind.getter(numberOf(objectY2)),

	"line.new":    lineKind.constructor("x1 y1 x2 y2 "+lineParameters, "first_point second_point "+lineParameters),
	"line.copy":   lineKind.copier(),
	"line.delete": lineKind.deleter(),
	"line.get_x1": lineKind.getter(numberOf(objectX1)),
	"line.get_y1": lineKind.getter(numberOf(objectY1)),
	"line.get_x2": lineKind.getter(numberOf(objectX2)),
	"line.get_y2": lineKind.getter(numberOf(objectY2)),
	"line.get_price": lineKind.withVM("id x", func(args pineArguments, line *statefulObject) statefulValue {
		if line.xloc == "xloc.bar_time" {
			return args.fail("line.get_price() works on lines with xloc.bar_index only")
		}
		return statefulNumberOrNA(linePriceAt(line, args.number(1)))
	}),

	"label.new":      labelKind.constructor("x y "+labelParameters, "point "+labelParameters),
	"label.copy":     labelKind.copier(),
	"label.delete":   labelKind.deleter(),
	"label.get_x":    labelKind.getter(numberOf(objectX1)),
	"label.get_y":    labelKind.getter(numberOf(objectY1)),
	"label.get_text": labelKind.getter(func(o *statefulObject) statefulValue { return statefulString(o.text) }),

	"linefill.new":    lineFillKind.constructor("line1 line2 color"),
	"linefill.delete": lineFillKind.deleter(),
	"linefill.get_line1": lineFillKind.getter(func(o *statefulObject) statefulValue {
		return drawingValue(o.line1)
	}),
	"linefill.get_line2": lineFillKind.getter(func(o *statefulObject) statefulValue {
		return drawingValue(o.line2)
	}),

	"polyline.new":    polylineKind.constructor("points curved? closed? xloc? line_color? fill_color? line_style? line_width? force_overlay?"),
	"polyline.delete": polylineKind.deleter(),

	"chart.point.from_index": {params: []string{"index? price?"}, run: func(args pineArguments) statefulValue {
		return chartPoint(math.NaN(), args.number(0), args.number(1))
	}},
	"chart.point.from_time": {params: []string{"time? price?"}, run: func(args pineArguments) statefulValue {
		return chartPoint(args.number(0), math.NaN(), args.number(1))
	}},
	"chart.point.now": {params: []string{"price?"}, run: func(args pineArguments) statefulValue {
		candle := args.candle()
		price := candle.Close
		if args.has(0) {
			price = args.number(0)
		}
		return chartPoint(pineMillis(candle.Time), float64(args.vm.bar), price)
	}},

	"table.new":    tableKind.constructor("position columns rows bgcolor? frame_color? frame_width? border_color? border_width? force_overlay?"),
	"table.delete": tableKind.deleter(),
	"table.cell":   cellSetter(cellParameters, true),
	"table.clear": tableKind.withVM("table_id start_column? start_row? end_column? end_row?", func(args pineArguments, object *statefulObject) statefulValue {
		if !args.has(1) && !args.has(2) {
			clear(object.cells)
			object.merges = nil
			return statefulNA()
		}
		first := tableCell{column: args.integer(1, 0), row: args.integer(2, 0)}
		last := tableCell{column: args.integer(3, first.column), row: args.integer(4, first.row)}
		for at := range object.cells {
			if at.within(first, last) {
				delete(object.cells, at)
			}
		}
		return statefulNA()
	}),
	"table.merge_cells": tableKind.withVM("table_id start_column start_row end_column end_row", func(args pineArguments, object *statefulObject) statefulValue {
		first, ok := args.tableCell(object, 1)
		if !ok {
			return statefulNA()
		}
		if last, ok := args.tableCell(object, 3); ok {
			if merge := [2]tableCell{first, last}; !slices.Contains(object.merges, merge) {
				object.merges = append(object.merges, merge)
			}
		}
		return statefulNA()
	}),
}

func (at tableCell) within(first, last tableCell) bool {
	return at.row >= first.row && at.row <= last.row && at.column >= first.column && at.column <= last.column
}

func drawingValue(object *statefulObject) statefulValue {
	if object == nil || object.deleted {
		return statefulNA()
	}
	return statefulValue{kind: statefulValueObject, ref: object}
}

func init() {
	for _, group := range []struct {
		kind    *drawingKind
		setters map[string]string
	}{
		{boxKind, map[string]string{
			"left": "left", "top": "top", "right": "right", "bottom": "bottom", "lefttop": "left top", "rightbottom": "right bottom",
			"top_left_point": "top_left", "bottom_right_point": "bottom_right", "xloc": "left right xloc",
			"border_color": "border_color", "border_width": "border_width", "border_style": "border_style", "bgcolor": "bgcolor",
			"extend": "extend", "text": "text", "text_color": "text_color", "text_size": "text_size", "text_halign": "text_halign",
			"text_valign": "text_valign", "text_wrap": "text_wrap", "text_font_family": "text_font_family", "text_formatting": "text_formatting",
		}},
		{lineKind, map[string]string{
			"x1": "x1", "y1": "y1", "x2": "x2", "y2": "y2", "xy1": "x1 y1", "xy2": "x2 y2",
			"first_point": "first_point", "second_point": "second_point", "xloc": "x1 x2 xloc",
			"color": "color", "width": "width", "style": "style", "extend": "extend",
		}},
		{labelKind, map[string]string{
			"x": "x", "y": "y", "xy": "x y", "point": "point", "xloc": "x xloc", "yloc": "yloc", "text": "text", "color": "color",
			"textcolor": "textcolor", "style": "style", "size": "size", "textalign": "textalign", "tooltip": "tooltip",
			"text_font_family": "text_font_family", "text_formatting": "text_formatting",
		}},
		{lineFillKind, map[string]string{"color": "color"}},
		{tableKind, map[string]string{
			"position": "position", "bgcolor": "bgcolor", "frame_color": "frame_color", "frame_width": "frame_width",
			"border_color": "border_color", "border_width": "border_width",
		}},
	} {
		for name, params := range group.setters {
			builtin := group.kind.setter(params)
			// The names of a few parameters say less than the property they set.
			if renamed := drawingSetterNames[string(group.kind.name)+".set_"+name]; renamed != "" {
				builtin.params = []string{"id " + renamed}
			}
			drawingBuiltins[string(group.kind.name)+".set_"+name] = builtin
		}
	}
	for name := range cellKind.fields {
		drawingBuiltins["table.cell_set_"+name] = cellSetter(name, false)
	}
}

var drawingSetterNames = map[string]string{
	"box.set_border_color": "color", "box.set_border_width": "width", "box.set_border_style": "style", "box.set_bgcolor": "color",
	"box.set_top_left_point": "point", "box.set_bottom_right_point": "point",
	"line.set_x1": "x", "line.set_y1": "y", "line.set_x2": "x", "line.set_y2": "y", "line.set_xy1": "x y", "line.set_xy2": "x y",
	"line.set_first_point": "point", "line.set_second_point": "point",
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
