// Lists components/hooks the React Compiler left as written.
// Usage: node .claude/skills/marketlens-lessons/scripts/react-compiler-report.cjs [frontendDir]
// Builds the app with readable names into .next (run `npm run build` again before serving it) and
// looks for the memo cache in every component and hook of src/. The Rust compiler inside
// Turbopack skips what it cannot lower without a warning, also with `panicThreshold`.
// Exits 1 when a component or hook that calls hooks or returns JSX has no cache.
const path = require("node:path");
const fs = require("node:fs");
const { spawnSync } = require("node:child_process");
const root = path.resolve(process.argv[2] ?? path.join(__dirname, "../../../../frontend"));
const req = (m) => require(require.resolve(m, { paths: [root] }));
const ts = req("typescript");
const acorn = req("acorn");

// They only pass on what one hook returns: there is nothing to cache.
const NOTHING_TO_CACHE = new Set([
  "useChartViewportVersion", "useChartViewportVersionStore", "useCommandHistoryState",
  "useConnectionStatus", "useMarketSymbols", "useReplayClientProjection",
]);

const isHook = (name) => /^use[A-Z]/.test(name);
const isNamed = (name) => isHook(name) || /^[A-Z][A-Za-z0-9]*[a-z]/.test(name);

// 1. Components and hooks in the source, with whether the author memoized by hand.
const wanted = new Map();
function visitSource(file) {
  const sf = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true,
    file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const optedOut = (fn) => ts.isBlock(fn.body) && fn.body.statements[0]?.getText().includes("use no memo");
  function add(name, fn) {
    let work = false;
    let nested = 0;
    (function walk(node) {
      if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node)) work = true;
      if (nested === 0 && ts.isCallExpression(node) && /(^|\.)use[A-Z]\w*$/.test(node.expression.getText())) work = true;
      const inner = node !== fn && ts.isFunctionLike(node);
      if (inner) nested++;
      ts.forEachChild(node, walk);
      if (inner) nested--;
    })(fn.body);
    if (!work) return;
    const line = sf.getLineAndCharacterOfPosition(fn.getStart()).line + 1;
    const at = `${path.relative(root, file).replaceAll("\\", "/")}:${line}`;
    wanted.set(name, [...(wanted.get(name) ?? []), { at, optedOut: optedOut(fn) }]);
  }
  for (const statement of sf.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name && statement.body && isNamed(statement.name.text)) {
      add(statement.name.text, statement);
    }
    if (!ts.isVariableStatement(statement)) continue;
    for (const { name, initializer } of statement.declarationList.declarations) {
      let fn = initializer;
      while (fn && ts.isCallExpression(fn)) fn = fn.arguments[0]; // memo(...), forwardRef(...)
      if (fn && (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) && ts.isIdentifier(name)) {
        const own = ts.isFunctionExpression(fn) && fn.name ? fn.name.text : name.text;
        if (isNamed(own)) add(own, fn);
      }
    }
  }
}
(function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(file);
    else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith(".d.ts")) visitSource(file);
  }
})(path.join(root, "src"));

// 2. The same functions in the browser chunks.
const build = spawnSync(process.execPath, [require.resolve("next/dist/bin/next", { paths: [root] }), "build", "--no-mangling"],
  { cwd: root, encoding: "utf8" });
if (build.status !== 0) {
  console.error(build.stdout.slice(-3000), build.stderr.slice(-3000));
  process.exit(2);
}
const built = new Map();
const isCache = (node) => node.type === "CallExpression" && node.arguments.length === 1 &&
  typeof node.arguments[0].value === "number" && node.callee.type === "SequenceExpression" &&
  node.callee.expressions.at(-1).property?.name === "c";
function hasCache(fn) {
  const own = fn.body.type === "BlockStatement" ? fn.body.body : [];
  return own.some((statement) => statement.type === "VariableDeclaration" &&
    statement.declarations.some(({ init }) => init && isCache(init)));
}
function visitBuilt(node, name) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) visitBuilt(item);
    return;
  }
  if (/Function/.test(node.type)) {
    const own = node.id?.name ?? name;
    if (own) built.set(own, [...(built.get(own) ?? []), hasCache(node)]);
  }
  for (const key in node) {
    if (key === "type" || key === "start" || key === "end") continue;
    const child = node[key];
    // let Name = (...) => {}, and let Name = memo(() => {}), not dynamic(() => import())
    let inner = node.type === "VariableDeclarator" && key === "init" ? child : null;
    while (inner?.type === "CallExpression" &&
        /^(memo|forwardRef)$/.test(inner.callee.expressions?.at(-1).property?.name)) inner = inner.arguments[0];
    if (inner && /Function/.test(inner.type) && !inner.id) inner.id = { name: node.id.name };
    visitBuilt(child);
  }
}
const chunks = path.join(root, ".next/static/chunks");
for (const file of fs.readdirSync(chunks)) {
  if (file.endsWith(".js")) visitBuilt(acorn.parse(fs.readFileSync(path.join(chunks, file), "utf8"), { ecmaVersion: "latest" }));
}

const skipped = [];
const absent = [];
const optedOut = [];
let compiled = 0;
for (const [name, sources] of wanted) {
  const found = built.get(name) ?? built.get(`${name}1`);
  for (const source of sources) {
    if (source.optedOut) optedOut.push(`${source.at} ${name}`);
    else if (!found) absent.push(`${source.at} ${name}`);
    else if (found.every(Boolean) || NOTHING_TO_CACHE.has(name)) compiled++;
    else skipped.push(`${source.at} ${name}`);
  }
}
console.log(`compiled: ${compiled}, without a cache: ${skipped.length}, not in the browser build: ${absent.length}`);
console.log("opted out (use no memo):", optedOut.join(", ") || "none");
for (const line of skipped) console.log("  ", line);
if (process.env.VERBOSE) for (const line of absent) console.log("   absent", line);
fs.writeFileSync(path.join(__dirname, "react-compiler-skips.txt"), skipped.join("\n"));
process.exit(skipped.length ? 1 : 0);
