package pineruntime

import (
	"context"
	"fmt"
	"math"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
)

// namedColors are Pine's color.* constants as TradingView defines them (v5/v6
// reference, checked against a study's plot defaults on tradingview.com).
var namedColors = map[string]string{
	"color.blue":    "#2962ff",
	"color.orange":  "#ff9800",
	"color.green":   "#4caf50",
	"color.red":     "#f23645",
	"color.purple":  "#9c27b0",
	"color.aqua":    "#00bcd4",
	"color.lime":    "#00e676",
	"color.fuchsia": "#e040fb",
	"color.maroon":  "#880e4f",
	"color.navy":    "#311b92",
	"color.olive":   "#808000",
	"color.teal":    "#089981",
	"color.yellow":  "#fdd835",
	"color.white":   "#ffffff",
	"color.black":   "#363a45",
	"color.gray":    "#787b86",
	"color.grey":    "#787b86",
	"color.silver":  "#b2b5be",
	"blue":          "#2962ff",
	"orange":        "#ff9800",
	"green":         "#4caf50",
	"red":           "#f23645",
	"purple":        "#9c27b0",
	"aqua":          "#00bcd4",
	"lime":          "#00e676",
	"fuchsia":       "#e040fb",
	"maroon":        "#880e4f",
	"navy":          "#311b92",
	"olive":         "#808000",
	"teal":          "#089981",
	"yellow":        "#fdd835",
	"white":         "#ffffff",
	"black":         "#363a45",
	"gray":          "#787b86",
	"grey":          "#787b86",
	"silver":        "#b2b5be",
}

var defaultColors = []string{
	"#2962ff",
	"#ff6d00",
	"#26a69a",
	"#ab47bc",
	"#00bcd4",
	"#ef5350",
}

// Declaration arguments are positional in Pine's public signatures even
// though most published scripts use named arguments after shorttitle. Keeping
// the canonical order here makes metadata extraction independent of formatting
// style and lets future consumers inspect the exact script-wide properties.
var indicatorDeclarationProperties = []string{
	"title",
	"shorttitle",
	"overlay",
	"format",
	"precision",
	"scale",
	"max_bars_back",
	"timeframe",
	"timeframe_gaps",
	"explicit_plot_zorder",
	"max_lines_count",
	"max_labels_count",
	"max_boxes_count",
	"calc_bars_count",
	"max_polylines_count",
	"dynamic_requests",
	"behind_chart",
}

// study() is retained for legacy source compatibility. Pine renamed its final
// pair of dataset arguments when indicator() replaced it.
var studyDeclarationProperties = []string{
	"title",
	"shorttitle",
	"overlay",
	"format",
	"precision",
	"scale",
	"max_bars_back",
	"resolution",
	"resolution_gaps",
}

func ExtractMeta(source string) ScriptMeta {
	cleaned := normalizeSource(source)
	version := pineSourceVersion(source)
	body := ""
	declarationProperties := indicatorDeclarationProperties
	if bodies := findCallBodies(cleaned, "indicator"); len(bodies) > 0 {
		body = bodies[0]
	} else if bodies := findCallBodies(cleaned, "study"); len(bodies) > 0 {
		body = bodies[0]
		declarationProperties = studyDeclarationProperties
	}
	if body == "" {
		return ScriptMeta{Name: "Untitled script", Overlay: true, Version: version}
	}
	args := parseCallArguments(body)
	properties := extractDeclarationProperties(args, declarationProperties)
	name := "Untitled script"
	if value, ok := properties["title"].(string); ok {
		name = value
	}
	shortTitle := ""
	if value, ok := properties["shorttitle"].(string); ok {
		shortTitle = strings.TrimSpace(value)
	}
	overlay := false
	if value, ok := properties["overlay"].(bool); ok {
		overlay = value
	}
	timeframe := ""
	if value, ok := properties["timeframe"].(string); ok {
		timeframe = value
	} else if value, ok := properties["resolution"].(string); ok {
		timeframe = value
	}
	if len(properties) == 0 {
		properties = nil
	}
	return ScriptMeta{Name: name, ShortTitle: shortTitle, Overlay: overlay, Timeframe: timeframe, Version: version, Properties: properties}
}

func extractDeclarationProperties(args callArguments, positionalNames []string) map[string]any {
	properties := map[string]any{}
	for index, raw := range args.positional {
		if index >= len(positionalNames) {
			break
		}
		if value, ok := parseDeclarationProperty(raw); ok {
			properties[positionalNames[index]] = value
		}
	}
	// Pine allows callers to switch to named arguments at any point. A named
	// value is authoritative if malformed source happens to repeat a positional
	// parameter; the Pine compiler itself remains responsible for rejecting the
	// duplicate when full declaration validation is implemented.
	for key, raw := range args.named {
		if value, ok := parseDeclarationProperty(raw); ok {
			properties[key] = value
		}
	}
	return properties
}

var pineVersionPattern = regexp.MustCompile(`(?m)^\s*//@version\s*=\s*(\d+)\b`)
var declarationEnumPattern = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_.]*$`)

func pineSourceVersion(cleaned string) int {
	match := pineVersionPattern.FindStringSubmatch(cleaned)
	if len(match) < 2 {
		// Pine defaults unannotated sources to the legacy language version. The
		// value is metadata only; unsupported legacy syntax still fails closed.
		return 1
	}
	value, ok := parseNumberLiteral(match[1])
	if !ok || value < 1 {
		return 1
	}
	return int(math.Round(value))
}

func parseDeclarationProperty(raw string) (any, bool) {
	trimmed := strings.TrimSpace(raw)
	if value, ok := parseBoolLiteral(trimmed); ok {
		return value, true
	}
	if value, ok := parseNumberLiteral(trimmed); ok {
		if math.Trunc(value) == value {
			return int(value), true
		}
		return value, true
	}
	if value, ok := unquote(trimmed); ok {
		return value, true
	}
	if strings.EqualFold(trimmed, "na") {
		return nil, true
	}
	if trimmed != "" && declarationEnumPattern.MatchString(trimmed) {
		return trimmed, true
	}
	return nil, false
}

func inputCallName(expression string) string {
	trimmed := strings.TrimSpace(expression)
	match := inputCallPattern.FindStringSubmatch(trimmed)
	if len(match) == 0 {
		return ""
	}
	return match[1]
}

func inferInputKind(callName string, args callArguments, defaultExpression string) string {
	if strings.Contains(callName, ".") {
		switch strings.Split(callName, ".")[1] {
		case "int":
			return "int"
		case "float", "price":
			return "float"
		case "bool":
			return "bool"
		case "color":
			return "color"
		case "source":
			return "source"
		case "timeframe":
			return "timeframe"
		case "string", "symbol", "session", "text_area", "enum", "time":
			return "string"
		}
	}
	typeName := strings.TrimSpace(args.named["type"])
	if strings.HasSuffix(typeName, ".integer") || strings.HasSuffix(typeName, ".int") || typeName == "integer" {
		return "int"
	}
	if strings.HasSuffix(typeName, ".float") || typeName == "float" {
		return "float"
	}
	if strings.HasSuffix(typeName, ".bool") || typeName == "bool" {
		return "bool"
	}
	if strings.HasSuffix(typeName, ".color") || typeName == "color" {
		return "color"
	}
	if strings.HasSuffix(typeName, ".source") || typeName == "source" {
		return "source"
	}
	if strings.HasSuffix(typeName, ".string") || typeName == "string" {
		return "string"
	}
	def := strings.TrimSpace(defaultExpression)
	if _, ok := parseBoolLiteral(def); ok {
		return "bool"
	}
	if _, ok := parsePineColorLiteral(def); strings.HasPrefix(def, "color.") || ok {
		return "color"
	}
	if _, ok := unquote(def); ok {
		return "string"
	}
	switch strings.ToLower(def) {
	case "open", "high", "low", "close", "hl2", "hlc3", "ohlc4", "hlcc4", "volume":
		return "source"
	}
	if value, ok := parseNumberLiteral(def); ok {
		if math.Trunc(value) == value {
			return "int"
		}
		return "float"
	}
	return "string"
}

func inputDefaultValue(expression, kind string) InputValue {
	raw := strings.TrimSpace(expression)
	switch kind {
	case "bool":
		if value, ok := parseBoolLiteral(raw); ok {
			return value
		}
		return false
	case "int":
		if value, ok := parseNumberLiteral(raw); ok {
			return int(math.Round(value))
		}
		return 0
	case "float":
		if value, ok := parseNumberLiteral(raw); ok {
			return value
		}
		return float64(0)
	case "color":
		return resolveColor(raw, "#2962ff")
	case "source":
		if value, ok := unquote(raw); ok {
			return value
		}
		if raw == "" {
			return "close"
		}
		return raw
	default:
		if value, ok := unquote(raw); ok {
			return value
		}
		return raw
	}
}

func parseListLiteral(raw string) []InputValue {
	trimmed := strings.TrimSpace(raw)
	if !strings.HasPrefix(trimmed, "[") || !strings.HasSuffix(trimmed, "]") {
		return nil
	}
	values := []InputValue{}
	for _, part := range splitTopLevel(trimmed[1 : len(trimmed)-1]) {
		if value, ok := unquote(part); ok {
			values = append(values, value)
		} else if value, ok := parseBoolLiteral(part); ok {
			values = append(values, value)
		} else if value, ok := parseNumberLiteral(part); ok {
			values = append(values, value)
		} else if strings.TrimSpace(part) != "" {
			values = append(values, strings.TrimSpace(part))
		}
	}
	return values
}

func sourceInputOptions(defaultValue InputValue) []InputValue {
	defaults := []InputValue{"open", "high", "low", "close", "hl2", "hlc3", "ohlc4", "hlcc4", "volume"}
	value := fmt.Sprint(defaultValue)
	for _, item := range defaults {
		if item == value {
			return defaults
		}
	}
	return append([]InputValue{value}, defaults...)
}

// inputParameters are the parameters of the input functions in order. A list as
// the third argument is options, which int and float take instead of a range.
var inputParameters = map[string]string{
	"input":           "defval title tooltip inline group",
	"input.int":       "defval title minval maxval step tooltip inline group",
	"input.float":     "defval title minval maxval step tooltip inline group",
	"input.string":    "defval title options tooltip inline group",
	"input.timeframe": "defval title options tooltip inline group",
	"input.session":   "defval title options tooltip inline group",
	"input.enum":      "defval title options tooltip inline group",
	"input.text_area": "defval title tooltip group",
	"input.source":    "defval title tooltip inline group",
	"input.symbol":    "defval title tooltip inline group",
	"input.bool":      "defval title tooltip inline group",
	"input.color":     "defval title tooltip inline group",
	"input.price":     "defval title tooltip inline group",
	"input.time":      "defval title tooltip inline group",
}

const legacyInputParameters = "defval title type minval maxval confirm step options tooltip inline group"

func parseInputDefinition(key, expression string, version int, enums map[string]*statefulEnum) (InputDefinition, bool) {
	callName := inputCallName(expression)
	if callName == "" {
		return InputDefinition{}, false
	}
	bodies := findCallBodies(strings.TrimSpace(expression), callName)
	if len(bodies) == 0 || strings.TrimSpace(expression) != callName+"("+bodies[0]+")" {
		return InputDefinition{}, false
	}
	args := parseCallArguments(bodies[0])
	parameters := inputParameters[callName]
	if callName == "input" && version < 5 {
		parameters = legacyInputParameters
	} else if len(args.positional) > 2 && strings.HasPrefix(strings.TrimSpace(args.positional[2]), "[") {
		parameters = inputParameters["input.string"]
	}
	names := strings.Fields(parameters)
	argument := func(name string) string { return rawArg(args, name, slices.Index(names, name)) }
	text := func(name string) string {
		value, _ := unquote(argument(name))
		return value
	}
	number := func(name string) *float64 {
		if value, ok := parseNumberLiteral(argument(name)); ok {
			return &value
		}
		return nil
	}
	if args.named["type"] == "" && slices.Contains(names, "type") {
		args.named["type"] = argument("type")
	}
	kind := inferInputKind(callName, args, argument("defval"))
	def := InputDefinition{
		Key:          key,
		Title:        key,
		Kind:         kind,
		DefaultValue: inputDefaultValue(argument("defval"), kind),
		Options:      parseListLiteral(argument("options")),
		Group:        text("group"),
		Inline:       text("inline"),
		Tooltip:      text("tooltip"),
		Min:          number("minval"),
		Max:          number("maxval"),
		Step:         number("step"),
	}
	if title, ok := unquote(argument("title")); ok {
		def.Title = title
	}
	switch {
	case callName == "input.enum":
		def.DefaultValue, def.Options = enumChoices(def.DefaultValue, def.Options, enums)
	case callName == "input.time":
		def.DefaultValue = inputTimeText(argument("defval"))
	case len(def.Options) == 0 && kind == "source":
		def.Options = sourceInputOptions(def.DefaultValue)
	}
	return def, true
}

// enumChoices are the titles of enum members, which is what the settings show
// and send back. Without options every member can be chosen.
func enumChoices(chosen InputValue, options []InputValue, enums map[string]*statefulEnum) (InputValue, []InputValue) {
	titles := map[InputValue]InputValue{}
	for _, enum := range enums {
		for _, member := range enum.members {
			titles[enum.name+"."+member.name] = member.title
		}
	}
	name, _, _ := strings.Cut(fmt.Sprint(chosen), ".")
	if enum := enums[name]; enum != nil && len(options) == 0 {
		for _, member := range enum.members {
			options = append(options, member.title)
		}
	}
	title := func(value InputValue) InputValue {
		if title, ok := titles[value]; ok {
			return title
		}
		return value
	}
	for index, option := range options {
		options[index] = title(option)
	}
	return title(chosen), options
}

// inputTimeText is the default of input.time() as the settings show it. A time
// that depends on the time zone of the symbol has none in its text.
func inputTimeText(expression string) string {
	at := func(timezone string) (float64, bool) {
		program, err := parseStatefulProgram("//@version=6\nindicator(\"\")\nat = " + expression)
		if err != nil {
			return 0, false
		}
		vm := newStatefulVM(context.Background(), program, CompileRequest{Timezone: timezone}, []Candle{{}})
		if vm.run() != nil {
			return 0, false
		}
		cell := vm.global.cells["at"]
		return cell.value.number, cell.value.kind == statefulValueNumber
	}
	utc, ok := at("UTC")
	if !ok {
		return ""
	}
	pattern := "yyyy-MM-dd HH:mm"
	if local, _ := at("Asia/Tokyo"); local == utc {
		pattern += " Z"
	}
	return formatPineTime(utc, pattern, time.UTC)
}

func ExtractInputs(source string) []InputDefinition {
	cleaned := normalizeSource(source)
	defs := []InputDefinition{}
	seen := map[string]bool{}
	version := pineSourceVersion(source)
	var enums map[string]*statefulEnum
	if strings.Contains(cleaned, "input.enum") {
		if program, err := parseStatefulProgram(source); err == nil {
			enums = program.enums
		}
	}
	for _, line := range sourceLines(cleaned) {
		match := assignmentMatch(line.text)
		if len(match) == 0 {
			continue
		}
		if def, ok := parseInputDefinition(match[1], strings.TrimSpace(match[3]), version, enums); ok && !seen[def.Key] {
			seen[def.Key] = true
			defs = append(defs, def)
		}
	}
	for _, input := range declaredInputs(ExtractMeta(source)) {
		defs = append(defs, input.InputDefinition)
	}
	return defs
}

// isGradientFill reports the fill() with top and bottom values and colours.
// Where the other ones have their title it has a price.
func isGradientFill(args callArguments) bool {
	for _, name := range []string{"top_value", "bottom_value", "top_color", "bottom_color"} {
		if args.named[name] != "" {
			return true
		}
	}
	if len(args.positional) < 6 {
		return false
	}
	_, titled := unquote(args.positional[3])
	return !titled
}

func styleKey(target, id string) string {
	return target + ":" + id
}

func styleFieldKey(key, field string) string {
	return key + "." + field
}

func resolveColor(expression, fallback string) string {
	trimmed := strings.TrimSpace(expression)
	if trimmed == "" {
		return fallback
	}
	if literal, ok := parsePineColorLiteral(trimmed); ok {
		return literal
	}
	if color, ok := namedColors[trimmed]; ok {
		return color
	}
	if strings.HasPrefix(trimmed, "color.rgb(") {
		if bodies := findCallBodies(trimmed, "color.rgb"); len(bodies) > 0 {
			args := parseCallArguments(bodies[0])
			component := func(name string, index int) float64 {
				expression := args.named[name]
				if expression == "" && len(args.positional) > index {
					expression = args.positional[index]
				}
				if expression == "" && name == "transp" {
					return 0
				}
				if value, ok := parseNumberLiteral(expression); ok {
					return value
				}
				return math.NaN()
			}
			if color := pineRGBColor(component("red", 0), component("green", 1), component("blue", 2), component("transp", 3)); color != "" {
				return color
			}
		}
		return fallback
	}
	if strings.HasPrefix(trimmed, "color.new(") {
		body := ""
		if bodies := findCallBodies(trimmed, "color.new"); len(bodies) > 0 {
			body = bodies[0]
		}
		if body != "" {
			args := parseCallArguments(body)
			base := ""
			if len(args.positional) > 0 {
				base = args.positional[0]
			}
			transp := args.named["transp"]
			if transp == "" && len(args.positional) > 1 {
				transp = args.positional[1]
			}
			color := resolveColor(base, fallback)
			if value, ok := parseNumberLiteral(transp); ok {
				return withTransparency(color, value)
			}
			return color
		}
	}
	return fallback
}

// pineRGBColor is color.rgb(red, green, blue, transp): components clamp to
// 0-255, transp (0-100, absent = opaque) becomes alpha; na makes the colour na ("").
func pineRGBColor(red, green, blue, transp float64) string {
	if !usable(red) || !usable(green) || !usable(blue) {
		return ""
	}
	channel := func(value float64) int { return int(math.Max(0, math.Min(255, math.Round(value)))) }
	color := fmt.Sprintf("#%02x%02x%02x", channel(red), channel(green), channel(blue))
	if usable(transp) && transp != 0 {
		return withTransparency(color, transp)
	}
	return color
}

// withTransparency is the colour at another transparency; its own is dropped.
func withTransparency(color string, transparency float64) string {
	rgba, ok := parsePineRGBA(color)
	if !ok {
		return color
	}
	alpha := 1 - math.Max(0, math.Min(100, transparency))/100
	return fmt.Sprintf("rgba(%.0f, %.0f, %.0f, %.3f)", rgba[0], rgba[1], rgba[2], alpha)
}

// parsePineRGBA reads the colours the runtime writes, "#rrggbb", "#rrggbbaa" and
// "rgba(r, g, b, a)", as red, green, blue and Pine's transparency (0 to 100).
func parsePineRGBA(color string) (rgba [4]float64, ok bool) {
	color = strings.TrimSpace(color)
	if literal, isHex := parsePineColorLiteral(color); isHex {
		for index := range 3 {
			rgba[index] = float64(hexPair(literal[1+2*index : 3+2*index]))
		}
		if len(literal) >= 9 {
			rgba[3] = 100 - float64(hexPair(literal[7:9]))/255*100
		}
		return rgba, true
	}
	if color == "transparent" {
		return [4]float64{3: 100}, true
	}
	body, isRGB := strings.CutPrefix(color, "rgb")
	if !isRGB {
		return rgba, false
	}
	parts := strings.Split(strings.Trim(strings.TrimPrefix(body, "a"), "() "), ",")
	if len(parts) < 3 || len(parts) > 4 {
		return rgba, false
	}
	for index, part := range parts {
		value, err := strconv.ParseFloat(strings.TrimSpace(part), 64)
		if err != nil {
			return rgba, false
		}
		rgba[index] = value
	}
	if len(parts) == 4 {
		rgba[3] = 100 - rgba[3]*100
	}
	return rgba, true
}

func hexPair(input string) int {
	value, _ := parseIntBase(input, 16)
	return int(value)
}

func parseIntBase(input string, base int) (int64, error) {
	var out int64
	for _, ch := range input {
		var digit int64
		switch {
		case ch >= '0' && ch <= '9':
			digit = int64(ch - '0')
		case ch >= 'a' && ch <= 'f':
			digit = int64(ch-'a') + 10
		case ch >= 'A' && ch <= 'F':
			digit = int64(ch-'A') + 10
		default:
			return 0, fmt.Errorf("invalid digit")
		}
		if digit >= int64(base) {
			return 0, fmt.Errorf("invalid digit")
		}
		out = out*int64(base) + digit
	}
	return out, nil
}

func lineStyle(expression string) int {
	key := strings.ToLower(strings.TrimSpace(expression))
	for _, prefix := range []string{"plot.linestyle_", "plot.style_", "line.style_", "hline.style_"} {
		key = strings.TrimPrefix(key, prefix)
	}
	switch key {
	case "dotted":
		return 1
	case "dashed":
		return 2
	case "large_dashed":
		return 3
	case "sparse_dotted":
		return 4
	default:
		return 0
	}
}

func lineWidth(expression string, fallback int) int {
	value, ok := parseNumberLiteral(expression)
	if !ok {
		return fallback
	}
	// Pine has no upper bound: TradingView draws plot(linewidth=8) 8 px wide.
	return int(math.Max(1, math.Round(value)))
}

func visualEditable(args callArguments) bool {
	raw := strings.TrimSpace(args.named["editable"])
	if raw == "" {
		return true
	}
	editable, ok := parseBoolLiteral(raw)
	return !ok || editable
}

func sourceAssignmentExpressions(cleaned string) map[string]string {
	assignments := map[string]string{}
	for _, line := range sourceLines(cleaned) {
		match := assignmentMatch(line.text)
		if len(match) == 0 {
			continue
		}
		assignments[match[1]] = strings.TrimSpace(match[3])
	}
	return assignments
}

var colorSeriesDependencyPattern = regexp.MustCompile(
	`(?i)(?:^|[^A-Za-z0-9_.])(?:open|high|low|close|volume|time|bar_index|` +
		`hl2|hlc3|ohlc4|hlcc4|barstate\.[A-Za-z_]+|ta\.[A-Za-z_]+|request\.[A-Za-z_]+)(?:$|[^A-Za-z0-9_.])`,
)

var colorIdentifierPattern = regexp.MustCompile(`[A-Za-z_][A-Za-z0-9_]*`)

// A single Style color override cannot represent a Pine series-color palette.
// Detect series-dependent color expressions so the UI does not manufacture a
// fallback override that flattens all per-bar colors into one color.
func plotColorMayVary(cleaned, expression string) bool {
	assignments := sourceAssignmentExpressions(cleaned)
	var visit func(string, map[string]bool) bool
	visit = func(raw string, visiting map[string]bool) bool {
		text := strings.TrimSpace(raw)
		if text == "" {
			return false
		}
		if strings.Contains(text, "?") ||
			ifStatementPattern.MatchString(text) ||
			colorSeriesDependencyPattern.MatchString(text) {
			return true
		}
		for _, identifier := range colorIdentifierPattern.FindAllString(text, -1) {
			if visiting[identifier] {
				continue
			}
			dependency, exists := assignments[identifier]
			if !exists {
				continue
			}
			next := make(map[string]bool, len(visiting)+1)
			for key, value := range visiting {
				next[key] = value
			}
			next[identifier] = true
			if visit(dependency, next) {
				return true
			}
		}
		return false
	}
	return visit(expression, map[string]bool{})
}

func hlineVariableName(line string) string {
	match := hlineAssignmentPattern.FindStringSubmatch(line)
	if len(match) == 0 {
		return ""
	}
	return match[1]
}

func intPtr(value int) *int { return &value }

func schemaColorContext(cleaned string) *evalContext {
	context := &evalContext{
		candles: []Candle{{
			Time: 1, Open: 1, High: 1, Low: 1, Close: 1, Volume: 1,
		}},
		variables: map[string]pineValue{},
		functions: map[string]pineFunction{},
		symbol:    pineSymbolInfo{kind: "forex", mintick: 0.00001, timezone: "UTC"},
	}
	errors := []RuntimeError{}
	readAssignments(cleaned, context, &errors)
	return context
}

func schemaDefaultColor(context *evalContext, expression, fallback string) string {
	color, _ := resolvePlotColor(expression, context, fallback)
	return color
}

func ExtractStyles(source string) []StyleDefinition {
	cleaned := normalizeSource(source)
	colorContext := schemaColorContext(cleaned)
	defs := []StyleDefinition{}
	for index, body := range findCallBodies(cleaned, "plot") {
		args := parseCallArguments(body)
		title := fmt.Sprintf("Plot %d", index+1)
		if value, ok := unquote(args.named["title"]); ok {
			title = value
		} else if len(args.positional) > 1 {
			if value, ok := unquote(args.positional[1]); ok {
				title = value
			}
		}
		colorExpr := args.named["color"]
		if colorExpr == "" && len(args.positional) > 2 {
			colorExpr = args.positional[2]
		}
		widthExpr := args.named["linewidth"]
		if widthExpr == "" && len(args.positional) > 3 {
			widthExpr = args.positional[3]
		}
		styleExpr := args.named["style"]
		if styleExpr == "" && len(args.positional) > 4 {
			styleExpr = args.positional[4]
		}
		editable := visualEditable(args)
		defs = append(defs, StyleDefinition{
			Key:               styleKey("plot", fmt.Sprint(index+1)),
			Title:             title,
			Target:            "plot",
			Group:             "Plots",
			DefaultVisible:    true,
			DefaultColor:      schemaDefaultColor(colorContext, colorExpr, defaultColors[index%len(defaultColors)]),
			DefaultLineWidth:  intPtr(lineWidth(widthExpr, 1)),
			DefaultLineStyle:  intPtr(lineStyle(plotLineStyleExpression(args))),
			SupportsColor:     editable && !plotColorMayVary(cleaned, colorExpr),
			SupportsLineWidth: editable,
			SupportsLineStyle: editable,
			DefaultPlotType:   pinePlotStyleID(styleExpr),
			SupportsPlotType:  editable,
		})
	}

	hlineIndex := 0
	for _, line := range sourceLines(cleaned) {
		if !strings.Contains(line.text, "hline(") {
			continue
		}
		bodies := findCallBodies(line.text, "hline")
		if len(bodies) == 0 {
			continue
		}
		hlineIndex++
		args := parseCallArguments(bodies[0])
		id := hlineVariableName(line.text)
		if id == "" {
			id = fmt.Sprint(hlineIndex)
		}
		title := fmt.Sprintf("HLine %d", hlineIndex)
		if value, ok := unquote(args.named["title"]); ok {
			title = value
		} else if len(args.positional) > 1 {
			if value, ok := unquote(args.positional[1]); ok {
				title = value
			}
		}
		colorExpr := args.named["color"]
		if colorExpr == "" && len(args.positional) > 2 {
			colorExpr = args.positional[2]
		}
		styleExpr := args.named["linestyle"]
		if styleExpr == "" && len(args.positional) > 3 {
			styleExpr = args.positional[3]
		}
		widthExpr := args.named["linewidth"]
		if widthExpr == "" && len(args.positional) > 4 {
			widthExpr = args.positional[4]
		}
		editable := visualEditable(args)
		var defaultPrice *float64
		if len(args.positional) > 0 {
			if value, err := evaluateExpression(args.positional[0], colorContext); err == nil {
				if price := getAt(value, 0, 1); usable(price) {
					defaultPrice = &price
				}
			}
		}
		defs = append(defs, StyleDefinition{
			Key:               styleKey("hline", id),
			Title:             title,
			Target:            "hline",
			Group:             "Horizontal Lines",
			DefaultVisible:    true,
			DefaultColor:      schemaDefaultColor(colorContext, colorExpr, defaultColors[(len(defs)+hlineIndex)%len(defaultColors)]),
			DefaultLineWidth:  intPtr(lineWidth(widthExpr, 1)),
			DefaultLineStyle:  intPtr(lineStyle(styleExpr)),
			SupportsColor:     editable,
			SupportsLineWidth: editable,
			SupportsLineStyle: editable,
			DefaultPrice:      defaultPrice,
			SupportsPrice:     editable && defaultPrice != nil,
		})
	}

	for index, body := range findCallBodies(cleaned, "fill") {
		args := parseCallArguments(body)
		title := fmt.Sprintf("Fill %d", index+1)
		if value, ok := unquote(args.named["title"]); ok {
			title = value
		} else if len(args.positional) > 3 {
			if value, ok := unquote(args.positional[3]); ok {
				title = value
			}
		}
		colorExpr := args.named["color"]
		if colorExpr == "" && len(args.positional) > 2 {
			colorExpr = args.positional[2]
		}
		editable := visualEditable(args)
		if isGradientFill(args) {
			// One colour cannot stand for a gradient's.
			colorExpr, editable = rawArg(args, "top_color", 4), false
			if value, ok := unquote(rawArg(args, "title", 6)); ok {
				title = value
			}
		}
		defs = append(defs, StyleDefinition{
			Key:               styleKey("fill", fmt.Sprint(index+1)),
			Title:             title,
			Target:            "fill",
			Group:             "Fills",
			DefaultVisible:    true,
			DefaultColor:      schemaDefaultColor(colorContext, colorExpr, "#e040fb"),
			SupportsColor:     editable,
			SupportsLineWidth: false,
			SupportsLineStyle: false,
		})
	}

	for _, output := range []struct {
		call, title, group string
		titleAt, colorAt   int
	}{
		{"bgcolor", "Background", "Backgrounds", 4, 0},
		{"barcolor", "Bar color", "Bar Colors", 4, 0},
		{"plotcandle", "Candles", "Plots", 4, 5},
		{"plotbar", "Bars", "Plots", 4, 5},
	} {
		for index, body := range findCallBodies(cleaned, output.call) {
			args := parseCallArguments(body)
			title, ok := unquote(rawArg(args, "title", output.titleAt))
			if !ok {
				title = fmt.Sprintf("%s %d", output.title, index+1)
			}
			colorExpr := rawArg(args, "color", output.colorAt)
			defs = append(defs, StyleDefinition{
				Key:            styleKey(output.call, fmt.Sprint(index+1)),
				Title:          title,
				Target:         output.call,
				Group:          output.group,
				DefaultVisible: true,
				DefaultColor:   schemaDefaultColor(colorContext, colorExpr, namedColors["blue"]),
				SupportsColor:  visualEditable(args) && !plotColorMayVary(cleaned, colorExpr),
			})
		}
	}

	lines := sourceLines(cleaned)
	for index, call := range objectCreationCalls(lines, "line.new") {
		colorExpr := rawArg(call.args, "color", 6)
		widthExpr := rawArg(call.args, "width", 8)
		defs = append(defs, StyleDefinition{
			Key:               styleKey("line", call.variable),
			Title:             call.variable,
			Target:            "line",
			Group:             "Drawing Objects",
			DefaultVisible:    true,
			DefaultColor:      schemaDefaultColor(colorContext, colorExpr, defaultColors[(len(defs)+index)%len(defaultColors)]),
			DefaultLineWidth:  intPtr(lineWidth(widthExpr, 1)),
			DefaultLineStyle:  intPtr(lineStyle(rawArg(call.args, "style", 7))),
			SupportsColor:     true,
			SupportsLineWidth: true,
			SupportsLineStyle: true,
		})
	}
	for _, call := range objectCreationCalls(lines, "box.new") {
		defs = append(defs, StyleDefinition{
			Key:               styleKey("box", call.variable),
			Title:             call.variable,
			Target:            "box",
			Group:             "Drawing Objects",
			DefaultVisible:    true,
			DefaultColor:      schemaDefaultColor(colorContext, rawArg(call.args, "bgcolor", 9), resolveColor("color.blue", defaultColors[0])),
			SupportsColor:     true,
			SupportsLineWidth: false,
			SupportsLineStyle: false,
		})
	}
	for _, call := range objectCreationCalls(lines, "label.new") {
		defs = append(defs, StyleDefinition{
			Key:               styleKey("label", call.variable),
			Title:             call.variable,
			Target:            "label",
			Group:             "Drawing Objects",
			DefaultVisible:    true,
			DefaultColor:      schemaDefaultColor(colorContext, rawArg(call.args, "textcolor", 7), "#ffffff"),
			SupportsColor:     true,
			SupportsLineWidth: false,
			SupportsLineStyle: false,
		})
	}
	return defs
}
