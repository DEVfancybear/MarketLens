# React Compiler

The frontend builds with the React Compiler (`reactCompiler` in `frontend/next.config.mjs`,
`babel-plugin-react-compiler` 1.0.0 pinned). It memoizes every component and hook it can
lower and silently skips the rest. Check both after a change:

- `node .claude/skills/marketlens-lessons/scripts/react-compiler-report.cjs` lists skipped
  functions (`react-compiler-skips.txt`, `file:fnLine @errLine reason`) and the intentional
  `"use no memo"` opt-outs. Expected: 0 skipped.
- `node .claude/skills/marketlens-lessons/scripts/react-compiler-hazards.cjs` lists calls to
  functions that read state outside React (`react-compiler-hazards.txt`, expected: 0 hits):
  `[render]` in a component/hook body or a synchronous callback in it (`rows.map(...)` in
  JSX), `[memo]` in a useMemo body (its `.map`/`.sort` callbacks too, not a function it
  returns or an `atom(get => ...)` getter), plus useMemo/useCallback deps the body never
  reads. Impurity is traced through top-level functions by name; a method call (`re.test`,
  `cell.update`) never matches a function of the same name. It skips route handlers and bare
  statement calls with literal arguments (render counters such as
  `incrementChartPerformanceCounter("react.PriceChart.renders");`, run on every render). It
  does not see lightweight-charts calls or a module Map read through methods.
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
- The clock is mutable state too: `Date.now()` in render or in a useMemo body (or a helper
  defaulting to it) is computed once per argument set. "Add alert" on a Vertical line stayed
  after its time passed. Read market time through `marketTimeAtom(symbol)` (last valid quote
  timestamp, else `wallClockAtom`, which ticks every 15 s only while read; both ms), or read
  the clock in the handler that needs it (`ReplayTimingMenu` `currentTime()`). To re-render
  only on a changed answer, derive it in an atom (`useDrawingAlertAvailable`).
- A store snapshot inside useMemo (`getMarketDataState().quotes` for the Watchlist price sort)
  stays as it was when the deps last changed: after F5 the list kept the order of "no quotes
  yet". Subscribe through a derived atom that returns a small key (`watchlistQuoteSortOrder`,
  row indexes joined) so the component re-renders only when the result changes. Guarded by
  `tests/browser/watchlistLateQuoteSort.spec.ts`.
- Where: `store/marketSymbolStore.ts`, `services/market-data/symbols.ts`,
  `store/marketDataStore.ts` (`marketTimeAtom`), `store/watchlistSort.ts`,
  `alerts/AlertCenter.tsx` (`AlertTargetText`), `chart/ChartPerformanceOverlay.tsx`,
  `trade/PositionsTable.tsx`, `trade/OrderTicket.tsx` (`defaultMt5SymbolInfo`),
  `watchlist/Watchlist.tsx`.

### A `void x` trigger inside useMemo is dropped: pass the trigger as an argument
- Symptom: `useMemo(() => { void revision; return readCache(); }, [revision])` compiled to a
  cache keyed on nothing (the `void` statement is removed with the dependency).
- Cause: the compiler re-infers useMemo/useCallback deps from the body; unread deps vanish.
  useEffect deps are kept as written.
- Do: make the trigger an argument of the call (`paneDrawingsAt(revision, context)` in
  `ChartLayoutWorkspace.tsx`), or read the real data through a hook.

### Measure chart coordinates outside render and render them from a value store
- Problem (2026-12-17): `PriceChart`, `DrawingLayer` and `AlertOverlay` placed DOM from the
  lightweight-charts API (`priceToCoordinate`, `timeScale().width()`, `getDrawingOriginRect`)
  during render and re-rendered from a viewport/tick store whose value they never read
  (`useAtomValue(marketDataTickAtom);`, `useChartViewportVersion(cond);`). Compiled, those
  coordinates are cached on the chart object and go stale; they had `"use no memo"`.
- Cause: the compiler does not know a chart method reads mutable state; it only flags
  `ref.current`, getters, try/finally etc. The hazard scanner does not see chart calls either.
- Do: compute the coordinates in a callback (`draw` in AlertOverlay, `measureOverlays` in
  DrawingLayer) that runs from a layout effect when its inputs change and from
  `viewportVersionStore.subscribe` (inside PriceChart's `flushSync` bump, so the DOM still
  moves in the canvas frame); put the result in `createChartValueStore(initial, equal)` and
  read it with `useSyncExternalStore`. The equality function keeps renders at one per real
  move. Key the stored value by the inputs it was measured for (DrawingLayer `overlayKey`)
  and ignore a mismatch, so the render before the layout effect shows nothing stale.
  A price-axis rescale from a candle tick bumps no viewport version: AlertOverlay re-measures
  from `candlesStore.subscribe` in the next frame (after the library's own paint).
- Chart objects in render come from state (`chartHandles` set where the chart is created), not
  from `chartRef.current`; the context is built in `useChartBaseContext` (`ChartContext.tsx`).
- Where: `AlertOverlay.tsx` (`geometryStore`), `DrawingLayer.tsx` (`overlayStore`,
  `resolveSelectionOverlays`), `PriceChart.tsx`. All three compile; no `"use no memo"` is left.
  Render counts still hold (`drawingIndicatorPane.spec.ts`). Added: 2026-12-17.

### Compiling a parent freezes the callbacks it passes: never call one in a child's render
- Symptom (2026-12-17, after DrawingLayer was compiled): `drawingInteractions` "creation
  cancellation ... transactional" failed: Triangle creation, then Cursors > Cross left the
  machine in "Drawing". Picking another tool no longer cancelled the creation.
- Cause: `useDrawingInteractionManager` read `getState().activeTool` during render.
  Uncompiled, DrawingLayer passed a new `getState` every render; compiled, `getState` only
  closes over refs, so it is one stable function and the hook's call was cached forever.
- Do: render-time code takes values (`activeTool` option, from `useAtomValue`); store-reading
  callbacks (`getState`) are for events and effects only.
- Where: `drawing/interaction/DrawingInteractionManager.ts`, `DrawingLayer.tsx`. Added: 2026-12-17.

### A cache key that reads module state needs the revision as a memo argument
- Symptom: `chartViewportSync` "indicator panes recover after live history invalidation"
  stayed empty after the recompute (compiled PriceChart, production API upstream).
- Cause: live runtime scope keys include `liveHistoryVersion(symbol, timeframe)` (module
  state, bumped by `invalidateIndicatorHistoryContext`). The scopes memo had no input that
  changed, so the new result's scope was not "active" and its notification was ignored.
- Do: pass the revision that follows that state (`pineRuntimeVersion`, bumped on every
  runtime notification) as an argument of the module helper the memo calls
  (`indicatorRuntimeScopes(previous, configs, context, runtimeVersion)`,
  `indicatorResultEntries(...)`). The hazard scanner reads useMemo bodies but cannot see a
  module Map read through methods: check such keys by hand.
- Where: `PriceChart.tsx`, `services/indicatorRuntimePolicy.ts`. Added: 2026-12-17.

### Keep "reuse the previous result" memos in a cell from useState, not a ref
- Symptom: `ref.current = reuse(ref.current, next)` inside useMemo (indicator results, the
  candle time window, runtime scopes, the drawing candles selector) is a ref read in render:
  the compiler skips the component.
- Do: `const [cell] = useState(() => createPreviousValueCell(initial))` and
  `useMemo(() => cell.update((previous) => reuse(previous, next)), [...])`
  (`chartValueStore.ts`). The value is only an identity optimisation, so caching it is safe.
  A `useSyncExternalStore` selector may keep its last result in a ref (it runs inside the
  hook, not in the component body).
- A function that reads a ref may be stored or passed to a hook or JSX, but passing it to a
  plain function during render (`chartBaseContext(chart, series, { readIndicatorPoints })`)
  is rejected: the compiler assumes the callee may call it. Build such objects inside a hook.
- An object literal with a getter belongs in a module helper (`drawingLayerState`,
  `chartBaseContext`), not in a component.
- Where: `PriceChart.tsx`, `DrawingLayer.tsx`, `ChartContext.tsx`. Added: 2026-12-17.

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
