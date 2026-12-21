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

### A production bundle on loopback always calls the API on :8080
- Symptom: `next start` built with `NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:8090` still
  fetched `127.0.0.1:8080` (CSP-blocked); opened on the LAN IP every asset failed with
  `ERR_SSL_PROTOCOL_ERROR`.
- Cause: `resolveApiBase` (`services/api/client.ts`) maps a `localhost`/`127.0.0.1` page to
  port 8080 whatever the build said; production CSP has `upgrade-insecure-requests`, so a plain
  HTTP LAN page upgrades its own assets.
- Do: to check a second local API, use the dev server (`DEV_API_UPSTREAM`, it proxies the API
  same-origin), not a production build. Only one dev server runs per directory, so ask before
  stopping another session's. Added: 2026-12-11.

### This Next.js is not the one in your training data
- Do: read `frontend/node_modules/next/dist/docs/` before using Next APIs (see
  `frontend/AGENTS.md`). The AGENTS.md block is re-added by `next dev`; committing it keeps
  the tree clean.

### Local toolchain lives outside PATH
- Go 1.26.5: `C:\Users\Duong\sdk\go1.26.5\go\bin\go.exe`.
- Python 3.14 (MetaTrader5 + websockets installed): `C:\Users\Duong\sdk\python314\python.exe`.
- Python 3.7.9 embeddable for the FXCM sidecar (ForexConnect has Windows wheels only for
  CPython 3.5-3.7; forexconnect, numpy, pandas, websockets 11 installed):
  `C:\Users\Duong\sdk\python37\python.exe`.
- Both are embeddable builds: their `._pth` file ignores `PYTHONPATH` and the working
  directory, so `python -m unittest bridge....` from `backend/` fails with "No module named
  'bridge'". Run tests with
  `python -c "import sys; sys.path.insert(0,'.'); import unittest; unittest.main(module=None, argv=['t','bridge.mt5_stream.test_mt5_server'])"`.
  The FXCM sidecar runs as a script (`python backend\bridge\fxcm_stream\fxcm_server.py`) and
  puts `backend/` on `sys.path` itself. Added: 2026-12-14.
- Run the Go API from `backend/` in dev mode (no DB needed) and the MT5 sidecar
  `bridge/mt5_stream/mt5_server.py` against the installed MetaTrader 5 terminal.
  `frontend/.env.development.local` (untracked, never commit) points `npm run dev` at
  `http://localhost:8080`.

### A hidden browser pane lies about performance
- Symptom: timeframe-switch timings measured in the built-in browser pane were wildly slow.
- Cause: a hidden pane runs as a background page; requestAnimationFrame is throttled.
- Do: measure performance with a headless Playwright probe (or keep the pane visible) and
  report numbers from that. In the pane, time main-thread work with a `MessageChannel` tick
  plus a forced layout (`document.body.offsetHeight`), never with rAF (it ran at ~1 fps:
  every "frame" read 700-1000 ms). Scroll events also arrive only with a frame there.
  Added to: 2026-12-11 (symbol search timings).
- Production has no `__chartInteractionTest` harness. To see a one-bar jolt there, draw the
  largest `zIndex 1` canvas into a half-size 2D canvas each rAF, build a per-column count of
  saturated pixels and match it against the previous frame for shifts of -15..15 columns; a
  shift followed by the opposite one is a bounce, err0 > 1500 is a content change. Headless
  Edge (`channel: "msedge"`), long-animation-frame observer for frame cost (2026-12-14).

### Browser pane: keep the viewport at 1280x800 for desktop checks
- Symptom: toolbar and flyout coordinates moved, the app switched to the mobile layout.
- Cause: the pane resets size emulation when its width changes; under 1024px the app renders
  the mobile layout. A `zoom` action also changes the screenshot coordinate frame.
- Do: `resize_window` 1280x800 (screenshot frame 800x500), take a fresh screenshot before
  clicking, wait ~0.6s between drawing clicks and ~1s before a verifying screenshot (an early
  one shows a stale frame). Reset with preset "desktop" when done. Added: 2026-12-03.

### Node edit scripts must handle CRLF
- Symptom: a node script that sliced a file at `indexOf("...\n")` got -1 and truncated
  `types/drawing.ts`.
- Do: match markers without line endings or normalise `\r\n` first and write CRLF back.
  There is no python in Git Bash here; use node. Added: 2026-12-03.

### Dead-code removal needs a correct scanner and a type check
- Do: find unused exports with a scanner that uses character-class regexes (see first
  lesson), confirm each with `grep`, then run `npx tsc --noEmit --noUnusedLocals`, unit
  suites and `npm run build`. Dynamic imports, string-keyed registries and Playwright
  `window.__*` harness hooks look unused but are not.

### `sed -i` rewrites CRLF files as LF on this machine
- Symptom: 60 untouched test files showed as modified after one `sed -i` import rename.
- Cause: Git Bash `sed -i` writes LF; the repo checks files out as CRLF. On 2026-12-11 a
  module rename (`sed -i ... $(grep -rl mt5 src tests)`) turned ~100 files into LF and
  `git status` listed them all as modified with an empty diff.
- Do: use `sed -b -i` (binary mode keeps `\r`), the Edit tool, or the CRLF-preserving helper
  `.claude/skills/parity-workflow/scripts/patch.cjs`. To undo, append `\r` to the LF files
  (`sed -i 's/$/\r/'`), not `git checkout` (it would drop another session's edits). Never
  "refresh" with `git update-index -- <file>`: with a path it stages the file.

### Run the CI formatters on every language you touched before pushing
- Symptom: CI job `execution-rust` failed at `cargo fmt --all -- --check` after a Rust edit
  that compiled and passed `cargo test` locally.
- Cause: only `cargo check`/`cargo test` were run; CI checks rustfmt first.
- Do: after a Rust edit run `cargo fmt --all -- --check` in `backend/execution`; after a Go
  edit `go vet` + the touched packages' tests (`gofmt -l` reports every CRLF file here, so
  it is not a usable check on this machine). Python at `C:\Users\Duong\sdk\python314\python.exe`
  preserves CRLF when written with `newline=''`.
- Where: `.github/workflows` CI job `execution-rust`. Added: 2026-12-04.

### Never end a portable Go file name in `_windows`, `_linux`, `_amd64` (any GOOS/GOARCH)
- Symptom: CI `backend` failed at `go test ./...` with `undefined: batchWindows` in
  `pineruntime/handler.go`; the build passed on this Windows machine.
- Cause: Go reads a `_<GOOS>` / `_<GOARCH>` file-name suffix (also before `_test`) as an
  implicit build constraint. `batch_windows.go` ("batch windows" of candles) built only on
  Windows, so the Linux runner had no `batchWindows` type.
- Do: name portable files so they do not end in an OS/arch word (`batch_window_cache.go`).
  After a Go edit also run `GOOS=linux go vet ./...` here, which reproduces CI's platform.
  The `mt5credentials/*_windows.go` files and `main_windows_test.go` are Windows-only on purpose.
- Where: `backend/internal/pineruntime/batch_window_cache.go`. Added: 2026-12-21.

### Stage explicit paths when another session shares the checkout
- Symptom: a pushed commit contained two new files from unrelated in-progress work; `master`
  no longer typechecked (their callers were still uncommitted).
- Cause: `git add .` (the CLAUDE.md routine) stages whatever other sessions wrote meanwhile;
  a passing local build proves nothing because it also sees their uncommitted callers.
- Do: run `git status --short` right before committing, stage your own paths only, and check
  `git show --stat HEAD` before pushing. To verify HEAD alone, `tsc --noEmit` in a detached
  worktree with a `node_modules` junction (Turbopack `next build` refuses that junction).
- Staging only your own paths is not enough: another session may already have files staged,
  and `git commit` takes the whole index (2026-12-11: e962af9 swept in 16 staged backend files
  importing uncommitted packages; CI `go test` failed). Check `git diff --cached --name-only`
  first, or commit with `git commit --only -- <your paths>`. To undo such a sweep without
  touching the other work: `git restore --staged --source=<previous> -- <files>` and commit.
- Broken again 2026-12-14 (c71aaeb swept in another session's OANDA backend files): the
  CLAUDE.md `git add .` step is not safe here; run `git status --short` and list your paths.
- Where: repo root. Added: 2026-12-04, sharpened 2026-12-11.

### Browser-pane clicks use the screenshot's coordinate frame, not CSS pixels
- Symptom: with the pane emulating 1440x900, a click at the Replay button's CSS position did
  nothing; a capture listener showed the click landing at x*1.8. "Real clicks are swallowed"
  was a false lead.
- Do: take coordinates from the latest screenshot (800 px wide) or click by `ref`; check with a
  capture-phase `pointerdown` logger before suspecting the app. Added: 2026-12-09.

### The Browser pane's "page wrote to the clipboard" note is not proof of a page write
- Symptom: the pane noted "the page wrote to the user's OS clipboard during your synthetic
  input" after Chart/Trade switches and Restart in Replay, and once after a plain
  `javascript_exec` with no click at all (2026-12-09).
- Checked: wrapping `navigator.clipboard.writeText/write` and `document.execCommand` and a
  capture `copy` listener (no iframes, no service worker) recorded nothing over repeated
  Chart/Trade switches on desktop and mobile layouts. Every app clipboard write is an explicit
  copy action (chart context-menu Copy price, snapshot Copy image, EA gateway URL / pairing
  token copy buttons, mobile copy). The note follows the OS clipboard, which the user or
  another program can change while a tool action runs.
- Do: instrument those APIs in the page before blaming app code; only a recorded call with a
  stack is a page write. Added: 2026-12-09.
