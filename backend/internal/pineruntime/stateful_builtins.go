package pineruntime

import (
	"fmt"
	"math"
	"slices"
	"strings"
)

// pineBuiltin is a function of the Pine reference as the VM runs it. The
// tables that declare them (taBuiltins, arrayBuiltins, ...) give every function
// its documented parameters once; binding arguments to them, by position, by
// name or as a method, is the same for all.
type pineBuiltin struct {
	// params are the overloads' parameters, in Pine's order. "?" ends an
	// optional one, "..." one that takes all remaining arguments.
	params []string
	run    func(args pineArguments) statefulValue
	// boolean functions never return na in Pine v6.
	boolean bool
	// choose picks the overload from the value of argument decide when the
	// number and names of the arguments fit more than one.
	decide int
	choose func(value statefulValue) int

	overloads []pineSignature
}

type pineSignature []pineParameter

type pineParameter struct {
	name              string
	optional, repeats bool
}

func parsePineSignature(text string) pineSignature {
	words := strings.Fields(text)
	signature := make(pineSignature, len(words))
	for index, word := range words {
		name, repeats := strings.CutSuffix(word, "...")
		name, optional := strings.CutSuffix(name, "?")
		signature[index] = pineParameter{name: name, optional: optional || repeats, repeats: repeats}
	}
	return signature
}

// pineBuiltins is every built-in function by its full name, and pineNamespaces
// the words before the dot of any built-in name.
var (
	pineBuiltins   = map[string]*pineBuiltin{}
	pineNamespaces = map[string]bool{}
)

func init() {
	for _, table := range []map[string]pineBuiltin{
		coreBuiltins, mathBuiltins, taBuiltins, textBuiltins, colorBuiltins, inputBuiltins, timeBuiltins,
		arrayBuiltins, mapBuiltins, matrixBuiltins, drawingBuiltins, plotBuiltins, requestBuiltins,
	} {
		for name, builtin := range table {
			for _, params := range builtin.params {
				builtin.overloads = append(builtin.overloads, parsePineSignature(params))
			}
			pineBuiltins[name] = &builtin
			addPineNamespace(name)
		}
	}
	for name := range pineVariables {
		addPineNamespace(name)
	}
	for namespace := range pineEnums {
		addPineNamespace(namespace + ".")
	}
	for _, namespace := range []string{"color", "display", "math", "dayofweek", "request", "strategy", "ticker", "tile", "footprint", "volume_row"} {
		pineNamespaces[namespace] = true
	}
}

func addPineNamespace(name string) {
	if dot := strings.IndexByte(name, '.'); dot > 0 {
		pineNamespaces[name[:dot]] = true
	}
}

// findPineBuiltin is the function a name stands for. Before Pine v5 functions
// had no namespace: sma() is ta.sma().
func findPineBuiltin(name string) *pineBuiltin {
	if builtin := pineBuiltins[name]; builtin != nil {
		return builtin
	}
	if !strings.Contains(name, ".") {
		for _, namespace := range []string{"ta.", "math.", "str."} {
			if builtin := pineBuiltins[namespace+name]; builtin != nil {
				return builtin
			}
		}
	}
	return nil
}

// pineArguments gives a running built-in the arguments of its call, by their
// index in the parameter list of the overload that was called. Each accessor
// evaluates its argument, so a function reads the ones it uses once. An error
// ends the call: the accessors return na and callBuiltin reports it.
type pineArguments struct {
	vm       *statefulVM
	scope    *statefulScope
	call     *statefulCallExpr
	exprs    []statefulExpr
	overload int
}

func (a pineArguments) fail(format string, values ...any) statefulValue {
	a.vm.fail(fmt.Errorf(format, values...))
	return statefulNA()
}

func (vm *statefulVM) fail(err error) {
	if vm.callError == nil {
		vm.callError = err
	}
}

func (a pineArguments) has(index int) bool { return index < len(a.exprs) && a.exprs[index] != nil }

func (a pineArguments) value(index int) statefulValue {
	if !a.has(index) {
		return statefulNA()
	}
	value, err := a.vm.evaluate(a.exprs[index], a.scope)
	if err != nil {
		a.vm.fail(err)
		return statefulNA()
	}
	return value
}

func (a pineArguments) number(index int) float64 {
	if !a.has(index) {
		return math.NaN()
	}
	value, err := a.vm.number(a.exprs[index], a.scope)
	if err != nil {
		a.vm.fail(err)
		return math.NaN()
	}
	return value
}

func (a pineArguments) numberOr(index int, fallback float64) float64 {
	if value := a.number(index); statefulUsable(value) {
		return value
	}
	return fallback
}

// integer is a whole-number argument, fallback when it is absent or na.
func (a pineArguments) integer(index, fallback int) int {
	if value := a.number(index); statefulUsable(value) {
		return int(math.Round(value))
	}
	return fallback
}

// length is the number of bars a function looks at. ok is false when it is na.
func (a pineArguments) length(index int) (length int, ok bool) {
	value := a.number(index)
	if !statefulUsable(value) {
		return 1, false
	}
	length = int(math.Round(value))
	if length <= 0 {
		a.fail("%s() length must be greater than zero", a.call.name)
		return 1, false
	}
	return length, true
}

func (a pineArguments) flag(index int, fallback bool) bool {
	if !a.has(index) {
		return fallback
	}
	value := a.value(index)
	if statefulIsNA(value) {
		return fallback
	}
	return statefulTruthy(value)
}

// condition is an argument that decides something: Pine v6 wants a bool there.
func (a pineArguments) condition(index int) bool {
	if !a.has(index) {
		return false
	}
	truthy, err := a.vm.condition(a.exprs[index], a.scope)
	if err != nil {
		a.vm.fail(err)
	}
	return truthy
}

func (a pineArguments) text(index int, fallback string) string {
	if !a.has(index) {
		return fallback
	}
	value := a.value(index)
	if statefulIsNA(value) {
		return fallback
	}
	if text := statefulValueText(value, ""); text != "" {
		return text
	}
	return fallback
}

// color is a colour argument: fallback when absent, "transparent" when na.
func (a pineArguments) color(index int, fallback string) string {
	if !a.has(index) {
		return fallback
	}
	value := a.value(index)
	if statefulIsNA(value) {
		return "transparent"
	}
	if color := statefulColorText(value); color != "" {
		return color
	}
	return fallback
}

func (a pineArguments) array(index int) *statefulArray {
	array := a.value(index).array()
	if array == nil {
		a.fail("%s() expects an array, got na", a.call.name)
		return &statefulArray{}
	}
	return array
}

func (a pineArguments) record(index int, typeDef *statefulType) *statefulRecord {
	if record := a.value(index).record(); record != nil && record.typeDef == typeDef {
		return record
	}
	return nil
}

func statefulTuple(values ...statefulValue) statefulValue {
	return statefulValue{kind: statefulValueTuple, ref: values}
}

func statefulNumbers(values ...float64) statefulValue {
	items := make([]statefulValue, len(values))
	for index, value := range values {
		items[index] = statefulNumberOrNA(value)
	}
	return statefulValue{kind: statefulValueTuple, ref: items}
}

func statefulNumberOrNA(value float64) statefulValue {
	if !statefulUsable(value) {
		return statefulNA()
	}
	return statefulNumber(value)
}

func statefulArrayOf(elementType string, values []statefulValue) statefulValue {
	return statefulValue{kind: statefulValueArray, ref: &statefulArray{elementType: elementType, values: values}}
}

// callState is what the call keeps between bars, one T per scope that runs it.
func callState[T any](a pineArguments) *T {
	return scopeState[T](a.scope, &a.call.state, a.call)
}

// statefulStateRef remembers the state a place in the script had in the scope
// that ran it last.
type statefulStateRef struct {
	scope *statefulScope
	state any
}

func scopeState[T any](scope *statefulScope, ref *statefulStateRef, key any) *T {
	if ref.scope == scope {
		return ref.state.(*T)
	}
	state, _ := scope.states[key].(*T)
	if state == nil {
		state = new(T)
		if scope.states == nil {
			scope.states = map[any]any{}
		}
		scope.states[key] = state
	}
	*ref = statefulStateRef{scope: scope, state: state}
	return state
}

// barState is a state that moves once per bar. A loop may run its call several
// times on one bar: each run then starts from the state the bar began with.
type barState[T any] struct {
	bar             int // counted from 1, 0 before the first call
	before, current T
}

func (s *barState[T]) at(bar int) *T {
	if s.bar != bar+1 {
		s.before, s.bar = s.current, bar+1
	} else {
		s.current = s.before
	}
	return &s.current
}

// pineBinding is a call matched to the overloads it fits: per overload the
// argument of each parameter, nil when the overload does not fit.
type pineBinding struct {
	builtin *pineBuiltin
	exprs   [][]statefulExpr
	only    int
	// held is the receiver of a method.
	held *statefulLiteralExpr
	// decided holds the value of the argument that decides on an overload, which
	// decider is (nil: the receiver).
	decided *statefulLiteralExpr
	decider statefulExpr
}

// bindPineCall matches the call's arguments to the parameters of a built-in.
// The receiver of a method call is the first argument.
func bindPineCall(builtin *pineBuiltin, call *statefulCallExpr, version int, method bool) (*pineBinding, error) {
	arguments := call.arguments
	binding := &pineBinding{builtin: builtin, only: -1}
	if method {
		binding.held = &statefulLiteralExpr{}
		arguments = append([]statefulCallArgument{{expression: binding.held}}, arguments...)
	}
	binding.exprs = make([][]statefulExpr, len(builtin.overloads))
	var problem error
	fits := 0
	fit := func(lenient bool) {
		for index, signature := range builtin.overloads {
			exprs, err := signature.bind(call.name, arguments, lenient)
			if err != nil {
				if problem == nil {
					problem = err
				}
				continue
			}
			binding.exprs[index] = exprs
			binding.only = index
			fits++
		}
	}
	fit(false)
	if fits == 0 && version < 5 {
		// Pine v4 had parameters that no longer exist.
		fit(true)
	}
	if fits == 0 {
		return nil, problem
	}
	if fits > 1 {
		binding.decide()
	}
	return binding, nil
}

// decide prepares the choice between the overloads by the value of an argument.
// The argument runs once: the overloads read its value from decided.
func (binding *pineBinding) decide() {
	at := binding.builtin.decide
	fitting := slices.IndexFunc(binding.exprs, func(exprs []statefulExpr) bool { return at < len(exprs) && exprs[at] != nil })
	if fitting < 0 || binding.builtin.choose == nil {
		binding.only = slices.IndexFunc(binding.exprs, func(exprs []statefulExpr) bool { return exprs != nil })
		return
	}
	binding.only = -1
	decider := binding.exprs[fitting][at]
	if decider == statefulExpr(binding.held) {
		binding.decided = binding.held
		return
	}
	binding.decider, binding.decided = decider, &statefulLiteralExpr{}
	for _, exprs := range binding.exprs {
		for index, expr := range exprs {
			if expr == decider {
				exprs[index] = binding.decided
			}
		}
	}
}

// bind gives each parameter its argument. lenient drops the arguments that have
// no parameter.
func (signature pineSignature) bind(name string, arguments []statefulCallArgument, lenient bool) ([]statefulExpr, error) {
	exprs := make([]statefulExpr, 0, max(len(signature), len(arguments)))
	repeats := len(signature) > 0 && signature[len(signature)-1].repeats
	for _, argument := range arguments {
		if argument.name != "" {
			continue
		}
		if len(exprs) == len(signature) && !repeats {
			if lenient {
				break
			}
			return nil, fmt.Errorf("%s() has too many arguments", name)
		}
		exprs = append(exprs, argument.expression)
	}
	for len(exprs) < len(signature) {
		exprs = append(exprs, nil)
	}
	for _, argument := range arguments {
		if argument.name == "" {
			continue
		}
		at := slices.IndexFunc(signature, func(p pineParameter) bool { return p.name == argument.name })
		if at < 0 {
			if lenient {
				continue
			}
			return nil, fmt.Errorf("%s() has no argument %q", name, argument.name)
		}
		if exprs[at] != nil {
			return nil, fmt.Errorf("%s() argument %q is given twice", name, argument.name)
		}
		exprs[at] = argument.expression
	}
	for index, parameter := range signature {
		if !parameter.optional && exprs[index] == nil {
			return nil, fmt.Errorf("%s() is missing its argument %q", name, parameter.name)
		}
	}
	return exprs, nil
}

func (binding *pineBinding) run(vm *statefulVM, call *statefulCallExpr, scope *statefulScope) (statefulValue, error) {
	args := pineArguments{vm: vm, scope: scope, call: call, overload: binding.only}
	if args.overload < 0 {
		if binding.decider != nil {
			value, err := vm.evaluate(binding.decider, scope)
			if err != nil {
				return statefulNA(), err
			}
			binding.decided.value = value
		}
		args.overload = binding.builtin.choose(binding.decided.value)
		if binding.exprs[args.overload] == nil {
			return statefulNA(), fmt.Errorf("%s() does not take these arguments", call.name)
		}
	}
	args.exprs = binding.exprs[args.overload]
	value := binding.builtin.run(args)
	if value.kind == statefulValueString && len(value.text) > maxPineText {
		vm.fail(errTextLength)
	}
	if vm.callError != nil {
		err := vm.callError
		vm.callError = nil
		return statefulNA(), err
	}
	return value, nil
}

// statefulCallRun evaluates a call expression on the VM's current bar.
type statefulCallRun func(vm *statefulVM, call *statefulCallExpr, scope *statefulScope) (statefulValue, error)

func (vm *statefulVM) evaluateCall(call *statefulCallExpr, scope *statefulScope) (statefulValue, error) {
	if call.run == nil {
		call.run = vm.callRun(call, scope)
	}
	return call.run(vm, call, scope)
}

func statefulCallError(format string, values ...any) statefulCallRun {
	err := fmt.Errorf(format, values...)
	return func(*statefulVM, *statefulCallExpr, *statefulScope) (statefulValue, error) {
		return statefulNA(), err
	}
}

// callRun finds what a call's name stands for: a type's constructor, a function
// of the script, a built-in or a method of a runtime value.
func (vm *statefulVM) callRun(call *statefulCallExpr, scope *statefulScope) statefulCallRun {
	name := call.name
	if dot := strings.LastIndexByte(name, '.'); dot > 0 {
		if typeDef := vm.program.types[name[:dot]]; typeDef != nil && (name[dot+1:] == "new" || name[dot+1:] == "copy") {
			if name[dot+1:] == "copy" {
				return (*statefulVM).copyRecord
			}
			return func(vm *statefulVM, call *statefulCallExpr, scope *statefulScope) (statefulValue, error) {
				return vm.constructRecord(typeDef, call, scope)
			}
		}
	}
	field, isField := call.callee.(*statefulFieldExpr)
	if !isField {
		if functions := vm.program.functions[name]; functions != nil {
			return statefulFunctionRun(call, functions, nil)
		}
	}
	// value().sum() is a method of what value() gives, not the old sum().
	if builtin := findPineBuiltin(name); builtin != nil && (!isField || strings.Contains(name, ".")) {
		binding, err := bindPineCall(builtin, call, vm.version, false)
		if err != nil {
			return statefulCallError("%w", err)
		}
		return binding.run
	}
	if reason := unsupportedPineCall(name); reason != "" {
		return statefulCallError("%s", reason)
	}
	if !isField {
		return statefulCallError("unknown function %s()", name)
	}
	variable, _, _ := cutLast(name, ".") // label.all.size()
	if root := statefulRootIdentifier(field); root != nil && pineNamespaces[root.name] && pineVariables[variable] == nil && root.cell.lookup(scope, root.name) == nil {
		return statefulCallError("unknown function %s()", name)
	}
	return (&statefulMethodCall{field: field, functions: vm.program.methods[field.name], bindings: map[string]*pineBinding{}}).run
}

// cutLast slices text around the last separator.
func cutLast(text, separator string) (before, after string, found bool) {
	if at := strings.LastIndex(text, separator); at >= 0 {
		return text[:at], text[at+len(separator):], true
	}
	return text, "", false
}

func statefulRootIdentifier(expression statefulExpr) *statefulIdentifierExpr {
	for {
		switch value := expression.(type) {
		case *statefulIdentifierExpr:
			return value
		case *statefulFieldExpr:
			expression = value.receiver
		default:
			return nil
		}
	}
}

// unsupportedPineCall explains the parts of Pine this runtime does not have.
func unsupportedPineCall(name string) string {
	namespace, _, _ := strings.Cut(name, ".")
	switch {
	case namespace == "strategy":
		return name + "() needs the strategy tester, which is not supported"
	case namespace == "ticker":
		return name + "() needs data of other chart types, which is not supported"
	case namespace == "request":
		return name + "() needs data this platform does not have"
	case namespace == "tile", namespace == "footprint", namespace == "volume_row":
		return name + "() is not supported"
	case name == "bgcolor", name == "barcolor", name == "plotcandle", name == "plotbar":
		return name + "() is not drawn on this chart yet"
	}
	return ""
}

// statefulMethodCall is receiver.name(...): a method of the script or the
// built-in of the receiver's type.
type statefulMethodCall struct {
	field *statefulFieldExpr
	// functions are the script's own methods of this name.
	functions []*statefulFunction
	// bindings are the built-ins found so far, by namespace.
	bindings  map[string]*pineBinding
	namespace string
	binding   *pineBinding
	methods   statefulCallRun
	receiver  statefulValue
}

func (m *statefulMethodCall) run(vm *statefulVM, call *statefulCallExpr, scope *statefulScope) (statefulValue, error) {
	receiver, err := vm.evaluate(m.field.receiver, scope)
	if err != nil {
		return statefulNA(), err
	}
	name := m.field.name
	// Loops read arrays element by element.
	if name == "get" && receiver.kind == statefulValueArray && len(call.arguments) == 1 && m.functions == nil {
		index, err := vm.number(call.arguments[0].expression, scope)
		if err != nil {
			return statefulNA(), err
		}
		return receiver.array().at(index)
	}
	for _, function := range m.functions {
		if len(function.parameters) > 0 && statefulTypeMatches(function.parameters[0].typeName, receiver) {
			if m.methods == nil {
				m.methods = statefulFunctionRun(call, m.functions, &m.receiver)
			}
			m.receiver = receiver
			return m.methods(vm, call, scope)
		}
	}
	namespace := statefulValueNamespace(receiver)
	if m.binding == nil || m.namespace != namespace {
		binding := m.bindings[namespace]
		if binding == nil {
			if record := receiver.record(); record != nil && name == "copy" {
				return copyStatefulRecord(record), nil
			}
			builtin := pineBuiltins[namespace+"."+name]
			if builtin == nil {
				if receiver.kind == statefulValueNA {
					return statefulNA(), fmt.Errorf("cannot call %s() on na", name)
				}
				return statefulNA(), fmt.Errorf("%s has no method %s()", statefulKindName(receiver.kind), name)
			}
			if binding, err = bindPineCall(builtin, call, vm.version, true); err != nil {
				return statefulNA(), err
			}
			m.bindings[namespace] = binding
		}
		m.binding, m.namespace = binding, namespace
	}
	m.binding.held.value = receiver
	return m.binding.run(vm, call, scope)
}

// statefulValueNamespace is where the built-in methods of a value live.
func statefulValueNamespace(value statefulValue) string {
	switch value.kind {
	case statefulValueArray:
		return "array"
	case statefulValueMap:
		return "map"
	case statefulValueMatrix:
		return "matrix"
	case statefulValueObject:
		return string(value.object().kind)
	case statefulValueRecord:
		return value.record().typeDef.name
	}
	return ""
}

// statefulTypeMatches reports whether a value can be an argument of a declared
// type. na fits every type, and so does a parameter without one.
func statefulTypeMatches(typeName string, value statefulValue) bool {
	if typeName == "" || value.kind == statefulValueNA {
		return true
	}
	switch value.kind {
	case statefulValueNumber:
		return typeName == "int" || typeName == "float"
	case statefulValueBool:
		return typeName == "bool"
	case statefulValueString:
		return typeName == "string"
	case statefulValueColor:
		return typeName == "color"
	case statefulValueArray:
		return typeName == "array" || strings.HasPrefix(typeName, "array<") || strings.HasSuffix(typeName, "[]")
	case statefulValueMap:
		return typeName == "map" || strings.HasPrefix(typeName, "map<")
	case statefulValueMatrix:
		return typeName == "matrix" || strings.HasPrefix(typeName, "matrix<")
	case statefulValueRecord:
		return typeName == value.record().typeDef.name
	case statefulValueEnum:
		return typeName == value.enum().enum.name
	case statefulValueObject:
		return typeName == string(value.object().kind)
	}
	return true
}
