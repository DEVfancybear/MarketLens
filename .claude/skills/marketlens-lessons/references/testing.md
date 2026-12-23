# Tests: Playwright and unit suites

Playwright: `frontend/playwright.config.ts` (Edge headless on Windows, `workers: 1`,
`reuseExistingServer`, base URL `http://127.0.0.1:3000`), specs in `frontend/tests/browser/`.
Unit suites: `npm run test:*` (compiled by `tsconfig.test.json` into `.test-build/`).

### Count range changes separately from clicks
- Symptom: a 90 ms sweep reported three changes for two selected intervals.
- Cause: when the pointer passed over 5D a second time, the HUD and button still matched the previous 5D. A click-to-ready sample counted the same view twice.
- Do: record changes of the selected button per frame, require the busy state to clear for timing, and assert the last interval separately.
- Where: `tests/browser/dateRangeChart.ts`, `dateRangeIndicators.spec.ts`. Added: 2026-12-21.

### Measure the drag itself and compare simultaneous frame gaps
- Symptom: a deep-history switch benchmark passed despite a hitch during the preceding drag.
- Cause: the frame observer started after the last drag. A separate Edge canvas also
  dropped frames at the same instant as some chart stalls.
- Do: sample all drags before waiting for history readiness. Report completed batch timings,
  long frames and per-drag peaks. For unexplained gaps, compare epoch-aligned rAF and timer
  timestamps with an independent browser process. Keep all slow samples in the report.
- Where: `tests/browser/chartSwitchBenchmark.spec.ts`, TC-CHART-02. Added: 2026-12-21.

### Give a fixture chart its own market: `?chartFixture=` brings only candles
- Symptom (2026-12-22): tests of three specs failed on every run; a local API changed which ones failed, not that they did.
- Cause: everything but the candles still came from the API, and `npm run dev` asks production by default. A live quote (1.07, or
  45,300 for BTCUSDT) held the price label at the edge of the fixture's scale. The app read ahead for real symbols and
  intervals and computed their indicators, so a count of compute requests grew from 3 to 7. With only `/mt5/symbols` routed, the
  search offered FXCM's GBPUSD first, and the row became `FXCM:GBPUSD`.
- Do: `await ownMarket(page, symbols)` before `goto`; add routes for bars after it, the later route wins. Never route one feed's
  `/symbols` alone. Check with `DEV_API_UPSTREAM` set to a closed local port: all twelve repaired tests pass without any API.
- Where: `tests/browser/ownMarket.ts`; `priceScaleFollow`, `drawingIndicatorPane`, `multiChartDrawings`, `drawingInteractions` specs. Added: 2026-12-23.

### With `chartBenchmarkProfile=phase2`, measure after the indicator panes are there
- Symptom: two clicks drew no line, a click on empty chart did not deselect, a volume profile had no row where it should. Seven
  tests in three specs; another one of `drawingInteractions` failed in 2 of 24 runs.
- Cause: the phase2 indicators wait for the runtime's catalog. About 0.1 s after the harness is ready the price pane shrinks from
  792 to 395 px. Places measured before, or written for the full height, are then in another pane or on a legend.
- Do: leave the profile out when the test is not about indicators. Otherwise `ownPhase2Indicators(page)` before `goto` and
  `phase2PanesSettled(page)` before the first `paneBoxes`. A pause does not help when the place itself is fixed.
- Every spec with the profile does this since 2026-12-23. A reload or a new viewport size needs the wait again.
- Where: `tests/browser/ownMarket.ts`, `drawingInteractions.spec.ts`, `settingsDialogs.spec.ts`. Added: 2026-12-23.

### Wait for something only the tested action can cause
- Symptom: `replayFirstDay.spec.ts` was noted as intermittent ("range starts at 51 instead of <= 0") and stayed so for three weeks.
- Cause of the gap: after Enter it polled for 60 candles, but the fixture event before Enter had brought them, so the poll waited for
  nothing. The Replay view is written about 25 ms after the toolbar button shows and drawn a frame or two later; the test read it once.
- Do: check that the condition is false before the action (`cause` is not `replay-realign`), wait for it after, let the range settle
  (two equal reads 100 ms apart), then assert. A poll that is true before the action is a missing wait.
- Not proven: the 51 itself never came back, in some 250 runs of today's code and 190 of the code of 2026-12-02 (slow API, slow
  processor, late symbols). If the spec fails again, the range it prints is a settled one: look in the app.
- Where: `replayFirstDay.spec.ts`. Added: 2026-12-23.

### Live API + fixtures no longer conflict (corrected 2026-12-02)
- Old symptom: with the Go API + MT5 sidecar running, every drawing spec failed ("paintable
  viewport").
- Real cause: indicator history context from the live provider was merged into fixture candles
  and indicator points extended the time scale (fixed, see series-and-drawings.md).
- Do: run the suite with the API up or down. Baseline 2026-12-02 with the API running:
  86 passed, 1 skipped.

### Let the chart settle before the "before" measurement
- Symptom: a zoom-anchor assertion was off by ~3.7 bars, intermittently.
- Cause: "before" was read while the initial fit was still moving the range.
- Do: poll the visible range until two reads 250 ms apart are equal
  (`expect.poll(..., { intervals: [250] })`), then act. Read ranges through the test
  harness `window.__chartInteractionTest.snapshot()`.

### Prove timing-sensitive fixes with repeated runs
- Do: rerun the changed spec plus its neighbours (viewport sync, overlay regression) three
  times in a row; a single green run is not evidence for a race fix.

### Prove a stale-read fix by controlling when the data arrives
- Symptom: a production check of the Watchlist sort after F5 passed, but quotes had come from
  the boot cache within 300 ms, so the old bug would not have shown either.
- Do: hold the late input with `page.route` (here the daily-change history), act, then release
  it with values you choose, and run the same spec on the pre-fix file
  (`git show <commit>:path > path`, restore after) to see it fail.
- Chg% history differs by feed: MT5 forex/metals ask H1 (`limit=120`, session close), FXCM and
  others ask 1D (`limit=6`); a fake history must step its bars by the requested `timeframe`.
- Where: `frontend/tests/browser/watchlistLateQuoteSort.spec.ts`. Added: 2026-12-17.

### When behaviour intentionally changes, update the spec, do not loosen it
- Example: `chartViewportSync.spec.ts` now expects bar spacing to stay at 7 after an interval
  change (TradingView keeps zoom). Change the expectation to the new contract and say why in
  the commit; never delete the assertion.

### The node test build type-checks API helpers more strictly than `tsc`
- Symptom: `npm run test:watchlist` failed with "'searchParams' does not exist in type
  'Options'" on `deleteJson(path, { searchParams })` while `npx tsc --noEmit` passed.
- Cause: the test build (`tsc6 -p tsconfig.test.json`) compiles every `src` file a test
  imports transitively and resolves ky's `Options` without `searchParams`.
- Do: put query strings in the API path (`drawings?symbol=`, `watchlists/:id?baseVersion=`),
  and run `npm run test:watchlist` (or the area's test script), not only `tsc`, after API edits.
- Where: `frontend/src/services/api/resources/watchlistsApi.ts`. Added: 2026-12-11.

### Unit test build must use `bundler` resolution
- Symptom: TS1541/TS1479 errors on lightweight-charts type imports.
- Cause: lightweight-charts is ESM-only; Node16/NodeNext resolution rejects its type imports
  from CommonJS output.
- Do: keep `tsconfig.test.json` at CommonJS output + `moduleResolution: "bundler"`.

### Any module a unit test loads needs relative imports for runtime values
- Symptom: `npm run test:drawing` fails with "Cannot find module '@/types/drawingToolManifest'";
  `test:trade` failed the same way on `analyticsEngine.ts` (`@/utils/time`, 2026-12-21).
- Cause: the CommonJS test build keeps the `@/` alias in emitted `require()` calls; only
  `import type` is erased.
- Do: in tool plugins import runtime values (`resolveDrawingProperty`, preset constants) with a
  relative path (`../../../../../types/drawingToolManifest`); `import type` from `@/types` is fine.
  For a pure helper next to an aliased module, put it in its own file with only type imports
  (`services/analyticsReportSource.ts`) rather than testing the aliased module. A test of a whole store imports `../shims/alias` first.
- Where: `src/components/chart/drawing/tools/plugins/*`. Added: 2026-12-03, sharpened 2026-12-21.

### Fake charts in unit tests must mirror the real API surface you call
- Do: when the controller starts using a new lightweight-charts method (`options`,
  `scrollPosition`, `scrollToPosition`, ...), add it to the fake chart in
  `tests/chart/chartViewportController.test.ts` instead of guarding the call in production code.

### When every drawing spec fails with "did not reach a paintable viewport"
- First read the `readiness=` part of the error (DrawingLayer harness reports which check
  failed: workspace / chart / canvas / projection / candles). Before 2026-12-02 the usual cause
  was indicator series from live history extending the time scale beyond the fixture; that is
  fixed, so a new failure of this kind is a real regression, not "live data noise".
- Never edit source files while Playwright runs against the shared dev server: HMR reloads the
  page mid-test and produces the same symptom.
- Every check `true` and still this error: the page painted fewer than 8 frames in 5 s. Seen once (2026-12-22) with `tsc` next to four
  browsers; the trace had no picture for 8 s. Run heavy work before or after, and repeat the test before calling it a regression.

### Verify live alert firing against the raw tick stream, not chart bars
- Symptom: "price touched but no alert" is impossible to judge from a screenshot or from M1
  history bars (the history endpoint lagged a couple of minutes during the 2026-12-04 test).
- Cause: alerts evaluate MT5 ticks; a bar only shows the min/max, not when the level was
  first crossed.
- Do: place a grid of crossUp/crossDown levels a few tenths around the price, close the
  browser, then fetch `/api/v1/mt5/ticks?symbols=<SYM>&since=<ms>` and each
  `/api/v1/alerts/{id}/events`. For every level find the first tick after creation with
  prev < level <= bid (up) or prev > level >= bid (down); `triggeredAt`/`triggerPrice` must
  equal that tick. Wick-only = the tick's M1 bar open and close both stay on the far side.
  Use the server `Date` header for "now": this PC's clock (browser and shell `date`) runs
  ~37 s behind MT5/server time, so `since=<local now>` returns ticks from before the alert
  existed (2026-12-04: a pre-creation spike looked like a missed crossUp). Delete the test
  alerts from the app's Alerts panel: CSRF blocks DELETE from the api origin.
- Where: live check only. Added: 2026-12-04.

### Drive the drawing snapshot matrix like a user, and regenerate it deliberately
- Symptom: every case of `DRAWING_VISUAL_MATRIX=1` failed: "waiting for [data-drawing-tool-id=...]",
  then "Expected an image 1021px by 790px, received 1033px by 820px".
- Cause: the spec clicked the rail group button, which arms the group's last tool instead of
  opening its flyout; the Icons group opens an emoji picker, Image opens an upload dialog, and
  the baselines were never refreshed after the chart layout grew.
- Do: open flyouts with "More tools: <group>", handle picker/dialog tools by what the page shows,
  regenerate with `--update-snapshots`, look at a few images, re-run without it, and delete
  baselines of tools that left the creation menus (they are never compared again).
- The pictures must not depend on the API: they once held its live price and indicators, or the toasts of a missing symbol catalog. The
  spec brings its own market since 2026-12-23 and its pictures are the same with production's API and with a dead one.
- Lay old and new pictures side by side before accepting them; a different geometry is a fault, not a new baseline.
- Where: `tests/browser/drawingSnapshotMatrix.spec.ts`. Added: 2026-12-04, sharpened 2026-12-23.

### Run viewport specs on the default dev server, not one proxied to production
- Symptom: `chartViewportSync` "crosshair, zoom, resize, and prepend" failed at its first step
  (indicator panes already had 500 points before the test invalidated history), on old and new
  code alike.
- Cause: the dev server was started with `DEV_API_UPSTREAM=https://api...` (launch config
  `frontend-dev-prod-api`, used to reproduce a user bug with real data); live responses
  triggered an extra indicator compute the spec does not expect.
- Do: stop that server and start `frontend-dev` (local upstream) before running Playwright;
  with it the spec passed 3/3. Added: 2026-12-07.
- The same failure came without that server on a busy computer (2026-12-22): the indicators ran with `symbol: ""` and again 78 ms
  later, when the symbol list arrived. The spec now answers by phase (before or after it invalidates history), not by attempt number.

### Assert toggle state with aria-pressed, not a style class
- Symptom: two drawing specs failed after the toolbar restyle: `toHaveClass(/text-brand/)` on
  Keep drawing / Magnet while the toggles were on.
- Cause: inset toolbar buttons style their on state in CSS (`.tv-inset-tool[aria-pressed]`).
- Do: assert `toHaveAttribute("aria-pressed", "true")`; `IconButton` always exposes it.
- Where: `tests/browser/drawingInteractions.spec.ts`. Added: 2026-12-09.

### Measure popup layout with offsets while it animates in
- Symptom: menu row positions came out as 5.82 / 36.88 / ... instead of 6 / 38 / ...
- Cause: `context-menu-pop` scales the menu in for 100 ms; `getBoundingClientRect` includes
  the transform.
- Do: assert layout with `offsetTop` / `offsetLeft` (relative to the positioned menu), or
  wait for the animation to end before reading boxes.
- Where: `tests/browser/alertLineMenu.spec.ts`. Added: 2026-12-11.

### Chart fixture sizes are fixed
- Symptom: `?chartFixture=300` loaded no fixture candles; the chart context menu then gave an
  invalid price ("Alert not created").
- Do: use one of `CHART_BENCHMARK_SIZES` (900, 5000, 20000, 100000), e.g.
  `/?chartFixture=900&chartFixtureTail=500`, and wait for
  `__chartInteractionTest.snapshot().candleCount` before clicking the chart.
- Added: 2026-12-11.

### Scope toolbar buttons to their toolbar; place taps from measured UI, not pane fractions
- Symptom: three drawing specs failed on master (2026-12-11): `getByTestId("price-chart-root")
  .getByRole("button", { name: "More" })` matched 6 buttons; a mobile tap at 48% of the price
  pane hit an indicator legend row.
- Cause: indicator legend rows gained "More" buttons; the fixture's price pane now stacks three
  44px mobile legend rows.
- Do: use `[data-drawing-toolbar][data-chart-popup]` for the drawing toolbar; compute tap points
  from `[data-indicator-legend]` bounds when a tap must miss the legend.
- Where: `drawingInteractions.spec.ts`, `mobileDrawing.spec.ts`. Added: 2026-12-11.

### Give a spec its own symbol catalog; `?chartFixture=` has none
- Symptom: on `npm run dev` without a backend, `alertLineMenu.spec.ts` waited for "Add alert
  on <symbol> at" (menu read "Add alert on at") and the mobile Rectangle spec found no legend.
- Cause: the fixture draws candles only. The first symbol comes from `/api/v1/mt5/symbols`
  (`marketSymbolStore.ts`), so the spec depended on a running API.
- Do: route `**/api/v1/mt5/symbols` to one symbol in any spec that needs one (alerts, orders, titles).
- Where: `alertLineMenu.spec.ts`, `indicatorAdd.spec.ts`. Added: 2026-12-11, corrected 2026-12-22.

### Benchmark fixture indicators have no settings dialog
- Symptom: on `?chartFixture=900&chartBenchmarkProfile=phase2` the legend "Indicator settings"
  button of Better RSI / VSA does nothing (2026-12-11).
- Cause: the phase2 profile draws its own benchmark indicators (`ChartArea` benchmarkIndicators),
  which are not in `activeIndicatorsAtom`, so `IndicatorSettingsDialog` finds no indicator.
- Do: to test the dialog, seed `localStorage.indicators` and route
  `/indicator-runtime/{catalog,definition,compute*}` as `indicatorStyleSettings.spec.ts` does, on
  the plain `?chartFixture=900` page. Added: 2026-12-11.

### Build and run tests in your own output folders when another session shares the checkout
- Symptom: `npm run test:chart` hung for 10+ minutes in `feedLiveCandles.test.js`; a
  Playwright run failed with `ENOENT ... .playwright-artifacts-1/traces/...` (2026-12-11).
- Cause: `test:build` deletes `.test-build/` first, and Playwright clears `test-results/`:
  another session running either at the same time removes your compiled files or traces.
- Do: `npx tsc6 -p tsconfig.test.json --outDir .tb-<you>` (inside `frontend/`, so
  `node_modules` resolves; a folder outside fails every import), `node --test
  .tb-<you>/tests/chart/*.test.js`, then delete it; Playwright with
  `--output=<scratch dir>`. Stop only your own hung processes.
- Where: `frontend/package.json` (`test:build`), `playwright.config.ts`. Added: 2026-12-11.

### Take a test's reference time before the event it must precede
- Symptom: `feedLiveCandles` "live MT5 ticks move …" failed now and then in a full run (close 202, expected 204) and the
  run then never ended.
- Cause: `Date.now() - 1` was taken after the tick; on a busy computer more than 1 ms had passed, so the tick counted as
  older than the read. The failed assertion skipped `unsubscribe`, whose timer kept the process alive.
- Do: take the time first, then send the event. A run that hangs after a failure: look for the skipped cleanup.
- Where: `tests/chart/feedLiveCandles.test.ts`. Added: 2026-12-22.

### Check your change on a clean copy when another session has unfinished edits
- Symptom: the shared dev server answered 500 and `tsc` failed on files of the other session (2026-12-22).
- Do: `git archive HEAD | tar -x -C <scratch>/iso`, copy only your own files over it, `npm ci --prefer-offline` there, then
  run typecheck, lint, tests, build and an own dev server on another port. It also proves that your commit
  stands on its own. Next allows one dev server per folder, so a second port in the checkout does not work.
- Added: 2026-12-22.

### Pick a tool from its open flyout with `.last()`
- Symptom: strict-mode violation "resolved to 2 elements" for `getByRole("button", { name: /^Trendline\b/ })`.
- Cause: like TradingView, the rail button's accessible name is the visible tool name, so after a
  group menu opens the rail button and the menu row share it. The flyout is portaled to the end
  of `<body>`, so it is the last match.
- Do: after clicking a group arrow (`{ name: "Trend tools", exact: true }`) select the row with
  `.last()` or scope to `getByRole("menu", { name: "<group>" })`. Group arrows are named by the
  TV group label (Cursors, Trend tools, Gann and Fibonacci tools, Patterns, Forecasting and
  measurement tools, Geometric shapes, Annotation tools, Icons), not "More tools: X".
- Where: `tests/browser/drawingInteractions.spec.ts` and the other toolbar specs. Added: 2026-12-11.

### Probe Replay playback with a stream mock that echoes the requested track
- Symptom: a Replay probe (2026-12-16) showed the view jumping ~9 bars and back after every
  batch, plus burst animations cut short. It was the mock, not the app.
- Cause: `ReplayClientRuntime` restarts the session (DELETE + POST + full bars reload, so
  `setData` and a `history-prepend` viewport restore) whenever the snapshot's tracks differ
  from the tracks it asked for (`slot:symbol:chartTimeframe`). The mock returned a fixed track.
- Do: answer POST /replay/sessions with the posted `tracks`, keep one mutable snapshot
  (`lastEventSeq`, status) for GET/commands, return `[]` for `/events`, and stream
  `track.bars.batch` + `cursor.advanced` over `page.routeWebSocket` (the backend's order).
  `__replaySelectionTest.begin()` + Enter on "Replay start bar" starts it without sign-in on the
  dev build. Judge smoothness by canvas pixel shifts per frame, not by model reads in rAF.
  A faithful run at 1m/10x showed a steady 1-column shift per frame and no bounce.
- Where: probe kept out of the repo (it needs live history); see HANDOFF 2026-12-16. Added: 2026-12-16.

### Move the mouse over places where every step is valid
- Symptom: a text spec passed 14 of 14 without the API and failed 3 of 3 with live data, on plain master too.
- Cause: `mouse.move(x, y, { steps: 3 })` cut across empty chart. Hover is resolved once per frame: the steps fell into one frame
  without live data, into several with it, and one of those was on nothing.
- Do: walk the way a person must (along the line, then up to the text). When a spec depends on frame timing, repeat it with
  `DEV_API_UPSTREAM` set and with a wait after each step before calling the app wrong.
- Where: `drawingInteractions.spec.ts` ("text of a line"). Added: 2026-12-22.

### Drive the chart with the real Pine runtime, without a database
- Do: a ten-line `main` that registers `pineruntime.NewHandler()` on a local port (inside `backend/`, delete it after the build), and
  in Playwright `route.fetch({ url: local })` for `/indicator-runtime/`. Saved indicators go in through `localStorage` with
  `type: "CUSTOM"` and `sourceCode`. `?chartFixture=` gives ticks; `DEV_API_UPSTREAM` with the production API gives live bars, and a
  mocked `/replay/sessions` on those plays Replay without sign-in.
- Check that the indicator is drawn before measuring: on a dev server that only had `DEV_API_UPSTREAM` a script's legend stayed empty,
  and two versions looked equal because there was nothing to hide. The same comparison with `?chartFixture=` and a routed result was valid.
- Why: a hand-written result in a mock has the shape you expect, not the one the runtime sends. This showed two extra writes.
- Where: `indicatorRuntimeRoute.ts` for permanent specs. Added: 2026-12-22.

### Measure smoothness without the CPU profiler
- Symptom: drawing/hover probes reported 160-280 ms long frames that never showed up for users.
- Cause: the CDP `Profiler` sampling itself produces those long frames.
- Do: measure frame times (rAF deltas, long-animation-frame observer, screencast) in a run
  without the profiler; use the profiler only to rank costs. Use CPU throttling (4x) to find
  work that only hurts slow machines. Without the profiler, hover, create, drag, brush and pan
  ran at 60 fps (p95 16.9 ms) with 80 drawings (2026-12-11). Added: 2026-12-11.

### The indicator boundary test reads comments too
- Symptom: `pineIndicatorBoundary.test.ts` failed on a comment that named "Better RSI" in
  `PriceChart.tsx` and on "request.security" moved into `indicatorRuntimePolicy.ts`.
- Do: never name catalog indicator types (SMA, EMA, VWAP, RSI, MACD, ADR, FVG, SWING_SR) or
  Pine built-ins in frontend indicator code, comments included; describe them generically
  ("oscillator pane"). Added: 2026-12-12.

### CDP Profiler.start makes its own long frame: judge smoothness with the profiler off
- Symptom: a drawing probe showed one 260-550 ms long animation frame at the start of a
  measured phase (no script over 10 ms in it), on production and locally, in random phases.
- Cause: `Profiler.start` (CDP sampling profiler) pauses the page while it starts.
- Do: count frames and long-animation-frame entries in a run without the profiler
  (`NOPROF=1`); use a profiled run only to see where busy time goes. Added: 2026-12-12.

### Match the axis price format in Info Line fixtures
- Symptom: the Info Line test expected 0,001 and received 0.001 on Windows.
- Cause: `formatAxisPrice` uses en-US even when neither precision nor tick size is given.
- Do: assert the exact decimal point independently of the machine locale.
- Where: `tests/drawing/infoLineTool.test.ts`, `axisLabels.ts`. Updated: 2026-12-21.

### Measure the drawing canvas, not only the chart canvas, when a user says the chart shakes
- Symptom: "rung lắc chart" in Replay with a Long position; pixel shifts of the candle canvas,
  fps and per-frame CPU all looked fine, several measurements in a row missed it.
- Cause: the shake was on the drawing overlay (`DrawingLayer` canvas, outside
  `.tv-lightweight-charts`), which paints from the chart model between our range write and the
  library's paint.
- Do: on production, get the chart from the React fiber of `.tv-lightweight-charts` (walk
  `__reactFiber*` up and read hook `memoizedState.current` with `timeScale`), and per rAF read
  the left edge of a drawing on the overlay canvas with `getImageData(0, y, width, 1)` (cheap).
  A value that goes back the way the chart scrolls is the shake. Count backward jumps with and
  without the suspected cause (`timeScale().applyOptions(...)` in the page) to prove it.
- Where: probe kept outside the repo (`replayShakeProbe.spec.ts`, mocked session, real bars,
  1 bar per 100 ms). Added: 2026-12-16.

### Count re-renders on production with a fake React DevTools hook
- Symptom: `?chartPerf=1`, `<Profiler>` and the `__*Test` hooks are all off in the production
  build, and component names are minified, so "does it still re-render on production?" had no
  measurement (2026-12-17).
- Cause: the probe is gated on `DEV`, Profiler callbacks need a profiling build.
- Do: in a fresh Playwright context (`channel: "msedge"`, anonymous, nothing on the user's
  account) add an init script that defines `window.__REACT_DEVTOOLS_GLOBAL_HOOK__`
  (`supportsFiber`, `inject`, `onCommitFiberRoot`); on each commit walk the fiber tree and
  count function components whose `memoizedState ?? memoizedProps` changed, labelled by their
  first host element (`div#price-chart-root`, `canvas[data-drawing-canvas]`). Confirm the
  deploy first: Vercel status via `gh api repos/{owner}/{repo}/commits/<sha>/statuses`, then a
  string from the change in the loaded JS chunks (chart chunks load lazily: read responses).
- Where: probe scripts kept outside the repo. Added: 2026-12-17.

### Verify real visibility before timing a background tab
- Symptom: bringing a second tab forward in an automated browser could leave the first document visible.
- Cause: Playwright focus emulation can prevent the visibility transition.
- Do: for real elapsed-time checks use a fresh headed Edge profile and attach via
  `connectOverCDP` with `noDefaults: true`. Verify hidden state, record freeze/resume separately
  from chart writes, and split first-frame latency from subsequent frame intervals.
- Where: `tests/browser/chartTabResume.spec.ts` simulates visibility for deterministic CI coverage. Added: 2026-12-17.

### Observe each cold interval selection before measuring the next
- Symptom: nine clicks produced only two interval changes on a deeply paginated chart.
- Cause: the next click cancelled a pending cold switch before its data was ready.
- Do: for per-switch timings wait for the exact interval in the chart HUD after each click.
  Keep input cadence tests separate and report frame peaks alongside the average.
- Where: `tests/browser/chartSwitchBenchmark.spec.ts` TC-CHART-02. Added: 2026-12-18.

### Wait for the Replay picker's bars before Enter or a tap
- Symptom: `replayMultiChartAvailability.spec.ts` failed once in a full run: no session was asked for, the picker stayed open (2026-12-23).
- Cause: the picker opens before the chart has its bars, and Enter then picks nothing. A history mock with 2.5 s of delay fails it every time.
- Do: `await expect(selector).toHaveAttribute("aria-valuetext", /\d/)` first. When a spec fails once, delay the answers it depends on to find out why.
- Where: `tests/browser/{replayMultiChartAvailability,mobileReplay}.spec.ts`. Added: 2026-12-23.

### Give a Go test and the code it checks the same clock
- Symptom: CI red on a commit without Go changes: `limit 1001 before 0: 3 requests`, at 13:20:01 UTC (2026-12-23).
- Cause: the test built its bars with `time.Now()`, the client read the clock again after a new 5m bar had opened.
- Do: set the clock of the code under test (`client.now`). To prove such a cause without waiting for the boundary, run the test with `go test -overlay`
  and a copy that builds its bars one bar earlier.
- Where: `backend/internal/binancestream/rest_test.go`. Added: 2026-12-23.

### Let a Replay mock send its messages apart, as production does
- Symptom: the frame test of a fast Replay passed, production still lost the labels in 119 of 361 frames; quick clicks on Previous bar lost every
  second step there only (2026-12-23).
- Cause: the mock sent bars and cursor back to back and answered at once, so the page never rendered between them. On production the bars come first,
  the cursor some 10 ms later, the bars of a step back after another request.
- Do: in `replayPause.spec.ts` keep the 40 ms between bars and cursor, `seekDelay` and `barsDelay`, answer a command after its messages, and
  count the requests (`cutoffs`). Walk over bars seen before as well: their answers come from the cache. After a deploy count frames on production too.
- A hidden pane draws ~3 frames a second. For counting, replace `requestAnimationFrame` in the tab by a 60 Hz loop over a `MessageChannel`; the app and
  the counter then share it, with real data and latency.
- Shapes counted by colour may not cover each other: a label over a mark looked like a missing mark. Look at the picture before you believe the count.
- Refuse commands with an old `expectedVersion`, as the server does, and make the bars slower than two commands: only then a stale version shows.
- Where: `tests/browser/replayPause.spec.ts`. Added: 2026-12-23.

### A Replay mock must echo the requested track, or the client restarts the session
- Symptom: a local Replay harness created and deleted sessions in a loop and never delivered a bar.
- Cause: the client compares the created session's track symbol and timeframe with the request. A mock that answers a fixed `EURUSD` for an empty-symbol request counts as a different track, so the client closes and recreates it.
- Do: in the POST `/replay/sessions` mock, copy `tracks[0].symbol` and `chartTimeframe` from the request body into every later snapshot.
- Also: a dev-build local run at 1x and 3x with the phase2 fixture and five mocked indicators held 60 fps, with 12 indicator requests (172 KB) per run. So a local run does not reproduce the production 3x jerkiness. Measure on production or with real indicator latency.
- Where: harness outside the repo (scratchpad `replay-profile.mjs`). Added: 2026-12-18.

### The built-in browser pane can throttle rAF to 1 fps; check idle frame rate first
- Symptom: production replay in the pane measured 1001 ms between frames at 1x and 3x, even with replay paused and with a real click just before. Earlier pane runs measured 60 fps.
- Cause: the pane's compositor ran `requestAnimationFrame` at about 1 Hz. The same page in Chrome, idle, ran at 17 ms gaps. So the numbers measured the pane, not Replay.
- Do: before timing any page, run an idle rAF probe (paused page, 3 s). If gaps are near 1000 ms, the frame numbers are invalid. Measure in Chrome instead, or report the pane as unusable for frame timing.
- Also: the Chrome tab had no Replay backend (menu items disabled, "Đồng nhấp để sử dụng Phát lại từ backend"), so it could not run a replay without signing in. Added: 2026-12-18.

### Compare canvas paints with screenshots, and run the old build as a control
- Symptom: a cached layer seemed to differ from a full paint in 215,000 pixels.
- Cause: repeated `getImageData` moves that canvas to software rendering while a new layer stays on the
  GPU, and nearly transparent pixels give huge channel differences. On screen it was at most 2/255.
- Do: compare `page.screenshot()` files, repaint by hiding and showing the drawings (a zoom out and in
  does not return to the same view), and check that the hover and the repaint changed something.
- Added: 2026-12-22.

### Judge a long frame by its script time, and one pair of runs by nothing
- A frame of 929 ms (another of 3,615 ms) contained under 170 ms of script: the computer was busy, not the
  app. Compare `duration` with the scripts of the long animation frame, or `dur` with `tdur` in a trace.
- Runs of one build differed by a factor of three within minutes. Three pairs suggested a slower hover, four
  more showed none (3,821 and 3,787 ms). Alternate the builds and take at least four pairs.
- `browser.startTracing` drops the CPU throttle: set it again after tracing has started.
- Where: `chartStress.spec.ts`. Added: 2026-12-22.

### Do not stamp test events with the wall clock when the code groups by time
- Symptom: `TestTradesStreamToBrowsersAndAlertHistory` failed about 3 runs in 100 and turned CI red for a commit that did not touch it.
- Cause: four trades at `now` to `now + 3` ms cross a 100 ms coalesce window when `now` ends in 97, 98 or 99.
- Do: test the grouping rule as a pure function with fixed times on both sides of a boundary. End to end, assert what holds however the
  events are split (volume, low, high, last, order). Prove it by forcing the bad milliseconds, not by many green runs.
- Where: `backend/internal/binancestream/service_test.go`. Added: 2026-12-23.

### Give a browser spec its own quotes, not live ones
- Symptom: `watchlistLateQuoteSort.spec.ts` failed 2 of 5 runs, later every run: rows without a price.
- Cause: production refuses WebSockets from unregistered origins (403 on any port but 3000), the dev proxy closed FXCM's socket after
  0.1 s, and without a local API there are no quotes at all. Behind it was a real fault: the app threw the REST quotes away.
- Do: answer `/symbols` and `/history` with `page.route` and the stream with `page.routeWebSocket` (`symbolDetails.spec.ts` too).
  Then break the code on purpose to see that the spec still fails. Before calling a failure "needs live data", see why no data came.
- To test a refused socket use a path the API rejects. One the CSP blocks is closed at once without a `close` event, so nothing reconnects.
- Where: `tests/browser/watchlistLateQuoteSort.spec.ts`. Added: 2026-12-22.

### Do not read a freeze from headless event durations
- Symptom: Event Timing reported 850-1000 ms for fast range clicks, with no long frame.
- Cause: headless Edge ends the entry at the next frame it presents. With a CDP screencast running the
  same clicks took 32-56 ms and every button was painted.
- Do: use frame gaps, and `Page.startScreencast` for what is on screen.
- Where: `chartStress.spec.ts`. Added: 2026-12-22.

### Read answers, not request bodies, when the app posts with `fetch(Request)`
- Symptom: `request.postDataJSON()` was null for `/time-navigation/resolve`; a request counter stayed 0
  and its assertion passed for the wrong reason.
- Do: take the shortcut from the response JSON. Where: `dateRangeHover.spec.ts`,
  `dateRangeViewport.spec.ts`. Added: 2026-12-22.

### Name the `lib` a test build needs; `@types/node` no longer fills it in
- Symptom (2026-12-22): after `@types/node` 22 to 24, `npm run test:build` reported "Property 'at' does
  not exist" for arrays, while `npm run typecheck` was clean.
- Cause: `tsconfig.test.json` had `lib: ES2021`; `Array.prototype.at` is ES2022 and came from polyfill
  declarations that newer `@types/node` dropped.
- Do: keep `lib` in `tsconfig.test.json` at the level the code uses (ES2023 since 2026-12-22). `@types/node` follows the Node
  major that runs the app (24), not the newest release. Version pins live in
  `tests/architecture/frameworkToolchainUpgrade.test.ts`. Added: 2026-12-22.

### Filter the watchlist's own candle reads when counting chart reads
- Symptom: `dateRangeHover` passed on the local build and failed on production with 9 extra reads.
- Cause: the watchlist reads `timeframe=1H&limit=120` per symbol for the daily change, at any time.
- Again: the symbol details panel reads `1D&limit=1200` or `4H&limit=1249` for the chart's symbol 0.4 s after it opens, and
  `30m` with limit 240 and 5000 for a US stock. A guest on production lands on EURUSD (`preferredStreamSymbol`), or
  on the first symbol the server streams when no start symbol has a price.
- Do: skip all of them in the request filter (`watchReads`, `dateRangePaging.spec.ts`). Added: 2026-12-22.

### Do not let a machine stall pass for resting hands
- Symptom: "a moving pointer holds that back" failed about one run in five with an extra read.
- Cause: Playwright's moves stood still for 289-425 ms while the computer was busy; the app rightly took more
  than 250 ms without input for a rest.
- Do: `keepHandsMoving(page)` before the page opens, `rest()` when the read-ahead may start (`restingHands.ts`): the page's own
  timer sends `pointermove`, and page timers stall together. Use it in every spec that counts requests of a click.
- Where: `dateRangeHover.spec.ts`, `dateRangeSymbol.spec.ts`, `indicatorAdd.spec.ts`. Added: 2026-12-22.

### Check a state that lasts milliseconds from inside the page
- Symptom: `indicatorAdd` failed once in 58 runs with "element(s) not found" for the old value.
- Cause: the chart keeps the old plots for at most 700 ms (`SWITCH_HOLD_MS`); on a busy machine the check came later.
- Do: to prove such a cause, add a pause longer than the limit before the check: it must fail every time. Then read the value
  in the page with a timer that starts at the click. Added: 2026-12-22.

### Ask a pane for its series, not for its price range, to see whether it draws
- Symptom: the test of a collapsed pane waited for a null price range and got -0.5..0.5, once the price scale had held another series.
- Cause: Lightweight Charts gives a scale whose last series went away its default range.
- Do: use `paneSeriesPointCounts` of `snapshot()`; labels and tables of a pane are in `paneTexts`. Added: 2026-12-22.

### Look at the status codes before blaming a spec
- Two specs failed together because the production API answered 502 for about 5 s. The trace holds every
  answer: unzip `trace.zip` and read `*.network`. Added: 2026-12-22.

### Know which server a benchmark run talks to
- With `CHART_SWITCH_BENCHMARK=live` a spec with `goto("/")` used to open port 3000, the dev server of whoever
  had it, and a "production failure" was somebody else's page. `playwright.config.ts` now sets production as
  `baseURL` in that mode.
- On a port other than 3000 the benchmark server gets 403 for WebSockets and for computing from production: rows get their price
  late from `/ticks`.
- Never compare a timing with a number noted for another version at another hour. Build both versions and
  alternate them against the same server: 5D/1D looked three times slower and were equal. Added: 2026-12-22.

### Open a build with Firebase configured before pushing a package upgrade
- Symptom (2026-12-22): 1,410 unit tests, 145 browser specs and all local builds passed, and production
  showed "This page couldn't load" for about 11 minutes ("Component auth has not been registered yet").
- Cause: `npm install` kept `@firebase/app` 0.16.7 at the top level for `firebase/auth` and nested 0.16.8 for
  `firebase/app`. Local builds have no `NEXT_PUBLIC_FIREBASE_*`, so they never start Auth.
- Do: after an upgrade compare the packages with two versions in the old and the new lockfile (libraries
  with a registry or a context break when doubled). Build with placeholder values for the
  `NEXT_PUBLIC_FIREBASE_*` variables and open the page. After the deployment open production first, run long
  specs second; if it fails, push the revert before looking for the cause.
- Guard: `tools/check-firebase-app.mjs` runs before every `npm run build` (`prebuild`), on Vercel too.
  Added: 2026-12-22.

### After a run that was cut, use another port
- Symptom: ten specs in a row failed with `ERR_CONNECTION_REFUSED` after two had passed.
- Cause: with `PLAYWRIGHT_PORT` set the config reuses a server on that port. The one it found belonged to a run that had been stopped, and
  went away in the middle.
- Do: let a run end before the next one, or give the next one a free port. A killed shell also takes its Playwright run with it.
- Where: `playwright.config.ts`. Added: 2026-12-23.

### Give a spec that counts writes its own market
- Symptom: a chart got nine candle writes for eight ticks, once in several runs.
- Cause (likely, it was not caught in a log): without a local API the dev server asks production, and a live quote is a write of the
  forming bar like a tick. It did not come back with a market of its own.
- Do: `ownMarket(page)` before the other routes; `openPineChart` in `pineFixture.ts` does it for the Pine specs.
- Where: `tests/browser/ownMarket.ts`. Added: 2026-12-23.

### Run the fixture specs on the dev server, only the opt-in ones on a build
- Symptom: every spec with `chartFixture` waited 90 s for `__chartInteractionTest` on a build made with `NEXT_PUBLIC_CHART_BENCHMARK=true`.
- Cause: that hook is not in a build; the build is for the `dateRange*`, `symbolBurst`, `openReadAhead` and `favoriteIntervals` specs.
- Do: `PLAYWRIGHT_PORT=<dev port>` for the first; for the others `CHART_SWITCH_BENCHMARK=build PLAYWRIGHT_PORT=<port>` with
  `tools/chart-switch-benchmark-server.mjs`, and `CHART_BENCHMARK_COMPUTE_UPSTREAM` for a local Go API: production refuses the POSTs of that origin.
- To run a new backend on real history without MT5: `BINANCE:BTCUSDT`, with the prefix. Without it the runtime finds no feed, adds no warm-up
  bars and says nothing, so a check of the window looks good for the wrong reason (labels end at 900 instead of 5000).
- Where: `playwright.config.ts`, `history_context.go`. Added: 2026-12-23.

### Take all sample pictures again after each parity round
- Symptom: a small toolbar change had to be told apart from 60 other changes in the drawing pictures.
- Cause: `--update-snapshots` writes only pictures over the tolerance (0.5%), and the pictures were older than two earlier rounds.
- Do: `DRAWING_VISUAL_MATRIX=1` with `--update-snapshots=all`, in halves with ids and an `--output` folder each (35 s), and look at old and new
  pairs before the commit. Added: 2026-12-23.
