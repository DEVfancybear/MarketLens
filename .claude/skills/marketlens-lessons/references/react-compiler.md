# React Compiler

The frontend builds with the React Compiler (`reactCompiler` in `frontend/next.config.mjs`,
`babel-plugin-react-compiler` 1.0.0 pinned). It memoizes every component and hook it can
lower and silently skips the rest. Check both after a change:

- `node .claude/skills/marketlens-lessons/scripts/react-compiler-report.cjs` lists skipped
  functions (`react-compiler-skips.txt`, `file:fnLine @errLine reason`) and the intentional
  `"use no memo"` opt-outs. Expected: 0 skipped.
- `node .claude/skills/marketlens-lessons/scripts/react-compiler-hazards.cjs` lists render-time
  calls to functions that read state outside React, and useMemo/useCallback deps the body
  never reads (`react-compiler-hazards.txt`). Route handlers, `.at(-1)`, `hexColor`-style pure
  helpers are false positives.
- To see what the compiler made of a snippet, run its Babel plugin on it
  (`next/dist/compiled/babel/core` + `babel-plugin-react-compiler`) and read the `$[i]` cache
  checks: each `if ($[n] !== x)` is a dependency.

### Never read mutable module state during render in a compiled component
- Symptom (verified on compiler output, 2026-12-17): `getMarketSymbol(symbol)` /
  `displaySymbol(symbol)` in render were cached per `symbol`, so a precision or broker name
  seen before the catalog loaded would stay; `ChartPerformanceOverlay` read a global snapshot
  in render and re-rendered with a `setRevision` counter: the compiler cached it forever.
- Cause: the compiler assumes render is pure and keys a call on its arguments. Re-renders
  caused by a hook whose value the render does not use (`useAtomValue(tickAtom);`, a
  revision counter) do not invalidate anything.
- Do: read through a hook whose value flows into the computation: `useMarketSymbol(id)`,
  `useDisplaySymbol(id)`, `useMarketSymbols()` + `findMarketSymbol(catalog, id)` /
  `displaySymbolIn(catalog, id)`; a quote via `marketQuoteAtom(symbol)`; a snapshot kept in
  state and replaced by the poller. A side-effect statement (`incrementChartPerformanceCounter`)
  still runs every render.
- The clock is mutable state too: `Date.now()` in render (or a helper defaulting to it, like
  `drawingAlertTargets(drawing, marketTime = Date.now())`) is computed once per argument set.
  "Add alert" on a Vertical line stayed after its time passed. Read time in the handler that
  needs it (`ReplayTimingMenu` `currentTime()`), or derive it from the quote clock in an atom
  that returns only the answer (`useDrawingAlertAvailable` in `useDrawingActions.tsx`).
- The hazard scanner misses reads inside JSX `.map` callbacks and render helpers: grep
  `getMarketSymbol(` / `displaySymbol(` too when touching a component.
- Where: `store/marketSymbolStore.ts`, `services/market-data/symbols.ts`,
  `alerts/AlertCenter.tsx` (`AlertTargetText`), `chart/ChartPerformanceOverlay.tsx`,
  `trade/PositionsTable.tsx`, `watchlist/Watchlist.tsx`.

### A `void x` trigger inside useMemo is dropped: pass the trigger as an argument
- Symptom: `useMemo(() => { void revision; return readCache(); }, [revision])` compiled to a
  cache keyed on nothing (the `void` statement is removed with the dependency).
- Cause: the compiler re-infers useMemo/useCallback deps from the body; unread deps vanish.
  useEffect deps are kept as written.
- Do: make the trigger an argument of the call (`paneDrawingsAt(revision, context)` in
  `ChartLayoutWorkspace.tsx`), or read the real data through a hook.

### Opt chart hosts out with `"use no memo"` instead of compiling stale coordinates
- `PriceChart`, `DrawingLayer` and `AlertOverlay` place elements from the lightweight-charts
  API and refs during render and re-render from viewport/tick stores whose value they do not
  read. Compiling them would keep stale coordinates; they were already tuned by hand
  (render counts in `chart-viewport.md`). Each has the directive with the reason. Moving
  their render-time chart reads to value stores (`createChartValueStore`) is the way to let
  the compiler in; do not remove the directive without that.

### Patterns the compiler cannot lower (it skips the whole component)
- `try { } finally { }`, `throw` inside `try`, and `?.` / `&&` / `||` / `??` / ternaries inside
  `try`: move the body to a module function or use `withFinally` (`utils/async.ts`); compute
  conditional values before the `try`.
- Object literals with getters (`get candles() {}`), `x ??= y`.
- `ref.current` read or written during render, including the "latest value" pattern
  `fnRef.current = fn;`: write it in `useLayoutEffect(() => { fnRef.current = fn; })`, or use
  `useEffectEvent`. Measure DOM in a layout effect into state (`ToolbarFlyoutMenu`).
- An object returned by a hook that holds a `...Ref` property is treated as a ref: destructure
  it (`const { dialogRef, dialogStyle } = useDraggableDialog()`).
- An `eslint-disable` of any `react-hooks/*` rule. "Run on id change" effects become
  `const load = useEffectEvent(...)` + `useEffect(() => load(), [id])`; subscribe-once listener
  setups become `const attach = useEffectEvent(() => {...; return cleanup})` +
  `useEffect(() => attach(), [])` (same first-render closures as before). A hook after an early
  `return` is not allowed either: declare the effect event before the `return`.
- Where: `DrawingInteractionManager.ts`, `OrderTicket.tsx`, `ObjectSettingsDialog.tsx`,
  `useMarketData.ts` (`createLatestBarsRefresher`, `loadOlderHistoryPage`). Added: 2026-12-17.
