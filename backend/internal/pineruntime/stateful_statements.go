package pineruntime

import (
	"fmt"
	"regexp"
	"slices"
	"strings"
)

// The statement half of the VM's parser: lines and blocks of a script into
// statefulStmt values. Expressions are parsed by stateful_parser.go.

// statefulSwitchStmt runs the body of the first case that applies: the one
// equal to the selector, or the one that is true when there is no selector.
type statefulSwitchStmt struct {
	line     int
	selector statefulExpr
	cases    []statefulSwitchCase
	other    []statefulStmt
}

type statefulSwitchCase struct {
	value statefulExpr
	body  []statefulStmt
}

func (*statefulSwitchStmt) statefulStatement() {}
func (s *statefulSwitchStmt) lineNumber() int  { return s.line }

// statefulOnceStmt runs its body the first time its condition holds.
type statefulOnceStmt struct {
	line      int
	condition statefulExpr
	body      []statefulStmt
	// state is whether the body has run.
	state statefulStateRef
}

func (*statefulOnceStmt) statefulStatement() {}
func (s *statefulOnceStmt) lineNumber() int  { return s.line }

// statefulBlockExpr is a structure used for its value: x = if …, x = switch ….
type statefulBlockExpr struct {
	statement statefulStmt
	// boolean structures are false when no branch runs (Pine v6), others na.
	boolean bool
}

func (*statefulBlockExpr) statefulExpression() {}

type statefulSourceParser struct {
	program *statefulProgram
	lines   []statefulLogicalLine
	// scopes are the variables declared in the blocks around the current line,
	// outermost first. A variable of a nested block has a name of its own in
	// the program, so it never shares a cell with a namesake outside the block.
	scopes  []map[string]string
	renamed int
}

func (p *statefulSourceParser) lookup(name string) (string, bool) {
	for index := len(p.scopes) - 1; index >= 0; index-- {
		if alias, ok := p.scopes[index][name]; ok {
			return alias, true
		}
	}
	return name, false
}

func (p *statefulSourceParser) declare(name string) string {
	scope := p.scopes[len(p.scopes)-1]
	if alias, ok := scope[name]; ok {
		return alias
	}
	alias := name
	if len(p.scopes) > 1 {
		p.renamed++
		alias = fmt.Sprintf("%s#%d", name, p.renamed)
	}
	scope[name] = alias
	return alias
}

// nested parses a block whose variables end with it.
func (p *statefulSourceParser) nested(start, parentIndent int, declare ...string) ([]statefulStmt, error) {
	p.scopes = append(p.scopes, map[string]string{})
	defer func() { p.scopes = p.scopes[:len(p.scopes)-1] }()
	for _, name := range declare {
		p.declare(name)
	}
	return p.parseBlock(start, parentIndent)
}

func (p *statefulSourceParser) expression(text string, line int) (statefulExpr, error) {
	expression, err := parseStatefulExpressionNamed(text, p.lookup)
	if err != nil {
		return nil, fmt.Errorf("line %d: %w", line, err)
	}
	return expression, nil
}

// startsWithKeyword reports a line that begins with the given word.
func startsWithKeyword(text, keyword string) bool {
	return strings.HasPrefix(text, keyword) && (len(text) == len(keyword) || !isIdentChar(text[len(keyword)]))
}

func (p *statefulSourceParser) parseBlock(start int, parentIndent int) ([]statefulStmt, error) {
	statements := []statefulStmt{}
	for index := start; index < len(p.lines); {
		line := p.lines[index]
		if line.indent <= parentIndent {
			break
		}
		text := strings.TrimSpace(line.text)
		if text == "" {
			index++
			continue
		}
		if startsWithKeyword(text, "export") {
			text = strings.TrimSpace(strings.TrimPrefix(text, "export"))
			p.lines[index].text = text
			line = p.lines[index]
		}
		if match := statefulTypePattern.FindStringSubmatch(text); match != nil {
			parse := p.parseType
			if match[1] == "enum" {
				parse = p.parseEnum
			}
			next, err := parse(index, match[2])
			if err != nil {
				return nil, err
			}
			index = next
			continue
		}
		if fn, ok, err := p.parseFunction(index); ok || err != nil {
			if err != nil {
				return nil, err
			}
			p.program.addFunction(fn)
			index = statefulBlockEnd(p.lines, index+1, line.indent)
			continue
		}
		if strings.HasPrefix(text, "indicator(") || strings.HasPrefix(text, "study(") || strings.HasPrefix(text, "strategy(") {
			p.readObjectLimits(text)
			index++
			continue
		}
		if startsWithKeyword(text, "else") {
			break
		}
		parsed, next, err := p.parseStatement(index, text)
		if err != nil {
			return nil, err
		}
		statements = append(statements, parsed...)
		index = next
	}
	return statements, nil
}

// parseStatement parses the statement that starts with text on the given line,
// with the block below it when it has one. It returns the next line.
func (p *statefulSourceParser) parseStatement(index int, text string) ([]statefulStmt, int, error) {
	line := p.lines[index]
	if startsWithKeyword(text, "import") {
		return nil, index, fmt.Errorf("line %d: import of a Pine library is not supported", line.line)
	}
	if structure, next, ok, err := p.parseStructure(index, text); ok || err != nil {
		return []statefulStmt{structure}, next, err
	}
	if text == "break" || text == "continue" {
		return []statefulStmt{&statefulControlStmt{line: line.line, kind: text}}, index + 1, nil
	}
	if at, operator := statefulAssignmentOperator(text); at >= 0 {
		right := strings.TrimSpace(text[at+len(operator):])
		structure, next, ok, err := p.parseStructure(index, right)
		if err != nil {
			return nil, next, err
		}
		if ok {
			block := &statefulBlockExpr{statement: structure, boolean: slices.Contains(strings.Fields(text[:at]), "bool")}
			assignment, err := p.assignment(text[:at], operator, block, line.line)
			if err != nil {
				return nil, next, err
			}
			return []statefulStmt{assignment}, next, nil
		}
	}
	parsed, err := p.parseSimple(statefulLogicalLine{line: line.line, indent: line.indent, text: text})
	return parsed, index + 1, err
}

// parseStructure parses if, for, while, switch and once. ok is false when text
// starts none of them.
func (p *statefulSourceParser) parseStructure(index int, text string) (stmt statefulStmt, next int, ok bool, err error) {
	switch {
	case startsWithKeyword(text, "if"):
		stmt, next, err = p.parseIf(index, text)
	case strings.HasPrefix(text, "for "):
		stmt, next, err = p.parseFor(index, text)
	case startsWithKeyword(text, "while"):
		stmt, next, err = p.parseWhile(index, text)
	case startsWithKeyword(text, "switch"):
		stmt, next, err = p.parseSwitch(index, text)
	case (text == "once" || strings.HasPrefix(text, "once ")) && statefulBlockEnd(p.lines, index+1, p.lines[index].indent) > index+1:
		stmt, next, err = p.parseOnce(index, text)
	default:
		return nil, index, false, nil
	}
	return stmt, next, true, err
}

var statefulTypePattern = regexp.MustCompile(`^(type|enum)\s+([A-Za-z_][A-Za-z0-9_]*)$`)

func (p *statefulSourceParser) parseType(index int, name string) (int, error) {
	line := p.lines[index]
	typeDef := &statefulType{name: name}
	index++
	for index < len(p.lines) && p.lines[index].indent > line.indent {
		fieldLine := p.lines[index]
		left, defaultText := fieldLine.text, ""
		if equals := statefulTopLevelAssignment(fieldLine.text); equals >= 0 {
			left = fieldLine.text[:equals]
			defaultText = strings.TrimSpace(fieldLine.text[equals+1:])
		}
		words := strings.Fields(left)
		if len(words) < 2 || !statefulIdentifierPattern.MatchString(words[len(words)-1]) {
			return index, fmt.Errorf("line %d: invalid field declaration", fieldLine.line)
		}
		field := statefulField{name: words[len(words)-1], typeName: declaredType(words[:len(words)-1]), line: fieldLine.line}
		if defaultText != "" {
			expression, err := p.expression(defaultText, fieldLine.line)
			if err != nil {
				return index, err
			}
			field.defaultExp = expression
		}
		typeDef.fields = append(typeDef.fields, field)
		index++
	}
	p.program.types[name] = typeDef
	return index, nil
}

// parseEnum reads the fields of an enum. A field's title is its name unless a
// string says otherwise.
func (p *statefulSourceParser) parseEnum(index int, name string) (int, error) {
	line := p.lines[index]
	enum := &statefulEnum{name: name}
	index++
	for index < len(p.lines) && p.lines[index].indent > line.indent {
		fieldLine := p.lines[index]
		field, title := strings.TrimSpace(fieldLine.text), ""
		if equals := statefulTopLevelAssignment(fieldLine.text); equals >= 0 {
			field = strings.TrimSpace(fieldLine.text[:equals])
			text, ok := unquote(strings.TrimSpace(fieldLine.text[equals+1:]))
			if !ok {
				return index, fmt.Errorf("line %d: the title of an enum field must be a string", fieldLine.line)
			}
			title = decodePineStringLiteral(text)
		} else {
			title = field
		}
		if !statefulIdentifierPattern.MatchString(field) {
			return index, fmt.Errorf("line %d: invalid enum field %q", fieldLine.line, field)
		}
		enum.members = append(enum.members, &statefulEnumMember{enum: enum, name: field, title: title})
		index++
	}
	p.program.enums[name] = enum
	return index, nil
}

var statefulFunctionPattern = regexp.MustCompile(`^(method\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*\((.*)\)\s*=>\s*(.*)$`)
var statefulIdentifierPattern = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*$`)

func (p *statefulSourceParser) parseFunction(index int) (*statefulFunction, bool, error) {
	line := p.lines[index]
	match := statefulFunctionPattern.FindStringSubmatch(line.text)
	if len(match) == 0 {
		return nil, false, nil
	}
	fn := &statefulFunction{name: match[2], line: line.line, method: match[1] != ""}
	// A function sees its parameters and its own variables; names it does not
	// declare are the script's.
	outer := p.scopes
	p.scopes = []map[string]string{{}}
	defer func() { p.scopes = outer }()
	for _, raw := range splitGenericTopLevel(match[3]) {
		left, defaultText := raw, ""
		if equals := statefulTopLevelAssignment(raw); equals >= 0 {
			left, defaultText = raw[:equals], strings.TrimSpace(raw[equals+1:])
		}
		words := strings.Fields(left)
		if len(words) == 0 {
			continue
		}
		parameter := statefulParameter{name: words[len(words)-1]}
		if !statefulIdentifierPattern.MatchString(parameter.name) {
			return nil, true, fmt.Errorf("line %d: invalid parameter %q of %s()", line.line, parameter.name, fn.name)
		}
		parameter.typeName = declaredType(words[:len(words)-1])
		if defaultText != "" {
			expression, err := p.expression(defaultText, line.line)
			if err != nil {
				return nil, true, err
			}
			parameter.defaultExp = expression
		}
		p.declare(parameter.name)
		fn.parameters = append(fn.parameters, parameter)
	}
	var body []statefulStmt
	var err error
	if inline := strings.TrimSpace(match[4]); inline != "" {
		body, _, err = p.parseStatement(index, inline)
	} else {
		body, err = p.parseBlock(index+1, line.indent)
	}
	if err != nil {
		return nil, true, err
	}
	if len(body) == 0 {
		return nil, true, fmt.Errorf("line %d: function body is empty", line.line)
	}
	if only, ok := body[0].(*statefulExprStmt); ok && len(body) == 1 {
		fn.inline = only.expression
		return fn, true, nil
	}
	fn.body = body
	return fn, true, nil
}

func (p *statefulSourceParser) parseIf(index int, text string) (*statefulIfStmt, int, error) {
	first := p.lines[index]
	stmt := &statefulIfStmt{line: first.line}
	for {
		line := p.lines[index]
		condition, err := p.expression(strings.TrimSpace(strings.TrimPrefix(text, "if")), line.line)
		if err != nil {
			return nil, index, err
		}
		body, err := p.nested(index+1, line.indent)
		if err != nil {
			return nil, index, err
		}
		stmt.branches = append(stmt.branches, statefulIfBranch{condition: condition, body: body})
		index = statefulBlockEnd(p.lines, index+1, line.indent)
		if index >= len(p.lines) || p.lines[index].indent != first.indent {
			break
		}
		next := strings.TrimSpace(p.lines[index].text)
		if !startsWithKeyword(next, "else") {
			break
		}
		next = strings.TrimSpace(strings.TrimPrefix(next, "else"))
		if startsWithKeyword(next, "if") {
			text = next
			continue
		}
		if next != "" {
			return nil, index, fmt.Errorf("line %d: invalid if branch", p.lines[index].line)
		}
		stmt.other, err = p.nested(index+1, first.indent)
		if err != nil {
			return nil, index, err
		}
		index = statefulBlockEnd(p.lines, index+1, first.indent)
		break
	}
	return stmt, index, nil
}

func (p *statefulSourceParser) parseFor(index int, text string) (*statefulForStmt, int, error) {
	line := p.lines[index]
	header := strings.TrimSpace(strings.TrimPrefix(text, "for"))
	stmt := &statefulForStmt{line: line.line}
	declared := []*string{&stmt.variable}
	var err error
	if inAt := statefulTopLevelWord(header, "in"); inAt >= 0 {
		target := strings.TrimSpace(header[:inAt])
		if strings.HasPrefix(target, "[") && strings.HasSuffix(target, "]") {
			names := splitTopLevel(target[1 : len(target)-1])
			if len(names) != 2 {
				return nil, index, fmt.Errorf("line %d: for…in expects one variable or [index, value]", line.line)
			}
			stmt.position, stmt.variable = strings.TrimSpace(names[0]), strings.TrimSpace(names[1])
			declared = append(declared, &stmt.position)
		} else {
			words := strings.Fields(target)
			if len(words) > 0 {
				stmt.variable = words[len(words)-1]
			}
		}
		if stmt.in, err = p.expression(strings.TrimSpace(header[inAt+2:]), line.line); err != nil {
			return nil, index, err
		}
	} else {
		equals := statefulTopLevelAssignment(header)
		if equals < 0 {
			return nil, index, fmt.Errorf("line %d: invalid for loop", line.line)
		}
		words := strings.Fields(header[:equals])
		if len(words) > 0 {
			stmt.variable = words[len(words)-1]
		}
		rangeText := strings.TrimSpace(header[equals+1:])
		toAt := statefulTopLevelWord(rangeText, "to")
		if toAt < 0 {
			return nil, index, fmt.Errorf("line %d: for range missing to", line.line)
		}
		fromText, toText := rangeText[:toAt], rangeText[toAt+2:]
		if byAt := statefulTopLevelWord(toText, "by"); byAt >= 0 {
			if stmt.step, err = p.expression(strings.TrimSpace(toText[byAt+2:]), line.line); err != nil {
				return nil, index, err
			}
			toText = toText[:byAt]
		}
		if stmt.from, err = p.expression(strings.TrimSpace(fromText), line.line); err != nil {
			return nil, index, err
		}
		if stmt.to, err = p.expression(strings.TrimSpace(toText), line.line); err != nil {
			return nil, index, err
		}
	}
	for _, name := range declared {
		if !statefulIdentifierPattern.MatchString(*name) {
			return nil, index, fmt.Errorf("line %d: invalid loop variable %q", line.line, *name)
		}
	}
	p.scopes = append(p.scopes, map[string]string{})
	defer func() { p.scopes = p.scopes[:len(p.scopes)-1] }()
	for _, name := range declared {
		*name = p.declare(*name)
	}
	if stmt.body, err = p.parseBlock(index+1, line.indent); err != nil {
		return nil, index, err
	}
	return stmt, statefulBlockEnd(p.lines, index+1, line.indent), nil
}

func (p *statefulSourceParser) parseWhile(index int, text string) (*statefulWhileStmt, int, error) {
	line := p.lines[index]
	conditionText := strings.TrimSpace(strings.TrimPrefix(text, "while"))
	if conditionText == "" {
		return nil, index, fmt.Errorf("line %d: while loop has no condition", line.line)
	}
	condition, err := p.expression(conditionText, line.line)
	if err != nil {
		return nil, index, err
	}
	body, err := p.nested(index+1, line.indent)
	if err != nil {
		return nil, index, err
	}
	if len(body) == 0 {
		return nil, index, fmt.Errorf("line %d: while loop body is empty", line.line)
	}
	return &statefulWhileStmt{line: line.line, condition: condition, body: body},
		statefulBlockEnd(p.lines, index+1, line.indent), nil
}

func (p *statefulSourceParser) parseOnce(index int, text string) (*statefulOnceStmt, int, error) {
	line := p.lines[index]
	stmt := &statefulOnceStmt{line: line.line}
	var err error
	if condition := strings.TrimSpace(strings.TrimPrefix(text, "once")); condition != "" {
		if stmt.condition, err = p.expression(condition, line.line); err != nil {
			return nil, index, err
		}
	}
	if stmt.body, err = p.nested(index+1, line.indent); err != nil {
		return nil, index, err
	}
	return stmt, statefulBlockEnd(p.lines, index+1, line.indent), nil
}

func (p *statefulSourceParser) parseSwitch(index int, text string) (*statefulSwitchStmt, int, error) {
	line := p.lines[index]
	stmt := &statefulSwitchStmt{line: line.line}
	var err error
	if selector := strings.TrimSpace(strings.TrimPrefix(text, "switch")); selector != "" {
		if stmt.selector, err = p.expression(selector, line.line); err != nil {
			return nil, index, err
		}
	}
	index++
	for index < len(p.lines) && p.lines[index].indent > line.indent {
		item := p.lines[index]
		arrow := statefulTopLevelArrow(item.text)
		if arrow < 0 {
			return nil, index, fmt.Errorf("line %d: switch case missing =>", item.line)
		}
		if stmt.other != nil {
			return nil, index, fmt.Errorf("line %d: the default case must be the last one of a switch", item.line)
		}
		var value statefulExpr
		if left := strings.TrimSpace(item.text[:arrow]); left != "" {
			if value, err = p.expression(left, item.line); err != nil {
				return nil, index, err
			}
		}
		var body []statefulStmt
		if right := strings.TrimSpace(item.text[arrow+2:]); right != "" {
			p.scopes = append(p.scopes, map[string]string{})
			body, _, err = p.parseStatement(index, right)
			p.scopes = p.scopes[:len(p.scopes)-1]
		} else {
			body, err = p.nested(index+1, item.indent)
		}
		if err != nil {
			return nil, index, err
		}
		if value == nil {
			stmt.other = body
		} else {
			stmt.cases = append(stmt.cases, statefulSwitchCase{value: value, body: body})
		}
		index = statefulBlockEnd(p.lines, index+1, item.indent)
	}
	if len(stmt.cases) == 0 && stmt.other == nil {
		return nil, index, fmt.Errorf("line %d: switch has no cases", line.line)
	}
	return stmt, index, nil
}

// parseSimple parses the statements of one line: Pine separates them by commas.
func (p *statefulSourceParser) parseSimple(line statefulLogicalLine) ([]statefulStmt, error) {
	text := strings.TrimSpace(line.text)
	if strings.HasPrefix(text, "alertcondition(") {
		return []statefulStmt{&statefulNoopStmt{line: line.line}}, nil
	}
	out := []statefulStmt{}
	for _, part := range splitGenericTopLevel(text) {
		if at, operator := statefulAssignmentOperator(part); at >= 0 {
			right := strings.TrimSpace(part[at+len(operator):])
			if right == "" {
				return nil, fmt.Errorf("line %d: assignment has no expression", line.line)
			}
			assignment, err := p.assignmentOf(part[:at], operator, right, line.line)
			if err != nil {
				return nil, err
			}
			out = append(out, assignment)
			continue
		}
		expression, err := p.expression(part, line.line)
		if err != nil {
			return nil, err
		}
		out = append(out, &statefulExprStmt{line: line.line, expression: expression})
	}
	return out, nil
}

func (p *statefulSourceParser) assignmentOf(left, operator, right string, line int) (*statefulAssignStmt, error) {
	// The expression still sees the variables outside this declaration. A name
	// nobody declared yet is the one being declared: x = nz(x[1]) + 1.
	if operator == "=" && len(p.scopes) > 1 {
		if words := strings.Fields(left); len(words) > 0 {
			name := words[len(words)-1]
			if _, known := p.lookup(name); !known && statefulIdentifierPattern.MatchString(name) {
				p.declare(name)
			}
		}
	}
	expression, err := p.expression(right, line)
	if err != nil {
		return nil, err
	}
	return p.assignment(left, operator, expression, line)
}

// assignment builds left operator expression. "=" declares its names in the
// current block, the other operators change what an existing name or a field
// holds.
func (p *statefulSourceParser) assignment(left, operator string, expression statefulExpr, line int) (*statefulAssignStmt, error) {
	left = strings.TrimSpace(left)
	stmt := &statefulAssignStmt{line: line, op: operator, expression: expression}
	if strings.HasPrefix(left, "[") && strings.HasSuffix(left, "]") {
		for _, name := range splitTopLevel(strings.TrimSpace(left[1 : len(left)-1])) {
			name = strings.TrimSpace(name)
			if !statefulIdentifierPattern.MatchString(name) {
				return nil, fmt.Errorf("line %d: invalid tuple target %q", line, name)
			}
			stmt.targets = append(stmt.targets, p.declare(name))
		}
		return stmt, nil
	}
	words := strings.Fields(left)
	if len(words) == 0 {
		return nil, fmt.Errorf("line %d: assignment has no target", line)
	}
	stmt.persistent = words[0] == "var" || words[0] == "varip"
	name := words[len(words)-1]
	if !statefulIdentifierPattern.MatchString(name) {
		if operator == "=" {
			return nil, fmt.Errorf("line %d: invalid assignment target %q", line, name)
		}
		target, err := p.expression(left, line)
		if err != nil {
			return nil, err
		}
		field, ok := target.(*statefulFieldExpr)
		if !ok {
			return nil, fmt.Errorf("line %d: invalid assignment target %q", line, left)
		}
		stmt.field = field
		return stmt, nil
	}
	if operator == "=" {
		name = p.declare(name)
	} else {
		name, _ = p.lookup(name)
	}
	stmt.targets = []string{name}
	return stmt, nil
}

// declaredType is the type in the words before a declared name, without the
// words that only qualify it.
func declaredType(words []string) string {
	for len(words) > 0 && listed("export var varip const simple series input", words[0]) {
		words = words[1:]
	}
	return strings.Join(words, "")
}

// splitGenericTopLevel splits at the commas outside parentheses, strings and
// type arguments: the comma of map<string, float> separates nothing.
func splitGenericTopLevel(text string) []string {
	parts := splitTopLevel(text)
	out := parts[:0]
	open := false
	for _, part := range parts {
		if open {
			out[len(out)-1] += ", " + part
		} else {
			out = append(out, part)
		}
		open = genericOpenPattern.MatchString(out[len(out)-1])
	}
	return out
}

var genericOpenPattern = regexp.MustCompile(`\b(?:map|array|matrix)(?:\.new)?\s*<[^<>()]*$`)
