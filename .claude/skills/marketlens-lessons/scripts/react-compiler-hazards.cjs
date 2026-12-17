// Finds React Compiler hazards: render-time calls to functions that read mutable
// state outside React (cached by the compiler), the same calls inside useMemo
// bodies ([memo]: the result only changes with the deps, so a read of a store
// or the clock goes stale), and useMemo/useCallback deps that the callback body
// never reads (the compiler drops them).
// Usage: node .claude/skills/marketlens-lessons/scripts/react-compiler-hazards.cjs [frontendDir]
// Writes react-compiler-hazards.txt next to this script.
const path = require("node:path");
const fs = require("node:fs");
const root = path.resolve(process.argv[2] ?? path.join(__dirname, "../../../../frontend"));
const ts = require(require.resolve("typescript", { paths: [root] }));

const files = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(tsx|ts)$/.test(e.name) && !e.name.endsWith(".d.ts")) files.push(p);
  }
})(path.join(root, "src"));

const BASE_IMPURE = /^(get[A-Z]\w*(State|Snapshot)|getDefaultStore|getMarketSymbol\w*|now|random|getItem|getBoundingClientRect)$/;
const sources = files.map((f) => ({
  f,
  sf: ts.createSourceFile(f, fs.readFileSync(f, "utf8"), ts.ScriptTarget.Latest, true, f.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS),
}));

// A bare call (`foo()`) is named `foo`; a method call (`re.test()`) is `.test`,
// so a method never matches a module function of the same name. Only the
// BASE_IMPURE names (`Date.now`, `el.getBoundingClientRect`) match either way.
function calleeName(call) {
  const e = call.expression;
  if (ts.isIdentifier(e)) return e.text;
  if (ts.isPropertyAccessExpression(e)) return "." + e.name.text;
  return null;
}
const bareName = (c) => (c && c.startsWith(".") ? c.slice(1) : c);
const isFn = (n) => ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isMethodDeclaration(n);
const isComponentOrHook = (name) => !!name && (/^[A-Z]/.test(name) || /^use[A-Z]/.test(name));
// Callbacks these run synchronously, so inside a useMemo body they run with it.
// Anything else (`atom(get => ...)`, timers, listeners, a returned function) runs later.
const SYNC_CALLBACK = /^(map|flatMap|filter|reduce|reduceRight|sort|toSorted|some|every|find|findIndex|findLast|findLastIndex|forEach|from)$/;

// 1. Top-level (non-component) functions that read external state, to a fixpoint.
// Only top-level ones: a local `const measure = ...` in one function must not
// stand for every `measure()` in the codebase. A nested helper's calls count
// for the function that holds it (callsIn walks its whole body).
const fnBodies = new Map(); // name -> [node]
for (const { sf } of sources) {
  const add = (name, body) => {
    if (!name || isComponentOrHook(name)) return;
    if (!fnBodies.has(name)) fnBodies.set(name, []);
    fnBodies.get(name).push(body);
  };
  for (const st of sf.statements) {
    if (ts.isFunctionDeclaration(st) && st.name) add(st.name.text, st);
    else if (ts.isVariableStatement(st)) {
      for (const d of st.declarationList.declarations) {
        if (ts.isIdentifier(d.name) && d.initializer && (ts.isArrowFunction(d.initializer) || ts.isFunctionExpression(d.initializer))) add(d.name.text, d.initializer);
      }
    }
  }
}
const impure = new Set();
const isImpure = (c) => BASE_IMPURE.test(bareName(c)) || (!c.startsWith(".") && impure.has(c));
const callsIn = (node) => {
  const out = new Set();
  const v = (n) => {
    if (ts.isCallExpression(n)) { const c = calleeName(n); if (c) out.add(c); }
    ts.forEachChild(n, v);
  };
  v(node);
  return out;
};
const callMap = new Map([...fnBodies].map(([k, bodies]) => [k, new Set(bodies.flatMap((b) => [...callsIn(b)]))]));
let changed = true;
while (changed) {
  changed = false;
  for (const [name, calls] of callMap) {
    if (impure.has(name)) continue;
    for (const c of calls) if (isImpure(c)) { impure.add(name); changed = true; break; }
  }
}

// 2. Scan components/hooks.
const out = [];
for (const { f, sf } of sources) {
  const rel = path.relative(root, f);
  const line = (n) => sf.getLineAndCharacterOfPosition(n.getStart()).line + 1;
  const scanComponent = (fnNode, name) => {
    const body = fnNode.body;
    if (!body) return;
    // Render-level calls: do not descend into nested functions, except the
    // callbacks of useMemo / useState initialisers (they run in render too).
    const renderVisit = (n, inMemo) => {
      if (isFn(n)) return;
      // A bare statement call with literal arguments
      // (`incrementChartPerformanceCounter("react.X.renders");`) has no value
      // to cache: the compiler runs it on every render (checked on its output).
      if (
        ts.isExpressionStatement(n) &&
        ts.isCallExpression(n.expression) &&
        n.expression.arguments.every((a) => ts.isStringLiteralLike(a) || ts.isNumericLiteral(a))
      ) return;
      if (ts.isCallExpression(n)) {
        const c = bareName(calleeName(n));
        if (c === "useMemo" || c === "useCallback") {
          checkDeps(n, c);
          const cb = n.arguments[0];
          if (c === "useMemo" && cb && isFn(cb)) memoVisit(cb.body);
          return;
        }
        if (c === "useState" || c === "useRef" || c === "useReducer") return; // initialisers run once anyway
        if (c && isImpure(calleeName(n))) out.push(`${rel}:${line(n)} [render] ${name}: ${n.getText().slice(0, 90).replace(/\s+/g, " ")}`);
        // `rows.map((row) => <Row label={displaySymbol(row)} />)` runs in render.
        if (c && SYNC_CALLBACK.test(c)) {
          for (const a of n.arguments) if (isFn(a)) ts.forEachChild(a.body, (k) => renderVisit(k, inMemo));
        }
      }
      ts.forEachChild(n, (k) => renderVisit(k, inMemo));
    };
    // A useMemo body runs only when its deps change: an impure read there keeps
    // the value of that moment (`getMarketDataState().quotes`, `Date.now()`).
    const memoVisit = (n) => {
      if (isFn(n)) return;
      if (ts.isCallExpression(n)) {
        const c = calleeName(n);
        if (c && isImpure(c)) out.push(`${rel}:${line(n)} [memo] ${name}: ${n.getText().slice(0, 90).replace(/\s+/g, " ")}`);
        if (c && SYNC_CALLBACK.test(bareName(c))) {
          for (const a of n.arguments) if (isFn(a)) memoVisit(a.body);
        }
      }
      ts.forEachChild(n, memoVisit);
    };
    // JSX attribute arrows are handlers; but IIFEs in JSX run in render.
    const visitIIFE = (n) => {
      if (ts.isCallExpression(n) && ts.isParenthesizedExpression(n.expression) && isFn(n.expression.expression)) {
        ts.forEachChild(n.expression.expression.body, (k) => renderVisit(k, false));
      }
      if (isFn(n)) return;
      ts.forEachChild(n, visitIIFE);
    };
    ts.forEachChild(body, (k) => renderVisit(k, false));
    ts.forEachChild(body, visitIIFE);
  };
  const checkDeps = (call, kind) => {
    const [cb, deps] = call.arguments;
    if (!cb || !deps || !ts.isArrayLiteralExpression(deps) || !isFn(cb)) return;
    const used = new Set();
    const v = (n) => { if (ts.isIdentifier(n)) used.add(n.text); ts.forEachChild(n, v); };
    v(cb.body);
    for (const d of deps.elements) {
      const rootId = d.getText().split(/[.?[]/)[0];
      if (!used.has(rootId)) out.push(`${rel}:${line(call)} [unused-dep] ${kind} dep '${d.getText()}' not read in body`);
    }
  };
  const visit = (n) => {
    let name = null, fnNode = null;
    if (ts.isFunctionDeclaration(n) && n.name) { name = n.name.text; fnNode = n; }
    else if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) {
      let init = n.initializer;
      if (ts.isCallExpression(init) && init.arguments[0] && isFn(init.arguments[0])) init = init.arguments[0]; // memo(fn), forwardRef(fn)
      if (isFn(init)) { name = n.name.text; fnNode = init; }
    }
    // Route handlers (`export async function POST`) are not components.
    if (fnNode && isComponentOrHook(name) && !/^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(name)) { scanComponent(fnNode, name); return; }
    ts.forEachChild(n, visit);
  };
  visit(sf);
}
fs.writeFileSync(path.join(__dirname, "react-compiler-hazards.txt"), out.join("\n"));
console.log("impure module functions:", impure.size, "hits:", out.length,
  "render:", out.filter((l) => l.includes("[render]")).length,
  "memo:", out.filter((l) => l.includes("[memo]")).length,
  "unused-dep:", out.filter((l) => l.includes("[unused-dep]")).length);
