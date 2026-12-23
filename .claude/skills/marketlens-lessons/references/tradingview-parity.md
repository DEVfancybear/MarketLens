# Checking parity with TradingView

The product goal is a 1:1 TradingView look and feel. Most "it doesn't match" reports were
settled fastest by measuring TradingView itself, not by reasoning from memory.

### Wait a few seconds before scanning a pane canvas in the built-in browser
- Symptom: after changing Session breaks to dotted 2 px the canvas still read dashed 1 px, which
  looked like the primitive ignored the new style.
- Cause: the built-in Browser pane throttles requestAnimationFrame (about 1 fps, worse while a
  dialog has focus), so lightweight-charts had not painted yet.
- Do: wait 3-5 s (or close the popover) and scan again before calling it a bug. On
  tradingview.com the same settings apply live, so the same wait applies there.
- Where: any canvas pixel check. Added: 2026-12-21.

### Measure TradingView with real input, never synthetic events
- Symptom: `dispatchEvent(new WheelEvent('wheel', { ctrlKey: true }))` on the TradingView
  canvas did nothing, which looked like "TradingView doesn't zoom on Ctrl + wheel".
- Cause: TradingView ignores untrusted (script-created) input events. The built-in browser
  pane's `scroll` action cannot hold a modifier key either.
- Do: drive a separate headless browser with Playwright (`page.keyboard.down("Control")` +
  `page.mouse.wheel`) on the anonymous chart page
  `https://www.tradingview.com/chart/?symbol=OANDA%3AXAUUSD&interval=5`. Read the visible
  range with `window.TradingViewApi.activeChart().getVisibleRange()` (`{from, to}` in unix
  seconds; `to` is clamped to the last real bar) and take before/after screenshots; the
  crosshair time label under a fixed cursor shows the zoom anchor. Import Playwright from
  `frontend/node_modules/playwright/index.mjs` by absolute `file:///` URL when the script
  lives in the scratchpad.
- Where: measured 2026-12-02. Plain wheel keeps `to` fixed; Ctrl/Cmd + wheel keeps the bar
  under the cursor fixed. Guarded by `frontend/tests/browser/chartZoomAnchor.spec.ts`.

### Respect the user's TradingView session
- Symptom: risk of kicking the user's real TradingView session or changing their layout.
- Cause: the user's account is often active in another browser (Edge). The chart then shows
  "Session disconnected" with a "Connect" button that steals the session.
- Do: never click "Connect" on that dialog, never sign out, never save the user's layout,
  never create alerts/drawings on their account without asking. Use the anonymous chart page
  (no login) for behaviour checks; ask the user when signed-in-only UI must be inspected.

### Read TradingView's other theme from its tokens, not by switching the account theme
- Symptom: the user's TradingView was in light theme and the app is dark; toggling the
  `theme-dark` class on <html> changed nothing, and switching the theme in the UI would change
  the user's saved setting.
- Cause: TradingView scopes its colour tokens with `[data-theme="light"|"dark"]`.
- Do: set `data-theme="dark"` on the open popup element only, read `getComputedStyle` (and
  `::before`), then restore the attribute. Or scan `document.styleSheets` for the token
  (`--color-popup-background`, `--color-background-glass-secondary`, ...) under both selectors.
  Component colours are often hashed local vars (the favorites toolbar handle uses
  `--_0-7Llf`): read the element's CSS rule for the var name, then scan the sheets for that
  name; resolve palette vars (`--color-cold-gray-300`) with `getComputedStyle(<html>)`. Check
  the method on the theme you can see first (dark `--_0-7Llf` = cold-gray-650 = #555, as measured).
- Signed-in-only UI (alerts): anonymous charts cannot create alerts. Ask the user to sign in
  in the built-in browser and to agree to one probe alert; delete it afterwards.
- Where: alert line menu, 2026-12-11.

### Confirm documented behaviour before copying it
- Symptom: a feature "matched" TradingView by assumption and the user reported it still
  differed (wheel zoom anchor).
- Do: look for the TradingView blog/help article, then confirm it in the live app as above.
  Cite the source in the report. Example: TradingView blog "Stay in focus"
  (https://www.tradingview.com/blog/en/stay-in-focus-15704) for Ctrl/Cmd + wheel zoom.

### Known TradingView behaviours already reproduced (do not "fix" these away)
- Chart pane palette (measured on the canvas 2026-12-09, anonymous and the user's signed-in
  chart): dark pane #000000, grid #303030 (opaque), axis labels #b8b8b8; light pane #ffffff,
  grid #d3d3d3, axis labels #000000; no price/time scale border. TradingView changed it: the
  older #0f0f0f pane / 6% grid we copied earlier is gone. `chartVisualProfile.test.ts`.
- Toolbar chrome (2026-12-09): top/bottom toolbar text and icons #b8b8b8 (light #000000);
  hover adds only a background. Trade = transparent pill, 1px #303030 ring, r14, #222 hover.
  Drawing toolbar slot 52x38 with a 34x34 r6 ::before box (inset 2px 9px); right rail slot
  44x44 with a 38x38 r8 box (inset 3px); active box #303030 and the icon stays #b8b8b8 (no
  blue). `IconButton variant="inset"` + `.tv-inset-tool` / `.tv-inset-rail`.
- Legend (2026-12-09): "U.S. Dollar / Swiss Franc · 15 · OANDA" = description, bare minute
  interval ("15", "1h", "1D"), exchange; 16px title, 13px "O0.85591" pairs 5px apart in the
  candle colour, then "+0.00017 (+0.02%)" = close minus previous close. `chartLegendFormat.ts`.
- Symbol Search (2026-12-09): no title bar; panel 840x680 centred, r20,
  rgba(19,19,19,.85) + blur(15px) saturate(.75) (light: opaque #fff); input 16px; chips h28 r14
  padding 0 11px gap 4, #222 / active #f2f2f2 + black text (light inverted: #f2f2f2 / #222);
  rows 58px, 36px logo, ticker 16px with the matched part #2962ff, description 13px + 8px bold
  uppercase badge at 20% text colour; selected row #222 r8 inset 12px.
- A fresh chart is 6px / 10 bars on every interval, and the anonymous chart forgets zoom on
  reload. A signed-in user's TradingView shows their saved layout zoom, so "TradingView is
  zoomed in more" in a user's screenshot is not the default view.
- Dragging the plot keeps price auto-scale on (time scrolls, price fits); only dragging the
  price axis switches to manual, then plot drags pan vertically. Resizing keeps bar spacing
  and right offset (measured 2026-12-07, see `chart-viewport.md`).
- Plain wheel zoom keeps the right edge; Ctrl/Cmd + wheel and trackpad pinch zoom around the
  cursor (`PriceChart.tsx` toggles `rightBarStaysOnScroll` per wheel event, capture phase).
- Changing interval or symbol keeps the zoom level (bar spacing).
- Time labels (measured 2026-12-10, OANDA:XAUUSD 1m/15m/4h/1D/1W/1M, Playwright on the
  anonymous chart): crosshair label "Thu 10 Dec '26  05:49" intraday and "Tue 08 Sep '26" on
  daily and longer bars (zero-padded day); time-axis day mark is the day alone ("9", "10"),
  month marks "Nov", year marks "2026", hours bold. `chartTheme.ts` `formatTradingViewDate`
  (also the Go to chip), `makeTimeFormatter`, `makeTickMarkFormatter`.
- Indicator panes: new panes are appended at the bottom (order = add order); price pane 2
  shares, each indicator pane 1 (see `series-and-drawings.md`). Read heights with
  `activeChart().getPanes().map(p => p.getHeight())`; the anonymous chart allows 2 studies.
- Pane buttons (measured 2026-12-10, anonymous XAUUSD 4h, RSI + MACD): on pane hover, top
  right left of the price scale, 24x24, 4px below the pane top, `data-qa-id`
  `pane-button-up|down|close|collapse|restore|maximize|minimize`, titles "Move pane up", "Move pane down",
  "Delete pane", "Collapse pane", "Maximize pane"; no "up" on the top pane, no "down" on the
  last. TradingView can move the price pane too (RSI "up" from pane 1 put it on top). A move
  swaps panes with their heights (RSI 261 / MACD 133 -> 133 / 261) and Ctrl+Z undoes it.
  The legend "More" menu has "Move to > Existing pane above" (merges into a pane), not a
  reorder. Hover a legend row with `page.mouse.move` (Playwright `hover()` is blocked by
  `pane-top-canvas`). Price pane: up (if not top), down (if not last), Maximize only.
  Collapse = legend row 33 px, others keep proportions (395/197/197 -> 504/33/252, both
  collapsed 723/33/33); Maximize = only that pane, the main legend hides; maximized pane
  shows up, down, Restore. Delete -> remaining 527/263. Ctrl+Y redoes. MarketLens copies
  all of it (`PaneButtons`, `paneButtonState`, `indicatorPaneLayout.ts`).
- Legend More > Move to (measured 2026-12-10): items in order Existing pane above, New pane
  above, Existing pane below, New pane below; existing = neighbouring pane (price pane
  included), new = only from a pane with more than one source. Merge keeps the other
  shares (395/197/197 -> 527/263); the newcomer is listed last, on a left axis (L1R1); a
  new pane gets share 1. Read the sub-menu by leaf text (`Existing pane|New pane`), the
  `menu-inner` selector no longer matches. MarketLens: `paneMoveTargets`, `moveIndicatorToPane`.
- Left axis (measured 2026-12-10): once one pane has a left scale, every pane gets a ~52 px
  left axis column (empty where unused) and legends move right by it (x 60 -> 112).
- Default view (fresh chart and Reset chart view / Alt+R): 6px bar spacing, 10 bars of right
  offset, applied in one frame, price autoscale back on, same on 5m and 1H. Read it with
  `activeChart().getTimeScale().barSpacing()` / `.rightOffset()` and
  `getPanes()[0].getMainSourcePriceScale().isAutoScale()` (measured 2026-12-04).
- On-hover navigation bar above the time axis (zoom out/in, scroll 10 bars, reset) and a
  "Scroll to the most recent bar" button (`ChartNavigationControls.tsx`).
- Shortcuts: Ctrl+Up/Down zoom, Left/Right scroll one bar (only when no drawing is selected),
  Alt+R reset chart view (`hooks/useHotkeys.ts`, uses `e.code` so layouts do not matter).
- The chart cannot be dragged endlessly into empty space on the right.
- The long/short position tool contract is in `positionRenderer.ts` (header comment).

### Measured Trend tools behaviour (2026-12-02, do not "fix" away)
- Line tools are created 2px; selection keeps the width and shows blue (#1e53e5) ring handles
  filled with the pane colour, blue badges on both axes and a translucent band between anchors.
- Full-length Horizontal/Vertical lines show one square handle at 90% of the pane.
- Line text: Left/Center/Right anchor at point 1 / midpoint / point 2; Top/Middle/Bottom put it
  above / on / below the line, a vertical line reads from its second point. Exact numbers: "Measured text on
  lines and shapes" below.
- Info line = Trendline with all seven stats, position Center, always shown; the grey card's rows are
  `−11.83 (−3.40%), −1,183` / `-33 bars (-6d 22h), distance: 227 px` / `-46.1º`; a value without the one before it
  loses its brackets (`lineStats.ts`).
- Parallel channel: 7 levels (-0.25..1.25, 0/1 always on, 0.5 dashed), 4 round + 2 square handles,
  Coordinates `#1`, `#2`, `Price offset`. Trend angle Coordinates: `#1` + `Angle`.
- "Trend line draws like a Ray" is a saved setting, not a bug (measured 2026-12-04): Ok in a
  drawing's settings dialog saves its style, Extend included, as that tool's default
  (`saveDrawingToolDefaultsAtom` -> `drawingToolPreferences.toolDefaults`). TradingView does the
  same: after Ok with "Extend right line" the next trend line had `extendRight: true`. Fix it
  for the user by setting Extend to "Don't extend" on any trend line and pressing Ok.
- Anchors snap to bar times in both apps (TradingView daily points are exact multiples of
  86400). The fixture `?chartFixture=` uses 1-minute bars even when the toolbar says 15m.
- Flat top/bottom (orange) and Disjoint channel (green, second line mirrors the first) have
  3 anchors, 4 handles and no Coordinates tab. Regression: dashed red base, blue band above,
  red band below, both 30 %, sample deviation (n - 1), raw Pearson's R. Pitchfork is one tool with Style Original / Schiff /
  Modified Schiff / Inside; bands start at the B-C line; "Use one color" recolours every level.

### Measured Fibonacci tools behaviour (2026-12-03, do not "fix" away)
- Fib Retracement puts level 0 on the SECOND point: price = P2 + (P1 - P2) * level. Reverse
  swaps the points. Labels `0.618 (138.20)` on the left, dashed grey trend line, fill 0.2.
- Extension: C + (B - A) * level, segments from B.x to C.x. Channel: level k is the A-B line
  shifted by k * (C - A). Time Zone x = A.x + (B.x - A.x) * k; Trend-Based Time x = C.x + same.
- A band between neighbouring levels takes the colour of the higher level, on Fib channel that of the lower one.
- Speed Fan: price level v at y = B.y + (A.y - B.y) * v, rays from A, grid in the A-B box,
  labels on four sides. Circles: ellipses around the A-B midpoint. Arcs: centred on A,
  radius level * |AB|, only the half facing B. Wedge: 3 clicks, radius |AB|, sweep A-B -> A-C.
  Spiral: from A clockwise outward, every quarter turn reaches the next Fibonacci number (1, 2, 3, 5, 8, ...; not a
  golden log spiral), B is at 5 after the first full turn; plus the ray A->B.
- Defaults and per-tool settings rows live in the manifest (`FIB_*_DEFAULTS`,
  `fibSettings.rows`); the dialog renders them with `FibStyleFields.tsx`.
- Where: `tools/plugins/fibGeometry.ts`, `fibRetracementFamily.ts`, `FibTimeTools.ts`,
  `FibSpeedFanTool.ts`, `RadialLevelTools.ts`, `FibSpiralTool.ts`, `types/fibLevels.ts`.
- Re-measured 2026-12-14 (logged in, BINANCE:BTCUSDT.P): factory defaults of all 11 tools equal
  the manifest. Menu and dialog titles are sentence case ("Fib retracement", "Trend-based fib
  extension"), Fib channel is third, Pitchfan closes the list, Fib retracement shows Alt + F.
- "Use one color" is NOT a flag on tradingview.com: the row has no checkbox; picking a colour
  writes it into every level row (enabled or not) and the guide lines (trend line, fan grid,
  pitchfan median, spiral line; the time zone keeps its hidden A-B guide). The swatch is split
  while the lines differ. The toolbar "Line tool colors" does the same; "Line tool width" sets
  the levels and the trend line. Helpers: `fibAllLinesColorPatch` / `fibAllLinesWidthPatch` in
  `fibGeometry.ts`, toolbar wiring in `settings/toolbarStroke.ts`. The old `fibUseOneColor`
  flag is only read for drawings saved before 2026-12-14 (`fibLevelColor`).
- Fib toolbars: Templates | colors | width | Settings | (Add Alert for retracement/extension) |
  Lock | Remove | More. Fib channel has no width, time zone and speed fan add Style, no fib tool
  has a background button (manifest `fibSettings.toolbarWidth/toolbarStyle`).
- Pitchfan: rays from A through M +/- v * (C - B) / 2 (M = B-C midpoint, level 1 through B and
  C), red median A->M and B-C segment, bands coloured by the outer level, no labels; defaults
  `DEFAULT_PITCHFAN_LEVELS` (0.5 and 1 on). Code: `PitchfanTool.ts`.
- Drawing labels and axis badges group thousands like the price scale ("47,382.8") and the time
  badge reads "Mon 14 Dec '26 03:21" (`formatAxisPrice` / `formatAxisTime`).

### Never use tradingview.com floating-toolbar style buttons on the user's account
- Symptom: after probing, the user's next Fib retracement / Pitchfan / Speed fan / Time zone /
  Spiral came out black with 4 px lines.
- Cause: a colour or width picked on TradingView's floating toolbar becomes that tool's saved
  default immediately (MarketLens copies this in `rememberStyle`).
- Do: probe toolbar actions only through the dialog with Cancel, or restore each touched tool
  right away: create the shape, open its settings, Template -> "Apply defaults", Ok, delete it.
  Check with `createMultipointShape` + `getProperties()` that new shapes are factory again. In
  MarketLens dev tabs, remove the probe entry from `localStorage.drawingToolPreferences.toolDefaults`.
- Where: `DrawingSettingsToolbar.tsx` (`rememberStyle`). Added: 2026-12-14.

### Read TradingView's pixels with takeClientScreenshot, not the page canvases
- Symptom: `getImageData` on tradingview.com's chart canvases found none of the probe colours
  (11 canvases, all "empty"), and screenshot zooms are too small to count pixels.
- Cause: the pane canvases are not readable from the page script the way ours are.
- Do: `const cv = await TradingViewApi.takeClientScreenshot()` returns a plain canvas of the
  chart; give probes unique colours via `overrides` / `setProperties` on the probe shape only
  and scan `cv.getContext("2d").getImageData` (ASCII masks, per-column extents). Real clicks
  on TradingView do nothing while the Browser pane is hidden; `createMultipointShape` fills
  derived points of 2-click tools (Double curve) inconsistently, so do not copy those.
- Where: geometric shapes review (ArrowTools.ts constants). Added: 2026-12-14.

### Measured hover, handles and click zones of all drawings (2026-12-22, do not "fix" away)
- Hover repaints nothing: the drawing keeps its width and shows its handles with a 1 px ring (selected: 2 px). The handle
  under the pointer has a 19 px halo, 20% of #1e53e5, and resizes at once, without selecting first. While resizing
  only the dragged handle is hidden.
- A line is hit up to 3 px past its edge, a handle within 7 px, text within 3 px of its block. A fill is not: the chart
  pans under it. Clickable as a whole: Arrow marker, Arrow marks, Long/Short, the info box of ranges, text boxes.
- Selected shapes differ: scan them twice, before and after a click. The whole inside of a selected Rectangle, Circle or
  Ellipse drags it, before any other drawing; Triangle, Rotated rectangle and channels stay lines only.
- Ellipse and Rotated rectangle: two points on the middle axis, the third half the width. Moving an axis end keeps the
  width in pixels, a width handle sets it on both sides.
- Arrow heads: arms of 5 x line width; dots [w, 3w], dashes [5w, 6w].
- Where: `HitTestEngine.ts`, `axisShape.ts`, `shared.ts`; tests `clickZones`, `axisShapes`, `hoverHandles`,
  `arrowTools`. Added: 2026-12-22.

### Measured Lines, Channels, Pitchforks and Fibonacci in use (2026-12-23, do not "fix" away)
- Fib retracement and Trend-based extension: every level has a text of its own (dialog "Text", or a click on the level of
  the selected drawing). Label and text in one place stand in one row with a dot between them. The line is cut by whatever
  stands on it, on a sloping Fib channel level by any label. Labels are part of the click area.
- Click reach past the middle of the line: lines 3 + w/2, price levels 4 + w/2; rings, spiral, Fib channel levels and
  Horizontal ray 3 at any width.
- Parallel channel: a corner takes its end of both lines along and the width stays; the two square middles move one line
  only, by the pointer's distance from it, between bars too. The third point is kept on the first one's bar.
- Flat top/bottom: the handles of the second line move its price and the shared left or right bar. Disjoint: its right handle
  goes up and down only, the left one turns the first line, and moving point 2 keeps the second line's left end.
- Fib wedge: both sides stay as long as each other; the third click gives a direction only, its handle sits on the arc.
- Shift: both ends of the plain lines, Speed fan and Circles; of the three channels point 2, on Parallel channel any corner.
  Not Regression trend, pitchforks and the other Fibonacci tools. Along an axis the point stays at the pointer, on a diagonal
  it keeps its distance. Table: manifest `angleAnchors`.
- Dialog width: 380 px, 384 Flat and Disjoint "Style", 452 where the levels stand in two columns ("Style" only), 453 "Visibility".
- Where: `fibLevelTexts.ts`, `ChannelTools.ts`, `RadialLevelTools.ts`, `lineGeometry.ts`; tests `levelTexts`, `anchorDrag`.
  Added: 2026-12-23.

### Measured Shapes and Brushes (2026-12-23, do not "fix" away)
- Curve and Double curve take two clicks. Curve adds a point 15% of the chord off its middle, Double curve two (numbers:
  `openCurves.test.ts`). Points are stored and listed [start, end, through…].
- Arc is a piece of a circle seen under 60 degrees, stretched to its height; the third point stands over the middle.
- Click reach past the middle of the line: 3 px at any width for Rectangle, Triangle, Circle, Curve and Double curve;
  max(3, w/2) for Path, Polyline, Rotated rectangle, Brush and Highlighter. Ellipse and Arc are measured on the circle before it is stretched.
- Shift: a Rectangle corner gets a square, a side handle grows the box both ways, counted from the last pointer move, not from the start of the drag; an axis end of an Ellipse gives a circle.
- Brush and Highlighter stay in hand after a stroke; the stroke is selected with its toolbar, Delete removes it. A click, or less than 5 px
  of movement, leaves a dot as wide as the line. Escape first deselects, the next one puts the tool down (every tool); a right click puts it
  down and keeps the selection. Smoothing: mean over 5 samples either side, samples at least 2 px apart.
- Handles of all tools stand at `round(x) + 0.5`, a handle is hit within 7.6 px.
- Where: `openCurve.ts`, `axisShape.ts`, `BrushTool.ts`, `shapeGeometry.ts` (`outlineReach`, `strokeReach`), `shared.ts`. Added: 2026-12-23.

### Measured Text and Icons group (2026-12-23, do not "fix" away)
- Text: margin fontSize/6, even box width; Text wrap starts at 200 px, 100 at least, set by a square handle at the right side. The frame is 2 px outside
  the box, 40% strong on a hovered one. A click elsewhere ends the typing of a new Text and leaves it selected; on one edited again it also deselects.
  A press on the toolbar keeps the words. No colour button besides the text's.
- Emoji, Sticker, Icon: always 72 px and upright at first; the size of the last one is not remembered. Drawn an odd number of pixels wide around the
  middle of the point's pixel. Frame side = max(odd(size) + 8, odd(size * 10/9)), handles at (side + 1) / 2.
- A corner scales by the distance from the point, 20 px at least, no limit up, Shift changes nothing; in another quarter of the screen than where it
  began the picture stands upside down. Within 20 px outside a corner of the selected one a drag turns it, without steps.
- Picker: 354 x 679, cells of 38 px (112 for stickers), bars of 48 px, "Recently used" only after something was used.
- Dialogs: Emoji and Sticker have only Visibility, Icon also Style with one colour. The words of a checkbox row switch it, in every dialog.
- Where: `TextTool.ts`, `IconTools.ts`, `EmojiPickerPopover.tsx`. Added: 2026-12-23.

### Measured menus of a drawing (2026-12-23, do not "fix" away)
- "More" opens from the middle of its button, the other toolbar menus 2 px under it. They may touch the edge of the window (margin 0) and ignore the
  edges of the chart. A sub-menu stands beside its menu, level with its row, to the left when the right has no room; a click on the row keeps it open.
- Right-click menu on tradingview.com: icon box at x10 (28 px), label at x42, 24 px before a shortcut, which ends 14 px from the edge.
- Where: `DrawingSettingsToolbar.tsx` (`PagePopover`), `DrawingActionList.tsx`, `.tv-action-menu`. Added: 2026-12-23.

### Measure a size rule at many sizes, and without the pixel tolerance
- Symptom: "handles 5 px outside the picture" was measured at 72 px and held at 20 and 72, but was 9 px at 150; a comparison that forgives one pixel also
  hid that the whole frame stood one pixel off.
- Do: read the canvas calls for 15-20 sizes (`rect`, `arc`, `translate`), at a turn of 0.001 rad to see values before rounding, then compare
  with a tolerance of 0. Move the real mouse first: before that the demo draws 23 px handles for fingers.
- Added: 2026-12-23.

### A picture drawn through the library's API can be one no user can make
- Symptom: Polyline without background and Rectangle's text top/bottom differed by hundreds of pixels from ours.
- Cause: `createMultipointShape` with `filled` draws an open polyline closed, and its text places have mirrored names.
- Do: before changing code for such a case, draw it by hand once, or compare with the mirrored case.
- Added: 2026-12-23.

### Compare what a drag does, not only the picture
- Symptom: the drawings matched to the pixel in every setting, yet a corner of Parallel channel changed the width instead of
  moving the channel, and one drawn handle could not be grabbed at all.
- Cause: only finished drawings, dialogs and click areas had been compared.
- Do: for each tool drag every handle and the body by the same pixels on both sides, with and without Shift, and compare
  `getPoints()` with `TransformSession.update()` in pixels. Read the hover cursor of each handle in the same run. Menu icons
  need their own look too: capture both at 16x beside each other.
- Added: 2026-12-23.

### Compare pixels as well as the canvas log
- Symptom: the logged calls were equal while the pictures were not.
- Cause: a clip leaves no trace in the call it cuts, and a dash is counted from the first point of the path: a line that starts
  outside the pane, or is cut in two for a text, needs the offset of its hidden part (`strokeRunning`).
- Do: draw TradingView's points through our renderer on the same size of canvas and count the differing pixels; up to about
  30 is antialiasing. The demo shows big handles until the first real mouse move, so leave handles out or move the mouse first.
- Added: 2026-12-23.

### Measured Geometric shapes (2026-12-14, do not "fix" away)
- Toolbar Style button only on Arrow, Curve, Double curve, Path, Polyline, Rectangle
  (`strokeControls.lineStyle: false` elsewhere). Arrow = Trendline + right arrow end, with Add
  Alert and text colour. Arrow marks: colours + text colours only; Arrow marker: backgrounds +
  text colours only; Style tab is one colour row ("Arrow color" / "Color").
- Arrow mark glyph: 19 px head x 11 px, 11 px stem x 10 px, tip 1.5 px from the anchor, label
  14 px past the tail (its place per font size: `arrowTools.test.ts`). Arrow marker: wedge from point 1 to point 2, at least 22 px;
  barb 18 px along the arrow below 92 px of length, then min(0.25 L, 106 px), half width 0.61 x barb,
  neck at 0.9 of the barb; stroke clamp(round(0.02 L), 2, 5); label 10 px past the tail. Measure
  sizes at several lengths: two long samples hid the fixed regime.
- "Add Alert" shows on every trend line / arrow, also one drawn in the past.
- Where: `ArrowTools.ts`, `tests/drawing/shapesTradingViewParity.test.ts`. Added: 2026-12-14.

### Measured Forecasting / Measurers behaviour (2026-12-03, do not "fix" away)
- Ranges (XAUUSD 1h): fill #2962FF 15 %, 2 px lines, centre arrow(s) with the head at point 2,
  info on a #222222 box with white 12 px text, centred above the range when point 2 is above
  point 1, else below. Price row `97.631 (2.74%) 9,763.1` (percent of point 1, pips = 10 x tick
  for 3/5-digit symbols, U+2212 minus); time row `45 bars, 1d 23h` (logical bars, two largest
  units, "-" when drawn backwards); `Vol 1.71 M` (bar volume summed). Price range extends
  left/right, Date range top/bottom, Date and price range has an optional Border instead.
- Position forecast is 2 points: curve with control point (target.x, source.y), source box
  (price, date) on the far side, target box `57.430 (1.60%) in 1d 17h` / `price @ date`, each box
  10 px left of its point, SUCCESS (#4caf50) / FAILURE (#F23645) badge beyond the target box.
- Sector = TV "projection": centre A, radius |AB|, sweep to the direction of C (C snaps to the
  circle), gradient #2962FF -> #9C27B0 at 20 %, #808080 2 px border, no Coordinates/Text tab.
- Anchored VWAP #1E88E5 1 px with ±1σ #4CAF50 bands and 95 %-transparent fill; volume profiles:
  POC #DBDBDB 2 px, up #26C6DA / down #EC407A rows (VA 75 %, outside 50 %), VAH/VAL hidden.
  Both profiles start with 24 rows / Value Area 70 % (study metadata, 2026-12-22; the 1000 / 100 % noted here
  before were one account's saved defaults). Sector's toolbar: Background color 1,
  Background color 2, line width (manifest `toolbarColors` + `toolbarLineWidth`).
- Where: `types/measureTools.ts`, manifest `RANGE_DEFAULTS`/`FORECAST_DEFAULTS`/`SECTOR_DEFAULTS`,
  `tools/plugins/{RangeTools,measureLabels,PositionForecastTool,ProjectionRichTools,AnchoredVwapTool,VolumeProfileTool,DataDrivenTools}.ts`.

### Read factory defaults signed out, or from the study metadata
- Symptom: Fixed range volume profile shipped with 1000 rows / 100 % value area; TradingView's own default is 24 / 70 %.
- Cause: the values were read from a new drawing on a signed-in account, which starts with that user's saved defaults.
- Do: read defaults on the charting library demo or signed out, and for studies compare with the study's metadata.
- Where: `types/studyTools.ts`, `tests/drawing/studyTools.test.ts`. Added: 2026-12-22.

### Measured volume profile and Anchored VWAP behaviour (2026-12-22)
- Rows: "Number of rows" starts at the lowest price, height = range / rows rounded up to whole ticks; "Ticks per row" lies on absolute
  multiples. The value area grows by the larger neighbour, one row at a time, and stops before it would exceed its share.
- Volume: the finest of 1, (3), 5, 15, 30, 60, 240 minutes, 1D that covers the range in fewer than 5000 bars.
- Fixed range: handles at the high of the first bar and the low of the last; the body moves in time only (`ew-resize`). While an end
  is chosen or dragged only two grey verticals and a joining line show; the rows are built on release.
- Anchored VWAP: handle on the first value, small rings about 120 px apart while selected; dragging a line scrolls the chart.
- Regression trend: handles on the base line, not where the user clicked; calculated again after each move.
- Where: `VolumeProfileTool.ts`, `AnchoredVwapTool.ts`, `data/volumeProfile.ts`, `tests/drawing/studyDrawings.test.ts`.

### Watchlist measurements (dark theme, 2026-12-03)
- Header 48px; column header 28px, `#303030` bottom line; rows 30px with `#222` separators,
  14px text `#b8b8b8`; current chart symbol outlined 2px `#8c8c8c` radius 6; sections 37px
  (1px line + 6px gap + 30px label row, 11px uppercase).
- Columns are flex items: Symbol `1 1 80px`, Last `1 1 75px`, Chg `1 1 70px`,
  Chg% `1 0 60px`, each with 8px right padding. Pair logos: 18px slot, two 12px circles.
- Tick feedback: TradingView refreshes a row about once a second (~1.05s steps even for
  BTCUSDT.P), adds `highlightUp`/`highlightDown` (text colour only, no transition) to the
  whole Last price for ~500ms, then keeps only the changed trailing digits coloured until the
  next change. We copy this in `Watchlist.tsx` (`ROW_REFRESH_MS`, `TICK_FLASH_MS`); measure
  with a `MutationObserver` on the Last cell's class, not with screenshots.

### Measured symbol details panel under the watchlist (2026-12-22, do not "fix" away)
- Frame: 50% of the sidebar height, 4 px drag edge, watchlist at least 48 px, details at least 52 px.
  Performance tiles 84x40 with alpha .1/.2/.3 by size and no "+" sign; the price line has the "+".
- Performance: last price against the OPEN of the newest daily bar dated N days back (7/30/90/180/365);
  YTD against the open of the year's first bar. The close of that bar gives visibly other numbers.
- Seasonals: every year starts at its first daily CLOSE, on a 366 day axis (March 1 is always day 60).
- Volume: "Avg. volume (30D)" is the mean of the last 30 daily bars with today's unfinished bar in it.
  52 week range: 365 calendar days, not 252 bars.
- Technicals = mean of the moving average and oscillator averages of 1D; zones at 0.1 and 0.5. The ADX vote is
  "ADX above 20 and rising, on the side of the larger DI line", not the published "DI lines just crossed":
  fitted over the public scanner (747 of 837 symbols against 611). XAUUSD and AAPL match exactly.
- Status: open shows only "Market open". US stocks outside the regular session keep its close as the main price ("Last update
  at …" below), then a second price of 20px with its change from that close, then icon, label and its own time. Pre-market
  04:00, post-market to 20:00, overnight 20:00-04:00 New York. Volume and performance stay on the last regular day.
- First "Last update" of a stock = its last trade before post-market ended (`lp_time`, e.g. 19:59:35 New York), not 16:00.
- FXCM volume: TradingView counts Thursdays exactly twice. Its error, do not copy it.
- The list above scrolls only as far as needed to show the chart's symbol: a row below ends at the bottom edge, a
  row above comes back with the row before it still visible (`watchlist/revealRow.ts`).
- Where: `services/symbolDetails/*`, `components/symbolDetails/*`, `tests/watchlist/symbolDetails.test.ts`.
  Added: 2026-12-22.

### Measured US stock prices outside the regular session (2026-12-22, do not "fix" away)
- Watchlist and page title: Last, Chg and Chg% stay at the regular close until 09:30. After the name a 6 px dot 4 px apart:
  pre #ff9800, post #3179f5, overnight #ba68c8 (light #8e24aa), closed and holiday #9c9c9c; none while open.
- Chart of 1D and longer: price label and line at the regular close (1D without countdown), and a second dotted line with "Pre",
  "Post" or "Overnight" beside the axis and the live price on it (#fb8c00, #2962ff, #8e24aa in both themes). Where they would
  overlap the second one moves away. No second label when closed, on a holiday or in Replay.
- Intraday chart with extended hours: one label at the live price with the countdown. Exness bars are that case, so do not
  put the regular close there.
- Where: `services/market-data/dailyChange.ts` (`regular`, `listedQuote`), `store/marketStatusStore.ts`,
  `chart/CurrentPriceMarker.tsx`, `tests/browser/symbolDetails.spec.ts`. Added: 2026-12-22.

### Measured session colours and bar countdowns (2026-12-22, do not "fix" away)
- Background of bars outside 09:30-16:00 New York, both themes, all panes, under the grid: pre-market #FF9800, post-market
  #2962FF, overnight #D500F9, each at 8%. The price labels use other colours (#fb8c00, #2962ff, #8e24aa).
- A bar has the colour of the session it opens in: on 1h the 09:00 bar is pre-market although it holds the open. The colour runs
  half a bar past the first and last bar. No colours from 1D on.
- Countdown: under a day `HH:MM:SS`, from a day on "2d 5h" with the hours rounded up (1 day 23:29 is "2d 0h"). The row is
  white at 75%, the price at 100%.
- Bars of a day and longer count to the last close they hold: AAPL 1W in Christmas week to Thursday 13:00 New York, 1M to
  31 December 16:00, forex 1W to Friday 17:00. Outside the session 1W and 1M of a stock count on; 1D has no countdown.
- Where: `extendedHours.ts`, `countdownModel.ts`, `countdownPresentation.ts` and their tests. Added: 2026-12-22.

### Measured chart snapshot export (2026-12-04, do not "fix" away)
- TradingView's Download/Copy image is NOT a screenshot of the page: chart widget only (panes,
  price/time axes, legend text, drawings; no toolbars, legend buttons or crosshair) in a 1px
  frame, 9px sides, 26px "Created with ..., <date> UTC" header, 59px logo footer; 1x CSS px.
- `IChartApi.takeScreenshot()` alone misses everything we render as DOM (symbol legend,
  indicator legends, last-price label, Pine labels) and every other chart of the layout.
- Do: mark a new DOM overlay with `data-chart-snapshot` so `chartSnapshot.ts` repaints it;
  keep overlay canvases inside PriceChart's `[data-chart-canvas-scope]` root. Decide text
  ellipsis from the DOM (`scrollWidth > clientWidth`), not from canvas `measureText`: canvas
  measured a 600-weight legend 0.66px wider than the DOM and cut it to "0...".
- Measure the reference export with Playwright (`page.waitForEvent("download")` after
  Ctrl+Alt+S) and compare pixel rows, not screenshots of the page.
- Where: `chartSnapshot.ts`, `chartSnapshotLayout.ts`, spec `chartSnapshotExport.spec.ts`.

### Measured date-range bar and Go to dialog (2026-12-04, do not "fix" away)
- Range -> interval: 1D 1m, 5D 5m, 1M 30m, 3M 1H, 6M 2H, YTD 1D, **1Y 1D** (not 1W), 5Y 1W,
  All 1M. Tooltips "N <range> in <interval> intervals"; YTD reads "Year to day ..." (TradingView's
  wording). Catalog lives in the Go API (`internal/timenavigation/service.go`).
- A range starts at a trading-day boundary in the exchange zone: 1D = today 00:00, 5D = today
  minus 4 days, months/years via calendar arithmetic, YTD = Jan 1. It runs to the last bar and
  keeps the chart's right offset (`dateRangeLogicalRange`). 5Y/All need older pages first
  (`loadHistoryFrom` in `useMarketData`).
- The clicked range stays highlighted until pan/zoom/wheel, an interval or symbol change, or a
  Go to (`ChartViewportController.subscribeUserIntent`). Buttons 38px, `::before` plate inset 2px
  radius 6 (#222 hover, #303030 active), separator 1x22 #303030, tooltip #303030 13px.
- Settings dialogs (2026-12-22): centred on every opening by the size of the opening tab, rounded to whole pixels. Over the tabs
  the corner stays; if the new size does not fit, top = window height - dialog height (left the same way). Max height is the
  window's less 40 px, then 20 px above and below. A window resize moves it only if it no longer fits.
- Settings tab (2026-12-22): the last tab clicked is remembered, one for all drawings and one for all indicators, over a reload too,
  also after Cancel. A tool without it shows its first tab and leaves the memory alone.
- Go to dialog: 302px, centred, no scrim; outside click / Escape close; Enter submits. Tabs
  Date / Custom range. The **tab** is remembered on every close (Escape, Cancel, outside click);
  the Date values only after a Go to (a cancelled draft reopens on today 00:00). Future days are
  disabled on Date, enabled on Custom range. Calendar title cycles days -> months -> 20-year block.
  Time field: 15-minute list, disabled on 1D and longer.
- Go to > Date keeps the zoom and centres the bar that **contains** the time (09:15 on 1H is the
  09:00 bar), then pins a grey chip (#555) about 5px above the bar high until the next chart
  interaction (no timeout, no dashed line). Custom range shows exactly the chosen bars
  (`customRangeLogicalRange`).
- Long ranges are clamped at **1px per bar** (5D on 5m, 1M, 3M, 6M on a 962px plot); wheel
  zoom-out stops at 1px too (`MIN_BAR_SPACING`). YTD on 1D starts at the first bar of the year,
  1Y on the same date last year.
- Dark dialog buttons (Go to, chart Settings): primary #f2f2f2 with black text, secondary
  transparent with white text and border (`--button-primary*` tokens in `globals.css`).
- Where: `ChartTimeToolbar.tsx`, `GoToDateDialog.tsx`, `chartTimeNavigation.ts`; spec
  `desktopOverlayRegression.spec.ts` (Go to dialog). Added: 2026-12-04.

### Measured dialog controls, Indicators dialog and legend status (2026-12-09, signed-in dark)
- Text dialog font-size select: 97x34, r8, 1px #303030 (hover #808080), 18px #8c8c8c chevron.
  Bold / Italic: 34x34, r6, 1px #555555 ring (hover #8c8c8c); on = #8c8c8c fill and ring, white
  glyph, #9c9c9c when hovered. Dialog title and tabs (selected too) are #b8b8b8.
  Shared as `.tv-field`, `.tv-toggle` (`globals.css`) and `Select` / `FontStyleToggles`
  (`DrawingSettingsFields.tsx`); never copy the inline buttons again.
- Select popups are custom, never the native `<select>` list (the OS list looks nothing like
  TradingView). Measured on chart Settings > Buttons: the list sits flush under the trigger (no
  gap), #131313, r10, 6px padding, the glass shadow; rows 32px r6, text 8px in, #222 hover,
  selected #f2f2f2 with black text; the trigger border is #a8a8a8 while open and its chevron
  turns over. Use `TvSelect` (`components/ui/TvSelect.tsx`): focus stays on the trigger
  (`aria-activedescendant`), Escape closes only the list, outside clicks close it in the capture
  phase (dialogs stop React pointerdown). Trade panels and mobile still use native selects.
- Indicators dialog: 840x638 centred, r12, the same translucent blurred panel as Symbol Search
  (`.tv-glass`), search is an underline only (800x40), no grid dividers, 200px nav with 11px
  uppercase 0.4px headings, 40px r8 items with a 28px icon slot (active #303030 + 600 weight),
  20px gap, rows 32px r8 padding 0 16 0 4 with #222 hover, 11px uppercase column headings.
- Legend market status: an 18px fully rounded pill, rgb(34 171 148 / 20%) fill, 8px dot in an
  18px slot, 12px #42bda8 "Open". Shown only when the MT5 session state is known; the local
  sidecar without the session helper reports `unknown`, so the pill is hidden there. The
  "Indicative data" / "Get real-time" pills are TradingView data plans: not applicable.
- Long/Short: stats and handles show on hover and disappear when the pointer leaves; a hovered
  handle resizes without selecting first.
- Where: `IndicatorMenu.tsx`, `ChartArea.tsx` (`MarketStatusBadge`), `globals.css`.
  Added: 2026-12-09.

### A press on empty chart deselects the drawing, even when it becomes a pan (measured)
- Symptom: user asked to "fix" a selected drawing losing its selection when the chart is
  dragged (2026-12-10).
- Measured: TradingView Advanced Charts demo (`https://charting-library.tradingview-widget.com/`,
  same engine as tradingview.com; the anonymous tradingview.com chart refuses
  `createMultipointShape` with "Cannot create rectangle shape"), Playwright + Edge headless,
  real mouse: a click on the rectangle edge selects it (`activeChart().selection().allSources()`
  = [id]); `mouse.down()` on empty plot already empties the selection, the pan moves the range,
  and nothing is re-selected after `mouse.up()`. MarketLens does the same
  (`SelectionSession.pointerDown` returns `select: null` without a hit).
- Do: keep the TradingView behaviour (user confirmed 2026-12-10: "Giữ như TradingView"); if a
  user reports it as a bug, explain it is TradingView's behaviour before changing anything. Wait for `tvWidget.onChartReady` before `activeChart()`.
- Where: `drawing/interaction/SelectionSession.ts`. Added: 2026-12-10.

### Dump a TradingView study instead of reading numbers off the screen
- Use: compare an indicator bar by bar (plots, colours, lines/boxes/labels, table cells).
- How (signed-in chart, at most 2 studies on a free account):
  - Pine editor: get Monaco from the webpack chunk cache (`webpackChunktradingview`, find the
    module exposing `editor.getEditors`), `getEditors()[0].getModel().setValue(src)`, then click
    the button whose `title` is "Add to chart" / "Update on chart" (JS `click()` works). A compile
    error leaves "Error at L:C ..." in the console panel and may add an unrelated study: remove
    it. A runtime error shows in `source.status()`.
  - More bars: `activeChart().setBarSpacing(0.5)` (`exportData`/`setVisibleRange` are not
    available). The study is computed over extra history before the loaded bars: compare after
    warm-up (we used the tail after 500 bars).
  - Data: `chart._chartWidget.model().model().dataSources()` → the study; `data().each((i, v))`
    gives `[index, time, plot0, ...]` in `metaInfo().plots` order (colorer plots hold palette
    indexes); `_graphics.dwglines()/dwgboxes()/dwglabels()` are Maps of collections with
    `_primitivesDataById`, x values index `_graphics._indexes`; `dwgtablecells()` holds table text.
    Status line text: `[data-qa-id="legend-source-item"]` (values coloured by plot).
  - Getting it out: `fetch` to localhost and `clipboard.writeText` are blocked. Arm a capture
    `copy` listener that sets the payload, press a key with the browser tool (user activation),
    call `document.execCommand('copy')`, then `Get-Clipboard -Raw` in PowerShell. This overwrites
    the user's clipboard: tell them.
  - Run ours on the same bars: `backend/internal/pineruntime/tvparity_harness_test.go`
    (`TV_DUMP=... TV_TYPE=... go test -run TestTradingViewDump -v .`).
- Remove every probe study afterwards (`removeEntity`), never save the layout.
- Added: 2026-12-10.

### Measured Pine number text and status line (2026-12-10, Pine v6, OANDA:AUDJPY)
- `str.tostring`: java DecimalFormat patterns with half-up rounding on the decimal text,
  default up to 10 decimals, `format.volume` "5.183K" (integers below 1000),
  `format.percent` "12.35%" (no x100), a rounded zero has no "-", "#.#0" is a runtime error.
  `str.format`: "{0}" = "#,##0.###" half up, "{0,number,...}" half even. Full table:
  `pine_format_test.go` (the source of truth; change a case only after measuring again).
- Status line: symbol precision with separators ("123,456.789"), `indicator(precision=1)` →
  "12,345.7", volume "892" / "12.35 K" / "1.1 M", percent "106.17%", na "∅", hlines and
  `display.all - display.status_line` plots absent, constant plots shown, a script whose plots
  have `color = na` (LuxAlgo FVG) shows no values.
- OANDA forex symbol: timezone America/New_York, session "1700-1700": the daily bar opens
  17:00 New York the evening before; VWAP and ADR matched exactly once that calendar was used.
- The catalog Better RSI had `cycler = na`, which TradingView v6 rejects ("Value with NA type
  cannot be assigned ... without type keyword"); it is `int cycler = na` now. Paste catalog
  sources into the TradingView editor before trusting them.
- Added: 2026-12-10.


### Pine color constants and ta.ema / ta.rma seeding are measured values
- Symptom: VSA "red" bars and ADR H50 were #f44336 and label/blue plots #2196f3 while
  TradingView draws #F23645 / #2962FF; EMA differed by up to 0.0085 on the first bars.
- Cause: `namedColors` held Material colours, not Pine's (v5/v6: red #F23645, blue #2962FF,
  black #363A45, teal #089981); `exponentialAverage` / `runningMovingAverage` seeded with the
  first value. TradingView: ta.ema(close, 21) na on bar 19, = ta.sma on bar 20 (diff 0);
  ta.rma(close, 14) na on bar 12, = ta.sma on bar 13.
- Do: read a colour from `namedColors` (never a literal hex for a Pine constant); measure a
  constant by adding a probe study and reading `metaInfo().defaults.styles[plot].color`;
  measure warm-up by latching values at a fixed bar_index in `var` floats and plotting them.
- Where: `pineruntime/schema.go`, `expression.go` seededAverage, `seeded_average_test.go`.
  Added: 2026-12-10.

### Measured Pine drawing arrows, extend and box text (2026-12-10, bar spacing 6, dpr 1)
- Arrows: open chevron, arms ±45°, stroked w wide, arm centreline reaches (5w + 0.5) px along
  and across (w1 5.5, w4 20.5, w8 40.5); flat tip flush with the line's butt end; the line is
  solid up to the tip. Reversed points (x1 > x2) swap left/right.
- Extend: line extend.left = x 0..x2, both = full width. Box extend.left: fill and top/bottom
  from x 0, right side drawn, no left side; extend.both: top/bottom only.
- Box text: default colour #ffffff, default size.auto and centred; sizes tiny/small/normal/
  large/huge = 8/10/14/20/36 px; TradingView font stack; line height = size; padding ~0.35·size
  (right/bottom measured 2-3 px larger); size.auto ~ min((h-1)/1.5, 0.9·W/text width);
  wrap_auto breaks at spaces; nowrap text overflows the box. box.new without bgcolor fills
  color.blue (#2962ff), not a palette colour.
- How: in the drawing's data source, `_graphics.dwgboxes()` holds the boxes (fields t, ts, tc,
  tva, tha, tw); compare canvases after `getMainSourcePriceScale().setAutoScale(true)`.

### Read hover colours from TV's CSS tokens; measure plot markers by pixel dump
- Synthetic `:hover` does not fire on TV's ui-lib switch (an input overlays it): walk
  `document.styleSheets` for the component's class rules and resolve their `--_N-xxxx` tokens
  under `[data-theme="dark"]` to the cold-gray palette (100 #f2f2f2 ... 550 #707070, 600 #636363,
  750 #303030, 800 #222). The number field border is not the generic field token: #303030,
  hover #707070.
- Plot type numbers: 0 line, 9/11 step line, 10 step line with diamonds (pick via the real menu
  and read the study input; guessed numbers hide the button).
- Markers at dpr 1, spacing 6: diamond height 9/14/17/20 for w=1..4, top row 3 at w=1 else w,
  rows +2 to a flat middle, centred on the step's vertical; cross arms 3w long and w thick
  (even widths lean left/up); circle diameter 2w+1. Step lines are crisp: odd device widths
  are offset half a pixel (`pinePlotCrispOffset`). Added: 2026-12-11.

### Measured left-toolbar Cursors and Forecasting menus (2026-12-11, anonymous, dark, 1400x900)
- Menus: glass card left = rail right + 1, top = button top − 6; Cursors 262x390, Forecasting
  293x590. Rows 40px r6, icon 28 at x4, title 14px at x36, no shortcut text; selected row is the
  light plate (#f2f2f2 / black text); hover shows ★ (and "?" help for drawing tools, not
  cursors). Section headers 24px, 11px uppercase #8c8c8c; dividers 13px.
- Cursors order: Cross, Horizontal cursor, Vertical cursor, Dot, Arrow, Demonstration, Magic |
  Eraser | "Values tooltip on long press" switch (default on, menu stays open). Forecasting:
  Long, Short, Position forecast, Bars pattern, Ghost feed, Sector | VOLUME-BASED | MEASURERS;
  group icon = Long position. All of this is manifest data (`pointer`, `section`,
  `menuDividerBefore`), not per-tool branches.
- Pointer behaviour per cursor (lines / labels / image) lives in each manifest `pointer`;
  Demonstration = #F23645 α.25 36px spot, Alt+drag 36px stroke fading linearly over 4s, hint
  toast 238x45 above the time axis. Long press: still ~500ms → OHLC/Change/Vol card at x+12,
  vertically centred, horizontal crosshair line and price label hidden, follows the pointer
  without panning.
- Where: `types/drawingToolManifest.ts`, `DrawingToolbar.tsx`, `CursorModeOverlay.tsx`,
  `LongPressValuesTooltip.tsx`, `tradingViewRequestedCatalogParity.test.ts`. Added: 2026-12-11.

### Measured 2026-12-12: what crosses panes, VWAP resets, Pine labels on 1D
- Vertical line (Alt+V) runs through every indicator pane below to the time scale, with its
  time label; Crossline's vertical part stays in the price pane. Manifest `spansPanes`.
- Built-in VWAP (Session anchor, bands on): at each session reset the VWAP line and the bands
  draw a vertical segment from the old value to the new one (no gap). Do not break the line.
- A Pine script that creates `label.new` per day (ADR 50 SR Pro) on 1D: TradingView draws
  every label, overlapping, with no culling or de-cluttering. Keep the overlap.
- How: signed-in tradingview.com in the built-in browser pane (AUDJPY), RSI/VWAP added from the
  Indicators dialog, a local script through the Pine editor ("Add to chart", never saved);
  every probe removed with Undo afterwards. Typing an interval while the Pine editor covers
  the chart types into the editor: collapse the panel first.

### Measured Trend tools (2026-12-16, signed-in dark, do not "fix" away)
- Menu: rows 40 px, sections LINES / CHANNELS / PITCHFORKS, every row has the help "?" and a
  hotkey hint in 12 px faint text ("Alt + T" Trend line, "Alt + H" Horizontal line, "Alt + J"
  Horizontal ray, "Alt + V" Vertical line, "Alt + C" Cross line; Rectangle "Alt + Shift + R").
  Hints come from the manifest `shortcuts` (`drawingToolMenuHotkey`), never typed per row.
- Floating toolbars: no Style button on Parallel channel, Regression trend and the four
  pitchforks; Regression trend = Templates, width, Settings, Add Alert (no colour buttons);
  Cross line has no Add Alert; Horizontal line/ray, Vertical line and every channel have it.
- Vertical line Style tab: "Line | [x] Extend | [x] Time label". Extend on = the line crosses
  every pane, off = its own pane only (`drawingSpansPanes`). Horizontal ray text: 12 px,
  centre, below the line. TV's `vertLabelsAlign` names are the inverse of the dialog (vert
  "top" = dialog "Bottom"); our `textVAlign` uses the dialog's words.
- Pitchfork Background has the opacity slider beside its checkbox.
- Where: `drawingToolManifest.ts`, `tests/drawing/trendToolsTradingViewParity.test.ts`.
  Added: 2026-12-16.

### Reach the TV floating toolbar with real clicks; expect "offline" alert dialogs
- Symptom: JS `.click()` on TV's floating-toolbar Settings did nothing; Add Alert answered
  "Cannot create an alert while offline" while the chart itself streamed.
- Cause: TV acts on trusted input only; its alert service needs its own session socket, which
  drops when another tab or browser uses the account (the chart feed stays up).
- Do: find the button centres with `[data-name]` (`add-alert`, `settings`, `style`) and click
  them with the browser tool. When alerts say offline, record that and measure without them;
  do not reconnect or sign in again. `takeClientScreenshot()` and rAF stall while the Browser
  pane is hidden: wrap them in a `Promise.race` timeout.
- Where: Trend tools review. Added: 2026-12-16.

### Measured text on lines and shapes (2026-12-22, do not "fix" away)
- Block margin fs/3, line height fs. The first line's middle is round(top + round(fs/3 + 0.55 fs)), x is rounded; the line's or
  shape's own coordinates are not rounded first. Measure all ten font sizes: a simpler rule fits at 12 and 14 px only.
- One line of text on a line cuts it (Horizontal ray too), two lines do not. Horizontal line: 3 px from the pane edge at Left and
  Right. Vertical line: horizontal text stands 5 px beside it. Channels: above the upper, below the lower line, Middle halfway.
- Wrapping: greedy, trailing spaces stay, no break at hyphens, long words break per character. A shape paints floor(height / fs)
  rows of inside text. Circle and Ellipse wrap at width / sqrt 2; the Circle's centre handle is gone while text shows.
- "+ Add text": Trend line, Ray, Extended line, Arrow, Info line, Horizontal line, Vertical line, Rectangle, Circle, Ellipse; not
  Horizontal ray, Cross line, channels, Triangle.
- The click area is the block without its edge: at font 14 the rows 1..23 px above a level line; on the line itself (0) the pointer
  is on the line, at any width and slope. "+ Add text" goes as soon as the pointer is on neither, so a straight way from the line's
  end to the text loses it (4 px off the line), and arriving at the empty place does not bring it back.
- Ending an edit keeps the text. Empty chart: deselects and pans; own body or handle: moves or resizes; the wheel, the
  toolbar grip and leaving with the pointer keep the editor open. Another drawing: TradingView keeps the first selected (ours
  selects the clicked one).
- The library's `vertLabelsAlign` is the inverse of the dialog's words.
- Where: `attachedText.ts`, `textPrompt.ts`, `tests/drawing/{attachedText,chartText}.test.ts`. Added: 2026-12-22.

### Measured end of a creation (2026-12-22, do not "fix" away)
- Right click or Escape, with or without points placed: the tool goes back to the cursor and no menu opens. Path and Polyline keep
  two or more points: selected after a right click, not selected after Escape. Everything else is dropped. Enter does nothing.
- Escape also has a page shortcut (`useHotkeys`) that deselects or puts the tool down, and React may render between two listeners of one
  key press. The drawing in progress therefore takes Escape in the capture phase (`onCreationEscape`).
- Where: `DrawingInteractionManager.ts` (`endCreation`), `drawingInteractions.spec.ts`. Added: 2026-12-22.

### Read TradingView's canvas calls instead of its pixels
- Symptom: line dashes, label boxes and fills guessed from screenshots were off by 1-3 px or by a rule that
  only holds at one font size.
- Do: open `https://charting-library.tradingview-widget.com/` headless, wrap the prototype methods of
  `CanvasRenderingContext2D` in `addInitScript` (path calls, `stroke`/`fill` with style, width, dash, alpha,
  transform), hide the series and grid, toggle the shape's `visible` and read the log. Draw the same screen
  points at 2-3 widths and font sizes before writing a formula. `setProperties({visible})` deselects: open the
  settings dialog before that. After a menu click wait until `tvWidget.selectedLineTool()` changed, or the
  first click only shows a hint.
- Where: Patterns review. Added: 2026-12-22.

### Compare a painter with random inputs on two canvases, and compare the calls when pixels differ
- Symptom: single examples of tables and labels looked right, while 44 of 240 random ones were a pixel off at 125 % and 150 %.
- The page's painters are classes in its webpack modules: push a chunk with `(require) => …` to `webpackChunktradingview` and require the
  module by id. A view needs a fake source and time scale of a dozen functions. Compare colours after blending on a background: the
  colour of a nearly transparent pixel says nothing.
- Do: in an anonymous chart page, give both painters the same random input at ratios 1, 1.25, 1.5 and 2 and count different
  pixels, per style and ratio. For a difference log `fillText` / `lineTo` with the current transform; the numbers show which value was
  rounded before it was added. Rare one pixel differences at odd ratios are the order of rounding, not geometry.
- Where: `pineLabelShapes.ts`, `pineTableLayout.ts`; numbers in `docs/HANDOFF.md`. Added: 2026-12-22.

### Guests cannot add indicators on tradingview.com; the Pine manual names the dialog's fields
- Symptom: the Indicators dialog opens signed out, a click on any script asks for an account. (`createStudy` of the page adds the library's
  own studies, which lack the Pine inputs.)
- Do: do not work around it. Read the manual ("Declaration statements", "Inputs"), or ask the user to sign in themselves.
- Added: 2026-12-22.

### Measured Patterns, Elliott waves and cycles (2026-12-22, do not "fix" away)
- Names and ratios are filled boxes, radius 4, 5 px from the point, on the side away from the previous point:
  height round(5/3 size), width round(text + 2/3 size) raised to an even number. Ratios are price legs, three
  decimals (Three drives two), trailing zeros cut.
- XABCD connectors are 1 px [1,3] at any width; the others use width w and [w, 3w]. Fills 15 %, never clickable.
- Head and shoulders: neckline through points 3 and 5, cut by the first and last leg, or to the pane edge when a
  leg does not reach it (that shoulder is then unfilled). Triangle: both lines to their apex, closed at A or at D.
- Elliott: text only, distance = half the size + 10, five tiers of three degrees (circle, parentheses, plain),
  "(0)" only while selected, hovered or drawn. "Wave" off leaves the names clickable.
- Cyclic lines go one way from point 1 with a grey [5,6] guide; Time cycles fill the pane both ways, both points
  share one price, only the arcs are clickable.
- Creation shows the finished picture from the second point, without a handle under the pointer (Cyclic lines
  have one).
- Cypher is XABCD's picture with two other ratios: A-C = |X-C| / |X-A|, X-D = |C-D| / |X-C|.
- Sine line: a cosine through both points as extremes, over the whole pane, 30 pieces per half period and none under
  1 px. Hit 3 px straight up or down from its middle at any width. Nothing is drawn with both points on one bar.
- Where: `patternGeometry.ts`, `patternLabels.ts`, `SineLineTool.ts`, `tests/drawing/patternTools.test.ts`. Added: 2026-12-22.

### Measured magnet and toolbar modes (2026-12-22)
- Candidates are O/H/L/C of the bar under the pointer, plus the values of price-pane indicators on that bar with "Snap to
  indicators"; the nearest straight up or down wins. Weak reaches 50 px at any zoom (50.0 yes, 50.2 no), strong always.
  No bar (right of the last one), no snap. Ctrl inverts the magnet.
- Caught: creation clicks, a brush stroke's first point, dragged points and edges. Not caught: a drawing moved as a whole.
  The crosshair stands on the caught point in all these cases, also before the first click.
- "Snap to indicators" is enabled exactly while the magnet is on and keeps its own state while dimmed.
- Modes that are on (magnet, keep drawing, lock, hide) stand on the inverted plate (dark #f2f2f2, hover #dbdbdb; light
  #222222, hover #464646); the active tool stands on the grey one. The Hide icon carries the mark of its scope.
- `activeChart().crossHairMoved()` gives the crosshair's price, so its snapping can be read as a number.
- Where: `OhlcMagnetSnap.ts`, `RailIcons.tsx`, `tests/drawing/ohlcMagnetSnap.test.ts`. Added: 2026-12-22.

### Measured drawings on indicator panes (2026-12-17, AAPL 1D + RSI)
- A drawing's `ownerSource` is the pane's study where the first point was placed; points
  store study values. Later points and drags clamp to that pane (point dragged into the price
  pane stops at the RSI top; a line started in the price pane ends at the price pane bottom).
- Removing the study removes its drawings, one undo restores both; hiding the study keeps the
  drawings visible; merging the study into the price pane keeps them on its own (left) scale.
- Read it with `TradingViewApi.activeChart().getShapeById(id)` / `getAllShapes()` and the
  study list; remove every test shape and study afterwards.

### TradingView's MACD and white indicator colours on the light theme (measured 2026-12-18)
- Built-in MACD (study styles via `chart.getStudyById(id)._study.properties()`): histogram is the
  first plot, plottype columns, palette #26A69A (>= 0, rising) / #B2DFDB (>= 0, falling) /
  #FFCDD2 (< 0, rising) / #FF5252 (< 0, falling); MACD #2962FF and Signal #FF6D00, width 1;
  zero band rgba(120,123,134,0.5) dashed. The same values in both themes.
- Scripts that paint white (Better RSI) stay white on TradingView's light theme: the line shows
  only over the band fill. The user asked for readable colours, so our light theme draws
  near-white indicator colours in the light text colour (Pine `chart.fg_color`), keeping alpha
  (`components/chart/indicators/indicatorThemeColors.ts`). This is a deliberate deviation.
- Switching TradingView's theme for a measurement: `TradingViewApi.themes().setStdTheme('light')`;
  put it back to the user's theme and remove added studies (`chart.removeEntity(id)`) after.

### Measured bar times, opens and holidays (2026-12-22, do not "fix" away)
- NASDAQ:AAPL with the 24-hour session: 2H opens at even New York hours, 4H at 20:00, 00:00, 04:00, 08:00, 12:00, 16:00; one session
  break per day at 20:00 New York, Sunday's for Monday.
- FX:EURUSD: 1D opens 17:00 New York the evening before, 1W on Sunday 17:00, no bar opens during the weekend. A bar's open is the close
  before it, also across the weekend (59 of 299 days differ from the bar shown before): FXCM's `PREVIOUS_CLOSE`, not `FIRST_TICK`.
- Holidays come with the symbol: `TradingViewApi.activeChart()._chartWidget.model().mainSeries().symbolInfo()` has `session`,
  `session_holidays`, `corrections`. FX:EURUSD lists 25 December only, OANDA's forex, metals and indices nothing, TVC:USOIL the US ones.
- An anonymous page stops updating after a while (join popup): load a fresh one for each reading.
- Compare whole series from `mainSeries().data().bars()` (time, O, H, L, C, volume) with the API; the 5th and 95th percentile of the
  difference tell a constant mark-up from wrong bars.

### Measured plotshape, plotchar, plotarrow and polyline.new (2026-12-23, do not "fix" away)
- `plotshape`: the height is 7.5 / 15 / 25 / 37.5 / 50 px for tiny … huge, `size.auto` is half the bar spacing. `plotchar` is twice that (15 … 100),
  `size.auto` the whole spacing; only the first character (grapheme) is drawn. A mark stands 1.5 heights (a character: 1) from its price;
  `location.absolute` is on it, `top` / `bottom` are at the margins of the scale, not at the edge of the pane.
- The text is always 12 px, whatever the size. `labelup` / `labeldown` hold it inside and grow away from the bar.
- `plotarrow`: length = minheight + (maxheight - minheight) × |value| / largest |value| **of the bars in view**, so arrows change while panning.
  Head as wide as half a bar, gap a quarter; a thin line under 4 px. The border is black with the opacity of the colour.
- `polyline.new(curved = true)`: a cubic Bézier through the points; its control points are a third of the way from the previous to the next
  point, on both sides of each point, counted in bars and prices, not in pixels. It is filled also when it is open. Arrows are
  lines on the same path, at most 0.35 of the segment (of 10 px on a curve, so thick curves have none).
- Where: `pineMarkShapes.ts`, `pineDrawingPrimitive.ts`. Numbers of the comparison in `docs/HANDOFF.md`.

### Errors of an indicator: 18 px sign behind the title, card on click
- Where to look without an account: the Advanced Charts demo lets a guest add a study; tradingview.com asks for an account first. A study
  with an invalid symbol input ("Correlation Coefficient") fails at once.
- Measured: 18 × 18 px disc after title and inputs, tooltip "Runtime error". Light `#991f29` on `rgb(204 47 60 / 15%)`, dark `#ff3333` on
  `rgb(242 54 69 / 20%)`, 30 % on hover. Card 15 px left of and 7 px under the sign, at most 344 px wide, padding 17/16/16, radius 6,
  title 16/22 bold in the error colour, text 14/21. Escape closes it. The pane stays empty.
- Where: `IndicatorLegend.tsx` (`IndicatorErrorStatus`), `globals.css` (`tv-status-*`). Added: 2026-12-23.
