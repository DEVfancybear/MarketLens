package pineruntime

// A self-referential assignment must run in bar order. Record the ordinary
// parser's operations on the first bar so subsequent bars reuse its precedence,
// operands and Pine value semantics. The plan belongs to this evaluation only.
// Unsupported syntax drops the plan and continues through the normal parser.
type scalarPlan struct {
	slots []pineValue
	steps []func()
	depth int
	peak  int
}

func (p *scalarPlan) push() int {
	i := p.depth
	p.depth++
	p.peak = max(p.peak, p.depth)
	return i
}

func (p *scalarPlan) literal(v pineValue) {
	i := p.push()
	p.steps = append(p.steps, func() { p.slots[i] = v })
}

func (p *scalarPlan) variable(vars map[string]pineValue, name string) {
	i := p.push()
	p.steps = append(p.steps, func() { p.slots[i] = vars[name] })
}

func (p *scalarPlan) binary(op string, fn func(pineValue, pineValue, string, int) pineValue) {
	i := p.depth - 2
	p.depth--
	p.steps = append(p.steps, func() {
		p.slots[i] = fn(p.slots[i], p.slots[i+1], op, 1)
	})
}

func (p *scalarPlan) nz() {
	i := p.depth - 1
	p.steps = append(p.steps, func() {
		p.slots[i] = nzValue(p.slots[i], numberValue(0), 1)
	})
}

func (p *scalarPlan) choose() {
	i := p.depth - 3
	p.depth -= 2
	p.steps = append(p.steps, func() {
		p.slots[i] = chooseValue(p.slots[i], p.slots[i+1], p.slots[i+2], 1)
	})
}

func (p *scalarPlan) run() pineValue {
	for _, step := range p.steps {
		step()
	}
	return p.slots[0]
}

func planScalarExpression(tokens []token, context *evalContext) (pineValue, *scalarPlan, error) {
	parser := expressionParser{tokens: tokens, context: context, plan: &scalarPlan{}}
	value, err := parser.evaluate()
	if err != nil {
		return value, nil, err
	}
	if parser.plan != nil && parser.plan.depth == 1 {
		parser.plan.slots = make([]pineValue, parser.plan.peak)
		return value, parser.plan, nil
	}
	return value, nil, nil
}
