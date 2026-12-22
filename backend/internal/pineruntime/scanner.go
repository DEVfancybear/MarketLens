package pineruntime

import (
	"regexp"
	"strconv"
	"strings"
	"unicode"
)

type callArguments struct {
	positional []string
	named      map[string]string
}

type sourceLine struct {
	number int
	indent int
	text   string
}

func stripLineComment(line string) string {
	var quote rune
	escaped := false
	runes := []rune(line)
	for i, ch := range runes {
		if escaped {
			escaped = false
			continue
		}
		if ch == '\\' {
			escaped = true
			continue
		}
		if ch == '"' || ch == '\'' {
			if quote == ch {
				quote = 0
			} else if quote == 0 {
				quote = ch
			}
			continue
		}
		if quote == 0 && ch == '/' && i+1 < len(runes) && runes[i+1] == '/' {
			return string(runes[:i])
		}
	}
	return line
}

func normalizeSource(source string) string {
	source = strings.ReplaceAll(source, "\r\n", "\n")
	source = strings.ReplaceAll(source, "\r", "\n")
	lines := strings.Split(source, "\n")
	for i, line := range lines {
		lines[i] = stripLineComment(line)
	}
	return strings.Join(lines, "\n")
}

func isIdentChar(ch byte) bool {
	return ch == '_' || ch == '.' || unicode.IsLetter(rune(ch)) || unicode.IsDigit(rune(ch))
}

func findCallBodies(source, name string) []string {
	out := []string{}
	for index := 0; index < len(source); {
		found := strings.Index(source[index:], name)
		if found < 0 {
			break
		}
		found += index
		open, end := callAt(source, name, found)
		if open < 0 {
			index = found + len(name)
			continue
		}
		if end < 0 {
			break
		}
		out = append(out, source[open+1:end-1])
		index = end
	}
	return out
}

// callAt reads a call of name at source[at:]. open is where its argument list
// starts, -1 when no such call stands there; end is just past the call, -1 when
// the list is never closed.
func callAt(source, name string, at int) (open, end int) {
	if !strings.HasPrefix(source[at:], name) || (at > 0 && isIdentChar(source[at-1])) {
		return -1, -1
	}
	open = at + len(name)
	for open < len(source) && unicode.IsSpace(rune(source[open])) {
		open++
	}
	if open >= len(source) || source[open] != '(' {
		return -1, -1
	}
	depth := 0
	for i := open; i < len(source); i++ {
		switch source[i] {
		case '"', '\'':
			i = stringEnd(source, i) - 1
		case '\\':
			i++
		case '(':
			depth++
		case ')':
			depth--
			if depth == 0 {
				return open, i + 1
			}
		}
	}
	return open, -1
}

// stringEnd is just past the string literal whose opening quote is source[at].
func stringEnd(source string, at int) int {
	for i := at + 1; i < len(source); i++ {
		switch source[i] {
		case '\\':
			i++
		case source[at]:
			return i + 1
		}
	}
	return len(source)
}

func splitTopLevel(input string) []string {
	out := []string{}
	depth := 0
	start := 0
	var quote byte
	escaped := false
	for i := 0; i < len(input); i++ {
		ch := input[i]
		if escaped {
			escaped = false
			continue
		}
		if ch == '\\' {
			escaped = true
			continue
		}
		if ch == '"' || ch == '\'' {
			if quote == ch {
				quote = 0
			} else if quote == 0 {
				quote = ch
			}
			continue
		}
		if quote != 0 {
			continue
		}
		switch ch {
		case '(', '[':
			depth++
		case ')', ']':
			depth--
		case ',':
			if depth == 0 {
				if part := strings.TrimSpace(input[start:i]); part != "" {
					out = append(out, part)
				}
				start = i + 1
			}
		}
	}
	if part := strings.TrimSpace(input[start:]); part != "" {
		out = append(out, part)
	}
	return out
}

func topLevelEquals(input string) int {
	depth := 0
	var quote byte
	escaped := false
	for i := 0; i < len(input); i++ {
		ch := input[i]
		if escaped {
			escaped = false
			continue
		}
		if ch == '\\' {
			escaped = true
			continue
		}
		if ch == '"' || ch == '\'' {
			if quote == ch {
				quote = 0
			} else if quote == 0 {
				quote = ch
			}
			continue
		}
		if quote != 0 {
			continue
		}
		if ch == '(' || ch == '[' {
			depth++
		} else if ch == ')' || ch == ']' {
			depth--
		} else if ch == '=' && depth == 0 {
			prev, next := byte(0), byte(0)
			if i > 0 {
				prev = input[i-1]
			}
			if i+1 < len(input) {
				next = input[i+1]
			}
			if !strings.ContainsRune("<>=!", rune(prev)) && next != '=' {
				return i
			}
		}
	}
	return -1
}

func parseCallArguments(body string) callArguments {
	args := callArguments{named: map[string]string{}}
	for _, part := range splitTopLevel(body) {
		if eq := topLevelEquals(part); eq > 0 {
			args.named[strings.TrimSpace(part[:eq])] = strings.TrimSpace(part[eq+1:])
		} else {
			args.positional = append(args.positional, strings.TrimSpace(part))
		}
	}
	return args
}

func unquote(input string) (string, bool) {
	trimmed := strings.TrimSpace(input)
	if len(trimmed) < 2 {
		return "", false
	}
	quote := trimmed[0]
	if (quote != '"' && quote != '\'') || trimmed[len(trimmed)-1] != quote {
		return "", false
	}
	value, err := strconv.Unquote(trimmed)
	if err == nil {
		return value, true
	}
	return trimmed[1 : len(trimmed)-1], true
}

func parseBoolLiteral(input string) (bool, bool) {
	switch strings.ToLower(strings.TrimSpace(input)) {
	case "true":
		return true, true
	case "false":
		return false, true
	default:
		return false, false
	}
}

func parseNumberLiteral(input string) (float64, bool) {
	value, err := strconv.ParseFloat(strings.TrimSpace(input), 64)
	return value, err == nil
}

func isHexDigit(ch byte) bool {
	return (ch >= '0' && ch <= '9') ||
		(ch >= 'a' && ch <= 'f') ||
		(ch >= 'A' && ch <= 'F')
}

// scanPineColorLiteral recognizes Pine's #RRGGBB and #RRGGBBAA literal forms.
// Both the vector and stateful expression lexers use this scanner so color
// syntax cannot diverge between the two generic execution paths.
func scanPineColorLiteral(input string, start int) (literal string, next int, ok bool) {
	if start < 0 || start >= len(input) || input[start] != '#' {
		return "", start, false
	}
	end := start + 1
	for end < len(input) && isHexDigit(input[end]) {
		end++
	}
	digits := end - start - 1
	return input[start:end], end, digits == 6 || digits == 8
}

func parsePineColorLiteral(input string) (string, bool) {
	trimmed := strings.TrimSpace(input)
	literal, next, ok := scanPineColorLiteral(trimmed, 0)
	return literal, ok && next == len(trimmed)
}

func sourceLines(cleaned string) []sourceLine {
	rawLines := strings.Split(cleaned, "\n")
	lines := make([]sourceLine, 0, len(rawLines))
	for i, raw := range rawLines {
		indent := 0
		for _, ch := range raw {
			if ch == ' ' {
				indent++
			} else if ch == '\t' {
				indent += 4
			} else {
				break
			}
		}
		lines = append(lines, sourceLine{
			number: i + 1,
			indent: indent,
			text:   strings.TrimSuffix(strings.TrimSpace(raw), ";"),
		})
	}
	return lines
}

var assignmentRe = regexp.MustCompile(`^(?:(?:export\s+)?(?:(?:var|varip|const|simple|series)\s+)*(?:float|int|bool|color|string|line|label|box|table)\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*(:=|=)\s*(.+)$`)
var compoundAssignmentRe = regexp.MustCompile(`^([A-Za-z_][A-Za-z0-9_]*)\s*([+\-*/])=\s*(.+)$`)
var functionDefinitionRe = regexp.MustCompile(`^([A-Za-z_][A-Za-z0-9_]*)\s*\((.*)\)\s*=>\s*(.*)$`)

func assignmentMatch(text string) []string {
	return assignmentRe.FindStringSubmatch(text)
}

func compoundAssignmentMatch(text string) []string {
	return compoundAssignmentRe.FindStringSubmatch(text)
}

func functionDefinitionMatch(text string) []string {
	return functionDefinitionRe.FindStringSubmatch(text)
}
