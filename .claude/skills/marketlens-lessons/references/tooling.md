# Tooling, shell and environment

### Never put `\b`, `\r`, `\t` etc. inside Bash heredocs or inline JS/regex strings
- Symptom: a dead-code scanner flagged every export as unused; `docs/HANDOFF.md` ended up with
  `C:UsersDuongsdkgo1.26.5go<backspace>in` and `.<CR>un-backend-production.ps1`.
- Cause: in the Bash tool on Windows, backslash escapes inside heredocs / quoted strings were
  turned into control characters (`\b` became a literal backspace, `\r` a carriage return),
  and plain backslashes in Windows paths were dropped.
- Do: write scripts with the Write tool into the scratchpad and run them; inside JS use
  `String.fromCharCode(92)` for a backslash or character classes (`[^A-Za-z0-9_]`) instead of
  `\b`. After editing docs from the shell, check for control characters:
  `grep -rlP '[\x08\x0d]' docs`.
- Where: fixed in HANDOFF.md / NEXT_TASKS.md 2026-12-02.

### One Next.js dev server per directory, and the host matters
- Symptom: Playwright or the preview hung or served broken assets.
- Cause: Next 16 allows one dev server per project directory, and blocks `127.0.0.1` dev
  assets when the server was started as `localhost` (and vice versa).
- Do: start the dev server with `--hostname 127.0.0.1 --port 3000` (`.claude/launch.json`,
  same as `playwright.config.ts` `webServer`), so Playwright's `reuseExistingServer` can share
  it. If a `localhost` server is running, stop it before running Playwright.

### This Next.js is not the one in your training data
- Do: read `frontend/node_modules/next/dist/docs/` before using Next APIs (see
  `frontend/AGENTS.md`). The AGENTS.md block is re-added by `next dev`; committing it keeps
  the tree clean.

### Local toolchain lives outside PATH
- Go 1.26.5: `C:\Users\Duong\sdk\go1.26.5\go\bin\go.exe`.
- Python 3.14 (MetaTrader5 + websockets installed): `C:\Users\Duong\sdk\python314\python.exe`.
- Run the Go API from `backend/` in dev mode (no DB needed) and the MT5 sidecar
  `bridge/mt5_stream/mt5_server.py` against the installed MetaTrader 5 terminal.
  `frontend/.env.development.local` (untracked, never commit) points `npm run dev` at
  `http://localhost:8080`.

### A hidden browser pane lies about performance
- Symptom: timeframe-switch timings measured in the built-in browser pane were wildly slow.
- Cause: a hidden pane runs as a background page; requestAnimationFrame is throttled.
- Do: measure performance with a headless Playwright probe (or keep the pane visible) and
  report numbers from that.

### Dead-code removal needs a correct scanner and a type check
- Do: find unused exports with a scanner that uses character-class regexes (see first
  lesson), confirm each with `grep`, then run `npx tsc --noEmit --noUnusedLocals`, unit
  suites and `npm run build`. Dynamic imports, string-keyed registries and Playwright
  `window.__*` harness hooks look unused but are not.

### `sed -i` rewrites CRLF files as LF on this machine
- Symptom: 60 untouched test files showed as modified after one `sed -i` import rename.
- Cause: Git Bash `sed -i` writes LF; the repo checks files out as CRLF.
- Do: edit with the Edit tool or the CRLF-preserving helper
  `.claude/skills/parity-workflow/scripts/patch.cjs`. Check `git diff --ignore-cr-at-eol --stat`
  and restore line endings of files whose only change is EOL before committing.
