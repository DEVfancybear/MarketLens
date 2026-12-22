package pineruntime

import (
	"errors"
	"fmt"
	"math"
	"slices"
	"strings"
)

var (
	errStatefulBreak    = errors.New("break outside of a loop")
	errStatefulContinue = errors.New("continue outside of a loop")
)

// statefulLineError says which line of the script an error comes from.
type statefulLineError struct {
	line int
	err  error
}

func (e *statefulLineError) Error() string { return fmt.Sprintf("line %d: %v", e.line, e.err) }
func (e *statefulLineError) Unwrap() error { return e.err }

// atStatefulLine gives an error its line. The innermost statement knows best.
func atStatefulLine(line int, err error) error {
	if err == errStatefulBreak || err == errStatefulContinue {
		return err
	}
	var located *statefulLineError
	if errors.As(err, &located) {
		return err
	}
	return &statefulLineError{line: line, err: err}
}

// executeBlock runs statements and returns the value of the last one, which is
// what the block is worth in x = if ... or as a function's result.
func (vm *statefulVM) executeBlock(statements []statefulStmt, scope *statefulScope) (statefulValue, error) {
	last := statefulNA()
	for _, raw := range statements {
		var err error
		switch statement := raw.(type) {
		case *statefulAssignStmt:
			last, err = vm.executeAssignment(statement, scope)
		case *statefulExprStmt:
			last, err = vm.evaluate(statement.expression, scope)
		case *statefulIfStmt:
			last, err = vm.executeIf(statement, scope)
		case *statefulSwitchStmt:
			last, err = vm.executeSwitch(statement, scope)
		case *statefulForStmt:
			last, err = vm.executeFor(statement, scope)
		case *statefulWhileStmt:
			last, err = vm.executeWhile(statement, scope)
		case *statefulOnceStmt:
			last, err = vm.executeOnce(statement, scope)
		case *statefulControlStmt:
			err = errStatefulContinue
			if statement.kind == "break" {
				err = errStatefulBreak
			}
		case *statefulNoopStmt:
		default:
			err = fmt.Errorf("unsupported statement")
		}
		if err != nil {
			return statefulNA(), atStatefulLine(raw.lineNumber(), err)
		}
	}
	return last, nil
}

func (vm *statefulVM) executeAssignment(statement *statefulAssignStmt, scope *statefulScope) (statefulValue, error) {
	if statement.field != nil {
		return vm.assignField(statement, scope)
	}
	if statement.cells == nil {
		statement.cells = make([]statefulCellRef, len(statement.targets))
		if call, isCall := statement.expression.(*statefulCallExpr); isCall && statement.op == "=" && len(statement.targets) == 1 {
			statement.input = strings.HasPrefix(call.name, "input.") && call.name != "input.source"
		}
		statement.plain = !statement.persistent && !statement.input && len(statement.targets) == 1 &&
			(statement.op == "=" || statement.op == ":=")
	}
	name, target := statement.targets[0], &statement.cells[0]
	if statement.plain {
		value, err := vm.assigned(statement, scope)
		if err != nil {
			return statefulNA(), err
		}
		cell := target.ensure(scope, name)
		cell.value, cell.initialized = value, true
		return value, nil
	}
	if statement.persistent {
		if cell := target.own(scope, name); cell != nil && cell.initialized {
			return cell.value, nil
		}
	}
	// The default of an input is a constant, so its value is one too. Reassign
	// the cell on every bar, since the script may have mutated it after the
	// declaration.
	if statement.input {
		if value, hit := vm.inputs[statement]; hit {
			cell := target.ensure(scope, name)
			cell.value, cell.initialized = value, true
			return value, nil
		}
	}
	value, err := vm.assigned(statement, scope)
	if err != nil {
		return statefulNA(), err
	}
	if statement.input {
		vm.inputs[statement] = value
	}
	if len(statement.targets) > 1 {
		if value.kind != statefulValueTuple {
			return statefulNA(), fmt.Errorf("tuple assignment expects %d values", len(statement.targets))
		}
		values := value.tuple()
		if len(values) != len(statement.targets) {
			return statefulNA(), fmt.Errorf("%d variables for %d values", len(statement.targets), len(values))
		}
		for index, name := range statement.targets {
			cell := statement.cells[index].ensure(scope, name)
			cell.value, cell.initialized = values[index], true
		}
		return value, nil
	}
	cell := target.ensure(scope, name)
	if statement.op != "=" && statement.op != ":=" {
		value, err = statefulBinary(statefulOperators[strings.TrimSuffix(statement.op, "=")], cell.value, value)
		if err != nil {
			return statefulNA(), err
		}
	}
	cell.value, cell.initialized = value, true
	return value, nil
}

// assigned evaluates the right-hand side of an assignment. Inputs, plots and
// levels take their name from the variable they are assigned to.
func (vm *statefulVM) assigned(statement *statefulAssignStmt, scope *statefulScope) (statefulValue, error) {
	previousTarget, previousExpr := vm.assigningName, vm.assigningExpr
	vm.assigningName, vm.assigningExpr = statement.targets[0], statement.expression
	value, err := vm.evaluate(statement.expression, scope)
	vm.assigningName, vm.assigningExpr = previousTarget, previousExpr
	return value, err
}

// assignField is object.field := value. Every variable that holds the object
// sees the change, as an object is a reference in Pine.
func (vm *statefulVM) assignField(statement *statefulAssignStmt, scope *statefulScope) (statefulValue, error) {
	value, err := vm.evaluate(statement.expression, scope)
	if err != nil {
		return statefulNA(), err
	}
	field, err := vm.fieldTarget(statement.field, scope)
	if err != nil {
		return statefulNA(), err
	}
	if field == nil {
		return statefulNA(), fmt.Errorf("cannot assign field %s: not an object", statement.field.name)
	}
	if statement.op != ":=" {
		value, err = statefulBinary(statefulOperators[strings.TrimSuffix(statement.op, "=")], *field, value)
		if err != nil {
			return statefulNA(), err
		}
	}
	*field = value
	return value, nil
}

func (vm *statefulVM) executeIf(statement *statefulIfStmt, scope *statefulScope) (statefulValue, error) {
	for _, branch := range statement.branches {
		truthy, err := vm.condition(branch.condition, scope)
		if err != nil {
			return statefulNA(), err
		}
		if truthy {
			return vm.executeBlock(branch.body, scope)
		}
	}
	return vm.executeBlock(statement.other, scope)
}

func (vm *statefulVM) executeSwitch(statement *statefulSwitchStmt, scope *statefulScope) (statefulValue, error) {
	var selector statefulValue
	var err error
	if statement.selector != nil {
		if selector, err = vm.evaluate(statement.selector, scope); err != nil {
			return statefulNA(), err
		}
	}
	for _, option := range statement.cases {
		chosen := false
		if statement.selector == nil {
			chosen, err = vm.condition(option.value, scope)
		} else {
			var value statefulValue
			value, err = vm.evaluate(option.value, scope)
			chosen = err == nil && statefulEqual(selector, value)
		}
		if err != nil {
			return statefulNA(), err
		}
		if chosen {
			return vm.executeBlock(option.body, scope)
		}
	}
	return vm.executeBlock(statement.other, scope)
}

func (vm *statefulVM) executeOnce(statement *statefulOnceStmt, scope *statefulScope) (statefulValue, error) {
	done := scopeState[bool](scope, &statement.state, statement)
	if *done {
		return statefulNA(), nil
	}
	if statement.condition != nil {
		truthy, err := vm.condition(statement.condition, scope)
		if err != nil || !truthy {
			return statefulNA(), err
		}
	}
	*done = true
	return vm.executeBlock(statement.body, scope)
}

// iterate runs a loop's body once and keeps its value in last. more is false
// when the loop ends here.
func (vm *statefulVM) iterate(body []statefulStmt, scope *statefulScope, iterations *int, last *statefulValue) (more bool, err error) {
	if *iterations++; *iterations > maxLoopIterations {
		return false, fmt.Errorf("loop iteration limit exceeded")
	}
	if err := vm.inTime(); err != nil {
		return false, err
	}
	value, err := vm.executeBlock(body, scope)
	switch err {
	case nil:
		*last = value
	case errStatefulBreak:
		return false, nil
	case errStatefulContinue:
	default:
		return false, err
	}
	return true, nil
}

func (vm *statefulVM) executeFor(statement *statefulForStmt, scope *statefulScope) (statefulValue, error) {
	if statement.in != nil {
		return vm.executeForIn(statement, scope)
	}
	last, iterations := statefulNA(), 0
	loopCell := statement.cell.ensure(scope, statement.variable)
	current, err := vm.number(statement.from, scope)
	if err != nil {
		return statefulNA(), err
	}
	step := 1.0
	if statement.step != nil {
		if step, err = vm.number(statement.step, scope); err != nil {
			return statefulNA(), err
		}
		if !(step > 0) {
			return statefulNA(), fmt.Errorf("for loop step must be greater than zero")
		}
	}
	// Pine evaluates the `to` expression again before each iteration, as a body
	// may remove array elements. Its first value decides the direction.
	down := false
	for first := true; ; first = false {
		to, err := vm.number(statement.to, scope)
		if err != nil {
			return statefulNA(), err
		}
		if !statefulUsable(to) || !statefulUsable(current) {
			return last, nil
		}
		if first && current > to {
			down, step = true, -step
		}
		if !down && current > to || down && current < to {
			return last, nil
		}
		loopCell.value, loopCell.initialized = statefulNumber(current), true
		more, err := vm.iterate(statement.body, scope, &iterations, &last)
		if err != nil {
			return statefulNA(), err
		}
		if !more {
			return last, nil
		}
		current += step
	}
}

// executeForIn runs a loop over the elements of an array, the rows of a matrix
// or the pairs of a map.
func (vm *statefulVM) executeForIn(statement *statefulForStmt, scope *statefulScope) (statefulValue, error) {
	collection, err := vm.evaluate(statement.in, scope)
	if err != nil {
		return statefulNA(), err
	}
	var keys, values []statefulValue
	switch collection.kind {
	case statefulValueArray:
		values = slices.Clone(collection.array().values)
	case statefulValueTuple:
		values = collection.tuple()
	case statefulValueMatrix:
		matrix := collection.matrix()
		values = make([]statefulValue, len(matrix.rows))
		for index, row := range matrix.rows {
			values[index] = statefulArrayOf(matrix.elementType, slices.Clone(row))
		}
	case statefulValueMap:
		if statement.position == "" {
			return statefulNA(), fmt.Errorf("a loop over a map needs [key, value]")
		}
		data := collection.mapData()
		keys, values = data.keys(), data.values()
	default:
		return statefulNA(), fmt.Errorf("for…in expects an array, a matrix or a map, got %s", statefulKindName(collection.kind))
	}
	last, iterations := statefulNA(), 0
	valueCell := statement.cell.ensure(scope, statement.variable)
	var keyCell *statefulCell
	if statement.position != "" {
		keyCell = statement.positionCell.ensure(scope, statement.position)
	}
	for index, value := range values {
		valueCell.value, valueCell.initialized = value, true
		if keyCell != nil {
			key := statefulNumber(float64(index))
			if keys != nil {
				key = keys[index]
			}
			keyCell.value, keyCell.initialized = key, true
		}
		more, err := vm.iterate(statement.body, scope, &iterations, &last)
		if err != nil {
			return statefulNA(), err
		}
		if !more {
			break
		}
	}
	return last, nil
}

func (vm *statefulVM) executeWhile(statement *statefulWhileStmt, scope *statefulScope) (statefulValue, error) {
	last, iterations := statefulNA(), 0
	for {
		truthy, err := vm.condition(statement.condition, scope)
		if err != nil {
			return statefulNA(), err
		}
		if !truthy {
			return last, nil
		}
		more, err := vm.iterate(statement.body, scope, &iterations, &last)
		if err != nil {
			return statefulNA(), err
		}
		if !more {
			return last, nil
		}
	}
}

func (vm *statefulVM) evaluate(expression statefulExpr, scope *statefulScope) (statefulValue, error) {
	switch value := expression.(type) {
	case *statefulLiteralExpr:
		return value.value, nil
	case *statefulIdentifierExpr:
		return vm.resolveIdentifier(value, scope)
	case *statefulUnaryExpr:
		if value.operator == "not" {
			truthy, err := vm.condition(value.value, scope)
			if err != nil {
				return statefulNA(), err
			}
			return statefulBool(!truthy), nil
		}
		number, err := vm.number(value, scope)
		if err != nil || !statefulUsable(number) {
			return statefulNA(), err
		}
		return statefulNumber(number), nil
	case *statefulBinaryExpr:
		switch value.operator {
		case operatorAnd, operatorOr, operatorGreater, operatorGreaterEqual, operatorLess, operatorLessEqual:
			truthy, err := vm.condition(value, scope)
			if err != nil {
				return statefulNA(), err
			}
			return statefulBool(truthy), nil
		case operatorSubtract, operatorMultiply, operatorDivide, operatorModulo:
			number, err := vm.number(value, scope)
			if err != nil || math.IsNaN(number) {
				return statefulNA(), err
			}
			return statefulNumber(number), nil
		}
		left, err := vm.evaluate(value.left, scope)
		if err != nil {
			return statefulNA(), err
		}
		right, err := vm.evaluate(value.right, scope)
		if err != nil {
			return statefulNA(), err
		}
		return statefulBinary(value.operator, left, right)
	case *statefulTernaryExpr:
		truthy, err := vm.condition(value.condition, scope)
		if err != nil {
			return statefulNA(), err
		}
		if truthy {
			return vm.evaluate(value.whenTrue, scope)
		}
		return vm.evaluate(value.whenFalse, scope)
	case *statefulFieldExpr:
		return vm.evaluateField(value, scope)
	case *statefulIndexExpr:
		return vm.evaluateIndex(value, scope)
	case *statefulTupleExpr:
		out := make([]statefulValue, len(value.values))
		for index, item := range value.values {
			evaluated, err := vm.evaluate(item, scope)
			if err != nil {
				return statefulNA(), err
			}
			out[index] = evaluated
		}
		return statefulTuple(out...), nil
	case *statefulCallExpr:
		return vm.evaluateCall(value, scope)
	case *statefulBlockExpr:
		result, err := vm.executeBlock([]statefulStmt{value.statement}, scope)
		if err != nil {
			return statefulNA(), err
		}
		if result.kind == statefulValueBool {
			value.boolean = true
		}
		// Without a branch to run the structure is na, or false when it gives
		// bools: Pine v6 has no na bool.
		if result.kind == statefulValueNA && vm.version >= 6 && (value.boolean || statefulYieldsBool(value.statement)) {
			return statefulBool(false), nil
		}
		return result, nil
	default:
		return statefulNA(), fmt.Errorf("unsupported expression")
	}
}

// statefulYieldsBool reports whether a branch of the structure ends in an
// expression that is a bool whatever its operands are.
func statefulYieldsBool(statement statefulStmt) bool {
	last := func(body []statefulStmt) bool {
		return len(body) > 0 && statefulYieldsBool(body[len(body)-1])
	}
	switch value := statement.(type) {
	case *statefulExprStmt:
		return statefulIsBool(value.expression)
	case *statefulAssignStmt:
		return value.expression != nil && statefulIsBool(value.expression)
	case *statefulIfStmt:
		for _, branch := range value.branches {
			if last(branch.body) {
				return true
			}
		}
		return last(value.other)
	case *statefulSwitchStmt:
		for _, option := range value.cases {
			if last(option.body) {
				return true
			}
		}
		return last(value.other)
	case *statefulForStmt:
		return last(value.body)
	case *statefulWhileStmt:
		return last(value.body)
	}
	return false
}

func statefulIsBool(expression statefulExpr) bool {
	switch value := expression.(type) {
	case *statefulLiteralExpr:
		return value.value.kind == statefulValueBool
	case *statefulIdentifierExpr:
		return value.name == "true" || value.name == "false"
	case *statefulUnaryExpr:
		return value.operator == "not"
	case *statefulBinaryExpr:
		return value.operator >= operatorAnd && value.operator <= operatorLessEqual
	case *statefulTernaryExpr:
		return statefulIsBool(value.whenTrue) || statefulIsBool(value.whenFalse)
	case *statefulCallExpr:
		builtin := findPineBuiltin(value.name)
		return builtin != nil && builtin.boolean
	case *statefulBlockExpr:
		return value.boolean || statefulYieldsBool(value.statement)
	}
	return false
}

// condition evaluates an expression that decides something: a branch, a loop or
// a logical operand.
func (vm *statefulVM) condition(expression statefulExpr, scope *statefulScope) (bool, error) {
	if binary, ok := expression.(*statefulBinaryExpr); ok {
		switch binary.operator {
		case operatorAnd, operatorOr:
			left, err := vm.condition(binary.left, scope)
			if err != nil {
				return false, err
			}
			// Pine v6 evaluates logical operators lazily. Earlier versions
			// evaluate both operands even when the left side decides the result.
			if vm.version >= 6 && left == (binary.operator == operatorOr) {
				return left, nil
			}
			right, err := vm.condition(binary.right, scope)
			if err != nil {
				return false, err
			}
			if binary.operator == operatorAnd {
				return left && right, nil
			}
			return left || right, nil
		case operatorGreater, operatorGreaterEqual, operatorLess, operatorLessEqual:
			left, right, err := vm.numbers(binary, scope)
			if err != nil || !statefulUsable(left) || !statefulUsable(right) {
				return false, err
			}
			switch binary.operator {
			case operatorGreater:
				return left > right, nil
			case operatorGreaterEqual:
				return left >= right, nil
			case operatorLess:
				return left < right, nil
			default:
				return left <= right, nil
			}
		}
	}
	value, err := vm.evaluate(expression, scope)
	if err != nil {
		return false, err
	}
	return vm.booleanValue(value)
}

// number evaluates an expression that is used as a number: NaN when its value
// is na or not a number. Prices, counters and record fields come straight from
// where they are kept, without a statefulValue in between.
func (vm *statefulVM) number(expression statefulExpr, scope *statefulScope) (float64, error) {
	switch value := expression.(type) {
	case *statefulLiteralExpr:
		if value.value.kind == statefulValueNumber {
			return value.value.number, nil
		}
	case *statefulIdentifierExpr:
		if cell := value.cell.lookup(scope, value.name); cell != nil && cell.initialized && cell.value.kind == statefulValueNumber {
			return cell.value.number, nil
		}
	case *statefulFieldExpr:
		field, err := vm.recordField(value, scope)
		if err != nil {
			return math.NaN(), err
		}
		if field != nil {
			return statefulNumeric(*field), nil
		}
	case *statefulUnaryExpr:
		if value.operator != "not" {
			operand, err := vm.number(value.value, scope)
			if err != nil || !statefulUsable(operand) {
				return math.NaN(), err
			}
			if value.operator == "+" {
				return operand, nil
			}
			return -operand, nil
		}
	case *statefulBinaryExpr:
		switch value.operator {
		case operatorAdd, operatorSubtract, operatorMultiply, operatorDivide, operatorModulo:
			left, right, err := vm.numbers(value, scope)
			if err != nil || !statefulUsable(left) || !statefulUsable(right) {
				return math.NaN(), err
			}
			switch value.operator {
			case operatorAdd:
				return left + right, nil
			case operatorSubtract:
				return left - right, nil
			case operatorMultiply:
				return left * right, nil
			}
			if right == 0 {
				return math.NaN(), nil
			}
			if value.operator == operatorDivide {
				return left / right, nil
			}
			return pineModulo(left, right), nil
		}
	}
	value, err := vm.evaluate(expression, scope)
	return statefulNumeric(value), err
}

func (vm *statefulVM) numbers(binary *statefulBinaryExpr, scope *statefulScope) (left, right float64, err error) {
	if left, err = vm.number(binary.left, scope); err != nil {
		return
	}
	right, err = vm.number(binary.right, scope)
	return
}

func (vm *statefulVM) booleanValue(value statefulValue) (bool, error) {
	if vm.version >= 6 && value.kind != statefulValueBool {
		return false, fmt.Errorf("Pine v6 condition expects bool, got %s", statefulKindName(value.kind))
	}
	return statefulTruthy(value), nil
}

func statefulKindName(kind statefulValueKind) string {
	switch kind {
	case statefulValueNA:
		return "na"
	case statefulValueNumber:
		return "number"
	case statefulValueBool:
		return "bool"
	case statefulValueString:
		return "string"
	case statefulValueColor:
		return "color"
	case statefulValueTuple:
		return "tuple"
	case statefulValueRecord:
		return "UDT"
	case statefulValueEnum:
		return "enum"
	case statefulValueArray:
		return "array"
	case statefulValueMap:
		return "map"
	case statefulValueMatrix:
		return "matrix"
	case statefulValueObject:
		return "drawing"
	case statefulValuePlot:
		return "plot"
	default:
		return "unknown"
	}
}

func statefulEqual(left, right statefulValue) bool {
	if left.kind == statefulValueNA || right.kind == statefulValueNA {
		return false
	}
	switch {
	case left.kind == statefulValueString || left.kind == statefulValueColor || right.kind == statefulValueString || right.kind == statefulValueColor:
		return statefulValueText(left, "") == statefulValueText(right, "")
	case left.kind >= statefulValueRecord || right.kind >= statefulValueRecord:
		// Objects, collections, drawings and enum members are equal when they
		// are the same one.
		return left.kind == right.kind && left.ref == right.ref
	case left.kind == statefulValueBool && right.kind == statefulValueBool:
		return left.boolean == right.boolean
	}
	a, b := statefulNumeric(left), statefulNumeric(right)
	return statefulUsable(a) && statefulUsable(b) && pineEqual(a, b)
}

// valueBack is a past value of something that is current now. Before the first
// bar it is na, or false for a bool, which Pine v6 never leaves na.
func (vm *statefulVM) valueBack(past, current statefulValue) statefulValue {
	if vm.version >= 6 && past.kind == statefulValueNA && current.kind == statefulValueBool {
		return statefulBool(false)
	}
	return past
}

// evaluateIndex is Pine's history operator: the value offset bars back.
func (vm *statefulVM) evaluateIndex(expression *statefulIndexExpr, scope *statefulScope) (statefulValue, error) {
	back, err := vm.number(expression.index, scope)
	if err != nil {
		return statefulNA(), err
	}
	offset := math.MaxInt32
	if statefulUsable(back) {
		offset = int(math.Min(math.MaxInt32, math.Max(0, math.Trunc(back))))
	}
	switch receiver := expression.receiver.(type) {
	case *statefulIdentifierExpr:
		if cell := receiver.cell.lookup(scope, receiver.name); cell != nil {
			if offset == 0 {
				return cell.value, nil
			}
			at := len(cell.history) - offset
			if at >= 0 && at < len(cell.history) {
				return vm.valueBack(cell.history[at], cell.value), nil
			}
			return vm.valueBack(statefulNA(), cell.value), nil
		}
		if receiver.name == vm.assigningName {
			return statefulNA(), nil // x = nz(x[1]) on the first bar
		}
		if receiver.builtin == builtinUnresolved {
			receiver.resolve()
		}
		if receiver.builtin == builtinVariable {
			return vm.variableBack(receiver.variable, offset), nil
		}
	case *statefulFieldExpr:
		if receiver.member == memberUnresolved {
			vm.resolveMember(receiver, scope)
		}
		if receiver.member == memberVariable {
			return vm.variableBack(receiver.variable, offset), nil
		}
	}
	receiver, err := vm.evaluate(expression.receiver, scope)
	if err != nil {
		return statefulNA(), err
	}
	history := scopeState[statefulExpressionHistory](scope, &expression.state, expression)
	return vm.valueBack(history.at(vm.bar, receiver, offset), receiver), nil
}

func (vm *statefulVM) variableBack(variable pineVariable, offset int) statefulValue {
	if at := vm.bar - offset; at >= 0 && at < len(vm.candles) {
		return variable(vm, at)
	}
	return vm.valueBack(statefulNA(), variable(vm, vm.bar))
}

// statefulExpressionHistory holds the value an indexed expression had on every
// bar: Pine's history operator works on any series expression, for example
// ta.sma(high - low, 10)[1]. The expression is evaluated on every bar it is
// reached, so stateful calls inside it keep their own state.
type statefulExpressionHistory struct{ values []statefulValue }

func (h *statefulExpressionHistory) at(bar int, value statefulValue, offset int) statefulValue {
	for len(h.values) < bar {
		h.values = append(h.values, statefulNA())
	}
	if len(h.values) == bar {
		h.values = append(h.values, value)
	} else {
		h.values[bar] = value
	}
	if at := bar - offset; at >= 0 {
		return h.values[at]
	}
	return statefulNA()
}

// statefulFunctionFit is a function of the script with the expression each of
// its parameters gets from a call, nil for the parameter's default.
type statefulFunctionFit struct {
	function *statefulFunction
	exprs    []statefulExpr
	// sources are the expressions as the script has them, where exprs holds
	// values worked out to choose between functions.
	sources []statefulExpr
	cells   []statefulCellRef
}

func (function *statefulFunction) signature() pineSignature {
	signature := make(pineSignature, len(function.parameters))
	for index, parameter := range function.parameters {
		signature[index] = pineParameter{name: parameter.name, optional: parameter.defaultExp != nil}
	}
	return signature
}

// statefulFunctionRun runs a call of a function of the script. Functions of
// one name differ by their parameters: the first whose types take the values
// of the call is the one it means. receiver is the object of a method call.
func statefulFunctionRun(call *statefulCallExpr, functions []*statefulFunction, receiver *statefulValue) statefulCallRun {
	arguments := call.arguments
	if receiver != nil {
		object := call.callee.(*statefulFieldExpr).receiver
		arguments = append([]statefulCallArgument{{expression: object}}, arguments...)
	}
	sources := arguments
	// With several candidates the arguments are evaluated before one is chosen.
	held := make([]statefulLiteralExpr, len(arguments))
	if len(functions) > 1 || receiver != nil {
		bound := make([]statefulCallArgument, len(arguments))
		for index, argument := range arguments {
			bound[index] = statefulCallArgument{name: argument.name, expression: argument.expression}
			if len(functions) > 1 || index == 0 {
				bound[index].expression = &held[index]
			}
		}
		arguments = bound
	}
	var fits []*statefulFunctionFit
	var problem error
	for _, function := range functions {
		exprs, err := function.signature().bind(call.name, arguments, false)
		if err != nil {
			problem = err
			continue
		}
		original, _ := function.signature().bind(call.name, sources, false)
		fits = append(fits, &statefulFunctionFit{
			function: function, exprs: exprs, sources: original, cells: make([]statefulCellRef, len(exprs)),
		})
	}
	if len(fits) == 0 {
		return statefulCallError("%w", problem)
	}
	first := 0
	if receiver != nil {
		first = 1
	}
	return func(vm *statefulVM, call *statefulCallExpr, scope *statefulScope) (statefulValue, error) {
		if receiver != nil {
			held[0].value = *receiver
		}
		fit := fits[0]
		if len(functions) > 1 {
			for index, argument := range call.arguments {
				value, err := vm.evaluate(argument.expression, scope)
				if err != nil {
					return statefulNA(), err
				}
				held[first+index].value = value
			}
			for _, candidate := range fits {
				if candidate.accepts() {
					fit = candidate
					break
				}
			}
		}
		return vm.callFunction(fit, call, scope)
	}
}

// accepts reports whether the values at hand have the parameters' types.
func (fit *statefulFunctionFit) accepts() bool {
	for index, parameter := range fit.function.parameters {
		if held, ok := fit.exprs[index].(*statefulLiteralExpr); ok && !statefulTypeMatches(parameter.typeName, held.value) {
			return false
		}
	}
	return true
}

func (vm *statefulVM) callFunction(fit *statefulFunctionFit, call *statefulCallExpr, caller *statefulScope) (statefulValue, error) {
	if vm.depth++; vm.depth > maxCallDepth {
		return statefulNA(), errCallDepth
	}
	defer func() { vm.depth-- }()
	local := vm.functionScope(fit, call, caller)
	if err := vm.bindParameters(fit, fit.exprs, local, caller); err != nil {
		return statefulNA(), err
	}
	if fit.function.inline != nil {
		return vm.evaluate(fit.function.inline, local)
	}
	return vm.executeBlock(fit.function.body, local)
}

// functionScope is where a call keeps the function's variables. Each call in
// the source has its own, so two calls never share a history.
func (vm *statefulVM) functionScope(fit *statefulFunctionFit, call *statefulCallExpr, caller *statefulScope) *statefulScope {
	local := scopeState[statefulScope](caller, &call.state, call)
	if local.cells == nil {
		local.parent, local.cells = vm.global, map[string]*statefulCell{}
		local.call, local.caller = call, caller
		vm.functionScopes = append(vm.functionScopes, local)
	}
	local.fit, local.lastBar = fit, vm.bar
	return local
}

func (vm *statefulVM) bindParameters(fit *statefulFunctionFit, exprs []statefulExpr, local, caller *statefulScope) error {
	for index, parameter := range fit.function.parameters {
		expression, scope := exprs[index], caller
		if expression == nil {
			expression, scope = parameter.defaultExp, vm.global
		}
		value, err := vm.evaluate(expression, scope)
		if err != nil {
			return err
		}
		cell := fit.cells[index].ensure(local, parameter.name)
		cell.value, cell.initialized = value, true
	}
	return nil
}

func (vm *statefulVM) constructRecord(typeDef *statefulType, call *statefulCallExpr, scope *statefulScope) (statefulValue, error) {
	values := make([]statefulValue, len(typeDef.fields))
	assigned := make([]bool, len(typeDef.fields))
	nextPositional := 0
	namedSeen := false
	for _, argument := range call.arguments {
		fieldIndex := -1
		if argument.name == "" {
			if namedSeen {
				return statefulNA(), fmt.Errorf("%s.new() positional argument cannot follow a named argument", typeDef.name)
			}
			if nextPositional >= len(typeDef.fields) {
				return statefulNA(), fmt.Errorf("%s.new() received too many arguments", typeDef.name)
			}
			fieldIndex = nextPositional
			nextPositional++
		} else {
			namedSeen = true
			if fieldIndex = typeDef.slot(argument.name); fieldIndex < 0 {
				return statefulNA(), fmt.Errorf("%s.new() has no field %q", typeDef.name, argument.name)
			}
		}
		if assigned[fieldIndex] {
			return statefulNA(), fmt.Errorf("%s.new() field %q was assigned more than once", typeDef.name, typeDef.fields[fieldIndex].name)
		}
		evaluated, err := vm.evaluate(argument.expression, scope)
		if err != nil {
			return statefulNA(), err
		}
		values[fieldIndex], assigned[fieldIndex] = evaluated, true
	}
	for index, field := range typeDef.fields {
		if assigned[index] {
			continue
		}
		values[index] = vm.missingOf(field.typeName)
		if field.defaultExp != nil {
			evaluated, err := vm.evaluate(field.defaultExp, scope)
			if err != nil {
				return statefulNA(), err
			}
			values[index] = evaluated
		}
	}
	return statefulValue{kind: statefulValueRecord, ref: &statefulRecord{typeDef: typeDef, values: values}}, nil
}

// missingOf is what something of a declared type holds before it gets a value.
func (vm *statefulVM) missingOf(typeName string) statefulValue {
	if typeName == "bool" && vm.version >= 6 {
		return statefulBool(false)
	}
	return statefulNA()
}

// copyRecord is Type.copy(object).
func (vm *statefulVM) copyRecord(call *statefulCallExpr, scope *statefulScope) (statefulValue, error) {
	if len(call.arguments) != 1 {
		return statefulNA(), fmt.Errorf("%s() expects one object", call.name)
	}
	value, err := vm.evaluate(call.arguments[0].expression, scope)
	if err != nil {
		return statefulNA(), err
	}
	if record := value.record(); record != nil {
		return copyStatefulRecord(record), nil
	}
	return statefulNA(), nil
}

// copyStatefulRecord is a new object with the same field values. Collections
// and other objects in its fields stay shared.
func copyStatefulRecord(record *statefulRecord) statefulValue {
	return statefulValue{kind: statefulValueRecord, ref: &statefulRecord{
		typeDef: record.typeDef, values: slices.Clone(record.values),
	}}
}
