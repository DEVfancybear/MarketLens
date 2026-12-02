/**
 * Deterministic loading screen, identical on the server, during hydration and
 * while the terminal chunk loads, so it never causes a mismatch.
 *
 * Like TradingView, it paints the empty workspace shell (header, drawing
 * toolbar, chart, widget bar) with a small spinner in the chart area, so the
 * real terminal replaces it without any layout jump.
 */
export function Splash() {
  return (
    <div
      className="flex h-dvh w-screen flex-col overflow-hidden bg-terminal-bg"
      role="status"
      aria-label="Loading terminal"
    >
      <div className="h-[38px] shrink-0 bg-terminal-panel" />
      <div className="flex min-h-0 flex-1 gap-1 pt-1">
        <div className="hidden w-[52px] shrink-0 rounded-tr-[4px] bg-terminal-panel md:block" />
        <div className="relative flex min-w-0 flex-1 items-center justify-center rounded-[4px] bg-(--chart-bg)">
          <span className="h-7 w-7 animate-spin rounded-full border-2 border-(--menu-separator) border-t-ink-muted" />
        </div>
        <div className="hidden w-[45px] shrink-0 rounded-tl-[4px] bg-terminal-panel md:block" />
      </div>
    </div>
  );
}
