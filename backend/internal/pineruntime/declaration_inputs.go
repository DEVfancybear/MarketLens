package pineruntime

// declarationInputs are the inputs that arguments of indicator() add after those
// of the script (Pine manual, "Declaration statements"). Their keys have a dot,
// so that no variable of a script has the same one. study() has other names for
// the same two arguments.
var declarationInputs = []struct {
	key, title, kind string
	properties       []string
}{
	{"indicator.timeframe", "Timeframe", "timeframe", []string{"timeframe", "resolution"}},
	{"indicator.timeframe_gaps", "Wait for timeframe closes", "bool", []string{"timeframe_gaps", "resolution_gaps"}},
}

// declaredInput is an input of declarationInputs that a script has. Its default
// is the value of the property in the declaration.
type declaredInput struct {
	InputDefinition
	property string
}

func declaredInputs(meta ScriptMeta) []declaredInput {
	var declared []declaredInput
	for _, input := range declarationInputs {
		for _, property := range input.properties {
			value, ok := meta.Properties[property]
			if _, isBool := value.(bool); !ok || isBool != (input.kind == "bool") {
				continue
			}
			// The gaps are those of the timeframe: without one there is nothing to wait for.
			if input.kind != "timeframe" && len(declared) == 0 {
				continue
			}
			declared = append(declared, declaredInput{InputDefinition{
				Key: input.key, Title: input.title, Kind: input.kind, DefaultValue: value, Group: "Calculation",
			}, property})
		}
	}
	return declared
}

// runtimeMeta is the declaration of a script with the values of the Inputs tab.
func runtimeMeta(source string, overrides map[string]InputValue) ScriptMeta {
	meta := ExtractMeta(source)
	for _, input := range declaredInputs(meta) {
		switch value := overrides[input.Key].(type) {
		case bool:
			if input.Kind == "bool" {
				meta.Properties[input.property] = value
			}
		case string:
			if input.Kind == "timeframe" {
				meta.Properties[input.property], meta.Timeframe = value, value
			}
		}
	}
	return meta
}
