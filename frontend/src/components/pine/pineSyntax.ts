/**
 * Line tokenizer for the Pine Editor's highlight layer. Pine has no block
 * comments or multi-line strings, so each line is tokenized on its own.
 */
export type PineTokenKind =
  | "annotation"
  | "comment"
  | "string"
  | "color"
  | "number"
  | "keyword"
  | "type"
  | "function"
  | "builtin"
  | "operator"
  | "text";

export interface PineToken {
  kind: PineTokenKind;
  text: string;
}

const KEYWORDS = new Set([
  "if", "else", "for", "to", "by", "in", "while", "switch", "break", "continue",
  "var", "varip", "import", "export", "method", "type", "enum", "and", "or", "not",
  "true", "false", "na", "return",
]);

const TYPES = new Set([
  "int", "float", "bool", "string", "color", "line", "label", "box", "table",
  "linefill", "polyline", "array", "matrix", "map", "series", "simple", "const",
  "chart.point",
]);

const BUILTIN_VARIABLES = new Set([
  "open", "high", "low", "close", "volume", "time", "time_close", "bar_index",
  "hl2", "hlc3", "ohlc4", "hlcc4", "last_bar_index", "timenow",
]);

const TOKEN =
  /(\/\/@\w+.*$)|(\/\/.*$)|("(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?)|(#[0-9a-fA-F]{8}\b|#[0-9a-fA-F]{6}\b)|(\b\d+(?:\.\d*)?(?:[eE][+-]?\d+)?\b|\.\d+\b)|([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)|(:=|==|!=|<=|>=|=>|\+=|-=|\*=|\/=|[-+*/%<>=?:])/g;

function wordKind(word: string, rest: string): PineTokenKind {
  if (KEYWORDS.has(word)) return "keyword";
  // `color=` / `title=` in a call is an argument name, not a type or variable.
  if (/^\s*=(?!=)/.test(rest) && !word.includes(".")) return "text";
  if (TYPES.has(word)) return "type";
  if (/^\s*\(/.test(rest)) return "function";
  if (BUILTIN_VARIABLES.has(word) || word.includes(".")) return "builtin";
  return "text";
}

export function tokenizePineLine(line: string): PineToken[] {
  const tokens: PineToken[] = [];
  let last = 0;
  TOKEN.lastIndex = 0;
  for (let match = TOKEN.exec(line); match; match = TOKEN.exec(line)) {
    if (match[0] === "") {
      TOKEN.lastIndex += 1;
      continue;
    }
    if (match.index > last) tokens.push({ kind: "text", text: line.slice(last, match.index) });
    const text = match[0];
    let kind: PineTokenKind;
    if (match[1]) kind = "annotation";
    else if (match[2]) kind = "comment";
    else if (match[3]) kind = "string";
    else if (match[4]) kind = "color";
    else if (match[5]) kind = "number";
    else if (match[6]) kind = wordKind(text, line.slice(match.index + text.length));
    else kind = "operator";
    const previous = tokens.at(-1);
    if (kind === "text" && previous?.kind === "text") previous.text += text;
    else tokens.push({ kind, text });
    last = match.index + text.length;
  }
  if (last < line.length) {
    const previous = tokens.at(-1);
    const text = line.slice(last);
    if (previous?.kind === "text") previous.text += text;
    else tokens.push({ kind: "text", text });
  }
  return tokens;
}

/** `//@version=N` of the script, or null when it has none. */
export function pineVersion(source: string): number | null {
  const match = /^\s*\/\/@version\s*=\s*(\d+)/m.exec(source);
  return match ? Number(match[1]) : null;
}

/** 1-based line and column of a caret offset in `source`. */
export function caretPosition(source: string, offset: number): { line: number; column: number } {
  const before = source.slice(0, Math.max(0, Math.min(offset, source.length)));
  const lineStart = before.lastIndexOf("\n") + 1;
  return {
    line: before.split("\n").length,
    column: before.length - lineStart + 1,
  };
}
