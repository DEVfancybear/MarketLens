package pineruntime

import "strings"

// statefulStatementsFor keeps the statements that can affect the value of
// expressions. request.security evaluates its expression in a context of its
// own on every bar, and the inputs, drawings and counters that usually precede
// the call have no part in it.
//
// The rule is deliberately coarse: a statement stays when it shares any
// variable with the expressions or with another statement that stays, whether it
// reads, assigns or mutates it. Shared arrays and drawings are therefore never
// separated from the statements that change them.
func statefulStatementsFor(program *statefulProgram, statements []statefulStmt, expressions ...statefulExpr) []statefulStmt {
	mentions := make([]map[string]bool, len(statements))
	assigned := map[string]bool{}
	for index, statement := range statements {
		names := statefulNames{program: program, mentioned: map[string]bool{}, assigned: assigned}
		names.add(statement)
		mentions[index] = names.mentioned
	}
	names := statefulNames{program: program, mentioned: map[string]bool{}, assigned: map[string]bool{}}
	for _, expression := range expressions {
		names.add(expression)
	}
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

func (n *statefulNames) add(node any) { walkStateful(node, n.visit) }

func (n *statefulNames) visit(node any) bool {
	switch value := node.(type) {
	case *statefulAssignStmt:
		for _, target := range value.targets {
			n.assign(target)
		}
	case *statefulForStmt:
		if value.position != "" {
			n.assign(value.position)
		}
		n.assign(value.variable)
	case *statefulIdentifierExpr:
		n.mentioned[value.name] = true
	case *statefulCallExpr:
		n.call(value)
	}
	return true
}

// call follows a call into what it runs.
func (n *statefulNames) call(call *statefulCallExpr) {
	for _, function := range n.program.functions[call.name] {
		n.function(function)
	}
	member := call.name[strings.LastIndex(call.name, ".")+1:]
	if field, ok := call.callee.(*statefulFieldExpr); ok {
		member = field.name
	}
	for _, method := range n.program.methods[member] {
		n.function(method)
	}
	if typeDef := n.program.types[strings.TrimSuffix(call.name, ".new")]; typeDef != nil && !n.types[typeDef] {
		if n.types == nil {
			n.types = map[*statefulType]bool{}
		}
		n.types[typeDef] = true
		n.add(typeDef)
	}
}

func (n *statefulNames) function(function *statefulFunction) {
	if n.functions[function] {
		return
	}
	if n.functions == nil {
		n.functions = map[*statefulFunction]bool{}
	}
	n.functions[function] = true
	// Function bodies assign locals only; their names still count as mentioned.
	locals := n.assigned
	n.assigned = map[string]bool{}
	n.add(function)
	n.assigned = locals
}
