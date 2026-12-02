/**
 * Deterministic loading splash. Rendered identically on the server and during
 * client hydration / dynamic-import loading, so it never causes a mismatch.
 * Flat chart-coloured screen with a small spinner, like TradingView's loader.
 */
export function Splash() {
  return (
    <div className="flex h-dvh w-screen items-center justify-center bg-(--chart-bg) text-ink">
      <div className="flex flex-col items-center gap-3">
        <svg viewBox="0 0 32 32" className="h-8 w-8 text-ink" fill="none" aria-hidden="true">
          <path d="M5 23V14m7 11V8m7 14V11m8 12V6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
        <div className="text-[14px] text-ink-muted">MarketLens</div>
        <div className="h-0.5 w-24 overflow-hidden rounded-full bg-terminal-border" aria-label="Loading terminal">
          <span className="block h-full w-1/2 animate-[splashProgress_1.1s_ease-in-out_infinite] rounded-full bg-brand" />
        </div>
      </div>
    </div>
  );
}
