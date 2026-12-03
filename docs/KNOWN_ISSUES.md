# Known issues

Last updated: 2026-12-03.

## Limitations

- Managed MT5 worker (mt5_vm) is disabled in the production runner; managed broker connect/execution
  through the worker is unavailable until re-enabled. Common-EA execution is unaffected.
- `backend/bridge/mt5_vm` Python tests and `tools/`-based gauntlets reference scripts removed from
  the tree; they are not part of CI and will fail if run until the tooling is restored.
- Native Binance has domain values but no production transport (`NATIVE_ADAPTER_NOT_ENABLED`).
- External services (PostgreSQL, Cloudflare, Firebase, brokers, MT5 terminals) cannot be validated
  by repository tests.

- Vertical line has no "Extend" (across indicator panes) option: the drawing canvas covers the
  price pane only.
- Flat top/bottom and Disjoint channel share `textColor`/`fontSize`/`bold`/`italic` between the
  "Prices" row and the Text tab; TradingView keeps them separate.
- Shapes (2026-12-03): the Text tool toolbar has no "Anchor drawing" button (TradingView pins the
  text to its screen position; needs a screen-anchored projection shared by render, hit test,
  editor and toolbar). Double curve keeps a cubic through 4 anchors; TradingView's two-lobe
  geometry was not resolved. Curve stores [start, through, end], so its Coordinates rows are
  ordered differently from TradingView's [start, end, through]. Light-theme alert line colours
  are estimated (measuring needs a theme change on the user's account). The alert delete
  confirmation is covered by typecheck/unit suites only (no alert browser fixture).
- Long/Short (2026-12-03): no toolbar "Create limit order" button; Stats is 4 groups instead of
  TradingView's 11 info rows; default Risk stays 1% (TradingView 25%) on purpose because the
  position pre-fills the order ticket; the "Lines" colour is not painted by the renderer.
- Level rows in drawing dialogs use a colour swatch plus a line-style button instead of
  TradingView's single colour-with-thickness control. Brush's Line row has the same split
  (colour swatch + width button, no style list).
- Brush/Highlighter: TradingView's "smooth: 5" stroke smoothing is approximated by our
  midpoint-quadratic curve plus 0.75 px point simplification (samples keep sub-bar time since
  2026-12-03, so curves no longer staircase); creation-time axis bands are not drawn while the
  stroke is being painted (not measured on TradingView).
- Drawing dialog Visibility tab layout differs from TradingView's (Ticks/Seconds/... rows); shared
  by every tool, not changed in the Brushes pass.

- `tests/browser/replayFirstDay.spec.ts` "active Replay First day keeps one candle readable" is
  intermittent (logical range sometimes starts at 51 instead of <= 0), also on the code before
  2026-12-02; it passed in the final full run (86 passed, 1 skipped). Not investigated yet.

## Technical debt

- Windows-only Rust managed-agent tests run only in the Windows artifact job.
- `docs/CHANGELOG.md` keeps long historical entries that reference removed docs/tools.

## Workarounds

- Scripted HTTP test server accepts only `BrokenPipe`, `ConnectionReset`, `ConnectionAborted` on
  intentional client disconnects; other I/O errors must fail.
- Older clones may still point `origin` at `DEVfancybear/tradingview.git`; update to
  `DEVfancybear/MarketLens`.
