/**
 * Runs a chart write after every layout effect of the current React commit,
 * but before the browser paints.
 *
 * PriceChart reconciles candles and indicator series in separate layout
 * effects. A viewport write that must see all of them (the market-change reset
 * after a symbol or interval switch) used to wait for requestAnimationFrame;
 * lightweight-charts had already queued its own paint from `setData`, so one
 * frame showed the new bars at the old scroll position and price range, and
 * the next frame jumped. A microtask runs after the commit's effects and
 * before that paint, so the chart paints once, already reset.
 */
let nextTaskId = 1;
const pendingTasks = new Set<number>();

export function scheduleAfterCommit(callback: () => void): number {
  const id = nextTaskId++;
  pendingTasks.add(id);
  queueMicrotask(() => {
    if (pendingTasks.delete(id)) callback();
  });
  return id;
}

export function cancelAfterCommit(id: number): void {
  pendingTasks.delete(id);
}
