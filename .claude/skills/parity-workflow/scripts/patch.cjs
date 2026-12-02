// CRLF-safe exact-text replacement for scripted multi-file edits on Windows.
//   const { patch } = require("<this file>");
//   patch("src/file.ts", [["old text", "new text"], ...]);
// Throws when an anchor is missing, so a silent no-op edit cannot happen.
// Preserves the file's line endings (sed -i rewrites CRLF files as LF).
const fs = require("fs");

exports.patch = function patch(file, pairs) {
  const raw = fs.readFileSync(file, "utf8");
  const crlf = raw.includes("\r\n");
  let text = raw.replace(/\r\n/g, "\n");
  for (const [from, to] of pairs) {
    if (!text.includes(from)) {
      throw new Error(`${file}: missing anchor: ${from.slice(0, 80)}`);
    }
    text = text.replace(from, () => to);
  }
  fs.writeFileSync(file, crlf ? text.replace(/\n/g, "\r\n") : text);
};
