# UI, CSS and layout

### Place a dialog when its element appears, not when its component mounts
- Symptom: settings opened where another drawing's dialog had been dragged to; a tall tab hung 44 px below the window.
- Cause: the settings components stay mounted and return null while closed, so an effect of the hook ran once, without a dialog.
  A tab corrected in an effect after opening also centres the dialog by the size of the wrong tab.
- Do: `dialogRef` of `useDraggableDialog` is a callback ref with a cleanup; read the element from `dialogElementRef`. Give the
  first render the right tab. A size change is followed in a `ResizeObserver` with `flushSync`, so no frame shows the old place.
- Where: `hooks/useDraggableDialog.ts`, `tests/browser/settingsDialogs.spec.ts`. Added: 2026-12-22.

### Let only the header decide a dialog's width
- Symptom: "Elliott impulse wave (1·2·3·4·5)" wrapped to two lines in the 380 px settings dialog.
- Do: `tv-dialog-fit-title` (width max-content, `min-w-[...]` for the normal width) and `contain: inline-size`
  on every other child, so long content cannot widen the dialog. Desktop only: the phone sheet has its own width.
- Where: `globals.css`, `tests/browser/patternTools.spec.ts`. Added: 2026-12-22.

### Draw letters in icons as strokes
- Symptom: `<text>` in a tool icon showed up in the menu's text and depended on the installed font.
- Do: short stroke paths (`WAVE_GLYPHS`), as TradingView's icons do. Where: `DrawingToolIcon.tsx`. Added: 2026-12-22.

### Keep interval changes out of symbol-only controls
- Symptom: rapid switches on a paginated chart with 120 drawings took up to 19 ms
  in the click handler before the next render.
- Cause: the symbol hook subscribed to every interval and pane change even with no
  pending pick. The watchlist also subscribed to state needed only on hover or drop.
- Do: subscribe each picker to its displayed value. Read the current chart selection
  from the same Jotai store in event handlers. Check that held picks still highlight
  the right row and that dropping on an initialized pane keeps its own interval.
- Where: `useChartSymbolSwitch.ts`, `Watchlist.tsx`, `chartSwitchBenchmark.spec.ts`. Added: 2026-12-21.

### Check the first reveal of chart navigation during a drag
- Symptom: a 50 ms frame appeared about 100 ms after starting a pan with 120 drawings.
- Cause: the floating button shadow cost 40–44 ms in the GPU raster worker. Hiding the drawing canvas did not remove the stall. Removing just the navigation shadows eliminated it in two isolated traces.
- Do: use a thin themed border on the navigation and latest-bar buttons. Measure from the first drag after zoom and verify that the latest-bar button still restores the right offset.
- Where: `frontend/src/components/chart/ChartNavigationControls.tsx`, `frontend/tests/browser/chartZoomAnchor.spec.ts`. Added: 2026-12-18.

### Measure both opening and closing the indicator picker on a cold GPU
- Symptom: adding eight built-ins produced a 116–133 ms frame with almost no script time.
- Cause: Edge spent the first long frame in the GPU process. Removing blur and soft shadows
  on the picker alone exposed another stall when the indicator dashboard first appeared.
- Do: use an opaque themed background and a thin outline or border for both surfaces.
  Include frames after the last legend appears and check the first pointer sweep.
- Where: `IndicatorMenu.tsx`, `chartSwitchBenchmark.spec.ts` (the dashboard is painted on the canvas since 2026-12-22). Added: 2026-12-18.

### Keep the first object tree commit small with hundreds of drawings
- Symptom: opening 120 rows took up to 100 ms with seven action buttons per drawing.
- Cause: React mounted hundreds of offscreen SVG buttons synchronously.
- Do: keep labels and row heights immediately available, defer controls below the initial
  rows and check that the last row receives them. Exclude open sync popovers from clipping.
- Where: `ObjectTreePanel.tsx`, `globals.css`, `chartSwitchBenchmark.spec.ts`. Added: 2026-12-18.

Key files: `frontend/src/app/globals.css`, `components/ui/icons.tsx`,
`components/ui/IconButton.tsx`, `components/toolbar/SymbolSearch.tsx`, `TerminalLayout.tsx`.

### Keep `tv-*` component classes inside `@layer components`
- Symptom: Tailwind utilities on a dialog or button had no effect.
- Cause: unlayered CSS always beats Tailwind v4 utilities regardless of specificity.
- Do: define shared chrome (`tv-dialog*`, `tv-menu*`, `tv-button*`, `tv-input`, ...) in
  `@layer components` in `globals.css`; override with utilities at the call site. Toasts
  use the `toast-stack` / `toast-close` rules in the same file.
- Same trap for any new rule, even `:where(...)` with specificity 0: an unlayered
  `[data-price-pane-frame] > * { pointer-events: auto }` beat the overlays' own
  `pointer-events-none` and swallowed every chart drag and wheel (2026-12-10, caught by
  chartZoomAnchor.spec). Put element rules in `@layer base`.

### Alert toasts auto-close; never make them sticky
- Symptom: triggered-alert popups stacked up (up to five) and never went away.
- Cause: `presentAlertLocally` pushed the toast with `duration: 0` (sticky), copied from
  TradingView's keep-until-closed popup; the user wants them to close on their own.
- Do: use `ALERT_TOAST_DURATION_MS` (`services/notifications/notify.ts`); `Toaster` dismisses
  any toast with `duration > 0`. The Logs panel is the permanent record.
- Where: `notify.ts`, `components/notifications/Toaster.tsx`. Added: 2026-12-08.

### Use the shared TradingView chrome, never bespoke shells
- Do: dialogs, menus and popups use the `tv-*` classes; no new rounded-xl/blur
  shells. The symbol search dialog (`SymbolSearchDialog`) is shared by the header symbol pill
  and the watchlist "Add symbol"; reuse it rather than building a second picker.

### Virtualise catalog-sized lists; never map the whole symbol catalog to rows
- Symptom: Symbol Search felt slow to open and to type/delete in (2026-12-11).
- Cause: the dialog mounted every result (2035 symbols, 18.6k DOM nodes with logos): open
  took 390-556 ms and a keystroke 216-488 ms (dev build); hovering re-rendered every row.
- Do: `SymbolSearchDialog` mounts only the rows in view (fixed `ROW_HEIGHT` 58, overscan,
  spacer divs, `aria-setsize`/`aria-posinset`); rows are `memo` with stable handlers; search
  keys are built once per catalog (`searchEntry`). Keyboard moves scroll with row maths
  (`revealRow`) because off-screen rows are not in the DOM. Now 13-20 ms open, 7-11 ms per
  key. Use the same pattern for any list that can hold the whole catalog.
- Where: `components/toolbar/SymbolSearch.tsx`, `desktopOverlayRegression.spec.ts` (symbol
  search). Added: 2026-12-11.

### Throttle ticks, never the first value: an empty row must not open the refresh window
- Symptom: after F5 the watchlist rows sat at "—" for ~1 s although the stream snapshot
  arrived ~100 ms after the rows mounted (production 2026-12-11: rows 1574 ms, prices
  2549 ms; the WebSocket snapshot itself answers in ~50 ms).
- Cause: the row's 1 s leading + trailing throttle (TradingView's watchlist refresh pace)
  "showed" the empty first render, which started the window, so the first real price waited
  ~900 ms. Same for every newly added symbol and for the daily change filling in.
- Do: `quoteRefreshDelay` / `showsQuoteAtOnce` (`components/watchlist/quoteRefresh.ts`):
  only a shown price opens the window; the first price, a cleared quote, another symbol and
  the Chg/Chg% filling in show at once; ticks of a shown price keep the 1 s pace. Measure a
  load with a 15 ms DOM sampler started right after `navigate` plus
  `performance.getEntriesByType('resource')` (the site forbids iframes, so the sampler runs
  in the page itself).
- Where: `Watchlist.tsx` (`useThrottledQuote`), `tests/watchlist/quoteRefresh.test.ts`.
  Added: 2026-12-11.

### Keep backend-filtered results on screen while a new query is answered
- Symptom: the Indicators browser "lagged" although a keystroke took 2-3 ms: the first open
  flashed "No indicators found.", and every open/keystroke swapped the Store rows for
  "Loading public indicators..." and back (2026-12-11).
- Cause: loading flags started `false` (empty state before the first request) and the rows
  were rendered only when `!storeLoading`.
- Do: measure state over time (sample the DOM every ~20 ms) before optimising render cost.
  Start loading flags from what is known (`peekIndicatorCatalog()`), cache answers per query
  and paint them first, keep the previous rows (dimmed, `aria-busy`) until the new answer,
  and show Loading/empty lines only when nothing else is on screen. The Store filter stays
  on the backend (`LIMIT 100`); do not replace it with a client filter.
- Where: `components/toolbar/IndicatorMenu.tsx`, `desktopOverlayRegression.spec.ts`
  ("indicator Store keeps its rows on screen..."). Added: 2026-12-11.

### One icon source
- Do: general icons come only from `components/ui/icons.tsx` (`createIcon(name, <paths>)` on
  a 24px grid); drawing tools use `chart/drawing/DrawingToolIcon.tsx`. `lucide-react` was
  removed; do not reinstall it.

### When rewriting a component, keep its behaviour contract
- Symptom: after a visual rewrite the Alerts panel could not be closed.
- Cause: the `if (!open) return null` guard was dropped.
- Do: before replacing JSX, list the old component's early returns, props, handlers, `aria-*`
  attributes and test ids, and check each survives. Toggle buttons expose state with
  `aria-pressed` (`IconButton`), which the Playwright specs rely on.

### Never draw an affordance without wiring it
- Symptom: the interval menu group headers showed a collapse chevron but nothing happened on
  click.
- Cause: the header was a static `<div>` with a decorative `ChevronUp`; no state, no handler.
- Do: when copying TradingView chrome, every chevron/caret/toggle icon gets a real `<button>`
  with `aria-expanded`/`aria-pressed` and state, or is left out. Click each one in the browser
  before calling a menu done.
- Where: `toolbar/TimeframeSelector.tsx`, `tests/ui/timeframeSelectorModel.test.ts`.
  Added: 2026-12-03.

### Old global CSS rules leak into new components
- Symptom: horizontal overflow on mobile in the interval picker.
- Cause: a legacy rule forced checkboxes to `width: 100%`.
- Do: when a layout breaks only in one place, inspect computed styles for inherited global
  rules before adding overrides. Touch targets on mobile stay at least 44 px tall.

### Override `--color-ink`, not `--text-rgb`, to recolour a subtree
- Symptom: setting `--text-rgb` on the toolbar did not change `text-ink` there.
- Cause: Tailwind v4 resolves `--color-ink: rgb(var(--text-rgb))` once at :root; descendants
  inherit the computed colour, not the formula.
- Do: override `--color-ink` (and `--text`) itself on the subtree, as `[data-top-toolbar]` does.
  A component-layer `color` also loses to a `text-*` utility on the same element, so variants
  that colour through CSS (`IconButton variant="inset"`) must not add `text-ink-muted`.
- Where: `globals.css` (`--toolbar-text-rgb`), `IconButton.tsx`. Added: 2026-12-09.

### Never use `:last-child` for a row's trailing cell margin
- Symptom: watchlist header columns did not line up with the rows; rows overflowed 8px.
- Cause: `.wl-cell:last-child` matched the header's last cell but not a row's, whose last
  child is the absolutely positioned remove button, so header cells shrank and row cells
  did not.
- Do: give the container the inset (`.wl-columns { padding-right }`) as TradingView does
  (header 12px left / 8px right, rows 16px left / 0 right), and verify with measured
  `getBoundingClientRect` of both header and row cells.
- Where: `globals.css` "Watchlist" block. Added: 2026-12-03.

### Stack chart legends from measured heights, never fixed tops
- Symptom: in a narrow multi-chart cell the symbol legend wrapped to two lines and the
  indicator legend (fixed `top-8`) sat on top of it; same over a preview cell's symbol card.
- Cause: the series legend (ChartArea HUD / preview card) and the indicator legend
  (PriceChart) are different components; the second assumed a one-line first.
- Do: the series legend publishes its bottom with `useLegendStackOffset` as
  `--chart-legend-offset` on its chart cell; positioned overlays read
  `top-[var(--chart-legend-offset,32px)]`. When repainting DOM text (snapshot), place it from
  the first visible character, not the text node's rect (a leading space shifts it).
- Where: `chartLegendStack.ts`, `ChartArea.tsx`, `ChartLayoutWorkspace.tsx`, `chartSnapshot.ts`.
  Added: 2026-12-04.

### Chart overlay boxes take input only on their rows and buttons
- Symptom: after the legend stacking change, `mobileDrawing.spec.ts` drew nothing: the second
  Rectangle tap on a 390px phone landed beside the short "VWAP" legend row and was swallowed.
- Cause: the indicator legend (`ChartPopupSurface`, flex column) is as wide as its widest
  row and as tall as all rows; with `pointer-events: auto` on the box, the empty area beside
  shorter rows blocked drawing taps, clicks and pans. Moving the legend under the two-line
  mobile symbol legend put that dead area over the test's tap point.
- Do: an overlay that sits on the chart gets `pointer-events-none` on its box and
  `pointer-events-auto` on each row and on its drag handle (`.indicator-legend-drag-handle`),
  as TradingView passes input through legend gaps. When an overlay moves, check
  `document.elementFromPoint` at the spec's tap points instead of moving the points.
- Where: `IndicatorLegend.tsx`, `globals.css`, `tests/browser/mobileDrawing.spec.ts`
  (asserts the end tap does not hit `[data-indicator-legend]`). Added: 2026-12-04.

### Portal left-toolbar flyouts to the body
- Symptom: the Magnet and Hide menus opened (aria-expanded true) but nothing showed on screen.
- Cause: the drawing rail is `overflow-y: auto`, which also clips the x axis, so an absolutely placed
  menu beside it is cut off.
- Do: render rail flyouts with `ToolbarFlyoutMenu` (fixed, portalled, `data-toolbar-flyout` so presses
  inside it don't close it), like the tool-group flyouts. Check menus with a screenshot, not only the DOM.
- Where: `components/toolbar/DrawingToolbar.tsx`. Added: 2026-12-04.

### Let a menu's own toggle button close it; don't close it on pointerdown as well
- Symptom: clicking an open drawing-toolbar colour button again left the picker open
  (TradingView closes it). A comment claimed the click "reads the pre-close menu value".
- Cause: React flushes discrete events synchronously: the capture `pointerdown` handler's
  `setMenu(null)` re-renders before `click`, whose fresh closure sees `null` and reopens.
- Do: skip the outside-press close for the open menu's own button
  (`button[aria-expanded='true']` in `DrawingSettingsToolbar.tsx`) and let its click toggle.
- Where: `drawingInteractions.spec.ts` ("shared color picker ..."). Added: 2026-12-11.

### Colour picker and colour buttons are one shared TradingView implementation
- Symptom: user saw the rectangle dialog's Background swatch and the picker "chưa giống
  tradingview" after only the drawing colours had been fixed.
- Cause: the picker (checkmark selection, gap grid, white thumb, 74px % box, "+" before custom
  colours) and the dialog buttons (34px checker button + separate "Line style" dropdown) were
  our own design, never measured.
- Do: measure on tradingview.com (signed-in tab is fine for probing; delete the probe
  drawing, never save the layout) with computed styles + `document.styleSheets` rules, then
  change only the shared pieces: `ColorPickerPopover` / `ColorSwatchButton` / `LineOptionsView`
  (`components/ui/ColorPicker.tsx`), `.tv-color-*`, `.tv-opacity-*`, `.tv-segment*` in
  `globals.css`, and `ColorLineField` (DrawingSettingsFields) for every "colour + line" row.
  Swatch names come from `TRADINGVIEW_COLOR_NAMES` (tests click "Red", "Orange"...).
- Numbers (dark): card 248 wide, 12px inset; swatch 17px + 3px margin, ring 2px r6 2px out
  (#555 hover, #dbdbdb selected, no check); separator #464646 12px margins; custom colours
  then "+"; Opacity title 12px #8c8c8c; slider 169x10 r5 with 1px colour-bordered gradient,
  black 12px pointer with 2px white border; % input 47x26 r4. Toolbar picker = glass card
  r10, 2px under the button; dialog picker = solid #131313 r6, flush under the button. Dialog
  button: 34px frame r6 #555 (hover #707070, open #2962ff, disabled #222 + 50%), 24px r3
  swatch on a 12px checker, + 30px line sample for line rows; line pickers add Thickness
  (1-4px) and Line style segments and grow to 250 wide with 6px bottom padding.
- Escape in the picker must `stopPropagation()`: the dialog and hotkeys listen on `window`,
  the picker on `document`, otherwise Escape cancelled the whole settings dialog.
- Behaviour (measured 2026-12-11): a pick closes the toolbar (glass) picker but a dialog
  picker stays open, and its Add returns to the palette; Enter in the hex field does nothing,
  Add is never disabled; the % box is a text field applied live; custom swatches are named
  "Custom color N, #hex" and right-click opens a glass "Remove color" menu. Dialog colour
  buttons are all named "Color"; toolbar buttons "Line tool colors / backgrounds / text
  colors / width", "Style", "Add Alert", "Remove". Width/Style menus are glass cards with the
  current row on #f2f2f2 (no check) and Escape on any toolbar menu keeps the selection.
- Where: `ColorPicker.tsx`, `colorPickerModel.ts`, `DrawingSettingsFields.tsx`. Added: 2026-12-11.

### Indicator Style tab: one colour + line button per row, like TradingView
- Measured (tradingview.com RSI): no Plots / Fills headings; rows 50px apart, controls 222px
  from the dialog edge (Precision too); plots and hlines have one 75x34 "Color" button whose
  picker has Thickness 1-4 and Line style (Line / Dashed line / Dotted line), fills a 34x34
  "Color" button with palette + opacity only. The picker stays open after a pick.
- Do: map Pine styles through `indicatorStyleLine.ts` (0 solid, 1/4 dotted, 2/3 dashed); do not
  add width/style selects next to a colour button. A plot without a single colour (script
  colours) keeps the selects.
- Plot-type menu (34x34 icon button at x=305, card 203x409 with a "Price line" switch that
  keeps it open, 11 types; a pick closes it) and the hline level box (100x34 at x=305) are
  Style values `<key>.plotType` / `<key>.priceLine` / `<key>.price`. The backend applies them
  (`plot_style.go` for the vector compiler, `stateful_style.go` for the stateful VM); the chart paints the types in
  `pinePlotLinePrimitive.ts` (columns stay a HistogramSeries) and keeps 0 in autoscale for
  histogram / area. Never name an indicator (RSI, ...) in frontend comments either:
  `pineIndicatorBoundary` greps PriceChart for the names.
- Where: `IndicatorSettingsDialog.tsx` StyleRow, `IndicatorPlotTypeSelect.tsx`, `.tv-style-row`
  / `.tv-plot-type-menu` in globals.css. Added: 2026-12-11.

### Number inputs use TvNumberInput, not a native number spinner
- Symptom: indicator number inputs and the hline level box showed the browser spinner;
  TradingView shows two 22x14 chevron buttons only while the box is hovered or focused.
- Cause: `<input type="number">` styled with `.tv-input`.
- Do: use `components/ui/TvNumberInput.tsx` (`.tv-number-field` / `.tv-number-stepper`,
  stepping through `stepTvNumber`): the chevron's mousedown focuses the input (TV keeps focus
  there), click and Arrow Up/Down step by `step` and commit. Focus keeps the #303030 border and
  draws a 2px accent ring over it (`::after`, inset -1px). The 22px chevron slot is always laid
  out (`visibility: hidden` until hover/focus), so the text box stays 70px like TV; tests that
  count controls must filter by `getClientRects().length`, not the control's own display.
  Drawing dialogs reach it through `ExactNumberField` (decimals + tick step; text left as shown
  commits nothing, so a rounded price never rewrites the stored one). Switch colours are the
  `--switch-*` tokens measured from TV's ui-lib switchView (off #636363, on #f2f2f2, knob #222).
- Where: `TvNumberInput.tsx`, `tvNumberStep.ts`, globals.css, `indicatorStyleSettings.spec.ts`.
  Added: 2026-12-11.

### Set the chart pane cursor on the LWC pane cells, not on an overlay
- Symptom: Dot / Magic / Eraser cursors never showed; the pointer stayed the default crosshair.
- Cause: the drawing overlay root (and its canvas) is `pointer-events: none`, so a `cursor` on it
  is never used; lightweight-charts sets its own cursor on the pane `<td>` it owns.
- Do: `CursorModeOverlay` sets `data-chart-cursor` + `--chart-pane-cursor` on the closest ancestor
  holding `.tv-lightweight-charts`; globals.css applies it to the pane cells only
  (`tr:not(:last-child) > td:nth-child(2)`), so axis resize cursors keep working. Cursor images
  are data-URI SVGs with TV's hotspots in `drawing/cursorPointer.ts` (`pointerCss`).
- Where: `CursorModeOverlay.tsx`, `cursorPointer.ts`, `tests/chart/cursorModes.test.ts`,
  `drawingInteractions.spec.ts` "all cursor tools". Added: 2026-12-11.

### Reuse `.tv-switch` for every on/off switch
- Symptom: a menu switch was re-implemented with its own class and wrong light-theme colours.
- Do: put `<span className="tv-switch" aria-hidden="true" />` as a direct child of the
  `[aria-checked]` row (Magnet "Snap to indicators", Cursors "Values tooltip on long press",
  plot-type menu). The `--switch-*` tokens carry both themes.
- Where: globals.css `.tv-switch`, `DrawingToolbar.tsx`. Added: 2026-12-11.

### Simulator `equityAtom` is the balance; add open P/L for equity
- Symptom: the Trade header labelled the simulator's realized balance "Equity", and Return
  ignored open positions.
- Cause: `tradeStore` books only realized P/L into `equityAtom` (mark-to-market writes
  `unrealizedPnl` on each position, never the atom); MT5 `mt5AccountAtom.equity` is the
  broker's real equity.
- Do: simulator Balance = `equityAtom`, Equity = balance + sum of open `unrealizedPnl`.
- Where: `components/trade/TradeWorkspace.tsx`. Added: 2026-12-14.

### Legacy DOM translation matches whole text nodes
- Symptom: a label built as `${"Paper trading"} · ${currency}` stayed English in Vietnamese.
- Cause: `documentLocalization.ts` translates a trimmed text node only by exact key (or a
  `VI_PATTERNS` regex); one string with dynamic parts never matches.
- Do: render the fixed words in their own element (`<span>Paper trading</span> · {currency}`)
  and add every new English label to `VI_UI_COPY`, or use `useI18n` keys.
- Where: `src/i18n/documentLocalization.ts`. Added: 2026-12-14.

### Skip an opted-out subtree with FILTER_REJECT, never with `walker.nextSibling()`
- Symptom: in Vietnamese "Day's range" was translated, every label after it ("52wk range", "Seasonals",
  "Technicals") stayed English although its key exists.
- Cause: `localizeTree` skipped a `data-no-translate` element with `TreeWalker.nextSibling()`. That returns
  null when the element is the last child of its parent, which ended the walk of the whole added tree.
- Do: reject the node in the walker's filter; `nextNode()` then goes on after the subtree. Text areas are
  opted out with their attributes: translate their placeholder with `translateDocumentText`.
- A text node remembers its first source, so give a label that changes ("Market open" / "Market closed") a
  React `key`; without it the first text comes back.
- Where: `src/i18n/documentLocalization.ts`, `components/symbolDetails/SymbolDetails.tsx`. Added: 2026-12-22.

### Keep a glass menu's background outside its scrolling box
- Symptom: Geometric shapes flyout on a short window: "Curve" and "Double curve" were drawn
  below the menu card, on the chart.
- Cause: `.tv-menu-glass` paints its background with a `::before` sized to the box; with
  `overflow-y: auto` on the same element that layer scrolled away with the rows.
- Do: the card is `flex flex-col` with the glass; rows go in an inner
  `[data-tool-flyout-scroll]` (`min-h-0 overflow-y-auto`). Like TradingView, a non-icon flyout
  shifts up to fit the window (`top = clamp(row.top - 6, 0, innerHeight - height)`) and only
  scrolls when taller than the window.
- Where: `components/toolbar/DrawingToolbar.tsx`, `.tv-tool-flyout-scroll` in globals.css.
  Added: 2026-12-16.

### Save a draggable toolbar's position on drag end
- Symptom: the favorite drawing tools toolbar went back to its default place after F5.
- Cause: `useDraggableDialog` keeps the dragged position only while its element is shown.
- Do: pass `onDragEnd` to `useDraggableDialog` and store the position (favorites:
  `tv:favToolsPosition`) and return it from a stable `initialPosition`. Reorder items inside a dragged strip with `transform` offsets, not
  by reordering the DOM mid-drag, and suppress the click that follows a drag.
- Test note: a signed-out dev page clears favorites on load; star tools through the flyout
  menu (`[aria-label="Add <tool> to favorites"]`) to get the toolbar on `?chartFixture=`.
- Where: `components/toolbar/{DrawingToolbar.tsx,favoriteToolsToolbarModel.ts}`,
  `hooks/useDraggableDialog.ts`, `tests/ui/favoriteToolsToolbarModel.test.ts`. Added: 2026-12-16.

### A draggable surface keeps the offset the user chose; clamping only changes what is shown
- Symptom: opening Replay moved the RSI legend ~83 px up into the price pane and it stayed there.
- Cause: the Replay panel shrank the chart bounds before the pane top was re-measured, so
  `useDraggableSurface` clamped the legend and stored the squeezed offset as its own; when the
  anchor moved back nothing restored it (and an anchor `style.top` change fires no resize).
- Do: keep two offsets: `requestedRef` (set only by the user's drag / `moveTo`) and the shown
  offset, which is `clamp(requested)` on every re-measure. A MutationObserver on the anchors'
  `style`/`class` between the surface and the bounds re-clamps when a pane top moves.
- Where: `frontend/src/hooks/useDraggableSurface.ts`, `tests/browser/chartPopupClamp.spec.ts`
  (fails on the old hook: offset stuck at -142). Added: 2026-12-18.

### Store the place of a draggable chart surface that is unmounted
- Symptom: a dragged Replay toolbar would stand in its first place again after each opening of the Replay panel, which takes it away.
- Do: `initialOffset` and `onPlaced` of `ChartPopupSurface` / `useDraggableSurface`; store the offset the user chose, not the clamped one shown.
- Where: `replay/replayToolbarPosition.ts`, `replayPause.spec.ts`. Added: 2026-12-23.

### Pine Editor highlighting: textarea and highlight layer must share every metric
- Do: the editor is a transparent `<textarea>` (`-webkit-text-fill-color: transparent`,
  `caret-color`) over a `<pre>` of `pine-tok-*` spans. Both use `.pine-editor-code` (same font,
  13px/20px, 8px 12px padding, `white-space: pre`, `wrap="off"`); the pre and the line gutter
  follow the textarea's `scrollTop`/`scrollLeft` in `onScroll`. An empty line renders a zero-width
  space so its row keeps 20 px. Change one metric and the caret drifts off the coloured text.
- Tokenizer: `pine/pineSyntax.ts` (per line; a word before `=` is an argument name, not a type).
- Where: `PineEditor.tsx`, globals.css `.pine-editor*`, `tests/ui/pineSyntax.test.ts`. Added: 2026-12-21.

### Measure the first frame of Symbol Search over a live chart
- Symptom: opening the picker stalled Edge for 150–200 ms with almost no script time.
- Cause: the 840×680 panel sampled the canvas through a 15 px backdrop blur. Removing
  the filter brought peak frame time to 16.7–33.3 ms in three local production runs.
- Do: keep `.tv-search-dialog` opaque in both themes. Record frame gaps from before
  clicking Add symbol, including compositing, and check search input focus.
- Where: `globals.css`, `components/toolbar/SymbolSearch.tsx`. Added: 2026-12-21.

### Mount drawing controls when their rows enter the viewport
- Symptom: opening Object Tree on 120 drawings occasionally missed three frames.
- Cause: deferring the whole list still mounted hundreds of buttons in one React commit.
- Do: render all labels and selection targets immediately. Use `RowActions` to mount
  offscreen controls on intersection or keyboard focus. Scroll to the last row and
  verify all seven buttons before testing rename and lock.
- Where: `drawing/objectTree/ObjectTreePanel.tsx`, `chartSwitchBenchmark.spec.ts`. Added: 2026-12-21.

### When a toolbar control moves to a mobile panel, drop its breakpoint-hidden label
- Symptom: the mobile Account panel's sign-in button was a full-width box with only a Google "G"
  (production, 2026-12-22); `aria-label` was right, so text and accessibility checks passed.
- Cause: `SignInButton` kept `hidden xl:inline` on its label from the time it sat in the crowded
  desktop toolbar; its only remaining user is the mobile panel.
- Do: before reusing a control, grep its label for `hidden <breakpoint>:` and check `innerText`,
  not only `aria-label`, at 375 px.
- Where: `components/auth/SignInButton.tsx`, `components/mobile/MobileAccountWorkspace.tsx`. Added: 2026-12-22.

### `.platform-dialog` has an unlayered `min-width: 0`: a `min-w-[…]` on it needs `!`
- Symptom: the settings dialog of every drawing was 197 px wide in production, its fields and Ok button cut
  off (Trendline, 2026-12-22). A change from `w-[380px]` to `min-w-[380px]` with `width: max-content` caused it.
- Cause: `.platform-dialog { min-width: 0 }` in `globals.css` is outside every layer, so it beats the utility
  in development too. The change was checked on one tool with a long title, which was wide enough by itself.
- Do: write `md:min-w-[…]!` on such a dialog, and measure the box of a tool with a short name on every tab.
- Where: `ObjectSettingsDialog.tsx`; `drawingSettingsUi.spec.ts` checks widths and cut controls. Added: 2026-12-22.

### Tell a popup which button opened it, or its toggle never closes it
- Symptom: a second click on the button of an open card closed and opened it again.
- Cause: `ChartPopupSurface` dismisses on `pointerdown` in the capture phase of `window`; React has rendered "closed" before the
  button's own handlers run, so the click sees a closed card.
- Do: pass `triggerRef`; a press on that button is left to its click.
- Where: `ChartPopupSurface.tsx`, `IndicatorLegend.tsx` (`IndicatorErrorStatus`), `pineErrors.spec.ts`. Added: 2026-12-23.

### Hover menus must ignore a finger, and their click must not toggle
- Symptom: on a phone a drawing's "Visual order" sub-menu closed as soon as it was tapped; with a mouse a click on the row closed what hovering
  had opened.
- Cause: a finger enters on touch and leaves when it lifts, so the closing timer ran; the click then toggled a menu that was already open.
- Do: return early for `pointerType === "touch"` in enter and leave handlers, and let the click only open.
- Where: `drawing/DrawingActionList.tsx`, `tests/browser/mobileDrawing.spec.ts`. Added: 2026-12-23.

### A button's inline-flex box in a block makes the row half a pixel taller
- Symptom: rail buttons stood 38.5 px apart instead of 38, which showed only when all of them were compared with TradingView.
- Cause: an inline-flex child sits on the text baseline of its block; the line box adds what the font needs below it.
- Do: make the wrapper `flex`. Where: `toolbar/DrawingToolbar.tsx`. Added: 2026-12-23.

### Draw many colour emoji ahead in a worker; as characters they cost layout and every scroll
- Symptom: the first opening of the emoji picker took one frame of 287 ms; later the list stuck while scrolling although `requestAnimationFrame` showed 60 a second.
- Cause: not React and not the glass blur. The browser shapes each emoji once (0.4 ms) and draws its vector layers again for every tile that scrolls in:
  `RasterTask` 1.4 s for two passes, up to 59 ms each. That runs off the main thread, so frame gaps of the page do not show it.
- Do: trace with `devtools.timeline` and add up `RasterTask` before changing anything; try the page without the suspect (`font-size: 0`: 12 ms). A worker draws the
  emoji into sheets (`services/emojiSheets.ts`), the buttons show cells of them: 31 ms, 1 ms at most. Handle one message after the other in the worker, or
  every `convertToBlob` waits for the last drawing. `measureText` alone only saves the first layout.
- Where: `public/emoji-sheets-v1.js`, `toolbar/EmojiPickerPopover.tsx`, `annotationTools.spec.ts`. Added: 2026-12-23.

### Limit a resizable panel by the window, not by a constant
- Symptom: with Replay open in a 756 px high window the chart had 150 px left, and the favourites toolbar covered the panel.
- Cause: the stored height (at most 560) was used as it was; the toolbar is fixed to the window and knew nothing of the panel.
- Do: `useBottomPanelHeight` for the height shown and the divider's limit; `maxTop` of `useDraggableDialog` for what floats above. Clamp what is shown, never what is stored.
  Look at it with an indicator pane and a running Replay: price labels are 17 px each and the library cuts those that find no room below the middle of a
  low pane, and a toolbar at the bottom of the chart covers the pane and the time axis (28 px).
- Where: `layout/bottomPanelSize.ts`, `bottomPanel.spec.ts`. Added: 2026-12-23.
