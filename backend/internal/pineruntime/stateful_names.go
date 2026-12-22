package pineruntime

import (
	"fmt"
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
		// A comparison with na is false, also "not equal".
		return statefulBool(!statefulIsNA(left) && !statefulIsNA(right) && !statefulEqual(left, right)), nil
	case operatorAnd:
		return statefulBool(statefulTruthy(left) && statefulTruthy(right)), nil
	case operatorOr:
		return statefulBool(statefulTruthy(left) || statefulTruthy(right)), nil
	case operatorAdd:
		if left.kind == statefulValueString || left.kind == statefulValueColor || right.kind == statefulValueString || right.kind == statefulValueColor {
			joined := statefulValueText(left, "") + statefulValueText(right, "")
			if len(joined) > maxPineText {
				return statefulNA(), errTextLength
			}
			return statefulString(joined), nil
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
	builtinConstant
	builtinVariable
)

// resolve finds what the name is in Pine itself.
func (identifier *statefulIdentifierExpr) resolve() {
	if constant, ok := pineConstant(identifier.name); ok {
		identifier.builtin, identifier.constant = builtinConstant, constant
	} else if variable := pineVariables[identifier.name]; variable != nil {
		identifier.builtin, identifier.variable = builtinVariable, variable
	} else {
		identifier.builtin = builtinUnknown
	}
}

func (vm *statefulVM) resolveIdentifier(identifier *statefulIdentifierExpr, scope *statefulScope) (statefulValue, error) {
	if cell := identifier.cell.lookup(scope, identifier.name); cell != nil && cell.initialized {
		return cell.value, nil
	}
	if identifier.builtin == builtinUnresolved {
		identifier.resolve()
	}
	switch identifier.builtin {
	case builtinConstant:
		return identifier.constant, nil
	case builtinVariable:
		if vm.bar < 0 || vm.bar >= len(vm.candles) {
			return statefulNA(), nil
		}
		return identifier.variable(vm, vm.bar), nil
	default:
		return statefulNA(), fmt.Errorf("unknown identifier %q", identifier.sourceName())
	}
}

// sourceName is the name as the script spells it.
func (identifier *statefulIdentifierExpr) sourceName() string {
	return statefulSourceName(identifier.name)
}

// statefulSourceName drops the mark the parser gives a name of an inner block
// that an outer one has too.
func statefulSourceName(name string) string {
	name, _, _ = strings.Cut(name, "#")
	return name
}

// statefulMember is what a member access means from its name alone.
type statefulMember uint8

const (
	memberUnresolved statefulMember = iota
	// memberOfValue reads a field of the receiver's value.
	memberOfValue
	memberConstant
	memberVariable
	memberUnknown
)

// resolveMember decides whether a.b is a name of Pine, a member of an enum or a
// field of the script's own variable a.
func (vm *statefulVM) resolveMember(expression *statefulFieldExpr, scope *statefulScope) {
	expression.member = memberOfValue
	root := statefulRootIdentifier(expression)
	if root == nil || root.cell.lookup(scope, root.name) != nil {
		return
	}
	if enum := vm.program.enums[root.name]; enum != nil {
		if member := enum.member(expression.name); member != nil && expression.receiver == statefulExpr(root) {
			expression.member, expression.constant = memberConstant, statefulEnumValue(member)
			return
		}
	}
	if constant, ok := pineConstant(expression.qualified); ok {
		expression.member, expression.constant = memberConstant, constant
	} else if variable := pineVariables[expression.qualified]; variable != nil {
		expression.member, expression.variable = memberVariable, variable
	} else if pineNamespaces[root.name] {
		expression.member = memberUnknown
	}
}

func (vm *statefulVM) evaluateField(expression *statefulFieldExpr, scope *statefulScope) (statefulValue, error) {
	if expression.member == memberUnresolved {
		vm.resolveMember(expression, scope)
	}
	switch expression.member {
	case memberConstant:
		return expression.constant, nil
	case memberVariable:
		return expression.variable(vm, vm.bar), nil
	case memberUnknown:
		return statefulNA(), fmt.Errorf("unknown identifier %q", expression.qualified)
	}
	field, err := vm.fieldTarget(expression, scope)
	if err != nil {
		return statefulNA(), err
	}
	if field == nil {
		return statefulNA(), fmt.Errorf("cannot access field %s", expression.name)
	}
	return *field, nil
}

// fieldTarget points at the field of the object the receiver refers to. It is
// nil when the receiver is not an object.
func (vm *statefulVM) fieldTarget(expression *statefulFieldExpr, scope *statefulScope) (*statefulValue, error) {
	if field, err := vm.recordField(expression, scope); err != nil || field != nil {
		return field, err
	}
	receiver, err := vm.evaluate(expression.receiver, scope)
	if err != nil {
		return nil, err
	}
	if record := receiver.record(); record != nil {
		return expression.fieldOf(record)
	}
	if receiver.kind == statefulValueNA {
		return nil, fmt.Errorf("cannot access field %s of na", expression.name)
	}
	return nil, nil
}

// recordField points at the field when the receiver is a variable that holds a
// record, the common case in a loop. It is nil for anything else.
func (vm *statefulVM) recordField(expression *statefulFieldExpr, scope *statefulScope) (*statefulValue, error) {
	if expression.member == memberUnresolved {
		vm.resolveMember(expression, scope)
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

func (enum *statefulEnum) member(name string) *statefulEnumMember {
	for _, member := range enum.members {
		if member.name == name {
			return member
		}
	}
	return nil
}

func statefulEnumValue(member *statefulEnumMember) statefulValue {
	return statefulValue{kind: statefulValueEnum, text: member.title, ref: member}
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
