---
name: parity-workflow
description: How to take any MarketLens feature to 1:1 parity with a reference product (TradingView by default) and leave it fixed for good - inventory every item, measure the reference and our app with real input, diff, fix with shared data-driven code instead of per-item branches, migrate stored data, verify in the browser, update tests/docs/lessons and commit. Use for requests like "make X work like TradingView", "clone 1:1", "fix all bugs, compare one by one", "test every tool/setting/menu", "refactor and optimise re-render" on any feature (drawing tools, settings dialogs, chart behaviour, panels, alerts, trading UI, replay, watchlist). Load marketlens-lessons alongside it.
---

# Parity workflow

The user judges the result by putting MarketLens next to the reference and clicking. Work the
same way: everything below is about turning "it doesn't feel the same" into a measured list of
differences, then removing each difference at its root with code that also fixes the items
nobody listed.

Read first: `docs/HANDOFF.md`, then the `marketlens-lessons` reference for the area. Reusable
helpers live in `scripts/` next to this file; detailed technique in `references/`.

## 1. Inventory before touching code

- List every item in scope from the reference UI itself (menu sections, each tool, each settings
  tab and row, each state such as creating / selected / hovered / dialog open). Put the list in
  the task plan; "one by one" means every entry gets a verdict.
- For each item note what to compare: creation clicks and preview, final geometry, handles
  (shape, position, count), axis labels and highlight bands, hover, floating toolbar buttons,
  every settings tab with defaults and option lists, coordinates/precision, persistence.
- Read the code that owns the area end to end (registry, manifest, adapters, dialog, store,
  renderer) before planning. Count duplicated paths: two copies of the same UI is a bug source.

## 2. Measure the reference, never assume

- Use the reference with real input (clicks/keys from the browser tools). Synthetic events are
  often ignored. Record numbers: pixel positions, default values, option labels, order.
- Dump dialogs and menus as text instead of eyeballing screenshots: `scripts/dump-dialog.js`
  walks every tab and prints labels, inputs, checkbox states and select values.
- Change one setting at a time and look (e.g. text alignment Top/Middle/Bottom x
  Left/Center/Right) to learn what a control means, then write the meaning down in code comments.
- The reference account belongs to the user. Never click "Connect"/"Sign out", never save their
  layout, delete every probe drawing you create, and stop using the signed-in tab as soon as two
  browsers fight over the session (see `references/browser-probing.md`). Anonymous pages may lock
  features; if the signed-in page is the only option, tell the user and continue with what is
  already measured.

## 3. Measure our app the same way

- Run the local stack (API + data source + `npm run dev` on `127.0.0.1:3000`) and repeat the exact
  same steps on our app with the same dump script, so differences come out as text diffs.
- Note every difference as a bug with "reference / ours / where". Fix count, not impression.

## 4. Fix with shared, data-driven code

- No per-item `if (tool === ...)`. Put differences in data: manifest entries, default
  properties, feature flags, settings schema sections. Rendering, hit testing, handles, axis
  markers and dialogs read that data. When variants differ only by defaults, they are one
  implementation (one factory registering several ids).
- Resolve "user value, else item default" in one helper (`resolveDrawingProperty`) so old
  payloads without a field behave like the reference default.
- When a control appears in several places (two dialog branches, toolbar and dialog), extract
  it once and reuse it; after any scripted edit, grep that the change landed in every copy.
- Re-render: keep stores immutable and memoise by object identity, not by hand-listed fields
  (hand lists silently miss new settings). Cache derived per-frame arrays by their inputs.
- Data model changes need a migration that keeps existing user data. Prefer shape-based
  migrations that only match the legacy shape (no schema-version bump that would re-sync
  everything), mark the record migrated so it is persisted once, and unit-test both shapes.

## 5. Verify like the user

- Repeat the step-3 script on our app after each fix and compare with the reference numbers.
  Check creation preview, selection chrome, dialog tabs, editing a value end to end, cancel
  reverting, delete. Clean up probe objects afterwards.
- Unit tests: when a test encodes old behaviour that the reference contradicts, change the
  expectation to the measured reference value and say so in a comment; never weaken it.
- Run the full gates (`npm run typecheck`, `npm run lint`, unit suites, Playwright for the area,
  `npm run build`). Read failures; do not retry blindly.

## Triage a reported visual bug before fixing it

- Reproduce it on screen first (the user often reports from what they just saw in the shared
  browser pane, e.g. a test fixture page you opened).
- Separate data from rendering: fetch the raw data the app used (network entry / API) and
  recompute the expected value independently (e.g. Wilder RSI from closes, volume classes from the
  Pine thresholds). Read rendered results with `__chartInteractionTest.snapshot()` (pane boxes,
  price ranges, series point counts) and canvas pixel sampling instead of eyeballing.
- When a failure might be environmental, run the same check on the untouched code
  (`git stash push -u`, check, `git stash pop` immediately) before blaming the environment.
- Fix the shared path the symptom came through (runtime merge, projection, layout), not the one
  indicator or tool where it was noticed, and add a unit test at that layer.

## 6. Close the loop

- Record each new trap as a lesson in `marketlens-lessons/references/` (symptom, cause, do,
  where). Update `docs/` (CURRENT_PROGRESS, NEXT_TASKS, HANDOFF, KNOWN_ISSUES, CHANGELOG,
  ARCHITECTURE when structure changed). Commit with a meaningful message, push, report hash.
- List anything not matched yet as a known limitation with the reason; do not claim 1:1 for it.

## Working with the user

- They write short Vietnamese instructions mid-task; each one adds scope - acknowledge in one
  line, add it to the plan, keep going. Give a one-line progress note between long tool runs.
- Ask only for decisions they own (e.g. whether to migrate data, whether to use their account).
  Everything else: pick the reference behaviour and proceed.
- Final report in Vietnamese: what now matches, what was fixed, what is verified and how, what
  is still different and why, commit hash and push status.
