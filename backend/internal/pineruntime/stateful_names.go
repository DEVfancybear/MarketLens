package pineruntime

import (
	"fmt"
	"math"
	"strings"
)

// What an operator, a built-in name, a member or a call name stands for
// depends on the program alone. The VM evaluates each expression once per bar,
// so it resolves those names once and keeps the answer on the expression.

type statefulOperator uint8

const (
	operatorUnknown statefulOperator = iota
	operatorAnd
	operatorOr
	operatorEqual
	operatorNotEqual
	operatorGreater
	operatorGreaterEqual
	operatorLess
	operatorLessEqual
	operatorAdd
	operatorSubtract
	operatorMultiply
	operatorDivide
	operatorModulo
)

var statefulOperators = map[string]statefulOperator{
	"and": operatorAnd, "or": operatorOr, "==": operatorEqual, "!=": operatorNotEqual,
	">": operatorGreater, ">=": operatorGreaterEqual, "<": operatorLess, "<=": operatorLessEqual,
	"+": operatorAdd, "-": operatorSubtract, "*": operatorMultiply, "/": operatorDivide, "%": operatorModulo,
}

func statefulBinary(operator statefulOperator, left, right statefulValue) (statefulValue, error) {
	switch operator {
	case operatorEqual:
		return statefulBool(statefulEqual(left, right)), nil
	case operatorNotEqual:
		return statefulBool(!statefulEqual(left, right)), nil
	case operatorAnd:
		return statefulBool(statefulTruthy(left) && statefulTruthy(right)), nil
	case operatorOr:
		return statefulBool(statefulTruthy(left) || statefulTruthy(right)), nil
	case operatorAdd:
		if left.kind == statefulValueString || left.kind == statefulValueColor || right.kind == statefulValueString || right.kind == statefulValueColor {
			return statefulString(statefulValueText(left, "") + statefulValueText(right, "")), nil
		}
	}
	a, b := statefulNumeric(left), statefulNumeric(right)
	if !statefulUsable(a) || !statefulUsable(b) {
		switch operator {
		case operatorGreater, operatorGreaterEqual, operatorLess, operatorLessEqual:
			return statefulBool(false), nil
		}
		return statefulNA(), nil
	}
	switch operator {
	case operatorAdd:
		return statefulNumber(a + b), nil
	case operatorSubtract:
		return statefulNumber(a - b), nil
	case operatorMultiply:
		return statefulNumber(a * b), nil
	case operatorDivide:
		if b == 0 {
			return statefulNA(), nil
		}
		return statefulNumber(a / b), nil
	case operatorModulo:
		if b == 0 {
			return statefulNA(), nil
		}
		return statefulNumber(pineModulo(a, b)), nil
	case operatorGreater:
		return statefulBool(a > b), nil
	case operatorGreaterEqual:
		return statefulBool(a >= b), nil
	case operatorLess:
		return statefulBool(a < b), nil
	case operatorLessEqual:
		return statefulBool(a <= b), nil
	default:
		return statefulNA(), fmt.Errorf("unsupported operator")
	}
}

// statefulBuiltin is what a name means when the script gives it no value.
type statefulBuiltin uint8

const (
	builtinUnresolved statefulBuiltin = iota
	builtinUnknown
	builtinColor
	builtinConstant
	builtinOpen
	builtinHigh
	builtinLow
	builtinClose
	builtinVolume
	builtinTime
	builtinBarIndex
)

func resolveStatefulBuiltin(name string) (statefulBuiltin, statefulValue) {
	if color, ok := namedColors[name]; ok {
		return builtinColor, statefulColor(color)
	}
	switch name {
	case "open":
		return builtinOpen, statefulValue{}
	case "high":
		return builtinHigh, statefulValue{}
	case "low":
		return builtinLow, statefulValue{}
	case "close":
		return builtinClose, statefulValue{}
	case "volume":
		return builtinVolume, statefulValue{}
	case "time":
		return builtinTime, statefulValue{}
	case "bar_index":
		return builtinBarIndex, statefulValue{}
	case "true":
		return builtinConstant, statefulBool(true)
	case "false":
		return builtinConstant, statefulBool(false)
	case "na":
		return builtinConstant, statefulNA()
	case "barstate", "syminfo", "xloc", "position", "size", "format", "line", "box", "label", "table", "array", "map", "matrix", "color", "math", "str", "ta", "request", "plot", "shape", "location", "extend":
		return builtinConstant, statefulString(name)
	default:
		return builtinUnknown, statefulValue{}
	}
}

func (vm *statefulVM) resolveIdentifier(identifier *statefulIdentifierExpr, scope *statefulScope) (statefulValue, error) {
	if cell := identifier.cell.lookup(scope, identifier.name); cell != nil && cell.initialized {
		return cell.value, nil
	}
	if identifier.builtin == builtinUnresolved {
		identifier.builtin, identifier.constant = resolveStatefulBuiltin(identifier.name)
	}
	if identifier.builtin == builtinColor {
		return identifier.constant, nil
	}
	if vm.bar < 0 || vm.bar >= len(vm.candles) {
		return statefulNA(), nil
	}
	candle := &vm.candles[vm.bar]
	switch identifier.builtin {
	case builtinConstant:
		return identifier.constant, nil
	case builtinOpen:
		return statefulNumber(candle.Open), nil
	case builtinHigh:
		return statefulNumber(candle.High), nil
	case builtinLow:
		return statefulNumber(candle.Low), nil
	case builtinClose:
		return statefulNumber(candle.Close), nil
	case builtinVolume:
		return statefulNumber(candle.Volume), nil
	case builtinTime:
		return statefulNumber(float64(candle.Time)), nil
	case builtinBarIndex:
		return statefulNumber(float64(vm.bar)), nil
	default:
		return statefulNA(), fmt.Errorf("unknown identifier %q", identifier.name)
	}
}

// statefulMember is what a member access means from its name alone.
type statefulMember uint8

const (
	memberUnresolved statefulMember = iota
	// memberOfValue reads a field of the receiver's value.
	memberOfValue
	memberConstant
	memberIsFirst
	memberIsLast
	memberTickerID
	memberSymbolType
	memberMintick
	memberTimezone
	memberTimeframePeriod
)

func resolveStatefulMember(expression *statefulFieldExpr) (statefulMember, statefulValue) {
	identifier, ok := expression.receiver.(*statefulIdentifierExpr)
	if !ok {
		return memberOfValue, statefulValue{}
	}
	qualified := expression.qualified
	if color, exists := namedColors[qualified]; exists {
		return memberConstant, statefulColor(color)
	}
	if flags, exists := pineDisplayFlag(qualified); exists {
		return memberConstant, statefulNumber(flags)
	}
	switch qualified {
	case "barstate.isfirst":
		return memberIsFirst, statefulValue{}
	case "barstate.islast":
		return memberIsLast, statefulValue{}
	case "barstate.isconfirmed", "barstate.ishistory":
		return memberConstant, statefulBool(true)
	case "barstate.isrealtime":
		return memberConstant, statefulBool(false)
	case "syminfo.tickerid":
		return memberTickerID, statefulValue{}
	case "syminfo.type":
		return memberSymbolType, statefulValue{}
	case "syminfo.mintick":
		return memberMintick, statefulValue{}
	case "syminfo.timezone":
		return memberTimezone, statefulValue{}
	case "timeframe.period":
		return memberTimeframePeriod, statefulValue{}
	}
	switch identifier.name {
	case "xloc", "position", "size", "format", "line", "hline", "box", "label", "plot", "shape", "location", "extend":
		return memberConstant, statefulString(qualified)
	}
	if isPineTextEnum(identifier.name, expression.name) {
		return memberConstant, statefulString(qualified)
	}
	return memberOfValue, statefulValue{}
}

func (vm *statefulVM) evaluateField(expression *statefulFieldExpr, scope *statefulScope) (statefulValue, error) {
	if expression.member == memberUnresolved {
		expression.member, expression.constant = resolveStatefulMember(expression)
	}
	switch expression.member {
	case memberConstant:
		return expression.constant, nil
	case memberIsFirst:
		return statefulBool(vm.bar == 0), nil
	case memberIsLast:
		return statefulBool(vm.bar == len(vm.candles)-1), nil
	case memberTickerID:
		return statefulString(strings.TrimSpace(vm.request.Symbol)), nil
	case memberSymbolType:
		if kind := strings.TrimSpace(vm.request.SymbolType); kind != "" {
			return statefulString(kind), nil
		}
		return statefulString("forex"), nil
	case memberMintick:
		return statefulNumber(vm.mintick()), nil
	case memberTimezone:
		if timezone := strings.TrimSpace(vm.request.Timezone); timezone != "" {
			return statefulString(timezone), nil
		}
		return statefulString("UTC"), nil
	case memberTimeframePeriod:
		return statefulString(vm.timeframePeriod()), nil
	}
	if field, err := vm.recordField(expression, scope); err != nil {
		return statefulNA(), err
	} else if field != nil {
		return *field, nil
	}
	receiver, err := vm.evaluate(expression.receiver, scope)
	if err != nil {
		return statefulNA(), err
	}
	if record := receiver.record(); record != nil {
		field, err := expression.fieldOf(record)
		if err != nil {
			return statefulNA(), err
		}
		return *field, nil
	}
	if receiver.kind == statefulValueString {
		return statefulString(receiver.text + "." + expression.name), nil
	}
	return statefulNA(), fmt.Errorf("cannot access field %s", expression.name)
}

// recordField points at the field when the receiver is a variable that holds a
// record, the common case in a loop. It is nil for anything else.
func (vm *statefulVM) recordField(expression *statefulFieldExpr, scope *statefulScope) (*statefulValue, error) {
	if expression.member == memberUnresolved {
		expression.member, expression.constant = resolveStatefulMember(expression)
	}
	identifier, ok := expression.receiver.(*statefulIdentifierExpr)
	if !ok || expression.member != memberOfValue {
		return nil, nil
	}
	cell := identifier.cell.lookup(scope, identifier.name)
	if cell == nil || !cell.initialized {
		return nil, nil
	}
	record := cell.value.record()
	if record == nil {
		return nil, nil
	}
	return expression.fieldOf(record)
}

func (expression *statefulFieldExpr) fieldOf(record *statefulRecord) (*statefulValue, error) {
	if expression.slotType != record.typeDef {
		expression.slotType, expression.slot = record.typeDef, record.typeDef.slot(expression.name)
	}
	if expression.slot < 0 {
		return nil, fmt.Errorf("type %s has no field %s", record.typeDef.name, expression.name)
	}
	return &record.values[expression.slot], nil
}

// slot is the index of the named field in the type's records, or -1.
func (t *statefulType) slot(name string) int {
	for index := len(t.fields) - 1; index >= 0; index-- {
		if t.fields[index].name == name {
			return index
		}
	}
	return -1
}

// statefulCallRun evaluates a call expression on the VM's current bar.
type statefulCallRun func(vm *statefulVM, call *statefulCallExpr, scope *statefulScope) (statefulValue, error)

func (vm *statefulVM) evaluateCall(call *statefulCallExpr, scope *statefulScope) (statefulValue, error) {
	if call.run == nil {
		call.run = vm.program.callRun(call)
	}
	return call.run(vm, call, scope)
}

// callRun finds what a call's name stands for: a type constructor, a method of
// a runtime value, a function of the script or a built-in.
func (program *statefulProgram) callRun(call *statefulCallExpr) statefulCallRun {
	name := call.name
	if name == "request.security" {
		return (*statefulVM).evaluateSecurity
	}
	if dot := strings.LastIndex(name, "."); dot > 0 && name[dot+1:] == "new" {
		if typeDef, ok := program.types[name[:dot]]; ok {
			return func(vm *statefulVM, call *statefulCallExpr, scope *statefulScope) (statefulValue, error) {
				return vm.constructRecord(typeDef, call, scope)
			}
		}
	}
	if field, ok := call.callee.(*statefulFieldExpr); ok {
		// Namespace calls (math.min, color.new, type.new, etc.) retain
		// their qualified name.  Calls on a runtime value use method
		// dispatch and never inspect the source formula.
		if identifier, direct := field.receiver.(*statefulIdentifierExpr); !direct || !statefulNamespace(identifier.name) {
			first := statefulArgument(call, "", 0)
			return func(vm *statefulVM, call *statefulCallExpr, scope *statefulScope) (statefulValue, error) {
				receiver, err := vm.evaluate(field.receiver, scope)
				if err != nil {
					return statefulNA(), err
				}
				// Loops read arrays element by element.
				if array := receiver.array(); array != nil && first != nil && field.name == "get" {
					index, err := vm.number(first, scope)
					if err != nil {
						return statefulNA(), err
					}
					return array.at(index)
				}
				return vm.evaluateMethod(call, field.name, receiver, scope)
			}
		}
	}
	if function, ok := program.functions[name]; ok {
		return func(vm *statefulVM, call *statefulCallExpr, scope *statefulScope) (statefulValue, error) {
			return vm.callFunction(function, call, scope, nil)
		}
	}
	for _, namespace := range []string{"array.", "map.", "matrix."} {
		if strings.HasPrefix(name, namespace) &&
			name != namespace+"new" && name != "array.from" &&
			!strings.HasPrefix(name, "array.new_") {
			return statefulNamespaceMethod(call, strings.TrimPrefix(name, namespace))
		}
	}
	if isPineRound(name) && statefulArgument(call, "precision", 1) != nil {
		return (*statefulVM).roundToPrecision
	}
	if operation, ok := pineUnaryMath[name]; ok {
		return statefulUnaryCall(operation)
	}
	named := func(run func(*statefulVM, string, *statefulCallExpr, *statefulScope) (statefulValue, error)) statefulCallRun {
		return func(vm *statefulVM, call *statefulCallExpr, scope *statefulScope) (statefulValue, error) {
			return run(vm, name, call, scope)
		}
	}
	switch name {
	case "input", "input.int", "input.float", "input.bool", "input.color", "input.string", "input.timeframe", "input.source", "input.symbol", "input.session", "input.text_area":
		return named((*statefulVM).evaluateInput)
	case "array.new", "array.new_float", "array.new_int", "array.new_bool", "array.new_string", "array.new_color", "array.new_line", "array.new_box", "array.new_label":
		return (*statefulVM).constructArray
	case "array.from":
		return (*statefulVM).constructArrayFrom
	case "map.new":
		return func(vm *statefulVM, call *statefulCallExpr, _ *statefulScope) (statefulValue, error) {
			return vm.constructMap(call), nil
		}
	case "matrix.new":
		return (*statefulVM).constructMatrix
	case "math.min", "min":
		return statefulReduceCall(math.Min)
	case "math.max", "max":
		return statefulReduceCall(math.Max)
	case "math.abs", "abs":
		return statefulFirstArgument(func(value statefulValue) statefulValue {
			return statefulNumber(math.Abs(statefulNumeric(value)))
		})
	case "math.pow":
		return func(vm *statefulVM, call *statefulCallExpr, scope *statefulScope) (statefulValue, error) {
			return vm.numericBinary(call, scope, math.Pow)
		}
	case "math.avg":
		return (*statefulVM).numericAverage
	case "int":
		return statefulUnaryCall(math.Trunc)
	case "float":
		return statefulUnaryCall(func(value float64) float64 { return value })
	case "bool":
		return statefulFirstArgument(func(value statefulValue) statefulValue {
			return statefulBool(statefulTruthy(value))
		})
	case "string":
		return statefulFirstArgument(func(value statefulValue) statefulValue {
			return statefulString(statefulValueText(value, ""))
		})
	case "ta.sma", "sma", "ta.ema", "ema", "ta.rma", "rma", "ta.wma", "wma", "ta.vwma", "vwma":
		return named((*statefulVM).evaluateMovingAverage)
	case "ta.change", "change", "ta.mom", "mom",
		"ta.highest", "highest", "ta.lowest", "lowest",
		"ta.highestbars", "highestbars", "ta.lowestbars", "lowestbars",
		"ta.barssince", "barssince", "ta.cross", "cross",
		"ta.crossover", "crossover", "ta.crossunder", "crossunder",
		"ta.rising", "rising", "ta.falling", "falling",
		"ta.dev", "dev", "ta.stdev", "stdev", "ta.variance", "variance",
		"ta.range", "range", "ta.roc", "roc", "ta.rsi", "rsi",
		"ta.atr", "atr", "ta.tr", "tr", "ta.hma", "hma",
		"ta.bb", "bb", "ta.bbw", "bbw", "ta.macd", "macd":
		return named((*statefulVM).evaluateTAFunction)
	case "math.sum":
		return (*statefulVM).evaluateRollingSum
	case "ta.valuewhen", "valuewhen":
		return (*statefulVM).evaluateValueWhen
	case "ta.cum", "cum":
		return (*statefulVM).evaluateCumulative
	case "ta.pivothigh", "pivothigh":
		return func(vm *statefulVM, call *statefulCallExpr, scope *statefulScope) (statefulValue, error) {
			return vm.evaluatePivot(call, scope, "high")
		}
	case "ta.pivotlow", "pivotlow":
		return func(vm *statefulVM, call *statefulCallExpr, scope *statefulScope) (statefulValue, error) {
			return vm.evaluatePivot(call, scope, "low")
		}
	case "color.new":
		return (*statefulVM).colorNew
	case "color":
		return statefulFirstArgument(statefulColorCast)
	case "color.r", "color.g", "color.b":
		return named((*statefulVM).colorComponent)
	case "color.rgb":
		return (*statefulVM).colorRGB
	case "str.tostring":
		return (*statefulVM).evaluateToString
	case "str.length", "str.lower", "str.upper", "str.trim",
		"str.contains", "str.startswith", "str.endswith",
		"str.replace_all", "str.substring", "str.pos", "str.repeat", "str.format":
		return named((*statefulVM).evaluateStringFunction)
	case "na":
		return (*statefulVM).evaluateIsNA
	case "nz":
		return (*statefulVM).evaluateNz
	case "box.new":
		return (*statefulVM).constructBox
	case "line.new":
		return (*statefulVM).constructLine
	case "label.new":
		return (*statefulVM).constructLabel
	case "table.new":
		return (*statefulVM).constructTable
	case "plot":
		return (*statefulVM).evaluatePlot
	case "hline":
		return (*statefulVM).evaluateHline
	case "plotshape", "plotchar", "plotarrow":
		return named((*statefulVM).evaluatePlotMarker)
	case "fill":
		return (*statefulVM).evaluateFill
	case "alertcondition":
		return func(*statefulVM, *statefulCallExpr, *statefulScope) (statefulValue, error) {
			return statefulNA(), nil
		}
	default:
		return named((*statefulVM).evaluateDrawingFunction)
	}
}

// statefulNamespaceMethod runs array.size(values) as values.size(): the first
// argument is the receiver, the others are the method's arguments.
func statefulNamespaceMethod(call *statefulCallExpr, method string) statefulCallRun {
	methodCall := *call
	methodCall.arguments = append([]statefulCallArgument(nil), call.arguments[min(1, len(call.arguments)):]...)
	return func(vm *statefulVM, call *statefulCallExpr, scope *statefulScope) (statefulValue, error) {
		receiver, err := vm.callArgument(call, scope, "", 0)
		if err != nil {
			return statefulNA(), err
		}
		return vm.evaluateMethod(&methodCall, method, receiver, scope)
	}
}

func statefulUnaryCall(operation func(float64) float64) statefulCallRun {
	return func(vm *statefulVM, call *statefulCallExpr, scope *statefulScope) (statefulValue, error) {
		return vm.numericUnary(call, scope, operation)
	}
}

func statefulReduceCall(reducer func(float64, float64) float64) statefulCallRun {
	return func(vm *statefulVM, call *statefulCallExpr, scope *statefulScope) (statefulValue, error) {
		return vm.numericReduce(call, scope, reducer)
	}
}

// statefulFirstArgument converts the call's first argument.
func statefulFirstArgument(convert func(statefulValue) statefulValue) statefulCallRun {
	return func(vm *statefulVM, call *statefulCallExpr, scope *statefulScope) (statefulValue, error) {
		value, err := vm.callArgument(call, scope, "", 0)
		if err != nil {
			return statefulNA(), err
		}
		return convert(value), nil
	}
}

func statefulIsNA(value statefulValue) bool {
	return value.kind == statefulValueNA || value.kind == statefulValueNumber && !statefulUsable(value.number)
}

// statefulColorCast is Pine's explicit color cast, including color(na). The
// latter must remain `na` so drawing constructors can distinguish an
// omitted/transparent color from a literal fallback.
func statefulColorCast(value statefulValue) statefulValue {
	if statefulIsNA(value) {
		return statefulNA()
	}
	if color := statefulColorText(value); color != "" {
		return statefulColor(color)
	}
	return statefulColor(statefulValueText(value, ""))
}

func (vm *statefulVM) evaluateCumulative(call *statefulCallExpr, scope *statefulScope) (statefulValue, error) {
	value, err := vm.callArgument(call, scope, "", 0)
	if err != nil {
		return statefulNA(), err
	}
	site := statefulCallSite{call: call, scope: scope}
	if point := statefulNumeric(value); statefulUsable(point) {
		vm.cumulativeCalls[site] += point
	}
	return statefulNumber(vm.cumulativeCalls[site]), nil
}

func (vm *statefulVM) evaluateToString(call *statefulCallExpr, scope *statefulScope) (statefulValue, error) {
	value, err := vm.callArgument(call, scope, "", 0)
	if err != nil {
		return statefulNA(), err
	}
	format := ""
	if len(call.arguments) > 1 {
		formatValue, err := vm.evaluate(call.arguments[1].expression, scope)
		if err != nil {
			return statefulNA(), err
		}
		format = statefulValueText(formatValue, "")
	}
	return statefulString(statefulFormattedText(value, format, vm.mintick())), nil
}

func (vm *statefulVM) evaluateIsNA(call *statefulCallExpr, scope *statefulScope) (statefulValue, error) {
	if len(call.arguments) == 0 {
		return statefulBool(true), nil
	}
	value, err := vm.evaluate(call.arguments[0].expression, scope)
	if err != nil {
		return statefulNA(), err
	}
	return statefulBool(statefulIsNA(value)), nil
}

func (vm *statefulVM) evaluateNz(call *statefulCallExpr, scope *statefulScope) (statefulValue, error) {
	value, err := vm.callArgument(call, scope, "", 0)
	if err != nil {
		return statefulNA(), err
	}
	if !statefulIsNA(value) {
		return value, nil
	}
	if len(call.arguments) > 1 {
		return vm.evaluate(call.arguments[1].expression, scope)
	}
	return statefulNumber(0), nil
}

// evaluateDrawingFunction runs box.* / line.* functions on their id argument.
func (vm *statefulVM) evaluateDrawingFunction(name string, call *statefulCallExpr, scope *statefulScope) (statefulValue, error) {
	if kind, member, ok := drawingObjectFunction(name); ok {
		receiver, err := vm.callArgument(call, scope, "id", 0)
		if err != nil {
			return statefulNA(), err
		}
		object := receiver.object()
		if object != nil && object.kind != kind {
			object = nil
		}
		if value, handled, err := vm.drawingObjectCall(object, kind, member, call, scope, 1); handled {
			return value, err
		}
	}
	return statefulNA(), fmt.Errorf("unsupported call %s()", name)
}
