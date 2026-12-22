package pineruntime

// statefulParts gives visit the statements and expressions directly inside a
// piece of script, in source order. Everything that inspects a program goes
// through it, so a new statement or expression is declared here once.
func statefulParts(node any, visit func(node any)) {
	expression := func(value statefulExpr) {
		if value != nil {
			visit(value)
		}
	}
	block := func(statements []statefulStmt) {
		for _, statement := range statements {
			visit(statement)
		}
	}
	switch value := node.(type) {
	case []statefulStmt:
		block(value)
	case *statefulFunction:
		for _, parameter := range value.parameters {
			expression(parameter.defaultExp)
		}
		expression(value.inline)
		block(value.body)
	case *statefulType:
		for _, field := range value.fields {
			expression(field.defaultExp)
		}

	case *statefulAssignStmt:
		if value.field != nil {
			visit(value.field)
		}
		expression(value.expression)
	case *statefulExprStmt:
		expression(value.expression)
	case *statefulIfStmt:
		for _, branch := range value.branches {
			expression(branch.condition)
			block(branch.body)
		}
		block(value.other)
	case *statefulSwitchStmt:
		expression(value.selector)
		for _, option := range value.cases {
			expression(option.value)
			block(option.body)
		}
		block(value.other)
	case *statefulForStmt:
		expression(value.from)
		expression(value.to)
		expression(value.step)
		expression(value.in)
		block(value.body)
	case *statefulWhileStmt:
		expression(value.condition)
		block(value.body)
	case *statefulOnceStmt:
		expression(value.condition)
		block(value.body)

	case *statefulUnaryExpr:
		expression(value.value)
	case *statefulBinaryExpr:
		expression(value.left)
		expression(value.right)
	case *statefulTernaryExpr:
		expression(value.condition)
		expression(value.whenTrue)
		expression(value.whenFalse)
	case *statefulFieldExpr:
		expression(value.receiver)
	case *statefulIndexExpr:
		expression(value.receiver)
		expression(value.index)
	case *statefulTupleExpr:
		for _, item := range value.values {
			expression(item)
		}
	case *statefulCallExpr:
		expression(value.callee)
		for _, argument := range value.arguments {
			expression(argument.expression)
		}
	case *statefulBlockExpr:
		visit(value.statement)
	}
}

// walkStateful visits a piece of script and everything in it. visit returns
// false to leave out what is inside a node.
func walkStateful(node any, visit func(node any) bool) {
	if !visit(node) {
		return
	}
	statefulParts(node, func(part any) { walkStateful(part, visit) })
}

// walk visits the whole script: its types, functions and statements.
func (program *statefulProgram) walk(visit func(node any) bool) {
	for _, typeDef := range program.types {
		walkStateful(typeDef, visit)
	}
	for _, functions := range program.functions {
		for _, function := range functions {
			walkStateful(function, visit)
		}
	}
	walkStateful(program.statements, visit)
}

func statefulContains(node any, target any) bool {
	found := false
	walkStateful(node, func(part any) bool {
		if _, isBlock := part.([]statefulStmt); !isBlock && part == target {
			found = true
		}
		return !found
	})
	return found
}

// statefulReads reports an expression that names a variable.
func statefulReads(expression statefulExpr, name string) bool {
	found := false
	walkStateful(expression, func(part any) bool {
		if identifier, ok := part.(*statefulIdentifierExpr); ok && identifier.name == name {
			found = true
		}
		return !found
	})
	return found
}

// statefulStatementsBefore is what runs before a call: the statements above it
// in its own block and in the blocks around that one.
func statefulStatementsBefore(statements []statefulStmt, target *statefulCallExpr) []statefulStmt {
	for index, statement := range statements {
		if !statefulContains(statement, target) {
			continue
		}
		before := statements[:index:index]
		for _, body := range statefulBodies(statement) {
			if statefulContains(body, target) {
				before = append(before, statefulStatementsBefore(body, target)...)
			}
		}
		return before
	}
	return statements
}

// statefulBodies are the blocks of a statement, also of x = if ….
func statefulBodies(statement statefulStmt) [][]statefulStmt {
	switch value := statement.(type) {
	case *statefulAssignStmt:
		if block, ok := value.expression.(*statefulBlockExpr); ok {
			return statefulBodies(block.statement)
		}
	case *statefulExprStmt:
		if block, ok := value.expression.(*statefulBlockExpr); ok {
			return statefulBodies(block.statement)
		}
	case *statefulIfStmt:
		bodies := [][]statefulStmt{value.other}
		for _, branch := range value.branches {
			bodies = append(bodies, branch.body)
		}
		return bodies
	case *statefulSwitchStmt:
		bodies := [][]statefulStmt{value.other}
		for _, option := range value.cases {
			bodies = append(bodies, option.body)
		}
		return bodies
	case *statefulForStmt:
		return [][]statefulStmt{value.body}
	case *statefulWhileStmt:
		return [][]statefulStmt{value.body}
	case *statefulOnceStmt:
		return [][]statefulStmt{value.body}
	}
	return nil
}
