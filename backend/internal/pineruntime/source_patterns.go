package pineruntime

import "regexp"

// Patterns the source scanners test on every line of a script. Building one
// costs more than matching it, so they are built once.
var (
	skippedStatementPattern      = regexp.MustCompile(`^(indicator|study|strategy|plot|hline|fill|alertcondition)\s*\(`)
	declarationExpressionPattern = regexp.MustCompile(`^(plot|hline|fill|alertcondition|line\.new|box\.new|label\.new|table\.new|line\.set_|box\.set_|label\.set_|table\.cell)\s*\(`)
	drawingCallPattern           = regexp.MustCompile(`(?:line|box|label|table)\.(?:new|set_|cell)\s*\(`)
	persistentAssignmentPattern  = regexp.MustCompile(`^(?:var|varip)\b`)
	tableCellCallPattern         = regexp.MustCompile(`^table\.cell\s*\(`)
	parameterTypePattern         = regexp.MustCompile(`^(?:float|int|bool|color|string|series|simple)\s+`)
	parameterNamePattern         = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*$`)
	inputCallPattern             = regexp.MustCompile(`^(input(?:\.[A-Za-z_]+)?)\s*\(`)
	ifStatementPattern           = regexp.MustCompile(`(?i)^\s*if\b`)
	hlineAssignmentPattern       = regexp.MustCompile(`^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*hline\s*\(`)
	collectionPattern            = regexp.MustCompile(`\b(array\.(new(?:_[A-Za-z]+)?|from)|map\.|matrix\.)`)
	plotMarkerPattern            = regexp.MustCompile(`\b(plotshape|plotchar|plotarrow)\s*\(`)
	typeDeclarationPattern       = regexp.MustCompile(`(?m)^\s*type\s+[A-Za-z_][A-Za-z0-9_]*\s*$`)
	tupleAssignmentPattern       = regexp.MustCompile(`(?m)^\s*\[[^\]]+\]\s*=`)
	loopPattern                  = regexp.MustCompile(`(?m)^\s*(for|while)\s+`)
)
