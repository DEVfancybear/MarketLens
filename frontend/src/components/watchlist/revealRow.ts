/**
 * Scrolls a watchlist only as far as needed to show a symbol's row, like
 * TradingView: a row below ends at the bottom edge, a row above comes back
 * with the row before it still visible.
 */
export function revealWatchlistRow(list: HTMLElement | null, symbol: string): void {
  const row = list?.querySelector<HTMLElement>(
    `[data-watchlist-symbol="${CSS.escape(symbol)}"]`,
  );
  if (!list || !row) return;
  const view = list.getBoundingClientRect();
  const box = row.getBoundingClientRect();
  if (box.top < view.top) {
    const before = row.previousElementSibling?.getBoundingClientRect().height ?? 0;
    list.scrollTop -= view.top - box.top + before;
  } else if (box.bottom > view.bottom) {
    list.scrollTop += box.bottom - view.bottom;
  }
}
