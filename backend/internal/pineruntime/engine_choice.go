package pineruntime

import (
	"fmt"
	"strings"
	"sync"
)

// Two engines run Pine scripts. The virtual machine (statefulVM) executes a
// script bar by bar, as TradingView does, and has the whole language. The
// vector evaluator calculates each line of a script for all bars at once. It is
// several times faster, but only right for scripts whose lines can be taken one
// after the other. needsVirtualMachine reads a script's syntax tree and leaves
// to the vector evaluator what is known to give the same result there.

// vectorFunctions are the functions of the vector evaluator with the arguments
// it understands, written like pineBuiltin.params.
var vectorFunctions = func() map[string][]pineSignature {
	table := map[string][]string{
		"na":              {"x"},
		"nz":              {"source replacement?"},
		"color.new":       {"color transp"},
		"color":           {"x transp"},
		"color.rgb":       {"red green blue transp?"},
		"str.tostring":    {"value format?"},
		"str.format":      {"formatString arg..."},
		"str.format_time": {"time format? timezone?"},
		"math.max":        {"number..."},
		"math.min":        {"number..."},
		"math.round":      {"number precision?"},
		"math.abs":        {"number"},
		"ta.vwap":         {"source"},
		"ta.change":       {"source length?"},
		"ta.crossover":    {"source1 source2"},
		"ta.crossunder":   {"source1 source2"},
		"ta.pivothigh":    {"source leftbars rightbars", "leftbars rightbars"},
		"ta.pivotlow":     {"source leftbars rightbars", "leftbars rightbars"},
		"time":            {"timeframe"},
	}
	for _, name := range strings.Fields("sma ema rma wma hma vwma rsi") {
		table["ta."+name] = []string{"source length"}
	}
	for name := range pineUnaryMath {
		if strings.Contains(name, ".") && table[name] == nil {
			table[name] = []string{"number"}
		}
	}
	functions := make(map[string][]pineSignature, len(table))
	for name, overloads := range table {
		for _, parameters := range overloads {
			functions[name] = append(functions[name], parsePineSignature(parameters))
		}
	}
	return functions
}()

// vectorOnceParameters are read once instead of on every bar.
var vectorOnceParameters = wordSet("length leftbars rightbars transp timeframe timezone")

// vectorNames are the built-in variables of the vector evaluator. The value of
// the ones in vectorBarNames depends on where the bar is on the chart, the
// others' on the bar alone.
var (
	vectorNames = wordSet("open high low close volume time hl2 hlc3 ohlc4 hlcc4 " +
		"timeframe.period syminfo.mintick syminfo.timezone syminfo.type syminfo.tickerid")
	vectorFixedNames = wordSet("timeframe.period syminfo.mintick syminfo.timezone syminfo.type syminfo.tickerid last_bar_index last_bar_time")
	vectorBarNames   = wordSet("bar_index last_bar_index last_bar_time barstate.islast barstate.isfirst barstate.isconfirmed barstate.ishistory barstate.isrealtime")
	vectorInputs     = wordSet("input input.int input.float input.source input.bool input.color input.string input.text_area input.timeframe input.symbol input.session")
)

// vectorOutputs are the arguments the vector evaluator reads of each output
// call. It takes the ones in vectorSpelledArguments from the source as they are
// spelled, so they have to be literals or constants.
var vectorOutputs = map[string]map[string]bool{
	"plot":      wordSet("series title color linewidth style trackprice histbase join editable display format precision transp linestyle force_overlay"),
	"hline":     wordSet("price title color linestyle linewidth editable"),
	"fill":      wordSet("plot1 plot2 hline1 hline2 color title transp editable"),
	"line.new":  wordSet("x1 y1 x2 y2 xloc extend color style width force_overlay"),
	"box.new":   wordSet("left top right bottom border_color border_width border_style extend xloc bgcolor text text_size text_color text_halign text_valign text_wrap text_font_family text_formatting force_overlay"),
	"label.new": wordSet("x y text xloc color style textcolor size textalign tooltip text_font_family text_formatting force_overlay"),
	"table.new": wordSet("position columns rows bgcolor frame_color frame_width border_color border_width force_overlay"),
	"table.cell": wordSet("table_id column row text width height text_color text_halign text_valign text_size bgcolor tooltip " +
		"text_font_family text_formatting"),
}

var vectorSpelledArguments = wordSet("title linewidth style linestyle transp editable xloc extend border_style " +
	"text_size text_halign text_valign text_wrap text_font_family text_formatting size textalign position")

// vectorSetters are the changes of a drawing the vector evaluator applies, by
// the parameter of its constructor.
var vectorSetters = map[string]map[string]bool{
	"line":  wordSet("x1 x2 y1 y2 extend color style width"),
	"box":   wordSet("left right top bottom bgcolor border_color border_width border_style extend text text_color text_size text_halign text_valign text_wrap text_font_family text_formatting"),
	"label": wordSet("xy text color textcolor tooltip style"),
}

func wordSet(words string) map[string]bool {
	set := map[string]bool{}
	for _, word := range strings.Fields(words) {
		set[word] = true
	}
	return set
}

// engineChoices remembers the answer for the scripts in use: an indicator is
// compiled again for every chart, timeframe and new bar.
var engineChoices = struct {
	sync.Mutex
	reasons map[string]string
}{reasons: map[string]string{}}

const maxEngineChoices = 512

// needsVirtualMachine is what keeps a script from the vector evaluator, or "".
// A script the parser cannot read stays with the vector evaluator, which reports
// its errors by line and draws the rest.
func needsVirtualMachine(source string, version int) string {
	engineChoices.Lock()
	reason, known := engineChoices.reasons[engineKey(source, version)]
	engineChoices.Unlock()
	if known {
		return reason
	}
	if program, err := parseStatefulProgram(source); err == nil {
		reason = vectorObstacle(program, version)
	}
	rememberEngine(source, version, reason)
	return reason
}

func rememberEngine(source string, version int, reason string) {
	engineChoices.Lock()
	defer engineChoices.Unlock()
	if len(engineChoices.reasons) >= maxEngineChoices {
		clear(engineChoices.reasons)
	}
	engineChoices.reasons[engineKey(source, version)] = reason
}

func engineKey(source string, version int) string { return fmt.Sprintf("%d\n%s", version, source) }

// vectorValue is what is known of a value without running the script.
type vectorValue uint8

const (
	// vectorSeries may differ from bar to bar.
	vectorSeries vectorValue = iota
	// vectorFixed is the same on all bars: literals and inputs.
	vectorFixed
	// vectorHandle is a plot, a level or a drawing.
	vectorHandle
)

type vectorVariable struct {
	value vectorValue
	// persistent variables are declared with var.
	persistent bool
	// assigned is the last top-level statement that gives it a value, and
	// assignments their number.
	assigned, assignments int
	// created is the branch a drawing is created in, nil at the top level.
	created []statefulStmt
	setters map[string]bool
}

type vectorCheck struct {
	program   *statefulProgram
	version   int
	variables map[string]*vectorVariable
	// statement is the top-level statement being read.
	statement int
	// branch is the if body being read.
	branch []statefulStmt
	// conditional is set where Pine does not calculate on every bar, single
	// where the vector evaluator sees one bar at a time.
	conditional, single bool
	// self is the variable whose own history its assignment reads.
	self   string
	tables int
	depth  int
	reason string
}

// vectorObstacle is the first thing in the script that the vector evaluator
// does not calculate as Pine does.
func vectorObstacle(program *statefulProgram, version int) string {
	check := &vectorCheck{program: program, version: version, variables: map[string]*vectorVariable{}}
	if len(program.types) > 1 || len(program.enums) > 0 || len(program.methods) > 0 {
		return "types"
	}
	for index, statement := range program.statements {
		if assign, ok := statement.(*statefulAssignStmt); ok && assign.field == nil {
			for _, name := range assign.targets {
				variable := check.variables[name]
				if variable == nil {
					variable = &vectorVariable{persistent: assign.persistent, setters: map[string]bool{}}
					check.variables[name] = variable
				}
				variable.assigned = index
				variable.assignments++
			}
		}
	}
	declared := check.variables
	check.variables = map[string]*vectorVariable{}
	for index, statement := range program.statements {
		check.statement = index
		if assign, ok := statement.(*statefulAssignStmt); ok {
			check.assignment(assign, declared)
		} else {
			check.action(statement)
		}
		if check.reason != "" {
			return fmt.Sprintf("line %d: %s", statement.lineNumber(), check.reason)
		}
	}
	return ""
}

func (c *vectorCheck) fail(format string, values ...any) vectorValue {
	if c.reason == "" {
		c.reason = fmt.Sprintf(format, values...)
	}
	return vectorSeries
}

// assignment checks a top-level name = value or name := value.
func (c *vectorCheck) assignment(statement *statefulAssignStmt, declared map[string]*vectorVariable) {
	if statement.field != nil || len(statement.targets) != 1 {
		c.fail("assignment of several values")
		return
	}
	name := statement.targets[0]
	variable := declared[name]
	call, _ := statement.expression.(*statefulCallExpr)
	switch {
	case call != nil && vectorOutputs[call.name] != nil && call.name != "table.cell" && call.name != "fill":
		if variable.assignments > 1 || statement.op != "=" {
			c.fail("%s holds several drawings", name)
		}
		c.output(call)
		variable.value = vectorHandle
	case variable.persistent:
		// Its value comes from an earlier bar, except where that is only na
		// until a drawing is created.
		if !vectorIsNA(statement.expression) || variable.assignments > 1 {
			c.fail("%s keeps its value between bars", name)
		}
		variable.value = vectorHandle
	case call != nil && vectorInputs[call.name]:
		variable.value = c.input(call)
	case vectorIsNA(statement.expression) && variable.assignments == 1:
		// A drawing's handle or a number that is always na.
		variable.value = vectorHandle
	default:
		if block, ok := statement.expression.(*statefulBlockExpr); ok {
			if _, ok := block.statement.(*statefulSwitchStmt); ok {
				c.fail("a switch")
			}
		}
		value := c.assigned(name, variable, statement)
		if variable.assignments > 1 {
			value = vectorSeries
		}
		variable.value = value
	}
	c.variables[name] = variable
}

func (c *vectorCheck) assigned(name string, variable *vectorVariable, statement *statefulAssignStmt) vectorValue {
	history, plain, constant := false, false, false
	walkStateful(statement.expression, func(node any) bool {
		switch part := node.(type) {
		case *statefulIndexExpr:
			if identifier, ok := part.receiver.(*statefulIdentifierExpr); ok && identifier.name == name {
				history = true
				return false
			}
		case *statefulIdentifierExpr:
			plain = plain || part.name == name
			constant = constant || namedColors[part.name] != ""
		case *statefulFieldExpr:
			constant = constant || namedColors[part.qualified] != ""
		case *statefulLiteralExpr:
			constant = constant || part.value.kind == statefulValueString || part.value.kind == statefulValueColor
		}
		return true
	})
	if history {
		if plain || constant || statement.op != "=" && statement.op != ":=" || c.statement != variable.assigned {
			return c.fail("%s is calculated from its own past", name)
		}
		c.self, c.single = name, true
		defer func() { c.self, c.single = "", false }()
	}
	return c.expression(statement.expression)
}

func vectorIsNA(expression statefulExpr) bool {
	identifier, ok := expression.(*statefulIdentifierExpr)
	return ok && identifier.name == "na"
}

// action checks a statement that is not an assignment.
func (c *vectorCheck) action(statement statefulStmt) {
	switch value := statement.(type) {
	case *statefulNoopStmt:
	case *statefulExprStmt:
		call, ok := value.expression.(*statefulCallExpr)
		if !ok {
			c.fail("a value that is not used")
			return
		}
		c.output(call)
	case *statefulIfStmt:
		c.branches(value)
	default:
		c.fail("%T", statement)
	}
}

// branches checks an if that creates or changes drawings.
func (c *vectorCheck) branches(statement *statefulIfStmt) {
	outer, conditional := c.branch, c.conditional
	defer func() { c.branch, c.conditional = outer, conditional }()
	last := false
	for index, branch := range statement.branches {
		if handle := vectorGuard(branch.condition); handle != "" && len(statement.branches) == 1 && len(statement.other) == 0 && outer == nil {
			c.guarded(handle, branch.body)
			return
		}
		c.conditional = conditional || index > 0
		c.expression(branch.condition)
		c.conditional = true
		last = index == 0 && vectorOnLastBar(branch.condition)
		c.body(branch.body, last)
	}
	c.body(statement.other, false)
}

func (c *vectorCheck) body(statements []statefulStmt, onLastBar bool) {
	for _, statement := range statements {
		c.branch = statements
		switch value := statement.(type) {
		case *statefulAssignStmt:
			call, _ := value.expression.(*statefulCallExpr)
			if value.field != nil || len(value.targets) != 1 || call == nil || !strings.HasSuffix(call.name, ".new") || vectorOutputs[call.name] == nil {
				c.fail("an assignment inside if")
				return
			}
			handle := c.variables[value.targets[0]]
			if handle == nil || handle.value != vectorHandle || handle.created != nil {
				c.fail("%s holds several drawings", value.targets[0])
				return
			}
			handle.created = statements
			c.output(call)
		case *statefulExprStmt:
			call, _ := value.expression.(*statefulCallExpr)
			if call == nil || call.name == "table.cell" && !onLastBar || strings.Contains(call.name, ".set_") {
				c.fail("a change of a drawing inside if")
				return
			}
			c.output(call)
		case *statefulIfStmt:
			c.branches(value)
		default:
			c.fail("%T inside if", statement)
		}
		if c.reason != "" {
			return
		}
	}
}

// vectorGuard is the drawing of if not na(drawing).
func vectorGuard(condition statefulExpr) string {
	negation, ok := condition.(*statefulUnaryExpr)
	if !ok || negation.operator != "not" {
		return ""
	}
	call, ok := negation.value.(*statefulCallExpr)
	if !ok || call.name != "na" || len(call.arguments) != 1 {
		return ""
	}
	identifier, _ := call.arguments[0].expression.(*statefulIdentifierExpr)
	if identifier == nil {
		return ""
	}
	return identifier.name
}

// vectorOnLastBar reports a condition that holds on no bar but the last one.
func vectorOnLastBar(condition statefulExpr) bool {
	switch value := condition.(type) {
	case *statefulBinaryExpr:
		return value.operator == operatorAnd && (vectorOnLastBar(value.left) || vectorOnLastBar(value.right))
	case *statefulFieldExpr:
		return value.qualified == "barstate.islast"
	}
	return false
}

// guarded checks the changes made to drawings that exist, on every bar.
func (c *vectorCheck) guarded(guard string, statements []statefulStmt) {
	handle := c.variables[guard]
	for _, statement := range statements {
		value, _ := statement.(*statefulExprStmt)
		if value == nil || handle == nil || handle.value != vectorHandle {
			c.fail("if not na(%s)", guard)
			return
		}
		call, _ := value.expression.(*statefulCallExpr)
		if call == nil || !c.setter(call, handle) {
			c.fail("if not na(%s)", guard)
			return
		}
	}
}

// setter checks drawing.set_x(handle, value). guard is a drawing that exists
// when the statement runs.
func (c *vectorCheck) setter(call *statefulCallExpr, guard *vectorVariable) bool {
	kind, method, ok := strings.Cut(call.name, ".set_")
	if !ok || !vectorSetters[kind][method] || len(call.arguments) < 2 {
		return false
	}
	identifier, _ := call.arguments[0].expression.(*statefulIdentifierExpr)
	if identifier == nil {
		return false
	}
	handle := c.variables[identifier.name]
	if handle == nil || handle.value != vectorHandle || handle.setters[method] {
		return false
	}
	if handle.created != nil && (guard == nil || !handle.persistent || !sameStatements(handle.created, guard.created)) {
		return false
	}
	handle.setters[method] = true
	for _, argument := range call.arguments[1:] {
		if argument.name != "" {
			return false
		}
		c.argument(method, argument.expression)
	}
	return true
}

func sameStatements(left, right []statefulStmt) bool {
	return len(left) > 0 && len(right) > 0 && left[0] == right[0]
}

// output checks a call that draws something or has no effect here.
func (c *vectorCheck) output(call *statefulCallExpr) {
	switch call.name {
	case "indicator", "study", "alertcondition":
		return
	}
	if strings.Contains(call.name, ".set_") && c.branch == nil {
		if !c.setter(call, nil) {
			c.fail("%s()", call.name)
		}
		return
	}
	known := vectorOutputs[call.name]
	builtin := pineBuiltins[call.name]
	if known == nil || builtin == nil {
		c.fail("%s()", call.name)
		return
	}
	if call.name == "table.new" {
		if c.tables++; c.tables > 1 {
			c.fail("several tables")
		}
	}
	signature := parsePineSignature(builtin.params[0])
	for index, argument := range call.arguments {
		name := argument.name
		switch {
		case name == "" && index < len(signature):
			name = signature[index].name
		case name != "" && index == 0:
			c.fail("%s() without its first argument in place", call.name)
			return
		}
		if !known[name] || name == "column" && argument.name != "" {
			c.fail("%s() with %s", call.name, name)
			return
		}
		switch name {
		case "plot1", "plot2", "hline1", "hline2", "table_id":
			identifier, _ := argument.expression.(*statefulIdentifierExpr)
			if identifier == nil || c.variables[identifier.name] == nil || c.variables[identifier.name].value != vectorHandle {
				c.fail("%s() with %s", call.name, name)
			}
		case "price", "display", "columns", "rows":
			if c.expression(argument.expression) != vectorFixed {
				c.fail("%s() with a changing %s", call.name, name)
			}
		default:
			c.argument(name, argument.expression)
		}
	}
}

// argument checks one argument of an output call or a setter.
func (c *vectorCheck) argument(name string, expression statefulExpr) {
	if vectorSpelledArguments[name] {
		if _, literal := expression.(*statefulLiteralExpr); !literal && !vectorIsConstant(expression) {
			c.fail("%s that is not a constant", name)
		}
		return
	}
	if name == "text" || name == "tooltip" {
		single := c.single
		c.single = true
		defer func() { c.single = single }()
	}
	c.expression(expression)
}

func vectorIsConstant(expression statefulExpr) bool {
	name := ""
	switch value := expression.(type) {
	case *statefulIdentifierExpr:
		name = value.name
	case *statefulFieldExpr:
		name = value.qualified
	}
	return vectorHasConstant(name) || strings.Contains(name, ".style_") || strings.Contains(name, ".linestyle_") || strings.HasPrefix(name, "text.") || strings.HasPrefix(name, "font.")
}

func (c *vectorCheck) input(call *statefulCallExpr) vectorValue {
	value := vectorFixed
	for index, argument := range call.arguments {
		if argument.name == "defval" || argument.name == "" && index == 0 {
			value = c.expression(argument.expression)
		}
	}
	if call.name == "input.source" {
		return vectorSeries
	}
	return value
}

// expression checks a calculation and says what kind of value it has.
func (c *vectorCheck) expression(expression statefulExpr) vectorValue {
	if c.reason != "" {
		return vectorSeries
	}
	switch value := expression.(type) {
	case *statefulLiteralExpr:
		return vectorFixed
	case *statefulIdentifierExpr:
		return c.name(value.name)
	case *statefulFieldExpr:
		return c.name(value.qualified)
	case *statefulUnaryExpr:
		return c.expression(value.value)
	case *statefulBinaryExpr:
		if value.operator == operatorEqual || value.operator == operatorNotEqual {
			// The value before the first bar is na, or false for a bool.
			for _, side := range []statefulExpr{value.left, value.right} {
				if index, ok := side.(*statefulIndexExpr); ok && !vectorIsPrice(index.receiver) {
					return c.fail("comparison with a past value")
				}
			}
		}
		left := c.expression(value.left)
		right := vectorSeries
		if c.version >= 6 && (value.operator == operatorAnd || value.operator == operatorOr) {
			right = c.maybe(left, value.right)
		} else {
			right = c.expression(value.right)
		}
		return min(left, right)
	case *statefulTernaryExpr:
		condition := c.expression(value.condition)
		return min(condition, c.maybe(condition, value.whenTrue), c.maybe(condition, value.whenFalse))
	case *statefulIndexExpr:
		return c.history(value)
	case *statefulBlockExpr:
		return c.block(value.statement)
	case *statefulCallExpr:
		return c.call(value)
	}
	return c.fail("%T", expression)
}

// maybe checks a part of an expression that Pine calculates only on the bars
// where the condition before it asks for it.
func (c *vectorCheck) maybe(condition vectorValue, expression statefulExpr) vectorValue {
	conditional := c.conditional
	c.conditional = conditional || condition != vectorFixed
	defer func() { c.conditional = conditional }()
	return c.expression(expression)
}

func (c *vectorCheck) name(name string) vectorValue {
	if variable := c.variables[name]; variable != nil {
		if variable.value == vectorHandle {
			return c.fail("%s used as a value", name)
		}
		return variable.value
	}
	if vectorBarNames[name] && c.single {
		return c.fail("%s in a value of one bar", name)
	}
	if vectorFixedNames[name] {
		return vectorFixed
	}
	if vectorNames[name] || vectorBarNames[name] {
		return vectorSeries
	}
	if vectorHasConstant(name) {
		return vectorFixed
	}
	return c.fail("%s", name)
}

func vectorHasConstant(name string) bool {
	if _, ok := pineConstant(name); !ok {
		return false
	}
	_, err := resolveIdentifier(name, &evalContext{})
	return err == nil
}

func vectorIsPrice(expression statefulExpr) bool {
	identifier, ok := expression.(*statefulIdentifierExpr)
	return ok && vectorNames[identifier.name]
}

// history checks value[offset].
func (c *vectorCheck) history(index *statefulIndexExpr) vectorValue {
	offset, ok := index.index.(*statefulLiteralExpr)
	if !ok || offset.value.kind != statefulValueNumber {
		return c.fail("a past value at a calculated distance")
	}
	switch receiver := index.receiver.(type) {
	case *statefulIdentifierExpr:
		if receiver.name == c.self && c.self != "" {
			return vectorSeries
		}
		if variable := c.variables[receiver.name]; variable != nil && variable.assigned >= c.statement {
			return c.fail("%s[] before its last assignment", receiver.name)
		}
	case *statefulFieldExpr, *statefulCallExpr:
	default:
		return c.fail("the past of a calculation")
	}
	if c.single {
		return c.fail("a past value in a value of one bar")
	}
	if c.conditional {
		if _, call := index.receiver.(*statefulCallExpr); call {
			return c.fail("the past of a call that is not made on every bar")
		}
	}
	c.expression(index.receiver)
	return vectorSeries
}

// block checks an if … else … or a switch used for its value, with one value in
// each branch.
func (c *vectorCheck) block(statement statefulStmt) vectorValue {
	// asked is vectorFixed as long as the same branch is taken on every bar.
	asked, value := vectorFixed, vectorFixed
	single := func(body []statefulStmt) {
		if len(body) != 1 {
			c.fail("a block of statements")
			return
		}
		if result, ok := body[0].(*statefulExprStmt); ok {
			value = min(value, c.maybe(asked, result.expression))
			return
		}
		conditional := c.conditional
		c.conditional = conditional || asked != vectorFixed
		value = min(value, c.block(body[0]))
		c.conditional = conditional
	}
	switch choice := statement.(type) {
	case *statefulIfStmt:
		for _, branch := range choice.branches {
			asked = min(asked, c.maybe(asked, branch.condition))
			single(branch.body)
		}
		single(choice.other)
	case *statefulSwitchStmt:
		if choice.selector != nil {
			asked = c.expression(choice.selector)
		}
		for _, option := range choice.cases {
			asked = min(asked, c.maybe(asked, option.value))
			single(option.body)
		}
		single(choice.other)
	default:
		return c.fail("a block of statements")
	}
	return min(asked, value)
}

func (c *vectorCheck) call(call *statefulCallExpr) vectorValue {
	if functions := c.program.functions[call.name]; functions != nil {
		return c.function(call, functions)
	}
	if call.name == "request.security" || call.name == "security" {
		return c.security(call)
	}
	overloads := vectorFunctions[call.name]
	if overloads == nil && !strings.Contains(call.name, ".") {
		// Before Pine v5 functions had no namespace.
		for _, namespace := range []string{"ta.", "math."} {
			if overloads = vectorFunctions[namespace+call.name]; overloads != nil {
				break
			}
		}
	}
	for _, signature := range overloads {
		if vectorTakes(signature, call.arguments) {
			return c.arguments(call, signature)
		}
	}
	return c.fail("%s()", call.name)
}

// vectorTakes reports arguments in the signature's order: the vector evaluator
// reads most by position.
func vectorTakes(signature pineSignature, arguments []statefulCallArgument) bool {
	for index, argument := range arguments {
		at := min(index, len(signature)-1)
		if index > at && !signature[at].repeats || argument.name != "" && argument.name != signature[at].name {
			return false
		}
	}
	return len(arguments) >= len(signature) || signature[len(arguments)].optional
}

func (c *vectorCheck) arguments(call *statefulCallExpr, signature pineSignature) vectorValue {
	calculates := strings.HasPrefix(call.name, "ta.") || vectorFunctions["ta."+call.name] != nil
	switch {
	case (calculates || call.name == "time") && c.single:
		return c.fail("%s() in a value of one bar", call.name)
	case calculates && c.conditional:
		return c.fail("%s() that is not called on every bar", call.name)
	}
	value := vectorFixed
	for index, argument := range call.arguments {
		kind := c.expression(argument.expression)
		if name := signature[min(index, len(signature)-1)].name; kind != vectorFixed && vectorOnceParameters[name] {
			return c.fail("%s() with a changing %s", call.name, name)
		}
		value = min(value, kind)
	}
	if calculates || call.name == "time" {
		return vectorSeries
	}
	return value
}

// function checks a function of the script with the arguments of this call.
func (c *vectorCheck) function(call *statefulCallExpr, functions []*statefulFunction) vectorValue {
	function := functions[0]
	if len(functions) > 1 || function.inline == nil && len(function.body) != 1 || len(call.arguments) != len(function.parameters) || c.depth > 16 {
		return c.fail("%s()", call.name)
	}
	parameters := map[string]*vectorVariable{}
	for index, argument := range call.arguments {
		if argument.name != "" || function.parameters[index].defaultExp != nil {
			return c.fail("%s() with named arguments", call.name)
		}
		parameters[function.parameters[index].name] = &vectorVariable{value: c.expression(argument.expression), assigned: -1}
	}
	shadowed := map[string]*vectorVariable{}
	for name, parameter := range parameters {
		shadowed[name] = c.variables[name]
		c.variables[name] = parameter
	}
	c.depth++
	var value vectorValue
	if function.inline != nil {
		value = c.expression(function.inline)
	} else if result, ok := function.body[0].(*statefulExprStmt); ok {
		value = c.expression(result.expression)
	} else {
		value = c.block(function.body[0])
	}
	c.depth--
	for name, variable := range shadowed {
		if c.variables[name] = variable; variable == nil {
			delete(c.variables, name)
		}
	}
	return value
}

// security checks request.security(symbol, timeframe, expression, …), which the
// vector evaluator calculates again on the other timeframe's bars.
func (c *vectorCheck) security(call *statefulCallExpr) vectorValue {
	if c.conditional || len(call.arguments) < 3 {
		return c.fail("%s() that is not called on every bar", call.name)
	}
	var expression statefulExpr
	for index, argument := range call.arguments {
		switch {
		case argument.name == "expression" || argument.name == "" && index == 2:
			expression = argument.expression
		case argument.name == "timeframe" || argument.name == "" && index == 1:
			if c.expression(argument.expression) != vectorFixed {
				return c.fail("%s() with a changing timeframe", call.name)
			}
		case argument.name == "gaps" || argument.name == "" && index == 3, argument.name == "lookahead" || argument.name == "" && index == 4:
			if name := statefulExpressionName(argument.expression); name != "barmerge.gaps_off" && name != "barmerge.lookahead_off" {
				return c.fail("%s() with %s", call.name, name)
			}
		}
	}
	reassigned := false
	walkStateful(expression, func(node any) bool {
		if identifier, ok := node.(*statefulIdentifierExpr); ok {
			variable := c.variables[identifier.name]
			reassigned = reassigned || variable != nil && variable.assignments > 1
		}
		return true
	})
	if expression == nil || reassigned {
		return c.fail("%s() of a variable with several assignments", call.name)
	}
	single := c.single
	c.single = false
	c.expression(expression)
	c.single = single
	return vectorSeries
}
