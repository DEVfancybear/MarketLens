import assert from "node:assert/strict";
import { test } from "node:test";

import {
  caretPosition,
  pineVersion,
  tokenizePineLine,
} from "../../src/components/pine/pineSyntax";

const kinds = (line: string) =>
  tokenizePineLine(line)
    .filter((token) => token.kind !== "text")
    .map((token) => `${token.kind}:${token.text.trim()}`);

test("tokens joined back give the original line", () => {
  const lines = [
    'indicator("My script", overlay=true)',
    "plot(close, title=\"Close\", color=color.blue) // tail",
    "x := ta.sma(close, 14) * 1.5e2",
    "",
    "    if close > open and not na(x)",
  ];
  for (const line of lines) {
    assert.equal(tokenizePineLine(line).map((token) => token.text).join(""), line);
  }
});

test("the default script colours the same parts as TradingView", () => {
  assert.deepEqual(kinds("//@version=6"), ["annotation://@version=6"]);
  assert.deepEqual(kinds("// By Custom"), ["comment:// By Custom"]);
  assert.deepEqual(kinds('indicator("My script", overlay=true)'), [
    "function:indicator",
    'string:"My script"',
    "operator:=",
    "keyword:true",
  ]);
  assert.deepEqual(kinds('plot(close, title="Close", color=color.blue)'), [
    "function:plot",
    "builtin:close",
    "operator:=",
    'string:"Close"',
    "operator:=",
    "builtin:color.blue",
  ]);
});

test("namespaced calls, types, numbers and hex colours", () => {
  assert.deepEqual(kinds("float x = ta.sma(close, 14)"), [
    "type:float",
    "operator:=",
    "function:ta.sma",
    "builtin:close",
    "number:14",
  ]);
  assert.deepEqual(kinds("c = #2962ff"), ["operator:=", "color:#2962ff"]);
  assert.deepEqual(kinds('s = "a // not a comment"'), ['operator:=', 'string:"a // not a comment"']);
});

test("version and caret position for the status bar", () => {
  assert.equal(pineVersion("// header\n//@version=6\nindicator(\"x\")"), 6);
  assert.equal(pineVersion("indicator(\"x\")"), null);
  const source = "ab\ncde\n";
  assert.deepEqual(caretPosition(source, 0), { line: 1, column: 1 });
  assert.deepEqual(caretPosition(source, 5), { line: 2, column: 3 });
  assert.deepEqual(caretPosition(source, source.length), { line: 3, column: 1 });
});
