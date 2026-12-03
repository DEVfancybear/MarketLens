# UI, CSS and layout

Key files: `frontend/src/app/globals.css`, `components/ui/icons.tsx`,
`components/ui/IconButton.tsx`, `components/toolbar/SymbolSearch.tsx`, `TerminalLayout.tsx`.

### Keep `tv-*` component classes inside `@layer components`
- Symptom: Tailwind utilities on a dialog or button had no effect.
- Cause: unlayered CSS always beats Tailwind v4 utilities regardless of specificity.
- Do: define shared chrome (`tv-dialog*`, `tv-menu*`, `tv-button*`, `tv-input`, ...) in
  `@layer components` in `globals.css`; override with utilities at the call site. Toasts
  use the `toast-stack` / `toast-close` rules in the same file.

### Use the shared TradingView chrome, never bespoke shells
- Do: dialogs, menus and popups use the `tv-*` classes; no new rounded-xl/blur
  shells. The symbol search dialog (`SymbolSearchDialog`) is shared by the header symbol pill
  and the watchlist "Add symbol"; reuse it rather than building a second picker.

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
