---
name: marketlens-lessons
description: Hard-won lessons from bugs already fixed in MarketLens (Next.js 16 + lightweight-charts 5 trading terminal, Go API, MT5 sidecar). Read the matching reference BEFORE changing chart viewport/zoom/scroll, indicators or series data, drawings, market data/WebSocket/MT5, dialogs/CSS/mobile layout, Playwright or unit tests, or before checking parity against TradingView. Also use AFTER fixing any bug or flaky test in this repo, to record the lesson so the next agent does not repeat it.
---

# MarketLens lessons

Every rule here was paid for with a real bug, regression or wasted session. Read the
reference for the area you are about to touch, then work. When you fix something new,
add the lesson (see "Adding a lesson" below). The skill is meant to grow.

## Which reference to read

| You are about to touch | Read |
|---|---|
| Zoom, scroll, bar spacing, visible range, history prepend, interval/symbol switch, navigation buttons, hotkeys | [references/chart-viewport.md](references/chart-viewport.md) |
| Indicator series, Pine `hline()`/`fill()`, overlays, drawings, position tool, series primitives | [references/series-and-drawings.md](references/series-and-drawings.md) |
| Market data store, providers, WebSocket, MT5 sidecar, Go API, CORS, env files, history loading, alert evaluation/notifications/push | [references/data-and-backend.md](references/data-and-backend.md) |
| Dialogs, toasts, menus, icons, `tv-*` classes, Tailwind, mobile layout, rewriting a component | [references/ui-and-css.md](references/ui-and-css.md) |
| Playwright specs, unit tests, flaky tests, `tsconfig.test.json`, dev server for tests | [references/testing.md](references/testing.md) |
| Comparing behaviour with tradingview.com, measuring the real thing | [references/tradingview-parity.md](references/tradingview-parity.md) |
| Shell/Windows/tool quirks, local toolchain paths, dead-code scans | [references/tooling.md](references/tooling.md) |
| Any React component or hook (React Compiler: what it skips, what it caches wrongly, `"use no memo"`) | [references/react-compiler.md](references/react-compiler.md) |

## The ten rules most often broken

1. **Never add series points after the last candle.** Future/whitespace points extend the
   time scale and let the user scroll endlessly into empty space. Paint to the right edge
   with a series primitive (`chart/referenceExtensionPrimitive.ts`).
2. **Viewport writes go through `ChartViewportController`.** Deferred writes must be guarded
   with `mutationToken()`; passive range notifications are not user intent.
3. **Restore a pure history prepend by right offset (`scrollToPosition`), never by logical
   range.** lightweight-charts applies the new last-bar index after your rAF, so a logical
   restore shifts twice.
4. **Interval and symbol changes keep bar spacing** (TradingView does). Only "Reset chart view"
   restores the default spacing.
5. **"It is the live data" is not an answer to a Playwright failure.** Name the request or quote that
   changed the result, then give the spec its own (`ownMarket` in `tests/browser/ownMarket.ts`); if a user
   can get there too, it is a fault of the app. See `references/testing.md`.
6. **Wait for the chart to settle before measuring** in a browser test (poll until the visible
   range stops changing). Measuring during the initial fit gives multi-bar offsets.
7. **When rewriting a component, carry over every guard** (`if (!open) return null`, disabled
   states, `aria-*`). A visual rewrite once made AlertCenter impossible to close.
8. **One source of truth per chart.** Read bars from the chart that owns the drawing
   (`getMainChartBarTimes()`), not from a global candle store that may hold another interval.
9. **Verify TradingView behaviour with real input**, not assumptions or synthetic
   `dispatchEvent` (TradingView ignores untrusted wheel events). See
   `references/tradingview-parity.md`.
10. **No mock prices, mock candles, duplicate stores or TODO placeholders** (project rule in
    `.claude/CLAUDE.md`). Test fixtures live only behind `?chartFixture=`.

## Workflow that avoided most regressions

For parity work ("make X match TradingView", "compare one by one") follow the
`parity-workflow` skill (`.claude/skills/parity-workflow/SKILL.md`); the steps below are the short form.

1. Read `docs/HANDOFF.md`, then the reference above for your area.
2. Reproduce first: a failing Playwright spec or unit test, or a measured number
   (range, bar spacing, pixel position). Never fix from a screenshot alone.
3. Find the root cause in the library or our code; do not paper over it with timeouts.
4. Fix, then rerun the failing test plus its neighbours **three times** for anything
   timing-related.
5. `npm run typecheck`, `npm run lint`, relevant `npm run test:*`, `npm run build`.
6. Record the lesson here, update `docs/` (CHANGELOG, HANDOFF, CURRENT_PROGRESS,
   NEXT_TASKS), commit, push.

## Adding a lesson

Any agent may add, correct or delete lessons. Keep them true, short and findable.

- Put it in the reference file for its area; create a new `references/<area>.md` and add a
  row to the table above only when no existing file fits.
- Use this shape (one bullet block per lesson):

  ```markdown
  ### <Rule as an imperative, e.g. "Never restore a prepend by logical range">
  - Symptom: what the user or test saw.
  - Cause: the real root cause, including library behaviour.
  - Do: the rule or pattern that prevents it; name the helper to reuse.
  - Where: key file(s) / test that guards it. Added: YYYY-MM-DD.
  ```
- Only record what you verified against the current code or a live measurement. Do not mine
  `docs/CHANGELOG.md` for lessons: its older entries describe code and tools that no longer
  exist.
- Search first (`grep -ri "<keyword>" .claude/skills/marketlens-lessons`). If a lesson
  already covers it, sharpen that one instead of adding a duplicate.
- If a lesson turns out wrong or the code it names is gone, fix or delete it in the same
  commit that changes the code. A stale rule is worse than none.
- Promote a lesson into "The ten rules" only if it was broken more than once; keep that
  list at ten by demoting the least relevant one.
- No secrets, account IDs, tokens or personal data in lessons.
- Keep `SKILL.md` under ~150 lines; detail belongs in `references/`.
