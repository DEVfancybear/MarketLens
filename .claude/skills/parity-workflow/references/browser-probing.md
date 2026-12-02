# Probing the reference and our app in a browser

## Viewport and coordinates

- Emulate a large viewport (`resize_window` 1440x1633 or 1100x1247) so the chart is big enough;
  reset it to `desktop` when done. Screenshots are scaled: convert CSS pixels to screenshot
  coordinates with `k = screenshotWidth / innerWidth` (log it once with `javascript_tool`).
- Canvas interactions need real clicks/hover from the computer tool. Our own app's menus can be
  driven with `element.click()` from JS (faster), the reference's usually cannot.
- `browser_batch` coordinate actions need a screenshot in the same tab first (a 0.4-scale one is
  enough). Keep batches under 25 actions.

## Dumping dialogs and menus

`scripts/dump-dialog.js` defines `window.__dumpDialog()`: it clicks through every tab of the open
`[role=dialog]` (skipping Visibility) and returns `{tabs, <tab>: "label | <value> | [x] | {select}"}`.
Paste it with `javascript_tool`, then call `await window.__dumpDialog()`. Works on TradingView and
on MarketLens (MarketLens marks the body with `data-dialog-body`). Re-inject after any page reload
or HMR full reload; check `typeof window.__dumpDialog` first.

For dropdown option lists: click the trigger, read `[role=option]` texts, close it.

## TradingView session rules

- One TradingView session per account. If the user has TradingView open in Edge/Chrome, the
  built-in pane shows "Session disconnected"; the X closes the dialog but the page stops accepting
  drawing input reliably and the sessions keep stealing each other. Never press "Connect" on your
  own; if the user presses it for you, work fast and expect it to flip back.
- The anonymous chart (`/chart/?symbol=...`) locks most drawing tools ("Unlock all drawings").
  It is fine for chart behaviour (zoom, scroll) via Playwright, not for drawing settings.
- Draw probes far from the user's own objects, delete each probe immediately, never Save.
- Favourite toolbars and flyouts move between sessions; locate tools by `data-name` / text
  rather than fixed coordinates, and screenshot before clicking.

## Our app

- `window.__drawingInteractionTest` exposes snapshot/inspect helpers on the dev build.
- After code edits, HMR may remount dialogs (tab resets to the first one) or fully reload
  (injected helpers disappear). Re-open the dialog before reading it.
- A live MT5/Go API backend changes candles under you; take measurements relative to drawn
  anchors, not absolute prices.
