package pineruntime

import "strings"

// statefulStatementsFor keeps the statements that can affect the value of
// expression. request.security evaluates its expression in a context of its
// own on every bar, and the inputs, drawings and counters that usually precede
// the call have no part in it.
//
// The rule is deliberately coarse: a statement stays when it shares any
// variable with the expression or with another statement that stays, whether it
// reads, assigns or mutates it. Shared arrays and drawings are therefore never
// separated from the statements that change them.
func statefulStatementsFor(program *statefulProgram, statements []statefulStmt, expression statefulExpr) []statefulStmt {
	mentions := make([]map[string]bool, len(statements))
	assigned := map[string]bool{}
	for index, statement := range statements {
		names := statefulNames{program: program, mentioned: map[string]bool{}, assigned: assigned}
		names.statements([]statefulStmt{statement})
		mentions[index] = names.mentioned
	}
	names := statefulNames{program: program, mentioned: map[string]bool{}, assigned: map[string]bool{}}
	names.expression(expression)
	needed := names.mentioned
	keep := make([]bool, len(statements))
	for changed := true; changed; {
		changed = false
		for index := range statements {
			if keep[index] || !statefulSharesVariable(mentions[index], needed, assigned) {
				continue
			}
			keep[index], changed = true, true
			for name := range mentions[index] {
				needed[name] = true
			}
		}
	}
	kept := make([]statefulStmt, 0, len(statements))
	for index, statement := range statements {
		if keep[index] {
			kept = append(kept, statement)
		}
	}
	return kept
}

// Names no statement assigns are built-ins such as close; they connect nothing.
func statefulSharesVariable(left, right, assigned map[string]bool) bool {
	for name := range left {
		if right[name] && assigned[name] {
			return true
		}
	}
	return false
}

// statefulNames collects the names a piece of script mentions, following calls
// into the script's own functions, methods and types.
type statefulNames struct {
	program   *statefulProgram
	mentioned map[string]bool
	assigned  map[string]bool
	functions map[*statefulFunction]bool
	types     map[*statefulType]bool
}

func (n *statefulNames) assign(name string) {
	n.mentioned[name], n.assigned[name] = true, true
}

func (n *statefulNames) statements(statements []statefulStmt) {
	for _, raw := range statements {
		switch statement := raw.(type) {
		case *statefulAssignStmt:
			for _, target := range statement.targets {
				n.assign(target)
			}
			n.expression(statement.expression)
		case *statefulExprStmt:
			n.expression(statement.expression)
		case *statefulIfStmt:
			for _, branch := range statement.branches {
				n.expression(branch.condition)
				n.statements(branch.body)
			}
			n.statements(statement.other)
		case *statefulForStmt:
			n.assign(statement.variable)
			n.expression(statement.from)
			n.expression(statement.to)
			n.expression(statement.step)
			n.expression(statement.in)
			n.statements(statement.body)
		case *statefulWhileStmt:
			n.expression(statement.condition)
			n.statements(statement.body)
		}
	}
}

func (n *statefulNames) expression(expression statefulExpr) {
	switch value := expression.(type) {
	case *statefulIdentifierExpr:
		n.mentioned[value.name] = true
	case *statefulUnaryExpr:
		n.expression(value.value)
	case *statefulBinaryExpr:
		n.expression(value.left)
		n.expression(value.right)
	case *statefulTernaryExpr:
		n.expression(value.condition)
		n.expression(value.whenTrue)
		n.expression(value.whenFalse)
	case *statefulFieldExpr:
		n.expression(value.receiver)
	case *statefulIndexExpr:
		n.expression(value.receiver)
		n.expression(value.index)
	case *statefulTupleExpr:
		for _, item := range value.values {
			n.expression(item)
		}
	case *statefulCallExpr:
		n.call(value)
	}
}

func (n *statefulNames) call(call *statefulCallExpr) {
	n.expression(call.callee)
	for _, argument := range call.arguments {
		n.expression(argument.expression)
	}
	n.function(n.program.functions[call.name])
	member := call.name[strings.LastIndex(call.name, ".")+1:]
	if field, ok := call.callee.(*statefulFieldExpr); ok {
		member = field.name
	}
	n.function(n.program.methods[member])
	if typeDef := n.program.types[strings.TrimSuffix(call.name, ".new")]; typeDef != nil && !n.types[typeDef] {
		if n.types == nil {
			n.types = map[*statefulType]bool{}
		}
		n.types[typeDef] = true
		for _, field := range typeDef.fields {
			n.expression(field.defaultExp)
		}
	}
}

func (n *statefulNames) function(function *statefulFunction) {
	if function == nil || n.functions[function] {
		return
	}
	if n.functions == nil {
		n.functions = map[*statefulFunction]bool{}
	}
	n.functions[function] = true
	n.expression(function.inline)
	// Function bodies assign locals only; their names still count as mentioned.
	locals := n.assigned
	n.assigned = map[string]bool{}
	n.statements(function.body)
	n.assigned = locals
}
