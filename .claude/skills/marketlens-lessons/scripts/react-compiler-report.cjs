// Lists components/hooks the React Compiler skips, with the reason and line.
// Usage: node .claude/skills/marketlens-lessons/scripts/react-compiler-report.cjs [frontendDir]
// Writes react-compiler-skips.txt next to this script (`file:fnLine @errLine reason`).
// Runs babel-plugin-react-compiler with the options of frontend/next.config.mjs.
const path = require("node:path");
const fs = require("node:fs");
const root = path.resolve(process.argv[2] ?? path.join(__dirname, "../../../../frontend"));
const req = (m) => require(require.resolve(m, { paths: [root] }));
const babel = req("next/dist/compiled/babel/core");
const plugin = require.resolve("babel-plugin-react-compiler", { paths: [root] });

const files = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(tsx|ts)$/.test(e.name) && !e.name.endsWith(".d.ts")) files.push(p);
  }
})(path.join(root, "src"));

let ok = 0;
const fails = [];
const reasons = {};
const optedOut = new Set();
for (const f of files) {
  const src = fs.readFileSync(f, "utf8");
  if (!/use[A-Z]|<[A-Za-z]/.test(src)) continue;
  const lines = src.split("\n");
  const logger = {
    logEvent(file, ev) {
      if (ev.kind === "CompileSuccess") ok++;
      else if (ev.kind === "CompileError" || ev.kind === "CompileDiagnostic" || ev.kind === "PipelineError") {
        const d = ev.detail || {};
        const fnLine = ev.fnLoc?.start?.line ?? 0;
        // "use no memo" components are skipped on purpose; listed apart.
        if (fnLine && lines.slice(fnLine - 1, fnLine + 40).some((l) => l.includes('"use no memo"'))) {
          optedOut.add(`${path.relative(root, f)}:${fnLine}`);
          return;
        }
        const reason = (d.reason || d.options?.reason || d.message || ev.kind).toString().split("\n")[0].slice(0, 110);
        reasons[reason] = (reasons[reason] || 0) + 1;
        const loc = d.loc || d.options?.loc || d.options?.details?.[0]?.loc;
        fails.push(`${path.relative(root, f)}:${fnLine || "?"} @${loc?.start?.line ?? "?"} ${reason}`);
      }
    },
  };
  try {
    babel.transformSync(src, {
      filename: f,
      babelrc: false,
      configFile: false,
      parserOpts: { plugins: f.endsWith(".tsx") ? ["typescript", "jsx"] : ["typescript"] },
      plugins: [[plugin, { logger, environment: { enablePreserveExistingMemoizationGuarantees: true } }]],
    });
  } catch (e) {
    fails.push(`${path.relative(root, f)} THROW ${String(e.message).slice(0, 100)}`);
  }
}
console.log("compiled functions:", ok, "skipped:", fails.length);
console.log("opted out (use no memo):", [...optedOut].join(", ") || "none");
console.log(Object.entries(reasons).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([r, n]) => `${n}\t${r}`).join("\n"));
fs.writeFileSync(path.join(__dirname, "react-compiler-skips.txt"), fails.join("\n"));
