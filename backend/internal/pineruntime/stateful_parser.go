package pineruntime

import (
	"fmt"
	"strings"
	"unicode"
)

// The parser of the virtual machine: Pine source to a syntax tree. The engine
// choice reads the same tree (needsVirtualMachine).

type statefulProgram struct {
	types        map[string]*statefulType
	enums        map[string]*statefulEnum
	functions    map[string][]*statefulFunction
	methods      map[string][]*statefulFunction
	statements   []statefulStmt
	maxBoxes     int
	maxLines     int
	maxLabels    int
	maxPolylines int
	// Set by the first VM that runs the program (statefulProgramPlan).
	styleOrdinals map[*statefulCallExpr]int
	historyNames  map[string]bool
}

type statefulType struct {
	name   string
	fields []statefulField
}

type statefulField struct {
	name string
	// typeName is the declared type, without its qualifiers.
	typeName   string
	defaultExp statefulExpr
	line       int
}

type statefulEnum struct {
	name    string
	members []*statefulEnumMember
}

type statefulEnumMember struct {
	enum  *statefulEnum
	name  string
	title string
}

type statefulFunction struct {
	name       string
	parameters []statefulParameter
	body       []statefulStmt
	inline     statefulExpr
	// method functions are called on their first parameter: value.name().
	method bool
	line   int
}

type statefulParameter struct {
	name       string
	typeName   string
	defaultExp statefulExpr
}

type statefulStmt interface {
	statefulStatement()
	lineNumber() int
}

type statefulAssignStmt struct {
	line       int
	targets    []string
	op         string
	expression statefulExpr
	persistent bool
	// field is the target of object.field := value, instead of targets.
	field *statefulFieldExpr
	// cells are the targets' cells, found once (statefulCellRef).
	cells []statefulCellRef
	// input is set for name = input.*(...), except a source, which is a series.
	input bool
	// plain is set for name = value and name := value, which need none of the
	// special cases of executeAssignment.
	plain bool
}

func (*statefulAssignStmt) statefulStatement() {}
func (s *statefulAssignStmt) lineNumber() int  { return s.line }

type statefulExprStmt struct {
	line       int
	expression statefulExpr
}

func (*statefulExprStmt) statefulStatement() {}
func (s *statefulExprStmt) lineNumber() int  { return s.line }

type statefulIfBranch struct {
	condition statefulExpr
	body      []statefulStmt
}

type statefulIfStmt struct {
	line     int
	branches []statefulIfBranch
	other    []statefulStmt
}

func (*statefulIfStmt) statefulStatement() {}
func (s *statefulIfStmt) lineNumber() int  { return s.line }

type statefulForStmt struct {
	line     int
	variable string
	// position is the index variable of for [index, value] in collection.
	position     string
	from         statefulExpr
	to           statefulExpr
	step         statefulExpr
	in           statefulExpr
	body         []statefulStmt
	cell         statefulCellRef
	positionCell statefulCellRef
}

func (*statefulForStmt) statefulStatement() {}
func (s *statefulForStmt) lineNumber() int  { return s.line }

type statefulWhileStmt struct {
	line      int
	condition statefulExpr
	body      []statefulStmt
}

func (*statefulWhileStmt) statefulStatement() {}
func (s *statefulWhileStmt) lineNumber() int  { return s.line }

type statefulControlStmt struct {
	line int
	kind string
}

func (*statefulControlStmt) statefulStatement() {}
func (s *statefulControlStmt) lineNumber() int  { return s.line }

type statefulNoopStmt struct{ line int }

func (*statefulNoopStmt) statefulStatement() {}
func (s *statefulNoopStmt) lineNumber() int  { return s.line }

type statefulLogicalLine struct {
	line   int
	indent int
	text   string
}

func parseStatefulProgram(source string) (*statefulProgram, error) {
	program := &statefulProgram{
		types:     map[string]*statefulType{chartPointType.name: chartPointType},
		enums:     map[string]*statefulEnum{},
		functions: map[string][]*statefulFunction{},
		methods:   map[string][]*statefulFunction{},
		maxBoxes:  50,
		maxLines:  50,
		maxLabels: 50,

		maxPolylines: 50,
	}
	lines, err := statefulLogicalSourceLines(source)
	if err != nil {
		return nil, err
	}
	parser := &statefulSourceParser{program: program, lines: lines, scopes: []map[string]string{{}}}
	statements, err := parser.parseBlock(0, -1)
	if err != nil {
		return nil, err
	}
	program.statements = statements
	return program, nil
}

// addFunction keeps a function of the script. Functions of one name differ by
// their parameters. A method is also a function: name(object).
func (program *statefulProgram) addFunction(fn *statefulFunction) {
	program.functions[fn.name] = append(program.functions[fn.name], fn)
	if fn.method {
		program.methods[fn.name] = append(program.methods[fn.name], fn)
	}
}

func (p *statefulSourceParser) readObjectLimits(text string) {
	bodies := findCallBodies(text, "indicator")
	positionalNames := indicatorDeclarationProperties
	if len(bodies) == 0 {
		bodies = findCallBodies(text, "study")
		positionalNames = studyDeclarationProperties
	}
	if len(bodies) == 0 {
		return
	}
	properties := extractDeclarationProperties(parseCallArguments(bodies[0]), positionalNames)
	read := func(key string, fallback int) int {
		switch value := properties[key].(type) {
		case int:
			if value > 0 {
				return value
			}
		case float64:
			if value > 0 {
				return int(value)
			}
		}
		return fallback
	}
	p.program.maxBoxes = read("max_boxes_count", p.program.maxBoxes)
	p.program.maxLines = read("max_lines_count", p.program.maxLines)
	p.program.maxLabels = read("max_labels_count", p.program.maxLabels)
	p.program.maxPolylines = read("max_polylines_count", p.program.maxPolylines)
}

func statefulBlockEnd(lines []statefulLogicalLine, index, parentIndent int) int {
	for index < len(lines) && lines[index].indent > parentIndent {
		index++
	}
	return index
}

func statefulLogicalSourceLines(source string) ([]statefulLogicalLine, error) {
	physical := sourceLines(normalizeSource(source))
	out := []statefulLogicalLine{}
	for index := 0; index < len(physical); index++ {
		line := physical[index]
		if strings.TrimSpace(line.text) == "" {
			continue
		}
		text := strings.TrimSpace(line.text)
		// Pine permits a statement to continue on an indented line when the
		// indentation is not a multiple of four spaces.  Four-space (or tab)
		// indentation starts a local block, while two-space indentation is a
		// wrapped expression.  The old scanner only recognized `:` prefixes,
		// which rejected valid scripts that wrap string concatenations as:
		//
		//   title = "first"
		//     + "second"
		//
		// Keep the first line's indentation as the block boundary while we
		// consume wrapped lines.  Delimiter-balanced calls are joined regardless
		// of indentation, as Pine allows arbitrary formatting inside parentheses.
		baseIndent := line.indent
		for index+1 < len(physical) {
			balance := statefulDelimiterBalance(text)
			nextLine := physical[index+1]
			next := strings.TrimSpace(nextLine.text)
			if next == "" {
				if balance > 0 {
					index++
					continue
				}
				break
			}
			wrapped := strings.HasPrefix(next, ":") ||
				(nextLine.indent > baseIndent && nextLine.indent%4 != 0)
			if balance <= 0 && !wrapped {
				break
			}
			index++
			text += " " + next
		}
		balance := statefulDelimiterBalance(text)
		if balance != 0 {
			return nil, fmt.Errorf("line %d: unbalanced expression", line.number)
		}
		out = append(out, statefulLogicalLine{line: line.number, indent: line.indent, text: text})
	}
	return out, nil
}

func statefulDelimiterBalance(text string) int {
	balance := 0
	var quote rune
	escaped := false
	for _, char := range text {
		if escaped {
			escaped = false
			continue
		}
		if char == '\\' {
			escaped = true
			continue
		}
		if char == '\'' || char == '"' {
			if quote == char {
				quote = 0
			} else if quote == 0 {
				quote = char
			}
			continue
		}
		if quote != 0 {
			continue
		}
		switch char {
		case '(', '[':
			balance++
		case ')', ']':
			balance--
		}
	}
	return balance
}

func statefulTopLevelAssignment(text string) int {
	index, operator := statefulAssignmentOperator(text)
	if operator == "=" {
		return index
	}
	return -1
}

func statefulAssignmentOperator(text string) (int, string) {
	depth := 0
	var quote byte
	for index := 0; index < len(text); index++ {
		char := text[index]
		if quote != 0 {
			if char == quote && (index == 0 || text[index-1] != '\\') {
				quote = 0
			}
			continue
		}
		if char == '\'' || char == '"' {
			quote = char
			continue
		}
		switch char {
		case '(', '[':
			depth++
		case ')', ']':
			depth--
		}
		if depth != 0 {
			continue
		}
		if index+1 < len(text) {
			candidate := text[index : index+2]
			if candidate == ":=" || candidate == "+=" || candidate == "-=" || candidate == "*=" || candidate == "/=" || candidate == "%=" {
				return index, candidate
			}
		}
		if char == '=' {
			previous, next := byte(0), byte(0)
			if index > 0 {
				previous = text[index-1]
			}
			if index+1 < len(text) {
				next = text[index+1]
			}
			if previous != '=' && previous != '!' && previous != '<' && previous != '>' && next != '=' {
				return index, "="
			}
		}
	}
	return -1, ""
}

// statefulTopLevelArrow is the => of a switch case outside parentheses and
// strings, or -1.
func statefulTopLevelArrow(text string) int {
	for index, depth := 0, 0; index < len(text); index++ {
		switch text[index] {
		case '"', '\'':
			index = stringEnd(text, index) - 1
		case '(', '[':
			depth++
		case ')', ']':
			depth--
		case '=':
			if depth == 0 && index+1 < len(text) && text[index+1] == '>' {
				return index
			}
		}
	}
	return -1
}

func statefulTopLevelWord(text, word string) int {
	depth := 0
	var quote byte
	for index := 0; index+len(word) <= len(text); index++ {
		char := text[index]
		if quote != 0 {
			if char == quote && (index == 0 || text[index-1] != '\\') {
				quote = 0
			}
			continue
		}
		if char == '\'' || char == '"' {
			quote = char
			continue
		}
		if char == '(' || char == '[' {
			depth++
			continue
		}
		if char == ')' || char == ']' {
			depth--
			continue
		}
		if depth == 0 && strings.HasPrefix(text[index:], word) {
			beforeOK := index == 0 || unicode.IsSpace(rune(text[index-1]))
			after := index + len(word)
			afterOK := after == len(text) || unicode.IsSpace(rune(text[after]))
			if beforeOK && afterOK {
				return index
			}
		}
	}
	return -1
}

// Expression AST and Pratt-style recursive descent parser.

type statefulExpr interface{ statefulExpression() }

type statefulLiteralExpr struct{ value statefulValue }

func (*statefulLiteralExpr) statefulExpression() {}

type statefulIdentifierExpr struct {
	name    string
	cell    statefulCellRef
	builtin statefulBuiltin
	// constant is the value of a builtinConstant, variable a builtinVariable.
	constant statefulValue
	variable pineVariable
}

func (*statefulIdentifierExpr) statefulExpression() {}

type statefulUnaryExpr struct {
	operator string
	value    statefulExpr
}

func (*statefulUnaryExpr) statefulExpression() {}

type statefulBinaryExpr struct {
	operator    statefulOperator
	left, right statefulExpr
}

func (*statefulBinaryExpr) statefulExpression() {}

type statefulTernaryExpr struct{ condition, whenTrue, whenFalse statefulExpr }

func (*statefulTernaryExpr) statefulExpression() {}

type statefulFieldExpr struct {
	receiver  statefulExpr
	name      string
	qualified string
	// member is what the name alone decides; constant its value when that is
	// all there is. slot is the field's index in records of slotType.
	member   statefulMember
	constant statefulValue
	variable pineVariable
	slotType *statefulType
	slot     int
}

func (*statefulFieldExpr) statefulExpression() {}

type statefulIndexExpr struct {
	receiver, index statefulExpr
	// state holds the receiver's past values (evaluateIndex).
	state statefulStateRef
}

func (*statefulIndexExpr) statefulExpression() {}

type statefulTupleExpr struct{ values []statefulExpr }

func (*statefulTupleExpr) statefulExpression() {}

type statefulCallArgument struct {
	name       string
	expression statefulExpr
}
type statefulCallExpr struct {
	callee    statefulExpr
	name      string
	generic   string
	arguments []statefulCallArgument
	// seq orders the calls of one program by source position.
	seq uint64
	// run is what the call's name stands for (callRun) and state what it keeps
	// between bars.
	run   statefulCallRun
	state statefulStateRef
}

func (*statefulCallExpr) statefulExpression() {}

type statefulTokenKind int

const (
	statefulTokenEOF statefulTokenKind = iota
	statefulTokenNumber
	statefulTokenString
	statefulTokenColor
	statefulTokenIdentifier
	statefulTokenOperator
	statefulTokenLeftParen
	statefulTokenRightParen
	statefulTokenLeftBracket
	statefulTokenRightBracket
	statefulTokenComma
	statefulTokenDot
	statefulTokenQuestion
	statefulTokenColon
	statefulTokenEquals
)

type statefulToken struct {
	kind statefulTokenKind
	text string
}

func parseStatefulExpression(text string) (statefulExpr, error) {
	return parseStatefulExpressionNamed(text, nil)
}

// parseStatefulExpressionNamed parses an expression whose variables resolve
// tells the program's names of.
func parseStatefulExpressionNamed(text string, resolve func(string) (string, bool)) (statefulExpr, error) {
	tokens, err := tokenizeStatefulExpression(text)
	if err != nil {
		return nil, err
	}
	parser := &statefulExpressionParser{tokens: tokens, resolve: resolve}
	expression, err := parser.parseTernary()
	if err != nil {
		return nil, err
	}
	if parser.peek().kind != statefulTokenEOF {
		return nil, fmt.Errorf("unexpected expression tail %q", parser.peek().text)
	}
	return expression, nil
}

func tokenizeStatefulExpression(text string) ([]statefulToken, error) {
	tokens := []statefulToken{}
	for index := 0; index < len(text); {
		char := text[index]
		if unicode.IsSpace(rune(char)) {
			index++
			continue
		}
		if char == '\'' || char == '"' {
			quote := char
			start := index + 1
			index++
			escaped := false
			for index < len(text) {
				if escaped {
					escaped = false
					index++
					continue
				}
				if text[index] == '\\' {
					escaped = true
					index++
					continue
				}
				if text[index] == quote {
					break
				}
				index++
			}
			if index >= len(text) {
				return nil, fmt.Errorf("unterminated string")
			}
			tokens = append(tokens, statefulToken{
				kind: statefulTokenString,
				text: decodePineStringLiteral(text[start:index]),
			})
			index++
			continue
		}
		if char == '#' {
			literal, next, ok := scanPineColorLiteral(text, index)
			if !ok {
				return nil, fmt.Errorf("invalid color literal %q", literal)
			}
			tokens = append(tokens, statefulToken{kind: statefulTokenColor, text: literal})
			index = next
			continue
		}
		if (char >= '0' && char <= '9') || (char == '.' && index+1 < len(text) && text[index+1] >= '0' && text[index+1] <= '9') {
			start := index
			index++
			for index < len(text) && ((text[index] >= '0' && text[index] <= '9') || text[index] == '.') {
				index++
			}
			index = exponentEnd(text, index)
			tokens = append(tokens, statefulToken{kind: statefulTokenNumber, text: text[start:index]})
			continue
		}
		if unicode.IsLetter(rune(char)) || char == '_' {
			start := index
			index++
			for index < len(text) && (unicode.IsLetter(rune(text[index])) || unicode.IsDigit(rune(text[index])) || text[index] == '_') {
				index++
			}
			tokens = append(tokens, statefulToken{kind: statefulTokenIdentifier, text: text[start:index]})
			continue
		}
		if index+1 < len(text) {
			pair := text[index : index+2]
			if pair == "==" || pair == "!=" || pair == ">=" || pair == "<=" {
				tokens = append(tokens, statefulToken{kind: statefulTokenOperator, text: pair})
				index += 2
				continue
			}
		}
		switch char {
		case '+', '-', '*', '/', '%', '<', '>':
			tokens = append(tokens, statefulToken{kind: statefulTokenOperator, text: string(char)})
		case '(':
			tokens = append(tokens, statefulToken{kind: statefulTokenLeftParen, text: "("})
		case ')':
			tokens = append(tokens, statefulToken{kind: statefulTokenRightParen, text: ")"})
		case '[':
			tokens = append(tokens, statefulToken{kind: statefulTokenLeftBracket, text: "["})
		case ']':
			tokens = append(tokens, statefulToken{kind: statefulTokenRightBracket, text: "]"})
		case ',':
			tokens = append(tokens, statefulToken{kind: statefulTokenComma, text: ","})
		case '.':
			tokens = append(tokens, statefulToken{kind: statefulTokenDot, text: "."})
		case '?':
			tokens = append(tokens, statefulToken{kind: statefulTokenQuestion, text: "?"})
		case ':':
			tokens = append(tokens, statefulToken{kind: statefulTokenColon, text: ":"})
		case '=':
			tokens = append(tokens, statefulToken{kind: statefulTokenEquals, text: "="})
		default:
			return nil, fmt.Errorf("unsupported token %q", char)
		}
		index++
	}
	tokens = append(tokens, statefulToken{kind: statefulTokenEOF})
	return tokens, nil
}

// exponentEnd is the end of the exponent (1e-10, 2E6) that starts at index, or
// index itself when there is none.
func exponentEnd(text string, index int) int {
	if index >= len(text) || text[index] != 'e' && text[index] != 'E' {
		return index
	}
	end := index + 1
	if end < len(text) && (text[end] == '+' || text[end] == '-') {
		end++
	}
	digits := end
	for end < len(text) && text[end] >= '0' && text[end] <= '9' {
		end++
	}
	if end == digits {
		return index
	}
	return end
}

// decodePineStringLiteral converts the escape sequences Pine accepts in a
// quoted string into their runtime characters.  Keeping this in the lexer is
// important: string values participate in concatenation, UDT fields, and
// drawing labels, so decoding later would make history/state snapshots differ
// from Pine's bar-by-bar values.  Unknown escapes retain their backslash to
// avoid silently changing user text.
func decodePineStringLiteral(raw string) string {
	if !strings.Contains(raw, "\\") {
		return raw
	}
	var builder strings.Builder
	builder.Grow(len(raw))
	for index := 0; index < len(raw); index++ {
		if raw[index] != '\\' {
			builder.WriteByte(raw[index])
			continue
		}
		if index+1 >= len(raw) {
			builder.WriteByte('\\')
			continue
		}
		index++
		switch raw[index] {
		case 'n':
			builder.WriteByte('\n')
		case 'r':
			builder.WriteByte('\r')
		case 't':
			builder.WriteByte('\t')
		case '\\':
			builder.WriteByte('\\')
		case '"':
			builder.WriteByte('"')
		case '\'':
			builder.WriteByte('\'')
		default:
			builder.WriteByte('\\')
			builder.WriteByte(raw[index])
		}
	}
	return builder.String()
}

type statefulExpressionParser struct {
	tokens  []statefulToken
	index   int
	resolve func(string) (string, bool)
	depth   int
}

func (p *statefulExpressionParser) peek() statefulToken { return p.tokens[p.index] }
func (p *statefulExpressionParser) next() statefulToken {
	token := p.tokens[p.index]
	p.index++
	return token
}

func (p *statefulExpressionParser) parseTernary() (statefulExpr, error) {
	if p.depth++; p.depth > maxExpressionDepth {
		return nil, errExpressionDepth
	}
	defer func() { p.depth-- }()
	condition, err := p.parseLogicalOr()
	if err != nil || p.peek().kind != statefulTokenQuestion {
		return condition, err
	}
	p.next()
	whenTrue, err := p.parseTernary()
	if err != nil {
		return nil, err
	}
	if p.next().kind != statefulTokenColon {
		return nil, fmt.Errorf("conditional expression missing ':'")
	}
	whenFalse, err := p.parseTernary()
	if err != nil {
		return nil, err
	}
	return &statefulTernaryExpr{condition: condition, whenTrue: whenTrue, whenFalse: whenFalse}, nil
}

func (p *statefulExpressionParser) parseLogicalOr() (statefulExpr, error) {
	return p.parseBinary(func() (statefulExpr, error) { return p.parseLogicalAnd() }, map[string]bool{"or": true})
}
func (p *statefulExpressionParser) parseLogicalAnd() (statefulExpr, error) {
	return p.parseBinary(func() (statefulExpr, error) { return p.parseComparison() }, map[string]bool{"and": true})
}
func (p *statefulExpressionParser) parseComparison() (statefulExpr, error) {
	return p.parseBinary(func() (statefulExpr, error) { return p.parseAdditive() }, map[string]bool{"==": true, "!=": true, ">": true, ">=": true, "<": true, "<=": true})
}
func (p *statefulExpressionParser) parseAdditive() (statefulExpr, error) {
	return p.parseBinary(func() (statefulExpr, error) { return p.parseMultiplicative() }, map[string]bool{"+": true, "-": true})
}
func (p *statefulExpressionParser) parseMultiplicative() (statefulExpr, error) {
	return p.parseBinary(func() (statefulExpr, error) { return p.parseUnary() }, map[string]bool{"*": true, "/": true, "%": true})
}

func (p *statefulExpressionParser) parseBinary(next func() (statefulExpr, error), operators map[string]bool) (statefulExpr, error) {
	left, err := next()
	if err != nil {
		return nil, err
	}
	for terms := 1; ; terms++ {
		if terms > maxExpressionTerms {
			return nil, errExpressionDepth
		}
		token := p.peek()
		op := token.text
		if token.kind == statefulTokenIdentifier && (op == "and" || op == "or") {
			// accepted below
		} else if token.kind != statefulTokenOperator {
			break
		}
		if !operators[op] {
			break
		}
		p.next()
		right, err := next()
		if err != nil {
			return nil, err
		}
		left = &statefulBinaryExpr{operator: statefulOperators[op], left: left, right: right}
	}
	return left, nil
}

func (p *statefulExpressionParser) parseUnary() (statefulExpr, error) {
	token := p.peek()
	if (token.kind == statefulTokenIdentifier && token.text == "not") ||
		(token.kind == statefulTokenOperator && (token.text == "-" || token.text == "+")) {
		p.next()
		if p.depth++; p.depth > maxExpressionDepth {
			return nil, errExpressionDepth
		}
		value, err := p.parseUnary()
		p.depth--
		if err != nil {
			return nil, err
		}
		return &statefulUnaryExpr{operator: token.text, value: value}, nil
	}
	return p.parsePrimary()
}

func (p *statefulExpressionParser) parsePrimary() (statefulExpr, error) {
	token := p.next()
	var expression statefulExpr
	switch token.kind {
	case statefulTokenNumber:
		value, ok := parseNumberLiteral(token.text)
		if !ok {
			return nil, fmt.Errorf("invalid number %q", token.text)
		}
		expression = &statefulLiteralExpr{value: statefulNumber(value)}
	case statefulTokenString:
		expression = &statefulLiteralExpr{value: statefulString(token.text)}
	case statefulTokenColor:
		expression = &statefulLiteralExpr{value: statefulColor(token.text)}
	case statefulTokenIdentifier:
		name := token.text
		// A function may share its name with a variable: change = change(close).
		if p.resolve != nil && p.peek().kind != statefulTokenLeftParen {
			name, _ = p.resolve(name)
		}
		expression = &statefulIdentifierExpr{name: name}
	case statefulTokenLeftParen:
		value, err := p.parseTernary()
		if err != nil {
			return nil, err
		}
		if p.next().kind != statefulTokenRightParen {
			return nil, fmt.Errorf("unclosed parenthesized expression")
		}
		expression = value
	case statefulTokenLeftBracket:
		values := []statefulExpr{}
		if p.peek().kind != statefulTokenRightBracket {
			for {
				value, err := p.parseTernary()
				if err != nil {
					return nil, err
				}
				values = append(values, value)
				if p.peek().kind != statefulTokenComma {
					break
				}
				p.next()
			}
		}
		if p.next().kind != statefulTokenRightBracket {
			return nil, fmt.Errorf("unclosed tuple")
		}
		expression = &statefulTupleExpr{values: values}
	default:
		return nil, fmt.Errorf("expected expression, got %q", token.text)
	}
	return p.parsePostfix(expression)
}

func (p *statefulExpressionParser) parsePostfix(expression statefulExpr) (statefulExpr, error) {
	for {
		switch p.peek().kind {
		case statefulTokenDot:
			p.next()
			name := p.next()
			if name.kind != statefulTokenIdentifier {
				return nil, fmt.Errorf("field name expected")
			}
			field := &statefulFieldExpr{receiver: expression, name: name.text}
			if id, ok := expression.(*statefulIdentifierExpr); ok {
				field.qualified = id.name + "." + name.text
			}
			expression = field
		case statefulTokenLeftBracket:
			p.next()
			index, err := p.parseTernary()
			if err != nil {
				return nil, err
			}
			if p.next().kind != statefulTokenRightBracket {
				return nil, fmt.Errorf("unclosed index")
			}
			expression = &statefulIndexExpr{receiver: expression, index: index}
		case statefulTokenOperator:
			if p.peek().text != "<" {
				return expression, nil
			}
			// Pine's collection.new<T>() and map.new<K, V>(). Comparisons are
			// consumed at their own precedence level, so '<' here can only
			// follow a callable expression.
			end, generics := p.typeArguments(p.index)
			if generics == nil {
				return expression, nil
			}
			p.index = end
			call, err := p.parseCall(expression)
			if err != nil {
				return nil, err
			}
			call.generic = strings.Join(generics, ",")
			expression = call
		case statefulTokenLeftParen:
			call, err := p.parseCall(expression)
			if err != nil {
				return nil, err
			}
			expression = call
		default:
			return expression, nil
		}
	}
}

// typeArguments reads <T> or <K, V> before a call, where a type may be dotted
// (chart.point) or itself generic (array<float>). It returns the index of the
// call's parenthesis; no types when the tokens are not type arguments.
func (p *statefulExpressionParser) typeArguments(index int) (int, []string) {
	generics := []string{}
	current := ""
	depth := 0
	for ; index < len(p.tokens); index++ {
		token := p.tokens[index]
		switch {
		case token.kind == statefulTokenOperator && token.text == "<":
			if depth > 0 {
				current += "<"
			}
			depth++
		case token.kind == statefulTokenOperator && token.text == ">":
			if depth--; depth > 0 {
				current += ">"
				continue
			}
			if current == "" || index+1 >= len(p.tokens) || p.tokens[index+1].kind != statefulTokenLeftParen {
				return index, nil
			}
			return index + 1, append(generics, current)
		case token.kind == statefulTokenIdentifier:
			current += token.text
		case token.kind == statefulTokenDot:
			current += "."
		case token.kind == statefulTokenComma && depth == 1:
			generics, current = append(generics, current), ""
		case token.kind == statefulTokenComma:
			current += ","
		default:
			return index, nil
		}
	}
	return index, nil
}

func (p *statefulExpressionParser) parseCall(callee statefulExpr) (*statefulCallExpr, error) {
	p.next()
	call := &statefulCallExpr{callee: callee, name: statefulExpressionName(callee), seq: statefulCallSequence.Add(1)}
	if p.peek().kind != statefulTokenRightParen {
		for {
			argument := statefulCallArgument{}
			if p.peek().kind == statefulTokenIdentifier && p.index+1 < len(p.tokens) && p.tokens[p.index+1].kind == statefulTokenEquals {
				argument.name = p.next().text
				p.next()
			}
			expression, err := p.parseTernary()
			if err != nil {
				return nil, err
			}
			argument.expression = expression
			call.arguments = append(call.arguments, argument)
			if p.peek().kind != statefulTokenComma {
				break
			}
			p.next()
		}
	}
	if p.next().kind != statefulTokenRightParen {
		return nil, fmt.Errorf("unclosed function call")
	}
	return call, nil
}

func statefulExpressionName(expression statefulExpr) string {
	switch value := expression.(type) {
	case *statefulIdentifierExpr:
		return value.name
	case *statefulFieldExpr:
		prefix := statefulExpressionName(value.receiver)
		if prefix == "" {
			return value.name
		}
		return prefix + "." + value.name
	default:
		return ""
	}
}
