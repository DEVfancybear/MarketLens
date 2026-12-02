# Checking parity with TradingView

The product goal is a 1:1 TradingView look and feel. Most "it doesn't match" reports were
settled fastest by measuring TradingView itself, not by reasoning from memory.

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

### Confirm documented behaviour before copying it
- Symptom: a feature "matched" TradingView by assumption and the user reported it still
  differed (wheel zoom anchor).
- Do: look for the TradingView blog/help article, then confirm it in the live app as above.
  Cite the source in the report. Example: TradingView blog "Stay in focus"
  (https://www.tradingview.com/blog/en/stay-in-focus-15704) for Ctrl/Cmd + wheel zoom.

### Known TradingView behaviours already reproduced (do not "fix" these away)
- Plain wheel zoom keeps the right edge; Ctrl/Cmd + wheel and trackpad pinch zoom around the
  cursor (`PriceChart.tsx` toggles `rightBarStaysOnScroll` per wheel event, capture phase).
- Changing interval or symbol keeps the zoom level (bar spacing).
- On-hover navigation bar above the time axis (zoom out/in, scroll 10 bars, reset) and a
  "Scroll to the most recent bar" button (`ChartNavigationControls.tsx`).
- Shortcuts: Ctrl+Up/Down zoom, Left/Right scroll one bar (only when no drawing is selected),
  Alt+R reset chart view (`hooks/useHotkeys.ts`, uses `e.code` so layouts do not matter).
- The chart cannot be dragged endlessly into empty space on the right.
- The long/short position tool contract is in `positionRenderer.ts` (header comment).
